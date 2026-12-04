import test from "node:test";
import assert from "node:assert/strict";
import { buildHistoricalDistributionForecast } from "./historical-distribution-forecast.mjs";

function makeBars(count, dailyReturns = []) {
  const rows = [];
  let close = 100;
  const start = Date.parse("2024-01-01T00:00:00.000Z");
  for (let index = 0; index < count; index += 1) {
    const change = dailyReturns.length ? dailyReturns[index % dailyReturns.length] : (index % 7 - 3) * 0.001;
    const next = close * (1 + change);
    rows.push({
      time: start + index * 86_400_000,
      open: close,
      high: Math.max(close, next) * 1.002,
      low: Math.min(close, next) * 0.998,
      close: next
    });
    close = next;
  }
  return rows;
}

test("builds bounded non-overlapping forward-return distributions without exposing raw bars", () => {
  const source = makeBars(504, [0.012, -0.009, 0.003, -0.002, 0.006, -0.014, 0.001]);
  const result = buildHistoricalDistributionForecast(source, {
    nowMs: source.at(-1).time + 48 * 60 * 60 * 1000
  });
  assert.equal(result.generated, true);
  assert.equal(result.validationStatus, "not_validated");
  assert.equal(result.horizonUnit, "trading_sessions");
  assert.equal(result.horizons.length, 2);
  for (const horizon of result.horizons) {
    assert.equal(horizon.generated, true);
    assert.equal(horizon.nonOverlappingSamples, true);
    assert.ok(horizon.sampleCount >= 20);
    const sum = horizon.probabilityUpPct + horizon.probabilityDownPct + horizon.probabilityFlatPct;
    assert.ok(Math.abs(sum - 100) <= 0.02);
  }
  assert.equal(Object.hasOwn(result, "bars"), false);
  assert.equal(Object.hasOwn(result, "returns"), false);
  assert.equal(Object.hasOwn(result, "prices"), false);
  assert.equal(Object.hasOwn(result.horizons[0], "close"), false);
});

test("does not generate a current forecast from stale source observations", () => {
  const source = makeBars(504);
  const result = buildHistoricalDistributionForecast(source, {
    nowMs: source.at(-1).time + 10 * 24 * 60 * 60 * 1000
  });
  assert.equal(result.generated, false);
  assert.equal(result.status, "stale_source");
});

test("requires enough non-overlapping history and never lowers the evidence floor", () => {
  const source = makeBars(80);
  const result = buildHistoricalDistributionForecast(source, {
    nowMs: source.at(-1).time + 24 * 60 * 60 * 1000
  });
  assert.equal(result.generated, false);
  assert.equal(result.status, "insufficient_non_overlapping_history");
  assert.ok(result.horizons.every((item) => item.minimumSampleCount === 20));
});
