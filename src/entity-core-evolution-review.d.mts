import type {
  EntityAgentWorkspaceArtifactDraft,
  EntityTaskRecord,
  EntityTaskTraceEvent,
} from "./autonomous-entity-core.ts";

export type EntityCoreEvolutionModelInvocation = {
  agentId: "commander" | "evolution-agent" | "risk-auditor";
  stepId: string;
  invocationId: string;
  outputHash: string;
};

export type EntityCoreEvolutionModel = {
  generate(
    messages: Array<{ role: "system" | "user"; content: string }>,
    options: {
      temperature: number;
      maxTokens: number;
      system: "agent-os";
      providerId: "browser-webgpu";
      agentId: EntityCoreEvolutionModelInvocation["agentId"];
      sourceTaskId: string;
      sourceStepId: string;
      sourceExecutionRunId: string;
      sourceAccountId?: string;
      promptTemplateId: string;
      inputContractId: string;
      outputContractId: string;
      safetyDisposition: "permitted";
    },
  ): Promise<{
    content: string;
    invocationRecorded?: boolean;
    invocationId?: string;
    invocationOutputHash?: string;
  }>;
};

export type EntityCoreEvolutionReviewRecommendation = {
  title: string;
  observation: string;
  recommendation: string;
  targetAgentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  sourceReferences: Array<{
    type: "task" | "trace" | "checkpoint" | "evidence"
      | "mission-task" | "mission-run" | "mission-trace" | "mission-evidence"
      | "mission-calculation" | "mission-artifact" | "mission-verification" | "mission-veto";
    id: string;
  }>;
  targetedResearchPlan: {
    objective: string;
    questions: string[];
    evidenceToCollect: string[];
    acceptanceCriteria: string[];
  } | null;
  expectedEffect: string;
  successMetric: string;
  riskNote: string;
  testPlan: string;
  rollbackPlan: string;
  resourceImpact: string;
  riskReview: {
    reviewerAgentId: "risk-auditor";
    passed: boolean;
    explanation: string;
    objections: string[];
  };
  status: "awaiting-human-approval" | "risk-review-needed";
};

export type EntityCoreEvolutionReviewResult = {
  taskId: string;
  traceId: string;
  linkedMissionId: string | null;
  executionRunId: string;
  modelInvocations: EntityCoreEvolutionModelInvocation[];
  reviewedAt: string;
  commanderSummary: string;
  evolutionSummary: string;
  diagnosticThemes: string[];
  recommendations: EntityCoreEvolutionReviewRecommendation[];
  artifacts: EntityAgentWorkspaceArtifactDraft[];
  recommendationCount: number;
  modelWeightsChanged: false;
  followUpTasksCreated: 0;
  doctrineActivated: false;
};

export function runEntityCoreEvolutionReview(input: {
  task: EntityTaskRecord;
  traceEvents: EntityTaskTraceEvent[];
  model: EntityCoreEvolutionModel;
  providerId: "browser-webgpu";
  executionRunId: string;
  accountId?: string;
  linkedMissionSnapshot?: Record<string, unknown>;
  now?: Date;
}): Promise<EntityCoreEvolutionReviewResult>;

export type EntityCoreEvolutionProposalArtifact = {
  title: string;
  observation: string;
  recommendation: string;
  targetAgentId: "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  riskReviewPassed: boolean;
  targetedResearchPlan: {
    objective: string;
    questions: string[];
    evidenceToCollect: string[];
    acceptanceCriteria: string[];
  } | null;
};

export function parseEntityCoreEvolutionProposalArtifact(
  content: unknown,
): EntityCoreEvolutionProposalArtifact | null;

export function formatEntityCoreEvolutionProposalArtifact(
  content: string,
): string | null;

export function buildEntityCoreEvolutionResearchPrompt(
  content: string,
): string | null;
