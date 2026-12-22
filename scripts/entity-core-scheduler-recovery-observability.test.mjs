import assert from "node:assert/strict";
import test from "node:test";
import { ENTITY_CORE_SCHEDULER_LIMITS } from "../src/entity-core-scheduler-simulator.mjs";
import {
  ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA,
  ENTITY_CORE_SCHEDULER_RECOVERY_SCHEMA,
  EntityCoreSchedulerRecoveryError,
  buildEntityCoreSchedulerRecoveryPlan,
  summarizeEntityCoreSchedulerObservations,
} from "../src/entity-core-scheduler-recovery-observability.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_OWNER = "99999999-9999-4999-8999-999999999999";
const TASK = "22222222-2222-4222-8222-222222222222";
const ROOT = "33333333-3333-4333-8333-333333333333";
const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DIGEST = "sha256:" + "a".repeat(64);
const NOW = "2026-12-21T13:00:00.000Z";
const NOW_MS = Date.parse(NOW);
const DEADLINE = "2026-12-21T14:00:00.000Z";

function candidate(overrides = {}) {
  const base = {
    schema: "entity-core.scheduler-work-envelope.v1",
    schemaVersion: 1,
    taskId: TASK,
    ownerId: OWNER,
    rootTaskId: ROOT,
    parentTaskId: null,
    conversationId: "scheduler-recovery-test",
    traceId: "trace-scheduler-recovery",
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
    createdAt: "2026-12-21T12:00:00.000Z",
    notBeforeAt: "2026-12-21T12:00:00.000Z",
    deadlineAt: DEADLINE,
    maxAttempts: 3,
    idempotencyKey: "44444444-4444-4444-8444-444444444444",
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
    status: "leased",
    schedulerVersion: 4,
    eventSequence: 5,
    attempts: 1,
    fencingToken: 7,
    controlEpoch: 0,
    checkpointRef: null,
    checkpointDigest: null,
    lease: {
      taskId: TASK,
      workerId: "worker-recovery-test",
      leaseId: "lease-recovery-test",
      fencingToken: 7,
      cancellationEpoch: 0,
      controlEpoch: 0,
      issuedAtMs: NOW_MS - 20_000,
      expiresAtMs: NOW_MS - 1,
    },
  };
  const result = { ...base, ...overrides };
  if (overrides.lease === undefined && result.lease) {
    result.lease = { ...base.lease, ...(overrides.leaseFields ?? {}) };
  }
  delete result.leaseFields;
  if (overrides.checkpointVersion === 1) {
    result.checkpointRef = "checkpoint://owner-scoped/task/checkpoint-1";
    result.checkpointDigest = DIGEST;
  }
  if (result.lease) result.lease.taskId = result.taskId;
  return result;
}

function recoveryInput(records, overrides = {}) {
  return {
    ownerId: OWNER,
    now: NOW,
    controlState: { controlEpoch: 0, paused: false, stopped: false },
    records,
    ...overrides,
  };
}

function observation(eventId, eventType, fields = {}) {
  return {
    schema: ENTITY_CORE_SCHEDULER_OBSERVABILITY_SCHEMA,
    eventId,
    occurredAt: NOW,
    eventType,
    ...fields,
  };
}

test("expired leased work is assessed for fenced reclaim without mutating the record", () => {
  const record = candidate();
  const before = structuredClone(record);
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.schema, ENTITY_CORE_SCHEDULER_RECOVERY_SCHEMA);
  assert.equal(plan.mutationsPerformed, false);
  assert.equal(plan.ownerScopeBound, true);
  assert.equal(plan.items[0].action, "eligible_for_fenced_reclaim");
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
  assert.equal(plan.items[0].observedFencingToken, 7);
  assert.deepEqual(record, before);
  assert.equal(Object.hasOwn(plan.items[0], "ownerId"), false);
});

test("checkpointed work is resumable only with a versioned digest-bound checkpoint pointer", () => {
  const record = candidate({
    status: "checkpointed",
    checkpointVersion: 1,
    schedulerVersion: 5,
    eventSequence: 6,
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "eligible_for_checkpoint_resume");
  assert.equal(plan.items[0].checkpointVersion, 1);
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
});

test("an expired running lease is held until in-flight side effects are reconciled", () => {
  const record = candidate({ status: "running", checkpointVersion: 1 });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "requires_invocation_reconciliation");
  assert.equal(plan.items[0].requiresInvocationReconciliation, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
});

test("an expired running invocation must be reconciled even after its absolute deadline", () => {
  const record = candidate({
    status: "running",
    deadlineAt: "2026-12-21T12:59:59.000Z",
    checkpointVersion: 1,
    leaseFields: { expiresAtMs: Date.parse("2026-12-21T12:59:58.000Z") },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "requires_invocation_reconciliation");
  assert.equal(plan.items[0].requiresInvocationReconciliation, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
});

test("an active lease cannot extend beyond its absolute task deadline", () => {
  const record = candidate({
    deadlineAt: "2026-12-21T12:59:59.000Z",
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_lease",
  );
});

test("a running task at its absolute deadline is reconciled and fenced", () => {
  const deadline = NOW;
  const record = candidate({
    status: "running",
    deadlineAt: deadline,
    checkpointVersion: 1,
    leaseFields: { expiresAtMs: Date.parse(deadline) },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "requires_invocation_reconciliation");
  assert.equal(plan.items[0].requiresInvocationReconciliation, true);
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("a leased task at its absolute deadline is terminally expired and fenced", () => {
  const deadline = NOW;
  const record = candidate({
    deadlineAt: deadline,
    leaseFields: { expiresAtMs: Date.parse(deadline) },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "deadline_expired");
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("a running task with an old control epoch requires reconciliation and fencing before its lease expires", () => {
  const record = candidate({
    status: "running",
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record], {
    controlState: { controlEpoch: 1, paused: false, stopped: false },
  }));
  assert.equal(plan.items[0].action, "requires_invocation_reconciliation");
  assert.equal(plan.items[0].requiresInvocationReconciliation, true);
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("a stopped scheduler fences a still-running task and requires invocation reconciliation", () => {
  const record = candidate({
    status: "running",
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record], {
    controlState: { controlEpoch: 0, paused: true, stopped: true },
  }));
  assert.equal(plan.items[0].action, "requires_invocation_reconciliation");
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("a live final-attempt lease remains active until its current execution stops", () => {
  const record = candidate({
    attempts: 3,
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "lease_still_active");
  assert.equal(plan.items[0].mustIncrementFencingToken, false);
});

test("an expired final-attempt lease must be fenced before it is terminally failed", () => {
  const record = candidate({ attempts: 3 });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "attempt_limit_reached");
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("a leased task from an older control epoch is reclaimable only after fencing", () => {
  const record = candidate({
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record], {
    controlState: { controlEpoch: 1, paused: false, stopped: false },
  }));
  assert.equal(plan.items[0].action, "eligible_for_fenced_reclaim");
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("a stale control epoch cannot bypass the attempt ceiling for leased or checkpointed work", () => {
  const leased = candidate({
    attempts: 3,
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  const leasedPlan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([leased], {
    controlState: { controlEpoch: 1, paused: false, stopped: false },
  }));
  assert.equal(leasedPlan.items[0].action, "attempt_limit_reached");
  assert.equal(leasedPlan.items[0].mustIncrementFencingToken, true);
  assert.equal(leasedPlan.items[0].requiresFreshPermissionCheck, true);

  const checkpointed = candidate({
    status: "checkpointed",
    attempts: 3,
    checkpointVersion: 1,
    leaseFields: { expiresAtMs: NOW_MS + 10_000 },
  });
  const checkpointedPlan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([checkpointed], {
    controlState: { controlEpoch: 1, paused: false, stopped: false },
  }));
  assert.equal(checkpointedPlan.items[0].action, "attempt_limit_reached");
  assert.equal(checkpointedPlan.items[0].mustIncrementFencingToken, true);
  assert.equal(checkpointedPlan.items[0].requiresFreshPermissionCheck, true);
});

test("a still-live lease is not reclaimed", () => {
  const record = candidate({
    lease: {
      ...candidate().lease,
      expiresAtMs: NOW_MS + 10_000,
    },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "lease_still_active");
});

test("attempt exhaustion prevents retry but an expired final-attempt lease is still fenced", () => {
  const record = candidate({ attempts: 3 });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "attempt_limit_reached");
  assert.equal(plan.items[0].mustIncrementFencingToken, true);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, true);
});

test("deadline expiry takes precedence over automatic reclaim", () => {
  const record = candidate({
    deadlineAt: "2026-12-21T12:59:59.000Z",
    leaseFields: { expiresAtMs: Date.parse("2026-12-21T12:59:58.000Z") },
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record]));
  assert.equal(plan.items[0].action, "deadline_expired");
});

test("stopped and paused control states hold all nonterminal work", () => {
  const stopped = candidate();
  const stoppedPlan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([stopped], {
    controlState: { controlEpoch: 4, paused: true, stopped: true },
  }));
  assert.equal(stoppedPlan.items[0].action, "held_scheduler_stopped");

  const pausedPlan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([candidate()], {
    controlState: { controlEpoch: 3, paused: true, stopped: false },
  }));
  assert.equal(pausedPlan.items[0].action, "held_scheduler_paused");
});

test("queued, blocked, paused and terminal tasks never bypass their normal controls", () => {
  const queued = candidate({ taskId: "22222222-2222-4222-8222-000000000001", status: "queued", lease: null });
  const blocked = candidate({ taskId: "22222222-2222-4222-8222-000000000002", status: "blocked", lease: null });
  const paused = candidate({ taskId: "22222222-2222-4222-8222-000000000003", status: "paused", lease: null });
  const completed = candidate({ taskId: "22222222-2222-4222-8222-000000000004", status: "completed", lease: null });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([queued, blocked, paused, completed]));
  const byStatus = Object.fromEntries(plan.items.map((item) => [item.status, item.action]));
  assert.equal(byStatus.queued, "ready_for_normal_claim");
  assert.equal(byStatus.blocked, "held_blocked");
  assert.equal(byStatus.paused, "held_task_paused");
  assert.equal(byStatus.completed, "terminal_unchanged");
});

test("a queued task before its not-before time is held rather than advertised as claimable", () => {
  const deferred = candidate({
    taskId: "22222222-2222-4222-8222-000000000006",
    status: "queued",
    lease: null,
    notBeforeAt: "2026-12-21T13:00:01.000Z",
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([deferred]));
  assert.equal(plan.items[0].action, "held_not_before");
  assert.equal(plan.items[0].reasonCode, "held_not_before");
  assert.equal(plan.items[0].mustIncrementFencingToken, false);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, false);
  assert.equal(plan.counts.held_not_before, 1);
});

test("a queued restored record at its attempt ceiling is not advertised as claimable", () => {
  const exhausted = candidate({
    taskId: "22222222-2222-4222-8222-000000000005",
    status: "queued",
    attempts: 3,
    lease: null,
  });
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([exhausted]));
  assert.equal(plan.items[0].action, "attempt_limit_reached");
  assert.equal(plan.items[0].reasonCode, "attempt_limit_reached");
  assert.equal(plan.items[0].mustIncrementFencingToken, false);
  assert.equal(plan.items[0].requiresFreshPermissionCheck, false);
});

test("checkpointed state without a versioned checkpoint pointer fails closed", () => {
  const record = candidate({ status: "checkpointed" });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_checkpoint",
  );
});

test("a checkpoint version without a valid reference and digest fails closed", () => {
  const record = candidate({ checkpointVersion: 1 });
  record.checkpointRef = null;
  record.checkpointDigest = null;
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([record])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_checkpoint",
  );
});

test("missing or mismatched lease fencing data fails closed", () => {
  const missingLease = candidate({ lease: null });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([missingLease])),
    /active task lease/,
  );
  const mismatched = candidate({ lease: { ...candidate().lease, fencingToken: 8 } });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([mismatched])),
    /lease identity, fencing/,
  );
});

test("owner scope mismatch and duplicate task candidates are rejected", () => {
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([candidate({ ownerId: OTHER_OWNER })])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "owner_scope_mismatch",
  );
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([candidate(), candidate()])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "duplicate_task",
  );
});

test("recovery candidates and lease records reject private fields and secret-bearing extensions", () => {
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([
      candidate({ privatePrompt: "must never enter scheduler recovery" }),
    ])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "unsupported_field",
  );
  const secretLease = {
    ...candidate().lease,
    bearerToken: "secret-value",
  };
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([
      candidate({ lease: secretLease }),
    ])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "unsupported_field",
  );
});

test("future-issued leases and future control epochs fail closed", () => {
  const futureLease = candidate({
    leaseFields: {
      issuedAtMs: NOW_MS + 1,
      expiresAtMs: NOW_MS + 10_000,
    },
  });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([futureLease])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_lease",
  );
  const futureEpoch = candidate({
    controlEpoch: 1,
    leaseFields: { controlEpoch: 1 },
  });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([futureEpoch])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_control_epoch",
  );
});

test("recovery enforces the full five-minute lease duration from issuance", () => {
  const withinHorizon = candidate({
    leaseFields: {
      issuedAtMs: NOW_MS,
      expiresAtMs: NOW_MS + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs,
    },
  });
  const accepted = buildEntityCoreSchedulerRecoveryPlan(recoveryInput([withinHorizon]));
  assert.equal(accepted.items[0].action, "lease_still_active");

  const beyondHorizon = candidate({
    leaseFields: {
      issuedAtMs: NOW_MS,
      expiresAtMs: NOW_MS + ENTITY_CORE_SCHEDULER_LIMITS.maxLeaseDurationMs + 1,
    },
  });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([beyondHorizon])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_lease",
  );

  const historicalOverlongLease = candidate({
    createdAt: new Date(NOW_MS - 2 * 60 * 60 * 1_000).toISOString(),
    leaseFields: {
      issuedAtMs: NOW_MS - 60 * 60 * 1_000,
      expiresAtMs: NOW_MS + 4 * 60 * 1_000,
    },
  });
  assert.throws(
    () => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([historicalOverlongLease])),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "invalid_lease",
  );
});

test("recovery plan validates canonical timestamps, bounds and control state", () => {
  assert.throws(() => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([candidate()], { now: "not-a-date" })), /canonical UTC/);
  assert.throws(() => buildEntityCoreSchedulerRecoveryPlan(recoveryInput([], {
    controlState: { controlEpoch: 0, paused: false, stopped: true },
  })), /must also be paused/);
  assert.throws(() => buildEntityCoreSchedulerRecoveryPlan(recoveryInput(Array.from({ length: 1_001 }, (_, i) =>
    candidate({ taskId: "22222222-2222-4222-8222-" + String(i).padStart(12, "0") }),
  ))), /no more than 1,000/);
});

test("recovery plan reports counts and deterministic action ordering", () => {
  const records = [
    candidate({ taskId: "22222222-2222-4222-8222-000000000003", status: "running" }),
    candidate({ taskId: "22222222-2222-4222-8222-000000000002", status: "queued", lease: null }),
    candidate({ taskId: "22222222-2222-4222-8222-000000000001" }),
  ];
  const plan = buildEntityCoreSchedulerRecoveryPlan(recoveryInput(records));
  assert.equal(plan.candidateCount, 3);
  assert.equal(plan.counts.eligible_for_fenced_reclaim, 1);
  assert.equal(plan.counts.ready_for_normal_claim, 1);
  assert.equal(plan.counts.requires_invocation_reconciliation, 1);
  assert.equal(plan.items[0].action, "ready_for_normal_claim");
  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.items[0]));
});

test("observation aggregation reports task outcomes, duration percentiles and budget use", () => {
  const events = [
    observation(EVENT_A, "task_enqueued"),
    observation(EVENT_B, "task_completed"),
    observation(EVENT_C, "queue_wait", { durationMs: 50, priority: 1, agentId: "data-scout" }),
    observation("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "queue_wait", { durationMs: 100, priority: 1 }),
    observation("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", "queue_wait", { durationMs: 1_000, priority: 2 }),
    observation("ffffffff-ffff-4fff-8fff-ffffffffffff", "checkpoint_write", { durationMs: 250 }),
    observation("77777777-7777-4777-8777-777777777777", "budget_usage", {
      budgetKind: "wall_time_ms",
      usedUnits: 110,
      limitUnits: 100,
    }),
    observation("88888888-8888-4888-8888-888888888888", "budget_usage", {
      budgetKind: "wall_time_ms",
      usedUnits: 50,
      limitUnits: 100,
    }),
  ];
  const summary = summarizeEntityCoreSchedulerObservations(events);
  assert.equal(summary.eventCount, 8);
  assert.equal(summary.countsByType.task_enqueued, 1);
  assert.equal(summary.countsByType.task_completed, 1);
  assert.equal(summary.durationStats.queue_wait.sampleCount, 3);
  assert.equal(summary.durationStats.queue_wait.p50Ms, 100);
  assert.equal(summary.durationStats.queue_wait.p95Ms, 1_000);
  assert.equal(summary.queueWaitByPriority["1"].sampleCount, 2);
  assert.equal(summary.budgetUtilizationByKind.wall_time_ms.overBudgetCount, 1);
  assert.equal(summary.budgetUtilizationByKind.wall_time_ms.maxPercent, 110);
  assert.equal(summary.durableTelemetryConfigured, false);
  assert.equal(summary.privacy, "allowlisted_aggregate_only_no_owner_or_task_identifiers");
  assert.deepEqual(summary.observationWindow, { startedAt: NOW, endedAt: NOW });
  assert.ok(Object.isFrozen(summary));
});

test("recovery duration results accept only bounded outcome values", () => {
  const valid = observation(EVENT_A, "recovery_duration", {
    durationMs: 900,
    result: "requeued",
  });
  const summary = summarizeEntityCoreSchedulerObservations([valid]);
  assert.equal(summary.durationStats.recovery_duration.meanMs, 900);
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([
      observation(EVENT_B, "recovery_duration", { durationMs: 100, result: "recovered-secretly" }),
    ]),
    /allowlisted outcome/,
  );
});

test("observation schema rejects owner IDs, task IDs, prompts and arbitrary labels", () => {
  for (const extra of [
    { ownerId: OWNER },
    { taskId: TASK },
    { prompt: "private owner prompt" },
    { secret: "do-not-log" },
    { label: "unbounded customer label" },
  ]) {
    assert.throws(
      () => summarizeEntityCoreSchedulerObservations([
        { ...observation(EVENT_A, "task_started"), ...extra },
      ]),
      (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "unsupported_field",
    );
  }
});

test("observation event IDs are unique and timestamps are canonical", () => {
  const duplicate = observation(EVENT_A, "task_started");
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([duplicate, duplicate]),
    (error) => error instanceof EntityCoreSchedulerRecoveryError && error.code === "duplicate_event",
  );
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([
      observation(EVENT_B, "task_started", { occurredAt: "2026-12-21 13:00:00" }),
    ]),
    /canonical UTC/,
  );
});

test("duration and budget values are bounded and type-specific", () => {
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([
      observation(EVENT_A, "queue_wait", { durationMs: 86_400_001 }),
    ]),
    /24-hour measurement ceiling/,
  );
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([
      observation(EVENT_B, "task_started", { durationMs: 100 }),
    ]),
    /not valid for this event type/,
  );
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([
      observation(EVENT_C, "budget_usage", { budgetKind: "unknown", usedUnits: 1, limitUnits: 2 }),
    ]),
    /budgetKind is not allowlisted/,
  );
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations([
      observation("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "budget_usage", {
        budgetKind: "tool_invocations", usedUnits: 1, limitUnits: 0,
      }),
    ]),
    /positive safe integer/,
  );
});

test("observation input has a hard event-count ceiling", () => {
  const event = observation(EVENT_A, "task_started");
  assert.throws(
    () => summarizeEntityCoreSchedulerObservations(Array.from({ length: 10_001 }, () => event)),
    /no more than 10,000/,
  );
});

test("the S4 module is a pure read-only assessment with no I/O or activation", async () => {
  const source = await (await import("node:fs/promises")).readFile(
    new URL("../src/entity-core-scheduler-recovery-observability.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /\b(?:fetch|setInterval|setTimeout|new Worker|indexedDB|localStorage|process\.env)\b/);
  assert.match(source, /mutationsPerformed: false/);
  assert.match(source, /durableTelemetryConfigured: false/);
});
