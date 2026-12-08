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
      return freshness.status !== "fresh";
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
    case "trace":
      return /fail|block|stale|unavailable|timeout|incomplete|gap|missing|rejected|retry|abstain/i
        .test(String(record.eventType ?? "") + " " + String(record.summary ?? ""));
    default:
      return false;
  }
}
