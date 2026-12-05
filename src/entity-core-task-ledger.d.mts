import type { EntityCoreTaskDraftInput, EntityCoreTaskRecord } from "./entity-core-task-contract.mjs";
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
}): {
  createTask(input: EntityCoreTaskDraftInput): Promise<EntityCoreTaskLedgerLinked | EntityCoreTaskLedgerUnavailable>;
  listTasks(limit?: number, cursor?: { createdAt: string; taskId: string } | null): Promise<EntityCoreTaskLedgerListed | EntityCoreTaskLedgerUnavailable>;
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
