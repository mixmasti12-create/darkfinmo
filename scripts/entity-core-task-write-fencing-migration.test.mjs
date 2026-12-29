import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../db/migrations/0019_entity_core_task_write_fencing.sql", import.meta.url), "utf8");
const claimsMigration = readFileSync(new URL("../db/migrations/0018_entity_core_task_execution_claims.sql", import.meta.url), "utf8");

test("legacy unfenced event and checkpoint RPC signatures are dropped", () => {
  assert.match(migration, /DROP FUNCTION IF EXISTS public\.record_entity_core_task_event\(uuid,bigint,uuid,text,text,text,jsonb,text,text,text\)/);
  assert.match(migration, /DROP FUNCTION IF EXISTS public\.save_entity_core_task_checkpoint\(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer\)/);
  assert.match(migration, /CREATE FUNCTION public\.record_entity_core_task_event\(/);
  assert.match(migration, /CREATE FUNCTION public\.save_entity_core_task_checkpoint\(/);
  assert.match(migration, /p_claimant_id uuid DEFAULT NULL[\s\S]*?p_claim_generation bigint DEFAULT NULL/);
});

test("write authorization locks the account-owned claim and checks claimant, generation and wall-clock expiry", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.assert_entity_core_task_execution_claim");
  const end = migration.indexOf("REVOKE ALL ON FUNCTION public.assert_entity_core_task_execution_claim", start);
  const body = migration.slice(start, end);
  assert.match(body, /v_user_id uuid := public\.current_user_id\(\)/);
  assert.match(body, /WHERE task_id = p_task_id AND user_id = v_user_id[\s\S]*?FOR UPDATE/);
  assert.match(body, /claimant_id IS DISTINCT FROM p_claimant_id/);
  assert.match(body, /claim_generation IS DISTINCT FROM p_claim_generation/);
  assert.match(body, /lease_expires_at <= clock_timestamp\(\)/);
  assert.match(body, /USING ERRCODE = '42501'/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.assert_entity_core_task_execution_claim\(uuid,uuid,bigint\)[\s\S]*?FROM PUBLIC, anonymous, authenticated/);
});

test("event writes verify the live lease after locking the task and before idempotent replay", () => {
  const start = migration.indexOf("CREATE FUNCTION public.record_entity_core_task_event");
  const end = migration.indexOf("CREATE FUNCTION public.save_entity_core_task_checkpoint", start);
  const body = migration.slice(start, end);
  const taskLock = body.indexOf("FROM public.entity_core_tasks");
  const claimCheck = body.indexOf("PERFORM public.assert_entity_core_task_execution_claim");
  const idempotencyLookup = body.indexOf("FROM public.entity_core_task_events");
  assert.ok(taskLock >= 0 && claimCheck > taskLock && idempotencyLookup > claimCheck);
  assert.match(body, /p_claimant_id IS NULL/);
  assert.match(body, /p_claim_generation IS NULL OR p_claim_generation < 1/);
  assert.match(body, /p_claimant_id, p_claim_generation/);
});

test("checkpoint writes verify the live lease after locking the task and before idempotent replay", () => {
  const start = migration.indexOf("CREATE FUNCTION public.save_entity_core_task_checkpoint");
  const end = migration.indexOf("-- Lease time is checked", start);
  const body = migration.slice(start, end);
  const taskLock = body.indexOf("FROM public.entity_core_tasks");
  const claimCheck = body.indexOf("PERFORM public.assert_entity_core_task_execution_claim");
  const idempotencyLookup = body.indexOf("FROM public.entity_core_task_checkpoints");
  assert.ok(taskLock >= 0 && claimCheck > taskLock && idempotencyLookup > claimCheck);
  assert.match(body, /p_claimant_id IS NULL/);
  assert.match(body, /p_claim_generation IS NULL OR p_claim_generation < 1/);
  assert.match(body, /p_claimant_id, p_claim_generation/);
});

test("expired claim takeover rotates the fencing generation even for the same claimant", () => {
  const start = claimsMigration.indexOf("CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution");
  const end = claimsMigration.indexOf("CREATE OR REPLACE FUNCTION public.renew_entity_core_task_execution_claim", start);
  const body = claimsMigration.slice(start, end);
  assert.ok(start >= 0 && end > start, "the canonical claim RPC must be defined");

  const taskLookup = body.indexOf("FROM public.entity_core_tasks");
  const taskLock = body.indexOf("FOR UPDATE", taskLookup);
  const claimLookup = body.indexOf("FROM public.entity_core_task_execution_claims");
  const claimLock = body.indexOf("FOR UPDATE", claimLookup);
  assert.ok(taskLookup >= 0 && taskLock > taskLookup && claimLookup > taskLock && claimLock > claimLookup,
    "claim acquisition must serialize on the account-owned parent task before locking its claim row");

  assert.match(body, /v_was_active := v_claim\.lease_expires_at > clock_timestamp\(\)/,
    "lease activity must be evaluated with wall-clock time after row locks are acquired");
  assert.match(body, /IF v_was_active AND v_claim\.claimant_id <> p_claimant_id THEN[\s\S]*?'reason', 'already_claimed'/,
    "a different claimant must be denied while the current lease is active");
  assert.match(body, /IF v_was_active AND v_claim\.claimant_id = p_claimant_id THEN\s*v_generation := v_claim\.claim_generation;\s*ELSE[\s\S]*?v_generation := v_claim\.claim_generation \+ 1;\s*END IF;/,
    "only an active same-claimant reacquisition may retain its generation; every expired lease must rotate it");
  assert.match(body, /ON CONFLICT \(task_id\) DO UPDATE[\s\S]*?claimant_id = EXCLUDED\.claimant_id,[\s\S]*?claim_generation = EXCLUDED\.claim_generation,[\s\S]*?lease_expires_at = EXCLUDED\.lease_expires_at/,
    "the incremented generation and new claimant must replace the expired claim atomically");
  assert.match(body, /'claimGeneration', v_generation/,
    "the claim event must record the generation that fences subsequent writes");
});

test("stale generations are rejected before event or checkpoint idempotent replay", () => {
  const guardStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.assert_entity_core_task_execution_claim");
  const guardEnd = migration.indexOf("REVOKE ALL ON FUNCTION public.assert_entity_core_task_execution_claim", guardStart);
  const guard = migration.slice(guardStart, guardEnd);
  assert.match(guard, /claimant_id IS DISTINCT FROM p_claimant_id/);
  assert.match(guard, /claim_generation IS DISTINCT FROM p_claim_generation/);
  assert.match(guard, /lease_expires_at <= clock_timestamp\(\)/);

  const eventStart = migration.indexOf("CREATE FUNCTION public.record_entity_core_task_event");
  const checkpointStart = migration.indexOf("CREATE FUNCTION public.save_entity_core_task_checkpoint");
  const claimStart = migration.indexOf("-- Lease time is checked", checkpointStart);
  const event = migration.slice(eventStart, checkpointStart);
  const checkpoint = migration.slice(checkpointStart, claimStart);
  for (const [name, body, idempotencyTable, writeTable] of [
    ["event", event, "FROM public.entity_core_task_events", "INSERT INTO public.entity_core_task_events"],
    ["checkpoint", checkpoint, "FROM public.entity_core_task_checkpoints", "INSERT INTO public.entity_core_task_checkpoints"],
  ]) {
    const taskLock = body.indexOf("FROM public.entity_core_tasks");
    const claimGuard = body.indexOf("PERFORM public.assert_entity_core_task_execution_claim");
    const idempotencyRead = body.indexOf(idempotencyTable);
    const write = body.indexOf(writeTable);
    assert.ok(taskLock >= 0 && claimGuard > taskLock && idempotencyRead > claimGuard && write > idempotencyRead,
      "the current claimant/generation/expiry must be validated before " + name + " idempotent replay or insertion");
  }
});

test("claim, renewal and release use wall-clock lease timestamps after row locking", () => {
  const claimStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution");
  const renewStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.renew_entity_core_task_execution_claim");
  const releaseStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.release_entity_core_task_execution_claim");
  const grants = migration.indexOf("REVOKE ALL ON FUNCTION public.record_entity_core_task_event");
  const claim = migration.slice(claimStart, renewStart);
  const renew = migration.slice(renewStart, releaseStart);
  const release = migration.slice(releaseStart, grants);
  assert.match(claim, /v_was_active := v_claim\.lease_expires_at > clock_timestamp\(\)/);
  assert.match(claim, /v_expires_at := clock_timestamp\(\)/);
  assert.match(renew, /lease_expires_at = clock_timestamp\(\)/);
  assert.match(renew, /lease_expires_at > clock_timestamp\(\)/);
  assert.match(release, /LEAST\(lease_expires_at, clock_timestamp\(\)\)/);
  assert.match(release, /lease_expires_at > clock_timestamp\(\)/);
  assert.doesNotMatch(claim + renew + release, /lease_expires_at\s*[<>=]+\s*now\(\)/);
});

test("only the new fenced write RPC signatures are granted to authenticated", () => {
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.record_entity_core_task_event\(uuid,bigint,uuid,text,text,text,jsonb,text,text,text,uuid,bigint\)[\s\S]*?TO authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.save_entity_core_task_checkpoint\(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer,uuid,bigint\)[\s\S]*?TO authenticated/);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.record_entity_core_task_event\(uuid,bigint,uuid,text,text,text,jsonb,text,text,text\)/);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.save_entity_core_task_checkpoint\(uuid,bigint,uuid,text,text,text,integer,jsonb,text,integer\)/);
});
