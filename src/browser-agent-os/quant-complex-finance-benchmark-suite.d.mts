export interface QuantComplexBenchmarkCase {
  caseId: string;
  name: string;
  prompt: string;
  schema: Record<string, unknown>;
  fields: string[];
}
export const QUANT_COMPLEX_FINANCE_CALCULATION_SUITE: {
  suiteId: string;
  version: number;
  sourceRuntime: "browser-agent-os";
  agentId: "quant-strategist";
  taskType: "finance_calculation";
  workUnitType: "finance_calculation";
  taskProfileId: "agent-task:finance_calculation";
  complexity: "complex";
  syntheticDataOnly: true;
  executionScope: "local_model_structured_response_only";
  toolExecutionPerformed: false;
  liveSourcesRetrieved: false;
  artifactType: "quant_complex_finance_calculation_benchmark";
  interpretation: string;
  cases: readonly QuantComplexBenchmarkCase[];
};
export function evaluateQuantComplexBenchmarkCase(caseId: string, value: unknown): {
  output: Record<string, unknown> | null;
  checks: Record<string, boolean>;
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
};
export function reviewQuantComplexBenchmarkArtifact(artifact: Record<string, unknown>): {
  checks: Record<string, boolean>;
  passed: boolean;
  checksPassed: number;
  checksTotal: number;
  modelPassed: boolean;
  interpretation: string;
};
