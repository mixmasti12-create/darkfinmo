import assert from "node:assert/strict";
import test from "node:test";
import { projectEntityCoreTargetHandoffProgress } from "../src/entity-core-cross-runtime-handoffs.mjs";

const time = {
  createdAt: "2026-12-07T08:00:00.000Z",
  updatedAt: "2026-12-07T08:10:00.000Z",
  endedAt: "2026-12-07T08:09:00.000Z",
  recordedAt: "2026-12-07T08:11:00.000Z",
  verifiedAt: "2026-12-07T08:10:00.000Z",
};

function sourceTask(overrides = {}) {
  return {
    taskId: "entity-task-01",
    status: "delegated",
    coordinationMessageId: "coord-message-01",
    linkedMissionId: "browser-mission-01",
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

function rawTask(overrides = {}) {
  return {
    taskId: "browser-task-01",
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    ...overrides,
  };
}

function projectedTask(overrides = {}) {
  const taskId = overrides.taskRef?.id ?? "browser-task-01";
  const agentId = overrides.assignedAgentIds?.[0] ?? "data-scout";
  return {
    schemaVersion: 1,
    kind: "task_handoff",
    sourceRuntime: "browser-agent-os",
    taskRef: { runtime: "browser-agent-os", kind: "task", id: taskId },
    missionRef: { runtime: "browser-agent-os", kind: "mission", id: "browser-mission-01" },
    requesterAgentId: "commander",
    assignedAgentIds: [agentId],
    taskType: "finance_research",
    inputContractId: "browser-agent-os_task-input_bounded-json-object_16kb_v1",
    status: "completed",
    handoffState: "completed",
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt: time.createdAt,
    updatedAt: time.updatedAt,
    ...overrides,
  };
}

function receipt(overrides = {}) {
  return {
    schemaVersion: 1,
    kind: "execution_receipt",
    sourceRuntime: "browser-agent-os",
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt-01" },
    taskRef: { runtime: "browser-agent-os", kind: "task", id: "browser-task-01" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "browser-run-01" },
    agentId: "data-scout",
    outcome: "completed",
    startedAtUtc: time.createdAt,
    endedAtUtc: time.endedAt,
    recordedAtUtc: time.recordedAt,
    resultHash: "sha256:" + "a".repeat(64),
    modelInvocationRefs: [],
    toolInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs: [],
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
    verificationRef: { runtime: "browser-agent-os", kind: "verification", id: "verification-01" },
    verificationAtUtc: time.verifiedAt,
    ...overrides,
  };
}

function fixture(overrides = {}) {
  const missionTasks = overrides.missionTasks ?? [rawTask()];
  const handoffTasks = overrides.handoffTasks ?? [projectedTask()];
  const executionReceipts = overrides.executionReceipts ?? [receipt()];
  return {
    sourceTask: overrides.sourceTask ?? sourceTask(),
    coordinationMessages: overrides.coordinationMessages ?? [message()],
    targetMissions: overrides.targetMissions ?? [{
      missionId: "browser-mission-01",
      scope: "finance_only",
      sourceEntityTaskId: "entity-task-01",
      sourceCoordinationMessageId: "coord-message-01",
      status: "completed",
      tasks: missionTasks,
    }],
    targetHandoffs: overrides.targetHandoffs ?? {
      sourceRuntime: "browser-agent-os",
      readOnly: true,
      tasks: handoffTasks,
      executionReceipts,
      summary: {
        tasks: { omittedByLimit: 0 },
        executionReceipts: { omittedByLimit: 0 },
      },
    },
    now: () => new Date(time.recordedAt),
  };
}

test("exact source message, mission, target task and Risk Auditor receipt correlate to completed work", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture());
  assert.equal(result.correlationStatus, "confirmed");
  assert.equal(result.executionStatus, "completed");
  assert.equal(result.targetTaskCount, 1);
  assert.equal(result.targetTaskCompletedCount, 1);
  assert.equal(result.executionReceiptCount, 1);
  assert.equal(result.completedExecutionReceiptCount, 1);
  assert.equal(result.riskVerifiedReceiptCount, 1);
  assert.equal(result.awaitingRiskVerificationCount, 0);
  assert.equal(result.failedVerificationCount, 0);
  assert.equal(result.updatedAt, time.recordedAt);
  for (const privateField of ["input", "summary", "resultHash", "resultRef", "artifact", "memory", "prompt"]) {
    assert.equal(Object.hasOwn(result, privateField), false);
  }
});

test("accepted mission with no specialist tasks is explicitly not dispatched", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    missionTasks: [],
    handoffTasks: [],
    executionReceipts: [],
  }));
  assert.equal(result.correlationStatus, "confirmed");
  assert.equal(result.executionStatus, "not_dispatched");
  assert.equal(result.targetTaskCount, 0);
  assert.equal(result.executionReceiptCount, 0);
});

test("queued specialist tasks are not represented as executed work", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    missionTasks: [rawTask({ status: "queued" })],
    handoffTasks: [projectedTask({ status: "queued", handoffState: "requested" })],
    executionReceipts: [],
  }));
  assert.equal(result.executionStatus, "tasks_queued");
  assert.equal(result.targetTaskActiveCount, 1);
  assert.equal(result.completedExecutionReceiptCount, 0);
});

test("completed task without a source-owned execution receipt remains projection-incomplete", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({ executionReceipts: [] }));
  assert.equal(result.executionStatus, "projection_incomplete");
  assert.equal(result.completedExecutionReceiptCount, 0);
});

test("completed task without independent Risk Auditor verification remains needs-review", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    executionReceipts: [receipt({
      verificationStatus: "not_recorded",
      reviewerAgentId: undefined,
      verificationRef: undefined,
      verificationAtUtc: undefined,
    })],
  }));
  assert.equal(result.executionStatus, "needs_review");
  assert.equal(result.completedExecutionReceiptCount, 1);
  assert.equal(result.riskVerifiedReceiptCount, 0);
  assert.equal(result.awaitingRiskVerificationCount, 1);
});

test("failed Risk Auditor verification blocks an otherwise completed handoff", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    executionReceipts: [receipt({
      verificationStatus: "failed",
      reviewerAgentId: "risk-auditor",
      verificationRef: { runtime: "browser-agent-os", kind: "verification", id: "verification-failed" },
    })],
  }));
  assert.equal(result.executionStatus, "needs_review");
  assert.equal(result.failedVerificationCount, 1);
  assert.equal(result.riskVerifiedReceiptCount, 0);
});

test("a completed Risk Auditor review task does not require the auditor to self-review", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    missionTasks: [rawTask({ agentId: "risk-auditor", taskType: "risk_review" })],
    handoffTasks: [projectedTask({
      assignedAgentIds: ["risk-auditor"],
      taskType: "risk_review",
    })],
    executionReceipts: [receipt({
      agentId: "risk-auditor",
      verificationStatus: "not_recorded",
      reviewerAgentId: undefined,
      verificationRef: undefined,
      verificationAtUtc: undefined,
    })],
  }));
  assert.equal(result.executionStatus, "completed");
  assert.equal(result.riskVerifiedReceiptCount, 0);
});

test("failed source-owned execution receipt is reported as failed rather than completed", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    missionTasks: [rawTask({ status: "failed" })],
    handoffTasks: [projectedTask({ status: "failed", handoffState: "blocked" })],
    executionReceipts: [receipt({
      outcome: "failed",
      errorCode: "task_failed",
      resultHash: undefined,
      resultRef: undefined,
      verificationStatus: "not_recorded",
      reviewerAgentId: undefined,
      verificationRef: undefined,
      verificationAtUtc: undefined,
    })],
  }));
  assert.equal(result.executionStatus, "failed");
  assert.equal(result.targetTaskFailedCount, 1);
});

test("latest retry receipt supersedes an earlier failed receipt for the same task", () => {
  const failed = receipt({
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt-old" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "run-old" },
    outcome: "failed",
    errorCode: "task_failed",
    resultHash: undefined,
    resultRef: undefined,
    verificationStatus: "not_recorded",
    reviewerAgentId: undefined,
    verificationRef: undefined,
    verificationAtUtc: undefined,
    endedAtUtc: "2026-12-07T08:05:00.000Z",
    recordedAtUtc: "2026-12-07T08:05:00.000Z",
  });
  const latest = receipt({
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt-new" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "run-new" },
    endedAtUtc: "2026-12-07T08:09:30.000Z",
    recordedAtUtc: "2026-12-07T08:11:30.000Z",
    verificationAtUtc: "2026-12-07T08:10:30.000Z",
  });
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    executionReceipts: [failed, latest],
  }));
  assert.equal(result.executionStatus, "completed");
  assert.equal(result.executionReceiptCount, 1);
  assert.equal(result.riskVerifiedReceiptCount, 1);
});

test("duplicate source message, message mismatch and mission mismatch fail closed", () => {
  const duplicate = projectEntityCoreTargetHandoffProgress(fixture({
    coordinationMessages: [message(), message()],
  }));
  assert.equal(duplicate.correlationStatus, "unconfirmed");
  assert.equal(duplicate.reasonCode, "source_message_ambiguous");

  const mismatch = projectEntityCoreTargetHandoffProgress(fixture({
    coordinationMessages: [message({ entityTaskRef: "another-entity-task" })],
  }));
  assert.equal(mismatch.correlationStatus, "unconfirmed");
  assert.equal(mismatch.reasonCode, "source_message_mismatch");

  const missionMismatch = projectEntityCoreTargetHandoffProgress(fixture({
    targetMissions: [{
      missionId: "browser-mission-01",
      scope: "finance_only",
      sourceEntityTaskId: "another-entity-task",
      sourceCoordinationMessageId: "coord-message-01",
      tasks: [rawTask()],
    }],
  }));
  assert.equal(missionMismatch.correlationStatus, "unconfirmed");
  assert.equal(missionMismatch.reasonCode, "target_mission_missing");
});

test("target task row and projected task must match exactly by task, mission, status and agent", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    handoffTasks: [projectedTask({ status: "queued", handoffState: "requested" })],
  }));
  assert.equal(result.correlationStatus, "unconfirmed");
  assert.equal(result.reasonCode, "target_task_source_mismatch");
});

test("target task projection omission prevents completion claims", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    handoffTasks: [],
    executionReceipts: [],
  }));
  assert.equal(result.correlationStatus, "unconfirmed");
  assert.equal(result.reasonCode, "target_task_projection_incomplete");
});

test("duplicate or tied target execution receipts fail closed", () => {
  const duplicate = receipt({
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt-duplicate" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "browser-run-duplicate" },
  });
  const tied = receipt({
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt-tied" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "browser-run-tied" },
  });
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    executionReceipts: [receipt(), duplicate],
  }));
  assert.equal(result.executionStatus, "projection_incomplete");
  assert.equal(result.reasonCode, "ambiguous_latest_execution_receipt");

  const tiedResult = projectEntityCoreTargetHandoffProgress(fixture({
    executionReceipts: [
      receipt({ recordedAtUtc: time.recordedAt }),
      tied,
    ],
  }));
  assert.equal(tiedResult.executionStatus, "projection_incomplete");
  assert.equal(tiedResult.reasonCode, "ambiguous_latest_execution_receipt");
});

test("incomplete bounded projection never reports a completed mission", () => {
  const result = projectEntityCoreTargetHandoffProgress(fixture({
    targetHandoffs: {
      sourceRuntime: "browser-agent-os",
      readOnly: true,
      tasks: [projectedTask()],
      executionReceipts: [receipt()],
      summary: {
        tasks: { omittedByLimit: 1 },
        executionReceipts: { omittedByLimit: 0 },
      },
    },
  }));
  assert.equal(result.executionStatus, "projection_incomplete");
});
