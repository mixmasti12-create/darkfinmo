import { readLimitedResponseText } from "./upstream-response-limits.mjs";
import { assertEntityCoreExternalResearchQuerySafe } from "./src/entity-core-external-query-safety.mjs";

const DEFAULT_INSTANCES = Object.freeze([
  "https://search.jeremyh.xyz",
  "https://priv.au",
  "https://searx.be",
  "https://searx.tiekoetter.com",
  "https://baresearch.org"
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
function throwIfSearchAborted(signal) {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error
    ? reason
    : makeError("search_cancelled", "The public web search was cancelled by the requester.");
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
    const title = cleanAdapterText(raw.title, 240);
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
function isExplicitNoResultsHtml(html, sourceName) {
  if (typeof html !== "string") return false;

  // DuckDuckGo's HTML endpoint has a dedicated empty-result marker. Do not
  // infer an empty result from arbitrary page text or an anomaly/interstitial.
  if (sourceName === "DuckDuckGo") {
    return /<(?:div|p|section)\b[^>]*\bclass\s*=\s*(?:"[^"]*\bno-results__message\b[^"]*"|'[^']*\bno-results__message\b[^']*')[^>]*>/i.test(html);
  }
  if (sourceName !== "SearXNG") return false;

  // SearXNG's simple theme places its explicit empty-result message in a
  // dialog-error element. Text elsewhere in an access/challenge page is not
  // sufficient evidence that the search completed with zero matches.
  const searxNoResultsAlert = html.match(
    /<([a-z][a-z0-9:-]*)\b(?=[^>]*\bclass\s*=\s*(?:"[^"]*\bdialog-error\b[^"]*"|'[^']*\bdialog-error\b[^']*'))[^>]*>([\s\S]*?)<\/\1>/i,
  );
  if (!searxNoResultsAlert) return false;
  const alertText = cleanText(searxNoResultsAlert[2], 12_000);
  return /\bsorry!\s*no results (?:were|are) found\b/i.test(alertText)
    || /\bno results found(?:\s+for\b|[.!?]|$)/i.test(alertText)
    || /\bwe\s+(?:didn['’]t|did not)\s+find\s+any\s+results\b/i.test(alertText)
    || /\byour search (?:did not|does not) match any documents\b/i.test(alertText)
    || /\bno search results (?:were|are) found\b/i.test(alertText);
}
function unparseableSearchHtmlError(html, sourceName) {
  return isExplicitNoResultsHtml(html, sourceName)
    ? makeError("search_node_no_results", sourceName + " explicitly reported no results.")
    : makeError("search_node_unavailable", sourceName + " returned an unrecognized or unparseable HTML response.");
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
      if (!/(?:^|\s)(?:result__a|result__title|result-title|result_title|result_header|result-link|result_link)(?:\s|$)/i.test(readAnchorAttribute(match[1], "class"))) continue;
      add(match[1], match[2], (match.index ?? 0) + match[0].length);
      if (results.length >= MAX_RESULTS) break;
    }
  }
  return results;
}
async function fetchWithSignal(fetchImpl, url, signal, headers = {
  accept: "text/html,application/xhtml+xml;q=0.9",
  "user-agent": "DarkFinmoFreeHtmlSearch/1.0 (+https://darkfinmo-preview.onrender.com)",
}) {
  return fetchImpl(url, { method: "GET", headers, signal });
}
function normalizeTimeRange(raw) {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string" || !["day", "month", "year"].includes(raw)) {
    throw makeError("invalid_time_range", "Time range must be any date, past day, past month, or past year.", 400);
  }
  return raw;
}
function shouldAttemptNewsOnlyFallback(query, timeRange) {
  if (timeRange) return true;
  return /\b(?:news|headlines?|breaking(?: news)?|latest|recent|today|yesterday|press releases?|current events?)\b/i.test(query);
}
function filterResultsToRequestedTimeRange(results, timeRange, nowMs) {
  if (!timeRange) {
    return { results, outOfRangeCount: 0, unverifiedCount: 0 };
  }
  const rangeDays = { day: 1, month: 30, year: 365 }[timeRange];
  const cutoffMs = nowMs - rangeDays * 24 * 60 * 60 * 1000;
  const filtered = [];
  let outOfRangeCount = 0;
  let unverifiedCount = 0;

  for (const result of results) {
    const publication = normalizePublishedDate(result?.publishedDate);
    if (publication.publicationDateStatus !== "available" || !publication.publishedDate) {
      unverifiedCount += 1;
      filtered.push({ ...result, timeRangeStatus: "publication_date_unverified" });
      continue;
    }
    const publishedAt = Date.parse(publication.publishedDate);
    if (!Number.isFinite(publishedAt) || publishedAt < cutoffMs || publishedAt > nowMs) {
      outOfRangeCount += 1;
      continue;
    }
    filtered.push({ ...result, timeRangeStatus: "within_requested_range" });
  }

  return { results: filtered, outOfRangeCount, unverifiedCount };
}

function normalizeSearxPublishedDate(value) {
  if (typeof value !== "string") return normalizePublishedDate(value);
  const candidate = value.trim();
  // SearXNG MainResult.pubdate is documented as strftime("%Y-%m-%d %H:%M:%S%z"),
  // for example "2026-12-29 10:30:00+0000". Convert only this exact,
  // timezone-qualified shape into the strict ISO input accepted by the
  // shared publication-date normalizer.
  const searxPubdate = candidate.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})([+-]\d{4})$/);
  if (searxPubdate) {
    const iso = searxPubdate[1] + "T" + searxPubdate[2]
      + searxPubdate[3].slice(0, 3) + ":" + searxPubdate[3].slice(3);
    return normalizePublishedDate(iso);
  }
  return normalizePublishedDate(candidate);
}

function parseSearxJsonResults(payload, base) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
    || !Array.isArray(payload.results)) {
    throw makeError("search_node_unavailable", "SearXNG JSON response did not contain a results array.");
  }
  const results = [];
  const engine = new URL(base).hostname + " JSON results";
  for (const raw of payload.results.slice(0, MAX_RESULTS)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const title = cleanText(raw.title, 240);
    const url = safeHttpUrl(raw.url);
    if (!title || !url) continue;
    const snippet = cleanText(raw.content ?? raw.snippet ?? "", 900);
    const publishedValue = typeof raw.publishedDate === "string" ? raw.publishedDate
      : typeof raw.pubdate === "string" ? raw.pubdate
        : typeof raw.published_date === "string" ? raw.published_date
          : typeof raw.date === "string" ? raw.date : null;
    results.push({
      title,
      url,
      snippet,
      engine,
      ...normalizeSearxPublishedDate(publishedValue),
    });
  }
  if (payload.results.length === 0) {
    throw makeError("search_node_no_results", "SearXNG JSON API explicitly returned no results.");
  }
  if (!results.length) {
    throw makeError("search_node_unavailable", "SearXNG JSON response contained no safe, usable result URLs.");
  }
  return results;
}
function isSearchAccessChallengeHtml(html) {
  if (typeof html !== "string") return false;
  // Strong provider-specific challenge markup is sufficient on its own.
  const challengeMarkup = /(?:\bcf-challenge\b|\bcf-chl-[\w-]+|\bcf-browser-verification\b|anomaly-modal)/i.test(html);
  if (challengeMarkup) return true;

  // Text can appear in legitimate snippets and documentation. Only use
  // access-check phrases from the document title or prominent headings.
  const prominentText = [...html.matchAll(/<(?:title|h1|h2)\b[^>]*>([\s\S]*?)<\/(?:title|h1|h2)\s*>/gi)]
    .map((match) => cleanText(match[1], 2_000).toLowerCase())
    .join(" ");
  return /(?:\bchecking your browser\b|\bverify (?:that )?you are (?:a )?human\b|\baccess check failed\b|\bunusual traffic\b|\bone more step\b|\bcomplete (?:the )?(?:security )?challenge\b|\b(?:complete|solve|enter) (?:the )?captcha\b)/i.test(prominentText);
}

async function queryInstanceJson(fetchImpl, base, query, timeRange = "", signal) {
  const url = new URL("/search", base);
  url.searchParams.set("q", query);
  url.searchParams.set("language", "en-US");
  url.searchParams.set("safesearch", "1");
  url.searchParams.set("format", "json");
  if (timeRange) url.searchParams.set("time_range", timeRange);
  let response;
  try {
    response = await fetchWithSignal(fetchImpl, url.toString(), signal, {
      accept: "application/json",
      "user-agent": "DarkFinmoFreeMetasearch/1.0 (+https://darkfinmo-preview.onrender.com)",
    });
  } catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "SearXNG JSON search could not be reached.");
  }
  if (!response?.ok) {
    throw makeError("search_node_unavailable", "SearXNG JSON search was unavailable or not enabled on this instance.");
  }
  const contentType = response.headers?.get?.("content-type") || "";
  if (!/(?:application\/json|\+json)(?:\s*;|$)/i.test(contentType)) {
    throw makeError("search_node_unavailable", "SearXNG JSON search returned an unsupported response format.");
  }
  let body = "";
  try {
    body = await readLimitedResponseText(
      response,
      MAX_UPSTREAM_RESPONSE_BYTES,
      "SearXNG JSON search response exceeded the 1 MB collection limit.",
    );
  } catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "SearXNG JSON response body could not be read or exceeded the collection limit.");
  }
  let payload;
  try { payload = JSON.parse(body); }
  catch {
    throw makeError("search_node_unavailable", "SearXNG JSON search returned malformed JSON.");
  }
  return parseSearxJsonResults(payload, base);
}

async function queryInstance(fetchImpl, base, query, timeRange = "", signal) {
  const htmlUrl = new URL("/search", base);
  htmlUrl.searchParams.set("q", query);
  htmlUrl.searchParams.set("language", "en-US");
  htmlUrl.searchParams.set("safesearch", "1");
  if (timeRange) htmlUrl.searchParams.set("time_range", timeRange);
  let response;
  try { response = await fetchWithSignal(fetchImpl, htmlUrl.toString(), signal); }
  catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "A free HTML search page could not be reached.");
  }
  if (!response?.ok) throw makeError("search_node_unavailable", "A free HTML search page did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!contentType.includes("html")) throw makeError("search_node_unavailable", "The search page returned an unsupported format.");
  let html = "";
  try { html = await readLimitedResponseText(response, MAX_UPSTREAM_RESPONSE_BYTES, "Free HTML search response exceeded the 1 MB collection limit."); }
  catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "The free HTML search response body could not be read or exceeded the 1 MB collection limit.");
  }
  if (isSearchAccessChallengeHtml(html)) {
    // Detect access challenges before HTML result extraction so a challenge
    // page containing headings/links can never be misclassified as evidence.
    throw makeError("search_node_unavailable", "SearXNG returned an access or human-verification challenge.");
  }
  const results = parseHtmlResults(html, new URL(base).hostname + " HTML results");
  if (results.length) return results;

  const htmlError = unparseableSearchHtmlError(html, "SearXNG");
  if (htmlError.code === "search_node_no_results") {
    // Do not change response formats after an access/CAPTCHA challenge; that
    // would risk turning a parser fallback into an attempt to bypass controls.
    throw htmlError;
  }

  // A SearXNG instance may publish the normal HTML UI while its configured
  // theme changes beyond this parser's supported selectors. Retry the same
  // registered instance's documented JSON API once before declaring it
  // unavailable. Do not retry explicit no-results pages or healthy HTML.
  try {
    return await queryInstanceJson(fetchImpl, base, query, timeRange, signal);
  } catch (jsonError) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : jsonError);
    if (jsonError?.code === "search_node_no_results") throw jsonError;
    throw makeError(
      "search_node_unavailable",
      "SearXNG HTML results were unparseable and the JSON API was unavailable or not enabled on this instance.",
    );
  }
}
async function queryDuckDuckGoHtml(fetchImpl, query, timeRange = "", signal) {
  const url = new URL("/html/", "https://html.duckduckgo.com");
  url.searchParams.set("q", query);
  url.searchParams.set("kl", "us-en");
  url.searchParams.set("kp", "1");
  if (timeRange) {
    const days = timeRange === "day" ? "d" : timeRange === "month" ? "m" : "y";
    url.searchParams.set("df", days);
  }
  let response;
  try { response = await fetchWithSignal(fetchImpl, url.toString(), signal); }
  catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "DuckDuckGo's free HTML search page could not be reached.");
  }
  if (!response?.ok) throw makeError("search_node_unavailable", "DuckDuckGo's free HTML search page did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!contentType.includes("html")) throw makeError("search_node_unavailable", "DuckDuckGo returned an unsupported format.");
  let html = "";
  try {
    html = await readLimitedResponseText(
      response,
      MAX_UPSTREAM_RESPONSE_BYTES,
      "DuckDuckGo HTML search response exceeded the 1 MB collection limit.",
    );
  } catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "DuckDuckGo's public HTML response was unavailable or exceeded the collection limit.");
  }
  const results = parseHtmlResults(html, "DuckDuckGo HTML");
  if (!results.length) throw unparseableSearchHtmlError(html, "DuckDuckGo");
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
async function queryGoogleNewsRss(fetchImpl, query, timeRange = "", signal) {
  const url = new URL("/rss/search", "https://news.google.com");
  const rangeTerm = timeRange === "day" ? " when:1d" : timeRange === "month" ? " when:1m" : timeRange === "year" ? " when:1y" : "";
  url.searchParams.set("q", query + rangeTerm);
  url.searchParams.set("hl", "en-IN");
  url.searchParams.set("gl", "IN");
  url.searchParams.set("ceid", "IN:en");
  let response;
  try {
    response = await fetchWithSignal(fetchImpl, url.toString(), signal, {
      accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8",
      "user-agent": "DarkFinmoPublicNewsFeed/1.0 (+https://darkfinmo-preview.onrender.com)",
    });
  } catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "Google News public RSS could not be reached.");
  }
  if (!response?.ok) throw makeError("search_node_unavailable", "Google News public RSS did not return results.");
  const contentType = response.headers?.get?.("content-type") || "";
  if (!/(xml|rss)/i.test(contentType)) throw makeError("search_node_unavailable", "Google News returned an unsupported feed format.");
  let xml = "";
  try { xml = await readLimitedResponseText(response, MAX_UPSTREAM_RESPONSE_BYTES, "Google News RSS exceeded the 1 MB collection limit."); }
  catch (error) {
    if (signal?.aborted) throw (signal.reason instanceof Error ? signal.reason : error);
    throw makeError("search_node_unavailable", "Google News RSS response body could not be read or exceeded the 1 MB collection limit.");
  }
  if (xml.length > 1_000_000) throw makeError("search_node_unavailable", "Google News RSS exceeded the collection size limit.");
  const results = parseGoogleNewsRss(xml);
  if (!results.length) throw makeError("search_node_no_results", "Google News RSS returned no parseable news items.");
  return results;
}

const ADAPTER_TYPES = new Set([
  "public_metasearch_node", "direct_public_search_page", "public_rss_feed",
  "public_atom_feed", "official_public_source",
]);
const MAX_SOURCE_ADAPTERS = 8;

function createDefaultSourceAdapters(instances, fetchImpl, timeoutMs) {
  return [
    ...instances.map((base) => {
      const hostname = new URL(base).hostname;
      return {
        id: "searxng-" + hostname.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
        name: hostname + " (SearXNG public search)",
        type: "public_metasearch_node",
        accessMode: "anonymous_public_http",
        requiresApiKey: false,
        run: ({ query, timeRange, signal }) => queryInstance(fetchImpl, base, query, timeRange, signal),
      };
    }),
    {
      id: "duckduckgo-html",
      name: "DuckDuckGo HTML",
      type: "direct_public_search_page",
      accessMode: "anonymous_public_http",
      requiresApiKey: false,
      run: ({ query, timeRange, signal }) => queryDuckDuckGoHtml(fetchImpl, query, timeRange, signal),
    },
  ];
}

/** Trusted server-code extension point; never construct this registry from request data. */
function normalizeSourceAdapters(value, defaults) {
  if (value === undefined) return defaults;
  if (!Array.isArray(value) || value.length > MAX_SOURCE_ADAPTERS) {
    throw new TypeError("Free public source registry must be an array of at most " + MAX_SOURCE_ADAPTERS + " trusted adapters.");
  }
  const ids = new Set();
  return value.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new TypeError("Free public source adapter " + index + " must be an object.");
    }
    if (typeof raw.id !== "string" || !/^[a-z][a-z0-9._:-]{1,79}$/.test(raw.id)) {
      throw new TypeError("Free public source adapter IDs must be stable lowercase identifiers.");
    }
    if (ids.has(raw.id)) throw new Error("Free public source adapter IDs must be unique: " + raw.id + ".");
    ids.add(raw.id);
    if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.trim().length > 100) {
      throw new TypeError("Free public source adapter names must contain 1 to 100 characters.");
    }
    if (!ADAPTER_TYPES.has(raw.type)) throw new Error("Unsupported free public source adapter type: " + String(raw.type) + ".");
    if (raw.accessMode !== "anonymous_public_http" || raw.requiresApiKey !== false) {
      throw new Error("Free public source adapters must use anonymous public HTTP and must not require API keys.");
    }
    if (typeof raw.run !== "function") throw new TypeError("Free public source adapters require a run function.");
    return Object.freeze({
      id: raw.id, name: raw.name.trim(), type: raw.type,
      accessMode: "anonymous_public_http", requiresApiKey: false, run: raw.run,
    });
  });
}

function cleanAdapterText(value, max = 900) {
  return String(value ?? "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function normalizeAdapterResults(value, adapter) {
  if (!Array.isArray(value)) {
    throw makeError("search_adapter_invalid_result", "A registered public source adapter returned a non-array result.", 502);
  }
  const results = [];
  const seen = new Set();
  for (const raw of value.slice(0, MAX_RESULTS)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const url = safeHttpUrl(raw.url);
    const title = cleanAdapterText(raw.title, 240);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    const publication = normalizePublishedDate(raw.publishedDate ?? raw.publishedAt ?? raw.pubDate);
    results.push({
      title, url,
      snippet: cleanAdapterText(raw.snippet ?? raw.content ?? raw.description ?? "", 700),
      engine: cleanAdapterText(raw.engine ?? raw.source ?? adapter.name, 100) || adapter.name,
      publishedDate: publication.publishedDate,
      publicationDateStatus: publication.publicationDateStatus,
    });
  }
  return results;
}

const SEARCH_RELEVANCE_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
  "can", "could", "did", "do", "does", "for", "from", "had", "has", "have",
  "how", "i", "in", "into", "is", "it", "its", "me", "my", "of", "on", "or",
  "our", "please", "should", "that", "the", "their", "them", "there", "these",
  "they", "this", "those", "to", "us", "was", "we", "were", "what", "when",
  "where", "which", "who", "why", "will", "with", "would", "you", "your",
  "about", "tell", "show", "find", "search", "explain", "compare",
]);

function searchTerms(value) {
  const matches = cleanAdapterText(value, 2_200).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(matches)];
}

function normalizedSearchPhrase(value) {
  return cleanAdapterText(value, 2_200)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Rank only from the query and the provider-supplied title/snippet.
 * Provider agreement remains a secondary ordering signal, not proof of
 * publisher independence or factual corroboration.
 */
function measureSearchResultRelevance(query, result) {
  const allTerms = searchTerms(query);
  const meaningfulTerms = allTerms.filter((term) => !SEARCH_RELEVANCE_STOP_WORDS.has(term));
  const terms = meaningfulTerms.length ? meaningfulTerms : allTerms;
  const title = normalizedSearchPhrase(result.title);
  const snippet = normalizedSearchPhrase(result.snippet);
  const titleTerms = new Set(searchTerms(result.title));
  const snippetTerms = new Set(searchTerms(result.snippet));
  let matchedTermCount = 0;
  let score = 0;

  for (const term of terms) {
    if (titleTerms.has(term)) {
      score += 5;
      matchedTermCount += 1;
    } else if (snippetTerms.has(term)) {
      score += 2;
      matchedTermCount += 1;
    }
  }

  const phrase = normalizedSearchPhrase(query);
  const exactPhraseMatch = Boolean(phrase && (
    (" " + title + " ").includes(" " + phrase + " ")
    || (" " + snippet + " ").includes(" " + phrase + " ")
  ));
  score += terms.length ? (matchedTermCount / terms.length) * 1.5 : 0;
  if (phrase && title.includes(phrase)) score += 8;
  else if (phrase && snippet.includes(phrase)) score += 3;

  return Object.freeze({
    score,
    matchedTermCount,
    queryTermCount: terms.length,
    exactPhraseMatch,
  });
}

/**
 * Require at least half of the query's meaningful terms to appear in the
 * provider title/snippet. This is a conservative lexical gate, not semantic
 * verification; it prevents obviously unrelated leads being passed to chat.
 */
function meetsSearchRelevanceThreshold(relevance) {
  if (relevance.queryTermCount < 1) return false;
  const minimumMatches = relevance.queryTermCount === 1
    ? 1
    : Math.max(2, Math.ceil(relevance.queryTermCount * 0.5));
  return relevance.exactPhraseMatch || relevance.matchedTermCount >= minimumMatches;
}

function initialAdapterHealth() {
  return {
    lastStatus: "not_attempted",
    lastAttemptAt: null,
    lastResponseAt: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    consecutiveFailures: 0,
    lastResultCount: 0,
  };
}

async function runSourceAdapter(adapter, context, timeoutMs) {
  throwIfSearchAborted(context.signal);
  const controller = new AbortController();
  const parentSignal = context.signal;
  const timeoutError = makeError("search_adapter_timeout", "A registered public source adapter exceeded its bounded request timeout.");
  let timer;
  let rejectAbort;
  const abortPromise = new Promise((_, reject) => { rejectAbort = reject; });
  const rejectForAbort = () => rejectAbort(
    controller.signal.reason instanceof Error ? controller.signal.reason : timeoutError,
  );
  controller.signal.addEventListener("abort", rejectForAbort, { once: true });
  const abortFromParent = () => {
    const reason = parentSignal?.reason;
    controller.abort(reason instanceof Error ? reason : new Error("The public search request was cancelled."));
  };
  if (parentSignal?.aborted) abortFromParent();
  else parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  timer = setTimeout(() => controller.abort(timeoutError), timeoutMs);

  try {
    throwIfSearchAborted(controller.signal);
    const output = await Promise.race([
      Promise.resolve().then(() => {
        throwIfSearchAborted(controller.signal);
        return adapter.run({ ...context, signal: controller.signal });
      }),
      abortPromise,
    ]);
    throwIfSearchAborted(controller.signal);
    return normalizeAdapterResults(output, adapter);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", abortFromParent);
    controller.signal.removeEventListener("abort", rejectForAbort);
  }
}

export function createFreeWebSearchService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const maxConcurrentSearches = options.maxConcurrentSearches === undefined
    ? 6
    : Number.isSafeInteger(options.maxConcurrentSearches) && options.maxConcurrentSearches >= 1
      ? Math.min(options.maxConcurrentSearches, MAX_CALLS_PER_MINUTE)
      : (() => { throw new RangeError("maxConcurrentSearches must be a positive integer."); })();
  const instances = (Array.isArray(options.instances) ? options.instances : DEFAULT_INSTANCES)
    .filter((raw) => {
      try { const url = new URL(raw); return url.protocol === "https:" && !url.username && !url.password; }
      catch { return false; }
    })
    .map((raw) => new URL(raw).origin)
    .filter((url, index, list) => list.indexOf(url) === index)
    .slice(0, 5);
  const adapters = normalizeSourceAdapters(options.sourceAdapters,
    createDefaultSourceAdapters(instances, fetchImpl, timeoutMs));
  const health = new Map(adapters.map((adapter) => [adapter.id, initialAdapterHealth()]));
  health.set("google-news-rss", initialAdapterHealth());
  const cache = new Map();
  const inFlight = new Map();
  let activeSearches = 0;
  let windowStartedAt = 0;
  let callsInWindow = 0;

  function recordHealth(id, statusValue, resultCount, attemptAt) {
    const previous = health.get(id) ?? initialAdapterHealth();
    const at = new Date(now()).toISOString();
    health.set(id, {
      ...previous,
      lastStatus: statusValue,
      lastAttemptAt: attemptAt,
      lastResponseAt: statusValue === "unavailable" ? previous.lastResponseAt : at,
      lastSuccessAt: statusValue === "ok" ? at : previous.lastSuccessAt,
      lastFailureAt: statusValue === "unavailable" ? at : previous.lastFailureAt,
      consecutiveFailures: statusValue === "unavailable" ? previous.consecutiveFailures + 1
        : statusValue === "ok" ? 0 : previous.consecutiveFailures,
      lastResultCount: resultCount,
    });
  }

  function status() {
    return {
      mode: "free_public_html_and_rss_search",
      apiKeyRequired: false,
      paidProviderRequired: false,
      searchMethod: "registered anonymous public HTTP adapters and a news-only RSS fallback; no paid provider API key",
      metasearchNodesConfigured: adapters.filter((item) => item.type === "public_metasearch_node").length,
      multiSourceAggregationEnabled: true,
      duckDuckGoHtmlSearchEnabled: adapters.some((item) => item.id === "duckduckgo-html"),
      duckDuckGoHtmlFallbackConfigured: adapters.some((item) => item.id === "duckduckgo-html"),
      googleNewsRssFallbackConfigured: true,
      searchPagesConfigured: adapters.length + 1,
      maxConcurrentSearches,
      activeSearches,
      searchConcurrencyScope: "process-local; each server process enforces its own active-search ceiling",
      sourceRegistry: adapters.map((adapter) => ({
        id: adapter.id, name: adapter.name, type: adapter.type,
        accessMode: adapter.accessMode, requiresApiKey: adapter.requiresApiKey,
        health: { ...health.get(adapter.id) },
      })),
      fallbackAdapters: [{
        id: "google-news-rss", name: "Google News RSS (news only)",
        type: "public_news_rss", accessMode: "anonymous_public_http", requiresApiKey: false,
        health: { ...health.get("google-news-rss") },
      }],
      healthScope: "process-local; counters reset when this server process restarts",
      directFallbacks: [
        { name: "Google", url: "https://www.google.com/search?q=" },
        { name: "Google News RSS (news only)", url: "https://news.google.com/rss/search?q=" },
        { name: "Bing", url: "https://www.bing.com/search?q=" },
        { name: "DuckDuckGo", url: "https://html.duckduckgo.com/html/?q=" },
        { name: "Brave Search", url: "https://search.brave.com/search?q=" },
        { name: "Wikipedia", url: "https://en.wikipedia.org/w/index.php?search=" },
      ],
      limitations: [
        "Public search adapters are third-party sources; uptime, result formats and rate limits can change.",
        "Google News RSS is a news-only fallback, not a general-purpose web search or market-price feed.",
        "Search excerpts are unverified summaries. Bring the original public page into DarkFinMo and review the extracted text before relying on a claim.",
        "DarkFinMo does not scrape Google, bypass CAPTCHAs, access accounts, or defeat paywalls.",
        "No search result is treated as a verified market price or trading signal.",
      ],
    };
  }

  async function searchInternal(rawQuery, searchOptions = {}, signalOverride) {
    if (typeof rawQuery !== "string") throw makeError("invalid_query", "Enter a search query.", 400);
    const requestSignal = signalOverride === undefined ? searchOptions?.signal : signalOverride;
    if (requestSignal && (typeof requestSignal.addEventListener !== "function"
      || typeof requestSignal.removeEventListener !== "function"
      || typeof requestSignal.aborted !== "boolean")) {
      throw makeError("invalid_signal", "The public search cancellation signal is invalid.", 400);
    }
    throwIfSearchAborted(requestSignal);
    const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    assertEntityCoreExternalResearchQuerySafe(query);
    if (query.length < 2) throw makeError("invalid_query", "Enter at least 2 characters to search.", 400);
    if (query.length > MAX_QUERY_LENGTH) throw makeError("invalid_query", "Search query must be 220 characters or fewer.", 400);
    const timeRange = normalizeTimeRange(searchOptions?.timeRange);
    const key = timeRange + "\n" + query.toLowerCase();
    const currentMs = now();
    const cached = cache.get(key);
    if (cached && currentMs - cached.cachedAt < cacheTtlMs) {
      return {
        ...cloneSearchResult(cached.value),
        cache: { hit: true, ageSeconds: Math.floor((currentMs - cached.cachedAt) / 1000) },
      };
    }
    if (currentMs - windowStartedAt >= 60_000 || currentMs < windowStartedAt) {
      windowStartedAt = currentMs;
      callsInWindow = 0;
    }
    if (callsInWindow >= MAX_CALLS_PER_MINUTE) {
      throw makeError("search_rate_limited", "DarkFinmo's short-window search safety limit was reached. Wait briefly or use the direct search links.");
    }
    callsInWindow += 1;

    const attemptContext = { query, timeRange, fetchImpl, timeoutMs, now, signal: requestSignal };
    const attemptTimes = new Map(adapters.map((adapter) => [adapter.id, new Date(now()).toISOString()]));
    const sourceOutcomes = await Promise.allSettled(adapters.map((adapter) =>
      runSourceAdapter(adapter, attemptContext, timeoutMs)));
    throwIfSearchAborted(requestSignal);
    const searchSources = [];
    const mergedByUrl = new Map();
    for (const [index, outcome] of sourceOutcomes.entries()) {
      const adapter = adapters[index];
      if (outcome.status !== "fulfilled") {
        const statusValue = outcome.reason?.code === "search_node_no_results" ? "no_results" : "unavailable";
        recordHealth(adapter.id, statusValue, 0, attemptTimes.get(adapter.id));
        searchSources.push({ id: adapter.id, name: adapter.name, type: adapter.type, status: statusValue, resultCount: 0 });
        continue;
      }
      const sourceResults = outcome.value;
      const statusValue = sourceResults.length ? "ok" : "no_results";
      recordHealth(adapter.id, statusValue, sourceResults.length, attemptTimes.get(adapter.id));
      searchSources.push({ id: adapter.id, name: adapter.name, type: adapter.type, status: statusValue, resultCount: sourceResults.length });
      for (const raw of sourceResults) {
        const safeUrl = safeHttpUrl(raw.url);
        if (!safeUrl) continue;
        const parsedUrl = new URL(safeUrl);
        parsedUrl.hash = "";
        const canonicalUrl = parsedUrl.toString();
        const existing = mergedByUrl.get(canonicalUrl);
        if (existing) {
          if (!existing.searchProviderIds.includes(adapter.id)) {
            existing.searchProviderIds.push(adapter.id);
            existing.searchProviders.push(adapter.name);
            existing.searchProviderCount = existing.searchProviderIds.length;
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
          ...raw, url: canonicalUrl,
          searchProviderIds: [adapter.id],
          searchProviders: [adapter.name],
          searchProviderCount: 1,
        });
      }
    }

    let newsOnlyFallback = false;
    let provider = "Free public HTML search";
    if (mergedByUrl.size === 0) {
      const fallbackAttemptAt = new Date(now()).toISOString();
      try {
        const rssAdapter = {
          id: "google-news-rss",
          name: "Google News RSS (news-only fallback)",
          type: "public_rss_feed",
          accessMode: "anonymous_public_http",
          requiresApiKey: false,
          run: ({ signal }) => queryGoogleNewsRss(fetchImpl, query, timeRange, signal),
        };
        const results = await runSourceAdapter(rssAdapter, attemptContext, timeoutMs);
        const sourceName = "Google News RSS (news-only fallback)";
        recordHealth("google-news-rss", results.length ? "ok" : "no_results", results.length, fallbackAttemptAt);
        searchSources.push({
          id: "google-news-rss", name: sourceName, type: "public_news_rss",
          status: results.length ? "ok" : "no_results", resultCount: results.length,
        });
        for (const raw of results) {
          const safeUrl = safeHttpUrl(raw.url);
          if (!safeUrl) continue;
          const parsedUrl = new URL(safeUrl);
          parsedUrl.hash = "";
          const canonicalUrl = parsedUrl.toString();
          if (!mergedByUrl.has(canonicalUrl)) {
            mergedByUrl.set(canonicalUrl, {
              ...raw, url: canonicalUrl,
              searchProviderIds: ["google-news-rss"],
              searchProviders: [sourceName],
              searchProviderCount: 1,
            });
          }
        }
        newsOnlyFallback = true;
        provider = "Free public RSS search";
      } catch (rssError) {
        throwIfSearchAborted(requestSignal);
        const noNewsResults = rssError?.code === "search_node_no_results";
        recordHealth("google-news-rss", noNewsResults ? "no_results" : "unavailable", 0, fallbackAttemptAt);
        searchSources.push({
          id: "google-news-rss", name: "Google News RSS (news-only fallback)",
          type: "public_news_rss", status: noNewsResults ? "no_results" : "unavailable", resultCount: 0,
        });
        if (!noNewsResults) {
          console.warn("Google News RSS fallback unavailable:", rssError instanceof Error ? rssError.message : "unknown error");
          throw makeError("search_unavailable", "Free public source adapters and public RSS search are unavailable right now. Open Google, Bing, DuckDuckGo or Google News directly using the fallback links.");
        }
        newsOnlyFallback = true;
        provider = "Free public RSS search";
      }
    }

    const preFallbackDateFilteredResults = filterResultsToRequestedTimeRange(
      [...mergedByUrl.values()],
      timeRange,
      now(),
    );
    const hasRelevantPreFallbackResult = preFallbackDateFilteredResults.results.some((result) =>
      meetsSearchRelevanceThreshold(measureSearchResultRelevance(query, result)));
    let newsFallbackWarning = null;
    if (mergedByUrl.size > 0
      && !newsOnlyFallback
      && !hasRelevantPreFallbackResult
      && shouldAttemptNewsOnlyFallback(query, timeRange)) {
      const fallbackAttemptAt = new Date(now()).toISOString();
      try {
        const rssAdapter = {
          id: "google-news-rss",
          name: "Google News RSS (news-only fallback)",
          type: "public_rss_feed",
          accessMode: "anonymous_public_http",
          requiresApiKey: false,
          run: ({ signal }) => queryGoogleNewsRss(fetchImpl, query, timeRange, signal),
        };
        const results = await runSourceAdapter(rssAdapter, attemptContext, timeoutMs);
        const sourceName = "Google News RSS (news-only fallback)";
        recordHealth("google-news-rss", results.length ? "ok" : "no_results", results.length, fallbackAttemptAt);
        searchSources.push({
          id: "google-news-rss", name: sourceName, type: "public_news_rss",
          status: results.length ? "ok" : "no_results", resultCount: results.length,
        });
        let safeStoriesAdded = 0;
        for (const raw of results) {
          const safeUrl = safeHttpUrl(raw.url);
          if (!safeUrl) continue;
          const parsedUrl = new URL(safeUrl);
          parsedUrl.hash = "";
          const canonicalUrl = parsedUrl.toString();
          if (!mergedByUrl.has(canonicalUrl)) {
            mergedByUrl.set(canonicalUrl, {
              ...raw, url: canonicalUrl,
              searchProviderIds: ["google-news-rss"],
              searchProviders: [sourceName],
              searchProviderCount: 1,
            });
            safeStoriesAdded += 1;
          }
        }
        if (safeStoriesAdded > 0) {
          newsOnlyFallback = true;
          provider = "Free public RSS search";
        } else {
          newsFallbackWarning = "Google News RSS returned no new safe story URLs for this news-oriented search.";
        }
      } catch (rssError) {
        throwIfSearchAborted(requestSignal);
        const noNewsResults = rssError?.code === "search_node_no_results";
        recordHealth("google-news-rss", noNewsResults ? "no_results" : "unavailable", 0, fallbackAttemptAt);
        searchSources.push({
          id: "google-news-rss", name: "Google News RSS (news-only fallback)",
          type: "public_news_rss", status: noNewsResults ? "no_results" : "unavailable", resultCount: 0,
        });
        newsFallbackWarning = noNewsResults
          ? "Google News RSS returned no matching stories; low-relevance general-web leads remained withheld."
          : "Google News RSS was unavailable during the news-only fallback; low-relevance general-web leads remained withheld.";
      }
    }

    throwIfSearchAborted(requestSignal);
    const dateFilteredResults = filterResultsToRequestedTimeRange(
      [...mergedByUrl.values()],
      timeRange,
      now(),
    );
    const successfulSources = searchSources.filter((item) => item.status === "ok");
    const searchNode = successfulSources.map((item) => item.name).join(", ");
    const retrievedAt = new Date(now()).toISOString();
    const rankedResults = dateFilteredResults.results
      .map((result, index) => ({
        result,
        index,
        relevance: measureSearchResultRelevance(query, result),
      }));
    const relevantResults = rankedResults.filter(({ relevance }) => meetsSearchRelevanceThreshold(relevance));
    // Weak leads must never be passed to Entity Core merely because every
    // provider returned poor candidates. In that case, return zero usable
    // results and state clearly that the search did not find a query match.
    const withheldResults = rankedResults.filter(({ relevance }) => !meetsSearchRelevanceThreshold(relevance));
    const retainedResults = relevantResults;
    const withheldLowRelevanceCount = withheldResults.length;
    const timestampedResults = retainedResults
      .sort((left, right) =>
        right.relevance.score - left.relevance.score
        || right.result.searchProviderCount - left.result.searchProviderCount
        || left.index - right.index)
      .slice(0, MAX_AGGREGATED_RESULTS)
      .map(({ result }) => ({ ...result, retrievedAt }));
    const relevanceWarning = withheldLowRelevanceCount > 0
      ? relevantResults.length > 0
        ? withheldLowRelevanceCount + " low-relevance public search result(s) were withheld because stronger query-matching candidates were available."
        : "No public result met the relevance threshold; all " + withheldLowRelevanceCount
          + " low-relevance result(s) were withheld. No search lead was passed to Entity Core. Try a more specific query or different wording."
      : null;
    const dateRangeWarning = [
      dateFilteredResults.outOfRangeCount > 0
        ? dateFilteredResults.outOfRangeCount + " public search result(s) were withheld because their publication dates were outside the requested " + timeRange + " window."
        : null,
      dateFilteredResults.unverifiedCount > 0
        ? dateFilteredResults.unverifiedCount + " result(s) had no trustworthy publication date and remain visible as unverified leads; they cannot be confirmed to fall inside the requested time range."
        : null,
    ].filter(Boolean).join(" ");
    const sourceWarning = newsOnlyFallback
      ? timestampedResults.length > 0
        ? "News-only fallback: results are Google News RSS stories, not general web pages or verified market prices. Check the publisher's original article before using a claim."
        : dateFilteredResults.outOfRangeCount > 0
          ? "Google News RSS returned stories, but all dated stories fell outside the requested time range; none were passed to Entity Core."
          : "No general-web or news-only RSS story passed the relevance and publication-date checks. Try a more specific query or use a direct search engine."
      : successfulSources.length < 2
        ? "Only one public search source returned results. Public web results can be incomplete, stale, duplicated or wrong."
        : "Results were aggregated from public search sources. Repeated URLs measure adapter coverage, not independent publisher corroboration; every claim remains unverified.";
    const value = {
      query, status: "ok", provider, searchNode,
      searchStrategy: "parallel_multi_source_aggregation",
      generatedAt: retrievedAt, retrievedAt,
      timeRange: timeRange || null,
      timeRangeFiltering: timeRange
        ? "Known publication dates were checked against the requested " + timeRange + " window; older and future results were excluded. Undated or invalid publication dates remain flagged as unverified."
        : "No time-range filter requested.",
      newsOnlyFallback, searchSources,
      searchSourceCount: successfulSources.length,
      searchAttemptCount: adapters.length,
      resultCount: timestampedResults.length,
      withheldLowRelevanceCount,
      withheldOutOfRangeDateCount: dateFilteredResults.outOfRangeCount,
      unverifiedPublicationDateCount: dateFilteredResults.unverifiedCount,
      results: timestampedResults,
      apiKeyRequired: false,
      warning: [relevanceWarning, dateRangeWarning, sourceWarning, newsFallbackWarning].filter(Boolean).join(" "),
      cache: { hit: false, ageSeconds: 0 },
    };
    throwIfSearchAborted(requestSignal);
    cache.set(key, { cachedAt: now(), value });
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return value;
  }

  function cloneSearchResult(value) {
    return {
      ...value,
      searchSources: Array.isArray(value?.searchSources)
        ? value.searchSources.map((source) => ({ ...source }))
        : value?.searchSources,
      results: Array.isArray(value?.results)
        ? value.results.map((result) => ({
          ...result,
          searchProviderIds: Array.isArray(result.searchProviderIds) ? [...result.searchProviderIds] : result.searchProviderIds,
          searchProviders: Array.isArray(result.searchProviders) ? [...result.searchProviders] : result.searchProviders,
        }))
        : value?.results,
      cache: value?.cache && typeof value.cache === "object" ? { ...value.cache } : value?.cache,
    };
  }

  function subscribeToInFlightSearch(entry, requestSignal) {
    throwIfSearchAborted(requestSignal);
    entry.subscribers += 1;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (settled) return false;
        settled = true;
        entry.subscribers = Math.max(0, entry.subscribers - 1);
        requestSignal?.removeEventListener("abort", onAbort);
        return true;
      };
      const onAbort = () => {
        if (!finish()) return;
        const reason = requestSignal?.reason instanceof Error
          ? requestSignal.reason
          : makeError("search_cancelled", "The public web search was cancelled by the requester.");
        if (entry.subscribers === 0 && !entry.finished && !entry.controller.signal.aborted) {
          entry.controller.abort(reason);
        }
        reject(reason);
      };
      requestSignal?.addEventListener("abort", onAbort, { once: true });
      if (requestSignal?.aborted) {
        onAbort();
        return;
      }
      entry.promise.then((value) => {
        if (!finish()) return;
        resolve(cloneSearchResult(value));
      }, (error) => {
        if (!finish()) return;
        reject(error);
      });
    });
  }

  async function search(rawQuery, searchOptions = {}) {
    if (typeof rawQuery !== "string") throw makeError("invalid_query", "Enter a search query.", 400);
    const requestSignal = searchOptions?.signal;
    if (requestSignal && (typeof requestSignal.addEventListener !== "function"
      || typeof requestSignal.removeEventListener !== "function"
      || typeof requestSignal.aborted !== "boolean")) {
      throw makeError("invalid_signal", "The public search cancellation signal is invalid.", 400);
    }
    throwIfSearchAborted(requestSignal);
    const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    assertEntityCoreExternalResearchQuerySafe(query);
    if (query.length < 2) throw makeError("invalid_query", "Enter at least 2 characters to search.", 400);
    if (query.length > MAX_QUERY_LENGTH) throw makeError("invalid_query", "Search query must be 220 characters or fewer.", 400);
    const timeRange = normalizeTimeRange(searchOptions?.timeRange);
    const key = timeRange + "\n" + query.toLowerCase();
    const cached = cache.get(key);
    if (cached && now() - cached.cachedAt < cacheTtlMs) {
      return searchInternal(rawQuery, { timeRange }, requestSignal);
    }

    const current = inFlight.get(key);
    if (current && !current.finished && !current.controller.signal.aborted) {
      return subscribeToInFlightSearch(current, requestSignal);
    }

    if (current && inFlight.get(key) === current) inFlight.delete(key);
    if (activeSearches >= maxConcurrentSearches) {
      throw makeError(
        "search_busy",
        "DarkFinMo is handling the maximum number of distinct public searches. Retry shortly.",
        503,
      );
    }
    const entry = {
      controller: new AbortController(),
      subscribers: 0,
      finished: false,
      promise: null,
    };
    inFlight.set(key, entry);
    activeSearches += 1;
    entry.promise = searchInternal(rawQuery, { timeRange }, entry.controller.signal)
      .finally(() => {
        entry.finished = true;
        activeSearches = Math.max(0, activeSearches - 1);
        if (inFlight.get(key) === entry) inFlight.delete(key);
      });
    return subscribeToInFlightSearch(entry, requestSignal);
  }
  return Object.freeze({ search, status });
}
