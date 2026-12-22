-- Disposable PostgreSQL fixture for the Entity Core scheduler migration.
-- Used only by the isolated GitHub Actions Postgres service, never production.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE anonymous NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
-- Neon gives project owner roles scoped elevated membership, not PostgreSQL
-- SUPERUSER. Model the managed neon_superuser role and its inherited grants.
CREATE ROLE neon_superuser NOLOGIN CREATEDB CREATEROLE BYPASSRLS REPLICATION INHERIT;
CREATE ROLE neondb_owner LOGIN INHERIT PASSWORD 'scheduler-test-owner-only';
GRANT neon_superuser TO neondb_owner;
ALTER DATABASE darkfinmo_scheduler_test OWNER TO neondb_owner;

CREATE SCHEMA neon_auth;
CREATE TABLE neon_auth."user" (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE VIEW public.auth_user_context AS
SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid AS user_id;

CREATE OR REPLACE FUNCTION public.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$ SELECT user_id FROM public.auth_user_context $$;

CREATE OR REPLACE FUNCTION public.entity_core_task_text_is_secret_free(p_value text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_value IS NOT NULL
    AND p_value !~* '(password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|-----BEGIN [A-Z ]+PRIVATE KEY-----)'
$$;

CREATE OR REPLACE FUNCTION public.entity_core_task_json_is_safe(p_value jsonb, p_depth integer DEFAULT 0)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_key text;
  v_item jsonb;
  v_normalized text;
BEGIN
  IF p_value IS NULL OR p_depth > 8 THEN RETURN false; END IF;
  CASE jsonb_typeof(p_value)
    WHEN 'object' THEN
      FOR v_key, v_item IN SELECT key,value FROM jsonb_each(p_value) LOOP
        v_normalized := lower(regexp_replace(v_key, '[- ]', '_', 'g'));
        IF v_normalized ~ '(^|_)(password|secret|secrets|api_key|access_token|refresh_token|authorization|credentials|private_key|service_role|shell|command|exec|eval|deploy|trade|trading|order|broker)(_|$)' THEN
          RETURN false;
        END IF;
        IF NOT public.entity_core_task_json_is_safe(v_item,p_depth+1) THEN RETURN false; END IF;
      END LOOP;
      RETURN true;
    WHEN 'array' THEN
      IF jsonb_array_length(p_value) > 100 THEN RETURN false; END IF;
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_value) LOOP
        IF NOT public.entity_core_task_json_is_safe(v_item,p_depth+1) THEN RETURN false; END IF;
      END LOOP;
      RETURN true;
    WHEN 'string' THEN RETURN public.entity_core_task_text_is_secret_free(p_value #>> '{}');
    WHEN 'number','boolean','null' THEN RETURN true;
    ELSE RETURN false;
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.entity_core_task_objective_is_safe(p_objective text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT length(trim(p_objective)) BETWEEN 1 AND 500
    AND public.entity_core_task_text_is_secret_free(p_objective)
    AND p_objective !~* '(shell|terminal|run[[:space:]]+command|execute arbitrary code|live trading|paper trading)'
$$;

CREATE TABLE public.entity_core_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  client_task_id text NOT NULL,
  trace_id text NOT NULL,
  conversation_id text,
  source_surface text NOT NULL,
  capability_id text NOT NULL,
  objective text NOT NULL,
  idempotency_key uuid NOT NULL,
  execution_policy text NOT NULL DEFAULT 'foreground_user_initiated',
  status text NOT NULL DEFAULT 'planned',
  summary text,
  assigned_agent_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  plan_json jsonb,
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  version bigint NOT NULL DEFAULT 1,
  event_sequence bigint NOT NULL DEFAULT 1,
  checkpoint_sequence integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  complexity text NOT NULL DEFAULT 'unclassified',
  UNIQUE (user_id,task_id),
  UNIQUE (user_id,client_task_id),
  UNIQUE (user_id,source_surface,idempotency_key),
  FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CHECK (source_surface IN ('entity_core_web','agent_os_cloud','android_device','local_agent_os')),
  CHECK (status IN ('created','planned','queued','waiting_for_input','waiting_for_approval','running','paused','delegated','blocked','interrupted','completed','failed','cancelled','expired')),
  CHECK (public.entity_core_task_objective_is_safe(objective)),
  CHECK (jsonb_typeof(assigned_agent_ids)='array'),
  CHECK (jsonb_typeof(evidence_refs)='array'),
  CHECK (completed_at IS NULL OR status IN ('completed','failed','cancelled','expired'))
);

CREATE TABLE public.entity_core_task_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  sequence bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  source_surface text NOT NULL,
  actor_type text NOT NULL,
  actor_id text,
  summary text,
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id,sequence),
  UNIQUE (task_id,idempotency_key),
  FOREIGN KEY (user_id,task_id) REFERENCES public.entity_core_tasks(user_id,task_id) ON DELETE CASCADE,
  CHECK (event_type IN ('task_created','task_planned','task_queued','task_claimed','task_started','task_progress','task_paused','task_resumed','task_delegated','task_waiting_for_input','task_waiting_for_approval','task_blocked','task_interrupted','task_completed','task_failed','task_cancelled','task_expired','checkpoint_saved','evidence_linked','queue_linked','retry_scheduled')),
  CHECK (actor_type IN ('user','agent','worker','device','system'))
);

CREATE TABLE public.entity_core_task_checkpoints (
  checkpoint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  sequence integer NOT NULL,
  idempotency_key uuid NOT NULL,
  source_surface text NOT NULL,
  source_sequence integer,
  agent_id text NOT NULL,
  step_id text NOT NULL,
  phase text NOT NULL,
  progress smallint NOT NULL DEFAULT 0,
  state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id,sequence),
  UNIQUE (task_id,idempotency_key),
  UNIQUE (task_id,source_surface,source_sequence),
  FOREIGN KEY (user_id,task_id) REFERENCES public.entity_core_tasks(user_id,task_id) ON DELETE CASCADE,
  CHECK (agent_id IN ('commander','data-scout','quant-strategist','risk-auditor','ux-intelligence','evolution-agent')),
  CHECK (phase IN ('started','progress','completed','waiting','failed')),
  CHECK (progress BETWEEN 0 AND 100)
);

ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.entity_core_tasks TO authenticated;
GRANT SELECT ON public.entity_core_task_events,public.entity_core_task_checkpoints TO authenticated;
GRANT SELECT ON public.auth_user_context TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO authenticated;
CREATE POLICY entity_core_tasks_owner_select ON public.entity_core_tasks
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id())=user_id);
CREATE POLICY entity_core_task_events_owner_select ON public.entity_core_task_events
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id())=user_id);
CREATE POLICY entity_core_task_checkpoints_owner_select ON public.entity_core_task_checkpoints
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id())=user_id);

INSERT INTO neon_auth."user"(id) VALUES
 ('11111111-1111-4111-8111-111111111111'),
 ('99999999-9999-4999-8999-999999999999');

-- The managed project owner is the owner of the existing canonical schema
-- objects and has CREATE access in public, as on the intended Neon project.
GRANT CREATE, USAGE ON SCHEMA public TO neondb_owner;
ALTER SCHEMA neon_auth OWNER TO neondb_owner;
ALTER TABLE neon_auth."user" OWNER TO neondb_owner;
ALTER VIEW public.auth_user_context OWNER TO neondb_owner;
ALTER FUNCTION public.current_user_id() OWNER TO neondb_owner;
ALTER FUNCTION public.entity_core_task_text_is_secret_free(text) OWNER TO neondb_owner;
ALTER FUNCTION public.entity_core_task_json_is_safe(jsonb,integer) OWNER TO neondb_owner;
ALTER FUNCTION public.entity_core_task_objective_is_safe(text) OWNER TO neondb_owner;
ALTER TABLE public.entity_core_tasks OWNER TO neondb_owner;
ALTER TABLE public.entity_core_task_events OWNER TO neondb_owner;
ALTER TABLE public.entity_core_task_checkpoints OWNER TO neondb_owner;
