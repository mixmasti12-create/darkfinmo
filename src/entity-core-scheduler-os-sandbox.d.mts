export declare const ENTITY_CORE_SCHEDULER_OS_SANDBOX_SCHEMA:
  "entity-core.scheduler-os-sandbox.v1";

export declare const ENTITY_CORE_SCHEDULER_OS_SANDBOX_LIMITS: Readonly<{
  maxWallTimeMs: number;
  maxInputBytes: number;
  maxOutputBytes: number;
  maxWorkspaceBytes: number;
  maxHeapMb: number;
  maxOpenFiles: number;
  maxStderrBytes: number;
  maxMemoryMb: number;
  maxProcesses: number;
  cpuQuotaPercent: number;
}>;

/** Return the compiled, architecture-checked Bubblewrap seccomp cBPF program. */
export declare function createEntityCoreSchedulerOsSeccompProgram(architecture?: "x64" | "arm64"): Buffer;

export declare class EntityCoreSchedulerOsSandboxError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export interface EntityCoreSchedulerOsSandboxStoredReceipt {
  evidenceRefs: readonly string[];
  /**
   * Exactly one owner-scoped durable receipt per exported artifact, in request
   * order. The writer must re-hash exact UTF-8 bytes and return matching name,
   * byte length and SHA-256, atomically bound to the deliverable digest.
   * An empty array is required when no artifacts are exported.
   */
  artifactReceipts: readonly {
    name: string;
    ref: string;
    bytes: number;
    sha256: string;
  }[];
  usage: {
    toolInvocations: number;
    networkBytes: number;
    inputBytes: number;
    outputBytes: number;
    modelTokens: number;
  };
}

export interface EntityCoreSchedulerOsSandboxOptions {
  moduleRoot: string;
  /** Required, pre-delegated cgroup v2 subtree with cpu, memory and pids controllers enabled. */
  cgroupRoot: string;
  /** Optional absolute trusted shell path used only as a blocked pre-exec cgroup gate. */
  shellPath?: string;
  /** Capability ID -> trusted, pre-bundled .mjs path relative to moduleRoot. */
  capabilityModules: Readonly<Record<string, string>>;
  /**
   * Must atomically persist redacted deliverable/evidence/artifacts only while
   * deadlineAt is live and combined executionUsage + persistence usage fit budget.
   * Re-hash each artifact's exact UTF-8 bytes, verify sha256, and commit artifact
   * refs with the deliverable digest. Enforce all conditions before commit.
   */
  storeDeliverable: (request: {
    ownerId: string;
    taskId: string;
    idempotencyKey: string;
    capabilityId: string;
    deliverable: unknown;
    evidence: readonly unknown[];
    artifacts: readonly {
      name: string;
      mediaType: "text/plain" | "text/markdown" | "text/csv" | "application/json";
      content: string;
      bytes: number;
      sha256: string;
    }[];
    deliverableDigest: string;
    deadlineAt: string;
    budget: {
      wallTimeMs: number;
      maxToolInvocations: number;
      maxNetworkBytes: number;
      maxInputBytes: number;
      maxOutputBytes: number;
      maxModelTokens: number;
    };
    executionUsage: {
      toolInvocations: number;
      networkBytes: number;
      inputBytes: number;
      outputBytes: number;
      modelTokens: number;
    };
    resourceLimits: {
      perTaskCgroup: true;
      memoryMaxBytes: number;
      memorySwapMaxBytes: 0;
      pidsMax: number;
      cpuQuotaPercent: number;
    };
    signal: AbortSignal;
  }) => Promise<EntityCoreSchedulerOsSandboxStoredReceipt>;
  bwrapPath?: string;
  prlimitPath?: string;
  lddPath?: string;
  nodePath?: string;
  limits?: Partial<{
    maxWallTimeMs: number;
    maxInputBytes: number;
    maxOutputBytes: number;
    workspaceBytes: number;
    heapMb: number;
    maxOpenFiles: number;
    maxStderrBytes: number;
    maxMemoryMb: number;
    maxProcesses: number;
    cpuQuotaPercent: number;
  }>;
}

export interface EntityCoreSchedulerOsSandboxRequest {
  record: {
    ownerId: string;
    taskId: string;
    rootTaskId: string;
    agentId: string;
    capabilityIds: readonly string[];
    permissionCeiling: readonly string[];
    toolAllowlist: readonly string[];
    deadlineAt: string;
    idempotencyKey: string;
  };
  payload: unknown;
  authority: Readonly<Record<string, unknown>>;
  budget: {
    wallTimeMs: number;
    maxToolInvocations: number;
    maxNetworkBytes: number;
    maxInputBytes: number;
    maxOutputBytes: number;
    maxModelTokens: number;
  };
  signal: AbortSignal;
}

export interface EntityCoreSchedulerOsSandboxExecutionResult {
  deliverableDigest: string;
  evidenceRefs: readonly string[];
  artifactRefs: readonly string[];
  usage: {
    toolInvocations: number;
    networkBytes: number;
    inputBytes: number;
    outputBytes: number;
    modelTokens: number;
  };
}

export declare function createEntityCoreSchedulerOsSandboxExecutor(
  options: EntityCoreSchedulerOsSandboxOptions,
): (request: EntityCoreSchedulerOsSandboxRequest) =>
  Promise<EntityCoreSchedulerOsSandboxExecutionResult>;
