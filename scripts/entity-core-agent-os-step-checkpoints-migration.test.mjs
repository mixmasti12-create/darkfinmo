import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Agent OS step checkpoints use the canonical Entity Core ledger and a bounded per-attempt sequence", async () => {
  const migration = await read("db/migrations/0022_agent_os_step_checkpoints.sql");
  assert.match(migration, /public\.entity_core_task_checkpoints/);
  assert.match(migration, /p_checkpoint_sequence NOT BETWEEN 1 AND 100/);
  assert.ok(migration.includes("v_source_sequence := ((v_job.attempt_count::integer - 1) * 100) + p_checkpoint_sequence;"));
  assert.match(migration, /source_sequence BETWEEN 1 AND 200/);
  assert.match(migration, /md5\([\s\S]*?p_checkpoint_sequence::text[\s\S]*?\)::uuid/);
  assert.match(migration, /checkpoint_sequence IS DISTINCT FROM v_expected_sequence/);
  assert.match(migration, /p_phase NOT IN \('started','progress','completed','waiting','failed'\)/);
});

test("Agent OS checkpoint writes fence the worker lease and canonical claim generation", async () => {
  const migration = await read("db/migrations/0022_agent_os_step_checkpoints.sql");
  const saveStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.save_agent_os_job_checkpoint");
  const listStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.list_agent_os_job_checkpoints");
  const save = migration.slice(saveStart, listStart);
  assert.match(save, /pg_has_role\(session_user, 'agent_os_worker', 'MEMBER'\)/);
  assert.match(save, /agent_os_worker_slots[\s\S]*?FOR UPDATE/);
  assert.match(save, /agent_os_job_queue[\s\S]*?FOR UPDATE/);
  assert.match(save, /entity_core_task_execution_claims[\s\S]*?FOR UPDATE/);
  assert.match(save, /v_claim\.claimant_id IS DISTINCT FROM v_job\.entity_core_claimant_id/);
  assert.match(save, /v_claim\.claim_generation IS DISTINCT FROM v_job\.entity_core_claim_generation/);
  assert.match(save, /v_claim\.lease_expires_at <= clock_timestamp\(\)/);
  assert.match(save, /entity_core_task_json_is_safe\(p_state_json, 0\)/);
  assert.match(save, /entity_core_task_events/);
  assert.match(save, /checkpoint_saved/);
});

test("Agent OS checkpoint read and write RPCs are worker-only and do not grant table access", async () => {
  const migration = await read("db/migrations/0022_agent_os_step_checkpoints.sql");
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.save_agent_os_job_checkpoint[\s\S]*?FROM PUBLIC, anonymous, authenticated, agent_os_execution_owner/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.list_agent_os_job_checkpoints[\s\S]*?FROM PUBLIC, anonymous, authenticated, agent_os_execution_owner/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.save_agent_os_job_checkpoint[\s\S]*?TO agent_os_worker/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.list_agent_os_job_checkpoints[\s\S]*?TO agent_os_worker/);
  assert.doesNotMatch(migration, /GRANT SELECT[^;]*entity_core_task_checkpoints/i);
  assert.doesNotMatch(migration, /CREATE TRIGGER|cron\.schedule|CREATE EXTENSION[^;]*pg_cron/i);
});

