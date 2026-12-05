export interface EntityCoreAgentDispatchStep {
  stepId: string;
  agentId: string;
  executorId: string;
  instruction?: string;
  expectedOutcome?: string;
  dependsOn?: string[];
}

export interface EntityCoreAgentDispatchPlan {
  capabilityId: string;
  steps: EntityCoreAgentDispatchStep[];
}

export interface EntityCoreAgentDispatchInvocation {
  task: Record<string, unknown>;
  step: EntityCoreAgentDispatchStep & Record<string, unknown>;
  context: Record<string, unknown>;
  priorOutputs: unknown[];
}

export type EntityCoreAgentCapabilityExecutor = (
  input: EntityCoreAgentDispatchInvocation,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface EntityCoreAgentCapabilityDispatchOptions {
  executionPlan: EntityCoreAgentDispatchPlan;
  capabilityExecutors: Record<string, EntityCoreAgentCapabilityExecutor>;
  loadState: () => Promise<unknown> | unknown;
  saveState: (state: unknown) => Promise<unknown> | unknown;
  authorize: (request: Record<string, unknown>) => boolean | Promise<boolean>;
  loadSkills?: (input: {
    agentId: string;
    taskId: string;
    capabilityId: string;
  }) => unknown[] | Promise<unknown[]>;
  createWorkspace?: (input: {
    agentId: string;
    taskId: string;
    traceId: string;
  }) => Record<string, unknown> | Promise<Record<string, unknown>>;
  modelCentre?: unknown;
  getAgentStatus?: (agentId: string) => string | Promise<string>;
  now?: () => Date;
}

export interface EntityCoreAgentCapabilityDispatchResult {
  executors: Record<string, EntityCoreAgentCapabilityExecutor>;
  runtime: {
    listAgents: () => Array<Record<string, unknown>>;
    getAgentProfile: (agentId: string) => Record<string, unknown>;
    authorizeStep: (input: Record<string, unknown>) => Promise<boolean>;
    getExecutors: () => Record<string, EntityCoreAgentCapabilityExecutor>;
    getExecutorIds: () => string[];
  };
  getAgentIds: () => string[];
  getExecutorIds: () => string[];
}

export function createEntityCoreAgentCapabilityExecutors(
  options: EntityCoreAgentCapabilityDispatchOptions,
): EntityCoreAgentCapabilityDispatchResult;
