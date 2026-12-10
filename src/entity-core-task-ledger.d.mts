import type { EntityCoreTaskCheckpoint, EntityCoreTaskDraftInput, EntityCoreTaskEvent, EntityCoreTaskRecord } from "./entity-core-task-contract.mjs";
export type { EntityCoreTaskDraftInput, EntityCoreTaskRecord } from "./entity-core-task-contract.mjs";


export interface EntityCoreTaskExecutionClaimed {
  readonly status: "claimed";
  readonly taskId: string;
  readonly claimantId: string;
  readonly generation: number;
  readonly leaseExpiresAt: string;
  readonly version: number;
  readonly taskStatus: "running";
  readonly accountId: string;
}
export interface EntityCoreTaskExecutionClaimDenied {
  readonly status: "denied";
  readonly reason: "already_claimed" | "not_runnable";
  readonly taskId: string;
  readonly accountId: string;
}
export interface EntityCoreTaskExecutionLeaseRenewed {
  readonly status: "renewed" | "lost";
  readonly taskId: string;
  readonly generation: number;
  readonly leaseExpiresAt: string | null;
  readonly accountId: string;
}
export interface EntityCoreTaskExecutionLeaseReleased {
  readonly status: "released";
  readonly released: boolean;
  readonly taskId: string;
  readonly generation: number;
  readonly accountId: string;
}

export interface EntityCoreTaskLedgerUnavailable {
  readonly status: "unavailable";
  readonly reason: "signed_out" | "migration_not_installed";
}
export interface EntityCoreTaskLedgerTaskFetched {
  readonly status: "listed";
  readonly task: import("./entity-core-task-contract.mjs").EntityCoreTaskRecord;
  readonly accountId: string;
}

export interface EntityCoreTaskRecoveryBundle {
  readonly status: "recovery_bundle";
  readonly task: EntityCoreTaskRecord;
  readonly events: readonly EntityCoreTaskEvent[];
  readonly checkpoints: readonly EntityCoreTaskCheckpoint[];
  readonly accountId: string;
  readonly eventsMayBeTruncated: boolean;
  readonly checkpointsMayBeTruncated: boolean;
  readonly resumeDisposition: "terminal_review_only" | "owner_review_required";
  readonly resumeRequiresExplicitOwnerAction: true;
  readonly automaticExecutionStarted: false;
  readonly executionClaimAcquired: false;
  readonly privateWorkspaceIncluded: false;
  readonly privateMemoryIncluded: false;
  readonly attachmentsIncluded: false;
  readonly limitations: readonly string[];
}

export interface EntityCoreTaskModelEvidence {
  readonly status: "evidence";
  readonly sourceRuntime: "entity-core";
  readonly requestedByAgentId: "commander" | "risk-auditor";
  readonly taskId: string;
  readonly clientTaskId: string;
  readonly agentIds: readonly string[];
  readonly capabilityId: string;
  readonly taskStatus: string;
  readonly complexity: "routine" | "standard" | "complex" | "unclassified";
  readonly recordCount: number;
  readonly eligibleRecordCount: number;
  readonly rejectedInvocationCount: number;
  readonly records: readonly Record<string, unknown>[];
  readonly cohorts: readonly { cohortKey: string; records: readonly Record<string, unknown>[] }[];
  readonly cohortStatus: "awaiting_terminal_task" | "unclassified" | "available" | "insufficient_recent_evidence";
  readonly accountId: string;
}
export interface EntityCoreTaskModelEvidenceCohort {
  readonly status: "evidence";
  readonly sourceRuntime: "entity-core";
  readonly agentId: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  readonly capabilityId: string;
  readonly taskProfileId: string;
  readonly complexity: "routine" | "standard" | "complex" | "unclassified";
  readonly providerId: "browser-webgpu";
  readonly providerKind: "browser_webllm";
  readonly accountId: string;
  readonly scannedTaskCount: number;
  readonly terminalTaskCount: number;
  readonly verifiedInvocationCount: number;
  readonly distinctTaskCount: number;
  readonly recordCount: number;
  readonly eligibleRecordCount: number;
  readonly verificationRejectedCount: number;
  readonly records: readonly Record<string, unknown>[];
  readonly cohorts: readonly { cohortKey: string; records: readonly Record<string, unknown>[] }[];
  readonly verificationBoundary: "same-run Risk Auditor review required";
  readonly evidenceWindowDays: number;
}
export interface EntityCoreTaskLedgerListed {
  readonly status: "listed";
  readonly tasks?: import("./entity-core-task-contract.mjs").EntityCoreTaskRecord[];
  readonly events?: import("./entity-core-task-contract.mjs").EntityCoreTaskEvent[];
  readonly checkpoints?: import("./entity-core-task-contract.mjs").EntityCoreTaskCheckpoint[];
  readonly accountId: string;
}
export interface EntityCoreTaskLedgerLinked {
  readonly status: "linked";
  readonly task: EntityCoreTaskRecord;
  readonly duplicate: boolean;
  readonly accountId: string;
}
export interface EntityCoreTaskLedgerRecorded {
  readonly status: "recorded";
  readonly taskId: string;
  readonly version: number;
  readonly sequence: number;
  readonly taskStatus: string;
  readonly duplicate: boolean;
  readonly accountId: string;
}
export interface EntityCoreTaskLedgerCheckpointSaved {
  readonly status: "saved";
  readonly taskId: string;
  readonly version: number;
  readonly sequence: number;
  readonly eventSequence: number;
  readonly duplicate: boolean;
  readonly accountId: string;
}
export function createEntityCoreTaskLedgerAdapter(options?: {
  client?: { auth?: { getSession?: () => PromiseLike<unknown> }; rpc?: (name: string, args: Record<string, unknown>) => PromiseLike<unknown> };
  getSession?: () => PromiseLike<unknown>;
  rpc?: (name: string, args: Record<string, unknown>) => PromiseLike<unknown>;
  makeId?: () => string | undefined;
  listModelInvocations?: (input: { taskId: string; limit?: number }) => PromiseLike<readonly object[]>;
  listTaskVerifications?: (input: { taskId: string; limit?: number }) => PromiseLike<readonly object[]>;
  listTaskToolInvocations?: (input: { taskId: string; limit?: number }) => PromiseLike<readonly object[]>;
}): {
  createTask(input: EntityCoreTaskDraftInput): Promise<EntityCoreTaskLedgerLinked | EntityCoreTaskLedgerUnavailable>;
  getTask(taskId: string): Promise<EntityCoreTaskLedgerTaskFetched | EntityCoreTaskLedgerUnavailable>;
  readRecoveryBundle(taskId: string, options?: { accountId?: string; eventLimit?: number; checkpointLimit?: number }): Promise<EntityCoreTaskRecoveryBundle | EntityCoreTaskLedgerUnavailable>;
  listTasks(limit?: number, cursor?: { createdAt: string; taskId: string } | null): Promise<EntityCoreTaskLedgerListed | EntityCoreTaskLedgerUnavailable>;
  listTaskModelEvidence(input: { taskId: string; requestedByAgentId?: "commander" | "risk-auditor"; limit?: number; maxAgeDays?: number; now?: string | number | Date }): Promise<EntityCoreTaskModelEvidence | EntityCoreTaskLedgerUnavailable>;
  listTaskModelEvidenceCohort(input: {
    agentId: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
    capabilityId: string;
    complexity: "routine" | "standard" | "complex" | "unclassified";
    providerId?: "browser-webgpu";
    providerKind?: "browser_webllm";
    requestedByAgentId?: "commander" | "risk-auditor";
    maxAgeDays?: number;
    taskLimit?: number;
    now?: string | number | Date;
  }): Promise<EntityCoreTaskModelEvidenceCohort | EntityCoreTaskLedgerUnavailable>;
  listEvents(taskId: string, afterSequence?: number, limit?: number): Promise<EntityCoreTaskLedgerListed | EntityCoreTaskLedgerUnavailable>;
  listCheckpoints(taskId: string, afterSequence?: number, limit?: number): Promise<EntityCoreTaskLedgerListed | EntityCoreTaskLedgerUnavailable>;
  recordEvent(input: Record<string, unknown> & { claimantId: string; claimGeneration: number }): Promise<EntityCoreTaskLedgerRecorded | EntityCoreTaskLedgerUnavailable>;
  saveCheckpoint(input: Record<string, unknown> & { claimantId: string; claimGeneration: number }): Promise<EntityCoreTaskLedgerCheckpointSaved | EntityCoreTaskLedgerUnavailable>;

  claimExecution(input: {
    taskId: string; claimantId: string; accountId?: string;
    leaseSeconds?: number;
    sourceSurface?: "entity_core_web" | "android_device" | "local_agent_os" | "agent_os_cloud";
  }): Promise<EntityCoreTaskExecutionClaimed | EntityCoreTaskExecutionClaimDenied | EntityCoreTaskLedgerUnavailable>;
  renewExecutionClaim(input: {
    taskId: string; claimantId: string; generation: number; accountId?: string; leaseSeconds?: number;
  }): Promise<EntityCoreTaskExecutionLeaseRenewed | EntityCoreTaskLedgerUnavailable>;
  releaseExecutionClaim(input: {
    taskId: string; claimantId: string; generation: number; accountId?: string;
  }): Promise<EntityCoreTaskExecutionLeaseReleased | EntityCoreTaskLedgerUnavailable>;
};
