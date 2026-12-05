import type {
  EntityCoreAgentId,
  UniversalEntityExecutionPlan,
  UniversalEntityExecutor,
  UniversalEntityExecutorInput,
} from "./entity-core-orchestrator.mjs";

export interface EntityCoreCapabilityDispatchInput {
  route: string;
  capabilityId: string;
  /** Original user query used only for capability-specific planning. */
  query?: string;
  selectedAgentIds?: EntityCoreAgentId[];
}

export interface EntityCoreCapabilityTaskOutcome {
  status?: string;
  summary?: string | null;
  evidenceMemoryIds?: string[];
}

export type EntityCoreCapabilityHandler = (
  input: UniversalEntityExecutorInput,
) => void | Promise<void>;

export interface EntityCoreCapabilityExecutorOptions {
  executorId: string;
  capabilityId: string;
  executeCapability: EntityCoreCapabilityHandler;
  readOutcome: (input: UniversalEntityExecutorInput) => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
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
  /** Fallback only for capabilities without an extracted dedicated implementation. */
  executeCapability: EntityCoreCapabilityHandler;
  /** Optional independent implementations, keyed by their registered executor ID. */
  handlers?: Record<string, EntityCoreCapabilityHandler>;
  readOutcome: (input: UniversalEntityExecutorInput) => EntityCoreCapabilityTaskOutcome | null | undefined | Promise<EntityCoreCapabilityTaskOutcome | null | undefined>;
}): Record<string, UniversalEntityExecutor>;
