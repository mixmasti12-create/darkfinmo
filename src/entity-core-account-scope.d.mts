export type EntityCoreAccountScope = string | null | undefined;

export function normalizeEntityCoreAccountScope(value: unknown): EntityCoreAccountScope | "";
export function matchesEntityCoreAccountScope(recordAccountId: unknown, accountId: EntityCoreAccountScope): boolean;
export function filterEntityCoreAgentWorkspaces<T extends { accountId?: string | null }>(
  workspaces: readonly T[] | null | undefined,
  accountId: EntityCoreAccountScope,
): T[];
export function filterEntityCoreTasksByAccount<T extends { canonicalAccountId?: string | null }>(
  tasks: readonly T[] | null | undefined,
  accountId: EntityCoreAccountScope,
): T[];
export function filterEntityCoreTaskTraceByAccount<
  T extends { taskId: string },
  U extends { taskId: string; canonicalAccountId?: string | null },
>(
  trace: readonly T[] | null | undefined,
  tasks: readonly U[] | null | undefined,
  accountId: EntityCoreAccountScope,
): T[];
