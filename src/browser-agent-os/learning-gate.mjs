const TERMINAL_TASK_STATES = new Set([
  "completed",
  "failed",
  "blocked",
  "cancelled",
  "needs_review",
]);

function hasTaskId(task) {
  return Boolean(task && typeof task.taskId === "string" && task.taskId.trim());
}

/**
 * True only when an auto-dispatched research mission has reached a terminal
 * state and every completed reviewable specialist deliverable has both a
 * passed task verification and its own completed auto-dispatched Risk review.
 *
 * Failed specialist tasks remain visible terminal outcomes; they are not
 * treated as successful deliverables and do not require a success review.
 */
export function isBrowserLearningReviewEligible(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return false;

  const primaryResearchTasks = tasks.filter((task) =>
    hasTaskId(task)
    && ["data-scout", "ux-intelligence"].includes(task.agentId)
    && ["finance_research", "news_research"].includes(task.taskType)
    && task.status === "completed"
    && task.input?.autoDispatch === true
  );

  const completedQuantTasks = tasks.filter((task) =>
    hasTaskId(task)
    && task.agentId === "quant-strategist"
    && task.taskType === "finance_calculation"
    && task.status === "completed"
    && task.input?.autoDispatch === true
  );

  const reviewableTasks = [...primaryResearchTasks, ...completedQuantTasks];
  if (primaryResearchTasks.length === 0) return false;

  const completedRiskReviews = tasks.filter((task) =>
    task.agentId === "risk-auditor"
    && task.taskType === "risk_review"
    && task.status === "completed"
    && task.input?.autoDispatch === true
    && typeof task.input?.targetTaskId === "string"
    && task.input.targetTaskId.trim().length > 0
  );

  const allReviewableTasksPassed = reviewableTasks.every((task) =>
    task.verificationStatus === "passed"
    && completedRiskReviews.some((review) => review.input.targetTaskId === task.taskId)
  );
  const allTasksTerminal = tasks.every((task) =>
    Boolean(task) && TERMINAL_TASK_STATES.has(task.status)
  );

  return allReviewableTasksPassed && allTasksTerminal;
}
