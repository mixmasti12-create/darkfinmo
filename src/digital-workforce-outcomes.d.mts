export type DigitalWorkforceRuntimeId = "node-agent-os" | "browser-agent-os" | "entity-core";

export interface DigitalWorkforceAgentMetric {
  agentId: string;
  displayName: string;
  completed: number;
  riskVerified: number;
  unverified: number;
  reviewsPassed: number;
  reviewsFailed: number;
  sampleMayBeTruncated: boolean;
}

export interface DigitalWorkforceRuntimeOutcome {
  runtime: DigitalWorkforceRuntimeId;
  title: string;
  scope: string;
  unitLabel: string;
  sampleLabel: string;
  reviewsLabel: string;
  generatedAt: string | null;
  sampled: number;
  completed: number;
  riskVerified: number;
  unverified: number;
  reviewsPassed: number;
  reviewsFailed: number;
  sampleMayBeTruncated: boolean;
  agents: DigitalWorkforceAgentMetric[];
  interpretation: string;
}

export function normalizeNodeAgentPerformanceReport(value: unknown): DigitalWorkforceRuntimeOutcome;
export function normalizeBrowserAgentOutcomeReport(value: unknown): DigitalWorkforceRuntimeOutcome;
export function normalizeEntityCoreOutcomeReport(value: unknown): DigitalWorkforceRuntimeOutcome;
