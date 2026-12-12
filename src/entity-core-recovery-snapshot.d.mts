import type {
  EntityAgentCheckpoint,
  EntityAgentMemoryItem,
  EntityAgentWorkspace,
  EntityCoreAgentId,
  EntityCoreExecutionClaimDisposition,
  EntityCoreExecutionVerification,
  EntityCoreToolInvocation,
  EntityMemoryItem,
  EntityState,
  EntityTaskRecord,
  EntityTaskTraceEvent,
} from "./autonomous-entity-core";
import type { EntityModelInvocationRecord } from "./autonomous-entity-store";

export const ENTITY_CORE_RECOVERY_FORMAT: string;
export const ENTITY_CORE_RECOVERY_VERSION: 1;
export const ENTITY_CORE_RECOVERY_MAX_BYTES: number;
export const ENTITY_CORE_RECOVERY_MAX_FILE_BYTES: number;
export const ENTITY_CORE_RECOVERY_KDF_ITERATIONS: number;

export interface EntityCoreRecoverySnapshot {
  format: string;
  version: 1;
  accountId: string;
  generatedAt: string;
  source: string;
  tasks: EntityTaskRecord[];
  taskTrace: EntityTaskTraceEvent[];
  memories: EntityMemoryItem[];
  modelInvocations: EntityModelInvocationRecord[];
  agentMemories: Partial<Record<EntityCoreAgentId, EntityAgentMemoryItem[]>>;
  agentCheckpoints: EntityAgentCheckpoint[];
  agentWorkspaces: EntityAgentWorkspace[];
  executionToolInvocations: EntityCoreToolInvocation[];
  executionVerifications: EntityCoreExecutionVerification[];
  executionClaimDispositions: EntityCoreExecutionClaimDisposition[];
}

export interface EntityCoreRecoveryEnvelope {
  format: string;
  version: 1;
  encryption: "AES-256-GCM";
  kdf: "PBKDF2-SHA-256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export function createEntityCoreRecoverySnapshot(
  state: EntityState,
  input: {
    accountId: string;
    generatedAt?: string;
    modelInvocations?: readonly EntityModelInvocationRecord[];
  },
): EntityCoreRecoverySnapshot;

export function validateEntityCoreRecoverySnapshot(
  value: unknown,
  expectedAccountId: string,
): EntityCoreRecoverySnapshot;

export function restoreEntityCoreRecoverySnapshot(
  snapshotInput: unknown,
  currentState: EntityState | null | undefined,
  input: {
    accountId: string;
    now?: Date;
    makeId?: (prefix: string) => string;
  },
): EntityState;

export function encryptEntityCoreRecoverySnapshot(
  snapshotInput: EntityCoreRecoverySnapshot,
  passphrase: string,
  cryptoProvider?: Crypto,
): Promise<EntityCoreRecoveryEnvelope>;

export function decryptEntityCoreRecoverySnapshot(
  envelopeInput: unknown,
  passphrase: string,
  cryptoProvider?: Crypto,
): Promise<EntityCoreRecoverySnapshot>;
