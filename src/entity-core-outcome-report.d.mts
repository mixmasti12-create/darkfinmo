export interface EntityCoreOutcomeAgentMetric {
  agentId: string;
  displayName: string;
  role: string;
  assignedTaskCount: number;
  completedStepCount: number;
  riskVerifiedStepCount: number;
  riskRejectedStepCount: number;
  unverifiedCompletedStepCount: number;
  failedStepCount: number;
  blockedStepCount: number;
  invalidRiskReceiptCount: number;
  ambiguousRiskReceiptCount: number;
  reviewedStepCount: number;
  passedReviewCount: number;
  failedReviewCount: number;
  reviewerToolInvocationCount: number;
  sampleMayBeTruncated: boolean;
}

export interface EntityCoreOutcomeReport {
  status: "available";
  schemaVersion: 1;
  runtime: "entity-core";
  scope: "authenticated_account_local_state";
  generatedAt: string;
  sampledTaskCount: number;
  locallyLinkedTaskCount: number;
  localExecutionContextMissingTaskCount: number;
  completedParentTaskCount: number;
  failedParentTaskCount: number;
  completedStepDeliverableCount: number;
  riskVerifiedStepCount: number;
  riskRejectedStepCount: number;
  unverifiedCompletedStepCount: number;
  invalidStepReceiptCount: number;
  ambiguousStepReceiptCount: number;
  riskReviewRecordCount: number;
  riskReviewPassedCount: number;
  riskReviewFailedCount: number;
  riskReviewerInvocationCount: number;
  riskVerificationCoverageRatio: number | null;
  sampling: {
    canonicalTaskLimit: number;
    taskLimit: number;
    traceEventLimit: number;
    toolInvocationLimit: number;
    verificationLimit: number;
    canonicalTaskSampleMayBeTruncated: boolean;
    taskSampleMayBeTruncated: boolean;
    traceSampleMayBeTruncated: boolean;
    toolInvocationSampleMayBeTruncated: boolean;
    verificationSampleMayBeTruncated: boolean;
    sampleMayBeTruncated: boolean;
    allTimeTotals: false;
  };
  agentMetrics: EntityCoreOutcomeAgentMetric[];
  interpretation: string;
}
export type EntityCoreOutcomeReportResult = EntityCoreOutcomeReport
  | { status: "unavailable"; reason: "signed_in_account_required" | "entity_state_unavailable" | "canonical_task_ledger_unavailable" };

export function createEntityCoreOutcomeReport(input?: {
  state?: unknown;
  accountId?: string | null;
  canonicalTasks?: ReadonlyArray<{
    taskId: string;
    clientTaskId: string;
    assignedAgentIds: readonly string[];
    status: string;
  }>;
  now?: Date | string;
}): EntityCoreOutcomeReportResult;
