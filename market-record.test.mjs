import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarketRecord, MARKET_RECORD_SCHEMA_VERSION } from "./market-record.mjs";

const base = {
  symbol: "btc-usd", assetClass: "crypto", exchange: "Coinbase Exchange", currency: "usd", interval: "last_trade",
  providerId: "coinbase-exchange", providerName: "Coinbase Exchange",
  sourceTime: "2026-10-17T12:00:00+00:00", sourceTimeType: "trade_timestamp",
  retrievedAt: "2026-10-17T12:00:01Z", receivedAt: null, checkedAt: "2026-10-17T12:00:02Z",
  freshnessStatus: "fresh", ageSeconds: 2, ageDays: null, cacheHit: false, cacheAgeSeconds: 0, cacheTtlSeconds: 30,
  rightsStatus: "unreviewed_for_display", sourceVerified: true,
  qualityFlags: ["provider_payload_validated", "not_a_consolidated_quote"]
};

test("creates a versioned record with normalized identifiers and UTC timestamps", () => {
  const record = createMarketRecord(base);
  assert.equal(record.schemaVersion, MARKET_RECORD_SCHEMA_VERSION);
  assert.equal(record.instrument.symbol, "BTC-USD");
  assert.equal(record.instrument.currency, "USD");
  assert.equal(record.timestamps.sourceTime, "2026-10-17T12:00:00.000Z");
  assert.equal(record.timestamps.retrievedAt, "2026-10-17T12:00:01.000Z");
  assert.equal(record.timestamps.checkedAt, "2026-10-17T12:00:02.000Z");
  assert.equal(record.quality.actionability, "descriptive_only");
});

test("preserves daily bar dates without inventing a trade time", () => {
  const record = createMarketRecord({
    ...base, assetClass: "equity", exchange: null, currency: null, interval: "1d",
    providerId: "alpha-vantage-daily", providerName: "Alpha Vantage",
    sourceTime: "2026-10-16", sourceTimeType: "daily_bar_date",
    observedFrom: "2026-09-01", observedThrough: "2026-10-16"
  });
  assert.equal(record.timestamps.sourceTime, "2026-10-16");
  assert.equal(record.timestamps.sourceTimeType, "daily_bar_date");
  assert.equal(record.instrument.currency, null);
  assert.equal(record.instrument.exchange, null);
});

test("records user-supplied data without inventing provider retrieval time", () => {
  const record = createMarketRecord({
    ...base, assetClass: "unknown", exchange: null, currency: null, interval: "unknown",
    providerId: "user-supplied-series", providerName: "User-supplied time series",
    sourceTime: "2026-10-17T11:00:00Z", sourceTimeType: "observation_timestamp_range_end",
    retrievedAt: null, receivedAt: "2026-10-17T11:00:01Z", checkedAt: "2026-10-17T11:00:02Z",
    freshnessStatus: "unverified", rightsStatus: "user_supplied_rights_unverified", sourceVerified: false,
    qualityFlags: ["source_not_independently_verified"]
  });
  assert.equal(record.timestamps.retrievedAt, null);
  assert.equal(record.timestamps.receivedAt, "2026-10-17T11:00:01.000Z");
  assert.equal(record.quality.sourceVerified, false);
  assert.equal(record.freshness.status, "unverified");
});

test("requires a validation timestamp", () => {
  assert.throws(() => createMarketRecord({ ...base, checkedAt: undefined }), /checkedAt is required/i);
});

test("rejects timestamps without an explicit timezone", () => {
  assert.throws(() => createMarketRecord({ ...base, sourceTime: "2026-10-17T12:00:00" }), /explicit timezone/i);
});

test("rejects impossible daily-bar dates", () => {
  assert.throws(() => createMarketRecord({ ...base, sourceTime: "2026-02-30", sourceTimeType: "daily_bar_date" }), /valid calendar date/i);
});

test("rejects source timestamp type mismatches", () => {
  assert.throws(() => createMarketRecord({ ...base, sourceTime: "2026-10-17", sourceTimeType: "trade_timestamp" }), /explicit timezone/i);
  assert.throws(() => createMarketRecord({ ...base, sourceTime: null, sourceTimeType: "trade_timestamp" }), /required/i);
  assert.throws(() => createMarketRecord({ ...base, sourceTime: "2026-10-17T12:00:00Z", sourceTimeType: "none" }), /requires a null/i);
});

test("rejects backwards observation ranges", () => {
  assert.throws(() => createMarketRecord({ ...base, observedFrom: "2026-10-18", observedThrough: "2026-10-17" }), /cannot be later/i);
});

test("does not accept placeholder strings as currencies", () => {
  assert.throws(() => createMarketRecord({ ...base, currency: "listing_currency_not_normalized" }), /currency must be/i);
  assert.throws(() => createMarketRecord({ ...base, currency: "US D" }), /currency must be/i);
});

test("rejects unknown statuses and incomplete provider identity", () => {
  assert.throws(() => createMarketRecord({ ...base, freshnessStatus: "good" }), /freshnessStatus/i);
  assert.throws(() => createMarketRecord({ ...base, providerId: "../provider" }), /providerId/i);
});

test("validates stable quality flags and removes duplicates", () => {
  const record = createMarketRecord({ ...base, qualityFlags: ["cache_hit", "cache_hit", "stale_observation"] });
  assert.deepEqual(record.quality.flags, ["cache_hit", "stale_observation"]);
  assert.throws(() => createMarketRecord({ ...base, qualityFlags: ["not a stable flag"] }), /qualityFlags/i);
});

test("preserves cache age and stale status as separate fields", () => {
  const record = createMarketRecord({ ...base, freshnessStatus: "stale", ageDays: 8, cacheHit: true, cacheAgeSeconds: 120, cacheTtlSeconds: 21600 });
  assert.equal(record.freshness.status, "stale");
  assert.equal(record.freshness.ageDays, 8);
  assert.equal(record.freshness.cacheHit, true);
  assert.equal(record.freshness.cacheAgeSeconds, 120);
  assert.equal(record.freshness.cacheTtlSeconds, 21600);
});

test("requires explicit data-use rights status and a source-verification boolean", () => {
  assert.throws(() => createMarketRecord({ ...base, rightsStatus: undefined }), /rightsStatus/i);
  assert.throws(() => createMarketRecord({ ...base, sourceVerified: "yes" }), /sourceVerified/i);
});

test("retains observation range separately from retrieval and validation time", () => {
  const record = createMarketRecord({
    ...base, observedFrom: "2026-10-15T09:00:00+05:30", observedThrough: "2026-10-17T17:00:00+05:30"
  });
  assert.equal(record.timestamps.observedFrom, "2026-10-15T03:30:00.000Z");
  assert.equal(record.timestamps.observedThrough, "2026-10-17T11:30:00.000Z");
});


test("supports delayed daily-bar provenance and terms-permitted derived outputs", () => {
  const record = createMarketRecord({
    ...base,
    assetClass: "equity",
    exchange: "US consolidated tape",
    currency: "USD",
    interval: "1d",
    providerId: "getmarkethistory-stocks-us",
    providerName: "GetMarketHistory · US consolidated tape",
    sourceTime: "2026-11-24T00:00:00Z",
    sourceTimeType: "bar_open_timestamp",
    retrievedAt: "2026-11-26T12:00:00Z",
    checkedAt: "2026-11-26T12:00:01Z",
    observedFrom: "2026-11-10",
    observedThrough: "2026-11-24",
    freshnessStatus: "delayed",
    ageSeconds: 216000,
    ageDays: 2.5,
    rightsStatus: "terms_permitted_derived_outputs",
    sourceVerified: true,
    qualityFlags: ["raw_bars_not_disclosed", "provider_minimum_delay_48h"]
  });
  assert.equal(record.timestamps.sourceTimeType, "bar_open_timestamp");
  assert.equal(record.freshness.status, "delayed");
  assert.equal(record.source.rightsStatus, "terms_permitted_derived_outputs");
});
