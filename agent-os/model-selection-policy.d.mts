export interface ModelSelectionCandidate {
  modelName: string;
  status: "unbenchmarked" | "stale" | "incomplete_benchmark" | "blocked_by_critical_case" | "below_quality_threshold" | "low_runtime_reliability" | "eligible" | "insufficient_runtime_samples" | "latency_budget_unverified" | "latency_budget_exceeded" | "storage_budget_unverified" | "storage_budget_exceeded";
  score?: number;
  benchmarkQualityScore?: number;
  reliabilityScore: number | null;
  reliabilitySampleCount: number;
  medianLatencyMs: number | null;
  confidence?: "measured" | "limited_benchmark_only";
  reason: string;
  [key: string]: unknown;
}

export interface ModelSelectionRecommendation {
  policyVersion: "advisory-local-model-selection-v3";
  agentId: string;
  status: "unsupported_workload" | "no_eligible_model" | "recommendation_available" | "task_complexity_unbenchmarked";
  workload: string | null;
  purpose?: string;
  selectionContext?: {
    taskType: string | null;
    complexity: "routine" | "standard" | "complex";
    rankingMode: "measured-latency-first" | "role-quality-first" | "blocked-until-complexity-benchmark";
    maxMedianLatencyMs: number | null;
    maxModelStorageBytes: number | null;
    complexitySpecificBenchmark: "not_available" | "not_required";
    costMetric: "not_measured";
    latencySampleScope: "agent_wide_recent_history";
  };
  reason?: string;
  recommendation: { modelName: string; score: number; confidence: string; reason: string } | null;
  candidates: ModelSelectionCandidate[];
  autoAssignmentPerformed: false;
  costTelemetry: { status: "not_measured"; note: string };
  scopeLimitations: string[];
}

export interface ModelSelectionTaskProfile {
  taskType?: string;
  complexity?: "routine" | "standard" | "complex";
  maxMedianLatencyMs?: number;
  maxModelStorageBytes?: number;
}

export function recommendLocalModels(input: {
  agentId: string;
  taskProfile?: ModelSelectionTaskProfile;
  models: Array<Record<string, unknown>>;
  benchmarksByModel?: Record<string, Array<Record<string, unknown>>>;
  invocations?: Array<Record<string, unknown>>;
  now?: string | Date;
  maxBenchmarkAgeDays?: number;
}): ModelSelectionRecommendation;

export const MODEL_SELECTION_POLICY_VERSION: "advisory-local-model-selection-v3";
export const MODEL_SELECTION_WORKLOADS: Readonly<Record<string, unknown>>;
