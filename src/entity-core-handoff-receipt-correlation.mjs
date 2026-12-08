import {
  validateExecutionReceiptEnvelope,
  validateTaskHandoffEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const TARGET_RUNTIME = "browser-agent-os";
const EXECUTABLE_AGENT_IDS = new Set([
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
]);
const TASK_OUTCOMES = new Set([
  "completed", "failed", "blocked", "interrupted", "waiting_for_input",
  "waiting_for_approval", "waiting_for_children", "needs_review", "cancelled", "expired",
]);
const VERIFICATION_STATES = new Set([
  "passed", "failed", "pending", "not_required", "not_recorded",
]);

function fail(code, message) {
  throw Object.assign(new TypeError(message), { code });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function requiredText(value, field, maximum = 180) {
  if (typeof value !== "string") fail("invalid_correlation", field + " is missing.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > maximum) fail("invalid_correlation", field + " is empty or too long.");
  return result;
}

function validTimestamp(value, field) {
  if (typeof value !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value)
    || !Number.isFinite(Date.parse(value))) {
    fail("invalid_correlation", field + " is not a valid UTC timestamp.");
  }
  return new Date(value).toISOString();
}

function summaryOmitted(summary, key) {
  const value = summary?.[key]?.omittedByLimit;
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Joins one accepted Entity Core handoff to Browser Agent OS tasks and terminal
 * execution receipts. The function is intentionally read-only and exports only
 * identifiers, hashes, lifecycle outcomes and auditor-integrity metadata.
 */
function correlateAgentMissionReceipts(input, targetRuntime, recipientSystem) {
  if (!isPlainObject(input)) fail("invalid_input", "Correlation input must be a plain object.");
  const sourceTask = input.sourceTask;
  const message = input.message;
  const mission = input.mission;
  const projection = input.handoffProjection;
  if (![sourceTask, message, mission, projection].every(isPlainObject)) {
    fail("invalid_input", "Source task, coordination message, target mission and projection are required.");
  }

  const sourceTaskId = requiredText(sourceTask.taskId, "Entity Core task ID");
  const coordinationMessageId = requiredText(sourceTask.coordinationMessageId, "Entity Core coordination message ID");
  const missionId = requiredText(sourceTask.linkedMissionId, "Linked Agent OS mission ID");
  if (sourceTask.status !== "delegated") {
    fail("source_task_not_delegated", "Only an accepted delegated Entity Core task can receive target-runtime receipts.");
  }

  if (requiredText(message.messageId, "Coordination message ID") !== coordinationMessageId
    || message.senderSystem !== "entity-core"
    || message.senderId !== "entity-core"
    || message.recipientSystem !== recipientSystem
    || message.recipientId !== "commander"
    || message.messageType !== "handoff"
    || message.status !== "completed"
    || requiredText(message.entityTaskRef, "Coordination message source task ID") !== sourceTaskId
    || requiredText(message.missionRef, "Coordination message mission ID") !== missionId) {
    fail("coordination_link_mismatch", "The accepted Coordination Bus message does not match the source task and linked mission.");
  }

  if (requiredText(mission.missionId, "Agent OS mission ID") !== missionId
    || mission.scope !== "finance_only"
    || requiredText(mission.sourceEntityTaskId, "Mission source Entity Core task ID") !== sourceTaskId
    || requiredText(mission.sourceCoordinationMessageId, "Mission source coordination message ID") !== coordinationMessageId
    || (mission.targetRuntime !== undefined && mission.targetRuntime !== targetRuntime)) {
    fail("mission_origin_mismatch", "The Agent OS mission does not identify this exact source task, accepted coordination message and runtime.");
  }
  if (targetRuntime === "node-agent-os") {
    const sourceDispatchReceipt = input.dispatchReceipt;
    if (!isPlainObject(sourceDispatchReceipt)
      || sourceDispatchReceipt.targetRuntime !== "node-agent-os"
      || sourceDispatchReceipt.receiptId !== mission.sourceDispatchReceiptId
      || sourceDispatchReceipt.sourceMessageId !== coordinationMessageId
      || sourceDispatchReceipt.targetMissionRef?.runtime !== "node-agent-os"
      || sourceDispatchReceipt.targetMissionRef?.kind !== "mission"
      || sourceDispatchReceipt.targetMissionRef?.id !== missionId) {
      fail("mission_dispatch_origin_mismatch", "The Node mission must retain the exact accepted Entity Core dispatch receipt.");
    }
  }

  if (projection.sourceRuntime !== targetRuntime || projection.readOnly !== true
    || !Array.isArray(projection.tasks) || !Array.isArray(projection.executionReceipts)
    || !isPlainObject(projection.summary)) {
    fail("invalid_target_projection", "A read-only target Agent OS handoff projection is required.");
  }
  const projectedAt = validTimestamp(projection.generatedAt, "Projection timestamp");
  if (!Array.isArray(mission.tasks) || mission.tasks.length > 1_000) {
    fail("invalid_target_mission", "The target mission task list is missing or exceeds the safety limit.");
  }

  const missionTaskIds = new Set();
  const missionTasksById = new Map();
  for (const row of mission.tasks) {
    if (!isPlainObject(row)) fail("invalid_target_mission", "The target mission contains a malformed task record.");
    const id = requiredText(row.taskId, "Target mission task ID");
    if (missionTaskIds.has(id)) fail("duplicate_target_task", "The target mission contains duplicate task IDs.");
    missionTaskIds.add(id);
    missionTasksById.set(id, row);
  }

  if (!Array.isArray(projection.riskVetoes)) {
    fail("missing_risk_veto_projection", "A bounded Risk Auditor veto projection is required before source closeout.");
  }
  const riskVetoes = projection.riskVetoes.map((row) => {
    if (!isPlainObject(row)) fail("invalid_risk_veto_projection", "A projected Risk Auditor veto record is malformed.");
    const status = requiredText(row.status, "Risk veto status", 40);
    const issuedByAgentId = requiredText(row.issuedByAgentId, "Risk veto issuer", 80);
    if (issuedByAgentId !== "risk-auditor") {
      fail("invalid_risk_veto_projection", "A projected risk veto must be issued by the Risk Auditor.");
    }
    const taskId = row.taskId === null || row.taskId === undefined
      ? null : requiredText(row.taskId, "Risk veto task ID");
    if (targetRuntime === "node-agent-os"
      && (row.missionRef?.runtime !== targetRuntime || row.missionRef?.kind !== "mission" || row.missionRef?.id !== missionId)) {
      fail("risk_veto_mission_mismatch", "A Node Risk veto must carry the exact target mission reference.");
    }
    if (taskId !== null && !missionTaskIds.has(taskId)) {
      fail("risk_veto_task_mismatch", "A task-scoped Risk Auditor veto must identify a task in this exact finance mission.");
    }
    if (!["open", "resolved", "closed", "dismissed"].includes(status)) {
      fail("invalid_risk_veto_projection", "A projected Risk Auditor veto has an unsupported status.");
    }
    if (typeof row.critical !== "boolean") fail("invalid_risk_veto_projection", "A projected Risk Auditor veto must identify whether it is critical.");
    return Object.freeze({
      vetoId: requiredText(row.vetoId, "Risk veto ID"),
      taskId,
      issuedByAgentId,
      critical: row.critical,
      status,
    });
  });
  const riskVetoProjectionPartial = summaryOmitted(projection.summary, "riskVetoes")
    || (Array.isArray(projection.skipped?.riskVetoes) && projection.skipped.riskVetoes.length > 0);

  const tasksById = new Map();
  for (const row of projection.tasks) {
    if (!isPlainObject(row) || row.missionRef?.id !== missionId) continue;
    try {
      validateTaskHandoffEnvelope(row);
    } catch {
      fail("invalid_target_task_projection", "A target task in this mission failed shared handoff-contract validation.");
    }
    if (row.sourceRuntime !== targetRuntime || row.taskRef?.runtime !== targetRuntime
      || row.taskRef?.kind !== "task" || row.missionRef?.runtime !== targetRuntime
      || row.missionRef?.kind !== "mission") {
      fail("invalid_target_task_projection", "A projected target task has an invalid runtime reference.");
    }
    const targetTaskId = requiredText(row.taskRef.id, "Projected target task ID");
    if (!missionTaskIds.has(targetTaskId)) {
      fail("target_task_not_in_mission", "A projected task does not belong to the linked Agent OS mission record.");
    }
    if (tasksById.has(targetTaskId)) fail("duplicate_projected_target_task", "The target projection contains a duplicate task reference.");
    if (!row.originRef) {
      // Older target tasks can remain visible as partial coverage, but are not
      // credited to this Entity Core request without exact task-level provenance.
      continue;
    }
    if (row.originRef.sourceTaskRef?.runtime !== "entity-core"
      || row.originRef.sourceTaskRef?.kind !== "task"
      || row.originRef.sourceTaskRef?.id !== sourceTaskId
      || row.originRef.coordinationMessageId !== coordinationMessageId) {
      fail("target_task_origin_mismatch", "The projected specialist task does not identify this exact Entity Core task and accepted coordination message.");
    }
    const agentId = row.assignedAgentIds?.[0];
    if (row.assignedAgentIds?.length !== 1 || !EXECUTABLE_AGENT_IDS.has(agentId)) {
      fail("unsupported_target_agent", "A target task must identify exactly one executable finance specialist.");
    }
    const missionTask = missionTasksById.get(targetTaskId);
    if (missionTask.agentId && missionTask.agentId !== agentId) {
      fail("target_task_agent_mismatch", "The mission task owner does not match its read-only target task projection.");
    }
    if (missionTask.taskType && missionTask.taskType !== row.taskType) {
      fail("target_task_type_mismatch", "The mission task type does not match its read-only target task projection.");
    }
    if (missionTask.status && missionTask.status !== row.status) {
      fail("target_task_status_mismatch", "The mission task status does not match its read-only target task projection.");
    }
    tasksById.set(targetTaskId, {
      agentId,
      taskType: row.taskType,
      status: row.status,
    });
  }

  const receipts = [];
  const receiptIds = new Set();
  const runIds = new Set();
  for (const row of projection.executionReceipts) {
    if (!isPlainObject(row) || row.taskRef?.runtime !== targetRuntime
      || row.taskRef?.kind !== "task" || !tasksById.has(row.taskRef?.id)) continue;
    try {
      validateExecutionReceiptEnvelope(row);
    } catch {
      fail("invalid_target_receipt", "A receipt associated with this mission failed shared execution-receipt validation.");
    }
    if (row.sourceRuntime !== targetRuntime || row.receiptRef?.runtime !== targetRuntime
      || row.runRef?.runtime !== targetRuntime || row.runRef?.kind !== "run") {
      fail("invalid_target_receipt", "A target execution receipt contains a foreign runtime reference.");
    }
    const targetTaskId = requiredText(row.taskRef.id, "Receipt target task ID");
    const target = tasksById.get(targetTaskId);
    if (row.agentId !== target.agentId) {
      fail("receipt_agent_mismatch", "The receipt agent does not match the assigned target specialist.");
    }
    const receiptId = requiredText(row.receiptRef.id, "Execution receipt ID");
    const runId = requiredText(row.runRef.id, "Execution run ID");
    if (receiptIds.has(receiptId) || runIds.has(runId)) {
      fail("duplicate_target_receipt", "The target projection contains duplicate receipt or run references.");
    }
    receiptIds.add(receiptId);
    runIds.add(runId);
    if (!TASK_OUTCOMES.has(row.outcome) || !VERIFICATION_STATES.has(row.verificationStatus)) {
      fail("invalid_target_receipt", "The receipt contains an unsupported execution or verification state.");
    }
    const resultHash = typeof row.resultHash === "string" ? requiredText(row.resultHash, "Result hash", 80) : null;
    if (resultHash !== null && !/^(?:sha256:)?[a-f0-9]{64}$/i.test(resultHash)) {
      fail("invalid_target_receipt", "The receipt result hash is not a SHA-256 digest.");
    }
    const resultArtifactId = row.resultRef?.kind === "artifact"
      && row.resultRef.runtime === targetRuntime
      ? requiredText(row.resultRef.id, "Result artifact ID") : null;
    const reviewerAgentId = row.reviewerAgentId === undefined ? null
      : requiredText(row.reviewerAgentId, "Receipt reviewer agent ID", 80);
    const verificationRefId = row.verificationRef === undefined ? null
      : (row.verificationRef?.runtime === targetRuntime
        && row.verificationRef?.kind === "verification"
        ? requiredText(row.verificationRef.id, "Receipt verification ID") : null);
    const verificationAtUtc = row.verificationAtUtc === undefined ? null
      : validTimestamp(row.verificationAtUtc, "Receipt verification timestamp");
    if (row.verificationRef !== undefined && !verificationRefId) {
      fail("invalid_target_receipt", "The execution receipt verification reference must remain in the target runtime.");
    }
    receipts.push(Object.freeze({
      targetTaskId,
      receiptId,
      runId,
      agentId: row.agentId,
      taskType: tasksById.get(targetTaskId)?.taskType ?? "",
      outcome: row.outcome,
      verificationStatus: row.verificationStatus,
      reviewerAgentId,
      verificationRefId,
      verificationAtUtc,
      endedAtUtc: validTimestamp(row.endedAtUtc, "Receipt end timestamp"),
      recordedAtUtc: validTimestamp(row.recordedAtUtc, "Receipt record timestamp"),
      resultHash,
      resultArtifactId,
    }));
  }

  receipts.sort((left, right) => Date.parse(left.recordedAtUtc) - Date.parse(right.recordedAtUtc)
    || left.receiptId.localeCompare(right.receiptId));
  const taskProjectionPartial = summaryOmitted(projection.summary, "tasks")
    || (Array.isArray(projection.skipped?.tasks) && projection.skipped.tasks.length > 0);
  const receiptProjectionPartial = summaryOmitted(projection.summary, "executionReceipts")
    || (Array.isArray(projection.skipped?.executionReceipts) && projection.skipped.executionReceipts.length > 0);
  const taskCoverage = !taskProjectionPartial && tasksById.size === missionTaskIds.size ? "complete" : "partial";

  const latestReceiptByTask = new Map();
  for (const row of receipts) latestReceiptByTask.set(row.targetTaskId, row);
  const everyTaskHasReceipt = tasksById.size === missionTaskIds.size
    && [...tasksById.keys()].every((taskId) => latestReceiptByTask.has(taskId));
  const receiptCoverage = taskCoverage === "complete" && !receiptProjectionPartial && everyTaskHasReceipt
    ? "complete" : "partial";
  const latestReceipts = [...latestReceiptByTask.values()];
  const specialistTasks = [...tasksById.entries()].filter(([, task]) => task.agentId !== "risk-auditor");
  const riskAuditorTasks = [...tasksById.entries()].filter(([, task]) => task.agentId === "risk-auditor");
  const riskReviewTasks = riskAuditorTasks.filter(([, task]) => task.taskType === "risk_review");
  const unsupportedRiskAuditorTasks = riskAuditorTasks.filter(([, task]) => task.taskType !== "risk_review");
  const completedTargetTaskCount = [...tasksById.values()].filter((task) => task.status === "completed").length;
  const verifiedSpecialistTaskCount = specialistTasks.filter(([taskId]) => {
    const receipt = latestReceiptByTask.get(taskId);
    return Boolean(receipt && receipt.outcome === "completed"
      && receipt.verificationStatus === "passed"
      && receipt.reviewerAgentId === "risk-auditor"
      && receipt.verificationRefId
      && receipt.verificationAtUtc);
  }).length;
  const completedRiskReviewTaskCount = riskReviewTasks.filter(([taskId, task]) => {
    const receipt = latestReceiptByTask.get(taskId);
    return task.taskType === "risk_review" && task.status === "completed"
      && receipt?.outcome === "completed";
  }).length;
  const openCriticalVetoCount = riskVetoes.filter((item) => item.critical && item.status === "open").length;
  const closeoutReasons = [];
  if (taskCoverage !== "complete") closeoutReasons.push("target_task_coverage_incomplete");
  if (receiptCoverage !== "complete") closeoutReasons.push("terminal_execution_receipt_coverage_incomplete");
  if (riskVetoProjectionPartial) closeoutReasons.push("risk_veto_projection_incomplete");
  if ([...tasksById.values()].some((task) => task.status !== "completed")) {
    closeoutReasons.push("target_tasks_not_all_completed");
  }
  if (latestReceipts.length !== tasksById.size
    || latestReceipts.some((receipt) => receipt.outcome !== "completed")) {
    closeoutReasons.push("one_or_more_target_tasks_did_not_complete");
  }
  if (latestReceipts.some((receipt) => !receipt.resultHash)) {
    closeoutReasons.push("target_execution_result_hash_missing");
  }
  if (specialistTasks.length === 0) closeoutReasons.push("no_specialist_tasks_to_verify");
  if (verifiedSpecialistTaskCount !== specialistTasks.length) {
    closeoutReasons.push("independent_risk_auditor_verification_incomplete");
  }
  if (riskReviewTasks.length > 0 && completedRiskReviewTaskCount !== riskReviewTasks.length) {
    closeoutReasons.push("risk_review_tasks_not_all_completed");
  }
  if (unsupportedRiskAuditorTasks.length > 0) closeoutReasons.push("unsupported_risk_auditor_task_type");
  if (openCriticalVetoCount > 0) closeoutReasons.push("critical_risk_veto_open");
  const closeoutAssessment = Object.freeze({
    ready: closeoutReasons.length === 0,
    outcome: closeoutReasons.length === 0 ? "completed" : "not_ready",
    reasons: Object.freeze([...new Set(closeoutReasons)]),
    targetTaskCount: missionTaskIds.size,
    correlatedTaskCount: tasksById.size,
    completedTargetTaskCount,
    specialistTaskCount: specialistTasks.length,
    verifiedSpecialistTaskCount,
    riskReviewTaskCount: riskReviewTasks.length,
    completedRiskReviewTaskCount,
    terminalReceiptCount: latestReceipts.length,
    openCriticalVetoCount,
  });

  return Object.freeze({
    version: 1,
    targetRuntime,
    sourceTaskId,
    coordinationMessageId,
    missionId,
    targetTaskIds: Object.freeze([...missionTaskIds].sort()),
    targetTaskCount: missionTaskIds.size,
    correlatedTaskCount: tasksById.size,
    taskCoverage,
    receiptCoverage,
    receiptCount: receipts.length,
    receipts: Object.freeze(receipts),
    riskVetoes: Object.freeze(riskVetoes),
    riskVetoCoverage: riskVetoProjectionPartial ? "partial" : "complete",
    closeoutAssessment,
    projectedAt,
  });
}
 
export function correlateBrowserAgentMissionReceipts(input) {
  return correlateAgentMissionReceipts(input, "browser-agent-os", "agent-os");
}

export function correlateNodeAgentMissionReceipts(input) {
  return correlateAgentMissionReceipts(input, "node-agent-os", "node-agent-os");
}

export async function createEntityCoreMissionTerminalReceipt(input) {
  if (!isPlainObject(input)) fail("invalid_terminal_receipt", "Terminal receipt input must be a plain object.");
  const sourceTaskId = requiredText(input.sourceTaskId, "Entity Core source task ID");
  const coordinationMessageId = requiredText(input.coordinationMessageId, "Accepted Coordination Bus message ID");
  const missionId = requiredText(input.missionId, "Linked Agent OS mission ID");
  const summary = input.receiptSummary;
  const targetRuntime = input.targetRuntime ?? summary?.targetRuntime ?? "browser-agent-os";
  if (!["browser-agent-os", "node-agent-os"].includes(targetRuntime)) {
    fail("invalid_terminal_receipt", "Terminal receipt target runtime is not supported.");
  }
  if (!isPlainObject(summary) || summary.sourceTaskId !== sourceTaskId
    || summary.coordinationMessageId !== coordinationMessageId || summary.missionId !== missionId
    || summary.taskCoverage !== "complete" || summary.receiptCoverage !== "complete"
    || !Array.isArray(summary.targetTaskIds) || summary.targetTaskIds.length !== summary.targetTaskCount
    || !isPlainObject(summary.closeoutAssessment) || summary.closeoutAssessment.ready !== true
    || summary.closeoutAssessment.outcome !== "completed"
    || summary.closeoutAssessment.openCriticalVetoCount !== 0
    || summary.riskVetoCoverage !== "complete"
    || summary.closeoutAssessment.reasons?.length !== 0
    || summary.closeoutAssessment.completedTargetTaskCount !== summary.targetTaskCount
    || summary.closeoutAssessment.correlatedTaskCount !== summary.targetTaskCount
    || summary.closeoutAssessment.terminalReceiptCount !== summary.targetTaskCount
    || summary.closeoutAssessment.verifiedSpecialistTaskCount !== summary.closeoutAssessment.specialistTaskCount
    || !Array.isArray(summary.riskVetoes) || summary.riskVetoes.some((veto) =>
      veto?.issuedByAgentId !== "risk-auditor" || (veto.critical === true && veto.status === "open"))
    || !Array.isArray(summary.receipts) || summary.receipts.length > 250) {
    fail("terminal_receipt_not_ready", "A complete, source-linked, Risk-verified mission closeout assessment is required.");
  }

  const missionTaskIds = new Set(summary.targetTaskIds.map((id) => requiredText(id, "Target mission task ID")));
  if (missionTaskIds.size !== summary.targetTaskCount) {
    fail("terminal_receipt_not_ready", "The target mission task ID set is incomplete or duplicated.");
  }
  if (summary.riskVetoes.some((veto) => veto.taskId !== null && !missionTaskIds.has(veto.taskId))) {
    fail("terminal_receipt_not_ready", "A task-scoped Risk Auditor veto does not belong to the linked target mission.");
  }

  const latestByTask = new Map();
  for (const row of summary.receipts) {
    if (!isPlainObject(row)) fail("invalid_terminal_receipt", "A target execution receipt is malformed.");
    const taskId = requiredText(row.targetTaskId, "Target task ID");
    const previous = latestByTask.get(taskId);
    if (!previous || Date.parse(row.recordedAtUtc) > Date.parse(previous.recordedAtUtc)
      || (row.recordedAtUtc === previous.recordedAtUtc && row.receiptId.localeCompare(previous.receiptId) > 0)) {
      latestByTask.set(taskId, row);
    }
  }
  const receipts = [...latestByTask.values()].sort((left, right) => left.targetTaskId.localeCompare(right.targetTaskId));
  if (receipts.length !== missionTaskIds.size || receipts.some((row) => !missionTaskIds.has(row.targetTaskId))) {
    fail("terminal_receipt_not_ready", "Every target mission task must have exactly one latest terminal execution receipt.");
  }
  const assessment = summary.closeoutAssessment;
  const verifiedSpecialistTaskCount = receipts.filter((row) => row.agentId !== "risk-auditor"
    && row.outcome === "completed" && row.verificationStatus === "passed"
    && row.reviewerAgentId === "risk-auditor" && Boolean(row.verificationRefId)
    && Boolean(row.verificationAtUtc)).length;
  const specialistTaskCount = receipts.filter((row) => row.agentId !== "risk-auditor").length;
  const riskReviewTaskCount = receipts.filter((row) => row.agentId === "risk-auditor"
    && row.taskType === "risk_review").length;
  const unsupportedRiskAuditorTaskCount = receipts.filter((row) => row.agentId === "risk-auditor"
    && row.taskType !== "risk_review").length;
  if (receipts.length !== summary.targetTaskCount
    || receipts.length !== assessment.targetTaskCount
    || verifiedSpecialistTaskCount !== specialistTaskCount
    || specialistTaskCount !== assessment.specialistTaskCount
    || riskReviewTaskCount !== assessment.riskReviewTaskCount
    || assessment.completedRiskReviewTaskCount !== riskReviewTaskCount
    || unsupportedRiskAuditorTaskCount > 0
    || receipts.some((row) => row.outcome !== "completed"
      || !/^sha256:[a-f0-9]{64}$/i.test(row.resultHash ?? "")
      || (row.agentId !== "risk-auditor" && (row.verificationStatus !== "passed"
        || row.reviewerAgentId !== "risk-auditor" || !row.verificationRefId || !row.verificationAtUtc))
      || (row.agentId === "risk-auditor" && row.taskType !== "risk_review"))) {
    fail("terminal_receipt_not_ready", "Every mission task needs a terminal completed receipt and every specialist deliverable needs a passed Risk Auditor verification.");
  }

  const targetExecutionReceiptRefs = receipts.map((row) => Object.freeze({
    targetTaskRef: Object.freeze({ runtime: targetRuntime, kind: "task", id: row.targetTaskId }),
    receiptRef: Object.freeze({ runtime: targetRuntime, kind: "execution-receipt", id: row.receiptId }),
    runRef: Object.freeze({ runtime: targetRuntime, kind: "run", id: row.runId }),
    agentId: row.agentId,
    taskType: row.taskType,
    outcome: row.outcome,
    verificationStatus: row.verificationStatus,
    reviewerAgentId: row.reviewerAgentId ?? null,
    verificationRef: row.verificationRefId
      ? Object.freeze({ runtime: targetRuntime, kind: "verification", id: row.verificationRefId })
      : null,
    verificationAtUtc: row.verificationAtUtc,
    resultHash: row.resultHash,
    resultArtifactId: row.resultArtifactId,
  }));
  const material = {
    version: 1,
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: sourceTaskId },
    sourceMessageRef: { runtime: "entity-core", kind: "message", id: coordinationMessageId },
    targetMissionRef: { runtime: targetRuntime, kind: "mission", id: missionId },
    outcome: "completed",
    targetTaskCount: receipts.length,
    verifiedSpecialistTaskCount: assessment.verifiedSpecialistTaskCount,
    riskReviewTaskCount: assessment.riskReviewTaskCount,
    targetExecutionReceiptRefs,
  };
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    fail("secure_hash_unavailable", "Secure hashing is required before Entity Core can issue a terminal mission receipt.");
  }
  const digestBytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(material)));
  const digest = Array.from(new Uint8Array(digestBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const recordedAtUtc = validTimestamp(input.recordedAtUtc ?? summary.projectedAt, "Terminal receipt timestamp");

  return Object.freeze({
    ...material,
    receiptId: "mission_execution_" + digest.slice(0, 32),
    resultHash: "sha256:" + digest,
    receiptCount: targetExecutionReceiptRefs.length,
    openCriticalVetoCount: assessment.openCriticalVetoCount,
    recordedAtUtc,
  });
}
