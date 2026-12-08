import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  listRiskPassedDataScoutCandidates,
  resolveRiskPassedDataScoutCandidate,
} from "./quant-source-binding.mjs";

const hashJson = value => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
const hashText = value => "sha256:" + createHash("sha256").update(value, "utf8").digest("hex");

function fixture() {
  const missionId = "mission-quant-risk-invocation";
  const targetTaskId = "task-data-scout";
  const targetRunId = "run-data-scout";
  const targetArtifactId = "artifact-data-scout";
  const reviewerTaskId = "task-risk-auditor";
  const reviewerRunId = "run-risk-auditor";
  const reviewerArtifactId = "artifact-risk-auditor";
  const reviewerInvocationId = "invocation-risk-auditor";
  const verificationId = "verification-data-scout";
  const candidateId = "claim_aaaaaaaaaaaaaaaaaaaa";
  const sourceFactId = "fact-official-source";

  const sourcePayload = {
    title: "Issuer financial results",
    contentType: "text/html; charset=utf-8",
    sourceUrl: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx",
    retrievedAtUtc: "2026-12-09T10:00:00.000Z",
    excerpt: "The Reserve Bank of India reported a policy statement for the relevant reporting period. ".repeat(2),
    extraction: "bounded_plain_text",
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const sourceContent = JSON.stringify(sourcePayload);
  const fact = {
    factId: sourceFactId,
    missionId,
    recordedByAgentId: "data-scout",
    domain: "financial_research",
    sourceLocation: sourcePayload.sourceUrl,
    retrievedAtUtc: sourcePayload.retrievedAtUtc,
    freshness: { status: "fresh", expiresAt: "2026-12-10T10:00:00.000Z" },
    content: sourceContent,
    contentSha256: hashText(sourceContent),
  };

  const sourceArtifactContent = {
    taskId: targetTaskId,
    runId: targetRunId,
    evidenceFactIds: [sourceFactId],
    calculationIds: [],
  };
  const sourceArtifactHash = hashJson(sourceArtifactContent);
  const sourceTask = {
    taskId: targetTaskId,
    missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "passed",
    completedAt: "2026-12-09T10:00:00.000Z",
    outputHash: sourceArtifactHash,
  };
  const sourceArtifact = {
    artifactId: targetArtifactId,
    missionId,
    taskId: targetTaskId,
    contentHash: sourceArtifactHash,
    content: sourceArtifactContent,
  };

  const riskResult = {
    verificationId,
    targetTaskId,
    verificationPassed: true,
    checks: {
      dataScoutSourceEvidenceIntegrity: true,
      dataScoutClaimCandidateReviewBound: true,
    },
    sourceEvidenceAssessment: {
      passed: true,
      sourceChecks: [{
        factId: sourceFactId,
        status: "official_page_capture",
        passed: true,
      }],
    },
    dataScoutFinancialClaimReview: {
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      crossSourceConflicts: "not_assessed",
      sourceFactIds: [sourceFactId],
      candidates: [{
        candidateId,
        status: "candidate_unverified",
        sourceIndex: 0,
        contextNormalization: {
          metric: {
            status: "single_metric_phrase_candidate",
            key: "revenue",
            phrase: "revenue",
          },
          entity: {
            status: "explicit_entity_candidate_unverified",
            key: "corporate:acme_ltd",
          },
          reportingPeriod: {
            status: "explicit_period_candidate_unverified",
            key: "FY_RANGE:2025-2026",
          },
          numericValue: {
            status: "comparable_candidate_value_unverified",
            unitKey: "currency:INR",
            normalizedValue: 1_200_000_000,
          },
        },
      }],
    },
  };
  const reviewerOutput = { result: riskResult };
  const reviewerOutputHash = hashJson(reviewerOutput);
  const reviewerArtifactContent = {
    runId: reviewerRunId,
    toolResults: [{
      toolId: "risk.artifact.verify",
      toolInvocationId: reviewerInvocationId,
      result: riskResult,
    }],
  };
  const reviewerArtifactHash = hashJson(reviewerArtifactContent);
  const reviewerTask = {
    taskId: reviewerTaskId,
    missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    verificationStatus: "pending",
    outputHash: reviewerArtifactHash,
  };
  const reviewerArtifact = {
    artifactId: reviewerArtifactId,
    missionId,
    taskId: reviewerTaskId,
    contentHash: reviewerArtifactHash,
    content: reviewerArtifactContent,
  };
  const receipt = {
    verificationId,
    missionId,
    targetTaskId,
    targetRunId,
    targetArtifactId,
    targetArtifactHash: sourceArtifactHash,
    reviewerTaskId,
    reviewerRunId,
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId,
    reviewerOutputHash,
    checks: riskResult.checks,
    passed: true,
  };
  const invocation = {
    invocationId: reviewerInvocationId,
    missionId,
    taskId: reviewerTaskId,
    runId: reviewerRunId,
    agentId: "risk-auditor",
    toolId: "risk.artifact.verify",
    status: "succeeded",
    inputHash: hashJson({ targetTaskId, targetRunId, targetArtifactId }),
    outputHash: reviewerOutputHash,
  };
  const stores = {
    mission: {
      missionId,
      tasks: [sourceTask, reviewerTask],
    },
    artifacts: [sourceArtifact, reviewerArtifact],
    receipts: [receipt],
    facts: [fact],
    invocations: [invocation],
  };
  const core = {
    getMission(id) {
      return id === missionId ? stores.mission : null;
    },
    listArtifacts(id) {
      return id === missionId ? stores.artifacts : [];
    },
    listTaskVerificationReceipts(input = {}) {
      return stores.receipts.filter(item =>
        (!input.missionId || item.missionId === input.missionId)
        && (!input.taskId || item.targetTaskId === input.taskId)
        && (!input.reviewerTaskId || item.reviewerTaskId === input.reviewerTaskId));
    },
    listEvidence(id) {
      return id === missionId ? stores.facts : [];
    },
    listToolInvocations(input = {}) {
      return stores.invocations.filter(item =>
        (!input.taskId || item.taskId === input.taskId)
        && (!input.runId || item.runId === input.runId)
        && (!input.agentId || item.agentId === input.agentId));
    },
  };
  return {
    core,
    stores,
    missionId,
    targetTaskId,
    selection: { candidateId, sourceFactId },
    reviewerInvocationId,
    reviewerOutputHash,
  };
}

test("Node Quant accepts a candidate only when its exact Risk verifier invocation exists in the persisted invocation ledger", () => {
  const f = fixture();
  const resolved = resolveRiskPassedDataScoutCandidate(
    f.core, f.missionId, f.targetTaskId, f.selection,
  );
  assert.equal(resolved.candidateId, f.selection.candidateId);
  assert.equal(resolved.sourceFactId, f.selection.sourceFactId);
  assert.equal(resolved.baseValue, 1_200_000_000);
  assert.equal(resolved.unitKey, "currency:INR");
  assert.equal(resolved.candidateStatus, "candidate_unverified");
  assert.equal(resolved.claimTruthStatus, "not_assessed");

  const listed = listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].candidateId, f.selection.candidateId);
  assert.equal(listed[0].status, "candidate_unverified");
  assert.equal(Object.hasOwn(listed[0], "excerpt"), false);
});

test("Node Quant recomputes the exact Data Scout and Risk artifact content hashes", () => {
  const sourceTamper = fixture();
  sourceTamper.stores.artifacts[0].content.evidenceFactIds = [];
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      sourceTamper.core, sourceTamper.missionId, sourceTamper.targetTaskId, sourceTamper.selection,
    ),
    error => error.code === "quant_source_artifact_mismatch",
  );

  const reviewerTamper = fixture();
  reviewerTamper.stores.artifacts[1].content.toolResults[0].result.targetTaskId = "forged-target-task";
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      reviewerTamper.core, reviewerTamper.missionId, reviewerTamper.targetTaskId, reviewerTamper.selection,
    ),
    error => error.code === "quant_source_risk_artifact_mismatch",
  );
});

test("Node Quant suppresses an older Risk-passed candidate while a newer Data Scout task awaits Risk review", () => {
  const f = fixture();
  f.stores.mission.tasks.push({
    taskId: "task-data-scout-newer",
    missionId: f.missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "pending",
    completedAt: "2026-12-09T10:30:00.000Z",
  });
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_task_not_latest_completed_data_scout_task",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant fails closed when Data Scout completion order is ambiguous", () => {
  const tied = fixture();
  tied.stores.mission.tasks.push({
    taskId: "task-data-scout-tied",
    missionId: tied.missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "pending",
    completedAt: "2026-12-09T10:00:00.000Z",
  });
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(tied.core, tied.missionId, tied.targetTaskId, tied.selection),
    error => error.code === "quant_source_task_not_latest_completed_data_scout_task",
  );

  const missingTimestamp = fixture();
  missingTimestamp.stores.mission.tasks.push({
    taskId: "task-data-scout-unknown-order",
    missionId: missingTimestamp.missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "pending",
  });
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(
      missingTimestamp.core, missingTimestamp.missionId, missingTimestamp.targetTaskId, missingTimestamp.selection,
    ),
    error => error.code === "quant_source_task_not_latest_completed_data_scout_task",
  );
});

test("Node Quant rejects stale or expired Data Scout source evidence at projection and execution", () => {
  const f = fixture();
  f.stores.facts[0].freshness.status = "stale";
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_fact_stale",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant rejects source evidence whose stored content hash no longer matches", () => {
  const f = fixture();
  f.stores.facts[0].contentSha256 = "sha256:" + "b".repeat(64);
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_fact_hash_mismatch",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant rejects source URL metadata that no longer matches the captured publisher payload", () => {
  const f = fixture();
  f.stores.facts[0].sourceLocation = "https://unrelated.example/issuer-release";
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_fact_payload_mismatch",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant rejects retrieval timestamps that no longer match the source capture payload", () => {
  const f = fixture();
  const payload = JSON.parse(f.stores.facts[0].content);
  payload.retrievedAtUtc = "2026-12-09T10:05:00.000Z";
  f.stores.facts[0].content = JSON.stringify(payload);
  f.stores.facts[0].contentSha256 = hashText(f.stores.facts[0].content);
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_fact_payload_mismatch",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant rejects malformed official-page source payloads even when their content hash is recomputed", () => {
  const f = fixture();
  f.stores.facts[0].content = "{not valid JSON";
  f.stores.facts[0].contentSha256 = hashText(f.stores.facts[0].content);
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_fact_payload_invalid",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant rejects a receipt when the exact verifier invocation is absent", () => {
  const f = fixture();
  f.stores.invocations.length = 0;
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_risk_invocation_mismatch",
  );
  assert.deepEqual(listRiskPassedDataScoutCandidates(f.core, f.missionId, f.targetTaskId), []);
});

test("Node Quant revalidates every persisted Risk invocation identity and digest field", () => {
  const mutations = [
    ["missionId", "another-mission"],
    ["taskId", "another-review-task"],
    ["runId", "another-review-run"],
    ["agentId", "quant-strategist"],
    ["toolId", "finance.source.fetch"],
    ["status", "failed"],
    ["inputHash", "sha256:bad"],
    ["outputHash", "sha256:" + "b".repeat(64)],
  ];
  for (const [field, value] of mutations) {
    const f = fixture();
    f.stores.invocations[0][field] = value;
    assert.throws(
      () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
      error => error.code === "quant_source_risk_invocation_mismatch",
      "reject changed persisted invocation field: " + field,
    );
  }
});

test("Node Quant rejects duplicate exact verifier invocation records instead of selecting one", () => {
  const f = fixture();
  f.stores.invocations.push(structuredClone(f.stores.invocations[0]));
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(f.core, f.missionId, f.targetTaskId, f.selection),
    error => error.code === "quant_source_risk_invocation_mismatch",
  );
});


test("Node Quant re-resolves the exact Data Scout and Risk invocation lineage after SQLite is closed and reopened", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "darkfinmo-quant-restart-"));
  const dbPath = join(directory, "agent-os.sqlite");
  let clock = new Date("2026-12-09T10:01:00.000Z");
  let core = createAgentOS({ dbPath, now: () => new Date(clock) });
  t.after(() => {
    try { core.close(); } catch {}
    rmSync(directory, { recursive: true, force: true });
  });

  const mission = core.createMission({
    objective: "SQLite restart acceptance: recover one Risk-reviewed finance source candidate.",
  });
  const sourceTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Capture one synthetic official-page source with its provenance.",
    input: { retrievalMode: "official_page_capture" },
  });
  const sourceClaim = core.claimNextTask("data-scout", sourceTask.taskId);
  assert.equal(sourceClaim.taskId, sourceTask.taskId);

  const retrievedAtUtc = "2026-12-09T10:00:00.000Z";
  const sourcePayload = {
    title: "Synthetic issuer financial results",
    contentType: "text/html; charset=utf-8",
    sourceUrl: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=sqlite-restart-fixture",
    retrievedAtUtc,
    excerpt: "Synthetic test capture only. Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26. This is not a real publisher statement.",
    extraction: "bounded_plain_text",
    evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
  };
  const fact = core.recordEvidence({
    agentId: "data-scout",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Synthetic test candidate: Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.",
    sourceLocation: sourcePayload.sourceUrl,
    retrievedAtUtc,
    ttlSeconds: 3600,
    content: JSON.stringify(sourcePayload),
  });
  const sourceOutput = {
    taskId: sourceTask.taskId,
    runId: sourceClaim.runId,
    evidenceFactIds: [fact.factId],
    calculationIds: [],
  };
  core.completeTask({
    agentId: "data-scout",
    taskId: sourceTask.taskId,
    output: sourceOutput,
  });
  const sourceArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === sourceTask.taskId);
  assert.ok(sourceArtifact);

  const reviewerTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently inspect the source artifact, evidence and candidate lineage.",
    input: { targetTaskId: sourceTask.taskId },
  });
  const reviewerClaim = core.claimNextTask("risk-auditor", reviewerTask.taskId);
  assert.equal(reviewerClaim.taskId, reviewerTask.taskId);

  const candidateId = "claim_aaaaaaaaaaaaaaaaaaaa";
  const checks = {
    dataScoutSourceEvidenceIntegrity: true,
    dataScoutClaimCandidateReviewBound: true,
  };
  const riskResult = {
    targetTaskId: sourceTask.taskId,
    verificationPassed: true,
    checks,
    sourceEvidenceAssessment: {
      passed: true,
      sourceChecks: [{ factId: fact.factId, status: "official_page_capture", passed: true }],
    },
    dataScoutFinancialClaimReview: {
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      crossSourceConflicts: "not_assessed",
      sourceFactIds: [fact.factId],
      candidates: [{
        candidateId,
        status: "candidate_unverified",
        sourceIndex: 0,
        contextNormalization: {
          metric: {
            status: "single_metric_phrase_candidate",
            key: "revenue",
            phrase: "revenue",
          },
          entity: {
            status: "explicit_entity_candidate_unverified",
            key: "corporate:acme_holdings_ltd",
          },
          reportingPeriod: {
            status: "explicit_period_candidate_unverified",
            key: "FY_RANGE:2025-2026",
          },
          numericValue: {
            status: "comparable_candidate_value_unverified",
            unitKey: "currency:INR",
            normalizedValue: 1_200_000_000,
          },
        },
      }],
    },
  };
  const reviewerOutput = { result: riskResult };
  const reviewerInvocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    missionId: mission.missionId,
    runId: reviewerClaim.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId: sourceTask.taskId },
  });
  const completedInvocation = core.completeToolInvocation({
    invocationId: reviewerInvocation.invocationId,
    agentId: "risk-auditor",
    output: reviewerOutput,
  });
  core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: sourceTask.taskId,
    passed: true,
    critical: false,
    reason: "SQLite restart acceptance fixture: source integrity and candidate lineage checks passed.",
    receipt: {
      reviewerTaskId: reviewerTask.taskId,
      reviewerRunId: reviewerClaim.runId,
      reviewerInvocationId: reviewerInvocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput,
      targetRunId: sourceClaim.runId,
      targetArtifactId: sourceArtifact.artifactId,
      targetArtifactHash: sourceArtifact.contentHash,
      checks,
    },
  });
  core.completeTask({
    agentId: "risk-auditor",
    taskId: reviewerTask.taskId,
    output: {
      runId: reviewerClaim.runId,
      toolResults: [{
        toolId: "risk.artifact.verify",
        toolInvocationId: reviewerInvocation.invocationId,
        result: riskResult,
      }],
    },
  });

  const selection = { candidateId, sourceFactId: fact.factId };
  const beforeRestart = resolveRiskPassedDataScoutCandidate(
    core, mission.missionId, sourceTask.taskId, selection,
  );
  assert.equal(beforeRestart.candidateStatus, "candidate_unverified");
  assert.equal(beforeRestart.claimTruthStatus, "not_assessed");
  assert.equal(beforeRestart.baseValue, 1_200_000_000);

  core.close();
  clock = new Date("2026-12-09T10:02:00.000Z");
  core = createAgentOS({ dbPath, now: () => new Date(clock) });

  const recoveredMission = core.getMission(mission.missionId);
  assert.equal(recoveredMission.tasks.find(item => item.taskId === sourceTask.taskId)?.verificationStatus, "passed");
  assert.equal(core.listTaskVerificationReceipts({ missionId: mission.missionId, taskId: sourceTask.taskId }).length, 1);
  assert.equal(core.listToolInvocations({
    taskId: reviewerTask.taskId,
    runId: reviewerClaim.runId,
    agentId: "risk-auditor",
  }).filter(item => item.invocationId === reviewerInvocation.invocationId).length, 1);

  const afterRestart = resolveRiskPassedDataScoutCandidate(
    core, mission.missionId, sourceTask.taskId, selection,
  );
  assert.deepEqual(afterRestart, beforeRestart,
    "SQLite reopen must recover the same candidate only by re-resolving its persisted source, Risk receipt and invocation.");

  core.close();
  clock = new Date("2026-12-09T12:00:00.000Z");
  core = createAgentOS({ dbPath, now: () => new Date(clock) });
  assert.throws(
    () => resolveRiskPassedDataScoutCandidate(core, mission.missionId, sourceTask.taskId, selection),
    error => error.code === "quant_source_fact_stale",
    "A restart must not restore an expired evidence candidate as usable.",
  );
});
