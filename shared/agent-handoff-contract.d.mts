export type HandoffRuntime = "node-agent-os" | "browser-agent-os" | "entity-core";
export type HandoffAgentId =
  | "commander"
  | "data-scout"
  | "quant-strategist"
  | "risk-auditor"
  | "ux-intelligence"
  | "evolution-agent";
export type TaskHandoffAssigneeId = Exclude<HandoffAgentId, "evolution-agent">;

export type HandoffReferenceKind =
  | "mission"
  | "task"
  | "run"
  | "step"
  | "checkpoint"
  | "message"
  | "inbox-message"
  | "payload"
  | "evidence"
  | "artifact"
  | "model-invocation"
  | "tool-invocation"
  | "execution-receipt"
  | "verification"
  | "event"
  | "review"
  | "veto";

export interface LocalHandoffReference {
  readonly runtime: HandoffRuntime;
  readonly kind: HandoffReferenceKind;
  /** Opaque ID in the source runtime; UUIDs and prefixed IDs are both valid. */
  readonly id: string;
}

/** Exact source Entity Core request that authorised a Browser Agent OS mission. */
export interface EntityCoreTaskOriginReference {
  readonly sourceTaskRef: LocalHandoffReference;
  /** Opaque Coordination Bus message ID; never interpreted as a target-runtime ID. */
  readonly coordinationMessageId: string;
}

export interface TaskHandoffEnvelope {
  readonly schemaVersion: 1;
  readonly contractId: string;
  readonly kind: "task_handoff";
  readonly sourceRuntime: HandoffRuntime;
  readonly targetRuntime?: HandoffRuntime;
  readonly taskRef: LocalHandoffReference;
  readonly missionRef?: LocalHandoffReference;
  readonly parentTaskRef?: LocalHandoffReference;
  readonly requestRef?: LocalHandoffReference;
  readonly originRef?: EntityCoreTaskOriginReference;
  readonly checkpointRef?: LocalHandoffReference;
  readonly payloadRef?: LocalHandoffReference;
  /** Omitted requesterAgentId plus requesterKind=user represents a human owner request. */
  readonly requesterKind?: "user";
  readonly requesterAgentId?: HandoffAgentId;
  readonly assignedAgentIds: readonly TaskHandoffAssigneeId[];
  readonly taskType?: string;
  readonly capabilityId?: string;
  readonly inputContractId: string;
  readonly inputHash?: string;
  readonly idempotencyHash?: string;
  readonly status: string;
  readonly handoffState: string;
  readonly approvalGate: "none" | "approved-task" | "user-action" | "model-opt-in" | "commander-human-review" | "not_recorded";
  readonly approvalState: "not-required" | "pending" | "granted" | "denied" | "expired" | "unknown";
  readonly executionPolicy?: "foreground_user_initiated" | "manual_only";
  readonly version?: number;
  readonly eventSequence?: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deadlineAt?: string;
  readonly leaseExpiresAt?: string;
  readonly expiresAt?: string;
}

export interface EvidenceSourceReference {
  readonly kind: "public_url" | "read_only_query_ref" | "user_supplied_reference" | "internal_record";
  /** Public HTTPS URL or an opaque source ID; never the excerpt/body/query text. */
  readonly value: string;
}

export interface EvidenceHandoffEnvelope {
  readonly schemaVersion: 1;
  readonly contractId: string;
  readonly kind: "evidence_handoff";
  readonly sourceRuntime: HandoffRuntime;
  readonly evidenceRef: LocalHandoffReference;
  readonly taskRef?: LocalHandoffReference;
  readonly missionRef?: LocalHandoffReference;
  readonly sourceRef: EvidenceSourceReference;
  readonly artifactRef?: LocalHandoffReference;
  readonly ownerAgentId: HandoffAgentId;
  readonly evidenceType?: string;
  readonly domain?: string;
  readonly publisher?: string;
  readonly publishedAtUtc?: string;
  readonly eventAtUtc?: string;
  readonly retrievedAtUtc: string;
  readonly ttlSeconds?: number;
  readonly expiresAtUtc?: string;
  readonly contentHash: string;
  readonly freshness: "fresh" | "stale" | "unknown" | "not_applicable";
  readonly verificationState: "unverified" | "pending" | "verified" | "failed" | "disputed" | "vetoed";
  readonly reviewerAgentId?: HandoffAgentId;
  readonly reviewRef?: LocalHandoffReference;
  readonly vetoRef?: LocalHandoffReference;
}

export type ExecutionReceiptOutcome =
  | "completed" | "failed" | "blocked" | "interrupted"
  | "waiting_for_input" | "waiting_for_approval" | "waiting_for_children"
  | "needs_review" | "cancelled" | "expired";
export type ExecutionVerificationStatus =
  | "passed" | "failed" | "pending" | "not_required" | "not_recorded";

export interface AgentExecutionReceiptEnvelope {
  readonly schemaVersion: 1;
  readonly contractId: string;
  readonly kind: "execution_receipt";
  readonly sourceRuntime: HandoffRuntime;
  readonly receiptRef: LocalHandoffReference;
  readonly taskRef: LocalHandoffReference;
  readonly runRef: LocalHandoffReference;
  readonly stepRef?: LocalHandoffReference;
  readonly agentId: HandoffAgentId;
  readonly outcome: ExecutionReceiptOutcome;
  readonly startedAtUtc: string;
  readonly endedAtUtc: string;
  readonly recordedAtUtc: string;
  readonly resultRef?: LocalHandoffReference;
  readonly resultHash?: string;
  readonly modelInvocationRefs: readonly LocalHandoffReference[];
  readonly toolInvocationRefs: readonly LocalHandoffReference[];
  readonly checkpointRefs: readonly LocalHandoffReference[];
  readonly evidenceRefs: readonly LocalHandoffReference[];
  readonly verificationStatus: ExecutionVerificationStatus;
  readonly reviewerAgentId?: HandoffAgentId;
  readonly verificationRef?: LocalHandoffReference;
  readonly verificationAtUtc?: string;
  readonly errorCode?: string;
}

export interface ModelInvocationUsage {
  readonly promptTokens?: number;
  readonly generatedTokens?: number;
  readonly totalTokens?: number;
}

export interface ModelInvocationEnvelope {
  readonly schemaVersion: 1;
  readonly contractId: string;
  readonly kind: "model_invocation";
  /** Runtime that requested inference; it can differ from the provider runtime. */
  readonly sourceRuntime: HandoffRuntime;
  readonly providerRuntime: HandoffRuntime;
  readonly invocationRef: LocalHandoffReference;
  readonly taskRef?: LocalHandoffReference;
  readonly stepRef?: LocalHandoffReference;
  readonly agentId: HandoffAgentId;
  readonly providerId: string;
  readonly providerKind: string;
  readonly modelId: string;
  readonly providerVersion?: string;
  readonly modelVersion?: string;
  readonly executionLocation: "node-local" | "browser" | "paired-local-device" | "other-local";
  readonly promptTemplateId?: string;
  readonly promptHash?: string;
  readonly inputContractId: string;
  readonly outputContractId?: string;
  readonly status: "succeeded" | "failed" | "blocked" | "cancelled" | "timed_out";
  readonly outputHash?: string;
  readonly durationMs?: number;
  readonly usage?: ModelInvocationUsage;
  readonly errorCode?: string;
  readonly safetyDisposition: "permitted" | "blocked" | "requires_review" | "not_evaluated";
  readonly recordedAt: string;
}

export const SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION: 1;
export const HANDOFF_RUNTIMES: readonly HandoffRuntime[];
export const HANDOFF_AGENT_IDS: readonly HandoffAgentId[];

export function createTaskHandoffEnvelope(input: Record<string, unknown>): Readonly<TaskHandoffEnvelope>;
export function validateTaskHandoffEnvelope(input: Record<string, unknown>): true;

export function createEvidenceHandoffEnvelope(input: Record<string, unknown>): Readonly<EvidenceHandoffEnvelope>;
export function validateEvidenceHandoffEnvelope(input: Record<string, unknown>): true;

export function createModelInvocationEnvelope(input: Record<string, unknown>): Readonly<ModelInvocationEnvelope>;
export function validateModelInvocationEnvelope(input: Record<string, unknown>): true;

export function createExecutionReceiptEnvelope(input: Record<string, unknown>): Readonly<AgentExecutionReceiptEnvelope>;
export function validateExecutionReceiptEnvelope(input: Record<string, unknown>): true;
