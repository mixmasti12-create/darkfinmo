function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value, field, maximum = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new Error("UX news consumption blocked: " + field + " is missing or invalid.");
  }
  return value.trim();
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256(value) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("UX news consumption blocked: Web Crypto is unavailable.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function exactOne(values, label) {
  if (values.length !== 1) {
    throw new Error("UX news consumption blocked: expected exactly one " + label + "; found " + values.length + ".");
  }
  return values[0];
}

function sameStringSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 || left.length !== right.length) return false;
  const a = left.filter((value) => typeof value === "string").sort();
  const b = right.filter((value) => typeof value === "string").sort();
  return a.length === left.length && b.length === right.length
    && new Set(a).size === a.length && new Set(b).size === b.length
    && a.every((value, index) => value === b[index]);
}

function safeSourceUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Builds a bounded UX Intelligence consumption manifest from the exact
 * Data Scout and Risk Auditor step outputs already persisted for this
 * Entity Core task. It does not fetch sources or assert claim truth.
 *
 * This is a same-task handoff guard. It deliberately does not claim to be
 * the separate parent/child-task workflow used by the other Agent OS runtime.
 */
export async function createEntityCoreVerifiedNewsConsumption({
  task,
  accountId = null,
  priorOutputs = [],
  verifications = [],
  toolInvocations = [],
  acceptedSources = [],
  evidenceRefs = [],
} = {}) {
  if (!isRecord(task)) throw new Error("UX news consumption blocked: the Entity Core task is missing.");
  const taskId = requiredText(task.taskId, "task ID", 120);
  const traceId = requiredText(task.traceId, "trace ID", 120);
  const executionRunId = requiredText(task.executionRunId, "execution-run ID", 180);
  if (task.capabilityId !== "finance-news.direct-research") {
    throw new Error("UX news consumption blocked: the task is outside Finance & News direct research.");
  }
  const normalizedAccountId = accountId == null ? null : requiredText(accountId, "account ID", 80).toLowerCase();
  if (!Array.isArray(priorOutputs) || !Array.isArray(verifications) || !Array.isArray(toolInvocations)) {
    throw new Error("UX news consumption blocked: persisted task outputs, verifications and invocation records are required.");
  }
  const scout = exactOne(priorOutputs.filter((item) =>
    item?.stepId === "collect-finance-evidence" && item?.agentId === "data-scout"), "Data Scout evidence step");
  const risk = exactOne(priorOutputs.filter((item) =>
    item?.stepId === "audit-finance-evidence" && item?.agentId === "risk-auditor"), "Risk Auditor source review step");
  const scoutOutput = scout.output;
  const riskOutput = risk.output;
  if (!isRecord(scoutOutput) || !isRecord(riskOutput)) {
    throw new Error("UX news consumption blocked: Data Scout or Risk Auditor returned no structured output.");
  }
  if (riskOutput.taskDisposition !== "completed" || riskOutput.sourceProvenanceStatus !== "passed") {
    throw new Error("UX news consumption blocked: the exact Data Scout source-provenance Risk step did not pass.");
  }

  const scoutReceipt = scoutOutput.entityCoreToolInvocation;
  const riskReceipt = riskOutput.entityCoreToolInvocation;
  if (!isRecord(scoutReceipt) || !isRecord(riskReceipt)
    || typeof scoutReceipt.invocationId !== "string" || !scoutReceipt.invocationId.trim()
    || typeof scoutReceipt.outputHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(scoutReceipt.outputHash)
    || typeof riskReceipt.invocationId !== "string" || !riskReceipt.invocationId.trim()
    || typeof riskReceipt.outputHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(riskReceipt.outputHash)) {
    throw new Error("UX news consumption blocked: exact Data Scout and Risk Auditor invocation receipts are missing.");
  }

  const verification = exactOne(verifications.filter((item) =>
    item?.taskId === taskId
      && item?.traceId === traceId
      && item?.executionRunId === executionRunId
      && (item.accountId ?? null) === normalizedAccountId
      && item?.reviewerAgentId === "risk-auditor"
      && item?.reviewedAgentId === "data-scout"
      && item?.reviewedStepId === "collect-finance-evidence"
      && item?.reviewerStepId === "audit-finance-evidence"
      && item?.reviewScope === "source-provenance"), "invocation-bound Data Scout/Risk verification");
  if (verification.verificationStatus !== "passed"
    || verification.claimsIndependentlyVerified !== false
    || verification.reviewedToolInvocationId !== scoutReceipt.invocationId
    || verification.reviewedToolOutputHash !== scoutReceipt.outputHash
    || verification.reviewerToolInvocationId !== riskReceipt.invocationId
    || verification.reviewerToolOutputHash !== riskReceipt.outputHash) {
    throw new Error("UX news consumption blocked: the persisted Risk receipt does not pass or does not bind both exact invocations.");
  }

  const scoutInvocation = exactOne(toolInvocations.filter((item) =>
    item?.invocationId === scoutReceipt.invocationId
      && item?.taskId === taskId
      && item?.traceId === traceId
      && item?.executionRunId === executionRunId
      && item?.stepId === "collect-finance-evidence"
      && item?.agentId === "data-scout"
      && (item.accountId ?? null) === normalizedAccountId
      && item?.toolId === "entity-core-finance-news"
      && item?.status === "succeeded"
      && item?.resultDisposition === "completed"
      && item?.outputHash === scoutReceipt.outputHash), "successful Data Scout tool invocation");
  const riskInvocation = exactOne(toolInvocations.filter((item) =>
    item?.invocationId === riskReceipt.invocationId
      && item?.taskId === taskId
      && item?.traceId === traceId
      && item?.executionRunId === executionRunId
      && item?.stepId === "audit-finance-evidence"
      && item?.agentId === "risk-auditor"
      && (item.accountId ?? null) === normalizedAccountId
      && item?.toolId === "entity-core-finance-news-risk-audit"
      && item?.status === "succeeded"
      && item?.resultDisposition === "completed"
      && item?.outputHash === riskReceipt.outputHash), "successful Risk Auditor tool invocation");
  if (verification.reviewerToolInvocationId !== riskInvocation.invocationId) {
    throw new Error("UX news consumption blocked: the persisted verification references another Risk Auditor invocation.");
  }

  const reviewedOutputHash = await sha256(stableJson(scoutOutput));
  if (verification.reviewedOutputHash !== reviewedOutputHash) {
    throw new Error("UX news consumption blocked: the Data Scout output no longer matches the exact output reviewed by Risk.");
  }

  if (!Array.isArray(scoutOutput.sources) || scoutOutput.sources.length < 1 || scoutOutput.sources.length > 6) {
    throw new Error("UX news consumption blocked: the Data Scout source manifest is missing or outside the six-source bound.");
  }
  if (!Array.isArray(acceptedSources) || acceptedSources.length < 1 || acceptedSources.length > 6) {
    throw new Error("UX news consumption blocked: Risk accepted no usable news sources.");
  }
  if (!Array.isArray(evidenceRefs) || evidenceRefs.length < 1 || evidenceRefs.length > 40
    || !sameStringSet(evidenceRefs, riskOutput.evidenceRefs)
    || !sameStringSet(evidenceRefs, verification.evidenceRefs)) {
    throw new Error("UX news consumption blocked: accepted evidence references do not match the exact Risk-reviewed evidence set.");
  }

  const scoutUrls = new Set(scoutOutput.sources.map((source) => safeSourceUrl(source?.url)).filter(Boolean));
  const sources = acceptedSources.map((source) => {
    const url = safeSourceUrl(source?.url);
    if (!url || !scoutUrls.has(url)) {
      throw new Error("UX news consumption blocked: a Risk-accepted source is absent from the exact Data Scout manifest.");
    }
    const retrievedAt = typeof source.retrievedAt === "string" ? source.retrievedAt : "";
    if (!retrievedAt.endsWith("Z") || !Number.isFinite(Date.parse(retrievedAt))) {
      throw new Error("UX news consumption blocked: a Risk-accepted source has no explicit UTC retrieval timestamp.");
    }
    return {
      title: typeof source.title === "string" ? source.title.slice(0, 220) : "Untitled source",
      url,
      publicationDate: typeof source.publishedAt === "string" ? source.publishedAt.slice(0, 80) : null,
      retrievedAtUtc: new Date(retrievedAt).toISOString(),
      pageRetrievedAtUtc: typeof source.pageRetrievedAt === "string" && source.pageRetrievedAt.endsWith("Z")
        && Number.isFinite(Date.parse(source.pageRetrievedAt))
        ? new Date(source.pageRetrievedAt).toISOString() : null,
      pageStatus: source.pageStatus === "retrieved-unverified" || source.pageStatus === "search-snippet-only"
        ? source.pageStatus : "not_classified",
    };
  });

  return {
    schemaVersion: 1,
    taskId,
    traceId,
    executionRunId,
    accountId: normalizedAccountId,
    reviewerAgentId: "risk-auditor",
    reviewScope: "source-provenance",
    verificationId: requiredText(verification.verificationId, "Risk verification ID", 200),
    dataScoutStepId: scout.stepId,
    dataScoutInvocationId: scoutInvocation.invocationId,
    dataScoutInvocationOutputHash: scoutInvocation.outputHash,
    riskStepId: risk.stepId,
    riskInvocationId: riskInvocation.invocationId,
    riskInvocationOutputHash: riskInvocation.outputHash,
    evidenceRefs: [...evidenceRefs],
    sourceCount: sources.length,
    sources,
    claimTruthStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    sourceIndependenceStatus: "not_assessed",
    eventDatePolicy: "not_inferred",
    interpretation: "risk_verified_source_capture_integrity_only",
  };
}
