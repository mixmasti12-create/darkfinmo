export interface EntityCoreSchedulerRiskReviewPayload {
  schema: "entity-core.scheduler-risk-review-payload.v1";
  reviewedTaskId: string;
  reviewedDeliverableDigest: string;
  evidenceRefs: readonly string[];
}

export declare function createEntityCoreSchedulerRiskReviewPayload(input: {
  reviewedTaskId: string;
  reviewedDeliverableDigest: string;
  evidenceRefs: readonly string[];
}): Readonly<EntityCoreSchedulerRiskReviewPayload>;

export declare function hashEntityCoreSchedulerRiskReviewPayload(
  payload: EntityCoreSchedulerRiskReviewPayload,
): string;
