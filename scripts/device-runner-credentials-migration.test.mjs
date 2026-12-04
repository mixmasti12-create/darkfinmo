import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

function functionBlock(source, functionName, nextFunctionName) {
  const start = source.indexOf("CREATE OR REPLACE FUNCTION public." + functionName);
  const end = source.indexOf("CREATE OR REPLACE FUNCTION public." + nextFunctionName, start);
  assert.ok(start >= 0 && end > start, "migration defines " + functionName);
  return source.slice(start, end);
}

test("device credential migration stores only a SHA-256 hash and does not expose it in table reads", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS device_token_hash text/);
  assert.match(migration, /device_token_hash IS NULL OR device_token_hash ~ '\^\[0-9a-f\]\{64\}\
  assert.match(migration, /pg_catalog\.sha256\(pg_catalog\.convert_to\(p_device_token, 'UTF8'\)\)/);
  assert.match(migration, /REVOKE SELECT ON TABLE public\.device_runner_devices FROM authenticated/);
  const grant = migration.match(/GRANT SELECT \(([\s\S]*?)\) ON TABLE public\.device_runner_devices TO authenticated/);
  assert.ok(grant, "device metadata remains readable to the owner");
  assert.doesNotMatch(grant[1], /device_token_hash/);
  assert.doesNotMatch(migration, /device_token\s*text\s+NOT NULL/i, "plaintext device tokens are not stored in a table column");
});

test("pairing rotates a random token and returns it only in the registration RPC response", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  const register = functionBlock(migration, "register_device_runner_device", "claim_device_runner_task");
  assert.match(register, /v_device_token text := replace\(gen_random_uuid\(\)::text, '-', ''\)/);
  assert.match(register, /device_token_hash/);
  assert.match(register, /device_token_hash = EXCLUDED\.device_token_hash/);
  assert.match(register, /'deviceToken', v_device_token/);
  assert.match(register, /WHERE existing\.user_id = v_user_id AND existing\.status = 'active'/);
  assert.doesNotMatch(register, /RAISE NOTICE|RAISE LOG|RAISE WARNING/);
});

test("tokenless claim and execution RPCs are revoked", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  for (const oldSignature of [
    "claim_device_runner_task(uuid)",
    "start_device_runner_task(uuid, uuid, uuid)",
    "checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)",
    "complete_device_runner_task(uuid, uuid, uuid, jsonb)",
    "release_device_runner_task(uuid, uuid, uuid, text)",
  ]) {
    assert.ok(
      migration.includes("REVOKE ALL ON FUNCTION public." + oldSignature),
      "old tokenless signature is disabled: " + oldSignature,
    );
  }
});

test("claim is serialized per device and permits only one unexpired active task", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  const claim = functionBlock(migration, "claim_device_runner_task", "start_device_runner_task");
  assert.match(claim, /public\.device_runner_device_token_valid\(p_device_id, v_user_id, p_device_token\)/);
  assert.match(claim, /FROM public\.device_runner_devices[\s\S]*?FOR UPDATE/);
  assert.match(claim, /NOT EXISTS \([\s\S]*?active_task\.status IN \('claimed', 'running'\)/);
  assert.match(claim, /active_task\.lease_expires_at > now\(\)/);
  assert.match(claim, /FOR UPDATE SKIP LOCKED/);
});

test("all device execution transitions verify the paired device token and task lease", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  const functions = [
    ["start_device_runner_task", "checkpoint_device_runner_task"],
    ["checkpoint_device_runner_task", "complete_device_runner_task"],
    ["complete_device_runner_task", "release_device_runner_task"],
    ["release_device_runner_task", "resume_device_runner_task"],
  ];
  for (const [name, next] of functions) {
    const block = functionBlock(migration, name, next);
    assert.match(block, /p_device_token text/);
    assert.match(block, /public\.device_runner_device_token_valid\(p_device_id, v_user_id, p_device_token\)/);
    assert.match(block, /p_lease_token/);
  }
  for (const [signature, grant] of [
    ["claim_device_runner_task(uuid, text)", "claim_device_runner_task(uuid, text)"],
    ["start_device_runner_task(uuid, uuid, uuid, text)", "start_device_runner_task(uuid, uuid, uuid, text)"],
    ["checkpoint_device_runner_task(uuid, uuid, uuid, text, integer, integer, text, jsonb)", "checkpoint_device_runner_task(uuid, uuid, uuid, text, integer, integer, text, jsonb)"],
    ["complete_device_runner_task(uuid, uuid, uuid, text, jsonb)", "complete_device_runner_task(uuid, uuid, uuid, text, jsonb)"],
    ["release_device_runner_task(uuid, uuid, uuid, text, text)", "release_device_runner_task(uuid, uuid, uuid, text, text)"],
  ]) {
    assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public." + grant + " TO authenticated"));
  }
});

test("authenticated store passes tokens only to execution RPCs and does not persist them in web storage", async () => {
  const store = await read("src/device-runner/store.ts");
  assert.match(store, /export interface DeviceRunnerDeviceRegistration/);
  assert.match(store, /deviceToken: string/);
  assert.match(store, /function requireDeviceToken/);
  assert.match(store, /requireDeviceToken\(deviceToken\)/);
  assert.match(store, /p_device_token: deviceToken/);
  assert.match(store, /claimDeviceRunnerTask\(deviceId: string, deviceToken: string\)/);
  assert.match(store, /checkpointDeviceRunnerTask\([\s\S]*?leaseToken: string,[\s\S]*?deviceToken: string/);
  assert.doesNotMatch(store, /localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(store, /\.from\("device_runner_devices"\)\s*\.(?:insert|update|upsert)/);
});
/);
  assert.match(migration, /pg_catalog\.sha256\(pg_catalog\.convert_to\(p_device_token, 'UTF8'\)\)/);
  assert.match(migration, /REVOKE SELECT ON TABLE public\.device_runner_devices FROM authenticated/);
  const grant = migration.match(/GRANT SELECT \(([\s\S]*?)\) ON TABLE public\.device_runner_devices TO authenticated/);
  assert.ok(grant, "device metadata remains readable to the owner");
  assert.doesNotMatch(grant[1], /device_token_hash/);
  assert.doesNotMatch(migration, /device_token\s*text\s+NOT NULL/i, "plaintext device tokens are not stored in a table column");
});

test("pairing rotates a random token and returns it only in the registration RPC response", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  const register = functionBlock(migration, "register_device_runner_device", "claim_device_runner_task");
  assert.match(register, /v_device_token text := replace\(gen_random_uuid\(\)::text, '-', ''\)/);
  assert.match(register, /device_token_hash/);
  assert.match(register, /device_token_hash = EXCLUDED\.device_token_hash/);
  assert.match(register, /'deviceToken', v_device_token/);
  assert.match(register, /WHERE existing\.user_id = v_user_id AND existing\.status = 'active'/);
  assert.doesNotMatch(register, /RAISE NOTICE|RAISE LOG|RAISE WARNING/);
});

test("tokenless claim and execution RPCs are revoked", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  for (const oldSignature of [
    "claim_device_runner_task(uuid)",
    "start_device_runner_task(uuid, uuid, uuid)",
    "checkpoint_device_runner_task(uuid, uuid, uuid, integer, integer, text, jsonb)",
    "complete_device_runner_task(uuid, uuid, uuid, jsonb)",
    "release_device_runner_task(uuid, uuid, uuid, text)",
  ]) {
    assert.ok(
      migration.includes("REVOKE ALL ON FUNCTION public." + oldSignature),
      "old tokenless signature is disabled: " + oldSignature,
    );
  }
});

test("claim is serialized per device and permits only one unexpired active task", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  const claim = functionBlock(migration, "claim_device_runner_task", "start_device_runner_task");
  assert.match(claim, /public\.device_runner_device_token_valid\(p_device_id, v_user_id, p_device_token\)/);
  assert.match(claim, /FROM public\.device_runner_devices[\s\S]*?FOR UPDATE/);
  assert.match(claim, /NOT EXISTS \([\s\S]*?active_task\.status IN \('claimed', 'running'\)/);
  assert.match(claim, /active_task\.lease_expires_at > now\(\)/);
  assert.match(claim, /FOR UPDATE SKIP LOCKED/);
});

test("all device execution transitions verify the paired device token and task lease", async () => {
  const migration = await read("db/migrations/0017_device_runner_credentials.sql");
  const functions = [
    ["start_device_runner_task", "checkpoint_device_runner_task"],
    ["checkpoint_device_runner_task", "complete_device_runner_task"],
    ["complete_device_runner_task", "release_device_runner_task"],
    ["release_device_runner_task", "resume_device_runner_task"],
  ];
  for (const [name, next] of functions) {
    const block = functionBlock(migration, name, next);
    assert.match(block, /p_device_token text/);
    assert.match(block, /public\.device_runner_device_token_valid\(p_device_id, v_user_id, p_device_token\)/);
    assert.match(block, /p_lease_token/);
  }
  for (const [signature, grant] of [
    ["claim_device_runner_task(uuid, text)", "claim_device_runner_task(uuid, text)"],
    ["start_device_runner_task(uuid, uuid, uuid, text)", "start_device_runner_task(uuid, uuid, uuid, text)"],
    ["checkpoint_device_runner_task(uuid, uuid, uuid, text, integer, integer, text, jsonb)", "checkpoint_device_runner_task(uuid, uuid, uuid, text, integer, integer, text, jsonb)"],
    ["complete_device_runner_task(uuid, uuid, uuid, text, jsonb)", "complete_device_runner_task(uuid, uuid, uuid, text, jsonb)"],
    ["release_device_runner_task(uuid, uuid, uuid, text, text)", "release_device_runner_task(uuid, uuid, uuid, text, text)"],
  ]) {
    assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public." + grant + " TO authenticated"));
  }
});

test("authenticated store passes tokens only to execution RPCs and does not persist them in web storage", async () => {
  const store = await read("src/device-runner/store.ts");
  assert.match(store, /export interface DeviceRunnerDeviceRegistration/);
  assert.match(store, /deviceToken: string/);
  assert.match(store, /function requireDeviceToken/);
  assert.match(store, /requireDeviceToken\(deviceToken\)/);
  assert.match(store, /p_device_token: deviceToken/);
  assert.match(store, /claimDeviceRunnerTask\(deviceId: string, deviceToken: string\)/);
  assert.match(store, /checkpointDeviceRunnerTask\([\s\S]*?leaseToken: string,[\s\S]*?deviceToken: string/);
  assert.doesNotMatch(store, /localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(store, /\.from\("device_runner_devices"\)\s*\.(?:insert|update|upsert)/);
});
