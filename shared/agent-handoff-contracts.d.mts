export type HandoffRuntime = "node-agent-os" | "browser-agent-os" | "entity-core" | "android-device";
export type SharedTaskHandoffStatus =
  | "requested" | "accepted" | "queued" | "running" | "waiting"
  | "completed" | "blocked" | "failed" | "cancelled" | "expired";
export type SharedEvidenceFreshness = "fresh" | "stale" | "expired" | "unknown";
export type SharedEvidenceVerification = "not_required" | "pending" | "passed" | "failed" | "vetoed";
export type SharedModelInvocationStatus = "requested" | "started" | "succeeded" | "failed" | "blocked" | "cancelled";

export interface SharedTaskHandoffEnvelope {
  schemaVersion: 1;
  handoffId: string;
  sourceRuntime: HandoffRuntime;
  targetRuntime: HandoffRuntime;
  missionId: string | null;
  taskId: string;
  parentTaskId: string | null;
  requestingAgentId: string | null;
  assignedAgentId: string | null;
  taskType: string | null;
  capabilityId: string | null;
  status: SharedTaskHandoffStatus;
  inputContractId: string | null;
  inputHash: string | null;
  outputContractId: string | null;
  outputHash: string | null;
  executionPolicy: "foreground_user_initiated" | "manual_only" | "session_only";
  approvalGate: "none" | "approved-task" | "user-action" | "model-opt-in" | "commander-human-review";
  idempotencyKey: string | null;
  correlationId: string | null;
  checkpointRef: string | null;
  deadlineAt: string | null;
  leaseExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SharedEvidenceArtifactHandoff {
  schemaVersion: 1;
  handoffId: string;
  sourceRuntime: HandoffRuntime;
  targetRuntime: HandoffRuntime | null;
  artifactId: string;
  missionId: string | null;
  taskId: string | null;
  ownerAgentId: string;
  artifactType: string;
  contentHash: string;
  sourceRef: string | null;
  sourceUrl: string | null;
  sourcePublisher: string | null;
  sourceDomain: string | null;
  sourcePublishedAt: string | null;
  eventAt: string | null;
  observedAt: string | null;
  retrievedAt: string | null;
  freshness: SharedEvidenceFreshness;
  evidenceRefs: readonly string[];
  verificationStatus: SharedEvidenceVerification;
  reviewerAgentId: string | null;
  vetoRef: string | null;
  createdAt: string;
}

export interface SharedModelInvocationHandoff {
  schemaVersion: 1;
  invocationId: string;
  runtime: HandoffRuntime;
  agentId: string;
  taskId: string | null;
  stepId: string | null;
  providerId: string;
  modelId: string;
  modelVersion: string | null;
  promptTemplateId: string;
  promptTemplateHash: string;
  inputContractId: string;
  outputContractId: string;
  inputHash: string | null;
  outputHash: string | null;
  status: SharedModelInvocationStatus;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  usage: Readonly<{ promptTokens?: number; generatedTokens?: number; totalTokens?: number }> | null;
  latencyMs: number | null;
  safetyDisposition: "not_evaluated" | "allowed" | "redacted" | "refused" | "review_required" | "blocked";
  errorCode: string | null;
  retryAttempt: number;
  executionLocation: "browser" | "node_local_agent_os" | "paired_local_device" | "serverless_function" | "unknown";
  cloudFallbackUsed: boolean;
}

export const SHARED_HANDOFF_SCHEMA_VERSION: 1;

export function normalizeTaskHandoffEnvelope(input: unknown): SharedTaskHandoffEnvelope;
export function normalizeEvidenceArtifactHandoff(input: unknown): SharedEvidenceArtifactHandoff;
export function normalizeModelInvocationHandoff(input: unknown): SharedModelInvocationHandoff;

export function createTaskHandoffRegistry(records: readonly unknown[]): readonly SharedTaskHandoffEnvelope[];
export function createEvidenceHandoffRegistry(records: readonly unknown[]): readonly SharedEvidenceArtifactHandoff[];
export function createModelInvocationRegistry(records: readonly unknown[]): readonly SharedModelInvocationHandoff[];
