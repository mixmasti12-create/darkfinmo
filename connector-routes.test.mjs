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
