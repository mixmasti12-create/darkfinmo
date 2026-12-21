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
  proposalVersion: 1 | 2;
  baselineStatus?: "not-captured";
  expectedEffect?: string;
  successMetric?: string;
  riskNote?: string;
  testPlan?: string;
  rollbackPlan?: string;
  resourceImpact?: string;
};

export function parseEntityCoreEvolutionProposalArtifact(content: unknown): EntityCoreEvolutionProposalArtifact | null;
export function formatEntityCoreEvolutionProposalArtifact(content: string): string | null;
export function buildEntityCoreEvolutionResearchPrompt(content: string): string | null;
