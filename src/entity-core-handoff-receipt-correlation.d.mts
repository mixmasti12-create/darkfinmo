export type CorrelatedAgentRuntime = "browser-agent-os" | "node-agent-os";

export interface CorrelatedBrowserMissionReceipt {
  readonly targetTaskId: string;
  readonly receiptId: string;
  readonly runId: string;
  readonly agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  readonly taskType: string;
  readonly outcome:
    | "completed" | "failed" | "blocked" | "interrupted" | "waiting_for_input"
    | "waiting_for_approval" | "waiting_for_children" | "needs_review" | "cancelled" | "expired";
  readonly verificationStatus: "passed" | "failed" | "pending" | "not_required" | "not_recorded";
  readonly reviewerAgentId: "risk-auditor" | null;
  readonly verificationRefId: string | null;
  readonly verificationAtUtc: string | null;
  readonly endedAtUtc: string;
  readonly recordedAtUtc: string;
  readonly resultHash: string | null;
  readonly resultArtifactId: string | null;
}

export interface CorrelatedBrowserMissionRiskVeto {
  readonly vetoId: string;
  readonly taskId: string | null;
  readonly issuedByAgentId: "risk-auditor";
  readonly critical: boolean;
  readonly status: "open" | "resolved" | "closed" | "dismissed";
}

export interface CorrelatedBrowserMissionCloseoutAssessment {
  readonly ready: boolean;
  readonly outcome: "completed" | "not_ready";
  readonly reasons: readonly string[];
  readonly targetTaskCount: number;
  readonly correlatedTaskCount: number;
  readonly completedTargetTaskCount: number;
  readonly specialistTaskCount: number;
  readonly verifiedSpecialistTaskCount: number;
  readonly riskReviewTaskCount: number;
  readonly completedRiskReviewTaskCount: number;
  readonly terminalReceiptCount: number;
  readonly openCriticalVetoCount: number;
}

export interface CorrelatedBrowserMissionReceiptSummary {
  readonly version: 1;
  readonly targetRuntime: "browser-agent-os" | "node-agent-os";
  readonly sourceTaskId: string;
  readonly coordinationMessageId: string;
  readonly missionId: string;
  readonly targetTaskIds: readonly string[];
  readonly targetTaskCount: number;
  readonly correlatedTaskCount: number;
  readonly taskCoverage: "complete" | "partial";
  readonly receiptCoverage: "complete" | "partial";
  readonly receiptCount: number;
  readonly receipts: readonly CorrelatedBrowserMissionReceipt[];
  readonly riskVetoes: readonly CorrelatedBrowserMissionRiskVeto[];
  readonly riskVetoCoverage: "complete" | "partial";
  readonly closeoutAssessment: CorrelatedBrowserMissionCloseoutAssessment;
  readonly projectedAt: string;
}

export interface CorrelatedEntityCoreMissionTerminalReceipt {
  readonly version: 1;
  readonly sourceTaskRef: { readonly runtime: "entity-core"; readonly kind: "task"; readonly id: string };
  readonly sourceMessageRef: { readonly runtime: "entity-core"; readonly kind: "message"; readonly id: string };
  readonly targetMissionRef: { readonly runtime: CorrelatedAgentRuntime; readonly kind: "mission"; readonly id: string };
  readonly outcome: "completed";
  readonly targetTaskCount: number;
  readonly verifiedSpecialistTaskCount: number;
  readonly riskReviewTaskCount: number;
  readonly targetExecutionReceiptRefs: readonly {
    readonly targetTaskRef: { readonly runtime: CorrelatedAgentRuntime; readonly kind: "task"; readonly id: string };
    readonly receiptRef: { readonly runtime: CorrelatedAgentRuntime; readonly kind: "execution-receipt"; readonly id: string };
    readonly runRef: { readonly runtime: CorrelatedAgentRuntime; readonly kind: "run"; readonly id: string };
    readonly agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
    readonly taskType: string;
    readonly outcome: CorrelatedBrowserMissionReceipt["outcome"];
    readonly verificationStatus: CorrelatedBrowserMissionReceipt["verificationStatus"];
    readonly reviewerAgentId: "risk-auditor" | null;
    readonly verificationRef: { readonly runtime: CorrelatedAgentRuntime; readonly kind: "verification"; readonly id: string } | null;
    readonly verificationAtUtc: string | null;
    readonly resultHash: string | null;
    readonly resultArtifactId: string | null;
  }[];
  readonly receiptId: string;
  readonly resultHash: string;
  readonly receiptCount: number;
  readonly openCriticalVetoCount: number;
  readonly recordedAtUtc: string;
}

export declare function correlateBrowserAgentMissionReceipts(input: {
  sourceTask: Record<string, unknown>;
  message: Record<string, unknown>;
  mission: Record<string, unknown>;
  handoffProjection: Record<string, unknown>;
}): CorrelatedBrowserMissionReceiptSummary;

export declare function correlateNodeAgentMissionReceipts(input: {
  sourceTask: Record<string, unknown>;
  message: Record<string, unknown>;
  dispatchReceipt: Record<string, unknown>;
  mission: Record<string, unknown>;
  handoffProjection: Record<string, unknown>;
}): CorrelatedBrowserMissionReceiptSummary;

export declare function createEntityCoreMissionTerminalReceipt(input: {
  sourceTaskId: string;
  coordinationMessageId: string;
  missionId: string;
  receiptSummary: CorrelatedBrowserMissionReceiptSummary;
  targetRuntime?: "browser-agent-os" | "node-agent-os";
  recordedAtUtc?: string;
}): Promise<CorrelatedEntityCoreMissionTerminalReceipt>;
