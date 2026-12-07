import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createBrowserAgentOSHandoffProjection,
  BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID,
} from "../src/browser-agent-os/handoff-projections.mjs";
import {
  validateTaskHandoffEnvelope,
  validateEvidenceHandoffEnvelope,
  validateModelInvocationEnvelope,
  validateExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const createdAt = "2026-12-06T10:00:00.000Z";
const retrievedAt = "2026-12-06T10:05:00.000Z";
const expiresAt = "2026-12-06T11:05:00.000Z";

function task(overrides = {}) {
  return {
    taskId: "tsk_browser_private_001",
    missionId: "mis_browser_private_001",
    parentTaskId: null,
    handoffMessageId: "msg_browser_private_001",
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "A private research task objective that must not leave IndexedDB.",
    status: "queued",
    input: { privateQuery: "Private task input must never be copied." },
    output: { privateResult: "Private output must never be copied." },
    outputHash: "sha256:" + "d".repeat(64),
    verificationStatus: "pending",
    attempts: 0,
    leaseUntil: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
    ...overrides,
  };
}

function mission(overrides = {}) {
  return {
    missionId: "mis_browser_private_001",
    objective: "Private mission objective must not leave IndexedDB.",
    scope: "finance_only",
    status: "running",
    createdByAgentId: "commander",
    createdAt,
    updatedAt: createdAt,
    tasks: [task()],
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    factId: "fact_browser_private_001",
    missionId: "mis_browser_private_001",
    taskId: "tsk_browser_private_001",
    agentId: "data-scout",
    domain: "www.rbi.org.in",
    sourceName: "Official financial source",
    publicationDate: "2026-12-06T09:00:00.000Z",
    eventDate: "2026-12-05T00:00:00.000Z",
    claim: "Private source claim must not leave IndexedDB.",
    sourceLocation: "https://www.rbi.org.in/example",
    retrievedAtUtc: retrievedAt,
    freshness: { status: "fresh", expiresAt, ageSeconds: 0 },
    content: "Private source content must not leave IndexedDB.",
    contentSha256: "sha256:" + "a".repeat(64),
    verificationStatus: "unverified_search_lead",
    idempotencyKey: "browser-private-evidence-key",
    createdAt,
    ...overrides,
  };
}

function modelInvocation(overrides = {}) {
  return {
    runId: "infer_browser_private_001",
    taskRunId: "run_browser_001",
    taskId: "tsk_browser_private_001",
    missionId: "mis_browser_private_001",
    agentId: "data-scout",
    stepId: "agent-model-action",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "qwen3.5-0.5b",
    executionLocation: "browser",
    promptTemplateId: "browser-agent-os.specialist-action.v1",
    promptHash: "sha256:" + "b".repeat(64),
    inputContractId: "browser-agent-os.specialist-action.input.v1",
    outputContractId: "browser-agent-os.specialist-action.output.v1",
    status: "succeeded",
    outputHash: "sha256:" + "c".repeat(64),
    durationMs: 1530,
    usage: { promptTokens: 420, generatedTokens: 180 },
    safetyDisposition: "not_evaluated",
    idempotencyKey: "task:tsk_browser_private_001:run_browser_001:agent-model-action:v1",
    privatePrompt: "PRIVATE MODEL PROMPT MUST NOT LEAVE",
    privateResponse: "PRIVATE MODEL RESPONSE MUST NOT LEAVE",
    createdAt,
    ...overrides,
  };
}

function fixtureCore({ missions, evidenceRows, modelInvocations, runs, artifacts, checkpoints, toolInvocations, verifications, traceRows, riskVetoes } = {}) {
  const calls = [];
  return {
    calls,
    async listMissions(limit) {
      calls.push(["listMissions", limit]);
      return missions ?? [mission()];
    },
    async listStored(storeName, input) {
      calls.push(["listStored", storeName, input]);
      const rows = {
        evidence: evidenceRows ?? [evidence()],
        artifacts: artifacts ?? [],
        checkpoints: checkpoints ?? [],
        toolInvocations: toolInvocations ?? [],
        verifications: verifications ?? [],
        trace: traceRows ?? [],
        riskVetoes: riskVetoes ?? [],
      };
      if (!Object.hasOwn(rows, storeName)) throw new Error("Unexpected source store: " + storeName);
      return rows[storeName];
    },
    async listRuns(input) {
      calls.push(["listRuns", input]);
      return runs ?? [];
    },
    async listModelInvocations(input) {
      calls.push(["listModelInvocations", input]);
      return modelInvocations ?? [];
    },
  };
}

test("Browser Agent OS projects exact Entity Core origin IDs onto specialist task envelopes", async () => {
  const taskRow = task({
    sourceEntityTaskId: "entity-task-origin-01",
    sourceCoordinationMessageId: "cbmsg-origin-01",
  });
  const result = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({
      missions: [mission({ tasks: [taskRow] })],
    }),
    now: () => new Date(createdAt),
  }).project();
  assert.equal(result.tasks.length, 1);
  assert.deepEqual(result.tasks[0].originRef, {
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-origin-01" },
    coordinationMessageId: "cbmsg-origin-01",
  });
  assert.equal(validateTaskHandoffEnvelope(result.tasks[0]), true);
  const serialized = JSON.stringify(result.tasks[0]);
  assert.equal(serialized.includes("A private research task objective"), false);
  assert.equal(serialized.includes("Private task input"), false);
});

test("Browser Agent OS skips a task with an incomplete Entity Core origin pair", async () => {
  const taskRow = task({ sourceEntityTaskId: "entity-task-origin-01" });
  const result = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({ missions: [mission({ tasks: [taskRow] })] }),
    now: () => new Date(createdAt),
  }).project();
  assert.equal(result.tasks.length, 0);
  assert.equal(result.skipped.tasks.length, 1);
  assert.equal(result.skipped.tasks[0].reasonCode, "incomplete_entity_core_origin");
});

test("Browser Agent OS projects task and evidence records without copying private content", async () => {
  const core = fixtureCore();
  const projection = createBrowserAgentOSHandoffProjection({
    core,
    now: () => new Date(createdAt),
  });
  const result = await projection.project();

  assert.equal(result.sourceRuntime, "browser-agent-os");
  assert.equal(result.readOnly, true);
  assert.equal(result.generatedAt, createdAt);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.evidence.length, 1);

  const item = result.tasks[0];
  assert.equal(validateTaskHandoffEnvelope(item), true);
  assert.equal(item.taskRef.id, "tsk_browser_private_001");
  assert.equal(item.missionRef.id, "mis_browser_private_001");
  assert.equal(item.requestRef.id, "msg_browser_private_001");
  assert.equal(item.assignedAgentIds[0], "data-scout");
  assert.equal(item.requesterAgentId, "commander");
  assert.equal(item.inputContractId, BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID);
  assert.match(item.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(item.status, "queued");
  assert.equal(item.handoffState, "requested");
  assert.equal(item.approvalGate, "not_recorded");
  assert.equal(item.approvalState, "unknown");

  const fact = result.evidence[0];
  assert.equal(validateEvidenceHandoffEnvelope(fact), true);
  assert.equal(fact.evidenceRef.id, "fact_browser_private_001");
  assert.equal(fact.taskRef.id, "tsk_browser_private_001");
  assert.equal(fact.missionRef.id, "mis_browser_private_001");
  assert.equal(fact.sourceRef.kind, "public_url");
  assert.equal(fact.sourceRef.value, "https://www.rbi.org.in/example");
  assert.equal(fact.publisher, "Official financial source");
  assert.equal(fact.publishedAtUtc, "2026-12-06T09:00:00.000Z");
  assert.equal(fact.eventAtUtc, "2026-12-05T00:00:00.000Z");
  assert.equal(fact.retrievedAtUtc, retrievedAt);
  assert.equal(fact.expiresAtUtc, expiresAt);
  assert.equal(fact.ttlSeconds, 3600);
  assert.equal(fact.verificationState, "unverified");
  assert.equal(fact.contentHash, "sha256:" + "a".repeat(64));

  const serialized = JSON.stringify(result);
  for (const privateValue of [
    "A private research task objective",
    "Private task input must never be copied",
    "Private output must never be copied",
    "Private mission objective must not leave",
    "Private source claim must not leave",
    "Private source content must not leave",
    "browser-private-evidence-key",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }

  assert.deepEqual(core.calls, [
    ["listMissions", 80],
    ["listStored", "evidence", { limit: 100 }],
    ["listModelInvocations", { limit: 200 }],
    ["listRuns", { limit: 200 }],
    ["listStored", "artifacts", { limit: 200 }],
    ["listStored", "checkpoints", { limit: 800 }],
    ["listStored", "toolInvocations", { limit: 1600 }],
    ["listStored", "verifications", { limit: 400 }],
    ["listStored", "trace", { limit: 2400 }],
    ["listStored", "riskVetoes", { limit: 400 }],
  ]);
  assert.equal(result.summary.tasks.projected, 1);
  assert.equal(result.summary.evidence.projected, 1);
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(
    result.metadataCoverage.modelInvocations,
    "source_native_browser_local_model_calls_hashes_and_metadata_only",
  );
});

test("Browser Agent OS projects source-native model invocation metadata without prompt or response content", async () => {
  const core = fixtureCore({ modelInvocations: [modelInvocation()] });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.modelInvocations.length, 1);
  const invocation = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(invocation), true);
  assert.equal(invocation.sourceRuntime, "browser-agent-os");
  assert.equal(invocation.providerRuntime, "browser-agent-os");
  assert.equal(invocation.invocationRef.id, "infer_browser_private_001");
  assert.deepEqual(invocation.taskRef, {
    runtime: "browser-agent-os", kind: "task", id: "tsk_browser_private_001",
  });
  assert.deepEqual(invocation.stepRef, {
    runtime: "browser-agent-os", kind: "step", id: "agent-model-action",
  });
  assert.equal(invocation.agentId, "data-scout");
  assert.equal(invocation.providerId, "browser-webgpu");
  assert.equal(invocation.providerKind, "browser_webllm");
  assert.equal(invocation.modelId, "qwen3.5-0.5b");
  assert.equal(invocation.promptHash, "sha256:" + "b".repeat(64));
  assert.equal(invocation.inputContractId, "browser-agent-os.specialist-action.input.v1");
  assert.equal(invocation.outputContractId, "browser-agent-os.specialist-action.output.v1");
  assert.equal(invocation.outputHash, "sha256:" + "c".repeat(64));
  assert.equal(invocation.durationMs, 1530);
  assert.deepEqual(invocation.usage, { promptTokens: 420, generatedTokens: 180 });
  assert.equal(invocation.safetyDisposition, "not_evaluated");
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("PRIVATE MODEL PROMPT"), false);
  assert.equal(serialized.includes("PRIVATE MODEL RESPONSE"), false);
  assert.equal(serialized.includes("idempotencyKey"), false);
  assert.equal(result.summary.modelInvocations.projected, 1);
  assert.equal(result.skipped.modelInvocations.length, 0);
});

test("Browser Agent OS skips invocation rows whose task, mission or agent correlation is invalid", async () => {
  const core = fixtureCore({ modelInvocations: [
    modelInvocation({ agentId: "quant-strategist" }),
    modelInvocation({ taskId: "tsk_missing" }),
    modelInvocation({ missionId: "mis_outside_finance" }),
    modelInvocation({ status: "invented_status" }),
  ] });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(result.skipped.modelInvocations.length, 3, "the non-finance mission is excluded before row projection");
  assert.ok(result.skipped.modelInvocations.every((row) => row.reasonCode));
  assert.equal(JSON.stringify(result.skipped).includes("PRIVATE MODEL"), false);
});


test("Browser Agent OS creates a run-scoped receipt from matching artifacts, tools, checkpoints, evidence, models and Risk verification", async () => {
  const finishedAt = "2026-12-06T10:40:00.000Z";
  const taskRow = task({
    status: "completed",
    completedAt: finishedAt,
    outputHash: "sha256:" + "d".repeat(64),
    output: { evidenceFactIds: ["fact_browser_private_001"] },
  });
  const run = {
    runId: "run_browser_001",
    taskId: taskRow.taskId,
    missionId: taskRow.missionId,
    agentId: taskRow.agentId,
    status: "completed",
    startedAt: createdAt,
    finishedAt,
  };
  const core = fixtureCore({
    missions: [mission({ tasks: [taskRow] })],
    evidenceRows: [evidence()],
    runs: [run],
    artifacts: [{
      artifactId: "art_browser_001", missionId: taskRow.missionId, taskId: taskRow.taskId,
      artifactType: "agent_runtime_result", contentHash: taskRow.outputHash, createdAt: finishedAt,
      content: { privateSummary: "PRIVATE ARTIFACT CONTENT MUST NOT LEAVE" },
    }],
    checkpoints: [{
      checkpointId: "ckpt_browser_001", taskId: taskRow.taskId, runId: run.runId,
      agentId: taskRow.agentId, createdAt: "2026-12-06T10:20:00.000Z",
      state: { privateState: "PRIVATE CHECKPOINT STATE MUST NOT LEAVE" },
    }],
    toolInvocations: [{
      invocationId: "tool_browser_001", taskId: taskRow.taskId, runId: run.runId,
      missionId: taskRow.missionId, agentId: taskRow.agentId, toolId: "public-finance-research",
      status: "succeeded", createdAt: "2026-12-06T10:25:00.000Z",
      inputHash: "sha256:" + "1".repeat(64), outputHash: "sha256:" + "2".repeat(64),
      summary: "PRIVATE TOOL SUMMARY MUST NOT LEAVE",
    }],
    verifications: [{
      verificationId: "verification_browser_001", taskId: taskRow.taskId, missionId: taskRow.missionId,
      reviewerAgentId: "risk-auditor", passed: true, createdAt: "2026-12-06T10:45:00.000Z",
    }],
    traceRows: [{
      traceId: "trace_browser_001", eventType: "task_completed", agentId: taskRow.agentId,
      missionId: taskRow.missionId, createdAt: finishedAt,
      details: { taskId: taskRow.taskId, runId: run.runId, artifactId: "art_browser_001" },
    }],
    modelInvocations: [modelInvocation({ taskRunId: run.runId, createdAt: "2026-12-06T10:15:00.000Z" })],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date("2026-12-06T10:46:00.000Z") }).project();
  assert.equal(result.executionReceipts.length, 1);
  const receipt = result.executionReceipts[0];
  assert.equal(validateExecutionReceiptEnvelope(receipt), true);
  assert.deepEqual(receipt.receiptRef, { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt_run_browser_001" });
  assert.deepEqual(receipt.taskRef, { runtime: "browser-agent-os", kind: "task", id: taskRow.taskId });
  assert.deepEqual(receipt.runRef, { runtime: "browser-agent-os", kind: "run", id: run.runId });
  assert.equal(receipt.agentId, "data-scout");
  assert.equal(receipt.outcome, "completed");
  assert.deepEqual(receipt.resultRef, { runtime: "browser-agent-os", kind: "artifact", id: "art_browser_001" });
  assert.deepEqual(receipt.modelInvocationRefs, [{ runtime: "browser-agent-os", kind: "model-invocation", id: "infer_browser_private_001" }]);
  assert.deepEqual(receipt.toolInvocationRefs, [{ runtime: "browser-agent-os", kind: "tool-invocation", id: "tool_browser_001" }]);
  assert.deepEqual(receipt.checkpointRefs, [{ runtime: "browser-agent-os", kind: "checkpoint", id: "ckpt_browser_001" }]);
  assert.deepEqual(receipt.evidenceRefs, [{ runtime: "browser-agent-os", kind: "evidence", id: "fact_browser_private_001" }]);
  assert.equal(receipt.verificationStatus, "passed");
  assert.equal(receipt.reviewerAgentId, "risk-auditor");
  assert.equal(receipt.verificationRef.id, "verification_browser_001");
  assert.equal(receipt.recordedAtUtc, "2026-12-06T10:45:00.000Z");
  const serialized = JSON.stringify(receipt);
  for (const privateValue of ["PRIVATE ARTIFACT CONTENT", "PRIVATE CHECKPOINT STATE", "PRIVATE TOOL SUMMARY", "PRIVATE MODEL PROMPT", "PRIVATE MODEL RESPONSE"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("Browser Agent OS projects a Risk Auditor review receipt only from its exact verification task/run trace", async () => {
  const finishedAt = retrievedAt;
  const reviewerTask = task({
    taskId: "tsk_browser_risk_review_001",
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    completedAt: finishedAt,
    updatedAt: finishedAt,
    outputHash: "sha256:" + "e".repeat(64),
    output: { summary: "Independent review completed." },
  });
  const unrelatedReviewerTask = task({
    taskId: "tsk_browser_risk_review_unmatched",
    agentId: "risk-auditor",
    taskType: "risk_review",
    status: "completed",
    completedAt: finishedAt,
    updatedAt: finishedAt,
    outputHash: "sha256:" + "f".repeat(64),
  });
  const reviewerRun = {
    runId: "run_browser_risk_review_001",
    taskId: reviewerTask.taskId,
    missionId: reviewerTask.missionId,
    agentId: "risk-auditor",
    status: "completed",
    startedAt: createdAt,
    finishedAt,
  };
  const unrelatedReviewerRun = {
    runId: "run_browser_risk_review_unmatched",
    taskId: unrelatedReviewerTask.taskId,
    missionId: unrelatedReviewerTask.missionId,
    agentId: "risk-auditor",
    status: "completed",
    startedAt: createdAt,
    finishedAt,
  };
  const result = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({
      missions: [mission({ tasks: [reviewerTask, unrelatedReviewerTask] })],
      evidenceRows: [],
      runs: [reviewerRun, unrelatedReviewerRun],
      artifacts: [{
        artifactId: "art_browser_risk_review_001",
        missionId: reviewerTask.missionId,
        taskId: reviewerTask.taskId,
        artifactType: "risk_verification_result",
        contentHash: reviewerTask.outputHash,
        createdAt: finishedAt,
      }],
      traceRows: [{
        traceId: "trace_browser_risk_review_001",
        eventType: "risk_verification_passed",
        agentId: "risk-auditor",
        missionId: reviewerTask.missionId,
        createdAt: finishedAt,
        details: {
          targetTaskId: "tsk_browser_specialist_target",
          reviewerTaskId: reviewerTask.taskId,
          reviewerRunId: reviewerRun.runId,
          verificationId: "verification_browser_risk_review_001",
        },
      }],
    }),
    now: () => new Date(finishedAt),
  }).project();

  assert.equal(result.executionReceipts.length, 1);
  const receipt = result.executionReceipts[0];
  assert.equal(validateExecutionReceiptEnvelope(receipt), true);
  assert.equal(receipt.taskRef.id, reviewerTask.taskId);
  assert.equal(receipt.runRef.id, reviewerRun.runId);
  assert.equal(receipt.agentId, "risk-auditor");
  assert.equal(receipt.outcome, "completed");
  assert.equal(receipt.verificationStatus, "not_recorded",
    "The Risk review is its own completed job; its target's verification is not a second review of the Risk task.");
  assert.deepEqual(receipt.resultRef, {
    runtime: "browser-agent-os", kind: "artifact", id: "art_browser_risk_review_001",
  });
  assert.equal(result.skipped.executionReceipts.length, 1);
  assert.equal(result.skipped.executionReceipts[0].sourceRef, unrelatedReviewerRun.runId);
  assert.equal(result.skipped.executionReceipts[0].reasonCode, "outcome_not_recorded",
    "A verification trace for a different reviewer task/run must not establish this run's completion.");
});

test("Browser Agent OS records distinct failed and waiting-child outcomes but never emits an active run", async () => {
  const taskRow = task({ status: "waiting_children" });
  const runs = [
    { runId: "run-waiting", taskId: taskRow.taskId, missionId: taskRow.missionId, agentId: taskRow.agentId, status: "completed", startedAt: createdAt, finishedAt: retrievedAt },
    { runId: "run-failed", taskId: taskRow.taskId, missionId: taskRow.missionId, agentId: taskRow.agentId, status: "failed", startedAt: createdAt, finishedAt: expiresAt },
    { runId: "run-active", taskId: taskRow.taskId, missionId: taskRow.missionId, agentId: taskRow.agentId, status: "running", startedAt: createdAt, finishedAt: null },
  ];
  const result = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({
      missions: [mission({ tasks: [taskRow] })],
      runs,
      traceRows: [{
        traceId: "trace-waiting", eventType: "task_waiting_for_children", agentId: taskRow.agentId,
        missionId: taskRow.missionId, createdAt: retrievedAt,
        details: { taskId: taskRow.taskId, runId: "run-waiting" },
      }],
    }),
    now: () => new Date(expiresAt),
  }).project();
  assert.deepEqual(result.executionReceipts.map((item) => [item.runRef.id, item.outcome, item.errorCode]), [
    ["run-waiting", "waiting_for_children", undefined],
    ["run-failed", "failed", "task_failed"],
  ]);
  assert.equal(result.skipped.executionReceipts.length, 0);
});

test("Browser Agent OS preserves only full timestamped publication and event dates, never fabricating precision", async () => {
  const core = fixtureCore({
    evidenceRows: [evidence({ publicationDate: "2026-12-06", eventDate: "5 December 2026" })],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].publishedAtUtc, undefined);
  assert.equal(result.evidence[0].eventAtUtc, undefined);
  assert.equal(
    result.metadataCoverage.evidencePublicationAndEventDates,
    "date_only_source_values_omitted_until_shared_contract_supports_day_precision",
  );
});

test("Browser Agent OS projection rejects invalid status, Evolution assignment and uncorrelated evidence", async () => {
  const core = fixtureCore({
    missions: [mission({ tasks: [
      task(),
      task({ taskId: "tsk_bad_status", status: "invented_status" }),
      task({ taskId: "tsk_evolution", agentId: "evolution-agent" }),
      task({ taskId: "tsk_valid" }),
    ] })],
    evidenceRows: [
      evidence({ sourceLocation: "http://example.org/insecure" }),
      evidence({ agentId: "ux-intelligence" }),
      evidence({ taskId: "tsk_missing" }),
    ],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.tasks.length, 2);
  assert.deepEqual(result.tasks.map((item) => item.taskRef.id), ["tsk_browser_private_001", "tsk_valid"]);
  assert.equal(result.evidence.length, 0);
  assert.equal(result.skipped.tasks.length, 2);
  assert.equal(result.skipped.evidence.length, 3);
  const skipped = JSON.stringify(result.skipped);
  assert.equal(skipped.includes("Private"), false);
  assert.equal(skipped.includes("insecure"), false);
  assert.ok(result.skipped.tasks.every((entry) => entry.reasonCode));
  assert.ok(result.skipped.evidence.every((entry) => entry.reasonCode));
});

test("Browser Agent OS projection is bounded and reports rows omitted by task and evidence limits", async () => {
  const core = fixtureCore({
    missions: [mission({ tasks: [
      task(),
      task({ taskId: "tsk_second" }),
    ] })],
    evidenceRows: [evidence(), evidence({ factId: "fact_second" })],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project({
    missionLimit: 50_000,
    taskLimit: 1,
    evidenceLimit: 5000,
  });
  assert.deepEqual(core.calls, [
    ["listMissions", 200],
    ["listStored", "evidence", { limit: 500 }],
    ["listModelInvocations", { limit: 200 }],
    ["listRuns", { limit: 200 }],
    ["listStored", "artifacts", { limit: 200 }],
    ["listStored", "checkpoints", { limit: 800 }],
    ["listStored", "toolInvocations", { limit: 1600 }],
    ["listStored", "verifications", { limit: 400 }],
    ["listStored", "trace", { limit: 2400 }],
    ["listStored", "riskVetoes", { limit: 400 }],
  ]);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.summary.tasks.omittedByLimit, 1);
  assert.equal(result.evidence.length, 2);
});

test("mission-wide Risk veto projection retains its exact mission reference", async () => {
  const result = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({
      missions: [
        mission(),
        mission({
          missionId: "mis_browser_private_002",
          tasks: [task({
            taskId: "tsk_browser_private_002",
            missionId: "mis_browser_private_002",
          })],
        }),
      ],
      riskVetoes: [
        {
          vetoId: "veto-mission-wide-01",
          missionId: "mis_browser_private_001",
          taskId: null,
          issuedByAgentId: "risk-auditor",
          critical: true,
          status: "open",
          createdAt,
        },
        {
          vetoId: "veto-mission-wide-02",
          missionId: "mis_browser_private_002",
          taskId: null,
          issuedByAgentId: "risk-auditor",
          critical: false,
          status: "closed",
          createdAt,
        },
      ],
    }),
    now: () => new Date(createdAt),
  }).project();

  assert.deepEqual(result.riskVetoes, [{
    vetoId: "veto-mission-wide-01",
    missionRef: { runtime: "browser-agent-os", kind: "mission", id: "mis_browser_private_001" },
    taskId: null,
    issuedByAgentId: "risk-auditor",
    critical: true,
    status: "open",
    createdAt,
  }, {
    vetoId: "veto-mission-wide-02",
    missionRef: { runtime: "browser-agent-os", kind: "mission", id: "mis_browser_private_002" },
    taskId: null,
    issuedByAgentId: "risk-auditor",
    critical: false,
    status: "closed",
    createdAt,
  }]);
});

test("execution receipt coverage is partial when any backing store reaches its read ceiling", async () => {
  const saturatedRuns = Array.from({ length: 200 }, (_, index) => ({
    runId: "unrelated-run-" + index,
    taskId: "unrelated-task-" + index,
    missionId: "unrelated-mission",
  }));
  const fromRuns = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({
      missions: [mission({ tasks: [task()] })],
      evidenceRows: [],
      runs: saturatedRuns,
    }),
    now: () => new Date(createdAt),
  }).project();
  assert.equal(fromRuns.summary.executionReceipts.omittedByLimit, 1);
  assert.equal(fromRuns.executionReceipts.length, 0);

  const saturatedVerifications = Array.from({ length: 400 }, (_, index) => ({
    verificationId: "unrelated-verification-" + index,
    taskId: "unrelated-task-" + index,
    missionId: "unrelated-mission",
    reviewerAgentId: "risk-auditor",
    passed: true,
    createdAt,
  }));
  const fromVerifications = await createBrowserAgentOSHandoffProjection({
    core: fixtureCore({
      missions: [mission({ tasks: [task()] })],
      evidenceRows: [],
      verifications: saturatedVerifications,
    }),
    now: () => new Date(createdAt),
  }).project();
  assert.equal(fromVerifications.summary.executionReceipts.omittedByLimit, 1);
  assert.equal(fromVerifications.executionReceipts.length, 0);
});

test("Browser Agent OS projection exposes only a read method and fails closed without source readers", async () => {
  assert.throws(
    () => createBrowserAgentOSHandoffProjection({ core: {} }),
    /requires read-only mission, run, evidence, artifact, checkpoint, tool, verification and model-invocation adapters/,
  );
  const projection = createBrowserAgentOSHandoffProjection({
    core: fixtureCore({ missions: [], evidenceRows: [] }),
    now: () => new Date(createdAt),
  });
  assert.deepEqual(Object.keys(projection), ["project"]);
  assert.equal(typeof projection.project, "function");
});

test("Browser Agent OS core exposes the projection through a GET-only route", async () => {
  const core = await readFile(new URL("../src/browser-agent-os/core.ts", import.meta.url), "utf8");
  const declarations = await readFile(new URL("../src/browser-agent-os/handoff-projections.d.mts", import.meta.url), "utf8");
  assert.match(declarations, /modelInvocationLimit\?: number/);
  assert.match(declarations, /listModelInvocations\(/);
  assert.match(declarations, /modelInvocations: readonly Record<string, unknown>\[\]/);
  assert.match(declarations, /skipped:[\s\S]*modelInvocations/);
  assert.match(core, /createBrowserAgentOSHandoffProjection/);
  assert.match(core, /method === "GET" && route === "\/handoffs"/);
  assert.match(core, /executionReceiptLimit: limit\(200\)/);
  assert.doesNotMatch(core, /method === "POST" && route === "\/handoffs"/);
  assert.match(core, /listStored\(storeName: "evidence"/);
  assert.match(core, /async recordModelInvocation/);
  assert.match(core, /method === "POST" && route === "\/runtime\/model-invocations"/);
  assert.match(core, /writeForActiveRun\(agentId, taskId, taskRunId, \["invocations", "trace"\]/);
  assert.match(core, /const sameContent = existing\.missionId === missionId/);
  assert.match(core, /assignment\.modelName !== modelId/);
  assert.match(core, /promptHash/);
  assert.match(core, /outputHash/);
});
