export const DEVICE_RUNNER_PROTOCOL_VERSION = 1;

export const DEVICE_RUNNER_TASK_DEFINITIONS = Object.freeze({
  research: Object.freeze({ label: "Public research", execution: "local", backgroundResumable: true }),
  repository_inspection: Object.freeze({ label: "Repository inspection", execution: "read_only", backgroundResumable: true }),
  code_review: Object.freeze({ label: "Code review", execution: "read_only", backgroundResumable: true }),
  document_processing: Object.freeze({ label: "Document processing", execution: "local", backgroundResumable: true }),
  data_processing: Object.freeze({ label: "Bounded data processing", execution: "local", backgroundResumable: true }),
  patch_proposal: Object.freeze({ label: "Patch proposal", execution: "proposal_only", backgroundResumable: false }),
});

export const DEVICE_RUNNER_TASK_STATES = Object.freeze([
  "queued",
  "claimed",
  "running",
  "paused",
  "needs_approval",
  "completed",
  "failed",
  "cancelled",
]);

export const DEVICE_RUNNER_TERMINAL_STATES = Object.freeze([
  "completed",
  "failed",
  "cancelled",
]);

export const DEVICE_RUNNER_MAX_INPUT_BYTES = 12_000;
export const DEVICE_RUNNER_MAX_CHECKPOINT_BYTES = 8_000;
export const DEVICE_RUNNER_MAX_ATTEMPTS = 3;

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const FORBIDDEN_KEYS = new Set([
  "api_key", "apikey", "access_token", "refresh_token", "authorization", "password",
  "secret", "secrets", "credentials", "private_key", "service_role",
  "shell", "command", "cmd", "exec", "execution", "execute", "eval", "script",
  "run_command", "file_write", "write_file", "repository_write", "deploy",
  "deployment", "merge", "commit", "trade", "trading", "order", "broker",
]);
const FORBIDDEN_KEY_PATTERN = /(^|_)(?:password|secret|secrets|api_key|apikey|access_token|refresh_token|authorization|credentials|private_key|service_role|shell|command|cmd|exec|execution|execute|eval|script|run_command|file_write|write_file|repository_write|deploy|deployment|merge|commit|trade|trading|order|broker)(_|$)/;
const FORBIDDEN_OBJECTIVE = /\\b(?:shell|terminal|run\\s+(?:a\\s+)?command|arbitrary\\s+code\\s+execution|production\\s+deploy(?:ment)?|deploy\\s+to\\s+production|live\\s+trade|paper\\s+trade|place\\s+(?:a\\s+)?(?:buy|sell)\\s+order|broker\\s+order|read\\s+(?:api\\s+)?secrets?)\\b/i;

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function cleanText(value, field, maxLength) {
  if (typeof value !== "string") throw new Error(field + " must be text.");
  const cleaned = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim();
  if (!cleaned || cleaned.length > maxLength) {
    throw new Error(field + " must contain 1 to " + maxLength + " characters.");
  }
  return cleaned;
}

function identifier(value, field) {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) {
    throw new Error(field + " must be a valid opaque identifier.");
  }
  return value;
}

function timestamp(value, field) {
  if (typeof value !== "string" || !TIMESTAMP.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error(field + " must be an ISO-8601 timestamp with a timezone.");
  }
  return new Date(value).toISOString();
}

function assertSafeJson(value, depth = 0) {
  if (depth > 6) throw new Error("Task data exceeds the maximum nesting depth.");
  if (value === null || typeof value === "boolean" || typeof value === "string") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Task data must not contain non-finite numbers.");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) throw new Error("Task data arrays are limited to 100 entries.");
    for (const item of value) assertSafeJson(item, depth + 1);
    return;
  }
  if (!isPlainObject(value)) throw new Error("Task data must contain plain JSON objects only.");
  for (const [key, item] of Object.entries(value)) {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[-\s]/g, "_").toLowerCase();
    if (FORBIDDEN_KEYS.has(normalizedKey) || FORBIDDEN_KEY_PATTERN.test(normalizedKey)) {
      throw new Error("Task data contains a prohibited execution or credential field: " + key + ".");
    }
    assertSafeJson(item, depth + 1);
  }
}

function jsonWithinLimit(value, maxBytes, field) {
  assertSafeJson(value);
  const json = JSON.stringify(value);
  if (new TextEncoder().encode(json).byteLength > maxBytes) {
    throw new Error(field + " exceeds the " + maxBytes + " byte limit.");
  }
  return JSON.parse(json);
}

/**
 * Normalize a user-submitted request before it is sent to the authenticated task broker.
 * Server-side SQL independently repeats all authorization and payload checks.
 */
export function normalizeDeviceRunnerTaskRequest(input) {
  if (!isPlainObject(input)) throw new Error("Device task request must be a JSON object.");
  const taskType = cleanText(input.taskType, "Task type", 40);
  if (!Object.hasOwn(DEVICE_RUNNER_TASK_DEFINITIONS, taskType)) {
    throw new Error("This task type is not enabled for the device runner.");
  }
  const objective = cleanText(input.objective, "Task objective", 500);
  const taskInput = input.input === undefined ? {} : input.input;
  if (!isPlainObject(taskInput)) throw new Error("Task input must be a JSON object.");
  const normalizedInput = jsonWithinLimit(taskInput, DEVICE_RUNNER_MAX_INPUT_BYTES, "Task input");
  return Object.freeze({ taskType, objective, input: normalizedInput });
}

/**
 * Normalize a user-approved task before it is submitted to the authenticated task broker.
 * Keep the task allowlist identical to the server migration.
 */
export function normalizeDeviceRunnerTaskRequest(input) {
  if (!isPlainObject(input)) throw new Error("Device task request must be a JSON object.");
  const taskType = cleanText(input.taskType, "Task type", 40);
  if (!Object.hasOwn(DEVICE_RUNNER_TASK_DEFINITIONS, taskType)) {
    throw new Error("This task type is not enabled for the device runner.");
  }
  const objective = cleanText(input.objective, "Task objective", 500);
  if (FORBIDDEN_OBJECTIVE.test(objective)) {
    throw new Error("Device tasks cannot request shell, command execution, credential access, trading or production operations.");
  }
  const taskInput = input.input === undefined ? {} : input.input;
  if (!isPlainObject(taskInput)) throw new Error("Task input must be a JSON object.");
  return Object.freeze({
    taskType,
    objective,
    input: jsonWithinLimit(taskInput, DEVICE_RUNNER_MAX_INPUT_BYTES, "Task input"),
  });
}

/**
 * Validate a task returned by the authenticated task broker.
 * Only a server-claimed task with matching account/device approval is executable.
 * This module never executes commands, writes repositories, deploys or trades.
 */
export function normalizeDeviceRunnerTask(input, options = {}) {
  if (!isPlainObject(input)) throw new Error("Device task must be a JSON object.");

  if (input.protocolVersion !== DEVICE_RUNNER_PROTOCOL_VERSION) {
    throw new Error("The device task protocol version is not supported.");
  }
  const taskId = identifier(input.taskId, "Task ID");
  const accountId = identifier(input.accountId, "Account ID");
  const deviceId = identifier(input.deviceId, "Device ID");
  const taskType = cleanText(input.taskType, "Task type", 40);
  const definition = DEVICE_RUNNER_TASK_DEFINITIONS[taskType];
  if (!definition) throw new Error("This task type is not enabled for the device runner.");

  const objective = cleanText(input.objective, "Task objective", 500);
  const status = cleanText(input.status, "Task status", 24);
  if (status !== "claimed") throw new Error("The device may execute only a task atomically claimed by the server.");

  if (!isPlainObject(input.approval) || input.approval.status !== "approved") {
    throw new Error("The task requires explicit user approval before device execution.");
  }
  const approvedByAccountId = identifier(input.approval.approvedByAccountId, "Approving account ID");
  if (approvedByAccountId !== accountId) {
    throw new Error("The task approval does not belong to its owning account.");
  }
  const approvedAt = timestamp(input.approval.approvedAt, "Approval time");

  if (!isPlainObject(input.lease)) throw new Error("A server-issued device lease is required.");
  const leaseOwner = identifier(input.lease.ownerDeviceId, "Lease owner device ID");
  if (leaseOwner !== deviceId) throw new Error("The task lease belongs to a different device.");
  const leaseToken = input.lease.token;
  if (typeof leaseToken !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leaseToken)) {
    throw new Error("The server-issued device lease token is invalid.");
  }
  const leaseExpiresAt = timestamp(input.lease.expiresAt, "Lease expiry");

  const createdAt = timestamp(input.createdAt, "Creation time");
  const expiresAt = timestamp(input.expiresAt, "Task expiry");
  const now = options.now === undefined ? Date.now() : Number(options.now);
  if (!Number.isFinite(now)) throw new Error("The validation clock must be finite.");
  const createdAtMs = Date.parse(createdAt);
  const expiresAtMs = Date.parse(expiresAt);
  const leaseExpiresAtMs = Date.parse(leaseExpiresAt);
  if (expiresAtMs <= createdAtMs || expiresAtMs <= now) {
    throw new Error("The task is expired or has an invalid expiry window.");
  }
  if (leaseExpiresAtMs <= now || leaseExpiresAtMs > expiresAtMs) {
    throw new Error("The device lease is expired or outlives the task.");
  }
  if (Date.parse(approvedAt) < createdAtMs || Date.parse(approvedAt) > now) {
    throw new Error("The approval time is outside the task's valid lifetime.");
  }

  const attempt = input.attempt === undefined ? 1 : input.attempt;
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > DEVICE_RUNNER_MAX_ATTEMPTS) {
    throw new Error("Task attempt must be between 1 and " + DEVICE_RUNNER_MAX_ATTEMPTS + ".");
  }

  const taskInput = input.input === undefined ? {} : input.input;
  if (!isPlainObject(taskInput)) throw new Error("Task input must be a JSON object.");
  const normalizedInput = jsonWithinLimit(taskInput, DEVICE_RUNNER_MAX_INPUT_BYTES, "Task input");

  return Object.freeze({
    protocolVersion: DEVICE_RUNNER_PROTOCOL_VERSION,
    taskId,
    accountId,
    deviceId,
    taskType,
    objective,
    input: normalizedInput,
    status,
    approval: Object.freeze({ status: "approved", approvedByAccountId, approvedAt }),
    lease: Object.freeze({ ownerDeviceId: leaseOwner, expiresAt: leaseExpiresAt, token: leaseToken }),
    createdAt,
    expiresAt,
    attempt,
    executionPolicy: Object.freeze({
      shell: false,
      arbitraryCodeExecution: false,
      repositoryWrite: false,
      deployment: false,
      credentialAccess: false,
      brokerExecution: false,
      outputOnly: definition.execution === "proposal_only",
    }),
    capability: definition,
  });
}

export function normalizeDeviceRunnerCheckpoint(input, task) {
  if (!isPlainObject(input)) throw new Error("Checkpoint must be a JSON object.");
  if (!task || !isPlainObject(task)) throw new Error("A validated task is required for checkpoint validation.");

  const taskId = identifier(input.taskId, "Checkpoint task ID");
  const accountId = identifier(input.accountId, "Checkpoint account ID");
  const deviceId = identifier(input.deviceId, "Checkpoint device ID");
  if (taskId !== task.taskId || accountId !== task.accountId || deviceId !== task.deviceId) {
    throw new Error("Checkpoint ownership does not match the active task.");
  }
  if (!Number.isInteger(input.sequence) || input.sequence < 1) {
    throw new Error("Checkpoint sequence must be a positive integer.");
  }
  if (typeof input.progress !== "number" || !Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100) {
    throw new Error("Checkpoint progress must be between 0 and 100.");
  }
  const stage = cleanText(input.stage, "Checkpoint stage", 120);
  const savedAt = timestamp(input.savedAt, "Checkpoint time");
  if (Date.parse(savedAt) < Date.parse(task.createdAt) || Date.parse(savedAt) > Date.parse(task.expiresAt)) {
    throw new Error("Checkpoint time must be within the task lifetime.");
  }
  const data = input.data === undefined ? {} : input.data;
  if (!isPlainObject(data)) throw new Error("Checkpoint data must be a JSON object.");
  const normalizedData = jsonWithinLimit(data, DEVICE_RUNNER_MAX_CHECKPOINT_BYTES, "Checkpoint data");

  return Object.freeze({
    protocolVersion: DEVICE_RUNNER_PROTOCOL_VERSION,
    taskId,
    accountId,
    deviceId,
    sequence: input.sequence,
    progress: input.progress,
    stage,
    savedAt,
    data: normalizedData,
  });
}

const ALLOWED_TRANSITIONS = Object.freeze({
  queued: Object.freeze(["claimed", "cancelled"]),
  claimed: Object.freeze(["running", "queued", "failed", "cancelled"]),
  running: Object.freeze(["paused", "completed", "failed", "cancelled"]),
  paused: Object.freeze(["queued", "cancelled"]),
  needs_approval: Object.freeze(["queued", "cancelled"]),
  completed: Object.freeze([]),
  failed: Object.freeze([]),
  cancelled: Object.freeze([]),
});

export function canTransitionDeviceRunnerTask(from, to) {
  return Boolean(ALLOWED_TRANSITIONS[from]?.includes(to));
}

export function assertDeviceRunnerTaskTransition(from, to) {
  if (!canTransitionDeviceRunnerTask(from, to)) {
    throw new Error("Invalid device task state transition: " + from + " -> " + to + ".");
  }
  return Object.freeze({ from, to });
}
