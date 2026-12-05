const TASK_TYPES = new Set([
  "research",
  "repository_inspection",
  "code_review",
  "document_processing",
  "data_processing",
  "patch_proposal",
]);

const AGENT_BY_TASK_TYPE = Object.freeze({
  research: "data-scout",
  repository_inspection: "data-scout",
  code_review: "risk-auditor",
  document_processing: "data-scout",
  data_processing: "quant-strategist",
  patch_proposal: "commander",
});

const FORBIDDEN_KEYS = /(^|_)(password|secret|secrets|api_key|apikey|access_token|refresh_token|authorization|credentials|private_key|service_role|shell|command|cmd|exec|execution|execute|eval|script|run_command|file_write|write_file|repository_write|deploy|deployment|merge|commit|trade|trading|order|broker)(_|$)/i;

function byteLength(value) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function validateJson(value, depth = 0) {
  if (depth > 6) throw new Error("Device task input is nested too deeply.");
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Device task input contains a non-finite number.");
    return;
  }
  if (typeof value === "string") {
    if (value.length > 8_000) throw new Error("A device task input string exceeds 8,000 characters.");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) throw new Error("Device task input arrays are limited to 100 values.");
    for (const item of value) validateJson(item, depth + 1);
    return;
  }
  if (!value || typeof value !== "object") throw new Error("Device task input must be JSON data.");
  const entries = Object.entries(value);
  if (entries.length > 80) throw new Error("A device task input object contains too many fields.");
  for (const [key, item] of entries) {
    const normalized = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[- ]/g, "_").toLowerCase();
    if (FORBIDDEN_KEYS.test(normalized)) throw new Error("Device task input contains a blocked operation or credential field.");
    validateJson(item, depth + 1);
  }
}

export function validateDeviceRunnerEnqueue(taskType, objective, input = {}) {
  if (typeof taskType !== "string" || !TASK_TYPES.has(taskType)) {
    throw new Error("Select one of the approved Android task types.");
  }
  if (typeof objective !== "string" || !objective.trim() || objective.trim().length > 500) {
    throw new Error("The task objective must contain 1 to 500 characters.");
  }
  if (/(^|[^a-z0-9_])(shell|terminal|run\s+(a\s+)?command|execute\s+arbitrary\s+code|arbitrary\s+code\s+execution|production\s+deploy(ment)?|deploy\s+to\s+production|deploy(ment)?[a-z0-9_\s-]{0,80}production|live\s+trade|paper\s+trade|place\s+(a\s+)?(live\s+)?(buy|sell)\s+order|broker\s+order|read\s+(?:(?:api|account|private)\s+)?secrets?)([^a-z0-9_]|$)/i.test(objective)) {
    throw new Error("The task objective asks for a blocked execution or trading operation.");
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Task context must be a JSON object.");
  }
  validateJson(input);
  const clean = JSON.parse(JSON.stringify(input));
  if (byteLength(clean) > 12_000) throw new Error("Task context exceeds the 12 KiB database limit.");
  return Object.freeze({ taskType, objective: objective.trim(), input: clean });
}

export function validateDeviceRunnerTask(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The Android runner returned an invalid task.");
  }
  const task = value;
  if (task.protocolVersion !== 1
    || typeof task.taskId !== "string" || !/^[0-9a-f-]{36}$/i.test(task.taskId)
    || typeof task.objective !== "string" || task.objective.trim().length < 1 || task.objective.length > 500
    || typeof task.taskType !== "string" || !TASK_TYPES.has(task.taskType)
    || !task.input || typeof task.input !== "object" || Array.isArray(task.input)) {
    throw new Error("The Android task is outside the approved protocol.");
  }
  validateJson(task.input);
  const encoded = JSON.stringify(task.input);
  if (byteLength(task.input) > 12_000) throw new Error("The Android task input exceeds the database limit.");
  return Object.freeze({
    protocolVersion: 1,
    taskId: task.taskId,
    taskType: task.taskType,
    objective: task.objective.trim(),
    input: JSON.parse(encoded),
    attempt: Number.isInteger(task.attempt) ? Math.max(1, Math.min(3, task.attempt)) : 1,
    expiresAt: typeof task.expiresAt === "string" ? task.expiresAt.slice(0, 40) : "",
  });
}

function cleanString(value, max, fallback = "") {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : fallback;
}


const CANONICAL_TASK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Convert an account-owned canonical task into the safe parent reference accepted
 * by enqueue_device_runner_task. The SQL linker resolves entity_task_id against
 * entity_core_tasks.client_task_id (not the canonical UUID).
 */
export function normalizeEntityCoreTaskLink(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Select a valid account task before linking Android work.");
  }
  const canonicalTaskId = cleanString(value.taskId, 36);
  if (!CANONICAL_TASK_UUID.test(canonicalTaskId)) {
    throw new Error("The selected Entity Core task has an invalid canonical ID.");
  }
  const clientTaskId = cleanString(value.clientTaskId, 120);
  if (!clientTaskId) {
    throw new Error("The selected Entity Core task has an invalid client reference.");
  }
  const objective = cleanString(value.objective, 500);
  const status = cleanString(value.status, 32);
  const capabilityId = cleanString(value.capabilityId, 120);
  if (!objective || !status || !capabilityId) {
    throw new Error("The selected Entity Core task is missing required link metadata.");
  }
  const conversationId = cleanString(value.conversationId, 120) || null;
  const summary = cleanString(value.summary, 500);
  const entityCoreTask = {
    taskId: canonicalTaskId,
    clientTaskId,
    capabilityId,
    objective,
    status,
    ...(summary ? { summary } : {}),
  };
  const context = { entityCoreTask };
  validateJson(context);
  if (byteLength(context) > 2_048) throw new Error("The selected task reference exceeds the Android link limit.");
  return Object.freeze({
    canonicalTaskId,
    entityTaskId: clientTaskId,
    entityConversationId: conversationId,
    context: Object.freeze({ entityCoreTask: Object.freeze(entityCoreTask) }),
  });
}

function cleanStringArray(value, limit, maxChars) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).map((item) => cleanString(item, maxChars)).filter(Boolean);
}

function collectSuppliedUrls(value, urls = new Set()) {
  if (typeof value === "string") {
    const matches = value.match(/https:\/\/[^\s<>"']+/g) ?? [];
    for (const match of matches) {
      const cleaned = match.replace(/[),.;!?]+$/g, "");
      try {
        const url = new URL(cleaned);
        if (url.protocol === "https:" && !url.username && !url.password) urls.add(url.toString());
      } catch {
        // Malformed or non-public URLs are not source evidence.
      }
    }
  } else if (Array.isArray(value)) {
    for (const item of value) collectSuppliedUrls(item, urls);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectSuppliedUrls(item, urls);
  }
  return urls;
}
/**
 * Keep only the database-safe result fields. The database independently checks
 * the JSON object, size and blocked-key rules before accepting completion.
 */
export function normalizeDeviceRunnerResult(value, task, model = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The local model returned an invalid task report.");
  }
  const suppliedUrls = collectSuppliedUrls(task.input);
  const result = {
    summary: cleanString(value.summary, 1_200),
    findings: Array.isArray(value.findings) ? value.findings.slice(0, 6).map((item) => ({
      title: cleanString(item?.title, 120),
      detail: cleanString(item?.detail, 480),
      evidence: cleanString(item?.evidence, 320),
    })).filter((item) => item.title && item.detail) : [],
    risks: cleanStringArray(value.risks, 6, 240),
    sources: Array.isArray(value.sources) ? value.sources.slice(0, 6).map((item) => ({
      title: cleanString(item?.title, 140),
      url: cleanString(item?.url, 500),
      status: "user_supplied_not_verified",
    })).filter((item) => item.title && item.url && suppliedUrls.has(item.url)) : [],
    recommendations: cleanStringArray(value.recommendations, 6, 240),
    limitations: cleanStringArray(value.limitations, 8, 240),
    proposedPatch: task.taskType === "patch_proposal"
      ? cleanString(value.proposedPatch, 5_000)
      : "",
    agentId: AGENT_BY_TASK_TYPE[task.taskType],
    modelProvider: cleanString(model.providerId, 80, "browser-webgpu"),
    modelId: cleanString(model.modelId, 120),
    runtimeLocation: "browser",
    cloudFallbackUsed: false,
    completedAt: new Date().toISOString(),
  };
  if (!result.summary) throw new Error("The local model did not provide a task summary.");
  if (byteLength(result) > 11_500) throw new Error("The task report exceeds the safe result limit.");
  validateJson(result);
  return result;
}

export function getDeviceRunnerAgentForTask(taskType) {
  return AGENT_BY_TASK_TYPE[taskType] ?? null;
}
