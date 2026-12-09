import type {
  EntityLinkedMissionFailureDiagnostics,
  EntityLinkedMissionReceiptSummary,
  EntityLinkedMissionTerminalReceipt,
  EntityTaskRecord,
} from "./autonomous-entity-core";

export interface EntityCoreMissionTerminalReconciliationResult {
  readonly sourceTask: EntityTaskRecord;
  readonly missionId: string;
  readonly targetRuntime: "browser-agent-os" | "node-agent-os";
  readonly missionStatus: string;
  readonly totalTasks: number;
  readonly completedTasks: number;
  readonly failedTasks: number;
  readonly activeTasks: number;
  readonly riskRejectedDeliverableCount: number;
  readonly failureDiagnostics: EntityLinkedMissionFailureDiagnostics;
  readonly latestSummary: string;
  readonly receiptSummary: EntityLinkedMissionReceiptSummary;
  readonly terminalReceipt: EntityLinkedMissionTerminalReceipt | null;
  readonly updatedAt: string;
}
export function createEntityLinkedMissionFailureDiagnostics(
  mission: Record<string, unknown> & { missionId: string; tasks: readonly Record<string, unknown>[] },
  sourceRuntime: "browser-agent-os" | "node-agent-os",
): EntityLinkedMissionFailureDiagnostics;
export function reconcileEntityCoreMissionTerminalReceipt(input: {
  sourceTask: EntityTaskRecord;
  message: Record<string, unknown>;
  dispatchReceipt: Record<string, unknown>;
  mission: Record<string, unknown> & { tasks: readonly Record<string, unknown>[] };
  handoffProjection: Record<string, unknown>;
  targetRuntime?: "browser-agent-os" | "node-agent-os";
  existingTerminalReceipt?: EntityLinkedMissionTerminalReceipt | null;
}): Promise<EntityCoreMissionTerminalReconciliationResult>;
