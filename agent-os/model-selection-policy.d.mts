export interface ModelSelectionCandidate {
  modelName: string;
  status: "unbenchmarked" | "stale" | "incomplete_benchmark" | "blocked_by_critical_case" | "below_quality_threshold" | "low_runtime_reliability" | "eligible";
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
  policyVersion: "advisory-local-model-selection-v2";
  agentId: string;
  status: "unsupported_workload" | "no_eligible_model" | "recommendation_available";
  workload: string | null;
  purpose?: string;
  recommendation: { modelName: string; score: number; confidence: string; reason: string } | null;
  candidates: ModelSelectionCandidate[];
  autoAssignmentPerformed: false;
  costTelemetry: { status: "not_measured"; note: string };
  scopeLimitations: string[];
}

export function recommendLocalModels(input: {
  agentId: string;
  models: Array<Record<string, unknown>>;
  benchmarksByModel?: Record<string, Array<Record<string, unknown>>>;
  invocations?: Array<Record<string, unknown>>;
  now?: string | Date;
  maxBenchmarkAgeDays?: number;
}): ModelSelectionRecommendation;

export const MODEL_SELECTION_POLICY_VERSION: "advisory-local-model-selection-v2";
export const MODEL_SELECTION_WORKLOADS: Readonly<Record<string, unknown>>;
