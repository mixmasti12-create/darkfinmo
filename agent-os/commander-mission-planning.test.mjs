import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createAgentRuntime } from "./runtime.mjs";
import { createTrustedToolExecutors } from "./tool-adapters.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-commander-employee-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return { core, dir };
}

function parseRuntimePayload(input) {
  const prompt = input.messages.at(-1)?.content ?? "";
  const start = prompt.indexOf("{");
  if (start < 0) throw new Error("Runtime did not provide its structured task payload.");
  return JSON.parse(prompt.slice(start));
}

function action(decision, fields = {}) {
  return {
    decision,
    actionSummary: fields.actionSummary ?? "Complete the next bounded Commander responsibility.",
    toolId: fields.toolId ?? "",
    toolInput: fields.toolInput ?? {},
    resultSummary: fields.resultSummary ?? (decision === "complete" ? "The assigned management work is complete." : ""),
    evidenceFactIds: fields.evidenceFactIds ?? [],
  };
}

test("Commander executes mission planning, assigns exact specialist work, and produces an independently Risk-reviewed deliverable", async (t) => {
  const { core } = fixture(t);
  const mission = core.createMission({
    objective: "Research official central-bank and market information for a finance-only briefing.",
  });
  const commanderTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: mission.missionId,
    agentId: "commander",
    taskType: "mission_planning",
    complexity: "standard",
    objective: "Inspect this finance mission, identify a bounded research dependency and assign it to Data Scout.",
    input: { targetMissionId: mission.missionId, requestedSpecialist: "data-scout" },
  });

  const calls = [];
  const modelCentre = {
    listAssignments: () => [
      { agentId: "commander", modelName: "local-commander-test", modelAvailable: true },
      { agentId: "risk-auditor", modelName: "local-risk-test", modelAvailable: true },
    ],
    async generate(input) {
      const payload = parseRuntimePayload(input);
      calls.push({ agentId: input.agentId, step: payload.currentStep, taskId: payload.task?.taskId });
      if (input.agentId === "commander") {
        if (payload.currentStep === 1) {
          return { output: action("call_tool", {
            actionSummary: "Inspect the current finance mission and its existing task/evidence state.",
            toolId: "commander.mission.inspect",
            toolInput: { missionId: mission.missionId },
          }) };
        }
        if (payload.currentStep === 2) {
          return { output: action("call_tool", {
            actionSummary: "Assign the source-research dependency to Data Scout under the inspected mission.",
            toolId: "commander.assign.specialist",
            toolInput: {
              agentId: "data-scout",
              missionId: mission.missionId,
              taskType: "finance_research",
              objective: "Collect timestamped official central-bank source leads for the Commander briefing.",
              priority: 3,
              taskInput: { query: "official central-bank policy publication", sourceClass: "primary_source" },
            },
          }) };
        }
        return { output: action("complete", {
          actionSummary: "Completed the finance mission plan and specialist assignment.",
          resultSummary: "Commander inspected the mission and assigned one bounded Data Scout finance-research task. The child task remains queued for its own permitted execution and independent review.",
        }) };
      }

      if (input.agentId === "risk-auditor") {
        if (payload.currentStep === 1) {
          return { output: action("call_tool", {
            actionSummary: "Independently verify the completed Commander planning artifact and its exact execution receipts.",
            toolId: "risk.artifact.verify",
            toolInput: { targetTaskId: commanderTask.taskId },
          }) };
        }
        return { output: action("complete", {
          actionSummary: "Completed the separate Risk review of the Commander deliverable.",
          resultSummary: "Risk reviewed the exact Commander task artifact, tool invocation lineage and stored mission evidence/calculation references.",
        }) };
      }
      throw new Error("Unexpected model role: " + input.agentId);
    },
  };

  const trustedToolExecutors = createTrustedToolExecutors({
    core,
    webSearch: { search: async () => ({ results: [] }) },
  });
  const runtime = createAgentRuntime({ core, modelCentre, toolExecutors: trustedToolExecutors });

  const commanderResult = await runtime.runTask("commander", commanderTask.taskId);
  assert.equal(commanderResult.status, "completed");
  assert.equal(commanderResult.taskId, commanderTask.taskId);
  assert.equal(commanderResult.artifact.agentId, "commander");
  assert.equal(commanderResult.artifact.agentRole, "orchestrator");
  assert.deepEqual(
    commanderResult.artifact.toolResults.map(item => item.toolId),
    ["commander.mission.inspect", "commander.assign.specialist"],
  );
  assert.equal(core.getTask(commanderTask.taskId).verificationStatus, "pending");

  const assignedTasks = core.getMission(mission.missionId).tasks.filter(item => item.agentId === "data-scout");
  assert.equal(assignedTasks.length, 1);
  assert.equal(assignedTasks[0].status, "queued");
  assert.equal(assignedTasks[0].taskType, "finance_research");
  assert.equal(assignedTasks[0].input.query, "official central-bank policy publication");

  const commanderInvocations = core.listToolInvocations({ taskId: commanderTask.taskId, limit: 10 });
  assert.equal(commanderInvocations.length, 2);
  assert.ok(commanderInvocations.every(item => item.status === "succeeded"));
  assert.deepEqual(
    commanderInvocations.map(item => item.toolId),
    ["commander.mission.inspect", "commander.assign.specialist"],
  );
  assert.ok(commanderInvocations.every(item => /^sha256:[a-f0-9]{64}$/.test(item.inputHash)));
  assert.ok(commanderInvocations.every(item => /^sha256:[a-f0-9]{64}$/.test(item.outputHash)));
  assert.equal(core.listCheckpoints({ taskId: commanderTask.taskId }).length, 2);

  const riskTask = core.enqueueTask({
    requestedByAgentId: "commander",
    missionId: mission.missionId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    objective: "Independently review the completed Commander mission-planning artifact.",
    input: { targetTaskId: commanderTask.taskId },
  });
  const riskResult = await runtime.runTask("risk-auditor", riskTask.taskId);
  assert.equal(riskResult.status, "completed");
  assert.equal(core.getTask(commanderTask.taskId).verificationStatus, "passed");

  const riskInvocations = core.listToolInvocations({ taskId: riskTask.taskId, limit: 10 });
  assert.equal(riskInvocations.length, 1);
  assert.equal(riskInvocations[0].toolId, "risk.artifact.verify");
  assert.equal(riskInvocations[0].status, "succeeded");
  const riskArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === riskTask.taskId);
  assert.equal(riskArtifact.content.toolResults[0].toolInvocationId, riskInvocations[0].invocationId);

  const receipt = core.listTaskVerificationReceipts({ missionId: mission.missionId, limit: 10 })
    .find(item => item.targetTaskId === commanderTask.taskId);
  assert.ok(receipt);
  assert.equal(receipt.reviewerAgentId, "risk-auditor");
  assert.equal(receipt.reviewerInvocationId, riskInvocations[0].invocationId);
  assert.equal(receipt.passed, true);
  assert.equal(core.getTask(assignedTasks[0].taskId).status, "queued",
    "Commander assignment must not silently execute the specialist's work.");
  assert.deepEqual(calls.map(item => item.agentId), ["commander", "commander", "commander", "risk-auditor", "risk-auditor"]);
});
