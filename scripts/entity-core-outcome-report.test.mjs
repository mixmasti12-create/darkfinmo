import test from "node:test";
import assert from "node:assert/strict";
import { createEntityCoreOutcomeReport } from "../src/entity-core-outcome-report.mjs";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ACCOUNT_ID = "22222222-2222-4222-8222-222222222222";
const TASK_ID = "entity-task-private-1";
const CANONICAL_TASK_ID = "33333333-3333-4333-8333-333333333333";
const TRACE_ID = "entity-trace-private-1";
const RUN_ID = "entity-run-private-1";
const TARGET_INVOCATION_ID = "entity-target-invocation-private";
const REVIEW_INVOCATION_ID = "entity-review-invocation-private";
const VERIFICATION_ID = "entity-verification-private";
const HASH = "sha256:" + "a".repeat(64);

function stepEvent(orchestrationEventType, stepId, agentId, occurredAt) {
  return {
    eventId: orchestrationEventType + "-" + stepId,
    taskId: TASK_ID,
    traceId: TRACE_ID,
    executionRunId: RUN_ID,
    eventType: "execution_event",
    orchestrationEventType,
    stepId,
    agentId,
    toolId: "entity-core-" + agentId,
    occurredAt,
    summary: "PRIVATE step summary must not appear in output",
    evidenceMemoryIds: [],
  };
}

function toolInvocation(invocationId, stepId, agentId, startedAtUtc, endedAtUtc, overrides = {}) {
  return {
    invocationId,
    taskId: TASK_ID,
    traceId: TRACE_ID,
    executionRunId: RUN_ID,
    stepId,
    agentId,
    toolId: "entity-core-" + agentId,
    capabilityId: "finance-news.direct-research",
    accountId: ACCOUNT_ID,
    permissionKeys: ["entity.test.permission"],
    inputHash: HASH,
    outputHash: HASH,
    status: "succeeded",
    startedAtUtc,
    endedAtUtc,
    durationMs: 1_000,
    resultDisposition: "completed",
    ...overrides,
  };
}

function fixture({ verificationStatus = "passed", accountId = ACCOUNT_ID } = {}) {
  const task = {
    taskId: TASK_ID,
    traceId: TRACE_ID,
    query: "PRIVATE financial research request",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    status: "completed",
    summary: "PRIVATE parent task result",
    evidenceMemoryIds: ["private-memory-id"],
    executionRunId: RUN_ID,
    executionPlan: {
      version: 1,
      route: "finance-news",
      capabilityId: "finance-news.direct-research",
      approvalGate: "commander-human-review",
      createdAt: "2026-12-10T10:00:00.000Z",
      selectedAgentIds: ["commander", "data-scout", "risk-auditor", "quant-strategist"],
      steps: [],
    },
    canonicalTaskId: "33333333-3333-4333-8333-333333333333",
    canonicalAccountId: accountId,
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:05:00.000Z",
    completedAt: "2026-12-10T10:05:00.000Z",
  };
  const reviewPassed = verificationStatus === "passed";
  const riskChecks = reviewPassed
    ? [{ checkId: "source_manifest_bound", status: "passed" }]
    : [{ checkId: "source_manifest_bound", status: "failed" }];
  const verification = {
    verificationId: VERIFICATION_ID,
    taskId: TASK_ID,
    traceId: TRACE_ID,
    executionRunId: RUN_ID,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    reviewedToolInvocationId: TARGET_INVOCATION_ID,
    reviewedToolOutputHash: HASH,
    reviewerToolInvocationId: REVIEW_INVOCATION_ID,
    reviewerToolOutputHash: HASH,
    accountId,
    reviewScope: "source-provenance",
    verificationStatus,
    reviewedOutputHash: HASH,
    reviewOutputHash: HASH,
    claimsIndependentlyVerified: false,
    reviewChecks: riskChecks,
    evidenceRefs: [],
    recordedAtUtc: "2026-12-10T10:04:05.000Z",
  };
  const state = {
    schemaVersion: 1,
    entityId: "darkfinmo-autonomous-entity",
    tasks: [task],
    taskTrace: [
      stepEvent("step_started", "collect-finance-evidence", "data-scout", "2026-12-10T10:01:00.000Z"),
      stepEvent("step_completed", "collect-finance-evidence", "data-scout", "2026-12-10T10:02:30.000Z"),
      stepEvent("step_started", "audit-finance-evidence", "risk-auditor", "2026-12-10T10:03:00.000Z"),
      stepEvent("step_completed", "audit-finance-evidence", "risk-auditor", "2026-12-10T10:04:00.000Z"),
    ],
    executionToolInvocations: [
      toolInvocation(TARGET_INVOCATION_ID, "collect-finance-evidence", "data-scout",
        "2026-12-10T10:01:10.000Z", "2026-12-10T10:02:00.000Z"),
      toolInvocation(REVIEW_INVOCATION_ID, "audit-finance-evidence", "risk-auditor",
        "2026-12-10T10:03:10.000Z", "2026-12-10T10:04:00.000Z",
        reviewPassed ? {} : { resultDisposition: "blocked" }),
    ],
    executionVerifications: [verification],
  };
  const canonicalTasks = [{
    taskId: CANONICAL_TASK_ID,
    clientTaskId: TASK_ID,
    assignedAgentIds: ["commander", "data-scout", "risk-auditor", "quant-strategist"],
    status: "completed",
    objective: "PRIVATE canonical objective",
  }];
  return { state, task, verification, canonicalTasks };
}

test("a local task is not counted unless the live account ledger contains its exact canonical task and client ID", () => {
  const input = fixture();
  input.canonicalTasks = [{
    ...input.canonicalTasks[0],
    clientTaskId: "different-local-task",
  }];
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  assert.equal(report.sampledTaskCount, 1);
  assert.equal(report.locallyLinkedTaskCount, 0);
  assert.equal(report.localExecutionContextMissingTaskCount, 1);
  assert.equal(report.completedStepDeliverableCount, 0);
  assert.equal(report.riskVerifiedStepCount, 0);
});

test("canonical tasks without a local execution record remain visible but unlinked", () => {
  const input = fixture();
  input.state.tasks = [];
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  assert.equal(report.sampledTaskCount, 1);
  assert.equal(report.locallyLinkedTaskCount, 0);
  assert.equal(report.localExecutionContextMissingTaskCount, 1);
  assert.equal(report.completedParentTaskCount, 1);
  assert.equal(report.completedStepDeliverableCount, 0);
});

test("canonical task assignments, not local execution-plan claims, drive assigned-agent counts", () => {
  const input = fixture();
  input.canonicalTasks[0].assignedAgentIds = ["quant-strategist"];
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  assert.equal(report.agentMetrics.find(item => item.agentId === "quant-strategist").assignedTaskCount, 1);
  assert.equal(report.agentMetrics.find(item => item.agentId === "data-scout").assignedTaskCount, 0);
});

test("the canonical ledger is required for Entity Core outcome reporting", () => {
  const input = fixture();
  assert.deepEqual(createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID }), {
    status: "unavailable",
    reason: "canonical_task_ledger_unavailable",
  });
});

test("Entity Core outcome report counts account-bound steps only when exact Risk lineage passes", () => {
  const input = fixture();
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks, now: "2026-12-10T10:06:00.000Z" });
  assert.equal(report.status, "available");
  assert.equal(report.runtime, "entity-core");
  assert.equal(report.scope, "authenticated_account_local_state");
  assert.equal(report.sampledTaskCount, 1);
  assert.equal(report.completedParentTaskCount, 1);
  assert.equal(report.completedStepDeliverableCount, 1);
  assert.equal(report.riskVerifiedStepCount, 1);
  assert.equal(report.riskRejectedStepCount, 0);
  assert.equal(report.unverifiedCompletedStepCount, 0);
  assert.equal(report.riskVerificationCoverageRatio, 1);
  const scout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(scout.completedStepCount, 1);
  assert.equal(scout.riskVerifiedStepCount, 1);
  const risk = report.agentMetrics.find(item => item.agentId === "risk-auditor");
  assert.equal(risk.completedStepCount, 1);
  assert.equal(risk.reviewedStepCount, 1);
  assert.equal(risk.passedReviewCount, 1);
  assert.equal(risk.reviewerToolInvocationCount, 1);
  const serialized = JSON.stringify(report);
  for (const privateValue of [TASK_ID, TRACE_ID, RUN_ID, TARGET_INVOCATION_ID,
    REVIEW_INVOCATION_ID, VERIFICATION_ID, "PRIVATE", "private-memory-id", ACCOUNT_ID]) {
    assert.equal(serialized.includes(privateValue), false);
  }
  assert.match(report.interpretation, /does not make a parent task or every task step verified/);
  assert.match(report.interpretation, /underlying factual or market-claim truth/);
});

test("Entity Core report fails closed when target tool output hash does not match Risk", () => {
  const input = fixture();
  input.state.executionToolInvocations[0].outputHash = "sha256:" + "b".repeat(64);
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks });
  assert.equal(report.riskVerifiedStepCount, 0);
  assert.equal(report.unverifiedCompletedStepCount, 1);
  assert.equal(report.invalidStepReceiptCount, 1);
});

test("a completed step without a Risk record is visible but unverified", () => {
  const input = fixture();
  input.state.executionVerifications = [];
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks });
  assert.equal(report.completedStepDeliverableCount, 1);
  assert.equal(report.riskVerifiedStepCount, 0);
  assert.equal(report.unverifiedCompletedStepCount, 1);
  assert.equal(report.riskVerificationCoverageRatio, 0);
});

test("a valid failed Risk review is reported as rejected and never as verified", () => {
  const input = fixture({ verificationStatus: "failed" });
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks });
  assert.equal(report.riskVerifiedStepCount, 0);
  assert.equal(report.riskRejectedStepCount, 1);
  assert.equal(report.unverifiedCompletedStepCount, 0, "a recorded failed review is rejected, not missing");
  assert.equal(report.riskReviewFailedCount, 1);
  const risk = report.agentMetrics.find(item => item.agentId === "risk-auditor");
  assert.equal(risk.reviewedStepCount, 1);
  assert.equal(risk.failedReviewCount, 1);
  assert.equal(risk.blockedStepCount, 1);
  const scout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(scout.riskRejectedStepCount, 1);
});

test("ambiguous duplicate Risk records are not arbitrarily selected", () => {
  const input = fixture();
  input.state.executionVerifications.push({ ...input.verification, verificationId: "duplicate-verification" });
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks });
  assert.equal(report.riskVerifiedStepCount, 0);
  assert.equal(report.ambiguousStepReceiptCount, 1);
  assert.equal(report.unverifiedCompletedStepCount, 1);
});

test("account filtering excludes guest tasks and other accounts' local execution records", () => {
  const input = fixture();
  const other = {
    ...input.task,
    taskId: "other-account-task",
    traceId: "other-account-trace",
    canonicalTaskId: "44444444-4444-4444-8444-444444444444",
    canonicalAccountId: OTHER_ACCOUNT_ID,
  };
  input.state.tasks.push(other);
  input.state.tasks.push({
    ...input.task,
    taskId: "guest-task",
    traceId: "guest-trace",
    canonicalTaskId: null,
    canonicalAccountId: null,
  });
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks });
  assert.equal(report.sampledTaskCount, 1);
  assert.equal(report.completedParentTaskCount, 1);
  assert.equal(report.riskVerifiedStepCount, 1);
});

test("missing or invalid account identity makes the report unavailable", () => {
  const input = fixture();
  assert.deepEqual(createEntityCoreOutcomeReport({ state: input.state }), {
    status: "unavailable",
    reason: "signed_in_account_required",
  });
  assert.deepEqual(createEntityCoreOutcomeReport({ state: input.state, accountId: "not-a-uuid" }), {
    status: "unavailable",
    reason: "signed_in_account_required",
  });
});

test("a locally recorded step assigned to an agent outside the canonical task is rejected", () => {
  const input = fixture();
  input.state.taskTrace.push(
    stepEvent("step_started", "unassigned-ux-step", "ux-intelligence", "2026-12-10T10:01:00.000Z"),
    stepEvent("step_completed", "unassigned-ux-step", "ux-intelligence", "2026-12-10T10:02:30.000Z"),
  );
  input.state.executionToolInvocations.push(toolInvocation(
    "unassigned-ux-invocation", "unassigned-ux-step", "ux-intelligence",
    "2026-12-10T10:01:10.000Z", "2026-12-10T10:02:00.000Z",
  ));
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  const ux = report.agentMetrics.find(item => item.agentId === "ux-intelligence");
  assert.equal(ux.assignedTaskCount, 0);
  assert.equal(ux.completedStepCount, 0);
  assert.equal(ux.invalidRiskReceiptCount, 1);
  assert.equal(report.completedStepDeliverableCount, 1);
});

test("a producer's Risk receipt is not accepted when Risk Auditor is absent from canonical assignment", () => {
  const input = fixture();
  input.canonicalTasks[0].assignedAgentIds = ["commander", "data-scout", "quant-strategist"];
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  assert.equal(report.riskVerifiedStepCount, 0);
  assert.equal(report.unverifiedCompletedStepCount, 1);
});

test("a Risk receipt without its own completed reviewer step trace is rejected", () => {
  const input = fixture();
  input.state.taskTrace = input.state.taskTrace.filter(event =>
    event.agentId !== "risk-auditor" || event.orchestrationEventType !== "step_completed");
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  assert.equal(report.riskVerifiedStepCount, 0);
  assert.equal(report.invalidStepReceiptCount, 1);
  assert.equal(report.unverifiedCompletedStepCount, 1);
});

test("canonical account sampling is explicitly marked when its cap is reached", () => {
  const input = fixture();
  input.canonicalTasks = Array.from({ length: 80 }, (_, index) => ({
    taskId: index === 0 ? CANONICAL_TASK_ID : `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`,
    clientTaskId: index === 0 ? TASK_ID : `client-task-${index}`,
    assignedAgentIds: ["data-scout"],
    status: "queued",
  }));
  const report = createEntityCoreOutcomeReport({
    state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks,
  });
  assert.equal(report.sampling.canonicalTaskSampleMayBeTruncated, true);
  assert.equal(report.sampling.sampleMayBeTruncated, true);
  assert.equal(report.sampling.allTimeTotals, false);
});

test("report marks bounded local ledgers as potentially truncated", () => {
  const input = fixture();
  input.state.executionToolInvocations = Array.from({ length: 1_000 }, (_, index) => ({
    ...input.state.executionToolInvocations[0],
    invocationId: "sample-" + index,
  }));
  const report = createEntityCoreOutcomeReport({ state: input.state, accountId: ACCOUNT_ID, canonicalTasks: input.canonicalTasks });
  assert.equal(report.sampling.toolInvocationSampleMayBeTruncated, true);
  assert.equal(report.sampling.sampleMayBeTruncated, true);
  assert.equal(report.sampling.allTimeTotals, false);
});
