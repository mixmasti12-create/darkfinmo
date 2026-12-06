import { createHash } from "node:crypto";
import {
  createEvidenceHandoffEnvelope,
  createModelInvocationEnvelope,
  createTaskHandoffEnvelope,
} from "../shared/agent-handoff-contract.mjs";

export const NODE_AGENT_OS_HANDOFF_INPUT_CONTRACT = "node-agent-os.task-input-json.v1";
export const NODE_AGENT_OS_MODEL_INPUT_CONTRACT = "node-agent-os.model-request.v1";
export const NODE_AGENT_OS_HANDOFF_PROVIDER = "node-agent-os-model-centre";

const TASK_HANDOFF_STATES = Object.freeze({
  created: "requested",
  planned: "requested",
  queued: "requested",
  running: "accepted",
  waiting_for_input: "waiting",
  waiting_for_approval: "waiting",
  waiting_children: "waiting",
  paused: "waiting",
  delegated: "accepted",
  blocked: "blocked",
  needs_review: "review_requested",
  interrupted: "blocked",
  completed: "completed",
  failed: "blocked",
  cancelled: "cancelled",
  expired: "cancelled",
});

const TASK_STATUSES = new Set(Object.keys(TASK_HANDOFF_STATES));
const SENSITIVE_QUERY_PARAMETER = /(?:token|secret|password|credential|authorization|api[_-]?key|signature|^sig$)/i;
const SENSITIVE_SOURCE_TEXT = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|(?:[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,})/i;

function boundedLimit(value, fallback = 100) {
  return Number.isInteger(value) ? Math.max(1, Math.min(200, value)) : fallback;
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

function sha256(value) {
  return "sha256:" + createHash("sha256").update(value).digest("hex");
}

function safePublicSourceUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048 || SENSITIVE_SOURCE_TEXT.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  if ([...url.searchParams.keys()].some(key => SENSITIVE_QUERY_PARAMETER.test(key))) return null;
  const normalized = url.toString();
  if (normalized.length > 2048 || SENSITIVE_SOURCE_TEXT.test(normalized)) return null;
  return normalized;
}

function taskHandoffState(task) {
  if (task.status === "completed") {
    if (task.verificationStatus === "passed") return "completed";
    if (task.verificationStatus === "failed") return "blocked";
    return "review_requested";
  }
  return TASK_HANDOFF_STATES[task.status];
}

function projectTask(task) {
  if (!task || typeof task !== "object") throw new TypeError("Node Agent OS task projection requires a task record.");
  if (!TASK_STATUSES.has(task.status)) {
    throw new TypeError("Node Agent OS task status cannot be projected safely: " + String(task.status));
  }
  if (typeof task.taskId !== "string" || typeof task.agentId !== "string"
    || typeof task.requestedByAgentId !== "string" || typeof task.createdAt !== "string"
    || typeof task.updatedAt !== "string") {
    throw new TypeError("Node Agent OS task is missing required source identity or timestamps.");
  }

  const input = task.input && typeof task.input === "object" && !Array.isArray(task.input)
    ? task.input
    : {};
  const envelope = {
    sourceRuntime: "node-agent-os",
    taskRef: { runtime: "node-agent-os", kind: "task", id: task.taskId },
    requesterAgentId: task.requestedByAgentId,
    assignedAgentIds: [task.agentId],
    taskType: task.taskType,
    inputContractId: NODE_AGENT_OS_HANDOFF_INPUT_CONTRACT,
    inputHash: sha256(stableJson(input)),
    status: task.status,
    handoffState: taskHandoffState(task),
    // The Node task record has no separate approval ledger; report this as
    // unknown rather than implying that an external approval is unnecessary.
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };

  if (typeof task.missionId === "string" && task.missionId) {
    envelope.missionRef = { runtime: "node-agent-os", kind: "mission", id: task.missionId };
  }
  if (typeof task.parentTaskId === "string" && task.parentTaskId) {
    envelope.parentTaskRef = { runtime: "node-agent-os", kind: "task", id: task.parentTaskId };
  }
  if (typeof task.leaseUntil === "string" && task.leaseUntil) {
    envelope.leaseExpiresAt = task.leaseUntil;
  }

  return createTaskHandoffEnvelope(envelope);
}

function projectEvidence(evidence) {
  if (!evidence || typeof evidence !== "object") {
    throw new TypeError("Node Agent OS evidence projection requires an evidence record.");
  }
  if (typeof evidence.factId !== "string" || typeof evidence.recordedByAgentId !== "string"
    || typeof evidence.retrievedAtUtc !== "string" || typeof evidence.contentSha256 !== "string") {
    throw new TypeError("Node Agent OS evidence is missing required source identity, hash or retrieval time.");
  }

  const publicUrl = safePublicSourceUrl(evidence.sourceLocation);
  const sourceRef = publicUrl
    ? { kind: "public_url", value: publicUrl }
    : { kind: "internal_record", value: "node-agent-os:evidence:" + evidence.factId };
  const freshness = evidence.freshness?.status === "fresh" || evidence.freshness?.status === "stale"
    ? evidence.freshness.status
    : "unknown";

  const envelope = {
    sourceRuntime: "node-agent-os",
    evidenceRef: { runtime: "node-agent-os", kind: "evidence", id: evidence.factId },
    sourceRef,
    ownerAgentId: evidence.recordedByAgentId,
    evidenceType: "agent_os_evidence_fact",
    contentHash: evidence.contentSha256,
    retrievedAtUtc: evidence.retrievedAtUtc,
    freshness,
    verificationState: "unverified",
  };
  if (typeof evidence.missionId === "string" && evidence.missionId) {
    envelope.missionRef = { runtime: "node-agent-os", kind: "mission", id: evidence.missionId };
  }
  if (typeof evidence.domain === "string" && evidence.domain) envelope.domain = evidence.domain;
  if (Number.isSafeInteger(evidence.ttlSeconds) && evidence.ttlSeconds > 0) {
    envelope.ttlSeconds = evidence.ttlSeconds;
  }
  if (typeof evidence.freshness?.expiresAt === "string") {
    envelope.expiresAtUtc = evidence.freshness.expiresAt;
  }

  return createEvidenceHandoffEnvelope(envelope);
}

function safeUsage(usage) {
  if (!usage || typeof usage !== "object" || Array.isArray(usage)) return undefined;
  const result = {};
  for (const key of ["promptTokens", "generatedTokens", "totalTokens"]) {
    if (Number.isSafeInteger(usage[key]) && usage[key] >= 0) result[key] = usage[key];
  }
  if (result.totalTokens === undefined
    && Number.isSafeInteger(result.promptTokens)
    && Number.isSafeInteger(result.generatedTokens)
    && Number.isSafeInteger(result.promptTokens + result.generatedTokens)) {
    result.totalTokens = result.promptTokens + result.generatedTokens;
  }
  return Object.keys(result).length ? result : undefined;
}

function projectModelInvocation(invocation) {
  if (!invocation || typeof invocation !== "object") {
    throw new TypeError("Node Agent OS model projection requires an invocation record.");
  }
  if (typeof invocation.runId !== "string" || typeof invocation.agentId !== "string"
    || typeof invocation.modelName !== "string" || typeof invocation.createdAt !== "string"
    || !["succeeded", "failed"].includes(invocation.status)) {
    throw new TypeError("Node Agent OS model invocation is missing required source identity or supported status.");
  }

  const envelope = {
    sourceRuntime: "node-agent-os",
    providerRuntime: "node-agent-os",
    invocationRef: { runtime: "node-agent-os", kind: "model-invocation", id: invocation.runId },
    agentId: invocation.agentId,
    providerId: NODE_AGENT_OS_HANDOFF_PROVIDER,
    providerKind: "local_agent_os",
    modelId: invocation.modelName,
    executionLocation: "node-local",
    inputContractId: NODE_AGENT_OS_MODEL_INPUT_CONTRACT,
    status: invocation.status,
    safetyDisposition: "not_evaluated",
    recordedAt: invocation.createdAt,
  };
  if (typeof invocation.outputHash === "string" && invocation.outputHash) {
    envelope.outputHash = invocation.outputHash;
  }
  const usage = safeUsage(invocation.usage);
  if (usage) envelope.usage = usage;
  if (invocation.status === "failed") envelope.errorCode = "model_invocation_failed";

  return createModelInvocationEnvelope(envelope);
}

/**
 * Projects Node Agent OS records into the shared metadata-only contracts.
 * Every method is read-only. Source content, task inputs, evidence text,
 * model errors, prompts, responses and private memory never leave this runtime.
 */
export function createNodeAgentOSHandoffAdapter(core) {
  if (!core || typeof core.listMissions !== "function"
    || typeof core.listEvidence !== "function"
    || typeof core.listModelInvocations !== "function") {
    throw new TypeError("Node Agent OS handoff adapter requires read-only mission, evidence and model-invocation readers.");
  }

  function listTaskHandoffs(input = {}) {
    const limit = boundedLimit(input.limit);
    const agentId = typeof input.agentId === "string" && input.agentId ? input.agentId : null;
    const missions = core.listMissions(100);
    const tasks = missions.flatMap(mission => Array.isArray(mission?.tasks) ? mission.tasks : [])
      .filter(task => !agentId || task.agentId === agentId)
      .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    return tasks.slice(0, limit).map(projectTask);
  }

  function listEvidenceHandoffs(input = {}) {
    const limit = boundedLimit(input.limit);
    const evidence = core.listEvidence(null, 200)
      .filter(item => !input.agentId || item.recordedByAgentId === input.agentId)
      .sort((a, b) => String(b.retrievedAtUtc ?? "").localeCompare(String(a.retrievedAtUtc ?? "")));
    return evidence.slice(0, limit).map(projectEvidence);
  }

  function listModelInvocationHandoffs(input = {}) {
    const limit = boundedLimit(input.limit);
    return core.listModelInvocations({ agentId: input.agentId, limit: 200 })
      .filter(item => !input.agentId || item.agentId === input.agentId)
      .slice(0, limit)
      .map(projectModelInvocation);
  }

  function listAll(input = {}) {
    return Object.freeze({
      tasks: listTaskHandoffs(input),
      evidence: listEvidenceHandoffs(input),
      modelInvocations: listModelInvocationHandoffs(input),
    });
  }

  return Object.freeze({
    listTaskHandoffs,
    listEvidenceHandoffs,
    listModelInvocationHandoffs,
    listAll,
  });
}

export const projectNodeAgentOSTaskHandoff = projectTask;
export const projectNodeAgentOSEvidenceHandoff = projectEvidence;
export const projectNodeAgentOSModelInvocationHandoff = projectModelInvocation;
