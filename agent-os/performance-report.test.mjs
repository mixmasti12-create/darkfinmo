import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createAgentPerformanceReporter } from "./performance-report.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-performance-report-"));
  let clock = new Date("2026-12-07T12:00:00.000Z");
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite"), now: () => new Date(clock) });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return { core, setClock: value => { clock = new Date(value); }, now: () => new Date(clock) };
}


function makeResearchOutcome(core, setClock, missionId, createdAt, index, outcome) {
  setClock(createdAt);
  const task = core.enqueueTask({
    missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", complexity: "standard",
    objective: "PRIVATE operational evaluation fixture " + index,
  });
  assert.ok(core.claimTask("data-scout", task.taskId));
  if (outcome.status === "failed") {
    core.failTask({ agentId: "data-scout", taskId: task.taskId, reason: "Synthetic source-capture failure for evaluation fixture." });
  } else {
    core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { summary: "PRIVATE synthetic operational result " + index } });
    if (outcome.verificationStatus) {
      core.verifyTask({
        reviewerAgentId: "risk-auditor", taskId: task.taskId,
        passed: outcome.verificationStatus === "passed", reason: "Synthetic independent verification fixture.",
      });
    }
  }
  return task;
}
function approveResearchDoctrine(core, setClock, sourceTask) {
  setClock("2026-10-20T12:00:00.000Z");
  const review = core.recordLearningReview({
    reviewedByAgentId: "evolution-agent", status: "completed",
    summary: "A bounded source-capture process rule is ready for independent approval.",
    summaryDetails: { fixture: true },
    sourceWindowStart: "2026-10-10T00:00:00.000Z",
    candidates: [{
      title: "Revalidate source capture before completing research",
      ruleText: "Revalidate the source capture and retrieval metadata before completing a finance research task.",
      scope: "data_scout", agentIds: ["data-scout"], riskStatus: "passed",
      riskReview: { decision: "passed", explanation: "The rule is narrow and does not change permissions.", sourceConcerns: [], safetyConcerns: [] },
      sourceReferences: [{ type: "task", id: sourceTask.taskId }],
    }],
  });
  assert.equal(review.status, "completed");
  setClock("2026-11-01T00:00:00.000Z");
  const approved = core.approveDoctrineRule({ ruleId: review.candidates[0].ruleId, approvedByAgentId: "commander" });
  assert.equal(approved.status, "approved");
  return approved;
}

test("performance report summarizes source-owned task, verification and run outcomes without exposing task content", (t) => {
  const { core, setClock, now } = fixture(t);
  const mission = core.createMission({ objective: "PRIVATE mission objective must never appear in the report." });

  const completedTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    objective: "PRIVATE research objective must never appear in the report.",
  });
  core.claimNextTask("data-scout");
  setClock("2026-12-07T12:00:05.000Z");
  core.completeTask({
    agentId: "data-scout",
    taskId: completedTask.taskId,
    output: { summary: "PRIVATE report payload must never appear in the report." },
  });
  core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: completedTask.taskId,
    passed: true,
    reason: "Independent review passed.",
  });

  const queuedTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "quant-strategist",
    requestedByAgentId: "commander",
    objective: "PRIVATE quantitative objective must never appear in the report.",
  });
  const reporter = createAgentPerformanceReporter({ core, now });
  const report = reporter.generate();

  assert.equal(report.scope, "finance_only");
  assert.equal(report.sampling.allTimeTotals, false);
  assert.equal(report.sampling.sampledMissionCount, 1);
  assert.deepEqual(report.learningImpact.evaluations, [], "unapproved or absent doctrine must not produce improvement claims.");
  const dataScout = report.agents.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.taskSample.sampledTaskCount, 1);
  assert.equal(dataScout.taskSample.statusCounts.completed, 1);
  assert.equal(dataScout.taskSample.verificationCounts.passed, 1);
  assert.equal(dataScout.taskSample.completionRatio, 1);
  assert.equal(dataScout.taskSample.verificationCoverageRatio, 1);
  assert.equal(dataScout.taskSample.verificationPassRatio, 1);
  const dataScoutOutcome = report.operationalOutcomeSample.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScoutOutcome.completedDeliverableCount, 1);
  assert.equal(dataScoutOutcome.invocationBoundRiskVerifiedDeliverableCount, 0,
    "A task-level passed disposition without an exact Risk receipt must not count as verified delivery.");
  assert.equal(dataScoutOutcome.unverifiedCompletedDeliverableCount, 1);
  assert.equal(dataScoutOutcome.invocationBoundRiskVerificationRatio, 0);
  assert.equal(dataScout.runSample.statusCounts.completed, 1);
  assert.equal(dataScout.runSample.averageCompletedDurationMs, 5_000);

  const quant = report.agents.find(item => item.agentId === "quant-strategist");
  assert.equal(quant.taskSample.statusCounts.queued, 1);
  assert.equal(quant.taskSample.completionRatio, 0);
  assert.equal(quant.taskSample.verificationCoverageRatio, 0);
  assert.equal(quant.taskSample.verificationPassRatio, null);
  assert.equal(quant.toolExecutionSample.successRatio, null);

  const filtered = reporter.generate({ agentId: "data-scout" });
  assert.equal(filtered.agents.length, 1);
  assert.equal(filtered.agents[0].agentId, "data-scout");
  assert.throws(() => reporter.generate({ agentId: "not-registered" }), error => error.code === "agent_not_found");

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("PRIVATE"), false);
  assert.equal(serialized.includes(mission.missionId), false);
  assert.equal(serialized.includes(queuedTask.taskId), false);
});


test("approved Evolution doctrine receives a matched 30-day before/after outcome comparison", (t) => {
  const { core, setClock, now } = fixture(t);
  setClock("2026-10-10T00:00:00.000Z");
  const mission = core.createMission({ objective: "Synthetic operational evaluation mission." });
  const beforeOutcomes = [
    { status: "failed" }, { status: "failed" },
    { status: "completed", verificationStatus: "failed" },
    { status: "completed", verificationStatus: "passed" },
    { status: "completed", verificationStatus: "passed" },
  ];
  const beforeTasks = beforeOutcomes.map((outcome, index) =>
    makeResearchOutcome(core, setClock, mission.missionId,
      new Date(Date.parse("2026-10-10T00:00:00.000Z") + index * 86_400_000).toISOString(),
      index, outcome));
  approveResearchDoctrine(core, setClock, beforeTasks[0]);
  for (let index = 0; index < 5; index += 1) {
    makeResearchOutcome(core, setClock, mission.missionId,
      new Date(Date.parse("2026-11-02T00:00:00.000Z") + index * 86_400_000).toISOString(),
      index + 5, { status: "completed", verificationStatus: "passed" });
  }
  setClock("2026-12-02T12:00:00.000Z");
  const report = createAgentPerformanceReporter({ core, now }).generate();
  assert.equal(report.learningImpact.runtime, "node-agent-os");
  assert.equal(report.learningImpact.scope, "finance_only");
  const evaluation = report.learningImpact.evaluations[0];
  assert.equal(evaluation.status, "measured");
  assert.equal(evaluation.windowDays, 30);
  assert.equal(evaluation.minimumTasksPerWindow, 5);
  assert.equal(evaluation.cohorts.length, 1);
  const cohort = evaluation.cohorts[0];
  assert.equal(cohort.agentId, "data-scout");
  assert.equal(cohort.taskType, "finance_research");
  assert.equal(cohort.complexity, "standard");
  assert.equal(cohort.status, "measured");
  assert.equal(cohort.before.taskCount, 5);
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
  const serialized = JSON.stringify(report.learningImpact);
  assert.equal(serialized.includes("PRIVATE"), false);
  assert.equal(serialized.includes(beforeTasks[0].taskId), false);
  assert.match(report.learningImpact.interpretation, /do not establish that a doctrine caused a change/);
});

test("learning impact withholds deltas while the follow-up window is open or under-sampled", (t) => {
  const { core, setClock, now } = fixture(t);
  setClock("2026-10-10T00:00:00.000Z");
  const mission = core.createMission({ objective: "Synthetic incomplete outcome evaluation mission." });
  const beforeTasks = Array.from({ length: 5 }, (_, index) =>
    makeResearchOutcome(core, setClock, mission.missionId,
      new Date(Date.parse("2026-10-10T00:00:00.000Z") + index * 86_400_000).toISOString(),
      index, { status: "completed", verificationStatus: "passed" }));
  approveResearchDoctrine(core, setClock, beforeTasks[0]);
  makeResearchOutcome(core, setClock, mission.missionId,
    "2026-11-02T00:00:00.000Z", 6, { status: "completed", verificationStatus: "passed" });
  setClock("2026-11-15T12:00:00.000Z");
  let evaluation = createAgentPerformanceReporter({ core, now }).generate().learningImpact.evaluations[0];
  assert.equal(evaluation.status, "observation_window_open");
  assert.equal(evaluation.cohorts[0].after.provisional, true);
  assert.equal(evaluation.cohorts[0].deltas, null);
  setClock("2026-12-02T12:00:00.000Z");
  evaluation = createAgentPerformanceReporter({ core, now }).generate().learningImpact.evaluations[0];
  assert.equal(evaluation.status, "insufficient_followup_sample");
  assert.equal(evaluation.cohorts[0].after.taskCount, 1);
  assert.equal(evaluation.cohorts[0].deltas, null);
});

test("performance reporter rejects missing core dependencies", () => {
  assert.throws(() => createAgentPerformanceReporter(), /persistent Agent OS core/);
});
