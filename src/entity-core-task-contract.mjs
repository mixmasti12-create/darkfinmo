import { normalizeTaskHandoffEnvelope } from "../shared/agent-handoff-contracts.mjs";

export const ENTITY_CORE_TASK_STATUS = Object.freeze([
  "created", "planned", "queued", "waiting_for_input", "waiting_for_approval",
  "running", "paused", "delegated", "blocked", "interrupted",
  "completed", "failed", "cancelled", "expired",
]);

export const ENTITY_CORE_TASK_SURFACES = Object.freeze([
  "entity_core_web", "agent_os_cloud", "android_device", "local_agent_os",
]);

export const ENTITY_CORE_AGENT_IDS = Object.freeze([
  "commander", "data-scout", "quant-strategist",
  "risk-auditor", "ux-intelligence", "evolution-agent",
]);

export const ENTITY_CORE_TASK_EVENT_TYPES = Object.freeze([
  "task_created", "task_planned", "task_queued", "task_claimed", "task_started",
  "task_progress", "task_paused", "task_resumed", "task_delegated",
  "task_waiting_for_input", "task_waiting_for_approval", "task_blocked",
  "task_interrupted", "task_completed", "task_failed", "task_cancelled",
  "task_expired", "checkpoint_saved", "evidence_linked", "queue_linked",
  "retry_scheduled",
]);

export const ENTITY_CORE_TASK_MAX_PLAN_BYTES = 32_768;
export const ENTITY_CORE_TASK_MAX_EVENT_BYTES = 2_048;
export const ENTITY_CORE_TASK_MAX_CHECKPOINT_BYTES = 8_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SURFACES = new Set(ENTITY_CORE_TASK_SURFACES);
const AGENTS = new Set(ENTITY_CORE_AGENT_IDS);
const STATUSES = new Set(ENTITY_CORE_TASK_STATUS);
const EVENTS = new Set(ENTITY_CORE_TASK_EVENT_TYPES);
const SENSITIVE_CREDENTIAL_VALUE = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|(?:[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,})/i;

const FORBIDDEN_JSON_KEYS = new Set([
  "password", "secret", "secrets", "api_key", "apikey", "access_token",
  "refresh_token", "authorization", "credentials", "private_key",
  "service_role", "shell", "command", "cmd", "run_command", "exec",
  "eval", "script", "file_write", "write_file", "repository_write",
  "deploy", "deployment", "merge", "commit", "trade", "trading",
  "order", "broker",
]);

const ALLOWED_TRANSITIONS = Object.freeze({
  created: ["planned", "queued", "waiting_for_input", "waiting_for_approval", "running", "blocked", "cancelled"],
  planned: ["queued", "waiting_for_input", "waiting_for_approval", "running", "blocked", "cancelled"],
  queued: ["running", "paused", "blocked", "cancelled", "expired", "failed"],
  waiting_for_input: ["planned", "running", "cancelled", "expired"],
  waiting_for_approval: ["planned", "queued", "delegated", "cancelled", "expired"],
  running: ["waiting_for_input", "waiting_for_approval", "paused", "delegated", "blocked", "interrupted", "completed", "failed", "cancelled"],
  paused: ["queued", "running", "cancelled", "expired", "failed"],
  delegated: ["running", "completed", "failed", "blocked", "cancelled"],
  blocked: ["planned", "queued", "running", "cancelled", "expired"],
  interrupted: ["planned", "queued", "running", "cancelled", "expired"],
  completed: [],
  failed: [],
  cancelled: [],
  expired: [],
});

function fail(field, message) {
  throw new TypeError(field + ": " + message);
}

function cleanText(value, field, max, optional = false) {
  if (optional && (value === null || value === undefined || value === "")) return null;
  if (typeof value !== "string") fail(field, "must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) fail(field, "must contain 1 to " + max + " characters.");
  return result;
}

function cleanSafeSummary(value) {
  const summary = cleanText(value, "summary", 500, true);
  if (summary !== null && SENSITIVE_CREDENTIAL_VALUE.test(summary)) {
    fail("summary", "contains a credential-like value.");
  }
  return summary;
}

function assertUuid(value, field) {
  if (typeof value !== "string" || !UUID.test(value)) fail(field, "must be a UUID.");
  return value.toLowerCase();
}

function normalizeJson(value, field, maxBytes, depth = 0) {
  if (depth > 6) fail(field, "exceeds the maximum JSON nesting depth.");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (SENSITIVE_CREDENTIAL_VALUE.test(value)) fail(field, "contains a credential-like value.");
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail(field, "contains a non-finite number.");
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) fail(field, "arrays are limited to 100 entries.");
    return value.map((item) => normalizeJson(item, field, maxBytes, depth + 1));
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    fail(field, "must contain plain JSON values only.");
  }
  const entries = Object.entries(value);
  if (entries.length > 80) fail(field, "objects are limited to 80 fields.");
  const result = {};
  for (const [key, item] of entries) {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[-\s]/g, "_").toLowerCase();
    if (FORBIDDEN_JSON_KEYS.has(normalizedKey)) fail(field, "contains a blocked credential or privileged-operation field.");
    result[key] = normalizeJson(item, field, maxBytes, depth + 1);
  }
  const encoded = JSON.stringify(result);
  if (new TextEncoder().encode(encoded).byteLength > maxBytes) fail(field, "exceeds the " + maxBytes + " byte limit.");
  return result;
}

export function normalizeEntityCoreTaskDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("task", "must be an object.");
  const clientTaskId = cleanText(input.clientTaskId, "clientTaskId", 120);
  const traceId = cleanText(input.traceId, "traceId", 120);
  const conversationId = cleanText(input.conversationId, "conversationId", 120, true);
  const sourceSurface = cleanText(input.sourceSurface, "sourceSurface", 40);
  if (!SURFACES.has(sourceSurface)) fail("sourceSurface", "is not a registered DarkFinMo surface.");
  const capabilityId = cleanText(input.capabilityId, "capabilityId", 120);
  if (!/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(capabilityId)) fail("capabilityId", "is not a valid capability identifier.");
  const objective = cleanText(input.objective, "objective", 500);
  if (SENSITIVE_CREDENTIAL_VALUE.test(objective)) fail("objective", "contains a credential-like value.");
  if (/(^|[^a-z0-9_])(shell|terminal|run\s+(a\s+)?command|execute\s+arbitrary\s+code|arbitrary\s+code\s+execution|production\s+deploy(ment)?|deploy\s+to\s+production|live[\s_-]+trad(?:e|ing)|paper[\s_-]+trad(?:e|ing)|place\s+(a\s+)?(live\s+)?(buy|sell)\s+order|broker\s+order|read\s+(?:api\s+)?secrets?)([^a-z0-9_]|$)/i.test(objective)) {
    fail("objective", "requests a prohibited operation or execution boundary.");
  }
  const idempotencyKey = assertUuid(input.idempotencyKey, "idempotencyKey");
  const executionPolicy = input.executionPolicy ?? "foreground_user_initiated";
  if (!["foreground_user_initiated", "manual_only"].includes(executionPolicy)) {
    fail("executionPolicy", "background execution is not enabled by this contract.");
  }
  if (!Array.isArray(input.assignedAgentIds) || input.assignedAgentIds.length < 1 || input.assignedAgentIds.length > 6) {
    fail("assignedAgentIds", "must contain between one and six registered agents.");
  }
  const assignedAgentIds = [...new Set(input.assignedAgentIds)];
  if (assignedAgentIds.some((agentId) => typeof agentId !== "string" || !AGENTS.has(agentId))) {
    fail("assignedAgentIds", "contains an unregistered agent.");
  }
  const plan = input.plan === undefined || input.plan === null
    ? null
    : normalizeJson(input.plan, "plan", ENTITY_CORE_TASK_MAX_PLAN_BYTES);
  if (plan !== null && (!plan || typeof plan !== "object" || Array.isArray(plan))) {
    fail("plan", "must be a JSON object.");
  }
  return Object.freeze({
    clientTaskId,
    traceId,
    conversationId,
    sourceSurface,
    capabilityId,
    objective,
    idempotencyKey,
    executionPolicy,
    assignedAgentIds,
    plan,
  });
}

export function normalizeEntityCoreTaskRecord(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("taskRecord", "must be an object.");
  const get = (camel, snake) => input[camel] ?? input[snake];
  const taskId = assertUuid(get("taskId", "task_id"), "taskId");
  const status = cleanText(input.status, "status", 32);
  if (!STATUSES.has(status)) fail("status", "is not a canonical Entity Core task status.");
  const version = get("version", "version");
  const eventSequence = get("eventSequence", "event_sequence");
  if (!Number.isSafeInteger(version) || version < 1) fail("version", "must be a positive safe integer.");
  if (!Number.isSafeInteger(eventSequence) || eventSequence < 1) fail("eventSequence", "must be a positive safe integer.");
  const sourceSurface = cleanText(get("sourceSurface", "source_surface"), "sourceSurface", 40);
  if (!SURFACES.has(sourceSurface)) fail("sourceSurface", "is not a registered DarkFinMo surface.");
  const executionPolicy = get("executionPolicy", "execution_policy");
  if (!["foreground_user_initiated", "manual_only", "background_authorized"].includes(executionPolicy)) {
    fail("executionPolicy", "is not a registered execution policy.");
  }
  return Object.freeze({
    taskId,
    clientTaskId: cleanText(get("clientTaskId", "client_task_id"), "clientTaskId", 120),
    traceId: cleanText(get("traceId", "trace_id"), "traceId", 120),
    conversationId: cleanText(get("conversationId", "conversation_id"), "conversationId", 120, true),
    sourceSurface,
    capabilityId: cleanText(get("capabilityId", "capability_id"), "capabilityId", 120),
    objective: cleanText(input.objective, "objective", 500),
    status,
    version,
    eventSequence,
    executionPolicy,
    summary: cleanSafeSummary(input.summary),
    createdAt: cleanText(get("createdAt", "created_at"), "createdAt", 40),
    updatedAt: cleanText(get("updatedAt", "updated_at"), "updatedAt", 40),
  });
}

export function createEntityCoreTaskHandoffEnvelope(input) {
  const task = normalizeEntityCoreTaskRecord(input);
  const sourceRuntime = task.sourceSurface === "android_device"
    ? "android-device"
    : task.sourceSurface === "agent_os_cloud" || task.sourceSurface === "local_agent_os"
      ? "node-agent-os"
      : "entity-core";
  const statusMap = {
    created: "requested",
    planned: "accepted",
    queued: "queued",
    waiting_for_input: "waiting",
    waiting_for_approval: "waiting",
    running: "running",
    paused: "blocked",
    delegated: "waiting",
    blocked: "blocked",
    interrupted: "waiting",
    completed: "completed",
    failed: "failed",
    cancelled: "cancelled",
    expired: "expired",
  };
  return normalizeTaskHandoffEnvelope({
    handoffId: "entity-core:" + task.taskId,
    sourceRuntime,
    targetRuntime: "entity-core",
    missionId: null,
    taskId: task.taskId,
    parentTaskId: null,
    requestingAgentId: null,
    assignedAgentId: null,
    taskType: task.capabilityId,
    capabilityId: task.capabilityId,
    status: statusMap[task.status],
    inputContractId: "entity-core." + task.capabilityId + ".task-input.v1",
    outputContractId: "entity-core." + task.capabilityId + ".task-result.v1",
    executionPolicy: task.executionPolicy,
    approvalGate: task.status === "waiting_for_approval" ? "commander-human-review" : "user-action",
    correlationId: task.traceId,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  });
}

export function validateEntityCoreTaskTransition(fromStatus, toStatus) {
  if (!STATUSES.has(fromStatus)) fail("fromStatus", "is not a canonical task status.");
  if (!STATUSES.has(toStatus)) fail("toStatus", "is not a canonical task status.");
  if (fromStatus === toStatus) return true;
  if (!ALLOWED_TRANSITIONS[fromStatus].includes(toStatus)) {
    fail("statusTransition", "cannot move from " + fromStatus + " to " + toStatus + ".");
  }
  return true;
}

export function normalizeEntityCoreTaskEvent(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("taskEvent", "must be an object.");
  const eventId = assertUuid(input.eventId ?? input.event_id, "eventId");
  const taskId = assertUuid(input.taskId ?? input.task_id, "taskId");
  const sequence = input.sequence;
  if (!Number.isSafeInteger(sequence) || sequence < 1) fail("sequence", "must be a positive safe integer.");
  const eventType = cleanText(input.eventType ?? input.event_type, "eventType", 40);
  if (!EVENTS.has(eventType)) fail("eventType", "is not a registered task event.");
  const sourceSurface = cleanText(input.sourceSurface ?? input.source_surface, "sourceSurface", 40);
  if (!SURFACES.has(sourceSurface)) fail("sourceSurface", "is not a registered DarkFinMo surface.");
  const actorType = cleanText(input.actorType ?? input.actor_type, "actorType", 16);
  if (!["user", "agent", "worker", "device", "system"].includes(actorType)) fail("actorType", "is not allowed.");
  const status = input.status ?? input.to_status ?? input.toStatus ?? null;
  if (status !== null && !STATUSES.has(status)) fail("status", "is not a canonical task status.");
  const fromStatus = input.fromStatus ?? input.from_status ?? null;
  if (fromStatus !== null && !STATUSES.has(fromStatus)) fail("fromStatus", "is not a canonical task status.");
  const details = normalizeJson(input.details ?? input.details_json ?? {}, "details", ENTITY_CORE_TASK_MAX_EVENT_BYTES);
  if (!details || typeof details !== "object" || Array.isArray(details)) fail("details", "must be an object.");
  return Object.freeze({
    eventId,
    taskId,
    sequence,
    eventType,
    fromStatus,
    status,
    sourceSurface,
    actorType,
    actorId: cleanText(input.actorId ?? input.actor_id, "actorId", 120, true),
    summary: cleanSafeSummary(input.summary),
    details,
    occurredAt: cleanText(input.occurredAt ?? input.created_at, "occurredAt", 40),
  });
}

export function normalizeEntityCoreTaskCheckpoint(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("checkpoint", "must be an object.");
  const taskId = assertUuid(input.taskId ?? input.task_id, "taskId");
  const sequence = input.sequence;
  if (!Number.isSafeInteger(sequence) || sequence < 1) fail("sequence", "must be a positive safe integer.");
  const agentId = cleanText(input.agentId ?? input.agent_id, "agentId", 40);
  if (!AGENTS.has(agentId)) fail("agentId", "is not a registered agent.");
  const stepId = cleanText(input.stepId ?? input.step_id, "stepId", 120);
  const phase = cleanText(input.phase, "phase", 16);
  if (!["started", "progress", "completed", "waiting", "failed"].includes(phase)) fail("phase", "is not allowed.");
  const progress = input.progress ?? 0;
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) fail("progress", "must be between 0 and 100.");
  const state = normalizeJson(input.state ?? input.state_json ?? {}, "state", ENTITY_CORE_TASK_MAX_CHECKPOINT_BYTES);
  if (!state || typeof state !== "object" || Array.isArray(state)) fail("state", "must be an object.");
  return Object.freeze({
    taskId,
    sequence,
    agentId,
    stepId,
    phase,
    progress,
    state,
    recordedAt: cleanText(input.recordedAt ?? input.created_at, "recordedAt", 40),
  });
}

export function isEntityCoreTaskTransitionAllowed(fromStatus, toStatus) {
  try {
    return validateEntityCoreTaskTransition(fromStatus, toStatus);
  } catch {
    return false;
  }
}
