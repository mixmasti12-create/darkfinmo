import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserLearningImpactReport } from "../src/browser-agent-os/learning-impact.mjs";

const APPROVED_AT = "2026-11-01T00:00:00.000Z";
const MISSION_ID = "browser-mission-learning-impact";

function task(taskId, createdAt, overrides = {}) {
  return {
    taskId, missionId: MISSION_ID,
    agentId: "data-scout",
    taskType: "finance_research",
    complexity: "standard",
    status: "completed",
    verificationStatus: "passed",
    createdAt,
    objective: "PRIVATE task objective " + taskId,
    output: { privateResult: "PRIVATE task output " + taskId },
    ...overrides,
  };
}
function rule(sourceReferences, overrides = {}) {
  return {
    ruleId: "browser-rule-approved-1",
    missionId: MISSION_ID,
    scope: "agent_private",
    agentIds: ["data-scout"],
    sourceReferences,
    status: "approved",
    riskStatus: "passed",
    approvedByAgentId: "commander",
    approvedAt: APPROVED_AT,
    title: "PRIVATE doctrine title",
    ruleText: "PRIVATE doctrine content",
    ...overrides,
  };
}
function beforeAndAfterTasks() {
  const beforeDates = [
    "2026-10-10T00:00:00.000Z",
    "2026-10-12T00:00:00.000Z",
    "2026-10-14T00:00:00.000Z",
    "2026-10-16T00:00:00.000Z",
    "2026-10-18T00:00:00.000Z",
    "2026-10-20T00:00:00.000Z",
  ];
  const before = [
    { status: "failed", verificationStatus: "pending" },
    { status: "blocked", verificationStatus: "pending" },
    { status: "completed", verificationStatus: "passed" },
    { status: "completed", verificationStatus: "passed" },
    { status: "completed", verificationStatus: "failed" },
    { status: "completed", verificationStatus: "pending" },
  ].map((outcome, index) => task("before-" + index, beforeDates[index], outcome));
  const after = Array.from({ length: 5 }, (_, index) =>
    task("after-" + index, new Date(Date.parse("2026-11-02T00:00:00.000Z") + index * 2 * 86_400_000).toISOString()));
  return [...before, ...after];
}

test("Browser Evolution impact measures approved doctrine using exact matched 30-day cohorts", () => {
  const tasks = beforeAndAfterTasks();
  const report = createBrowserLearningImpactReport({
    doctrine: [rule([{ type: "task", id: "before-2" }])],
    tasks,
    now: "2026-12-02T00:00:00.000Z",
  });
  assert.equal(report.runtime, "browser-agent-os");
  assert.equal(report.scope, "finance_only");
  assert.equal(report.method, "matched_agent_task_type_complexity_before_after");
  assert.equal(report.evaluations.length, 1);
  const evaluation = report.evaluations[0];
  assert.equal(evaluation.status, "measured");
  assert.equal(evaluation.windowDays, 30);
  assert.equal(evaluation.minimumTasksPerWindow, 5);
  const cohort = evaluation.cohorts[0];
  assert.equal(cohort.agentId, "data-scout");
  assert.equal(cohort.taskType, "finance_research");
  assert.equal(cohort.complexity, "standard");
  assert.equal(cohort.status, "measured");
  assert.equal(cohort.before.taskCount, 5);
  assert.equal(cohort.before.excludedTaskCount, 1);
  assert.equal(cohort.after.taskCount, 5);
  assert.equal(cohort.before.completionRate, 0.6);
  assert.equal(cohort.after.completionRate, 1);
  assert.equal(cohort.before.recordedVerificationCoverageRate, 0.6);
  assert.equal(cohort.before.recordedVerificationPassRate, 0.6667);
  assert.equal(cohort.after.recordedVerificationPassRate, 1);
  assert.equal(cohort.deltas.completionRatePercentagePoints, 40);
  assert.equal(cohort.deltas.recordedVerificationCoveragePercentagePoints, 40);
  assert.equal(cohort.deltas.recordedVerificationPassPercentagePoints, 33.33);
  assert.equal(cohort.after.provisional, false);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("PRIVATE"), false);
  assert.equal(serialized.includes("before-2"), false);
  assert.match(report.interpretation, /do not establish that doctrine caused a change/);
  assert.match(report.interpretation, /Browser records are not pooled with Node Agent OS or Entity Core/);
});

test("Browser Evolution impact excludes unapproved, rejected and non-risk-passed doctrine", () => {
  const tasks = beforeAndAfterTasks();
  const report = createBrowserLearningImpactReport({
    doctrine: [
      rule([{ type: "task", id: "before-2" }], { ruleId: "candidate", status: "candidate" }),
      rule([{ type: "task", id: "before-2" }], { ruleId: "risk-needed", riskStatus: "needs_review" }),
      rule([{ type: "task", id: "before-2" }], { ruleId: "not-commander-approved", approvedByAgentId: null }),
      rule([{ type: "task", id: "before-2" }], { ruleId: "wrong-scope", scope: "global" }),
    ],
    tasks,
    now: "2026-12-02T00:00:00.000Z",
  });
  assert.deepEqual(report.evaluations, []);
});

test("Browser Evolution impact derives source cohort from evidence, calculation, run and trace records", () => {
  const tasks = beforeAndAfterTasks();
  const report = createBrowserLearningImpactReport({
    doctrine: [rule([
      { type: "evidence", id: "fact-before" },
      { type: "calculation", id: "calc-before" },
      { type: "run", id: "run-before" },
      { type: "trace", id: "trace-before" },
    ])],
    tasks,
    evidence: [{ factId: "fact-before", taskId: "before-2", missionId: MISSION_ID }],
    calculations: [{ calcId: "calc-before", taskId: "before-2", missionId: MISSION_ID }],
    runs: [{ runId: "run-before", taskId: "before-2", missionId: MISSION_ID }],
    traces: [{ traceId: "trace-before", taskId: "before-2", missionId: MISSION_ID }],
    now: "2026-12-02T00:00:00.000Z",
  });
  assert.equal(report.evaluations[0].status, "measured");
  assert.equal(report.evaluations[0].sourceTaskCohortCount, 1);
  assert.equal(report.evaluations[0].cohorts.length, 1);
});

test("Browser Evolution impact withholds deltas for an open or under-sampled follow-up window", () => {
  const tasks = beforeAndAfterTasks();
  const sourceReferences = [{ type: "task", id: "before-2" }];
  const open = createBrowserLearningImpactReport({
    doctrine: [rule(sourceReferences)],
    tasks: tasks.filter((item) => !item.taskId.startsWith("after-")),
    now: "2026-11-15T00:00:00.000Z",
  }).evaluations[0];
  assert.equal(open.status, "observation_window_open");
  assert.equal(open.cohorts[0].after.provisional, true);
  assert.equal(open.cohorts[0].deltas, null);

  const closedButUnderSampled = createBrowserLearningImpactReport({
    doctrine: [rule(sourceReferences)],
    tasks: tasks.slice(0, 7),
    now: "2026-12-02T00:00:00.000Z",
  }).evaluations[0];
  assert.equal(closedButUnderSampled.status, "insufficient_followup_sample");
  assert.equal(closedButUnderSampled.cohorts[0].after.taskCount, 1);
  assert.equal(closedButUnderSampled.cohorts[0].deltas, null);
});

test("Browser Evolution impact keeps unmatched complexities separate and refuses incomplete source cohorts", () => {
  const tasks = beforeAndAfterTasks().map((item) =>
    item.taskId.startsWith("after-") ? { ...item, complexity: "complex" } : item);
  const mismatched = createBrowserLearningImpactReport({
    doctrine: [rule([{ type: "task", id: "before-2" }])],
    tasks,
    now: "2026-12-02T00:00:00.000Z",
  }).evaluations[0];
  assert.equal(mismatched.status, "insufficient_followup_sample");
  assert.equal(mismatched.cohorts[0].after.taskCount, 0);

  const unavailable = createBrowserLearningImpactReport({
    doctrine: [rule([{ type: "task", id: "missing-task" }])],
    tasks,
    now: "2026-12-02T00:00:00.000Z",
  }).evaluations[0];
  assert.equal(unavailable.status, "source_task_cohort_unavailable");
  assert.equal(unavailable.cohorts.length, 0);
});

test("Browser Evolution impact flags bounded task and approved-rule samples instead of hiding truncation", () => {
  const tasks = [
    task("source", "2026-10-10T00:00:00.000Z"),
    ...Array.from({ length: 501 }, (_, index) =>
      task("newer-" + index, new Date(Date.parse("2026-11-02T00:00:00.000Z") + index * 1000).toISOString())),
  ];
  const doctrine = Array.from({ length: 51 }, (_, index) =>
    rule([{ type: "task", id: "source" }], {
      ruleId: "rule-" + index,
      approvedAt: new Date(Date.parse(APPROVED_AT) + index * 1000).toISOString(),
    }));
  const report = createBrowserLearningImpactReport({
    doctrine,
    tasks,
    now: "2026-12-02T00:00:00.000Z",
  });
  assert.equal(report.sampling.rulesMayBeTruncated, true);
  assert.equal(report.sampling.approvedRuleCount, 51);
  assert.equal(report.sampling.sampleMayBeTruncated, true);
  assert.equal(report.sampling.truncatedAgentCount, 1);
  assert.equal(report.evaluations.length, 50);
  assert.equal(report.evaluations[0].status, "sample_truncated");
  assert.equal(report.evaluations[0].cohorts[0].deltas, null);
});
