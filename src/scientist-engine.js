const ENGINE_VERSION = "1.0.0";

function format(value, digits = 3) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "not available";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(value);
}

function addEvidence(evidence, item) {
  evidence.push(item);
  return item.id;
}

function summarizeExperiment(record) {
  const result = record.result;
  const config = result.config ?? {};
  if (result.task === "forecast") {
    return {
      id: record.id,
      runAt: record.runAt,
      sourceFile: record.sourceFile,
      task: "forecast",
      model: "Rolling-origin method comparison",
      targetColumn: String(config.targetColumn ?? ""),
      featureColumns: [],
      splitMethod: result.split.method,
      trainCount: result.split.trainCount,
      testCount: result.split.testCount,
      metrics: result.methods.flatMap((method) => [
        {
          method: method.name,
          scope: "all horizons pooled",
          mae: method.metrics.mae,
          rmse: method.metrics.rmse,
          mase: method.metrics.mase,
        },
        ...(Array.isArray(method.horizonMetrics) ? method.horizonMetrics : []).map((item) => ({
          method: method.name,
          scope: "horizon " + item.horizon,
          forecastCount: item.forecastCount,
          mae: item.metrics.mae,
          rmse: item.metrics.rmse,
          mase: item.metrics.mase,
        })),
        ...(Array.isArray(method.intervalMetrics) ? method.intervalMetrics.map((item) => ({
          method: method.name,
          scope: "90% empirical interval, horizon " + item.horizon,
          calibrationCount: item.calibrationCount,
          intervalCount: item.intervalCount,
          empiricalCoverage: item.empiricalCoverage,
          averageWidth: item.averageWidth,
          averageIntervalScore: item.averageIntervalScore,
          status: item.status,
        })) : [])
      ]),
      baselineMetrics: null,
      beatsBaseline: null,
      bestByMae: result.bestByMae + " pooled; inspect horizon-specific metrics before choosing a method.",
    };
  }
  return {
    id: record.id,
    runAt: record.runAt,
    sourceFile: record.sourceFile,
    task: result.task,
    model: result.model,
    targetColumn: String(config.targetColumn ?? ""),
    featureColumns: Array.isArray(config.featureColumns) ? config.featureColumns : [],
    splitMethod: result.split.method,
    trainCount: result.split.trainCount,
    testCount: result.split.testCount,
    metrics: result.metrics,
    baselineMetrics: result.baselineMetrics,
    beatsBaseline: result.beatsBaseline,
    bestByMae: null,
  };
}

export function generateScientistReport(analysis, experiments = [], researchQuestion = "") {
  if (!analysis || !analysis.dataset || !analysis.profile) {
    throw new Error("Import and analyze a dataset in Data Studio before generating a research report.");
  }

  const evidence = [];
  const observations = [];
  const hypotheses = [];
  const recommendations = [];
  const dataset = analysis.dataset;
  const profile = analysis.profile;
  const rowCount = dataset.rowCount;
  const columns = profile.columns ?? [];

  if (profile.missingCellCount > 0) {
    const id = addEvidence(evidence, {
      id: "quality:missing-cells",
      source: "Data Studio column profile",
      label: "Missing cells",
      value: String(profile.missingCellCount),
      sampleSize: rowCount * dataset.columnCount,
    });
    observations.push({
      id: "observation:missing-cells",
      category: "data-quality",
      title: "Missing values are present",
      detail: profile.missingCellCount + " missing cell(s) were found across " + dataset.columnCount + " columns and " + rowCount + " rows.",
      evidenceIds: [id],
    });
  }

  if (profile.duplicateRowCount > 0) {
    const id = addEvidence(evidence, {
      id: "quality:duplicate-rows",
      source: "Data Studio dataset profile",
      label: "Duplicate rows",
      value: String(profile.duplicateRowCount),
      sampleSize: rowCount,
    });
    observations.push({
      id: "observation:duplicate-rows",
      category: "data-quality",
      title: "Duplicate rows were detected",
      detail: profile.duplicateRowCount + " duplicate row(s) were found. This may be expected repetition or an ingestion issue; the report does not remove them.",
      evidenceIds: [id],
    });
    hypotheses.push({
      id: "hypothesis:duplicate-rows",
      statement: "Some repeated records may come from duplicate ingestion or legitimate repeated measurements.",
      evidenceIds: [id],
      suggestedTest: "Compare stable record identifiers, timestamps and source-system extracts before deduplicating.",
      caveat: "Identical rows are not necessarily erroneous; repeated measurements can be valid.",
    });
  }

  for (const column of columns) {
    if (column.missingCount > 0) {
      const id = addEvidence(evidence, {
        id: "column:" + column.index + ":missing",
        source: "Data Studio column profile",
        label: column.name + " missing cells",
        value: column.missingCount + " / " + rowCount,
        sampleSize: rowCount,
      });
      observations.push({
        id: "observation:missing:" + column.index,
        category: "data-quality",
        title: "Missing values in " + column.name,
        detail: column.name + " has " + column.missingCount + " missing value(s) (" + format((column.missingCount / Math.max(1, rowCount)) * 100, 1) + "% of rows).",
        evidenceIds: [id],
      });
      hypotheses.push({
        id: "hypothesis:missing:" + column.index,
        statement: "Missingness in " + column.name + " may be related to the collection process, time period or another field.",
        evidenceIds: [id],
        suggestedTest: "Compare missingness rates across time periods and relevant groups, then inspect source records before choosing an imputation strategy.",
        caveat: "A missing-value count alone cannot identify the missingness mechanism.",
      });
    }

    if (column.isConstant) {
      const id = addEvidence(evidence, {
        id: "column:" + column.index + ":constant",
        source: "Data Studio column profile",
        label: column.name + " unique values",
        value: String(column.uniqueCount),
        sampleSize: rowCount,
      });
      observations.push({
        id: "observation:constant:" + column.index,
        category: "data-quality",
        title: "Constant column: " + column.name,
        detail: column.name + " has only one observed unique value and may not add predictive information in this dataset.",
        evidenceIds: [id],
      });
    }

    if (column.type === "mixed") {
      const id = addEvidence(evidence, {
        id: "column:" + column.index + ":mixed",
        source: "Data Studio schema inference",
        label: column.name + " inferred type",
        value: "mixed",
        sampleSize: column.nonEmptyCount,
      });
      observations.push({
        id: "observation:mixed:" + column.index,
        category: "data-quality",
        title: "Mixed values in " + column.name,
        detail: column.name + " contains values that do not fit one inferred type. Numeric analysis may omit or impute some entries.",
        evidenceIds: [id],
      });
      hypotheses.push({
        id: "hypothesis:mixed:" + column.index,
        statement: "The mixed values in " + column.name + " may represent inconsistent formatting, units or category encodings.",
        evidenceIds: [id],
        suggestedTest: "Inspect representative raw records and document allowed formats/units before normalizing the column.",
        caveat: "The type inference is a heuristic and does not know the domain meaning of each value.",
      });
    }

    if (column.outlierCount > 0) {
      const id = addEvidence(evidence, {
        id: "column:" + column.index + ":iqr-flags",
        source: "Data Studio IQR outlier rule",
        label: column.name + " IQR flags",
        value: String(column.outlierCount),
        sampleSize: column.nonEmptyCount,
      });
      observations.push({
        id: "observation:outliers:" + column.index,
        category: "data-quality",
        title: "Extreme values flagged in " + column.name,
        detail: column.outlierCount + " value(s) were flagged by the 1.5×IQR rule. They have not been removed or classified as errors.",
        evidenceIds: [id],
      });
      hypotheses.push({
        id: "hypothesis:outliers:" + column.index,
        statement: "Some extreme values in " + column.name + " may be rare valid events or recording errors.",
        evidenceIds: [id],
        suggestedTest: "Verify flagged records against their source and compare model results with and without a documented sensitivity filter.",
        caveat: "An IQR flag is not proof that a value is wrong; rare events can be important.",
      });
    }
  }

  const validCorrelations = (analysis.correlations ?? [])
    .filter((pair) => typeof pair.correlation === "number" && Number.isFinite(pair.correlation))
    .sort((left, right) => Math.abs(right.correlation) - Math.abs(left.correlation));
  for (const pair of validCorrelations.slice(0, 5)) {
    const strength = Math.abs(pair.correlation);
    if (strength < 0.4) continue;
    const smallSample = pair.nPairs < 30;
    const id = addEvidence(evidence, {
      id: "correlation:" + pair.xName + "|" + pair.yName,
      source: "Data Studio Pearson correlation",
      label: pair.xName + " / " + pair.yName + " Pearson r",
      value: format(pair.correlation, 4),
      sampleSize: pair.nPairs,
    });
    observations.push({
      id: "observation:correlation:" + pair.xName + "|" + pair.yName,
      category: "association",
      title: smallSample ? "Exploratory association: " + pair.xName + " and " + pair.yName : "Candidate linear association: " + pair.xName + " and " + pair.yName,
      detail: "Observed Pearson r = " + format(pair.correlation, 4) + " from " + pair.nPairs + " complete pairs." + (smallSample ? " The sample is small, so this estimate is especially uncertain." : " This is a pairwise association in the loaded sample."),
      evidenceIds: [id],
    });
    hypotheses.push({
      id: "hypothesis:correlation:" + pair.xName + "|" + pair.yName,
      statement: pair.xName + " and " + pair.yName + " may be linearly associated in the observed sample.",
      evidenceIds: [id],
      suggestedTest: "Predefine this relationship, inspect the scatter plot, examine time/group segments and plausible confounders, then validate on a fresh holdout or independent sample.",
      caveat: "Correlation does not establish causation. " + (smallSample ? "The pair count is below 30; replicate with more observations. " : "") + "Searching many pairs can surface chance patterns.",
    });
  }

  if (validCorrelations.length > 1) {
    const id = addEvidence(evidence, {
      id: "analysis:correlation-search",
      source: "Data Studio pairwise correlation scan",
      label: "Pairs inspected",
      value: String(validCorrelations.length),
    });
    observations.push({
      id: "observation:multiple-pairs",
      category: "context",
      title: "Multiple relationships were inspected",
      detail: validCorrelations.length + " pairwise correlation(s) were calculated. The strongest observed pairs are shown as exploratory candidates, not confirmed discoveries.",
      evidenceIds: [id],
    });
  }

  const experimentSummaries = experiments.slice(0, 20).map(summarizeExperiment);
  for (const record of experiments.slice(0, 20)) {
    const result = record.result;
    if (result.task === "regression") {
      const candidate = result.metrics.rmse;
      const baseline = result.baselineMetrics.rmse;
      const id = addEvidence(evidence, {
        id: "experiment:" + record.id + ":rmse",
        source: "ML Workbench holdout evaluation",
        label: "Regression RMSE / baseline",
        value: format(candidate) + " / " + format(baseline),
        sampleSize: result.split.testCount,
      });
      observations.push({
        id: "observation:experiment:" + record.id,
        category: "model-evaluation",
        title: result.beatsBaseline ? "Regression candidate beat its baseline on this holdout" : "Regression candidate did not beat its baseline",
        detail: "Ridge RMSE " + format(candidate) + " versus training-mean RMSE " + format(baseline) + " on " + result.split.testCount + " held-out row(s).",
        evidenceIds: [id],
      });
      hypotheses.push({
        id: "hypothesis:experiment:" + record.id,
        statement: result.beatsBaseline ? "The selected features may contain predictive signal for " + String(result.config.targetColumn ?? "the target") + " under this split." : "The selected features may not add stable predictive signal for " + String(result.config.targetColumn ?? "the target") + " under this split.",
        evidenceIds: [id],
        suggestedTest: result.beatsBaseline ? "Evaluate on a fresh later period or independent dataset and inspect residuals before considering any deployment." : "Review target quality, feature relevance and sample size; compare additional domain-informed features on a new validation design.",
        caveat: "One holdout comparison is not proof of generalization; repeated feature tuning can overfit the holdout.",
      });
    } else if (result.task === "classification") {
      const candidate = result.metrics.macroF1;
      const baseline = result.baselineMetrics.macroF1;
      const id = addEvidence(evidence, {
        id: "experiment:" + record.id + ":macro-f1",
        source: "ML Workbench holdout evaluation",
        label: "Classification macro F1 / baseline",
        value: format(candidate) + " / " + format(baseline),
        sampleSize: result.split.evaluatedTestCount ?? result.split.testCount,
      });
      observations.push({
        id: "observation:experiment:" + record.id,
        category: "model-evaluation",
        title: result.beatsBaseline ? "Classifier beat its baseline on this holdout" : "Classifier did not beat its baseline",
        detail: "Softmax macro F1 " + format(candidate) + " versus majority baseline macro F1 " + format(baseline) + " on " + (result.split.evaluatedTestCount ?? result.split.testCount) + " evaluated row(s).",
        evidenceIds: [id],
      });
      hypotheses.push({
        id: "hypothesis:experiment:" + record.id,
        statement: result.beatsBaseline ? "The selected numeric features may help distinguish the target classes under this split." : "The selected numeric features may not separate the target classes reliably under this split.",
        evidenceIds: [id],
        suggestedTest: "Inspect the confusion matrix and per-class support, then validate on a new sample with the same class definitions.",
        caveat: "Class imbalance, unseen classes and holdout reuse can make summary scores misleading.",
      });
    } else {
      const naive = result.methods.find((method) => method.name === "Naive (last value)");
      const best = result.methods.find((method) => method.name === result.bestByMae);
      if (naive && best) {
        const id = addEvidence(evidence, {
          id: "experiment:" + record.id + ":forecast-mae",
          source: "ML Workbench rolling-origin evaluation",
          label: "Best forecast method / naive MAE",
          value: best.name + " / " + format(naive.metrics.mae),
          sampleSize: result.split.testCount,
        });
        observations.push({
          id: "observation:forecast:" + record.id,
          category: "model-evaluation",
          title: best.name === naive.name ? "Naive forecast remained strongest on this holdout" : best.name + " had the lowest MAE on this holdout",
          detail: "Best method by MAE: " + best.name + " (" + format(best.metrics.mae) + "); naive MAE: " + format(naive.metrics.mae) + " across " + result.split.testCount + " one-step forecast(s).",
          evidenceIds: [id],
        });
        hypotheses.push({
          id: "hypothesis:forecast:" + record.id,
          statement: best.name === naive.name ? "The series may not contain enough stable trend signal for the tested alternatives to improve on the last-value baseline." : best.name + " may capture a useful pattern beyond the last-value baseline for one-step forecasts.",
          evidenceIds: [id],
          suggestedTest: "Repeat rolling-origin evaluation across several later windows and compare a seasonal-naive baseline where seasonality is plausible.",
          caveat: "This is a one-step rolling-origin result, not a multi-step forecast guarantee.",
        });
      }
    }
  }

  if (!observations.length) {
    observations.push({
      id: "observation:no-rule-flags",
      category: "context",
      title: "No prominent rule-based flags were generated",
      detail: "The current profile did not trigger the report's conservative rules. This does not prove that the dataset is complete, unbiased or fit for purpose.",
      evidenceIds: [],
    });
  }

  if (profile.missingCellCount > 0 || profile.duplicateRowCount > 0 || columns.some((column) => column.outlierCount > 0 || column.type === "mixed")) {
    recommendations.push("Verify data-quality flags against source records before deleting, imputing or transforming values.");
  }
  if (validCorrelations.length > 0) {
    recommendations.push("Choose a small number of relationships in advance, inspect relevant plots and group/time slices, then validate them on new observations.");
  }
  if (experiments.length === 0) {
    recommendations.push("Run a suitable regression, classification or rolling-origin evaluation in ML Workbench and compare the candidate with its baseline.");
  } else if (experiments.some((record) => record.result.task !== "forecast" && record.result.beatsBaseline)) {
    recommendations.push("A candidate beat a baseline on at least one holdout; repeat on a fresh untouched period or independent sample before relying on it.");
  } else {
    recommendations.push("No regression/classification candidate in the current history beat its baseline; do not promote a model based on these runs.");
  }
  if (validCorrelations.length > 1) {
    recommendations.push("Treat the strongest pairwise associations as exploratory because inspecting many pairs increases the chance of chance patterns.");
  }

  const limitations = [
    "Scientist Lab v1 is deterministic rule-based software, not a generative AI model or a human scientist.",
    "Generated hypotheses are untested suggestions, not discoveries or conclusions.",
    "Pairwise correlation does not establish causality; confounding, selection effects and temporal structure may explain an association.",
    "Multiple pairwise comparisons can surface chance patterns. No p-values or statistical-significance claims are computed.",
    "Small samples, missingness and repeated use of the same holdout limit reliability.",
    "IQR outlier flags and missing-value counts do not prove records are erroneous.",
    "No external datasets, web sources, independent replication or controlled experiments were used in this report.",
  ];

  return {
    engine: "DarkFinMo Scientist Lab",
    version: ENGINE_VERSION,
    generatedAt: new Date().toISOString(),
    researchQuestion: String(researchQuestion ?? "").trim().slice(0, 300),
    dataset: {
      fileName: analysis.fileName,
      rows: rowCount,
      columns: dataset.columnCount,
      delimiter: dataset.delimiter === "\t" ? "tab" : dataset.delimiter,
      hasHeader: dataset.hasHeader,
      schema: columns.map((column) => ({
        name: column.name,
        type: column.type,
        missingCount: column.missingCount,
        uniqueCount: column.uniqueCount,
        outlierCount: column.outlierCount,
        isConstant: column.isConstant,
      })),
    },
    observations: observations.slice(0, 30),
    hypotheses: hypotheses.slice(0, 20),
    experiments: experimentSummaries,
    recommendations: [...new Set(recommendations)].slice(0, 10),
    limitations,
    evidence,
  };
}

export function scientistReportToMarkdown(report) {
  const lines = [
    "# DarkFinMo Scientist Lab Report",
    "",
    "Generated: " + report.generatedAt,
    "Engine: " + report.engine + " v" + report.version,
    "Dataset: " + report.dataset.fileName + " (" + report.dataset.rows + " rows × " + report.dataset.columns + " columns)",
    "",
  ];
  if (report.researchQuestion) lines.push("## Research question", "", report.researchQuestion, "");
  lines.push("## Observations", "");
  for (const item of report.observations) {
    lines.push("### " + item.title, "", item.detail, "", "Evidence: " + (item.evidenceIds.join(", ") || "none"), "");
  }
  lines.push("## Candidate hypotheses (not confirmed)", "");
  for (const item of report.hypotheses) {
    lines.push("### " + item.statement, "", "Evidence: " + item.evidenceIds.join(", "), "", "Suggested test: " + item.suggestedTest, "", "Caveat: " + item.caveat, "");
  }
  lines.push("## Experiment summaries", "");
  if (!report.experiments.length) lines.push("No ML Workbench experiment is in the current in-memory session.", "");
  for (const item of report.experiments) {
    lines.push("- Run " + item.id + " · " + item.task + " · " + item.model + " · target " + item.targetColumn + " · " + item.trainCount + " train / " + item.testCount + " test · split " + item.splitMethod);
  }
  lines.push("", "## Recommended next steps", "");
  for (const item of report.recommendations) lines.push("- " + item);
  lines.push("", "## Limitations", "");
  for (const item of report.limitations) lines.push("- " + item);
  lines.push("");
  return lines.join("\n");
}
