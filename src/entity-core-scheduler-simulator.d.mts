export type EntityCoreSchedulerState =
  | "queued" | "leased" | "running" | "checkpointed" | "paused" | "blocked"
  | "completed" | "failed" | "cancelled" | "expired";

export interface EntityCoreScheduledWorkBudget {
  wallTimeMs: number;
  maxToolInvocations: number;
  maxNetworkBytes: number;
  maxInputBytes: number;
  maxOutputBytes: number;
  maxModelTokens: number;
}

export interface EntityCoreScheduledWorkEnvelope {
  schema: "entity-core.scheduler-work-envelope.v1";
  schemaVersion: 1;
  taskId: string;
  ownerId: string;
  rootTaskId: string;
  parentTaskId: string | null;
  conversationId: string | null;
  traceId: string;
  taskVersion: number;
  planRevision: number;
  agentId: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  supervisorAgentId: "commander";
  reviewerAgentId: "risk-auditor" | null;
  requiresRiskReview: boolean;
  capabilityIds: readonly string[];
  permissionCeiling: readonly string[];
  toolAllowlist: readonly string[];
  executionSurface: "entity_core_web" | "agent_os_cloud" | "android_device" | "local_agent_os";
  privacyClass: "public" | "internal" | "owner_private" | "restricted";
  modelProfileId: string | null;
  createdAt: string;
  notBeforeAt: string;
  deadlineAt: string;
  maxAttempts: number;
  idempotencyKey: string;
  payloadDigest: string;
  checkpointVersion: number;
  cancellationEpoch: number;
  priority: number;
  budget: EntityCoreScheduledWorkBudget;
  evidenceRequirementIds: readonly string[];
}

export interface EntityCoreSchedulerLease {
  taskId: string;
  workerId: string;
  leaseId: string;
  fencingToken: number;
  cancellationEpoch: number;
  issuedAtMs: number;
  expiresAtMs: number;
  controlEpoch: number;
}

export interface EntityCoreScheduledWorkRecord extends EntityCoreScheduledWorkEnvelope {
  status: EntityCoreSchedulerState;
  attempts: number;
  fencingToken: number;
  /** Present on durable records; in-memory simulator records may omit it. */
  controlEpoch?: number;
  lease: EntityCoreSchedulerLease | null;
  checkpointRef: string | null;
  checkpointDigest: string | null;
  queuedAt: string;
  updatedAt: string;
  terminalAt: string | null;
  schedulerVersion: number;
  eventSequence: number;
  evidenceRefs?: readonly string[];
  deliverableDigest?: string;
  cancelReason?: string;
}

export declare const ENTITY_CORE_SCHEDULER_SCHEMA: "entity-core.scheduler-work-envelope.v1";
export declare const ENTITY_CORE_SCHEDULER_STATES: readonly EntityCoreSchedulerState[];
export declare const ENTITY_CORE_SCHEDULER_LIMITS: Readonly<Record<string, number>>;

export declare class EntityCoreSchedulerError extends Error {
  code: string;
  constructor(code: string, message: string);
}
export declare function isEntityCoreSchedulerError(value: unknown): value is EntityCoreSchedulerError;
export declare function normalizeEntityCoreScheduledWorkEnvelope(
  input: EntityCoreScheduledWorkEnvelope,
): Readonly<EntityCoreScheduledWorkEnvelope>;
export declare function isEntityCoreScheduleTransitionAllowed(
  fromState: EntityCoreSchedulerState,
  toState: EntityCoreSchedulerState,
): boolean;
export declare function validateEntityCoreScheduleTransition(
  fromState: EntityCoreSchedulerState,
  toState: EntityCoreSchedulerState,
): true;

export interface EntityCoreSchedulerSimulator {
  enqueue(input: EntityCoreScheduledWorkEnvelope, options?: { now?: number | Date }): Readonly<{
    record: Readonly<EntityCoreScheduledWorkRecord>;
    duplicate: boolean;
  }>;
  claimNext(input?: { workerId?: string; now?: number | Date; leaseDurationMs?: number }): Readonly<{
    record: Readonly<EntityCoreScheduledWorkRecord>;
    lease: Readonly<EntityCoreSchedulerLease>;
  }> | null;
  start(taskId: string, lease: EntityCoreSchedulerLease, options?: { now?: number | Date }): Readonly<EntityCoreScheduledWorkRecord>;
  heartbeat(taskId: string, lease: EntityCoreSchedulerLease, options?: { now?: number | Date; extensionMs?: number }): Readonly<EntityCoreSchedulerLease>;
  checkpoint(taskId: string, lease: EntityCoreSchedulerLease, input: { checkpointRef: string; checkpointDigest: string; version: number }, options?: { now?: number | Date }): Readonly<EntityCoreScheduledWorkRecord>;
  requeue(taskId: string, lease: EntityCoreSchedulerLease, options?: { now?: number | Date }): Readonly<EntityCoreScheduledWorkRecord>;
  complete(taskId: string, lease: EntityCoreSchedulerLease, input: { evidenceRefs: string[]; deliverableDigest: string; riskReview?: { status: string; reviewerAgentId: string; taskId: string; deliverableDigest: string; reviewId: string } }, options?: { now?: number | Date }): Readonly<EntityCoreScheduledWorkRecord>;
  cancel(taskId: string, ownerId: string, reason?: string, options?: { now?: number | Date }): Readonly<EntityCoreScheduledWorkRecord>;
  pause(): Readonly<{ paused: boolean; stopped: boolean; controlEpoch: number }>;
  resume(): Readonly<{ paused: boolean; stopped: boolean; controlEpoch: number }>;
  stop(options?: { now?: number | Date }): Readonly<{ stopped: boolean; cancelledCount: number; controlEpoch: number }>;
  get(taskId: string): Readonly<EntityCoreScheduledWorkRecord>;
  snapshot(): readonly Readonly<EntityCoreScheduledWorkRecord>[];
  getControlState(): Readonly<{ paused: boolean; stopped: boolean; controlEpoch: number }>;
}
export declare function createEntityCoreSchedulerSimulator(options?: {
  now?: () => number | Date;
  agingIntervalMs?: number;
  maximumAgeBoost?: number;
}): EntityCoreSchedulerSimulator;
