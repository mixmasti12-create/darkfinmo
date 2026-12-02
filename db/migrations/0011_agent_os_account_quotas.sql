-- Per-account admission limits for the persistent Agent OS queue.
-- Charge only rows that were actually inserted; ON CONFLICT DO NOTHING consumes no quota.
-- Production remains manual-only; this migration does not enable a worker or trigger.
BEGIN;

LOCK TABLE public.agent_os_job_queue IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE public.agent_os_job_quota_daily_usage (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  jobs_created integer NOT NULL DEFAULT 0 CHECK (jobs_created >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_os_job_quota_daily_usage_pkey PRIMARY KEY (user_id, usage_date)
);

CREATE TABLE public.agent_os_job_quota_account_state (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  active_jobs integer NOT NULL DEFAULT 0 CHECK (active_jobs >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.agent_os_job_quota_daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_os_job_quota_account_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_quota_daily_usage
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
REVOKE ALL PRIVILEGES ON TABLE public.agent_os_job_quota_account_state
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;

CREATE POLICY agent_os_execution_owner_daily_quota_all
  ON public.agent_os_job_quota_daily_usage
  FOR ALL TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

CREATE POLICY agent_os_execution_owner_account_quota_all
  ON public.agent_os_job_quota_account_state
  FOR ALL TO agent_os_execution_owner
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_os_job_quota_daily_usage
  TO agent_os_execution_owner;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_os_job_quota_account_state
  TO agent_os_execution_owner;

-- Backfill historical usage before installing the admission triggers.
-- Existing accounts already above a cap remain intact; further inserts are blocked until they fall below it.
INSERT INTO public.agent_os_job_quota_daily_usage (user_id, usage_date, jobs_created)
SELECT q.user_id,
       (q.created_at AT TIME ZONE 'UTC')::date,
       count(*)::integer
  FROM public.agent_os_job_queue q
 GROUP BY q.user_id, (q.created_at AT TIME ZONE 'UTC')::date
ON CONFLICT (user_id, usage_date) DO UPDATE
  SET jobs_created = EXCLUDED.jobs_created,
      updated_at = now();

INSERT INTO public.agent_os_job_quota_account_state (user_id, active_jobs)
SELECT q.user_id,
       count(*) FILTER (
         WHERE q.status IN ('queued', 'leased', 'running', 'cancel_requested', 'failed_retryable')
       )::integer
  FROM public.agent_os_job_queue q
 GROUP BY q.user_id
ON CONFLICT (user_id) DO UPDATE
  SET active_jobs = EXCLUDED.active_jobs,
      updated_at = now();

CREATE OR REPLACE FUNCTION public.enforce_agent_os_job_queue_admission_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_max_jobs_per_utc_day CONSTANT integer := 12;
  v_max_active_jobs CONSTANT integer := 3;
  v_usage_date date := (NEW.created_at AT TIME ZONE 'UTC')::date;
  v_jobs_created integer;
  v_active_jobs integer;
BEGIN
  -- This is an AFTER INSERT trigger: the queue table's owner RLS WITH CHECK has
  -- already accepted NEW.user_id. Do not query or expose auth context here.
  IF NEW.user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required for a queue task.'
      USING ERRCODE = '28000';
  END IF;

  INSERT INTO public.agent_os_job_quota_daily_usage (user_id, usage_date)
  VALUES (NEW.user_id, v_usage_date)
  ON CONFLICT (user_id, usage_date) DO NOTHING;

  INSERT INTO public.agent_os_job_quota_account_state (user_id)
  VALUES (NEW.user_id)
  ON CONFLICT (user_id) DO NOTHING;

  -- The conditional UPDATE is the atomic admission decision. Concurrent inserts
  -- serialize on this per-account/date row and cannot overshoot the daily cap.
  UPDATE public.agent_os_job_quota_daily_usage
     SET jobs_created = jobs_created + 1,
         updated_at = now()
   WHERE user_id = NEW.user_id
     AND usage_date = v_usage_date
     AND jobs_created < v_max_jobs_per_utc_day
  RETURNING jobs_created INTO v_jobs_created;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Agent OS queue daily limit reached: maximum 12 new tasks per UTC day.'
      USING ERRCODE = '54000';
  END IF;

  -- Active work is independent from the daily bucket, so old queued tasks
  -- continue to count against the per-account in-flight cap.
  UPDATE public.agent_os_job_quota_account_state
     SET active_jobs = active_jobs + 1,
         updated_at = now()
   WHERE user_id = NEW.user_id
     AND active_jobs < v_max_active_jobs
  RETURNING active_jobs INTO v_active_jobs;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Agent OS queue active-task limit reached: maximum 3 active tasks per account.'
      USING ERRCODE = '54000';
  END IF;

  -- AFTER triggers ignore the returned row value.
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_agent_os_job_active_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_active_jobs integer;
BEGIN
  IF OLD.status IN ('queued', 'leased', 'running', 'cancel_requested', 'failed_retryable')
     AND NEW.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired') THEN

    UPDATE public.agent_os_job_quota_account_state
       SET active_jobs = active_jobs - 1,
           updated_at = now()
     WHERE user_id = NEW.user_id
       AND active_jobs > 0
    RETURNING active_jobs INTO v_active_jobs;

    IF NOT FOUND THEN
      RAISE EXCEPTION
        'Agent OS quota ledger is inconsistent with the queue state.'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Assign the functions to the restricted execution owner. It has access only
-- to the queue RPC contract and private quota tables, not auth context.
GRANT agent_os_execution_owner TO neondb_owner;
GRANT CREATE ON SCHEMA public TO agent_os_execution_owner;
ALTER FUNCTION public.enforce_agent_os_job_queue_admission_quota()
  OWNER TO agent_os_execution_owner;
ALTER FUNCTION public.release_agent_os_job_active_quota()
  OWNER TO agent_os_execution_owner;

-- Create triggers while the migration owner still has EXECUTE through the
-- default function ACL. Trigger creation requires table ownership/privilege.
DROP TRIGGER IF EXISTS agent_os_job_queue_admission_quota_trigger
  ON public.agent_os_job_queue;
CREATE TRIGGER agent_os_job_queue_admission_quota_trigger
  AFTER INSERT ON public.agent_os_job_queue
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_agent_os_job_queue_admission_quota();

DROP TRIGGER IF EXISTS agent_os_job_queue_release_active_quota_trigger
  ON public.agent_os_job_queue;
CREATE TRIGGER agent_os_job_queue_release_active_quota_trigger
  AFTER UPDATE OF status ON public.agent_os_job_queue
  FOR EACH ROW
  WHEN (
    OLD.status IS DISTINCT FROM NEW.status
    AND OLD.status IN ('queued', 'leased', 'running', 'cancel_requested', 'failed_retryable')
    AND NEW.status IN ('succeeded', 'failed_terminal', 'cancelled', 'expired')
  )
  EXECUTE FUNCTION public.release_agent_os_job_active_quota();

SET LOCAL ROLE agent_os_execution_owner;
REVOKE ALL ON FUNCTION public.enforce_agent_os_job_queue_admission_quota()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
REVOKE ALL ON FUNCTION public.release_agent_os_job_active_quota()
  FROM PUBLIC, anonymous, authenticated, agent_os_worker;
RESET ROLE;

REVOKE CREATE ON SCHEMA public FROM agent_os_execution_owner;
REVOKE agent_os_execution_owner FROM neondb_owner;

COMMIT;
