import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../db/migrations/0017_entity_core_canonical_task_ledger.sql", import.meta.url),
  "utf8",
);
const evidenceMigration = await readFile(
  new URL("../db/migrations/0023_entity_core_task_model_evidence.sql", import.meta.url),
  "utf8",
);

test("canonical ledger creates one owner-bound task parent, sequenced events and checkpoints", () => {
  for (const part of [
    "CREATE TABLE IF NOT EXISTS public.entity_core_tasks",
    "CREATE TABLE IF NOT EXISTS public.entity_core_task_events",
    "CREATE TABLE IF NOT EXISTS public.entity_core_task_checkpoints",
    'REFERENCES neon_auth."user"(id) ON DELETE CASCADE',
    "UNIQUE (user_id, client_task_id)",
    "UNIQUE (user_id, source_surface, idempotency_key)",
    "UNIQUE (task_id, sequence)",
    "UNIQUE (task_id, idempotency_key)",
    "event_sequence bigint NOT NULL DEFAULT 1",
    "checkpoint_sequence integer NOT NULL DEFAULT 0",
    "version bigint NOT NULL DEFAULT 1",
    "client_task_id",
    "trace_id",
    "conversation_id",
    "source_surface",
    "capability_id",
    "assigned_agent_ids",
  ]) assert.ok(migration.includes(part), "migration must contain " + part);
});

test("task, event and checkpoint tables are RLS-protected and client writes are revoked", () => {
  for (const table of ["entity_core_tasks", "entity_core_task_events", "entity_core_task_checkpoints"]) {
    assert.match(migration, new RegExp("ALTER TABLE public\\." + table + " ENABLE ROW LEVEL SECURITY"));
    assert.match(migration, new RegExp("CREATE POLICY " + table.replace(/_/g, "_") + "_owner_select"));
  }
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.entity_core_tasks,[\s\S]*?FROM PUBLIC, anonymous, authenticated/);
  assert.match(migration, /GRANT SELECT ON TABLE public\.entity_core_tasks,[\s\S]*?TO authenticated/);
  assert.doesNotMatch(migration, /GRANT INSERT[^;]*ON TABLE public\.entity_core_tasks TO authenticated/);
  assert.doesNotMatch(migration, /GRANT UPDATE[^;]*ON TABLE public\.entity_core_tasks TO authenticated/);
  assert.match(migration, /USING \(\(SELECT public\.current_user_id\(\)\) = user_id\)/);
});

test("authenticated chat creation is foreground-only and cannot impersonate another execution surface", () => {
  const create = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.create_entity_core_task"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.record_entity_core_task_event"),
  );
  assert.match(create, /SECURITY DEFINER/);
  assert.match(create, /public\.current_user_id\(\)/);
  assert.match(create, /p_source_surface IS NULL OR p_source_surface <> 'entity_core_web'/);
  assert.match(create, /p_execution_policy NOT IN \('foreground_user_initiated','manual_only'\)/);
  assert.doesNotMatch(create, /'background_authorized'/);
  assert.match(create, /p_idempotency_key IS NULL/);
  assert.match(create, /jsonb_typeof\(p_assigned_agent_ids\) IS DISTINCT FROM 'array'/);
  assert.match(create, /jsonb_array_length\(p_assigned_agent_ids\) NOT BETWEEN 1 AND 6/);
  assert.match(create, /count\(DISTINCT agents\.value\)/);
  assert.doesNotMatch(create, /OR CASE WHEN jsonb_typeof\(p_assigned_agent_ids\)/);
  assert.match(create, /v_task\.plan_json IS DISTINCT FROM p_plan_json/);
  assert.match(create, /v_task\.assigned_agent_ids <> p_assigned_agent_ids/);
  assert.match(create, /v_agent IS NULL OR v_agent NOT IN/);
  assert.match(create, /entity_core_task_objective_is_safe/);
});

test("all user-facing task and checkpoint mutations use owner checks, optimistic versions and idempotency", () => {
  for (const name of [
    "create_entity_core_task",
    "record_entity_core_task_event",
    "save_entity_core_task_checkpoint",
  ]) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    assert.ok(start >= 0, name + " must be defined");
    const next = migration.indexOf("CREATE OR REPLACE FUNCTION public.", start + 40);
    const body = migration.slice(start, next < 0 ? migration.length : next);
    assert.match(body, /SECURITY DEFINER/);
    assert.match(body, /public\.current_user_id\(\)/);
  }
  const event = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.record_entity_core_task_event"),
    migration.indexOf("CREATE OR REPLACE FUNCTION public.save_entity_core_task_checkpoint"),
  );
  const checkpoint = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.save_entity_core_task_checkpoint"),
    migration.indexOf("REVOKE ALL ON FUNCTION public.create_entity_core_task"),
  );
  for (const body of [event, checkpoint]) {
    assert.match(body, /p_expected_version/);
    assert.match(body, /FOR UPDATE/);
    assert.match(body, /p_idempotency_key/);
    assert.match(body, /v_task\.version <> p_expected_version/);
  }
  assert.match(migration, /entity_core_task_transition_allowed/);
  assert.match(migration, /event_sequence = v_event_sequence/);
});

test("canonical task history read RPCs enforce account ownership and bounded cursors", () => {
  const definitions = [
    ["list_entity_core_tasks", "public\.list_entity_core_tasks", "t\.user_id = v_user_id"],
    ["list_entity_core_task_events", "public\.list_entity_core_task_events", "e\.user_id = v_user_id"],
    ["list_entity_core_task_checkpoints", "public\.list_entity_core_task_checkpoints", "c\.user_id = v_user_id"],
  ];
  for (const [name, fn, ownerFilter] of definitions) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION " + fn);
    assert.ok(start >= 0, name + " must be defined");
    const next = migration.indexOf("CREATE OR REPLACE FUNCTION public.", start + 40);
    const body = migration.slice(start, next < 0 ? migration.length : next);
    assert.match(body, /SECURITY DEFINER/);
    assert.match(body, /public\.current_user_id\(\)/);
    assert.match(body, new RegExp(ownerFilter));
    assert.match(body, /LEAST\(GREATEST\(COALESCE\(p_limit/);
    assert.doesNotMatch(body, /device_token|lease_token|password|api_key/i);
  }
  assert.match(migration, /Both task pagination cursor fields must be provided together/);
  assert.match(migration, /ORDER BY t\.created_at DESC,t\.task_id DESC/);
  assert.match(migration, /e\.sequence > p_after_sequence/);
  assert.match(migration, /c\.sequence > p_after_sequence/);
});


test("task event and checkpoint history RPC owner checks qualify PL/pgSQL output-column names", () => {
  for (const [name, alias] of [
    ["list_entity_core_task_events", "t"],
    ["list_entity_core_task_checkpoints", "t"],
  ]) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    const next = migration.indexOf("CREATE OR REPLACE FUNCTION public.", start + 40);
    const body = migration.slice(start, next < 0 ? migration.length : next);
    assert.ok(
      body.includes(`FROM public.entity_core_tasks ${alias}
    WHERE ${alias}.task_id = p_task_id AND ${alias}.user_id = v_user_id`),
      name + " must qualify the ownership lookup columns",
    );
    assert.doesNotMatch(body, /WHERE task_id = p_task_id AND user_id = v_user_id/);
  }
});

test("canonical lifecycle rejects terminal resurrection and records ordered state transitions", () => {
  const transition = migration.slice(
    migration.indexOf("CREATE OR REPLACE FUNCTION public.entity_core_task_transition_allowed"),
    migration.indexOf("REVOKE ALL ON FUNCTION public.entity_core_task_json_is_safe"),
  );
  assert.match(transition, /ELSE false/);
  assert.doesNotMatch(transition, /WHEN '(?:completed|failed|cancelled|expired)'/);
  assert.match(migration, /event_sequence = event_sequence \+ 1/);
  assert.match(migration, /version = version \+ 1/);
});

test("safe payload guards reject credentials, privileged operation fields and unsafe objectives", () => {
  assert.match(migration, /entity_core_task_text_is_secret_free/);
  assert.match(migration, /WHEN 'string' THEN RETURN public\.entity_core_task_text_is_secret_free/);
  assert.match(migration, /'password','secret','secrets','api_key','apikey','access_token'/);
  assert.match(migration, /'shell','command','cmd','run_command'/);
  assert.match(migration, /entity_core_task_objective_is_safe/);
  assert.match(migration, /entity_core_tasks_summary_check CHECK/);
  assert.match(migration, /entity_core_task_events_summary_check CHECK/);
  assert.match(migration, /NOT public\.entity_core_task_text_is_secret_free\(p_summary\)/);
  assert.ok(migration.includes("paper[[:space:]_-]+trad(e|ing)"));
  assert.ok(migration.includes("live[[:space:]_-]+trad(e|ing)"));
  assert.ok(migration.includes("client_task_id is the stable browser task identity."));
  assert.ok(migration.includes("p_event_type = 'task_created'"));
});

test("Agent OS and Android queue rows link to the canonical parent within the same account", () => {
  assert.match(migration, /ALTER TABLE public\.agent_os_job_queue[\s\S]*?ADD COLUMN IF NOT EXISTS entity_core_task_id uuid/);
  assert.match(migration, /ALTER TABLE public\.device_runner_tasks[\s\S]*?ADD COLUMN IF NOT EXISTS entity_core_task_id uuid/);
  assert.match(migration, /FOREIGN KEY \(user_id, entity_core_task_id\)[\s\S]*?REFERENCES public\.entity_core_tasks\(user_id, task_id\)/);
  assert.match(migration, /CREATE TRIGGER agent_os_job_queue_entity_core_link_trigger/);
  assert.match(migration, /CREATE TRIGGER device_runner_task_entity_core_link_trigger/);
  assert.match(migration, /NEW\.user_id/);
  assert.match(migration, /NEW\.idempotency_key/);
  assert.match(migration, /FOREIGN KEY \(user_id, entity_core_task_id\)/);
  assert.doesNotMatch(migration, /GRANT INSERT \(entity_core_task_id\) ON TABLE public\.agent_os_job_queue TO authenticated/);
});

test("cloud and Android queue linkers seed the canonical event log at sequence one", () => {
  for (const [name, nextName] of [
    ["link_agent_os_job_to_entity_core_task", "link_device_runner_task_to_entity_core_task"],
    ["link_device_runner_task_to_entity_core_task", "mirror_agent_os_job_event_to_entity_core"],
  ]) {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public." + name);
    const end = migration.indexOf("CREATE OR REPLACE FUNCTION public." + nextName, start + 40);
    const body = migration.slice(start, end < 0 ? migration.length : end);
    assert.match(body, /v_created := v_task_id IS NOT NULL/);
    assert.match(body, /IF v_created THEN[\s\S]*?INSERT INTO public\.entity_core_task_events/);
    assert.match(body, /NEW\.idempotency_key,'task_created'/);
    assert.match(body, /v_task_id,NEW\.user_id,1,/);
    assert.match(body, /NULL,'queued'/);
  }
});

test("Android queue tasks with explicit browser links fail closed when the canonical parent is missing", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.link_device_runner_task_to_entity_core_task");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core", start);
  const body = migration.slice(start, end);
  assert.match(body, /IF NEW\.entity_task_id IS NOT NULL THEN[\s\S]*?IF v_task_id IS NULL THEN[\s\S]*?The referenced Entity Core task must exist/);
  assert.match(body, /IF NEW\.entity_task_id IS NOT NULL THEN[\s\S]*?NEW\.entity_core_task_id := v_task_id/);
});

test("queue status events and Android checkpoints mirror into the canonical ledger", () => {
  for (const trigger of [
    "agent_os_job_events_entity_core_mirror_trigger",
    "device_runner_events_entity_core_mirror_trigger",
    "device_runner_checkpoints_entity_core_mirror_trigger",
  ]) assert.ok(migration.includes(trigger), trigger + " must be installed");
  assert.match(migration, /mirror_agent_os_job_event_to_entity_core/);
  assert.match(migration, /mirror_device_runner_event_to_entity_core/);
  assert.match(migration, /mirror_device_runner_checkpoint_to_entity_core/);
  assert.match(migration, /v_previous_status/);
  assert.match(migration, /checkpoint_saved/);
  assert.match(migration, /sourceSequence/);
});

test("new migration adds a task ledger but does not activate a worker, scheduler or production execution", () => {
  assert.doesNotMatch(migration, /CREATE EXTENSION[^;]*pg_cron/i);
  assert.doesNotMatch(migration, /cron\.schedule/i);
  assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.(?:run|start)_entity_core_task_worker/i);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.(?:claim|lease)_entity_core_task/i);
  assert.match(migration, /-- Existing browser, Agent OS and Android execution records remain intact/);
  assert.match(migration, /COMMIT;/);
});


test("Entity Core model evidence migration adds explicit complexity without guessing historical tasks", () => {
  assert.match(evidenceMigration, /ADD COLUMN IF NOT EXISTS complexity text NOT NULL DEFAULT 'unclassified'/);
  assert.match(evidenceMigration, /CHECK \(complexity IN \('routine','standard','complex','unclassified'\)\)/);
  assert.match(evidenceMigration, /p_complexity text DEFAULT 'unclassified'/);
  assert.match(evidenceMigration, /v_task\.complexity <> p_complexity/);
  assert.match(evidenceMigration, /t\.objective,t\.complexity,t\.status/);
  assert.match(evidenceMigration, /'complexity', v_task\.complexity/);
});

test("Entity Core task evidence read RPC is account-scoped and does not grant direct table access", () => {
  const start = evidenceMigration.indexOf("CREATE OR REPLACE FUNCTION public.get_entity_core_task");
  const end = evidenceMigration.indexOf("$function$;", start) + "$function$;".length;
  const body = evidenceMigration.slice(start, end);
  assert.match(body, /SECURITY DEFINER/);
  assert.match(body, /public\.current_user_id\(\)/);
  assert.match(body, /WHERE t\.task_id = p_task_id AND t\.user_id = v_user_id/);
  assert.match(evidenceMigration, /REVOKE ALL ON FUNCTION public\.get_entity_core_task\(uuid\)[\s\S]*?FROM PUBLIC, anonymous/);
  assert.match(evidenceMigration, /GRANT EXECUTE ON FUNCTION public\.get_entity_core_task\(uuid\)[\s\S]*?TO authenticated/);
  assert.doesNotMatch(evidenceMigration, /GRANT INSERT|GRANT UPDATE|CREATE POLICY/);
  assert.match(evidenceMigration, /DROP FUNCTION public\.create_entity_core_task\(text,text,text,text,text,text,jsonb,jsonb,uuid,text\)/);
});
