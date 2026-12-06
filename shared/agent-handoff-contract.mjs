/**
 * Metadata-only cross-runtime handoff contracts.
 *
 * These envelopes carry references, hashes and execution metadata only.
 * They never contain task payloads, source excerpts, private memory, prompts,
 * model responses, credentials or other runtime-owned content.
 *
 * Every runtime remains authoritative for its task ledger, evidence store,
 * invocation record, permissions, approval workflow and private workspace.
 */
export const SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION = 1;

export const HANDOFF_RUNTIMES = Object.freeze([
  "node-agent-os",
  "browser-agent-os",
  "entity-core",
]);

export const HANDOFF_AGENT_IDS = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

const RUNTIMES = new Set(HANDOFF_RUNTIMES);
const AGENTS = new Set(HANDOFF_AGENT_IDS);
const APPROVAL_GATES = new Set([
  "none",
  "approved-task",
  "user-action",
  "model-opt-in",
  "commander-human-review",
  "not_recorded",
]);
const APPROVAL_STATES = new Set([
  "not-required",
  "unknown",
  "pending",
  "granted",
  "denied",
  "expired",
]);
const TASK_STATUSES = new Set([
  "created",
  "planned",
  "queued",
  "running",
  "waiting_for_input",
  "waiting_for_approval",
  "waiting_children",
  "paused",
  "delegated",
  "blocked",
  "needs_review",
  "interrupted",
  "completed",
  "failed",
  "cancelled",
  "expired",
  "idle",
]);
const HANDOFF_STATES = new Set([
  "requested",
  "accepted",
  "rejected",
  "waiting",
  "completed",
  "blocked",
  "review_requested",
  "cancelled",
]);
const REF_KINDS = new Set([
  "mission",
  "task",
  "run",
  "step",
  "checkpoint",
  "message",
  "inbox-message",
  "payload",
  "evidence",
  "artifact",
  "model-invocation",
  "tool-invocation",
  "execution-receipt",
  "verification",
  "event",
  "review",
  "veto",
]);
const EVIDENCE_SOURCE_KINDS = new Set([
  "public_url",
  "read_only_query_ref",
  "user_supplied_reference",
  "internal_record",
]);
const EVIDENCE_FRESHNESS = new Set([
  "fresh",
  "stale",
  "unknown",
  "not_applicable",
]);
const EVIDENCE_VERIFICATION = new Set([
  "unverified",
  "pending",
  "verified",
  "failed",
  "disputed",
  "vetoed",
]);
const MODEL_PROVIDER_KINDS = new Set([
  "local_ollama",
  "local_llama_cpp",
  "browser_webllm",
  "local_agent_os",
  "browser-local",
  "local-companion",
  "other_local",
]);
const EXECUTION_RECEIPT_OUTCOMES = new Set([
  "completed",
  "failed",
  "blocked",
  "interrupted",
  "waiting_for_input",
  "waiting_for_approval",
  "waiting_for_children",
  "needs_review",
  "cancelled",
  "expired",
]);
const EXECUTION_VERIFICATION_STATES = new Set([
  "passed",
  "failed",
  "pending",
  "not_required",
  "not_recorded",
]);
const EXECUTION_RESULT_REF_KINDS = new Set(["artifact", "message"]);
const EXECUTION_VERIFICATION_REF_KINDS = new Set(["verification", "review"]);

const MODEL_EXECUTION_LOCATIONS = new Set([
  "node-local",
  "browser",
  "paired-local-device",
  "other-local",
]);
const MODEL_INVOCATION_STATUSES = new Set([
  "succeeded",
  "failed",
  "blocked",
  "cancelled",
  "timed_out",
]);
const MODEL_SAFETY_DISPOSITIONS = new Set([
  "permitted",
  "blocked",
  "requires_review",
  "not_evaluated",
]);

const SENSITIVE_TEXT = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|(?:[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,})/i;
const SHA256 = /^(?:sha256:)?[a-f0-9]{64}$/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function fail(field, message) {
  throw new TypeError(field + ": " + message);
}

function object(value, field, allowedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail(field, "must be a plain JSON object.");
  }
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      fail(field, "contains unsupported field " + key + "; handoff envelopes cannot carry raw payloads or private content.");
    }
  }
  return value;
}

function text(value, field, max = 180) {
  if (typeof value !== "string") fail(field, "must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max || SENSITIVE_TEXT.test(result)) {
    fail(field, "must contain 1 to " + max + " safe characters.");
  }
  return result;
}

function optionalText(value, field, max = 180) {
  if (value === undefined || value === null || value === "") return undefined;
  return text(value, field, max);
}

function oneOf(value, field, set) {
  const result = text(value, field, 80);
  if (!set.has(result)) fail(field, "is not a registered value.");
  return result;
}

function runtime(value, field) {
  return oneOf(value, field, RUNTIMES);
}

function agent(value, field) {
  return oneOf(value, field, AGENTS);
}

function hash(value, field, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(field, "must be a SHA-256 hash.");
    return undefined;
  }
  if (typeof value !== "string" || !SHA256.test(value)) {
    fail(field, "must be a 64-character SHA-256 digest, optionally prefixed with sha256:.");
  }
  return "sha256:" + value.replace(/^sha256:/i, "").toLowerCase();
}

function timestamp(value, field, utcOnly = false, optional = false) {
  if (value === undefined || value === null || value === "") {
    if (optional) return undefined;
    fail(field, "must be an ISO 8601 timestamp with an explicit timezone.");
  }
  if (typeof value !== "string" || !ISO_TIMESTAMP.test(value) || !Number.isFinite(Date.parse(value))) {
    fail(field, "must be an ISO 8601 timestamp with an explicit timezone.");
  }
  if (utcOnly && !value.endsWith("Z")) fail(field, "must be expressed in UTC with Z.");
  return new Date(value).toISOString();
}

function integer(value, field, minimum, maximum, optional = false) {
  if (value === undefined || value === null) {
    if (optional) return undefined;
    fail(field, "must be an integer.");
  }
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    fail(field, "must be an integer from " + minimum + " to " + maximum + ".");
  }
  return value;
}

function normalizeReference(value, field, expectedKind, expectedRuntime) {
  const row = object(value, field, new Set(["runtime", "kind", "id"]));
  const refRuntime = runtime(row.runtime, field + ".runtime");
  const kind = oneOf(row.kind, field + ".kind", REF_KINDS);
  const id = text(row.id, field + ".id", 240);
  if (expectedKind && kind !== expectedKind) {
    fail(field + ".kind", "must be " + expectedKind + ".");
  }
  if (expectedRuntime && refRuntime !== expectedRuntime) {
    fail(field + ".runtime", "must remain in its owning runtime's local identifier space.");
  }
  return Object.freeze({ runtime: refRuntime, kind, id });
}

function optionalReference(value, field, expectedKind, expectedRuntime) {
  if (value === undefined || value === null) return undefined;
  return normalizeReference(value, field, expectedKind, expectedRuntime);
}

function sameOrLater(later, earlier, field) {
  if (later !== undefined && earlier !== undefined && Date.parse(later) < Date.parse(earlier)) {
    fail(field, "cannot be earlier than its corresponding creation or retrieval timestamp.");
  }
}

function normalizeContractVersion(value) {
  if (value !== undefined && value !== SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION) {
    fail("schemaVersion", "does not match the supported handoff contract version.");
  }
}

const TASK_KEYS = new Set([
  "schemaVersion", "contractId", "kind", "sourceRuntime", "targetRuntime",
  "taskRef", "missionRef", "parentTaskRef", "requestRef", "originRef", "checkpointRef",
  "payloadRef", "requesterKind", "requesterAgentId", "assignedAgentIds", "taskType", "capabilityId",
  "inputContractId", "inputHash", "idempotencyHash", "status", "handoffState",
  "approvalGate", "approvalState", "executionPolicy", "version", "eventSequence",
  "createdAt", "updatedAt", "deadlineAt", "leaseExpiresAt", "expiresAt",
]);

function normalizeEntityCoreOriginRef(value) {
  const row = object(value, "originRef", new Set(["sourceTaskRef", "coordinationMessageId"]));
  const sourceTaskRef = normalizeReference(
    row.sourceTaskRef, "originRef.sourceTaskRef", "task", "entity-core",
  );
  const coordinationMessageId = text(row.coordinationMessageId, "originRef.coordinationMessageId", 180);
  return Object.freeze({ sourceTaskRef, coordinationMessageId });
}

function normalizeTaskHandoff(input) {
  const row = object(input, "taskHandoff", TASK_KEYS);
  normalizeContractVersion(row.schemaVersion);
  if (row.kind !== undefined && row.kind !== "task_handoff") fail("kind", "must be task_handoff.");
  const sourceRuntime = runtime(row.sourceRuntime, "sourceRuntime");
  const taskRef = normalizeReference(row.taskRef, "taskRef", "task", sourceRuntime);
  const contractId = "task-handoff:" + sourceRuntime + ":" + taskRef.id;
  if (row.contractId !== undefined && row.contractId !== contractId) {
    fail("contractId", "must be derived from sourceRuntime and the local task reference.");
  }
  const assignedAgentIds = row.assignedAgentIds;
  if (!Array.isArray(assignedAgentIds) || assignedAgentIds.length < 1 || assignedAgentIds.length > HANDOFF_AGENT_IDS.length) {
    fail("assignedAgentIds", "must contain between one and six registered agents.");
  }
  const normalizedAgents = assignedAgentIds.map((value, index) => agent(value, "assignedAgentIds[" + index + "]"));
  if (new Set(normalizedAgents).size !== normalizedAgents.length) fail("assignedAgentIds", "cannot contain duplicates.");
  if (normalizedAgents.includes("evolution-agent")) {
    fail("assignedAgentIds", "Evolution Agent is advisory-only and cannot be assigned ordinary task-execution work.");
  }
  const taskType = optionalText(row.taskType, "taskType", 100);
  const capabilityId = optionalText(row.capabilityId, "capabilityId", 140);
  if (!taskType && !capabilityId) fail("taskType", "taskType or capabilityId must identify the work.");
  const approvalGate = oneOf(row.approvalGate, "approvalGate", APPROVAL_GATES);
  const approvalState = oneOf(row.approvalState, "approvalState", APPROVAL_STATES);
  if (approvalGate === "none" && approvalState !== "not-required") {
    fail("approvalState", "must be not-required when approvalGate is none.");
  }
  if (approvalGate === "not_recorded" && approvalState !== "unknown") {
    fail("approvalState", "must be unknown when the source runtime does not record an approval gate.");
  }
  if (approvalGate !== "none" && approvalGate !== "not_recorded" && approvalState === "not-required") {
    fail("approvalState", "must reflect the required approval gate.");
  }
  const createdAt = timestamp(row.createdAt, "createdAt");
  const updatedAt = timestamp(row.updatedAt, "updatedAt");
  const deadlineAt = timestamp(row.deadlineAt, "deadlineAt", false, true);
  const leaseExpiresAt = timestamp(row.leaseExpiresAt, "leaseExpiresAt", false, true);
  const expiresAt = timestamp(row.expiresAt, "expiresAt", false, true);
  sameOrLater(updatedAt, createdAt, "updatedAt");
  sameOrLater(deadlineAt, createdAt, "deadlineAt");
  sameOrLater(leaseExpiresAt, createdAt, "leaseExpiresAt");
  sameOrLater(expiresAt, createdAt, "expiresAt");
  const requesterKind = oneOf(row.requesterKind ?? "agent", "requesterKind", new Set(["agent", "user"]));
  const requesterAgentId = requesterKind === "agent"
    ? agent(row.requesterAgentId, "requesterAgentId")
    : undefined;
  if (requesterKind === "user" && row.requesterAgentId !== undefined) {
    fail("requesterAgentId", "must be omitted when requesterKind is user.");
  }
  const originRef = row.originRef === undefined ? undefined : normalizeEntityCoreOriginRef(row.originRef);
  const result = {
    schemaVersion: SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION,
    contractId,
    kind: "task_handoff",
    sourceRuntime,
    taskRef,
    assignedAgentIds: Object.freeze(normalizedAgents),
    inputContractId: text(row.inputContractId, "inputContractId", 180),
    status: oneOf(row.status, "status", TASK_STATUSES),
    handoffState: oneOf(row.handoffState, "handoffState", HANDOFF_STATES),
    approvalGate,
    approvalState,
    createdAt,
    updatedAt,
  };
  if (requesterKind === "agent") result.requesterAgentId = requesterAgentId;
  else result.requesterKind = "user";
  if (row.targetRuntime !== undefined) result.targetRuntime = runtime(row.targetRuntime, "targetRuntime");
  if (row.missionRef !== undefined) result.missionRef = normalizeReference(row.missionRef, "missionRef", "mission", sourceRuntime);
  if (row.parentTaskRef !== undefined) result.parentTaskRef = normalizeReference(row.parentTaskRef, "parentTaskRef", "task", sourceRuntime);
  if (row.requestRef !== undefined) {
    const requestRef = normalizeReference(row.requestRef, "requestRef", undefined, sourceRuntime);
    if (!["message", "inbox-message"].includes(requestRef.kind)) {
      fail("requestRef.kind", "must identify a runtime-local message or inbox message.");
    }
    result.requestRef = requestRef;
  }
  if (originRef) result.originRef = originRef;
  if (row.checkpointRef !== undefined) result.checkpointRef = normalizeReference(row.checkpointRef, "checkpointRef", "checkpoint", sourceRuntime);
  if (row.payloadRef !== undefined) result.payloadRef = normalizeReference(row.payloadRef, "payloadRef", "payload", sourceRuntime);
  if (taskType) result.taskType = taskType;
  if (capabilityId) result.capabilityId = capabilityId;
  const inputHash = hash(row.inputHash, "inputHash");
  const idempotencyHash = hash(row.idempotencyHash, "idempotencyHash");
  if (inputHash) result.inputHash = inputHash;
  if (idempotencyHash) result.idempotencyHash = idempotencyHash;
  if (row.executionPolicy !== undefined) {
    const policy = oneOf(row.executionPolicy, "executionPolicy", new Set(["foreground_user_initiated", "manual_only"]));
    result.executionPolicy = policy;
  }
  if (row.version !== undefined) result.version = integer(row.version, "version", 1, Number.MAX_SAFE_INTEGER);
  if (row.eventSequence !== undefined) result.eventSequence = integer(row.eventSequence, "eventSequence", 0, Number.MAX_SAFE_INTEGER);
  if (deadlineAt) result.deadlineAt = deadlineAt;
  if (leaseExpiresAt) result.leaseExpiresAt = leaseExpiresAt;
  if (expiresAt) result.expiresAt = expiresAt;
  return Object.freeze(result);
}

const EVIDENCE_KEYS = new Set([
  "schemaVersion", "contractId", "kind", "sourceRuntime", "evidenceRef", "taskRef",
  "missionRef", "artifactRef", "sourceRef", "ownerAgentId", "evidenceType", "domain", "publisher",
  "publishedAtUtc", "eventAtUtc", "retrievedAtUtc", "ttlSeconds", "expiresAtUtc",
  "contentHash", "freshness", "verificationState", "reviewerAgentId", "reviewRef", "vetoRef",
]);

function normalizeEvidenceHandoff(input) {
  const row = object(input, "evidenceHandoff", EVIDENCE_KEYS);
  normalizeContractVersion(row.schemaVersion);
  if (row.kind !== undefined && row.kind !== "evidence_handoff") fail("kind", "must be evidence_handoff.");
  const sourceRuntime = runtime(row.sourceRuntime, "sourceRuntime");
  const evidenceRef = normalizeReference(row.evidenceRef, "evidenceRef", "evidence", sourceRuntime);
  const contractId = "evidence-handoff:" + sourceRuntime + ":" + evidenceRef.id;
  if (row.contractId !== undefined && row.contractId !== contractId) {
    fail("contractId", "must be derived from sourceRuntime and the local evidence reference.");
  }
  const sourceRefRow = object(row.sourceRef, "sourceRef", new Set(["kind", "value"]));
  const sourceKind = oneOf(sourceRefRow.kind, "sourceRef.kind", EVIDENCE_SOURCE_KINDS);
  const sourceValue = text(sourceRefRow.value, "sourceRef.value", 2048);
  if (sourceKind === "public_url") {
    let url;
    try { url = new URL(sourceValue); } catch { fail("sourceRef.value", "must be a valid HTTPS source URL."); }
    if (url.protocol !== "https:" || !url.hostname) {
      fail("sourceRef.value", "must be a valid HTTPS source URL.");
    }
    if (url.username || url.password) {
      fail("sourceRef.value", "cannot contain embedded credentials.");
    }
    if ([...url.searchParams.keys()].some((key) => /(?:token|secret|password|credential|authorization|api[_-]?key|signature|^sig$)/i.test(key))) {
      fail("sourceRef.value", "cannot contain credential-bearing query parameters.");
    }
  }
  if (sourceKind !== "public_url" && !/^[A-Za-z0-9][A-Za-z0-9._:/_-]{0,239}$/.test(sourceValue)) {
    fail("sourceRef.value", "must be an opaque local reference, not query text or source content.");
  }
  const retrievedAtUtc = timestamp(row.retrievedAtUtc, "retrievedAtUtc", true);
  const publishedAtUtc = timestamp(row.publishedAtUtc, "publishedAtUtc", true, true);
  const eventAtUtc = timestamp(row.eventAtUtc, "eventAtUtc", true, true);
  const expiresAtUtc = timestamp(row.expiresAtUtc, "expiresAtUtc", true, true);
  const ttlSeconds = integer(row.ttlSeconds, "ttlSeconds", 1, 31_536_000, true);
  sameOrLater(expiresAtUtc, retrievedAtUtc, "expiresAtUtc");
  const verificationState = oneOf(row.verificationState, "verificationState", EVIDENCE_VERIFICATION);
  const reviewerAgentId = row.reviewerAgentId === undefined ? undefined : agent(row.reviewerAgentId, "reviewerAgentId");
  if (["verified", "failed", "disputed", "vetoed"].includes(verificationState) && !reviewerAgentId) {
    fail("reviewerAgentId", "is required when verificationState records an auditor decision.");
  }
  if (verificationState === "vetoed" && reviewerAgentId !== "risk-auditor") {
    fail("reviewerAgentId", "must be Risk Auditor when verificationState is vetoed.");
  }
  if (verificationState === "vetoed" && row.vetoRef === undefined) {
    fail("vetoRef", "is required when verificationState is vetoed.");
  }
  if (verificationState !== "vetoed" && row.vetoRef !== undefined) {
    fail("vetoRef", "can be supplied only when verificationState is vetoed.");
  }
  const artifactRef = optionalReference(row.artifactRef, "artifactRef", "artifact", sourceRuntime);
  const result = {
    schemaVersion: SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION,
    contractId,
    kind: "evidence_handoff",
    sourceRuntime,
    evidenceRef,
    sourceRef: Object.freeze({ kind: sourceKind, value: sourceValue }),
    ownerAgentId: agent(row.ownerAgentId, "ownerAgentId"),
    contentHash: hash(row.contentHash, "contentHash", true),
    retrievedAtUtc,
    freshness: oneOf(row.freshness ?? "unknown", "freshness", EVIDENCE_FRESHNESS),
    verificationState,
  };
  if (row.taskRef !== undefined) result.taskRef = normalizeReference(row.taskRef, "taskRef", "task", sourceRuntime);
  if (row.missionRef !== undefined) result.missionRef = normalizeReference(row.missionRef, "missionRef", "mission", sourceRuntime);
  if (artifactRef) result.artifactRef = artifactRef;
  if (row.evidenceType !== undefined) result.evidenceType = text(row.evidenceType, "evidenceType", 100);
  if (row.domain !== undefined) result.domain = text(row.domain, "domain", 80);
  if (row.publisher !== undefined) result.publisher = text(row.publisher, "publisher", 180);
  if (publishedAtUtc) result.publishedAtUtc = publishedAtUtc;
  if (eventAtUtc) result.eventAtUtc = eventAtUtc;
  if (ttlSeconds !== undefined) result.ttlSeconds = ttlSeconds;
  if (expiresAtUtc) result.expiresAtUtc = expiresAtUtc;
  if (reviewerAgentId) result.reviewerAgentId = reviewerAgentId;
  if (row.reviewRef !== undefined) {
    const reviewRef = normalizeReference(row.reviewRef, "reviewRef", undefined);
    if (!["review", "task"].includes(reviewRef.kind)) fail("reviewRef.kind", "must identify a review record or review task.");
    result.reviewRef = reviewRef;
  }
  if (row.vetoRef !== undefined) result.vetoRef = normalizeReference(row.vetoRef, "vetoRef", "veto");
  return Object.freeze(result);
}

const MODEL_KEYS = new Set([
  "schemaVersion", "contractId", "kind", "sourceRuntime", "providerRuntime",
  "invocationRef", "taskRef", "stepRef", "agentId", "providerId", "providerKind",
  "modelId", "providerVersion", "modelVersion", "executionLocation", "promptTemplateId", "promptHash",
  "inputContractId", "outputContractId", "status", "outputHash", "durationMs",
  "usage", "errorCode", "safetyDisposition", "recordedAt",
]);

function normalizeUsage(value) {
  if (value === undefined || value === null) return undefined;
  const row = object(value, "usage", new Set(["promptTokens", "generatedTokens", "totalTokens"]));
  const result = {};
  for (const key of ["promptTokens", "generatedTokens", "totalTokens"]) {
    if (row[key] !== undefined && row[key] !== null) {
      result[key] = integer(row[key], "usage." + key, 0, Number.MAX_SAFE_INTEGER);
    }
  }
  return Object.freeze(result);
}

function normalizeModelInvocation(input) {
  const row = object(input, "modelInvocation", MODEL_KEYS);
  normalizeContractVersion(row.schemaVersion);
  if (row.kind !== undefined && row.kind !== "model_invocation") fail("kind", "must be model_invocation.");
  const sourceRuntime = runtime(row.sourceRuntime, "sourceRuntime");
  const providerRuntime = row.providerRuntime === undefined
    ? sourceRuntime
    : runtime(row.providerRuntime, "providerRuntime");
  const invocationRef = normalizeReference(row.invocationRef, "invocationRef", "model-invocation", providerRuntime);
  const contractId = "model-invocation:" + providerRuntime + ":" + invocationRef.id;
  if (row.contractId !== undefined && row.contractId !== contractId) {
    fail("contractId", "must be derived from providerRuntime and the local invocation reference.");
  }
  const taskRef = optionalReference(row.taskRef, "taskRef", "task", sourceRuntime);
  const stepRef = optionalReference(row.stepRef, "stepRef", "step", sourceRuntime);
  if (stepRef && !taskRef) fail("taskRef", "is required when stepRef is supplied.");
  const status = oneOf(row.status, "status", MODEL_INVOCATION_STATUSES);
  const errorCode = optionalText(row.errorCode, "errorCode", 80);
  if (errorCode && !/^[a-z][a-z0-9_]{0,79}$/.test(errorCode)) {
    fail("errorCode", "must be a sanitized machine-readable code.");
  }
  if (status === "failed" || status === "timed_out") {
    if (!errorCode) fail("errorCode", "is required for failed or timed-out invocations.");
  }
  const durationMs = integer(row.durationMs, "durationMs", 0, 3_600_000, true);
  const promptHash = hash(row.promptHash, "promptHash");
  const outputHash = hash(row.outputHash, "outputHash");
  const usage = normalizeUsage(row.usage);
  const recordedAt = timestamp(row.recordedAt, "recordedAt");
  const result = {
    schemaVersion: SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION,
    contractId,
    kind: "model_invocation",
    sourceRuntime,
    providerRuntime,
    invocationRef,
    agentId: agent(row.agentId, "agentId"),
    providerId: text(row.providerId, "providerId", 100),
    providerKind: oneOf(row.providerKind, "providerKind", MODEL_PROVIDER_KINDS),
    modelId: text(row.modelId, "modelId", 180),
    executionLocation: oneOf(row.executionLocation, "executionLocation", MODEL_EXECUTION_LOCATIONS),
    inputContractId: text(row.inputContractId, "inputContractId", 180),
    status,
    safetyDisposition: oneOf(row.safetyDisposition, "safetyDisposition", MODEL_SAFETY_DISPOSITIONS),
    recordedAt,
  };
  if (taskRef) result.taskRef = taskRef;
  if (stepRef) result.stepRef = stepRef;
  const providerVersion = optionalText(row.providerVersion, "providerVersion", 100);
  const modelVersion = optionalText(row.modelVersion, "modelVersion", 100);
  const promptTemplateId = optionalText(row.promptTemplateId, "promptTemplateId", 180);
  const outputContractId = optionalText(row.outputContractId, "outputContractId", 180);
  if (providerVersion) result.providerVersion = providerVersion;
  if (modelVersion) result.modelVersion = modelVersion;
  if (promptTemplateId) result.promptTemplateId = promptTemplateId;
  if (promptHash) result.promptHash = promptHash;
  if (outputContractId) result.outputContractId = outputContractId;
  if (outputHash) result.outputHash = outputHash;
  if (durationMs !== undefined) result.durationMs = durationMs;
  if (usage) result.usage = usage;
  if (errorCode) result.errorCode = errorCode;
  return Object.freeze(result);
}

const EXECUTION_RECEIPT_KEYS = new Set([
  "schemaVersion", "contractId", "kind", "sourceRuntime", "receiptRef", "taskRef", "runRef", "stepRef",
  "agentId", "outcome", "startedAtUtc", "endedAtUtc", "recordedAtUtc", "resultRef", "resultHash",
  "modelInvocationRefs", "toolInvocationRefs", "checkpointRefs", "evidenceRefs",
  "verificationStatus", "reviewerAgentId", "verificationRef", "verificationAtUtc", "errorCode",
]);

function normalizeReferenceList(value, field, expectedKind, maximum, expectedRuntime) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value) || value.length > maximum) {
    fail(field, "must be an array containing no more than " + maximum + " references.");
  }
  const seen = new Set();
  const result = value.map((item) => {
    const reference = normalizeReference(item, field + "[]", expectedKind, expectedRuntime);
    const key = reference.runtime + ":" + reference.kind + ":" + reference.id;
    if (seen.has(key)) fail(field, "cannot contain duplicate references.");
    seen.add(key);
    return reference;
  });
  return Object.freeze(result);
}

function normalizeExecutionReceipt(input) {
  const row = object(input, "executionReceipt", EXECUTION_RECEIPT_KEYS);
  normalizeContractVersion(row.schemaVersion);
  if (row.kind !== undefined && row.kind !== "execution_receipt") {
    fail("kind", "must be execution_receipt.");
  }
  const sourceRuntime = runtime(row.sourceRuntime, "sourceRuntime");
  const receiptRef = normalizeReference(row.receiptRef, "receiptRef", "execution-receipt", sourceRuntime);
  const taskRef = normalizeReference(row.taskRef, "taskRef", "task", sourceRuntime);
  const runRef = normalizeReference(row.runRef, "runRef", "run", sourceRuntime);
  const stepRef = optionalReference(row.stepRef, "stepRef", "step", sourceRuntime);
  if (stepRef && !runRef) fail("runRef", "is required when stepRef is supplied.");
  const contractId = "execution-receipt:" + sourceRuntime + ":" + receiptRef.id;
  if (row.contractId !== undefined && row.contractId !== contractId) {
    fail("contractId", "must be derived from sourceRuntime and the local receipt reference.");
  }
  const outcome = oneOf(row.outcome, "outcome", EXECUTION_RECEIPT_OUTCOMES);
  const verificationStatus = oneOf(row.verificationStatus, "verificationStatus", EXECUTION_VERIFICATION_STATES);
  const startedAtUtc = timestamp(row.startedAtUtc, "startedAtUtc", true);
  const endedAtUtc = timestamp(row.endedAtUtc, "endedAtUtc", true);
  const recordedAtUtc = timestamp(row.recordedAtUtc, "recordedAtUtc", true);
  sameOrLater(endedAtUtc, startedAtUtc, "endedAtUtc");
  sameOrLater(recordedAtUtc, endedAtUtc, "recordedAtUtc");
  const resultHash = hash(row.resultHash, "resultHash");
  let resultRef;
  if (row.resultRef !== undefined && row.resultRef !== null) {
    resultRef = normalizeReference(row.resultRef, "resultRef", undefined, sourceRuntime);
    if (!EXECUTION_RESULT_REF_KINDS.has(resultRef.kind)) {
      fail("resultRef.kind", "must identify a result artifact or delivered message.");
    }
  }
  if (outcome === "completed" && !resultRef && !resultHash) {
    fail("resultRef", "or resultHash is required when an execution receipt reports completed work.");
  }
  const agentId = agent(row.agentId, "agentId");
  const reviewerAgentId = row.reviewerAgentId === undefined || row.reviewerAgentId === null
    ? undefined : agent(row.reviewerAgentId, "reviewerAgentId");
  let verificationRef;
  if (row.verificationRef !== undefined && row.verificationRef !== null) {
    verificationRef = normalizeReference(row.verificationRef, "verificationRef", undefined, sourceRuntime);
    if (!EXECUTION_VERIFICATION_REF_KINDS.has(verificationRef.kind)) {
      fail("verificationRef.kind", "must identify a verification or review record.");
    }
  }
  const verificationAtUtc = timestamp(row.verificationAtUtc, "verificationAtUtc", true, true);
  if (verificationStatus === "passed" || verificationStatus === "failed") {
    if (!reviewerAgentId || !verificationRef || !verificationAtUtc) {
      fail("verificationRef", "a recorded auditor decision requires reviewerAgentId, verificationRef and verificationAtUtc.");
    }
    if (reviewerAgentId === agentId) {
      fail("reviewerAgentId", "must identify an agent other than the worker whose output is being reviewed.");
    }
    sameOrLater(verificationAtUtc, endedAtUtc, "verificationAtUtc");
    sameOrLater(recordedAtUtc, verificationAtUtc, "recordedAtUtc");
  }
  const errorCode = optionalText(row.errorCode, "errorCode", 80);
  if (errorCode && !/^[a-z][a-z0-9_]{0,79}$/.test(errorCode)) {
    fail("errorCode", "must be a sanitized machine-readable code.");
  }
  if (["failed", "blocked", "interrupted"].includes(outcome) && !errorCode) {
    fail("errorCode", "is required for failed, blocked or interrupted execution outcomes.");
  }
  const modelInvocationRefs = normalizeReferenceList(row.modelInvocationRefs, "modelInvocationRefs", "model-invocation", 32);
  const toolInvocationRefs = normalizeReferenceList(row.toolInvocationRefs, "toolInvocationRefs", "tool-invocation", 32);
  const checkpointRefs = normalizeReferenceList(row.checkpointRefs, "checkpointRefs", "checkpoint", 32, sourceRuntime);
  const evidenceRefs = normalizeReferenceList(row.evidenceRefs, "evidenceRefs", "evidence", 64);

  const result = {
    schemaVersion: SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION,
    contractId,
    kind: "execution_receipt",
    sourceRuntime,
    receiptRef,
    taskRef,
    runRef,
    agentId,
    outcome,
    startedAtUtc,
    endedAtUtc,
    recordedAtUtc,
    modelInvocationRefs,
    toolInvocationRefs,
    checkpointRefs,
    evidenceRefs,
    verificationStatus,
  };
  if (stepRef) result.stepRef = stepRef;
  if (resultRef) result.resultRef = resultRef;
  if (resultHash) result.resultHash = resultHash;
  if (reviewerAgentId) result.reviewerAgentId = reviewerAgentId;
  if (verificationRef) result.verificationRef = verificationRef;
  if (verificationAtUtc) result.verificationAtUtc = verificationAtUtc;
  if (errorCode) result.errorCode = errorCode;
  return Object.freeze(result);
}

export function createTaskHandoffEnvelope(input) {
  return normalizeTaskHandoff(input);
}

export function validateTaskHandoffEnvelope(input) {
  normalizeTaskHandoff(input);
  return true;
}

export function createEvidenceHandoffEnvelope(input) {
  return normalizeEvidenceHandoff(input);
}

export function validateEvidenceHandoffEnvelope(input) {
  normalizeEvidenceHandoff(input);
  return true;
}

export function createModelInvocationEnvelope(input) {
  return normalizeModelInvocation(input);
}

export function validateModelInvocationEnvelope(input) {
  normalizeModelInvocation(input);
  return true;
}

export function createExecutionReceiptEnvelope(input) {
  return normalizeExecutionReceipt(input);
}

export function validateExecutionReceiptEnvelope(input) {
  normalizeExecutionReceipt(input);
  return true;
}
