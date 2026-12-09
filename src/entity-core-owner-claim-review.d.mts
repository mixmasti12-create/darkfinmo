import type {
  EntityCoreExecutionClaimDisposition,
  EntityState,
  EntityTaskRecord,
} from "./autonomous-entity-core.ts";

export interface EntityCoreOwnerClaimReviewInput {
  state: EntityState;
  task: EntityTaskRecord;
  accountId: string;
  claimDispositions: {
    project(input: {
      accountId: string;
      taskId: string;
      traceId: string;
      executionRunId: string;
      verificationId: string;
      reviewedOutput: Record<string, unknown>;
    }): Promise<Record<string, unknown>>;
    list(input: {
      accountId: string;
      taskId?: string;
      verificationId?: string;
      candidateId?: string;
      limit?: number;
    }): Promise<EntityCoreExecutionClaimDisposition[]>;
  };
}

export interface EntityCoreOwnerClaimCandidate {
  candidateId: string;
  candidateHash: string;
  claimText: string;
  sourceRefs: string[];
  sources: Array<{
    sourceRef: string;
    title: string;
    url: string;
    publishedAt: string | null;
    retrievedAt: string;
    pageStatus: "retrieved-unverified" | "search-snippet-only" | "unknown";
    pageExcerptSha256: string | null;
  }>;
  riskStatus: string;
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
}

export interface EntityCoreOwnerClaimReviewResult {
  taskId: string;
  traceId: string;
  executionRunId: string;
  accountId: string;
  verificationId: string;
  reviewedOutput: Record<string, unknown>;
  readiness: string;
  candidates: EntityCoreOwnerClaimCandidate[];
  history: EntityCoreExecutionClaimDisposition[];
}

export function loadEntityCoreOwnerClaimReview(
  input: EntityCoreOwnerClaimReviewInput,
): Promise<EntityCoreOwnerClaimReviewResult>;
