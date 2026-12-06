export interface DelegatedTaskRequest {
  agentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  taskType: "finance_research" | "finance_calculation" | "risk_review" | "news_research" | "ux_audit";
  objective: string;
  input: Record<string, unknown>;
  priority: number | null;
}
export interface NormalizedAgentResponse {
  summary: string;
  findings: string[];
  limitations: string[];
  openQuestions: string[];
  confidence: number;
  evidenceFactIds: string[];
  calculationIds: string[];
  requestReview: boolean;
  reviewReason: string;
  delegations: DelegatedTaskRequest[];
}
export function parseAgentJson(value: string): Record<string, unknown>;
export function expectedToolForAgent(agentId: string, taskType?: string | null): string;
export function normalizeAgentResponse(input: unknown): NormalizedAgentResponse;
export function validateTaskInputs(agentId: string, taskInput: Record<string, unknown>, taskType?: string | null): { toolId: string };
export function calculateFinance(input: Record<string, unknown>): Record<string, unknown>;
