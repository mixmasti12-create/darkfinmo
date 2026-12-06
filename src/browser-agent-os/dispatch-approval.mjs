/**
 * Approval and source-lineage gate for Browser Agent OS dispatch.
 *
 * Entity Core and Browser Agent OS retain separate stores. This validator
 * consumes only the accepted Coordination Bus envelope and bounded mission
 * metadata; it never imports a source task payload, objective or private memory.
 */

function textId(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function getEntityCoreMissionDispatchBlockReason(mission, acceptedMessage) {
  if (!mission || typeof mission !== "object" || Array.isArray(mission)) {
    return "The target Finance mission is unavailable for dispatch.";
  }

  const missionId = textId(mission.missionId);
  const sourceEntityTaskId = textId(mission.sourceEntityTaskId);
  const sourceCoordinationMessageId = textId(mission.sourceCoordinationMessageId);
  const isEntityCoreHandoff = mission.intakeSource === "entity-core-handoff"
    || Boolean(sourceEntityTaskId)
    || Boolean(sourceCoordinationMessageId);

  // Commander-created finance missions do not require a cross-runtime handoff.
  if (!isEntityCoreHandoff) return null;

  if (!missionId || !sourceEntityTaskId || !sourceCoordinationMessageId) {
    return "The Entity Core-origin mission is missing its exact source task and Coordination Bus message references.";
  }
  if (mission.scope !== "finance_only") {
    return "An Entity Core-origin mission must remain finance-only before specialist dispatch.";
  }

  const messageMatches = Boolean(
    acceptedMessage
    && typeof acceptedMessage === "object"
    && !Array.isArray(acceptedMessage)
    && textId(acceptedMessage.messageId) === sourceCoordinationMessageId
    && acceptedMessage.senderSystem === "entity-core"
    && acceptedMessage.senderId === "entity-core"
    && acceptedMessage.recipientSystem === "agent-os"
    && acceptedMessage.recipientId === "commander"
    && acceptedMessage.messageType === "handoff"
    && textId(acceptedMessage.entityTaskRef) === sourceEntityTaskId
    && textId(acceptedMessage.missionRef) === missionId
    && acceptedMessage.status === "completed"
  );
  if (!messageMatches) {
    return "The exact Entity Core handoff has not been accepted and linked to this Finance mission.";
  }

  if (!Array.isArray(mission.tasks)) {
    return "The target mission task ledger is unavailable; specialist dispatch is blocked.";
  }
  const liveTasks = mission.tasks.filter((task) =>
    task && typeof task === "object" && !Array.isArray(task)
      && ["queued", "running", "waiting_children"].includes(task.status)
  );
  const uncorrelatedTask = liveTasks.find((task) =>
    textId(task.sourceEntityTaskId) !== sourceEntityTaskId
      || textId(task.sourceCoordinationMessageId) !== sourceCoordinationMessageId
  );
  if (uncorrelatedTask) {
    return "A queued or running target specialist task is missing the exact Entity Core task origin and accepted Coordination Bus message.";
  }

  return null;
}
