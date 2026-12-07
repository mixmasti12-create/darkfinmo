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
      interpretation: "Ratios use only the bounded records shown in this report. They are operational indicators, not employee-equivalent evaluations, model-quality measures or financial-performance claims. Task completion is separate from independent verification.",
    };
  }

  return { generate };
}
