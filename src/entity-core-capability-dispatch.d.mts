import type {
  EntityCoreAgentId,
  UniversalEntityExecutionPlan,
  UniversalEntityExecutorOutput,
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

export function createEntityCoreCapabilityDispatchPlan(
  input: EntityCoreCapabilityDispatchInput,
  now?: Date,
): UniversalEntityExecutionPlan;

export function createEntityCoreCapabilityExecutor(options: {
  executeCapability: () => void | Promise<void>;
  readOutcome: () => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
}): () => Promise<UniversalEntityExecutorOutput>;
