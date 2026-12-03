import assert from 'node:assert/strict';
import test from 'node:test';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDarkFinmoServer } from './server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
let server;
let baseUrl;

test.before(async () => {
  server = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    connectorSessionVerifier: async (token) => {
      if (token === 'outage-test-session') {
        const error = new Error('key service unavailable');
        error.statusCode = 503;
        throw error;
      }
      if (token !== 'valid-test-session') throw new Error('invalid session');
      return { userId: 'private-user-id', expiresAt: 1796300000 };
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

test.after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('GitHub OAuth start requires an authenticated DarkFinMo session and remains unavailable without server configuration', async () => {
  const unauthorized = await fetch(baseUrl + '/api/v1/connectors/github/oauth/start', { method: 'POST' });
  assert.equal(unauthorized.status, 401);
  const response = await fetch(baseUrl + '/api/v1/connectors/github/oauth/start', {
    method: 'POST',
    headers: { authorization: 'Bearer valid-test-session', 'content-type': 'application/json' },
    body: '{}',
  });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, 'github_connector_not_configured');
});

test('GitHub OAuth route binds start to same origin and clears signed callback cookie on return', async (t) => {
  const userId = '123e4567-e89b-42d3-a456-426614174000';
  const calls = [];
  const oauth = {
    async start(input) {
      assert.equal(input.userId, userId);
      return {
        authorizationUrl: 'https://github.com/login/oauth/authorize?client_id=app&state=state',
        setCookie: '__Host-darkfinmo-github-oauth=signed.value; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax',
      };
    },
    async complete(input) {
      calls.push(input);
      assert.equal(input.state, 'state');
      assert.equal(input.code, 'code');
      assert.match(input.cookieHeader, /__Host-darkfinmo-github-oauth=/);
      return { connected: true };
    },
    clearCookieHeader() {
      return '__Host-darkfinmo-github-oauth=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
    },
    redirectUrl(status) {
      return 'https://darkfinmo.example/?connector=github&status=' + status;
    },
  };
  const server = createDarkFinmoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    connectorSessionVerifier: async (token) => token === 'valid-test-session'
      ? { userId, expiresAt: 1796300000 }
      : null,
    connectorStore: {
      async getConnectorLink() {
        return { connection_state: 'connected_read_only', provider_label: 'acme-user' };
      },
    },
    githubOAuthService: oauth,
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    if (server.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  const origin = 'https://darkfinmo.example';
  const url = 'http://127.0.0.1:' + server.address().port;
  const denied = await fetch(url + '/api/v1/connectors/github/oauth/start', {
    method: 'POST',
    headers: { authorization: 'Bearer valid-test-session', origin: 'https://attacker.example' },
    body: '{}',
  });
  assert.equal(denied.status, 403);

  const started = await fetch(url + '/api/v1/connectors/github/oauth/start', {
    method: 'POST',
    headers: { authorization: 'Bearer valid-test-session', origin, 'content-type': 'application/json' },
    body: '{}',
  });
  const startBody = await started.json();
  assert.equal(started.status, 200);
  assert.equal(startBody.authorizationUrl.startsWith('https://github.com/login/oauth/authorize'), true);
  const setCookie = started.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);

  const callback = await fetch(url + '/api/v1/connectors/github/oauth/callback?state=state&code=code', {
    headers: { cookie: setCookie.split(';')[0] },
    redirect: 'manual',
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), 'https://darkfinmo.example/?connector=github&status=connected');
  assert.match(callback.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(calls.length, 1);
});

test('GitHub OAuth availability remains false until connector secret and state tables are ready', async (t) => {
  const userId = '123e4567-e89b-42d3-a456-426614174000';
  const server = createDarkFinMoServer({
    htmlPath: join(HERE, 'test-fixtures', 'index.html'),
    connectorSessionVerifier: async () => ({ userId, expiresAt: 1796300000 }),
    connectorStore: {
      async getConnectorReadiness() {
        return { ready: false, connector_links: true, audit_events: true, encrypted_secrets: true, oauth_states: false, repository_grants: true };
      },
      async getConnectorLink() {
        return { connection_state: 'connected_read_only', provider_label: 'stale-link' };
      },
    },
    githubOAuthService: {
      redirectUrl(status) { return 'https://darkfinmo.example/?connector=github&status=' + status; },
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    if (server.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/connectors/status', {
    headers: { authorization: 'Bearer verified-user-session' },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.connectorStorageReady, false);
  assert.equal(body.githubOAuthAvailable, false);
  assert.equal(body.connectors.github.state, 'not_configured');
  assert.equal(body.connectors.github.access, 'none');
});

test('connector status requires a bearer session before disclosing connector state', async () => {
  const response = await fetch(baseUrl + '/api/v1/connectors/status');
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.error, 'unauthorized');
});

test('connector status rejects invalid or expired session tokens', async () => {
  const response = await fetch(baseUrl + '/api/v1/connectors/status', {
    headers: { authorization: 'Bearer invalid-test-session' },
  });
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body.error, 'unauthorized');
});

test('connector status reports truthful not-configured states after account verification', async () => {
  const response = await fetch(baseUrl + '/api/v1/connectors/status', {
    headers: { authorization: 'Bearer valid-test-session' },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.authentication, 'verified');
  assert.equal(body.connectors.github.state, 'not_configured');
  assert.equal(body.connectors.render.state, 'not_configured');
  assert.equal(body.writeOperationsEnabled, false);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(JSON.stringify(body).includes('private-user-id'), false);
});

test('connector status rejects non-bearer authorization schemes', async () => {
  const response = await fetch(baseUrl + '/api/v1/connectors/status', {
    headers: { authorization: 'Basic valid-test-session' },
  });
  assert.equal(response.status, 401);
});

test('connector status marks a Neon key-service outage as retryable', async () => {
  const response = await fetch(baseUrl + '/api/v1/connectors/status', {
    headers: { authorization: 'Bearer outage-test-session' },
  });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.error, 'auth_provider_unavailable');
});
