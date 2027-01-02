import test from "node:test";
import assert from "node:assert/strict";
import { searchFreeResearch } from "../src/browser-agent-os/free-research-search.mjs";

function response(payload, ok = true) {
  return { ok, json: async () => payload };
}

test("targeted Data Scout search uses only the same-origin no-key research route", async () => {
  const calls = [];
  const result = await searchFreeResearch("RBI policy circular source update", async (url, options) => {
    calls.push({ url, options });
    return response({
      status: "ok",
      query: "RBI policy circular source update",
      provider: "Free public HTML search",
      searchNode: "search.example.test (HTML)",
      retrievedAt: "2026-12-08T09:30:00.000Z",
      newsOnlyFallback: false,
      warning: "Search excerpts are unverified.",
      results: [{
        title: "RBI circular",
        url: "https://www.rbi.org.in/scripts/NotificationUser.aspx",
        snippet: "An unverified public search excerpt.",
        engine: "SearXNG",
        publishedDate: "2026-12-07",
        publicationDateStatus: "available",
        retrievedAt: "2026-12-08T09:30:00.000Z",
      }],
    });
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/v1/research/search");
  assert.equal(new URL(calls[0].url, "https://darkfinmo.example").search, "");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.credentials, "same-origin");
  assert.equal(calls[0].options.cache, "no-store");
  assert.deepEqual(calls[0].options.headers, { "content-type": "application/json", accept: "application/json" });
  assert.deepEqual(JSON.parse(calls[0].options.body), { query: "RBI policy circular source update" });
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal(calls[0].options.signal.aborted, false);
  assert.equal(result.provider, "Free public HTML search");
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].url, "https://www.rbi.org.in/scripts/NotificationUser.aspx");
  assert.equal(result.results[0].publicationDate, "2026-12-07");
  assert.equal(result.results[0].retrievedAt, "2026-12-08T09:30:00.000Z");
});

test("search normalizes result links and rejects unsafe or duplicate URLs", async () => {
  const result = await searchFreeResearch("Issuer filing recheck", async () => response({
    status: "ok",
    query: "Issuer filing recheck",
    provider: "Free public HTML search",
    searchNode: "DuckDuckGo HTML",
    retrievedAt: "2026-12-08T10:00:00.000Z",
    results: [
      { title: "Safe", url: "https://issuer.example/filing", snippet: "Excerpt", engine: "DDG" },
      { title: "Duplicate", url: "https://issuer.example/filing#section", snippet: "Duplicate", engine: "DDG" },
      { title: "Insecure", url: "http://issuer.example/filing", snippet: "Do not include", engine: "DDG" },
      { title: "Local", url: "https://localhost/admin", snippet: "Do not include", engine: "DDG" },
      { title: "Credential", url: "https://user:pass@issuer.example/filing", snippet: "Do not include", engine: "DDG" },
    ],
  }));
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].title, "Safe");
  assert.equal(result.results[0].publicationDate, null);
  assert.equal(result.results[0].publicationDateStatus, "not_provided_or_unverified");
});

test("search caps evidence leads at three and preserves the news-only fallback warning", async () => {
  const results = Array.from({ length: 6 }, (_, index) => ({
    title: "Article " + index,
    url: "https://publisher.example/article/" + index,
    snippet: "Snippet " + index,
    engine: "Google News RSS",
    publishedDate: null,
    publicationDateStatus: "not_provided",
    retrievedAt: "2026-12-08T10:05:00.000Z",
  }));
  const result = await searchFreeResearch("Central bank statement", async () => response({
    status: "ok",
    query: "Central bank statement",
    provider: "Free public RSS search",
    searchNode: "Google News RSS (news-only fallback)",
    retrievedAt: "2026-12-08T10:05:00.000Z",
    newsOnlyFallback: true,
    warning: "News-only results; check original publisher pages.",
    results,
  }));
  assert.equal(result.results.length, 3);
  assert.equal(result.newsOnlyFallback, true);
  assert.match(result.warning, /News-only/);
});

test("search rejects invalid queries before making a request", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return response({}); };
  await assert.rejects(searchFreeResearch(" ", fetchImpl), /2 to 220 characters/);
  await assert.rejects(searchFreeResearch("x".repeat(221), fetchImpl), /2 to 220 characters/);
  await assert.rejects(searchFreeResearch(null, fetchImpl), /must be text/);
  assert.equal(calls, 0);
});

test("search fails closed on unavailable services, malformed payloads and missing retrieval timestamps", async () => {
  await assert.rejects(searchFreeResearch("issuer update", async () => response({ message: "Free search unavailable." }, false)), /Free search unavailable/);
  await assert.rejects(searchFreeResearch("issuer update", async () => response({ status: "failed", query: "issuer update", results: [] })), /did not match/);
  await assert.rejects(searchFreeResearch("issuer update", async () => response({
    status: "ok", query: "issuer update", results: [{ title: "Missing UTC", url: "https://issuer.example/a" }],
  })), /no valid UTC retrieval timestamp/);
  await assert.rejects(searchFreeResearch("issuer update", async () => { throw new Error("offline"); }), /could not be reached/);
});

test("targeted Data Scout search aborts a stalled same-origin request at its deadline", async () => {
  let observedSignal;
  await assert.rejects(searchFreeResearch(
    "issuer filing stalled request",
    async (_url, options) => {
      observedSignal = options.signal;
      return new Promise((_resolve, reject) => {
        const abort = () => reject(new Error("Fetch aborted by its request signal."));
        options.signal.addEventListener("abort", abort, { once: true });
        if (options.signal.aborted) abort();
      });
    },
    { timeoutMs: 10 },
  ), /exceeded its 10 ms deadline/);
  assert.ok(observedSignal instanceof AbortSignal);
  assert.equal(observedSignal.aborted, true);
});

test("targeted Data Scout search rejects invalid timeout budgets before making a request", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return response({}); };
  await assert.rejects(searchFreeResearch("issuer update", fetchImpl, { timeoutMs: 0 }), /timeout must be an integer/);
  await assert.rejects(searchFreeResearch("issuer update", fetchImpl, { timeoutMs: 60_001 }), /timeout must be an integer/);
  assert.equal(calls, 0);
});


test("targeted Data Scout search never places private query text in its request URL", async () => {
  let observed;
  await searchFreeResearch("Synthetic personal contact screening probe", async (url, options) => {
    observed = { url, options };
    return response({
      status: "ok",
      query: "Synthetic personal contact screening probe",
      retrievedAt: "2026-12-08T09:30:00.000Z",
      results: [],
    });
  });
  assert.equal(observed.url, "/api/v1/research/search");
  assert.equal(new URL(observed.url, "https://darkfinmo.example").search, "");
  assert.equal(observed.options.method, "POST");
  assert.equal(JSON.parse(observed.options.body).query, "Synthetic personal contact screening probe");
});
