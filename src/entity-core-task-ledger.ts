import {
  createEntityCoreTaskLedgerAdapter,
} from "./entity-core-task-ledger.mjs";
import type {
  EntityCoreTaskDraftInput,
  EntityCoreTaskLedgerCheckpointSaved,
  EntityCoreTaskLedgerListed,
  EntityCoreTaskLedgerLinked,
  EntityCoreTaskLedgerRecorded,
  EntityCoreTaskLedgerUnavailable,
  EntityCoreTaskExecutionClaimed,
  EntityCoreTaskExecutionClaimDenied,
  EntityCoreTaskExecutionLeaseRenewed,
  EntityCoreTaskExecutionLeaseReleased,
} from "./entity-core-task-ledger.mjs";
import { authConfigured, neonClient } from "./auth-client";

type LedgerResult<T> = T | EntityCoreTaskLedgerUnavailable;

let adapter: ReturnType<typeof createEntityCoreTaskLedgerAdapter> | null = null;

function getAdapter() {
  if (!authConfigured || !neonClient) return null;
  adapter ??= createEntityCoreTaskLedgerAdapter({ client: neonClient });
  return adapter;
}

export async function createCanonicalEntityCoreTask(
  input: EntityCoreTaskDraftInput,
): Promise<LedgerResult<EntityCoreTaskLedgerLinked>> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.createTask(input);
}

export async function recordCanonicalEntityCoreTaskEvent(
  input: Record<string, unknown> & { claimantId: string; claimGeneration: number },
): Promise<LedgerResult<EntityCoreTaskLedgerRecorded>> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.recordEvent(input);
}

export async function saveCanonicalEntityCoreTaskCheckpoint(
  input: Record<string, unknown> & { claimantId: string; claimGeneration: number },
): Promise<LedgerResult<EntityCoreTaskLedgerCheckpointSaved>> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.saveCheckpoint(input);
}

export async function listCanonicalEntityCoreTasks(
  limit = 30,
  cursor: { createdAt: string; taskId: string } | null = null,
): Promise<LedgerResult<EntityCoreTaskLedgerListed>> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.listTasks(limit, cursor);
}


export async function claimCanonicalEntityCoreTaskExecution(
  input: {
    taskId: string;
    claimantId: string;
    accountId?: string;
    leaseSeconds?: number;
    sourceSurface?: "entity_core_web" | "android_device" | "local_agent_os" | "agent_os_cloud";
  },
): Promise<EntityCoreTaskExecutionClaimed | EntityCoreTaskExecutionClaimDenied | EntityCoreTaskLedgerUnavailable> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.claimExecution(input);
}

export async function renewCanonicalEntityCoreTaskExecutionClaim(
  input: {
    taskId: string;
    claimantId: string;
    generation: number;
    accountId?: string;
    leaseSeconds?: number;
  },
): Promise<EntityCoreTaskExecutionLeaseRenewed | EntityCoreTaskLedgerUnavailable> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.renewExecutionClaim(input);
}

export async function releaseCanonicalEntityCoreTaskExecutionClaim(
  input: {
    taskId: string;
    claimantId: string;
    generation: number;
    accountId?: string;
  },
): Promise<EntityCoreTaskExecutionLeaseReleased | EntityCoreTaskLedgerUnavailable> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.releaseExecutionClaim(input);
}
