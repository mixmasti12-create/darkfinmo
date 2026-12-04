import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [connections, navigation, main, html, store, migration] = await Promise.all([
  read('./src/connections.tsx'),
  read('./src/navigation.tsx'),
  read('./src/main.tsx'),
  read('./index.html'),
  read('./src/workspace-store.ts'),
  read('./db/migrations/0012_user_connector_registry.sql'),
]);

test('Connections workspace is a first-class lazy-loaded navigation destination', () => {
  assert.match(navigation, /"connections"/);
  assert.match(navigation, /label: "Connections"/);
  assert.match(main, /import\("\.\/connections"\)/);
  assert.match(main, /page="connections" label="Connections"/);
  assert.match(main, /#connectionsMount/);
  assert.match(html, /id="page-connections"/);
  assert.match(html, /id="connectionsMount"/);
});

test('Connections page obtains the active session JWT in memory and calls the protected server route', () => {
  assert.match(connections, /neonClient\.auth\.getSession\(\)/);
  assert.match(connections, /session\.data\?\.session\?\.token/);
  assert.match(connections, /fetch\("\/api\/v1\/connectors\/status"/);
  assert.match(connections, /authorization: "Bearer " \+ accessToken/);
  assert.match(connections, /cache: "no-store"/);
  assert.doesNotMatch(connections, /localStorage|indexedDB|sessionStorage/);
  assert.doesNotMatch(connections, /console\.(?:log|debug|info|error).*token/i);
});

test('GitHub and Render connector actions fail closed until server readiness and account verification are confirmed', () => {
  assert.match(connections, /const \[githubOAuthAvailable, setGithubOAuthAvailable\] = useState\(false\)/);
  assert.match(connections, /const \[renderConnectorAvailable, setRenderConnectorAvailable\] = useState\(false\)/);
  assert.match(connections, /setGithubOAuthAvailable\(status\.githubOAuthAvailable === true\)/);
  assert.match(connections, /setRenderConnectorAvailable\(status\.renderConnectorAvailable === true\)/);
  assert.match(connections, /disabled=\{!githubOAuthAvailable \|\| serverAuth !== "verified" \|\| connectingGithub\}/);
  assert.match(connections, /disabled=\{!renderConnectorAvailable \|\| serverAuth !== "verified"/);
  assert.match(connections, /GitHub tokens stay on the server/);
  assert.match(connections, /never placed in chat or browser storage/);
  assert.match(connections, /Use a custom Render API key scoped to this workspace/);
  assert.match(connections, /deploy\/restart disabled/);
});

test('Connection registry and audit readers pin each request to the active account', () => {
  for (const name of ['listUserConnectorLinks', 'listUserConnectorAuditEvents']) {
    const start = store.indexOf('export async function ' + name);
    const end = store.indexOf('\n}\n', start);
    const source = store.slice(start, end);
    assert.match(source, /authenticatedClient\(\)/);
    assert.match(source, /readAuthenticatedUserId\(client\)/);
    assert.equal((source.match(/assertAuthenticatedUserId\(client, userId\)/g) ?? []).length, 2);
    assert.match(source, /row\.user_id !== userId/);
  }
  assert.match(connections, /listUserConnectorLinks\(\)/);
  assert.match(connections, /listUserConnectorAuditEvents\(30\)/);
  assert.match(connections, /darkfinmo:account-signed-out/);
  assert.match(connections, /setLinks\(\[\]\)/);
  assert.match(connections, /setEvents\(\[\]\)/);
});

test('Connector registry and audit rows are client-readable only through owner RLS', () => {
  assert.match(migration, /ALTER TABLE public\.user_connector_links ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /GRANT SELECT ON TABLE public\.user_connector_links TO authenticated/);
  assert.match(migration, /CREATE POLICY user_connector_links_owner_select/);
  assert.match(migration, /ALTER TABLE public\.user_connector_audit_events ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /GRANT SELECT ON TABLE public\.user_connector_audit_events TO authenticated/);
  assert.match(migration, /CREATE POLICY user_connector_audit_owner_select/);
  assert.doesNotMatch(migration, /CREATE POLICY user_connector_links_owner_(?:insert|update|delete)/);
  assert.doesNotMatch(migration, /CREATE POLICY user_connector_audit_owner_(?:insert|update|delete)/);
  assert.doesNotMatch(migration, /GRANT[^;]*(?:INSERT|UPDATE|DELETE)[^;]*user_connector_(?:links|audit_events)/i);
  assert.doesNotMatch(migration, /^\s*(?:token|secret|credential|private_key|authorization)[a-z0-9_]*\s+/im);
});

test('Account export includes connection metadata and audit history, but no secret table', () => {
  assert.match(store, /table: "user_connector_links"/);
  assert.match(store, /table: "user_connector_audit_events"/);
  assert.doesNotMatch(store, /table: "user_connector_secrets"/);
});
