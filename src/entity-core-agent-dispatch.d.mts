import type { EntityState } from "./autonomous-entity-core.ts";
import type { EntityCoreAgentRuntimeOptions } from "./entity-core-agent-runtime.mjs";
import type {
  UniversalEntityExecutionPlan,
  UniversalEntityExecutor,
} from "./entity-core-orchestrator.mjs";

export interface EntityCoreAgentCapabilityDispatchOptions {
  executionPlan: UniversalEntityExecutionPlan;
  capabilityExecutors: Record<string, UniversalEntityExecutor>;
  loadState: () => Promise<EntityState | null> | EntityState | null;
  saveState: (state: EntityState) => Promise<unknown> | unknown;
  listModelInvocations?: (input: { taskId: string; limit?: number }) => PromiseLike<readonly object[]> | readonly object[];
  authorize: EntityCoreAgentRuntimeOptions["authorize"];
  loadSkills?: EntityCoreAgentRuntimeOptions["loadSkills"];
  modelCentre?: unknown;
  getAgentStatus?: EntityCoreAgentRuntimeOptions["getAgentStatus"];
  now?: () => Date;
}

export interface EntityCoreAgentCapabilityDispatchResult {
  executors: Record<string, UniversalEntityExecutor>;
  runtime: {
    listAgents: () => Array<Record<string, unknown>>;
    getAgentProfile: (agentId: string) => Record<string, unknown>;
    authorizeStep: (input: Record<string, unknown>) => Promise<boolean>;
    getExecutors: () => Record<string, UniversalEntityExecutor>;
    getExecutorIds: () => string[];
  };
  getAgentIds: () => string[];
  getExecutorIds: () => string[];
}

export function createEntityCoreAgentCapabilityExecutors(
  options: EntityCoreAgentCapabilityDispatchOptions,
): EntityCoreAgentCapabilityDispatchResult;
