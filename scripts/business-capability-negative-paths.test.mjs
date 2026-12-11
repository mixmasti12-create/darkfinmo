import test from "node:test";
import assert from "node:assert/strict";
import {
  BUSINESS_CAPABILITY_DEFINITIONS,
  listBusinessCapabilityAssignments,
  resolveBusinessCapabilityTaskAssignment,
  validateBusinessCapabilityAssignment,
  validateBusinessCapabilityCatalogue,
} from "../shared/business-capability-contract.mjs";

const RUNTIMES = ["node-agent-os", "browser-agent-os", "entity-core"];
const AGENTS = [
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
];

const ASSIGNMENTS = listBusinessCapabilityAssignments();
const tupleKey = ({ runtime, workUnitType }) => runtime + "\\u0000" + workUnitType;

test("every published runtime/work-unit tuple resolves to exactly one accountable BCL owner", () => {
  const seen = new Set();
  for (const row of ASSIGNMENTS) {
    const key = tupleKey(row);
    assert.equal(seen.has(key), false, "duplicate accountable tuple: " + row.runtime + " / " + row.workUnitType);
    seen.add(key);

    const resolved = resolveBusinessCapabilityTaskAssignment({
      runtime: row.runtime,
      workUnitType: row.workUnitType,
      agentId: row.agentId,
    });
    assert.equal(resolved.allowed, true, key);
    assert.equal(resolved.capabilityId, row.capabilityId, key);
    assert.equal(resolved.executionMode, row.executionMode, key);
    assert.equal(resolved.approvalGate, row.approvalGate, key);
    assert.equal(resolved.externalWriteAllowed, false, key);
  }
  assert.ok(seen.size > 0);
  assert.equal(validateBusinessCapabilityCatalogue().valid, true);
});

test("every wrong canonical role is rejected for every declared work unit", () => {
  for (const row of ASSIGNMENTS) {
    for (const agentId of AGENTS.filter((candidate) => candidate !== row.agentId)) {
      const request = { capabilityId: row.capabilityId, runtime: row.runtime, workUnitType: row.workUnitType, agentId };
      const checked = validateBusinessCapabilityAssignment(request);
      assert.equal(checked.allowed, false, JSON.stringify(request));
      assert.equal(checked.reasonCode, "agent_not_accountable_for_work_unit", JSON.stringify(request));

      const resolved = resolveBusinessCapabilityTaskAssignment({
        runtime: row.runtime, workUnitType: row.workUnitType, agentId,
      });
      assert.equal(resolved.allowed, false, JSON.stringify(request));
      assert.equal(resolved.reasonCode, "agent_not_accountable_for_work_unit", JSON.stringify(request));
    }
  }
});

test("work-unit assignments never fall through to another runtime", () => {
  for (const row of ASSIGNMENTS) {
    for (const runtime of RUNTIMES.filter((candidate) => candidate !== row.runtime)) {
      const targetRuntimeRows = listBusinessCapabilityAssignments({ runtime })
        .filter((candidate) => candidate.workUnitType === row.workUnitType);
      const resolved = resolveBusinessCapabilityTaskAssignment({
        runtime, workUnitType: row.workUnitType, agentId: row.agentId,
      });
      if (targetRuntimeRows.length === 0) {
        assert.equal(resolved.allowed, false,
          row.runtime + " assignment leaked into " + runtime + " for " + row.workUnitType);
        assert.equal(resolved.reasonCode, "work_unit_not_supported");
      } else if (targetRuntimeRows.some((candidate) => candidate.agentId === row.agentId)) {
        assert.equal(resolved.allowed, true,
          "a work unit may be supported in two runtimes only when that runtime declares the same accountable role");
        assert.ok(targetRuntimeRows.some((candidate) => candidate.capabilityId === resolved.capabilityId));
      } else {
        assert.equal(resolved.allowed, false,
          "a work unit assigned to a different role in " + runtime + " must not inherit " + row.agentId);
        assert.equal(resolved.reasonCode, "agent_not_accountable_for_work_unit");
      }
    }
  }
});

test("unsupported, generic and ambiguous-looking work units fail closed", () => {
  for (const runtime of RUNTIMES) {
    const unresolved = resolveBusinessCapabilityTaskAssignment({
      runtime,
      workUnitType: "generic_analysis",
      agentId: "commander",
    });
    assert.equal(unresolved.allowed, false);
    assert.equal(unresolved.reasonCode, "work_unit_not_supported");
  }

  assert.throws(() => resolveBusinessCapabilityTaskAssignment({
    runtime: "unregistered-runtime",
    workUnitType: "finance_research",
    agentId: "data-scout",
  }), /registered DarkFinMo runtime/i);
  assert.throws(() => resolveBusinessCapabilityTaskAssignment({
    runtime: "browser-agent-os",
    workUnitType: "finance_research",
    agentId: "unregistered-agent",
  }), /six canonical workforce roles/i);
  assert.throws(() => resolveBusinessCapabilityTaskAssignment({
    runtime: "browser-agent-os",
    workUnitType: "finance_research",
    agentId: "data-scout",
    permission: "admin",
  }), /unsupported runtime business capability assignment field/i);
});

test("advisory Evolution assignments describe ownership but never become execution grants", () => {
  const evolutionRows = ASSIGNMENTS.filter((row) => row.agentId === "evolution-agent");
  assert.equal(evolutionRows.length, 3);
  for (const row of evolutionRows) {
    const result = resolveBusinessCapabilityTaskAssignment({
      runtime: row.runtime,
      workUnitType: row.workUnitType,
      agentId: row.agentId,
    });
    assert.equal(result.allowed, true, "the advisory responsibility remains catalogued");
    assert.equal(result.executionMode, "advisory");
    assert.equal(result.approvalGate, "commander-human-review");
    assert.equal(result.externalWriteAllowed, false);
    assert.equal(Object.hasOwn(result, "permissions"), false);
    assert.equal(Object.hasOwn(result, "toolGrant"), false);
  }
});

test("disabled external actions remain absent from every executable assignment list", () => {
  const disabled = BUSINESS_CAPABILITY_DEFINITIONS["organization.external-actions"];
  assert.equal(disabled.executionMode, "disabled");
  assert.equal(disabled.approvalGate, "disabled");
  assert.deepEqual(disabled.assignments, {});
  for (const runtime of RUNTIMES) {
    assert.equal(listBusinessCapabilityAssignments({ runtime, capabilityId: disabled.capabilityId }).length, 0);
  }
  assert.equal(validateBusinessCapabilityAssignment({
    capabilityId: "organization.external-actions",
    runtime: "entity-core",
    workUnitType: "external_write",
    agentId: "commander",
  }).reasonCode, "capability_disabled");
});

test("BCL reads remain detached and cannot be used to mutate the source of authority", () => {
  const copy = listBusinessCapabilityAssignments({ runtime: "entity-core" });
  const originalCount = listBusinessCapabilityAssignments({ runtime: "entity-core" }).length;
  copy[0].agentId = "evolution-agent";
  copy.push({ runtime: "entity-core", workUnitType: "owner_override", agentId: "commander" });
  assert.equal(listBusinessCapabilityAssignments({ runtime: "entity-core" }).length, originalCount);
  assert.equal(validateBusinessCapabilityCatalogue().valid, true);
});
