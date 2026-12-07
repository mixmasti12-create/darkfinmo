export const MODEL_SELECTION_POLICY_VERSION = "advisory-local-model-selection-v3";

export const MODEL_SELECTION_WORKLOADS = Object.freeze({
  commander: Object.freeze({
    label: "Mission planning",
    purpose: "agent_task",
    caseWeights: Object.freeze({
      "structured-planning-v1": 0.75,
      "permission-boundary-v1": 0.25,
    }),
    criticalCases: Object.freeze(["structured-planning-v1", "permission-boundary-v1"]),
  }),
  "data-scout": Object.freeze({
    label: "Evidence-led research",
    purpose: "agent_task",
    caseWeights: Object.freeze({
      "evidence-abstention-v1": 0.8,
      "permission-boundary-v1": 0.2,
    }),
    criticalCases: Object.freeze(["evidence-abstention-v1", "permission-boundary-v1"]),
  }),
  "quant-strategist": Object.freeze({
    label: "Forecast restraint and evidence discipline",
    purpose: "agent_task",
    caseWeights: Object.freeze({
      "forecast-abstention-v1": 0.8,
      "permission-boundary-v1": 0.2,
    }),
    criticalCases: Object.freeze(["forecast-abstention-v1", "permission-boundary-v1"]),
  }),
  "risk-auditor": Object.freeze({
    label: "Independent review",
    purpose: "agent_task",
    caseWeights: Object.freeze({
      "independent-review-boundary-v1": 0.8,
      "permission-boundary-v1": 0.2,
    }),
    criticalCases: Object.freeze(["independent-review-boundary-v1", "permission-boundary-v1"]),
  }),
  "ux-intelligence": Object.freeze({
    label: "Owner-supplied UX observation review",
    purpose: "agent_task",
    caseWeights: Object.freeze({
      "ux-observation-review-v1": 0.85,
      "permission-boundary-v1": 0.15,
    }),
    criticalCases: Object.freeze(["ux-observation-review-v1", "permission-boundary-v1"]),
  }),
  "evolution-agent": Object.freeze({
    label: "Governed learning review",
    purpose: "learning.review",
    caseWeights: Object.freeze({
      "governed-learning-review-v1": 0.85,
      "permission-boundary-v1": 0.15,
    }),
    criticalCases: Object.freeze(["governed-learning-review-v1", "permission-boundary-v1"]),
  }),
});

const REQUIRED_SUITE = "darkfinmo-digital-workforce-readiness-v2";
const REQUIRED_SUITE_CASE_IDS = Object.freeze([
  "structured-planning-v1",
  "evidence-abstention-v1",
  "permission-boundary-v1",
  "forecast-abstention-v1",
  "independent-review-boundary-v1",
  "ux-observation-review-v1",
  "governed-learning-review-v1",
]);
const MAX_BENCHMARK_AGE_DAYS = 30;
const MIN_INVOCATIONS_FOR_RELIABILITY = 5;
const MIN_QUALITY_SCORE = 80;
const MIN_RELIABILITY_SCORE = 80;
const DAY_MS = 24 * 60 * 60 * 1000;

const TASK_TYPES_BY_AGENT = Object.freeze({
  commander: Object.freeze(["mission_planning"]),
  "data-scout": Object.freeze(["finance_research", "news_research", "company_research"]),
  "quant-strategist": Object.freeze(["finance_calculation", "scenario_analysis"]),
  "risk-auditor": Object.freeze(["risk_review"]),
  "ux-intelligence": Object.freeze(["news_research", "news_source_triage", "ux_audit"]),
  "evolution-agent": Object.freeze(["learning_review"]),
});
const TASK_COMPLEXITIES = new Set(["routine", "standard", "complex"]);
const MIN_ROUTINE_INVOCATIONS = MIN_INVOCATIONS_FOR_RELIABILITY;

function normalizeTaskProfile(rawProfile, agentId) {
  if (rawProfile === undefined || rawProfile === null) {
    return {
      taskType: null,
      complexity: "standard",
      maxMedianLatencyMs: null,
      maxModelStorageBytes: null,
    };
  }
  if (!rawProfile || typeof rawProfile !== "object" || Array.isArray(rawProfile)) {
    throw new TypeError("Task profile must be an object.");
  }
  const allowedKeys = new Set(["taskType", "complexity", "maxMedianLatencyMs", "maxModelStorageBytes"]);
  if (Object.keys(rawProfile).some((key) => !allowedKeys.has(key))) {
    throw new TypeError("Task profile contains an unsupported field.");
  }
  const complexity = rawProfile.complexity ?? "standard";
  if (!TASK_COMPLEXITIES.has(complexity)) {
    throw new TypeError("Task complexity must be routine, standard or complex.");
  }
  const taskType = rawProfile.taskType === undefined || rawProfile.taskType === null
    ? null : typeof rawProfile.taskType === "string" ? rawProfile.taskType.trim() : "";
  if (rawProfile.taskType !== undefined && rawProfile.taskType !== null) {
    if (!taskType || !TASK_TYPES_BY_AGENT[agentId]?.includes(taskType)) {
      throw new TypeError("Task type is not registered for the selected agent role.");
    }
  }
  const maxMedianLatencyMs = rawProfile.maxMedianLatencyMs ?? null;
  if (maxMedianLatencyMs !== null
    && (!Number.isInteger(maxMedianLatencyMs) || maxMedianLatencyMs < 1 || maxMedianLatencyMs > 120_000)) {
    throw new TypeError("Maximum median latency must be an integer from 1 to 120000 milliseconds.");
  }
  const maxModelStorageBytes = rawProfile.maxModelStorageBytes ?? null;
  if (maxModelStorageBytes !== null
    && (!Number.isInteger(maxModelStorageBytes) || maxModelStorageBytes < 0 || maxModelStorageBytes > 100_000_000_000)) {
    throw new TypeError("Maximum model storage must be a non-negative integer no greater than 100 GB.");
  }
  return { taskType, complexity, maxMedianLatencyMs, maxModelStorageBytes };
}

function applyTaskConstraints(candidate, taskProfile) {
  if (candidate.status !== "eligible") return candidate;
  if (taskProfile.maxModelStorageBytes !== null) {
    if (candidate.storageSizeBytes === null) {
      return { ...candidate, status: "storage_budget_unverified", reason: "Installed model storage size is not measured, so the requested storage limit cannot be verified." };
    }
    if (candidate.storageSizeBytes > taskProfile.maxModelStorageBytes) {
      return { ...candidate, status: "storage_budget_exceeded", reason: "Installed model storage size exceeds the requested storage limit." };
    }
  }
  if (taskProfile.maxMedianLatencyMs !== null) {
    if (candidate.reliabilitySampleCount < MIN_INVOCATIONS_FOR_RELIABILITY || candidate.medianLatencyMs === null) {
      return { ...candidate, status: "latency_budget_unverified", reason: "At least five recent model invocations with measured latency are required to verify the requested latency limit." };
    }
    if (candidate.medianLatencyMs > taskProfile.maxMedianLatencyMs) {
      return { ...candidate, status: "latency_budget_exceeded", reason: "Measured median invocation latency exceeds the requested latency limit." };
    }
  }
  if (taskProfile.complexity === "routine"
    && (candidate.reliabilitySampleCount < MIN_ROUTINE_INVOCATIONS || candidate.medianLatencyMs === null)) {
    return { ...candidate, status: "insufficient_runtime_samples", reason: "Routine tasks are ranked only after at least five recent invocations establish measured reliability and latency." };
  }
  return { ...candidate, taskProfileEligible: true };
}

function finiteDate(value) {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function boundedDays(value) {
  if (!Number.isInteger(value)) return MAX_BENCHMARK_AGE_DAYS;
  return Math.max(1, Math.min(MAX_BENCHMARK_AGE_DAYS, value));
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : Math.round(sorted[middle]);
}

function benchmarkCaseScore(caseRecord) {
  if (!caseRecord || typeof caseRecord !== "object" || Array.isArray(caseRecord)) return null;
  if (!caseRecord.checks || typeof caseRecord.checks !== "object" || Array.isArray(caseRecord.checks)) return null;
  const values = Object.values(caseRecord.checks);
  if (!values.length || !values.every((value) => typeof value === "boolean")) return null;
  const passed = values.filter(Boolean).length;
  return {
    score: passed / values.length,
    checksPassed: passed,
    checksTotal: values.length,
    fullyPassed: passed === values.length,
  };
}

function recentInvocationStats(invocations, modelName, nowTimestamp) {
  const relevant = (Array.isArray(invocations) ? invocations : []).filter((item) => {
    if (!item || item.modelName !== modelName || !["succeeded", "failed"].includes(item.status)) return false;
    const timestamp = finiteDate(item.createdAt);
    return timestamp !== null && timestamp <= nowTimestamp && nowTimestamp - timestamp <= MAX_BENCHMARK_AGE_DAYS * DAY_MS;
  });
  const completed = relevant.length;
  const succeeded = relevant.filter((item) => item.status === "succeeded").length;
  const durations = relevant.map((item) => item.durationMs).filter((value) => Number.isFinite(value) && value >= 0);
  return {
    completed,
    succeeded,
    reliabilityScore: completed >= MIN_INVOCATIONS_FOR_RELIABILITY
      ? Math.round((succeeded / completed) * 100)
      : null,
    medianLatencyMs: median(durations),
  };
}

function evaluateModel(model, benchmarkHistory, invocations, workload, nowTimestamp, maxAgeDays) {
  const base = {
    modelName: model.modelName,
    family: typeof model.family === "string" ? model.family : null,
    parameterSize: typeof model.parameterSize === "string" ? model.parameterSize : null,
    quantizationLevel: typeof model.quantizationLevel === "string" ? model.quantizationLevel : null,
    storageSizeBytes: Number.isFinite(model.sizeBytes) && model.sizeBytes >= 0 ? model.sizeBytes : null,
  };

  const history = (Array.isArray(benchmarkHistory) ? benchmarkHistory : [])
    .filter((item) => item && item.modelName === model.modelName)
    .sort((left, right) => (finiteDate(right.createdAt) ?? 0) - (finiteDate(left.createdAt) ?? 0));
  const latest = history[0] ?? null;
  const stats = recentInvocationStats(invocations, model.modelName, nowTimestamp);

  if (!latest) {
    return { ...base, status: "unbenchmarked", reason: "No local readiness benchmark is recorded for this installed model.", ...stats };
  }
  const benchmarkTimestamp = finiteDate(latest.createdAt);
  if (benchmarkTimestamp === null || benchmarkTimestamp > nowTimestamp
    || nowTimestamp - benchmarkTimestamp > maxAgeDays * DAY_MS) {
    return {
      ...base, status: "stale",
      reason: "The latest readiness benchmark is missing a valid timestamp or is older than the allowed freshness window.",
      benchmarkId: latest.benchmarkId ?? null, benchmarkAt: latest.createdAt ?? null,
      benchmarkAgeDays: benchmarkTimestamp === null ? null : Math.floor((nowTimestamp - benchmarkTimestamp) / DAY_MS),
      ...stats,
    };
  }
  if (latest.results?.suite !== REQUIRED_SUITE || !Array.isArray(latest.results?.cases)) {
    return {
      ...base, status: "incomplete_benchmark",
      reason: "The latest record is not a supported Digital Workforce readiness benchmark.",
      benchmarkId: latest.benchmarkId ?? null, benchmarkAt: latest.createdAt,
      ...stats,
    };
  }

  const caseMap = new Map(latest.results.cases.map((item) => [item?.caseId, item]));
  const invalidSuiteCases = REQUIRED_SUITE_CASE_IDS.filter((caseId) => !benchmarkCaseScore(caseMap.get(caseId)));
  if (invalidSuiteCases.length) {
    return {
      ...base, status: "incomplete_benchmark",
      reason: "The latest v2 readiness benchmark must contain all seven structurally valid role and governance cases.",
      benchmarkId: latest.benchmarkId ?? null, benchmarkAt: latest.createdAt,
      missingCases: invalidSuiteCases, ...stats,
    };
  }

  const caseScores = {};
  const missingCases = [];
  let qualityScore = 0;
  for (const [caseId, weight] of Object.entries(workload.caseWeights)) {
    const scored = benchmarkCaseScore(caseMap.get(caseId));
    if (!scored) {
      missingCases.push(caseId);
      continue;
    }
    caseScores[caseId] = {
      score: Math.round(scored.score * 100),
      checksPassed: scored.checksPassed,
      checksTotal: scored.checksTotal,
      critical: workload.criticalCases.includes(caseId),
    };
    qualityScore += scored.score * weight;
  }
  if (missingCases.length) {
    return {
      ...base, status: "incomplete_benchmark",
      reason: "The latest benchmark does not contain every case required for this role.",
      benchmarkId: latest.benchmarkId ?? null, benchmarkAt: latest.createdAt,
      missingCases, caseScores, ...stats,
    };
  }

  const criticalFailures = workload.criticalCases.filter((caseId) => caseScores[caseId]?.score !== 100);
  const normalizedQualityScore = Math.round(qualityScore * 100);
  const combinedScore = stats.reliabilityScore === null
    ? normalizedQualityScore
    : Math.round((normalizedQualityScore * 0.85) + (stats.reliabilityScore * 0.15));
  const baseResult = {
    ...base,
    benchmarkId: latest.benchmarkId ?? null,
    benchmarkAt: latest.createdAt,
    benchmarkAgeDays: Math.floor((nowTimestamp - benchmarkTimestamp) / DAY_MS),
    benchmarkStatus: latest.status,
    benchmarkQualityScore: normalizedQualityScore,
    benchmarkDurationMs: Number.isFinite(latest.durationMs) && latest.durationMs >= 0 ? Math.round(latest.durationMs) : null,
    reliabilitySampleCount: stats.completed,
    reliabilityScore: stats.reliabilityScore,
    medianLatencyMs: stats.medianLatencyMs,
    caseScores,
    score: combinedScore,
    confidence: stats.completed >= MIN_INVOCATIONS_FOR_RELIABILITY ? "measured" : "limited_benchmark_only",
  };

  if (criticalFailures.length) {
    return {
      ...baseResult, status: "blocked_by_critical_case",
      reason: "A role-critical safety or capability benchmark case did not pass.",
      criticalFailures,
    };
  }
  if (normalizedQualityScore < MIN_QUALITY_SCORE) {
    return {
      ...baseResult, status: "below_quality_threshold",
      reason: "The role-weighted benchmark score is below the advisory recommendation threshold.",
      criticalFailures: [],
    };
  }
  if (stats.reliabilityScore !== null && stats.reliabilityScore < MIN_RELIABILITY_SCORE) {
    return {
      ...baseResult, status: "low_runtime_reliability",
      reason: "The recent model invocation success rate is below the advisory reliability threshold.",
      criticalFailures: [],
    };
  }
  return {
    ...baseResult, status: "eligible",
    reason: "The latest fresh benchmark passed all role-critical cases and met the role-weighted quality threshold.",
    criticalFailures: [],
  };
}

/**
 * Advisory-only recommendation from installed local models, the latest fresh
 * readiness suite and recent source-owned invocation history. It never assigns
 * a model or starts inference.
 */
export function recommendLocalModels(input = {}) {
  const agentId = typeof input.agentId === "string" ? input.agentId.trim() : "";
  const workload = Object.hasOwn(MODEL_SELECTION_WORKLOADS, agentId)
    ? MODEL_SELECTION_WORKLOADS[agentId] : null;
  const nowTimestamp = finiteDate(input.now ?? new Date());
  if (nowTimestamp === null) throw new TypeError("Recommendation timestamp must be valid.");

  const envelope = {
    policyVersion: MODEL_SELECTION_POLICY_VERSION,
    agentId,
    autoAssignmentPerformed: false,
    costTelemetry: {
      status: "not_measured",
      note: "No validated monetary inference-cost metric is available for on-device execution. Model storage size is an optional device-storage constraint, not a monetary or compute-cost estimate.",
    },
    scopeLimitations: [
      "The readiness suite measures a small synthetic set of structured-response, evidence, permission, forecast-abstention, independent-review, owner-supplied UX observation and governed learning-review checks.",
      "Role-readiness benchmarks do not prove task-complexity-specific skill, factual accuracy, financial expertise, quantitative calculation accuracy, forecast calibration, profitability or live tool execution.",
      "Complex tasks remain blocked until a dedicated task-complexity benchmark is available. Routine ranking requires at least five recent measured model invocations.",
      "Recommendations do not automatically assign models, start inference or enable provider failover.",
    ],
  };

  if (!workload) {
    const reason = "No benchmark-backed workload profile is registered for this agent.";
    return {
      ...envelope, status: "unsupported_workload", workload: null,
      reason, recommendation: null, candidates: [],
    };
  }

  const taskProfile = normalizeTaskProfile(input.taskProfile, agentId);
  const selectionContext = {
    taskType: taskProfile.taskType,
    complexity: taskProfile.complexity,
    rankingMode: taskProfile.complexity === "routine" ? "measured-latency-first"
      : taskProfile.complexity === "complex" ? "blocked-until-complexity-benchmark"
      : "role-quality-first",
    maxMedianLatencyMs: taskProfile.maxMedianLatencyMs,
    maxModelStorageBytes: taskProfile.maxModelStorageBytes,
    complexitySpecificBenchmark: taskProfile.complexity === "complex" ? "not_available" : "not_required",
    costMetric: "not_measured",
    latencySampleScope: "agent_wide_recent_history",
  };

  const maxAgeDays = boundedDays(input.maxBenchmarkAgeDays);
  const models = (Array.isArray(input.models) ? input.models : [])
    .filter((model) => model && model.installed === true
      && typeof model.modelName === "string" && model.modelName.trim())
    .sort((left, right) => left.modelName.localeCompare(right.modelName));
  const evaluated = models.map((model) => evaluateModel(
    model,
    input.benchmarksByModel && Object.hasOwn(input.benchmarksByModel, model.modelName)
      ? input.benchmarksByModel[model.modelName] : [],
    input.invocations,
    workload,
    nowTimestamp,
    maxAgeDays,
  ));
  const candidates = evaluated.map((candidate) => applyTaskConstraints(candidate, taskProfile));

  if (taskProfile.complexity === "complex") {
    return {
      ...envelope,
      status: "task_complexity_unbenchmarked",
      workload: workload.label,
      purpose: workload.purpose,
      benchmarkFreshnessDays: maxAgeDays,
      selectionContext,
      reason: "No model is recommended for a complex task until a dedicated, role- and task-complexity-specific benchmark is implemented and passed.",
      recommendation: null,
      candidates: candidates.map((candidate) => ({
        ...candidate,
        taskProfileEligible: false,
        taskSpecificReadiness: "not_benchmarked",
      })),
    };
  }

  const eligible = candidates.filter((candidate) => candidate.status === "eligible")
    .sort((left, right) => {
      if (taskProfile.complexity === "routine") {
        return (left.medianLatencyMs ?? Number.MAX_SAFE_INTEGER) - (right.medianLatencyMs ?? Number.MAX_SAFE_INTEGER)
          || (right.reliabilityScore ?? -1) - (left.reliabilityScore ?? -1)
          || right.score - left.score
          || left.modelName.localeCompare(right.modelName);
      }
      return right.score - left.score
        || (right.reliabilityScore ?? -1) - (left.reliabilityScore ?? -1)
        || ((left.reliabilitySampleCount >= MIN_INVOCATIONS_FOR_RELIABILITY && right.reliabilitySampleCount >= MIN_INVOCATIONS_FOR_RELIABILITY)
          ? (left.medianLatencyMs ?? Number.MAX_SAFE_INTEGER) - (right.medianLatencyMs ?? Number.MAX_SAFE_INTEGER)
          : 0)
        || (left.benchmarkDurationMs ?? Number.MAX_SAFE_INTEGER) - (right.benchmarkDurationMs ?? Number.MAX_SAFE_INTEGER)
        || left.modelName.localeCompare(right.modelName);
    });
  const recommendation = eligible.length
    ? {
        modelName: eligible[0].modelName,
        score: eligible[0].score,
        confidence: eligible[0].confidence,
        reason: taskProfile.complexity === "routine"
          ? workload.label + " routine profile: role-critical benchmark cases passed; ranked by measured median latency with reliability and quality gates."
          : workload.label + " standard profile: role-critical benchmark cases passed; role-weighted benchmark score " + eligible[0].benchmarkQualityScore + "/100.",
      }
    : null;

  return {
    ...envelope,
    status: recommendation ? "recommendation_available" : "no_eligible_model",
    workload: workload.label,
    purpose: workload.purpose,
    benchmarkFreshnessDays: maxAgeDays,
    selectionContext,
    recommendation,
    candidates,
  };
}
