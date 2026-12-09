import { getEntityAgentCheckpoint } from "./autonomous-entity-core.ts";

/**
 * Projects owner-review candidates only from the exact completed Data Scout
 * checkpoint and matching account-bound, passing Risk source-provenance receipt.
 * This records an owner's disposition; it does not determine claim truth.
 */
export async function loadEntityCoreOwnerClaimReview(input = {}) {
  const { state, task, accountId, claimDispositions } = input;
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    throw new TypeError("Entity Core owner review requires the current persisted task state.");
  }
  if (!task || typeof task !== "object" || Array.isArray(task)
    || task.status !== "completed"
    || task.capabilityId !== "finance-news.direct-research") {
    throw new Error("Owner claim review is available only for a completed Finance & News research task.");
  }
  const taskId = typeof task.taskId === "string" ? task.taskId.trim() : "";
  const traceId = typeof task.traceId === "string" ? task.traceId.trim() : "";
  const executionRunId = typeof task.executionRunId === "string" ? task.executionRunId.trim() : "";
  if (!taskId || !traceId || !executionRunId) {
    throw new Error("Owner claim review requires the task's exact execution-run identity.");
  }
  if (typeof accountId !== "string" || !accountId.trim()
    || task.canonicalAccountId !== accountId) {
    throw new Error("Owner claim review requires the authenticated account that owns this exact task.");
  }
  if (!claimDispositions || typeof claimDispositions.project !== "function"
    || typeof claimDispositions.list !== "function") {
    throw new TypeError("The Entity Core owner claim-disposition adapter is unavailable.");
  }

  const checkpoint = getEntityAgentCheckpoint(
    state, "data-scout", taskId, "collect-finance-evidence", executionRunId,
  );
  if (!checkpoint || checkpoint.traceId !== traceId || checkpoint.phase !== "completed"
    || !checkpoint.state?.output || typeof checkpoint.state.output !== "object"
    || Array.isArray(checkpoint.state.output)) {
    throw new Error("The exact completed Data Scout output is unavailable for this execution run. No summary-based claim reconstruction is allowed.");
  }

  const verification = (Array.isArray(state.executionVerifications) ? state.executionVerifications : [])
    .find((item) => item.taskId === taskId
      && item.traceId === traceId
      && item.executionRunId === executionRunId
      && item.accountId === accountId
      && item.reviewerAgentId === "risk-auditor"
      && item.reviewedAgentId === "data-scout"
      && item.reviewedStepId === "collect-finance-evidence"
      && item.reviewerStepId === "audit-finance-evidence"
      && item.reviewScope === "source-provenance"
      && item.verificationStatus === "passed");
  if (!verification || typeof verification.verificationId !== "string" || !verification.verificationId) {
    throw new Error("No matching account-bound passing Risk Auditor source-provenance verification exists for this Data Scout output.");
  }

  const reviewedOutput = checkpoint.state.output;
  const projection = await claimDispositions.project({
    accountId,
    taskId,
    traceId,
    executionRunId,
    verificationId: verification.verificationId,
    reviewedOutput,
  });
  const history = await claimDispositions.list({
    accountId,
    taskId,
    verificationId: verification.verificationId,
    limit: 200,
  });
  const candidates = Array.isArray(projection?.candidates) ? projection.candidates : [];
  return {
    taskId,
    traceId,
    executionRunId,
    accountId,
    verificationId: verification.verificationId,
    reviewedOutput,
    readiness: typeof projection?.readiness === "string" ? projection.readiness : "unknown",
    candidates,
    history: Array.isArray(history) ? history : [],
  };
}
