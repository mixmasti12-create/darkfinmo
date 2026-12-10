export interface BrowserOperationalOutcomeInput {
  agents?: readonly Record<string, unknown>[];
  missions?: readonly Record<string, unknown>[];
  tasks?: readonly Record<string, unknown>[];
  artifacts?: readonly Record<string, unknown>[];
  evidence?: readonly Record<string, unknown>[];
  runs?: readonly Record<string, unknown>[];
  verifications?: readonly Record<string, unknown>[];
  toolInvocations?: readonly Record<string, unknown>[];
  riskVetoes?: readonly Record<string, unknown>[];
  missionLimit?: number;
  runtimeReadSampleMayBeTruncated?: boolean;
  sourceReadLimits?: Readonly<Record<string, number>>;
}

export interface BrowserOperationalOutcomeAgentMetric {
  agentId: string;
  displayName: string;
  role: string;
  sampledMissionCount: number;
  completedDeliverableCount: number;
  invocationBoundRiskVerifiedDeliverableCount: number;
  unverifiedCompletedDeliverableCount: number;
  staleEvidenceDeliverableCount: number;
  failedOrCancelledDeliverableCount: number;
  invocationBoundRiskVerificationRatio: number | null;
  riskReviewTaskCount: number;
  completedRiskReviewTaskCount: number;
  riskReviewTaskCompletionRatio: number | null;
  successfulRiskVerifierToolInvocationCount: number;
  recordedPassedRiskReceiptCount: number;
  recordedFailedRiskReceiptCount: number;
  recordedRiskReceiptPassRatio: number | null;
  sampleMayBeTruncated: boolean;
}

export interface BrowserOperationalOutcomeReport {
  schemaVersion: 1;
  runtime: "browser-agent-os";
  scope: "finance_only";
  method: "exact_browser_risk_evidence_validator_invocation_receipt";
  sampledMissionCount: number;
  missionStatusCounts: Record<string, number>;
  openCriticalVetoCount: number;
  sampling: {
    missionLimit: number;
    missions: number;
    tasksPerMission: number;
    artifactsPerMission: number;
    evidencePerMission: number;
    runsPerMission: number;
    verificationsPerMission: number;
    toolInvocationsPerMission: number;
    riskVetoesPerMission: number;
    missionSampleMayBeTruncated: boolean;
    runtimeReadSampleMayBeTruncated: boolean;
    sourceReadLimits: Readonly<Record<string, number>>;
    taskSampleMayBeTruncated: boolean;
    artifactSampleMayBeTruncated: boolean;
    evidenceSampleMayBeTruncated: boolean;
    runSampleMayBeTruncated: boolean;
    verificationSampleMayBeTruncated: boolean;
    toolInvocationSampleMayBeTruncated: boolean;
    riskVetoSampleMayBeTruncated: boolean;
    sourceSampleMayBeTruncated: boolean;
    sampleMayBeTruncated: boolean;
  };
  agentMetrics: BrowserOperationalOutcomeAgentMetric[];
  interpretation: string;
}

export function createBrowserOperationalOutcomeReport(
  input?: BrowserOperationalOutcomeInput,
): Promise<BrowserOperationalOutcomeReport>;
