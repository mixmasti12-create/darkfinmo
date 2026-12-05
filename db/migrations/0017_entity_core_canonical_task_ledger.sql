-- Canonical, account-owned Entity Core task ledger.
-- Existing browser, Agent OS and Android execution records remain intact and attach
-- to this parent ledger. This migration creates no worker, schedule or background grant.
BEGIN;

CREATE OR REPLACE FUNCTION public.entity_core_task_text_is_secret_free(p_value text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT p_value IS NOT NULL
    AND p_value !~* '((^|[^[:alnum:]_])(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})([^[:alnum:]_]|$)|(^|[^[:alnum:]_])(password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)[[:space:]]*[:=][[:space:]]*[^[:space:],;]{6,}|(^|[^[:alnum:]_])Bearer[[:space:]]+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|([A-Za-z0-9_-]{10,}[.]){2}[A-Za-z0-9_-]{10,})';
$function$;

CREATE OR REPLACE FUNCTION public.entity_core_task_json_is_safe(p_value jsonb, p_depth integer DEFAULT 0)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_key text;
  v_item jsonb;
  v_normalized_key text;
BEGIN
  IF p_value IS NULL OR p_depth > 6 THEN RETURN false; END IF;
  CASE jsonb_typeof(p_value)
    WHEN 'object' THEN
      FOR v_key, v_item IN SELECT key, value FROM jsonb_each(p_value) LOOP
        v_normalized_key := lower(regexp_replace(v_key, '([a-z0-9])([A-Z])', '\1_\2', 'g'));
        v_normalized_key := regexp_replace(v_normalized_key, '[- ]', '_', 'g');
        IF v_normalized_key = ANY (ARRAY[
          'password','secret','secrets','api_key','apikey','access_token','accesstoken',
          'refresh_token','refreshtoken','authorization','credentials','private_key',
          'privatekey','service_role','servicerole','shell','command','cmd','run_command',
          'exec','eval','script','file_write','filewrite','write_file','writefile','runcommand','repository_write','repositorywrite',
          'deploy','deployment','merge','commit','trade','trading','order','broker'
        ]) OR v_normalized_key ~ '(^|_)(password|secret|secrets|api_key|apikey|access_token|accesstoken|refresh_token|refreshtoken|authorization|credentials|private_key|privatekey|service_role|servicerole|shell|command|cmd|run_command|exec|eval|script|file_write|filewrite|write_file|writefile|runcommand|repository_write|repositorywrite|deploy|deployment|merge|commit|trade|trading|order|broker)(_|$)' THEN
          RETURN false;
        END IF;
        IF NOT public.entity_core_task_json_is_safe(v_item, p_depth + 1) THEN RETURN false; END IF;
      END LOOP;
      RETURN true;
    WHEN 'array' THEN
      IF jsonb_array_length(p_value) > 100 THEN RETURN false; END IF;
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_value) LOOP
        IF NOT public.entity_core_task_json_is_safe(v_item, p_depth + 1) THEN RETURN false; END IF;
      END LOOP;
      RETURN true;
    WHEN 'number' THEN RETURN p_value::text NOT IN ('NaN','Infinity','-Infinity');
    WHEN 'string' THEN RETURN public.entity_core_task_text_is_secret_free(p_value #>> '{}');
    WHEN 'boolean','null' THEN RETURN true;
    ELSE RETURN false;
  END CASE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.entity_core_task_objective_is_safe(p_objective text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT p_objective IS NOT NULL
    AND length(trim(p_objective)) BETWEEN 1 AND 500
    AND public.entity_core_task_text_is_secret_free(p_objective)
    AND p_objective !~* '(^|[^[:alnum:]_])(shell|terminal|run[[:space:]]+(a[[:space:]]+)?command|execute[[:space:]]+arbitrary[[:space:]]+code|arbitrary[[:space:]]+code[[:space:]]+execution|production[[:space:]]+deploy(ment)?|deploy[[:space:]]+to[[:space:]]+production|live[[:space:]_-]+trad(e|ing)|paper[[:space:]_-]+trad(e|ing)|place[[:space:]]+(a[[:space:]]+)?(live[[:space:]]+)?(buy|sell)[[:space:]]+order|broker[[:space:]]+order|read[[:space:]]+(api[[:space:]]+)?secrets?)([^[:alnum:]_]|$)';
$function$;

CREATE TABLE IF NOT EXISTS public.entity_core_tasks (
  task_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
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
  CONSTRAINT entity_core_tasks_pkey PRIMARY KEY (task_id),
  CONSTRAINT entity_core_tasks_user_task_unique UNIQUE (user_id, task_id),
  CONSTRAINT entity_core_tasks_user_client_task_unique UNIQUE (user_id, client_task_id),
  CONSTRAINT entity_core_tasks_user_surface_idempotency_unique UNIQUE (user_id, source_surface, idempotency_key),
  CONSTRAINT entity_core_tasks_user_fk FOREIGN KEY (user_id)
    REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT entity_core_tasks_client_task_id_check CHECK (length(client_task_id) BETWEEN 1 AND 120),
  CONSTRAINT entity_core_tasks_trace_id_check CHECK (length(trace_id) BETWEEN 1 AND 120),
  CONSTRAINT entity_core_tasks_conversation_id_check CHECK (conversation_id IS NULL OR length(conversation_id) BETWEEN 1 AND 120),
  CONSTRAINT entity_core_tasks_source_surface_check CHECK (source_surface IN (
    'entity_core_web','agent_os_cloud','android_device','local_agent_os'
  )),
  CONSTRAINT entity_core_tasks_capability_id_check CHECK (
    length(capability_id) BETWEEN 3 AND 120
    AND capability_id ~ '^[a-z][a-z0-9]*([.-][a-z0-9]+)+$'
  ),
  CONSTRAINT entity_core_tasks_objective_check CHECK (public.entity_core_task_objective_is_safe(objective)),
  CONSTRAINT entity_core_tasks_execution_policy_check CHECK (execution_policy IN (
    'foreground_user_initiated','manual_only','background_authorized'
  )),
  CONSTRAINT entity_core_tasks_status_check CHECK (status IN (
    'created','planned','queued','waiting_for_input','waiting_for_approval',
    'running','paused','delegated','blocked','interrupted',
    'completed','failed','cancelled','expired'
  )),
  CONSTRAINT entity_core_tasks_summary_check CHECK (
    summary IS NULL OR (length(summary) <= 500 AND public.entity_core_task_text_is_secret_free(summary))
  ),
  CONSTRAINT entity_core_tasks_agents_check CHECK (
    jsonb_typeof(assigned_agent_ids) = 'array'
    AND jsonb_array_length(assigned_agent_ids) BETWEEN 1 AND 6
    AND pg_column_size(assigned_agent_ids) <= 1024
  ),
  CONSTRAINT entity_core_tasks_plan_check CHECK (
    plan_json IS NULL OR (
      jsonb_typeof(plan_json) = 'object'
      AND pg_column_size(plan_json) <= 32768
      AND public.entity_core_task_json_is_safe(plan_json, 0)
    )
  ),
  CONSTRAINT entity_core_tasks_evidence_refs_check CHECK (
    jsonb_typeof(evidence_refs) = 'array'
    AND jsonb_array_length(evidence_refs) <= 40
    AND pg_column_size(evidence_refs) <= 4096
  ),
  CONSTRAINT entity_core_tasks_version_check CHECK (version >= 1),
  CONSTRAINT entity_core_tasks_event_sequence_check CHECK (event_sequence >= 1),
  CONSTRAINT entity_core_tasks_checkpoint_sequence_check CHECK (checkpoint_sequence >= 0),
  CONSTRAINT entity_core_tasks_completed_shape_check CHECK (
    (status IN ('completed','failed','cancelled','expired') AND completed_at IS NOT NULL)
    OR (status NOT IN ('completed','failed','cancelled','expired') AND completed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS entity_core_tasks_owner_created_idx
  ON public.entity_core_tasks (user_id, created_at DESC, task_id DESC);
CREATE INDEX IF NOT EXISTS entity_core_tasks_owner_status_idx
  ON public.entity_core_tasks (user_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.entity_core_task_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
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
  CONSTRAINT entity_core_task_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_task_events_sequence_unique UNIQUE (task_id, sequence),
  CONSTRAINT entity_core_task_events_idempotency_unique UNIQUE (task_id, idempotency_key),
  CONSTRAINT entity_core_task_events_task_fk FOREIGN KEY (user_id, task_id)
    REFERENCES public.entity_core_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT entity_core_task_events_type_check CHECK (event_type IN (
    'task_created','task_planned','task_queued','task_claimed','task_started',
    'task_progress','task_paused','task_resumed','task_delegated',
    'task_waiting_for_input','task_waiting_for_approval','task_blocked',
    'task_interrupted','task_completed','task_failed','task_cancelled',
    'task_expired','checkpoint_saved','evidence_linked','queue_linked',
    'retry_scheduled'
  )),
  CONSTRAINT entity_core_task_events_status_check CHECK (
    (from_status IS NULL OR from_status IN (
      'created','planned','queued','waiting_for_input','waiting_for_approval',
      'running','paused','delegated','blocked','interrupted','completed',
      'failed','cancelled','expired'
    ))
    AND (to_status IS NULL OR to_status IN (
      'created','planned','queued','waiting_for_input','waiting_for_approval',
      'running','paused','delegated','blocked','interrupted','completed',
      'failed','cancelled','expired'
    ))
  ),
  CONSTRAINT entity_core_task_events_source_check CHECK (source_surface IN (
    'entity_core_web','agent_os_cloud','android_device','local_agent_os'
  )),
  CONSTRAINT entity_core_task_events_actor_check CHECK (actor_type IN ('user','agent','worker','device','system')),
  CONSTRAINT entity_core_task_events_actor_id_check CHECK (actor_id IS NULL OR length(actor_id) BETWEEN 1 AND 120),
  CONSTRAINT entity_core_task_events_summary_check CHECK (
    summary IS NULL OR (length(summary) <= 500 AND public.entity_core_task_text_is_secret_free(summary))
  ),
  CONSTRAINT entity_core_task_events_details_check CHECK (
    jsonb_typeof(details_json) = 'object'
    AND pg_column_size(details_json) <= 2048
    AND public.entity_core_task_json_is_safe(details_json, 0)
  )
);

CREATE INDEX IF NOT EXISTS entity_core_task_events_owner_created_idx
  ON public.entity_core_task_events (user_id, created_at DESC, event_id DESC);
CREATE INDEX IF NOT EXISTS entity_core_task_events_task_sequence_idx
  ON public.entity_core_task_events (task_id, sequence DESC);

CREATE TABLE IF NOT EXISTS public.entity_core_task_checkpoints (
  checkpoint_id uuid NOT NULL DEFAULT gen_random_uuid(),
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
  CONSTRAINT entity_core_task_checkpoints_pkey PRIMARY KEY (checkpoint_id),
  CONSTRAINT entity_core_task_checkpoints_sequence_unique UNIQUE (task_id, sequence),
  CONSTRAINT entity_core_task_checkpoints_idempotency_unique UNIQUE (task_id, idempotency_key),
  CONSTRAINT entity_core_task_checkpoints_source_sequence_unique UNIQUE (task_id, source_surface, source_sequence),
  CONSTRAINT entity_core_task_checkpoints_task_fk FOREIGN KEY (user_id, task_id)
    REFERENCES public.entity_core_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT entity_core_task_checkpoints_source_check CHECK (source_surface IN (
    'entity_core_web','agent_os_cloud','android_device','local_agent_os'
  )),
  CONSTRAINT entity_core_task_checkpoints_agent_check CHECK (agent_id IN (
    'commander','data-scout','quant-strategist','risk-auditor','ux-intelligence','evolution-agent'
  )),
  CONSTRAINT entity_core_task_checkpoints_step_check CHECK (length(step_id) BETWEEN 1 AND 120),
  CONSTRAINT entity_core_task_checkpoints_phase_check CHECK (phase IN ('started','progress','completed','waiting','failed')),
  CONSTRAINT entity_core_task_checkpoints_progress_check CHECK (progress BETWEEN 0 AND 100),
  CONSTRAINT entity_core_task_checkpoints_state_check CHECK (
    jsonb_typeof(state_json) = 'object'
    AND pg_column_size(state_json) <= 8000
    AND public.entity_core_task_json_is_safe(state_json, 0)
  )
);

CREATE INDEX IF NOT EXISTS entity_core_task_checkpoints_owner_created_idx
  ON public.entity_core_task_checkpoints (user_id, created_at DESC);

ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_tasks,
  public.entity_core_task_events, public.entity_core_task_checkpoints
  FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON TABLE public.entity_core_tasks,
  public.entity_core_task_events, public.entity_core_task_checkpoints
  TO authenticated;

DROP POLICY IF EXISTS entity_core_tasks_owner_select ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_select ON public.entity_core_tasks
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_select ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_select ON public.entity_core_task_events
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_select ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_select ON public.entity_core_task_checkpoints
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE OR REPLACE FUNCTION public.entity_core_task_transition_allowed(p_from text, p_to text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT CASE p_from
    WHEN 'created' THEN p_to IN ('planned','queued','waiting_for_input','waiting_for_approval','running','blocked','cancelled')
    WHEN 'planned' THEN p_to IN ('queued','waiting_for_input','waiting_for_approval','running','blocked','cancelled')
    WHEN 'queued' THEN p_to IN ('running','paused','blocked','cancelled','expired','failed')
    WHEN 'waiting_for_input' THEN p_to IN ('planned','running','cancelled','expired')
    WHEN 'waiting_for_approval' THEN p_to IN ('planned','queued','delegated','cancelled','expired')
    WHEN 'running' THEN p_to IN ('waiting_for_input','waiting_for_approval','paused','delegated','blocked','interrupted','completed','failed','cancelled')
    WHEN 'paused' THEN p_to IN ('queued','running','cancelled','expired','failed')
    WHEN 'delegated' THEN p_to IN ('running','completed','failed','blocked','cancelled')
    WHEN 'blocked' THEN p_to IN ('planned','queued','running','cancelled','expired')
    WHEN 'interrupted' THEN p_to IN ('planned','queued','running','cancelled','expired')
    ELSE false
  END;
$function$;

REVOKE ALL ON FUNCTION public.entity_core_task_text_is_secret_free(text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.entity_core_task_json_is_safe(jsonb,integer)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.entity_core_task_objective_is_safe(text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.entity_core_task_transition_allowed(text,text)
  FROM PUBLIC, anonymous, authenticated;

CREATE OR REPLACE FUNCTION public.create_entity_core_task(
  p_client_task_id text,
  p_trace_id text,
  p_conversation_id text,
  p_source_surface text,
  p_capability_id text,
  p_objective text,
  p_assigned_agent_ids jsonb,
  p_plan_json jsonb,
  p_idempotency_key uuid,
  p_execution_policy text DEFAULT 'foreground_user_initiated'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.entity_core_tasks%ROWTYPE;
  v_agent text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_source_surface IS NULL OR p_source_surface <> 'entity_core_web'
    OR p_execution_policy IS NULL OR p_assigned_agent_ids IS NULL
    OR p_client_task_id IS NULL OR length(trim(p_client_task_id)) NOT BETWEEN 1 AND 120
    OR p_trace_id IS NULL OR length(trim(p_trace_id)) NOT BETWEEN 1 AND 120
    OR (p_conversation_id IS NOT NULL AND length(trim(p_conversation_id)) NOT BETWEEN 1 AND 120)
    OR p_source_surface NOT IN ('entity_core_web','agent_os_cloud','android_device','local_agent_os')
    OR p_capability_id IS NULL OR length(p_capability_id) NOT BETWEEN 3 AND 120
    OR p_capability_id !~ '^[a-z][a-z0-9]*([.-][a-z0-9]+)+$'
    OR p_objective IS NULL OR length(trim(p_objective)) NOT BETWEEN 1 AND 500
    OR NOT public.entity_core_task_objective_is_safe(p_objective)
    OR p_idempotency_key IS NULL
    OR p_execution_policy NOT IN ('foreground_user_initiated','manual_only')
    OR (p_plan_json IS NOT NULL AND (
      jsonb_typeof(p_plan_json) <> 'object'
      OR pg_column_size(p_plan_json) > 32768
      OR NOT public.entity_core_task_json_is_safe(p_plan_json, 0)
    )) THEN
    RAISE EXCEPTION 'Entity Core task request is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_assigned_agent_ids) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Entity Core assigned agents must be a JSON array.'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_assigned_agent_ids) NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'Entity Core tasks must assign between one and six agents.'
      USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(DISTINCT agents.value)
      FROM jsonb_array_elements_text(p_assigned_agent_ids) AS agents(value))
     <> jsonb_array_length(p_assigned_agent_ids) THEN
    RAISE EXCEPTION 'Entity Core task agent assignments must be unique.'
      USING ERRCODE = '22023';
  END IF;
  FOR v_agent IN SELECT jsonb_array_elements_text(p_assigned_agent_ids) LOOP
    IF v_agent IS NULL OR v_agent NOT IN ('commander','data-scout','quant-strategist','risk-auditor','ux-intelligence','evolution-agent') THEN
      RAISE EXCEPTION 'Entity Core task contains an unregistered agent.' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  INSERT INTO public.entity_core_tasks (
    user_id, client_task_id, trace_id, conversation_id, source_surface,
    capability_id, objective, idempotency_key, execution_policy,
    status, assigned_agent_ids, plan_json, version, event_sequence
  ) VALUES (
    v_user_id, trim(p_client_task_id), trim(p_trace_id), NULLIF(trim(p_conversation_id), ''),
    p_source_surface, p_capability_id, trim(p_objective), p_idempotency_key,
    p_execution_policy, 'planned', p_assigned_agent_ids, p_plan_json, 1, 1
  )
  ON CONFLICT DO NOTHING
  RETURNING * INTO v_task;

  IF NOT FOUND THEN
    -- Check the request idempotency key first. A key cannot be reused for another client task.
    SELECT * INTO v_task
      FROM public.entity_core_tasks
     WHERE user_id = v_user_id
       AND source_surface = p_source_surface
       AND idempotency_key = p_idempotency_key
     FOR UPDATE;
    IF FOUND THEN
      IF v_task.client_task_id <> trim(p_client_task_id)
        OR v_task.trace_id <> trim(p_trace_id)
        OR v_task.capability_id <> p_capability_id
        OR v_task.objective <> trim(p_objective)
        OR v_task.conversation_id IS DISTINCT FROM NULLIF(trim(p_conversation_id), '')
        OR v_task.execution_policy <> p_execution_policy
        OR v_task.assigned_agent_ids <> p_assigned_agent_ids
        OR v_task.plan_json IS DISTINCT FROM p_plan_json THEN
        RAISE EXCEPTION 'Entity Core idempotency key was reused for different task content.'
          USING ERRCODE = '23505';
      END IF;
    ELSE
      -- client_task_id is the stable browser task identity. It safely recovers a create
      -- whose HTTP response was lost, even when the caller generated a fresh retry key.
      SELECT * INTO v_task
        FROM public.entity_core_tasks
       WHERE user_id = v_user_id AND client_task_id = trim(p_client_task_id)
       FOR UPDATE;
      IF NOT FOUND
        OR v_task.trace_id <> trim(p_trace_id)
        OR v_task.source_surface <> p_source_surface
        OR v_task.capability_id <> p_capability_id
        OR v_task.objective <> trim(p_objective)
        OR v_task.conversation_id IS DISTINCT FROM NULLIF(trim(p_conversation_id), '')
        OR v_task.execution_policy <> p_execution_policy
        OR v_task.assigned_agent_ids <> p_assigned_agent_ids
        OR v_task.plan_json IS DISTINCT FROM p_plan_json THEN
        RAISE EXCEPTION 'Entity Core client task ID was reused for different task content.'
          USING ERRCODE = '23505';
      END IF;
    END IF;
    RETURN jsonb_build_object(
      'taskId', v_task.task_id, 'clientTaskId', v_task.client_task_id,
      'status', v_task.status, 'version', v_task.version,
      'eventSequence', v_task.event_sequence, 'createdAt', v_task.created_at,
      'duplicate', true
    );
  END IF;

  INSERT INTO public.entity_core_task_events (
    task_id, user_id, sequence, idempotency_key, event_type,
    from_status, to_status, source_surface, actor_type, actor_id,
    summary, details_json
  ) VALUES (
    v_task.task_id, v_user_id, 1, p_idempotency_key, 'task_created',
    NULL, 'planned', p_source_surface, 'user', v_user_id::text,
    'Entity Core task created from an authenticated user request.',
    jsonb_build_object('capabilityId', p_capability_id, 'assignedAgentIds', p_assigned_agent_ids)
  );

  RETURN jsonb_build_object(
    'taskId', v_task.task_id, 'clientTaskId', v_task.client_task_id,
    'status', v_task.status, 'version', v_task.version,
    'eventSequence', v_task.event_sequence, 'createdAt', v_task.created_at,
    'duplicate', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_entity_core_task_event(
  p_task_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid,
  p_event_type text,
  p_status text DEFAULT NULL,
  p_summary text DEFAULT NULL,
  p_details_json jsonb DEFAULT '{}'::jsonb,
  p_source_surface text DEFAULT 'entity_core_web',
  p_actor_type text DEFAULT 'user',
  p_actor_id text DEFAULT NULL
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
    OR p_actor_type IS NULL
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
    OR p_source_surface IS DISTINCT FROM 'entity_core_web'
    OR p_actor_type NOT IN ('user','agent','system')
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

CREATE OR REPLACE FUNCTION public.save_entity_core_task_checkpoint(
  p_task_id uuid,
  p_expected_version bigint,
  p_idempotency_key uuid,
  p_agent_id text,
  p_step_id text,
  p_phase text,
  p_progress integer,
  p_state_json jsonb DEFAULT '{}'::jsonb,
  p_source_surface text DEFAULT 'entity_core_web',
  p_source_sequence integer DEFAULT NULL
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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_expected_version IS NULL OR p_expected_version < 1
    OR p_idempotency_key IS NULL OR p_agent_id IS NULL OR p_step_id IS NULL
    OR p_phase IS NULL OR p_source_surface IS NULL
    OR p_agent_id NOT IN ('commander','data-scout','quant-strategist','risk-auditor','ux-intelligence','evolution-agent')
    OR p_step_id IS NULL OR length(trim(p_step_id)) NOT BETWEEN 1 AND 120
    OR p_phase NOT IN ('started','progress','completed','waiting','failed')
    OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
    OR p_source_surface IS DISTINCT FROM 'entity_core_web'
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
  SELECT * INTO v_existing FROM public.entity_core_task_checkpoints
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
    v_task.status, v_task.status, p_source_surface, 'agent', p_agent_id,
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

CREATE OR REPLACE FUNCTION public.list_entity_core_tasks(
  p_limit integer DEFAULT 30,
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_task_id uuid DEFAULT NULL
)
RETURNS TABLE(
  task_id uuid, client_task_id text, trace_id text, conversation_id text,
  source_surface text, capability_id text, objective text, status text,
  version bigint, event_sequence bigint, checkpoint_sequence integer,
  execution_policy text, summary text, assigned_agent_ids jsonb,
  plan_json jsonb, evidence_refs jsonb, created_at timestamptz,
  updated_at timestamptz, completed_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit,30),1),100);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF (p_before_created_at IS NULL) <> (p_before_task_id IS NULL) THEN
    RAISE EXCEPTION 'Both task pagination cursor fields must be provided together.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT t.task_id,t.client_task_id,t.trace_id,t.conversation_id,t.source_surface,
    t.capability_id,t.objective,t.status,t.version,t.event_sequence,t.checkpoint_sequence,
    t.execution_policy,t.summary,t.assigned_agent_ids,t.plan_json,t.evidence_refs,
    t.created_at,t.updated_at,t.completed_at
  FROM public.entity_core_tasks t
  WHERE t.user_id = v_user_id
    AND (p_before_created_at IS NULL OR (t.created_at,t.task_id) < (p_before_created_at,p_before_task_id))
  ORDER BY t.created_at DESC,t.task_id DESC
  LIMIT v_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_entity_core_task_events(
  p_task_id uuid,
  p_after_sequence bigint DEFAULT 0,
  p_limit integer DEFAULT 100
)
RETURNS TABLE(
  event_id uuid, task_id uuid, sequence bigint, event_type text,
  from_status text, to_status text, source_surface text, actor_type text,
  actor_id text, summary text, details_json jsonb, created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit,100),1),200);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_after_sequence IS NULL OR p_after_sequence < 0 THEN
    RAISE EXCEPTION 'The task event cursor is invalid.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.entity_core_tasks t
    WHERE t.task_id = p_task_id AND t.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Entity Core task was not found for this account.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT e.event_id,e.task_id,e.sequence,e.event_type,e.from_status,e.to_status,
    e.source_surface,e.actor_type,e.actor_id,e.summary,e.details_json,e.created_at
  FROM public.entity_core_task_events e
  WHERE e.task_id = p_task_id AND e.user_id = v_user_id AND e.sequence > p_after_sequence
  ORDER BY e.sequence ASC
  LIMIT v_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_entity_core_task_checkpoints(
  p_task_id uuid,
  p_after_sequence integer DEFAULT 0,
  p_limit integer DEFAULT 100
)
RETURNS TABLE(
  checkpoint_id uuid, task_id uuid, sequence integer, source_surface text,
  source_sequence integer, agent_id text, step_id text, phase text,
  progress smallint, state_json jsonb, created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit,100),1),200);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL OR p_after_sequence IS NULL OR p_after_sequence < 0 THEN
    RAISE EXCEPTION 'The task checkpoint cursor is invalid.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.entity_core_tasks t
    WHERE t.task_id = p_task_id AND t.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Entity Core task was not found for this account.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.checkpoint_id,c.task_id,c.sequence,c.source_surface,c.source_sequence,
    c.agent_id,c.step_id,c.phase,c.progress,c.state_json,c.created_at
  FROM public.entity_core_task_checkpoints c
  WHERE c.task_id = p_task_id AND c.user_id = v_user_id AND c.sequence > p_after_sequence
  ORDER BY c.sequence ASC
  LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_entity_core_task(text,text,text,text,text,text,jsonb,jsonb,uuid,text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.record_entity_core_task_event(uuid,bigint,uuid,text,text,text,jsonb,text,text,text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.save_entity_core_task_checkpoint(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.list_entity_core_tasks(integer,timestamptz,uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.list_entity_core_task_events(uuid,bigint,integer)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.list_entity_core_task_checkpoints(uuid,integer,integer)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.create_entity_core_task(text,text,text,text,text,text,jsonb,jsonb,uuid,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_entity_core_task_event(uuid,bigint,uuid,text,text,text,jsonb,text,text,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_entity_core_task_checkpoint(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_entity_core_tasks(integer,timestamptz,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_entity_core_task_events(uuid,bigint,integer)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_entity_core_task_checkpoints(uuid,integer,integer)
  TO authenticated;

-- Attach the existing cloud and Android queues to the same account-owned parent task.
ALTER TABLE public.agent_os_job_queue
  ADD COLUMN IF NOT EXISTS entity_core_task_id uuid;
ALTER TABLE public.device_runner_tasks
  ADD COLUMN IF NOT EXISTS entity_core_task_id uuid;

DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.agent_os_job_queue'::regclass AND conname = 'agent_os_job_queue_entity_core_task_fk') THEN
    ALTER TABLE public.agent_os_job_queue
      ADD CONSTRAINT agent_os_job_queue_entity_core_task_fk
      FOREIGN KEY (user_id, entity_core_task_id)
      REFERENCES public.entity_core_tasks(user_id, task_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.device_runner_tasks'::regclass AND conname = 'device_runner_tasks_entity_core_task_fk') THEN
    ALTER TABLE public.device_runner_tasks
      ADD CONSTRAINT device_runner_tasks_entity_core_task_fk
      FOREIGN KEY (user_id, entity_core_task_id)
      REFERENCES public.entity_core_tasks(user_id, task_id) ON DELETE CASCADE;
  END IF;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS agent_os_job_queue_entity_core_task_idx
  ON public.agent_os_job_queue (user_id, entity_core_task_id) WHERE entity_core_task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS device_runner_tasks_entity_core_task_idx
  ON public.device_runner_tasks (user_id, entity_core_task_id) WHERE entity_core_task_id IS NOT NULL;

-- Queue links are set only by the SECURITY DEFINER trigger; clients cannot forge parent links.

CREATE OR REPLACE FUNCTION public.link_agent_os_job_to_entity_core_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_task_id uuid;
  v_client_task_id text;
  v_capability_id text;
  v_agent_id text;
  v_created boolean := false;
BEGIN
  IF NEW.entity_core_task_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.entity_core_tasks
       WHERE task_id = NEW.entity_core_task_id AND user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'The linked Entity Core task is outside this account.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  v_client_task_id := 'agent-os:' || NEW.job_id::text;
  v_capability_id := CASE NEW.task_type
    WHEN 'finance_research' THEN 'finance-news.direct-research'
    WHEN 'finance_calculation' THEN 'finance-news.direct-research'
    WHEN 'risk_review' THEN 'finance-news.direct-research'
    WHEN 'forecast_review' THEN 'finance-news.direct-research'
    ELSE 'general.public-web-research'
  END;
  v_agent_id := CASE NEW.task_type
    WHEN 'finance_research' THEN 'data-scout'
    WHEN 'finance_calculation' THEN 'quant-strategist'
    WHEN 'risk_review' THEN 'risk-auditor'
    WHEN 'forecast_review' THEN 'risk-auditor'
    ELSE NULL
  END;
  IF v_agent_id IS NULL OR NEW.requested_agent_id IS DISTINCT FROM v_agent_id THEN
    RAISE EXCEPTION 'The Agent OS task type does not match its registered specialist identity.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.entity_core_tasks (
    user_id, client_task_id, trace_id, source_surface, capability_id,
    objective, idempotency_key, execution_policy, status, assigned_agent_ids,
    version, event_sequence
  ) VALUES (
    NEW.user_id, v_client_task_id, v_client_task_id, 'agent_os_cloud',
    v_capability_id, NEW.objective, NEW.idempotency_key, NEW.execution_policy,
    'queued', jsonb_build_array(v_agent_id), 1, 1
  )
  ON CONFLICT DO NOTHING
  RETURNING task_id INTO v_task_id;
  v_created := v_task_id IS NOT NULL;

  IF v_task_id IS NULL THEN
    SELECT task_id INTO v_task_id FROM public.entity_core_tasks
     WHERE user_id = NEW.user_id
       AND (
         client_task_id = v_client_task_id
         OR (source_surface = 'agent_os_cloud' AND idempotency_key = NEW.idempotency_key)
       )
     ORDER BY created_at
     LIMIT 1;
  END IF;
  IF v_task_id IS NULL THEN
    RAISE EXCEPTION 'Could not associate the Agent OS queue row with its canonical Entity Core task.';
  END IF;
  IF v_created THEN
    INSERT INTO public.entity_core_task_events (
      task_id,user_id,sequence,idempotency_key,event_type,
      from_status,to_status,source_surface,actor_type,actor_id,summary,details_json
    ) VALUES (
      v_task_id,NEW.user_id,1,NEW.idempotency_key,'task_created',
      NULL,'queued',
      'agent_os_cloud','user',NEW.user_id::text,
      'Agent OS task created in the canonical Entity Core ledger.',
      jsonb_build_object('queueType','agent_os_job_queue','jobId',NEW.job_id,'taskType',NEW.task_type)
    );
  END IF;
  NEW.entity_core_task_id := v_task_id;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.link_agent_os_job_to_entity_core_task() FROM PUBLIC, anonymous, authenticated;
DROP TRIGGER IF EXISTS agent_os_job_queue_entity_core_link_trigger ON public.agent_os_job_queue;
CREATE TRIGGER agent_os_job_queue_entity_core_link_trigger
  BEFORE INSERT ON public.agent_os_job_queue
  FOR EACH ROW EXECUTE FUNCTION public.link_agent_os_job_to_entity_core_task();

CREATE OR REPLACE FUNCTION public.link_device_runner_task_to_entity_core_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_task_id uuid;
  v_client_task_id text;
  v_trace_id text;
  v_capability_id text;
  v_agent_id text;
  v_created boolean := false;
BEGIN
  IF NEW.entity_core_task_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.entity_core_tasks
       WHERE task_id = NEW.entity_core_task_id AND user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'The linked Entity Core task is outside this account.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  SELECT entity_core_task_id INTO v_task_id
    FROM public.device_runner_tasks
   WHERE user_id = NEW.user_id AND idempotency_key = NEW.idempotency_key;
  IF v_task_id IS NOT NULL THEN
    NEW.entity_core_task_id := v_task_id;
    RETURN NEW;
  END IF;

  IF NEW.entity_task_id IS NOT NULL THEN
    SELECT task_id INTO v_task_id
      FROM public.entity_core_tasks
     WHERE user_id = NEW.user_id AND client_task_id = NEW.entity_task_id;
    IF v_task_id IS NULL THEN
      RAISE EXCEPTION 'The referenced Entity Core task must exist for this account before queueing linked Android work.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_task_id IS NOT NULL THEN
    IF NEW.entity_conversation_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.entity_core_tasks
       WHERE task_id = v_task_id AND user_id = NEW.user_id
         AND conversation_id IS NOT NULL
         AND conversation_id <> NEW.entity_conversation_id
    ) THEN
      RAISE EXCEPTION 'The Android task conversation does not match its canonical Entity Core task.'
        USING ERRCODE = '42501';
    END IF;
    NEW.entity_core_task_id := v_task_id;
    RETURN NEW;
  END IF;

  v_client_task_id := COALESCE(NULLIF(NEW.entity_task_id, ''), 'android:' || NEW.task_id::text);
  v_trace_id := 'android:' || NEW.task_id::text;
  v_capability_id := CASE NEW.task_type
    WHEN 'research' THEN 'general.public-web-research'
    WHEN 'repository_inspection' THEN 'general.github-readonly'
    WHEN 'code_review' THEN 'general.coding-assistance'
    WHEN 'document_processing' THEN 'general.local-document-analysis'
    WHEN 'data_processing' THEN 'general.coding-assistance'
    WHEN 'patch_proposal' THEN 'general.coding-assistance'
    ELSE 'general.conversation-assistance'
  END;
  v_agent_id := CASE NEW.task_type
    WHEN 'research' THEN 'data-scout'
    WHEN 'repository_inspection' THEN 'data-scout'
    WHEN 'code_review' THEN 'risk-auditor'
    WHEN 'document_processing' THEN 'data-scout'
    WHEN 'data_processing' THEN 'quant-strategist'
    WHEN 'patch_proposal' THEN 'commander'
    ELSE 'commander'
  END;

  INSERT INTO public.entity_core_tasks (
    user_id, client_task_id, trace_id, conversation_id, source_surface,
    capability_id, objective, idempotency_key, execution_policy, status,
    assigned_agent_ids, version, event_sequence
  ) VALUES (
    NEW.user_id, v_client_task_id, v_trace_id, NEW.entity_conversation_id,
    'android_device', v_capability_id, NEW.objective, NEW.idempotency_key,
    'foreground_user_initiated', 'queued', jsonb_build_array(v_agent_id), 1, 1
  )
  ON CONFLICT DO NOTHING
  RETURNING task_id INTO v_task_id;
  v_created := v_task_id IS NOT NULL;
  IF v_task_id IS NULL THEN
    SELECT task_id INTO v_task_id FROM public.entity_core_tasks
     WHERE user_id = NEW.user_id AND client_task_id = v_client_task_id
     LIMIT 1;
  END IF;
  IF v_task_id IS NULL THEN
    RAISE EXCEPTION 'Could not associate the Android queue row with its canonical Entity Core task.';
  END IF;
  IF v_created THEN
    INSERT INTO public.entity_core_task_events (
      task_id,user_id,sequence,idempotency_key,event_type,
      from_status,to_status,source_surface,actor_type,actor_id,summary,details_json
    ) VALUES (
      v_task_id,NEW.user_id,1,NEW.idempotency_key,'task_created',
      NULL,'queued','android_device','user',NEW.user_id::text,
      'Android device task created in the canonical Entity Core ledger.',
      jsonb_build_object('queueType','device_runner_tasks','taskType',NEW.task_type,'deviceId',NEW.device_id)
    );
  END IF;
  NEW.entity_core_task_id := v_task_id;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.link_device_runner_task_to_entity_core_task() FROM PUBLIC, anonymous, authenticated;
DROP TRIGGER IF EXISTS device_runner_task_entity_core_link_trigger ON public.device_runner_tasks;
CREATE TRIGGER device_runner_task_entity_core_link_trigger
  BEFORE INSERT ON public.device_runner_tasks
  FOR EACH ROW EXECUTE FUNCTION public.link_device_runner_task_to_entity_core_task();

CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_job public.agent_os_job_queue%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_status text;
  v_event_type text;
  v_sequence bigint;
  v_previous_status text;
BEGIN
  SELECT * INTO v_job FROM public.agent_os_job_queue
   WHERE job_id = NEW.job_id AND user_id = NEW.user_id;
  IF NOT FOUND OR v_job.entity_core_task_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id = v_job.entity_core_task_id AND user_id = NEW.user_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_previous_status := v_task.status;

  v_status := CASE v_job.status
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
  v_event_type := CASE NEW.event_type
    WHEN 'queued' THEN 'task_queued'
    WHEN 'leased' THEN 'task_claimed'
    WHEN 'running' THEN 'task_started'
    WHEN 'cancel_requested' THEN 'task_progress'
    WHEN 'succeeded' THEN 'task_completed'
    WHEN 'failed_retryable' THEN 'task_interrupted'
    WHEN 'failed_terminal' THEN 'task_failed'
    WHEN 'cancelled' THEN 'task_cancelled'
    WHEN 'expired' THEN 'task_expired'
    ELSE 'task_progress'
  END;
  IF v_status <> v_task.status AND public.entity_core_task_transition_allowed(v_task.status, v_status) THEN
    -- Keep the database's canonical task state in step with its execution queue.
    UPDATE public.entity_core_tasks
       SET status = v_status,
           version = version + 1,
           event_sequence = event_sequence + 1,
           updated_at = now(),
           completed_at = CASE WHEN v_status IN ('completed','failed','cancelled','expired')
             THEN COALESCE(completed_at, now()) ELSE NULL END
     WHERE task_id = v_task.task_id AND user_id = NEW.user_id
     RETURNING * INTO v_task;
  ELSE
    UPDATE public.entity_core_tasks
       SET version = version + 1,
           event_sequence = event_sequence + 1,
           updated_at = now()
     WHERE task_id = v_task.task_id AND user_id = NEW.user_id
     RETURNING * INTO v_task;
  END IF;
  v_sequence := v_task.event_sequence;
  INSERT INTO public.entity_core_task_events (
    task_id, user_id, sequence, idempotency_key, event_type,
    from_status, to_status, source_surface, actor_type, actor_id, summary, details_json
  ) VALUES (
    v_task.task_id, NEW.user_id, v_sequence, NEW.event_id, v_event_type,
    v_previous_status, v_task.status, 'agent_os_cloud', 'worker', NEW.job_id::text,
    'Mirrored an Agent OS cloud queue event into the canonical task ledger.',
    jsonb_build_object('queueType','agent_os_job_queue','queueEventId',NEW.event_id,'queueEventType',NEW.event_type)
  ) ON CONFLICT (task_id, idempotency_key) DO NOTHING;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.mirror_agent_os_job_event_to_entity_core() FROM PUBLIC, anonymous, authenticated;
DROP TRIGGER IF EXISTS agent_os_job_events_entity_core_mirror_trigger ON public.agent_os_job_events;
CREATE TRIGGER agent_os_job_events_entity_core_mirror_trigger
  AFTER INSERT ON public.agent_os_job_events
  FOR EACH ROW EXECUTE FUNCTION public.mirror_agent_os_job_event_to_entity_core();

CREATE OR REPLACE FUNCTION public.mirror_device_runner_event_to_entity_core()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_device_task public.device_runner_tasks%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_status text;
  v_event_type text;
  v_sequence bigint;
  v_previous_status text;
BEGIN
  IF NEW.task_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_device_task FROM public.device_runner_tasks
   WHERE task_id = NEW.task_id AND user_id = NEW.user_id;
  IF NOT FOUND OR v_device_task.entity_core_task_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id = v_device_task.entity_core_task_id AND user_id = NEW.user_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_previous_status := v_task.status;

  v_status := CASE v_device_task.status
    WHEN 'queued' THEN 'queued'
    WHEN 'claimed' THEN 'running'
    WHEN 'running' THEN 'running'
    WHEN 'paused' THEN 'paused'
    WHEN 'completed' THEN 'completed'
    WHEN 'failed' THEN 'failed'
    WHEN 'cancelled' THEN 'cancelled'
    ELSE v_task.status
  END;
  v_event_type := CASE NEW.event_type
    WHEN 'queued' THEN 'task_queued'
    WHEN 'claimed' THEN 'task_claimed'
    WHEN 'running' THEN 'task_started'
    WHEN 'checkpoint' THEN 'task_progress'
    WHEN 'paused' THEN 'task_paused'
    WHEN 'completed' THEN 'task_completed'
    WHEN 'failed' THEN 'task_failed'
    WHEN 'cancelled' THEN 'task_cancelled'
    ELSE 'task_progress'
  END;

  IF v_status <> v_task.status AND public.entity_core_task_transition_allowed(v_task.status, v_status) THEN
    UPDATE public.entity_core_tasks
       SET status = v_status,
           version = version + 1,
           event_sequence = event_sequence + 1,
           updated_at = now(),
           completed_at = CASE WHEN v_status IN ('completed','failed','cancelled','expired')
             THEN COALESCE(completed_at, now()) ELSE NULL END
     WHERE task_id = v_task.task_id AND user_id = NEW.user_id
     RETURNING * INTO v_task;
  ELSE
    UPDATE public.entity_core_tasks
       SET version = version + 1,
           event_sequence = event_sequence + 1,
           updated_at = now()
     WHERE task_id = v_task.task_id AND user_id = NEW.user_id
     RETURNING * INTO v_task;
  END IF;
  v_sequence := v_task.event_sequence;
  INSERT INTO public.entity_core_task_events (
    task_id, user_id, sequence, idempotency_key, event_type,
    from_status, to_status, source_surface, actor_type, actor_id, summary, details_json
  ) VALUES (
    v_task.task_id, NEW.user_id, v_sequence, NEW.event_id, v_event_type,
    v_previous_status, v_task.status, 'android_device', 'device', NEW.device_id::text,
    'Mirrored an Android device-runner event into the canonical task ledger.',
    jsonb_build_object('queueType','device_runner_tasks','queueEventId',NEW.event_id,'queueEventType',NEW.event_type)
  ) ON CONFLICT (task_id, idempotency_key) DO NOTHING;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.mirror_device_runner_event_to_entity_core() FROM PUBLIC, anonymous, authenticated;
DROP TRIGGER IF EXISTS device_runner_events_entity_core_mirror_trigger ON public.device_runner_events;
CREATE TRIGGER device_runner_events_entity_core_mirror_trigger
  AFTER INSERT ON public.device_runner_events
  FOR EACH ROW EXECUTE FUNCTION public.mirror_device_runner_event_to_entity_core();

CREATE OR REPLACE FUNCTION public.mirror_device_runner_checkpoint_to_entity_core()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_device_task public.device_runner_tasks%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_sequence integer;
  v_agent_id text;
  v_event_sequence bigint;
  v_idempotency_key uuid;
BEGIN
  SELECT * INTO v_device_task FROM public.device_runner_tasks
   WHERE task_id = NEW.task_id AND user_id = NEW.user_id;
  IF NOT FOUND OR v_device_task.entity_core_task_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id = v_device_task.entity_core_task_id AND user_id = NEW.user_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;

  v_idempotency_key := NEW.checkpoint_id;
  IF EXISTS (
    SELECT 1 FROM public.entity_core_task_checkpoints
     WHERE task_id = v_task.task_id AND source_surface = 'android_device'
       AND source_sequence = NEW.sequence
  ) THEN RETURN NEW; END IF;

  v_sequence := v_task.checkpoint_sequence + 1;
  v_event_sequence := v_task.event_sequence + 1;
  v_agent_id := CASE v_device_task.task_type
    WHEN 'research' THEN 'data-scout'
    WHEN 'repository_inspection' THEN 'data-scout'
    WHEN 'code_review' THEN 'risk-auditor'
    WHEN 'document_processing' THEN 'data-scout'
    WHEN 'data_processing' THEN 'quant-strategist'
    WHEN 'patch_proposal' THEN 'commander'
    ELSE 'commander'
  END;
  INSERT INTO public.entity_core_task_checkpoints (
    task_id,user_id,sequence,idempotency_key,source_surface,source_sequence,
    agent_id,step_id,phase,progress,state_json
  ) VALUES (
    v_task.task_id,NEW.user_id,v_sequence,v_idempotency_key,'android_device',
    NEW.sequence,v_agent_id,NEW.stage,'progress',NEW.progress,NEW.data_json
  );
  INSERT INTO public.entity_core_task_events (
    task_id,user_id,sequence,idempotency_key,event_type,
    from_status,to_status,source_surface,actor_type,actor_id,summary,details_json
  ) VALUES (
    v_task.task_id,NEW.user_id,v_event_sequence,v_idempotency_key,'checkpoint_saved',
    v_task.status,v_task.status,'android_device','device',NEW.device_id::text,
    'Mirrored an Android execution checkpoint into the canonical task ledger.',
    jsonb_build_object('checkpointSequence',v_sequence,'sourceSequence',NEW.sequence,'stage',NEW.stage,'progress',NEW.progress)
  );
  UPDATE public.entity_core_tasks
     SET checkpoint_sequence = v_sequence,
         event_sequence = v_event_sequence,
         version = version + 1,
         updated_at = now()
   WHERE task_id = v_task.task_id AND user_id = NEW.user_id;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.mirror_device_runner_checkpoint_to_entity_core() FROM PUBLIC, anonymous, authenticated;
DROP TRIGGER IF EXISTS device_runner_checkpoints_entity_core_mirror_trigger ON public.device_runner_checkpoints;
CREATE TRIGGER device_runner_checkpoints_entity_core_mirror_trigger
  AFTER INSERT ON public.device_runner_checkpoints
  FOR EACH ROW EXECUTE FUNCTION public.mirror_device_runner_checkpoint_to_entity_core();

COMMIT;
