import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createAgentOS, DEFAULT_AGENT_PROFILES } from "../agent-os/core.mjs";
import { BROWSER_AGENT_PROFILES, BROWSER_AGENT_WORKSPACES } from "../src/browser-agent-os/core.ts";
import {
  BROWSER_AGENT_TOOL_REGISTRY,
  getBrowserAgentToolContracts,
  resolveBrowserAgentTool,
} from "../src/browser-agent-os/tool-manifest.mjs";
import {
  ENTITY_CORE_AGENT_IDS,
  ENTITY_CORE_AGENT_PROFILES,
} from "../src/entity-core-agent-runtime.mjs";
import { createNodeAgentOSHandoffProjection } from "../agent-os/handoff-projections.mjs";
import { createBrowserAgentOSHandoffProjection } from "../src/browser-agent-os/handoff-projections.mjs";
import { createEntityCoreHandoffProjection } from "../src/entity-core-handoff-projections.mjs";
import { validateTaskHandoffEnvelope } from "../shared/agent-handoff-contract.mjs";
import { listBusinessCapabilityAssignments } from "../shared/business-capability-contract.mjs";
import {
  ENTITY_CORE_APPLICATION_EXECUTOR_IDS,
  getEntityCoreSkills,
} from "../src/entity-core-skills.ts";
import { getEntityCoreCapabilities } from "../src/entity-core-capabilities.ts";

const ROLE_IDS = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

function withNodeAgentOS(t) {
  const directory = mkdtempSync(join(tmpdir(), "darkfinmo-workforce-matrix-"));
  const core = createAgentOS({ dbPath: join(directory, "agent-os.sqlite") });
  t.after(() => {
    core.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return core;
}

test("Chromium acceptance performs source-owned Entity Core terminal receipt reconciliation across the two IndexedDB runtimes", () => {
  const runtimeEntry = readFileSync(new URL("../.qa/browser-agent-runtime-entry.ts", import.meta.url), "utf8");
  const browserAcceptance = readFileSync(new URL("../.qa/agent-os-indexeddb-browser.mjs", import.meta.url), "utf8");
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

  assert.match(runtimeEntry, /createBrowserAgentOSHandoffProjection/);
  assert.match(runtimeEntry, /reconcileEntityCoreMissionTerminalReceipt/);
  assert.match(runtimeEntry, /createEntityTaskRecord/);
  assert.match(runtimeEntry, /updateEntityTaskMissionProgress/);
  assert.match(runtimeEntry, /loadEntityState/);
  assert.match(runtimeEntry, /saveEntityState/);

  assert.match(browserAcceptance, /createEntityTaskRecord/);
  assert.match(browserAcceptance, /coordination\.sendMessage/);
  assert.match(browserAcceptance, /coordination\.getDispatchReceipt/);
  assert.match(browserAcceptance, /createBrowserAgentOSHandoffProjection/);
  assert.match(browserAcceptance, /reconcileEntityCoreMissionTerminalReceipt/);
  assert.match(browserAcceptance, /updateEntityTaskMissionProgress/);
  assert.match(browserAcceptance, /persistedInEntityCoreIndexedDB/);
  assert.match(browserAcceptance, /entityCoreTerminalReceiptSurvivedReload/);
  assert.match(browserAcceptance, /coordinationDispatchReceiptMatchesEntityTerminalReceipt/);

  assert.match(workflow, /node \.qa\/agent-os-indexeddb-browser\.mjs/,
    "The full Chromium browser regression workflow must execute the cross-runtime terminal-receipt acceptance.");
});

test("six canonical workforce identities and display names agree across all three runtimes", () => {
  const nodeIds = DEFAULT_AGENT_PROFILES.map((profile) => profile.agentId).sort();
  const browserIds = BROWSER_AGENT_PROFILES.map((profile) => profile.agentId).sort();
  const entityIds = [...ENTITY_CORE_AGENT_IDS].sort();

  assert.deepEqual(nodeIds, [...ROLE_IDS].sort());
  assert.deepEqual(browserIds, [...ROLE_IDS].sort());
  assert.deepEqual(entityIds, [...ROLE_IDS].sort());
  assert.equal(Object.keys(ENTITY_CORE_AGENT_PROFILES).length, ROLE_IDS.length);

  for (const agentId of ROLE_IDS) {
    const node = DEFAULT_AGENT_PROFILES.find((profile) => profile.agentId === agentId);
    const browser = BROWSER_AGENT_PROFILES.find((profile) => profile.agentId === agentId);
    const entity = ENTITY_CORE_AGENT_PROFILES[agentId];

    assert.ok(node, "Node Agent OS must register " + agentId);
    assert.ok(browser, "Browser Agent OS must register " + agentId);
    assert.ok(entity, "Entity Core must register " + agentId);
    assert.equal(browser.displayName, node.displayName, agentId + " browser display name must match Node");
    assert.equal(entity.displayName, node.displayName, agentId + " Entity Core display name must match Node");
  }
});

test("Node UX Intelligence migration preserves the stable identity while restoring the canonical workforce name", (t) => {
  const core = withNodeAgentOS(t);
  const ux = core.listAgents().find((agent) => agent.agentId === "ux-intelligence");

  assert.equal(ux.displayName, "UX Intelligence");
  assert.equal(ux.role, "ux_intelligence");
  assert.ok(ux.permissions.includes("news.intelligence"));
  assert.ok(ux.permissions.includes("evidence.create"));
  assert.ok(!ux.permissions.includes("telemetry.read"));
  assert.ok(!ux.permissions.includes("ux.propose"));

  const tools = core.listTools().filter((tool) => tool.agentIds?.includes("ux-intelligence"));
  assert.ok(tools.some((tool) => tool.toolId === "news.source.triage" && tool.enabled));
  assert.ok(tools.some((tool) => tool.toolId === "ux.telemetry.read" && !tool.enabled));
  assert.ok(tools.some((tool) => tool.toolId === "ux.feedback.aggregate" && !tool.enabled));
});

test("Commander coordinates missions and does not own a specialist execution tool", (t) => {
  const core = withNodeAgentOS(t);
  const nodeTools = core.listTools("commander").map((tool) => tool.toolId).sort();
  const browserTools = getBrowserAgentToolContracts("commander").map((tool) => tool.toolId);

  assert.deepEqual(nodeTools, [
    "agent.workspace.list",
    "agent.workspace.read",
    "agent.workspace.write",
    "commander.assign.specialist",
    "commander.mission.create",
    "commander.mission.inspect",
  ]);
  assert.deepEqual(browserTools, ["mission-router"]);
  assert.throws(
    () => resolveBrowserAgentTool("commander", "finance_research"),
    /Commander coordinates missions/,
  );
  assert.ok(ENTITY_CORE_AGENT_PROFILES.commander.permissions.includes("entity.task.coordinate"));
  assert.ok(ENTITY_CORE_AGENT_PROFILES.commander.permissions.includes("entity.task.synthesize"));
});

test("Data Scout, Quant Strategist and Risk Auditor own distinct bounded execution tools", (t) => {
  const core = withNodeAgentOS(t);
  const nodeTools = (agentId) => core.listTools(agentId).filter((tool) => tool.enabled).map((tool) => tool.toolId).sort();

  assert.deepEqual(nodeTools("data-scout"), [
    "agent.task.children.inspect",
    "agent.task.request",
    "agent.workspace.list",
    "agent.workspace.read",
    "agent.workspace.write",
    "finance.evidence.record",
    "finance.public_search",
    "finance.source_fetch",
  ]);
  assert.deepEqual(
    getBrowserAgentToolContracts("data-scout").map((tool) => tool.toolId).sort(),
    ["public-web-search"],
  );
  assert.equal(
    BROWSER_AGENT_TOOL_REGISTRY.find((tool) => tool.toolId === "public-web-search").scope,
    "public_finance_search_and_user_supplied_sources",
    "Browser Data Scout uses free read-only public search and user-supplied captures; returned search leads remain unverified",
  );
  assert.ok(ENTITY_CORE_AGENT_PROFILES["data-scout"].permissions.includes("entity.research.read"));
  assert.ok(ENTITY_CORE_AGENT_PROFILES["data-scout"].permissions.includes("entity.evidence.record"));

  assert.deepEqual(nodeTools("quant-strategist"), [
    "agent.task.children.inspect",
    "agent.task.request",
    "agent.workspace.list",
    "agent.workspace.read",
    "agent.workspace.write",
    "quant.decimal.calculate",
    "quant.scenario.create",
  ]);
  assert.deepEqual(
    getBrowserAgentToolContracts("quant-strategist").map((tool) => tool.toolId),
    ["finance-calculator"],
  );
  assert.ok(ENTITY_CORE_AGENT_PROFILES["quant-strategist"].permissions.includes("entity.analysis.calculate"));
  assert.ok(ENTITY_CORE_AGENT_PROFILES["quant-strategist"].permissions.includes("entity.scenario.model"));

  assert.deepEqual(nodeTools("risk-auditor"), [
    "agent.task.children.inspect",
    "agent.task.request",
    "agent.workspace.list",
    "agent.workspace.read",
    "agent.workspace.write",
    "risk.artifact.verify",
  ]);
  assert.deepEqual(
    getBrowserAgentToolContracts("risk-auditor").map((tool) => tool.toolId),
    ["evidence-validator"],
  );
  assert.ok(ENTITY_CORE_AGENT_PROFILES["risk-auditor"].permissions.includes("entity.evidence.review"));
  assert.ok(ENTITY_CORE_AGENT_PROFILES["risk-auditor"].permissions.includes("entity.risk.veto"));
  assert.equal(
    BROWSER_AGENT_TOOL_REGISTRY.find((tool) => tool.toolId === "evidence-validator").agentIds[0],
    "risk-auditor",
  );
});

test("UX Intelligence capabilities are runtime-specific and legacy telemetry tools stay disabled", (t) => {
  const core = withNodeAgentOS(t);
  const nodeTools = core.listTools("ux-intelligence");
  const browserTools = getBrowserAgentToolContracts("ux-intelligence").map((tool) => tool.toolId).sort();

  assert.deepEqual(
    nodeTools.filter((tool) => tool.enabled).map((tool) => tool.toolId),
    ["agent.task.children.inspect", "agent.task.request", "agent.workspace.list", "agent.workspace.read", "agent.workspace.write", "news.source.triage", "ux.news.consume_verified_scout", "ux.observation.review"],
  );
  assert.deepEqual(browserTools, ["news-source-triage", "ux-experience-review"]);
  assert.ok(ENTITY_CORE_AGENT_PROFILES["ux-intelligence"].permissions.includes("entity.experience.review"));
  assert.equal(
    BROWSER_AGENT_TOOL_REGISTRY.find((tool) => tool.toolId === "ux-experience-review").scope,
    "user_supplied_ux_observations",
  );
});

test("Evolution Agent remains advisory-only and has no task-execution tools in every runtime", (t) => {
  const core = withNodeAgentOS(t);
  const node = core.listAgents().find((agent) => agent.agentId === "evolution-agent");
  const browser = BROWSER_AGENT_PROFILES.find((agent) => agent.agentId === "evolution-agent");
  const workspace = BROWSER_AGENT_WORKSPACES.find((agent) => agent.agentId === "evolution-agent");
  const entity = ENTITY_CORE_AGENT_PROFILES["evolution-agent"];

  assert.ok(node.permissions.includes("learning.review"));
  assert.ok(node.permissions.includes("learning.model.invoke"));
  assert.ok(!node.permissions.includes("tasks.execute"));
  assert.deepEqual(core.listTools("evolution-agent").map((tool) => tool.toolId).sort(), [
    "agent.workspace.list", "agent.workspace.read", "agent.workspace.write",
  ]);
  assert.ok(!core.listTools("evolution-agent").some((tool) => tool.toolId.startsWith("agent.task.")),
    "Evolution has no Node task-execution tools; its only callable tools are private workspace operations");

  assert.ok(workspace, "Evolution Agent must have an explicit browser workspace record");
  assert.equal(workspace.executionEnabled, false);
  assert.equal(workspace.automaticExecutionEnabled, false);
  assert.equal(workspace.executionMode, "governed-review-only");
  assert.ok(!browser.permissions.includes("tasks.execute"));
  assert.ok(!browser.permissions.includes("tools.execute"));
  assert.deepEqual(getBrowserAgentToolContracts("evolution-agent"), []);

  assert.ok(entity.permissions.includes("entity.improvement.propose"));
  assert.ok(entity.permissions.includes("entity.agent.evaluate"));
  assert.match(entity.autonomy, /Advisory only/);
  assert.ok(!entity.permissions.some((permission) => /execute|tool|deploy|permission/i.test(permission)));
});

test("browser tool ownership is single-agent and every executable contract carries a permission boundary", () => {
  for (const tool of BROWSER_AGENT_TOOL_REGISTRY) {
    assert.equal(tool.agentIds.length, 1, tool.toolId + " must have one declared owner");
    const [owner] = tool.agentIds;
    const ownerContracts = getBrowserAgentToolContracts(owner);
    assert.ok(ownerContracts.some((contract) => contract.toolId === tool.toolId));
    const contract = ownerContracts.find((item) => item.toolId === tool.toolId);
    assert.deepEqual(contract.ownerAgentIds, [owner]);
    assert.deepEqual(contract.permissionKeys, [tool.permission]);
    assert.ok(contract.dataBoundary);
    assert.ok(contract.inputContractId);
    assert.ok(contract.executorId);
    if (tool.executable) assert.deepEqual(contract.executableAgentIds, [owner]);
  }

  assert.deepEqual(getBrowserAgentToolContracts("evolution-agent"), []);
  assert.throws(() => getBrowserAgentToolContracts(""), /registered Browser Agent OS identity/);
});


test("every Business Capability assignment resolves to a concrete role-owned runtime path", (t) => {
  const nodeCore = withNodeAgentOS(t);
  const assignmentKey = (row) => row.agentId + ":" + row.workUnitType;
  const nodePaths = new Map([
    ["data-scout:finance_research", ["finance.public_search", "finance.source_fetch", "finance.evidence.record"]],
    ["ux-intelligence:news_research", ["news.source.triage", "ux.news.consume_verified_scout"]],
    ["quant-strategist:finance_calculation", ["quant.decimal.calculate"]],
    ["quant-strategist:scenario_analysis", ["quant.scenario.create"]],
    ["quant-strategist:quantitative_review", ["quant.decimal.calculate"]],
    ["risk-auditor:risk_review", ["risk.artifact.verify"]],
    ["ux-intelligence:ux_audit", ["ux.observation.review"]],
    ["ux-intelligence:ux_observation_review", ["ux.observation.review"]],
    ["ux-intelligence:first_party_experience_review", ["ux.observation.review"]],
    ["commander:mission_planning", ["commander.mission.create", "commander.assign.specialist", "commander.mission.inspect"]],
    ["commander:mission_closeout_review", ["commander.mission.inspect"]],
    ["evolution-agent:learning-review", []],
  ]);
  const nodeAssignments = listBusinessCapabilityAssignments({ runtime: "node-agent-os" });
  assert.deepEqual(
    nodeAssignments.map(assignmentKey).sort(),
    [...nodePaths.keys()].sort(),
    "Every Node work unit must declare one explicitly tested role path.",
  );
  const nodeTools = new Map(ROLE_IDS.map((agentId) => [
    agentId,
    new Set(nodeCore.listTools(agentId).filter((tool) => tool.enabled).map((tool) => tool.toolId)),
  ]));
  for (const row of nodeAssignments) {
    const key = assignmentKey(row);
    const expectedTools = nodePaths.get(key);
    assert.ok(expectedTools, "Missing Node execution path for " + key);
    if (row.agentId === "evolution-agent") {
      const profile = nodeCore.listAgents().find((agent) => agent.agentId === row.agentId);
      assert.equal(row.executionMode, "advisory");
      assert.equal(row.approvalGate, "commander-human-review");
      assert.ok(profile.permissions.includes("learning.review"));
      assert.ok(profile.permissions.includes("learning.model.invoke"));
      assert.ok(!profile.permissions.includes("tasks.execute"));
      assert.deepEqual(expectedTools, []);
      assert.ok(![...nodeTools.get(row.agentId)].some((toolId) => toolId.startsWith("agent.task.")));
      continue;
    }
    for (const toolId of expectedTools) {
      assert.ok(nodeTools.get(row.agentId)?.has(toolId), key + " must resolve to enabled Node tool " + toolId);
    }
  }

  const browserPaths = new Map([
    ["data-scout:finance_research", "public-web-search"],
    ["ux-intelligence:news_research", "news-source-triage"],
    ["quant-strategist:finance_calculation", "finance-calculator"],
    ["risk-auditor:risk_review", "evidence-validator"],
    ["ux-intelligence:ux_audit", "ux-experience-review"],
    ["commander:mission-planning", "mission-router"],
    ["evolution-agent:learning-review", null],
  ]);
  const browserAssignments = listBusinessCapabilityAssignments({ runtime: "browser-agent-os" });
  assert.deepEqual(
    browserAssignments.map(assignmentKey).sort(),
    [...browserPaths.keys()].sort(),
    "Every Browser work unit must declare one explicitly tested role path.",
  );
  for (const row of browserAssignments) {
    const key = assignmentKey(row);
    const expectedToolId = browserPaths.get(key);
    if (expectedToolId === null) {
      const evolutionWorkspace = BROWSER_AGENT_WORKSPACES.find((workspace) => workspace.agentId === "evolution-agent");
      assert.equal(row.executionMode, "advisory");
      assert.equal(row.approvalGate, "commander-human-review");
      assert.deepEqual(getBrowserAgentToolContracts("evolution-agent"), []);
      assert.equal(evolutionWorkspace.executionEnabled, false);
      assert.equal(evolutionWorkspace.automaticExecutionEnabled, false);
      assert.equal(evolutionWorkspace.executionMode, "governed-review-only");
      continue;
    }
    const contract = getBrowserAgentToolContracts(row.agentId).find((tool) => tool.toolId === expectedToolId);
    assert.ok(contract, key + " must resolve to the owned Browser tool " + expectedToolId);
    assert.deepEqual(contract.ownerAgentIds, [row.agentId]);
    assert.deepEqual(contract.executableAgentIds, [row.agentId]);
    assert.equal(contract.executable, true);
    if (row.agentId === "commander") {
      assert.equal(row.executionMode, "coordination");
      assert.throws(() => resolveBrowserAgentTool("commander"), /Commander coordinates missions/);
    }
  }

  const entityAssignments = listBusinessCapabilityAssignments({ runtime: "entity-core" });
  const registeredEntityExecutors = new Set(ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  assert.ok(entityAssignments.length > 0);
  for (const row of entityAssignments) {
    assert.ok(
      registeredEntityExecutors.has(row.workUnitType),
      assignmentKey(row) + " must resolve to the exact registered Entity Core executor " + row.workUnitType,
    );
    if (row.agentId === "evolution-agent") {
      assert.equal(row.executionMode, "advisory");
      assert.equal(row.approvalGate, "commander-human-review");
    }
  }

  const capabilities = getEntityCoreCapabilities({
    indexedDbSupported: true,
    localModelLoaded: true,
    browserWorkerSupported: true,
    fileApiSupported: true,
    githubReadOnlyAvailable: true,
    renderReadOnlyAvailable: true,
  });
  const skills = getEntityCoreSkills(capabilities, ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  for (const skill of skills) {
    const completeRegistration = skill.requiredExecutorIds.every((executorId) => registeredEntityExecutors.has(executorId));
    assert.equal(skill.registered, completeRegistration, skill.skillId + " registration must match its concrete executor set");
  }
  const evolutionSkill = skills.find((skill) => skill.skillId === "general.evolution-review");
  assert.ok(evolutionSkill?.registered);
  assert.equal(evolutionSkill.approvalGate, "commander-human-review");
  assert.match(evolutionSkill.dataBoundary, /no follow-up task creation/i);
});

test("Node, Browser and Entity Core task projections interoperate through the shared handoff contract without sharing task authority or private inputs", async (t) => {
  const generatedAt = "2026-12-07T00:00:00.000Z";
  const privateMarkers = [
    "PRIVATE NODE TASK INPUT MUST NOT LEAVE SQLITE",
    "PRIVATE BROWSER TASK INPUT MUST NOT LEAVE INDEXEDDB",
    "PRIVATE ENTITY CORE QUERY MUST NOT LEAVE ENTITY STATE",
  ];

  const nodeCore = withNodeAgentOS(t);
  const nodeMission = nodeCore.createMission({
    createdByAgentId: "commander",
    objective: "Cross-runtime handoff interoperability fixture.",
    priority: 3,
    scope: "finance_only",
  });
  const nodeTask = nodeCore.enqueueTask({
    missionId: nodeMission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Private Node task objective.",
    input: { query: privateMarkers[0] },
  });
  assert.equal(nodeTask.status, "queued");

  const nodeProjection = createNodeAgentOSHandoffProjection({
    core: nodeCore,
    now: () => new Date(generatedAt),
  }).project();

  const browserMissionId = "browser-mission-interoperability";
  const browserTaskId = "browser-task-interoperability";
  const browserMission = {
    missionId: browserMissionId,
    objective: "Private Browser mission objective.",
    scope: "finance_only",
    status: "queued",
    createdByAgentId: "commander",
    createdAt: generatedAt,
    updatedAt: generatedAt,
    tasks: [{
      taskId: browserTaskId,
      missionId: browserMissionId,
      parentTaskId: null,
      handoffMessageId: "browser-message-interoperability",
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Private Browser task objective.",
      status: "queued",
      input: { query: privateMarkers[1] },
      output: { privateOutput: "PRIVATE BROWSER OUTPUT" },
      verificationStatus: "pending",
      attempts: 0,
      leaseUntil: null,
      createdAt: generatedAt,
      updatedAt: generatedAt,
      completedAt: null,
    }],
  };
  const browserCore = {
    async listMissions() { return [browserMission]; },
    async listRuns() { return []; },
    async listModelInvocations() { return []; },
    async listStored() { return []; },
  };
  const browserProjection = await createBrowserAgentOSHandoffProjection({
    core: browserCore,
    now: () => new Date(generatedAt),
  }).project();

  const entityTaskId = "entity-task-interoperability";
  const entityState = {
    schemaVersion: 1,
    entityId: "darkfinmo-autonomous-entity",
    tasks: [{
      taskId: entityTaskId,
      query: privateMarkers[2],
      domain: "finance-news",
      capabilityId: "finance-news.direct-research",
      status: "created",
      createdAt: generatedAt,
      updatedAt: generatedAt,
      evidenceMemoryIds: [],
      executionPlan: {
        version: 1,
        route: "finance-news",
        capabilityId: "finance-news.direct-research",
        approvalGate: "commander-human-review",
        createdAt: generatedAt,
        selectedAgentIds: ["data-scout"],
        steps: [{ stepId: "source-review", agentId: "data-scout" }],
      },
    }],
    memories: [],
    taskTrace: [],
  };
  const entityProjection = await createEntityCoreHandoffProjection({
    loadState: async () => entityState,
    listModelInvocations: async () => [],
    now: () => new Date(generatedAt),
  }).project();

  const projections = [
    { runtime: "node-agent-os", result: nodeProjection, taskId: nodeTask.taskId },
    { runtime: "browser-agent-os", result: browserProjection, taskId: browserTaskId },
    { runtime: "entity-core", result: entityProjection, taskId: entityTaskId },
  ];

  const allTaskRefs = [];
  for (const { runtime, result, taskId } of projections) {
    assert.equal(result.sourceRuntime, runtime);
    assert.equal(result.readOnly, true);
    assert.equal(result.tasks.length, 1, JSON.stringify(result.skipped));
    const envelope = result.tasks[0];
    assert.equal(validateTaskHandoffEnvelope(envelope), true);
    assert.equal(envelope.sourceRuntime, runtime);
    assert.deepEqual(envelope.taskRef, { runtime, kind: "task", id: taskId });
    assert.ok(envelope.inputHash.startsWith("sha256:"));
    assert.equal(JSON.stringify(envelope).includes("PRIVATE"), false);
    allTaskRefs.push(envelope.taskRef);
  }

  assert.equal(new Set(allTaskRefs.map((ref) => ref.runtime)).size, 3);
  assert.equal(new Set(allTaskRefs.map((ref) => ref.id)).size, 3);
});


test("Browser Agent OS tasks reuse only their owner's private workspace and persist idempotent task results", async () => {
  const browserCore = readFileSync(new URL("../src/browser-agent-os/core.ts", import.meta.url), "utf8");
  const browserRuntime = readFileSync(new URL("../src/browser-agent-os/execution-runtime.ts", import.meta.url), "utf8");
  assert.match(browserCore, /workspaceEntries: privateWorkspaceEntries/);
  assert.match(browserCore, /workspaceEntries\.filter\(\(item\) => item\.agentId === agentId\)/);
  assert.match(browserCore, /entryType === "task_result" && !sourceTaskId/);
  assert.match(browserCore, /sourceTask\.agentId !== agentId/);
  assert.match(browserCore, /sourceTask\.status !== "completed"/);
  assert.match(browserRuntime, /privateWorkspace: \(Array\.isArray\(context\.workspaceEntries\)/);
  assert.match(browserRuntime, /saveCompletedTaskWorkspaceEntry/);
  assert.match(browserRuntime, /entryType: "task_result"/);
  assert.match(browserRuntime, /sourceTaskId: task\.taskId/);
});
