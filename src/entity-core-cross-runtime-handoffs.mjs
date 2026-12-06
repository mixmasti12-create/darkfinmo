import {
  validateTaskHandoffEnvelope,
  validateExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const SOURCE_RUNTIME = "entity-core";
const TARGET_RUNTIME = "browser-agent-os";
const TERMINAL_FAILURE_TASK_STATES = new Set(["failed", "blocked", "cancelled", "needs_review"]);
const ACTIVE_TASK_STATES = new Set(["queued", "running", "waiting_children"]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function readText(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function validTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function result(reasonCode, now, details = {}) {
  const timestamp = now().toISOString();
  return Object.freeze({
    correlationStatus: reasonCode ? "unconfirmed" : "confirmed",
    ...(reasonCode ? { reasonCode } : {}),
    executionStatus: reasonCode ? "projection_incomplete" : details.executionStatus,
    targetTaskCount: details.targetTaskCount ?? 0,
    targetTaskCompletedCount: details.targetTaskCompletedCount ?? 0,
    targetTaskFailedCount: details.targetTaskFailedCount ?? 0,
    targetTaskActiveCount: details.targetTaskActiveCount ?? 0,
    executionReceiptCount: details.executionReceiptCount ?? 0,
    completedExecutionReceiptCount: details.completedExecutionReceiptCount ?? 0,
    riskVerifiedReceiptCount: details.riskVerifiedReceiptCount ?? 0,
    awaitingRiskVerificationCount: details.awaitingRiskVerificationCount ?? 0,
    failedVerificationCount: details.failedVerificationCount ?? 0,
    updatedAt: timestamp,
  });
}

function latestReceiptByTask(receipts, tasks) {
  const taskById = new Map(tasks.map((task) => [task.taskRef.id, task]));
  const byTask = new Map();
  const receiptIds = new Set();
  const runIds = new Set();

  for (const receipt of receipts) {
    if (!isPlainObject(receipt) || receipt.sourceRuntime !== TARGET_RUNTIME
      || !isPlainObject(receipt.taskRef) || receipt.taskRef.runtime !== TARGET_RUNTIME
      || receipt.taskRef.kind !== "task") continue;
    const task = taskById.get(receipt.taskRef.id);
    if (!task) continue;
    if (!isPlainObject(receipt.runRef) || receipt.runRef.runtime !== TARGET_RUNTIME
      || receipt.runRef.kind !== "run" || !isPlainObject(receipt.receiptRef)
      || receipt.receiptRef.runtime !== TARGET_RUNTIME || receipt.receiptRef.kind !== "execution-receipt") {
      return { error: "invalid_target_receipt_reference" };
    }
    try {
      validateExecutionReceiptEnvelope(receipt);
    } catch {
      return { error: "invalid_target_execution_receipt" };
    }
    const expectedAgentId = task.assignedAgentIds?.[0];
    if (receipt.agentId !== expectedAgentId) return { error: "target_receipt_agent_mismatch" };
    if (receiptIds.has(receipt.receiptRef.id) || runIds.has(receipt.runRef.id)) {
      return { error: "duplicate_target_execution_receipt" };
    }
    receiptIds.add(receipt.receiptRef.id);
    runIds.add(receipt.runRef.id);
    const current = byTask.get(receipt.taskRef.id);
    if (!current || Date.parse(receipt.recordedAtUtc) > Date.parse(current.recordedAtUtc)) {
      byTask.set(receipt.taskRef.id, receipt);
    } else if (Date.parse(receipt.recordedAtUtc) === Date.parse(current.recordedAtUtc)) {
      return { error: "ambiguous_latest_execution_receipt" };
    }
  }
  return { byTask };
}

/**
 * Join Entity Core, Coordination Bus and Browser Agent OS source-owned records
 * using exact immutable IDs. This projection is read-only and exports only
 * bounded counts/status; it never returns task payloads, artifacts or memory.
 */
export function projectEntityCoreTargetHandoffProgress(input = {}) {
  const nowInput = input.now?.() ?? new Date();
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput);
  if (!Number.isFinite(now.getTime())) throw new TypeError("Cross-runtime handoff projection clock is invalid.");
  const clock = () => now;

  const sourceTask = input.sourceTask;
  if (!isPlainObject(sourceTask)) return result("source_task_missing", clock);
  const sourceTaskId = readText(sourceTask.taskId);
  const messageId = readText(sourceTask.coordinationMessageId);
  const missionId = readText(sourceTask.linkedMissionId);
  if (!sourceTaskId || !messageId || !missionId || sourceTask.status !== "delegated") {
    return result("source_handoff_link_missing", clock);
  }

  const messages = Array.isArray(input.coordinationMessages) ? input.coordinationMessages : [];
  const matchingMessages = messages.filter((item) => isPlainObject(item) && item.messageId === messageId);
  if (matchingMessages.length === 0) return result("source_message_missing", clock);
  if (matchingMessages.length !== 1) return result("source_message_ambiguous", clock);
  const message = matchingMessages[0];
  if (message.senderSystem !== SOURCE_RUNTIME || message.senderId !== SOURCE_RUNTIME
    || message.recipientSystem !== "agent-os" || message.recipientId !== "commander"
    || message.messageType !== "handoff" || message.status !== "completed"
    || message.entityTaskRef !== sourceTaskId || message.missionRef !== missionId) {
    return result("source_message_mismatch", clock);
  }

  const missions = Array.isArray(input.targetMissions) ? input.targetMissions : [];
  const matchingMissions = missions.filter((item) => isPlainObject(item)
    && item.missionId === missionId
    && item.sourceCoordinationMessageId === messageId
    && item.sourceEntityTaskId === sourceTaskId
    && item.scope === "finance_only");
  if (matchingMissions.length === 0) return result("target_mission_missing", clock);
  if (matchingMissions.length !== 1) return result("target_mission_ambiguous", clock);
  const mission = matchingMissions[0];

  const projection = input.targetHandoffs;
  if (!isPlainObject(projection) || projection.sourceRuntime !== TARGET_RUNTIME || projection.readOnly !== true
    || !Array.isArray(projection.tasks) || !Array.isArray(projection.executionReceipts)) {
    return result("target_projection_unavailable", clock);
  }

  const rawTasks = Array.isArray(mission.tasks) ? mission.tasks : [];
  const projectedTasks = projection.tasks.filter((task) => isPlainObject(task)
    && isPlainObject(task.missionRef) && task.missionRef.runtime === TARGET_RUNTIME
    && task.missionRef.kind === "mission" && task.missionRef.id === missionId);
  const seenTaskIds = new Set();
  for (const task of projectedTasks) {
    try {
      validateTaskHandoffEnvelope(task);
    } catch {
      return result("invalid_target_task_envelope", clock);
    }
    if (task.sourceRuntime !== TARGET_RUNTIME || task.taskRef?.runtime !== TARGET_RUNTIME
      || task.taskRef?.kind !== "task" || task.missionRef?.id !== missionId
      || seenTaskIds.has(task.taskRef.id)) {
      return result("target_task_correlation_mismatch", clock);
    }
    seenTaskIds.add(task.taskRef.id);
    const rawTask = rawTasks.find((item) => item?.taskId === task.taskRef.id);
    if (!rawTask || rawTask.status !== task.status || rawTask.agentId !== task.assignedAgentIds?.[0]) {
      return result("target_task_source_mismatch", clock);
    }
  }
  if (rawTasks.length !== projectedTasks.length) {
    return result("target_task_projection_incomplete", clock);
  }
  const taskStates = rawTasks.map((task) => readText(task.status));
  if (taskStates.some((status) => !status)) return result("target_task_status_missing", clock);

  const receiptProjection = latestReceiptByTask(projection.executionReceipts, projectedTasks);
  if (receiptProjection.error) return result(receiptProjection.error, clock);
  const receiptsByTask = receiptProjection.byTask;
  let completedReceiptCount = 0;
  let riskVerifiedReceiptCount = 0;
  let awaitingRiskVerificationCount = 0;
  let failedVerificationCount = 0;
  let completedTaskMissingReceipt = false;
  let completedTaskMissingRiskReview = false;
  let receiptNeedsReview = false;
  let receiptFailed = false;

  for (const task of projectedTasks) {
    const receipt = receiptsByTask.get(task.taskRef.id);
    const rawTask = rawTasks.find((item) => item.taskId === task.taskRef.id);
    if (!receipt) {
      if (rawTask.status === "completed" || TERMINAL_FAILURE_TASK_STATES.has(rawTask.status)) {
        completedTaskMissingReceipt = true;
      }
      continue;
    }
    if (receipt.outcome === "completed") {
      completedReceiptCount += 1;
      if (receipt.verificationStatus === "failed") {
        failedVerificationCount += 1;
        receiptNeedsReview = true;
      } else if (task.assignedAgentIds[0] === "risk-auditor") {
        // A Risk Auditor's own completed review task is its deliverable; it
        // must still have a completed source-owned execution receipt.
      } else if (receipt.verificationStatus === "passed" && receipt.reviewerAgentId === "risk-auditor"
        && receipt.verificationRef && receipt.verificationAtUtc) {
        riskVerifiedReceiptCount += 1;
      } else {
        awaitingRiskVerificationCount += 1;
        completedTaskMissingRiskReview = true;
      }
    } else if (["needs_review", "blocked", "failed", "interrupted", "expired"].includes(receipt.outcome)) {
      receiptNeedsReview = receiptNeedsReview || receipt.outcome === "needs_review";
      receiptFailed = receiptFailed || ["blocked", "failed", "interrupted", "expired"].includes(receipt.outcome);
    }
  }

  const targetTaskCount = rawTasks.length;
  const targetTaskCompletedCount = rawTasks.filter((task) => task.status === "completed").length;
  const targetTaskFailedCount = rawTasks.filter((task) => TERMINAL_FAILURE_TASK_STATES.has(task.status)).length;
  const targetTaskActiveCount = targetTaskCount - targetTaskCompletedCount - targetTaskFailedCount;
  const executionReceiptCount = receiptsByTask.size;
  let executionStatus = "in_progress";

  if (targetTaskCount === 0) {
    executionStatus = "not_dispatched";
  } else if (projection.summary?.tasks?.omittedByLimit > 0
    || projection.summary?.executionReceipts?.omittedByLimit > 0
    || completedTaskMissingReceipt) {
    executionStatus = "projection_incomplete";
  } else if (receiptNeedsReview || failedVerificationCount > 0 || completedTaskMissingRiskReview) {
    executionStatus = "needs_review";
  } else if (receiptFailed || targetTaskFailedCount === targetTaskCount) {
    executionStatus = "failed";
  } else if (targetTaskCompletedCount === targetTaskCount
    && completedReceiptCount === targetTaskCount
    && targetTaskActiveCount === 0) {
    executionStatus = "completed";
  } else if (targetTaskActiveCount === targetTaskCount
    && taskStates.every((status) => status === "queued")
    && executionReceiptCount === 0) {
    executionStatus = "tasks_queued";
  } else if (taskStates.some((status) => ACTIVE_TASK_STATES.has(status))) {
    executionStatus = "in_progress";
  } else if (completedTaskMissingReceipt) {
    executionStatus = "projection_incomplete";
  }

  return result(null, clock, {
    executionStatus,
    targetTaskCount,
    targetTaskCompletedCount,
    targetTaskFailedCount,
    targetTaskActiveCount,
    executionReceiptCount,
    completedExecutionReceiptCount: completedReceiptCount,
    riskVerifiedReceiptCount,
    awaitingRiskVerificationCount,
    failedVerificationCount,
  });
}
