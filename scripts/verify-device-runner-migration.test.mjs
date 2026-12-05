import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(new URL('../db/migrations/0016_device_runner_protocol.sql', import.meta.url), 'utf8');
const ledgerMigration = await readFile(new URL('../db/migrations/0017_entity_core_canonical_task_ledger.sql', import.meta.url), 'utf8');
const taskContract = await readFile(new URL('../src/device-runner-task-contract.mjs', import.meta.url), 'utf8');
const entityCoreHome = await readFile(new URL('../src/entity-core-home.tsx', import.meta.url), 'utf8');

test('device runner protocol creates owner-bound tables and bounded task types', () => {
  for (const part of [
    'CREATE TABLE IF NOT EXISTS public.device_runner_devices',
    'CREATE TABLE IF NOT EXISTS public.device_runner_tasks',
    'CREATE TABLE IF NOT EXISTS public.device_runner_events',
    'CREATE TABLE IF NOT EXISTS public.device_runner_checkpoints',
    'REFERENCES neon_auth."user"(id) ON DELETE CASCADE',
    'FOREIGN KEY (user_id, device_id)',
    'FOREIGN KEY (user_id, task_id)',
    "'research','repository_inspection','code_review','document_processing','data_processing','patch_proposal'",
    'entity_conversation_id',
    'entity_task_id',
    'UNIQUE (user_id, idempotency_key)',
    'FOR UPDATE SKIP LOCKED',
    "interval '5 minutes'",
    "interval '24 hours'",
  ]) assert.ok(migration.includes(part), 'migration must include ' + part);
});

test('account-facing read RPCs are owner-scoped and omit device/lease secrets', () => {
  const deviceList = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.list_device_runner_devices'), migration.indexOf('CREATE OR REPLACE FUNCTION public.list_device_runner_tasks'));
  const taskList = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.list_device_runner_tasks'), migration.indexOf('CREATE OR REPLACE FUNCTION public.get_device_runner_task'));
  const taskDetail = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.get_device_runner_task'), migration.indexOf('REVOKE ALL ON FUNCTION'));
  for (const source of [deviceList, taskList, taskDetail]) {
    assert.match(source, /SECURITY DEFINER/);
    assert.match(source, /public\.current_user_id\(\)/);
    assert.doesNotMatch(source, /device_token_hash|lease_token|lease_expires_at/);
  }
  assert.match(deviceList, /WHERE d\.user_id=v_user_id/);
  assert.match(taskList, /WHERE t\.user_id=v_user_id/);
  assert.match(taskDetail, /WHERE t\.task_id=p_task_id AND t\.user_id=v_user_id/);
  assert.match(taskDetail, /input_json/);
  assert.match(taskDetail, /result_json/);
});

test('worker lifecycle RPCs all require device possession and old tokenless overloads are removed', () => {
  for (const part of [
    'public.claim_device_runner_task(uuid,text)',
    'public.start_device_runner_task(uuid,uuid,uuid,text)',
    'public.checkpoint_device_runner_task(uuid,uuid,uuid,text,integer,integer,text,jsonb)',
    'public.complete_device_runner_task(uuid,uuid,uuid,text,jsonb)',
    'public.release_device_runner_task(uuid,uuid,uuid,text,text)',
    'DROP FUNCTION IF EXISTS public.claim_device_runner_task(uuid)',
    'DROP FUNCTION IF EXISTS public.start_device_runner_task(uuid,uuid,uuid)',
    'device_runner_device_token_valid(p_device_id,v_user_id,p_device_token)',
    'pg_catalog.sha256(pg_catalog.convert_to(v_device_token,',
  ]) assert.ok(migration.includes(part), 'migration must include ' + part);
});

test('devices and tasks have no direct authenticated SELECT grant', () => {
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE[\s\S]*?FROM PUBLIC, anonymous, authenticated/);
  assert.match(migration, /GRANT SELECT ON TABLE public\.device_runner_events, public\.device_runner_checkpoints TO authenticated/);
  assert.doesNotMatch(migration, /GRANT SELECT ON TABLE[^;]*device_runner_devices[^;]*TO authenticated/);
  assert.doesNotMatch(migration, /GRANT SELECT ON TABLE[^;]*device_runner_tasks[^;]*TO authenticated/);
  assert.match(migration, /FOR SELECT TO authenticated USING \(\(SELECT public\.current_user_id\(\)\)=user_id\)/);
});

test('task listing uses bounded keyset pagination and owner filtering', () => {
  assert.match(migration, /LEAST\(GREATEST\(COALESCE\(p_limit,50\),1\),100\)/);
  assert.match(migration, /\(t\.created_at,t\.task_id\)<\(p_before_created_at,p_before_task_id\)/);
  assert.match(migration, /Both pagination cursor fields must be provided together/);
  assert.match(migration, /WHERE t\.task_id=p_task_id AND t\.user_id=v_user_id/);
});

test('enqueue records explicit approval and optional Entity Core linkage', () => {
  assert.match(migration, /approved_by_user_id,approved_at,entity_conversation_id,entity_task_id/);
  assert.ok(migration.includes('p_task_type IS NULL'));
  assert.match(migration, /v_user_id,now\(\),p_entity_conversation_id,p_entity_task_id/);
  assert.match(migration, /paper\[\[:space:\]\]\+trade/);
  assert.match(migration, /repository_write/);
  assert.match(migration, /'deploy','deployment','merge','commit','trade','trading','order','broker'/);
});

test('Android companion can explicitly attach work to an existing account-owned Entity Core task', () => {
  assert.match(entityCoreHome, /listCanonicalEntityCoreTasks/);
  assert.ok(entityCoreHome.includes("Attach to existing Entity Core task (optional)"));
  assert.ok(entityCoreHome.includes("normalizeEntityCoreTaskLink(selectedEntityTask)"));
  assert.ok(entityCoreHome.includes("entityTaskId: taskLink?.entityTaskId"));
  assert.ok(entityCoreHome.includes("entityConversationId: taskLink?.entityConversationId"));
  assert.match(entityCoreHome, /darkfinmo:account-signed-in/);
  assert.match(entityCoreHome, /darkfinmo:account-signed-out/);
  assert.match(taskContract, /entityTaskId: clientTaskId/);
  assert.match(taskContract, /canonicalTaskId/);
  assert.match(taskContract, /conversationId/);
  const linkHelper = taskContract.slice(
    taskContract.indexOf('export function normalizeEntityCoreTaskLink'),
    taskContract.indexOf('export function normalizeDeviceRunnerResult'),
  );
  assert.doesNotMatch(linkHelper, /accountId|attachments/);
  const linkTrigger = ledgerMigration.slice(
    ledgerMigration.indexOf('CREATE OR REPLACE FUNCTION public.link_device_runner_task_to_entity_core_task'),
    ledgerMigration.indexOf('CREATE OR REPLACE FUNCTION public.mirror_agent_os_job_event_to_entity_core'),
  );
  assert.ok(linkTrigger.includes("user_id = NEW.user_id"));
  assert.ok(linkTrigger.includes("client_task_id = NEW.entity_task_id"));
  assert.ok(linkTrigger.includes("NEW.entity_core_task_id := v_task_id"));
});
