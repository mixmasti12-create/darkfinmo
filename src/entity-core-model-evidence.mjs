import {
  createModelEvidenceProjection,
  groupModelEvidenceByCohort,
  normalizeModelTaskComplexity,
} from "../agent-os/model-evidence-contract.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Pair one account-owned canonical task with same-account device-local model
 * invocations. The local task id is resolved through canonical clientTaskId;
 * task ID, capability and assigned agents come from the canonical RPC.
 */
export function buildEntityCoreTaskModelEvidence({ accountId, task, invocations, now, maxAgeDays } = {}) {
  if (typeof accountId !== "string" || !UUID.test(accountId)) {
    throw new TypeError("A verified signed-in account UUID is required for Entity Core model evidence.");
  }
  if (!task || typeof task !== "object" || Array.isArray(task)) {
    throw new TypeError("A canonical Entity Core task record is required.");
  }
  if (!Array.isArray(task.assignedAgentIds) || task.assignedAgentIds.length < 1 || task.assignedAgentIds.length > 6) {
    throw new TypeError("Canonical task assignments are required before model evidence can be joined.");
  }
  if (!Array.isArray(invocations)) throw new TypeError("Account-scoped local invocation history must be an array.");

  const taskId = task.taskId;
  const clientTaskId = task.clientTaskId;
  const terminal = ["completed", "failed", "cancelled", "expired"].includes(task.status);
  const assigned = new Set(task.assignedAgentIds);
  const records = [];
  let rejectedInvocationCount = 0;

  for (const invocation of invocations) {
    if (!invocation || typeof invocation !== "object" || Array.isArray(invocation)
      || invocation.accountId !== accountId || invocation.taskId !== clientTaskId
      || !assigned.has(invocation.agentId)) {
      rejectedInvocationCount += 1;
      continue;
    }
    if (!terminal) {
      rejectedInvocationCount += 1;
      continue;
    }
    try {
      records.push(createModelEvidenceProjection({
        sourceRuntime: "entity-core",
        task: {
          taskId,
          capabilityId: task.capabilityId,
          assignedAgentIds: task.assignedAgentIds,
          status: task.status,
          // Entity Core does not yet persist task complexity in its canonical ledger.
          // Never infer it from a capability name or model invocation.
          complexity: task.complexity,
        },
        invocation: {
          invocationId: invocation.invocationId,
          sourceRuntime: "entity-core",
          sourceTaskId: taskId,
          sourceStepId: invocation.stepId,
          agentId: invocation.agentId,
          providerId: invocation.providerId,
          providerKind: invocation.providerKind,
          modelId: invocation.modelId,
          status: invocation.status,
          durationMs: invocation.durationMs,
          recordedAt: invocation.recordedAt,
        },
      }));
    } catch {
      rejectedInvocationCount += 1;
    }
  }

  const cohorts = groupModelEvidenceByCohort(records, {
    now: now ?? new Date(),
    ...(maxAgeDays === undefined ? {} : { maxAgeDays }),
  });
  const eligibleRecordCount = cohorts.reduce((total, cohort) => total + cohort.records.length, 0);
  const complexity = normalizeModelTaskComplexity(task.complexity);
  return Object.freeze({
    sourceRuntime: "entity-core",
    accountId,
    taskId,
    clientTaskId,
    capabilityId: task.capabilityId,
    assignedAgentIds: [...task.assignedAgentIds],
    taskStatus: task.status,
    complexity,
    recordCount: records.length,
    eligibleRecordCount,
    rejectedInvocationCount,
    records,
    cohorts,
    cohortStatus: !terminal ? "awaiting_terminal_task"
      : complexity === "unclassified" ? "unclassified"
      : eligibleRecordCount > 0 ? "available" : "insufficient_recent_evidence",
  });
}
