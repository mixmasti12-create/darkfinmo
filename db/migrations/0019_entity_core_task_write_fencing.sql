-- Enforce the current canonical execution lease on every task event/checkpoint write.
-- All routines lock the task row before the claim row, matching claim acquisition.
-- This serializes writes against lease takeover and rejects stale generations.
BEGIN;

CREATE OR REPLACE FUNCTION public.assert_entity_core_task_execution_claim(
  p_task_id uuid,
  p_claimant_id uuid,
  p_claim_generation bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_claimant_id IS NULL
    OR p_claim_generation IS NULL OR p_claim_generation < 1 THEN
    RAISE EXCEPTION 'A current Entity Core execution claim is required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_claim
    FROM public.entity_core_task_execution_claims
   WHERE task_id = p_task_id AND user_id = v_user_id
   FOR UPDATE;
  IF NOT FOUND
    OR v_claim.claimant_id IS DISTINCT FROM p_claimant_id
    OR v_claim.claim_generation IS DISTINCT FROM p_claim_generation
    OR v_claim.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'Entity Core execution claim is missing, expired, or superseded.' USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.assert_entity_core_task_execution_claim(uuid,uuid,bigint)
  FROM PUBLIC, anonymous, authenticated;

-- Drop the legacy write signatures so an authenticated client cannot bypass
-- fencing by omitting claimant/generation arguments.
DROP FUNCTION IF EXISTS public.record_entity_core_task_event(uuid,bigint,uuid,text,text,text,jsonb,text,text,text);
DROP FUNCTION IF EXISTS public.save_entity_core_task_checkpoint(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer);

CREATE FUNCTION public.record_entity_core_task_event(
  p_task_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid,
  p_event_type text,
  p_status text DEFAULT NULL,
  p_summary text DEFAULT NULL,
  p_details_json jsonb DEFAULT '{}'::jsonb,
  p_source_surface text DEFAULT 'entity_core_web',
  p_actor_type text DEFAULT 'user',
  p_actor_id text DEFAULT NULL,
  p_claimant_id uuid DEFAULT NULL,
  p_claim_generation bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.entity_core_tasks%ROWTYPE;
  v_existing public.entity_core_task_events%ROWTYPE;
  v_status text;
  v_event_sequence bigint;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_idempotency_key IS NULL OR p_event_type IS NULL OR p_source_surface IS NULL
    OR p_actor_type IS NULL OR p_claimant_id IS NULL
    OR p_claim_generation IS NULL OR p_claim_generation < 1
    OR p_event_type NOT IN (
      'task_created','task_planned','task_queued','task_claimed','task_started',
      'task_progress','task_paused','task_resumed','task_delegated',
      'task_waiting_for_input','task_waiting_for_approval','task_blocked',
      'task_interrupted','task_completed','task_failed','task_cancelled',
      'task_expired','checkpoint_saved','evidence_linked','queue_linked',
      'retry_scheduled'
    )
    OR (p_status IS NOT NULL AND p_status NOT IN (
      'created','planned','queued','waiting_for_input','waiting_for_approval',
      'running','paused','delegated','blocked','interrupted','completed',
      'failed','cancelled','expired'
    ))
    OR p_source_surface NOT IN ('entity_core_web','agent_os_cloud','android_device','local_agent_os')
    OR p_actor_type NOT IN ('user','agent','system','worker','device')
    OR (p_actor_id IS NOT NULL AND length(p_actor_id) NOT BETWEEN 1 AND 120)
    OR (p_summary IS NOT NULL AND length(p_summary) > 500)
    OR (p_summary IS NOT NULL AND NOT public.entity_core_task_text_is_secret_free(p_summary))
    OR jsonb_typeof(p_details_json) <> 'object'
    OR pg_column_size(p_details_json) > 2048
    OR NOT public.entity_core_task_json_is_safe(p_details_json, 0) THEN
    RAISE EXCEPTION 'Entity Core task event is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_task
    FROM public.entity_core_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entity Core task was not found for this account.' USING ERRCODE = '42501';
  END IF;

  -- The task row is locked before the claim row. A takeover uses the same lock order.
  PERFORM public.assert_entity_core_task_execution_claim(
    p_task_id, p_claimant_id, p_claim_generation
  );

  SELECT * INTO v_existing
    FROM public.entity_core_task_events
   WHERE task_id = p_task_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.event_type <> p_event_type
      OR (p_status IS NOT NULL AND v_existing.to_status IS DISTINCT FROM p_status)
      OR v_existing.source_surface <> p_source_surface
      OR v_existing.actor_type <> p_actor_type
      OR v_existing.actor_id IS DISTINCT FROM p_actor_id
      OR v_existing.summary IS DISTINCT FROM NULLIF(trim(p_summary), '')
      OR v_existing.details_json <> p_details_json THEN
      RAISE EXCEPTION 'Entity Core event idempotency key was reused for different event content.'
        USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'taskId', p_task_id, 'sequence', v_existing.sequence,
      'version', v_task.version, 'status', v_task.status, 'duplicate', true
    );
  END IF;

  IF v_task.version <> p_expected_version THEN
    RAISE EXCEPTION 'Entity Core task version conflict. Refresh the canonical task before retrying.'
      USING ERRCODE = '40001';
  END IF;

  v_status := COALESCE(p_status, v_task.status);
  IF p_event_type = 'task_created'
    OR (p_event_type = 'task_planned' AND v_status <> 'planned')
    OR (p_event_type = 'task_queued' AND v_status <> 'queued')
    OR (p_event_type IN ('task_claimed','task_started','task_resumed') AND v_status <> 'running')
    OR (p_event_type = 'task_paused' AND v_status <> 'paused')
    OR (p_event_type = 'task_delegated' AND v_status <> 'delegated')
    OR (p_event_type = 'task_waiting_for_input' AND v_status <> 'waiting_for_input')
    OR (p_event_type = 'task_waiting_for_approval' AND v_status <> 'waiting_for_approval')
    OR (p_event_type = 'task_blocked' AND v_status <> 'blocked')
    OR (p_event_type = 'task_interrupted' AND v_status <> 'interrupted')
    OR (p_event_type = 'task_completed' AND v_status <> 'completed')
    OR (p_event_type = 'task_failed' AND v_status <> 'failed')
    OR (p_event_type = 'task_cancelled' AND v_status <> 'cancelled')
    OR (p_event_type = 'task_expired' AND v_status <> 'expired') THEN
    RAISE EXCEPTION 'Entity Core task event type does not match its task status.'
      USING ERRCODE = '22023';
  END IF;
  IF v_status <> v_task.status
    AND NOT public.entity_core_task_transition_allowed(v_task.status, v_status) THEN
    RAISE EXCEPTION 'Entity Core task status transition is not allowed.'
      USING ERRCODE = '22023';
  END IF;
  v_event_sequence := v_task.event_sequence + 1;

  INSERT INTO public.entity_core_task_events (
    task_id, user_id, sequence, idempotency_key, event_type,
    from_status, to_status, source_surface, actor_type, actor_id,
    summary, details_json
  ) VALUES (
    p_task_id, v_user_id, v_event_sequence, p_idempotency_key, p_event_type,
    v_task.status, v_status, p_source_surface, p_actor_type, p_actor_id,
    NULLIF(trim(p_summary), ''), p_details_json
  );

  UPDATE public.entity_core_tasks
     SET status = v_status,
         summary = COALESCE(NULLIF(trim(p_summary), ''), summary),
         version = version + 1,
         event_sequence = v_event_sequence,
         updated_at = now(),
         completed_at = CASE WHEN v_status IN ('completed','failed','cancelled','expired')
           THEN COALESCE(completed_at, now()) ELSE NULL END
   WHERE task_id = p_task_id AND user_id = v_user_id
   RETURNING * INTO v_task;

  RETURN jsonb_build_object(
    'taskId', v_task.task_id, 'sequence', v_event_sequence,
    'version', v_task.version, 'status', v_task.status, 'duplicate', false
  );
END;
$function$;

CREATE FUNCTION public.save_entity_core_task_checkpoint(
  p_task_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid,
  p_agent_id text,
  p_step_id text,
  p_phase text,
  p_progress integer,
  p_state_json jsonb DEFAULT '{}'::jsonb,
  p_source_surface text DEFAULT 'entity_core_web',
  p_source_sequence integer DEFAULT NULL,
  p_claimant_id uuid DEFAULT NULL,
  p_claim_generation bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.entity_core_tasks%ROWTYPE;
  v_existing public.entity_core_task_checkpoints%ROWTYPE;
  v_sequence integer;
  v_event_sequence bigint;
  v_actor_type text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_idempotency_key IS NULL OR p_agent_id IS NULL OR p_step_id IS NULL
    OR p_phase IS NULL OR p_source_surface IS NULL
    OR p_claimant_id IS NULL OR p_claim_generation IS NULL OR p_claim_generation < 1
    OR p_agent_id NOT IN ('commander','data-scout','quant-strategist','risk-auditor','ux-intelligence','evolution-agent')
    OR length(trim(p_step_id)) NOT BETWEEN 1 AND 120
    OR p_phase NOT IN ('started','progress','completed','waiting','failed')
    OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
    OR p_source_surface NOT IN ('entity_core_web','agent_os_cloud','android_device','local_agent_os')
    OR (p_source_sequence IS NOT NULL AND p_source_sequence < 1)
    OR jsonb_typeof(p_state_json) <> 'object'
    OR pg_column_size(p_state_json) > 8000
    OR NOT public.entity_core_task_json_is_safe(p_state_json, 0) THEN
    RAISE EXCEPTION 'Entity Core checkpoint is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_task
    FROM public.entity_core_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entity Core task was not found for this account.' USING ERRCODE = '42501';
  END IF;

  PERFORM public.assert_entity_core_task_execution_claim(
    p_task_id, p_claimant_id, p_claim_generation
  );

  SELECT * INTO v_existing
    FROM public.entity_core_task_checkpoints
   WHERE task_id = p_task_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.source_surface <> p_source_surface
      OR v_existing.source_sequence IS DISTINCT FROM p_source_sequence
      OR v_existing.agent_id <> p_agent_id
      OR v_existing.step_id <> trim(p_step_id)
      OR v_existing.phase <> p_phase
      OR v_existing.progress <> p_progress
      OR v_existing.state_json <> p_state_json THEN
      RAISE EXCEPTION 'Entity Core checkpoint idempotency key was reused for different checkpoint content.'
        USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'taskId', p_task_id, 'sequence', v_existing.sequence,
      'version', v_task.version, 'duplicate', true
    );
  END IF;
  IF v_task.version <> p_expected_version THEN
    RAISE EXCEPTION 'Entity Core task version conflict. Refresh the canonical task before retrying.'
      USING ERRCODE = '40001';
  END IF;

  v_sequence := v_task.checkpoint_sequence + 1;
  v_event_sequence := v_task.event_sequence + 1;
  v_actor_type := CASE
    WHEN p_source_surface = 'android_device' THEN 'device'
    WHEN p_source_surface IN ('agent_os_cloud','local_agent_os') THEN 'worker'
    ELSE 'agent'
  END;

  INSERT INTO public.entity_core_task_checkpoints (
    task_id, user_id, sequence, idempotency_key, source_surface,
    source_sequence, agent_id, step_id, phase, progress, state_json
  ) VALUES (
    p_task_id, v_user_id, v_sequence, p_idempotency_key, p_source_surface,
    p_source_sequence, p_agent_id, trim(p_step_id), p_phase, p_progress, p_state_json
  );
  INSERT INTO public.entity_core_task_events (
    task_id, user_id, sequence, idempotency_key, event_type,
    from_status, to_status, source_surface, actor_type, actor_id,
    summary, details_json
  ) VALUES (
    p_task_id, v_user_id, v_event_sequence, p_idempotency_key, 'checkpoint_saved',
    v_task.status, v_task.status, p_source_surface, v_actor_type, p_agent_id,
    'An agent execution checkpoint was saved.',
    jsonb_build_object('checkpointSequence', v_sequence, 'stepId', trim(p_step_id),
      'phase', p_phase, 'progress', p_progress)
  );
  UPDATE public.entity_core_tasks
     SET checkpoint_sequence = v_sequence,
         event_sequence = v_event_sequence,
         version = version + 1,
         updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id
   RETURNING * INTO v_task;
  RETURN jsonb_build_object(
    'taskId', p_task_id, 'sequence', v_sequence,
    'eventSequence', v_event_sequence, 'version', v_task.version, 'duplicate', false
  );
END;
$function$;

-- Lease time is checked using wall-clock time after row locks are acquired.
-- now() is fixed at transaction start and is unsafe for an expired-lease takeover.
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
      CASE WHEN p_source_surface = 'android_device' THEN 'device'
        WHEN p_source_surface IN ('agent_os_cloud','local_agent_os') THEN 'worker'
        ELSE 'system' END,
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

REVOKE ALL ON FUNCTION public.record_entity_core_task_event(uuid,bigint,uuid,text,text,text,jsonb,text,text,text,uuid,bigint)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.save_entity_core_task_checkpoint(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer,uuid,bigint)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.record_entity_core_task_event(uuid,bigint,uuid,text,text,text,jsonb,text,text,text,uuid,bigint)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_entity_core_task_checkpoint(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer,uuid,bigint)
  TO authenticated;

COMMIT;
