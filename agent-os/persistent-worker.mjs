import { createHash } from "node:crypto";
import { calculateDeterministicFinance, retrieveOfficialFinanceSource, validateOfficialFinanceSourceUrl } from "./tool-adapters.mjs";
import { buildEvidenceReview } from "./evidence-review.mjs";

const WORKER_BUILD = "darkfinmo-agent-os-worker/0.1.0";
const MAX_RESULT_BYTES = 32 * 1024;
// Stay below the worker's minimum 30-second lease, leaving time for safe failure recording.
const MAX_TASK_EXECUTION_MS = 20_000;
const IDENTITY_SQL = `
/*agent_os_worker_identity*/
SELECT
  current_user AS effective_role,
  session_user AS login_role,
  r.rolcanlogin AS login_can_login,
  r.rolsuper AS login_is_superuser,
  r.rolbypassrls AS login_bypasses_rls,
  r.rolcreatedb AS login_can_create_db,
  r.rolcreaterole AS login_can_create_role,
  effective_role.rolcanlogin AS effective_can_login,
  effective_role.rolsuper AS effective_is_superuser,
  effective_role.rolbypassrls AS effective_bypasses_rls,
  effective_role.rolcreatedb AS effective_can_create_db,
  effective_role.rolcreaterole AS effective_can_create_role,
  pg_has_role(session_user, 'agent_os_worker', 'MEMBER') AS worker_member,
  pg_has_role(session_user, 'agent_os_execution_owner', 'MEMBER') AS owner_member,
  pg_has_role(session_user, 'neondb_owner', 'MEMBER') AS database_owner_member,
  has_schema_privilege(session_user, 'public', 'CREATE') AS public_schema_create,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'SELECT') AS queue_select,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'UPDATE') AS queue_update,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'DELETE') AS queue_delete,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'INSERT') AS queue_insert,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'TRUNCATE') AS queue_truncate,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'REFERENCES') AS queue_references,
  has_table_privilege(session_user, 'public.agent_os_job_queue', 'TRIGGER') AS queue_trigger,
  has_table_privilege(session_user, 'public.agent_os_job_events', 'SELECT') AS events_select,
  has_table_privilege(session_user, 'public.agent_os_job_events', 'INSERT') AS events_insert,
  has_table_privilege(session_user, 'public.agent_os_job_events', 'UPDATE') AS events_update,
  has_table_privilege(session_user, 'public.agent_os_job_events', 'DELETE') AS events_delete,
  has_table_privilege(session_user, 'public.agent_os_job_events', 'TRUNCATE') AS events_truncate,
  has_table_privilege(session_user, 'public.agent_os_job_execution_consent_events', 'SELECT') AS consent_select,
  has_table_privilege(session_user, 'public.agent_os_job_execution_consent_events', 'INSERT') AS consent_insert,
  has_table_privilege(session_user, 'public.agent_os_job_execution_consent_events', 'UPDATE') AS consent_update,
  has_table_privilege(session_user, 'public.agent_os_job_execution_consent_events', 'DELETE') AS consent_delete,
  has_table_privilege(session_user, 'public.agent_os_worker_slots', 'SELECT') AS slots_select,
  has_table_privilege(session_user, 'public.agent_os_worker_slots', 'UPDATE') AS slots_update,
  COALESCE(has_table_privilege(session_user, to_regclass('public.agent_os_cloud_snapshots'), 'SELECT'), false) AS snapshots_select,
  has_table_privilege(session_user, 'public.auth_user_context', 'SELECT') AS auth_context_select,
  has_table_privilege(session_user, 'public.user_profiles', 'SELECT') AS profiles_select,
  has_table_privilege(session_user, 'public.user_watchlist_items', 'SELECT') AS watchlist_select,
  has_table_privilege(session_user, 'public.workspace_records', 'SELECT') AS workspace_records_select,
  has_table_privilege(session_user, 'public.research_evidence', 'SELECT') AS research_evidence_select,
  has_table_privilege(session_user, 'public.forecast_snapshots', 'SELECT') AS forecast_snapshots_select,
  has_table_privilege(session_user, 'public.forecast_outcomes', 'SELECT') AS forecast_outcomes_select,
  has_table_privilege(session_user, 'public.paper_accounts', 'SELECT') AS paper_accounts_select,
  has_table_privilege(session_user, 'public.paper_orders', 'SELECT') AS paper_orders_select,
  has_table_privilege(session_user, 'public.trading_alerts', 'SELECT') AS trading_alerts_select,
  has_table_privilege(session_user, 'public.trading_paper_accounts', 'SELECT') AS trading_paper_accounts_select,
  has_table_privilege(session_user, 'public.trading_paper_orders', 'SELECT') AS trading_paper_orders_select,
  has_table_privilege(session_user, 'public.trading_research_evidence', 'SELECT') AS trading_research_evidence_select,
  has_table_privilege(session_user, 'public.trading_strategy_runs', 'SELECT') AS trading_strategy_runs_select
FROM pg_roles r
JOIN pg_roles effective_role ON effective_role.rolname = current_user
WHERE r.rolname = session_user
`;

const FORBIDDEN_SESSION_PRIVILEGES = [
  "login_is_superuser",
  "login_bypasses_rls",
  "login_can_create_db",
  "login_can_create_role",
  "effective_can_login",
  "effective_is_superuser",
  "effective_bypasses_rls",
  "effective_can_create_db",
  "effective_can_create_role",
  "owner_member",
  "database_owner_member",
  "public_schema_create",
  "queue_select",
  "queue_update",
  "queue_delete",
  "queue_insert",
  "queue_truncate",
  "queue_references",
  "queue_trigger",
  "events_select",
  "events_insert",
  "events_update",
  "events_delete",
  "events_truncate",
  "consent_select",
  "consent_insert",
  "consent_update",
  "consent_delete",
  "slots_select",
  "slots_update",
  "snapshots_select",
  "auth_context_select",
  "profiles_select",
  "watchlist_select",
  "workspace_records_select",
  "research_evidence_select",
  "forecast_snapshots_select",
  "forecast_outcomes_select",
  "paper_accounts_select",
  "paper_orders_select",
  "trading_alerts_select",
  "trading_paper_accounts_select",
  "trading_paper_orders_select",
  "trading_research_evidence_select",
  "trading_strategy_runs_select",
];

function latestCompletedCheckpoint(context, stepId) {
  const rows = Array.isArray(context?.previousCheckpoints) ? context.previousCheckpoints : [];
  let latest = null;
  for (const row of rows) {
    if (row?.step_id === stepId) latest = row;
  }
  if (!latest || latest.phase !== "completed") return null;
  const state = latest.state_json && typeof latest.state_json === "object"
    ? latest.state_json
    : null;
  return state?.resumable === true ? state : null;
}


function isValidResearchSourceCheckpoint(checkpoint, sourceUrl, query) {
  if (!checkpoint || checkpoint.sourceUrl !== sourceUrl || !checkpoint.source || typeof checkpoint.source !== "object") return false;
  const source = checkpoint.source;
  if (source.url !== sourceUrl || source.query !== query
    || typeof source.text !== "string" || source.text.length > 16_000
    || typeof source.title !== "string" || !source.title.trim() || source.title.length > 240
    || typeof source.contentType !== "string" || !source.contentType.trim() || source.contentType.length > 160
    || typeof source.retrievedAt !== "string" || !Number.isFinite(Date.parse(source.retrievedAt))
    || typeof source.sourceSha256 !== "string" || !/^[0-9a-f]{64}$/.test(source.sourceSha256)) return false;
  const actualHash = createHash("sha256").update(source.text, "utf8").digest("hex");
  return actualHash === source.sourceSha256;
}

function sourceCheckpointState(source) {
  const snapshot = {
    query: source.query,
    url: source.url,
    contentType: source.contentType,
    title: source.title,
    retrievedAt: source.retrievedAt,
    publicationDate: source.publicationDate ?? null,
    publicationDateStatus: source.publicationDateStatus ?? "not_extracted",
    publicationDateSource: source.publicationDateSource ?? null,
    text: source.text,
    sourceSha256: source.sourceSha256,
  };
  const candidate = { sourceUrl: source.url, resumable: true, source: snapshot };
  if (Buffer.byteLength(JSON.stringify(candidate), "utf8") <= 7600) return candidate;
  return {
    sourceUrl: source.url,
    resumable: false,
    sourceSha256: source.sourceSha256,
    extractedTextChars: source.text.length,
  };
}

async function collectResearchSource(job, query, sourceUrl, index, fetchImpl, context) {
  const stepId = "research.source." + String(index + 1);
  const prior = latestCompletedCheckpoint(context, stepId);
  if (isValidResearchSourceCheckpoint(prior, sourceUrl, query)) {
    return { ...prior.source };
  }

  if (typeof context?.checkpoint === "function") {
    await context.checkpoint(stepId, "started", 0, { sourceUrl, resumable: false });
  }
  const source = await retrieveOfficialFinanceSource({
    objective: job.objective,
    query,
    sourceUrl,
  }, { fetchImpl, signal: context?.signal });
  if (typeof context?.checkpoint === "function") {
    try {
      await context.checkpoint(stepId, "completed", 100, sourceCheckpointState(source));
    } catch (error) {
      if (error?.code !== "22023" && error?.code !== "output_invalid") throw error;
      await context.checkpoint(stepId, "completed", 100, {
        sourceUrl: source.url,
        resumable: false,
        sourceSha256: source.sourceSha256,
        extractedTextChars: source.text.length,
      });
    }
  }
  return source;
}

async function executeOfficialFinanceResearch(job, now, fetchImpl, context = {}) {
  if (job.requested_agent_id !== "data-scout" || job.provider_class !== "public_sources_only") {
    throw makeError("source_rejected", "Official-source research requires Data Scout and the public_sources_only permission.");
  }
  if (!job.input_json || typeof job.input_json !== "object" || Array.isArray(job.input_json)) {
    throw makeError("output_invalid", "Research input must be a JSON object.");
  }

  const input = job.input_json;
  const objective = job.objective;
  const query = input.query ?? objective;
  const hasSingleUrl = Object.hasOwn(input, "sourceUrl");
  const hasUrlBundle = Object.hasOwn(input, "sourceUrls");

  if (hasSingleUrl && hasUrlBundle) {
    throw makeError("source_rejected", "Provide sourceUrl or sourceUrls, not both.");
  }

  if (hasUrlBundle) {
    if (!Array.isArray(input.sourceUrls) || input.sourceUrls.length < 2 || input.sourceUrls.length > 3) {
      throw makeError("source_rejected", "A source bundle must contain two or three official source URLs.");
    }

    // Validate the entire bundle before starting any network request.
    const validatedUrls = input.sourceUrls.map(validateOfficialFinanceSourceUrl);
    const hosts = validatedUrls.map(value => new URL(value).hostname);
    if (new Set(hosts).size !== hosts.length) {
      throw makeError("source_rejected", "A source bundle must use distinct official source hosts.");
    }

    const sources = await Promise.all(validatedUrls.map((sourceUrl, index) =>
      collectResearchSource(job, query, sourceUrl, index, fetchImpl, context)
    ));

    const sourceRecords = sources.map(source => ({
      url: source.url,
      contentType: source.contentType,
      title: source.title,
      retrievedAt: source.retrievedAt,
      publicationDate: source.publicationDate ?? null,
      publicationDateStatus: source.publicationDateStatus ?? "not_extracted",
      publicationDateSource: source.publicationDateSource ?? null,
      // The digest below covers the full extracted text, not just this bounded excerpt.
      text: source.text.slice(0, 6000),
      extractedTextChars: source.text.length,
      textTruncated: source.text.length > 6000,
      sha256: source.sourceSha256,
    }));
    const evidenceReview = buildEvidenceReview(sources.map(source => ({
      url: source.url,
      title: source.title,
      text: source.text,
      retrievedAt: source.retrievedAt,
      publicationDate: source.publicationDate ?? null,
    })));

    return {
      schemaVersion: 2,
      taskType: job.task_type,
      requestedAgentId: job.requested_agent_id,
      executionMode: "public_sources_only",
      providerClass: job.provider_class,
      researchedAt: now().toISOString(),
      query: sources[0].query,
      sourceCount: sourceRecords.length,
      sources: sourceRecords,
      evidenceReview,
      reviewStatus: "source_collected_not_ai_summarized",
      provenance: {
        kind: "allowlisted_public_finance_source_bundle",
        sourceCount: sourceRecords.length,
        // The source record already holds the canonical URL. Link provenance by index
        // instead of serializing each potentially long URL a second time.
        sources: sources.map((source, sourceIndex) => ({
          sourceIndex,
          retrievedAt: source.retrievedAt,
          contentSha256: source.sourceSha256,
        })),
        externalModelUsed: false,
      },
      limitations: [
        "This result is bounded source collection and text extraction, not an AI summary or independent factual verification.",
        "Every URL must use HTTPS on the built-in official finance-source allowlist, and bundle entries must use distinct hosts.",
        "At most three sources are collected per task; each saved excerpt is capped at 6,000 characters while its SHA-256 digest covers the complete extracted text.",
        "No price forecast, probability, investment recommendation or trading action is generated.",
      ],
    };
  }

  const sourceUrl = validateOfficialFinanceSourceUrl(input.sourceUrl);
  const source = await collectResearchSource(job, query, sourceUrl, 0, fetchImpl, context);

  return {
    schemaVersion: 1,
    taskType: job.task_type,
    requestedAgentId: job.requested_agent_id,
    executionMode: "public_sources_only",
    providerClass: job.provider_class,
    researchedAt: now().toISOString(),
    query: source.query,
    source: {
      url: source.url,
      contentType: source.contentType,
      title: source.title,
      retrievedAt: source.retrievedAt,
      publicationDate: source.publicationDate ?? null,
      publicationDateStatus: source.publicationDateStatus ?? "not_extracted",
      publicationDateSource: source.publicationDateSource ?? null,
      text: source.text,
      sha256: source.sourceSha256,
    },
    evidenceReview: buildEvidenceReview([{
      url: source.url,
      title: source.title,
      text: source.text,
      retrievedAt: source.retrievedAt,
      publicationDate: source.publicationDate ?? null,
    }]),
    reviewStatus: "source_collected_not_ai_summarized",
    provenance: {
      kind: "allowlisted_public_finance_source",
      sourceUrl: source.url,
      retrievedAt: source.retrievedAt,
      contentSha256: source.sourceSha256,
      externalModelUsed: false,
    },
    limitations: [
      "This result is bounded source collection and text extraction, not an AI summary or independent factual verification.",
      "The source URL must use HTTPS on the built-in official finance-source allowlist.",
      "No price forecast, probability, investment recommendation or trading action is generated.",
    ],
  };
}

export async function executePersistentAgentOSTask(job, now = () => new Date(), fetchImpl = globalThis.fetch, context = {}) {
  if (job?.task_type === "finance_calculation") return executeDeterministicCalculation(job, now, context);
  if (job?.task_type === "finance_research") return executeOfficialFinanceResearch(job, now, fetchImpl, context);
  throw makeError("source_rejected", "No reviewed background adapter exists for this task type.");
}

function jsonResponse(status, payload) {
  return Response.json(payload, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const WORKER_LOG_FIELDS = new Set([
  "invocationHash", "jobHash", "branchId", "workerBuild", "taskType",
  "attemptCount", "durationMs", "httpStatus", "outcome", "failureCode", "errorCode",
]);
const WORKER_LOG_FAILURE_CODES = new Set([
  "provider_unavailable", "provider_rate_limited", "source_timeout", "source_rejected",
  "output_invalid", "risk_veto", "budget_exhausted", "consent_expired", "lease_expired", "unknown",
]);
const WORKER_LOG_ERROR_CODES = new Set([
  "worker_disabled", "worker_branch_mismatch", "worker_database_credential_missing",
  "worker_database_host_not_pinned", "worker_database_credential_invalid",
  "worker_identity_invalid", "worker_trigger_name_invalid", "worker_lease_config_invalid",
  "unexpected_trigger", "worker_database_role_invalid", "worker_connection_changed",
  "result_digest_unavailable", "unclassified",
]);
const WORKER_LOG_OUTCOMES = new Set([
  "accepted", "blocked", "rejected", "idle", "claimed", "started", "completed",
  "failed", "cancelled", "stopped", "lease_lost", "unavailable",
]);
const WORKER_LOG_EVENTS = new Set([
  "invocation_accepted", "invocation_blocked", "trigger_rejected",
  "worker_identity_verified", "queue_idle", "job_start_rejected", "job_started",
  "job_stopped", "job_lease_lost", "job_failed", "job_completion_rejected",
  "job_completed", "worker_error", "worker_role_reset_failed",
]);

function hashForWorkerLog(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 256) return undefined;
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function emitWorkerLog(logger, event, fields = {}) {
  if (!logger || !WORKER_LOG_EVENTS.has(event)) return;
  const safeFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!WORKER_LOG_FIELDS.has(key) || value === undefined || value === null) continue;
    if (["durationMs", "attemptCount", "httpStatus"].includes(key)) {
      if (Number.isSafeInteger(value) && value >= 0) safeFields[key] = value;
      continue;
    }
    if (key === "invocationHash" || key === "jobHash") {
      if (typeof value === "string" && /^[0-9a-f]{16}$/.test(value)) safeFields[key] = value;
      continue;
    }
    if (key === "branchId") {
      if (typeof value === "string" && /^br-[a-z0-9-]{1,60}$/.test(value)) safeFields[key] = value;
      continue;
    }
    if (key === "workerBuild") {
      if (value === WORKER_BUILD) safeFields[key] = value;
      continue;
    }
    if (key === "taskType") {
      if (value === "finance_calculation" || value === "finance_research") safeFields[key] = value;
      continue;
    }
    if (key === "outcome") {
      if (WORKER_LOG_OUTCOMES.has(value)) safeFields[key] = value;
      continue;
    }
    if (key === "failureCode") {
      if (WORKER_LOG_FAILURE_CODES.has(value)) safeFields[key] = value;
      continue;
    }
    if (key === "errorCode" && WORKER_LOG_ERROR_CODES.has(value)) safeFields[key] = value;
  }

  try {
    const line = JSON.stringify({
      schemaVersion: 1,
      component: "darkfinmo.agent-os.worker",
      event,
      timestamp: new Date().toISOString(),
      ...safeFields,
    });
    const sink = typeof logger === "function" ? logger : logger.info;
    if (typeof sink === "function") sink.call(logger, line);
  } catch {
    // Observability must never change queue, lease or task decisions.
  }
}

function safeWorkerErrorCode(error) {
  return WORKER_LOG_ERROR_CODES.has(error?.code) ? error.code : "unclassified";
}

function readWorkerConfig(env) {
  if (env.AGENT_OS_WORKER_ENABLED !== "true") {
    return { ok: false, status: 503, code: "worker_disabled" };
  }

  const branchId = String(env.NEON_BRANCH_ID ?? "").trim();
  const expectedBranchId = String(env.AGENT_OS_EXPECTED_BRANCH_ID ?? "").trim();
  if (!branchId || !expectedBranchId || branchId !== expectedBranchId) {
    return { ok: false, status: 503, code: "worker_branch_mismatch" };
  }

  const connectionString = String(env.AGENT_OS_WORKER_DATABASE_URL ?? "").trim();
  if (!connectionString || connectionString === env.DATABASE_URL) {
    return { ok: false, status: 503, code: "worker_database_credential_missing" };
  }
  const expectedDatabaseHost = String(env.AGENT_OS_EXPECTED_DATABASE_HOST ?? "").trim().toLowerCase();
  if (!expectedDatabaseHost) {
    return { ok: false, status: 503, code: "worker_database_host_not_pinned" };
  }

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    return { ok: false, status: 503, code: "worker_database_credential_invalid" };
  }

  let username;
  try {
    username = decodeURIComponent(url.username || "").toLowerCase();
  } catch {
    return { ok: false, status: 503, code: "worker_database_credential_invalid" };
  }
  const sslMode = String(url.searchParams.get("sslmode") ?? "").toLowerCase();
  if (
    !["postgres:", "postgresql:"].includes(url.protocol)
    || !url.hostname.toLowerCase().endsWith(".neon.tech")
    || !username
    || !url.password
    || url.hostname.toLowerCase() !== expectedDatabaseHost
    || ["neondb_owner", "agent_os_worker", "agent_os_execution_owner"].includes(username)
    || !["require", "verify-full"].includes(sslMode)
  ) {
    return { ok: false, status: 503, code: "worker_database_credential_invalid" };
  }

  const workerId = String(env.AGENT_OS_WORKER_ID ?? `neon-function:${branchId}`).trim();
  if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(workerId)) {
    return { ok: false, status: 503, code: "worker_identity_invalid" };
  }

  const expectedTriggerName = String(env.AGENT_OS_EXPECTED_TRIGGER_NAME ?? "agent-os-worker").trim();
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(expectedTriggerName)) {
    return { ok: false, status: 503, code: "worker_trigger_name_invalid" };
  }

  const rawLeaseSeconds = env.AGENT_OS_WORKER_LEASE_SECONDS ?? "120";
  const leaseSeconds = Number(rawLeaseSeconds);
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 300) {
    return { ok: false, status: 503, code: "worker_lease_config_invalid" };
  }

  return {
    ok: true,
    branchId,
    workerId,
    expectedTriggerName,
    leaseSeconds,
    connectionString,
    workerBuild: WORKER_BUILD,
  };
}

function assertWorkerIdentity(row) {
  if (
    !row
    || row.effective_role !== "agent_os_worker"
    || !row.login_role
    || row.login_role === "neondb_owner"
    || row.login_role === "agent_os_execution_owner"
    || row.login_role === "agent_os_worker"
    || row.login_can_login !== true
    || row.worker_member !== true
    || FORBIDDEN_SESSION_PRIVILEGES.some(field => row[field] !== false)
  ) {
    throw makeError("worker_database_role_invalid", "The database connection is not a restricted Agent OS worker identity.");
  }
}

function taskFailureCode(error) {
  if (error?.code === "budget_exhausted") return "budget_exhausted";
  if (error?.code === "provider_unavailable") return "provider_unavailable";
  if (error?.code === "provider_rate_limited") return "provider_rate_limited";
  if (error?.code === "source_timeout") return "source_timeout";
  if (typeof error?.code === "string" && error.code.startsWith("source_")) return "source_rejected";
  return "output_invalid";
}

function executeDeterministicCalculation(job, now, context = {}) {
  if (job.task_type !== "finance_calculation") {
    throw makeError("source_rejected", "No reviewed background adapter exists for this task type.");
  }
  if (job.requested_agent_id !== "quant-strategist" || job.provider_class !== "deterministic_only") {
    throw makeError("source_rejected", "This task does not match the deterministic Quant Strategist permission.");
  }
  if (!job.input_json || typeof job.input_json !== "object" || Array.isArray(job.input_json)) {
    throw makeError("output_invalid", "The calculation input must be a JSON object.");
  }

  const prior = latestCompletedCheckpoint(context, "finance.calculation");
  if (prior?.artifact) return prior.artifact;

  if (typeof context?.checkpoint === "function") {
    return Promise.resolve(context.checkpoint("finance.calculation", "started", 10, {
      resumable: false,
      operation: String(job.input_json.operation ?? "unknown").slice(0,40),
    })).then(async () => {
      const calculation = calculateDeterministicFinance(job.input_json);
      const artifact = {
        schemaVersion: 1,
        taskType: job.task_type,
        requestedAgentId: job.requested_agent_id,
        executionMode: "deterministic_only",
        providerClass: job.provider_class,
        calculatedAt: now().toISOString(),
        provenance: {
          kind: "user_supplied_parameters",
          externalSources: [],
          note: "Arithmetic derived only from the values supplied with this task.",
        },
        calculation,
      };
      await context.checkpoint("finance.calculation", "completed", 100, {
        resumable: true,
        artifact,
      });
      return artifact;
    });
  }

  const calculation = calculateDeterministicFinance(job.input_json);
  return {
    schemaVersion: 1,
    taskType: job.task_type,
    requestedAgentId: job.requested_agent_id,
    executionMode: "deterministic_only",
    providerClass: job.provider_class,
    calculatedAt: now().toISOString(),
    provenance: {
      kind: "user_supplied_parameters",
      externalSources: [],
      note: "Arithmetic derived only from the values supplied with this task.",
    },
    calculation,
  };
}

async function queryBoolean(client, sql, values) {
  const result = await client.query(sql, values);
  return result.rows?.[0] ?? {};
}

async function acknowledgeStop(client, job, workerId) {
  const result = await queryBoolean(
    client,
    "SELECT public.acknowledge_agent_os_job_cancel($1, $2, $3) AS acknowledged",
    [job.job_id, workerId, job.lease_token],
  );
  return result.acknowledged === true;
}

export function createPersistentAgentOSWorker({
  parseTriggerDelivery,
  createPool,
  now = () => new Date(),
  executeTask,
  fetchImpl = globalThis.fetch,
  logger = null,
  taskTimeoutMs = MAX_TASK_EXECUTION_MS,
} = {}) {
  if (typeof parseTriggerDelivery !== "function") throw new TypeError("parseTriggerDelivery is required.");
  if (typeof createPool !== "function") throw new TypeError("createPool is required.");
  if (!Number.isInteger(taskTimeoutMs) || taskTimeoutMs < 1 || taskTimeoutMs > MAX_TASK_EXECUTION_MS) {
    throw new TypeError("The worker task execution deadline must be between 1 and 20,000 milliseconds.");
  }

  let pool;
  let poolConnectionString;

  async function getPool(connectionString) {
    if (pool && poolConnectionString !== connectionString) {
      throw makeError("worker_connection_changed", "The worker database URL changed within an active isolate.");
    }
    if (!pool) {
      pool = await createPool(connectionString);
      poolConnectionString = connectionString;
    }
    return pool;
  }

  return async function handle(request, env = process.env) {
    const requestStartedAt = Date.now();
    let invocationHash;
    let jobHash;
    let taskType;
    const log = (event, fields = {}) => emitWorkerLog(logger, event, {
      invocationHash,
      jobHash,
      taskType,
      durationMs: Math.max(0, Date.now() - requestStartedAt),
      ...fields,
    });

    if (request.method !== "POST") return jsonResponse(405, { status: "method_not_allowed" });
    let path;
    try {
      path = new URL(request.url).pathname;
    } catch {
      return jsonResponse(400, { status: "invalid_request_url" });
    }
    if (path !== "/run") return jsonResponse(404, { status: "not_found" });

    let parsed;
    try {
      parsed = await parseTriggerDelivery(request);
    } catch {
      return jsonResponse(401, { status: "invalid_trigger_delivery" });
    }
    if (!parsed?.ok) {
      const status = parsed?.error === "invalid_body" ? 400 : 401;
      return jsonResponse(status, { status: "invalid_trigger_delivery", code: parsed?.error ?? "invalid_delivery" });
    }
    const invocation = parsed.invocation;
    if (invocation?.type !== "schedule") {
      return jsonResponse(400, { status: "unsupported_trigger_type" });
    }
    invocationHash = hashForWorkerLog(invocation.invocationId);
    log("invocation_accepted", { outcome: "accepted", branchId: String(env.NEON_BRANCH_ID ?? "") });

    const config = readWorkerConfig(env);
    if (!config.ok) {
      log("invocation_blocked", { outcome: "blocked", errorCode: config.code, httpStatus: config.status });
      return jsonResponse(config.status, { status: "blocked", code: config.code });
    }
    if (invocation.trigger?.name !== config.expectedTriggerName) {
      log("trigger_rejected", { outcome: "rejected", errorCode: "unexpected_trigger", httpStatus: 403 });
      return jsonResponse(403, { status: "unexpected_trigger" });
    }

    let client;
    let roleAssumed = false;
    let claimedJob;
    let started = false;
    try {
      const dbPool = await getPool(config.connectionString);
      client = await dbPool.connect();
      await client.query("SET ROLE agent_os_worker");
      roleAssumed = true;

      const identity = await client.query(IDENTITY_SQL);
      assertWorkerIdentity(identity.rows?.[0]);
      log("worker_identity_verified", { branchId: config.branchId, workerBuild: config.workerBuild });

      const claimed = await client.query(
        "SELECT * FROM public.claim_agent_os_job($1, $2)",
        [config.workerId, config.leaseSeconds],
      );
      claimedJob = claimed.rows?.[0];
      if (!claimedJob) {
        log("queue_idle", { outcome: "idle", branchId: config.branchId, workerBuild: config.workerBuild, httpStatus: 200 });
        return jsonResponse(200, {
          status: "idle",
          invocationId: invocation.invocationId,
          branchId: config.branchId,
        });
      }
      jobHash = hashForWorkerLog(String(claimedJob.job_id ?? ""));
      taskType = claimedJob.task_type;

      const startedResult = await queryBoolean(
        client,
        "SELECT public.start_agent_os_job($1, $2, $3, $4) AS started",
        [claimedJob.job_id, config.workerId, claimedJob.lease_token, config.workerBuild],
      );
      if (startedResult.started !== true) {
        log("job_start_rejected", { outcome: "lease_lost", branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 409 });
        return jsonResponse(409, { status: "lease_not_started", jobId: claimedJob.job_id });
      }
      started = true;
      log("job_started", { outcome: "started", branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count });

      let stop = await queryBoolean(
        client,
        "SELECT public.agent_os_job_should_stop($1, $2, $3) AS should_stop",
        [claimedJob.job_id, config.workerId, claimedJob.lease_token],
      );
      if (stop.should_stop === true) {
        const acknowledged = await acknowledgeStop(client, claimedJob, config.workerId);
        log("job_stopped", {
          outcome: acknowledged ? "cancelled" : "stopped",
          branchId: config.branchId,
          workerBuild: config.workerBuild,
          attemptCount: claimedJob.attempt_count,
          httpStatus: 200,
        });
        return jsonResponse(200, {
          status: acknowledged ? "cancelled" : "stopped",
          jobId: claimedJob.job_id,
        });
      }

      const renewed = await queryBoolean(
        client,
        "SELECT public.renew_agent_os_job_lease($1, $2, $3, $4) AS renewed",
        [claimedJob.job_id, config.workerId, claimedJob.lease_token, config.leaseSeconds],
      );
      if (renewed.renewed !== true) {
        stop = await queryBoolean(
          client,
          "SELECT public.agent_os_job_should_stop($1, $2, $3) AS should_stop",
          [claimedJob.job_id, config.workerId, claimedJob.lease_token],
        );
        if (stop.should_stop === true) {
          const acknowledged = await acknowledgeStop(client, claimedJob, config.workerId);
          log("job_stopped", {
            outcome: acknowledged ? "cancelled" : "stopped",
            branchId: config.branchId,
            workerBuild: config.workerBuild,
            attemptCount: claimedJob.attempt_count,
            httpStatus: 200,
          });
          return jsonResponse(200, { status: acknowledged ? "cancelled" : "stopped", jobId: claimedJob.job_id });
        }
        log("job_lease_lost", {
          outcome: "lease_lost",
          branchId: config.branchId,
          workerBuild: config.workerBuild,
          attemptCount: claimedJob.attempt_count,
          httpStatus: 409,
        });
        return jsonResponse(409, { status: "lease_not_renewed", jobId: claimedJob.job_id });
      }

      const checkpointHistory = await client.query(
        "SELECT * FROM public.list_agent_os_job_checkpoints($1, $2, $3)",
        [claimedJob.job_id, config.workerId, claimedJob.lease_token],
      );
      const previousCheckpoints = Array.isArray(checkpointHistory.rows) ? checkpointHistory.rows : [];
      let checkpointSequence = 0;
      let checkpointWriteQueue = Promise.resolve();
      const saveCheckpoint = (stepId, phase, progress, stateJson = {}) => {
        const write = checkpointWriteQueue.then(async () => {
        const nextSequence = checkpointSequence + 1;
        if (nextSequence > 100) throw makeError("output_invalid", "The task exceeded its per-attempt checkpoint limit.");
        if (typeof stepId !== "string" || stepId.trim().length < 1 || stepId.trim().length > 120) {
          throw makeError("output_invalid", "The checkpoint step identity is invalid.");
        }
        const stateText = JSON.stringify(stateJson);
        if (typeof stateText !== "string" || Buffer.byteLength(stateText, "utf8") > 8000) {
          throw makeError("output_invalid", "The checkpoint state exceeds the supported size.");
        }
        const saved = await client.query(
          "SELECT public.save_agent_os_job_checkpoint($1, $2, $3, $4, $5, $6, $7, $8::jsonb) AS result",
          [
            claimedJob.job_id,
            config.workerId,
            claimedJob.lease_token,
            nextSequence,
            stepId.trim(),
            phase,
            progress,
            stateText,
          ],
        );
        const outcome = saved.rows?.[0]?.result;
        if (outcome?.saved !== true) {
          throw makeError("lease_expired", "The worker no longer owns the canonical task checkpoint lease.");
        }
        checkpointSequence = nextSequence;
        return outcome;
        });
        checkpointWriteQueue = write;
        return write;
      };

      await saveCheckpoint("worker.execution", "started", 0, {
        attemptCount: claimedJob.attempt_count,
        taskType: claimedJob.task_type,
      });

      let resultArtifact;
      const taskController = new AbortController();
      const taskTimeoutTimer = setTimeout(() => taskController.abort(), taskTimeoutMs);
      const taskSignal = taskController.signal;
      let removeTaskDeadlineListener = () => {};
      const taskDeadline = new Promise((_, reject) => {
        const rejectAtDeadline = () => reject(makeError("budget_exhausted", "The task exceeded its fixed 20-second execution budget."));
        taskSignal.addEventListener("abort", rejectAtDeadline, { once: true });
        removeTaskDeadlineListener = () => taskSignal.removeEventListener("abort", rejectAtDeadline);
        if (taskSignal.aborted) rejectAtDeadline();
      });
      try {
        const taskPromise = Promise.resolve().then(() =>
          (executeTask ?? ((job, clock, context) => executePersistentAgentOSTask(job, clock, fetchImpl, context)))(claimedJob, now, {
            checkpoint: saveCheckpoint,
            previousCheckpoints,
            attemptCount: claimedJob.attempt_count,
            signal: taskSignal,
          })
        );
        resultArtifact = await Promise.race([taskPromise, taskDeadline]);
        if (taskSignal.aborted) {
          throw makeError("budget_exhausted", "The task exceeded its fixed 20-second execution budget.");
        }
      } catch (error) {
        const stopAfterError = await queryBoolean(
          client,
          "SELECT public.agent_os_job_should_stop($1, $2, $3) AS should_stop",
          [claimedJob.job_id, config.workerId, claimedJob.lease_token],
        );
        if (stopAfterError.should_stop === true) {
          const acknowledged = await acknowledgeStop(client, claimedJob, config.workerId);
          log("job_stopped", {
            outcome: acknowledged ? "cancelled" : "stopped",
            branchId: config.branchId,
            workerBuild: config.workerBuild,
            attemptCount: claimedJob.attempt_count,
            httpStatus: 200,
          });
          return jsonResponse(200, { status: acknowledged ? "cancelled" : "stopped", jobId: claimedJob.job_id });
        }
        const failureCode = taskSignal.aborted ? "budget_exhausted" : taskFailureCode(error);
        const failed = await queryBoolean(
          client,
          "SELECT public.fail_agent_os_job($1, $2, $3, $4) AS failed",
          [claimedJob.job_id, config.workerId, claimedJob.lease_token, failureCode],
        );
        if (failed.failed !== true) {
          log("job_lease_lost", { outcome: "lease_lost", failureCode, branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 409 });
          return jsonResponse(409, { status: "lease_not_failed", jobId: claimedJob.job_id });
        }
        log("job_failed", { outcome: "failed", failureCode, branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 200 });
        return jsonResponse(200, { status: "failed", jobId: claimedJob.job_id, failureCode });
      } finally {
        removeTaskDeadlineListener();
        clearTimeout(taskTimeoutTimer);
      }

      const stopBeforeCompletion = await queryBoolean(
        client,
        "SELECT public.agent_os_job_should_stop($1, $2, $3) AS should_stop",
        [claimedJob.job_id, config.workerId, claimedJob.lease_token],
      );
      if (stopBeforeCompletion.should_stop === true) {
        const acknowledged = await acknowledgeStop(client, claimedJob, config.workerId);
        log("job_stopped", {
          outcome: acknowledged ? "cancelled" : "stopped",
          branchId: config.branchId,
          workerBuild: config.workerBuild,
          attemptCount: claimedJob.attempt_count,
          httpStatus: 200,
        });
        return jsonResponse(200, { status: acknowledged ? "cancelled" : "stopped", jobId: claimedJob.job_id });
      }

      const resultJson = JSON.stringify(resultArtifact);
      if (Buffer.byteLength(resultJson, "utf8") > MAX_RESULT_BYTES) {
        const failed = await queryBoolean(
          client,
          "SELECT public.fail_agent_os_job($1, $2, $3, $4) AS failed",
          [claimedJob.job_id, config.workerId, claimedJob.lease_token, "output_invalid"],
        );
        if (failed.failed !== true) {
          log("job_lease_lost", { outcome: "lease_lost", failureCode: "output_invalid", branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 409 });
          return jsonResponse(409, { status: "lease_not_failed", jobId: claimedJob.job_id });
        }
        log("job_failed", { outcome: "failed", failureCode: "output_invalid", branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 200 });
        return jsonResponse(200, { status: "failed", jobId: claimedJob.job_id, failureCode: "output_invalid" });
      }
      const digestResult = await client.query(
        "SELECT encode(sha256(convert_to($1::jsonb::text, 'UTF8')), 'hex') AS digest",
        [resultJson],
      );
      const digest = digestResult.rows?.[0]?.digest;
      if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)) {
        throw makeError("result_digest_unavailable", "Postgres could not create a result digest.");
      }

      await saveCheckpoint("worker.result_validation", "completed", 100, {
        resultSha256: digest,
        resultBytes: Buffer.byteLength(resultJson, "utf8"),
      });

      const completed = await queryBoolean(
        client,
        "SELECT public.complete_agent_os_job($1, $2, $3, $4::jsonb, $5) AS completed",
        [claimedJob.job_id, config.workerId, claimedJob.lease_token, resultJson, digest],
      );
      if (completed.completed !== true) {
        log("job_completion_rejected", { outcome: "lease_lost", branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 409 });
        return jsonResponse(409, { status: "lease_not_completed", jobId: claimedJob.job_id });
      }

      log("job_completed", { outcome: "completed", branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 200 });
      return jsonResponse(200, {
        status: "completed",
        jobId: claimedJob.job_id,
        attemptCount: claimedJob.attempt_count,
        resultSha256: digest,
      });
    } catch (error) {
      if (claimedJob && started && client) {
        try {
          const failureCode = error?.code === "provider_unavailable" ? "provider_unavailable" : "unknown";
          const failed = await queryBoolean(
            client,
            "SELECT public.fail_agent_os_job($1, $2, $3, $4) AS failed",
            [claimedJob.job_id, config.workerId, claimedJob.lease_token, failureCode],
          );
          if (failed.failed !== true) {
            log("job_lease_lost", { outcome: "lease_lost", failureCode, branchId: config.branchId, workerBuild: config.workerBuild, attemptCount: claimedJob.attempt_count, httpStatus: 409 });
          }
        } catch {
          // The lease expiry sweeper owns recovery when Postgres is unreachable.
        }
      }
      log("worker_error", {
        outcome: "unavailable",
        branchId: String(env.NEON_BRANCH_ID ?? ""),
        workerBuild: WORKER_BUILD,
        errorCode: safeWorkerErrorCode(error),
        httpStatus: 503,
      });
      return jsonResponse(503, {
        status: "worker_unavailable",
        code: ["worker_database_role_invalid", "worker_connection_changed"].includes(error?.code)
          ? error.code
          : "database_or_worker_error",
      });
    } finally {
      if (client) {
        try {
          if (roleAssumed) await client.query("RESET ROLE");
          client.release();
        } catch {
          log("worker_role_reset_failed", { outcome: "unavailable", branchId: String(env.NEON_BRANCH_ID ?? ""), errorCode: "unclassified" });
          client.release(true);
        }
      }
    }
  };
}

export const AGENT_OS_WORKER_BUILD = WORKER_BUILD;
export const AGENT_OS_WORKER_IDENTITY_SQL = IDENTITY_SQL;
