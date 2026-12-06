import {
  createTaskHandoffEnvelope,
  createEvidenceHandoffEnvelope,
} from "../../shared/agent-handoff-contract.mjs";

export const BROWSER_AGENT_OS_HANDOFF_PROJECTION_VERSION = 1;
export const BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID =
  "browser-agent-os_task-input_bounded-json-object_16kb_v1";

const SOURCE_RUNTIME = "browser-agent-os";
const MAX_MISSIONS = 200;
const MAX_TASKS = 1_000;
const MAX_EVIDENCE = 500;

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

/**
 * Projects Browser Agent OS IndexedDB records into metadata-only shared handoffs.
 * The runtime's local IndexedDB records remain authoritative; this adapter performs
 * read calls only and never reads private memories or workspace stores.
 */
export function createBrowserAgentOSHandoffProjection(options = {}) {
  const core = options.core;
  if (!core || typeof core.listMissions !== "function" || typeof core.listStored !== "function") {
    throw new Error("Browser Agent OS projection requires mission and read-only stored-record adapters.");
  }
  const now = options.now ?? (() => new Date());
  if (typeof now !== "function") throw new Error("Browser Agent OS projection clock must be a function.");

  async function project(input = {}) {
    const missionLimit = boundedLimit(input.missionLimit, 80, MAX_MISSIONS);
    const taskLimit = boundedLimit(input.taskLimit, 250, MAX_TASKS);
    const evidenceLimit = boundedLimit(input.evidenceLimit, 100, MAX_EVIDENCE);

    const [missions, evidenceRows] = await Promise.all([
      core.listMissions(missionLimit),
      core.listStored("evidence", { limit: evidenceLimit }),
    ]);
    if (!Array.isArray(missions) || !Array.isArray(evidenceRows)) {
      throw new Error("Browser Agent OS returned an invalid mission or evidence list.");
    }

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
      modelInvocations: Object.freeze([]),
      skipped: Object.freeze({
        tasks: tasks.skipped,
        evidence: evidence.skipped,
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
          sourceRows: 0,
          projected: 0,
          skipped: 0,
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
        modelInvocations: "no_model_invocation_writer_found_in_current_browser_runtime; tool_invocations_are_not_model_invocations",
      }),
    });
  }

  return Object.freeze({ project });
}
