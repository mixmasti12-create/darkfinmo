import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runMlTask, ML_LIMITS } from "../src/ml-engine.js";

function makeDataset(headers, rows) {
  return {
    headers,
    headerLabels: headers,
    rows,
    rowCount: rows.length,
    columnCount: headers.length,
    cellCount: rows.length * headers.length,
    delimiter: ",",
    hasHeader: true,
    duplicateRows: 0,
    duplicateHeaderCount: 0,
    skippedBlankRows: 0,
    shortRows: 0,
    expandedRows: 0,
    warnings: [],
  };
}

test("ridge regression beats a training-mean baseline on a linear signal", () => {
  const rows = Array.from({ length: 40 }, (_, index) => {
    const x = index + 1;
    return [String(x), String(3 * x + 2)];
  });
  const result = runMlTask(makeDataset(["x", "y"], rows), {
    mode: "regression",
    targetColumn: "y",
    featureColumns: ["x"],
    splitMethod: "chronological",
  });
  assert.equal(result.task, "regression");
  assert.equal(result.split.trainCount, 32);
  assert.equal(result.split.testCount, 8);
  assert.equal(result.preprocessing.fitOn, "training-only");
  assert.ok(result.metrics.rmse < result.baselineMetrics.rmse);
  assert.equal(result.beatsBaseline, true);
});

test("preprocessing means are fitted on training rows only", () => {
  const rows = Array.from({ length: 30 }, (_, index) => {
    const x = index === 29 ? 1_000_000_000 : index + 1;
    return [String(x), String(2 * x)];
  });
  const result = runMlTask(makeDataset(["x", "y"], rows), {
    mode: "regression",
    targetColumn: "y",
    featureColumns: ["x"],
    splitMethod: "chronological",
  });
  assert.equal(result.preprocessing.fitRows, 24);
  assert.equal(result.preprocessing.featureMeans[0], 12.5);
  assert.equal(result.split.testCount, 6);
});

test("softmax classification evaluates a stratified holdout and returns probability metrics", () => {
  const rows = Array.from({ length: 80 }, (_, index) => [
    String(index),
    index < 40 ? "low" : "high",
  ]);
  const result = runMlTask(makeDataset(["x", "label"], rows), {
    mode: "classification",
    targetColumn: "label",
    featureColumns: ["x"],
    splitMethod: "random",
    seed: 42,
  });
  assert.equal(result.task, "classification");
  assert.deepEqual(result.classes, ["high", "low"]);
  assert.equal(result.split.method, "random-stratified");
  assert.equal(result.confusionMatrix.matrix.length, 2);
  assert.ok(result.metrics.accuracy >= 0.8);
  assert.ok(Number.isFinite(result.metrics.logLoss));
  assert.ok(Number.isFinite(result.metrics.brierScore));
});

test("random split is deterministic for the same seed", () => {
  const rows = Array.from({ length: 80 }, (_, index) => [String(index), index < 40 ? "a" : "b"]);
  const dataset = makeDataset(["x", "label"], rows);
  const options = { mode: "classification", targetColumn: "label", featureColumns: ["x"], splitMethod: "random", seed: 123 };
  const first = runMlTask(dataset, options);
  const second = runMlTask(dataset, options);
  assert.deepEqual(first.predictions.map((row) => row.rowIndex), second.predictions.map((row) => row.rowIndex));
});

test("one-step rolling-origin forecast preserves the existing one-step behavior", () => {
  const rows = Array.from({ length: 40 }, (_, index) => [
    String(2 * (index + 1) + 3),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const result = runMlTask(makeDataset(["value", "date"], rows), {
    mode: "forecast",
    targetColumn: "value",
    timeColumn: "date",
  });
  assert.equal(result.task, "forecast");
  assert.equal(result.forecastHorizon, 1);
  assert.equal(result.originCount, 8);
  assert.equal(result.split.method, "rolling-origin-fixed-horizon");
  assert.equal(result.split.trainCount, 32);
  assert.equal(result.split.testCount, 8);
  assert.equal(result.bestByMae, "Drift (linear trend)");
  const first = result.methods[0].predictions[0];
  assert.equal(first.horizon, 1);
  assert.equal(first.originRowIndex, 31);
  assert.ok(first.historyEndRowIndex < first.rowIndex);
  assert.ok(result.methods.find((method) => method.name === "Drift (linear trend)").metrics.mae < 1e-9);
  assert.equal(result.methods[0].horizonMetrics[0].forecastCount, 8);
});

test("multi-step forecast holds history fixed within each origin and reports horizon-specific errors", () => {
  const rows = Array.from({ length: 60 }, (_, index) => [
    String(5 + index * 2 + (index % 7)),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const result = runMlTask(makeDataset(["value", "date"], rows), {
    mode: "forecast",
    targetColumn: "value",
    timeColumn: "date",
    forecastHorizon: 5,
  });
  assert.equal(result.forecastHorizon, 5);
  assert.equal(result.split.trainCount, 48);
  assert.equal(result.split.testCount, 12);
  assert.equal(result.originCount, 3);
  assert.equal(result.bestByMaeByHorizon.length, 5);

  const naive = result.methods.find((method) => method.name === "Naive (last value)");
  const firstOriginPredictions = naive.predictions.filter((item) => item.originRowIndex === 47);
  assert.equal(firstOriginPredictions.length, 5);
  assert.ok(firstOriginPredictions.every((item) => item.naive === firstOriginPredictions[0].naive));
  assert.deepEqual(firstOriginPredictions.map((item) => item.horizon), [1, 2, 3, 4, 5]);

  const movingAverage = result.methods.find((method) => method.name === "Moving average (last 5)");
  const firstOriginAverage = movingAverage.predictions.filter((item) => item.originRowIndex === 47);
  assert.ok(firstOriginAverage.every((item) => item.movingAverage === firstOriginAverage[0].movingAverage));
  const drift = result.methods.find((method) => method.name === "Drift (linear trend)");
  const firstOriginDrift = drift.predictions.filter((item) => item.originRowIndex === 47);
  assert.notEqual(firstOriginDrift[0].drift, firstOriginDrift[4].drift);
  assert.ok(result.warnings.some((item) => item.includes("actual values inside that forecast window are not fed back")));
});

test("multi-horizon forecast reports a shorter final window without inventing missing horizons", () => {
  const rows = Array.from({ length: 55 }, (_, index) => [
    String(index * index + 2),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const result = runMlTask(makeDataset(["value", "date"], rows), {
    mode: "forecast",
    targetColumn: "value",
    timeColumn: "date",
    forecastHorizon: 5,
  });
  assert.equal(result.split.testCount, 11);
  assert.equal(result.originCount, 3);
  const naive = result.methods.find((method) => method.name === "Naive (last value)");
  assert.deepEqual(naive.horizonMetrics.map((item) => item.forecastCount), [3, 2, 2, 2, 2]);
  assert.ok(result.warnings.some((item) => item.includes("final forecast window is partial")));
});

test("forecast intervals use training-only rolling-origin residuals and report horizon calibration", () => {
  const rows = Array.from({ length: 60 }, (_, index) => [
    String(12 + index * 1.7 + (index % 5) * 2.3 + (index % 3)),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const result = runMlTask(makeDataset(["value", "date"], rows), {
    mode: "forecast",
    targetColumn: "value",
    timeColumn: "date",
    forecastHorizon: 5,
  });
  assert.equal(result.nominalIntervalCoverage, 0.9);
  assert.equal(result.minimumIntervalCalibrationSamples, 20);
  assert.match(result.intervalCalibrationMethod, /training-only rolling-origin/);

  for (const method of result.methods) {
    assert.equal(method.intervalMetrics.length, 5);
    assert.equal(method.intervalPredictions.length, 12);
    for (const metric of method.intervalMetrics) {
      assert.equal(metric.status, "available");
      assert.ok(metric.calibrationCount >= 20);
      assert.equal(metric.intervalCount, metric.forecastCount);
      assert.ok(metric.empiricalCoverage >= 0 && metric.empiricalCoverage <= 1);
      assert.ok(Number.isFinite(metric.averageWidth) && metric.averageWidth >= 0);
      assert.ok(Number.isFinite(metric.averageIntervalScore) && metric.averageIntervalScore >= 0);
    }
    for (const interval of method.intervalPredictions) {
      assert.ok(interval.lower <= interval.upper);
      assert.equal(interval.covered, interval.actual >= interval.lower && interval.actual <= interval.upper);
      assert.ok(Number.isFinite(interval.intervalScore));
      assert.ok(interval.calibrationCount >= 20);
    }
  }
});

test("forecast interval calibration abstains when a horizon has fewer than 20 training residuals", () => {
  const rows = Array.from({ length: 40 }, (_, index) => [
    String(index * 2 + (index % 4)),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const result = runMlTask(makeDataset(["value", "date"], rows), {
    mode: "forecast",
    targetColumn: "value",
    timeColumn: "date",
    forecastHorizon: 5,
  });
  const naive = result.methods.find((method) => method.name === "Naive (last value)");
  assert.equal(naive.intervalMetrics.find((item) => item.horizon === 1).status, "available");
  assert.equal(naive.intervalMetrics.find((item) => item.horizon === 3).status, "available");
  assert.equal(naive.intervalMetrics.find((item) => item.horizon === 5).status, "insufficient-calibration");
  assert.equal(naive.intervalMetrics.find((item) => item.horizon === 5).calibrationCount, 18);
  assert.equal(naive.intervalMetrics.find((item) => item.horizon === 5).empiricalCoverage, null);
  assert.ok(result.warnings.some((item) => item.includes("fewer than 20 training-only calibration residuals")));
  assert.ok(!naive.intervalPredictions.some((item) => item.horizon === 5));
});

test("holdout outcomes cannot change historical residual calibration bands at the first forecast origin", () => {
  const rows = Array.from({ length: 80 }, (_, index) => [
    String(10 + index * 1.2 + (index % 6) * 2),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const original = makeDataset(["value", "date"], rows);
  const shiftedRows = rows.map((row, index) =>
    index >= 64 ? [String(Number(row[0]) + 1000), row[1]] : row
  );
  const shifted = makeDataset(["value", "date"], shiftedRows);
  const options = {
    mode: "forecast",
    targetColumn: "value",
    timeColumn: "date",
    forecastHorizon: 3,
  };
  const first = runMlTask(original, options);
  const second = runMlTask(shifted, options);
  for (const name of ["Naive (last value)", "Moving average (last 5)", "Drift (linear trend)"]) {
    const left = first.methods.find((method) => method.name === name);
    const right = second.methods.find((method) => method.name === name);
    assert.equal(left.intervalMetrics[0].calibrationCount, right.intervalMetrics[0].calibrationCount);
    assert.ok(Math.abs(left.intervalMetrics[0].averageWidth - right.intervalMetrics[0].averageWidth) < 1e-9);
    const leftFirst = left.intervalPredictions.find((item) => item.rowIndex === 64 && item.horizon === 1);
    const rightFirst = right.intervalPredictions.find((item) => item.rowIndex === 64 && item.horizon === 1);
    assert.ok(Math.abs(leftFirst.lower - rightFirst.lower) < 1e-9);
    assert.ok(Math.abs(leftFirst.upper - rightFirst.upper) < 1e-9);
  }
});

test("forecast horizon rejects non-integer and out-of-range values", () => {
  const rows = Array.from({ length: 30 }, (_, index) => [
    String(index + 1),
    new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
  ]);
  const dataset = makeDataset(["value", "date"], rows);
  assert.throws(() => runMlTask(dataset, { mode: "forecast", targetColumn: "value", forecastHorizon: 0 }), /whole number from 1 to 10/);
  assert.throws(() => runMlTask(dataset, { mode: "forecast", targetColumn: "value", forecastHorizon: 1.5 }), /whole number from 1 to 10/);
  assert.throws(() => runMlTask(dataset, { mode: "forecast", targetColumn: "value", forecastHorizon: 11 }), /whole number from 1 to 10/);
});

test("forecast rejects non-monotonic selected time columns", () => {
  const dataset = makeDataset(
    ["value", "date"],
    Array.from({ length: 30 }, (_, index) => [
      String(index + 1),
      new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
    ]).map((row, index, rows) => index === 20 ? [row[0], rows[18][1]] : row),
  );
  assert.throws(() => runMlTask(dataset, { mode: "forecast", targetColumn: "value", timeColumn: "date" }), /not in ascending order/);
});

test("model limits and invalid feature choices fail with explicit messages", () => {
  const rows = Array.from({ length: 25 }, (_, index) => [String(index), String(index * 2)]);
  const dataset = makeDataset(["x", "y"], rows);
  assert.throws(() => runMlTask(dataset, { mode: "regression", targetColumn: "y", featureColumns: [] }), /at least one numeric feature/);
  assert.throws(() => runMlTask(dataset, { mode: "regression", targetColumn: "y", featureColumns: ["x", "x", "x", "x", "x", "x", "x", "x", "x", "x", "x"] }), /no more than 10/);
  assert.equal(ML_LIMITS.maxRows, 5000);
});

test("model and session source contains no network or browser-storage access", async () => {
  const paths = [
    "../src/ml-engine.js",
    "../src/dataset-session.ts",
    "../src/experiment-session.ts",
    "../src/ml-workbench.worker.ts",
  ];
  for (const path of paths) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon/);
  }
});
