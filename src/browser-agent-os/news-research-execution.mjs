import { buildNewsEventGroups } from "./news-event-identity.mjs";
import { searchFreeResearch } from "./free-research-search.mjs";
import { capturePublicResearchPage } from "./public-page-capture.mjs";
import { isApprovedFinanceOrNewsSourceUrl } from "./source-url-policy.mjs";
import { createSourceEvidenceIdempotencyKey } from "./evidence-idempotency.mjs";

const MAX_QUERY_LENGTH = 240;
const MAX_RESULTS = 3;
const MAX_EVIDENCE_CONTENT_LENGTH = 7_800;
const EVIDENCE_TTL_SECONDS = 3_600;

function cleanText(value, maximum, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maximum);
}

function requireUtc(value, field) {
  if (typeof value !== "string" || !value.endsWith("Z") || !Number.isFinite(Date.parse(value))) {
    throw new Error(field + " must be an explicit UTC timestamp ending in Z.");
  }
  return new Date(value).toISOString();
}

function sourceHost(value) {
  try { return new URL(value).hostname.toLowerCase(); }
  catch { return "unidentified-source"; }
}

function publisherDate(value) {
  return typeof value === "string" && value.trim() && value.trim().length <= 80
    ? value.trim()
    : null;
}

function evidenceContent(source, eventGroup, search, query) {
  const lines = [
    "Retrieval mode: data_scout_public_news_search",
    "Research query: " + query,
    "Search provider: " + cleanText(search.provider, 100, "Free public search"),
    "Search node: " + cleanText(search.searchNode, 120, "unknown"),
    "Search result title: " + source.searchTitle,
    "Search result URL: " + source.sourceUrl,
    "Search result excerpt (unverified): " + (source.searchSnippet || "No search excerpt was supplied."),
    "Search-index publication date metadata (unverified): " + (source.searchPublicationDate ?? "not provided"),
    "Search retrieval timestamp: " + source.searchRetrievedAt,
    "Page capture status: " + source.captureStatus,
    ...(source.page ? [
      "Retrieved page title: " + source.page.title,
      "Publisher-declared name (self-declared and unauthenticated): " + (source.page.publisherDeclaredName || "not reported"),
      "Publisher-declared author names (self-declared and unauthenticated): " + (source.page.publisherDeclaredAuthors.join("; ") || "not reported"),
      "Publisher attribution status: " + source.page.publisherAttributionStatus,
      "Retrieved page final URL: " + source.page.finalUrl,
      "Retrieved page canonical URL (reader-reported metadata): " + source.page.canonicalUrl,
      "Page publication date metadata (unverified): " + (source.page.publishedAt ?? "not reported"),
      "Page retrieval timestamp: " + source.page.retrievedAt,
      "Page content type: " + source.page.contentType,
      "Page extraction limitation: " + source.page.limitation,
      "Captured public page text (unverified): " + source.excerpt,
    ] : [
      "Page text was not captured; this record contains a search lead only.",
      "Page capture failure reason: " + (source.captureFailureReason ?? "not reported"),
      "Search excerpt (unverified): " + source.excerpt,
    ]),
    eventGroup ? "Event identity candidate: " + eventGroup.eventId : "Event identity candidate: unresolved",
    eventGroup ? "Identity basis: " + eventGroup.identityBasis : "Identity basis: insufficient explicit event metadata",
    eventGroup ? "Identity status: " + eventGroup.identityStatus : "Identity status: unresolved",
    eventGroup ? "Reports in candidate group: " + eventGroup.sourceCount : "Reports in candidate group: 1",
    eventGroup ? "Distinct publisher count: " + eventGroup.distinctPublisherCount : "Distinct publisher count: 1",
    "Event grouping is an unverified identity aid, not corroboration.",
    "Publication date and retrieval timestamp are distinct fields.",
    "Event date: not supplied; not inferred.",
    "Claim truth: not assessed.",
    "Publisher authenticity: not authenticated.",
    "Source independence: not assessed.",
    "Independent corroboration: not performed.",
  ];
  return lines.join("\n").slice(0, MAX_EVIDENCE_CONTENT_LENGTH);
}

/**
 * Collect a small, allowlisted set of public financial-news leads through
 * DarkFinMo's fixed same-origin search and page-reader adapters. Remote page
 * retrieval is performed only by the server-side reader; every saved claim
 * remains unverified and the event date is deliberately not inferred.
 */
export async function executePublicNewsResearch({
  api,
  agentId,
  missionId,
  taskId,
  runId,
  query,
  limit = MAX_RESULTS,
  searchImpl = searchFreeResearch,
  captureImpl = capturePublicResearchPage,
} = {}) {
  if (typeof api !== "function") throw new TypeError("The Agent OS evidence API is required.");
  if (agentId !== "data-scout") throw new Error("Only Data Scout can execute the Browser Agent OS public-news research tool.");
  const normalizedQuery = cleanText(query, MAX_QUERY_LENGTH);
  if (normalizedQuery.length < 2) throw new Error("A public-news research query must contain 2 to " + MAX_QUERY_LENGTH + " characters.");
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
    throw new Error("Public-news research is limited to 1–3 search results.");
  }
  const safeMissionId = cleanText(missionId, 120);
  const safeTaskId = cleanText(taskId, 120);
  const safeRunId = cleanText(runId, 120);
  if (!safeMissionId || !safeTaskId || !safeRunId) throw new Error("Mission, task and run IDs are required.");

  const search = await searchImpl(normalizedQuery);
  if (!search || typeof search !== "object" || !Array.isArray(search.results)) {
    throw new Error("The free public search adapter returned an invalid result set.");
  }
  const searchRetrievedAt = requireUtc(search.retrievedAt, "Search retrieval timestamp");
  const excludedSourceLeads = [];
  const sources = [];

  for (const raw of search.results.slice(0, 12)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const sourceUrl = typeof raw.url === "string" ? raw.url : "";
    if (!isApprovedFinanceOrNewsSourceUrl(sourceUrl)) {
      excludedSourceLeads.push({
        title: cleanText(raw.title, 220, "Untitled search result"),
        sourceUrl: cleanText(sourceUrl, 2_048),
        reason: "source_not_on_finance_news_allowlist",
      });
      continue;
    }
    if (sources.length >= limit) break;

    const requestedUrl = new URL(sourceUrl);
    requestedUrl.hash = "";
    const normalizedSourceUrl = requestedUrl.toString();
    const searchTitle = cleanText(raw.title, 220);
    if (!searchTitle) continue;
    const itemSearchRetrievedAt = requireUtc(raw.retrievedAt ?? searchRetrievedAt, "Source search retrieval timestamp");
    const capture = await captureImpl(normalizedSourceUrl);
    const page = capture?.outcome === "captured" && capture.page && typeof capture.page === "object"
      ? capture.page
      : null;
    if (page && page.sourceUrl !== normalizedSourceUrl) {
      throw new Error("The public page reader returned a source URL that does not match the requested allowlisted URL.");
    }

    const pageRetrievedAt = page ? requireUtc(page.retrievedAt, "Page retrieval timestamp") : null;
    const retrievedAtUtc = pageRetrievedAt ?? itemSearchRetrievedAt;
    const title = cleanText(page?.title, 220) || searchTitle;
    const publisher = cleanText(page?.publisherDeclaredName, 160) || sourceHost(normalizedSourceUrl);
    const searchSnippet = cleanText(raw.snippet, 700);
    const pageText = page ? cleanText(page.text, 4_000) : "";
    const excerpt = pageText || searchSnippet || "No page text or search excerpt was supplied.";
    const publicationDate = publisherDate(page?.publishedAt) ?? publisherDate(raw.publicationDate);
    sources.push({
      publisher,
      title,
      claim: page ? "Unverified public-page capture: " + title : "Unverified search lead: " + title,
      sourceUrl: normalizedSourceUrl,
      publicationDate,
      eventDate: null,
      retrievedAtUtc,
      searchTitle,
      searchSnippet,
      searchPublicationDate: publisherDate(raw.publicationDate),
      searchRetrievedAt: itemSearchRetrievedAt,
      captureStatus: page ? "extracted_unverified_public_page" : "search_snippet_only",
      captureFailureReason: page ? null : cleanText(capture?.reason, 100),
      page: page ? {
        title: cleanText(page.title, 220),
        publisherDeclaredName: cleanText(page.publisherDeclaredName, 160),
        publisherDeclaredAuthors: Array.isArray(page.publisherDeclaredAuthors)
          ? page.publisherDeclaredAuthors.slice(0, 5).map(value => cleanText(value, 180)).filter(Boolean)
          : [],
        publisherAttributionStatus: cleanText(page.publisherAttributionStatus, 80, "not_reported"),
        finalUrl: cleanText(page.finalUrl, 2_048),
        canonicalUrl: cleanText(page.canonicalUrl, 2_048),
        publishedAt: publisherDate(page.publishedAt),
        retrievedAt: pageRetrievedAt,
        contentType: cleanText(page.contentType, 100, "text/html"),
        limitation: cleanText(page.limitation, 500, "Public page text remains unverified source content."),
      } : null,
      excerpt,
    });
  }

  if (sources.length === 0) {
    throw new Error("The search returned no sources on DarkFinMo's finance/news allowlist. No evidence was recorded.");
  }

  const eventIdentity = buildNewsEventGroups(sources.map(source => ({
    publisher: source.publisher,
    title: source.title,
    claim: source.claim,
    sourceLocation: source.sourceUrl,
    publicationDate: source.publicationDate,
    eventDate: null,
    retrievedAtUtc: source.retrievedAtUtc,
    excerpt: source.excerpt,
  })));
  const evidence = [];
  for (const [index, source] of sources.entries()) {
    const assignment = eventIdentity.sourceAssignments[index];
    const eventGroup = assignment
      ? eventIdentity.groups.find(item => item.eventId === assignment.eventId) ?? null
      : null;
    const content = evidenceContent(source, eventGroup, search, normalizedQuery);
    const record = await api("/runtime/evidence", "POST", {
      agentId,
      missionId: safeMissionId,
      taskId: safeTaskId,
      runId: safeRunId,
      idempotencyKey: await createSourceEvidenceIdempotencyKey(safeTaskId + ":public-news-search", normalizedSourceUrl),
      sourceName: source.publisher,
      publicationDate: source.publicationDate,
      eventDate: null,
      claim: source.claim,
      sourceLocation: source.sourceUrl,
      content,
      retrievedAtUtc: source.retrievedAtUtc,
      ttlSeconds: EVIDENCE_TTL_SECONDS,
    });
    if (!record || typeof record.factId !== "string" || !record.factId) {
      throw new Error("The Browser Agent OS did not confirm the persisted news evidence record.");
    }
    evidence.push({
      factId: record.factId,
      publisher: record.sourceName ?? source.publisher,
      title: source.title,
      publicationDate: record.publicationDate ?? source.publicationDate,
      eventDate: null,
      claim: record.claim ?? source.claim,
      sourceLocation: record.sourceLocation ?? source.sourceUrl,
      retrievedAtUtc: record.retrievedAtUtc ?? source.retrievedAtUtc,
      freshness: record.freshness ?? { status: "unknown" },
      verificationStatus: record.verificationStatus ?? "unverified_news_lead",
      captureStatus: source.captureStatus,
      publisherAttributionStatus: source.page?.publisherAttributionStatus ?? "not_reported",
      eventId: eventGroup?.eventId ?? null,
      eventIdentityBasis: eventGroup?.identityBasis ?? "unresolved",
      eventIdentityStatus: eventGroup?.identityStatus ?? "unresolved",
    });
  }

  const capturedPageCount = sources.filter(source => source.page !== null).length;
  const snippetOnlyCount = sources.length - capturedPageCount;
  return {
    toolId: "public-web-search",
    summary: "Data Scout completed a bounded allowlisted public financial-news search and recorded source leads with separate publication and retrieval metadata. Claims remain unverified.",
    arguments: {
      query: normalizedQuery,
      requestedResultLimit: limit,
      sourceCount: evidence.length,
      capturedPageCount,
      snippetOnlyCount,
    },
    result: {
      retrievalMode: "data_scout_public_news_search",
      query: normalizedQuery,
      searchProvider: cleanText(search.provider, 100, "Free public search"),
      searchNode: cleanText(search.searchNode, 120, "unknown"),
      searchRetrievedAt,
      timeRange: typeof search.timeRange === "string" ? search.timeRange.slice(0, 20) : null,
      newsOnlyFallback: search.newsOnlyFallback === true,
      warning: cleanText(search.warning, 500, "Search results are unverified leads; inspect original publisher material before relying on a claim."),
      sourceCount: evidence.length,
      capturedPageCount,
      snippetOnlyCount,
      excludedSourceLeads: excludedSourceLeads.slice(0, 12),
      evidence,
      eventGroups: eventIdentity.groups,
      relatedEventCandidates: eventIdentity.relatedCandidates,
      eventIdentityNote: eventIdentity.note,
      dateFieldsAreDistinct: true,
      eventDatePolicy: "not_inferred",
      claimTruthStatus: "not_assessed",
      publisherAuthenticityStatus: "not_authenticated",
      sourceIndependenceStatus: "not_assessed",
      independentCorroborationPerformed: false,
      externalWritesPerformed: false,
      arbitraryUrlFetchPerformed: false,
    },
    evidenceFactIds: evidence.map(item => String(item.factId)),
    calculationIds: [],
  };
}
