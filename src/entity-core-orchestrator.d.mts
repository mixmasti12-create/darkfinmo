export type EntityCoreAgentId =
  | "commander"
  | "data-scout"
  | "quant-strategist"
  | "risk-auditor"
  | "ux-intelligence"
  | "evolution-agent";

export type EntityTaskApprovalGate =
  | "user-action"
  | "commander-human-review"
  | "local-model-opt-in";

export interface UniversalEntityExecutionStep {
  stepId: string;
  instruction: string;
  expectedOutcome: string;
  agentId?: EntityCoreAgentId;
  executorId?: string;
  dependsOn?: string[];
  status?: "pending" | "running" | "completed" | "blocked" | "failed" | "skipped";
  attempt?: number;
  startedAt?: string | null;
  completedAt?: string | null;
  output?: Record<string, unknown> | null;
  error?: string | null;
}

export interface UniversalEntityExecutionBudget {
  maxActiveMs: number;
  maxTotalStepAttempts: number;
  maxConcurrentSteps: 1 | 2 | 3 | 4;
}

export interface UniversalEntityPersistedExecutionBudget extends UniversalEntityExecutionBudget {
  activeTimeMs: number;
  totalStepAttempts: number;
}

export interface UniversalEntityExecutionPlan {
  version: 1;
  route: string;
  capabilityId: string;
  approvalGate: EntityTaskApprovalGate;
  createdAt?: string;
  selectedAgentIds?: EntityCoreAgentId[];
  executionBudget?: UniversalEntityExecutionBudget;
  steps: UniversalEntityExecutionStep[];
}

export interface UniversalEntityTask {
  schemaVersion: 1;
  taskId: string;
  traceId: string;
  executionRunId: string | null;
  conversationId: string | null;
  ownerId: string | null;
  objective: string;
  route: string;
  capabilityId: string;
  approvalGate: EntityTaskApprovalGate;
  planVersion: 1;
  executionBudget?: UniversalEntityPersistedExecutionBudget;
  status: "planned" | "running" | "waiting_for_input" | "waiting_for_approval" | "blocked" | "completed" | "failed" | "cancelled";
  eventSequence?: number;
  selectedAgentIds: EntityCoreAgentId[];
  steps: UniversalEntityExecutionStep[];
  evidenceRefs: string[];
  result: { outputs: Array<{ stepId: string; agentId?: EntityCoreAgentId; output: UniversalEntityExecutorOutput }> } | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  cancelledAt?: string;
}

export interface CreateUniversalEntityTaskOptions {
  now?: () => Date;
  makeId?: (prefix: string) => string;
}

export interface CreateUniversalEntityTaskInput {
  query: string;
  taskId?: string;
  traceId?: string;
  executionRunId?: string | null;
  initialEventSequence?: number;
  conversationId?: string | null;
  ownerId?: string | null;
  executionPlan: UniversalEntityExecutionPlan;
}

export function createUniversalEntityTask(
  input: CreateUniversalEntityTaskInput,
  options?: CreateUniversalEntityTaskOptions,
): UniversalEntityTask;

export interface UniversalEntityExecutionEvent {
  eventId: string;
  taskId: string;
  traceId: string;
  sequence?: number;
  type: string;
  status: string;
  occurredAt: string;
  summary: string;
  stepId: string | null;
  agentId: EntityCoreAgentId | null;
  toolId: string | null;
  evidenceRefs: string[];
}

export interface UniversalEntityExecutorOutput extends Record<string, unknown> {
  taskDisposition?: "waiting-for-input" | "waiting-for-approval" | "delegated" | "blocked" | "failed" | "completed";
  summary?: string;
  error?: string;
  evidenceRefs?: string[];
}

export interface UniversalEntityExecutorInput {
  task: UniversalEntityTask;
  step: UniversalEntityExecutionStep;
  context: Record<string, unknown>;
  signal?: AbortSignal;
  priorOutputs: Array<{ stepId: string; agentId?: EntityCoreAgentId; output: Record<string, unknown> }>;
}

export type UniversalEntityExecutor = (
  input: UniversalEntityExecutorInput,
) => Promise<UniversalEntityExecutorOutput>;

export interface UniversalEntityOrchestratorOptions {
  planner: (request: { query: string; [key: string]: unknown }) => UniversalEntityExecutionPlan;
  executors?: Record<string, UniversalEntityExecutor>;
  authorize?: (input: {
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    context: Record<string, unknown>;
  }) => boolean | Promise<boolean>;
  onEvent?: (event: UniversalEntityExecutionEvent) => void;
  maxConcurrentSteps?: 1 | 2 | 3 | 4;
  now?: () => Date;
  makeId?: (prefix: string) => string;
}

export interface UniversalEntityExecutionResult {
  task: UniversalEntityTask;
  events: UniversalEntityExecutionEvent[];
  outputs: Array<{ stepId: string; agentId?: EntityCoreAgentId; output: Record<string, unknown> }>;
  status: UniversalEntityTask["status"];
}

export interface UniversalEntityOrchestrator {
  plan(request: { query: string; [key: string]: unknown }): {
    task: UniversalEntityTask;
    executionPlan: UniversalEntityExecutionPlan;
    events: UniversalEntityExecutionEvent[];
  };
  execute(task: UniversalEntityTask, context?: Record<string, unknown>): Promise<UniversalEntityExecutionResult>;
  resume(task: UniversalEntityTask, context?: Record<string, unknown>): Promise<UniversalEntityExecutionResult>;
  cancel(task: UniversalEntityTask, reason?: string): UniversalEntityExecutionResult;
  cancelActive(task: UniversalEntityTask, reason?: string): Promise<UniversalEntityExecutionResult>;
  registerExecutor(executorId: string, executor: UniversalEntityExecutor): string;
  unregisterExecutor(executorId: string): boolean;
  getExecutorIds(): string[];
}

export function createUniversalEntityOrchestrator(
  options: UniversalEntityOrchestratorOptions,
): UniversalEntityOrchestrator;

export const ENTITY_CORE_AGENT_IDS: readonly EntityCoreAgentId[];
