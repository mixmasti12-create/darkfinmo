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
  expectedReportText?: string;
  expectedEvidenceRefs?: string[];
  acceptedSourceUrls?: string[];
}): EntityCoreFinanceReportReviewResult;
