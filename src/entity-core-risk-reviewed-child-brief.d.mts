export interface EntityCoreChildTaskRecord {
  taskId: string;
  traceId: string;
  executionRunId: string;
  status: string;
  parentTaskId?: string | null;
  childTaskIds?: readonly string[];
  conversationId: string;
  domain: string;
  capabilityId: string;
  canonicalAccountId?: string | null;
  capabilityInputFingerprint: string | null;
  executionPlan?: { steps: ReadonlyArray<{ stepId: string; agentId: string; executorId: string }> } | null;
  capabilityCheckpoints: ReadonlyArray<{
    stageId: string;
    agentId?: string | null;
    status: string;
    inputFingerprint: string;
    output: Record<string, unknown> | null;
  }>;
}

export interface EntityCoreRiskReviewedChildBriefInput {
  parentTask: EntityCoreChildTaskRecord;
  dataScoutTask: EntityCoreChildTaskRecord;
  riskTask: EntityCoreChildTaskRecord;
  dataScoutOutput: Record<string, unknown>;
  riskOutput: Record<string, unknown>;
  verifications: readonly unknown[];
  toolInvocations: readonly unknown[];
}

export interface EntityCoreRiskReviewedChildBrief {
  schemaVersion: 1;
  parentTaskId: string;
  parentTraceId: string;
  parentExecutionRunId: string;
  accountId: string | null;
  dataScoutTaskId: string;
  dataScoutTraceId: string;
  dataScoutExecutionRunId: string;
  dataScoutInvocationId: string;
  dataScoutInvocationOutputHash: string;
  riskTaskId: string;
  riskTraceId: string;
  riskExecutionRunId: string;
  riskInvocationId: string;
  riskInvocationOutputHash: string;
  verificationId: string;
  evidenceRefs: string[];
  sourceCount: number;
  sources: Array<{
    title: string;
    url: string;
    publicationDate: string | null;
    retrievedAtUtc: string;
    pageRetrievedAtUtc: string | null;
    pageStatus: "retrieved-unverified" | "search-snippet-only" | "not_classified";
  }>;
  claimTruthStatus: "not_assessed";
  publisherAuthenticityStatus: "not_authenticated";
  sourceIndependenceStatus: "not_assessed";
  eventDatePolicy: "not_inferred";
  interpretation: "risk_verified_child_task_source_capture_integrity_only";
}

export function createEntityCoreRiskReviewedChildBrief(
  input: EntityCoreRiskReviewedChildBriefInput,
): Promise<EntityCoreRiskReviewedChildBrief>;
