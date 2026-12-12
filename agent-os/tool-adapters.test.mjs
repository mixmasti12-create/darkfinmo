import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { buildCommanderMissionReadiness, createTrustedToolExecutors, retrieveOfficialFinanceSource } from "./tool-adapters.mjs";
import { getFinanceSourceIdentityForUrl, matchFinanceSourceLabelToHostname } from "./finance-source-identity.mjs";
import {
  buildFirstPartyExperienceCoverageIndex,
  hashFirstPartyExperienceObservation,
  normalizeFirstPartyExperienceObservation,
  validateFirstPartyExperienceCoverageIndex,
} from "./ux-first-party-observation.mjs";

function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-tools-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const mission = core.createMission({ objective: options.objective ?? "Review official central-bank policy and financial market sources." });
  return { core, dir, mission, context: { agentId: "data-scout", missionId: mission.missionId, missionObjective: mission.objective } };
}
function fakeResponse({ status = 200, body = "", contentType = "text/html; charset=utf-8", location = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url: "",
    headers: {
      get(name) {
        const key = name.toLowerCase();
        if (key === "content-type") return contentType;
        if (key === "content-length") return String(Buffer.byteLength(body));
        if (key === "location") return location;
        return null;
      },
    },
    text: async () => body,
    body: null,
  };
}


test("UX first-party observation index is deterministic, multiline-safe and schema-verifiable without raw excerpts", () => {
  const observation = "Mobile flow:\nThe primary action is difficult to locate after scrolling.\nThe source freshness disclosure is separate from the result.";
  const normalized = normalizeFirstPartyExperienceObservation(observation);
  const hash = hashFirstPartyExperienceObservation(normalized);
  const result = buildFirstPartyExperienceCoverageIndex(normalized, {
    now: () => new Date("2026-12-08T12:00:00.000Z"),
  });
  assert.equal(result.observationHash, hash);
  assert.equal(result.dimensions.length, 6);
  assert.equal(result.dimensions.find(item => item.id === "mobile_layout").coverage, "mentioned");
  assert.equal(result.dimensions.find(item => item.id === "task_clarity").coverage, "mentioned");
  assert.equal(JSON.stringify(result).includes(observation), false);
  assert.equal(validateFirstPartyExperienceCoverageIndex(result, hash).passed, true);

  const alteredLabel = structuredClone(result);
  alteredLabel.dimensions[0].label = observation;
  const alteredCheck = validateFirstPartyExperienceCoverageIndex(alteredLabel, hash);
  assert.equal(alteredCheck.passed, false);
  assert.equal(alteredCheck.checks.dimensionSetComplete, false);

  const injectedField = structuredClone(result);
  injectedField.rawObservation = observation;
  assert.equal(validateFirstPartyExperienceCoverageIndex(injectedField, hash).checks.noUnexpectedFields, false);

  const alteredCaveat = structuredClone(result);
  alteredCaveat.caveats[0] = observation;
  assert.equal(validateFirstPartyExperienceCoverageIndex(alteredCaveat, hash).checks.fixedCaveatsMatch, false);

  assert.throws(() => normalizeFirstPartyExperienceObservation("password: abcdefghijklmnopqrstuvwxyz"));
  assert.throws(() => normalizeFirstPartyExperienceObservation("Contact user@example.com about this product flow with a mobile issue."));
});

test("Commander can inspect a mission, create another finance mission and assign its four specialists", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const context = { agentId: "commander", missionId: mission.missionId, missionObjective: mission.objective };
  const inspection = await tools["commander.mission.inspect"]({}, context);
  assert.equal(inspection.result.missionId, mission.missionId);
  assert.equal(inspection.result.status, "queued");
  assert.equal(inspection.result.closeoutReadiness.status, "no_deliverables");
  assert.equal(inspection.result.closeoutReadiness.missionCompletionChanged, false);
  const assigned = await tools["commander.assign.specialist"]({
    agentId: "quant-strategist", taskType: "finance_calculation",
    objective: "Calculate a hypothetical annual loan repayment scenario.",
    taskInput: { principal: 100000, annualRatePercent: 8, months: 12 },
  }, context);
  assert.equal(assigned.result.agentId, "quant-strategist");
  assert.equal(assigned.result.status, "queued");
  const afterAssignment = await tools["commander.mission.inspect"]({}, context);
  assert.equal(afterAssignment.result.closeoutReadiness.status, "work_in_progress");
  assert.equal(afterAssignment.result.closeoutReadiness.pendingTaskCount, 1);
  const created = await tools["commander.mission.create"]({ objective: "Evaluate a new finance calculator using deterministic assumptions." }, context);
  assert.equal(created.result.scope, "finance_only");
  assert.equal(core.getMission(created.result.missionId).objective, "Evaluate a new finance calculator using deterministic assumptions.");
  await assert.rejects(
    tools["commander.assign.specialist"]({ agentId: "commander", objective: "Self-assign an invalid specialist target." }, context),
    error => error.code === "specialist_target_invalid",
  );
});

test("Commander mission inspection keeps its tool-result projection within the runtime byte budget", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const context = { agentId: "commander", missionId: mission.missionId, missionObjective: mission.objective };

  for (let index = 0; index < 30; index += 1) {
    core.enqueueTask({
      requestedByAgentId: "commander",
      missionId: mission.missionId,
      agentId: "data-scout",
      taskType: "finance_research",
      objective: "Bounded inspection fixture " + index + " " + "x".repeat(420),
      input: { query: "synthetic bounded inspection fixture " + index },
    });
  }

  const inspection = await tools["commander.mission.inspect"]({}, context);
  const encodedBytes = Buffer.byteLength(JSON.stringify(inspection), "utf8");
  assert.ok(encodedBytes < 12_000, "Commander inspection must fit the Agent Runtime tool-result limit.");
  assert.equal(inspection.result.taskCount, 30);
  assert.equal(inspection.result.tasks.length, 12);
  assert.equal(inspection.result.taskProjectionLimit, 12);
  assert.equal(inspection.result.taskProjectionTruncated, true);
  assert.ok(inspection.result.tasks.every(item => item.objective.length <= 160));
  assert.equal(inspection.result.recentTrace.length, 6);
  assert.ok(inspection.result.recentTrace.every(item => !Object.hasOwn(item, "details")));
});

test("Commander mission readiness binds the exact Risk invocation and never closes the mission", () => {
  const hash = value => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const mission = {
    missionId: "mission_readiness",
    status: "running",
    staleEvidenceCount: 1,
    tasks: [
      {
        taskId: "task_scout", agentId: "data-scout", taskType: "finance_research",
        status: "completed", verificationStatus: "passed",
      },
      {
        taskId: "task_risk", agentId: "risk-auditor", taskType: "risk_review",
        status: "completed", verificationStatus: "pending",
        input: { targetTaskId: "task_scout" },
      },
    ],
  };
  const checks = { exactTargetArtifact: true, completedTargetRun: true, sourceEvidenceIntegrity: true };
  const targetContent = { runId: "run_scout", summary: "Collected the approved official-source captures." };
  const targetHash = hash(targetContent);
  const invocationOutputHash = "sha256:" + "c".repeat(64);
  const reviewerContent = {
    runId: "run_risk",
    toolResults: [{
      toolId: "risk.artifact.verify",
      toolInvocationId: "invocation_risk",
      result: {
        verificationId: "verification_risk",
        targetTaskId: "task_scout",
        targetRunId: "run_scout",
        targetArtifactId: "artifact_scout",
        targetArtifactHash: targetHash,
        verificationPassed: true,
        checks,
      },
    }],
  };
  const reviewerArtifactHash = hash(reviewerContent);
  mission.tasks[0].outputHash = targetHash;
  mission.tasks[1].outputHash = reviewerArtifactHash;
  const artifacts = [
    {
      artifactId: "artifact_scout", taskId: "task_scout",
      contentHash: targetHash, content: targetContent,
    },
    {
      artifactId: "artifact_risk", taskId: "task_risk",
      contentHash: reviewerArtifactHash, content: reviewerContent,
    },
  ];
  const receipt = {
    verificationId: "verification_risk",
    missionId: "mission_readiness",
    targetTaskId: "task_scout",
    targetRunId: "run_scout",
    targetArtifactId: "artifact_scout",
    targetArtifactHash: targetHash,
    reviewerTaskId: "task_risk",
    reviewerRunId: "run_risk",
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId: "invocation_risk",
    reviewerOutputHash: invocationOutputHash,
    checks,
    passed: true,
  };
  const toolInvocations = [{
    invocationId: "invocation_risk",
    missionId: "mission_readiness",
    taskId: "task_risk",
    runId: "run_risk",
    agentId: "risk-auditor",
    toolId: "risk.artifact.verify",
    inputHash: "sha256:" + "d".repeat(64),
    outputHash: invocationOutputHash,
    status: "succeeded",
  }];
  const common = { artifacts, verificationReceipts: [receipt], toolInvocations };

  const waiting = buildCommanderMissionReadiness(mission, {
    artifacts, verificationReceipts: [], toolInvocations,
  });
  assert.equal(waiting.status, "awaiting_independent_risk_review");
  assert.equal(waiting.verifiedDeliverableCount, 0);
  assert.equal(waiting.unverifiedCompletedDeliverableCount, 1);

  const ready = buildCommanderMissionReadiness(mission, common);
  assert.equal(ready.status, "ready_for_commander_review");
  assert.equal(ready.readyForCommanderReview, true);
  assert.deepEqual(ready.verifiedDeliverableTaskIds, ["task_scout"]);
  assert.equal(ready.staleEvidenceCount, 1, "stale evidence remains visible as a warning count");
  assert.equal(ready.missionCompletionChanged, false, "readiness must never mutate mission status");

  const missingInvocation = buildCommanderMissionReadiness(mission, {
    artifacts, verificationReceipts: [receipt], toolInvocations: [],
  });
  assert.equal(missingInvocation.status, "awaiting_independent_risk_review");

  const mismatchedInvocation = buildCommanderMissionReadiness(mission, {
    artifacts,
    verificationReceipts: [receipt],
    toolInvocations: [{ ...toolInvocations[0], outputHash: "sha256:" + "e".repeat(64) }],
  });
  assert.equal(mismatchedInvocation.status, "awaiting_independent_risk_review");

  const mismatchedArtifact = buildCommanderMissionReadiness(mission, {
    ...common,
    artifacts: artifacts.map(item => item.artifactId === "artifact_risk"
      ? { ...item, contentHash: "sha256:" + "f".repeat(64) } : item),
  });
  assert.equal(mismatchedArtifact.status, "awaiting_independent_risk_review");

  const vetoed = buildCommanderMissionReadiness(mission, { ...common, criticalVetoOpen: true });
  assert.equal(vetoed.status, "blocked_critical_veto");
  assert.equal(vetoed.readyForCommanderReview, false);

  const failed = buildCommanderMissionReadiness({
    ...mission,
    tasks: [
      ...mission.tasks,
      { taskId: "task_failed", agentId: "quant-strategist", status: "failed", verificationStatus: "failed" },
    ],
  }, { ...common, criticalVetoOpen: false });
  assert.equal(failed.failedTaskCount, 1, "one failed task is counted once even if its verification also failed");
  assert.equal(failed.pendingDeliverableCount, 0, "failed deliverables are not reported as pending");
});

test("Commander readiness verifies each mixed-mission deliverable against its own Risk task, run and invocation", () => {
  const hash = value => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const missionId = "mission_mixed_closeout";
  const roles = [
    { key: "scout", agentId: "data-scout", taskType: "finance_research" },
    { key: "quant", agentId: "quant-strategist", taskType: "finance_calculation" },
    { key: "ux", agentId: "ux-intelligence", taskType: "first_party_experience_review" },
  ];
  const tasks = [];
  const artifacts = [];
  const verificationReceipts = [];
  const toolInvocations = [];

  for (const role of roles) {
    const targetTaskId = "task_" + role.key;
    const targetRunId = "run_" + role.key;
    const targetArtifactId = "artifact_" + role.key;
    const reviewerTaskId = "risk_" + role.key;
    const reviewerRunId = "risk_run_" + role.key;
    const reviewerArtifactId = "risk_artifact_" + role.key;
    const reviewerInvocationId = "risk_invocation_" + role.key;
    const verificationId = "verification_" + role.key;
    const checks = {
      targetArtifactHashMatches: true,
      exactTargetRunMatches: true,
      sourceLineageReviewed: true,
    };

    const targetContent = { runId: targetRunId, deliverable: role.key };
    const targetArtifactHash = hash(targetContent);
    tasks.push({
      taskId: targetTaskId,
      agentId: role.agentId,
      taskType: role.taskType,
      status: "completed",
      verificationStatus: "passed",
      outputHash: targetArtifactHash,
    });
    artifacts.push({
      artifactId: targetArtifactId,
      taskId: targetTaskId,
      contentHash: targetArtifactHash,
      content: targetContent,
    });

    const invocationOutputHash = hash({
      invocationId: reviewerInvocationId,
      verificationId,
      targetTaskId,
      targetArtifactHash,
    });
    const reviewerContent = {
      runId: reviewerRunId,
      toolResults: [{
        toolId: "risk.artifact.verify",
        toolInvocationId: reviewerInvocationId,
        result: {
          verificationId,
          targetTaskId,
          targetRunId,
          targetArtifactId,
          targetArtifactHash,
          verificationPassed: true,
          checks,
        },
      }],
    };
    const reviewerArtifactHash = hash(reviewerContent);
    tasks.push({
      taskId: reviewerTaskId,
      agentId: "risk-auditor",
      taskType: "risk_review",
      status: "completed",
      verificationStatus: "passed",
      input: { targetTaskId },
      outputHash: reviewerArtifactHash,
    });
    artifacts.push({
      artifactId: reviewerArtifactId,
      taskId: reviewerTaskId,
      contentHash: reviewerArtifactHash,
      content: reviewerContent,
    });

    verificationReceipts.push({
      verificationId,
      missionId,
      targetTaskId,
      targetRunId,
      targetArtifactId,
      targetArtifactHash,
      reviewerTaskId,
      reviewerRunId,
      reviewerAgentId: "risk-auditor",
      reviewerInvocationId,
      reviewerOutputHash: invocationOutputHash,
      checks,
      passed: true,
    });
    toolInvocations.push({
      invocationId: reviewerInvocationId,
      missionId,
      taskId: reviewerTaskId,
      runId: reviewerRunId,
      agentId: "risk-auditor",
      toolId: "risk.artifact.verify",
      inputHash: hash({ targetTaskId, targetRunId, targetArtifactId, targetArtifactHash }),
      outputHash: invocationOutputHash,
      status: "succeeded",
    });
  }

  const mission = {
    missionId,
    status: "running",
    staleEvidenceCount: 2,
    tasks,
  };
  const common = { artifacts, verificationReceipts, toolInvocations };
  const ready = buildCommanderMissionReadiness(mission, common);
  assert.equal(ready.status, "ready_for_commander_review");
  assert.equal(ready.taskCount, 6);
  assert.equal(ready.deliverableCount, 3);
  assert.equal(ready.verifiedDeliverableCount, 3);
  assert.equal(ready.riskReviewTaskCount, 3);
  assert.equal(ready.completedRiskReviewTaskCount, 3);
  assert.deepEqual(ready.verifiedDeliverableTaskIds, ["task_scout", "task_quant", "task_ux"]);
  assert.equal(ready.staleEvidenceCount, 2, "staleness remains visible to the Commander");
  assert.equal(ready.missionCompletionChanged, false);
  assert.equal(mission.status, "running", "the read-only projection must not close the source mission");

  const crossWiredReceipts = structuredClone(verificationReceipts);
  crossWiredReceipts[1].targetTaskId = "task_ux";
  const crossWired = buildCommanderMissionReadiness(mission, {
    ...common,
    verificationReceipts: crossWiredReceipts,
  });
  assert.equal(crossWired.verifiedDeliverableCount, 2);
  assert.deepEqual(crossWired.verifiedDeliverableTaskIds, ["task_scout", "task_ux"]);
  assert.equal(crossWired.status, "awaiting_independent_risk_review",
    "a Risk receipt for one deliverable must not be reassigned to another deliverable");

  const missingOneInvocation = buildCommanderMissionReadiness(mission, {
    ...common,
    toolInvocations: toolInvocations.filter(item => item.invocationId !== "risk_invocation_quant"),
  });
  assert.equal(missingOneInvocation.verifiedDeliverableCount, 2);
  assert.equal(missingOneInvocation.unverifiedCompletedDeliverableCount, 1);
  assert.equal(missingOneInvocation.status, "awaiting_independent_risk_review");
});

test("specialists request child tasks and inspect only independently verified child artifacts", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const parent = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    objective: "Research official finance material and delegate bounded supporting work.",
  });
  core.claimNextTask("data-scout");
  const context = {
    agentId: "data-scout", missionId: mission.missionId,
    missionObjective: mission.objective, taskId: parent.taskId,
  };

  const requested = await tools["agent.task.request"]({
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate the hypothetical percentage change from 100 to 105.",
    taskInput: { fromValue: 100, toValue: 105 },
  }, context);
  const childTask = requested.result;
  assert.equal(childTask.agentId, "quant-strategist");
  assert.equal(childTask.requestedByAgentId, "data-scout");
  assert.equal(childTask.parentTaskId, parent.taskId);
  assert.equal(childTask.status, "queued");
  assert.ok(childTask.handoffMessageId);
  assert.equal(core.listMessages("quant-strategist").some(message =>
    message.messageId === childTask.handoffMessageId && message.messageType === "task_request"
  ), true);

  await assert.rejects(
    tools["agent.task.request"]({
      agentId: "data-scout",
      objective: "A specialist cannot delegate a task to itself.",
    }, context),
    error => error.code === "delegation_target_invalid",
  );
  await assert.rejects(
    tools["agent.task.request"]({
      agentId: "risk-auditor",
      objective: "A requester without its own running parent task must be rejected.",
    }, { ...context, taskId: undefined }),
    error => error.code === "parent_task_required",
  );

  let inspection = await tools["agent.task.children.inspect"]({}, context);
  assert.equal(inspection.result.childCount, 1);
  assert.equal(inspection.result.children[0].status, "queued");
  assert.equal(inspection.result.children[0].verifiedArtifact, null);

  core.claimNextTask("quant-strategist");
  core.completeTask({
    agentId: "quant-strategist", taskId: childTask.taskId,
    artifactType: "agent_runtime_result",
    output: {
      summary: "The hypothetical change from 100 to 105 is 5%.",
      evidenceFactIds: [], calculationIds: [],
    },
  });
  inspection = await tools["agent.task.children.inspect"]({}, context);
  assert.equal(inspection.result.children[0].verificationStatus, "pending");
  assert.equal(inspection.result.children[0].verifiedArtifact, null,
    "completed but unverified child output must not be surfaced to the parent");

  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: childTask.taskId,
    passed: true, reason: "Independent Risk review passed for the child artifact.",
  });
  inspection = await tools["agent.task.children.inspect"]({}, context);
  assert.equal(inspection.result.children[0].verificationStatus, "passed");
  assert.equal(
    inspection.result.children[0].verifiedArtifact.summary,
    "The hypothetical change from 100 to 105 is 5%.",
  );
});

test("Commander and Evolution cannot invoke specialist delegation adapters", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  await assert.rejects(
    tools["agent.task.request"]({ agentId: "data-scout", objective: "Unauthorized delegation attempt." }, {
      agentId: "commander", missionId: mission.missionId, missionObjective: mission.objective, taskId: "not-a-task",
    }),
    error => error.code === "specialist_delegation_only",
  );
  await assert.rejects(
    tools["agent.task.children.inspect"]({}, {
      agentId: "evolution-agent", missionId: mission.missionId, missionObjective: mission.objective, taskId: "not-a-task",
    }),
    error => error.code === "specialist_delegation_only",
  );
});

test("specialists request child tasks and inspect only independently verified child artifacts", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const parent = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    objective: "Research official finance material and delegate bounded supporting work.",
  });
  core.claimNextTask("data-scout");
  const context = {
    agentId: "data-scout", missionId: mission.missionId,
    missionObjective: mission.objective, taskId: parent.taskId,
  };

  const requested = await tools["agent.task.request"]({
    agentId: "quant-strategist",
    taskType: "finance_calculation",
    objective: "Calculate the hypothetical percentage change from 100 to 105.",
    taskInput: { fromValue: 100, toValue: 105 },
  }, context);
  const childTask = requested.result;
  assert.equal(childTask.agentId, "quant-strategist");
  assert.equal(childTask.requestedByAgentId, "data-scout");
  assert.equal(childTask.parentTaskId, parent.taskId);
  assert.equal(childTask.status, "queued");

  await assert.rejects(
    tools["agent.task.request"]({
      agentId: "data-scout",
      objective: "A specialist cannot delegate a task to itself.",
    }, context),
    error => error.code === "delegation_target_invalid",
  );
  await assert.rejects(
    tools["agent.task.request"]({
      agentId: "risk-auditor",
      objective: "A requester without its own running parent task must be rejected.",
    }, { ...context, taskId: undefined }),
    error => error.code === "parent_task_required",
  );

  let inspection = await tools["agent.task.children.inspect"]({}, context);
  assert.equal(inspection.result.childCount, 1);
  assert.equal(inspection.result.children[0].status, "queued");
  assert.equal(inspection.result.children[0].verifiedArtifact, null);

  core.claimNextTask("quant-strategist");
  core.completeTask({
    agentId: "quant-strategist", taskId: childTask.taskId,
    artifactType: "agent_runtime_result",
    output: {
      summary: "The hypothetical change from 100 to 105 is 5%.",
      evidenceFactIds: [], calculationIds: [],
    },
  });
  inspection = await tools["agent.task.children.inspect"]({}, context);
  assert.equal(inspection.result.children[0].verificationStatus, "pending");
  assert.equal(inspection.result.children[0].verifiedArtifact, null,
    "completed but unverified child output must not be surfaced to the parent");

  core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: childTask.taskId,
    passed: true, reason: "Independent Risk review passed for the child artifact.",
  });
  inspection = await tools["agent.task.children.inspect"]({}, context);
  assert.equal(inspection.result.children[0].verificationStatus, "passed");
  assert.equal(
    inspection.result.children[0].verifiedArtifact.summary,
    "The hypothetical change from 100 to 105 is 5%.",
  );
});

test("Commander and Evolution cannot invoke specialist delegation adapters", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  await assert.rejects(
    tools["agent.task.request"]({ agentId: "data-scout", objective: "Unauthorized delegation attempt." }, {
      agentId: "commander", missionId: mission.missionId, missionObjective: mission.objective, taskId: "not-a-task",
    }),
    error => error.code === "specialist_delegation_only",
  );
  await assert.rejects(
    tools["agent.task.children.inspect"]({}, {
      agentId: "evolution-agent", missionId: mission.missionId, missionObjective: mission.objective, taskId: "not-a-task",
    }),
    error => error.code === "specialist_delegation_only",
  );
});

test("UX Intelligence triages owner-supplied observations into evidence without accessing live telemetry", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({
    core,
    webSearch: { search: async () => ({ results: [] }) },
    now: () => new Date("2026-12-07T12:00:00.000Z"),
  });
  const context = {
    agentId: "ux-intelligence",
    missionId: mission.missionId,
    missionObjective: mission.objective,
  };
  const result = await tools["ux.observation.review"]({
    observations: [
      {
        observationId: "mobile-primary-action",
        route: "/finance-news",
        area: "mobile_layout",
        description: "The primary action is clipped on a narrow screen.",
        severity: "high",
        viewport: "320x640",
        reproductionSteps: "Open Finance & News at 320px width and scroll to the action panel.",
      },
      {
        observationId: "missing-source-dates",
        route: "/finance-news",
        area: "evidence_disclosure",
        description: "The source card does not visibly distinguish publication and retrieval dates.",
        severity: "medium",
      },
    ],
  }, context);

  assert.equal(result.result.status, "triaged");
  assert.equal(result.result.observations.length, 2);
  assert.equal(result.result.observations[0].status, "needs_reproduction");
  assert.match(result.result.observations[0].reviewGuidance, /reported viewport/);
  assert.equal(result.result.liveSiteInspected, false);
  assert.equal(result.result.telemetryAccessed, false);
  assert.equal(result.result.independentVerificationPerformed, false);
  assert.equal(result.evidenceFactIds.length, 2);

  const evidence = core.listEvidence(mission.missionId);
  assert.equal(evidence.length, 2);
  assert.ok(evidence.every(item => item.domain === "user_feedback"));
  assert.ok(evidence.every(item => item.recordedByAgentId === "ux-intelligence"));
  assert.ok(evidence.every(item => item.sourceLocation.startsWith("user-supplied://ux-observation/")));
  assert.equal(JSON.parse(evidence[0].content).evidenceBoundary, "owner_supplied_observation_not_independently_reproduced");

  await assert.rejects(
    tools["ux.observation.review"]({ observations: [{ observationId: "unauthorised", route: "/", area: "privacy", description: "Review this.", severity: "low" }] }, {
      ...context, agentId: "data-scout",
    }),
    error => error.code === "ux_agent_only",
  );
  await assert.rejects(
    tools["ux.observation.review"]({ observations: [
      { observationId: "duplicate", route: "/", area: "privacy", description: "One.", severity: "low" },
      { observationId: "duplicate", route: "/", area: "privacy", description: "Two.", severity: "low" },
    ] }, context),
    error => error.code === "duplicate_ux_observation",
  );
  assert.throws(() => core.recordEvidence({
    agentId: "ux-intelligence",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Wrong domain for a local user-supplied reference.",
    sourceLocation: "user-supplied://ux-observation/wrong-domain",
    retrievedAtUtc: "2026-12-07T12:00:00.000Z",
    ttlSeconds: 3600,
    content: "Boundary test.",
  }), error => error.code === "invalid_source_location");
});

test("UX Intelligence reports telemetry and feedback as not configured rather than inventing metrics", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const context = { agentId: "ux-intelligence", missionId: mission.missionId, missionObjective: mission.objective };
  const telemetry = await tools["ux.telemetry.read"]({ route: "/loan-emi" }, context);
  assert.equal(telemetry.result.available, false);
  assert.equal(telemetry.result.status, "not_configured");
  assert.match(telemetry.summary, /No LCP, INP, latency or error-rate value was invented/);
  const feedback = await tools["ux.feedback.aggregate"]({ route: "/sip-planner" }, context);
  assert.equal(feedback.result.available, false);
  assert.equal(feedback.result.status, "not_configured");
  const supplied = createTrustedToolExecutors({
    core, webSearch: { search: async () => ({ results: [] }) },
    readTelemetry: async ({ route }) => ({ route, lcpMs: 1100, inpMs: 80, errorRate: 0.01, measuredAtUtc: "2026-11-30T12:00:00.000Z" }),
    aggregateFeedback: async ({ route }) => ({ route, clusterCount: 1, issueCount: 3, sampleSize: 12, privacy: "aggregated" }),
  });
  const measured = await supplied["ux.telemetry.read"]({ route: "/loan-emi" }, context);
  assert.equal(measured.result.lcpMs, 1100);
  const clustered = await supplied["ux.feedback.aggregate"]({ route: "/sip-planner" }, context);
  assert.equal(clustered.result.issueCount, 3);
});

test("public finance search records each returned lead as unverified, timestamped evidence", async (t) => {
  const { core, mission, context } = fixture(t);
  let searchArgs;
  const webSearch = {
    async search(query, options) {
      searchArgs = { query, options };
      return {
        provider: "Free public HTML search",
        searchNode: "searx.example (SearXNG HTML), DuckDuckGo HTML",
        searchStrategy: "parallel_multi_source_aggregation",
        searchSources: [
          { name: "searx.example (SearXNG HTML)", type: "public_metasearch_node", status: "ok", resultCount: 1 },
          { name: "DuckDuckGo HTML", type: "direct_public_search_page", status: "ok", resultCount: 1 },
        ],
        searchSourceCount: 2,
        retrievedAt: "2026-11-30T12:00:00.000Z",
        newsOnlyFallback: false,
        results: [{
          title: "Central bank policy statement",
          url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
          snippet: "A public statement excerpt.",
          engine: "SearXNG",
          searchProviders: ["searx.example (SearXNG HTML)", "DuckDuckGo HTML"],
          searchProviderCount: 2,
          publishedDate: null,
          publicationDateStatus: "not_provided",
          retrievedAt: "2026-11-30T12:00:00.000Z",
        }],
      };
    },
  };
  const tools = createTrustedToolExecutors({ core, webSearch, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const result = await tools["finance.public_search"]({ query: "RBI monetary policy statement", limit: 3 }, context);
  assert.equal(searchArgs.query, "RBI monetary policy statement");
  assert.equal(searchArgs.options.timeRange, undefined);
  assert.equal(result.result.results.length, 1);
  assert.equal(result.result.results[0].evidenceStatus, "unverified_search_lead");
  assert.deepEqual(result.result.results[0].searchProviders, ["searx.example (SearXNG HTML)", "DuckDuckGo HTML"]);
  assert.equal(result.result.results[0].searchProviderCount, 2);
  assert.equal(result.result.searchStrategy, "parallel_multi_source_aggregation");
  assert.equal(result.result.searchSourceCount, 2);
  assert.equal(result.result.searchSources.length, 2);
  assert.equal(result.evidenceFactIds.length, 1);
  const facts = core.listEvidence(mission.missionId);
  assert.equal(facts.length, 1);
  assert.match(facts[0].claim, /Unverified public search lead/);
  assert.equal(facts[0].retrievedAtUtc, "2026-11-30T12:00:00.000Z");
  const evidenceContent = JSON.parse(facts[0].content);
  assert.equal(evidenceContent.evidenceStatus, "unverified_search_lead");
  assert.deepEqual(evidenceContent.searchProviders, ["searx.example (SearXNG HTML)", "DuckDuckGo HTML"]);
  assert.equal(evidenceContent.searchProviderCount, 2);
});

test("public finance search discards results outside the official-source allowlist", async (t) => {
  const { core, mission, context } = fixture(t);
  const webSearch = {
    search: async () => ({
      provider: "Free public HTML search", searchNode: "SearXNG", retrievedAt: "2026-11-30T12:00:00.000Z",
      results: [
        { title: "Official RBI statement", url: "https://www.rbi.org.in/press", snippet: "official", retrievedAt: "2026-11-30T12:00:00.000Z" },
        { title: "Unapproved blog", url: "https://randomfinanceblog.example/article", snippet: "blog", retrievedAt: "2026-11-30T12:00:00.000Z" },
      ],
    }),
  };
  const tools = createTrustedToolExecutors({ core, webSearch });
  const result = await tools["finance.public_search"]({ query: "RBI monetary policy", limit: 5 }, context);
  assert.equal(result.result.results.length, 1);
  assert.equal(result.result.results[0].title, "Official RBI statement");
  assert.equal(result.result.excludedNonOfficialResults, 1);
  assert.equal(core.listEvidence(mission.missionId).length, 1);
});

test("public search refuses non-finance missions and never stores non-HTTPS result URLs", async (t) => {
  const { core, context } = fixture(t, { objective: "Research AI memory and agent reasoning architectures." });
  let calls = 0;
  const webSearch = { search: async () => { calls++; return { results: [] }; } };
  const tools = createTrustedToolExecutors({ core, webSearch });
  await assert.rejects(
    tools["finance.public_search"]({ query: "general gardening advice" }, context),
    error => error.code === "finance_scope_required",
  );
  assert.equal(calls, 0);
});

test("official source fetch extracts readable text and records a provenance fact", async (t) => {
  const { core, mission, context } = fixture(t);
  let requestedUrl = "";
  const html = '<html><head><title>RBI official circular</title><meta name="date" content="2026-11-20"><meta name="author" content="RBI Research Desk"><meta name="publisher" content="Reserve Bank of India"></head><body><script>secret()</script><h1>Official circular</h1><p>' +
    "This official circular describes the regulatory framework and publication details for financial institutions. ".repeat(4) +
    "</p></body></html>";
  const fetchImpl = async (url, init) => {
    requestedUrl = url;
    assert.equal(init.redirect, "manual");
    assert.equal(init.method, "GET");
    return fakeResponse({ body: html });
  };
  const tools = createTrustedToolExecutors({ core, fetchImpl, webSearch: { search: async () => ({ results: [] }) } });
  const result = await tools["finance.source_fetch"]({ url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx" }, context);
  assert.match(requestedUrl, /^https:\/\/www\.rbi\.org\.in\//);
  assert.equal(result.evidenceFactIds.length, 1);
  assert.match(result.result.excerpt, /Official circular/);
  assert.doesNotMatch(result.result.excerpt, /secret\(\)/);
  assert.equal(result.result.publicationDate, "2026-11-20");
  assert.equal(result.result.publicationDateStatus, "metadata_extracted_not_independently_verified");
  assert.deepEqual(result.result.publisherDeclaredAuthors, ["RBI Research Desk"]);
  assert.equal(result.result.publisherDeclaredName, "Reserve Bank of India");
  assert.equal(result.result.publisherAttributionStatus, "self_declared_unverified");
  const fact = core.listEvidence(mission.missionId)[0];
  assert.match(fact.claim, /Official-source page retrieved/);
  assert.equal(JSON.parse(fact.content).publicationDate, "2026-11-20");
  assert.equal(JSON.parse(fact.content).publicationDateStatus, "metadata_extracted_not_independently_verified");
  assert.deepEqual(JSON.parse(fact.content).publisherDeclaredAuthors, ["RBI Research Desk"]);
  assert.equal(JSON.parse(fact.content).publisherDeclaredName, "Reserve Bank of India");
  assert.equal(JSON.parse(fact.content).publisherAttributionStatus, "self_declared_unverified");
  assert.equal(JSON.parse(fact.content).sourceUrl, fact.sourceLocation);
  assert.equal(JSON.parse(fact.content).retrievedAtUtc, fact.retrievedAtUtc);
});

test("official source fetch blocks unapproved domains and cross-domain redirects before following them", async (t) => {
  const { core, context } = fixture(t);
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (url === "https://www.rbi.org.in/start") return fakeResponse({ status: 302, location: "https://example.com/redirected" });
    return fakeResponse({ body: "x".repeat(200) });
  };
  const tools = createTrustedToolExecutors({ core, fetchImpl, webSearch: { search: async () => ({ results: [] }) } });
  await assert.rejects(
    tools["finance.source_fetch"]({ url: "https://example.com/private" }, context),
    error => error.code === "source_domain_not_allowlisted",
  );
  await assert.rejects(
    tools["finance.source_fetch"]({ url: "https://www.rbi.org.in/start" }, context),
    error => error.code === "source_domain_not_allowlisted",
  );
  assert.equal(calls, 1);
});

test("source fetch rejects PDF and oversized readable pages instead of pretending to extract them", async (t) => {
  const { core, context } = fixture(t);
  const pdfTool = createTrustedToolExecutors({
    core, webSearch: { search: async () => ({ results: [] }) },
    fetchImpl: async () => fakeResponse({ contentType: "application/pdf", body: "%PDF-" }),
  });
  await assert.rejects(
    pdfTool["finance.source_fetch"]({ url: "https://www.rbi.org.in/report.pdf" }, context),
    error => error.code === "unsupported_source_format",
  );
  const longBody = "a".repeat(1_000_002);
  const largeTool = createTrustedToolExecutors({
    core, webSearch: { search: async () => ({ results: [] }) },
    fetchImpl: async () => fakeResponse({ body: longBody }),
  });
  await assert.rejects(
    largeTool["finance.source_fetch"]({ url: "https://www.rbi.org.in/large" }, context),
    error => error.code === "source_too_large",
  );
});


test("official source retrieval honours the caller's task deadline and reports budget exhaustion", async () => {
  const controller = new AbortController();
  let requestSignal;
  let markStarted;
  const requestStarted = new Promise(resolve => { markStarted = resolve; });
  const pending = retrieveOfficialFinanceSource({
    objective: "Research the RBI monetary policy statement.",
    query: "RBI monetary policy statement",
    sourceUrl: "https://www.rbi.org.in/press-release",
  }, {
    signal: controller.signal,
    fetchImpl: async (_url, options) => {
      requestSignal = options.signal;
      markStarted();
      return await new Promise((_resolve, reject) => {
        if (requestSignal.aborted) {
          reject(requestSignal.reason);
          return;
        }
        requestSignal.addEventListener("abort", () => reject(requestSignal.reason), { once: true });
      });
    },
  });

  await requestStarted;
  controller.abort();
  await assert.rejects(pending, error => error.code === "budget_exhausted");
  assert.equal(requestSignal.aborted, true);
});

test("evidence annotation can only reference a fact already recorded for the same mission", async (t) => {
  const { core, mission, context } = fixture(t);
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Unverified official-source lead.", sourceLocation: "https://www.rbi.org.in/",
    retrievedAtUtc: "2026-11-30T12:00:00.000Z", ttlSeconds: 3600, content: "Source record excerpt.",
  });
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const result = await tools["finance.evidence.record"]({ factId: fact.factId, note: "This source needs a primary-document date check." }, context);
  assert.equal(result.result.factId, fact.factId);
  assert.equal(core.listEvidence(mission.missionId).length, 1);
  assert.equal(core.listMemory("data-scout").length, 1);
  assert.deepEqual(core.listMemory("data-scout")[0].evidenceIds, [fact.factId]);
  await assert.rejects(
    tools["finance.evidence.record"]({ factId: "not-a-fact", note: "Cannot annotate missing facts." }, context),
    error => error.code === "evidence_not_found",
  );
});

test("deterministic calculator supports bounded percentage, growth, loan and risk/reward operations", async (t) => {
  const { core, context } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const quantContext = { ...context, agentId: "quant-strategist" };
  const percent = await tools["quant.decimal.calculate"]({ operation: "percent_change", fromValue: 100, toValue: 125 }, quantContext);
  assert.equal(percent.result.percentChange, 25);
  assert.match(percent.calcId, /^calc_/);
  assert.equal(core.listQuantCalculations(context.missionId)[0].calcId, percent.calcId);
  assert.match(core.listQuantCalculations(context.missionId)[0].resultHash, /^sha256:[a-f0-9]{64}$/);
  const growth = await tools["quant.decimal.calculate"]({ operation: "compound_growth", principal: 1000, annualRatePercent: 10, years: 2, compoundingPerYear: 1 }, quantContext);
  assert.equal(growth.result.futureValue, 1210);
  assert.ok(core.listQuantCalculations(context.missionId).some(item => item.calcId === growth.calcId));
  const payment = await tools["quant.decimal.calculate"]({ operation: "loan_payment", principal: 120000, annualRatePercent: 0, months: 12 }, quantContext);
  assert.equal(payment.result.monthlyPayment, 10000);
  const ratio = await tools["quant.decimal.calculate"]({ operation: "risk_reward", direction: "long", entry: 100, stopLoss: 95, target: 115 }, quantContext);
  assert.equal(ratio.result.rewardToRiskRatio, 3);
  await assert.rejects(
    tools["quant.decimal.calculate"]({ operation: "risk_reward", direction: "long", entry: 100, stopLoss: 105, target: 115 }, quantContext),
    error => error.code === "invalid_risk_reward_levels",
  );
  await assert.rejects(
    tools["quant.decimal.calculate"]({ operation: "percent_change", fromValue: 0, toValue: 10 }, quantContext),
    error => error.code === "division_by_zero",
  );
});

test("Quantitative handoff tools reject inputs that differ from the exact owner-approved calculation", async (t) => {
  const { core, context } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const approvedInput = { operation: "percent_change", fromValue: 100, toValue: 110 };
  const quantContext = {
    ...context,
    agentId: "quant-strategist",
    taskType: "quantitative_review",
    taskInput: { calculation: { toolId: "quant.decimal.calculate", toolInput: approvedInput } },
  };
  await assert.rejects(
    tools["quant.decimal.calculate"]({ ...approvedInput, toValue: 115 }, quantContext),
    error => error.code === "quantitative_input_mismatch",
  );
  await assert.rejects(
    tools["quant.scenario.create"]({
      baseValue: 100, bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -30,
    }, quantContext),
    error => error.code === "quantitative_input_mismatch",
  );
  const approved = await tools["quant.decimal.calculate"](approvedInput, quantContext);
  assert.match(approved.calcId, /^calc_/);
});

test("scenario builder labels user inputs as hypothetical and does not invent probabilities", async (t) => {
  const { core, context } = fixture(t);
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const quantContext = { ...context, agentId: "quant-strategist" };
  const result = await tools["quant.scenario.create"]({
    baseValue: 100, bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -30,
  }, quantContext);
  assert.deepEqual(result.result.scenarios.map(item => item.value), [120, 105, 70]);
  assert.match(result.result.note, /not predictions, probabilities/);
});

test("Risk Auditor vetoes a hash-consistent calculation record whose result fails independent recomputation", async (t) => {
  const { core, mission } = fixture(t);
  const calculation = core.recordQuantCalculation({
    agentId: "quant-strategist", missionId: mission.missionId,
    operation: "percent_change", formula: "((toValue-fromValue)/abs(fromValue))*100",
    inputs: { fromValue: 100, toValue: 125 },
    result: { operation: "percent_change", percentChange: 99 },
  });
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Submit a result containing a mathematically inconsistent calculation record." });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { summary: "Calculation attached.", runId: targetRun.runId, evidenceFactIds: [], calculationIds: [calculation.calcId] } });
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const audited = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(audited.result.checks.calculationLinksExist, true);
  assert.equal(audited.result.checks.calculationHashesMatch, true);
  assert.equal(audited.result.checks.independentRecalculationsPass, false);
  assert.equal(audited.result.calculationReviews[0].checks.resultMatchesFormula, false);
  assert.equal(audited.result.verificationPassed, false);
  assert.equal(audited.result.shouldRecordVerification, true);
  assert.equal(audited.result.verificationStatus, "pending");
  assert.equal(core.listTaskVerificationReceipts({ taskId: task.taskId }).length, 0);
  assert.equal(core.hasCriticalVeto(mission.missionId), false,
    "the target is not marked failed until the successful reviewer invocation is receipt-bound");
});


test("Risk Auditor verifies hash-bound Data Scout source captures while explicitly leaving claim corroboration unassessed", async (t) => {
  const { core, mission } = fixture(t);
  const retrievedAtUtc = new Date().toISOString();
  const sourceUrl = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const payload = {
    title: "RBI official policy release",
    contentType: "text/html; charset=utf-8",
    sourceUrl,
    retrievedAtUtc,
    excerpt: "The Reserve Bank of India publishes this official policy release for regulated financial institutions. ".repeat(2),
    extraction: "bounded_plain_text",
    publicationDate: "2026-12-08",
    publicationDateStatus: "metadata_extracted_not_independently_verified",
    publicationDateSource: "meta",
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official source page retrieved: RBI official policy release",
    sourceLocation: sourceUrl, retrievedAtUtc, ttlSeconds: 86400, content: JSON.stringify(payload),
  });
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", taskType: "finance_research",
    objective: "Capture official central-bank policy source material and preserve provenance.",
  });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: { summary: "Captured one official source page.", runId: targetRun.runId, evidenceFactIds: [fact.factId], calculationIds: [] },
  });
  const tools = createTrustedToolExecutors({ core });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(result.result.checks.dataScoutSourceEvidenceIntegrity, true);
  assert.equal(result.result.sourceEvidenceAssessment.sourceCaptureStatus, "official_pages_captured");
  assert.equal(result.result.sourceEvidenceAssessment.sourceFactCount, 1);
  assert.equal(result.result.sourceEvidenceAssessment.officialPageCaptureCount, 1);
  assert.equal(result.result.sourceEvidenceAssessment.sourceMetadataBoundCount, 1);
  assert.equal(result.result.sourceEvidenceAssessment.distinctOfficialSourceIdentityCount, 1);
  assert.equal(result.result.sourceEvidenceAssessment.sourceIdentityMapMissingCount, 0);
  assert.equal(result.result.sourceEvidenceAssessment.sourceChecks[0].sourceIdentityMapped, true);
  assert.equal(result.result.sourceEvidenceAssessment.sourceChecks[0].canonicalSourceIdentity, "Reserve Bank of India");
  assert.equal(result.result.sourceEvidenceAssessment.sourceChecks[0].sourceIdentityGroup, "reserve bank of india");
  assert.equal(result.result.sourceEvidenceAssessment.claimCorroborationStatus, "not_assessed");
  assert.equal(result.result.verificationPassed, true);
  assert.match(result.result.verificationReason, /claim truth, source independence and conflicts remain unassessed/i);
  assert.ok(result.result.verificationReason.length <= 500);
});


test("Risk Auditor extracts unverified numeric financial candidates linked to exact official source facts", async (t) => {
  const { core, mission } = fixture(t);
  const retrievedAtUtc = new Date().toISOString();
  const sourceRows = [
    {
      url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
      title: "RBI official policy statement",
      excerpt: "The Reserve Bank of India reported its repo rate at 6.50 percent on 8 December 2026 for FY 2026 in its official monetary policy statement.",
      publicationDate: "2026-12-07",
      publicationDateSource: "meta:article:published_time",
      publisherDeclaredAuthors: ["RBI Research Desk"],
      publisherDeclaredName: "Reserve Bank of India",
    },
    {
      url: "https://www.worldbank.org/en/news/press-release/finance-policy",
      title: "World Bank policy reference",
      excerpt: "The Reserve Bank of India reported the repo rate was 6.50 percent on 8 December 2026 for FY 2026 in its published policy statement.",
      publicationDate: "2026-02-30",
      publicationDateSource: "meta:article:published_time",
    },
  ];
  const pageFacts = sourceRows.map(row => {
    const payload = {
      title: row.title, contentType: "text/html; charset=utf-8", sourceUrl: row.url, retrievedAtUtc,
      excerpt: row.excerpt, extraction: "bounded_plain_text",
      publicationDate: row.publicationDate, publicationDateStatus: "metadata_extracted_not_independently_verified",
      publicationDateSource: row.publicationDateSource,
      publisherDeclaredAuthors: row.publisherDeclaredAuthors ?? [],
      publisherDeclaredName: row.publisherDeclaredName ?? null,
      publisherAttributionStatus: (row.publisherDeclaredAuthors?.length || row.publisherDeclaredName)
        ? "self_declared_unverified" : "not_reported",
      evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
    };
    return core.recordEvidence({
      agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
      claim: "Official source page retrieved: " + row.title,
      sourceLocation: row.url, retrievedAtUtc, ttlSeconds: 86400, content: JSON.stringify(payload),
    });
  });
  const searchUrl = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=search-lead";
  const searchPayload = {
    title: "RBI repo-rate search lead",
    snippet: "Unverified search result snippet; not a fetched publisher page.",
    sourceUrl: searchUrl, retrievedAtUtc, publishedDate: null, publicationDateStatus: "not_provided",
    evidenceStatus: "unverified_search_lead", provider: "fixture-search",
    searchNode: "fixture-node", retrievedAt: retrievedAtUtc,
  };
  const searchFact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Unverified public search lead: RBI repo-rate search lead",
    sourceLocation: searchUrl, retrievedAtUtc, ttlSeconds: 3600, content: JSON.stringify(searchPayload),
  });
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", taskType: "finance_research",
    objective: "Review official central-bank policy sources and identify bounded financial statement candidates.",
  });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: {
      summary: "Two official source pages and one unverified search lead were captured.",
      runId: targetRun.runId,
      evidenceFactIds: [...pageFacts.map(item => item.factId), searchFact.factId],
      calculationIds: [],
    },
  });
  const tools = createTrustedToolExecutors({ core });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  const review = result.result.dataScoutFinancialClaimReview;
  assert.equal(result.result.checks.dataScoutSourceEvidenceIntegrity, true);
  assert.equal(result.result.checks.dataScoutClaimCandidateReviewBound, true);
  assert.equal(review.sourceCount, 2);
  assert.deepEqual(review.sourceFactIds, pageFacts.map(item => item.factId));
  assert.deepEqual(review.sourceAttributionProvenance, [
    {
      sourceIndex: 0,
      sourceFactId: pageFacts[0].factId,
      publisherDeclaredAuthors: ["RBI Research Desk"],
      publisherDeclaredName: "Reserve Bank of India",
      publisherAttributionStatus: "self_declared_unverified",
      publisherAuthenticityStatus: "not_authenticated",
    },
    {
      sourceIndex: 1,
      sourceFactId: pageFacts[1].factId,
      publisherDeclaredAuthors: [],
      publisherDeclaredName: null,
      publisherAttributionStatus: "not_reported",
      publisherAuthenticityStatus: "not_authenticated",
    },
  ]);
  assert.deepEqual(review.sourceDateProvenance, [
    {
      sourceIndex: 0,
      sourceFactId: pageFacts[0].factId,
      publicationDate: "2026-12-07",
      publicationDateStatus: "metadata_extracted_not_independently_verified",
      publicationDateSource: "meta:article:published_time",
      retrievedAtUtc,
      eventDateStatus: "not_classified",
    },
    {
      sourceIndex: 1,
      sourceFactId: pageFacts[1].factId,
      publicationDate: null,
      publicationDateStatus: "not_extracted_or_invalid",
      publicationDateSource: null,
      retrievedAtUtc,
      eventDateStatus: "not_classified",
    },
  ]);
  assert.equal(review.eventDateInferencePolicy.includes("does not infer"), true);
  assert.equal(review.candidateCount, 2);
  assert.equal(review.candidates[0].numericMentions.length, 1);
  assert.equal(review.candidates[0].numericMentions[0].raw, "6.50 percent");
  assert.deepEqual(review.candidates[0].contextNormalization.dateMentions.candidates.map(item => item.date), ["2026-12-08"]);
  assert.equal(review.candidates[0].contextNormalization.dateMentions.eventDateStatus, "not_classified");
  assert.equal(review.candidates.every(item => item.status === "candidate_unverified"), true);
  assert.ok(review.candidates.every(item => item.sourceIndex >= 0 && item.sourceIndex < review.sourceFactIds.length));
  assert.equal(review.candidateComparisons.length, 1);
  assert.equal(review.candidateComparisons[0].result, "same_numeric_value_candidate_unverified");
  assert.equal(review.crossSourceAgreement, "candidate_values_match_unverified");
  assert.equal(review.crossSourceConflicts, "not_assessed");
  assert.equal(review.claimTruthStatus, "not_assessed");
  assert.equal(review.sourceIndependenceStatus, "not_assessed");
  assert.equal(review.humanReviewRequired, true);
  assert.equal(review.reviewDocket.assignmentStatus, "not_dispatched");
  assert.equal(review.reviewDocket.automatedVerification, "not_performed");
  assert.equal(review.reviewDocket.dispositionAuthority, "human_review_only");
  assert.deepEqual(review.reviewDocket.checkIds, [
    "source_and_publication",
    "entity_identity",
    "metric_definition",
    "reporting_period",
    "numeric_value_and_units",
    "source_independence",
  ]);
  assert.ok(Buffer.byteLength(JSON.stringify(result.result), "utf8") < 8_000,
    "Risk verification tool result must stay below the 8 KiB worker limit.");
  assert.equal(review.sourceFactIds.includes(searchFact.factId), false);
  assert.match(review.candidates[0].text, /repo rate at 6.50 percent/i);
  assert.ok(Array.isArray(review.candidates[0].topicTags));
  const compactSourceCheck = result.result.sourceEvidenceAssessment.sourceChecks[0];
  for (const key of [
    "contentHashMatches",
    "recordedByDataScout",
    "officialUrlAllowed",
    "sourceUrlMatches",
    "retrievalTimestampMatches",
    "fresh",
    "sourceIdentityMapped",
  ]) {
    assert.equal(compactSourceCheck[key], true, "Risk-facing compact source check must preserve " + key);
  }
  assert.equal(result.result.verificationPassed, true);
  assert.match(result.result.verificationReason, /claim truth, source independence and conflicts remain unassessed/i);
});

test("Risk Auditor flags different normalized candidate values for human review without calling them verified conflicts", async (t) => {
  const { core, mission } = fixture(t);
  const retrievedAtUtc = new Date().toISOString();
  const values = [
    { url: "https://www.rbi.org.in/policy", title: "RBI policy statement", rate: "6.50" },
    { url: "https://www.worldbank.org/policy", title: "World Bank policy reference", rate: "6.75" },
  ];
  const facts = values.map(row => {
    const excerpt = "The Reserve Bank of India reported its repo rate at " + row.rate + " percent for FY 2026 in the official monetary policy statement.";
    const payload = {
      title: row.title, contentType: "text/html; charset=utf-8", sourceUrl: row.url, retrievedAtUtc,
      excerpt, extraction: "bounded_plain_text", publicationDate: null,
      publicationDateStatus: "not_extracted", publicationDateSource: null,
      evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
    };
    return core.recordEvidence({
      agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
      claim: "Official source page retrieved: " + row.title, sourceLocation: row.url,
      retrievedAtUtc, ttlSeconds: 86400, content: JSON.stringify(payload),
    });
  });
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", taskType: "finance_research",
    objective: "Compare official financial source statements without claiming truth.",
  });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: { summary: "Two official source pages captured.", runId: targetRun.runId, evidenceFactIds: facts.map(item => item.factId), calculationIds: [] },
  });
  const tools = createTrustedToolExecutors({ core });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  const review = result.result.dataScoutFinancialClaimReview;
  assert.equal(review.candidateCount, 2);
  assert.equal(review.candidateComparisons.length, 1);
  assert.equal(review.candidateComparisons[0].result, "different_numeric_values_candidate_unverified");
  assert.equal(review.crossSourceAgreement, "candidate_value_differences_require_human_review");
  assert.equal(review.crossSourceConflicts, "not_assessed");
  assert.equal(review.claimTruthStatus, "not_assessed");
  assert.equal(result.result.verificationPassed, true);
});

test("Risk Auditor rejects Data Scout source evidence when its persisted content hash does not match", async (t) => {
  const { core, mission } = fixture(t);
  const retrievedAtUtc = new Date().toISOString();
  const sourceUrl = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const payload = {
    title: "RBI official policy release",
    contentType: "text/html; charset=utf-8",
    sourceUrl,
    retrievedAtUtc,
    excerpt: "The Reserve Bank of India publishes this official policy release for regulated financial institutions. ".repeat(2),
    extraction: "bounded_plain_text",
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official source page retrieved: RBI official policy release",
    sourceLocation: sourceUrl, retrievedAtUtc, ttlSeconds: 86400, content: JSON.stringify(payload),
  });
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", taskType: "finance_research",
    objective: "Capture official central-bank policy source material and preserve provenance.",
  });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: { summary: "Captured one official source page.", runId: targetRun.runId, evidenceFactIds: [fact.factId], calculationIds: [] },
  });
  const auditedCore = Object.create(core);
  auditedCore.listEvidence = (missionId, limit) => core.listEvidence(missionId, limit).map(item => ({
    ...item,
    contentSha256: "sha256:" + "0".repeat(64),
  }));
  const tools = createTrustedToolExecutors({ core: auditedCore });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(result.result.sourceEvidenceAssessment.contentHashesMatch, false);
  assert.equal(result.result.checks.dataScoutSourceEvidenceIntegrity, false);
  assert.equal(result.result.verificationPassed, false);
});


test("Risk Auditor rejects a Data Scout source whose hashed URL metadata differs from its source location", async (t) => {
  const { core, mission } = fixture(t);
  const retrievedAtUtc = new Date().toISOString();
  const sourceUrl = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const payload = {
    title: "RBI official policy release",
    contentType: "text/html; charset=utf-8",
    sourceUrl: "https://www.nseindia.com/market-data",
    retrievedAtUtc,
    excerpt: "The Reserve Bank of India publishes this official policy release for regulated financial institutions. ".repeat(2),
    extraction: "bounded_plain_text",
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official source page retrieved: RBI official policy release",
    sourceLocation: sourceUrl, retrievedAtUtc, ttlSeconds: 86400, content: JSON.stringify(payload),
  });
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", taskType: "finance_research",
    objective: "Capture official central-bank policy source material and preserve provenance.",
  });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: { summary: "Captured one official source page.", runId: targetRun.runId, evidenceFactIds: [fact.factId], calculationIds: [] },
  });
  const tools = createTrustedToolExecutors({ core });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(result.result.sourceEvidenceAssessment.contentHashesMatch, true);
  assert.equal(result.result.sourceEvidenceAssessment.sourceMetadataBoundCount, 0);
  assert.equal(result.result.checks.dataScoutSourceEvidenceIntegrity, false);
  assert.equal(result.result.verificationPassed, false);
});

test("Risk Auditor blocks a Data Scout finance research task with no source evidence", async (t) => {
  const { core, mission } = fixture(t);
  const task = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", taskType: "finance_research",
    objective: "Research official financial source material.",
  });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({
    agentId: "data-scout", taskId: task.taskId,
    output: { summary: "No source evidence was collected.", runId: targetRun.runId, evidenceFactIds: [], calculationIds: [] },
  });
  const tools = createTrustedToolExecutors({ core });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(result.result.sourceEvidenceAssessment.sourceCaptureStatus, "no_source_evidence");
  assert.equal(result.result.checks.dataScoutSourceEvidenceIntegrity, false);
  assert.equal(result.result.verificationPassed, false);
});

test("Risk Auditor verifies stored artifact hash and mission evidence IDs before passing the task", async (t) => {
  const { core, mission, context } = fixture(t);
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "quant-strategist",
    requestedByAgentId: "commander",
    taskType: "finance_calculation",
    objective: "Produce a source-linked deterministic financial calculation artifact.",
  });
  const calculation = core.recordQuantCalculation({
    agentId: "quant-strategist", missionId: mission.missionId, taskId: task.taskId,
    operation: "percent_change", formula: "((toValue-fromValue)/abs(fromValue))*100",
    inputs: { fromValue: 100, toValue: 125 },
    result: { operation: "percent_change", formula: "((toValue-fromValue)/abs(fromValue))*100", percentChange: 25 },
  });
  const fact = core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "market_data",
    claim: "A recorded source fact.", sourceLocation: "https://www.rbi.org.in/",
    retrievedAtUtc: "2026-11-30T12:00:00.000Z", ttlSeconds: 3600, content: "Fact record.",
  });
  const targetRun = core.claimNextTask("quant-strategist");
  core.completeTask({ agentId: "quant-strategist", taskId: task.taskId, output: { summary: "Source-linked Quant calculation.", runId: targetRun.runId, evidenceFactIds: [fact.factId], calculationIds: [calculation.calcId] } });
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId, missionObjective: mission.objective },
  );
  assert.equal(result.result.checks.taskCompleted, true);
  assert.equal(result.result.checks.artifactHashMatchesTask, true);
  assert.equal(result.result.checks.evidenceLinksExist, true);
  assert.equal(result.result.checks.calculationLinksExist, true);
  assert.equal(result.result.checks.calculationHashesMatch, true);
  assert.equal(result.result.checks.independentRecalculationsPass, true);
  assert.equal(result.result.verificationPassed, true);
  assert.equal(result.result.shouldRecordVerification, true);
  assert.equal(result.result.verificationStatus, "pending");
  assert.equal(core.getMission(mission.missionId).tasks[0].verificationStatus, "pending",
    "a passing inspection is not accepted until its Risk Auditor invocation is durably completed");
});

test("Risk Auditor issues a critical veto when an artifact references missing evidence", async (t) => {
  const { core, mission } = fixture(t);
  const task = core.enqueueTask({ missionId: mission.missionId, agentId: "data-scout", objective: "Create an artifact with an invalid evidence reference." });
  const targetRun = core.claimNextTask("data-scout");
  core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { summary: "Unsupported claim.", runId: targetRun.runId, evidenceFactIds: ["fact_does_not_exist"] } });
  const tools = createTrustedToolExecutors({ core, webSearch: { search: async () => ({ results: [] }) } });
  const result = await tools["risk.artifact.verify"](
    { targetTaskId: task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(result.result.checks.evidenceLinksExist, false);
  assert.equal(result.result.verificationPassed, false);
  assert.equal(result.result.shouldRecordVerification, true);
  assert.equal(result.result.verificationStatus, "pending");
  assert.equal(core.hasCriticalVeto(mission.missionId), false);
});


function enableRegisteredTestTool(core, agentId, toolId, permissionKey) {
  const existing = core.listTools().find(item => item.toolId === toolId);
  if (!existing) {
    core.registerTool({
      createdByAgentId: "commander",
      toolId,
      name: toolId,
      description: "Test-only binding for exact Risk Auditor invocation receipts.",
      permissionKey,
      domain: "finance",
    });
  }
  core.setToolEnabled({ updatedByAgentId: "commander", toolId, enabled: true });
  core.bindTool({ updatedByAgentId: "commander", agentId, toolId, enabled: true });
}

async function completeUxNewsResearchFixture(core, mission, tools, options = {}) {
  enableRegisteredTestTool(core, "ux-intelligence", "news.source.triage", "news.intelligence.readonly");
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "ux-intelligence",
    taskType: "news_research",
    objective: "Triage user-supplied financial news with explicit source chronology.",
    input: { sourceMode: "user_supplied_only" },
  });
  assert.ok(core.claimNextTask("ux-intelligence", task.taskId));
  const targetRun = core.listRuns({ agentId: "ux-intelligence", limit: 20 }).find(item => item.taskId === task.taskId);
  assert.ok(targetRun);
  const retrievedAtUtc = new Date().toISOString();
  const sourceInput = [
    {
      sourceName: "Reuters",
      title: "User-supplied report about financial policy",
      claim: "The user supplied a report describing a policy announcement.",
      sourceLocation: "https://www.reuters.com/markets/",
      publicationDate: "2026-12-08",
      eventDate: "2026-12-07",
      retrievedAtUtc,
      ttlSeconds: 3600,
      content: "User-supplied excerpt: the report describes a financial policy update. No independent fetch or corroboration is performed.",
    },
    {
      sourceName: "Reserve Bank of India",
      title: "User-supplied central bank release excerpt",
      claim: "The user supplied an excerpt attributed to a central bank release.",
      sourceLocation: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
      publicationDate: null,
      eventDate: null,
      retrievedAtUtc,
      ttlSeconds: 3600,
      content: "User-supplied excerpt: the release discusses financial conditions and market operations. No independent fetch or corroboration is performed.",
    },
  ];
  const triage = await tools["news.source.triage"](
    { sources: sourceInput },
    { agentId: "ux-intelligence", missionId: mission.missionId, taskId: task.taskId, taskType: "news_research" },
  );
  const toolInvocationOutput = {
    summary: triage.summary,
    result: triage.result,
    evidenceFactIds: triage.evidenceFactIds,
    calculationIds: [],
  };
  const invocation = core.startToolInvocation({
    agentId: "ux-intelligence",
    missionId: mission.missionId,
    taskId: task.taskId,
    runId: targetRun.runId,
    toolId: "news.source.triage",
    stepNumber: 1,
    input: { sources: sourceInput },
  });
  core.completeToolInvocation({
    agentId: "ux-intelligence",
    invocationId: invocation.invocationId,
    output: toolInvocationOutput,
  });
  const artifactResult = structuredClone(toolInvocationOutput);
  if (options.tamperPublicationDate) {
    artifactResult.result.sources[0].publicationDate = "2026-12-06";
  }
  const toolResult = {
    stepNumber: 1,
    toolId: "news.source.triage",
    toolInvocationId: invocation.invocationId,
    resultSummary: triage.summary,
    result: artifactResult.result,
    evidenceFactIds: triage.evidenceFactIds,
    calculationIds: [],
  };
  core.completeTask({
    agentId: "ux-intelligence",
    taskId: task.taskId,
    output: {
      summary: "UX Intelligence preserved user-supplied source metadata and chronology.",
      runId: targetRun.runId,
      evidenceFactIds: triage.evidenceFactIds,
      calculationIds: [],
      toolResults: [toolResult],
    },
  });
  return { task, targetRun, toolResult, triage, invocation };
}

test("Risk Auditor independently checks UX news source provenance and binds the exact triage invocation", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core });
  const target = await completeUxNewsResearchFixture(core, mission, tools);
  enableRegisteredTestTool(core, "risk-auditor", "risk.artifact.verify", "audit.verify");
  const reviewerTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently verify the UX Intelligence source-capture lineage.",
    input: { targetTaskId: target.task.taskId },
  });
  assert.ok(core.claimNextTask("risk-auditor", reviewerTask.taskId));
  const reviewerRun = core.listRuns({ agentId: "risk-auditor", limit: 20 }).find(item => item.taskId === reviewerTask.taskId);
  assert.ok(reviewerRun);
  const riskResult = await tools["risk.artifact.verify"](
    { targetTaskId: target.task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId, taskId: reviewerTask.taskId },
  );
  assert.equal(riskResult.result.checks.uxNewsSourceEvidenceIntegrity, true);
  assert.equal(riskResult.result.checks.uxNewsToolInvocationBound, true);
  assert.equal(riskResult.result.uxNewsSourceAssessment.sourceCount, 2);
  assert.equal(riskResult.result.uxNewsSourceAssessment.publisherIdentityMatchesHost, true);
  assert.equal(riskResult.result.uxNewsSourceAssessment.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(riskResult.result.uxNewsSourceAssessment.remoteFetchPerformed, false);
  assert.equal(riskResult.result.uxNewsSourceAssessment.claimTruthStatus, "not_assessed");
  assert.equal(riskResult.result.uxNewsSourceAssessment.sourceIndependenceStatus, "not_assessed");
  assert.equal(riskResult.result.uxNewsSourceAssessment.eventDateSemanticsStatus, "not_classified");
  assert.equal(riskResult.result.verificationPassed, true);
  assert.equal(riskResult.result.shouldRecordVerification, true);

  const reviewerOutput = {
    summary: riskResult.summary,
    result: riskResult.result,
    evidenceFactIds: riskResult.evidenceFactIds ?? [],
    calculationIds: riskResult.calculationIds ?? [],
  };
  const reviewerInvocation = core.startToolInvocation({
    agentId: "risk-auditor",
    missionId: mission.missionId,
    taskId: reviewerTask.taskId,
    runId: reviewerRun.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId: target.task.taskId },
  });
  core.completeToolInvocation({
    agentId: "risk-auditor",
    invocationId: reviewerInvocation.invocationId,
    output: reviewerOutput,
  });
  const reviewerOutputHash = "sha256:" + createHash("sha256")
    .update(JSON.stringify(reviewerOutput), "utf8").digest("hex");
  const targetArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === target.task.taskId);
  assert.ok(targetArtifact);
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: target.task.taskId,
    passed: true,
    reason: riskResult.result.verificationReason,
    receipt: {
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: reviewerRun.runId,
      reviewerInvocationId: reviewerInvocation.invocationId,
      targetRunId: target.targetRun.runId,
      targetArtifactId: targetArtifact.artifactId,
      targetArtifactHash: targetArtifact.contentHash,
      reviewerOutputHash,
      reviewerOutput,
      checks: riskResult.result.checks,
    },
  });
  assert.equal(verification.task.verificationStatus, "passed");
  assert.equal(core.listTaskVerificationReceipts({ taskId: target.task.taskId, limit: 5 })[0].passed, true);
  core.completeTask({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    output: { summary: "UX news source-capture lineage verified; content remains unverified.", runId: reviewerRun.runId, toolResults: [{
      stepNumber: 1, toolId: "risk.artifact.verify", toolInvocationId: reviewerInvocation.invocationId,
      resultSummary: riskResult.summary, result: riskResult.result,
      evidenceFactIds: reviewerOutput.evidenceFactIds, calculationIds: [],
    }] },
  });
});

test("Risk Auditor rejects UX news evidence when the Risk-visible publication date differs from its hashed capture", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core });
  const target = await completeUxNewsResearchFixture(core, mission, tools, { tamperPublicationDate: true });
  const risk = await tools["risk.artifact.verify"](
    { targetTaskId: target.task.taskId },
    { agentId: "risk-auditor", missionId: mission.missionId },
  );
  assert.equal(risk.result.checks.uxNewsSourceEvidenceIntegrity, false);
  assert.equal(risk.result.checks.uxNewsToolInvocationBound, false);
  assert.equal(risk.result.verificationPassed, false);
  assert.equal(risk.result.shouldRecordVerification, true);
  assert.equal(risk.result.uxNewsSourceAssessment.publicationEventRetrievalFieldsPreserved, false);
});


test("UX news research consumes only an invocation-bound Risk-passed Data Scout child and its own report is independently reviewable", async (t) => {
  const nowIso = new Date().toISOString();
  const { core, mission } = fixture(t, { objective: "Research official financial policy and market developments." });
  const officialUrl = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const html = '<html><head><title>RBI financial policy release</title><meta name="date" content="2026-12-08"></head><body><h1>Official financial policy release</h1><p>'
    + "The Reserve Bank of India publishes this financial policy release for regulated financial institutions and market participants. ".repeat(3)
    + "</p></body></html>";
  const tools = createTrustedToolExecutors({
    core,
    fetchImpl: async (url, init) => {
      assert.equal(url, officialUrl);
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "manual");
      return fakeResponse({ body: html });
    },
  });

  const parent = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "ux-intelligence",
    requestedByAgentId: "commander",
    taskType: "news_research",
    objective: "Coordinate finance-news research with a Data Scout child and independent Risk review.",
    input: { query: "central bank policy and financial market developments" },
  });
  const parentRun = core.claimNextTask("ux-intelligence", parent.taskId);
  const scout = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parent.taskId,
    requestedByAgentId: "ux-intelligence",
    agentId: "data-scout",
    taskType: "finance_research",
    objective: "Retrieve official finance source pages for the assigned finance-news query.",
    input: { query: "central bank policy and financial market developments", limit: 3 },
  });
  await assert.rejects(
    () => tools["ux.news.consume_verified_scout"]({ dataScoutTaskId: scout.taskId }, {
      agentId: "ux-intelligence", missionId: mission.missionId,
      taskId: parent.taskId, taskType: "news_research",
    }),
    error => error.code === "verified_scout_task_required",
    "UX cannot consume a queued or pending-verification Data Scout child.",
  );
  core.waitForChildren({ agentId: "ux-intelligence", taskId: parent.taskId, runId: parentRun.runId });

  const scoutRun = core.claimNextTask("data-scout", scout.taskId);
  const sourceFetchInput = { url: officialUrl };
  const sourceFetchInvocation = core.startToolInvocation({
    agentId: "data-scout", missionId: mission.missionId, taskId: scout.taskId,
    runId: scoutRun.runId, toolId: "finance.source_fetch", stepNumber: 1,
    input: sourceFetchInput,
  });
  const sourceFetch = await tools["finance.source_fetch"](sourceFetchInput, {
    agentId: "data-scout", missionId: mission.missionId, taskId: scout.taskId,
    runId: scoutRun.runId, missionObjective: mission.objective,
  });
  const sourceFetchOutput = {
    summary: sourceFetch.summary,
    result: sourceFetch.result,
    evidenceFactIds: sourceFetch.evidenceFactIds,
    calculationIds: [],
  };
  const completedSourceFetchInvocation = core.completeToolInvocation({
    invocationId: sourceFetchInvocation.invocationId,
    agentId: "data-scout",
    output: sourceFetchOutput,
  });
  const scoutToolResult = {
    stepNumber: 1,
    toolId: "finance.source_fetch",
    toolInvocationId: sourceFetchInvocation.invocationId,
    actionSummary: "Retrieve the official public finance source.",
    resultSummary: sourceFetch.summary,
    result: sourceFetch.result,
    evidenceFactIds: sourceFetch.evidenceFactIds,
    calculationIds: [],
  };
  core.completeTask({
    agentId: "data-scout", taskId: scout.taskId, artifactType: "agent_runtime_result",
    output: {
      schemaVersion: 1, missionId: mission.missionId, taskId: scout.taskId,
      runId: scoutRun.runId, agentId: "data-scout",
      summary: "Data Scout retrieved one official finance page and preserved its capture metadata.",
      evidenceFactIds: sourceFetch.evidenceFactIds,
      calculationIds: [],
      toolResults: [scoutToolResult],
      sourceFetchInvocationOutputHash: completedSourceFetchInvocation.outputHash,
    },
  });
  assert.equal(core.getTask(parent.taskId).status, "queued");

  const resumedParentRun = core.claimNextTask("ux-intelligence", parent.taskId);
  const riskChild = core.enqueueTask({
    missionId: mission.missionId,
    parentTaskId: parent.taskId,
    requestedByAgentId: "ux-intelligence",
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout finance-news source capture.",
    input: { targetTaskId: scout.taskId },
  });
  core.waitForChildren({
    agentId: "ux-intelligence", taskId: parent.taskId, runId: resumedParentRun.runId,
  });

  const riskRun = core.claimNextTask("risk-auditor", riskChild.taskId);
  const riskInput = { targetTaskId: scout.taskId };
  const riskInvocation = core.startToolInvocation({
    agentId: "risk-auditor", missionId: mission.missionId, taskId: riskChild.taskId,
    runId: riskRun.runId, toolId: "risk.artifact.verify", stepNumber: 1,
    input: riskInput,
  });
  const dataScoutRiskResult = await tools["risk.artifact.verify"](riskInput, {
    agentId: "risk-auditor", missionId: mission.missionId, taskId: riskChild.taskId,
    runId: riskRun.runId, missionObjective: mission.objective,
  });
  assert.equal(dataScoutRiskResult.result.checks.dataScoutSourceEvidenceIntegrity, true);
  assert.equal(dataScoutRiskResult.result.checks.dataScoutClaimCandidateReviewBound, true);
  assert.equal(dataScoutRiskResult.result.verificationPassed, true);
  const dataScoutRiskOutput = {
    summary: dataScoutRiskResult.summary,
    result: dataScoutRiskResult.result,
    evidenceFactIds: dataScoutRiskResult.evidenceFactIds ?? [],
    calculationIds: dataScoutRiskResult.calcIds ?? [],
  };
  const completedRiskInvocation = core.completeToolInvocation({
    invocationId: riskInvocation.invocationId,
    agentId: "risk-auditor",
    output: dataScoutRiskOutput,
  });
  const scoutArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === scout.taskId);
  const dataScoutVerification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: scout.taskId,
    passed: true,
    reason: dataScoutRiskResult.result.verificationReason,
    receipt: {
      reviewerTaskId: riskChild.taskId,
      reviewerRunId: riskRun.runId,
      reviewerInvocationId: riskInvocation.invocationId,
      reviewerOutputHash: completedRiskInvocation.outputHash,
      reviewerOutput: dataScoutRiskOutput,
      targetRunId: scoutRun.runId,
      targetArtifactId: scoutArtifact.artifactId,
      targetArtifactHash: scoutArtifact.contentHash,
      checks: dataScoutRiskResult.result.checks,
    },
  });
  assert.equal(dataScoutVerification.task.verificationStatus, "passed");
  core.completeTask({
    agentId: "risk-auditor", taskId: riskChild.taskId, artifactType: "agent_runtime_result",
    output: {
      schemaVersion: 1, missionId: mission.missionId, taskId: riskChild.taskId,
      runId: riskRun.runId, agentId: "risk-auditor",
      summary: "Risk Auditor completed the independent Data Scout source review.",
      evidenceFactIds: dataScoutRiskOutput.evidenceFactIds,
      calculationIds: [],
      toolResults: [{
        stepNumber: 1, toolId: "risk.artifact.verify",
        toolInvocationId: riskInvocation.invocationId,
        actionSummary: "Verify the exact Data Scout source-capture artifact.",
        resultSummary: dataScoutRiskResult.summary,
        result: dataScoutRiskResult.result,
        evidenceFactIds: dataScoutRiskOutput.evidenceFactIds,
        calculationIds: [],
      }],
    },
  });

  const children = core.listChildTasks(parent.taskId, "ux-intelligence");
  assert.deepEqual(children.find(item => item.taskId === riskChild.taskId).reviewedTargetTaskIds, [scout.taskId]);
  assert.equal(core.getTask(parent.taskId).status, "queued");

  const finalParentRun = core.claimNextTask("ux-intelligence", parent.taskId);
  const consumeInput = { dataScoutTaskId: scout.taskId };
  const consumeInvocation = core.startToolInvocation({
    agentId: "ux-intelligence", missionId: mission.missionId, taskId: parent.taskId,
    runId: finalParentRun.runId, toolId: "ux.news.consume_verified_scout",
    stepNumber: 1, input: consumeInput,
  });
  const brief = await tools["ux.news.consume_verified_scout"](consumeInput, {
    agentId: "ux-intelligence", missionId: mission.missionId,
    taskId: parent.taskId, runId: finalParentRun.runId,
    taskType: "news_research",
  });
  assert.equal(brief.result.status, "ready");
  assert.equal(brief.result.dataScoutTaskId, scout.taskId);
  assert.equal(brief.result.riskVerificationId, dataScoutVerification.verificationReceipt.verificationId);
  assert.deepEqual(brief.evidenceFactIds, sourceFetch.evidenceFactIds);
  assert.equal(brief.result.claimTruthStatus, "not_assessed");
  assert.equal(brief.result.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(brief.result.sourceIndependenceStatus, "not_assessed");
  assert.equal(brief.result.investmentMeritStatus, "not_assessed");
  const consumeOutput = {
    summary: brief.summary, result: brief.result,
    evidenceFactIds: brief.evidenceFactIds, calculationIds: [],
  };
  const completedConsumeInvocation = core.completeToolInvocation({
    invocationId: consumeInvocation.invocationId,
    agentId: "ux-intelligence",
    output: consumeOutput,
  });
  core.completeTask({
    agentId: "ux-intelligence", taskId: parent.taskId, artifactType: "agent_runtime_result",
    output: {
      schemaVersion: 1, missionId: mission.missionId, taskId: parent.taskId,
      runId: finalParentRun.runId, agentId: "ux-intelligence",
      summary: "UX Intelligence integrated the exact Risk-passed Data Scout research brief.",
      evidenceFactIds: brief.evidenceFactIds,
      calculationIds: [],
      toolResults: [{
        stepNumber: 1, toolId: "ux.news.consume_verified_scout",
        toolInvocationId: consumeInvocation.invocationId,
        actionSummary: "Build the finance-news brief from the verified Data Scout child.",
        resultSummary: brief.summary,
        result: brief.result,
        evidenceFactIds: brief.evidenceFactIds,
        calculationIds: [],
      }],
      consumeInvocationOutputHash: completedConsumeInvocation.outputHash,
    },
  });

  const uxRiskTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify UX Intelligence's finance-news report and exact Data Scout/Risk lineage.",
    input: { targetTaskId: parent.taskId },
  });
  const uxRiskRun = core.claimNextTask("risk-auditor", uxRiskTask.taskId);
  const uxRiskInput = { targetTaskId: parent.taskId };
  const uxRiskInvocation = core.startToolInvocation({
    agentId: "risk-auditor", missionId: mission.missionId, taskId: uxRiskTask.taskId,
    runId: uxRiskRun.runId, toolId: "risk.artifact.verify", stepNumber: 1,
    input: uxRiskInput,
  });
  const uxRiskResult = await tools["risk.artifact.verify"](uxRiskInput, {
    agentId: "risk-auditor", missionId: mission.missionId, taskId: uxRiskTask.taskId,
    runId: uxRiskRun.runId, missionObjective: mission.objective,
  });
  assert.equal(uxRiskResult.result.checks.uxNewsSourceEvidenceIntegrity, true);
  assert.equal(uxRiskResult.result.checks.uxNewsToolInvocationBound, true);
  assert.equal(uxRiskResult.result.uxNewsSourceAssessment.riskReceiptBound, true);
  assert.equal(uxRiskResult.result.uxNewsSourceAssessment.sourceCount, 1);
  assert.equal(uxRiskResult.result.verificationPassed, true);
  const uxRiskOutput = {
    summary: uxRiskResult.summary,
    result: uxRiskResult.result,
    evidenceFactIds: uxRiskResult.evidenceFactIds ?? [],
    calculationIds: uxRiskResult.calcIds ?? [],
  };
  const completedUxRiskInvocation = core.completeToolInvocation({
    invocationId: uxRiskInvocation.invocationId,
    agentId: "risk-auditor",
    output: uxRiskOutput,
  });
  const uxArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === parent.taskId);
  const uxVerification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: parent.taskId,
    passed: true,
    reason: uxRiskResult.result.verificationReason,
    receipt: {
      reviewerTaskId: uxRiskTask.taskId,
      reviewerRunId: uxRiskRun.runId,
      reviewerInvocationId: uxRiskInvocation.invocationId,
      reviewerOutputHash: completedUxRiskInvocation.outputHash,
      reviewerOutput: uxRiskOutput,
      targetRunId: finalParentRun.runId,
      targetArtifactId: uxArtifact.artifactId,
      targetArtifactHash: uxArtifact.contentHash,
      checks: uxRiskResult.result.checks,
    },
  });
  assert.equal(uxVerification.task.verificationStatus, "passed");
});

test("UX news publisher label must match the allowlisted hostname", () => {
  assert.deepEqual(
    matchFinanceSourceLabelToHostname("https://www.reuters.com/markets/", "Reuters", "publisher"),
    { matches: true, canonicalName: "Reuters", domain: "reuters.com" },
  );
  assert.deepEqual(
    matchFinanceSourceLabelToHostname("https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx", "Reserve Bank of India", "official"),
    { matches: true, canonicalName: "Reserve Bank of India", domain: "rbi.org.in" },
  );
  assert.equal(
    matchFinanceSourceLabelToHostname("https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx", "Reuters", "official").matches,
    false,
  );
  assert.equal(
    matchFinanceSourceLabelToHostname("https://www.reuters.com/markets/", "Reserve Bank of India", "publisher").matches,
    false,
  );
  assert.equal(
    matchFinanceSourceLabelToHostname("https://example.com/", "Reuters", "publisher").matches,
    false,
  );
  assert.equal(
    matchFinanceSourceLabelToHostname("https://www.reuters.com/markets/", "Reuters", "official").matches,
    false,
  );
  assert.deepEqual(
    getFinanceSourceIdentityForUrl("https://www.bbc.co.uk/news", "publisher"),
    {
      category: "publisher",
      canonicalName: "BBC",
      domain: "bbc.co.uk",
      identityGroup: "bbc",
    },
  );
  assert.equal(
    getFinanceSourceIdentityForUrl("https://www.reuters.com/markets", "official"),
    null,
  );

});


test("private workspace tools derive identity from runtime context for all six employees", async (t) => {
  const { core, mission } = fixture(t);
  const tools = createTrustedToolExecutors({ core });
  const agents = core.listAgents();
  assert.equal(agents.length, 6);

  for (const agent of agents) {
    const context = { agentId: agent.agentId, missionId: mission.missionId };
    const note = "private working note for " + agent.agentId;
    const write = await tools["agent.workspace.write"]({
      key: "work/identity", expectedVersion: 0,
      value: { owner: agent.agentId, note },
    }, context);
    assert.equal(write.result.item.agentId, agent.agentId);
    assert.equal(write.result.item.version, 1);

    const listed = await tools["agent.workspace.list"]({ keyPrefix: "work/", limit: 10 }, context);
    assert.equal(listed.result.itemCount, 1);
    assert.equal(listed.result.items[0].key, "work/identity");

    const read = await tools["agent.workspace.read"]({ key: "work/identity" }, context);
    assert.equal(read.result.item.agentId, agent.agentId);
    assert.equal(read.result.item.value.owner, agent.agentId);
    assert.equal(read.result.item.value.note, note);
    assert.match(read.result.item.valueHash, /^sha256:[a-f0-9]{64}$/);
  }

  // A forged agentId in model-supplied input cannot change the namespace used by the executor.
  const quantRead = await tools["agent.workspace.read"](
    { key: "work/identity", agentId: "data-scout" },
    { agentId: "quant-strategist", missionId: mission.missionId },
  );
  assert.equal(quantRead.result.agentId, "quant-strategist");
  assert.equal(quantRead.result.item.value.owner, "quant-strategist");
  assert.notEqual(quantRead.result.item.value.note, "private working note for data-scout");

  const evolution = agents.find(agent => agent.agentId === "evolution-agent");
  assert.ok(evolution);
  assert.ok(!evolution.permissions.includes("tasks.execute"),
    "Evolution can maintain its private review workspace without ordinary task execution.");
  assert.ok(!JSON.stringify(core.listTrace({ limit: 50 })).includes("private working note"),
    "workspace content is not copied into the shared trace ledger");
});
