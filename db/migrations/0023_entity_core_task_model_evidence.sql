-- Add explicit workload complexity and an account-scoped Entity Core task read.
-- Existing tasks are not retroactively classified; local model invocation history stays local.
BEGIN;

ALTER TABLE public.entity_core_tasks
  ADD COLUMN IF NOT EXISTS complexity text NOT NULL DEFAULT 'unclassified';

DO $constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.entity_core_tasks'::regclass
       AND conname = 'entity_core_tasks_complexity_check'
  ) THEN
    ALTER TABLE public.entity_core_tasks
      ADD CONSTRAINT entity_core_tasks_complexity_check
      CHECK (complexity IN ('routine','standard','complex','unclassified'));
  END IF;
END;
$constraint$;

-- Remove the ten-argument version before installing the extended RPC to avoid
-- PostgREST overload ambiguity. All existing tasks retain the new unclassified default.
DROP FUNCTION public.create_entity_core_task(text,text,text,text,text,text,jsonb,jsonb,uuid,text);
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
  p_execution_policy text DEFAULT 'foreground_user_initiated',
  p_complexity text DEFAULT 'unclassified'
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
    OR p_complexity IS NULL OR p_complexity NOT IN ('routine','standard','complex','unclassified')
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
    capability_id, objective, complexity, idempotency_key, execution_policy,
    status, assigned_agent_ids, plan_json, version, event_sequence
  ) VALUES (
    v_user_id, trim(p_client_task_id), trim(p_trace_id), NULLIF(trim(p_conversation_id), ''),
    p_source_surface, p_capability_id, trim(p_objective), p_complexity, p_idempotency_key,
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
        OR v_task.complexity <> p_complexity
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
        OR v_task.complexity <> p_complexity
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
      'status', v_task.status, 'complexity', v_task.complexity, 'version', v_task.version,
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
    jsonb_build_object('capabilityId', p_capability_id, 'complexity', p_complexity, 'assignedAgentIds', p_assigned_agent_ids)
  );

  RETURN jsonb_build_object(
    'taskId', v_task.task_id, 'clientTaskId', v_task.client_task_id,
    'status', v_task.status, 'complexity', v_task.complexity, 'version', v_task.version,
    'eventSequence', v_task.event_sequence, 'createdAt', v_task.created_at,
    'duplicate', false
  );
END;
$function$;

DROP FUNCTION public.list_entity_core_tasks(integer,timestamptz,uuid);
CREATE OR REPLACE FUNCTION public.list_entity_core_tasks(
  p_limit integer DEFAULT 30,
  p_before_created_at timestamptz DEFAULT NULL,
  p_before_task_id uuid DEFAULT NULL
)
RETURNS TABLE(
  task_id uuid, client_task_id text, trace_id text, conversation_id text,
  source_surface text, capability_id text, objective text, complexity text, status text,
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
    t.capability_id,t.objective,t.complexity,t.status,t.version,t.event_sequence,t.checkpoint_sequence,
    t.execution_policy,t.summary,t.assigned_agent_ids,t.plan_json,t.evidence_refs,
    t.created_at,t.updated_at,t.completed_at
  FROM public.entity_core_tasks t
  WHERE t.user_id = v_user_id
    AND (p_before_created_at IS NULL OR (t.created_at,t.task_id) < (p_before_created_at,p_before_task_id))
  ORDER BY t.created_at DESC,t.task_id DESC
  LIMIT v_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_entity_core_task(p_task_id uuid)
RETURNS TABLE(
  task_id uuid, client_task_id text, trace_id text, conversation_id text,
  source_surface text, capability_id text, objective text, complexity text,
  status text, version bigint, event_sequence bigint, checkpoint_sequence integer,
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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_task_id IS NULL THEN
    RAISE EXCEPTION 'A task ID is required.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT t.task_id,t.client_task_id,t.trace_id,t.conversation_id,t.source_surface,
    t.capability_id,t.objective,t.complexity,t.status,t.version,t.event_sequence,
    t.checkpoint_sequence,t.execution_policy,t.summary,t.assigned_agent_ids,
    t.plan_json,t.evidence_refs,t.created_at,t.updated_at,t.completed_at
  FROM public.entity_core_tasks t
  WHERE t.task_id = p_task_id AND t.user_id = v_user_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_entity_core_task(text,text,text,text,text,text,jsonb,jsonb,uuid,text,text)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.create_entity_core_task(text,text,text,text,text,text,jsonb,jsonb,uuid,text,text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.list_entity_core_tasks(integer,timestamptz,uuid)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.list_entity_core_tasks(integer,timestamptz,uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.get_entity_core_task(uuid)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.get_entity_core_task(uuid)
  TO authenticated;

COMMIT;
