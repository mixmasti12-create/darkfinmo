import type {
  EntityCoreAgentId,
  EntityCoreToolInvocation,
  EntityAgentCheckpoint,
  EntityExecutionPlanStep,
  EntityState,
  EntityTaskRecord,
} from "./autonomous-entity-core";

export const ENTITY_CORE_EMPLOYEE_IDS: readonly EntityCoreAgentId[] = Object.freeze([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
]);

export type EntityCoreEmployeeStepStatus =
  | "planned"
  | "running"
  | "completed"
  | "failed"
  | "blocked"
  | "interrupted"
  | "waiting-for-input"
  | "waiting-for-approval";

export interface EntityCoreEmployeeStepActivity {
  stepId: string;
  executorId: string;
  status: EntityCoreEmployeeStepStatus;
  checkpointPhase: "started" | "completed" | "failed" | null;
  toolStatus: "started" | "succeeded" | "failed" | "interrupted" | null;
  toolDisposition: string | null;
  reviewStatus: "passed" | "failed" | null;
  latestRecordedAt: string | null;
  artifactTitles: string[];
}

export interface EntityCoreEmployeeTaskActivity {
  taskId: string;
  traceId: string;
  title: string;
  capabilityId: string;
  status: EntityTaskRecord["status"];
  summary: string | null;
  updatedAt: string;
  evidenceReferenceCount: number;
  handoffStatus: string | null;
  steps: EntityCoreEmployeeStepActivity[];
}

export type EntityCoreEmployeeActivity = Record<
  EntityCoreAgentId,
  EntityCoreEmployeeTaskActivity[]
>;

const EMPTY_ACTIVITY = (): EntityCoreEmployeeActivity => Object.fromEntries(
  ENTITY_CORE_EMPLOYEE_IDS.map((agentId) => [agentId, []]),
) as EntityCoreEmployeeActivity;

function timeValue(value: unknown): number {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? Date.parse(value)
    : 0;
}

function latestByTime<T>(
  records: readonly T[],
  timestamp: (record: T) => unknown,
): T | null {
  let latest: T | null = null;
  let latestTime = -1;
  for (const record of records) {
    const currentTime = timeValue(timestamp(record));
    if (currentTime >= latestTime) {
      latest = record;
      latestTime = currentTime;
    }
  }
  return latest;
}

function recordBelongsToCurrentRun(
  record: { executionRunId?: string | null },
  task: EntityTaskRecord,
): boolean {
  const runId = typeof task.executionRunId === "string" && task.executionRunId.trim()
    ? task.executionRunId
    : null;
  // Older task records without a run identifier must not inherit checkpoints,
  // invocations or Risk reviews from a prior execution attempt.
  return runId ? record.executionRunId === runId : !record.executionRunId;
}

function stepStatusFromEvidence(
  checkpoint: EntityAgentCheckpoint | null,
  invocation: EntityCoreToolInvocation | null,
  hasSavedArtifact: boolean,
): EntityCoreEmployeeStepStatus {
  const checkpointTime = checkpoint ? timeValue(checkpoint.recordedAt) : 0;
  const invocationTime = invocation
    ? timeValue(invocation.endedAtUtc ?? invocation.startedAtUtc)
    : 0;

  if (invocation && invocationTime >= checkpointTime) {
    if (invocation.status === "failed") return "failed";
    if (invocation.status === "interrupted") return "interrupted";
    if (invocation.status === "started") return "running";
    if (invocation.resultDisposition === "blocked") return "blocked";
    if (invocation.resultDisposition === "waiting_for_input") return "waiting-for-input";
    if (invocation.resultDisposition === "waiting_for_approval") return "waiting-for-approval";
    if (invocation.resultDisposition === "failed") return "failed";
    return "completed";
  }

  if (checkpoint) {
    if (checkpoint.phase === "failed") return "failed";
    if (checkpoint.phase === "started") return "running";
    return "completed";
  }
  return hasSavedArtifact ? "completed" : "planned";
}

function handoffLabel(task: EntityTaskRecord): string | null {
  if (task.status === "waiting-for-approval") return "Owner approval required";
  if (task.status !== "delegated") return null;
  return task.linkedMissionId ? "Linked mission delegated" : "Commander handoff delegated";
}

function buildTaskActivity(
  state: EntityState,
  task: EntityTaskRecord,
  agentId: EntityCoreAgentId,
): EntityCoreEmployeeTaskActivity | null {
  const checkpoints = (state.agentCheckpoints ?? []).filter((item) =>
    item.agentId === agentId
    && item.taskId === task.taskId
    && item.traceId === task.traceId
    && recordBelongsToCurrentRun(item, task));
  const invocations = (state.executionToolInvocations ?? []).filter((item) =>
    item.agentId === agentId
    && item.taskId === task.taskId
    && item.traceId === task.traceId
    && recordBelongsToCurrentRun(item, task));
  const verifications = (state.executionVerifications ?? []).filter((item) =>
    item.reviewedAgentId === agentId
    && item.taskId === task.taskId
    && item.traceId === task.traceId
    && recordBelongsToCurrentRun(item, task));

  const workspace = (state.agentWorkspaces ?? []).find((item) =>
    item.agentId === agentId && item.taskId === task.taskId && item.traceId === task.traceId);

  const plannedSteps = (task.executionPlan?.steps ?? [])
    .filter((step): step is EntityExecutionPlanStep & { agentId: EntityCoreAgentId } =>
      step.agentId === agentId && typeof step.stepId === "string" && Boolean(step.stepId.trim()));
  const stepsById = new Map(plannedSteps.map((step) => [step.stepId, step]));

  // Evolution reviews are owner-initiated advisory work outside the original
  // mission plan. Include only the persisted review artifact, never a proposal
  // inferred from the role identity or a planned step.
  if (agentId === "evolution-agent"
    && workspace?.artifacts.some((artifact) => artifact.stepId === "evolution-review")) {
    stepsById.set("evolution-review", {
      stepId: "evolution-review",
      instruction: "Review an eligible settled Entity Core outcome and save an advisory proposal.",
      expectedOutcome: "A persisted owner-initiated Evolution review artifact.",
      agentId,
      executorId: "entity-core-evolution-review",
    });
  }

  if (!stepsById.size) return null;

  const steps = [...stepsById.values()].map((step) => {
    const checkpoint = latestByTime(
      checkpoints.filter((item) => item.stepId === step.stepId),
      (item) => item.recordedAt,
    );
    const invocation = latestByTime(
      invocations.filter((item) => item.stepId === step.stepId),
      (item) => item.endedAtUtc ?? item.startedAtUtc,
    );
    const review = latestByTime(
      verifications.filter((item) => item.reviewedStepId === step.stepId),
      (item) => item.recordedAtUtc,
    );
    const artifactRecords = (workspace?.artifacts ?? [])
      .filter((item) => item.stepId === step.stepId)
      .sort((left, right) => timeValue(right.recordedAt) - timeValue(left.recordedAt))
      .slice(0, 3);
    const artifactTitles = artifactRecords.map((item) => item.title);
    const checkpointAt = checkpoint?.recordedAt ?? null;
    const invocationAt = invocation?.endedAtUtc ?? invocation?.startedAtUtc ?? null;
    const artifactAt = artifactRecords[0]?.recordedAt ?? null;
    const latestRecordedAt = [checkpointAt, invocationAt, artifactAt]
      .filter((value): value is string => Boolean(value))
      .sort((left, right) => timeValue(right) - timeValue(left))[0] ?? null;

    return {
      stepId: step.stepId,
      executorId: typeof step.executorId === "string" ? step.executorId : step.agentId,
      status: stepStatusFromEvidence(checkpoint, invocation, artifactRecords.length > 0),
      checkpointPhase: checkpoint?.phase ?? null,
      toolStatus: invocation?.status ?? null,
      toolDisposition: invocation?.resultDisposition ?? null,
      reviewStatus: review?.verificationStatus ?? null,
      latestRecordedAt,
      artifactTitles,
    };
  });

  return {
    taskId: task.taskId,
    traceId: task.traceId,
    title: task.query.slice(0, 140),
    capabilityId: task.capabilityId,
    status: task.status,
    summary: typeof task.summary === "string" && task.summary.trim()
      ? task.summary.slice(0, 240)
      : null,
    updatedAt: task.updatedAt,
    evidenceReferenceCount: Array.isArray(task.evidenceMemoryIds)
      ? task.evidenceMemoryIds.length
      : 0,
    handoffStatus: handoffLabel(task),
    steps,
  };
}

/**
 * Read-only projection for the Entity Core owner panel. It intentionally
 * projects only Entity Core task/checkpoint/invocation/verification metadata.
 * Private memory bodies, workspace artifact content and other runtime stores
 * are never copied into this view.
 */
export function buildEntityCoreEmployeeActivity(
  state: EntityState | null | undefined,
  limit = 2,
): EntityCoreEmployeeActivity {
  const empty = EMPTY_ACTIVITY();
  if (!state
    || state.entityId !== "darkfinmo-autonomous-entity"
    || !Array.isArray(state.tasks)) {
    return empty;
  }

  const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(5, limit)) : 2;
  for (const agentId of ENTITY_CORE_EMPLOYEE_IDS) {
    empty[agentId] = state.tasks
      .map((task) => buildTaskActivity(state, task, agentId))
      .filter((item): item is EntityCoreEmployeeTaskActivity => item !== null)
      .sort((left, right) => timeValue(right.updatedAt) - timeValue(left.updatedAt))
      .slice(0, boundedLimit);
  }
  return empty;
}
