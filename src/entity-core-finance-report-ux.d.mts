export interface EntityCoreFinanceReportUxReview {
  reviewType: "finance-report-presentation-review.v1";
  reportSha256: string;
  verificationStatus: "passed" | "failed";
  summary: string;
  evidenceRefs: string[];
  checks: Array<{ checkId: string; status: "passed" | "failed" }>;
}
export function reviewEntityCoreFinanceReportPresentation(input?: {
  reportText?: string;
  reportSha256?: string;
  expectedRequest?: string;
  acceptedSourceUrls?: string[];
  evidenceRefs?: string[];
}): EntityCoreFinanceReportUxReview;
