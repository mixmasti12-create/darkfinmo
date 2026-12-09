export interface BrowserLearningImpactInput {
  doctrine?: readonly Record<string, unknown>[];
  tasks?: readonly Record<string, unknown>[];
  runs?: readonly Record<string, unknown>[];
  traces?: readonly Record<string, unknown>[];
  evidence?: readonly Record<string, unknown>[];
  calculations?: readonly Record<string, unknown>[];
  now?: string | Date;
}
export interface BrowserLearningImpactWindow {
  taskCount: number;
  excludedTaskCount: number;
  completedCount: number;
  failedCount: number;
  blockedCount: number;
  needsReviewCount: number;
  cancelledOrExpiredCount: number;
  recordedVerificationCount: number;
  recordedPassedVerificationCount: number;
  recordedFailedVerificationCount: number;
  completionRate: number | null;
  recordedVerificationCoverageRate: number | null;
  recordedVerificationPassRate: number | null;
}
export interface BrowserLearningImpactCohort {
  agentId: string;
  taskType: string;
  complexity: string;
  status: string;
  before: BrowserLearningImpactWindow;
  after: BrowserLearningImpactWindow & { provisional: boolean };
  deltas: {
    completionRatePercentagePoints: number | null;
    recordedVerificationCoveragePercentagePoints: number | null;
    recordedVerificationPassPercentagePoints: number | null;
  } | null;
}
export interface BrowserLearningImpactEvaluation {
  ruleId: string;
  scope: string;
  status: string;
  approvedAt?: string | null;
  windowDays: number;
  minimumTasksPerWindow: number;
  sourceTaskCohortCount: number;
  cohorts: BrowserLearningImpactCohort[];
}
export interface BrowserLearningImpactReport {
  schemaVersion: 1;
  runtime: "browser-agent-os";
  scope: "finance_only";
  method: "matched_agent_task_type_complexity_before_after";
  generatedAt: string;
  evaluations: BrowserLearningImpactEvaluation[];
  sampling: {
    approvedRuleLimit: number;
    taskLimitPerAgent: number;
    approvedRuleCount: number;
    rulesMayBeTruncated: boolean;
    truncatedAgentCount: number;
    sampleMayBeTruncated: boolean;
  };
  interpretation: string;
}
export function createBrowserLearningImpactReport(input?: BrowserLearningImpactInput): BrowserLearningImpactReport;
