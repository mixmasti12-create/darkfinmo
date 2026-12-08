const ID_PATTERN = /^[A-Za-z0-9._:-]{1,180}$/;
const MISSION_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{1,99}$/;

function fail(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = "invalid_node_handoff";
  return error;
}

function text(value, label, maxLength) {
  if (typeof value !== "string") throw fail(label + " must be text.");
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength
    || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw fail(label + " is missing or outside its allowed bounds.");
  }
  return normalized;
}

function origin(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw fail("A structured Node handoff is required.");
  const targetRuntime = input.targetRuntime;
  const sourceEntityTaskId = text(input.sourceEntityTaskId, "Source Entity Core task ID", 180);
  const sourceCoordinationMessageId = text(input.sourceCoordinationMessageId, "Source Coordination Bus message ID", 180);
  const sourceDispatchReceiptId = text(input.sourceDispatchReceiptId, "Source dispatch receipt ID", 220);
  if (targetRuntime !== "node-agent-os"
    || !ID_PATTERN.test(sourceEntityTaskId)
    || !ID_PATTERN.test(sourceCoordinationMessageId)
    || sourceDispatchReceiptId !== "dispatch_receipt_" + sourceCoordinationMessageId) {
    throw fail("The Node handoff source task/message/receipt tuple is invalid.");
  }
  return {
    targetRuntime,
    sourceEntityTaskId,
    sourceCoordinationMessageId,
    sourceDispatchReceiptId,
  };
}

export function normalizeNodeHandoffPrepare(input) {
  const source = origin(input);
  const objective = text(input.objective, "Mission objective", 500);
  const priority = input.priority === undefined ? 3 : input.priority;
  if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
    throw fail("Mission priority must be an integer from 1 to 5.");
  }
  return { ...source, objective, priority, createdByAgentId: "commander" };
}

export function normalizeNodeHandoffCommit(input) {
  const source = origin(input);
  const missionId = text(input.missionId, "Prepared Node mission ID", 100);
  if (!MISSION_ID_PATTERN.test(missionId)) throw fail("Prepared Node mission ID is invalid.");
  if (input.agentId !== "data-scout" || input.taskType !== "finance_research") {
    throw fail("The first inbound Node handoff supports only a Data Scout finance_research task.");
  }
  const taskObjective = text(input.taskObjective, "Data Scout task objective", 500);
  const context = typeof input.context === "string" ? input.context.trim() : "";
  if (context.length > 2_400 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(context)) {
    throw fail("Handoff context exceeds the safe text limit.");
  }
  const receipt = input.dispatchReceipt;
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    throw fail("The source-owned accepted dispatch receipt is required.");
  }
  const decidedAt = text(receipt.decidedAt, "Receipt decision timestamp", 40);
  const decidedMs = Date.parse(decidedAt);
  const expiresAt = receipt.expiresAt == null ? null : text(receipt.expiresAt, "Receipt expiry timestamp", 40);
  const expiresMs = expiresAt == null ? null : Date.parse(expiresAt);
  if (!Number.isFinite(decidedMs) || (expiresAt !== null && (!Number.isFinite(expiresMs) || decidedMs > expiresMs))) {
    throw fail("The accepted source receipt timestamps are invalid.");
  }
  const sourceMessageId = source.sourceCoordinationMessageId;
  const accepted = receipt.receiptId === source.sourceDispatchReceiptId
    && receipt.sourceMessageId === sourceMessageId
    && receipt.sourceRuntime === "entity-core"
    && receipt.sourceTaskRef?.runtime === "entity-core"
    && receipt.sourceTaskRef?.kind === "task"
    && receipt.sourceTaskRef?.id === source.sourceEntityTaskId
    && receipt.sourceMessageRef?.runtime === "entity-core"
    && receipt.sourceMessageRef?.kind === "message"
    && receipt.sourceMessageRef?.id === sourceMessageId
    && receipt.targetRuntime === "node-agent-os"
    && receipt.targetRecipientId === "commander"
    && receipt.outcome === "accepted"
    && receipt.targetMissionRef?.runtime === "node-agent-os"
    && receipt.targetMissionRef?.kind === "mission"
    && receipt.targetMissionRef?.id === missionId;
  if (!accepted) throw fail("The accepted dispatch receipt does not match this exact Node target mission and Entity Core source tuple.");
  return {
    ...source,
    missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    taskObjective,
    context,
    receipt: {
      receiptId: receipt.receiptId,
      sourceMessageId: receipt.sourceMessageId,
      sourceRuntime: receipt.sourceRuntime,
      sourceTaskRef: { ...receipt.sourceTaskRef },
      sourceMessageRef: { ...receipt.sourceMessageRef },
      targetRuntime: receipt.targetRuntime,
      targetRecipientId: receipt.targetRecipientId,
      outcome: receipt.outcome,
      targetMissionRef: { ...receipt.targetMissionRef },
      decidedAt,
      expiresAt,
    },
  };
}
