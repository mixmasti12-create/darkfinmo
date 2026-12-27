/**
 * Read-only S4 recovery assessment and privacy-safe scheduler observations.
 *
 * This module does not mutate task state, recover leases, write telemetry,
 * connect to persistence, or start a worker. Its outputs are plans and
 * aggregates for a later durable adapter and independently commissioned
 * operational telemetry path.
 */
import {
  ENTITY_CORE_SCHEDULER_LIMITS,
  ENTITY_CORE_SCHEDULER_STATES,
  normalizeEntityCoreScheduledWorkEnvelope,
} from "./entity-core-scheduler-simulator.mjs";

export const ENTITY_CORE_SCHEDULER_RECOVERY_SCHEMA =
  "entity-core.scheduler-recovery-assessment.v1";
export const ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA =
  "entity-core.scheduler-observability.v1";
export const ENTITY_CORE_SCHEDULER_RECOVERY_ACTIONS = Object.freeze([
  "terminal_unchanged",
  "deadline_expired",
  "held_scheduler_stopped",
  "held_scheduler_paused",
  "held_not_before",
  "ready_for_normal_claim",
  "held_task_paused",
  "held_blocked",
  "lease_still_active",
  "attempt_limit_reached",
  "eligible_for_fenced_reclaim",
  "eligible_for_checkpoint_resume",
  "requires_invocation_reconciliation",
]);
export const ENTITY_CORE_SCHEDULER_OBSERVATION_EVENT_TYPES = Object.freeze([
  "task_enqueued",
  "task_claimed",
  "task_started",
  "task_checkpointed",
  "task_requeued",
  "task_completed",
  "task_failed",
  "task_blocked",
  "task_cancelled",
  "task_expired",
  "lease_expired",
  "stale_write_rejected",
  "permission_denied",
  "budget_exceeded",
  "risk_review_passed",
  "risk_review_failed",
  "recovery_started",
  "recovery_requeued",
  "recovery_blocked",
  "stop_requested",
  "stop_acknowledged",
  "queue_wait",
  "checkpoint_write",
  "recovery_duration",
  "cancellation_latency",
  "stop_latency",
  "lease_duration",
  "budget_usage",
]);

const ENVELOPE_FIELDS = Object.freeze([
  "schema", "schemaVersion", "taskId", "ownerId", "rootTaskId",
  "parentTaskId", "conversationId", "traceId", "taskVersion",
  "planRevision", "agentId", "supervisorAgentId", "reviewerAgentId",
  "requiresRiskReview", "capabilityIds", "permissionCeiling",
  "toolAllowlist", "executionSurface", "privacyClass", "modelProfileId",
  "createdAt", "notBeforeAt", "deadlineAt", "maxAttempts",
  "idempotencyKey", "payloadDigest", "checkpointVersion",
  "cancellationEpoch", "priority", "budget", "evidenceRequirementIds",
]);
const RECOVERY_RECORD_KEYS = new Set([
  ...ENVELOPE_FIELDS,
  "status", "schedulerVersion", "eventSequence", "attempts",
  "fencingToken", "controlEpoch", "checkpointRef", "checkpointDigest", "lease",
]);
const RECOVERY_LEASE_KEYS = new Set([
  "taskId", "leaseId", "workerId", "fencingToken", "cancellationEpoch",
  "controlEpoch", "issuedAtMs", "expiresAtMs",
]);
const TERMINAL = new Set(["completed", "failed", "cancelled", "expired"]);
const ACTIVE = new Set(["leased", "running", "checkpointed"]);
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AGENTS = new Set([
  "commander", "data-scout", "quant-strategist", "risk-auditor",
  "ux-intelligence", "evolution-agent",
]);
const SURFACES = new Set([
  "entity_core_web", "agent_os_cloud", "android_device", "local_agent_os",
]);
const BUDGET_KINDS = new Set([
  "wall_time_ms", "tool_invocations", "network_bytes", "input_bytes",
  "output_bytes", "model_tokens", "storage_bytes", "cpu_ms",
  "memory_bytes", "concurrency_slots",
]);
const DURATION_EVENT_TYPES = new Set([
  "queue_wait", "checkpoint_write", "recovery_duration",
  "cancellation_latency", "stop_latency", "lease_duration",
]);
const OBSERVATION_KEYS = new Set([
  "schema", "eventId", "occurredAt", "eventType", "durationMs",
  "budgetKind", "usedUnits", "limitUnits", "priority", "agentId",
  "executionSurface", "result",
]);

export class EntityCoreSchedulerRecoveryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreSchedulerRecoveryError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EntityCoreSchedulerRecoveryError(code, message);
}

function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype) {
    fail("invalid_input", field + " must be a plain object.");
  }
  return value;
}

function exactKeys(value, allowed, field) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail("unsupported_field", field + " contains an unsupported field: " + key + ".");
  }
}

function text(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    fail("invalid_input", field + " must contain 1 to " + maximum + " characters.");
  }
  return value.trim();
}

function nonNegativeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail("invalid_input", field + " must be a non-negative safe integer.");
  }
  return value;
}

function positiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) {
    fail("invalid_input", field + " must be a positive safe integer.");
  }
  return value;
}

function canonicalUtc(value, field) {
  if (typeof value !== "string") fail("invalid_clock", field + " must be a canonical UTC timestamp.");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value) {
    fail("invalid_clock", field + " must be a canonical UTC timestamp.");
  }
  return value;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function validOwnerId(value) {
  if (typeof value !== "string" || !UUID.test(value)) {
    fail("invalid_owner_scope", "ownerId must be a UUID scope.");
  }
  return value.toLowerCase();
}

function normalizeControlState(input) {
  plainObject(input, "controlState");
  exactKeys(input, new Set(["controlEpoch", "paused", "stopped"]), "controlState");
  const controlEpoch = nonNegativeInteger(input.controlEpoch, "controlState.controlEpoch");
  if (typeof input.paused !== "boolean" || typeof input.stopped !== "boolean") {
    fail("invalid_control_state", "Scheduler paused and stopped flags must be booleans.");
  }
  if (input.stopped && !input.paused) {
    fail("invalid_control_state", "A stopped scheduler must also be paused.");
  }
  return Object.freeze({ controlEpoch, paused: input.paused, stopped: input.stopped });
}

function normalizeRecoveryRecord(input, ownerId) {
  plainObject(input, "recovery candidate");
  exactKeys(input, RECOVERY_RECORD_KEYS, "recovery candidate");
  const envelope = Object.fromEntries(ENVELOPE_FIELDS.map((field) => [field, input[field]]));
  const normalized = normalizeEntityCoreScheduledWorkEnvelope(envelope);
  if (normalized.ownerId !== ownerId) {
    fail("owner_scope_mismatch", "A recovery candidate escaped the requested owner scope.");
  }
  if (!ENTITY_CORE_SCHEDULER_STATES.includes(input.status)) {
    fail("invalid_record", "Recovery candidate has an unsupported scheduler state.");
  }
  const schedulerVersion = positiveInteger(input.schedulerVersion, "schedulerVersion");
  const eventSequence = nonNegativeInteger(input.eventSequence, "eventSequence");
  const attempts = nonNegativeInteger(input.attempts, "attempts");
  const fencingToken = nonNegativeInteger(input.fencingToken, "fencingToken");
  const controlEpoch = nonNegativeInteger(input.controlEpoch, "record.controlEpoch");
  if (attempts > normalized.maxAttempts) fail("invalid_record", "Recovery candidate exceeds its maximum attempt count.");
  if (controlEpoch > Number.MAX_SAFE_INTEGER) fail("invalid_record", "Recovery candidate control epoch is invalid.");

  const checkpointRef = input.checkpointRef === null || input.checkpointRef === undefined
    ? null : text(input.checkpointRef, "checkpointRef", 180);
  const checkpointDigest = input.checkpointDigest === null || input.checkpointDigest === undefined
    ? null : input.checkpointDigest;
  if (normalized.checkpointVersion === 0) {
    if (checkpointRef !== null || checkpointDigest !== null) {
      fail("invalid_checkpoint", "A task without checkpoint history cannot carry a checkpoint pointer or digest.");
    }
  } else if (!checkpointRef || typeof checkpointDigest !== "string" || !DIGEST.test(checkpointDigest)) {
    fail("invalid_checkpoint", "A versioned checkpoint requires a bounded reference and SHA-256 digest.");
  }
  if (input.status === "checkpointed" && normalized.checkpointVersion < 1) {
    fail("invalid_checkpoint", "A checkpointed task requires a versioned, digest-bound checkpoint pointer.");
  }

  let lease = null;
  if (ACTIVE.has(input.status)) {
    plainObject(input.lease, "active task lease");
    exactKeys(input.lease, RECOVERY_LEASE_KEYS, "active task lease");
    lease = input.lease;
    if (lease.taskId !== normalized.taskId
      || typeof lease.leaseId !== "string" || !lease.leaseId.trim()
      || typeof lease.workerId !== "string" || !lease.workerId.trim() || lease.workerId.length > 120
      || lease.leaseId.length > 180
      || !Number.isSafeInteger(lease.fencingToken) || lease.fencingToken < 1
      || !Number.isSafeInteger(lease.cancellationEpoch) || lease.cancellationEpoch < 0
      || !Number.isSafeInteger(lease.controlEpoch) || lease.controlEpoch < 0
      || !Number.isSafeInteger(lease.issuedAtMs) || lease.issuedAtMs < 0
      || !Number.isSafeInteger(lease.expiresAtMs) || lease.expiresAtMs <= lease.issuedAtMs
      || lease.fencingToken !== fencingToken
      || lease.cancellationEpoch !== normalized.cancellationEpoch
      || lease.controlEpoch !== controlEpoch
      || lease.expiresAtMs > Date.parse(normalized.deadlineAt)
      || lease.expiresAtMs - lease.issuedAtMs > ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs) {
      fail("invalid_lease", "Active task lease identity, fencing, epoch or time bounds do not match the task.");
    }
    if (lease.issuedAtMs < Date.parse(normalized.createdAt)) {
      fail("invalid_lease", "Lease issue time precedes task creation.");
    }
  } else if (input.lease !== null && input.lease !== undefined) {
    fail("invalid_lease", "A non-active task cannot retain an execution lease.");
  }

  return Object.freeze({
    envelope: normalized,
    status: input.status,
    schedulerVersion,
    eventSequence,
    attempts,
    fencingToken,
    controlEpoch,
    checkpointRef,
    checkpointDigest,
    lease: lease ? Object.freeze({ ...lease }) : null,
  });
}

/**
 * Assess owner-scoped recovery candidates without changing durable state.
 * The next claimant must perform the actual transaction and increment the
 * fencing token; this function never requeues or revokes a lease.
 */
export function buildEntityCoreSchedulerRecoveryPlan(input) {
  plainObject(input, "recovery plan input");
  exactKeys(input, new Set(["ownerId", "now", "controlState", "records"]), "recovery plan input");
  const ownerId = validOwnerId(input.ownerId);
  const now = canonicalUtc(input.now, "now");
  const nowMs = Date.parse(now);
  const controlState = normalizeControlState(input.controlState);
  if (!Array.isArray(input.records) || input.records.length > 1_000) {
    fail("invalid_input", "records must be an array containing no more than 1,000 candidates.");
  }

  const seen = new Set();
  const items = input.records.map((candidate) => {
    const record = normalizeRecoveryRecord(candidate, ownerId);
    if (record.controlEpoch > controlState.controlEpoch) {
      fail("invalid_control_epoch", "A task record cannot reference a future scheduler control epoch.");
    }
    if (record.lease && record.lease.issuedAtMs > nowMs) {
      fail("invalid_lease", "A recovery lease cannot be issued in the future.");
    }
    const taskId = record.envelope.taskId;
    if (seen.has(taskId)) fail("duplicate_task", "Recovery input contains the same task more than once.");
    seen.add(taskId);

    const staleControlLease = ACTIVE.has(record.status)
      && record.controlEpoch < controlState.controlEpoch;
    const leaseExpired = ACTIVE.has(record.status) && record.lease.expiresAtMs <= nowMs;
    let action;
    if (TERMINAL.has(record.status)) action = "terminal_unchanged";
    // A running task may have performed an external side effect before its
    // worker stopped. Expiry, a control-epoch change or system stop makes its
    // lease stale, but the invocation still needs reconciliation before retry.
    else if (record.status === "running"
      && (leaseExpired || staleControlLease || controlState.stopped)) {
      action = "requires_invocation_reconciliation";
    } else if (nowMs >= Date.parse(record.envelope.deadlineAt)) action = "deadline_expired";
    else if (controlState.stopped) action = "held_scheduler_stopped";
    else if (controlState.paused) action = "held_scheduler_paused";
    else if (record.status === "running") action = "lease_still_active";
    // A restored or externally persisted queue row at its attempt ceiling must
    // never be advertised as claimable, even if normal simulator transitions
    // would ordinarily prevent this state from being created.
    else if (record.status === "queued" && record.attempts >= record.envelope.maxAttempts) {
      action = "attempt_limit_reached";
    } else if (record.status === "queued"
      && Date.parse(record.envelope.notBeforeAt) > nowMs) action = "held_not_before";
    else if (record.status === "queued") action = "ready_for_normal_claim";
    else if (record.status === "paused") action = "held_task_paused";
    else if (record.status === "blocked") action = "held_blocked";
    else if (record.lease.expiresAtMs > nowMs && !staleControlLease) action = "lease_still_active";
    // A stale epoch requires fencing, but it does not reset the attempt ceiling.
    // Once fenced, an exhausted task must stop rather than receive another claim.
    else if (record.attempts >= record.envelope.maxAttempts) action = "attempt_limit_reached";
    else if (record.status === "leased") action = "eligible_for_fenced_reclaim";
    else if (record.status === "checkpointed") action = "eligible_for_checkpoint_resume";
    else action = "requires_invocation_reconciliation";

    const mustFence = ACTIVE.has(record.status)
      && (staleControlLease || leaseExpired || controlState.stopped);
    return Object.freeze({
      taskId,
      status: record.status,
      action,
      reasonCode: action,
      expectedSchedulerVersion: record.schedulerVersion,
      observedFencingToken: record.fencingToken,
      checkpointVersion: record.envelope.checkpointVersion,
      mustIncrementFencingToken: mustFence,
      requiresFreshPermissionCheck: mustFence,
      requiresInvocationReconciliation: action === "requires_invocation_reconciliation",
    });
  });

  const counts = Object.fromEntries(ENTITY_CORE_SCHEDULER_RECOVERY_ACTIONS.map((action) => [action, 0]));
  for (const item of items) counts[item.action] += 1;
  const priority = new Map(ENTITY_CORE_SCHEDULER_RECOVERY_ACTIONS.map((action, index) => [action, index]));
  items.sort((left, right) => priority.get(left.action) - priority.get(right.action)
    || left.taskId.localeCompare(right.taskId));

  return deepFreeze({
    schema: ENTITY_CORE_SCHEDULER_RECOVERY_SCHEMA,
    ownerScopeBound: true,
    assessedAt: now,
    controlEpoch: controlState.controlEpoch,
    schedulerPaused: controlState.paused,
    schedulerStopped: controlState.stopped,
    candidateCount: items.length,
    counts,
    items,
    mutationsPerformed: false,
  });
}

function normalizeObservationEvent(input) {
  plainObject(input, "observation event");
  exactKeys(input, OBSERVATION_KEYS, "observation event");
  if (input.schema !== ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA) {
    fail("unsupported_schema", "Observation event schema/version is unsupported.");
  }
  if (typeof input.eventId !== "string" || !UUID.test(input.eventId)) {
    fail("invalid_event", "Observation eventId must be a UUID.");
  }
  const occurredAt = canonicalUtc(input.occurredAt, "occurredAt");
  if (!ENTITY_CORE_SCHEDULER_OBSERVATION_EVENT_TYPES.includes(input.eventType)) {
    fail("invalid_event", "Observation eventType is not allowlisted.");
  }
  const event = {
    schema: ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA,
    eventId: input.eventId.toLowerCase(),
    occurredAt,
    eventType: input.eventType,
  };

  if (DURATION_EVENT_TYPES.has(input.eventType)) {
    const durationMs = nonNegativeInteger(input.durationMs, "durationMs");
    if (durationMs > 86_400_000) fail("invalid_event", "durationMs exceeds the 24-hour measurement ceiling.");
    event.durationMs = durationMs;
  } else if (input.durationMs !== undefined) {
    fail("invalid_event", "durationMs is not valid for this event type.");
  }

  if (input.eventType === "budget_usage") {
    if (!BUDGET_KINDS.has(input.budgetKind)) fail("invalid_budget", "budgetKind is not allowlisted.");
    const usedUnits = nonNegativeInteger(input.usedUnits, "usedUnits");
    const limitUnits = positiveInteger(input.limitUnits, "limitUnits");
    event.budgetKind = input.budgetKind;
    event.usedUnits = usedUnits;
    event.limitUnits = limitUnits;
  } else if (input.budgetKind !== undefined || input.usedUnits !== undefined || input.limitUnits !== undefined) {
    fail("invalid_budget", "Budget usage fields are valid only on budget_usage events.");
  }

  if (input.priority !== undefined) {
    if (input.eventType !== "queue_wait" || !Number.isSafeInteger(input.priority)
      || input.priority < 1 || input.priority > 5) {
      fail("invalid_event", "priority is valid only for queue_wait events and must be between 1 and 5.");
    }
    event.priority = input.priority;
  }
  if (input.agentId !== undefined) {
    if (!AGENTS.has(input.agentId)) fail("invalid_event", "agentId is not an allowlisted DarkFinMo role.");
    event.agentId = input.agentId;
  }
  if (input.executionSurface !== undefined) {
    if (!SURFACES.has(input.executionSurface)) fail("invalid_event", "executionSurface is not allowlisted.");
    event.executionSurface = input.executionSurface;
  }
  if (input.result !== undefined) {
    const allowedResults = new Set(["requeued", "blocked", "deferred", "restored", "failed"]);
    if (input.eventType !== "recovery_duration" || !allowedResults.has(input.result)) {
      fail("invalid_event", "result is valid only for recovery_duration events and must be an allowlisted outcome.");
    }
    event.result = input.result;
  }
  return deepFreeze(event);
}

function summarizeDurations(values) {
  if (!values.length) return Object.freeze({ sampleCount: 0, minMs: null, maxMs: null, meanMs: null, p50Ms: null, p95Ms: null });
  const sorted = [...values].sort((left, right) => left - right);
  const percentile = (p) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
  const rounded = (value) => Math.round(value * 100) / 100;
  return Object.freeze({
    sampleCount: sorted.length,
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
    meanMs: rounded(sorted.reduce((sum, value) => sum + value, 0) / sorted.length),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  });
}

/**
 * Aggregate strictly allowlisted events. No task/owner IDs, payloads, prompts,
 * credentials, free-form labels or raw log fields are accepted or returned.
 */
export function summarizeEntityCoreSchedulerObservations(events) {
  if (!Array.isArray(events) || events.length > 10_000) {
    fail("invalid_input", "events must be an array containing no more than 10,000 entries.");
  }
  const seen = new Set();
  const normalized = events.map(normalizeObservationEvent);
  for (const event of normalized) {
    if (seen.has(event.eventId)) fail("duplicate_event", "Observation input contains a duplicate eventId.");
    seen.add(event.eventId);
  }

  const countsByType = Object.fromEntries(
    ENTITY_CORE_SCHEDULER_OBSERVATION_EVENT_TYPES.map((eventType) => [eventType, 0]),
  );
  const durations = new Map();
  const queueWaitByPriority = new Map();
  const budgetUsage = new Map();
  for (const event of normalized) {
    countsByType[event.eventType] += 1;
    if (DURATION_EVENT_TYPES.has(event.eventType)) {
      const samples = durations.get(event.eventType) ?? [];
      samples.push(event.durationMs);
      durations.set(event.eventType, samples);
    }
    if (event.eventType === "queue_wait") {
      const priority = String(event.priority ?? "unclassified");
      const samples = queueWaitByPriority.get(priority) ?? [];
      samples.push(event.durationMs);
      queueWaitByPriority.set(priority, samples);
    }
    if (event.eventType === "budget_usage") {
      const current = budgetUsage.get(event.budgetKind) ?? [];
      current.push({ usedUnits: event.usedUnits, limitUnits: event.limitUnits });
      budgetUsage.set(event.budgetKind, current);
    }
  }

  const durationStats = Object.fromEntries(
    [...durations.entries()].sort(([left], [right]) => left.localeCompare(right))
      .map(([eventType, values]) => [eventType, summarizeDurations(values)]),
  );
  const fairnessStats = Object.fromEntries(
    [...queueWaitByPriority.entries()].sort(([left], [right]) => left.localeCompare(right))
      .map(([priority, values]) => [priority, summarizeDurations(values)]),
  );
  const budgetUtilizationByKind = Object.fromEntries(
    [...budgetUsage.entries()].sort(([left], [right]) => left.localeCompare(right))
      .map(([kind, samples]) => {
        const percentages = samples.map(({ usedUnits, limitUnits }) => (usedUnits / limitUnits) * 100);
        return [kind, Object.freeze({
          sampleCount: samples.length,
          meanPercent: Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length * 100) / 100,
          maxPercent: Math.round(Math.max(...percentages) * 100) / 100,
          overBudgetCount: samples.filter((sample) => sample.usedUnits > sample.limitUnits).length,
        })];
      }),
  );
  const timestamps = normalized.map((event) => event.occurredAt).sort();
  return deepFreeze({
    schema: ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA,
    eventCount: normalized.length,
    countsByType,
    durationStats,
    queueWaitByPriority: fairnessStats,
    budgetUtilizationByKind,
    observationWindow: Object.freeze({
      startedAt: timestamps[0] ?? null,
      endedAt: timestamps[timestamps.length - 1] ?? null,
    }),
    privacy: "allowlisted_aggregate_only_no_owner_or_task_identifiers",
    durableTelemetryConfigured: false,
  });
}
