const DEFAULT_INSTANCES = Object.freeze([
  "https://search.jeremyh.xyz",
  "https://priv.au",
  "https://searx.be",
  "https://searx.tiekoetter.com",
  "https://search.sapti.me"
]);
const CACHE_TTL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 3_500;
const MAX_QUERY_LENGTH = 220;
const MAX_RESULTS = 10;
const MAX_CALLS_PER_MINUTE = 24;

function makeError(code, message, statusCode = 503) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function cleanText(value, max = 900) {
  return String(value ?? "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
function safeHttpUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    if (!["https:", "http:"].includes(url.protocol) || !url.hostname || url.username || url.password) return null;
    if (url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")) return null;
    return url.toString();
  } catch { return null; }
}
function normalizePublishedDate(value) {
  if (value === null || value === undefined || value === "") {
    return { publishedDate: null, publicationDateStatus: "not_provided" };
  }
  if (typeof value !== "string") {
    return { publishedDate: null, publicationDateStatus: "invalid_or_unsupported" };
  }
  const candidate = value.trim();
  if (!candidate || candidate.length > 80) {
    return { publishedDate: null, publicationDateStatus: "invalid_or_unsupported" };
  }
  // A date-only value stays date-only: do not invent a publication time or timezone.
  const dateOnly = candidate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const parsed = new Date(candidate + "T00:00:00.000Z");
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate) {
      return { publishedDate: candidate, publicationDateStatus: "available" };
    }
    return { publishedDate: null, publicationDateStatus: "invalid_or_unsupported" };
  }
  // Accept an unambiguous ISO datetime only when it carries Z or an explicit UTC offset.
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(candidate)) {
    return { publishedDate: null, publicationDateStatus: "invalid_or_unsupported" };
  }
  const milliseconds = Date.parse(candidate);
  if (!Number.isFinite(milliseconds)) {
    return { publishedDate: null, publicationDateStatus: "invalid_or_unsupported" };
  }
  return { publishedDate: new Date(milliseconds).toISOString(), publicationDateStatus: "available" };
}
function normalizeResults(payload) {
  if (!payload || !Array.isArray(payload.results)) return [];
  const seen = new Set();
  const results = [];
  for (const raw of payload.results) {
    if (!raw || typeof raw !== "object") continue;
    const url = safeHttpUrl(raw.url);
    const title = cleanText(raw.title, 240);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    results.push({
      title,
      url,
      snippet: cleanText(raw.content || raw.snippet || raw.description || "", 700),
      engine: cleanText(Array.isArray(raw.engines) ? raw.engines.join(", ") : raw.engine || raw.source || "Web search", 100),
      ...normalizePublishedDate(raw.publishedDate ?? raw.pubdate)
    });
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}
function parseHtmlResults(html) {
  if (typeof html !== "string") return [];
  const results = [];
  // SearXNG's ordinary HTML theme contains result titles as h3/h2 links.
  const pattern = /<h[23]\b[^>]*>\s*<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/h[23]>/gi;
  for (const match of html.matchAll(pattern)) {
    const url = safeHttpUrl(match[1].replace(/&amp;/gi, "&"));
    const title = cleanText(match[2], 240);
    if (!url || !title || results.some((r) => r.url === url)) continue;
    results.push({ title, url, snippet: "", engine: "SearXNG web results", ...normalizePublishedDate(null) });
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}
async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
  return fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json, text/html;q=0.9",
      "user-agent": "DarkFinmoFreeWebSearch/1.0 (+https://darkfinmo-preview.onrender.com)"
    },
    ...(signal ? { signal } : {})
  });
}
function normalizeTimeRange(raw) {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string" || !["day", "month", "year"].includes(raw)) {
    throw makeError("invalid_time_range", "Time range must be any date, past day, past month, or past year.", 400);
  }
  return raw;
}
async function queryInstance(fetchImpl, base, query, timeoutMs, timeRange = "") {
  const search = new URL("/search", base);
  search.searchParams.set("q", query);
  search.searchParams.set("format", "json");
  search.searchParams.set("language", "en-US");
  search.searchParams.set("safesearch", "1");
  if (timeRange) search.searchParams.set("time_range", timeRange);
  let response;
  try {
    response = await fetchWithTimeout(fetchImpl, search.toString(), timeoutMs);
  } catch {
    throw makeError("search_node_unavailable", "A free search node could not be reached.");
  }
  if (response?.ok) {
    const contentType = response.headers?.get?.("content-type") || "";
    if (contentType.includes("json")) {
      try {
        const payload = await response.json();
        const results = normalizeResults(payload);
        if (results.length) return results;
      } catch {}
    } else {
      let body = "";
      try { body = await response.text(); } catch {}
      if (body.trim().startsWith("{")) {
        try {
          const results = normalizeResults(JSON.parse(body));
          if (results.length) return results;
        } catch {}
      }
    }
  }

  // Public instances may disable JSON output; try their ordinary HTML search page.
  const htmlUrl = new URL("/search", base);
  htmlUrl.searchParams.set("q", query);
  htmlUrl.searchParams.set("language", "en-US");
  htmlUrl.searchParams.set("safesearch", "1");
  if (timeRange) htmlUrl.searchParams.set("time_range", timeRange);
  try {
    response = await fetchWithTimeout(fetchImpl, htmlUrl.toString(), timeoutMs);
  } catch {
    throw makeError("search_node_unavailable", "A free search node could not be reached.");
  }
  if (!response?.ok) throw makeError("search_node_unavailable", "A free search node did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!contentType.includes("html")) throw makeError("search_node_unavailable", "A free search node returned an unsupported format.");
  let html = "";
  try { html = await response.text(); } catch {}
  const results = parseHtmlResults(html);
  if (!results.length) throw makeError("search_node_no_results", "A free search node returned no parseable results.");
  return results;
}

export function createFreeWebSearchService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const instances = (Array.isArray(options.instances) ? options.instances : DEFAULT_INSTANCES)
    .filter((raw) => {
      try { const url = new URL(raw); return url.protocol === "https:" && !url.username && !url.password; }
      catch { return false; }
    })
    .map((raw) => new URL(raw).origin)
    .filter((url, index, list) => list.indexOf(url) === index)
    .slice(0, 5);
  const cache = new Map();
  let windowStartedAt = 0;
  let callsInWindow = 0;

  function status() {
    return {
      mode: "free_public_web_metasearch",
      apiKeyRequired: false,
      metasearchNodesConfigured: instances.length,
      directFallbacks: [
        { name: "Google", url: "https://www.google.com/search?q=" },
        { name: "Bing", url: "https://www.bing.com/search?q=" },
        { name: "DuckDuckGo", url: "https://html.duckduckgo.com/html/?q=" },
        { name: "Brave Search", url: "https://search.brave.com/search?q=" },
        { name: "Wikipedia", url: "https://en.wikipedia.org/w/index.php?search=" }
      ],
      limitations: [
        "Public metasearch instances are third-party community services; uptime, enabled result formats, search engines and rate limits can change.",
        "Search excerpts are unverified summaries. Open and verify the original page before relying on a claim.",
        "DarkFinmo does not scrape Google or bypass CAPTCHAs, authentication, or provider access controls.",
        "No search result is treated as a verified market price or trading signal."
      ]
    };
  }
  async function search(rawQuery, options = {}) {
    if (typeof rawQuery !== "string") throw makeError("invalid_query", "Enter a search query.", 400);
    const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (query.length < 2) throw makeError("invalid_query", "Enter at least 2 characters to search.", 400);
    if (query.length > MAX_QUERY_LENGTH) throw makeError("invalid_query", "Search query must be 220 characters or fewer.", 400);
    const timeRange = normalizeTimeRange(options?.timeRange);
    if (!instances.length) throw makeError("search_unavailable", "No public metasearch nodes are configured.");
    const key = timeRange + "\\n" + query.toLowerCase();
    const currentMs = now();
    const cached = cache.get(key);
    if (cached && currentMs - cached.cachedAt < cacheTtlMs) {
      return { ...cached.value, cache: { hit: true, ageSeconds: Math.floor((currentMs - cached.cachedAt) / 1000) } };
    }
    if (currentMs - windowStartedAt >= 60_000 || currentMs < windowStartedAt) {
      windowStartedAt = currentMs;
      callsInWindow = 0;
    }
    if (callsInWindow >= MAX_CALLS_PER_MINUTE) {
      throw makeError("search_rate_limited", "DarkFinmo's short-window search safety limit was reached. Wait briefly or use the direct search links.");
    }
    callsInWindow += 1;

    // Query several independent public nodes concurrently and accept the first valid response.
    const attempts = instances.map((base) => queryInstance(fetchImpl, base, query, timeoutMs, timeRange)
      .then((results) => ({ results, source: new URL(base).hostname })));
    let selected;
    try {
      selected = await Promise.any(attempts);
    } catch {
      throw makeError("search_unavailable", "Free in-app search nodes are unavailable right now. Use one of the direct search-engine links instead.");
    }
    const retrievedAt = new Date(now()).toISOString();
    // This is when DarkFinmo received the search metadata, not the page's publication time.
    const timestampedResults = selected.results.map((result) => ({ ...result, retrievedAt }));
    const value = {
      query,
      status: "ok",
      provider: "SearXNG public metasearch",
      searchNode: selected.source,
      generatedAt: retrievedAt,
      retrievedAt,
      timeRange: timeRange || null,
      timeRangeFiltering: timeRange
        ? "Requested from the metasearch node; actual filtering depends on enabled engines. Check each source's publication date."
        : "No time-range filter requested.",
      resultCount: timestampedResults.length,
      results: timestampedResults,
      apiKeyRequired: false,
      warning: "Public web results can be incomplete, stale, duplicated or wrong. Check the original source before using it in financial analysis.",
      cache: { hit: false, ageSeconds: 0 }
    };
    cache.set(key, { cachedAt: now(), value });
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return value;
  }
  return Object.freeze({ search, status });
}
