import test from "node:test";
import assert from "node:assert/strict";
import {
  BUSINESS_CAPABILITY_DEFINITIONS,
  getBusinessCapabilityDefinition,
  listBusinessCapabilityDefinitions,
  listBusinessCapabilityAssignments,
  validateBusinessCapabilityAssignment,
  resolveBusinessCapabilityTaskAssignment,
  validateBusinessCapabilityCatalogue
} from "../shared/business-capability-contract.mjs";

test("Business Capability Layer has a valid versioned catalogue", () => {
  assert.deepEqual(validateBusinessCapabilityCatalogue(), { valid: true, capabilityCount: 13, errors: [] });
  assert.equal(Object.keys(BUSINESS_CAPABILITY_DEFINITIONS).length, 13);
});

test("capabilities describe business outcomes separately from the six employee identities", () => {
  const research = getBusinessCapabilityDefinition("finance.research-intelligence");
  assert.equal(research.name, "Finance research and intelligence");
  assert.equal(research.assignments["node-agent-os"].finance_research[0], "data-scout");
  assert.deepEqual(research.assignments["node-agent-os"].news_research, ["ux-intelligence"]);
  assert.equal(research.assignments["browser-agent-os"].news_research[0], "ux-intelligence");
  assert.ok(research.expectedDeliverables.includes("missing-data-report"));
  assert.ok(research.requiredEvidence.includes("risk-review-receipt"));
  assert.equal(research.executionMode, "read-only");
  assert.equal(research.authorityBoundary.some((item) => /trading action/i.test(item)), true);
});

test("runtime mappings are explicit and do not imply cross-runtime parity", () => {
  const repository = getBusinessCapabilityDefinition("technology.repository-inspection");
  assert.deepEqual(Object.keys(repository.assignments), ["entity-core"]);
  assert.equal(validateBusinessCapabilityAssignment({
    capabilityId: "technology.repository-inspection",
    runtime: "node-agent-os", workUnitType: "general.github-readonly", agentId: "data-scout"
  }).reasonCode, "runtime_not_supported");
  const browserUX = validateBusinessCapabilityAssignment({
    capabilityId: "product.experience-review",
    runtime: "browser-agent-os", workUnitType: "ux_audit", agentId: "ux-intelligence"
  });
  assert.equal(browserUX.allowed, true);
});

test("assignment validation enforces the exact accountable role", () => {
  const valid = validateBusinessCapabilityAssignment({
    capabilityId: "finance.deterministic-analysis",
    runtime: "node-agent-os", workUnitType: "scenario_analysis", agentId: "quant-strategist"
  });
  assert.equal(valid.allowed, true);
  assert.equal(valid.reasonCode, "catalogue_assignment_valid");
  assert.equal(valid.reviewerAgentId, "risk-auditor");
  assert.equal(valid.externalWriteAllowed, false);
  const wrongRole = validateBusinessCapabilityAssignment({
    capabilityId: "finance.deterministic-analysis",
    runtime: "node-agent-os", workUnitType: "scenario_analysis", agentId: "data-scout"
  });
  assert.equal(wrongRole.reasonCode, "agent_not_accountable_for_work_unit");
});

test("unknown capabilities, work units and roles fail closed", () => {
  assert.equal(validateBusinessCapabilityAssignment({
    capabilityId: "finance.unknown", runtime: "node-agent-os",
    workUnitType: "finance_research", agentId: "data-scout"
  }).reasonCode, "unknown_capability");
  assert.equal(validateBusinessCapabilityAssignment({
    capabilityId: "finance.research-intelligence", runtime: "browser-agent-os",
    workUnitType: "shell_execute", agentId: "data-scout"
  }).reasonCode, "work_unit_not_supported");
  assert.throws(() => validateBusinessCapabilityAssignment({
    capabilityId: "finance.research-intelligence", runtime: "browser-agent-os",
    workUnitType: "finance_research", agentId: "unregistered-agent"
  }), /six canonical workforce roles/i);
});

test("external actions and recurring automation remain disabled", () => {
  const external = getBusinessCapabilityDefinition("organization.external-actions");
  assert.equal(external.executionMode, "disabled");
  assert.deepEqual(external.assignments, {});
  assert.equal(validateBusinessCapabilityAssignment({
    capabilityId: "organization.external-actions", runtime: "entity-core",
    workUnitType: "external_write", agentId: "commander"
  }).reasonCode, "capability_disabled");
});

test("catalogue filters hide disabled capabilities by default", () => {
  assert.deepEqual(
    listBusinessCapabilityDefinitions({ domain: "financial-analysis" }).map((item) => item.capabilityId),
    ["finance.deterministic-analysis"]
  );
  const core = listBusinessCapabilityDefinitions({ runtime: "entity-core" });
  assert.ok(core.some((item) => item.capabilityId === "technology.repository-inspection"));
  assert.ok(!core.some((item) => item.capabilityId === "organization.external-actions"));
  assert.equal(listBusinessCapabilityDefinitions({ includeDisabled: true }).length, 13);
});

test("all executable Entity Core assistance and local-history work units have explicit BCL ownership", () => {
  const ownerHelp = getBusinessCapabilityDefinition("organization.owner-assistance");
  assert.deepEqual(ownerHelp.assignments["entity-core"]["entity-core-general-assistance"], ["commander"]);
  assert.equal(ownerHelp.executionMode, "advisory");
  assert.equal(ownerHelp.approvalGate, "owner-action");

  const code = getBusinessCapabilityDefinition("technology.code-assistance");
  assert.deepEqual(code.assignments["entity-core"]["entity-core-coding-assistance"], ["commander"]);
  assert.ok(code.authorityBoundary.some((item) => /no shell or arbitrary code execution/i.test(item)));
  assert.ok(code.expectedDeliverables.includes("unrun-validation-list"));

  const history = getBusinessCapabilityDefinition("data.local-evidence-memory");
  assert.deepEqual(history.assignments["entity-core"]["entity-core-task-history"], ["commander"]);
  assert.equal(history.executionMode, "read-only");
  assert.ok(history.authorityBoundary.some((item) => /no automatic cross-device sync/i.test(item)));
});

test("catalogue reads are detached copies and reject unsupported fields", () => {
  const value = getBusinessCapabilityDefinition("finance.research-intelligence");
  value.expectedDeliverables.push("mutated");
  assert.ok(!getBusinessCapabilityDefinition("finance.research-intelligence").expectedDeliverables.includes("mutated"));
  assert.throws(() => validateBusinessCapabilityAssignment({
    capabilityId: "finance.research-intelligence", runtime: "node-agent-os",
    workUnitType: "finance_research", agentId: "data-scout", permission: "admin"
  }), /unsupported business capability assignment field/i);
});

test("Node and Browser mappings use each runtime's supported task and learning operations", () => {
  const node = listBusinessCapabilityAssignments({ runtime: "node-agent-os" });
  const browser = listBusinessCapabilityAssignments({ runtime: "browser-agent-os" });
  assert.ok(node.some((item) => item.workUnitType === "scenario_analysis" && item.agentId === "quant-strategist"));
  assert.ok(!node.some((item) => item.workUnitType === "scenario_sensitivity"));
  assert.ok(browser.some((item) => item.workUnitType === "finance_calculation" && item.agentId === "quant-strategist"));
  assert.ok(!browser.some((item) => item.workUnitType === "scenario_sensitivity"));
  assert.ok(node.some((item) => item.workUnitType === "learning-review" && item.agentId === "evolution-agent"));
  assert.ok(browser.some((item) => item.workUnitType === "learning-review" && item.agentId === "evolution-agent"));
  const entityCore = listBusinessCapabilityAssignments({ runtime: "entity-core" });
  const evolution = entityCore.find((item) => item.workUnitType === "entity-core-evolution-review");
  assert.ok(evolution, "Entity Core must expose the owner-initiated Evolution review work unit.");
  assert.equal(evolution.capabilityId, "organization.performance-improvement");
  assert.equal(evolution.agentId, "evolution-agent");
  assert.equal(evolution.executionMode, "advisory");
  assert.equal(evolution.approvalGate, "commander-human-review");
  const validated = validateBusinessCapabilityAssignment({
    capabilityId: "organization.performance-improvement",
    runtime: "entity-core",
    workUnitType: "entity-core-evolution-review",
    agentId: "evolution-agent",
  });
  assert.equal(validated.allowed, true);
  assert.equal(validated.executionMode, "advisory");
  assert.equal(validated.externalWriteAllowed, false);
  assert.ok(validated.authorityBoundary.some((item) => /no follow-up task creation/i.test(item)));
});

test("Entity Core quality review uses capability-specific registered verifier executors", () => {
  const quality = listBusinessCapabilityAssignments({
    runtime: "entity-core", capabilityId: "quality.independent-verification"
  });
  assert.equal(quality.length, 9);
  assert.ok(quality.every((item) => item.workUnitType.startsWith("entity-core-") && item.agentId === "risk-auditor"));
  assert.ok(quality.some((item) => item.workUnitType === "entity-core-finance-news-ux-risk-audit"));
  assert.ok(!quality.some((item) => item.workUnitType === "risk_review"));
});

test("runtime work units resolve to one accountable capability without granting execution authority", () => {
  const cases = [
    ["node-agent-os", "finance_research", "data-scout", "finance.research-intelligence"],
    ["node-agent-os", "quantitative_review", "quant-strategist", "finance.deterministic-analysis"],
    ["node-agent-os", "first_party_experience_review", "ux-intelligence", "product.experience-review"],
    ["node-agent-os", "mission_planning", "commander", "organization.mission-coordination"],
    ["node-agent-os", "mission_closeout_review", "commander", "organization.mission-coordination"],
    ["browser-agent-os", "finance_calculation", "quant-strategist", "finance.deterministic-analysis"],
    ["browser-agent-os", "mission-planning", "commander", "organization.mission-coordination"],
    ["node-agent-os", "learning-review", "evolution-agent", "organization.performance-improvement"],
    ["browser-agent-os", "learning-review", "evolution-agent", "organization.performance-improvement"],
    ["entity-core", "entity-core-evolution-review", "evolution-agent", "organization.performance-improvement"],
    ["entity-core", "entity-core-general-assistance", "commander", "organization.owner-assistance"],
    ["entity-core", "entity-core-coding-assistance", "commander", "technology.code-assistance"],
    ["entity-core", "entity-core-task-history", "commander", "data.local-evidence-memory"],
  ];
  for (const [runtime, workUnitType, agentId, capabilityId] of cases) {
    const result = resolveBusinessCapabilityTaskAssignment({ runtime, workUnitType, agentId });
    assert.equal(result.allowed, true, runtime + " / " + workUnitType + " / " + agentId);
    assert.equal(result.capabilityId, capabilityId);
    assert.equal(result.externalWriteAllowed, false);
  }
  assert.equal(resolveBusinessCapabilityTaskAssignment({
    runtime: "node-agent-os", workUnitType: "finance_research", agentId: "commander",
  }).reasonCode, "agent_not_accountable_for_work_unit");
  assert.equal(resolveBusinessCapabilityTaskAssignment({
    runtime: "browser-agent-os", workUnitType: "shell_execute", agentId: "data-scout",
  }).reasonCode, "work_unit_not_supported");
  assert.throws(() => resolveBusinessCapabilityTaskAssignment({
    runtime: "browser-agent-os", workUnitType: "finance_research", agentId: "unregistered-agent",
  }), /six canonical workforce roles/i);
  assert.throws(() => resolveBusinessCapabilityTaskAssignment({
    runtime: "browser-agent-os", workUnitType: "finance_research", agentId: "data-scout", permission: "admin",
  }), /unsupported runtime business capability assignment field/i);
});

test("mission coordination is internal-only and does not confer specialist or external-action authority", () => {
  const capability = getBusinessCapabilityDefinition("organization.mission-coordination");
  assert.equal(capability.executionMode, "coordination");
  assert.equal(capability.approvalGate, "approved-task");
  assert.deepEqual(capability.assignments["node-agent-os"].mission_planning, ["commander"]);
  assert.deepEqual(capability.assignments["browser-agent-os"]["mission-planning"], ["commander"]);
  assert.ok(capability.authorityBoundary.some((item) => /does not execute the specialist task/i.test(item)));
  assert.deepEqual(getBusinessCapabilityDefinition("organization.external-actions").assignments, {});
});
