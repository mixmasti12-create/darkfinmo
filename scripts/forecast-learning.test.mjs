import test from "node:test";
import assert from "node:assert/strict";
import {
  createShadowForecastRecords,
  parseShadowForecastLedger,
  reconcileShadowForecasts,
  summarizeShadowForecasts,
  sameFrozenShadowForecast,
} from "../src/forecast-learning.js";

const report = {
  engine: "DarkFinMo multi-horizon decision research",
  modelVersion: "shadow-model-v1",
  status: "no_benchmark_edge",
  asOf: "2026-01-01T00:00:00Z",
  datasetManifest: { contentHash: "sha256:" + "a".repeat(64) },
  horizons: [
    {
      horizonBars: 1, asOf: "2026-01-01T00:00:00Z",
      probabilityUpPct: 80, probabilityDownPct: 10, probabilityFlatPct: 10,
      stance: "ABSTAIN", decisionEligibilityStatus: "blocked_validation",
      transactionCostAssumptionBpsRoundTrip: 20,
    },
    {
      horizonBars: 2, asOf: "2026-01-01T00:00:00Z",
      probabilityUpPct: 30, probabilityDownPct: 30, probabilityFlatPct: 40,
      stance: "ABSTAIN", decisionEligibilityStatus: "blocked_final_holdout",
      transactionCostAssumptionBpsRoundTrip: 20,
    },
    {
      horizonBars: 5, asOf: "2026-01-01T00:00:00Z",
      probabilityUpPct: null, probabilityDownPct: null, probabilityFlatPct: null,
      stance: "ABSTAIN", decisionEligibilityStatus: "blocked_insufficient_history",
    },
  ],
};

const context = {
  instrument: "TCS",
  exchange: "NSE",
  interval: "1d",
  sourceName: "User CSV",
  sourceReference: "https://example.com/history.csv",
  adjustmentTreatment: "split_adjusted",
  asOfClose: 100,
  recordedAt: "2026-01-01T00:00:01Z",
  idPrefix: "forecast-run-1",
};

test("records only valid shadow probability distributions and preserves abstentions", () => {
  const records = createShadowForecastRecords(report, context);
  assert.equal(records.length, 2);
  assert.equal(records[0].probabilities.up, 0.8);
  assert.equal(records[0].stance, "ABSTAIN");
  assert.equal(records[0].researchEligibilityStatus, "blocked_validation");
  assert.equal(records[0].status, "pending");
  assert.equal(records[1].id, "forecast-run-1-2");
});

test("rejects invalid report context and malformed reference prices", () => {
  assert.throws(() => createShadowForecastRecords({}, context), /Run DarkFinMo/);
  assert.throws(() => createShadowForecastRecords(report, { ...context, asOfClose: 0 }), /positive finite/);
});

test("reconciles only mature forecasts against the exact compatible source and candles", () => {
  const records = createShadowForecastRecords(report, context);
  const bars = [
    { timestamp: "2026-01-01T00:00:00Z", close: 100 },
    { timestamp: "2026-01-02T00:00:00Z", close: 103 },
    { timestamp: "2026-01-03T00:00:00Z", close: 99 },
  ];
  const result = reconcileShadowForecasts(records, bars, {
    instrument: "TCS",
    exchange: "NSE",
    interval: "1d",
    sourceName: "User CSV",
    sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  }, { scoredAt: "2026-01-03T00:00:01Z" });

  assert.equal(result.newlyScored, 2);
  assert.equal(result.records[0].outcome.actualClass, "up");
  assert.equal(result.records[0].outcome.sourceVerified, false);
  assert.ok(Math.abs(result.records[0].outcome.brierScore - 0.02) < 1e-12);
  assert.equal(result.records[1].outcome.actualClass, "down");
  assert.equal(result.records[1].status, "scored");
});

test("does not score immature horizons or a changed reference close", () => {
  const records = createShadowForecastRecords(report, context);
  const shortBars = [{ timestamp: "2026-01-01T00:00:00Z", close: 100 }];
  const short = reconcileShadowForecasts(records, shortBars, {
    instrument: "TCS", exchange: "NSE", interval: "1d",
    sourceName: "User CSV", sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  });
  assert.equal(short.newlyScored, 0);
  assert.equal(short.records[0].status, "pending");

  const changedBars = [
    { timestamp: "2026-01-01T00:00:00Z", close: 101 },
    { timestamp: "2026-01-02T00:00:00Z", close: 103 },
  ];
  const changed = reconcileShadowForecasts(records, changedBars, {
    instrument: "TCS", exchange: "NSE", interval: "1d",
    sourceName: "User CSV", sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  });
  assert.equal(changed.newlyScored, 0);
  assert.deepEqual(changed.blocked, records.map((record) => ({ id: record.id, reason: "reference_bar_changed" })));
});

test("does not score records when source identity or interval changes", () => {
  const records = createShadowForecastRecords(report, context);
  const bars = [
    { timestamp: "2026-01-01T00:00:00Z", close: 100 },
    { timestamp: "2026-01-02T00:00:00Z", close: 103 },
  ];
  const result = reconcileShadowForecasts(records, bars, {
    instrument: "TCS", exchange: "NSE", interval: "5m",
    sourceName: "Different source", sourceReference: "",
    adjustmentTreatment: "raw_unadjusted",
  });
  assert.equal(result.newlyScored, 0);
  assert.equal(result.records[0].status, "pending");
});

test("keeps scored forecasts immutable and summarizes scores against uniform probabilities", () => {
  const records = createShadowForecastRecords(report, context);
  const bars = [
    { timestamp: "2026-01-01T00:00:00Z", close: 100 },
    { timestamp: "2026-01-02T00:00:00Z", close: 103 },
    { timestamp: "2026-01-03T00:00:00Z", close: 99 },
  ];
  const identity = {
    instrument: "TCS", exchange: "NSE", interval: "1d",
    sourceName: "User CSV", sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  };
  const scored = reconcileShadowForecasts(records, bars, identity).records;
  const secondPass = reconcileShadowForecasts(scored, bars, identity);
  assert.equal(secondPass.newlyScored, 0);
  assert.deepEqual(secondPass.records, scored);

  const summaries = summarizeShadowForecasts(scored);
  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].promotionEligible, false);
  assert.ok(Number.isFinite(summaries[0].meanBrierScore));
  assert.equal(summaries[0].uniformBrierScore, 2 / 9);
});

test("ledger parser safely ignores malformed or oversized storage payloads", () => {
  assert.deepEqual(parseShadowForecastLedger("not-json"), []);
  assert.deepEqual(parseShadowForecastLedger(JSON.stringify({ records: [] })), []);
  const records = createShadowForecastRecords(report, context);
  assert.equal(parseShadowForecastLedger(JSON.stringify(records)).length, 2);
});


test("does not accept a forecast with missing class probabilities", () => {
  const missingClass = {
    ...report,
    horizons: [{
      horizonBars: 1, asOf: report.asOf,
      probabilityUpPct: null, probabilityDownPct: 50, probabilityFlatPct: 50,
    }],
  };
  assert.deepEqual(createShadowForecastRecords(missingClass, context), []);
});

test("does not settle out-of-order candles", () => {
  const records = createShadowForecastRecords(report, context);
  const outOfOrderBars = [
    { timestamp: "2026-01-02T00:00:00Z", close: 100 },
    { timestamp: "2026-01-01T00:00:00Z", close: 101 },
  ];
  assert.throws(() => reconcileShadowForecasts(records, outOfOrderBars, {
    instrument: "TCS", exchange: "NSE", interval: "1d",
    sourceName: "User CSV", sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  }), /strictly chronological/);
});

test("keeps scorecards separate when source or corporate-action treatment differs", () => {
  const records = createShadowForecastRecords(report, context);
  const bars = [
    { timestamp: "2026-01-01T00:00:00Z", close: 100 },
    { timestamp: "2026-01-02T00:00:00Z", close: 103 },
  ];
  const firstIdentity = {
    instrument: "TCS", exchange: "NSE", interval: "1d",
    sourceName: "User CSV", sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  };
  const secondRecords = createShadowForecastRecords({
    ...report,
    datasetManifest: { contentHash: "sha256:" + "b".repeat(64) },
  }, {
    ...context,
    sourceName: "Another source",
    sourceReference: "https://example.com/other.csv",
    adjustmentTreatment: "raw_unadjusted",
    idPrefix: "forecast-run-2",
  });
  const firstScored = reconcileShadowForecasts(records, bars, firstIdentity).records;
  const secondScored = reconcileShadowForecasts(secondRecords, bars, {
    ...firstIdentity,
    sourceName: "Another source",
    sourceReference: "https://example.com/other.csv",
    adjustmentTreatment: "raw_unadjusted",
  }).records;
  const summary = summarizeShadowForecasts([...firstScored, ...secondScored]);
  assert.equal(summary.length, 2);
  assert.notEqual(summary[0].sourceName, summary[1].sourceName);
  assert.notEqual(summary[0].datasetFingerprint, summary[1].datasetFingerprint);
});

test("rejects a tampered scored record with invalid scoring metrics", () => {
  const records = createShadowForecastRecords(report, context);
  const bars = [
    { timestamp: "2026-01-01T00:00:00Z", close: 100 },
    { timestamp: "2026-01-02T00:00:00Z", close: 103 },
  ];
  const scored = reconcileShadowForecasts(records, bars, {
    instrument: "TCS", exchange: "NSE", interval: "1d",
    sourceName: "User CSV", sourceReference: "https://example.com/history.csv",
    adjustmentTreatment: "split_adjusted",
  }).records;
  const altered = scored.map((record, index) => index === 0
    ? { ...record, outcome: { ...record.outcome, brierScore: -10 } }
    : record);
  const parsed = parseShadowForecastLedger(JSON.stringify(altered));
  assert.equal(parsed.length, 1);
});


test("same forecast identity rejects divergent probability distributions without treating fresh IDs as conflicts", () => {
  const [first] = createShadowForecastRecords(report, context);
  const recreated = {
    ...first,
    id: "a-new-browser-run-id",
    recordedAt: "2026-01-02T00:00:00Z",
  };
  assert.equal(sameFrozenShadowForecast(first, recreated), true);
  assert.equal(sameFrozenShadowForecast(first, {
    ...recreated,
    probabilities: { up: 0.7, down: 0.2, hold: 0.1 },
  }), false);
  assert.equal(sameFrozenShadowForecast(first, {
    ...recreated,
    asOfClose: 101,
  }), false);
  assert.equal(sameFrozenShadowForecast(first, {
    ...recreated,
    adjustmentTreatment: "raw_unadjusted",
  }), false);
});
