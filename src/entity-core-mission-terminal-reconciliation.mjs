import {
  correlateBrowserAgentMissionReceipts,
  correlateNodeAgentMissionReceipts,
  createEntityCoreMissionTerminalReceipt,
} from "./entity-core-handoff-receipt-correlation.mjs";

function fail(code, message) {
  throw Object.assign(new TypeError(message), { code });
}
function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function requiredText(value, field, maximum = 180) {
  if (typeof value !== "string") fail("invalid_terminal_reconciliation", field + " is missing.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > maximum) fail("invalid_terminal_reconciliation", field + " is empty or too long.");
  return result;
}
function targetTaskIds(mission) {
  if (!Array.isArray(mission.tasks) || mission.tasks.length > 500) {
    fail("invalid_target_mission", "Target mission must contain at most 500 tasks for Entity Core closeout.");
  }
  const ids = mission.tasks.map((task) => {
    if (!isPlainObject(task)) fail("invalid_target_mission", "Target mission contains a malformed task record.");
    return requiredText(task.taskId, "Target task ID");
  });
  if (new Set(ids).size !== ids.length) fail("invalid_target_mission", "Target mission contains duplicate task IDs.");
  return new Set(ids);
}
function scopedSkipped(rows, ids) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => !isPlainObject(row)
    || typeof row.sourceRef !== "string"
    || !row.sourceRef.trim()
    || ids.has(row.sourceRef.trim()));
}
function scopeProjection(projection, missionId, ids, targetRuntime) {
  if (!isPlainObject(projection) || projection.sourceRuntime !== targetRuntime
    || projection.readOnly !== true || !Array.isArray(projection.tasks)
    || !Array.isArray(projection.executionReceipts) || !Array.isArray(projection.riskVetoes)
    || !isPlainObject(projection.summary)) {
    fail("invalid_target_projection", "A read-only projection from the exact target Agent OS runtime is required.");
  }
  const riskVetoes = [];
  const ambiguousRiskVetoes = [];
  for (const row of projection.riskVetoes) {
    if (!isPlainObject(row)) {
      ambiguousRiskVetoes.push({ sourceRef: null, reasonCode: "malformed_risk_veto" });
      continue;
    }
    const taskId = typeof row.taskId === "string" && row.taskId.trim() ? row.taskId.trim() : null;
    if (row.missionRef !== undefined && row.missionRef !== null) {
      if (!isPlainObject(row.missionRef)
        || row.missionRef.runtime !== targetRuntime
        || row.missionRef.kind !== "mission"
        || typeof row.missionRef.id !== "string"
        || !row.missionRef.id.trim()) {
        ambiguousRiskVetoes.push({ sourceRef: typeof row.vetoId === "string" ? row.vetoId : null, reasonCode: "invalid_risk_veto_mission_ref" });
        continue;
      }
      if (row.missionRef.id !== missionId) continue;
      if (taskId && !ids.has(taskId)) {
        fail("risk_veto_task_mismatch", "A Risk Auditor veto for this exact mission references a task outside the target mission.");
      }
      riskVetoes.push(row);
      continue;
    }
    // Backward compatibility for old task-scoped veto projections is safe because
    // target task IDs are exact and globally identified. A mission-wide veto with
    // no mission reference cannot be assigned to this mission or another one.
    if (taskId && ids.has(taskId)) riskVetoes.push(row);
    else if (!taskId) {
      ambiguousRiskVetoes.push({ sourceRef: typeof row.vetoId === "string" ? row.vetoId : null, reasonCode: "mission_scope_unavailable" });
    }
  }
  const skippedRiskVetoes = [
    ...(Array.isArray(projection.skipped?.riskVetoes) ? projection.skipped.riskVetoes : []),
    ...ambiguousRiskVetoes,
  ];
  const skipped = {
    ...(isPlainObject(projection.skipped) ? projection.skipped : {}),
    tasks: scopedSkipped(projection.skipped?.tasks, ids),
    // A skipped receipt's sourceRef may be a run ID, not a task ID. Preserve all
    // skips rather than accidentally discarding a missing latest target receipt.
    executionReceipts: Array.isArray(projection.skipped?.executionReceipts)
      ? [...projection.skipped.executionReceipts] : [],
    // The same ambiguity applies to veto source references; only projected rows
    // with an explicit missionRef or exact task ID are safely scopeable.
    riskVetoes: skippedRiskVetoes,
  };
  return {
    ...projection,
    tasks: projection.tasks.filter((row) => isPlainObject(row) && row.missionRef?.id === missionId),
    executionReceipts: projection.executionReceipts.filter((row) =>
      isPlainObject(row) && typeof row.taskRef?.id === "string" && ids.has(row.taskRef.id)),
    riskVetoes,
    skipped,
    // Omission counts remain the global source counts. This is conservative:
    // a truncated source read cannot be silently declared complete for one mission.
    summary: projection.summary,
  };
}
const MISSION_TERMINAL_FAILURE_STATES = new Set(["failed", "blocked", "cancelled", "needs_review", "expired"]);
const MISSION_FAILURE_DETAIL_LIMIT = 20;

/**
 * Builds a bounded, metadata-only failure projection for one linked mission.
 * Terminal task-state failures remain distinct from completed deliverables that
 * independent Risk review rejected. Raw task inputs and artifact content never
 * enter this projection.
 */
export function createEntityLinkedMissionFailureDiagnostics(mission, sourceRuntime) {
  if (!isPlainObject(mission) || !["browser-agent-os", "node-agent-os"].includes(sourceRuntime)
    || !Array.isArray(mission.tasks) || mission.tasks.length > 500) {
    fail("invalid_mission_failure_diagnostics", "A bounded mission from a supported Agent OS runtime is required.");
  }
  const missionId = requiredText(mission.missionId, "Failure diagnostic mission ID");
  const missionTaskIdSet = targetTaskIds(mission);
  const missionTaskIdList = [...missionTaskIdSet];
  let failedTaskCount = 0;
  let riskRejectedDeliverableCount = 0;
  const diagnosticItems = [];
  for (const task of mission.tasks) {
    if (!isPlainObject(task)) fail("invalid_mission_failure_diagnostics", "Mission failure diagnostics contain a malformed task.");
    const taskId = requiredText(task.taskId, "Failure diagnostic task ID");
    const status = requiredText(task.status, "Failure diagnostic task status", 40);
    const verificationStatus = ["passed", "failed", "pending"].includes(task.verificationStatus)
      ? task.verificationStatus : null;
    const agentId = typeof task.agentId === "string" && task.agentId.trim()
      ? requiredText(task.agentId, "Failure diagnostic agent ID", 80) : null;
    const taskType = typeof task.taskType === "string" && task.taskType.trim()
      ? requiredText(task.taskType, "Failure diagnostic task type", 80) : null;
    if (MISSION_TERMINAL_FAILURE_STATES.has(status)) {
      failedTaskCount += 1;
      diagnosticItems.push({
        taskId, agentId, taskType, status, verificationStatus,
        kind: "terminal_task_failure",
      });
    } else if (status === "completed" && verificationStatus === "failed") {
      riskRejectedDeliverableCount += 1;
      diagnosticItems.push({
        taskId, agentId, taskType, status, verificationStatus,
        kind: "risk_rejected_deliverable",
      });
    }
  }
  const items = diagnosticItems.slice(-MISSION_FAILURE_DETAIL_LIMIT);
  return Object.freeze({
    missionId,
    sourceRuntime,
    targetTaskIds: Object.freeze(missionTaskIdList),
    failedTaskCount,
    riskRejectedDeliverableCount,
    itemCount: diagnosticItems.length,
    truncated: diagnosticItems.length > MISSION_FAILURE_DETAIL_LIMIT,
    items: Object.freeze(items.map((item) => Object.freeze(item))),
  });
}

function progressCounts(mission, sourceRuntime) {
  const tasks = mission.tasks;
  const failureDiagnostics = createEntityLinkedMissionFailureDiagnostics(mission, sourceRuntime);
  const completedTasks = tasks.filter((task) => task.status === "completed").length;
  const failedTasks = failureDiagnostics.failedTaskCount;
  return {
    totalTasks: tasks.length,
    completedTasks,
    failedTasks,
    activeTasks: Math.max(0, tasks.length - completedTasks - failedTasks),
    riskRejectedDeliverableCount: failureDiagnostics.riskRejectedDeliverableCount,
    failureDiagnostics,
  };
}

/**
 * Reconciles one accepted Entity Core -> Commander handoff with the target
 * Browser Agent OS mission and its read-only execution receipt projection.
 * This function never executes tasks or changes either runtime's source ledger.
 */
export async function reconcileEntityCoreMissionTerminalReceipt(input = {}) {
  const { sourceTask, message, dispatchReceipt, mission, handoffProjection } = input;
  if (![sourceTask, message, dispatchReceipt, mission, handoffProjection].every(isPlainObject)) {
    fail("invalid_terminal_reconciliation", "Source task, accepted message, dispatch receipt, target mission and read-only projection are required.");
  }
  const targetRuntime = input.targetRuntime ?? dispatchReceipt.targetRuntime;
  if (!["browser-agent-os", "node-agent-os"].includes(targetRuntime)) {
    fail("invalid_terminal_reconciliation", "A supported target Agent OS runtime is required.");
  }
  const expectedRecipientSystem = targetRuntime === "node-agent-os" ? "node-agent-os" : "agent-os";

  const sourceTaskId = requiredText(sourceTask.taskId, "Entity Core source task ID");
  const messageId = requiredText(message.messageId, "Coordination message ID");
  const missionId = requiredText(mission.missionId, "Target Agent OS mission ID");
  if (message.entityTaskRef !== sourceTaskId
    || message.senderSystem !== "entity-core" || message.senderId !== "entity-core"
    || message.recipientSystem !== expectedRecipientSystem || message.recipientId !== "commander"
    || message.messageType !== "handoff" || message.status !== "completed"
    || message.missionRef !== missionId) {
    fail("coordination_link_mismatch", "The completed coordination message does not match the exact source task and target mission.");
  }
  if (!["waiting-for-approval", "delegated"].includes(sourceTask.status)) {
    fail("source_task_not_accepted", "Only an approval-pending or delegated Entity Core handoff can be reconciled.");
  }
  if (sourceTask.coordinationMessageId && sourceTask.coordinationMessageId !== messageId) {
    fail("source_message_mismatch", "The source task is already linked to a different coordination message.");
  }
  if (sourceTask.linkedMissionId && sourceTask.linkedMissionId !== missionId) {
    fail("source_mission_mismatch", "The source task is already linked to a different target mission.");
  }
  if (dispatchReceipt.sourceMessageId !== messageId
    || dispatchReceipt.sourceRuntime !== "entity-core"
    || dispatchReceipt.sourceTaskRef?.runtime !== "entity-core"
    || dispatchReceipt.sourceTaskRef?.kind !== "task"
    || dispatchReceipt.sourceTaskRef?.id !== sourceTaskId
    || dispatchReceipt.sourceMessageRef?.runtime !== "entity-core"
    || dispatchReceipt.sourceMessageRef?.kind !== "message"
    || dispatchReceipt.sourceMessageRef?.id !== messageId
    || dispatchReceipt.targetRuntime !== targetRuntime
    || dispatchReceipt.targetRecipientId !== "commander"
    || dispatchReceipt.outcome !== "accepted"
    || dispatchReceipt.targetMissionRef?.runtime !== targetRuntime
    || dispatchReceipt.targetMissionRef?.kind !== "mission"
    || dispatchReceipt.targetMissionRef?.id !== missionId) {
    fail("accepted_dispatch_receipt_mismatch", "A source-owned accepted dispatch receipt must match the exact task, message, Commander recipient and target mission.");
  }
  const decidedAt = requiredText(dispatchReceipt.decidedAt, "Dispatch receipt decision timestamp", 40);
  if (!Number.isFinite(Date.parse(decidedAt))) {
    fail("invalid_dispatch_receipt_timestamp", "The accepted dispatch receipt timestamp is invalid.");
  }
  if (dispatchReceipt.expiresAt && Date.parse(decidedAt) > Date.parse(dispatchReceipt.expiresAt)) {
    fail("expired_dispatch_receipt", "The accepted dispatch receipt was decided after its recorded expiry.");
  }
  if (mission.scope !== "finance_only"
    || mission.sourceEntityTaskId !== sourceTaskId
    || mission.sourceCoordinationMessageId !== messageId
    || (mission.targetRuntime != null && mission.targetRuntime !== targetRuntime)
    || (targetRuntime === "node-agent-os" && mission.sourceDispatchReceiptId !== dispatchReceipt.receiptId)) {
    fail("mission_origin_mismatch", "The target mission does not retain this exact Entity Core task and accepted message lineage.");
  }

  const ids = targetTaskIds(mission);
  const linkedSourceTask = {
    ...sourceTask,
    status: "delegated",
    coordinationMessageId: messageId,
    linkedMissionId: missionId,
  };
  const scoped = scopeProjection(handoffProjection, missionId, ids, targetRuntime);
  const correlate = targetRuntime === "node-agent-os"
    ? correlateNodeAgentMissionReceipts : correlateBrowserAgentMissionReceipts;
  let receiptSummary = correlate({
    sourceTask: linkedSourceTask,
    message,
    mission,
    handoffProjection: scoped,
    dispatchReceipt,
  });
  const counts = progressCounts(mission, targetRuntime);
  // Both runtimes retain "running" after individual tasks finish;
  // terminal source closeout is derived from the complete task/receipt set, not
  // from a mission.status="completed" value that this runtime does not write.
  const missionStateAllowsCloseout = ["running", "completed"].includes(String(mission.status));
  const missionTasksAreComplete = counts.totalTasks > 0
    && counts.completedTasks === counts.totalTasks
    && counts.failedTasks === 0
    && counts.riskRejectedDeliverableCount === 0
    && counts.activeTasks === 0;
  const correlatedAssessment = receiptSummary.closeoutAssessment;
  if ((!missionStateAllowsCloseout || !missionTasksAreComplete) && correlatedAssessment) {
    const reason = !missionStateAllowsCloseout
      ? "target_mission_not_closeout_eligible"
      : counts.riskRejectedDeliverableCount > 0
        ? "risk_rejected_deliverable_present"
        : "target_mission_tasks_not_terminal";
    receiptSummary = Object.freeze({
      ...receiptSummary,
      closeoutAssessment: Object.freeze({
        ...correlatedAssessment,
        ready: false,
        outcome: "not_ready",
        reasons: Object.freeze([...new Set([...correlatedAssessment.reasons, reason])]),
      }),
    });
  }
  const closeoutReady = missionStateAllowsCloseout
    && missionTasksAreComplete
    && receiptSummary.closeoutAssessment?.ready === true;
  const latestSummary = closeoutReady
    ? "All " + counts.totalTasks + " target tasks have terminal receipts; the mission is completed and every specialist deliverable passed independent Risk Auditor verification."
    : "Terminal closeout is not ready: " + (receiptSummary.closeoutAssessment?.reasons ?? ["closeout_assessment_unavailable"]).join(", ") + ".";
  let terminalReceipt = null;
  if (closeoutReady) {
    terminalReceipt = await createEntityCoreMissionTerminalReceipt({
      sourceTaskId,
      coordinationMessageId: messageId,
      missionId,
      targetRuntime,
      receiptSummary,
      recordedAtUtc: input.existingTerminalReceipt?.recordedAtUtc ?? receiptSummary.projectedAt,
    });
    if (input.existingTerminalReceipt
      && JSON.stringify(input.existingTerminalReceipt) !== JSON.stringify(terminalReceipt)) {
      fail("terminal_receipt_immutable", "The previously persisted Entity Core terminal receipt does not match the newly projected source-owned closeout.");
    }
  } else if (input.existingTerminalReceipt) {
    fail("terminal_receipt_immutable", "An existing Entity Core terminal receipt cannot be replaced by an incomplete or non-terminal mission projection.");
  }
  return Object.freeze({
    sourceTask: Object.freeze(linkedSourceTask),
    missionId,
    targetRuntime,
    missionStatus: closeoutReady ? "completed" : String(mission.status ?? "in_progress"),
    ...counts,
    latestSummary,
    receiptSummary,
    terminalReceipt,
    updatedAt: receiptSummary.projectedAt,
  });
}
