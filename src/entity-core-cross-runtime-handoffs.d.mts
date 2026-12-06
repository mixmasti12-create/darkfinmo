export type EntityCoreTargetExecutionStatus =
  | "not_dispatched"
  | "tasks_queued"
  | "in_progress"
  | "needs_review"
  | "completed"
  | "failed"
  | "projection_incomplete";

export interface EntityCoreTargetHandoffProgress {
  readonly correlationStatus: "confirmed" | "unconfirmed";
  readonly reasonCode?: string;
  readonly executionStatus: EntityCoreTargetExecutionStatus;
  readonly targetTaskCount: number;
  readonly targetTaskCompletedCount: number;
  readonly targetTaskFailedCount: number;
  readonly targetTaskActiveCount: number;
  readonly executionReceiptCount: number;
  readonly completedExecutionReceiptCount: number;
  readonly riskVerifiedReceiptCount: number;
  readonly awaitingRiskVerificationCount: number;
  readonly failedVerificationCount: number;
  readonly updatedAt: string;
}

export declare function projectEntityCoreTargetHandoffProgress(input: {
  sourceTask: Record<string, unknown>;
  coordinationMessages: readonly Record<string, unknown>[];
  targetMissions: readonly Record<string, unknown>[];
  targetHandoffs: Record<string, unknown>;
  now?: () => Date | string | number;
}): EntityCoreTargetHandoffProgress;
