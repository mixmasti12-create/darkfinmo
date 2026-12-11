export interface ModelSelectionTaskProfileV4 {
  sourceRuntime: "node-agent-os" | "browser-agent-os" | "entity-core";
  taskType?: string;
  capabilityId?: string;
  complexity: "routine" | "standard" | "complex" | "unclassified";
  providerId: string;
  providerKind: string;
  maxMedianLatencyMs?: number;
}
export interface ModelSelectionTaskEvidenceCandidateV4 {
  modelName: string;
  status: string;
  reason: string;
  distinctTaskCount: number;
  invocationCount: number;
  reliabilityScore: number | null;
  medianLatencyMs: number | null;
  taskOutcomeCounts: { completed: number; failed: number; cancelled: number; expired: number };
  [key: string]: unknown;
}
export interface ModelSelectionTaskEvidenceRecommendationV4 {
  policyVersion: "task-evidence-model-selection-v4";
  agentId: string;
  sourceRuntime: "node-agent-os" | "browser-agent-os" | "entity-core";
  taskProfileId?: string;
  complexity: "routine" | "standard" | "complex" | "unclassified";
  status: "unclassified_complexity" | "task_benchmark_required" | "insufficient_task_samples" | "role_readiness_blocked" | "low_task_reliability" | "no_eligible_model" | "recommendation_available";
  recommendation: null | {
    modelName: string; score: number; confidence: string; reliabilityScore: number;
    medianLatencyMs: number; distinctTaskCount: number; reason: string;
  };
  candidates: ModelSelectionTaskEvidenceCandidateV4[];
  reason?: string;
  autoAssignmentPerformed: false;
  inferenceStarted: false;
  cloudFallbackEnabled: false;
  costTelemetry: { status: "not_measured"; note: string };
  scopeLimitations: string[];
}
export function recommendTaskModelsV4(input: {
  agentId: string;
  taskProfile: ModelSelectionTaskProfileV4;
  models: Array<Record<string, unknown>>;
  benchmarksByModel?: Record<string, Array<Record<string, unknown>>>;
  taskEvidenceRecords?: Array<Record<string, unknown>>;
  taskBenchmarkReceipts?: Array<Record<string, unknown>>;
  now?: string | Date;
  maxEvidenceAgeDays?: number;
}): ModelSelectionTaskEvidenceRecommendationV4;
export const MODEL_SELECTION_POLICY_V4_VERSION: "task-evidence-model-selection-v4";
export const MIN_ROUTINE_DISTINCT_TASKS: 5;
export const MAX_TASK_EVIDENCE_AGE_DAYS: 30;
