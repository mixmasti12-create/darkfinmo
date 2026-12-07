import assert from "node:assert/strict";
import test from "node:test";
import {
  createTaskHandoffEnvelope,
  createExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";
import {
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
