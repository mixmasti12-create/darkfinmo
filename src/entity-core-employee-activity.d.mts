export type EntityCoreEmployeeActivityId =
  | "commander"
  | "data-scout"
  | "quant-strategist"
  | "risk-auditor"
  | "ux-intelligence"
  | "evolution-agent";

export interface EntityCoreEmployeeActivity {
  assignedTaskCount: number;
  completedTaskCount: number;
  activeTaskCount: number;
  waitingTaskCount: number;
  failedTaskCount: number;
  interruptedTaskCount: number;
  cancelledTaskCount: number;
  checkpointCounts: {
    started: number;
    completed: number;
    failed: number;
  };
  toolReceiptCounts: {
    started: number;
    succeeded: number;
    failed: number;
    interrupted: number;
  };
  riskReviewCounts:
    | { performed: number; passed: number; failed: number }
    | { reviewed: number; passed: number; failed: number };
  latestActivity: {
    kind: "checkpoint" | "tool-receipt" | "risk-review";
    recordedAt: string;
  } | null;
  latestCheckpoint: {
    taskId: string;
    stepId: string;
    phase: "started" | "completed" | "failed";
    attempt: number;
    recordedAt: string;
    taskStatus: string | null;
  } | null;
}

export function createEntityCoreEmployeeActivityReport(
  state: unknown,
  accountId?: string | null,
): Record<EntityCoreEmployeeActivityId, EntityCoreEmployeeActivity>;
