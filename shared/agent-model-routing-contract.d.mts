export type ModelRouteSourceRuntime = "node-agent-os" | "browser-agent-os" | "entity-core";

export interface ModelProviderRouteInput {
  sourceRuntime: ModelRouteSourceRuntime;
  providerId: string;
  providerKind: string;
  executionLocation: string;
  cloudFallbackEnabled: false;
}

export interface ResolvedModelProviderRoute {
  readonly policyVersion: number;
  readonly sourceRuntime: ModelRouteSourceRuntime;
  readonly providerId: string;
  readonly providerKind: string;
  readonly executionLocation: string;
  readonly cloudFallbackEnabled: false;
}

export interface AgentModelAssignment {
  agentId: string;
  modelName: string | null;
  modelAvailable?: boolean;
}

export interface AgentModelAssignmentInput {
  agentId: string;
  assignment: AgentModelAssignment | null | undefined;
  assignmentAvailable: boolean;
  availableModelNames: readonly string[];
  activeModelName?: string | null;
}

export interface ResolvedAgentModelAssignment {
  readonly policyVersion: number;
  readonly agentId: string;
  readonly modelName: string;
  readonly assignmentAvailable: true;
}

export class ModelRoutingError extends Error {
  code: string;
  statusCode: number;
  constructor(code: string, message: string);
}

export const MODEL_ROUTING_POLICY_VERSION: 1;

export function assertModelProviderRoute(input: ModelProviderRouteInput): ResolvedModelProviderRoute;
export function assertAgentModelAssignment(input: AgentModelAssignmentInput): ResolvedAgentModelAssignment;
