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
export function correlateBrowserAgentMissionReceipts(input) {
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
    || message.recipientSystem !== "agent-os"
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
    || requiredText(mission.sourceCoordinationMessageId, "Mission source coordination message ID") !== coordinationMessageId) {
    fail("mission_origin_mismatch", "The Agent OS mission does not identify this exact source task and accepted coordination message.");
  }

  if (projection.sourceRuntime !== TARGET_RUNTIME || projection.readOnly !== true
    || !Array.isArray(projection.tasks) || !Array.isArray(projection.executionReceipts)
    || !isPlainObject(projection.summary)) {
    fail("invalid_target_projection", "A read-only Browser Agent OS handoff projection is required.");
  }
  const projectedAt = validTimestamp(projection.generatedAt, "Projection timestamp");
  if (!Array.isArray(mission.tasks) || mission.tasks.length > 1_000) {
    fail("invalid_target_mission", "The target mission task list is missing or exceeds the safety limit.");
  }

  const missionTaskIds = new Set();
  for (const row of mission.tasks) {
    if (!isPlainObject(row)) fail("invalid_target_mission", "The target mission contains a malformed task record.");
    const id = requiredText(row.taskId, "Target mission task ID");
    if (missionTaskIds.has(id)) fail("duplicate_target_task", "The target mission contains duplicate task IDs.");
    missionTaskIds.add(id);
  }

  const tasksById = new Map();
  for (const row of projection.tasks) {
    if (!isPlainObject(row) || row.missionRef?.id !== missionId) continue;
    try {
      validateTaskHandoffEnvelope(row);
    } catch {
      fail("invalid_target_task_projection", "A target task in this mission failed shared handoff-contract validation.");
    }
    if (row.sourceRuntime !== TARGET_RUNTIME || row.taskRef?.runtime !== TARGET_RUNTIME
      || row.taskRef?.kind !== "task" || row.missionRef?.runtime !== TARGET_RUNTIME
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
    tasksById.set(targetTaskId, { agentId, status: row.status });
  }

  const receipts = [];
  const receiptIds = new Set();
  const runIds = new Set();
  for (const row of projection.executionReceipts) {
    if (!isPlainObject(row) || row.taskRef?.runtime !== TARGET_RUNTIME
      || row.taskRef?.kind !== "task" || !tasksById.has(row.taskRef?.id)) continue;
    try {
      validateExecutionReceiptEnvelope(row);
    } catch {
      fail("invalid_target_receipt", "A receipt associated with this mission failed shared execution-receipt validation.");
    }
    if (row.sourceRuntime !== TARGET_RUNTIME || row.receiptRef?.runtime !== TARGET_RUNTIME
      || row.runRef?.runtime !== TARGET_RUNTIME || row.runRef?.kind !== "run") {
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
      && row.resultRef.runtime === TARGET_RUNTIME
      ? requiredText(row.resultRef.id, "Result artifact ID") : null;
    receipts.push(Object.freeze({
      targetTaskId,
      receiptId,
      runId,
      agentId: row.agentId,
      outcome: row.outcome,
      verificationStatus: row.verificationStatus,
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
  const receiptCoverage = taskCoverage === "partial" || receiptProjectionPartial ? "partial" : "complete";

  return Object.freeze({
    version: 1,
    sourceTaskId,
    coordinationMessageId,
    missionId,
    targetTaskCount: missionTaskIds.size,
    correlatedTaskCount: tasksById.size,
    taskCoverage,
    receiptCoverage,
    receiptCount: receipts.length,
    receipts: Object.freeze(receipts),
    projectedAt,
  });
}
