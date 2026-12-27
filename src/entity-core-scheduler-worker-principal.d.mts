export interface EntityCoreSchedulerWorkerPrincipal {
  principalId: string;
  loginRole: string;
  agentId: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
}

export interface EntityCoreSchedulerIdentityClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
}

/** Resolve one active worker identity from PostgreSQL session_user and the protected principal registry. */
export declare function readEntityCoreSchedulerWorkerPrincipal(
  client: EntityCoreSchedulerIdentityClient,
): Promise<Readonly<EntityCoreSchedulerWorkerPrincipal>>;
