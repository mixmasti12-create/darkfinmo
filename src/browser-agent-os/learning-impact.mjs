const EXECUTABLE_SPECIALIST_IDS = new Set([
  "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence",
]);
const TERMINAL_TASK_STATUSES = new Set([
  "completed", "failed", "blocked", "cancelled", "needs_review", "interrupted", "expired",
]);
const WINDOW_DAYS = 30;
const WINDOW_MS = WINDOW_DAYS * 24 * 60 * 60 * 1000;
const MINIMUM_TASKS_PER_WINDOW = 5;
const APPROVED_RULE_LIMIT = 50;
const TASK_LIMIT_PER_AGENT = 500;

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function ratio(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 10_000 : null;
}
function percentagePointDelta(before, after) {
  return before === null || after === null
    ? null
    : Math.round((after - before) * 10_000) / 100;
}
function timestamp(value) {
  const result = Date.parse(typeof value === "string" ? value : "");
  return Number.isFinite(result) ? result : null;
}
function complexityOf(task) {
  const value = typeof task.complexity === "string" ? task.complexity.trim() : "";
  return value && value !== "unclassified" ? value : "unclassified";
}
function cohortKey(task) {
  return [task.agentId, task.taskType, complexityOf(task)].join("\u0000");
}
function eligibleTerminalTask(task) {
  if (!isRecord(task) || !TERMINAL_TASK_STATUSES.has(String(task.status ?? ""))) return false;
  if (task.status === "completed") return ["passed", "failed"].includes(String(task.verificationStatus ?? ""));
  return true;
}
function summarizeWindow(tasks) {
  const eligible = tasks.filter(eligibleTerminalTask);
  const completedCount = eligible.filter((task) => task.status === "completed").length;
  const failedCount = eligible.filter((task) => task.status === "failed").length;
  const blockedCount = eligible.filter((task) => task.status === "blocked").length;
  const needsReviewCount = eligible.filter((task) => task.status === "needs_review").length;
  const cancelledOrExpiredCount = eligible.filter((task) =>
    task.status === "cancelled" || task.status === "expired" || task.status === "interrupted").length;
  const recorded = eligible.filter((task) => task.verificationStatus === "passed" || task.verificationStatus === "failed");
  const passed = recorded.filter((task) => task.verificationStatus === "passed").length;
  const failed = recorded.filter((task) => task.verificationStatus === "failed").length;
  return {
    taskCount: eligible.length,
    excludedTaskCount: tasks.length - eligible.length,
    completedCount,
    failedCount,
    blockedCount,
    needsReviewCount,
    cancelledOrExpiredCount,
    recordedVerificationCount: recorded.length,
    recordedPassedVerificationCount: passed,
    recordedFailedVerificationCount: failed,
    completionRate: ratio(completedCount, eligible.length),
    recordedVerificationCoverageRate: ratio(recorded.length, eligible.length),
    recordedVerificationPassRate: ratio(passed, recorded.length),
  };
}
function taskIdForReference(reference, missionId, indexes) {
  if (!isRecord(reference) || typeof reference.id !== "string") return null;
  const id = reference.id;
  let source = null;
  if (reference.type === "task") source = indexes.tasks.get(id) ?? null;
  else if (reference.type === "run") source = indexes.runs.get(id) ?? null;
  else if (reference.type === "trace") source = indexes.traces.get(id) ?? null;
  else if (reference.type === "evidence") source = indexes.evidence.get(id) ?? null;
  else if (reference.type === "calculation") source = indexes.calculations.get(id) ?? null;
  if (!source || source.missionId !== missionId) return null;
  if (reference.type === "task") return source.taskId === id ? id : null;
  return typeof source.taskId === "string" ? source.taskId : null;
}

/**
 * Build a Browser Agent OS-only, metadata-only before/after report for
 * Commander-approved, Risk-passed Evolution doctrine. It never changes
 * IndexedDB state and never mixes records from Node or Entity Core.
 */
export function createBrowserLearningImpactReport(input = {}) {
  const tasks = Array.isArray(input.tasks) ? input.tasks.filter(isRecord) : [];
  const runs = Array.isArray(input.runs) ? input.runs.filter(isRecord) : [];
  const traces = Array.isArray(input.traces) ? input.traces.filter(isRecord) : [];
  const evidence = Array.isArray(input.evidence) ? input.evidence.filter(isRecord) : [];
  const calculations = Array.isArray(input.calculations) ? input.calculations.filter(isRecord) : [];
  const doctrine = Array.isArray(input.doctrine) ? input.doctrine.filter(isRecord) : [];
  const currentTime = input.now instanceof Date ? input.now.getTime()
    : input.now === undefined ? Date.now() : timestamp(input.now);
  const nowMs = Number.isFinite(currentTime) ? currentTime : Date.now();

  const indexes = {
    tasks: new Map(tasks.filter((item) => typeof item.taskId === "string").map((item) => [item.taskId, item])),
    runs: new Map(runs.filter((item) => typeof item.runId === "string").map((item) => [item.runId, item])),
    traces: new Map(traces.filter((item) => typeof item.traceId === "string").map((item) => [item.traceId, item])),
    evidence: new Map(evidence.filter((item) => typeof item.factId === "string").map((item) => [item.factId, item])),
    calculations: new Map(calculations.filter((item) => typeof item.calcId === "string").map((item) => [item.calcId, item])),
  };

  const approvedRules = doctrine.filter((rule) =>
    rule.status === "approved"
    && rule.riskStatus === "passed"
    && rule.approvedByAgentId === "commander"
    && rule.scope === "agent_private"
    && Array.isArray(rule.agentIds)
    && rule.agentIds.some((agentId) => EXECUTABLE_SPECIALIST_IDS.has(agentId))
  ).sort((left, right) => (timestamp(right.approvedAt) ?? 0) - (timestamp(left.approvedAt) ?? 0));
  const rulesMayBeTruncated = approvedRules.length > APPROVED_RULE_LIMIT;
  const selectedRules = approvedRules.slice(0, APPROVED_RULE_LIMIT);

  const tasksByAgent = new Map();
  const truncatedAgentIds = new Set();
  for (const agentId of EXECUTABLE_SPECIALIST_IDS) {
    const owned = tasks.filter((task) => task.agentId === agentId)
      .sort((left, right) => (timestamp(right.createdAt) ?? 0) - (timestamp(left.createdAt) ?? 0));
    if (owned.length > TASK_LIMIT_PER_AGENT) truncatedAgentIds.add(agentId);
    tasksByAgent.set(agentId, owned.slice(0, TASK_LIMIT_PER_AGENT));
  }

  const evaluations = [];
  for (const rule of selectedRules) {
    const approvedAtMs = timestamp(rule.approvedAt);
    if (approvedAtMs === null || approvedAtMs > nowMs) {
      evaluations.push({
        ruleId: rule.ruleId,
        scope: rule.scope,
        status: "invalid_approval_timestamp",
        approvedAt: rule.approvedAt ?? null,
        windowDays: WINDOW_DAYS,
        minimumTasksPerWindow: MINIMUM_TASKS_PER_WINDOW,
        sourceTaskCohortCount: 0,
        cohorts: [],
      });
      continue;
    }

    const agentIds = [...new Set(rule.agentIds.filter((agentId) =>
      typeof agentId === "string" && EXECUTABLE_SPECIALIST_IDS.has(agentId)))];
    const sourceTaskIds = new Set();
    for (const reference of Array.isArray(rule.sourceReferences) ? rule.sourceReferences : []) {
      const taskId = taskIdForReference(reference, String(rule.missionId ?? ""), indexes);
      if (taskId) sourceTaskIds.add(taskId);
    }

    const sourceCohorts = new Map();
    for (const taskId of sourceTaskIds) {
      const task = indexes.tasks.get(taskId);
      if (!task || !agentIds.includes(String(task.agentId))
        || !eligibleTerminalTask(task)
        || typeof task.taskType !== "string" || !task.taskType.trim()) continue;
      sourceCohorts.set(cohortKey(task), {
        agentId: String(task.agentId),
        taskType: String(task.taskType),
        complexity: complexityOf(task),
      });
    }

    const cohorts = [];
    for (const cohort of [...sourceCohorts.values()].slice(0, 8)) {
      const agentTasks = tasksByAgent.get(cohort.agentId) ?? [];
      const matching = agentTasks.filter((task) =>
        task.taskType === cohort.taskType && complexityOf(task) === cohort.complexity);
      const beforeStart = approvedAtMs - WINDOW_MS;
      const afterEnd = approvedAtMs + WINDOW_MS;
      const beforeCandidates = matching.filter((task) => {
        const createdAt = timestamp(task.createdAt);
        return createdAt !== null && createdAt >= beforeStart && createdAt < approvedAtMs;
      });
      const afterCandidates = matching.filter((task) => {
        const createdAt = timestamp(task.createdAt);
        return createdAt !== null && createdAt >= approvedAtMs && createdAt < afterEnd && createdAt <= nowMs;
      });
      const before = summarizeWindow(beforeCandidates);
      const after = summarizeWindow(afterCandidates);
      const sampleTruncated = truncatedAgentIds.has(cohort.agentId);
      let status = "measured";
      if (sampleTruncated) status = "sample_truncated";
      else if (nowMs < afterEnd) status = "observation_window_open";
      else if (before.taskCount < MINIMUM_TASKS_PER_WINDOW) status = "insufficient_baseline_sample";
      else if (after.taskCount < MINIMUM_TASKS_PER_WINDOW) status = "insufficient_followup_sample";
      cohorts.push({
        ...cohort,
        status,
        before,
        after: { ...after, provisional: nowMs < afterEnd },
        deltas: status === "measured" ? {
          completionRatePercentagePoints: percentagePointDelta(before.completionRate, after.completionRate),
          recordedVerificationCoveragePercentagePoints: percentagePointDelta(
            before.recordedVerificationCoverageRate, after.recordedVerificationCoverageRate,
          ),
          recordedVerificationPassPercentagePoints: percentagePointDelta(
            before.recordedVerificationPassRate, after.recordedVerificationPassRate,
          ),
        } : null,
      });
    }

    let status = "measured";
    if (cohorts.some((cohort) => cohort.status === "measured")) status = "measured";
    else if (cohorts.some((cohort) => cohort.status === "observation_window_open")) status = "observation_window_open";
    else if (cohorts.some((cohort) => cohort.status === "sample_truncated")) status = "sample_truncated";
    else if (cohorts.some((cohort) => cohort.status === "insufficient_baseline_sample")) status = "insufficient_baseline_sample";
    else if (cohorts.some((cohort) => cohort.status === "insufficient_followup_sample")) status = "insufficient_followup_sample";
    else status = sourceTaskIds.size === 0 ? "source_task_cohort_unavailable" : "source_task_cohort_ineligible";

    evaluations.push({
      ruleId: rule.ruleId,
      scope: rule.scope,
      status,
      approvedAt: rule.approvedAt,
      windowDays: WINDOW_DAYS,
      minimumTasksPerWindow: MINIMUM_TASKS_PER_WINDOW,
      sourceTaskCohortCount: sourceCohorts.size,
      cohorts,
    });
  }

  return {
    schemaVersion: 1,
    runtime: "browser-agent-os",
    scope: "finance_only",
    method: "matched_agent_task_type_complexity_before_after",
    generatedAt: new Date(nowMs).toISOString(),
    evaluations,
    sampling: {
      approvedRuleLimit: APPROVED_RULE_LIMIT,
      taskLimitPerAgent: TASK_LIMIT_PER_AGENT,
      approvedRuleCount: approvedRules.length,
      rulesMayBeTruncated,
      truncatedAgentCount: truncatedAgentIds.size,
      sampleMayBeTruncated: truncatedAgentIds.size > 0,
    },
    interpretation: "These are Browser Agent OS descriptive before/after operational indicators for exact agent, task-type and complexity cohorts. Browser records are not pooled with Node Agent OS or Entity Core. Stored task-level verification dispositions are not proof that every task has an invocation-bound Risk receipt. These comparisons do not establish that doctrine caused a change, prove factual quality or forecast performance. A final comparison requires at least five eligible terminal tasks in each complete 30-day window.",
  };
}
