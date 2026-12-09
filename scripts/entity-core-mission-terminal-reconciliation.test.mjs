import assert from "node:assert/strict";
import test from "node:test";
import {
  createTaskHandoffEnvelope,
  createExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";
import {
  createEntityLinkedMissionFailureDiagnostics,
  reconcileEntityCoreMissionTerminalReceipt,
} from "../src/entity-core-mission-terminal-reconciliation.mjs";

const startedAt = "2026-12-06T10:00:00.000Z";
const endedAt = "2026-12-06T10:05:00.000Z";
const recordedAt = "2026-12-06T10:06:00.000Z";

function sourceTask(overrides = {}) {
  return {
    taskId: "entity-task-01",
    status: "waiting-for-approval",
    coordinationMessageId: "coord-message-01",
    linkedMissionId: null,
    linkedMissionProgress: null,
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
function dispatchReceipt(overrides = {}) {
  return {
    receiptId: "dispatch_receipt_coord-message-01",
    sourceMessageId: "coord-message-01",
    sourceRuntime: "entity-core",
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-01" },
    sourceMessageRef: { runtime: "entity-core", kind: "message", id: "coord-message-01" },
    targetRuntime: "browser-agent-os",
    targetRecipientId: "commander",
    outcome: "accepted",
    targetMissionRef: { runtime: "browser-agent-os", kind: "mission", id: "browser-mission-01" },
    decidedAt: recordedAt,
    expiresAt: "2026-12-13T10:00:00.000Z",
    ...overrides,
  };
}
function mission(overrides = {}) {
  return {
    missionId: "browser-mission-01",
    scope: "finance_only",
    status: "running",
    sourceEntityTaskId: "entity-task-01",
    sourceCoordinationMessageId: "coord-message-01",
    tasks: [{
      taskId: "browser-task-01",
      agentId: "data-scout",
      taskType: "finance_research",
      status: "completed",
    }],
    ...overrides,
  };
}
function taskHandoff(id, missionId = "browser-mission-01", overrides = {}) {
  return createTaskHandoffEnvelope({
    sourceRuntime: "browser-agent-os",
    taskRef: { runtime: "browser-agent-os", kind: "task", id },
    missionRef: { runtime: "browser-agent-os", kind: "mission", id: missionId },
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
    createdAt: startedAt,
    updatedAt: endedAt,
    ...overrides,
  });
}
function executionReceipt(id, taskId, overrides = {}) {
  return createExecutionReceiptEnvelope({
    sourceRuntime: "browser-agent-os",
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt_" + id },
    taskRef: { runtime: "browser-agent-os", kind: "task", id: taskId },
    runRef: { runtime: "browser-agent-os", kind: "run", id },
    agentId: "data-scout",
    outcome: "completed",
    startedAtUtc: startedAt,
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
function projection(overrides = {}) {
  return {
    sourceRuntime: "browser-agent-os",
    readOnly: true,
    generatedAt: recordedAt,
    tasks: [taskHandoff("browser-task-01")],
    executionReceipts: [executionReceipt("run-01", "browser-task-01")],
    riskVetoes: [],
    summary: {
      tasks: { omittedByLimit: 0 },
      executionReceipts: { omittedByLimit: 0 },
      riskVetoes: { omittedByLimit: 0 },
    },
    skipped: { tasks: [], executionReceipts: [], riskVetoes: [] },
    ...overrides,
  };
}
function input(overrides = {}) {
  return {
    sourceTask: sourceTask(),
    message: message(),
    dispatchReceipt: dispatchReceipt(),
    mission: mission(),
    handoffProjection: projection(),
    ...overrides,
  };
}

function nodeMessage(overrides = {}) {
  return message({
    recipientSystem: "node-agent-os",
    missionRef: "node-mission-01",
    ...overrides,
  });
}
function nodeDispatchReceipt(overrides = {}) {
  return dispatchReceipt({
    receiptId: "dispatch_receipt_coord-message-01",
    targetRuntime: "node-agent-os",
    targetMissionRef: { runtime: "node-agent-os", kind: "mission", id: "node-mission-01" },
    ...overrides,
  });
}
function nodeMission(overrides = {}) {
  return mission({
    missionId: "node-mission-01",
    targetRuntime: "node-agent-os",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-01",
    status: "queued",
    tasks: [],
    ...overrides,
  });
}
function nodeTaskHandoff() {
  return createTaskHandoffEnvelope({
    sourceRuntime: "node-agent-os",
    taskRef: { runtime: "node-agent-os", kind: "task", id: "node-task-01" },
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
    createdAt: startedAt,
    updatedAt: endedAt,
  });
}
function nodeExecutionReceipt() {
  return createExecutionReceiptEnvelope({
    sourceRuntime: "node-agent-os",
    receiptRef: { runtime: "node-agent-os", kind: "execution-receipt", id: "node-receipt-01" },
    taskRef: { runtime: "node-agent-os", kind: "task", id: "node-task-01" },
    runRef: { runtime: "node-agent-os", kind: "run", id: "node-run-01" },
    agentId: "data-scout",
    outcome: "completed",
    startedAtUtc: startedAt,
    endedAtUtc: endedAt,
    recordedAtUtc: recordedAt,
    resultHash: "sha256:" + "d".repeat(64),
    modelInvocationRefs: [],
    toolInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs: [],
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
    verificationRef: { runtime: "node-agent-os", kind: "verification", id: "node-verification-01" },
    verificationAtUtc: recordedAt,
  });
}
function nodeProjection({ tasks = [nodeTaskHandoff()], executionReceipts = [nodeExecutionReceipt()], riskVetoes = [] } = {}) {
  return {
    sourceRuntime: "node-agent-os",
    readOnly: true,
    generatedAt: recordedAt,
    tasks,
    executionReceipts,
    riskVetoes,
    summary: {
      tasks: { omittedByLimit: 0 },
      executionReceipts: { omittedByLimit: 0 },
      riskVetoes: { omittedByLimit: 0 },
    },
    skipped: { tasks: [], executionReceipts: [], riskVetoes: [] },
  };
}
function nodeInput(overrides = {}) {
  return {
    sourceTask: sourceTask(),
    message: nodeMessage(),
    dispatchReceipt: nodeDispatchReceipt(),
    mission: nodeMission({
      status: "running",
      tasks: [{
        taskId: "node-task-01",
        agentId: "data-scout",
        taskType: "finance_research",
        status: "completed",
      }],
    }),
    handoffProjection: nodeProjection(),
    ...overrides,
  };
}

test("accepted mission receipt reconciliation links the source task and issues a Risk-verified terminal receipt", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(input());
  assert.equal(result.sourceTask.status, "delegated");
  assert.equal(result.sourceTask.coordinationMessageId, "coord-message-01");
  assert.equal(result.sourceTask.linkedMissionId, "browser-mission-01");
  assert.equal(result.missionStatus, "completed");
  assert.equal(result.totalTasks, 1);
  assert.equal(result.completedTasks, 1);
  assert.equal(result.failedTasks, 0);
  assert.equal(result.activeTasks, 0);
  assert.equal(result.receiptSummary.taskCoverage, "complete");
  assert.equal(result.receiptSummary.receiptCoverage, "complete");
  assert.equal(result.receiptSummary.closeoutAssessment.ready, true);
  assert.equal(result.receiptSummary.closeoutAssessment.verifiedSpecialistTaskCount, 1);
  assert.equal(result.terminalReceipt.outcome, "completed");
  assert.equal(result.terminalReceipt.targetTaskCount, 1);
  assert.equal(result.terminalReceipt.receiptCount, 1);
  assert.match(result.terminalReceipt.receiptId, /^mission_execution_[a-f0-9]{32}$/);
  assert.match(result.terminalReceipt.resultHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(result.terminalReceipt.sourceTaskRef, {
    runtime: "entity-core", kind: "task", id: "entity-task-01",
  });
});

test("the same terminal receipt remains byte-for-byte stable on a later reconciliation", async () => {
  const first = await reconcileEntityCoreMissionTerminalReceipt(input());
  const second = await reconcileEntityCoreMissionTerminalReceipt(input({
    sourceTask: {
      ...first.sourceTask,
      linkedMissionProgress: { terminalReceipt: first.terminalReceipt },
    },
    existingTerminalReceipt: first.terminalReceipt,
  }));
  assert.deepEqual(second.terminalReceipt, first.terminalReceipt);
});

test("an owner-confirmed empty Node mission is linked but is explicitly not ready for terminal closeout", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(nodeInput({
    mission: nodeMission({ status: "queued", tasks: [] }),
    handoffProjection: nodeProjection({ tasks: [], executionReceipts: [], riskVetoes: [] }),
  }));
  assert.equal(result.targetRuntime, "node-agent-os");
  assert.equal(result.sourceTask.status, "delegated");
  assert.equal(result.missionId, "node-mission-01");
  assert.equal(result.missionStatus, "queued");
  assert.equal(result.totalTasks, 0);
  assert.equal(result.completedTasks, 0);
  assert.equal(result.terminalReceipt, null);
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("no_specialist_tasks_to_verify"));
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("target_mission_not_closeout_eligible"));
});

test("Node terminal reconciliation issues runtime-native receipt refs only after specialist verification", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(nodeInput());
  assert.equal(result.targetRuntime, "node-agent-os");
  assert.equal(result.sourceTask.status, "delegated");
  assert.equal(result.missionStatus, "completed");
  assert.equal(result.totalTasks, 1);
  assert.equal(result.completedTasks, 1);
  assert.equal(result.receiptSummary.closeoutAssessment.ready, true);
  assert.equal(result.terminalReceipt.targetMissionRef.runtime, "node-agent-os");
  assert.equal(result.terminalReceipt.targetExecutionReceiptRefs[0].targetTaskRef.runtime, "node-agent-os");
  assert.equal(result.terminalReceipt.targetExecutionReceiptRefs[0].receiptRef.runtime, "node-agent-os");
  assert.equal(result.terminalReceipt.targetExecutionReceiptRefs[0].runRef.runtime, "node-agent-os");
});


function nodeSpecialistTask({ taskId, agentId, taskType, inputHash }) {
  return createTaskHandoffEnvelope({
    sourceRuntime: "node-agent-os",
    taskRef: { runtime: "node-agent-os", kind: "task", id: taskId },
    missionRef: { runtime: "node-agent-os", kind: "mission", id: "node-mission-01" },
    originRef: {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-01" },
      coordinationMessageId: "coord-message-01",
    },
    requesterAgentId: "commander",
    assignedAgentIds: [agentId],
    taskType,
    inputContractId: "node-agent-os.input.v1",
    inputHash,
    status: "completed",
    handoffState: "completed",
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt: startedAt,
    updatedAt: endedAt,
  });
}

function nodeSpecialistReceipt({
  taskId, receiptId, runId, agentId, resultHash,
  verificationStatus = "not_recorded",
  reviewerAgentId,
  verificationRefId,
  verificationAtUtc,
}) {
  return createExecutionReceiptEnvelope({
    sourceRuntime: "node-agent-os",
    receiptRef: { runtime: "node-agent-os", kind: "execution-receipt", id: receiptId },
    taskRef: { runtime: "node-agent-os", kind: "task", id: taskId },
    runRef: { runtime: "node-agent-os", kind: "run", id: runId },
    agentId,
    outcome: "completed",
    startedAtUtc: startedAt,
    endedAtUtc: endedAt,
    recordedAtUtc: verificationAtUtc ?? recordedAt,
    resultHash,
    modelInvocationRefs: [],
    toolInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs: [],
    verificationStatus,
    ...(reviewerAgentId ? { reviewerAgentId } : {}),
    ...(verificationRefId ? {
      verificationRef: { runtime: "node-agent-os", kind: "verification", id: verificationRefId },
    } : {}),
    ...(verificationAtUtc ? { verificationAtUtc } : {}),
  });
}

function nodeUxCloseoutInput({ uxVerificationStatus = "passed" } = {}) {
  const uxTaskId = "node-ux-task-01";
  const riskTaskId = "node-ux-risk-01";
  const uxTask = nodeSpecialistTask({
    taskId: uxTaskId,
    agentId: "ux-intelligence",
    taskType: "first_party_experience_review",
    inputHash: "sha256:" + "e".repeat(64),
  });
  const riskTask = nodeSpecialistTask({
    taskId: riskTaskId,
    agentId: "risk-auditor",
    taskType: "risk_review",
    inputHash: "sha256:" + "f".repeat(64),
  });
  const uxReceipt = nodeSpecialistReceipt({
    taskId: uxTaskId,
    receiptId: "node-ux-receipt-01",
    runId: "node-ux-run-01",
    agentId: "ux-intelligence",
    resultHash: "sha256:" + "1".repeat(64),
    verificationStatus: uxVerificationStatus,
    ...(uxVerificationStatus === "passed" ? {
      reviewerAgentId: "risk-auditor",
      verificationRefId: "node-ux-verification-01",
      verificationAtUtc: recordedAt,
    } : {}),
  });
  const riskReceipt = nodeSpecialistReceipt({
    taskId: riskTaskId,
    receiptId: "node-ux-risk-receipt-01",
    runId: "node-ux-risk-run-01",
    agentId: "risk-auditor",
    resultHash: "sha256:" + "2".repeat(64),
  });
  return nodeInput({
    mission: nodeMission({
      status: "running",
      tasks: [
        { taskId: uxTaskId, agentId: "ux-intelligence", taskType: "first_party_experience_review", status: "completed" },
        { taskId: riskTaskId, agentId: "risk-auditor", taskType: "risk_review", status: "completed" },
      ],
    }),
    handoffProjection: nodeProjection({
      tasks: [uxTask, riskTask],
      executionReceipts: [uxReceipt, riskReceipt],
    }),
  });
}

test("Node Entity Core closeout accepts a completed UX Intelligence task only with its separate passed Risk Auditor receipt", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(nodeUxCloseoutInput());
  assert.equal(result.targetRuntime, "node-agent-os");
  assert.equal(result.missionStatus, "completed");
  assert.equal(result.totalTasks, 2);
  assert.equal(result.completedTasks, 2);
  assert.equal(result.failedTasks, 0);
  assert.equal(result.activeTasks, 0);
  assert.equal(result.receiptSummary.taskCoverage, "complete");
  assert.equal(result.receiptSummary.receiptCoverage, "complete");
  assert.equal(result.receiptSummary.closeoutAssessment.ready, true);
  assert.equal(result.receiptSummary.closeoutAssessment.specialistTaskCount, 1);
  assert.equal(result.receiptSummary.closeoutAssessment.verifiedSpecialistTaskCount, 1);
  assert.equal(result.receiptSummary.closeoutAssessment.riskReviewTaskCount, 1);
  assert.equal(result.receiptSummary.closeoutAssessment.completedRiskReviewTaskCount, 1);
  assert.equal(result.terminalReceipt.outcome, "completed");
  assert.equal(result.terminalReceipt.targetTaskCount, 2);
  assert.equal(result.terminalReceipt.receiptCount, 2);
  const uxReceipt = result.terminalReceipt.targetExecutionReceiptRefs.find(item =>
    item.agentId === "ux-intelligence");
  const riskReceipt = result.terminalReceipt.targetExecutionReceiptRefs.find(item =>
    item.agentId === "risk-auditor");
  assert.equal(uxReceipt.taskType, "first_party_experience_review");
  assert.equal(uxReceipt.verificationStatus, "passed");
  assert.equal(uxReceipt.reviewerAgentId, "risk-auditor");
  assert.equal(uxReceipt.verificationRef.id, "node-ux-verification-01");
  assert.equal(riskReceipt.taskType, "risk_review");
  assert.equal(riskReceipt.outcome, "completed");
});

test("Node Entity Core closeout stays blocked when the UX deliverable lacks a passed Risk receipt", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(nodeUxCloseoutInput({
    uxVerificationStatus: "pending",
  }));
  assert.equal(result.missionStatus, "running");
  assert.equal(result.terminalReceipt, null);
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("independent_risk_auditor_verification_incomplete"));
});

test("Node terminal reconciliation rejects a mission whose source dispatch reference is not exact", async () => {
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(nodeInput({
      mission: nodeMission({
        status: "running",
        tasks: [{
          taskId: "node-task-01", agentId: "data-scout",
          taskType: "finance_research", status: "completed",
        }],
        sourceDispatchReceiptId: "dispatch_receipt_wrong",
      }),
    })),
    error => error.code === "mission_origin_mismatch",
  );
});

test("reconciliation rejects source message, source task, receipt and mission mismatches", async () => {
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(input({
      message: message({ entityTaskRef: "entity-task-other" }),
    })),
    error => error.code === "coordination_link_mismatch",
  );
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(input({
      dispatchReceipt: dispatchReceipt({
        sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-other" },
      }),
    })),
    error => error.code === "accepted_dispatch_receipt_mismatch",
  );
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(input({
      dispatchReceipt: dispatchReceipt({ outcome: "rejected", targetMissionRef: null }),
    })),
    error => error.code === "accepted_dispatch_receipt_mismatch",
  );
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(input({
      mission: mission({ sourceCoordinationMessageId: "coord-message-other" }),
    })),
    error => error.code === "mission_origin_mismatch",
  );
});

test("complete task receipts cannot close a mission explicitly blocked by Browser Agent OS", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    mission: mission({ status: "blocked" }),
  }));
  assert.equal(result.receiptSummary.receiptCoverage, "complete");
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("target_mission_not_closeout_eligible"));
  assert.equal(result.missionStatus, "blocked");
  assert.equal(result.terminalReceipt, null);
});

test("a delegated source task cannot be silently relinked to another accepted mission", async () => {
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(input({
      sourceTask: sourceTask({
        status: "delegated",
        linkedMissionId: "browser-mission-other",
      }),
    })),
    error => error.code === "source_mission_mismatch",
  );
});

test("a persisted terminal receipt cannot be followed by an incomplete mission snapshot", async () => {
  const first = await reconcileEntityCoreMissionTerminalReceipt(input());
  await assert.rejects(
    reconcileEntityCoreMissionTerminalReceipt(input({
      mission: mission({ status: "blocked" }),
      sourceTask: {
        ...first.sourceTask,
        linkedMissionProgress: { terminalReceipt: first.terminalReceipt },
      },
      existingTerminalReceipt: first.terminalReceipt,
    })),
    error => error.code === "terminal_receipt_immutable",
  );
});

test("partial target receipt coverage persists a not-ready assessment without issuing a terminal receipt", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    handoffProjection: projection({ executionReceipts: [] }),
  }));
  assert.equal(result.receiptSummary.receiptCoverage, "partial");
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("terminal_execution_receipt_coverage_incomplete"));
  assert.equal(result.terminalReceipt, null);
  assert.match(result.latestSummary, /not ready/i);
});

test("Entity Core preserves bounded cross-runtime failure diagnostics and separates Risk-rejected deliverables", async () => {
  const tasks = [
    { taskId: "browser-task-01", agentId: "data-scout", taskType: "finance_research", status: "completed", verificationStatus: "passed" },
    { taskId: "task-failed", agentId: "data-scout", taskType: "finance_research", status: "failed", verificationStatus: "pending" },
    { taskId: "task-blocked", agentId: "quant-strategist", taskType: "finance_calculation", status: "blocked", verificationStatus: "pending" },
    { taskId: "task-cancelled", agentId: "ux-intelligence", taskType: "first_party_experience_review", status: "cancelled", verificationStatus: "pending" },
    { taskId: "task-review", agentId: "data-scout", taskType: "finance_research", status: "needs_review", verificationStatus: "pending" },
    { taskId: "task-expired", agentId: "quant-strategist", taskType: "finance_calculation", status: "expired", verificationStatus: "pending" },
    { taskId: "task-risk-rejected", agentId: "ux-intelligence", taskType: "news_research", status: "completed", verificationStatus: "failed" },
    { taskId: "task-running", agentId: "data-scout", taskType: "finance_research", status: "running", verificationStatus: "pending" },
    { taskId: "task-unreviewed", agentId: "quant-strategist", taskType: "finance_calculation", status: "completed", verificationStatus: "pending" },
  ];
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    mission: mission({ tasks }),
  }));
  assert.equal(result.sourceTask.status, "delegated");
  assert.equal(result.missionStatus, "running");
  assert.equal(result.totalTasks, 9);
  assert.equal(result.completedTasks, 3);
  assert.equal(result.failedTasks, 5);
  assert.equal(result.activeTasks, 1);
  assert.equal(result.riskRejectedDeliverableCount, 1);
  assert.equal(result.failureDiagnostics.sourceRuntime, "browser-agent-os");
  assert.equal(result.failureDiagnostics.failedTaskCount, 5);
  assert.equal(result.failureDiagnostics.riskRejectedDeliverableCount, 1);
  assert.equal(result.failureDiagnostics.itemCount, 6);
  assert.equal(result.failureDiagnostics.truncated, false);
  assert.deepEqual(new Set(result.failureDiagnostics.items.map(item => item.kind)), new Set([
    "terminal_task_failure", "risk_rejected_deliverable",
  ]));
  assert.equal(result.failureDiagnostics.items.find(item => item.taskId === "task-risk-rejected").status, "completed");
  assert.equal(result.failureDiagnostics.items.find(item => item.taskId === "task-risk-rejected").verificationStatus, "failed");
  assert.equal(result.failureDiagnostics.items.some(item => item.taskId === "task-running"), false);
  assert.equal(result.failureDiagnostics.items.some(item => item.taskId === "task-unreviewed"), false);
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("risk_rejected_deliverable_present"));
  assert.equal(result.terminalReceipt, null);
});

test("Entity Core failure diagnostics cap task details at twenty while preserving full counts", async () => {
  const tasks = Array.from({ length: 25 }, (_, index) => ({
    taskId: "failed-task-" + index,
    agentId: index % 2 === 0 ? "data-scout" : "quant-strategist",
    taskType: index % 2 === 0 ? "finance_research" : "finance_calculation",
    status: "failed",
    verificationStatus: "pending",
  }));
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    mission: mission({ tasks }),
    handoffProjection: projection({ tasks: [], executionReceipts: [] }),
  }));
  assert.equal(result.failedTasks, 25);
  assert.equal(result.failureDiagnostics.failedTaskCount, 25);
  assert.equal(result.failureDiagnostics.itemCount, 25);
  assert.equal(result.failureDiagnostics.items.length, 20);
  assert.equal(result.failureDiagnostics.truncated, true);
  assert.equal(result.failureDiagnostics.items[0].taskId, "failed-task-5");
  assert.equal(result.failureDiagnostics.items.at(-1).taskId, "failed-task-24");
});

test("Node Agent OS uses the same failure diagnostic contract without mixing runtime identities", () => {
  const nodeMissionValue = nodeMission({
    tasks: [
      { taskId: "node-task-failed", agentId: "data-scout", taskType: "finance_research", status: "failed", verificationStatus: "pending" },
      { taskId: "node-task-rejected", agentId: "quant-strategist", taskType: "finance_calculation", status: "completed", verificationStatus: "failed" },
    ],
  });
  const diagnostics = createEntityLinkedMissionFailureDiagnostics(nodeMissionValue, "node-agent-os");
  assert.equal(diagnostics.sourceRuntime, "node-agent-os");
  assert.equal(diagnostics.missionId, "node-mission-01");
  assert.deepEqual(diagnostics.targetTaskIds, ["node-task-failed", "node-task-rejected"]);
  assert.equal(diagnostics.failedTaskCount, 1);
  assert.equal(diagnostics.riskRejectedDeliverableCount, 1);
  assert.deepEqual(diagnostics.items.map(item => item.taskId), ["node-task-failed", "node-task-rejected"]);
});

test("mission-wide Risk vetoes are scoped by their exact target mission", async () => {
  const foreignVeto = await reconcileEntityCoreMissionTerminalReceipt(input({
    handoffProjection: projection({
      riskVetoes: [{
        vetoId: "veto-other-mission", missionRef: { runtime: "browser-agent-os", kind: "mission", id: "browser-mission-other" },
        taskId: null, issuedByAgentId: "risk-auditor", critical: true, status: "open",
      }],
    }),
  }));
  assert.equal(foreignVeto.receiptSummary.riskVetoCoverage, "complete");
  assert.equal(foreignVeto.receiptSummary.riskVetoes.length, 0);
  assert.equal(foreignVeto.receiptSummary.closeoutAssessment.ready, true);
  assert.ok(foreignVeto.terminalReceipt);

  const currentVeto = await reconcileEntityCoreMissionTerminalReceipt(input({
    handoffProjection: projection({
      riskVetoes: [{
        vetoId: "veto-current-mission", missionRef: { runtime: "browser-agent-os", kind: "mission", id: "browser-mission-01" },
        taskId: null, issuedByAgentId: "risk-auditor", critical: true, status: "open",
      }],
    }),
  }));
  assert.equal(currentVeto.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(currentVeto.receiptSummary.closeoutAssessment.reasons.includes("critical_risk_veto_open"));
  assert.equal(currentVeto.terminalReceipt, null);
});

test("a legacy mission-wide Risk veto with no mission reference remains incomplete", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    handoffProjection: projection({
      riskVetoes: [{
        vetoId: "veto-unscoped", taskId: null, issuedByAgentId: "risk-auditor",
        critical: false, status: "closed",
      }],
    }),
  }));
  assert.equal(result.receiptSummary.riskVetoCoverage, "partial");
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("risk_veto_projection_incomplete"));
  assert.equal(result.terminalReceipt, null);
});

test("a skipped execution receipt with an opaque run reference conservatively blocks terminal closeout", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    handoffProjection: projection({
      skipped: {
        tasks: [],
        executionReceipts: [{ sourceRef: "run-unknown-mission", reasonCode: "invalid_receipt" }],
        riskVetoes: [],
      },
    }),
  }));
  assert.equal(result.receiptSummary.receiptCoverage, "partial");
  assert.equal(result.receiptSummary.closeoutAssessment.ready, false);
  assert.ok(result.receiptSummary.closeoutAssessment.reasons.includes("terminal_execution_receipt_coverage_incomplete"));
  assert.equal(result.terminalReceipt, null);
});

test("foreign-mission task and receipt rows are excluded from this source mission", async () => {
  const result = await reconcileEntityCoreMissionTerminalReceipt(input({
    handoffProjection: projection({
      tasks: [
        taskHandoff("browser-task-01"),
        taskHandoff("browser-task-foreign", "browser-mission-foreign", {
          originRef: {
            sourceTaskRef: { runtime: "entity-core", kind: "task", id: "other-entity-task" },
            coordinationMessageId: "other-message",
          },
        }),
      ],
      executionReceipts: [
        executionReceipt("run-01", "browser-task-01"),
        executionReceipt("run-foreign", "browser-task-foreign"),
      ],
    }),
  }));
  assert.equal(result.receiptSummary.targetTaskCount, 1);
  assert.equal(result.receiptSummary.receiptCount, 1);
  assert.equal(result.terminalReceipt.receiptCount, 1);
});
