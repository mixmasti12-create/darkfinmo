export const BROWSER_OUTCOME_REPORT_LIMITS: Readonly<{
  missions: 80;
  tasks: 2000;
  runs: 2500;
  artifacts: 3000;
  verifications: 1000;
  toolInvocations: 3000;
  traces: 4000;
  riskVetoes: 1000;
}>;

export interface BrowserAgentOutcomeMetric {
  agentId: string;
  displayName: string;
  role: string;
  sampledMissionCount: number;
  completedDeliverableCount: number;
  invocationBoundRiskVerifiedDeliverableCount: number;
  unverifiedCompletedDeliverableCount: number;
  invocationBoundRiskVerificationRatio: number | null;
  riskReviewTaskCount: number;
  completedRiskReviewTaskCount: number;
  riskReviewTaskCompletionRatio: number | null;
  riskVerifierToolInvocationCount: number;
  riskReviewPassedReceiptCount: number;
  riskReviewFailedReceiptCount: number;
  riskReviewReceiptPassRatio: number | null;
  ambiguousReviewReceiptCount: number;
  invalidReviewReceiptCount: number;
  sampleMayBeTruncated: boolean;
}

export interface BrowserAgentOutcomeReport {
  schemaVersion: 1;
  runtime: "browser-agent-os";
  scope: "finance_only";
  method: string;
  generatedAt: string;
  sampledMissionCount: number;
  sampling: {
    missionLimit: number;
    taskLimit: number;
    runLimit: number;
    artifactLimit: number;
    verificationLimit: number;
    toolInvocationLimit: number;
    traceLimit: number;
    riskVetoLimit: number;
    missionSampleMayBeTruncated: boolean;
    taskSampleMayBeTruncated: boolean;
    runSampleMayBeTruncated: boolean;
    artifactSampleMayBeTruncated: boolean;
    verificationSampleMayBeTruncated: boolean;
    toolInvocationSampleMayBeTruncated: boolean;
    traceSampleMayBeTruncated: boolean;
    riskVetoSampleMayBeTruncated: boolean;
    sourceReadSampleMayBeTruncated: boolean;
    sourceReadLimits: Readonly<Record<string, number>>;
    sampleMayBeTruncated: boolean;
    allTimeTotals: false;
  };
  agentMetrics: BrowserAgentOutcomeMetric[];
  interpretation: string;
}

export function createBrowserAgentOutcomeReport(input?: {
  agents?: ReadonlyArray<{ agentId: string; displayName: string; role: string }>;
  missions?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  runs?: Array<Record<string, unknown>>;
  artifacts?: Array<Record<string, unknown>>;
  verifications?: Array<Record<string, unknown>>;
  toolInvocations?: Array<Record<string, unknown>>;
  traces?: Array<Record<string, unknown>>;
  riskVetoes?: Array<Record<string, unknown>>;
  sourceReadSampleMayBeTruncated?: boolean;
  sourceReadLimits?: Readonly<Record<string, number>>;
  now?: Date | string;
}): Promise<BrowserAgentOutcomeReport>;
