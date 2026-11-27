import assert from "node:assert/strict";
import test from "node:test";
import {
  applyCorporateActions,
  summarizeCorporateActionTreatment
} from "./market-corporate-actions.mjs";

const bars = [
  { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-02T09:15:00.000Z", time: Date.parse("2026-01-02T09:15:00Z"), sessionDate: "2026-01-02", open: 100, high: 105, low: 99, close: 104, volume: 1000, sourceStatus: "user_supplied_unverified" },
  { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-02T10:00:00.000Z", time: Date.parse("2026-01-02T10:00:00Z"), sessionDate: "2026-01-02", open: 104, high: 106, low: 102, close: 100, volume: 1200, sourceStatus: "user_supplied_unverified" },
  { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-05T09:15:00.000Z", time: Date.parse("2026-01-05T09:15:00Z"), sessionDate: "2026-01-05", open: 50, high: 52, low: 49, close: 51, volume: 2400, sourceStatus: "user_supplied_unverified" },
  { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-06T10:00:00.000Z", time: Date.parse("2026-01-06T10:00:00Z"), sessionDate: "2026-01-06", open: 51, high: 53, low: 50, close: 52, volume: 2600, sourceStatus: "user_supplied_unverified" },
  { symbol: "ABC", exchange: "NSE", timestamp: "2026-01-07T09:15:00.000Z", time: Date.parse("2026-01-07T09:15:00Z"), sessionDate: "2026-01-07", open: 50, high: 52, low: 49, close: 51, volume: 2500, sourceStatus: "user_supplied_unverified" },
  { symbol: "XYZ", exchange: "NSE", timestamp: "2026-01-02T09:15:00.000Z", time: Date.parse("2026-01-02T09:15:00Z"), sessionDate: "2026-01-02", open: 20, high: 21, low: 19, close: 20, volume: 500, sourceStatus: "user_supplied_unverified" },
  { symbol: "XYZ", exchange: "NSE", timestamp: "2026-01-05T09:15:00.000Z", time: Date.parse("2026-01-05T09:15:00Z"), sessionDate: "2026-01-05", open: 20, high: 21, low: 19, close: 20, volume: 500, sourceStatus: "user_supplied_unverified" }
];

const source = {
  sourceName: "User-entered issuer announcement",
  sourceReference: "Example filing section 4",
  sourceUrl: "https://example.test/issuer/notice.pdf"
};

test("split adjustment transforms only bars strictly before exDate and scales volume", () => {
  const result = applyCorporateActions(bars, [{
    ...source, type: "split", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", newShares: 2, oldShares: 1
  }]);
  assert.equal(result.adjustmentTreatment, "split_adjusted");
  assert.equal(result.eventCount, 1);
  assert.equal(result.events[0].priceFactor, 0.5);
  assert.equal(result.events[0].quantityFactor, 2);
  assert.equal(result.events[0].affectedRows, 2);
  assert.deepEqual(
    result.bars.filter((bar) => bar.symbol === "ABC").map((bar) => [bar.open, bar.high, bar.low, bar.close, bar.volume]),
    [
      [50, 52.5, 49.5, 52, 2000],
      [52, 53, 51, 50, 2400],
      [50, 52, 49, 51, 2400],
      [51, 53, 50, 52, 2600],
      [50, 52, 49, 51, 2500]
    ]
  );
  assert.equal(result.bars.find((bar) => bar.symbol === "XYZ" && bar.sessionDate === "2026-01-02").close, 20);
  assert.equal(result.sourceStatus, "user_supplied_unverified");
  assert.equal(result.events[0].sourceStatus, "user_supplied_unverified");
});

test("cash dividend adjustment verifies the exact latest previous-close bar and leaves volume unchanged", () => {
  const result = applyCorporateActions(bars, [{
    ...source,
    type: "cash_dividend",
    symbol: "ABC",
    exchange: "NSE",
    exDate: "2026-01-05",
    cashDividendPerShare: 2,
    currency: "INR",
    referenceClose: 100,
    referenceCloseTimestamp: "2026-01-02T10:00:00Z"
  }]);
  assert.equal(result.adjustmentTreatment, "dividend_adjusted");
  assert.equal(result.events[0].priceFactor, 0.98);
  assert.equal(result.events[0].quantityFactor, 1);
  assert.equal(result.bars.find((bar) => bar.symbol === "ABC" && bar.timestamp === "2026-01-02T09:15:00.000Z").close, 101.92);
  assert.equal(result.bars.find((bar) => bar.symbol === "ABC" && bar.timestamp === "2026-01-02T09:15:00.000Z").volume, 1000);
  assert.equal(result.bars.find((bar) => bar.symbol === "ABC" && bar.sessionDate === "2026-01-05").close, 51);
});

test("dividend adjustment rejects a reference close that differs from the imported bar", () => {
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, type: "cash_dividend", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", cashDividendPerShare: 2, currency: "INR",
    referenceClose: 99, referenceCloseTimestamp: "2026-01-02T10:00:00Z"
  }]), { code: "dividend_reference_close_mismatch" });
});

test("dividend adjustment rejects a previous close timestamp that is not the latest pre-exDate bar", () => {
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, type: "cash_dividend", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", cashDividendPerShare: 2, currency: "INR",
    referenceClose: 104, referenceCloseTimestamp: "2026-01-02T09:15:00Z"
  }]), { code: "dividend_reference_close_not_latest" });
});

test("multiple actions on different ex-dates apply cumulatively in chronological order", () => {
  const result = applyCorporateActions(bars, [
    {
      ...source, type: "split", symbol: "ABC", exchange: "NSE",
      exDate: "2026-01-05", newShares: 2, oldShares: 1
    },
    {
      ...source, type: "cash_dividend", symbol: "ABC", exchange: "NSE",
      exDate: "2026-01-07", cashDividendPerShare: 1, currency: "INR",
      referenceClose: 52, referenceCloseTimestamp: "2026-01-06T10:00:00Z"
    }
  ]);
  assert.equal(result.adjustmentTreatment, "split_and_dividend_adjusted");
  assert.equal(result.eventCount, 2);
  assert.equal(result.bars.find((bar) => bar.symbol === "ABC" && bar.sessionDate === "2026-01-02" && bar.timestamp.endsWith("09:15:00.000Z")).close, 51);
  assert.equal(result.bars.find((bar) => bar.symbol === "ABC" && bar.sessionDate === "2026-01-05").close, 50.01923076923077);
  assert.equal(result.bars.find((bar) => bar.symbol === "ABC" && bar.sessionDate === "2026-01-06").close, 51);
});

test("returns a new bar set and never mutates caller-owned raw bars", () => {
  const snapshot = structuredClone(bars);
  const result = applyCorporateActions(bars, [{
    ...source, type: "split", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", newShares: 2, oldShares: 1
  }]);
  assert.deepEqual(bars, snapshot);
  assert.notEqual(result.bars, bars);
  assert.notEqual(result.bars[0], bars[0]);
});

test("requires bars both before and on/after the declared ex-date", () => {
  assert.throws(() => applyCorporateActions(bars.filter((bar) => bar.sessionDate <= "2026-01-02"), [{
    ...source, type: "split", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", newShares: 2, oldShares: 1
  }]), { code: "corporate_action_outside_dataset" });
});

test("rejects unknown symbols, unknown venue identifiers and unsafe source URLs", () => {
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, type: "split", symbol: "MISSING", exchange: "NSE",
    exDate: "2026-01-05", newShares: 2, oldShares: 1
  }]), { code: "corporate_action_instrument_not_found" });
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, sourceUrl: "http://example.test/doc", type: "split",
    symbol: "ABC", exchange: "NSE", exDate: "2026-01-05", newShares: 2, oldShares: 1
  }]), { code: "invalid_corporate_action_source_url" });
});

test("rejects duplicate and same-date multi-action entries instead of applying an ambiguous ordering", () => {
  const action = { ...source, type: "split", symbol: "ABC", exchange: "NSE", exDate: "2026-01-05", newShares: 2, oldShares: 1 };
  assert.throws(() => applyCorporateActions(bars, [action, action]), { code: "duplicate_corporate_action" });
  assert.throws(() => applyCorporateActions(bars, [
    action,
    { ...source, type: "cash_dividend", symbol: "ABC", exchange: "NSE", exDate: "2026-01-05", cashDividendPerShare: 1, currency: "INR", referenceClose: 100, referenceCloseTimestamp: "2026-01-02T10:00:00Z" }
  ]), { code: "same_date_corporate_actions_unsupported" });
});

test("rejects invalid ratios, dividend amounts, currencies and timezone-free references", () => {
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, type: "split", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", newShares: 0, oldShares: 1
  }]), { code: "invalid_corporate_action_value" });
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, type: "cash_dividend", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", cashDividendPerShare: 2, currency: "IN",
    referenceClose: 100, referenceCloseTimestamp: "2026-01-02T10:00:00"
  }]), { code: "invalid_corporate_action_currency" });
  assert.throws(() => applyCorporateActions(bars, [{
    ...source, type: "cash_dividend", symbol: "ABC", exchange: "NSE",
    exDate: "2026-01-05", cashDividendPerShare: 100, currency: "INR",
    referenceClose: 100, referenceCloseTimestamp: "2026-01-02T10:00:00Z"
  }]), { code: "invalid_dividend_factor" });
});

test("summarizes applied action types without claiming source verification", () => {
  assert.equal(summarizeCorporateActionTreatment([]), "unknown_unverified");
  assert.equal(summarizeCorporateActionTreatment([{ type: "split" }]), "split_adjusted");
  assert.equal(summarizeCorporateActionTreatment([{ type: "cash_dividend" }]), "dividend_adjusted");
  assert.equal(summarizeCorporateActionTreatment([{ type: "split" }, { type: "cash_dividend" }]), "split_and_dividend_adjusted");
});


test("corporate-action adjustments affect only the exact symbol and exchange listing", () => {
  const bseBars = bars
    .filter((bar) => bar.symbol === "ABC")
    .map((bar) => ({
      ...bar,
      exchange: "BSE",
      open: bar.open * 2,
      high: bar.high * 2,
      low: bar.low * 2,
      close: bar.close * 2,
      volume: bar.volume * 3
    }));
  const mixedBars = [...bars, ...bseBars];
  const result = applyCorporateActions(mixedBars, [{
    ...source,
    type: "split",
    symbol: "ABC",
    exchange: "NSE",
    exDate: "2026-01-05",
    newShares: 2,
    oldShares: 1
  }]);

  const bseBefore = bseBars.map(({ timestamp, open, high, low, close, volume }) =>
    ({ timestamp, open, high, low, close, volume })
  );
  const bseAfter = result.bars
    .filter((bar) => bar.symbol === "ABC" && bar.exchange === "BSE")
    .map(({ timestamp, open, high, low, close, volume }) =>
      ({ timestamp, open, high, low, close, volume })
    );
  assert.deepEqual(bseAfter, bseBefore, "a split declared for NSE must not alter the BSE listing");

  const nsePreExDate = result.bars.filter((bar) =>
    bar.symbol === "ABC" && bar.exchange === "NSE" && bar.sessionDate < "2026-01-05"
  );
  assert.deepEqual(nsePreExDate.map((bar) => bar.close), [52, 50]);
  assert.equal(result.events[0].exchange, "NSE");
});
