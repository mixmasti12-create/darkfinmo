import { groupModelEvidenceByCohort } from "./model-evidence-contract.mjs";
import { recommendLocalModels } from "./model-selection-policy.mjs";

export const MODEL_SELECTION_POLICY_V4_VERSION = "task-evidence-model-selection-v4";
export const MIN_ROUTINE_DISTINCT_TASKS = 5;
export const MAX_TASK_EVIDENCE_AGE_DAYS = 30;

const NODE_TASK_TYPES = Object.freeze({
  commander: ["mission_planning"],
  "data-scout": ["finance_research", "news_research", "company_research"],
  "quant-strategist": ["finance_calculation", "scenario_analysis"],
  "risk-auditor": ["risk_review"],
  "ux-intelligence": ["news_research", "news_source_triage", "ux_audit"],
});
const BROWSER_TASK_TYPES = Object.freeze({
  "evolution-agent": ["learning_review"],
  "data-scout": ["finance_research"],
  "quant-strategist": ["finance_calculation"],
  "risk-auditor": ["risk_review"],
  "ux-intelligence": ["news_research", "ux_audit"],
});
const COMPLEXITIES = new Set(["routine", "standard", "complex", "unclassified"]);
const RUNTIMES = new Set(["node-agent-os", "browser-agent-os", "entity-core"]);
const TERMINAL_TASK_STATUSES = new Set(["completed", "failed", "cancelled", "expired"]);
const PROVIDER_KINDS = Object.freeze({
  "node-agent-os": new Set(["local_ollama", "local_llama_cpp"]),
  "browser-agent-os": new Set(["browser_webllm"]),
  "entity-core": new Set(["browser_webllm", "local_agent_os"]),
});
const MIN_TASK_RELIABILITY_SCORE = 80;

function safeText(value, field, max = 180) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > max || /[\u0000-\u001f\u007f]/.test(cleaned)) {
    throw new TypeError(field + " is empty or invalid.");
  }
  return cleaned;
}

function finiteDate(value, field = "timestamp") {
  if (typeof value !== "string" && !(value instanceof Date)) throw new TypeError(field + " must be a valid timestamp.");
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) throw new TypeError(field + " must be a valid timestamp.");
  return timestamp;
}

function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : Math.round(sorted[middle]);
}

function normalizeProfile(input) {
  const profile = input.taskProfile;
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    throw new TypeError("A complete task profile is required for Model Selection v4.");
  }
  const allowedKeys = new Set(["sourceRuntime", "taskType", "capabilityId", "complexity", "providerId", "providerKind", "maxMedianLatencyMs"]);
  if (Object.keys(profile).some((key) => !allowedKeys.has(key))) throw new TypeError("Task profile contains an unsupported field.");
  const sourceRuntime = safeText(profile.sourceRuntime, "sourceRuntime", 40);
  if (!RUNTIMES.has(sourceRuntime)) throw new TypeError("Task source runtime is not registered.");
  const agentId = safeText(input.agentId, "agentId", 80);
  const complexity = profile.complexity ?? "unclassified";
  if (typeof complexity !== "string" || !COMPLEXITIES.has(complexity)) {
    throw new TypeError("Task complexity is not registered.");
  }
  const providerId = safeText(profile.providerId, "providerId", 100);
  const providerKind = safeText(profile.providerKind, "providerKind", 40);
  if (!/^[a-z][a-z0-9.-]*[a-z0-9]$/i.test(providerId)) throw new TypeError("Provider ID contains unsupported characters.");
  if (!PROVIDER_KINDS[sourceRuntime].has(providerKind)) {
    throw new TypeError("Provider kind is not supported by the selected source runtime.");
  }
  if (sourceRuntime === "node-agent-os" && !providerId.startsWith("node-agent-os.")) {
    throw new TypeError("Node Agent OS task evidence must use a Node-owned local provider ID.");
  }
  if ((sourceRuntime === "browser-agent-os" || sourceRuntime === "entity-core")
    && providerKind === "browser_webllm" && providerId !== "browser-webgpu") {
    throw new TypeError("Browser WebLLM evidence must use the browser-webgpu provider ID.");
  }
  if (sourceRuntime === "entity-core" && providerKind === "local_agent_os"
    && providerId !== "local-agent-os-companion") {
    throw new TypeError("Paired Entity Core evidence must use the registered local companion provider ID.");
  }
  const maxMedianLatencyMs = profile.maxMedianLatencyMs ?? null;
  if (maxMedianLatencyMs !== null
    && (!Number.isInteger(maxMedianLatencyMs) || maxMedianLatencyMs < 1 || maxMedianLatencyMs > 120_000)) {
    throw new TypeError("Maximum median latency must be an integer from 1 to 120000 milliseconds.");
  }
  if (sourceRuntime === "entity-core") {
    if (profile.taskType !== undefined && profile.taskType !== null) {
      throw new TypeError("Entity Core task profiles must use capabilityId, not an Agent OS task type.");
    }
    const capabilityId = safeText(profile.capabilityId, "capabilityId", 120);
    if (!/^[a-z0-9][a-z0-9._:-]*$/i.test(capabilityId)) {
      throw new TypeError("Entity Core capabilityId is invalid.");
    }
    if (!["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(agentId)) {
      throw new TypeError("Agent role is not executable for Entity Core task evidence.");
    }
    return {
      sourceRuntime,
      agentId,
      taskProfileId: "entity-core-capability:" + capabilityId,
      taskType: null,
      capabilityId,
      complexity,
      providerId,
      providerKind,
      maxMedianLatencyMs,
    };
  }

  if (profile.capabilityId !== undefined && profile.capabilityId !== null) {
    throw new TypeError("Agent OS task profiles must use taskType, not an Entity Core capabilityId.");
  }
  const taskType = safeText(profile.taskType, "taskType", 80);
  const allowedTypes = sourceRuntime === "browser-agent-os" ? BROWSER_TASK_TYPES : NODE_TASK_TYPES;
  if (!allowedTypes[agentId]?.includes(taskType)) {
    throw new TypeError("Task type is not registered for this role and runtime.");
  }
  return {
    sourceRuntime,
    agentId,
    taskProfileId: "agent-task:" + taskType,
    taskType,
    capabilityId: null,
    complexity,
    providerId,
    providerKind,
    maxMedianLatencyMs,
  };
}

function buildTaskMetrics(records) {
  const byTask = new Map();
  for (const record of records) {
    let task = byTask.get(record.sourceTaskId);
    if (!task) {
      task = { statuses: [], durations: [], taskStatuses: new Set() };
      byTask.set(record.sourceTaskId, task);
    }
    task.statuses.push(record.status);
    task.durations.push(record.durationMs);
    task.taskStatuses.add(record.taskStatus);
  }
  const taskRates = [];
  const taskLatencies = [];
  const outcomeCounts = { completed: 0, failed: 0, cancelled: 0, expired: 0 };
  for (const task of byTask.values()) {
    const succeeded = task.statuses.filter((status) => status === "succeeded").length;
    taskRates.push(succeeded / task.statuses.length);
    const taskLatency = median(task.durations);
    if (taskLatency !== null) taskLatencies.push(taskLatency);
    for (const status of task.taskStatuses) {
      if (Object.hasOwn(outcomeCounts, status)) outcomeCounts[status] += 1;
    }
  }
  return {
    distinctTaskCount: byTask.size,
    invocationCount: records.length,
    reliabilityScore: taskRates.length
      ? Math.round((taskRates.reduce((sum, value) => sum + value, 0) / taskRates.length) * 100)
      : null,
    medianLatencyMs: median(taskLatencies),
    taskOutcomeCounts: outcomeCounts,
  };
}

function resultEnvelope(agentId, taskProfile, nowIso) {
  return {
    policyVersion: MODEL_SELECTION_POLICY_V4_VERSION,
    agentId,
    sourceRuntime: taskProfile.sourceRuntime,
    taskProfileId: taskProfile.taskProfileId,
    complexity: taskProfile.complexity,
    providerId: taskProfile.providerId,
    providerKind: taskProfile.providerKind,
    evaluatedAt: nowIso,
    autoAssignmentPerformed: false,
    inferenceStarted: false,
    cloudFallbackEnabled: false,
    costTelemetry: {
      status: "not_measured",
      note: "No validated monetary inference-cost metric is available for on-device execution.",
    },
    scopeLimitations: [
      "Task evidence is observational and does not establish that a model caused a task outcome.",
      "Latency and invocation reliability are aggregated with one equal-weight sample per distinct task; repeated calls within a task do not increase the task sample count.",
      "Role-readiness benchmark receipts must be owned by the same source runtime and agent; unscoped or foreign-runtime history is not reused.",
      "The role-level readiness suite is only a safety and structured-response precondition, not proof of task-specific factual accuracy or financial skill.",
      "Standard and complex profiles remain blocked until a matching versioned task benchmark and review receipt are commissioned.",
      "Recommendations do not assign models, load or download models, start inference, or enable provider failover.",
    ],
  };
}

/**
 * Advisory v4 policy. It requires exact runtime/role/profile/complexity/provider
 * evidence. V3 is reused only for the existing role-readiness precondition;
 * agent-wide invocation history is deliberately not passed into that policy.
 */
export function recommendTaskModelsV4(input = {}) {
  const profile = normalizeProfile(input);
  const nowTimestamp = finiteDate(input.now ?? new Date(), "recommendation timestamp");
  const nowIso = new Date(nowTimestamp).toISOString();
  const envelope = resultEnvelope(profile.agentId, profile, nowIso);

  if (profile.complexity === "unclassified") {
    return {
      ...envelope,
      status: "unclassified_complexity",
      reason: "Workload-specific recommendation is unavailable until complexity is explicitly classified.",
      recommendation: null,
      candidates: [],
      sampleRequirement: { minimumDistinctTasks: MIN_ROUTINE_DISTINCT_TASKS, scope: "exact_task_cohort" },
    };
  }
  if (profile.complexity !== "routine") {
    return {
      ...envelope,
      status: "task_benchmark_required",
      reason: "Standard and complex workloads require a versioned task-specific benchmark suite and Risk Auditor-reviewed receipt. Role-wide readiness cannot substitute for it.",
      recommendation: null,
      candidates: [],
      benchmarkRequirement: {
        exactRuntime: profile.sourceRuntime,
        exactAgentId: profile.agentId,
        exactTaskProfileId: profile.taskProfileId,
        exactComplexity: profile.complexity,
        reviewRequired: "risk-auditor",
      },
    };
  }

  const maxAgeDays = input.maxEvidenceAgeDays ?? MAX_TASK_EVIDENCE_AGE_DAYS;
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > MAX_TASK_EVIDENCE_AGE_DAYS) {
    throw new TypeError("Task evidence freshness must be an integer from 1 to 30 days.");
  }
  if (!Array.isArray(input.models)) throw new TypeError("Installed local model inventory is required.");
  if (input.models.length > 50) throw new TypeError("Installed local model inventory must contain no more than 50 models.");
  const models = input.models
    .filter((item) => item && item.installed === true && typeof item.modelName === "string" && item.modelName.trim())
    .sort((left, right) => left.modelName.localeCompare(right.modelName));
  // Readiness receipts are runtime-private too. Do not let a benchmark
  // retrieved for one runtime or role unlock another runtime's task cohort.
  const scopedBenchmarksByModel = Object.fromEntries(models.map((model) => {
    const history = Array.isArray(input.benchmarksByModel?.[model.modelName])
      ? input.benchmarksByModel[model.modelName] : [];
    return [model.modelName, history.filter((benchmark) =>
      benchmark && benchmark.sourceRuntime === profile.sourceRuntime
      && benchmark.agentId === profile.agentId
    )];
  }));
  const roleReadiness = recommendLocalModels({
    agentId: profile.agentId,
    models,
    benchmarksByModel: scopedBenchmarksByModel,
    invocations: [],
    taskProfile: {
      ...(profile.taskType ? { taskType: profile.taskType } : {}),
      complexity: "standard",
    },
    now: new Date(nowTimestamp),
    maxBenchmarkAgeDays: maxAgeDays,
  });
  const readinessByModel = new Map((roleReadiness.candidates ?? []).map((candidate) => [candidate.modelName, candidate]));
  if (input.taskEvidenceRecords !== undefined && !Array.isArray(input.taskEvidenceRecords)) {
    throw new TypeError("Task evidence records must be an array.");
  }
  const taskEvidenceRecords = input.taskEvidenceRecords ?? [];
  if (taskEvidenceRecords.length > 500) {
    throw new TypeError("Task evidence is limited to 500 invocation records per recommendation.");
  }
  const grouped = groupModelEvidenceByCohort(
    taskEvidenceRecords,
    { now: new Date(nowTimestamp), maxAgeDays },
  );

  const candidates = [];
  for (const model of models) {
    const roleCandidate = readinessByModel.get(model.modelName);
    if (!roleCandidate || roleCandidate.status !== "eligible") {
      candidates.push({
        modelName: model.modelName,
        status: "role_readiness_blocked",
        roleReadinessStatus: roleCandidate?.status ?? "unbenchmarked",
        reason: roleCandidate?.reason ?? "No fresh, complete role-level readiness benchmark is available.",
        distinctTaskCount: 0,
        invocationCount: 0,
        reliabilityScore: null,
        medianLatencyMs: null,
        taskOutcomeCounts: { completed: 0, failed: 0, cancelled: 0, expired: 0 },
      });
      continue;
    }

    const cohort = grouped.find((item) => item.records.some((record) =>
      record.sourceRuntime === profile.sourceRuntime
      && record.agentId === profile.agentId
      && record.taskProfileId === profile.taskProfileId
      && record.complexity === "routine"
      && record.providerId === profile.providerId
      && record.providerKind === profile.providerKind
      && record.modelId === model.modelName
    ));
    // Provider kind is not part of the shared cohort-key serialization, so
    // enforce it (and every other dimension) again on the selected records.
    const records = (cohort?.records ?? []).filter((record) =>
      record.sourceRuntime === profile.sourceRuntime
      && record.agentId === profile.agentId
      && record.taskProfileId === profile.taskProfileId
      && record.complexity === "routine"
      && record.providerId === profile.providerId
      && record.providerKind === profile.providerKind
      && record.modelId === model.modelName
    );
    const metrics = buildTaskMetrics(records);
    if (metrics.distinctTaskCount < MIN_ROUTINE_DISTINCT_TASKS) {
      candidates.push({
        modelName: model.modelName,
        status: "insufficient_task_samples",
        reason: "At least five recent settled tasks in the exact runtime, role, task profile, complexity, provider and model cohort are required.",
        ...metrics,
        requiredDistinctTaskCount: MIN_ROUTINE_DISTINCT_TASKS,
        roleBenchmarkQualityScore: roleCandidate.benchmarkQualityScore,
      });
      continue;
    }
    if (metrics.reliabilityScore === null || metrics.reliabilityScore < MIN_TASK_RELIABILITY_SCORE) {
      candidates.push({
        modelName: model.modelName,
        status: "low_task_reliability",
        reason: "Equal-weight per-task invocation reliability is below the existing 80% advisory threshold.",
        ...metrics,
        requiredReliabilityScore: MIN_TASK_RELIABILITY_SCORE,
        roleBenchmarkQualityScore: roleCandidate.benchmarkQualityScore,
      });
      continue;
    }
    if (metrics.medianLatencyMs === null) {
      candidates.push({
        modelName: model.modelName,
        status: "task_latency_unmeasured",
        reason: "No finite measured latency is available for the exact task cohort.",
        ...metrics,
        roleBenchmarkQualityScore: roleCandidate.benchmarkQualityScore,
      });
      continue;
    }
    if (profile.maxMedianLatencyMs !== null && metrics.medianLatencyMs > profile.maxMedianLatencyMs) {
      candidates.push({
        modelName: model.modelName,
        status: "latency_budget_exceeded",
        reason: "Measured task-level median latency exceeds the requested budget.",
        ...metrics,
        maxMedianLatencyMs: profile.maxMedianLatencyMs,
        roleBenchmarkQualityScore: roleCandidate.benchmarkQualityScore,
      });
      continue;
    }

    const roleQuality = Number(roleCandidate.benchmarkQualityScore);
    const score = Number.isFinite(roleQuality)
      ? Math.round((roleQuality * 0.85) + (metrics.reliabilityScore * 0.15))
      : metrics.reliabilityScore;
    candidates.push({
      modelName: model.modelName,
      status: "eligible",
      reason: "Role readiness passed and at least five exact-cohort task samples establish measured routine reliability and latency.",
      ...metrics,
      score,
      roleBenchmarkQualityScore: roleQuality,
      confidence: "task_evidence_measured",
      taskProfileEligible: true,
    });
  }

  const eligible = candidates.filter((candidate) => candidate.status === "eligible")
    .sort((left, right) =>
      (left.medianLatencyMs ?? Number.MAX_SAFE_INTEGER) - (right.medianLatencyMs ?? Number.MAX_SAFE_INTEGER)
      || (right.reliabilityScore ?? -1) - (left.reliabilityScore ?? -1)
      || right.score - left.score
      || left.modelName.localeCompare(right.modelName));
  const recommendation = eligible.length ? {
    modelName: eligible[0].modelName,
    score: eligible[0].score,
    confidence: eligible[0].confidence,
    reliabilityScore: eligible[0].reliabilityScore,
    medianLatencyMs: eligible[0].medianLatencyMs,
    distinctTaskCount: eligible[0].distinctTaskCount,
    reason: "Routine task profile ranked by exact-cohort task-level latency after role-readiness and reliability gates.",
  } : null;

  return {
    ...envelope,
    status: recommendation ? "recommendation_available"
      : candidates.some((candidate) => candidate.status === "role_readiness_blocked") ? "role_readiness_blocked"
      : candidates.some((candidate) => candidate.status === "insufficient_task_samples") ? "insufficient_task_samples"
      : candidates.some((candidate) => candidate.status === "low_task_reliability") ? "low_task_reliability"
      : "no_eligible_model",
    taskProfile: {
      sourceRuntime: profile.sourceRuntime,
      agentId: profile.agentId,
      taskType: profile.taskType,
      capabilityId: profile.capabilityId,
      complexity: profile.complexity,
      providerId: profile.providerId,
      providerKind: profile.providerKind,
    },
    sampleRequirement: {
      minimumDistinctTasks: MIN_ROUTINE_DISTINCT_TASKS,
      exactCohortRequired: true,
      recencyDays: maxAgeDays,
    },
    recommendation,
    candidates,
  };
}
