export interface CorrelatedBrowserMissionReceipt {
  readonly targetTaskId: string;
  readonly receiptId: string;
  readonly runId: string;
  readonly agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  readonly outcome:
    | "completed" | "failed" | "blocked" | "interrupted" | "waiting_for_input"
    | "waiting_for_approval" | "waiting_for_children" | "needs_review" | "cancelled" | "expired";
  readonly verificationStatus: "passed" | "failed" | "pending" | "not_required" | "not_recorded";
  readonly endedAtUtc: string;
  readonly recordedAtUtc: string;
  readonly resultHash: string | null;
  readonly resultArtifactId: string | null;
}

export interface CorrelatedBrowserMissionReceiptSummary {
  readonly version: 1;
  readonly sourceTaskId: string;
  readonly coordinationMessageId: string;
  readonly missionId: string;
  readonly targetTaskCount: number;
  readonly correlatedTaskCount: number;
  readonly taskCoverage: "complete" | "partial";
  readonly receiptCoverage: "complete" | "partial";
  readonly receiptCount: number;
  readonly receipts: readonly CorrelatedBrowserMissionReceipt[];
  readonly projectedAt: string;
}

export declare function correlateBrowserAgentMissionReceipts(input: {
  sourceTask: Record<string, unknown>;
  message: Record<string, unknown>;
  mission: Record<string, unknown>;
  handoffProjection: Record<string, unknown>;
}): CorrelatedBrowserMissionReceiptSummary;
