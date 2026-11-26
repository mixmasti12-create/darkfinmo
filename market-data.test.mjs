import test from "node:test";
import assert from "node:assert/strict";
import { createMarketDataService, getMarketDataSources, marketDataPolicy } from "./market-data.mjs";

function response(data, ok = true, status = 200) {
  return { ok, status, json: async () => data };
}
function fakeMarketFetch({ coinbasePrice = "100.00", krakenPrice = "100.20", timeOffsetMs = 1000, failCoinbase = false, failKraken = false, krakenTimeOffsetMs = timeOffsetMs } = {}, fixedNow = Date.parse("2026-10-16T12:00:00.000Z")) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes("api.exchange.coinbase.com")) {
      if (failCoinbase) throw Object.assign(new Error("offline"), { code: "network_error" });
      return response({ price: coinbasePrice, time: new Date(fixedNow - timeOffsetMs).toISOString() });
    }
    if (url.includes("api.kraken.com")) {
      if (failKraken) throw Object.assign(new Error("offline"), { code: "network_error" });
      const pair = new URL(url).searchParams.get("pair");
      assert.ok(["XBTUSD", "ETHUSD"].includes(pair));
      return response({ error: [], result: { XXBTZUSD: [[krakenPrice, "0.01", String((fixedNow - krakenTimeOffsetMs) / 1000), "b", "m", "", 1]], last: "1" } });
    }
    throw new Error("Unexpected provider URL");
  };
  return { fetchImpl, calls };
}
const fixedNow = Date.parse("2026-10-16T12:00:00.000Z");

function approvedTestService(options = {}) {
  return createMarketDataService({
    coinbaseDisplayApproved: true,
    krakenDisplayApproved: true,
    ...options
  });
}

test("public exchange data is blocked by default and no upstream request is made", async () => {
  const { fetchImpl, calls } = fakeMarketFetch({}, fixedNow);
  const service = createMarketDataService({
    fetchImpl, now: () => fixedNow,
    coinbaseDisplayApproved: false, krakenDisplayApproved: false
  });
  await assert.rejects(service.getCryptoQuote("BTC-USD"), (error) => error.code === "market_data_rights_unverified" && error.statusCode === 503);
  assert.equal(calls.length, 0);
  assert.equal(service.getMarketDataSources().displayEnabled, false);
  assert.equal(service.getMarketDataSources().accessStatus, "blocked_pending_written_permission");
});

test("one provider approval cannot enable a two-provider quote", async () => {
  const { fetchImpl, calls } = fakeMarketFetch({}, fixedNow);
  const service = createMarketDataService({
    fetchImpl, now: () => fixedNow,
    coinbaseDisplayApproved: true, krakenDisplayApproved: false
  });
  await assert.rejects(service.getCryptoQuote("ETH-USD"), (error) => error.code === "market_data_rights_unverified");
  assert.equal(calls.length, 0);
  assert.equal(service.getMarketDataSources().sources.every((source) => source.displayEnabled === false), true);
});


test("corroborates fresh trades from two independent public venues and returns timestamped provenance", async () => {
  const { fetchImpl, calls } = fakeMarketFetch({}, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => fixedNow });
  const quote = await service.getCryptoQuote("btc-usd");
  assert.equal(calls.length, 2);
  assert.equal(quote.status, "corroborated");
  assert.equal(quote.symbol, "BTC-USD");
  assert.equal(quote.decision, "abstain");
  assert.equal(quote.forecastGenerated, false);
  assert.equal(quote.sources.length, 2);
  assert.equal(quote.retrievedAt, new Date(fixedNow).toISOString());
  assert.equal(quote.checkedAt, new Date(fixedNow).toISOString());
  assert.equal(quote.dataMode, "exchange_last_trade_snapshot");
  assert.ok(quote.sources.every((source) => source.status === "ok" && source.quotedAt));
  assert.ok(quote.sources.every((source) => source.record.schemaVersion === 1));
  assert.ok(quote.sources.every((source) => source.record.instrument.assetClass === "crypto"));
  assert.ok(quote.sources.every((source) => source.record.timestamps.sourceTimeType === "trade_timestamp"));
  assert.ok(quote.sources.every((source) => source.record.source.rightsStatus === "operator_declared_permission"));
  assert.ok(quote.sources.every((source) => source.retrievedAt === new Date(fixedNow).toISOString()));
  assert.ok(quote.sources.every((source) => source.checkedAt === new Date(fixedNow).toISOString()));
  assert.notEqual(quote.sources[0].quotedAt, quote.sources[0].retrievedAt, "trade and retrieval timestamps are separate concepts");
  assert.equal(quote.indicativePrice, 100.1);
});

test("withholds reference price when exchanges disagree beyond the explicit threshold", async () => {
  const { fetchImpl } = fakeMarketFetch({ coinbasePrice: "100", krakenPrice: "103" }, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => fixedNow });
  const quote = await service.getCryptoQuote("BTC-USD");
  assert.equal(quote.status, "sources_disagree");
  assert.equal(quote.indicativePrice, null);
  assert.ok(quote.divergencePct > marketDataPolicy.maximumSourceDivergencePct);
});

test("one fresh source is visible but never presented as cross-source confirmation", async () => {
  const { fetchImpl } = fakeMarketFetch({ failKraken: true }, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => fixedNow });
  const quote = await service.getCryptoQuote("ETH-USD");
  assert.equal(quote.status, "single_source");
  assert.equal(quote.indicativePrice, null);
  assert.equal(quote.sources.filter((source) => source.status === "ok").length, 1);
});

test("stale data is rejected instead of returned as a usable reference price", async () => {
  const { fetchImpl } = fakeMarketFetch({ timeOffsetMs: 180_000, krakenTimeOffsetMs: 180_000 }, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => fixedNow });
  const quote = await service.getCryptoQuote("BTC-USD");
  assert.equal(quote.status, "unavailable");
  assert.equal(quote.indicativePrice, null);
  assert.ok(quote.sources.every((source) => source.status === "stale"));
});

test("marks failed providers with a check time but never invents a retrieval time", async () => {
  const { fetchImpl } = fakeMarketFetch({ failCoinbase: true, failKraken: true }, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => fixedNow });
  const quote = await service.getCryptoQuote("BTC-USD");
  assert.equal(quote.status, "unavailable");
  assert.equal(quote.retrievedAt, null);
  assert.ok(quote.sources.every((source) => source.retrievedAt === null));
  assert.ok(quote.sources.every((source) => source.checkedAt === new Date(fixedNow).toISOString()));
});

test("unsupported symbols are rejected before making outbound requests", async () => {
  const { fetchImpl, calls } = fakeMarketFetch({}, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => fixedNow });
  await assert.rejects(() => service.getCryptoQuote("RELIANCE"), (error) => error.statusCode === 400 && error.code === "unsupported_symbol");
  assert.equal(calls.length, 0);
});

test("cache limits repeated upstream requests while preserving original quote timestamps", async () => {
  let nowMs = fixedNow;
  const { fetchImpl, calls } = fakeMarketFetch({}, fixedNow);
  const service = approvedTestService({ fetchImpl, now: () => nowMs, cacheTtlMs: 30_000 });
  const first = await service.getCryptoQuote("BTC-USD");
  nowMs += 10_000;
  const second = await service.getCryptoQuote("BTC-USD");
  assert.equal(calls.length, 2);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 10);
  assert.equal(second.checkedAt, first.checkedAt);
  assert.equal(second.retrievedAt, first.retrievedAt, "cache keeps the original retrieval time");
  assert.equal(second.sources[0].retrievedAt, first.sources[0].retrievedAt);
  assert.equal(second.sources[0].record.freshness.cacheHit, true);
  assert.ok(second.sources[0].record.freshness.cacheAgeSeconds >= 0);
});

test("source registry explicitly discloses lack of stock coverage and limitations", () => {
  const registry = getMarketDataSources({ coinbaseDisplayApproved: false, krakenDisplayApproved: false });
  assert.deepEqual(registry.coverage.supportedSymbols, ["BTC-USD", "ETH-USD"]);
  assert.equal(registry.coverage.equities, "not_configured");
  assert.equal(registry.recordSchemaVersion, 1);
  assert.equal(registry.displayRightsVerified, false);
  assert.equal(registry.displayEnabled, false);
  assert.equal(registry.accessStatus, "blocked_pending_written_permission");
  assert.equal(registry.sources.length, 2);
  assert.equal(registry.sources.every((source) => source.displayEnabled === false), true);
  assert.match(registry.limitations.join(" "), /written permission/);
  const approved = getMarketDataSources({ coinbaseDisplayApproved: true, krakenDisplayApproved: true });
  assert.equal(approved.displayEnabled, true);
  assert.equal(approved.accessStatus, "operator_declared_permission_not_independently_verified");
  assert.equal(approved.displayRightsVerified, false);
  assert.equal(approved.operatorDeclarationPresent, true);
});
