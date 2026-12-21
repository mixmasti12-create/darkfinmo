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

export interface EntityCoreSchedulerDurableTransaction {
  isolationLevel: "serializable";
  readTask(input: { ownerId: string; taskId: string }): Promise<unknown>;
  readTaskEvents(input: { ownerId: string; taskId: string }): Promise<readonly unknown[]>;
  insertTaskAndReserveIdempotency(input: unknown): Promise<unknown>;
  claimNextEligibleTask(input: unknown): Promise<unknown>;
  compareAndSetTaskAndAppendEvent(input: unknown): Promise<unknown>;
  appendCheckpointAndTransition(input: unknown): Promise<unknown>;
  completeTaskAndAppendEvidence(input: unknown): Promise<unknown>;
  cancelOwnerTaskAndAppendEvent(input: unknown): Promise<unknown>;
  readControlState(): Promise<unknown>;
  compareAndSetControlState(input: unknown): Promise<unknown>;
  listRecoverableTasks(input: unknown): Promise<readonly unknown[]>;
}

export interface EntityCoreSchedulerDurableAdapter {
  schema: "entity-core.scheduler-durable-adapter.v1";
  transaction<T>(
    callback: (transaction: EntityCoreSchedulerDurableTransaction) => Promise<T>,
    options: { isolationLevel: "serializable"; readOnly: false },
  ): Promise<T>;
}

export declare function assertEntityCoreSchedulerDurableAdapter<T extends EntityCoreSchedulerDurableAdapter>(
  adapter: T,
): T;
export declare function assertEntityCoreSchedulerDurableTransaction<T extends EntityCoreSchedulerDurableTransaction>(
  transaction: T,
): T;
export declare function withEntityCoreSchedulerDurableTransaction<T>(
  adapter: EntityCoreSchedulerDurableAdapter,
  operation: (transaction: EntityCoreSchedulerDurableTransaction) => Promise<T>,
): Promise<T>;
