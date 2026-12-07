export declare const BROWSER_AGENT_OS_HANDOFF_PROJECTION_VERSION: 1;
export declare const BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID: "browser-agent-os_task-input_bounded-json-object_16kb_v1";
export declare const BROWSER_AGENT_OS_MODEL_INPUT_CONTRACT_ID: "browser-agent-os.model-inference.input.v1";

export interface BrowserAgentOSHandoffProjectionInput {
  missionLimit?: number;
  taskLimit?: number;
  evidenceLimit?: number;
  modelInvocationLimit?: number;
  executionReceiptLimit?: number;
}

export interface BrowserAgentOSHandoffProjectionCore {
  listMissions(limit?: number): Promise<Array<Record<string, unknown>>>;
  listRuns(input?: { agentId?: string | null; limit?: number }): Promise<Array<Record<string, unknown>>>;
  listStored(
    storeName: "evidence" | "artifacts" | "checkpoints" | "toolInvocations" | "verifications" | "trace",
    input?: { missionId?: string | null; taskId?: string | null; agentId?: string | null; limit?: number },
  ): Promise<Array<Record<string, unknown>>>;
  listModelInvocations(input?: { missionId?: string | null; taskId?: string | null; agentId?: string | null; limit?: number }): Promise<Array<Record<string, unknown>>>;
}

export interface BrowserAgentOSHandoffProjectionResult {
  readonly projectionVersion: 1;
  readonly sourceRuntime: "browser-agent-os";
  readonly generatedAt: string;
  readonly readOnly: true;
  readonly tasks: readonly Record<string, unknown>[];
  readonly evidence: readonly Record<string, unknown>[];
  readonly modelInvocations: readonly Record<string, unknown>[];
  readonly executionReceipts: readonly import("../../shared/agent-handoff-contract.mjs").ExecutionReceiptEnvelope[];
  readonly riskVetoes: readonly Record<string, unknown>[];
  readonly skipped: Readonly<{
    tasks: readonly { sourceRef: string | null; reasonCode: string }[];
    evidence: readonly { sourceRef: string | null; reasonCode: string }[];
    modelInvocations: readonly { sourceRef: string | null; reasonCode: string }[];
    executionReceipts: readonly { sourceRef: string | null; reasonCode: string }[];
  }>;
  readonly summary: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly metadataCoverage: Readonly<Record<string, string>>;
}

export declare function createBrowserAgentOSHandoffProjection(options: {
  core: BrowserAgentOSHandoffProjectionCore;
  now?: () => Date | string | number;
}): Readonly<{
  project(input?: BrowserAgentOSHandoffProjectionInput): Promise<BrowserAgentOSHandoffProjectionResult>;
}>;
