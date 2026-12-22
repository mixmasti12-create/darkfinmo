/**
 * PostgreSQL/Neon durable adapter for the Entity Core S2 scheduler contract.
 *
 * It reuses entity_core_tasks, entity_core_task_events and
 * entity_core_task_checkpoints. Only bounded scheduler metadata is stored in
 * the scheduler sidecar; payloads, prompts, private memory and deliverables
 * remain in their existing owner-scoped stores.
 *
 * No worker, poller, timer or background schedule is started here.
 */
import { randomUUID } from "node:crypto";
import {
  createEntityCoreSchedulerRiskReviewPayload,
  hashEntityCoreSchedulerRiskReviewPayload,
} from "./entity-core-scheduler-risk-review-payload.mjs";
import {
  normalizeEntityCoreScheduledWorkEnvelope,
  validateEntityCoreScheduleTransition,
} from "./entity-core-scheduler-simulator.mjs";
import { ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA } from "./entity-core-scheduler-durable-adapter-contract.mjs";
import { ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA } from "./entity-core-scheduler-worker-identity.mjs";

const SERVICE_ROLE = "darkfinmo_entity_core_scheduler_service";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const AGENT_IDS = new Set(["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
const AGENT_IDS = new Set(["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
const ACTIVE = new Set(["leased", "running", "checkpointed"]);
const TERMINAL = new Set(["completed", "failed", "cancelled", "expired"]);
const CANONICAL_STATUS = Object.freeze({
  queued: "queued",
  leased: "queued",
  running: "running",
  checkpointed: "running",
  paused: "paused",
  blocked: "blocked",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
  expired: "expired",
});
const CANONICAL_EVENT = Object.freeze({
  task_enqueued: "task_queued",
  task_queued: "task_queued",
  task_claimed: "queue_linked",
  task_started: "task_started",
  task_progress: "task_progress",
  task_checkpointed: "checkpoint_saved",
  task_requeued: "retry_scheduled",
  task_paused: "task_paused",
  task_resumed: "task_resumed",
  task_blocked: "task_blocked",
  task_completed: "task_completed",
  task_failed: "task_failed",
  task_cancelled: "task_cancelled",
  task_expired: "task_expired",
});
const ALLOWED_PATCH_KEYS = new Set([
  "startedAt", "lease", "blockedReasonCode", "failureCode", "reasonCode",
]);

function fail(code, message) {
  const error = new Error(message);
  error.name = "EntityCoreSchedulerPostgresAdapterError";
  error.code = code;
  return error;
}
function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype) {
    throw fail("invalid_input", field + " must be a plain object.");
  }
  return value;
}
function uuid(value, field) {
  if (typeof value !== "string" || !UUID.test(value)) throw fail("invalid_input", field + " must be a UUID.");
  return value.toLowerCase();
}
function text(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum
    || /[\u0000-\u001f\u007f]/.test(value)) {
    throw fail("invalid_input", field + " must be bounded plain text.");
  }
  return value.trim();
}
function iso(value, field) {
  if (typeof value !== "string" && !(value instanceof Date)) {
    throw fail("invalid_input", field + " must be a timestamp.");
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw fail("invalid_input", field + " must be a valid timestamp.");
  return date.toISOString();
}
function millis(value) {
  return new Date(value).getTime();
}
function json(value) {
  return JSON.stringify(value);
}
function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  return typeof value === "string" ? JSON.parse(value) : value;
}
function freeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
}
function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function validDigest(value, field) {
  if (typeof value !== "string" || !DIGEST.test(value)) throw fail("invalid_input", field + " must be a SHA-256 digest.");
  return value;
}
function safeReason(value, fallback) {
  if (typeof value !== "string" || !/^[a-z0-9_:-]{1,80}$/.test(value)) return fallback;
  return value;
}
function canonicalStatus(status) {
  const result = CANONICAL_STATUS[status];
  if (!result) throw fail("invalid_state", "The scheduler state has no canonical Entity Core task status.");
  return result;
}
function eventType(eventType) {
  const result = CANONICAL_EVENT[eventType];
  if (!result) throw fail("invalid_event", "The scheduler event type is not supported by the canonical task ledger.");
  return result;
}
function checkEvent(event, ownerId, taskId, sequence, taskVersion, digest) {
  plainObject(event, "task event");
  if (uuid(event.ownerId, "event.ownerId") !== ownerId
    || uuid(event.taskId, "event.taskId") !== taskId
    || !uuid(event.eventId, "event.eventId")
    || !Number.isSafeInteger(event.sequence) || event.sequence !== sequence
    || !Number.isSafeInteger(event.taskVersion) || event.taskVersion !== taskVersion
    || typeof event.eventType !== "string"
    || iso(event.occurredAt, "event.occurredAt") !== event.occurredAt
    || validDigest(event.payloadDigest, "event.payloadDigest") !== digest) {
    throw fail("invalid_event", "The scheduler event identity, sequence, task version or digest does not match the canonical task.");
  }
  eventType(event.eventType);
  if ((event.workerKeyId === undefined) !== (event.workerCredentialId === undefined)) {
    throw fail("invalid_event_identity", "Worker event identity metadata must include both key ID and one-use credential ID.");
  }
  if (event.workerKeyId !== undefined) {
    text(event.workerKeyId, "event.workerKeyId", 120);
    uuid(event.workerCredentialId, "event.workerCredentialId");
  }
}
function scopeOwner(scope, ownerId) {
  plainObject(scope, "task scope");
  if (uuid(scope.ownerId, "scope.ownerId") !== ownerId) {
    throw fail("owner_scope_mismatch", "The requested owner does not match the authenticated scheduler transaction.");
  }
  return uuid(scope.taskId, "scope.taskId");
}
function timestampFromRow(value) {
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}
function normalizeRecord(row) {
  if (!row) return null;
  const taskId = String(row.task_id).toLowerCase();
  const ownerId = String(row.user_id).toLowerCase();
  const lease = row.lease_id ? Object.freeze({
    taskId,
    workerId: row.lease_worker_id,
    leaseId: String(row.lease_id).toLowerCase(),
    fencingToken: Number(row.fencing_token),
    cancellationEpoch: Number(row.cancellation_epoch),
    issuedAtMs: millis(row.lease_issued_at),
    expiresAtMs: millis(row.lease_expires_at),
    controlEpoch: Number(row.control_epoch),
  }) : null;
  const envelope = {
    schema: "entity-core.scheduler-work-envelope.v1",
    schemaVersion: 1,
    taskId,
    ownerId,
    rootTaskId: String(row.root_task_id).toLowerCase(),
    parentTaskId: row.parent_task_id ? String(row.parent_task_id).toLowerCase() : null,
    conversationId: row.conversation_id ?? null,
    traceId: row.trace_id,
    taskVersion: Number(row.envelope_task_version),
    planRevision: Number(row.plan_revision),
    agentId: row.agent_id,
    supervisorAgentId: row.supervisor_agent_id,
    reviewerAgentId: row.reviewer_agent_id,
    requiresRiskReview: row.requires_risk_review,
    capabilityIds: parseJson(row.capability_ids, []),
    permissionCeiling: parseJson(row.permission_ceiling, []),
    toolAllowlist: parseJson(row.tool_allowlist, []),
    executionSurface: row.execution_surface,
    privacyClass: row.privacy_class,
    modelProfileId: row.model_profile_id,
    createdAt: timestampFromRow(row.task_created_at),
    notBeforeAt: timestampFromRow(row.not_before_at),
    deadlineAt: timestampFromRow(row.deadline_at),
    maxAttempts: Number(row.max_attempts),
    idempotencyKey: String(row.idempotency_key).toLowerCase(),
    payloadDigest: row.payload_digest,
    checkpointVersion: Number(row.checkpoint_version),
    cancellationEpoch: Number(row.cancellation_epoch),
    priority: Number(row.priority),
    budget: parseJson(row.budget_json, {}),
    evidenceRequirementIds: parseJson(row.evidence_requirement_ids, []),
  };
  const normalizedEnvelope = normalizeEntityCoreScheduledWorkEnvelope(envelope);
  if (!Number.isSafeInteger(Number(row.canonical_version)) || Number(row.canonical_version) < 1
    || !Number.isSafeInteger(Number(row.canonical_event_sequence)) || Number(row.canonical_event_sequence) < 1
    || !Number.isSafeInteger(Number(row.canonical_checkpoint_sequence)) || Number(row.canonical_checkpoint_sequence) < 0) {
    throw fail("corrupt_record", "The canonical Entity Core task version or sequence is invalid.");
  }
  const record = {
    ...normalizedEnvelope,
    status: row.scheduler_status,
    attempts: Number(row.attempts),
    fencingToken: Number(row.fencing_token),
    controlEpoch: Number(row.control_epoch),
    lease,
    checkpointRef: row.checkpoint_ref,
    checkpointDigest: row.checkpoint_digest,
    queuedAt: timestampFromRow(row.queued_at),
    updatedAt: timestampFromRow(row.scheduler_updated_at),
    terminalAt: row.terminal_at ? timestampFromRow(row.terminal_at) : null,
    schedulerVersion: Number(row.canonical_version),
    eventSequence: Number(row.canonical_event_sequence),
    evidenceRefs: parseJson(row.evidence_refs, []),
    riskReviewReceipt: parseJson(row.risk_review_receipt, null),
    ...(row.deliverable_digest ? { deliverableDigest: row.deliverable_digest } : {}),
    ...(row.reason_code ? { cancelReason: row.reason_code } : {}),
  };
  return freeze(record);
}

const TASK_SELECT = `
  SELECT s.*,
         t.source_surface AS execution_surface,
         t.trace_id,
         t.conversation_id,
         t.created_at AS task_created_at,
         t.updated_at AS canonical_updated_at,
         t.completed_at AS canonical_completed_at,
         t.status AS canonical_status,
         t.version AS canonical_version,
         t.event_sequence AS canonical_event_sequence,
         t.checkpoint_sequence AS canonical_checkpoint_sequence,
         s.updated_at AS scheduler_updated_at,
         t.evidence_refs
    FROM public.entity_core_scheduler_task_state s
    JOIN public.entity_core_tasks t
      ON t.user_id = s.user_id AND t.task_id = s.task_id
   WHERE s.user_id = $1 AND s.task_id = $2
`;

async function selectTask(client, ownerId, taskId, lock = false) {
  return client.query(TASK_SELECT + (lock ? " FOR UPDATE OF s, t" : ""), [ownerId, taskId]);
}

function normalizeRiskReviewAttestation(value, reviewerTaskId) {
  const attestation = plainObject(value, "Risk Auditor task attestation");
  const reviewedTaskId = uuid(attestation.reviewedTaskId, "riskReviewAttestation.reviewedTaskId");
  const reviewedDeliverableDigest = validDigest(
    attestation.reviewedDeliverableDigest,
    "riskReviewAttestation.reviewedDeliverableDigest",
  );
  if (attestation.status !== "passed" || attestation.reviewerAgentId !== "risk-auditor"
    || reviewedTaskId === reviewerTaskId) {
    throw fail("risk_review_failed", "A Risk Auditor task must record a passing review of a different canonical task.");
  }
  return Object.freeze({
    status: "passed",
    reviewerAgentId: "risk-auditor",
    reviewedTaskId,
    reviewedDeliverableDigest,
    reviewId: text(attestation.reviewId, "riskReviewAttestation.reviewId", 180),
  });
}

async function resolvePersistedRiskReview(client, ownerId, targetRow, reviewTaskIdInput, deliverableDigest, evidenceRefs) {
  const targetTaskId = String(targetRow.task_id).toLowerCase();
  const reviewTaskId = uuid(reviewTaskIdInput, "riskReviewTaskId");
  if (reviewTaskId === targetTaskId) {
    throw fail("risk_review_failed", "Risk review must be performed by a separate canonical task.");
  }

  const selected = await selectTask(client, ownerId, reviewTaskId, true);
  const reviewRow = selected.rows[0];
  if (!reviewRow || reviewRow.scheduler_status !== "completed"
    || reviewRow.canonical_status !== "completed" || !reviewRow.canonical_completed_at
    || !reviewRow.terminal_at || reviewRow.agent_id !== "risk-auditor"
    || reviewRow.requires_risk_review !== false || reviewRow.reviewer_agent_id !== null
    || !reviewRow.deliverable_digest) {
    throw fail("risk_review_failed", "Required review task is not a completed independent Risk Auditor execution.");
  }

  const targetParentId = targetRow.parent_task_id ? String(targetRow.parent_task_id).toLowerCase() : null;
  const reviewParentId = reviewRow.parent_task_id ? String(reviewRow.parent_task_id).toLowerCase() : null;
  const expectedRootId = targetParentId
    ? String(targetRow.root_task_id).toLowerCase()
    : targetTaskId;
  const expectedParentId = targetParentId ?? targetTaskId;
  const targetCapabilities = parseJson(targetRow.capability_ids, []);
  const reviewCapabilities = parseJson(reviewRow.capability_ids, []);
  if (String(reviewRow.root_task_id).toLowerCase() !== expectedRootId
    || reviewParentId !== expectedParentId
    || reviewRow.conversation_id !== targetRow.conversation_id
    || reviewRow.execution_surface !== targetRow.execution_surface
    || reviewRow.privacy_class !== targetRow.privacy_class
    || reviewRow.trace_id === targetRow.trace_id
    || !Array.isArray(targetCapabilities) || targetCapabilities.length < 1
    || !Array.isArray(reviewCapabilities) || !reviewCapabilities.includes(targetCapabilities[0])) {
    throw fail("risk_review_failed", "Risk review task must be a separate child or sibling in the same canonical owner task scope.");
  }

  const attestation = normalizeRiskReviewAttestation(
    parseJson(reviewRow.risk_review_receipt, null),
    reviewTaskId,
  );
  if (attestation.reviewedTaskId !== targetTaskId
    || attestation.reviewedDeliverableDigest !== deliverableDigest) {
    throw fail("risk_review_failed", "Persisted Risk Auditor review does not bind the exact target task and deliverable digest.");
  }
  const expectedReviewPayload = createEntityCoreSchedulerRiskReviewPayload({
    reviewedTaskId: targetTaskId,
    reviewedDeliverableDigest: deliverableDigest,
    evidenceRefs,
  });
  const expectedReviewPayloadDigest = hashEntityCoreSchedulerRiskReviewPayload(expectedReviewPayload);
  if (reviewRow.payload_digest !== expectedReviewPayloadDigest) {
    throw fail("risk_review_failed", "Risk review task payload does not bind the exact source evidence references.");
  }

  const eventResult = await client.query(
    `SELECT event_id, sequence, event_type, actor_type, actor_id, to_status, details_json
       FROM public.entity_core_task_events
      WHERE user_id=$1 AND task_id=$2
        AND event_type IN ('task_claimed','task_started','task_completed')
      ORDER BY sequence ASC`,
    [ownerId, reviewTaskId],
  );
  const completionEvents = eventResult.rows.filter((event) => event.event_type === "task_completed");
  if (completionEvents.length !== 1) {
    throw fail("risk_review_failed", "Risk Auditor task must have exactly one persisted completion event.");
  }
  const completion = completionEvents[0];
  const startEvents = eventResult.rows.filter((event) => event.event_type === "task_started"
    && Number(event.sequence) < Number(completion.sequence));
  const started = startEvents.at(-1);
  const claimEvents = eventResult.rows.filter((event) => event.event_type === "task_claimed"
    && Number(event.sequence) < Number(started?.sequence));
  const claimed = claimEvents.at(-1);
  const reviewerWorkerId = typeof completion.actor_id === "string" ? completion.actor_id.trim() : "";
  const startedWorkerId = typeof started?.actor_id === "string" ? started.actor_id.trim() : "";
  const claimedWorkerId = typeof claimed?.actor_id === "string" ? claimed.actor_id.trim() : "";
  const targetWorkerId = typeof targetRow.lease_worker_id === "string" ? targetRow.lease_worker_id.trim() : "";
  const startedDetails = parseJson(started?.details_json, {});
  const completionDetails = parseJson(completion.details_json, {});
  const claimDetails = parseJson(claimed?.details_json, {});
  const persistedEventAttestation = completionDetails?.riskReviewAttestation;
  const reviewerFencingToken = Number(reviewRow.fencing_token);
  const startedFencingToken = Number(startedDetails?.fencingToken);
  const completedFencingToken = Number(completionDetails?.fencingToken);
  const reviewerKeyId = typeof completionDetails?.workerKeyId === "string" ? completionDetails.workerKeyId : "";
  const reviewerCredentialId = typeof completionDetails?.workerCredentialId === "string" ? completionDetails.workerCredentialId : "";
  const startedKeyId = typeof startedDetails?.workerKeyId === "string" ? startedDetails.workerKeyId : "";
  const startedCredentialId = typeof startedDetails?.workerCredentialId === "string" ? startedDetails.workerCredentialId : "";
  const claimedKeyId = typeof claimDetails?.workerKeyId === "string" ? claimDetails.workerKeyId : "";
  const claimedCredentialId = typeof claimDetails?.workerCredentialId === "string" ? claimDetails.workerCredentialId : "";
  const reviewerDeliverableDigest = validDigest(reviewRow.deliverable_digest, "Risk review task deliverable digest");
  const targetClaimResult = await client.query(
    `SELECT actor_id, details_json
       FROM public.entity_core_task_events
      WHERE user_id=$1 AND task_id=$2 AND event_type='task_claimed'
        AND details_json->>'leaseId'=$3
      ORDER BY sequence DESC LIMIT 1`,
    [ownerId, targetTaskId, String(targetRow.lease_id ?? "")],
  );
  const targetClaim = targetClaimResult.rows[0];
  const targetClaimDetails = parseJson(targetClaim?.details_json, {});
  const targetKeyId = typeof targetClaimDetails?.workerKeyId === "string" ? targetClaimDetails.workerKeyId : "";
  const targetCredentialId = typeof targetClaimDetails?.workerCredentialId === "string" ? targetClaimDetails.workerCredentialId : "";
  if (!started || !claimed
    || claimed.to_status !== "queued" || claimed.actor_type !== "worker"
    || !claimedWorkerId || claimedWorkerId !== reviewerWorkerId
    || started.to_status !== "running" || started.actor_type !== "worker"
    || startedDetails?.schedulerState !== "running"
    || completion.to_status !== "completed" || completion.actor_type !== "worker"
    || completionDetails?.schedulerState !== "completed"
    || !Number.isSafeInteger(reviewerFencingToken) || reviewerFencingToken < 1
    || startedFencingToken !== reviewerFencingToken
    || completedFencingToken !== reviewerFencingToken
    || !reviewerWorkerId || reviewerWorkerId !== startedWorkerId
    || !targetWorkerId || reviewerWorkerId === targetWorkerId
    || !claimedKeyId || claimedKeyId !== reviewerKeyId || startedKeyId !== reviewerKeyId
    || !targetKeyId || targetKeyId === reviewerKeyId
    || !claimedCredentialId || claimedCredentialId !== reviewerCredentialId
    || startedCredentialId !== reviewerCredentialId
    || !targetCredentialId || targetCredentialId === reviewerCredentialId
    || completionDetails?.deliverableDigest !== reviewerDeliverableDigest
    || !persistedEventAttestation
    || persistedEventAttestation.status !== attestation.status
    || persistedEventAttestation.reviewerAgentId !== attestation.reviewerAgentId
    || persistedEventAttestation.reviewedTaskId !== attestation.reviewedTaskId
    || persistedEventAttestation.reviewedDeliverableDigest !== attestation.reviewedDeliverableDigest
    || persistedEventAttestation.reviewId !== attestation.reviewId) {
    throw fail("risk_review_failed", "Risk Auditor attestation must be backed by a distinct authenticated worker credential, persisted claim, start and completion.");
  }

  return Object.freeze({
    status: "passed",
    reviewerAgentId: "risk-auditor",
    taskId: targetTaskId,
    deliverableDigest,
    reviewId: attestation.reviewId,
    riskReviewTaskId: reviewTaskId,
    reviewTaskDeliverableDigest: reviewerDeliverableDigest,
    reviewerWorkerId,
    reviewerCompletionEventId: uuid(completion.event_id, "risk review completion event ID"),
    reviewerCompletionEventSequence: Number(completion.sequence),
  });
}
async function readRecord(client, ownerId, taskId) {
  const result = await selectTask(client, ownerId, taskId);
  return normalizeRecord(result.rows[0]);
}
async function readControl(client, ownerId, lock = false) {
  const result = await client.query(
    "SELECT control_epoch, paused, stopped FROM public.entity_core_scheduler_controls WHERE user_id = $1"
      + (lock ? " FOR UPDATE" : ""),
    [ownerId],
  );
  const row = result.rows[0];
  return Object.freeze({
    controlEpoch: row ? Number(row.control_epoch) : 0,
    paused: row ? row.paused : false,
    stopped: row ? row.stopped : false,
  });
}
async function ensureControl(client, ownerId) {
  await client.query(
    "INSERT INTO public.entity_core_scheduler_controls (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
    [ownerId],
  );
  return readControl(client, ownerId, true);
}
function eventDetails(event, state, version, sidecar, extra = {}) {
  return {
    schedulerEventType: event.eventType,
    schedulerPayloadDigest: event.payloadDigest,
    schedulerState: state,
    schedulerVersion: version,
    fencingToken: Number(sidecar.fencing_token),
    cancellationEpoch: Number(sidecar.cancellation_epoch),
    controlEpoch: Number(sidecar.control_epoch),
    ...extra,
  };
}
async function appendCanonicalEvent(client, ownerId, baseInput, sidecar, event, nextState, extra = {}, actor = null) {
  const base = baseInput.canonical_version === undefined ? baseInput : {
    task_id: baseInput.task_id,
    event_sequence: baseInput.canonical_event_sequence,
    version: baseInput.canonical_version,
    status: baseInput.canonical_status,
    source_surface: baseInput.execution_surface,
  };
  const nextSequence = Number(base.event_sequence) + 1;
  const nextVersion = Number(base.version) + 1;
  const digest = event.payloadDigest;
  checkEvent(event, ownerId, String(base.task_id).toLowerCase(), nextSequence, nextVersion, digest);
  const nextCanonicalStatus = extra.canonicalTaskStatus ?? canonicalStatus(nextState);
  const eventExtra = { ...extra };
  delete eventExtra.canonicalTaskStatus;
  const canonicalEventType = eventType(event.eventType);
  const fromStatus = base.status;
  const actorType = actor?.actorType ?? (sidecar.lease_worker_id ? "worker" : "system");
  const actorId = actor?.actorId ?? (sidecar.lease_worker_id || "entity-core-scheduler");
  if (!["user", "worker", "system"].includes(actorType) || typeof actorId !== "string" || !actorId.trim() || actorId.length > 160) {
    throw fail("invalid_event_actor", "The canonical scheduler event actor is invalid.");
  }
  const workerIdentityDetails = event.workerKeyId ? {
    workerKeyId: text(event.workerKeyId, "event.workerKeyId", 120),
    workerCredentialId: uuid(event.workerCredentialId, "event.workerCredentialId"),
  } : {};
  const details = eventDetails(event, nextState, nextVersion, sidecar, { ...workerIdentityDetails, ...eventExtra });
  await client.query(
    `INSERT INTO public.entity_core_task_events
      (event_id,task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
       source_surface,actor_type,actor_id,summary,details_json,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)`,
    [
      event.eventId, base.task_id, ownerId, nextSequence, event.eventId, canonicalEventType,
      fromStatus, nextCanonicalStatus, base.source_surface, actorType, actorId,
      "Entity Core scheduler event: " + event.eventType,
      json(details), event.occurredAt,
    ],
  );
  const updated = await client.query(
    `UPDATE public.entity_core_tasks
        SET status = $3,
            version = $4,
            event_sequence = $5,
            updated_at = $6::timestamptz,
            completed_at = CASE WHEN $7 THEN $6::timestamptz ELSE NULL END,
            summary = CASE WHEN $7 THEN 'Scheduler task reached a terminal state.' ELSE summary END
      WHERE user_id = $1 AND task_id = $2
      RETURNING version,event_sequence,status`,
    [ownerId, base.task_id, nextCanonicalStatus, nextVersion, nextSequence,
      event.occurredAt, TERMINAL.has(nextState)],
  );
  if (updated.rowCount !== 1) throw fail("task_write_failed", "The canonical Entity Core task row was not updated.");
  return { version: nextVersion, sequence: nextSequence, canonicalStatus: nextCanonicalStatus };
}
async function currentTaskAndSidecar(client, ownerId, taskId) {
  const result = await selectTask(client, ownerId, taskId, true);
  return result.rows[0] ?? null;
}
function fenceMatches(row, fence, control, now) {
  return Boolean(row)
    && uuid(fence.ownerId, "fence.ownerId") === String(row.user_id).toLowerCase()
    && uuid(fence.taskId, "fence.taskId") === String(row.task_id).toLowerCase()
    && row.scheduler_status === fence.expectedState
    && Number(row.canonical_version) === fence.expectedTaskVersion
    && Number(row.fencing_token) === fence.fencingToken
    && Number(row.cancellation_epoch) === fence.cancellationEpoch
    && Number(row.control_epoch) === fence.controlEpoch
    && control.controlEpoch === fence.controlEpoch
    && String(row.lease_id ?? "").toLowerCase() === String(fence.leaseId).toLowerCase()
    && timestampFromRow(row.deadline_at) === fence.deadlineAt
    && millis(row.lease_expires_at) > now
    && millis(row.deadline_at) > now;
}
async function clearLease(client, ownerId, taskId) {
  await client.query(
    `UPDATE public.entity_core_scheduler_task_state
        SET lease_id=NULL, lease_worker_id=NULL, lease_issued_at=NULL, lease_expires_at=NULL
      WHERE user_id=$1 AND task_id=$2`,
    [ownerId, taskId],
  );
}
function assertPatch(patch) {
  plainObject(patch, "task patch");
  for (const key of Object.keys(patch)) {
    if (!ALLOWED_PATCH_KEYS.has(key)) throw fail("unsupported_patch", "Scheduler task patch contains an unsupported field: " + key + ".");
  }
  if (patch.lease !== undefined && patch.lease !== null) plainObject(patch.lease, "patch.lease");
  return patch;
}
async function readOwner(client) {
  const result = await client.query("SELECT public.current_user_id()::text AS owner_id");
  return result.rows[0]?.owner_id?.toLowerCase() ?? null;
}

export function createEntityCoreSchedulerPostgresAdapter(options = {}) {
  plainObject(options, "PostgreSQL scheduler adapter options");
  const pool = options.pool;
  const getOwnerId = options.getOwnerId;
  const workerIdentityVerifier = options.workerIdentityVerifier;
  const nowProvider = typeof options.now === "function" ? options.now : () => new Date();
  if (!pool || typeof pool.connect !== "function" || typeof getOwnerId !== "function") {
    throw new Error("The PostgreSQL scheduler adapter requires a pool and a trusted getOwnerId callback.");
  }
  if (workerIdentityVerifier?.schema !== ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA
    || typeof workerIdentityVerifier.verify !== "function") {
    throw new Error("The PostgreSQL scheduler adapter requires the server-owned signed worker identity verifier.");
  }

  async function transaction(callback, txOptions) {
    if (typeof callback !== "function") throw fail("invalid_transaction", "A transaction callback is required.");
    if (txOptions?.isolationLevel !== "serializable"
      || (txOptions?.readOnly !== false && txOptions?.readOnly !== true)) {
      throw fail("insufficient_isolation", "Entity Core scheduler transactions require SERIALIZABLE isolation and an explicit readOnly boundary.");
    }
    const readOnly = txOptions.readOnly;
    const ownerId = uuid(await getOwnerId(), "authenticated owner ID");
    const client = await pool.connect();
    let began = false;
    try {
      await client.query(readOnly
        ? "BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY"
        : "BEGIN ISOLATION LEVEL SERIALIZABLE");
      began = true;
      await client.query("SET LOCAL ROLE " + SERVICE_ROLE);
      await client.query(
        "SELECT set_config('request.jwt.claims',$1,true)",
        [json({ sub: ownerId, role: "authenticated" })],
      );
      const effectiveOwner = await readOwner(client);
      if (effectiveOwner !== ownerId) throw fail("owner_context_mismatch", "The scheduler transaction could not confirm its authenticated owner context.");
      const tx = createTransactionContext(client, ownerId, nowProvider, readOnly, workerIdentityVerifier);
      const result = await callback(tx);
      await client.query("COMMIT");
      began = false;
      return result;
    } catch (error) {
      if (began) {
        try { await client.query("ROLLBACK"); } catch { /* Preserve original database error. */ }
      }
      if (error?.code === "40001" || error?.code === "40P01") {
        const conflict = fail("serialization_conflict", "The scheduler transaction conflicted with concurrent work; retry the whole operation only after safe reconciliation.");
        conflict.databaseCode = error.code;
        throw conflict;
      }
      throw error;
    } finally {
      client.release();
    }
  }

  function createTransactionContext(client, ownerId, now, readOnly, workerIdentityVerifier) {
    async function loadFence(fence) {
      plainObject(fence, "task fencing request");
      if (uuid(fence.ownerId, "fence.ownerId") !== ownerId) throw fail("owner_scope_mismatch", "The task fence escaped the authenticated owner scope.");
      const taskId = uuid(fence.taskId, "fence.taskId");
      const row = await currentTaskAndSidecar(client, ownerId, taskId);
      if (!row) return null;
      const control = await ensureControl(client, ownerId);
      const current = new Date(now()).getTime();
      if (!Number.isFinite(current) || current < 0) throw fail("invalid_clock", "The scheduler database adapter received an invalid clock value.");
      return fenceMatches(row, fence, control, current) ? row : null;
    }

    async function createEventForWorker(row, eventTypeValue, state, payloadDigest, occurredAt, extra = {}) {
      const event = {
        eventId: randomUUID(),
        ownerId,
        taskId: String(row.task_id).toLowerCase(),
        sequence: Number(row.canonical_event_sequence) + 1,
        taskVersion: Number(row.canonical_version) + 1,
        eventType: eventTypeValue,
        occurredAt: iso(occurredAt, "event occurredAt"),
        payloadDigest,
      };
      const base = {
        task_id: row.task_id, user_id: ownerId, event_sequence: row.canonical_event_sequence,
        version: row.canonical_version, status: row.canonical_status, source_surface: row.execution_surface,
      };
      const sidecar = {
        ...row,
        fencing_token: row.fencing_token,
        cancellation_epoch: row.cancellation_epoch,
        control_epoch: row.control_epoch,
      };
      await appendCanonicalEvent(client, ownerId, base, sidecar, event, state, extra);
      return event;
    }

    return Object.freeze({
      isolationLevel: "serializable",
      readOnly,

      async readTask(scope) {
        const taskId = scopeOwner(scope, ownerId);
        return readRecord(client, ownerId, taskId);
      },

      async readTaskEvents(scope) {
        const taskId = scopeOwner(scope, ownerId);
        const result = await client.query(
          `SELECT event_id,task_id,user_id,sequence,event_type,details_json,created_at
             FROM public.entity_core_task_events
            WHERE user_id=$1 AND task_id=$2
            ORDER BY sequence ASC LIMIT 2000`,
          [ownerId, taskId],
        );
        return Object.freeze(result.rows.map((row) => {
          const details = parseJson(row.details_json, {});
          if (!details.schedulerPayloadDigest || !details.schedulerEventType || !Number.isSafeInteger(Number(details.schedulerVersion))) {
            return null;
          }
          return Object.freeze({
            eventId: String(row.event_id).toLowerCase(),
            ownerId: String(row.user_id).toLowerCase(),
            taskId: String(row.task_id).toLowerCase(),
            sequence: Number(row.sequence),
            taskVersion: Number(details.schedulerVersion),
            eventType: details.schedulerEventType,
            occurredAt: timestampFromRow(row.created_at),
            payloadDigest: details.schedulerPayloadDigest,
          });
        }).filter(Boolean));
      },

      async insertTaskAndReserveIdempotency(command) {
        plainObject(command, "enqueue command");
        const envelope = normalizeEntityCoreScheduledWorkEnvelope(command.envelope);
        if (envelope.ownerId !== ownerId) throw fail("owner_scope_mismatch", "The task envelope does not belong to the authenticated transaction owner.");
        if (envelope.taskVersion !== 1 || envelope.capabilityIds.length < 1) {
          throw fail("invalid_envelope", "A new scheduler task requires taskVersion 1 and at least one registered capability.");
        }
        const createdAt = iso(command.now, "enqueue time");
        const initialEvent = command.initialEvent;
        checkEvent(initialEvent, ownerId, envelope.taskId, 1, 1, envelope.payloadDigest);
        if (!["task_enqueued", "task_queued"].includes(initialEvent.eventType)
          || initialEvent.occurredAt !== createdAt) {
          throw fail("invalid_event", "The initial event must be task_enqueued at the task creation time.");
        }

        const existing = await client.query(
          "SELECT task_id FROM public.entity_core_scheduler_task_state WHERE user_id=$1 AND idempotency_key=$2",
          [ownerId, envelope.idempotencyKey],
        );
        if (existing.rows[0]) {
          const record = await readRecord(client, ownerId, String(existing.rows[0].task_id));
          const comparable = { ...record };
          const requested = { ...envelope };
          for (const value of [comparable, requested]) {
            delete value.status; delete value.attempts; delete value.fencingToken;
            delete value.lease; delete value.checkpointRef; delete value.checkpointDigest;
            delete value.checkpointVersion; delete value.cancellationEpoch; delete value.controlEpoch;
            delete value.riskReviewReceipt;
            delete value.queuedAt; delete value.updatedAt; delete value.terminalAt;
            delete value.schedulerVersion; delete value.eventSequence; delete value.evidenceRefs;
            delete value.deliverableDigest; delete value.cancelReason;
          }
          if (stable(comparable) !== stable(requested)) {
            throw fail("idempotency_mismatch", "The owner-scoped scheduler idempotency key was reused for different task content.");
          }
          return Object.freeze({ outcome: "applied", record, duplicate: true });
        }

        const control = await readControl(client, ownerId);
        const capabilityId = envelope.capabilityIds[0];
        if (!/^[a-z][a-z0-9]*([.-][a-z0-9]+)+$/.test(capabilityId)) {
          throw fail("invalid_envelope", "The primary capability ID cannot be represented in the canonical Entity Core task ledger.");
        }
        const clientTaskId = "scheduler-" + envelope.taskId;
        const objective = "Execute bounded capability " + capabilityId + ".";
        await client.query(
          `INSERT INTO public.entity_core_tasks
            (task_id,user_id,client_task_id,trace_id,conversation_id,source_surface,
             capability_id,objective,idempotency_key,execution_policy,status,
             assigned_agent_ids,plan_json,evidence_refs,version,event_sequence,
             checkpoint_sequence,created_at,updated_at,completed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'manual_only','queued',
             $10::jsonb,NULL,'[]'::jsonb,1,1,0,$11,$11,NULL)`,
          [envelope.taskId, ownerId, clientTaskId, envelope.traceId, envelope.conversationId,
            envelope.executionSurface, capabilityId, objective, envelope.idempotencyKey,
            json([envelope.agentId]), createdAt],
        );
        await client.query(
          `INSERT INTO public.entity_core_scheduler_task_state
            (user_id,task_id,root_task_id,parent_task_id,scheduler_status,envelope_task_version,
             plan_revision,agent_id,supervisor_agent_id,reviewer_agent_id,requires_risk_review,
             capability_ids,permission_ceiling,tool_allowlist,privacy_class,model_profile_id,
             not_before_at,deadline_at,max_attempts,idempotency_key,payload_digest,
             checkpoint_version,cancellation_epoch,priority,budget_json,evidence_requirement_ids,
             attempts,fencing_token,control_epoch,queued_at,updated_at)
           VALUES ($1,$2,$3,$4,'queued',$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,
             $14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25::jsonb,0,0,$26,$27,$27)`,
          [ownerId, envelope.taskId, envelope.rootTaskId, envelope.parentTaskId,
            envelope.taskVersion, envelope.planRevision, envelope.agentId, envelope.supervisorAgentId,
            envelope.reviewerAgentId, envelope.requiresRiskReview, json(envelope.capabilityIds),
            json(envelope.permissionCeiling), json(envelope.toolAllowlist), envelope.privacyClass,
            envelope.modelProfileId, envelope.notBeforeAt, envelope.deadlineAt, envelope.maxAttempts,
            envelope.idempotencyKey, envelope.payloadDigest, envelope.checkpointVersion,
            envelope.cancellationEpoch, envelope.priority, json(envelope.budget),
            json(envelope.evidenceRequirementIds), control.controlEpoch, createdAt],
        );
        const details = {
          schedulerEventType: initialEvent.eventType,
          schedulerPayloadDigest: initialEvent.payloadDigest,
          schedulerState: "queued",
          schedulerVersion: 1,
          fencingToken: 0,
          cancellationEpoch: envelope.cancellationEpoch,
          controlEpoch: control.controlEpoch,
        };
        await client.query(
          `INSERT INTO public.entity_core_task_events
            (event_id,task_id,user_id,sequence,idempotency_key,event_type,from_status,to_status,
             source_surface,actor_type,actor_id,summary,details_json,created_at)
           VALUES ($1,$2,$3,1,$4,'task_queued',NULL,'queued',$5,'user',$8,
             'Entity Core scheduler task enqueued.',$6::jsonb,$7)`,
          [initialEvent.eventId, envelope.taskId, ownerId, initialEvent.eventId,
            envelope.executionSurface, json(details), createdAt, ownerId],
        );
        const record = await readRecord(client, ownerId, envelope.taskId);
        return Object.freeze({ outcome: "applied", record, duplicate: false });
      },

      async claimNextEligibleTask(command) {
        plainObject(command, "claim command");
        plainObject(command, "claim command");
        const allowedCommandKeys = ["expectedControlEpoch", "leaseDurationMs", "now", "workerCredential"];
        if (Object.keys(command).sort().join(",") !== allowedCommandKeys.join(",")) {
          throw fail("untrusted_worker_identity", "Claims accept only the signed worker credential; caller-supplied worker IDs and role grants are forbidden.");
        }
        if (typeof command.workerCredential !== "string" || !command.workerCredential) {
          throw fail("worker_credential_required", "A signed worker credential is required for every claim.");
        }
        let verifiedPrincipal;
        try { verifiedPrincipal = plainObject(await workerIdentityVerifier.verify(command.workerCredential), "verified worker principal"); }
        catch (error) {
          if (error?.code) throw error;
          throw fail("worker_identity_unavailable", "The server-owned worker identity verifier could not authenticate this claim.");
        }
        const workerId = text(verifiedPrincipal.workerId, "verified worker ID", 120);
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(workerId)) {
          throw fail("invalid_worker_id", "The verified worker ID is not a bounded opaque identifier.");
        }
        const authorizedAgentIds = verifiedPrincipal.authorizedAgentIds;
        if (!Array.isArray(authorizedAgentIds) || authorizedAgentIds.length < 1
          || authorizedAgentIds.length > AGENT_IDS.size
          || new Set(authorizedAgentIds).size !== authorizedAgentIds.length
          || authorizedAgentIds.some(agentId => typeof agentId !== "string" || !AGENT_IDS.has(agentId))) {
          throw fail("worker_role_not_authorized", "The signed worker identity has an invalid employee-role allowlist.");
        }
        const workerKeyId = text(verifiedPrincipal.keyId, "verified worker key ID", 120);
        const workerCredentialId = uuid(verifiedPrincipal.credentialId, "verified worker credential ID");
        const nowIso = iso(command.now, "claim time");
        const nowMs = millis(nowIso);
        if (!Number.isSafeInteger(command.leaseDurationMs)
          || command.leaseDurationMs < 1_000 || command.leaseDurationMs > 300_000) {
          throw fail("invalid_lease_duration", "Scheduler leases must be between one second and five minutes.");
        }
        const control = await ensureControl(client, ownerId);
        if (control.paused || control.stopped || control.controlEpoch !== command.expectedControlEpoch) return null;

        const selected = await client.query(
          `SELECT s.task_id
             FROM public.entity_core_scheduler_task_state s
            WHERE s.user_id=$1
              AND s.deadline_at > $2
              AND s.not_before_at <= $2
              AND s.agent_id = ANY($4::text[])
              AND s.attempts < s.max_attempts
              AND (
                s.scheduler_status='queued'
                OR (s.scheduler_status IN ('leased','checkpointed')
                  AND (s.lease_expires_at <= $2 OR s.control_epoch < $3))
              )
            ORDER BY
              (s.priority + LEAST(5,GREATEST(0,FLOOR(EXTRACT(EPOCH FROM ($2::timestamptz-s.queued_at))/60)::integer))) DESC,
              s.queued_at ASC, s.task_id ASC
            LIMIT 1
            FOR UPDATE OF s SKIP LOCKED`,
          [ownerId, nowIso, control.controlEpoch, authorizedAgentIds],
        );
        if (!selected.rows[0]) return null;
        const taskId = String(selected.rows[0].task_id).toLowerCase();
        const row = await currentTaskAndSidecar(client, ownerId, taskId);
        if (!row || TERMINAL.has(row.scheduler_status)) return null;
        const expiresAt = Math.min(nowMs + command.leaseDurationMs, millis(row.deadline_at));
        if (expiresAt <= nowMs) return null;
        const leaseId = randomUUID();
        const fencingToken = Number(row.fencing_token) + 1;
        await client.query(
          `UPDATE public.entity_core_scheduler_task_state
              SET scheduler_status='leased', attempts=attempts+1, fencing_token=$3,
                  control_epoch=$4, lease_id=$5, lease_worker_id=$6,
                  lease_issued_at=$7, lease_expires_at=$8, updated_at=$7
            WHERE user_id=$1 AND task_id=$2`,
          [ownerId, taskId, fencingToken, control.controlEpoch, leaseId, workerId, nowIso, new Date(expiresAt).toISOString()],
        );
        const fresh = await currentTaskAndSidecar(client, ownerId, taskId);
        const event = {
          eventId: randomUUID(), ownerId, taskId,
          sequence: Number(fresh.canonical_event_sequence) + 1,
          taskVersion: Number(fresh.canonical_version) + 1,
          eventType: "task_claimed",
          occurredAt: nowIso,
          payloadDigest: fresh.payload_digest,
          workerKeyId,
          workerCredentialId,
        };
        const base = {
          task_id: fresh.task_id, user_id: ownerId, event_sequence: fresh.canonical_event_sequence,
          version: fresh.canonical_version, status: fresh.canonical_status, source_surface: fresh.execution_surface,
        };
        await appendCanonicalEvent(client, ownerId, base, fresh, event, "leased", { leaseId, workerId, canonicalTaskStatus: fresh.canonical_status });
        const record = await readRecord(client, ownerId, taskId);
        return Object.freeze({ record, lease: record.lease, workerPrincipal: Object.freeze({
          workerId, keyId: workerKeyId, credentialId: workerCredentialId,
          credentialVersion: verifiedPrincipal.credentialVersion,
          authorizedAgentIds: Object.freeze([...authorizedAgentIds]),
          authenticatedAt: verifiedPrincipal.authenticatedAt,
          expiresAt: verifiedPrincipal.expiresAt,
        }) });
      },

      async compareAndSetTaskAndAppendEvent(command) {
        plainObject(command, "compare-and-set command");
        assertPatch(command.patch);
        validateEntityCoreScheduleTransition(command.fence.expectedState, command.nextState);
        const taskId = uuid(command.fence.taskId, "fence.taskId");
        const row = await currentTaskAndSidecar(client, ownerId, taskId);
        if (!row) return Object.freeze({ outcome: "not_found" });
        const control = await ensureControl(client, ownerId);
        const nowMs = new Date(now()).getTime();
        if (!fenceMatches(row, command.fence, control, nowMs)) {
          return Object.freeze({ outcome: "conflict", currentTaskVersion: Number(row.canonical_version) });
        }
        if (command.patch.startedAt !== undefined) iso(command.patch.startedAt, "patch.startedAt");
        if (validDigest(command.event.payloadDigest, "event.payloadDigest") !== row.payload_digest) {
          throw fail("event_digest_mismatch", "A non-completion task event must remain bound to the original task payload digest.");
        }
        const reason = safeReason(command.patch.blockedReasonCode ?? command.patch.failureCode ?? command.patch.reasonCode, null);
        const extra = { reasonCode: reason };
        const mutation = await appendCanonicalEvent(client, ownerId, row, row, command.event, command.nextState, extra);
        await client.query(
          `UPDATE public.entity_core_scheduler_task_state
              SET scheduler_status=$3,
                  started_at=COALESCE($4,started_at),
                  reason_code=$5,
                  terminal_at=CASE WHEN $6 THEN $7::timestamptz ELSE NULL END,
                  lease_id=CASE WHEN $8 THEN lease_id ELSE NULL END,
                  lease_worker_id=CASE WHEN $8 THEN lease_worker_id ELSE NULL END,
                  lease_issued_at=CASE WHEN $8 THEN lease_issued_at ELSE NULL END,
                  lease_expires_at=CASE WHEN $8 THEN lease_expires_at ELSE NULL END,
                  updated_at=$7::timestamptz
            WHERE user_id=$1 AND task_id=$2`,
          [ownerId, taskId, command.nextState,
            command.patch.startedAt ?? null, reason,
            TERMINAL.has(command.nextState), command.event.occurredAt,
            ACTIVE.has(command.nextState) && command.patch.lease !== null],
        );
        const record = await readRecord(client, ownerId, taskId);
        return Object.freeze({ outcome: "applied", record, currentTaskVersion: mutation.version });
      },

      async appendCheckpointAndTransition(command) {
        plainObject(command, "checkpoint command");
        const taskId = uuid(command.fence.taskId, "checkpoint.fence.taskId");
        const row = await currentTaskAndSidecar(client, ownerId, taskId);
        if (!row) return Object.freeze({ outcome: "not_found" });
        const control = await ensureControl(client, ownerId);
        if (!fenceMatches(row, command.fence, control, new Date(now()).getTime())
          || row.scheduler_status !== "running") {
          return Object.freeze({ outcome: "conflict", currentTaskVersion: Number(row.canonical_version) });
        }
        const checkpointRef = text(command.checkpointRef, "checkpointRef", 180);
        const checkpointDigest = validDigest(command.checkpointDigest, "checkpointDigest");
        if (validDigest(command.event.payloadDigest, "checkpoint event payload digest") !== checkpointDigest) {
          throw fail("checkpoint_digest_mismatch", "The checkpoint event must bind the exact persisted checkpoint digest.");
        }
        if (command.checkpointVersion !== Number(row.checkpoint_version) + 1) {
          return Object.freeze({ outcome: "conflict", currentTaskVersion: Number(row.canonical_version) });
        }
        const state = { checkpointRef, checkpointDigest, checkpointVersion: command.checkpointVersion };
        const checkpointSequence = Number(row.canonical_checkpoint_sequence ?? 0) + 1;
        await client.query(
          `INSERT INTO public.entity_core_task_checkpoints
            (task_id,user_id,sequence,idempotency_key,source_surface,source_sequence,
             agent_id,step_id,phase,progress,state_json,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'progress',0,$9::jsonb,$10)`,
          [taskId, ownerId, checkpointSequence, command.event.eventId, row.execution_surface,
            command.checkpointVersion, row.agent_id, "scheduler-checkpoint-" + command.checkpointVersion,
            json(state), command.event.occurredAt],
        );
        const mutation = await appendCanonicalEvent(client, ownerId, row, row, command.event, "checkpointed", state);
        await client.query(
          `UPDATE public.entity_core_scheduler_task_state
              SET scheduler_status='checkpointed', checkpoint_version=$3,
                  checkpoint_ref=$4, checkpoint_digest=$5, updated_at=$6
            WHERE user_id=$1 AND task_id=$2`,
          [ownerId, taskId, command.checkpointVersion, checkpointRef, checkpointDigest, command.event.occurredAt],
        );
        await client.query(
          "UPDATE public.entity_core_tasks SET checkpoint_sequence=$3 WHERE user_id=$1 AND task_id=$2",
          [ownerId, taskId, checkpointSequence],
        );
        return Object.freeze({
          outcome: "applied",
          record: await readRecord(client, ownerId, taskId),
          currentTaskVersion: mutation.version,
        });
      },

      async completeTaskAndAppendEvidence(command) {
        plainObject(command, "completion command");
        const taskId = uuid(command.fence.taskId, "completion.fence.taskId");
        const row = await currentTaskAndSidecar(client, ownerId, taskId);
        if (!row) return Object.freeze({ outcome: "not_found" });
        const control = await ensureControl(client, ownerId);
        if (!fenceMatches(row, command.fence, control, new Date(now()).getTime())) {
          return Object.freeze({ outcome: "conflict", currentTaskVersion: Number(row.canonical_version) });
        }
        if (!["running","checkpointed"].includes(row.scheduler_status)) {
          return Object.freeze({ outcome: "conflict", currentTaskVersion: Number(row.canonical_version) });
        }
        const digest = validDigest(command.deliverableDigest, "deliverableDigest");
        if (validDigest(command.event.payloadDigest, "completion event payload digest") !== digest) {
          throw fail("deliverable_digest_mismatch", "The completion event must bind the exact deliverable digest.");
        }
        if (!Array.isArray(command.evidenceRefs) || command.evidenceRefs.length < 1 || command.evidenceRefs.length > 40) {
          throw fail("missing_evidence", "Completion requires one to forty durable evidence references.");
        }
        const evidenceRefs = [...new Set(command.evidenceRefs.map((value) => text(value, "evidence reference", 180)))];
        if (evidenceRefs.length !== command.evidenceRefs.length) throw fail("duplicate_evidence", "Completion evidence references must be unique.");
        const existingEvidence = parseJson(row.evidence_refs, []);
        const combinedEvidence = [...new Set([...existingEvidence, ...evidenceRefs])];
        if (combinedEvidence.length > 40 || Buffer.byteLength(json(combinedEvidence), "utf8") > 4096) {
          throw fail("evidence_limit", "The canonical Entity Core task evidence count or byte limit was exceeded.");
        }
        let receipt = null;
        if (row.agent_id === "risk-auditor") {
          if (row.requires_risk_review !== false || row.reviewer_agent_id !== null
            || command.requiresRiskReview !== false
            || command.riskReviewTaskId !== undefined
            || command.riskReviewReceipt !== undefined) {
            throw fail("risk_review_mismatch", "Risk Auditor work must be a non-recursive, separately assigned review task.");
          }
          receipt = normalizeRiskReviewAttestation(command.riskReviewAttestation, taskId);
        } else {
          if (command.riskReviewAttestation !== undefined) {
            throw fail("risk_review_mismatch", "Only a canonical Risk Auditor task may write a review attestation.");
          }
          if (row.requires_risk_review) {
            if (command.requiresRiskReview !== true || command.riskReviewReceipt !== undefined) {
              throw fail("risk_review_failed", "Free-form Risk receipts are not accepted; completion requires a persisted independent Risk Auditor task.");
            }
            receipt = await resolvePersistedRiskReview(
              client, ownerId, row, command.riskReviewTaskId, digest, combinedEvidence,
            );
          } else if (command.requiresRiskReview !== false
            || command.riskReviewTaskId !== undefined
            || command.riskReviewReceipt !== undefined) {
            throw fail("risk_review_mismatch", "Completion review requirement does not match the canonical task.");
          }
        }
        const completionDetails = {
          deliverableDigest: digest,
          evidenceCount: combinedEvidence.length,
          ...(row.agent_id === "risk-auditor"
            ? { riskReviewAttestation: receipt }
            : { riskReviewReceipt: receipt }),
        };
        const mutation = await appendCanonicalEvent(
          client, ownerId, row, row, command.event, "completed", completionDetails,
        );
        await client.query(
          `UPDATE public.entity_core_tasks SET evidence_refs=$3::jsonb
            WHERE user_id=$1 AND task_id=$2`,
          [ownerId, taskId, json(combinedEvidence)],
        );
        await client.query(
          `UPDATE public.entity_core_scheduler_task_state
              SET scheduler_status='completed', deliverable_digest=$3,
                  risk_review_receipt=$4::jsonb, terminal_at=$5,
                  lease_id=NULL, lease_worker_id=NULL, lease_issued_at=NULL,
                  lease_expires_at=NULL, updated_at=$5, reason_code=NULL
            WHERE user_id=$1 AND task_id=$2`,
          [ownerId, taskId, digest, receipt ? json(receipt) : null, command.event.occurredAt],
        );
        return Object.freeze({
          outcome: "applied",
          record: await readRecord(client, ownerId, taskId),
          currentTaskVersion: mutation.version,
        });
      },

      async cancelOwnerTaskAndAppendEvent(command) {
        plainObject(command, "cancellation command");
        if (uuid(command.ownerId, "cancel.ownerId") !== ownerId) throw fail("owner_scope_mismatch", "Cancellation owner does not match the authenticated transaction.");
        const taskId = uuid(command.taskId, "cancel.taskId");
        const row = await currentTaskAndSidecar(client, ownerId, taskId);
        if (!row) return Object.freeze({ outcome: "not_found" });
        if (TERMINAL.has(row.scheduler_status)) {
          return Object.freeze({ outcome: "already_terminal", record: await readRecord(client, ownerId, taskId) });
        }
        const reason = text(command.reason, "cancellation reason", 240);
        const event = command.event;
        if (validDigest(event.payloadDigest, "cancellation event payload digest") !== row.payload_digest) {
          throw fail("event_digest_mismatch", "The cancellation event must remain bound to the original task payload digest.");
        }
        const newCancelEpoch = Number(row.cancellation_epoch) + 1;
        const newFence = Number(row.fencing_token) + 1;
        const control = await ensureControl(client, ownerId);
        const details = { cancellationEpoch: newCancelEpoch, fencingToken: newFence, reasonCode: safeReason(reason, "owner_cancelled"), controlEpoch: control.controlEpoch };
        const mutation = await appendCanonicalEvent(client, ownerId, row, row, event, "cancelled", details, { actorType: "user", actorId: ownerId });
        await client.query(
          `UPDATE public.entity_core_scheduler_task_state
              SET scheduler_status='cancelled', cancellation_epoch=$3, fencing_token=$4,
                  lease_id=NULL, lease_worker_id=NULL, lease_issued_at=NULL,
                  lease_expires_at=NULL, terminal_at=$5, reason_code=$6, updated_at=$5
            WHERE user_id=$1 AND task_id=$2`,
          [ownerId, taskId, newCancelEpoch, newFence, event.occurredAt,
            safeReason(reason, "owner_cancelled")],
        );
        return Object.freeze({
          outcome: "applied",
          record: await readRecord(client, ownerId, taskId),
          currentTaskVersion: mutation.version,
        });
      },

      async readControlState() {
        return readControl(client, ownerId);
      },

      async compareAndSetControlState(command) {
        plainObject(command, "scheduler control command");
        const next = plainObject(command.nextState, "control nextState");
        if (typeof next.paused !== "boolean" || typeof next.stopped !== "boolean" || (next.stopped && !next.paused)) {
          throw fail("invalid_control_state", "Stopped scheduler control must also be paused.");
        }
        const current = await ensureControl(client, ownerId);
        if (current.controlEpoch !== command.expectedControlEpoch) return null;
        const event = plainObject(command.event, "control event");
        const nextEpoch = current.controlEpoch + 1;
        const eventId = uuid(event.eventId, "control event ID");
        const occurredAt = iso(event.occurredAt, "control event occurredAt");
        validDigest(event.payloadDigest, "control event payload digest");
        if (event.sequence !== nextEpoch || event.taskVersion !== nextEpoch
          || !["scheduler_paused","scheduler_resumed","scheduler_stopped"].includes(event.eventType)) {
          throw fail("invalid_control_event", "Control event sequence, version or event type is invalid.");
        }
        const expectedType = next.stopped ? "scheduler_stopped" : next.paused ? "scheduler_paused" : "scheduler_resumed";
        if (event.eventType !== expectedType) throw fail("invalid_control_event", "Control event type does not match the requested control state.");
        await client.query(
          `INSERT INTO public.entity_core_scheduler_control_events
            (event_id,user_id,control_epoch,idempotency_key,event_type,paused,stopped,occurred_at,payload_digest)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [eventId, ownerId, nextEpoch, eventId, event.eventType, next.paused, next.stopped, occurredAt, event.payloadDigest],
        );
        await client.query(
          `UPDATE public.entity_core_scheduler_controls
              SET control_epoch=$2, paused=$3, stopped=$4, updated_at=$5
            WHERE user_id=$1 AND control_epoch=$6`,
          [ownerId, nextEpoch, next.paused, next.stopped, occurredAt, current.controlEpoch],
        );
        return Object.freeze({ controlEpoch: nextEpoch, paused: next.paused, stopped: next.stopped });
      },

      async listRecoverableTasks(query) {
        plainObject(query, "recovery query");
        if (uuid(query.ownerId, "recovery.ownerId") !== ownerId) throw fail("owner_scope_mismatch", "Recovery query does not match the authenticated owner.");
        const nowIso = iso(query.now, "recovery time");
        const limit = Number.isSafeInteger(query.limit) ? Math.max(1, Math.min(1000, query.limit)) : 100;
        if (query.afterTaskId !== undefined && query.afterTaskId !== null) uuid(query.afterTaskId, "recovery.afterTaskId");
        const result = await client.query(
          `SELECT s.task_id
             FROM public.entity_core_scheduler_task_state s
            WHERE s.user_id=$1
              AND s.scheduler_status NOT IN ('completed','failed','cancelled','expired')
              AND (s.deadline_at <= $2 OR s.scheduler_status IN ('queued','paused','blocked')
                OR s.lease_expires_at <= $2
                OR s.control_epoch < COALESCE((SELECT c.control_epoch FROM public.entity_core_scheduler_controls c WHERE c.user_id=$1),0))
              AND ($3::uuid IS NULL OR s.task_id > $3::uuid)
            ORDER BY s.task_id ASC
            LIMIT $4`,
          [ownerId, nowIso, query.afterTaskId ?? null, limit],
        );
        const records = [];
        for (const row of result.rows) {
          const record = await readRecord(client, ownerId, String(row.task_id));
          if (record) records.push(record);
        }
        return Object.freeze(records);
      },
    });
  }

  return Object.freeze({
    schema: ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
    transaction,
  });
}
