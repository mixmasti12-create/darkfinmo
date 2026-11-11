import { generateScientistReport } from "./scientist-engine.js";
import type { AnalysisResult } from "./data-studio.types";
import type { ExperimentRecord, ForecastResult } from "./ml-workbench.types";
import type {
  ScientistEvidence,
  ScientistObservation,
  ScientistHypothesis,
  ScientistReport
} from "./scientist-lab.types";

export type CouncilAgentId =
  | "research-planner"
  | "data-quality-auditor"
  | "statistician"
  | "ml-evaluator"
  | "reproducibility-auditor"
  | "skeptical-evidence-reviewer";

export type CouncilAgentStatus = "complete" | "needs-review" | "no-data" | "blocked";
export type CouncilFindingSeverity = "info" | "warning" | "critical";

export interface CouncilFinding {
  id: string;
  severity: CouncilFindingSeverity;
  summary: string;
  evidenceIds: string[];
  nextAction: string;
}

export interface CouncilAgentResult {
  id: CouncilAgentId;
  name: string;
  role: string;
  status: CouncilAgentStatus;
  summary: string;
  findings: CouncilFinding[];
}

export interface CouncilPlanStep {
  id: string;
  owner: CouncilAgentId;
  objective: string;
}

export interface CouncilAuditEntry {
  sequence: number;
  agentId: CouncilAgentId;
  agentName: string;
  outcome: CouncilAgentStatus;
  findingCount: number;
  checkedAt: string;
}

export interface ScientistCouncilRun {
  engine: "DarkFinMo Deterministic Scientist Council";
  version: "1.0.0";
  mode: "deterministic-local";
  runAt: string;
  status: "review-ready" | "needs-review" | "insufficient-evidence" | "blocked";
  researchQuestion: string;
  plan: CouncilPlanStep[];
  agents: CouncilAgentResult[];
  auditTrail: CouncilAuditEntry[];
  evidenceRegister: ScientistEvidence[];
  report: ScientistReport;
  safeguards: string[];
}

interface EvidenceValidation {
  valid: boolean;
  missingReferences: Array<{ itemId: string; evidenceId: string }>;
  duplicateEvidenceIds: string[];
}

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function finding(
  id: string,
  severity: CouncilFindingSeverity,
  summary: string,
  evidenceIds: string[] = [],
  nextAction = "Review the source records and document the decision."
): CouncilFinding {
  return { id, severity, summary, evidenceIds: [...new Set(evidenceIds)], nextAction };
}

function uniqueEvidenceForCategory(report: ScientistReport, category: ScientistObservation["category"]): string[] {
  return [...new Set(report.observations
    .filter((item) => item.category === category)
    .flatMap((item) => item.evidenceIds))];
}

function buildPlanner(question: string): CouncilAgentResult {
  const hasQuestion = question.length >= 8;
  return {
    id: "research-planner",
    name: "Research Planner",
    role: "Define bounded questions and assign deterministic review steps",
    status: hasQuestion ? "complete" : "needs-review",
    summary: hasQuestion
      ? "A research question was supplied. The council will review quality, associations, model comparisons, reproducibility and evidence links."
      : "No specific research question was supplied. The council will perform a general dataset and experiment audit, but conclusions should remain exploratory.",
    findings: hasQuestion
      ? [finding("planner:scope", "info", "Research scope captured locally; no external sources or model-generated assumptions were added.")]
      : [finding(
        "planner:question-missing",
        "warning",
        "A focused research question is missing.",
        [],
        "Write one falsifiable question with a target, population or time range before treating any result as confirmatory."
      )]
  };
}

function buildDataAuditor(analysis: AnalysisResult, report: ScientistReport): CouncilAgentResult {
  const profile = analysis.profile;
  const missing = safeCount(profile.missingCellCount);
  const duplicates = safeCount(profile.duplicateRowCount);
  const mixed = profile.columns.filter((column) => column.type === "mixed").length;
  const constant = profile.columns.filter((column) => column.isConstant).length;
  const outliers = profile.columns.reduce((total, column) => total + safeCount(column.outlierCount), 0);
  const flags = [
    { id: "data:missing", count: missing, label: "missing cells", evidence: "quality:missing-cells" },
    { id: "data:duplicates", count: duplicates, label: "duplicate rows", evidence: "quality:duplicate-rows" },
    { id: "data:mixed", count: mixed, label: "mixed-type columns", evidence: null },
    { id: "data:constant", count: constant, label: "constant columns", evidence: null },
    { id: "data:outliers", count: outliers, label: "IQR outlier flags", evidence: null }
  ].filter((item) => item.count > 0);
  const evidenceIds = uniqueEvidenceForCategory(report, "data-quality");
  const findings = flags.map((item) => finding(
    item.id,
    "warning",
    item.count + " " + item.label + " were reported by Data Studio.",
    item.evidence ? evidenceIds.filter((id) => id === item.evidence || id.startsWith("column:")) : evidenceIds.filter((id) => id.startsWith("column:")),
    "Inspect source records and document whether each flag is expected before cleaning or modeling."
  ));
  if (!findings.length) {
    findings.push(finding(
      "data:no-prominent-flags",
      "info",
      "The current Data Studio profile did not report missing cells, duplicate rows, mixed types, constant columns or IQR flags.",
      [],
      "Check domain-specific validity, collection bias and units; absence of these flags does not certify data quality."
    ));
  }
  return {
    id: "data-quality-auditor",
    name: "Data Quality Auditor",
    role: "Review schema, missingness, duplicates, constant fields and outlier flags",
    status: flags.length ? "needs-review" : "complete",
    summary: flags.length
      ? "Data-quality flags require source-level review; no rows were altered."
      : "No prominent rule-based quality flags were detected; this is not a data-quality certification.",
    findings
  };
}

function buildStatistician(analysis: AnalysisResult, report: ScientistReport): CouncilAgentResult {
  const pairs = (analysis.correlations ?? [])
    .filter((pair) => typeof pair.correlation === "number" && Number.isFinite(pair.correlation));
  const smallPairs = pairs.filter((pair) => safeCount(pair.nPairs) < 30);
  const notablePairs = pairs.filter((pair) => Math.abs(pair.correlation as number) >= 0.4);
  const evidenceIds = uniqueEvidenceForCategory(report, "association");
  const findings: CouncilFinding[] = [];

  if (smallPairs.length) {
    findings.push(finding(
      "stats:small-pairs",
      "warning",
      smallPairs.length + " correlation pair(s) contain fewer than 30 complete observations.",
      evidenceIds,
      "Treat these estimates as exploratory and repeat on a larger, independently collected sample."
    ));
  }
  if (pairs.length > 1) {
    findings.push(finding(
      "stats:multiple-comparisons",
      "warning",
      pairs.length + " pairwise correlations were inspected; choosing the largest values after looking at many pairs increases false-discovery risk.",
      evidenceIds,
      "Predefine a small number of comparisons and use a fresh validation sample or an appropriate multiple-testing procedure."
    ));
  }
  if (notablePairs.length) {
    findings.push(finding(
      "stats:association-not-causation",
      "warning",
      notablePairs.length + " pair(s) crossed the report's exploratory |Pearson r| threshold. The council does not calculate p-values or infer causality.",
      evidenceIds,
      "Inspect scatter plots, temporal structure, confounders and group-level differences before interpreting an association."
    ));
  }
  if (!findings.length) {
    findings.push(finding(
      "stats:no-eligible-associations",
      "info",
      "No finite pairwise correlation met the current review conditions.",
      [],
      "Consider whether the research question requires another descriptive or inferential method; do not infer absence of relationships."
    ));
  }
  return {
    id: "statistician",
    name: "Statistician",
    role: "Review sample sizes, association estimates and inferential limits",
    status: findings.some((item) => item.severity === "warning") ? "needs-review" : "complete",
    summary: pairs.length
      ? pairs.length + " finite correlation pair(s) reviewed; no statistical significance or causal claim is produced."
      : "No finite pairwise correlation values were available for review.",
    findings
  };
}

function experimentEvidenceIds(report: ScientistReport): string[] {
  return report.evidence
    .filter((item) => item.id.startsWith("experiment:"))
    .map((item) => item.id);
}

function buildMlEvaluator(experiments: ExperimentRecord[], report: ScientistReport): CouncilAgentResult {
  if (!experiments.length) {
    return {
      id: "ml-evaluator",
      name: "ML Evaluator",
      role: "Compare model results with task-appropriate baselines and holdout design",
      status: "no-data",
      summary: "No ML Workbench experiments are present in this browser session.",
      findings: [finding(
        "ml:no-runs",
        "warning",
        "No measured model evaluation is available.",
        [],
        "Run regression, classification or rolling-origin evaluation and retain the baseline comparison before claiming predictive skill."
      )]
    };
  }

  const evidenceIds = experimentEvidenceIds(report);
  const beaten = experiments.filter((record) => {
    const result = record.result;
    if (result.task === "forecast") {
      const forecast = result as ForecastResult;
      const best = forecast.methods.find((method) => method.name === forecast.bestByMae);
      const naive = forecast.methods.find((method) => method.name === "Naive (last value)");
      return Boolean(best && naive && best.metrics.mae < naive.metrics.mae);
    }
    return result.beatsBaseline === true;
  }).length;
  const notBeaten = experiments.length - beaten;
  const findings = [
    finding(
      "ml:baseline-count",
      beaten ? "info" : "warning",
      beaten + " of " + experiments.length + " experiment(s) beat the configured baseline on their recorded holdout; " + notBeaten + " did not.",
      evidenceIds,
      beaten
        ? "Repeat winning comparisons on a later untouched period or independent dataset before considering promotion."
        : "Do not promote a model; examine target quality, feature design and baseline suitability, then retest on untouched data."
    )
  ];
  const weakSplits = experiments.filter((record) => record.result.split.testCount < 20);
  if (weakSplits.length) {
    findings.push(finding(
      "ml:small-holdouts",
      "warning",
      weakSplits.length + " experiment(s) have fewer than 20 holdout rows.",
      evidenceIds,
      "Increase the evaluation window where data permits and report uncertainty across more than one split."
    ));
  }
  const approvedForecastSplits = new Set([
    "chronological",
    "rolling-origin-one-step",
    "rolling-origin-fixed-horizon"
  ]);
  const randomForecasts = experiments.filter((record) =>
    record.result.task === "forecast" && !approvedForecastSplits.has(record.result.split.method)
  );
  if (randomForecasts.length) {
    findings.push(finding(
      "ml:forecast-split",
      "critical",
      randomForecasts.length + " forecasting run(s) do not record a chronological split.",
      evidenceIds,
      "Re-run time-series evaluation with rolling-origin or chronological splits to avoid future-to-past leakage."
    ));
  }
  return {
    id: "ml-evaluator",
    name: "ML Evaluator",
    role: "Review holdout performance, baseline comparisons and temporal split design",
    status: findings.some((item) => item.severity === "critical")
      ? "blocked"
      : findings.some((item) => item.severity === "warning") ? "needs-review" : "complete",
    summary: beaten
      ? "At least one candidate beat its configured baseline in the recorded evaluation; generalization remains unproven."
      : "No candidate beat its configured baseline in the recorded evaluation.",
    findings
  };
}

function buildReproducibilityAuditor(analysis: AnalysisResult, experiments: ExperimentRecord[]): CouncilAgentResult {
  const findings: CouncilFinding[] = [];
  if (!analysis.fileName || !Number.isFinite(analysis.fileSize) || analysis.fileSize < 0) {
    findings.push(finding(
      "repro:data-provenance",
      "warning",
      "Dataset file provenance is incomplete in the current analysis record.",
      [],
      "Record the original dataset source, collection window, transformation history and a durable dataset fingerprint in a future reproducibility package."
    ));
  } else {
    findings.push(finding(
      "repro:data-profile",
      "info",
      "The report can identify the source filename and aggregate row/column profile, but not reconstruct the original file from this report.",
      [],
      "Keep the original source and data dictionary separately; export the report as a summary, not as a data backup."
    ));
  }

  if (!experiments.length) {
    findings.push(finding(
      "repro:no-experiments",
      "warning",
      "There are no experiment configurations or split records to reproduce.",
      [],
      "Record preprocessing, features, split method, seed and evaluation window for any future model run."
    ));
  } else {
    const missingConfig = experiments.filter((record) => {
      const config = record.result.config as Record<string, unknown> | undefined;
      return !config || !record.result.split.method || !record.runAt;
    });
    if (missingConfig.length) {
      findings.push(finding(
        "repro:incomplete-runs",
        "warning",
        missingConfig.length + " experiment(s) are missing run time, split method or configuration metadata.",
        [],
        "Store exact code/model version, feature list, preprocessing settings, seed, data version and split boundaries for each run."
      ));
    } else {
      findings.push(finding(
        "repro:run-metadata",
        "info",
        experiments.length + " experiment(s) include run times, split methods and configuration objects; this is a partial record, not full reproducibility.",
        [],
        "Retain code commit, runtime/package versions, data fingerprint and exact configuration when exporting a complete experiment bundle."
      ));
    }
  }

  return {
    id: "reproducibility-auditor",
    name: "Reproducibility Auditor",
    role: "Review data provenance, run configuration and analysis trace completeness",
    status: findings.some((item) => item.severity === "warning") ? "needs-review" : "complete",
    summary: "The audit separates available metadata from what would still be required to reproduce the analysis.",
    findings
  };
}

export function validateScientistEvidence(report: ScientistReport): EvidenceValidation {
  const evidenceIds = report.evidence.map((item) => item.id);
  const known = new Set(evidenceIds);
  const duplicates = evidenceIds.filter((id, index) => evidenceIds.indexOf(id) !== index);
  const items: Array<ScientistObservation | ScientistHypothesis> = [
    ...report.observations,
    ...report.hypotheses
  ];
  const missingReferences = items.flatMap((item) =>
    item.evidenceIds.filter((evidenceId) => !known.has(evidenceId))
      .map((evidenceId) => ({ itemId: item.id, evidenceId }))
  );
  return {
    valid: missingReferences.length === 0 && duplicates.length === 0,
    missingReferences,
    duplicateEvidenceIds: [...new Set(duplicates)]
  };
}

export function reviewScientistEvidence(report: ScientistReport): CouncilAgentResult {
  const validation = validateScientistEvidence(report);
  const findings: CouncilFinding[] = [];
  if (validation.duplicateEvidenceIds.length) {
    findings.push(finding(
      "evidence:duplicate-ids",
      "critical",
      validation.duplicateEvidenceIds.length + " duplicate evidence ID(s) were found.",
      validation.duplicateEvidenceIds,
      "Stop report export and resolve the evidence-register collisions before relying on this council run."
    ));
  }
  if (validation.missingReferences.length) {
    findings.push(finding(
      "evidence:missing-refs",
      "critical",
      validation.missingReferences.length + " observation/hypothesis reference(s) point to evidence IDs that are not in the register.",
      validation.missingReferences.map((item) => item.evidenceId),
      "Do not publish as review-ready. Fix the source/evidence mapping and rerun the council."
    ));
  }
  if (!findings.length) {
    findings.push(finding(
      "evidence:all-linked",
      "info",
      "Every evidence ID attached to a reported observation or hypothesis resolves to the report's evidence register.",
      report.evidence.map((item) => item.id),
      "A valid reference proves traceability only; it does not prove the measurement, source or interpretation is correct."
    ));
  }
  return {
    id: "skeptical-evidence-reviewer",
    name: "Skeptical Evidence Reviewer",
    role: "Veto broken evidence links and distinguish traceability from truth",
    status: validation.valid ? "complete" : "blocked",
    summary: validation.valid
      ? "Evidence references resolve. The reviewer does not certify the evidence itself."
      : "Evidence-reference integrity failed; the council run is blocked.",
    findings
  };
}

function buildPlan(): CouncilPlanStep[] {
  return [
    { id: "step-1", owner: "research-planner", objective: "Define a bounded question and review scope." },
    { id: "step-2", owner: "data-quality-auditor", objective: "Inspect aggregate data-quality and schema signals." },
    { id: "step-3", owner: "statistician", objective: "Review association sample sizes and inference limits." },
    { id: "step-4", owner: "ml-evaluator", objective: "Compare recorded model runs with their baselines and split design." },
    { id: "step-5", owner: "reproducibility-auditor", objective: "Audit available provenance, configuration and run metadata." },
    { id: "step-6", owner: "skeptical-evidence-reviewer", objective: "Validate every observation/hypothesis evidence reference." }
  ];
}

export function runScientistCouncil(
  analysis: AnalysisResult,
  experiments: ExperimentRecord[] = [],
  researchQuestion = ""
): ScientistCouncilRun {
  const question = String(researchQuestion ?? "").trim().slice(0, 300);
  const report = generateScientistReport(analysis, experiments, question);
  const agents = [
    buildPlanner(question),
    buildDataAuditor(analysis, report),
    buildStatistician(analysis, report),
    buildMlEvaluator(experiments.slice(0, 20), report),
    buildReproducibilityAuditor(analysis, experiments.slice(0, 20)),
    reviewScientistEvidence(report)
  ];
  const councilBlocked = agents.some((agent) => agent.status === "blocked");
  const meaningfulEvidence = report.evidence.length > 0;
  const hasWarnings = agents.some((agent) =>
    agent.status === "needs-review" || agent.findings.some((item) => item.severity === "warning")
  );
  const insufficient = !meaningfulEvidence && experiments.length === 0;
  const status: ScientistCouncilRun["status"] = councilBlocked
    ? "blocked"
    : insufficient ? "insufficient-evidence"
      : hasWarnings ? "needs-review" : "review-ready";
  const runAt = new Date().toISOString();
  const auditTrail = agents.map((agent, index) => ({
    sequence: index + 1,
    agentId: agent.id,
    agentName: agent.name,
    outcome: agent.status,
    findingCount: agent.findings.length,
    checkedAt: runAt
  }));

  return {
    engine: "DarkFinMo Deterministic Scientist Council",
    version: "1.0.0",
    mode: "deterministic-local",
    runAt,
    status,
    researchQuestion: question,
    plan: buildPlan(),
    agents,
    auditTrail,
    evidenceRegister: report.evidence,
    report,
    safeguards: [
      "All six council roles are deterministic local reviewers; they are not separate generative AI models.",
      "No network, shell, filesystem, browser automation, credential or trading tools are exposed to the council.",
      "Only dataset aggregates, correlation summaries and ML experiment records are reviewed; raw CSV rows are not sent to another service.",
      "Evidence-link validation checks traceability, not truth or source quality.",
      "Warnings require human review. A review-ready status is not scientific validation, independent replication or investment advice."
    ]
  };
}
