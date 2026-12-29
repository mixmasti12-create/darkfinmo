import { searchFreeResearch } from "./free-research-search.mjs";
import { capturePublicResearchPage } from "./public-page-capture.mjs";
import { isApprovedFinanceOrNewsSourceUrl } from "./source-url-policy.mjs";
import { buildNewsEventGroups } from "./news-event-identity.mjs";
import { createSourceEvidenceIdempotencyKey } from "./evidence-idempotency.mjs";

const MAX_ARTICLES = 3;
const MAX_STORED_PAGE_TEXT = 4_200;

function cleanText(value, maximum) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maximum);
}
function validUtcTimestamp(value) {
  return typeof value === "string" && value.endsWith("Z") && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;
}
function cleanPublicationDate(value) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 80
    ? value.trim() : null;
}

/**
 * Search up to three allowlisted public finance/news sources, capture each
 * original page through DarkFinMo's fixed same-origin reader, and record the
 * result as unverified evidence. Event dates are never inferred.
 */
export async function collectPublicNewsEvidence(rawQuery, options = {}) {
  const query = cleanText(rawQuery, 220);
  if (query.length < 2) throw new Error("Public news research requires a query of 2 to 220 characters.");
  if (typeof options.recordEvidence !== "function") throw new TypeError("A task-scoped evidence recorder is required.");
  const taskId = cleanText(options.taskId, 120);
  const runId = cleanText(options.runId, 120);
  if (!taskId || !runId) throw new Error("Public news research requires an exact active task and run.");
  const search = options.search ?? searchFreeResearch;
  const capture = options.capture ?? capturePublicResearchPage;
  const isApprovedSourceUrl = options.isApprovedSourceUrl ?? isApprovedFinanceOrNewsSourceUrl;

  const searchResult = await search(query);
  const allResults = Array.isArray(searchResult?.results) ? searchResult.results.slice(0, MAX_ARTICLES) : [];
  const eligible = [];
  const excludedSourceLeads = [];
  for (const result of allResults) {
    if (!result || typeof result !== "object") continue;
    const title = cleanText(result.title, 220);
    const sourceUrl = typeof result.url === "string" ? result.url : "";
    if (!title || !sourceUrl || !isApprovedSourceUrl(sourceUrl)) {
      excludedSourceLeads.push({ title, sourceUrl: cleanText(sourceUrl, 1_200), reason: "source_not_on_finance_news_allowlist" });
      continue;
    }
    const retrievedAt = validUtcTimestamp(result.retrievedAt);
    if (!retrievedAt) {
      excludedSourceLeads.push({ title, sourceUrl, reason: "invalid_search_retrieval_timestamp" });
      continue;
    }
    eligible.push({
      title, sourceUrl,
      snippet: cleanText(result.snippet, 700),
      engine: cleanText(result.engine, 100) || "Public web search",
      publicationDate: cleanPublicationDate(result.publicationDate),
      publicationDateStatus: result.publicationDateStatus === "available" && result.publicationDate
        ? "available" : "not_provided_or_unverified",
      searchRetrievedAt: retrievedAt,
    });
  }
  if (eligible.length === 0) {
    throw new Error("Free public search returned no approved finance/news publisher sources. No evidence was recorded.");
  }

  const prepared = [];
  for (const result of eligible) {
    let captureResult;
    try { captureResult = await capture(result.sourceUrl); }
    catch { captureResult = { outcome: "unavailable", reason: "page_reader_unavailable" }; }
    const rawPage = captureResult?.outcome === "captured" && captureResult.page
      && typeof captureResult.page === "object" ? captureResult.page : null;
    const pageRetrievedAt = rawPage ? validUtcTimestamp(rawPage.retrievedAt) : null;
    const finalUrlApproved = rawPage && typeof rawPage.finalUrl === "string"
      && isApprovedSourceUrl(rawPage.finalUrl);
    const page = rawPage && pageRetrievedAt && finalUrlApproved ? rawPage : null;
    const captureStatus = page ? "extracted_unverified_public_page" : "search_snippet_only";
    const redirectRejected = Boolean(rawPage && pageRetrievedAt && !finalUrlApproved);
    const captureFailureReason = page ? null : redirectRejected
      ? "redirected_page_outside_finance_news_allowlist"
      : cleanText(captureResult?.reason, 100) || "page_capture_unavailable";
    const retrievedAtUtc = page ? pageRetrievedAt : result.searchRetrievedAt;
    const publisherName = page
      ? cleanText(page.publisherDeclaredName, 160) || new URL(result.sourceUrl).hostname
      : new URL(result.sourceUrl).hostname;
    const publisherAttributionStatus = page
      ? cleanText(page.publisherAttributionStatus, 60) || "not_reported"
      : "hostname_only";
    const publicationDate = page
      ? cleanPublicationDate(page.publishedAt) ?? result.publicationDate
      : result.publicationDate;
    prepared.push({
      ...result, page, captureStatus,
      captureFailureReason,
      retrievedAtUtc, publisherName, publisherAttributionStatus, publicationDate,
    });
  }

  const identityArticles = prepared.map((item) => ({
    publisher: item.publisherName,
    title: item.page ? cleanText(item.page.title, 220) || item.title : item.title,
    claim: "Unverified public-news search lead: " + item.title,
    sourceLocation: item.sourceUrl,
    eventDate: null,
  }));
  const eventIdentity = buildNewsEventGroups(identityArticles);
  const evidence = [];
  for (const [index, item] of prepared.entries()) {
    const assignment = eventIdentity.sourceAssignments[index];
    const eventGroup = assignment
      ? eventIdentity.groups.find((group) => group.eventId === assignment.eventId) ?? null
      : null;
    const page = item.page;
    const pageText = page ? cleanText(page.text, MAX_STORED_PAGE_TEXT) : "";
    const metadata = [
      "Retrieval mode: free public search and same-origin page capture.",
      "Search query: " + query,
      "Search provider: " + cleanText(searchResult.provider, 100),
      "Search node: " + cleanText(searchResult.searchNode, 120),
      "Search result title: " + item.title,
      "Search result URL: " + item.sourceUrl,
      "Search result excerpt (unverified): " + (item.snippet || "Not provided."),
      "Search retrieval timestamp: " + item.searchRetrievedAt,
      "Search-index publication date (unverified metadata): " + (item.publicationDate ?? "not provided"),
      "Page capture status: " + item.captureStatus,
      "Page retrieval timestamp: " + (page ? item.retrievedAtUtc : "not captured; search retrieval timestamp retained separately"),
      "Publisher attribution: " + item.publisherAttributionStatus,
      "Publisher attribution is self-declared or inferred from the URL hostname and is not authenticated.",
      "Page title: " + (page ? cleanText(page.title, 220) : "not captured"),
      "Page final URL: " + (page ? cleanText(page.finalUrl, 1_200) : "not captured"),
      "Page canonical URL: " + (page ? cleanText(page.canonicalUrl, 1_200) : "not captured"),
      "Page publication date metadata: " + (page ? cleanPublicationDate(page.publishedAt) ?? "not reported" : "not captured"),
      "Event date: not supplied; do not infer it from publication or retrieval time.",
      "Capture limitation: " + (page ? cleanText(page.limitation, 400) : item.captureFailureReason),
      eventGroup ? "Event identity candidate: " + eventGroup.eventId : "",
      eventGroup ? "Identity basis: " + eventGroup.identityBasis : "",
      eventGroup ? "Identity status: " + eventGroup.identityStatus : "",
      "Event grouping is an unverified identity candidate, not independent corroboration.",
      "Search service warning: " + cleanText(searchResult.warning, 400),
      searchResult.newsOnlyFallback === true ? "Provider limitation: news-only RSS fallback, not general web search." : "",
      "All search leads and captured page text remain unverified source material. Risk review checks integrity and provenance fields, not factual truth or publisher authenticity.",
    ].filter(Boolean).join("\n");
    const content = (metadata + (pageText ? "\nCaptured public page text (unverified):\n" + pageText : "")).slice(0, 7_800);
    const claim = "Unverified public-news search lead: " + item.title;
    const evidenceExcerpt = pageText
      ? pageText.slice(0, 700)
      : item.snippet.slice(0, 350);
    const stored = await options.recordEvidence({
      taskId, runId,
      idempotencyKey: await createSourceEvidenceIdempotencyKey(taskId + ":public-news-search", item.sourceUrl),
      sourceName: item.publisherName,
      publicationDate: item.publicationDate,
      eventDate: null,
      claim,
      sourceLocation: item.sourceUrl,
      content,
      retrievedAtUtc: item.retrievedAtUtc,
      ttlSeconds: 3600,
    });
    evidence.push({
      factId: String(stored.factId),
      publisher: stored.sourceName ?? item.publisherName,
      title: page ? cleanText(page.title, 220) || item.title : item.title,
      publicationDate: stored.publicationDate ?? item.publicationDate,
      eventDate: null,
      claim: stored.claim ?? claim,
      sourceLocation: stored.sourceLocation ?? item.sourceUrl,
      retrievedAtUtc: stored.retrievedAtUtc ?? item.retrievedAtUtc,
      freshness: stored.freshness ?? "unknown",
      verificationStatus: stored.verificationStatus ?? "unverified_news_lead",
      captureStatus: item.captureStatus,
      captureFailureReason: item.captureFailureReason,
      contentExcerpt: evidenceExcerpt,
      excerptSource: pageText ? "captured_public_page_text_unverified" : "search_result_snippet_unverified",
      publisherAttributionStatus: item.publisherAttributionStatus,
      eventId: eventGroup?.eventId ?? null,
      eventIdentityBasis: eventGroup?.identityBasis ?? "unresolved",
      eventIdentityStatus: eventGroup?.identityStatus ?? "unresolved",
      pageFinalUrl: page ? page.finalUrl : null,
      pageCanonicalUrl: page ? page.canonicalUrl : null,
      pageTextCapturedCharacters: pageText.length,
    });
  }
  return {
    retrievalMode: "free_public_search_and_page_capture",
    query,
    provider: cleanText(searchResult.provider, 100) || "Free public search",
    searchNode: cleanText(searchResult.searchNode, 120) || "unknown",
    searchRetrievedAt: validUtcTimestamp(searchResult.retrievedAt),
    newsOnlyFallback: searchResult.newsOnlyFallback === true,
    warning: cleanText(searchResult.warning, 500) || "Search results are unverified leads.",
    searchResultCount: allResults.length,
    excludedSourceCount: excludedSourceLeads.length,
    excludedSourceLeads,
    pageCaptureCount: prepared.filter((item) => item.captureStatus === "extracted_unverified_public_page").length,
    snippetOnlyCount: prepared.filter((item) => item.captureStatus === "search_snippet_only").length,
    articleCount: evidence.length,
    evidence,
    eventGroups: eventIdentity.groups,
    relatedEventCandidates: eventIdentity.relatedCandidates,
    eventIdentityNote: eventIdentity.note,
    eventDateInferencePerformed: false,
    independentCorroborationPerformed: false,
  };
}
