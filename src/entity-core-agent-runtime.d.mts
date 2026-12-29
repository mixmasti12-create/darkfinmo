import type {
  UniversalEntityExecutionStep,
  UniversalEntityTask,
} from "./entity-core-orchestrator.mjs";
import type {
  EntityAgentCheckpoint,
  EntityAgentWorkspace,
  EntityAgentWorkspaceArtifactDraft,
} from "./autonomous-entity-core.ts";

export type EntityCoreAgentId =
  | "commander"
  | "data-scout"
  | "quant-strategist"
  | "risk-auditor"
  | "ux-intelligence"
  | "evolution-agent";

export interface EntityCoreAgentProfile {
  agentId: EntityCoreAgentId;
  displayName: string;
  role: string;
  objective: string;
  permissions: readonly string[];
  autonomy: string;
}

export interface EntityCoreAgentHandlerInput {
  identity: EntityCoreAgentProfile;
  task: UniversalEntityTask;
  step: UniversalEntityExecutionStep;
  context: Record<string, unknown>;
  priorOutputs: Array<Record<string, unknown>>;
  privateMemory: Array<Record<string, unknown>>;
  resumeCheckpoint: Record<string, unknown> | null;
  skills: Array<Record<string, unknown>>;
  workspace: Record<string, unknown>;
  modelCentre: unknown;
}

export type EntityCoreAgentHandler = (
  input: EntityCoreAgentHandlerInput,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface EntityCoreAgentRuntimeOptions {
  handlers: Partial<Record<EntityCoreAgentId, EntityCoreAgentHandler>>;
  authorize: (input: {
    operation: "agent.execute" | "memory.read" | "memory.write" | "workspace.read" | "workspace.write";
    agentId: EntityCoreAgentId;
    permissionKeys: string[];
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    context: Record<string, unknown>;
  }) => boolean | Promise<boolean>;
  memory: {
    read(input: { agentId: EntityCoreAgentId; taskId: string; objective?: string; limit: number }): Promise<Record<string, unknown>[]>;
    append(input: { agentId: EntityCoreAgentId; taskId: string; traceId: string; entries: Array<{ title: string; content: string; source: string; evidenceRefs: string[] }> }): Promise<unknown>;
  };
  checkpoints: {
    load(input: { agentId: EntityCoreAgentId; taskId: string; traceId: string; executionRunId?: string | null; stepId: string; accountId?: string | null }): Promise<Record<string, unknown> | null>;
    loadRecord?: (input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId?: string | null;
      stepId: string;
      accountId?: string | null;
    }) => Promise<EntityAgentCheckpoint | null>;
    save(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId?: string | null;
      stepId: string;
      phase: "started" | "completed" | "failed";
      recordedAt: string;
      state: Record<string, unknown>;
    }): Promise<unknown>;
  };
  loadSkills?: (input: { agentId: EntityCoreAgentId; taskId: string; capabilityId: string }) => Promise<Record<string, unknown>[]>;
  createWorkspace?: (input: { agentId: EntityCoreAgentId; taskId: string; traceId: string }) => Promise<Record<string, unknown>>;
  workspaces?: {
    load(input: { agentId: EntityCoreAgentId; taskId: string; traceId: string }): Promise<EntityAgentWorkspace>;
    append(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      stepId: string;
      entries: EntityAgentWorkspaceArtifactDraft[];
    }): Promise<unknown>;
  };
  getAgentStatus?: (agentId: EntityCoreAgentId) => "active" | "paused" | "registered" | Promise<"active" | "paused" | "registered">;
  modelCentre?: unknown;
  maxMemoryItems?: number;
  now?: () => Date;
}

export const ENTITY_CORE_AGENT_IDS: readonly EntityCoreAgentId[];
export const ENTITY_CORE_AGENT_PROFILES: Readonly<Record<EntityCoreAgentId, EntityCoreAgentProfile>>;

export function createEntityCoreAgentRuntime(options: EntityCoreAgentRuntimeOptions): {
  listAgents(): EntityCoreAgentProfile[];
  getAgentProfile(agentId: EntityCoreAgentId): EntityCoreAgentProfile;
  authorizeStep(input: {
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    context: Record<string, unknown>;
  }): Promise<boolean>;
  getExecutors(): Record<string, (input: {
    task: UniversalEntityTask;
    step: UniversalEntityExecutionStep;
    context: Record<string, unknown>;
    priorOutputs: Array<Record<string, unknown>>;
  }) => Promise<Record<string, unknown>>>;
  getExecutorIds(): string[];
};
