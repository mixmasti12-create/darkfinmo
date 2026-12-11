export const TASK_BENCHMARK_RECEIPT_CONTRACT_VERSION: 1;
export const TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE: "model_task_benchmark_artifact_integrity";
export const MAX_TASK_BENCHMARK_RECEIPT_AGE_DAYS: 30;
export function reviewTaskBenchmarkReceipt(
  receipt: Record<string, unknown>,
  expectedProfile: Record<string, unknown>,
  options?: { now?: string | Date; maxAgeDays?: number },
): Promise<{
  contractVersion: number;
  status: "qualified" | "not_qualified";
  qualified: boolean;
  suiteId: string | null;
  sourceRuntime: string | null;
  agentId: string | null;
  taskProfileId: string | null;
  complexity: string | null;
  modelName: string | null;
  benchmarkTaskId: string | null;
  benchmarkRunId: string | null;
  artifactHash: string | null;
  checks: Record<string, boolean>;
  checksPassed: number;
  checksTotal: number;
  interpretation: string;
}>;
export function hashTaskBenchmarkArtifact(artifact: Record<string, unknown>): Promise<string>;
export const TASK_BENCHMARK_SUITE_PROFILES: readonly Record<string, unknown>[];
