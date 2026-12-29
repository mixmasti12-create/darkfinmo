import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import {
  closeSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const TASK_ID = "task-risk-auditor-os-kill";
const TRACE_ID = "trace-risk-auditor-os-kill";
const RUN_ONE = "run-risk-auditor-os-kill-1";
const RUN_TWO = "run-risk-auditor-os-kill-2";
const scriptPath = fileURLToPath(import.meta.url);

function readJson(filePath, fallback) {
  return existsSync(filePath) ? JSON.parse(readFileSync(filePath, "utf8")) : fallback;
}

function writeJsonAtomic(filePath, value) {
  const directory = path.dirname(filePath);
  mkdirSync(directory, { recursive: true });
  const temporaryPath = filePath + "." + process.pid + ".tmp";
  const descriptor = openSync(temporaryPath, "w", 0o600);
  try {
    writeFileSync(descriptor, JSON.stringify(value));
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  renameSync(temporaryPath, filePath);
  const directoryDescriptor = openSync(directory, "r");
  try { fsyncSync(directoryDescriptor); } finally { closeSync(directoryDescriptor); }
}

function startWorker(mode, directory) {
  return spawn(process.execPath, ["--experimental-strip-types", scriptPath, "--worker", mode], {
    env: {
      ...process.env,
      DARKFINMO_RISK_KILL_STATE_PATH: path.join(directory, "entity-core-state.json"),
      DARKFINMO_RISK_KILL_PUBLISH_PATH: path.join(directory, "published-reports.json"),
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
}

function waitForMessage(child, expectedType, timeoutMs = 45_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error("Timed out waiting for " + expectedType)); }, timeoutMs);
    const onMessage = (message) => {
      if (message?.type === "worker-error") {
        cleanup();
        reject(new Error("Risk Auditor worker failed: " + message.error));
      } else if (message?.type === expectedType) {
        cleanup();
        resolve(message.payload);
      }
    };
    const onExit = (code, signal) => {
      cleanup();
      reject(new Error("Worker exited before " + expectedType + " (code=" + code + ", signal=" + signal + ")."));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };
    child.on("message", onMessage);
    child.on("exit", onExit);
  });
}

function waitForExit(child, timeoutMs = 20_000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error("Worker did not exit")); }, timeoutMs);
    const onExit = (code, signal) => { cleanup(); resolve({ code, signal }); };
    const cleanup = () => { clearTimeout(timer); child.off("exit", onExit); };
    child.on("exit", onExit);
  });
}

async function killWithSigkill(child) {
  assert.ok(Number.isInteger(child.pid));
  if (child.exitCode === null && child.signalCode === null) process.kill(child.pid, "SIGKILL");
  const exited = await waitForExit(child);
  assert.equal(exited.signal, "SIGKILL");
}

async function runWorker(mode) {
  const statePath = process.env.DARKFINMO_RISK_KILL_STATE_PATH;
  const publishPath = process.env.DARKFINMO_RISK_KILL_PUBLISH_PATH;
  if (!statePath || !publishPath) throw new Error("Persistent process-test paths are required.");

  const [
    { createInitialEntityState },
    { createEntityCoreAgentCapabilityExecutors },
    { assessEntityCoreQuantSourceCandidates },
    { assessEntityCoreSourceDiversity },
  ] = await Promise.all([
    import("../src/autonomous-entity-core.ts"),
    import("../src/entity-core-agent-dispatch.mjs"),
    import("../src/entity-core-quant-source-candidates.mjs"),
    import("../src/entity-core-source-diversity.mjs"),
  ]);

  const loadState = async () => readJson(statePath, createInitialEntityState());
  const saveState = async (state) => {
    writeJsonAtomic(statePath, state);
    return { supported: true, backend: "fsync-file-test-adapter" };
  };
  const runId = mode === "prepare" ? RUN_ONE : RUN_TWO;
  const now = () => new Date().toISOString();
  const sources = [{
    sourceRef: "S1",
    title: "Synthetic issuer annual-results release",
    url: "https://investor.example.test/annual-results",
    snippet: "Synthetic public source lead for the Risk recovery acceptance test.",
    engine: "Synthetic test adapter",
    publishedDate: "2026-12-28T00:00:00.000Z",
    publicationDateStatus: "available",
    retrievedAt: now(),
    pageStatus: "search-snippet-only",
    pageRetrievedAt: null,
    pageExcerpt: null,
    pageExcerptSha256: null,
  }];
  const contracts = {
    "data-scout": [{
      executorId: "entity-core-finance-news",
      permissionKeys: ["entity.research.read", "entity.evidence.record", "entity.workspace.read", "entity.workspace.write"],
    }],
    "risk-auditor": [{
      executorId: "entity-core-finance-news-risk-audit",
      permissionKeys: ["entity.evidence.review", "entity.risk.veto", "entity.workspace.read", "entity.workspace.write"],
    }],
    commander: [{
      executorId: "entity-core-finance-news-publish",
      permissionKeys: ["entity.task.coordinate", "entity.task.synthesize", "entity.workspace.read", "entity.workspace.write"],
    }],
  };

  const capabilityExecutors = {
    "entity-core-finance-news": async ({ task, step }) => {
      assert.equal(task.executionRunId, runId);
      assert.equal(step.stepId, "collect-finance-evidence");
      return {
        taskDisposition: "completed",
        summary: "Data Scout retained one synthetic, timestamped public source lead.",
        evidenceRefs: ["synthetic-source-evidence-1"],
        sources,
      };
    },

    "entity-core-finance-news-risk-audit": async ({ task, step, priorOutputs }) => {
      assert.equal(task.taskId, TASK_ID);
      assert.equal(task.traceId, TRACE_ID);
      assert.equal(task.executionRunId, runId);
      assert.equal(step.stepId, "audit-finance-evidence");
      const scout = priorOutputs.find((item) => item?.stepId === "collect-finance-evidence" && item?.agentId === "data-scout");
      assert.ok(scout?.output?.entityCoreToolInvocation?.invocationId,
        "Risk must receive the exact successful Data Scout tool receipt.");

      // These are the deterministic Risk review functions invoked by the
      // Finance & News Risk capability in Entity Core's chat runtime.
      const [candidateReview, sourceDiversity] = await Promise.all([
        assessEntityCoreQuantSourceCandidates(scout.output.sources),
        Promise.resolve(assessEntityCoreSourceDiversity(scout.output.sources)),
      ]);
      assert.equal(sourceDiversity.sourceCount, 1);
      assert.ok(["not_available", "passed", "ambiguous", "invalid_capture"].includes(candidateReview.status));

      if (mode === "prepare") {
        const state = await loadState();
        const checkpoint = (state.agentCheckpoints ?? []).find((item) =>
          item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
          && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_ONE);
        const invocation = (state.executionToolInvocations ?? []).find((item) =>
          item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
          && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_ONE);
        process.send?.({
          type: "risk-review-active",
          payload: {
            taskId: task.taskId,
            traceId: task.traceId,
            executionRunId: task.executionRunId,
            stepId: step.stepId,
            riskCheckpointPhase: checkpoint?.phase ?? null,
            riskInvocationStatus: invocation?.status ?? null,
            candidateReviewStatus: candidateReview.status,
            reviewedSourceCount: sourceDiversity.sourceCount,
          },
        });
        // Hold inside the actual Risk capability handler after both review
        // routines ran and before its result/verification can be committed.
        await new Promise(() => {});
      }

      return {
        taskDisposition: "completed",
        summary: "Risk Auditor completed the Finance & News source-provenance review.",
        evidenceRefs: [...scout.output.evidenceRefs],
        quantSourceCandidateReview: candidateReview,
        sourceDiversity,
        sourceClaimsIndependentlyVerified: false,
      };
    },

    "entity-core-finance-news-publish": async ({ task, step, priorOutputs }) => {
      assert.equal(task.executionRunId, runId);
      assert.equal(step.stepId, "publish-finance-report");
      const riskOutput = priorOutputs.find((item) => item?.stepId === "audit-finance-evidence" && item?.agentId === "risk-auditor");
      assert.equal(riskOutput?.output?.taskDisposition, "completed");
      assert.equal(riskOutput?.output?.sourceProvenanceStatus, "passed");
      const state = await loadState();
      const verification = (state.executionVerifications ?? []).find((item) =>
        item.taskId === TASK_ID && item.traceId === TRACE_ID && item.executionRunId === runId
        && item.reviewerAgentId === "risk-auditor" && item.reviewedAgentId === "data-scout"
        && item.reviewedStepId === "collect-finance-evidence" && item.reviewerStepId === "audit-finance-evidence"
        && item.reviewScope === "source-provenance" && item.verificationStatus === "passed");
      assert.ok(verification, "Commander requires the exact passing Risk receipt to be durable before publication.");
      assert.equal(verification.claimsIndependentlyVerified, false);
      const invocations = state.executionToolInvocations ?? [];
      const scoutInvocation = invocations.find((item) => item.invocationId === verification.reviewedToolInvocationId);
      const riskInvocation = invocations.find((item) => item.invocationId === verification.reviewerToolInvocationId);
      assert.equal(scoutInvocation?.status, "succeeded");
      assert.equal(scoutInvocation?.executionRunId, runId);
      assert.equal(riskInvocation?.status, "succeeded");
      assert.equal(riskInvocation?.executionRunId, runId);

      const published = readJson(publishPath, []);
      published.push({
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: runId,
        verificationId: verification.verificationId,
        dataScoutInvocationId: verification.reviewedToolInvocationId,
        riskInvocationId: verification.reviewerToolInvocationId,
        publishedAt: now(),
      });
      writeJsonAtomic(publishPath, published);
      return {
        taskDisposition: "completed",
        summary: "Commander published only after the exact Risk verification was persisted.",
        evidenceRefs: ["synthetic-source-evidence-1"],
      };
    },
  };

  const plan = {
    version: 1,
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    approvalGate: "user-action",
    selectedAgentIds: ["commander", "data-scout", "risk-auditor"],
    steps: [
      {
        stepId: "collect-finance-evidence",
        instruction: "Collect timestamped Finance & News source leads.",
        expectedOutcome: "A bounded source manifest with a tool receipt.",
        agentId: "data-scout",
        executorId: "entity-core-finance-news",
        dependsOn: [],
      },
      {
        stepId: "audit-finance-evidence",
        instruction: "Risk Auditor reviews the exact Data Scout output and records a source-provenance receipt.",
        expectedOutcome: "A persisted independent source-provenance review.",
        agentId: "risk-auditor",
        executorId: "entity-core-finance-news-risk-audit",
        dependsOn: ["collect-finance-evidence"],
      },
      {
        stepId: "publish-finance-report",
        instruction: "Commander publishes only after the exact Risk receipt is persisted.",
        expectedOutcome: "A published report after Risk approval.",
        agentId: "commander",
        executorId: "entity-core-finance-news-publish",
        dependsOn: ["audit-finance-evidence"],
      },
    ],
  };

  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: plan,
    capabilityExecutors,
    loadState,
    saveState,
    getCurrentAccountId: async () => ACCOUNT_ID,
    authorize: async () => true,
    loadSkills: async ({ agentId }) => [{
      agentId,
      skillId: "finance-news.direct-research",
      requiredToolContracts: (contracts[agentId] ?? []).map((item) => ({
        ...item,
        contractId: "entity-core:" + item.executorId,
      })),
    }],
  });

  const task = {
    taskId: TASK_ID,
    traceId: TRACE_ID,
    executionRunId: runId,
    capabilityId: "finance-news.direct-research",
    objective: "Review the synthetic issuer source and verify it before Commander publication.",
    conversationId: "conversation-risk-auditor-process-kill",
    steps: plan.steps,
  };
  const context = { entityCoreCanonicalAccountId: ACCOUNT_ID };
  const attempt = mode === "prepare" ? 1 : 2;
  const scoutOutput = await bridge.executors["entity-core-finance-news"]({
    task,
    step: { ...plan.steps[0], attempt },
    context,
    priorOutputs: [],
  });
  assert.equal(scoutOutput.taskDisposition, "completed");
  assert.ok(scoutOutput.entityCoreToolInvocation?.invocationId);
  const priorOutputs = [{ stepId: "collect-finance-evidence", agentId: "data-scout", output: scoutOutput }];

  const riskOutput = await bridge.executors["entity-core-finance-news-risk-audit"]({
    task,
    step: { ...plan.steps[1], attempt },
    context,
    priorOutputs,
  });
  assert.equal(riskOutput.taskDisposition, "completed");
  assert.equal(riskOutput.sourceProvenanceStatus, "passed");
  assert.ok(riskOutput.entityCoreToolInvocation?.invocationId);

  const publishOutput = await bridge.executors["entity-core-finance-news-publish"]({
    task,
    step: { ...plan.steps[2], attempt },
    context,
    priorOutputs: [{ stepId: "audit-finance-evidence", agentId: "risk-auditor", output: riskOutput }],
  });
  assert.equal(publishOutput.taskDisposition, "completed");
  process.send?.({
    type: "recovery-complete",
    payload: {
      taskId: TASK_ID,
      traceId: TRACE_ID,
      executionRunId: runId,
      dataScoutInvocationId: scoutOutput.entityCoreToolInvocation.invocationId,
      riskInvocationId: riskOutput.entityCoreToolInvocation.invocationId,
      commanderSummary: publishOutput.summary,
    },
  });
  process.disconnect?.();
}

if (process.argv[2] === "--worker") {
  runWorker(process.argv[3]).catch((error) => {
    process.send?.({ type: "worker-error", error: error instanceof Error ? error.stack || error.message : String(error) });
    process.disconnect?.();
    process.exitCode = 1;
  });
} else {
  test("SIGKILL during an active Finance & News Risk Auditor review preserves its started run and gates Commander publication", {
    timeout: 90_000,
  }, async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "darkfinmo-risk-auditor-process-kill-"));
    let firstWorker = null;
    let resumedWorker = null;
    try {
      firstWorker = startWorker("prepare", directory);
      const active = await waitForMessage(firstWorker, "risk-review-active");
      assert.equal(active.taskId, TASK_ID);
      assert.equal(active.traceId, TRACE_ID);
      assert.equal(active.executionRunId, RUN_ONE);
      assert.equal(active.stepId, "audit-finance-evidence");
      assert.equal(active.riskCheckpointPhase, "started");
      assert.equal(active.riskInvocationStatus, "started");

      const beforeKill = readJson(path.join(directory, "entity-core-state.json"), null);
      assert.ok(beforeKill);
      const checkpointBeforeKill = (beforeKill.agentCheckpoints ?? []).find((item) =>
        item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
        && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_ONE);
      assert.equal(checkpointBeforeKill?.phase, "started");
      const invocationBeforeKill = (beforeKill.executionToolInvocations ?? []).find((item) =>
        item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
        && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_ONE);
      assert.equal(invocationBeforeKill?.status, "started");
      assert.equal((beforeKill.executionVerifications ?? []).filter((item) =>
        item.taskId === TASK_ID && item.executionRunId === RUN_ONE && item.reviewerAgentId === "risk-auditor").length, 0);
      assert.deepEqual(readJson(path.join(directory, "published-reports.json"), []), []);

      await killWithSigkill(firstWorker);
      firstWorker = null;

      const afterKill = readJson(path.join(directory, "entity-core-state.json"), null);
      const interruptedCheckpoint = (afterKill.agentCheckpoints ?? []).find((item) =>
        item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
        && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_ONE);
      assert.equal(interruptedCheckpoint?.phase, "started");
      const interruptedInvocation = (afterKill.executionToolInvocations ?? []).find((item) =>
        item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
        && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_ONE);
      assert.equal(interruptedInvocation?.status, "started");
      assert.equal((afterKill.executionVerifications ?? []).filter((item) =>
        item.taskId === TASK_ID && item.executionRunId === RUN_ONE && item.reviewerAgentId === "risk-auditor").length, 0);
      assert.deepEqual(readJson(path.join(directory, "published-reports.json"), []), []);

      resumedWorker = startWorker("resume", directory);
      const recovered = await waitForMessage(resumedWorker, "recovery-complete");
      await waitForExit(resumedWorker);
      resumedWorker = null;
      assert.equal(recovered.taskId, TASK_ID);
      assert.equal(recovered.traceId, TRACE_ID);
      assert.equal(recovered.executionRunId, RUN_TWO);
      assert.notEqual(recovered.riskInvocationId, interruptedInvocation.invocationId);

      const recoveredState = readJson(path.join(directory, "entity-core-state.json"), null);
      const recoveredCheckpoint = (recoveredState.agentCheckpoints ?? []).find((item) =>
        item.agentId === "risk-auditor" && item.taskId === TASK_ID && item.traceId === TRACE_ID
        && item.stepId === "audit-finance-evidence" && item.executionRunId === RUN_TWO);
      assert.equal(recoveredCheckpoint?.phase, "completed");
      assert.equal(recoveredCheckpoint?.state?.executorId, "entity-core-agent:risk-auditor");
      const completedRiskInvocation = (recoveredState.executionToolInvocations ?? []).find((item) =>
        item.invocationId === recovered.riskInvocationId);
      assert.equal(completedRiskInvocation?.status, "succeeded");
      assert.equal(completedRiskInvocation?.resultDisposition, "completed");

      const verification = (recoveredState.executionVerifications ?? []).find((item) =>
        item.taskId === TASK_ID && item.traceId === TRACE_ID && item.executionRunId === RUN_TWO
        && item.reviewerAgentId === "risk-auditor" && item.reviewedAgentId === "data-scout"
        && item.reviewedStepId === "collect-finance-evidence" && item.reviewerStepId === "audit-finance-evidence"
        && item.reviewScope === "source-provenance");
      assert.ok(verification);
      assert.equal(verification.verificationStatus, "passed");
      assert.equal(verification.claimsIndependentlyVerified, false);
      assert.equal(verification.reviewedToolInvocationId, recovered.dataScoutInvocationId);
      assert.equal(verification.reviewerToolInvocationId, recovered.riskInvocationId);
      const recoveredScoutInvocation = (recoveredState.executionToolInvocations ?? []).find((item) =>
        item.invocationId === recovered.dataScoutInvocationId);
      assert.equal(recoveredScoutInvocation?.status, "succeeded");
      assert.equal(recoveredScoutInvocation?.executionRunId, RUN_TWO);

      const publications = readJson(path.join(directory, "published-reports.json"), []);
      assert.equal(publications.length, 1);
      assert.equal(publications[0].taskId, TASK_ID);
      assert.equal(publications[0].traceId, TRACE_ID);
      assert.equal(publications[0].executionRunId, RUN_TWO);
      assert.equal(publications[0].verificationId, verification.verificationId);
      const commanderInvocation = (recoveredState.executionToolInvocations ?? []).find((item) =>
        item.agentId === "commander" && item.taskId === TASK_ID && item.traceId === TRACE_ID
        && item.stepId === "publish-finance-report" && item.executionRunId === RUN_TWO);
      assert.equal(commanderInvocation?.status, "succeeded");
    } finally {
      if (firstWorker && firstWorker.exitCode === null && firstWorker.signalCode === null) {
        await killWithSigkill(firstWorker).catch(() => undefined);
      }
      if (resumedWorker && resumedWorker.exitCode === null && resumedWorker.signalCode === null) {
        await killWithSigkill(resumedWorker).catch(() => undefined);
      }
      rmSync(directory, { recursive: true, force: true });
    }
  });
}
