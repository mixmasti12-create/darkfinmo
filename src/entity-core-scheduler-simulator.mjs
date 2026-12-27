/**
 * Deterministic Entity Core scheduler contract and in-memory fault simulator.
 *
 * This module is not a production queue, persistence adapter, background
 * worker, or permission grant. It models bounded task envelopes, lease
 * fencing, idempotency, cancellation and Risk-reviewed completion so those
 * contracts can be tested before any durable adapter is commissioned.
 */
export const ENTITY_CORE_SCHEDULER_SCHEMA = "entity-core.scheduler-work-envelope.v1";
export const ENTITY_CORE_SCHEDULER_STATES = Object.freeze([
  "queued", "leased", "running", "checkpointed", "paused", "blocked",
  "completed", "failed", "cancelled", "expired",
]);
export const ENTITY_CORE_SCHEDULER_LIMITS = Object.freeze({
  maxAttempts: 5,
  maxToolInvocations: 40,
  maxWallTimeMs: 30 * 60 * 1000,
  maxNetworkBytes: 10 * 1024 * 1024,
  maxInputBytes: 128 * 1024,
  maxOutputBytes: 256 * 1024,
  maxModelTokens: 16_384,
  minLeaseDurationMs: 1_000,
  maxLeaseDurationMs: 5 * 60 * 1000,
  maxCapabilities: 20,
  maxPermissions: 30,
  maxTools: 40,
  maxEvidenceRequirements: 40,
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const AGENTS = new Set(["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
const SURFACES = new Set(["entity_core_web", "agent_os_cloud", "android_device", "local_agent_os"]);
const PRIVACY = new Set(["public", "internal", "owner_private", "restricted"]);
const TERMINAL = new Set(["completed", "failed", "cancelled", "expired"]);
const TRANSITIONS = Object.freeze({
  queued: ["leased", "paused", "blocked", "cancelled", "expired", "failed"],
  leased: ["running", "queued", "blocked", "cancelled", "expired", "failed"],
  running: ["checkpointed", "paused", "blocked", "completed", "failed", "cancelled", "expired"],
  checkpointed: ["queued", "paused", "blocked", "cancelled", "expired", "failed"],
  paused: ["queued", "cancelled", "expired", "failed"],
  blocked: ["queued", "cancelled", "expired", "failed"],
  completed: [],
  failed: [],
  cancelled: [],
  expired: [],
});
const ENVELOPE_KEYS = new Set([
  "schema", "schemaVersion", "taskId", "ownerId", "rootTaskId", "parentTaskId",
  "conversationId", "traceId", "taskVersion", "planRevision", "agentId",
  "supervisorAgentId", "reviewerAgentId", "requiresRiskReview", "capabilityIds",
  "permissionCeiling", "toolAllowlist", "executionSurface", "privacyClass",
  "modelProfileId", "createdAt", "notBeforeAt", "deadlineAt", "maxAttempts",
  "idempotencyKey", "payloadDigest", "checkpointVersion", "cancellationEpoch",
  "priority", "budget", "evidenceRequirementIds",
]);
const BUDGET_KEYS = new Set([
  "wallTimeMs", "maxToolInvocations", "maxNetworkBytes", "maxInputBytes",
  "maxOutputBytes", "maxModelTokens",
]);

function fail(code, message) {
  throw new EntityCoreSchedulerError(code, message);
}
function cleanText(value, field, maximum = 180, optional = false) {
  if (optional && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") fail("invalid_envelope", field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > maximum) fail("invalid_envelope", field + " must contain 1 to " + maximum + " characters.");
  return result;
}
function uuid(value, field, optional = false) {
  if (optional && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string" || !UUID.test(value)) fail("invalid_envelope", field + " must be a UUID.");
  return value.toLowerCase();
}
function positiveInt(value, field, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || (maximum !== undefined && value > maximum)) {
    fail("invalid_envelope", field + " must be a positive safe integer" + (maximum ? " no greater than " + maximum : "") + ".");
  }
  return value;
}
function nonNegativeInt(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) fail("invalid_envelope", field + " must be a non-negative safe integer.");
  return value;
}
function timestamp(value, field) {
  if (typeof value !== "string") fail("invalid_envelope", field + " must be an ISO-8601 UTC timestamp.");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value) {
    fail("invalid_envelope", field + " must be a canonical ISO-8601 UTC timestamp.");
  }
  return value;
}
function boundedList(value, field, maximum, itemMaximum = 120) {
  if (!Array.isArray(value) || value.length > maximum) fail("invalid_envelope", field + " must be a bounded array.");
  const output = value.map((item, index) => cleanText(item, field + "[" + index + "]", itemMaximum));
  if (new Set(output).size !== output.length) fail("invalid_envelope", field + " cannot contain duplicate values.");
  return Object.freeze(output);
}
function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    fail("invalid_envelope", field + " must be a plain object.");
  }
  return value;
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function freeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
}
function nowValue(value, fallback) {
  const selected = value === undefined ? fallback() : value;
  const parsed = selected instanceof Date ? selected.getTime() : selected;
  if (!Number.isSafeInteger(parsed) || parsed < 0) fail("invalid_clock", "Scheduler time must be a non-negative integer millisecond value or Date.");
  return parsed;
}
function iso(value) {
  return new Date(value).toISOString();
}
function digest(value, field) {
  if (typeof value !== "string" || !DIGEST.test(value)) fail("invalid_envelope", field + " must be a sha256 digest.");
  return value;
}
function normalizeBudget(value) {
  plainObject(value, "budget");
  for (const key of Object.keys(value)) if (!BUDGET_KEYS.has(key)) fail("invalid_envelope", "budget contains an unsupported field.");
  const limits = ENTITY_CORE_SCHEDULER_LIMITS;
  return Object.freeze({
    wallTimeMs: positiveInt(value.wallTimeMs, "budget.wallTimeMs", limits.maxWallTimeMs),
    maxToolInvocations: positiveInt(value.maxToolInvocations, "budget.maxToolInvocations", limits.maxToolInvocations),
    maxNetworkBytes: positiveInt(value.maxNetworkBytes, "budget.maxNetworkBytes", limits.maxNetworkBytes),
    maxInputBytes: positiveInt(value.maxInputBytes, "budget.maxInputBytes", limits.maxInputBytes),
    maxOutputBytes: positiveInt(value.maxOutputBytes, "budget.maxOutputBytes", limits.maxOutputBytes),
    maxModelTokens: positiveInt(value.maxModelTokens, "budget.maxModelTokens", limits.maxModelTokens),
  });
}

/**
 * Normalize a pointer-only work envelope. Actual task content, credentials,
 * prompts and private memory stay in their existing owner-scoped stores.
 */
export function normalizeEntityCoreScheduledWorkEnvelope(input) {
  plainObject(input, "work envelope");
  for (const key of Object.keys(input)) {
    if (!ENVELOPE_KEYS.has(key)) fail("invalid_envelope", "work envelope contains an unsupported field: " + key + ".");
  }
  if (input.schema !== ENTITY_CORE_SCHEDULER_SCHEMA || input.schemaVersion !== 1) {
    fail("invalid_envelope", "work envelope schema/version is unsupported.");
  }
  const taskId = uuid(input.taskId, "taskId");
  const ownerId = uuid(input.ownerId, "ownerId");
  const rootTaskId = uuid(input.rootTaskId, "rootTaskId");
  const parentTaskId = uuid(input.parentTaskId, "parentTaskId", true);
  const conversationId = cleanText(input.conversationId, "conversationId", 120, true);
  const traceId = cleanText(input.traceId, "traceId", 120);
  const taskVersion = positiveInt(input.taskVersion, "taskVersion");
  const planRevision = positiveInt(input.planRevision, "planRevision");
  const agentId = cleanText(input.agentId, "agentId", 40);
  if (!AGENTS.has(agentId)) fail("invalid_envelope", "agentId is not an executable permanent employee; Evolution remains owner-triggered.");
  const supervisorAgentId = cleanText(input.supervisorAgentId, "supervisorAgentId", 40);
  if (supervisorAgentId !== "commander") fail("invalid_envelope", "Commander must remain the task supervisor.");
  const requiresRiskReview = input.requiresRiskReview === true;
  if (input.requiresRiskReview !== true && input.requiresRiskReview !== false) {
    fail("invalid_envelope", "requiresRiskReview must be an explicit boolean.");
  }
  const reviewerAgentId = cleanText(input.reviewerAgentId, "reviewerAgentId", 40, !requiresRiskReview);
  if (requiresRiskReview && reviewerAgentId !== "risk-auditor") {
    fail("invalid_envelope", "required independent review must be assigned to Risk Auditor.");
  }
  if (requiresRiskReview && agentId === reviewerAgentId) {
    fail("invalid_envelope", "Risk Auditor cannot independently review its own task.");
  }
  if (!requiresRiskReview && reviewerAgentId !== null && reviewerAgentId !== "risk-auditor") {
    fail("invalid_envelope", "reviewerAgentId must be null or Risk Auditor.");
  }
  const capabilityIds = boundedList(input.capabilityIds, "capabilityIds", ENTITY_CORE_SCHEDULER_LIMITS.maxCapabilities);
  const permissionCeiling = boundedList(input.permissionCeiling, "permissionCeiling", ENTITY_CORE_SCHEDULER_LIMITS.maxPermissions);
  const toolAllowlist = boundedList(input.toolAllowlist, "toolAllowlist", ENTITY_CORE_SCHEDULER_LIMITS.maxTools);
  const executionSurface = cleanText(input.executionSurface, "executionSurface", 40);
  if (!SURFACES.has(executionSurface)) fail("invalid_envelope", "executionSurface is not a registered DarkFinMo execution surface.");
  const privacyClass = cleanText(input.privacyClass, "privacyClass", 40);
  if (!PRIVACY.has(privacyClass)) fail("invalid_envelope", "privacyClass is not registered.");
  const modelProfileId = cleanText(input.modelProfileId, "modelProfileId", 120, true);
  const createdAt = timestamp(input.createdAt, "createdAt");
  const notBeforeAt = timestamp(input.notBeforeAt, "notBeforeAt");
  const deadlineAt = timestamp(input.deadlineAt, "deadlineAt");
  if (Date.parse(createdAt) > Date.parse(notBeforeAt) || Date.parse(notBeforeAt) >= Date.parse(deadlineAt)) {
    fail("invalid_envelope", "createdAt must be no later than notBeforeAt, which must precede deadlineAt.");
  }
  const maxAttempts = positiveInt(input.maxAttempts, "maxAttempts", ENTITY_CORE_SCHEDULER_LIMITS.maxAttempts);
  const idempotencyKey = uuid(input.idempotencyKey, "idempotencyKey");
  const payloadDigest = digest(input.payloadDigest, "payloadDigest");
  const checkpointVersion = nonNegativeInt(input.checkpointVersion, "checkpointVersion");
  const cancellationEpoch = nonNegativeInt(input.cancellationEpoch, "cancellationEpoch");
  const priority = positiveInt(input.priority, "priority", 5);
  const budget = normalizeBudget(input.budget);
  const evidenceRequirementIds = boundedList(input.evidenceRequirementIds ?? [], "evidenceRequirementIds", ENTITY_CORE_SCHEDULER_LIMITS.maxEvidenceRequirements);
  return freeze({
    schema: ENTITY_CORE_SCHEDULER_SCHEMA,
    schemaVersion: 1,
    taskId, ownerId, rootTaskId, parentTaskId, conversationId, traceId,
    taskVersion, planRevision, agentId, supervisorAgentId, reviewerAgentId,
    requiresRiskReview, capabilityIds, permissionCeiling, toolAllowlist,
    executionSurface, privacyClass, modelProfileId, createdAt, notBeforeAt,
    deadlineAt, maxAttempts, idempotencyKey, payloadDigest, checkpointVersion,
    cancellationEpoch, priority, budget, evidenceRequirementIds,
  });
}

export function isEntityCoreScheduleTransitionAllowed(fromState, toState) {
  return Object.hasOwn(TRANSITIONS, fromState) && TRANSITIONS[fromState].includes(toState);
}
export function validateEntityCoreScheduleTransition(fromState, toState) {
  if (!isEntityCoreScheduleTransitionAllowed(fromState, toState)) {
    fail("invalid_transition", "Scheduler state cannot move from " + fromState + " to " + toState + ".");
  }
  return true;
}

export class EntityCoreSchedulerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreSchedulerError";
    this.code = code;
  }
}
export function isEntityCoreSchedulerError(value) {
  return value instanceof EntityCoreSchedulerError;
}

/**
 * In-memory deterministic simulator for S0/S1 acceptance only. It cannot
 * access production persistence, create a worker, run a timer, or perform I/O.
 */
export function createEntityCoreSchedulerSimulator(options = {}) {
  const nowProvider = typeof options.now === "function" ? options.now : Date.now;
  const agingIntervalMs = Number.isSafeInteger(options.agingIntervalMs) && options.agingIntervalMs > 0
    ? options.agingIntervalMs : 60_000;
  const maximumAgeBoost = Number.isSafeInteger(options.maximumAgeBoost) && options.maximumAgeBoost >= 0
    ? Math.min(5, options.maximumAgeBoost) : 5;
  const records = new Map();
  const idempotency = new Map();
  let nextLeaseNumber = 0;
  let schedulerPaused = false;
  let schedulerStopped = false;
  let controlEpoch = 0;

  function readNow(value) {
    return nowValue(value, nowProvider);
  }
  function snapshotRecord(record) {
    const result = clone(record);
    return freeze(result);
  }
  function transition(record, next, nowMs) {
    validateEntityCoreScheduleTransition(record.status, next);
    record.status = next;
    record.schedulerVersion += 1;
    record.eventSequence += 1;
    record.updatedAt = iso(nowMs);
    if (TERMINAL.has(next)) record.terminalAt = iso(nowMs);
  }
  function expire(record, nowMs) {
    if (TERMINAL.has(record.status)) return;
    record.lease = null;
    record.cancellationEpoch += 1;
    transition(record, "expired", nowMs);
  }
  function getRecord(taskId) {
    const record = records.get(taskId);
    if (!record) fail("task_not_found", "No scheduled work item exists for this task.");
    return record;
  }
  function assertLease(record, lease, nowMs) {
    if (!lease || typeof lease !== "object"
      || !record.lease
      || lease.taskId !== record.taskId
      || lease.workerId !== record.lease.workerId
      || lease.leaseId !== record.lease.leaseId
      || lease.fencingToken !== record.lease.fencingToken
      || lease.cancellationEpoch !== record.cancellationEpoch
      || lease.fencingToken !== record.fencingToken
      || nowMs >= record.lease.expiresAtMs
      || nowMs >= Date.parse(record.deadlineAt)
      || !["leased", "running", "checkpointed"].includes(record.status)) {
      if (nowMs >= Date.parse(record.deadlineAt) && !TERMINAL.has(record.status)) expire(record, nowMs);
      fail("stale_lease", "The executor lease is expired, revoked, or fenced; its result cannot be written.");
    }
    return record.lease;
  }
  function sweep(nowMs) {
    for (const record of records.values()) {
      if (TERMINAL.has(record.status)) continue;
      if (nowMs >= Date.parse(record.deadlineAt)) {
        expire(record, nowMs);
        continue;
      }
      if (record.lease && nowMs >= record.lease.expiresAtMs) {
        record.lease = null;
        record.cancellationEpoch += 1;
        if (record.status === "leased" && record.attempts < record.maxAttempts) {
          transition(record, "queued", nowMs);
          record.queueEnteredAtMs = nowMs;
        } else if (record.status === "checkpointed" && record.checkpointRef && record.attempts < record.maxAttempts) {
          transition(record, "queued", nowMs);
          record.queueEnteredAtMs = nowMs;
        } else {
          transition(record, "failed", nowMs);
        }
      }
    }
  }
  function enqueue(input, options = {}) {
    const envelope = normalizeEntityCoreScheduledWorkEnvelope(input);
    const nowMs = readNow(options.now);
    const key = envelope.ownerId + ":" + envelope.idempotencyKey;
    const previousTaskId = idempotency.get(key);
    if (previousTaskId) {
      const existing = getRecord(previousTaskId);
      if (existing.payloadDigest !== envelope.payloadDigest || existing.taskId !== envelope.taskId) {
        fail("idempotency_conflict", "The owner-scoped idempotency key already refers to a different task or payload digest.");
      }
      return Object.freeze({ record: snapshotRecord(existing), duplicate: true });
    }
    if (records.has(envelope.taskId)) fail("duplicate_task", "A scheduler envelope already exists for this canonical task ID.");
    if (nowMs >= Date.parse(envelope.deadlineAt)) fail("deadline_elapsed", "Expired work cannot enter the scheduler queue.");
    const record = {
      ...clone(envelope),
      status: "queued",
      attempts: 0,
      fencingToken: 0,
      lease: null,
      checkpointRef: null,
      checkpointDigest: null,
      queueEnteredAtMs: nowMs,
      queuedAt: iso(nowMs),
      updatedAt: iso(nowMs),
      terminalAt: null,
      schedulerVersion: 1,
      eventSequence: 1,
      controlEpoch,
    };
    records.set(envelope.taskId, record);
    idempotency.set(key, envelope.taskId);
    return Object.freeze({ record: snapshotRecord(record), duplicate: false });
  }
  function claimNext(input = {}) {
    const nowMs = readNow(input.now);
    sweep(nowMs);
    if (schedulerPaused || schedulerStopped) return null;
    const workerId = cleanText(input.workerId, "workerId", 120);
    const leaseDurationMs = input.leaseDurationMs === undefined ? 30_000 : input.leaseDurationMs;
    if (!Number.isSafeInteger(leaseDurationMs)
      || leaseDurationMs < ENTITY_CORE_SCHEDULER_LIMITS.minLeaseDurationMs
      || leaseDurationMs > ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs) {
      fail("invalid_lease_duration", "Lease duration must be between 1 second and 5 minutes.");
    }
    const candidates = [...records.values()].filter((record) =>
      record.status === "queued"
      && nowMs >= Date.parse(record.notBeforeAt)
      && nowMs < Date.parse(record.deadlineAt));
    candidates.sort((left, right) => {
      const leftBoost = Math.min(maximumAgeBoost, Math.floor((nowMs - left.queueEnteredAtMs) / agingIntervalMs));
      const rightBoost = Math.min(maximumAgeBoost, Math.floor((nowMs - right.queueEnteredAtMs) / agingIntervalMs));
      const priorityDifference = (right.priority + rightBoost) - (left.priority + leftBoost);
      if (priorityDifference) return priorityDifference;
      const deadlineDifference = Date.parse(left.deadlineAt) - Date.parse(right.deadlineAt);
      if (deadlineDifference) return deadlineDifference;
      if (left.queueEnteredAtMs !== right.queueEnteredAtMs) return left.queueEnteredAtMs - right.queueEnteredAtMs;
      return left.taskId.localeCompare(right.taskId);
    });
    const record = candidates[0];
    if (!record) return null;
    record.attempts += 1;
    record.fencingToken += 1;
    record.lease = {
      taskId: record.taskId,
      workerId,
      leaseId: "entity-core-lease-" + (++nextLeaseNumber),
      fencingToken: record.fencingToken,
      cancellationEpoch: record.cancellationEpoch,
      issuedAtMs: nowMs,
      expiresAtMs: Math.min(nowMs + leaseDurationMs, Date.parse(record.deadlineAt)),
      controlEpoch,
    };
    transition(record, "leased", nowMs);
    return freeze({ record: snapshotRecord(record), lease: clone(record.lease) });
  }
  function start(taskId, lease, options = {}) {
    const nowMs = readNow(options.now);
    const record = getRecord(taskId);
    assertLease(record, lease, nowMs);
    if (record.status !== "leased") fail("invalid_transition", "Only a leased task can start execution.");
    transition(record, "running", nowMs);
    return snapshotRecord(record);
  }
  function heartbeat(taskId, lease, options = {}) {
    const nowMs = readNow(options.now);
    const record = getRecord(taskId);
    const current = assertLease(record, lease, nowMs);
    const extensionMs = options.extensionMs === undefined ? 30_000 : options.extensionMs;
    if (!Number.isSafeInteger(extensionMs) || extensionMs < ENTITY_CORE_SCHEDULER_LIMITS.minLeaseDurationMs
      || extensionMs > ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs) {
      fail("invalid_lease_duration", "Heartbeat extension must be between 1 second and 5 minutes.");
    }
    const maximumLeaseExpiryMs = current.issuedAtMs + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs;
    current.expiresAtMs = Math.min(
      nowMs + extensionMs,
      Date.parse(record.deadlineAt),
      maximumLeaseExpiryMs,
    );
    if (current.expiresAtMs <= nowMs) {
      fail("lease_duration_exceeded", "The lease cannot be renewed beyond five minutes from its issue time or the task deadline.");
    }
    return freeze(clone(current));
  }
  function checkpoint(taskId, lease, input, options = {}) {
    const nowMs = readNow(options.now);
    const record = getRecord(taskId);
    assertLease(record, lease, nowMs);
    if (record.status !== "running") fail("invalid_transition", "Only a running task can commit a checkpoint.");
    const checkpointRef = cleanText(input?.checkpointRef, "checkpointRef", 180);
    const checkpointDigest = digest(input?.checkpointDigest, "checkpointDigest");
    const version = positiveInt(input?.version, "checkpoint version");
    if (version !== record.checkpointVersion + 1) fail("checkpoint_conflict", "Checkpoint version must advance exactly once.");
    record.checkpointVersion = version;
    record.checkpointRef = checkpointRef;
    record.checkpointDigest = checkpointDigest;
    transition(record, "checkpointed", nowMs);
    return snapshotRecord(record);
  }
  function requeue(taskId, lease, options = {}) {
    const nowMs = readNow(options.now);
    const record = getRecord(taskId);
    assertLease(record, lease, nowMs);
    if (record.attempts >= record.maxAttempts) {
      record.lease = null;
      transition(record, "failed", nowMs);
      return snapshotRecord(record);
    }
    if (record.status === "running" && !record.checkpointRef) {
      record.lease = null;
      transition(record, "failed", nowMs);
      return snapshotRecord(record);
    }
    if (record.status === "running" && record.checkpointRef) transition(record, "checkpointed", nowMs);
    if (!["leased", "checkpointed"].includes(record.status)) fail("invalid_transition", "Only leased or checkpointed work can be safely requeued.");
    record.lease = null;
    record.cancellationEpoch += 1;
    transition(record, "queued", nowMs);
    record.queueEnteredAtMs = nowMs;
    return snapshotRecord(record);
  }
  function complete(taskId, lease, input, options = {}) {
    const nowMs = readNow(options.now);
    const record = getRecord(taskId);
    assertLease(record, lease, nowMs);
    if (record.status !== "running") fail("invalid_transition", "Only a running task can complete.");
    const evidenceRefs = boundedList(input?.evidenceRefs, "evidenceRefs", 40);
    if (!evidenceRefs.length) fail("missing_evidence", "Completion requires at least one durable evidence reference.");
    const deliverableDigest = digest(input?.deliverableDigest, "deliverableDigest");
    if (record.requiresRiskReview) {
      const review = input?.riskReview;
      if (!review || typeof review !== "object" || Array.isArray(review)
        || review.status !== "passed"
        || review.reviewerAgentId !== "risk-auditor"
        || review.taskId !== record.taskId
        || review.deliverableDigest !== deliverableDigest
        || typeof review.reviewId !== "string" || !review.reviewId.trim()) {
        fail("risk_review_required", "Completion requires a passing independent Risk Auditor receipt bound to this exact task and deliverable digest.");
      }
    }
    record.evidenceRefs = [...evidenceRefs];
    record.deliverableDigest = deliverableDigest;
    record.lease = null;
    transition(record, "completed", nowMs);
    return snapshotRecord(record);
  }
  function cancel(taskId, ownerId, reason = "owner_cancelled", options = {}) {
    const nowMs = readNow(options.now);
    const record = getRecord(taskId);
    if (uuid(ownerId, "ownerId") !== record.ownerId) fail("owner_scope_mismatch", "Only the original owner scope can cancel this work item.");
    if (TERMINAL.has(record.status)) return snapshotRecord(record);
    record.cancellationEpoch += 1;
    record.lease = null;
    record.cancelReason = cleanText(reason, "cancelReason", 120);
    transition(record, "cancelled", nowMs);
    return snapshotRecord(record);
  }
  function pause() {
    if (schedulerStopped) return Object.freeze({ paused: true, stopped: true, controlEpoch });
    schedulerPaused = true;
    controlEpoch += 1;
    return Object.freeze({ paused: true, stopped: false, controlEpoch });
  }
  function resume() {
    if (schedulerStopped) fail("scheduler_stopped", "A stopped scheduler simulator cannot be resumed.");
    schedulerPaused = false;
    controlEpoch += 1;
    return Object.freeze({ paused: false, stopped: false, controlEpoch });
  }
  function stop(options = {}) {
    const nowMs = readNow(options.now);
    if (schedulerStopped) return Object.freeze({ stopped: true, cancelledCount: 0, controlEpoch });
    schedulerStopped = true;
    schedulerPaused = true;
    controlEpoch += 1;
    let cancelledCount = 0;
    for (const record of records.values()) {
      if (TERMINAL.has(record.status)) continue;
      record.cancellationEpoch += 1;
      record.lease = null;
      transition(record, "cancelled", nowMs);
      cancelledCount += 1;
    }
    return Object.freeze({ stopped: true, cancelledCount, controlEpoch });
  }
  function get(taskId) {
    return snapshotRecord(getRecord(taskId));
  }
  function snapshot() {
    return freeze([...records.values()].map(snapshotRecord));
  }

  return Object.freeze({
    enqueue, claimNext, start, heartbeat, checkpoint, requeue, complete,
    cancel, pause, resume, stop, get, snapshot,
    getControlState: () => Object.freeze({ paused: schedulerPaused, stopped: schedulerStopped, controlEpoch }),
  });
}
