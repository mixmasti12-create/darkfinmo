import type {
  EntityAgentMemoryDraft,
  EntityAgentWorkspace,
  EntityAgentWorkspaceArtifactDraft,
  EntityCoreAgentId,
  EntityCoreToolInvocation,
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
      executionRunId?: string | null;
      stepId: string;
    }): Promise<Record<string, unknown> | null>;
    save(input: {
      agentId: EntityCoreAgentId;
      taskId: string;
      traceId: string;
      executionRunId?: string | null;
      stepId: string;
      phase: "started" | "completed" | "failed";
      recordedAt: string;
      state: Record<string, unknown>;
    }): Promise<EntityState>;
  };
  toolInvocations: {
    start(input: {
      taskId: string;
      traceId: string;
      executionRunId: string;
      stepId: string;
      agentId: EntityCoreAgentId;
      toolId: string;
      capabilityId: string;
      contractId?: string | null;
      permissionKeys?: string[];
      inputManifest?: Record<string, unknown>;
    }): Promise<EntityCoreToolInvocation>;
    finish(input: {
      invocationId: string;
      status: "succeeded" | "failed" | "interrupted";
      output?: Record<string, unknown>;
      error?: unknown;
    }): Promise<EntityState>;
  };
  verifications: {
    record(input: {
      taskId: string;
      traceId: string;
      executionRunId: string;
      reviewerAgentId: "risk-auditor";
      reviewedAgentId: EntityCoreAgentId;
      reviewedStepId: string;
      reviewScope?: "source-provenance" | "quantitative-output-integrity";
      reviewedOutput: Record<string, unknown>;
      reviewSummary: string;
      reviewChecks?: Array<{
        checkId: string;
        status: "passed" | "failed" | "not_applicable";
      }>;
      evidenceRefs: string[];
      verificationStatus?: "passed" | "failed";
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
