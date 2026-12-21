export interface EntityCoreFinanceReportReviewCheck {
  checkId: string;
  status: "passed" | "failed";
}

export interface EntityCoreFinanceReportReviewResult {
  verificationStatus: "passed" | "failed";
  checks: ReadonlyArray<Readonly<EntityCoreFinanceReportReviewCheck>>;
  summary: string;
}

export function verifyEntityCoreFinanceReport(input?: {
  commanderReport?: { reportText?: unknown; evidenceRefs?: unknown } | null;
  expectedReportText: string;
  expectedEvidenceRefs?: string[];
  acceptedSourceUrls?: string[];
  expectedReportSha256?: string;
  financeReportUxReview?: {
    reviewType?: string;
    reportSha256?: string;
    verificationStatus?: string;
    evidenceRefs?: string[];
    checks?: Array<{ checkId?: string; status?: string }>;
  };
}): EntityCoreFinanceReportReviewResult;
