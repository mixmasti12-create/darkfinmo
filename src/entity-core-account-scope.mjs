const ENTITY_CORE_ACCOUNT_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * undefined means account resolution has not completed, null means signed out,
 * and an empty string means the identity was invalid/unavailable.
 */
export function normalizeEntityCoreAccountScope(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return "";
  const normalized = value.trim().toLowerCase();
  return ENTITY_CORE_ACCOUNT_UUID_PATTERN.test(normalized) ? normalized : "";
}

export function matchesEntityCoreAccountScope(recordAccountId, accountId) {
  const owner = normalizeEntityCoreAccountScope(accountId);
  if (owner === undefined) return true;
  if (owner === "") return false;
  return normalizeEntityCoreAccountScope(recordAccountId ?? null) === owner;
}

export function filterEntityCoreAgentWorkspaces(workspaces, accountId) {
  const owner = normalizeEntityCoreAccountScope(accountId);
  if (owner === undefined || owner === "") return [];
  if (!Array.isArray(workspaces)) return [];
  return workspaces.filter((workspace) => workspace
    && typeof workspace === "object"
    && !Array.isArray(workspace)
    && normalizeEntityCoreAccountScope(workspace.accountId ?? null) === owner);
}

export function filterEntityCoreTasksByAccount(tasks, accountId) {
  const owner = normalizeEntityCoreAccountScope(accountId);
  if (owner === undefined || owner === "") return [];
  if (!Array.isArray(tasks)) return [];
  return tasks.filter((task) => task
    && typeof task === "object"
    && !Array.isArray(task)
    && normalizeEntityCoreAccountScope(task.canonicalAccountId ?? null) === owner);
}

export function filterEntityCoreTaskTraceByAccount(trace, tasks, accountId) {
  const visibleTasks = filterEntityCoreTasksByAccount(tasks, accountId);
  if (!Array.isArray(trace) || visibleTasks.length === 0) return [];
  const taskIds = new Set(visibleTasks.map((task) => task.taskId));
  return trace.filter((event) => event && typeof event === "object"
    && taskIds.has(event.taskId));
}
