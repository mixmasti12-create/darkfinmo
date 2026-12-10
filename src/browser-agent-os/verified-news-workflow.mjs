import { isApprovedFinanceOrNewsSourceUrl } from "./source-url-policy.mjs";

const HASH_PATTERN = /^sha256:[a-f0-9]{64}$/;
const MAX_SOURCES = 3;

function fail(message) {
  throw new Error("Verified Browser Data Scout brief rejected: " + message);
}
function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}
async function sha256Json(value) {
  const encoded = JSON.stringify(value);
  if (typeof encoded !== "string" || !globalThis.crypto?.subtle) {
    fail("the browser WebCrypto hash verifier is unavailable.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function exactUnique(values) {
  return values.length > 0 && new Set(values).size === values.length;
}

/**
 * Build a Browser Agent OS UX brief only after its exact Data Scout child has
 * completed, passed its own Risk review, and its search/capture invocation,
 * evidence facts and reviewer invocation all correlate in the Browser ledger.
 *
 * This function reads Browser-owned IndexedDB projections only. It does not
 * access Node Agent OS or Entity Core state and never promotes source claims
 * to verified facts.
 */
export async function buildVerifiedBrowserDataScoutNewsBrief(input = {}) {
  const parentTask = input.parentTask;
  const scoutTask = input.dataScoutTask;
  const scoutArtifact = input.dataScoutArtifact;
  const reviewerTask = input.reviewerTask;
  const reviewerArtifact = input.reviewerArtifact;
  const verification = input.verification;
  const scoutInvocations = Array.isArray(input.dataScoutInvocations) ? input.dataScoutInvocations : [];
  const reviewerInvocations = Array.isArray(input.reviewerInvocations) ? input.reviewerInvocations : [];
  const sourceFacts = Array.isArray(input.sourceFacts) ? input.sourceFacts : [];

  if (!isRecord(parentTask) || parentTask.agentId !== "ux-intelligence"
    || parentTask.taskType !== "news_research"
    || parentTask.input?.newsResearchMode !== "verified_data_scout") {
    fail("the parent must be an owner-approved UX Intelligence verified-news task.");
  }
  const query = typeof parentTask.input?.query === "string" ? parentTask.input.query.trim() : "";
  if (query.length < 2 || query.length > 220 || parentTask.input?.autoDispatch === true) {
    fail("the parent query or owner-dispatch boundary is invalid.");
  }

  if (!isRecord(scoutTask) || scoutTask.agentId !== "data-scout"
    || scoutTask.taskType !== "finance_research"
    || scoutTask.parentTaskId !== parentTask.taskId
    || scoutTask.missionId !== parentTask.missionId
    || scoutTask.status !== "completed"
    || scoutTask.verificationStatus !== "passed"
    || scoutTask.input?.requestType !== "owner_approved_news_research"
    || scoutTask.input?.query !== query
    || scoutTask.input?.autoDispatch !== false) {
    fail("the exact Data Scout child task is missing, mismatched, incomplete or not Risk-passed.");
  }

  const output = scoutTask.output;
  if (!isRecord(output) || output.taskId !== scoutTask.taskId
    || output.agentId !== "data-scout" || output.runId === undefined
    || output.toolId !== "public-web-search"
    || !HASH_PATTERN.test(String(scoutTask.outputHash ?? ""))
    || await sha256Json(output) !== scoutTask.outputHash) {
    fail("the Data Scout output artifact is not the exact persisted task result.");
  }
  if (!isRecord(scoutArtifact) || scoutArtifact.taskId !== scoutTask.taskId
    || scoutArtifact.missionId !== parentTask.missionId
    || scoutArtifact.contentHash !== scoutTask.outputHash
    || scoutArtifact.contentHash !== await sha256Json(scoutArtifact.content)
    || !isRecord(scoutArtifact.content)
    || JSON.stringify(scoutArtifact.content) !== JSON.stringify(output)) {
    fail("the Data Scout artifact hash or content does not match the completed task.");
  }

  const toolOutput = output.toolOutput;
  if (!isRecord(toolOutput)
    || toolOutput.retrievalMode !== "free_public_search_with_bounded_page_capture"
    || toolOutput.query !== query
    || toolOutput.sourceClaimsVerified !== false
    || toolOutput.networkAccessScope === undefined) {
    fail("the persisted Data Scout result is not the approved public-search/page-capture workflow.");
  }
  const outputEvidence = Array.isArray(toolOutput.evidence) ? toolOutput.evidence : [];
  const sourceFactIds = strings(output.evidenceFactIds ?? output.evidence?.map?.((item) => item?.factId));
  const artifactFactIds = strings(output.evidenceFactIds);
  if (outputEvidence.length < 1 || outputEvidence.length > MAX_SOURCES
    || !exactUnique(artifactFactIds)
    || JSON.stringify(outputEvidence.map((item) => item?.factId)) !== JSON.stringify(artifactFactIds)) {
    fail("the Data Scout output has missing, duplicate or inconsistent evidence references.");
  }

  const successfulScoutInvocations = scoutInvocations.filter((item) =>
    item.taskId === scoutTask.taskId
      && item.missionId === parentTask.missionId
      && item.agentId === "data-scout"
      && item.runId === output.runId
      && item.toolId === "public-web-search"
      && item.status === "succeeded"
      && HASH_PATTERN.test(String(item.inputHash ?? ""))
      && HASH_PATTERN.test(String(item.outputHash ?? "")));
  if (successfulScoutInvocations.length !== 1
    || successfulScoutInvocations[0].outputHash !== await sha256Json(toolOutput)) {
    fail("the exact Data Scout search/capture invocation does not match its persisted tool output.");
  }

  if (!isRecord(verification) || verification.passed !== true
    || verification.missionId !== parentTask.missionId
    || verification.taskId !== scoutTask.taskId
    || verification.reviewerAgentId !== "risk-auditor"
    || verification.targetRunId !== output.runId
    || verification.targetArtifactId !== scoutArtifact.artifactId
    || verification.targetArtifactHash !== scoutTask.outputHash
    || !HASH_PATTERN.test(String(verification.targetArtifactHash ?? ""))
    || !isRecord(verification.checks)
    || verification.checks.taskCompleted !== true
    || verification.checks.targetRunBound !== true
    || verification.checks.targetArtifactRunBound !== true
    || verification.checks.artifactHashMatchesTask !== true
    || verification.checks.evidenceLinksExist !== true
    || verification.checks.evidenceFresh !== true
    || verification.checks.outputRequirementsPass !== true) {
    fail("the Risk Auditor receipt does not verify the exact Data Scout artifact and fresh evidence.");
  }
  if (!isRecord(reviewerTask) || reviewerTask.agentId !== "risk-auditor"
    || reviewerTask.taskType !== "risk_review"
    || reviewerTask.missionId !== parentTask.missionId
    || reviewerTask.status !== "completed"
    || reviewerTask.input?.targetTaskId !== scoutTask.taskId
    || reviewerTask.taskId !== verification.reviewerTaskId
    || reviewerTask.outputHash !== verification.reviewerOutputHash
    || !HASH_PATTERN.test(String(reviewerTask.outputHash ?? ""))
    || await sha256Json(reviewerTask.output) !== reviewerTask.outputHash) {
    fail("the separate Risk Auditor reviewer task does not match the receipt.");
  }
  if (!isRecord(reviewerArtifact) || reviewerArtifact.taskId !== reviewerTask.taskId
    || reviewerArtifact.missionId !== parentTask.missionId
    || reviewerArtifact.contentHash !== reviewerTask.outputHash
    || reviewerArtifact.contentHash !== await sha256Json(reviewerArtifact.content)
    || JSON.stringify(reviewerArtifact.content) !== JSON.stringify(reviewerTask.output)) {
    fail("the Risk reviewer artifact does not match its completed reviewer task.");
  }
  const reviewerOutput = reviewerTask.output;
  if (!isRecord(reviewerOutput) || reviewerOutput.verificationId !== verification.verificationId
    || reviewerOutput.targetTaskId !== scoutTask.taskId
    || reviewerOutput.targetRunId !== output.runId
    || reviewerOutput.targetArtifactId !== scoutArtifact.artifactId
    || reviewerOutput.targetArtifactHash !== scoutTask.outputHash
    || reviewerOutput.reviewerTaskId !== reviewerTask.taskId
    || reviewerOutput.reviewerRunId !== verification.reviewerRunId
    || reviewerOutput.reviewerInvocationId !== verification.reviewerInvocationId
    || reviewerOutput.reviewerToolId !== "evidence-validator"
    || reviewerOutput.passed !== true) {
    fail("the Risk reviewer artifact does not contain the exact passing target decision.");
  }
  const exactReviewerInvocations = reviewerInvocations.filter((item) =>
    item.invocationId === verification.reviewerInvocationId
      && item.taskId === reviewerTask.taskId
      && item.missionId === parentTask.missionId
      && item.agentId === "risk-auditor"
      && item.runId === verification.reviewerRunId
      && item.toolId === "evidence-validator"
      && item.status === "succeeded"
      && item.inputHash === verification.reviewerInputHash
      && item.outputHash === verification.reviewerOutputHash
      && item.outputHash === reviewerTask.outputHash);
  if (exactReviewerInvocations.length !== 1) {
    fail("the successful Risk Auditor invocation does not match the exact reviewer task, run and output hash.");
  }

  const factsById = new Map(sourceFacts.filter(isRecord).map((fact) => [fact.factId, fact]));
  if (factsById.size !== artifactFactIds.length) fail("one or more Data Scout source facts are missing or duplicated.");
  const sources = [];
  for (const item of outputEvidence) {
    const factId = item.factId;
    const fact = factsById.get(factId);
    if (!fact || fact.missionId !== parentTask.missionId
      || fact.taskId !== scoutTask.taskId || fact.agentId !== "data-scout"
      || fact.freshness?.status !== "fresh"
      || !isApprovedFinanceOrNewsSourceUrl(fact.sourceLocation)
      || fact.sourceLocation !== item.sourceLocation
      || fact.retrievedAtUtc !== item.retrievedAtUtc
      || !HASH_PATTERN.test(String(fact.contentSha256 ?? ""))) {
      fail("a Data Scout source fact is missing, stale, unapproved or mismatched.");
    }
    const contentHash = await sha256Json({
      sourceName: fact.sourceName,
      publicationDate: fact.publicationDate,
      eventDate: fact.eventDate,
      claim: fact.claim,
      sourceLocation: fact.sourceLocation,
      retrievedAtUtc: fact.retrievedAtUtc,
      content: fact.content,
    });
    if (contentHash !== fact.contentSha256) fail("a Data Scout source fact failed its content-hash check.");
    sources.push({
      sourceFactId: fact.factId,
      sourceKind: item.captureStatus === "retrieved_unverified_public_page"
        ? "official_or_publisher_page_capture" : "search_snippet_lead",
      title: typeof item.pageTitle === "string" && item.pageTitle
        ? item.pageTitle.slice(0, 220) : String(item.claim ?? "").slice(0, 220),
      sourceName: typeof item.sourceName === "string" ? item.sourceName.slice(0, 160) : null,
      publisherDeclaredName: typeof item.publisherDeclaredName === "string" ? item.publisherDeclaredName.slice(0, 160) : null,
      publisherAttributionStatus: item.publisherAttributionStatus ?? "not_reported",
      sourceUrl: fact.sourceLocation,
      publicationDate: typeof fact.publicationDate === "string" ? fact.publicationDate : null,
      eventDate: null,
      eventDateSemantics: "not_classified",
      retrievedAtUtc: fact.retrievedAtUtc,
      excerpt: typeof item.pageTextExcerpt === "string" ? item.pageTextExcerpt.slice(0, 700)
        : String(item.content ?? "").slice(0, 700),
      captureStatus: item.captureStatus ?? "unknown",
      freshness: "fresh",
      evidenceStatus: fact.verificationStatus ?? "unverified_search_lead",
    });
  }

  return Object.freeze({
    status: "ready",
    parentTaskId: parentTask.taskId,
    dataScoutTaskId: scoutTask.taskId,
    dataScoutOutputHash: scoutTask.outputHash,
    riskVerificationId: verification.verificationId,
    riskReviewerTaskId: reviewerTask.taskId,
    riskReviewerInvocationId: verification.reviewerInvocationId,
    sourceCount: sources.length,
    sourceFactIds: [...artifactFactIds],
    sources,
    claimTruthStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    sourceIndependenceStatus: "not_assessed",
    eventDateSemanticsStatus: "not_classified",
    investmentMeritStatus: "not_assessed",
    interpretation: "risk_verified_capture_integrity_not_verified_publisher_claims",
    limitations: [
      "Only source facts in this exact Browser Agent OS Data Scout child artifact were included.",
      "The passing Risk receipt verifies task, artifact, evidence and invocation integrity; it does not establish publisher authenticity or claim truth.",
      "Search snippets remain unverified leads. Captured public-page text remains publisher content that has not been independently corroborated.",
      "Publication, event and retrieval dates remain separate; event-date semantics are not inferred.",
      "Source independence, reuse rights and investment merit have not been assessed.",
      "No price target, forecast, buy/sell/hold recommendation or transaction instruction is produced.",
    ],
  });
}
