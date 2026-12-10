import test from "node:test";
import assert from "node:assert/strict";
import { buildVerifiedBrowserDataScoutNewsBrief } from "../src/browser-agent-os/verified-news-workflow.mjs";

async function hash(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}
const HASH = "sha256:" + "a".repeat(64);

async function fixture() {
  const missionId = "mission_news_1";
  const query = "Recent Reserve Bank financial policy announcements";
  const parentTask = {
    taskId: "ux_parent_1", missionId, agentId: "ux-intelligence",
    taskType: "news_research", status: "running",
    input: { newsResearchMode: "verified_data_scout", query, autoDispatch: false },
  };
  const sourceUrl = "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx";
  const retrievedAtUtc = "2026-12-10T12:00:00.000Z";
  const content = "Research query: " + query + "\nPage capture status: retrieved_unverified_public_page\nCaptured public page text (unverified): RBI policy communication excerpt.";
  const fact = {
    factId: "fact_1", missionId, taskId: "scout_child_1", agentId: "data-scout",
    sourceName: "Public page capture", publicationDate: "2026-12-09", eventDate: null,
    claim: "Unverified public-page capture: Reserve Bank policy communication",
    sourceLocation: sourceUrl, retrievedAtUtc,
    freshness: { status: "fresh", expiresAt: "2026-12-11T12:00:00.000Z" },
    content,
  };
  fact.contentSha256 = await hash({
    sourceName: fact.sourceName, publicationDate: fact.publicationDate, eventDate: fact.eventDate,
    claim: fact.claim, sourceLocation: fact.sourceLocation, retrievedAtUtc: fact.retrievedAtUtc, content: fact.content,
  });
  const item = {
    factId: fact.factId, sourceName: fact.sourceName,
    publicationDate: fact.publicationDate, eventDate: null, claim: fact.claim,
    sourceLocation: fact.sourceLocation, retrievedAtUtc, freshness: fact.freshness,
    content: fact.content.slice(0, 900), verificationStatus: "unverified_search_lead",
    captureStatus: "retrieved_unverified_public_page", pageTitle: "Reserve Bank policy communication",
    publisherDeclaredName: "Reserve Bank of India", publisherAttributionStatus: "self_declared_unverified",
    pageTextExcerpt: "RBI policy communication excerpt.", engine: "test-search",
  };
  const toolOutput = {
    query, sourceCount: 1, pageCaptureCount: 1, snippetOnlyCount: 0, excludedSourceCount: 0,
    evidence: [item], evidenceFactIds: [fact.factId],
    retrievalMode: "free_public_search_with_bounded_page_capture",
    sourceClaimsVerified: false,
    networkAccessScope: "same-origin DarkFinMo search and public-page reader",
  };
  const dataScoutOutput = {
    taskId: "scout_child_1", agentId: "data-scout", runId: "scout_run_1",
    toolId: "public-web-search", toolOutput, evidenceFactIds: [fact.factId],
    summary: "Captured one official public finance source.",
  };
  const dataScoutTask = {
    taskId: "scout_child_1", missionId, parentTaskId: parentTask.taskId,
    agentId: "data-scout", taskType: "finance_research",
    status: "completed", verificationStatus: "passed",
    input: { requestType: "owner_approved_news_research", query, autoDispatch: false },
    output: dataScoutOutput, outputHash: await hash(dataScoutOutput),
  };
  const dataScoutArtifact = {
    artifactId: "scout_artifact_1", missionId, taskId: dataScoutTask.taskId,
    content: dataScoutOutput, contentHash: dataScoutTask.outputHash,
  };
  const checks = {
    taskCompleted: true, targetRunBound: true, targetArtifactRunBound: true,
    artifactHashMatchesTask: true, evidenceLinksExist: true, evidenceFresh: true,
    outputRequirementsPass: true,
  };
  const reviewerTaskId = "risk_reviewer_1";
  const verification = {
    verificationId: "verification_1", missionId, taskId: dataScoutTask.taskId,
    targetRunId: dataScoutOutput.runId, targetArtifactId: dataScoutArtifact.artifactId,
    targetArtifactHash: dataScoutArtifact.contentHash,
    reviewerAgentId: "risk-auditor", reviewerTaskId, reviewerRunId: "risk_run_1",
    reviewerToolId: "evidence-validator", reviewerInvocationId: "risk_invocation_1",
    reviewerOutputHash: HASH, passed: true, critical: false, checks,
  };
  const reviewerOutput = {
    summary: "Risk integrity checks passed.", verificationId: verification.verificationId,
    targetTaskId: dataScoutTask.taskId, targetRunId: dataScoutOutput.runId,
    targetArtifactId: dataScoutArtifact.artifactId, targetArtifactHash: dataScoutArtifact.contentHash,
    reviewerTaskId, reviewerRunId: verification.reviewerRunId,
    reviewerAgentId: "risk-auditor", reviewerInvocationId: verification.reviewerInvocationId,
    reviewerToolId: "evidence-validator", passed: true, critical: false, checks,
  };
  const reviewerOutputHash = await hash(reviewerOutput);
  verification.reviewerOutputHash = reviewerOutputHash;
  const reviewerTask = {
    taskId: reviewerTaskId, missionId, agentId: "risk-auditor", taskType: "risk_review",
    status: "completed", input: { targetTaskId: dataScoutTask.taskId },
    output: reviewerOutput, outputHash: reviewerOutputHash,
  };
  const reviewerArtifact = {
    artifactId: "risk_artifact_1", missionId, taskId: reviewerTaskId,
    content: reviewerOutput, contentHash: reviewerOutputHash,
  };
  const dataScoutInvocations = [{
    invocationId: "scout_invocation_1", taskId: dataScoutTask.taskId, missionId,
    agentId: "data-scout", runId: dataScoutOutput.runId, toolId: "public-web-search",
    status: "succeeded", inputHash: HASH, outputHash: await hash(toolOutput),
  }];
  const reviewerInvocations = [{
    invocationId: verification.reviewerInvocationId, taskId: reviewerTaskId, missionId,
    agentId: "risk-auditor", runId: verification.reviewerRunId,
    toolId: "evidence-validator", status: "succeeded", inputHash: HASH,
    outputHash: reviewerOutputHash,
  }];
  return {
    parentTask, dataScoutTask, dataScoutArtifact, dataScoutInvocations,
    sourceFacts: [fact], verification, reviewerTask, reviewerArtifact, reviewerInvocations,
  };
}

test("Browser UX brief requires exact Data Scout child, source capture and Risk reviewer lineage", async () => {
  const input = await fixture();
  const brief = await buildVerifiedBrowserDataScoutNewsBrief(input);
  assert.equal(brief.status, "ready");
  assert.equal(brief.parentTaskId, input.parentTask.taskId);
  assert.equal(brief.dataScoutTaskId, input.dataScoutTask.taskId);
  assert.equal(brief.riskVerificationId, input.verification.verificationId);
  assert.equal(brief.sourceCount, 1);
  assert.deepEqual([...brief.sourceFactIds], ["fact_1"]);
  assert.equal(brief.sources[0].sourceUrl, "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx");
  assert.equal(brief.sources[0].eventDate, null);
  assert.equal(brief.claimTruthStatus, "not_assessed");
  assert.equal(brief.publisherAuthenticityStatus, "not_authenticated");
  assert.equal(brief.sourceIndependenceStatus, "not_assessed");
});

test("Browser UX brief rejects a Data Scout task from another parent", async () => {
  const input = await fixture();
  input.dataScoutTask.parentTaskId = "another_parent";
  await assert.rejects(() => buildVerifiedBrowserDataScoutNewsBrief(input), /exact Data Scout child task/);
});

test("Browser UX brief rejects Data Scout work until Risk has passed the exact artifact", async () => {
  const input = await fixture();
  input.verification.passed = false;
  await assert.rejects(() => buildVerifiedBrowserDataScoutNewsBrief(input), /Risk Auditor receipt/);
});

test("Browser UX brief rejects a Risk invocation with mismatched output hash", async () => {
  const input = await fixture();
  input.reviewerInvocations[0].outputHash = HASH;
  await assert.rejects(() => buildVerifiedBrowserDataScoutNewsBrief(input), /successful Risk Auditor invocation/);
});

test("Browser UX brief rejects stale or modified source evidence", async () => {
  const input = await fixture();
  input.sourceFacts[0].freshness.status = "stale";
  await assert.rejects(() => buildVerifiedBrowserDataScoutNewsBrief(input), /missing, stale, unapproved or mismatched/);
});
