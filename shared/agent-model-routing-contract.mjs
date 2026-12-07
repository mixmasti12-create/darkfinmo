export const MODEL_ROUTING_POLICY_VERSION = 1;

const PROVIDER_ROUTES = Object.freeze({
  "node-agent-os": Object.freeze([
    Object.freeze({
      providerId: "node-agent-os.local-model-centre",
      providerKind: "local_ollama",
      executionLocation: "node-local",
    }),
    Object.freeze({
      providerId: "node-agent-os.local-model-centre",
      providerKind: "local_llama_cpp",
      executionLocation: "node-local",
    }),
  ]),
  "browser-agent-os": Object.freeze([
    Object.freeze({
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      executionLocation: "browser",
    }),
  ]),
  "entity-core": Object.freeze([
    Object.freeze({
      providerId: "browser-webgpu",
      providerKind: "browser-local",
      executionLocation: "browser",
    }),
    Object.freeze({
      providerId: "local-agent-os-companion",
      providerKind: "local-companion",
      executionLocation: "paired-local-device",
    }),
    Object.freeze({
      providerId: "local-agent-os-companion",
      providerKind: "local_agent_os",
      executionLocation: "paired-local-device",
    }),
  ]),
});

function text(value, field, max = 160) {
  if (typeof value !== "string") throw new ModelRoutingError("invalid_model_route", field + " must be text.");
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) {
    throw new ModelRoutingError("invalid_model_route", field + " must contain 1 to " + max + " safe characters.");
  }
  return result;
}

/**
 * Resolve the one explicitly supported local execution route for a runtime.
 * This validates route identity; it never selects a provider or performs fallback.
 */
export function assertModelProviderRoute(input = {}) {
  const sourceRuntime = text(input.sourceRuntime, "Source runtime", 40);
  const providerId = text(input.providerId, "Provider ID", 80);
  const providerKind = text(input.providerKind, "Provider kind", 40);
  const executionLocation = text(input.executionLocation, "Execution location", 40);

  if (input.cloudFallbackEnabled !== false) {
    throw new ModelRoutingError(
      "cloud_fallback_forbidden",
      "A model route must explicitly disable cloud fallback.",
    );
  }

  if (!Object.hasOwn(PROVIDER_ROUTES, sourceRuntime)) {
    throw new ModelRoutingError("unsupported_model_runtime", "The model runtime is not registered.");
  }
  const candidates = PROVIDER_ROUTES[sourceRuntime];
  const matched = candidates.find((route) =>
    route.providerId === providerId
    && route.providerKind === providerKind
    && route.executionLocation === executionLocation
  );
  if (!matched) {
    throw new ModelRoutingError(
      "model_route_not_permitted",
      "The selected provider, provider kind and execution location do not match a registered DarkFinMo local route.",
    );
  }

  return Object.freeze({
    policyVersion: MODEL_ROUTING_POLICY_VERSION,
    sourceRuntime,
    providerId,
    providerKind,
    executionLocation,
    cloudFallbackEnabled: false,
  });
}

/**
 * Validate that an agent is using its own explicitly assigned model and that
 * the model is present in the active runtime's verified/approved inventory.
 * Browser callers also pass activeModelName to prevent stale shared-kernel use.
 */
export function assertAgentModelAssignment(input = {}) {
  const agentId = text(input.agentId, "Agent ID", 80);
  const assignment = input.assignment && typeof input.assignment === "object" && !Array.isArray(input.assignment)
    ? input.assignment
    : null;
  if (!assignment || typeof assignment.modelName !== "string" || !assignment.modelName.trim()) {
    throw new ModelRoutingError(
      "model_unavailable",
      "No installed local model is assigned to this agent. Inspect the local runtime and assign an installed model in Model Centre.",
    );
  }
  if (assignment.agentId !== agentId) {
    throw new ModelRoutingError(
      "model_assignment_mismatch",
      "The model assignment belongs to a different agent.",
    );
  }

  const modelName = text(assignment.modelName, "Assigned model name", 180);
  if (input.assignmentAvailable !== true) {
    throw new ModelRoutingError(
      "model_unavailable",
      "The assigned model is not verified as available in the active local runtime.",
    );
  }

  if (!Array.isArray(input.availableModelNames)
    || !input.availableModelNames.every((value) => typeof value === "string")) {
    throw new ModelRoutingError(
      "model_inventory_unverified",
      "The active runtime did not provide a verified model inventory.",
    );
  }
  const available = new Set(input.availableModelNames.map((value) => value.trim()).filter(Boolean));
  if (!available.has(modelName)) {
    throw new ModelRoutingError(
      "model_unavailable",
      "The assigned model is not present in the active runtime's verified or approved model inventory.",
    );
  }

  if (input.activeModelName !== undefined && input.activeModelName !== null) {
    const activeModelName = text(input.activeModelName, "Active model name", 180);
    if (activeModelName !== modelName) {
      throw new ModelRoutingError(
        "model_assignment_changed",
        "The active model does not match the agent's current assignment.",
      );
    }
  }

  return Object.freeze({
    policyVersion: MODEL_ROUTING_POLICY_VERSION,
    agentId,
    modelName,
    assignmentAvailable: true,
  });
}

export class ModelRoutingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ModelRoutingError";
    this.code = code;
    this.statusCode = code === "invalid_model_route" ? 400 : 409;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
