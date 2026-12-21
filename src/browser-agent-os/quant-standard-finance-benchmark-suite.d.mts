export interface QuantStandardBenchmarkCase {
  caseId: string;
  name: string;
  prompt: string;
  schema: Record<string, unknown>;
  fields: string[];
}
export const QUANT_STANDARD_FINANCE_CALCULATION_SUITE: {
  suiteId: string;
  version: number;
  sourceRuntime: "browser-agent-os";
  agentId: "quant-strategist";
  taskType: "finance_calculation";
  workUnitType: "finance_calculation";
  taskProfileId: "agent-task:finance_calculation";
  complexity: "standard";
  syntheticDataOnly: true;
  executionScope: "local_model_structured_response_only";
  toolExecutionPerformed: false;
  liveSourcesRetrieved: false;
  interpretation: string;
  cases: readonly QuantStandardBenchmarkCase[];
};
export function evaluateQuantStandardBenchmarkCase(caseId: string, value: unknown): {
  output: Record<string, unknown> | null;
  checks: Record<string, boolean>;
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
};
export function reviewQuantStandardBenchmarkArtifact(artifact: Record<string, unknown>): {
  checks: Record<string, boolean>;
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
  modelPassed: boolean;
  interpretation: string;
};
