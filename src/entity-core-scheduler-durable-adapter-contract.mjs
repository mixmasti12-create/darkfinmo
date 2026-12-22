/**
 * Database-agnostic S2 transaction boundary for the Entity Core scheduler.
 *
 * This file describes the operations a future durable adapter must expose.
 * It contains no database client, schema, migration, worker, queue poller,
 * background timer or production adapter.
 */
export const ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA =
  "entity-core.scheduler-durable-adapter.v1";

export const ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_METHODS = Object.freeze([
  "readTask",
  "readTaskEvents",
  "insertTaskAndReserveIdempotency",
  "claimNextEligibleTask",
  "compareAndSetTaskAndAppendEvent",
  "appendCheckpointAndTransition",
  "completeTaskAndAppendEvidence",
  "cancelOwnerTaskAndAppendEvent",
  "readControlState",
  "compareAndSetControlState",
  "listRecoverableTasks",
]);

export const ENTITY_CORE_SCHEDULER_DURABLE_ATOMICITY_REQUIREMENTS = Object.freeze([
  Object.freeze({
    operation: "enqueue",
    atomicWrites: Object.freeze(["task_record", "owner_idempotency_reservation", "initial_task_event"]),
    invariant: "The owner-scoped idempotency reservation and task record either both commit or neither commits.",
  }),
  Object.freeze({
    operation: "claim",
    atomicWrites: Object.freeze(["lease", "fencing_token", "cancellation_epoch_snapshot", "task_state", "task_event"]),
    invariant: "Only one claimant receives a valid lease for a task version; the fencing token increments in the same transaction.",
  }),
  Object.freeze({
    operation: "compare_and_set",
    atomicWrites: Object.freeze(["task_record", "task_version", "task_event"]),
    invariant: "Owner scope, expected task version, state, lease ID, fencing token, cancellation epoch, control epoch and deadline are checked before the write.",
  }),
  Object.freeze({
    operation: "checkpoint",
    atomicWrites: Object.freeze(["checkpoint_reference", "checkpoint_digest", "checkpoint_version", "task_state", "task_event"]),
    invariant: "The checkpoint reference/digest and state transition commit together; a failed transition leaves the previous checkpoint authoritative.",
  }),
  Object.freeze({
    operation: "complete",
    atomicWrites: Object.freeze(["deliverable_digest", "evidence_references", "risk_review_receipt", "terminal_task_state", "task_event"]),
    invariant: "Completion requires non-empty evidence and, when configured, a separately leased and completed Risk Auditor task in the same owner task tree, with a persisted attestation and canonical review-task payload hash bound to the exact target task, deliverable digest and evidence-reference set.",
  }),
  Object.freeze({
    operation: "cancel",
    atomicWrites: Object.freeze(["cancellation_epoch", "lease_revocation", "terminal_task_state", "task_event"]),
    invariant: "Only the owning principal can cancel; cancellation fences the current lease and cannot reopen a terminal task.",
  }),
  Object.freeze({
    operation: "system_control",
    atomicWrites: Object.freeze(["control_epoch", "paused_state", "stopped_state", "control_event"]),
    invariant: "Pause/stop state and the monotonic control epoch commit together; claims must read the latest epoch in their claim transaction.",
  }),
]);

export const ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_INVARIANTS = Object.freeze([
  "serializable_transaction_isolation",
  "owner_scope_is_enforced_in_every_read_and_write",
  "task_version_compare_and_set",
  "monotonic_fencing_tokens",
  "monotonic_cancellation_epochs",
  "monotonic_control_epoch",
  "append_only_task_events",
  "owner_scoped_idempotency",
  "absolute_deadline_is_enforced_inside_the_transaction",
  "checkpoint_and_state_transition_are_atomic",
  "risk_review_requires_a_separate_persisted_risk_auditor_task",
  "risk_review_task_must_bind_exact_target_task_and_deliverable_digest",
  "risk_review_task_payload_hash_must_bind_exact_source_evidence_references",
  "risk_review_task_must_have_distinct_persisted_worker_execution",
  "worker_claims_require_a_valid_short_lived_single_use_signed_identity",
  "worker_task_claims_are_limited_to_registry_authorized_employee_roles",
  "worker_execution_events_bind_the_verified_key_and_one_use_credential",
  "stale_lease_writes_are_rejected",
  "terminal_states_are_immutable",
  "no_raw_credentials_or_private_prompts_in_task_envelopes",
  "transaction_conflicts_are_reported_without_partial_commit",
]);

export class EntityCoreSchedulerDurableAdapterContractError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreSchedulerDurableAdapterContractError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EntityCoreSchedulerDurableAdapterContractError(code, message);
}

function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("invalid_adapter", field + " must be an object.");
  }
  return value;
}

/**
 * Validate the minimum adapter shell. This checks shape only; it does not
 * prove that the underlying database actually provides serializable isolation.
 */
export function assertEntityCoreSchedulerDurableAdapter(adapter) {
  plainObject(adapter, "durable adapter");
  if (adapter.schema !== ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA) {
    fail("unsupported_schema", "The durable adapter schema/version is unsupported.");
  }
  if (typeof adapter.transaction !== "function") {
    fail("missing_transaction", "The durable adapter must expose a transaction callback.");
  }
  return adapter;
}

/**
 * Validate the operation surface available inside one transaction.
 * All mutating operations must be performed through this transaction object.
 */
export function assertEntityCoreSchedulerDurableTransaction(transaction) {
  plainObject(transaction, "transaction context");
  if (transaction.isolationLevel !== "serializable" || transaction.readOnly !== false) {
    fail("insufficient_isolation", "Scheduler durable writes require a serializable read/write transaction.");
  }
  for (const method of ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_METHODS) {
    if (typeof transaction[method] !== "function") {
      fail("missing_transaction_operation", "Transaction context is missing required operation: " + method + ".");
    }
  }
  return transaction;
}

const DURABLE_READ_METHODS = Object.freeze([
  "readTask",
  "readTaskEvents",
  "readControlState",
  "listRecoverableTasks",
]);

/**
 * Validate and narrow a database-enforced, serializable READ ONLY transaction.
 * Mutating methods are intentionally not exposed to the callback.
 */
export function assertEntityCoreSchedulerDurableReadTransaction(transaction) {
  plainObject(transaction, "read-only transaction context");
  if (transaction.isolationLevel !== "serializable" || transaction.readOnly !== true) {
    fail("insufficient_isolation", "Scheduler recovery reads require a serializable READ ONLY transaction.");
  }
  for (const method of DURABLE_READ_METHODS) {
    if (typeof transaction[method] !== "function") {
      fail("missing_transaction_operation", "Read-only transaction context is missing operation: " + method + ".");
    }
  }
  return Object.freeze({
    isolationLevel: "serializable",
    readOnly: true,
    readTask: transaction.readTask.bind(transaction),
    readTaskEvents: transaction.readTaskEvents.bind(transaction),
    readControlState: transaction.readControlState.bind(transaction),
    listRecoverableTasks: transaction.listRecoverableTasks.bind(transaction),
  });
}

/**
 * Run one complete scheduler operation in a serializable adapter transaction.
 *
 * This wrapper deliberately does not retry. A caller may retry the entire
 * transaction only after classifying a serialization conflict and confirming
 * that no external side effect escaped the transaction.
 */
export async function withEntityCoreSchedulerDurableTransaction(adapter, operation) {
  const durableAdapter = assertEntityCoreSchedulerDurableAdapter(adapter);
  if (typeof operation !== "function") {
    fail("invalid_operation", "A scheduler transaction operation callback is required.");
  }
  return durableAdapter.transaction(
    async (transaction) => operation(assertEntityCoreSchedulerDurableTransaction(transaction)),
    Object.freeze({ isolationLevel: "serializable", readOnly: false }),
  );
}

/**
 * Run scheduler recovery/observability reads in a database-enforced
 * serializable READ ONLY transaction. The callback receives only read methods.
 */
export async function withEntityCoreSchedulerDurableReadTransaction(adapter, operation) {
  const durableAdapter = assertEntityCoreSchedulerDurableAdapter(adapter);
  if (typeof operation !== "function") {
    fail("invalid_operation", "A scheduler read transaction operation callback is required.");
  }
  return durableAdapter.transaction(
    async (transaction) => operation(assertEntityCoreSchedulerDurableReadTransaction(transaction)),
    Object.freeze({ isolationLevel: "serializable", readOnly: true }),
  );
}
