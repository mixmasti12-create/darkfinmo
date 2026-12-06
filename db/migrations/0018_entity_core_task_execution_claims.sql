-- Account-scoped, expiring execution claims for canonical Entity Core tasks.
-- This coordinates independent browser profiles and Android clients without
-- enabling workers, schedules, background execution or external side effects.
BEGIN;

CREATE TABLE IF NOT EXISTS public.entity_core_task_execution_claims (
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  claimant_id uuid NOT NULL,
  claim_generation bigint NOT NULL DEFAULT 1,
  lease_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_task_execution_claims_pkey PRIMARY KEY (task_id),
  CONSTRAINT entity_core_task_execution_claims_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.entity_core_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT entity_core_task_execution_claims_generation_check CHECK (claim_generation >= 1)
);

CREATE INDEX IF NOT EXISTS entity_core_task_execution_claims_owner_expiry_idx
  ON public.entity_core_task_execution_claims (user_id, lease_expires_at);

ALTER TABLE public.entity_core_task_execution_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.entity_core_task_execution_claims
  FROM PUBLIC, anonymous, authenticated;

CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution(
  p_task_id uuid,
  p_claimant_id uuid,
  p_lease_seconds integer DEFAULT 90,
  p_source_surface text DEFAULT 'entity_core_web'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
  v_generation bigint;
  v_expires_at timestamptz;
  v_event_sequence bigint;
  v_was_active boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_claimant_id IS NULL
    OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 180
    OR p_source_surface IS NULL
    OR p_source_surface NOT IN ('entity_core_web','android_device','local_agent_os','agent_os_cloud') THEN
    RAISE EXCEPTION 'The Entity Core execution claim request is invalid.' USING ERRCODE = '22023';
  END IF;

  -- Lock the parent first. This serializes first-time claims even when no lease
  -- row exists yet, and keeps account ownership attached to the canonical task.
  SELECT * INTO v_task
    FROM public.entity_core_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entity Core task was not found for this account.' USING ERRCODE = '42501';
  END IF;

  IF v_task.execution_policy NOT IN ('foreground_user_initiated','manual_only')
    OR v_task.status IN ('waiting_for_approval','delegated','completed','failed','cancelled','expired') THEN
    RETURN jsonb_build_object(
      'acquired', false, 'reason', 'not_runnable',
      'taskId', p_task_id, 'status', v_task.status, 'version', v_task.version
    );
  END IF;

  SELECT * INTO v_claim
    FROM public.entity_core_task_execution_claims
   WHERE task_id = p_task_id AND user_id = v_user_id
   FOR UPDATE;
  IF FOUND THEN
    v_was_active := v_claim.lease_expires_at > clock_timestamp();
    IF v_was_active AND v_claim.claimant_id <> p_claimant_id THEN
      RETURN jsonb_build_object(
        'acquired', false, 'reason', 'already_claimed',
        'taskId', p_task_id, 'leaseExpiresAt', v_claim.lease_expires_at,
        'status', v_task.status, 'version', v_task.version
      );
    END IF;
    IF v_was_active AND v_claim.claimant_id = p_claimant_id THEN
      v_generation := v_claim.claim_generation;
    ELSE
      -- Increment on every expired-lease takeover. This fencing generation
      -- prevents an old client from renewing or releasing a newer claim.
      v_generation := v_claim.claim_generation + 1;
    END IF;
  ELSE
    v_generation := 1;
  END IF;

  v_expires_at := clock_timestamp() + make_interval(secs => p_lease_seconds);
  INSERT INTO public.entity_core_task_execution_claims (
    task_id, user_id, claimant_id, claim_generation, lease_expires_at, created_at, updated_at
  ) VALUES (
    p_task_id, v_user_id, p_claimant_id, v_generation, v_expires_at, now(), now()
  )
  ON CONFLICT (task_id) DO UPDATE
    SET claimant_id = EXCLUDED.claimant_id,
        claim_generation = EXCLUDED.claim_generation,
        lease_expires_at = EXCLUDED.lease_expires_at,
        updated_at = now();

  IF NOT (v_was_active AND v_claim.claimant_id = p_claimant_id) THEN
    v_event_sequence := v_task.event_sequence + 1;
    INSERT INTO public.entity_core_task_events (
      task_id, user_id, sequence, idempotency_key, event_type,
      from_status, to_status, source_surface, actor_type, actor_id,
      summary, details_json
    ) VALUES (
      p_task_id, v_user_id, v_event_sequence, gen_random_uuid(), 'task_claimed',
      v_task.status, 'running', p_source_surface,
      CASE WHEN p_source_surface = 'android_device' THEN 'device' ELSE 'system' END,
      p_source_surface,
      'An authenticated client acquired the Entity Core execution lease.',
      jsonb_build_object('claimGeneration', v_generation, 'leaseSeconds', p_lease_seconds)
    );

    UPDATE public.entity_core_tasks
       SET status = 'running',
           version = version + 1,
           event_sequence = v_event_sequence,
           completed_at = NULL,
           updated_at = now()
     WHERE task_id = p_task_id AND user_id = v_user_id
     RETURNING * INTO v_task;
  END IF;

  RETURN jsonb_build_object(
    'acquired', true,
    'taskId', p_task_id,
    'claimantId', p_claimant_id,
    'generation', v_generation,
    'leaseExpiresAt', v_expires_at,
    'status', v_task.status,
    'version', v_task.version
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.renew_entity_core_task_execution_claim(
  p_task_id uuid,
  p_claimant_id uuid,
  p_generation bigint,
  p_lease_seconds integer DEFAULT 90
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_expires_at timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_claimant_id IS NULL OR p_generation IS NULL
    OR p_generation < 1 OR p_lease_seconds IS NULL
    OR p_lease_seconds NOT BETWEEN 30 AND 180 THEN
    RAISE EXCEPTION 'The Entity Core execution lease renewal is invalid.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.entity_core_task_execution_claims
     SET lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE task_id = p_task_id
     AND user_id = v_user_id
     AND claimant_id = p_claimant_id
     AND claim_generation = p_generation
     AND lease_expires_at > clock_timestamp()
   RETURNING lease_expires_at INTO v_expires_at;

  RETURN jsonb_build_object(
    'renewed', FOUND,
    'taskId', p_task_id,
    'generation', p_generation,
    'leaseExpiresAt', v_expires_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_entity_core_task_execution_claim(
  p_task_id uuid,
  p_claimant_id uuid,
  p_generation bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_released boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_claimant_id IS NULL
    OR p_generation IS NULL OR p_generation < 1 THEN
    RAISE EXCEPTION 'The Entity Core execution lease release is invalid.' USING ERRCODE = '22023';
  END IF;

  -- Keep an expired tombstone. A delayed former owner must not regain write
  -- authority merely because a newer owner released its lease.
  UPDATE public.entity_core_task_execution_claims
     SET lease_expires_at = LEAST(lease_expires_at, clock_timestamp()),
         updated_at = now()
   WHERE task_id = p_task_id
     AND user_id = v_user_id
     AND claimant_id = p_claimant_id
     AND claim_generation = p_generation
     AND lease_expires_at > clock_timestamp()
   RETURNING true INTO v_released;

  RETURN jsonb_build_object(
    'released', COALESCE(v_released, false),
    'taskId', p_task_id,
    'generation', p_generation
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_entity_core_task_execution(uuid,uuid,integer,text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.renew_entity_core_task_execution_claim(uuid,uuid,bigint,integer)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.release_entity_core_task_execution_claim(uuid,uuid,bigint)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.claim_entity_core_task_execution(uuid,uuid,integer,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.renew_entity_core_task_execution_claim(uuid,uuid,bigint,integer)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_entity_core_task_execution_claim(uuid,uuid,bigint)
  TO authenticated;

COMMIT;
