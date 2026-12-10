import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createBrowserOperationalOutcomeReport } from "../src/browser-agent-os/outcome-report.mjs";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

async function hashJson(value) {
  const encoded = JSON.stringify(value);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const checks = {
  taskCompleted: true,
  targetRunBound: true,
  targetArtifactRunBound: true,
  artifactExists: true,
  artifactHashMatchesTask: true,
  evidenceLinksExist: true,
  evidenceFresh: true,
  calculationLinksExist: true,
  calculationHashesMatch: true,
  independentRecalculationsPass: true,
  sourceCandidateLineagePass: true,
  outputRequirementsPass: true,
};

async function acceptedBrowserMission() {
  const missionId = "browser-mission-1";
  const targetTaskId = "data-task-1";
  const reviewerTaskId = "risk-task-1";
  const targetRunId = "data-run-1";
  const reviewerRunId = "risk-run-1";
  const targetArtifactId = "data-artifact-1";
  const reviewerArtifactId = "risk-artifact-1";
  const reviewerInvocationId = "risk-invocation-1";
  const verificationId = "verification-1";
  const targetCompletedAt = "2026-12-10T10:00:00.000Z";
  const reviewCompletedAt = "2026-12-10T10:05:00.000Z";
  const targetOutput = { summary: "Source review complete.", evidenceFactIds: ["fact-1"], calculationIds: [] };
  const targetOutputHash = await hashJson(targetOutput);
  const reviewerOutput = {
    summary: "Integrity checks passed. Factual truth remains separate.",
    verificationId,
    targetTaskId,
    targetRunId,
    targetArtifactId,
    targetArtifactHash: targetOutputHash,
    reviewerTaskId,
    reviewerRunId,
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId,
    reviewerToolId: "evidence-validator",
    passed: true,
    critical: false,
    checks,
    vetoId: null,
    evidenceFactIds: ["fact-1"],
    calculationIds: [],
  };
  const reviewerOutputHash = await hashJson(reviewerOutput);
  const invocationArgs = {
    targetTaskId,
    targetRunId,
    targetArtifactId,
    targetArtifactHash: targetOutputHash,
    reviewerTaskId,
    reviewerRunId,
    reviewerAgentId: "risk-auditor",
    toolId: "evidence-validator",
  };
  const reviewerInputHash = await hashJson(invocationArgs);
  const agents = [
    { agentId: "commander", displayName: "Commander", role: "orchestrator" },
    { agentId: "data-scout", displayName: "Data Scout", role: "finance_research" },
    { agentId: "quant-strategist", displayName: "Quant Strategist", role: "analysis" },
    { agentId: "risk-auditor", displayName: "Risk Auditor", role: "independent_review" },
    { agentId: "ux-intelligence", displayName: "UX Intelligence", role: "product_review" },
    { agentId: "evolution-agent", displayName: "Evolution Agent", role: "governed_improvement" },
  ];
  const tasks = [
    {
      taskId: targetTaskId, missionId, agentId: "data-scout", taskType: "finance_research",
      status: "completed", verificationStatus: "passed", completedAt: targetCompletedAt,
      output: targetOutput, outputHash: targetOutputHash, createdAt: "2026-12-10T09:50:00.000Z",
    },
    {
      taskId: reviewerTaskId, missionId, agentId: "risk-auditor", taskType: "risk_review",
      status: "completed", verificationStatus: "passed", completedAt: reviewCompletedAt,
      input: { targetTaskId }, output: reviewerOutput, outputHash: reviewerOutputHash,
      createdAt: "2026-12-10T10:01:00.000Z",
    },
  ];
  const runs = [
    { runId: targetRunId, taskId: targetTaskId, missionId, agentId: "data-scout", status: "completed", finishedAt: targetCompletedAt, createdAt: targetCompletedAt },
    { runId: reviewerRunId, taskId: reviewerTaskId, missionId, agentId: "risk-auditor", status: "completed", finishedAt: reviewCompletedAt, createdAt: reviewCompletedAt },
  ];
  const artifacts = [
    { artifactId: targetArtifactId, taskId: targetTaskId, missionId, content: targetOutput, contentHash: targetOutputHash, outputHash: targetOutputHash, createdAt: targetCompletedAt },
    { artifactId: reviewerArtifactId, taskId: reviewerTaskId, missionId, content: reviewerOutput, contentHash: reviewerOutputHash, outputHash: reviewerOutputHash, createdAt: reviewCompletedAt },
  ];
  const verifications = [{
    verificationId, missionId, taskId: targetTaskId, targetRunId, targetArtifactId,
    targetArtifactHash: targetOutputHash, reviewerAgentId: "risk-auditor", reviewerTaskId,
    reviewerRunId, reviewerToolId: "evidence-validator", reviewerInvocationId,
    reviewerInputHash, reviewerOutputHash, passed: true, critical: false, checks,
    createdAt: reviewCompletedAt,
  }];
  const toolInvocations = [{
    invocationId: reviewerInvocationId, missionId, taskId: reviewerTaskId, runId: reviewerRunId,
    agentId: "risk-auditor", toolId: "evidence-validator", status: "succeeded",
    inputHash: reviewerInputHash, outputHash: reviewerOutputHash, createdAt: reviewCompletedAt,
  }];
  const evidence = [{
    factId: "fact-1", missionId, taskId: targetTaskId, agentId: "data-scout",
    freshness: { status: "fresh", expiresAt: "2026-12-11T10:00:00.000Z" },
    createdAt: "2026-12-10T09:55:00.000Z",
  }];
  const missions = [{ missionId, scope: "finance_only", status: "completed", createdAt: "2026-12-10T09:45:00.000Z" }];
  return {
    missionId, targetTaskId, reviewerTaskId, reviewerInvocationId,
    agents, tasks, runs, artifacts, verifications, toolInvocations, evidence, missions,
  };
}

test("Browser outcome report accepts only exact invocation-bound Risk verification lineage", async () => {
  const fixture = await acceptedBrowserMission();
  const report = await createBrowserOperationalOutcomeReport({ ...fixture, riskVetoes: [] });
  const scout = report.agentMetrics.find((agent) => agent.agentId === "data-scout");
  const risk = report.agentMetrics.find((agent) => agent.agentId === "risk-auditor");
  assert.equal(report.runtime, "browser-agent-os");
  assert.equal(scout.completedDeliverableCount, 1);
  assert.equal(scout.invocationBoundRiskVerifiedDeliverableCount, 1);
  assert.equal(scout.unverifiedCompletedDeliverableCount, 0);
  assert.equal(scout.invocationBoundRiskVerificationRatio, 1);
  assert.equal(risk.riskReviewTaskCount, 1);
  assert.equal(risk.completedRiskReviewTaskCount, 1);
  assert.equal(risk.successfulRiskVerifierToolInvocationCount, 1);
  assert.equal(risk.recordedPassedRiskReceiptCount, 1);
});

test("A task-level passed disposition without its exact verifier invocation is not verified delivery", async () => {
  const fixture = await acceptedBrowserMission();
  fixture.toolInvocations = [];
  const report = await createBrowserOperationalOutcomeReport({ ...fixture, riskVetoes: [] });
  const scout = report.agentMetrics.find((agent) => agent.agentId === "data-scout");
  assert.equal(scout.completedDeliverableCount, 1);
  assert.equal(scout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(scout.unverifiedCompletedDeliverableCount, 1);
});

test("stale or missing source evidence prevents verified-deliverable credit", async () => {
  const fixture = await acceptedBrowserMission();
  fixture.evidence[0].freshness.status = "stale";
  const report = await createBrowserOperationalOutcomeReport({ ...fixture, riskVetoes: [] });
  const scout = report.agentMetrics.find((agent) => agent.agentId === "data-scout");
  assert.equal(scout.staleEvidenceDeliverableCount, 1);
  assert.equal(scout.invocationBoundRiskVerifiedDeliverableCount, 0);
});

test("the Browser report has its own read-only route and never imports Node or Entity Core records", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const helper = await read("src/browser-agent-os/outcome-report.mjs");
  assert.match(core, /createBrowserOperationalOutcomeReport/);
  assert.match(core, /route === "\/performance-report"/);
  assert.match(core, /method === "GET".*route === "\/performance-report"/);
  assert.match(helper, /runtime: "browser-agent-os"/);
  assert.match(helper, /Browser Agent OS records are not pooled with Node Agent OS or Entity Core/);
  assert.doesNotMatch(helper, /from ["']\.\.\/\.\.\/agent-os\//);
  assert.doesNotMatch(helper, /from ["'].*entity-core/);
});

test("Browser workforce output warns when selected samples hit their configured caps", async () => {
  const fixture = await acceptedBrowserMission();
  const secondMission = { ...fixture.missions[0], missionId: "browser-mission-2", createdAt: "2026-12-10T11:00:00.000Z" };
  const report = await createBrowserOperationalOutcomeReport({
    ...fixture,
    missions: [...fixture.missions, secondMission],
    missionLimit: 1,
    riskVetoes: [],
  });
  assert.equal(report.sampledMissionCount, 1);
  assert.equal(report.sampling.missionSampleMayBeTruncated, true);
  assert.equal(report.sampling.sampleMayBeTruncated, true);
});
