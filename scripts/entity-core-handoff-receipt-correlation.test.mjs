import assert from "node:assert/strict";
import test from "node:test";
import {
  createTaskHandoffEnvelope,
  createExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";
import {
  correlateBrowserAgentMissionReceipts,
  correlateNodeAgentMissionReceipts,
  createEntityCoreMissionTerminalReceipt,
} from "../src/entity-core-handoff-receipt-correlation.mjs";

const createdAt = "2026-12-07T10:00:00.000Z";
const endedAt = "2026-12-07T10:05:00.000Z";
const recordedAt = "2026-12-07T10:06:00.000Z";

function sourceTask(overrides = {}) {
  return {
    taskId: "entity-task-01",
    coordinationMessageId: "coord-message-01",
    linkedMissionId: "browser-mission-01",
    status: "delegated",
    ...overrides,
  };
}

function message(overrides = {}) {
  return {
    messageId: "coord-message-01",
    senderSystem: "entity-core",
    senderId: "entity-core",
    recipientSystem: "agent-os",
    recipientId: "commander",
    messageType: "handoff",
    status: "completed",
    entityTaskRef: "entity-task-01",
    missionRef: "browser-mission-01",
    ...overrides,
  };
}

function mission(overrides = {}) {
  return {
    missionId: "browser-mission-01",
    scope: "finance_only",
    sourceEntityTaskId: "entity-task-01",
    sourceCoordinationMessageId: "coord-message-01",
    tasks: [{ taskId: "browser-task-01", agentId: "data-scout", taskType: "finance_research", status: "completed" }],
    ...overrides,
  };
}

function taskHandoff(id, overrides = {}) {
  return createTaskHandoffEnvelope({
    sourceRuntime: "browser-agent-os",
    taskRef: { runtime: "browser-agent-os", kind: "task", id },
    missionRef: { runtime: "browser-agent-os", kind: "mission", id: "browser-mission-01" },
    originRef: {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-01" },
      coordinationMessageId: "coord-message-01",
    },
    requesterAgentId: "commander",
    assignedAgentIds: ["data-scout"],
    taskType: "finance_research",
    inputContractId: "browser-agent-os.input.v1",
    inputHash: "sha256:" + "a".repeat(64),
    status: "completed",
    handoffState: "completed",
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt,
    updatedAt: endedAt,
    ...overrides,
  });
}

function receipt(id, taskId, overrides = {}) {
  return createExecutionReceiptEnvelope({
    sourceRuntime: "browser-agent-os",
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt_" + id },
    taskRef: { runtime: "browser-agent-os", kind: "task", id: taskId },
    runRef: { runtime: "browser-agent-os", kind: "run", id },
    agentId: "data-scout",
    outcome: "completed",
    startedAtUtc: createdAt,
    endedAtUtc: endedAt,
    recordedAtUtc: recordedAt,
    resultHash: "sha256:" + "b".repeat(64),
    modelInvocationRefs: [],
    toolInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs: [],
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
    verificationRef: { runtime: "browser-agent-os", kind: "verification", id: "verification_" + id },
    verificationAtUtc: recordedAt,
    ...overrides,
  });
}

function projection({
  tasks,
  executionReceipts,
  riskVetoes = [],
  taskOmitted = 0,
  receiptOmitted = 0,
  riskVetoOmitted = 0,
  skippedTasks = [],
  skippedReceipts = [],
  skippedRiskVetoes = [],
} = {}) {
  return {
    sourceRuntime: "browser-agent-os",
    readOnly: true,
    generatedAt: recordedAt,
    tasks: tasks ?? [taskHandoff("browser-task-01")],
    executionReceipts: executionReceipts ?? [receipt("run-01", "browser-task-01")],
    riskVetoes,
    summary: {
      tasks: { omittedByLimit: taskOmitted },
      executionReceipts: { omittedByLimit: receiptOmitted },
      riskVetoes: { omittedByLimit: riskVetoOmitted },
    },
    skipped: {
      tasks: skippedTasks,
      executionReceipts: skippedReceipts,
      riskVetoes: skippedRiskVetoes,
    },
  };
}

function correlate(overrides = {}) {
  return correlateBrowserAgentMissionReceipts({
    sourceTask: sourceTask(),
    message: message(),
    mission: mission(),
    handoffProjection: projection(),
    ...overrides,
  });
}

function nodeDispatchReceipt(overrides = {}) {
  return {
    receiptId: "dispatch_receipt_coord-message-01",
    sourceMessageId: "coord-message-01",
    targetRuntime: "node-agent-os",
    targetMissionRef: { runtime: "node-agent-os", kind: "mission", id: "node-mission-01" },
    ...overrides,
  };
}

function nodeTaskHandoff(id = "node-task-01", overrides = {}) {
  return createTaskHandoffEnvelope({
    sourceRuntime: "node-agent-os",
    taskRef: { runtime: "node-agent-os", kind: "task", id },
    missionRef: { runtime: "node-agent-os", kind: "mission", id: "node-mission-01" },
    originRef: {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-01" },
      coordinationMessageId: "coord-message-01",
    },
    requesterAgentId: "commander",
    assignedAgentIds: ["data-scout"],
    taskType: "finance_research",
    inputContractId: "node-agent-os.input.v1",
    inputHash: "sha256:" + "c".repeat(64),
    status: "completed",
    handoffState: "completed",
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt,
    updatedAt: endedAt,
    ...overrides,
  });
}

function nodeExecutionReceipt(id = "node-run-01", taskId = "node-task-01", overrides = {}) {
  return createExecutionReceiptEnvelope({
    sourceRuntime: "node-agent-os",
    receiptRef: { runtime: "node-agent-os", kind: "execution-receipt", id: "node-receipt_" + id },
    taskRef: { runtime: "node-agent-os", kind: "task", id: taskId },
    runRef: { runtime: "node-agent-os", kind: "run", id },
    agentId: "data-scout",
    outcome: "completed",
    startedAtUtc: createdAt,
    endedAtUtc: endedAt,
    recordedAtUtc: recordedAt,
    resultHash: "sha256:" + "d".repeat(64),
    modelInvocationRefs: [],
    toolInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs: [],
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
    verificationRef: { runtime: "node-agent-os", kind: "verification", id: "node-verification_" + id },
    verificationAtUtc: recordedAt,
    ...overrides,
  });
}

function nodeMission(overrides = {}) {
  return mission({
    missionId: "node-mission-01",
    targetRuntime: "node-agent-os",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-01",
    tasks: [{
      taskId: "node-task-01",
      agentId: "data-scout",
      taskType: "finance_research",
      status: "completed",
    }],
    ...overrides,
  });
}

function nodeProjection(overrides = {}) {
  return {
    ...projection(),
    sourceRuntime: "node-agent-os",
    tasks: [nodeTaskHandoff()],
    executionReceipts: [nodeExecutionReceipt()],
    riskVetoes: [{
      vetoId: "node-veto-01",
      missionRef: { runtime: "node-agent-os", kind: "mission", id: "node-mission-01" },
      taskId: "node-task-01",
      issuedByAgentId: "risk-auditor",
      critical: false,
      status: "resolved",
    }],
    ...overrides,
  };
}

test("correlates exact accepted Entity Core task, Coordination Bus message, Browser Agent OS task and execution receipt", () => {
  const result = correlate();
  assert.equal(result.version, 1);
  assert.equal(result.sourceTaskId, "entity-task-01");
  assert.equal(result.coordinationMessageId, "coord-message-01");
  assert.equal(result.missionId, "browser-mission-01");
  assert.deepEqual(result.targetTaskIds, ["browser-task-01"]);
  assert.equal(result.targetTaskCount, 1);
  assert.equal(result.correlatedTaskCount, 1);
  assert.equal(result.taskCoverage, "complete");
  assert.equal(result.receiptCoverage, "complete");
  assert.equal(result.receiptCount, 1);
  assert.equal(result.riskVetoCoverage, "complete");
  assert.deepEqual(result.receipts, [{
    targetTaskId: "browser-task-01",
    receiptId: "receipt_run-01",
    runId: "run-01",
    agentId: "data-scout",
    taskType: "finance_research",
    outcome: "completed",
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
    verificationRefId: "verification_run-01",
    verificationAtUtc: recordedAt,
    endedAtUtc: endedAt,
    recordedAtUtc: recordedAt,
    resultHash: "sha256:" + "b".repeat(64),
    resultArtifactId: null,
  }]);
});

test("correlates Node Agent OS terminal receipts with the exact native-confirmed source dispatch", () => {
  const result = correlateNodeAgentMissionReceipts({
    sourceTask: sourceTask({ linkedMissionId: "node-mission-01" }),
    message: message({ recipientSystem: "node-agent-os", missionRef: "node-mission-01" }),
    dispatchReceipt: nodeDispatchReceipt(),
    mission: nodeMission(),
    handoffProjection: nodeProjection(),
  });
  assert.equal(result.targetRuntime, "node-agent-os");
  assert.equal(result.missionId, "node-mission-01");
  assert.equal(result.taskCoverage, "complete");
  assert.equal(result.receiptCoverage, "complete");
  assert.equal(result.closeoutAssessment.ready, true);
  assert.equal(result.closeoutAssessment.verifiedSpecialistTaskCount, 1);
  assert.equal(result.riskVetoCoverage, "complete");
});

test("Node terminal correlation rejects a mission bound to a different accepted dispatch receipt", () => {
  assert.throws(() => correlateNodeAgentMissionReceipts({
    sourceTask: sourceTask({ linkedMissionId: "node-mission-01" }),
    message: message({ recipientSystem: "node-agent-os", missionRef: "node-mission-01" }),
    dispatchReceipt: nodeDispatchReceipt({ receiptId: "dispatch_receipt_other" }),
    mission: nodeMission(),
    handoffProjection: nodeProjection(),
  }), (error) => error.code === "mission_dispatch_origin_mismatch");
});

test("an empty Node mission remains not ready and cannot be treated as an accomplished job", () => {
  const result = correlateNodeAgentMissionReceipts({
    sourceTask: sourceTask({ linkedMissionId: "node-mission-01" }),
    message: message({ recipientSystem: "node-agent-os", missionRef: "node-mission-01" }),
    dispatchReceipt: nodeDispatchReceipt(),
    mission: nodeMission({ status: "queued", tasks: [] }),
    handoffProjection: nodeProjection({ tasks: [], executionReceipts: [], riskVetoes: [] }),
  });
  assert.equal(result.taskCoverage, "complete");
  assert.equal(result.receiptCoverage, "complete");
  assert.equal(result.closeoutAssessment.ready, false);
  assert.ok(result.closeoutAssessment.reasons.includes("no_specialist_tasks_to_verify"));
});

test("does not correlate a message, mission or target runtime with a different source task", () => {
  assert.throws(() => correlate({
    sourceTask: sourceTask({ taskId: "entity-task-other" }),
  }), /does not match the source task/);
  assert.throws(() => correlate({
    message: message({ messageId: "coord-message-other" }),
  }), /does not match the source task/);
  assert.throws(() => correlate({
    mission: mission({ sourceEntityTaskId: "entity-task-other" }),
  }), /does not identify this exact source task/);
  assert.throws(() => correlate({
    mission: mission({ sourceCoordinationMessageId: "coord-message-other" }),
  }), /does not identify this exact source task/);
  assert.throws(() => correlate({
    message: message({ status: "read" }),
  }), /does not match the source task/);
});

test("target specialist tasks must point to the exact originating Entity Core task and accepted message", () => {
  assert.throws(() => correlate({
    handoffProjection: projection({
      tasks: [taskHandoff("browser-task-01", {
        originRef: {
          sourceTaskRef: { runtime: "entity-core", kind: "task", id: "other-entity-task" },
          coordinationMessageId: "coord-message-01",
        },
      })],
    }),
  }), /does not identify this exact Entity Core task/);
  assert.throws(() => correlate({
    handoffProjection: projection({
      tasks: [taskHandoff("browser-task-01", {
        originRef: {
          sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-01" },
          coordinationMessageId: "other-coordination-message",
        },
      })],
    }),
  }), /does not identify this exact Entity Core task/);
  const partial = correlate({
    mission: mission({ tasks: [
      { taskId: "browser-task-01" },
      { taskId: "browser-task-02" },
    ] }),
    handoffProjection: projection({
      tasks: [
        taskHandoff("browser-task-01"),
        taskHandoff("browser-task-02", { originRef: undefined }),
      ],
      executionReceipts: [receipt("run-01", "browser-task-01")],
    }),
  });
  assert.equal(partial.targetTaskCount, 2);
  assert.equal(partial.correlatedTaskCount, 1);
  assert.equal(partial.taskCoverage, "partial");
  assert.equal(partial.receiptCoverage, "partial");
  assert.equal(partial.receiptCount, 1);
});

test("rejects malformed or duplicate target tasks, receipts and wrong assigned-agent receipts", () => {
  assert.throws(() => correlate({
    handoffProjection: projection({ tasks: [
      taskHandoff("browser-task-01"),
      taskHandoff("browser-task-01"),
    ] }),
    mission: mission({ tasks: [
      { taskId: "browser-task-01" },
      { taskId: "browser-task-01" },
    ] }),
  }), /duplicate task IDs/);
  assert.throws(() => correlate({
    handoffProjection: projection({
      executionReceipts: [
        receipt("run-01", "browser-task-01"),
        receipt("run-01", "browser-task-01"),
      ],
    }),
  }), /duplicate receipt or run references/);
  assert.throws(() => correlate({
    handoffProjection: projection({
      executionReceipts: [receipt("run-wrong-agent", "browser-task-01", { agentId: "quant-strategist" })],
    }),
  }), /does not match the assigned target specialist/);
});

test("omits receipts outside the exact linked target mission tasks", () => {
  const otherTask = createTaskHandoffEnvelope({
    sourceRuntime: "browser-agent-os",
    taskRef: { runtime: "browser-agent-os", kind: "task", id: "other-mission-task" },
    missionRef: { runtime: "browser-agent-os", kind: "mission", id: "other-mission" },
    requesterAgentId: "commander",
    assignedAgentIds: ["quant-strategist"],
    taskType: "finance_calculation",
    inputContractId: "browser-agent-os.input.v1",
    inputHash: "sha256:" + "c".repeat(64),
    status: "completed",
    handoffState: "completed",
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt,
    updatedAt: endedAt,
  });
  const otherReceipt = createExecutionReceiptEnvelope({
    ...receipt("run-other", "other-mission-task"),
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt_run-other" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "run-other" },
    agentId: "quant-strategist",
  });
  const result = correlate({
    handoffProjection: projection({
      tasks: [taskHandoff("browser-task-01"), otherTask],
      executionReceipts: [receipt("run-01", "browser-task-01"), otherReceipt],
    }),
  });
  assert.equal(result.receiptCount, 1);
  assert.equal(result.receipts[0].runId, "run-01");
});

test("marks incomplete projection coverage without promoting missing target rows to receipts", () => {
  const result = correlate({
    mission: mission({ tasks: [
      { taskId: "browser-task-01" },
      { taskId: "browser-task-02" },
    ] }),
    handoffProjection: projection({
      taskOmitted: 1,
    }),
  });
  assert.equal(result.targetTaskCount, 2);
  assert.equal(result.correlatedTaskCount, 1);
  assert.equal(result.taskCoverage, "partial");
  assert.equal(result.receiptCount, 1);
  assert.equal(result.receiptCoverage, "partial");
});

test("does not leak task objectives, source text, artifact content, workspace or private memory", () => {
  const serialized = JSON.stringify(correlate());
  for (const privateValue of [
    "PRIVATE ENTITY REQUEST", "PRIVATE MISSION OBJECTIVE",
    "PRIVATE SOURCE EXCERPT", "PRIVATE ARTIFACT CONTENT",
    "PRIVATE MODEL PROMPT", "PRIVATE AGENT MEMORY",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("closeout requires every target task to have a terminal receipt and a passed independent Risk Auditor review", () => {
  const unverified = correlate({
    handoffProjection: projection({
      executionReceipts: [receipt("run-unverified", "browser-task-01", {
        verificationStatus: "failed",
      })],
    }),
  });
  assert.equal(unverified.receiptCoverage, "complete");
  assert.equal(unverified.closeoutAssessment.ready, false);
  assert.ok(unverified.closeoutAssessment.reasons.includes("independent_risk_auditor_verification_incomplete"));

  const noReceipt = correlate({
    mission: mission({ tasks: [
      { taskId: "browser-task-01", agentId: "data-scout", taskType: "finance_research", status: "completed" },
      { taskId: "browser-task-02", agentId: "quant-strategist", taskType: "finance_calculation", status: "completed" },
    ] }),
    handoffProjection: projection({
      tasks: [
        taskHandoff("browser-task-01"),
        taskHandoff("browser-task-02", {
          assignedAgentIds: ["quant-strategist"],
          taskType: "finance_calculation",
        }),
      ],
      executionReceipts: [receipt("run-01", "browser-task-01")],
    }),
  });
  assert.equal(noReceipt.taskCoverage, "complete");
  assert.equal(noReceipt.receiptCoverage, "partial");
  assert.equal(noReceipt.closeoutAssessment.ready, false);
  assert.ok(noReceipt.closeoutAssessment.reasons.includes("terminal_execution_receipt_coverage_incomplete"));
});

test("latest terminal receipt wins when a target task has an earlier failed execution attempt", () => {
  const earlierFailure = receipt("run-old", "browser-task-01", {
    outcome: "failed",
    verificationStatus: "not_recorded",
    errorCode: "synthetic_failure",
    reviewerAgentId: null,
    verificationRef: null,
    verificationAtUtc: null,
    recordedAtUtc: "2026-12-07T10:04:00.000Z",
    endedAtUtc: "2026-12-07T10:03:00.000Z",
    resultHash: null,
  });
  const latestSuccess = receipt("run-new", "browser-task-01", {
    recordedAtUtc: "2026-12-07T10:09:00.000Z",
    endedAtUtc: "2026-12-07T10:08:00.000Z",
    verificationAtUtc: "2026-12-07T10:09:00.000Z",
  });
  const result = correlate({
    handoffProjection: projection({ executionReceipts: [earlierFailure, latestSuccess] }),
  });
  assert.equal(result.receiptCoverage, "complete");
  assert.equal(result.closeoutAssessment.ready, true);
  assert.equal(result.closeoutAssessment.terminalReceiptCount, 1);
});

test("an open critical Risk Auditor veto or incomplete veto projection blocks closeout", () => {
  const vetoed = correlate({
    handoffProjection: projection({
      riskVetoes: [{
        vetoId: "veto-open-1",
        taskId: null,
        issuedByAgentId: "risk-auditor",
        critical: true,
        status: "open",
        createdAt: recordedAt,
      }],
    }),
  });
  assert.equal(vetoed.closeoutAssessment.ready, false);
  assert.equal(vetoed.closeoutAssessment.openCriticalVetoCount, 1);
  assert.ok(vetoed.closeoutAssessment.reasons.includes("critical_risk_veto_open"));

  const truncated = correlate({
    handoffProjection: projection({ riskVetoOmitted: 1 }),
  });
  assert.equal(truncated.riskVetoCoverage, "partial");
  assert.equal(truncated.closeoutAssessment.ready, false);
  assert.ok(truncated.closeoutAssessment.reasons.includes("risk_veto_projection_incomplete"));
});

test("creates a deterministic source-owned mission terminal receipt only from a ready closeout assessment", async () => {
  const receiptSummary = correlate();
  const input = {
    sourceTaskId: "entity-task-01",
    coordinationMessageId: "coord-message-01",
    missionId: "browser-mission-01",
    receiptSummary,
    recordedAtUtc: recordedAt,
  };
  const first = await createEntityCoreMissionTerminalReceipt(input);
  const repeated = await createEntityCoreMissionTerminalReceipt(input);
  assert.equal(first.receiptId, repeated.receiptId);
  assert.equal(first.resultHash, repeated.resultHash);
  assert.equal(first.outcome, "completed");
  assert.equal(first.sourceTaskRef.runtime, "entity-core");
  assert.equal(first.targetMissionRef.id, "browser-mission-01");
  assert.equal(first.receiptCount, 1);
  assert.equal(first.openCriticalVetoCount, 0);
  await assert.rejects(() => createEntityCoreMissionTerminalReceipt({
    ...input,
    sourceTaskId: "different-source-task",
  }), /complete, source-linked, Risk-verified mission closeout/);

  const blockedSummary = correlate({
    handoffProjection: projection({ riskVetoes: [{
      vetoId: "veto-open-2",
      taskId: "browser-task-01",
      issuedByAgentId: "risk-auditor",
      critical: true,
      status: "open",
      createdAt: recordedAt,
    }] }),
  });
  await assert.rejects(() => createEntityCoreMissionTerminalReceipt({
    ...input,
    receiptSummary: blockedSummary,
  }), /complete, source-linked, Risk-verified mission closeout/);
});


test("a completed Risk Auditor review task is counted separately from verified specialist deliverables", () => {
  const result = correlate({
    mission: mission({ tasks: [
      { taskId: "browser-task-01", agentId: "data-scout", taskType: "finance_research", status: "completed" },
      { taskId: "browser-task-02", agentId: "risk-auditor", taskType: "risk_review", status: "completed" },
    ] }),
    handoffProjection: projection({
      tasks: [
        taskHandoff("browser-task-01"),
        taskHandoff("browser-task-02", {
          assignedAgentIds: ["risk-auditor"],
          taskType: "risk_review",
        }),
      ],
      executionReceipts: [
        receipt("run-specialist", "browser-task-01"),
        receipt("run-risk-review", "browser-task-02", {
          agentId: "risk-auditor",
          verificationStatus: "not_recorded",
          reviewerAgentId: null,
          verificationRef: null,
          verificationAtUtc: null,
        }),
      ],
    }),
  });
  assert.equal(result.closeoutAssessment.ready, true);
  assert.equal(result.closeoutAssessment.specialistTaskCount, 1);
  assert.equal(result.closeoutAssessment.verifiedSpecialistTaskCount, 1);
  assert.equal(result.closeoutAssessment.riskReviewTaskCount, 1);
  assert.equal(result.closeoutAssessment.completedRiskReviewTaskCount, 1);
});

test("an executable Risk Auditor task that is not a risk_review blocks terminal closeout", () => {
  const result = correlate({
    mission: mission({ tasks: [
      { taskId: "browser-task-01", agentId: "data-scout", taskType: "finance_research", status: "completed" },
      { taskId: "browser-task-02", agentId: "risk-auditor", taskType: "general_review", status: "completed" },
    ] }),
    handoffProjection: projection({
      tasks: [
        taskHandoff("browser-task-01"),
        taskHandoff("browser-task-02", {
          assignedAgentIds: ["risk-auditor"],
          taskType: "general_review",
        }),
      ],
      executionReceipts: [
        receipt("run-specialist", "browser-task-01"),
        receipt("run-risk-misc", "browser-task-02", {
          agentId: "risk-auditor",
          verificationStatus: "not_recorded",
          reviewerAgentId: null,
          verificationRef: null,
          verificationAtUtc: null,
        }),
      ],
    }),
  });
  assert.equal(result.closeoutAssessment.ready, false);
  assert.ok(result.closeoutAssessment.reasons.includes("unsupported_risk_auditor_task_type"));
});


test("valid but incomplete result evidence or Risk verification blocks terminal closeout", () => {
  // A completed shared receipt needs either a result hash or a deliverable
  // reference. Keep the envelope valid while proving Entity Core independently
  // requires the stronger SHA-256 result hash for terminal mission closeout.
  const noResultHashReceipt = receipt("run-no-hash", "browser-task-01", {
    resultHash: null,
    resultRef: {
      runtime: "browser-agent-os",
      kind: "artifact",
      id: "artifact-no-hash",
    },
  });
  const noResultHash = correlate({
    handoffProjection: projection({
      executionReceipts: [noResultHashReceipt],
    }),
  });
  assert.equal(noResultHash.closeoutAssessment.ready, false);
  assert.ok(noResultHash.closeoutAssessment.reasons.includes("target_execution_result_hash_missing"));

  // A pending review is a valid receipt state, but it cannot satisfy the
  // source closeout requirement for passed, independently timestamped review.
  const noVerificationTimestampReceipt = receipt("run-no-verification-time", "browser-task-01", {
    verificationStatus: "pending",
    reviewerAgentId: null,
    verificationRef: null,
    verificationAtUtc: null,
  });
  const noVerificationTimestamp = correlate({
    handoffProjection: projection({
      executionReceipts: [noVerificationTimestampReceipt],
    }),
  });
  assert.equal(noVerificationTimestamp.closeoutAssessment.ready, false);
  assert.ok(noVerificationTimestamp.closeoutAssessment.reasons.includes("independent_risk_auditor_verification_incomplete"));
});

test("Risk veto projection accepts only Risk Auditor authorship and this mission task lineage", () => {
  assert.throws(() => correlate({
    handoffProjection: projection({
      riskVetoes: [{
        vetoId: "veto-wrong-author",
        taskId: null,
        issuedByAgentId: "commander",
        critical: true,
        status: "open",
        createdAt: recordedAt,
      }],
    }),
  }), /must be issued by the Risk Auditor/);
  assert.throws(() => correlate({
    handoffProjection: projection({
      riskVetoes: [{
        vetoId: "veto-other-task",
        taskId: "task-from-another-mission",
        issuedByAgentId: "risk-auditor",
        critical: true,
        status: "open",
        createdAt: recordedAt,
      }],
    }),
  }), /must identify a task in this exact finance mission/);
});
