import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Android queue tasks store a canonical claim generation and acquire the lease before queue execution", async () => {
  const migration = await read("db/migrations/0020_device_runner_canonical_execution_claims.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_device_runner_task");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.start_device_runner_task", start);
  const claim = migration.slice(start, end);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS entity_core_claim_generation bigint/);
  assert.match(claim, /FOR UPDATE SKIP LOCKED/);
  assert.match(claim, /public\.claim_entity_core_task_execution\(/);
  assert.match(claim, /v_task\.entity_core_task_id,p_device_id,180,'android_device'/);
  assert.match(claim, /entity_core_claim_generation=v_generation/);
  assert.match(claim, /'entityCoreClaimGeneration',v_generation/);
  const canonicalClaimIndex = claim.indexOf("public.claim_entity_core_task_execution");
  const leaseTransitionIndex = claim.indexOf("SET status='claimed'");
  assert.ok(canonicalClaimIndex >= 0 && leaseTransitionIndex > canonicalClaimIndex);
});

test("Android start, checkpoint, completion and release are fenced by the canonical event/checkpoint mirrors", async () => {
  const migration = await read("db/migrations/0020_device_runner_canonical_execution_claims.sql");
  const eventMirror = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_device_runner_event_to_entity_core"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_device_runner_checkpoint_to_entity_core"),
  );
  const checkpointMirror = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_device_runner_checkpoint_to_entity_core"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.cancel_device_runner_task"),
  );
  assert.match(eventMirror, /public\.assert_entity_core_task_execution_claim\(/);
  assert.match(eventMirror, /NEW\.event_type IN \('queued','claimed'\)/);
  assert.match(eventMirror, /claim_generation IS DISTINCT FROM v_device_task\.entity_core_claim_generation/);
  assert.match(checkpointMirror, /public\.assert_entity_core_task_execution_claim\(/);
  assert.match(checkpointMirror, /v_device_task\.entity_core_claim_generation/);
  for (const name of ["start_device_runner_task","checkpoint_device_runner_task","complete_device_runner_task","release_device_runner_task"]) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    const end = migration.indexOf("$function$;", start + 50);
    assert.notEqual(start, -1, "missing " + name);
    const body = migration.slice(start, end);
    assert.match(body, /lease_expires_at>clock_timestamp\(\)/, name + " must require the active device lease");
  }
  assert.match(eventMirror, /NEW\.event_type = 'cancelled'[\s\S]*?UPDATE public\.entity_core_task_execution_claims/);
  assert.match(eventMirror, /v_device_task\.failure_code IN \('lease_expired','task_expired'\)/);
});

test("Android heartbeat renews the canonical lease and device queue lease within the bounded window", async () => {
  const migration = await read("db/migrations/0020_device_runner_canonical_execution_claims.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.heartbeat_device_runner_task");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.checkpoint_device_runner_task", start);
  const body = migration.slice(start, end);
  assert.match(body, /public\.renew_entity_core_task_execution_claim\(/);
  assert.match(body, /entity_core_claim_generation,180/);
  assert.match(body, /lease_expires_at=clock_timestamp\(\)\+interval '5 minutes'/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.heartbeat_device_runner_task\(uuid,uuid,uuid,text\)[\s\S]*?TO authenticated/);
});

test("Android native client accepts only the heartbeat RPC and stops after an unconfirmed canonical renewal", async () => {
  const api = await read("android/app/src/main/java/com/darkfinmo/mobile/DeviceRunnerApi.java");
  const loop = await read("android/app/src/main/java/com/darkfinmo/mobile/DeviceRunnerLoop.java");
  assert.match(api, /"heartbeat_device_runner_task"/);
  assert.match(loop, /entityCoreClaimGeneration/);
  assert.match(loop, /canonicalClaimGeneration < 1/);
  assert.match(loop, /CLAIM_HEARTBEAT_INTERVAL_MS = 30_000L/);
  assert.match(loop, /"heartbeat_device_runner_task"/);
  assert.match(loop, /if \(!Boolean\.TRUE\.equals\(renewed\)\)/);
  assert.match(loop, /The canonical Android task lease was lost/);
  assert.match(loop, /activeTask = null;[\s\S]*?running\.set\(false\)/);
});
