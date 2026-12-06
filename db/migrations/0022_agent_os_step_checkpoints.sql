-- Durable per-step checkpoints for the persistent Node Agent OS worker.
-- Checkpoints are written directly into the account-owned Entity Core ledger.
-- This adds no worker schedule, trigger, credential, or deployment.
BEGIN;

CREATE OR REPLACE FUNCTION public.save_agent_os_job_checkpoint(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_checkpoint_sequence integer,
  p_step_id text,
  p_phase text,
  p_progress integer,
  p_state_json jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_slot public.agent_os_worker_slots%ROWTYPE;
  v_job public.agent_os_job_queue%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
  v_latest_consent record;
  v_checkpoint public.entity_core_task_checkpoints%ROWTYPE;
  v_lease_hash text;
  v_idempotency_key uuid;
  v_source_sequence integer;
  v_expected_sequence integer;
  v_checkpoint_sequence integer;
  v_event_sequence bigint;
BEGIN
  IF NOT pg_has_role(session_user, 'agent_os_worker', 'MEMBER') THEN
    RAISE EXCEPTION 'Only the restricted Agent OS worker may save worker checkpoints.'
      USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL OR p_worker_id IS NULL
    OR length(p_worker_id) NOT BETWEEN 1 AND 80
    OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$'
    OR p_lease_token IS NULL
    OR p_checkpoint_sequence IS NULL OR p_checkpoint_sequence NOT BETWEEN 1 AND 100
    OR p_step_id IS NULL OR length(trim(p_step_id)) NOT BETWEEN 1 AND 120
    OR p_step_id !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$'
    OR p_phase IS NULL OR p_phase NOT IN ('started','progress','completed','waiting','failed')
    OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
    OR jsonb_typeof(p_state_json) IS DISTINCT FROM 'object'
    OR pg_column_size(p_state_json) > 8000
    OR NOT public.entity_core_task_json_is_safe(p_state_json, 0) THEN
    RAISE EXCEPTION 'The Agent OS checkpoint is invalid or exceeds its supported limits.'
      USING ERRCODE = '22023';
  END IF;

  v_lease_hash := encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  -- Match the worker's existing lock order: singleton slot, queue row, canonical task, claim.
  SELECT * INTO v_slot
    FROM public.agent_os_worker_slots
   WHERE slot_id = true
   FOR UPDATE;
  IF NOT FOUND OR v_slot.job_id IS DISTINCT FROM p_job_id
    OR v_slot.worker_id IS DISTINCT FROM p_worker_id
    OR v_slot.lease_token_hash IS DISTINCT FROM v_lease_hash
    OR v_slot.lease_expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'lease_lost');
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
   FOR UPDATE;
  IF NOT FOUND OR v_job.worker_id IS DISTINCT FROM p_worker_id
    OR v_job.status IS DISTINCT FROM 'running'
    OR v_job.lease_token_hash IS DISTINCT FROM v_lease_hash
    OR v_job.lease_expires_at <= clock_timestamp()
    OR v_job.execution_policy IS DISTINCT FROM 'background_authorized'
    OR v_job.entity_core_task_id IS NULL
    OR v_job.entity_core_claimant_id IS NULL
    OR v_job.entity_core_claim_generation IS NULL THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'lease_lost');
  END IF;

  SELECT latest.event_type, latest.expires_at, latest.objective_hash
    INTO v_latest_consent
    FROM (
      SELECT c.event_type, c.expires_at, c.objective_hash
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = p_job_id AND c.user_id = v_job.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest;
  IF NOT FOUND OR v_latest_consent.event_type IS DISTINCT FROM 'granted'
    OR v_latest_consent.expires_at <= clock_timestamp()
    OR v_latest_consent.objective_hash IS DISTINCT FROM encode(sha256(convert_to(jsonb_build_object(
      'taskType', v_job.task_type,
      'requestedAgentId', v_job.requested_agent_id,
      'objective', v_job.objective,
      'input', v_job.input_json
    )::text, 'UTF8')), 'hex') THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'consent_or_lease_lost');
  END IF;

  SELECT * INTO v_task
    FROM public.entity_core_tasks
   WHERE task_id = v_job.entity_core_task_id
     AND user_id = v_job.user_id
   FOR UPDATE;
  IF NOT FOUND OR v_task.status IS DISTINCT FROM 'running' THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'canonical_task_not_running');
  END IF;

  SELECT * INTO v_claim
    FROM public.entity_core_task_execution_claims
   WHERE task_id = v_task.task_id AND user_id = v_task.user_id
   FOR UPDATE;
  IF NOT FOUND OR v_claim.claimant_id IS DISTINCT FROM v_job.entity_core_claimant_id
    OR v_claim.claim_generation IS DISTINCT FROM v_job.entity_core_claim_generation
    OR v_claim.lease_expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('saved', false, 'reason', 'canonical_claim_lost');
  END IF;

  v_idempotency_key := md5(
    p_job_id::text || ':' || v_job.attempt_count::text || ':' || p_checkpoint_sequence::text
  )::uuid;
  v_source_sequence := ((v_job.attempt_count::integer - 1) * 100) + p_checkpoint_sequence;

  SELECT * INTO v_checkpoint
    FROM public.entity_core_task_checkpoints
   WHERE task_id = v_task.task_id
     AND idempotency_key = v_idempotency_key;
  IF FOUND THEN
    IF v_checkpoint.source_surface IS DISTINCT FROM 'agent_os_cloud'
      OR v_checkpoint.source_sequence IS DISTINCT FROM v_source_sequence
      OR v_checkpoint.agent_id IS DISTINCT FROM v_job.requested_agent_id
      OR v_checkpoint.step_id IS DISTINCT FROM trim(p_step_id)
      OR v_checkpoint.phase IS DISTINCT FROM p_phase
      OR v_checkpoint.progress IS DISTINCT FROM p_progress
      OR v_checkpoint.state_json IS DISTINCT FROM p_state_json THEN
      RAISE EXCEPTION 'An Agent OS checkpoint idempotency key was reused for different content.'
        USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'saved', true,
      'duplicate', true,
      'checkpointSequence', p_checkpoint_sequence,
      'canonicalCheckpointSequence', v_checkpoint.sequence,
      'taskVersion', v_task.version
    );
  END IF;

  SELECT count(*)::integer + 1 INTO v_expected_sequence
    FROM public.entity_core_task_checkpoints
   WHERE task_id = v_task.task_id
     AND source_surface = 'agent_os_cloud'
     AND source_sequence BETWEEN
       ((v_job.attempt_count::integer - 1) * 100) + 1
       AND (v_job.attempt_count::integer * 100);
  IF p_checkpoint_sequence IS DISTINCT FROM v_expected_sequence THEN
    RAISE EXCEPTION 'Agent OS checkpoint sequence is not the next expected value.'
      USING ERRCODE = '22023';
  END IF;

  v_checkpoint_sequence := v_task.checkpoint_sequence + 1;
  v_event_sequence := v_task.event_sequence + 1;

  INSERT INTO public.entity_core_task_checkpoints (
    task_id, user_id, sequence, idempotency_key, source_surface,
    source_sequence, agent_id, step_id, phase, progress, state_json
  ) VALUES (
    v_task.task_id, v_task.user_id, v_checkpoint_sequence, v_idempotency_key,
    'agent_os_cloud', v_source_sequence, v_job.requested_agent_id,
    trim(p_step_id), p_phase, p_progress, p_state_json
  );

  INSERT INTO public.entity_core_task_events (
    task_id, user_id, sequence, idempotency_key, event_type,
    from_status, to_status, source_surface, actor_type, actor_id,
    summary, details_json
  ) VALUES (
    v_task.task_id, v_task.user_id, v_event_sequence, v_idempotency_key,
    'checkpoint_saved', v_task.status, v_task.status, 'agent_os_cloud',
    'worker', p_worker_id, 'A persistent Agent OS execution checkpoint was saved.',
    jsonb_build_object(
      'checkpointSequence', v_checkpoint_sequence,
      'sourceSequence', v_source_sequence,
      'stepId', trim(p_step_id),
      'phase', p_phase,
      'progress', p_progress,
      'attemptCount', v_job.attempt_count,
      'claimGeneration', v_job.entity_core_claim_generation
    )
  );

  UPDATE public.entity_core_tasks
     SET checkpoint_sequence = v_checkpoint_sequence,
         event_sequence = v_event_sequence,
         version = version + 1,
         updated_at = clock_timestamp()
   WHERE task_id = v_task.task_id AND user_id = v_task.user_id
   RETURNING version INTO v_task.version;

  RETURN jsonb_build_object(
    'saved', true,
    'duplicate', false,
    'checkpointSequence', p_checkpoint_sequence,
    'canonicalCheckpointSequence', v_checkpoint_sequence,
    'taskVersion', v_task.version
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_agent_os_job_checkpoints(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS TABLE (
  attempt_count smallint,
  checkpoint_sequence integer,
  agent_id text,
  step_id text,
  phase text,
  progress integer,
  state_json jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_slot public.agent_os_worker_slots%ROWTYPE;
  v_job public.agent_os_job_queue%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
  v_latest_consent record;
  v_lease_hash text;
BEGIN
  IF NOT pg_has_role(session_user, 'agent_os_worker', 'MEMBER') THEN
    RAISE EXCEPTION 'Only the restricted Agent OS worker may read worker checkpoints.'
      USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL OR p_worker_id IS NULL
    OR length(p_worker_id) NOT BETWEEN 1 AND 80
    OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$'
    OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'The Agent OS checkpoint read request is invalid.'
      USING ERRCODE = '22023';
  END IF;

  v_lease_hash := encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');
  SELECT * INTO v_slot FROM public.agent_os_worker_slots
   WHERE slot_id = true;
  IF NOT FOUND OR v_slot.job_id IS DISTINCT FROM p_job_id
    OR v_slot.worker_id IS DISTINCT FROM p_worker_id
    OR v_slot.lease_token_hash IS DISTINCT FROM v_lease_hash
    OR v_slot.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'The Agent OS worker no longer owns this checkpoint history.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job FROM public.agent_os_job_queue
   WHERE job_id = p_job_id;
  IF NOT FOUND OR v_job.worker_id IS DISTINCT FROM p_worker_id
    OR v_job.status IS DISTINCT FROM 'running'
    OR v_job.lease_token_hash IS DISTINCT FROM v_lease_hash
    OR v_job.lease_expires_at <= clock_timestamp()
    OR v_job.entity_core_task_id IS NULL
    OR v_job.entity_core_claimant_id IS NULL
    OR v_job.entity_core_claim_generation IS NULL THEN
    RAISE EXCEPTION 'The Agent OS worker no longer owns this checkpoint history.'
      USING ERRCODE = '42501';
  END IF;

  SELECT latest.event_type, latest.expires_at, latest.objective_hash
    INTO v_latest_consent
    FROM (
      SELECT c.event_type, c.expires_at, c.objective_hash
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = p_job_id AND c.user_id = v_job.user_id
       ORDER BY c.consent_event_id DESC LIMIT 1
    ) latest;
  IF NOT FOUND OR v_latest_consent.event_type IS DISTINCT FROM 'granted'
    OR v_latest_consent.expires_at <= clock_timestamp()
    OR v_latest_consent.objective_hash IS DISTINCT FROM encode(sha256(convert_to(jsonb_build_object(
      'taskType', v_job.task_type,
      'requestedAgentId', v_job.requested_agent_id,
      'objective', v_job.objective,
      'input', v_job.input_json
    )::text, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'The Agent OS worker consent is no longer active.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id = v_job.entity_core_task_id AND user_id = v_job.user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The canonical Entity Core task was not found.'
      USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_claim FROM public.entity_core_task_execution_claims
   WHERE task_id = v_task.task_id AND user_id = v_task.user_id;
  IF NOT FOUND OR v_claim.claimant_id IS DISTINCT FROM v_job.entity_core_claimant_id
    OR v_claim.claim_generation IS DISTINCT FROM v_job.entity_core_claim_generation
    OR v_claim.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'The canonical Entity Core execution claim is no longer active.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT
      ((cp.source_sequence - 1) / 100 + 1)::smallint,
      ((cp.source_sequence - 1) % 100 + 1)::integer,
      cp.agent_id,
      cp.step_id,
      cp.phase,
      cp.progress::integer,
      cp.state_json,
      cp.created_at
    FROM public.entity_core_task_checkpoints cp
   WHERE cp.task_id = v_task.task_id
     AND cp.source_surface = 'agent_os_cloud'
     AND cp.source_sequence BETWEEN 1 AND 200
   ORDER BY cp.sequence ASC
   LIMIT 200;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_agent_os_job_checkpoint(uuid,text,uuid,integer,text,text,integer,jsonb)
  FROM PUBLIC, anonymous, authenticated, agent_os_execution_owner;
REVOKE ALL ON FUNCTION public.list_agent_os_job_checkpoints(uuid,text,uuid)
  FROM PUBLIC, anonymous, authenticated, agent_os_execution_owner;
GRANT EXECUTE ON FUNCTION public.save_agent_os_job_checkpoint(uuid,text,uuid,integer,text,text,integer,jsonb)
  TO agent_os_worker;
GRANT EXECUTE ON FUNCTION public.list_agent_os_job_checkpoints(uuid,text,uuid)
  TO agent_os_worker;

COMMIT;
