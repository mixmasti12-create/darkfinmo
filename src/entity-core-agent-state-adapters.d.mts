import type {
  EntityAgentMemoryDraft,
  EntityAgentWorkspace,
  EntityAgentWorkspaceArtifactDraft,
  EntityCoreAgentId,
  EntityCoreToolInvocation,
  EntityCoreExecutionClaimDisposition,
  EntityState,
} from "./autonomous-entity-core.ts";

export function createEntityCoreAgentStateAdapters(options: {
  loadState: () => Promise<EntityState | null>;
  saveState: (state: EntityState) => Promise<{ supported?: boolean; message?: string } | void>;
  now?: () => Date;
  makeId?: (prefix: string) => string;
  getCurrentAccountId?: () => string | null | PromiseLike<string | null>;
  listModelInvocations?: (input: { taskId: string; limit?: number }) => PromiseLike<readonly object[]> | readonly object[];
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
  claimDispositions: {
    project(input: {
      accountId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
      verificationId: string;
      reviewedOutput: Record<string, unknown>;
    }): Promise<Record<string, unknown>>;
    list(input: { accountId: string; taskId?: string; verificationId?: string; candidateId?: string; limit?: number }): Promise<EntityCoreExecutionClaimDisposition[]>;
    record(input: {
      accountId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
      verificationId: string;
      reviewedOutput: Record<string, unknown>;
      candidateId: string;
      disposition: "supported_after_review" | "rejected_after_review" | "more_evidence_required";
      rationale: string;
      requestId: string;
      expectedPreviousDispositionId: string | null;
    }): Promise<EntityCoreExecutionClaimDisposition & { replayed?: boolean }>;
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
