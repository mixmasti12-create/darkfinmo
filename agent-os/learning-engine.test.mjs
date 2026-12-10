import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAgentOS } from "./core.mjs";
import { createLearningEngine } from "./learning-engine.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-learning-engine-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: "Review source and task execution quality for finance research." });
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official finance source record retrieved for the mission.",
    sourceLocation: "https://www.rbi.org.in/press",
    retrievedAtUtc: new Date().toISOString(), ttlSeconds: 3600,
    content: "Official source excerpt.",
  });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Review primary-source publication freshness." });
  const claimed = core.claimTask("data-scout", task.taskId);
  assert.ok(claimed, "fixture task must be claimed before it can become learning evidence");
  core.failTask({
    agentId: "data-scout", taskId: task.taskId,
    reason: "Synthetic fixture failure: source freshness review could not be completed.",
  });
  const trace = core.listTrace({ missionId: mission.missionId })[0];
  return { core, mission, fact, task: core.getTask(task.taskId), trace, dir };
}
function fakeModels(options = {}) {
  const calls = [];
  const requests = [];
  const modelCentre = {
    listAssignments: () => [
      { agentId: "evolution-agent", modelName: "local-evolution", modelAvailable: options.evolutionAvailable !== false },
      { agentId: "risk-auditor", modelName: "local-risk", modelAvailable: options.riskAvailable !== false },
    ],
    async generate(input) {
      calls.push(input.agentId);
      requests.push(input);
      if (input.agentId === "evolution-agent") {
        return { output: {
          summary: "A repeated source-freshness issue suggests a narrow research operating rule.",
          rules: [{
            title: "Recheck source freshness before current-use claims",
            ruleText: "Before using a source for a current financial claim, verify that its retrieval timestamp is within the declared freshness window and prefer the original official publication.",
            scope: "data_scout",
            agentIds: ["data-scout"],
            reason: "One recent mission records an official-source retrieval and the task asks for primary-source freshness review.",
            sourceReferences: options.sourceReferences ?? (options.invalidReference
              ? [{ type: "fact", id: "fact_not_in_ledger" }]
              : [{ type: "fact", id: options.factId }, { type: "task", id: options.taskId }]),
          }],
        } };
      }
      return { output: {
        decision: options.riskDecision ?? "passed",
        explanation: options.riskExplanation ?? "The rule is narrow, source-backed and does not expand any permissions.",
        sourceConcerns: options.sourceConcerns ?? [],
        safetyConcerns: options.safetyConcerns ?? [],
      } };
    },
    async generateLearningReview(input) {
      return modelCentre.generate({ ...input, agentId: "evolution-agent" });
    },
  };
  return { modelCentre, calls, requests };
}

test("Evolution Agent proposes a doctrine rule, Risk Auditor reviews it and Commander approval stays explicit", async (t) => {
  const { core, mission, fact, task } = fixture(t);
  const { modelCentre, calls } = fakeModels({ factId: fact.factId, taskId: task.taskId });
  const engine = createLearningEngine({ core, modelCentre });
  const result = await engine.runReview({ force: true });
  assert.equal(result.status, "completed");
  assert.equal(result.candidateCount, 1);
  assert.deepEqual(calls, ["evolution-agent", "risk-auditor"]);
  assert.equal(result.candidates[0].riskStatus, "passed");
  assert.equal(result.candidates[0].status, "candidate");
  assert.equal(core.listMemory("data-scout").length, 0);
  assert.equal(core.getLearningStatus().pendingRules, 1);
  assert.equal(core.listLearningReviews()[0].reviewId, result.reviewId);
  assert.equal(core.listLearningReviews()[0].reviewedByAgentId, "evolution-agent");
  const evolutionMemory = core.listMemory("evolution-agent");
  assert.equal(evolutionMemory.length, 1);
  assert.equal(evolutionMemory[0].memoryType, "lesson");
  assert.match(evolutionMemory[0].content, new RegExp(result.reviewId));
  assert.deepEqual(evolutionMemory[0].evidenceIds, [fact.factId]);
  const approved = core.approveDoctrineRule({ ruleId: result.candidates[0].ruleId });
  assert.equal(approved.status, "approved");
  assert.equal(core.listMemory("data-scout")[0].memoryType, "validated_rule");
  assert.match(core.listMemory("data-scout")[0].content, /Before using a source for a current financial claim/);
  assert.equal(core.getLearningStatus().approvedRules, 1);
});

test("learning review records a blocked state when Evolution Agent or Risk Auditor lacks an installed local model", async (t) => {
  const { core } = fixture(t);
  const { modelCentre, calls } = fakeModels({ evolutionAvailable: false });
  const engine = createLearningEngine({ core, modelCentre });
  const result = await engine.runReview({ force: true });
  assert.equal(result.status, "blocked");
  assert.equal(result.review.status, "blocked");
  assert.deepEqual(calls, []);
  assert.equal(core.getLearningStatus().latestReview.status, "blocked");
});

test("Risk Auditor can hold a candidate for review instead of making it doctrine", async (t) => {
  const { core, fact, task } = fixture(t);
  const { modelCentre } = fakeModels({
    factId: fact.factId, taskId: task.taskId,
    riskDecision: "needs_review",
    sourceConcerns: ["Publication date needs primary-document confirmation."],
  });
  const engine = createLearningEngine({ core, modelCentre });
  const result = await engine.runReview({ force: true });
  assert.equal(result.candidates[0].riskStatus, "needs_review");
  assert.throws(() => core.approveDoctrineRule({ ruleId: result.candidates[0].ruleId }), error => error.code === "doctrine_risk_review_required");
  assert.equal(core.listMemory("data-scout").length, 0);
});

test("learning engine rejects source IDs not present in its bounded review window", async (t) => {
  const { core } = fixture(t);
  const { modelCentre } = fakeModels({ invalidReference: true });
  const engine = createLearningEngine({ core, modelCentre });
  const result = await engine.runReview({ force: true });
  assert.equal(result.candidateCount, 0);
  assert.equal(result.status, "no_candidates");
  assert.equal(result.rejectedByValidation.length, 1);
  assert.equal(result.rejectedByValidation[0].reason.includes("missing"), true);
});


function createFailedToolTask(core, mission, { errorCode = "public_search_unavailable", toolId = "finance.public_search", attempts = 1 } = {}) {
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    requestedByAgentId: "commander", taskType: "finance_research",
    objective: "Retry an official public-source search task.",
  });
  assert.ok(core.claimTask("data-scout", task.taskId));
  const run = core.listRuns({ taskId: task.taskId, limit: 1 })[0];
  const invocations = [];
  for (let stepNumber = 1; stepNumber <= attempts; stepNumber += 1) {
    const invocation = core.startToolInvocation({
      agentId: "data-scout", taskId: task.taskId, missionId: mission.missionId,
      runId: run.runId, toolId, stepNumber, input: { query: "synthetic query" },
    });
    invocations.push(core.failToolInvocation({
      invocationId: invocation.invocationId, agentId: "data-scout", errorCode,
    }));
  }
  core.failTask({ agentId: "data-scout", taskId: task.taskId, reason: "Synthetic public search task failed." });
  return { task: core.getTask(task.taskId), invocation: invocations[0], invocations };
}

test("Evolution Agent detects repeated tool failures only across two distinct terminal tasks and cites exact invocations", async (t) => {
  const { core, mission } = fixture(t);
  const first = createFailedToolTask(core, mission, { attempts: 3 });
  const second = createFailedToolTask(core, mission);
  const sourceReferences = [
    { type: "invocation", id: first.invocation.invocationId },
    { type: "invocation", id: second.invocation.invocationId },
  ];
  const { modelCentre, calls, requests } = fakeModels({ sourceReferences });
  const engine = createLearningEngine({ core, modelCentre, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const result = await engine.runReview({ force: true });
  assert.equal(result.candidateCount, 1);
  assert.deepEqual(calls, ["evolution-agent", "risk-auditor"]);
  const prompt = JSON.parse(requests[0].messages[1].content);
  const patterns = prompt.observations.repeatedToolFailurePatterns;
  assert.equal(patterns.length, 1);
  assert.equal(patterns[0].distinctTaskCount, 2);
  assert.equal(new Set(patterns[0].taskIds).size, 2);
  assert.equal(new Set(patterns[0].invocations.map(item => item.taskId)).size, 2,
    "the bounded evidence sample must include at least one failed invocation from each distinct task");
  assert.equal(patterns[0].toolId, "finance.public_search");
  assert.equal(patterns[0].errorCode, "public_search_unavailable");
  assert.equal(JSON.stringify(prompt).includes("synthetic query"), false);
  assert.equal(result.candidates[0].riskStatus, "passed");
  assert.deepEqual(result.candidates[0].sourceReferences, sourceReferences);
});

test("Evolution Agent rejects a single failed tool invocation as a recurring failure pattern", async (t) => {
  const { core, mission } = fixture(t);
  const onlyFailure = createFailedToolTask(core, mission);
  const { modelCentre, calls } = fakeModels({
    sourceReferences: [{ type: "invocation", id: onlyFailure.invocation.invocationId }],
  });
  const engine = createLearningEngine({ core, modelCentre, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const result = await engine.runReview({ force: true });
  assert.equal(result.candidateCount, 0);
  assert.equal(result.status, "no_candidates");
  assert.equal(result.rejectedByValidation.length, 1);
  assert.match(result.rejectedByValidation[0].reason, /two distinct terminal tasks/i);
  assert.deepEqual(calls, ["evolution-agent"], "Risk Auditor must not review a one-task recurrence claim");
});

test("Evolution Agent does not count multiple failed invocations in one task as recurrence", async (t) => {
  const { core, mission } = fixture(t);
  const retries = createFailedToolTask(core, mission, { attempts: 2 });
  const { modelCentre, calls } = fakeModels({
    sourceReferences: retries.invocations.map(item => ({ type: "invocation", id: item.invocationId })),
  });
  const engine = createLearningEngine({ core, modelCentre, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const result = await engine.runReview({ force: true });
  assert.equal(result.candidateCount, 0);
  assert.equal(result.rejectedByValidation.length, 1);
  assert.match(result.rejectedByValidation[0].reason, /two distinct terminal tasks/i);
  assert.deepEqual(calls, ["evolution-agent"], "Risk Auditor must not review retries mislabelled as independent recurrence");
});

test("automatic learning review respects the 24-hour cadence after a completed review", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-learning-cadence-"));
  let clock = new Date("2026-12-01T04:00:00.000Z");
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite"), now: () => new Date(clock) });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: "Record a trace-backed learning review." });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Produce a first-party task trace." });
  const trace = core.listTrace({ missionId: mission.missionId })[0];
  core.recordLearningReview({
    status: "no_candidates", summary: "Nothing repeatable passed the review.",
    sourceWindowStart: "2026-11-30T04:00:00.000Z",
    candidates: [],
  });
  const modelCentre = {
    listAssignments: () => [],
    generate: async () => { throw new Error("The model should not run before the daily interval expires."); },
    generateLearningReview: async () => { throw new Error("The learning model should not run before the daily interval expires."); },
  };
  const engine = createLearningEngine({ core, modelCentre, now: () => new Date(clock) });
  assert.equal((await engine.runIfDue()).status, "not_due");
  clock = new Date(clock.getTime() + 86_401_000);
  assert.equal((await engine.runIfDue()).status, "blocked");
});


test("Evolution Agent cannot cite queued or running tasks, active runs or their trace events", async (t) => {
  const { core, mission, fact } = fixture(t);
  const queuedTask = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    objective: "A queued task that has not produced an outcome.",
  });
  const runningTask = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    objective: "A running task that has not reached a terminal outcome.",
  });
  const runningClaim = core.claimTask("data-scout", runningTask.taskId);
  assert.ok(runningClaim);
  const activeRun = core.listRuns({ taskId: runningTask.taskId, limit: 1 })[0];
  const activeTrace = core.listTrace({ missionId: mission.missionId, limit: 20 })
    .find(event => event.taskId === runningTask.taskId && event.eventType === "task.claimed");
  assert.ok(activeRun);
  assert.equal(activeRun.status, "running");
  assert.ok(activeTrace);

  const completedButUnreviewed = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    objective: "A completed deliverable whose Risk disposition is still pending.",
  });
  assert.ok(core.claimTask("data-scout", completedButUnreviewed.taskId));
  core.completeTask({
    agentId: "data-scout", taskId: completedButUnreviewed.taskId,
    output: { summary: "Synthetic completed output with no independent Risk result." },
  });
  const unreviewedRun = core.listRuns({ taskId: completedButUnreviewed.taskId, limit: 1 })[0];
  const unreviewedTrace = core.listTrace({ missionId: mission.missionId, limit: 20 })
    .find(event => event.taskId === completedButUnreviewed.taskId && event.eventType === "task.completed");
  assert.equal(core.getTask(completedButUnreviewed.taskId).verificationStatus, "pending");
  assert.equal(unreviewedRun.status, "completed");
  assert.ok(unreviewedTrace);

  const { modelCentre, calls } = fakeModels({
    factId: fact.factId,
    taskId: queuedTask.taskId,
  });
  const engine = createLearningEngine({ core, modelCentre });
  const result = await engine.runReview({ force: true });
  assert.equal(result.candidateCount, 0);
  assert.equal(result.rejectedByValidation.length, 1);
  assert.match(result.rejectedByValidation[0].reason, /missing|not present/i);
  assert.deepEqual(calls, ["evolution-agent"], "Risk Auditor must not be asked to review an inadmissible proposal");

  const candidate = reference => ({
    title: "Require a completed operational outcome",
    ruleText: "Use only terminal task outcomes as sources for organizational learning.",
    scope: "data_scout",
    agentIds: ["data-scout"],
    sourceReferences: [reference],
    riskStatus: "passed",
    riskReview: { decision: "passed", explanation: "Synthetic test receipt." },
  });
  const recordReview = reference => core.recordLearningReview({
    reviewedByAgentId: "evolution-agent",
    status: "completed",
    summary: "A bounded learning eligibility test.",
    candidates: [candidate(reference)],
  });
  assert.throws(
    () => recordReview({ type: "task", id: queuedTask.taskId }),
    error => error.code === "learning_task_not_terminal",
  );
  assert.throws(
    () => recordReview({ type: "task", id: runningTask.taskId }),
    error => error.code === "learning_task_not_terminal",
  );
  assert.throws(
    () => recordReview({ type: "run", id: activeRun.runId }),
    error => error.code === "learning_run_not_terminal",
  );
  assert.throws(
    () => recordReview({ type: "trace", id: activeTrace.traceId }),
    error => error.code === "learning_trace_not_terminal",
  );
  const unreviewedModels = fakeModels({
    factId: fact.factId,
    taskId: completedButUnreviewed.taskId,
  });
  const unreviewedEngine = createLearningEngine({ core, modelCentre: unreviewedModels.modelCentre });
  const unreviewedResult = await unreviewedEngine.runReview({ force: true });
  assert.equal(unreviewedResult.candidateCount, 0);
  assert.equal(unreviewedResult.rejectedByValidation.length, 1,
    "a completed deliverable with pending Risk status must not be indexed as a learning source");
  assert.deepEqual(unreviewedModels.calls, ["evolution-agent"],
    "Risk Auditor must not review a proposal built from an unverified deliverable");

  assert.throws(
    () => recordReview({ type: "task", id: completedButUnreviewed.taskId }),
    error => error.code === "learning_task_not_terminal",
  );
  assert.throws(
    () => recordReview({ type: "run", id: unreviewedRun.runId }),
    error => error.code === "learning_run_not_terminal",
  );
  assert.throws(
    () => recordReview({ type: "trace", id: unreviewedTrace.traceId }),
    error => error.code === "learning_trace_not_terminal",
  );
});

test("Node Evolution learning is accountable to the separate advisory business capability", async () => {
  const { core } = fixture({ after() {} });
  const engine = createLearningEngine({
    core,
    modelCentre: {
      listAssignments: () => [],
      generate: async () => { throw new Error("The learning models must not be invoked in this contract-only test."); },
      generateLearningReview: async () => { throw new Error("The learning models must not be invoked in this contract-only test."); },
    },
  });
  assert.equal(engine.status().due, false);
  const source = await (await import("node:fs/promises")).readFile(
    new URL("./learning-engine.mjs", import.meta.url), "utf8",
  );
  assert.match(source, /workUnitType: "learning-review", agentId: "evolution-agent"/);
  assert.match(source, /business_capability_assignment_denied/);
});
