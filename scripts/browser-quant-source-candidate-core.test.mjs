import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { BrowserAgentOSCore } from "../src/browser-agent-os/core.ts";

if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;

async function sha256Json(value) {
  const encoded = JSON.stringify(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fixture(overrides = {}) {
  const missionId = "mission-browser-source-candidate";
  const sourceTaskId = "task-browser-source-scout";
  const reviewerTaskId = "task-browser-source-risk";
  const completedAt = "2026-12-08T10:15:00.000Z";
  const reviewerCompletedAt = "2026-12-08T10:16:00.000Z";
  const sourceFact = {
    factId: "fact-browser-source-1",
    missionId,
    taskId: sourceTaskId,
    agentId: "data-scout",
    sourceName: "Issuer filing capture",
    publicationDate: "2026-12-07",
    eventDate: "2026-12-07",
    claim: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.",
    sourceLocation: "https://issuer.example/investors/annual-report",
    retrievedAtUtc: "2026-12-08T10:00:00.000Z",
    freshness: { status: "fresh", expiresAt: "2026-12-08T11:00:00.000Z", ageSeconds: 900 },
    content: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.",
    idempotencyKey: "task-browser-source-scout:source:0",
  };
  sourceFact.contentSha256 = await sha256Json({
    sourceName: sourceFact.sourceName,
    publicationDate: sourceFact.publicationDate,
    eventDate: sourceFact.eventDate,
    claim: sourceFact.claim,
    sourceLocation: sourceFact.sourceLocation,
    retrievedAtUtc: sourceFact.retrievedAtUtc,
    content: sourceFact.content,
  });

  const sourceOutput = {
    schemaVersion: 1,
    missionId,
    taskId: sourceTaskId,
    agentId: "data-scout",
    status: "COMPLETED",
    summary: "Captured issuer source evidence.",
    findings: ["One source capture was recorded."],
    limitations: ["The financial claim remains unverified."],
    toolOutput: {
      retrievalMode: overrides.sourceRetrievalMode ?? "user_supplied_local_import",
      sourceCount: 1,
      networkRequests: 0,
    },
    evidenceFactIds: [sourceFact.factId],
    calculationIds: [],
  };
  const sourceOutputHash = await sha256Json(sourceOutput);
  const sourceTask = {
    taskId: sourceTaskId,
    missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "passed",
    output: sourceOutput,
    outputHash: sourceOutputHash,
    completedAt,
  };
  const sourceArtifact = {
    artifactId: "artifact-browser-source-scout",
    missionId,
    taskId: sourceTaskId,
    artifactType: "agent_runtime_result",
    content: sourceOutput,
    contentHash: sourceOutputHash,
    outputHash: sourceOutputHash,
    createdAt: completedAt,
  };
  const sourceRun = {
    runId: "run-browser-source-scout",
    missionId,
    taskId: sourceTaskId,
    agentId: "data-scout",
    status: "completed",
    finishedAt: completedAt,
  };

  const reviewerOutput = {
    verificationId: "verification-browser-source-risk",
    targetTaskId: sourceTaskId,
    targetRunId: sourceRun.runId,
    targetArtifactId: sourceArtifact.artifactId,
    targetArtifactHash: sourceArtifact.contentHash,
    reviewerTaskId,
    reviewerRunId: "run-browser-source-risk",
    reviewerAgentId: "risk-auditor",
    reviewerInvocationId: "inv-browser-source-risk",
    passed: true,
    critical: false,
    checks: { artifactHashMatchesTask: true, evidenceLinksExist: true, evidenceFresh: true },
    evidenceFactIds: [sourceFact.factId],
    calculationIds: [],
  };
  const reviewerOutputHash = await sha256Json(reviewerOutput);
  const reviewerTask = {
    taskId: reviewerTaskId,
    missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    verificationStatus: "pending",
    output: reviewerOutput,
    outputHash: reviewerOutputHash,
    completedAt: reviewerCompletedAt,
  };
  const reviewerArtifact = {
    artifactId: "artifact-browser-source-risk",
    missionId,
    taskId: reviewerTaskId,
    artifactType: "risk_verification_result",
    content: reviewerOutput,
    contentHash: reviewerOutputHash,
    outputHash: reviewerOutputHash,
    createdAt: reviewerCompletedAt,
  };
  const reviewerRun = {
    runId: "run-browser-source-risk",
    missionId,
    taskId: reviewerTaskId,
    agentId: "risk-auditor",
    status: "completed",
    finishedAt: reviewerCompletedAt,
  };
  const reviewerInputHash = await sha256Json({
    targetTaskId: sourceTaskId,
    targetRunId: sourceRun.runId,
    targetArtifactId: sourceArtifact.artifactId,
    targetArtifactHash: sourceArtifact.contentHash,
    reviewerTaskId,
    reviewerRunId: reviewerRun.runId,
    reviewerAgentId: "risk-auditor",
    toolId: "evidence-validator",
  });
  const receipt = {
    verificationId: reviewerOutput.verificationId,
    missionId,
    taskId: sourceTaskId,
    targetRunId: sourceRun.runId,
    targetArtifactId: sourceArtifact.artifactId,
    targetArtifactHash: sourceArtifact.contentHash,
    reviewerAgentId: "risk-auditor",
    reviewerTaskId,
    reviewerRunId: reviewerRun.runId,
    reviewerInvocationId: "inv-browser-source-risk",
    reviewerInputHash,
    reviewerOutputHash,
    passed: true,
    critical: false,
    checks: { artifactHashMatchesTask: true, evidenceLinksExist: true, evidenceFresh: true },
  };
  const invocation = {
    invocationId: receipt.reviewerInvocationId,
    missionId,
    taskId: reviewerTaskId,
    runId: reviewerRun.runId,
    agentId: "risk-auditor",
    toolId: "evidence-validator",
    status: "succeeded",
    inputHash: receipt.reviewerInputHash,
    outputHash: receipt.reviewerOutputHash,
  };
  const stores = {
    missions: [{ missionId, scope: "finance_only" }],
    tasks: [sourceTask, reviewerTask],
    evidence: [sourceFact],
    artifacts: [sourceArtifact, reviewerArtifact],
    runs: [sourceRun, reviewerRun],
    verifications: [receipt],
    toolInvocations: [invocation],
    riskVetoes: [],
  };
  const core = Object.create(BrowserAgentOSCore.prototype);
  core.getOne = async (store, key) => stores[store]?.find((item) =>
    (store === "missions" ? item.missionId : item.taskId) === key) ?? null;
  core.getAll = async (store) => stores[store] ?? [];
  return { core, stores, missionId, sourceTaskId, sourceFact };
}

test("Browser Agent OS exposes source candidates from the canonical taskId Risk receipt", async () => {
  const { core, stores, missionId, sourceTaskId } = await fixture();
  assert.equal(Object.hasOwn(stores.verifications[0], "targetTaskId"), false, "Risk receipt schema records its verified target in taskId.");
  const result = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(result.readiness, "risk_passed_unverified_candidates_available");
  assert.equal(result.sourceTaskId, sourceTaskId);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].entityLabel, "Acme Holdings Ltd");
  assert.equal(result.candidates[0].metricKey, "revenue");
  assert.equal(result.candidates[0].normalizedValue, 1_200_000_000);
  assert.equal(result.candidates[0].claimTruthStatus, "not_assessed");
  assert.equal(result.candidates[0].sourceIndependenceStatus, "not_assessed");
  assert.equal(Object.hasOwn(result.candidates[0], "content"), false);
  assert.equal(Object.hasOwn(result.candidates[0], "excerpt"), false);
});

test("Browser Agent OS excludes free public-search snippets from Quant source candidates", async () => {
  const { core, missionId, sourceTaskId } = await fixture({ sourceRetrievalMode: "free_public_web_search" });
  const result = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.readiness, "source_retrieval_mode_not_candidate_eligible");
});

test("Browser Agent OS rejects candidate projection when reviewer invocation or output binding is mismatched", async () => {
  const { core, stores, missionId, sourceTaskId } = await fixture();
  stores.verifications[0].reviewerInvocationId = "forged-invocation";
  const result = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.readiness, "exact_invocation_bound_risk_receipt_missing");
});

test("Browser Agent OS recomputes Risk receipt invocation and reviewer artifact hashes", async () => {
  const { core, stores, missionId, sourceTaskId } = await fixture();
  stores.verifications[0].reviewerInputHash = "sha256:forged-input-hash";
  const forgedInput = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(forgedInput.candidates.length, 0);
  assert.equal(forgedInput.readiness, "exact_invocation_bound_risk_receipt_missing");
});

test("Browser Agent OS rejects candidate projection when evidence content hash or freshness is invalid", async () => {
  const { core, stores, missionId, sourceTaskId } = await fixture();
  stores.evidence[0].contentSha256 = "sha256:bad";
  const hashMismatch = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(hashMismatch.candidates.length, 0);
  assert.equal(hashMismatch.readiness, "no_unambiguous_numeric_claim_candidates");

  stores.evidence[0].contentSha256 = await sha256Json({
    sourceName: stores.evidence[0].sourceName,
    publicationDate: stores.evidence[0].publicationDate,
    eventDate: stores.evidence[0].eventDate,
    claim: stores.evidence[0].claim,
    sourceLocation: stores.evidence[0].sourceLocation,
    retrievedAtUtc: stores.evidence[0].retrievedAtUtc,
    content: stores.evidence[0].content,
  });
  stores.evidence[0].freshness.status = "stale";
  const stale = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(stale.candidates.length, 0);
  assert.equal(stale.readiness, "no_unambiguous_numeric_claim_candidates");
});

test("Browser Agent OS does not expose an older Risk-passed candidate while a newer Data Scout task awaits review", async () => {
  const { core, stores, missionId, sourceTaskId } = await fixture();
  stores.tasks.push({
    taskId: "task-browser-source-scout-newer-pending",
    missionId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "pending",
    completedAt: "2026-12-08T10:30:00.000Z",
  });
  const result = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.sourceTaskId, "task-browser-source-scout-newer-pending");
  assert.equal(result.readiness, "source_task_not_latest_completed_data_scout_task");
  const latest = await core.listQuantSourceCandidates(missionId);
  assert.equal(latest.candidates.length, 0);
  assert.equal(latest.readiness, "latest_data_scout_task_not_risk_passed");
});

test("Browser Agent OS fails closed when completed Data Scout tasks have tied or invalid ordering timestamps", async () => {
  const ambiguousTasks = [
    {
      taskId: "task-browser-source-scout-tied",
      completedAt: "2026-12-08T10:15:00.000Z",
    },
    {
      taskId: "task-browser-source-scout-missing-time",
    },
    {
      taskId: "task-browser-source-scout-invalid-time",
      completedAt: "not-a-date",
    },
  ];

  for (const extra of ambiguousTasks) {
    const { core, stores, missionId } = await fixture();
    stores.tasks.push({
      taskId: extra.taskId,
      missionId,
      agentId: "data-scout",
      taskType: "finance_research",
      status: "completed",
      verificationStatus: "pending",
      ...(extra.completedAt ? { completedAt: extra.completedAt } : {}),
    });
    const result = await core.listQuantSourceCandidates(missionId);
    assert.equal(result.candidates.length, 0);
    assert.equal(result.sourceTaskId, null);
    assert.equal(result.readiness, "data_scout_task_completion_order_ambiguous");
  }
});

test("Browser Agent OS rejects candidate projection while a mission critical veto is open", async () => {
  const { core, stores, missionId, sourceTaskId } = await fixture();
  stores.riskVetoes.push({ missionId, critical: true, status: "open" });
  const result = await core.listQuantSourceCandidates(missionId, sourceTaskId);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.readiness, "blocked_critical_veto");
});
