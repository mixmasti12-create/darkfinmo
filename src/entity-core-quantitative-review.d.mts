export interface EntityCoreQuantitativeReviewCheck {
  checkId: string;
  status: "passed" | "failed" | "not_applicable";
}
export interface EntityCoreQuantitativeReviewResult {
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: EntityCoreQuantitativeReviewCheck[];
}
export function createEntityCoreQuantitativeReviewMaterial(value: unknown): Record<string, unknown> | null;
export function reviewEntityCoreQuantitativeOutput(
  material: unknown,
  sourceContext?: {
    sourceCandidate?: Record<string, unknown> | null;
    sourceRiskStatus?: string;
    requireSourceBoundSensitivity?: boolean;
  },
): EntityCoreQuantitativeReviewResult;
