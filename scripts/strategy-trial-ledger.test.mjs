import test from "node:test";
import assert from "node:assert/strict";
import {
  STRATEGY_TRIAL_LEDGER_SCHEMA_VERSION,
  validateStrategyTrialLedger,
} from "../src/strategy-trial-ledger.mjs";

const datasetHash = "a".repeat(64);
const timestamps = Array.from({ length: 24 }, (_, index) =>
  new Date(Date.UTC(2025, 0, 1 + index)).toISOString(),
);
function makeLedger() {
  return {
    schemaVersion: STRATEGY_TRIAL_LEDGER_SCHEMA_VERSION,
    datasetHash,
    horizonBars: 5,
    returnUnit: "percent",
    trials: [0, 1].map((index) => ({
      trialId: "trial-" + index,
      strategyName: "Strategy " + index,
      configFingerprint: "config-" + index,
      returns: timestamps.map((timestamp, row) => ({
        timestamp,
        netReturnPct: (row - 10) * (index + 1) / 100,
      })),
    })),
  };
}

test("validates two or more strategy trials with identical chronological return timestamps", () => {
  const result = validateStrategyTrialLedger(makeLedger());
  assert.equal(result.status, "comparable_matrix_validated");
  assert.equal(result.trialCount, 2);
  assert.equal(result.observationCount, 24);
  assert.equal(result.datasetHash, datasetHash);
  assert.equal(result.deflatedSharpeRatio, "not_computed");
  assert.equal(result.probabilityOfBacktestOverfitting, "not_computed");
  assert.equal(result.trialInventoryCompleteness, "user_attested_not_independently_verified");
});

test("rejects misaligned return timestamps between trials", () => {
  const ledger = makeLedger();
  ledger.trials[1].returns[5].timestamp = "2025-01-06T12:00:00.000Z";
  assert.throws(() => validateStrategyTrialLedger(ledger), /same ordered return timestamps/i);
});

test("rejects duplicate IDs and duplicate configuration fingerprints", () => {
  const duplicateId = makeLedger();
  duplicateId.trials[1].trialId = duplicateId.trials[0].trialId;
  assert.throws(() => validateStrategyTrialLedger(duplicateId), /trial IDs must be unique/i);
  const duplicateConfig = makeLedger();
  duplicateConfig.trials[1].configFingerprint = duplicateConfig.trials[0].configFingerprint;
  assert.throws(() => validateStrategyTrialLedger(duplicateConfig), /fingerprints must be unique/i);
});

test("rejects invalid dataset hashes, horizon and return units", () => {
  const hash = makeLedger();
  hash.datasetHash = "not-a-hash";
  assert.throws(() => validateStrategyTrialLedger(hash), /64 hexadecimal/i);
  const horizon = makeLedger();
  horizon.horizonBars = 0;
  assert.throws(() => validateStrategyTrialLedger(horizon), /horizon/i);
  const unit = makeLedger();
  unit.returnUnit = "decimal";
  assert.throws(() => validateStrategyTrialLedger(unit), /return unit/i);
});

test("rejects short, unordered, invalid or non-finite return series", () => {
  const short = makeLedger();
  short.trials[0].returns = short.trials[0].returns.slice(0, 19);
  assert.throws(() => validateStrategyTrialLedger(short), /at least 20/i);
  const unordered = makeLedger();
  unordered.trials[0].returns[4].timestamp = unordered.trials[0].returns[3].timestamp;
  assert.throws(() => validateStrategyTrialLedger(unordered), /strictly increasing/i);
  const nonFinite = makeLedger();
  nonFinite.trials[0].returns[3].netReturnPct = "NaN";
  assert.throws(() => validateStrategyTrialLedger(nonFinite), /invalid net percentage return/i);
});

test("requires explicit UTC timestamps and rejects duplicate trial observations", () => {
  const badDate = makeLedger();
  badDate.trials[0].returns[0].timestamp = "2025-01-01";
  assert.throws(() => validateStrategyTrialLedger(badDate), /valid UTC timestamp/i);
  const duplicate = makeLedger();
  duplicate.trials[0].returns[8].timestamp = duplicate.trials[0].returns[7].timestamp;
  assert.throws(() => validateStrategyTrialLedger(duplicate), /strictly increasing/i);
});

test("does not claim to authenticate the dataset, inventory or strategy returns", () => {
  const result = validateStrategyTrialLedger(makeLedger());
  assert.equal(result.datasetAndStrategyProvenance, "user_supplied_not_independently_verified");
  assert.ok(result.limitations.some((item) => /cannot discover omitted experiments/i.test(item)));
  assert.ok(result.limitations.some((item) => /not independently authenticated/i.test(item)));
});

test("validates matching strategy inventories across 1-, 5- and 20-bar matrices", async () => {
  const { validateStrategyTrialLedgerSet } = await import("../src/strategy-trial-ledger.mjs");
  const base = makeLedger();
  const input = {
    schemaVersion: 1,
    datasetHash,
    ledgers: [1, 5, 20].map((horizonBars) => ({
      horizonBars,
      returnUnit: "percent",
      trials: base.trials.map((trial) => ({
        ...trial,
        returns: trial.returns.map((entry) => ({ ...entry })),
      })),
    })),
  };
  const result = validateStrategyTrialLedgerSet(input);
  assert.equal(result.trialCount, 2);
  assert.deepEqual(result.horizonBars, [1, 5, 20]);
  assert.equal(result.horizons.length, 3);
  assert.equal(result.status, "comparable_horizon_matrices_validated");
  assert.equal(result.probabilityOfBacktestOverfitting, "not_computed");
});

test("rejects missing horizons or a different strategy inventory across horizons", async () => {
  const { validateStrategyTrialLedgerSet } = await import("../src/strategy-trial-ledger.mjs");
  const base = makeLedger();
  const makeSet = () => ({
    schemaVersion: 1,
    datasetHash,
    ledgers: [1, 5, 20].map((horizonBars) => ({
      horizonBars, returnUnit: "percent", trials: base.trials.map((trial) => ({
        ...trial, returns: trial.returns.map((entry) => ({ ...entry })),
      })),
    })),
  });
  const missing = makeSet();
  missing.ledgers.pop();
  assert.throws(() => validateStrategyTrialLedgerSet(missing), /1-, 5- and 20-bar/i);
  const mismatch = makeSet();
  mismatch.ledgers[2].trials[1].configFingerprint = "different-config";
  assert.throws(() => validateStrategyTrialLedgerSet(mismatch), /same trial IDs and configuration fingerprints/i);
});
