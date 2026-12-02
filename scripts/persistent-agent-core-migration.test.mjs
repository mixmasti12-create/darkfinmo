import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("persistent execution migration keeps task creation manual-only by default and requires per-job consent", async () => {
  const migration = await read("db/migrations/0010_agent_os_persistent_execution.sql");
  const authorize = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.authorize_agent_os_job"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.cancel_agent_os_job")
  );

  assert.match(migration, /execution_policy IN \('manual_only', 'background_authorized'\)/);
  assert.match(migration, /CREATE TABLE public\.agent_os_job_execution_consent_events/);
  assert.match(migration, /event_type text NOT NULL CHECK \(event_type IN \('granted', 'revoked'\)\)/);
  assert.match(migration, /policy_version text NOT NULL CHECK \(policy_version = 'agent-os-background-v1'\)/);
  assert.match(migration, /objective_hash text NOT NULL CHECK \(objective_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  assert.match(authorize, /execution_policy = 'manual_only'/);
  assert.match(authorize, /SET execution_policy = 'background_authorized'/);
  assert.match(authorize, /public\.agent_os_job_objective_hash/);
  assert.match(authorize, /p_expires_at/);
  assert.ok(!migration.includes("GRANT agent_os_worker TO neondb_owner"));
});

test("worker roles and RPC privileges are least-privilege and fail closed", async () => {
  const migration = await read("db/migrations/0010_agent_os_persistent_execution.sql");
  for (const role of ["agent_os_execution_owner", "agent_os_worker"]) {
    const roleStart = migration.indexOf(`CREATE ROLE ${role}`);
    assert.notEqual(roleStart, -1, `missing role ${role}`);
    const roleDefinition = migration.slice(roleStart, migration.indexOf(";", roleStart));
    assert.match(roleDefinition, /NOLOGIN/);
    assert.match(roleDefinition, /NOINHERIT/);
    assert.match(roleDefinition, /NOSUPERUSER/);
    assert.match(roleDefinition, /NOBYPASSRLS/);
  }

  assert.match(migration, /GRANT INSERT \(idempotency_key, task_type, requested_agent_id, objective, input_json, execution_policy\)/);
  assert.doesNotMatch(migration, /GRANT\s+(?:ALL(?:\s+PRIVILEGES)?|UPDATE|DELETE)[^;]*ON TABLE public\.agent_os_job_queue TO (?:PUBLIC|anonymous|authenticated)/i);
  assert.doesNotMatch(migration, /GRANT\s+(?:SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON TABLE public\.agent_os_job_queue TO agent_os_worker/i);
  assert.doesNotMatch(migration, /GRANT\s+(?:SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON TABLE public\.agent_os_job_events TO agent_os_worker/i);
  for (const fn of [
    "claim_agent_os_job", "start_agent_os_job", "renew_agent_os_job_lease",
    "agent_os_job_should_stop", "acknowledge_agent_os_job_cancel",
    "complete_agent_os_job", "fail_agent_os_job",
  ]) {
    assert.match(migration, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^\\n]*\\)\\s+FROM PUBLIC, anonymous, authenticated`),
      `worker RPC ${fn} must be inaccessible to API roles`);
    assert.ok(migration.includes(`public.${fn}(`), `missing worker RPC ${fn}`);
  }
  assert.match(migration, /TO agent_os_worker;/);
  assert.ok(
    migration.lastIndexOf("REVOKE agent_os_execution_owner FROM neondb_owner;")
      > migration.lastIndexOf("GRANT EXECUTE ON FUNCTION public.claim_agent_os_job"),
    "migration-owner membership is revoked only after function ACL hardening"
  );
  assert.ok(!migration.includes("GRANT agent_os_worker TO neondb_owner"));
});

test("global slot serializes claims across concurrent worker invocations", async () => {
  const migration = await read("db/migrations/0010_agent_os_persistent_execution.sql");
  const claim = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_agent_os_job"),
    migration.indexOf("\n$$;", migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_agent_os_job"))
  );

  assert.match(migration, /CREATE TABLE public\.agent_os_worker_slots/);
  assert.match(migration, /INSERT INTO public\.agent_os_worker_slots \(slot_id\) VALUES \(true\)/);
  assert.match(migration, /ALTER TABLE public\.agent_os_worker_slots ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /GRANT SELECT, UPDATE ON TABLE public\.agent_os_worker_slots TO agent_os_execution_owner/);
  assert.match(claim, /FROM public\.agent_os_worker_slots\s+WHERE slot_id = true\s+FOR UPDATE/);
  assert.match(claim, /v_slot\.job_id IS NOT NULL AND v_slot\.lease_expires_at > now\(\)/);
  assert.match(claim, /SET job_id = v_job\.job_id/);

  for (const fn of [
    "start_agent_os_job", "renew_agent_os_job_lease", "agent_os_job_should_stop",
    "acknowledge_agent_os_job_cancel", "complete_agent_os_job", "fail_agent_os_job",
  ]) {
    const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}`);
    const end = migration.indexOf("\n$$;", start);
    assert.notEqual(start, -1, `missing ${fn}`);
    assert.ok(migration.slice(start, end).includes("agent_os_worker_slots"), `${fn} must be bound to the global slot`);
  }
});

test("lease, retry, cancellation and result transitions are bounded and consent-bound", async () => {
  const migration = await read("db/migrations/0010_agent_os_persistent_execution.sql");
  for (const fragment of [
    "max_attempts BETWEEN 1 AND 2",
    "FOR UPDATE OF q SKIP LOCKED",
    "gen_random_uuid()",
    "lease_token_hash = encode(sha256(convert_to(v_token::text, 'UTF8')), 'hex')",
    "latest.objective_hash = public.agent_os_job_objective_hash",
    "failure_code = 'consent_expired'",
    "execution_policy = 'manual_only'",
    "status = 'cancel_requested'",
    "status = 'cancelled'",
    "p_lease_seconds NOT BETWEEN 30 AND 300",
    "pg_column_size(p_result_json) > 32768",
    "Result hash does not match the result payload.",
    "now() + interval '30 seconds'",
  ]) assert.ok(migration.includes(fragment), `migration must include ${fragment}`);

  const shouldStop = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop"),
    migration.indexOf("\n$$;", migration.indexOf("CREATE OR REPLACE FUNCTION public.agent_os_job_should_stop"))
  );
  assert.match(shouldStop, /latest\.event_type = 'granted'/);
  assert.match(shouldStop, /latest\.expires_at > now\(\)/);
  assert.match(shouldStop, /latest\.objective_hash = public\.agent_os_job_objective_hash/);
});

test("migration defines database contracts only and does not deploy or schedule a worker", async () => {
  const migration = await read("db/migrations/0010_agent_os_persistent_execution.sql");
  assert.ok(!migration.includes("CREATE TRIGGER"));
  assert.ok(!migration.includes("CREATE FUNCTION public.dispatch_agent_os_job"));
  assert.ok(!migration.includes("parseTriggerDelivery"));
  assert.ok(!migration.includes("CREATE EXTENSION"));
  assert.ok(!migration.includes("DATABASE_URL"));
  assert.ok(!migration.includes("api_key"));
});
