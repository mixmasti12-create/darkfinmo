import assert from "node:assert/strict";
import test from "node:test";
import {
  ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
} from "../src/entity-core-scheduler-durable-adapter-contract.mjs";
import {
  assessEntityCorePostgresSchedulerRecovery,
} from "../src/entity-core-scheduler-postgres-recovery.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const TASK_LEASED = "22222222-2222-4222-8222-222222222222";
const TASK_RUNNING = "33333333-3333-4333-8333-333333333333";
const NOW = "2026-12-22T00:30:00.000Z";
const DIGEST = "sha256:" + "a".repeat(64);
const ISSUED_AT = Date.parse("2026-12-22T00:01:00.000Z");
const EXPIRED_AT = Date.parse("2026-12-22T00:02:00.000Z");

function durableRecord(taskId, status) {
  return {
    schema: "entity-core.scheduler-work-envelope.v1",
    schemaVersion: 1,
    taskId,
    ownerId: OWNER,
    rootTaskId: taskId,
    parentTaskId: null,
    conversationId: "scheduler-postgres-recovery-test",
    traceId: "trace-" + taskId,
    taskVersion: 1,
    planRevision: 1,
    agentId: "data-scout",
    supervisorAgentId: "commander",
    reviewerAgentId: "risk-auditor",
    requiresRiskReview: true,
    capabilityIds: ["general.public-web-research"],
    permissionCeiling: ["public.search.read"],
    toolAllowlist: ["public-search"],
    executionSurface: "entity_core_web",
    privacyClass: "owner_private",
    modelProfileId: null,
    createdAt: "2026-12-22T00:00:00.000Z",
    notBeforeAt: "2026-12-22T00:00:00.000Z",
    deadlineAt: "2026-12-22T02:00:00.000Z",
    maxAttempts: 3,
    idempotencyKey: status === "leased"
      ? "44444444-4444-4444-8444-444444444444"
      : "55555555-5555-4555-8555-555555555555",
    payloadDigest: DIGEST,
    checkpointVersion: 0,
    cancellationEpoch: 0,
    priority: 2,
    budget: {
      wallTimeMs: 60_000,
      maxToolInvocations: 4,
      maxNetworkBytes: 1_000_000,
      maxInputBytes: 16_000,
      maxOutputBytes: 32_000,
      maxModelTokens: 2_000,
    },
    evidenceRequirementIds: ["source-capture"],
    status,
    schedulerVersion: 4,
    eventSequence: 5,
    attempts: 1,
    fencingToken: 7,
    controlEpoch: 0,
    checkpointRef: null,
    checkpointDigest: null,
    lease: {
      taskId,
      workerId: "worker-" + status,
      leaseId: status === "leased"
        ? "66666666-6666-4666-8666-666666666666"
        : "77777777-7777-4777-8777-777777777777",
      fencingToken: 7,
      cancellationEpoch: 0,
      controlEpoch: 0,
      issuedAtMs: ISSUED_AT,
      expiresAtMs: EXPIRED_AT,
    },
    queuedAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T00:02:00.000Z",
    terminalAt: null,
    evidenceRefs: ["evidence://must-not-enter-recovery-classifier"],
    riskReviewReceipt: null,
  };
}

function makeAdapter(records, controlState = { controlEpoch: 1, paused: false, stopped: false }) {
  const calls = [];
  const forbiddenWrite = async () => {
    calls.push("forbidden_write");
    throw new Error("A recovery assessment attempted a mutation.");
  };
  const adapter = {
    schema: ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA,
    async transaction(callback, options) {
      calls.push({ transactionOptions: options });
      const transaction = {
        isolationLevel: "serializable",
        readOnly: options.readOnly,
        async readTask() { calls.push("readTask"); return null; },
        async readTaskEvents() { calls.push("readTaskEvents"); return []; },
        async readControlState() { calls.push("readControlState"); return controlState; },
        async listRecoverableTasks(query) {
          calls.push({ listRecoverableTasks: query });
          return records;
        },
        insertTaskAndReserveIdempotency: forbiddenWrite,
        claimNextEligibleTask: forbiddenWrite,
        compareAndSetTaskAndAppendEvent: forbiddenWrite,
        appendCheckpointAndTransition: forbiddenWrite,
        completeTaskAndAppendEvidence: forbiddenWrite,
        cancelOwnerTaskAndAppendEvent: forbiddenWrite,
        compareAndSetControlState: forbiddenWrite,
      };
      return callback(transaction);
    },
  };
  return { adapter, calls };
}

test("PostgreSQL recovery assessment uses scoped durable reads and distinguishes reclaim from invocation reconciliation", async () => {
  const leased = durableRecord(TASK_LEASED, "leased");
  const running = durableRecord(TASK_RUNNING, "running");
  const { adapter, calls } = makeAdapter([leased, running]);
  const plan = await assessEntityCorePostgresSchedulerRecovery({
    adapter,
    ownerId: OWNER,
    now: NOW,
    limit: 50,
  });

  assert.equal(plan.ownerScopeBound, true);
  assert.equal(plan.controlEpoch, 1);
  assert.equal(plan.mutationsPerformed, false);
  assert.equal(plan.candidateCount, 2);
  assert.equal(plan.items.find((item) => item.taskId === TASK_LEASED).action, "eligible_for_fenced_reclaim");
  assert.equal(plan.items.find((item) => item.taskId === TASK_RUNNING).action, "requires_invocation_reconciliation");
  assert.equal(plan.items.find((item) => item.taskId === TASK_LEASED).mustIncrementFencingToken, true);
  assert.deepEqual(calls[0].transactionOptions, { isolationLevel: "serializable", readOnly: true });
  assert.deepEqual(calls[1], "readControlState");
  assert.deepEqual(calls[2], {
    listRecoverableTasks: { ownerId: OWNER, now: NOW, limit: 50, afterTaskId: null },
  });
  assert.equal(calls.includes("forbidden_write"), false);
  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.items));
});

test("PostgreSQL recovery assessment validates bounded pagination before opening a transaction", async () => {
  let transactionCalls = 0;
  const { adapter } = makeAdapter([]);
  const countedAdapter = {
    ...adapter,
    async transaction(callback, options) {
      transactionCalls += 1;
      return adapter.transaction(callback, options);
    },
  };
  await assert.rejects(
    assessEntityCorePostgresSchedulerRecovery({ adapter: countedAdapter, ownerId: OWNER, now: NOW, limit: 0 }),
    /between 1 and 1,000/,
  );
  await assert.rejects(
    assessEntityCorePostgresSchedulerRecovery({ adapter: countedAdapter, ownerId: OWNER, now: NOW, limit: 1_001 }),
    /between 1 and 1,000/,
  );
  assert.equal(transactionCalls, 0);
});
