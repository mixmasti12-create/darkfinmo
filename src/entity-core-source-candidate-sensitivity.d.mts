export type EntityCoreSourceCandidateStatus = "unverified_candidate";
export interface EntityCoreSourceCandidate {
  candidateId: string;
  sourceTaskId: string;
  sourceStepId: "collect-finance-evidence";
  sourceUrl: string;
  sourceHost: string;
  sourceTitle: string;
  sourceRetrievedAt: string;
  pageRetrievedAt: string;
  sourceContentHash: string;
  claimHash: string;
  entityKey: string;
  entityLabel: string;
  metricKey: string;
  reportingPeriod: string;
  reportingPeriodKey: string;
  claimText: string;
  displayValue: number;
  normalizedValue: number;
  unitKey: string;
  displayUnit: string;
  candidateStatus: EntityCoreSourceCandidateStatus;
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  quantitativeUsePolicy: "sensitivity_only_after_exact_risk_source_review";
}
export interface EntityCoreSourceCandidateOptions {
  maxCandidates?: number;
}
export interface EntityCoreSourceSensitivityOptions {
  sourceRiskStatus: "passed" | "failed" | "pending";
}
export interface EntityCoreSourceSensitivity {
  schemaVersion: 1;
  operation: "scenario_sensitivity";
  status: "illustrative_unvalidated";
  sourceBinding: {
    sourceTaskId: string;
    sourceStepId: string;
    candidateId: string;
    sourceContentHash: string;
    claimHash: string;
    sourceUrl: string;
    pageRetrievedAt: string;
    metricKey: string;
    reportingPeriodKey: string;
    unitKey: string;
  };
  sourceCandidateSnapshot: {
    candidateId: string;
    entityKey: string;
    metricKey: string;
    reportingPeriodKey: string;
    normalizedValue: number;
    unitKey: string;
    sourceContentHash: string;
    claimHash: string;
    claimTruthStatus: "not_assessed";
    sourceIndependenceStatus: "not_assessed";
  };
  baseValue: number;
  unitKey: string;
  assumptions: readonly { scenarioId: string; label: string; relativeChangePct: number }[];
  scenarios: readonly {
    scenarioId: string;
    label: string;
    relativeChangePct: number;
    impliedValue: number;
    interpretation: "hypothetical_sensitivity_not_forecast";
  }[];
  forecastGenerated: false;
  tradingDecisionGenerated: false;
  interpretation: string;
  calculationHash: string;
}
export interface EntityCoreSourceSensitivityReview {
  verificationStatus: "passed" | "failed";
  summary?: string;
  checks: readonly { checkId: string; status: "passed" | "failed" }[];
}
export function extractEntityCoreSourceCandidates(
  sources: readonly Record<string, unknown>[],
  sourceTaskId: string,
  options?: EntityCoreSourceCandidateOptions,
): Promise<EntityCoreSourceCandidate[]>;
export function deriveEntityCoreSourceSensitivity(
  candidate: EntityCoreSourceCandidate,
  options: EntityCoreSourceSensitivityOptions,
): Promise<EntityCoreSourceSensitivity>;
export function reviewEntityCoreSourceSensitivity(
  sensitivity: unknown,
  expectedCandidate: EntityCoreSourceCandidate,
  sourceRiskStatus: string,
): EntityCoreSourceSensitivityReview;
export function getEntityCoreSourceSensitivityAssumptions(): { scenarioId: string; label: string; relativeChangePct: number }[];
