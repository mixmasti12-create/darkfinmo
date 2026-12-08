import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAgentOS } from "./core.mjs";
import { createTrustedToolExecutors } from "./tool-adapters.mjs";
import {
  listRiskPassedDataScoutCandidates,
  resolveRiskPassedDataScoutCandidate,
} from "./quant-source-binding.mjs";

const FIXED_RETRIEVED_AT = "2026-12-09T10:00:00.000Z";
const SOURCE_URL = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
const SOURCE_EXCERPT =
  "Acme Holdings Ltd reported revenue of INR 120 crore in FY2025-26 in its audited annual financial statements filed with the official exchange.";

function createDatabaseHarness(t, initialNow = FIXED_RETRIEVED_AT) {
  const directory = mkdtempSync(join(tmpdir(), "darkfinmo-quant-recovery-"));
  const dbPath = join(directory, "agent-os.sqlite");
  let nowValue = new Date(initialNow);
  let core = createAgentOS({ dbPath, now: () => new Date(nowValue) });
  t.after(() => {
    try { core?.close(); } catch {}
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    dbPath,
    get core() { return core; },
    set core(value) { core = value; },
    setNow(value) { nowValue = new Date(value); },
    close() {
      core?.close();
      core = null;
    },
    reopen() {
      core = createAgentOS({ dbPath, now: () => new Date(nowValue) });
      return core;
    },
  };
}

async function seedInvocationBoundRiskReviewedSource(core) {
  const mission = core.createMission({
    objective: "Recover a source-bound finance research and independent Risk review across a Node Agent OS restart.",
  });
  const sourceTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Capture one bounded official financial statement and preserve its source lineage.",
    input: { requestedSource: SOURCE_URL },
  });
  const sourceRun = core.claimNextTask("data-scout", sourceTask.taskId);
  assert.equal(sourceRun?.taskId, sourceTask.taskId);

  const sourcePayload = {
    title: "Official annual financial statement capture",
    contentType: "text/html; charset=utf-8",
    sourceUrl: SOURCE_URL,
    retrievedAtUtc: FIXED_RETRIEVED_AT,
    excerpt: SOURCE_EXCERPT,
    extraction: "bounded_plain_text",
    publicationDate: null,
    publicationDateStatus: "not_extracted",
    publicationDateSource: null,
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const sourceFact = core.recordEvidence({
    agentId: "data-scout",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Official page captured; issuer claims remain unverified.",
    sourceLocation: SOURCE_URL,
    retrievedAtUtc: FIXED_RETRIEVED_AT,
    ttlSeconds: 3600,
    content: JSON.stringify(sourcePayload),
  });
  core.completeTask({
    agentId: "data-scout",
    taskId: sourceTask.taskId,
    output: {
      taskId: sourceTask.taskId,
      summary: "Captured one bounded official-source page.",
      runId: sourceRun.runId,
      evidenceFactIds: [sourceFact.factId],
      calculationIds: [],
    },
  });

  const sourceArtifact = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === sourceTask.taskId);
  assert.ok(sourceArtifact, "Data Scout source artifact must be persisted");

  const reviewerTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the exact Data Scout source capture and candidate lineage.",
    input: { targetTaskId: sourceTask.taskId },
  });
  const reviewerRun = core.claimNextTask("risk-auditor", reviewerTask.taskId);
  assert.equal(reviewerRun?.taskId, reviewerTask.taskId);

  const verifierInvocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    missionId: mission.missionId,
    runId: reviewerRun.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId: sourceTask.taskId },
  });
  const executors = createTrustedToolExecutors({ core });
  const verifierOutput = await executors["risk.artifact.verify"](
    { targetTaskId: sourceTask.taskId },
    {
      agentId: "risk-auditor",
      taskId: reviewerTask.taskId,
      missionId: mission.missionId,
      runId: reviewerRun.runId,
    },
  );
  assert.equal(verifierOutput.result.verificationPassed, true,
    "the deterministic source-integrity and candidate-lineage review should pass before persistence");
  assert.equal(verifierOutput.result.dataScoutFinancialClaimReview.candidateCount, 1);
  assert.equal(verifierOutput.result.dataScoutFinancialClaimReview.claimTruthStatus, "not_assessed");
  assert.equal(verifierOutput.result.dataScoutFinancialClaimReview.sourceIndependenceStatus, "not_assessed");

  const completedInvocation = core.completeToolInvocation({
    invocationId: verifierInvocation.invocationId,
    agentId: "risk-auditor",
    output: verifierOutput,
  });
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: sourceTask.taskId,
    passed: verifierOutput.result.verificationPassed,
    critical: !verifierOutput.result.verificationPassed,
    reason: verifierOutput.result.verificationReason,
    receipt: {
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: reviewerRun.runId,
      reviewerInvocationId: verifierInvocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput: verifierOutput,
      targetRunId: sourceRun.runId,
      targetArtifactId: sourceArtifact.artifactId,
      targetArtifactHash: sourceArtifact.contentHash,
      checks: verifierOutput.result.checks,
    },
  });
  assert.equal(verification.task.verificationStatus, "passed");
  assert.equal(verification.verificationReceipt?.passed, true);

  core.completeTask({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    output: {
      summary: "Risk Auditor completed the source-integrity review.",
      runId: reviewerRun.runId,
      toolResults: [{
        toolId: "risk.artifact.verify",
        toolInvocationId: verifierInvocation.invocationId,
        result: verifierOutput.result,
      }],
      evidenceFactIds: [],
      calculationIds: [],
    },
  });

  const reviewerArtifact = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === reviewerTask.taskId);
  assert.ok(reviewerArtifact, "Risk final artifact must be persisted");
  const claimReview = reviewerArtifact.content.toolResults[0].result.dataScoutFinancialClaimReview;
  const candidate = claimReview.candidates[0];
  assert.ok(candidate, "the exact Risk-reviewed artifact must contain its candidate");
  return {
    missionId: mission.missionId,
    sourceTaskId: sourceTask.taskId,
    reviewerTaskId: reviewerTask.taskId,
    sourceFactId: sourceFact.factId,
    reviewerInvocationId: verifierInvocation.invocationId,
    selection: {
      candidateId: candidate.candidateId,
      sourceFactId: sourceFact.factId,
    },
  };
}

test("Node Quant source candidate and invocation-bound Risk chain survive a real SQLite close/reopen", async (t) => {
  const harness = createDatabaseHarness(t);
  const seeded = await seedInvocationBoundRiskReviewedSource(harness.core);

  const beforeRestart = resolveRiskPassedDataScoutCandidate(
    harness.core, seeded.missionId, seeded.sourceTaskId, seeded.selection,
  );
  assert.equal(beforeRestart.candidateId, seeded.selection.candidateId);
  assert.equal(beforeRestart.sourceFactId, seeded.sourceFactId);
  assert.equal(beforeRestart.candidateStatus, "candidate_unverified");
  assert.equal(beforeRestart.claimTruthStatus, "not_assessed");

  harness.close();
  const recoveredCore = harness.reopen();
  const mission = recoveredCore.getMission(seeded.missionId);
  assert.equal(mission.tasks.find(item => item.taskId === seeded.sourceTaskId).verificationStatus, "passed");
  assert.equal(mission.tasks.find(item => item.taskId === seeded.reviewerTaskId).status, "completed");
  assert.equal(recoveredCore.listTaskVerificationReceipts({
    missionId: seeded.missionId,
    taskId: seeded.sourceTaskId,
    reviewerTaskId: seeded.reviewerTaskId,
  }).length, 1);
  assert.equal(recoveredCore.listToolInvocations({
    taskId: seeded.reviewerTaskId,
    agentId: "risk-auditor",
    limit: 20,
  }).filter(item => item.invocationId === seeded.reviewerInvocationId).length, 1);

  const candidates = listRiskPassedDataScoutCandidates(
    recoveredCore, seeded.missionId, seeded.sourceTaskId,
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].candidateId, seeded.selection.candidateId);
  const afterRestart = resolveRiskPassedDataScoutCandidate(
    recoveredCore, seeded.missionId, seeded.sourceTaskId, seeded.selection,
  );
  assert.deepEqual(afterRestart, beforeRestart);
});

test("Node Quant source candidate becomes unavailable after SQLite reopen when persisted evidence has expired", async (t) => {
  const harness = createDatabaseHarness(t, FIXED_RETRIEVED_AT);
  const seeded = await seedInvocationBoundRiskReviewedSource(harness.core);
  harness.close();

  harness.setNow("2026-12-09T12:00:00.000Z");
  const recoveredCore = harness.reopen();
  assert.deepEqual(
    listRiskPassedDataScoutCandidates(recoveredCore, seeded.missionId, seeded.sourceTaskId),
    [],
  );
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      recoveredCore, seeded.missionId, seeded.sourceTaskId, seeded.selection,
    ),
    error => error.code === "quant_source_fact_stale",
  );
});

test("Node Quant rejects a persisted evidence hash tampered while Agent OS SQLite was closed", async (t) => {
  const harness = createDatabaseHarness(t);
  const seeded = await seedInvocationBoundRiskReviewedSource(harness.core);
  harness.close();

  const tamperDb = new DatabaseSync(harness.dbPath);
  try {
    tamperDb.prepare("UPDATE evidence_facts SET content_sha256=? WHERE fact_id=?")
      .run("sha256:" + "b".repeat(64), seeded.sourceFactId);
  } finally {
    tamperDb.close();
  }

  const recoveredCore = harness.reopen();
  assert.deepEqual(
    listRiskPassedDataScoutCandidates(recoveredCore, seeded.missionId, seeded.sourceTaskId),
    [],
  );
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      recoveredCore, seeded.missionId, seeded.sourceTaskId, seeded.selection,
    ),
    error => error.code === "quant_source_fact_hash_mismatch",
  );
});
