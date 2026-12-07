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
import { listEntityModelInvocations } from "./autonomous-entity-store";
import { buildEntityCoreTaskModelEvidence } from "./entity-core-model-evidence.mjs";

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

/**
 * Reads one canonical task from the active account and joins only local
 * invocation rows explicitly stamped with that same account and client task ID.
 */
export async function listCanonicalEntityCoreTaskModelEvidence(
  taskId: string,
  options: { limit?: number; now?: string | Date | number; maxAgeDays?: number } = {},
): Promise<Record<string, unknown>> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  const listed = await current.listTasks(100);
  if (listed.status !== "listed" || !Array.isArray(listed.tasks)) return { ...listed };
  const task = listed.tasks.find((item) => item.taskId === taskId);
  if (!task) return { status: "not_found", reason: "task_not_in_active_account" };
  try {
    const invocations = await listEntityModelInvocations({
      accountId: listed.accountId,
      taskId: task.clientTaskId,
      limit: options.limit ?? 200,
    });
    return {
      status: "evidence",
      ...buildEntityCoreTaskModelEvidence({
        accountId: listed.accountId,
        task,
        invocations,
        now: options.now,
        maxAgeDays: options.maxAgeDays,
      }),
    };
  } catch {
    return { status: "unavailable", reason: "local_invocation_history_unavailable" };
  }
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
