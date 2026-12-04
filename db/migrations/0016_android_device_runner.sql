-- Account-scoped Android Device Runner registry and bounded task queue.
-- Separate from the finance-only manual Agent OS inbox (agent_os_job_queue).
-- All mutations go through authenticated SECURITY DEFINER RPCs with owner/device checks.
BEGIN;

CREATE OR REPLACE FUNCTION public.device_runner_json_is_safe(p_value jsonb, p_depth integer DEFAULT 0)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_key text;
  v_item jsonb;
  v_normalized_key text;
BEGIN
  IF p_value IS NULL OR p_depth > 6 THEN
    RETURN false;
  END IF;

  CASE jsonb_typeof(p_value)
    WHEN 'object' THEN
      FOR v_key, v_item IN SELECT key, value FROM jsonb_each(p_value) LOOP
        v_normalized_key := lower(regexp_replace(v_key, '([a-z0-9])([A-Z])', E'\\1_\\2', 'g'));
        v_normalized_key := regexp_replace(v_normalized_key, '[- ]', '_', 'g');
        IF v_normalized_key = ANY (ARRAY[
          'password', 'secret', 'secrets', 'api_key', 'apikey', 'access_token',
          'refresh_token', 'authorization', 'credentials', 'private_key',
          'service_role', 'shell', 'command', 'cmd', 'exec', 'execution', 'execute', 'eval',
          'script', 'run_command', 'file_write', 'write_file', 'repository_write',
          'deploy', 'deployment', 'merge', 'commit', 'trade', 'trading', 'order', 'broker'
        ]) OR v_normalized_key ~ '(^|_)(password|secret|secrets|api_key|apikey|access_token|refresh_token|authorization|credentials|private_key|service_role|shell|command|cmd|exec|execution|execute|eval|script|run_command|file_write|write_file|repository_write|deploy|deployment|merge|commit|trade|trading|order|broker)(_|$)' THEN
          RETURN false;
        END IF;
        IF NOT public.device_runner_json_is_safe(v_item, p_depth + 1) THEN
          RETURN false;
        END IF;
      END LOOP;
      RETURN true;
    WHEN 'array' THEN
      IF jsonb_array_length(p_value) > 100 THEN RETURN false; END IF;
      FOR v_item IN SELECT value FROM jsonb_array_elements(p_value) LOOP
        IF NOT public.device_runner_json_is_safe(v_item, p_depth + 1) THEN
          RETURN false;
        END IF;
      END LOOP;
      RETURN true;
    WHEN 'number' THEN
      RETURN p_value::text NOT IN ('NaN', 'Infinity', '-Infinity');
    WHEN 'string', 'boolean', 'null' THEN
      RETURN true;
    ELSE
      RETURN false;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.device_runner_json_is_safe(jsonb, integer) FROM PUBLIC, anonymous, authenticated;

CREATE OR REPLACE FUNCTION public.device_runner_objective_is_safe(p_objective text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT p_objective IS NOT NULL
     AND length(trim(p_objective)) BETWEEN 1 AND 500
     AND p_objective !~* '(^|[^[:alnum:]_])(shell|terminal|run[[:space:]]+(a[[:space:]]+)?command|execute[[:space:]]+arbitrary[[:space:]]+code|arbitrary[[:space:]]+code[[:space:]]+execution|production[[:space:]]+deploy(ment)?|deploy[[:space:]]+to[[:space:]]+production|deploy(ment)?[[:alnum:]_[:space:]-]{0,80}production|live[[:space:]]+trade|paper[[:space:]]+trade|place[[:space:]]+(a[[:space:]]+)?(live[[:space:]]+)?(buy|sell)[[:space:]]+order|broker[[:space:]]+order|read[[:space:]]+(api[[:space:]]+)?secrets?)([^[:alnum:]_]|$)';
$$;

REVOKE ALL ON FUNCTION public.device_runner_objective_is_safe(text)
  FROM PUBLIC, anonymous, authenticated;

CREATE TABLE IF NOT EXISTS public.device_runner_devices (
  device_id uuid PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  device_name text NOT NULL CHECK (length(device_name) BETWEEN 1 AND 80),
  platform text NOT NULL CHECK (platform = 'android'),
  app_version text NOT NULL CHECK (length(app_version) BETWEEN 1 AND 60),
  device_token_hash text NOT NULL CHECK (device_token_hash ~ '^[0-9a-f]{64}
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT device_runner_devices_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_devices_status_shape
    CHECK ((status = 'active' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL)),
  CONSTRAINT device_runner_devices_user_device_unique UNIQUE (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS device_runner_devices_owner_updated_idx
  ON public.device_runner_devices (user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION public.device_runner_device_token_valid(
  p_device_id uuid, p_user_id uuid, p_device_token text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $
  SELECT p_device_token IS NOT NULL
     AND p_device_token ~ '^[0-9a-f]{64}CREATE TABLE IF NOT EXISTS public.device_runner_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  device_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  task_type text NOT NULL CHECK (task_type IN (
    'research', 'repository_inspection', 'code_review',
    'document_processing', 'data_processing', 'patch_proposal'
  )),
  objective text NOT NULL CHECK (length(objective) BETWEEN 1 AND 500),
  input_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(input_json) = 'object'
    AND pg_column_size(input_json) <= 12000
    AND public.device_runner_json_is_safe(input_json, 0)
  ),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'claimed', 'running', 'paused', 'completed', 'failed', 'cancelled'
  )),
  approved_by_user_id uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
  max_attempts smallint NOT NULL DEFAULT 3 CHECK (max_attempts = 3),
  lease_token uuid,
  lease_expires_at timestamptz,
  checkpoint_sequence integer NOT NULL DEFAULT 0 CHECK (checkpoint_sequence >= 0),
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL DEFAULT 'queued' CHECK (length(stage) BETWEEN 1 AND 120),
  result_json jsonb CHECK (
    result_json IS NULL OR (
      jsonb_typeof(result_json) = 'object'
      AND pg_column_size(result_json) <= 12000
      AND public.device_runner_json_is_safe(result_json, 0)
    )
  ),
  failure_code text CHECK (failure_code IS NULL OR failure_code IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid', 'task_expired'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  started_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT device_runner_tasks_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_approval_fk
    FOREIGN KEY (approved_by_user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT device_runner_tasks_user_task_unique UNIQUE (user_id, task_id),
  CONSTRAINT device_runner_tasks_lease_shape CHECK (
    (status IN ('claimed', 'running') AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status NOT IN ('claimed', 'running') AND lease_token IS NULL AND lease_expires_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_completion_shape CHECK (
    (status IN ('completed', 'failed', 'cancelled') AND finished_at IS NOT NULL)
    OR (status NOT IN ('completed', 'failed', 'cancelled') AND finished_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_result_shape CHECK (
    (status = 'completed' AND result_json IS NOT NULL)
    OR (status <> 'completed' AND result_json IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS device_runner_tasks_device_claim_idx
  ON public.device_runner_tasks (device_id, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS device_runner_tasks_owner_created_idx
  ON public.device_runner_tasks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_checkpoints (
  checkpoint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  progress smallint NOT NULL CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL CHECK (length(stage) BETWEEN 1 AND 120),
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(data_json) = 'object'
    AND pg_column_size(data_json) <= 8000
    AND public.device_runner_json_is_safe(data_json, 0)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_checkpoints_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_sequence_unique UNIQUE (task_id, sequence)
);

CREATE INDEX IF NOT EXISTS device_runner_checkpoints_owner_created_idx
  ON public.device_runner_checkpoints (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'device_registered', 'device_seen', 'device_revoked',
    'queued', 'claimed', 'running', 'checkpoint', 'paused',
    'completed', 'failed', 'cancelled'
  )),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(details_json) = 'object' AND pg_column_size(details_json) <= 2048
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_events_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS device_runner_events_owner_created_idx
  ON public.device_runner_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS device_runner_events_task_created_idx
  ON public.device_runner_events (task_id, created_at);

ALTER TABLE public.device_runner_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.device_runner_devices,
  public.device_runner_tasks, public.device_runner_checkpoints,
  public.device_runner_events FROM PUBLIC, anonymous, authenticated;

GRANT SELECT (
  device_id, user_id, device_name, platform, app_version,
  status, last_seen_at, created_at, updated_at, revoked_at
) ON TABLE public.device_runner_devices TO authenticated;
GRANT SELECT (
  task_id, user_id, device_id, idempotency_key, task_type, objective, input_json,
  status, approved_by_user_id, approved_at, attempt_count, max_attempts,
  lease_expires_at, checkpoint_sequence, progress, stage, result_json,
  failure_code, created_at, updated_at, expires_at, started_at, finished_at
) ON TABLE public.device_runner_tasks TO authenticated;
GRANT SELECT ON TABLE public.device_runner_checkpoints TO authenticated;
GRANT SELECT ON TABLE public.device_runner_events TO authenticated;

CREATE POLICY device_runner_devices_owner_select
  ON public.device_runner_devices FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_tasks_owner_select
  ON public.device_runner_tasks FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_checkpoints_owner_select
  ON public.device_runner_checkpoints FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_events_owner_select
  ON public.device_runner_events FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE OR REPLACE FUNCTION public.register_device_runner_device(
  p_device_id uuid,
  p_device_name text,
  p_app_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_device public.device_runner_devices%ROWTYPE;
  v_device_token text := replace(gen_random_uuid()::text, '-', '')
    || replace(gen_random_uuid()::text, '-', '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_device_id IS NULL OR p_device_name IS NULL OR length(trim(p_device_name)) NOT BETWEEN 1 AND 80
     OR p_app_version IS NULL OR length(trim(p_app_version)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Device registration details are invalid.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_devices AS existing (
    device_id, user_id, device_name, platform, app_version, device_token_hash
  ) VALUES (
    p_device_id, v_user_id, trim(p_device_name), 'android', trim(p_app_version),
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_device_token, 'UTF8')), 'hex')
  )
  ON CONFLICT (device_id) DO UPDATE SET
    device_name = EXCLUDED.device_name,
    app_version = EXCLUDED.app_version,
    device_token_hash = EXCLUDED.device_token_hash,
    last_seen_at = now(),
    updated_at = now()
  WHERE existing.user_id = v_user_id AND existing.status = 'active'
  RETURNING * INTO v_device;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This device identifier is already registered to another account or has been revoked.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, CASE WHEN v_device.created_at >= now() - interval '2 seconds'
    THEN 'device_registered' ELSE 'device_seen' END,
    jsonb_build_object('platform', 'android', 'appVersion', v_device.app_version));

  RETURN jsonb_build_object(
    'deviceId', v_device.device_id,
    'deviceToken', v_device_token,
    'status', v_device.status,
    'createdAt', v_device.created_at,
    'lastSeenAt', v_device.last_seen_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_device_runner_device(p_device_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  UPDATE public.device_runner_devices
     SET status = 'revoked', revoked_at = now(), updated_at = now()
   WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active';
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 1 THEN
    WITH cancelled AS (
      UPDATE public.device_runner_tasks
         SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
             finished_at = now(), stage = 'cancelled', updated_at = now()
       WHERE device_id = p_device_id AND user_id = v_user_id
         AND status IN ('queued', 'claimed', 'running', 'paused')
      RETURNING task_id
    )
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, p_device_id, task_id, 'cancelled', jsonb_build_object('reason', 'device_revoked')
      FROM cancelled;

    INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, 'device_revoked', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_device_runner_task(
  p_device_id uuid,
  p_idempotency_key uuid,
  p_task_type text,
  p_objective text,
  p_input_json jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_input jsonb := COALESCE(p_input_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'An active device registered to this account is required.' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR p_task_type IS NULL
     OR p_task_type NOT IN ('research', 'repository_inspection', 'code_review',
       'document_processing', 'data_processing', 'patch_proposal')
     OR NOT public.device_runner_objective_is_safe(p_objective)
     OR jsonb_typeof(v_input) <> 'object' OR pg_column_size(v_input) > 12000
     OR NOT public.device_runner_json_is_safe(v_input, 0) THEN
    RAISE EXCEPTION 'Device task request is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_tasks (
    user_id, device_id, idempotency_key, task_type, objective,
    input_json, approved_by_user_id, approved_at
  ) VALUES (
    v_user_id, p_device_id, p_idempotency_key, p_task_type, trim(p_objective),
    v_input, v_user_id, now()
  )
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING * INTO v_task;

  IF NOT FOUND THEN
    SELECT * INTO v_task
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF v_task.device_id <> p_device_id OR v_task.task_type <> p_task_type
       OR v_task.objective <> trim(p_objective) OR v_task.input_json <> v_input THEN
      RAISE EXCEPTION 'The idempotency key was already used for a different device task.'
        USING ERRCODE = '23505';
    END IF;
  ELSE
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, v_task.task_id, 'queued',
      jsonb_build_object('taskType', v_task.task_type, 'approvedAt', v_task.approved_at));
  END IF;

  RETURN jsonb_build_object(
    'taskId', v_task.task_id,
    'deviceId', v_task.device_id,
    'taskType', v_task.task_type,
    'status', v_task.status,
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_device_runner_task(p_device_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The device is not active for this account.' USING ERRCODE = '42501';
  END IF;

  WITH expired AS (
    UPDATE public.device_runner_tasks
       SET status = 'failed',
           failure_code = CASE WHEN expires_at <= now() THEN 'task_expired' ELSE 'lease_expired' END,
           finished_at = now(), updated_at = now(), stage = 'failed',
           lease_token = NULL, lease_expires_at = NULL
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND (
         (status IN ('queued', 'claimed', 'running', 'paused') AND expires_at <= now())
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now()
             AND attempt_count >= max_attempts)
       )
    RETURNING task_id, failure_code
  )
  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  SELECT v_user_id, p_device_id, task_id, 'failed',
         jsonb_build_object('failureCode', failure_code)
    FROM expired;

  WITH candidate AS (
    SELECT task_id
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND expires_at > now() AND attempt_count < max_attempts
       AND (
         status = 'queued'
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now())
       )
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT 1
  )
  UPDATE public.device_runner_tasks AS task
     SET status = 'claimed',
         attempt_count = task.attempt_count + 1,
         lease_token = gen_random_uuid(),
         lease_expires_at = now() + interval '5 minutes',
         started_at = COALESCE(task.started_at, now()),
         updated_at = now(),
         stage = 'claimed'
    FROM candidate
   WHERE task.task_id = candidate.task_id
  RETURNING task.* INTO v_task;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, v_task.task_id, 'claimed',
    jsonb_build_object('attempt', v_task.attempt_count, 'leaseExpiresAt', v_task.lease_expires_at));

  RETURN jsonb_build_object(
    'protocolVersion', 1,
    'taskId', v_task.task_id,
    'accountId', v_user_id,
    'deviceId', p_device_id,
    'taskType', v_task.task_type,
    'objective', v_task.objective,
    'input', v_task.input_json,
    'status', v_task.status,
    'approval', jsonb_build_object(
      'status', 'approved',
      'approvedByAccountId', v_task.approved_by_user_id,
      'approvedAt', v_task.approved_at
    ),
    'lease', jsonb_build_object(
      'ownerDeviceId', p_device_id,
      'expiresAt', v_task.lease_expires_at,
      'token', v_task.lease_token
    ),
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at,
    'attempt', v_task.attempt_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.start_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid
)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'running', stage = 'running', updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'claimed' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'running', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid,
  p_sequence integer, p_progress integer, p_stage text, p_data_json jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_data jsonb := COALESCE(p_data_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_task
    FROM public.device_runner_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices d
     WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active'
  ) THEN
    RETURN false;
  END IF;
  IF p_sequence IS NULL OR p_sequence <> v_task.checkpoint_sequence + 1
     OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
     OR p_stage IS NULL OR length(trim(p_stage)) NOT BETWEEN 1 AND 120
     OR jsonb_typeof(v_data) <> 'object' OR pg_column_size(v_data) > 8000
     OR NOT public.device_runner_json_is_safe(v_data, 0) THEN
    RAISE EXCEPTION 'Device checkpoint is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_checkpoints (
    task_id, user_id, device_id, sequence, progress, stage, data_json
  ) VALUES (
    p_task_id, v_user_id, p_device_id, p_sequence, p_progress, trim(p_stage), v_data
  );

  UPDATE public.device_runner_tasks
     SET checkpoint_sequence = p_sequence, progress = p_progress,
         stage = trim(p_stage), updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, p_task_id, 'checkpoint',
    jsonb_build_object('sequence', p_sequence, 'progress', p_progress, 'stage', trim(p_stage)));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_result_json jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_result jsonb := COALESCE(p_result_json, '{}'::jsonb);
  v_updated integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(v_result) <> 'object' OR pg_column_size(v_result) > 12000
     OR NOT public.device_runner_json_is_safe(v_result, 0) THEN
    RAISE EXCEPTION 'Device task result is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.device_runner_tasks
     SET status = 'completed', result_json = v_result, progress = 100,
         stage = 'completed', finished_at = now(), updated_at = now(),
         lease_token = NULL, lease_expires_at = NULL
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'completed',
      jsonb_build_object('resultBytes', pg_column_size(v_result)));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_failure_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_failure_code IS NOT NULL AND p_failure_code NOT IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid'
  ) THEN
    RAISE EXCEPTION 'The device failure code is not supported.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         failure_code = CASE
           WHEN p_failure_code IS NOT NULL THEN p_failure_code
           WHEN attempt_count >= max_attempts THEN 'lease_expired'
           ELSE NULL
         END,
         finished_at = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN now() ELSE NULL END,
         lease_token = NULL, lease_expires_at = NULL,
         stage = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status IN ('claimed', 'running') AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active')
  RETURNING status INTO v_status;
  IF FOUND THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, v_status,
      jsonb_build_object('failureCode', p_failure_code));
  END IF;
  RETURN v_status IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_device_runner_task(p_device_id uuid, p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'queued', stage = 'queued', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'paused' AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'queued', jsonb_build_object('resumed', true));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_device_runner_task(p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
         finished_at = now(), stage = 'cancelled', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id
     AND status IN ('queued', 'claimed', 'running', 'paused');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, device_id, task_id, 'cancelled', '{}'::jsonb
      FROM public.device_runner_tasks WHERE task_id = p_task_id AND user_id = v_user_id;
  END IF;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_runner_device(uuid, text, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.revoke_device_runner_device(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.claim_device_runner_task(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.resume_device_runner_task(uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.cancel_device_runner_task(uuid)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.register_device_runner_device(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_device_runner_device(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_device_runner_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_device_runner_task(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_device_runner_task(uuid) TO authenticated;

COMMIT;
),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT device_runner_devices_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_devices_status_shape
    CHECK ((status = 'active' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL)),
  CONSTRAINT device_runner_devices_user_device_unique UNIQUE (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS device_runner_devices_owner_updated_idx
  ON public.device_runner_devices (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  device_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  task_type text NOT NULL CHECK (task_type IN (
    'research', 'repository_inspection', 'code_review',
    'document_processing', 'data_processing', 'patch_proposal'
  )),
  objective text NOT NULL CHECK (length(objective) BETWEEN 1 AND 500),
  input_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(input_json) = 'object'
    AND pg_column_size(input_json) <= 12000
    AND public.device_runner_json_is_safe(input_json, 0)
  ),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'claimed', 'running', 'paused', 'completed', 'failed', 'cancelled'
  )),
  approved_by_user_id uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
  max_attempts smallint NOT NULL DEFAULT 3 CHECK (max_attempts = 3),
  lease_token uuid,
  lease_expires_at timestamptz,
  checkpoint_sequence integer NOT NULL DEFAULT 0 CHECK (checkpoint_sequence >= 0),
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL DEFAULT 'queued' CHECK (length(stage) BETWEEN 1 AND 120),
  result_json jsonb CHECK (
    result_json IS NULL OR (
      jsonb_typeof(result_json) = 'object'
      AND pg_column_size(result_json) <= 12000
      AND public.device_runner_json_is_safe(result_json, 0)
    )
  ),
  failure_code text CHECK (failure_code IS NULL OR failure_code IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid', 'task_expired'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  started_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT device_runner_tasks_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_approval_fk
    FOREIGN KEY (approved_by_user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT device_runner_tasks_user_task_unique UNIQUE (user_id, task_id),
  CONSTRAINT device_runner_tasks_lease_shape CHECK (
    (status IN ('claimed', 'running') AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status NOT IN ('claimed', 'running') AND lease_token IS NULL AND lease_expires_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_completion_shape CHECK (
    (status IN ('completed', 'failed', 'cancelled') AND finished_at IS NOT NULL)
    OR (status NOT IN ('completed', 'failed', 'cancelled') AND finished_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_result_shape CHECK (
    (status = 'completed' AND result_json IS NOT NULL)
    OR (status <> 'completed' AND result_json IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS device_runner_tasks_device_claim_idx
  ON public.device_runner_tasks (device_id, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS device_runner_tasks_owner_created_idx
  ON public.device_runner_tasks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_checkpoints (
  checkpoint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  progress smallint NOT NULL CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL CHECK (length(stage) BETWEEN 1 AND 120),
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(data_json) = 'object'
    AND pg_column_size(data_json) <= 8000
    AND public.device_runner_json_is_safe(data_json, 0)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_checkpoints_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_sequence_unique UNIQUE (task_id, sequence)
);

CREATE INDEX IF NOT EXISTS device_runner_checkpoints_owner_created_idx
  ON public.device_runner_checkpoints (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'device_registered', 'device_seen', 'device_revoked',
    'queued', 'claimed', 'running', 'checkpoint', 'paused',
    'completed', 'failed', 'cancelled'
  )),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(details_json) = 'object' AND pg_column_size(details_json) <= 2048
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_events_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS device_runner_events_owner_created_idx
  ON public.device_runner_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS device_runner_events_task_created_idx
  ON public.device_runner_events (task_id, created_at);

ALTER TABLE public.device_runner_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.device_runner_devices,
  public.device_runner_tasks, public.device_runner_checkpoints,
  public.device_runner_events FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON TABLE public.device_runner_devices TO authenticated;
GRANT SELECT (
  task_id, user_id, device_id, idempotency_key, task_type, objective, input_json,
  status, approved_by_user_id, approved_at, attempt_count, max_attempts,
  lease_expires_at, checkpoint_sequence, progress, stage, result_json,
  failure_code, created_at, updated_at, expires_at, started_at, finished_at
) ON TABLE public.device_runner_tasks TO authenticated;
GRANT SELECT ON TABLE public.device_runner_checkpoints TO authenticated;
GRANT SELECT ON TABLE public.device_runner_events TO authenticated;

CREATE POLICY device_runner_devices_owner_select
  ON public.device_runner_devices FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_tasks_owner_select
  ON public.device_runner_tasks FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_checkpoints_owner_select
  ON public.device_runner_checkpoints FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_events_owner_select
  ON public.device_runner_events FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE OR REPLACE FUNCTION public.register_device_runner_device(
  p_device_id uuid,
  p_device_name text,
  p_app_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_device public.device_runner_devices%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_device_id IS NULL OR p_device_name IS NULL OR length(trim(p_device_name)) NOT BETWEEN 1 AND 80
     OR p_app_version IS NULL OR length(trim(p_app_version)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Device registration details are invalid.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_devices AS existing (
    device_id, user_id, device_name, platform, app_version
  ) VALUES (
    p_device_id, v_user_id, trim(p_device_name), 'android', trim(p_app_version)
  )
  ON CONFLICT (device_id) DO UPDATE SET
    device_name = EXCLUDED.device_name,
    app_version = EXCLUDED.app_version,
    last_seen_at = now(),
    updated_at = now()
  WHERE existing.user_id = v_user_id AND existing.status = 'active'
  RETURNING * INTO v_device;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This device identifier is already registered to another account or has been revoked.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, CASE WHEN v_device.created_at >= now() - interval '2 seconds'
    THEN 'device_registered' ELSE 'device_seen' END,
    jsonb_build_object('platform', 'android', 'appVersion', v_device.app_version));

  RETURN jsonb_build_object(
    'deviceId', v_device.device_id,
    'status', v_device.status,
    'createdAt', v_device.created_at,
    'lastSeenAt', v_device.last_seen_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_device_runner_device(p_device_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  UPDATE public.device_runner_devices
     SET status = 'revoked', revoked_at = now(), updated_at = now()
   WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active';
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 1 THEN
    WITH cancelled AS (
      UPDATE public.device_runner_tasks
         SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
             finished_at = now(), stage = 'cancelled', updated_at = now()
       WHERE device_id = p_device_id AND user_id = v_user_id
         AND status IN ('queued', 'claimed', 'running', 'paused')
      RETURNING task_id
    )
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, p_device_id, task_id, 'cancelled', jsonb_build_object('reason', 'device_revoked')
      FROM cancelled;

    INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, 'device_revoked', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_device_runner_task(
  p_device_id uuid,
  p_idempotency_key uuid,
  p_task_type text,
  p_objective text,
  p_input_json jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_input jsonb := COALESCE(p_input_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'An active device registered to this account is required.' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR p_task_type IS NULL
     OR p_task_type NOT IN ('research', 'repository_inspection', 'code_review',
       'document_processing', 'data_processing', 'patch_proposal')
     OR NOT public.device_runner_objective_is_safe(p_objective)
     OR jsonb_typeof(v_input) <> 'object' OR pg_column_size(v_input) > 12000
     OR NOT public.device_runner_json_is_safe(v_input, 0) THEN
    RAISE EXCEPTION 'Device task request is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_tasks (
    user_id, device_id, idempotency_key, task_type, objective,
    input_json, approved_by_user_id, approved_at
  ) VALUES (
    v_user_id, p_device_id, p_idempotency_key, p_task_type, trim(p_objective),
    v_input, v_user_id, now()
  )
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING * INTO v_task;

  IF NOT FOUND THEN
    SELECT * INTO v_task
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF v_task.device_id <> p_device_id OR v_task.task_type <> p_task_type
       OR v_task.objective <> trim(p_objective) OR v_task.input_json <> v_input THEN
      RAISE EXCEPTION 'The idempotency key was already used for a different device task.'
        USING ERRCODE = '23505';
    END IF;
  ELSE
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, v_task.task_id, 'queued',
      jsonb_build_object('taskType', v_task.task_type, 'approvedAt', v_task.approved_at));
  END IF;

  RETURN jsonb_build_object(
    'taskId', v_task.task_id,
    'deviceId', v_task.device_id,
    'taskType', v_task.task_type,
    'status', v_task.status,
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_device_runner_task(p_device_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The device is not active for this account.' USING ERRCODE = '42501';
  END IF;

  WITH expired AS (
    UPDATE public.device_runner_tasks
       SET status = 'failed',
           failure_code = CASE WHEN expires_at <= now() THEN 'task_expired' ELSE 'lease_expired' END,
           finished_at = now(), updated_at = now(), stage = 'failed',
           lease_token = NULL, lease_expires_at = NULL
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND (
         (status IN ('queued', 'claimed', 'running', 'paused') AND expires_at <= now())
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now()
             AND attempt_count >= max_attempts)
       )
    RETURNING task_id, failure_code
  )
  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  SELECT v_user_id, p_device_id, task_id, 'failed',
         jsonb_build_object('failureCode', failure_code)
    FROM expired;

  WITH candidate AS (
    SELECT task_id
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND expires_at > now() AND attempt_count < max_attempts
       AND (
         status = 'queued'
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now())
       )
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT 1
  )
  UPDATE public.device_runner_tasks AS task
     SET status = 'claimed',
         attempt_count = task.attempt_count + 1,
         lease_token = gen_random_uuid(),
         lease_expires_at = now() + interval '5 minutes',
         started_at = COALESCE(task.started_at, now()),
         updated_at = now(),
         stage = 'claimed'
    FROM candidate
   WHERE task.task_id = candidate.task_id
  RETURNING task.* INTO v_task;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, v_task.task_id, 'claimed',
    jsonb_build_object('attempt', v_task.attempt_count, 'leaseExpiresAt', v_task.lease_expires_at));

  RETURN jsonb_build_object(
    'protocolVersion', 1,
    'taskId', v_task.task_id,
    'accountId', v_user_id,
    'deviceId', p_device_id,
    'taskType', v_task.task_type,
    'objective', v_task.objective,
    'input', v_task.input_json,
    'status', v_task.status,
    'approval', jsonb_build_object(
      'status', 'approved',
      'approvedByAccountId', v_task.approved_by_user_id,
      'approvedAt', v_task.approved_at
    ),
    'lease', jsonb_build_object(
      'ownerDeviceId', p_device_id,
      'expiresAt', v_task.lease_expires_at,
      'token', v_task.lease_token
    ),
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at,
    'attempt', v_task.attempt_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.start_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid
)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'running', stage = 'running', updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'claimed' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'running', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid,
  p_sequence integer, p_progress integer, p_stage text, p_data_json jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_data jsonb := COALESCE(p_data_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_task
    FROM public.device_runner_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices d
     WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active'
  ) THEN
    RETURN false;
  END IF;
  IF p_sequence IS NULL OR p_sequence <> v_task.checkpoint_sequence + 1
     OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
     OR p_stage IS NULL OR length(trim(p_stage)) NOT BETWEEN 1 AND 120
     OR jsonb_typeof(v_data) <> 'object' OR pg_column_size(v_data) > 8000
     OR NOT public.device_runner_json_is_safe(v_data, 0) THEN
    RAISE EXCEPTION 'Device checkpoint is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_checkpoints (
    task_id, user_id, device_id, sequence, progress, stage, data_json
  ) VALUES (
    p_task_id, v_user_id, p_device_id, p_sequence, p_progress, trim(p_stage), v_data
  );

  UPDATE public.device_runner_tasks
     SET checkpoint_sequence = p_sequence, progress = p_progress,
         stage = trim(p_stage), updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, p_task_id, 'checkpoint',
    jsonb_build_object('sequence', p_sequence, 'progress', p_progress, 'stage', trim(p_stage)));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_result_json jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_result jsonb := COALESCE(p_result_json, '{}'::jsonb);
  v_updated integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(v_result) <> 'object' OR pg_column_size(v_result) > 12000
     OR NOT public.device_runner_json_is_safe(v_result, 0) THEN
    RAISE EXCEPTION 'Device task result is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.device_runner_tasks
     SET status = 'completed', result_json = v_result, progress = 100,
         stage = 'completed', finished_at = now(), updated_at = now(),
         lease_token = NULL, lease_expires_at = NULL
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'completed',
      jsonb_build_object('resultBytes', pg_column_size(v_result)));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_failure_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_failure_code IS NOT NULL AND p_failure_code NOT IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid'
  ) THEN
    RAISE EXCEPTION 'The device failure code is not supported.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         failure_code = CASE
           WHEN p_failure_code IS NOT NULL THEN p_failure_code
           WHEN attempt_count >= max_attempts THEN 'lease_expired'
           ELSE NULL
         END,
         finished_at = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN now() ELSE NULL END,
         lease_token = NULL, lease_expires_at = NULL,
         stage = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status IN ('claimed', 'running') AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active')
  RETURNING status INTO v_status;
  IF FOUND THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, v_status,
      jsonb_build_object('failureCode', p_failure_code));
  END IF;
  RETURN v_status IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_device_runner_task(p_device_id uuid, p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'queued', stage = 'queued', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'paused' AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'queued', jsonb_build_object('resumed', true));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_device_runner_task(p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
         finished_at = now(), stage = 'cancelled', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id
     AND status IN ('queued', 'claimed', 'running', 'paused');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, device_id, task_id, 'cancelled', '{}'::jsonb
      FROM public.device_runner_tasks WHERE task_id = p_task_id AND user_id = v_user_id;
  END IF;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_runner_device(uuid, text, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.revoke_device_runner_device(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.claim_device_runner_task(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.resume_device_runner_task(uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.cancel_device_runner_task(uuid)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.register_device_runner_device(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_device_runner_device(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_device_runner_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_device_runner_task(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_device_runner_task(uuid) TO authenticated;

COMMIT;

     AND EXISTS (
       SELECT 1 FROM public.device_runner_devices d
        WHERE d.device_id = p_device_id
          AND d.user_id = p_user_id
          AND d.status = 'active'
          AND d.device_token_hash = pg_catalog.encode(
            pg_catalog.sha256(pg_catalog.convert_to(p_device_token, 'UTF8')), 'hex'
          )
     );
$;

REVOKE ALL ON FUNCTION public.device_runner_device_token_valid(uuid, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

CREATE TABLE IF NOT EXISTS public.device_runner_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  device_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  task_type text NOT NULL CHECK (task_type IN (
    'research', 'repository_inspection', 'code_review',
    'document_processing', 'data_processing', 'patch_proposal'
  )),
  objective text NOT NULL CHECK (length(objective) BETWEEN 1 AND 500),
  input_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(input_json) = 'object'
    AND pg_column_size(input_json) <= 12000
    AND public.device_runner_json_is_safe(input_json, 0)
  ),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'claimed', 'running', 'paused', 'completed', 'failed', 'cancelled'
  )),
  approved_by_user_id uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
  max_attempts smallint NOT NULL DEFAULT 3 CHECK (max_attempts = 3),
  lease_token uuid,
  lease_expires_at timestamptz,
  checkpoint_sequence integer NOT NULL DEFAULT 0 CHECK (checkpoint_sequence >= 0),
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL DEFAULT 'queued' CHECK (length(stage) BETWEEN 1 AND 120),
  result_json jsonb CHECK (
    result_json IS NULL OR (
      jsonb_typeof(result_json) = 'object'
      AND pg_column_size(result_json) <= 12000
      AND public.device_runner_json_is_safe(result_json, 0)
    )
  ),
  failure_code text CHECK (failure_code IS NULL OR failure_code IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid', 'task_expired'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  started_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT device_runner_tasks_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_approval_fk
    FOREIGN KEY (approved_by_user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT device_runner_tasks_user_task_unique UNIQUE (user_id, task_id),
  CONSTRAINT device_runner_tasks_lease_shape CHECK (
    (status IN ('claimed', 'running') AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status NOT IN ('claimed', 'running') AND lease_token IS NULL AND lease_expires_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_completion_shape CHECK (
    (status IN ('completed', 'failed', 'cancelled') AND finished_at IS NOT NULL)
    OR (status NOT IN ('completed', 'failed', 'cancelled') AND finished_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_result_shape CHECK (
    (status = 'completed' AND result_json IS NOT NULL)
    OR (status <> 'completed' AND result_json IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS device_runner_tasks_device_claim_idx
  ON public.device_runner_tasks (device_id, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS device_runner_tasks_owner_created_idx
  ON public.device_runner_tasks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_checkpoints (
  checkpoint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  progress smallint NOT NULL CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL CHECK (length(stage) BETWEEN 1 AND 120),
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(data_json) = 'object'
    AND pg_column_size(data_json) <= 8000
    AND public.device_runner_json_is_safe(data_json, 0)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_checkpoints_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_sequence_unique UNIQUE (task_id, sequence)
);

CREATE INDEX IF NOT EXISTS device_runner_checkpoints_owner_created_idx
  ON public.device_runner_checkpoints (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'device_registered', 'device_seen', 'device_revoked',
    'queued', 'claimed', 'running', 'checkpoint', 'paused',
    'completed', 'failed', 'cancelled'
  )),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(details_json) = 'object' AND pg_column_size(details_json) <= 2048
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_events_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS device_runner_events_owner_created_idx
  ON public.device_runner_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS device_runner_events_task_created_idx
  ON public.device_runner_events (task_id, created_at);

ALTER TABLE public.device_runner_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.device_runner_devices,
  public.device_runner_tasks, public.device_runner_checkpoints,
  public.device_runner_events FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON TABLE public.device_runner_devices TO authenticated;
GRANT SELECT (
  task_id, user_id, device_id, idempotency_key, task_type, objective, input_json,
  status, approved_by_user_id, approved_at, attempt_count, max_attempts,
  lease_expires_at, checkpoint_sequence, progress, stage, result_json,
  failure_code, created_at, updated_at, expires_at, started_at, finished_at
) ON TABLE public.device_runner_tasks TO authenticated;
GRANT SELECT ON TABLE public.device_runner_checkpoints TO authenticated;
GRANT SELECT ON TABLE public.device_runner_events TO authenticated;

CREATE POLICY device_runner_devices_owner_select
  ON public.device_runner_devices FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_tasks_owner_select
  ON public.device_runner_tasks FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_checkpoints_owner_select
  ON public.device_runner_checkpoints FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_events_owner_select
  ON public.device_runner_events FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE OR REPLACE FUNCTION public.register_device_runner_device(
  p_device_id uuid,
  p_device_name text,
  p_app_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_device public.device_runner_devices%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_device_id IS NULL OR p_device_name IS NULL OR length(trim(p_device_name)) NOT BETWEEN 1 AND 80
     OR p_app_version IS NULL OR length(trim(p_app_version)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Device registration details are invalid.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_devices AS existing (
    device_id, user_id, device_name, platform, app_version
  ) VALUES (
    p_device_id, v_user_id, trim(p_device_name), 'android', trim(p_app_version)
  )
  ON CONFLICT (device_id) DO UPDATE SET
    device_name = EXCLUDED.device_name,
    app_version = EXCLUDED.app_version,
    last_seen_at = now(),
    updated_at = now()
  WHERE existing.user_id = v_user_id AND existing.status = 'active'
  RETURNING * INTO v_device;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This device identifier is already registered to another account or has been revoked.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, CASE WHEN v_device.created_at >= now() - interval '2 seconds'
    THEN 'device_registered' ELSE 'device_seen' END,
    jsonb_build_object('platform', 'android', 'appVersion', v_device.app_version));

  RETURN jsonb_build_object(
    'deviceId', v_device.device_id,
    'status', v_device.status,
    'createdAt', v_device.created_at,
    'lastSeenAt', v_device.last_seen_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_device_runner_device(p_device_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  UPDATE public.device_runner_devices
     SET status = 'revoked', revoked_at = now(), updated_at = now()
   WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active';
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 1 THEN
    WITH cancelled AS (
      UPDATE public.device_runner_tasks
         SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
             finished_at = now(), stage = 'cancelled', updated_at = now()
       WHERE device_id = p_device_id AND user_id = v_user_id
         AND status IN ('queued', 'claimed', 'running', 'paused')
      RETURNING task_id
    )
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, p_device_id, task_id, 'cancelled', jsonb_build_object('reason', 'device_revoked')
      FROM cancelled;

    INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, 'device_revoked', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_device_runner_task(
  p_device_id uuid,
  p_idempotency_key uuid,
  p_task_type text,
  p_objective text,
  p_input_json jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_input jsonb := COALESCE(p_input_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'An active device registered to this account is required.' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR p_task_type IS NULL
     OR p_task_type NOT IN ('research', 'repository_inspection', 'code_review',
       'document_processing', 'data_processing', 'patch_proposal')
     OR NOT public.device_runner_objective_is_safe(p_objective)
     OR jsonb_typeof(v_input) <> 'object' OR pg_column_size(v_input) > 12000
     OR NOT public.device_runner_json_is_safe(v_input, 0) THEN
    RAISE EXCEPTION 'Device task request is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_tasks (
    user_id, device_id, idempotency_key, task_type, objective,
    input_json, approved_by_user_id, approved_at
  ) VALUES (
    v_user_id, p_device_id, p_idempotency_key, p_task_type, trim(p_objective),
    v_input, v_user_id, now()
  )
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING * INTO v_task;

  IF NOT FOUND THEN
    SELECT * INTO v_task
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF v_task.device_id <> p_device_id OR v_task.task_type <> p_task_type
       OR v_task.objective <> trim(p_objective) OR v_task.input_json <> v_input THEN
      RAISE EXCEPTION 'The idempotency key was already used for a different device task.'
        USING ERRCODE = '23505';
    END IF;
  ELSE
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, v_task.task_id, 'queued',
      jsonb_build_object('taskType', v_task.task_type, 'approvedAt', v_task.approved_at));
  END IF;

  RETURN jsonb_build_object(
    'taskId', v_task.task_id,
    'deviceId', v_task.device_id,
    'taskType', v_task.task_type,
    'status', v_task.status,
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_device_runner_task(p_device_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The device is not active for this account.' USING ERRCODE = '42501';
  END IF;

  WITH expired AS (
    UPDATE public.device_runner_tasks
       SET status = 'failed',
           failure_code = CASE WHEN expires_at <= now() THEN 'task_expired' ELSE 'lease_expired' END,
           finished_at = now(), updated_at = now(), stage = 'failed',
           lease_token = NULL, lease_expires_at = NULL
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND (
         (status IN ('queued', 'claimed', 'running', 'paused') AND expires_at <= now())
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now()
             AND attempt_count >= max_attempts)
       )
    RETURNING task_id, failure_code
  )
  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  SELECT v_user_id, p_device_id, task_id, 'failed',
         jsonb_build_object('failureCode', failure_code)
    FROM expired;

  WITH candidate AS (
    SELECT task_id
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND expires_at > now() AND attempt_count < max_attempts
       AND (
         status = 'queued'
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now())
       )
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT 1
  )
  UPDATE public.device_runner_tasks AS task
     SET status = 'claimed',
         attempt_count = task.attempt_count + 1,
         lease_token = gen_random_uuid(),
         lease_expires_at = now() + interval '5 minutes',
         started_at = COALESCE(task.started_at, now()),
         updated_at = now(),
         stage = 'claimed'
    FROM candidate
   WHERE task.task_id = candidate.task_id
  RETURNING task.* INTO v_task;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, v_task.task_id, 'claimed',
    jsonb_build_object('attempt', v_task.attempt_count, 'leaseExpiresAt', v_task.lease_expires_at));

  RETURN jsonb_build_object(
    'protocolVersion', 1,
    'taskId', v_task.task_id,
    'accountId', v_user_id,
    'deviceId', p_device_id,
    'taskType', v_task.task_type,
    'objective', v_task.objective,
    'input', v_task.input_json,
    'status', v_task.status,
    'approval', jsonb_build_object(
      'status', 'approved',
      'approvedByAccountId', v_task.approved_by_user_id,
      'approvedAt', v_task.approved_at
    ),
    'lease', jsonb_build_object(
      'ownerDeviceId', p_device_id,
      'expiresAt', v_task.lease_expires_at,
      'token', v_task.lease_token
    ),
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at,
    'attempt', v_task.attempt_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.start_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid
)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'running', stage = 'running', updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'claimed' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'running', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid,
  p_sequence integer, p_progress integer, p_stage text, p_data_json jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_data jsonb := COALESCE(p_data_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_task
    FROM public.device_runner_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices d
     WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active'
  ) THEN
    RETURN false;
  END IF;
  IF p_sequence IS NULL OR p_sequence <> v_task.checkpoint_sequence + 1
     OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
     OR p_stage IS NULL OR length(trim(p_stage)) NOT BETWEEN 1 AND 120
     OR jsonb_typeof(v_data) <> 'object' OR pg_column_size(v_data) > 8000
     OR NOT public.device_runner_json_is_safe(v_data, 0) THEN
    RAISE EXCEPTION 'Device checkpoint is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_checkpoints (
    task_id, user_id, device_id, sequence, progress, stage, data_json
  ) VALUES (
    p_task_id, v_user_id, p_device_id, p_sequence, p_progress, trim(p_stage), v_data
  );

  UPDATE public.device_runner_tasks
     SET checkpoint_sequence = p_sequence, progress = p_progress,
         stage = trim(p_stage), updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, p_task_id, 'checkpoint',
    jsonb_build_object('sequence', p_sequence, 'progress', p_progress, 'stage', trim(p_stage)));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_result_json jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_result jsonb := COALESCE(p_result_json, '{}'::jsonb);
  v_updated integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(v_result) <> 'object' OR pg_column_size(v_result) > 12000
     OR NOT public.device_runner_json_is_safe(v_result, 0) THEN
    RAISE EXCEPTION 'Device task result is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.device_runner_tasks
     SET status = 'completed', result_json = v_result, progress = 100,
         stage = 'completed', finished_at = now(), updated_at = now(),
         lease_token = NULL, lease_expires_at = NULL
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'completed',
      jsonb_build_object('resultBytes', pg_column_size(v_result)));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_failure_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_failure_code IS NOT NULL AND p_failure_code NOT IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid'
  ) THEN
    RAISE EXCEPTION 'The device failure code is not supported.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         failure_code = CASE
           WHEN p_failure_code IS NOT NULL THEN p_failure_code
           WHEN attempt_count >= max_attempts THEN 'lease_expired'
           ELSE NULL
         END,
         finished_at = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN now() ELSE NULL END,
         lease_token = NULL, lease_expires_at = NULL,
         stage = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status IN ('claimed', 'running') AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active')
  RETURNING status INTO v_status;
  IF FOUND THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, v_status,
      jsonb_build_object('failureCode', p_failure_code));
  END IF;
  RETURN v_status IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_device_runner_task(p_device_id uuid, p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'queued', stage = 'queued', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'paused' AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'queued', jsonb_build_object('resumed', true));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_device_runner_task(p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
         finished_at = now(), stage = 'cancelled', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id
     AND status IN ('queued', 'claimed', 'running', 'paused');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, device_id, task_id, 'cancelled', '{}'::jsonb
      FROM public.device_runner_tasks WHERE task_id = p_task_id AND user_id = v_user_id;
  END IF;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_runner_device(uuid, text, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.revoke_device_runner_device(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.claim_device_runner_task(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.resume_device_runner_task(uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.cancel_device_runner_task(uuid)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.register_device_runner_device(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_device_runner_device(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_device_runner_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_device_runner_task(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_device_runner_task(uuid) TO authenticated;

COMMIT;
),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT device_runner_devices_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_devices_status_shape
    CHECK ((status = 'active' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL)),
  CONSTRAINT device_runner_devices_user_device_unique UNIQUE (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS device_runner_devices_owner_updated_idx
  ON public.device_runner_devices (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  device_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  task_type text NOT NULL CHECK (task_type IN (
    'research', 'repository_inspection', 'code_review',
    'document_processing', 'data_processing', 'patch_proposal'
  )),
  objective text NOT NULL CHECK (length(objective) BETWEEN 1 AND 500),
  input_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(input_json) = 'object'
    AND pg_column_size(input_json) <= 12000
    AND public.device_runner_json_is_safe(input_json, 0)
  ),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'claimed', 'running', 'paused', 'completed', 'failed', 'cancelled'
  )),
  approved_by_user_id uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
  max_attempts smallint NOT NULL DEFAULT 3 CHECK (max_attempts = 3),
  lease_token uuid,
  lease_expires_at timestamptz,
  checkpoint_sequence integer NOT NULL DEFAULT 0 CHECK (checkpoint_sequence >= 0),
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL DEFAULT 'queued' CHECK (length(stage) BETWEEN 1 AND 120),
  result_json jsonb CHECK (
    result_json IS NULL OR (
      jsonb_typeof(result_json) = 'object'
      AND pg_column_size(result_json) <= 12000
      AND public.device_runner_json_is_safe(result_json, 0)
    )
  ),
  failure_code text CHECK (failure_code IS NULL OR failure_code IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid', 'task_expired'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  started_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT device_runner_tasks_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_approval_fk
    FOREIGN KEY (approved_by_user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_tasks_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT device_runner_tasks_user_task_unique UNIQUE (user_id, task_id),
  CONSTRAINT device_runner_tasks_lease_shape CHECK (
    (status IN ('claimed', 'running') AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status NOT IN ('claimed', 'running') AND lease_token IS NULL AND lease_expires_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_completion_shape CHECK (
    (status IN ('completed', 'failed', 'cancelled') AND finished_at IS NOT NULL)
    OR (status NOT IN ('completed', 'failed', 'cancelled') AND finished_at IS NULL)
  ),
  CONSTRAINT device_runner_tasks_result_shape CHECK (
    (status = 'completed' AND result_json IS NOT NULL)
    OR (status <> 'completed' AND result_json IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS device_runner_tasks_device_claim_idx
  ON public.device_runner_tasks (device_id, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS device_runner_tasks_owner_created_idx
  ON public.device_runner_tasks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_checkpoints (
  checkpoint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  progress smallint NOT NULL CHECK (progress BETWEEN 0 AND 100),
  stage text NOT NULL CHECK (length(stage) BETWEEN 1 AND 120),
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(data_json) = 'object'
    AND pg_column_size(data_json) <= 8000
    AND public.device_runner_json_is_safe(data_json, 0)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_checkpoints_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_checkpoints_sequence_unique UNIQUE (task_id, sequence)
);

CREATE INDEX IF NOT EXISTS device_runner_checkpoints_owner_created_idx
  ON public.device_runner_checkpoints (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.device_runner_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'device_registered', 'device_seen', 'device_revoked',
    'queued', 'claimed', 'running', 'checkpoint', 'paused',
    'completed', 'failed', 'cancelled'
  )),
  details_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(details_json) = 'object' AND pg_column_size(details_json) <= 2048
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT device_runner_events_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_device_fk
    FOREIGN KEY (user_id, device_id)
    REFERENCES public.device_runner_devices(user_id, device_id) ON DELETE CASCADE,
  CONSTRAINT device_runner_events_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.device_runner_tasks(user_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS device_runner_events_owner_created_idx
  ON public.device_runner_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS device_runner_events_task_created_idx
  ON public.device_runner_events (task_id, created_at);

ALTER TABLE public.device_runner_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_runner_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.device_runner_devices,
  public.device_runner_tasks, public.device_runner_checkpoints,
  public.device_runner_events FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON TABLE public.device_runner_devices TO authenticated;
GRANT SELECT (
  task_id, user_id, device_id, idempotency_key, task_type, objective, input_json,
  status, approved_by_user_id, approved_at, attempt_count, max_attempts,
  lease_expires_at, checkpoint_sequence, progress, stage, result_json,
  failure_code, created_at, updated_at, expires_at, started_at, finished_at
) ON TABLE public.device_runner_tasks TO authenticated;
GRANT SELECT ON TABLE public.device_runner_checkpoints TO authenticated;
GRANT SELECT ON TABLE public.device_runner_events TO authenticated;

CREATE POLICY device_runner_devices_owner_select
  ON public.device_runner_devices FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_tasks_owner_select
  ON public.device_runner_tasks FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_checkpoints_owner_select
  ON public.device_runner_checkpoints FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY device_runner_events_owner_select
  ON public.device_runner_events FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE OR REPLACE FUNCTION public.register_device_runner_device(
  p_device_id uuid,
  p_device_name text,
  p_app_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_device public.device_runner_devices%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_device_id IS NULL OR p_device_name IS NULL OR length(trim(p_device_name)) NOT BETWEEN 1 AND 80
     OR p_app_version IS NULL OR length(trim(p_app_version)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Device registration details are invalid.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_devices AS existing (
    device_id, user_id, device_name, platform, app_version
  ) VALUES (
    p_device_id, v_user_id, trim(p_device_name), 'android', trim(p_app_version)
  )
  ON CONFLICT (device_id) DO UPDATE SET
    device_name = EXCLUDED.device_name,
    app_version = EXCLUDED.app_version,
    last_seen_at = now(),
    updated_at = now()
  WHERE existing.user_id = v_user_id AND existing.status = 'active'
  RETURNING * INTO v_device;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This device identifier is already registered to another account or has been revoked.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, CASE WHEN v_device.created_at >= now() - interval '2 seconds'
    THEN 'device_registered' ELSE 'device_seen' END,
    jsonb_build_object('platform', 'android', 'appVersion', v_device.app_version));

  RETURN jsonb_build_object(
    'deviceId', v_device.device_id,
    'status', v_device.status,
    'createdAt', v_device.created_at,
    'lastSeenAt', v_device.last_seen_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_device_runner_device(p_device_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;

  UPDATE public.device_runner_devices
     SET status = 'revoked', revoked_at = now(), updated_at = now()
   WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active';
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 1 THEN
    WITH cancelled AS (
      UPDATE public.device_runner_tasks
         SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
             finished_at = now(), stage = 'cancelled', updated_at = now()
       WHERE device_id = p_device_id AND user_id = v_user_id
         AND status IN ('queued', 'claimed', 'running', 'paused')
      RETURNING task_id
    )
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, p_device_id, task_id, 'cancelled', jsonb_build_object('reason', 'device_revoked')
      FROM cancelled;

    INSERT INTO public.device_runner_events (user_id, device_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, 'device_revoked', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_device_runner_task(
  p_device_id uuid,
  p_idempotency_key uuid,
  p_task_type text,
  p_objective text,
  p_input_json jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_input jsonb := COALESCE(p_input_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'An active device registered to this account is required.' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR p_task_type IS NULL
     OR p_task_type NOT IN ('research', 'repository_inspection', 'code_review',
       'document_processing', 'data_processing', 'patch_proposal')
     OR NOT public.device_runner_objective_is_safe(p_objective)
     OR jsonb_typeof(v_input) <> 'object' OR pg_column_size(v_input) > 12000
     OR NOT public.device_runner_json_is_safe(v_input, 0) THEN
    RAISE EXCEPTION 'Device task request is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_tasks (
    user_id, device_id, idempotency_key, task_type, objective,
    input_json, approved_by_user_id, approved_at
  ) VALUES (
    v_user_id, p_device_id, p_idempotency_key, p_task_type, trim(p_objective),
    v_input, v_user_id, now()
  )
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING * INTO v_task;

  IF NOT FOUND THEN
    SELECT * INTO v_task
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key;
    IF v_task.device_id <> p_device_id OR v_task.task_type <> p_task_type
       OR v_task.objective <> trim(p_objective) OR v_task.input_json <> v_input THEN
      RAISE EXCEPTION 'The idempotency key was already used for a different device task.'
        USING ERRCODE = '23505';
    END IF;
  ELSE
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, v_task.task_id, 'queued',
      jsonb_build_object('taskType', v_task.task_type, 'approvedAt', v_task.approved_at));
  END IF;

  RETURN jsonb_build_object(
    'taskId', v_task.task_id,
    'deviceId', v_task.device_id,
    'taskType', v_task.task_type,
    'status', v_task.status,
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_device_runner_task(p_device_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices
     WHERE device_id = p_device_id AND user_id = v_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The device is not active for this account.' USING ERRCODE = '42501';
  END IF;

  WITH expired AS (
    UPDATE public.device_runner_tasks
       SET status = 'failed',
           failure_code = CASE WHEN expires_at <= now() THEN 'task_expired' ELSE 'lease_expired' END,
           finished_at = now(), updated_at = now(), stage = 'failed',
           lease_token = NULL, lease_expires_at = NULL
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND (
         (status IN ('queued', 'claimed', 'running', 'paused') AND expires_at <= now())
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now()
             AND attempt_count >= max_attempts)
       )
    RETURNING task_id, failure_code
  )
  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  SELECT v_user_id, p_device_id, task_id, 'failed',
         jsonb_build_object('failureCode', failure_code)
    FROM expired;

  WITH candidate AS (
    SELECT task_id
      FROM public.device_runner_tasks
     WHERE user_id = v_user_id AND device_id = p_device_id
       AND expires_at > now() AND attempt_count < max_attempts
       AND (
         status = 'queued'
         OR (status IN ('claimed', 'running') AND lease_expires_at <= now())
       )
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT 1
  )
  UPDATE public.device_runner_tasks AS task
     SET status = 'claimed',
         attempt_count = task.attempt_count + 1,
         lease_token = gen_random_uuid(),
         lease_expires_at = now() + interval '5 minutes',
         started_at = COALESCE(task.started_at, now()),
         updated_at = now(),
         stage = 'claimed'
    FROM candidate
   WHERE task.task_id = candidate.task_id
  RETURNING task.* INTO v_task;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, v_task.task_id, 'claimed',
    jsonb_build_object('attempt', v_task.attempt_count, 'leaseExpiresAt', v_task.lease_expires_at));

  RETURN jsonb_build_object(
    'protocolVersion', 1,
    'taskId', v_task.task_id,
    'accountId', v_user_id,
    'deviceId', p_device_id,
    'taskType', v_task.task_type,
    'objective', v_task.objective,
    'input', v_task.input_json,
    'status', v_task.status,
    'approval', jsonb_build_object(
      'status', 'approved',
      'approvedByAccountId', v_task.approved_by_user_id,
      'approvedAt', v_task.approved_at
    ),
    'lease', jsonb_build_object(
      'ownerDeviceId', p_device_id,
      'expiresAt', v_task.lease_expires_at,
      'token', v_task.lease_token
    ),
    'createdAt', v_task.created_at,
    'expiresAt', v_task.expires_at,
    'attempt', v_task.attempt_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.start_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid
)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'running', stage = 'running', updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'claimed' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'running', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid,
  p_sequence integer, p_progress integer, p_stage text, p_data_json jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_data jsonb := COALESCE(p_data_json, '{}'::jsonb);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_task
    FROM public.device_runner_tasks
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.device_runner_devices d
     WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active'
  ) THEN
    RETURN false;
  END IF;
  IF p_sequence IS NULL OR p_sequence <> v_task.checkpoint_sequence + 1
     OR p_progress IS NULL OR p_progress NOT BETWEEN 0 AND 100
     OR p_stage IS NULL OR length(trim(p_stage)) NOT BETWEEN 1 AND 120
     OR jsonb_typeof(v_data) <> 'object' OR pg_column_size(v_data) > 8000
     OR NOT public.device_runner_json_is_safe(v_data, 0) THEN
    RAISE EXCEPTION 'Device checkpoint is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.device_runner_checkpoints (
    task_id, user_id, device_id, sequence, progress, stage, data_json
  ) VALUES (
    p_task_id, v_user_id, p_device_id, p_sequence, p_progress, trim(p_stage), v_data
  );

  UPDATE public.device_runner_tasks
     SET checkpoint_sequence = p_sequence, progress = p_progress,
         stage = trim(p_stage), updated_at = now(),
         lease_expires_at = now() + interval '5 minutes'
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id;

  INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
  VALUES (v_user_id, p_device_id, p_task_id, 'checkpoint',
    jsonb_build_object('sequence', p_sequence, 'progress', p_progress, 'stage', trim(p_stage)));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_result_json jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_result jsonb := COALESCE(p_result_json, '{}'::jsonb);
  v_updated integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(v_result) <> 'object' OR pg_column_size(v_result) > 12000
     OR NOT public.device_runner_json_is_safe(v_result, 0) THEN
    RAISE EXCEPTION 'Device task result is invalid or exceeds the supported limits.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.device_runner_tasks
     SET status = 'completed', result_json = v_result, progress = 100,
         stage = 'completed', finished_at = now(), updated_at = now(),
         lease_token = NULL, lease_expires_at = NULL
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'running' AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'completed',
      jsonb_build_object('resultBytes', pg_column_size(v_result)));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_failure_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  IF p_failure_code IS NOT NULL AND p_failure_code NOT IN (
    'device_interrupted', 'task_error', 'lease_expired', 'output_invalid'
  ) THEN
    RAISE EXCEPTION 'The device failure code is not supported.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         failure_code = CASE
           WHEN p_failure_code IS NOT NULL THEN p_failure_code
           WHEN attempt_count >= max_attempts THEN 'lease_expired'
           ELSE NULL
         END,
         finished_at = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN now() ELSE NULL END,
         lease_token = NULL, lease_expires_at = NULL,
         stage = CASE WHEN p_failure_code IS NOT NULL OR attempt_count >= max_attempts THEN 'failed' ELSE 'paused' END,
         updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status IN ('claimed', 'running') AND lease_token = p_lease_token
     AND lease_expires_at > now() AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active')
  RETURNING status INTO v_status;
  IF FOUND THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, v_status,
      jsonb_build_object('failureCode', p_failure_code));
  END IF;
  RETURN v_status IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_device_runner_task(p_device_id uuid, p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'queued', stage = 'queued', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id AND device_id = p_device_id
     AND status = 'paused' AND expires_at > now()
     AND EXISTS (SELECT 1 FROM public.device_runner_devices d
       WHERE d.device_id = p_device_id AND d.user_id = v_user_id AND d.status = 'active');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'queued', jsonb_build_object('resumed', true));
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_device_runner_task(p_task_id uuid)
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
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.device_runner_tasks
     SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
         finished_at = now(), stage = 'cancelled', updated_at = now()
   WHERE task_id = p_task_id AND user_id = v_user_id
     AND status IN ('queued', 'claimed', 'running', 'paused');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    SELECT v_user_id, device_id, task_id, 'cancelled', '{}'::jsonb
      FROM public.device_runner_tasks WHERE task_id = p_task_id AND user_id = v_user_id;
  END IF;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_runner_device(uuid, text, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.revoke_device_runner_device(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.claim_device_runner_task(uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.resume_device_runner_task(uuid, uuid)
  FROM PUBLIC, anonymous;
REVOKE ALL ON FUNCTION public.cancel_device_runner_task(uuid)
  FROM PUBLIC, anonymous;

GRANT EXECUTE ON FUNCTION public.register_device_runner_device(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_device_runner_device(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_device_runner_task(uuid, uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_device_runner_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_device_runner_task(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_device_runner_task(uuid) TO authenticated;

COMMIT;
