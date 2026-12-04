import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("device runner store uses the existing signed-in Neon account and rejects missing sessions", async () => {
  const store = await read("src/device-runner/store.ts");
  assert.match(store, /authConfigured, neonClient/);
  assert.match(store, /neonClient\.auth\.getSession\(\)/);
  assert.match(store, /readAuthenticatedUserId\(neonClient\)/);
  assert.match(store, /assertAuthenticatedUserId\(neonClient, userId\)/);
  assert.match(store, /await assertAuthenticatedUserId\(client, userId\);/);
  assert.match(store, /callDeviceRunnerRpc/);
  assert.match(store, /normalizeDeviceRunnerTaskRequest/);
  assert.match(store, /normalizeDeviceRunnerTask\(claimed\)/);
});

test("device task APIs use named RPCs and never write device tables directly", async () => {
  const store = await read("src/device-runner/store.ts");
  for (const rpc of [
    "register_device_runner_device",
    "revoke_device_runner_device",
    "enqueue_device_runner_task",
    "claim_device_runner_task",
    "start_device_runner_task",
    "checkpoint_device_runner_task",
    "complete_device_runner_task",
    "release_device_runner_task",
    "resume_device_runner_task",
    "cancel_device_runner_task",
  ]) assert.ok(store.includes('"' + rpc + '"'), "store calls " + rpc);

  assert.match(store, /\.from\("device_runner_devices"\)\s*\.select/);
  assert.match(store, /\.from\("device_runner_tasks"\)\s*\.select/);
  assert.match(store, /\.from\("device_runner_events"\)\s*\.select/);
  assert.doesNotMatch(store, /\.from\("device_runner_(?:devices|tasks|checkpoints|events)"\)\s*\.(?:insert|update|delete|upsert)/);
  assert.doesNotMatch(store, /localStorage|sessionStorage/);
});

test("task lease tokens are returned only from the claim RPC and are not included in list queries", async () => {
  const store = await read("src/device-runner/store.ts");
  const migration = await read("db/migrations/0016_android_device_runner.sql");
  assert.match(store, /claim_device_runner_task/);
  assert.match(store, /normalizeDeviceRunnerTask\(claimed\)/);
  assert.doesNotMatch(store, /lease_token\s*,/);
  assert.doesNotMatch(store, /"lease_token"/);
  assert.match(migration, /'token', v_task\.lease_token/);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.device_runner_devices,[\s\S]*?FROM PUBLIC, anonymous, authenticated/);
});

test("device task, event and device list results are checked against account and device identity", async () => {
  const store = await read("src/device-runner/store.ts");
  assert.match(store, /rows\.some\(row => row\.user_id !== userId\)/);
  assert.match(store, /rows\.some\(row => row\.user_id !== userId \|\| row\.device_id !== deviceId\)/);
  assert.match(store, /A paired-device record outside this account/);
  assert.match(store, /A device task outside this account or device/);
  assert.match(store, /A device event outside this account or device/);
});

test("device identifiers and idempotency keys are UUIDs generated without storing secrets in browser storage", async () => {
  const store = await read("src/device-runner/store.ts");
  assert.match(store, /const UUID = \//);
  assert.match(store, /crypto\.randomUUID\(\)/);
  assert.match(store, /requireUuid\(input\.deviceId, "Device ID"\)/);
  assert.match(store, /requireUuid\(leaseToken, "Lease token"\)/);
  assert.doesNotMatch(store, /localStorage|sessionStorage|document\.cookie/);
});

test("protocol TypeScript declarations cover task claims and checkpoints", async () => {
  const declaration = await read("src/device-runner/contract.d.mts");
  assert.match(declaration, /export interface DeviceRunnerTask/);
  assert.match(declaration, /lease: Readonly</);
  assert.match(declaration, /token: string/);
  assert.match(declaration, /export interface DeviceRunnerCheckpoint/);
  assert.match(declaration, /normalizeDeviceRunnerTaskRequest/);
  assert.match(declaration, /normalizeDeviceRunnerCheckpoint/);
});
