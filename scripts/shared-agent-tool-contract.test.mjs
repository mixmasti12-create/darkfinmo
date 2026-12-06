import test from "node:test";
import assert from "node:assert/strict";
import {
  SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION,
  createSharedAgentToolContractRegistry,
  validateSharedAgentToolContract,
  validateSharedAgentToolContractRegistry,
} from "../shared/agent-tool-contract.mjs";

function contract(overrides = {}) {
  return {
    runtime: "node-agent-os",
    toolId: "finance.public_search",
    version: "1.2.0",
    name: "Public finance search",
    description: "Search permitted public finance sources and return source leads.",
    ownerAgentIds: ["data-scout"],
    executableAgentIds: ["data-scout"],
    permissionKeys: ["finance.research"],
    inputContractId: "node-agent-os.finance.public_search.input.v1.2.0",
    outputContractId: "node-agent-os.finance.public_search.output.v1",
    executorId: "finance.public_search",
    executionMode: "read-only",
    dataBoundary: "finance-only",
    approvalGate: "approved-task",
    evidencePolicy: "source-linked",
    registrationStatus: "enabled",
    executable: true,
    ...overrides,
  };
}

test("shared tool contracts normalize into immutable versioned envelopes", () => {
  const registry = createSharedAgentToolContractRegistry([contract()]);
  assert.equal(SHARED_AGENT_TOOL_CONTRACT_SCHEMA_VERSION, 1);
  assert.equal(validateSharedAgentToolContractRegistry(registry), true);
  assert.equal(validateSharedAgentToolContract(registry[0]), true);
  assert.equal(registry[0].schemaVersion, 1);
  assert.equal(registry[0].contractId, "node-agent-os:finance.public_search");
  assert.ok(Object.isFrozen(registry));
  assert.ok(Object.isFrozen(registry[0]));
  assert.ok(Object.isFrozen(registry[0].ownerAgentIds));
  assert.ok(Object.isFrozen(registry[0].executableAgentIds));
});

test("the same tool ID may exist in separate runtimes but not twice within one runtime", () => {
  const registry = createSharedAgentToolContractRegistry([
    contract(),
    contract({
      runtime: "browser-agent-os",
      toolId: "finance.public_search",
      version: "1.0.0",
      executorId: "browser-agent-execution-runtime",
      inputContractId: "browser.finance.public-search.input.v1",
      outputContractId: "browser.finance.public-search.output.v1",
      registrationStatus: "enabled",
    }),
  ]);
  assert.deepEqual(registry.map((item) => item.contractId), [
    "node-agent-os:finance.public_search",
    "browser-agent-os:finance.public_search",
  ]);
  assert.throws(
    () => createSharedAgentToolContractRegistry([contract(), contract()]),
    /Duplicate shared tool contract ID/,
  );
});

test("registered-but-not-executable tools retain ownership and explicit availability", () => {
  const item = createSharedAgentToolContractRegistry([
    contract({
      executableAgentIds: [],
      registrationStatus: "unavailable",
      executable: false,
      availabilityReason: "No trusted local executor is registered.",
    }),
  ])[0];
  assert.deepEqual(item.ownerAgentIds, ["data-scout"]);
  assert.deepEqual(item.executableAgentIds, []);
  assert.equal(item.registrationStatus, "unavailable");
  assert.equal(item.executable, false);
  assert.match(item.availabilityReason, /trusted local executor/);

  const unbound = createSharedAgentToolContractRegistry([
    contract({
      ownerAgentIds: [],
      executableAgentIds: [],
      registrationStatus: "registered",
      executable: false,
    }),
  ])[0];
  assert.deepEqual(unbound.ownerAgentIds, []);
  assert.equal(unbound.executable, false);

  const sessionOnly = createSharedAgentToolContractRegistry([
    contract({
      registrationStatus: "session-only",
      availabilityReason: "Available for this browser session only.",
    }),
  ])[0];
  assert.equal(sessionOnly.executable, true);
  assert.deepEqual(sessionOnly.executableAgentIds, ["data-scout"]);
});

test("shared tool contracts fail closed on malformed runtime, version, owner or availability", () => {
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ runtime: "unknown-runtime" })]), /registered DarkFinMo runtime/);
  assert.throws(() => validateSharedAgentToolContract({ ...contract(), schemaVersion: 2 }), /schemaVersion is not supported/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ version: "v1" })]), /semantic major.minor.patch/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ ownerAgentIds: ["data-scout", "data-scout"] })]), /duplicate IDs/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ executableAgentIds: ["quant-strategist"] })]), /subset of ownerAgentIds/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ registrationStatus: "registered" })]), /Only an enabled or session-only tool contract/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ executable: false })]), /A contract with executable owners must set executable to true/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ unexpectedRuntimeFlag: true })]), /unsupported field/);
  assert.throws(() => createSharedAgentToolContractRegistry([contract({ approvalGate: "model-does-whatever" })]), /approvalGate is not supported/);
});
