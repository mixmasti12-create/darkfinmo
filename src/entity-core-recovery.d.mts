export interface EntityCoreRecoverySnapshot {
  format: "darkfinmo.entity-core-recovery";
  version: 1;
  accountId: string;
  createdAt: string;
  state: {
    tasks: Record<string, unknown>[];
    taskTrace: Record<string, unknown>[];
    memories: Record<string, unknown>[];
    agentMemories: Record<string, Record<string, unknown>[]>;
    agentCheckpoints: Record<string, unknown>[];
    agentWorkspaces: Record<string, unknown>[];
    executionToolInvocations: Record<string, unknown>[];
    executionVerifications: Record<string, unknown>[];
    executionClaimDispositions: Record<string, unknown>[];
    modelInvocations: Record<string, unknown>[];
    taskBenchmarkReceipts: Record<string, unknown>[];
  };
}
export interface EntityCoreRecoveryCounts {
  importedTasks: number;
  importedTaskTraceEvents: number;
  importedEvidenceMemories: number;
  importedPrivateMemories: number;
  skippedPrivateMemoriesForCapacity: number;
  importedCheckpoints: number;
  skippedCheckpointsForCapacity: number;
  importedWorkspaceArtifacts: number;
  skippedWorkspacesForCapacity: number;
  skippedWorkspaceArtifactsForCapacity: number;
  importedToolInvocations: number;
  importedRiskVerifications: number;
  importedOwnerDispositions: number;
  importedModelInvocations: number;
  skippedModelInvocationsForCapacity: number;
  importedTaskBenchmarkReceipts: number;
  skippedTaskBenchmarkReceiptsForCapacity: number;
  interruptedTasks: number;
  preservedExistingTaskCount: number;
}
export function createEntityCoreRecoverySnapshot(
  state: unknown,
  accountId: string,
  createdAt?: string,
  sidecars?: { modelInvocations?: unknown[]; taskBenchmarkReceipts?: unknown[] },
): EntityCoreRecoverySnapshot;
export function validateEntityCoreRecoverySnapshot(input: unknown, expectedAccountId: string): EntityCoreRecoverySnapshot;
export function encryptEntityCoreRecoverySnapshot(input: EntityCoreRecoverySnapshot, passphrase: string, cryptoProvider?: Crypto): Promise<string>;
export function decryptEntityCoreRecoverySnapshot(input: string | ArrayBuffer | Uint8Array, passphrase: string, expectedAccountId: string, cryptoProvider?: Crypto): Promise<EntityCoreRecoverySnapshot>;
export function mergeEntityCoreRecoverySnapshot(currentState: unknown, snapshot: EntityCoreRecoverySnapshot, importedAt?: string): { state: Record<string, unknown>; counts: EntityCoreRecoveryCounts };
export interface EntityCoreRecoveryMergeSummary {
  counts: EntityCoreRecoveryCounts;
  identityMatches: Readonly<Record<string, number>>;
  contentConflicts: Readonly<Record<string, number>>;
  totalIdentityMatches: number;
  totalContentConflicts: number;
}
export function summarizeEntityCoreRecoveryMerge(
  currentState: unknown,
  snapshot: EntityCoreRecoverySnapshot,
  importedAt?: string,
): EntityCoreRecoveryMergeSummary;
export function summarizeEntityCoreRecoverySnapshot(snapshot: EntityCoreRecoverySnapshot): {
  createdAt: string;
  taskCount: number;
  evidenceMemoryCount: number;
  privateMemoryCount: number;
  checkpointCount: number;
  workspaceCount: number;
  toolInvocationCount: number;
  riskVerificationCount: number;
  ownerDispositionCount: number;
  modelInvocationCount: number;
  taskBenchmarkReceiptCount: number;
  interruptedTaskCount: number;
};
export const ENTITY_CORE_RECOVERY_LIMITS: Readonly<{ maxBackupBytes: number; kdfIterations: number }>;
