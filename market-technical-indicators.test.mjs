import test from "node:test";
import assert from "node:assert/strict";
import { calculateHistoricalTechnicalIndicators } from "./market-technical-indicators.mjs";

function makeBars(count, dailyReturns) {
  const bars = [];
  let close = 100;
  for (let index = 0; index < count; index += 1) {
    close *= 1 + dailyReturns[index % dailyReturns.length];
    bars.push({ time: Date.UTC(2024, 0, 1 + index), open: close, high: close * 1.01, low: close * 0.99, close });
  }
  return bars;
}

test("computes bounded SMA distance, RSI and MACD indicators without returning exact prices", () => {
  const result = calculateHistoricalTechnicalIndicators(makeBars(160, [0.006, 0.002, -0.001, 0.003, 0.001]));
  assert.equal(result.status, "available");
  assert.equal(result.sampleBars, 160);
  assert.equal(result.rawPricesReturned, false);
  assert.ok(Number.isFinite(result.movingAverage20DistancePct));
  assert.ok(Number.isFinite(result.movingAverage50DistancePct));
  assert.ok(Number.isFinite(result.rsi14) && result.rsi14 >= 0 && result.rsi14 <= 100);
  assert.ok(Number.isFinite(result.macdHistogramPctOfClose));
  assert.ok(["uptrend", "downtrend", "mixed"].includes(result.trendState));
  assert.equal(Object.hasOwn(result, "close"), false);
  assert.equal(Object.hasOwn(result, "lastClose"), false);
  assert.equal(Object.hasOwn(result, "prices"), false);
});

test("does not display SMA50 or MACD from insufficient history", () => {
  const result = calculateHistoricalTechnicalIndicators(makeBars(30, [0.01, -0.004]));
  assert.equal(result.status, "insufficient_history");
  assert.equal(result.movingAverage50DistancePct, null);
  assert.equal(result.macdHistogramPctOfClose, null);
});
