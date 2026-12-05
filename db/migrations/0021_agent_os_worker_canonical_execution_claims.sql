-- Fence Agent OS worker mirroring and lease renewal through the canonical Entity Core claim.
-- This migration changes database contracts only; it does not create or activate a worker trigger/schedule.
BEGIN;

-- The pre-existing worker RPCs are owned by this NOLOGIN role.
-- Temporarily assume its ownership for CREATE OR REPLACE, then revoke membership before commit.
GRANT agent_os_execution_owner TO neondb_owner;

ALTER TABLE public.agent_os_job_queue
  ADD COLUMN IF NOT EXISTS entity_core_claimant_id uuid,
  ADD COLUMN IF NOT EXISTS entity_core_claim_generation bigint;

GRANT UPDATE (entity_core_claimant_id, entity_core_claim_generation)
  ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid='public.agent_os_job_queue'::regclass
       AND conname='agent_os_job_queue_entity_core_claim_shape'
  ) THEN
    ALTER TABLE public.agent_os_job_queue
      ADD CONSTRAINT agent_os_job_queue_entity_core_claim_shape
      CHECK (
        (entity_core_claimant_id IS NULL AND entity_core_claim_generation IS NULL)
        OR
        (entity_core_claimant_id IS NOT NULL AND entity_core_claim_generation >= 1)
      );
  END IF;
END;
$constraints$;

CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution_for_agent_os(
  p_task_id uuid,
  p_user_id uuid,
  p_claimant_id uuid,
  p_lease_seconds integer DEFAULT 180
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
  v_generation bigint;
  v_expires_at timestamptz;
  v_event_sequence bigint;
  v_was_active boolean := false;
BEGIN
  IF p_task_id IS NULL OR p_user_id IS NULL OR p_claimant_id IS NULL
    OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 180 THEN
    RAISE EXCEPTION 'The Agent OS canonical execution claim is invalid.' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_task
    FROM public.entity_core_tasks
   WHERE task_id=p_task_id AND user_id=p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The Agent OS canonical Entity Core task was not found for this account.' USING ERRCODE='42501';
  END IF;
  IF v_task.execution_policy NOT IN ('foreground_user_initiated','manual_only')
    OR v_task.status IN ('waiting_for_approval','delegated','completed','failed','cancelled','expired') THEN
    RETURN jsonb_build_object('acquired',false,'reason','not_runnable','taskId',p_task_id,'status',v_task.status,'version',v_task.version);
  END IF;

  SELECT * INTO v_claim
    FROM public.entity_core_task_execution_claims
   WHERE task_id=p_task_id AND user_id=p_user_id
   FOR UPDATE;
  IF FOUND THEN
    v_was_active := v_claim.lease_expires_at > clock_timestamp();
    IF v_was_active AND v_claim.claimant_id <> p_claimant_id THEN
      RETURN jsonb_build_object(
        'acquired',false,'reason','already_claimed','taskId',p_task_id,
        'leaseExpiresAt',v_claim.lease_expires_at,'status',v_task.status,'version',v_task.version
      );
    END IF;
    IF v_was_active AND v_claim.claimant_id = p_claimant_id THEN
      v_generation := v_claim.claim_generation;
    ELSE
      v_generation := v_claim.claim_generation+1;
    END IF;
  ELSE
    v_generation := 1;
  END IF;

  v_expires_at := clock_timestamp()+make_interval(secs=>p_lease_seconds);
  INSERT INTO public.entity_core_task_execution_claims(
    task_id,user_id,claimant_id,claim_generation,lease_expires_at,created_at,updated_at
  ) VALUES(p_task_id,p_user_id,p_claimant_id,v_generation,v_expires_at,clock_timestamp(),clock_timestamp())
  ON CONFLICT(task_id) DO UPDATE
    SET claimant_id=EXCLUDED.claimant_id,
        claim_generation=EXCLUDED.claim_generation,
        lease_expires_at=EXCLUDED.lease_expires_at,
        updated_at=clock_timestamp();

  IF NOT (v_was_active AND v_claim.claimant_id=p_claimant_id) THEN
    v_event_sequence:=v_task.event_sequence+1;
    INSERT INTO public.entity_core_task_events(
      task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
      source_surface,actor_type,actor_id,summary,details_json
    ) VALUES(
      p_task_id,p_user_id,v_event_sequence,gen_random_uuid(),'task_claimed',
      v_task.status,'running','agent_os_cloud','worker','agent-os-worker',
      'The Agent OS worker acquired the canonical Entity Core execution lease.',
      jsonb_build_object('claimGeneration',v_generation,'leaseSeconds',p_lease_seconds)
    );
    UPDATE public.entity_core_tasks
       SET status='running',version=version+1,event_sequence=v_event_sequence,
           completed_at=NULL,updated_at=clock_timestamp()
     WHERE task_id=p_task_id AND user_id=p_user_id
     RETURNING * INTO v_task;
  END IF;

  RETURN jsonb_build_object(
    'acquired',true,'taskId',p_task_id,'claimantId',p_claimant_id,
    'generation',v_generation,'leaseExpiresAt',v_expires_at,
    'status',v_task.status,'version',v_task.version
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.renew_entity_core_task_execution_claim_for_agent_os(
  p_task_id uuid,
  p_user_id uuid,
  p_claimant_id uuid,
  p_generation bigint,
  p_lease_seconds integer DEFAULT 180
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
BEGIN
  IF p_task_id IS NULL OR p_user_id IS NULL OR p_claimant_id IS NULL
    OR p_generation IS NULL OR p_generation < 1
    OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 180 THEN
    RAISE EXCEPTION 'The Agent OS canonical lease renewal is invalid.' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id=p_task_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO v_claim FROM public.entity_core_task_execution_claims
   WHERE task_id=p_task_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND
    OR v_claim.claimant_id IS DISTINCT FROM p_claimant_id
    OR v_claim.claim_generation IS DISTINCT FROM p_generation
    OR v_claim.lease_expires_at<=clock_timestamp() THEN
    RETURN false;
  END IF;
  UPDATE public.entity_core_task_execution_claims
     SET lease_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),
         updated_at=clock_timestamp()
   WHERE task_id=p_task_id AND user_id=p_user_id
     AND claimant_id=p_claimant_id AND claim_generation=p_generation
     AND lease_expires_at>clock_timestamp();
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_entity_core_task_execution_claim_for_agent_os(
  p_task_id uuid,
  p_user_id uuid,
  p_claimant_id uuid,
  p_generation bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_task public.entity_core_tasks%ROWTYPE;
  v_released boolean := false;
BEGIN
  IF p_task_id IS NULL OR p_user_id IS NULL OR p_claimant_id IS NULL
    OR p_generation IS NULL OR p_generation < 1 THEN
    RAISE EXCEPTION 'The Agent OS canonical lease release is invalid.' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id=p_task_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.entity_core_task_execution_claims
     SET lease_expires_at=LEAST(lease_expires_at,clock_timestamp()),
         updated_at=clock_timestamp()
   WHERE task_id=p_task_id AND user_id=p_user_id
     AND claimant_id=p_claimant_id AND claim_generation=p_generation
   RETURNING true INTO v_released;
  RETURN COALESCE(v_released,false);
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_entity_core_task_execution_for_agent_os(uuid,uuid,uuid,integer)
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
REVOKE ALL ON FUNCTION public.renew_entity_core_task_execution_claim_for_agent_os(uuid,uuid,uuid,bigint,integer)
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
REVOKE ALL ON FUNCTION public.release_entity_core_task_execution_claim_for_agent_os(uuid,uuid,uuid,bigint)
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
GRANT EXECUTE ON FUNCTION public.claim_entity_core_task_execution_for_agent_os(uuid,uuid,uuid,integer)
  TO agent_os_execution_owner, neondb_owner;
GRANT EXECUTE ON FUNCTION public.renew_entity_core_task_execution_claim_for_agent_os(uuid,uuid,uuid,bigint,integer)
  TO agent_os_execution_owner, neondb_owner;
GRANT EXECUTE ON FUNCTION public.release_entity_core_task_execution_claim_for_agent_os(uuid,uuid,uuid,bigint)
  TO agent_os_execution_owner, neondb_owner;

-- The worker execution role deliberately has no direct SELECT access to the
-- canonical task or claim tables. These narrow SECURITY DEFINER helpers expose
-- only queue-retirement and task-runnable decisions to that role.
CREATE OR REPLACE FUNCTION public.retire_superseded_agent_os_jobs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_retired integer := 0;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status='failed_terminal',
         execution_policy='manual_only',
         completed_at=clock_timestamp(),
         failure_code='lease_expired',
         lease_token_hash=NULL,
         lease_expires_at=NULL,
         worker_id=NULL,
         updated_at=clock_timestamp()
    FROM public.entity_core_tasks t
   WHERE t.task_id=q.entity_core_task_id AND t.user_id=q.user_id
     AND q.status IN ('queued','failed_retryable')
     AND q.execution_policy='background_authorized'
     AND (
       t.status IN ('completed','failed','cancelled','expired')
       OR EXISTS (
         SELECT 1 FROM public.entity_core_task_execution_claims c
          WHERE c.task_id=t.task_id AND c.user_id=q.user_id
            AND c.lease_expires_at>clock_timestamp()
            AND (
              q.entity_core_claimant_id IS DISTINCT FROM c.claimant_id
              OR q.entity_core_claim_generation IS DISTINCT FROM c.claim_generation
            )
       )
     );
  GET DIAGNOSTICS v_retired = ROW_COUNT;
  RETURN v_retired;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agent_os_entity_core_task_is_claimable(
  p_task_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.entity_core_tasks t
     WHERE t.task_id=p_task_id
       AND t.user_id=p_user_id
       AND t.execution_policy IN ('foreground_user_initiated','manual_only')
       AND t.status NOT IN ('waiting_for_approval','delegated','completed','failed','cancelled','expired')
       AND NOT EXISTS (
         SELECT 1
           FROM public.entity_core_task_execution_claims c
          WHERE c.task_id=t.task_id
            AND c.user_id=t.user_id
            AND c.lease_expires_at>clock_timestamp()
       )
  );
$function$;

REVOKE ALL ON FUNCTION public.retire_superseded_agent_os_jobs()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
REVOKE ALL ON FUNCTION public.agent_os_entity_core_task_is_claimable(uuid,uuid)
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
GRANT EXECUTE ON FUNCTION public.retire_superseded_agent_os_jobs()
  TO agent_os_execution_owner, neondb_owner;
GRANT EXECUTE ON FUNCTION public.agent_os_entity_core_task_is_claimable(uuid,uuid)
  TO agent_os_execution_owner, neondb_owner;

CREATE OR REPLACE FUNCTION public.claim_agent_os_job(
  p_worker_id text,
  p_lease_seconds integer DEFAULT 120
)
RETURNS TABLE (
  job_id uuid,
  user_id uuid,
  task_type text,
  requested_agent_id text,
  objective text,
  input_json jsonb,
  attempt_count smallint,
  max_attempts smallint,
  lease_token uuid,
  lease_expires_at timestamptz,
  consent_policy_version text,
  provider_class text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_job record;
  v_slot public.agent_os_worker_slots%ROWTYPE;
  v_token uuid;
  v_lease_expires timestamptz;
  v_claimant_id uuid;
  v_claim_generation bigint;
  v_canonical_claim jsonb;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE='22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_slot FROM public.agent_os_worker_slots WHERE slot_id=true FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The global worker slot is not initialized.' USING ERRCODE='55000'; END IF;
  IF v_slot.job_id IS NOT NULL AND v_slot.lease_expires_at>clock_timestamp() THEN RETURN; END IF;
  IF v_slot.job_id IS NOT NULL THEN
    UPDATE public.agent_os_worker_slots SET job_id=NULL,worker_id=NULL,lease_token_hash=NULL,lease_expires_at=NULL
     WHERE slot_id=true;
  END IF;

  WITH expired_leases AS (
    SELECT q.job_id,q.status,q.attempt_count,q.max_attempts,
           EXISTS (
             SELECT 1 FROM (
               SELECT c.event_type,c.expires_at,c.objective_hash
                 FROM public.agent_os_job_execution_consent_events c
                WHERE c.job_id=q.job_id AND c.user_id=q.user_id
                ORDER BY c.consent_event_id DESC LIMIT 1
             ) latest
            WHERE latest.event_type='granted' AND latest.expires_at>clock_timestamp()
              AND latest.objective_hash=public.agent_os_job_objective_hash(
                q.task_type,q.requested_agent_id,q.objective,q.input_json
              )
           ) AS consent_valid
      FROM public.agent_os_job_queue q
     WHERE q.status IN ('leased','running','cancel_requested')
       AND q.lease_expires_at<=clock_timestamp()
  )
  UPDATE public.agent_os_job_queue q
     SET status=CASE
           WHEN e.status='cancel_requested' THEN 'cancelled'
           WHEN NOT e.consent_valid THEN 'expired'
           WHEN e.attempt_count<e.max_attempts THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         execution_policy=CASE WHEN e.consent_valid AND e.status<>'cancel_requested'
           THEN q.execution_policy ELSE 'manual_only' END,
         cancelled_at=CASE WHEN e.status='cancel_requested' THEN clock_timestamp() ELSE NULL END,
         completed_at=CASE WHEN e.status='cancel_requested' OR NOT e.consent_valid
           OR e.attempt_count>=e.max_attempts THEN clock_timestamp() ELSE NULL END,
         failure_code=CASE WHEN e.status='cancel_requested' THEN NULL
           WHEN NOT e.consent_valid THEN 'consent_expired' ELSE 'lease_expired' END,
         lease_token_hash=NULL,lease_expires_at=NULL,worker_id=NULL,updated_at=clock_timestamp()
    FROM expired_leases e WHERE q.job_id=e.job_id;

  UPDATE public.agent_os_job_queue q
     SET status='expired',execution_policy='manual_only',completed_at=clock_timestamp(),
         failure_code='consent_expired',updated_at=clock_timestamp()
   WHERE q.status IN ('queued','failed_retryable')
     AND q.execution_policy='background_authorized'
     AND NOT EXISTS (
       SELECT 1 FROM (
         SELECT c.event_type,c.expires_at,c.objective_hash
           FROM public.agent_os_job_execution_consent_events c
          WHERE c.job_id=q.job_id AND c.user_id=q.user_id
          ORDER BY c.consent_event_id DESC LIMIT 1
       ) latest
       WHERE latest.event_type='granted' AND latest.expires_at>clock_timestamp()
         AND latest.objective_hash=public.agent_os_job_objective_hash(
           q.task_type,q.requested_agent_id,q.objective,q.input_json
         )
     );

  -- SECURITY DEFINER helper keeps canonical task/claim table privileges closed to the worker role.
  PERFORM public.retire_superseded_agent_os_jobs();

  SELECT q.job_id,q.user_id,q.task_type,q.requested_agent_id,q.objective,
         q.input_json,q.attempt_count,q.max_attempts,latest.policy_version,latest.provider_class,
         q.entity_core_task_id
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type,c.policy_version,c.provider_class,c.objective_hash,c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id=q.job_id AND c.user_id=q.user_id
       ORDER BY c.consent_event_id DESC LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued','failed_retryable')
     AND q.execution_policy='background_authorized'
     AND q.available_at<=clock_timestamp()
     AND latest.event_type='granted'
     AND latest.expires_at>clock_timestamp()
     AND latest.objective_hash=public.agent_os_job_objective_hash(
       q.task_type,q.requested_agent_id,q.objective,q.input_json
     )
     AND public.agent_os_entity_core_task_is_claimable(q.entity_core_task_id,q.user_id)
   ORDER BY q.available_at ASC,q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN RETURN; END IF;
  IF v_job.entity_core_task_id IS NULL THEN
    RAISE EXCEPTION 'The Agent OS queue task has no canonical Entity Core task.' USING ERRCODE='55000';
  END IF;

  v_claimant_id:=gen_random_uuid();
  v_canonical_claim:=public.claim_entity_core_task_execution_for_agent_os(
    v_job.entity_core_task_id,v_job.user_id,v_claimant_id,LEAST(p_lease_seconds,180)
  );
  IF COALESCE((v_canonical_claim->>'acquired')::boolean,false) IS NOT TRUE THEN
    RETURN;
  END IF;
  v_claim_generation:=(v_canonical_claim->>'generation')::bigint;
  IF v_claim_generation IS NULL OR v_claim_generation<1 THEN
    RAISE EXCEPTION 'The canonical Agent OS claim returned an invalid generation.' USING ERRCODE='55000';
  END IF;

  v_token:=gen_random_uuid();
  v_lease_expires:=clock_timestamp()+make_interval(secs=>p_lease_seconds);
  UPDATE public.agent_os_job_queue q
     SET status='leased',attempt_count=q.attempt_count+1,
         lease_token_hash=encode(sha256(convert_to(v_token::text,'UTF8')),'hex'),
         lease_expires_at=v_lease_expires,worker_id=p_worker_id,worker_build=NULL,
         started_at=NULL,completed_at=NULL,cancelled_at=NULL,failure_code=NULL,
         result_json=NULL,result_sha256=NULL,
         entity_core_claimant_id=v_claimant_id,
         entity_core_claim_generation=v_claim_generation,
         updated_at=clock_timestamp()
   WHERE q.job_id=v_job.job_id;
  UPDATE public.agent_os_worker_slots
     SET job_id=v_job.job_id,worker_id=p_worker_id,
         lease_token_hash=encode(sha256(convert_to(v_token::text,'UTF8')),'hex'),
         lease_expires_at=v_lease_expires
   WHERE slot_id=true;

  RETURN QUERY SELECT v_job.job_id,v_job.user_id,v_job.task_type,
    v_job.requested_agent_id,v_job.objective,v_job.input_json,
    (v_job.attempt_count+1)::smallint,v_job.max_attempts,
    v_token,v_lease_expires,v_job.policy_version,v_job.provider_class;
END;
$function$;

CREATE OR REPLACE FUNCTION public.renew_agent_os_job_lease(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_lease_seconds integer DEFAULT 120
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_updated integer;
  v_slot public.agent_os_worker_slots%ROWTYPE;
  v_job record;
  v_new_expiration timestamptz;
  v_renewed boolean;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_slot FROM public.agent_os_worker_slots WHERE slot_id=true FOR UPDATE;
  IF NOT FOUND OR v_slot.job_id IS DISTINCT FROM p_job_id
     OR v_slot.worker_id IS DISTINCT FROM p_worker_id
     OR v_slot.lease_token_hash IS DISTINCT FROM encode(sha256(convert_to(p_lease_token::text,'UTF8')),'hex')
     OR v_slot.lease_expires_at<=clock_timestamp() THEN
    RETURN false;
  END IF;
  SELECT q.user_id,q.entity_core_task_id,q.entity_core_claimant_id,q.entity_core_claim_generation
    INTO v_job FROM public.agent_os_job_queue q
   WHERE q.job_id=p_job_id AND q.worker_id=p_worker_id AND q.status='running'
     AND q.lease_token_hash=encode(sha256(convert_to(p_lease_token::text,'UTF8')),'hex')
     AND q.lease_expires_at>clock_timestamp()
   FOR UPDATE;
  IF NOT FOUND OR v_job.entity_core_task_id IS NULL
     OR v_job.entity_core_claimant_id IS NULL OR v_job.entity_core_claim_generation IS NULL THEN
    RETURN false;
  END IF;

  v_renewed:=public.renew_entity_core_task_execution_claim_for_agent_os(
    v_job.entity_core_task_id,v_job.user_id,v_job.entity_core_claimant_id,
    v_job.entity_core_claim_generation,LEAST(p_lease_seconds,180)
  );
  IF NOT v_renewed THEN RETURN false; END IF;

  v_new_expiration:=clock_timestamp()+make_interval(secs=>p_lease_seconds);
  UPDATE public.agent_os_job_queue q
     SET lease_expires_at=v_new_expiration,updated_at=clock_timestamp()
   WHERE q.job_id=p_job_id AND q.worker_id=p_worker_id AND q.status='running'
     AND q.lease_token_hash=encode(sha256(convert_to(p_lease_token::text,'UTF8')),'hex')
     AND q.lease_expires_at>clock_timestamp();
  GET DIAGNOSTICS v_updated=ROW_COUNT;
  IF v_updated<>1 THEN
    PERFORM public.release_entity_core_task_execution_claim_for_agent_os(
      v_job.entity_core_task_id,v_job.user_id,v_job.entity_core_claimant_id,v_job.entity_core_claim_generation
    );
    RETURN false;
  END IF;
  UPDATE public.agent_os_worker_slots
     SET lease_expires_at=v_new_expiration
   WHERE slot_id=true AND job_id=p_job_id AND worker_id=p_worker_id
     AND lease_token_hash=v_slot.lease_token_hash;
  IF NOT FOUND THEN
    PERFORM public.release_entity_core_task_execution_claim_for_agent_os(
      v_job.entity_core_task_id,v_job.user_id,v_job.entity_core_claimant_id,v_job.entity_core_claim_generation
    );
    RETURN false;
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_job public.agent_os_job_queue%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
  v_claim_found boolean := false;
  v_claim_matches boolean := false;
  v_expiry_event boolean := false;
  v_status text;
  v_event_type text;
  v_sequence bigint;
  v_previous_status text;
  v_failure_code text;
BEGIN
  IF NEW.event_type IN ('queued','leased') THEN
    -- The secure linker records task creation and the canonical lease RPC records task_claimed.
    RETURN NEW;
  END IF;
  SELECT * INTO v_job FROM public.agent_os_job_queue
   WHERE job_id=NEW.job_id AND user_id=NEW.user_id;
  IF NOT FOUND OR v_job.entity_core_task_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id=v_job.entity_core_task_id AND user_id=NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_previous_status:=v_task.status;
  v_failure_code:=NEW.details_json->>'failureCode';

  -- A user cancellation is an account-owner action. It invalidates any worker lease
  -- before the old worker can commit another event or checkpoint.
  IF v_job.status='cancel_requested' THEN
    IF public.entity_core_task_transition_allowed(v_task.status,'cancelled') THEN
      UPDATE public.entity_core_tasks
         SET status='cancelled',version=version+1,event_sequence=event_sequence+1,
             completed_at=COALESCE(completed_at,clock_timestamp()),updated_at=clock_timestamp()
       WHERE task_id=v_task.task_id AND user_id=NEW.user_id
       RETURNING * INTO v_task;
      INSERT INTO public.entity_core_task_events(
        task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
        source_surface,actor_type,actor_id,summary,details_json
      ) VALUES(
        v_task.task_id,NEW.user_id,v_task.event_sequence,NEW.event_id,'task_cancelled',
        v_previous_status,v_task.status,'agent_os_cloud','user',NEW.user_id::text,
        'The account owner cancelled the Agent OS task.',
        jsonb_build_object('queueType','agent_os_job_queue','queueEventId',NEW.event_id)
      ) ON CONFLICT(task_id,idempotency_key) DO NOTHING;
    END IF;
    UPDATE public.entity_core_task_execution_claims
       SET lease_expires_at=LEAST(lease_expires_at,clock_timestamp()),updated_at=clock_timestamp()
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id;
    RETURN NEW;
  END IF;

  -- Cancellation of a job that was never claimed still needs to cancel its
  -- canonical parent. If it was claimed before, only that exact generation
  -- may cancel the parent; an older queue row must not cancel a newer owner.
  IF v_job.status='cancelled' THEN
    IF v_task.status='cancelled' THEN RETURN NEW; END IF;
    SELECT * INTO v_claim FROM public.entity_core_task_execution_claims
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id FOR UPDATE;
    v_claim_found:=FOUND;
    v_claim_matches:=v_claim_found
      AND v_job.entity_core_claimant_id IS NOT NULL
      AND v_job.entity_core_claim_generation IS NOT NULL
      AND v_claim.claimant_id=v_job.entity_core_claimant_id
      AND v_claim.claim_generation=v_job.entity_core_claim_generation;
    IF NOT v_claim_matches
      AND NOT (v_job.entity_core_claim_generation IS NULL AND NOT v_claim_found) THEN
      -- Queue event belongs to an obsolete generation or another active surface.
      RETURN NEW;
    END IF;
    IF public.entity_core_task_transition_allowed(v_task.status,'cancelled') THEN
      UPDATE public.entity_core_tasks
         SET status='cancelled',version=version+1,event_sequence=event_sequence+1,
             completed_at=COALESCE(completed_at,clock_timestamp()),updated_at=clock_timestamp()
       WHERE task_id=v_task.task_id AND user_id=NEW.user_id
       RETURNING * INTO v_task;
      INSERT INTO public.entity_core_task_events(
        task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
        source_surface,actor_type,actor_id,summary,details_json
      ) VALUES(
        v_task.task_id,NEW.user_id,v_task.event_sequence,NEW.event_id,'task_cancelled',
        v_previous_status,v_task.status,'agent_os_cloud','user',NEW.user_id::text,
        'The account owner cancelled the queued Agent OS task.',
        jsonb_build_object('queueType','agent_os_job_queue','queueEventId',NEW.event_id,
          'claimGeneration',v_job.entity_core_claim_generation)
      ) ON CONFLICT(task_id,idempotency_key) DO NOTHING;
    END IF;
    IF v_claim_matches THEN
      UPDATE public.entity_core_task_execution_claims
         SET lease_expires_at=LEAST(lease_expires_at,clock_timestamp()),updated_at=clock_timestamp()
       WHERE task_id=v_task.task_id AND user_id=NEW.user_id
         AND claimant_id=v_job.entity_core_claimant_id
         AND claim_generation=v_job.entity_core_claim_generation;
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO v_claim FROM public.entity_core_task_execution_claims
   WHERE task_id=v_task.task_id AND user_id=NEW.user_id FOR UPDATE;
  v_claim_found:=FOUND;
  v_claim_matches:=v_claim_found
    AND v_job.entity_core_claimant_id IS NOT NULL
    AND v_job.entity_core_claim_generation IS NOT NULL
    AND v_claim.claimant_id=v_job.entity_core_claimant_id
    AND v_claim.claim_generation=v_job.entity_core_claim_generation;
  v_expiry_event:=v_job.status IN ('failed_retryable','failed_terminal','expired')
    AND v_failure_code IN ('lease_expired','consent_expired');
  -- A queue record may outlive the canonical task after another surface completes it.
  -- Its lease-expiry cleanup must not append a failure event to an already-terminal task.
  IF v_expiry_event AND v_task.status IN ('completed','failed','cancelled','expired') THEN
    RETURN NEW;
  END IF;
  IF NOT v_claim_matches THEN
    -- A stale queue generation must not overwrite a newer web/device owner.
    IF v_expiry_event AND v_claim_found THEN RETURN NEW; END IF;
    -- A never-claimed job may expire solely because its explicit consent expired,
    -- but only when there is no canonical claim held by another execution surface.
    IF NOT (v_job.status='expired' AND v_failure_code='consent_expired'
      AND v_job.entity_core_claim_generation IS NULL AND NOT v_claim_found) THEN
      IF v_expiry_event THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'The Agent OS queue no longer owns the canonical Entity Core claim.' USING ERRCODE='42501';
    END IF;
  ELSIF v_claim.lease_expires_at<=clock_timestamp() AND NOT v_expiry_event THEN
    RAISE EXCEPTION 'The Agent OS canonical execution lease expired before its queue write.' USING ERRCODE='42501';
  END IF;

  v_status:=CASE v_job.status
    WHEN 'queued' THEN 'queued'
    WHEN 'leased' THEN 'running'
    WHEN 'running' THEN 'running'
    WHEN 'cancel_requested' THEN 'running'
    WHEN 'succeeded' THEN 'completed'
    WHEN 'failed_retryable' THEN 'interrupted'
    WHEN 'failed_terminal' THEN 'failed'
    WHEN 'cancelled' THEN 'cancelled'
    WHEN 'expired' THEN 'expired'
    ELSE v_task.status
  END;
  v_event_type:=CASE NEW.event_type
    WHEN 'running' THEN 'task_started'
    WHEN 'cancel_requested' THEN 'task_progress'
    WHEN 'succeeded' THEN 'task_completed'
    WHEN 'failed_retryable' THEN 'task_interrupted'
    WHEN 'failed_terminal' THEN 'task_failed'
    WHEN 'cancelled' THEN 'task_cancelled'
    WHEN 'expired' THEN 'task_expired'
    ELSE 'task_progress'
  END;

  IF v_status<>v_task.status AND public.entity_core_task_transition_allowed(v_task.status,v_status) THEN
    UPDATE public.entity_core_tasks
       SET status=v_status,version=version+1,event_sequence=event_sequence+1,
           updated_at=clock_timestamp(),
           completed_at=CASE WHEN v_status IN ('completed','failed','cancelled','expired')
             THEN COALESCE(completed_at,clock_timestamp()) ELSE NULL END
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id
     RETURNING * INTO v_task;
  ELSE
    UPDATE public.entity_core_tasks
       SET version=version+1,event_sequence=event_sequence+1,updated_at=clock_timestamp()
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id
     RETURNING * INTO v_task;
  END IF;
  v_sequence:=v_task.event_sequence;
  INSERT INTO public.entity_core_task_events(
    task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
    source_surface,actor_type,actor_id,summary,details_json
  ) VALUES(
    v_task.task_id,NEW.user_id,v_sequence,NEW.event_id,v_event_type,
    v_previous_status,v_task.status,'agent_os_cloud','worker',NEW.job_id::text,
    'Mirrored a fenced Agent OS queue event into the canonical Entity Core task ledger.',
    jsonb_build_object('queueType','agent_os_job_queue','queueEventId',NEW.event_id,
      'queueEventType',NEW.event_type,'claimGeneration',v_job.entity_core_claim_generation,
      'expiryCleanup',v_expiry_event)
  ) ON CONFLICT(task_id,idempotency_key) DO NOTHING;

  IF v_claim_matches AND v_job.status IN ('succeeded','failed_retryable','failed_terminal','cancelled','expired') THEN
    PERFORM public.release_entity_core_task_execution_claim_for_agent_os(
      v_task.task_id,NEW.user_id,v_job.entity_core_claimant_id,v_job.entity_core_claim_generation
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE agent_os_execution_owner FROM neondb_owner;

COMMIT;
