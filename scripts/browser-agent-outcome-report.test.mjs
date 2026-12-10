import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { createBrowserAgentOutcomeReport } from "../src/browser-agent-os/outcome-report.mjs";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const MISSION_ID = "browser-outcome-mission-private";
const TARGET_TASK_ID = "browser-data-scout-task-private";
const TARGET_RUN_ID = "browser-data-scout-run-private";
const TARGET_ARTIFACT_ID = "browser-data-scout-artifact-private";
const REVIEWER_TASK_ID = "browser-risk-task-private";
const REVIEWER_RUN_ID = "browser-risk-run-private";
const REVIEWER_ARTIFACT_ID = "browser-risk-artifact-private";
const VERIFICATION_ID = "browser-verification-private";
const INVOCATION_ID = "browser-risk-invocation-private";
const STARTED_AT = "2026-12-10T10:00:00.000Z";
const TARGET_COMPLETED_AT = "2026-12-10T10:00:05.000Z";
const REVIEW_COMPLETED_AT = "2026-12-10T10:00:10.000Z";

async function hash(value) {
  const encoded = JSON.stringify(value);
  const bytes = new TextEncoder().encode(encoded);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function agents() {
  return [
    { agentId: "commander", displayName: "Commander", role: "orchestrator" },
    { agentId: "data-scout", displayName: "Data Scout", role: "research" },
    { agentId: "quant-strategist", displayName: "Quant Strategist", role: "analysis" },
    { agentId: "risk-auditor", displayName: "Risk Auditor", role: "verification" },
    { agentId: "ux-intelligence", displayName: "UX Intelligence", role: "product" },
    { agentId: "evolution-agent", displayName: "Evolution Agent", role: "advisory" },
  ];
}

async function fixture({ passed = true, critical = false } = {}) {
  const checks = {
    taskCompleted: true,
    targetRunBound: true,
    targetArtifactRunBound: true,
    artifactExists: true,
    artifactHashMatchesTask: true,
    evidenceLinksExist: true,
    evidenceFresh: passed,
    calculationLinksExist: true,
    calculationHashesMatch: true,
    independentRecalculationsPass: true,
    sourceCandidateLineagePass: true,
    outputRequirementsPass: true,
  };
  const actualPassed = Object.values(checks).every(Boolean);
  assert.equal(actualPassed, passed);
  const targetContent = {
    summary: "PRIVATE source research result must not appear in the metrics.",
    evidenceFactIds: ["private-evidence-id"],
    calculationIds: [],
  };
  const targetOutputHash = await hash(targetContent);
  const targetTask = {
    taskId: TARGET_TASK_ID,
    missionId: MISSION_ID,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: passed ? "passed" : "failed",
    createdAt: STARTED_AT,
    updatedAt: TARGET_COMPLETED_AT,
    completedAt: TARGET_COMPLETED_AT,
    output: targetContent,
    outputHash: targetOutputHash,
    objective: "PRIVATE objective must not be emitted by the report.",
  };
  const targetRun = {
    runId: TARGET_RUN_ID,
    taskId: TARGET_TASK_ID,
    missionId: MISSION_ID,
    agentId: "data-scout",
    status: "completed",
    startedAt: STARTED_AT,
    finishedAt: TARGET_COMPLETED_AT,
  };
  const targetArtifact = {
    artifactId: TARGET_ARTIFACT_ID,
    taskId: TARGET_TASK_ID,
    missionId: MISSION_ID,
    agentId: "data-scout",
    artifactType: "task_result",
    content: targetContent,
    contentHash: targetOutputHash,
    createdAt: TARGET_COMPLETED_AT,
  };
  const invocationArgs = {
    targetTaskId: TARGET_TASK_ID,
    targetRunId: TARGET_RUN_ID,
    targetArtifactId: TARGET_ARTIFACT_ID,
    targetArtifactHash: targetOutputHash,
    reviewerTaskId: REVIEWER_TASK_ID,
    reviewerRunId: REVIEWER_RUN_ID,
    reviewerAgentId: "risk-auditor",
    toolId: "evidence-validator",
  };
  const reviewerInputHash = await hash(invocationArgs);
  const verification = {
    verificationId: VERIFICATION_ID,
    missionId: MISSION_ID,
    taskId: TARGET_TASK_ID,
    targetRunId: TARGET_RUN_ID,
    targetArtifactId: TARGET_ARTIFACT_ID,
    targetArtifactHash: targetOutputHash,
    reviewerAgentId: "risk-auditor",
    reviewerTaskId: REVIEWER_TASK_ID,
    reviewerRunId: REVIEWER_RUN_ID,
    reviewerToolId: "evidence-validator",
    reviewerInvocationId: INVOCATION_ID,
    reviewerInputHash,
    reviewerOutputHash: "",
    passed,
    critical,
    checks,
    calculationReviews: [],
    reason: passed ? "Integrity checks passed." : "Freshness check failed.",
    createdAt: REVIEW_COMPLETED_AT,
  };
  const veto = !passed && critical ? {
    vetoId: "browser-risk-veto-private",
    missionId: MISSION_ID,
    taskId: TARGET_TASK_ID,
    issuedByAgentId: "risk-auditor",
    critical: true,
    status: "open",
    createdAt: REVIEW_COMPLETED_AT,
  } : null;
  const reviewerOutput = {
    summary: verification.reason,
    verificationId: VERIFICATION_ID,
    targetTaskId: TARGET_TASK_ID,
    targetRunId: TARGET_RUN_ID,
    targetArtifactId: TARGET_ARTIFACT_ID,
    targetArtifactHash: targetOutputHash,
    reviewerTaskId: REVIEWER_TASK_ID,
    reviewerRunId: REVIEWER_RUN_ID,
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId: INVOCATION_ID,
    reviewerToolId: "evidence-validator",
    passed,
    critical,
    checks,
    vetoId: veto?.vetoId ?? null,
    evidenceFactIds: ["private-evidence-id"],
    calculationIds: [],
  };
  const reviewerOutputHash = await hash(reviewerOutput);
  verification.reviewerOutputHash = reviewerOutputHash;
  const reviewerTask = {
    taskId: REVIEWER_TASK_ID,
    missionId: MISSION_ID,
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    createdAt: TARGET_COMPLETED_AT,
    updatedAt: REVIEW_COMPLETED_AT,
    completedAt: REVIEW_COMPLETED_AT,
    output: reviewerOutput,
    outputHash: reviewerOutputHash,
    objective: "PRIVATE Risk review objective.",
  };
  const reviewerRun = {
    runId: REVIEWER_RUN_ID,
    taskId: REVIEWER_TASK_ID,
    missionId: MISSION_ID,
    agentId: "risk-auditor",
    status: "completed",
    startedAt: TARGET_COMPLETED_AT,
    finishedAt: REVIEW_COMPLETED_AT,
  };
  const reviewerArtifact = {
    artifactId: REVIEWER_ARTIFACT_ID,
    taskId: REVIEWER_TASK_ID,
    missionId: MISSION_ID,
    agentId: "risk-auditor",
    artifactType: "risk_verification_result",
    content: reviewerOutput,
    contentHash: reviewerOutputHash,
    outputHash: reviewerOutputHash,
    createdAt: REVIEW_COMPLETED_AT,
  };
  const invocation = {
    invocationId: INVOCATION_ID,
    runId: REVIEWER_RUN_ID,
    taskId: REVIEWER_TASK_ID,
    missionId: MISSION_ID,
    agentId: "risk-auditor",
    toolId: "evidence-validator",
    status: "succeeded",
    inputHash: reviewerInputHash,
    outputHash: reviewerOutputHash,
    createdAt: REVIEW_COMPLETED_AT,
  };
  const trace = {
    traceId: "browser-risk-trace-private",
    missionId: MISSION_ID,
    agentId: "risk-auditor",
    eventType: passed ? "risk_verification_passed" : "risk_verification_failed",
    createdAt: REVIEW_COMPLETED_AT,
    details: {
      verificationId: VERIFICATION_ID,
      targetTaskId: TARGET_TASK_ID,
      reviewerTaskId: REVIEWER_TASK_ID,
      reviewerRunId: REVIEWER_RUN_ID,
    },
  };
  return {
    agents: agents(),
    missions: [{ missionId: MISSION_ID, scope: "finance_only", createdAt: STARTED_AT }],
    tasks: [targetTask, reviewerTask],
    runs: [targetRun, reviewerRun],
    artifacts: [targetArtifact, reviewerArtifact],
    verifications: [verification],
    toolInvocations: [invocation],
    traces: [trace],
    riskVetoes: veto ? [veto] : [],
    now: "2026-12-10T10:01:00.000Z",
    references: { targetTask, targetRun, targetArtifact, reviewerTask, reviewerRun, reviewerArtifact, verification, invocation, trace },
  };
}

test("Browser outcome report counts only the exact invocation-bound Risk receipt", async () => {
  const input = await fixture();
  const report = await createBrowserAgentOutcomeReport(input);
  assert.equal(report.runtime, "browser-agent-os");
  assert.equal(report.scope, "finance_only");
  assert.equal(report.sampledMissionCount, 1);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.completedDeliverableCount, 1);
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 1);
  assert.equal(dataScout.unverifiedCompletedDeliverableCount, 0);
  assert.equal(dataScout.invocationBoundRiskVerificationRatio, 1);
  const risk = report.agentMetrics.find(item => item.agentId === "risk-auditor");
  assert.equal(risk.riskReviewTaskCount, 1);
  assert.equal(risk.completedRiskReviewTaskCount, 1);
  assert.equal(risk.riskVerifierToolInvocationCount, 1);
  assert.equal(risk.riskReviewPassedReceiptCount, 1);
  assert.equal(risk.riskReviewFailedReceiptCount, 0);
  assert.equal(risk.riskReviewReceiptPassRatio, 1);
});

test("a failed exact Risk receipt is recorded but never counted as a verified deliverable", async () => {
  const input = await fixture({ passed: false, critical: true });
  const report = await createBrowserAgentOutcomeReport(input);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(dataScout.unverifiedCompletedDeliverableCount, 1);
  const risk = report.agentMetrics.find(item => item.agentId === "risk-auditor");
  assert.equal(risk.riskReviewFailedReceiptCount, 1);
  assert.equal(risk.riskVerifierToolInvocationCount, 1);
});

test("a task-level passed status without a persisted Risk receipt is not a verified deliverable", async () => {
  const input = await fixture();
  input.verifications = [];
  input.artifacts = [input.references.targetArtifact];
  input.runs = [input.references.targetRun];
  input.tasks = [input.references.targetTask];
  input.toolInvocations = [];
  input.traces = [];
  const report = await createBrowserAgentOutcomeReport(input);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.completedDeliverableCount, 1);
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(dataScout.unverifiedCompletedDeliverableCount, 1);
});

test("tampered reviewer invocation hashes fail closed", async () => {
  const input = await fixture();
  input.toolInvocations[0].outputHash = "sha256:" + "0".repeat(64);
  const report = await createBrowserAgentOutcomeReport(input);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(dataScout.invalidReviewReceiptCount, 1);
});

test("missing reviewer terminal trace fails closed", async () => {
  const input = await fixture();
  input.traces = [];
  const report = await createBrowserAgentOutcomeReport(input);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(dataScout.invalidReviewReceiptCount, 1);
});

test("ambiguous same-time review receipts are not resolved by arbitrary ordering", async () => {
  const input = await fixture();
  input.verifications.push({ ...input.verifications[0], verificationId: "duplicate-at-same-time" });
  const report = await createBrowserAgentOutcomeReport(input);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(dataScout.ambiguousReviewReceiptCount, 1);
});

test("report is metadata-only, excludes non-finance missions and declares bounded sampling", async () => {
  const input = await fixture();
  input.missions.push({ missionId: "non-finance-mission", scope: "general", createdAt: "2026-12-11T00:00:00.000Z" });
  const report = await createBrowserAgentOutcomeReport(input);
  const serialized = JSON.stringify(report);
  for (const privateValue of [
    "PRIVATE", MISSION_ID, TARGET_TASK_ID, TARGET_RUN_ID, TARGET_ARTIFACT_ID,
    REVIEWER_TASK_ID, REVIEWER_RUN_ID, REVIEWER_ARTIFACT_ID, INVOCATION_ID, VERIFICATION_ID,
    "private-evidence-id",
  ]) assert.equal(serialized.includes(privateValue), false);
  assert.equal(report.sampledMissionCount, 1);
  assert.equal(report.sampling.allTimeTotals, false);
  assert.equal(report.sampling.sampleMayBeTruncated, false);
  assert.match(report.interpretation, /Node Agent OS and Entity Core maintain separate ledgers/);
});

test("a completed deliverable remains visible as unverified when its target artifact is tampered", async () => {
  const input = await fixture();
  input.references.targetArtifact.content.summary = "tampered result";
  const report = await createBrowserAgentOutcomeReport(input);
  const dataScout = report.agentMetrics.find(item => item.agentId === "data-scout");
  assert.equal(dataScout.completedDeliverableCount, 1);
  assert.equal(dataScout.invocationBoundRiskVerifiedDeliverableCount, 0);
  assert.equal(dataScout.invalidReviewReceiptCount, 1);
});

test("Browser outcome report carries source-read truncation and bounded-read metadata", async () => {
  const sample = await fixture();
  const report = await createBrowserAgentOutcomeReport({
    ...sample,
    sourceReadSampleMayBeTruncated: true,
    sourceReadLimits: { tasksPerMission: 25, runsPerTask: 2 },
  });
  assert.equal(report.sampling.sourceReadSampleMayBeTruncated, true);
  assert.equal(report.sampling.sampleMayBeTruncated, true);
  assert.deepEqual(report.sampling.sourceReadLimits, { tasksPerMission: 25, runsPerTask: 2 });
});

test("Browser outcome route delegates to bounded IndexedDB queries instead of full-store getAll reads", async () => {
  const core = await readFile(new URL("../src/browser-agent-os/core.ts", import.meta.url), "utf8");
  const methodStart = core.indexOf("private async operationalOutcomeReport()");
  const methodEnd = core.indexOf("\n  private async ", methodStart + 1);
  assert.ok(methodStart >= 0);
  const method = core.slice(methodStart, methodEnd < 0 ? undefined : methodEnd);
  assert.match(core, /getLatestFromIndex<Record<string, unknown>>\(\s*"missions", "createdAt"/);
  assert.match(method, /IDBKeyRange\.only\(missionId\)/);
  assert.match(method, /getLatestFromIndex<Record<string, unknown>>\("runs", "startedAt"/);
  assert.match(method, /getLatestFromIndex<Record<string, unknown>>\("toolInvocations", "createdAt"/);
  assert.doesNotMatch(method, /getAll\(IDBKeyRange\.only\(taskId\)/);
  assert.match(method, /sourceReadSampleMayBeTruncated/);
  assert.doesNotMatch(method, /this\.getAll<Record<string, unknown>>/);
  assert.match(core, /route === "\/performance\/outcomes"\)\s*\{\s*return this\.operationalOutcomeReport\(\);/);
});
