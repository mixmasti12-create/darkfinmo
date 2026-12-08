export interface EntityCoreQuantSourceCandidate {
  candidateId: string; sourceTaskId: string; sourceRef: string; sourceTitle: string;
  sourceUrl: string; sourceHost: string; pageRetrievedAt: string;
  pageExcerptSha256: string; statementSha256: string; sourceEvidenceRef?: string;
  entityKey: string; entityLabel: string; metricKey: string;
  reportingPeriod: string; reportingPeriodKey: string;
  displayValue: number; normalizedValue: number; unitKey: string; displayUnit: string;
  candidateStatus: "candidate_unverified"; claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed"; interpretation: "illustrative_sensitivity_not_forecast";
}
export interface EntityCoreQuantSourceBoundSensitivity {
  schemaVersion: 1; operation: "scenario_sensitivity";
  candidateId: string; sourceTaskId: string; sourceRef: string; sourceEvidenceRef: string;
  sourceRiskVerificationId: string; sourceUrl: string; sourceHost: string;
  pageRetrievedAt: string; pageExcerptSha256: string; statementSha256: string;
  entityKey: string; entityLabel: string; metricKey: string; reportingPeriodKey: string;
  baseValue: number; unitKey: string;
  assumptions: { bullChangePercent: number; baseChangePercent: number; stressChangePercent: number };
  scenarios: Array<{ label: "Bull" | "Base" | "Stress"; changePercent: number; value: number }>;
  candidateStatus: "candidate_unverified"; claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed"; interpretation: "illustrative_sensitivity_not_forecast";
  note: string;
}
export function extractEntityCoreQuantSourceCandidates(
  sources: readonly Record<string, unknown>[], sourceTaskId: string,
  options?: { now?: Date | string; maxAgeMs?: number },
): Promise<EntityCoreQuantSourceCandidate[]>;
export function matchEntityCoreQuantSourceCandidateSet(
  reviewedCandidates: readonly (EntityCoreQuantSourceCandidate & { sourceEvidenceRef?: string })[],
  recomputedCandidates: readonly EntityCoreQuantSourceCandidate[],
): boolean;
export function createEntityCoreQuantSourceBoundSensitivity(
  candidate: EntityCoreQuantSourceCandidate, sourceEvidenceRef: string, sourceRiskVerificationId: string,
): EntityCoreQuantSourceBoundSensitivity;
export function reviewEntityCoreQuantSourceBoundSensitivity(
  candidate: EntityCoreQuantSourceCandidate, sensitivity: EntityCoreQuantSourceBoundSensitivity,
  sourceEvidenceRefs: readonly string[], sourceRiskVerification: Record<string, unknown>,
): { verificationStatus: "passed" | "failed"; checks: Array<{checkId:string;status:"passed"|"failed"}>; summary: string };
