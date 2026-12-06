/**
 * Read-only handoff metadata contracts shared by DarkFinMo runtimes.
 *
 * These envelopes are projections/references, not a shared task ledger,
 * evidence store, Model Centre, executor or authorization mechanism.
 * Never place task inputs, evidence bodies, prompts, model outputs, credentials,
 * raw provider errors or private memory in these records.
 */
export const SHARED_HANDOFF_SCHEMA_VERSION = 1;

const RUNTIMES = new Set(["node-agent-os", "browser-agent-os", "entity-core", "android-device"]);
const TASK_STATES = new Set([
  "requested", "accepted", "queued", "running", "waiting",
  "completed", "blocked", "failed", "cancelled", "expired",
]);
const EXECUTION_POLICIES = new Set(["foreground_user_initiated", "manual_only", "session_only"]);
const APPROVAL_GATES = new Set([
  "none", "approved-task", "user-action", "model-opt-in", "commander-human-review",
]);
const FRESHNESS = new Set(["fresh", "stale", "expired", "unknown"]);
const VERIFICATION = new Set(["not_required", "pending", "passed", "failed", "vetoed"]);
const MODEL_STATES = new Set(["requested", "started", "succeeded", "failed", "blocked", "cancelled"]);
const SAFETY_DISPOSITIONS = new Set(["not_evaluated", "allowed", "redacted", "refused", "review_required", "blocked"]);
const EXECUTION_LOCATIONS = new Set(["browser", "node_local_agent_os", "paired_local_device", "serverless_function", "unknown"]);
const SHA256 = /^sha256:[a-f0-9]{64}$/i;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,179}$/;

function fail(field, message) {
  throw new TypeError(field + ": " + message);
}

function text(value, field, max = 180) {
  if (typeof value !== "string") fail(field, "must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max || !SAFE_ID.test(result)) {
    fail(field, "must be a safe identifier of 1 to " + max + " characters.");
  }
  return result;
}

function description(value, field, max = 240) {
  if (typeof value !== "string") fail(field, "must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) fail(field, "must contain 1 to " + max + " characters.");
  return result;
}

function optionalText(value, field, max = 180) {
  if (value === undefined || value === null || value === "") return null;
  return text(value, field, max);
}

function optionalDate(value, field) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) {
    fail(field, "must be an ISO-8601 timestamp with an explicit timezone.");
  }
  return new Date(value).toISOString();
}

function hash(value, field, optional = true) {
  if ((value === undefined || value === null || value === "") && optional) return null;
  if (typeof value !== "string" || !SHA256.test(value)) fail(field, "must be a sha256-prefixed hexadecimal digest.");
  return value.toLowerCase();
}

function runtime(value, field) {
  const result = text(value, field, 40);
  if (!RUNTIMES.has(result)) fail(field, "is not a registered DarkFinMo runtime.");
  return result;
}

function enumValue(value, field, values, fallback) {
  const selected = value === undefined || value === null ? fallback : value;
  if (typeof selected !== "string" || !values.has(selected)) fail(field, "is not a supported handoff state.");
  return selected;
}

function idList(value, field, limit = 40, maxLength = 180) {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value) || value.length > limit) fail(field, "must be an array of at most " + limit + " identifiers.");
  const result = value.map((item, index) => text(item, field + "[" + index + "]", maxLength));
  if (new Set(result).size !== result.length) fail(field, "cannot contain duplicate identifiers.");
  return Object.freeze(result);
}

function exactKeys(input, allowed, field) {
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) fail(field, "contains unsupported field " + key + ".");
  }
}

function objectInput(input, field) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail(field, "must be an object.");
}

const TASK_KEYS = new Set([
  "schemaVersion", "handoffId", "sourceRuntime", "targetRuntime", "missionId",
  "taskId", "parentTaskId", "requestingAgentId", "assignedAgentId", "taskType",
  "capabilityId", "status", "inputContractId", "inputHash", "outputContractId",
  "outputHash", "executionPolicy", "approvalGate", "idempotencyKey",
  "correlationId", "checkpointRef", "deadlineAt", "leaseExpiresAt",
  "createdAt", "updatedAt",
]);

export function normalizeTaskHandoffEnvelope(input) {
  objectInput(input, "taskHandoff");
  exactKeys(input, TASK_KEYS, "taskHandoff");
  if (input.schemaVersion !== undefined && input.schemaVersion !== SHARED_HANDOFF_SCHEMA_VERSION) {
    fail("schemaVersion", "is not supported.");
  }
  const taskType = optionalText(input.taskType, "taskType", 120);
  const capabilityId = optionalText(input.capabilityId, "capabilityId", 160);
  if (!taskType && !capabilityId) fail("taskType", "taskType or capabilityId must be supplied.");
  const result = {
    schemaVersion: SHARED_HANDOFF_SCHEMA_VERSION,
    handoffId: text(input.handoffId, "handoffId", 180),
    sourceRuntime: runtime(input.sourceRuntime, "sourceRuntime"),
    targetRuntime: runtime(input.targetRuntime, "targetRuntime"),
    missionId: optionalText(input.missionId, "missionId"),
    taskId: text(input.taskId, "taskId", 180),
    parentTaskId: optionalText(input.parentTaskId, "parentTaskId"),
    requestingAgentId: optionalText(input.requestingAgentId, "requestingAgentId", 80),
    assignedAgentId: optionalText(input.assignedAgentId, "assignedAgentId", 80),
    taskType,
    capabilityId,
    status: enumValue(input.status, "status", TASK_STATES),
    inputContractId: optionalText(input.inputContractId, "inputContractId", 200),
    inputHash: hash(input.inputHash, "inputHash"),
    outputContractId: optionalText(input.outputContractId, "outputContractId", 200),
    outputHash: hash(input.outputHash, "outputHash"),
    executionPolicy: enumValue(input.executionPolicy, "executionPolicy", EXECUTION_POLICIES, "manual_only"),
    approvalGate: enumValue(input.approvalGate, "approvalGate", APPROVAL_GATES, "none"),
    idempotencyKey: optionalText(input.idempotencyKey, "idempotencyKey", 180),
    correlationId: optionalText(input.correlationId, "correlationId", 180),
    checkpointRef: optionalText(input.checkpointRef, "checkpointRef", 240),
    deadlineAt: optionalDate(input.deadlineAt, "deadlineAt"),
    leaseExpiresAt: optionalDate(input.leaseExpiresAt, "leaseExpiresAt"),
    createdAt: optionalDate(input.createdAt, "createdAt"),
    updatedAt: optionalDate(input.updatedAt, "updatedAt"),
  };
  if (!result.createdAt || !result.updatedAt) fail("createdAt", "createdAt and updatedAt are required.");
  return Object.freeze(result);
}

const EVIDENCE_KEYS = new Set([
  "schemaVersion", "handoffId", "sourceRuntime", "targetRuntime", "artifactId",
  "missionId", "taskId", "ownerAgentId", "artifactType", "contentHash",
  "sourceRef", "sourceUrl", "sourcePublisher", "sourceDomain", "sourcePublishedAt",
  "eventAt", "observedAt", "retrievedAt", "freshness", "evidenceRefs",
  "verificationStatus", "reviewerAgentId", "vetoRef", "createdAt",
]);

function safePublicUrl(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 2000) fail("sourceUrl", "must be a public HTTPS URL.");
  let url;
  try { url = new URL(value); } catch { fail("sourceUrl", "must be a public HTTPS URL."); }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname || url.hostname === "localhost") {
    fail("sourceUrl", "must be a public HTTPS URL without embedded credentials.");
  }
  return url.toString();
}

export function normalizeEvidenceArtifactHandoff(input) {
  objectInput(input, "evidenceHandoff");
  exactKeys(input, EVIDENCE_KEYS, "evidenceHandoff");
  if (input.schemaVersion !== undefined && input.schemaVersion !== SHARED_HANDOFF_SCHEMA_VERSION) {
    fail("schemaVersion", "is not supported.");
  }
  const verificationStatus = enumValue(input.verificationStatus, "verificationStatus", VERIFICATION, "pending");
  const reviewerAgentId = optionalText(input.reviewerAgentId, "reviewerAgentId", 80);
  if (verificationStatus === "passed" && !reviewerAgentId) {
    fail("reviewerAgentId", "is required when verificationStatus is passed.");
  }
  const result = {
    schemaVersion: SHARED_HANDOFF_SCHEMA_VERSION,
    handoffId: text(input.handoffId, "handoffId", 180),
    sourceRuntime: runtime(input.sourceRuntime, "sourceRuntime"),
    targetRuntime: input.targetRuntime == null || input.targetRuntime === "" ? null : runtime(input.targetRuntime, "targetRuntime"),
    artifactId: text(input.artifactId, "artifactId", 180),
    missionId: optionalText(input.missionId, "missionId"),
    taskId: optionalText(input.taskId, "taskId"),
    ownerAgentId: text(input.ownerAgentId, "ownerAgentId", 80),
    artifactType: text(input.artifactType, "artifactType", 100),
    contentHash: hash(input.contentHash, "contentHash", false),
    sourceRef: optionalText(input.sourceRef, "sourceRef", 240),
    sourceUrl: safePublicUrl(input.sourceUrl),
    sourcePublisher: input.sourcePublisher == null || input.sourcePublisher === "" ? null : description(input.sourcePublisher, "sourcePublisher", 160),
    sourceDomain: optionalText(input.sourceDomain, "sourceDomain", 180),
    sourcePublishedAt: optionalDate(input.sourcePublishedAt, "sourcePublishedAt"),
    eventAt: optionalDate(input.eventAt, "eventAt"),
    observedAt: optionalDate(input.observedAt, "observedAt"),
    retrievedAt: optionalDate(input.retrievedAt, "retrievedAt"),
    freshness: enumValue(input.freshness, "freshness", FRESHNESS, "unknown"),
    evidenceRefs: idList(input.evidenceRefs, "evidenceRefs", 40),
    verificationStatus,
    reviewerAgentId,
    vetoRef: optionalText(input.vetoRef, "vetoRef", 180),
    createdAt: optionalDate(input.createdAt, "createdAt"),
  };
  if (!result.createdAt) fail("createdAt", "is required.");
  if (verificationStatus === "vetoed" && !result.vetoRef) {
    fail("vetoRef", "is required when verificationStatus is vetoed.");
  }
  return Object.freeze(result);
}

const MODEL_KEYS = new Set([
  "schemaVersion", "invocationId", "runtime", "agentId", "taskId", "stepId",
  "providerId", "modelId", "modelVersion", "promptTemplateId", "promptTemplateHash",
  "inputContractId", "outputContractId", "inputHash", "outputHash", "status",
  "createdAt", "startedAt", "completedAt", "usage", "latencyMs", "safetyDisposition",
  "errorCode", "retryAttempt", "executionLocation", "cloudFallbackUsed",
]);

function normalizeUsage(input) {
  if (input === undefined || input === null) return null;
  objectInput(input, "usage");
  exactKeys(input, new Set(["promptTokens", "generatedTokens", "totalTokens"]), "usage");
  const usage = {};
  for (const key of ["promptTokens", "generatedTokens", "totalTokens"]) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (!Number.isSafeInteger(value) || value < 0) fail("usage." + key, "must be a non-negative safe integer.");
    usage[key] = value;
  }
  return Object.freeze(usage);
}

export function normalizeModelInvocationHandoff(input) {
  objectInput(input, "modelInvocation");
  exactKeys(input, MODEL_KEYS, "modelInvocation");
  if (input.schemaVersion !== undefined && input.schemaVersion !== SHARED_HANDOFF_SCHEMA_VERSION) {
    fail("schemaVersion", "is not supported.");
  }
  const promptTemplateId = text(input.promptTemplateId, "promptTemplateId", 160);
  const promptTemplateHash = hash(input.promptTemplateHash, "promptTemplateHash", false);
  const latencyMs = input.latencyMs == null ? null : input.latencyMs;
  if (latencyMs !== null && (!Number.isSafeInteger(latencyMs) || latencyMs < 0)) {
    fail("latencyMs", "must be a non-negative safe integer.");
  }
  const retryAttempt = input.retryAttempt ?? 0;
  if (!Number.isInteger(retryAttempt) || retryAttempt < 0 || retryAttempt > 10) fail("retryAttempt", "must be from zero to ten.");
  const cloudFallbackUsed = input.cloudFallbackUsed ?? false;
  if (typeof cloudFallbackUsed !== "boolean") fail("cloudFallbackUsed", "must be boolean.");
  const safetyDisposition = enumValue(input.safetyDisposition, "safetyDisposition", SAFETY_DISPOSITIONS, "not_evaluated");
  const executionLocation = enumValue(input.executionLocation, "executionLocation", EXECUTION_LOCATIONS, "unknown");
  const errorCode = optionalText(input.errorCode, "errorCode", 100);
  if (errorCode && !/^[a-z][a-z0-9_.-]{0,99}$/.test(errorCode)) fail("errorCode", "must be a stable machine-readable code, not a raw error message.");
  const status = enumValue(input.status, "status", MODEL_STATES);
  const createdAt = optionalDate(input.createdAt, "createdAt");
  if (!createdAt) fail("createdAt", "is required.");
  return Object.freeze({
    schemaVersion: SHARED_HANDOFF_SCHEMA_VERSION,
    invocationId: text(input.invocationId, "invocationId", 180),
    runtime: runtime(input.runtime, "runtime"),
    agentId: text(input.agentId, "agentId", 80),
    taskId: optionalText(input.taskId, "taskId", 180),
    stepId: optionalText(input.stepId, "stepId", 180),
    providerId: text(input.providerId, "providerId", 100),
    modelId: text(input.modelId, "modelId", 180),
    modelVersion: optionalText(input.modelVersion, "modelVersion", 100),
    promptTemplateId,
    promptTemplateHash,
    inputContractId: text(input.inputContractId, "inputContractId", 200),
    outputContractId: text(input.outputContractId, "outputContractId", 200),
    inputHash: hash(input.inputHash, "inputHash"),
    outputHash: hash(input.outputHash, "outputHash"),
    status,
    createdAt,
    startedAt: optionalDate(input.startedAt, "startedAt"),
    completedAt: optionalDate(input.completedAt, "completedAt"),
    usage: normalizeUsage(input.usage),
    latencyMs,
    safetyDisposition,
    errorCode,
    retryAttempt,
    executionLocation,
    cloudFallbackUsed,
  });
}

export function createTaskHandoffRegistry(records) {
  if (!Array.isArray(records) || records.length > 2000) fail("taskHandoffs", "must be an array of at most 2,000 records.");
  const result = records.map(normalizeTaskHandoffEnvelope);
  const seen = new Set();
  for (const item of result) {
    if (seen.has(item.handoffId)) fail("taskHandoffs", "contains a duplicate handoffId.");
    seen.add(item.handoffId);
  }
  return Object.freeze(result);
}

export function createEvidenceHandoffRegistry(records) {
  if (!Array.isArray(records) || records.length > 4000) fail("evidenceHandoffs", "must be an array of at most 4,000 records.");
  const result = records.map(normalizeEvidenceArtifactHandoff);
  const seen = new Set();
  for (const item of result) {
    if (seen.has(item.handoffId)) fail("evidenceHandoffs", "contains a duplicate handoffId.");
    seen.add(item.handoffId);
  }
  return Object.freeze(result);
}

export function createModelInvocationRegistry(records) {
  if (!Array.isArray(records) || records.length > 4000) fail("modelInvocations", "must be an array of at most 4,000 records.");
  const result = records.map(normalizeModelInvocationHandoff);
  const seen = new Set();
  for (const item of result) {
    if (seen.has(item.invocationId)) fail("modelInvocations", "contains a duplicate invocationId.");
    seen.add(item.invocationId);
  }
  return Object.freeze(result);
}
