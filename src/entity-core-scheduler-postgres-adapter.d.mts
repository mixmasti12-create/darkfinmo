import type {
  EntityCoreSchedulerDurableAdapter,
} from "./entity-core-scheduler-durable-adapter-contract.mjs";

export interface EntityCoreSchedulerPostgresQueryResult<Row extends Record<string, unknown> = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}

export interface EntityCoreSchedulerPostgresClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<EntityCoreSchedulerPostgresQueryResult<Row>>;
  release(): void;
}

export interface EntityCoreSchedulerPostgresPool {
  connect(): Promise<EntityCoreSchedulerPostgresClient>;
}

export interface EntityCoreSchedulerPostgresAdapterOptions {
  /** A server-only pool using a distinct restricted DB login registered as one scheduler principal. */
  pool: EntityCoreSchedulerPostgresPool;
  /** Must return the authenticated owner's UUID from a trusted server-side session verifier. */
  getOwnerId: () => string | Promise<string>;
  /** Injectable clock for deterministic lease/deadline conformance tests. */
  now?: () => Date;
}

/**
 * Creates the serializable, owner-scoped Neon/PostgreSQL adapter. The factory
 * starts no worker, poller, timer, recurring schedule or production execution.
 */
export declare function createEntityCoreSchedulerPostgresAdapter(
  options: EntityCoreSchedulerPostgresAdapterOptions,
): EntityCoreSchedulerDurableAdapter;
