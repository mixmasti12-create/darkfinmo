/**
 * Isolated S3 single-shot Entity Core scheduler runner.
 *
 * This is an explicitly invoked orchestration function. It claims at most one
 * task through an injected durable adapter, re-checks current permissions,
 * reads the task payload from its existing owner-scoped store, executes one
 * bounded capability, optionally obtains an independent Risk receipt, and
 * commits completion through the same durable transaction contract.
 *
 * There is no adapter binding, application registration, worker, timer loop,
 * queue poller, recurring schedule, or production activation in this module.
 * The executor and payload loader must honour the supplied AbortSignal.
 */
import { randomUUID } from "node:crypto";
import { ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA } from "./entity-core-scheduler-worker-identity.mjs";
import {
  createEntityCoreSchedulerRiskReviewPayload,
  hashEntityCoreSchedulerRiskReviewPayload,
} from "./entity-core-scheduler-risk-review-payload.mjs";
import {
  ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
  withEntityCoreSchedulerDurableTransaction,
} from "./entity-core-scheduler-durable-adapter-contract.mjs";
import {
  ENTITY_CORE_SCHEDULER_LIMITS,
  ENTITY_CORE_SCHEDULER_STATES,
  normalizeEntityCoreScheduledWorkEnvelope,
} from "./entity-core-scheduler-simulator.mjs";

const DIGEST = /^sha256:[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIN_LEASE_MS = ENTITY_CORE_SCHEDULER_LIMITS.minLeaseDurationMs;
const MAX_LEASE_MS = ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs;

export class EntityCoreSchedulerManualRunnerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreSchedulerManualRunnerError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EntityCoreSchedulerManualRunnerError(code, message);
}

function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype) {
    fail("invalid_input", field + " must be a plain object.");
  }
  return value;
}

function requiredFunction(value, field) {
  if (typeof value !== "function") fail("invalid_input", field + " must be a function.");
  return value;
}

function requiredText(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    fail("invalid_input", field + " must contain 1 to " + maximum + " characters.");
  }
  return value.trim();
}

function canonicalUtc(value, field) {
  if (typeof value !== "string") fail("invalid_clock", field + " must be a canonical UTC timestamp.");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value) {
    fail("invalid_clock", field + " must be a canonical UTC timestamp.");
  }
  return value;
}

function positiveSafeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) fail("invalid_input", field + " must be a positive safe integer.");
  return value;
}

function nonNegativeSafeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) fail("invalid_input", field + " must be a non-negative safe integer.");
  return value;
}

function assertDigest(value, field) {
  if (typeof value !== "string" || !DIGEST.test(value)) fail("invalid_result", field + " must be a sha256 digest.");
  return value;
}

function assertRecord(record, field) {
  plainObject(record, field);
  const normalizedEnvelope = normalizeEntityCoreScheduledWorkEnvelope({
    schema: record.schema,
    schemaVersion: record.schemaVersion,
    taskId: record.taskId,
    ownerId: record.ownerId,
    rootTaskId: record.rootTaskId,
    parentTaskId: record.parentTaskId,
    conversationId: record.conversationId,
    traceId: record.traceId,
    taskVersion: record.taskVersion,
    planRevision: record.planRevision,
    agentId: record.agentId,
    supervisorAgentId: record.supervisorAgentId,
    reviewerAgentId: record.reviewerAgentId,
    requiresRiskReview: record.requiresRiskReview,
    capabilityIds: record.capabilityIds,
    permissionCeiling: record.permissionCeiling,
    toolAllowlist: record.toolAllowlist,
    executionSurface: record.executionSurface,
    privacyClass: record.privacyClass,
    modelProfileId: record.modelProfileId,
    createdAt: record.createdAt,
    notBeforeAt: record.notBeforeAt,
    deadlineAt: record.deadlineAt,
    maxAttempts: record.maxAttempts,
    idempotencyKey: record.idempotencyKey,
    payloadDigest: record.payloadDigest,
    checkpointVersion: record.checkpointVersion,
    cancellationEpoch: record.cancellationEpoch,
    priority: record.priority,
    budget: record.budget,
    evidenceRequirementIds: record.evidenceRequirementIds,
  });
  if (record.taskId !== normalizedEnvelope.taskId || record.ownerId !== normalizedEnvelope.ownerId
    || !ENTITY_CORE_SCHEDULER_STATES.includes(record.status)) {
    fail("invalid_record", field + " contains an invalid task identity or scheduler state.");
  }
  positiveSafeInteger(record.schedulerVersion, field + ".schedulerVersion");
  nonNegativeSafeInteger(record.eventSequence, field + ".eventSequence");
  nonNegativeSafeInteger(record.attempts, field + ".attempts");
  nonNegativeSafeInteger(record.fencingToken, field + ".fencingToken");
  if (record.attempts > record.maxAttempts) fail("invalid_record", field + " exceeds its attempt ceiling.");
  if (record.lease !== null && record.lease !== undefined
    && !["leased", "running", "checkpointed"].includes(record.status)) {
    fail("invalid_record", field + " retains a lease outside an active leased state.");
  }
  if (["leased", "running", "checkpointed"].includes(record.status) && !record.lease) {
    fail("invalid_record", field + " is active without its fenced lease.");
  }
  return record;
}

function assertLease(record, lease) {
  plainObject(lease, "scheduler lease");
  if (lease.taskId !== record.taskId
    || typeof lease.leaseId !== "string" || !lease.leaseId
    || !Number.isSafeInteger(lease.fencingToken) || lease.fencingToken < 1
    || !Number.isSafeInteger(lease.cancellationEpoch) || lease.cancellationEpoch < 0
    || !Number.isSafeInteger(lease.controlEpoch) || lease.controlEpoch < 0
    || !Number.isSafeInteger(lease.issuedAtMs)
    || !Number.isSafeInteger(lease.expiresAtMs)) {
    fail("invalid_claim", "The adapter returned an incomplete or mismatched lease.");
  }
  if (record.status !== "leased" || record.lease?.leaseId !== lease.leaseId
    || record.lease?.controlEpoch !== lease.controlEpoch
    || record.fencingToken !== lease.fencingToken
    || record.cancellationEpoch !== lease.cancellationEpoch) {
    fail("invalid_claim", "The claimed task record does not match its lease fencing fields.");
  }
  return lease;
}

function createFence(record, lease) {
  return Object.freeze({
    ownerId: record.ownerId,
    taskId: record.taskId,
    expectedTaskVersion: record.schedulerVersion,
    expectedState: record.status,
    leaseId: lease.leaseId,
    fencingToken: lease.fencingToken,
    cancellationEpoch: lease.cancellationEpoch,
    controlEpoch: lease.controlEpoch,
    deadlineAt: record.deadlineAt,
  });
}

function createEvent(record, eventType, occurredAt, payloadDigest, workerPrincipal) {
  return Object.freeze({
    eventId: randomUUID(),
    ownerId: record.ownerId,
    taskId: record.taskId,
    sequence: record.eventSequence + 1,
    taskVersion: record.schedulerVersion + 1,
    eventType,
    occurredAt,
    payloadDigest: assertDigest(payloadDigest, "event payload digest"),
    workerKeyId: workerPrincipal.keyId,
    workerCredentialId: workerPrincipal.credentialId,
  });
}

async function readMutationRecord(transaction, result, expectedState, ownerId, taskId) {
  if (!result || result.outcome !== "applied") return null;
  const record = result.record
    ?? await transaction.readTask({ ownerId, taskId });
  if (!record || record.ownerId !== ownerId || record.taskId !== taskId || record.status !== expectedState) {
    fail("adapter_contract_violation", "The durable adapter did not return the committed owner-scoped task state.");
  }
  return assertRecord(record, "committed task record");
}

async function updateState(adapter, record, lease, nextState, eventType, now, patch, workerPrincipal) {
  const event = createEvent(record, eventType, now, record.payloadDigest, workerPrincipal);
  return withEntityCoreSchedulerDurableTransaction(adapter, async (transaction) => {
    const mutation = await transaction.compareAndSetTaskAndAppendEvent({
      fence: createFence(record, lease),
      nextState,
      patch: Object.freeze({ ...patch }),
      event,
    });
    return readMutationRecord(transaction, mutation, nextState, record.ownerId, record.taskId);
  });
}

function validateAuthorization(decision, envelope, purpose) {
  plainObject(decision, "permission decision");
  if (decision.allowed !== true) return null;
  if (decision.ownerId !== envelope.ownerId || decision.taskId !== envelope.taskId
    || decision.purpose !== purpose) {
    fail("invalid_authorization", "The permission decision is not bound to the exact owner, task and authorization stage.");
  }
  const decisionId = requiredText(decision.decisionId, "permission decision ID", 180);
  const evidenceRef = requiredText(decision.evidenceRef, "permission evidence reference", 180);
  const checkedAt = canonicalUtc(decision.checkedAt, "permission checkedAt");
  if (!Array.isArray(decision.grantedPermissions) || !Array.isArray(decision.grantedTools)) {
    fail("invalid_authorization", "The permission decision must list the permissions and tools actually granted.");
  }
  const permissionCeiling = new Set(envelope.permissionCeiling);
  const toolAllowlist = new Set(envelope.toolAllowlist);
  const grantedPermissions = [...new Set(decision.grantedPermissions.map((value) =>
    requiredText(value, "granted permission", 120)))];
  const grantedTools = [...new Set(decision.grantedTools.map((value) =>
    requiredText(value, "granted tool", 120)))];
  if (grantedPermissions.some((value) => !permissionCeiling.has(value))
    || grantedTools.some((value) => !toolAllowlist.has(value))) {
    fail("permission_ceiling_violation", "The permission service attempted to exceed the task's permission or tool ceiling.");
  }
  return Object.freeze({
    decisionId,
    evidenceRef,
    checkedAt,
    grantedPermissions: Object.freeze(grantedPermissions),
    grantedTools: Object.freeze(grantedTools),
  });
}

function validatePayload(loaded, record) {
  plainObject(loaded, "loaded task payload");
  if (!Object.hasOwn(loaded, "payload")) fail("invalid_payload", "The owner-scoped task payload is missing.");
  const loadedDigest = assertDigest(loaded.payloadDigest, "loaded payload digest");
  if (loadedDigest !== record.payloadDigest) {
    fail("payload_digest_mismatch", "The loaded task payload does not match the pointer-only scheduler envelope.");
  }
  return loaded.payload;
}

function validateUsage(usage, budget, elapsedMs) {
  plainObject(usage, "execution usage");
  const fields = [
    ["toolInvocations", "maxToolInvocations"],
    ["networkBytes", "maxNetworkBytes"],
    ["inputBytes", "maxInputBytes"],
    ["outputBytes", "maxOutputBytes"],
    ["modelTokens", "maxModelTokens"],
  ];
  for (const [usedField, budgetField] of fields) {
    const used = nonNegativeSafeInteger(usage[usedField], "usage." + usedField);
    if (used > budget[budgetField]) {
      fail("budget_exceeded", "The task exceeded its " + usedField + " budget.");
    }
  }
  if (elapsedMs > budget.wallTimeMs) {
    fail("budget_exceeded", "The task exceeded its wall-time budget.");
  }
  return Object.freeze({
    toolInvocations: usage.toolInvocations,
    networkBytes: usage.networkBytes,
    inputBytes: usage.inputBytes,
    outputBytes: usage.outputBytes,
    modelTokens: usage.modelTokens,
    wallTimeMs: Math.ceil(elapsedMs),
  });
}

function createExecutionSignal(record, lease, now) {
  const nowMs = Date.parse(now);
  const remainingToDeadline = Date.parse(record.deadlineAt) - nowMs;
  const remainingToLease = lease.expiresAtMs - nowMs;
  const maximumDuration = Math.min(record.budget.wallTimeMs, remainingToDeadline, remainingToLease);
  if (!Number.isSafeInteger(maximumDuration) || maximumDuration < 1) {
    fail("deadline_elapsed", "The task deadline or lease has elapsed before execution.");
  }
  return AbortSignal.timeout(maximumDuration);
}

function awaitWithAbort(promise, signal) {
  if (signal.aborted) {
    return Promise.reject(new EntityCoreSchedulerManualRunnerError("budget_exceeded", "The task execution deadline elapsed."));
  }
  let onAbort;
  const aborted = new Promise((resolve, reject) => {
    onAbort = () => reject(new EntityCoreSchedulerManualRunnerError(
      "budget_exceeded",
      "The task execution deadline elapsed; the executor must stop on the supplied AbortSignal.",
    ));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  return Promise.race([Promise.resolve(promise), aborted]).finally(() => {
    signal.removeEventListener("abort", onAbort);
  });
}

function validateExecutionResult(result, record) {
  plainObject(result, "execution result");
  const deliverableDigest = assertDigest(result.deliverableDigest, "deliverable digest");
  if (!Array.isArray(result.evidenceRefs) || result.evidenceRefs.length < 1 || result.evidenceRefs.length > 40) {
    fail("missing_evidence", "Execution must return between one and forty durable evidence references.");
  }
  const evidenceRefs = [...new Set(result.evidenceRefs.map((value) => requiredText(value, "evidence reference", 180)))];
  if (!evidenceRefs.length) fail("missing_evidence", "Execution must return at least one durable evidence reference.");

  let riskReviewAttestation = null;
  if (record.agentId === "risk-auditor") {
    const attestation = plainObject(result.riskReviewAttestation, "Risk Auditor task attestation");
    if (record.requiresRiskReview !== false || record.reviewerAgentId !== null
      || attestation.status !== "passed" || attestation.reviewerAgentId !== "risk-auditor"
      || typeof attestation.reviewedTaskId !== "string" || !UUID.test(attestation.reviewedTaskId)
      || attestation.reviewedTaskId === record.taskId) {
      fail("risk_review_failed", "A Risk Auditor task must produce a passing attestation for a different canonical task.");
    }
    riskReviewAttestation = Object.freeze({
      status: "passed",
      reviewerAgentId: "risk-auditor",
      reviewedTaskId: attestation.reviewedTaskId.toLowerCase(),
      reviewedDeliverableDigest: assertDigest(
        attestation.reviewedDeliverableDigest,
        "reviewed deliverable digest",
      ),
      reviewId: requiredText(attestation.reviewId, "Risk review ID", 180),
    });
  } else if (result.riskReviewAttestation !== undefined) {
    fail("risk_review_failed", "Only the Risk Auditor execution identity may produce a review attestation.");
  }

  return Object.freeze({
    deliverableDigest,
    evidenceRefs: Object.freeze(evidenceRefs),
    ...(riskReviewAttestation ? { riskReviewAttestation } : {}),
  });
}

function validateRiskReviewTaskReference(value, record) {
  plainObject(value, "Risk Auditor task reference");
  if (value.status !== "completed"
    || typeof value.riskReviewTaskId !== "string" || !UUID.test(value.riskReviewTaskId)
    || value.riskReviewTaskId.toLowerCase() === record.taskId.toLowerCase()) {
    fail("risk_review_failed", "Risk review must complete as a separate persisted Risk Auditor task.");
  }
  return value.riskReviewTaskId.toLowerCase();
}

async function recordBlocked(adapter, record, lease, code, now, workerPrincipal) {
  const updated = await updateState(adapter, record, lease, "blocked", "task_blocked", now, {
    lease: null,
    blockedReasonCode: code,
  }, workerPrincipal);
  return updated
    ? Object.freeze({ status: "blocked", taskId: record.taskId, reasonCode: code, record: updated })
    : Object.freeze({ status: "conflict", taskId: record.taskId, reasonCode: "stale_or_conflicting_fence" });
}

async function recordFailed(adapter, record, lease, code, now, workerPrincipal) {
  const updated = await updateState(adapter, record, lease, "failed", "task_failed", now, {
    lease: null,
    failureCode: code,
  }, workerPrincipal);
  return updated
    ? Object.freeze({ status: "failed", taskId: record.taskId, reasonCode: code, record: updated })
    : Object.freeze({ status: "conflict", taskId: record.taskId, reasonCode: "stale_or_conflicting_fence" });
}

/**
 * Manually claim and process no more than one eligible scheduler item.
 *
 * The caller must supply the real durable adapter and existing owner-scoped
 * payload, permission, executor and Risk-review services. This function does
 * not create any of those services or make them available to the application.
 */
async function runOneEntityCoreScheduledWorkItem(input, workerPrincipal) {
  plainObject(input, "manual runner input");
  if (input.adapter?.schema !== ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA) {
    fail("invalid_adapter", "The manually invoked runner requires the versioned durable scheduler adapter.");
  }
  const workerId = requiredText(workerPrincipal.workerId, "authenticated worker ID", 120);
  const authorizedAgentIds = workerPrincipal.authorizedAgentIds;
  const leaseDurationMs = input.leaseDurationMs === undefined ? 30_000 : input.leaseDurationMs;
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < MIN_LEASE_MS || leaseDurationMs > MAX_LEASE_MS) {
    fail("invalid_lease_duration", "Lease duration must be between 1 second and 5 minutes.");
  }
  const now = requiredFunction(input.now, "now");
  const authorize = requiredFunction(input.authorize, "authorize");
  const loadPayload = requiredFunction(input.loadPayload, "loadPayload");
  const execute = requiredFunction(input.execute, "execute");
  const riskReview = input.riskReview === undefined ? null : requiredFunction(input.riskReview, "riskReview");
  const monotonicNow = typeof input.monotonicNow === "function" ? input.monotonicNow : () => performance.now();
  const firstNow = canonicalUtc(now(), "runner time");

  const claim = await withEntityCoreSchedulerDurableTransaction(input.adapter, async (transaction) => {
    const control = await transaction.readControlState();
    if (!control || !Number.isSafeInteger(control.controlEpoch) || control.controlEpoch < 0
      || typeof control.paused !== "boolean" || typeof control.stopped !== "boolean") {
      fail("adapter_contract_violation", "The adapter returned an invalid scheduler control state.");
    }
    if (control.paused || control.stopped) {
      return Object.freeze({
        controlState: Object.freeze({ ...control }),
        claim: null,
        idleReason: control.stopped ? "scheduler_stopped" : "scheduler_paused",
      });
    }
    const selected = await transaction.claimNextEligibleTask({
      workerId,
      now: firstNow,
      leaseDurationMs,
      expectedControlEpoch: control.controlEpoch,
      authorizedAgentIds,
      workerKeyId: workerPrincipal.keyId,
      workerCredentialId: workerPrincipal.credentialId,
    });
    if (!selected) {
      return Object.freeze({ controlState: Object.freeze({ ...control }), claim: null, idleReason: "no_eligible_task" });
    }
    const record = assertRecord(selected.record, "claimed task record");
    const lease = Object.freeze({ ...assertLease(record, selected.lease) });
    if (!authorizedAgentIds.includes(record.agentId)) {
      fail("worker_role_not_authorized", "Authenticated worker is not authorized for the claimed employee role.");
    }
    const requestedAtMs = Date.parse(firstNow);
    const maximumExpiryMs = Math.min(
      requestedAtMs + leaseDurationMs,
      Date.parse(record.deadlineAt),
    );
    if (lease.workerId !== workerId
      || lease.issuedAtMs !== requestedAtMs
      || lease.expiresAtMs <= requestedAtMs
      || lease.expiresAtMs > maximumExpiryMs) {
      fail("adapter_contract_violation", "Claim lease must belong to this runner and remain within the requested duration and task deadline.");
    }
    if (lease.controlEpoch !== control.controlEpoch) {
      fail("adapter_contract_violation", "Claim lease does not carry the transaction's current control epoch.");
    }
    return Object.freeze({
      controlState: Object.freeze({ ...control }),
      claim: Object.freeze({ record, lease }),
      idleReason: null,
    });
  });

  if (!claim.claim) {
    return Object.freeze({ status: "idle", reason: claim.idleReason, controlEpoch: claim.controlState.controlEpoch });
  }

  let record = claim.claim.record;
  const lease = claim.claim.lease;
  let phase = "permission";
  try {
    const runStartedAt = monotonicNow();
    if (!Number.isFinite(runStartedAt) || runStartedAt < 0) {
      fail("invalid_clock", "The monotonic execution clock returned an invalid value.");
    }
    const signal = createExecutionSignal(record, lease, canonicalUtc(now(), "runner time"));
    const permissionDecision = await awaitWithAbort(authorize(Object.freeze({
      ownerId: record.ownerId,
      taskId: record.taskId,
      purpose: "read_task_payload",
      agentId: record.agentId,
      capabilityIds: record.capabilityIds,
      permissionCeiling: record.permissionCeiling,
      toolAllowlist: record.toolAllowlist,
      executionSurface: record.executionSurface,
      privacyClass: record.privacyClass,
      signal,
    })), signal);
    if (!permissionDecision || permissionDecision.allowed !== true) {
      return await recordBlocked(input.adapter, record, lease, "permission_denied", canonicalUtc(now(), "runner time"), workerPrincipal);
    }
    const payloadAuthority = validateAuthorization(permissionDecision, record, "read_task_payload");
    if (!payloadAuthority) {
      return await recordBlocked(input.adapter, record, lease, "permission_denied", canonicalUtc(now(), "runner time"), workerPrincipal);
    }

    phase = "payload";
    const loadedPayload = await awaitWithAbort(loadPayload(Object.freeze({
      ownerId: record.ownerId,
      taskId: record.taskId,
      payloadDigest: record.payloadDigest,
      signal,
    })), signal);
    const payload = validatePayload(loadedPayload, record);
    const executionPermissionDecision = await awaitWithAbort(authorize(Object.freeze({
      ownerId: record.ownerId,
      taskId: record.taskId,
      purpose: "execute_task",
      agentId: record.agentId,
      capabilityIds: record.capabilityIds,
      permissionCeiling: record.permissionCeiling,
      toolAllowlist: record.toolAllowlist,
      executionSurface: record.executionSurface,
      privacyClass: record.privacyClass,
      signal,
    })), signal);
    if (!executionPermissionDecision || executionPermissionDecision.allowed !== true) {
      return await recordBlocked(input.adapter, record, lease, "permission_revoked_before_execution", canonicalUtc(now(), "runner time"), workerPrincipal);
    }
    const authority = validateAuthorization(executionPermissionDecision, record, "execute_task");
    if (!authority) {
      return await recordBlocked(input.adapter, record, lease, "permission_revoked_before_execution", canonicalUtc(now(), "runner time"), workerPrincipal);
    }

    phase = "start";
    const startedAt = canonicalUtc(now(), "runner time");
    const runningRecord = await updateState(
      input.adapter,
      record,
      lease,
      "running",
      "task_started",
      startedAt,
      { startedAt, lease },
      workerPrincipal,
    );
    if (!runningRecord) {
      return Object.freeze({ status: "conflict", taskId: record.taskId, reasonCode: "stale_or_conflicting_fence" });
    }
    record = runningRecord;

    phase = "execute";
    const executionRecord = Object.freeze({
      ...record,
      capabilityIds: Object.freeze([...record.capabilityIds]),
      permissionCeiling: Object.freeze([...record.permissionCeiling]),
      toolAllowlist: Object.freeze([...record.toolAllowlist]),
      evidenceRequirementIds: Object.freeze([...record.evidenceRequirementIds]),
      budget: Object.freeze({ ...record.budget }),
      lease: null,
    });
    const execution = await awaitWithAbort(execute(Object.freeze({
      record: executionRecord,
      payload,
      authority,
      budget: executionRecord.budget,
      signal,
    })), signal);
    if (signal.aborted) fail("budget_exceeded", "The task execution deadline elapsed.");
    const output = validateExecutionResult(execution, record);
    const completionEvidenceRefs = Object.freeze([...new Set([
      ...record.evidenceRefs,
      ...output.evidenceRefs,
      payloadAuthority.evidenceRef,
      authority.evidenceRef,
    ])]);

    let riskReviewTaskId;
    if (record.requiresRiskReview) {
      if (!riskReview) fail("risk_review_unavailable", "Required independent Risk Auditor task service is unavailable.");
      phase = "risk_review";
      const reviewPayload = createEntityCoreSchedulerRiskReviewPayload({
        reviewedTaskId: record.taskId,
        reviewedDeliverableDigest: output.deliverableDigest,
        evidenceRefs: completionEvidenceRefs,
      });
      const reviewPayloadDigest = hashEntityCoreSchedulerRiskReviewPayload(reviewPayload);
      const reviewed = await awaitWithAbort(riskReview(Object.freeze({
        ownerId: record.ownerId,
        taskId: record.taskId,
        rootTaskId: record.rootTaskId,
        parentTaskId: record.parentTaskId,
        conversationId: record.conversationId,
        traceId: record.traceId,
        agentId: record.agentId,
        capabilityIds: record.capabilityIds,
        executionSurface: record.executionSurface,
        privacyClass: record.privacyClass,
        reviewerAgentId: "risk-auditor",
        deliverableDigest: output.deliverableDigest,
        evidenceRefs: completionEvidenceRefs,
        reviewPayload,
        reviewPayloadDigest,
        signal,
      })), signal);
      riskReviewTaskId = validateRiskReviewTaskReference(reviewed, record);
    }
    if (signal.aborted) fail("budget_exceeded", "The task execution deadline elapsed.");
    const runFinishedAt = monotonicNow();
    if (!Number.isFinite(runFinishedAt) || runFinishedAt < runStartedAt) {
      fail("invalid_clock", "The monotonic execution clock moved backwards or returned an invalid value.");
    }
    const elapsedMs = runFinishedAt - runStartedAt;
    const normalizedUsage = validateUsage(execution?.usage, record.budget, elapsedMs);

    phase = "complete";
    const completionEvent = createEvent(
      record,
      "task_completed",
      canonicalUtc(now(), "runner time"),
      output.deliverableDigest,
      workerPrincipal,
    );
    const completed = await withEntityCoreSchedulerDurableTransaction(input.adapter, async (transaction) => {
      const result = await transaction.completeTaskAndAppendEvidence({
        fence: createFence(record, lease),
        deliverableDigest: output.deliverableDigest,
        evidenceRefs: completionEvidenceRefs,
        requiresRiskReview: record.requiresRiskReview,
        ...(riskReviewTaskId ? { riskReviewTaskId } : {}),
        ...(output.riskReviewAttestation ? { riskReviewAttestation: output.riskReviewAttestation } : {}),
        event: completionEvent,
      });
      return readMutationRecord(transaction, result, "completed", record.ownerId, record.taskId);
    });
    if (!completed) {
      return Object.freeze({ status: "conflict", taskId: record.taskId, reasonCode: "stale_or_conflicting_fence" });
    }
    return Object.freeze({
      status: "completed",
      taskId: record.taskId,
      record: completed,
      usage: normalizedUsage,
    });
  } catch (error) {
    const code = error instanceof EntityCoreSchedulerManualRunnerError
      ? error.code
      : error?.name === "AbortError" || error?.name === "TimeoutError"
        ? "execution_aborted"
        : "execution_failed";
    const at = canonicalUtc(now(), "runner time");
    if (phase === "permission" || phase === "payload") {
      return await recordBlocked(input.adapter, record, lease, code, at, workerPrincipal);
    }
    if (phase === "start") {
      return Object.freeze({ status: "conflict", taskId: record.taskId, reasonCode: "start_transition_not_confirmed" });
    }
    return await recordFailed(input.adapter, record, lease, code, at, workerPrincipal);
  }
}


/**
 * Bind the worker verifier at trusted server-composition time. Request input
 * contains only the signed credential; worker IDs, key IDs and role grants are
 * always derived from the verifier's active registry record.
 */
export function createEntityCoreSchedulerManualRunner(options) {
  plainObject(options, "authenticated manual runner options");
  const verifier = plainObject(options.workerIdentityVerifier, "worker identity verifier");
  if (verifier.schema !== ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA
    || typeof verifier.verify !== "function") {
    fail("invalid_worker_identity_verifier", "A versioned trusted worker identity verifier is required.");
  }

  return async function runAuthenticatedEntityCoreWorkItem(input) {
    plainObject(input, "authenticated manual runner input");
    for (const untrustedField of ["workerId", "keyId", "workerKeyId", "workerCredentialId", "authorizedAgentIds"]) {
      if (Object.hasOwn(input, untrustedField)) {
        fail("untrusted_worker_identity", "Worker identity and role fields must come only from a verified signed credential.");
      }
    }
    if (typeof input.workerCredential !== "string" || !input.workerCredential) {
      fail("worker_credential_required", "A signed one-use worker credential is required.");
    }
    const workerPrincipal = plainObject(
      await verifier.verify(input.workerCredential),
      "verified worker principal",
    );
    const workerId = requiredText(workerPrincipal.workerId, "verified worker ID", 120);
    const keyId = requiredText(workerPrincipal.keyId, "verified worker key ID", 120);
    const credentialId = workerPrincipal.credentialId;
    if (!UUID.test(credentialId ?? "")) {
      fail("invalid_worker_principal", "The verified worker credential ID must be a UUID.");
    }
    const allowedRoles = ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"];
    if (!Array.isArray(workerPrincipal.authorizedAgentIds)
      || workerPrincipal.authorizedAgentIds.length < 1
      || workerPrincipal.authorizedAgentIds.length > allowedRoles.length
      || new Set(workerPrincipal.authorizedAgentIds).size !== workerPrincipal.authorizedAgentIds.length
      || workerPrincipal.authorizedAgentIds.some(value => !allowedRoles.includes(value))) {
      fail("invalid_worker_principal", "The verified worker principal has an invalid employee-role allowlist.");
    }
    const boundPrincipal = Object.freeze({
      workerId,
      keyId,
      credentialId: credentialId.toLowerCase(),
      authorizedAgentIds: Object.freeze([...workerPrincipal.authorizedAgentIds]),
    });
    const { workerCredential, ...runnerInput } = input;
    return runOneEntityCoreScheduledWorkItem(runnerInput, boundPrincipal);
  };
}
