import type { EntityCoreTaskDraftInput, EntityCoreTaskRecord } from "./entity-core-task-contract.mjs";
export type { EntityCoreTaskDraftInput, EntityCoreTaskRecord } from "./entity-core-task-contract.mjs";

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
  recordEvent(input: Record<string, unknown>): Promise<EntityCoreTaskLedgerRecorded | EntityCoreTaskLedgerUnavailable>;
  saveCheckpoint(input: Record<string, unknown>): Promise<EntityCoreTaskLedgerCheckpointSaved | EntityCoreTaskLedgerUnavailable>;
};
