import type {
  EntityAgentCheckpoint,
  EntityAgentToolInvocation,
  EntityAgentWorkspace,
  EntityCoreAgentId,
  EntityAgentWorkspaceArtifactDraft,
} from "./autonomous-entity-core.ts";

export interface EntityCoreAgentStateAdapters {
  memory: {
    read(input: { agentId: EntityCoreAgentId; taskId: string; objective?: string; limit?: number }): Promise<Record<string, unknown>[]>;
    append(input: { agentId: EntityCoreAgentId; taskId: string; traceId: string; entries: Array<{ title: string; content: string; source?: string; evidenceRefs?: string[] }> }): Promise<unknown>;
  };
  checkpoints: {
    load(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId: string;
      stepId: string;
    }): Promise<EntityAgentCheckpoint | null>;
    save(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId: string;
      stepId: string;
      phase: "started" | "completed" | "failed";
      recordedAt?: string;
      state: Record<string, unknown>;
    }): Promise<EntityAgentCheckpoint | null>;
  };
  toolInvocations: {
    start(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId: string;
      stepId: string;
      toolId: string;
      executorId: string;
      permissionKeys: string[];
      attempt: number;
      payload: unknown;
    }): Promise<EntityAgentToolInvocation>;
    finish(input: {
      invocationId: string;
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId: string;
      status: "succeeded" | "failed" | "interrupted";
      output?: unknown;
      errorCode?: string;
    }): Promise<unknown>;
  };
  workspaces: {
    load(input: { agentId: EntityCoreAgentId; taskId: string; traceId: string }): Promise<EntityAgentWorkspace>;
    append(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      stepId: string;
      entries: EntityAgentWorkspaceArtifactDraft[];
    }): Promise<unknown>;
  };
}

export function createEntityCoreAgentStateAdapters(options: {
  loadState: () => Promise<import("./autonomous-entity-core.ts").EntityState>;
  saveState: (state: import("./autonomous-entity-core.ts").EntityState) => Promise<unknown>;
  now?: () => Date;
  makeId?: (prefix: string) => string;
}): EntityCoreAgentStateAdapters;
