export type AgentOSCloudJobType =
  | "finance_research"
  | "finance_calculation"
  | "risk_review"
  | "forecast_review";

export interface AgentOSCloudJobDefinition {
  readonly label: string;
  readonly agentId: "data-scout" | "quant-strategist" | "risk-auditor";
}

export interface NormalizedAgentOSCloudJob {
  readonly taskType: AgentOSCloudJobType;
  readonly requestedAgentId: AgentOSCloudJobDefinition["agentId"];
  readonly objective: string;
  readonly input: Record<string, unknown>;
  readonly executionPolicy: "manual_only";
}

export const AGENT_OS_CLOUD_JOB_TYPES: Readonly<Record<AgentOSCloudJobType, AgentOSCloudJobDefinition>>;

export const AGENT_OS_CLOUD_QUEUE_MAX_INPUT_BYTES: number;

export function normalizeAgentOSCloudJob(input: {
  taskType: string;
  requestedAgentId?: string;
  objective: string;
  input?: Record<string, unknown>;
}): Readonly<NormalizedAgentOSCloudJob>;
