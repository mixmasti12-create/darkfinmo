const SOURCE_RUNTIME = "browser-agent-os";
const TASK_INPUT_CONTRACT_ID = "browser-agent-os.task-input-json.v1";
const MODEL_INPUT_CONTRACT_ID = "browser-agent-os.model-invocation.v1";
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
});

const SENSITIVE_QUERY_PARAMETER = /(?:token|secret|password|credential|authorization|api[_-]?key|signature|^sig$)/i;
const SENSITIVE_SOURCE_TEXT = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|(?:[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,})/i;

function boundedLimit(value, fallback, maximum) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? Math.max(1, Math.min(maximum, number)) : fallback;
}

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    const error = new TypeError(field + " is missing from the source record.");
    error.code = "missing_source_metadata";
    throw error;
  }
  return value.trim();
}

function safePublicSourceUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048 || SENSITIVE_SOURCE_TEXT.test(raw)) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  if ([...url.searchParams.keys()].some(key => SENSITIVE_QUERY_PARAMETER.test(key))) return null;
  return url.toString();
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256Json(value, maxBytes) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const encoded = stableJson(value);
  const bytes = new TextEncoder().encode(encoded);
  if (bytes.byteLength > maxBytes || !globalThis.crypto?.subtle) return undefined;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function dateTimeUtc(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function reference(kind, id) {
  return { runtime: SOURCE_RUNTIME, kind, id: requiredText(id, kind + " ID") };
}

function projectTask(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw Object.assign(new TypeError("Task record is invalid."), { code: "invalid_source_record" });
  }
  const status = requiredText(row.status, "task status");
  const handoffState = TASK_HANDOFF_STATES[status];
  if (!handoffState) throw Object.assign(new TypeError("Task status is unsupported."), { code: "unsupported_source_status" });
  const taskId = requiredText(row.taskId, "taskId");
  const agentId = requiredText(row.agentId, "agentId");
  const requesterAgentId = requiredText(row.requestedByAgentId, "requestedByAgentId");
  const missionId = requiredText(row.missionId, "missionId");
  const taskType = requiredText(row.taskType, "taskType");
  const createdAt = requiredText(row.createdAt, "createdAt");
  const updatedAt = requiredText(row.updatedAt, "updatedAt");
  return {
    sourceRuntime: SOURCE_RUNTIME,
    taskRef: reference("task", taskId),
    missionRef: reference("mission", missionId),
    requesterType: "agent",
    requesterAgentId,
    assignedAgentIds: [agentId],
    taskType,
    inputContractId: TASK_INPUT_CONTRACT_ID,
    status,
    handoffState,
    approvalGate: "not_recorded",
    approvalState: "unknown",
    executionPolicy: "manual_only",
    createdAt,
    updatedAt,
    ...(typeof row.parentTaskId === "string" && row.parentTaskId.trim()
      ? { parentTaskRef: reference("task", row.parentTaskId) }
      : {}),
  };
}

function projectEvidence(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw Object.assign(new TypeError("Evidence record is invalid."), { code: "invalid_source_record" });
  }
  const factId = requiredText(row.factId, "factId");
  const retrievedAtUtc = dateTimeUtc(row.retrievedAtUtc);
  if (!retrievedAtUtc) throw Object.assign(new TypeError("Evidence retrieval timestamp is missing or invalid."), { code: "invalid_source_metadata" });
  const ttlSeconds = Number(row.ttlSeconds);
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 31_536_000) {
    throw Object.assign(new TypeError("Evidence TTL is missing or invalid."), { code: "invalid_source_metadata" });
  }
  const expiresAtUtc = dateTimeUtc(row.freshness?.expiresAt)
    ?? new Date(Date.parse(retrievedAtUtc) + ttlSeconds * 1000).toISOString();
  const sourceUrl = safePublicSourceUrl(row.sourceLocation);
  const freshness = ["fresh", "stale"].includes(row.freshness?.status) ? row.freshness.status : "unknown";
  const ownerAgentId = requiredText(row.agentId, "evidence agentId");
  const envelope = {
    sourceRuntime: SOURCE_RUNTIME,
    evidenceRef: reference("evidence", factId),
    sourceRef: sourceUrl
      ? { kind: "public_url", value: sourceUrl }
      : { kind: "internal_record", value: SOURCE_RUNTIME + ":evidence:" + factId },
    ownerAgentId,
    evidenceType: "browser_agent_os_research_lead",
    domain: typeof row.domain === "string" ? row.domain.slice(0, 80) : "unknown",
    retrievedAtUtc,
    ttlSeconds,
    expiresAtUtc,
    contentHash: requiredText(row.contentSha256, "contentSha256"),
    freshness,
    // Browser evidence rows are unverified leads. Metadata checks do not prove claims.
    verificationState: "unverified",
  };
  if (typeof row.taskId === "string" && row.taskId) envelope.taskRef = reference("task", row.taskId);
  if (typeof row.missionId === "string" && row.missionId) envelope.missionRef = reference("mission", row.missionId);
  if (typeof row.sourceName === "string" && row.sourceName.trim()) envelope.publisher = row.sourceName.trim().slice(0, 180);
  const publishedAtUtc = dateTimeUtc(row.publicationDate);
  const eventAtUtc = dateTimeUtc(row.eventDate);
  if (publishedAtUtc) envelope.publishedAtUtc = publishedAtUtc;
  if (eventAtUtc) envelope.eventAtUtc = eventAtUtc;
  return envelope;
}

function safeReason(error) {
  return typeof error?.code === "string" ? error.code : "contract_validation_failed";
}

function projectRows(rows, idField, project) {
  const projected = [];
  const skipped = [];
  for (const row of rows) {
    try {
      projected.push(project(row));
    } catch (error) {
      skipped.push(Object.freeze({
        sourceRef: row && typeof row[idField] === "string" ? row[idField] : null,
        reasonCode: safeReason(error),
      }));
    }
  }
  return { projected: Object.freeze(projected), skipped: Object.freeze(skipped) };
}

/**
 * Projects browser-local task and evidence records into shared metadata-only
 * contracts. The IndexedDB task/evidence stores remain authoritative.
 *
 * The Browser Agent OS currently has an invocation store but no persisted
 * model-invocation writer. Consequently this adapter deliberately reports no
 * model invocations rather than treating tool invocations as model calls.
 */
export function createBrowserAgentOSHandoffProjection(options = {}) {
  const core = options.core;
  if (!core || typeof core.listMissions !== "function" || typeof core.listStored !== "function") {
    throw new TypeError("Browser Agent OS handoff projection requires mission and evidence read methods.");
  }
  const now = options.now ?? (() => new Date());
  if (typeof now !== "function") throw new TypeError("Projection clock must be a function.");

  async function project(input = {}) {
    const missionLimit = boundedLimit(input.missionLimit, 50, 100);
    const taskLimit = boundedLimit(input.taskLimit, 250, 500);
    const evidenceLimit = boundedLimit(input.evidenceLimit, 100, 200);
    const missions = await core.listMissions(missionLimit);
    if (!Array.isArray(missions)) throw new TypeError("Browser Agent OS returned an invalid mission list.");
    const allTasks = missions.flatMap(mission => Array.isArray(mission?.tasks) ? mission.tasks : []);
    const taskRows = allTasks.slice(0, taskLimit);
    const evidenceRows = await core.listStored("evidence", { limit: evidenceLimit });
    if (!Array.isArray(evidenceRows)) throw new TypeError("Browser Agent OS returned an invalid evidence list.");

    const taskResults = [];
    const taskSkipped = [];
    for (const row of taskRows) {
      try {
        const envelope = projectTask(row);
        const inputHash = await sha256Json(row.input ?? {}, 16_000);
        if (inputHash) envelope.inputHash = inputHash;
        taskResults.push(envelope);
      } catch (error) {
        taskSkipped.push(Object.freeze({
          sourceRef: row && typeof row.taskId === "string" ? row.taskId : null,
          reasonCode: safeReason(error),
        }));
      }
    }
    const evidence = projectRows(evidenceRows, "factId", projectEvidence);
    const clockValue = now();
    const generatedAt = (clockValue instanceof Date ? clockValue : new Date(clockValue)).toISOString();
    return Object.freeze({
      projectionVersion: 1,
      sourceRuntime: SOURCE_RUNTIME,
      generatedAt,
      readOnly: true,
      tasks: Object.freeze(taskResults),
      evidence: evidence.projected,
      modelInvocations: Object.freeze([]),
      skipped: Object.freeze({ tasks: Object.freeze(taskSkipped), evidence: evidence.skipped, modelInvocations: Object.freeze([]) }),
      summary: Object.freeze({
        tasks: Object.freeze({ sourceRows: allTasks.length, examinedRows: taskRows.length, projected: taskResults.length, skipped: taskSkipped.length, omittedByLimit: Math.max(0, allTasks.length - taskRows.length) }),
        evidence: Object.freeze({ sourceRows: evidenceRows.length, projected: evidence.projected.length, skipped: evidence.skipped.length }),
        modelInvocations: Object.freeze({ sourceRows: 0, projected: 0, skipped: 0 }),
      }),
      metadataCoverage: Object.freeze({
        taskApproval: "not_recorded_by_source_runtime",
        taskInput: "sha256_only",
        evidenceVerification: "unverified_search_or_news_lead",
        modelInvocations: "no_persisted_browser_model_invocation_writer",
      }),
    });
  }

  return Object.freeze({ project });
}
