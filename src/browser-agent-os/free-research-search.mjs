const SEARCH_ENDPOINT = "/api/v1/research/search";
const MAX_QUERY_LENGTH = 220;
const MAX_RESULTS = 3;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const MAX_REQUEST_TIMEOUT_MS = 60_000;

function cleanText(value, maximum) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maximum);
}

function safePublicHttpsUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.protocol !== "https:" || !host || url.username || url.password
      || (url.port && url.port !== "443")
      || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || host.startsWith("[") || /^\d+(?:\.\d+){3}$/.test(host)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function validUtcTimestamp(value) {
  return typeof value === "string" && value.endsWith("Z") && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;
}

function normalizePublicationDate(value, status) {
  if (status !== "available" || typeof value !== "string" || !value.trim() || value.length > 80) return null;
  const candidate = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
    const date = new Date(candidate + "T00:00:00.000Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === candidate ? candidate : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(candidate)) return null;
  const milliseconds = Date.parse(candidate);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}

/**
 * Call DarkFinMo's existing same-origin, no-key public research endpoint.
 * Search responses are unverified leads: this helper does not fetch original
 * pages, authenticate publishers, infer event dates or create evidence records.
 */
export async function searchFreeResearch(rawQuery, fetchImpl = globalThis.fetch, requestOptions = {}) {
  if (typeof rawQuery !== "string") throw new TypeError("Targeted research query must be text.");
  const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (query.length < 2 || query.length > MAX_QUERY_LENGTH) {
    throw new Error("Targeted public research query must contain 2 to 220 characters.");
  }
  if (typeof fetchImpl !== "function") throw new Error("The same-origin free public research service is unavailable in this runtime.");

  const timeoutMs = requestOptions?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_REQUEST_TIMEOUT_MS) {
    throw new Error("Public research request timeout must be an integer from 1 to " + MAX_REQUEST_TIMEOUT_MS + " milliseconds.");
  }
  if (typeof AbortController !== "function") {
    throw new Error("DarkFinMo's free public search service cannot enforce a request deadline in this runtime.");
  }

  const url = SEARCH_ENDPOINT;
  const controller = new AbortController();
  let timeoutId;
  let timedOut = false;
  const request = (async () => {
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query }),
        signal: controller.signal,
      });
    } catch {
      throw new Error("DarkFinMo's free public search endpoint could not be reached. No source was recorded.");
    }
    if (!response || response.ok !== true) {
      let message = "";
      try {
        const errorPayload = await response.json();
        message = cleanText(errorPayload?.message, 220);
      } catch { /* A non-JSON error is reported as a generic unavailable response. */ }
      throw new Error(message || "DarkFinMo's free public search service returned an unavailable response.");
    }

    try {
      return await response.json();
    } catch {
      throw new Error("DarkFinMo's free public search service returned invalid JSON.");
    }
  })();
  const deadline = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error("DarkFinMo's free public search request exceeded its " + timeoutMs + " ms deadline. No source was recorded."));
    }, timeoutMs);
  });

  let payload;
  try {
    payload = await Promise.race([request, deadline]);
  } catch (error) {
    if (timedOut) {
      throw new Error("DarkFinMo's free public search request exceeded its " + timeoutMs + " ms deadline. No source was recorded.");
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }

  if (!payload || typeof payload !== "object" || payload.status !== "ok"
    || typeof payload.query !== "string" || payload.query.trim() !== query
    || !Array.isArray(payload.results)) {
    throw new Error("DarkFinMo's free public search response did not match the requested query contract.");
  }
  const retrievedAt = validUtcTimestamp(payload.retrievedAt);
  if (!retrievedAt) throw new Error("Public search response has no valid UTC retrieval timestamp.");

  const results = [];
  const seen = new Set();
  for (const raw of payload.results) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const title = cleanText(raw.title, 220);
    const sourceUrl = safePublicHttpsUrl(raw.url);
    const itemRetrievedAt = validUtcTimestamp(raw.retrievedAt) ?? retrievedAt;
    if (!title || !sourceUrl || seen.has(sourceUrl)) continue;
    seen.add(sourceUrl);
    results.push({
      title,
      url: sourceUrl,
      snippet: cleanText(raw.snippet, 700),
      engine: cleanText(raw.engine, 100) || "Public web search",
      publicationDate: normalizePublicationDate(raw.publishedDate, raw.publicationDateStatus),
      publicationDateStatus: raw.publicationDateStatus === "available" && normalizePublicationDate(raw.publishedDate, raw.publicationDateStatus)
        ? "available" : "not_provided_or_unverified",
      retrievedAt: itemRetrievedAt,
    });
    if (results.length >= MAX_RESULTS) break;
  }

  return {
    query,
    provider: cleanText(payload.provider, 100) || "Free public web search",
    searchNode: cleanText(payload.searchNode, 120) || "unknown",
    retrievedAt,
    timeRange: typeof payload.timeRange === "string" ? payload.timeRange.slice(0, 20) : null,
    newsOnlyFallback: payload.newsOnlyFallback === true,
    warning: cleanText(payload.warning, 500) || "Search results are unverified leads; inspect the original publisher page before relying on a claim.",
    results,
  };
}
