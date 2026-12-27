/**
 * Connect the pure S4 recovery classifier to the durable PostgreSQL read path.
 *
 * All reads run inside a SERIALIZABLE READ ONLY database transaction. The
 * callback receives no mutation methods; this module never claims, requeues,
 * fences, checkpoints, cancels, or otherwise changes task state.
 */
import {
  withEntityCoreSchedulerDurableReadTransaction,
} from "./entity-core-scheduler-durable-adapter-contract.mjs";
import {
  buildEntityCoreSchedulerRecoveryPlan,
} from "./entity-core-scheduler-recovery-observability.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1_000;
const INPUT_KEYS = new Set(["adapter", "ownerId", "now", "limit", "afterTaskId"]);
const RECOVERY_ENVELOPE_FIELDS = Object.freeze([
  "schema", "schemaVersion", "taskId", "ownerId", "rootTaskId",
  "parentTaskId", "conversationId", "traceId", "taskVersion",
  "planRevision", "agentId", "supervisorAgentId", "reviewerAgentId",
  "requiresRiskReview", "capabilityIds", "permissionCeiling",
  "toolAllowlist", "executionSurface", "privacyClass", "modelProfileId",
  "createdAt", "notBeforeAt", "deadlineAt", "maxAttempts",
  "idempotencyKey", "payloadDigest", "checkpointVersion",
  "cancellationEpoch", "priority", "budget", "evidenceRequirementIds",
]);
const RECOVERY_STATE_FIELDS = Object.freeze([
  "status", "schedulerVersion", "eventSequence", "attempts",
  "fencingToken", "controlEpoch", "checkpointRef", "checkpointDigest", "lease",
]);

function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(field + " must be a plain object.");
  }
  return value;
}

function validateInput(input) {
  plainObject(input, "PostgreSQL recovery assessment input");
  for (const key of Object.keys(input)) {
    if (!INPUT_KEYS.has(key)) throw new TypeError("Unsupported recovery assessment field: " + key + ".");
  }
  if (typeof input.ownerId !== "string" || !UUID.test(input.ownerId)) {
    throw new TypeError("ownerId must be an authenticated owner UUID.");
  }
  if (typeof input.now !== "string" || !Number.isFinite(Date.parse(input.now))
    || new Date(Date.parse(input.now)).toISOString() !== input.now) {
    throw new TypeError("now must be a canonical UTC timestamp.");
  }
  const limit = input.limit === undefined ? DEFAULT_LIMIT : input.limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new RangeError("Recovery assessment limit must be between 1 and 1,000.");
  }
  const afterTaskId = input.afterTaskId ?? null;
  if (afterTaskId !== null && (typeof afterTaskId !== "string" || !UUID.test(afterTaskId))) {
    throw new TypeError("afterTaskId must be null or a task UUID.");
  }
  if (!input.adapter || typeof input.adapter !== "object") {
    throw new TypeError("A durable PostgreSQL scheduler adapter is required.");
  }
  return { adapter: input.adapter, ownerId: input.ownerId.toLowerCase(), now: input.now, limit, afterTaskId };
}

function projectRecoveryCandidate(record) {
  plainObject(record, "durable recovery candidate");
  const fields = [...RECOVERY_ENVELOPE_FIELDS, ...RECOVERY_STATE_FIELDS];
  return Object.fromEntries(fields.map((field) => [field, record[field]]));
}

/**
 * Read the owner's current scheduler control epoch and bounded recovery
 * candidates, then produce a pure assessment. The durable adapter must bind
 * its transaction to the authenticated owner; the adapter also enforces that
 * the supplied ownerId matches that trusted session.
 */
export async function assessEntityCorePostgresSchedulerRecovery(input) {
  const normalized = validateInput(input);
  return withEntityCoreSchedulerDurableReadTransaction(normalized.adapter, async (transaction) => {
    const controlState = await transaction.readControlState();
    const records = await transaction.listRecoverableTasks({
      ownerId: normalized.ownerId,
      now: normalized.now,
      limit: normalized.limit,
      afterTaskId: normalized.afterTaskId,
    });
    // The recovery classifier validates the full owner/task envelope, lease,
    // checkpoint digest, fencing token and top-level control epoch. In
    // particular, never infer a missing record control epoch from its lease.
    const recoveryCandidates = records.map(projectRecoveryCandidate);
    return buildEntityCoreSchedulerRecoveryPlan({
      ownerId: normalized.ownerId,
      now: normalized.now,
      controlState,
      records: recoveryCandidates,
    });
  });
}
