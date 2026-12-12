import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { searchFreeResearch } from "../src/browser-agent-os/free-research-search.mjs";
import { createTimedAbortController } from "../src/search-request-guard.mjs";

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
  assert.match(calls[0].url, /^\/api\/v1\/research\/search\?q=/);
  assert.equal(new URL(calls[0].url, "https://darkfinmo.example").searchParams.get("q"), "RBI policy circular source update");
  assert.deepEqual(calls[0].options, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { accept: "application/json" },
  });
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

test("search request guard aborts stalled work and can be disposed", async () => {
  const timed = createTimedAbortController(10);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(timed.controller.signal.aborted, true);
  assert.equal(timed.didTimeout(), true);
  timed.dispose();

  const cancelled = createTimedAbortController(100);
  cancelled.dispose();
  cancelled.controller.abort();
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(cancelled.controller.signal.aborted, true);
  assert.equal(cancelled.didTimeout(), false);
});

test("all search surfaces bound requests, cancel stale queries and clean up on unmount", async () => {
  const [market, free, scholarly, social, entityCore] = await Promise.all([
    readFile(new URL("../src/market-history-panel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/free-web-research.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/research-desk.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/social-research.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(market, /createTimedAbortController\(30_000\)/);
  assert.match(market, /signal: request\.controller\.signal/);
  assert.match(market, /activeResearchRequestRef\.current !== request/);
  assert.match(market, /active\?\.controller\.abort\(\)/);
  assert.ok(market.indexOf("previousRequest?.controller.abort()") < market.indexOf("if (cleanQuery.length < 2 || cleanQuery.length > 220)"),
    "Stock Intelligence must cancel an old request before rejecting a new query.");
  assert.match(free, /createTimedAbortController\(15_000\)/);
  assert.match(free, /createTimedAbortController\(25_000\)/);
  assert.match(free, /activeSearchRequestRef\.current !== request/);
  assert.match(free, /activeImportRequestRef\.current !== request/);
  assert.ok(free.indexOf("previousRequest?.controller.abort()") < free.indexOf("if (cleanQuery.length < 2)"),
    "Free web search must cancel an old request before rejecting a new query.");
  assert.match(scholarly, /createTimedAbortController\(15_000\)/);
  assert.match(scholarly, /activeRequest\.current !== request/);
  assert.ok(scholarly.indexOf("previousRequest?.controller.abort()") < scholarly.indexOf("if (cleanQuery.length < 2)"),
    "Scholarly search must cancel an old request before rejecting a new query.");
  assert.match(social, /createTimedAbortController\(15_000\)/);
  assert.match(social, /signal: request\.controller\.signal/);
  assert.match(social, /activeSearchRequestRef\.current !== request/);
  assert.match(social, /searchRequest\?\.controller\.abort\(\)/);
  assert.match(social, /createTimedAbortController\(5_000\)/);
  assert.match(entityCore, /fetchEntityCoreResearchResponse/);
  assert.match(entityCore, /createTimedAbortController\(20_000\)/);
  assert.match(entityCore, /Browser model runtime module import exceeded its 20-second safety limit/);
  assert.match(entityCore, /createTimedAbortController\(timeoutMs\)/);
  assert.match(entityCore, /signal: request\.controller\.signal/);
  assert.match(entityCore, /\},\s*10_000,\s*\)/);
  assert.match(entityCore, /\/api\/v1\/research\/search/);
  assert.match(entityCore, /\/api\/v1\/intelligence\/search/);
  assert.match(entityCore, /\/api\/v1\/research\/world-bank/);
});
