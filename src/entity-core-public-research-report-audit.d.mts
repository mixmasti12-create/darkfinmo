export interface PublicResearchSource {
  title: string;
  url: string;
  publishedAt?: string | null;
  retrievedAt: string;
  pagePublishedAt?: string | null;
  pageRetrievedAt?: string | null;
}

export interface PublicResearchCommanderReport {
  reportText: string;
  draftAnswer: string;
  evidenceRefs: string[];
}

export interface PublicResearchReportReviewCheck {
  checkId: string;
  status: "passed" | "failed";
}

export interface PublicResearchReportReview {
  verificationStatus: "passed" | "failed";
  checks: readonly PublicResearchReportReviewCheck[];
  summary: string;
}

export declare const PUBLIC_RESEARCH_REPORT_LIMITATIONS: string;

export interface PublicResearchRetrievalSummarySource extends PublicResearchSource {
  snippet?: string | null;
  pageExcerpt?: string | null;
}

export declare function buildEntityCorePublicResearchRetrievalSummary(input: {
  query: string;
  sources?: readonly PublicResearchRetrievalSummarySource[];
  warning?: string | null;
  retrievedAt?: string | null;
}): string;

export declare function buildEntityCorePublicResearchReportText(
  answer: string,
  sources?: readonly PublicResearchSource[],
): string;

export declare function verifyEntityCorePublicResearchReport(input?: {
  commanderReport?: unknown;
  expectedEvidenceRefs?: readonly string[];
  acceptedSources?: readonly PublicResearchSource[];
  acceptedSourceUrls?: readonly string[];
}): PublicResearchReportReview;
