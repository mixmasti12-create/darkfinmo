import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";

const RUNTIMES = new Set(["node-agent-os", "browser-agent-os", "entity-core"]);
const COMPLEXITIES = new Set(["routine", "standard", "complex"]);
const AGENTS = new Set([
  "commander", "data-scout", "quant-strategist",
  "risk-auditor", "ux-intelligence", "evolution-agent",
]);
// Task-model evidence is restricted to real task-correlated work units that
// the shared Business Capability Layer assigns to this runtime and role.
// Purpose-specific Evolution reviews have their own advisory invocation path,
// not the ordinary agent_task ledger. Browser Commander coordinates missions
// but does not claim Browser Agent OS specialist execution tasks.
const NON_TASK_MODEL_EVIDENCE_ROLES = Object.freeze({
  "node-agent-os": new Set(["evolution-agent"]),
  "browser-agent-os": new Set(["commander", "evolution-agent"]),
});

export function isModelEvidenceTaskAssignment(sourceRuntime, agentId, taskType) {
  if (sourceRuntime !== "node-agent-os" && sourceRuntime !== "browser-agent-os") return false;
  if (NON_TASK_MODEL_EVIDENCE_ROLES[sourceRuntime].has(agentId)) return false;
  try {
    const assignment = resolveBusinessCapabilityTaskAssignment({
      runtime: sourceRuntime,
      workUnitType: taskType,
      agentId,
    });
    return assignment.allowed === true && assignment.executionMode !== "advisory";
  } catch {
    return false;
  }
}
const PROVIDERS = new Set([
  "local_ollama", "local_llama_cpp", "browser_webllm",
  "local_agent_os", "browser-local", "local-companion", "other_local",
]);
const TERMINAL_TASKS = new Set(["completed", "failed", "cancelled", "expired"]);
const SETTLED_INVOCATIONS = new Set(["succeeded", "failed"]);
const DAY_MS = 86_400_000;

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function text(value, field, max = 180) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!cleaned || cleaned.length > max) throw new TypeError(field + " must contain 1 to " + max + " characters.");
  return cleaned;
}
function optionalText(value, field, max = 180) {
  return value === undefined || value === null || value === "" ? null : text(value, field, max);
}
function timestamp(value, field) {
  if (typeof value !== "string" && !(value instanceof Date)) throw new TypeError(field + " must be a valid timestamp.");
  const parsed = new Date(value).getTime();
  if (!Number.isFinite(parsed)) throw new TypeError(field + " must be a valid timestamp.");
  return new Date(parsed).toISOString();
}

/** Only the authoritative task can supply complexity; missing or invalid values stay unclassified. */
export function normalizeModelTaskComplexity(value) {
  return typeof value === "string" && COMPLEXITIES.has(value.trim()) ? value.trim() : "unclassified";
}

function taskProfile(sourceRuntime, task, agentId) {
  if (sourceRuntime === "entity-core") {
    const capabilityId = text(task.capabilityId, "Entity Core capability ID", 120);
    if (!/^[a-z0-9][a-z0-9._:-]*$/i.test(capabilityId)) {
      throw new TypeError("Entity Core capability ID contains unsupported characters.");
    }
    return "entity-core-capability:" + capabilityId;
  }
  const taskType = text(task.taskType, "Agent OS task type", 80);
  if (!isModelEvidenceTaskAssignment(sourceRuntime, agentId, taskType)) {
    throw new TypeError("Task type is not registered as an accountable task-model-evidence work unit for this role and runtime.");
  }
  return "agent-task:" + taskType;
}

/**
 * Build a privacy-minimized record from one task and one settled invocation.
 * The caller must first resolve the task from the same runtime's authoritative store.
 */
export function createModelEvidenceProjection(input = {}) {
  const sourceRuntime = input.sourceRuntime;
  if (!RUNTIMES.has(sourceRuntime)) throw new TypeError("Model evidence source runtime is not registered.");
  const task = record(input.task);
  const invocation = record(input.invocation);
  if (!task || !invocation) throw new TypeError("Model evidence requires task and invocation records.");
  if (invocation.sourceRuntime != null && invocation.sourceRuntime !== sourceRuntime) {
    throw new TypeError("Invocation source runtime does not match the task owner runtime.");
  }

  const taskId = text(task.taskId, "Task ID", 240);
  const agentId = text(invocation.agentId, "Invocation agent ID", 80);
  if (!AGENTS.has(agentId)) throw new TypeError("Invocation agent ID is not a canonical DarkFinMo role.");
  const owners = [];
  if (typeof task.agentId === "string") owners.push(task.agentId);
  if (Array.isArray(task.assignedAgentIds)) {
    for (const value of task.assignedAgentIds) if (typeof value === "string") owners.push(value);
  }
  if (!owners.includes(agentId)) throw new TypeError("Invocation agent does not own or hold an assignment for the authoritative task.");
  const taskStatus = text(task.status, "Task status", 40);
  if (!TERMINAL_TASKS.has(taskStatus)) {
    throw new TypeError("Model evidence requires a terminal task status.");
  }

  const sourceTaskId = text(invocation.sourceTaskId ?? invocation.taskId, "Invocation source task ID", 240);
  if (sourceTaskId !== taskId) throw new TypeError("Invocation task reference does not match the authoritative task.");
  const invocationId = text(invocation.invocationId ?? invocation.runId ?? invocation.run_id, "Invocation ID", 240);
  const status = text(invocation.status, "Invocation status", 40);
  if (!SETTLED_INVOCATIONS.has(status)) throw new TypeError("Only settled succeeded or failed model invocations can enter evidence.");
  if (typeof invocation.durationMs !== "number" || !Number.isFinite(invocation.durationMs) || invocation.durationMs < 0) {
    throw new TypeError("Model evidence requires a finite measured invocation duration.");
  }

  const providerId = text(invocation.providerId ?? invocation.provider_id, "Provider ID", 96);
  if (!/^[a-z][a-z0-9.-]*[a-z0-9]$/i.test(providerId)) throw new TypeError("Provider ID contains unsupported characters.");
  const providerKind = text(invocation.providerKind ?? invocation.provider_kind, "Provider kind", 40);
  if (!PROVIDERS.has(providerKind)) throw new TypeError("Provider kind is not registered.");
  const modelId = text(invocation.modelId ?? invocation.modelName ?? invocation.model_name, "Model ID", 180);
  const recordedAt = timestamp(invocation.recordedAt ?? invocation.createdAt, "Invocation timestamp");
  const sourceRunId = optionalText(invocation.sourceRunId ?? invocation.runId, "Source run ID", 240);
  const sourceStepId = optionalText(invocation.sourceStepId ?? invocation.stepId, "Source step ID", 240);
  const artifactIdentity = invocation.artifactIdentityVerified === true
    ? optionalText(invocation.artifactIdentity, "Verified artifact identity", 256)
    : null;

  return Object.freeze({
    contractVersion: 1,
    sourceRuntime,
    agentId,
    providerId,
    providerKind,
    modelId,
    ...(artifactIdentity ? { artifactIdentity } : {}),
    invocationId,
    sourceTaskId: taskId,
    ...(sourceRunId ? { sourceRunId } : {}),
    ...(sourceStepId ? { sourceStepId } : {}),
    taskProfileId: taskProfile(sourceRuntime, task, agentId),
    taskStatus,
    complexity: normalizeModelTaskComplexity(task.complexity),
    status,
    durationMs: invocation.durationMs,
    recordedAt,
  });
}

/** Unclassified evidence cannot produce a workload-specific cohort. */
export function createModelEvidenceCohortKey(value) {
  const row = record(value);
  if (!row || row.contractVersion !== 1 || !RUNTIMES.has(row.sourceRuntime)
    || !AGENTS.has(row.agentId) || !COMPLEXITIES.has(row.complexity)
    || !TERMINAL_TASKS.has(row.taskStatus)
    || !SETTLED_INVOCATIONS.has(row.status)
    || typeof row.durationMs !== "number" || !Number.isFinite(row.durationMs) || row.durationMs < 0
    || typeof row.invocationId !== "string" || !row.invocationId.trim()
    || typeof row.recordedAt !== "string" || !Number.isFinite(Date.parse(row.recordedAt))
    || !PROVIDERS.has(row.providerKind)) return null;
  if ([row.providerId, row.modelId, row.sourceTaskId, row.taskProfileId]
    .some((item) => typeof item !== "string" || !item.trim())) return null;
  if (!/^[a-z][a-z0-9.-]*[a-z0-9]$/i.test(row.providerId)) return null;

  if (row.sourceRuntime === "entity-core") {
    const capabilityId = row.taskProfileId.startsWith("entity-core-capability:")
      ? row.taskProfileId.slice("entity-core-capability:".length) : "";
    if (!/^[a-z0-9][a-z0-9._:-]*$/i.test(capabilityId)) return null;
  } else {
    const taskType = row.taskProfileId.startsWith("agent-task:")
      ? row.taskProfileId.slice("agent-task:".length) : "";
    if (!isModelEvidenceTaskAssignment(row.sourceRuntime, row.agentId, taskType)) return null;
  }

  return JSON.stringify([
    row.sourceRuntime, row.agentId, row.taskProfileId,
    row.complexity, row.providerId, row.modelId,
  ]);
}

/**
 * Group only fresh, classified, source-owned evidence. Exact replays count once;
 * conflicting reuse of an invocation ID discards that identity entirely.
 */
export function groupModelEvidenceByCohort(values, options = {}) {
  if (!Array.isArray(values)) throw new TypeError("Model evidence records must be an array.");
  const now = new Date(options.now ?? Date.now()).getTime();
  if (!Number.isFinite(now)) throw new TypeError("Cohort reference time must be valid.");
  const maxAgeDays = options.maxAgeDays ?? 30;
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > 365) {
    throw new TypeError("Evidence freshness must be an integer from 1 to 365 days.");
  }

  const identities = new Map();
  for (const value of values) {
    const row = record(value);
    const key = createModelEvidenceCohortKey(row);
    if (!key || typeof row.invocationId !== "string" || !row.invocationId.trim()) continue;
    const identity = row.sourceRuntime + "\u0000" + row.invocationId;
    const signature = JSON.stringify([
      key, row.sourceTaskId, row.taskStatus, row.status, row.durationMs, row.recordedAt,
      row.sourceRunId ?? null, row.sourceStepId ?? null, row.artifactIdentity ?? null,
    ]);
    const prior = identities.get(identity);
    if (!prior) identities.set(identity, { row, key, signature, conflict: false });
    else if (prior.signature !== signature) prior.conflict = true;
  }

  const groups = new Map();
  for (const item of identities.values()) {
    if (item.conflict) continue;
    const at = new Date(item.row.recordedAt).getTime();
    if (!Number.isFinite(at) || at > now || now - at > maxAgeDays * DAY_MS) continue;
    const rows = groups.get(item.key) ?? [];
    rows.push(item.row);
    groups.set(item.key, rows);
  }

  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([cohortKey, rows]) => ({
    cohortKey,
    records: rows.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.invocationId.localeCompare(b.invocationId)),
  }));
}
