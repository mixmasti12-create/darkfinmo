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
    || typeof parentInput.autoDispatch !== "boolean"
    || expectedQuery.length < 2 || expectedQuery.length > 240
    || (typeof query === "string" && query.trim() !== expectedQuery)) {
    fail("The parent task is not the bounded public-news request with an explicit owner-selected dispatch mode that commissioned this work.");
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
    || childInput.autoDispatch !== parentInput.autoDispatch
    || typeof childTask.completedAt !== "string"
    || !/^sha256:[a-f0-9]{64}$/.test(String(childTask.outputHash ?? ""))) {
    fail("The exact Data Scout child is incomplete, unverified, or does not match the parent's unchanged query, result limit and dispatch mode.");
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
    toolId: "news-source-triage",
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


/**
 * Independent Risk Auditor checks for the two sides of the Data Scout → Risk
 * Auditor → UX Intelligence workflow. Only durable Browser Agent OS ledger
 * records are accepted; model-generated summaries are never used as proof.
 */
export async function verifyDataScoutNewsIntegrity({
  targetTask,
  targetRun,
  artifact,
  evidence = [],
  allTasks = [],
  allArtifacts = [],
  allRuns = [],
  allVerifications = [],
  allToolInvocations = [],
} = {}) {
  const target = record(targetTask, "Risk target task");
  const targetInput = target.input && typeof target.input === "object" && !Array.isArray(target.input)
    ? target.input
    : {};
  const targetOutput = artifact?.content && typeof artifact.content === "object" && !Array.isArray(artifact.content)
    ? artifact.content
    : {};
  const toolOutput = targetOutput.toolOutput && typeof targetOutput.toolOutput === "object"
    ? targetOutput.toolOutput
    : {};
  const failResult = {
    applicable: false,
    dataScoutNewsIntegrityPass: true,
    uxVerifiedDataScoutLineagePass: true,
    newsEvidenceContentHashesMatch: true,
    newsEvidenceOwnershipPass: true,
    newsSearchCaptureBoundaryPass: true,
    newsEvidenceDiagnostics: [],
  };
  const isDataScoutNews = target.agentId === "data-scout"
    && target.taskType === "finance_research"
    && targetInput.requestType === "owner_public_news_research";
  const isUxNewsParent = target.agentId === "ux-intelligence"
    && target.taskType === "news_research"
    && targetInput.requestType === "public_news_search";
  if (!isDataScoutNews && !isUxNewsParent) return failResult;

  const result = {
    applicable: true,
    dataScoutNewsIntegrityPass: true,
    uxVerifiedDataScoutLineagePass: true,
    newsEvidenceContentHashesMatch: true,
    newsEvidenceOwnershipPass: true,
    newsSearchCaptureBoundaryPass: true,
    newsEvidenceDiagnostics: [],
  };
  const sourceIds = Array.isArray(targetOutput.evidenceFactIds)
    ? targetOutput.evidenceFactIds.filter(value => typeof value === "string")
    : [];
  const facts = rows(evidence, "mission evidence");
  const taskRows = rows(allTasks, "mission tasks");
  const artifactRows = rows(allArtifacts, "mission artifacts");
  const runRows = rows(allRuns, "mission runs");
  const receipts = rows(allVerifications, "mission verification receipts");
  const invocations = rows(allToolInvocations, "mission tool invocations");
  const inspectNewsFact = async (fact, expectedTaskId) => {
    const freshness = fact?.freshness && typeof fact.freshness === "object" ? fact.freshness : {};
    const expectedHash = await sha256Json({
      sourceName: fact?.sourceName,
      publicationDate: fact?.publicationDate,
      eventDate: fact?.eventDate,
      claim: fact?.claim,
      sourceLocation: fact?.sourceLocation,
      retrievedAtUtc: fact?.retrievedAtUtc,
      content: fact?.content,
    });
    const content = typeof fact?.content === "string" ? fact.content : "";
    const retrievedAt = typeof fact?.retrievedAtUtc === "string" ? Date.parse(fact.retrievedAtUtc) : NaN;
    const expiresAt = typeof freshness.expiresAt === "string" ? Date.parse(freshness.expiresAt) : NaN;
    const checks = {
      taskIdMatches: fact?.taskId === expectedTaskId,
      accountableAgentIsDataScout: fact?.agentId === "data-scout",
      missionIdMatches: fact?.missionId === target.missionId,
      eventDateIsExplicitlyNull: fact?.eventDate === null,
      contentIsNonEmpty: content.trim().length > 0,
      sourceUrlIsAllowlisted: isApprovedFinanceOrNewsSourceUrl(fact?.sourceLocation),
      retrievalTimestampIsUtc: typeof fact?.retrievedAtUtc === "string"
        && fact.retrievedAtUtc.endsWith("Z") && Number.isFinite(retrievedAt),
      evidenceIsFresh: freshness.status === "fresh"
        && Number.isFinite(expiresAt) && expiresAt > Date.now(),
      contentHashMatchesPersistedFields: fact?.contentSha256 === expectedHash,
      retrievalModeMarkerPresent: content.includes("Retrieval mode: data_scout_public_news_search"),
      eventDatePolicyMarkerPresent: content.includes("Event date: not supplied; not inferred."),
      claimTruthMarkerPresent: content.includes("Claim truth: not assessed."),
      publisherAuthenticityMarkerPresent: content.includes("Publisher authenticity: not authenticated."),
    };
    return { valid: Object.values(checks).every(Boolean), checks };
  };
  const idsMatch = (left, right) => {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    const a = [...left].filter(value => typeof value === "string").sort();
    const b = [...right].filter(value => typeof value === "string").sort();
    return a.length > 0 && new Set(a).size === a.length
      && a.length === b.length && a.every((value, index) => value === b[index]);
  };

  let expectedSourceTaskId = null;
  let expectedReceipt = null;
  let expectedSourceOutput = null;
  let expectedSourceArtifact = null;
  let expectedSourceRun = null;
  let expectedFacts = [];

  if (isDataScoutNews) {
    expectedSourceTaskId = target.taskId;
    const parentTask = typeof target.parentTaskId === "string"
      ? taskRows.find(item => item.taskId === target.parentTaskId && item.missionId === target.missionId) ?? null
      : null;
    const parentInput = parentTask?.input && typeof parentTask.input === "object" ? parentTask.input : {};
    const toolArguments = targetOutput.toolArguments && typeof targetOutput.toolArguments === "object"
      ? targetOutput.toolArguments
      : null;
    const toolResultEvidence = Array.isArray(toolOutput.evidence) ? toolOutput.evidence : [];
    const sourceRunMatches = runRows.filter(item =>
      item.taskId === target.taskId && item.missionId === target.missionId
        && item.agentId === "data-scout" && item.status === "completed"
        && item.runId === targetRun?.runId && item.finishedAt === target.completedAt);
    const matchingInvocationHashes = toolArguments
      ? { inputHash: await sha256Json(toolArguments), outputHash: await sha256Json(toolOutput) }
      : null;
    const searchInvocations = invocations.filter(item =>
      item.taskId === target.taskId && item.missionId === target.missionId
        && item.agentId === "data-scout" && item.runId === targetRun?.runId
        && item.toolId === "public-web-search" && item.status === "succeeded"
        && matchingInvocationHashes
        && item.inputHash === matchingInvocationHashes.inputHash
        && item.outputHash === matchingInvocationHashes.outputHash);
    result.dataScoutNewsIntegrityPass = Boolean(
      parentTask
        && parentTask.agentId === "ux-intelligence"
        && parentTask.taskType === "news_research"
        && parentTask.requestedByAgentId === "commander"
        && ["running", "waiting_children"].includes(String(parentTask.status))
        && parentInput.requestType === "public_news_search"
        && typeof parentInput.autoDispatch === "boolean"
        && typeof parentInput.query === "string"
        && parentInput.query === targetInput.query
        && (parentInput.limit === undefined ? 3 : parentInput.limit) === (targetInput.limit === undefined ? 3 : targetInput.limit)
        && targetInput.targetAgentId === "data-scout"
        && targetInput.autoDispatch === parentInput.autoDispatch
        && targetOutput.toolId === "public-web-search"
        && toolOutput.retrievalMode === "data_scout_public_news_search"
        && toolOutput.eventDatePolicy === "not_inferred"
        && toolOutput.claimTruthStatus === "not_assessed"
        && toolOutput.publisherAuthenticityStatus === "not_authenticated"
        && toolOutput.independentCorroborationPerformed === false
        && toolArguments
        && toolArguments.query === targetInput.query
        && (toolArguments.requestedResultLimit === (targetInput.limit === undefined ? 3 : targetInput.limit))
        && sourceIds.length > 0 && sourceIds.length <= 3
        && idsMatch(sourceIds, toolResultEvidence.map(item => item.factId))
        && sourceRunMatches.length === 1
        && searchInvocations.length === 1);
  } else {
    expectedSourceTaskId = typeof toolOutput.dataScoutTaskId === "string" ? toolOutput.dataScoutTaskId : null;
    const child = expectedSourceTaskId
      ? taskRows.find(item =>
        item.taskId === expectedSourceTaskId && item.missionId === target.missionId
          && item.parentTaskId === target.taskId
          && item.agentId === "data-scout" && item.taskType === "finance_research") ?? null
      : null;
    const childInput = child?.input && typeof child.input === "object" ? child.input : {};
    const sourceArtifacts = artifactRows.filter(item =>
      item.taskId === expectedSourceTaskId && item.missionId === target.missionId);
    expectedSourceArtifact = sourceArtifacts.length === 1 ? sourceArtifacts[0] : null;
    expectedSourceOutput = expectedSourceArtifact?.content && typeof expectedSourceArtifact.content === "object"
      ? expectedSourceArtifact.content
      : null;
    const evidenceIds = Array.isArray(expectedSourceOutput?.evidenceFactIds)
      ? expectedSourceOutput.evidenceFactIds.filter(value => typeof value === "string")
      : [];
    const childRunMatches = runRows.filter(item =>
      item.taskId === expectedSourceTaskId && item.missionId === target.missionId
        && item.agentId === "data-scout" && item.status === "completed"
        && item.finishedAt === child?.completedAt);
    expectedSourceRun = childRunMatches.length === 1 ? childRunMatches[0] : null;
    const sourceToolArguments = expectedSourceOutput?.toolArguments;
    const sourceToolOutput = expectedSourceOutput?.toolOutput;
    const sourceInvocationHashes = sourceToolArguments && sourceToolOutput
      ? { inputHash: await sha256Json(sourceToolArguments), outputHash: await sha256Json(sourceToolOutput) }
      : null;
    const sourceInvocations = invocations.filter(item =>
      item.taskId === expectedSourceTaskId && item.missionId === target.missionId
        && item.agentId === "data-scout" && item.runId === expectedSourceRun?.runId
        && item.toolId === "public-web-search" && item.status === "succeeded"
        && sourceInvocationHashes
        && item.inputHash === sourceInvocationHashes.inputHash
        && item.outputHash === sourceInvocationHashes.outputHash);
    const sourceRunArtifactsMatch = Boolean(
      child
        && child.status === "completed" && child.verificationStatus === "passed"
        && childInput.requestType === "owner_public_news_research"
        && childInput.targetAgentId === "data-scout"
        && childInput.autoDispatch === targetInput.autoDispatch
        && childInput.query === targetInput.query
        && (childInput.limit === undefined ? 3 : childInput.limit) === (targetInput.limit === undefined ? 3 : targetInput.limit)
        && expectedSourceArtifact
        && expectedSourceArtifact.createdAt === child.completedAt
        && expectedSourceArtifact.contentHash === child.outputHash
        && expectedSourceArtifact.contentHash === await sha256Json(expectedSourceArtifact.content)
        && expectedSourceOutput?.taskId === expectedSourceTaskId
        && expectedSourceOutput?.toolId === "public-web-search"
        && sourceToolOutput?.retrievalMode === "data_scout_public_news_search"
        && expectedSourceRun
        && sourceInvocations.length === 1
        && idsMatch(sourceIds, expectedSourceOutput.evidenceFactIds));
    const childReceipts = receipts.filter(item =>
      item.taskId === expectedSourceTaskId && item.missionId === target.missionId
        && item.reviewerAgentId === "risk-auditor" && item.passed === true && item.critical === false);
    expectedReceipt = childReceipts.length === 1 ? childReceipts[0] : null;
    const reviewerTask = expectedReceipt
      ? taskRows.find(item => item.taskId === expectedReceipt.reviewerTaskId && item.missionId === target.missionId)
      : null;
    const reviewerRun = expectedReceipt
      ? runRows.find(item => item.runId === expectedReceipt.reviewerRunId
        && item.taskId === expectedReceipt.reviewerTaskId
        && item.missionId === target.missionId
        && item.agentId === "risk-auditor"
        && item.status === "completed" && item.finishedAt === reviewerTask?.completedAt)
      : null;
    const reviewerArtifacts = reviewerTask
      ? artifactRows.filter(item => item.taskId === reviewerTask.taskId && item.missionId === target.missionId)
      : [];
    const reviewerArtifact = reviewerArtifacts.length === 1 ? reviewerArtifacts[0] : null;
    const reviewerInvocation = expectedReceipt
      ? invocations.filter(item =>
        item.invocationId === expectedReceipt.reviewerInvocationId
          && item.taskId === expectedReceipt.reviewerTaskId && item.missionId === target.missionId
          && item.agentId === "risk-auditor" && item.runId === expectedReceipt.reviewerRunId
          && item.toolId === "evidence-validator" && item.status === "succeeded"
          && item.inputHash === expectedReceipt.reviewerInputHash
          && item.outputHash === expectedReceipt.reviewerOutputHash)
      : [];
    const checks = expectedReceipt?.checks && typeof expectedReceipt.checks === "object"
      ? Object.values(expectedReceipt.checks).every(value => value === true)
      : false;
    const reviewerTaskInput = reviewerTask?.input && typeof reviewerTask.input === "object"
      ? reviewerTask.input
      : {};
    const reviewerArtifactContent = reviewerArtifact?.content && typeof reviewerArtifact.content === "object"
      ? reviewerArtifact.content
      : {};
    const receiptIsExact = Boolean(
      expectedReceipt
        && expectedReceipt.targetRunId === expectedSourceRun?.runId
        && expectedReceipt.targetArtifactId === expectedSourceArtifact?.artifactId
        && expectedReceipt.targetArtifactHash === expectedSourceArtifact?.contentHash
        && expectedReceipt.reviewerToolId === "evidence-validator"
        && checks
        && reviewerTask?.agentId === "risk-auditor"
        && reviewerTask.taskType === "risk_review"
        && reviewerTask.status === "completed"
        && (reviewerTask.input && typeof reviewerTask.input === "object"
          ? reviewerTaskInput.targetTaskId === expectedSourceTaskId : false)
        && reviewerRun
        && reviewerArtifact?.contentHash === expectedReceipt.reviewerOutputHash
        && reviewerArtifact.contentHash === reviewerTask.outputHash
        && reviewerArtifact.createdAt === reviewerTask.completedAt
        && reviewerArtifact.contentHash === await sha256Json(reviewerArtifact.content)
        && reviewerArtifactContent.verificationId === expectedReceipt.verificationId
        && reviewerArtifactContent.targetTaskId === expectedSourceTaskId
        && reviewerArtifactContent.passed === true
        && reviewerArtifactContent.critical === false
        && reviewerInvocation.length === 1);
    const parentToolSourceIds = Array.isArray(toolOutput.sourceFactIds)
      ? toolOutput.sourceFactIds.filter(value => typeof value === "string") : [];
    result.uxVerifiedDataScoutLineageDiagnostics = {
      childFound: Boolean(child),
      childParentMatches: child?.parentTaskId === target.taskId,
      childAgentAndTaskTypeMatch: child?.agentId === "data-scout" && child?.taskType === "finance_research",
      childCompletedAndRiskPassed: child?.status === "completed" && child?.verificationStatus === "passed",
      childRequestTypeMatches: childInput.requestType === "owner_public_news_research",
      childTargetAgentMatches: childInput.targetAgentId === "data-scout",
      childAutoDispatchMatchesParent: childInput.autoDispatch === targetInput.autoDispatch,
      childQueryMatchesParent: childInput.query === targetInput.query,
      childLimitMatchesParent: (childInput.limit === undefined ? 3 : childInput.limit) === (targetInput.limit === undefined ? 3 : targetInput.limit),
      sourceArtifactIsUnique: sourceArtifacts.length === 1,
      sourceArtifactCreatedAtMatchesChild: expectedSourceArtifact?.createdAt === child?.completedAt,
      sourceArtifactHashMatchesChild: expectedSourceArtifact?.contentHash === child?.outputHash,
      sourceArtifactContentHashMatches: Boolean(expectedSourceArtifact)
        && expectedSourceArtifact.contentHash === await sha256Json(expectedSourceArtifact.content),
      sourceOutputTaskIdMatches: expectedSourceOutput?.taskId === expectedSourceTaskId,
      sourceOutputToolMatches: expectedSourceOutput?.toolId === "public-web-search",
      sourceRetrievalModeMatches: sourceToolOutput?.retrievalMode === "data_scout_public_news_search",
      sourceRunIsUnique: childRunMatches.length === 1,
      sourceRunIsBoundToCompletedChild: Boolean(expectedSourceRun),
      sourceSearchInvocationIsUnique: sourceInvocations.length === 1,
      sourceEvidenceIdsMatchParentOutput: idsMatch(sourceIds, evidenceIds),
      riskReceiptIsUnique: childReceipts.length === 1,
      riskReceiptTargetsSourceRun: expectedReceipt?.targetRunId === expectedSourceRun?.runId,
      riskReceiptTargetsSourceArtifact: expectedReceipt?.targetArtifactId === expectedSourceArtifact?.artifactId,
      riskReceiptArtifactHashMatches: expectedReceipt?.targetArtifactHash === expectedSourceArtifact?.contentHash,
      riskReceiptChecksAllPass: checks,
      reviewerTaskIsExact: reviewerTask?.agentId === "risk-auditor"
        && reviewerTask.taskType === "risk_review" && reviewerTask.status === "completed"
        && reviewerTaskInput.targetTaskId === expectedSourceTaskId,
      reviewerRunIsExact: Boolean(reviewerRun),
      reviewerArtifactIsUnique: reviewerArtifacts.length === 1,
      reviewerArtifactHashMatches: Boolean(reviewerArtifact)
        && reviewerArtifact.contentHash === expectedReceipt?.reviewerOutputHash
        && reviewerArtifact.contentHash === reviewerTask?.outputHash,
      reviewerArtifactContentHashMatches: Boolean(reviewerArtifact)
        && reviewerArtifact.contentHash === await sha256Json(reviewerArtifact.content),
      reviewerArtifactReceiptMatches: reviewerArtifactContent.verificationId === expectedReceipt?.verificationId
        && reviewerArtifactContent.targetTaskId === expectedSourceTaskId
        && reviewerArtifactContent.passed === true && reviewerArtifactContent.critical === false,
      reviewerInvocationIsUnique: reviewerInvocation.length === 1,
      parentToolIsReady: toolOutput.status === "ready",
      parentToolRetrievalModeMatches: toolOutput.retrievalMode === "risk_reviewed_data_scout",
      parentToolSourceTaskMatches: toolOutput.dataScoutTaskId === expectedSourceTaskId,
      parentToolSourceArtifactHashMatches: toolOutput.dataScoutArtifactHash === expectedSourceArtifact?.contentHash,
      parentToolRiskReceiptMatches: toolOutput.riskVerificationId === expectedReceipt?.verificationId,
      parentToolRiskReviewerTaskMatches: toolOutput.riskReviewerTaskId === reviewerTask?.taskId,
      parentToolCaptureBoundaryMatches: toolOutput.independentCorroborationPerformed === false
        && toolOutput.eventDatePolicy === "not_inferred"
        && toolOutput.claimTruthStatus === "not_assessed"
        && toolOutput.publisherAuthenticityStatus === "not_authenticated",
      parentToolEvidenceIdsMatchChild: idsMatch(parentToolSourceIds, evidenceIds),
      parentOutputEvidenceIdsMatchChild: idsMatch(sourceIds, evidenceIds),
      evidenceFactCount: evidenceIds.length,
      sourceOutputFactCount: sourceIds.length,
      parentToolFactCount: parentToolSourceIds.length,
      childReceiptCount: childReceipts.length,
      sourceArtifactCount: sourceArtifacts.length,
      reviewerArtifactCount: reviewerArtifacts.length,
    };
    result.uxVerifiedDataScoutLineagePass = Boolean(
      sourceRunArtifactsMatch && receiptIsExact
        && toolOutput.status === "ready"
        && toolOutput.retrievalMode === "risk_reviewed_data_scout"
        && toolOutput.dataScoutTaskId === expectedSourceTaskId
        && toolOutput.dataScoutArtifactHash === expectedSourceArtifact?.contentHash
        && toolOutput.riskVerificationId === expectedReceipt?.verificationId
        && toolOutput.riskReviewerTaskId === reviewerTask?.taskId
        && toolOutput.independentCorroborationPerformed === false
        && toolOutput.eventDatePolicy === "not_inferred"
        && toolOutput.claimTruthStatus === "not_assessed"
        && toolOutput.publisherAuthenticityStatus === "not_authenticated"
        && idsMatch(parentToolSourceIds, evidenceIds)
        && idsMatch(sourceIds, evidenceIds));
    const expectedFacts = evidence.filter(item => evidenceIds.includes(String(item.factId)));
    result.newsEvidenceOwnershipPass = Boolean(result.uxVerifiedDataScoutLineagePass
      && expectedFacts.length === evidenceIds.length
      && expectedFacts.every(item => item.taskId === expectedSourceTaskId && item.agentId === "data-scout"));
    result.newsSearchCaptureBoundaryPass = result.uxVerifiedDataScoutLineagePass;
  }

  if (isDataScoutNews) {
    expectedFacts = evidence.filter(item => sourceIds.includes(String(item.factId)));
    if (expectedFacts.length !== sourceIds.length) result.dataScoutNewsIntegrityPass = false;
    if (!expectedFacts.every(item => item.taskId === target.taskId && item.agentId === "data-scout")) {
      result.newsEvidenceOwnershipPass = false;
      result.dataScoutNewsIntegrityPass = false;
    }
  } else {
    expectedFacts = evidence.filter(item => sourceIds.includes(String(item.factId)));
    if (expectedFacts.length !== sourceIds.length) result.newsEvidenceOwnershipPass = false;
  }
  for (const fact of expectedFacts) {
    const diagnostic = await inspectNewsFact(fact, expectedSourceTaskId ?? target.taskId);
    result.newsEvidenceDiagnostics.push({
      factId: typeof fact?.factId === "string" ? fact.factId : null,
      checks: diagnostic.checks,
    });
    if (!diagnostic.valid) {
      result.newsEvidenceContentHashesMatch = false;
      result.newsSearchCaptureBoundaryPass = false;
      if (isDataScoutNews) result.dataScoutNewsIntegrityPass = false;
    }
  }
  if (isDataScoutNews) {
    result.newsEvidenceOwnershipPass = result.dataScoutNewsIntegrityPass;
    result.newsSearchCaptureBoundaryPass = result.dataScoutNewsIntegrityPass;
  }
  return result;
}
