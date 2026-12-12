import { readLimitedResponseText } from "./upstream-response-limits.mjs";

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
const MAX_AGGREGATED_RESULTS = 20;
const MAX_CALLS_PER_MINUTE = 24;
const MAX_UPSTREAM_RESPONSE_BYTES = 1_000_000;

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
function readAnchorAttribute(attributes, name) {
  const match = attributes.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
}
function resultUrl(raw, base) {
  if (typeof raw !== "string") return null;
  let candidate;
  try { candidate = new URL(raw.replace(/&amp;/gi, "&"), base); } catch { return null; }
  if (candidate.hostname.endsWith("duckduckgo.com") && candidate.pathname.startsWith("/l/")) {
    const target = candidate.searchParams.get("uddg");
    if (target) return safeHttpUrl(target);
  }
  return safeHttpUrl(candidate.toString());
}
function snippetAfter(html, offset) {
  const tail = html.slice(offset, offset + 2200);
  // DuckDuckGo may render result__snippet as an anchor, while SearXNG themes
  // commonly use div, p or span. Support both without needing a DOM package.
  const match = tail.match(/<(?:a|div|p|span|td)\b[^>]*(?:class=["'][^"']*(?:result__snippet|content|snippet)[^"']*["']|data-result=["']snippet["'])[^>]*>([\s\S]*?)<\/(?:a|div|p|span|td)>/i);
  return match ? cleanText(match[1], 700) : "";
}
function parseHtmlResults(html, engineName = "Public HTML search") {
  if (typeof html !== "string") return [];
  const results = [];
  const seen = new Set();
  function add(attributes, titleMarkup, offset) {
    const href = readAnchorAttribute(attributes, "href");
    const url = resultUrl(href, "https://html.duckduckgo.com/");
    const title = cleanText(titleMarkup, 240);
    if (!url || !title || seen.has(url)) return;
    seen.add(url);
    results.push({
      title, url, snippet: snippetAfter(html, offset),
      engine: engineName, ...normalizePublishedDate(null)
    });
  }

  // SearXNG and DuckDuckGo HTML themes both place the result link in a heading.
  for (const match of html.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)) {
    const anchor = match[1].match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    if (anchor) add(anchor[1], anchor[2], (match.index ?? 0) + match[0].length);
    if (results.length >= MAX_RESULTS) break;
  }
  // Keep support for HTML search themes where the result link is not wrapped in h2/h3.
  if (results.length < MAX_RESULTS) {
    for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      if (!/result__a/i.test(readAnchorAttribute(match[1], "class"))) continue;
      add(match[1], match[2], (match.index ?? 0) + match[0].length);
      if (results.length >= MAX_RESULTS) break;
    }
  }
  return results;
}
async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
  return fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "text/html,application/xhtml+xml;q=0.9",
      "user-agent": "DarkFinmoFreeHtmlSearch/1.0 (+https://darkfinmo-preview.onrender.com)"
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
  const htmlUrl = new URL("/search", base);
  htmlUrl.searchParams.set("q", query);
  htmlUrl.searchParams.set("language", "en-US");
  htmlUrl.searchParams.set("safesearch", "1");
  if (timeRange) htmlUrl.searchParams.set("time_range", timeRange);
  let response;
  try { response = await fetchWithTimeout(fetchImpl, htmlUrl.toString(), timeoutMs); }
  catch { throw makeError("search_node_unavailable", "A free HTML search page could not be reached."); }
  if (!response?.ok) throw makeError("search_node_unavailable", "A free HTML search page did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!contentType.includes("html")) throw makeError("search_node_unavailable", "The search page returned an unsupported format.");
  let html = "";
  try { html = await readLimitedResponseText(response, MAX_UPSTREAM_RESPONSE_BYTES, "Free HTML search response exceeded the 1 MB collection limit."); } catch {}
  const results = parseHtmlResults(html, new URL(base).hostname + " HTML results");
  if (!results.length) throw makeError("search_node_no_results", "The free HTML search page returned no parseable results.");
  return results;
}
async function queryDuckDuckGoHtml(fetchImpl, query, timeoutMs, timeRange = "") {
  const url = new URL("/html/", "https://html.duckduckgo.com");
  url.searchParams.set("q", query);
  url.searchParams.set("kl", "us-en");
  url.searchParams.set("kp", "1");
  if (timeRange) {
    const days = timeRange === "day" ? "d" : timeRange === "month" ? "m" : "y";
    url.searchParams.set("df", days);
  }
  let response;
  try { response = await fetchWithTimeout(fetchImpl, url.toString(), timeoutMs); }
  catch { throw makeError("search_node_unavailable", "DuckDuckGo's free HTML search page could not be reached."); }
  if (!response?.ok) throw makeError("search_node_unavailable", "DuckDuckGo's free HTML search page did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!contentType.includes("html")) throw makeError("search_node_unavailable", "DuckDuckGo returned an unsupported format.");
  let html = "";
  try { html = await response.text(); } catch {}
  const results = parseHtmlResults(html, "DuckDuckGo HTML");
  if (!results.length) throw makeError("search_node_no_results", "DuckDuckGo returned no parseable HTML results.");
  return results;
}
function decodeXml(value) {
  return String(value ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      try { return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " "; } catch { return " "; }
    })
    .replace(/&#(\d+);/g, (_, decimal) => {
      const code = Number.parseInt(decimal, 10);
      try { return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " "; } catch { return " "; }
    })
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function xmlTagText(block, tag) {
  const match = block.match(new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)</" + tag + ">", "i"));
  return match ? decodeXml(match[1]).trim() : "";
}
function parseGoogleNewsRss(xml) {
  if (typeof xml !== "string" || xml.length > 1_000_000) return [];
  const results = [];
  const seen = new Set();
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const item = match[1];
    const rawTitle = cleanText(xmlTagText(item, "title"), 280);
    const sourceName = cleanText(xmlTagText(item, "source"), 100);
    const title = sourceName && rawTitle.toLowerCase().endsWith(" - " + sourceName.toLowerCase())
      ? rawTitle.slice(0, -(sourceName.length + 3)).trim() : rawTitle;
    const url = safeHttpUrl(xmlTagText(item, "link"));
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    const rawDate = xmlTagText(item, "pubDate");
    const parsedDate = rawDate ? Date.parse(rawDate) : Number.NaN;
    const published = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : null;
    results.push({
      title, url,
      snippet: cleanText(xmlTagText(item, "description"), 700),
      engine: sourceName || "Google News RSS",
      ...normalizePublishedDate(published)
    });
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}
async function queryGoogleNewsRss(fetchImpl, query, timeoutMs, timeRange = "") {
  const url = new URL("/rss/search", "https://news.google.com");
  const rangeTerm = timeRange === "day" ? " when:1d" : timeRange === "month" ? " when:1m" : timeRange === "year" ? " when:1y" : "";
  url.searchParams.set("q", query + rangeTerm);
  url.searchParams.set("hl", "en-IN");
  url.searchParams.set("gl", "IN");
  url.searchParams.set("ceid", "IN:en");
  const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: {
        accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8",
        "user-agent": "DarkFinmoPublicNewsFeed/1.0 (+https://darkfinmo-preview.onrender.com)"
      },
      ...(signal ? { signal } : {})
    });
  } catch { throw makeError("search_node_unavailable", "Google News public RSS could not be reached."); }
  if (!response?.ok) throw makeError("search_node_unavailable", "Google News public RSS did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!/(xml|rss)/i.test(contentType)) throw makeError("search_node_unavailable", "Google News returned an unsupported feed format.");
  let xml = "";
  try { xml = await readLimitedResponseText(response, MAX_UPSTREAM_RESPONSE_BYTES, "Google News RSS exceeded the 1 MB collection limit."); } catch {}
  if (xml.length > 1_000_000) throw makeError("search_node_unavailable", "Google News RSS exceeded the collection size limit.");
  const results = parseGoogleNewsRss(xml);
  if (!results.length) throw makeError("search_node_no_results", "Google News RSS returned no parseable news items.");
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
      mode: "free_public_html_and_rss_search",
      apiKeyRequired: false,
      paidProviderRequired: false,
      searchMethod: "ordinary public HTML pages and a news RSS feed; no paid provider API key",
      metasearchNodesConfigured: instances.length,
      multiSourceAggregationEnabled: true,
      duckDuckGoHtmlSearchEnabled: true,
      duckDuckGoHtmlFallbackConfigured: true,
      googleNewsRssFallbackConfigured: true,
      searchPagesConfigured: instances.length + 2,
      directFallbacks: [
        { name: "Google", url: "https://www.google.com/search?q=" },
        { name: "Google News RSS (news only)", url: "https://news.google.com/rss/search?q=" },
        { name: "Bing", url: "https://www.bing.com/search?q=" },
        { name: "DuckDuckGo", url: "https://html.duckduckgo.com/html/?q=" },
        { name: "Brave Search", url: "https://search.brave.com/search?q=" },
        { name: "Wikipedia", url: "https://en.wikipedia.org/w/index.php?search=" }
      ],
      limitations: [
        "Public SearXNG nodes and DuckDuckGo HTML are third-party search pages; uptime, result formats and rate limits can change.",
        "Google News RSS is a news-only fallback, not a general-purpose web search or market-price feed.",
        "Search excerpts are unverified summaries. Bring the original public page into DarkFinMo and review the extracted text before relying on a claim.",
        "DarkFinMo does not scrape Google, bypass CAPTCHAs, access accounts, or defeat paywalls.",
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
    // The cache is source-agnostic: a successful result keeps its original retrieval timestamp.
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

    // Query every configured public metasearch node and DuckDuckGo in parallel.
    // Each node is best-effort; one failing provider must not discard successful results.
    // No paid key, private API, CAPTCHA bypass or search-page anti-bot evasion is used.
    const sourceAttempts = [
      ...instances.map((base) => ({
        name: new URL(base).hostname + " (SearXNG HTML)",
        type: "public_metasearch_node",
        run: () => queryInstance(fetchImpl, base, query, timeoutMs, timeRange),
      })),
      {
        name: "DuckDuckGo HTML",
        type: "direct_public_search_page",
        run: () => queryDuckDuckGoHtml(fetchImpl, query, timeoutMs, timeRange),
      },
    ];
    const sourceOutcomes = await Promise.allSettled(sourceAttempts.map((source) => source.run()));
    const searchSources = [];
    const mergedByUrl = new Map();
    for (const [index, outcome] of sourceOutcomes.entries()) {
      const source = sourceAttempts[index];
      if (outcome.status !== "fulfilled") {
        const status = outcome.reason?.code === "search_node_no_results" ? "no_results" : "unavailable";
        searchSources.push({ name: source.name, type: source.type, status, resultCount: 0 });
        continue;
      }
      const sourceResults = outcome.value;
      searchSources.push({ name: source.name, type: source.type, status: "ok", resultCount: sourceResults.length });
      for (const raw of sourceResults) {
        const safeUrl = safeHttpUrl(raw.url);
        if (!safeUrl) continue;
        const parsedUrl = new URL(safeUrl);
        parsedUrl.hash = "";
        const canonicalUrl = parsedUrl.toString();
        const existing = mergedByUrl.get(canonicalUrl);
        if (existing) {
          if (!existing.searchProviders.includes(source.name)) {
            existing.searchProviders.push(source.name);
            existing.searchProviderCount = existing.searchProviders.length;
          }
          if (!existing.snippet && raw.snippet) existing.snippet = raw.snippet;
          if (!existing.publishedDate && raw.publishedDate) {
            const publication = normalizePublishedDate(raw.publishedDate);
            existing.publishedDate = publication.publishedDate;
            existing.publicationDateStatus = publication.publicationDateStatus;
          }
          continue;
        }
        mergedByUrl.set(canonicalUrl, {
          ...raw,
          url: canonicalUrl,
          searchProviders: [source.name],
          searchProviderCount: 1,
        });
      }
    }

    let newsOnlyFallback = false;
    let provider = "Free public HTML search";
    if (mergedByUrl.size === 0) {
      try {
        const results = await queryGoogleNewsRss(fetchImpl, query, timeoutMs, timeRange);
        const sourceName = "Google News RSS (news-only fallback)";
        searchSources.push({ name: sourceName, type: "public_news_rss", status: "ok", resultCount: results.length });
        for (const raw of results) {
          const safeUrl = safeHttpUrl(raw.url);
          if (!safeUrl) continue;
          const parsedUrl = new URL(safeUrl);
          parsedUrl.hash = "";
          const canonicalUrl = parsedUrl.toString();
          if (!mergedByUrl.has(canonicalUrl)) {
            mergedByUrl.set(canonicalUrl, {
              ...raw, url: canonicalUrl,
              searchProviders: [sourceName], searchProviderCount: 1,
            });
          }
        }
        newsOnlyFallback = true;
        provider = "Free public RSS search";
      } catch (rssError) {
        searchSources.push({ name: "Google News RSS (news-only fallback)", type: "public_news_rss", status: "unavailable", resultCount: 0 });
        console.warn("Google News RSS fallback unavailable:", rssError instanceof Error ? rssError.message : "unknown error");
        throw makeError("search_unavailable", "Free HTML and public RSS search sources are unavailable right now. Open Google, Bing, DuckDuckGo or Google News directly using the fallback links.");
      }
    }

    const successfulSources = searchSources.filter((source) => source.status === "ok");
    const searchNode = successfulSources.map((source) => source.name).join(", ");
    const retrievedAt = new Date(now()).toISOString();
    // This is when DarkFinmo received the search metadata, not the page's publication time.
    // A URL seen by multiple search providers remains one result with a provider-hit count;
    // this is search coverage metadata, not independent corroboration of the publisher's claim.
    const timestampedResults = [...mergedByUrl.values()]
      .sort((left, right) => right.searchProviderCount - left.searchProviderCount)
      .slice(0, MAX_AGGREGATED_RESULTS)
      .map((result) => ({ ...result, retrievedAt }));
    const value = {
      query,
      status: "ok",
      provider,
      searchNode,
      searchStrategy: "parallel_multi_source_aggregation",
      generatedAt: retrievedAt,
      retrievedAt,
      timeRange: timeRange || null,
      timeRangeFiltering: timeRange
        ? newsOnlyFallback
          ? "Google News RSS query included a requested time operator; verify each item's publication date."
          : "Requested from each available public search source; actual filtering depends on enabled engines. Check each source's publication date."
        : "No time-range filter requested.",
      newsOnlyFallback,
      searchSources,
      searchSourceCount: successfulSources.length,
      searchAttemptCount: sourceAttempts.length,
      resultCount: timestampedResults.length,
      results: timestampedResults,
      apiKeyRequired: false,
      warning: newsOnlyFallback
        ? "News-only fallback: results are Google News RSS stories, not general web pages or verified market prices. Check the publisher's original article before using a claim."
        : successfulSources.length < 2
          ? "Only one public search source returned results. Public web results can be incomplete, stale, duplicated or wrong."
          : "Results were aggregated from public search sources. Repeated URLs measure search-provider coverage, not independent publisher corroboration; every claim remains unverified.",
      cache: { hit: false, ageSeconds: 0 }
    };
    cache.set(key, { cachedAt: now(), value });
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return value;
  }
  return Object.freeze({ search, status });
}
