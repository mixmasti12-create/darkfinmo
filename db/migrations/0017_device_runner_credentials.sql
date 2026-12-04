-- Revocable per-device authentication for Android Device Runner.
-- Device bearer tokens are returned once at registration; only their SHA-256 hashes are stored.
-- Existing tokenless runner RPCs are revoked so a device ID alone cannot claim or execute work.
BEGIN;

ALTER TABLE public.device_runner_devices
  ADD COLUMN IF NOT EXISTS device_token_hash text
  CHECK (device_token_hash IS NULL OR device_token_hash ~ '^[0-9a-f]{64}$');

-- Device token hashes are never visible through authenticated table reads.
REVOKE SELECT ON TABLE public.device_runner_devices FROM authenticated;
GRANT SELECT (
  device_id, user_id, device_name, platform, app_version,
  status, last_seen_at, created_at, updated_at, revoked_at
) ON TABLE public.device_runner_devices TO authenticated;

CREATE OR REPLACE FUNCTION public.device_runner_device_token_valid(
  p_device_id uuid, p_user_id uuid, p_device_token text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT p_device_token IS NOT NULL
     AND p_device_token ~ '^[0-9a-f]{64}$'
     AND EXISTS (
       SELECT 1
         FROM public.device_runner_devices d
        WHERE d.device_id = p_device_id
          AND d.user_id = p_user_id
          AND d.status = 'active'
          AND d.device_token_hash = pg_catalog.encode(
            pg_catalog.sha256(pg_catalog.convert_to(p_device_token, 'UTF8')),
            'hex'
          )
     );
$$;

REVOKE ALL ON FUNCTION public.device_runner_device_token_valid(uuid, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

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
  VALUES (v_user_id, p_device_id,
    CASE WHEN v_device.created_at >= now() - interval '2 seconds'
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

-- Disable the original device-ID-only execution endpoints.
REVOKE ALL ON FUNCTION public.claim_device_runner_task(uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text)
  FROM PUBLIC, anonymous, authenticated;

CREATE OR REPLACE FUNCTION public.claim_device_runner_task(
  p_device_id uuid, p_device_token text
)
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

  -- Lock the paired device row to serialize claim attempts for this one device.
  PERFORM 1
    FROM public.device_runner_devices
   WHERE device_id = p_device_id
     AND user_id = v_user_id
     AND status = 'active'
   FOR UPDATE;
  IF NOT FOUND OR NOT public.device_runner_device_token_valid(p_device_id, v_user_id, p_device_token) THEN
    RAISE EXCEPTION 'The device is not paired to this account or its device token is invalid.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.device_runner_devices
     SET last_seen_at = now(), updated_at = now()
   WHERE device_id = p_device_id AND user_id = v_user_id;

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
       AND NOT EXISTS (
         SELECT 1 FROM public.device_runner_tasks active_task
          WHERE active_task.user_id = v_user_id
            AND active_task.device_id = p_device_id
            AND active_task.status IN ('claimed', 'running')
            AND active_task.lease_expires_at > now()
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
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_device_token text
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
     AND public.device_runner_device_token_valid(p_device_id, v_user_id, p_device_token);
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, 'running', '{}'::jsonb);
  END IF;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task(
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_device_token text,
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
     AND public.device_runner_device_token_valid(p_device_id, v_user_id, p_device_token)
   FOR UPDATE;
  IF NOT FOUND THEN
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
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_device_token text,
  p_result_json jsonb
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
     AND public.device_runner_device_token_valid(p_device_id, v_user_id, p_device_token);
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
  p_device_id uuid, p_task_id uuid, p_lease_token uuid, p_device_token text,
  p_failure_code text DEFAULT NULL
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
     AND public.device_runner_device_token_valid(p_device_id, v_user_id, p_device_token)
  RETURNING status INTO v_status;
  IF FOUND THEN
    INSERT INTO public.device_runner_events (user_id, device_id, task_id, event_type, details_json)
    VALUES (v_user_id, p_device_id, p_task_id, v_status,
      jsonb_build_object('failureCode', p_failure_code));
  END IF;
  RETURN v_status IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_device_runner_task(uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid, text)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, text, integer, integer, text, jsonb)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, text, jsonb)
  FROM PUBLIC, anonymous, authenticated;
REVOKE ALL ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text, text)
  FROM PUBLIC, anonymous, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_device_runner_task(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_device_runner_task(uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkpoint_device_runner_task(uuid, uuid, uuid, text, integer, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_device_runner_task(uuid, uuid, uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_device_runner_task(uuid, uuid, uuid, text, text) TO authenticated;

COMMIT;
