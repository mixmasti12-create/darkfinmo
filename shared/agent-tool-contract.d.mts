export type SharedAgentToolRuntime = "node-agent-os" | "browser-agent-os" | "entity-core";
export type SharedAgentToolRegistrationStatus =
  | "registered"
  | "enabled"
  | "disabled"
  | "unavailable"
  | "user-opt-in"
  | "handoff-only"
  | "session-only";
export type SharedAgentToolApprovalGate =
  | "none"
  | "approved-task"
  | "user-action"
  | "model-opt-in"
  | "commander-human-review";

export interface SharedAgentToolContract {
  schemaVersion: 1;
  contractId: string;
  runtime: SharedAgentToolRuntime;
  toolId: string;
  version: string;
  name: string;
  description: string;
  ownerAgentIds: readonly string[];
  executableAgentIds: readonly string[];
  permissionKeys: readonly string[];
  inputContractId: string;
  outputContractId: string;
  executorId: string;
  executionMode: string;
  dataBoundary: string;
  approvalGate: SharedAgentToolApprovalGate;
  evidencePolicy: string;
  registrationStatus: SharedAgentToolRegistrationStatus;
  executable: boolean;
  availabilityReason?: string;
}

export const SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION: 1;

export function createSharedAgentToolContractRegistry(
  contracts: readonly Omit<SharedAgentToolContract, "schemaVersion" | "contractId">[]
    | readonly SharedAgentToolContract[],
): readonly SharedAgentToolContract[];

export function validateSharedAgentToolContractRegistry(
  contracts: readonly Omit<SharedAgentToolContract, "schemaVersion" | "contractId">[]
    | readonly SharedAgentToolContract[],
): true;

export function validateSharedAgentToolContract(
  contract: Omit<SharedAgentToolContract, "schemaVersion" | "contractId"> | SharedAgentToolContract,
): true;
