import { isApprovedFinanceOrNewsSourceUrl } from "./source-url-policy.mjs";

function record(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(label + " is not a persisted object.");
  }
  return value;
}

function rows(value, label) {
  if (!Array.isArray(value)) throw new Error(label + " is not a persisted list.");
  return value;
}

function fail(message) {
  throw new Error("Verified Data Scout news consumption blocked: " + message);
}

async function sha256Json(value) {
  if (!globalThis.crypto?.subtle) fail("Web Crypto is unavailable for integrity verification.");
  let encoded;
  try { encoded = JSON.stringify(value); } catch { fail("A stored record could not be serialized for integrity verification."); }
  if (typeof encoded !== "string") fail("A stored record has no canonical JSON encoding.");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  return "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function exactOne(values, label) {
  if (values.length !== 1) fail("Expected exactly one " + label + "; found " + values.length + ".");
  return values[0];
}

/**
 * Resolve one direct Data Scout child only after its completed task artifact,
 * retrieval invocation and separate Risk Auditor verification receipt agree.
 * This function reads the Browser Agent OS ledger; it does not fetch sources.
 */
export async function consumeVerifiedDataScoutBrief({
  api,
  agentId,
  missionId,
  parentTaskId,
  dataScoutTaskId,
  query,
} = {}) {
  if (typeof api !== "function") throw new TypeError("The Browser Agent OS API is required.");
  if (agentId !== "ux-intelligence") fail("Only UX Intelligence may consume a Data Scout brief.");
  if (typeof missionId !== "string" || !missionId.trim()
    || typeof parentTaskId !== "string" || !parentTaskId.trim()
    || typeof dataScoutTaskId !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(dataScoutTaskId)) {
    fail("Mission, parent task and exact Data Scout child task IDs are required.");
  }

  const encodedMission = encodeURIComponent(missionId);
  const encodedScoutTask = encodeURIComponent(dataScoutTaskId);
  const [missionPayload, artifactPayload, evidencePayload, verificationPayload, sourceRunPayload, reviewerRunPayload, sourceInvocationPayload] = await Promise.all([
    api("/missions?limit=120"),
    api("/artifacts?missionId=" + encodedMission),
    api("/evidence?missionId=" + encodedMission),
    api("/verifications?missionId=" + encodedMission),
    api("/runs?agentId=data-scout&limit=100"),
    api("/runs?agentId=risk-auditor&limit=100"),
    api("/tool-invocations?taskId=" + encodedScoutTask + "&limit=100"),
  ]);
  const missions = rows(record(missionPayload, "mission response").missions, "missions");
  const mission = exactOne(missions.filter(item => item?.missionId === missionId), "mission");
  const tasks = rows(mission.tasks, "mission tasks");
  const parentTask = exactOne(tasks.filter(item => item?.taskId === parentTaskId), "UX Intelligence parent task");
  if (parentTask.agentId !== "ux-intelligence" || parentTask.taskType !== "news_research"
    || parentTask.status !== "running" || parentTask.missionId !== missionId) {
    fail("The active parent is not the selected UX Intelligence news-research task.");
  }
  const parentInput = record(parentTask.input, "UX Intelligence parent input");
  const expectedQuery = typeof parentInput.query === "string" ? parentInput.query.trim() : "";
  const expectedLimit = parentInput.limit === undefined ? 3 : parentInput.limit;
  if (parentInput.requestType !== "public_news_search"
    || parentInput.autoDispatch !== false
    || expectedQuery.length < 2 || expectedQuery.length > 240
    || (typeof query === "string" && query.trim() !== expectedQuery)) {
    fail("The parent task is not the bounded, owner-created, manual-only public-news request that commissioned this work.");
  }

  const childTask = exactOne(tasks.filter(item =>
    item?.taskId === dataScoutTaskId
      && item.parentTaskId === parentTaskId
      && item.agentId === "data-scout"
      && item.taskType === "finance_research"), "direct Data Scout child");
  const childInput = record(childTask.input, "Data Scout child input");
  if (childTask.missionId !== missionId
    || childTask.status !== "completed"
    || childTask.verificationStatus !== "passed"
    || childInput.requestType !== "owner_public_news_research"
    || childInput.targetAgentId !== "data-scout"
    || childInput.query !== expectedQuery
    || childInput.limit !== expectedLimit
    || childInput.autoDispatch !== false
    || typeof childTask.completedAt !== "string"
    || !/^sha256:[a-f0-9]{64}$/.test(String(childTask.outputHash ?? ""))) {
    fail("The exact Data Scout child is incomplete, unverified, or does not match the parent's unchanged query and manual-only scope.");
  }

  const artifacts = rows(record(artifactPayload, "artifact response").artifacts, "artifacts");
  const sourceArtifact = exactOne(artifacts.filter(item =>
    item?.taskId === dataScoutTaskId && item.missionId === missionId), "Data Scout artifact");
  const sourceOutput = record(sourceArtifact.content, "Data Scout artifact content");
  if (sourceArtifact.contentHash !== childTask.outputHash
    || sourceArtifact.createdAt !== childTask.completedAt
    || await sha256Json(sourceArtifact.content) !== sourceArtifact.contentHash
    || sourceOutput.taskId !== dataScoutTaskId
    || sourceOutput.missionId !== missionId
    || sourceOutput.agentId !== "data-scout"
    || sourceOutput.taskType !== "finance_research"
    || sourceOutput.toolId !== "public-web-search"
    || sourceOutput.toolOutput?.retrievalMode !== "data_scout_public_news_search"
    || !Array.isArray(sourceOutput.evidenceFactIds)
    || sourceOutput.evidenceFactIds.length < 1
    || sourceOutput.evidenceFactIds.length > 3
    || !sourceOutput.toolArguments || typeof sourceOutput.toolArguments !== "object"
    || sourceOutput.toolArguments.query !== expectedQuery) {
    fail("The Data Scout artifact hash, task identity, public-search tool output or bounded query lineage does not match.");
  }

  const sourceRuns = rows(record(sourceRunPayload, "Data Scout run response").runs, "Data Scout runs");
  const riskRuns = rows(record(reviewerRunPayload, "Risk Auditor run response").runs, "Risk Auditor runs");
  const sourceRun = exactOne(sourceRuns.filter(item =>
    item?.taskId === dataScoutTaskId
      && item.missionId === missionId
      && item.agentId === "data-scout"
      && item.status === "completed"
      && item.finishedAt === childTask.completedAt), "completed Data Scout run");
  const sourceInvocations = rows(record(sourceInvocationPayload, "source invocation response").invocations, "Data Scout invocations");
  const expectedSourceInputHash = await sha256Json(sourceOutput.toolArguments);
  const expectedSourceOutputHash = await sha256Json(sourceOutput.toolOutput);
  const sourceInvocation = exactOne(sourceInvocations.filter(item =>
    item?.taskId === dataScoutTaskId
      && item.missionId === missionId
      && item.agentId === "data-scout"
      && item.runId === sourceRun.runId
      && item.toolId === "public-web-search"
      && item.status === "succeeded"
      && item.inputHash === expectedSourceInputHash
      && item.outputHash === expectedSourceOutputHash), "successful Data Scout public-search invocation");
  if (!sourceInvocation.invocationId) fail("The successful Data Scout public-search invocation has no identity.");

  const evidence = rows(record(evidencePayload, "evidence response").evidence, "evidence");
  const factIds = sourceOutput.evidenceFactIds;
  if (new Set(factIds).size !== factIds.length) fail("The Data Scout artifact contains duplicate evidence references.");
  const facts = factIds.map(factId => exactOne(evidence.filter(item =>
    item?.factId === factId
      && item.missionId === missionId
      && item.taskId === dataScoutTaskId
      && item.agentId === "data-scout"), "Data Scout evidence fact " + String(factId)));
  const sources = [];
  for (const fact of facts) {
    const expectedFactHash = await sha256Json({
      sourceName: fact.sourceName,
      publicationDate: fact.publicationDate,
      eventDate: fact.eventDate,
      claim: fact.claim,
      sourceLocation: fact.sourceLocation,
      retrievedAtUtc: fact.retrievedAtUtc,
      content: fact.content,
    });
    const freshness = record(fact.freshness, "evidence freshness");
    if (typeof fact.content !== "string" || !fact.content.trim()
      || fact.contentSha256 !== expectedFactHash
      || freshness.status !== "fresh"
      || !Number.isFinite(Date.parse(String(freshness.expiresAt ?? "")))
      || Date.parse(String(freshness.expiresAt)) <= Date.now()
      || fact.eventDate !== null
      || typeof fact.retrievedAtUtc !== "string"
      || !Number.isFinite(Date.parse(fact.retrievedAtUtc))
      || !fact.retrievedAtUtc.endsWith("Z")
      || !isApprovedFinanceOrNewsSourceUrl(fact.sourceLocation)
      || !fact.content.includes("Retrieval mode: data_scout_public_news_search")
      || !fact.content.includes("Event date: not supplied; not inferred.")
      || !fact.content.includes("Claim truth: not assessed.")
      || !fact.content.includes("Publisher authenticity: not authenticated.")) {
      fail("A Data Scout evidence fact is stale, altered, outside the source allowlist or missing its uncertainty and date boundaries.");
    }
    sources.push({
      factId: fact.factId,
      publisher: typeof fact.sourceName === "string" ? fact.sourceName : "Publisher not identified",
      title: typeof fact.claim === "string" ? fact.claim.replace(/^Unverified (?:public-page capture|search lead): /, "").slice(0, 220) : "Untitled source",
      claim: fact.claim,
      sourceUrl: fact.sourceLocation,
      publicationDate: fact.publicationDate ?? null,
      eventDate: null,
      retrievedAtUtc: fact.retrievedAtUtc,
      freshness: "fresh",
      evidenceStatus: fact.verificationStatus,
      sourceContentExcerpt: fact.content.slice(0, 1_500),
    });
  }

  const receipts = rows(record(verificationPayload, "verification response").verifications, "Risk verification receipts");
  const receipt = exactOne(receipts.filter(item =>
    item?.taskId === dataScoutTaskId
      && item.missionId === missionId
      && item.reviewerAgentId === "risk-auditor"
      && item.passed === true
      && item.critical === false), "passing Risk Auditor receipt for the Data Scout child");
  if (receipt.targetRunId !== sourceRun.runId
    || receipt.targetArtifactId !== sourceArtifact.artifactId
    || receipt.targetArtifactHash !== sourceArtifact.contentHash
    || receipt.reviewerToolId !== "evidence-validator"
    || !receipt.reviewerTaskId || !receipt.reviewerRunId
    || !receipt.reviewerInvocationId
    || !/^sha256:[a-f0-9]{64}$/.test(String(receipt.reviewerInputHash ?? ""))
    || !/^sha256:[a-f0-9]{64}$/.test(String(receipt.reviewerOutputHash ?? ""))
    || !record(receipt.checks, "Risk checks")
    || !Object.values(receipt.checks).every(value => value === true)) {
    fail("The Risk Auditor receipt does not bind the exact Data Scout run and artifact, or does not contain a complete passing integrity review.");
  }

  const riskTask = exactOne(tasks.filter(item =>
    item?.taskId === receipt.reviewerTaskId
      && item.missionId === missionId
      && item.agentId === "risk-auditor"
      && item.taskType === "risk_review"), "Risk Auditor review task");
  if (riskTask.status !== "completed"
    || riskTask.input?.targetTaskId !== dataScoutTaskId
    || riskTask.outputHash !== receipt.reviewerOutputHash
    || riskTask.completedAt == null) {
    fail("The separate Risk Auditor task is not completed against the exact Data Scout child.");
  }
  const reviewerRun = exactOne(riskRuns.filter(item =>
    item?.runId === receipt.reviewerRunId
      && item.taskId === riskTask.taskId
      && item.missionId === missionId
      && item.agentId === "risk-auditor"
      && item.status === "completed"
      && item.finishedAt === riskTask.completedAt), "completed Risk Auditor run");
  const reviewerArtifact = exactOne(artifacts.filter(item =>
    item?.taskId === riskTask.taskId && item.missionId === missionId), "Risk Auditor verification artifact");
  if (reviewerArtifact.contentHash !== receipt.reviewerOutputHash
    || reviewerArtifact.contentHash !== riskTask.outputHash
    || reviewerArtifact.createdAt !== riskTask.completedAt
    || await sha256Json(reviewerArtifact.content) !== reviewerArtifact.contentHash
    || reviewerArtifact.content?.verificationId !== receipt.verificationId
    || reviewerArtifact.content?.targetTaskId !== dataScoutTaskId
    || reviewerArtifact.content?.targetArtifactHash !== sourceArtifact.contentHash
    || reviewerArtifact.content?.passed !== true
    || reviewerArtifact.content?.critical !== false) {
    fail("The Risk Auditor's persisted output artifact does not match the passing receipt.");
  }
  const reviewerInvocations = rows(record(await api("/tool-invocations?taskId=" + encodeURIComponent(riskTask.taskId) + "&limit=100"), "Risk invocation response").invocations, "Risk Auditor invocations");
  exactOne(reviewerInvocations.filter(item =>
    item?.invocationId === receipt.reviewerInvocationId
      && item.taskId === riskTask.taskId
      && item.missionId === missionId
      && item.agentId === "risk-auditor"
      && item.runId === reviewerRun.runId
      && item.toolId === "evidence-validator"
      && item.status === "succeeded"
      && item.inputHash === receipt.reviewerInputHash
      && item.outputHash === receipt.reviewerOutputHash), "receipt-bound successful Risk Auditor invocation");

  return {
    toolId: "ux.news.consume_verified_scout",
    summary: "Consumed the exact Data Scout source records only after the separate Risk Auditor task passed artifact, evidence and invocation-lineage verification. Source claims remain unverified.",
    arguments: {
      dataScoutTaskId,
      sourceCount: sources.length,
      riskVerificationId: receipt.verificationId,
      reviewerTaskId: riskTask.taskId,
    },
    result: {
      status: "ready",
      retrievalMode: "risk_reviewed_data_scout",
      parentTaskId,
      dataScoutTaskId,
      dataScoutArtifactId: sourceArtifact.artifactId,
      dataScoutArtifactHash: sourceArtifact.contentHash,
      dataScoutRunId: sourceRun.runId,
      dataScoutPublicSearchInvocationId: sourceInvocation.invocationId,
      riskVerificationId: receipt.verificationId,
      riskReviewerTaskId: riskTask.taskId,
      riskReviewerRunId: reviewerRun.runId,
      riskReviewerInvocationId: receipt.reviewerInvocationId,
      query: expectedQuery,
      sourceCount: sources.length,
      sourceFactIds: [...factIds],
      sources,
      claimTruthStatus: "not_assessed",
      publisherAuthenticityStatus: "not_authenticated",
      sourceIndependenceStatus: "not_assessed",
      independentCorroborationPerformed: false,
      eventDatePolicy: "not_inferred",
      interpretation: "risk_verified_capture_integrity_not_verified_publisher_claims",
      limitations: [
        "Only evidence records from the exact direct Data Scout child task were included.",
        "The Risk Auditor receipt verifies evidence, artifact and invocation integrity; it does not establish publisher authenticity, claim truth or independent corroboration.",
        "Search snippets are unverified leads; retrieved page text remains unverified publisher content.",
        "Publication and retrieval dates remain distinct; event dates are not inferred.",
        "No price target, forecast, investment recommendation or transaction instruction is produced by this source-consumption tool.",
      ],
    },
    evidenceFactIds: [...factIds],
    calculationIds: [],
  };
}
