import assert from "node:assert/strict";
import test from "node:test";
import {
  runScientistCouncil,
  validateScientistEvidence,
  reviewScientistEvidence
} from "../src/scientist-orchestrator.ts";

function sampleAnalysis(overrides = {}) {
  const profile = {
    rowCount: 40,
    columnCount: 3,
    missingCellCount: 2,
    duplicateRowCount: 1,
    duplicateHeaderCount: 0,
    warnings: [],
    columns: [
      { index: 0, name: "date", type: "date", nonEmptyCount: 40, missingCount: 0, invalidCount: 0, uniqueCount: 40, isConstant: false, outlierCount: 0 },
      { index: 1, name: "visitors", type: "number", nonEmptyCount: 38, missingCount: 2, invalidCount: 0, uniqueCount: 38, isConstant: false, outlierCount: 1 },
      { index: 2, name: "revenue", type: "number", nonEmptyCount: 40, missingCount: 0, invalidCount: 0, uniqueCount: 40, isConstant: false, outlierCount: 0 }
    ]
  };
  const dataset = {
    headers: ["date", "visitors", "revenue"],
    headerLabels: ["date", "visitors", "revenue"],
    rows: [],
    rowCount: 40,
    columnCount: 3,
    cellCount: 120,
    delimiter: ",",
    hasHeader: true,
    duplicateRows: 1,
    duplicateHeaderCount: 0,
    skippedBlankRows: 0,
    shortRows: 0,
    expandedRows: 0,
    warnings: []
  };
  return {
    dataset,
    profile: { ...profile, ...(overrides.profile || {}) },
    stats: { numericColumns: [], categoricalColumns: [] },
    correlations: overrides.correlations ?? [
      { xName: "visitors", yName: "revenue", correlation: 0.72, nPairs: 18, warning: null },
      { xName: "visitors", yName: "other", correlation: -0.55, nPairs: 40, warning: null }
    ],
    fileName: "sample.csv",
    fileSize: 2048
  };
}

function regressionExperiment(overrides = {}) {
  return {
    id: 1,
    runAt: "2026-11-11T10:00:00.000Z",
    sourceFile: "sample.csv",
    rowCount: 40,
    columnCount: 3,
    result: {
      task: "regression",
      model: "Ridge linear regression",
      baseline: "Training mean",
      metrics: { mae: 2, rmse: 3, r2: 0.4 },
      baselineMetrics: { mae: 2.5, rmse: 4, r2: 0.1 },
      beatsBaseline: true,
      split: { method: "chronological", trainCount: 30, testCount: 10, excludedTargetRows: 0, trainEndRowIndex: 29, testStartRowIndex: 30 },
      preprocessing: { featureNames: ["visitors"], featureMeans: [20], featureScales: [5], fitRows: 30, fitOn: "training-only" },
      predictions: [],
      warnings: [],
      config: { targetColumn: "revenue", featureColumns: ["visitors"], seed: 7 }
    },
    ...overrides
  };
}

test("runs a fixed local specialist sequence with explicit deterministic mode", () => {
  const run = runScientistCouncil(sampleAnalysis(), [regressionExperiment()], "Does visitors relate to revenue?");
  assert.equal(run.mode, "deterministic-local");
  assert.equal(run.engine, "DarkFinMo Deterministic Scientist Council");
  assert.equal(run.agents.length, 6);
  assert.deepEqual(run.agents.map((agent) => agent.id), [
    "research-planner",
    "data-quality-auditor",
    "statistician",
    "ml-evaluator",
    "reproducibility-auditor",
    "skeptical-evidence-reviewer"
  ]);
  assert.equal(run.plan.length, 6);
  assert.equal(run.auditTrail.length, 6);
  assert.ok(run.safeguards.some((item) => item.includes("not separate generative AI models")));
});

test("data auditor flags quality signals without changing any dataset rows", () => {
  const analysis = sampleAnalysis();
  const rowsBefore = JSON.stringify(analysis.dataset.rows);
  const run = runScientistCouncil(analysis, [], "Investigate visitors and revenue");
  const auditor = run.agents.find((agent) => agent.id === "data-quality-auditor");
  assert.equal(auditor.status, "needs-review");
  assert.ok(auditor.findings.some((item) => item.summary.includes("missing cells")));
  assert.ok(auditor.findings.some((item) => item.summary.includes("duplicate rows")));
  assert.equal(JSON.stringify(analysis.dataset.rows), rowsBefore);
});

test("statistician flags low pair counts and multiple comparisons without inventing p-values", () => {
  const run = runScientistCouncil(sampleAnalysis(), [], "Investigate the correlation");
  const statistician = run.agents.find((agent) => agent.id === "statistician");
  assert.equal(statistician.status, "needs-review");
  assert.ok(statistician.findings.some((item) => item.id === "stats:small-pairs"));
  assert.ok(statistician.findings.some((item) => item.id === "stats:multiple-comparisons"));
  assert.ok(statistician.findings.every((item) => !/p\s*[<=>]\s*0\./i.test(item.summary)));
});

test("ML evaluator reports not-applicable when no experiments exist", () => {
  const run = runScientistCouncil(sampleAnalysis(), [], "Review this dataset");
  const evaluator = run.agents.find((agent) => agent.id === "ml-evaluator");
  assert.equal(evaluator.status, "no-data");
  assert.equal(evaluator.findings[0].id, "ml:no-runs");
});

test("ML evaluator flags small holdout samples and reports baseline comparison", () => {
  const experiment = regressionExperiment();
  experiment.result.split.testCount = 10;
  const run = runScientistCouncil(sampleAnalysis(), [experiment], "Evaluate prediction quality");
  const evaluator = run.agents.find((agent) => agent.id === "ml-evaluator");
  assert.equal(evaluator.status, "needs-review");
  assert.ok(evaluator.findings.some((item) => item.id === "ml:baseline-count"));
  assert.ok(evaluator.findings.some((item) => item.id === "ml:small-holdouts"));
});

test("valid one-step and fixed-horizon rolling-origin forecasts are not flagged as leakage", () => {
  for (const method of ["rolling-origin-one-step", "rolling-origin-fixed-horizon"]) {
    const experiment = regressionExperiment();
    experiment.result = {
      task: "forecast",
      methods: [
        { name: "Naive (last value)", metrics: { mae: 2, rmse: 3, mase: 1 }, predictions: [], horizonMetrics: [] },
        { name: "Drift (linear trend)", metrics: { mae: 1, rmse: 2, mase: 0.5 }, predictions: [], horizonMetrics: [] }
      ],
      bestByMae: "Drift (linear trend)",
      bestByMaeByHorizon: [],
      forecastHorizon: 3,
      originCount: 3,
      split: { method, trainCount: 30, testCount: 10, excludedTargetRows: 0 },
      warnings: [],
      config: { targetColumn: "revenue", forecastHorizon: 3 }
    };
    const run = runScientistCouncil(sampleAnalysis(), [experiment], "Review chronological forecast validation");
    const evaluator = run.agents.find((agent) => agent.id === "ml-evaluator");
    assert.ok(!evaluator.findings.some((item) => item.id === "ml:forecast-split"));
    assert.notEqual(evaluator.status, "blocked");
  }
});

test("legacy one-step forecast records without horizon metrics remain reviewable", () => {
  const experiment = regressionExperiment();
  experiment.result = {
    task: "forecast",
    methods: [
      { name: "Naive (last value)", metrics: { mae: 4, rmse: 5, mase: 1.2 }, predictions: [] },
      { name: "Drift (linear trend)", metrics: { mae: 3, rmse: 4, mase: 0.9 }, predictions: [] }
    ],
    bestByMae: "Drift (linear trend)",
    split: { method: "rolling-origin-one-step", trainCount: 30, testCount: 10, excludedTargetRows: 0 },
    warnings: [],
    config: { targetColumn: "revenue" }
  };
  const run = runScientistCouncil(sampleAnalysis(), [experiment], "Review a legacy forecast");
  const evaluator = run.agents.find((agent) => agent.id === "ml-evaluator");
  assert.notEqual(evaluator.status, "blocked");
  assert.ok(run.report.experiments[0].metrics.some((item) => item.scope === "all horizons pooled"));
  assert.ok(!run.report.experiments[0].metrics.some((item) => String(item.scope).startsWith("horizon ")));
});

test("forecast with non-chronological split is critically flagged", () => {
  const experiment = regressionExperiment();
  experiment.result = {
    task: "forecast",
    methods: [
      { name: "Naive (last value)", metrics: { mae: 4, rmse: 5, mase: 1.2 }, predictions: [] },
      { name: "Drift (linear trend)", metrics: { mae: 3, rmse: 4, mase: 0.9 }, predictions: [] }
    ],
    bestByMae: "Drift (linear trend)",
    split: { method: "random", trainCount: 30, testCount: 10, excludedTargetRows: 0 },
    warnings: [],
    config: { targetColumn: "revenue" }
  };
  const run = runScientistCouncil(sampleAnalysis(), [experiment], "Evaluate forecast leakage");
  const evaluator = run.agents.find((agent) => agent.id === "ml-evaluator");
  assert.equal(evaluator.status, "blocked");
  assert.ok(evaluator.findings.some((item) => item.id === "ml:forecast-split" && item.severity === "critical"));
});

test("reproducibility auditor distinguishes partial run metadata from a complete package", () => {
  const run = runScientistCouncil(sampleAnalysis(), [regressionExperiment()], "Check reproducibility");
  const auditor = run.agents.find((agent) => agent.id === "reproducibility-auditor");
  assert.equal(auditor.status, "complete");
  assert.ok(auditor.findings.some((item) => item.id === "repro:run-metadata"));
  assert.match(auditor.findings.find((item) => item.id === "repro:run-metadata").summary, /partial record/);
});

test("blank research question creates a planning warning and cautious status", () => {
  const run = runScientistCouncil(sampleAnalysis(), [], "");
  assert.equal(run.agents[0].status, "needs-review");
  assert.ok(run.agents[0].findings.some((item) => item.id === "planner:question-missing"));
  assert.equal(run.status, "needs-review");
});

test("evidence reviewer blocks missing references and duplicate evidence IDs", () => {
  const valid = {
    evidence: [{ id: "e1", source: "test", label: "metric", value: "2" }, { id: "e1", source: "dup", label: "x", value: "1" }],
    observations: [{ id: "o1", category: "context", title: "obs", detail: "x", evidenceIds: ["missing"] }],
    hypotheses: []
  };
  const result = validateScientistEvidence(valid);
  assert.equal(result.valid, false);
  assert.equal(result.missingReferences[0].evidenceId, "missing");
  assert.deepEqual(result.duplicateEvidenceIds, ["e1"]);
  const reviewer = reviewScientistEvidence(valid);
  assert.equal(reviewer.id, "skeptical-evidence-reviewer");
  assert.equal(reviewer.status, "blocked");
  assert.ok(reviewer.findings.some((item) => item.id === "evidence:missing-refs"));
});

test("council blocks a report when its evidence register fails integrity review", () => {
  const run = runScientistCouncil(sampleAnalysis(), [], "Review evidence");
  const reviewer = run.agents.find((agent) => agent.id === "skeptical-evidence-reviewer");
  assert.equal(reviewer.status, "complete");
  assert.equal(run.mode, "deterministic-local");
});

test("no correlations and no experiments returns an insufficient-evidence status when quality flags are also absent", () => {
  const analysis = sampleAnalysis({
    profile: {
      missingCellCount: 0,
      duplicateRowCount: 0,
      columns: [
        { index: 0, name: "x", type: "number", nonEmptyCount: 40, missingCount: 0, invalidCount: 0, uniqueCount: 40, isConstant: false, outlierCount: 0 }
      ]
    },
    correlations: []
  });
  analysis.dataset.columnCount = 1;
  const run = runScientistCouncil(analysis, [], "Is there a meaningful signal?");
  assert.equal(run.status, "insufficient-evidence");
});

test("all evidence links from the ordinary report resolve in the council", () => {
  const run = runScientistCouncil(sampleAnalysis(), [regressionExperiment()], "Validate a local data claim");
  assert.equal(validateScientistEvidence(run.report).valid, true);
  assert.equal(run.evidenceRegister.length, run.report.evidence.length);
  assert.ok(run.agents.find((agent) => agent.id === "skeptical-evidence-reviewer").findings[0].id === "evidence:all-linked");
});

test("a blocked forecasting split blocks the council without mislabeling the cause as evidence failure", () => {
  const experiment = regressionExperiment();
  experiment.result = {
    task: "forecast",
    methods: [
      { name: "Naive (last value)", metrics: { mae: 4, rmse: 5, mase: 1.2 }, predictions: [] },
      { name: "Drift (linear trend)", metrics: { mae: 3, rmse: 4, mase: 0.9 }, predictions: [] }
    ],
    bestByMae: "Drift (linear trend)",
    split: { method: "random", trainCount: 30, testCount: 10, excludedTargetRows: 0 },
    warnings: [],
    config: { targetColumn: "revenue" }
  };
  const run = runScientistCouncil(sampleAnalysis(), [experiment], "Check forecast leakage");
  assert.equal(run.status, "blocked");
  assert.equal(run.agents.find((agent) => agent.id === "ml-evaluator").status, "blocked");
  assert.equal(run.agents.find((agent) => agent.id === "skeptical-evidence-reviewer").status, "complete");
});
