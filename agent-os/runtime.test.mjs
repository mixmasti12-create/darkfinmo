import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createAgentRuntime } from "./runtime.mjs";
import { createTrustedToolExecutors } from "./tool-adapters.mjs";

function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-runtime-"));
  const core = createAgentOS({
    dbPath: join(dir, "agent-os.sqlite"),
    now: options.now,
    leaseMs: options.leaseMs,
  });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return { core, dir };
}
function missionAndTask(core, agentId = "data-scout") {
  const mission = core.createMission({ objective: "Collect and verify official finance source information." });
  const taskType = agentId === "quant-strategist" ? "finance_calculation" : "finance_research";
  const objective = agentId === "quant-strategist"
    ? "Calculate a bounded financial sensitivity from supplied values."
    : "Find an official source for a hypothetical policy-rate update.";
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId,
    taskType,
    objective,
    input: { country: "IN", sourceClass: "central_bank" },
  });
  return { mission, task };
}
function action(decision, extra = {}) {
  return {
    decision,
    actionSummary: decision === "call_tool" ? "Search the permitted official finance sources." : "The requested task is complete.",
    toolId: "",
    toolInput: {},
    resultSummary: decision === "complete" ? "A candidate official-source lead was collected; original-source review is still required." : "",
    evidenceFactIds: [],
    ...extra,
  };
}

test("Node Agent Runtime exposes shared contracts without replacing runtime authorization or adapters", (t) => {
  const { core } = fixture(t);
  const runtime = createAgentRuntime({
    core,
    modelCentre: { generate: async () => ({ output: action("complete") }) },
    toolExecutors: {
      "finance.public_search": async () => ({ summary: "unused test adapter", result: {} }),
    },
  });
  const contracts = runtime.listToolContracts();
  const dataScoutContracts = runtime.listToolContracts("data-scout");
  assert.ok(dataScoutContracts.length > 0);
  assert.ok(dataScoutContracts.every(item => item.ownerAgentIds.includes("data-scout")));
  assert.ok(dataScoutContracts.every(item => item.executableAgentIds.every(owner => owner === "data-scout")));
  const evolutionWorkspaceTools = runtime.listToolContracts("evolution-agent");
  assert.deepEqual(evolutionWorkspaceTools.map(item => item.toolId).sort(), [
    "agent.workspace.list", "agent.workspace.read", "agent.workspace.write",
  ]);
  assert.ok(evolutionWorkspaceTools.every(item => item.executable === false),
    "Evolution's workspace tools remain unavailable in a runtime without their registered executors.");
  assert.ok(!core.listAgents().find(item => item.agentId === "evolution-agent").permissions.includes("tasks.execute"),
    "Private workspace access must not grant Evolution ordinary task execution.");
  const sourceSearch = contracts.find(item => item.toolId === "finance.public_search");
  const sourceFetch = contracts.find(item => item.toolId === "finance.source_fetch");

  assert.equal(sourceSearch.contractId, "node-agent-os:finance.public_search");
  assert.equal(sourceSearch.runtime, "node-agent-os");
  assert.equal(sourceSearch.version, "1.2.0");
  assert.deepEqual(sourceSearch.ownerAgentIds, ["data-scout"]);
  assert.deepEqual(sourceSearch.executableAgentIds, ["data-scout"]);
  assert.deepEqual(sourceSearch.permissionKeys, ["finance.research"]);
  assert.ok(sourceSearch.inputContractId.includes("finance.public_search.input"));
  assert.equal(sourceSearch.executorId, "finance.public_search");
  assert.equal(sourceSearch.registrationStatus, "enabled");
  assert.equal(sourceSearch.executable, true);
  const evidenceRecord = contracts.find(item => item.toolId === "finance.evidence.record");
  assert.equal(evidenceRecord.executionMode, "local-evidence-write");
  assert.equal(evidenceRecord.evidencePolicy, "timestamped-evidence-ledger");

  assert.equal(sourceFetch.registrationStatus, "unavailable");
  assert.equal(sourceFetch.executable, false);
  assert.deepEqual(sourceFetch.executableAgentIds, []);
  assert.match(sourceFetch.availabilityReason, /trusted local executor/i);
  assert.equal(core.authorizeToolInvocation("data-scout", "finance.source_fetch").enabled, true,
    "the shared envelope does not replace the core's permission/binding contract");
  assert.equal(typeof runtime.availableTools("data-scout").find(item =>
    item.toolId === "finance.source_fetch"), "undefined",
    "the shared envelope does not make a missing adapter executable");
});

test("one specialist independently plans, calls only its enabled tool and produces a hashed artifact", async (t) => {
  const { core } = fixture(t);
  const { mission, task } = missionAndTask(core);
  const modelCalls = [];
  const modelCentre = {
    async generate(input) {
      modelCalls.push(input);
      if (modelCalls.length === 1) return { modelName: "local-test-model", output: action("call_tool", { toolId: "finance.public_search", toolInput: { query: "RBI policy repo rate official release" } }) };
      return { modelName: "local-test-model", output: action("complete") };
    },
  };
  const executed = [];
  const runtime = createAgentRuntime({
    core, modelCentre,
    toolExecutors: {
      "finance.public_search": async (input, context) => {
        executed.push({ input, context });
        return {
          summary: "Found one candidate result from the official central-bank domain.",
          result: { sourceLead: "https://www.rbi.org.in/", publicationDate: null, verification: "pending" },
          evidenceFactIds: [],
        };
      },
    },
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "completed");
  assert.equal(result.taskId, task.taskId);
  assert.equal(result.artifact.agentId, "data-scout");
  assert.equal(result.artifact.agentName, "Data Scout");
  assert.equal(result.artifact.status, "COMPLETED");
  assert.equal(result.artifact.toolResults.length, 1);
  assert.equal(result.artifact.toolResults[0].toolId, "finance.public_search");
  assert.ok(result.artifact.toolResults[0].toolInvocationId);
  const invocations = core.listToolInvocations({ runId: result.runId });
  assert.equal(invocations.length, 1);
  assert.equal(invocations[0].invocationId, result.artifact.toolResults[0].toolInvocationId);
  assert.equal(invocations[0].status, "succeeded");
  assert.match(invocations[0].inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(invocations[0].outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(result.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(modelCalls.length, 2);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].context.agentId, "data-scout");
  assert.equal(core.getMission(mission.missionId).tasks[0].status, "completed");
  assert.equal(core.listArtifacts(mission.missionId)[0].artifactType, "agent_runtime_result");
  assert.equal(core.listCheckpoints({ taskId: task.taskId }).length, 1);
  assert.equal(core.listRuns({ taskId: task.taskId })[0].status, "completed");
});

test("runTask claims and executes only the exact owner-approved specialist task", async (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Collect official finance-source information." });
  const unrelated = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "An unrelated higher-priority Data Scout task.",
    priority: 5, input: { query: "unrelated queue item" },
  });
  const approved = core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout", requestedByAgentId: "commander",
    taskType: "finance_research", objective: "Run the exact owner-approved Data Scout task.",
    priority: 1, input: { query: "approved query" },
  });
  const modelCentre = {
    listAssignments: () => [
      { agentId: "data-scout", modelName: "local-test-model", modelAvailable: true },
      { agentId: "quant-strategist", modelName: "local-test-model", modelAvailable: true },
    ],
    async generate() {
      return modelCalls++ === 0
        ? { modelName: "local-test-model", output: action("call_tool", {
            toolId: "finance.public_search",
            toolInput: { query: "approved query", limit: 2 },
          }) }
        : { modelName: "local-test-model", output: action("complete") };
    },
  };
  let modelCalls = 0;
  const executed = [];
  const runtime = createAgentRuntime({
    core, modelCentre,
    toolExecutors: {
      "finance.public_search": async (input, context) => {
        executed.push({ input, context });
        return { summary: "One bounded official-source lead was recorded.", result: { resultCount: 1 }, evidenceFactIds: [] };
      },
    },
  });

  const wrongOwner = await runtime.runTask("quant-strategist", approved.taskId);
  assert.equal(wrongOwner.status, "blocked");
  assert.equal(wrongOwner.reasonCode, "task_not_claimable");
  assert.equal(core.getMission(mission.missionId).tasks.find(task => task.taskId === approved.taskId).status, "queued");

  const result = await runtime.runTask("data-scout", approved.taskId);
  assert.equal(result.status, "completed");
  assert.equal(result.taskId, approved.taskId);
  assert.equal(result.artifact.agentId, "data-scout");
  assert.equal(modelCalls, 2);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].context.taskId, approved.taskId);
  const persisted = core.getMission(mission.missionId).tasks;
  assert.equal(persisted.find(task => task.taskId === approved.taskId).status, "completed");
  assert.equal(persisted.find(task => task.taskId === unrelated.taskId).status, "queued");
});

test("failed trusted executors produce failed tool invocation records without raw diagnostics", async (t) => {
  const { core } = fixture(t);
  const { mission, task } = missionAndTask(core);
  const modelCentre = {
    async generate() {
      return {
        modelName: "local-test-model",
        output: action("call_tool", {
          toolId: "finance.public_search",
          toolInput: { query: "private query payload" },
        }),
      };
    },
  };
  const runtime = createAgentRuntime({
    core, modelCentre,
    toolExecutors: {
      "finance.public_search": async () => {
        const error = new Error("private endpoint url and sensitive executor text");
        error.code = "remote_fetch_failed";
        throw error;
      },
    },
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "remote_fetch_failed");
  const invocations = core.listToolInvocations({ taskId: task.taskId });
  assert.equal(invocations.length, 1);
  assert.equal(invocations[0].status, "failed");
  assert.equal(invocations[0].errorCode, "remote_fetch_failed");
  assert.match(invocations[0].inputHash, /^sha256:[a-f0-9]{64}$/);
  const serializedRows = JSON.stringify(core.db.prepare("SELECT * FROM agent_tool_invocations").all());
  assert.equal(serializedRows.includes("private query payload"), false);
  assert.equal(serializedRows.includes("private endpoint url"), false);
  const failureTraces = core.listTrace({ missionId: mission.missionId }).filter(item =>
    item.eventType === "tool.invocation_failed" || item.eventType === "task.failed");
  assert.equal(JSON.stringify(failureTraces).includes("sensitive executor text"), false);
});

test("a parent yields for delegated work and resumes only after child Risk verification", async (t) => {
  const { core } = fixture(t);
  const { mission, task: parentTask } = missionAndTask(core);
  const trustedToolExecutors = createTrustedToolExecutors({
    core,
    webSearch: { search: async () => ({ results: [] }) },
  });
  const stepCounts = new Map();
  const modelCentre = {
    async generate(input) {
      const agentId = input.agentId;
      const count = (stepCounts.get(agentId) ?? 0) + 1;
      stepCounts.set(agentId, count);
      const userPrompt = input.messages.at(-1).content;
      const payload = JSON.parse(userPrompt.slice(userPrompt.indexOf("{")));

      if (agentId === "data-scout" && count === 1) {
        return {
          output: action("call_tool", {
            toolId: "agent.task.request",
            toolInput: {
              agentId: "quant-strategist",
              taskType: "finance_calculation",
              objective: "Calculate the hypothetical percentage change from 100 to 105.",
              taskInput: { operation: "percent_change", fromValue: 100, toValue: 105 },
            },
          }),
        };
      }
      if (agentId === "data-scout" && count === 2) {
        assert.equal(payload.delegatedChildren.length, 1);
        assert.equal(payload.delegatedChildren[0].status, "queued");
        assert.equal(payload.delegatedChildren[0].verificationStatus, "pending");
        return {
          output: action("complete", {
            resultSummary: "Delegated the calculation; waiting for its independent verification before completing this research task.",
          }),
        };
      }
      if (agentId === "data-scout" && count === 3) {
        assert.equal(payload.delegatedChildren.length, 1);
        assert.equal(payload.delegatedChildren[0].status, "completed");
        assert.equal(payload.delegatedChildren[0].verificationStatus, "passed");
        assert.equal(payload.delegatedChildren[0].verifiedArtifact.summary, "Completed the delegated deterministic percentage calculation.");
        assert.equal(payload.completedSteps.length, 1, "the original delegation action must be restored from the parent checkpoint");
        assert.equal(payload.task.parentTaskId, null);
        assert.equal(payload.resumeNote?.includes("resumed run") ?? payload.currentStep > 1, true);
        return {
          output: action("complete", {
            resultSummary: "Integrated Quant Strategist's independently verified 5% hypothetical calculation into the research result.",
          }),
        };
      }
      if (agentId === "quant-strategist" && count === 1) {
        assert.equal(payload.task.parentTaskId, parentTask.taskId);
        assert.equal(payload.task.requestedByAgentId, "data-scout");
        assert.equal(payload.inboxMessages.length, 1);
        assert.equal(payload.inboxMessages[0].messageType, "task_request");
        assert.equal(payload.inboxMessages[0].senderAgentId, "data-scout");
        assert.equal(payload.inboxMessages[0].payload.taskId, payload.task.taskId);
        return {
          output: action("call_tool", {
            toolId: "quant.decimal.calculate",
            toolInput: { operation: "percent_change", fromValue: 100, toValue: 105 },
          }),
        };
      }
      if (agentId === "quant-strategist" && count === 2) {
        return {
          output: action("complete", {
            resultSummary: "Completed the delegated deterministic percentage calculation.",
          }),
        };
      }
      throw new Error("Unexpected agent/model call: " + agentId + " #" + count);
    },
  };

  const dataRuntime = createAgentRuntime({ core, modelCentre, toolExecutors: trustedToolExecutors });
  const initialParentRun = await dataRuntime.runNext("data-scout");
  assert.equal(initialParentRun.status, "waiting_for_children");
  assert.equal(initialParentRun.taskId, parentTask.taskId);
  assert.deepEqual(initialParentRun.pendingChildTaskIds.length, 1);
  assert.ok(initialParentRun.checkpointId);
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parentTask.taskId).status, "waiting_children");
  assert.equal(core.claimNextTask("data-scout"), null, "yielded parent cannot be claimed before its child passes Risk review");

  const childRequest = core.getMission(mission.missionId).tasks.find(item => item.parentTaskId === parentTask.taskId);
  assert.ok(childRequest);
  const childTaskId = childRequest.taskId;

  const quantRuntime = createAgentRuntime({ core, modelCentre, toolExecutors: trustedToolExecutors });
  const childResult = await quantRuntime.runNext("quant-strategist");
  assert.equal(childResult.status, "completed");
  assert.equal(childResult.taskId, childTaskId);
  assert.equal(childResult.artifact.toolResults[0].toolId, "quant.decimal.calculate");
  assert.equal(childResult.artifact.toolResults[0].result.percentChange, 5);
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parentTask.taskId).status, "waiting_children",
    "completing a child does not resume its parent before Risk verification");

  const riskTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently verify the Quant child task before the delegated parent resumes.",
    input: { targetTaskId: childTaskId },
  });
  let riskModelCalls = 0;
  const riskRuntime = createAgentRuntime({
    core,
    modelCentre: {
      async generate() {
        riskModelCalls += 1;
        return {
          output: riskModelCalls === 1
            ? action("call_tool", {
                toolId: "risk.artifact.verify",
                toolInput: { targetTaskId: childTaskId },
              })
            : action("complete", { resultSummary: "Risk Auditor completed invocation-bound artifact verification." }),
        };
      },
    },
    toolExecutors: trustedToolExecutors,
  });
  const riskReview = await riskRuntime.runNext("risk-auditor");
  assert.equal(riskReview.status, "completed");
  assert.equal(riskReview.taskId, riskTask.taskId);
  const riskToolResult = riskReview.artifact.toolResults[0].result;
  assert.equal(riskToolResult.checks.taskCompleted, true);
  assert.equal(riskToolResult.checks.artifactHashMatchesTask, true);
  assert.equal(riskToolResult.checks.calculationHashesMatch, true);
  assert.equal(riskToolResult.verificationStatus, "passed");
  assert.ok(riskToolResult.verificationId);
  const verificationReceipt = core.listTaskVerificationReceipts({ taskId: childTaskId })[0];
  assert.ok(verificationReceipt);
  assert.equal(verificationReceipt.reviewerTaskId, riskTask.taskId);
  assert.equal(verificationReceipt.reviewerRunId, riskReview.runId);
  assert.equal(verificationReceipt.reviewerInvocationId, riskReview.artifact.toolResults[0].toolInvocationId);
  assert.match(verificationReceipt.reviewerOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(core.listToolInvocations({ taskId: riskTask.taskId })[0].status, "succeeded");
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === parentTask.taskId).status, "queued",
    "last successful invocation-bound child verification requeues its parent");

  const resumedParentRun = await dataRuntime.runNext("data-scout");
  assert.equal(resumedParentRun.status, "completed");
  assert.equal(resumedParentRun.taskId, parentTask.taskId);
  assert.equal(resumedParentRun.artifact.resumedFromCheckpoint, true);
  assert.equal(resumedParentRun.artifact.toolResults[0].toolId, "agent.task.request");
  assert.match(resumedParentRun.artifact.summary, /independently verified 5% hypothetical calculation/);
  assert.equal(stepCounts.get("data-scout"), 3, "the parent resumes after its two initial planning steps without replaying completed tools");

  const children = await trustedToolExecutors["agent.task.children.inspect"](
    {},
    { agentId: "data-scout", missionId: mission.missionId, missionObjective: mission.objective, taskId: parentTask.taskId },
  );
  assert.equal(children.result.childCount, 1);
  assert.equal(children.result.children[0].verificationStatus, "passed");
  assert.equal(children.result.children[0].verifiedArtifact.summary, "Completed the delegated deterministic percentage calculation.");
});

test("runtime exposes approved skills to specialists and records the skill used for each tool step", async (t) => {
  const { core } = fixture(t);
  const { mission, task } = missionAndTask(core);
  const candidate = core.proposeSkill({
    agentId: "data-scout",
    name: "Official-source discovery",
    version: "1.0.0",
    description: "Find public finance sources and retain source provenance.",
    toolIds: ["finance.public_search"],
  });
  const contractRuntime = createAgentRuntime({
    core,
    modelCentre: { generate: async () => ({ output: action("complete") }) },
    toolExecutors: { "finance.public_search": async () => ({ summary: "preflight fixture", result: {} }) },
  });
  const attestation = await contractRuntime.testSkill({ skillId: candidate.skillId });
  assert.equal(attestation.status, "passed");
  assert.equal(attestation.toolsInvoked, false);
  assert.equal(attestation.remoteCallsMade, false);
  core.reviewSkill({ skillId: candidate.skillId, status: "approved" });

  let modelCalls = 0;
  let executorCalled = false;
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      async generate(input) {
        modelCalls += 1;
        const prompt = input.messages.at(-1).content;
        const payload = JSON.parse(prompt.slice(prompt.indexOf("{")));
        assert.equal(payload.availableSkills.some(skill => skill.skillId === candidate.skillId), true);
        assert.deepEqual(payload.availableToolContracts.map(contract => contract.toolId), ["finance.public_search"]);
        assert.ok(payload.availableToolContracts.every(contract =>
          contract.executableAgentIds.includes("data-scout")
            && contract.ownerAgentIds.every(ownerAgentId => ownerAgentId === "data-scout")),
        "each specialist receives only its own executable tool contracts");
        if (modelCalls === 1) {
          return {
            output: action("call_tool", {
              toolId: "finance.public_search",
              skillId: candidate.skillId,
              toolInput: { query: "RBI official monetary policy release" },
            }),
          };
        }
        return { output: action("complete") };
      },
    },
    toolExecutors: {
      "finance.public_search": async () => {
        executorCalled = true;
        return {
          summary: "Found one unverified official-source search lead.",
          result: { resultCount: 1, evidenceStatus: "unverified_search_lead" },
          evidenceFactIds: [],
        };
      },
    },
  });

  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "completed");
  assert.equal(result.artifact.missionId, mission.missionId);
  assert.equal(result.artifact.toolResults[0].skillId, candidate.skillId);
  assert.equal(result.steps[0].skillId, candidate.skillId);
  assert.equal(executorCalled, true);
  assert.equal(core.listCheckpoints({ taskId: task.taskId })[0].state.toolResults[0].skillId, candidate.skillId);
});

test("runtime rejects a tool that is not part of the selected approved skill", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  const candidate = core.proposeSkill({
    agentId: "data-scout",
    name: "Original-source retrieval",
    description: "Retrieve a source page after a lead is supplied.",
    toolIds: ["finance.source_fetch"],
  });
  let executorCalled = false;
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      generate: async () => ({
        output: action("call_tool", {
          toolId: "finance.public_search",
          skillId: candidate.skillId,
          toolInput: { query: "RBI official monetary policy release" },
        }),
      }),
    },
    toolExecutors: {
      "finance.public_search": async () => {
        executorCalled = true;
        return { summary: "Must not run outside the selected skill.", result: {} };
      },
      "finance.source_fetch": async () => ({ summary: "Contract-test adapter fixture.", result: {} }),
    },
  });
  const attestation = await runtime.testSkill({ skillId: candidate.skillId });
  assert.equal(attestation.status, "passed");
  core.reviewSkill({ skillId: candidate.skillId, status: "approved" });

  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "skill_tool_not_in_skill");
  assert.equal(executorCalled, false);
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed");
});

test("runtime excludes registered tools without trusted adapters and fails closed if selected", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  const tool = core.registerTool({
    createdByAgentId: "commander",
    toolId: "finance.test.adapter_missing",
    name: "Adapter readiness test",
    description: "Test-only tool definition with no executor.",
    permissionKey: "finance.research",
    domain: "finance",
    version: "1.0.0",
    inputSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
  });
  core.setToolEnabled({ toolId: tool.toolId, enabled: true });
  core.bindTool({ agentId: "data-scout", toolId: tool.toolId, enabled: true });
  const candidate = core.proposeSkill({
    agentId: "data-scout",
    name: "Missing-adapter playbook",
    description: "Must remain unavailable until the trusted executor is registered.",
    toolIds: [tool.toolId],
  });
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      generate: async () => ({
        output: action("call_tool", {
          toolId: tool.toolId,
          toolInput: {},
        }),
      }),
    },
    toolExecutors: {},
  });
  assert.equal(runtime.listTools("data-scout").find(item => item.toolId === tool.toolId).executorAvailable, false);
  assert.equal(runtime.availableTools("data-scout").some(item => item.toolId === tool.toolId), false);
  assert.equal(runtime.availableSkills("data-scout").some(item => item.skillId === candidate.skillId), false,
    "the advertised executable-skill catalog must apply the same trusted-adapter gate as task planning");
  let executorCalled = false;
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "tool_not_enabled_for_agent");
  assert.equal(executorCalled, false,
    "an enabled registry row without a trusted executor is never offered to the model or executed");
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed");
  const preflight = await runtime.testSkill({ skillId: candidate.skillId });
  assert.equal(preflight.status, "failed");
  assert.equal(preflight.toolsInvoked, false);
  assert.equal(preflight.checks[0].executorAvailable, false);
  assert.equal(preflight.checks[0].passed, false);
  assert.equal(core.listExecutableSkills("data-scout").some(item => item.skillId === candidate.skillId), false);
  assert.throws(
    () => core.reviewSkill({ skillId: candidate.skillId, status: "approved" }),
    error => error.code === "skill_tests_required",
  );
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed",
    "registry preflight does not change task state after the failed no-adapter invocation");
});

test("an agent cannot select a tool outside its own enabled binding", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  let executorCalled = false;
  const runtime = createAgentRuntime({
    core,
    modelCentre: { generate: async () => ({ output: action("call_tool", { toolId: "quant.decimal.calculate", toolInput: { expression: "1+1" } }) }) },
    toolExecutors: { "quant.decimal.calculate": async () => { executorCalled = true; return { result: { value: 2 } }; } },
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "tool_not_enabled_for_agent");
  assert.equal(executorCalled, false);
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed");
});

test("runtime rejects tool inputs that violate the registered JSON schema before adapter execution", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  let executorCalled = false;
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      generate: async () => ({
        output: action("call_tool", {
          toolId: "finance.public_search",
          toolInput: { query: "", limit: 99, unregisteredField: "must be rejected" },
        }),
      }),
    },
    toolExecutors: {
      "finance.public_search": async () => {
        executorCalled = true;
        return { summary: "Should not execute.", result: {} };
      },
    },
  });

  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "invalid_tool_input");
  assert.equal(executorCalled, false);
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed");
});

test("runtime rechecks tool permission immediately before executing an already planned action", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  let executorCalled = false;
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      generate: async () => {
        const agent = core.listAgents().find(item => item.agentId === "data-scout");
        core.db.prepare("UPDATE agent_registry SET permissions_json=? WHERE agent_id='data-scout'")
          .run(JSON.stringify(agent.permissions.filter(permission => permission !== "finance.research")));
        return {
          output: action("call_tool", {
            toolId: "finance.public_search",
            toolInput: { query: "RBI monetary policy official release" },
          }),
        };
      },
    },
    toolExecutors: {
      "finance.public_search": async () => {
        executorCalled = true;
        return { summary: "Must not execute after permission revocation.", result: {} };
      },
    },
  });

  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "permission_denied");
  assert.equal(executorCalled, false);
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed");
});

test("a specialist can request Commander review without inventing a successful artifact", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  const runtime = createAgentRuntime({
    core,
    modelCentre: { generate: async () => ({ output: action("request_review", { actionSummary: "The supplied source evidence conflicts and needs human review." }) }) },
    toolExecutors: {},
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "needs_review");
  assert.ok(result.messageId);
  assert.equal(core.getMission(task.missionId).tasks[0].status, "blocked");
  assert.equal(core.getMission(task.missionId).status, "blocked");
  const message = core.listMessages("commander").find(item => item.messageId === result.messageId);
  assert.equal(message.messageType, "review_request");
  assert.equal(core.listArtifacts(task.missionId).length, 0);
});

test("recovered Node task blocks replay after a durable tool write without its step checkpoint", async (t) => {
  let clock = new Date("2026-12-29T12:00:00.000Z");
  const { core } = fixture(t, { now: () => new Date(clock), leaseMs: 100 });
  const { mission, task } = missionAndTask(core);
  const fact = core.recordEvidence({
    agentId: "data-scout",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Unverified official-source lead.",
    sourceLocation: "https://www.rbi.org.in/",
    retrievedAtUtc: "2026-12-29T11:59:00.000Z",
    ttlSeconds: 3600,
    content: "Official-source evidence retained for a crash-window test.",
  });

  let modelCalls = 0;
  const modelCentre = {
    async generate() {
      modelCalls += 1;
      return {
        modelName: "local-test-model",
        output: action("call_tool", {
          toolId: "finance.evidence.record",
          toolInput: { factId: fact.factId, note: "A private Data Scout note linked to this source." },
        }),
      };
    },
  };
  const trustedToolExecutors = createTrustedToolExecutors({ core });
  const originalSaveCheckpoint = core.saveCheckpoint.bind(core);
  const originalFailTask = core.failTask.bind(core);
  let interruptAfterToolReceipt = true;

  // Simulate process loss after the real trusted adapter writes a private
  // memory record and the invocation receipt is succeeded, but before the
  // runtime persists the matching after-step checkpoint.
  core.saveCheckpoint = (input = {}) => {
    if (interruptAfterToolReceipt && input.checkpointName === "after-step-1") {
      interruptAfterToolReceipt = false;
      throw new Error("simulated process loss after tool completion and before checkpoint");
    }
    return originalSaveCheckpoint(input);
  };
  core.failTask = () => {
    throw new Error("simulated SIGKILL: no failure transition could be persisted");
  };

  const firstRuntime = createAgentRuntime({
    core,
    modelCentre,
    toolExecutors: trustedToolExecutors,
  });
  const firstAttempt = await firstRuntime.runNext("data-scout");
  assert.equal(firstAttempt.status, "failed");
  assert.equal(modelCalls, 1);
  assert.equal(core.listMemory("data-scout").length, 1,
    "the trusted finance.evidence.record adapter has committed its private-memory side effect");
  assert.equal(core.listCheckpoints({ taskId: task.taskId }).length, 0);
  const completedBeforeCheckpoint = core.listToolInvocations({ taskId: task.taskId });
  assert.equal(completedBeforeCheckpoint.length, 1);
  assert.equal(completedBeforeCheckpoint[0].status, "succeeded");
  assert.match(completedBeforeCheckpoint[0].outputHash, /^sha256:[a-f0-9]{64}$/);

  // Restore the database methods to model a fresh process, then let the first
  // run's lease expire so the same logical task is claimed under a new run ID.
  core.saveCheckpoint = originalSaveCheckpoint;
  core.failTask = originalFailTask;
  clock = new Date(clock.getTime() + 500);

  modelCalls = 0;
  const resumedRuntime = createAgentRuntime({
    core,
    modelCentre,
    toolExecutors: trustedToolExecutors,
  });
  const resumed = await resumedRuntime.runNext("data-scout");

  assert.equal(resumed.status, "needs_review");
  assert.equal(resumed.reasonCode, "tool_invocation_reconciliation_required");
  assert.equal(resumed.taskId, task.taskId);
  assert.notEqual(resumed.runId, completedBeforeCheckpoint[0].runId);
  assert.equal(resumed.priorInvocationId, completedBeforeCheckpoint[0].invocationId);
  assert.equal(resumed.priorInvocationStatus, "succeeded");
  assert.equal(modelCalls, 0,
    "the fresh run must stop before model inference when a previous tool result has no checkpoint");
  assert.equal(core.listMemory("data-scout").length, 1,
    "the same trusted memory write must not be executed a second time");
  const invocations = core.listToolInvocations({ taskId: task.taskId });
  assert.equal(invocations.length, 1);
  assert.equal(invocations[0].status, "succeeded");
  assert.equal(core.getMission(mission.missionId).tasks.find(item => item.taskId === task.taskId).status, "blocked");
  const commanderReviews = core.listMessages("commander").filter(item =>
    item.messageType === "review_request"
      && item.payload?.reviewScope === "tool_invocation_reconciliation"
      && item.payload?.taskId === task.taskId);
  assert.equal(commanderReviews.length, 1,
    "Commander receives one durable inbox request in the same transaction as the task block");
  assert.equal(resumed.messageId, commanderReviews[0].messageId);
  assert.equal(commanderReviews[0].payload.stepNumber, 1);
  assert.equal(commanderReviews[0].payload.priorInvocationId, completedBeforeCheckpoint[0].invocationId);
  assert.equal(commanderReviews[0].payload.priorRunId, completedBeforeCheckpoint[0].runId);
  assert.equal(commanderReviews[0].payload.priorToolId, "finance.evidence.record");
  assert.equal(commanderReviews[0].payload.priorStatus, "succeeded");
  assert.ok(core.listTrace({ missionId: mission.missionId }).some(item =>
    item.eventType === "task.review_requested"
      && /no matching completed step checkpoint is available/i.test(item.summary)));
});

test("a resumed run receives the last task checkpoint and preserves earlier tool results", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-runtime-resume-"));
  let clock = new Date("2026-11-30T12:00:00.000Z");
  const core = createAgentOS({
    dbPath: join(dir, "agent-os.sqlite"), now: () => new Date(clock), leaseMs: 100,
  });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const { mission, task } = missionAndTask(core);
  const first = core.claimNextTask("data-scout");
  const priorInvocation = core.startToolInvocation({
    agentId: "data-scout",
    taskId: task.taskId,
    missionId: mission.missionId,
    runId: first.runId,
    toolId: "finance.public_search",
    stepNumber: 1,
    input: { query: "RBI policy repo rate official release" },
  });
  core.completeToolInvocation({
    invocationId: priorInvocation.invocationId,
    agentId: "data-scout",
    output: {
      summary: "One official-domain lead was located.",
      result: { sourceLead: "https://www.rbi.org.in/" },
      evidenceFactIds: [],
      calculationIds: [],
    },
  });
  core.saveCheckpoint({
    agentId: "data-scout", taskId: task.taskId, runId: first.runId,
    checkpointName: "after-source-discovery",
    state: {
      stepCount: 1,
      resumedFromCheckpoint: false,
      toolResults: [{
        stepNumber: 1, toolId: "finance.public_search",
        toolInvocationId: priorInvocation.invocationId,
        actionSummary: "A previous run found a source lead.",
        resultSummary: "One official-domain lead was located.",
        result: { sourceLead: "https://www.rbi.org.in/" },
        evidenceFactIds: [], completedAt: clock.toISOString(),
      }],
    },
  });
  clock = new Date(clock.getTime() + 500);
  const runtime = createAgentRuntime({
    core,
    modelCentre: { generate: async () => ({ modelName: "local-test-model", output: action("complete") }) },
    toolExecutors: {},
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "completed");
  assert.equal(result.artifact.resumedFromCheckpoint, true);
  assert.equal(result.artifact.toolResults.length, 1);
  assert.equal(result.artifact.toolResults[0].result.sourceLead, "https://www.rbi.org.in/");
  assert.equal(result.runId === first.runId, false);
  const runs = core.listRuns({ taskId: task.taskId });
  assert.ok(runs.some(item => item.status === "recovered"));
  assert.ok(runs.some(item => item.status === "completed"));
  const priorToolReceipts = core.listToolInvocations({ taskId: task.taskId });
  assert.equal(priorToolReceipts.length, 1);
  assert.equal(priorToolReceipts[0].invocationId, priorInvocation.invocationId);
  assert.equal(priorToolReceipts[0].status, "succeeded",
    "a prior invocation represented by a completed checkpoint must remain valid and must not trigger review");
  assert.ok(core.listTrace({ missionId: mission.missionId }).some(item => item.eventType === "task.lease_expired"));
});

test("agent runtime stops at the configured step budget instead of looping indefinitely", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  let generated = 0;
  const runtime = createAgentRuntime({
    core,
    modelCentre: { generate: async () => { generated++; return { output: action("call_tool", { toolId: "finance.public_search", toolInput: { query: "finance policy" } }) }; } },
    toolExecutors: { "finance.public_search": async () => ({ summary: "one bounded search", result: { count: 1 } }) },
    maxSteps: 1,
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "agent_step_budget_exhausted");
  assert.equal(generated, 1);
  assert.equal(core.getMission(task.missionId).tasks[0].status, "failed");
  assert.equal(core.listCheckpoints({ taskId: task.taskId }).length, 1);
});

test("idle specialist returns without claiming another agent's queue", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core, "quant-strategist");
  const runtime = createAgentRuntime({ core, modelCentre: { generate: async () => { throw new Error("must not run"); } } });
  const idle = await runtime.runNext("data-scout");
  assert.equal(idle.status, "idle");
  assert.equal(core.getMission(task.missionId).tasks[0].status, "queued");
});

test("real Model Centre assignment is required before an agent claims a queued task", async (t) => {
  const { core } = fixture(t);
  const { task } = missionAndTask(core);
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      listAssignments: () => [{ agentId: "data-scout", modelName: null, modelAvailable: false }],
      generate: async () => { throw new Error("must not call model"); },
    },
    toolExecutors: { "finance.public_search": async () => ({ summary: "not called", result: {} }) },
  });
  const result = await runtime.runNext("data-scout");
  assert.equal(result.status, "blocked");
  assert.equal(result.reasonCode, "model_assignment_required");
  assert.equal(core.getMission(task.missionId).tasks[0].status, "queued");
});

test("UX Intelligence receives only the registered tools and contracts for its assigned job family", async (t) => {
  const { core } = fixture(t);
  const promptPayloads = [];
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      listAssignments: () => [{
        agentId: "ux-intelligence", modelName: "local-test-model", modelAvailable: true,
      }],
      async generate(input) {
        const prompt = input.messages[1].content;
        promptPayloads.push(JSON.parse(prompt.slice(prompt.indexOf("{"))));
        return { output: action("request_review", { actionSummary: "The scoped tool context was inspected." }) };
      },
    },
    toolExecutors: {
      "news.source.triage": async () => ({ summary: "news fixture", result: {}, evidenceFactIds: [] }),
      "ux.observation.review": async () => ({ summary: "ux fixture", result: {}, evidenceFactIds: [] }),
      "agent.task.request": async () => ({ summary: "delegation fixture", result: {}, evidenceFactIds: [] }),
      "agent.task.children.inspect": async () => ({ summary: "child inspection fixture", result: {}, evidenceFactIds: [] }),
    },
  });

  const newsMission = core.createMission({ objective: "Triage the supplied financial news capture." });
  core.enqueueTask({
    missionId: newsMission.missionId, agentId: "ux-intelligence",
    taskType: "news_research", objective: "Triage the owner-supplied news capture.",
  });
  const newsRun = await runtime.runNext("ux-intelligence");
  assert.equal(newsRun.status, "needs_review");

  const uxMission = core.createMission({ objective: "Review the supplied mobile UX observation." });
  core.enqueueTask({
    missionId: uxMission.missionId, agentId: "ux-intelligence",
    taskType: "ux_audit", objective: "Review the owner-supplied mobile accessibility observation.",
  });
  const uxRun = await runtime.runNext("ux-intelligence");
  assert.equal(uxRun.status, "needs_review");

  assert.deepEqual(
    promptPayloads[0].availableTools.map(item => item.toolId).sort(),
    ["agent.task.children.inspect", "agent.task.request", "news.source.triage"],
  );
  assert.deepEqual(
    promptPayloads[0].availableToolContracts.map(item => item.toolId).sort(),
    ["agent.task.children.inspect", "agent.task.request", "news.source.triage"],
  );
  assert.deepEqual(
    promptPayloads[1].availableTools.map(item => item.toolId).sort(),
    ["agent.task.children.inspect", "agent.task.request", "ux.observation.review"],
  );
  assert.deepEqual(
    promptPayloads[1].availableToolContracts.map(item => item.toolId).sort(),
    ["agent.task.children.inspect", "agent.task.request", "ux.observation.review"],
  );
});

test("Node Agent Runtime blocks a role-mismatched task before model inference", async (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({ objective: "Exercise a role-to-work-unit accountability mismatch." });
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "A legacy queued task is being checked again at the local execution boundary.",
    input: { targetTaskId: "not-a-real-risk-target" },
  });
  // Simulate an old/corrupted persisted row. The queue now refuses this mismatch
  // at intake, so the worker test deliberately exercises its independent guard.
  core.db.prepare("UPDATE agent_tasks SET task_type='risk_review' WHERE task_id=?").run(task.taskId);
  let modelCalls = 0;
  const runtime = createAgentRuntime({
    core,
    modelCentre: {
      listAssignments: () => [{ agentId: "data-scout", modelName: "local-test-model", modelAvailable: true }],
      async generate() {
        modelCalls += 1;
        return { output: action("request_review") };
      },
    },
    toolExecutors: {},
  });
  const result = await runtime.runTask("data-scout", task.taskId);
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "business_capability_assignment_denied");
  assert.equal(modelCalls, 0, "The mismatched task must be blocked before the model is called.");
  assert.equal(core.getTask(task.taskId).status, "failed");
  assert.equal(core.listToolInvocations({ taskId: task.taskId }).length, 0);
});
