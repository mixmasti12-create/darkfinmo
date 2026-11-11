import test from "node:test";
import assert from "node:assert/strict";
import { createMarketHistoryPreviewService } from "./market-history-preview.mjs";

const NOW = Date.parse("2026-10-21T12:00:00.000Z");
function sampleBars() {
  return [
    { timestamp: "2026-10-21T08:00:00.000Z", open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    { timestamp: "2026-10-21T09:00:00.000Z", open: 100, high: 103, low: 100, close: 102, volume: 1100 },
    { timestamp: "2026-10-21T10:00:00.000Z", open: 102, high: 103, low: 100, close: 101, volume: 1200 },
    { timestamp: "2026-10-21T11:00:00.000Z", open: 101, high: 104, low: 101, close: 103, volume: 1300 }
  ];
}
function response(body, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

test("historical preview stays disabled by default until a deployment explicitly enables it", async () => {
  let requests = 0;
  const service = createMarketHistoryPreviewService({
    now: () => NOW,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  assert.equal(service.getSources().enabled, false);
  assert.equal(service.getSources().status, "disabled_by_deployment_config");
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "provider_disabled" && error.statusCode === 503);
  assert.equal(requests, 0);
});

test("free hourly preview returns only derived summary metrics, not raw OHLC bars", async () => {
  let calledUrl = "";
  let calledHeaders;
  const service = createMarketHistoryPreviewService({ enabled: true,
    now: () => NOW,
    fetchImpl: async (url, init) => {
      calledUrl = url;
      calledHeaders = init.headers;
      return response(sampleBars());
    }
  });
  const result = await service.getSummary("aapl");
  assert.equal(calledUrl, "https://getmarkethistory.com/api/v1/bars/stocks/AAPL/1h?format=json");
  assert.equal(calledHeaders.accept, "application/json");
  assert.equal("authorization" in calledHeaders, false);
  assert.equal(result.provider, "Market History");
  assert.equal(result.symbol, "AAPL");
  assert.equal(result.status, "available");
  assert.equal(result.dataMode, "historical_hourly_derived_summary");
  assert.equal(result.interval, "1h");
  assert.equal(result.sample.barsAnalyzed, 4);
  assert.equal(result.sample.windowStart, "2026-10-21T08:00:00.000Z");
  assert.equal(result.sample.windowEnd, "2026-10-21T11:00:00.000Z");
  assert.equal(result.metrics.windowReturnPct, 3);
  assert.ok(result.metrics.hourlyReturnStdDevPct > 0);
  assert.ok(result.metrics.maxDrawdownPct < 0);
  assert.ok(result.metrics.windowRangePct > 0);
  assert.equal(result.rawSeriesIncluded, false);
  assert.equal(result.forecastGenerated, false);
  assert.equal(result.decision, "abstain");
  assert.equal("bars" in result, false);
  assert.equal("observations" in result, false);
  assert.equal("lastClose" in result, false);
  assert.equal("close" in result, false);
});

test("repeat request uses in-memory summary cache and does not fetch again", async () => {
  let requests = 0;
  const service = createMarketHistoryPreviewService({ enabled: true,
    now: () => NOW,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  await service.getSummary("AAPL");
  const cached = await service.getSummary("AAPL");
  assert.equal(requests, 1);
  assert.equal(cached.cache.hit, true);
  assert.equal(cached.cache.ageSeconds, 0);
});

test("source status advertises the free preview limits and raw-series restriction", () => {
  const service = createMarketHistoryPreviewService({ enabled: true, fetchImpl: async () => response(sampleBars()) });
  const sources = service.getSources();
  assert.equal(sources.apiKeyRequired, false);
  assert.equal(sources.maximumBars, 100);
  assert.equal(sources.rawBarsReturnedToClient, false);
  assert.match(sources.coverage, /Indian NSE\/BSE coverage is not confirmed/);
});

test("rejects malformed symbols before contacting the provider", async () => {
  let requests = 0;
  const service = createMarketHistoryPreviewService({ enabled: true, fetchImpl: async () => { requests += 1; return response(sampleBars()); } });
  await assert.rejects(service.getSummary("../admin"), (error) => error.code === "invalid_symbol" && error.statusCode === 400);
  assert.equal(requests, 0);
});

test("provider unsupported symbol is returned as controlled unavailable response", async () => {
  const service = createMarketHistoryPreviewService({ enabled: true, fetchImpl: async () => response({ error: "unknown ticker" }, 404) });
  await assert.rejects(service.getSummary("NOTREAL"), (error) => error.code === "unsupported_symbol" && error.statusCode === 404);
});

test("upstream throttling degrades to controlled 503", async () => {
  const service = createMarketHistoryPreviewService({ enabled: true, fetchImpl: async () => response({ error: "rate limit" }, 429) });
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "provider_rate_limited" && error.statusCode === 503);
});

test("NDJSON preview is accepted and normalized without exposing bars", async () => {
  const ndjson = sampleBars().map((bar) => JSON.stringify(bar)).join("\n");
  const service = createMarketHistoryPreviewService({ enabled: true, now: () => NOW, fetchImpl: async () => response(ndjson) });
  const result = await service.getSummary("AAPL");
  assert.equal(result.metrics.windowReturnPct, 3);
  assert.equal(result.rawSeriesIncluded, false);
});

test("stale preview is clearly marked rather than presented as recent", async () => {
  const staleBars = sampleBars().map((bar) => ({ ...bar, timestamp: "2026-10-17T00:00:00.000Z" }));
  staleBars[1].timestamp = "2026-10-17T01:00:00.000Z";
  staleBars[2].timestamp = "2026-10-17T02:00:00.000Z";
  staleBars[3].timestamp = "2026-10-17T03:00:00.000Z";
  const service = createMarketHistoryPreviewService({ enabled: true, now: () => NOW, fetchImpl: async () => response(staleBars) });
  const result = await service.getSummary("AAPL");
  assert.equal(result.status, "stale");
  assert.equal(result.sample.freshnessStatus, "stale");
});
