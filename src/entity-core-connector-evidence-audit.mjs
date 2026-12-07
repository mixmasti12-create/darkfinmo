export const CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS = Object.freeze([
  "connector_result_present",
  "connector_provider_matches_expected",
  "connector_context_bounded",
  "connector_read_only_boundary_explicit",
  "connector_sources_bounded",
  "connector_source_urls_https_and_provider_scoped",
  "connector_retrieval_timestamps_valid",
  "connector_source_urls_unique",
  "connector_source_metadata_bounded",
]);

const MAX_CONTEXT_CHARS = 12_000;
const MAX_SOURCES = 6;
const MAX_TITLE_CHARS = 220;
const MAX_SNIPPET_CHARS = 850;

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function safeProviderUrl(value, provider) {
  if (typeof value !== "string" || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    const allowed = provider === "github"
      ? host === "github.com"
      : provider === "render"
        && (host === "dashboard.render.com" || host.endsWith(".onrender.com"));
    return allowed ? url.href : null;
  } catch {
    return null;
  }
}

function validIsoTimestamp(value) {
  if (typeof value !== "string" || value.length > 80) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

/**
 * Verifies the source envelope returned by the selected, authenticated,
 * read-only GitHub or Render connector. It checks provider scope, citation
 * structure and retrieval timestamps; it does not verify code, logs, deploy,
 * repository or service claims.
 */
export function verifyEntityConnectorEvidence(connectorEvidence, expectedProvider) {
  const evidence = object(connectorEvidence);
  const provider = evidence?.provider;
  const context = typeof evidence?.context === "string" ? evidence.context : "";
  const sources = Array.isArray(evidence?.sources) ? evidence.sources : [];
  const providerMatches = (expectedProvider === "github" || expectedProvider === "render")
    && provider === expectedProvider;
  const sourceRows = sources.map(object);
  const validUrls = sourceRows.map((source) =>
    source ? safeProviderUrl(source.url, expectedProvider) : null);
  const validRetrievals = sourceRows.map((source) =>
    source ? validIsoTimestamp(source.retrievedAt) : false);
  const canonicalUrls = validUrls.filter((url) => typeof url === "string");

  const readonlyBoundary = expectedProvider === "github"
    ? context.includes("read-only only")
      && context.includes("No repository write")
      && context.includes("secret access")
    : expectedProvider === "render"
      ? context.includes("read-only only")
        && context.includes("No environment variables, secrets")
        && context.includes("service changes")
      : false;

  const checks = [
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[0], status: evidence?.handled === true ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[1], status: providerMatches ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[2], status: context.length > 0 && context.length <= MAX_CONTEXT_CHARS ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[3], status: readonlyBoundary ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[4], status: sourceRows.length > 0 && sourceRows.length <= MAX_SOURCES && sourceRows.every(Boolean) ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[5], status: validUrls.length > 0 && validUrls.every(Boolean) ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[6], status: validRetrievals.length > 0 && validRetrievals.every(Boolean) ? "passed" : "failed" },
    { checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[7], status: canonicalUrls.length === sourceRows.length && new Set(canonicalUrls).size === canonicalUrls.length ? "passed" : "failed" },
    {
      checkId: CONNECTOR_EVIDENCE_REVIEW_CHECK_IDS[8],
      status: sourceRows.length > 0 && sourceRows.every((source) =>
        typeof source?.title === "string" && source.title.trim().length > 0
          && source.title.length <= MAX_TITLE_CHARS
          && typeof source.snippet === "string" && source.snippet.length <= MAX_SNIPPET_CHARS
          && (source.publishedAt === null || (typeof source.publishedAt === "string" && source.publishedAt.length <= 80)))
        ? "passed" : "failed",
    },
  ];
  const verificationStatus = checks.every((check) => check.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    verificationStatus,
    summary: verificationStatus === "passed"
      ? "Risk Auditor verified the selected connector result's provider scope, read-only boundary, citation URLs, retrieval timestamps and bounded source metadata. Underlying repository and service claims remain unverified."
      : "Risk Auditor rejected the selected connector result because its provider scope, read-only boundary, citation URLs, retrieval timestamps or bounded source metadata did not pass.",
    checks: Object.freeze(checks.map((check) => Object.freeze(check))),
  });
}
