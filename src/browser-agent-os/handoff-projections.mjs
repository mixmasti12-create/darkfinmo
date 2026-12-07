import {
  createTaskHandoffEnvelope,
  createEvidenceHandoffEnvelope,
  createModelInvocationEnvelope,
  createExecutionReceiptEnvelope,
} from "../../shared/agent-handoff-contract.mjs";

export const BROWSER_AGENT_OS_HANDOFF_PROJECTION_VERSION = 1;
export const BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID =
  "browser-agent-os_task-input_bounded-json-object_16kb_v1";
export const BROWSER_AGENT_OS_MODEL_INPUT_CONTRACT_ID =
  "browser-agent-os.model-inference.input.v1";

const SOURCE_RUNTIME = "browser-agent-os";
const MAX_MISSIONS = 200;
const MAX_TASKS = 1_000;
const MAX_EVIDENCE = 500;
const MAX_MODEL_INVOCATIONS = 500;

const TASK_HANDOFF_STATES = Object.freeze({
  queued: "requested",
  running: "accepted",
  waiting_children: "waiting",
  completed: "completed",
  blocked: "blocked",
  failed: "blocked",
  cancelled: "cancelled",
});

function boundedLimit(value, fallback, maximum) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.max(1, Math.min(maximum, parsed));
}

function fail(code, message) {
  const error = new TypeError(message);
  error.code = code;
  throw error;
}

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    fail("missing_source_metadata", field + " is missing from the Browser Agent OS source record.");
  }
  return value.trim();
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

async function hashText(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== "function") {
    fail("crypto_unavailable", "Web Crypto is unavailable for safe handoff hashing.");
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (item) => item.toString(16).padStart(2, "0")).join("");
  return "sha256:" + hex;
}

async function hashJson(value, field, maximumBytes = 16_000) {
  if (!isPlainObject(value)) fail("invalid_source_metadata", field + " is not a plain JSON object.");
  let encoded;
  try {
    encoded = JSON.stringify(value);
  } catch {
    fail("invalid_source_metadata", field + " is not serialisable JSON.");
  }
  if (typeof encoded !== "string" || new TextEncoder().encode(encoded).byteLength > maximumBytes) {
    fail("invalid_source_metadata", field + " exceeds its source contract size limit.");
  }
  return hashText(encoded);
}

function sourceTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return undefined;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function sourceReferenceId(row, field) {
  return row && typeof row[field] === "string" ? row[field] : null;
}

function skipReason(error) {
  return error && typeof error.code === "string" ? error.code : "contract_validation_failed";
}

async function projectTask(row, missionIds) {
  if (!isPlainObject(row)) fail("invalid_source_record", "Task row is not an object.");
  const taskId = requiredText(row.taskId, "taskId");
  const missionId = requiredText(row.missionId, "missionId");
  if (!missionIds.has(missionId)) fail("unsupported_mission_scope", "Task mission is outside the selected finance-only mission set.");
  const agentId = requiredText(row.agentId, "agentId");
  const requesterAgentId = requiredText(row.requestedByAgentId, "requestedByAgentId");
  const status = requiredText(row.status, "status");
  const handoffState = TASK_HANDOFF_STATES[status];
  if (!handoffState) fail("unsupported_source_status", "Task status is not supported by the shared handoff contract.");

  const sourceEntityTaskId = typeof row.sourceEntityTaskId === "string" && row.sourceEntityTaskId.trim()
    ? row.sourceEntityTaskId.trim() : null;
  const sourceCoordinationMessageId = typeof row.sourceCoordinationMessageId === "string" && row.sourceCoordinationMessageId.trim()
    ? row.sourceCoordinationMessageId.trim() : null;
  if (Boolean(sourceEntityTaskId) !== Boolean(sourceCoordinationMessageId)) {
    fail("incomplete_entity_core_origin", "A Browser Agent OS task must retain both Entity Core source identifiers or neither.");
  }
  if (sourceEntityTaskId && (sourceEntityTaskId.length > 180 || sourceCoordinationMessageId.length > 180)) {
    fail("invalid_entity_core_origin", "Entity Core source identifiers exceed the bounded handoff contract.");
  }

  const input = {
    sourceRuntime: SOURCE_RUNTIME,
    taskRef: { runtime: SOURCE_RUNTIME, kind: "task", id: taskId },
    missionRef: { runtime: SOURCE_RUNTIME, kind: "mission", id: missionId },
    requesterAgentId,
    assignedAgentIds: [agentId],
    taskType: requiredText(row.taskType, "taskType"),
    inputContractId: BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID,
    inputHash: await hashJson(row.input ?? {}, "task input"),
    status,
    handoffState,
    approvalGate: "not_recorded",
    approvalState: "unknown",
    createdAt: requiredText(row.createdAt, "createdAt"),
    updatedAt: requiredText(row.updatedAt, "updatedAt"),
  };

  if (sourceEntityTaskId && sourceCoordinationMessageId) {
    input.originRef = {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: sourceEntityTaskId },
      coordinationMessageId: sourceCoordinationMessageId,
    };
  }
  if (typeof row.parentTaskId === "string" && row.parentTaskId.trim()) {
    input.parentTaskRef = { runtime: SOURCE_RUNTIME, kind: "task", id: row.parentTaskId };
  }
  if (typeof row.handoffMessageId === "string" && row.handoffMessageId.trim()) {
    input.requestRef = { runtime: SOURCE_RUNTIME, kind: "message", id: row.handoffMessageId };
  }
  const leaseExpiresAt = sourceTimestamp(row.leaseUntil);
  if (leaseExpiresAt) input.leaseExpiresAt = leaseExpiresAt;
  if (typeof row.idempotencyKey === "string" && row.idempotencyKey.trim()) {
    input.idempotencyHash = await hashText(row.idempotencyKey);
  }
  return createTaskHandoffEnvelope(input);
}

async function projectEvidence(row, sourceTasks, missionIds) {
  if (!isPlainObject(row)) fail("invalid_source_record", "Evidence row is not an object.");
  const factId = requiredText(row.factId, "factId");
  const missionId = requiredText(row.missionId, "missionId");
  if (!missionIds.has(missionId)) fail("unsupported_mission_scope", "Evidence mission is outside the selected finance-only mission set.");
  const ownerAgentId = requiredText(row.agentId, "agentId");
  const taskId = requiredText(row.taskId, "taskId");
  const task = sourceTasks.get(taskId);
  if (!task || task.missionId !== missionId || task.agentId !== ownerAgentId) {
    fail("source_correlation_mismatch", "Evidence task, mission and owner do not match the source task ledger.");
  }

  const sourceLocation = requiredText(row.sourceLocation, "sourceLocation");
  let sourceUrl;
  try {
    sourceUrl = new URL(sourceLocation);
  } catch {
    fail("unsupported_evidence_source", "Evidence source is not a valid HTTPS URL.");
  }
  if (sourceUrl.protocol !== "https:" || !sourceUrl.hostname) {
    fail("unsupported_evidence_source", "Evidence source is not an HTTPS URL.");
  }

  const retrievedAtUtc = sourceTimestamp(row.retrievedAtUtc);
  if (!retrievedAtUtc) fail("invalid_source_metadata", "Evidence retrieval time is not a timezone-qualified ISO timestamp.");
  const expiresAtUtc = sourceTimestamp(row.freshness?.expiresAt);
  const freshnessStatus = row.freshness?.status;
  const freshness = freshnessStatus === "fresh" || freshnessStatus === "stale"
    ? freshnessStatus
    : "unknown";

  const input = {
    sourceRuntime: SOURCE_RUNTIME,
    evidenceRef: { runtime: SOURCE_RUNTIME, kind: "evidence", id: factId },
    taskRef: { runtime: SOURCE_RUNTIME, kind: "task", id: taskId },
    missionRef: { runtime: SOURCE_RUNTIME, kind: "mission", id: missionId },
    sourceRef: { kind: "public_url", value: sourceUrl.toString() },
    ownerAgentId,
    evidenceType: "user-supplied-finance-or-news-source-capture",
    domain: requiredText(row.domain, "domain"),
    retrievedAtUtc,
    contentHash: requiredText(row.contentSha256, "contentSha256"),
    freshness,
    // Task/artifact verification is not evidence-truth verification. Keep source facts unverified.
    verificationState: "unverified",
  };

  if (typeof row.sourceName === "string" && row.sourceName.trim()) input.publisher = row.sourceName.trim().slice(0, 180);
  const publishedAtUtc = sourceTimestamp(row.publicationDate);
  const eventAtUtc = sourceTimestamp(row.eventDate);
  if (publishedAtUtc) input.publishedAtUtc = publishedAtUtc;
  if (eventAtUtc) input.eventAtUtc = eventAtUtc;
  if (expiresAtUtc && Date.parse(expiresAtUtc) >= Date.parse(retrievedAtUtc)) {
    input.expiresAtUtc = expiresAtUtc;
    const ttlSeconds = Math.round((Date.parse(expiresAtUtc) - Date.parse(retrievedAtUtc)) / 1000);
    if (Number.isSafeInteger(ttlSeconds) && ttlSeconds >= 1 && ttlSeconds <= 31_536_000) {
      input.ttlSeconds = ttlSeconds;
    }
  }
  return createEvidenceHandoffEnvelope(input);
}

function projectRows(rows, idField, projector) {
  return Promise.all(rows.map(async (row) => {
    try {
      return { value: await projector(row), skipped: null };
    } catch (error) {
      return {
        value: null,
        skipped: Object.freeze({
          sourceRef: sourceReferenceId(row, idField),
          reasonCode: skipReason(error),
        }),
      };
    }
  })).then((results) => ({
    projected: Object.freeze(results.flatMap((item) => item.value ? [item.value] : [])),
    skipped: Object.freeze(results.flatMap((item) => item.skipped ? [item.skipped] : [])),
  }));
}

async function projectModelInvocation(row, sourceTasks, missionIds) {
  if (!isPlainObject(row)) fail("invalid_source_record", "Model invocation row is not an object.");
  const missionId = requiredText(row.missionId, "missionId");
  if (!missionIds.has(missionId)) fail("unsupported_mission_scope", "Model invocation belongs to a mission outside the selected finance-only set.");
  const agentId = requiredText(row.agentId, "agentId");
  const taskId = typeof row.taskId === "string" && row.taskId.trim() ? row.taskId.trim() : null;
  const taskRunId = typeof row.taskRunId === "string" && row.taskRunId.trim() ? row.taskRunId.trim() : null;
  if (Boolean(taskId) !== Boolean(taskRunId)) fail("invalid_task_correlation", "Model invocation task and run references must be recorded together.");
  const task = taskId ? sourceTasks.get(taskId) : null;
  if (taskId && (!task || task.missionId !== missionId || task.agentId !== agentId)) {
    fail("source_correlation_mismatch", "Model invocation task, mission and agent do not match the Browser Agent OS task ledger.");
  }
  const status = row.status === "succeeded" || row.status === "failed" ? row.status : null;
  if (!status) fail("unsupported_source_status", "Model invocation status is not supported by the shared handoff contract.");
  const recordedAt = sourceTimestamp(row.createdAt);
  if (!recordedAt) fail("invalid_source_timestamp", "Model invocation timestamp is not timezone-qualified.");
  const executionLocation = row.executionLocation === "browser" ? "browser" : null;
  if (!executionLocation) fail("invalid_source_metadata", "Browser Agent OS invocation has an unsupported execution location.");
  const usageSource = isPlainObject(row.usage) ? row.usage : {};
  const usage = {};
  if (Number.isSafeInteger(usageSource.promptTokens) && usageSource.promptTokens >= 0) usage.promptTokens = usageSource.promptTokens;
  if (Number.isSafeInteger(usageSource.generatedTokens) && usageSource.generatedTokens >= 0) usage.generatedTokens = usageSource.generatedTokens;
  const durationMs = typeof row.durationMs === "number" && Number.isSafeInteger(row.durationMs)
    && row.durationMs >= 0 && row.durationMs <= 3_600_000 ? row.durationMs : undefined;
  const input = {
    sourceRuntime: SOURCE_RUNTIME,
    providerRuntime: SOURCE_RUNTIME,
    invocationRef: { runtime: SOURCE_RUNTIME, kind: "model-invocation", id: requiredText(row.runId, "runId") },
    agentId,
    providerId: requiredText(row.providerId, "providerId"),
    providerKind: requiredText(row.providerKind, "providerKind"),
    modelId: requiredText(row.modelId, "modelId"),
    executionLocation,
    inputContractId: requiredText(row.inputContractId, "inputContractId"),
    status,
    safetyDisposition: row.safetyDisposition === "permitted" || row.safetyDisposition === "blocked" || row.safetyDisposition === "requires_review"
      ? row.safetyDisposition : "not_evaluated",
    recordedAt,
  };
  if (taskId) {
    input.taskRef = { runtime: SOURCE_RUNTIME, kind: "task", id: taskId };
    if (typeof row.stepId === "string" && row.stepId.trim()) {
      input.stepRef = { runtime: SOURCE_RUNTIME, kind: "step", id: row.stepId.trim() };
    }
  }
  if (typeof row.promptTemplateId === "string" && row.promptTemplateId.trim()) input.promptTemplateId = row.promptTemplateId.trim();
  if (typeof row.promptHash === "string" && row.promptHash.trim()) input.promptHash = row.promptHash;
  if (typeof row.outputContractId === "string" && row.outputContractId.trim()) input.outputContractId = row.outputContractId.trim();
  if (typeof row.outputHash === "string" && row.outputHash.trim()) input.outputHash = row.outputHash;
  if (durationMs !== undefined) input.durationMs = durationMs;
  if (Object.keys(usage).length) input.usage = usage;
  if (status === "failed") input.errorCode = "inference_failed";
  return createModelInvocationEnvelope(input);
}



function projectExecutionReceipt(run, task, traces, artifacts, checkpoints, tools, verifications, invocations, evidenceRows) {
  if (!isPlainObject(run) || !isPlainObject(task)) fail("invalid_source_record", "Run or task row is not an object.");
  const runId = requiredText(run.runId, "runId");
  const taskId = requiredText(run.taskId, "taskId");
  const agentId = requiredText(run.agentId, "agentId");
  if (task.taskId !== taskId || task.agentId !== agentId || task.missionId !== run.missionId) {
    fail("source_correlation_mismatch", "Run, task, mission and agent references do not match.");
  }
  if (run.status === "running" || !run.finishedAt) fail("run_not_finished", "Active run has no execution receipt yet.");
  const startedAtUtc = sourceTimestamp(run.startedAt);
  const endedAtUtc = sourceTimestamp(run.finishedAt);
  if (!startedAtUtc || !endedAtUtc) fail("invalid_source_timestamp", "Run start/end timestamps are missing or invalid.");
  const isRiskReviewTask = agentId === "risk-auditor" && task.taskType === "risk_review";
  const riskReviewTerminalTraceMatches = (item) => isRiskReviewTask
    && ["risk_verification_passed", "risk_verification_failed"].includes(item.eventType)
    && item.agentId === agentId
    && item.details?.reviewerTaskId === taskId
    && item.details?.reviewerRunId === runId
    && typeof item.details?.verificationId === "string"
    && Boolean(item.details.verificationId.trim())
    && Boolean(sourceTimestamp(item.createdAt))
    && Date.parse(sourceTimestamp(item.createdAt)) >= Date.parse(startedAtUtc)
    && Date.parse(sourceTimestamp(item.createdAt)) <= Date.parse(endedAtUtc);
  const runTraces = traces.filter((item) => item.agentId === agentId && (
    (item.details?.taskId === taskId && item.details?.runId === runId)
    || riskReviewTerminalTraceMatches(item)
  ));
  let outcome;
  let errorCode;
  if (run.status === "failed") {
    outcome = "failed";
    errorCode = "task_failed";
  } else if (run.status === "needs_review" || task.recoveryBlockReason === "lease-attempt-limit"
    || runTraces.some((item) => item.eventType === "task_review_requested")) {
    outcome = "needs_review";
  } else if (run.status === "recovered") {
    outcome = "interrupted";
    errorCode = "lease_expired";
  } else if (runTraces.some((item) => item.eventType === "task_waiting_for_children")) {
    outcome = "waiting_for_children";
  } else if (run.status === "completed" && task.status === "completed"
    && task.completedAt === run.finishedAt
    && (runTraces.some((item) => item.eventType === "task_completed")
      || (isRiskReviewTask && runTraces.some((item) =>
        ["risk_verification_passed", "risk_verification_failed"].includes(item.eventType)
        && item.details?.reviewerTaskId === taskId
        && item.details?.reviewerRunId === runId
        && typeof item.details?.verificationId === "string"
        && Boolean(item.details.verificationId.trim())
      ))) {
    // Risk Auditor review completion is recorded by verifyTask's
    // reviewerTaskId/reviewerRunId-correlated verification trace, not by the
    // generic task_completed event used by specialist tool executions.
    outcome = "completed";
  } else {
    fail("outcome_not_recorded", "Source trace does not establish this run's terminal outcome.");
  }

  const completionTrace = runTraces.find((item) => item.eventType === "task_completed");
  const artifactId = typeof completionTrace?.details?.artifactId === "string" ? completionTrace.details.artifactId : null;
  const artifact = artifactId
    ? artifacts.find((item) => item.artifactId === artifactId && item.taskId === taskId && item.missionId === task.missionId)
    : artifacts.find((item) => item.taskId === taskId && item.missionId === task.missionId && item.createdAt === run.finishedAt);
  const resultHash = outcome === "completed" && artifact?.contentHash
    ? artifact.contentHash
    : outcome === "completed" && task.completedAt === run.finishedAt ? task.outputHash : undefined;
  if (outcome === "completed" && !artifact && !resultHash) {
    fail("missing_result_reference", "Completed run has no matching artifact or task output hash.");
  }

  const modelInvocationRefs = invocations
    .filter((item) => item.taskRunId === runId && item.taskId === taskId && item.missionId === task.missionId)
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "model-invocation", id: requiredText(item.runId, "model invocation runId") }));
  const toolInvocationRefs = tools
    .filter((item) => item.runId === runId && item.taskId === taskId && item.missionId === task.missionId)
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "tool-invocation", id: requiredText(item.invocationId, "tool invocation id") }));
  const checkpointRefs = checkpoints
    .filter((item) => item.runId === runId && item.taskId === taskId)
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "checkpoint", id: requiredText(item.checkpointId, "checkpointId") }));
  const evidenceRefs = evidenceRows
    .filter((item) => item.taskId === taskId && item.missionId === task.missionId
      && typeof item.createdAt === "string"
      && Date.parse(item.createdAt) >= Date.parse(startedAtUtc)
      && Date.parse(item.createdAt) <= Date.parse(endedAtUtc))
    .map((item) => ({ runtime: SOURCE_RUNTIME, kind: "evidence", id: requiredText(item.factId, "evidence factId") }));

  const verification = outcome === "completed" && task.completedAt === run.finishedAt ? verifications
    .filter((item) => item.taskId === taskId && item.missionId === task.missionId
      && Date.parse(item.createdAt) >= Date.parse(endedAtUtc)
      && item.reviewerAgentId !== agentId)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).at(-1) : null;
  const verificationStatus = verification
    ? verification.passed === true ? "passed" : verification.passed === false ? "failed" : "not_recorded"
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
    recordedAtUtc: verification && verificationStatus !== "not_recorded" ? verification.createdAt : endedAtUtc,
    ...(artifact ? { resultRef: { runtime: SOURCE_RUNTIME, kind: "artifact", id: artifact.artifactId } } : {}),
    ...(resultHash ? { resultHash } : {}),
    modelInvocationRefs,
    toolInvocationRefs,
    checkpointRefs,
    evidenceRefs,
    verificationStatus,
    ...(verification && verificationStatus !== "not_recorded" ? {
      reviewerAgentId: requiredText(verification.reviewerAgentId, "reviewerAgentId"),
      verificationRef: { runtime: SOURCE_RUNTIME, kind: "verification", id: requiredText(verification.verificationId, "verificationId") },
      verificationAtUtc: verification.createdAt,
    } : {}),
    ...(errorCode ? { errorCode } : {}),
  });
}

/**
 * Projects Browser Agent OS IndexedDB records into metadata-only shared handoffs.
 * The runtime's local IndexedDB records remain authoritative; this adapter performs
 * read calls only and never reads private memories or workspace stores.
 */
export function createBrowserAgentOSHandoffProjection(options = {}) {
  const core = options.core;
  if (!core || typeof core.listMissions !== "function" || typeof core.listRuns !== "function"
    || typeof core.listStored !== "function" || typeof core.listModelInvocations !== "function") {
    throw new Error("Browser Agent OS projection requires read-only mission, run, evidence, artifact, checkpoint, tool, verification and model-invocation adapters.");
  }
  const now = options.now ?? (() => new Date());
  if (typeof now !== "function") throw new Error("Browser Agent OS projection clock must be a function.");

  async function project(input = {}) {
    const missionLimit = boundedLimit(input.missionLimit, 80, MAX_MISSIONS);
    const taskLimit = boundedLimit(input.taskLimit, 250, MAX_TASKS);
    const evidenceLimit = boundedLimit(input.evidenceLimit, 100, MAX_EVIDENCE);
    const modelInvocationLimit = boundedLimit(input.modelInvocationLimit, 200, MAX_MODEL_INVOCATIONS);
    const executionReceiptLimit = boundedLimit(input.executionReceiptLimit, 200, MAX_MODEL_INVOCATIONS);
    const riskVetoLimit = executionReceiptLimit * 2;

    const [missions, evidenceRows, invocationRows, runRows, artifactRows, checkpointRows, toolRows, verificationRows, traceRows, riskVetoRows] = await Promise.all([
      core.listMissions(missionLimit),
      core.listStored("evidence", { limit: evidenceLimit }),
      core.listModelInvocations({ limit: modelInvocationLimit }),
      core.listRuns({ limit: executionReceiptLimit }),
      core.listStored("artifacts", { limit: executionReceiptLimit }),
      core.listStored("checkpoints", { limit: executionReceiptLimit * 4 }),
      core.listStored("toolInvocations", { limit: executionReceiptLimit * 8 }),
      core.listStored("verifications", { limit: executionReceiptLimit * 2 }),
      core.listStored("trace", { limit: executionReceiptLimit * 12 }),
      core.listStored("riskVetoes", { limit: riskVetoLimit }),
    ]);
    if ([missions, evidenceRows, invocationRows, runRows, artifactRows, checkpointRows, toolRows, verificationRows, traceRows, riskVetoRows]
      .some((rows) => !Array.isArray(rows))) {
      throw new Error("Browser Agent OS returned an invalid source read for execution receipt projection.");
    }

    // Any source list that reaches its read ceiling may hide a newer run,
    // verification, artifact or veto. Mark the receipt projection partial rather
    // than allowing an older successful record to stand in for an unseen latest one.
    const executionReceiptSourceReadTruncated = runRows.length >= executionReceiptLimit
      || artifactRows.length >= executionReceiptLimit
      || checkpointRows.length >= executionReceiptLimit * 4
      || toolRows.length >= executionReceiptLimit * 8
      || verificationRows.length >= executionReceiptLimit * 2
      || traceRows.length >= executionReceiptLimit * 12
      || invocationRows.length >= modelInvocationLimit
      || evidenceRows.length >= evidenceLimit;

    const financeMissions = missions.filter((mission) =>
      isPlainObject(mission) && mission.scope === "finance_only" && typeof mission.missionId === "string"
    );
    const missionIds = new Set(financeMissions.map((mission) => mission.missionId));
    const allTasks = financeMissions.flatMap((mission) =>
      Array.isArray(mission.tasks) ? mission.tasks : []
    );
    const sourceTasks = new Map(allTasks.filter(isPlainObject).map((task) => [String(task.taskId), task]));
    const taskRows = allTasks.slice(0, taskLimit);

    const tasks = await projectRows(taskRows, "taskId", (row) => projectTask(row, missionIds));
    const evidence = await projectRows(
      evidenceRows.filter((row) => isPlainObject(row) && missionIds.has(String(row.missionId))),
      "factId",
      (row) => projectEvidence(row, sourceTasks, missionIds),
    );
    const scopedInvocations = invocationRows.filter((row) =>
      isPlainObject(row) && missionIds.has(String(row.missionId))
    );
    const modelInvocations = await projectRows(
      scopedInvocations,
      "runId",
      (row) => projectModelInvocation(row, sourceTasks, missionIds),
    );
    const scopedRuns = runRows.filter((run) => isPlainObject(run)
      && missionIds.has(String(run.missionId)) && run.status !== "running");
    const executionReceipts = await projectRows(
      scopedRuns.slice(0, executionReceiptLimit),
      "runId",
      (run) => {
        const task = sourceTasks.get(String(run.taskId));
        if (!task) fail("unresolved_task_correlation", "Source run has no task in the finance-only mission ledger.");
        return projectExecutionReceipt(
          run, task,
          traceRows.filter((item) => item.missionId === run.missionId),
          artifactRows, checkpointRows, toolRows, verificationRows, invocationRows, evidenceRows,
        );
      },
    );

    const clockValue = now();
    const clock = clockValue instanceof Date ? clockValue : new Date(clockValue);
    if (!Number.isFinite(clock.getTime())) throw new Error("Browser Agent OS projection clock returned an invalid date.");
    const generatedAt = clock.toISOString();

    const dateOnlySourceFieldsPresent = evidenceRows.some((row) =>
      isPlainObject(row) &&
      ((typeof row.publicationDate === "string" && row.publicationDate.trim() && !sourceTimestamp(row.publicationDate))
        || (typeof row.eventDate === "string" && row.eventDate.trim() && !sourceTimestamp(row.eventDate)))
    );

    return Object.freeze({
      projectionVersion: BROWSER_AGENT_OS_HANDOFF_PROJECTION_VERSION,
      sourceRuntime: SOURCE_RUNTIME,
      generatedAt,
      readOnly: true,
      tasks: tasks.projected,
      evidence: evidence.projected,
      modelInvocations: modelInvocations.projected,
      executionReceipts: executionReceipts.projected,
      riskVetoes: riskVetoRows
        .filter((row) => isPlainObject(row) && missionIds.has(String(row.missionId)))
        .map((row) => ({
          vetoId: requiredText(row.vetoId, "risk veto ID"),
          missionRef: { runtime: SOURCE_RUNTIME, kind: "mission", id: requiredText(row.missionId, "risk veto mission ID") },
          taskId: typeof row.taskId === "string" && row.taskId.trim() ? row.taskId.trim() : null,
          issuedByAgentId: requiredText(row.issuedByAgentId, "risk veto issuer"),
          critical: row.critical === true,
          status: requiredText(row.status, "risk veto status"),
          createdAt: requiredText(row.createdAt, "risk veto timestamp"),
        })),
      skipped: Object.freeze({
        tasks: tasks.skipped,
        evidence: evidence.skipped,
        modelInvocations: modelInvocations.skipped,
        executionReceipts: executionReceipts.skipped,
        riskVetoes: [],
      }),
      summary: Object.freeze({
        missions: Object.freeze({
          sourceRows: missions.length,
          projected: financeMissions.length,
          skipped: missions.length - financeMissions.length,
        }),
        tasks: Object.freeze({
          sourceRows: allTasks.length,
          examinedRows: taskRows.length,
          projected: tasks.projected.length,
          skipped: tasks.skipped.length,
          omittedByLimit: Math.max(0, allTasks.length - taskRows.length),
        }),
        evidence: Object.freeze({
          sourceRows: evidenceRows.length,
          examinedRows: evidenceRows.filter((row) => isPlainObject(row) && missionIds.has(String(row.missionId))).length,
          projected: evidence.projected.length,
          skipped: evidence.skipped.length,
        }),
        modelInvocations: Object.freeze({
          sourceRows: scopedInvocations.length,
          examinedRows: scopedInvocations.length,
          projected: modelInvocations.projected.length,
          skipped: modelInvocations.skipped.length,
        }),
        executionReceipts: Object.freeze({
          sourceRows: scopedRuns.length,
          examinedRows: Math.min(scopedRuns.length, executionReceiptLimit),
          projected: executionReceipts.projected.length,
          skipped: executionReceipts.skipped.length,
          omittedByLimit: Math.max(
            0,
            scopedRuns.length - executionReceiptLimit,
            executionReceiptSourceReadTruncated ? 1 : 0,
          ),
        }),
        riskVetoes: Object.freeze({
          sourceRows: riskVetoRows.filter((row) => isPlainObject(row) && missionIds.has(String(row.missionId))).length,
          projected: riskVetoRows.filter((row) => isPlainObject(row) && missionIds.has(String(row.missionId))).length,
          skipped: [],
          omittedByLimit: riskVetoRows.length >= riskVetoLimit ? 1 : 0,
        }),
      }),
      metadataCoverage: Object.freeze({
        taskApproval: "not_recorded_by_browser_agent_os",
        taskVersionAndEventSequence: "not_recorded_by_browser_agent_os",
        taskInput: "sha256_only",
        evidenceVerification: "always_unverified_until_fact_level_audit_is_recorded",
        evidencePublicationAndEventDates: dateOnlySourceFieldsPresent
          ? "date_only_source_values_omitted_until_shared_contract_supports_day_precision"
          : "projected_only_when_timezone_qualified_timestamps_are_stored",
        modelInvocations: "source_native_browser_local_model_calls_hashes_and_metadata_only",
        executionReceipts: "read_only_from_source_run_artifact_checkpoint_tool_evidence_and_risk_verification_records",
      }),
    });
  }

  return Object.freeze({ project });
}
