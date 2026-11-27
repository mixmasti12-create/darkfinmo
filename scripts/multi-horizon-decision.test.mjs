import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMultiHorizonDecision,
  MIN_SETTLED_OUTCOMES_PER_CLASS,
  MULTI_HORIZON_MODEL_VERSION,
} from "../src/multi-horizon-decision.js";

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

function makeBalancedBars(count) {
  const steps = [0.008, -0.008, 0.004, -0.004, 0.006, -0.006, 0.0001, -0.0001, 0];
  const bars = [];
  let close = 100;
  for (let index = 0; index < count; index += 1) {
    const open = close;
    close *= 1 + steps[index % steps.length];
    const high = Math.max(open, close) * 1.002;
    const low = Math.min(open, close) * 0.998;
    const time = Date.UTC(2008, 0, 1 + index);
    bars.push({
      symbol: "TEST", exchange: "NSE", timestamp: new Date(time).toISOString(), time,
      sessionDate: new Date(time).toISOString().slice(0, 10), open, high, low, close,
      volume: 1000 + (index % 100), sourceStatus: "user_supplied_unverified",
    });
  }
  return bars;
}

function sumCounts(counts) {
  return counts.up + counts.down + counts.hold;
}

test("short history abstains instead of fabricating probabilities", () => {
  const report = buildMultiHorizonDecision(makeBars(60));
  assert.equal(report.status, "insufficient_history");
  assert.equal(report.sourceStatus, "user_supplied_unverified");
  assert.ok(report.horizons.every((item) => item.stance === "ABSTAIN"));
  assert.ok(report.horizons.every((item) => item.probabilityUpPct === null));
  assert.ok(report.horizons.every((item) => item.validationNonOverlapping === true));
  assert.ok(report.horizons.every((item) => item.minimumSettledOutcomesPerClass === 20));
});

test("validation and training outcomes are horizon-spaced and class counts reconcile", () => {
  const bars = makeBalancedBars(6000);
  const report = buildMultiHorizonDecision(bars, {
    horizons: [1, 5, 20],
    minAnalogueSamples: 1,
    minValidationPredictions: 1,
    transactionCostBps: 5,
  });
  assert.equal(report.modelVersion, MULTI_HORIZON_MODEL_VERSION);
  assert.equal(report.asOf, bars.at(-1).timestamp);
  assert.equal(report.horizons.length, 3);

  for (const result of report.horizons) {
    assert.equal(result.asOf, report.asOf);
    assert.equal(result.validationStrideBars, result.horizonBars);
    assert.equal(result.validationNonOverlapping, true);
    assert.equal(result.holdoutStrideBars, result.horizonBars);
    assert.equal(result.holdoutNonOverlapping, true);
    assert.ok(result.validationEndIndex + result.horizonBars <= result.holdoutStartIndex);
    assert.ok(result.holdoutTrainingMaxTargetIndex <= result.holdoutStartIndex);
    assert.ok(result.holdoutStartIndex >= 70 + result.horizonBars);
    assert.ok(result.holdoutEndIndex < bars.length);
    assert.equal(sumCounts(result.holdoutClassCounts), result.holdoutPredictionCount);
    assert.ok(result.holdoutPredictionCount <= result.holdoutOriginsConsidered);
    assert.ok(result.holdoutTrainingClassCounts.up >= 0);
    assert.ok(result.holdoutTrainingClassCounts.down >= 0);
    assert.ok(result.holdoutTrainingClassCounts.hold >= 0);
    assert.ok(["candidate_beats_benchmarks", "not_better_than_benchmarks",
      "insufficient_holdout_training_history", "insufficient_holdout_validation",
      "insufficient_holdout_class_coverage"].includes(result.holdoutStatus));
    assert.ok(["blocked_validation", "blocked_final_holdout",
      "blocked_incomplete_trial_inventory", "eligible_research_candidate"].includes(result.decisionEligibilityStatus));
    assert.equal(result.minimumSettledOutcomesPerClass, MIN_SETTLED_OUTCOMES_PER_CLASS);
    assert.equal(sumCounts(result.validationClassCounts), result.validationPredictionCount);
    assert.ok(result.validationPredictionCount <= result.validationOriginsConsidered);
    assert.ok(result.validationOriginsConsidered >= 0);
    assert.ok(result.validationClassCounts.up >= 0);
    assert.ok(result.validationClassCounts.down >= 0);
    assert.ok(result.validationClassCounts.hold >= 0);
    assert.ok([ "BUY", "HOLD", "SELL", "ABSTAIN" ].includes(result.stance));

    if (result.stance !== "ABSTAIN") {
      for (const counts of [result.currentClassCounts, result.trainingClassCounts, result.validationClassCounts]) {
        assert.ok(counts.up >= 20 && counts.down >= 20 && counts.hold >= 20,
          "a directional research stance must have at least 20 settled observations in every class");
      }
      assert.ok(result.validationPredictionCount >= 60);
      assert.ok(result.modelBrierScore < result.rollingPriorBrierScore);
      assert.ok(result.modelBrierScore < result.uniformBrierScore);
      assert.ok(result.modelLogLossScore < result.rollingPriorLogLossScore);
      assert.ok(result.modelLogLossScore < result.uniformLogLossScore);
    } else {
      assert.equal(result.stance, "ABSTAIN");
    }

    for (const score of [
      result.modelBrierScore, result.rollingPriorBrierScore, result.uniformBrierScore,
    ]) {
      if (score !== null) assert.ok(score >= 0 && score <= 1);
    }
    for (const score of [
      result.modelLogLossScore, result.rollingPriorLogLossScore, result.uniformLogLossScore,
    ]) {
      if (score !== null) assert.ok(Number.isFinite(score) && score >= 0);
    }
    assert.equal(result.classCalibrationDiagnostics.length, 3);
    assert.ok(result.classCalibrationDiagnostics.every((item) =>
      ["up", "down", "hold"].includes(item.className)));
  }
  assert.ok(report.limitations.some((item) => /not a production forecast/i.test(item)));
  assert.ok(report.limitations.some((item) => /non-overlapping/i.test(item)));
  assert.ok(report.limitations.some((item) => /invalidates it as an untouched holdout/i.test(item)));
  assert.equal(report.selectionBiasAudit.deflatedSharpeRatio, "not_computed");
  assert.equal(report.selectionBiasAudit.probabilityOfBacktestOverfitting, "not_computed");
});

test("caller options cannot lower the 20-per-class and 60-total evidence floors", () => {
  const report = buildMultiHorizonDecision(makeBalancedBars(1200), {
    horizons: [5],
    minAnalogueSamples: 1,
    minValidationPredictions: 1,
    transactionCostBps: 5,
  });
  const item = report.horizons[0];
  assert.equal(item.minimumSettledOutcomesPerClass, 20);
  assert.equal(item.validationStrideBars, 5);
  if (item.stance !== "ABSTAIN") {
    assert.ok(item.validationPredictionCount >= 60);
    assert.ok(item.validationClassCounts.up >= 20);
    assert.ok(item.validationClassCounts.down >= 20);
    assert.ok(item.validationClassCounts.hold >= 20);
    assert.ok(item.currentClassCounts.up >= 20);
    assert.ok(item.currentClassCounts.down >= 20);
    assert.ok(item.currentClassCounts.hold >= 20);
  }
});

test("as-of replay is unchanged by bars after the requested decision timestamp", () => {
  const bars = makeBalancedBars(1600);
  const prefix = buildMultiHorizonDecision(bars.slice(0, 900), {
    horizons: [5], minAnalogueSamples: 1, minValidationPredictions: 1,
    transactionCostBps: 5,
  });
  const replay = buildMultiHorizonDecision(bars, {
    horizons: [5], asOfIndex: 899, minAnalogueSamples: 1,
    minValidationPredictions: 1, transactionCostBps: 5,
  });
  assert.equal(replay.asOf, prefix.asOf);
  assert.deepEqual(
    replay.horizons.map(({ stance, validationStatus, sampleCount, probabilityUpPct,
      probabilityDownPct, probabilityFlatPct, validationPredictionCount, validationClassCounts }) =>
      ({ stance, validationStatus, sampleCount, probabilityUpPct, probabilityDownPct,
        probabilityFlatPct, validationPredictionCount, validationClassCounts })),
    prefix.horizons.map(({ stance, validationStatus, sampleCount, probabilityUpPct,
      probabilityDownPct, probabilityFlatPct, validationPredictionCount, validationClassCounts }) =>
      ({ stance, validationStatus, sampleCount, probabilityUpPct, probabilityDownPct,
        probabilityFlatPct, validationPredictionCount, validationClassCounts })),
  );
});

test("decision reports retain the canonical dataset hash without accepting verified or raw-row claims", () => {
  const bars = makeBars(240);
  const manifest = {
    schemaVersion: 4,
    canonicalization: "darkfinmo-ohlcv-canonical-v4",
    contentHash: "sha256:" + "a".repeat(64),
    source: {
      sourceVerified: false,
      rightsStatus: "user_supplied_rights_unverified",
    },
  };
  const report = buildMultiHorizonDecision(bars, {
    horizons: [5],
    minAnalogueSamples: 1,
    minValidationPredictions: 1,
    datasetManifest: manifest,
  });
  assert.equal(report.datasetManifest.contentHash, manifest.contentHash);
  assert.equal(report.datasetManifest.source.sourceVerified, false);
  assert.throws(() => buildMultiHorizonDecision(bars, {
    horizons: [5],
    datasetManifest: { ...manifest, source: { ...manifest.source, sourceVerified: true } },
  }), /canonical dataset manifest summary/i);
  assert.throws(() => buildMultiHorizonDecision(bars, {
    horizons: [5],
    datasetManifest: { ...manifest, rows: bars },
  }), /raw market rows/i);
});

test("final holdout is a separate horizon-aligned window with a frozen pre-holdout training cutoff", () => {
  const bars = makeBalancedBars(6000);
  const report = buildMultiHorizonDecision(bars, {
    horizons: [1, 5, 20],
    minAnalogueSamples: 1,
    minValidationPredictions: 1,
    validationFraction: 0.65,
    holdoutFraction: 0.2,
    transactionCostBps: 5,
    declaredTrialCount: 17,
    trialInventoryComplete: true,
  });
  assert.equal(report.modelVersion, "regime-analogue-research-v4");
  assert.equal(report.selectionBiasAudit.declaredTrialCount, 17);
  assert.equal(report.selectionBiasAudit.trialInventoryComplete, true);
  assert.equal(report.selectionBiasAudit.status, "self_declared_inventory");
  assert.equal(report.selectionBiasAudit.deflatedSharpeRatio, "not_computed");
  assert.equal(report.selectionBiasAudit.probabilityOfBacktestOverfitting, "not_computed");
  for (const item of report.horizons) {
    assert.equal(item.declaredTrialCount, 17);
    assert.equal(item.trialInventoryComplete, true);
    assert.equal(item.selectionBiasAuditStatus, "self_declared_inventory");
    assert.equal(item.holdoutStrideBars, item.horizonBars);
    assert.equal(item.holdoutNonOverlapping, true);
    assert.equal((item.holdoutStartIndex - 70) % item.horizonBars, 0,
      "holdout boundary must align to the horizon-spaced origin grid");
    assert.ok(item.validationEndIndex + item.horizonBars <= item.holdoutStartIndex,
      "the last validation outcome must finish no later than the first holdout origin");
    assert.ok(item.holdoutTrainingMaxTargetIndex <= item.holdoutStartIndex,
      "no training label may settle after the first holdout decision bar");
    assert.equal(sumCounts(item.holdoutClassCounts), item.holdoutPredictionCount);
    assert.ok(item.holdoutPredictionCount <= item.holdoutOriginsConsidered);
    if (item.holdoutStatus === "candidate_beats_benchmarks") {
      assert.ok(item.holdoutClassCounts.up >= 20);
      assert.ok(item.holdoutClassCounts.down >= 20);
      assert.ok(item.holdoutClassCounts.hold >= 20);
      assert.ok(item.holdoutTrainingClassCounts.up >= 20);
      assert.ok(item.holdoutTrainingClassCounts.down >= 20);
      assert.ok(item.holdoutTrainingClassCounts.hold >= 20);
      assert.ok(item.holdoutPredictionCount >= 60);
      assert.ok(item.holdoutModelBrierScore < item.holdoutRollingPriorBrierScore);
      assert.ok(item.holdoutModelBrierScore < item.holdoutUniformBrierScore);
      assert.ok(item.holdoutModelLogLossScore < item.holdoutRollingPriorLogLossScore);
      assert.ok(item.holdoutModelLogLossScore < item.holdoutUniformLogLossScore);
    }
    if (item.stance !== "ABSTAIN") {
      assert.equal(item.decisionEligibilityStatus, "eligible_research_candidate");
      assert.equal(item.validationStatus, "candidate_beats_benchmarks");
      assert.equal(item.holdoutStatus, "candidate_beats_benchmarks");
      assert.equal(item.trialInventoryComplete, true);
    }
  }
});

test("a missing or incomplete trial inventory can never produce a directional stance", () => {
  const bars = makeBalancedBars(6000);
  const report = buildMultiHorizonDecision(bars, {
    horizons: [5],
    minAnalogueSamples: 1,
    minValidationPredictions: 1,
    transactionCostBps: 5,
  });
  const item = report.horizons[0];
  assert.equal(report.selectionBiasAudit.status, "missing_trial_count");
  assert.equal(report.selectionBiasAudit.deflatedSharpeRatio, "not_computed");
  assert.equal(item.selectionBiasAuditStatus, "missing_trial_count");
  assert.equal(item.declaredTrialCount, null);
  assert.equal(item.trialInventoryComplete, false);
  assert.equal(item.stance, "ABSTAIN");
  assert.notEqual(item.decisionEligibilityStatus, "eligible_research_candidate");
  if (item.validationStatus === "candidate_beats_benchmarks" &&
      item.holdoutStatus === "candidate_beats_benchmarks") {
    assert.equal(item.decisionEligibilityStatus, "blocked_incomplete_trial_inventory");
  }
});

test("holdout and trial-inventory controls reject invalid fractions and incomplete declarations", () => {
  const bars = makeBars(1000);
  assert.throws(() => buildMultiHorizonDecision(bars, { holdoutFraction: 0.05 }), /holdout fraction/i);
  assert.throws(() => buildMultiHorizonDecision(bars, { holdoutFraction: 0.4 }), /holdout fraction/i);
  assert.throws(() => buildMultiHorizonDecision(bars, {
    validationFraction: 0.8, holdoutFraction: 0.25,
  }), /validation fraction must end before/i);
  assert.throws(() => buildMultiHorizonDecision(bars, { declaredTrialCount: 0 }), /trial count/i);
  assert.throws(() => buildMultiHorizonDecision(bars, { declaredTrialCount: 1.2 }), /trial count/i);
  assert.throws(() => buildMultiHorizonDecision(bars, {
    trialInventoryComplete: true,
  }), /requires a declared strategy trial count/i);
  assert.throws(() => buildMultiHorizonDecision(bars, {
    declaredTrialCount: 2, trialInventoryComplete: "yes",
  }), /must be explicitly true or false/i);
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
