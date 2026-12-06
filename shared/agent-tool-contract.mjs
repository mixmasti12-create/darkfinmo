/**
 * Shared metadata envelope for tool contracts across DarkFinMo runtimes.
 *
 * This module does not execute tools, authorize callers, own JSON Schemas or
 * provide a common adapter. Each runtime remains authoritative for those
 * responsibilities. The envelope lets the systems identify equivalent
 * contract concepts without merging their execution or memory boundaries.
 */
export const SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION = 1;

const RUNTIMES = new Set(["node-agent-os", "browser-agent-os", "entity-core"]);
const REGISTRATION_STATUSES = new Set([
  "registered",
  "enabled",
  "disabled",
  "unavailable",
  "user-opt-in",
  "handoff-only",
  "session-only",
]);
const APPROVAL_GATES = new Set([
  "none",
  "approved-task",
  "user-action",
  "model-opt-in",
  "commander-human-review",
]);

function requiredText(value, field, maxLength = 180) {
  if (typeof value !== "string") throw new Error(field + " must be text.");
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength || /[\u0000-\u001f\u007f]/.test(cleaned)) {
    throw new Error(field + " must contain 1 to " + maxLength + " printable characters.");
  }
  return cleaned;
}

function ids(value, field, maxItems = 12) {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new Error(field + " must be an array of at most " + maxItems + " IDs.");
  }
  const normalized = value.map((item, index) => requiredText(item, field + "[" + index + "]", 80));
  if (new Set(normalized).size !== normalized.length) {
    throw new Error(field + " cannot contain duplicate IDs.");
  }
  return normalized;
}

function normalizeContract(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("A shared tool contract must be an object.");
  }
  const allowedKeys = new Set([
    "schemaVersion", "schemaVersion", "contractId", "runtime", "toolId", "version", "name", "description",
    "ownerAgentIds", "executableAgentIds", "permissionKeys", "inputContractId",
    "outputContractId", "executorId", "executionMode", "dataBoundary",
    "approvalGate", "evidencePolicy", "registrationStatus", "executable",
    "availabilityReason",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) throw new Error("Shared tool contract contains unsupported field " + key + ".");
  }

  if (input.schemaVersion !== undefined && input.schemaVersion !== SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION) {
    throw new Error("schemaVersion does not match the shared tool contract schema.");
  }
  if (input.schemaVersion !== undefined && input.schemaVersion !== SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION) {
    throw new Error("schemaVersion is not supported by this shared contract validator.");
  }
  const runtime = requiredText(input.runtime, "runtime", 40);
  if (!RUNTIMES.has(runtime)) throw new Error("runtime must identify a registered DarkFinMo runtime.");
  const toolId = requiredText(input.toolId, "toolId", 120);
  const contractId = runtime + ":" + toolId;
  if (input.contractId !== undefined && input.contractId !== contractId) {
    throw new Error("contractId must equal runtime + ':' + toolId.");
  }
  const version = requiredText(input.version, "version", 32);
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error("version must use semantic major.minor.patch notation.");
  }
  const ownerAgentIds = ids(input.ownerAgentIds ?? [], "ownerAgentIds", 12);
  const executableAgentIds = ids(input.executableAgentIds ?? [], "executableAgentIds", 12);
  const permissionKeys = ids(input.permissionKeys, "permissionKeys", 12);
  if (permissionKeys.length === 0) throw new Error("permissionKeys must contain at least one runtime permission.");
  if (executableAgentIds.some((agentId) => !ownerAgentIds.includes(agentId))) {
    throw new Error("executableAgentIds must be a subset of ownerAgentIds.");
  }
  if (executableAgentIds.length > 0 && input.executable !== true) {
    throw new Error("A contract with executable owners must set executable to true.");
  }
  if (ownerAgentIds.length === 0 && input.executable === true) {
    throw new Error("A tool without an owner cannot be executable.");
  }

  const registrationStatus = requiredText(input.registrationStatus, "registrationStatus", 40);
  if (!REGISTRATION_STATUSES.has(registrationStatus)) {
    throw new Error("registrationStatus is not a supported runtime availability state.");
  }
  if (typeof input.executable !== "boolean") throw new Error("executable must be a boolean.");
  if (input.executable && !["enabled", "session-only"].includes(registrationStatus)) {
    throw new Error("Only an enabled or session-only tool contract can be executable.");
  }
  if (input.executable !== (executableAgentIds.length > 0)) {
    throw new Error("executable must match whether any owner is currently executable.");
  }

  const approvalGate = requiredText(input.approvalGate, "approvalGate", 60);
  if (!APPROVAL_GATES.has(approvalGate)) throw new Error("approvalGate is not supported.");
  const result = {
    schemaVersion: SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION,
    contractId,
    runtime,
    toolId,
    version,
    name: requiredText(input.name, "name", 160),
    description: requiredText(input.description, "description", 1000),
    ownerAgentIds: Object.freeze(ownerAgentIds),
    executableAgentIds: Object.freeze(executableAgentIds),
    permissionKeys: Object.freeze(permissionKeys),
    inputContractId: requiredText(input.inputContractId, "inputContractId", 180),
    outputContractId: requiredText(input.outputContractId, "outputContractId", 180),
    executorId: requiredText(input.executorId, "executorId", 180),
    executionMode: requiredText(input.executionMode, "executionMode", 80),
    dataBoundary: requiredText(input.dataBoundary, "dataBoundary", 180),
    approvalGate,
    evidencePolicy: requiredText(input.evidencePolicy, "evidencePolicy", 100),
    registrationStatus,
    executable: input.executable,
  };
  if (input.availabilityReason !== undefined && input.availabilityReason !== null && input.availabilityReason !== "") {
    result.availabilityReason = requiredText(input.availabilityReason, "availabilityReason", 240);
  }
  return Object.freeze(result);
}

/**
 * Normalize and freeze a list of runtime-owned tool envelopes.
 * Repeated tool IDs across different runtimes are intentionally distinct.
 */
export function createSharedAgentToolContractRegistry(contracts) {
  if (!Array.isArray(contracts) || contracts.length > 1000) {
    throw new Error("Shared agent tool contracts must be an array of at most 1000 entries.");
  }
  const normalized = contracts.map(normalizeContract);
  const contractIds = new Set();
  for (const contract of normalized) {
    if (contractIds.has(contract.contractId)) {
      throw new Error("Duplicate shared tool contract ID: " + contract.contractId + ".");
    }
    contractIds.add(contract.contractId);
  }
  return Object.freeze(normalized);
}

export function validateSharedAgentToolContractRegistry(contracts) {
  createSharedAgentToolContractRegistry(contracts);
  return true;
}

export function validateSharedAgentToolContract(contract) {
  normalizeContract(contract);
  return true;
}
