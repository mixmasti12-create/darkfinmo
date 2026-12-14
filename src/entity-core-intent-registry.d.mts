export type EntityCoreIntentKind =
  | "quant-benchmark"
  | "connector-read"
  | "experience-review"
  | "task-history"
  | "source-code-review"
  | "coding-assistance"
  | "finance-research"
  | "document-analysis"
  | "public-research"
  | "conversation";

export type EntityCoreIntentSelectionMethod =
  | "pending-capability"
  | "selected-connector"
  | "explicit-benchmark-command"
  | "attached-file-context"
  | "finance-domain-context"
  | "ticker-symbol-pattern"
  | "owner-research-setting"
  | "default-conversation"
  | "deterministic-language-rule";

export interface EntityCoreIntentContext {
  quantComplexBenchmark?: boolean;
  quantStandardBenchmark?: boolean;
  connectorIntent?: "github" | "render" | "both" | null;
  connectorIntentSource?: "explicit" | "pending-capability" | null;
  experience?: boolean;
  activity?: boolean;
  coding?: boolean;
  finance?: boolean;
  hasAttachments?: boolean;
  research?: boolean;
  pendingCapabilityId?: string | null;
  ownerResearchEnabled?: boolean;
  financeDomain?: boolean;
  tickerDetected?: boolean;
  sourceCodeAttached?: boolean;
}

export interface EntityCoreIntentResolution {
  registryVersion: 1;
  ruleId: string;
  kind: EntityCoreIntentKind;
  route: string;
  capabilityId: string;
  domain: "general" | "finance-news";
  approvalGate: "user-action" | "local-model-opt-in";
  selectionMethod: EntityCoreIntentSelectionMethod;
  matchedRuleIds: string[];
  suppressedRuleIds: string[];
  pendingCapabilityId: string | null;
  pendingCapabilityRecognized: boolean;
  secondarySignals: string[];
}

export declare const ENTITY_CORE_INTENT_REGISTRY_VERSION: 1;
export declare const ENTITY_CORE_INTENT_REGISTRY: readonly Readonly<{
  ruleId: string;
  priority: number;
  kind: EntityCoreIntentKind;
  route: string;
  capabilityId: string;
  domain: "general" | "finance-news";
  approvalGate: "user-action" | "local-model-opt-in";
}>[];

export declare function resolveEntityCoreIntent(
  context: EntityCoreIntentContext,
): EntityCoreIntentResolution;
