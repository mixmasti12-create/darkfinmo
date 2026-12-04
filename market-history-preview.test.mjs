import test from "node:test";
import assert from "node:assert/strict";
import { createMarketHistoryPreviewService } from "./market-history-preview.mjs";

const NOW = Date.parse("2026-11-26T12:00:00.000Z");
function sampleBars(symbol = "AAPL") {
  return [
    { timestamp: "2026-11-18T14:30:00.000Z", symbol, open: 100, high: 103, low: 99, close: 100, volume: 1000, is_gap: false, gap_fill_method: 0 },
    { timestamp: "2026-11-19T14:30:00.000Z", symbol, open: 100, high: 104, low: 99, close: 102, volume: 1100, is_gap: false, gap_fill_method: 0 },
    { timestamp: "2026-11-20T14:30:00.000Z", symbol, open: 102, high: 104, low: 100, close: 101, volume: 1200, is_gap: false, gap_fill_method: 0 },
    { timestamp: "2026-11-23T14:30:00.000Z", symbol, open: 101, high: 110, low: 101, close: 109, volume: 1300, is_gap: false, gap_fill_method: 0 }
  ];
}
function response(body, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function createTestService(options = {}) {
  return createMarketHistoryPreviewService({
    testOnlyInitialCooldownMs: 0,
    ...options
  });
}

test("the public historical-data adapter is disabled by default and requires explicit operator enablement", () => {
  const previous = process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED;
  try {
    delete process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED;
    assert.equal(createMarketHistoryPreviewService().getSources().enabled, false);
    process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED = "true";
    assert.equal(createMarketHistoryPreviewService().getSources().enabled, true);
  } finally {
    if (previous === undefined) delete process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED;
    else process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED = previous;
  }
});

test("explicitly disabled history makes no upstream request", async () => {
  let requests = 0;
  const service = createTestService({
    enabled: false,
    now: () => NOW,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  assert.equal(service.getSources().enabled, false);
  assert.equal(service.getSources().status, "disabled_by_deployment_config");
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "provider_disabled" && error.statusCode === 503);
  assert.equal(requests, 0);
});

test("cold process startup waits 30 seconds before first upstream request", async () => {
  let clock = NOW;
  let requests = 0;
  const service = createMarketHistoryPreviewService({
    enabled: true,
    now: () => clock,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "local_request_interval" && error.statusCode === 429);
  assert.equal(requests, 0);
  clock += 29_999;
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "local_request_interval" && error.statusCode === 429);
  assert.equal(requests, 0);
  clock += 1;
  const result = await service.getSummary("AAPL");
  assert.equal(result.symbol, "AAPL");
  assert.equal(requests, 1);
});

test("fetches the documented keyless daily US-stock sample and returns derived-only output", async () => {
  let calledUrl = "";
  let calledHeaders;
  let calledInit;
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async (url, init) => {
      calledUrl = url;
      calledHeaders = init.headers;
      calledInit = init;
      return response(sampleBars());
    }
  });
  const result = await service.getSummary("aapl");
  assert.equal(calledUrl, "https://getmarkethistory.com/api/v1/bars/stocks/us/AAPL/1d?start=2024-11-26&end=2026-11-26");
  assert.equal(calledHeaders.accept, "application/json");
  assert.equal("authorization" in calledHeaders, false);
  assert.equal(calledInit.method, "GET");
  assert.equal(result.provider, "GetMarketHistory");
  assert.equal(result.symbol, "AAPL");
  assert.equal(result.dataset, "stocks/us");
  assert.equal(result.status, "available");
  assert.equal(result.dataMode, "historical_daily_derived_summary_with_weekly_indexed_chart");
  assert.equal(result.chart.type, "indexed_weekly_close");
  assert.equal(result.chart.interval, "1w");
  assert.equal(result.chart.indexBase, 100);
  assert.equal(result.chart.points.length, 2);
  assert.equal(result.chart.points[0].date, "2026-11-16");
  assert.equal(result.chart.points[0].indexedClose, 100);
  assert.equal(result.chart.points[1].date, "2026-11-23");
  assert.equal(result.chart.points[1].indexedClose, 107.9208);
  assert.equal(result.chart.rawPricesReturned, false);
  assert.equal("close" in result.chart.points[0], false);
  assert.equal(result.interval, "1d");
  assert.equal(result.sourceVenue, "US consolidated tape");
  assert.equal(result.retrievedAt, new Date(NOW).toISOString());
  assert.equal(result.checkedAt, new Date(NOW).toISOString());
  assert.equal(result.sample.barsAnalyzed, 4);
  assert.equal(result.sample.windowStart, "2026-11-18T14:30:00.000Z");
  assert.equal(result.sample.windowEnd, "2026-11-23T14:30:00.000Z");
  assert.ok(result.sample.latestBarAgeHours >= 48);
  assert.equal(result.sample.freshnessStatus, "delayed");
  assert.equal(result.metrics.windowReturnPct, 9);
  assert.ok(result.metrics.dailyReturnStdDevPct > 0);
  assert.ok(result.metrics.maxDrawdownPct < 0);
  assert.equal(result.metrics.windowRangePct, 11);
  assert.equal(result.metrics.positiveDays, 2);
  assert.equal(result.metrics.negativeDays, 1);
  assert.equal(result.metrics.unchangedDays, 0);
  assert.equal(result.provenance.schemaVersion, 1);
  assert.equal(result.provenance.instrument.assetClass, "equity");
  assert.equal(result.provenance.instrument.exchange, "US consolidated tape");
  assert.equal(result.provenance.timestamps.sourceTimeType, "bar_open_timestamp");
  assert.equal(result.provenance.timestamps.sourceTime, "2026-11-23T14:30:00.000Z");
  assert.equal(result.provenance.timestamps.retrievedAt, new Date(NOW).toISOString());
  assert.equal(result.provenance.source.rightsStatus, "terms_permitted_derived_outputs");
  assert.equal(result.provenance.freshness.status, "delayed");
  assert.equal(result.provenance.quality.sourceVerified, false);
  assert.ok(result.provenance.quality.flags.includes("not_independently_cross_checked"));
  assert.equal(result.rawSeriesIncluded, false);
  assert.equal(result.rawBarsReturnedToClient, false);
  assert.equal(result.forecastGenerated, false);
  assert.equal(result.decision, "abstain");
  assert.equal(result.modelResearch.directionalDecisionEnabled, false);
  assert.equal(result.modelResearch.selectionBiasAuditStatus, "missing_trial_count");
  assert.equal(result.modelResearch.horizons.length, 3);
  assert.ok(result.modelResearch.horizons.every((item) => item.stance === "ABSTAIN"));
  assert.equal("bars" in result, false);
  assert.equal("observations" in result, false);
  assert.equal("close" in result, false);
  assert.equal("lastClose" in result, false);
  assert.equal("volume" in result, false);
});

test("repeated ticker requests use a six-hour in-memory cache without losing provider retrieval time", async () => {
  let clock = NOW;
  let requests = 0;
  const service = createTestService({
    enabled: true,
    now: () => clock,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  const first = await service.getSummary("AAPL");
  clock += 10_000;
  const second = await service.getSummary("AAPL");
  assert.equal(requests, 1);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 10);
  assert.equal(second.retrievedAt, first.retrievedAt);
  assert.equal(second.checkedAt, new Date(clock).toISOString());
  assert.equal(second.provenance.timestamps.retrievedAt, first.provenance.timestamps.retrievedAt);
  assert.equal(second.provenance.freshness.cacheHit, true);
});

test("coalesces concurrent requests for the same ticker", async () => {
  let requests = 0;
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async () => {
      requests += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return response(sampleBars());
    }
  });
  const [first, second] = await Promise.all([service.getSummary("AAPL"), service.getSummary("AAPL")]);
  assert.equal(requests, 1);
  assert.equal(first.metrics.windowReturnPct, second.metrics.windowReturnPct);
});

test("source registry describes the free dataset, rate limits and derived-only terms", () => {
  const sources = createTestService({ enabled: true }).getSources();
  assert.equal(sources.directionalDecisionsEnabled, false);
  assert.match(sources.multiHorizonModelResearch, /walk_forward_and_holdout/);
  assert.equal(sources.apiKeyRequired, false);
  assert.equal(sources.enabled, true);
  assert.equal(sources.status, "enabled_historical_daily_summary");
  assert.equal(sources.dataset, "stocks/us");
  assert.equal(sources.maximumBars, 600);
  assert.equal(sources.maximumHistoryDays, 730);
  assert.match(sources.endpoint, /start=\{start\}&end=\{end\}/);
  assert.equal(sources.localRequestIntervalSeconds, 30);
  assert.equal(sources.providerAddressLimitSeconds, 30);
  assert.equal(sources.singleInstanceRateLimiter, true);
  assert.equal(sources.rawBarsReturnedToClient, false);
  assert.equal(sources.rawRedistributionAllowed, false);
  assert.equal(sources.derivedWorksPermitted, true);
  assert.equal(sources.rightsStatus, "terms_permitted_derived_outputs");
  assert.match(sources.coverage, /individual ticker/);
  assert.match(sources.coverage, /OTC is excluded/);
  assert.ok(sources.coverage.includes("India/NSE/BSE datasets are not used"));
  assert.match(sources.limitations.join(" "), /raw OHLCV bars/i);
  assert.match(sources.limitations.join(" "), /not split- or dividend-adjusted/);
  assert.match(sources.limitations.join(" "), /one request per IP address every 30 seconds/);
  assert.match(sources.limitations.join(" "), /do not horizontally scale/);
  assert.ok(sources.terms.includes("docs/terms"));
});

test("rejects malformed symbols before making a provider request", async () => {
  let requests = 0;
  const service = createTestService({
    enabled: true,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  await assert.rejects(service.getSummary("../admin"), (error) => error.code === "invalid_symbol" && error.statusCode === 400);
  assert.equal(requests, 0);
});

test("returns a controlled unavailable response for symbols outside the US dataset", async () => {
  const service = createTestService({
    enabled: true,
    fetchImpl: async () => response({ error: "unknown ticker" }, 404)
  });
  await assert.rejects(service.getSummary("TCS"), (error) => error.code === "unsupported_symbol" && error.statusCode === 404);
});

test("provider throttling is returned as a controlled unavailable response", async () => {
  const service = createTestService({
    enabled: true,
    fetchImpl: async () => response({ error: "rate limit" }, 429)
  });
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "provider_rate_limited" && error.statusCode === 503);
});

test("accepts a valid recent daily bar and reports its actual age instead of inventing a provider delay", async () => {
  const recentTimes = [
    "2026-11-25T10:00:00.000Z",
    "2026-11-25T11:00:00.000Z",
    "2026-11-25T12:00:00.000Z",
    "2026-11-25T13:00:00.000Z"
  ];
  const recent = sampleBars().map((bar, index) => ({ ...bar, timestamp: recentTimes[index] }));
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async () => response(recent)
  });
  const result = await service.getSummary("AAPL");
  assert.equal(result.status, "available");
  assert.equal(result.sample.freshnessStatus, "fresh");
  assert.ok(result.sample.latestBarAgeHours < 48);
  assert.equal("sourceDelay" in result, false);
  assert.equal(result.rawBarsReturnedToClient, false);
  assert.equal(result.forecastGenerated, false);
});


test("marks history older than seven days as stale rather than fresh", async () => {
  const stale = sampleBars().map((bar, index) => ({ ...bar, timestamp: "2026-11-" + String(1 + index).padStart(2, "0") + "T14:30:00.000Z" }));
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async () => response(stale)
  });
  const result = await service.getSummary("AAPL");
  assert.equal(result.status, "stale");
  assert.equal(result.sample.freshnessStatus, "stale");
  assert.equal(result.provenance.freshness.status, "stale");
});

test("enforces the provider's one-request-per-30-second address limit", async () => {
  let clock = NOW;
  let requests = 0;
  const service = createTestService({
    enabled: true,
    now: () => clock,
    fetchImpl: async () => { requests += 1; return response(sampleBars().map(({ symbol, ...bar }) => bar)); }
  });
  await service.getSummary("AAPL");
  clock += 29_999;
  await assert.rejects(service.getSummary("MSFT"), (error) => error.code === "local_request_interval" && error.statusCode === 429);
  assert.equal(requests, 1);
  clock += 1;
  const next = await service.getSummary("MSFT");
  assert.equal(next.symbol, "MSFT");
  assert.equal(requests, 2);
});

test("enforces a conservative local rolling-hour request limit independently of the 30-second spacing", async () => {
  let clock = NOW;
  let requests = 0;
  const service = createTestService({
    enabled: true,
    requestsPerHour: 1,
    now: () => clock,
    fetchImpl: async () => { requests += 1; return response(sampleBars()); }
  });
  await service.getSummary("AAPL");
  clock += 30_000;
  await assert.rejects(service.getSummary("MSFT"), (error) => error.code === "local_request_limit" && error.statusCode === 429);
  assert.equal(requests, 1);
});

test("rejects invalid JSON and inconsistent OHLC values without returning a partial result", async () => {
  const invalidJson = createTestService({
    enabled: true,
    fetchImpl: async () => response("{not json")
  });
  await assert.rejects(invalidJson.getSummary("AAPL"), (error) => error.code === "invalid_upstream_json");
  const malformed = sampleBars().map((bar) => ({ ...bar }));
  malformed[0].low = 150;
  const badBars = createTestService({
    enabled: true,
    fetchImpl: async () => response(malformed)
  });
  await assert.rejects(badBars.getSummary("AAPL"), (error) => error.code === "invalid_upstream_payload");
});

test("NDJSON samples are normalized without returning raw bars", async () => {
  const ndjson = sampleBars().map((bar) => JSON.stringify(bar)).join("\n");
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async () => response(ndjson)
  });
  const result = await service.getSummary("AAPL");
  assert.equal(result.metrics.windowReturnPct, 9);
  assert.equal(result.rawBarsReturnedToClient, false);
});

test("requests the full documented two-year date range while returning only derived summaries", async () => {
  let url = "";
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async (requestedUrl) => { url = requestedUrl; return response(sampleBars()); }
  });
  const result = await service.getSummary("AAPL");
  assert.equal(url, "https://getmarkethistory.com/api/v1/bars/stocks/us/AAPL/1d?start=2024-11-26&end=2026-11-26");
  assert.equal(result.rawBarsReturnedToClient, false);
  assert.equal(result.forecastGenerated, false);
  assert.equal("bars" in result, false);
});

test("builds non-price technical indicators and an experimental historical distribution from sufficient US history", async () => {
  const bars = [];
  let close = 100;
  const start = NOW - (504 - 1) * 86_400_000 - 48 * 60 * 60 * 1000;
  const returns = [0.008, -0.004, 0.003, -0.002, 0.006, -0.009, 0.001];
  for (let index = 0; index < 504; index += 1) {
    const open = close;
    close *= 1 + returns[index % returns.length];
    bars.push({
      timestamp: new Date(start + index * 86_400_000).toISOString(),
      symbol: "AAPL",
      open,
      high: Math.max(open, close) * 1.01,
      low: Math.min(open, close) * 0.99,
      close,
      volume: 100_000 + index,
      is_gap: false,
      gap_fill_method: 0
    });
  }
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async () => response(bars)
  });
  const result = await service.getSummary("AAPL");
  assert.equal(result.forecastGenerated, true);
  assert.equal(result.forecast.generated, true);
  assert.equal(result.forecast.validationStatus, "not_validated");
  assert.equal(result.forecast.status, "experimental_available");
  assert.equal(result.forecast.horizons.length, 2);
  assert.ok(result.forecast.horizons.every((item) => item.generated && item.nonOverlappingSamples && item.sampleCount >= 20));
  assert.equal(result.technicalIndicators.status, "available");
  assert.ok(result.chart.points.length > 50 && result.chart.points.length <= 104);
  assert.equal(result.chart.points[0].indexedClose, 100);
  assert.equal(result.chart.rawPricesReturned, false);
  assert.equal("close" in result.chart.points[0], false);
  assert.ok(Number.isFinite(result.technicalIndicators.rsi14));
  assert.ok(Number.isFinite(result.technicalIndicators.movingAverage20DistancePct));
  assert.ok(Number.isFinite(result.technicalIndicators.movingAverage50DistancePct));
  assert.ok(Number.isFinite(result.technicalIndicators.macdHistogramPctOfClose));
  assert.equal(result.technicalIndicators.rawPricesReturned, false);
  assert.equal(result.rawBarsReturnedToClient, false);
  assert.equal(result.rawSeriesIncluded, false);
  assert.equal(result.decision, "abstain");
  assert.equal("bars" in result, false);
  assert.equal("close" in result, false);
});

test("rejects an upstream response larger than the 600-bar safety cap", async () => {
  const manyBars = Array.from({ length: 601 }, (_, index) => {
    const date = new Date(Date.UTC(2025, 0, 1 + index)).toISOString();
    return {
      timestamp: date, symbol: "AAPL", open: 100, high: 102,
      low: 99, close: 101, volume: 1000, is_gap: false, gap_fill_method: 0
    };
  });
  const service = createTestService({
    enabled: true,
    now: () => NOW,
    fetchImpl: async () => response(manyBars)
  });
  await assert.rejects(service.getSummary("AAPL"), (error) => error.code === "invalid_upstream_payload");
});
