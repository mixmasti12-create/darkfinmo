import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
  ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_METHODS,
  ENTITY_CORE_SCHEDULER_DURABLE_ATOMICITY_REQUIREMENTS,
  ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_INVARIANTS,
  EntityCoreSchedulerDurableAdapterContractError,
  assertEntityCoreSchedulerDurableAdapter,
  assertEntityCoreSchedulerDurableTransaction,
  withEntityCoreSchedulerDurableTransaction,
} from "../src/entity-core-scheduler-durable-adapter-contract.mjs";

function transactionContext(overrides = {}) {
  const context = { isolationLevel: "serializable" };
  for (const method of ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_METHODS) {
    context[method] = async () => ({ method, applied: true });
  }
  return { ...context, ...overrides };
}
function adapter(overrides = {}) {
  return {
    schema: ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
    transaction: async (callback) => callback(transactionContext()),
    ...overrides,
  };
}

test("durable adapter contract requires a versioned transaction shell", () => {
  assert.equal(assertEntityCoreSchedulerDurableAdapter(adapter()).schema, ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA);
  assert.throws(() => assertEntityCoreSchedulerDurableAdapter(null), EntityCoreSchedulerDurableAdapterContractError);
  assert.throws(() => assertEntityCoreSchedulerDurableAdapter({ schema: "wrong", transaction() {} }), /schema\/version is unsupported/);
  assert.throws(() => assertEntityCoreSchedulerDurableAdapter({ schema: ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA }), /transaction callback/);
});

test("transaction context requires serializable isolation and the full operation surface", () => {
  assert.equal(assertEntityCoreSchedulerDurableTransaction(transactionContext()).isolationLevel, "serializable");
  assert.throws(() => assertEntityCoreSchedulerDurableTransaction(transactionContext({ isolationLevel: "read_committed" })), /serializable isolation/);
  assert.throws(() => assertEntityCoreSchedulerDurableTransaction(transactionContext({ claimNextEligibleTask: undefined })), /claimNextEligibleTask/);
});

test("transaction wrapper forwards a serializable write transaction and returns operation output", async () => {
  const expected = Object.freeze({ ok: true, taskId: "task-contract-001" });
  let observedOptions;
  let callbackCalls = 0;
  const durableAdapter = adapter({
    transaction: async (callback, options) => {
      observedOptions = options;
      callbackCalls += 1;
      return callback(transactionContext());
    },
  });
  const result = await withEntityCoreSchedulerDurableTransaction(durableAdapter, async (transaction) => {
    assert.equal(typeof transaction.insertTaskAndReserveIdempotency, "function");
    return expected;
  });
  assert.equal(result, expected);
  assert.equal(callbackCalls, 1);
  assert.deepEqual(observedOptions, { isolationLevel: "serializable", readOnly: false });
});

test("transaction wrapper refuses incomplete contexts before the operation callback runs", async () => {
  let operationCalls = 0;
  const durableAdapter = adapter({
    transaction: async (callback) => callback(transactionContext({ appendCheckpointAndTransition: undefined })),
  });
  await assert.rejects(
    withEntityCoreSchedulerDurableTransaction(durableAdapter, async () => { operationCalls += 1; }),
    /appendCheckpointAndTransition/,
  );
  assert.equal(operationCalls, 0);
});

test("transaction wrapper propagates transaction failure and never retries automatically", async () => {
  const failure = new Error("serialization conflict");
  let transactionCalls = 0;
  const durableAdapter = adapter({
    transaction: async (callback) => {
      transactionCalls += 1;
      const result = await callback(transactionContext());
      throw failure;
    },
  });
  await assert.rejects(
    withEntityCoreSchedulerDurableTransaction(durableAdapter, async () => "uncommitted"),
    (error) => error === failure,
  );
  assert.equal(transactionCalls, 1);
});

test("atomicity manifest binds enqueue, claim, checkpoint and completion writes", () => {
  const byOperation = Object.fromEntries(ENTITY_CORE_SCHEDULER_DURABLE_ATOMICITY_REQUIREMENTS.map((item) => [item.operation, item]));
  assert.deepEqual(byOperation.enqueue.atomicWrites, ["task_record", "owner_idempotency_reservation", "initial_task_event"]);
  assert.ok(byOperation.claim.atomicWrites.includes("fencing_token"));
  assert.ok(byOperation.checkpoint.atomicWrites.includes("checkpoint_digest"));
  assert.ok(byOperation.complete.atomicWrites.includes("risk_review_receipt"));
  assert.ok(byOperation.cancel.atomicWrites.includes("cancellation_epoch"));
  assert.ok(byOperation.system_control.atomicWrites.includes("control_epoch"));
});

test("durable invariants require owner isolation, fencing, append-only events and persisted independent Risk tasks", () => {
  for (const invariant of [
    "owner_scope_is_enforced_in_every_read_and_write",
    "monotonic_fencing_tokens",
    "append_only_task_events",
    "absolute_deadline_is_enforced_inside_the_transaction",
    "risk_review_requires_a_separate_persisted_risk_auditor_task",
    "risk_review_task_must_bind_exact_target_task_and_deliverable_digest",
    "risk_review_task_payload_hash_must_bind_exact_source_evidence_references",
    "risk_review_task_must_have_distinct_persisted_worker_execution",
    "terminal_states_are_immutable",
  ]) assert.ok(ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_INVARIANTS.includes(invariant));
});

test("the transaction contract carries no persistence implementation or worker activation", async () => {
  const source = await (await import("node:fs/promises")).readFile(
    new URL("../src/entity-core-scheduler-durable-adapter-contract.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /\b(?:fetch|setInterval|setTimeout|new Worker|indexedDB|localStorage)\b/);
  assert.match(source, /does not retry/i);
});
