import {
  createEvidenceHandoffEnvelope,
  createTaskHandoffEnvelope,
  createModelInvocationEnvelope,
  createExecutionReceiptEnvelope,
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

async function projectModelInvocation(row, sourceTasks) {
  if (!isPlainObject(row)) fail("invalid_source_record", "Entity Core model invocation is not an object.");
  const invocationId = requiredText(row.invocationId, "invocationId", 180);
  const agentId = requiredText(row.agentId, "agentId", 80);
  const modelId = requiredText(row.modelId, "modelId", 180);
  if (modelId === "browser-model-not-reported") {
    fail("missing_model_identity", "Entity Core did not retain the actual loaded model identity.");
  }
  if (row.providerId !== "browser-webgpu" || row.providerKind !== "browser_webllm" || row.executionLocation !== "browser") {
    fail("unsupported_provider_boundary", "Only Entity Core's browser-local WebLLM invocations belong to this runtime projection.");
  }
  const status = row.status === "succeeded" || row.status === "failed" ? row.status : null;
  if (!status) fail("unsupported_source_status", "Entity Core model invocation status is unsupported.");
  const recordedAt = sourceTimestamp(row.recordedAt);
  if (!recordedAt) fail("invalid_source_timestamp", "Entity Core model invocation timestamp is not UTC-qualified.");
  const taskId = typeof row.taskId === "string" && row.taskId.trim() ? row.taskId.trim() : null;
  const stepId = typeof row.stepId === "string" && row.stepId.trim() ? row.stepId.trim() : null;
  if (stepId && !taskId) fail("invalid_task_correlation", "Model step reference has no source task reference.");
  if (taskId && !sourceTasks.has(taskId)) {
    fail("unresolved_task_correlation", "Entity Core model invocation task is not present in the current local task ledger.");
  }
  const usageSource = isPlainObject(row.usage) ? row.usage : {};
  const usage = {};
  if (Number.isSafeInteger(usageSource.promptTokens) && usageSource.promptTokens >= 0) usage.promptTokens = usageSource.promptTokens;
  if (Number.isSafeInteger(usageSource.generatedTokens) && usageSource.generatedTokens >= 0) usage.generatedTokens = usageSource.generatedTokens;
  const input = {
    sourceRuntime: "entity-core",
    providerRuntime: "entity-core",
    invocationRef: { runtime: "entity-core", kind: "model-invocation", id: invocationId },
    agentId,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId,
    executionLocation: "browser",
    inputContractId: requiredText(row.inputContractId, "inputContractId", 180),
    status,
    safetyDisposition: ["permitted", "blocked", "requires_review", "not_evaluated"].includes(row.safetyDisposition)
      ? row.safetyDisposition : "not_evaluated",
    recordedAt,
  };
  if (taskId) input.taskRef = { runtime: "entity-core", kind: "task", id: taskId };
  if (stepId) input.stepRef = { runtime: "entity-core", kind: "step", id: stepId };
  if (typeof row.promptTemplateId === "string" && row.promptTemplateId.trim()) {
    input.promptTemplateId = requiredText(row.promptTemplateId, "promptTemplateId", 180);
  }
  input.promptHash = requiredText(row.promptHash, "promptHash", 80);
  if (typeof row.outputContractId === "string" && row.outputContractId.trim()) {
    input.outputContractId = requiredText(row.outputContractId, "outputContractId", 180);
  }
  if (typeof row.outputHash === "string" && row.outputHash.trim()) input.outputHash = requiredText(row.outputHash, "outputHash", 80);
  if (Number.isSafeInteger(row.durationMs) && row.durationMs >= 0 && row.durationMs <= 3_600_000) {
    input.durationMs = row.durationMs;
  }
  if (Object.keys(usage).length) input.usage = usage;
  if (status === "failed") input.errorCode = "inference_failed";
  return createModelInvocationEnvelope(input);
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
    projected: Object.freeze(results.flatMap((result) => result.value
      ? (Array.isArray(result.value) ? result.value : [result.value]) : [])),
    skipped: Object.freeze(results.flatMap((result) => result.skipped ? [result.skipped] : [])),
  }));
}


async function projectLegacyExecutionReceipt(task, taskTrace, invocationRows, memories, memoryLinks) {
  if (!isPlainObject(task)) fail("invalid_source_record", "Entity Core task is not an object.");
  const taskId = requiredText(task.taskId, "taskId", 180);
  if (typeof task.executionRunId !== "string" || !task.executionRunId.trim()) {
    fail("missing_execution_run_id", "Entity Core task has no persisted unique execution-run identifier.");
  }
  const runId = requiredText(task.executionRunId, "executionRunId", 180);
  const statusEvents = taskTrace.filter((event) => isPlainObject(event)
    && event.taskId === taskId && event.executionRunId === runId && event.eventType === "status_changed");
  const startEvent = statusEvents
    .filter((event) => event.status === "running" && event.fromStatus !== "running")
    .sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt))).at(-1);
  if (!startEvent) fail("missing_run_start", "Entity Core has no persisted start transition for this execution session.");
  const startedAtUtc = sourceTimestamp(startEvent.occurredAt);
  if (!startedAtUtc) fail("invalid_source_timestamp", "Entity Core session start timestamp is invalid.");
  const terminalEvent = statusEvents
    .filter((event) => event.status === task.status && event.fromStatus === "running"
      && Date.parse(event.occurredAt) >= Date.parse(startedAtUtc))
    .sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt))).at(-1);
  if (!terminalEvent) fail("missing_run_end", "Entity Core has no persisted end transition for this execution session.");
  const endedAtUtc = sourceTimestamp(terminalEvent.occurredAt);
  if (!endedAtUtc) fail("invalid_source_timestamp", "Entity Core session end timestamp is invalid.");

  const outcomeByStatus = {
    completed: "completed",
    failed: "failed",
    interrupted: "interrupted",
    "waiting-for-input": "waiting_for_input",
    "waiting-for-approval": "waiting_for_approval",
    delegated: "needs_review",
  };
  const outcome = outcomeByStatus[task.status];
  if (!outcome) fail("unsupported_source_status", "Entity Core task state does not describe a finished or yielded execution session.");
  if (outcome === "completed" && task.completedAt !== endedAtUtc) {
    fail("run_completion_mismatch", "Entity Core task completion timestamp does not match the persisted end transition for this run.");
  }

  const sessionCheckpoints = (Array.isArray(task.capabilityCheckpoints) ? task.capabilityCheckpoints : [])
    .filter((item) => Date.parse(item.recordedAt) >= Date.parse(startedAtUtc)
      && Date.parse(item.recordedAt) <= Date.parse(endedAtUtc));
  const sessionEvents = taskTrace.filter((event) => isPlainObject(event)
    && event.taskId === taskId && event.executionRunId === runId && event.eventType === "execution_event"
    && Date.parse(event.occurredAt) >= Date.parse(startedAtUtc)
    && Date.parse(event.occurredAt) <= Date.parse(endedAtUtc));
  const agentIds = [...new Set([
    ...sessionCheckpoints.map((item) => item.agentId),
    ...sessionEvents.map((item) => item.agentId),
  ].filter((agentId) => typeof agentId === "string" && AGENT_IDS.has(agentId)))];
  if (agentIds.length !== 1) {
    fail("ambiguous_multi_agent_session", "This Entity Core session records zero or multiple executing agents; a single-agent receipt would misrepresent ownership.");
  }
  const agentId = agentIds[0];
  const stepIds = [...new Set([
    ...sessionEvents.map((item) => item.stepId),
  ].filter((stepId) => typeof stepId === "string" && stepId.trim()))];
  const modelInvocationRefs = invocationRows
    .filter((item) => item.taskId === taskId && item.agentId === agentId
      && Date.parse(item.recordedAt) >= Date.parse(startedAtUtc)
      && Date.parse(item.recordedAt) <= Date.parse(endedAtUtc))
    .map((item) => ({ runtime: "entity-core", kind: "model-invocation", id: requiredText(item.invocationId, "model invocation id", 180) }));
  const linkedMemoryIds = [...new Set((task.evidenceMemoryIds ?? []).filter((id) => typeof id === "string"))];
  const memoryById = new Map(memories.filter(isPlainObject).map((memory) => [memory.id, memory]));
  const evidenceRefs = linkedMemoryIds.flatMap((memoryId) => {
    const linkedTasks = memoryLinks.get(memoryId) ?? [];
    const memory = memoryById.get(memoryId);
    if (!memory || linkedTasks.length !== 1 || linkedTasks[0].taskId !== taskId
      || typeof memory.recordedAt !== "string"
      || Date.parse(memory.recordedAt) < Date.parse(startedAtUtc)
      || Date.parse(memory.recordedAt) > Date.parse(endedAtUtc)) return [];
    return [{ runtime: "entity-core", kind: "evidence", id: memoryId }];
  });
  let resultHash;
  if (outcome === "completed") {
    if (typeof task.summary !== "string" || !task.summary.trim()) {
      fail("missing_result_reference", "Completed Entity Core task has no persisted result summary to fingerprint.");
    }
    resultHash = await sha256(stableJson({ summary: task.summary }), "Entity Core task result summary");
  }
  const errorCode = outcome === "failed" ? "task_failed"
    : outcome === "interrupted" ? "task_interrupted" : undefined;
  const receiptMaterial = await sha256(stableJson({ taskId, runId }), "Entity Core receipt identity");
  return createExecutionReceiptEnvelope({
    sourceRuntime: "entity-core",
    receiptRef: { runtime: "entity-core", kind: "execution-receipt", id: "receipt_" + receiptMaterial.slice(7, 39) },
    taskRef: { runtime: "entity-core", kind: "task", id: taskId },
    runRef: { runtime: "entity-core", kind: "run", id: runId },
    ...(stepIds.length === 1 ? { stepRef: { runtime: "entity-core", kind: "step", id: stepIds[0] } } : {}),
    agentId,
    outcome,
    startedAtUtc,
    endedAtUtc,
    recordedAtUtc: endedAtUtc,
    ...(resultHash ? { resultHash } : {}),
    modelInvocationRefs,
    toolInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs,
    verificationStatus: "not_recorded",
    ...(errorCode ? { errorCode } : {}),
  });
}



async function projectExecutionReceipt(task, taskTrace, invocationRows, memories, memoryLinks, state) {
  if (!isPlainObject(task)) fail("invalid_source_record", "Entity Core task is not an object.");
  const taskId = requiredText(task.taskId, "taskId", 180);
  if (typeof task.executionRunId !== "string" || !task.executionRunId.trim()) {
    fail("missing_execution_run_id", "Entity Core task has no persisted unique execution-run identifier.");
  }
  const runId = requiredText(task.executionRunId, "executionRunId", 180);
  const runEvents = taskTrace.filter((event) => isPlainObject(event)
    && event.taskId === taskId && event.executionRunId === runId
    && event.eventType === "execution_event");
  const stepStartEvents = runEvents.filter((event) =>
    event.orchestrationEventType === "step_started"
    && typeof event.stepId === "string" && AGENT_IDS.has(event.agentId));
  if (!stepStartEvents.length) {
    const legacy = await projectLegacyExecutionReceipt(task, taskTrace, invocationRows, memories, memoryLinks);
    return [legacy];
  }

  const terminalTypes = new Set(["step_completed", "step_failed", "step_blocked"]);
  const toolRows = Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [];
  const checkpointRows = Array.isArray(state.agentCheckpoints) ? state.agentCheckpoints : [];
  const verificationRows = Array.isArray(state.executionVerifications) ? state.executionVerifications : [];
  const memoryById = new Map(memories.filter(isPlainObject).map((memory) => [memory.id, memory]));
  const receipts = [];

  for (const startEvent of stepStartEvents) {
    const stepId = requiredText(startEvent.stepId, "stepId", 120);
    const agentId = startEvent.agentId;
    const startedAtUtc = sourceTimestamp(startEvent.occurredAt);
    if (!startedAtUtc) continue;
    const terminalEvent = runEvents
      .filter((event) => event.stepId === stepId && event.agentId === agentId
        && terminalTypes.has(event.orchestrationEventType)
        && Date.parse(event.occurredAt) >= Date.parse(startedAtUtc))
      .sort((a, b) => String(a.occurredAt).localeCompare(String(b.occurredAt))).at(-1);
    if (!terminalEvent) continue;
    const endedAtUtc = sourceTimestamp(terminalEvent.occurredAt);
    if (!endedAtUtc) continue;

    const stepToolRows = toolRows.filter((item) => isPlainObject(item)
      && item.taskId === taskId && item.executionRunId === runId
      && item.agentId === agentId && item.stepId === stepId
      && Date.parse(item.startedAtUtc) >= Date.parse(startedAtUtc)
      && Date.parse(item.startedAtUtc) <= Date.parse(endedAtUtc)
      && ["succeeded", "failed", "interrupted"].includes(item.status));
    const stepToolRefs = stepToolRows.map((item) => ({
      runtime: "entity-core",
      kind: "tool-invocation",
      id: requiredText(item.invocationId, "tool invocation id", 200),
    }));
    const primaryTool = stepToolRows.slice().sort((a, b) =>
      String(a.startedAtUtc).localeCompare(String(b.startedAtUtc))).at(-1);

    let outcome = terminalEvent.orchestrationEventType === "step_failed" ? "failed"
      : terminalEvent.orchestrationEventType === "step_blocked" ? "blocked" : "completed";
    if (outcome === "completed" && primaryTool?.resultDisposition
      && primaryTool.resultDisposition !== "completed") {
      outcome = primaryTool.resultDisposition === "failed" ? "failed" : "blocked";
    }
    const errorCode = outcome === "failed"
      ? (primaryTool?.errorCode ?? "step_failed")
      : outcome === "blocked" ? "step_blocked" : undefined;
    const resultHash = outcome === "completed" ? primaryTool?.outputHash : undefined;
    if (outcome === "completed" && !resultHash) {
      // A completed step without a terminal trusted-runtime invocation has no
      // auditable deliverable hash and must not be promoted to a success receipt.
      continue;
    }

    const modelInvocationRefs = invocationRows
      .filter((item) => isPlainObject(item) && item.taskId === taskId
        && item.agentId === agentId && item.stepId === stepId
        && sourceTimestamp(item.recordedAt)
        && Date.parse(item.recordedAt) >= Date.parse(startedAtUtc)
        && Date.parse(item.recordedAt) <= Date.parse(endedAtUtc))
      .map((item) => ({
        runtime: "entity-core",
        kind: "model-invocation",
        id: requiredText(item.invocationId, "model invocation id", 180),
      }));
    const checkpointRefs = checkpointRows
      .filter((item) => isPlainObject(item) && item.taskId === taskId
        && item.executionRunId === runId && item.agentId === agentId
        && item.stepId === stepId && typeof item.checkpointId === "string"
        && sourceTimestamp(item.recordedAt)
        && Date.parse(item.recordedAt) >= Date.parse(startedAtUtc)
        && Date.parse(item.recordedAt) <= Date.parse(endedAtUtc))
      .map((item) => ({
        runtime: "entity-core",
        kind: "checkpoint",
        id: requiredText(item.checkpointId, "checkpoint id", 180),
      }));
    const evidenceIds = [...new Set([
      ...(Array.isArray(terminalEvent.evidenceMemoryIds) ? terminalEvent.evidenceMemoryIds : []),
    ].filter((id) => typeof id === "string"))];
    const evidenceRefs = evidenceIds.flatMap((memoryId) => {
      const memory = memoryById.get(memoryId);
      const linkedTasks = memoryLinks.get(memoryId) ?? [];
      if (!memory || linkedTasks.length !== 1 || linkedTasks[0].taskId !== taskId
        || typeof memory.recordedAt !== "string"
        || Date.parse(memory.recordedAt) < Date.parse(startedAtUtc)
        || Date.parse(memory.recordedAt) > Date.parse(endedAtUtc)) return [];
      return [{ runtime: "entity-core", kind: "evidence", id: memoryId }];
    });

    const verification = verificationRows
      .filter((item) => isPlainObject(item) && item.taskId === taskId
        && item.executionRunId === runId
        && item.reviewerAgentId === "risk-auditor"
        && item.reviewedAgentId === agentId
        && item.reviewedStepId === stepId
        && sourceTimestamp(item.recordedAtUtc)
        && Date.parse(item.recordedAtUtc) >= Date.parse(endedAtUtc))
      .sort((a, b) => String(a.recordedAtUtc).localeCompare(String(b.recordedAtUtc))).at(-1);
    const verificationStatus = verification
      ? (verification.verificationStatus === "failed" ? "failed" : "passed")
      : "not_recorded";
    const verificationAtUtc = verification ? sourceTimestamp(verification.recordedAtUtc) : null;
    const receiptMaterial = await sha256(stableJson({ taskId, runId, stepId, agentId }), "Entity Core step receipt identity");
    const receipt = createExecutionReceiptEnvelope({
      sourceRuntime: "entity-core",
      receiptRef: { runtime: "entity-core", kind: "execution-receipt", id: "receipt_" + receiptMaterial.slice(7, 39) },
      taskRef: { runtime: "entity-core", kind: "task", id: taskId },
      runRef: { runtime: "entity-core", kind: "run", id: runId },
      stepRef: { runtime: "entity-core", kind: "step", id: stepId },
      agentId,
      outcome,
      startedAtUtc,
      endedAtUtc,
      recordedAtUtc: verificationAtUtc ?? endedAtUtc,
      ...(resultHash ? { resultHash } : {}),
      modelInvocationRefs,
      toolInvocationRefs: stepToolRefs,
      checkpointRefs,
      evidenceRefs,
      verificationStatus,
      ...(verification ? {
        reviewerAgentId: "risk-auditor",
        verificationRef: {
          runtime: "entity-core",
          kind: "verification",
          id: requiredText(verification.verificationId, "verification id", 200),
        },
        verificationAtUtc,
      } : {}),
      ...(errorCode ? { errorCode } : {}),
    });
    receipts.push(receipt);
  }
  return receipts;
}

/**
 * Read-only projection of Entity Core's local browser state into the shared
 * handoff contracts. It reads task/event metadata, model invocation metadata,
 * source-owned tool/checkpoint/verification references and shared research
 * memories. It never reads private agent memories, private workspaces, model
 * prompts/responses or raw tool inputs/outputs.
 */
export function createEntityCoreHandoffProjection(options = {}) {
  const loadState = options.loadState;
  if (typeof loadState !== "function") {
    throw new TypeError("Entity Core handoff projection requires a read-only EntityState loader.");
  }
  const listModelInvocations = typeof options.listModelInvocations === "function"
    ? options.listModelInvocations : async () => [];
  const now = options.now ?? (() => new Date());
  if (typeof now !== "function") throw new TypeError("Entity Core projection clock must be a function.");

  async function project(input = {}) {
    const taskLimit = boundedLimit(input.taskLimit, 100, 200);
    const evidenceLimit = boundedLimit(input.evidenceLimit, 100, 200);
    const modelInvocationLimit = boundedLimit(input.modelInvocationLimit, 200, 500);
    const executionReceiptLimit = boundedLimit(input.executionReceiptLimit, 200, 500);
    const state = await loadState();
    if (!isPlainObject(state) || state.schemaVersion !== 1 || state.entityId !== "darkfinmo-autonomous-entity") {
      return emptyProjection(checkedNow(now));
    }

    const allTasks = Array.isArray(state.tasks) ? state.tasks : [];
    const sourceTasks = new Map(allTasks.filter(isPlainObject).map((task) => [String(task.taskId), task]));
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

    const invocationRows = await listModelInvocations({ limit: modelInvocationLimit });
    if (!Array.isArray(invocationRows)) fail("invalid_invocation_reader", "Entity Core returned an invalid model invocation list.");
    const invocations = await projectRows(invocationRows, "invocationId", (row) => projectModelInvocation(row, sourceTasks));
    const taskTrace = Array.isArray(state.taskTrace) ? state.taskTrace : [];
    const receiptTasks = taskRows.filter((task) => isPlainObject(task)
      && task.status !== "created" && task.status !== "running");
    const executionReceipts = await projectRows(
      receiptTasks.slice(0, executionReceiptLimit),
      "taskId",
      (task) => projectExecutionReceipt(task, taskTrace, invocationRows, memories, memoryLinks, state),
    );

    return Object.freeze({
      projectionVersion: ENTITY_CORE_HANDOFF_PROJECTION_VERSION,
      sourceRuntime: "entity-core",
      sourceScope: "browser-local",
      generatedAt: checkedNow(now),
      readOnly: true,
      tasks: tasks.projected,
      evidence: evidence.projected,
      modelInvocations: invocations.projected,
      executionReceipts: executionReceipts.projected,
      skipped: Object.freeze({
        tasks: tasks.skipped,
        evidence: evidence.skipped,
        modelInvocations: invocations.skipped,
        executionReceipts: executionReceipts.skipped,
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
        modelInvocations: Object.freeze({
          sourceRows: invocationRows.length,
          projected: invocations.projected.length,
          skipped: invocations.skipped.length,
          omittedByLimit: Math.max(0, invocationRows.length - modelInvocationLimit),
        }),
        executionReceipts: Object.freeze({
          sourceRows: receiptTasks.length,
          examinedRows: Math.min(receiptTasks.length, executionReceiptLimit),
          projected: executionReceipts.projected.length,
          skipped: executionReceipts.skipped.length,
          omittedByLimit: Math.max(0, receiptTasks.length - executionReceiptLimit),
        }),
      }),
      metadataCoverage: Object.freeze({
        taskRequester: "user",
        taskApprovalState: "unknown_when_not_explicitly_recorded",
        evidenceVerification: "unverified_until_fact_level_audit_is_recorded",
        evidenceRetrievalTime: "projected_only_from_explicit_search_retrieved_line",
        modelInvocations: "browser_local_webllm_metadata_and_hashes_only;_paired_agent_os_invocations_remain_owned_by_node_runtime",
        executionReceipts: "per-step receipts require exact task/run/step/agent correlation and a trusted terminal tool result hash; legacy uncorrelated rows retain the conservative single-agent fallback",
        executionTools: "source-owned capability invocation records include tool/contract identity, permission snapshot, timestamps, safe terminal state and input/output hashes; payloads are excluded",
        executionCheckpoints: "per-agent checkpoints carry stable local IDs and exact execution-run ownership; only exact-run references are projected",
        independentVerification: "Risk Auditor records Data Scout source-provenance and Quant Strategist quantitative-output-integrity reviews against exact step outputs; neither verifies underlying publisher or market claims",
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
    executionReceipts: Object.freeze([]),
    skipped: Object.freeze({ tasks: Object.freeze([]), evidence: Object.freeze([]), modelInvocations: Object.freeze([]), executionReceipts: Object.freeze([]) }),
    summary: Object.freeze({
      tasks: Object.freeze({ sourceRows: 0, examinedRows: 0, projected: 0, skipped: 0, omittedByLimit: 0 }),
      evidence: Object.freeze({ sourceRows: 0, examinedRows: 0, projected: 0, skipped: 0, omittedByLimit: 0 }),
      modelInvocations: Object.freeze({ sourceRows: 0, projected: 0, skipped: 0 }),
      executionReceipts: Object.freeze({ sourceRows: 0, examinedRows: 0, projected: 0, skipped: 0, omittedByLimit: 0 }),
    }),
    metadataCoverage: Object.freeze({
      taskRequester: "user",
      taskApprovalState: "unknown_when_not_explicitly_recorded",
      evidenceVerification: "unverified_until_fact_level_audit_is_recorded",
      evidenceRetrievalTime: "projected_only_from_explicit_search_retrieved_line",
      modelInvocations: "browser_local_webllm_metadata_and_hashes_only;_paired_agent_os_invocations_remain_owned_by_node_runtime",
      executionReceipts: "only_single_agent_task_runs_with_persisted_unique_run_ids_and_start_end_transitions;result_hash_fingerprints_summary_only",
      executionTools: "not_persisted_as_distinct_tool_invocations_in_entity_core;_omitted",
      executionCheckpoints: "capability_snapshots_have_no_persisted_unique_checkpoint_id;_omitted_not_synthesized",
      independentVerification: "not_recorded;_risk_review_checkpoints_are_not_independent_verification_records",
    }),
  });
}

function checkedNow(now) {
  const value = now();
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) fail("invalid_projection_clock", "Entity Core projection clock returned an invalid date.");
  return date.toISOString();
}
