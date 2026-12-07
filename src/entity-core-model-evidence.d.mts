import type { ModelEvidenceProjection } from "../agent-os/model-evidence-contract.mjs";
export interface EntityCoreCanonicalEvidenceTask {
  taskId: string;
  clientTaskId: string;
  capabilityId: string;
  status: string;
  assignedAgentIds: string[];
  complexity?: string | null;
}
export function buildEntityCoreTaskModelEvidence(input: {
  accountId: string;
  task: EntityCoreCanonicalEvidenceTask;
  invocations: unknown[];
  now?: string | Date | number;
  maxAgeDays?: number;
}): Readonly<{
  sourceRuntime: "entity-core";
  accountId: string;
  taskId: string;
  clientTaskId: string;
  capabilityId: string;
  assignedAgentIds: string[];
  taskStatus: string;
  complexity: "routine" | "standard" | "complex" | "unclassified";
  recordCount: number;
  eligibleRecordCount: number;
  rejectedInvocationCount: number;
  records: ModelEvidenceProjection[];
  cohorts: Array<{ cohortKey: string; records: ModelEvidenceProjection[] }>;
  cohortStatus: "awaiting_terminal_task" | "unclassified" | "available" | "insufficient_recent_evidence";
}>;
