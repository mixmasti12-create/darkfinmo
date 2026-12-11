export const ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID: "run-entity-core-quant-standard-benchmark";
export const ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID: "audit-entity-core-quant-standard-benchmark";
export const ENTITY_CORE_QUANT_STANDARD_RISK_CHECK_IDS: readonly string[];

export interface EntityCoreQuantModelInvocationEvidence {
  invocationId: string;
  agentId: string;
  taskId: string;
  traceId?: string | null;
  executionRunId: string;
  accountId?: string | null;
  providerId: string;
  providerKind: string;
  modelId: string;
  executionLocation: string;
  promptTemplateId: string;
  promptHash: string;
  outputHash?: string | null;
  status: string;
  durationMs: number;
  recordedAt: string;
}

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
  complexity: "standard";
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

export interface EntityCoreQuantStandardBenchmarkResult {
  taskDisposition: "completed";
  summary: string;
  modelInvocation: {
    invocationId: string;
    outputHash: string;
  };
  quantStandardBenchmarkArtifact: EntityCoreQuantBenchmarkArtifact;
  quantStandardBenchmarkArtifactHash: string;
  quantStandardBenchmarkStatus: "passed" | "failed";
}

export interface EntityCoreQuantStandardRiskResult {
  taskDisposition: "completed" | "blocked";
  summary: string;
  quantStandardBenchmarkRiskReview: {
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

export interface EntityCoreQuantStandardBenchmarkRuntimeInput {
  task: EntityCoreQuantBenchmarkTask;
  step: EntityCoreQuantBenchmarkStep;
  context: Record<string, unknown>;
  priorOutputs?: Array<{ stepId: string; agentId?: string; output: Record<string, unknown> }>;
  modelCentre?: EntityCoreQuantBenchmarkModelCentre;
  listModelInvocations(input: { taskId: string; limit?: number }): Promise<EntityCoreQuantModelInvocationEvidence[]>;
}

export function runEntityCoreQuantStandardBenchmark(
  input: EntityCoreQuantStandardBenchmarkRuntimeInput,
): Promise<EntityCoreQuantStandardBenchmarkResult>;

export function evaluateEntityCoreQuantStandardBenchmarkReview(input: {
  task: EntityCoreQuantBenchmarkTask;
  quantOutput: Record<string, unknown> | null;
  riskOutput: Record<string, unknown> | null;
  accountId: string;
  listModelInvocations: EntityCoreQuantStandardBenchmarkRuntimeInput["listModelInvocations"];
}): Promise<{
  verificationStatus: "passed" | "failed";
  summary: string;
  checks: Record<string, boolean>;
  reviewChecks: Array<{ checkId: string; status: "passed" | "failed" }>;
  artifactHash: string | null;
}>;

export function runEntityCoreQuantStandardBenchmarkRiskAudit(
  input: EntityCoreQuantStandardBenchmarkRuntimeInput,
): Promise<EntityCoreQuantStandardRiskResult>;
