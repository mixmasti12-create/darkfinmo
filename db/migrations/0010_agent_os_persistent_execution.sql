-- Persistent Agent OS execution contract.
-- This migration expands the per-account queue but keeps all rows manual-only by default.
-- The worker role is NOLOGIN. No Neon Function, schedule, credential or production worker is created.
BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'agent_os_execution_owner') THEN
    CREATE ROLE agent_os_execution_owner
      NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'agent_os_worker') THEN
    CREATE ROLE agent_os_worker
      NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$roles$;

ALTER TABLE public.agent_os_job_queue
  DROP CONSTRAINT agent_os_job_queue_status_check,
  DROP CONSTRAINT agent_os_job_queue_execution_policy_check,
  DROP CONSTRAINT agent_os_job_queue_cancelled_timestamp_check;

ALTER TABLE public.agent_os_job_queue
  ADD COLUMN attempt_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN max_attempts smallint NOT NULL DEFAULT 1,
  ADD COLUMN available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN lease_token_hash text,
  ADD COLUMN lease_expires_at timestamptz,
  ADD COLUMN worker_id text,
  ADD COLUMN worker_build text,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN failure_code text,
  ADD COLUMN result_json jsonb,
  ADD COLUMN result_sha256 text;

ALTER TABLE public.agent_os_job_queue
  ADD CONSTRAINT agent_os_job_queue_status_check
    CHECK (status IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    )),
  ADD CONSTRAINT agent_os_job_queue_execution_policy_check
    CHECK (execution_policy IN ('manual_only', 'background_authorized')),
  ADD CONSTRAINT agent_os_job_queue_cancelled_timestamp_check
    CHECK ((status = 'cancelled' AND cancelled_at IS NOT NULL)
        OR (status <> 'cancelled' AND cancelled_at IS NULL)),
  ADD CONSTRAINT agent_os_job_queue_attempt_bounds_check
    CHECK (attempt_count >= 0 AND max_attempts BETWEEN 1 AND 2 AND attempt_count <= max_attempts),
  ADD CONSTRAINT agent_os_job_queue_lease_shape_check
    CHECK (
      (status IN ('leased', 'running', 'cancel_requested')
       AND lease_token_hash IS NOT NULL
       AND lease_token_hash ~ '^[0-9a-f]{64}
       AND lease_expires_at IS NOT NULL
       AND worker_id IS NOT NULL
       AND length(worker_id) BETWEEN 1 AND 80)
      OR
      (status NOT IN ('leased', 'running', 'cancel_requested')
       AND lease_token_hash IS NULL
       AND lease_expires_at IS NULL
       AND worker_id IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_started_shape_check
    CHECK (status NOT IN ('running', 'cancel_requested') OR started_at IS NOT NULL),
  ADD CONSTRAINT agent_os_job_queue_completed_shape_check
    CHECK (
      (status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_result_shape_check
    CHECK (
      (status = 'succeeded'
       AND result_json IS NOT NULL
       AND jsonb_typeof(result_json) = 'object'
       AND pg_column_size(result_json) <= 32768
       AND result_sha256 IS NOT NULL
       AND result_sha256 ~ '^[0-9a-f]{64})
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class IS NULL OR p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 IS NULL
     OR p_result_sha256 !~ '^[0-9a-f]{64}
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code IS NULL OR p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;

       AND lease_expires_at IS NOT NULL
       AND worker_id IS NOT NULL
       AND length(worker_id) BETWEEN 1 AND 80)
      OR
      (status NOT IN ('leased', 'running', 'cancel_requested')
       AND lease_token_hash IS NULL
       AND lease_expires_at IS NULL
       AND worker_id IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_started_shape_check
    CHECK (status NOT IN ('running', 'cancel_requested') OR started_at IS NOT NULL),
  ADD CONSTRAINT agent_os_job_queue_completed_shape_check
    CHECK (
      (status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_result_shape_check
    CHECK (
      (status = 'succeeded'
       AND result_json IS NOT NULL
       AND jsonb_typeof(result_json) = 'object'
       AND pg_column_size(result_json) <= 32768
       AND result_sha256 ~ '^[0-9a-f]{64}$')
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;
)
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;

       AND lease_expires_at IS NOT NULL
       AND worker_id IS NOT NULL
       AND length(worker_id) BETWEEN 1 AND 80)
      OR
      (status NOT IN ('leased', 'running', 'cancel_requested')
       AND lease_token_hash IS NULL
       AND lease_expires_at IS NULL
       AND worker_id IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_started_shape_check
    CHECK (status NOT IN ('running', 'cancel_requested') OR started_at IS NOT NULL),
  ADD CONSTRAINT agent_os_job_queue_completed_shape_check
    CHECK (
      (status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_result_shape_check
    CHECK (
      (status = 'succeeded'
       AND result_json IS NOT NULL
       AND jsonb_typeof(result_json) = 'object'
       AND pg_column_size(result_json) <= 32768
       AND result_sha256 ~ '^[0-9a-f]{64}$')
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;
 THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code IS NULL OR p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;

       AND lease_expires_at IS NOT NULL
       AND worker_id IS NOT NULL
       AND length(worker_id) BETWEEN 1 AND 80)
      OR
      (status NOT IN ('leased', 'running', 'cancel_requested')
       AND lease_token_hash IS NULL
       AND lease_expires_at IS NULL
       AND worker_id IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_started_shape_check
    CHECK (status NOT IN ('running', 'cancel_requested') OR started_at IS NOT NULL),
  ADD CONSTRAINT agent_os_job_queue_completed_shape_check
    CHECK (
      (status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_result_shape_check
    CHECK (
      (status = 'succeeded'
       AND result_json IS NOT NULL
       AND jsonb_typeof(result_json) = 'object'
       AND pg_column_size(result_json) <= 32768
       AND result_sha256 ~ '^[0-9a-f]{64}$')
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;
)
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;

       AND lease_expires_at IS NOT NULL
       AND worker_id IS NOT NULL
       AND length(worker_id) BETWEEN 1 AND 80)
      OR
      (status NOT IN ('leased', 'running', 'cancel_requested')
       AND lease_token_hash IS NULL
       AND lease_expires_at IS NULL
       AND worker_id IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_started_shape_check
    CHECK (status NOT IN ('running', 'cancel_requested') OR started_at IS NOT NULL),
  ADD CONSTRAINT agent_os_job_queue_completed_shape_check
    CHECK (
      (status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NOT NULL)
      OR (status NOT IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') AND completed_at IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_result_shape_check
    CHECK (
      (status = 'succeeded'
       AND result_json IS NOT NULL
       AND jsonb_typeof(result_json) = 'object'
       AND pg_column_size(result_json) <= 32768
       AND result_sha256 ~ '^[0-9a-f]{64}$')
      OR
      (status <> 'succeeded' AND result_json IS NULL AND result_sha256 IS NULL)
    ),
  ADD CONSTRAINT agent_os_job_queue_failure_code_check
    CHECK (
      failure_code IS NULL OR failure_code IN (
        'provider_unavailable', 'provider_rate_limited', 'source_timeout',
        'source_rejected', 'output_invalid', 'risk_veto',
        'budget_exhausted', 'consent_expired', 'lease_expired', 'unknown'
      )
    ),
  ADD CONSTRAINT agent_os_job_queue_worker_build_check
    CHECK (worker_build IS NULL OR length(worker_build) BETWEEN 1 AND 128);

CREATE INDEX agent_os_job_queue_claim_idx
  ON public.agent_os_job_queue (available_at, created_at)
  WHERE status IN ('queued', 'failed_retryable')
    AND execution_policy = 'background_authorized';

CREATE TABLE public.agent_os_job_execution_consent_events (
  consent_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('granted', 'revoked')),
  policy_version text NOT NULL CHECK (policy_version = 'agent-os-background-v1'),
  provider_class text NOT NULL CHECK (provider_class IN ('deterministic_only', 'public_sources_only')),
  objective_hash text NOT NULL CHECK (objective_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX agent_os_job_execution_consent_latest_idx
  ON public.agent_os_job_execution_consent_events (job_id, user_id, consent_event_id DESC);

ALTER TABLE public.agent_os_job_events
  DROP CONSTRAINT agent_os_job_events_event_type_check,
  ADD CONSTRAINT agent_os_job_events_event_type_check
    CHECK (event_type IN (
      'queued', 'leased', 'running', 'cancel_requested',
      'succeeded', 'failed_retryable', 'failed_terminal',
      'cancelled', 'expired'
    ));

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_execution_consent_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_execution_consent_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO authenticated;

CREATE POLICY agent_os_job_consent_owner_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_execution_owner_queue_select
  ON public.agent_os_job_queue
  FOR SELECT TO agent_os_execution_owner
  USING (true);

CREATE POLICY agent_os_execution_owner_queue_update
  ON public.agent_os_job_queue
  FOR UPDATE TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_consent_select
  ON public.agent_os_job_execution_consent_events
  FOR SELECT TO agent_os_execution_owner
  USING (true);

GRANT USAGE ON SCHEMA public TO agent_os_execution_owner, agent_os_worker;
GRANT SELECT ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT UPDATE (
  execution_policy, status, attempt_count, max_attempts, available_at,
  lease_token_hash, lease_expires_at, worker_id, worker_build,
  started_at, completed_at, cancelled_at, failure_code,
  result_json, result_sha256, updated_at
) ON TABLE public.agent_os_job_queue TO agent_os_execution_owner;
GRANT SELECT ON TABLE public.agent_os_job_execution_consent_events TO agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.agent_os_job_objective_hash(
  p_task_type text,
  p_requested_agent_id text,
  p_objective text,
  p_input_json jsonb
)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'taskType', p_task_type,
        'requestedAgentId', p_requested_agent_id,
        'objective', p_objective,
        'input', p_input_json
      )::text,
      'UTF8'
    )),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.agent_os_job_objective_hash(text, text, text, jsonb)
  TO authenticated, agent_os_execution_owner;

CREATE OR REPLACE FUNCTION public.record_agent_os_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'queued', jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'taskType', NEW.task_type,
      'requestedAgentId', NEW.requested_agent_id
    ));
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, NEW.status, jsonb_build_object(
      'status', NEW.status,
      'executionPolicy', NEW.execution_policy,
      'attemptCount', NEW.attempt_count,
      'workerId', NEW.worker_id,
      'workerBuild', NEW.worker_build,
      'failureCode', NEW.failure_code,
      'leaseExpiresAt', NEW.lease_expires_at,
      'resultSha256', NEW.result_sha256
    ));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE OR REPLACE FUNCTION public.authorize_agent_os_job(
  p_job_id uuid,
  p_policy_version text,
  p_provider_class text,
  p_expires_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_hash text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_policy_version IS DISTINCT FROM 'agent-os-background-v1' THEN
    RAISE EXCEPTION 'Unsupported background execution consent policy.' USING ERRCODE = '22023';
  END IF;
  IF p_provider_class NOT IN ('deterministic_only', 'public_sources_only') THEN
    RAISE EXCEPTION 'Only deterministic or public-source tasks are permitted.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at <= now() + interval '1 minute'
     OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Consent expiry must be between one minute and 24 hours.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_hash := public.agent_os_job_objective_hash(
    v_job.task_type, v_job.requested_agent_id, v_job.objective, v_job.input_json
  );

  INSERT INTO public.agent_os_job_execution_consent_events (
    job_id, user_id, event_type, policy_version, provider_class,
    objective_hash, expires_at, actor_user_id
  ) VALUES (
    v_job.job_id, v_user_id, 'granted', p_policy_version, p_provider_class,
    v_hash, p_expires_at, v_user_id
  );

  UPDATE public.agent_os_job_queue
     SET execution_policy = 'background_authorized',
         max_attempts = 2,
         available_at = now(),
         updated_at = now()
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
     AND status = 'queued'
     AND execution_policy = 'manual_only';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.authorize_agent_os_job(uuid, text, text, timestamptz)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_job public.agent_os_job_queue%ROWTYPE;
  v_consent public.agent_os_job_execution_consent_events%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_job
    FROM public.agent_os_job_queue
   WHERE job_id = p_job_id
     AND user_id = v_user_id
   FOR UPDATE;

  IF NOT FOUND OR v_job.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN
    RETURN false;
  END IF;

  SELECT * INTO v_consent
    FROM public.agent_os_job_execution_consent_events
   WHERE job_id = v_job.job_id
     AND user_id = v_user_id
   ORDER BY consent_event_id DESC
   LIMIT 1;

  IF FOUND AND v_consent.event_type = 'granted' THEN
    INSERT INTO public.agent_os_job_execution_consent_events (
      job_id, user_id, event_type, policy_version, provider_class,
      objective_hash, expires_at, actor_user_id
    ) VALUES (
      v_job.job_id, v_user_id, 'revoked', v_consent.policy_version,
      v_consent.provider_class, v_consent.objective_hash, v_consent.expires_at, v_user_id
    );
  END IF;

  IF v_job.status IN ('running', 'cancel_requested') THEN
    UPDATE public.agent_os_job_queue
       SET status = 'cancel_requested',
           execution_policy = 'manual_only',
           updated_at = now()
     WHERE job_id = v_job.job_id;
  ELSE
    UPDATE public.agent_os_job_queue
       SET status = 'cancelled',
           execution_policy = 'manual_only',
           cancelled_at = now(),
           completed_at = now(),
           lease_token_hash = NULL,
           lease_expires_at = NULL,
           worker_id = NULL,
           updated_at = now()
     WHERE job_id = v_job.job_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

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
AS $$
DECLARE
  v_job record;
  v_token uuid;
  v_lease_expires timestamptz;
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) NOT BETWEEN 1 AND 80
     OR p_worker_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION 'Invalid worker identity.' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN q.status = 'cancel_requested' THEN 'cancelled'
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1
                 FROM (
                   SELECT c.event_type, c.expires_at
                     FROM public.agent_os_job_execution_consent_events c
                    WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                    ORDER BY c.consent_event_id DESC
                    LIMIT 1
                 ) latest
                WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         cancelled_at = CASE WHEN q.status = 'cancel_requested' THEN now() ELSE NULL END,
         completed_at = CASE
           WHEN q.status = 'cancel_requested' THEN now()
           WHEN q.attempt_count < q.max_attempts
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT c.event_type, c.expires_at
                   FROM public.agent_os_job_execution_consent_events c
                  WHERE c.job_id = q.job_id AND c.user_id = q.user_id
                  ORDER BY c.consent_event_id DESC LIMIT 1
               ) latest
               WHERE latest.event_type = 'granted' AND latest.expires_at > now()
             )
           THEN NULL
           ELSE now()
         END,
         failure_code = CASE WHEN q.status = 'cancel_requested' THEN NULL ELSE 'lease_expired' END,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.status IN ('leased', 'running', 'cancel_requested')
     AND q.lease_expires_at <= now();

  SELECT q.job_id, q.user_id, q.task_type, q.requested_agent_id, q.objective,
         q.input_json, q.attempt_count, q.max_attempts, latest.policy_version,
         latest.provider_class
    INTO v_job
    FROM public.agent_os_job_queue q
    JOIN LATERAL (
      SELECT c.event_type, c.policy_version, c.provider_class,
             c.objective_hash, c.expires_at
        FROM public.agent_os_job_execution_consent_events c
       WHERE c.job_id = q.job_id AND c.user_id = q.user_id
       ORDER BY c.consent_event_id DESC
       LIMIT 1
    ) latest ON true
   WHERE q.status IN ('queued', 'failed_retryable')
     AND q.execution_policy = 'background_authorized'
     AND q.available_at <= now()
     AND latest.event_type = 'granted'
     AND latest.expires_at > now()
     AND latest.objective_hash = public.agent_os_job_objective_hash(
       q.task_type, q.requested_agent_id, q.objective, q.input_json
     )
   ORDER BY q.available_at ASC, q.created_at ASC
   FOR UPDATE OF q SKIP LOCKED
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_token := gen_random_uuid();
  v_lease_expires := now() + make_interval(secs => p_lease_seconds);

  UPDATE public.agent_os_job_queue q
     SET status = 'leased',
         attempt_count = q.attempt_count + 1,
         lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex'),
         lease_expires_at = v_lease_expires,
         worker_id = p_worker_id,
         worker_build = NULL,
         started_at = NULL,
         completed_at = NULL,
         cancelled_at = NULL,
         failure_code = NULL,
         result_json = NULL,
         result_sha256 = NULL,
         updated_at = now()
   WHERE q.job_id = v_job.job_id;

  RETURN QUERY SELECT v_job.job_id, v_job.user_id, v_job.task_type,
      v_job.requested_agent_id, v_job.objective, v_job.input_json,
      (v_job.attempt_count + 1)::smallint, v_job.max_attempts,
      v_token, v_lease_expires, v_job.policy_version, v_job.provider_class;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_worker_build text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_worker_build IS NULL OR length(p_worker_build) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Invalid worker build identity.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'running',
         started_at = now(),
         worker_build = p_worker_build,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'leased'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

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
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Lease duration must be between 30 and 300 seconds.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted' AND latest.expires_at > now()
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.agent_os_job_queue q
      JOIN LATERAL (
        SELECT c.event_type, c.expires_at
          FROM public.agent_os_job_execution_consent_events c
         WHERE c.job_id = q.job_id AND c.user_id = q.user_id
         ORDER BY c.consent_event_id DESC LIMIT 1
      ) latest ON true
     WHERE q.job_id = p_job_id
       AND q.worker_id = p_worker_id
       AND q.status = 'running'
       AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
       AND q.lease_expires_at > now()
       AND q.execution_policy = 'background_authorized'
       AND latest.event_type = 'granted'
       AND latest.expires_at > now()
       AND latest.objective_hash = public.agent_os_job_objective_hash(
         q.task_type, q.requested_agent_id, q.objective, q.input_json
       )
  );
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agent_os_job_cancel(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.agent_os_job_queue q
     SET status = 'cancelled',
         cancelled_at = now(),
         completed_at = now(),
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'cancel_requested'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex');

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_result_json jsonb,
  p_result_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash text;
  v_updated integer;
BEGIN
  IF jsonb_typeof(p_result_json) IS DISTINCT FROM 'object'
     OR pg_column_size(p_result_json) > 32768
     OR p_result_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid or oversized result artifact.' USING ERRCODE = '22023';
  END IF;

  v_hash := encode(sha256(convert_to(p_result_json::text, 'UTF8')), 'hex');
  IF v_hash <> p_result_sha256 THEN
    RAISE EXCEPTION 'Result hash does not match the result payload.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = 'succeeded',
         completed_at = now(),
         result_json = p_result_json,
         result_sha256 = v_hash,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now()
     AND q.execution_policy = 'background_authorized'
     AND EXISTS (
       SELECT 1
         FROM (
           SELECT c.event_type, c.expires_at, c.objective_hash
             FROM public.agent_os_job_execution_consent_events c
            WHERE c.job_id = q.job_id AND c.user_id = q.user_id
            ORDER BY c.consent_event_id DESC LIMIT 1
         ) latest
        WHERE latest.event_type = 'granted'
          AND latest.expires_at > now()
          AND latest.objective_hash = public.agent_os_job_objective_hash(
            q.task_type, q.requested_agent_id, q.objective, q.input_json
          )
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_agent_os_job(
  p_job_id uuid,
  p_worker_id text,
  p_lease_token uuid,
  p_failure_code text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_failure_code NOT IN (
    'provider_unavailable', 'provider_rate_limited', 'source_timeout',
    'source_rejected', 'output_invalid', 'risk_veto',
    'budget_exhausted', 'consent_expired', 'unknown'
  ) THEN
    RAISE EXCEPTION 'Unsupported failure code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.agent_os_job_queue q
     SET status = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN 'failed_retryable'
           ELSE 'failed_terminal'
         END,
         completed_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN NULL
           ELSE now()
         END,
         available_at = CASE
           WHEN p_failure_code IN ('provider_unavailable', 'provider_rate_limited', 'source_timeout')
             AND q.attempt_count < q.max_attempts
           THEN now() + interval '30 seconds'
           ELSE q.available_at
         END,
         failure_code = p_failure_code,
         lease_token_hash = NULL,
         lease_expires_at = NULL,
         worker_id = NULL,
         updated_at = now()
   WHERE q.job_id = p_job_id
     AND q.worker_id = p_worker_id
     AND q.status = 'running'
     AND q.lease_token_hash = encode(sha256(convert_to(p_lease_token::text, 'UTF8')), 'hex')
     AND q.lease_expires_at > now();

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;

ALTER FUNCTION public.claim_agent_os_job(text, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.start_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.agent_os_job_should_stop(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text) OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.fail_agent_os_job(uuid, text, uuid, text) OWNER TO agent_os_execution_owner;

REVOKE agent_os_execution_owner FROM neondb_owner;
REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;

REVOKE ALL ON FUNCTION public.claim_agent_os_job(text, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.renew_agent_os_job_lease(uuid, text, uuid, integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.agent_os_job_should_stop(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agent_os_job_cancel(uuid, text, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_agent_os_job(uuid, text, uuid, jsonb, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.fail_agent_os_job(uuid, text, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_agent_os_job(text, integer),
  public.start_agent_os_job(uuid, text, uuid, text),
  public.renew_agent_os_job_lease(uuid, text, uuid, integer),
  public.agent_os_job_should_stop(uuid, text, uuid),
  public.acknowledge_agent_os_job_cancel(uuid, text, uuid),
  public.complete_agent_os_job(uuid, text, uuid, jsonb, text),
  public.fail_agent_os_job(uuid, text, uuid, text)
TO agent_os_worker;

COMMIT;
