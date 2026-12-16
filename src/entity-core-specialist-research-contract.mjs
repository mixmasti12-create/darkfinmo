const MAX_SPECIALIST_RESEARCH_SOURCES = 4;
const MAX_SPECIALIST_RESEARCH_TOOL_RECEIPTS = 4;
const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/;

function isPlainObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function cleanText(value, field, maximum) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > maximum) {
    throw new Error(field + " must contain 1 to " + maximum + " characters.");
  }
  return result;
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Keep only bounded public-source metadata and short excerpts in the
 * specialist deliverable. The full page body is never copied to the receipt.
 */
export function normalizeEntityCoreSpecialistResearchSources(value) {
  if (!Array.isArray(value)) {
    return { sources: [], invalidCount: 1 };
  }
  const sources = [];
  const seen = new Set();
  let invalidCount = Math.max(0, value.length - MAX_SPECIALIST_RESEARCH_SOURCES);
  for (const item of value.slice(0, MAX_SPECIALIST_RESEARCH_SOURCES)) {
    if (!isPlainObject(item)) {
      invalidCount += 1;
      continue;
    }
    const url = safeHttpsUrl(item.url);
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 180) : "";
    const retrievedAt = typeof item.retrievedAt === "string" && Number.isFinite(Date.parse(item.retrievedAt))
      ? new Date(item.retrievedAt).toISOString() : null;
    if (!url || !title || !retrievedAt || seen.has(url)) {
      invalidCount += 1;
      continue;
    }
    seen.add(url);
    const publishedAt = typeof item.publishedAt === "string" ? item.publishedAt.slice(0, 100) : null;
    const pageRetrievedAt = typeof item.pageRetrievedAt === "string" && Number.isFinite(Date.parse(item.pageRetrievedAt))
      ? new Date(item.pageRetrievedAt).toISOString() : null;
    const pageTitle = typeof item.pageTitle === "string" ? item.pageTitle.slice(0, 180) : null;
    const pageExcerpt = typeof item.pageExcerpt === "string" ? item.pageExcerpt.slice(0, 420) : null;
    const pageStatus = item.pageStatus === "retrieved-unverified" ? "retrieved-unverified" : "search-snippet-only";
    sources.push({
      title,
      url,
      snippet: typeof item.snippet === "string" ? item.snippet.slice(0, 360) : "",
      publishedAt,
      retrievedAt,
      pageTitle,
      pageRetrievedAt,
      pageExcerpt,
      pageStatus,
    });
  }
  return { sources, invalidCount };
}

/**
 * Deterministic receipt-integrity checks only. These checks do not assess
 * claim truth, source independence, or the quality of the research itself.
 */
export function reviewEntityCoreSpecialistResearchMetadata(input = {}) {
  if (!isPlainObject(input)) throw new TypeError("Specialist research review input must be an object.");
  const sources = input.sources;
  const toolResults = input.toolResults;
  const receiptIds = input.toolInvocationReceiptIds;
  const normalized = normalizeEntityCoreSpecialistResearchSources(sources);
  const invalidSourceCount = input.invalidSourceCount === undefined
    ? normalized.invalidCount
    : input.invalidSourceCount;
  const sourceRowsComplete = Number.isSafeInteger(invalidSourceCount) && invalidSourceCount === 0;
  const resultReceiptIds = Array.isArray(toolResults)
    ? toolResults.map((item) => item?.invocationReceiptId) : [];
  const toolOutputSources = Array.isArray(toolResults)
    ? toolResults.flatMap((item) => Array.isArray(item?.output?.sources) ? item.output.sources : []) : [];
  const receiptsValid = Array.isArray(receiptIds)
    && receiptIds.length >= 1
    && receiptIds.length <= MAX_SPECIALIST_RESEARCH_TOOL_RECEIPTS
    && receiptIds.every((id) => typeof id === "string" && id.trim())
    && new Set(receiptIds).size === receiptIds.length
    && resultReceiptIds.length === receiptIds.length
    && resultReceiptIds.every((id, index) => id === receiptIds[index]);
  const toolOutputMatchesDeliverable = toolOutputSources.length === normalized.sources.length
    && toolOutputSources.every((item, index) =>
      safeHttpsUrl(item?.url) === normalized.sources[index]?.url
      && item?.title === normalized.sources[index]?.title);
  const sourceCountValid = normalized.sources.length >= 1
    && normalized.sources.length <= MAX_SPECIALIST_RESEARCH_SOURCES
    && normalized.invalidCount === 0;
  const urlsValid = normalized.sources.length === (Array.isArray(sources) ? sources.length : -1)
    && normalized.sources.every((source) => Boolean(safeHttpsUrl(source.url)));
  const timestampsValid = normalized.sources.every((source) =>
    Number.isFinite(Date.parse(source.retrievedAt))
    && (!source.pageRetrievedAt || Number.isFinite(Date.parse(source.pageRetrievedAt))));
  const uniqueUrls = new Set(normalized.sources.map((source) => source.url)).size === normalized.sources.length;
  const checks = [
    { checkId: "source_count_bounded", status: sourceCountValid ? "passed" : "failed" },
    { checkId: "source_rows_complete", status: sourceRowsComplete ? "passed" : "failed" },
    { checkId: "source_urls_https", status: urlsValid ? "passed" : "failed" },
    { checkId: "retrieval_timestamps_valid", status: timestampsValid ? "passed" : "failed" },
    { checkId: "source_urls_unique", status: uniqueUrls ? "passed" : "failed" },
    { checkId: "tool_receipt_lineage_complete", status: receiptsValid ? "passed" : "failed" },
    { checkId: "tool_output_matches_deliverable", status: toolOutputMatchesDeliverable ? "passed" : "failed" },
  ];
  const passed = checks.every((item) => item.status === "passed");
  return {
    status: passed ? "passed" : "failed",
    passed,
    checks,
    summary: passed
      ? "Deterministic source-metadata and tool-receipt integrity checks passed. Source claims remain unverified; the canonical Risk Auditor source review is still required."
      : "Specialist source metadata or tool-receipt lineage failed deterministic integrity checks. No source claims were accepted as true.",
  };
}
