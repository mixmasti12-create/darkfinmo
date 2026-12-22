-- Entity Core S2 durable scheduler state on the existing canonical task ledger.
-- This adds scheduler metadata, not a second task/evidence ledger. No worker,
-- queue poller, timer, hosted schedule or production activation is created.
BEGIN;

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'darkfinmo_entity_core_scheduler_service') THEN
    CREATE ROLE darkfinmo_entity_core_scheduler_service
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
  END IF;
END;
$role$;

DO $membership$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neondb_owner') THEN
    EXECUTE 'GRANT darkfinmo_entity_core_scheduler_service TO neondb_owner';
  END IF;
END;
$membership$;

GRANT USAGE ON SCHEMA public TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT ON public.auth_user_context TO darkfinmo_entity_core_scheduler_service;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO darkfinmo_entity_core_scheduler_service;

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_task_state (
  user_id uuid NOT NULL,
  task_id uuid NOT NULL,
  root_task_id uuid NOT NULL,
  parent_task_id uuid,
  scheduler_status text NOT NULL,
  envelope_task_version integer NOT NULL DEFAULT 1,
  plan_revision integer NOT NULL,
  agent_id text NOT NULL,
  supervisor_agent_id text NOT NULL DEFAULT 'commander',
  reviewer_agent_id text,
  requires_risk_review boolean NOT NULL,
  capability_ids jsonb NOT NULL,
  permission_ceiling jsonb NOT NULL,
  tool_allowlist jsonb NOT NULL,
  privacy_class text NOT NULL,
  model_profile_id text,
  not_before_at timestamptz NOT NULL,
  deadline_at timestamptz NOT NULL,
  max_attempts smallint NOT NULL,
  idempotency_key uuid NOT NULL,
  payload_digest text NOT NULL,
  checkpoint_version integer NOT NULL DEFAULT 0,
  cancellation_epoch bigint NOT NULL DEFAULT 0,
  priority smallint NOT NULL,
  budget_json jsonb NOT NULL,
  evidence_requirement_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  attempts smallint NOT NULL DEFAULT 0,
  fencing_token bigint NOT NULL DEFAULT 0,
  control_epoch bigint NOT NULL DEFAULT 0,
  lease_id uuid,
  lease_worker_id text,
  lease_issued_at timestamptz,
  lease_expires_at timestamptz,
  checkpoint_ref text,
  checkpoint_digest text,
  deliverable_digest text,
  risk_review_receipt jsonb,
  reason_code text,
  started_at timestamptz,
  queued_at timestamptz NOT NULL,
  terminal_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_task_state_pkey PRIMARY KEY (user_id, task_id),
  CONSTRAINT entity_core_scheduler_task_state_task_fk
    FOREIGN KEY (user_id, task_id)
    REFERENCES public.entity_core_tasks(user_id, task_id) ON DELETE CASCADE,
  CONSTRAINT entity_core_scheduler_task_state_root_fk
    FOREIGN KEY (user_id, root_task_id)
    REFERENCES public.entity_core_tasks(user_id, task_id)
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT entity_core_scheduler_task_state_parent_fk
    FOREIGN KEY (user_id, parent_task_id)
    REFERENCES public.entity_core_tasks(user_id, task_id)
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT entity_core_scheduler_task_state_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT entity_core_scheduler_task_state_idempotency_unique
    UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_task_state_status_check
    CHECK (scheduler_status IN ('queued','leased','running','checkpointed','paused','blocked','completed','failed','cancelled','expired')),
  CONSTRAINT entity_core_scheduler_task_state_agent_check
    CHECK (agent_id IN ('commander','data-scout','quant-strategist','risk-auditor','ux-intelligence')),
  CONSTRAINT entity_core_scheduler_task_state_supervisor_check
    CHECK (supervisor_agent_id = 'commander'),
  CONSTRAINT entity_core_scheduler_task_state_reviewer_check
    CHECK ((requires_risk_review AND reviewer_agent_id = 'risk-auditor'
        AND agent_id <> reviewer_agent_id)
      OR (NOT requires_risk_review AND reviewer_agent_id IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_risk_auditor_identity_check
    CHECK (agent_id <> 'risk-auditor'
      OR (NOT requires_risk_review AND reviewer_agent_id IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_capabilities_check
    CHECK (jsonb_typeof(capability_ids) = 'array' AND jsonb_array_length(capability_ids) BETWEEN 1 AND 20
      AND pg_column_size(capability_ids) <= 4096 AND public.entity_core_task_json_is_safe(capability_ids, 0)),
  CONSTRAINT entity_core_scheduler_task_state_permissions_check
    CHECK (jsonb_typeof(permission_ceiling) = 'array' AND jsonb_array_length(permission_ceiling) <= 30
      AND pg_column_size(permission_ceiling) <= 4096 AND public.entity_core_task_json_is_safe(permission_ceiling, 0)),
  CONSTRAINT entity_core_scheduler_task_state_tools_check
    CHECK (jsonb_typeof(tool_allowlist) = 'array' AND jsonb_array_length(tool_allowlist) <= 40
      AND pg_column_size(tool_allowlist) <= 4096 AND public.entity_core_task_json_is_safe(tool_allowlist, 0)),
  CONSTRAINT entity_core_scheduler_task_state_privacy_check
    CHECK (privacy_class IN ('public','internal','owner_private','restricted')),
  CONSTRAINT entity_core_scheduler_task_state_profile_check
    CHECK (model_profile_id IS NULL OR length(model_profile_id) BETWEEN 1 AND 120),
  CONSTRAINT entity_core_scheduler_task_state_deadline_check
    CHECK (not_before_at < deadline_at),
  CONSTRAINT entity_core_scheduler_task_state_attempts_check
    CHECK (max_attempts BETWEEN 1 AND 5 AND attempts BETWEEN 0 AND max_attempts),
  CONSTRAINT entity_core_scheduler_task_state_revision_check
    CHECK (envelope_task_version >= 1 AND plan_revision >= 1 AND checkpoint_version >= 0 AND cancellation_epoch >= 0
      AND fencing_token >= 0 AND control_epoch >= 0),
  CONSTRAINT entity_core_scheduler_task_state_priority_check CHECK (priority BETWEEN 1 AND 5),
  CONSTRAINT entity_core_scheduler_task_state_payload_digest_check
    CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_budget_check
    CHECK (jsonb_typeof(budget_json) = 'object' AND pg_column_size(budget_json) <= 2048
      AND public.entity_core_task_json_is_safe(budget_json, 0)),
  CONSTRAINT entity_core_scheduler_task_state_evidence_requirements_check
    CHECK (jsonb_typeof(evidence_requirement_ids) = 'array'
      AND jsonb_array_length(evidence_requirement_ids) <= 40
      AND public.entity_core_task_json_is_safe(evidence_requirement_ids, 0)),
  CONSTRAINT entity_core_scheduler_task_state_lease_shape_check
    CHECK (
      (scheduler_status IN ('leased','running','checkpointed')
        AND lease_id IS NOT NULL AND lease_worker_id IS NOT NULL
        AND lease_issued_at IS NOT NULL AND lease_expires_at IS NOT NULL
        AND lease_expires_at > lease_issued_at AND lease_expires_at <= deadline_at)
      OR
      (scheduler_status NOT IN ('leased','running','checkpointed')
        AND lease_id IS NULL AND lease_worker_id IS NULL
        AND lease_issued_at IS NULL AND lease_expires_at IS NULL)
    ),
  CONSTRAINT entity_core_scheduler_task_state_checkpoint_check
    CHECK ((checkpoint_version = 0 AND checkpoint_ref IS NULL AND checkpoint_digest IS NULL)
      OR (checkpoint_version > 0 AND checkpoint_ref IS NOT NULL
        AND length(checkpoint_ref) BETWEEN 1 AND 180
        AND checkpoint_digest ~ '^sha256:[a-f0-9]{64}$')),
  CONSTRAINT entity_core_scheduler_task_state_receipt_check
    CHECK (risk_review_receipt IS NULL OR (
      jsonb_typeof(risk_review_receipt) = 'object'
      AND pg_column_size(risk_review_receipt) <= 2048
      AND public.entity_core_task_json_is_safe(risk_review_receipt, 0)
      AND risk_review_receipt ? 'status'
      AND risk_review_receipt ? 'reviewerAgentId'
      AND risk_review_receipt ? 'reviewId'
      AND jsonb_typeof(risk_review_receipt->'status') = 'string'
      AND jsonb_typeof(risk_review_receipt->'reviewerAgentId') = 'string'
      AND jsonb_typeof(risk_review_receipt->'reviewId') = 'string'
      AND risk_review_receipt->>'status' = 'passed'
      AND risk_review_receipt->>'reviewerAgentId' = 'risk-auditor'
      AND length(risk_review_receipt->>'reviewId') BETWEEN 1 AND 180
      AND (
        (
          agent_id = 'risk-auditor'
          AND NOT requires_risk_review
          AND reviewer_agent_id IS NULL
          AND risk_review_receipt ? 'reviewedTaskId'
          AND jsonb_typeof(risk_review_receipt->'reviewedTaskId') = 'string'
          AND risk_review_receipt->>'reviewedTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt->>'reviewedTaskId' <> task_id::text
          AND risk_review_receipt ? 'reviewedDeliverableDigest'
          AND jsonb_typeof(risk_review_receipt->'reviewedDeliverableDigest') = 'string'
          AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND deliverable_digest IS NOT NULL
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND jsonb_typeof(risk_review_receipt->'deliverableDigest') = 'string'
          AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt->>'riskReviewTaskId' <> task_id::text
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND jsonb_typeof(risk_review_receipt->'reviewTaskDeliverableDigest') = 'string'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

          AND risk_review_receipt->>'riskReviewTaskId' <> task_id::text
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND jsonb_typeof(risk_review_receipt->'reviewTaskDeliverableDigest') = 'string'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

        )
        OR
        (
          agent_id <> 'risk-auditor'
          AND requires_risk_review
          AND reviewer_agent_id = 'risk-auditor'
          AND risk_review_receipt ? 'taskId'
          AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
          AND risk_review_receipt->>'taskId' = task_id::text
          AND risk_review_receipt ? 'deliverableDigest'
          AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
          AND risk_review_receipt ? 'riskReviewTaskId'
          AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
          AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
          AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
          AND risk_review_receipt ? 'reviewerWorkerId'
          AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
          AND length(risk_review_receipt->>'reviewerWorkerId') BETWEEN 1 AND 160
          AND risk_review_receipt ? 'reviewerCompletionEventId'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
          AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          AND risk_review_receipt ? 'reviewerCompletionEventSequence'
          AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
          AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
        )
      )
    )),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
          OR
          (agent_id <> 'risk-auditor'
            AND risk_review_receipt ? 'taskId'
            AND risk_review_receipt->>'taskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;

            AND risk_review_receipt ? 'riskReviewTaskId'
            AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
)
        ))),
  CONSTRAINT entity_core_scheduler_task_state_deliverable_check
    CHECK (deliverable_digest IS NULL OR deliverable_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_task_state_terminal_check
    CHECK ((scheduler_status IN ('completed','failed','cancelled','expired') AND terminal_at IS NOT NULL)
      OR (scheduler_status NOT IN ('completed','failed','cancelled','expired') AND terminal_at IS NULL)),
  CONSTRAINT entity_core_scheduler_task_state_reason_check
    CHECK (reason_code IS NULL OR (length(reason_code) BETWEEN 1 AND 80 AND reason_code ~ '^[a-z0-9_:-]+$'))
);

CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_queue_idx
  ON public.entity_core_scheduler_task_state
    (user_id, scheduler_status, not_before_at, priority DESC, queued_at, task_id);
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_lease_idx
  ON public.entity_core_scheduler_task_state (user_id, lease_expires_at)
  WHERE lease_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entity_core_scheduler_task_deadline_idx
  ON public.entity_core_scheduler_task_state (user_id, deadline_at)
  WHERE scheduler_status NOT IN ('completed','failed','cancelled','expired');

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_controls (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL DEFAULT 0 CHECK (control_epoch >= 0),
  paused boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_controls_stopped_check CHECK (NOT stopped OR paused)
);

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_control_events (
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  control_epoch bigint NOT NULL,
  idempotency_key uuid NOT NULL,
  event_type text NOT NULL,
  paused boolean NOT NULL,
  stopped boolean NOT NULL,
  occurred_at timestamptz NOT NULL,
  payload_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_core_scheduler_control_events_pkey PRIMARY KEY (event_id),
  CONSTRAINT entity_core_scheduler_control_events_epoch_unique UNIQUE (user_id, control_epoch),
  CONSTRAINT entity_core_scheduler_control_events_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT entity_core_scheduler_control_events_type_check CHECK (event_type IN ('scheduler_paused','scheduler_resumed','scheduler_stopped')),
  CONSTRAINT entity_core_scheduler_control_events_digest_check CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  CONSTRAINT entity_core_scheduler_control_events_stopped_check CHECK (NOT stopped OR paused)
);

ALTER TABLE public.entity_core_scheduler_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_scheduler_control_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_core_task_checkpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_task_state,
  public.entity_core_scheduler_controls, public.entity_core_scheduler_control_events
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_task_state
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_scheduler_controls
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_scheduler_control_events
  TO darkfinmo_entity_core_scheduler_service;

GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_core_tasks
  TO darkfinmo_entity_core_scheduler_service;
GRANT SELECT, INSERT ON TABLE public.entity_core_task_events, public.entity_core_task_checkpoints
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state;
CREATE POLICY entity_core_scheduler_task_state_owner_service ON public.entity_core_scheduler_task_state
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls;
CREATE POLICY entity_core_scheduler_controls_owner_service ON public.entity_core_scheduler_controls
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events;
CREATE POLICY entity_core_scheduler_control_events_owner_service ON public.entity_core_scheduler_control_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_scheduler_control_events_owner_service_insert ON public.entity_core_scheduler_control_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks;
CREATE POLICY entity_core_tasks_owner_scheduler_service ON public.entity_core_tasks
  FOR ALL TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events;
CREATE POLICY entity_core_task_events_owner_scheduler_service ON public.entity_core_task_events
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_events_owner_scheduler_service_insert ON public.entity_core_task_events
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

DROP POLICY IF EXISTS entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints;
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service ON public.entity_core_task_checkpoints
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY entity_core_task_checkpoints_owner_scheduler_service_insert ON public.entity_core_task_checkpoints
  FOR INSERT TO darkfinmo_entity_core_scheduler_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
