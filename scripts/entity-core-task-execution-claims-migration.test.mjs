import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../db/migrations/0018_entity_core_task_execution_claims.sql", import.meta.url), "utf8");

test("canonical task execution claims are account-owned and not directly readable by clients", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.entity_core_task_execution_claims/);
  assert.match(migration, /PRIMARY KEY \(task_id\)/);
  assert.match(migration, /FOREIGN KEY \(user_id, task_id\)[\s\S]*?REFERENCES public\.entity_core_tasks\(user_id, task_id\)/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.entity_core_task_execution_claims[\s\S]*?FROM PUBLIC, anonymous, authenticated/);
  assert.doesNotMatch(migration, /GRANT SELECT[^;]*entity_core_task_execution_claims[^;]*authenticated/i);
});

test("claims serialize on the account-owned parent task and deny a different active claimant", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.renew_entity_core_task_execution_claim", start);
  const body = migration.slice(start, end);
  assert.match(body, /v_user_id uuid := public\.current_user_id\(\)/);
  assert.match(body, /WHERE task_id = p_task_id AND user_id = v_user_id[\s\S]*?FOR UPDATE/);
  assert.match(body, /v_was_active := v_claim\.lease_expires_at > clock_timestamp\(\)/);
  assert.match(body, /v_was_active AND v_claim\.claimant_id <> p_claimant_id/);
  assert.match(body, /'acquired', false, 'reason', 'already_claimed'/);
  assert.match(body, /v_claim\.claim_generation \+ 1/);
  assert.match(body, /'task_claimed'/);
});

test("expired claim takeover increments its fencing generation and renewals cannot revive expired owners", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.claim_entity_core_task_execution");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.release_entity_core_task_execution_claim", start);
  const body = migration.slice(start, end);
  assert.match(body, /claim_generation = EXCLUDED\.claim_generation/);
  assert.match(body, /lease_expires_at = EXCLUDED\.lease_expires_at/);
  assert.match(body, /v_expires_at := clock_timestamp\(\) \+ make_interval\(secs => p_lease_seconds\)/);
  assert.match(body, /SET lease_expires_at = clock_timestamp\(\) \+ make_interval\(secs => p_lease_seconds\)/);
  assert.doesNotMatch(body, /lease_expires_at\\s*(?:=|>)\\s*now\\(\\)/);
  assert.ok(body.includes("AND lease_expires_at > clock_timestamp()"));
  assert.match(body, /RETURN jsonb_build_object\([\s\S]*?'renewed', FOUND/);
});

test("stale releases are fenced and expired claim tombstones remain for future generations", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.release_entity_core_task_execution_claim");
  const end = migration.indexOf("REVOKE ALL ON FUNCTION", start);
  const body = migration.slice(start, end);
  assert.match(body, /claimant_id = p_claimant_id/);
  assert.match(body, /claim_generation = p_generation/);
  assert.match(body, /lease_expires_at = LEAST\(lease_expires_at, clock_timestamp\(\)\)/);
  assert.ok(body.includes("AND claim_generation = p_generation") && body.includes("AND lease_expires_at > clock_timestamp()"));
  assert.match(body, /'released', COALESCE\(v_released, false\)/);
});

test("claims are foreground-only, bounded, authenticated and do not activate workers", () => {
  assert.match(migration, /p_lease_seconds NOT BETWEEN 30 AND 180/);
  assert.match(migration, /execution_policy NOT IN \('foreground_user_initiated','manual_only'\)/);
  assert.match(migration, /status IN \('waiting_for_approval','delegated','completed','failed','cancelled','expired'\)/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.claim_entity_core_task_execution\(uuid,uuid,integer,text\)[\s\S]*?TO authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.renew_entity_core_task_execution_claim\(uuid,uuid,bigint,integer\)[\s\S]*?TO authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.release_entity_core_task_execution_claim\(uuid,uuid,bigint\)[\s\S]*?TO authenticated/);
  assert.doesNotMatch(migration, /cron\.schedule|CREATE EXTENSION[^;]*pg_cron|run_entity_core_task_worker/i);
});
