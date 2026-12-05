import type {
  EntityAgentMemoryDraft,
  EntityAgentWorkspace,
  EntityAgentWorkspaceArtifactDraft,
  EntityCoreAgentId,
  EntityState,
} from "./autonomous-entity-core.ts";

export function createEntityCoreAgentStateAdapters(options: {
  loadState: () => Promise<EntityState | null>;
  saveState: (state: EntityState) => Promise<{ supported?: boolean; message?: string } | void>;
  now?: () => Date;
  makeId?: (prefix: string) => string;
}): {
  memory: {
    read(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      objective?: string;
      limit?: number;
    }): Promise<Record<string, unknown>[]>;
    append(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      entries: EntityAgentMemoryDraft[];
    }): Promise<EntityState>;
  };
  checkpoints: {
    load(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      stepId: string;
    }): Promise<Record<string, unknown> | null>;
    save(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      stepId: string;
      phase: "started" | "completed" | "failed";
      recordedAt: string;
      state: Record<string, unknown>;
    }): Promise<EntityState>;
  };
  workspaces: {
    load(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
    }): Promise<EntityAgentWorkspace>;
    append(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      stepId: string;
      entries: EntityAgentWorkspaceArtifactDraft[];
    }): Promise<EntityState>;
  };
};
