import type { EntityModelInvocationRecord } from "./autonomous-entity-core";
import type { ModelSelectionRecommendation, ModelSelectionTaskProfile } from "../agent-os/model-selection-policy.mjs";

export type EntityCoreModelKind = "browser-local" | "local-companion";
export type EntityCoreModelExecutionLocation = "browser" | "paired-local-device";
export type EntityCoreModelSystem = "entity-core" | "agent-os";
export type EntityCoreModelMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};
export type EntityCoreModelAssignmentStatus = {
  agentId: string;
  modelName: string | null;
  assignmentRole?: string;
  modelAvailable: boolean;
};
export type EntityCoreModelStatus = Record<string, unknown> & {
  providerId: string;
  providerKind: EntityCoreModelKind;
  executionLocation: EntityCoreModelExecutionLocation;
  assignments?: EntityCoreModelAssignmentStatus[];
};
export type EntityCoreModelGenerateOptions = {
  providerId?: string;
  agentId?: string;
  sourceRuntime?: "entity-core";
  sourceTaskId?: string;
  sourceStepId?: string;
  sourceExecutionRunId?: string;
  promptTemplateId?: string;
  inputContractId?: string;
  outputContractId?: string;
  safetyDisposition?: "permitted" | "blocked" | "requires_review" | "not_evaluated";
  temperature: number;
  maxTokens: number;
  system: EntityCoreModelSystem;
  responseSchema?: Record<string, unknown>;
  /** Cancels an in-flight browser-local generation when its owning task is cancelled. */
  signal?: AbortSignal;
};
export type EntityCoreModelResult = Record<string, unknown> & {
  content: string;
  invocationRecorded?: boolean;
  invocationId?: string;
  invocationOutputHash?: string;
  promptTokens: number | null;
  generatedTokens: number | null;
  inferenceTimeMs: number | null;
  usage?: Record<string, unknown>;
};
export type EntityCoreModelRecommendationRequest = {
  agentId: string;
  taskProfile: ModelSelectionTaskProfile & {
    taskType: string;
    complexity: "routine" | "standard" | "complex";
  };
};
export type EntityCoreModelRecommendationPayload =
  Omit<ModelSelectionRecommendation, "status" | "scopeLimitations"> & {
    status: ModelSelectionRecommendation["status"] | "runtime_not_connected";
    scopeLimitations?: string[];
  };
export type EntityCoreModelRecommendationResult = EntityCoreModelRecommendationPayload & {
  providerId: string;
  providerKind: EntityCoreModelKind;
  executionLocation: EntityCoreModelExecutionLocation;
  cloudFallbackEnabled: false;
};
export type EntityCoreModelProvider = {
  providerId: string;
  kind: EntityCoreModelKind;
  executionLocation: EntityCoreModelExecutionLocation;
  getStatus: () => Promise<unknown> | unknown;
  generate: (
    messages: EntityCoreModelMessage[],
    options: EntityCoreModelGenerateOptions,
  ) => Promise<EntityCoreModelResult>;
  generateStreaming?: (
    messages: EntityCoreModelMessage[],
    options: EntityCoreModelGenerateOptions,
    onPartialText: (partial: string) => void,
  ) => Promise<EntityCoreModelResult>;
  recommendModels?: (
    input: EntityCoreModelRecommendationRequest,
  ) => Promise<EntityCoreModelRecommendationPayload>;
};

export const BROWSER_WEBLLM_PROVIDER_ID: "browser-webgpu";
export const LOCAL_AGENT_OS_PROVIDER_ID: "local-agent-os-companion";

export function createEntityCoreModelCentre(options: {
  providers: EntityCoreModelProvider[];
  defaultProviderId: string;
  recordInvocation?: (record: EntityModelInvocationRecord) => boolean | Promise<boolean>;
}): {
  readonly contractVersion: 1;
  readonly defaultProviderId: string;
  setDefaultProviderId: (providerId: string) => string;
  listProviders: () => Promise<EntityCoreModelStatus[]>;
  getStatus: () => Promise<EntityCoreModelStatus>;
  getProviderStatus: (providerId: string) => Promise<EntityCoreModelStatus>;
  recommendModels: (
    providerId: string,
    input: EntityCoreModelRecommendationRequest,
  ) => Promise<EntityCoreModelRecommendationResult>;
  generate: (
    messages: EntityCoreModelMessage[],
    options?: Partial<EntityCoreModelGenerateOptions>,
  ) => Promise<EntityCoreModelResult>;
  generateStreaming: (
    messages: EntityCoreModelMessage[],
    options: Partial<EntityCoreModelGenerateOptions>,
    onPartialText: (partial: string) => void,
  ) => Promise<EntityCoreModelResult>;
  getProviderIds: () => string[];
};

export function createBrowserWebLLMProvider(options: {
  getStatus: EntityCoreModelProvider["getStatus"];
  generate: EntityCoreModelProvider["generate"];
  generateStreaming: NonNullable<EntityCoreModelProvider["generateStreaming"]>;
}): EntityCoreModelProvider;

export type EntityCoreLocalAgentOSApiPath =
  | "/models/inspect"
  | "/models/assignments"
  | "/models/recommend"
  | "/models/chat";

export function createLocalAgentOSModelProvider(options: {
  origin: string;
  api: (
    path: EntityCoreLocalAgentOSApiPath,
    method?: "GET" | "POST",
    body?: Record<string, unknown>,
  ) => Promise<unknown>;
  isExplicitlyPaired: () => boolean | Promise<boolean>;
  providerId?: typeof LOCAL_AGENT_OS_PROVIDER_ID;
}): EntityCoreModelProvider;
