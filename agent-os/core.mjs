import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const AGENT_OS_SCHEMA_VERSION = 1;
export const AGENT_OS_SCOPE = "finance_only";
export const DEFAULT_AGENT_PROFILES = Object.freeze([
  { agentId: "commander", displayName: "Commander", role: "orchestrator", permissions: ["missions.create", "tasks.assign", "tasks.execute", "tasks.review", "schedules.manage", "messages.send", "memory.write", "staging.prepare"] },
  { agentId: "data-scout", displayName: "Data Scout", role: "finance_research", permissions: ["tasks.request", "tasks.execute", "evidence.create", "finance.research", "messages.send", "memory.write"] },
  { agentId: "quant-strategist", displayName: "Quant Strategist", role: "quantitative_analysis", permissions: ["tasks.request", "tasks.execute", "finance.calculate", "scenarios.create", "messages.send", "memory.write"] },
  { agentId: "risk-auditor", displayName: "Risk Auditor", role: "independent_audit", permissions: ["tasks.request", "tasks.execute", "audit.verify", "audit.veto", "messages.send", "memory.write"] },
  { agentId: "ux-intelligence", displayName: "UX Intelligence", role: "website_experience", permissions: ["tasks.request", "tasks.execute", "telemetry.read", "ux.propose", "messages.send", "memory.write"] },
]);

const EVIDENCE_DOMAINS = new Set(["monetary_policy", "market_data", "regulation", "financial_research", "site_telemetry", "user_feedback"]);
const MESSAGE_TYPES = new Set(["evidence_request", "task_request", "review_request", "status", "objection", "result"]);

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
    taskId: row.task_id, missionId: row.mission_id, agentId: row.agent_id, requestedByAgentId: row.requested_by_agent_id,
    taskType: row.task_type, objective: row.objective, status: row.status, priority: row.priority,
    input: json(row.input_json) ?? {}, output: json(row.output_json), outputHash: row.output_hash,
    verificationStatus: row.verification_status, attempts: row.attempts, leaseUntil: row.lease_until,
    createdAt: row.created_at, updatedAt: row.updated_at, completedAt: row.completed_at,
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
    "CREATE TABLE IF NOT EXISTS agent_tasks (task_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), requested_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), task_type TEXT NOT NULL, objective TEXT NOT NULL, status TEXT NOT NULL, priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 5), input_json TEXT NOT NULL, output_json TEXT, output_hash TEXT, verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','passed','failed')), attempts INTEGER NOT NULL DEFAULT 0, lease_until TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT);",
    "CREATE INDEX IF NOT EXISTS agent_tasks_queue_idx ON agent_tasks(agent_id, status, priority DESC, created_at);",
    "CREATE TABLE IF NOT EXISTS agent_runs (run_id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), status TEXT NOT NULL CHECK(status IN ('running','completed','failed','recovered')), started_at TEXT NOT NULL, finished_at TEXT, summary TEXT);",
    "CREATE INDEX IF NOT EXISTS agent_runs_task_idx ON agent_runs(task_id, started_at);",
    "CREATE TABLE IF NOT EXISTS task_artifacts (artifact_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), task_id TEXT NOT NULL UNIQUE REFERENCES agent_tasks(task_id), artifact_type TEXT NOT NULL, content_json TEXT NOT NULL, content_hash TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS task_messages (message_id TEXT PRIMARY KEY, mission_id TEXT REFERENCES missions(mission_id), sender_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), recipient_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), message_type TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','read','completed','rejected')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS task_messages_inbox_idx ON task_messages(recipient_agent_id, status, created_at);",
    "CREATE TABLE IF NOT EXISTS evidence_facts (fact_id TEXT PRIMARY KEY, mission_id TEXT REFERENCES missions(mission_id), domain TEXT NOT NULL, claim TEXT NOT NULL, source_location TEXT NOT NULL, retrieved_at_utc TEXT NOT NULL, ttl_seconds INTEGER NOT NULL CHECK(ttl_seconds > 0), content TEXT NOT NULL, content_sha256 TEXT NOT NULL, recorded_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), created_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_memory (memory_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), memory_type TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, evidence_ids_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS agent_memory_namespace_idx ON agent_memory(agent_id, created_at);",
    "CREATE TABLE IF NOT EXISTS agent_schedules (schedule_id TEXT PRIMARY KEY, name TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), objective TEXT NOT NULL, interval_seconds INTEGER NOT NULL CHECK(interval_seconds BETWEEN 60 AND 86400), next_run_at TEXT NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), last_mission_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS risk_vetoes (veto_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(mission_id), task_id TEXT NOT NULL REFERENCES agent_tasks(task_id), issued_by_agent_id TEXT NOT NULL REFERENCES agent_registry(agent_id), reason TEXT NOT NULL, critical INTEGER NOT NULL CHECK(critical IN (0,1)), status TEXT NOT NULL CHECK(status IN ('open','resolved_by_human')), created_at TEXT NOT NULL);",
    "CREATE TABLE IF NOT EXISTS agent_trace (trace_id TEXT PRIMARY KEY, mission_id TEXT REFERENCES missions(mission_id), task_id TEXT REFERENCES agent_tasks(task_id), agent_id TEXT REFERENCES agent_registry(agent_id), event_type TEXT NOT NULL, summary TEXT NOT NULL, details_json TEXT NOT NULL, created_at TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS agent_trace_mission_idx ON agent_trace(mission_id, created_at);"
  ].join("\n"));

  const now = iso(options.now ? options.now() : new Date(), "now");
  const insertAgent = db.prepare("INSERT OR IGNORE INTO agent_registry(agent_id,display_name,role,status,permissions_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)");
  for (const agent of DEFAULT_AGENT_PROFILES) {
    insertAgent.run(agent.agentId, agent.displayName, agent.role, "registered", JSON.stringify(agent.permissions), now, now);
  }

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
  function createMission(input = {}) {
    const createdByAgentId = input.createdByAgentId ?? "commander";
    hasPermission(createdByAgentId, "missions.create");
    const objective = clean(input.objective, 500, "objective");
    if (input.scope !== undefined && input.scope !== AGENT_OS_SCOPE) throw fail("scope_not_allowed", "Agent OS accepts finance-only missions and first-party website operations.");
    const priority = Number.isInteger(input.priority) ? input.priority : 3;
    if (priority < 1 || priority > 5) throw fail("invalid_priority", "Mission priority must be from 1 to 5.");
    const missionId = id("mis");
    const createdAt = iso(options.now ? options.now() : new Date(), "created_at");
    transaction(() => {
      db.prepare("INSERT INTO missions(mission_id,objective,scope,status,priority,created_by_agent_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
        .run(missionId, objective, AGENT_OS_SCOPE, "queued", priority, createdByAgentId, createdAt, createdAt);
      writeTrace({ missionId, agentId: createdByAgentId, eventType: "mission.created", summary: "Created a finance-only mission.", details: { objective, priority, scope: AGENT_OS_SCOPE }, createdAt });
    });
    return getMission(missionId);
  }
  function getMission(missionId) {
    const row = missionRow(missionId);
    return {
      missionId: row.mission_id, objective: row.objective, scope: row.scope, status: row.status,
      priority: row.priority, createdByAgentId: row.created_by_agent_id, createdAt: row.created_at,
      updatedAt: row.updated_at, tasks: db.prepare("SELECT * FROM agent_tasks WHERE mission_id=? ORDER BY created_at").all(missionId).map(parseTask),
    };
  }
  function listMissions(limit = 50) {
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
    return db.prepare("SELECT mission_id FROM missions ORDER BY created_at DESC LIMIT ?").all(bounded).map(row => getMission(row.mission_id));
  }
  function enqueueTask(input = {}) {
    const requestedByAgentId = input.requestedByAgentId ?? "commander";
    const actor = agentRow(requestedByAgentId);
    const actorPermissions = json(actor.permissions_json) ?? [];
    if (actor.status === "paused" || (!actorPermissions.includes("tasks.assign") && !actorPermissions.includes("tasks.request"))) {
      throw fail("permission_denied", "The requesting agent cannot assign or request tasks.", 403);
    }
    const target = agentRow(input.agentId);
    if (target.status === "paused") throw fail("target_agent_paused", "The target agent is paused.", 409);
    const missionId = clean(input.missionId, 100, "mission_id");
    const mission = missionRow(missionId);
    if (mission.status === "completed" || mission.status === "cancelled") throw fail("mission_closed", "Tasks cannot be added to a closed mission.", 409);
    const objective = clean(input.objective, 500, "objective");
    const taskType = clean(input.taskType ?? "analysis", 64, "task_type");
    const priority = Number.isInteger(input.priority) ? input.priority : mission.priority;
    if (priority < 1 || priority > 5) throw fail("invalid_priority", "Task priority must be from 1 to 5.");
    const inputJson = objectJson(input.input ?? {}, "task_input");
    const taskId = id("tsk");
    const createdAt = iso(options.now ? options.now() : new Date(), "created_at");
    transaction(() => {
      db.prepare("INSERT INTO agent_tasks(task_id,mission_id,agent_id,requested_by_agent_id,task_type,objective,status,priority,input_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run(taskId, missionId, input.agentId, requestedByAgentId, taskType, objective, "queued", priority, inputJson, createdAt, createdAt);
      db.prepare("UPDATE missions SET status='running',updated_at=? WHERE mission_id=? AND status='queued'").run(createdAt, missionId);
      writeTrace({ missionId, taskId, agentId: requestedByAgentId, eventType: "task.queued", summary: "Queued work for a specialist agent.", details: { assignedAgentId: input.agentId, taskType, priority }, createdAt });
    });
    return parseTask(taskRow(taskId));
  }
  function claimNextTask(agentId) {
    hasPermission(agentId, "tasks.execute");
    const nowDate = options.now ? options.now() : new Date();
    const now = iso(nowDate, "now");
    const leaseUntil = new Date(nowDate.getTime() + (options.leaseMs ?? 120_000)).toISOString();
    return transaction(() => {
      const expired = db.prepare("SELECT task_id,mission_id FROM agent_tasks WHERE agent_id=? AND status='running' AND lease_until IS NOT NULL AND lease_until<=?").all(agentId, now);
      for (const abandoned of expired) {
        db.prepare("UPDATE agent_tasks SET status='queued',lease_until=NULL,updated_at=? WHERE task_id=? AND status='running'").run(now, abandoned.task_id);
        db.prepare("UPDATE agent_runs SET status='recovered',finished_at=?,summary='Lease expired; task returned to queue.' WHERE task_id=? AND status='running'").run(now, abandoned.task_id);
        writeTrace({ missionId: abandoned.mission_id, taskId: abandoned.task_id, agentId, eventType: "task.lease_expired", summary: "Expired task lease was recovered and returned to the queue.", details: {}, createdAt: now });
      }
      const row = db.prepare("SELECT * FROM agent_tasks WHERE agent_id=? AND status='queued' ORDER BY priority DESC, created_at ASC LIMIT 1").get(agentId);
      if (!row) return null;
      db.prepare("UPDATE agent_tasks SET status='running',attempts=attempts+1,lease_until=?,updated_at=? WHERE task_id=? AND status='queued'")
        .run(leaseUntil, now, row.task_id);
      const runId = id("run");
      db.prepare("INSERT INTO agent_runs(run_id,task_id,agent_id,status,started_at) VALUES(?,?,?,?,?)")
        .run(runId, row.task_id, agentId, "running", now);
      writeTrace({ missionId: row.mission_id, taskId: row.task_id, agentId, eventType: "task.claimed", summary: "Agent claimed its next queued task and opened a run record.", details: { runId, attempt: row.attempts + 1, leaseUntil }, createdAt: now });
      return { ...parseTask(taskRow(row.task_id)), runId };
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
      db.prepare("UPDATE agent_tasks SET status='completed',output_json=?,output_hash=?,lease_until=NULL,updated_at=?,completed_at=? WHERE task_id=?")
        .run(outputJson, outputHash, now, now, taskId);
      db.prepare("UPDATE agent_runs SET status='completed',finished_at=?,summary='Task completed with a persisted result artifact.' WHERE run_id=(SELECT run_id FROM agent_runs WHERE task_id=? AND status='running' ORDER BY started_at DESC LIMIT 1)")
        .run(now, taskId);
      db.prepare("INSERT INTO task_artifacts(artifact_id,mission_id,task_id,artifact_type,content_json,content_hash,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(id("art"), task.mission_id, taskId, clean(input.artifactType ?? "agent_result", 64, "artifact_type"), outputJson, outputHash, now);
      writeTrace({ missionId: task.mission_id, taskId, agentId, eventType: "task.completed", summary: "Agent produced a result artifact.", details: { outputHash }, createdAt: now });
      return parseTask(taskRow(taskId));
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
      db.prepare("UPDATE agent_tasks SET status='failed',lease_until=NULL,updated_at=? WHERE task_id=?").run(now, taskId);
      db.prepare("UPDATE agent_runs SET status='failed',finished_at=?,summary=? WHERE run_id=(SELECT run_id FROM agent_runs WHERE task_id=? AND status='running' ORDER BY started_at DESC LIMIT 1)")
        .run(now, reason, taskId);
      writeTrace({ missionId: task.mission_id, taskId, agentId, eventType: "task.failed", summary: reason, details: {}, createdAt: now });
      return parseTask(taskRow(taskId));
    });
  }
  function hasCriticalVeto(missionId) {
    return Boolean(db.prepare("SELECT 1 AS found FROM risk_vetoes WHERE mission_id=? AND critical=1 AND status='open' LIMIT 1").get(missionId));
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
      db.prepare("UPDATE agent_tasks SET verification_status=?,updated_at=? WHERE task_id=?").run(input.passed ? "passed" : "failed", now, taskId);
      let vetoId = null;
      if (!input.passed) {
        hasPermission(reviewerAgentId, "audit.veto");
        vetoId = id("veto");
        db.prepare("INSERT INTO risk_vetoes(veto_id,mission_id,task_id,issued_by_agent_id,reason,critical,status,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(vetoId, task.mission_id, taskId, reviewerAgentId, reason, critical ? 1 : 0, "open", now);
        db.prepare("UPDATE missions SET status='blocked',updated_at=? WHERE mission_id=?").run(now, task.mission_id);
      }
      writeTrace({ missionId: task.mission_id, taskId, agentId: reviewerAgentId, eventType: input.passed ? "task.verified" : "risk.veto_issued", summary: reason, details: { critical, vetoId }, createdAt: now });
      return { task: parseTask(taskRow(taskId)), vetoId, criticalVetoOpen: hasCriticalVeto(task.mission_id) };
    });
  }
  function getEvidenceFreshness(retrievedAtUtc, ttlSeconds, now = new Date()) {
    const expires = new Date(new Date(retrievedAtUtc).getTime() + ttlSeconds * 1000);
    const current = new Date(now);
    return { status: current > expires ? "stale" : "fresh", expiresAt: expires.toISOString(), ageSeconds: Math.max(0, Math.floor((current.getTime() - new Date(retrievedAtUtc).getTime()) / 1000)) };
  }
  function recordEvidence(input = {}) {
    const agentId = clean(input.agentId ?? "data-scout", 80, "agent_id");
    hasPermission(agentId, "evidence.create");
    const domain = clean(input.domain, 48, "domain");
    if (!EVIDENCE_DOMAINS.has(domain)) throw fail("evidence_domain_not_allowed", "Evidence must be finance-related or first-party website telemetry.");
    const claim = clean(input.claim, 1200, "claim");
    const sourceLocation = clean(input.sourceLocation, 2048, "source_location");
    if (!/^https:\/\/[^\s]+$/i.test(sourceLocation) && !/^SELECT\b/i.test(sourceLocation)) {
      throw fail("invalid_source_location", "Evidence source_location must be an HTTPS URL or a recorded read-only SELECT query.");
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
  function createSchedule(input = {}) {
    hasPermission(input.createdByAgentId ?? "commander", "schedules.manage");
    const name = clean(input.name, 120, "schedule_name");
    const agentId = clean(input.agentId, 80, "agent_id");
    const target = agentRow(agentId);
    if (target.status === "paused") throw fail("agent_paused", "Cannot schedule work for a paused agent.", 409);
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
        const missionId = id("mis"), taskId = id("tsk");
        const objective = schedule.objective;
        db.prepare("INSERT INTO missions(mission_id,objective,scope,status,priority,created_by_agent_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(missionId, objective, AGENT_OS_SCOPE, "running", 3, "commander", now, now);
        db.prepare("INSERT INTO agent_tasks(task_id,mission_id,agent_id,requested_by_agent_id,task_type,objective,status,priority,input_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
          .run(taskId, missionId, schedule.agent_id, "commander", "scheduled_mission", objective, "queued", 3, "{}", now, now);
        const nextRun = new Date(new Date(now).getTime() + schedule.interval_seconds * 1000).toISOString();
        db.prepare("UPDATE agent_schedules SET next_run_at=?,last_mission_id=?,updated_at=? WHERE schedule_id=?")
          .run(nextRun, missionId, now, schedule.schedule_id);
        writeTrace({ missionId, taskId, agentId: "commander", eventType: "schedule.triggered", summary: "Scheduled mission was created and queued for its assigned agent.", details: { scheduleId: schedule.schedule_id, assignedAgentId: schedule.agent_id, nextRunAt: nextRun }, createdAt: now });
        created.push({ scheduleId: schedule.schedule_id, missionId, taskId, agentId: schedule.agent_id, nextRunAt: nextRun });
      }
      return created;
    });
  }
  function listRuns(input = {}) {
    const limit = Math.max(1, Math.min(200, Number.isInteger(input.limit) ? input.limit : 100));
    const rows = input.taskId
      ? db.prepare("SELECT * FROM agent_runs WHERE task_id=? ORDER BY started_at DESC LIMIT ?").all(input.taskId, limit)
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
  function getSnapshot() {
    const count = (table) => db.prepare("SELECT COUNT(*) AS count FROM " + table).get().count;
    const journalMode = db.prepare("PRAGMA journal_mode").get().journal_mode;
    return {
      schemaVersion: AGENT_OS_SCHEMA_VERSION, scope: AGENT_OS_SCOPE, storage: { backend: "sqlite", journalMode, databasePath: dbPath },
      agents: listAgents(), metrics: {
        missions: count("missions"), tasks: count("agent_tasks"), runs: count("agent_runs"), completedTasks: db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE status='completed'").get().count,
        pendingTasks: db.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE status='queued'").get().count,
        messages: count("task_messages"), evidenceFacts: count("evidence_facts"), memoryItems: count("agent_memory"),
        openCriticalVetoes: db.prepare("SELECT COUNT(*) AS count FROM risk_vetoes WHERE critical=1 AND status='open'").get().count,
      },
      schedules: listSchedules(), lastTrace: listTrace({ limit: 1 })[0] ?? null,
    };
  }
  return {
    dbPath, db, listAgents, createMission, getMission, listMissions, enqueueTask, claimNextTask,
    completeTask, failTask, verifyTask, hasCriticalVeto, listRuns, recordEvidence, listEvidence,
    sendMessage, listMessages, updateMessageStatus, recordMemory, listMemory,
    createSchedule, listSchedules, setScheduleEnabled, runDueSchedules, listTrace, listArtifacts, getSnapshot,
    close() { db.close(); },
  };
}
