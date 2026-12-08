/**
 * Pure acceptance predicate for the exact source records cited by an Evolution
 * re-research proposal. The same predicate is used when the proposal is first
 * produced and again immediately before owner approval or task queueing.
 */
export function isActionableResearchGapRecord(record: Record<string, unknown>): boolean {
  switch (record.type) {
    case "evidence": {
      const freshness = record.freshness && typeof record.freshness === "object" && !Array.isArray(record.freshness)
        ? record.freshness as Record<string, unknown>
        : {};
      const freshnessStatus = typeof record.freshness === "string" ? record.freshness : freshness.status;
      return freshnessStatus !== "fresh";
    }
    case "task": {
      const status = String(record.status ?? "");
      const evidenceRefs = Array.isArray(record.evidenceRefs) ? record.evidenceRefs : [];
      return ["failed", "blocked", "interrupted", "waiting_for_input"].includes(status)
        || (status === "completed" && record.verificationStatus !== "passed")
        || (status === "completed" && evidenceRefs.length === 0);
    }
    case "run":
      return ["failed", "recovered"].includes(String(record.status ?? ""));
    case "trace": {
      const text = String(record.eventType ?? "") + " " + String(record.summary ?? "");
      const resolved = /\b(?:gap|issue|source|task|run)\b.{0,80}\b(?:resolved|closed|cleared|completed|passed|verified)\b|\b(?:resolved|closed|cleared|completed|passed|verified)\b.{0,80}\b(?:gap|issue|source|task|run)\b/i;
      if (resolved.test(text)) return false;
      return /fail|block|stale|unavailable|timeout|incomplete|gap|missing|rejected|retry|abstain/i.test(text);
    }
    default:
      return false;
  }
}


/**
 * Assert that the exact Data Scout task being executed is the task queued from
 * this proposal, after two separate owner actions and an independent Risk pass.
 * This is a structural binding check; the caller must also revalidate hashes,
 * source state and open vetoes against the current IndexedDB records.
 */
export function assertQueuedResearchFollowupExecutionMatches(
  proposal: Record<string, unknown>,
  task: Record<string, unknown>,
  proposalId: string,
  taskId: string,
): void {
  if (proposal.status !== "queued" || proposal.queuedTaskId !== taskId
    || proposal.approvedByAgentId !== "commander"
    || typeof proposal.approvedAt !== "string" || !Number.isFinite(Date.parse(proposal.approvedAt))
    || typeof proposal.ownerApprovedAt !== "string" || !Number.isFinite(Date.parse(proposal.ownerApprovedAt))
    || typeof proposal.queuedAt !== "string" || !Number.isFinite(Date.parse(proposal.queuedAt))
    || proposal.riskStatus !== "passed"
    || proposal.targetAgentId !== "data-scout"
    || proposal.taskType !== "finance_research") {
    throw new Error("Targeted research execution requires the exact queued, owner-approved, Risk-passed Data Scout proposal.");
  }

  const taskInput = task.input && typeof task.input === "object" && !Array.isArray(task.input)
    ? task.input as Record<string, unknown>
    : {};
  const sourceReferencesMatch = JSON.stringify(taskInput.sourceReferences) === JSON.stringify(proposal.sourceReferences);
  if (task.taskId !== taskId || task.status !== "running"
    || task.agentId !== "data-scout" || task.taskType !== "finance_research"
    || task.missionId !== proposal.missionId || task.objective !== proposal.objective
    || taskInput.requestType !== "targeted_research_followup"
    || taskInput.targetAgentId !== "data-scout"
    || taskInput.researchFollowupId !== proposalId
    || taskInput.proposalHash !== proposal.proposalHash
    || taskInput.query !== proposal.query
    || taskInput.reason !== proposal.reason
    || taskInput.expectedEvidence !== proposal.expectedEvidence
    || taskInput.autoDispatch !== false
    || !sourceReferencesMatch) {
    throw new Error("The running Data Scout task does not exactly match the approved targeted research proposal.");
  }
}
