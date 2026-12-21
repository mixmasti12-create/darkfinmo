import type { EntityModelInvocationRecord } from "./autonomous-entity-core";

export const ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID: "run-entity-core-quant-complex-benchmark";
export const ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID: "audit-entity-core-quant-complex-benchmark";
export const ENTITY_CORE_QUANT_COMPLEX_RISK_CHECK_IDS: readonly string[];

export interface EntityCoreQuantModelInvocationEvidence extends EntityModelInvocationRecord {}

export interface EntityCoreQuantBenchmarkModelCentre {
  getStatus(): Promise<Record<string, unknown>>;
  generate(
    messages: Array<{ role: "system" | "user"; content: string }>,
    options: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}

export interface EntityCoreQuantBenchmarkTask {
  taskId?: string;
  traceId?: string;
  executionRunId?: string | null;
  capabilityId?: string;
}

export interface EntityCoreQuantBenchmarkStep {
  stepId?: string;
  agentId?: string;
}

export interface EntityCoreQuantBenchmarkCaseResult {
  caseId: string;
  status: "passed" | "failed";
  output: Record<string, unknown> | null;
  checks: Record<string, boolean>;
  checksPassed: number;
  checksTotal: number;
  modelInvocation: {
    invocationId: string;
    outputHash: string;
    modelName: string;
    promptTemplateId: string;
  };
}

export interface EntityCoreQuantBenchmarkArtifact extends Record<string, unknown> {
  suiteId: string;
  suiteVersion: number;
  sourceRuntime: "entity-core";
  agentId: "quant-strategist";
  capabilityId: string;
  workUnitType: string;
  taskProfileId: string;
  complexity: "complex";
  artifactType: "quant_complex_finance_calculation_benchmark";
  modelName: string;
  modelDigest: string;
  providerId: "browser-webgpu";
  providerKind: "browser_webllm";
  modelPassed: boolean;
  syntheticDataOnly: true;
  toolExecutionPerformed: false;
  liveSourcesRetrieved: false;
  taskId: string;
  traceId: string;
  executionRunId: string;
  accountId: string;
  caseResults: EntityCoreQuantBenchmarkCaseResult[];
  recordedAt: string;
}

export interface EntityCoreQuantComplexBenchmarkResult {
  taskDisposition: "completed";
  summary: string;
  modelInvocation: {
    invocationId: string;
    outputHash: string;
  };
  quantComplexBenchmarkArtifact: EntityCoreQuantBenchmarkArtifact;
  quantComplexBenchmarkArtifactHash: string;
  quantComplexBenchmarkStatus: "passed" | "failed";
}

export interface EntityCoreQuantComplexRiskResult {
  taskDisposition: "completed" | "blocked";
  summary: string;
  quantComplexBenchmarkRiskReview: {
    status: "passed" | "failed";
    passed: boolean;
    reviewerAgentId: "risk-auditor";
    sourceRuntime: "entity-core";
    reviewScope: "model_task_benchmark_artifact_integrity";
    targetTaskId: string;
    targetRunId: string;
    targetArtifactHash: string;
    reviewedAt: string;
    response: Record<string, unknown> | null;
    modelInvocation: { invocationId: string; outputHash: string };
    checks?: Array<{ checkId: string; status: "passed" | "failed" }>;
  };
  reviewChecks: Array<{ checkId: string; status: "passed" | "failed" }>;
  reviewSummary: string;
  verificationStatus: "passed" | "failed";
}

export interface EntityCoreQuantComplexBenchmarkRuntimeInput {
  task: EntityCoreQuantBenchmarkTask;
  step: EntityCoreQuantBenchmarkStep;
  context: Record<string, unknown>;
  priorOutputs?: Array<{ stepId: string; agentId?: string; output: Record<string, unknown> }>;
  modelCentre?: EntityCoreQuantBenchmarkModelCentre;
  listModelInvocations(input: { taskId: string; limit?: number }): Promise<EntityCoreQuantModelInvocationEvidence[]>;
}

export function runEntityCoreQuantComplexBenchmark(
  input: EntityCoreQuantComplexBenchmarkRuntimeInput,
): Promise<EntityCoreQuantComplexBenchmarkResult>;

export function evaluateEntityCoreQuantComplexBenchmarkReview(input: {
  task: EntityCoreQuantBenchmarkTask;
  quantOutput: Record<string, unknown> | null;
  riskOutput: Record<string, unknown> | null;
  accountId: string;
  listModelInvocations: EntityCoreQuantComplexBenchmarkRuntimeInput["listModelInvocations"];
}): Promise<{
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: Record<string, boolean>;
  reviewChecks: Array<{ checkId: string; status: "passed" | "failed" }>;
  artifactHash: string | null;
}>;

export function runEntityCoreQuantComplexBenchmarkRiskAudit(
  input: EntityCoreQuantComplexBenchmarkRuntimeInput,
): Promise<EntityCoreQuantComplexRiskResult>;
