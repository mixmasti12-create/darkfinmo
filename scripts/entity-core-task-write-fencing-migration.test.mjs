import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../db/migrations/0019_entity_core_task_write_fencing.sql", import.meta.url), "utf8");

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
