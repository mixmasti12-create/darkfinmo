import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(new URL('../db/migrations/0012_user_connector_registry.sql', import.meta.url), 'utf8');
const store = await readFile(new URL('../src/workspace-store.ts', import.meta.url), 'utf8');

test('connector metadata belongs to one authenticated account and stores only non-secret identifiers', () => {
  for (const fragment of [
    'CREATE TABLE IF NOT EXISTS public.user_connector_links',
    'user_id uuid NOT NULL DEFAULT public.current_user_id()',
    'REFERENCES neon_auth."user"(id) ON DELETE CASCADE',
    "connector_id IN ('github', 'render')",
    "connection_state IN (",
    'selected_resources jsonb NOT NULL',
    'permission_summary jsonb NOT NULL',
    'ENABLE ROW LEVEL SECURITY',
    'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_links TO authenticated',
    'USING ((SELECT public.current_user_id()) = user_id)',
    'WITH CHECK ((SELECT public.current_user_id()) = user_id)',
    'CREATE UNIQUE INDEX IF NOT EXISTS user_connector_links_owner_provider_unique',
    'CREATE TABLE IF NOT EXISTS public.user_connector_audit_events',
    'GRANT SELECT, INSERT ON TABLE public.user_connector_audit_events TO authenticated',
    'CREATE POLICY user_connector_audit_owner_select',
    'CREATE POLICY user_connector_audit_owner_insert',
  ]) assert.ok(migration.includes(fragment), 'migration must include ' + fragment);

  assert.equal((migration.match(/CREATE POLICY user_connector_links_owner_/g) ?? []).length, 4);
  assert.equal((migration.match(/CREATE POLICY user_connector_audit_owner_/g) ?? []).length, 2);
  assert.match(migration, /ON public\.user_connector_audit_events FOR INSERT TO authenticated\s+WITH CHECK/);
  assert.doesNotMatch(migration, /CREATE POLICY user_connector_audit_owner_(?:update|delete)/);
  assert.doesNotMatch(migration, /GRANT[^;]*UPDATE[^;]*user_connector_audit_events/i);
  assert.doesNotMatch(migration, /GRANT[^;]*DELETE[^;]*user_connector_audit_events/i);
  assert.doesNotMatch(migration, /^\s*(?:token|secret|credential|private_key|authorization)[a-z0-9_]*\s+/im);
});

test('connector metadata migration is additive and safe to reapply', () => {
  assert.equal((migration.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length, 2);
  assert.equal((migration.match(/CREATE INDEX IF NOT EXISTS/g) ?? []).length, 2);
  assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE public\.(?!user_connector)/i);
});

test('connector registry readers use the signed-in user session and verify owner identity around each request', () => {
  assert.match(store, /export async function listUserConnectorLinks/);
  assert.match(store, /export async function listUserConnectorAuditEvents/);
  for (const name of ['listUserConnectorLinks', 'listUserConnectorAuditEvents']) {
    const start = store.indexOf('export async function ' + name);
    const end = store.indexOf('\n}\n', start);
    const source = store.slice(start, end);
    assert.match(source, /authenticatedClient\(\)/);
    assert.match(source, /readAuthenticatedUserId\(client\)/);
    assert.equal((source.match(/assertAuthenticatedUserId\(client, userId\)/g) ?? []).length, 2);
    assert.match(source, /row\.user_id !== userId/);
  }
  assert.match(store, /table: "user_connector_links"/);
  assert.match(store, /table: "user_connector_audit_events"/);
  assert.doesNotMatch(store, /table: "user_connector_secrets"/);
});
