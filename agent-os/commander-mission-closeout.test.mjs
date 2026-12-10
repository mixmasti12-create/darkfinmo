import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createAgentRuntime } from "./runtime.mjs";
import { buildCommanderMissionReadiness, createTrustedToolExecutors } from "./tool-adapters.mjs";
import { createAgentPerformanceReporter } from "./performance-report.mjs";

const NOW = "2026-12-09T01:00:00.000Z";
const SOURCE_URL = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=synthetic";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-commander-closeout-"));
  let currentNow = NOW;
  const clock = () => new Date(currentNow);
  const core = createAgentOS({
    dbPath: join(dir, "agent-os.sqlite"),
    now: clock,
  });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return {
    core,
    dir,
    clock,
    setNow(value) {
      const parsed = new Date(value);
      if (!Number.isFinite(parsed.getTime())) throw new Error("Test clock requires a valid timestamp.");
      currentNow = parsed.toISOString();
    },
  };
}

function parseRuntimePayload(input) {
  const prompt = input.messages.at(-1)?.content ?? "";
  const start = prompt.indexOf("{");
  if (start < 0) throw new Error("Runtime did not provide its structured task payload.");
  return JSON.parse(prompt.slice(start));
}

function action(decision, fields = {}) {
  return {
    decision,
    actionSummary: fields.actionSummary ?? "Complete the next bounded employee responsibility.",
    toolId: fields.toolId ?? "",
    toolInput: fields.toolInput ?? {},
    resultSummary: fields.resultSummary ?? (decision === "complete" ? "The assigned work is complete." : ""),
    evidenceFactIds: fields.evidenceFactIds ?? [],
  };
}

test("Commander withholds mission review until the exact Data Scout deliverable has a persisted independent Risk receipt", async (t) => {
  const { core, clock, setNow } = fixture(t);
  const businessMission = core.createMission({
    createdByAgentId: "commander",
    objective: "Research official central-bank policy and financial-market information for a finance briefing.",
  });
  const commandMission = core.createMission({
    createdByAgentId: "commander",
    objective: "Coordinate and review the finance mission using read-only closeout evidence.",
  });
  const planningTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: commandMission.missionId,
    agentId: "commander",
    taskType: "mission_planning",
    complexity: "standard",
    objective: "Inspect the target finance mission and assign the exact Data Scout research dependency.",
    input: { targetMissionId: businessMission.missionId },
  });

  const modelCalls = [];
  const modelCentre = {
    listAssignments: () => [
      { agentId: "commander", modelName: "local-commander-test", modelAvailable: true },
      { agentId: "data-scout", modelName: "local-data-scout-test", modelAvailable: true },
      { agentId: "quant-strategist", modelName: "local-quant-test", modelAvailable: true },
      { agentId: "risk-auditor", modelName: "local-risk-test", modelAvailable: true },
    ],
    async generate(input) {
      const payload = parseRuntimePayload(input);
      const agentId = input.agentId;
      const taskType = payload.task?.type;
      const step = payload.currentStep;
      modelCalls.push({ agentId, taskType, step, taskId: payload.task?.taskId });

      if (agentId === "commander" && taskType === "mission_planning") {
        if (step === 1) return { output: action("call_tool", {
          actionSummary: "Inspect the exact target finance mission before assigning work.",
          toolId: "commander.mission.inspect",
          toolInput: { missionId: businessMission.missionId },
        }) };
        if (step === 2) return { output: action("call_tool", {
          actionSummary: "Assign one bounded official-source research task to Data Scout.",
          toolId: "commander.assign.specialist",
          toolInput: {
            agentId: "data-scout",
            missionId: businessMission.missionId,
            taskType: "finance_research",
            objective: "Capture an official central-bank policy source lead with its retrieval timestamp.",
            priority: 3,
            taskInput: { query: "RBI policy rate official financial release" },
          },
        }) };
        return { output: action("complete", {
          resultSummary: "Assigned the Data Scout dependency. Specialist execution and independent review remain separate stages.",
        }) };
      }

      if (agentId === "data-scout" && taskType === "finance_research") {
        if (step === 1) return { output: action("call_tool", {
          actionSummary: "Search the approved official finance-source domain for the requested policy release.",
          toolId: "finance.public_search",
          toolInput: { query: "RBI policy rate official financial release", limit: 1 },
        }) };
        return { output: action("complete", {
          resultSummary: "Captured one synthetic official-domain search lead with source URL and retrieval metadata. Its claim remains unverified.",
        }) };
      }

      if (agentId === "quant-strategist" && taskType === "finance_calculation") {
        if (step === 1) return { output: action("call_tool", {
          actionSummary: "Calculate the bounded hypothetical percentage change using Quant's deterministic calculator.",
          toolId: "quant.decimal.calculate",
          toolInput: { operation: "percent_change", fromValue: 100, toValue: 105 },
        }) };
        return { output: action("complete", {
          resultSummary: "Stored the reproducible 5% hypothetical calculation. This is arithmetic only, not a market observation or forecast.",
        }) };
      }

      if (agentId === "risk-auditor" && taskType === "risk_review") {
        if (step === 1) return { output: action("call_tool", {
          actionSummary: "Independently verify the exact completed target task and persisted artifact lineage.",
          toolId: "risk.artifact.verify",
          toolInput: { targetTaskId: payload.task.input.targetTaskId },
        }) };
        return { output: action("complete", {
          resultSummary: "Completed the independent artifact-integrity review using the registered Risk verifier.",
        }) };
      }

      if (agentId === "commander" && taskType === "mission_closeout_review") {
        if (step === 1) return { output: action("call_tool", {
          actionSummary: "Reinspect the finance mission after specialist execution and Risk review.",
          toolId: "commander.mission.inspect",
          toolInput: { missionId: businessMission.missionId },
        }) };
        return { output: action("complete", {
          resultSummary: "Reviewed the persisted closeout-readiness result. The mission remains open for explicit Commander/owner disposition.",
        }) };
      }

      throw new Error("Unexpected model request: " + agentId + " / " + taskType + " / step " + step);
    },
  };

  const trustedToolExecutors = createTrustedToolExecutors({
    core,
    now: clock,
    webSearch: {
      async search(query) {
        assert.match(query, /RBI|policy|financial/i);
        return {
          provider: "synthetic-public-search",
          searchNode: "synthetic-official-finance",
          searchStrategy: "fixture_only",
          searchSourceCount: 1,
          searchSources: [{ name: "synthetic-public-search", type: "search", status: "ok", resultCount: 1 }],
          retrievedAt: NOW,
          results: [{
            title: "Synthetic Reserve Bank policy release",
            url: SOURCE_URL,
            snippet: "Synthetic fixture only; no factual claim is made.",
            engine: "fixture",
            retrievedAt: NOW,
            searchProviders: ["synthetic-public-search"],
          }],
        };
      },
    },
  });
  const runtime = createAgentRuntime({ core, modelCentre, toolExecutors: trustedToolExecutors });

  const planningResult = await runtime.runTask("commander", planningTask.taskId);
  assert.equal(planningResult.status, "completed");
  assert.deepEqual(
    planningResult.artifact.toolResults.map(item => item.toolId),
    ["commander.mission.inspect", "commander.assign.specialist"],
  );

  const assignedTask = core.getMission(businessMission.missionId).tasks.find(item => item.agentId === "data-scout");
  assert.ok(assignedTask);
  assert.equal(assignedTask.status, "queued");

  const inspectContext = {
    agentId: "commander",
    missionId: commandMission.missionId,
    missionObjective: commandMission.objective,
  };
  const inspect = trustedToolExecutors["commander.mission.inspect"];
  const queuedReadiness = (await inspect({ missionId: businessMission.missionId }, inspectContext)).result.closeoutReadiness;
  assert.equal(queuedReadiness.status, "work_in_progress");
  assert.equal(queuedReadiness.pendingTaskCount, 1);
  assert.equal(queuedReadiness.missionCompletionChanged, false);

  const scoutResult = await runtime.runTask("data-scout", assignedTask.taskId);
  assert.equal(scoutResult.status, "completed");
  assert.equal(scoutResult.artifact.agentId, "data-scout");
  assert.equal(scoutResult.artifact.evidenceFactIds.length, 1);
  assert.equal(scoutResult.artifact.toolResults[0].toolId, "finance.public_search");
  assert.equal(core.getTask(assignedTask.taskId).verificationStatus, "pending");

  const awaitingRisk = (await inspect({ missionId: businessMission.missionId }, inspectContext)).result.closeoutReadiness;
  assert.equal(awaitingRisk.status, "awaiting_independent_risk_review");
  assert.equal(awaitingRisk.pendingTaskCount, 0);
  assert.equal(awaitingRisk.unverifiedCompletedDeliverableCount, 1);
  assert.equal(awaitingRisk.readyForCommanderReview, false);
  assert.equal(awaitingRisk.missionCompletionChanged, false);

  const sourceRiskTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: businessMission.missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently verify Data Scout's completed finance-research source-capture artifact.",
    input: { targetTaskId: assignedTask.taskId },
  });
  const sourceRiskResult = await runtime.runTask("risk-auditor", sourceRiskTask.taskId);
  assert.equal(sourceRiskResult.status, "completed");
  assert.equal(core.getTask(assignedTask.taskId).verificationStatus, "passed");
  const sourceRiskInvocation = core.listToolInvocations({ taskId: sourceRiskTask.taskId, limit: 5 })
    .find(item => item.toolId === "risk.artifact.verify");
  assert.ok(sourceRiskInvocation);
  assert.equal(sourceRiskInvocation.status, "succeeded");
  assert.equal(sourceRiskResult.artifact.toolResults[0].toolInvocationId, sourceRiskInvocation.invocationId);

  const quantTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: businessMission.missionId,
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate a reproducible hypothetical percentage change for the finance briefing.",
    input: { operation: "percent_change", fromValue: 100, toValue: 105 },
  });
  const queuedQuant = (await inspect({ missionId: businessMission.missionId }, inspectContext)).result.closeoutReadiness;
  assert.equal(queuedQuant.status, "work_in_progress");
  assert.equal(queuedQuant.pendingTaskCount, 1);
  assert.equal(queuedQuant.verifiedDeliverableCount, 1);

  const quantResult = await runtime.runTask("quant-strategist", quantTask.taskId);
  assert.equal(quantResult.status, "completed");
  assert.equal(quantResult.taskId, quantTask.taskId);
  assert.equal(quantResult.artifact.toolResults[0].toolId, "quant.decimal.calculate");
  assert.equal(quantResult.artifact.calculationIds.length, 1);
  const awaitingQuantRisk = (await inspect({ missionId: businessMission.missionId }, inspectContext)).result.closeoutReadiness;
  assert.equal(awaitingQuantRisk.status, "awaiting_independent_risk_review");
  assert.equal(awaitingQuantRisk.unverifiedCompletedDeliverableCount, 1);
  assert.equal(awaitingQuantRisk.verifiedDeliverableCount, 1);

  const quantRiskTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: businessMission.missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently verify Quant's deterministic calculation artifact and stored arithmetic.",
    input: { targetTaskId: quantTask.taskId },
  });
  const quantRiskResult = await runtime.runTask("risk-auditor", quantRiskTask.taskId);
  assert.equal(quantRiskResult.status, "completed");
  assert.equal(core.getTask(quantTask.taskId).verificationStatus, "passed");
  const quantRiskInvocation = core.listToolInvocations({ taskId: quantRiskTask.taskId, limit: 5 })
    .find(item => item.toolId === "risk.artifact.verify");
  assert.ok(quantRiskInvocation);
  assert.equal(quantRiskInvocation.status, "succeeded");
  assert.equal(quantRiskResult.artifact.toolResults[0].toolInvocationId, quantRiskInvocation.invocationId);

  const ready = (await inspect({ missionId: businessMission.missionId }, inspectContext)).result.closeoutReadiness;
  assert.equal(ready.status, "ready_for_commander_review");
  assert.equal(ready.readyForCommanderReview, true);
  assert.deepEqual([...ready.verifiedDeliverableTaskIds].sort(), [assignedTask.taskId, quantTask.taskId].sort());
  assert.equal(ready.verifiedDeliverableCount, 2);
  assert.equal(ready.deliverableCount, 2);
  assert.equal(ready.unverifiedCompletedDeliverableCount, 0);
  assert.equal(ready.completedRiskReviewTaskCount, 2);
  assert.equal(ready.missionCompletionChanged, false);
  assert.equal(core.getMission(businessMission.missionId).status, "running",
    "readiness is a read-only gate and must not close the target mission");

  const closeoutTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: commandMission.missionId,
    agentId: "commander",
    taskType: "mission_closeout_review",
    complexity: "standard",
    objective: "Review the target mission's invocation-bound Risk closeout readiness without closing it.",
    input: { targetMissionId: businessMission.missionId },
  });
  const closeoutResult = await runtime.runTask("commander", closeoutTask.taskId);
  assert.equal(closeoutResult.status, "completed", JSON.stringify(closeoutResult));
  const closeoutToolResult = closeoutResult.artifact.toolResults.find(item => item.toolId === "commander.mission.inspect");
  assert.ok(closeoutToolResult);
  assert.equal(closeoutToolResult.result.closeoutReadiness.status, "ready_for_commander_review");
  assert.deepEqual([...closeoutToolResult.result.closeoutReadiness.verifiedDeliverableTaskIds].sort(), [assignedTask.taskId, quantTask.taskId].sort());
  assert.equal(closeoutResult.artifact.runId, core.getTask(closeoutTask.taskId).outputHash
    ? core.listRuns({ taskId: closeoutTask.taskId, limit: 1 })[0].runId : null);

  const closeoutRiskTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: commandMission.missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently verify the Commander closeout-readiness deliverable.",
    input: { targetTaskId: closeoutTask.taskId },
  });
  const closeoutRiskResult = await runtime.runTask("risk-auditor", closeoutRiskTask.taskId);
  assert.equal(closeoutRiskResult.status, "completed");
  assert.equal(core.getTask(closeoutTask.taskId).verificationStatus, "passed");

  const targetReceipt = core.listTaskVerificationReceipts({ missionId: businessMission.missionId, limit: 20 })
    .find(item => item.targetTaskId === assignedTask.taskId);
  const closeoutReceipt = core.listTaskVerificationReceipts({ missionId: commandMission.missionId, limit: 20 })
    .find(item => item.targetTaskId === closeoutTask.taskId);
  assert.ok(targetReceipt?.passed);
  assert.ok(closeoutReceipt?.passed);
  assert.equal(targetReceipt.reviewerInvocationId, sourceRiskInvocation.invocationId);
  assert.equal(closeoutReceipt.reviewerAgentId, "risk-auditor");
  assert.ok(closeoutReceipt.reviewerInvocationId);

  const workforceReport = createAgentPerformanceReporter({ core, now: clock }).generate();
  const scoutOutcome = workforceReport.operationalOutcomeSample.agentMetrics.find(item => item.agentId === "data-scout");
  const quantOutcome = workforceReport.operationalOutcomeSample.agentMetrics.find(item => item.agentId === "quant-strategist");
  const riskOutcome = workforceReport.operationalOutcomeSample.agentMetrics.find(item => item.agentId === "risk-auditor");
  assert.equal(scoutOutcome.completedDeliverableCount, 1);
  assert.equal(scoutOutcome.invocationBoundRiskVerifiedDeliverableCount, 1);
  assert.equal(scoutOutcome.unverifiedCompletedDeliverableCount, 0);
  assert.equal(scoutOutcome.invocationBoundRiskVerificationRatio, 1);
  assert.equal(quantOutcome.invocationBoundRiskVerifiedDeliverableCount, 1);
  assert.equal(quantOutcome.invocationBoundRiskVerificationRatio, 1);
  assert.equal(riskOutcome.riskReviewTaskCount, 3);
  assert.equal(riskOutcome.completedRiskReviewTaskCount, 3);
  assert.equal(riskOutcome.riskVerifierToolInvocationCount, 3);
  assert.equal(riskOutcome.riskReviewPassedReceiptCount, 3);

  assert.deepEqual(modelCalls.filter(item => item.agentId === "risk-auditor").map(item => item.taskId), [
    sourceRiskTask.taskId, sourceRiskTask.taskId,
    quantRiskTask.taskId, quantRiskTask.taskId,
    closeoutRiskTask.taskId, closeoutRiskTask.taskId,
  ]);

  const missionSnapshot = structuredClone(core.getMission(businessMission.missionId));
  const mismatchedReviewerTask = missionSnapshot.tasks.find(item => item.taskId === quantRiskTask.taskId);
  assert.ok(mismatchedReviewerTask);
  mismatchedReviewerTask.input.targetTaskId = assignedTask.taskId;
  const reviewBoundInvocations = [
    ...core.listToolInvocations({ taskId: sourceRiskTask.taskId, limit: 10 }),
    ...core.listToolInvocations({ taskId: quantRiskTask.taskId, limit: 10 }),
  ];
  const mismatchedReadiness = buildCommanderMissionReadiness(missionSnapshot, {
    artifacts: core.listArtifacts(businessMission.missionId),
    evidence: core.listEvidence(businessMission.missionId, 200),
    verificationReceipts: core.listTaskVerificationReceipts({ missionId: businessMission.missionId, limit: 20 }),
    toolInvocations: reviewBoundInvocations,
  });
  assert.equal(mismatchedReadiness.status, "awaiting_independent_risk_review",
    "A passing verifier invocation does not qualify when its own Risk task was assigned a different target.");
  assert.deepEqual(mismatchedReadiness.verifiedDeliverableTaskIds, [assignedTask.taskId]);
  assert.equal(mismatchedReadiness.unverifiedCompletedDeliverableCount, 1);

  setNow(new Date(Date.parse(NOW) + 3_600_001).toISOString());
  const staleReadiness = (await inspect({ missionId: businessMission.missionId }, inspectContext)).result.closeoutReadiness;
  assert.equal(staleReadiness.status, "blocked_stale_evidence",
    "A previously passed receipt must not keep a source-dependent deliverable ready after its evidence TTL expires.");
  assert.deepEqual(staleReadiness.staleEvidenceTaskIds, [assignedTask.taskId]);
  assert.equal(staleReadiness.staleEvidenceDeliverableCount, 1);
  assert.deepEqual(staleReadiness.verifiedDeliverableTaskIds, [quantTask.taskId]);
  assert.equal(staleReadiness.unverifiedCompletedDeliverableCount, 1);
  assert.equal(staleReadiness.missionCompletionChanged, false);
  assert.equal(core.getMission(businessMission.missionId).status, "running",
    "Stale evidence blocks closeout readiness without mutating the mission lifecycle.");
});

test("Commander exposes bounded failed-task diagnostics and critical-veto precedence", () => {
  const tasks = Array.from({ length: 22 }, (_, index) => ({
    taskId: "failed-task-" + String(index + 1).padStart(2, "0"),
    agentId: index % 2 === 0 ? "data-scout" : "quant-strategist",
    taskType: index % 2 === 0 ? "finance_research" : "finance_calculation",
    status: index === 21 ? "cancelled" : "failed",
    verificationStatus: index === 0 ? "failed" : "pending",
  }));
  tasks.push({
    taskId: "risk-rejected-deliverable",
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "failed",
  });
  const mission = {
    missionId: "mission-with-failures",
    status: "running",
    staleEvidenceCount: 0,
    tasks,
  };

  const readiness = buildCommanderMissionReadiness(mission);
  assert.equal(readiness.status, "blocked_failed_task");
  assert.equal(readiness.readyForCommanderReview, false);
  assert.equal(readiness.failedTaskCount, 23);
  assert.equal(readiness.failedTasks.length, 20);
  assert.equal(readiness.failedTasksTruncated, true);
  assert.deepEqual(readiness.failedTasks[0], {
    taskId: "failed-task-01",
    agentId: "data-scout",
    taskType: "finance_research",
    status: "failed",
    verificationStatus: "failed",
  });
  assert.equal(readiness.failedTasks.some(task => task.taskId === "risk-rejected-deliverable"), false,
    "The bounded detail list may omit later failures, but its count and truncation flag must remain accurate.");
  assert.equal(readiness.missionCompletionChanged, false);

  const rejectedOnly = buildCommanderMissionReadiness({
    ...mission,
    tasks: [{
      taskId: "risk-rejected-deliverable",
      agentId: "data-scout",
      taskType: "finance_research",
      status: "completed",
      verificationStatus: "failed",
    }],
  });
  assert.deepEqual(rejectedOnly.failedTasks, [{
    taskId: "risk-rejected-deliverable",
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "failed",
  }]);
  assert.equal(rejectedOnly.failedTasksTruncated, false);

  const vetoedReadiness = buildCommanderMissionReadiness(mission, { criticalVetoOpen: true });
  assert.equal(vetoedReadiness.status, "blocked_critical_veto",
    "An open critical Risk veto takes precedence over task-failure diagnostics.");
  assert.equal(vetoedReadiness.failedTaskCount, 23);
  assert.equal(vetoedReadiness.failedTasksTruncated, true);
  assert.equal(vetoedReadiness.missionCompletionChanged, false);
});
