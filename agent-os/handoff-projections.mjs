import { createHash } from "node:crypto";
import {
  createTaskHandoffEnvelope,
  createEvidenceHandoffEnvelope,
  createModelInvocationEnvelope,
  createExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

export const NODE_AGENT_OS_HANDOFF_PROJECTION_VERSION = 1;
export const NODE_AGENT_OS_TASK_INPUT_CONTRACT_ID =
  "node-agent-os_task-input_bounded-json-object_48kb_v1";
export const NODE_AGENT_OS_MODEL_INPUT_CONTRACT_ID =
  "node-agent-os_model-centre_structured-chat_v1";

const SOURCE_RUNTIME = "node-agent-os";
const LOCAL_MODEL_PROVIDER_ID = "node-agent-os.local-model-centre";
const MAX_MISSIONS = 100;
const MAX_TASKS = 1_000;
const MAX_EVIDENCE = 200;
const MAX_MODEL_INVOCATIONS = 200;

const TASK_HANDOFF_STATES = Object.freeze({
  created: "requested",
  planned: "requested",
  queued: "requested",
  running: "accepted",
  waiting_for_input: "waiting",
  waiting_for_approval: "waiting",
  waiting_children: "waiting",
  paused: "waiting",
  delegated: "accepted",
  blocked: "blocked",
  needs_review: "review_requested",
  interrupted: "waiting",
  completed: "completed",
  failed: "blocked",
  cancelled: "cancelled",
  expired: "blocked",
  idle: "waiting",
});

function boundedLimit(value, fallback, maximum) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.max(1, Math.min(maximum, parsed));
}

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    const error = new TypeError(field + " is missing from the source record.");
    error.code = "missing_source_metadata";
    throw error;
  }
  return value.trim();
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function hashText(value) {
  return "sha256:" + createHash("sha256").update(value, "utf8").digest("hex");
}

function hashJson(value, field) {
  if (!isPlainObject(value)) {
    const error = new TypeError(field + " is not a JSON object.");
    error.code = "invalid_source_metadata";
    throw error;
  }
  let encoded;
  try {
    encoded = JSON.stringify(value);
  } catch {
    const error = new TypeError(field + " is not serialisable JSON.");
    error.code = "invalid_source_metadata";
    throw error;
  }
  if (typeof encoded !== "string" || Buffer.byteLength(encoded, "utf8") > 48_000) {
    const error = new TypeError(field + " exceeds the source task input limit.");
    error.code = "invalid_source_metadata";
    throw error;
  }
  return hashText(encoded);
}

function safeReferenceId(row, field) {
  return row && typeof row[field] === "string" ? row[field] : null;
}

function skipReason(error) {
  return error && typeof error.code === "string"
    ? error.code
    : "contract_validation_failed";
}

function projectTask(row) {
  if (!isPlainObject(row)) throw Object.assign(new TypeError("Task row is not an object."), { code: "invalid_source_record" });
  const taskId = requiredText(row.taskId, "taskId");
  const missionId = requiredText(row.missionId, "missionId");
  const agentId = requiredText(row.agentId, "agentId");
  const requesterAgentId = requiredText(row.requestedByAgentId, "requestedByAgentId");
  const taskType = requiredText(row.taskType, "taskType");
  const status = requiredText(row.status, "status");
  const handoffState = TASK_HANDOFF_STATES[status];
  if (!handoffState) {
    const error = new TypeError("Task status cannot be represented by the shared handoff contract.");
    error.code = "unsupported_source_status";
    throw error;
  }

  const inputHash = hashJson(row.input ?? {}, "task input");
  const input = {
    sourceRuntime: SOURCE_RUNTIME,
    taskRef: { runtime: SOURCE_RUNTIME, kind: "task", id: taskId },
    missionRef: { runtime: SOURCE_RUNTIME, kind: "mission", id: missionId },
    requesterAgentId,
    assignedAgentIds: [agentId],
    taskType,
    inputContractId: NODE_AGENT_OS_TASK_INPUT_CONTRACT_ID,
    inputHash,
    status,
    handoffState,
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt: requiredText(row.createdAt, "createdAt"),
    updatedAt: requiredText(row.updatedAt, "updatedAt"),
  };

  const hasSourceEntityTask = row.sourceEntityTaskId !== undefined && row.sourceEntityTaskId !== null;
  const hasSourceCoordinationMessage = row.sourceCoordinationMessageId !== undefined
    && row.sourceCoordinationMessageId !== null;
  if (hasSourceEntityTask || hasSourceCoordinationMessage) {
    if (!hasSourceEntityTask || !hasSourceCoordinationMessage) {
      const error = new TypeError("Source Entity Core task and Coordination Bus message references must be supplied together.");
      error.code = "invalid_source_origin";
      throw error;
    }
    input.originRef = {
      sourceTaskRef: {
        runtime: "entity-core",
        kind: "task",
        id: requiredText(row.sourceEntityTaskId, "sourceEntityTaskId"),
      },
      coordinationMessageId: requiredText(row.sourceCoordinationMessageId, "sourceCoordinationMessageId"),
    };
  }

  if (typeof row.parentTaskId === "string" && row.parentTaskId.trim()) {
    input.parentTaskRef = { runtime: SOURCE_RUNTIME, kind: "task", id: row.parentTaskId };
  }
  if (typeof row.leaseUntil === "string" && row.leaseUntil.trim()) {
    input.leaseExpiresAt = row.leaseUntil;
  }
  return createTaskHandoffEnvelope(input);
}

function evidenceSourceReference(row) {
  const sourceLocation = requiredText(row.sourceLocation, "sourceLocation");
  if (/^https:\/\//i.test(sourceLocation)) {
    return { kind: "public_url", value: sourceLocation };
  }
  if (/^SELECT\b/i.test(sourceLocation)) {
    // The query text is source-runtime content; expose only an opaque digest reference.
    return { kind: "read_only_query_ref", value: hashText(sourceLocation) };
  }
  const error = new TypeError("Evidence source is not a supported public URL or read-only query.");
  error.code = "unsupported_evidence_source";
  throw error;
}

function projectEvidence(row) {
  if (!isPlainObject(row)) throw Object.assign(new TypeError("Evidence row is not an object."), { code: "invalid_source_record" });
  const factId = requiredText(row.factId, "factId");
  const retrievedAtUtc = requiredText(row.retrievedAtUtc, "retrievedAtUtc");
  const ttlSeconds = row.ttlSeconds;
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 31_536_000) {
    const error = new TypeError("Evidence TTL is missing or invalid.");
    error.code = "invalid_source_metadata";
    throw error;
  }
  const freshnessStatus = row.freshness?.status;
  const freshness = freshnessStatus === "fresh" || freshnessStatus === "stale"
    ? freshnessStatus
    : "unknown";
  const expiresAtUtc = typeof row.freshness?.expiresAt === "string"
    ? row.freshness.expiresAt
    : new Date(Date.parse(retrievedAtUtc) + ttlSeconds * 1000).toISOString();

  const input = {
    sourceRuntime: SOURCE_RUNTIME,
    evidenceRef: { runtime: SOURCE_RUNTIME, kind: "evidence", id: factId },
    sourceRef: evidenceSourceReference(row),
    ownerAgentId: requiredText(row.recordedByAgentId, "recordedByAgentId"),
    evidenceType: "finance-evidence-fact",
    domain: requiredText(row.domain, "domain"),
    retrievedAtUtc,
    ttlSeconds,
    expiresAtUtc,
    contentHash: requiredText(row.contentSha256, "contentSha256"),
    freshness,
    // Node Agent OS evidence_facts do not contain an independent review decision.
    verificationState: "unverified",
  };
  if (typeof row.missionId === "string" && row.missionId.trim()) {
    input.missionRef = { runtime: SOURCE_RUNTIME, kind: "mission", id: row.missionId };
  }
  return createEvidenceHandoffEnvelope(input);
}

function numericToken(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function projectModelInvocation(row) {
  if (!isPlainObject(row)) throw Object.assign(new TypeError("Model invocation row is not an object."), { code: "invalid_source_record" });
  const status = row.status === "succeeded" || row.status === "failed" ? row.status : null;
  if (!status) {
    const error = new TypeError("Model invocation status is not supported.");
    error.code = "unsupported_source_status";
    throw error;
  }
  const sourceRuntime = row.sourceRuntime ?? SOURCE_RUNTIME;
  const sourceTaskId = typeof row.sourceTaskId === "string" && row.sourceTaskId.trim() ? row.sourceTaskId.trim() : null;
  const sourceStepId = typeof row.sourceStepId === "string" && row.sourceStepId.trim() ? row.sourceStepId.trim() : null;
  if (sourceStepId && !sourceTaskId) {
    const error = new TypeError("A model step reference is missing its source task reference.");
    error.code = "invalid_task_correlation";
    throw error;
  }
  const usageSource = isPlainObject(row.usage) ? row.usage : {};
  const usage = {};
  const promptTokens = numericToken(usageSource.promptTokens);
  const generatedTokens = numericToken(usageSource.generatedTokens);
  if (promptTokens !== undefined) usage.promptTokens = promptTokens;
  if (generatedTokens !== undefined) usage.generatedTokens = generatedTokens;

  const durationSource = typeof row.durationMs === "number" ? row.durationMs : usageSource.totalDurationMs;
  const durationMs = typeof durationSource === "number" && Number.isFinite(durationSource)
    && durationSource >= 0 && durationSource <= 3_600_000
    ? Math.round(durationSource)
    : undefined;

  const input = {
    sourceRuntime,
    providerRuntime: SOURCE_RUNTIME,
    invocationRef: {
      runtime: SOURCE_RUNTIME,
      kind: "model-invocation",
      id: requiredText(row.runId, "runId"),
    },
    agentId: requiredText(row.agentId, "agentId"),
    providerId: typeof row.providerId === "string" && row.providerId.trim()
      ? requiredText(row.providerId, "providerId") : LOCAL_MODEL_PROVIDER_ID,
    providerKind: typeof row.providerKind === "string" && row.providerKind.trim()
      ? requiredText(row.providerKind, "providerKind") : "other_local",
    modelId: requiredText(row.modelName, "modelName"),
    executionLocation: typeof row.executionLocation === "string" && row.executionLocation.trim()
      ? requiredText(row.executionLocation, "executionLocation") : "node-local",
    inputContractId: typeof row.inputContractId === "string" && row.inputContractId.trim()
      ? requiredText(row.inputContractId, "inputContractId") : NODE_AGENT_OS_MODEL_INPUT_CONTRACT_ID,
    status,
    safetyDisposition: ["permitted", "blocked", "requires_review"].includes(row.safetyDisposition)
      ? row.safetyDisposition : "not_evaluated",
    recordedAt: requiredText(row.createdAt, "createdAt"),
  };
  if (sourceTaskId) {
    input.taskRef = { runtime: sourceRuntime, kind: "task", id: sourceTaskId };
    if (sourceStepId) input.stepRef = { runtime: sourceRuntime, kind: "step", id: sourceStepId };
  }
  if (typeof row.promptTemplateId === "string" && row.promptTemplateId.trim()) input.promptTemplateId = requiredText(row.promptTemplateId, "promptTemplateId");
  if (typeof row.promptHash === "string" && row.promptHash.trim()) input.promptHash = row.promptHash;
  if (typeof row.outputContractId === "string" && row.outputContractId.trim()) input.outputContractId = requiredText(row.outputContractId, "outputContractId");
  if (typeof row.outputHash === "string" && row.outputHash.trim()) input.outputHash = row.outputHash;
  if (durationMs !== undefined) input.durationMs = durationMs;
  if (Object.keys(usage).length) input.usage = usage;
  if (status === "failed") {
    // The source error is unstructured and may contain provider details; do not export it.
    input.errorCode = typeof row.errorCode === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(row.errorCode)
      ? row.errorCode : "inference_failed";
  }
  return createModelInvocationEnvelope(input);
}

function projectRows(rows, idField, projector) {
  const projected = [];
  const skipped = [];
  for (const row of rows) {
    try {
      projected.push(projector(row));
    } catch (error) {
      skipped.push(Object.freeze({
        sourceRef: safeReferenceId(row, idField),
        reasonCode: skipReason(error),
      }));
    }
  }
  return {
    projected: Object.freeze(projected),
    skipped: Object.freeze(skipped),
  };
}


function projectExecutionReceipt(run, task, traces, artifacts, checkpoints, invocations, toolInvocationRows, evidenceRows) {
  if (!isPlainObject(run) || !isPlainObject(task)) {
    const error = new TypeError("Run or task row is not an object.");
    error.code = "invalid_source_record";
    throw error;
  }
  const runId = requiredText(run.runId, "runId");
  const taskId = requiredText(run.taskId, "taskId");
  const agentId = requiredText(run.agentId, "agentId");
  if (task.taskId !== taskId || task.agentId !== agentId || task.missionId == null) {
    const error = new TypeError("Run does not match its source task and assigned agent.");
    error.code = "source_correlation_mismatch";
    throw error;
  }
  if (run.status === "running") {
    const error = new TypeError("Active runs do not have execution receipts yet.");
    error.code = "run_not_finished";
    throw error;
  }
  const startedAtUtc = requiredText(run.startedAt, "run.startedAt");
  const endedAtUtc = requiredText(run.finishedAt, "run.finishedAt");
  const exactEndEvents = traces.filter((item) =>
    item.taskId === taskId && item.agentId === agentId
    && isPlainObject(item.details) && item.details.runId === runId
    && item.createdAt === endedAtUtc
  );
  const terminalEvent = exactEndEvents.find((item) => [
    "task.completed", "task.waiting_for_children", "task.review_requested",
    "task.parent_blocked_by_child", "task.failed", "task.lease_expired",
  ].includes(item.eventType));
  let outcome;
  let errorCode;
  if (run.status === "failed") {
    outcome = "failed";
    errorCode = "task_failed";
  } else if (run.status === "recovered") {
    outcome = "interrupted";
    errorCode = "lease_expired";
  } else if (run.status === "completed" && terminalEvent?.eventType === "task.completed"
    && task.completedAt === endedAtUtc) {
    outcome = "completed";
  } else if (run.status === "completed" && terminalEvent?.eventType === "task.waiting_for_children") {
    outcome = "waiting_for_children";
  } else if (run.status === "completed" && terminalEvent?.eventType === "task.review_requested") {
    outcome = "needs_review";
  } else if (run.status === "completed" && terminalEvent?.eventType === "task.parent_blocked_by_child") {
    outcome = "blocked";
    errorCode = "delegated_child_failed";
  } else {
    const error = new TypeError("The source trace does not establish a terminal outcome for this run.");
    error.code = "outcome_not_recorded";
    throw error;
  }

  const traceArtifactId = typeof terminalEvent?.details?.artifactId === "string"
    ? terminalEvent.details.artifactId : null;
  const artifact = traceArtifactId
    ? artifacts.find((item) => item.artifactId === traceArtifactId
      && item.taskId === taskId && item.missionId === task.missionId)
    : artifacts.find((item) => item.taskId === taskId
      && item.missionId === task.missionId && item.createdAt === endedAtUtc);
  const resultHash = outcome === "completed" && typeof task.outputHash === "string"
    && task.completedAt === endedAtUtc ? task.outputHash : undefined;
  if (outcome === "completed" && !artifact && !resultHash) {
    const error = new TypeError("Completed task has no result artifact or output hash for this run.");
    error.code = "missing_result_reference";
    throw error;
  }

  const modelInvocationRefs = invocations
    .filter((item) => item.sourceRuntime === SOURCE_RUNTIME
      && item.sourceTaskId === taskId
      && Date.parse(item.createdAt) >= Date.parse(startedAtUtc)
      && Date.parse(item.createdAt) <= Date.parse(endedAtUtc))
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "model-invocation", id: requiredText(item.runId, "model invocation runId") }));
  const toolInvocationRefs = toolInvocationRows
    .filter((item) => item.taskId === taskId && item.runId === runId && item.agentId === agentId
      && item.status !== "running"
      && Date.parse(item.startedAt) >= Date.parse(startedAtUtc)
      && Date.parse(item.finishedAt) <= Date.parse(endedAtUtc))
    .sort((a, b) => a.stepNumber - b.stepNumber)
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "tool-invocation", id: requiredText(item.invocationId, "tool invocation invocationId") }));
  const checkpointRefs = checkpoints
    .filter((item) => item.taskId === taskId && item.runId === runId)
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "checkpoint", id: requiredText(item.checkpointId, "checkpointId") }));
  const allowedEvidenceIds = new Set(Array.isArray(task.output?.evidenceFactIds)
    ? task.output.evidenceFactIds.filter((value) => typeof value === "string") : []);
  const evidenceRefs = evidenceRows
    .filter((item) => item.missionId === task.missionId && allowedEvidenceIds.has(item.factId))
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "evidence", id: requiredText(item.factId, "factId") }));

  const verificationEvent = outcome === "completed" ? traces
    .filter((item) => item.taskId === taskId && isPlainObject(item.details) && item.details.runId === runId
      && ["task.verified", "risk.veto_issued"].includes(item.eventType)
      && Date.parse(item.createdAt) >= Date.parse(endedAtUtc)
      && item.agentId !== agentId)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).at(-1) : null;
  const verificationStatus = verificationEvent
    ? verificationEvent.eventType === "task.verified" ? "passed" : "failed"
    : "not_recorded";
  return createExecutionReceiptEnvelope({
    sourceRuntime: SOURCE_RUNTIME,
    receiptRef: { runtime: SOURCE_RUNTIME, kind: "execution-receipt", id: "receipt_" + runId },
    taskRef: { runtime: SOURCE_RUNTIME, kind: "task", id: taskId },
    runRef: { runtime: SOURCE_RUNTIME, kind: "run", id: runId },
    agentId,
    outcome,
    startedAtUtc,
    endedAtUtc,
    recordedAtUtc: verificationEvent?.createdAt ?? endedAtUtc,
    ...(artifact ? { resultRef: { runtime: SOURCE_RUNTIME, kind: "artifact", id: artifact.artifactId } } : {}),
    ...(resultHash ? { resultHash } : {}),
    modelInvocationRefs,
    toolInvocationRefs,
    checkpointRefs,
    evidenceRefs,
    verificationStatus,
    ...(verificationEvent ? {
      reviewerAgentId: requiredText(verificationEvent.agentId, "reviewerAgentId"),
      verificationRef: { runtime: SOURCE_RUNTIME, kind: "verification", id: requiredText(verificationEvent.traceId, "verification traceId") },
      verificationAtUtc: verificationEvent.createdAt,
    } : {}),
    ...(errorCode ? { errorCode } : {}),
  });
}

/**
 * Projects Node Agent OS local records into shared, metadata-only envelopes.
 *
 * This adapter uses only the runtime's read methods. It never reads SQLite
 * directly, writes a source record, copies raw task/evidence/model content,
 * grants permissions, or changes execution behavior.
 */
export function createNodeAgentOSHandoffProjection(options = {}) {
  const core = options.core;
  if (!core || typeof core.listMissions !== "function" || typeof core.getMission !== "function"
    || typeof core.listEvidence !== "function" || typeof core.listRiskVetoes !== "function"
    || typeof core.listModelInvocations !== "function" || typeof core.listRuns !== "function"
    || typeof core.listTrace !== "function" || typeof core.listCheckpoints !== "function"
    || typeof core.listArtifacts !== "function") {
    throw new Error("Node Agent OS handoff projection requires mission, risk-veto, run, trace, artifact, checkpoint, evidence and model-invocation read adapters.");
  }
  const now = options.now ?? (() => new Date());
  if (typeof now !== "function") throw new Error("Handoff projection clock must be a function.");

  function project(input = {}) {
    const missionLimit = boundedLimit(input.missionLimit, 50, MAX_MISSIONS);
    const taskLimit = boundedLimit(input.taskLimit, 250, MAX_TASKS);
    const evidenceLimit = boundedLimit(input.evidenceLimit, 100, MAX_EVIDENCE);
    const invocationLimit = boundedLimit(input.invocationLimit, 100, MAX_MODEL_INVOCATIONS);
    const receiptLimit = boundedLimit(input.receiptLimit, 200, MAX_MODEL_INVOCATIONS);
    const riskVetoLimit = boundedLimit(input.riskVetoLimit, 100, 200);
    const toolInvocationLimit = boundedLimit(input.toolInvocationLimit, 12, 12);
    const requestedMissionId = input.missionId == null || input.missionId === ""
      ? null : requiredText(input.missionId, "missionId", 100);

    const missions = requestedMissionId
      ? [core.getMission(requestedMissionId)].filter(Boolean)
      : core.listMissions(missionLimit);
    if (requestedMissionId && missions.length === 0) {
      throw Object.assign(new Error("Node Agent OS mission was not found."), { code: "mission_not_found" });
    }
    if (!Array.isArray(missions)) throw new Error("Node Agent OS returned an invalid mission list.");
    const missionsById = new Map(missions.map((mission) => [mission.missionId, mission]));
    const allTasks = missions.flatMap((mission) =>
      Array.isArray(mission?.tasks) ? mission.tasks : []
    );
    const taskRows = allTasks.slice(0, taskLimit).map((row) => {
      const mission = missionsById.get(row.missionId);
      return {
        ...row,
        sourceEntityTaskId: mission?.sourceEntityTaskId ?? null,
        sourceCoordinationMessageId: mission?.sourceCoordinationMessageId ?? null,
      };
    });
    const evidenceRows = core.listEvidence(requestedMissionId, evidenceLimit);
    const invocationRows = core.listModelInvocations({
      limit: invocationLimit,
      ...(requestedMissionId ? { missionId: requestedMissionId } : {}),
    });
    const runRows = core.listRuns({
      limit: receiptLimit,
      ...(requestedMissionId ? { missionId: requestedMissionId } : {}),
    });
    const riskVetoRowsByMission = missions.map((mission) => ({
      missionId: mission.missionId,
      rows: core.listRiskVetoes({ missionId: mission.missionId, limit: riskVetoLimit }),
    }));
    if (!Array.isArray(evidenceRows) || !Array.isArray(invocationRows) || !Array.isArray(runRows)
      || riskVetoRowsByMission.some((item) => !Array.isArray(item.rows))) {
      throw new Error("Node Agent OS returned an invalid evidence, Risk veto, invocation or run list.");
    }
    const tracesByMission = new Map(missions.map((mission) => [
      mission.missionId,
      core.listTrace({ missionId: mission.missionId, limit: 200 }),
    ]));
    const artifactsByMission = new Map(missions.map((mission) => [
      mission.missionId,
      core.listArtifacts(mission.missionId),
    ]));
    if ([...tracesByMission.values(), ...artifactsByMission.values()].some((rows) => !Array.isArray(rows))) {
      throw new Error("Node Agent OS returned an invalid trace or artifact list.");
    }

    const tasks = projectRows(taskRows, "taskId", projectTask);
    const evidence = projectRows(evidenceRows, "factId", projectEvidence);
    const modelInvocations = projectRows(invocationRows, "runId", projectModelInvocation);
    const taskMap = new Map(allTasks.filter(isPlainObject).map((task) => [task.taskId, task]));
    const receipts = projectRows(runRows.filter((run) => {
      const task = taskMap.get(run.taskId);
      return task && run.agentId === task.agentId;
    }).slice(0, receiptLimit), "runId", (run) => {
      const task = taskMap.get(run.taskId);
      const missionTraces = tracesByMission.get(task.missionId) ?? [];
      const toolInvocationRows = typeof core.listToolInvocations === "function"
        ? core.listToolInvocations({ runId: run.runId, limit: toolInvocationLimit }) : [];
      if (!Array.isArray(toolInvocationRows)) {
        throw new Error("Node Agent OS returned an invalid tool invocation list for a source run.");
      }
      return projectExecutionReceipt(
        run, task, missionTraces,
        artifactsByMission.get(task.missionId) ?? [],
        core.listCheckpoints({ taskId: task.taskId, limit: 100 }),
        invocationRows,
        toolInvocationRows,
        evidenceRows,
      );
    });
    const allRiskVetoRows = riskVetoRowsByMission.flatMap((item) => item.rows);
    const riskVetoes = projectRows(allRiskVetoRows, "vetoId", (row) => {
      const missionId = requiredText(row.missionId, "risk veto missionId", 100);
      if (!missionsById.has(missionId)) {
        const error = new TypeError("Risk veto belongs to a mission outside this exact projection.");
        error.code = "source_correlation_mismatch";
        throw error;
      }
      const taskId = requiredText(row.taskId, "risk veto taskId", 100);
      if (!taskMap.has(taskId) || taskMap.get(taskId).missionId !== missionId) {
        const error = new TypeError("Risk veto task does not belong to its source mission.");
        error.code = "source_correlation_mismatch";
        throw error;
      }
      const issuedByAgentId = requiredText(row.issuedByAgentId, "risk veto issuer", 80);
      if (issuedByAgentId !== "risk-auditor") {
        const error = new TypeError("Only the Risk Auditor can issue a projected Risk veto.");
        error.code = "invalid_source_record";
        throw error;
      }
      if (typeof row.critical !== "boolean" || !["open", "resolved"].includes(row.status)) {
        const error = new TypeError("Risk veto has an unsupported status.");
        error.code = "invalid_source_record";
        throw error;
      }
      const createdAt = requiredText(row.createdAt, "risk veto createdAt", 40);
      if (!Number.isFinite(Date.parse(createdAt))) {
        const error = new TypeError("Risk veto timestamp is invalid.");
        error.code = "invalid_source_record";
        throw error;
      }
      return {
        vetoId: requiredText(row.vetoId, "risk veto ID", 100),
        missionRef: { runtime: SOURCE_RUNTIME, kind: "mission", id: missionId },
        taskId,
        issuedByAgentId,
        critical: row.critical,
        status: row.status,
        createdAt: new Date(createdAt).toISOString(),
      };
    });

    const clockValue = now();
    const clock = clockValue instanceof Date ? clockValue : new Date(clockValue);
    if (!Number.isFinite(clock.getTime())) throw new Error("Handoff projection clock returned an invalid date.");
    const generatedAt = clock.toISOString();
    const riskVetoOmittedByLimit = riskVetoRowsByMission.filter((item) => item.rows.length >= riskVetoLimit).length;
    return Object.freeze({
      projectionVersion: NODE_AGENT_OS_HANDOFF_PROJECTION_VERSION,
      sourceRuntime: SOURCE_RUNTIME,
      generatedAt,
      readOnly: true,
      tasks: tasks.projected,
      evidence: evidence.projected,
      modelInvocations: modelInvocations.projected,
      executionReceipts: receipts.projected,
      riskVetoes: riskVetoes.projected,
      skipped: Object.freeze({
        tasks: tasks.skipped,
        evidence: evidence.skipped,
        modelInvocations: modelInvocations.skipped,
        executionReceipts: receipts.skipped,
        riskVetoes: riskVetoes.skipped,
      }),
      summary: Object.freeze({
        tasks: Object.freeze({
          sourceRows: allTasks.length,
          examinedRows: taskRows.length,
          projected: tasks.projected.length,
          skipped: tasks.skipped.length,
          omittedByLimit: Math.max(0, allTasks.length - taskRows.length),
        }),
        evidence: Object.freeze({
          sourceRows: evidenceRows.length,
          projected: evidence.projected.length,
          skipped: evidence.skipped.length,
        }),
        modelInvocations: Object.freeze({
          sourceRows: invocationRows.length,
          projected: modelInvocations.projected.length,
          skipped: modelInvocations.skipped.length,
        }),
        executionReceipts: Object.freeze({
          sourceRows: runRows.length,
          examinedRows: Math.min(runRows.length, receiptLimit),
          projected: receipts.projected.length,
          skipped: receipts.skipped.length,
          omittedByLimit: Math.max(0, runRows.length - receiptLimit),
        }),
        riskVetoes: Object.freeze({
          sourceRows: allRiskVetoRows.length,
          projected: riskVetoes.projected.length,
          skipped: riskVetoes.skipped.length,
          omittedByLimit: riskVetoOmittedByLimit,
        }),
      }),
      metadataCoverage: Object.freeze({
        taskApproval: "not_recorded_by_source_runtime",
        taskVersionAndEventSequence: "not_recorded_by_source_runtime",
        taskInput: "sha256_only",
        evidenceVerification: "unverified",
        evidencePublicationAndEventDates: "not_recorded_by_source_runtime",
        modelTaskAndStepCorrelation: "persisted_explicitly_when_the_calling_runtime_supplies_task_and_step_references",
        modelProviderIdentity: "local_provider_identity_recorded_at_inference_time",
        modelSafetyDisposition: "not_evaluated",
        toolInvocations: typeof core.listToolInvocations === "function"
          ? "persisted_source_owned_metadata_refs; payloads_not_exported"
          : "not_persisted_by_node_agent_os; omitted_not_inferred_from_model_calls",
        executionReceipts: "derived_read_only_from_source_runs_artifacts_checkpoints_traces_model_and_evidence_refs",
        riskVetoes: "mission_scoped_source_owned_metadata; raw_reasons_not_exported",
      }),
    });
  }

  return Object.freeze({ project });
}
