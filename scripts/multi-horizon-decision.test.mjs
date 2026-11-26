import assert from "node:assert/strict";
import test from "node:test";
import { buildMultiHorizonDecision, MULTI_HORIZON_MODEL_VERSION } from "../src/multi-horizon-decision.js";

function makeBars(count) {
  const bars = [];
  let close = 100;
  for (let index = 0; index < count; index += 1) {
    const cycle = Math.floor(index / 40);
    const direction = cycle % 2 === 0 ? 0.002 : -0.0015;
    const shock = Math.sin(index * 1.7) * (cycle % 3 === 0 ? 0.012 : 0.004);
    const open = close;
    close = Math.max(1, close * (1 + direction + shock));
    const high = Math.max(open, close) * 1.003;
    const low = Math.min(open, close) * 0.997;
    const time = Date.UTC(2024, 0, 1 + index);
    bars.push({
      symbol: "TEST", exchange: "NSE", timestamp: new Date(time).toISOString(), time,
      sessionDate: new Date(time).toISOString().slice(0, 10), open, high, low, close,
      volume: 1000, sourceStatus: "user_supplied_unverified",
    });
  }
  return bars;
}

test("short history abstains instead of fabricating probabilities", () => {
  const report = buildMultiHorizonDecision(makeBars(60));
  assert.equal(report.status, "insufficient_history");
  assert.equal(report.sourceStatus, "user_supplied_unverified");
  assert.ok(report.horizons.every((item) => item.stance === "ABSTAIN"));
  assert.ok(report.horizons.every((item) => item.probabilityUpPct === null));
});

test("report includes timestamps, costs, samples and chronological benchmark scores", () => {
  const bars = makeBars(520);
  const report = buildMultiHorizonDecision(bars, {
    horizons: [1, 5, 20], minAnalogueSamples: 10,
    minValidationPredictions: 10, transactionCostBps: 30,
  });
  assert.equal(report.modelVersion, MULTI_HORIZON_MODEL_VERSION);
  assert.equal(report.asOf, bars.at(-1).timestamp);
  assert.equal(report.horizons.length, 3);
  for (const result of report.horizons) {
    assert.equal(result.asOf, report.asOf);
    assert.ok(["BUY", "HOLD", "SELL", "ABSTAIN"].includes(result.stance));
    assert.ok(result.validationPredictionCount >= 0);
    if (result.probabilityUpPct !== null) {
      const total = result.probabilityUpPct + result.probabilityDownPct + result.probabilityFlatPct;
      assert.ok(Math.abs(total - 100) < 1e-6);
      assert.ok(result.sampleCount >= 10);
      assert.ok(result.meanNetReturnPct <= result.meanGrossReturnPct);
    }
    if (result.modelBrierScore !== null && result.baseRateBrierScore !== null) {
      assert.ok(result.modelBrierScore >= 0 && result.modelBrierScore <= 1);
      assert.ok(result.baseRateBrierScore >= 0 && result.baseRateBrierScore <= 1);
    }
  }
  assert.ok(report.limitations.some((item) => /not a production forecast/i.test(item)));
});

test("as-of replay is unchanged by bars after the requested decision timestamp", () => {
  const bars = makeBars(520);
  const prefix = buildMultiHorizonDecision(bars.slice(0, 360), {
    horizons: [5], minAnalogueSamples: 8, minValidationPredictions: 8,
  });
  const replay = buildMultiHorizonDecision(bars, {
    horizons: [5], asOfIndex: 359, minAnalogueSamples: 8, minValidationPredictions: 8,
  });
  assert.equal(replay.asOf, prefix.asOf);
  assert.deepEqual(
    replay.horizons.map(({ stance, sampleCount, probabilityUpPct, probabilityDownPct, meanNetReturnPct }) =>
      ({ stance, sampleCount, probabilityUpPct, probabilityDownPct, meanNetReturnPct })),
    prefix.horizons.map(({ stance, sampleCount, probabilityUpPct, probabilityDownPct, meanNetReturnPct }) =>
      ({ stance, sampleCount, probabilityUpPct, probabilityDownPct, meanNetReturnPct })),
  );
});

test("invalid prices, timestamps and options are rejected", () => {
  const bars = makeBars(200);
  const badPrice = bars.map((bar) => ({ ...bar }));
  badPrice[100].close = 0;
  assert.throws(() => buildMultiHorizonDecision(badPrice), /valid positive OHLC/i);
  const badTime = bars.map((bar) => ({ ...bar }));
  badTime[100].timestamp = "2024-04-10T00:00:00";
  assert.throws(() => buildMultiHorizonDecision(badTime), /explicit timezone/i);
  assert.throws(() => buildMultiHorizonDecision(bars, { horizons: [5, 5] }), /unique/i);
  assert.throws(() => buildMultiHorizonDecision(bars, { transactionCostBps: -1 }), /transaction costs/i);
});
