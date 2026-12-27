/**
 * Deterministic structure and provenance checks for general public-research
 * reports. These checks bind the Commander draft to the accepted evidence
 * ledger and source links; they do not establish the truth of publisher claims.
 */
export const PUBLIC_RESEARCH_REPORT_LIMITATIONS =
  "Evidence boundary: Risk Auditor checks source metadata and report integrity only. Source claims remain unverified; missing facts are not inferred.";
const MAX_REPORT_CHARS = 10_000;
const MAX_SOURCES = 8;
function cleanText(value, field, max = 1200) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}
function sameStrings(left, right) {
  return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => value === right[index]);
}
function normalizedHttpsUrl(value) {
  try { const url = new URL(value); return url.protocol === "https:" ? url.href : null; }
  catch { return null; }
}
function validIsoCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function normalizeIsoDateTime(candidate) {
  const match = typeof candidate === "string"
    ? candidate.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/i)
    : null;
  if (!match || match[5] === "-00:00" || !validIsoCalendarDate(match[1])) return null;
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4]);
  const offsetHour = match[7] === undefined ? 0 : Number(match[7]);
  const offsetMinute = match[8] === undefined ? 0 : Number(match[8]);
  if (hour > 23 || minute > 59 || second > 59
    || offsetHour > 14 || offsetMinute > 59
    || (offsetHour === 14 && offsetMinute !== 0)) return null;
  const milliseconds = Date.parse(candidate);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}
function normalizePublicationDate(value) {
  if (value === null || value === undefined || value === "") return { value: null, status: "not_provided" };
  if (typeof value !== "string" || value.length > 80) return { value: null, status: "invalid_or_unsupported" };
  const candidate = value.trim();
  if (!candidate) return { value: null, status: "not_provided" };
  if (validIsoCalendarDate(candidate)) return { value: candidate, status: "available" };
  const normalized = normalizeIsoDateTime(candidate);
  return normalized
    ? { value: normalized, status: "available" }
    : { value: null, status: "invalid_or_unsupported" };
}
function normalizeRetrievalTimestamp(value) {
  if (typeof value !== "string" || value.length > 80) return null;
  return normalizeIsoDateTime(value.trim());
}
function publicationLine(label, value) {
  const normalized = normalizePublicationDate(value);
  if (normalized.status === "available") return label + " (unverified): " + normalized.value;
  if (normalized.status === "invalid_or_unsupported") {
    return label + ": not reported (invalid or unsupported value omitted)";
  }
  return label + ": not reported";
}
/** Build a deterministic retrieval digest when public retrieval succeeds but no local model is loaded. */
export function buildEntityCorePublicResearchRetrievalSummary(input = {}) {
  const query = typeof input.query === "string"
    ? input.query.trim().replace(/\s+/g, " ").slice(0, 400)
    : "";
  if (!query) throw new TypeError("Public research retrieval summary requires the original user query.");
  const sources = Array.isArray(input.sources) ? input.sources : [];
  const retrievedAt = normalizeRetrievalTimestamp(input.retrievedAt);
  if (sources.length > MAX_SOURCES) {
    throw new RangeError("Public research retrieval summaries support at most " + MAX_SOURCES + " accepted source records.");
  }
  const previewText = (value, max) => typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
    : "";
  const lines = [
    "Retrieval-only summary (no generative model was loaded).",
    "Data Scout searched public sources for: " + query,
    sources.length
      ? "Data Scout retrieved " + sources.length + " source lead(s). The previews below are excerpts of retrieved page or search-provider text."
      : "Data Scout did not retrieve any usable public source leads for this request.",
    "This is a deterministic retrieval digest, not a model-generated factual synthesis. Source previews are unverified; they do not establish claim truth, publisher authenticity, independent corroboration, completeness or timeliness.",
  ];
  if (!sources.length && retrievedAt) {
    lines.push("Public search results retrieved: " + retrievedAt);
  }
  if (sources.length) {
    lines.push("Unverified source previews:");
    for (const [index, source] of sources.entries()) {
      if (!source || typeof source !== "object" || Array.isArray(source)) {
        throw new TypeError("Public research retrieval summary source record is malformed.");
      }
      const title = cleanText(source.title, "Source title", 220);
      const pageExcerpt = previewText(source.pageExcerpt, 320);
      const snippet = previewText(source.snippet, 320);
      const preview = pageExcerpt || snippet || "No preview text was returned.";
      const previewLabel = pageExcerpt ? "Unverified page excerpt" : "Unverified search snippet";
      lines.push((index + 1) + ". " + title + "\n" + previewLabel + ": " + preview);
    }
  }
  const warning = previewText(input.warning, 300);
  if (warning) lines.push("Research warning: " + warning);
  return lines.join("\n\n");
}

/** Attach accepted source links, timestamps and an explicit evidence boundary. */
export function buildEntityCorePublicResearchReportText(answer, sources = []) {
  const draftAnswer = cleanText(answer, "Commander draft answer", 7000);
  if (!Array.isArray(sources) || sources.length > MAX_SOURCES) {
    throw new RangeError("Public research reports support at most " + MAX_SOURCES + " accepted source records.");
  }
  const sourceLines = sources.map((source, index) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      throw new TypeError("Accepted public research source record is malformed.");
    }
    const url = normalizedHttpsUrl(source.url);
    if (!url) throw new TypeError("Accepted public research source must use HTTPS.");
    const title = cleanText(source.title, "Source title", 220);
    const retrievedAt = normalizeRetrievalTimestamp(source.retrievedAt);
    if (!retrievedAt) {
      throw new TypeError("Search-result retrieval timestamp must be an ISO timestamp with an explicit timezone.");
    }
    const pageRetrievedAt = source.pageRetrievedAt === null || source.pageRetrievedAt === undefined
      || source.pageRetrievedAt === ""
      ? null
      : normalizeRetrievalTimestamp(source.pageRetrievedAt);
    const pageRetrievedAtInvalid = source.pageRetrievedAt !== null
      && source.pageRetrievedAt !== undefined && source.pageRetrievedAt !== "" && !pageRetrievedAt;
    return [
      "[" + (index + 1) + "] " + title,
      "URL: " + url,
      publicationLine("Search-provider publication date", source.publishedAt),
      publicationLine("Publisher-page publication metadata", source.pagePublishedAt),
      "Search results retrieved: " + retrievedAt,
      ...(pageRetrievedAt
        ? ["Original page retrieved: " + pageRetrievedAt]
        : pageRetrievedAtInvalid
          ? ["Original page retrieved: not reported (invalid or unsupported timestamp omitted)"]
          : []),
    ].join("\n");
  });
  const sourceSection = sourceLines.length
    ? "Accepted source links (metadata reviewed; claims unverified):\n" + sourceLines.join("\n\n")
    : "Source status: No usable public source records passed the available metadata checks.";
  const report = [draftAnswer, sourceSection, PUBLIC_RESEARCH_REPORT_LIMITATIONS].join("\n\n");
  if (report.length > MAX_REPORT_CHARS) throw new RangeError("Public research report exceeds the persisted report size limit.");
  return report;
}
/** Rebuild the report envelope and compare exact evidence refs and accepted URLs. */
export function verifyEntityCorePublicResearchReport(input = {}) {
  const report = input.commanderReport && typeof input.commanderReport === "object"
    && !Array.isArray(input.commanderReport) ? input.commanderReport : null;
  const draftAnswer = typeof report?.draftAnswer === "string" ? report.draftAnswer : "";
  let expectedReportText = "";
  try { expectedReportText = buildEntityCorePublicResearchReportText(draftAnswer, input.acceptedSources ?? []); }
  catch { expectedReportText = ""; }
  const reportText = typeof report?.reportText === "string" ? report.reportText : "";
  const expectedRefs = Array.isArray(input.expectedEvidenceRefs) ? input.expectedEvidenceRefs : [];
  const reportRefs = Array.isArray(report?.evidenceRefs) ? report.evidenceRefs : [];
  const acceptedSourceUrls = Array.isArray(input.acceptedSourceUrls)
    ? input.acceptedSourceUrls.filter((url) => typeof url === "string" && normalizedHttpsUrl(url) === url)
    : [];
  const checks = [
    { checkId: "public_research_report_present", status: reportText.length > 0 && reportText.length <= MAX_REPORT_CHARS && draftAnswer.trim().length > 0 ? "passed" : "failed" },
    { checkId: "public_report_matches_deterministic_rebuild", status: expectedReportText.length > 0 && reportText === expectedReportText ? "passed" : "failed" },
    { checkId: "public_evidence_refs_match_accepted_ledger", status: sameStrings(reportRefs, expectedRefs) ? "passed" : "failed" },
    { checkId: "public_accepted_source_urls_present", status: acceptedSourceUrls.every((url) => reportText.includes(url)) ? "passed" : "failed" },
    { checkId: "public_source_truth_limits_preserved", status: reportText.includes(PUBLIC_RESEARCH_REPORT_LIMITATIONS) ? "passed" : "failed" },
  ];
  const verificationStatus = checks.every((item) => item.status === "passed") ? "passed" : "failed";
  return Object.freeze({
    verificationStatus,
    checks: Object.freeze(checks.map((item) => Object.freeze(item))),
    summary: verificationStatus === "passed"
      ? "Public-research Commander report integrity passed: the report was rebuilt from its exact draft, accepted source links and evidence ledger. Underlying source claims remain unverified."
      : "Public-research Commander report integrity failed: the draft, evidence references, accepted source links or evidence-boundary statement did not match.",
  });
}
