export type ModelEvidenceSourceRuntime = "node-agent-os" | "browser-agent-os" | "entity-core";
export type ModelEvidenceComplexity = "routine" | "standard" | "complex" | "unclassified";
export type ModelEvidenceTask = {
  taskId: string;
  status: string;
  agentId?: string;
  assignedAgentIds?: string[];
  taskType?: string;
  capabilityId?: string;
  complexity?: unknown;
};
export type ModelEvidenceInvocation = {
  invocationId?: string;
  runId?: string;
  run_id?: string;
  sourceRuntime?: ModelEvidenceSourceRuntime;
  sourceTaskId?: string;
  taskId?: string;
  sourceRunId?: string;
  sourceStepId?: string;
  stepId?: string;
  agentId: string;
  providerId?: string;
  provider_id?: string;
  providerKind?: string;
  provider_kind?: string;
  modelId?: string;
  modelName?: string;
  model_name?: string;
  status: string;
  durationMs: number;
  recordedAt?: string | Date;
  createdAt?: string | Date;
  artifactIdentityVerified?: boolean;
  artifactIdentity?: string;
};
export type ModelEvidenceProjection = Readonly<{
  contractVersion: 1;
  sourceRuntime: ModelEvidenceSourceRuntime;
  agentId: string;
  providerId: string;
  providerKind: string;
  modelId: string;
  artifactIdentity?: string;
  invocationId: string;
  sourceTaskId: string;
  sourceRunId?: string;
  sourceStepId?: string;
  taskProfileId: string;
  taskStatus: "completed" | "failed" | "cancelled" | "expired";
  complexity: ModelEvidenceComplexity;
  status: "succeeded" | "failed";
  durationMs: number;
  recordedAt: string;
}>;
export function normalizeModelTaskComplexity(value: unknown): ModelEvidenceComplexity;
export function isModelEvidenceTaskAssignment(
  sourceRuntime: "node-agent-os" | "browser-agent-os",
  agentId: string,
  taskType: string,
): boolean;
export function createModelEvidenceProjection(input: {
  sourceRuntime: ModelEvidenceSourceRuntime;
  task: ModelEvidenceTask;
  invocation: ModelEvidenceInvocation;
}): ModelEvidenceProjection;
export function createModelEvidenceCohortKey(record: unknown): string | null;
export function groupModelEvidenceByCohort(
  records: unknown[],
  options?: { now?: string | Date | number; maxAgeDays?: number },
): Array<{ cohortKey: string; records: ModelEvidenceProjection[] }>;
