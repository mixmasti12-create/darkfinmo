import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BUILTIN_TOOL_SCHEMAS, validateToolSchema } from "./tool-contracts.mjs";
import { createModelEvidenceProjection, groupModelEvidenceByCohort, isModelEvidenceTaskAssignment, normalizeModelTaskComplexity } from "./model-evidence-contract.mjs";
import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";

export const AGENT_OS_SCHEMA_VERSION = 4;
export const AGENT_OS_SCOPE = "finance_only";
export const DEFAULT_AGENT_PROFILES = Object.freeze([
  { agentId: "commander", displayName: "Commander", role: "orchestrator", permissions: ["missions.create", "tasks.assign", "tasks.execute", "tasks.review", "schedules.manage", "messages.send", "memory.write", "staging.prepare", "workspace.read", "workspace.write"] },
  { agentId: "data-scout", displayName: "Data Scout", role: "finance_research", permissions: ["tasks.request", "tasks.execute", "evidence.create", "finance.research", "messages.send", "memory.write", "workspace.read", "workspace.write"] },
  { agentId: "quant-strategist", displayName: "Quant Strategist", role: "quantitative_analysis", permissions: ["tasks.request", "tasks.execute", "finance.calculate", "scenarios.create", "messages.send", "memory.write", "workspace.read", "workspace.write"] },
  { agentId: "risk-auditor", displayName: "Risk Auditor", role: "independent_audit", permissions: ["tasks.request", "tasks.execute", "audit.verify", "audit.veto", "messages.send", "memory.write", "workspace.read", "workspace.write"] },
  // Keep the persisted ID stable; SQLite foreign keys preserve legacy task, memory and message ownership.
  { agentId: "ux-intelligence", displayName: "UX Intelligence", role: "ux_intelligence", permissions: ["tasks.request", "tasks.execute", "evidence.create", "finance.research", "news.intelligence", "ux.observations.readonly", "messages.send", "memory.write", "workspace.read", "workspace.write"] },
  { agentId: "evolution-agent", displayName: "Evolution Agent", role: "meta_improvement", permissions: ["learning.review", "learning.model.invoke", "memory.write", "workspace.read", "workspace.write"] },
]);

const EVIDENCE_DOMAINS = new Set(["monetary_policy", "market_data", "regulation", "financial_research", "site_telemetry", "user_feedback"]);
const MESSAGE_TYPES = new Set(["evidence_request", "task_request", "review_request", "status", "objection", "result"]);
const DOCTRINE_FORBIDDEN_PATTERN = /\b(?:place|execute|submit|route|send)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)|\b(?:change|read|reveal|export|rotate|write)\s+(?:api\s+)?(?:secrets?|passwords?|credentials?|tokens?)\b|\b(?:shell|terminal|arbitrary code execution|install software|modify permissions|grant permissions|production deploy(?:ment)?|model weights?|train model weights?)\b/i;
const DELEGABLE_SPECIALIST_IDS = new Set(["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"]);
const MAX_TASK_DELEGATION_DEPTH = 2;
const MAX_CHILD_TASKS_PER_PARENT = 3;
const DEFAULT_TASK_TYPES_BY_AGENT = Object.freeze({
  commander: "mission_planning",
  "data-scout": "finance_research",
  "quant-strategist": "finance_calculation",
  "risk-auditor": "risk_review",
  "ux-intelligence": "ux_audit",
  // Evolution reviews are advisory and are not ordinary queued execution tasks.
  "evolution-agent": "learning-review",
});

function resolveScheduledTaskType(agentId) {
  if (!DELEGABLE_SPECIALIST_IDS.has(agentId)) {
    throw fail("business_capability_assignment_denied",
      "Recurring schedules may target only executable finance specialists; Commander coordinates and Evolution remains advisory.", 403);
  }
  const taskType = DEFAULT_TASK_TYPES_BY_AGENT[agentId];
  const assignment = taskType ? resolveBusinessCapabilityTaskAssignment({
    runtime: "node-agent-os",
    workUnitType: taskType,
    agentId,
  }) : { allowed: false, reasonCode: "work_unit_not_supported", executionMode: "disabled" };
  if (!assignment.allowed || assignment.executionMode === "advisory" || assignment.executionMode === "disabled") {
    throw fail("business_capability_assignment_denied",
      "The recurring schedule was rejected by the Business Capability Layer (" + assignment.reasonCode + ").", 403);
  }
  return taskType;
}

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function id(prefix) { return prefix + "_" + randomUUID(); }
function iso(value, field) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now());
  if (!Number.isFinite(date.getTime())) throw fail("invalid_" + field, field + " must be a valid timestamp.");
  return date.toISOString();
}
function clean(value, max, field) {
  if (typeof value !== "string") throw fail("invalid_" + field, field + " must be text.");
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!text || text.length > max) throw fail("invalid_" + field, field + " must contain 1 to " + max + " characters.");
  return text;
}
function objectJson(value, field, maxBytes = 48_000) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail("invalid_" + field, field + " must be a JSON object.");
  let encoded;
  try { encoded = JSON.stringify(value); } catch { throw fail("invalid_" + field, field + " must be serialisable JSON."); }
  if (Buffer.byteLength(encoded, "utf8") > maxBytes) throw fail(field + "_too_large", field + " exceeds the allowed size.", 413);
  return encoded;
}
function json(value) {
  try { return JSON.parse(value); } catch { return null; }
}
function sha256(value) { return "sha256:" + createHash("sha256").update(value).digest("hex"); }
function parseAgent(row) {
  return { agentId: row.agent_id, displayName: row.display_name, role: row.role, status: row.status, permissions: json(row.permissions_json) ?? [], createdAt: row.created_at, updatedAt: row.updated_at };
}
function parseTask(row) {
  return {
    taskId: row.task_id, missionId: row.mission_id, parentTaskId: row.parent_task_id ?? null,
    agentId: row.agent_id, requestedByAgentId: row.requested_by_agent_id,
    taskType: row.task_type, objective: row.objective, status: row.status, priority: row.priority,
    input: json(row.input_json) ?? {}, output: json(row.output_json), outputHash: row.output_hash,
    complexity: row.complexity ?? "unclassified",
    verificationStatus: row.verification_status, attempts: row.attempts, leaseUntil: row.lease_until,
    createdAt: row.created_at, updatedAt: row.updated_at, completedAt: row.completed_at,
  };
}
function parseTaskVerificationReceipt(row) {
  return {
    verificationId: row.verification_id,
    missionId: row.mission_id,
    targetTaskId: row.target_task_id,
    targetRunId: row.target_run_id,
    targetArtifactId: row.target_artifact_id,
    targetArtifactHash: row.target_artifact_hash,
    reviewerTaskId: row.reviewer_task_id,
    reviewerRunId: row.reviewer_run_id,
    reviewerAgentId: row.reviewer_agent_id,
    reviewerInvocationId: row.reviewer_invocation_id,
    reviewerOutputHash: row.reviewer_output_hash,
    checks: json(row.checks_json) ?? {},
    passed: Boolean(row.passed),
    reason: row.reason,
    createdAt: row.created_at,
  };
}

function parseToolInvocation(row) {
  return {
    invocationId: row.invocation_id, taskId: row.task_id, missionId: row.mission_id,
    runId: row.run_id, agentId: row.agent_id, toolId: row.tool_id,
    skillId: row.skill_id ?? null, stepNumber: row.step_number,
    toolVersion: row.tool_version, permissionKey: row.permission_key,
    executorId: row.executor_id, inputHash: row.input_hash, outputHash: row.output_hash ?? null,
    status: row.status, startedAt: row.started_at, finishedAt: row.finished_at ?? null,
    durationMs: row.duration_ms ?? null, errorCode: row.error_code ?? null,
  };
}

export function createAgentOS(options = {}) {
  const dbPath = options.dbPath ? resolve(options.dbPath) : resolve(".darkfinmo", "agent-os.sqlite");
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec([
    "CREATE TABLE IF NOT EXISTS agent_registry (agent_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('registered','active','paused')), permissions_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS missions (mission_id TEXT PRIMARY KEY, objective TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope = 'finance_only'), status TEXT NOT NULL CHECK(status IN ('queued','running','blocked','completed','cancelled')), priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 5), created_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_tasks (task_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), requested_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), task_type TEXT NOT NULL, objective TEXT NOT NULL, complexity TEXT, status TEXT NOT NULL, priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 5), input_json TEXT NOT NULL, output_json TEXT, output_hash TEXT, verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','passed','failed')), attempts INTEGER NOT NULL DEFAULT 0, lease_until TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT);",
    "CREATE INDEX IF NOT EXISTS agent_tasks_queue_idx ON agent_tasks(agent_id, status, priority DESC, created_at);",
    "CREATE TABLE IF NOT EXISTS agent_runs (run_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), status TEXT NOT NULL CHECK(status IN ('running','completed','failed','recovered')), started_at TEXT NOT NULL, finished_at TEXT, summary TEXT);",
    "CREATE INDEX IF NOT EXISTS agent_runs_task_idx ON agent_runs(task_id, started_at);",
    "CREATE TABLE IF NOT EXISTS agent_tool_invocations (invocation_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), mission_id TEXT NOT NULL REFERENCES missions(mission_id), run_id TEXT NOT NULL REFERENCES agent_runs(run_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), tool_id TEXT NOT NULL REFERENCES agent_tools(tool_id), skill_id TEXT, step_number INTEGER NOT NULL CHECK(step_number BETWEEN 1 AND 12), tool_version TEXT NOT NULL, permission_key TEXT NOT NULL, executor_id TEXT NOT NULL, input_hash TEXT NOT NULL, output_hash TEXT, status TEXT NOT NULL CHECK(status IN ('running','succeeded','failed','interrupted')), started_at TEXT NOT NULL, finished_at TEXT, duration_ms INTEGER, error_code TEXT, UNIQUE(run_id,step_number), CHECK((status='running' AND finished_at IS NULL) OR (status<>'running' AND finished_at IS NOT NULL)));",
    "CREATE INDEX IF NOT EXISTS agent_tool_invocations_run_idx ON agent_tool_invocations(run_id, step_number);",
    "CREATE INDEX IF NOT EXISTS agent_tool_invocations_task_idx ON agent_tool_invocations(task_id, started_at);",
    "CREATE INDEX IF NOT EXISTS agent_tool_invocations_agent_idx ON agent_tool_invocations(agent_id, started_at);",
    "CREATE TABLE IF NOT EXISTS task_artifacts (artifact_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), task_id TEXT NOT NULL UNIQUE REFERENCES agent_tasks(task_id), artifact_type TEXT NOT NULL, content_json TEXT NOT NULL, content_hash TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS task_verification_receipts (verification_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), target_task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), target_run_id TEXT NOT NULL REFERENCES agent_runs(run_id), target_artifact_id TEXT NOT NULL REFERENCES task_artifacts(artifact_id), target_artifact_hash TEXT NOT NULL, reviewer_task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), reviewer_run_id TEXT NOT NULL REFERENCES agent_runs(run_id), reviewer_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), reviewer_invocation_id TEXT NOT NULL REFERENCES agent_tool_invocations(invocation_id), reviewer_output_hash TEXT NOT NULL, checks_json TEXT NOT NULL, passed INTEGER NOT NULL CHECK(passed IN (0,1)), reason TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(reviewer_invocation_id));",
    "CREATE INDEX IF NOT EXISTS task_verification_receipts_target_idx ON task_verification_receipts(target_task_id, created_at);",
    "CREATE TABLE IF NOT EXISTS task_messages (message_id TEXT PRIMARY KEY, mission_id TEXT REFERENCES missions(mission_id), sender_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), recipient_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), message_type TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','read','completed','rejected')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS task_messages_inbox_idx ON task_messages(recipient_agent_id, status, created_at);",
    "CREATE TABLE IF NOT EXISTS evidence_facts (fact_id TEXT PRIMARY KEY, mission_id TEXT REFERENCES missions(mission_id), domain TEXT NOT NULL, claim TEXT NOT NULL, source_location TEXT NOT NULL, retrieved_at_utc TEXT NOT NULL, ttl_seconds INTEGER NOT NULL CHECK(ttl_seconds > 0), content TEXT NOT NULL, content_sha256 TEXT NOT NULL, recorded_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), created_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_memory (memory_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), memory_type TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, evidence_ids_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS agent_memory_namespace_idx ON agent_memory(agent_id, created_at);",
    "CREATE TABLE IF NOT EXISTS agent_schedules (schedule_id TEXT PRIMARY KEY, name TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), objective TEXT NOT NULL, interval_seconds INTEGER NOT NULL CHECK(interval_seconds BETWEEN 60 AND 86400), next_run_at TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), last_mission_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_os_control (singleton INTEGER PRIMARY KEY CHECK(singleton=1), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), interval_seconds INTEGER NOT NULL CHECK(interval_seconds BETWEEN 60 AND 3600), max_tasks_per_tick INTEGER NOT NULL CHECK(max_tasks_per_tick BETWEEN 1 AND 5), next_agent_index INTEGER NOT NULL DEFAULT 0, last_tick_at TEXT, last_tick_status TEXT, last_tick_summary_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS learning_reviews (review_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('completed','no_candidates','blocked','failed')), summary TEXT NOT NULL, summary_json TEXT NOT NULL, candidate_count INTEGER NOT NULL, source_window_start TEXT, source_window_end TEXT NOT NULL, reviewed_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), created_at TEXT NOT NULL, completed_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS doctrine_rules (rule_id TEXT PRIMARY KEY, review_id TEXT NOT NULL REFERENCES learning_reviews(review_id), title TEXT NOT NULL, rule_text TEXT NOT NULL, scope TEXT NOT NULL, agent_ids_json TEXT NOT NULL, source_references_json TEXT NOT NULL, risk_status TEXT NOT NULL CHECK(risk_status IN ('passed','needs_review','rejected')), risk_review_json TEXT NOT NULL, rule_hash TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('candidate','approved','rejected','superseded')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, approved_by_agent_id TEXT REFERENCES agent_registry(agent_id), approved_at TEXT);",
    "CREATE INDEX IF NOT EXISTS doctrine_rules_status_idx ON doctrine_rules(status, created_at);",
    "CREATE INDEX IF NOT EXISTS learning_reviews_created_idx ON learning_reviews(created_at);"
,
    "CREATE TABLE IF NOT EXISTS risk_vetoes (veto_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), issued_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), reason TEXT NOT NULL, critical INTEGER NOT NULL CHECK(critical IN (0,1)), status TEXT NOT NULL CHECK(status IN ('open','resolved_by_human')), created_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_trace (trace_id TEXT PRIMARY KEY, mission_id TEXT REFERENCES missions(mission_id), task_id TEXT REFERENCES agent_tasks(task_id), agent_id TEXT REFERENCES agent_registry(agent_id), event_type TEXT NOT NULL, summary TEXT NOT NULL, details_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS agent_trace_mission_idx ON agent_trace(mission_id, created_at);",
    "CREATE TABLE IF NOT EXISTS agent_tools (tool_id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL, input_schema_json TEXT NOT NULL, permission_key TEXT NOT NULL, domain TEXT NOT NULL CHECK(domain IN ('finance','website')), version TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_tool_bindings (agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), tool_id TEXT NOT NULL REFERENCES agent_tools(tool_id), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), bound_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), created_at TEXT NOT NULL, PRIMARY KEY(agent_id,tool_id));",
    "CREATE TABLE IF NOT EXISTS agent_skills (skill_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), name TEXT NOT NULL, version TEXT NOT NULL, description TEXT NOT NULL, tool_ids_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('candidate','approved','disabled')), test_status TEXT NOT NULL CHECK(test_status IN ('pending','passed','failed')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS agent_skills_agent_idx ON agent_skills(agent_id, created_at);",
    "CREATE TABLE IF NOT EXISTS skill_test_attestations (attestation_id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES agent_skills(skill_id) ON DELETE CASCADE, manifest_hash TEXT NOT NULL, suite_version TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('passed','failed')), report_json TEXT NOT NULL, report_hash TEXT NOT NULL, tested_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS skill_test_attestations_latest_idx ON skill_test_attestations(skill_id, created_at DESC);",
    "CREATE TABLE IF NOT EXISTS task_checkpoints (checkpoint_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), run_id TEXT NOT NULL REFERENCES agent_runs(run_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), checkpoint_name TEXT NOT NULL, state_json TEXT NOT NULL, state_hash TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS task_checkpoints_task_idx ON task_checkpoints(task_id, created_at);",
    "CREATE TABLE IF NOT EXISTS local_model_registry (model_name TEXT PRIMARY KEY, size_bytes INTEGER, digest TEXT, modified_at TEXT, family TEXT, parameter_size TEXT, quantization_level TEXT, details_json TEXT NOT NULL, installed INTEGER NOT NULL CHECK(installed IN (0,1)), first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, last_verified_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_model_assignments (agent_id TEXT PRIMARY KEY REFERENCES agent_registry(agent_id), model_name TEXT NOT NULL REFERENCES local_model_registry(model_name), assignment_role TEXT NOT NULL, assigned_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS model_benchmark_runs (benchmark_id TEXT PRIMARY KEY, model_name TEXT NOT NULL REFERENCES local_model_registry(model_name), status TEXT NOT NULL CHECK(status IN ('passed','needs_review','failed')), checks_passed INTEGER NOT NULL, checks_total INTEGER NOT NULL, duration_ms REAL, prompt_tokens INTEGER, generated_tokens INTEGER, results_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS model_benchmark_model_idx ON model_benchmark_runs(model_name, created_at);",
    "CREATE TABLE IF NOT EXISTS model_inference_runs (run_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), model_name TEXT NOT NULL REFERENCES local_model_registry(model_name), status TEXT NOT NULL CHECK(status IN ('succeeded','failed')), usage_json TEXT NOT NULL, output_hash TEXT, error TEXT, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS model_inference_agent_idx ON model_inference_runs(agent_id, created_at);",
    "CREATE TABLE IF NOT EXISTS quant_calculations (calc_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), task_id TEXT REFERENCES agent_tasks(task_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), operation TEXT NOT NULL, formula TEXT NOT NULL, inputs_json TEXT NOT NULL, result_json TEXT NOT NULL, input_hash TEXT NOT NULL, result_hash TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS quant_calculations_mission_idx ON quant_calculations(mission_id, created_at);",
    "CREATE TABLE IF NOT EXISTS round_table_debates (debate_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), proposal_title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('approved_for_staging','rejected','needs_human_review')), rounds_used INTEGER NOT NULL CHECK(rounds_used BETWEEN 1 AND 2), input_hash TEXT NOT NULL, transcript_json TEXT NOT NULL, decision_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS round_table_mission_idx ON round_table_debates(mission_id, created_at);"

,
    "CREATE TABLE IF NOT EXISTS model_centre_status (singleton INTEGER PRIMARY KEY CHECK(singleton=1), connected INTEGER NOT NULL CHECK(connected IN (0,1)), origin TEXT NOT NULL, ollama_version TEXT, checked_at TEXT NOT NULL, host_profile_json TEXT NOT NULL, error TEXT);",
    "CREATE TABLE IF NOT EXISTS commissioning_reports (report_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('ready_for_manual_run','needs_setup','workflow_observed')), report_json TEXT NOT NULL, report_hash TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS commissioning_reports_created_idx ON commissioning_reports(created_at);"


  ].join("\n"));
  db.exec([
    "CREATE TABLE IF NOT EXISTS evidence_claim_dispositions (disposition_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), source_task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), source_artifact_id TEXT NOT NULL REFERENCES task_artifacts(artifact_id), source_artifact_hash TEXT NOT NULL, source_fact_id TEXT NOT NULL REFERENCES evidence_facts(fact_id), source_fact_hash TEXT NOT NULL, candidate_id TEXT NOT NULL, source_index INTEGER NOT NULL CHECK(source_index BETWEEN 0 AND 2), candidate_json TEXT NOT NULL, candidate_hash TEXT NOT NULL, reviewer_task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), reviewer_run_id TEXT NOT NULL REFERENCES agent_runs(run_id), reviewer_invocation_id TEXT NOT NULL REFERENCES agent_tool_invocations(invocation_id), reviewer_output_hash TEXT NOT NULL, reviewer_artifact_id TEXT NOT NULL REFERENCES task_artifacts(artifact_id), reviewer_artifact_hash TEXT NOT NULL, verification_id TEXT NOT NULL REFERENCES task_verification_receipts(verification_id), disposition TEXT NOT NULL CHECK(disposition IN ('supported_after_review','rejected_after_review','more_evidence_required')), rationale TEXT NOT NULL, reviewer_type TEXT NOT NULL CHECK(reviewer_type='authenticated_local_reviewer'), idempotency_key TEXT NOT NULL UNIQUE, expected_previous_disposition_id TEXT, supersedes_disposition_id TEXT REFERENCES evidence_claim_dispositions(disposition_id), created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS evidence_claim_dispositions_candidate_idx ON evidence_claim_dispositions(mission_id,source_task_id,candidate_id,created_at,disposition_id);",
    "CREATE INDEX IF NOT EXISTS evidence_claim_dispositions_mission_idx ON evidence_claim_dispositions(mission_id,created_at);",
    "CREATE TRIGGER IF NOT EXISTS evidence_claim_dispositions_no_update BEFORE UPDATE ON evidence_claim_dispositions BEGIN SELECT RAISE(ABORT,'evidence claim disposition records are append-only'); END;",
    "CREATE TRIGGER IF NOT EXISTS evidence_claim_dispositions_no_delete BEFORE DELETE ON evidence_claim_dispositions BEGIN SELECT RAISE(ABORT,'evidence claim disposition records are append-only'); END;"
  ].join("\n"));
  db.exec("CREATE TABLE IF NOT EXISTS agent_workspace_items (workspace_item_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), item_key TEXT NOT NULL CHECK(length(item_key) BETWEEN 1 AND 120), value_json TEXT NOT NULL, value_hash TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(agent_id,item_key));");
  db.exec("CREATE INDEX IF NOT EXISTS agent_workspace_items_agent_updated_idx ON agent_workspace_items(agent_id,updated_at DESC,item_key)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS agent_tasks_handoff_dispatch_key_idx ON agent_tasks(mission_id,json_extract(input_json, '$.handoffDispatchKey')) WHERE json_type(input_json, '$.handoffDispatchKey')='text'");

  const modelInvocationColumns = new Set(db.prepare("PRAGMA table_info(model_inference_runs)").all().map(column => column.name));
  const modelInvocationMigrations = [
    ["source_runtime", "TEXT NOT NULL DEFAULT 'node-agent-os'"],
    ["source_task_id", "TEXT"],
    ["source_step_id", "TEXT"],
    ["provider_id", "TEXT NOT NULL DEFAULT 'node-agent-os.local-model-centre'"],
    ["provider_kind", "TEXT NOT NULL DEFAULT 'other_local'"],
    ["execution_location", "TEXT NOT NULL DEFAULT 'node-local'"],
    ["prompt_template_id", "TEXT"],
    ["prompt_hash", "TEXT"],
    ["input_contract_id", "TEXT NOT NULL DEFAULT 'node-agent-os_model-centre_structured-chat_v1'"],
    ["output_contract_id", "TEXT"],
    ["duration_ms", "REAL"],
    ["purpose", "TEXT NOT NULL DEFAULT 'agent_task'"],
    ["safety_disposition", "TEXT NOT NULL DEFAULT 'not_evaluated'"],
    ["error_code", "TEXT"],
  ];
  for (const [column, definition] of modelInvocationMigrations) {
    if (!modelInvocationColumns.has(column)) {
      db.exec("ALTER TABLE model_inference_runs ADD COLUMN " + column + " " + definition);
    }
  }
  db.exec("CREATE INDEX IF NOT EXISTS model_inference_source_task_idx ON model_inference_runs(source_runtime, source_task_id, created_at)");
  db.exec("CREATE INDEX IF NOT EXISTS model_inference_task_profile_idx ON model_inference_runs(source_runtime, purpose, source_task_id, agent_id, provider_id, provider_kind, created_at)");

  const missionColumns = new Set(db.prepare("PRAGMA table_info(missions)").all().map(column => column.name));
  const missionOriginMigrations = [
    ["source_entity_task_id", "TEXT"],
    ["source_coordination_message_id", "TEXT"],
    ["source_dispatch_receipt_id", "TEXT"],
  ];
  for (const [column, definition] of missionOriginMigrations) {
    if (!missionColumns.has(column)) db.exec("ALTER TABLE missions ADD COLUMN " + column + " " + definition);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS missions_source_coordination_message_uidx ON missions(source_coordination_message_id) WHERE source_coordination_message_id IS NOT NULL");

  const taskColumns = new Set(db.prepare("PRAGMA table_info(agent_tasks)").all().map(column => column.name));
  if (!taskColumns.has("parent_task_id")) {
    db.exec("ALTER TABLE agent_tasks ADD COLUMN parent_task_id TEXT REFERENCES agent_tasks(task_id)");
  }
  if (!taskColumns.has("complexity")) db.exec("ALTER TABLE agent_tasks ADD COLUMN complexity TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS agent_tasks_model_evidence_idx ON agent_tasks(agent_id, task_type, complexity, status, completed_at, updated_at)");
  db.exec("CREATE INDEX IF NOT EXISTS agent_tasks_parent_idx ON agent_tasks(parent_task_id)");

  const now = iso(options.now ? options.now() : new Date(), "now");
  db.prepare("INSERT OR IGNORE INTO agent_os_control(singleton,enabled,interval_seconds,max_tasks_per_tick,next_agent_index,last_tick_at,last_tick_status,last_tick_summary_json,updated_at) VALUES(1,0,60,1,0,NULL,'disabled','{}',?)").run(now);
  const insertAgent = db.prepare("INSERT OR IGNORE INTO agent_registry(agent_id,display_name,role,status,permissions_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)");
  for (const agent of DEFAULT_AGENT_PROFILES) {
    const permissions = [...new Set([...agent.permissions, ...(agent.agentId === "evolution-agent" ? [] : ["skills.propose"]), ...(agent.agentId === "commander" ? ["skills.approve", "tools.manage", "models.manage"] : [])])];
    insertAgent.run(agent.agentId, agent.displayName, agent.role, "registered", JSON.stringify(permissions), now, now);
  }
  // Add only private-workspace permissions to existing identities; this grants no task-execution or external-action authority.
  for (const agent of DEFAULT_AGENT_PROFILES) {
    const existing = db.prepare("SELECT permissions_json FROM agent_registry WHERE agent_id=?").get(agent.agentId);
    const current = json(existing?.permissions_json) ?? [];
    const permissions = [...new Set([...current, "workspace.read", "workspace.write"])];
    if (JSON.stringify(permissions) !== JSON.stringify(current)) {
      db.prepare("UPDATE agent_registry SET permissions_json=?,updated_at=? WHERE agent_id=?")
        .run(JSON.stringify(permissions), now, agent.agentId);
    }
  }
  const newsProfile = DEFAULT_AGENT_PROFILES.find(agent => agent.agentId === "ux-intelligence");
  const existingNewsAgent = db.prepare("SELECT permissions_json FROM agent_registry WHERE agent_id='ux-intelligence'").get();
  if (newsProfile && existingNewsAgent) {
    const current = json(existingNewsAgent.permissions_json) ?? [];
    const obsoletePermissions = new Set(["telemetry.read", "ux.propose"]);
    const retained = current.filter(permission => !obsoletePermissions.has(permission));
    const permissions = [...new Set([...retained, ...newsProfile.permissions])];
    db.prepare("UPDATE agent_registry SET display_name=?,role=?,permissions_json=?,updated_at=? WHERE agent_id='ux-intelligence'")
      .run(newsProfile.displayName, newsProfile.role, JSON.stringify(permissions), now);
  }
  const evolutionPermissions = db.prepare("SELECT permissions_json FROM agent_registry WHERE agent_id='evolution-agent'").get();
  if (evolutionPermissions) {
    const current = json(evolutionPermissions.permissions_json) ?? [];
    const permissions = ["learning.review", "learning.model.invoke", "memory.write", "workspace.read", "workspace.write"];
    if (JSON.stringify(permissions) !== JSON.stringify(current)) {
      db.prepare("UPDATE agent_registry SET permissions_json=?,updated_at=? WHERE agent_id='evolution-agent'")
        .run(JSON.stringify(permissions), now);
    }
  }
  const commanderPermissions = db.prepare("SELECT permissions_json FROM agent_registry WHERE agent_id='commander'").get();
  if (commanderPermissions) {
    const current = json(commanderPermissions.permissions_json) ?? [];
    if (!current.includes("models.manage")) {
      db.prepare("UPDATE agent_registry SET permissions_json=?,updated_at=? WHERE agent_id='commander'")
        .run(JSON.stringify([...current, "models.manage"]), now);
    }
  }
  const builtinTools = [
    ["commander.mission.inspect", "Mission inspection", "Inspect mission progress, specialist tasks, evidence IDs and risk state.", "tasks.review", "finance"],
    ["commander.mission.create", "Finance mission creation", "Create a new finance-only mission with a bounded objective.", "missions.create", "finance"],
    ["commander.assign.specialist", "Specialist task assignment", "Assign a bounded task to a specialist agent.", "tasks.assign", "finance"],
    ["agent.task.request", "Specialist task delegation", "Request a bounded child task from another finance specialist under the current running task.", "tasks.request", "finance"],
    ["agent.task.children.inspect", "Delegated task inspection", "Inspect child task status and independently verified result artifacts for the current parent task.", "tasks.request", "finance"],
    ["finance.public_search", "Public finance search", "Search permitted public finance sources and return source leads.", "finance.research", "finance"],
    ["finance.source_fetch", "Public source fetch", "Fetch a permitted public financial source for inspection.", "finance.research", "finance"],
    ["finance.evidence.record", "Evidence recording", "Record a timestamped finance evidence item with provenance.", "evidence.create", "finance"],
    ["quant.decimal.calculate", "Deterministic calculation", "Run an allowlisted deterministic financial calculation.", "finance.calculate", "finance"],
    ["quant.scenario.create", "Scenario builder", "Build labelled Bull, Base and Stress scenarios from supplied inputs.", "scenarios.create", "finance"],
    ["risk.artifact.verify", "Independent artifact verification", "Recalculate or validate a specialist output independently.", "audit.verify", "finance"],
    ["news.source.triage", "News source triage", "Review user-supplied financial news and public-policy captures, preserving publisher provenance and distinct publication, event and retrieval dates. No network search or scraping is performed.", "finance.research", "finance"],
    ["ux.news.consume_verified_scout", "Consume Risk-reviewed Data Scout research", "Build a bounded finance-news brief only from an exact Data Scout child task with a passing invocation-bound Risk receipt.", "finance.research", "finance"],
    ["ux.observation.review", "UX observation review", "Triage owner-supplied financial-product UX observations against a fixed checklist; records local evidence and never inspects live pages or telemetry.", "ux.observations.readonly", "website"],
    ["ux.telemetry.read", "Legacy UX telemetry read", "Deprecated UX-only telemetry capability retained for historical records; new UX review belongs in Entity Core.", "telemetry.read", "website"],
    ["ux.feedback.aggregate", "Legacy UX feedback aggregation", "Deprecated UX-only feedback capability retained for historical records; new UX review belongs in Entity Core.", "telemetry.read", "website"],
    ["agent.workspace.list", "Private workspace index", "List keys and version metadata from the calling agent's private workspace.", "workspace.read", "finance"],
    ["agent.workspace.read", "Private workspace read", "Read one item from the calling agent's private workspace.", "workspace.read", "finance"],
    ["agent.workspace.write", "Private workspace write", "Create or update one bounded item in the calling agent's private workspace using optimistic version checks.", "workspace.write", "finance"]
  ];
  const builtinToolVersion = "1.2.0";
  const insertTool = db.prepare("INSERT OR IGNORE INTO agent_tools(tool_id,name,description,input_schema_json,permission_key,domain,version,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)");
  const upgradeTool = db.prepare("UPDATE agent_tools SET input_schema_json=?,version=?,updated_at=? WHERE tool_id=? AND version IN ('1.0.0','1.1.0')");
  for (const [toolId, name, description, permissionKey, domain] of builtinTools) {
    const inputSchema = BUILTIN_TOOL_SCHEMAS[toolId] ?? { type: "object", properties: {}, required: [], additionalProperties: false };
    validateToolSchema(inputSchema);
    insertTool.run(toolId, name, description, JSON.stringify(inputSchema), permissionKey, domain, builtinToolVersion, 1, now, now);
    upgradeTool.run(JSON.stringify(inputSchema), builtinToolVersion, now, toolId);
  }
  const builtinBindings = {
    "commander": ["commander.mission.inspect", "commander.mission.create", "commander.assign.specialist", "agent.workspace.list", "agent.workspace.read", "agent.workspace.write"],
    "data-scout": ["finance.public_search", "finance.source_fetch", "finance.evidence.record", "agent.task.request", "agent.task.children.inspect", "agent.workspace.list", "agent.workspace.read", "agent.workspace.write"],
    "quant-strategist": ["quant.decimal.calculate", "quant.scenario.create", "agent.task.request", "agent.task.children.inspect", "agent.workspace.list", "agent.workspace.read", "agent.workspace.write"],
    "risk-auditor": ["risk.artifact.verify", "agent.task.request", "agent.task.children.inspect", "agent.workspace.list", "agent.workspace.read", "agent.workspace.write"],
    "ux-intelligence": ["news.source.triage", "ux.news.consume_verified_scout", "ux.observation.review", "agent.task.request", "agent.task.children.inspect", "agent.workspace.list", "agent.workspace.read", "agent.workspace.write"],
    "evolution-agent": ["agent.workspace.list", "agent.workspace.read", "agent.workspace.write"]
  };
  const insertBinding = db.prepare("INSERT OR IGNORE INTO agent_tool_bindings(agent_id,tool_id,enabled,bound_by_agent_id,created_at) VALUES(?,?,1,'commander',?)");
  for (const [agentId, toolIds] of Object.entries(builtinBindings)) {
    for (const toolId of toolIds) insertBinding.run(agentId, toolId, now);
  }
  // Preserve historical UX tool rows in the migrated registry, but never re-enable their execution.
  const insertLegacyBinding = db.prepare("INSERT OR IGNORE INTO agent_tool_bindings(agent_id,tool_id,enabled,bound_by_agent_id,created_at) VALUES('ux-intelligence',?,?, 'commander', ?)");
  for (const toolId of ["ux.telemetry.read", "ux.feedback.aggregate"]) {
    insertLegacyBinding.run(toolId, 0, now);
  }
  // Keep legacy UX records, but disable further execution of those old tools.
  db.prepare("UPDATE agent_tools SET enabled=0,updated_at=? WHERE tool_id IN ('ux.telemetry.read','ux.feedback.aggregate')").run(now);
  db.prepare("UPDATE agent_tool_bindings SET enabled=0 WHERE agent_id='ux-intelligence' AND tool_id IN ('ux.telemetry.read','ux.feedback.aggregate')").run();

  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try { const result = fn(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  function agentRow(agentId) {
    const row = db.prepare("SELECT * FROM agent_registry WHERE agent_id=?").get(agentId);
    if (!row) throw fail("agent_not_found", "The requested agent does not exist.", 404);
    return row;
  }
  function hasPermission(agentId, permission) {
    const row = agentRow(agentId);
    if (row.status === "paused") throw fail("agent_paused", "This agent is paused.", 409);
    const permissions = json(row.permissions_json) ?? [];
    if (!permissions.includes(permission)) throw fail("permission_denied", "Agent " + agentId + " does not have permission " + permission + ".", 403);
    return row;
  }
  function writeTrace(event) {
    const traceId = id("trc");
    const createdAt = iso(event.createdAt ?? new Date(), "created_at");
    db.prepare("INSERT INTO agent_trace(trace_id,mission_id,task_id,agent_id,event_type,summary,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(traceId, event.missionId ?? null, event.taskId ?? null, event.agentId ?? null,
        clean(event.eventType, 80, "event_type"), clean(event.summary, 500, "summary"),
        objectJson(event.details ?? {}, "trace_details", 12_000), createdAt);
    return traceId;
  }
  function interruptOpenToolInvocations(runId, finishedAt, errorCode = "run_interrupted") {
    const rows = db.prepare("SELECT * FROM agent_tool_invocations WHERE run_id=? AND status='running'").all(runId);
    for (const row of rows) {
      const elapsed = Math.max(0, Date.parse(finishedAt) - Date.parse(row.started_at));
      const durationMs = Math.min(3_600_000, Number.isFinite(elapsed) ? elapsed : 0);
      db.prepare("UPDATE agent_tool_invocations SET status='interrupted',finished_at=?,duration_ms=?,error_code=? WHERE invocation_id=? AND status='running'")
        .run(finishedAt, durationMs, errorCode, row.invocation_id);
      writeTrace({
        missionId: row.mission_id, taskId: row.task_id, agentId: row.agent_id,
        eventType: "tool.invocation_interrupted",
        summary: "Tool invocation ended without a persisted terminal result.",
        details: { invocationId: row.invocation_id, runId: row.run_id, toolId: row.tool_id, errorCode },
        createdAt: finishedAt,
      });
    }
    return rows.length;
  }
  function missionRow(missionId) {
    const row = db.prepare("SELECT * FROM missions WHERE mission_id=?").get(missionId);
    if (!row) throw fail("mission_not_found", "Mission was not found.", 404);
    return row;
  }
  function taskRow(taskId) {
    const row = db.prepare("SELECT * FROM agent_tasks WHERE task_id=?").get(taskId);
    if (!row) throw fail("task_not_found", "Task was not found.", 404);
    return row;
  }

  function listAgents() {
    return db.prepare("SELECT * FROM agent_registry ORDER BY CASE agent_id WHEN 'commander' THEN 0 ELSE 1 END, agent_id").all().map(parseAgent);
  }
  function syncLocalModels(input = {}) {
    const inspectedByAgentId = clean(input.inspectedByAgentId ?? "commander", 80, "inspected_by_agent_id");
    hasPermission(inspectedByAgentId, "models.manage");
    const models = Array.isArray(input.models) ? input.models.slice(0, 50) : [];
    const now = iso(options.now ? options.now() : new Date(), "verified_at");
    const ollamaVersion = typeof input.ollamaVersion === "string" ? input.ollamaVersion.slice(0, 80) : null;
    transaction(() => {
      db.prepare("UPDATE local_model_registry SET installed=0,last_verified_at=?").run(now);
      const upsert = db.prepare("INSERT INTO local_model_registry(model_name,size_bytes,digest,modified_at,family,parameter_size,quantization_level,details_json,installed,first_seen_at,last_seen_at,last_verified_at) VALUES(?,?,?,?,?,?,?, ?,1,?,?,?) ON CONFLICT(model_name) DO UPDATE SET size_bytes=excluded.size_bytes,digest=excluded.digest,modified_at=excluded.modified_at,family=excluded.family,parameter_size=excluded.parameter_size,quantization_level=excluded.quantization_level,details_json=excluded.details_json,installed=1,last_seen_at=excluded.last_seen_at,last_verified_at=excluded.last_verified_at");
      for (const raw of models) {
        const model = raw && typeof raw === "object" ? raw : {};
        const modelName = clean(model.name, 160, "model_name");
        const size = Number.isSafeInteger(model.size) && model.size >= 0 ? model.size : null;
        const digest = typeof model.digest === "string" ? model.digest.slice(0, 160) : null;
        const modifiedAt = typeof model.modifiedAt === "string" ? iso(model.modifiedAt, "model_modified_at") : null;
        const details = objectJson(model.details ?? {}, "model_details", 8_000);
        const family = typeof model.family === "string" ? model.family.slice(0, 80) : null;
        const parameterSize = typeof model.parameterSize === "string" ? model.parameterSize.slice(0, 40) : null;
        const quantization = typeof model.quantizationLevel === "string" ? model.quantizationLevel.slice(0, 40) : null;
        upsert.run(modelName, size, digest, modifiedAt, family, parameterSize, quantization, details, now, now, now);
      }
      db.prepare("INSERT INTO model_centre_status(singleton,connected,origin,ollama_version,checked_at,host_profile_json,error) VALUES(1,1,?,?,?,?,NULL) ON CONFLICT(singleton) DO UPDATE SET connected=1,origin=excluded.origin,ollama_version=excluded.ollama_version,checked_at=excluded.checked_at,host_profile_json=excluded.host_profile_json,error=NULL")
        .run(clean(input.origin ?? "http://127.0.0.1:11434", 100, "ollama_origin"), ollamaVersion, now, objectJson(input.hostProfile ?? {}, "host_profile", 8_000));
      writeTrace({ agentId: inspectedByAgentId, eventType: "model.registry_synced", summary: "Updated the installed local model inventory from the local Ollama runtime.", details: { modelCount: models.length, ollamaVersion }, createdAt: now });
    });
    return listLocalModels();
  }
  function recordModelCentreFailure(input = {}) {
    const inspectedByAgentId = clean(input.inspectedByAgentId ?? "commander", 80, "inspected_by_agent_id");
    hasPermission(inspectedByAgentId, "models.manage");
    const now = iso(options.now ? options.now() : new Date(), "checked_at");
    const origin = clean(input.origin ?? "http://127.0.0.1:11434", 100, "ollama_origin");
    const error = clean(input.error ?? "Local Ollama is unavailable.", 500, "ollama_error");
    db.prepare("INSERT INTO model_centre_status(singleton,connected,origin,ollama_version,checked_at,host_profile_json,error) VALUES(1,0,?,NULL,?,?,?) ON CONFLICT(singleton) DO UPDATE SET connected=0,origin=excluded.origin,checked_at=excluded.checked_at,host_profile_json=excluded.host_profile_json,error=excluded.error")
      .run(origin, now, objectJson(input.hostProfile ?? {}, "host_profile", 8_000), error);
    writeTrace({ agentId: inspectedByAgentId, eventType: "model.runtime_unavailable", summary: "Local Ollama was unavailable; no cloud fallback was attempted.", details: { error }, createdAt: now });
    return getModelCentreStatus();
  }
  function listLocalModels() {
    return db.prepare("SELECT * FROM local_model_registry ORDER BY model_name").all().map(row => ({
      modelName: row.model_name, sizeBytes: row.size_bytes, digest: row.digest, modifiedAt: row.modified_at,
      family: row.family, parameterSize: row.parameter_size, quantizationLevel: row.quantization_level,
      details: json(row.details_json) ?? {}, installed: Boolean(row.installed),
      firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at, lastVerifiedAt: row.last_verified_at,
    }));
  }
  function getModelCentreStatus() {
    const row = db.prepare("SELECT * FROM model_centre_status WHERE singleton=1").get();
    if (!row) return { connected: false, origin: "http://127.0.0.1:11434", ollamaVersion: null, checkedAt: null, hostProfile: {}, error: "Local Ollama has not been inspected yet." };
    return { connected: Boolean(row.connected), origin: row.origin, ollamaVersion: row.ollama_version, checkedAt: row.checked_at, hostProfile: json(row.host_profile_json) ?? {}, error: row.error };
  }
  function assignModel(input = {}) {
    const assignedByAgentId = clean(input.assignedByAgentId ?? "commander", 80, "assigned_by_agent_id");
    hasPermission(assignedByAgentId, "models.manage");
    const agentId = clean(input.agentId, 80, "agent_id");
    const agent = agentRow(agentId);
    if (agent.status === "paused") throw fail("agent_paused", "Cannot assign a model to a paused agent.", 409);
    const modelName = clean(input.modelName, 160, "model_name");
    const model = db.prepare("SELECT * FROM local_model_registry WHERE model_name=? AND installed=1").get(modelName);
    if (!model) throw fail("model_not_installed", "Only a model verified as installed by the local Ollama registry can be assigned.", 409);
    const role = clean(input.assignmentRole ?? agent.role, 120, "assignment_role");
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("INSERT INTO agent_model_assignments(agent_id,model_name,assignment_role,assigned_by_agent_id,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET model_name=excluded.model_name,assignment_role=excluded.assignment_role,assigned_by_agent_id=excluded.assigned_by_agent_id,updated_at=excluded.updated_at")
      .run(agentId, modelName, role, assignedByAgentId, now);
    writeTrace({ agentId: assignedByAgentId, eventType: "model.assignment_changed", summary: "Commander assigned an installed local model to a specialist.", details: { targetAgentId: agentId, modelName, assignmentRole: role }, createdAt: now });
    return listModelAssignments().find(item => item.agentId === agentId);
  }
  function listModelAssignments() {
    const rows = db.prepare("SELECT a.*,m.installed FROM agent_model_assignments a LEFT JOIN local_model_registry m ON m.model_name=a.model_name ORDER BY a.agent_id").all();
    const byAgent = new Map(rows.map(row => [row.agent_id, { agentId: row.agent_id, modelName: row.model_name, assignmentRole: row.assignment_role, assignedByAgentId: row.assigned_by_agent_id, updatedAt: row.updated_at, modelAvailable: Boolean(row.installed) }]));
    return listAgents().map(agent => byAgent.get(agent.agentId) ?? { agentId: agent.agentId, modelName: null, assignmentRole: agent.role, assignedByAgentId: null, updatedAt: null, modelAvailable: false });
  }
  function recordModelInvocation(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    const purpose = input.purpose ?? "agent_task";
    if (purpose === "learning.review") {
      if (agentId !== "evolution-agent") throw fail("permission_denied", "Only Evolution Agent can record learning-review model invocations.", 403);
      hasPermission(agentId, "learning.review");
      hasPermission(agentId, "learning.model.invoke");
    } else if (purpose === "agent_task") {
      hasPermission(agentId, "tasks.execute");
    } else {
      throw fail("invalid_model_invocation_purpose", "Model invocation purpose must be agent_task or learning.review.");
    }
    const modelName = clean(input.modelName, 160, "model_name");
    if (!db.prepare("SELECT 1 AS found FROM local_model_registry WHERE model_name=? AND installed=1").get(modelName)) {
      throw fail("model_not_installed", "Inference records must refer to an installed local model.", 409);
    }
    if (!["succeeded", "failed"].includes(input.status)) throw fail("invalid_model_run_status", "Model invocation status must be succeeded or failed.");
    const sourceRuntime = input.sourceRuntime ?? "node-agent-os";
    if (!["node-agent-os", "browser-agent-os", "entity-core"].includes(sourceRuntime)) {
      throw fail("invalid_source_runtime", "Model invocation source runtime is not registered.");
    }
    const sourceTaskId = input.sourceTaskId == null || input.sourceTaskId === ""
      ? null : clean(input.sourceTaskId, 240, "source_task_id");
    const sourceStepId = input.sourceStepId == null || input.sourceStepId === ""
      ? null : clean(input.sourceStepId, 240, "source_step_id");
    if (sourceStepId && !sourceTaskId) throw fail("invalid_source_step", "A model step reference requires its source task reference.");
    const providerId = clean(input.providerId ?? "node-agent-os.local-model-centre", 100, "provider_id");
    const providerKind = input.providerKind ?? "other_local";
    if (!["local_ollama", "local_llama_cpp", "browser_webllm", "local_agent_os", "browser-local", "local-companion", "other_local"].includes(providerKind)) {
      throw fail("invalid_provider_kind", "Model invocation provider kind is not registered.");
    }
    const executionLocation = input.executionLocation ?? (sourceRuntime === "entity-core" ? "paired-local-device" : "node-local");
    if (!["node-local", "browser", "paired-local-device", "other-local"].includes(executionLocation)) {
      throw fail("invalid_execution_location", "Model invocation execution location is not registered.");
    }
    const promptTemplateId = input.promptTemplateId == null || input.promptTemplateId === ""
      ? (purpose === "learning.review" ? "node-agent-os.evolution-review.v1" : "node-agent-os.agent-task.v1")
      : clean(input.promptTemplateId, 180, "prompt_template_id");
    const promptHash = typeof input.promptHash === "string" && /^(?:sha256:)?[a-f0-9]{64}$/i.test(input.promptHash)
      ? "sha256:" + input.promptHash.replace(/^sha256:/i, "").toLowerCase()
      : null;
    const inputContractId = clean(input.inputContractId ?? "node-agent-os_model-centre_structured-chat_v1", 180, "input_contract_id");
    const outputContractId = input.outputContractId == null || input.outputContractId === ""
      ? null : clean(input.outputContractId, 180, "output_contract_id");
    const safetyDisposition = input.safetyDisposition ?? "not_evaluated";
    if (!["permitted", "blocked", "requires_review", "not_evaluated"].includes(safetyDisposition)) {
      throw fail("invalid_safety_disposition", "Model invocation safety disposition is not registered.");
    }
    const usage = input.usage && typeof input.usage === "object" && !Array.isArray(input.usage) ? input.usage : {};
    const usageJson = objectJson(usage, "model_usage", 4000);
    const outputHash = typeof input.outputHash === "string" && /^(?:sha256:)?[a-f0-9]{64}$/i.test(input.outputHash)
      ? "sha256:" + input.outputHash.replace(/^sha256:/i, "").toLowerCase()
      : null;
    // Provider diagnostics can contain URLs, paths or sensitive request metadata.
    // Persist only the bounded generic errorCode; never retain raw provider text.
    const error = null;
    if (input.status === "succeeded" && !outputHash) {
      throw fail("invalid_model_output_hash", "Successful model invocations require an output SHA-256 hash.");
    }
    const errorCode = input.status === "failed"
      ? (typeof input.errorCode === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(input.errorCode) ? input.errorCode : "inference_failed")
      : null;
    const durationMs = Number.isFinite(Number(input.durationMs))
      ? Math.max(0, Math.min(3_600_000, Number(input.durationMs)))
      : null;
    const runId = id("infer");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO model_inference_runs(run_id,agent_id,model_name,status,usage_json,output_hash,error,created_at,source_runtime,source_task_id,source_step_id,provider_id,provider_kind,execution_location,prompt_template_id,prompt_hash,input_contract_id,output_contract_id,duration_ms,purpose,safety_disposition,error_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(runId, agentId, modelName, input.status, usageJson, outputHash, error, now,
        sourceRuntime, sourceTaskId, sourceStepId, providerId, providerKind, executionLocation,
        promptTemplateId, promptHash, inputContractId, outputContractId, durationMs, purpose, safetyDisposition, errorCode);
    writeTrace({
      agentId,
      eventType: input.status === "succeeded" ? "model.inference_succeeded" : "model.inference_failed",
      summary: input.status === "succeeded" ? "Recorded a local model invocation without retaining its prompt or response." : "Recorded a failed local model invocation.",
      details: {
        runId, sourceRuntime, sourceTaskId, sourceStepId, modelName, providerId, providerKind,
        executionLocation, promptTemplateId, promptHash, inputContractId, outputContractId,
        usage, outputHash, durationMs, purpose, safetyDisposition, errorCode,
      },
      createdAt: now,
    });
    return {
      runId, agentId, modelName, status: input.status, usage, outputHash, error, createdAt: now,
      sourceRuntime, sourceTaskId, sourceStepId, providerId, providerKind, executionLocation,
      promptTemplateId, promptHash, inputContractId, outputContractId, durationMs,
      purpose, safetyDisposition, errorCode,
    };
  }
  function listModelInvocations(input = {}) {
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const missionId = input.missionId == null || input.missionId === ""
      ? null : clean(input.missionId, 100, "mission_id");
    const rows = missionId
      ? db.prepare("SELECT m.* FROM model_inference_runs m JOIN agent_tasks t ON t.task_id=m.source_task_id WHERE t.mission_id=? ORDER BY m.created_at DESC LIMIT ?").all(missionId, limit)
      : input.agentId
        ? db.prepare("SELECT * FROM model_inference_runs WHERE agent_id=? ORDER BY created_at DESC LIMIT ?").all(input.agentId, limit)
        : db.prepare("SELECT * FROM model_inference_runs ORDER BY created_at DESC LIMIT ?").all(limit);
    return rows.map(row => ({
      runId: row.run_id, agentId: row.agent_id, modelName: row.model_name, status: row.status,
      usage: json(row.usage_json) ?? {}, outputHash: row.output_hash,
      error: row.error ? "Provider diagnostics are redacted; see errorCode." : null,
      createdAt: row.created_at,
      sourceRuntime: row.source_runtime ?? "node-agent-os",
      sourceTaskId: row.source_task_id ?? null,
      sourceStepId: row.source_step_id ?? null,
      providerId: row.provider_id ?? "node-agent-os.local-model-centre",
      providerKind: row.provider_kind ?? "other_local",
      executionLocation: row.execution_location ?? "node-local",
      promptTemplateId: row.prompt_template_id ?? null,
      promptHash: row.prompt_hash ?? null,
      inputContractId: row.input_contract_id ?? "node-agent-os_model-centre_structured-chat_v1",
      outputContractId: row.output_contract_id ?? null,
      durationMs: row.duration_ms ?? null,
      purpose: row.purpose ?? "agent_task",
      safetyDisposition: row.safety_disposition ?? "not_evaluated",
      errorCode: row.error_code ?? null,
    }));
  }
  function listTaskModelEvidence(input = {}) {
    const requestedByAgentId = clean(input.requestedByAgentId ?? "commander", 80, "requested_by_agent_id");
    hasPermission(requestedByAgentId, "models.manage");
    const taskId = clean(input.taskId, 240, "task_id");
    const row = db.prepare("SELECT * FROM agent_tasks WHERE task_id=?").get(taskId);
    if (!row) throw fail("task_not_found", "The requested task was not found.", 404);
    const task = parseTask(row);
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const invocationRows = db.prepare(
      "SELECT * FROM model_inference_runs WHERE source_runtime='node-agent-os' AND source_task_id=? AND purpose='agent_task' ORDER BY created_at DESC LIMIT ?",
    ).all(taskId, limit);
    const records = [];
    let rejectedInvocationCount = 0;
    for (const invocation of invocationRows) {
      try {
        records.push(createModelEvidenceProjection({
          sourceRuntime: "node-agent-os",
          task,
          invocation: {
            invocationId: invocation.run_id,
            sourceRuntime: invocation.source_runtime ?? "node-agent-os",
            sourceTaskId: invocation.source_task_id,
            sourceStepId: invocation.source_step_id,
            agentId: invocation.agent_id,
            providerId: invocation.provider_id ?? "node-agent-os.local-model-centre",
            providerKind: invocation.provider_kind ?? "other_local",
            modelId: invocation.model_name,
            status: invocation.status,
            durationMs: invocation.duration_ms,
            recordedAt: invocation.created_at,
          },
        }));
      } catch {
        // Old, unlinked, incomplete or mismatched rows remain in history but are
        // never promoted to task-scoped model evidence.
        rejectedInvocationCount += 1;
      }
    }
    const now = input.now ?? (options.now ? options.now() : new Date());
    const cohorts = groupModelEvidenceByCohort(records, {
      now,
      ...(input.maxAgeDays === undefined ? {} : { maxAgeDays: input.maxAgeDays }),
    });
    const eligibleRecordCount = cohorts.reduce((total, cohort) => total + cohort.records.length, 0);
    const isTerminal = ["completed", "failed", "cancelled", "expired"].includes(task.status);
    const complexityStatus = normalizeModelTaskComplexity(task.complexity);
    return {
      sourceRuntime: "node-agent-os",
      taskId: task.taskId,
      agentId: task.agentId,
      taskType: task.taskType,
      taskStatus: task.status,
      complexity: complexityStatus,
      recordCount: records.length,
      eligibleRecordCount,
      rejectedInvocationCount,
      records,
      cohorts,
      cohortStatus: !isTerminal ? "awaiting_terminal_task"
        : complexityStatus === "unclassified" ? "unclassified"
        : eligibleRecordCount > 0 ? "available" : "insufficient_recent_evidence",
    };
  }
  function listTaskModelEvidenceCohort(input = {}) {
    const requestedByAgentId = clean(input.requestedByAgentId ?? "commander", 80, "requested_by_agent_id");
    hasPermission(requestedByAgentId, "models.manage");

    const agentId = clean(input.agentId, 80, "agent_id");
    if (!listAgents().some(agent => agent.agentId === agentId)) {
      throw fail("agent_not_found", "The requested model evidence agent was not found.", 404);
    }
    const taskType = clean(input.taskType, 80, "task_type");
    if (!isModelEvidenceTaskAssignment("node-agent-os", agentId, taskType)) {
      throw fail("invalid_task_profile", "Task type is not registered for the selected Node Agent OS role.");
    }
    const complexity = input.complexity ?? "unclassified";
    if (!["routine", "standard", "complex", "unclassified"].includes(complexity)) {
      throw fail("invalid_task_complexity", "Task complexity must be routine, standard, complex or unclassified.");
    }
    const providerId = clean(input.providerId ?? "node-agent-os.local-model-centre", 100, "provider_id");
    if (!providerId.startsWith("node-agent-os.")) {
      throw fail("invalid_provider_id", "Node Agent OS evidence must use a registered Node-owned provider ID.");
    }
    const providerKind = input.providerKind ?? "local_ollama";
    if (!["local_ollama", "local_llama_cpp"].includes(providerKind)) {
      throw fail("invalid_provider_kind", "Node Agent OS cohort evidence supports only local Ollama or llama.cpp providers.");
    }

    const maxAgeDays = input.maxAgeDays ?? 30;
    if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > 30) {
      throw fail("invalid_evidence_freshness", "Evidence freshness must be an integer from 1 to 30 days.");
    }
    const taskLimit = input.taskLimit ?? 50;
    if (!Number.isInteger(taskLimit) || taskLimit < 1 || taskLimit > 50) {
      throw fail("invalid_task_limit", "Evidence history is limited to 1 through 50 terminal tasks.");
    }
    const nowValue = input.now ?? (options.now ? options.now() : new Date());
    const nowTimestamp = new Date(nowValue).getTime();
    if (!Number.isFinite(nowTimestamp)) throw fail("invalid_evidence_time", "Evidence reference time must be valid.");
    const now = new Date(nowTimestamp).toISOString();
    const cutoff = new Date(nowTimestamp - maxAgeDays * 24 * 60 * 60 * 1000).toISOString();

    // Completed tasks count only after independent Risk Auditor verification.
    // Failed/cancelled/expired work remains visible as a terminal outcome.
    const taskRows = db.prepare(
      "SELECT * FROM agent_tasks WHERE agent_id=? AND task_type=? AND COALESCE(complexity,'unclassified')=? AND COALESCE(json_extract(input_json,'$.taskPurpose'),'')<>'model_task_benchmark' AND status IN ('completed','failed','cancelled','expired') AND (status<>'completed' OR (verification_status='passed' AND EXISTS (SELECT 1 FROM task_verification_receipts receipt WHERE receipt.target_task_id=agent_tasks.task_id AND receipt.target_artifact_hash=agent_tasks.output_hash AND receipt.passed=1 AND receipt.created_at>=? AND receipt.created_at<=?))) AND COALESCE(completed_at,updated_at)>=? AND COALESCE(completed_at,updated_at)<=? ORDER BY COALESCE(completed_at,updated_at) DESC,task_id ASC LIMIT ?",
    ).all(agentId, taskType, complexity, cutoff, now, cutoff, now, taskLimit);

    const invocationQuery = db.prepare(
      "SELECT * FROM model_inference_runs WHERE source_runtime='node-agent-os' AND source_task_id=? AND agent_id=? AND purpose='agent_task' AND provider_id=? AND provider_kind=? AND created_at>=? AND created_at<=? ORDER BY created_at DESC,run_id ASC LIMIT 10",
    );
    const records = [];
    let rejectedInvocationCount = 0;
    let tasksWithoutModelInvocationCount = 0;

    for (const row of taskRows) {
      const task = parseTask(row);
      const invocationRows = invocationQuery.all(
        task.taskId, agentId, providerId, providerKind, cutoff, now,
      );
      if (!invocationRows.length) tasksWithoutModelInvocationCount += 1;
      for (const invocation of invocationRows) {
        try {
          records.push(createModelEvidenceProjection({
            sourceRuntime: "node-agent-os",
            task,
            invocation: {
              invocationId: invocation.run_id,
              sourceRuntime: invocation.source_runtime,
              sourceTaskId: invocation.source_task_id,
              sourceStepId: invocation.source_step_id,
              agentId: invocation.agent_id,
              providerId: invocation.provider_id,
              providerKind: invocation.provider_kind,
              modelId: invocation.model_name,
              status: invocation.status,
              durationMs: invocation.duration_ms,
              recordedAt: invocation.created_at,
            },
          }));
        } catch {
          rejectedInvocationCount += 1;
        }
      }
    }

    const cohorts = groupModelEvidenceByCohort(records, {
      now,
      maxAgeDays,
    });
    const eligibleRecordCount = cohorts.reduce((total, cohort) => total + cohort.records.length, 0);
    const distinctTaskCount = new Set(
      cohorts.flatMap(cohort => cohort.records.map(record => record.sourceTaskId)),
    ).size;
    return {
      sourceRuntime: "node-agent-os",
      agentId,
      taskType,
      taskProfileId: "agent-task:" + taskType,
      complexity,
      providerId,
      providerKind,
      evidenceWindowDays: maxAgeDays,
      terminalTaskCount: taskRows.length,
      tasksWithoutModelInvocationCount,
      recordCount: records.length,
      eligibleRecordCount,
      distinctTaskCount,
      rejectedInvocationCount,
      records,
      cohorts,
      historyLimit: {
        maxTerminalTasks: taskLimit,
        maxInvocationsPerTask: 10,
        maxTotalInvocations: taskLimit * 10,
      },
      verificationBoundary: "completed_tasks_require_risk_auditor_pass",
    };
  }

  function recordModelBenchmark(input = {}) {
    const recordedByAgentId = clean(input.recordedByAgentId ?? "commander", 80, "recorded_by_agent_id");
    hasPermission(recordedByAgentId, "models.manage");
    const modelName = clean(input.modelName, 160, "model_name");
    if (!db.prepare("SELECT 1 AS found FROM local_model_registry WHERE model_name=? AND installed=1").get(modelName)) {
      throw fail("model_not_installed", "Benchmark records can be stored only for an installed local model.", 409);
    }
    const checksPassed = Number(input.checksPassed), checksTotal = Number(input.checksTotal);
    if (!Number.isInteger(checksPassed) || !Number.isInteger(checksTotal) || checksTotal < 1 || checksPassed < 0 || checksPassed > checksTotal) {
      throw fail("invalid_benchmark_counts", "Benchmark check counts are invalid.");
    }
    const status = input.status;
    if (!["passed", "needs_review", "failed"].includes(status)) throw fail("invalid_benchmark_status", "Unsupported benchmark status.");
    const duration = Number.isFinite(input.durationMs) && input.durationMs >= 0 ? input.durationMs : null;
    const promptTokens = Number.isInteger(input.promptTokens) && input.promptTokens >= 0 ? input.promptTokens : null;
    const generatedTokens = Number.isInteger(input.generatedTokens) && input.generatedTokens >= 0 ? input.generatedTokens : null;
    const resultsJson = objectJson(input.results ?? {}, "benchmark_results", 24_000);
    const benchmarkId = id("bench");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO model_benchmark_runs(benchmark_id,model_name,status,checks_passed,checks_total,duration_ms,prompt_tokens,generated_tokens,results_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(benchmarkId, modelName, status, checksPassed, checksTotal, duration, promptTokens, generatedTokens, resultsJson, now);
    writeTrace({ agentId: recordedByAgentId, eventType: "model.benchmark_recorded", summary: "Stored a deterministic local model benchmark record.", details: { benchmarkId, modelName, status, checksPassed, checksTotal, durationMs: duration }, createdAt: now });
    return listModelBenchmarks({ modelName, limit: 1 })[0];
  }
  function listModelBenchmarks(input = {}) {
    const limit = Math.max(1, Math.min(100, Number.isInteger(input.limit) ? input.limit : 50));
    const modelName = input.modelName ? clean(input.modelName, 160, "model_name") : null;
    const rows = modelName
      ? db.prepare("SELECT * FROM model_benchmark_runs WHERE model_name=? ORDER BY created_at DESC LIMIT ?").all(modelName, limit)
      : db.prepare("SELECT * FROM model_benchmark_runs ORDER BY created_at DESC LIMIT ?").all(limit);
    return rows.map(row => ({ benchmarkId: row.benchmark_id, modelName: row.model_name, status: row.status, checksPassed: row.checks_passed, checksTotal: row.checks_total, durationMs: row.duration_ms, promptTokens: row.prompt_tokens, generatedTokens: row.generated_tokens, results: json(row.results_json) ?? {}, createdAt: row.created_at }));
  }
  function setAgentStatus(input = {}) {
    const actorId = clean(input.updatedByAgentId ?? "commander", 80, "updated_by_agent_id");
    hasPermission(actorId, "tools.manage");
    const targetId = clean(input.agentId, 80, "agent_id");
    const status = input.status;
    if (!["registered", "active", "paused"].includes(status)) throw fail("invalid_agent_status", "Agent status must be registered, active or paused.");
    agentRow(targetId);
    if (targetId === "commander" && status === "paused") throw fail("commander_cannot_pause_itself", "The Commander cannot pause itself through the Agent OS.");
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("UPDATE agent_registry SET status=?,updated_at=? WHERE agent_id=?").run(status, now, targetId);
    writeTrace({ agentId: actorId, eventType: "agent.status_changed", summary: "Commander changed a registered agent's operating status.", details: { targetAgentId: targetId, status }, createdAt: now });
    return parseAgent(agentRow(targetId));
  }
  function listTools(agentId) {
    if (agentId) {
      const agent = parseAgent(agentRow(agentId));
      const permissions = new Set(agent.permissions);
      return db.prepare("SELECT t.*,b.enabled AS binding_enabled FROM agent_tools t JOIN agent_tool_bindings b ON b.tool_id=t.tool_id WHERE b.agent_id=? ORDER BY t.tool_id")
        .all(agentId).map(row => ({
          toolId: row.tool_id, name: row.name, description: row.description, agentIds: [agentId],
          inputSchema: json(row.input_schema_json), permissionKey: row.permission_key,
          domain: row.domain, version: row.version,
          enabled: Boolean(agent.status !== "paused" && row.enabled && row.binding_enabled && permissions.has(row.permission_key)),
        }));
    }
    const agentsByTool = new Map();
    for (const binding of db.prepare("SELECT agent_id,tool_id FROM agent_tool_bindings ORDER BY agent_id,tool_id").all()) {
      const agentIds = agentsByTool.get(binding.tool_id) ?? [];
      agentIds.push(binding.agent_id);
      agentsByTool.set(binding.tool_id, agentIds);
    }
    return db.prepare("SELECT * FROM agent_tools ORDER BY tool_id").all().map(row => ({
      toolId: row.tool_id, name: row.name, description: row.description,
      agentIds: agentsByTool.get(row.tool_id) ?? [],
      inputSchema: json(row.input_schema_json), permissionKey: row.permission_key,
      domain: row.domain, version: row.version, enabled: Boolean(row.enabled),
    }));
  }
  function authorizeToolInvocation(agentId, toolId) {
    const agent = agentRow(clean(agentId, 80, "agent_id"));
    if (agent.status === "paused") throw fail("agent_paused", "Paused agents cannot invoke tools.", 409);
    const tool = db.prepare("SELECT * FROM agent_tools WHERE tool_id=?").get(clean(toolId, 100, "tool_id"));
    if (!tool) throw fail("tool_not_found", "The requested tool is not registered.", 404);
    const permissions = json(agent.permissions_json) ?? [];
    if (!permissions.includes(tool.permission_key)) {
      throw fail("permission_denied", "The agent no longer has the permission required by this tool.", 403);
    }
    if (!tool.enabled) throw fail("tool_not_enabled_for_agent", "The registered tool is disabled.", 403);
    const binding = db.prepare("SELECT enabled FROM agent_tool_bindings WHERE agent_id=? AND tool_id=?").get(agentId, tool.tool_id);
    if (!binding || !binding.enabled) throw fail("tool_not_enabled_for_agent", "The tool is not actively bound to this agent.", 403);
    const inputSchema = json(tool.input_schema_json);
    validateToolSchema(inputSchema);
    return {
      toolId: tool.tool_id, name: tool.name, description: tool.description,
      agentIds: [agentId], inputSchema, permissionKey: tool.permission_key,
      domain: tool.domain, version: tool.version, enabled: true,
    };
  }
  function toolInvocationRow(invocationId) {
    const row = db.prepare("SELECT * FROM agent_tool_invocations WHERE invocation_id=?").get(invocationId);
    if (!row) throw fail("tool_invocation_not_found", "Tool invocation record was not found.", 404);
    return row;
  }
  function startToolInvocation(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    const taskId = clean(input.taskId, 100, "task_id");
    const missionId = clean(input.missionId, 100, "mission_id");
    const runId = clean(input.runId, 100, "run_id");
    const toolId = clean(input.toolId, 100, "tool_id");
    const stepNumber = Number(input.stepNumber);
    if (!Number.isInteger(stepNumber) || stepNumber < 1 || stepNumber > 12) {
      throw fail("invalid_tool_step_number", "Tool invocation step number must be between 1 and 12.");
    }
    const skillId = input.skillId == null || input.skillId === "" ? null : clean(input.skillId, 100, "skill_id");
    const inputHash = sha256(objectJson(input.input ?? {}, "tool_invocation_input", 12_000));
    const now = iso(options.now ? options.now() : new Date(), "started_at");
    return transaction(() => {
      const tool = authorizeToolInvocation(agentId, toolId);
      const task = taskRow(taskId);
      if (task.agent_id !== agentId || task.mission_id !== missionId) {
        throw fail("tool_invocation_task_mismatch", "Tool invocation must match the assigned agent and mission.", 403);
      }
      if (task.status !== "running") throw fail("tool_invocation_task_not_running", "Tool invocation requires the assigned task to be running.", 409);
      const run = db.prepare("SELECT * FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=?").get(runId, taskId, agentId);
      if (!run || run.status !== "running") throw fail("tool_invocation_run_not_active", "Tool invocation requires this agent's active task run.", 409);
      if (task.lease_until && Date.parse(task.lease_until) <= Date.parse(now)) {
        throw fail("task_lease_expired", "An expired task lease cannot start a new tool invocation.", 409);
      }
      if (skillId) {
        const skill = listExecutableSkills(agentId).find(item => item.skillId === skillId && item.toolIds.includes(toolId));
        if (!skill) throw fail("skill_not_enabled_for_agent", "Tool invocation must use an approved, tested skill owned by this agent.", 403);
      }
      const invocationId = id("tinv");
      db.prepare("INSERT INTO agent_tool_invocations(invocation_id,task_id,mission_id,run_id,agent_id,tool_id,skill_id,step_number,tool_version,permission_key,executor_id,input_hash,status,started_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(invocationId, taskId, missionId, runId, agentId, toolId, skillId, stepNumber,
          tool.version, tool.permissionKey, tool.toolId, inputHash, "running", now);
      writeTrace({
        missionId, taskId, agentId, eventType: "tool.invocation_started",
        summary: "Started a role-authorized tool invocation.",
        details: { invocationId, runId, toolId, stepNumber, skillId, toolVersion: tool.version, permissionKey: tool.permissionKey, inputHash },
        createdAt: now,
      });
      return parseToolInvocation(toolInvocationRow(invocationId));
    });
  }
  function completeToolInvocation(input = {}) {
    const invocationId = clean(input.invocationId, 100, "tool_invocation_id");
    const agentId = clean(input.agentId, 80, "agent_id");
    const outputHash = sha256(objectJson(input.output ?? {}, "tool_invocation_output", 12_000));
    const now = iso(options.now ? options.now() : new Date(), "finished_at");
    return transaction(() => {
      const row = toolInvocationRow(invocationId);
      if (row.agent_id !== agentId) throw fail("tool_invocation_owner_mismatch", "Only the owning agent can complete a tool invocation.", 403);
      if (row.status !== "running") throw fail("tool_invocation_not_running", "Only a running tool invocation can be completed.", 409);
      const run = db.prepare("SELECT status FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=?")
        .get(row.run_id, row.task_id, row.agent_id);
      const task = taskRow(row.task_id);
      if (!run || run.status !== "running" || task.status !== "running") {
        throw fail("tool_invocation_run_not_active", "A stale or closed task run cannot complete a tool invocation.", 409);
      }
      const elapsed = Math.max(0, Date.parse(now) - Date.parse(row.started_at));
      const durationMs = Math.min(3_600_000, Number.isFinite(elapsed) ? elapsed : 0);
      const changed = db.prepare("UPDATE agent_tool_invocations SET status='succeeded',output_hash=?,finished_at=?,duration_ms=? WHERE invocation_id=? AND status='running'")
        .run(outputHash, now, durationMs, invocationId).changes;
      if (changed !== 1) throw fail("tool_invocation_not_running", "Tool invocation was already closed.", 409);
      writeTrace({
        missionId: row.mission_id, taskId: row.task_id, agentId,
        eventType: "tool.invocation_succeeded",
        summary: "Tool invocation completed and its result hash was persisted.",
        details: { invocationId, runId: row.run_id, toolId: row.tool_id, stepNumber: row.step_number, outputHash, durationMs },
        createdAt: now,
      });
      return parseToolInvocation(toolInvocationRow(invocationId));
    });
  }
  function failToolInvocation(input = {}) {
    const invocationId = clean(input.invocationId, 100, "tool_invocation_id");
    const agentId = clean(input.agentId, 80, "agent_id");
    const errorCode = typeof input.errorCode === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(input.errorCode)
      ? input.errorCode : "tool_execution_failed";
    const now = iso(options.now ? options.now() : new Date(), "finished_at");
    return transaction(() => {
      const row = toolInvocationRow(invocationId);
      if (row.agent_id !== agentId) throw fail("tool_invocation_owner_mismatch", "Only the owning agent can fail a tool invocation.", 403);
      if (row.status !== "running") throw fail("tool_invocation_not_running", "Only a running tool invocation can be failed.", 409);
      const run = db.prepare("SELECT status FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=?")
        .get(row.run_id, row.task_id, row.agent_id);
      const task = taskRow(row.task_id);
      if (!run || run.status !== "running" || task.status !== "running") {
        throw fail("tool_invocation_run_not_active", "A stale or closed task run cannot fail a tool invocation.", 409);
      }
      const elapsed = Math.max(0, Date.parse(now) - Date.parse(row.started_at));
      const durationMs = Math.min(3_600_000, Number.isFinite(elapsed) ? elapsed : 0);
      const changed = db.prepare("UPDATE agent_tool_invocations SET status='failed',finished_at=?,duration_ms=?,error_code=? WHERE invocation_id=? AND status='running'")
        .run(now, durationMs, errorCode, invocationId).changes;
      if (changed !== 1) throw fail("tool_invocation_not_running", "Tool invocation was already closed.", 409);
      writeTrace({
        missionId: row.mission_id, taskId: row.task_id, agentId,
        eventType: "tool.invocation_failed",
        summary: "Tool invocation failed; raw executor diagnostics were not persisted.",
        details: { invocationId, runId: row.run_id, toolId: row.tool_id, stepNumber: row.step_number, errorCode, durationMs },
        createdAt: now,
      });
      return parseToolInvocation(toolInvocationRow(invocationId));
    });
  }
  function listToolInvocations(input = {}) {
    const limit = Math.max(1, Math.min(500, Number.isInteger(input.limit) ? input.limit : 200));
    const filters = [];
    const values = [];
    for (const [field, column] of [["runId", "run_id"], ["taskId", "task_id"], ["agentId", "agent_id"]]) {
      if (input[field] != null && input[field] !== "") {
        filters.push(column + "=?");
        values.push(clean(input[field], column === "agent_id" ? 80 : 100, field));
      }
    }
    const where = filters.length ? " WHERE " + filters.join(" AND ") : "";
    return db.prepare("SELECT * FROM agent_tool_invocations" + where + " ORDER BY started_at DESC LIMIT ?")
      .all(...values, limit).map(parseToolInvocation);
  }
  function registerTool(input = {}) {
    hasPermission(input.createdByAgentId ?? "commander", "tools.manage");
    const toolId = clean(input.toolId, 100, "tool_id");
    const name = clean(input.name, 120, "tool_name");
    const description = clean(input.description, 600, "tool_description");
    const permissionKey = clean(input.permissionKey, 80, "permission_key");
    const domain = input.domain;
    if (!["finance", "website"].includes(domain)) throw fail("tool_domain_not_allowed", "Tools must belong to the finance or first-party website domain.");
    const inputSchema = validateToolSchema(input.inputSchema ?? { type: "object", properties: {}, required: [], additionalProperties: false });
    const inputSchemaJson = objectJson(inputSchema, "tool_input_schema", 12_000);
    const version = clean(input.version ?? "1.0.0", 32, "tool_version");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO agent_tools(tool_id,name,description,input_schema_json,permission_key,domain,version,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?)")
      .run(toolId, name, description, inputSchemaJson, permissionKey, domain, version, now, now);
    writeTrace({ agentId: input.createdByAgentId ?? "commander", eventType: "tool.registered", summary: "Registered a disabled candidate tool definition.", details: { toolId, domain, permissionKey, version }, createdAt: now });
    return listTools().find(item => item.toolId === toolId);
  }
  function setToolEnabled(input = {}) {
    const actorId = clean(input.updatedByAgentId ?? "commander", 80, "updated_by_agent_id");
    hasPermission(actorId, "tools.manage");
    const toolId = clean(input.toolId, 100, "tool_id");
    if (typeof input.enabled !== "boolean") throw fail("invalid_tool_state", "enabled must be a boolean.");
    const row = db.prepare("SELECT * FROM agent_tools WHERE tool_id=?").get(toolId);
    if (!row) throw fail("tool_not_found", "Tool was not found.", 404);
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("UPDATE agent_tools SET enabled=?,updated_at=? WHERE tool_id=?").run(input.enabled ? 1 : 0, now, toolId);
    writeTrace({ agentId: actorId, eventType: "tool.status_changed", summary: input.enabled ? "Commander enabled a registered tool." : "Commander disabled a registered tool.", details: { toolId, enabled: input.enabled }, createdAt: now });
    return listTools().find(item => item.toolId === toolId);
  }
  function bindTool(input = {}) {
    const actorId = clean(input.updatedByAgentId ?? "commander", 80, "updated_by_agent_id");
    hasPermission(actorId, "tools.manage");
    const agentId = clean(input.agentId, 80, "agent_id");
    const agent = agentRow(agentId);
    const toolId = clean(input.toolId, 100, "tool_id");
    const tool = db.prepare("SELECT * FROM agent_tools WHERE tool_id=?").get(toolId);
    if (!tool) throw fail("tool_not_found", "Tool was not found.", 404);
    const permissions = json(agent.permissions_json) ?? [];
    if (!permissions.includes(tool.permission_key)) throw fail("agent_missing_tool_permission", "Agent lacks the permission required by this tool; permission escalation is not automatic.", 403);
    const enabled = input.enabled === true;
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("INSERT INTO agent_tool_bindings(agent_id,tool_id,enabled,bound_by_agent_id,created_at) VALUES(?,?,?,?,?) ON CONFLICT(agent_id,tool_id) DO UPDATE SET enabled=excluded.enabled,bound_by_agent_id=excluded.bound_by_agent_id")
      .run(agentId, toolId, enabled ? 1 : 0, actorId, now);
    writeTrace({ agentId: actorId, eventType: "tool.binding_changed", summary: "Commander changed a specialist tool binding.", details: { agentId, toolId, enabled }, createdAt: now });
    return listTools(agentId).find(item => item.toolId === toolId) ?? { agentId, toolId, enabled };
  }
  function proposeSkill(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "skills.propose");
    const name = clean(input.name, 120, "skill_name");
    const version = clean(input.version ?? "0.1.0", 32, "skill_version");
    const description = clean(input.description, 1000, "skill_description");
    const toolIds = Array.isArray(input.toolIds) ? [...new Set(input.toolIds.slice(0, 20).map(value => clean(value, 100, "tool_id")))] : [];
    if (!toolIds.length) throw fail("skill_requires_tools", "A proposed skill must list at least one existing tool binding.");
    for (const toolId of toolIds) {
      try {
        authorizeToolInvocation(agentId, toolId);
      } catch {
        throw fail("skill_tool_not_bound", "A proposed skill can use only tools that remain enabled and authorized for that agent.", 403);
      }
    }
    const skillId = id("skill");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO agent_skills(skill_id,agent_id,name,version,description,tool_ids_json,status,test_status,created_at,updated_at) VALUES(?,?,?,?,?,?,'candidate','pending',?,?)")
      .run(skillId, agentId, name, version, description, JSON.stringify(toolIds), now, now);
    writeTrace({ agentId, eventType: "skill.proposed", summary: "Agent proposed a candidate skill using only its current tool bindings.", details: { skillId, name, version, toolIds }, createdAt: now });
    return listSkills(agentId).find(item => item.skillId === skillId);
  }
  function buildSkillTestContext(skillId) {
    const cleanSkillId = clean(skillId, 100, "skill_id");
    const row = db.prepare("SELECT * FROM agent_skills WHERE skill_id=?").get(cleanSkillId);
    if (!row) throw fail("skill_not_found", "Skill candidate was not found.", 404);
    const agent = parseAgent(agentRow(row.agent_id));
    const toolIds = (json(row.tool_ids_json) ?? []).slice().sort();
    const tools = toolIds.map(toolId => {
      const tool = db.prepare("SELECT * FROM agent_tools WHERE tool_id=?").get(toolId);
      const binding = db.prepare("SELECT enabled,bound_by_agent_id FROM agent_tool_bindings WHERE agent_id=? AND tool_id=?").get(row.agent_id, toolId);
      if (!tool) {
        return {
          toolId, registered: false, name: null, description: null, inputSchema: null,
          permissionKey: null, domain: null, version: null, toolEnabled: false,
          bindingEnabled: false, boundByAgentId: null, permissionGranted: false,
        };
      }
      return {
        toolId, registered: true, name: tool.name, description: tool.description,
        inputSchema: json(tool.input_schema_json), permissionKey: tool.permission_key,
        domain: tool.domain, version: tool.version,
        toolEnabled: Boolean(tool.enabled), bindingEnabled: Boolean(binding?.enabled),
        boundByAgentId: binding?.bound_by_agent_id ?? null,
        permissionGranted: agent.permissions.includes(tool.permission_key),
      };
    });
    const skill = {
      skillId: row.skill_id, agentId: row.agent_id, name: row.name, version: row.version,
      description: row.description, toolIds,
    };
    const manifest = {
      schemaVersion: 1,
      agent: { agentId: agent.agentId, status: agent.status, permissions: agent.permissions.slice().sort() },
      skill,
      tools: tools.map(tool => ({
        toolId: tool.toolId, registered: tool.registered, name: tool.name,
        description: tool.description, inputSchema: tool.inputSchema,
        permissionKey: tool.permissionKey, domain: tool.domain, version: tool.version,
        toolEnabled: tool.toolEnabled, bindingEnabled: tool.bindingEnabled,
        boundByAgentId: tool.boundByAgentId, permissionGranted: tool.permissionGranted,
      })),
    };
    return { skill, agent, tools, manifestHash: sha256(JSON.stringify(manifest)) };
  }
  function getSkillRegistryTestContext(input = {}) {
    const testedByAgentId = clean(input.testedByAgentId ?? "commander", 80, "tested_by_agent_id");
    hasPermission(testedByAgentId, "tools.manage");
    return { ...buildSkillTestContext(input.skillId), testedByAgentId };
  }
  function latestSkillTestAttestation(skillId) {
    const row = db.prepare("SELECT * FROM skill_test_attestations WHERE skill_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(skillId);
    if (!row) return null;
    return {
      attestationId: row.attestation_id, skillId: row.skill_id,
      manifestHash: row.manifest_hash, suiteVersion: row.suite_version,
      status: row.status, report: json(row.report_json) ?? {},
      reportHash: row.report_hash, testedByAgentId: row.tested_by_agent_id,
      createdAt: row.created_at,
    };
  }
  function currentSkillTestAttestation(skillId) {
    const attestation = latestSkillTestAttestation(skillId);
    if (!attestation) return null;
    const current = buildSkillTestContext(skillId);
    return attestation.manifestHash === current.manifestHash ? attestation : null;
  }
  function recordSkillTestAttestation(input = {}) {
    const testedByAgentId = clean(input.testedByAgentId ?? "commander", 80, "tested_by_agent_id");
    hasPermission(testedByAgentId, "tools.manage");
    const context = buildSkillTestContext(input.skillId);
    if (input.manifestHash !== context.manifestHash) {
      throw fail("skill_manifest_changed", "The skill or one of its tool contracts changed during testing. Re-run the registry contract test.", 409);
    }
    const suiteVersion = clean(input.suiteVersion, 80, "skill_test_suite_version");
    const status = input.status;
    if (!["passed", "failed"].includes(status)) throw fail("invalid_skill_test_status", "Skill contract test status must be passed or failed.");
    const report = input.report;
    if (!report || typeof report !== "object" || Array.isArray(report)
      || report.schemaVersion !== 1 || report.testKind !== "tool_contract_preflight"
      || report.toolsInvoked !== false || report.remoteCallsMade !== false
      || report.executionLocation !== "node_local_agent_os"
      || !Array.isArray(report.checks) || report.checks.length !== context.tools.length) {
      throw fail("invalid_skill_test_report", "A skill test attestation must contain a bounded non-executing Node Agent OS contract report.");
    }
    const checksByTool = new Map();
    for (const check of report.checks) {
      if (!check || typeof check !== "object" || Array.isArray(check)
        || typeof check.toolId !== "string" || checksByTool.has(check.toolId)
        || !["registered","toolEnabled","bindingEnabled","permissionGranted","schemaValid","executorAvailable","authorizationAllowed","passed"].every(key => typeof check[key] === "boolean")) {
        throw fail("invalid_skill_test_report", "Each skill test check must contain one unique tool ID and explicit boolean contract results.");
      }
      const liveTool = context.tools.find(tool => tool.toolId === check.toolId);
      if (!liveTool
        || check.registered !== Boolean(liveTool.registered)
        || check.toolEnabled !== Boolean(liveTool.toolEnabled)
        || check.bindingEnabled !== Boolean(liveTool.bindingEnabled)
        || check.permissionGranted !== Boolean(liveTool.permissionGranted)) {
        throw fail("invalid_skill_test_report", "A skill test check does not match the current registered tool, binding and permission state.");
      }
      let liveSchemaValid = false;
      if (liveTool.registered && liveTool.inputSchema) {
        try { validateToolSchema(liveTool.inputSchema); liveSchemaValid = true; } catch { liveSchemaValid = false; }
      }
      let liveAuthorizationAllowed = false;
      if (liveTool.registered) {
        try { authorizeToolInvocation(context.skill.agentId, liveTool.toolId); liveAuthorizationAllowed = true; } catch { liveAuthorizationAllowed = false; }
      }
      if (check.schemaValid !== liveSchemaValid || check.authorizationAllowed !== liveAuthorizationAllowed) {
        throw fail("invalid_skill_test_report", "A skill test check does not match the current schema or live authorization result.");
      }
      const passed = check.registered && check.toolEnabled && check.bindingEnabled
        && check.permissionGranted && check.schemaValid && check.executorAvailable && check.authorizationAllowed;
      if (check.passed !== passed) throw fail("invalid_skill_test_report", "A skill test check has an inconsistent pass result.");
      checksByTool.set(check.toolId, check);
    }
    const expectedIds = context.tools.map(tool => tool.toolId).sort();
    if (JSON.stringify([...checksByTool.keys()].sort()) !== JSON.stringify(expectedIds)) {
      throw fail("invalid_skill_test_report", "Skill test checks must cover every tool in the skill exactly once.");
    }
    const checksPassed = context.tools.every(tool => {
      const check = checksByTool.get(tool.toolId);
      return Boolean(tool.registered && tool.toolEnabled && tool.bindingEnabled
        && tool.permissionGranted && check?.passed);
    });
    if (report.passed !== checksPassed || status !== (checksPassed ? "passed" : "failed")) {
      throw fail("invalid_skill_test_report", "The skill test status does not match its contract checks.");
    }
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    const attestationId = id("skilltest");
    const reportJson = objectJson(report, "skill_test_report", 8_000);
    const reportHash = sha256(reportJson);
    transaction(() => {
      db.prepare("INSERT INTO skill_test_attestations(attestation_id,skill_id,manifest_hash,suite_version,status,report_json,report_hash,tested_by_agent_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .run(attestationId, context.skill.skillId, context.manifestHash, suiteVersion, status, reportJson, reportHash, testedByAgentId, now);
      db.prepare("UPDATE agent_skills SET test_status=?,updated_at=? WHERE skill_id=?")
        .run(status, now, context.skill.skillId);
      writeTrace({
        agentId: testedByAgentId, eventType: "skill.contract_tested",
        summary: status === "passed"
          ? "Completed a non-executing skill contract preflight; every required tool has a valid schema, live binding, permission and trusted local adapter."
          : "Skill contract preflight failed; the skill remains unavailable until its tool contracts are corrected and re-tested.",
        details: { skillId: context.skill.skillId, attestationId, manifestHash: context.manifestHash, suiteVersion, status, reportHash },
        createdAt: now,
      });
    });
    return latestSkillTestAttestation(context.skill.skillId);
  }
  function listSkills(agentId) {
    if (agentId) agentRow(agentId);
    const rows = agentId
      ? db.prepare("SELECT * FROM agent_skills WHERE agent_id=? ORDER BY created_at DESC").all(agentId)
      : db.prepare("SELECT * FROM agent_skills ORDER BY created_at DESC").all();
    return rows.map(row => {
      const attestation = currentSkillTestAttestation(row.skill_id);
      return {
        skillId: row.skill_id, agentId: row.agent_id, name: row.name, version: row.version,
        description: row.description, toolIds: json(row.tool_ids_json) ?? [],
        status: row.status, testStatus: attestation?.status ?? "pending",
        testAttestation: attestation ? {
          attestationId: attestation.attestationId, manifestHash: attestation.manifestHash,
          suiteVersion: attestation.suiteVersion, reportHash: attestation.reportHash,
          testedByAgentId: attestation.testedByAgentId, createdAt: attestation.createdAt,
        } : null,
        createdAt: row.created_at, updatedAt: row.updated_at,
      };
    });
  }
  function listExecutableSkills(agentId) {
    const targetAgentId = clean(agentId, 80, "agent_id");
    return listSkills(targetAgentId).filter(skill => {
      if (skill.status !== "approved" || skill.testStatus !== "passed" || !skill.testAttestation || !skill.toolIds.length) return false;
      try {
        for (const toolId of skill.toolIds) authorizeToolInvocation(targetAgentId, toolId);
        return true;
      } catch {
        return false;
      }
    });
  }
  function reviewSkill(input = {}) {
    const reviewerId = clean(input.reviewedByAgentId ?? "commander", 80, "reviewed_by_agent_id");
    hasPermission(reviewerId, "skills.approve");
    if (Object.hasOwn(input, "testStatus")) {
      throw fail("skill_test_status_server_managed", "Skill test status is created by the trusted runtime contract preflight, not supplied during approval.", 400);
    }
    const skillId = clean(input.skillId, 100, "skill_id");
    const row = db.prepare("SELECT * FROM agent_skills WHERE skill_id=?").get(skillId);
    if (!row) throw fail("skill_not_found", "Skill candidate was not found.", 404);
    if (!["candidate", "approved", "disabled"].includes(input.status)) throw fail("invalid_skill_status", "Skill status must be candidate, approved or disabled.");
    if (input.status === "approved") {
      for (const toolId of json(row.tool_ids_json) ?? []) {
        try {
          authorizeToolInvocation(row.agent_id, toolId);
        } catch {
          throw fail("skill_tool_not_bound", "A skill can be approved only while every required tool is enabled and authorized.", 409);
        }
      }
      const attestation = currentSkillTestAttestation(skillId);
      if (!attestation || attestation.status !== "passed") {
        throw fail("skill_tests_required", "A skill cannot be approved until the trusted runtime has passed a contract preflight for this exact skill and tool-manifest version.", 409);
      }
    }
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    const testStatus = currentSkillTestAttestation(skillId)?.status ?? "pending";
    db.prepare("UPDATE agent_skills SET status=?,test_status=?,updated_at=? WHERE skill_id=?").run(input.status, testStatus, now, skillId);
    writeTrace({
      agentId: reviewerId, eventType: "skill.reviewed",
      summary: input.status === "approved"
        ? "Commander approved a skill after reviewing its current server-generated contract-test attestation."
        : "Commander reviewed a skill candidate.",
      details: { skillId, status: input.status, testStatus }, createdAt: now,
    });
    return listSkills(row.agent_id).find(item => item.skillId === skillId);
  }

  function createMission(input = {}) {
    const createdByAgentId = input.createdByAgentId ?? "commander";
    hasPermission(createdByAgentId, "missions.create");
    const objective = clean(input.objective, 500, "objective");
    if (input.scope !== undefined && input.scope !== AGENT_OS_SCOPE) throw fail("scope_not_allowed", "Agent OS accepts finance-only missions and first-party website operations.");
    const priority = Number.isInteger(input.priority) ? input.priority : 3;
    if (priority < 1 || priority > 5) throw fail("invalid_priority", "Mission priority must be from 1 to 5.");

    const sourceEntityTaskId = input.sourceEntityTaskId == null
      ? null : clean(input.sourceEntityTaskId, 180, "source_entity_task_id");
    const sourceCoordinationMessageId = input.sourceCoordinationMessageId == null
      ? null : clean(input.sourceCoordinationMessageId, 180, "source_coordination_message_id");
    const sourceDispatchReceiptId = input.sourceDispatchReceiptId == null
      ? null : clean(input.sourceDispatchReceiptId, 220, "source_dispatch_receipt_id");
    const targetRuntime = input.targetRuntime ?? null;
    const hasOrigin = Boolean(sourceEntityTaskId || sourceCoordinationMessageId || sourceDispatchReceiptId);

    if (hasOrigin) {
      if (createdByAgentId !== "commander" || !sourceEntityTaskId || !sourceCoordinationMessageId || !sourceDispatchReceiptId
        || targetRuntime !== "node-agent-os"
        || sourceDispatchReceiptId !== "dispatch_receipt_" + sourceCoordinationMessageId) {
        throw fail("invalid_source_handoff", "A Node-origin mission requires Commander creation, an explicit node-agent-os target, and an exact Entity Core task/message/accepted-dispatch receipt tuple.");
      }
    } else if (targetRuntime !== null) {
      throw fail("invalid_source_handoff", "A target runtime cannot be declared without a complete source-owned handoff reference.");
    }

    const createdAt = iso(options.now ? options.now() : new Date(), "created_at");
    const missionId = transaction(() => {
      if (sourceCoordinationMessageId) {
        const existing = db.prepare("SELECT * FROM missions WHERE source_coordination_message_id=?")
          .get(sourceCoordinationMessageId);
        if (existing) {
          const sameOrigin = existing.source_entity_task_id === sourceEntityTaskId
            && existing.source_dispatch_receipt_id === sourceDispatchReceiptId
            && existing.objective === objective
            && existing.priority === priority
            && existing.created_by_agent_id === createdByAgentId;
          if (!sameOrigin) {
            throw fail("source_handoff_conflict", "This accepted Entity Core message is already bound to a different Node mission or objective.", 409);
          }
          return existing.mission_id;
        }
      }

      const newMissionId = id("mis");
      db.prepare("INSERT INTO missions(mission_id,objective,scope,status,priority,created_by_agent_id,created_at,updated_at,source_entity_task_id,source_coordination_message_id,source_dispatch_receipt_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run(newMissionId, objective, AGENT_OS_SCOPE, "queued", priority, createdByAgentId, createdAt, createdAt,
          sourceEntityTaskId, sourceCoordinationMessageId, sourceDispatchReceiptId);
      writeTrace({
        missionId: newMissionId,
        agentId: createdByAgentId,
        eventType: "mission.created",
        summary: "Created a finance-only mission.",
        details: {
          objective, priority, scope: AGENT_OS_SCOPE,
          ...(hasOrigin ? {
            sourceRuntime: "entity-core",
            targetRuntime: "node-agent-os",
            sourceEntityTaskId,
            sourceCoordinationMessageId,
            sourceDispatchReceiptId,
          } : {}),
        },
        createdAt,
      });
      return newMissionId;
    });
    return getMission(missionId);
  }
  function getMission(missionId) {
    const row = missionRow(missionId);
    return {
      missionId: row.mission_id, objective: row.objective, scope: row.scope, status: row.status,
      priority: row.priority, createdByAgentId: row.created_by_agent_id, createdAt: row.created_at,
      updatedAt: row.updated_at,
      sourceEntityTaskId: row.source_entity_task_id ?? null,
      sourceCoordinationMessageId: row.source_coordination_message_id ?? null,
      sourceDispatchReceiptId: row.source_dispatch_receipt_id ?? null,
      targetRuntime: row.source_coordination_message_id ? "node-agent-os" : null,
      tasks: db.prepare("SELECT * FROM agent_tasks WHERE mission_id=? ORDER BY created_at").all(missionId).map(parseTask),
    };
  }
  function getTask(taskId) {
    const requestedTaskId = clean(taskId, 100, "task_id");
    const row = db.prepare("SELECT * FROM agent_tasks WHERE task_id=?").get(requestedTaskId);
    return row ? parseTask(row) : null;
  }
  function getMissionBySourceCoordinationMessageId(messageId) {
    const sourceId = clean(messageId, 180, "source_coordination_message_id");
    const row = db.prepare("SELECT mission_id FROM missions WHERE source_coordination_message_id=?")
      .get(sourceId);
    if (!row) return null;
    const mission = missionRow(row.mission_id);
    return {
      missionId: mission.mission_id,
      objective: mission.objective,
      scope: mission.scope,
      status: mission.status,
      priority: mission.priority,
      createdByAgentId: mission.created_by_agent_id,
      targetRuntime: "node-agent-os",
      sourceEntityTaskId: mission.source_entity_task_id ?? null,
      sourceCoordinationMessageId: mission.source_coordination_message_id ?? null,
      sourceDispatchReceiptId: mission.source_dispatch_receipt_id ?? null,
    };
  }
  function listMissions(limit = 50) {
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
    return db.prepare("SELECT mission_id FROM missions ORDER BY created_at DESC LIMIT ?").all(bounded).map(row => getMission(row.mission_id));
  }
  function taskDelegationDepth(parentTaskId) {
    let depth = 0;
    let current = taskRow(parentTaskId);
    const visited = new Set([parentTaskId]);
    while (current.parent_task_id) {
      if (visited.has(current.parent_task_id)) throw fail("task_lineage_cycle", "Task delegation lineage contains a cycle.", 409);
      visited.add(current.parent_task_id);
      depth += 1;
      current = taskRow(current.parent_task_id);
    }
    return depth;
  }
  function enqueueTask(input = {}) {
    const requestedByAgentId = input.requestedByAgentId ?? "commander";
    const actor = agentRow(requestedByAgentId);
    const actorPermissions = json(actor.permissions_json) ?? [];
    if (actor.status === "paused" || (!actorPermissions.includes("tasks.assign") && !actorPermissions.includes("tasks.request"))) {
      throw fail("permission_denied", "The requesting agent cannot assign or request tasks.", 403);
    }
    const targetAgentId = clean(input.agentId, 80, "agent_id");
    const target = agentRow(targetAgentId);
    if (target.status === "paused") throw fail("target_agent_paused", "The target agent is paused.", 409);
    const missionId = clean(input.missionId, 100, "mission_id");
    const mission = missionRow(missionId);
    if (mission.status === "completed" || mission.status === "cancelled") throw fail("mission_closed", "Tasks cannot be added to a closed mission.", 409);

    let parentTaskId = null;
    if (requestedByAgentId !== "commander" || input.parentTaskId) {
      if (!actorPermissions.includes("tasks.request")) {
        throw fail("permission_denied", "Only a specialist with tasks.request can create a delegated child task.", 403);
      }
      if (!input.parentTaskId) throw fail("parent_task_required", "A specialist task request must identify its running parent task.");
      parentTaskId = clean(input.parentTaskId, 100, "parent_task_id");
      const parent = taskRow(parentTaskId);
      if (parent.agent_id !== requestedByAgentId) throw fail("parent_task_owner_mismatch", "A specialist can delegate only from its own task.", 403);
      if (parent.status !== "running") throw fail("parent_task_not_running", "Delegation is allowed only while the parent task is running.", 409);
      if (parent.mission_id !== missionId) throw fail("parent_mission_mismatch", "Parent and child tasks must belong to the same mission.", 409);
      if (targetAgentId === requestedByAgentId) throw fail("self_delegation_not_allowed", "A specialist cannot delegate a child task to itself.", 409);
      if (!DELEGABLE_SPECIALIST_IDS.has(targetAgentId)) throw fail("delegation_target_invalid", "Delegated tasks can target only the four executable finance specialists.", 403);
      const parentDepth = taskDelegationDepth(parentTaskId);
      if (parentDepth >= MAX_TASK_DELEGATION_DEPTH) {
        throw fail("delegation_depth_exceeded", "Delegation is limited to two levels below the original task.", 409);
      }
      const childCount = db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE parent_task_id=?").get(parentTaskId).count;
      if (childCount >= MAX_CHILD_TASKS_PER_PARENT) {
        throw fail("delegation_child_limit_exceeded", "A parent task may delegate at most three child tasks.", 409);
      }
    }

    const objective = clean(input.objective, 500, "objective");
    const taskType = clean(input.taskType ?? DEFAULT_TASK_TYPES_BY_AGENT[targetAgentId] ?? "analysis", 64, "task_type");
    const businessAssignment = resolveBusinessCapabilityTaskAssignment({
      runtime: "node-agent-os",
      workUnitType: taskType,
      agentId: targetAgentId,
    });
    if (!businessAssignment.allowed
      || businessAssignment.executionMode === "advisory"
      || businessAssignment.executionMode === "disabled") {
      throw fail("business_capability_assignment_denied",
        "Node Agent OS refused to queue this task because the Business Capability Layer mapping is missing, mismatched or advisory-only (" + businessAssignment.reasonCode + ").", 403);
    }
    const complexity = input.complexity == null || input.complexity === "" || input.complexity === "unclassified" ? null : input.complexity;
    if (complexity !== null && !["routine", "standard", "complex"].includes(complexity)) {
      throw fail("invalid_task_complexity", "Task complexity must be routine, standard or complex.");
    }
    const priority = Number.isInteger(input.priority) ? input.priority : mission.priority;
    if (priority < 1 || priority > 5) throw fail("invalid_priority", "Task priority must be from 1 to 5.");
    const inputJson = objectJson(input.input ?? {}, "task_input");
    const parsedTaskInput = json(inputJson) ?? {};
    const handoffDispatchKey = typeof parsedTaskInput.handoffDispatchKey === "string"
      ? clean(parsedTaskInput.handoffDispatchKey, 240, "handoff_dispatch_key") : null;
    if (handoffDispatchKey) {
      const existing = db.prepare("SELECT * FROM agent_tasks WHERE mission_id=? AND json_extract(input_json,'$.handoffDispatchKey')=?")
        .get(missionId, handoffDispatchKey);
      if (existing) {
        const task = parseTask(existing);
        if (task.agentId !== targetAgentId || task.requestedByAgentId !== requestedByAgentId
          || task.taskType !== taskType || task.objective !== objective || task.priority !== priority
          || JSON.stringify(task.input) !== inputJson) {
          throw fail("handoff_task_conflict", "This Node handoff dispatch key is already bound to a different task contract.", 409);
        }
        return task;
      }
    }
    if (parentTaskId) {
      const parentTask = taskRow(parentTaskId);
      if (parentTask.agent_id === "ux-intelligence" && parentTask.task_type === "news_research") {
        if (targetAgentId === "data-scout" && taskType === "finance_research") {
          const query = typeof parsedTaskInput.query === "string" ? parsedTaskInput.query.trim() : "";
          if (!query || query.length > 240) {
            throw fail("news_research_query_required", "UX Intelligence must provide one bounded finance-news research query for its Data Scout child.", 400);
          }
          const existingScout = db.prepare(
            "SELECT task_id FROM agent_tasks WHERE parent_task_id=? AND agent_id='data-scout' AND task_type='finance_research' LIMIT 1",
          ).get(parentTaskId);
          if (existingScout) {
            throw fail("news_research_scout_already_assigned", "This UX news-research task already has a Data Scout child; inspect and recover that exact child.", 409);
          }
        } else if (targetAgentId === "risk-auditor" && taskType === "risk_review") {
          const targetTaskId = typeof parsedTaskInput.targetTaskId === "string" ? parsedTaskInput.targetTaskId : "";
          if (!/^[A-Za-z0-9_-]{1,100}$/.test(targetTaskId)) {
            throw fail("news_research_risk_target_required", "The Risk Auditor child must reference the exact Data Scout child task.", 400);
          }
          const targetTask = taskRow(targetTaskId);
          if (targetTask.parent_task_id !== parentTaskId || targetTask.mission_id !== missionId
            || targetTask.agent_id !== "data-scout" || targetTask.task_type !== "finance_research"
            || targetTask.status !== "completed" || targetTask.verification_status !== "pending"
            || !/^sha256:[a-f0-9]{64}$/.test(targetTask.output_hash ?? "")) {
            throw fail("news_research_risk_target_not_reviewable", "The Risk Auditor child can review only the exact completed, pending-verification Data Scout sibling deliverable.", 409);
          }
          const existingRisk = db.prepare(
            "SELECT task_id FROM agent_tasks WHERE parent_task_id=? AND agent_id='risk-auditor' AND task_type='risk_review' AND json_extract(input_json,'$.targetTaskId')=? LIMIT 1",
          ).get(parentTaskId, targetTaskId);
          if (existingRisk) {
            throw fail("news_research_risk_already_assigned", "This Data Scout child already has a Risk Auditor sibling; inspect and recover that exact review task.", 409);
          }
        } else {
          throw fail("news_research_child_role_invalid", "A UX news-research parent may delegate only one Data Scout research child and its exact Risk Auditor review child.", 403);
        }
      }
    }
    const taskId = id("tsk");
    const createdAt = iso(options.now ? options.now() : new Date(), "created_at");
    let handoffMessage = null;
    transaction(() => {
      if (parentTaskId) {
        const currentParent = taskRow(parentTaskId);
        if (currentParent.agent_id !== requestedByAgentId || currentParent.status !== "running" || currentParent.mission_id !== missionId) {
          throw fail("parent_task_not_running", "The parent task must still be running and owned by the delegating specialist.", 409);
        }
        if (taskDelegationDepth(parentTaskId) >= MAX_TASK_DELEGATION_DEPTH) {
          throw fail("delegation_depth_exceeded", "Delegation is limited to two levels below the original task.", 409);
        }
        const currentChildCount = db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE parent_task_id=?").get(parentTaskId).count;
        if (currentChildCount >= MAX_CHILD_TASKS_PER_PARENT) {
          throw fail("delegation_child_limit_exceeded", "A parent task may delegate at most three child tasks.", 409);
        }
      }
      db.prepare("INSERT INTO agent_tasks(task_id,mission_id,parent_task_id,agent_id,requested_by_agent_id,task_type,objective,complexity,status,priority,input_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(taskId, missionId, parentTaskId, targetAgentId, requestedByAgentId, taskType, objective, complexity, "queued", priority, inputJson, createdAt, createdAt);
      db.prepare("UPDATE missions SET status='running',updated_at=? WHERE mission_id=? AND status='queued'").run(createdAt, missionId);
      writeTrace({
        missionId, taskId, agentId: requestedByAgentId,
        eventType: parentTaskId ? "task.delegated" : "task.queued",
        summary: parentTaskId ? "Created a bounded child task under an active specialist task." : "Queued work for a specialist agent.",
        details: { assignedAgentId: targetAgentId, taskType, complexity: complexity ?? "unclassified", priority, parentTaskId },
        createdAt,
      });
      if (parentTaskId) {
        handoffMessage = sendMessage({
          senderAgentId: requestedByAgentId,
          recipientAgentId: targetAgentId,
          missionId,
          messageType: "task_request",
          payload: {
            taskId, parentTaskId, taskType, objective, priority,
            handoffKind: "delegated_child_task",
          },
        });
      }
    });
    const queuedTask = parseTask(taskRow(taskId));
    return handoffMessage ? { ...queuedTask, handoffMessageId: handoffMessage.messageId } : queuedTask;
  }
  function delegatedReviewTargetTaskIds(reviewerTaskId, missionId, parentTaskId) {
    return db.prepare(
      "SELECT target.task_id FROM task_verification_receipts receipt "
      + "JOIN agent_tasks target ON target.task_id=receipt.target_task_id "
      + "WHERE receipt.reviewer_task_id=? AND receipt.mission_id=? AND receipt.passed=1 "
      + "AND target.parent_task_id=? AND target.agent_id='data-scout' "
      + "AND target.task_type='finance_research' AND target.status='completed' "
      + "AND target.verification_status='passed' ORDER BY receipt.created_at,target.task_id",
    ).all(reviewerTaskId, missionId, parentTaskId).map(row => row.task_id);
  }
  function delegatedChildSatisfied(child, parentTaskId) {
    if (child.status !== "completed") return false;
    const parent = taskRow(parentTaskId);
    if (parent.agent_id === "ux-intelligence" && parent.task_type === "news_research"
      && child.agent_id === "risk-auditor" && child.task_type === "risk_review") {
      return delegatedReviewTargetTaskIds(child.task_id, child.mission_id, parentTaskId).length === 1;
    }
    return child.verification_status === "passed";
  }
  function listChildTasks(parentTaskId, requestedByAgentId) {
    const viewerId = clean(requestedByAgentId, 80, "requested_by_agent_id");
    const parent = taskRow(clean(parentTaskId, 100, "parent_task_id"));
    if (viewerId === "commander") {
      hasPermission(viewerId, "tasks.review");
    } else {
      hasPermission(viewerId, "tasks.request");
      if (parent.agent_id !== viewerId) throw fail("parent_task_owner_mismatch", "Only the parent task owner or Commander can inspect its delegated work.", 403);
    }
    const rows = db.prepare("SELECT * FROM agent_tasks WHERE parent_task_id=? ORDER BY created_at").all(parent.task_id);
    return rows.map(row => {
      const verifiedRow = row.verification_status === "passed"
        ? db.prepare("SELECT * FROM task_artifacts WHERE task_id=? AND mission_id=?").get(row.task_id, row.mission_id)
        : null;
      const verifiedArtifact = verifiedRow ? {
        artifactId: verifiedRow.artifact_id,
        artifactType: verifiedRow.artifact_type,
        content: json(verifiedRow.content_json) ?? {},
        contentHash: verifiedRow.content_hash,
        createdAt: verifiedRow.created_at,
      } : null;
      return {
        taskId: row.task_id, missionId: row.mission_id, parentTaskId: row.parent_task_id,
        agentId: row.agent_id, requestedByAgentId: row.requested_by_agent_id,
        taskType: row.task_type, objective: row.objective, status: row.status, priority: row.priority,
        verificationStatus: row.verification_status, outputHash: row.output_hash,
        attempts: row.attempts, createdAt: row.created_at, updatedAt: row.updated_at,
        completedAt: row.completed_at, verifiedArtifact,
        ...(row.agent_id === "risk-auditor" && row.task_type === "risk_review"
          ? { reviewedTargetTaskIds: delegatedReviewTargetTaskIds(row.task_id, row.mission_id, parent.task_id) }
          : {}),
      };
    });
  }
  function claimNextTask(agentId, exactTaskId = null) {
    hasPermission(agentId, "tasks.execute");
    const requestedTaskId = exactTaskId == null ? null : clean(exactTaskId, 100, "task_id");
    const nowDate = options.now ? options.now() : new Date();
    const now = iso(nowDate, "now");
    const leaseUntil = new Date(nowDate.getTime() + (options.leaseMs ?? 120_000)).toISOString();
    return transaction(() => {
      const expired = requestedTaskId
        ? db.prepare("SELECT task_id,mission_id FROM agent_tasks WHERE agent_id=? AND task_id=? AND status='running' AND lease_until IS NOT NULL AND lease_until<=?").all(agentId, requestedTaskId, now)
        : db.prepare("SELECT task_id,mission_id FROM agent_tasks WHERE agent_id=? AND status='running' AND lease_until IS NOT NULL AND lease_until<=?").all(agentId, now);
      for (const abandoned of expired) {
        db.prepare("UPDATE agent_tasks SET status='queued',lease_until=NULL,updated_at=? WHERE task_id=? AND status='running'").run(now, abandoned.task_id);
        const expiredRun = db.prepare("SELECT run_id FROM agent_runs WHERE task_id=? AND agent_id=? AND status='running' ORDER BY started_at DESC LIMIT 1")
          .get(abandoned.task_id, agentId);
        if (expiredRun) {
          interruptOpenToolInvocations(expiredRun.run_id, now, "run_lease_expired");
          db.prepare("UPDATE agent_runs SET status='recovered',finished_at=?,summary='Lease expired; task returned to queue.' WHERE run_id=?")
            .run(now, expiredRun.run_id);
        }
        writeTrace({
          missionId: abandoned.mission_id, taskId: abandoned.task_id, agentId,
          eventType: "task.lease_expired",
          summary: "Expired task lease was recovered and returned to the queue.",
          details: expiredRun ? { runId: expiredRun.run_id } : {},
          createdAt: now,
        });
      }
      const row = requestedTaskId
        ? db.prepare("SELECT * FROM agent_tasks WHERE task_id=? AND agent_id=? AND status='queued'").get(requestedTaskId, agentId)
        : db.prepare("SELECT * FROM agent_tasks WHERE agent_id=? AND status='queued' ORDER BY priority DESC, created_at ASC LIMIT 1").get(agentId);
      if (!row) return null;
      db.prepare("UPDATE agent_tasks SET status='running',attempts=attempts+1,lease_until=?,updated_at=? WHERE task_id=? AND status='queued'")
        .run(leaseUntil, now, row.task_id);
      const runId = id("run");
      db.prepare("INSERT INTO agent_runs(run_id,task_id,agent_id,status,started_at) VALUES(?,?,?,?,?)")
        .run(runId, row.task_id, agentId, "running", now);
      writeTrace({
        missionId: row.mission_id, taskId: row.task_id, agentId, eventType: "task.claimed",
        summary: requestedTaskId
          ? "Agent claimed the exact explicitly requested task and opened a run record."
          : "Agent claimed its next queued task and opened a run record.",
        details: { runId, attempt: row.attempts + 1, leaseUntil, ...(requestedTaskId ? { exactTaskClaim: true } : {}) },
        createdAt: now,
      });
      return { ...parseTask(taskRow(row.task_id)), runId, latestCheckpoint: listCheckpoints({ taskId: row.task_id, limit: 1 })[0] ?? null };
    });
  }
  function blockParentForChildFailure(parentTaskId, childTask, senderAgentId, reason, now, originatingFailure = childTask) {
    if (!parentTaskId) return null;
    const parent = taskRow(parentTaskId);
    const originTaskId = originatingFailure.task_id ?? originatingFailure.taskId;
    const originAgentId = originatingFailure.agent_id ?? originatingFailure.agentId;
    const originStatus = originatingFailure.status;
    const originVerificationStatus = originatingFailure.verification_status ?? originatingFailure.verificationStatus;
    if (!["running", "waiting_children"].includes(parent.status)) return null;
    db.prepare("UPDATE agent_tasks SET status='blocked',lease_until=NULL,updated_at=? WHERE task_id=?")
      .run(now, parentTaskId);
    const activeParentRun = parent.status === "running"
      ? db.prepare("SELECT run_id FROM agent_runs WHERE task_id=? AND status='running' ORDER BY started_at DESC LIMIT 1").get(parentTaskId)
      : null;
    if (parent.status === "running" && activeParentRun) {
      interruptOpenToolInvocations(activeParentRun.run_id, now, "parent_blocked_by_child_failure");
      db.prepare("UPDATE agent_runs SET status='completed',finished_at=?,summary='Parent task blocked because delegated child work failed.' WHERE run_id=?")
        .run(now, activeParentRun.run_id);
    }
    db.prepare("UPDATE missions SET status='blocked',updated_at=? WHERE mission_id=?").run(now, parent.mission_id);
    const childTaskId = childTask.task_id ?? childTask.taskId;
    const childAgentId = childTask.agent_id ?? childTask.agentId;
    const message = sendMessage({
      senderAgentId,
      recipientAgentId: "commander",
      missionId: parent.mission_id,
      messageType: "review_request",
      payload: {
        taskId: parentTaskId, parentTaskId, childTaskId, childAgentId,
        childStatus: childTask.status,
        verificationStatus: childTask.verification_status ?? childTask.verificationStatus,
        failedDescendantTaskId: originTaskId,
        failedDescendantAgentId: originAgentId,
        failedDescendantStatus: originStatus,
        failedDescendantVerificationStatus: originVerificationStatus,
        reason,
        reviewScope: "delegated_child_failure",
      },
    });
    writeTrace({
      missionId: parent.mission_id, taskId: parentTaskId, agentId: senderAgentId,
      eventType: "task.parent_blocked_by_child",
      summary: "Parent task was blocked because delegated child work failed or failed verification.",
      details: {
        parentTaskId, childTaskId, childAgentId,
        ...(activeParentRun ? { runId: activeParentRun.run_id } : {}),
        failedDescendantTaskId: originTaskId,
        failedDescendantAgentId: originAgentId,
        messageId: message.messageId, reason,
      },
      createdAt: now,
    });
    if (parent.parent_task_id) {
      blockParentForChildFailure(
        parent.parent_task_id,
        { ...parent, status: "blocked" },
        senderAgentId,
        "Delegated descendant failed: " + reason,
        now,
        originatingFailure,
      );
    }
    return message;
  }
  function waitForChildren(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "tasks.execute");
    const taskId = clean(input.taskId, 100, "task_id");
    const runId = clean(input.runId, 100, "run_id");
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    return transaction(() => {
      const parent = taskRow(taskId);
      if (parent.agent_id !== agentId) throw fail("task_owner_mismatch", "Only the assigned agent can wait for its delegated children.", 403);
      if (parent.status !== "running") throw fail("task_not_running", "Only a running parent task can wait for child work.", 409);
      const run = db.prepare("SELECT run_id FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=? AND status='running'")
        .get(runId, taskId, agentId);
      if (!run) throw fail("run_not_active", "The current task run is not active.", 409);
      const children = db.prepare("SELECT * FROM agent_tasks WHERE parent_task_id=? ORDER BY created_at").all(taskId);
      if (!children.length) return { waiting: false, blocked: false, childCount: 0, pendingChildTaskIds: [], failedChildTaskIds: [] };

      const failed = children.filter(child =>
        ["failed", "blocked", "cancelled"].includes(child.status) || child.verification_status === "failed");
      if (failed.length) {
        const reason = "Delegated child task(s) failed or failed independent verification: " + failed.map(child => child.task_id).join(", ");
        const message = blockParentForChildFailure(taskId, failed[0], agentId, reason, now);
        return {
          waiting: false, blocked: true, reason,
          childCount: children.length,
          failedChildTaskIds: failed.map(child => child.task_id),
          messageId: message?.messageId ?? null,
        };
      }

      const pending = children.filter(child => !delegatedChildSatisfied(child, taskId));
      if (pending.length) {
        interruptOpenToolInvocations(runId, now, "task_yielded_for_children");
        db.prepare("UPDATE agent_tasks SET status='waiting_children',lease_until=NULL,updated_at=? WHERE task_id=?")
          .run(now, taskId);
        db.prepare("UPDATE agent_runs SET status='completed',finished_at=?,summary='Task yielded and is waiting for all delegated child tasks to complete and pass independent verification.' WHERE run_id=? AND status='running'")
          .run(now, runId);
        writeTrace({
          missionId: parent.mission_id, taskId, agentId,
          eventType: "task.waiting_for_children",
          summary: "Parent task yielded until all delegated child tasks are completed and independently verified.",
          details: {
            runId,
            childCount: children.length,
            pendingChildTaskIds: pending.map(child => child.task_id),
          },
          createdAt: now,
        });
        return {
          waiting: true, blocked: false,
          childCount: children.length,
          pendingChildTaskIds: pending.map(child => child.task_id),
          failedChildTaskIds: [],
        };
      }
      return { waiting: false, blocked: false, childCount: children.length, pendingChildTaskIds: [], failedChildTaskIds: [] };
    });
  }
  function completeTask(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "tasks.execute");
    const taskId = clean(input.taskId, 100, "task_id");
    const outputJson = objectJson(input.output ?? {}, "task_output");
    const outputHash = sha256(outputJson);
    const now = iso(options.now ? options.now() : new Date(), "completed_at");
    return transaction(() => {
      const task = taskRow(taskId);
      if (task.agent_id !== agentId) throw fail("task_owner_mismatch", "Only the assigned agent can complete this task.", 403);
      if (task.status !== "running") throw fail("task_not_running", "Only a running task can be completed.", 409);
      const children = db.prepare("SELECT * FROM agent_tasks WHERE parent_task_id=?").all(taskId);
      if (children.some(child => !delegatedChildSatisfied(child, taskId))) {
        throw fail("child_tasks_unverified", "A parent task cannot complete until each delegated specialist is complete and each required Risk-review child records a passed receipt for its exact Data Scout sibling.", 409);
      }
      const activeRun = db.prepare("SELECT run_id FROM agent_runs WHERE task_id=? AND agent_id=? AND status='running' ORDER BY started_at DESC LIMIT 1")
        .get(taskId, agentId);
      if (!activeRun) throw fail("run_not_active", "Task completion requires an active source run.", 409);
      interruptOpenToolInvocations(activeRun.run_id, now, "task_closed_before_tool_result");
      db.prepare("UPDATE agent_tasks SET status='completed',output_json=?,output_hash=?,lease_until=NULL,updated_at=?,completed_at=? WHERE task_id=?")
        .run(outputJson, outputHash, now, now, taskId);
      db.prepare("UPDATE agent_runs SET status='completed',finished_at=?,summary='Task completed with a persisted result artifact.' WHERE run_id=?")
        .run(now, activeRun.run_id);
      const artifactId = id("art");
      db.prepare("INSERT INTO task_artifacts(artifact_id,mission_id,task_id,artifact_type,content_json,content_hash,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(artifactId, task.mission_id, taskId, clean(input.artifactType ?? "agent_result", 64, "artifact_type"), outputJson, outputHash, now);
      writeTrace({ missionId: task.mission_id, taskId, agentId, eventType: "task.completed", summary: "Agent produced a result artifact.", details: { outputHash, runId: activeRun.run_id, artifactId }, createdAt: now });
      if (task.parent_task_id) {
        const parent = taskRow(task.parent_task_id);
        if (parent.status === "waiting_children"
          && parent.agent_id === "ux-intelligence" && parent.task_type === "news_research"
          && !hasCriticalVeto(task.mission_id)) {
          db.prepare("UPDATE agent_tasks SET status='queued',lease_until=NULL,updated_at=? WHERE task_id=? AND status='waiting_children'")
            .run(now, parent.task_id);
          db.prepare("UPDATE missions SET status='running',updated_at=? WHERE mission_id=? AND status='blocked'")
            .run(now, task.mission_id);
          writeTrace({
            missionId: task.mission_id, taskId: parent.task_id, agentId,
            eventType: "task.parent_requeued_after_child_completion",
            summary: "A delegated child completed; its parent was requeued to inspect the result and determine the next governed step. Parent completion remains blocked by any missing Risk receipt.",
            details: { parentTaskId: parent.task_id, childTaskId: taskId, childAgentId: agentId },
            createdAt: now,
          });
        }
      }
      return parseTask(taskRow(taskId));
    });
  }
  function blockTaskForReview(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "tasks.execute");
    const taskId = clean(input.taskId, 100, "task_id");
    const reason = clean(input.reason, 500, "reason");
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    return transaction(() => {
      const task = taskRow(taskId);
      if (task.agent_id !== agentId) throw fail("task_owner_mismatch", "Only the assigned agent can request review for this task.", 403);
      if (task.status !== "running") throw fail("task_not_running", "Only a running task can be handed off for review.", 409);
      const activeRun = db.prepare("SELECT run_id FROM agent_runs WHERE task_id=? AND agent_id=? AND status='running' ORDER BY started_at DESC LIMIT 1")
        .get(taskId, agentId);
      if (!activeRun) throw fail("run_not_active", "Review handoff requires an active source run.", 409);
      let reviewMessage = null;
      const parent = task.parent_task_id ? taskRow(task.parent_task_id) : null;
      const parentWillNotifyCommander = parent?.status === "waiting_children";
      if (input.reviewRequestPayload && !parentWillNotifyCommander) {
        reviewMessage = sendMessage({
          senderAgentId: agentId,
          recipientAgentId: "commander",
          missionId: task.mission_id,
          messageType: "review_request",
          payload: input.reviewRequestPayload,
        });
      }
      interruptOpenToolInvocations(activeRun.run_id, now, "task_handed_to_review");
      db.prepare("UPDATE agent_tasks SET status='blocked',lease_until=NULL,updated_at=? WHERE task_id=?").run(now, taskId);
      db.prepare("UPDATE agent_runs SET status='completed',finished_at=?,summary='Task handed to Commander for review.' WHERE run_id=?")
        .run(now, activeRun.run_id);
      db.prepare("UPDATE missions SET status='blocked',updated_at=? WHERE mission_id=?").run(now, task.mission_id);
      writeTrace({ missionId: task.mission_id, taskId, agentId, eventType: "task.review_requested", summary: reason, details: { handoff: "commander_review", runId: activeRun.run_id, ...(reviewMessage ? { messageId: reviewMessage.messageId } : {}) }, createdAt: now });
      if (parentWillNotifyCommander) {
        reviewMessage = blockParentForChildFailure(task.parent_task_id, taskRow(taskId), agentId, reason, now) ?? reviewMessage;
      }
      return {
        ...parseTask(taskRow(taskId)),
        ...(reviewMessage?.messageId ? { reviewMessageId: reviewMessage.messageId } : {}),
      };
    });
  }
  function failTask(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "tasks.execute");
    const taskId = clean(input.taskId, 100, "task_id");
    const reason = clean(input.reason, 500, "reason");
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    return transaction(() => {
      const task = taskRow(taskId);
      if (task.agent_id !== agentId) throw fail("task_owner_mismatch", "Only the assigned agent can update this task.", 403);
      if (task.status !== "running") throw fail("task_not_running", "Only a running task can be failed.", 409);
      const activeRun = db.prepare("SELECT run_id FROM agent_runs WHERE task_id=? AND agent_id=? AND status='running' ORDER BY started_at DESC LIMIT 1")
        .get(taskId, agentId);
      if (!activeRun) throw fail("run_not_active", "Task failure requires an active source run.", 409);
      interruptOpenToolInvocations(activeRun.run_id, now, "task_failed_before_tool_result");
      db.prepare("UPDATE agent_tasks SET status='failed',lease_until=NULL,updated_at=? WHERE task_id=?").run(now, taskId);
      db.prepare("UPDATE agent_runs SET status='failed',finished_at=?,summary=? WHERE run_id=?")
        .run(now, reason, activeRun.run_id);
      writeTrace({ missionId: task.mission_id, taskId, agentId, eventType: "task.failed", summary: reason, details: { runId: activeRun.run_id }, createdAt: now });
      if (task.parent_task_id) {
        const parent = taskRow(task.parent_task_id);
        if (parent.status === "waiting_children") {
          blockParentForChildFailure(task.parent_task_id, taskRow(taskId), agentId, reason, now);
        }
      }
      return parseTask(taskRow(taskId));
    });
  }
  function hasCriticalVeto(missionId) {
    return Boolean(db.prepare("SELECT 1 AS found FROM risk_vetoes WHERE mission_id=? AND critical=1 AND status='open' LIMIT 1").get(missionId));
  }
  function listRiskVetoes(input = {}) {
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const missionId = input.missionId == null || input.missionId === ""
      ? null : clean(input.missionId, 100, "mission_id");
    const rows = missionId
      ? db.prepare("SELECT veto_id,mission_id,task_id,issued_by_agent_id,critical,status,created_at FROM risk_vetoes WHERE mission_id=? ORDER BY created_at DESC,veto_id ASC LIMIT ?")
        .all(missionId, limit)
      : db.prepare("SELECT veto_id,mission_id,task_id,issued_by_agent_id,critical,status,created_at FROM risk_vetoes ORDER BY created_at DESC,veto_id ASC LIMIT ?")
        .all(limit);
    return rows.map(row => ({
      vetoId: row.veto_id,
      missionId: row.mission_id,
      taskId: row.task_id,
      issuedByAgentId: row.issued_by_agent_id,
      critical: row.critical === 1,
      status: row.status === "resolved_by_human" ? "resolved" : "open",
      createdAt: row.created_at,
    }));
  }
  function verifyTask(input = {}) {
    const reviewerAgentId = clean(input.reviewerAgentId ?? "risk-auditor", 80, "reviewer_agent_id");
    hasPermission(reviewerAgentId, "audit.verify");
    const taskId = clean(input.taskId, 100, "task_id");
    if (typeof input.passed !== "boolean") throw fail("invalid_verification", "passed must be a boolean.");
    const reason = clean(input.reason ?? (input.passed ? "Independent review passed." : "Independent review failed."), 500, "reason");
    const critical = input.critical === true;
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    return transaction(() => {
      const task = taskRow(taskId);
      if (task.status !== "completed") throw fail("task_not_completed", "Only a completed task can be independently verified.", 409);
      if (task.agent_id === reviewerAgentId && input.receipt != null) {
        throw fail("self_verification_forbidden", "An agent cannot independently verify its own task.", 403);
      }

      let verificationReceipt = null;
      if (input.receipt != null) {
        if (reviewerAgentId !== "risk-auditor") {
          throw fail("verification_reviewer_invalid", "Invocation-bound verification receipts require the Risk Auditor.", 403);
        }
        const source = input.receipt;
        if (!source || typeof source !== "object" || Array.isArray(source)) {
          throw fail("invalid_verification_receipt", "A verification receipt must be a structured object.");
        }
        const reviewerTaskId = clean(source.reviewerTaskId, 100, "reviewer_task_id");
        const reviewerRunId = clean(source.reviewerRunId, 100, "reviewer_run_id");
        const reviewerInvocationId = clean(source.reviewerInvocationId, 100, "reviewer_invocation_id");
        const targetRunId = clean(source.targetRunId, 100, "target_run_id");
        const targetArtifactId = clean(source.targetArtifactId, 100, "target_artifact_id");
        const targetArtifactHash = clean(source.targetArtifactHash, 100, "target_artifact_hash");
        const reviewerOutputHash = clean(source.reviewerOutputHash, 100, "reviewer_output_hash");
        const reviewerOutput = source.reviewerOutput;
        if (!reviewerOutput || typeof reviewerOutput !== "object" || Array.isArray(reviewerOutput)) {
          throw fail("invalid_verification_output", "The exact bounded Risk tool output is required to validate its persisted digest.");
        }
        const reviewerOutputJson = objectJson(reviewerOutput, "verification_reviewer_output", 12_000);
        if (!/^sha256:[a-f0-9]{64}$/.test(targetArtifactHash)
          || !/^sha256:[a-f0-9]{64}$/.test(reviewerOutputHash)
          || sha256(reviewerOutputJson) !== reviewerOutputHash) {
          throw fail("invalid_verification_hash", "Target artifact and reviewer output must use valid SHA-256 digests.");
        }
        const checks = source.checks;
        if (!checks || typeof checks !== "object" || Array.isArray(checks)) {
          throw fail("invalid_verification_checks", "A verification receipt must contain a boolean check object.");
        }
        const checkEntries = Object.entries(checks);
        if (checkEntries.length < 1 || checkEntries.length > 16
          || checkEntries.some(([key, value]) => !/^[a-z][a-zA-Z0-9_]{0,79}$/.test(key) || typeof value !== "boolean")) {
          throw fail("invalid_verification_checks", "Verification checks must contain one to sixteen named boolean results.");
        }
        const reviewerResult = reviewerOutput.result;
        if (!reviewerResult || typeof reviewerResult !== "object" || Array.isArray(reviewerResult)
          || reviewerResult.targetTaskId !== taskId
          || reviewerResult.verificationPassed !== input.passed
          || objectJson(reviewerResult.checks ?? {}, "verification_output_checks", 4_000) !== objectJson(checks, "verification_checks", 4_000)) {
          throw fail("verification_output_mismatch", "The hashed Risk tool output must contain this exact target task, disposition and check set.");
        }
        if (input.passed !== checkEntries.every(([, value]) => value === true)) {
          throw fail("verification_disposition_mismatch", "The verification disposition must match every recorded check.");
        }

        const reviewerTask = taskRow(reviewerTaskId);
        if (reviewerTaskId === taskId || reviewerTask.agent_id !== reviewerAgentId
          || reviewerTask.task_type !== "risk_review"
          || reviewerTask.mission_id !== task.mission_id || reviewerTask.status !== "running") {
          throw fail("verification_reviewer_task_mismatch", "The reviewer task must be a distinct, active Risk Auditor review task in the same mission.", 403);
        }
        const reviewerRun = db.prepare(
          "SELECT * FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=? AND status='running'",
        ).get(reviewerRunId, reviewerTaskId, reviewerAgentId);
        if (!reviewerRun) {
          throw fail("verification_reviewer_run_mismatch", "The reviewer run must be the active run of the exact Risk Auditor task.", 403);
        }
        const reviewerInvocation = toolInvocationRow(reviewerInvocationId);
        if (reviewerInvocation.mission_id !== task.mission_id
          || reviewerInvocation.task_id !== reviewerTaskId
          || reviewerInvocation.run_id !== reviewerRunId
          || reviewerInvocation.agent_id !== reviewerAgentId
          || reviewerInvocation.tool_id !== "risk.artifact.verify"
          || reviewerInvocation.status !== "succeeded"
          || reviewerInvocation.output_hash !== reviewerOutputHash) {
          throw fail("verification_invocation_mismatch", "The reviewer receipt must match the exact successful Risk Auditor verification-tool invocation and target task output.", 403);
        }

        const targetRun = db.prepare(
          "SELECT * FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=? AND status='completed'",
        ).get(targetRunId, taskId, task.agent_id);
        if (!targetRun) {
          throw fail("verification_target_run_mismatch", "The target run must be the exact completed run that produced the reviewed task.", 403);
        }
        const artifact = db.prepare(
          "SELECT * FROM task_artifacts WHERE artifact_id=? AND mission_id=? AND task_id=?",
        ).get(targetArtifactId, task.mission_id, taskId);
        if (!artifact || artifact.content_hash !== targetArtifactHash
          || artifact.content_hash !== task.output_hash
          || !/^sha256:[a-f0-9]{64}$/.test(artifact.content_hash)) {
          throw fail("verification_target_artifact_mismatch", "The reviewed artifact must be the exact persisted artifact for the completed target task.", 403);
        }
        const artifactContent = json(artifact.content_json) ?? {};
        if (artifactContent.runId !== targetRunId) {
          throw fail("verification_target_artifact_run_mismatch", "The reviewed artifact must carry the exact completed target run ID.", 403);
        }

        const verificationId = id("vfy");
        const checksJson = objectJson(checks, "verification_checks", 4_000);
        db.prepare(
          "INSERT INTO task_verification_receipts(verification_id,mission_id,target_task_id,target_run_id,target_artifact_id,target_artifact_hash,reviewer_task_id,reviewer_run_id,reviewer_agent_id,reviewer_invocation_id,reviewer_output_hash,checks_json,passed,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ).run(verificationId, task.mission_id, taskId, targetRunId, targetArtifactId, targetArtifactHash,
          reviewerTaskId, reviewerRunId, reviewerAgentId, reviewerInvocationId, reviewerOutputHash,
          checksJson, input.passed ? 1 : 0, reason, now);
        verificationReceipt = parseTaskVerificationReceipt(
          db.prepare("SELECT * FROM task_verification_receipts WHERE verification_id=?").get(verificationId),
        );
      }

      db.prepare("UPDATE agent_tasks SET verification_status=?,updated_at=? WHERE task_id=?").run(input.passed ? "passed" : "failed", now, taskId);
      let vetoId = null;
      if (!input.passed) {
        hasPermission(reviewerAgentId, "audit.veto");
        vetoId = id("veto");
        db.prepare("INSERT INTO risk_vetoes(veto_id,mission_id,task_id,issued_by_agent_id,reason,critical,status,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(vetoId, task.mission_id, taskId, reviewerAgentId, reason, critical ? 1 : 0, "open", now);
        db.prepare("UPDATE missions SET status='blocked',updated_at=? WHERE mission_id=?").run(now, task.mission_id);
      }
      const verifiedRun = db.prepare("SELECT run_id FROM agent_runs WHERE task_id=? AND status='completed' ORDER BY finished_at DESC,started_at DESC LIMIT 1")
        .get(taskId);
      writeTrace({
        missionId: task.mission_id, taskId, agentId: reviewerAgentId,
        eventType: input.passed ? "task.verified" : "risk.veto_issued",
        summary: reason,
        details: {
          critical, vetoId, verificationMode: verificationReceipt ? "invocation_bound" : "legacy_direct",
          ...(verificationReceipt ? {
            verificationId: verificationReceipt.verificationId,
            targetRunId: verificationReceipt.targetRunId,
            targetArtifactId: verificationReceipt.targetArtifactId,
            targetArtifactHash: verificationReceipt.targetArtifactHash,
            reviewerTaskId: verificationReceipt.reviewerTaskId,
            reviewerRunId: verificationReceipt.reviewerRunId,
            reviewerInvocationId: verificationReceipt.reviewerInvocationId,
            reviewerOutputHash: verificationReceipt.reviewerOutputHash,
          } : {}),
          ...(verifiedRun ? { runId: verifiedRun.run_id } : {}),
        },
        createdAt: now,
      });
      if (task.parent_task_id) {
        const parent = taskRow(task.parent_task_id);
        if (!input.passed && parent.status === "waiting_children") {
          blockParentForChildFailure(task.parent_task_id, taskRow(taskId), reviewerAgentId, reason, now);
        } else if (input.passed && parent.status === "waiting_children" && !hasCriticalVeto(task.mission_id)) {
          const children = db.prepare("SELECT * FROM agent_tasks WHERE parent_task_id=?").all(parent.task_id);
          if (children.length > 0 && children.every(child => delegatedChildSatisfied(child, parent.task_id))) {
            db.prepare("UPDATE agent_tasks SET status='queued',lease_until=NULL,updated_at=? WHERE task_id=? AND status='waiting_children'")
              .run(now, parent.task_id);
            db.prepare("UPDATE missions SET status='running',updated_at=? WHERE mission_id=? AND status='blocked'").run(now, task.mission_id);
            writeTrace({
              missionId: task.mission_id, taskId: parent.task_id, agentId: reviewerAgentId,
              eventType: "task.parent_requeued_after_children",
              summary: "All delegated child tasks passed independent verification; parent was returned to the queue for checkpoint-based resumption.",
              details: { parentTaskId: parent.task_id, childTaskId: taskId, childCount: children.length },
              createdAt: now,
            });
          }
        }
      }
      return { task: parseTask(taskRow(taskId)), vetoId, criticalVetoOpen: hasCriticalVeto(task.mission_id), verificationReceipt };
    });
  }
  function getEvidenceFreshness(retrievedAtUtc, ttlSeconds, now = new Date()) {
    const expires = new Date(new Date(retrievedAtUtc).getTime() + ttlSeconds * 1000);
    const current = new Date(now);
    return { status: current > expires ? "stale" : "fresh", expiresAt: expires.toISOString(), ageSeconds: Math.max(0, Math.floor((current.getTime() - new Date(retrievedAtUtc).getTime()) / 1000)) };
  }
  function parseEvidenceClaimDisposition(row) {
    return {
      dispositionId: row.disposition_id,
      missionId: row.mission_id,
      sourceTaskId: row.source_task_id,
      sourceArtifactId: row.source_artifact_id,
      sourceArtifactHash: row.source_artifact_hash,
      sourceFactId: row.source_fact_id,
      sourceFactHash: row.source_fact_hash,
      candidateId: row.candidate_id,
      sourceIndex: row.source_index,
      candidate: json(row.candidate_json) ?? {},
      candidateHash: row.candidate_hash,
      reviewerTaskId: row.reviewer_task_id,
      reviewerRunId: row.reviewer_run_id,
      reviewerInvocationId: row.reviewer_invocation_id,
      reviewerOutputHash: row.reviewer_output_hash,
      reviewerArtifactId: row.reviewer_artifact_id,
      reviewerArtifactHash: row.reviewer_artifact_hash,
      verificationId: row.verification_id,
      disposition: row.disposition,
      rationale: row.rationale,
      reviewerType: row.reviewer_type,
      requestId: row.idempotency_key,
      expectedPreviousDispositionId: row.expected_previous_disposition_id,
      supersedesDispositionId: row.supersedes_disposition_id,
      createdAt: row.created_at,
      interpretation: "authenticated_local_reviewer_disposition_only",
      reviewAuthority: "local_owner_bearer_token",
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      automatedVerification: "not_performed",
      quantitativeApproval: "not_approved",
    };
  }

  function resolveEvidenceClaimReviewCandidate(missionId, sourceTaskId, candidateId) {
    missionRow(missionId);
    const sourceTask = taskRow(sourceTaskId);
    if (sourceTask.mission_id !== missionId || sourceTask.agent_id !== "data-scout"
      || sourceTask.task_type !== "finance_research" || sourceTask.status !== "completed"
      || sourceTask.verification_status !== "passed") {
      throw fail("evidence_claim_source_task_not_reviewable", "A claim disposition requires a completed, Risk-passed Data Scout finance-research task in this mission.", 409);
    }

    const sourceArtifact = db.prepare("SELECT * FROM task_artifacts WHERE mission_id=? AND task_id=?")
      .get(missionId, sourceTaskId);
    if (!sourceArtifact || sourceArtifact.content_hash !== sourceTask.output_hash
      || !/^sha256:[a-f0-9]{64}$/.test(sourceArtifact.content_hash ?? "")
      || sha256(sourceArtifact.content_json) !== sourceArtifact.content_hash) {
      throw fail("evidence_claim_source_artifact_mismatch", "The source task must have one intact artifact whose hash matches the completed task.", 409);
    }
    const sourceArtifactContent = json(sourceArtifact.content_json);
    if (!sourceArtifactContent || typeof sourceArtifactContent.runId !== "string") {
      throw fail("evidence_claim_source_run_missing", "The source artifact must identify its exact completed run.", 409);
    }
    const sourceRun = db.prepare("SELECT * FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id='data-scout' AND status='completed'")
      .get(sourceArtifactContent.runId, sourceTaskId);
    if (!sourceRun) throw fail("evidence_claim_source_run_mismatch", "The source artifact must belong to the exact completed Data Scout run.", 409);
    const sourceFactIds = new Set(Array.isArray(sourceArtifactContent.evidenceFactIds) ? sourceArtifactContent.evidenceFactIds : []);

    const receipts = db.prepare(
      "SELECT * FROM task_verification_receipts WHERE mission_id=? AND target_task_id=? AND reviewer_agent_id='risk-auditor' AND passed=1 ORDER BY created_at DESC LIMIT 20",
    ).all(missionId, sourceTaskId);
    for (const receipt of receipts) {
      const receiptChecks = json(receipt.checks_json) ?? {};
      if (receipt.target_run_id !== sourceRun.run_id
        || receipt.target_artifact_id !== sourceArtifact.artifact_id
        || receipt.target_artifact_hash !== sourceArtifact.content_hash
        || receiptChecks.taskCompleted !== true
        || receiptChecks.artifactHashMatchesTask !== true
        || receiptChecks.evidenceLinksExist !== true
        || receiptChecks.dataScoutSourceEvidenceIntegrity !== true
        || receiptChecks.dataScoutClaimCandidateReviewBound !== true) continue;

      const reviewerTask = taskRow(receipt.reviewer_task_id);
      if (reviewerTask.mission_id !== missionId || reviewerTask.agent_id !== "risk-auditor"
        || reviewerTask.task_type !== "risk_review" || reviewerTask.status !== "completed") continue;
      const reviewerRun = db.prepare("SELECT * FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id='risk-auditor' AND status='completed'")
        .get(receipt.reviewer_run_id, reviewerTask.task_id);
      if (!reviewerRun) continue;
      const reviewerInvocation = db.prepare("SELECT * FROM agent_tool_invocations WHERE invocation_id=?")
        .get(receipt.reviewer_invocation_id);
      if (!reviewerInvocation || reviewerInvocation.mission_id !== missionId
        || reviewerInvocation.task_id !== reviewerTask.task_id
        || reviewerInvocation.run_id !== reviewerRun.run_id
        || reviewerInvocation.agent_id !== "risk-auditor"
        || reviewerInvocation.tool_id !== "risk.artifact.verify"
        || reviewerInvocation.status !== "succeeded"
        || reviewerInvocation.output_hash !== receipt.reviewer_output_hash) continue;

      const reviewerArtifact = db.prepare("SELECT * FROM task_artifacts WHERE mission_id=? AND task_id=?")
        .get(missionId, reviewerTask.task_id);
      if (!reviewerArtifact || reviewerArtifact.content_hash !== reviewerTask.output_hash
        || sha256(reviewerArtifact.content_json) !== reviewerArtifact.content_hash) continue;
      const reviewerArtifactContent = json(reviewerArtifact.content_json);
      if (!reviewerArtifactContent || reviewerArtifactContent.runId !== reviewerRun.run_id) continue;

      const matchingToolResults = (Array.isArray(reviewerArtifactContent.toolResults) ? reviewerArtifactContent.toolResults : [])
        .filter(item => item?.toolId === "risk.artifact.verify"
          && item.toolInvocationId === reviewerInvocation.invocation_id
          && item.result?.targetTaskId === sourceTaskId
          && item.result?.targetRunId === sourceRun.run_id
          && item.result?.targetArtifactId === sourceArtifact.artifact_id
          && item.result?.targetArtifactHash === sourceArtifact.content_hash
          && item.result?.verificationId === receipt.verification_id
          && item.result?.verificationPassed === true
          && item.result?.checks
          && Object.keys(item.result.checks).length === Object.keys(receiptChecks).length
          && Object.entries(receiptChecks).every(([key, value]) => item.result.checks[key] === value));
      if (matchingToolResults.length !== 1) continue;

      const riskResult = matchingToolResults[0].result;
      const review = riskResult.dataScoutFinancialClaimReview;
      const sourceEvidenceAssessment = riskResult.sourceEvidenceAssessment;
      const docket = review?.reviewDocket;
      if (!review || review.claimTruthStatus !== "not_assessed"
        || review.sourceIndependenceStatus !== "not_assessed"
        || review.crossSourceConflicts !== "not_assessed"
        || !sourceEvidenceAssessment || sourceEvidenceAssessment.passed !== true
        || !docket || docket.version !== "evidence_review_docket_v1"
        || docket.dispositionAuthority !== "human_review_only"
        || docket.automatedVerification !== "not_performed"
        || docket.reviewerDispatch !== "not_requested") continue;

      const matchingDocketItems = (Array.isArray(docket.items) ? docket.items : [])
        .filter(item => item?.candidateId === candidateId);
      const matchingCandidates = (Array.isArray(review.candidates) ? review.candidates : [])
        .filter(candidate => candidate?.candidateId === candidateId);
      if (matchingDocketItems.length !== 1 || matchingCandidates.length !== 1) continue;
      const docketItem = matchingDocketItems[0];
      const candidate = matchingCandidates[0];
      const sourceIndex = candidate.sourceIndex;
      if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex > 2
        || docketItem.sourceIndex !== sourceIndex
        || docketItem.disposition !== null
        || candidate.status !== "candidate_unverified"
        || !sourceFactIds.size) continue;

      const reviewedSourceFactId = Array.isArray(review.sourceFactIds) ? review.sourceFactIds[sourceIndex] : null;
      const sourceProvenance = Array.isArray(review.sourceDateProvenance) ? review.sourceDateProvenance[sourceIndex] : null;
      if (typeof reviewedSourceFactId !== "string" || reviewedSourceFactId !== sourceProvenance?.sourceFactId
        || !sourceFactIds.has(reviewedSourceFactId)) continue;
      const matchingSourceChecks = (Array.isArray(sourceEvidenceAssessment.sourceChecks) ? sourceEvidenceAssessment.sourceChecks : [])
        .filter(item => item?.factId === reviewedSourceFactId);
      if (matchingSourceChecks.length !== 1) continue;
      const sourceCheck = matchingSourceChecks[0];
      if (sourceCheck.status !== "official_page_capture"
        || sourceCheck.passed !== true
        || sourceCheck.contentHashMatches !== true
        || sourceCheck.recordedByDataScout !== true
        || sourceCheck.officialUrlAllowed !== true
        || sourceCheck.sourceUrlMatches !== true
        || sourceCheck.retrievalTimestampMatches !== true
        || sourceCheck.fresh !== true
        || sourceCheck.sourceIdentityMapped !== true) continue;
      const sourceFact = db.prepare("SELECT * FROM evidence_facts WHERE fact_id=? AND mission_id=?")
        .get(reviewedSourceFactId, missionId);
      if (!sourceFact || sourceFact.recorded_by_agent_id !== "data-scout"
        || sourceFact.domain !== "financial_research"
        || !/^https:\/\/[^\s]+$/i.test(sourceFact.source_location)
        || !/^sha256:[a-f0-9]{64}$/.test(sourceFact.content_sha256)
        || sha256(sourceFact.content) !== sourceFact.content_sha256) continue;
      const sourcePayload = json(sourceFact.content);
      if (!sourcePayload || sourcePayload.sourceUrl !== sourceFact.source_location
        || typeof sourcePayload.excerpt !== "string"
        || sourceProvenance.retrievedAtUtc !== sourceFact.retrieved_at_utc) continue;

      return {
        sourceTask,
        sourceArtifact,
        sourceFact,
        sourceIndex,
        candidate,
        candidateJson: objectJson(candidate, "evidence_claim_candidate", 8_000),
        reviewerTask,
        reviewerRun,
        reviewerInvocation,
        reviewerArtifact,
        verificationId: receipt.verification_id,
      };
    }
    throw fail("evidence_claim_risk_review_missing", "No completed invocation-bound Risk Auditor receipt contains this exact unverified claim docket and source lineage.", 409);
  }

  function listEvidenceClaimDispositions(input = {}) {
    const missionId = clean(input.missionId, 100, "mission_id");
    missionRow(missionId);
    const filters = ["mission_id=?"];
    const values = [missionId];
    if (input.sourceTaskId != null && input.sourceTaskId !== "") {
      filters.push("source_task_id=?");
      values.push(clean(input.sourceTaskId, 100, "source_task_id"));
    }
    if (input.candidateId != null && input.candidateId !== "") {
      filters.push("candidate_id=?");
      values.push(clean(input.candidateId, 80, "candidate_id"));
    }
    const limit = Math.max(1, Math.min(500, Number.isInteger(input.limit) ? input.limit : 200));
    return db.prepare(
      "SELECT * FROM evidence_claim_dispositions WHERE " + filters.join(" AND ") + " ORDER BY rowid ASC LIMIT ?",
    ).all(...values, limit).map(parseEvidenceClaimDisposition);
  }

  function recordEvidenceClaimDisposition(input = {}) {
    const allowedKeys = new Set([
      "missionId", "sourceTaskId", "candidateId", "disposition", "rationale",
      "requestId", "expectedPreviousDispositionId",
    ]);
    if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.keys(input).some(key => !allowedKeys.has(key))) {
      throw fail("invalid_evidence_claim_disposition", "Only the mission, source task, candidate, disposition, rationale, request ID and expected previous decision may be submitted.");
    }
    if (!Object.prototype.hasOwnProperty.call(input, "expectedPreviousDispositionId")) {
      throw fail("expected_previous_disposition_required", "expectedPreviousDispositionId must be supplied; use null for the first decision.", 409);
    }
    const missionId = clean(input.missionId, 100, "mission_id");
    const sourceTaskId = clean(input.sourceTaskId, 100, "source_task_id");
    const candidateId = clean(input.candidateId, 80, "candidate_id");
    if (!/^claim_[a-f0-9]{20}$/.test(candidateId)) throw fail("invalid_candidate_id", "candidateId must identify a canonical extracted claim candidate.");
    const disposition = clean(input.disposition, 40, "disposition");
    if (!["supported_after_review", "rejected_after_review", "more_evidence_required"].includes(disposition)) {
      throw fail("invalid_claim_disposition", "Only supported_after_review, rejected_after_review or more_evidence_required are valid owner dispositions.");
    }
    const rationale = clean(input.rationale, 2_000, "rationale");
    if (rationale.length < 20) throw fail("rationale_too_short", "A human review rationale must contain at least 20 characters.");
    const requestId = clean(input.requestId, 120, "request_id");
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{15,119}$/.test(requestId)) {
      throw fail("invalid_request_id", "requestId must be a client-generated idempotency key of 16 to 120 safe characters.");
    }
    const expectedPreviousDispositionId = input.expectedPreviousDispositionId === null
      ? null : clean(input.expectedPreviousDispositionId, 100, "expected_previous_disposition_id");

    return transaction(() => {
      const existing = db.prepare("SELECT * FROM evidence_claim_dispositions WHERE idempotency_key=?").get(requestId);
      if (existing) {
        const sameRequest = existing.mission_id === missionId
          && existing.source_task_id === sourceTaskId
          && existing.candidate_id === candidateId
          && existing.disposition === disposition
          && existing.rationale === rationale
          && existing.expected_previous_disposition_id === expectedPreviousDispositionId;
        if (!sameRequest) throw fail("idempotency_key_conflict", "requestId was already used for a different claim disposition.", 409);
        return { ...parseEvidenceClaimDisposition(existing), replayed: true };
      }

      const resolved = resolveEvidenceClaimReviewCandidate(missionId, sourceTaskId, candidateId);
      const latest = db.prepare(
        "SELECT disposition_id FROM evidence_claim_dispositions WHERE mission_id=? AND source_task_id=? AND candidate_id=? ORDER BY rowid DESC LIMIT 1",
      ).get(missionId, sourceTaskId, candidateId);
      const latestId = latest?.disposition_id ?? null;
      if (latestId !== expectedPreviousDispositionId) {
        throw fail("evidence_claim_disposition_conflict", "The expected previous decision does not match the latest saved decision; reload the review history before revising it.", 409);
      }

      const dispositionId = id("ecdisp");
      const createdAt = iso(options.now ? options.now() : new Date(), "created_at");
      const candidateHash = sha256(resolved.candidateJson);
      db.prepare(
        "INSERT INTO evidence_claim_dispositions(disposition_id,mission_id,source_task_id,source_artifact_id,source_artifact_hash,source_fact_id,source_fact_hash,candidate_id,source_index,candidate_json,candidate_hash,reviewer_task_id,reviewer_run_id,reviewer_invocation_id,reviewer_output_hash,reviewer_artifact_id,reviewer_artifact_hash,verification_id,disposition,rationale,reviewer_type,idempotency_key,expected_previous_disposition_id,supersedes_disposition_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        dispositionId, missionId, sourceTaskId, resolved.sourceArtifact.artifact_id,
        resolved.sourceArtifact.content_hash, resolved.sourceFact.fact_id,
        resolved.sourceFact.content_sha256, candidateId, resolved.sourceIndex,
        resolved.candidateJson, candidateHash, resolved.reviewerTask.task_id,
        resolved.reviewerRun.run_id, resolved.reviewerInvocation.invocation_id,
        resolved.reviewerInvocation.output_hash, resolved.reviewerArtifact.artifact_id,
        resolved.reviewerArtifact.content_hash, resolved.verificationId, disposition,
        rationale, "authenticated_local_reviewer", requestId, expectedPreviousDispositionId,
        expectedPreviousDispositionId, createdAt,
      );
      writeTrace({
        missionId, taskId: sourceTaskId, agentId: null,
        eventType: "evidence.claim_disposition_recorded",
        summary: "Authenticated local owner recorded an append-only claim-level review disposition.",
        details: {
          dispositionId, candidateId, disposition, sourceFactId: resolved.sourceFact.fact_id,
          sourceFactHash: resolved.sourceFact.content_sha256, sourceArtifactHash: resolved.sourceArtifact.content_hash,
          reviewerTaskId: resolved.reviewerTask.task_id, reviewerInvocationId: resolved.reviewerInvocation.invocation_id,
          verificationId: resolved.verificationId, supersedesDispositionId: expectedPreviousDispositionId,
          reviewerType: "authenticated_local_reviewer",
          reviewAuthority: "local_owner_bearer_token",
        },
        createdAt,
      });
      return parseEvidenceClaimDisposition(
        db.prepare("SELECT * FROM evidence_claim_dispositions WHERE disposition_id=?").get(dispositionId),
      );
    });
  }

  function recordEvidence(input = {}) {
    const agentId = clean(input.agentId ?? "data-scout", 80, "agent_id");
    hasPermission(agentId, "evidence.create");
    const domain = clean(input.domain, 48, "domain");
    if (!EVIDENCE_DOMAINS.has(domain)) throw fail("evidence_domain_not_allowed", "Evidence must be finance-related or first-party website telemetry.");
    const claim = clean(input.claim, 1200, "claim");
    const sourceLocation = clean(input.sourceLocation, 2048, "source_location");
    const userSuppliedReference = /^user-supplied:\/\/[a-z0-9][a-z0-9._/-]{0,180}$/i.test(sourceLocation)
      && !sourceLocation.split("/").some(segment => segment === "." || segment === "..");
    if (!/^https:\/\/[^\s]+$/i.test(sourceLocation) && !/^SELECT\b/i.test(sourceLocation)
      && !(domain === "user_feedback" && userSuppliedReference)) {
      throw fail("invalid_source_location", "Evidence source_location must be an HTTPS URL, a recorded read-only SELECT query, or a typed user-supplied reference in the user_feedback domain.");
    }
    const content = clean(input.content ?? claim, 20_000, "content");
    if (typeof input.retrievedAtUtc !== "string") throw fail("invalid_retrieved_at_utc", "retrievedAtUtc is required and must be UTC.");
    const retrievedAtUtc = iso(input.retrievedAtUtc, "retrieved_at_utc");
    if (!retrievedAtUtc.endsWith("Z")) throw fail("timestamp_must_be_utc", "retrievedAtUtc must be expressed in UTC.");
    const ttlSeconds = Number(input.ttlSeconds ?? 900);
    if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 31_536_000) throw fail("invalid_ttl", "ttlSeconds must be between 1 and 31,536,000.");
    const missionId = input.missionId ? clean(input.missionId, 100, "mission_id") : null;
    if (missionId) missionRow(missionId);
    const factId = id("fin");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    const contentSha = sha256(content);
    db.prepare("INSERT INTO evidence_facts(fact_id,mission_id,domain,claim,source_location,retrieved_at_utc,ttl_seconds,content,content_sha256,recorded_by_agent_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(factId, missionId, domain, claim, sourceLocation, retrievedAtUtc, ttlSeconds, content, contentSha, agentId, now);
    writeTrace({ missionId, agentId, eventType: "evidence.recorded", summary: "Recorded a timestamped finance-domain evidence fact.", details: { factId, domain, contentSha }, createdAt: now });
    return { factId, domain, claim, sourceLocation, retrievedAtUtc, ttlSeconds, contentSha256: contentSha, freshness: getEvidenceFreshness(retrievedAtUtc, ttlSeconds, now), recordedByAgentId: agentId, createdAt: now };
  }
  function listEvidence(missionId, limit = 100) {
    const bounded = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : 100));
    const rows = missionId
      ? db.prepare("SELECT * FROM evidence_facts WHERE mission_id=? ORDER BY retrieved_at_utc DESC LIMIT ?").all(missionId, bounded)
      : db.prepare("SELECT * FROM evidence_facts ORDER BY retrieved_at_utc DESC LIMIT ?").all(bounded);
    const now = options.now ? options.now() : new Date();
    return rows.map(row => ({
      factId: row.fact_id, missionId: row.mission_id, domain: row.domain, claim: row.claim,
      sourceLocation: row.source_location, retrievedAtUtc: row.retrieved_at_utc, ttlSeconds: row.ttl_seconds,
      content: row.content, contentSha256: row.content_sha256, recordedByAgentId: row.recorded_by_agent_id,
      freshness: getEvidenceFreshness(row.retrieved_at_utc, row.ttl_seconds, now), createdAt: row.created_at,
    }));
  }
  function sendMessage(input = {}) {
    const senderAgentId = clean(input.senderAgentId, 80, "sender_agent_id");
    hasPermission(senderAgentId, "messages.send");
    const recipientAgentId = clean(input.recipientAgentId, 80, "recipient_agent_id");
    const recipient = agentRow(recipientAgentId);
    if (recipient.status === "paused") throw fail("recipient_agent_paused", "The recipient agent is paused.", 409);
    const messageType = clean(input.messageType, 48, "message_type");
    if (!MESSAGE_TYPES.has(messageType)) throw fail("invalid_message_type", "Unsupported structured agent message type.");
    const missionId = input.missionId ? clean(input.missionId, 100, "mission_id") : null;
    if (missionId) missionRow(missionId);
    const payloadJson = objectJson(input.payload ?? {}, "message_payload", 16_000);
    const messageId = id("msg");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO task_messages(message_id,mission_id,sender_agent_id,recipient_agent_id,message_type,payload_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(messageId, missionId, senderAgentId, recipientAgentId, messageType, payloadJson, "pending", now, now);
    writeTrace({ missionId, agentId: senderAgentId, eventType: "agent.message_sent", summary: "Sent a structured message to another specialist.", details: { messageId, recipientAgentId, messageType }, createdAt: now });
    return { messageId, missionId, senderAgentId, recipientAgentId, messageType, payload: json(payloadJson), status: "pending", createdAt: now };
  }
  function listMessages(agentId, limit = 50) {
    agentRow(agentId);
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
    return db.prepare("SELECT * FROM task_messages WHERE recipient_agent_id=? OR sender_agent_id=? ORDER BY created_at DESC LIMIT ?")
      .all(agentId, agentId, bounded).map(row => ({
        messageId: row.message_id, missionId: row.mission_id, senderAgentId: row.sender_agent_id,
        recipientAgentId: row.recipient_agent_id, messageType: row.message_type,
        payload: json(row.payload_json) ?? {}, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
      }));
  }
  function updateMessageStatus(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    agentRow(agentId);
    const messageId = clean(input.messageId, 100, "message_id");
    const status = input.status;
    if (!["read", "completed", "rejected"].includes(status)) throw fail("invalid_message_status", "Unsupported message status.");
    const row = db.prepare("SELECT * FROM task_messages WHERE message_id=?").get(messageId);
    if (!row) throw fail("message_not_found", "Message was not found.", 404);
    if (row.recipient_agent_id !== agentId) throw fail("message_recipient_mismatch", "Only the recipient can update this message.", 403);
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("UPDATE task_messages SET status=?,updated_at=? WHERE message_id=?").run(status, now, messageId);
    writeTrace({ missionId: row.mission_id, agentId, eventType: "agent.message_updated", summary: "Updated a received specialist message.", details: { messageId, status }, createdAt: now });
    return { messageId, status, updatedAt: now };
  }
  function recordMemory(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "memory.write");
    const memoryType = clean(input.memoryType, 48, "memory_type");
    if (!["working_note", "lesson", "research_lead", "validated_rule"].includes(memoryType)) throw fail("invalid_memory_type", "Unsupported private memory type.");
    const title = clean(input.title, 160, "title");
    const content = clean(input.content, 8000, "content");
    const evidenceIds = Array.isArray(input.evidenceIds) ? input.evidenceIds.slice(0, 20).map(value => clean(value, 100, "fact_id")) : [];
    for (const factId of evidenceIds) {
      if (!db.prepare("SELECT 1 AS found FROM evidence_facts WHERE fact_id=?").get(factId)) throw fail("evidence_not_found", "A referenced evidence fact does not exist.", 404);
    }
    const memoryId = id("mem");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO agent_memory(memory_id,agent_id,memory_type,title,content,evidence_ids_json,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(memoryId, agentId, memoryType, title, content, JSON.stringify(evidenceIds), now);
    writeTrace({ agentId, eventType: "agent.memory_saved", summary: "Saved a private memory item.", details: { memoryId, memoryType, evidenceIds }, createdAt: now });
    return { memoryId, agentId, memoryType, title, content, evidenceIds, createdAt: now };
  }
  function listMemory(agentId, limit = 50) {
    agentRow(agentId);
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
    return db.prepare("SELECT * FROM agent_memory WHERE agent_id=? ORDER BY created_at DESC LIMIT ?").all(agentId, bounded).map(row => ({
      memoryId: row.memory_id, agentId: row.agent_id, memoryType: row.memory_type,
      title: row.title, content: row.content, evidenceIds: json(row.evidence_ids_json) ?? [], createdAt: row.created_at,
    }));
  }
  function normalizeWorkspaceKey(value, allowEmpty = false) {
    if (allowEmpty && (value === undefined || value === null || value === "")) return "";
    const key = clean(value, 120, "workspace_key").toLowerCase();
    if (!/^[a-z0-9][a-z0-9._/-]{0,119}$/.test(key) || key.includes("..")) {
      throw fail("invalid_workspace_key", "Workspace keys must use lowercase letters, digits, dots, underscores, slashes or hyphens.");
    }
    return key;
  }
  function assertWorkspaceOwner(ownerAgentId, accessingAgentId) {
    const owner = clean(ownerAgentId, 80, "agent_id");
    const accessor = clean(accessingAgentId ?? ownerAgentId, 80, "accessing_agent_id");
    if (owner !== accessor) throw fail("workspace_owner_mismatch", "An agent can access only its own private workspace.", 403);
    return owner;
  }
  function inspectWorkspaceValue(value, depth = 0) {
    if (depth > 8) throw fail("workspace_nesting_too_deep", "Workspace values may not exceed eight nested object or array levels.");
    if (Array.isArray(value)) {
      for (const item of value) inspectWorkspaceValue(item, depth + 1);
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (/(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|private[_-]?key|credential|bearer)/i.test(key)) {
          throw fail("workspace_sensitive_field_blocked", "Credentials and secret-like fields must not be stored in an agent workspace.", 403);
        }
        inspectWorkspaceValue(child, depth + 1);
      }
    }
  }
  function parseWorkspaceItem(row, includeValue = false) {
    const item = {
      workspaceItemId: row.workspace_item_id, agentId: row.agent_id, key: row.item_key,
      valueHash: row.value_hash, version: row.version,
      byteLength: Buffer.byteLength(row.value_json, "utf8"),
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
    if (includeValue) item.value = json(row.value_json) ?? {};
    return item;
  }
  function listWorkspace(agentId, keyPrefix = "", limit = 20, accessingAgentId = agentId) {
    const owner = assertWorkspaceOwner(agentId, accessingAgentId);
    hasPermission(owner, "workspace.read");
    const prefix = normalizeWorkspaceKey(keyPrefix, true);
    const bounded = Math.max(1, Math.min(20, Number.isInteger(limit) ? limit : 20));
    return db.prepare("SELECT workspace_item_id,agent_id,item_key,value_json,value_hash,version,created_at,updated_at FROM agent_workspace_items WHERE agent_id=? AND substr(item_key,1,length(?))=? ORDER BY updated_at DESC,item_key ASC LIMIT ?")
      .all(owner, prefix, prefix, bounded).map(row => parseWorkspaceItem(row, false));
  }
  function readWorkspace(agentId, keyValue, accessingAgentId = agentId) {
    const owner = assertWorkspaceOwner(agentId, accessingAgentId);
    hasPermission(owner, "workspace.read");
    const key = normalizeWorkspaceKey(keyValue);
    const row = db.prepare("SELECT * FROM agent_workspace_items WHERE agent_id=? AND item_key=?").get(owner, key);
    return row ? parseWorkspaceItem(row, true) : null;
  }
  function writeWorkspace(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "workspace.write");
    const key = normalizeWorkspaceKey(input.key);
    const expectedVersion = input.expectedVersion;
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion > 1_000_000) {
      throw fail("invalid_workspace_version", "expectedVersion must be an integer between zero and one million.");
    }
    const valueJson = objectJson(input.value, "workspace_value", 7_500);
    inspectWorkspaceValue(json(valueJson));
    const valueHash = sha256(valueJson);
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    return transaction(() => {
      const current = db.prepare("SELECT * FROM agent_workspace_items WHERE agent_id=? AND item_key=?").get(agentId, key);
      const currentVersion = current?.version ?? 0;
      if (currentVersion !== expectedVersion) {
        throw fail("workspace_version_conflict", "The workspace item changed. Read the latest version before retrying.", 409);
      }
      let workspaceItemId;
      if (current) {
        workspaceItemId = current.workspace_item_id;
        db.prepare("UPDATE agent_workspace_items SET value_json=?,value_hash=?,version=version+1,updated_at=? WHERE workspace_item_id=? AND version=?")
          .run(valueJson, valueHash, now, workspaceItemId, expectedVersion);
      } else {
        const count = db.prepare("SELECT COUNT(*) AS count FROM agent_workspace_items WHERE agent_id=?").get(agentId).count;
        if (count >= 100) throw fail("workspace_item_limit", "An agent workspace is limited to one hundred items.", 413);
        workspaceItemId = id("wsi");
        db.prepare("INSERT INTO agent_workspace_items(workspace_item_id,agent_id,item_key,value_json,value_hash,version,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)")
          .run(workspaceItemId, agentId, key, valueJson, valueHash, now, now);
      }
      const row = db.prepare("SELECT * FROM agent_workspace_items WHERE workspace_item_id=?").get(workspaceItemId);
      writeTrace({
        agentId, eventType: "agent.workspace_saved",
        summary: "Saved a versioned item in the agent's private workspace.",
        details: { workspaceItemId, key, version: row.version, valueHash, byteLength: Buffer.byteLength(valueJson, "utf8") },
        createdAt: now,
      });
      return parseWorkspaceItem(row, false);
    });
  }
  function getWorkerControl() {
    const row = db.prepare("SELECT * FROM agent_os_control WHERE singleton=1").get();
    return {
      enabled: Boolean(row?.enabled),
      intervalSeconds: row?.interval_seconds ?? 60,
      maxTasksPerTick: row?.max_tasks_per_tick ?? 1,
      nextAgentIndex: row?.next_agent_index ?? 0,
      lastTickAt: row?.last_tick_at ?? null,
      lastTickStatus: row?.last_tick_status ?? "disabled",
      lastTickSummary: json(row?.last_tick_summary_json ?? "{}") ?? {},
      updatedAt: row?.updated_at ?? null,
      executionMode: "local_companion_only",
      defaultEnabled: false,
    };
  }
  function updateWorkerControl(input = {}) {
    const actorId = clean(input.updatedByAgentId ?? "commander", 80, "updated_by_agent_id");
    hasPermission(actorId, "schedules.manage");
    if (actorId !== "commander") throw fail("commander_only", "Only Commander can change local worker policy.", 403);
    if (typeof input.enabled !== "boolean") throw fail("invalid_worker_state", "enabled must be a boolean.");
    const intervalSeconds = Number(input.intervalSeconds ?? getWorkerControl().intervalSeconds);
    const maxTasksPerTick = Number(input.maxTasksPerTick ?? getWorkerControl().maxTasksPerTick);
    if (!Number.isInteger(intervalSeconds) || intervalSeconds < 60 || intervalSeconds > 3600) {
      throw fail("invalid_worker_interval", "Local worker interval must be between 60 and 3,600 seconds.");
    }
    if (!Number.isInteger(maxTasksPerTick) || maxTasksPerTick < 1 || maxTasksPerTick > 5) {
      throw fail("invalid_worker_budget", "Local worker task budget must be between 1 and 5 tasks per tick.");
    }
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("UPDATE agent_os_control SET enabled=?,interval_seconds=?,max_tasks_per_tick=?,updated_at=? WHERE singleton=1")
      .run(input.enabled ? 1 : 0, intervalSeconds, maxTasksPerTick, now);
    writeTrace({
      agentId: actorId,
      eventType: input.enabled ? "worker.enabled" : "worker.disabled",
      summary: input.enabled ? "Commander enabled the bounded local scheduled agent runner." : "Commander disabled the local scheduled agent runner.",
      details: { intervalSeconds, maxTasksPerTick, executionMode: "local_companion_only" },
      createdAt: now,
    });
    return getWorkerControl();
  }
  function recordWorkerTick(input = {}) {
    const status = clean(input.status, 48, "worker_tick_status");
    if (!["completed", "idle", "partial", "failed", "manual"].includes(status)) {
      throw fail("invalid_worker_tick_status", "Unsupported worker tick status.");
    }
    const nextAgentIndex = Number(input.nextAgentIndex ?? getWorkerControl().nextAgentIndex);
    if (!Number.isInteger(nextAgentIndex) || nextAgentIndex < 0 || nextAgentIndex > 4) {
      throw fail("invalid_worker_cursor", "Worker agent cursor must be between 0 and 4.");
    }
    const summaryJson = objectJson(input.summary ?? {}, "worker_tick_summary", 12_000);
    const now = iso(options.now ? options.now() : new Date(), "tick_at");
    db.prepare("UPDATE agent_os_control SET next_agent_index=?,last_tick_at=?,last_tick_status=?,last_tick_summary_json=?,updated_at=? WHERE singleton=1")
      .run(nextAgentIndex, now, status, summaryJson, now);
    writeTrace({
      agentId: "commander",
      eventType: "worker.tick",
      summary: "Recorded a bounded local worker tick.",
      details: { status, nextAgentIndex, summary: json(summaryJson) },
      createdAt: now,
    });
    return getWorkerControl();
  }
  function createSchedule(input = {}) {
    hasPermission(input.createdByAgentId ?? "commander", "schedules.manage");
    const name = clean(input.name, 120, "schedule_name");
    const agentId = clean(input.agentId, 80, "agent_id");
    const target = agentRow(agentId);
    if (target.status === "paused") throw fail("agent_paused", "Cannot schedule work for a paused agent.", 409);
    // Scheduling is another task-intake boundary: only role-owned executable
    // specialist work may be persisted as a recurring trigger.
    resolveScheduledTaskType(agentId);
    const objective = clean(input.objective, 500, "objective");
    const intervalSeconds = Number(input.intervalSeconds);
    if (!Number.isInteger(intervalSeconds) || intervalSeconds < 60 || intervalSeconds > 86400) throw fail("invalid_interval", "Schedules must repeat every 60 to 86,400 seconds.");
    const nowDate = options.now ? options.now() : new Date();
    const now = iso(nowDate, "created_at");
    const nextRunAt = input.nextRunAt ? iso(input.nextRunAt, "next_run_at") : new Date(nowDate.getTime() + intervalSeconds * 1000).toISOString();
    const scheduleId = id("sch");
    db.prepare("INSERT INTO agent_schedules(schedule_id,name,agent_id,objective,interval_seconds,next_run_at,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)")
      .run(scheduleId, name, agentId, objective, intervalSeconds, nextRunAt, now, now);
    writeTrace({ agentId: input.createdByAgentId ?? "commander", eventType: "schedule.created", summary: "Created a bounded recurring finance mission trigger.", details: { scheduleId, targetAgentId: agentId, intervalSeconds, nextRunAt }, createdAt: now });
    return { scheduleId, name, agentId, objective, intervalSeconds, nextRunAt, enabled: true, createdAt: now };
  }
  function listSchedules() {
    return db.prepare("SELECT * FROM agent_schedules ORDER BY created_at DESC").all().map(row => ({
      scheduleId: row.schedule_id, name: row.name, agentId: row.agent_id, objective: row.objective,
      intervalSeconds: row.interval_seconds, nextRunAt: row.next_run_at, enabled: Boolean(row.enabled),
      lastMissionId: row.last_mission_id, createdAt: row.created_at, updatedAt: row.updated_at,
    }));
  }
  function setScheduleEnabled(input = {}) {
    hasPermission(input.updatedByAgentId ?? "commander", "schedules.manage");
    const scheduleId = clean(input.scheduleId, 100, "schedule_id");
    const enabled = input.enabled;
    if (typeof enabled !== "boolean") throw fail("invalid_schedule_state", "enabled must be a boolean.");
    const row = db.prepare("SELECT * FROM agent_schedules WHERE schedule_id=?").get(scheduleId);
    if (!row) throw fail("schedule_not_found", "Schedule was not found.", 404);
    const now = iso(options.now ? options.now() : new Date(), "updated_at");
    db.prepare("UPDATE agent_schedules SET enabled=?,updated_at=? WHERE schedule_id=?").run(enabled ? 1 : 0, now, scheduleId);
    writeTrace({ agentId: input.updatedByAgentId ?? "commander", eventType: "schedule.updated", summary: enabled ? "Enabled a recurring mission trigger." : "Paused a recurring mission trigger.", details: { scheduleId }, createdAt: now });
    return listSchedules().find(item => item.scheduleId === scheduleId);
  }
  function runDueSchedules(nowInput) {
    const now = iso(nowInput ?? (options.now ? options.now() : new Date()), "now");
    return transaction(() => {
      const due = db.prepare("SELECT * FROM agent_schedules WHERE enabled=1 AND next_run_at<=? ORDER BY next_run_at LIMIT 20").all(now);
      const created = [];
      for (const schedule of due) {
        // Recheck ownership at tick time as persisted schedules may outlive a
        // deployment or be changed by a legacy writer outside createSchedule.
        const taskType = resolveScheduledTaskType(schedule.agent_id);
        const missionId = id("mis"), taskId = id("tsk");
        const objective = schedule.objective;
        db.prepare("INSERT INTO missions(mission_id,objective,scope,status,priority,created_by_agent_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(missionId, objective, AGENT_OS_SCOPE, "running", 3, "commander", now, now);
        db.prepare("INSERT INTO agent_tasks(task_id,mission_id,agent_id,requested_by_agent_id,task_type,objective,status,priority,input_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
          .run(taskId, missionId, schedule.agent_id, "commander", taskType, objective, "queued", 3, "{}", now, now);
        const nextRun = new Date(new Date(now).getTime() + schedule.interval_seconds * 1000).toISOString();
        db.prepare("UPDATE agent_schedules SET next_run_at=?,last_mission_id=?,updated_at=? WHERE schedule_id=?")
          .run(nextRun, missionId, now, schedule.schedule_id);
        writeTrace({ missionId, taskId, agentId: "commander", eventType: "schedule.triggered", summary: "Scheduled mission was created and queued for its assigned agent.", details: { scheduleId: schedule.schedule_id, assignedAgentId: schedule.agent_id, nextRunAt: nextRun }, createdAt: now });
        created.push({ scheduleId: schedule.schedule_id, missionId, taskId, agentId: schedule.agent_id, nextRunAt: nextRun });
      }
      return created;
    });
  }
  function saveCheckpoint(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "tasks.execute");
    const taskId = clean(input.taskId, 100, "task_id");
    const runId = clean(input.runId, 100, "run_id");
    const checkpointName = clean(input.checkpointName, 120, "checkpoint_name");
    const task = taskRow(taskId);
    if (task.agent_id !== agentId || task.status !== "running") throw fail("checkpoint_task_not_owned", "Only the assigned agent can checkpoint its running task.", 403);
    const run = db.prepare("SELECT * FROM agent_runs WHERE run_id=? AND task_id=? AND agent_id=? AND status='running'").get(runId, taskId, agentId);
    if (!run) throw fail("checkpoint_run_not_active", "Checkpoint must refer to this agent's active run.", 409);
    const stateJson = objectJson(input.state ?? {}, "checkpoint_state", 64_000);
    const checkpointId = id("ckpt");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    const stateHash = sha256(stateJson);
    db.prepare("INSERT INTO task_checkpoints(checkpoint_id,task_id,run_id,agent_id,checkpoint_name,state_json,state_hash,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(checkpointId, taskId, runId, agentId, checkpointName, stateJson, stateHash, now);
    writeTrace({ missionId: task.mission_id, taskId, agentId, eventType: "task.checkpoint_saved", summary: "Saved a bounded task checkpoint for recovery.", details: { checkpointId, runId, checkpointName, stateHash }, createdAt: now });
    return { checkpointId, taskId, runId, agentId, checkpointName, state: json(stateJson), stateHash, createdAt: now };
  }
  function listCheckpoints(input = {}) {
    const taskId = input.taskId ? clean(input.taskId, 100, "task_id") : null;
    const agentId = input.agentId ? clean(input.agentId, 80, "agent_id") : null;
    const limit = Math.max(1, Math.min(100, Number.isInteger(input.limit) ? input.limit : 50));
    const rows = taskId
      ? db.prepare("SELECT * FROM task_checkpoints WHERE task_id=? ORDER BY created_at DESC LIMIT ?").all(taskId, limit)
      : agentId
        ? db.prepare("SELECT * FROM task_checkpoints WHERE agent_id=? ORDER BY created_at DESC LIMIT ?").all(agentId, limit)
        : db.prepare("SELECT * FROM task_checkpoints ORDER BY created_at DESC LIMIT ?").all(limit);
    return rows.map(row => ({ checkpointId: row.checkpoint_id, taskId: row.task_id, runId: row.run_id, agentId: row.agent_id, checkpointName: row.checkpoint_name, state: json(row.state_json) ?? {}, stateHash: row.state_hash, createdAt: row.created_at }));
  }
  function listRuns(input = {}) {
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const missionId = input.missionId == null || input.missionId === ""
      ? null : clean(input.missionId, 100, "mission_id");
    const rows = input.taskId
      ? db.prepare("SELECT * FROM agent_runs WHERE task_id=? ORDER BY started_at DESC LIMIT ?").all(input.taskId, limit)
      : missionId
        ? db.prepare("SELECT r.* FROM agent_runs r JOIN agent_tasks t ON t.task_id=r.task_id WHERE t.mission_id=? ORDER BY r.started_at DESC LIMIT ?").all(missionId, limit)
        : input.agentId
          ? db.prepare("SELECT * FROM agent_runs WHERE agent_id=? ORDER BY started_at DESC LIMIT ?").all(input.agentId, limit)
          : db.prepare("SELECT * FROM agent_runs ORDER BY started_at DESC LIMIT ?").all(limit);
    return rows.map(row => ({
      runId: row.run_id, taskId: row.task_id, agentId: row.agent_id, status: row.status,
      startedAt: row.started_at, finishedAt: row.finished_at, summary: row.summary,
    }));
  }
  function listTrace(input = {}) {
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const rows = input.missionId
      ? db.prepare("SELECT * FROM agent_trace WHERE mission_id=? ORDER BY created_at DESC LIMIT ?").all(input.missionId, limit)
      : db.prepare("SELECT * FROM agent_trace ORDER BY created_at DESC LIMIT ?").all(limit);
    return rows.map(row => ({
      traceId: row.trace_id, missionId: row.mission_id, taskId: row.task_id, agentId: row.agent_id,
      eventType: row.event_type, summary: row.summary, details: json(row.details_json) ?? {}, createdAt: row.created_at,
    }));
  }
  function listArtifacts(missionId) {
    const rows = db.prepare("SELECT * FROM task_artifacts WHERE mission_id=? ORDER BY created_at").all(missionId);
    return rows.map(row => ({
      artifactId: row.artifact_id, missionId: row.mission_id, taskId: row.task_id,
      artifactType: row.artifact_type, content: json(row.content_json) ?? {},
      contentHash: row.content_hash, createdAt: row.created_at,
    }));
  }
  function listTaskVerificationReceipts(input = {}) {
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const filters = [];
    const values = [];
    for (const [field, column] of [["missionId", "mission_id"], ["taskId", "target_task_id"], ["reviewerTaskId", "reviewer_task_id"]]) {
      if (input[field] != null && input[field] !== "") {
        filters.push(column + "=?");
        values.push(clean(input[field], 100, field));
      }
    }
    const where = filters.length ? " WHERE " + filters.join(" AND ") : "";
    return db.prepare("SELECT * FROM task_verification_receipts" + where + " ORDER BY created_at DESC,verification_id ASC LIMIT ?")
      .all(...values, limit).map(parseTaskVerificationReceipt);
  }
  function listTaskBenchmarkRecords(input = {}) {
    const requestedByAgentId = clean(input.requestedByAgentId ?? "commander", 80, "requested_by_agent_id");
    hasPermission(requestedByAgentId, "models.manage");
    const limit = Math.max(1, Math.min(100, Number.isInteger(input.limit) ? input.limit : 50));
    const filters = [
      "json_extract(input_json,'$.taskPurpose')='model_task_benchmark'",
      "status='completed'",
    ];
    const values = [];
    if (input.agentId != null && input.agentId !== "") {
      filters.push("agent_id=?");
      values.push(clean(input.agentId, 80, "agent_id"));
    }
    if (input.taskType != null && input.taskType !== "") {
      filters.push("task_type=?");
      values.push(clean(input.taskType, 80, "task_type"));
    }
    if (input.complexity != null && input.complexity !== "") {
      filters.push("COALESCE(complexity,'unclassified')=?");
      values.push(clean(input.complexity, 24, "complexity"));
    }
    if (input.suiteId != null && input.suiteId !== "") {
      filters.push("json_extract(input_json,'$.benchmarkSuiteId')=?");
      values.push(clean(input.suiteId, 180, "benchmark_suite_id"));
    }
    const taskRows = db.prepare(
      "SELECT * FROM agent_tasks WHERE " + filters.join(" AND ")
        + " ORDER BY COALESCE(completed_at,updated_at) DESC,task_id ASC LIMIT ?",
    ).all(...values, limit);
    return taskRows.map(taskRowValue => {
      const task = parseTask(taskRowValue);
      const artifactRow = db.prepare(
        "SELECT * FROM task_artifacts WHERE task_id=? AND mission_id=?",
      ).get(task.taskId, task.missionId);
      const artifact = artifactRow ? {
        artifactId: artifactRow.artifact_id,
        missionId: artifactRow.mission_id,
        taskId: artifactRow.task_id,
        artifactType: artifactRow.artifact_type,
        content: json(artifactRow.content_json) ?? {},
        contentHash: artifactRow.content_hash,
        createdAt: artifactRow.created_at,
      } : null;
      const verificationRows = db.prepare(
        "SELECT * FROM task_verification_receipts WHERE target_task_id=? ORDER BY created_at DESC,verification_id ASC LIMIT 10",
      ).all(task.taskId);
      const verificationRecords = verificationRows.map(verificationRow => {
        const verification = parseTaskVerificationReceipt(verificationRow);
        const reviewerTaskRow = db.prepare(
          "SELECT * FROM agent_tasks WHERE task_id=? AND mission_id=?",
        ).get(verification.reviewerTaskId, task.missionId);
        const reviewerTask = reviewerTaskRow ? parseTask(reviewerTaskRow) : null;
        const reviewerArtifactRow = reviewerTask ? db.prepare(
          "SELECT * FROM task_artifacts WHERE task_id=? AND mission_id=?",
        ).get(reviewerTask.taskId, task.missionId) : null;
        const reviewerArtifact = reviewerArtifactRow ? {
          artifactId: reviewerArtifactRow.artifact_id,
          missionId: reviewerArtifactRow.mission_id,
          taskId: reviewerArtifactRow.task_id,
          artifactType: reviewerArtifactRow.artifact_type,
          content: json(reviewerArtifactRow.content_json) ?? {},
          contentHash: reviewerArtifactRow.content_hash,
          createdAt: reviewerArtifactRow.created_at,
        } : null;
        const invocationRow = db.prepare(
          "SELECT * FROM agent_tool_invocations WHERE invocation_id=?",
        ).get(verification.reviewerInvocationId);
        const reviewerInvocation = invocationRow ? parseToolInvocation(invocationRow) : null;
        const toolResults = Array.isArray(reviewerArtifact?.content?.toolResults)
          ? reviewerArtifact.content.toolResults.filter(item =>
              item?.toolId === "risk.artifact.verify"
              && item.toolInvocationId === verification.reviewerInvocationId)
          : [];
        return {
          verification,
          reviewerTask,
          reviewerArtifact,
          reviewerInvocation,
          reviewerToolResults: toolResults,
        };
      });
      return { task, artifact, verificationRecords };
    });
  }
  function recordQuantCalculation(input = {}) {
    const agentId = clean(input.agentId, 80, "agent_id");
    hasPermission(agentId, "finance.calculate");
    if (agentId !== "quant-strategist") throw fail("quant_strategist_only", "Only Quant Strategist can record a quant calculation.", 403);
    const missionId = clean(input.missionId, 100, "mission_id");
    missionRow(missionId);
    const taskId = input.taskId ? clean(input.taskId, 100, "task_id") : null;
    if (taskId) {
      const task = taskRow(taskId);
      if (task.mission_id !== missionId || task.agent_id !== agentId) throw fail("quant_task_mismatch", "Calculation task must belong to Quant Strategist in the same mission.");
    }
    const operation = clean(input.operation, 64, "operation");
    const formula = clean(input.formula, 1200, "formula");
    const inputsJson = objectJson(input.inputs ?? {}, "calculation_inputs", 16_000);
    const resultJson = objectJson(input.result ?? {}, "calculation_result", 24_000);
    const calcId = id("calc");
    const inputHash = sha256(inputsJson);
    const resultHash = sha256(resultJson);
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO quant_calculations(calc_id,mission_id,task_id,agent_id,operation,formula,inputs_json,result_json,input_hash,result_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(calcId, missionId, taskId, agentId, operation, formula, inputsJson, resultJson, inputHash, resultHash, now);
    writeTrace({ missionId, taskId, agentId, eventType: "quant.calculation_recorded", summary: "Stored a deterministic Quant Strategist calculation with input and result hashes.", details: { calcId, operation, inputHash, resultHash }, createdAt: now });
    return { calcId, missionId, taskId, agentId, operation, formula, inputs: json(inputsJson), result: json(resultJson), inputHash, resultHash, createdAt: now };
  }
  function listQuantCalculations(missionId, limit = 100) {
    const bounded = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : 100));
    const rows = missionId
      ? db.prepare("SELECT * FROM quant_calculations WHERE mission_id=? ORDER BY created_at DESC LIMIT ?").all(missionId, bounded)
      : db.prepare("SELECT * FROM quant_calculations ORDER BY created_at DESC LIMIT ?").all(bounded);
    return rows.map(row => ({
      calcId: row.calc_id, missionId: row.mission_id, taskId: row.task_id, agentId: row.agent_id,
      operation: row.operation, formula: row.formula, inputs: json(row.inputs_json) ?? {},
      result: json(row.result_json) ?? {}, inputHash: row.input_hash, resultHash: row.result_hash, createdAt: row.created_at,
    }));
  }
  function recordRoundTableDebate(input = {}) {
    const agentId = clean(input.recordedByAgentId ?? "commander", 80, "recorded_by_agent_id");
    hasPermission(agentId, "tasks.review");
    if (agentId !== "commander") throw fail("commander_only", "Only Commander can store a Round Table decision.", 403);
    const missionId = clean(input.missionId, 100, "mission_id");
    missionRow(missionId);
    const proposalTitle = clean(input.proposalTitle, 180, "proposal_title");
    const status = input.status;
    if (!["approved_for_staging", "rejected", "needs_human_review"].includes(status)) throw fail("invalid_debate_status", "Unsupported Round Table decision status.");
    const roundsUsed = Number(input.roundsUsed);
    if (!Number.isInteger(roundsUsed) || roundsUsed < 1 || roundsUsed > 2) throw fail("invalid_round_count", "Round Table is limited to one or two rounds.");
    const transcriptJson = objectJson(input.transcript ?? {}, "debate_transcript", 120_000);
    const decisionJson = objectJson(input.decision ?? {}, "debate_decision", 16_000);
    const inputHash = sha256(objectJson(input.proposal ?? {}, "debate_proposal", 12_000));
    const debateId = id("debate");
    const now = iso(options.now ? options.now() : new Date(), "created_at");
    db.prepare("INSERT INTO round_table_debates(debate_id,mission_id,proposal_title,status,rounds_used,input_hash,transcript_json,decision_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(debateId, missionId, proposalTitle, status, roundsUsed, inputHash, transcriptJson, decisionJson, now);
    writeTrace({ missionId, agentId, eventType: "round_table.decision_recorded", summary: "Stored a bounded Round Table decision and its traceable transcript.", details: { debateId, status, roundsUsed, inputHash }, createdAt: now });
    return { debateId, missionId, proposalTitle, status, roundsUsed, inputHash, transcript: json(transcriptJson), decision: json(decisionJson), createdAt: now };
  }
  function listRoundTableDebates(missionId, limit = 50) {
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
    const rows = missionId
      ? db.prepare("SELECT * FROM round_table_debates WHERE mission_id=? ORDER BY created_at DESC LIMIT ?").all(missionId, bounded)
      : db.prepare("SELECT * FROM round_table_debates ORDER BY created_at DESC LIMIT ?").all(bounded);
    return rows.map(row => ({
      debateId: row.debate_id, missionId: row.mission_id, proposalTitle: row.proposal_title,
      status: row.status, roundsUsed: row.rounds_used, inputHash: row.input_hash,
      transcript: json(row.transcript_json) ?? {}, decision: json(row.decision_json) ?? {}, createdAt: row.created_at,
    }));
  }
  function validateLearningReferences(inputReferences) {
    if (!Array.isArray(inputReferences) || inputReferences.length < 1 || inputReferences.length > 8) {
      throw fail("invalid_learning_sources", "Each doctrine candidate must cite 1 to 8 source references.");
    }
    const terminalTaskStatuses = new Set(["completed", "failed", "blocked", "cancelled", "expired"]);
    const refs = [];
    let fresh = true;
    for (const raw of inputReferences) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw fail("invalid_learning_source", "Learning source reference must be an object.");
      const type = clean(raw.type, 16, "learning_source_type");
      const refId = clean(raw.id, 100, "learning_source_id");
      if (type === "fact") {
        const row = db.prepare("SELECT retrieved_at_utc,ttl_seconds FROM evidence_facts WHERE fact_id=?").get(refId);
        if (!row) throw fail("learning_fact_not_found", "A doctrine candidate references an unknown evidence fact.", 404);
        const freshness = getEvidenceFreshness(row.retrieved_at_utc, row.ttl_seconds, options.now ? options.now() : new Date());
        if (freshness.status !== "fresh") fresh = false;
      } else if (type === "calc") {
        const row = db.prepare("SELECT inputs_json,result_json,input_hash,result_hash FROM quant_calculations WHERE calc_id=?").get(refId);
        if (!row) throw fail("learning_calc_not_found", "A doctrine candidate references an unknown calculation.", 404);
        if (sha256(row.inputs_json) !== row.input_hash || sha256(row.result_json) !== row.result_hash) fresh = false;
      } else if (type === "task") {
        const row = db.prepare("SELECT status,verification_status FROM agent_tasks WHERE task_id=?").get(refId);
        if (!row) throw fail("learning_task_not_found", "A doctrine candidate references an unknown task.", 404);
        if (!terminalTaskStatuses.has(row.status)
          || (row.status === "completed" && !["passed", "failed"].includes(row.verification_status))) {
          throw fail("learning_task_not_terminal", "Learning candidates can cite only terminal task outcomes; completed deliverables must also have a passed or failed independent Risk disposition.", 409);
        }
      } else if (type === "run") {
        const row = db.prepare("SELECT run.status,run.finished_at,task.status AS task_status,task.verification_status AS task_verification_status FROM agent_runs run JOIN agent_tasks task ON task.task_id=run.task_id WHERE run.run_id=?").get(refId);
        if (!row) throw fail("learning_run_not_found", "A doctrine candidate references an unknown task run.", 404);
        if (!row.finished_at || !["completed", "failed", "recovered"].includes(row.status)
          || !terminalTaskStatuses.has(row.task_status)
          || (row.task_status === "completed" && !["passed", "failed"].includes(row.task_verification_status))) {
          throw fail("learning_run_not_terminal", "Learning candidates can cite only finished runs attached to terminal tasks with an independent Risk disposition when completed.", 409);
        }
      } else if (type === "trace") {
        const row = db.prepare("SELECT trace.task_id,task.status AS task_status,task.verification_status AS task_verification_status FROM agent_trace trace LEFT JOIN agent_tasks task ON task.task_id=trace.task_id WHERE trace.trace_id=?").get(refId);
        if (!row) throw fail("learning_trace_not_found", "A doctrine candidate references an unknown trace event.", 404);
        if (!row.task_id || !terminalTaskStatuses.has(row.task_status)
          || (row.task_status === "completed" && !["passed", "failed"].includes(row.task_verification_status))) {
          throw fail("learning_trace_not_terminal", "Learning candidates can cite only task-bound traces whose owning task is terminal and, when completed, has an independent Risk disposition.", 409);
        }
      } else if (type === "invocation") {
        const row = db.prepare("SELECT invocation.status AS invocation_status,invocation.finished_at AS invocation_finished_at,invocation.error_code,run.status AS run_status,run.finished_at AS run_finished_at,task.status AS task_status,task.verification_status AS task_verification_status FROM agent_tool_invocations invocation JOIN agent_runs run ON run.run_id=invocation.run_id AND run.task_id=invocation.task_id JOIN agent_tasks task ON task.task_id=invocation.task_id WHERE invocation.invocation_id=?").get(refId);
        if (!row) throw fail("learning_invocation_not_found", "A doctrine candidate references an unknown tool invocation.", 404);
        if (row.invocation_status !== "failed" || !row.invocation_finished_at || !row.error_code
          || !row.run_finished_at || !["completed", "failed", "recovered"].includes(row.run_status)
          || !terminalTaskStatuses.has(row.task_status)
          || (row.task_status === "completed" && !["passed", "failed"].includes(row.task_verification_status))) {
          throw fail("learning_invocation_not_terminal", "Learning candidates can cite only failed, finished tool invocations attached to finished runs and terminal tasks; completed deliverables also need an independent Risk disposition.", 409);
        }
      } else {
        throw fail("invalid_learning_source_type", "Learning sources can be fact, calc, task, run, trace or invocation.");
      }
      refs.push({ type, id: refId });
    }
    const invocationReferences = refs.filter(reference => reference.type === "invocation");
    if (invocationReferences.length) {
      const rows = invocationReferences.map(reference => db.prepare(
        "SELECT agent_id,tool_id,executor_id,error_code,task_id FROM agent_tool_invocations WHERE invocation_id=?"
      ).get(reference.id));
      const distinctTasks = new Set(rows.map(row => row.task_id));
      const distinctPatterns = new Set(rows.map(row => [row.agent_id, row.tool_id, row.executor_id, row.error_code].join("|")));
      if (distinctTasks.size < 2 || distinctPatterns.size !== 1) {
        throw fail("learning_invocation_recurrence_required", "Repeated tool-failure doctrine requires failed invocations from the same agent, tool, executor and error code across at least two distinct terminal tasks.", 409);
      }
    }
    return { refs, sourceStatus: fresh ? "fresh" : "stale_or_hash_invalid" };
  }
  function recordLearningReview(input = {}) {
    const reviewerId = clean(input.reviewedByAgentId ?? "evolution-agent", 80, "reviewed_by_agent_id");
    hasPermission(reviewerId, "learning.review");
    if (reviewerId !== "evolution-agent") throw fail("evolution_agent_only", "Only Evolution Agent can submit a learning review; Commander retains doctrine approval authority.", 403);
    const status = input.status;
    if (!["completed", "no_candidates", "blocked", "failed"].includes(status)) throw fail("invalid_learning_review_status", "Unsupported learning review status.");
    const summary = clean(input.summary ?? "Learning review completed.", 1200, "learning_review_summary");
    const details = objectJson(input.summaryDetails ?? {}, "learning_review_details", 18_000);
    const candidates = Array.isArray(input.candidates) ? input.candidates : [];
    if (candidates.length > 3) throw fail("too_many_doctrine_candidates", "A learning review may propose at most three doctrine candidates.");
    const createdAt = iso(input.createdAt ?? (options.now ? options.now() : new Date()), "created_at");
    const completedAt = iso(input.completedAt ?? (options.now ? options.now() : new Date()), "completed_at");
    const sourceWindowStart = input.sourceWindowStart ? iso(input.sourceWindowStart, "source_window_start") : null;
    const reviewId = id("learn");
    const validated = candidates.map(candidate => {
      const title = clean(candidate.title, 160, "doctrine_title");
      const ruleText = clean(candidate.ruleText, 1800, "doctrine_rule_text");
      const scope = clean(candidate.scope, 40, "doctrine_scope");
      if (!["data_scout","quant_strategist","risk_auditor","ux_intelligence","all_finance_agents"].includes(scope)) throw fail("invalid_doctrine_scope", "Doctrine scope must target a finance agent or all finance agents.");
      const agentIds = Array.isArray(candidate.agentIds) ? [...new Set(candidate.agentIds.map(value => clean(value, 80, "doctrine_agent_id")))] : [];
      const allowed = new Set(["data-scout","quant-strategist","risk-auditor","ux-intelligence"]);
      if (!agentIds.length || agentIds.some(agentId => !allowed.has(agentId))) throw fail("invalid_doctrine_agents", "Doctrine rules must target one or more finance specialists.");
      const sources = validateLearningReferences(candidate.sourceReferences);
      const requestedRisk = candidate.riskStatus;
      if (!["passed","needs_review","rejected"].includes(requestedRisk)) throw fail("invalid_doctrine_risk_status", "Risk Auditor review must be passed, needs_review or rejected.");
      const riskStatus = sources.sourceStatus === "fresh" ? requestedRisk : "needs_review";
      const riskReview = objectJson(candidate.riskReview ?? {}, "doctrine_risk_review", 6000);
      const hashInput = JSON.stringify({ title, ruleText, scope, agentIds, sourceReferences: sources.refs });
      return { title, ruleText, scope, agentIds, sourceReferences: sources.refs, riskStatus, riskReview, ruleHash: sha256(hashInput) };
    });
    const finalStatus = status === "completed" && validated.length === 0 ? "no_candidates" : status;
    transaction(() => {
      db.prepare("INSERT INTO learning_reviews(review_id,status,summary,summary_json,candidate_count,source_window_start,source_window_end,reviewed_by_agent_id,created_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(reviewId, finalStatus, summary, details, validated.length, sourceWindowStart, completedAt, reviewerId, createdAt, completedAt);
      const insert = db.prepare("INSERT INTO doctrine_rules(rule_id,review_id,title,rule_text,scope,agent_ids_json,source_references_json,risk_status,risk_review_json,rule_hash,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,'candidate',?,?)");
      for (const item of validated) insert.run(
        id("rule"), reviewId, item.title, item.ruleText, item.scope,
        JSON.stringify(item.agentIds), JSON.stringify(item.sourceReferences),
        item.riskStatus, item.riskReview, item.ruleHash, completedAt, completedAt,
      );
      writeTrace({
        agentId: reviewerId, eventType: "learning.review_recorded",
        summary: "Recorded a bounded post-mortem review; doctrine candidates remain inactive pending Commander approval.",
        details: { reviewId, status: finalStatus, candidateCount: validated.length, sourceWindowStart },
        createdAt: completedAt,
      });
    });
    return {
      reviewId, status: finalStatus, summary, summaryDetails: json(details) ?? {},
      candidateCount: validated.length, candidates: listDoctrineRules({ reviewId }),
      createdAt, completedAt,
    };
  }
  function listLearningReviews(limit = 30) {
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 30));
    return db.prepare("SELECT * FROM learning_reviews ORDER BY created_at DESC LIMIT ?").all(bounded).map(row => ({
      reviewId: row.review_id, status: row.status, summary: row.summary,
      summaryDetails: json(row.summary_json) ?? {}, candidateCount: row.candidate_count,
      sourceWindowStart: row.source_window_start, sourceWindowEnd: row.source_window_end,
      reviewedByAgentId: row.reviewed_by_agent_id, createdAt: row.created_at, completedAt: row.completed_at,
    }));
  }
  function listDoctrineRules(input = {}) {
    const limit = Math.max(1, Math.min(100, Number.isInteger(input.limit) ? input.limit : 50));
    let rows;
    if (input.reviewId) rows = db.prepare("SELECT * FROM doctrine_rules WHERE review_id=? ORDER BY created_at DESC LIMIT ?").all(clean(input.reviewId, 100, "review_id"), limit);
    else if (input.status) rows = db.prepare("SELECT * FROM doctrine_rules WHERE status=? ORDER BY created_at DESC LIMIT ?").all(clean(input.status, 24, "doctrine_status"), limit);
    else rows = db.prepare("SELECT * FROM doctrine_rules ORDER BY created_at DESC LIMIT ?").all(limit);
    return rows.map(row => ({
      ruleId: row.rule_id, reviewId: row.review_id, title: row.title, ruleText: row.rule_text,
      scope: row.scope, agentIds: json(row.agent_ids_json) ?? [],
      sourceReferences: json(row.source_references_json) ?? [], riskStatus: row.risk_status,
      riskReview: json(row.risk_review_json) ?? {}, ruleHash: row.rule_hash,
      status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
      approvedByAgentId: row.approved_by_agent_id, approvedAt: row.approved_at,
    }));
  }
  function getLearningStatus() {
    const last = db.prepare("SELECT * FROM learning_reviews ORDER BY created_at DESC LIMIT 1").get();
    const now = options.now ? options.now() : new Date();
    const lastReviewAt = last?.completed_at ?? null;
    const retryIntervalSeconds = last && ["blocked", "failed"].includes(last.status) ? 3_600 : 86_400;
    const nextReviewDueAt = lastReviewAt ? new Date(new Date(lastReviewAt).getTime() + retryIntervalSeconds * 1000).toISOString() : now.toISOString();
    return {
      intervalSeconds: 86_400, retryIntervalSeconds, lastReviewAt, nextReviewDueAt,
      due: !lastReviewAt || now.getTime() >= new Date(nextReviewDueAt).getTime(),
      latestReview: last ? { reviewId: last.review_id, status: last.status, summary: last.summary, candidateCount: last.candidate_count, completedAt: last.completed_at } : null,
      pendingRules: db.prepare("SELECT COUNT(*) AS count FROM doctrine_rules WHERE status='candidate'").get().count,
      approvedRules: db.prepare("SELECT COUNT(*) AS count FROM doctrine_rules WHERE status='approved'").get().count,
    };
  }
  function approveDoctrineRule(input = {}) {
    const approverId = clean(input.approvedByAgentId ?? "commander", 80, "approved_by_agent_id");
    hasPermission(approverId, "skills.approve");
    if (approverId !== "commander") throw fail("commander_only", "Only Commander can approve validated doctrine.");
    const ruleId = clean(input.ruleId, 100, "rule_id");
    const now = iso(options.now ? options.now() : new Date(), "approved_at");
    return transaction(() => {
      const row = db.prepare("SELECT * FROM doctrine_rules WHERE rule_id=?").get(ruleId);
      if (!row) throw fail("doctrine_rule_not_found", "Doctrine candidate was not found.", 404);
      if (row.status !== "candidate") throw fail("doctrine_rule_not_candidate", "Only a candidate doctrine rule can be approved.", 409);
      if (row.risk_status !== "passed") throw fail("doctrine_risk_review_required", "Risk Auditor must pass the rule and all sources before approval.", 409);
      if (DOCTRINE_FORBIDDEN_PATTERN.test(row.rule_text) || DOCTRINE_FORBIDDEN_PATTERN.test(row.title)) {
        throw fail("doctrine_scope_forbidden", "This doctrine candidate contains instructions for trading, secret access, shell execution, permission changes, production deployment or model-weight modification.", 403);
      }
      const refs = validateLearningReferences(json(row.source_references_json) ?? []);
      if (refs.sourceStatus !== "fresh") throw fail("doctrine_sources_stale", "Doctrine source references are stale or calculation hashes changed.", 409);
      const agentIds = json(row.agent_ids_json) ?? [];
      const factIds = refs.refs.filter(item => item.type === "fact").map(item => item.id);
      db.prepare("UPDATE doctrine_rules SET status='approved',approved_by_agent_id=?,approved_at=?,updated_at=? WHERE rule_id=? AND status='candidate'")
        .run(approverId, now, now, ruleId);
      const memoryInsert = db.prepare("INSERT INTO agent_memory(memory_id,agent_id,memory_type,title,content,evidence_ids_json,created_at) VALUES(?,?,?,?,?,?,?)");
      for (const agentId of agentIds) memoryInsert.run(
        id("mem"), agentId, "validated_rule", row.title,
        row.rule_text + "\nApproved doctrine rule: " + ruleId + "\nSource references: " + row.source_references_json,
        JSON.stringify(factIds), now,
      );
      writeTrace({ agentId: approverId, eventType: "doctrine.rule_approved", summary: "Commander approved a Risk Auditor-passed doctrine rule and added it to agent private memory.", details: { ruleId, ruleHash: row.rule_hash, agentIds, sourceReferences: refs.refs }, createdAt: now });
      return listDoctrineRules({ limit: 100 }).find(item => item.ruleId === ruleId);
    });
  }
  function rejectDoctrineRule(input = {}) {
    const approverId = clean(input.rejectedByAgentId ?? "commander", 80, "rejected_by_agent_id");
    hasPermission(approverId, "skills.approve");
    if (approverId !== "commander") throw fail("commander_only", "Only Commander can reject doctrine candidates.");
    const ruleId = clean(input.ruleId, 100, "rule_id");
    const now = iso(options.now ? options.now() : new Date(), "rejected_at");
    const row = db.prepare("SELECT * FROM doctrine_rules WHERE rule_id=?").get(ruleId);
    if (!row) throw fail("doctrine_rule_not_found", "Doctrine candidate was not found.", 404);
    if (row.status !== "candidate") throw fail("doctrine_rule_not_candidate", "Only a candidate doctrine rule can be rejected.", 409);
    db.prepare("UPDATE doctrine_rules SET status='rejected',approved_by_agent_id=?,approved_at=?,updated_at=? WHERE rule_id=?")
      .run(approverId, now, now, ruleId);
    writeTrace({ agentId: approverId, eventType: "doctrine.rule_rejected", summary: "Commander rejected a candidate doctrine rule.", details: { ruleId, ruleHash: row.rule_hash }, createdAt: now });
    return listDoctrineRules({ limit: 100 }).find(item => item.ruleId === ruleId);
  }
  function recordCommissioningReport(input = {}) {
    const createdAt = iso(input.createdAt ?? (options.now ? options.now() : new Date()), "created_at");
    const report = input.report;
    const reportJson = objectJson(report, "commissioning_report", 28_000);
    const status = input.status;
    if (!["ready_for_manual_run", "needs_setup", "workflow_observed"].includes(status)) {
      throw fail("invalid_commissioning_status", "Unsupported commissioning report status.");
    }
    const reportId = id("commission");
    const reportHash = sha256(reportJson);
    db.prepare("INSERT INTO commissioning_reports(report_id,status,report_json,report_hash,created_at) VALUES(?,?,?,?,?)")
      .run(reportId, status, reportJson, reportHash, createdAt);
    writeTrace({
      agentId: "commander",
      eventType: "commissioning.report_created",
      summary: "Recorded a timestamped local model commissioning report.",
      details: { reportId, status, reportHash },
      createdAt,
    });
    return { reportId, status, report: json(reportJson) ?? {}, reportHash, createdAt };
  }
  function listCommissioningReports(limit = 10) {
    const bounded = Math.max(1, Math.min(50, Number.isInteger(limit) ? limit : 10));
    return db.prepare("SELECT * FROM commissioning_reports ORDER BY created_at DESC LIMIT ?").all(bounded).map(row => ({
      reportId: row.report_id, status: row.status,
      report: json(row.report_json) ?? {}, reportHash: row.report_hash, createdAt: row.created_at,
    }));
  }
  function getSnapshot() {
    const count = (table) => db.prepare("SELECT COUNT(*) AS count FROM " + table).get().count;
    const journalMode = db.prepare("PRAGMA journal_mode").get().journal_mode;
    return {
      schemaVersion: AGENT_OS_SCHEMA_VERSION, scope: AGENT_OS_SCOPE, storage: { backend: "sqlite", journalMode, databasePath: dbPath },
      agents: listAgents(), tools: listTools(), modelCentre: getModelCentreStatus(), modelAssignments: listModelAssignments(), worker: getWorkerControl(), learning: getLearningStatus(), metrics: {
        missions: count("missions"), tasks: count("agent_tasks"), runs: count("agent_runs"), checkpoints: count("task_checkpoints"), toolInvocations: count("agent_tool_invocations"), tools: count("agent_tools"), skills: count("agent_skills"), skillTestAttestations: count("skill_test_attestations"), localModels: count("local_model_registry"), modelBenchmarks: count("model_benchmark_runs"), modelInvocations: count("model_inference_runs"), quantCalculations: count("quant_calculations"), roundTableDebates: count("round_table_debates"), learningReviews: count("learning_reviews"), commissioningReports: count("commissioning_reports"), verificationReceipts: count("task_verification_receipts"), doctrineRules: count("doctrine_rules"), approvedDoctrineRules: db.prepare("SELECT COUNT(*) AS count FROM doctrine_rules WHERE status='approved'").get().count, completedTasks: db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE status='completed'").get().count,
        pendingTasks: db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE status='queued'").get().count,
        waitingChildTasks: db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE status='waiting_children'").get().count,
        messages: count("task_messages"), evidenceFacts: count("evidence_facts"), evidenceClaimDispositions: count("evidence_claim_dispositions"), memoryItems: count("agent_memory"), workspaceItems: count("agent_workspace_items"),
        openCriticalVetoes: db.prepare("SELECT COUNT(*) AS count FROM risk_vetoes WHERE critical=1 AND status='open'").get().count,
      },
      schedules: listSchedules(), lastTrace: listTrace({ limit: 1 })[0] ?? null,
    };
  }
  return {
    dbPath, db, listAgents, syncLocalModels, recordModelCentreFailure, listLocalModels, getModelCentreStatus, assignModel, listModelAssignments, recordModelBenchmark, listModelBenchmarks, recordModelInvocation, listModelInvocations, listTaskModelEvidence, listTaskModelEvidenceCohort, recordQuantCalculation, listQuantCalculations, recordRoundTableDebate, listRoundTableDebates, setAgentStatus, listTools, authorizeToolInvocation, startToolInvocation, completeToolInvocation, failToolInvocation, listToolInvocations, registerTool, setToolEnabled, bindTool, proposeSkill, getSkillRegistryTestContext, recordSkillTestAttestation, listSkills, listExecutableSkills, reviewSkill, createMission, getMission, getMissionBySourceCoordinationMessageId, listMissions, enqueueTask, listChildTasks, claimNextTask,
    completeTask, failTask, blockTaskForReview, waitForChildren, verifyTask, hasCriticalVeto, listRiskVetoes, listRuns, getTask, claimTask: (agentId, taskId) => claimNextTask(agentId, taskId), saveCheckpoint, listCheckpoints, recordEvidence, listEvidence, recordEvidenceClaimDisposition, listEvidenceClaimDispositions,
    sendMessage, listMessages, updateMessageStatus, recordMemory, listMemory, listWorkspace, readWorkspace, writeWorkspace,
    createSchedule, listSchedules, setScheduleEnabled, runDueSchedules, getWorkerControl, updateWorkerControl, recordWorkerTick, recordLearningReview, listLearningReviews, listDoctrineRules, getLearningStatus, recordCommissioningReport, listCommissioningReports, approveDoctrineRule, rejectDoctrineRule, listTrace, listArtifacts, listTaskVerificationReceipts, listTaskBenchmarkRecords, getSnapshot,
    close() { db.close(); },
  };
}
