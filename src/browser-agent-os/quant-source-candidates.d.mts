export interface BrowserQuantSourceCandidate {
  candidateId: string;
  sourceTaskId: string;
  sourceFactId: string;
  entityKey: string;
  entityLabel: string;
  metricKey: string;
  reportingPeriod: string;
  reportingPeriodKey: string;
  displayValue: number;
  normalizedValue: number;
  unitKey: string;
  displayUnit: string;
  sourceHost: string;
  sourceUrl: string;
  retrievedAtUtc: string | null;
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  interpretation: "illustrative_sensitivity_not_forecast";
}
export function extractBrowserQuantSourceCandidates(
  evidenceFacts: unknown[],
  sourceTaskId: string,
): Promise<BrowserQuantSourceCandidate[]>;
export function validateBrowserQuantSourceCandidateLineage(input: {
  binding: Record<string, unknown>;
  candidateReview: Record<string, unknown>;
  expectedCandidate: Record<string, unknown>;
  calculation: Record<string, unknown>;
  evidenceFactIds: string[];
  requestedCalculation: Record<string, unknown>;
}): boolean;
