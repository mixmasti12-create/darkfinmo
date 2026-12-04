import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Android Device Runner uses a separate database queue and preserves the finance-only inbox", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.device_runner_devices/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.device_runner_tasks/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.device_runner_checkpoints/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.device_runner_events/);
  assert.doesNotMatch(migration, /ALTER TABLE public\.agent_os_job_queue/);
  assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM public\.agent_os_job_queue/i);
  assert.match(migration, /task_type IN \(/);
  for (const taskType of [
    "research", "repository_inspection", "code_review",
    "document_processing", "data_processing", "patch_proposal",
  ]) assert.ok(migration.includes("'" + taskType + "'"));
});

test("device, task, checkpoint and event tables are account-scoped with read-only client table grants", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  for (const table of [
    "device_runner_devices", "device_runner_tasks",
    "device_runner_checkpoints", "device_runner_events",
  ]) {
    assert.ok(migration.includes("ALTER TABLE public." + table + " ENABLE ROW LEVEL SECURITY"));
    assert.ok(migration.includes("CREATE POLICY " + table + "_owner_select"));
    assert.ok(migration.includes("USING ((SELECT public.current_user_id()) = user_id)"));
    assert.ok(migration.includes("GRANT SELECT ON TABLE public." + table + " TO authenticated")
      || (table === "device_runner_tasks" && migration.includes("GRANT SELECT (")));
  }
  assert.match(migration, /FOREIGN KEY \(user_id\) REFERENCES neon_auth\."user"\(id\) ON DELETE CASCADE/);
  assert.match(migration, /FOREIGN KEY \(user_id, device_id\)[\s\S]*?REFERENCES public\.device_runner_devices\(user_id, device_id\)/);
  assert.match(migration, /UNIQUE \(user_id, idempotency_key\)/);
  assert.match(migration, /device_runner_objective_is_safe/);
  assert.match(migration, /NOT public\.device_runner_objective_is_safe\(p_objective\)/);
  assert.match(migration, /GRANT SELECT \([\s\S]*?lease_expires_at[\s\S]*?\) ON TABLE public\.device_runner_tasks TO authenticated/);
  assert.doesNotMatch(migration, /GRANT\s+(?:ALL(?:\s+PRIVILEGES)?|INSERT|UPDATE|DELETE|SELECT\s*,\s*(?:INSERT|UPDATE|DELETE)|(?:INSERT|UPDATE|DELETE)\s*,)[^;]*ON TABLE public\.device_runner_(?:devices|tasks|checkpoints|events)\s+TO authenticated/i);
  assert.doesNotMatch(migration, /GRANT SELECT \([^;]*lease_token[^;]*\) ON TABLE public\.device_runner_tasks/i);
});

test("device registration, revocation and task submission verify the signed-in account", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  for (const fn of [
    "register_device_runner_device",
    "revoke_device_runner_device",
    "enqueue_device_runner_task",
  ]) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public." + fn);
    assert.ok(start >= 0, "function exists: " + fn);
    const end = migration.indexOf("$$;", start);
    const body = migration.slice(start, end);
    assert.match(body, /SECURITY DEFINER/);
    assert.match(body, /public\.current_user_id\(\)/);
    assert.match(body, /SET search_path = pg_catalog, public/);
  }
  assert.match(migration, /status = 'active'/);
  assert.match(migration, /approved_by_user_id, approved_at/);
  assert.match(migration, /ON CONFLICT \(user_id, idempotency_key\) DO NOTHING/);
  assert.match(migration, /idempotency key was already used for a different device task/i);
});

test("device task claims are atomic, leased, retry-bounded and device-owned", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_device_runner_task");
  const end = migration.indexOf("$$;", start);
  const claim = migration.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(claim, /status = 'active'/);
  assert.match(claim, /FOR UPDATE SKIP LOCKED/);
  assert.match(claim, /attempt_count < max_attempts/);
  assert.match(claim, /lease_token = gen_random_uuid\(\)/);
  assert.match(claim, /interval '5 minutes'/);
  assert.match(claim, /'token', v_task\.lease_token/);
  assert.match(claim, /approvedByAccountId/);
  assert.match(claim, /ownerDeviceId/);
  assert.match(claim, /attempt_count >= max_attempts/);
  assert.match(claim, /status IN \('queued', 'claimed', 'running', 'paused'\) AND expires_at <= now\(\)/);
});

test("checkpoint and result RPCs verify the current lease and enforce bounded safe JSON", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  for (const fn of [
    "start_device_runner_task",
    "checkpoint_device_runner_task",
    "complete_device_runner_task",
    "release_device_runner_task",
    "resume_device_runner_task",
    "cancel_device_runner_task",
  ]) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public." + fn);
    const end = migration.indexOf("$$;", start);
    assert.ok(start >= 0 && end > start, "function exists: " + fn);
    const body = migration.slice(start, end);
    assert.match(body, /SECURITY DEFINER/);
    assert.match(body, /public\.current_user_id\(\)/);
  }
  assert.match(migration, /pg_column_size\(v_data\) > 8000/);
  assert.match(migration, /pg_column_size\(v_result\) > 12000/);
  assert.match(migration, /public\.device_runner_json_is_safe\(v_data, 0\)/);
  assert.match(migration, /public\.device_runner_json_is_safe\(v_result, 0\)/);
  assert.match(migration, /p_sequence <> v_task\.checkpoint_sequence \+ 1/);
  assert.match(migration, /lease_token = p_lease_token/);
  assert.match(migration, /lease_expires_at > now\(\) AND expires_at > now\(\)/);
  const completeStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.complete_device_runner_task");
  const completeEnd = migration.indexOf("CREATE OR REPLACE FUNCTION public.release_device_runner_task", completeStart);
  const complete = migration.slice(completeStart, completeEnd);
  assert.match(complete, /lease_expires_at > now\(\) AND expires_at > now\(\)/);
  const releaseStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.release_device_runner_task");
  const releaseEnd = migration.indexOf("CREATE OR REPLACE FUNCTION public.resume_device_runner_task", releaseStart);
  const release = migration.slice(releaseStart, releaseEnd);
  assert.match(release, /lease_expires_at > now\(\) AND expires_at > now\(\)/);
  assert.match(release, /RETURN v_status IS NOT NULL/);
});

test("device runner JSON validation rejects command and credential fields recursively", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.device_runner_json_is_safe");
  const end = migration.indexOf("$$;", start);
  const validator = migration.slice(start, end);
  assert.match(validator, /jsonb_each/);
  assert.match(validator, /jsonb_array_elements/);
  for (const key of [
    "api_key", "access_token", "refresh_token", "authorization",
    "private_key", "shell", "command", "execute", "repository_write",
    "deployment", "broker", "trading",
  ]) assert.ok(validator.includes("'" + key + "'"), "validator blocks " + key);
  assert.match(validator, /p_depth > 6/);
  assert.match(validator, /jsonb_array_length\(p_value\) > 100/);
});

test("all mutating RPCs are explicitly granted to authenticated sessions only", async () => {
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  const functions = [
    "register_device_runner_device(uuid, text, text)",
    "revoke_device_runner_device(uuid)",
    "enqueue_device_runner_task(uuid, uuid, text, text, jsonb)",
    "claim_device_runner_task(uuid)",
    "start_device_runner_task(uuid, uuid, uuid)",
    "checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)",
    "complete_device_runner_task(uuid, uuid, uuid, jsonb)",
    "release_device_runner_task(uuid, uuid, uuid, text)",
    "resume_device_runner_task(uuid, uuid)",
    "cancel_device_runner_task(uuid)",
  ];
  for (const signature of functions) {
    assert.ok(migration.includes("REVOKE ALL ON FUNCTION public." + signature));
    assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public." + signature + " TO authenticated"));
  }
  assert.match(migration, /COMMIT;/);
  assert.doesNotMatch(migration, /CREATE EXTENSION/i);
});
