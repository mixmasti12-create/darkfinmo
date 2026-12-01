import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  assessDataRecoveryAgents,
  buildMinuteBars,
  createDotRecord,
  deduplicateDotRecords,
  exportMinuteBarsCsv,
  exportKrakenHistoricalOhlcCsv,
  normalizeKrakenOhlcResponse,
  normalizeKrakenHistoricalTradesResponse,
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
  assert.ok(exported.csv.startsWith("timestamp,symbol,exchange,open,high,low,close,volume\n"));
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

function ohlcPayload() {
  return {
    error: [],
    result: {
      "BTC/USD": [
        [Date.parse("2026-11-30T10:00:00.000Z") / 1000, "64000", "64100", "63900", "64050", "64020", "12.5", 120],
        [Date.parse("2026-11-30T10:01:00.000Z") / 1000, "64050", "64200", "64000", "64150", "64100", "8.25", 95],
        // This last row is intentionally an unfinished current candle and must be excluded.
        [Date.parse("2026-11-30T10:02:00.000Z") / 1000, "64150", "65000", "64000", "64900", "64500", "3.5", 22],
      ],
      last: Date.parse("2026-11-30T10:02:00.000Z") / 1000,
    },
  };
}

test("imports only committed Kraken REST OHLC bars with provider timestamps and dot fingerprints", async () => {
  const now = Date.parse("2026-11-30T10:03:00.000Z");
  const result = await normalizeKrakenOhlcResponse(ohlcPayload(), {
    symbol: "BTC/USD",
    intervalMinutes: 1,
    now,
    crypto: webcrypto,
  });
  assert.equal(result.responseRows, 3);
  assert.equal(result.committedRows, 2);
  assert.equal(result.excludedOpenCandleRows, 1);
  assert.equal(result.latestCommittedTimestamp, "2026-11-30T10:01:00.000Z");
  assert.equal(result.candles[0].sourceTimestamp, "2026-11-30T10:00:00.000Z");
  assert.equal(result.candles[0].sourceTimestampOriginal, String(Date.parse("2026-11-30T10:00:00.000Z") / 1000));
  assert.equal(result.candles[0].retrievedAt, "2026-11-30T10:03:00.000Z");
  assert.equal(result.candles[0].isCommitted, true);
  assert.ok(result.candles[0].dotId.startsWith("DFM.DOT.v1."));
  assert.equal(result.candles[0].close, 64050);
  assert.equal(result.candles[0].volume, 12.5);
});

test("exports historical Kraken OHLC in the canonical Forecast Intelligence CSV shape", async () => {
  const result = await normalizeKrakenOhlcResponse(ohlcPayload(), {
    symbol: "BTC/USD",
    intervalMinutes: 1,
    now: Date.parse("2026-11-30T10:03:00.000Z"),
    crypto: webcrypto,
  });
  const exported = exportKrakenHistoricalOhlcCsv(result.candles);
  assert.ok(exported.csv.startsWith("timestamp,symbol,exchange,open,high,low,close,volume\n"));
  assert.ok(exported.csv.includes("2026-11-30T10:00:00.000Z,BTC-USD,KRAKEN,64000,64100,63900,64050,12.5"));
  assert.equal(exported.rows, 2);
  assert.equal(exported.intervalMinutes, 1);
  assert.equal(exported.lastTimestamp, "2026-11-30T10:01:00.000Z");
});

test("rejects malformed, duplicate, mixed or inconsistent Kraken OHLC data", async () => {
  const now = Date.parse("2026-11-30T10:03:00.000Z");
  await assert.rejects(
    normalizeKrakenOhlcResponse({ error: ["EGeneral:Invalid arguments"], result: {} }, {
      symbol: "BTC/USD", intervalMinutes: 1, now, crypto: webcrypto,
    }),
    (error) => error.code === "kraken_ohlc_error",
  );
  await assert.rejects(
    normalizeKrakenOhlcResponse(ohlcPayload(), {
      symbol: "RELIANCE", intervalMinutes: 1, now, crypto: webcrypto,
    }),
    (error) => error.code === "unsupported_ohlc_symbol",
  );
  const duplicate = ohlcPayload();
  duplicate.result["BTC/USD"][1][0] = duplicate.result["BTC/USD"][0][0];
  await assert.rejects(
    normalizeKrakenOhlcResponse(duplicate, {
      symbol: "BTC/USD", intervalMinutes: 1, now, crypto: webcrypto,
    }),
    (error) => error.code === "invalid_ohlc_chronology",
  );
  const inconsistent = ohlcPayload();
  inconsistent.result["BTC/USD"][0][2] = "63950";
  await assert.rejects(
    normalizeKrakenOhlcResponse(inconsistent, {
      symbol: "BTC/USD", intervalMinutes: 1, now, crypto: webcrypto,
    }),
    (error) => error.code === "invalid_ohlc_range",
  );
});

test("labels local hashes as structural validation and reports the history retriever separately", async () => {
  const now = Date.parse("2026-11-30T10:03:00.000Z");
  const live = await createDotRecord(trade({ timestamp: new Date(now).toISOString() }), { now, crypto: webcrypto });
  const report = assessDataRecoveryAgents([live], {
    connectionStatus: "connected",
    historicalCandleCount: 719,
    now,
  });
  assert.equal(report.historicalCandleCount, 719);
  assert.equal(report.agents.find((agent) => agent.id === "provenance-clerk").status, "structure_validated");
  assert.equal(report.agents.find((agent) => agent.id === "history-retriever").status, "ready_for_review");
  assert.equal(report.forecastStatus, "abstain");
});

function historicalTradesPayload() {
  return {
    error: [],
    result: {
      XXBTZUSD: [
        ["30243.40000", "0.34507674", 1688669597.8277369, "b", "m", "", 61044952],
        ["30243.30000", "0.00376960", 1688669598.2804112, "s", "l", "", 61044953],
      ],
      last: "1688671969993150842",
    },
  };
}

test("recovers paginated Kraken historical trades with exact provider time and provider trade IDs", async () => {
  const now = Date.parse("2026-11-30T11:30:00.000Z");
  const pageCursor = "0";
  const result = await normalizeKrakenHistoricalTradesResponse(historicalTradesPayload(), {
    symbol: "BTC/USD",
    pageCursor,
    now,
    crypto: webcrypto,
  });
  assert.equal(result.receivedRows, 2);
  assert.equal(result.cursorAdvanced, true);
  assert.equal(result.nextCursor, "1688671969993150842");
  assert.equal(result.providerTradeIdAvailable, true);
  assert.equal(result.tradesWithProviderTradeId, 2);
  assert.equal(result.trades[0].providerTradeId, "61044952");
  assert.equal(result.trades[0].providerTradeIdStatus, "provided_by_endpoint");
  assert.equal(result.trades[0].side, "buy");
  assert.equal(result.trades[0].orderType, "market");
  assert.equal(result.trades[0].sourceTimestampNanoseconds, "1688669597827736900");
  assert.equal(result.trades[0].sourceTimestamp, "2023-07-06T18:53:17.827Z");
  assert.equal(result.trades[0].retrievedAt, "2026-11-30T11:30:00.000Z");
  assert.ok(result.trades[0].dotId.startsWith("DFM.DOT.v1."));
  assert.equal(result.trades[0].quality.checks.includes("provider_trade_id_preserved"), true);
});

test("supports older six-field Kraken history rows without inventing trade IDs", async () => {
  const payload = historicalTradesPayload();
  payload.result.XXBTZUSD = [
    ["30243.40000", "0.34507674", 1688669597.8277369, "b", "m", ""],
  ];
  const result = await normalizeKrakenHistoricalTradesResponse(payload, {
    symbol: "BTC/USD",
    pageCursor: "0",
    now: Date.parse("2026-11-30T11:30:00.000Z"),
    crypto: webcrypto,
  });
  assert.equal(result.providerTradeIdAvailable, false);
  assert.equal(result.tradesWithProviderTradeId, 0);
  assert.equal(result.trades[0].providerTradeId, null);
  assert.equal(result.trades[0].providerTradeIdStatus, "not_provided_by_endpoint");
  assert.equal(result.trades[0].quality.checks.includes("provider_trade_id_not_supplied"), true);
});

test("rejects invalid Kraken historical timestamps, cursor regressions, and malformed provider IDs", async () => {
  const now = Date.parse("2026-11-30T11:30:00.000Z");
  await assert.rejects(
    normalizeKrakenHistoricalTradesResponse(historicalTradesPayload(), {
      symbol: "BTC/USD", pageCursor: "not-a-cursor", now, crypto: webcrypto,
    }),
    (error) => error.code === "invalid_history_cursor",
  );
  const badTimestamp = historicalTradesPayload();
  badTimestamp.result.XXBTZUSD[0][2] = "not-time";
  await assert.rejects(
    normalizeKrakenHistoricalTradesResponse(badTimestamp, {
      symbol: "BTC/USD", pageCursor: "0", now, crypto: webcrypto,
    }),
    (error) => error.code === "invalid_history_trade_timestamp",
  );
  const badId = historicalTradesPayload();
  badId.result.XXBTZUSD[0][6] = "trade-123";
  await assert.rejects(
    normalizeKrakenHistoricalTradesResponse(badId, {
      symbol: "BTC/USD", pageCursor: "0", now, crypto: webcrypto,
    }),
    (error) => error.code === "invalid_history_provider_trade_id",
  );
  const stalledCursor = historicalTradesPayload();
  stalledCursor.result.last = "0";
  await assert.rejects(
    normalizeKrakenHistoricalTradesResponse(stalledCursor, {
      symbol: "BTC/USD", pageCursor: "0", now, crypto: webcrypto,
    }),
    (error) => error.code === "history_cursor_did_not_advance",
  );
});

test("orders historical trades by provider nanoseconds when timestamps share one millisecond", async () => {
  const payload = {
    error: [],
    result: {
      XXBTZUSD: [
        ["100.00", "1.0", 1688669597.8277369, "b", "m", "", 9001],
        ["101.00", "1.0", 1688669597.8277370, "s", "m", "", 9002],
      ],
      last: "1688669597827737000",
    },
  };
  const normalized = await normalizeKrakenHistoricalTradesResponse(payload, {
    symbol: "BTC/USD",
    pageCursor: "0",
    now: Date.parse("2026-11-30T11:30:00.000Z"),
    crypto: webcrypto,
  });
  assert.equal(normalized.trades[0].sourceTimestamp, normalized.trades[1].sourceTimestamp);
  const bars = buildMinuteBars([...normalized.trades].reverse());
  assert.equal(bars.length, 1);
  assert.equal(bars[0].open, 100);
  assert.equal(bars[0].close, 101);
  assert.equal(bars[0].high, 101);
  assert.equal(bars[0].low, 100);
  assert.equal(bars[0].tradeCount, 2);
});
