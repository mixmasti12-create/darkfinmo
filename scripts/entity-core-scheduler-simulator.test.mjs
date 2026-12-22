import assert from "node:assert/strict";
import test from "node:test";
import {
  ENTITY_CORE_SCHEDULER_LIMITS,
  ENTITY_CORE_SCHEDULER_SCHEMA,
  EntityCoreSchedulerError,
  createEntityCoreSchedulerSimulator,
  isEntityCoreScheduleTransitionAllowed,
  normalizeEntityCoreScheduledWorkEnvelope,
} from "../src/entity-core-scheduler-simulator.mjs";

const ownerId = "11111111-1111-4111-8111-111111111111";
const taskId = "22222222-2222-4222-8222-222222222222";
const rootTaskId = "33333333-3333-4333-8333-333333333333";
const idempotencyKey = "44444444-4444-4444-8444-444444444444";
const digestA = "sha256:" + "a".repeat(64);
const digestB = "sha256:" + "b".repeat(64);
const reviewId = "review-risk-001";

function envelope(overrides = {}) {
  return {
    schema: ENTITY_CORE_SCHEDULER_SCHEMA,
    schemaVersion: 1,
    taskId,
    ownerId,
    rootTaskId,
    parentTaskId: null,
    conversationId: "conversation-entity-core-1",
    traceId: "trace-entity-core-1",
    taskVersion: 1,
    planRevision: 1,
    agentId: "data-scout",
    supervisorAgentId: "commander",
    reviewerAgentId: "risk-auditor",
    requiresRiskReview: true,
    capabilityIds: ["general.public-web-research"],
    permissionCeiling: ["public.search.read", "public.page.read"],
    toolAllowlist: ["public-search"],
    executionSurface: "entity_core_web",
    privacyClass: "owner_private",
    modelProfileId: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    notBeforeAt: "2026-12-20T00:00:00.000Z",
    deadlineAt: "2026-12-20T00:10:00.000Z",
    maxAttempts: 3,
    idempotencyKey,
    payloadDigest: digestA,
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
    evidenceRequirementIds: ["source-capture", "risk-review"],
    ...overrides,
  };
}

function schedulerClock(initial = Date.parse("2026-12-20T00:00:00.000Z")) {
  let current = initial;
  return {
    now: () => current,
    set: (next) => { current = next; },
    add: (milliseconds) => { current += milliseconds; },
  };
}

test("pointer-only schedule envelopes normalize canonical owner/task lineage and bounded budgets", () => {
  const value = normalizeEntityCoreScheduledWorkEnvelope(envelope());
  assert.equal(value.schemaVersion, 1);
  assert.equal(value.taskId, taskId);
  assert.equal(value.supervisorAgentId, "commander");
  assert.equal(value.reviewerAgentId, "risk-auditor");
  assert.equal(value.budget.maxToolInvocations, 4);
  assert.equal("objective" in value, false);
  assert.equal("payload" in value, false);
  assert.ok(Object.isFrozen(value));
  assert.ok(Object.isFrozen(value.toolAllowlist));
});

test("envelope validation rejects unsupported schema, unknown payloads, credentials and unbounded budgets", () => {
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ schemaVersion: 2 })), /schema\/version/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ payload: { privatePrompt: "do work" } })), /unsupported field/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ secret: "not-allowed" })), /unsupported field/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ agentId: "evolution-agent" })), /Evolution remains owner-triggered/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ reviewerAgentId: "commander" })), /Risk Auditor/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ agentId: "risk-auditor" })), /cannot independently review its own task/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({ deadlineAt: "2026-12-20T00:00:00.000Z" })), /deadlineAt/);
  assert.throws(() => normalizeEntityCoreScheduledWorkEnvelope(envelope({
    budget: { wallTimeMs: 60_000, maxToolInvocations: 41, maxNetworkBytes: 1, maxInputBytes: 1, maxOutputBytes: 1, maxModelTokens: 1 },
  })), /maxToolInvocations/);
});

test("scheduler state graph has no terminal-state exits or implicit running-to-queued retry", () => {
  assert.equal(isEntityCoreScheduleTransitionAllowed("queued", "leased"), true);
  assert.equal(isEntityCoreScheduleTransitionAllowed("running", "completed"), true);
  assert.equal(isEntityCoreScheduleTransitionAllowed("completed", "queued"), false);
  assert.equal(isEntityCoreScheduleTransitionAllowed("running", "queued"), false);
});

test("enqueue is owner-scoped and idempotent only for the same task and exact payload digest", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  const first = queue.enqueue(envelope());
  const duplicate = queue.enqueue(envelope());
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.record.taskId, taskId);
  assert.throws(() => queue.enqueue(envelope({ payloadDigest: digestB })), (error) =>
    error instanceof EntityCoreSchedulerError && error.code === "idempotency_conflict");
  assert.throws(() => queue.enqueue(envelope({ taskId: "55555555-5555-4555-8555-555555555555" })), /idempotency key/);
});

test("priority aging prevents an older low-priority task from starving behind new high-priority work", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now, agingIntervalMs: 60_000, maximumAgeBoost: 5 });
  queue.enqueue(envelope({ taskId, idempotencyKey, priority: 1 }));
  clock.add(6 * 60_000);
  queue.enqueue(envelope({
    taskId: "55555555-5555-4555-8555-555555555555",
    idempotencyKey: "66666666-6666-4666-8666-666666666666",
    priority: 5,
  }));
  const claimed = queue.claimNext({ workerId: "worker-a", now: clock.now() });
  assert.equal(claimed.record.taskId, taskId);
});

test("expired lease is fenced before re-claim and stale executor cannot write after a replacement claim", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope());
  const first = queue.claimNext({ workerId: "worker-a", leaseDurationMs: 1_000 });
  assert.equal(first.record.status, "leased");
  clock.add(1_001);
  const second = queue.claimNext({ workerId: "worker-b", leaseDurationMs: 2_000 });
  assert.equal(second.record.taskId, taskId);
  assert.equal(second.lease.fencingToken, first.lease.fencingToken + 1);
  assert.throws(() => queue.start(taskId, first.lease, { now: clock.now() }), (error) =>
    error instanceof EntityCoreSchedulerError && error.code === "stale_lease");
  assert.equal(queue.start(taskId, second.lease, { now: clock.now() }).status, "running");
});

test("heartbeats never extend a lease beyond five minutes from its issue time", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope({ deadlineAt: "2026-12-20T00:20:00.000Z" }));
  const claim = queue.claimNext({ workerId: "worker-a", leaseDurationMs: 60_000 });
  queue.start(taskId, claim.lease);
  const issuedAtMs = claim.lease.issuedAtMs;

  clock.add(30_000);
  const firstRenewal = queue.heartbeat(taskId, claim.lease, {
    now: clock.now(),
    extensionMs: ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs,
  });
  assert.equal(firstRenewal.issuedAtMs, issuedAtMs);
  assert.equal(firstRenewal.expiresAtMs, issuedAtMs + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs);

  clock.set(issuedAtMs + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs - 1);
  const finalRenewal = queue.heartbeat(taskId, firstRenewal, {
    now: clock.now(),
    extensionMs: 30_000,
  });
  assert.equal(finalRenewal.expiresAtMs, issuedAtMs + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs);

  clock.set(issuedAtMs + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs);
  assert.throws(
    () => queue.heartbeat(taskId, finalRenewal, { now: clock.now(), extensionMs: 30_000 }),
    (error) => error instanceof EntityCoreSchedulerError && error.code === "stale_lease",
  );
});

test("heartbeats never extend a lease beyond the absolute task deadline", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope({ deadlineAt: "2026-12-20T00:00:02.000Z" }));
  const claim = queue.claimNext({ workerId: "worker-a", leaseDurationMs: 1_000 });
  clock.add(500);
  const extended = queue.heartbeat(taskId, claim.lease, { now: clock.now(), extensionMs: 5_000 });
  assert.equal(extended.expiresAtMs, Date.parse("2026-12-20T00:00:02.000Z"));
  clock.set(Date.parse("2026-12-20T00:00:02.000Z"));
  assert.throws(() => queue.heartbeat(taskId, extended, { now: clock.now() }), /expired, revoked, or fenced/);
  assert.equal(queue.get(taskId).status, "expired");
});

test("checkpoint version advances exactly once and a released checkpoint can be re-queued", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope());
  const claim = queue.claimNext({ workerId: "worker-a" });
  queue.start(taskId, claim.lease);
  const checkpointed = queue.checkpoint(taskId, claim.lease, {
    checkpointRef: "entity-core/checkpoints/1",
    checkpointDigest: digestA,
    version: 1,
  });
  assert.equal(checkpointed.status, "checkpointed");
  assert.equal(checkpointed.checkpointVersion, 1);
  assert.throws(() => queue.checkpoint(taskId, claim.lease, {
    checkpointRef: "entity-core/checkpoints/2", checkpointDigest: digestB, version: 3,
  }), /Only a running task/);
  const queued = queue.requeue(taskId, claim.lease);
  assert.equal(queued.status, "queued");
  assert.equal(queued.checkpointVersion, 1);
});

test("completion requires evidence and a passing digest-bound independent Risk Auditor receipt", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope());
  const claim = queue.claimNext({ workerId: "worker-a" });
  queue.start(taskId, claim.lease);
  assert.throws(() => queue.complete(taskId, claim.lease, {
    evidenceRefs: [], deliverableDigest: digestA,
    riskReview: { status: "passed", reviewerAgentId: "risk-auditor", taskId, deliverableDigest: digestA, reviewId },
  }), /at least one durable evidence/);
  assert.throws(() => queue.complete(taskId, claim.lease, {
    evidenceRefs: ["source:1"], deliverableDigest: digestA,
    riskReview: { status: "failed", reviewerAgentId: "risk-auditor", taskId, deliverableDigest: digestA, reviewId },
  }), /passing independent Risk Auditor/);
  assert.throws(() => queue.complete(taskId, claim.lease, {
    evidenceRefs: ["source:1"], deliverableDigest: digestA,
    riskReview: { status: "passed", reviewerAgentId: "risk-auditor", taskId, deliverableDigest: digestB, reviewId },
  }), /passing independent Risk Auditor/);
  const completed = queue.complete(taskId, claim.lease, {
    evidenceRefs: ["source:1", "risk:1"],
    deliverableDigest: digestA,
    riskReview: { status: "passed", reviewerAgentId: "risk-auditor", taskId, deliverableDigest: digestA, reviewId },
  });
  assert.equal(completed.status, "completed");
  assert.equal(queue.cancel(taskId, ownerId).status, "completed",
    "Repeated owner cancellation must not reopen or rewrite a terminal task.");
});

test("owner cancellation fences its lease and refuses another owner's cancel request", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope());
  const claim = queue.claimNext({ workerId: "worker-a" });
  assert.throws(() => queue.cancel(taskId, "77777777-7777-4777-8777-777777777777"), /original owner scope/);
  const cancelled = queue.cancel(taskId, ownerId);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.cancellationEpoch, 1);
  assert.throws(() => queue.start(taskId, claim.lease), /expired, revoked, or fenced/);
});

test("scheduler pause blocks new claims; stop cancels and fences every nonterminal item", () => {
  const clock = schedulerClock();
  const queue = createEntityCoreSchedulerSimulator({ now: clock.now });
  queue.enqueue(envelope());
  assert.equal(queue.pause().paused, true);
  assert.equal(queue.claimNext({ workerId: "worker-a" }), null);
  queue.resume();
  const claim = queue.claimNext({ workerId: "worker-a" });
  assert.ok(claim);
  const stopped = queue.stop();
  assert.equal(stopped.cancelledCount, 1);
  assert.equal(queue.get(taskId).status, "cancelled");
  assert.throws(() => queue.start(taskId, claim.lease), /expired, revoked, or fenced/);
  assert.throws(() => queue.resume(), /cannot be resumed/);
});
