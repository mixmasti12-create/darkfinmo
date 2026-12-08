export interface EntityCoreQuantitativeReviewCheck {
  checkId: string;
  status: "passed" | "failed" | "not_applicable";
}
export interface EntityCoreQuantitativeReviewResult {
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: EntityCoreQuantitativeReviewCheck[];
}
export function createEntityCoreQuantitativeReviewMaterial(value: unknown, acceptedResultCount?: number): Record<string, unknown> | null;
export function reviewEntityCoreQuantitativeSynthesis(
  value: unknown,
  allowedSourceRefs?: readonly string[],
  persistedInvocationMatch?: boolean,
): EntityCoreQuantitativeReviewResult;
export function reviewEntityCoreQuantitativeOutput(
  material: unknown,
  quantitativeSynthesis?: unknown,
  allowedSourceRefs?: readonly string[],
  persistedInvocationMatch?: boolean,
): EntityCoreQuantitativeReviewResult;
