import type {
  EntityCoreAgentId,
  UniversalEntityExecutionPlan,
  UniversalEntityExecutor,
  UniversalEntityExecutorInput,
} from "./entity-core-orchestrator.mjs";

export interface EntityCoreCapabilityDispatchInput {
  route: string;
  capabilityId: string;
  selectedAgentIds?: EntityCoreAgentId[];
}

export interface EntityCoreCapabilityTaskOutcome {
  status?: string;
  summary?: string | null;
  evidenceMemoryIds?: string[];
}

export interface EntityCoreCapabilityExecutorOptions {
  executorId: string;
  capabilityId: string;
  executeCapability: (input: UniversalEntityExecutorInput) => void | Promise<void>;
  readOutcome: () => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
}

export function getEntityCoreCapabilityExecutorId(capabilityId: string, route: string): string;

export function createEntityCoreCapabilityDispatchPlan(
  input: EntityCoreCapabilityDispatchInput,
  now?: Date,
): UniversalEntityExecutionPlan;

export function createEntityCoreCapabilityExecutor(
  options: EntityCoreCapabilityExecutorOptions,
): UniversalEntityExecutor;

export function createEntityCoreCapabilityExecutors(options: {
  executeCapability: (input: UniversalEntityExecutorInput) => void | Promise<void>;
  readOutcome: () => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
}): Record<string, UniversalEntityExecutor>;
