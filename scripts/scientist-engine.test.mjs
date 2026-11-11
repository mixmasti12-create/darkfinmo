import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { generateScientistReport, scientistReportToMarkdown } from "../src/scientist-engine.js";
import { getExperimentHistory, setLatestExperiment } from "../src/experiment-session.ts";

function makeAnalysis() {
  const columns = [
    { index: 0, name: "x", type: "number", nonEmptyCount: 40, missingCount: 0, invalidCount: 0, uniqueCount: 40, outlierCount: 1, isConstant: false },
    { index: 1, name: "y", type: "number", nonEmptyCount: 39, missingCount: 1, invalidCount: 0, uniqueCount: 39, outlierCount: 0, isConstant: false },
    { index: 2, name: "constant", type: "text", nonEmptyCount: 40, missingCount: 0, invalidCount: 0, uniqueCount: 1, outlierCount: 0, isConstant: true },
    { index: 3, name: "mixed", type: "mixed", nonEmptyCount: 40, missingCount: 1, invalidCount: 0, uniqueCount: 40, outlierCount: 0, isConstant: false },
  ];
  return {
    fileName: "sample.csv",
    fileSize: 1000,
    dataset: {
      headers: ["x", "y", "constant", "mixed"],
      rows: Array.from({ length: 40 }, (_, index) => [String(index), String(index * 2), "same", index === 39 ? "text" : String(index)]),
      rowCount: 40,
      columnCount: 4,
      cellCount: 160,
      delimiter: ",",
      hasHeader: true,
      duplicateRows: 1,
      duplicateHeaderCount: 0,
      skippedBlankRows: 0,
      shortRows: 0,
      expandedRows: 0,
      warnings: [],
    },
    profile: {
      rowCount: 40,
      columns,
      missingCellCount: 2,
      duplicateRowCount: 1,
      warnings: ["2 missing cells"],
    },
    stats: { numericColumns: [], categoricalColumns: [] },
    correlations: [
      { xName: "x", yName: "y", correlation: 0.92, nPairs: 39, warning: null },
      { xName: "x", yName: "mixed", correlation: 0.84, nPairs: 12, warning: "Small sample" },
    ],
  };
}

function makeExperiment(id = 1) {
  return {
    id,
    runAt: "2026-11-09T00:00:00.000Z",
    sourceFile: "sample.csv",
    rowCount: 40,
    columnCount: 4,
    result: {
      task: "regression",
      model: "Ridge linear regression",
      baseline: "Training mean",
      metrics: { mae: 0.2, rmse: 0.3, r2: 0.99 },
      baselineMetrics: { mae: 2, rmse: 2.5, r2: 0.1 },
      beatsBaseline: true,
      split: { method: "chronological", trainCount: 32, testCount: 8 },
      config: { targetColumn: "y", featureColumns: ["x"] },
      warnings: [],
      predictions: [{ actual: 4, predicted: 4.1, rawSecret: "must not be exported" }],
    },
  };
}

test("report separates observations from untested hypotheses and links evidence", () => {
  const report = generateScientistReport(makeAnalysis(), [], "Does x relate to y?");
  assert.equal(report.researchQuestion, "Does x relate to y?");
  assert.ok(report.observations.some((item) => item.title === "Missing values are present"));
  assert.ok(report.observations.some((item) => item.title.includes("Duplicate rows")));
  assert.ok(report.observations.some((item) => item.title.includes("Extreme values")));
  assert.ok(report.hypotheses.some((item) => item.statement.includes("may be linearly associated")));
  assert.ok(report.hypotheses.every((item) => item.evidenceIds.length > 0));
  const evidenceIds = new Set(report.evidence.map((item) => item.id));
  assert.ok(report.hypotheses.every((item) => item.evidenceIds.every((id) => evidenceIds.has(id))));
});

test("small-sample correlations are explicitly exploratory and report warns about multiple pairs", () => {
  const report = generateScientistReport(makeAnalysis());
  const small = report.observations.find((item) => item.title.includes("Exploratory association"));
  assert.ok(small);
  assert.match(small.detail, /small/);
  assert.ok(report.limitations.some((item) => item.includes("Multiple pairwise comparisons")));
  assert.ok(report.observations.some((item) => item.title.includes("Multiple relationships")));
});

test("model report summarizes baseline comparison without raw rows or prediction arrays", () => {
  const report = generateScientistReport(makeAnalysis(), [makeExperiment()]);
  assert.equal(report.experiments.length, 1);
  assert.equal(report.experiments[0].beatsBaseline, true);
  assert.ok(report.observations.some((item) => item.title.includes("beat its baseline")));
  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, /must not be exported/);
  assert.doesNotMatch(serialized, /"predictions"/);
  assert.match(scientistReportToMarkdown(report), /Candidate hypotheses/);
});

test("forecast experiment is summarized as one-step method comparison", () => {
  const experiment = makeExperiment(2);
  experiment.result = {
    task: "forecast",
    bestByMae: "Drift (linear trend)",
    split: { method: "rolling-origin-one-step", trainCount: 32, testCount: 8 },
    methods: [
      { name: "Naive (last value)", metrics: { mae: 2, rmse: 2.1, mase: 1 }, predictions: [{ actual: 10, naive: 8 }] },
      { name: "Drift (linear trend)", metrics: { mae: 0.1, rmse: 0.1, mase: 0.05 }, predictions: [{ actual: 10, drift: 9.9 }] },
    ],
    config: { targetColumn: "y", timeColumn: "date" },
    warnings: [],
  };
  const report = generateScientistReport(makeAnalysis(), [experiment]);
  assert.equal(report.experiments[0].bestByMae, "Drift (linear trend)");
  assert.ok(report.observations.some((item) => item.title.includes("lowest MAE")));
  assert.ok(report.limitations.some((item) => item.includes("causality")));
});

test("experiment history is bounded to 20 and clears with the dataset session", () => {
  setLatestExperiment(null);
  for (let id = 1; id <= 25; id += 1) setLatestExperiment(makeExperiment(id));
  assert.equal(getExperimentHistory().length, 20);
  assert.equal(getExperimentHistory()[0].id, 25);
  setLatestExperiment(null);
  assert.equal(getExperimentHistory().length, 0);
});

test("scientist engine and session code do not access network or persistent browser storage", async () => {
  for (const path of ["../src/scientist-engine.js", "../src/experiment-session.ts"]) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon/);
  }
});
