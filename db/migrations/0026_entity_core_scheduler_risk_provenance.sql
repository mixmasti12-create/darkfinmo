-- Forward-only Risk Auditor provenance constraints for the authenticated scheduler.
-- This migration does not create worker logins, credentials, workers, timers, pollers or schedules.
BEGIN;

ALTER TABLE public.entity_core_scheduler_task_state DROP CONSTRAINT IF EXISTS entity_core_scheduler_task_state_receipt_check;
ALTER TABLE public.entity_core_scheduler_task_state ADD CONSTRAINT entity_core_scheduler_task_state_receipt_check CHECK (risk_review_receipt IS NULL OR (
  jsonb_typeof(risk_review_receipt) = 'object'
  AND pg_column_size(risk_review_receipt) <= 2048
  AND public.entity_core_task_json_is_safe(risk_review_receipt, 0)
  AND risk_review_receipt ? 'status' AND risk_review_receipt ? 'reviewerAgentId' AND risk_review_receipt ? 'reviewId'
  AND jsonb_typeof(risk_review_receipt->'status') = 'string'
  AND jsonb_typeof(risk_review_receipt->'reviewerAgentId') = 'string'
  AND jsonb_typeof(risk_review_receipt->'reviewId') = 'string'
  AND risk_review_receipt->>'status' = 'passed'
  AND risk_review_receipt->>'reviewerAgentId' = 'risk-auditor'
  AND length(risk_review_receipt->>'reviewId') BETWEEN 1 AND 180
  AND (
    (agent_id = 'risk-auditor' AND NOT requires_risk_review AND reviewer_agent_id IS NULL
      AND risk_review_receipt ? 'reviewedTaskId'
      AND jsonb_typeof(risk_review_receipt->'reviewedTaskId') = 'string'
      AND risk_review_receipt->>'reviewedTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND risk_review_receipt->>'reviewedTaskId' <> task_id::text
      AND risk_review_receipt ? 'reviewedDeliverableDigest'
      AND jsonb_typeof(risk_review_receipt->'reviewedDeliverableDigest') = 'string'
      AND risk_review_receipt->>'reviewedDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$')
    OR
    (agent_id <> 'risk-auditor' AND requires_risk_review AND reviewer_agent_id = 'risk-auditor' AND deliverable_digest IS NOT NULL
      AND risk_review_receipt ? 'taskId' AND jsonb_typeof(risk_review_receipt->'taskId') = 'string'
      AND risk_review_receipt->>'taskId' = task_id::text
      AND risk_review_receipt ? 'deliverableDigest' AND jsonb_typeof(risk_review_receipt->'deliverableDigest') = 'string'
      AND risk_review_receipt->>'deliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
      AND risk_review_receipt->>'deliverableDigest' = deliverable_digest
      AND risk_review_receipt ? 'riskReviewTaskId' AND jsonb_typeof(risk_review_receipt->'riskReviewTaskId') = 'string'
      AND risk_review_receipt->>'riskReviewTaskId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND risk_review_receipt->>'riskReviewTaskId' <> task_id::text
      AND risk_review_receipt ? 'reviewTaskDeliverableDigest'
      AND jsonb_typeof(risk_review_receipt->'reviewTaskDeliverableDigest') = 'string'
      AND risk_review_receipt->>'reviewTaskDeliverableDigest' ~ '^sha256:[a-f0-9]{64}$'
      AND risk_review_receipt ? 'reviewerWorkerId'
      AND jsonb_typeof(risk_review_receipt->'reviewerWorkerId') = 'string'
      AND risk_review_receipt->>'reviewerWorkerId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND risk_review_receipt ? 'reviewerCompletionEventId'
      AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventId') = 'string'
      AND risk_review_receipt->>'reviewerCompletionEventId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND risk_review_receipt ? 'reviewerCompletionEventSequence'
      AND jsonb_typeof(risk_review_receipt->'reviewerCompletionEventSequence') = 'number'
      AND (risk_review_receipt->>'reviewerCompletionEventSequence') ~ '^[1-9][0-9]*$'
      AND (risk_review_receipt->>'reviewerCompletionEventSequence')::numeric <= 9007199254740991)
  )
));

ALTER TABLE public.entity_core_scheduler_task_state DROP CONSTRAINT IF EXISTS entity_core_scheduler_task_state_risk_auditor_identity_check;
ALTER TABLE public.entity_core_scheduler_task_state ADD CONSTRAINT entity_core_scheduler_task_state_risk_auditor_identity_check
  CHECK (agent_id <> 'risk-auditor' OR (NOT requires_risk_review AND reviewer_agent_id IS NULL));

ALTER TABLE public.entity_core_scheduler_task_state DROP CONSTRAINT IF EXISTS entity_core_scheduler_task_state_completed_review_check;
ALTER TABLE public.entity_core_scheduler_task_state ADD CONSTRAINT entity_core_scheduler_task_state_completed_review_check
  CHECK (scheduler_status <> 'completed' OR (NOT requires_risk_review AND agent_id <> 'risk-auditor') OR risk_review_receipt IS NOT NULL);

COMMIT;
