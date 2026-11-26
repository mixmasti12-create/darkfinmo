import test from "node:test";
import assert from "node:assert/strict";
import { createEquityDataService } from "./equity-data.mjs";

const NOW = Date.parse("2026-10-16T12:00:00.000Z");
function samplePayload() {
  return {
    "Meta Data": { "2. Symbol": "IBM" },
    "Time Series (Daily)": {
      "2026-10-15": { "1. open": "101", "2. high": "105", "3. low": "100", "4. close": "104", "5. volume": "12345" },
      "2026-10-14": { "1. open": "99", "2. high": "102", "3. low": "98", "4. close": "101", "5. volume": "10000" }
    }
  };
}
function fakeResponse(payload, ok = true, status = 200) {
  return { ok, status, json: async () => payload };
}

test("does not call a provider unless a key is explicitly configured", async () => {
  let calls = 0;
  const service = createEquityDataService({ apiKey: "", fetchImpl: async () => { calls += 1; return fakeResponse(samplePayload()); }, now: () => NOW });
  assert.equal(service.getStatus().configured, false);
  await assert.rejects(service.getDailySeries("IBM"), (e) => e.code === "api_key_required" && e.statusCode === 503);
  assert.equal(calls, 0);
});

test("blocks public equity requests until display permission is explicitly approved", async () => {
  let calls = 0;
  const service = createEquityDataService({
    apiKey: "test-key", publicDisplayApproved: false,
    fetchImpl: async () => { calls += 1; return fakeResponse(samplePayload()); },
    now: () => NOW
  });
  assert.equal(service.getStatus().configured, true);
  assert.equal(service.getStatus().displayEnabled, false);
  await assert.rejects(
    service.getDailySeries("IBM"),
    (error) => error.code === "market_data_rights_unverified" && error.statusCode === 503
  );
  assert.equal(calls, 0);
  assert.equal(service.getSources().status, "display_permission_required");
});

test("parses daily OHLCV, provenance, freshness, and abstains from forecasting", async () => {
  const calls = [];
  const service = createEquityDataService({
    apiKey: "test-key", publicDisplayApproved: true,
    fetchImpl: async (url) => { calls.push(url); return fakeResponse(samplePayload()); },
    now: () => NOW
  });
  const result = await service.getDailySeries("ibm");
  const url = new URL(calls[0]);
  assert.equal(url.origin, "https://www.alphavantage.co");
  assert.equal(url.searchParams.get("function"), "TIME_SERIES_DAILY");
  assert.equal(url.searchParams.get("symbol"), "IBM");
  assert.equal(url.searchParams.get("outputsize"), "compact");
  assert.equal(result.status, "available");
  assert.equal(result.retrievedAt, new Date(NOW).toISOString());
  assert.equal(result.currency, null);
  assert.equal(result.provenance.schemaVersion, 1);
  assert.equal(result.provenance.timestamps.sourceTime, result.latestBarDate);
  assert.equal(result.provenance.timestamps.sourceTimeType, "daily_bar_date");
  assert.equal(result.provenance.instrument.currency, null);
  assert.equal(result.provenance.source.rightsStatus, "operator_declared_permission");
  assert.equal(service.getSources().displayRightsVerified, false);
  assert.equal(service.getSources().operatorDeclarationPresent, true);
  assert.equal(result.checkedAt, new Date(NOW).toISOString());
  assert.equal(Date.parse(result.retrievedAt) <= Date.parse(result.checkedAt), true);
  assert.equal(result.observationCount, 2);
  assert.deepEqual(result.observations.map((x) => x.date), ["2026-10-14", "2026-10-15"]);
  assert.equal(result.observations[1].close, 104);
  assert.equal(result.forecastGenerated, false);
  assert.equal(result.decision, "abstain");
});

test("cached equity history retains provider retrieval time separately from cache age", async () => {
  let calls = 0;
  let clock = NOW;
  const service = createEquityDataService({
    apiKey: "test-key", publicDisplayApproved: true,
    fetchImpl: async () => { calls += 1; return fakeResponse(samplePayload()); },
    now: () => clock,
    cacheTtlMs: 30_000
  });
  const first = await service.getDailySeries("IBM");
  clock += 10_000;
  const second = await service.getDailySeries("IBM");
  assert.equal(calls, 1);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 10);
  assert.equal(second.retrievedAt, first.retrievedAt);
  assert.equal(second.provenance.timestamps.retrievedAt, first.provenance.timestamps.retrievedAt);
  assert.equal(second.provenance.freshness.cacheHit, true);
  assert.ok(second.provenance.freshness.cacheAgeSeconds >= 0);
  assert.equal(second.checkedAt, first.checkedAt);
});

test("caches successful requests and prevents excess upstream calls", async () => {
  let nowMs = NOW;
  let calls = 0;
  const service = createEquityDataService({ apiKey: "test-key", publicDisplayApproved: true, fetchImpl: async () => { calls += 1; return fakeResponse(samplePayload()); }, now: () => nowMs, cacheTtlMs: 60_000, dailyRequestLimit: 2 });
  const first = await service.getDailySeries("IBM");
  nowMs += 10_000;
  const second = await service.getDailySeries("IBM");
  assert.equal(calls, 1);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 10);
  await service.getDailySeries("MSFT");
  await assert.rejects(service.getDailySeries("AAPL"), (e) => e.code === "daily_request_limit" && e.statusCode === 429);
  assert.equal(service.getStatus().requestsUsedToday, 2);
  assert.equal(service.getStatus().requestsRemainingToday, 0);
  nowMs += 86_400_000;
  assert.equal(service.getStatus().requestsUsedToday, 0);
});

test("rejects symbols with unsafe characters before making requests", async () => {
  let calls = 0;
  const service = createEquityDataService({ apiKey: "test-key", publicDisplayApproved: true, fetchImpl: async () => { calls += 1; return fakeResponse(samplePayload()); }, now: () => NOW });
  await assert.rejects(service.getDailySeries("../IBM"), (e) => e.code === "invalid_symbol" && e.statusCode === 400);
  assert.equal(calls, 0);
});

test("rejects error payloads instead of treating messages as stock data", async () => {
  const service = createEquityDataService({ apiKey: "test-key", publicDisplayApproved: true, fetchImpl: async () => fakeResponse({ "Error Message": "Invalid symbol" }), now: () => NOW });
  await assert.rejects(service.getDailySeries("NOTREAL"), (e) => e.code === "invalid_symbol" && e.statusCode === 400);
});

test("rejects malformed OHLC bars and stale observations are explicitly labelled", async () => {
  const malformed = samplePayload();
  malformed["Time Series (Daily)"]["2026-10-15"]["3. low"] = "110";
  const service = createEquityDataService({ apiKey: "test-key", publicDisplayApproved: true, fetchImpl: async () => fakeResponse(malformed), now: () => NOW });
  await assert.rejects(service.getDailySeries("IBM"), (e) => e.code === "invalid_upstream_payload" && e.statusCode === 502);
  const oldPayload = { "Time Series (Daily)": { "2026-10-01": { "1. open":"90", "2. high":"92", "3. low":"89", "4. close":"91", "5. volume":"500" } } };
  const stale = createEquityDataService({ apiKey: "test-key", publicDisplayApproved: true, fetchImpl: async () => fakeResponse(oldPayload), now: () => NOW });
  const result = await stale.getDailySeries("IBM");
  assert.equal(result.status, "stale");
  assert.equal(result.forecastGenerated, false);
});

test("provider quota messages are mapped to rate-limit errors", async () => {
  const service = createEquityDataService({ apiKey: "test-key", publicDisplayApproved: true, fetchImpl: async () => fakeResponse({ Note: "API call frequency limit reached" }), now: () => NOW });
  await assert.rejects(service.getDailySeries("IBM"), (e) => e.code === "rate_limited" && e.statusCode === 429);
});

test("source registry discloses daily-only mode and data licensing limits", () => {
  const sources = createEquityDataService({ apiKey: "", now: () => NOW }).getSources();
  assert.equal(sources.status, "api_key_required");
  assert.equal(sources.displayEnabled, false);
  assert.equal(sources.displayRightsVerified, false);
  assert.equal(sources.operatorDeclarationPresent, false);
  assert.equal(sources.accessStatus, "blocked_pending_written_permission");
  assert.equal(sources.provider.apiKeyRequired, true);
  assert.equal(sources.provider.freeTier.apiRequestsPerDay, 25);
  assert.equal(sources.statusDetails.realtimeConfigured, false);
  assert.match(sources.limitations.join(" "), /redistribution rights/);
});
