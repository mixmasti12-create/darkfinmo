-- Bring the foreground Android device runner under the canonical Entity Core lease.
-- Device queue leases remain device-specific; canonical claim generations fence all mirrored writes.
BEGIN;

ALTER TABLE public.device_runner_tasks
  ADD COLUMN IF NOT EXISTS entity_core_claim_generation bigint;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid='public.device_runner_tasks'::regclass
       AND conname='device_runner_tasks_entity_core_claim_generation_check'
  ) THEN
    ALTER TABLE public.device_runner_tasks
      ADD CONSTRAINT device_runner_tasks_entity_core_claim_generation_check
      CHECK (entity_core_claim_generation IS NULL OR entity_core_claim_generation >= 1);
  END IF;
END;
$constraints$;

CREATE OR REPLACE FUNCTION public.claim_device_runner_task(p_device_id uuid,p_device_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_user_id uuid := public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
  v_canonical_claim jsonb;
  v_generation bigint;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000';
  END IF;
  PERFORM 1 FROM public.device_runner_devices
   WHERE device_id=p_device_id AND user_id=v_user_id AND status='active'
   FOR UPDATE;
  IF NOT FOUND OR NOT public.device_runner_device_token_valid(p_device_id,v_user_id,p_device_token) THEN
    RAISE EXCEPTION 'The device is not paired to this account or its device token is invalid.' USING ERRCODE='42501';
  END IF;
  UPDATE public.device_runner_devices SET last_seen_at=clock_timestamp(),updated_at=clock_timestamp()
   WHERE device_id=p_device_id AND user_id=v_user_id;

  WITH expired AS (
    UPDATE public.device_runner_tasks SET status='failed',
      failure_code=CASE WHEN expires_at<=clock_timestamp() THEN 'task_expired' ELSE 'lease_expired' END,
      finished_at=clock_timestamp(),updated_at=clock_timestamp(),stage='failed',
      lease_token=NULL,lease_expires_at=NULL
     WHERE user_id=v_user_id AND device_id=p_device_id AND (
       (status IN ('queued','claimed','running','paused') AND expires_at<=clock_timestamp())
       OR (status IN ('claimed','running') AND lease_expires_at<=clock_timestamp() AND attempt_count>=max_attempts)
     )
     RETURNING task_id,failure_code
  )
  INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
  SELECT v_user_id,p_device_id,task_id,'failed',jsonb_build_object('failureCode',failure_code)
    FROM expired;

  SELECT * INTO v_task
    FROM public.device_runner_tasks t
   WHERE t.user_id=v_user_id AND t.device_id=p_device_id
     AND t.expires_at>clock_timestamp() AND t.attempt_count<t.max_attempts
     AND (t.status='queued' OR (t.status IN ('claimed','running') AND t.lease_expires_at<=clock_timestamp()))
     AND NOT EXISTS (
       SELECT 1 FROM public.device_runner_tasks a
        WHERE a.user_id=v_user_id AND a.device_id=p_device_id
          AND a.status IN ('claimed','running') AND a.lease_expires_at>clock_timestamp()
     )
   ORDER BY t.created_at
   FOR UPDATE SKIP LOCKED
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_task.entity_core_task_id IS NULL THEN
    RAISE EXCEPTION 'The Android queue task has no canonical Entity Core task.' USING ERRCODE='55000';
  END IF;

  -- The device UUID is the canonical claimant identity for this Android task.
  -- A competing browser or device owner prevents the queue claim from proceeding.
  v_canonical_claim := public.claim_entity_core_task_execution(
    v_task.entity_core_task_id,p_device_id,180,'android_device'
  );
  IF COALESCE((v_canonical_claim->>'acquired')::boolean,false) IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  v_generation := (v_canonical_claim->>'generation')::bigint;
  IF v_generation IS NULL OR v_generation < 1 THEN
    RAISE EXCEPTION 'The canonical Entity Core claim returned an invalid generation.' USING ERRCODE='55000';
  END IF;

  UPDATE public.device_runner_tasks
     SET status='claimed',attempt_count=attempt_count+1,
         lease_token=gen_random_uuid(),
         lease_expires_at=clock_timestamp()+interval '5 minutes',
         started_at=COALESCE(started_at,clock_timestamp()),
         updated_at=clock_timestamp(),stage='claimed',
         entity_core_claim_generation=v_generation
   WHERE task_id=v_task.task_id AND user_id=v_user_id AND device_id=p_device_id
   RETURNING * INTO v_task;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The Android queue task changed while its canonical lease was acquired.' USING ERRCODE='40001';
  END IF;

  INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
  VALUES(v_user_id,p_device_id,v_task.task_id,'claimed',
    jsonb_build_object('attempt',v_task.attempt_count,'leaseExpiresAt',v_task.lease_expires_at,
      'canonicalClaimGeneration',v_generation));

  RETURN jsonb_build_object(
    'protocolVersion',1,'taskId',v_task.task_id,'accountId',v_user_id,
    'deviceId',p_device_id,'taskType',v_task.task_type,'objective',v_task.objective,'input',v_task.input_json,
    'status',v_task.status,'entityConversationId',v_task.entity_conversation_id,'entityTaskId',v_task.entity_task_id,
    'entityCoreClaimGeneration',v_generation,
    'approval',jsonb_build_object('status','approved','approvedByAccountId',v_task.approved_by_user_id,'approvedAt',v_task.approved_at),
    'lease',jsonb_build_object('ownerDeviceId',p_device_id,'expiresAt',v_task.lease_expires_at,'token',v_task.lease_token),
    'createdAt',v_task.created_at,'expiresAt',v_task.expires_at,'attempt',v_task.attempt_count
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_device_runner_task(
  p_device_id uuid,p_task_id uuid,p_lease_token uuid,p_device_token text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_user_id uuid:=public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000';
  END IF;
  SELECT * INTO v_task FROM public.device_runner_tasks
   WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
     AND status='claimed' AND lease_token=p_lease_token
     AND lease_expires_at>clock_timestamp() AND expires_at>clock_timestamp()
     AND public.device_runner_device_token_valid(p_device_id,v_user_id,p_device_token)
   FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.assert_entity_core_task_execution_claim(
    v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation
  );
  UPDATE public.device_runner_tasks
     SET status='running',stage='running',updated_at=clock_timestamp(),
         lease_expires_at=clock_timestamp()+interval '5 minutes'
   WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
     AND lease_token=p_lease_token;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
  VALUES(v_user_id,p_device_id,p_task_id,'running','{}'::jsonb);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.heartbeat_device_runner_task(
  p_device_id uuid,p_task_id uuid,p_lease_token uuid,p_device_token text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_user_id uuid:=public.current_user_id();
  v_task public.device_runner_tasks%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000';
  END IF;
  SELECT * INTO v_task FROM public.device_runner_tasks
   WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
     AND status='running' AND lease_token=p_lease_token
     AND lease_expires_at>clock_timestamp() AND expires_at>clock_timestamp()
     AND public.device_runner_device_token_valid(p_device_id,v_user_id,p_device_token)
   FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT public.renew_entity_core_task_execution_claim(
    v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation,180
  ) THEN
    RETURN false;
  END IF;
  UPDATE public.device_runner_tasks
     SET lease_expires_at=clock_timestamp()+interval '5 minutes',
         updated_at=clock_timestamp()
   WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
     AND status='running' AND lease_token=p_lease_token
     AND lease_expires_at>clock_timestamp();
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task(
 p_device_id uuid,p_task_id uuid,p_lease_token uuid,p_device_token text,
 p_sequence integer,p_progress integer,p_stage text,p_data_json jsonb DEFAULT '{}'::jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
 v_user_id uuid:=public.current_user_id();
 v_task public.device_runner_tasks%ROWTYPE;
 v_data jsonb:=COALESCE(p_data_json,'{}'::jsonb);
BEGIN
 IF v_user_id IS NULL THEN RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000'; END IF;
 SELECT * INTO v_task FROM public.device_runner_tasks WHERE task_id=p_task_id AND user_id=v_user_id
   AND device_id=p_device_id AND status='running' AND lease_token=p_lease_token
   AND lease_expires_at>clock_timestamp() AND expires_at>clock_timestamp()
   AND public.device_runner_device_token_valid(p_device_id,v_user_id,p_device_token) FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM public.assert_entity_core_task_execution_claim(
   v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation
 );
 IF p_sequence IS NULL OR p_sequence<>v_task.checkpoint_sequence+1 OR p_progress IS NULL
   OR p_progress NOT BETWEEN 0 AND 100 OR p_stage IS NULL OR length(trim(p_stage)) NOT BETWEEN 1 AND 120
   OR jsonb_typeof(v_data)<>'object' OR pg_column_size(v_data)>8000
   OR NOT public.device_runner_json_is_safe(v_data,0) THEN
   RAISE EXCEPTION 'Device checkpoint is invalid or exceeds the supported limits.' USING ERRCODE='22023';
 END IF;
 IF NOT public.renew_entity_core_task_execution_claim(
   v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation,180
 ) THEN RETURN false; END IF;
 INSERT INTO public.device_runner_checkpoints(task_id,user_id,device_id,sequence,progress,stage,data_json)
 VALUES(p_task_id,v_user_id,p_device_id,p_sequence,p_progress,trim(p_stage),v_data);
 UPDATE public.device_runner_tasks SET checkpoint_sequence=p_sequence,progress=p_progress,stage=trim(p_stage),
   updated_at=clock_timestamp(),lease_expires_at=clock_timestamp()+interval '5 minutes'
 WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id;
 INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
 VALUES(v_user_id,p_device_id,p_task_id,'checkpoint',
   jsonb_build_object('sequence',p_sequence,'progress',p_progress,'stage',trim(p_stage)));
 RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_device_runner_task(
 p_device_id uuid,p_task_id uuid,p_lease_token uuid,p_device_token text,p_result_json jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
 v_user_id uuid:=public.current_user_id();
 v_task public.device_runner_tasks%ROWTYPE;
 v_result jsonb:=COALESCE(p_result_json,'{}'::jsonb);
 v_updated integer:=0;
BEGIN
 IF v_user_id IS NULL THEN RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000'; END IF;
 IF jsonb_typeof(v_result)<>'object' OR pg_column_size(v_result)>12000
   OR NOT public.device_runner_json_is_safe(v_result,0) THEN
   RAISE EXCEPTION 'Device task result is invalid or exceeds the supported limits.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_task FROM public.device_runner_tasks
  WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
    AND status='running' AND lease_token=p_lease_token
    AND lease_expires_at>clock_timestamp() AND expires_at>clock_timestamp()
    AND public.device_runner_device_token_valid(p_device_id,v_user_id,p_device_token)
  FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM public.assert_entity_core_task_execution_claim(
   v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation
 );
 UPDATE public.device_runner_tasks SET status='completed',result_json=v_result,progress=100,stage='completed',
   finished_at=clock_timestamp(),updated_at=clock_timestamp(),lease_token=NULL,lease_expires_at=NULL
 WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id;
 GET DIAGNOSTICS v_updated=ROW_COUNT;
 IF v_updated=1 THEN
   INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
   VALUES(v_user_id,p_device_id,p_task_id,'completed',jsonb_build_object('resultBytes',pg_column_size(v_result)));
   PERFORM public.release_entity_core_task_execution_claim(
     v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation
   );
 END IF;
 RETURN v_updated=1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_device_runner_task(
 p_device_id uuid,p_task_id uuid,p_lease_token uuid,p_device_token text,p_failure_code text DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
 v_user_id uuid:=public.current_user_id();
 v_task public.device_runner_tasks%ROWTYPE;
 v_status text;
BEGIN
 IF v_user_id IS NULL THEN RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000'; END IF;
 IF p_failure_code IS NOT NULL AND p_failure_code NOT IN ('device_interrupted','task_error','lease_expired','output_invalid') THEN
   RAISE EXCEPTION 'The device failure code is not supported.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO v_task FROM public.device_runner_tasks
  WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
    AND status IN ('claimed','running') AND lease_token=p_lease_token
    AND lease_expires_at>clock_timestamp() AND expires_at>clock_timestamp()
    AND public.device_runner_device_token_valid(p_device_id,v_user_id,p_device_token)
  FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM public.assert_entity_core_task_execution_claim(
   v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation
 );
 UPDATE public.device_runner_tasks SET
   status=CASE WHEN p_failure_code IS NOT NULL OR attempt_count>=max_attempts THEN 'failed' ELSE 'paused' END,
   failure_code=CASE WHEN p_failure_code IS NOT NULL THEN p_failure_code WHEN attempt_count>=max_attempts THEN 'lease_expired' ELSE NULL END,
   finished_at=CASE WHEN p_failure_code IS NOT NULL OR attempt_count>=max_attempts THEN clock_timestamp() ELSE NULL END,
   lease_token=NULL,lease_expires_at=NULL,
   stage=CASE WHEN p_failure_code IS NOT NULL OR attempt_count>=max_attempts THEN 'failed' ELSE 'paused' END,
   updated_at=clock_timestamp()
 WHERE task_id=p_task_id AND user_id=v_user_id AND device_id=p_device_id
 RETURNING status INTO v_status;
 IF FOUND THEN
   INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
   VALUES(v_user_id,p_device_id,p_task_id,v_status,jsonb_build_object('failureCode',p_failure_code));
   PERFORM public.release_entity_core_task_execution_claim(
     v_task.entity_core_task_id,p_device_id,v_task.entity_core_claim_generation
   );
 END IF;
 RETURN v_status IS NOT NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mirror_device_runner_event_to_entity_core()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_device_task public.device_runner_tasks%ROWTYPE;
  v_task public.entity_core_tasks%ROWTYPE;
  v_claim public.entity_core_task_execution_claims%ROWTYPE;
  v_status text;
  v_event_type text;
  v_sequence bigint;
  v_previous_status text;
  v_claim_expired_event boolean := false;
BEGIN
  IF NEW.task_id IS NULL OR NEW.event_type IN ('queued','claimed') THEN
    -- Task creation is already mirrored by the secure linker; claim is mirrored by the lease RPC.
    RETURN NEW;
  END IF;
  SELECT * INTO v_device_task FROM public.device_runner_tasks
   WHERE task_id = NEW.task_id AND user_id = NEW.user_id;
  IF NOT FOUND OR v_device_task.entity_core_task_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.entity_core_tasks
   WHERE task_id = v_device_task.entity_core_task_id AND user_id = NEW.user_id
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_previous_status := v_task.status;

  IF NEW.event_type = 'cancelled' THEN
    v_status := 'cancelled';
    v_event_type := 'task_cancelled';
    UPDATE public.entity_core_tasks
       SET status='cancelled',version=version+1,event_sequence=event_sequence+1,
           completed_at=COALESCE(completed_at,clock_timestamp()),updated_at=clock_timestamp()
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id
     RETURNING * INTO v_task;
    INSERT INTO public.entity_core_task_events(
      task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
      source_surface,actor_type,actor_id,summary,details_json
    ) VALUES(
      v_task.task_id,NEW.user_id,v_task.event_sequence,NEW.event_id,v_event_type,
      v_previous_status,v_task.status,'android_device','user',NEW.user_id::text,
      'The account owner cancelled the linked Android task.',
      jsonb_build_object('queueType','device_runner_tasks','queueEventId',NEW.event_id)
    ) ON CONFLICT(task_id,idempotency_key) DO NOTHING;
    UPDATE public.entity_core_task_execution_claims
       SET lease_expires_at=LEAST(lease_expires_at,clock_timestamp()),updated_at=clock_timestamp()
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id;
    RETURN NEW;
  END IF;

  IF NEW.event_type='failed'
     AND v_device_task.failure_code IN ('lease_expired','task_expired')
     AND v_device_task.entity_core_claim_generation IS NOT NULL THEN
    SELECT * INTO v_claim FROM public.entity_core_task_execution_claims
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id FOR UPDATE;
    -- Expiry cleanup may record the last generation only when no newer owner has taken over.
    IF NOT FOUND OR v_claim.claimant_id IS DISTINCT FROM v_device_task.device_id
      OR v_claim.claim_generation IS DISTINCT FROM v_device_task.entity_core_claim_generation THEN
      RETURN NEW;
    END IF;
    v_claim_expired_event := v_claim.lease_expires_at<=clock_timestamp();
  ELSE
    PERFORM public.assert_entity_core_task_execution_claim(
      v_task.task_id,v_device_task.device_id,v_device_task.entity_core_claim_generation
    );
  END IF;

  v_status := CASE v_device_task.status
    WHEN 'queued' THEN 'queued'
    WHEN 'claimed' THEN 'running'
    WHEN 'running' THEN 'running'
    WHEN 'paused' THEN 'paused'
    WHEN 'completed' THEN 'completed'
    WHEN 'failed' THEN CASE WHEN v_device_task.failure_code='task_expired' THEN 'expired' ELSE 'interrupted' END
    WHEN 'cancelled' THEN 'cancelled'
    ELSE v_task.status
  END;
  v_event_type := CASE NEW.event_type
    WHEN 'running' THEN 'task_started'
    WHEN 'checkpoint' THEN 'task_progress'
    WHEN 'paused' THEN 'task_paused'
    WHEN 'completed' THEN 'task_completed'
    WHEN 'failed' THEN CASE WHEN v_status='expired' THEN 'task_expired' ELSE 'task_interrupted' END
    ELSE 'task_progress'
  END;

  IF v_status<>v_task.status AND public.entity_core_task_transition_allowed(v_task.status,v_status) THEN
    UPDATE public.entity_core_tasks
       SET status=v_status,version=version+1,event_sequence=event_sequence+1,updated_at=clock_timestamp(),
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
    v_previous_status,v_task.status,'android_device','device',NEW.device_id::text,
    'Mirrored an authenticated Android device-runner event into the canonical task ledger.',
    jsonb_build_object('queueType','device_runner_tasks','queueEventId',NEW.event_id,'queueEventType',NEW.event_type,
      'claimGeneration',v_device_task.entity_core_claim_generation,'expiredLeaseCleanup',v_claim_expired_event)
  ) ON CONFLICT(task_id,idempotency_key) DO NOTHING;

  IF NEW.event_type IN ('paused','completed','failed') THEN
    UPDATE public.entity_core_task_execution_claims
       SET lease_expires_at=LEAST(lease_expires_at,clock_timestamp()),updated_at=clock_timestamp()
     WHERE task_id=v_task.task_id AND user_id=NEW.user_id
       AND claimant_id=v_device_task.device_id
       AND claim_generation=v_device_task.entity_core_claim_generation;
  END IF;
  RETURN NEW;
END;
$function$;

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
  PERFORM public.assert_entity_core_task_execution_claim(
    v_task.task_id,v_device_task.device_id,v_device_task.entity_core_claim_generation
  );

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
  INSERT INTO public.entity_core_task_checkpoints(
    task_id,user_id,sequence,idempotency_key,source_surface,source_sequence,
    agent_id,step_id,phase,progress,state_json
  ) VALUES(
    v_task.task_id,NEW.user_id,v_sequence,v_idempotency_key,'android_device',
    NEW.sequence,v_agent_id,NEW.stage,'progress',NEW.progress,NEW.data_json
  );
  INSERT INTO public.entity_core_task_events(
    task_id,user_id,sequence,idempotency_key,event_type,
    from_status,to_status,source_surface,actor_type,actor_id,summary,details_json
  ) VALUES(
    v_task.task_id,NEW.user_id,v_event_sequence,v_idempotency_key,'checkpoint_saved',
    v_task.status,v_task.status,'android_device','device',NEW.device_id::text,
    'Mirrored an Android execution checkpoint into the canonical task ledger.',
    jsonb_build_object('checkpointSequence',v_sequence,'sourceSequence',NEW.sequence,'stage',NEW.stage,'progress',NEW.progress,
      'claimGeneration',v_device_task.entity_core_claim_generation)
  );
  UPDATE public.entity_core_tasks
     SET checkpoint_sequence=v_sequence,event_sequence=v_event_sequence,
         version=version+1,updated_at=clock_timestamp()
   WHERE task_id=v_task.task_id AND user_id=NEW.user_id;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_device_runner_task(p_task_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
 v_user_id uuid:=public.current_user_id();
 v_updated integer:=0;
BEGIN
 IF v_user_id IS NULL THEN RAISE EXCEPTION 'An authenticated account is required.' USING ERRCODE='28000'; END IF;
 UPDATE public.device_runner_tasks SET status='cancelled',lease_token=NULL,lease_expires_at=NULL,
   finished_at=clock_timestamp(),stage='cancelled',updated_at=clock_timestamp()
 WHERE task_id=p_task_id AND user_id=v_user_id AND status IN ('queued','claimed','running','paused');
 GET DIAGNOSTICS v_updated=ROW_COUNT;
 IF v_updated=1 THEN
   INSERT INTO public.device_runner_events(user_id,device_id,task_id,event_type,details_json)
   SELECT v_user_id,device_id,task_id,'cancelled','{}'::jsonb FROM public.device_runner_tasks
    WHERE task_id=p_task_id AND user_id=v_user_id;
 END IF;
 RETURN v_updated=1;
END;
$function$;

REVOKE ALL ON FUNCTION public.heartbeat_device_runner_task(uuid,uuid,uuid,text)
  FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.heartbeat_device_runner_task(uuid,uuid,uuid,text)
  TO authenticated;

COMMIT;
