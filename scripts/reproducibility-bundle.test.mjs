import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import test from "node:test";
import {
  createReproducibilityBundle,
  stableJson,
  verifyReproducibilityBundle
} from "../src/reproducibility-bundle.ts";
import { runScientistCouncil } from "../src/scientist-orchestrator.ts";

function sampleAnalysis(rows = [["A", "10"], ["B", "20"]]) {
  return {
    dataset: {
      headers: ["segment", "value"],
      headerLabels: ["segment", "value"],
      rows,
      rowCount: rows.length,
      columnCount: 2,
      cellCount: rows.length * 2,
      delimiter: ",",
      hasHeader: true,
      duplicateRows: 0,
      duplicateHeaderCount: 0,
      skippedBlankRows: 0,
      shortRows: 0,
      expandedRows: 0,
      warnings: []
    },
    profile: {
      rowCount: rows.length,
      columnCount: 2,
      missingCellCount: 0,
      duplicateRowCount: 0,
      duplicateHeaderCount: 0,
      warnings: [],
      columns: [
        { index: 0, name: "segment", type: "text", nonEmptyCount: rows.length, missingCount: 0, invalidCount: 0, uniqueCount: rows.length, isConstant: false, outlierCount: 0 },
        { index: 1, name: "value", type: "number", nonEmptyCount: rows.length, missingCount: 0, invalidCount: 0, uniqueCount: rows.length, isConstant: false, outlierCount: 0 }
      ]
    },
    stats: {
      numericColumns: [{ name: "value", count: rows.length, missingCount: 0, invalidCount: 0, mean: 15, median: 15, sampleStdDev: 7.07, min: 10, q1: 10, q3: 20, max: 20 }],
      categoricalColumns: []
    },
    correlations: [],
    fileName: "input.csv",
    fileSize: 1024
  };
}

function sampleExperiment() {
  return {
    id: 5,
    runAt: "2026-11-11T12:00:00.000Z",
    sourceFile: "input.csv",
    rowCount: 2,
    columnCount: 2,
    result: {
      task: "regression",
      model: "Ridge",
      baseline: "Mean",
      metrics: { mae: 1.2, rmse: 1.5, r2: 0.8 },
      baselineMetrics: { mae: 2, rmse: 2.5, r2: 0.2 },
      beatsBaseline: true,
      split: { method: "chronological", trainCount: 1, testCount: 1, excludedTargetRows: 0 },
      preprocessing: { featureNames: ["value"], featureMeans: [10], featureScales: [1], fitRows: 1, fitOn: "training-only" },
      predictions: [{ rowIndex: 1, actual: 20, predicted: 19, baseline: 10 }],
      warnings: [],
      config: { targetColumn: "value", featureColumns: ["segment"], seed: 42 }
    }
  };
}

test("stable JSON canonicalization sorts object keys but preserves array order", () => {
  assert.equal(stableJson({ b: 2, a: 1 }), stableJson({ a: 1, b: 2 }));
  assert.notEqual(stableJson([1, 2]), stableJson([2, 1]));
  assert.equal(stableJson({ missing: undefined, ok: true }), '{"ok":true}');
});

test("bundle includes dataset and experiment provenance but excludes raw rows and prediction arrays", async () => {
  const analysis = sampleAnalysis([["Private name", "12345"], ["Other private name", "67890"]]);
  const experiment = sampleExperiment();
  const bundle = await createReproducibilityBundle(analysis, [experiment], null, webcrypto);
  const json = JSON.stringify(bundle);
  assert.equal(bundle.schemaVersion, "darkfinmo.reproducibility.v2");
  assert.equal(bundle.integrity.rawDatasetIncluded, false);
  assert.equal(bundle.integrity.predictionRowsIncluded, false);
  assert.ok(bundle.dataset.fingerprint);
  assert.ok(/^[a-f0-9]{64}$/.test(bundle.dataset.fingerprint));
  assert.ok(/^[a-f0-9]{64}$/.test(bundle.integrity.bundleFingerprint));
  assert.equal(bundle.experiments[0].id, 5);
  assert.equal("predictions" in bundle.experiments[0], false);
  assert.equal("rows" in bundle.dataset, false);
  assert.equal(bundle.dataset.rowCount, 2);
  assert.equal(json.includes("Private name"), false);
  assert.equal(json.includes("12345"), false);
  assert.ok(bundle.provenance.entities.some((entity) => entity.id === "experiment:5"));
  assert.ok(bundle.provenance.activities.some((activity) => activity.id === "activity:ml-workbench:5"));
});

test("dataset fingerprints change when parsed table content changes", async () => {
  const first = await createReproducibilityBundle(sampleAnalysis(), [], null, webcrypto);
  const second = await createReproducibilityBundle(sampleAnalysis([["A", "10"], ["B", "21"]]), [], null, webcrypto);
  assert.notEqual(first.dataset.fingerprint, second.dataset.fingerprint);
});

test("council summary is included without including the raw dataset table", async () => {
  const analysis = sampleAnalysis();
  const council = runScientistCouncil(analysis, [], "Does this sample contain a stable signal?");
  const bundle = await createReproducibilityBundle(analysis, [], council, webcrypto);
  assert.equal(bundle.council?.mode, "deterministic-local");
  assert.equal(bundle.council?.agents.length, 6);
  assert.ok(bundle.provenance.entities.some((entity) => entity.type === "ScientistCouncilRun"));
  assert.equal("rows" in bundle.dataset, false);
  assert.equal(bundle.dataset.rowCount, 2);
});

test("missing Web Crypto produces explicit unavailable fingerprints, not fake hashes", async () => {
  const bundle = await createReproducibilityBundle(sampleAnalysis(), [], null, null);
  assert.equal(bundle.dataset.fingerprint, null);
  assert.equal(bundle.dataset.fingerprintStatus, "unavailable");
  assert.equal(bundle.integrity.bundleFingerprint, null);
});

test("oversized source file skips dataset hashing and labels the reason", async () => {
  const analysis = sampleAnalysis();
  analysis.fileSize = 30 * 1024 * 1024;
  const bundle = await createReproducibilityBundle(analysis, [], null, webcrypto);
  assert.equal(bundle.dataset.fingerprint, null);
  assert.equal(bundle.dataset.fingerprintStatus, "too-large");
  assert.ok(/20 MiB/.test(bundle.limitations.at(-1)));
});

test("reproducibility bundle retains selected forecast horizon and per-horizon metrics", async () => {
  const analysis = sampleAnalysis();
  const forecastExperiment = {
    id: 9,
    runAt: "2026-11-11T12:30:00.000Z",
    sourceFile: "input.csv",
    rowCount: 2,
    columnCount: 2,
    result: {
      task: "forecast",
      methods: [
        {
          name: "Naive (last value)",
          metrics: { mae: 4, rmse: 5, mase: 1.2 },
          horizonMetrics: [
            { horizon: 1, forecastCount: 4, metrics: { mae: 2, rmse: 2.5, mase: 0.6 } },
            { horizon: 3, forecastCount: 2, metrics: { mae: 6, rmse: 7, mase: 1.8 } }
          ],
          intervalMetrics: [
            { horizon: 1, calibrationCount: 24, forecastCount: 4, intervalCount: 4, coveredCount: 3, empiricalCoverage: 0.75, averageWidth: 5, averageIntervalScore: 15, status: "available" },
            { horizon: 3, calibrationCount: 18, forecastCount: 2, intervalCount: 0, coveredCount: null, empiricalCoverage: null, averageWidth: null, averageIntervalScore: null, status: "insufficient-calibration" }
          ],
          predictions: [{ rowIndex: 4, originRowIndex: 3, historyEndRowIndex: 3, horizon: 1, actual: 10, naive: 8, movingAverage: 7, drift: 9 }]
        }
      ],
      bestByMae: "Naive (last value)",
      bestByMaeByHorizon: [
        { horizon: 1, method: "Naive (last value)", mae: 2, forecastCount: 4 },
        { horizon: 3, method: "Naive (last value)", mae: 6, forecastCount: 2 }
      ],
      forecastHorizon: 3,
      nominalIntervalCoverage: 0.9,
      minimumIntervalCalibrationSamples: 20,
      intervalCalibrationMethod: "training-only rolling-origin empirical residual quantiles",
      originCount: 2,
      split: { method: "rolling-origin-fixed-horizon", trainCount: 10, testCount: 6, excludedTargetRows: 0 },
      warnings: [],
      config: { targetColumn: "value", forecastHorizon: 3, originStepSize: 3, windowOverlap: false }
    }
  };
  const bundle = await createReproducibilityBundle(analysis, [forecastExperiment], null, webcrypto);
  assert.equal(bundle.experiments[0].forecastHorizon, 3);
  assert.equal(bundle.experiments[0].originCount, 2);
  assert.equal(bundle.experiments[0].bestForecastByHorizon.length, 2);
  assert.equal(bundle.experiments[0].forecastMethods[0].horizonMetrics[1].horizon, 3);
  assert.equal(bundle.experiments[0].nominalIntervalCoverage, 0.9);
  assert.equal(bundle.experiments[0].minimumIntervalCalibrationSamples, 20);
  assert.equal(bundle.experiments[0].forecastMethods[0].intervalMetrics[0].empiricalCoverage, 0.75);
  assert.equal(bundle.experiments[0].forecastMethods[0].intervalMetrics[1].status, "insufficient-calibration");
  assert.equal("intervalPredictions" in bundle.experiments[0], false);
  assert.equal("predictions" in bundle.experiments[0], false);
});


function sha256Hex(value) {
  return webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((buffer) =>
    Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}

test("bundle verifier checks the bundle hash and matches the currently loaded dataset", async () => {
  const analysis = sampleAnalysis();
  const bundle = await createReproducibilityBundle(analysis, [sampleExperiment()], null, webcrypto);
  const result = await verifyReproducibilityBundle(JSON.parse(JSON.stringify(bundle)), analysis, webcrypto);
  assert.equal(result.status, "verified");
  assert.equal(result.bundleHash, "verified");
  assert.equal(result.datasetMatch, "match");
});

test("bundle verifier detects a changed bundle payload", async () => {
  const bundle = await createReproducibilityBundle(sampleAnalysis(), [], null, webcrypto);
  bundle.analysis.profile.missingCellCount += 1;
  const result = await verifyReproducibilityBundle(bundle, null, webcrypto);
  assert.equal(result.status, "modified");
  assert.equal(result.bundleHash, "mismatch");
});

test("bundle verifier detects a different dataset without rejecting the intact report payload", async () => {
  const bundle = await createReproducibilityBundle(sampleAnalysis(), [], null, webcrypto);
  const changedAnalysis = sampleAnalysis([["A", "10"], ["B", "99"]]);
  const result = await verifyReproducibilityBundle(bundle, changedAnalysis, webcrypto);
  assert.equal(result.bundleHash, "verified");
  assert.equal(result.datasetMatch, "mismatch");
  assert.equal(result.status, "modified");
});

test("bundle verifier remains compatible with earlier v1 exports", async () => {
  const current = await createReproducibilityBundle(sampleAnalysis(), [], null, webcrypto);
  const { integrity, limitations, ...payload } = current;
  const legacyPayload = { ...payload, schemaVersion: "darkfinmo.reproducibility.v1" };
  const legacyHash = await sha256Hex(stableJson(legacyPayload));
  const legacy = {
    ...legacyPayload,
    integrity: {
      ...integrity,
      bundleFingerprint: legacyHash,
      canonicalization: "DarkFinmo stable JSON v1"
    },
    limitations
  };
  const result = await verifyReproducibilityBundle(legacy, null, webcrypto);
  assert.equal(result.status, "verified");
  assert.equal(result.bundleHash, "verified");
  assert.equal(result.datasetMatch, "not-compared");
});

test("bundle verifier reports unavailable hashes honestly when Web Crypto is missing", async () => {
  const bundle = await createReproducibilityBundle(sampleAnalysis(), [], null, null);
  const result = await verifyReproducibilityBundle(bundle, sampleAnalysis(), null);
  assert.equal(result.status, "unverifiable");
  assert.equal(result.bundleHash, "unavailable");
  assert.equal(result.datasetMatch, "unavailable");
});

test("bundle verifier rejects unsupported schemas and inconsistent privacy metadata", async () => {
  const bundle = await createReproducibilityBundle(sampleAnalysis(), [], null, webcrypto);
  const unsupported = { ...bundle, schemaVersion: "darkfinmo.reproducibility.v99" };
  assert.equal((await verifyReproducibilityBundle(unsupported, null, webcrypto)).status, "invalid");
  const privacyChanged = { ...bundle, integrity: { ...bundle.integrity, rawDatasetIncluded: true } };
  assert.equal((await verifyReproducibilityBundle(privacyChanged, null, webcrypto)).status, "invalid");
});
