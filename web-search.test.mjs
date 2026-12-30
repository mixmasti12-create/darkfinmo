import { readLimitedResponseText } from "./upstream-response-limits.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createFreeWebSearchService } from "./web-search.mjs";

function htmlEscape(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function jsonResponse(payload) {
  const html = (payload.results ?? []).map((item) =>
    "<article class=\"result\"><h3><a href=\"" + htmlEscape(item.url) + "\">" + htmlEscape(item.title) + "</a></h3>"
      + "<p class=\"content\">" + htmlEscape(item.content || item.snippet || "") + "</p></article>"
  ).join("");
  return { ok: true, status: 200, headers: { get: () => "text/html; charset=utf-8" }, text: async () => "<html><body>" + html + "</body></html>" };
}
function textResponse(body, contentType = "text/html; charset=utf-8", status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === "content-type" ? contentType : null },
    text: async () => body,
  };
}
function bodyReadFailureResponse(contentType) {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => name.toLowerCase() === "content-type" ? contentType : null },
    body: {
      getReader: () => ({
        read: async () => { throw new Error("Upstream socket closed before the response body completed."); },
        cancel: async () => {},
        releaseLock: () => {},
      }),
    },
  };
}
test("searches a no-key public metasearch node and normalizes results safely", async () => {
  const requested = [];
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => { requested.push(url); return jsonResponse({ results: [
      { title: "NSE stocks market report", url: "https://example.com/report", content: "NSE stocks report summary", engines: ["duckduckgo"], publishedDate: "2026-10-15" },
      { title: "Bad URL", url: "javascript:alert(1)", content: "unsafe" },
      { title: "Duplicate", url: "https://example.com/report", content: "duplicate" }
    ]}); },
    now: () => Date.parse("2026-10-16T12:00:00Z")
  });
  const result = await service.search("NSE stocks");
  assert.ok(requested.some(url => url.includes("search.example.test") && /\/search\?/.test(url)));
  assert.ok(requested.some(url => url.startsWith("https://html.duckduckgo.com/html/")));
  assert.ok(requested.every(url => !url.includes("format=json")));
  assert.equal(result.apiKeyRequired, false);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "NSE stocks market report");
  assert.equal(result.results[0].snippet, "NSE stocks report summary");
  assert.equal(result.results[0].engine, "search.example.test HTML results");
  assert.equal(result.results[0].url, "https://example.com/report");
  assert.equal(result.results[0].publishedDate, null);
  assert.equal(result.results[0].publicationDateStatus, "not_provided");
  assert.equal(result.results[0].retrievedAt, "2026-10-16T12:00:00.000Z");
  assert.equal(result.retrievedAt, "2026-10-16T12:00:00.000Z");
  assert.equal(result.cache.hit, false);
});
test("aggregates configured metasearch nodes and DuckDuckGo while retaining per-result provider lineage", async () => {
  const service = createFreeWebSearchService({
    instances: ["https://alpha.example.test", "https://beta.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "alpha.example.test") {
        return jsonResponse({ results: [
          { title: "Official policy page", url: "https://finance.example.test/policy#top", content: "Policy excerpt." },
          { title: "Alpha-only result", url: "https://finance.example.test/alpha" },
        ] });
      }
      if (url.hostname === "beta.example.test") {
        return jsonResponse({ results: [
          { title: "Policy page duplicate", url: "https://finance.example.test/policy#section", content: "Duplicate excerpt." },
          { title: "Beta-only result", url: "https://finance.example.test/beta" },
        ] });
      }
      if (url.hostname === "html.duckduckgo.com") {
        return jsonResponse({ results: [
          { title: "Policy page again", url: "https://finance.example.test/policy", content: "Another excerpt." },
          { title: "DuckDuckGo-only result", url: "https://finance.example.test/duckduckgo" },
        ] });
      }
      throw new Error("Unexpected search host: " + url.hostname);
    },
    now: () => Date.parse("2026-12-08T12:00:00.000Z"),
  });
  const result = await service.search("official finance policy");
  assert.equal(result.searchStrategy, "parallel_multi_source_aggregation");
  assert.equal(result.newsOnlyFallback, false);
  assert.equal(result.searchSourceCount, 3);
  assert.equal(result.searchAttemptCount, 3);
  assert.deepEqual(result.searchSources.map(source => source.status), ["ok", "ok", "ok"]);
  assert.equal(result.resultCount, 1, "only the query-matching publisher URL is retained after duplicate aggregation");
  assert.equal(result.withheldLowRelevanceCount, 3, "weakly matched unique URLs are withheld when a relevant lead exists");
  const policy = result.results.find(item => item.url === "https://finance.example.test/policy");
  assert.ok(policy);
  assert.equal(policy.searchProviderCount, 3);
  assert.deepEqual(policy.searchProviders, [
    "alpha.example.test (SearXNG public search)",
    "beta.example.test (SearXNG public search)",
    "DuckDuckGo HTML",
  ]);
  assert.ok(result.results.every(item => item.retrievedAt === result.retrievedAt));
  assert.match(result.warning, /not independent publisher corroboration/i);
});

test("passes a validated time range to public metasearch and returns the requested filter", async () => {
  const requestedUrls = [];
  const fixedNow = Date.parse("2026-10-16T12:00:00.000Z");
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => {
      requestedUrls.push(url);
      return jsonResponse({ results: [{ title: "Fresh market news result", url: "https://example.com/fresh", publishedDate: "2026-10-16" }] });
    },
    now: () => fixedNow
  });
  const result = await service.search("market news", { timeRange: "day" });
  const metasearchUrl = requestedUrls.find(url => url.startsWith("https://search.example.test/"));
  assert.equal(new URL(metasearchUrl).searchParams.get("time_range"), "day");
  assert.equal(result.timeRange, "day");
  assert.match(result.timeRangeFiltering, /known publication dates were checked against the requested day window/i);
  assert.equal(result.results[0].retrievedAt, result.retrievedAt);
});
test("excludes known out-of-range publication dates and flags undated leads as unverified", async () => {
  const now = Date.parse("2026-12-28T12:00:00.000Z");
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "dated-public-index",
      name: "Dated public index",
      type: "public_metasearch_node",
      accessMode: "anonymous_public_http",
      requiresApiKey: false,
      run: async () => [
        {
          title: "RBI repo rate policy update",
          url: "https://news.example.test/current-rbi-policy",
          snippet: "Reserve Bank of India repo rate policy statement.",
          publishedDate: "2026-12-10",
        },
        {
          title: "RBI repo rate policy update",
          url: "https://news.example.test/stale-rbi-policy",
          snippet: "Reserve Bank of India repo rate policy statement.",
          publishedDate: "2026-10-27",
        },
        {
          title: "RBI repo rate policy update",
          url: "https://news.example.test/future-rbi-policy",
          snippet: "Reserve Bank of India repo rate policy statement.",
          publishedDate: "2026-12-29",
        },
        {
          title: "RBI repo rate policy update",
          url: "https://news.example.test/undated-rbi-policy",
          snippet: "Reserve Bank of India repo rate policy statement.",
          publishedDate: null,
        },
      ],
    }],
    fetchImpl: async () => { throw new Error("RSS fallback must not run when an adapter returns leads"); },
    now: () => now,
  });

  const result = await service.search("RBI repo rate policy", { timeRange: "month" });

  assert.deepEqual(result.results.map((item) => item.url), [
    "https://news.example.test/current-rbi-policy",
    "https://news.example.test/undated-rbi-policy",
  ]);
  assert.equal(result.results[0].timeRangeStatus, "within_requested_range");
  assert.equal(result.results[1].timeRangeStatus, "publication_date_unverified");
  assert.equal(result.withheldOutOfRangeDateCount, 2);
  assert.equal(result.unverifiedPublicationDateCount, 1);
  assert.match(result.timeRangeFiltering, /older and future results were excluded/i);
  assert.match(result.warning, /2 public search result\(s\) were withheld/i);
  assert.match(result.warning, /1 result\(s\) had no trustworthy publication date/i);
});

test("rejects unsupported time ranges rather than silently ignoring them", async () => {
  let calls = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async () => { calls += 1; return jsonResponse({ results: [{ title: "one", url: "https://example.com" }] }); }
  });
  await assert.rejects(service.search("market", { timeRange: "week" }), (e) => e.code === "invalid_time_range" && e.statusCode === 400);
  assert.equal(calls, 0);
});
test("time-range filters are part of the cache key", async () => {
  const urls = [];
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => {
      urls.push(url);
      return jsonResponse({ results: [{ title: "Market rates result", url: "https://example.com/result" }] });
    },
    now: () => Date.parse("2026-10-16T12:00:00Z")
  });
  await service.search("market rates", { timeRange: "day" });
  const month = await service.search("market rates", { timeRange: "month" });
  assert.equal(urls.length, 4);
  const dayUrl = urls.find(url => url.startsWith("https://search.example.test/") && new URL(url).searchParams.get("time_range") === "day");
  const monthUrl = urls.find(url => url.startsWith("https://search.example.test/") && new URL(url).searchParams.get("time_range") === "month");
  assert.ok(dayUrl);
  assert.ok(monthUrl);
  assert.equal(month.timeRange, "month");
});
test("uses the ordinary SearXNG HTML page and does not request a JSON search format", async () => {
  const requestedUrls = [];
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => {
      requestedUrls.push(url);
      return { ok: true, status: 200, headers: { get: () => "text/html; charset=utf-8" }, text: async () => '<html><h3><a href="https://finance.example.com/page">Finance news report</a></h3><p class="content">A public finance page summary.</p></html>' };
    }
  });
  const result = await service.search("finance news");
  assert.equal(requestedUrls.length, 2);
  assert.ok(requestedUrls.some(url => url.startsWith("https://search.example.test/search?")));
  assert.ok(requestedUrls.some(url => url.startsWith("https://html.duckduckgo.com/html/")));
  assert.ok(requestedUrls.every(url => !url.includes("format=json")));
  assert.equal(result.results[0].title, "Finance news report");
  assert.equal(result.results[0].snippet, "A public finance page summary.");
  assert.equal(result.results[0].publishedDate, null);
  assert.equal(result.results[0].publicationDateStatus, "not_provided");
  assert.ok(Number.isFinite(Date.parse(result.results[0].retrievedAt)));
});
test("validates queries before making requests", async () => {
  let calls = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async () => { calls += 1; return jsonResponse({ results: [{ title: "one", url: "https://example.com" }] }); }
  });
  await assert.rejects(service.search(" "), (e) => e.code === "invalid_query" && e.statusCode === 400);
  await assert.rejects(service.search("x".repeat(221)), (e) => e.code === "invalid_query");
  assert.equal(calls, 0);
});
test("never guesses missing, malformed, or ambiguous publication dates", async () => {
  const time = Date.parse("2026-10-16T12:00:00Z");
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async () => jsonResponse({ results: [
      { title: "Timestamp validation — unknown date", url: "https://example.com/unknown", publishedDate: null },
      { title: "Timestamp validation — malformed date", url: "https://example.com/bad", publishedDate: "yesterday at noon" },
      { title: "Timestamp validation — ambiguous time zone", url: "https://example.com/ambiguous", publishedDate: "2026-10-15T12:00:00" },
      { title: "Timestamp validation — invalid calendar date", url: "https://example.com/invalid", publishedDate: "2026-02-30" },
      { title: "Timestamp validation — ISO timestamp", url: "https://example.com/iso", publishedDate: "2026-10-15T12:30:00+05:30" }
    ]}),
    now: () => time
  });
  const result = await service.search("timestamp validation");
  assert.equal(result.resultCount, 5);
  assert.equal(result.results[0].publicationDateStatus, "not_provided");
  assert.equal(result.results[0].publishedDate, null);
  assert.ok(result.results.every((item) => item.publicationDateStatus === "not_provided"));
  assert.ok(result.results.every((item) => item.publishedDate === null));
  assert.ok(result.results.every((item) => item.retrievedAt === result.retrievedAt));
});
test("uses a five-minute cache to avoid repeating external searches", async () => {
  let time = Date.parse("2026-10-16T12:00:00Z");
  let calls = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async () => { calls += 1; return jsonResponse({ results: [{ title: "Market risk report", url: "https://example.com" }] }); },
    now: () => time
  });
  await service.search("market risk");
  time += 12_000;
  const first = await service.search("market risk");
  const next = await service.search("MARKET RISK");
  assert.equal(calls, 2, "one metasearch node and DuckDuckGo are queried for the uncached search");
  assert.equal(next.cache.hit, true);
  assert.equal(next.cache.ageSeconds, 12);
  assert.equal(next.retrievedAt, first.retrievedAt, "cached results retain their original retrieval timestamp");
  assert.equal(next.results[0].retrievedAt, first.results[0].retrievedAt);
});

test("cached public search results are isolated from caller mutation", async () => {
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "cache-isolation-index", name: "Cache isolation index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [{
        title: "Central bank policy update",
        url: "https://regulator.example/policy",
        snippet: "Official central bank notice.",
      }],
    }],
    fetchImpl: async () => { throw new Error("RSS fallback should not run after an adapter result."); },
  });
  const first = await service.search("central bank policy");
  first.results[0].title = "Mutated by the caller";
  first.results[0].searchProviderIds.push("caller-forgery");
  first.searchSources[0].status = "forged";

  const cached = await service.search("central bank policy");
  assert.equal(cached.cache.hit, true);
  assert.equal(cached.results[0].title, "Central bank policy update");
  assert.deepEqual(cached.results[0].searchProviderIds, ["cache-isolation-index"]);
  assert.equal(cached.searchSources[0].status, "ok");
  assert.notEqual(cached.results, first.results);
  assert.notEqual(cached.searchSources, first.searchSources);
  cached.results[0].title = "Mutated cached response";
  cached.searchSources[0].status = "still-forged";
  const nextRead = await service.search("central bank policy");
  assert.equal(nextRead.results[0].title, "Central bank policy update",
    "mutating one cache-hit response must not corrupt the cached canonical result");
  assert.equal(nextRead.searchSources[0].status, "ok");
});

test("falls back to DuckDuckGo's free HTML search page when community nodes are down", async () => {
  const requested = [];
  const service = createFreeWebSearchService({
    instances: ["https://offline.example.test"],
    fetchImpl: async (url) => {
      requested.push(url);
      if (url.includes("offline.example.test")) throw new Error("offline");
      return {
        ok: true,
        status: 200,
        headers: { get: () => "text/html; charset=utf-8" },
        text: async () => '<html><h2><a class="result__a" href="https://example.org/public-page">Public page recovery — Recovered page title</a></h2><div class="result__snippet">A public page recovery result returned in ordinary HTML.</div></html>'
      };
    }
  });
  const result = await service.search("public page recovery");
  assert.equal(result.provider, "Free public HTML search");
  assert.equal(result.searchNode, "DuckDuckGo HTML");
  assert.equal(result.results[0].url, "https://example.org/public-page");
  assert.equal(result.results[0].title, "Public page recovery — Recovered page title");
  assert.ok(requested.some((url) => url.startsWith("https://html.duckduckgo.com/html/")));
  assert.ok(requested.every((url) => !url.includes("format=json")));
});
test("reports direct search-engine fallbacks when public nodes are unavailable", async () => {
  const service = createFreeWebSearchService({ instances: ["https://search.example.test"], fetchImpl: async () => { throw new Error("offline"); } });
  await assert.rejects(service.search("company earnings"), (e) => e.code === "search_unavailable" && e.statusCode === 503);
  const status = service.status();
  assert.equal(status.apiKeyRequired, false);
  assert.ok(status.directFallbacks.some((x) => x.name === "Google"));
  assert.ok(status.directFallbacks.some((x) => x.name === "DuckDuckGo"));
});

test("extracts snippets when DuckDuckGo renders result__snippet as an anchor", async () => {
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "text/html; charset=utf-8" },
      text: async () => '<html><body><div class="result"><h2><a class="result__a" href="https://example.org/rbi-policy">RBI monetary policy</a></h2><a class="result__snippet" href="https://example.org/rbi-policy">The Reserve Bank of India publishes monetary policy decisions and related reports.</a></div></body></html>'
    })
  });
  const result = await service.search("RBI monetary policy snippet");
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "RBI monetary policy");
  assert.equal(result.results[0].snippet, "The Reserve Bank of India publishes monetary policy decisions and related reports.");
});

test("falls back to Google News RSS after all public HTML search pages fail", async () => {
  const requested = [];
  const fixedNow = Date.parse("2026-11-30T12:00:00Z");
  const xml = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss><channel><item>'
    + '<title>RBI keeps policy rate unchanged - Example Finance</title>'
    + '<link>https://news.google.com/rss/articles/example-story</link>'
    + '<pubDate>Mon, 30 Nov 2026 09:00:00 GMT</pubDate>'
    + '<description><![CDATA[The central bank kept its policy rate unchanged &amp; highlighted inflation risks.]]></description>'
    + '<source url="https://example.finance/">Example Finance</source>'
    + '</item><item><title>Unsafe result</title><link>javascript:alert(1)</link><description>must be ignored</description></item></channel></rss>';
  const service = createFreeWebSearchService({
    instances: ["https://offline.example.test"],
    fetchImpl: async (url) => {
      requested.push(url);
      if (url.includes("offline.example.test") || url.includes("html.duckduckgo.com")) throw new Error("HTML search source unavailable");
      assert.equal(new URL(url).hostname, "news.google.com");
      return {
        ok: true, status: 200,
        headers: { get: () => "application/rss+xml; charset=utf-8" },
        text: async () => xml
      };
    },
    now: () => fixedNow
  });
  const result = await service.search("RBI monetary policy", { timeRange: "day" });
  const feedUrl = requested.find((url) => url.includes("news.google.com"));
  assert.ok(feedUrl);
  assert.match(new URL(feedUrl).searchParams.get("q"), /when:1d/);
  assert.equal(result.provider, "Free public RSS search");
  assert.equal(result.newsOnlyFallback, true);
  assert.equal(result.searchNode, "Google News RSS (news-only fallback)");
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "RBI keeps policy rate unchanged");
  assert.equal(result.results[0].engine, "Example Finance");
  assert.equal(result.results[0].publishedDate, "2026-11-30T09:00:00.000Z");
  assert.equal(result.results[0].publicationDateStatus, "available");
  assert.equal(result.results[0].retrievedAt, result.retrievedAt);
  assert.match(result.warning, /News-only fallback/);
});
test("Google News RSS fallback excludes stories outside the requested publication window", async () => {
  const now = Date.parse("2026-12-28T12:00:00.000Z");
  const rss = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss><channel>'
    + '<item><title>RBI repo rate policy statement - Current Finance</title>'
    + '<link>https://news.google.com/rss/articles/current-rbi-policy</link>'
    + '<pubDate>Thu, 10 Dec 2026 09:00:00 GMT</pubDate>'
    + '<description>Reserve Bank of India repo rate policy update.</description>'
    + '<source url="https://current.example.test/">Current Finance</source></item>'
    + '<item><title>RBI repo rate policy statement - Stale Finance</title>'
    + '<link>https://news.google.com/rss/articles/stale-rbi-policy</link>'
    + '<pubDate>Tue, 27 Oct 2026 07:00:00 GMT</pubDate>'
    + '<description>Reserve Bank of India repo rate policy update.</description>'
    + '<source url="https://stale.example.test/">Stale Finance</source></item>'
    + '</channel></rss>';
  const service = createFreeWebSearchService({
    instances: ["https://offline.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "offline.example.test" || url.hostname === "html.duckduckgo.com") {
        throw new Error("HTML search source unavailable");
      }
      if (url.hostname === "news.google.com") {
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/rss+xml; charset=utf-8" },
          text: async () => rss,
        };
      }
      throw new Error("Unexpected search host: " + url.hostname);
    },
    now: () => now,
  });

  const result = await service.search("RBI repo rate policy", { timeRange: "month" });

  assert.equal(result.newsOnlyFallback, true);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].url, "https://news.google.com/rss/articles/current-rbi-policy");
  assert.equal(result.results[0].timeRangeStatus, "within_requested_range");
  assert.equal(result.withheldOutOfRangeDateCount, 1);
  assert.match(result.warning, /1 public search result\(s\) were withheld because their publication dates were outside the requested month window/i);
});

test("reports an empty news-only fallback when no usable web pages or RSS stories exist", async () => {
  const service = createFreeWebSearchService({
    instances: ["https://offline.example.test"],
    fetchImpl: async (url) => {
      if (url.includes("offline.example.test") || url.includes("html.duckduckgo.com")) {
        throw new Error("HTML search source unavailable");
      }
      assert.equal(new URL(url).hostname, "news.google.com");
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/rss+xml; charset=utf-8" },
        text: async () => '<?xml version="1.0" encoding="UTF-8"?><rss><channel></channel></rss>',
      };
    },
  });

  const result = await service.search("RBI monetary policy");
  assert.equal(result.newsOnlyFallback, true);
  assert.equal(result.resultCount, 0);
  assert.deepEqual(result.results, []);
  assert.equal(result.searchSources.find((source) => source.id === "google-news-rss")?.status, "no_results");
  assert.match(result.warning, /no general-web or news-only RSS story passed the relevance and publication-date checks/i);
});

test("default anonymous metasearch pool includes the independently healthy BareSearch instance", () => {
  const service = createFreeWebSearchService({ fetchImpl: async () => { throw new Error("no network calls during configuration inspection"); } });
  const status = service.status();
  const bareSearch = status.sourceRegistry.find((item) => item.id === "searxng-baresearch-org");
  assert.equal(status.metasearchNodesConfigured, 5);
  assert.equal(bareSearch?.name, "baresearch.org (SearXNG public search)");
  assert.equal(bareSearch?.type, "public_metasearch_node");
  assert.equal(bareSearch?.accessMode, "anonymous_public_http");
  assert.equal(bareSearch?.requiresApiKey, false);
  assert.equal(status.sourceRegistry.some((item) => item.id === "searxng-search-sapti-me"), false);
});

test("advertises the public RSS fallback and its news-only limitation", () => {
  const service = createFreeWebSearchService({ instances: [], fetchImpl: async () => { throw new Error("offline"); } });
  const status = service.status();
  assert.equal(status.googleNewsRssFallbackConfigured, true);
  assert.ok(status.directFallbacks.some((item) => item.name === "Google News RSS (news only)"));
  assert.ok(status.limitations.some((item) => /news-only fallback/i.test(item)));
});


test("public search response reader rejects oversized streams before buffering the full body", async () => {
  let reads = 0;
  let cancelled = false;
  const response = {
    headers: { get: () => null },
    body: {
      getReader() {
        return {
          async read() {
            reads += 1;
            if (reads === 1) return { done: false, value: new Uint8Array([1, 2, 3]) };
            if (reads === 2) return { done: false, value: new Uint8Array([4, 5, 6]) };
            return { done: true, value: undefined };
          },
          cancel() { cancelled = true; return Promise.resolve(); },
          releaseLock() {},
        };
      },
    },
  };
  await assert.rejects(
    readLimitedResponseText(response, 4, "test body too large"),
    error => error.code === "upstream_response_too_large" && /test body too large/.test(error.message),
  );
  assert.equal(reads, 2, "reader must stop as soon as the byte limit is crossed");
  assert.equal(cancelled, true);
});

test("public search response reader rejects a declared oversized body before reading", async () => {
  let bodyRead = false;
  const response = {
    headers: { get: () => "1000" },
    body: { cancel: () => Promise.resolve() },
    text: async () => { bodyRead = true; return "large"; },
  };
  await assert.rejects(readLimitedResponseText(response, 8), /size limit/);
  assert.equal(bodyRead, false);
});

test("public search response reader retains a bounded text fallback for simple fetch adapters", async () => {
  const response = { headers: { get: () => null }, text: async () => "bounded response" };
  assert.equal(await readLimitedResponseText(response, 64), "bounded response");
  await assert.rejects(readLimitedResponseText(response, 4), error => error.code === "upstream_response_too_large");
});


test("trusted public source adapters aggregate in parallel with lineage and process-local health", async () => {
  const calls = [];
  const service = createFreeWebSearchService({
    sourceAdapters: [
      {
        id: "official-regulator", name: "Official regulator HTML",
        type: "official_public_source", accessMode: "anonymous_public_http", requiresApiKey: false,
        run: async ({ query, timeRange, timeoutMs, signal }) => {
          calls.push({ id: "official-regulator", query, timeRange, timeoutMs, hasSignal: Boolean(signal) });
          return [{ title: "Regulator release", url: "https://regulator.example/release#top", snippet: "Primary-source release.", publishedDate: "2026-12-10" }];
        },
      },
      {
        id: "community-index", name: "Community public index",
        type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
        run: async () => {
          calls.push({ id: "community-index" });
          return [
            { title: "Duplicate title", url: "https://regulator.example/release", snippet: "Search snippet." },
            { title: "Current regulator update", url: "https://public.example/second", snippet: "Another regulator release published this month." },
          ];
        },
      },
      {
        id: "unavailable-feed", name: "Public Atom feed",
        type: "public_atom_feed", accessMode: "anonymous_public_http", requiresApiKey: false,
        run: async () => { calls.push({ id: "unavailable-feed" }); throw new Error("feed offline"); },
      },
    ],
    fetchImpl: async () => { throw new Error("RSS fallback should not be used when an adapter succeeds"); },
    now: (() => { let value = Date.parse("2026-12-14T12:00:00.000Z"); return () => value++; })(),
  });
  const result = await service.search("current regulator release", { timeRange: "month" });
  assert.equal(calls.length, 3);
  assert.ok(calls.some((call) => call.id === "official-regulator" && call.query === "current regulator release"
    && call.timeRange === "month" && call.timeoutMs > 0 && call.hasSignal));
  assert.equal(result.searchAttemptCount, 3);
  assert.equal(result.resultCount, 2);
  const primary = result.results.find((item) => item.url === "https://regulator.example/release");
  assert.deepEqual(primary.searchProviderIds, ["official-regulator", "community-index"]);
  assert.deepEqual(primary.searchProviders, ["Official regulator HTML", "Community public index"]);
  assert.equal(primary.searchProviderCount, 2);
  assert.equal(result.searchSources.find((item) => item.id === "unavailable-feed").status, "unavailable");
  assert.equal(result.searchSources.find((item) => item.id === "official-regulator").status, "ok");
  const status = service.status();
  assert.equal(status.apiKeyRequired, false);
  assert.equal(status.paidProviderRequired, false);
  assert.equal(status.healthScope, "process-local; counters reset when this server process restarts");
  assert.equal(status.sourceRegistry.find((item) => item.id === "official-regulator").health.lastStatus, "ok");
  assert.equal(status.sourceRegistry.find((item) => item.id === "official-regulator").health.consecutiveFailures, 0);
  assert.equal(status.sourceRegistry.find((item) => item.id === "unavailable-feed").health.consecutiveFailures, 1);
});

test("trusted adapter registry rejects duplicate IDs, unsafe access modes, key requirements, bad types and oversized registries", () => {
  const adapter = {
    id: "official-source", name: "Official source", type: "official_public_source",
    accessMode: "anonymous_public_http", requiresApiKey: false, run: async () => [],
  };
  const invalid = [
    [adapter, { ...adapter }],
    [{ ...adapter, accessMode: "authenticated" }],
    [{ ...adapter, requiresApiKey: true }],
    [{ ...adapter, type: "paid_search_api" }],
    [{ ...adapter, run: null }],
    Array.from({ length: 9 }, (_, index) => ({ ...adapter, id: "source-" + index })),
  ];
  for (const sourceAdapters of invalid) {
    assert.throws(() => createFreeWebSearchService({ sourceAdapters }), /unique|anonymous public HTTP|must not require API keys|Unsupported|run function|at most 8/i);
  }
  assert.throws(() => createFreeWebSearchService({ sourceAdapters: [{ ...adapter, id: "Not-Lowercase" }] }), /stable lowercase identifiers/);
});

test("registered adapters cannot inject malformed or unsafe result URLs", async () => {
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "untrusted-results", name: "Untrusted result source",
      type: "public_rss_feed", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [
        { title: "Bad protocol", url: "javascript:alert(1)" },
        { title: "Credential URL", url: "https://user:pass@example.com/private" },
        { title: "Localhost", url: "http://localhost/private" },
        { title: "<script>alert(1)</script>Public page safe title", url: "https://public.example/article", snippet: "<script>alert(1)</script>Useful public page excerpt." },
        null,
      ],
    }],
    fetchImpl: async () => { throw new Error("RSS fallback should not be used because a valid result remains."); },
  });
  const result = await service.search("public page");
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "Public page safe title");
  assert.equal(result.results[0].snippet, "Useful public page excerpt.");
  assert.equal(result.results[0].searchProviderIds[0], "untrusted-results");
});

test("adapter timeout is bounded and reflected in process-local health", async () => {
  const service = createFreeWebSearchService({
    timeoutMs: 20,
    sourceAdapters: [{
      id: "slow-public-index", name: "Slow public index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: () => new Promise(() => {}),
    }],
    fetchImpl: async () => { throw new Error("RSS fallback unavailable"); },
  });
  await assert.rejects(service.search("slow source"), (error) => error.code === "search_unavailable");
  const health = service.status().sourceRegistry[0].health;
  assert.equal(health.lastStatus, "unavailable");
  assert.equal(health.consecutiveFailures, 1);
  assert.ok(health.lastFailureAt);
});


test("public search adapter deadlines abort in-flight upstream HTTP fetches", async () => {
  const upstreamSignals = [];
  let upstreamAbortCount = 0;
  const service = createFreeWebSearchService({
    timeoutMs: 30,
    instances: ["https://search.example.test"],
    fetchImpl: async (_rawUrl, options) => new Promise((_resolve, reject) => {
      const signal = options.signal;
      upstreamSignals.push(signal);
      signal.addEventListener("abort", () => {
        upstreamAbortCount += 1;
        reject(signal.reason);
      }, { once: true });
    }),
  });

  await assert.rejects(service.search("bounded upstream timeout"), (error) => error.code === "search_unavailable");
  assert.equal(upstreamSignals.length, 3, "both HTML adapters and the news-only RSS fallback should be attempted");
  assert.equal(upstreamSignals.every((signal) => signal.aborted), true);
  assert.equal(upstreamAbortCount, 3, "every timed-out upstream fetch must receive an abort signal");
});


test("aborting a public search request aborts upstream HTTP fetches and skips the RSS fallback", async () => {
  const controller = new AbortController();
  const upstreamSignals = [];
  let upstreamAbortCount = 0;
  let rssRequests = 0;
  const service = createFreeWebSearchService({
    timeoutMs: 1_000,
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl, options) => new Promise((_resolve, reject) => {
      const url = new URL(rawUrl);
      const signal = options.signal;
      if (url.hostname === "news.google.com") rssRequests += 1;
      else upstreamSignals.push(signal);
      signal.addEventListener("abort", () => {
        if (url.hostname !== "news.google.com") upstreamAbortCount += 1;
        reject(signal.reason);
      }, { once: true });
    }),
  });

  const pending = service.search("cancel this public search", { signal: controller.signal });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(upstreamSignals.length, 2, "SearXNG and DuckDuckGo adapters should both be running in parallel");
  assert.ok(upstreamSignals.every((signal) => signal instanceof AbortSignal));
  controller.abort(new Error("Client disconnected before public search completed."));
  await assert.rejects(pending, /Client disconnected before public search completed/);
  assert.equal(upstreamSignals.every((signal) => signal.aborted), true);
  assert.equal(upstreamAbortCount, 2, "both active upstream HTTP requests must receive cancellation");
  assert.equal(rssRequests, 0, "the news-only fallback must not start after cancellation");
});


test("identical concurrent searches share one provider fan-out and isolate caller cancellation", async () => {
  let calls = 0;
  let markStarted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  let releaseSearch;
  let upstreamSignal;
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "shared-public-index", name: "Shared public index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: ({ signal }) => {
        calls += 1;
        upstreamSignal = signal;
        markStarted();
        return new Promise((resolve, reject) => {
          releaseSearch = resolve;
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
    }],
    fetchImpl: async () => { throw new Error("RSS fallback should not run when a shared adapter returns a result."); },
  });
  const firstController = new AbortController();
  const secondController = new AbortController();
  const first = service.search("central bank policy update", { signal: firstController.signal });
  await started;
  const second = service.search("  CENTRAL BANK   POLICY UPDATE  ", { signal: secondController.signal });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls, 1, "case and whitespace-normalized equivalent queries must share the same provider fan-out");
  firstController.abort(new Error("First client disconnected."));
  await assert.rejects(first, /First client disconnected/);
  assert.equal(upstreamSignal.aborted, false,
    "one disconnected caller must not cancel a search still needed by another caller");

  releaseSearch([{
    title: "Central bank policy update",
    url: "https://regulator.example/policy-update",
    snippet: "Official policy announcement.",
  }]);
  const result = await second;
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].url, "https://regulator.example/policy-update");
  assert.equal(upstreamSignal.aborted, false);
  assert.equal(calls, 1);

  const cached = await service.search("central bank policy update");
  assert.equal(cached.cache.hit, true);
  assert.equal(calls, 1, "the completed result must still populate the ordinary search cache");
  assert.notEqual(cached.results, result.results,
    "coalesced subscribers must receive independent result containers");
});

test("a shared public search aborts upstream only after its final subscriber disconnects", async () => {
  let calls = 0;
  let markStarted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  let upstreamSignal;
  let abortCount = 0;
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "shared-abort-index", name: "Shared abort index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: ({ signal }) => {
        calls += 1;
        upstreamSignal = signal;
        markStarted();
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            abortCount += 1;
            reject(signal.reason);
          }, { once: true });
        });
      },
    }],
    fetchImpl: async () => { throw new Error("RSS fallback must not start after every subscriber disconnects."); },
  });
  const firstController = new AbortController();
  const secondController = new AbortController();
  const first = service.search("public research cancellation test", { signal: firstController.signal });
  await started;
  const second = service.search("public research cancellation test", { signal: secondController.signal });
  await new Promise((resolve) => setImmediate(resolve));

  firstController.abort(new Error("First subscriber left."));
  await assert.rejects(first, /First subscriber left/);
  assert.equal(upstreamSignal.aborted, false);
  secondController.abort(new Error("Last subscriber left."));
  await assert.rejects(second, /Last subscriber left/);
  assert.equal(upstreamSignal.aborted, true,
    "the shared upstream signal must abort after the final subscriber leaves");
  assert.equal(abortCount, 1);
  assert.equal(calls, 1);
});

test("distinct public searches respect the active-search ceiling while duplicates share a slot", async () => {
  const calls = [];
  let markAlphaStarted;
  const alphaStarted = new Promise((resolve) => { markAlphaStarted = resolve; });
  let resolveAlpha;
  const service = createFreeWebSearchService({
    maxConcurrentSearches: 1,
    sourceAdapters: [{
      id: "bounded-public-index", name: "Bounded public index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: ({ query }) => {
        calls.push(query);
        if (query.toLowerCase() === "alpha research") {
          markAlphaStarted();
          return new Promise((resolve) => { resolveAlpha = resolve; });
        }
        return [{
          title: query + " result",
          url: "https://public.example/" + encodeURIComponent(query),
          snippet: "Public result.",
        }];
      },
    }],
    fetchImpl: async () => { throw new Error("RSS fallback should not run after a source result."); },
  });

  const first = service.search("alpha research");
  await alphaStarted;
  const duplicate = service.search("  ALPHA   RESEARCH  ");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(calls.length, 1, "an equivalent query must join the occupied unique-search slot");
  assert.equal(service.status().activeSearches, 1);
  assert.equal(service.status().maxConcurrentSearches, 1);
  assert.equal(service.status().searchConcurrencyScope,
    "process-local; each server process enforces its own active-search ceiling");
  await assert.rejects(
    service.search("beta research"),
    (error) => error.code === "search_busy" && error.statusCode === 503,
    "a distinct query must be rejected with a retryable capacity error while the ceiling is reached",
  );

  resolveAlpha([{
    title: "Alpha research result",
    url: "https://public.example/alpha",
    snippet: "Alpha source.",
  }]);
  const [firstResult, duplicateResult] = await Promise.all([first, duplicate]);
  assert.equal(firstResult.results[0].url, "https://public.example/alpha");
  assert.equal(duplicateResult.results[0].url, "https://public.example/alpha");
  assert.equal(service.status().activeSearches, 0);

  const beta = await service.search("beta research");
  assert.equal(beta.results[0].url, "https://public.example/beta%20research");
  assert.deepEqual(calls, ["alpha research", "beta research"]);
  assert.equal(service.status().activeSearches, 0);
});

test("a fully cancelled unique search releases its concurrency slot for the next query", async () => {
  let markStarted;
  const started = new Promise((resolve) => { markStarted = resolve; });
  let upstreamSignal;
  const service = createFreeWebSearchService({
    maxConcurrentSearches: 1,
    timeoutMs: 1_000,
    sourceAdapters: [{
      id: "slot-release-index", name: "Slot release index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: ({ query, signal }) => {
        if (query === "cancel this search") {
          upstreamSignal = signal;
          markStarted();
          return new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          });
        }
        return [{
          title: "Recovered next query",
          url: "https://public.example/next-query",
          snippet: "The slot was released.",
        }];
      },
    }],
    fetchImpl: async () => { throw new Error("RSS fallback must not run after a successful adapter."); },
  });
  const controller = new AbortController();
  const cancelled = service.search("cancel this search", { signal: controller.signal });
  await started;
  assert.equal(service.status().activeSearches, 1);
  controller.abort(new Error("The only requester disconnected."));
  await assert.rejects(cancelled, /only requester disconnected/);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(upstreamSignal.aborted, true);
  assert.equal(service.status().activeSearches, 0,
    "the cancelled unique search must release its slot after upstream cancellation settles");

  const next = await service.search("next query");
  assert.equal(next.results[0].url, "https://public.example/next-query");
  assert.equal(service.status().activeSearches, 0);
});

test("a failed unique public search releases its concurrency slot for a later query", async () => {
  let calls = 0;
  const service = createFreeWebSearchService({
    maxConcurrentSearches: 1,
    sourceAdapters: [{
      id: "failure-release-index", name: "Failure release index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async ({ query }) => {
        calls += 1;
        if (query === "provider failure query") {
          const error = new Error("Public index temporarily unavailable.");
          error.code = "search_node_unavailable";
          throw error;
        }
        return [{
          title: "Recovery query result",
          url: "https://public.example/recovered",
          snippet: "The recovery query was admitted and returned a matching public source.",
        }];
      },
    }],
    fetchImpl: async () => { throw new Error("The RSS fallback is also unavailable."); },
  });

  await assert.rejects(
    service.search("provider failure query"),
    (error) => error.code === "search_unavailable",
  );
  assert.equal(service.status().activeSearches, 0,
    "a rejected provider/RSS fan-out must release its unique-search slot");
  const next = await service.search("recovery query");
  assert.equal(next.results[0].url, "https://public.example/recovered");
  assert.equal(service.status().activeSearches, 0);
  assert.equal(calls, 2);
});

test("public search concurrency limit rejects invalid configuration", () => {
  assert.throws(
    () => createFreeWebSearchService({ maxConcurrentSearches: 0 }),
    /maxConcurrentSearches must be a positive integer/,
  );
  assert.throws(
    () => createFreeWebSearchService({ maxConcurrentSearches: 1.5 }),
    /maxConcurrentSearches must be a positive integer/,
  );
});

test("DuckDuckGo HTML fallback enforces the upstream response cap before reading oversized bodies", async () => {
  let duckDuckGoBodyRead = false;
  let duckDuckGoBodyCancelled = false;
  const requested = [];
  const service = createFreeWebSearchService({
    instances: ["https://offline.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      requested.push(url.hostname);
      if (url.hostname === "offline.example.test") throw new Error("SearXNG unavailable");
      if (url.hostname === "html.duckduckgo.com") {
        return {
          ok: true,
          status: 200,
          headers: {
            get: (name) => name.toLowerCase() === "content-type"
              ? "text/html; charset=utf-8"
              : name.toLowerCase() === "content-length" ? "1000001" : null,
          },
          body: { cancel: async () => { duckDuckGoBodyCancelled = true; } },
          text: async () => { duckDuckGoBodyRead = true; return "x".repeat(1_000_001); },
        };
      }
      if (url.hostname === "news.google.com") throw new Error("News-only fallback unavailable");
      throw new Error("Unexpected upstream host: " + url.hostname);
    },
  });

  await assert.rejects(
    service.search("oversized public search response"),
    (error) => error.code === "search_unavailable",
  );
  assert.ok(requested.includes("html.duckduckgo.com"));
  assert.equal(duckDuckGoBodyRead, false,
    "A declared oversized body must be rejected before response.text() buffers it.");
  assert.equal(duckDuckGoBodyCancelled, true,
    "The oversized response body must be cancelled.");
  assert.equal(
    service.status().sourceRegistry.find((source) => source.id === "duckduckgo-html").health.lastStatus,
    "unavailable",
  );
});

test("ranks search results by query relevance before provider agreement", async () => {
  const repeatedButOffTopic = {
    title: "RBI repo career opportunities and recruitment notice",
    url: "https://careers.example/rbi-repo",
    snippet: "Reserve Bank jobs, eligibility and recruitment schedule.",
  };
  const service = createFreeWebSearchService({
    sourceAdapters: [
      {
        id: "primary-search", name: "Primary public search",
        type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
        run: async () => [
          repeatedButOffTopic,
          {
            title: "RBI repo rate policy decision for India",
            url: "https://policy.example/rbi-repo-rate",
            snippet: "The latest Reserve Bank monetary policy decision and repo rate.",
          },
          {
            title: "India RBI repo rate policy update",
            url: "https://news.example/india-rbi-rate",
            snippet: "A public report on the Reserve Bank repo rate decision.",
          },
          {
            title: "Reserve Bank of India repo rate policy circular",
            url: "https://rbi.example/policy-circular",
            snippet: "Official circular covering the repo rate and monetary policy.",
          },
        ],
      },
      {
        id: "secondary-search", name: "Secondary public search",
        type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
        run: async () => [repeatedButOffTopic],
      },
    ],
    fetchImpl: async () => { throw new Error("RSS fallback should not be used when search adapters return results"); },
  });

  const result = await service.search("What is RBI repo rate policy in India?");
  assert.deepEqual(
    result.results.map((item) => item.url),
    [
      "https://policy.example/rbi-repo-rate",
      "https://news.example/india-rbi-rate",
      "https://rbi.example/policy-circular",
    ],
    "Only leads matching enough of the query should be returned to Entity Core.",
  );
  assert.equal(result.resultCount, 3);
  assert.equal(result.withheldLowRelevanceCount, 1);
  assert.equal(result.results.some((item) => item.url === "https://careers.example/rbi-repo"), false);
  assert.match(result.warning, /low-relevance.*withheld/i);
});

test("accepts a result at exactly half-query term coverage", async () => {
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "coverage-boundary-search", name: "Coverage boundary public search",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [
        {
          title: "RBI repo overview",
          url: "https://policy.example/rbi-repo-policy",
          snippet: "A short regulatory update.",
        },
        {
          title: "RBI careers and recruitment",
          url: "https://careers.example/rbi-jobs",
          snippet: "Job opportunities and recruitment eligibility.",
        },
      ],
    }],
    fetchImpl: async () => { throw new Error("RSS fallback should not be used when a public adapter returns results"); },
  });

  const result = await service.search("RBI repo rate policy");
  assert.deepEqual(
    result.results.map((item) => item.url),
    ["https://policy.example/rbi-repo-policy"],
    "exactly two of four meaningful query terms meet the half-coverage threshold while a one-term outlier is withheld",
  );
  assert.equal(result.withheldLowRelevanceCount, 1);
  assert.match(result.warning, /low-relevance.*withheld/i);
});

test("does not treat an abbreviation embedded in a longer word as an exact phrase", async () => {
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "substring-collision-search", name: "Substring collision public search",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [{
        title: "Orbital careers and recruitment",
        url: "https://careers.example/orbital-roles",
        snippet: "A job listing for space engineering roles.",
      }],
    }],
    fetchImpl: async () => { throw new Error("RSS fallback should not be used when an adapter returns a result"); },
  });

  const result = await service.search("RBI");
  assert.equal(result.resultCount, 0);
  assert.deepEqual(result.results, []);
  assert.equal(result.withheldLowRelevanceCount, 1);
  assert.match(result.warning, /no public result met the relevance threshold/i);
});

test("withholds every low-relevance result when no provider returns a strong candidate", async () => {
  let rssRequests = 0;
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "single-public-search", name: "Single public search",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [{
        title: "Campus recruitment and career opportunities",
        url: "https://careers.example/openings",
        snippet: "Apply for available jobs and review recruitment eligibility.",
      }],
    }],
    fetchImpl: async (rawUrl) => {
      if (new URL(rawUrl).hostname === "news.google.com") rssRequests += 1;
      throw new Error("RSS fallback should not be used for an ordinary research query.");
    },
  });

  const result = await service.search("RBI repo rate policy India");
  assert.equal(result.status, "ok");
  assert.equal(result.resultCount, 0);
  assert.deepEqual(result.results, []);
  assert.equal(result.withheldLowRelevanceCount, 1);
  assert.match(result.warning, /no public result met the relevance threshold/i);
  assert.match(result.warning, /no search lead was passed to Entity Core/i);
  assert.equal(rssRequests, 0, "ordinary research with no news intent and no date window must not invoke news RSS");
});



test("uses the news-only RSS fallback for explicit news intent when all HTML leads fail relevance", async () => {
  const fixedNow = Date.parse("2026-12-29T12:00:00.000Z");
  const requestedUrls = [];
  const xml = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss><channel><item>'
    + '<title>RBI monetary policy latest news - Example Finance</title>'
    + '<link>https://news.google.com/rss/articles/rbi-news-update</link>'
    + '<pubDate>Mon, 28 Dec 2026 09:00:00 GMT</pubDate>'
    + '<description>RBI monetary policy latest news and official central bank update.</description>'
    + '<source url="https://finance.example.test/">Example Finance</source>'
    + '</item></channel></rss>';
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "irrelevant-html-index", name: "Irrelevant HTML index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [{
        title: "Campus recruitment and career opportunities",
        url: "https://careers.example.test/openings",
        snippet: "Apply for available jobs and review recruitment eligibility.",
      }],
    }],
    fetchImpl: async (rawUrl) => {
      requestedUrls.push(rawUrl);
      assert.equal(new URL(rawUrl).hostname, "news.google.com");
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/rss+xml; charset=utf-8" },
        text: async () => xml,
      };
    },
    now: () => fixedNow,
  });

  const result = await service.search("RBI monetary policy latest news");

  assert.equal(requestedUrls.length, 1);
  assert.equal(result.newsOnlyFallback, true);
  assert.equal(result.provider, "Free public RSS search");
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].url, "https://news.google.com/rss/articles/rbi-news-update");
  assert.equal(result.results[0].engine, "Example Finance");
  assert.equal(result.searchSources.find((source) => source.id === "google-news-rss")?.status, "ok");
  assert.match(result.warning, /News-only fallback/);
});

test("uses news-only RSS after irrelevant HTML leads when an explicit publication window is requested", async () => {
  const fixedNow = Date.parse("2026-12-29T12:00:00.000Z");
  const requestedUrls = [];
  const xml = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss><channel><item>'
    + '<title>RBI repo rate policy unchanged - Example Finance</title>'
    + '<link>https://news.google.com/rss/articles/rbi-repo-rate</link>'
    + '<pubDate>Tue, 15 Dec 2026 09:00:00 GMT</pubDate>'
    + '<description>India RBI repo rate policy update from the central bank.</description>'
    + '<source url="https://finance.example.test/">Example Finance</source>'
    + '</item></channel></rss>';
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "irrelevant-html-index", name: "Irrelevant HTML index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [{
        title: "Campus recruitment and career opportunities",
        url: "https://careers.example.test/openings",
        snippet: "Apply for available jobs and review recruitment eligibility.",
      }],
    }],
    fetchImpl: async (rawUrl) => {
      requestedUrls.push(rawUrl);
      const url = new URL(rawUrl);
      assert.equal(url.hostname, "news.google.com");
      assert.match(url.searchParams.get("q"), /when:1m/);
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/rss+xml; charset=utf-8" },
        text: async () => xml,
      };
    },
    now: () => fixedNow,
  });

  const result = await service.search("RBI repo rate policy India", { timeRange: "month" });

  assert.equal(requestedUrls.length, 1);
  assert.equal(result.newsOnlyFallback, true);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].url, "https://news.google.com/rss/articles/rbi-repo-rate");
  assert.equal(result.results[0].timeRangeStatus, "within_requested_range");
  assert.equal(result.withheldLowRelevanceCount, 1);
  assert.match(result.warning, /News-only fallback/);
});

test("keeps news search completed when second-stage RSS fallback is unavailable", async () => {
  const fixedNow = Date.parse("2026-12-29T12:00:00.000Z");
  const requestedUrls = [];
  const service = createFreeWebSearchService({
    sourceAdapters: [{
      id: "irrelevant-html-index", name: "Irrelevant HTML index",
      type: "public_metasearch_node", accessMode: "anonymous_public_http", requiresApiKey: false,
      run: async () => [{
        title: "Campus recruitment and career opportunities",
        url: "https://careers.example.test/openings",
        snippet: "Apply for available jobs and review recruitment eligibility.",
      }],
    }],
    fetchImpl: async (rawUrl) => {
      requestedUrls.push(rawUrl);
      assert.equal(new URL(rawUrl).hostname, "news.google.com");
      throw new Error("Google News RSS is temporarily unavailable.");
    },
    now: () => fixedNow,
  });

  const result = await service.search("RBI monetary policy latest news");

  assert.equal(requestedUrls.length, 1);
  assert.equal(result.status, "ok",
    "an unavailable second-stage RSS fallback must not turn a completed low-relevance search into a 503");
  assert.equal(result.newsOnlyFallback, false);
  assert.equal(result.resultCount, 0);
  assert.deepEqual(result.results, [],
    "the irrelevant HTML candidate must remain withheld when RSS is unavailable");
  assert.equal(result.withheldLowRelevanceCount, 1);
  assert.equal(result.searchSources.find((source) => source.id === "google-news-rss")?.status, "unavailable");
  assert.match(result.warning, /no public result met the relevance threshold/i);
  assert.match(result.warning, /Google News RSS was unavailable during the news-only fallback/i);
  assert.match(result.warning, /low-relevance general-web leads remained withheld/i);
});

test("cancelling while public search response bodies are streaming aborts active readers and skips RSS fallback", async () => {
  const controller = new AbortController();
  const bodyReaders = [];
  let markReadersStarted;
  const readersStarted = new Promise((resolve) => { markReadersStarted = resolve; });
  let rssRequests = 0;
  let bodyAbortCount = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    timeoutMs: 1_000,
    fetchImpl: async (rawUrl, options = {}) => {
      const hostname = new URL(rawUrl).hostname;
      if (hostname === "news.google.com") {
        rssRequests += 1;
        throw new Error("RSS fallback must not run after owner cancellation.");
      }
      const signal = options.signal;
      assert.ok(signal instanceof AbortSignal, "each upstream response must receive its bounded request signal");
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null },
        body: {
          getReader() {
            let rejectRead;
            const pendingRead = new Promise((_resolve, reject) => { rejectRead = reject; });
            signal.addEventListener("abort", () => {
              bodyAbortCount += 1;
              rejectRead(signal.reason instanceof Error ? signal.reason : new Error("Upstream body was aborted."));
            }, { once: true });
            bodyReaders.push({ signal, pendingRead });
            if (bodyReaders.length === 2) markReadersStarted();
            return {
              read: () => pendingRead,
              cancel: async () => {},
              releaseLock: () => {},
            };
          },
        },
      };
    },
  });

  const pending = service.search("cancel while reading upstream response bodies", {
    signal: controller.signal,
  });
  await readersStarted;
  assert.equal(bodyReaders.length, 2, "both parallel providers must have entered response-body streaming");
  controller.abort(new Error("Owner cancelled during public search body streaming."));

  await assert.rejects(pending, /Owner cancelled during public search body streaming/);
  assert.ok(bodyReaders.every(({ signal }) => signal.aborted),
    "cancellation after headers arrive must still abort both body-read signals");
  assert.equal(bodyAbortCount, 2, "both active response bodies must observe cancellation");
  assert.equal(rssRequests, 0, "news fallback must not start after cancellation during body streaming");
});


test("does not parse challenge-page headings as SearXNG search evidence", async () => {
  let jsonRequests = 0;
  const challengeHtml = '<html><head><title>Cloudflare security check</title></head><body>'
    + '<h1>Checking your browser</h1>'
    + '<h2><a href="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/">'
    + 'Continue after human verification</a></h2>'
    + '<p>Complete the security challenge to continue.</p></body></html>';
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") {
        if (url.searchParams.get("format") === "json") jsonRequests += 1;
        return textResponse(challengeHtml);
      }
      if (url.hostname === "html.duckduckgo.com") {
        return textResponse('<html><body><div class="no-results__message">No results found for this query.</div></body></html>');
      }
      if (url.hostname === "news.google.com") {
        return textResponse("<rss><channel></channel></rss>", "application/rss+xml; charset=utf-8");
      }
      throw new Error("Unexpected upstream host: " + url.hostname);
    },
  });

  const result = await service.search("Reserve Bank of India policy");

  assert.equal(result.searchSources[0].status, "unavailable",
    "challenge markup containing a heading/link must not be mistaken for a public result");
  assert.equal(result.results.length, 0,
    "an access-check destination must never become a research source");
  assert.equal(jsonRequests, 0,
    "a CAPTCHA/access challenge must not trigger a response-format retry");
});

test("keeps legitimate SearXNG results that mention Cloudflare and CAPTCHA", async () => {
  let jsonRequests = 0;
  const resultHtml = '<html><head><title>Public search results</title></head><body>'
    + '<h2><a href="https://docs.example.test/cloudflare-dns">Cloudflare Challenge Platform configuration guide</a></h2>'
    + '<p class="content">Review CAPTCHA settings and Cloudflare Challenge Platform documentation when configuring the security dashboard.</p>'
    + '</body></html>';
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") {
        if (url.searchParams.get("format") === "json") jsonRequests += 1;
        return textResponse(resultHtml);
      }
      if (url.hostname === "html.duckduckgo.com") {
        return textResponse('<html><body><div class="no-results__message">No results found for this query.</div></body></html>');
      }
      if (url.hostname === "news.google.com") {
        return textResponse("<rss><channel></channel></rss>", "application/rss+xml; charset=utf-8");
      }
      throw new Error("Unexpected upstream host: " + url.hostname);
    },
  });

  const result = await service.search("Cloudflare DNS CAPTCHA configuration");

  assert.equal(result.resultCount, 1,
    "ordinary search-result content about Cloudflare and CAPTCHA must not be classified as an access challenge");
  assert.equal(result.results[0].title, "Cloudflare Challenge Platform configuration guide");
  assert.equal(result.searchSources[0].status, "ok");
  assert.equal(jsonRequests, 0,
    "a healthy HTML result page must not trigger the JSON fallback");
});

test("retries an unparseable SearXNG HTML page through that same instance's enabled JSON API", async () => {
  const requests = [];
  const unrecognizedHtml = '<html><head><title>Updated search theme</title></head>'
    + '<body><main><div class="web-result"><a href="https://publisher.example.test/rbi-policy">'
    + 'Result markup no longer matches the supported HTML selectors.</a></div></main></body></html>';
  const jsonPayload = {
    results: [{
      title: "Reserve Bank of India monetary policy decision",
      url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=policy",
      content: "Reserve Bank of India monetary policy decision and repo rate statement.",
      pubdate: "2026-12-29 10:30:00+0000",
      engines: ["google"],
    }],
  };
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl, options = {}) => {
      const url = new URL(rawUrl);
      requests.push({ url, headers: options.headers ?? {} });
      if (url.hostname === "search.example.test" && !url.searchParams.has("format")) {
        return textResponse(unrecognizedHtml);
      }
      if (url.hostname === "search.example.test" && url.searchParams.get("format") === "json") {
        assert.equal(options.headers?.accept, "application/json");
        return textResponse(JSON.stringify(jsonPayload), "application/json; charset=utf-8");
      }
      if (url.hostname === "html.duckduckgo.com") {
        return textResponse('<html><body><div class="no-results__message">No results found for this query.</div></body></html>');
      }
      throw new Error("Unexpected upstream request: " + url.toString());
    },
    now: () => Date.parse("2026-12-30T12:00:00.000Z"),
  });

  const result = await service.search("Reserve Bank of India monetary policy");

  const htmlRequest = requests.find(item => item.url.hostname === "search.example.test" && !item.url.searchParams.has("format"));
  const jsonRequest = requests.find(item => item.url.hostname === "search.example.test" && item.url.searchParams.get("format") === "json");
  assert.ok(htmlRequest, "the ordinary public SearXNG HTML request remains first");
  assert.ok(jsonRequest, "the JSON retry is used only after the HTML parser cannot extract results");
  assert.equal(jsonRequest.url.searchParams.get("q"), "Reserve Bank of India monetary policy");
  assert.equal(jsonRequest.url.searchParams.get("time_range"), null);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "Reserve Bank of India monetary policy decision");
  assert.equal(result.results[0].snippet, "Reserve Bank of India monetary policy decision and repo rate statement.");
  assert.equal(result.results[0].engine, "search.example.test JSON results");
  assert.equal(result.results[0].publishedDate, "2026-12-29T10:30:00.000Z");
  assert.equal(result.results[0].publicationDateStatus, "available");
  assert.equal(result.searchSources[0].status, "ok");
  assert.equal(result.searchSources[0].name, "search.example.test (SearXNG public search)");
  assert.deepEqual(result.results[0].searchProviders, ["search.example.test (SearXNG public search)"]);
  assert.equal(result.searchSources[1].status, "no_results");
  assert.equal(result.newsOnlyFallback, false);
});

test("classifies an empty SearXNG JSON array as no-results but unsafe-only rows as unavailable", async () => {
  async function searchWithJsonResults(results) {
    const service = createFreeWebSearchService({
      instances: ["https://search.example.test"],
      fetchImpl: async (rawUrl) => {
        const url = new URL(rawUrl);
        if (url.hostname === "search.example.test" && url.searchParams.get("format") !== "json") {
          return textResponse('<html><body><main class="new-theme"><p>Theme changed.</p></main></body></html>');
        }
        if (url.hostname === "search.example.test" && url.searchParams.get("format") === "json") {
          return textResponse(JSON.stringify({ results }), "application/json; charset=utf-8");
        }
        if (url.hostname === "html.duckduckgo.com") {
          return textResponse('<html><body><div class="no-results__message">No results found for this query.</div></body></html>');
        }
        if (url.hostname === "news.google.com") {
          return textResponse("<rss><channel></channel></rss>", "application/rss+xml; charset=utf-8");
        }
        throw new Error("Unexpected upstream host: " + url.hostname);
      },
    });
    return service.search("RBI public monetary policy");
  }

  const empty = await searchWithJsonResults([]);
  assert.equal(empty.searchSources[0].status, "no_results");

  const unsafeOnly = await searchWithJsonResults([
    { title: "Unsafe destination", url: "javascript:alert(1)", content: "RBI policy" },
    { title: "Missing URL", content: "RBI policy" },
  ]);
  assert.equal(unsafeOnly.searchSources[0].status, "unavailable",
    "malformed or unsafe-only results must not be reported as a legitimate empty search");
  assert.equal(unsafeOnly.searchSources[1].status, "no_results");
  assert.equal(unsafeOnly.newsOnlyFallback, true);
  assert.match(unsafeOnly.warning, /No general-web or news-only RSS story passed the relevance and publication-date checks/i);
});

test("SearXNG and DuckDuckGo explicit empty-result pages are recorded as no results", async () => {
  const searxNoResultsPage = '<html><body><div class="dialog-error" role="alert">'
    + '<p><strong>Sorry!</strong></p>'
    + "<p>we didn't find any results. Please use another query or search in more categories.</p>"
    + '</div></body></html>';
  const duckDuckGoNoResultsPage = '<html><body><div class="no-results__message">'
    + 'No results found for this query.</div></body></html>';
  const emptyRss = '<rss><channel></channel></rss>';
  let jsonFallbackRequests = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") {
        if (url.searchParams.get("format") === "json") jsonFallbackRequests += 1;
        return textResponse(searxNoResultsPage);
      }
      if (url.hostname === "html.duckduckgo.com") return textResponse(duckDuckGoNoResultsPage);
      if (url.hostname === "news.google.com") {
        return textResponse(emptyRss, "application/rss+xml; charset=utf-8");
      }
      throw new Error("Unexpected search host: " + url.hostname);
    },
  });

  const result = await service.search("an intentionally unmatched public query");
  assert.equal(result.resultCount, 0);
  assert.deepEqual(result.searchSources.map((source) => source.status), ["no_results", "no_results", "no_results"]);
  const status = service.status();
  assert.equal(status.sourceRegistry.every((source) => source.health.lastStatus === "no_results"), true);
  assert.equal(jsonFallbackRequests, 0,
    "an explicit no-results HTML page must not trigger an unnecessary JSON retry");
  assert.equal(status.fallbackAdapters[0].health.lastStatus, "no_results");
});

test("unrecognized HTML and DuckDuckGo anomaly pages are unavailable, not no-results", async () => {
  const accessPage = '<html><head><title>Access check</title></head><body>'
    + '<h1>One more step</h1><p>Access check failed.</p>'
    + '<p>Help: an ordinary page may contain the words "No results found".</p></body></html>';
  const duckDuckGoAnomalyPage = '<html><body><div class="anomaly-modal__box">'
    + 'Bots use DuckDuckGo too. Please try again later.</div></body></html>';
  let jsonFallbackRequests = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") {
        if (url.searchParams.get("format") === "json") jsonFallbackRequests += 1;
        return textResponse(accessPage);
      }
      if (url.hostname === "html.duckduckgo.com") return textResponse(duckDuckGoAnomalyPage, "text/html; charset=utf-8", 202);
      if (url.hostname === "news.google.com") {
        throw new Error("The news fallback is unavailable in this test.");
      }
      throw new Error("Unexpected search host: " + url.hostname);
    },
  });

  await assert.rejects(
    service.search("an access page is not an empty search result"),
    (error) => error?.code === "search_unavailable",
  );
  const status = service.status();
  assert.equal(status.sourceRegistry.every((source) => source.health.lastStatus === "unavailable"), true);
  assert.equal(status.sourceRegistry.some((source) => source.health.lastStatus === "no_results"), false);
  assert.equal(status.fallbackAdapters[0].health.lastStatus, "unavailable");
  assert.equal(jsonFallbackRequests, 0,
    "an access-check page must not trigger a JSON request that could bypass an operator challenge");
});

test("parses scoped result-title class links outside h2 and h3 headings", async () => {
  const resultPage = '<html><body><article class="result">'
    + '<a class="result-title" href="https://finance.example.test/rbi-policy">RBI monetary policy</a>'
    + '<p class="content">Reserve Bank of India monetary policy decision and repo rate update.</p>'
    + '</article></body></html>';
  const noResultsPage = '<html><body><div class="no-results__message">'
    + 'No results found for this query.</div></body></html>';
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") return textResponse(resultPage);
      if (url.hostname === "html.duckduckgo.com") return textResponse(noResultsPage);
      throw new Error("Unexpected search host: " + url.hostname);
    },
  });

  const result = await service.search("RBI monetary policy");
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "RBI monetary policy");
  assert.equal(result.results[0].url, "https://finance.example.test/rbi-policy");
  assert.equal(result.results[0].snippet, "Reserve Bank of India monetary policy decision and repo rate update.");
  assert.equal(result.searchSources[0].status, "ok");
  assert.equal(result.searchSources[1].status, "no_results");
  assert.equal(result.newsOnlyFallback, false);
});

test("SearXNG body-read failures are recorded as unavailable rather than no results", async () => {
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") {
        return bodyReadFailureResponse("text/html; charset=utf-8");
      }
      if (url.hostname === "html.duckduckgo.com") {
        return jsonResponse({ results: [{
          title: "RBI repo rate policy update",
          url: "https://policy.example.test/rbi-repo-rate",
          content: "Reserve Bank of India repo rate policy update.",
        }] });
      }
      throw new Error("Unexpected upstream host: " + url.hostname);
    },
  });

  const result = await service.search("RBI repo rate policy");
  const source = result.searchSources.find((item) => item.id.startsWith("searxng-"));
  const health = service.status().sourceRegistry.find((item) => item.id.startsWith("searxng-"));
  assert.equal(source?.status, "unavailable",
    "a truncated or failed upstream body is not evidence that the search provider found zero results");
  assert.equal(health?.health.lastStatus, "unavailable",
    "provider health must preserve the upstream body-read failure");
  assert.ok(result.results.some((item) => item.url === "https://policy.example.test/rbi-repo-rate"),
    "other usable public providers may still return valid leads");
});

test("Google News RSS body-read failures remain unavailable instead of becoming a false empty search", async () => {
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (rawUrl) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test") {
        return bodyReadFailureResponse("text/html; charset=utf-8");
      }
      if (url.hostname === "html.duckduckgo.com") {
        throw new Error("DuckDuckGo is unreachable.");
      }
      if (url.hostname === "news.google.com") {
        return bodyReadFailureResponse("application/rss+xml; charset=utf-8");
      }
      throw new Error("Unexpected upstream host: " + url.hostname);
    },
  });

  await assert.rejects(
    service.search("RBI repo rate policy"),
    (error) => error?.code === "search_unavailable",
    "failed response streams from every provider must surface source unavailability, not an empty-result success",
  );
  const status = service.status();
  assert.equal(status.sourceRegistry.find((item) => item.id.startsWith("searxng-"))?.health.lastStatus, "unavailable");
  assert.equal(status.sourceRegistry.find((item) => item.id === "duckduckgo-html")?.health.lastStatus, "unavailable");
  assert.equal(status.fallbackAdapters.find((item) => item.id === "google-news-rss")?.health.lastStatus, "unavailable");
});


test("Google News RSS fallback preserves the requested time range and receives the request cancellation signal", async () => {
  const requests = [];
  const rss = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss><channel><item>'
    + '<title>RBI repo rate policy decision</title>'
    + '<link>https://publisher.example.test/rbi-policy</link>'
    + '<description>Reserve Bank of India repo rate policy decision.</description>'
    + '</item></channel></rss>';
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    timeoutMs: 1_000,
    fetchImpl: async (rawUrl, options = {}) => {
      const url = new URL(rawUrl);
      requests.push({ url, signal: options.signal });
      if (url.hostname === "search.example.test" || url.hostname === "html.duckduckgo.com") {
        return {
          ok: true,
          status: 200,
          headers: { get: (name) => name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null },
          text: async () => "<html><body></body></html>",
        };
      }
      if (url.hostname === "news.google.com") {
        return {
          ok: true,
          status: 200,
          headers: { get: (name) => name.toLowerCase() === "content-type" ? "application/rss+xml; charset=utf-8" : null },
          text: async () => rss,
        };
      }
      throw new Error("Unexpected search host: " + url.hostname);
    },
  });

  const result = await service.search("RBI repo rate policy India", { timeRange: "day" });
  const rssRequest = requests.find(({ url }) => url.hostname === "news.google.com");
  assert.ok(rssRequest, "the news-only fallback is attempted after all HTML sources return no results");
  assert.equal(rssRequest.url.searchParams.get("q"), "RBI repo rate policy India when:1d",
    "the requested time range must reach Google News RSS rather than being lost in positional arguments");
  assert.ok(rssRequest.signal instanceof AbortSignal,
    "the bounded fallback request must receive its own AbortSignal");
  assert.equal(result.newsOnlyFallback, true);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].url, "https://publisher.example.test/rbi-policy");
});


test("cancelling during the Google News RSS fallback aborts that in-flight request and preserves the cancellation reason", async () => {
  const controller = new AbortController();
  let markFallbackStarted;
  const fallbackStarted = new Promise((resolve) => { markFallbackStarted = resolve; });
  let fallbackSignal;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    timeoutMs: 1_000,
    fetchImpl: async (rawUrl, options = {}) => {
      const url = new URL(rawUrl);
      if (url.hostname === "search.example.test" || url.hostname === "html.duckduckgo.com") {
        return {
          ok: true,
          status: 200,
          headers: { get: (name) => name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null },
          text: async () => "<html><body></body></html>",
        };
      }
      if (url.hostname === "news.google.com") {
        fallbackSignal = options.signal;
        markFallbackStarted();
        return new Promise((_resolve, reject) => {
          fallbackSignal.addEventListener("abort", () => {
            reject(fallbackSignal.reason instanceof Error
              ? fallbackSignal.reason
              : new Error("RSS fallback request was aborted."));
          }, { once: true });
        });
      }
      throw new Error("Unexpected search host: " + url.hostname);
    },
  });

  const pending = service.search("RBI repo rate policy India", {
    timeRange: "day",
    signal: controller.signal,
  });
  await fallbackStarted;
  assert.ok(fallbackSignal instanceof AbortSignal,
    "the active RSS fetch must receive the bounded child signal");
  controller.abort(new Error("Owner stopped the in-flight Google News fallback."));
  await assert.rejects(pending, /Owner stopped the in-flight Google News fallback/);
  assert.equal(fallbackSignal.aborted, true,
    "cancelling the parent search must abort the in-flight RSS fallback request");
});
