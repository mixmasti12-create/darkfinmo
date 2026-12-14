/**
 * Ordered Entity Core intent registry.
 *
 * Structured caller context (pending capability, selected connector, attachments
 * and explicit modes) is resolved before lexical fallback rules. The registry
 * chooses a typed capability/route; task executors and permission checks remain
 * owned by the existing Business Capability Layer and Universal Agent Runtime.
 */
export const ENTITY_CORE_INTENT_REGISTRY_VERSION = 1;

const CAPABILITY = Object.freeze({
  conversation: "general.conversation-assistance",
  research: "general.public-web-research",
  documents: "general.local-document-analysis",
  experience: "general.first-party-experience-review",
  activity: "general.local-evidence-memory",
  coding: "general.coding-assistance",
  github: "general.github-readonly",
  render: "general.render-readonly",
  connected: "general.connected-app-review",
  finance: "finance-news.direct-research",
});

const RULES = [
  {
    ruleId: "quant-complex-benchmark", priority: 130, kind: "quant-benchmark",
    route: "entity-core-quant-complex-benchmark", capabilityId: CAPABILITY.finance,
    domain: "finance-news", approvalGate: "user-action",
    matches: (c) => c.quantComplexBenchmark,
  },
  {
    ruleId: "quant-standard-benchmark", priority: 129, kind: "quant-benchmark",
    route: "entity-core-quant-standard-benchmark", capabilityId: CAPABILITY.finance,
    domain: "finance-news", approvalGate: "user-action",
    matches: (c) => c.quantStandardBenchmark,
  },
  {
    ruleId: "github-readonly", priority: 120, kind: "connector-read",
    route: "github-readonly", capabilityId: CAPABILITY.github,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.connectorIntent === "github",
  },
  {
    ruleId: "render-readonly", priority: 119, kind: "connector-read",
    route: "render-readonly", capabilityId: CAPABILITY.render,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.connectorIntent === "render",
  },
  {
    ruleId: "connected-app-readonly", priority: 118, kind: "connector-read",
    route: "connected-app-readonly", capabilityId: CAPABILITY.connected,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.connectorIntent === "both",
  },
  {
    ruleId: "first-party-experience-review", priority: 110, kind: "experience-review",
    route: "first-party-experience-review", capabilityId: CAPABILITY.experience,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.experience,
  },
  {
    ruleId: "local-task-history", priority: 105, kind: "task-history",
    route: "local-task-history", capabilityId: CAPABILITY.activity,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.activity,
  },
  {
    ruleId: "source-code-review", priority: 100, kind: "source-code-review",
    route: "source-code-review", capabilityId: CAPABILITY.documents,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.coding && c.hasAttachments,
  },
  {
    ruleId: "coding-assistance", priority: 95, kind: "coding-assistance",
    route: "coding-assistance", capabilityId: CAPABILITY.coding,
    domain: "general", approvalGate: "local-model-opt-in",
    matches: (c) => c.coding,
  },
  {
    ruleId: "finance-news-direct-research", priority: 90, kind: "finance-research",
    route: "finance-news-direct-research", capabilityId: CAPABILITY.finance,
    domain: "finance-news", approvalGate: "user-action",
    matches: (c) => c.finance,
  },
  {
    ruleId: "local-document-analysis", priority: 85, kind: "document-analysis",
    route: "local-document-analysis", capabilityId: CAPABILITY.documents,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.hasAttachments,
  },
  {
    ruleId: "public-web-research", priority: 80, kind: "public-research",
    route: "public-web-research", capabilityId: CAPABILITY.research,
    domain: "general", approvalGate: "user-action",
    matches: (c) => c.research,
  },
  {
    ruleId: "conversation-assistance", priority: 0, kind: "conversation",
    route: "conversation-assistance", capabilityId: CAPABILITY.conversation,
    domain: "general", approvalGate: "local-model-opt-in",
    matches: () => true,
  },
];

export const ENTITY_CORE_INTENT_REGISTRY = Object.freeze(RULES.map((rule) => Object.freeze({
  ruleId: rule.ruleId,
  priority: rule.priority,
  kind: rule.kind,
  route: rule.route,
  capabilityId: rule.capabilityId,
  domain: rule.domain,
  approvalGate: rule.approvalGate,
})));

const CONNECTOR_INTENTS = new Set(["github", "render", "both"]);

function normalizeContext(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Entity Core intent context must be an object.");
  }
  return {
    quantComplexBenchmark: value.quantComplexBenchmark === true,
    quantStandardBenchmark: value.quantStandardBenchmark === true,
    connectorIntent: CONNECTOR_INTENTS.has(value.connectorIntent) ? value.connectorIntent : null,
    connectorIntentSource: value.connectorIntentSource === "explicit" || value.connectorIntentSource === "pending-capability"
      ? value.connectorIntentSource : null,
    experience: value.experience === true,
    activity: value.activity === true,
    coding: value.coding === true,
    finance: value.finance === true,
    hasAttachments: value.hasAttachments === true,
    research: value.research === true,
    pendingCapabilityId: typeof value.pendingCapabilityId === "string" ? value.pendingCapabilityId : null,
    ownerResearchEnabled: value.ownerResearchEnabled === true,
    financeDomain: value.financeDomain === true,
    tickerDetected: value.tickerDetected === true,
    sourceCodeAttached: value.sourceCodeAttached === true,
  };
}

function selectionMethod(selected, context) {
  if (context.connectorIntent && context.connectorIntentSource === "pending-capability") return "pending-capability";
  if (context.connectorIntent) return "selected-connector";
  if (context.quantComplexBenchmark || context.quantStandardBenchmark) return "explicit-benchmark-command";
  if (context.pendingCapabilityId && selected.capabilityId === context.pendingCapabilityId) {
    return "pending-capability";
  }
  if (selected.kind === "document-analysis" || selected.kind === "source-code-review") {
    return "attached-file-context";
  }
  if (selected.kind === "finance-research" && context.financeDomain) return "finance-domain-context";
  if (selected.kind === "finance-research" && context.tickerDetected) return "ticker-symbol-pattern";
  if (selected.kind === "public-research" && context.ownerResearchEnabled) return "owner-research-setting";
  if (selected.kind === "conversation") return "default-conversation";
  return "deterministic-language-rule";
}

/**
 * Resolve one primary task capability from structured application context and
 * the existing deterministic fallback signals. Secondary research remains a
 * modifier on document, coding and finance tasks rather than replacing them.
 */
export function resolveEntityCoreIntent(value) {
  const context = normalizeContext(value);
  const matched = RULES.filter((rule) =>
    rule.ruleId !== "conversation-assistance" && rule.matches(context)
  );
  const selected = matched[0] ?? RULES[RULES.length - 1];
  const matchedRules = matched.length ? matched : [selected];
  const pendingCapabilityRecognized = context.pendingCapabilityId === null
    || RULES.some((rule) => rule.capabilityId === context.pendingCapabilityId);

  return {
    registryVersion: ENTITY_CORE_INTENT_REGISTRY_VERSION,
    ruleId: selected.ruleId,
    kind: selected.kind,
    route: selected.route,
    capabilityId: selected.capabilityId,
    domain: selected.domain,
    approvalGate: selected.approvalGate,
    selectionMethod: selectionMethod(selected, context),
    matchedRuleIds: matchedRules.map((rule) => rule.ruleId),
    suppressedRuleIds: matchedRules.slice(1).map((rule) => rule.ruleId),
    pendingCapabilityId: context.pendingCapabilityId,
    pendingCapabilityRecognized,
    secondarySignals: [
      ...(context.research && selected.kind !== "public-research" ? ["public-web-research"] : []),
      ...(context.hasAttachments && selected.kind !== "document-analysis" && selected.kind !== "source-code-review"
        ? ["local-attachments"] : []),
      ...(context.sourceCodeAttached ? ["source-code-attachment"] : []),
    ],
  };
}
