export type BusinessCapabilityRuntimeId = "node-agent-os" | "browser-agent-os" | "entity-core";
export type BusinessCapabilityAgentId = "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence" | "evolution-agent";
export interface BusinessCapabilityTaskAssignmentDecision {
  allowed: boolean;
  reasonCode: string;
  runtime: BusinessCapabilityRuntimeId;
  workUnitType: string;
  agentId: BusinessCapabilityAgentId;
  capabilityId?: string;
  capabilityVersion?: string;
  domain?: string;
  executionMode?: "read-only" | "deterministic" | "coordination" | "advisory" | "disabled";
  approvalGate?: "approved-task" | "commander-human-review" | "owner-action" | "disabled";
  reviewerAgentId?: BusinessCapabilityAgentId | null;
  requiredEvidence?: string[];
  expectedDeliverables?: string[];
  authorityBoundary?: string[];
  externalWriteAllowed?: false;
  candidateCapabilityIds?: string[];
}
/** Resolve the sole BCL accountability tuple. This is not a permission grant or tool authorization. */
export function resolveBusinessCapabilityTaskAssignment(input: {
  runtime: BusinessCapabilityRuntimeId;
  workUnitType: string;
  agentId: BusinessCapabilityAgentId;
}): BusinessCapabilityTaskAssignmentDecision;
