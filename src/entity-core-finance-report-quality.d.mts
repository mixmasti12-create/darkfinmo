export type FinanceReportQualityCheckStatus = "passed" | "failed" | "not_applicable";

export interface FinanceReportQualityCheck {
  checkId: string;
  status: FinanceReportQualityCheckStatus;
}

export interface FinanceReportQualityReview {
  schemaVersion: 1;
  reviewType: "finance-news-report-quality";
  qualityStatus: "passed" | "needs-improvement";
  commanderReportInvocationId: string | null;
  commanderReportOutputHash: string | null;
  reportTextCharacters: number;
  evidenceRefCount: number;
  checks: FinanceReportQualityCheck[];
  findings: string[];
  recommendations: string[];
  limitations: string[];
}

export interface FinanceReportQualityVerification {
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: FinanceReportQualityCheck[];
  claimsIndependentlyVerified: false;
}

export interface ReviewEntityCoreFinanceReportQualityInput {
  commanderReport?: unknown;
  commanderInvocation?: unknown;
}

export interface VerifyFinanceReportQualityReviewInput {
  commanderReport?: unknown;
  commanderInvocation?: unknown;
  uxReview?: unknown;
  uxReviewToolInvocation?: unknown;
  uxStepCompleted?: boolean;
  riskStepCompleted?: boolean;
}

export function reviewEntityCoreFinanceReportQuality(
  input?: ReviewEntityCoreFinanceReportQualityInput
): FinanceReportQualityReview;

export function verifyFinanceReportQualityReview(
  input?: VerifyFinanceReportQualityReviewInput
): FinanceReportQualityVerification;
