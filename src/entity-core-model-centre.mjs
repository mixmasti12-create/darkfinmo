import { assertModelProviderRoute } from "../shared/agent-model-routing-contract.mjs";
import { verifyBrowserModelLoaderAttestation } from "./browser-agent-os/model-artifact-identity.mjs";

const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_SCHEMA_BYTES = 16_000;
const MODEL_SELECTION_POLICY_VERSION = "advisory-local-model-selection-v3";
const MODEL_RECOMMENDATION_AGENT_IDS = new Set([
  "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
]);
const MODEL_RECOMMENDATION_COMPLEXITIES = new Set(["routine", "standard", "complex"]);
const MODEL_RECOMMENDATION_STATUSES = new Set([
  "runtime_not_connected", "unsupported_workload", "no_eligible_model",
  "recommendation_available", "task_complexity_unbenchmarked",
]);

export const BROWSER_WEBLLM_PROVIDER_ID = "browser-webgpu";
export const LOCAL_AGENT_OS_PROVIDER_ID = "local-agent-os-companion";

function cleanText(value, field, max = 180) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) throw new Error(field + " must contain 1 to " + max + " characters.");
  return result;
}

function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new Error("Model requests require between one and twelve messages.");
  }
  return messages.map((message, index) => {
    const row = objectValue(message);
    if (!row || !["system", "user", "assistant"].includes(row.role)) {
      throw new Error("Model message " + (index + 1) + " has an unsupported role.");
    }
    return {
      role: row.role,
      content: cleanText(row.content, "Model message", MAX_MESSAGE_CHARS),
    };
  });
}

function validateSchema(schema) {
  const row = objectValue(schema);
  if (!row || row.type !== "object") throw new Error("Local companion inference requires an object JSON Schema.");
  const encoded = JSON.stringify(row);
  if (new TextEncoder().encode(encoded).byteLength > MAX_SCHEMA_BYTES) {
    throw new Error("The model response schema exceeds the 16 KiB limit.");
  }
  return row;
}

function validateModelRecommendation(value, expectedAgentId) {
  const response = objectValue(value);
  const recommendation = response ? response.recommendation : undefined;
  const costTelemetry = response ? objectValue(response.costTelemetry) : null;
  const validRecommendation = recommendation === null
    || (objectValue(recommendation) !== null
      && typeof recommendation.modelName === "string"
      && typeof recommendation.score === "number"
      && Number.isFinite(recommendation.score)
      && typeof recommendation.confidence === "string"
      && typeof recommendation.reason === "string");
  const validCandidates = response && Array.isArray(response.candidates)
    && response.candidates.every((item) => {
      const candidate = objectValue(item);
      return candidate && typeof candidate.modelName === "string" && typeof candidate.status === "string";
    });
  if (!response
    || response.policyVersion !== MODEL_SELECTION_POLICY_VERSION
    || response.agentId !== expectedAgentId
    || !MODEL_RECOMMENDATION_STATUSES.has(response.status)
    || !Object.hasOwn(response, "recommendation")
    || !validRecommendation
    || !validCandidates
    || response.autoAssignmentPerformed !== false
    || !costTelemetry
    || costTelemetry.status !== "not_measured"
    || response.cloudFallbackEnabled === true
    || response.cloudFallbackUsed === true) {
    throw new Error("Local Agent OS returned an invalid or unsafe task-aware model recommendation.");
  }
  return response;
}

function normalizeModelRecommendationRequest(input = {}) {
  const agentId = cleanText(input.agentId, "Agent ID", 80);
  if (!MODEL_RECOMMENDATION_AGENT_IDS.has(agentId)) {
    throw new Error("Task-aware model recommendations require one of the six canonical agent identities.");
  }
  const taskProfile = objectValue(input.taskProfile);
  if (!taskProfile) throw new Error("A task profile is required for a Model Centre recommendation.");
  const taskType = cleanText(taskProfile.taskType, "Task type", 80);
  const complexity = cleanText(taskProfile.complexity, "Task complexity", 20);
  if (!MODEL_RECOMMENDATION_COMPLEXITIES.has(complexity)) {
    throw new Error("Task complexity must be routine, standard or complex.");
  }
  const normalized = { taskType, complexity };
  if (taskProfile.maxMedianLatencyMs !== undefined) {
    const value = taskProfile.maxMedianLatencyMs;
    if (!Number.isInteger(value) || value < 1 || value > 120_000) {
      throw new Error("Maximum median latency must be a whole number from 1 to 120000 milliseconds.");
    }
    normalized.maxMedianLatencyMs = value;
  }
  if (taskProfile.maxModelStorageBytes !== undefined) {
    const value = taskProfile.maxModelStorageBytes;
    if (!Number.isSafeInteger(value) || value < 0 || value > 100_000_000_000) {
      throw new Error("Maximum model storage must be a whole number from 0 to 100000000000 bytes.");
    }
    normalized.maxModelStorageBytes = value;
  }
  return { agentId, taskProfile: normalized };
}

function normalizeAbortSignal(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value.aborted !== "boolean" || typeof value.addEventListener !== "function"
    || typeof value.removeEventListener !== "function") {
    throw new TypeError("Model inference signal must be an AbortSignal.");
  }
  return value;
}

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  const error = new Error("The Entity Core task was cancelled during model inference.");
  error.name = "AbortError";
  throw error;
}

function normalizeGenerateOptions(options = {}) {
  const optionalText = (value, field, max = 180) => {
    if (value === undefined || value === null || value === "") return undefined;
    return cleanText(value, field, max);
  };
  return {
    providerId: typeof options.providerId === "string" ? options.providerId.trim() : undefined,
    agentId: optionalText(options.agentId, "Agent ID", 80),
    sourceRuntime: "entity-core",
    sourceTaskId: optionalText(options.sourceTaskId, "Source task ID", 240),
    sourceStepId: optionalText(options.sourceStepId, "Source step ID", 240),
    sourceExecutionRunId: optionalText(options.sourceExecutionRunId, "Source execution run ID", 240),
    sourceAccountId: optionalText(options.sourceAccountId, "Source account ID", 80),
    promptTemplateId: optionalText(options.promptTemplateId, "Prompt template ID", 180)
      ?? "entity-core.model-centre.generic.v1",
    inputContractId: optionalText(options.inputContractId, "Input contract ID", 180)
      ?? "entity-core.model-centre.chat.input.v1",
    outputContractId: optionalText(options.outputContractId, "Output contract ID", 180),
    safetyDisposition: ["permitted", "blocked", "requires_review", "not_evaluated"].includes(options.safetyDisposition)
      ? options.safetyDisposition : "not_evaluated",
    temperature: Number.isFinite(options.temperature)
      ? Math.min(1, Math.max(0, options.temperature))
      : 0.15,
    maxTokens: Number.isInteger(options.maxTokens)
      ? Math.min(2048, Math.max(32, options.maxTokens))
      : 512,
    system: options.system === "agent-os" ? "agent-os" : "entity-core",
    responseSchema: options.responseSchema ?? options.format,
    signal: normalizeAbortSignal(options.signal),
  };
}

async function sha256Text(value) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto is required for metadata-only model invocation hashing.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function makeInvocationId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (typeof uuid !== "string") throw new Error("Secure random invocation IDs are unavailable.");
  return "entity-infer-" + uuid;
}

function normalizeProviderStatus(provider, value) {
  const status = objectValue(value) ?? {};
  if (status.cloudFallbackEnabled === true) {
    throw new Error("Local Model Centre providers cannot enable cloud fallback.");
  }
  return {
    ...status,
    providerId: provider.providerId,
    providerKind: provider.kind,
    executionLocation: provider.executionLocation,
    cloudFallbackEnabled: false,
  };
}

function validateProvider(provider, index) {
  const row = objectValue(provider);
  if (!row) throw new Error("Model provider " + (index + 1) + " must be an object.");
  const providerId = cleanText(row.providerId, "Model provider ID", 64);
  if (!PROVIDER_ID_PATTERN.test(providerId)) throw new Error("Model provider ID contains unsupported characters.");
  if (!["browser-local", "local-companion"].includes(row.kind)) {
    throw new Error("Model provider kind must be browser-local or local-companion.");
  }
  if (!["browser", "paired-local-device"].includes(row.executionLocation)) {
    throw new Error("Model provider execution location is unsupported.");
  }
  if (typeof row.getStatus !== "function" || typeof row.generate !== "function") {
    throw new Error("Model providers require getStatus and generate functions.");
  }
  if (row.kind === "browser-local" && row.executionLocation !== "browser") {
    throw new Error("Browser-local inference must execute inside the browser.");
  }
  if (row.kind === "local-companion" && row.executionLocation !== "paired-local-device") {
    throw new Error("Local companion inference must execute on an explicitly paired local device.");
  }
  assertModelProviderRoute({
    sourceRuntime: "entity-core",
    providerId,
    providerKind: row.kind,
    executionLocation: row.executionLocation,
    cloudFallbackEnabled: false,
  });
  return Object.freeze({
    providerId,
    kind: row.kind,
    executionLocation: row.executionLocation,
    getStatus: row.getStatus,
    generate: row.generate,
    ...(typeof row.generateStreaming === "function" ? { generateStreaming: row.generateStreaming } : {}),
    ...(typeof row.recommendModels === "function" ? { recommendModels: row.recommendModels } : {}),
  });
}

/**
 * Creates the shared, provider-neutral Model Centre used by Entity Core.
 *
 * Provider selection is explicit. A failed or unavailable provider never causes
 * automatic fallback to another runtime or to a hosted service.
 */
export function createEntityCoreModelCentre(options = {}) {
  if (!Array.isArray(options.providers) || options.providers.length < 1 || options.providers.length > 8) {
    throw new Error("Entity Core Model Centre requires between one and eight registered providers.");
  }
  const providers = new Map();
  for (const [index, input] of options.providers.entries()) {
    const provider = validateProvider(input, index);
    if (providers.has(provider.providerId)) throw new Error("Duplicate Model Centre provider ID: " + provider.providerId + ".");
    providers.set(provider.providerId, provider);
  }
  const defaultProviderId = cleanText(options.defaultProviderId, "Default model provider ID", 64);
  if (!providers.has(defaultProviderId)) throw new Error("The default Model Centre provider is not registered.");
  let selectedDefaultProviderId = defaultProviderId;

  function resolveProvider(providerId) {
    const selected = providerId === undefined || providerId === null || providerId === ""
      ? selectedDefaultProviderId
      : cleanText(providerId, "Selected model provider ID", 64);
    const provider = providers.get(selected);
    if (!provider) throw new Error("The selected Model Centre provider is not registered: " + selected + ".");
    return provider;
  }

  async function getProviderStatus(providerId) {
    const provider = resolveProvider(providerId);
    try {
      return normalizeProviderStatus(provider, await provider.getStatus());
    } catch (error) {
      return normalizeProviderStatus(provider, {
        connected: false,
        available: false,
        status: "unavailable",
        error: error instanceof Error ? error.message.slice(0, 300) : "Model provider status could not be read.",
        cloudFallbackEnabled: false,
      });
    }
  }

  async function listProviders() {
    return Promise.all([...providers.values()].map(async (provider) => getProviderStatus(provider.providerId)));
  }

  async function recommendModels(providerId, input = {}) {
    if (typeof providerId !== "string" || !providerId.trim()) {
      throw new Error("Task-aware recommendations require an explicitly selected Model Centre provider.");
    }
    const provider = resolveProvider(providerId);
    if (typeof provider.recommendModels !== "function") {
      throw new Error("The selected Model Centre provider does not expose an advisory recommendation API.");
    }
    const request = normalizeModelRecommendationRequest(input);
    const response = validateModelRecommendation(
      await provider.recommendModels(request),
      request.agentId,
    );
    return {
      ...response,
      providerId: provider.providerId,
      providerKind: provider.kind,
      executionLocation: provider.executionLocation,
      cloudFallbackEnabled: false,
    };
  }

  const recordInvocation = typeof options.recordInvocation === "function" ? options.recordInvocation : null;

  async function writeBrowserInvocation(messages, generateOptions, provider, result, status, startedAt) {
    if (provider.kind !== "browser-local" || !recordInvocation || !generateOptions.agentId) {
      return { invocationRecorded: false };
    }
    try {
      const promptHash = await sha256Text(JSON.stringify(messages));
      const content = typeof result?.content === "string" ? result.content : "";
      const outputHash = status === "succeeded" && content ? await sha256Text(content) : null;
      let providerStatus = {};
      try { providerStatus = objectValue(await provider.getStatus()) ?? {}; } catch { /* failed inference is still recordable */ }
      const usageSource = objectValue(result?.usage) ?? {};
      const promptTokens = typeof result?.promptTokens === "number" ? result.promptTokens : usageSource.promptTokens;
      const generatedTokens = typeof result?.generatedTokens === "number" ? result.generatedTokens : usageSource.generatedTokens;
      const reportedDuration = typeof result?.inferenceTimeMs === "number" ? result.inferenceTimeMs : null;
      const elapsed = Math.max(0, (globalThis.performance?.now?.() ?? Date.now()) - startedAt);
      const resultModelId = typeof result?.modelId === "string" && result.modelId.trim()
        ? result.modelId.trim() : null;
      const failedModelId = status === "failed"
        && typeof providerStatus.modelId === "string" && providerStatus.modelId.trim()
        ? providerStatus.modelId.trim() : null;
      // Successful inference must bring its own identity snapshot from inside
      // the kernel's serialized inference lock. Post-call provider status can
      // describe a different model after unload/reload and is never a success fallback.
      const actualModelId = resultModelId ?? failedModelId;
      if (!actualModelId || actualModelId === "browser-model-not-reported") {
        return { invocationRecorded: false };
      }
      const suppliedAttestation = status === "succeeded" ? result?.modelAttestation ?? null : null;
      // A present but invalid proof fails closed. A genuinely unavailable proof
      // remains explicit as "unattested" rather than manufacturing a digest.
      const verifiedAttestation = suppliedAttestation
        ? await verifyBrowserModelLoaderAttestation(suppliedAttestation, actualModelId)
        : null;
      const record = {
        invocationId: makeInvocationId(),
        agentId: generateOptions.agentId,
        providerId: provider.providerId,
        providerKind: "browser_webllm",
        modelId: actualModelId,
        executionLocation: "browser",
        modelIdentityStatus: verifiedAttestation ? "verified" : "unattested",
        // The storage adapter derives this field only after independently verifying the one-shot proof.
        modelArtifactIdentity: null,
        ...(verifiedAttestation ? { modelAttestation: verifiedAttestation } : {}),
        ...(generateOptions.sourceTaskId ? { taskId: generateOptions.sourceTaskId } : {}),
        ...(generateOptions.sourceStepId ? { stepId: generateOptions.sourceStepId } : {}),
        ...(generateOptions.sourceExecutionRunId ? { executionRunId: generateOptions.sourceExecutionRunId } : {}),
        ...(generateOptions.sourceAccountId ? { accountId: generateOptions.sourceAccountId } : {}),
        promptTemplateId: generateOptions.promptTemplateId,
        promptHash,
        inputContractId: generateOptions.inputContractId,
        ...(generateOptions.outputContractId ? { outputContractId: generateOptions.outputContractId } : {}),
        status,
        ...(outputHash ? { outputHash } : {}),
        durationMs: Math.min(3_600_000, Math.round(reportedDuration ?? elapsed)),
        usage: {
          ...(Number.isSafeInteger(promptTokens) && promptTokens >= 0 ? { promptTokens } : {}),
          ...(Number.isSafeInteger(generatedTokens) && generatedTokens >= 0 ? { generatedTokens } : {}),
        },
        safetyDisposition: generateOptions.safetyDisposition,
        recordedAt: new Date().toISOString(),
      };
      const persisted = await recordInvocation(record);
      return persisted === true
        ? {
            invocationRecorded: true,
            invocationId: record.invocationId,
            invocationOutputHash: outputHash,
            invocationModelDigest: verifiedAttestation?.modelDigest ?? null,
            invocationModelIdentityStatus: verifiedAttestation ? "verified" : "unattested",
          }
        : { invocationRecorded: false };
    } catch {
      // Invocation metadata is best-effort when browser persistence is unavailable;
      // never replace the model result or original inference error with a log failure.
      return { invocationRecorded: false };
    }
  }

  async function generate(messages, inputOptions = {}) {
    const generateOptions = normalizeGenerateOptions(inputOptions);
    const provider = resolveProvider(generateOptions.providerId);
    const safeMessages = validateMessages(messages);
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    let result;
    try {
      throwIfAborted(generateOptions.signal);
      result = objectValue(await provider.generate(safeMessages, generateOptions));
      throwIfAborted(generateOptions.signal);
      if (!result || typeof result.content !== "string" || !result.content.trim()
        || result.cloudFallbackUsed === true) {
        throw new Error("The selected Model Centre provider returned an invalid or non-local result.");
      }
    } catch (error) {
      await writeBrowserInvocation(safeMessages, generateOptions, provider, null, "failed", startedAt);
      throw error;
    }
    const invocationMetadata = await writeBrowserInvocation(safeMessages, generateOptions, provider, result, "succeeded", startedAt);
    const { modelAttestation: _ephemeralAttestation, ...safeResult } = result;
    return {
      ...safeResult,
      providerId: provider.providerId,
      providerKind: provider.kind,
      executionLocation: provider.executionLocation,
      cloudFallbackUsed: false,
      ...(provider.kind === "browser-local" ? invocationMetadata : {}),
    };
  }

  async function generateStreaming(messages, inputOptions = {}, onPartialText) {
    const generateOptions = normalizeGenerateOptions(inputOptions);
    const provider = resolveProvider(generateOptions.providerId);
    if (typeof provider.generateStreaming !== "function") {
      throw new Error("Streaming inference is not supported by " + provider.providerId + ".");
    }
    if (typeof onPartialText !== "function") throw new Error("Streaming inference requires a partial-text callback.");
    const safeMessages = validateMessages(messages);
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    let result;
    try {
      throwIfAborted(generateOptions.signal);
      result = objectValue(await provider.generateStreaming(safeMessages, generateOptions, onPartialText));
      throwIfAborted(generateOptions.signal);
      if (!result || typeof result.content !== "string" || !result.content.trim() || result.cloudFallbackUsed === true) {
        throw new Error("The selected Model Centre provider returned an invalid streaming result.");
      }
    } catch (error) {
      await writeBrowserInvocation(safeMessages, generateOptions, provider, null, "failed", startedAt);
      throw error;
    }
    const invocationMetadata = await writeBrowserInvocation(safeMessages, generateOptions, provider, result, "succeeded", startedAt);
    const { modelAttestation: _ephemeralAttestation, ...safeResult } = result;
    return {
      ...safeResult,
      providerId: provider.providerId,
      providerKind: provider.kind,
      executionLocation: provider.executionLocation,
      cloudFallbackUsed: false,
      ...(provider.kind === "browser-local" ? invocationMetadata : {}),
    };
  }

  return Object.freeze({
    contractVersion: 1,
    get defaultProviderId() { return selectedDefaultProviderId; },
    setDefaultProviderId(providerId) {
      const selected = resolveProvider(providerId).providerId;
      selectedDefaultProviderId = selected;
      return selectedDefaultProviderId;
    },
    listProviders,
    getStatus: () => getProviderStatus(selectedDefaultProviderId),
    getProviderStatus,
    generate,
    generateStreaming,
    recommendModels,
    getProviderIds: () => [...providers.keys()],
  });
}

/** Wraps the existing shared WebLLM kernel without loading or unloading it. */
export function createBrowserWebLLMProvider(options = {}) {
  if (typeof options.getStatus !== "function"
    || typeof options.generate !== "function"
    || typeof options.generateStreaming !== "function") {
    throw new Error("Browser WebLLM provider requires status, generate and streaming adapters.");
  }
  return Object.freeze({
    providerId: BROWSER_WEBLLM_PROVIDER_ID,
    kind: "browser-local",
    executionLocation: "browser",
    getStatus: options.getStatus,
    generate: options.generate,
    generateStreaming: options.generateStreaming,
  });
}

/**
 * Adapts the already authenticated loopback Agent OS HTTP client to the same
 * contract. The API function owns the bearer token; this provider never stores,
 * returns or logs credentials. Pairing is checked before every operational call.
 */
function validateLocalCompanionOrigin(value) {
  let url;
  try { url = new URL(value); }
  catch { throw new Error("Local Agent OS origin must be a valid loopback URL."); }
  const hostname = url.hostname.toLowerCase();
  const isLoopback = hostname === "127.0.0.1" || hostname === "localhost"
    || hostname === "::1" || hostname === "[::1]";
  if (!isLoopback || url.protocol !== "http:" || url.username || url.password
    || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Local Agent OS accepts only an HTTP loopback origin; remote and LAN model hosts are blocked.");
  }
  return url.origin;
}

/**
 * The API adapter must be constructed for the returned loopback origin and
 * obtain its bearer token from an explicit native/host pairing mechanism.
 */
export function createLocalAgentOSModelProvider(options = {}) {
  if (typeof options.api !== "function" || typeof options.isExplicitlyPaired !== "function") {
    throw new Error("Local Agent OS provider requires an authenticated API adapter and explicit pairing check.");
  }
  const origin = validateLocalCompanionOrigin(options.origin);
  const api = options.api;
  const isExplicitlyPaired = options.isExplicitlyPaired;
  const providerId = options.providerId ?? LOCAL_AGENT_OS_PROVIDER_ID;
  if (providerId !== LOCAL_AGENT_OS_PROVIDER_ID) {
    throw new Error("Local Agent OS provider must use its registered provider ID.");
  }

  async function requirePairing() {
    let paired = false;
    try { paired = await isExplicitlyPaired() === true; } catch { paired = false; }
    if (!paired) throw new Error("Pair the local Agent OS companion explicitly before using its Model Centre.");
  }

  return Object.freeze({
    providerId,
    kind: "local-companion",
    executionLocation: "paired-local-device",
    origin,
    async getStatus() {
      let paired = false;
      try { paired = await isExplicitlyPaired() === true; } catch { paired = false; }
      if (!paired) {
        return {
          connected: false,
          available: false,
          status: "pairing_required",
          error: "A local companion has not been explicitly paired.",
          cloudFallbackEnabled: false,
        };
      }
      // Inspect the phone-local runtime directly. Its persisted status starts
      // disconnected until this inspection initializes the local inventory.
      const inventory = objectValue(await api("/models/inspect", "POST", {})) ?? {};
      if (inventory.cloudFallbackEnabled === true) {
        throw new Error("Local Agent OS reported an unsupported cloud fallback configuration.");
      }
      if (inventory.connected !== true) {
        return { ...inventory, assignments: [], cloudFallbackEnabled: false };
      }
      const assignmentResponse = objectValue(await api("/models/assignments")) ?? {};
      const assignments = Array.isArray(assignmentResponse.assignments)
        ? assignmentResponse.assignments.flatMap((value) => {
            const row = objectValue(value);
            if (!row || typeof row.agentId !== "string" || typeof row.modelAvailable !== "boolean") return [];
            return [{
              agentId: row.agentId,
              modelName: typeof row.modelName === "string" ? row.modelName : null,
              assignmentRole: typeof row.assignmentRole === "string" ? row.assignmentRole : undefined,
              modelAvailable: row.modelAvailable,
            }];
          })
        : [];
      return {
        ...inventory,
        assignments,
        cloudFallbackEnabled: false,
      };
    },
    async recommendModels(request = {}) {
      await requirePairing();
      const normalized = normalizeModelRecommendationRequest(request);
      const response = await api("/models/recommend", "POST", {
        requestedByAgentId: "commander",
        agentId: normalized.agentId,
        taskProfile: normalized.taskProfile,
      });
      return validateModelRecommendation(response, normalized.agentId);
    },
    async generate(messages, request = {}) {
      await requirePairing();
      const agentId = cleanText(request.agentId, "Agent ID", 80);
      const responseSchema = validateSchema(request.responseSchema);
      const response = objectValue(await api("/models/chat", "POST", {
        agentId,
        messages,
        format: responseSchema,
        temperature: request.temperature,
        numPredict: request.maxTokens,
        sourceRuntime: request.sourceRuntime,
        sourceTaskId: request.sourceTaskId,
        sourceStepId: request.sourceStepId,
        promptTemplateId: request.promptTemplateId,
        inputContractId: request.inputContractId,
        outputContractId: request.outputContractId,
        safetyDisposition: request.safetyDisposition,
      }));
      if (!response || typeof response.content !== "string" || !response.content.trim()
        || !objectValue(response.output)
        || !["local_ollama", "local_llama_cpp"].includes(response.provider)
        || response.cloudFallbackUsed !== false
        || typeof response.runId !== "string"
        || typeof response.modelName !== "string") {
        throw new Error("Local Agent OS returned an invalid or non-local model response.");
      }
      const usage = objectValue(response.usage) ?? {};
      return {
        content: response.content,
        output: response.output,
        usage,
        promptTokens: typeof usage.promptTokens === "number" ? usage.promptTokens : null,
        generatedTokens: typeof usage.generatedTokens === "number" ? usage.generatedTokens : null,
        inferenceTimeMs: typeof usage.totalDurationMs === "number" ? usage.totalDurationMs : null,
        provider: response.provider,
        providerId,
        modelId: response.modelName,
        invocationId: response.runId,
        outputHash: typeof response.outputHash === "string" ? response.outputHash : null,
        cloudFallbackUsed: false,
      };
    },
    async generateStreaming(messages, request = {}, onPartialText) {
      if (typeof onPartialText !== "function") {
        throw new Error("Streaming inference requires a partial-text callback.");
      }
      const result = await this.generate(messages, request);
      onPartialText(result.content);
      return result;
    },
  });
}
