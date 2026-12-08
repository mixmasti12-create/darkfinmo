export type EntityCoreQuantSourceCandidateStatus = "passed" | "not_available" | "ambiguous" | "invalid_capture";
export type EntityCoreQuantSourceCheckStatus = "passed" | "failed" | "not_applicable";
export type EntityCoreSourceDateStatus = "reported_unverified" | "not_reported" | "unparseable";

export interface EntityCoreQuantSourceDateLineage {
  sourceIndex: number;
  sourceUrl: string;
  sourcePageHash: string | null;
  searchProviderPublicationDate: string | null;
  searchProviderPublicationDateStatus: EntityCoreSourceDateStatus;
  publisherPagePublicationDate: string | null;
  publisherPagePublicationDateStatus: EntityCoreSourceDateStatus;
  publicationDateBasis: "publisher_page_reported" | "search_provider_reported" | "not_reported";
  retrievalTimestamp: string | null;
  retrievalTimestampStatus: EntityCoreSourceDateStatus;
  reportingPeriodKeys: string[];
  eventDate: null;
  eventDateStatus: "not_extracted";
  sourceRightsStatus: "not_assessed";
}

export interface EntityCoreQuantSourceCandidate {
  candidateId: string;
  sourceIndex: number;
  sourceUrl: string;
  sourceTitle: string;
  sourcePageHash: string;
  sourcePageRetrievedAt: string;
  sentenceHash: string;
  entityKey: string;
  entityLabel: string;
  metricKey: string;
  reportingPeriod: string;
  reportingPeriodKey: string;
  displayValue: number;
  normalizedValue: number;
  unitKey: string;
  displayUnit: string;
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  interpretation: "illustrative_sensitivity_not_forecast";
}

export interface EntityCoreQuantSourceCandidateReview {
  version: 1;
  status: EntityCoreQuantSourceCandidateStatus;
  capturedPageCount: number;
  candidateCount: number;
  candidate: EntityCoreQuantSourceCandidate | null;
  /** Explicit source publication/retrieval chronology and rights-assessment boundary. */
  sourceDateLineage?: EntityCoreQuantSourceDateLineage[];
  sourceDateLineageHash?: string;
  checks: Array<{ checkId: string; status: EntityCoreQuantSourceCheckStatus }>;
  summary: string;
}

export interface EntityCoreQuantSourceSensitivityAssumptions {
  bullChangePercent: number;
  baseChangePercent: number;
  stressChangePercent: number;
}

export interface EntityCoreQuantSourceSensitivity {
  version: 1;
  operation: "scenario_sensitivity";
  candidateId: string;
  sourceUrl: string;
  sourcePageHash: string;
  sourcePageRetrievedAt: string;
  sentenceHash: string;
  entityKey: string;
  entityLabel: string;
  metricKey: string;
  reportingPeriodKey: string;
  baseValue: number;
  displayValue: number;
  unitKey: string;
  displayUnit: string;
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  interpretation: "illustrative_sensitivity_not_forecast";
  assumptions: EntityCoreQuantSourceSensitivityAssumptions;
  scenarios: Array<{ label: "Bull" | "Base" | "Stress"; changePercent: number; value: number }>;
  note: string;
  resultHash: string;
}

export interface EntityCoreQuantSourceSensitivityReview {
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: Array<{ checkId: string; status: EntityCoreQuantSourceCheckStatus }>;
}

export function sanitizeEntityCoreCapturedPageExcerpt(value: unknown): string;
export function sha256EntityCoreSourceText(value: string): Promise<string | null>;
export function extractEntityCoreQuantSourceCandidates(
  sources: readonly unknown[],
): Promise<EntityCoreQuantSourceCandidate[]>;
export function assessEntityCoreQuantSourceCandidates(
  sources: readonly unknown[],
): Promise<EntityCoreQuantSourceCandidateReview>;
export function createEntityCoreQuantSourceSensitivity(
  candidate: EntityCoreQuantSourceCandidate,
  assumptions?: EntityCoreQuantSourceSensitivityAssumptions,
): Promise<EntityCoreQuantSourceSensitivity>;
export function reviewEntityCoreQuantSourceSensitivity(input: {
  sources: readonly unknown[];
  candidateReview: EntityCoreQuantSourceCandidateReview | null;
  sensitivity: EntityCoreQuantSourceSensitivity | null;
}): Promise<EntityCoreQuantSourceSensitivityReview>;

export function normalizeEntityCoreQuantSourceCandidateReview(
  value: unknown,
): EntityCoreQuantSourceCandidateReview | null;
export function normalizeEntityCoreQuantSourceSensitivity(
  value: unknown,
): EntityCoreQuantSourceSensitivity | null;
