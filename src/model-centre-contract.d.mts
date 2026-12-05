export type ModelProviderId = "webllm-browser" | "ollama-loopback" | "llama-cpp-loopback";
export type ModelExecutionLocation = "browser-device" | "node-loopback";
export type ModelLocality = "device-local" | "node-local";
export type StructuredOutputMode = "json-object" | "json-schema";

export interface ModelCapabilitySet {
  chat: boolean;
  streaming: boolean;
  structuredOutput: StructuredOutputMode[];
  toolCalling: boolean;
  vision: boolean;
  embeddings: boolean;
}

export interface ModelDescriptor {
  schemaVersion: 1;
  modelRef: string;
  providerId: ModelProviderId;
  modelId: string;
  displayName: string;
  family: string | null;
  parameterSize: string | null;
  quantization: string | null;
  executionLocation: ModelExecutionLocation;
  locality: ModelLocality;
  availability: {
    registered: boolean;
    installed: boolean;
    loaded: boolean;
    compatible: boolean | null;
  };
  capabilities: ModelCapabilitySet;
  resourceHints: {
    estimatedMemoryMb: number | null;
    hardwareFeatures: string[];
  };
  activationPolicy: "explicit-user-action" | "preinstalled-user-managed";
  networkPolicy: "download-after-explicit-user-action; inference-local" | "loopback-only";
}

export interface ModelProviderStatus {
  schemaVersion: 1;
  providerId: ModelProviderId;
  runtimeName: string;
  executionLocation: ModelExecutionLocation;
  locality: ModelLocality;
  connected: boolean;
  loaded: boolean;
  checkedAt: string | null;
  modelCount: number;
  error: string | null;
  activationPolicy: "explicit-user-action" | "preinstalled-user-managed";
  networkPolicy: "download-after-explicit-user-action; inference-local" | "loopback-only";
}

export function getModelProviderDefinition(providerId: ModelProviderId): {
  providerId: ModelProviderId;
  runtimeName: string;
  executionLocation: ModelExecutionLocation;
  locality: ModelLocality;
  capabilities: ModelCapabilitySet;
  activationPolicy: ModelDescriptor["activationPolicy"];
  networkPolicy: ModelDescriptor["networkPolicy"];
};
export function listModelProviderDefinitions(): Array<{
  providerId: ModelProviderId;
  runtimeName: string;
  executionLocation: ModelExecutionLocation;
  locality: ModelLocality;
  capabilities: ModelCapabilitySet;
  activationPolicy: ModelDescriptor["activationPolicy"];
  networkPolicy: ModelDescriptor["networkPolicy"];
}>;
export function createModelRef(providerId: ModelProviderId, modelId: string): string;
export function parseModelRef(value: string): { providerId: ModelProviderId; modelId: string; modelRef: string } | null;
export function createModelDescriptor(providerId: ModelProviderId, input?: Record<string, unknown>): ModelDescriptor;
export function normalizeModelProviderStatus(providerId: ModelProviderId, input?: Record<string, unknown>): ModelProviderStatus;
export function modelSupportsCapabilities(model: ModelDescriptor, requirements?: { chat?: boolean; streaming?: boolean; structuredOutput?: StructuredOutputMode; toolCalling?: boolean; vision?: boolean; embeddings?: boolean; executionLocation?: ModelExecutionLocation }): boolean;
