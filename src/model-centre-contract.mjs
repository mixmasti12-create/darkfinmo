const PROVIDER_DEFINITIONS = Object.freeze({
  "webllm-browser": Object.freeze({
    runtimeName: "WebLLM",
    executionLocation: "browser-device",
    locality: "device-local",
    capabilities: Object.freeze({
      chat: true,
      streaming: true,
      structuredOutput: Object.freeze(["json-object"]),
      toolCalling: false,
      vision: false,
      embeddings: false,
    }),
    activationPolicy: "explicit-user-action",
    networkPolicy: "download-after-explicit-user-action; inference-local",
  }),
  "ollama-loopback": Object.freeze({
    runtimeName: "Ollama",
    executionLocation: "node-loopback",
    locality: "node-local",
    capabilities: Object.freeze({
      chat: true,
      streaming: false,
      structuredOutput: Object.freeze(["json-schema"]),
      toolCalling: false,
      vision: false,
      embeddings: false,
    }),
    activationPolicy: "preinstalled-user-managed",
    networkPolicy: "loopback-only",
  }),
  "llama-cpp-loopback": Object.freeze({
    runtimeName: "llama.cpp",
    executionLocation: "node-loopback",
    locality: "node-local",
    capabilities: Object.freeze({
      chat: true,
      streaming: false,
      structuredOutput: Object.freeze(["json-schema"]),
      toolCalling: false,
      vision: false,
      embeddings: false,
    }),
    activationPolicy: "preinstalled-user-managed",
    networkPolicy: "loopback-only",
  }),
});

const PROVIDER_IDS = Object.freeze(Object.keys(PROVIDER_DEFINITIONS));

function fail(message) {
  throw new TypeError(message);
}

function cleanText(value, field, max = 180) {
  if (typeof value !== "string") fail(field + " must be a string.");
  const text = value.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (!text || text.length > max) fail(field + " must contain 1 to " + max + " characters.");
  return text;
}

function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function cleanStringArray(value, maxItems = 12) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value
    .filter(item => typeof item === "string")
    .map(item => item.trim().slice(0, 80))
    .filter(Boolean))].slice(0, maxItems);
}

export function listModelProviderDefinitions() {
  return PROVIDER_IDS.map(providerId => {
    const definition = PROVIDER_DEFINITIONS[providerId];
    return {
      providerId,
      runtimeName: definition.runtimeName,
      executionLocation: definition.executionLocation,
      locality: definition.locality,
      capabilities: {
        ...definition.capabilities,
        structuredOutput: [...definition.capabilities.structuredOutput],
      },
      activationPolicy: definition.activationPolicy,
      networkPolicy: definition.networkPolicy,
    };
  });
}

export function getModelProviderDefinition(providerId) {
  const definition = listModelProviderDefinitions().find(item => item.providerId === providerId);
  if (!definition) fail("Unknown local model provider.");
  return definition;
}

export function createModelRef(providerId, modelId) {
  if (!Object.hasOwn(PROVIDER_DEFINITIONS, providerId)) fail("Unknown local model provider.");
  const safeModelId = cleanText(modelId, "Model ID");
  return providerId + ":" + safeModelId;
}

export function parseModelRef(value) {
  if (typeof value !== "string" || value.length > 380) return null;
  const separator = value.indexOf(":");
  if (separator <= 0 || separator === value.length - 1) return null;
  const providerId = value.slice(0, separator);
  if (!Object.hasOwn(PROVIDER_DEFINITIONS, providerId)) return null;
  try {
    const modelId = cleanText(value.slice(separator + 1), "Model ID");
    return { providerId, modelId, modelRef: providerId + ":" + modelId };
  } catch {
    return null;
  }
}

export function createModelDescriptor(providerId, input = {}) {
  const definition = PROVIDER_DEFINITIONS[providerId];
  if (!definition) fail("Unknown local model provider.");
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("Model descriptor input must be an object.");

  const modelId = cleanText(input.modelId ?? input.modelName, "Model ID");
  const family = typeof input.family === "string" ? input.family.trim().slice(0, 80) || null : null;
  const parameterSize = typeof input.parameterSize === "string" ? input.parameterSize.trim().slice(0, 40) || null : null;
  const quantization = typeof (input.quantization ?? input.quantizationLevel) === "string"
    ? String(input.quantization ?? input.quantizationLevel).trim().slice(0, 40) || null
    : null;
  const estimatedMemoryMb = finiteNonNegative(input.estimatedMemoryMb ?? input.estimatedVramMb);
  const hardwareFeatures = cleanStringArray(input.hardwareFeatures ?? input.requiredFeatures);
  const registered = input.registered !== false;
  const installed = input.installed === true;
  const loaded = input.loaded === true;
  const compatible = typeof input.compatible === "boolean" ? input.compatible : null;

  return {
    schemaVersion: 1,
    modelRef: createModelRef(providerId, modelId),
    providerId,
    modelId,
    displayName: typeof input.displayName === "string" && input.displayName.trim()
      ? input.displayName.trim().slice(0, 160)
      : modelId,
    family,
    parameterSize,
    quantization,
    executionLocation: definition.executionLocation,
    locality: definition.locality,
    availability: { registered, installed, loaded, compatible },
    capabilities: {
      chat: definition.capabilities.chat,
      streaming: definition.capabilities.streaming,
      structuredOutput: [...definition.capabilities.structuredOutput],
      toolCalling: definition.capabilities.toolCalling,
      vision: definition.capabilities.vision,
      embeddings: definition.capabilities.embeddings,
    },
    resourceHints: { estimatedMemoryMb, hardwareFeatures },
    activationPolicy: definition.activationPolicy,
    networkPolicy: definition.networkPolicy,
  };
}

export function normalizeModelProviderStatus(providerId, input = {}) {
  const definition = PROVIDER_DEFINITIONS[providerId];
  if (!definition) fail("Unknown local model provider.");
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("Model provider status input must be an object.");
  const checkedAt = typeof input.checkedAt === "string" && !Number.isNaN(Date.parse(input.checkedAt))
    ? new Date(input.checkedAt).toISOString()
    : null;
  const error = typeof input.error === "string" && input.error.trim()
    ? input.error.trim().slice(0, 500)
    : null;
  const modelCount = Number.isInteger(input.modelCount) && input.modelCount >= 0 ? input.modelCount : 0;
  return {
    schemaVersion: 1,
    providerId,
    runtimeName: definition.runtimeName,
    executionLocation: definition.executionLocation,
    locality: definition.locality,
    connected: input.connected === true,
    loaded: input.loaded === true,
    checkedAt,
    modelCount,
    error,
    activationPolicy: definition.activationPolicy,
    networkPolicy: definition.networkPolicy,
  };
}

export function modelSupportsCapabilities(model, requirements = {}) {
  if (!model || typeof model !== "object" || !model.capabilities) return false;
  if (requirements.chat === true && model.capabilities.chat !== true) return false;
  if (requirements.streaming === true && model.capabilities.streaming !== true) return false;
  if (requirements.toolCalling === true && model.capabilities.toolCalling !== true) return false;
  if (requirements.vision === true && model.capabilities.vision !== true) return false;
  if (requirements.embeddings === true && model.capabilities.embeddings !== true) return false;
  if (requirements.structuredOutput
    && !model.capabilities.structuredOutput?.includes(requirements.structuredOutput)) return false;
  if (requirements.executionLocation
    && model.executionLocation !== requirements.executionLocation) return false;
  return true;
}
