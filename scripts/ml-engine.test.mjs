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

test("rolling-origin forecast never uses the current or a future target as history", () => {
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
  assert.equal(result.split.trainCount, 32);
  assert.equal(result.split.testCount, 8);
  assert.equal(result.bestByMae, "Drift (linear trend)");
  const first = result.methods[0].predictions[0];
  assert.ok(first.historyEndRowIndex < first.rowIndex);
  assert.ok(result.methods.find((method) => method.name === "Drift (linear trend)").metrics.mae < 1e-9);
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
