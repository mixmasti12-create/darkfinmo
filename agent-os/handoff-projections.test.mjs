import test from "node:test";
import assert from "node:assert/strict";
import {
  createNodeAgentOSHandoffProjection,
  NODE_AGENT_OS_TASK_INPUT_CONTRACT_ID,
  NODE_AGENT_OS_MODEL_INPUT_CONTRACT_ID,
} from "./handoff-projections.mjs";
import {
  validateTaskHandoffEnvelope,
  validateEvidenceHandoffEnvelope,
  validateModelInvocationEnvelope,
  validateExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const createdAt = "2026-12-06T10:00:00.000Z";
const futureAt = "2026-12-06T11:00:00.000Z";

function sourceTask(overrides = {}) {
  return {
    taskId: "tsk_private_001",
    missionId: "mis_private_001",
    parentTaskId: null,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Private task objective must not be exported.",
    status: "queued",
    input: { privateQuery: "Do not export this task input." },
    output: null,
    outputHash: null,
    verificationStatus: "pending",
    attempts: 0,
    leaseUntil: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
    ...overrides,
  };
}

function sourceEvidence(overrides = {}) {
  return {
    factId: "fin_private_001",
    missionId: "mis_private_001",
    domain: "financial_research",
    claim: "Do not export this raw evidence claim.",
    sourceLocation: "https://www.rbi.org.in/example",
    retrievedAtUtc: createdAt,
    ttlSeconds: 3600,
    content: "Do not export this source body.",
    contentSha256: "sha256:" + "c".repeat(64),
    recordedByAgentId: "data-scout",
    freshness: { status: "fresh", expiresAt: futureAt, ageSeconds: 0 },
    createdAt,
    ...overrides,
  };
}

function sourceInvocation(overrides = {}) {
  return {
    runId: "infer_private_001",
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    status: "failed",
    usage: { promptTokens: 30, generatedTokens: 0, totalDurationMs: 812.4 },
    outputHash: null,
    error: "Do not export the unstructured provider error or response.",
    createdAt,
    ...overrides,
  };
}

function fixtureCore({ missions, evidence, invocations, toolInvocations, runs, traces, checkpoints, artifacts, riskVetoes } = {}) {
  const calls = [];
  const missionRows = missions ?? [{ missionId: "mis_private_001", tasks: [sourceTask()] }];
  return {
    calls,
    listMissions(limit) {
      calls.push(["listMissions", limit]);
      return missionRows.slice(0, limit);
    },
    getMission(missionId) {
      calls.push(["getMission", missionId]);
      return missionRows.find((item) => item.missionId === missionId) ?? null;
    },
    listEvidence(missionId, limit) {
      calls.push(["listEvidence", missionId, limit]);
      return (evidence ?? [sourceEvidence()])
        .filter((item) => !missionId || item.missionId === missionId).slice(0, limit);
    },
    listRiskVetoes(input) {
      calls.push(["listRiskVetoes", input]);
      return (riskVetoes ?? [])
        .filter((item) => !input.missionId || item.missionId === input.missionId)
        .slice(0, input.limit ?? 100);
    },
    listModelInvocations(input) {
      calls.push(["listModelInvocations", input]);
      return (invocations ?? [sourceInvocation()])
        .filter((item) => !input.missionId
          || (item.sourceTaskId && missionRows.find((mission) => mission.missionId === input.missionId)
            ?.tasks?.some((task) => task.taskId === item.sourceTaskId)))
        .slice(0, input.limit ?? 100);
    },
    listToolInvocations(input) {
      calls.push(["listToolInvocations", input]);
      return (toolInvocations ?? []).filter((item) => item.runId === input.runId).slice(0, input.limit ?? 12);
    },
    listRuns(input) {
      calls.push(["listRuns", input]);
      const missionTaskIds = input.missionId
        ? new Set(missionRows.find((mission) => mission.missionId === input.missionId)?.tasks?.map((task) => task.taskId) ?? [])
        : null;
      return (runs ?? []).filter((item) => !missionTaskIds || missionTaskIds.has(item.taskId))
        .slice(0, input.limit ?? 200);
    },
    listTrace(input) {
      calls.push(["listTrace", input]);
      return traces ?? [];
    },
    listCheckpoints(input) {
      calls.push(["listCheckpoints", input]);
      return (checkpoints ?? []).filter((item) => !input.taskId || item.taskId === input.taskId);
    },
    listArtifacts(missionId) {
      calls.push(["listArtifacts", missionId]);
      return (artifacts ?? []).filter((item) => !missionId || item.missionId === missionId);
    },
  };
}

test("Node Agent OS read-only projection creates task, evidence and model envelopes without exporting source content", () => {
  const core = fixtureCore();
  const projection = createNodeAgentOSHandoffProjection({
    core,
    now: () => new Date(createdAt),
  });
  const result = projection.project();

  assert.equal(result.sourceRuntime, "node-agent-os");
  assert.equal(result.readOnly, true);
  assert.equal(result.generatedAt, createdAt);
  assert.equal(result.tasks.length, 1, JSON.stringify(result.skipped));
  assert.equal(result.evidence.length, 1);
  assert.equal(result.modelInvocations.length, 1);

  const task = result.tasks[0];
  assert.equal(validateTaskHandoffEnvelope(task), true);
  assert.equal(task.approvalGate, "not_recorded");
  assert.equal(task.approvalState, "unknown");
  assert.equal(task.inputContractId, NODE_AGENT_OS_TASK_INPUT_CONTRACT_ID);
  assert.match(task.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(task.status, "queued");
  assert.equal(task.handoffState, "requested");
  assert.equal(task.taskRef.id, "tsk_private_001");
  assert.equal(task.missionRef.id, "mis_private_001");

  const fact = result.evidence[0];
  assert.equal(validateEvidenceHandoffEnvelope(fact), true);
  assert.equal(fact.sourceRef.kind, "public_url");
  assert.equal(fact.sourceRef.value, "https://www.rbi.org.in/example");
  assert.equal(fact.verificationState, "unverified");
  assert.equal(fact.contentHash, "sha256:" + "c".repeat(64));
  assert.equal(fact.missionRef.id, "mis_private_001");

  const invocation = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(invocation), true);
  assert.equal(invocation.providerId, "node-agent-os.local-model-centre");
  assert.equal(invocation.providerKind, "other_local");
  assert.equal(invocation.modelId, "qwen2.5:0.5b");
  assert.equal(invocation.inputContractId, NODE_AGENT_OS_MODEL_INPUT_CONTRACT_ID);
  assert.equal(invocation.status, "failed");
  assert.equal(invocation.errorCode, "inference_failed");
  assert.equal(invocation.safetyDisposition, "not_evaluated");
  assert.equal(invocation.taskRef, undefined,
    "the source inference row does not persist a task correlation");
  assert.equal(invocation.durationMs, 812);
  assert.deepEqual(invocation.usage, { promptTokens: 30, generatedTokens: 0 });

  const serialized = JSON.stringify(result);
  for (const privateValue of [
    "Private task objective must not be exported",
    "Do not export this task input",
    "Do not export this raw evidence claim",
    "Do not export this source body",
    "Do not export the unstructured provider error",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }

  assert.deepEqual(core.calls, [
    ["listMissions", 50],
    ["listEvidence", null, 100],
    ["listModelInvocations", { limit: 100 }],
    ["listRuns", { limit: 200 }],
    ["listRiskVetoes", { missionId: "mis_private_001", limit: 100 }],
    ["listTrace", { missionId: "mis_private_001", limit: 200 }],
    ["listArtifacts", "mis_private_001"],
  ]);
  assert.equal(result.summary.tasks.projected, 1);
  assert.equal(result.summary.evidence.projected, 1);
  assert.equal(result.summary.modelInvocations.projected, 1);
  assert.equal(result.metadataCoverage.taskApproval, "not_recorded_by_source_runtime");
  assert.equal(result.metadataCoverage.modelSafetyDisposition, "not_evaluated");
});

test("Node Agent OS mission projection is exact, includes bounded Risk veto metadata and excludes private reasons", () => {
  const sourceEntityTaskId = "entity-task-origin-21";
  const sourceCoordinationMessageId = "cbmsg_origin-21";
  const secondTask = sourceTask({
    taskId: "tsk_private_other",
    missionId: "mis_private_other",
    agentId: "quant-strategist",
  });
  const core = fixtureCore({
    missions: [{
      missionId: "mis_private_001",
      sourceEntityTaskId,
      sourceCoordinationMessageId,
      sourceDispatchReceiptId: "dispatch_receipt_" + sourceCoordinationMessageId,
      tasks: [sourceTask()],
    }, {
      missionId: "mis_private_other",
      tasks: [secondTask],
    }],
    evidence: [
      sourceEvidence(),
      sourceEvidence({ factId: "fact_other", missionId: "mis_private_other" }),
    ],
    invocations: [
      sourceInvocation({ sourceTaskId: "tsk_private_001" }),
      sourceInvocation({ runId: "infer_other", sourceTaskId: "tsk_private_other" }),
    ],
    riskVetoes: [{
      vetoId: "veto_exact",
      missionId: "mis_private_001",
      taskId: "tsk_private_001",
      issuedByAgentId: "risk-auditor",
      critical: true,
      status: "open",
      createdAt,
      reason: "Do not export private Risk Auditor reasoning.",
    }, {
      vetoId: "veto_other",
      missionId: "mis_private_other",
      taskId: "tsk_private_other",
      issuedByAgentId: "risk-auditor",
      critical: true,
      status: "open",
      createdAt,
      reason: "Foreign mission reason must never be projected.",
    }],
  });

  const result = createNodeAgentOSHandoffProjection({
    core, now: () => new Date(createdAt),
  }).project({ missionId: "mis_private_001" });

  assert.equal(result.sourceRuntime, "node-agent-os");
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].taskRef.id, "tsk_private_001");
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].sourceRef.value, "https://www.rbi.org.in/example");
  assert.equal(result.modelInvocations.length, 1);
  assert.equal(result.riskVetoes.length, 1);
  assert.deepEqual(result.riskVetoes[0].missionRef, {
    runtime: "node-agent-os", kind: "mission", id: "mis_private_001",
  });
  assert.equal(result.riskVetoes[0].vetoId, "veto_exact");
  assert.equal(result.riskVetoes[0].critical, true);
  assert.equal(result.riskVetoes[0].status, "open");
  assert.equal(result.skipped.riskVetoes.length, 0);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("Do not export private Risk Auditor reasoning"), false);
  assert.equal(serialized.includes("Foreign mission reason must never be projected"), false);
  assert.equal(serialized.includes("mis_private_other"), false);
  assert.deepEqual(core.calls.filter((call) => ["getMission", "listEvidence", "listRiskVetoes", "listModelInvocations", "listRuns"].includes(call[0])), [
    ["getMission", "mis_private_001"],
    ["listEvidence", "mis_private_001", 100],
    ["listModelInvocations", { limit: 100, missionId: "mis_private_001" }],
    ["listRuns", { limit: 200, missionId: "mis_private_001" }],
    ["listRiskVetoes", { missionId: "mis_private_001", limit: 100 }],
  ]);
});

test("Node Agent OS exact mission projection fails closed when the mission is missing", () => {
  const core = fixtureCore({ missions: [] });
  const projection = createNodeAgentOSHandoffProjection({
    core, now: () => new Date(createdAt),
  });
  assert.throws(() => projection.project({ missionId: "mis_missing" }),
    (error) => error.code === "mission_not_found");
});

test("Node Agent OS task envelopes preserve exact Entity Core source task and accepted message references", () => {
  const sourceEntityTaskId = "entity-task-origin-17";
  const sourceCoordinationMessageId = "cbmsg_origin-17";
  const core = fixtureCore({
    missions: [{
      missionId: "mis_private_001",
      sourceEntityTaskId,
      sourceCoordinationMessageId,
      sourceDispatchReceiptId: "dispatch_receipt_" + sourceCoordinationMessageId,
      tasks: [sourceTask()],
    }],
  });
  const result = createNodeAgentOSHandoffProjection({
    core,
    now: () => new Date(createdAt),
  }).project();

  assert.equal(result.tasks.length, 1, JSON.stringify(result.skipped));
  const task = result.tasks[0];
  assert.equal(validateTaskHandoffEnvelope(task), true);
  assert.deepEqual(task.originRef, {
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: sourceEntityTaskId },
    coordinationMessageId: sourceCoordinationMessageId,
  });
  assert.equal(task.taskRef.runtime, "node-agent-os");
  assert.equal(task.missionRef.runtime, "node-agent-os");
  assert.equal(task.targetRuntime, undefined);
  const serialized = JSON.stringify(task);
  assert.equal(serialized.includes(sourceTask().objective), false);
  assert.equal(serialized.includes("Do not export this task input"), false);
});

test("Node Agent OS projection skips an incomplete Entity Core source origin rather than exporting partial lineage", () => {
  const core = fixtureCore({
    missions: [{
      missionId: "mis_private_001",
      sourceEntityTaskId: "entity-task-origin-18",
      sourceCoordinationMessageId: null,
      tasks: [sourceTask()],
    }],
  });
  const result = createNodeAgentOSHandoffProjection({
    core,
    now: () => new Date(createdAt),
  }).project();

  assert.equal(result.tasks.length, 0);
  assert.equal(result.skipped.tasks.length, 1);
  assert.equal(result.skipped.tasks[0].reasonCode, "invalid_source_origin");
});

test("Node Agent OS model projection preserves explicit external caller task and step references", () => {
  const core = fixtureCore({
    invocations: [sourceInvocation({
      sourceRuntime: "entity-core",
      sourceTaskId: "entity-task-01",
      sourceStepId: "chat-synthesis",
      providerId: "local-agent-os-companion",
      providerKind: "local_agent_os",
      executionLocation: "paired-local-device",
      promptTemplateId: "entity-core.chat-conversation.v1",
      promptHash: "sha256:" + "e".repeat(64),
      inputContractId: "entity-core.chat.input.v1",
      outputContractId: "entity-core.chat.output.v1",
      durationMs: 945,
      safetyDisposition: "not_evaluated",
    })],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.modelInvocations.length, 1);
  const invocation = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(invocation), true);
  assert.equal(invocation.sourceRuntime, "entity-core");
  assert.equal(invocation.providerRuntime, "node-agent-os");
  assert.equal(invocation.invocationRef.runtime, "node-agent-os");
  assert.equal(invocation.invocationRef.id, "infer_private_001");
  assert.deepEqual(invocation.taskRef, {
    runtime: "entity-core", kind: "task", id: "entity-task-01",
  });
  assert.deepEqual(invocation.stepRef, {
    runtime: "entity-core", kind: "step", id: "chat-synthesis",
  });
  assert.equal(invocation.providerId, "local-agent-os-companion");
  assert.equal(invocation.providerKind, "local_agent_os");
  assert.equal(invocation.executionLocation, "paired-local-device");
  assert.equal(invocation.promptTemplateId, "entity-core.chat-conversation.v1");
  assert.equal(invocation.promptHash, "sha256:" + "e".repeat(64));
  assert.equal(invocation.inputContractId, "entity-core.chat.input.v1");
  assert.equal(invocation.outputContractId, "entity-core.chat.output.v1");
  assert.equal(invocation.durationMs, 945);
});

test("Node Agent OS projection uses only opaque hashes for read-only query references", () => {
  const core = fixtureCore({
    evidence: [sourceEvidence({ sourceLocation: "SELECT fact_id FROM evidence_facts WHERE domain='market_data'" })],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].sourceRef.kind, "read_only_query_ref");
  assert.match(result.evidence[0].sourceRef.value, /^sha256:[a-f0-9]{64}$/);
  assert.equal(result.evidence[0].sourceRef.value.includes("SELECT"), false);
});

test("projection fails closed for invalid source rows and records only safe skip metadata", () => {
  const core = fixtureCore({
    missions: [{ missionId: "mis_private_001", tasks: [
      sourceTask({ agentId: "evolution-agent" }),
      sourceTask({ taskId: "tsk_bad_status", status: "invented_status" }),
    ] }],
    evidence: [
      sourceEvidence({ sourceLocation: "https://example.org/report?access_token=private-secret-value" }),
    ],
    invocations: [sourceInvocation({ status: "untracked_status" })],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.tasks.length, 0);
  assert.equal(result.evidence.length, 0);
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(result.skipped.tasks.length, 2);
  assert.equal(result.skipped.evidence.length, 1);
  assert.equal(result.skipped.modelInvocations.length, 1);
  const skippedJson = JSON.stringify(result.skipped);
  assert.equal(skippedJson.includes("private-secret-value"), false);
  assert.equal(skippedJson.includes("Do not export"), false);
  assert.ok(result.skipped.tasks.every(item => item.reasonCode));
});

test("projection bounds source reads and reports task rows omitted by the selected limit", () => {
  const core = fixtureCore({
    missions: [{
      missionId: "mis_private_001",
      tasks: [sourceTask(), sourceTask({ taskId: "tsk_private_002" })],
    }],
    evidence: [],
    invocations: [],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project({
    missionLimit: 10_000,
    taskLimit: 1,
    evidenceLimit: -5,
    invocationLimit: 500,
  });
  assert.deepEqual(core.calls, [
    ["listMissions", 100],
    ["listEvidence", null, 1],
    ["listModelInvocations", { limit: 200 }],

    ["listRuns", { limit: 200 }],
    ["listRiskVetoes", { missionId: "mis_private_001", limit: 200 }],
    ["listTrace", { missionId: "mis_private_001", limit: 200 }],
    ["listArtifacts", "mis_private_001"],
  ]);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.summary.tasks.sourceRows, 2);
  assert.equal(result.summary.tasks.omittedByLimit, 1);
});


test("Node Agent OS creates a completed receipt only from the matching persisted run, artifact, checkpoint, invocation and independent audit trace", () => {
  const run = {
    runId: "run_receipt_01", taskId: "tsk_private_001", agentId: "data-scout",
    status: "completed", startedAt: createdAt, finishedAt: futureAt,
  };
  const task = sourceTask({
    status: "completed", completedAt: futureAt,
    output: { evidenceFactIds: ["fin_private_001"] },
    outputHash: "sha256:" + "d".repeat(64),
  });
  const traceRows = [
    { traceId: "trace-completed", taskId: task.taskId, agentId: "data-scout", eventType: "task.completed", details: { runId: run.runId, artifactId: "art_receipt_01" }, createdAt: futureAt },
    { traceId: "trace-audit-old", taskId: task.taskId, agentId: "risk-auditor", eventType: "task.verified", details: { runId: "previous-run" }, createdAt: "2026-12-06T11:00:30.000Z" },
    { traceId: "trace-audit", taskId: task.taskId, agentId: "risk-auditor", eventType: "task.verified", details: { runId: run.runId }, createdAt: "2026-12-06T11:01:00.000Z" },
  ];
  const core = fixtureCore({
    missions: [{ missionId: task.missionId, tasks: [task] }],
    evidence: [sourceEvidence()],
    runs: [run],
    traces: traceRows,
    artifacts: [{
      artifactId: "art_receipt_01", missionId: task.missionId, taskId: task.taskId,
      artifactType: "agent_result", contentHash: task.outputHash, createdAt: futureAt,
    }],
    checkpoints: [{
      checkpointId: "ckpt_receipt_01", taskId: task.taskId, runId: run.runId,
      agentId: "data-scout", createdAt: "2026-12-06T10:30:00.000Z",
    }],
    invocations: [sourceInvocation({
      runId: "infer_receipt_01", sourceRuntime: "node-agent-os",
      sourceTaskId: task.taskId, sourceStepId: "research",
      createdAt: "2026-12-06T10:20:00.000Z",
    })],
    toolInvocations: [
      {
        invocationId: "tool-invoke-01", taskId: task.taskId, runId: run.runId,
        agentId: "data-scout", toolId: "finance.public_search", stepNumber: 1,
        status: "succeeded", startedAt: "2026-12-06T10:10:00.000Z",
        finishedAt: "2026-12-06T10:12:00.000Z",
      },
      {
        invocationId: "tool-invoke-wrong-run", taskId: task.taskId, runId: "run_previous",
        agentId: "data-scout", toolId: "finance.public_search", stepNumber: 2,
        status: "succeeded", startedAt: "2026-12-06T10:15:00.000Z",
        finishedAt: "2026-12-06T10:16:00.000Z",
      },
      {
        invocationId: "tool-invoke-wrong-owner", taskId: task.taskId, runId: run.runId,
        agentId: "risk-auditor", toolId: "risk.artifact.verify", stepNumber: 3,
        status: "succeeded", startedAt: "2026-12-06T10:17:00.000Z",
        finishedAt: "2026-12-06T10:18:00.000Z",
      },
      {
        invocationId: "tool-invoke-running", taskId: task.taskId, runId: run.runId,
        agentId: "data-scout", toolId: "finance.source_fetch", stepNumber: 4,
        status: "running", startedAt: "2026-12-06T10:19:00.000Z",
        finishedAt: null,
      },
    ],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date("2026-12-06T11:02:00.000Z") }).project();
  assert.equal(result.executionReceipts.length, 1);
  const receipt = result.executionReceipts[0];
  assert.equal(validateExecutionReceiptEnvelope(receipt), true);
  assert.equal(receipt.sourceRuntime, "node-agent-os");
  assert.deepEqual(receipt.receiptRef, { runtime: "node-agent-os", kind: "execution-receipt", id: "receipt_run_receipt_01" });
  assert.deepEqual(receipt.taskRef, { runtime: "node-agent-os", kind: "task", id: task.taskId });
  assert.deepEqual(receipt.runRef, { runtime: "node-agent-os", kind: "run", id: run.runId });
  assert.equal(receipt.agentId, "data-scout");
  assert.equal(receipt.outcome, "completed");
  assert.equal(receipt.resultRef.id, "art_receipt_01");
  assert.deepEqual(receipt.modelInvocationRefs, [{ runtime: "node-agent-os", kind: "model-invocation", id: "infer_receipt_01" }]);
  assert.deepEqual(receipt.checkpointRefs, [{ runtime: "node-agent-os", kind: "checkpoint", id: "ckpt_receipt_01" }]);
  assert.deepEqual(receipt.evidenceRefs, [{ runtime: "node-agent-os", kind: "evidence", id: "fin_private_001" }]);
  assert.deepEqual(receipt.toolInvocationRefs, [
    { runtime: "node-agent-os", kind: "tool-invocation", id: "tool-invoke-01" },
  ]);
  assert.equal(receipt.verificationStatus, "passed");
  assert.equal(receipt.reviewerAgentId, "risk-auditor");
  assert.equal(receipt.verificationRef.id, "trace-audit");
  assert.equal(receipt.recordedAtUtc, "2026-12-06T11:01:00.000Z");
  assert.equal(result.summary.executionReceipts.projected, 1);
  assert.equal(result.metadataCoverage.toolInvocations, "persisted_source_owned_metadata_refs; payloads_not_exported");
  assert.deepEqual(
    core.calls.filter(([name]) => name === "listToolInvocations"),
    [["listToolInvocations", { runId: run.runId, limit: 12 }]],
    "tool invocation reads are bounded to the exact source run rather than a global recent-call window",
  );
  const serialized = JSON.stringify(receipt);
  for (const privateValue of ["Do not export", "unstructured provider error", "privateQuery"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("Node Agent OS distinguishes failed, interrupted and waiting runs and skips active or uncorrelated runs", () => {
  const task = sourceTask({ status: "queued", completedAt: null });
  const waitAt = "2026-12-06T11:02:00.000Z";
  const noTraceAt = "2026-12-06T11:03:00.000Z";
  const runs = [
    { runId: "run-failed", taskId: task.taskId, agentId: task.agentId, status: "failed", startedAt: createdAt, finishedAt: futureAt },
    { runId: "run-recovered", taskId: task.taskId, agentId: task.agentId, status: "recovered", startedAt: createdAt, finishedAt: "2026-12-06T11:01:00.000Z" },
    { runId: "run-waiting", taskId: task.taskId, agentId: task.agentId, status: "completed", startedAt: createdAt, finishedAt: waitAt },
    { runId: "run-active", taskId: task.taskId, agentId: task.agentId, status: "running", startedAt: createdAt, finishedAt: null },
    { runId: "run-missing-trace", taskId: task.taskId, agentId: task.agentId, status: "completed", startedAt: createdAt, finishedAt: noTraceAt },
  ];
  const core = fixtureCore({
    missions: [{ missionId: task.missionId, tasks: [task] }],
    runs,
    traces: [
      { traceId: "trace-wait", taskId: task.taskId, agentId: task.agentId, eventType: "task.waiting_for_children", details: { runId: "run-waiting" }, createdAt: waitAt },
    ],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(noTraceAt) }).project();
  assert.deepEqual(result.executionReceipts.map((item) => [item.runRef.id, item.outcome, item.errorCode]), [
    ["run-failed", "failed", "task_failed"],
    ["run-recovered", "interrupted", "lease_expired"],
    ["run-waiting", "waiting_for_children", undefined],
  ]);
  assert.equal(result.skipped.executionReceipts.length, 2);
});

test("projection requires explicit read adapters and has no write API", () => {
  assert.throws(
    () => createNodeAgentOSHandoffProjection({ core: {} }),
    /requires mission, risk-veto, run, trace, artifact, checkpoint, evidence and model-invocation read adapters/,
  );
  const core = fixtureCore({ evidence: [], invocations: [], missions: [] });
  const projection = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) });
  assert.deepEqual(Object.keys(projection), ["project"]);
  assert.equal(typeof projection.project, "function");
});
