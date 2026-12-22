import type {
  EntityCoreScheduledWorkEnvelope,
  EntityCoreScheduledWorkRecord,
  EntityCoreSchedulerLease,
  EntityCoreSchedulerState,
} from "./entity-core-scheduler-simulator.mjs";

export declare const ENTITY_CORE_SCHEDULER_DURABLE_ADAPTER_SCHEMA:
  "entity-core.scheduler-durable-adapter.v1";

export declare const ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_METHODS: readonly string[];
export declare const ENTITY_CORE_SCHEDULER_DURABLE_ATOMICITY_REQUIREMENTS: readonly {
  operation: string;
  atomicWrites: readonly string[];
  invariant: string;
}[];
export declare const ENTITY_CORE_SCHEDULER_DURABLE_TRANSACTION_INVARIANTS: readonly string[];

export declare class EntityCoreSchedulerDurableAdapterContractError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export interface EntityCoreSchedulerDurableTaskScope {
  ownerId: string;
  taskId: string;
}

export interface EntityCoreSchedulerDurableTaskEvent {
  eventId: string;
  ownerId: string;
  taskId: string;
  sequence: number;
  taskVersion: number;
  eventType: string;
  occurredAt: string;
  payloadDigest: string;
}

export interface EntityCoreSchedulerDurableFence extends EntityCoreSchedulerDurableTaskScope {
  expectedTaskVersion: number;
  expectedState: EntityCoreSchedulerState;
  leaseId: string;
  fencingToken: number;
  cancellationEpoch: number;
  controlEpoch: number;
  deadlineAt: string;
}

export interface EntityCoreSchedulerDurableMutationResult {
  outcome: "applied" | "conflict" | "not_found" | "already_terminal";
  record?: Readonly<EntityCoreScheduledWorkRecord> | null;
  currentTaskVersion?: number;
}

export interface EntityCoreSchedulerRiskReviewTaskAttestation {
  status: "passed";
  reviewerAgentId: "risk-auditor";
  reviewedTaskId: string;
  reviewedDeliverableDigest: string;
  reviewId: string;
}

export interface EntityCoreSchedulerRiskReviewTaskReference {
  status: "completed";
  riskReviewTaskId: string;
}

export interface EntityCoreSchedulerEnqueueCommand {
  envelope: EntityCoreScheduledWorkEnvelope;
  now: string;
  initialEvent: EntityCoreSchedulerDurableTaskEvent;
}

export interface EntityCoreSchedulerClaimCommand {
  /** Short-lived signed credential; verified by the trusted database adapter. */
  workerCredential: string;
  now: string;
  leaseDurationMs: number;
  expectedControlEpoch: number;
}

export interface EntityCoreSchedulerVerifiedWorkerPrincipal {
  workerId: string;
  keyId: string;
  credentialId: string;
  credentialVersion: number;
  authorizedAgentIds: readonly string[];
  authenticatedAt: string;
  expiresAt: string;
}

export interface EntityCoreSchedulerCompareAndSetCommand {
  fence: EntityCoreSchedulerDurableFence;
  nextState: EntityCoreSchedulerState;
  patch: Readonly<Record<string, unknown>>;
  event: EntityCoreSchedulerDurableTaskEvent;
}

export interface EntityCoreSchedulerCheckpointCommand {
  fence: EntityCoreSchedulerDurableFence;
  checkpointRef: string;
  checkpointDigest: string;
  checkpointVersion: number;
  event: EntityCoreSchedulerDurableTaskEvent;
}

export interface EntityCoreSchedulerCompletionCommand {
  fence: EntityCoreSchedulerDurableFence;
  deliverableDigest: string;
  evidenceRefs: readonly string[];
  requiresRiskReview: boolean;
  riskReviewTaskId?: string;
  riskReviewAttestation?: EntityCoreSchedulerRiskReviewTaskAttestation;
  event: EntityCoreSchedulerDurableTaskEvent;
}

export interface EntityCoreSchedulerCancellationCommand extends EntityCoreSchedulerDurableTaskScope {
  reason: string;
  now: string;
  event: EntityCoreSchedulerDurableTaskEvent;
}

export interface EntityCoreSchedulerControlState {
  controlEpoch: number;
  paused: boolean;
  stopped: boolean;
}

export interface EntityCoreSchedulerControlCommand {
  expectedControlEpoch: number;
  nextState: Omit<EntityCoreSchedulerControlState, "controlEpoch">;
  event: Omit<EntityCoreSchedulerDurableTaskEvent, "ownerId" | "taskId">;
}

export interface EntityCoreSchedulerRecoveryQuery {
  ownerId: string;
  now: string;
  limit: number;
  afterTaskId?: string | null;
}

export interface EntityCoreSchedulerDurableTransaction {
  isolationLevel: "serializable";
  readOnly: boolean;
  readTask(scope: EntityCoreSchedulerDurableTaskScope): Promise<Readonly<EntityCoreScheduledWorkRecord> | null>;
  readTaskEvents(scope: EntityCoreSchedulerDurableTaskScope): Promise<readonly EntityCoreSchedulerDurableTaskEvent[]>;
  insertTaskAndReserveIdempotency(command: EntityCoreSchedulerEnqueueCommand): Promise<EntityCoreSchedulerDurableMutationResult>;
  claimNextEligibleTask(command: EntityCoreSchedulerClaimCommand): Promise<Readonly<{
    record: Readonly<EntityCoreScheduledWorkRecord>;
    lease: Readonly<EntityCoreSchedulerLease>;
    workerPrincipal: Readonly<EntityCoreSchedulerVerifiedWorkerPrincipal>;
  }> | null>;
  compareAndSetTaskAndAppendEvent(command: EntityCoreSchedulerCompareAndSetCommand): Promise<EntityCoreSchedulerDurableMutationResult>;
  appendCheckpointAndTransition(command: EntityCoreSchedulerCheckpointCommand): Promise<EntityCoreSchedulerDurableMutationResult>;
  completeTaskAndAppendEvidence(command: EntityCoreSchedulerCompletionCommand): Promise<EntityCoreSchedulerDurableMutationResult>;
  cancelOwnerTaskAndAppendEvent(command: EntityCoreSchedulerCancellationCommand): Promise<EntityCoreSchedulerDurableMutationResult>;
  readControlState(): Promise<Readonly<EntityCoreSchedulerControlState>>;
  compareAndSetControlState(command: EntityCoreSchedulerControlCommand): Promise<Readonly<EntityCoreSchedulerControlState> | null>;
  listRecoverableTasks(query: EntityCoreSchedulerRecoveryQuery): Promise<readonly Readonly<EntityCoreScheduledWorkRecord>[]>;
}

export interface EntityCoreSchedulerDurableReadTransaction {
  isolationLevel: "serializable";
  readOnly: true;
  readTask(scope: EntityCoreSchedulerDurableTaskScope): Promise<Readonly<EntityCoreScheduledWorkRecord> | null>;
  readTaskEvents(scope: EntityCoreSchedulerDurableTaskScope): Promise<readonly EntityCoreSchedulerDurableTaskEvent[]>;
  readControlState(): Promise<Readonly<EntityCoreSchedulerControlState>>;
  listRecoverableTasks(query: EntityCoreSchedulerRecoveryQuery): Promise<readonly Readonly<EntityCoreScheduledWorkRecord>[]>;
}

export interface EntityCoreSchedulerDurableAdapter {
  schema: "entity-core.scheduler-durable-adapter.v1";
  transaction<T>(
    callback: (transaction: EntityCoreSchedulerDurableTransaction) => Promise<T>,
    options: { isolationLevel: "serializable"; readOnly: boolean },
  ): Promise<T>;
}

export declare function assertEntityCoreSchedulerDurableAdapter<T extends EntityCoreSchedulerDurableAdapter>(
  adapter: T,
): T;
export declare function assertEntityCoreSchedulerDurableTransaction<T extends EntityCoreSchedulerDurableTransaction>(
  transaction: T,
): T;
export declare function assertEntityCoreSchedulerDurableReadTransaction(
  transaction: EntityCoreSchedulerDurableTransaction,
): EntityCoreSchedulerDurableReadTransaction;
export declare function withEntityCoreSchedulerDurableTransaction<T>(
  adapter: EntityCoreSchedulerDurableAdapter,
  operation: (transaction: EntityCoreSchedulerDurableTransaction) => Promise<T>,
): Promise<T>;
export declare function withEntityCoreSchedulerDurableReadTransaction<T>(
  adapter: EntityCoreSchedulerDurableAdapter,
  operation: (transaction: EntityCoreSchedulerDurableReadTransaction) => Promise<T>,
): Promise<T>;
