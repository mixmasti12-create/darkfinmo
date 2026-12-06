import {
  createEvidenceHandoffEnvelope,
  createTaskHandoffEnvelope,
} from "../shared/agent-handoff-contract.mjs";

export const ENTITY_CORE_HANDOFF_PROJECTION_VERSION = 1;
export const ENTITY_CORE_TASK_INPUT_CONTRACT_ID = "entity-core.user-request.v1";

const AGENT_IDS = new Set([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);
const TASK_HANDOFF_STATES = Object.freeze({
  created: "requested",
  running: "accepted",
  "waiting-for-input": "waiting",
  "waiting-for-approval": "waiting",
  delegated: "accepted",
  completed: "review_requested",
  failed: "blocked",
  interrupted: "blocked",
});
const TASK_STATUSES = new Set(Object.keys(TASK_HANDOFF_STATES));
const APPROVAL_GATES = new Map([
  ["user-action", "user-action"],
  ["commander-human-review", "commander-human-review"],
  ["local-model-opt-in", "model-opt-in"],
]);
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const SENSITIVE_QUERY_PARAMETER = /(?:token|secret|password|credential|authorization|api[_-]?key|signature|^sig$)/i;
const SENSITIVE_SOURCE_TEXT = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|(?:[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,})/i;

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function boundedLimit(value, fallback, maximum) {
  return Number.isInteger(value) ? Math.max(1, Math.min(maximum, value)) : fallback;
}

function requiredText(value, field, maximum = 240) {
  if (typeof value !== "string") fail("invalid_source_record", field + " is missing.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > maximum || SENSITIVE_SOURCE_TEXT.test(result)) {
    fail("invalid_source_record", field + " is empty, too long or unsafe.");
  }
  return result;
}

function fail(code, message) {
  throw Object.assign(new TypeError(message), { code });
}

function sourceTimestamp(value) {
  if (typeof value !== "string" || !ISO_TIMESTAMP.test(value) || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function timestampFromContent(content, label) {
  if (typeof content !== "string" || content.length > 24_000) return null;
  const prefix = label + ":";
  const line = content.split(/\r?\n/).find((item) => item.trimStart().startsWith(prefix));
  return line ? sourceTimestamp(line.trimStart().slice(prefix.length).trim()) : null;
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256(value, field = "source content") {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    fail("crypto_unavailable", "Web Crypto is required to hash " + field + ".");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safePublicSourceUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048 || SENSITIVE_SOURCE_TEXT.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  if ([...url.searchParams.keys()].some((key) => SENSITIVE_QUERY_PARAMETER.test(key))) return null;
  const normalized = url.toString();
  if (normalized.length > 2048 || SENSITIVE_SOURCE_TEXT.test(normalized)) return null;
  return normalized;
}

function selectedAgents(task) {
  const plan = isPlainObject(task.executionPlan) ? task.executionPlan : {};
  const candidates = Array.isArray(plan.selectedAgentIds) && plan.selectedAgentIds.length
    ? plan.selectedAgentIds
    : (Array.isArray(plan.steps) ? plan.steps.map((step) => isPlainObject(step) ? step.agentId : null) : []);
  const result = [...new Set(candidates.filter((agentId) => typeof agentId === "string" && AGENT_IDS.has(agentId)))];
  const registeredCandidates = [...new Set(candidates.filter((agentId) => typeof agentId === "string"))];
  if (!result.length || result.length !== registeredCandidates.length) {
    fail("missing_or_invalid_assignees", "Entity Core task does not contain a complete registered assignee list.");
  }
  return result;
}

async function projectTask(task) {
  if (!isPlainObject(task)) fail("invalid_source_record", "Entity Core task is not an object.");
  if (!TASK_STATUSES.has(task.status)) fail("unsupported_source_status", "Entity Core task status is unsupported.");
  const taskId = requiredText(task.taskId, "taskId", 160);
  const createdAt = sourceTimestamp(task.createdAt);
  const updatedAt = sourceTimestamp(task.updatedAt);
  if (!createdAt || !updatedAt) fail("invalid_source_timestamp", "Entity Core task timestamps are not timezone-qualified.");
  const capabilityId = requiredText(task.capabilityId, "capabilityId", 140);
  const query = requiredText(task.query, "query", 500);
  const assignedAgentIds = selectedAgents(task);
  const plan = isPlainObject(task.executionPlan) ? task.executionPlan : {};
  const approvalGate = APPROVAL_GATES.get(plan.approvalGate) ?? "not_recorded";
  const approvalState = approvalGate === "not_recorded"
    ? "unknown"
    : task.status === "waiting-for-approval" ? "pending" : "unknown";

  const input = {
    sourceRuntime: "entity-core",
    taskRef: { runtime: "entity-core", kind: "task", id: taskId },
    requesterKind: "user",
    assignedAgentIds,
    capabilityId,
    inputContractId: ENTITY_CORE_TASK_INPUT_CONTRACT_ID,
    inputHash: await sha256(stableJson({ query }), "Entity Core task input"),
    status: task.status.replaceAll("-", "_"),
    handoffState: TASK_HANDOFF_STATES[task.status],
    approvalGate,
    approvalState,
    createdAt,
    updatedAt,
  };

  return createTaskHandoffEnvelope(input);
}

function buildMemoryLinks(tasks) {
  const links = new Map();
  for (const task of tasks) {
    if (!isPlainObject(task) || typeof task.taskId !== "string") continue;
    const ids = new Set(Array.isArray(task.evidenceMemoryIds) ? task.evidenceMemoryIds : []);
    for (const checkpoint of Array.isArray(task.capabilityCheckpoints) ? task.capabilityCheckpoints : []) {
      if (!isPlainObject(checkpoint) || !Array.isArray(checkpoint.evidenceMemoryIds)) continue;
      for (const id of checkpoint.evidenceMemoryIds) {
        if (typeof id === "string" && id) ids.add(id);
      }
    }
    for (const memoryId of ids) {
      const rows = links.get(memoryId) ?? [];
      rows.push(task);
      links.set(memoryId, rows);
    }
  }
  return links;
}

function evidenceOwner(task, memoryId) {
  const checkpoints = Array.isArray(task.capabilityCheckpoints) ? task.capabilityCheckpoints : [];
  const owners = [...new Set(checkpoints
    .filter((checkpoint) => isPlainObject(checkpoint)
      && checkpoint.status === "completed"
      && Array.isArray(checkpoint.evidenceMemoryIds)
      && checkpoint.evidenceMemoryIds.includes(memoryId)
      && typeof checkpoint.agentId === "string"
      && AGENT_IDS.has(checkpoint.agentId))
    .map((checkpoint) => checkpoint.agentId))];
  // Data Scout is the source-collection owner. Risk Auditor may reference the
  // same memory while checking provenance, but that does not transfer ownership.
  if (owners.includes("data-scout")) return "data-scout";
  fail("ambiguous_evidence_owner", "Entity Core cannot establish a Data Scout source-collection checkpoint for this evidence.");
}

async function projectEvidence(memory, task) {
  if (!isPlainObject(memory) || memory.kind !== "research" || memory.verification !== "unverified-source") {
    fail("unsupported_evidence_record", "Entity Core memory is not an unverified public research source.");
  }
  const memoryId = requiredText(memory.id, "memoryId", 160);
  const sourceUrl = safePublicSourceUrl(memory.sourceUrl);
  const sourceRef = sourceUrl
    ? { kind: "public_url", value: sourceUrl }
    : { kind: "internal_record", value: "entity-core:memory:" + memoryId };
  const retrievedAtUtc = timestampFromContent(memory.content, "Search retrieved");
  if (!retrievedAtUtc) {
    fail("missing_retrieval_timestamp", "Entity Core research memory does not retain a structured retrieval timestamp.");
  }
  // Preserve line boundaries for explicit timestamp extraction. Sanitize only
  // for validation; raw source content is hashed and never placed in the envelope.
  const content = memory.content;
  if (typeof content !== "string" || !content.trim() || content.length > 24_000
    || SENSITIVE_SOURCE_TEXT.test(content)) {
    fail("invalid_source_record", "Entity Core research memory content is empty, too long or unsafe.");
  }
  const contentHash = await sha256(content, "Entity Core research memory");
  const ownerAgentId = evidenceOwner(task, memoryId);
  const envelope = {
    sourceRuntime: "entity-core",
    evidenceRef: { runtime: "entity-core", kind: "evidence", id: memoryId },
    taskRef: { runtime: "entity-core", kind: "task", id: requiredText(task.taskId, "taskId", 160) },
    sourceRef,
    ownerAgentId,
    evidenceType: "entity-core-research-memory",
    domain: requiredText(task.domain, "task domain", 60),
    contentHash,
    retrievedAtUtc,
    freshness: "unknown",
    verificationState: "unverified",
  };

  const publisher = typeof memory.source === "string" ? memory.source.trim() : "";
  if (publisher && publisher.length <= 180 && !SENSITIVE_SOURCE_TEXT.test(publisher)) {
    envelope.publisher = publisher;
  }
  const publishedAtUtc = timestampFromContent(content, "Search publication");
  if (publishedAtUtc) envelope.publishedAtUtc = publishedAtUtc;

  return createEvidenceHandoffEnvelope(envelope);
}

function projectRows(rows, idField, projector) {
  return Promise.all(rows.map(async (row) => {
    try {
      return { value: await projector(row), skipped: null };
    } catch (error) {
      return {
        value: null,
        skipped: Object.freeze({
          sourceRef: isPlainObject(row) && typeof row[idField] === "string" ? row[idField] : null,
          reasonCode: error && typeof error.code === "string" ? error.code : "contract_validation_failed",
        }),
      };
    }
  })).then((results) => ({
    projected: Object.freeze(results.flatMap((result) => result.value ? [result.value] : [])),
    skipped: Object.freeze(results.flatMap((result) => result.skipped ? [result.skipped] : [])),
  }));
}

/**
 * Read-only projection of Entity Core's local browser state into the shared
 * handoff contracts. This deliberately reads only tasks, shared research
 * memories and task capability checkpoints. It never reads private agent
 * memories, private workspaces, model prompts/responses or aggregate model usage.
 */
export function createEntityCoreHandoffProjection(options = {}) {
  const loadState = options.loadState;
  if (typeof loadState !== "function") {
    throw new TypeError("Entity Core handoff projection requires a read-only EntityState loader.");
  }
  const now = options.now ?? (() => new Date());
  if (typeof now !== "function") throw new TypeError("Entity Core projection clock must be a function.");

  async function project(input = {}) {
    const taskLimit = boundedLimit(input.taskLimit, 100, 200);
    const evidenceLimit = boundedLimit(input.evidenceLimit, 100, 200);
    const state = await loadState();
    if (!isPlainObject(state) || state.schemaVersion !== 1 || state.entityId !== "darkfinmo-autonomous-entity") {
      return emptyProjection(checkedNow(now));
    }

    const allTasks = Array.isArray(state.tasks) ? state.tasks : [];
    const taskRows = allTasks.slice(0, taskLimit);
    const tasks = await projectRows(taskRows, "taskId", projectTask);

    const memories = Array.isArray(state.memories) ? state.memories : [];
    const memoryLinks = buildMemoryLinks(allTasks);
    const linkedMemories = memories.filter((memory) =>
      isPlainObject(memory) && typeof memory.id === "string" && memoryLinks.has(memory.id)
    );
    const evidenceRows = linkedMemories.slice(0, evidenceLimit);
    const evidence = await projectRows(evidenceRows, "id", async (memory) => {
      const links = memoryLinks.get(memory.id) ?? [];
      if (links.length !== 1) {
        fail("ambiguous_task_linkage", "Entity Core research memory is linked to more than one task.");
      }
      return projectEvidence(memory, links[0]);
    });

    return Object.freeze({
      projectionVersion: ENTITY_CORE_HANDOFF_PROJECTION_VERSION,
      sourceRuntime: "entity-core",
      sourceScope: "browser-local",
      generatedAt: checkedNow(now),
      readOnly: true,
      tasks: tasks.projected,
      evidence: evidence.projected,
      // Entity Core currently has no durable per-invocation writer. Do not
      // mistake aggregate modelUsage or a delegated Node invocation for a local run.
      modelInvocations: Object.freeze([]),
      skipped: Object.freeze({
        tasks: tasks.skipped,
        evidence: evidence.skipped,
      }),
      summary: Object.freeze({
        tasks: Object.freeze({
          sourceRows: allTasks.length,
          examinedRows: taskRows.length,
          projected: tasks.projected.length,
          skipped: tasks.skipped.length,
          omittedByLimit: Math.max(0, allTasks.length - taskRows.length),
        }),
        evidence: Object.freeze({
          sourceRows: linkedMemories.length,
          examinedRows: evidenceRows.length,
          projected: evidence.projected.length,
          skipped: evidence.skipped.length,
          omittedByLimit: Math.max(0, linkedMemories.length - evidenceRows.length),
        }),
        modelInvocations: Object.freeze({ sourceRows: 0, projected: 0, skipped: 0 }),
      }),
      metadataCoverage: Object.freeze({
        taskRequester: "user",
        taskApprovalState: "unknown_when_not_explicitly_recorded",
        evidenceVerification: "unverified_until_fact_level_audit_is_recorded",
        evidenceRetrievalTime: "projected_only_from_explicit_search_retrieved_line",
        modelInvocations: "no_entity_core_per_invocation_persistence_writer;_aggregate_usage_is_not_an_invocation",
      }),
    });
  }

  return Object.freeze({ project });
}

function emptyProjection(generatedAt) {
  return Object.freeze({
    projectionVersion: ENTITY_CORE_HANDOFF_PROJECTION_VERSION,
    sourceRuntime: "entity-core",
    sourceScope: "browser-local",
    generatedAt,
    readOnly: true,
    tasks: Object.freeze([]),
    evidence: Object.freeze([]),
    modelInvocations: Object.freeze([]),
    skipped: Object.freeze({ tasks: Object.freeze([]), evidence: Object.freeze([]) }),
    summary: Object.freeze({
      tasks: Object.freeze({ sourceRows: 0, examinedRows: 0, projected: 0, skipped: 0, omittedByLimit: 0 }),
      evidence: Object.freeze({ sourceRows: 0, examinedRows: 0, projected: 0, skipped: 0, omittedByLimit: 0 }),
      modelInvocations: Object.freeze({ sourceRows: 0, projected: 0, skipped: 0 }),
    }),
    metadataCoverage: Object.freeze({
      taskRequester: "user",
      taskApprovalState: "unknown_when_not_explicitly_recorded",
      evidenceVerification: "unverified_until_fact_level_audit_is_recorded",
      evidenceRetrievalTime: "projected_only_from_explicit_search_retrieved_line",
      modelInvocations: "no_entity_core_per_invocation_persistence_writer;_aggregate_usage_is_not_an_invocation",
    }),
  });
}

function checkedNow(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) fail("invalid_projection_clock", "Entity Core projection clock returned an invalid date.");
  return date.toISOString();
}
