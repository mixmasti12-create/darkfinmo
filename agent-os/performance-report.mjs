const TASK_STATUSES = Object.freeze(["queued", "running", "waiting_children", "completed", "failed", "blocked", "cancelled"]);
const VERIFICATION_STATUSES = Object.freeze(["pending", "passed", "failed"]);
const RUN_STATUSES = Object.freeze(["running", "completed", "failed", "recovered"]);
const TOOL_STATUSES = Object.freeze(["running", "succeeded", "failed", "interrupted"]);

function countBy(items, field, allowed) {
  const counts = Object.fromEntries(allowed.map(value => [value, 0]));
  for (const item of items) {
    const key = item?.[field];
    if (Object.hasOwn(counts, key)) counts[key] += 1;
  }
  return counts;
}
function ratio(numerator, denominator) {
  return denominator > 0 ? Math.round((numerator / denominator) * 10_000) / 10_000 : null;
}
function durationMs(startedAt, finishedAt) {
  const start = Date.parse(startedAt ?? "");
  const end = Date.parse(finishedAt ?? "");
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null;
}

const LEARNING_IMPACT_WINDOW_DAYS = 30;
const LEARNING_IMPACT_WINDOW_MS = LEARNING_IMPACT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const LEARNING_IMPACT_MIN_TASKS = 5;
const LEARNING_IMPACT_RULE_LIMIT = 50;
const LEARNING_IMPACT_TASKS_PER_AGENT_LIMIT = 500;
const LEARNING_IMPACT_TERMINAL_STATUSES = new Set(["completed", "failed", "blocked", "cancelled", "expired"]);

function taskCohortKey(task) {
  return [task.agentId, task.taskType, task.complexity ?? "unclassified"].join("\u0000");
}
function summarizeTaskWindow(tasks) {
  const eligible = tasks.filter(task =>
    LEARNING_IMPACT_TERMINAL_STATUSES.has(task.status)
    && (task.status !== "completed" || ["passed", "failed"].includes(task.verificationStatus)));
  const completedCount = eligible.filter(task => task.status === "completed").length;
  const failedCount = eligible.filter(task => task.status === "failed").length;
  const blockedCount = eligible.filter(task => task.status === "blocked").length;
  const cancelledCount = eligible.filter(task => task.status === "cancelled" || task.status === "expired").length;
  const recordedVerifications = eligible.filter(task => ["passed", "failed"].includes(task.verificationStatus));
  const passedVerifications = recordedVerifications.filter(task => task.verificationStatus === "passed").length;
  const failedVerifications = recordedVerifications.filter(task => task.verificationStatus === "failed").length;
  return {
    taskCount: eligible.length,
    excludedTaskCount: tasks.length - eligible.length,
    completedCount,
    failedCount,
    blockedCount,
    cancelledOrExpiredCount: cancelledCount,
    recordedVerificationCount: recordedVerifications.length,
    recordedPassedVerificationCount: passedVerifications,
    recordedFailedVerificationCount: failedVerifications,
    completionRate: ratio(completedCount, eligible.length),
    recordedVerificationCoverageRate: ratio(recordedVerifications.length, eligible.length),
    recordedVerificationPassRate: ratio(passedVerifications, recordedVerifications.length),
  };
}
function percentagePointDelta(before, after) {
  return before === null || after === null ? null : Math.round((after - before) * 10_000) / 100;
}
function buildLearningImpactReport(core, input) {
  const { missions, registeredAgents, requestedAgentId, now, missionLimit } = input;
  const sampledTasks = missions.flatMap(mission => Array.isArray(mission.tasks) ? mission.tasks : []);
  const sampledTasksByAgent = new Map();
  const truncatedAgentIds = new Set();
  for (const agent of registeredAgents) {
    const all = sampledTasks.filter(task => task.agentId === agent.agentId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (all.length > LEARNING_IMPACT_TASKS_PER_AGENT_LIMIT) truncatedAgentIds.add(agent.agentId);
    sampledTasksByAgent.set(agent.agentId, all.slice(0, LEARNING_IMPACT_TASKS_PER_AGENT_LIMIT));
  }
  const taskById = new Map(sampledTasks.map(task => [task.taskId, task]));
  const registeredIds = new Set(registeredAgents.map(agent => agent.agentId));
  const runsById = new Map();
  const invocationsById = new Map();
  for (const agent of registeredAgents) {
    for (const run of core.listRuns({ agentId: agent.agentId, limit: 200 })) runsById.set(run.runId, run);
    for (const invocation of core.listToolInvocations({ agentId: agent.agentId, limit: 200 })) {
      invocationsById.set(invocation.invocationId, invocation);
    }
  }
  const tracesById = new Map((typeof core.listTrace === "function"
    ? core.listTrace({ limit: 500 }) : []).map(trace => [trace.traceId, trace]));
  const approvedRules = typeof core.listDoctrineRules === "function"
    ? core.listDoctrineRules({ status: "approved", limit: LEARNING_IMPACT_RULE_LIMIT })
      .filter(rule => rule.status === "approved" && rule.riskStatus === "passed"
        && rule.approvedByAgentId === "commander")
    : [];
  const nowMs = now.getTime();
  const evaluations = [];

  for (const rule of approvedRules) {
    const approvedAtMs = Date.parse(rule.approvedAt ?? "");
    const agentIds = (Array.isArray(rule.agentIds) ? rule.agentIds : [])
      .filter(agentId => registeredIds.has(agentId) && (!requestedAgentId || agentId === requestedAgentId));
    if (!agentIds.length) continue;
    if (!Number.isFinite(approvedAtMs) || approvedAtMs > nowMs) {
      evaluations.push({ ruleId: rule.ruleId, status: "invalid_approval_timestamp", approvedAt: rule.approvedAt ?? null, cohorts: [] });
      continue;
    }
    const sourceTaskIds = new Set();
    for (const reference of Array.isArray(rule.sourceReferences) ? rule.sourceReferences : []) {
      if (!reference || typeof reference.id !== "string") continue;
      let taskId = null;
      if (reference.type === "task") taskId = reference.id;
      else if (reference.type === "run") taskId = runsById.get(reference.id)?.taskId ?? null;
      else if (reference.type === "invocation") taskId = invocationsById.get(reference.id)?.taskId ?? null;
      else if (reference.type === "trace") taskId = tracesById.get(reference.id)?.taskId ?? null;
      if (taskId) sourceTaskIds.add(taskId);
    }
    const cohortMap = new Map();
    for (const taskId of sourceTaskIds) {
      const task = taskById.get(taskId);
      if (!task || !agentIds.includes(task.agentId)
        || !LEARNING_IMPACT_TERMINAL_STATUSES.has(task.status)
        || (task.status === "completed" && !["passed", "failed"].includes(task.verificationStatus))) continue;
      cohortMap.set(taskCohortKey(task), {
        agentId: task.agentId,
        taskType: task.taskType,
        complexity: task.complexity ?? "unclassified",
      });
    }
    const cohorts = [];
    for (const cohort of [...cohortMap.values()].slice(0, 8)) {
      const agentTasks = sampledTasksByAgent.get(cohort.agentId) ?? [];
      const startBefore = approvedAtMs - LEARNING_IMPACT_WINDOW_MS;
      const endAfter = approvedAtMs + LEARNING_IMPACT_WINDOW_MS;
      const cohortTasks = agentTasks.filter(task => task.taskType === cohort.taskType
        && (task.complexity ?? "unclassified") === cohort.complexity);
      const beforeCandidates = cohortTasks.filter(task => {
        const createdAt = Date.parse(task.createdAt ?? "");
        return Number.isFinite(createdAt) && createdAt >= startBefore && createdAt < approvedAtMs;
      });
      const afterCandidates = cohortTasks.filter(task => {
        const createdAt = Date.parse(task.createdAt ?? "");
        return Number.isFinite(createdAt) && createdAt >= approvedAtMs && createdAt < endAfter && createdAt <= nowMs;
      });
      const before = summarizeTaskWindow(beforeCandidates);
      const after = summarizeTaskWindow(afterCandidates);
      const sampleTruncated = missions.length >= missionLimit || truncatedAgentIds.has(cohort.agentId);
      let status = "measured";
      if (sampleTruncated) status = "sample_truncated";
      else if (nowMs < endAfter) status = "observation_window_open";
      else if (before.taskCount < LEARNING_IMPACT_MIN_TASKS) status = "insufficient_baseline_sample";
      else if (after.taskCount < LEARNING_IMPACT_MIN_TASKS) status = "insufficient_followup_sample";
      cohorts.push({
        ...cohort, status, before,
        after: { ...after, provisional: nowMs < endAfter },
        deltas: status === "measured" ? {
          completionRatePercentagePoints: percentagePointDelta(before.completionRate, after.completionRate),
          recordedVerificationCoveragePercentagePoints: percentagePointDelta(before.recordedVerificationCoverageRate, after.recordedVerificationCoverageRate),
          recordedVerificationPassPercentagePoints: percentagePointDelta(before.recordedVerificationPassRate, after.recordedVerificationPassRate),
        } : null,
      });
    }
    const status = cohorts.some(item => item.status === "measured") ? "measured"
      : cohorts.some(item => item.status === "observation_window_open") ? "observation_window_open"
        : cohorts.length === 0
          ? (sourceTaskIds.size > 0 && (missions.length >= missionLimit || truncatedAgentIds.size > 0)
            ? "sample_truncated" : "source_task_cohort_unavailable")
          : cohorts.some(item => item.status === "sample_truncated") ? "sample_truncated"
            : cohorts.some(item => item.status === "insufficient_baseline_sample")
              ? "insufficient_baseline_sample" : "insufficient_followup_sample";
    evaluations.push({
      ruleId: rule.ruleId, scope: rule.scope, status, approvedAt: rule.approvedAt,
      windowDays: LEARNING_IMPACT_WINDOW_DAYS,
      minimumTasksPerWindow: LEARNING_IMPACT_MIN_TASKS,
      cohorts,
    });
  }
  return {
    schemaVersion: 1,
    runtime: "node-agent-os",
    scope: "finance_only",
    method: "matched_agent_task_type_complexity_before_after",
    evaluations,
    sampling: {
      approvedRuleLimit: LEARNING_IMPACT_RULE_LIMIT,
      sampledMissionCount: missions.length,
      missionLimit,
      taskLimitPerAgent: LEARNING_IMPACT_TASKS_PER_AGENT_LIMIT,
      rulesMayBeTruncated: approvedRules.length >= LEARNING_IMPACT_RULE_LIMIT,
      sampleMayBeTruncated: missions.length >= missionLimit || truncatedAgentIds.size > 0,
    },
    interpretation: "These are Node Agent OS descriptive before/after operational indicators for exact agent, task-type and complexity cohorts. Verification rates reflect stored task-level dispositions and do not establish that every item has an invocation-bound Risk receipt. Browser Agent OS and Entity Core maintain separate ledgers and require separate evaluation. These indicators do not establish that a doctrine caused a change, prove factual quality or forecast performance, or represent human-equivalent employee evaluation. A comparison is withheld until each 30-day window has at least five eligible terminal tasks.",
  };
}

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

/**
 * Produces a bounded, metadata-only performance report from source-owned Node
 * Agent OS records. This is a recent-sample view, not an all-time KPI ledger.
 */
export function createAgentPerformanceReporter(options = {}) {
  const core = options.core;
  if (!core || typeof core.listAgents !== "function" || typeof core.listMissions !== "function"
      || typeof core.listRuns !== "function" || typeof core.listToolInvocations !== "function") {
    throw new Error("Agent performance reporting requires the persistent Agent OS core.");
  }
  const now = options.now ?? (() => new Date());
  const missionLimit = 100;
  const taskLimitPerAgent = 500;
  const runLimit = 200;
  const toolInvocationLimit = 200;

  function generate(input = {}) {
    const registeredAgents = core.listAgents();
    const requestedAgentId = typeof input.agentId === "string" ? input.agentId.trim() : "";
    if (requestedAgentId && !registeredAgents.some(agent => agent.agentId === requestedAgentId)) {
      throw fail("agent_not_found", "The requested agent is not registered in this Agent OS.", 404);
    }

    const missions = core.listMissions(missionLimit);
    const sampledTasks = missions.flatMap(mission => Array.isArray(mission.tasks) ? mission.tasks : []);
    const agents = (requestedAgentId
      ? registeredAgents.filter(agent => agent.agentId === requestedAgentId)
      : registeredAgents).map(agent => {
      const tasks = sampledTasks
        .filter(task => task.agentId === agent.agentId)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, taskLimitPerAgent);
      const taskStatuses = countBy(tasks, "status", TASK_STATUSES);
      const verificationStatuses = countBy(tasks, "verificationStatus", VERIFICATION_STATUSES);
      const reviewedTasks = verificationStatuses.passed + verificationStatuses.failed;

      const runs = core.listRuns({ agentId: agent.agentId, limit: runLimit });
      const runStatuses = countBy(runs, "status", RUN_STATUSES);
      const completedRunDurations = runs
        .filter(run => run.status === "completed")
        .map(run => durationMs(run.startedAt, run.finishedAt))
        .filter(value => value !== null);
      const toolInvocations = core.listToolInvocations({ agentId: agent.agentId, limit: toolInvocationLimit });
      const toolStatuses = countBy(toolInvocations, "status", TOOL_STATUSES);
      const terminalToolCalls = toolStatuses.succeeded + toolStatuses.failed + toolStatuses.interrupted;

      return {
        agentId: agent.agentId,
        displayName: agent.displayName,
        role: agent.role,
        taskSample: {
          sampledTaskCount: tasks.length,
          statusCounts: taskStatuses,
          verificationCounts: verificationStatuses,
          completionRatio: ratio(taskStatuses.completed, tasks.length),
          verificationCoverageRatio: ratio(reviewedTasks, tasks.length),
          verificationPassRatio: ratio(verificationStatuses.passed, reviewedTasks),
          // Tasks omitted by the per-agent cap are excluded from every ratio.
          truncated: sampledTasks.filter(task => task.agentId === agent.agentId).length > taskLimitPerAgent,
        },
        runSample: {
          sampledRunCount: runs.length,
          statusCounts: runStatuses,
          averageCompletedDurationMs: completedRunDurations.length
            ? Math.round(completedRunDurations.reduce((sum, value) => sum + value, 0) / completedRunDurations.length)
            : null,
        },
        toolExecutionSample: {
          sampledInvocationCount: toolInvocations.length,
          statusCounts: toolStatuses,
          successRatio: ratio(toolStatuses.succeeded, terminalToolCalls),
        },
      };
    });

    return {
      schemaVersion: 1,
      scope: "finance_only",
      generatedAt: now().toISOString(),
      sampling: {
        method: "bounded_recent_sample",
        sampledMissionCount: missions.length,
        missionLimit,
        taskLimitPerAgent,
        runLimitPerAgent: runLimit,
        toolInvocationLimitPerAgent: toolInvocationLimit,
        allTimeTotals: false,
      },
      agents,
      learningImpact: buildLearningImpactReport(core, {
        missions, registeredAgents, requestedAgentId, now: now(), missionLimit,
      }),
      interpretation: "Ratios use only the bounded records shown in this report. They are operational indicators, not employee-equivalent evaluations, model-quality measures or financial-performance claims. Task completion is separate from independent verification.",
    };
  }

  return { generate };
}
