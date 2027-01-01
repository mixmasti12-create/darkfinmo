import test from "node:test";
import assert from "node:assert/strict";
import { getEntityCoreCapabilities } from "../src/entity-core-capabilities.ts";
import { ENTITY_CORE_APPLICATION_EXECUTOR_IDS } from "../src/entity-core-skills.ts";
import { validateSharedAgentToolContractRegistry } from "../shared/agent-tool-contract.mjs";
import { listBusinessCapabilityAssignments } from "../shared/business-capability-contract.mjs";
import {
  createEntityCoreCapabilityDispatchPlan,
  createEntityCoreFinanceNewsChildDispatchPlans,
  createEntityCoreCapabilityExecutor,
  createEntityCoreCapabilityExecutors,
  getEntityCoreCapabilityExecutorId,
  getEntityCoreToolContracts,
  isEntityCoreInstrumentResearchRequest,
} from "../src/entity-core-capability-dispatch.mjs";

const routes = [
  ["general.conversation-assistance", "conversation-assistance", "entity-core-general-assistance", "commander"],
  ["general.coding-assistance", "coding-assistance", "entity-core-coding-assistance", "commander"],
  ["general.public-web-research", "public-web-research", "entity-core-public-research", "data-scout"],
  ["general.local-document-analysis", "local-document-analysis", "entity-core-local-documents", "data-scout"],
  ["general.local-document-analysis", "source-code-review", "entity-core-local-documents", "data-scout"],
  ["general.first-party-experience-review", "first-party-experience-review", "entity-core-ux-review", "ux-intelligence"],
  ["general.local-evidence-memory", "local-task-history", "entity-core-task-history", "commander"],
  ["general.github-readonly", "github-readonly", "entity-core-github-readonly", "data-scout"],
  ["general.render-readonly", "render-readonly", "entity-core-render-readonly", "data-scout"],
  ["general.connected-app-review", "connected-app-readonly", "entity-core-connected-app-review", "data-scout"],
  ["finance-news.direct-research", "finance-news-direct-research", "entity-core-finance-news", "data-scout"],
];

function invocation(capabilityId, executorId) {
  return {
    task: { capabilityId },
    step: { executorId },
    context: { userInitiated: true },
    priorOutputs: [],
  };
}

test("Entity Core exposes shared contracts only for the actual registered capability handlers", () => {
  const capabilities = getEntityCoreCapabilities({
    indexedDbSupported: true,
    localModelLoaded: false,
    browserWorkerSupported: true,
    fileApiSupported: true,
    githubReadOnlyAvailable: true,
    renderReadOnlyAvailable: true,
  });
  const contracts = getEntityCoreToolContracts(capabilities, ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  assert.equal(validateSharedAgentToolContractRegistry(contracts), true);
  const byExecutor = new Map(contracts.map((contract) => [contract.executorId, contract]));
  const businessAssignments = listBusinessCapabilityAssignments({ runtime: "entity-core" });
  for (const assignment of businessAssignments) {
    const contract = byExecutor.get(assignment.workUnitType);
    assert.ok(contract, "BCL assignment must point to a registered Entity Core executor: " + assignment.workUnitType);
    assert.deepEqual(contract.ownerAgentIds, [assignment.agentId], "BCL accountable role must match actual executor owner: " + assignment.workUnitType);
  }

  const dataScout = byExecutor.get("entity-core-finance-news");
  assert.equal(dataScout.contractId, "entity-core:entity-core-finance-news");
  assert.deepEqual(dataScout.ownerAgentIds, ["data-scout"]);
  assert.deepEqual(dataScout.executableAgentIds, ["data-scout"]);
  assert.deepEqual(dataScout.permissionKeys, ["entity.research.read", "entity.document.read", "entity.evidence.record", "entity.workspace.read", "entity.workspace.write"]);
  assert.equal(dataScout.registrationStatus, "enabled");
  assert.equal(dataScout.executable, true);
  assert.equal(dataScout.approvalGate, "user-action");

  const quant = byExecutor.get("entity-core-finance-news-quant");
  assert.deepEqual(quant.ownerAgentIds, ["quant-strategist"]);
  assert.deepEqual(quant.permissionKeys, ["entity.analysis.calculate", "entity.scenario.model", "entity.workspace.read", "entity.workspace.write"]);
  const risk = byExecutor.get("entity-core-finance-news-risk-audit");
  assert.deepEqual(risk.ownerAgentIds, ["risk-auditor"]);
  assert.deepEqual(risk.permissionKeys, ["entity.evidence.review", "entity.risk.veto", "entity.workspace.read", "entity.workspace.write"]);
  const commanderReportRisk = byExecutor.get("entity-core-finance-news-commander-risk-audit");
  assert.deepEqual(commanderReportRisk.ownerAgentIds, ["risk-auditor"]);
  assert.deepEqual(commanderReportRisk.permissionKeys, ["entity.evidence.review", "entity.risk.veto", "entity.workspace.read", "entity.workspace.write"]);
  const financePublish = byExecutor.get("entity-core-finance-news-publish");
  assert.deepEqual(financePublish.ownerAgentIds, ["commander"]);
  assert.deepEqual(financePublish.permissionKeys, ["entity.task.coordinate", "entity.task.synthesize", "entity.workspace.read", "entity.workspace.write"]);
  const uxRisk = byExecutor.get("entity-core-ux-review-risk-audit");
  assert.deepEqual(uxRisk.ownerAgentIds, ["risk-auditor"]);
  assert.deepEqual(uxRisk.permissionKeys, ["entity.evidence.review", "entity.risk.veto", "entity.workspace.read", "entity.workspace.write"]);
  const commander = byExecutor.get("entity-core-finance-news-synthesis");
  assert.deepEqual(commander.ownerAgentIds, ["commander"]);
  const financeUx = byExecutor.get("entity-core-finance-news-ux-review");
  assert.ok(financeUx, "Finance & News must register a distinct UX Intelligence executor.");
  assert.deepEqual(financeUx.ownerAgentIds, ["ux-intelligence"]);
  assert.deepEqual(commander.permissionKeys, ["entity.task.coordinate", "entity.task.synthesize", "entity.workspace.read", "entity.workspace.write"]);

  const evolution = byExecutor.get("entity-core-evolution-review");
  assert.ok(evolution, "The owner-initiated Evolution work unit must be registered.");
  assert.deepEqual(evolution.ownerAgentIds, ["evolution-agent"]);
  assert.deepEqual(evolution.executableAgentIds, [],
    "Evolution review cannot be invoked autonomously as a Model Centre tool.");
  assert.deepEqual(evolution.permissionKeys, [
    "entity.improvement.propose", "entity.agent.evaluate", "entity.workspace.read", "entity.workspace.write",
  ]);
  assert.equal(evolution.registrationStatus, "user-opt-in");
  assert.equal(evolution.executable, false);
  assert.equal(evolution.executionMode, "advisory");
  assert.equal(evolution.approvalGate, "commander-human-review",
    "The shared tool contract must retain the stricter BCL owner-approval gate.");

  const assistant = byExecutor.get("entity-core-general-assistance");
  assert.equal(assistant.registrationStatus, "user-opt-in");
  assert.equal(assistant.executable, false);
  assert.deepEqual(assistant.ownerAgentIds, ["commander"]);
  assert.deepEqual(assistant.executableAgentIds, []);
  assert.equal(assistant.approvalGate, "model-opt-in");

  assert.equal(byExecutor.has("entity-core-connected-app-review"), false,
    "an executor absent from the live handler registry must not receive a contract");
  const actualSubset = getEntityCoreToolContracts(capabilities, ["entity-core-finance-news"]);
  assert.deepEqual(actualSubset.map((contract) => contract.executorId), ["entity-core-finance-news"]);
  const sessionOnlyCapabilities = getEntityCoreCapabilities({
    indexedDbSupported: false,
    localModelLoaded: false,
    browserWorkerSupported: true,
    fileApiSupported: true,
  });
  const sessionOnlyHistory = getEntityCoreToolContracts(sessionOnlyCapabilities, ["entity-core-task-history"])[0];
  assert.equal(sessionOnlyHistory.registrationStatus, "session-only");
  assert.equal(sessionOnlyHistory.executable, true);
  assert.deepEqual(sessionOnlyHistory.executableAgentIds, ["commander"],
    "session-only history remains usable in its owner session without implying cross-session persistence");
  assert.throws(
    () => getEntityCoreToolContracts(capabilities, ["entity-core-unknown"]),
    /unregistered executors/i,
  );
  assert.throws(
    () => getEntityCoreToolContracts(capabilities, ["entity-core-finance-news", "entity-core-finance-news"]),
    /cannot contain duplicates/i,
  );
});

test("every executable Entity Core handler has one exact BCL accountable owner", () => {
  const capabilities = getEntityCoreCapabilities({
    indexedDbSupported: true,
    localModelLoaded: true,
    browserWorkerSupported: true,
    fileApiSupported: true,
    githubReadOnlyAvailable: true,
    renderReadOnlyAvailable: true,
  });
  const contracts = getEntityCoreToolContracts(capabilities, ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  const assignments = listBusinessCapabilityAssignments({ runtime: "entity-core" });
  const byWorkUnit = new Map(assignments.map((item) => [item.workUnitType, item]));
  const evolution = contracts.find((item) => item.executorId === "entity-core-evolution-review");
  assert.ok(evolution);
  assert.equal(evolution.registrationStatus, "user-opt-in");
  assert.equal(evolution.executable, false,
    "Loading the local model must not turn the owner-only review action into an autonomous tool.");
  assert.deepEqual(evolution.executableAgentIds, []);

  for (const contract of contracts.filter((item) => item.executable)) {
    const assignment = byWorkUnit.get(contract.executorId);
    assert.ok(assignment, "Executable Entity Core handler requires BCL ownership: " + contract.executorId);
    assert.deepEqual(contract.ownerAgentIds, [assignment.agentId], contract.executorId);
  }

  for (const executorId of [
    "entity-core-general-assistance",
    "entity-core-coding-assistance",
    "entity-core-task-history",
  ]) {
    const contract = contracts.find((item) => item.executorId === executorId);
    assert.ok(contract?.executable, executorId + " is expected to be executable in this fully enabled test profile");
    assert.equal(byWorkUnit.has(executorId), true);
  }
});

test("an executable future Entity Core handler is blocked until BCL ownership is registered", () => {
  const capabilities = getEntityCoreCapabilities({
    indexedDbSupported: true,
    localModelLoaded: true,
    browserWorkerSupported: true,
    fileApiSupported: true,
    githubReadOnlyAvailable: true,
    renderReadOnlyAvailable: true,
  });
  assert.throws(
    () => getEntityCoreToolContracts(capabilities, ["entity-core-connected-app-review"]),
    /has no accountable assignment for executable handler/i,
  );
});

test("every supported chat capability resolves to its own executor and lead specialist", () => {
  for (const [capabilityId, route, executorId, agentId] of routes) {
    assert.equal(getEntityCoreCapabilityExecutorId(capabilityId, route), executorId);
    const plan = createEntityCoreCapabilityDispatchPlan({
      route,
      capabilityId,
      selectedAgentIds: ["risk-auditor", "commander"],
    }, new Date("2026-12-05T12:00:00.000Z"));
    assert.equal(plan.version, 1);
    assert.equal(plan.approvalGate, "user-action");
    if (capabilityId === "general.public-web-research") {
      assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
        ["collect-public-evidence", "data-scout", "entity-core-public-research", []],
        ["audit-public-evidence", "risk-auditor", "entity-core-public-research-risk-audit", ["collect-public-evidence"]],
        ["synthesize-public-evidence", "commander", "entity-core-public-research-synthesis", ["audit-public-evidence"]],
        ["audit-public-research-report", "risk-auditor", "entity-core-public-research-commander-risk-audit", ["synthesize-public-evidence"]],
        ["publish-public-research-report", "commander", "entity-core-public-research-publish", ["audit-public-research-report"]],
      ]);
      assert.ok(plan.selectedAgentIds.includes("risk-auditor"));
    } else if (capabilityId === "general.local-document-analysis") {
      assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
        ["collect-local-document-context", "data-scout", "entity-core-local-documents", []],
        ["synthesize-local-document-analysis", "commander", "entity-core-local-documents-synthesis", ["collect-local-document-context"]],
        ["audit-local-document-analysis", "risk-auditor", "entity-core-local-documents-commander-risk-audit", ["synthesize-local-document-analysis"]],
        ["publish-local-document-analysis", "commander", "entity-core-local-documents-publish", ["audit-local-document-analysis"]],
      ]);
    } else if (capabilityId === "general.github-readonly" || capabilityId === "general.render-readonly") {
      const provider = capabilityId === "general.github-readonly" ? "github" : "render";
      const readExecutor = "entity-core-" + provider + "-readonly";
      const synthesisExecutor = "entity-core-" + provider + "-synthesis";
      const auditExecutor = "entity-core-" + provider + "-commander-risk-audit";
      const publishExecutor = "entity-core-" + provider + "-publish";
      assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
        ["read-selected-resource", "data-scout", readExecutor, []],
        ["synthesize-selected-resource-report", "commander", synthesisExecutor, ["read-selected-resource"]],
        ["refresh-selected-resource-for-risk", "data-scout", readExecutor, ["synthesize-selected-resource-report"]],
        ["audit-selected-resource-report", "risk-auditor", auditExecutor, ["refresh-selected-resource-for-risk"]],
        ["publish-selected-resource-report", "commander", publishExecutor, ["audit-selected-resource-report"]],
      ]);
      assert.ok(plan.selectedAgentIds.includes("risk-auditor"));

    } else if (capabilityId === "general.first-party-experience-review") {
      assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
        ["review-first-party-experience", "ux-intelligence", "entity-core-ux-review", []],
        ["audit-first-party-experience", "risk-auditor", "entity-core-ux-review-risk-audit", ["review-first-party-experience"]],
      ]);
      assert.ok(plan.selectedAgentIds.includes("risk-auditor"));
    } else if (capabilityId === "finance-news.direct-research") {
      assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
        ["collect-finance-evidence", "data-scout", "entity-core-finance-news", []],
        ["audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit", ["collect-finance-evidence"]],
        ["synthesize-finance-report", "commander", "entity-core-finance-news-synthesis", ["audit-finance-evidence"]],
        ["review-finance-report-ux", "ux-intelligence", "entity-core-finance-news-ux-review", ["synthesize-finance-report"]],
        ["audit-finance-report", "risk-auditor", "entity-core-finance-news-commander-risk-audit", ["review-finance-report-ux"]],
        ["publish-finance-report", "commander", "entity-core-finance-news-publish", ["audit-finance-report"]],
      ]);
    } else {
      assert.equal(plan.steps.length, 1);
      assert.equal(plan.steps[0].executorId, executorId);
      assert.equal(plan.steps[0].agentId, agentId);
      assert.deepEqual(plan.steps[0].dependsOn, []);
    }
    const expectedRoles = ["commander", agentId, "risk-auditor", ...(capabilityId === "finance-news.direct-research" ? ["ux-intelligence"] : [])];
    assert.deepEqual(plan.selectedAgentIds, expectedRoles.filter((id, index, all) => all.indexOf(id) === index));
  }
});

test("complex Entity Core Quant benchmark is a separate Quant then Risk task graph using existing BCL-owned executors", () => {
  assert.equal(
    getEntityCoreCapabilityExecutorId("finance-news.direct-research", "entity-core-quant-complex-benchmark"),
    "entity-core-finance-news",
  );
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "entity-core-quant-complex-benchmark",
    capabilityId: "finance-news.direct-research",
    query: "Run the Entity Core complex Quant finance benchmark",
  });
  assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
    ["run-entity-core-quant-complex-benchmark", "quant-strategist", "entity-core-finance-news-quant", []],
    ["audit-entity-core-quant-complex-benchmark", "risk-auditor", "entity-core-finance-news-risk-audit", ["run-entity-core-quant-complex-benchmark"]],
  ]);
  assert.deepEqual(plan.selectedAgentIds, ["commander", "quant-strategist", "risk-auditor"]);
  const assignments = new Map(listBusinessCapabilityAssignments({ runtime: "entity-core" })
    .map((item) => [item.workUnitType, item.agentId]));
  assert.equal(assignments.get("entity-core-finance-news-quant"), "quant-strategist");
  assert.equal(assignments.get("entity-core-finance-news-risk-audit"), "risk-auditor");
});

test("standard Entity Core Quant benchmark is a separate Quant then Risk task graph with existing BCL-owned executors", () => {
  assert.equal(
    getEntityCoreCapabilityExecutorId("finance-news.direct-research", "entity-core-quant-standard-benchmark"),
    "entity-core-finance-news",
  );
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "entity-core-quant-standard-benchmark",
    capabilityId: "finance-news.direct-research",
    query: "Run the Entity Core standard Quant finance benchmark",
  });
  assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
    ["run-entity-core-quant-standard-benchmark", "quant-strategist", "entity-core-finance-news-quant", []],
    ["audit-entity-core-quant-standard-benchmark", "risk-auditor", "entity-core-finance-news-risk-audit", ["run-entity-core-quant-standard-benchmark"]],
  ]);
  assert.deepEqual(plan.selectedAgentIds, ["commander", "quant-strategist", "risk-auditor"]);
  const assignments = new Map(listBusinessCapabilityAssignments({ runtime: "entity-core" })
    .map((item) => [item.workUnitType, item.agentId]));
  assert.equal(assignments.get("entity-core-finance-news-quant"), "quant-strategist");
  assert.equal(assignments.get("entity-core-finance-news-risk-audit"), "risk-auditor");
});

test("instrument-specific Finance & News plans add a real dependent Quant Strategist step", () => {
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query: "Analyze AAPL stock, its issuer fundamentals and recent market data.",
  });
  assert.deepEqual(plan.steps.map((step) => [step.stepId, step.agentId, step.executorId, step.dependsOn]), [
    ["collect-finance-evidence", "data-scout", "entity-core-finance-news", []],
    ["audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit", ["collect-finance-evidence"]],
    ["analyze-finance-instrument", "quant-strategist", "entity-core-finance-news-quant", ["audit-finance-evidence"]],
    ["audit-finance-quantitative-output", "risk-auditor", "entity-core-finance-news-risk-audit", ["analyze-finance-instrument"]],
    ["synthesize-finance-report", "commander", "entity-core-finance-news-synthesis", ["audit-finance-quantitative-output"]],
    ["review-finance-report-ux", "ux-intelligence", "entity-core-finance-news-ux-review", ["synthesize-finance-report"]],
    ["audit-finance-report", "risk-auditor", "entity-core-finance-news-commander-risk-audit", ["review-finance-report-ux"]],
    ["publish-finance-report", "commander", "entity-core-finance-news-publish", ["audit-finance-report"]],
  ]);
  assert.ok(plan.selectedAgentIds.includes("quant-strategist"));
  assert.ok(plan.selectedAgentIds.includes("risk-auditor"));
  assert.ok(plan.selectedAgentIds.includes("ux-intelligence"));
});

test("instrument classification ignores capitalized country names and standalone macro terms", () => {
  const macroQuery = "Compare GDP growth and inflation across India and the United States";
  assert.equal(isEntityCoreInstrumentResearchRequest(macroQuery), false);
  assert.equal(isEntityCoreInstrumentResearchRequest("GDP"), false);
  assert.equal(isEntityCoreInstrumentResearchRequest("AAPL"), true);
  assert.equal(isEntityCoreInstrumentResearchRequest("Analyze AAPL stock"), true);
  const macroPlan = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query: macroQuery,
  });
  assert.equal(macroPlan.steps.some((step) => step.agentId === "quant-strategist"), false);
  assert.equal(macroPlan.steps.some((step) => step.stepId === "audit-finance-quantitative-output"), false);
});

test("explicit Finance & News Commander handoffs stop before UX report review and publication", () => {
  const macroHandoff = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query: "Send this macro finance request to Commander for review.",
  });
  assert.deepEqual(macroHandoff.steps.map((step) => step.stepId), [
    "collect-finance-evidence",
    "audit-finance-evidence",
    "synthesize-finance-report",
  ]);
  assert.equal(macroHandoff.selectedAgentIds.includes("ux-intelligence"), false);

  const instrumentHandoff = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query: "Send this AAPL stock research request to Commander for review.",
  });
  assert.deepEqual(instrumentHandoff.steps.map((step) => step.stepId), [
    "collect-finance-evidence",
    "audit-finance-evidence",
    "analyze-finance-instrument",
    "audit-finance-quantitative-output",
    "synthesize-finance-report",
  ]);
  assert.equal(instrumentHandoff.selectedAgentIds.includes("quant-strategist"), true);
  assert.equal(instrumentHandoff.selectedAgentIds.includes("ux-intelligence"), false);
  assert.equal(instrumentHandoff.steps.some((step) =>
    ["review-finance-report-ux", "audit-finance-report", "publish-finance-report"].includes(step.stepId)), false);
});

test("unsupported or mismatched capability routes fail closed", () => {
  assert.throws(() => getEntityCoreCapabilityExecutorId("unknown.capability", "conversation-assistance"), /No registered Entity Core executor/);
  assert.throws(() => getEntityCoreCapabilityExecutorId("general.github-readonly", "render-readonly"), /No registered Entity Core executor/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "",
    capabilityId: "general.conversation-assistance",
  }), /Route/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "conversation-assistance",
    capabilityId: "",
  }), /Capability ID/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "conversation-assistance",
    capabilityId: "general.conversation-assistance",
    selectedAgentIds: ["unknown-agent"],
  }), /invalid agent selection/);
});

test("scoped executor returns the actual completed state and deduplicated evidence references", async () => {
  let executed = false;
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news",
    capabilityId: "finance-news.direct-research",
    executeCapability: async (input) => {
      executed = true;
      assert.equal(input.task.capabilityId, "finance-news.direct-research");
    },
    readOutcome: () => ({
      status: "completed",
      summary: "Analysis completed.",
      evidenceMemoryIds: ["evidence-1", "evidence-1", "evidence-2"],
    }),
  });
  const output = await executor(invocation("finance-news.direct-research", "entity-core-finance-news"));
  assert.equal(executed, true);
  assert.equal(output.taskDisposition, "completed");
  assert.equal(output.summary, "Analysis completed.");
  assert.deepEqual(output.evidenceRefs, ["evidence-1", "evidence-2"]);
});

test("a scoped executor rejects another capability before invoking the shared handler", async () => {
  let executions = 0;
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-ux-review",
    capabilityId: "general.first-party-experience-review",
    executeCapability: async () => { executions += 1; },
    readOutcome: () => ({ status: "completed", summary: "Must not be reached." }),
  });
  await assert.rejects(
    () => executor(invocation("finance-news.direct-research", "entity-core-ux-review")),
    /refused a task or step outside its registered scope/,
  );
  await assert.rejects(
    () => executor(invocation("general.first-party-experience-review", "entity-core-finance-news")),
    /refused a task or step outside its registered scope/,
  );
  const evolutionExecutor = createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "completed", summary: "Owner review only." }),
  })["entity-core-evolution-review"];
  await assert.rejects(
    () => evolutionExecutor(invocation("general.first-party-experience-review", "entity-core-evolution-review")),
    /refused a task or step outside its registered scope/,
  );
  assert.equal(executions, 0);
});

test("the registry registers separate executor identities for supported capabilities", async () => {
  const registry = createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "completed", summary: "Handled." }),
  });
  // Route aliases can share one executor, so count distinct executor identities.
  assert.equal(Object.keys(registry).length, new Set(routes.map(([, , executorId]) => executorId)).size + 21);
  assert.equal(typeof registry["entity-core-general-assistance"], "function");
  assert.equal(typeof registry["entity-core-coding-assistance"], "function");
  assert.equal(typeof registry["entity-core-public-research"], "function");
  assert.equal(typeof registry["entity-core-public-research-risk-audit"], "function");
  assert.equal(typeof registry["entity-core-public-research-synthesis"], "function");
  assert.equal(typeof registry["entity-core-finance-news-ux-review"], "function");
  assert.equal(typeof registry["entity-core-local-documents-synthesis"], "function");
  assert.equal(typeof registry["entity-core-github-synthesis"], "function");
  assert.equal(typeof registry["entity-core-github-commander-risk-audit"], "function");
  assert.equal(typeof registry["entity-core-github-publish"], "function");
  assert.equal(typeof registry["entity-core-render-synthesis"], "function");
  assert.equal(typeof registry["entity-core-render-commander-risk-audit"], "function");
  assert.equal(typeof registry["entity-core-render-publish"], "function");
  assert.equal(typeof registry["entity-core-finance-news"], "function");
  assert.equal(typeof registry["entity-core-finance-news-quant"], "function");
  assert.equal(typeof registry["entity-core-finance-news-risk-audit"], "function");
  assert.equal(typeof registry["entity-core-finance-news-synthesis"], "function");
  assert.equal(typeof registry["entity-core-ux-review"], "function");
  assert.equal(typeof registry["entity-core-ux-review-risk-audit"], "function");
  assert.equal(typeof registry["entity-core-evolution-review"], "function");
  const output = await registry["entity-core-public-research"](
    invocation("general.public-web-research", "entity-core-public-research"),
  );
  assert.equal(output.taskDisposition, "completed");
});

test("the registry selects independent per-capability implementations and keeps fallback isolated", async () => {
  let fallbackCalls = 0;
  let historyCalls = 0;
  const registry = createEntityCoreCapabilityExecutors({
    executeCapability: async () => { fallbackCalls += 1; },
    handlers: {
      "entity-core-task-history": async (input) => {
        historyCalls += 1;
        assert.equal(input.task.capabilityId, "general.local-evidence-memory");
        assert.equal(input.step.executorId, "entity-core-task-history");
      },
    },
    readOutcome: () => ({ status: "completed", summary: "Completed by the selected handler." }),
  });

  const history = await registry["entity-core-task-history"](
    invocation("general.local-evidence-memory", "entity-core-task-history"),
  );
  const research = await registry["entity-core-public-research"](
    invocation("general.public-web-research", "entity-core-public-research"),
  );

  assert.equal(history.taskDisposition, "completed");
  assert.equal(research.taskDisposition, "completed");
  assert.equal(historyCalls, 1, "Task history must execute its dedicated handler exactly once.");
  assert.equal(fallbackCalls, 1, "The legacy fallback must run only for a capability without a dedicated handler.");
  assert.throws(() => createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    handlers: { "entity-core-not-registered": async () => undefined },
    readOutcome: () => ({ status: "completed" }),
  }), /unregistered executor/);
  assert.throws(() => createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    handlers: { "entity-core-ux-review": null },
    readOutcome: () => ({ status: "completed" }),
  }), /must be a function/);
});


test("auxiliary public-research executors stay capability-scoped and read their own step identity", async () => {
  const observed = [];
  const registry = createEntityCoreCapabilityExecutors({
    executeCapability: async () => { throw new Error("The public-research flow must not use the generic fallback."); },
    handlers: {
      "entity-core-public-research-risk-audit": async (input) => {
        observed.push(["risk-auditor", input.step.executorId, input.step.agentId]);
      },
      "entity-core-public-research-synthesis": async (input) => {
        observed.push(["commander", input.step.executorId, input.step.agentId]);
      },
    },
    readOutcome: (input) => ({
      status: "completed",
      summary: input.step.stepId + " completed.",
      evidenceMemoryIds: [],
    }),
  });
  const risk = await registry["entity-core-public-research-risk-audit"]({
    ...invocation("general.public-web-research", "entity-core-public-research-risk-audit"),
    step: { stepId: "audit-public-evidence", executorId: "entity-core-public-research-risk-audit", agentId: "risk-auditor" },
  });
  const commander = await registry["entity-core-public-research-synthesis"]({
    ...invocation("general.public-web-research", "entity-core-public-research-synthesis"),
    step: { stepId: "synthesize-public-evidence", executorId: "entity-core-public-research-synthesis", agentId: "commander" },
  });
  assert.equal(risk.taskDisposition, "completed");
  assert.equal(commander.taskDisposition, "completed");
  assert.deepEqual(observed, [
    ["risk-auditor", "entity-core-public-research-risk-audit", "risk-auditor"],
    ["commander", "entity-core-public-research-synthesis", "commander"],
  ]);
});

test("local-document Commander synthesis executor is capability-scoped and retains its planned step identity", async () => {
  let invoked = 0;
  const registry = createEntityCoreCapabilityExecutors({
    executeCapability: async () => { throw new Error("The local-document path must not use the fallback."); },
    handlers: {
      "entity-core-local-documents-synthesis": async (input) => {
        invoked += 1;
        assert.equal(input.task.capabilityId, "general.local-document-analysis");
        assert.equal(input.step.executorId, "entity-core-local-documents-synthesis");
        assert.equal(input.step.agentId, "commander");
      },
    },
    readOutcome: (input) => ({ status: "completed", summary: input.step.stepId + " complete." }),
  });
  const result = await registry["entity-core-local-documents-synthesis"]({
    ...invocation("general.local-document-analysis", "entity-core-local-documents-synthesis"),
    step: {
      stepId: "synthesize-local-document-analysis",
      executorId: "entity-core-local-documents-synthesis",
      agentId: "commander",
    },
  });
  assert.equal(invoked, 1);
  assert.equal(result.taskDisposition, "completed");
  assert.match(result.summary, /synthesize-local-document-analysis/);
});

test("capability executors preserve waiting and delegation states", async () => {
  for (const [status, expected] of [
    ["waiting-for-input", "waiting-for-input"],
    ["waiting-for-approval", "waiting-for-approval"],
    ["delegated", "delegated"],
  ]) {
    const executor = createEntityCoreCapabilityExecutor({
      executorId: "entity-core-general-assistance",
      capabilityId: "general.conversation-assistance",
      executeCapability: async () => undefined,
      readOutcome: () => ({ status, summary: "The task is waiting." }),
    });
    const result = await executor(invocation("general.conversation-assistance", "entity-core-general-assistance"));
    assert.equal(result.taskDisposition, expected);
  }
});

test("capability executors do not convert failures, interruption or missing task state into success", async () => {
  const failed = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "failed", summary: "The connector failed." }),
  });
  assert.equal((await failed(invocation("finance-news.direct-research", "entity-core-finance-news"))).taskDisposition, "failed");

  const interrupted = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research",
    capabilityId: "general.public-web-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "interrupted", evidenceMemoryIds: ["saved-checkpoint"] }),
  });
  const interruptedResult = await interrupted(invocation("general.public-web-research", "entity-core-public-research"));
  assert.equal(interruptedResult.taskDisposition, "blocked");
  assert.deepEqual(interruptedResult.evidenceRefs, ["saved-checkpoint"]);

  const missing = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-task-history",
    capabilityId: "general.local-evidence-memory",
    executeCapability: async () => undefined,
    readOutcome: () => null,
  });
  assert.equal((await missing(invocation("general.local-evidence-memory", "entity-core-task-history"))).taskDisposition, "blocked");
});

test("Data Scout specialist output preserves only validated synthesis and exact invocation references", async () => {
  const invocationRef = {
    invocationId: "entity-model-call-1",
    outputHash: "sha256:" + "a".repeat(64),
  };
  const synthesis = {
    status: "completed",
    message: "Data Scout returned a source-linked synthesis.",
    summary: "A concise source-backed summary.",
    summarySourceRefs: ["S1"],
    findings: [{ claim: "A disclosed issuer statement appears in the source.", sourceRefs: ["S1"] }],
    gaps: ["The provided source does not establish audited status."],
    reportText: "Data Scout synthesis.",
    modelId: "local-model-1",
    modelInvocation: invocationRef,
  };
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research",
    capabilityId: "general.public-web-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Data Scout collected public source leads.",
      dataScoutSynthesis: synthesis,
      modelInvocation: invocationRef,
    }),
  });
  const result = await executor(invocation("general.public-web-research", "entity-core-public-research"));
  assert.equal(result.taskDisposition, "completed");
  assert.deepEqual(result.dataScoutSynthesis, synthesis);
  assert.deepEqual(result.modelInvocation, invocationRef);
});

test("Data Scout capability output blocks a completed synthesis without persisted invocation evidence", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Source retrieval completed.",
      dataScoutSynthesis: {
        status: "completed",
        message: "A local model claimed to finish without an invocation receipt.",
        summary: "Unreceipted synthesis.",
        findings: [{ claim: "Claim.", sourceRefs: ["S1"] }],
        gaps: [],
        reportText: "Should be rejected.",
      },
    }),
  });
  const result = await executor(invocation("finance-news.direct-research", "entity-core-finance-news"));
  assert.equal(result.taskDisposition, "blocked");
  assert.match(result.summary, /no valid persisted invocation reference/);
  assert.equal(Object.hasOwn(result, "dataScoutSynthesis"), false);
});

test("capability executor surfaces handler exceptions to the universal orchestrator", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research",
    capabilityId: "general.public-web-research",
    executeCapability: async () => { throw new Error("research source timed out"); },
    readOutcome: () => ({ status: "completed", summary: "Must not be read." }),
  });
  await assert.rejects(
    () => executor(invocation("general.public-web-research", "entity-core-public-research")),
    /research source timed out/,
  );
});


test("finance Quant capability output preserves only bounded versioned integrity-review metadata", async () => {
  const material = {
    materialVersion: 1,
    generatedAt: "2026-12-07T08:00:00.000Z",
    resolution: { status: "matched_reference_catalog" },
  };
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-quant",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Quant output is ready.",
      quantitativeReviewMaterial: material,
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-quant"),
    step: {
      stepId: "analyze-finance-instrument",
      executorId: "entity-core-finance-news-quant",
      agentId: "quant-strategist",
    },
  });
  assert.equal(result.taskDisposition, "completed");
  assert.deepEqual(result.quantitativeReviewMaterial, material);

  const oversized = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-quant",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Quant output is ready.",
      quantitativeReviewMaterial: {
        materialVersion: 1,
        resolution: { status: "matched_reference_catalog" },
        privatePayload: "x".repeat(25_000),
      },
    }),
  });
  const bounded = await oversized({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-quant"),
    step: {
      stepId: "analyze-finance-instrument",
      executorId: "entity-core-finance-news-quant",
      agentId: "quant-strategist",
    },
  });
  assert.equal(Object.hasOwn(bounded, "quantitativeReviewMaterial"), false);
});

test("Finance Quant capability output carries a bounded exact commentary record for Risk", async () => {
  const synthesis = {
    status: "completed",
    message: "Quant completed bounded commentary.",
    summary: "The material describes evidence coverage and data limitations.",
    summaryRefs: ["Q1", "S1"],
    observations: [{ text: "The source record includes a retrieval timestamp.", refs: ["S1"] }],
    gaps: ["Publisher claims remain unverified."],
    reportText: [
      "Quant Strategist local-model evidence commentary — non-directional and not investment advice",
      "",
      "The material describes evidence coverage and data limitations. [Q1, S1]",
      "",
      "Evidence-coverage observations",
      "- The source record includes a retrieval timestamp. [S1]",
      "",
      "Evidence gaps",
      "- Publisher claims remain unverified.",
      "",
      "The deterministic Risk Auditor checks remain authoritative. This commentary does not verify source claims or establish an investment decision.",
    ].join("\n"),
    modelInvocation: { invocationId: "quant-invocation", outputHash: "sha256:" + "b".repeat(64) },
  };
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-quant",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Quant completed.",
      quantitativeReviewMaterial: { materialVersion: 1 },
      quantitativeSynthesis: synthesis,
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-quant"),
    step: { stepId: "analyze-finance-instrument", executorId: "entity-core-finance-news-quant", agentId: "quant-strategist" },
  });
  assert.equal(result.taskDisposition, "completed");
  assert.deepEqual(result.quantitativeSynthesis, synthesis);
});

test("public-research no-source disposition survives the capability output normalization boundary", async () => {
  const dataScout = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research",
    capabilityId: "general.public-web-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Data Scout searched public sources but returned no usable leads.",
      sourceDisposition: "no_sources",
      sourceCount: 0,
      sources: [],
      evidenceMemoryIds: [],
    }),
  });
  const scoutOutput = await dataScout(invocation(
    "general.public-web-research",
    "entity-core-public-research",
  ));
  assert.equal(scoutOutput.taskDisposition, "completed");
  assert.equal(scoutOutput.sourceDisposition, "no_sources");
  assert.equal(scoutOutput.sourceCount, 0);
  assert.deepEqual(scoutOutput.sources, []);

  const risk = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research-risk-audit",
    capabilityId: "general.public-web-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Risk Auditor confirmed the search contained zero source leads.",
      sourceDisposition: "no_sources",
      sources: [],
      reviewedSourceCount: 0,
      acceptedSourceCount: 0,
      rejectedSourceCount: 0,
      evidenceMemoryIds: [],
      evidenceRefs: [],
    }),
  });
  const riskOutput = await risk(invocation(
    "general.public-web-research",
    "entity-core-public-research-risk-audit",
  ));
  assert.equal(riskOutput.taskDisposition, "completed");
  assert.equal(riskOutput.sourceDisposition, "no_sources");
  assert.equal(riskOutput.sourceCount, 0);
  assert.equal(riskOutput.reviewedSourceCount, 0);
  assert.equal(riskOutput.acceptedSourceCount, 0);
  assert.equal(riskOutput.rejectedSourceCount, 0);
  assert.deepEqual(riskOutput.evidenceRefs, []);
});

test("source-provenance Risk pass marker survives capability output normalization", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-risk-audit",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Data Scout source metadata passed deterministic provenance checks.",
      sourceProvenanceStatus: "passed",
      evidenceMemoryIds: ["evidence-1"],
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-risk-audit"),
    step: { stepId: "audit-finance-evidence", executorId: "entity-core-finance-news-risk-audit", agentId: "risk-auditor" },
  });
  assert.equal(result.taskDisposition, "completed");
  assert.equal(result.sourceProvenanceStatus, "passed");
  assert.deepEqual(result.evidenceRefs, ["evidence-1"]);
});

test("Quant Risk capability output preserves the full bounded review receipt", async () => {
  const review = {
    verificationStatus: "passed",
    summary: "Quant material and commentary checks passed.",
    checks: [
      { checkId: "review_material_present", status: "passed" },
      { checkId: "quant_synthesis_invocation_persisted_for_exact_task_step", status: "passed" },
    ],
  };
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-risk-audit",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: review.summary,
      quantitativeReview: review,
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-risk-audit"),
    step: { stepId: "audit-finance-quantitative-output", executorId: "entity-core-finance-news-risk-audit", agentId: "risk-auditor" },
  });
  assert.equal(result.taskDisposition, "completed");
  assert.deepEqual(result.quantitativeReview, review);
  assert.equal(result.quantitativeReviewStatus, "passed");
});

test("Quant Risk capability output blocks a malformed review receipt", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-risk-audit",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Invalid review.",
      quantitativeReview: {
        verificationStatus: "passed",
        summary: "Invalid status disagreement.",
        checks: [{ checkId: "quant_synthesis_invocation_persisted_for_exact_task_step", status: "failed" }],
      },
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-risk-audit"),
    step: { stepId: "audit-finance-quantitative-output", executorId: "entity-core-finance-news-risk-audit", agentId: "risk-auditor" },
  });
  assert.equal(result.taskDisposition, "blocked");
});

test("Finance Quant capability output blocks a malformed completed commentary artifact", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-quant",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Quant completed.",
      quantitativeSynthesis: {
        status: "completed",
        message: "Completed.",
        summary: "Evidence summary.",
        summaryRefs: ["Q1", "S7"],
        observations: [],
        gaps: [],
        reportText: "not canonical",
        modelInvocation: { invocationId: "quant-invocation", outputHash: "not-a-hash" },
      },
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-quant"),
    step: { stepId: "analyze-finance-instrument", executorId: "entity-core-finance-news-quant", agentId: "quant-strategist" },
  });
  assert.equal(result.taskDisposition, "blocked");
  assert.match(result.summary, /commentary did not satisfy/i);
});

test("complex Quant capability normalization blocks malformed or mismatched suite artifacts", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news-quant",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({
      status: "completed",
      summary: "Complex benchmark returned.",
      quantComplexBenchmarkArtifact: {
        suiteId: "wrong-suite",
        suiteVersion: 1,
        sourceRuntime: "entity-core",
        agentId: "quant-strategist",
        complexity: "complex",
        modelPassed: true,
      },
      quantComplexBenchmarkArtifactHash: "sha256:" + "a".repeat(64),
      quantComplexBenchmarkStatus: "passed",
    }),
  });
  const result = await executor({
    ...invocation("finance-news.direct-research", "entity-core-finance-news-quant"),
    step: {
      stepId: "run-entity-core-quant-complex-benchmark",
      executorId: "entity-core-finance-news-quant",
      agentId: "quant-strategist",
    },
  });
  assert.equal(result.taskDisposition, "blocked");
  assert.match(result.summary, /complex Quant benchmark artifact failed/i);
});


test("Finance & News capability output preserves bounded source manifests", async () => {
  const source = {
    title: "Official filing",
    url: "https://www.example.gov/filing",
    snippet: "A bounded source summary.",
    publishedAt: "2026-12-12",
    retrievedAt: "2026-12-13T03:00:00.000Z",
    pageTitle: "Official filing page",
    pagePublishedAt: "2026-12-12",
    pageRetrievedAt: "2026-12-13T03:01:00.000Z",
    pageFinalUrl: "https://www.example.gov/filing",
    pageFinalUrlStatus: "reported_unverified",
    pageCanonicalUrl: "https://www.example.gov/filing",
    pageCanonicalUrlStatus: "declared_unverified",
    pageExcerpt: "A small captured excerpt.",
    pageExcerptSha256: "sha256:" + "d".repeat(64),
    entityContextHint: "Issuer filing",
    pageStatus: "retrieved-unverified",
  };
  for (const [field, executorId] of [
    ["sources", "entity-core-finance-news"],
    ["acceptedSources", "entity-core-finance-news-risk-audit"],
  ]) {
    const executor = createEntityCoreCapabilityExecutor({
      executorId, capabilityId: "finance-news.direct-research",
      executeCapability: async () => undefined,
      readOutcome: () => ({ status: "completed", summary: "Source manifest ready.", [field]: [source] }),
    });
    const result = await executor(invocation("finance-news.direct-research", executorId));
    assert.equal(result.taskDisposition, "completed");
    assert.deepEqual(result[field], [{ ...source, url: "https://www.example.gov/filing" }]);
  }
});

test("Finance & News capability output blocks unsafe and unbounded source manifests", async (t) => {
  const valid = {
    title: "Official filing",
    url: "https://www.example.gov/filing",
    snippet: "A bounded source summary.",
    publishedAt: "2026-12-12",
    retrievedAt: "2026-12-13T03:00:00.000Z",
    pageTitle: "Official filing page",
    pagePublishedAt: "2026-12-12",
    pageRetrievedAt: "2026-12-13T03:01:00.000Z",
    pageFinalUrl: "https://www.example.gov/filing",
    pageFinalUrlStatus: "reported_unverified",
    pageCanonicalUrl: "https://www.example.gov/filing",
    pageCanonicalUrlStatus: "declared_unverified",
    pageExcerpt: "A small captured excerpt.",
    pageExcerptSha256: "sha256:" + "d".repeat(64),
    entityContextHint: "Issuer filing",
    pageStatus: "retrieved-unverified",
  };
  const cases = [
    ["non-HTTPS source", "sources", [{ ...valid, url: "http://www.example.gov/filing" }]],
    ["URL credentials", "acceptedSources", [{ ...valid, url: "https://user:pass@www.example.gov/filing" }]],
    ["missing retrieval time", "sources", [{ ...valid, retrievedAt: "" }]],
    ["more than six records", "acceptedSources", Array.from({ length: 7 }, (_, i) => ({ ...valid, url: "https://www.example.gov/filing-" + i }))],
  ];
  for (const [label, field, value] of cases) await t.test(label, async () => {
    const executorId = field === "sources" ? "entity-core-finance-news" : "entity-core-finance-news-risk-audit";
    const executor = createEntityCoreCapabilityExecutor({
      executorId, capabilityId: "finance-news.direct-research",
      executeCapability: async () => undefined,
      readOutcome: () => ({ status: "completed", summary: "Source manifest ready.", [field]: value }),
    });
    const result = await executor(invocation("finance-news.direct-research", executorId));
    assert.equal(result.taskDisposition, "blocked");
    assert.equal(Object.hasOwn(result, "sources"), false);
    assert.equal(Object.hasOwn(result, "acceptedSources"), false);
  });
});


test("Finance & News splits Data Scout and source Risk into bounded child plans while parent waits on coordinator", () => {
  for (const query of [
    "Summarize recent market news and official macroeconomic releases.",
    "Analyze AAPL stock fundamentals and recent market data.",
  ]) {
    const rootPlan = createEntityCoreCapabilityDispatchPlan({
      route: "finance-news-direct-research",
      capabilityId: "finance-news.direct-research",
      query,
    });
    const split = createEntityCoreFinanceNewsChildDispatchPlans(rootPlan);
    assert.ok(split);
    assert.deepEqual(split.dataScoutPlan.steps.map((step) => [
      step.stepId, step.agentId, step.executorId, step.dependsOn,
    ]), [["collect-finance-evidence", "data-scout", "entity-core-finance-news", []]]);
    assert.deepEqual(split.riskAuditorPlan.steps.map((step) => [
      step.stepId, step.agentId, step.executorId, step.dependsOn,
    ]), [["audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit", []]]);
    assert.equal(split.dataScoutPlan.selectedAgentIds[0], "data-scout");
    assert.equal(split.riskAuditorPlan.selectedAgentIds[0], "risk-auditor");
    assert.equal(split.parentPlan.steps.some((step) =>
      ["collect-finance-evidence", "audit-finance-evidence"].includes(step.stepId)), false);
    const coordinator = split.parentPlan.steps.find((step) => step.stepId === "coordinate-finance-child-tasks");
    assert.equal(coordinator.agentId, "commander");
    assert.equal(coordinator.executorId, "entity-core-finance-news-synthesis");
    const quant = split.parentPlan.steps.find((step) => step.stepId === "analyze-finance-instrument");
    if (quant) assert.deepEqual(quant.dependsOn, ["coordinate-finance-child-tasks"]);
    const synthesis = split.parentPlan.steps.find((step) => step.stepId === "synthesize-finance-report");
    assert.deepEqual(synthesis.dependsOn, [quant ? "audit-finance-quantitative-output" : "coordinate-finance-child-tasks"]);
    const allSteps = split.agentDispatchPlan.steps;
    assert.ok(allSteps.length <= 12);
    assert.equal(new Set(allSteps.map((step) => step.stepId)).size, allSteps.length);
  }
});

test("Finance & News Commander handoff remains on its explicit approval path", () => {
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query: "Send this macro finance request to Commander for review.",
  });
  assert.equal(createEntityCoreFinanceNewsChildDispatchPlans(plan), null);
});

test("Finance & News child-plan splitter fails closed on altered specialist bindings", () => {
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query: "Summarize recent financial news.",
  });
  const tampered = structuredClone(plan);
  tampered.steps.find((step) => step.stepId === "audit-finance-evidence").executorId = "entity-core-finance-news";
  assert.throws(() => createEntityCoreFinanceNewsChildDispatchPlans(tampered), /unexpected Data Scout or Risk Auditor plan binding/i);
});


test("public-research Commander capability output preserves bounded synthesis mode", async () => {
  for (const synthesisMode of ["retrieval-only", "local-model"]) {
    const executor = createEntityCoreCapabilityExecutor({
      executorId: "entity-core-public-research-synthesis",
      capabilityId: "general.public-web-research",
      executeCapability: async () => undefined,
      readOutcome: () => ({
        status: "completed",
        summary: "Commander prepared a bounded report.",
        commanderReport: {
          reportText: "A bounded report with an explicit evidence boundary.",
          evidenceRefs: ["public-research-evidence-1"],
          synthesisMode,
        },
      }),
    });
    const result = await executor(invocation(
      "general.public-web-research",
      "entity-core-public-research-synthesis",
    ));
    assert.equal(result.taskDisposition, "completed");
    assert.equal(result.commanderReport.synthesisMode, synthesisMode);
  }
});
