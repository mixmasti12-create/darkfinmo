import test from "node:test";
import assert from "node:assert/strict";
import { createFreeWebSearchService } from "./web-search.mjs";

function jsonResponse(payload) {
  return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => payload, text: async () => JSON.stringify(payload) };
}
test("searches a no-key public metasearch node and normalizes results safely", async () => {
  let called = "";
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => { called = url; return jsonResponse({ results: [
      { title: "Market report", url: "https://example.com/report", content: "Report <b>summary</b>", engines: ["duckduckgo"], publishedDate: "2026-10-15" },
      { title: "Bad URL", url: "javascript:alert(1)", content: "unsafe" },
      { title: "Duplicate", url: "https://example.com/report", content: "duplicate" }
    ]}); },
    now: () => Date.parse("2026-10-16T12:00:00Z")
  });
  const result = await service.search("NSE stocks");
  assert.match(called, /format=json/);
  assert.equal(result.apiKeyRequired, false);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].title, "Market report");
  assert.equal(result.results[0].snippet, "Report summary");
  assert.equal(result.results[0].engine, "duckduckgo");
  assert.equal(result.results[0].url, "https://example.com/report");
  assert.equal(result.results[0].publishedDate, "2026-10-15");
  assert.equal(result.results[0].publicationDateStatus, "available");
  assert.equal(result.results[0].retrievedAt, "2026-10-16T12:00:00.000Z");
  assert.equal(result.retrievedAt, "2026-10-16T12:00:00.000Z");
  assert.equal(result.cache.hit, false);
});
test("passes a validated time range to public metasearch and returns the requested filter", async () => {
  let requestedUrl = "";
  const fixedNow = Date.parse("2026-10-16T12:00:00.000Z");
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => {
      requestedUrl = url;
      return jsonResponse({ results: [{ title: "Fresh market result", url: "https://example.com/fresh", publishedDate: "2026-10-16" }] });
    },
    now: () => fixedNow
  });
  const result = await service.search("market news", { timeRange: "day" });
  assert.equal(new URL(requestedUrl).searchParams.get("time_range"), "day");
  assert.equal(result.timeRange, "day");
  assert.match(result.timeRangeFiltering, /depends on enabled engines/);
  assert.equal(result.results[0].retrievedAt, result.retrievedAt);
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
      return jsonResponse({ results: [{ title: "result", url: "https://example.com/result" }] });
    },
    now: () => Date.parse("2026-10-16T12:00:00Z")
  });
  await service.search("market rates", { timeRange: "day" });
  const month = await service.search("market rates", { timeRange: "month" });
  assert.equal(urls.length, 2);
  assert.equal(new URL(urls[0]).searchParams.get("time_range"), "day");
  assert.equal(new URL(urls[1]).searchParams.get("time_range"), "month");
  assert.equal(month.timeRange, "month");
});
test("falls back to human-readable HTML when a public instance disables JSON", async () => {
  let calls = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async (url) => {
      calls += 1;
      if (url.includes("format=json")) return { ok: false, status: 403, headers: { get: () => "text/html" }, text: async () => "JSON disabled" };
      return { ok: true, status: 200, headers: { get: () => "text/html; charset=utf-8" }, text: async () => '<html><h3><a href="https://finance.example.com/page">Finance result</a></h3></html>' };
    }
  });
  const result = await service.search("finance news");
  assert.equal(calls, 2);
  assert.equal(result.results[0].title, "Finance result");
  assert.equal(result.results[0].publishedDate, null);
  assert.equal(result.results[0].publicationDateStatus, "not_provided");
  assert.equal(typeof result.results[0].retrievedAt, "string");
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
      { title: "Unknown date", url: "https://example.com/unknown", publishedDate: null },
      { title: "Malformed date", url: "https://example.com/bad", publishedDate: "yesterday at noon" },
      { title: "Ambiguous time zone", url: "https://example.com/ambiguous", publishedDate: "2026-10-15T12:00:00" },
      { title: "Invalid calendar date", url: "https://example.com/invalid", publishedDate: "2026-02-30" },
      { title: "ISO timestamp", url: "https://example.com/iso", publishedDate: "2026-10-15T12:30:00+05:30" }
    ]}),
    now: () => time
  });
  const result = await service.search("timestamp validation");
  assert.equal(result.resultCount, 5);
  assert.equal(result.results[0].publicationDateStatus, "not_provided");
  assert.equal(result.results[0].publishedDate, null);
  assert.equal(result.results[1].publicationDateStatus, "invalid_or_unsupported");
  assert.equal(result.results[1].publishedDate, null);
  assert.equal(result.results[2].publicationDateStatus, "invalid_or_unsupported");
  assert.equal(result.results[2].publishedDate, null);
  assert.equal(result.results[3].publicationDateStatus, "invalid_or_unsupported");
  assert.equal(result.results[3].publishedDate, null);
  assert.equal(result.results[4].publicationDateStatus, "available");
  assert.equal(result.results[4].publishedDate, "2026-10-15T07:00:00.000Z");
  assert.ok(result.results.every((item) => item.retrievedAt === result.retrievedAt));
});
test("uses a five-minute cache to avoid repeating external searches", async () => {
  let time = Date.parse("2026-10-16T12:00:00Z");
  let calls = 0;
  const service = createFreeWebSearchService({
    instances: ["https://search.example.test"],
    fetchImpl: async () => { calls += 1; return jsonResponse({ results: [{ title: "one", url: "https://example.com" }] }); },
    now: () => time
  });
  await service.search("market risk");
  time += 12_000;
  const first = await service.search("market risk");
  const next = await service.search("MARKET RISK");
  assert.equal(calls, 1);
  assert.equal(next.cache.hit, true);
  assert.equal(next.cache.ageSeconds, 12);
  assert.equal(next.retrievedAt, first.retrievedAt, "cached results retain their original retrieval timestamp");
  assert.equal(next.results[0].retrievedAt, first.results[0].retrievedAt);
});
test("reports direct search-engine fallbacks when public nodes are unavailable", async () => {
  const service = createFreeWebSearchService({ instances: ["https://search.example.test"], fetchImpl: async () => { throw new Error("offline"); } });
  await assert.rejects(service.search("company earnings"), (e) => e.code === "search_unavailable" && e.statusCode === 503);
  const status = service.status();
  assert.equal(status.apiKeyRequired, false);
  assert.ok(status.directFallbacks.some((x) => x.name === "Google"));
  assert.ok(status.directFallbacks.some((x) => x.name === "DuckDuckGo"));
});
