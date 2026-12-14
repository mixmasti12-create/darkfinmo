import type { createEntityCoreAgentStateAdapters } from "./entity-core-agent-state-adapters.mjs";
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
  getCurrentAccountId?: () => string | null | PromiseLike<string | null>;
  authorize: EntityCoreAgentRuntimeOptions["authorize"];
  loadSkills?: EntityCoreAgentRuntimeOptions["loadSkills"];
  modelCentre?: unknown;
  getAgentStatus?: EntityCoreAgentRuntimeOptions["getAgentStatus"];
  now?: () => Date;
}

export interface EntityCoreAgentCapabilityDispatchResult {
  executors: Record<string, UniversalEntityExecutor>;
  /** The same serialized owner-bound state adapter used for the permanent agents. */
  specialistRuntime: ReturnType<typeof createEntityCoreAgentStateAdapters>["specialistRuntime"];
  claimDispositions: {
    project(input: { accountId: string; taskId: string; traceId: string; executionRunId: string; verificationId: string; reviewedOutput: Record<string, unknown> }): Promise<Record<string, unknown>>;
    list(input: { accountId: string; taskId?: string; verificationId?: string; candidateId?: string; limit?: number }): Promise<Array<Record<string, unknown>>>;
    record(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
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
