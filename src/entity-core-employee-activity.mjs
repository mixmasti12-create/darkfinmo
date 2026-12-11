const EMPLOYEE_IDS = Object.freeze([
  "commander", "data-scout", "quant-strategist",
  "risk-auditor", "ux-intelligence", "evolution-agent",
]);

function records(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && !Array.isArray(item)) : [];
}
function timestamp(value) {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? { value: new Date(parsed).toISOString(), milliseconds: parsed } : null;
}
function text(value, maximum = 180) {
  if (typeof value !== "string") return "";
  const cleaned = Array.from(value).filter((character) => {
    const code = character.charCodeAt(0);
    return code > 0x1f && code !== 0x7f;
  }).join("");
  return cleaned.trim().slice(0, maximum);
}
function latestByTimestamp(items, getTimestamp) {
  let latest = null;
  let latestMilliseconds = -Infinity;
  for (const item of items) {
    const parsed = timestamp(getTimestamp(item));
    if (parsed && parsed.milliseconds > latestMilliseconds) {
      latest = { item, recordedAt: parsed.value };
      latestMilliseconds = parsed.milliseconds;
    }
  }
  return latest;
}

/**
 * Projects only task/step/receipt metadata for the six Entity Core employee cards.
 * It deliberately excludes private memory, workspace artifact contents, model prompts,
 * tool inputs/outputs and all Node Agent OS / Browser Agent OS stores.
 */
export function createEntityCoreEmployeeActivityReport(state) {
  const source = state && typeof state === "object" && !Array.isArray(state) ? state : {};
  const tasks = records(source.tasks);
  const checkpoints = records(source.agentCheckpoints);
  const invocations = records(source.executionToolInvocations);
  const verifications = records(source.executionVerifications);

  return Object.fromEntries(EMPLOYEE_IDS.map((agentId) => {
    const assignedTasks = tasks.filter((task) =>
      Array.isArray(task.executionPlan?.steps)
      && task.executionPlan.steps.some((step) => step && step.agentId === agentId),
    );
    const roleCheckpoints = checkpoints.filter((item) =>
      item.agentId === agentId
      && typeof item.taskId === "string"
      && typeof item.traceId === "string"
      && typeof item.stepId === "string"
      && ["started", "completed", "failed"].includes(item.phase)
      && timestamp(item.recordedAt),
    );
    const roleInvocations = invocations.filter((item) =>
      item.agentId === agentId
      && ["started", "succeeded", "failed", "interrupted"].includes(item.status)
      && (timestamp(item.startedAtUtc) || timestamp(item.endedAtUtc)),
    );
    const reviewsPerformed = agentId === "risk-auditor"
      ? verifications.filter((item) => item.reviewerAgentId === "risk-auditor"
        && ["passed", "failed"].includes(item.verificationStatus)
        && timestamp(item.recordedAtUtc))
      : [];
    const reviewedByRisk = verifications.filter((item) =>
      item.reviewerAgentId === "risk-auditor"
      && item.reviewedAgentId === agentId
      && ["passed", "failed"].includes(item.verificationStatus)
      && timestamp(item.recordedAtUtc),
    );
    const latestCheckpoint = latestByTimestamp(roleCheckpoints, (item) => item.recordedAt);
    const latestInvocation = latestByTimestamp(roleInvocations, (item) =>
      timestamp(item.endedAtUtc) ? item.endedAtUtc : item.startedAtUtc);
    const latestReview = latestByTimestamp(
      agentId === "risk-auditor" ? reviewsPerformed : reviewedByRisk,
      (item) => item.recordedAtUtc,
    );
    const latestCandidates = [
      latestCheckpoint ? { kind: "checkpoint", recordedAt: latestCheckpoint.recordedAt } : null,
      latestInvocation ? { kind: "tool-receipt", recordedAt: latestInvocation.recordedAt } : null,
      latestReview ? { kind: "risk-review", recordedAt: latestReview.recordedAt } : null,
    ].filter(Boolean).sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt));
    const latestCheckpointTask = latestCheckpoint
      ? tasks.find((task) => task.taskId === latestCheckpoint.item.taskId) ?? null
      : null;

    const countPhase = (phase) => roleCheckpoints.filter((item) => item.phase === phase).length;
    const countInvocation = (status) => roleInvocations.filter((item) => item.status === status).length;
    const countReviews = (items, status) => items.filter((item) => item.verificationStatus === status).length;

    return [agentId, {
      assignedTaskCount: assignedTasks.length,
      completedTaskCount: assignedTasks.filter((task) => task.status === "completed").length,
      activeTaskCount: assignedTasks.filter((task) => ["created", "running", "delegated"].includes(task.status)).length,
      waitingTaskCount: assignedTasks.filter((task) => ["waiting-for-input", "waiting-for-approval"].includes(task.status)).length,
      failedTaskCount: assignedTasks.filter((task) => ["failed", "interrupted", "cancelled"].includes(task.status)).length,
      checkpointCounts: {
        started: countPhase("started"),
        completed: countPhase("completed"),
        failed: countPhase("failed"),
      },
      toolReceiptCounts: {
        started: countInvocation("started"),
        succeeded: countInvocation("succeeded"),
        failed: countInvocation("failed"),
        interrupted: countInvocation("interrupted"),
      },
      riskReviewCounts: agentId === "risk-auditor"
        ? {
            performed: reviewsPerformed.length,
            passed: countReviews(reviewsPerformed, "passed"),
            failed: countReviews(reviewsPerformed, "failed"),
          }
        : {
            reviewed: reviewedByRisk.length,
            passed: countReviews(reviewedByRisk, "passed"),
            failed: countReviews(reviewedByRisk, "failed"),
          },
      latestActivity: latestCandidates[0] ?? null,
      latestCheckpoint: latestCheckpoint ? {
        taskId: text(latestCheckpoint.item.taskId, 120),
        stepId: text(latestCheckpoint.item.stepId, 100),
        phase: latestCheckpoint.item.phase,
        attempt: Number.isInteger(latestCheckpoint.item.attempt) && latestCheckpoint.item.attempt > 0
          ? latestCheckpoint.item.attempt : 1,
        recordedAt: latestCheckpoint.recordedAt,
        taskStatus: text(latestCheckpointTask?.status, 40) || null,
        taskQuery: text(latestCheckpointTask?.query, 140) || null,
      } : null,
    }];
  }));
}
