import assert from 'node:assert/strict';
import { generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import test from 'node:test';
import { createGithubAppReadOnlyAdapter } from './github-app-adapter.mjs';

const appId = '12345';
const installationId = 98765;
const repository = { id: 45678, owner: 'acme', name: 'ledger-app', fullName: 'acme/ledger-app' };
const userId = 'user-123';
const now = () => Date.parse('2026-12-03T12:00:00.000Z');
const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKey = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const publicKey = pair.publicKey;
const permissions = { contents: 'read', pull_requests: 'read', checks: 'read', metadata: 'read' };
const tokenResponse = (overrides = {}) => ({
  token: 'ghs-read-only-installation-token',
  expires_at: new Date(now() + 55 * 60_000).toISOString(),
  permissions,
  repositories: [{ id: repository.id, full_name: repository.fullName }],
  ...overrides,
});
function decodeJwt(value) {
  const [header, payload, signature] = value.split('.');
  return {
    header: JSON.parse(Buffer.from(header, 'base64url').toString('utf8')),
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    signature: Buffer.from(signature, 'base64url'),
    signed: Buffer.from(header + '.' + payload, 'ascii'),
  };
}
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
function makeFetch({ token = tokenResponse(), routes = {}, onTokenRequest } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/access_tokens')) {
      const body = JSON.parse(init.body);
      onTokenRequest?.({ url: String(url), init, body });
      return jsonResponse(token);
    }
    const route = routes[String(url)];
    if (route instanceof Response) return route;
    if (route !== undefined) return jsonResponse(route);
    return jsonResponse({ message: 'not found' }, 404);
  };
  return { fetchImpl, calls };
}
function adapter(fetchImpl) {
  return createGithubAppReadOnlyAdapter({ appId, privateKey, fetchImpl, now });
}
async function readerFor(api, assertRepositoryGrant = async () => {}) {
  return api.createRepositoryReader({ userId, installationId, repository, assertRepositoryGrant });
}

test('GitHub App adapter creates a short-lived RS256 app JWT and requests one-repository read-only scope', async () => {
  let inspected;
  const { fetchImpl } = makeFetch({
    routes: { 'https://api.github.com/repos/acme/ledger-app': { id: repository.id, full_name: repository.fullName } },
    onTokenRequest: (value) => { inspected = value; },
  });
  const api = adapter(fetchImpl);
  const reader = await readerFor(api);
  await reader.getRepository();
  assert.equal(inspected.url, 'https://api.github.com/app/installations/' + installationId + '/access_tokens');
  assert.deepEqual(inspected.body, { repository_ids: [repository.id], permissions });
  assert.equal(inspected.init.method, 'POST');
  assert.equal(inspected.init.redirect, 'error');
  const jwt = decodeJwt(inspected.init.headers.authorization.replace(/^Bearer /, ''));
  assert.deepEqual(jwt.header, { alg: 'RS256', typ: 'JWT' });
  assert.equal(jwt.payload.iss, appId);
  assert.ok(jwt.payload.exp - jwt.payload.iat <= 8 * 60);
  assert.equal(cryptoVerify('RSA-SHA256', jwt.signed, publicKey, jwt.signature), true);
});

test('Persistent user and selected-repository grant is checked before provider access', async () => {
  const { fetchImpl, calls } = makeFetch();
  const api = adapter(fetchImpl);
  await assert.rejects(
    readerFor(api, async (grant) => {
      assert.deepEqual(grant, {
        userId,
        installationId,
        repositoryId: repository.id,
        repositoryFullName: repository.fullName,
      });
      throw new Error('not owned');
    }),
    (error) => error.code === 'github_connector_repository_not_granted' && error.statusCode === 403,
  );
  assert.equal(calls.length, 0);
});

test('Repository reader exposes bounded metadata, branches, pull requests and check runs', async () => {
  const routes = {
    'https://api.github.com/repos/acme/ledger-app': {
      id: repository.id, full_name: repository.fullName, private: true, visibility: 'private',
      default_branch: 'main', description: 'Ledger system', language: 'TypeScript',
      updated_at: '2026-12-02T11:00:00Z', html_url: 'https://github.com/acme/ledger-app',
    },
    'https://api.github.com/repos/acme/ledger-app/branches?per_page=20': [
      { name: 'main', commit: { sha: 'a'.repeat(40) }, protected: true },
    ],
    'https://api.github.com/repos/acme/ledger-app/pulls?state=open&per_page=30': [
      { number: 7, title: 'Improve evidence handling', state: 'open', draft: false,
        user: { login: 'reviewer' }, head: { sha: 'b'.repeat(40) }, base: { ref: 'main' },
        created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-02T12:00:00Z', html_url: 'https://github.com/acme/ledger-app/pull/7' },
    ],
    ['https://api.github.com/repos/acme/ledger-app/commits/' + 'a'.repeat(40) + '/check-runs?per_page=50']: {
      check_runs: [{ name: 'CI', status: 'completed', conclusion: 'success',
        started_at: '2026-12-02T12:00:00Z', completed_at: '2026-12-02T12:01:00Z',
        html_url: 'https://github.com/acme/ledger-app/runs/10' }],
    },
  };
  const { fetchImpl, calls } = makeFetch({ routes });
  const reader = await readerFor(adapter(fetchImpl));
  assert.deepEqual(await reader.getRepository(), {
    id: repository.id, fullName: repository.fullName, private: true, visibility: 'private',
    defaultBranch: 'main', description: 'Ledger system', language: 'TypeScript',
    updatedAt: '2026-12-02T11:00:00Z', url: 'https://github.com/acme/ledger-app',
  });
  assert.deepEqual(await reader.listBranches({ perPage: 20 }), [
    { name: 'main', sha: 'a'.repeat(40), protected: true },
  ]);
  assert.equal((await reader.listPullRequests())[0].number, 7);
  assert.equal((await reader.listCheckRuns({ ref: 'a'.repeat(40) }))[0].conclusion, 'success');
  assert.equal(calls.filter((call) => call.url.endsWith('/access_tokens')).length, 1,
    'the short-lived token should be reused only inside this repository reader');
  assert.ok(calls.slice(1).every((call) => call.init.headers.authorization === 'Bearer ghs-read-only-installation-token'));
});

test('Repository content is decoded as bounded strict UTF-8 text only', async () => {
  const path = 'src/index.ts';
  const content = 'export const answer = 42;\n';
  const routes = {
    'https://api.github.com/repos/acme/ledger-app/contents/src/index.ts?ref=main': {
      type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64'),
      path, sha: 'c'.repeat(40), size: Buffer.byteLength(content), html_url: 'https://github.com/acme/ledger-app/blob/main/src/index.ts',
    },
  };
  const { fetchImpl } = makeFetch({ routes });
  const reader = await readerFor(adapter(fetchImpl));
  assert.deepEqual(await reader.getFile({ path, ref: 'main' }), {
    path, sha: 'c'.repeat(40), size: Buffer.byteLength(content), content,
    url: 'https://github.com/acme/ledger-app/blob/main/src/index.ts',
  });
});

test('Repository path traversal, invalid refs and oversized files are rejected', async () => {
  const { fetchImpl, calls } = makeFetch({ routes: {
    'https://api.github.com/repos/acme/ledger-app/contents/large.txt?ref=main': {
      type: 'file', encoding: 'base64', content: Buffer.from('too big').toString('base64'), size: 262145,
    },
  } });
  const reader = await readerFor(adapter(fetchImpl));
  await assert.rejects(reader.getFile({ path: '../secrets.txt', ref: 'main' }), /invalid segment/i);
  await assert.rejects(reader.getFile({ path: 'large.txt', ref: 'main' }),
    (error) => error.code === 'github_connector_file_too_large' && error.statusCode === 413);
  await assert.rejects(reader.listCheckRuns({ ref: 'main' }), /full commit SHA/i);
  assert.equal(calls.filter((call) => call.url.includes('/contents/')).length, 1,
    'invalid paths are rejected before any provider request');
});

test('Token permission escalation and repository scope mismatch fail closed', async () => {
  const elevated = { ...permissions, contents: 'write' };
  const elevatedReader = await readerFor(adapter(makeFetch({ token: tokenResponse({ permissions: elevated }) }).fetchImpl));
  await assert.rejects(elevatedReader.getRepository(),
    (error) => error.code === 'github_connector_permission_escalation');

  const wrongScope = tokenResponse({ repositories: [{ id: 90001, full_name: 'acme/other-repo' }] });
  const scopeReader = await readerFor(adapter(makeFetch({ token: wrongScope }).fetchImpl));
  await assert.rejects(scopeReader.getRepository(),
    (error) => error.code === 'github_connector_repository_scope_mismatch');
});

test('Repository identity mismatch and missing persisted grant store are rejected', async () => {
  const badIdentity = makeFetch({ routes: {
    'https://api.github.com/repos/acme/ledger-app': { id: 99999, full_name: 'acme/other-repo' },
  } });
  const reader = await readerFor(adapter(badIdentity.fetchImpl));
  await assert.rejects(reader.getRepository(),
    (error) => error.code === 'github_connector_repository_identity_mismatch');

  await assert.rejects(
    adapter(makeFetch().fetchImpl).createRepositoryReader({ userId, installationId, repository }),
    (error) => error.code === 'github_connector_grant_store_unavailable' && error.statusCode === 503,
  );
});

test('Invalid credentials or missing app configuration never fall back to public access', () => {
  assert.throws(() => createGithubAppReadOnlyAdapter({ appId, privateKey: '' }),
    (error) => error.code === 'github_connector_not_configured');
  assert.throws(() => createGithubAppReadOnlyAdapter({ appId, privateKey: 'not a private key' }),
    (error) => error.code === 'github_connector_not_configured');
  assert.throws(() => createGithubAppReadOnlyAdapter({ appId: 'not-numeric', privateKey }),
    (error) => error.code === 'github_connector_not_configured');
});
