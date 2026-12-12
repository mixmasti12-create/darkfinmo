import test from "node:test";
import assert from "node:assert/strict";
import { createEntityCoreEmployeeActivityReport } from "../src/entity-core-employee-activity.mjs";

const expectedRoles = [
  "commander", "data-scout", "quant-strategist",
  "risk-auditor", "ux-intelligence", "evolution-agent",
];

test("activity report contains all six Entity Core roles without inventing activity", () => {
  const report = createEntityCoreEmployeeActivityReport(null);
  assert.deepEqual(Object.keys(report), expectedRoles);
  for (const role of expectedRoles) {
    assert.equal(report[role].assignedTaskCount, 0);
    assert.equal(report[role].checkpointCounts.completed, 0);
    assert.equal(report[role].toolReceiptCounts.succeeded, 0);
    assert.equal(report[role].latestCheckpoint, null);
  }
});

test("activity report correlates role assignments, checkpoints, tool receipts and Risk reviews", () => {
  const state = {
    tasks: [
      {
        taskId: "task-finance-1",
        status: "completed",
        query: "Review a listed company and its published results",
        executionPlan: { steps: [
          { agentId: "data-scout" }, { agentId: "risk-auditor" },
          { agentId: "quant-strategist" }, { agentId: "risk-auditor" },
          { agentId: "commander" },
        ] },
      },
      {
        taskId: "task-ux-1",
        status: "running",
        query: "Review the owner experience",
        executionPlan: { steps: [{ agentId: "ux-intelligence" }, { agentId: "risk-auditor" }] },
      },
      {
        taskId: "task-unassigned",
        status: "completed",
        query: "Unassigned task",
        executionPlan: { steps: [{ agentId: "unknown-role" }] },
      },
      ...["failed", "interrupted", "cancelled", "waiting-for-input"].map((status) => ({
        taskId: "task-" + status,
        status,
        query: "Sensitive owner request text must not appear in employee activity cards.",
        executionPlan: { steps: [{ agentId: "data-scout" }] },
      })),
    ],
    agentCheckpoints: [
      {
        agentId: "data-scout", taskId: "task-finance-1", traceId: "trace-1",
        stepId: "collect-finance-evidence", phase: "completed", attempt: 1,
        recordedAt: "2026-12-11T01:00:00.000Z", state: { privateText: "must not be projected" },
      },
      {
        agentId: "quant-strategist", taskId: "task-finance-1", traceId: "trace-1",
        stepId: "analyze-finance-instrument", phase: "failed", attempt: 2,
        recordedAt: "2026-12-11T01:02:00.000Z",
      },
      {
        agentId: "ux-intelligence", taskId: "task-ux-1", traceId: "trace-2",
        stepId: "review-first-party-experience", phase: "started", attempt: 1,
        recordedAt: "2026-12-11T01:03:00.000Z",
      },
    ],
    executionToolInvocations: [
      { agentId: "data-scout", status: "succeeded", startedAtUtc: "2026-12-11T00:59:00.000Z", endedAtUtc: "2026-12-11T01:00:00.000Z" },
      { agentId: "quant-strategist", status: "failed", startedAtUtc: "2026-12-11T01:01:00.000Z", endedAtUtc: "2026-12-11T01:02:00.000Z" },
      { agentId: "ux-intelligence", status: "started", startedAtUtc: "2026-12-11T01:03:00.000Z" },
    ],
    executionVerifications: [
      { reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", verificationStatus: "passed", recordedAtUtc: "2026-12-11T01:00:30.000Z" },
      { reviewerAgentId: "risk-auditor", reviewedAgentId: "quant-strategist", verificationStatus: "failed", recordedAtUtc: "2026-12-11T01:02:30.000Z" },
      { reviewerAgentId: "risk-auditor", reviewedAgentId: "commander", verificationStatus: "passed", recordedAtUtc: "2026-12-11T01:04:00.000Z" },
    ],
    agentMemories: { "data-scout": [{ content: "private memory content must not be projected" }] },
    agentWorkspaces: [{ agentId: "data-scout", artifacts: [{ content: "private workspace content must not be projected" }] }],
  };

  const report = createEntityCoreEmployeeActivityReport(state);
  assert.equal(report["data-scout"].assignedTaskCount, 5);
  assert.equal(report["data-scout"].completedTaskCount, 1);
  assert.equal(report["data-scout"].failedTaskCount, 1);
  assert.equal(report["data-scout"].interruptedTaskCount, 1);
  assert.equal(report["data-scout"].cancelledTaskCount, 1);
  assert.equal(report["data-scout"].waitingTaskCount, 1);
  assert.equal(report["data-scout"].checkpointCounts.completed, 1);
  assert.equal(report["data-scout"].toolReceiptCounts.succeeded, 1);
  assert.deepEqual(report["data-scout"].riskReviewCounts, { reviewed: 1, passed: 1, failed: 0 });
  assert.equal(report["data-scout"].latestCheckpoint.stepId, "collect-finance-evidence");
  assert.equal(report["quant-strategist"].assignedTaskCount, 1);
  assert.equal(report["quant-strategist"].checkpointCounts.failed, 1);
  assert.deepEqual(report["quant-strategist"].riskReviewCounts, { reviewed: 1, passed: 0, failed: 1 });
  assert.equal(report["risk-auditor"].assignedTaskCount, 2);
  assert.deepEqual(report["risk-auditor"].riskReviewCounts, { performed: 3, passed: 2, failed: 1 });
  assert.equal(report["ux-intelligence"].activeTaskCount, 1);
  assert.equal(report["ux-intelligence"].latestCheckpoint.phase, "started");
  assert.equal(report.commander.riskReviewCounts.passed, 1);
  assert.equal(report["evolution-agent"].assignedTaskCount, 0);
  assert.equal(JSON.stringify(report).includes("private memory content"), false);
  assert.equal(JSON.stringify(report).includes("private workspace content"), false);
  assert.equal(JSON.stringify(report).includes("privateText"), false);
  assert.equal(JSON.stringify(report).includes("Sensitive owner request text"), false);
  assert.equal(JSON.stringify(report).includes("Review a listed company"), false);
  assert.equal("taskQuery" in report["data-scout"].latestCheckpoint, false);
});

test("activity report ignores malformed timestamps, invalid phases and unrelated runtime data", () => {
  const report = createEntityCoreEmployeeActivityReport({
    tasks: [{
      taskId: "task-1",
      status: "completed",
      executionPlan: { steps: [{ agentId: "data-scout" }] },
    }],
    agentCheckpoints: [
      {
        agentId: "data-scout", taskId: "task-1", traceId: "trace-1", stepId: "bad-time",
        phase: "completed", attempt: 1, recordedAt: "not-a-date",
      },
      {
        agentId: "data-scout", taskId: "task-1", traceId: "trace-1", stepId: "bad-phase",
        phase: "running", attempt: 1, recordedAt: "2026-12-11T01:00:00.000Z",
      },
    ],
    nodeAgentOs: { tasks: [{ agentId: "data-scout", status: "completed" }] },
    browserAgentOs: { tasks: [{ agentId: "data-scout", status: "completed" }] },
  });
  assert.equal(report["data-scout"].assignedTaskCount, 1);
  assert.equal(report["data-scout"].checkpointCounts.completed, 0);
  assert.equal(report["data-scout"].latestCheckpoint, null);
  assert.equal(report["data-scout"].latestActivity, null);
});

test("activity report exposes only the selected owner's tasks, checkpoints, receipts and reviews", () => {
  const accountA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const accountB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const state = {
    tasks: [
      { taskId: "a-task", canonicalAccountId: accountA, status: "completed", executionPlan: { steps: [{ agentId: "data-scout" }] } },
      { taskId: "b-task", canonicalAccountId: accountB, status: "failed", executionPlan: { steps: [{ agentId: "data-scout" }] } },
      { taskId: "legacy-task", status: "completed", executionPlan: { steps: [{ agentId: "data-scout" }] } },
    ],
    agentCheckpoints: [
      { agentId: "data-scout", taskId: "a-task", traceId: "a", stepId: "a-step", phase: "completed", attempt: 1, recordedAt: "2026-12-12T01:00:00.000Z", accountId: accountA },
      { agentId: "data-scout", taskId: "b-task", traceId: "b", stepId: "b-step", phase: "failed", attempt: 1, recordedAt: "2026-12-12T02:00:00.000Z", accountId: accountB },
      { agentId: "data-scout", taskId: "legacy-task", traceId: "legacy", stepId: "legacy-step", phase: "completed", attempt: 1, recordedAt: "2026-12-12T03:00:00.000Z" },
    ],
    executionToolInvocations: [
      { agentId: "data-scout", accountId: accountA, status: "succeeded", startedAtUtc: "2026-12-12T01:00:00.000Z" },
      { agentId: "data-scout", accountId: accountB, status: "failed", startedAtUtc: "2026-12-12T02:00:00.000Z" },
    ],
    executionVerifications: [
      { reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", accountId: accountA, verificationStatus: "passed", recordedAtUtc: "2026-12-12T01:01:00.000Z" },
      { reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout", accountId: accountB, verificationStatus: "failed", recordedAtUtc: "2026-12-12T02:01:00.000Z" },
    ],
  };

  const ownerA = createEntityCoreEmployeeActivityReport(state, accountA);
  assert.equal(ownerA["data-scout"].assignedTaskCount, 1);
  assert.equal(ownerA["data-scout"].completedTaskCount, 1);
  assert.equal(ownerA["data-scout"].checkpointCounts.completed, 1);
  assert.equal(ownerA["data-scout"].checkpointCounts.failed, 0);
  assert.equal(ownerA["data-scout"].toolReceiptCounts.succeeded, 1);
  assert.deepEqual(ownerA["data-scout"].riskReviewCounts, { reviewed: 1, passed: 1, failed: 0 });

  const ownerB = createEntityCoreEmployeeActivityReport(state, accountB);
  assert.equal(ownerB["data-scout"].assignedTaskCount, 1);
  assert.equal(ownerB["data-scout"].failedTaskCount, 1);
  assert.equal(ownerB["data-scout"].checkpointCounts.failed, 1);
  assert.equal(ownerB["data-scout"].checkpointCounts.completed, 0);
  assert.equal(ownerB["data-scout"].toolReceiptCounts.failed, 1);
  assert.deepEqual(ownerB["data-scout"].riskReviewCounts, { reviewed: 1, passed: 0, failed: 1 });

  const signedOut = createEntityCoreEmployeeActivityReport(state, null);
  assert.equal(signedOut["data-scout"].assignedTaskCount, 1);
  assert.equal(signedOut["data-scout"].checkpointCounts.completed, 1);
  assert.equal(signedOut["data-scout"].checkpointCounts.failed, 0);
});
