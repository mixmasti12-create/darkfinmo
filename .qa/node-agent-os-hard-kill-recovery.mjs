import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createAgentOS } from "../agent-os/core.mjs";
import { createAgentRuntime } from "../agent-os/runtime.mjs";
import { createTrustedToolExecutors } from "../agent-os/tool-adapters.mjs";

const LEASE_MS = 1_500;
const FINANCE_QUERY = "RBI official monetary policy publication process recovery qualification";
const FINANCE_SOURCE_URL = "https://www.rbi.org.in/";

function action(decision, values = {}) {
  return {
    decision,
    actionSummary: values.actionSummary ?? "Perform the next bounded recovery-test action.",
    toolId: values.toolId ?? "",
    toolInput: values.toolInput ?? {},
    resultSummary: values.resultSummary ?? "",
    evidenceFactIds: values.evidenceFactIds ?? [],
  };
}

function parsePayload(messages) {
  const raw = messages.at(-1)?.content;
  const marker = "Choose the next action based on this structured mission context:\n";
  assert.equal(typeof raw, "string");
  assert.ok(raw.startsWith(marker));
  return JSON.parse(raw.slice(marker.length));
}

async function runInterruptedWorker(dbPath, taskId) {
  const core = createAgentOS({ dbPath, leaseMs: LEASE_MS });
  let searchCount = 0;
  let modelCalls = 0;

  const trustedToolExecutors = createTrustedToolExecutors({
    core,
    webSearch: {
      async search(query) {
        searchCount += 1;
        assert.equal(query, FINANCE_QUERY);
        const retrievedAt = new Date().toISOString();
        return {
          provider: "deterministic-process-recovery-fixture",
          searchNode: "fixed-acceptance-input",
          searchStrategy: "fixed_test_lead",
          retrievedAt,
          searchSourceCount: 1,
          searchSources: [{
            name: "Fixed process-recovery source lead",
            type: "acceptance_fixture",
            status: "ok",
            resultCount: 1,
          }],
          results: [{
            title: "Reserve Bank of India — official home page",
            url: FINANCE_SOURCE_URL,
            snippet: "Fixed recovery-test source lead. It is not a claim of current policy.",
            engine: "fixed_acceptance_input",
            publishedDate: null,
            publicationDateStatus: "not_provided",
            retrievedAt,
          }],
        };
      },
    },
  });

  const modelCentre = {
    listAssignments() {
      return [{
        agentId: "data-scout",
        modelName: "test-only-process-interruption-model",
        modelAvailable: true,
      }];
    },
    async generate(request) {
      modelCalls += 1;
      const payload = parsePayload(request.messages);
      assert.equal(request.agentId, "data-scout");
      assert.equal(payload.task?.taskId, taskId);

      if (modelCalls === 1) {
        assert.equal(payload.currentStep, 1);
        return {
          modelName: "test-only-process-interruption-model",
          output: action("call_tool", {
            actionSummary: "Write one bounded search result and its evidence reference to the durable Node Agent OS ledger.",
            toolId: "finance.public_search",
            toolInput: { query: FINANCE_QUERY, limit: 1 },
          }),
        };
      }

      if (modelCalls === 2) {
        assert.equal(payload.currentStep, 2);
        assert.equal(payload.completedSteps.length, 1,
          "The first tool result must be checkpointed before step two is requested.");
        assert.ok(payload.completedSteps[0].evidenceFactIds.length >= 1);
        process.send?.({
          type: "checkpoint_saved_worker_ready_for_kill",
          taskId,
          completedSteps: payload.completedSteps.length,
          evidenceFactIds: payload.completedSteps[0].evidenceFactIds,
          searchCount,
        });
        // Deliberately never resolve: the parent sends SIGKILL after receiving
        // this message, simulating abrupt process loss while the next model
        // operation is active and the task lease remains outstanding.
        return await new Promise(() => {});
      }

      throw new Error("Unexpected model call after interruption checkpoint.");
    },
  };

  const runtime = createAgentRuntime({
    core,
    modelCentre,
    toolExecutors: trustedToolExecutors,
    maxSteps: 5,
  });

  try {
    await runtime.runTask("data-scout", taskId);
    process.send?.({ type: "unexpected_worker_completion", taskId, modelCalls, searchCount });
  } finally {
    core.close();
  }
}

async function waitForWorkerReady(child, timeoutMs = 15_000) {
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Interrupted worker did not persist its first checkpoint before timeout."));
    }, timeoutMs);
    const onMessage = (message) => {
      if (message?.type === "checkpoint_saved_worker_ready_for_kill") {
        clearTimeout(timer);
        child.off("exit", onExit);
        resolve(message);
      } else if (message?.type === "unexpected_worker_completion") {
        clearTimeout(timer);
        child.off("exit", onExit);
        reject(new Error("Worker unexpectedly completed instead of remaining active after checkpoint."));
      }
    };
    const onExit = (code, signal) => {
      clearTimeout(timer);
      child.off("message", onMessage);
      reject(new Error("Worker exited before checkpoint-ready message: " + JSON.stringify({ code, signal })));
    };
    child.on("message", onMessage);
    child.once("exit", onExit);
    child.once("error", error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function runController() {
  const tempDir = mkdtempSync(join(tmpdir(), "darkfinmo-hard-kill-recovery-"));
  const dbPath = join(tempDir, "agent-os.sqlite");
  let core = createAgentOS({ dbPath, leaseMs: LEASE_MS });
  let child = null;

  try {
    const mission = core.createMission({
      createdByAgentId: "commander",
      objective: "Finance-only source discovery with durable recovery after abrupt process interruption.",
      priority: 3,
    });
    const task = core.enqueueTask({
      missionId: mission.missionId,
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Record one bounded official-domain search lead, then resume and complete from its persisted checkpoint after process interruption.",
      input: { query: FINANCE_QUERY, limit: 1 },
    });
    core.close();
    core = null;

    child = fork(fileURLToPath(import.meta.url), ["--worker", dbPath, task.taskId], {
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      execArgv: [],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", chunk => { stdout += chunk.toString(); });
    child.stderr?.on("data", chunk => { stderr += chunk.toString(); });

    const ready = await waitForWorkerReady(child);
    assert.equal(ready.taskId, task.taskId);
    assert.equal(ready.completedSteps, 1);
    assert.equal(ready.searchCount, 1);
    assert.ok(Array.isArray(ready.evidenceFactIds) && ready.evidenceFactIds.length >= 1);

    const killed = child.kill("SIGKILL");
    assert.equal(killed, true, "Parent must abruptly terminate the active worker process.");
    const exit = await new Promise((resolve, reject) => {
      child.once("exit", (code, signal) => resolve({ code, signal }));
      child.once("error", reject);
    });
    assert.equal(exit.signal, "SIGKILL",
      "The test must observe an actual OS process kill, not a graceful runtime shutdown.");

    // Allow the durable task lease to expire before a fresh process claims it.
    await new Promise(resolve => setTimeout(resolve, LEASE_MS + 250));

    core = createAgentOS({ dbPath, leaseMs: LEASE_MS });
    const interruptedMission = core.getMission(mission.missionId);
    assert.ok(interruptedMission);
    const taskBeforeRecovery = interruptedMission.tasks.find(item => item.taskId === task.taskId);
    assert.equal(taskBeforeRecovery.status, "running");
    assert.ok(Date.parse(taskBeforeRecovery.leaseUntil) <= Date.now());

    const checkpointBeforeRecovery = core.listCheckpoints({ taskId: task.taskId, limit: 20 });
    assert.equal(checkpointBeforeRecovery.length, 1);
    assert.equal(checkpointBeforeRecovery[0].phase, "completed");
    assert.equal(checkpointBeforeRecovery[0].state.stepCount, 1);
    assert.equal(checkpointBeforeRecovery[0].state.toolResults.length, 1);
    const persistedFactIds = checkpointBeforeRecovery[0].state.toolResults[0].evidenceFactIds;
    assert.deepEqual(persistedFactIds, ready.evidenceFactIds);

    const sourceEvidence = core.listEvidence(mission.missionId, 20).filter(item =>
      item.recordedByAgentId === "data-scout" && item.sourceLocation === FINANCE_SOURCE_URL);
    assert.equal(sourceEvidence.length, 1);
    assert.ok(persistedFactIds.includes(sourceEvidence[0].factId));

    const runtime = createAgentRuntime({
      core,
      modelCentre: {
        listAssignments() {
          return [{
            agentId: "data-scout",
            modelName: "test-only-resume-model",
            modelAvailable: true,
          }];
        },
        async generate(request) {
          const payload = parsePayload(request.messages);
          assert.equal(payload.agent.agentId, "data-scout");
          assert.equal(payload.task.taskId, task.taskId);
          assert.equal(payload.resumeNote.startsWith("This is a resumed run."), true);
          assert.equal(payload.currentStep, 2);
          assert.equal(payload.completedSteps.length, 1);
          assert.ok(payload.completedSteps[0].evidenceFactIds.includes(sourceEvidence[0].factId));
          return {
            modelName: "test-only-resume-model",
            output: action("complete", {
              actionSummary: "Resumed from the verified first-step checkpoint without repeating the completed search.",
              resultSummary: "The search result and evidence identifier were restored from the durable checkpoint after an abrupt process kill. This proves task recovery and step deduplication, not live search or model quality.",
              evidenceFactIds: [sourceEvidence[0].factId],
            }),
          };
        },
      },
      toolExecutors: {},
      maxSteps: 5,
    });

    const recoveredResult = await runtime.runNext("data-scout");
    assert.equal(recoveredResult.status, "completed",
      "Fresh Node process must resume and complete the task: " + JSON.stringify(recoveredResult));
    assert.equal(recoveredResult.taskId, task.taskId);
    assert.equal(recoveredResult.artifact.resumedFromCheckpoint, true);
    assert.equal(recoveredResult.artifact.toolResults.length, 1);
    assert.equal(recoveredResult.artifact.toolResults[0].toolId, "finance.public_search");
    assert.deepEqual(recoveredResult.artifact.evidenceFactIds, [sourceEvidence[0].factId]);
    assert.equal(core.listEvidence(mission.missionId, 20).filter(item =>
      item.recordedByAgentId === "data-scout" && item.sourceLocation === FINANCE_SOURCE_URL).length, 1,
    "Resumption must not repeat the already completed search step.");

    const invocations = core.listToolInvocations({ taskId: task.taskId, agentId: "data-scout", limit: 20 });
    assert.equal(invocations.length, 1);
    assert.equal(invocations[0].toolId, "finance.public_search");
    assert.equal(invocations[0].status, "succeeded");

    const runs = core.listRuns({ taskId: task.taskId, limit: 20 });
    assert.equal(runs.length, 2);
    assert.ok(runs.some(item => item.status === "recovered"));
    assert.ok(runs.some(item => item.status === "completed"));
    const finalTask = core.getMission(mission.missionId).tasks.find(item => item.taskId === task.taskId);
    assert.equal(finalTask.status, "completed");
    assert.equal(finalTask.verificationStatus, "pending",
      "Process recovery is not a substitute for a separate Risk review.");

    console.log("PASS: Parent launched a separate Node Data Scout process, observed its completed search-tool checkpoint, killed that process with SIGKILL while the next model step was active, waited for lease expiry, started a fresh Node runtime over the same SQLite database, and verified checkpoint-based completion without duplicating the search, evidence record or tool invocation. The search and model adapters were deterministic fixtures; no live external fetch, claim-truth assessment, Risk review or financial transaction was performed.");
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      try { child.kill("SIGKILL"); } catch {}
    }
    try { core?.close(); } catch {}
    rmSync(tempDir, { recursive: true, force: true });
    if (stdoutError(stdout) || stdoutError(stderr)) {
      // Captured diagnostics are intentionally not printed unless a failure
      // occurs; the thrown assertion carries the precise failed condition.
    }
  }
}

function stdoutError(value) {
  return typeof value === "string" && /Error:|AssertionError|ERR_/.test(value);
}

if (process.argv[2] === "--worker") {
  const [, , , dbPath, taskId] = process.argv;
  await runInterruptedWorker(dbPath, taskId);
} else {
  await runController();
}
