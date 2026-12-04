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
}
export function parseAgentJson(value: string): Record<string, unknown>;
export function expectedToolForAgent(agentId: string, taskType?: string | null): string;
export function normalizeAgentResponse(input: unknown): NormalizedAgentResponse;
export function validateTaskInputs(agentId: string, taskInput: Record<string, unknown>, taskType?: string | null): { toolId: string };
export function calculateFinance(input: Record<string, unknown>): Record<string, unknown>;
