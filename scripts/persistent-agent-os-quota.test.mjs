import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Agent OS queue quotas are 12 new jobs per UTC day and 3 non-terminal jobs per account", async () => {
  const migration = await read("db/migrations/0011_agent_os_account_quotas.sql");
  const admission = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.enforce_agent_os_job_queue_admission_quota"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.release_agent_os_job_active_quota")
  );

  assert.match(migration, /CREATE TABLE public\.agent_os_job_quota_daily_usage/);
  assert.match(migration, /CREATE TABLE public\.agent_os_job_quota_account_state/);
  assert.match(admission, /v_max_jobs_per_utc_day CONSTANT integer := 12/);
  assert.match(admission, /v_max_active_jobs CONSTANT integer := 3/);
  assert.match(admission, /jobs_created < v_max_jobs_per_utc_day/);
  assert.match(admission, /active_jobs < v_max_active_jobs/);
  assert.match(migration, /USING \(true\)[\s\S]*WITH CHECK \(true\)/);
  assert.match(migration, /ON CONFLICT \(user_id, usage_date\) DO UPDATE/);
  assert.match(migration, /ON CONFLICT \(user_id\) DO UPDATE/);
});

test("quota is charged after successful insertion, so duplicate idempotency retries are free", async () => {
  const migration = await read("db/migrations/0011_agent_os_account_quotas.sql");
  const trigger = migration.slice(
    migration.indexOf("CREATE TRIGGER agent_os_job_queue_admission_quota_trigger"),
    migration.indexOf("CREATE TRIGGER agent_os_job_queue_release_active_quota_trigger")
  );

  assert.match(trigger, /AFTER INSERT ON public\.agent_os_job_queue/);
  assert.doesNotMatch(trigger, /BEFORE INSERT/);
  assert.match(migration, /ON CONFLICT \(user_id, usage_date\) DO NOTHING/);
  assert.match(migration, /This is an AFTER INSERT trigger/);
});

test("terminal status transitions release active quota without freeing daily creation quota", async () => {
  const migration = await read("db/migrations/0011_agent_os_account_quotas.sql");
  const release = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.release_agent_os_job_active_quota"),
    migration.indexOf("-- Functions run with the restricted SECURITY DEFINER owner")
  );

  assert.match(release, /OLD\.status IN \('queued', 'leased', 'running', 'cancel_requested', 'failed_retryable'\)/);
  assert.match(release, /NEW\.status IN \('succeeded', 'failed_terminal', 'cancelled', 'expired'\)/);
  assert.match(release, /SET active_jobs = active_jobs - 1/);
  assert.match(release, /active_jobs > 0/);
  assert.ok(!release.includes("jobs_created = jobs_created - 1"));
  assert.match(migration, /AFTER UPDATE OF status ON public\.agent_os_job_queue/);
});

test("quota ledgers are private and quota functions run as the restricted execution owner", async () => {
  const migration = await read("db/migrations/0011_agent_os_account_quotas.sql");
  for (const table of ["agent_os_job_quota_daily_usage", "agent_os_job_quota_account_state"]) {
    assert.match(migration, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
    assert.match(migration, new RegExp(`FROM PUBLIC, anonymous, authenticated, agent_os_worker`));
    assert.match(migration, new RegExp(`TO agent_os_execution_owner`));
  }

  for (const fn of [
    "enforce_agent_os_job_queue_admission_quota",
    "release_agent_os_job_active_quota",
  ]) {
    const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}`);
    const end = migration.indexOf("\n$$;", start);
    const definition = migration.slice(start, end);
    assert.match(definition, /SECURITY DEFINER/);
    assert.match(definition, /SET search_path = pg_catalog, public/);
    assert.ok(migration.includes(`ALTER FUNCTION public.${fn}()\n  OWNER TO agent_os_execution_owner`));
    assert.ok(migration.includes(`REVOKE ALL ON FUNCTION public.${fn}()\n  FROM PUBLIC, anonymous, authenticated, agent_os_worker`));
  }

  assert.ok(!migration.includes("GRANT agent_os_worker TO neondb_owner"));
  assert.ok(!migration.includes("GRANT EXECUTE ON FUNCTION public.enforce_agent_os_job_queue_admission_quota() TO authenticated"));
});

test("quota migration does not authorize tasks, activate execution or create a worker", async () => {
  const migration = await read("db/migrations/0011_agent_os_account_quotas.sql");
  assert.ok(!migration.includes("SET execution_policy = 'background_authorized'"));
  assert.ok(!migration.includes("CREATE FUNCTION public.claim_agent_os_job"));
  assert.ok(!migration.includes("CREATE FUNCTION public.dispatch_agent_os_job"));
  assert.ok(!migration.includes("NEON_FUNCTION"));
  assert.ok(!migration.includes("DATABASE_URL"));
  assert.ok(!migration.includes("api_key"));
});

test("cloud queue UI distinguishes planned admission limits from production enforcement", async () => {
  const panel = await read("src/browser-agent-os/cloud-queue-panel.tsx");
  assert.match(panel, /Planned quota policy: 12 new tasks per UTC day/);
  assert.match(panel, /3 active tasks per account/);
  assert.match(panel, /Not enforced on production until migration 0011 is applied/);
  assert.match(panel, /Duplicate idempotent submissions do not count twice/);
});
