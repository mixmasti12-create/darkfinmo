export type EntityCoreQuantSourceCandidateStatus = "passed" | "not_available" | "ambiguous" | "invalid_capture";
export type EntityCoreQuantSourceCheckStatus = "passed" | "failed" | "not_applicable";
export type EntityCoreSourceDateStatus = "reported_unverified" | "not_reported" | "unparseable";

export interface EntityCoreQuantSourceDateLineage {
  sourceIndex: number;
  sourceUrl: string;
  sourcePageHash: string | null;
  pageFinalUrl: string | null;
  pageFinalUrlStatus: "reported_unverified" | "not_reported" | "invalid";
  pageCanonicalUrl: string | null;
  pageCanonicalUrlStatus: "declared_unverified" | "not_reported" | "declared_unusable" | "invalid";
  searchProviderPublicationDate: string | null;
  searchProviderPublicationDateStatus: EntityCoreSourceDateStatus;
  publisherPagePublicationDate: string | null;
  publisherPagePublicationDateStatus: EntityCoreSourceDateStatus;
  publicationDateBasis: "publisher_page_reported" | "search_provider_reported" | "not_reported";
  retrievalTimestamp: string | null;
  retrievalTimestampStatus: EntityCoreSourceDateStatus;
  reportingPeriodKeys: string[];
  eventDate: string | null;
  /** Legacy receipts may omit the explicit event-date evidence fields. */
  eventDateStatus: "reported_unverified" | "not_extracted" | "ambiguous" | "unparseable";
  eventDateBasis?: "explicit_event_phrase" | null;
  eventDateEvidenceHash?: string | null;
  sourceRightsStatus: "not_assessed";
}

export interface EntityCoreQuantSourceCandidate {
  candidateId: string;
  sourceIndex: number;
  sourceUrl: string;
  sourceTitle: string;
  sourcePageHash: string;
  sourcePageRetrievedAt: string;
  sourcePageFinalUrl: string | null;
  sourcePageFinalUrlStatus: "reported_unverified" | "not_reported";
  sourcePageCanonicalUrl: string | null;
  sourcePageCanonicalUrlStatus: "declared_unverified" | "not_reported" | "declared_unusable";
  sentenceHash: string;
  contextMode?: "previous_sentence_same_paragraph";
  contextSentenceHash?: string;
  entityHintHash?: string | null;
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

export type EntityCoreQuantSourceComparisonGroupStatus =
  | "single_source" | "values_agree" | "values_conflict" | "within_source_conflict";

export type EntityCoreClaimAssessmentStatus =
  | "single_source_only"
  | "matching_values_unverified"
  | "conflicting_values"
  | "conflicting_values_within_source";

export interface EntityCoreClaimAssessment {
  version: 1;
  status: EntityCoreClaimAssessmentStatus;
  valueComparisonStatus: EntityCoreQuantSourceComparisonGroupStatus;
  corroborationStatus: "not_assessed";
  publisherAuthenticityStatus: "not_assessed";
  documentAuthorshipStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  claimTruthStatus: "not_assessed";
  contentReuseRightsStatus: "not_assessed";
  chronologyInterpretation: "publication_and_event_dates_source_reported_unverified_retrieval_timestamp_recorded";
  uncertaintyReasons: string[];
}

export interface EntityCoreRegisteredDomainIdentity {
  category: "publisher" | "official";
  canonicalName: string;
  domain: string;
  identityGroup: string;
}

export interface EntityCoreQuantSourceComparisonSource {
  sourceUrl: string;
  host: string;
  /** Optional for compatibility with comparison receipts created before registry enrichment. */
  registeredDomainIdentity?: EntityCoreRegisteredDomainIdentity | null;
  candidateIds: string[];
  /** Original captured-source indexes used by these candidates; joined to the Risk-verified date-lineage manifest. */
  sourceIndices?: number[];
  normalizedValues: number[];
}

export interface EntityCoreQuantSourceComparisonGroup {
  entityKey: string;
  entityLabel: string;
  metricKey: string;
  reportingPeriodKey: string;
  unitKey: string;
  candidateCount: number;
  sourceCount: number;
  distinctHostCount: number;
  /** Count of canonical names present in the curated hostname identity registry, not independent publishers. */
  registeredIdentityCount?: number;
  registeredIdentities?: EntityCoreRegisteredDomainIdentity[];
  unregisteredHostCount?: number;
  values: number[];
  sources: EntityCoreQuantSourceComparisonSource[];
  status: EntityCoreQuantSourceComparisonGroupStatus;
  /** Structured evidence state; observed value agreement is not corroboration. */
  claimAssessment?: EntityCoreClaimAssessment;
}

export interface EntityCoreQuantSourceComparison {
  version: 1;
  /** Present on comparisons enriched with the current finance-source hostname registry. */
  identityRegistryVersion?: 1;
  /** Present when comparison sources link back to the Risk-verified sourceDateLineage manifest. */
  captureLineageVersion?: 1;
  /** Present when each comparison scope carries a Risk-recomputable claim assessment. */
  claimAssessmentVersion?: 1;
  status: "not_available" | EntityCoreQuantSourceComparisonGroupStatus | "multiple_scopes";
  candidateCount: number;
  coverageLimited: boolean;
  groups: EntityCoreQuantSourceComparisonGroup[];
  claimTruthStatus: "not_assessed";
  sourceIndependenceStatus: "not_assessed";
  interpretation: "observed_value_comparison_not_claim_verification";
  summary: string;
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
  /** Bounded value comparison; it does not establish truth or source independence. */
  crossSourceComparison?: EntityCoreQuantSourceComparison;
  crossSourceComparisonHash?: string;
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
  sourcePageFinalUrl: string | null;
  sourcePageFinalUrlStatus: "reported_unverified" | "not_reported";
  sourcePageCanonicalUrl: string | null;
  sourcePageCanonicalUrlStatus: "declared_unverified" | "not_reported" | "declared_unusable";
  sentenceHash: string;
  contextMode?: "previous_sentence_same_paragraph";
  contextSentenceHash?: string;
  entityHintHash?: string | null;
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
