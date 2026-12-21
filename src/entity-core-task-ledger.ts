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
  EntityCoreTaskRecoveryBundle,
  EntityCoreTaskModelEvidence,
  EntityCoreTaskModelEvidenceCohort,
  EntityCoreTaskExecutionClaimed,
  EntityCoreTaskExecutionClaimDenied,
  EntityCoreTaskExecutionLeaseRenewed,
  EntityCoreTaskExecutionLeaseReleased,
} from "./entity-core-task-ledger.mjs";
import { authConfigured, neonClient } from "./auth-client";
import { listEntityExecutionToolInvocations, listEntityExecutionVerifications, listEntityModelInvocations } from "./autonomous-entity-store";

type LedgerResult<T> = T | EntityCoreTaskLedgerUnavailable;

let adapter: ReturnType<typeof createEntityCoreTaskLedgerAdapter> | null = null;

function getAdapter() {
  if (!authConfigured || !neonClient) return null;
  adapter ??= createEntityCoreTaskLedgerAdapter({
    client: neonClient,
    listModelInvocations: ({ taskId, limit }) => listEntityModelInvocations({ taskId, limit }),
    listTaskVerifications: ({ taskId, limit }) => listEntityExecutionVerifications({ taskId, limit }),
    listTaskToolInvocations: ({ taskId, limit }) => listEntityExecutionToolInvocations({ taskId, limit }),
  });
  return adapter;
}

export async function createCanonicalEntityCoreTask(
  input: EntityCoreTaskDraftInput,
): Promise<LedgerResult<EntityCoreTaskLedgerLinked>> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.createTask(input);
}

export async function listCanonicalEntityCoreTaskModelEvidence(
  input: { taskId: string; requestedByAgentId?: "commander" | "risk-auditor"; limit?: number; maxAgeDays?: number },
): Promise<EntityCoreTaskModelEvidence | EntityCoreTaskLedgerUnavailable> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.listTaskModelEvidence(input);
}

export async function listCanonicalEntityCoreTaskModelEvidenceCohort(input: {
  agentId: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  capabilityId: string;
  complexity: "routine" | "standard" | "complex" | "unclassified";
  providerId?: "browser-webgpu";
  providerKind?: "browser_webllm";
  requestedByAgentId?: "commander" | "risk-auditor";
  maxAgeDays?: number;
  taskLimit?: number;
  now?: string | number | Date;
}): Promise<EntityCoreTaskModelEvidenceCohort | EntityCoreTaskLedgerUnavailable> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.listTaskModelEvidenceCohort(input);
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


export async function readCanonicalEntityCoreTaskRecoveryBundle(
  taskId: string,
  options: { accountId?: string; eventLimit?: number; checkpointLimit?: number } = {},
): Promise<EntityCoreTaskRecoveryBundle | EntityCoreTaskLedgerUnavailable> {
  const current = getAdapter();
  if (!current) return { status: "unavailable", reason: "signed_out" };
  return current.readRecoveryBundle(taskId, options);
}
