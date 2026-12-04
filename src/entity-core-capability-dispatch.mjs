const AGENT_IDS = new Set([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

function requiredText(value, field, max = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

export function createEntityCoreCapabilityDispatchPlan(input, now = new Date()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Capability dispatch plan input must be an object.");
  }
  const route = requiredText(input.route, "Route");
  const capabilityId = requiredText(input.capabilityId, "Capability ID");
  const selected = Array.isArray(input.selectedAgentIds) ? [...new Set(input.selectedAgentIds)] : ["commander"];
  if (selected.length < 1 || selected.length > AGENT_IDS.size || selected.some((id) => !AGENT_IDS.has(id))) {
    throw new Error("Capability dispatch plan contains an invalid agent selection.");
  }
  const selectedAgentIds = ["commander", ...selected.filter((id) => id !== "commander")];
  return {
    version: 1,
    route,
    capabilityId,
    approvalGate: "user-action",
    createdAt: now.toISOString(),
    selectedAgentIds,
    steps: [{
      stepId: "dispatch-entity-core-capability",
      instruction: "Execute the selected Entity Core capability through its registered first-party adapter.",
      expectedOutcome: "A real capability result or an explicit waiting, blocked or failed state.",
      agentId: "commander",
      executorId: "entity-core-chat-capability",
      dependsOn: [],
    }],
  };
}

/**
 * Adapt the existing first-party capability handler to the universal
 * orchestrator contract. The adapter never invents task completion.
 */
export function createEntityCoreCapabilityExecutor({ executeCapability, readOutcome }) {
  if (typeof executeCapability !== "function") {
    throw new Error("Capability executor requires an executeCapability function.");
  }
  if (typeof readOutcome !== "function") {
    throw new Error("Capability executor requires a readOutcome function.");
  }
  return async function executeEntityCoreCapability() {
    await executeCapability();
    const outcome = await readOutcome();
    if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) {
      return {
        taskDisposition: "blocked",
        summary: "The capability handler returned no task record.",
        error: "No capability task state was available after execution.",
        evidenceRefs: [],
      };
    }
    const status = typeof outcome.status === "string" ? outcome.status : "";
    const summary = typeof outcome.summary === "string" && outcome.summary.trim()
      ? outcome.summary.trim().slice(0, 500)
      : "The capability handler returned no task summary.";
    const evidenceRefs = Array.isArray(outcome.evidenceMemoryIds)
      ? [...new Set(outcome.evidenceMemoryIds.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))].slice(0, 40)
      : [];
    if (status === "completed") {
      return { taskDisposition: "completed", summary, evidenceRefs };
    }
    if (status === "waiting-for-input") {
      return { taskDisposition: "waiting-for-input", summary, evidenceRefs };
    }
    if (status === "waiting-for-approval") {
      return { taskDisposition: "waiting-for-approval", summary, evidenceRefs };
    }
    if (status === "delegated") {
      return { taskDisposition: "delegated", summary, evidenceRefs };
    }
    if (status === "failed") {
      return { taskDisposition: "failed", summary, error: summary, evidenceRefs };
    }
    if (status === "interrupted") {
      return {
        taskDisposition: "blocked",
        summary: "The capability was interrupted before completion. Its saved checkpoints are retained.",
        error: "The capability task was interrupted.",
        evidenceRefs,
      };
    }
    return {
      taskDisposition: "blocked",
      summary: "The capability handler returned without a terminal task update.",
      error: "Capability task status was " + (status || "missing") + ".",
      evidenceRefs,
    };
  };
}
