-- Persistent per-account Agent OS task inbox.
-- This phase stores bounded requests only. It does not claim, execute or schedule them.
BEGIN;

CREATE TABLE IF NOT EXISTS public.agent_os_job_queue (
  job_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  idempotency_key uuid NOT NULL,
  task_type text NOT NULL CHECK (task_type IN (
    'finance_research',
    'finance_calculation',
    'risk_review',
    'forecast_review'
  )),
  requested_agent_id text NOT NULL CHECK (requested_agent_id IN (
    'data-scout',
    'quant-strategist',
    'risk-auditor'
  )),
  objective text NOT NULL CHECK (length(objective) BETWEEN 1 AND 500),
  input_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(input_json) = 'object'
    AND pg_column_size(input_json) <= 16384
    AND NOT (input_json ?| ARRAY[
      'password', 'secret', 'api_key', 'apiKey', 'access_token',
      'refresh_token', 'authorization', 'service_role'
    ])
  ),
  execution_policy text NOT NULL DEFAULT 'manual_only' CHECK (execution_policy = 'manual_only'),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  CONSTRAINT agent_os_job_queue_owner_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT agent_os_job_queue_cancelled_timestamp_check CHECK (
    (status = 'queued' AND cancelled_at IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
  ),
  CONSTRAINT agent_os_job_queue_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS agent_os_job_queue_owner_created_idx
  ON public.agent_os_job_queue (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_os_job_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.agent_os_job_queue(job_id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  event_type text NOT NULL CHECK (event_type IN ('queued', 'cancelled')),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(details_json) = 'object' AND pg_column_size(details_json) <= 2048
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_os_job_events_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS agent_os_job_events_owner_created_idx
  ON public.agent_os_job_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_os_job_events_job_created_idx
  ON public.agent_os_job_events (job_id, created_at);

ALTER TABLE public.agent_os_job_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_queue
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT ON TABLE public.agent_os_job_queue TO authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT ON TABLE public.agent_os_job_events TO authenticated;

DROP POLICY IF EXISTS agent_os_job_queue_owner_select ON public.agent_os_job_queue;
DROP POLICY IF EXISTS agent_os_job_queue_owner_insert ON public.agent_os_job_queue;
DROP POLICY IF EXISTS agent_os_job_events_owner_select ON public.agent_os_job_events;

CREATE POLICY agent_os_job_queue_owner_select
  ON public.agent_os_job_queue
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_job_queue_owner_insert
  ON public.agent_os_job_queue
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_id()) = user_id
    AND status = 'queued'
    AND execution_policy = 'manual_only'
  );

CREATE POLICY agent_os_job_events_owner_select
  ON public.agent_os_job_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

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
  ELSIF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'cancelled' THEN
    INSERT INTO public.agent_os_job_events (job_id, user_id, event_type, details_json)
    VALUES (NEW.job_id, NEW.user_id, 'cancelled', jsonb_build_object('status', NEW.status));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_agent_os_job_event() FROM PUBLIC, anonymous, authenticated;

DROP TRIGGER IF EXISTS agent_os_job_queue_audit_trigger ON public.agent_os_job_queue;
CREATE TRIGGER agent_os_job_queue_audit_trigger
  AFTER INSERT OR UPDATE OF status ON public.agent_os_job_queue
  FOR EACH ROW EXECUTE FUNCTION public.record_agent_os_job_event();

CREATE OR REPLACE FUNCTION public.cancel_agent_os_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_updated integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.'
      USING ERRCODE = '28000';
  END IF;

  UPDATE public.agent_os_job_queue
     SET status = 'cancelled',
         cancelled_at = now(),
         updated_at = now()
   WHERE job_id = p_job_id
     AND user_id = v_user_id
     AND status = 'queued';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_agent_os_job(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.cancel_agent_os_job(uuid) TO authenticated;

COMMIT;
