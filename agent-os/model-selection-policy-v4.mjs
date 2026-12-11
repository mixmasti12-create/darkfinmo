import { groupModelEvidenceByCohort, isModelEvidenceTaskAssignment } from "./model-evidence-contract.mjs";
import { recommendLocalModels } from "./model-selection-policy.mjs";
import { TASK_BENCHMARK_SUITE_PROFILES } from "./task-benchmark-receipt-contract.mjs";

export const MODEL_SELECTION_POLICY_V4_VERSION = "task-evidence-model-selection-v4";
export const MIN_ROUTINE_DISTINCT_TASKS = 5;
export const MAX_TASK_EVIDENCE_AGE_DAYS = 30;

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

function normalizedModelDigest(value) {
  if (typeof value !== "string") return null;
  const digest = value.trim().toLowerCase();
  if (/^[a-f0-9]{64}$/.test(digest)) return "sha256:" + digest;
  return /^sha256:[a-f0-9]{64}$/.test(digest) ? digest : null;
}

function standardSuiteForProfile(profile) {
  return TASK_BENCHMARK_SUITE_PROFILES.find(item =>
    item.sourceRuntime === profile.sourceRuntime
    && item.agentId === profile.agentId
    && item.taskProfileId === profile.taskProfileId
    && (item.taskType ?? null) === (profile.taskType ?? null)
    && (item.capabilityId ?? null) === (profile.capabilityId ?? null)
    && item.complexity === "standard"
  ) ?? null;
}

function complexSuiteForProfile(profile) {
  return TASK_BENCHMARK_SUITE_PROFILES.find(item =>
    item.sourceRuntime === profile.sourceRuntime
    && item.agentId === profile.agentId
    && item.taskProfileId === profile.taskProfileId
    && (item.taskType ?? null) === (profile.taskType ?? null)
    && (item.capabilityId ?? null) === (profile.capabilityId ?? null)
    && item.complexity === "complex"
  ) ?? null;
}

function receiptIsFresh(receipt, nowTimestamp, maxAgeDays) {
  const recordedAt = Date.parse(receipt?.recordedAt ?? "");
  const reviewedAt = Date.parse(receipt?.reviewedAt ?? "");
  const cutoff = nowTimestamp - maxAgeDays * 24 * 60 * 60 * 1000;
  return Number.isFinite(recordedAt) && Number.isFinite(reviewedAt)
    && recordedAt >= cutoff && reviewedAt >= cutoff
    && recordedAt <= nowTimestamp && reviewedAt <= nowTimestamp
    && reviewedAt >= recordedAt;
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
  if (!isModelEvidenceTaskAssignment(sourceRuntime, agentId, taskType)) {
    throw new TypeError("Task type is not registered for this role and runtime; it is not registered as an accountable task-model-evidence work unit.");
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
      "Standard profiles require a fresh exact-profile synthetic task benchmark and invocation-bound Risk Auditor receipt; complex profiles additionally require a fresh exact-profile complex receipt and five settled complex tasks with measured reliability and latency.",
      "Recommendations remain blocked until all exact-profile evidence gates pass.",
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
  const maxAgeDays = input.maxEvidenceAgeDays ?? MAX_TASK_EVIDENCE_AGE_DAYS;
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > MAX_TASK_EVIDENCE_AGE_DAYS) {
    throw new TypeError("Task evidence freshness must be an integer from 1 to 30 days.");
  }
  const requiredComplexSuite = profile.complexity === "complex"
    ? complexSuiteForProfile(profile)
    : null;
  if (profile.complexity === "complex" && !requiredComplexSuite) {
    return {
      ...envelope,
      status: "task_benchmark_required",
      reason: "Complex workloads remain blocked because no exact runtime, role and task-profile benchmark suite is registered.",
      recommendation: null,
      candidates: [],
      benchmarkRequirement: {
        exactRuntime: profile.sourceRuntime,
        exactAgentId: profile.agentId,
        exactTaskProfileId: profile.taskProfileId,
        exactComplexity: "complex",
        reviewRequired: "risk-auditor",
        suiteRegistered: false,
        suiteId: null,
        suiteVersion: null,
        runtimeExecutionCommissioned: false,
        sameRuntimeRiskReceiptRequired: true,
        recommendationAllowed: false,
      },
    };
  }
  const requiredStandardSuite = profile.complexity === "standard"
    ? standardSuiteForProfile(profile)
    : null;
  if (profile.complexity === "standard" && !requiredStandardSuite) {
    return {
      ...envelope,
      status: "task_benchmark_required",
      reason: "No standard benchmark suite is registered for this exact runtime, role and task profile.",
      recommendation: null,
      candidates: [],
      benchmarkRequirement: {
        exactRuntime: profile.sourceRuntime,
        exactAgentId: profile.agentId,
        exactTaskProfileId: profile.taskProfileId,
        exactComplexity: "standard",
        reviewRequired: "risk-auditor",
        suiteRegistered: false,
      },
    };
  }
  if (input.taskBenchmarkReceipts !== undefined && !Array.isArray(input.taskBenchmarkReceipts)) {
    throw new TypeError("Task benchmark receipts must be an array.");
  }
  const taskBenchmarkReceipts = input.taskBenchmarkReceipts ?? [];
  if (taskBenchmarkReceipts.length > 200) {
    throw new TypeError("Task benchmark receipts are limited to 200 records per recommendation.");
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
    // V3 supplies role-level readiness only. V4 below enforces the exact
    // BCL-owned task profile and its settled task cohort independently.
    taskProfile: { complexity: "standard" },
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
      const exactComplexReceiptPresent = profile.complexity === "complex"
        && normalizedModelDigest(model.digest) !== null
        && taskBenchmarkReceipts.some(receipt =>
          receipt?.qualified === true
          && receipt?.status === "qualified"
          && receipt?.suiteId === requiredComplexSuite.suiteId
          && receipt?.suiteVersion === requiredComplexSuite.suiteVersion
          && receipt?.sourceRuntime === profile.sourceRuntime
          && receipt?.agentId === profile.agentId
          && receipt?.taskProfileId === profile.taskProfileId
          && receipt?.complexity === "complex"
          && receipt?.modelName === model.modelName
          && normalizedModelDigest(receipt?.modelDigest) === normalizedModelDigest(model.digest)
          && receipt?.providerId === profile.providerId
          && receipt?.providerKind === profile.providerKind
          && receipt?.syntheticDataOnly === true
          && receipt?.modelPassed === true
          && receiptIsFresh(receipt, nowTimestamp, maxAgeDays));
      candidates.push({
        modelName: model.modelName,
        status: profile.complexity === "complex"
          ? (exactComplexReceiptPresent ? "role_readiness_blocked" : "task_benchmark_required")
          : "role_readiness_blocked",
        roleReadinessStatus: roleCandidate?.status ?? "unbenchmarked",
        reason: exactComplexReceiptPresent
          ? (roleCandidate?.reason ?? "No fresh, complete role-level readiness benchmark is available.")
          : "No fresh, exact-model synthetic complex benchmark with a qualified invocation-bound Risk Auditor receipt is available; recommendations remain blocked.",
        ...(profile.complexity === "complex" ? {
          requiredSuiteId: requiredComplexSuite.suiteId,
          requiredSuiteVersion: requiredComplexSuite.suiteVersion,
        } : {}),
        distinctTaskCount: 0,
        invocationCount: 0,
        reliabilityScore: null,
        medianLatencyMs: null,
        taskOutcomeCounts: { completed: 0, failed: 0, cancelled: 0, expired: 0 },
      });
      continue;
    }

    let complexMatchingReceipt = null;
    if (profile.complexity === "standard" || profile.complexity === "complex") {
      const requiredSuite = profile.complexity === "standard" ? requiredStandardSuite : requiredComplexSuite;
      const modelDigest = normalizedModelDigest(model.digest);
      const matchingReceipt = modelDigest ? taskBenchmarkReceipts
        .filter(receipt =>
          receipt?.qualified === true
          && receipt?.status === "qualified"
          && receipt?.suiteId === requiredSuite.suiteId
          && receipt?.suiteVersion === requiredSuite.suiteVersion
          && receipt?.sourceRuntime === profile.sourceRuntime
          && receipt?.agentId === profile.agentId
          && receipt?.taskProfileId === profile.taskProfileId
          && (receipt?.taskType ?? null) === (profile.taskType ?? null)
          && (receipt?.capabilityId ?? null) === (profile.capabilityId ?? null)
          && receipt?.complexity === profile.complexity
          && receipt?.modelName === model.modelName
          && normalizedModelDigest(receipt?.modelDigest) === modelDigest
          && receipt?.providerId === profile.providerId
          && receipt?.providerKind === profile.providerKind
          && receipt?.syntheticDataOnly === true
          && receipt?.modelPassed === true
          && receiptIsFresh(receipt, nowTimestamp, maxAgeDays))
        .sort((left, right) => Date.parse(right.reviewedAt) - Date.parse(left.reviewedAt))[0]
        : null;
      if (!matchingReceipt) {
        candidates.push({
          modelName: model.modelName,
          status: "task_benchmark_required",
          reason: "No fresh, exact-model synthetic " + profile.complexity + " benchmark with a qualified invocation-bound Risk Auditor receipt is available.",
          distinctTaskCount: 0,
          invocationCount: 0,
          reliabilityScore: null,
          medianLatencyMs: null,
          taskOutcomeCounts: { completed: 0, failed: 0, cancelled: 0, expired: 0 },
          requiredSuiteId: requiredSuite.suiteId,
          requiredSuiteVersion: requiredSuite.suiteVersion,
          roleBenchmarkQualityScore: roleCandidate.benchmarkQualityScore,
        });
        continue;
      }
      if (profile.complexity === "standard") {
        const roleQuality = Number(roleCandidate.benchmarkQualityScore);
        candidates.push({
          modelName: model.modelName,
          status: "eligible",
          reason: "The installed model passed the exact registered synthetic standard suite and its invocation-bound Risk Auditor integrity review.",
          score: Number.isFinite(roleQuality) ? roleQuality : null,
          roleBenchmarkQualityScore: Number.isFinite(roleQuality) ? roleQuality : null,
          confidence: "synthetic_standard_benchmark_qualified",
          taskProfileEligible: true,
          benchmarkQualification: {
            suiteId: matchingReceipt.suiteId,
            suiteVersion: matchingReceipt.suiteVersion,
            benchmarkTaskId: matchingReceipt.benchmarkTaskId,
            benchmarkRunId: matchingReceipt.benchmarkRunId,
            verificationId: matchingReceipt.verificationId,
            recordedAt: matchingReceipt.recordedAt,
            reviewedAt: matchingReceipt.reviewedAt,
            checksPassed: matchingReceipt.checksPassed,
            checksTotal: matchingReceipt.checksTotal,
            syntheticDataOnly: true,
            interpretation: "Synthetic standard benchmark eligibility only; not live financial-data accuracy, forecast quality, investment skill or profitability evidence.",
          },
        });
        continue;
      }
      complexMatchingReceipt = matchingReceipt;
    }

    const cohort = grouped.find((item) => item.records.some((record) =>
      record.sourceRuntime === profile.sourceRuntime
      && record.agentId === profile.agentId
      && record.taskProfileId === profile.taskProfileId
      && record.complexity === profile.complexity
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
      && record.complexity === profile.complexity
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
      reason: profile.complexity === "complex"
        ? "The exact complex suite has a qualified same-runtime Risk receipt and five or more settled complex tasks establish measured reliability and latency."
        : "Role readiness passed and at least five exact-cohort task samples establish measured routine reliability and latency.",
      ...metrics,
      score,
      roleBenchmarkQualityScore: roleQuality,
      confidence: profile.complexity === "complex" ? "settled_complex_task_evidence" : "task_evidence_measured",
      taskProfileEligible: true,
      ...(complexMatchingReceipt ? {
        benchmarkQualification: {
          suiteId: complexMatchingReceipt.suiteId,
          suiteVersion: complexMatchingReceipt.suiteVersion,
          benchmarkTaskId: complexMatchingReceipt.benchmarkTaskId,
          benchmarkRunId: complexMatchingReceipt.benchmarkRunId,
          verificationId: complexMatchingReceipt.verificationId,
          recordedAt: complexMatchingReceipt.recordedAt,
          reviewedAt: complexMatchingReceipt.reviewedAt,
          checksPassed: complexMatchingReceipt.checksPassed,
          checksTotal: complexMatchingReceipt.checksTotal,
          syntheticDataOnly: true,
          interpretation: "Synthetic complex suite conformance is a gate only; settled task evidence measures observed execution reliability and latency, not factual accuracy, forecast calibration, investment skill or profitability.",
        },
      } : {}),
    });
  }

  const eligible = candidates.filter((candidate) => candidate.status === "eligible")
    .sort((left, right) => profile.complexity === "standard"
      ? (right.roleBenchmarkQualityScore ?? -1) - (left.roleBenchmarkQualityScore ?? -1)
        || left.modelName.localeCompare(right.modelName)
      : (left.medianLatencyMs ?? Number.MAX_SAFE_INTEGER) - (right.medianLatencyMs ?? Number.MAX_SAFE_INTEGER)
        || (right.reliabilityScore ?? -1) - (left.reliabilityScore ?? -1)
        || right.score - left.score
        || left.modelName.localeCompare(right.modelName));
  const recommendation = eligible.length
    ? profile.complexity === "standard"
      ? {
          modelName: eligible[0].modelName,
          score: eligible[0].score,
          confidence: "synthetic_standard_benchmark_qualified",
          benchmarkQualification: eligible[0].benchmarkQualification,
          reason: "Model is eligible for this standard profile after the exact synthetic suite and independent Risk receipt passed; the suite is a gate, not evidence of live financial skill.",
        }
      : {
          modelName: eligible[0].modelName,
          score: eligible[0].score,
          confidence: eligible[0].confidence,
          reliabilityScore: eligible[0].reliabilityScore,
          medianLatencyMs: eligible[0].medianLatencyMs,
          distinctTaskCount: eligible[0].distinctTaskCount,
          ...(profile.complexity === "complex" ? {
            benchmarkQualification: eligible[0].benchmarkQualification,
            reason: "Complex task profile ranked only after its exact synthetic suite receipt and settled complex-task quality gates passed.",
          } : {
            reason: "Routine task profile ranked by exact-cohort task-level latency after role-readiness and reliability gates.",
          }),
        }
    : null;

  return {
    ...envelope,
    status: recommendation ? "recommendation_available"
      : candidates.some((candidate) => candidate.status === "role_readiness_blocked") ? "role_readiness_blocked"
      : candidates.some((candidate) => candidate.status === "insufficient_task_samples") ? "insufficient_task_samples"
      : candidates.some((candidate) => candidate.status === "low_task_reliability") ? "low_task_reliability"
      : candidates.some((candidate) => candidate.status === "task_benchmark_required") ? "task_benchmark_required"
      : profile.complexity === "complex" ? "task_benchmark_required"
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
    sampleRequirement: profile.complexity === "standard"
      ? {
          exactBenchmarkReceiptRequired: true,
          exactSuiteId: requiredStandardSuite.suiteId,
          exactSuiteVersion: requiredStandardSuite.suiteVersion,
          recencyDays: maxAgeDays,
        }
      : {
          minimumDistinctTasks: MIN_ROUTINE_DISTINCT_TASKS,
          exactCohortRequired: true,
          ...(profile.complexity === "complex" ? {
            exactBenchmarkReceiptRequired: true,
            exactSuiteId: requiredComplexSuite.suiteId,
            exactSuiteVersion: requiredComplexSuite.suiteVersion,
            minimumTaskReliabilityScore: MIN_TASK_RELIABILITY_SCORE,
          } : {}),
          recencyDays: maxAgeDays,
        },
    recommendation,
    candidates,
  };
}
