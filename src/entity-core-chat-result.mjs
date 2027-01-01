const MAX_ANSWER_CHARS = 16_000;
const MAX_SOURCES = 8;
const MAX_EVIDENCE_REFS = 32;
const MAX_LIMITATIONS = 8;

const PUBLIC_RESEARCH_LIMITATION =
  "Risk Auditor validated source metadata and report integrity only; underlying publisher claims remain unverified.";

function requiredText(value, field, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

function optionalText(value, field, max) {
  if (value === null || value === undefined || value === "") return null;
  return requiredText(value, field, max);
}

function normalizeHttpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function normalizeTimestamp(value, field, optional = false) {
  if (optional && (value === null || value === undefined || value === "")) return null;
  const explicitZone = typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  if (!explicitZone || value.length > 80 || !Number.isFinite(Date.parse(value))) {
    throw new TypeError(field + " must be an ISO timestamp with an explicit timezone.");
  }
  return new Date(value).toISOString();
}

function normalizeSource(source, index) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new TypeError("Public research source " + (index + 1) + " is malformed.");
  }
  const url = normalizeHttpsUrl(source.url);
  if (!url) throw new TypeError("Public research source URLs must be safe HTTPS URLs.");
  return Object.freeze({
    title: requiredText(source.title, "Source title", 220),
    url,
    publishedAt: optionalText(source.publishedAt, "Source publication date", 100),
    retrievedAt: normalizeTimestamp(source.retrievedAt, "Source retrieval timestamp"),
    pageRetrievedAt: normalizeTimestamp(source.pageRetrievedAt, "Page retrieval timestamp", true),
    pageStatus: source.pageStatus === "retrieved-unverified" || source.pageStatus === "search-snippet-only"
      ? source.pageStatus
      : "unknown",
  });
}

/**
 * Build a versioned, persistence-safe result envelope after the public-research
 * publication gate has confirmed the exact Risk Auditor verification receipts.
 *
 * This contract records the scope of verification honestly: metadata and report
 * integrity may pass while the truth of source claims remains unverified.
 */
export function createEntityCorePublicResearchChatResult(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Public research result input must be an object.");
  }
  if (input.riskAuditPassed !== true || input.reportIntegrityPassed !== true) {
    throw new Error("A public research chat result requires persisted passing Risk Auditor checks.");
  }

  const answer = requiredText(input.answer, "Public research answer", MAX_ANSWER_CHARS);
  const taskId = requiredText(input.taskId, "Task ID", 180);
  const synthesisMode = input.synthesisMode === "retrieval-only" || input.synthesisMode === "local-model"
    ? input.synthesisMode
    : null;
  if (!synthesisMode) throw new TypeError("Public research synthesis mode is unsupported.");

  if (input.sources !== undefined && !Array.isArray(input.sources)) {
    throw new TypeError("Public research sources must be an array.");
  }
  const rawSources = Array.isArray(input.sources) ? input.sources : [];
  if (rawSources.length > MAX_SOURCES) {
    throw new RangeError("Public research result exceeds the accepted source limit.");
  }
  const sources = rawSources.map(normalizeSource);
  if (input.evidenceRefs !== undefined && !Array.isArray(input.evidenceRefs)) {
    throw new TypeError("Public research evidence references must be an array.");
  }
  const rawEvidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs : [];
  if (rawEvidenceRefs.length > MAX_EVIDENCE_REFS) {
    throw new RangeError("Public research result exceeds the evidence-reference limit.");
  }
  const evidenceRefs = rawEvidenceRefs.map((item, index) =>
    requiredText(item, "Evidence reference " + (index + 1), 180));

  const warning = optionalText(input.warning, "Research warning", 1_000);
  const searchRetrievedAt = normalizeTimestamp(
    input.searchRetrievedAt,
    "Search retrieval timestamp",
    true,
  );
  const completedAt = normalizeTimestamp(
    input.completedAt ?? new Date().toISOString(),
    "Result completion timestamp",
  );
  const modelId = optionalText(input.modelId, "Model ID", 180);

  const providerUnavailable = sources.length === 0
    && /public research unavailable|search service unavailable|timed out after/i.test(warning ?? "");
  const sourceStatus = sources.length > 0
    ? "accepted"
    : providerUnavailable
      ? "unavailable"
      : "no_usable_sources";
  const evidenceStatus = sources.length > 0
    ? "metadata_reviewed_claims_unverified"
    : providerUnavailable
      ? "unavailable"
      : "none";
  const degradedMode = providerUnavailable
    ? "provider_unavailable"
    : sources.length === 0
      ? "no_usable_sources"
      : synthesisMode === "retrieval-only"
        ? "retrieval_only"
        : "none";

  const limitations = [PUBLIC_RESEARCH_LIMITATION];
  if (sources.some((source) => source.pageStatus === "search-snippet-only")) {
    limitations.push("At least one accepted lead has search-snippet metadata only; its original page was not captured.");
  }
  if (warning) limitations.push(warning);
  if (degradedMode === "retrieval_only") {
    limitations.push("No generative model was loaded; the answer is a deterministic retrieval digest.");
  } else if (degradedMode === "provider_unavailable") {
    limitations.push("The public search service was unavailable; no source leads were retrieved.");
  } else if (degradedMode === "no_usable_sources") {
    limitations.push("No usable public source leads passed the available metadata checks.");
  }
  const uniqueLimitations = [...new Set(limitations)].slice(0, MAX_LIMITATIONS);

  return Object.freeze({
    schemaVersion: 1,
    capabilityId: "general.public-web-research",
    answer,
    taskRef: Object.freeze({ taskId }),
    completedAt,
    synthesis: Object.freeze({ mode: synthesisMode, modelId }),
    sourceStatus,
    sources: Object.freeze(sources),
    timestamps: Object.freeze({
      searchRetrievedAt,
      sourceRetrievedAt: Object.freeze(sources.map((source) => source.retrievedAt)),
      pageRetrievedAt: Object.freeze(sources.flatMap((source) => source.pageRetrievedAt ? [source.pageRetrievedAt] : [])),
    }),
    evidence: Object.freeze({
      status: evidenceStatus,
      refs: Object.freeze(evidenceRefs),
      verification: Object.freeze({
        status: "passed",
        scope: "source_metadata_and_report_integrity_only",
        reviewerAgentId: "risk-auditor",
        sourceClaimsIndependentlyVerified: false,
      }),
    }),
    degradedMode,
    limitations: Object.freeze(uniqueLimitations),
  });
}


/** Validate a persisted public-research envelope and bind it to its chat task. */
export function isEntityCorePublicResearchChatResult(value, expectedTaskId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  try {
    if (value.schemaVersion !== 1
      || value.capabilityId !== "general.public-web-research"
      || typeof value.answer !== "string" || !value.answer.trim() || value.answer.length > MAX_ANSWER_CHARS
      || !value.taskRef || typeof value.taskRef !== "object" || Array.isArray(value.taskRef)
      || typeof value.taskRef.taskId !== "string" || !value.taskRef.taskId.trim()
      || value.taskRef.taskId.length > 180
      || typeof expectedTaskId !== "string" || expectedTaskId !== value.taskRef.taskId
      || !["local-model", "retrieval-only"].includes(value.synthesis?.mode)
      || !(value.synthesis.modelId === null
        || (typeof value.synthesis.modelId === "string" && value.synthesis.modelId.length <= 180))
      || !Array.isArray(value.sources) || value.sources.length > MAX_SOURCES
      || !value.timestamps || typeof value.timestamps !== "object"
      || !Array.isArray(value.timestamps.sourceRetrievedAt)
      || !Array.isArray(value.timestamps.pageRetrievedAt)
      || !value.evidence || typeof value.evidence !== "object"
      || !Array.isArray(value.evidence.refs) || value.evidence.refs.length > MAX_EVIDENCE_REFS
      || !value.evidence.refs.every((ref) => typeof ref === "string" && ref.trim() && ref.length <= 180)
      || !value.evidence.verification || typeof value.evidence.verification !== "object"
      || value.evidence.verification.status !== "passed"
      || value.evidence.verification.scope !== "source_metadata_and_report_integrity_only"
      || value.evidence.verification.reviewerAgentId !== "risk-auditor"
      || value.evidence.verification.sourceClaimsIndependentlyVerified !== false
      || !Array.isArray(value.limitations) || value.limitations.length > MAX_LIMITATIONS
      || !value.limitations.every((item) => typeof item === "string" && item.trim() && item.length <= 1_000)) {
      return false;
    }
    normalizeTimestamp(value.completedAt, "Result completion timestamp");
    const searchRetrievedAt = normalizeTimestamp(value.timestamps.searchRetrievedAt, "Search retrieval timestamp", true);
    const sources = value.sources.map(normalizeSource);
    if (JSON.stringify(value.timestamps.sourceRetrievedAt)
      !== JSON.stringify(sources.map((source) => source.retrievedAt))) return false;
    if (JSON.stringify(value.timestamps.pageRetrievedAt)
      !== JSON.stringify(sources.flatMap((source) => source.pageRetrievedAt ? [source.pageRetrievedAt] : []))) return false;
    if (value.sourceStatus === "accepted" && sources.length > 0) {
      const expectedDegraded = value.synthesis.mode === "retrieval-only" ? "retrieval_only" : "none";
      return value.evidence.status === "metadata_reviewed_claims_unverified"
        && value.degradedMode === expectedDegraded
        && Boolean(searchRetrievedAt);
    }
    if (value.sourceStatus === "unavailable" && sources.length === 0) {
      return value.evidence.status === "unavailable"
        && value.degradedMode === "provider_unavailable"
        && searchRetrievedAt === null;
    }
    if (value.sourceStatus === "no_usable_sources" && sources.length === 0) {
      return value.evidence.status === "none"
        && value.degradedMode === "no_usable_sources";
    }
    return false;
  } catch {
    return false;
  }
}
