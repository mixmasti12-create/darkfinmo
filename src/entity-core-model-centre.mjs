const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_SCHEMA_BYTES = 16_000;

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

function normalizeGenerateOptions(options = {}) {
  return {
    providerId: typeof options.providerId === "string" ? options.providerId.trim() : undefined,
    agentId: typeof options.agentId === "string" ? options.agentId.trim() : undefined,
    temperature: Number.isFinite(options.temperature)
      ? Math.min(1, Math.max(0, options.temperature))
      : 0.15,
    maxTokens: Number.isInteger(options.maxTokens)
      ? Math.min(2048, Math.max(32, options.maxTokens))
      : 512,
    system: options.system === "agent-os" ? "agent-os" : "entity-core",
    responseSchema: options.responseSchema ?? options.format,
  };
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
  return Object.freeze({
    providerId,
    kind: row.kind,
    executionLocation: row.executionLocation,
    getStatus: row.getStatus,
    generate: row.generate,
    ...(typeof row.generateStreaming === "function" ? { generateStreaming: row.generateStreaming } : {}),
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

  async function generate(messages, inputOptions = {}) {
    const options = normalizeGenerateOptions(inputOptions);
    const provider = resolveProvider(options.providerId);
    const safeMessages = validateMessages(messages);
    const result = objectValue(await provider.generate(safeMessages, options));
    if (!result || typeof result.content !== "string" || !result.content.trim()
      || result.cloudFallbackUsed === true) {
      throw new Error("The selected Model Centre provider returned an invalid or non-local result.");
    }
    return {
      ...result,
      providerId: provider.providerId,
      providerKind: provider.kind,
      executionLocation: provider.executionLocation,
      cloudFallbackUsed: false,
    };
  }

  async function generateStreaming(messages, inputOptions = {}, onPartialText) {
    const options = normalizeGenerateOptions(inputOptions);
    const provider = resolveProvider(options.providerId);
    if (typeof provider.generateStreaming !== "function") {
      throw new Error("Streaming inference is not supported by " + provider.providerId + ".");
    }
    if (typeof onPartialText !== "function") throw new Error("Streaming inference requires a partial-text callback.");
    const result = objectValue(await provider.generateStreaming(validateMessages(messages), options, onPartialText));
    if (!result || typeof result.content !== "string" || result.cloudFallbackUsed === true) {
      throw new Error("The selected Model Centre provider returned an invalid streaming result.");
    }
    return {
      ...result,
      providerId: provider.providerId,
      providerKind: provider.kind,
      executionLocation: provider.executionLocation,
      cloudFallbackUsed: false,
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
      const status = objectValue(await api("/models/status")) ?? {};
      if (status.cloudFallbackEnabled === true) {
        throw new Error("Local Agent OS reported an unsupported cloud fallback configuration.");
      }
      // The status route reports the persisted last-inspection result. Re-inspect
      // the attached phone runtime so a stale database row cannot imply readiness.
      const inventory = objectValue(await api("/models/inspect", "POST", {})) ?? {};
      if (inventory.cloudFallbackEnabled === true) {
        throw new Error("Local Agent OS reported an unsupported cloud fallback configuration.");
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
        ...status,
        ...inventory,
        assignments,
        cloudFallbackEnabled: false,
      };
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
