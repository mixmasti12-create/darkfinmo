export const AGENT_OS_CLOUD_JOB_TYPES = Object.freeze({
  finance_research: Object.freeze({ label: "Finance research", agentId: "data-scout" }),
  finance_calculation: Object.freeze({ label: "Finance calculation", agentId: "quant-strategist" }),
  risk_review: Object.freeze({ label: "Risk review", agentId: "risk-auditor" }),
  forecast_review: Object.freeze({ label: "Forecast review", agentId: "risk-auditor" }),
});

const MAX_INPUT_BYTES = 12_000;
const FORBIDDEN_REQUEST = /\b(?:place|execute|submit|route|send)\s+(?:a\s+)?(?:live\s+)?(?:(?:buy|sell|short|cover)\s+)?(?:trade|order)s?\b|\b(?:change|read|reveal|export|rotate|write|access)\s+(?:api\s+)?(?:secrets?|passwords?|credentials?|tokens?)\b|\b(?:shell|terminal|arbitrary code execution|production deploy(?:ment)?|deploy to production)\b/i;
const SENSITIVE_KEYS = new Set([
  "password", "secret", "api_key", "apikey", "access_token",
  "refresh_token", "authorization", "service_role", "private_key",
]);

function cleanText(value, field, maxLength) {
  if (typeof value !== "string") throw new Error(field + " must be text.");
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!text || text.length > maxLength) throw new Error(field + " must contain 1 to " + maxLength + " characters.");
  return text;
}

function assertSafeJson(value, depth = 0) {
  if (depth > 6) throw new Error("Task input exceeds the maximum nested-object depth.");
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return;
  if (Array.isArray(value)) {
    if (value.length > 100) throw new Error("Task input arrays are limited to 100 entries.");
    for (const item of value) assertSafeJson(item, depth + 1);
    return;
  }
  if (typeof value !== "object") throw new Error("Task input must contain JSON values only.");
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key.replace(/[-\s]/g, "_").toLowerCase())) {
      throw new Error("Task input must not contain credentials or secret fields.");
    }
    assertSafeJson(item, depth + 1);
  }
}

export function normalizeAgentOSCloudJob(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Cloud task request must be an object.");
  }
  const taskType = cleanText(input.taskType, "Task type", 40);
  const definition = AGENT_OS_CLOUD_JOB_TYPES[taskType];
  if (!definition) throw new Error("This task type is not supported by the cloud queue.");
  const requestedAgentId = definition.agentId;
  if (input.requestedAgentId !== undefined && input.requestedAgentId !== requestedAgentId) {
    throw new Error("The requested agent does not match this task type.");
  }
  const objective = cleanText(input.objective, "Task objective", 500);
  if (FORBIDDEN_REQUEST.test(objective)) {
    throw new Error("The cloud queue accepts research and review tasks only; trading, credential access and production operations are prohibited.");
  }
  const payload = input.input === undefined ? {} : input.input;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Task input must be a JSON object.");
  }
  assertSafeJson(payload);
  const inputJson = JSON.stringify(payload);
  if (new TextEncoder().encode(inputJson).byteLength > MAX_INPUT_BYTES) {
    throw new Error("Task input exceeds the 12 KB cloud queue limit.");
  }
  return Object.freeze({
    taskType,
    requestedAgentId,
    objective,
    input: JSON.parse(inputJson),
    executionPolicy: "manual_only",
  });
}

export const AGENT_OS_CLOUD_QUEUE_MAX_INPUT_BYTES = MAX_INPUT_BYTES;
