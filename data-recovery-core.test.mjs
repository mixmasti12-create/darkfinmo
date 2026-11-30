import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  assessDataRecoveryAgents,
  buildMinuteBars,
  createDotRecord,
  deduplicateDotRecords,
  exportMinuteBarsCsv,
  normalizeKrakenTrade,
} from "./data-recovery-core.mjs";

function trade(overrides = {}) {
  return {
    symbol: "BTC/USD",
    side: "buy",
    qty: 0.25,
    price: 64000,
    ord_type: "market",
    trade_id: 1001,
    timestamp: "2026-11-30T10:00:05.123Z",
    ...overrides,
  };
}

test("normalizes an allowed Kraken public trade with source and receipt timestamps", () => {
  const now = Date.parse("2026-11-30T10:00:06.000Z");
  const item = normalizeKrakenTrade(trade(), { now });
  assert.equal(item.symbol, "BTC/USD");
  assert.equal(item.exchange, "KRAKEN");
  assert.equal(item.sourceTimestamp, "2026-11-30T10:00:05.123Z");
  assert.equal(item.receivedAt, "2026-11-30T10:00:06.000Z");
  assert.equal(item.source.authentication, "not_required");
  assert.equal(item.quality.status, "accepted");
});

test("rejects unsupported markets, invalid prices, malformed timestamps and unknown trade sides", () => {
  const now = Date.parse("2026-11-30T10:00:06.000Z");
  assert.throws(() => normalizeKrakenTrade(trade({ symbol: "RELIANCE" }), { now }), (error) => error.code === "unsupported_trade_symbol");
  assert.throws(() => normalizeKrakenTrade(trade({ price: 0 }), { now }), (error) => error.code === "invalid_trade_price");
  assert.throws(() => normalizeKrakenTrade(trade({ timestamp: "yesterday" }), { now }), (error) => error.code === "invalid_trade_timestamp");
  assert.throws(() => normalizeKrakenTrade(trade({ side: "unknown" }), { now }), (error) => error.code === "invalid_trade_side");
});

test("rejects stale and future-dated provider events instead of relabelling their timestamps", () => {
  const now = Date.parse("2026-11-30T10:00:00.000Z");
  assert.throws(() => normalizeKrakenTrade(trade({ timestamp: "2026-11-30T09:55:00.000Z" }), { now }),
    (error) => error.code === "stale_trade_event");
  assert.throws(() => normalizeKrakenTrade(trade({ timestamp: "2026-11-30T10:01:00.000Z" }), { now }),
    (error) => error.code === "future_trade_timestamp");
});

test("creates a deterministic SHA-256 dot identity without losing event provenance", async () => {
  const options = { now: Date.parse("2026-11-30T10:00:06.000Z"), crypto: webcrypto };
  const first = await createDotRecord(trade(), options);
  const second = await createDotRecord(trade(), options);
  assert.equal(first.dotId, second.dotId);
  assert.match(first.dotId, /^DFM\.DOT\.v1\.[a-f0-9]{32}$/);
  assert.match(first.contentHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(first.sourceTimestamp, "2026-11-30T10:00:05.123Z");
  assert.equal(first.retrievedAt, "2026-11-30T10:00:06.000Z");
});

test("deduplicates repeated dot IDs without collapsing distinct trade IDs", async () => {
  const opts = { now: Date.parse("2026-11-30T10:00:06.000Z"), crypto: webcrypto };
  const first = await createDotRecord(trade(), opts);
  const second = await createDotRecord(trade({ trade_id: 1002, timestamp: "2026-11-30T10:00:05.900Z" }), opts);
  const result = deduplicateDotRecords([first, first, second]);
  assert.equal(result.records.length, 2);
  assert.equal(result.duplicates, 1);
});

test("reconstructs one-minute OHLCV bars from source-timestamped trades", async () => {
  const now = Date.parse("2026-11-30T10:01:10.000Z");
  const rows = await Promise.all([
    createDotRecord(trade({ trade_id: 1, timestamp: "2026-11-30T10:00:05.000Z", price: 100, qty: 2 }), { now, crypto: webcrypto }),
    createDotRecord(trade({ trade_id: 2, timestamp: "2026-11-30T10:00:35.000Z", price: 105, qty: 3, side: "sell" }), { now, crypto: webcrypto }),
    createDotRecord(trade({ trade_id: 3, timestamp: "2026-11-30T10:01:01.000Z", price: 103, qty: 1 }), { now, crypto: webcrypto }),
  ]);
  const bars = buildMinuteBars(rows);
  assert.equal(bars.length, 2);
  assert.deepEqual(
    { open: bars[0].open, high: bars[0].high, low: bars[0].low, close: bars[0].close, volume: bars[0].volume, tradeCount: bars[0].tradeCount },
    { open: 100, high: 105, low: 100, close: 105, volume: 5, tradeCount: 2 },
  );
  assert.equal(bars[0].exchange, "KRAKEN");
  assert.equal(bars[0].symbol, "BTC-USD");
});

test("exports a Forecast Intelligence-compatible OHLCV CSV and waits for enough observations", async () => {
  const now = Date.parse("2026-11-30T10:02:00.000Z");
  const rows = await Promise.all([
    createDotRecord(trade({ trade_id: 1, timestamp: "2026-11-30T10:00:05.000Z" }), { now, crypto: webcrypto }),
    createDotRecord(trade({ trade_id: 2, timestamp: "2026-11-30T10:01:05.000Z", price: 64010 }), { now, crypto: webcrypto }),
  ]);
  const exported = exportMinuteBarsCsv(rows);
  assert.match(exported.csv, /^timestamp,symbol,exchange,open,high,low,close,volume\n/);
  assert.equal(exported.bars.length, 2);
  assert.match(exported.csv, /BTC-USD,KRAKEN/);
  const agents = assessDataRecoveryAgents(rows, { connectionStatus: "connected", now });
  assert.equal(agents.observations, 2);
  assert.equal(agents.minuteBars, 2);
  assert.equal(agents.forecastStatus, "abstain");
  assert.equal(agents.forecastGenerated, false);
  assert.equal(agents.agents.find((item) => item.id === "forecast-gatekeeper").status, "blocked");
});

test("excludes instruments with only one complete minute bar from export", async () => {
  const now = Date.parse("2026-11-30T10:02:00.000Z");
  const rows = await Promise.all([
    createDotRecord(trade({ trade_id: 1, timestamp: "2026-11-30T10:00:05.000Z" }), { now, crypto: webcrypto }),
    createDotRecord(trade({ trade_id: 2, timestamp: "2026-11-30T10:01:05.000Z" }), { now, crypto: webcrypto }),
    createDotRecord(trade({ symbol: "ETH/USD", trade_id: 3, timestamp: "2026-11-30T10:01:15.000Z" }), { now, crypto: webcrypto }),
  ]);
  const exported = exportMinuteBarsCsv(rows);
  assert.equal(exported.instrumentCount, 1);
  assert.equal(exported.droppedSingleBarInstruments, 1);
  assert.doesNotMatch(exported.csv, /ETH-USD/);
});
