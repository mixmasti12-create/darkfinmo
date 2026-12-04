import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createConnectorSecretVault } from './connector-security.mjs';
import { createGithubAppOAuthService } from './github-app-oauth.mjs';

const userId = '123e4567-e89b-42d3-a456-426614174000';
const githubUserId = 24680;
const now = () => Date.parse('2026-12-03T12:00:00.000Z');
const stateSigningKey = Buffer.alloc(32, 7);
const vault = createConnectorSecretVault({
  key: Buffer.alloc(32, 9),
  keyVersion: 'v1',
  now: () => new Date(now()),
});
const callbackUrl = 'https://darkfinmo.example/api/v1/connectors/github/oauth/callback';
const publicAppUrl = 'https://darkfinmo.example/';

function makeStore() {
  const states = new Map();
  const secrets = new Map();
  const links = new Map();
  const grants = [];
  const audits = [];
  const refreshTails = new Map();
  const scopedStore = {
    async getEncryptedSecret(input) { return secrets.get(input.resourceId) ?? null; },
    async putEncryptedSecret(input) {
      secrets.set(input.resourceId, { encrypted_record: input.encryptedRecord, expires_at: input.expiresAt });
      return { id: 'secret-1' };
    },
    async appendAuditEvent(input) { audits.push(input); return { id: 'audit-' + audits.length }; },
  };
  return {
    states, secrets, links, grants, audits,
    async createOAuthState(record) {
      states.set(record.stateHash, { ...record, consumed: false });
      return { id: 'state-1', expires_at: record.expiresAt };
    },
    async consumeOAuthState({ userId: ownerId, stateHash }) {
      const record = states.get(stateHash);
      if (!record || record.userId !== ownerId || record.consumed || Date.parse(record.expiresAt) <= now()) return null;
      record.consumed = true;
      return { id: 'state-1', pkce_verifier_record: record.pkceVerifierRecord };
    },
    async putEncryptedSecret(input) {
      secrets.set(input.resourceId, {
        encrypted_record: input.encryptedRecord,
        expires_at: input.expiresAt,
      });
      return { id: 'secret-1' };
    },
    async getEncryptedSecret(input) {
      return secrets.get(input.resourceId) ?? null;
    },
    async deleteEncryptedSecret(input) {
      return secrets.delete(input.resourceId);
    },
    async getConnectorLink({ connectorId }) {
      return links.get(connectorId) ?? null;
    },
    async upsertRepositoryGrant(input) {
      const grant = { id: 'grant-' + (grants.length + 1), ...input, repository_id: input.repositoryId,
        repository_owner: input.owner, repository_name: input.name, repository_full_name: input.fullName, revoked_at: null };
      const existing = grants.find((item) => Number(item.repository_id) === Number(input.repositoryId));
      if (existing) Object.assign(existing, grant);
      else grants.push(grant);
      return grant;
    },
    async listRepositoryGrants() {
      return grants.filter((item) => !item.revoked_at);
    },
    async assertRepositoryGrant({ githubUserId, repositoryId, repositoryFullName }) {
      return grants.some((item) => !item.revoked_at
        && String(item.githubUserId) === String(githubUserId)
        && Number(item.repository_id) === Number(repositoryId)
        && item.repository_full_name.toLowerCase() === repositoryFullName.toLowerCase());
    },
    async revokeRepositoryGrant({ grantId }) {
      const grant = grants.find((item) => item.id === grantId);
      if (!grant || grant.revoked_at) return false;
      grant.revoked_at = new Date(now()).toISOString();
      return true;
    },
    async upsertConnectorLink(input) {
      const row = {
        connector_id: input.connectorId,
        connection_state: input.connectionState,
        provider_account_id: input.providerAccountId ?? null,
        provider_label: input.providerLabel ?? null,
        selected_resources: input.selectedResources ?? [],
        permission_summary: input.permissionSummary ?? {},
      };
      links.set(input.connectorId, row);
      return row;
    },
    async appendAuditEvent(input) {
      audits.push(input);
      return { id: 'audit-' + audits.length };
    },
    async withCredentialLock({ userId: ownerId, resourceId, action }) {
      const key = ownerId + ':' + resourceId;
      const previous = refreshTails.get(key) || Promise.resolve();
      let unlock;
      const gate = new Promise((resolve) => { unlock = resolve; });
      const tail = previous.catch(() => {}).then(() => gate);
      refreshTails.set(key, tail);
      await previous.catch(() => {});
      try { return await action(scopedStore); }
      finally {
        unlock();
        if (refreshTails.get(key) === tail) refreshTails.delete(key);
      }
    },
  };
}
function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
function tokenResponse(suffix = 'a') {
  return {
    access_token: 'ghu_' + suffix.repeat(40),
    refresh_token: 'ghr_' + suffix.repeat(40),
    expires_in: 28_800,
    refresh_token_expires_in: 15_897_600,
    token_type: 'bearer',
  };
}
function serviceFor({ store = makeStore(), fetchImpl, signingKey = stateSigningKey } = {}) {
  const service = createGithubAppOAuthService({
    clientId: 'Iv1.example-client-id',
    clientSecret: 'example-client-secret',
    callbackUrl,
    publicAppUrl,
    stateSigningKey: signingKey,
    store,
    vault,
    fetchImpl,
    now,
  });
  return { service, store };
}
function extractCookie(header) {
  return header.split(';')[0];
}
function cookieValue(header) {
  return extractCookie(header).slice(extractCookie(header).indexOf('=') + 1);
}
function formBody(init) {
  return new URLSearchParams(String(init.body));
}
const githubUser = { id: githubUserId, login: 'acme-maintainer' };

test('OAuth configuration rejects a callback and UI URL on different origins', () => {
  assert.throws(() => createGithubAppOAuthService({
    clientId: 'Iv1.example-client-id',
    clientSecret: 'example-client-secret',
    callbackUrl,
    publicAppUrl: 'https://another-darkfinmo.example/',
    stateSigningKey,
    store: makeStore(),
    vault,
    fetchImpl: async () => jsonResponse({}),
    now,
  }), (error) => error.code === 'github_oauth_not_configured');
});

test('OAuth start uses fixed callback, random state, PKCE S256, offline_access and signed HttpOnly cookie', async () => {
  const { service, store } = serviceFor({ fetchImpl: async () => jsonResponse({}) });
  const result = await service.start({ userId });
  const url = new URL(result.authorizationUrl);
  const state = url.searchParams.get('state');
  assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(url.searchParams.get('client_id'), 'Iv1.example-client-id');
  assert.equal(url.searchParams.get('redirect_uri'), callbackUrl);
  assert.equal(url.searchParams.get('scope'), 'offline_access');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.match(url.searchParams.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(state, /^[A-Za-z0-9_-]{43}$/);
  const stateHash = createHash('sha256').update(state).digest('hex');
  const stateRecord = store.states.get(stateHash);
  assert.ok(stateRecord);
  assert.equal(stateRecord.userId, userId);
  assert.equal(stateRecord.consumed, false);
  assert.equal(result.setCookie.startsWith('__Host-darkfinmo-github-oauth='), true);
  assert.match(result.setCookie, /HttpOnly/);
  assert.match(result.setCookie, /Secure/);
  assert.match(result.setCookie, /SameSite=Lax/);
  assert.match(result.setCookie, /Max-Age=600/);
  const verifier = vault.open(stateRecord.pkceVerifierRecord, {
    ownerId: userId,
    connectorId: 'github',
    resourceId: 'github-oauth-state:' + stateHash,
  });
  assert.equal(createHash('sha256').update(verifier, 'ascii').digest('base64url'), url.searchParams.get('code_challenge'));
});

test('callback exchanges code with PKCE, verifies GitHub identity and stores only encrypted token material', async () => {
  const calls = [];
  const { service, store } = serviceFor({
    fetchImpl: async (url, init = {}) => {
      calls.push({ url: String(url), init });
      if (url === 'https://github.com/login/oauth/access_token') return jsonResponse(tokenResponse());
      if (url === 'https://api.github.com/user') return jsonResponse(githubUser);
      return jsonResponse({ message: 'not found' }, 404);
    },
  });
  const started = await service.start({ userId });
  const state = new URL(started.authorizationUrl).searchParams.get('state');
  const completed = await service.complete({
    state,
    code: 'authorization-code-123',
    cookieHeader: extractCookie(started.setCookie),
  });
  assert.deepEqual(completed, { connected: true, githubUserId, login: 'acme-maintainer' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error');
  const body = formBody(calls[0].init);
  assert.equal(body.get('client_id'), 'Iv1.example-client-id');
  assert.equal(body.get('client_secret'), 'example-client-secret');
  assert.equal(body.get('code'), 'authorization-code-123');
  assert.equal(body.get('redirect_uri'), callbackUrl);
  assert.match(body.get('code_verifier'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(calls[1].init.headers.authorization, 'Bearer ' + tokenResponse().access_token);

  const stored = store.secrets.get('github-user:' + githubUserId);
  assert.ok(stored.encrypted_record);
  assert.equal(JSON.stringify(stored).includes(tokenResponse().access_token), false);
  const decrypted = JSON.parse(vault.open(stored.encrypted_record, {
    ownerId: userId,
    connectorId: 'github',
    resourceId: 'github-user:' + githubUserId,
  }));
  assert.equal(decrypted.githubUserId, githubUserId);
  assert.equal(decrypted.login, githubUser.login);
  assert.equal(decrypted.accessToken, tokenResponse().access_token);
  assert.equal(decrypted.refreshToken, tokenResponse().refresh_token);
  assert.equal(store.links.get('github').connection_state, 'connected_read_only');
  assert.equal(store.links.get('github').permission_summary.readOnly, true);
  assert.equal(store.audits[0].eventType, 'connect_completed');
});


test('repository discovery uses only installations visible to the connected user and requires pull permission', async () => {
  const token = tokenResponse('a');
  const store = makeStore();
  store.links.set('github', {
    connection_state: 'connected_read_only',
    provider_account_id: String(githubUserId),
    provider_label: githubUser.login,
    selected_resources: [],
    permission_summary: { readOnly: true },
  });
  store.secrets.set('github-user:' + githubUserId, {
    encrypted_record: vault.seal(JSON.stringify({
      version: 1, githubUserId, login: githubUser.login,
      accessToken: token.access_token, refreshToken: token.refresh_token,
      accessExpiresAt: new Date(now() + 3 * 60 * 60_000).toISOString(),
      refreshExpiresAt: new Date(now() + 30 * 24 * 60 * 60_000).toISOString(),
    }), { ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId }),
  });
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url === 'https://api.github.com/user') return jsonResponse(githubUser);
    if (url === 'https://api.github.com/user/installations?per_page=100&page=1') {
      return jsonResponse({ installations: [{ id: 1234, account: { login: 'acme-org' } }] });
    }
    if (url === 'https://api.github.com/user/installations/1234/repositories?per_page=100&page=1') {
      return jsonResponse({ repositories: [
        { id: 45678, name: 'ledger-app', full_name: 'acme/ledger-app', owner: { login: 'acme' },
          private: true, default_branch: 'main', updated_at: '2026-12-02T12:00:00Z',
          html_url: 'https://github.com/acme/ledger-app', permissions: { pull: true } },
        { id: 45679, name: 'no-access', full_name: 'acme/no-access', owner: { login: 'acme' },
          permissions: { pull: false } },
      ] });
    }
    return jsonResponse({ message: 'not found' }, 404);
  };
  const { service } = serviceFor({ store, fetchImpl });
  const accessible = await service.listAccessibleRepositories({ userId });
  assert.equal(accessible.repositories.length, 1);
  assert.equal(accessible.repositories[0].fullName, 'acme/ledger-app');
  assert.equal(accessible.repositories[0].installationId, 1234);
  assert.deepEqual(calls.map((item) => item.url), [
    'https://api.github.com/user',
    'https://api.github.com/user/installations?per_page=100&page=1',
    'https://api.github.com/user/installations/1234/repositories?per_page=100&page=1',
  ]);
});

test('repository selection is verified against GitHub access, persisted per account and revocable', async () => {
  const token = tokenResponse('a');
  const store = makeStore();
  store.links.set('github', {
    connection_state: 'connected_read_only',
    provider_account_id: String(githubUserId),
    provider_label: githubUser.login,
    selected_resources: [],
    permission_summary: { readOnly: true },
  });
  store.secrets.set('github-user:' + githubUserId, {
    encrypted_record: vault.seal(JSON.stringify({
      version: 1, githubUserId, login: githubUser.login,
      accessToken: token.access_token, refreshToken: token.refresh_token,
      accessExpiresAt: new Date(now() + 3 * 60 * 60_000).toISOString(),
      refreshExpiresAt: new Date(now() + 30 * 24 * 60 * 60_000).toISOString(),
    }), { ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId }),
  });
  const fetchImpl = async (url) => url === 'https://api.github.com/user'
    ? jsonResponse(githubUser)
    : url === 'https://api.github.com/user/installations?per_page=100&page=1'
      ? jsonResponse({ installations: [{ id: 1234, account: { login: 'acme-org' } }] })
    : url === 'https://api.github.com/user/installations/1234/repositories?per_page=100&page=1'
      ? jsonResponse({ repositories: [
        { id: 45678, name: 'ledger-app', full_name: 'acme/ledger-app', owner: { login: 'acme' },
          private: true, default_branch: 'main', html_url: 'https://github.com/acme/ledger-app',
          permissions: { pull: true } },
        { id: 45679, name: 'blocked', full_name: 'acme/blocked', owner: { login: 'acme' },
          permissions: { pull: false } },
      ] })
      : jsonResponse({ message: 'not found' }, 404);
  const { service } = serviceFor({ store, fetchImpl });
  const selected = await service.selectRepository({ userId, repositoryId: 45678 });
  assert.equal(selected.repository.fullName, 'acme/ledger-app');
  assert.equal(store.grants.length, 1);
  assert.equal(store.links.get('github').selected_resources.length, 1);
  const isGranted = await store.assertRepositoryGrant({
    userId, githubUserId, repositoryId: 45678, repositoryFullName: 'acme/ledger-app',
  });
  assert.equal(isGranted, true);
  await assert.rejects(service.selectRepository({ userId, repositoryId: 45679 }),
    (error) => error.code === 'github_oauth_repository_not_accessible');
  assert.equal(await service.revokeRepositorySelection({ userId, repositoryId: 45678 }), true);
  assert.equal(await store.assertRepositoryGrant({
    userId, githubUserId, repositoryId: 45678, repositoryFullName: 'acme/ledger-app',
  }), false);
});


test('repository discovery reports pagination truncation instead of implying completeness', async () => {
  const token = tokenResponse('c');
  const store = makeStore();
  store.links.set('github', {
    connection_state: 'connected_read_only',
    provider_account_id: String(githubUserId),
    provider_label: githubUser.login,
  });
  store.secrets.set('github-user:' + githubUserId, {
    encrypted_record: vault.seal(JSON.stringify({
      version: 1, githubUserId, login: githubUser.login,
      accessToken: token.access_token, refreshToken: token.refresh_token,
      accessExpiresAt: new Date(now() + 3 * 60 * 60_000).toISOString(),
      refreshExpiresAt: new Date(now() + 30 * 24 * 60 * 60_000).toISOString(),
    }), { ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId }),
  });
  const fetchImpl = async (url) => url === 'https://api.github.com/user'
    ? jsonResponse(githubUser)
    : url === 'https://api.github.com/user/installations?per_page=100&page=1'
      ? jsonResponse({ total_count: 101, installations: Array.from({ length: 100 }, (_, index) => ({
      id: index + 1, account: { login: 'org-' + index },
    })) })
    : url.includes('/user/installations/1/repositories?per_page=100&page=1')
      ? jsonResponse({ total_count: 125, repositories: Array.from({ length: 100 }, (_, index) => ({
        id: 80000 + index, name: 'repo-' + index, full_name: 'acme/repo-' + index,
        owner: { login: 'acme' }, permissions: { pull: true },
      })) })
      : jsonResponse({ total_count: 0, repositories: [] });
  const { service } = serviceFor({ store, fetchImpl });
  const available = await service.listAccessibleRepositories({ userId });
  assert.equal(available.repositories.length, 100);
  assert.equal(available.truncated, true);
});

test('repository selection limit is enforced by the service, not only the browser', async () => {
  const token = tokenResponse('d');
  const store = makeStore();
  store.links.set('github', {
    connection_state: 'connected_read_only',
    provider_account_id: String(githubUserId),
    provider_label: githubUser.login,
    selected_resources: [],
    permission_summary: { readOnly: true },
  });
  store.listRepositoryGrants = async () => Array.from({ length: 50 }, (_, index) => ({
    id: 'g-' + index, repository_id: 90000 + index, repository_full_name: 'acme/repo-' + index,
  }));
  store.secrets.set('github-user:' + githubUserId, {
    encrypted_record: vault.seal(JSON.stringify({
      version: 1, githubUserId, login: githubUser.login,
      accessToken: token.access_token, refreshToken: token.refresh_token,
      accessExpiresAt: new Date(now() + 3 * 60 * 60_000).toISOString(),
      refreshExpiresAt: new Date(now() + 30 * 24 * 60 * 60_000).toISOString(),
    }), { ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId }),
  });
  const fetchImpl = async (url) => url === 'https://api.github.com/user'
    ? jsonResponse(githubUser)
    : url === 'https://api.github.com/user/installations?per_page=100&page=1'
      ? jsonResponse({ total_count: 1, installations: [{ id: 1234, account: { login: 'acme' } }] })
    : url.includes('/user/installations/1234/repositories?per_page=100&page=1')
      ? jsonResponse({ total_count: 1, repositories: [{
        id: 45678, name: 'ledger-app', full_name: 'acme/ledger-app', owner: { login: 'acme' },
        permissions: { pull: true },
      }] })
      : jsonResponse({ message: 'not found' }, 404);
  const { service } = serviceFor({ store, fetchImpl });
  await assert.rejects(service.selectRepository({ userId, repositoryId: 45678 }),
    (error) => error.code === 'github_oauth_repository_limit_reached' && error.statusCode === 409);
});

test('state mismatch, cookie tampering and replay are rejected without exchanging a code', async () => {
  let requests = 0;
  const { service } = serviceFor({
    fetchImpl: async (url) => {
      requests += 1;
      return url === 'https://github.com/login/oauth/access_token' ? jsonResponse(tokenResponse()) : jsonResponse(githubUser);
    },
  });
  const started = await service.start({ userId });
  const state = new URL(started.authorizationUrl).searchParams.get('state');
  const cookie = extractCookie(started.setCookie);
  await assert.rejects(service.complete({ state: 'x'.repeat(43), code: 'valid-code', cookieHeader: cookie }),
    (error) => error.code === 'github_oauth_state_mismatch');
  const cookieParts = cookie.split('.');
  cookieParts[1] = (cookieParts[1][0] === 'A' ? 'B' : 'A') + cookieParts[1].slice(1);
  await assert.rejects(service.complete({ state, code: 'valid-code', cookieHeader: cookieParts.join('.') }),
    (error) => error.code === 'github_oauth_state_mismatch');
  await service.complete({ state, code: 'valid-code', cookieHeader: cookie });
  await assert.rejects(service.complete({ state, code: 'valid-code', cookieHeader: cookie }),
    (error) => error.code === 'github_oauth_state_expired');
  assert.equal(requests, 2, 'replayed callback must not make additional provider requests');
});

test('GitHub denial consumes the one-time state and creates no connection', async () => {
  const { service, store } = serviceFor({ fetchImpl: async () => jsonResponse({}) });
  const started = await service.start({ userId });
  const state = new URL(started.authorizationUrl).searchParams.get('state');
  await assert.rejects(service.complete({
    state, error: 'access_denied', cookieHeader: extractCookie(started.setCookie),
  }), (error) => error.code === 'github_oauth_access_denied');
  const hash = createHash('sha256').update(state).digest('hex');
  assert.equal(store.states.get(hash).consumed, true);
  assert.equal(store.links.has('github'), false);
});

test('GitHub identity mismatch prevents credentials from being stored', async () => {
  const { service, store } = serviceFor({
    fetchImpl: async (url) => url === 'https://github.com/login/oauth/access_token'
      ? jsonResponse(tokenResponse())
      : jsonResponse({ id: 99999, login: 'other-user' }),
  });
  store.links.set('github', {
    connection_state: 'connected_read_only',
    provider_account_id: String(githubUserId),
    provider_label: githubUser.login,
    selected_resources: [],
    permission_summary: { readOnly: true },
  });
  const started = await service.start({ userId });
  const state = new URL(started.authorizationUrl).searchParams.get('state');
  await assert.rejects(service.complete({
    state, code: 'valid-code', cookieHeader: extractCookie(started.setCookie),
  }), (error) => error.code === 'github_oauth_identity_mismatch');
  assert.equal(store.secrets.has('github-user:' + githubUserId), false);
  assert.equal(store.links.get('github').provider_account_id, String(githubUserId));
});

test('expired access token is refreshed and the rotated pair is stored encrypted', async () => {
  const { service, store } = serviceFor({
    fetchImpl: async (url, init = {}) => {
      if (url === 'https://github.com/login/oauth/access_token') return jsonResponse(tokenResponse('b'));
      if (url === 'https://api.github.com/user') return jsonResponse(githubUser);
      return jsonResponse({ message: 'not found' }, 404);
    },
  });
  const original = tokenResponse('a');
  const record = {
    version: 1,
    githubUserId,
    login: githubUser.login,
    accessToken: original.access_token,
    refreshToken: original.refresh_token,
    accessExpiresAt: new Date(now() - 1000).toISOString(),
    refreshExpiresAt: new Date(now() + 1000 * 60 * 60).toISOString(),
  };
  store.secrets.set('github-user:' + githubUserId, {
    encrypted_record: vault.seal(JSON.stringify(record), {
      ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId,
    }),
  });
  const access = await service.getValidUserAccessToken({ userId, githubUserId });
  assert.equal(access.accessToken, tokenResponse('b').access_token);
  const rotated = JSON.parse(vault.open(store.secrets.get('github-user:' + githubUserId).encrypted_record, {
    ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId,
  }));
  assert.equal(rotated.refreshToken, tokenResponse('b').refresh_token);
  assert.notEqual(rotated.refreshToken, original.refresh_token);
  assert.equal(store.audits.at(-1).eventType, 'credential_rotated');
});

test('concurrent GitHub requests share a single refresh-token rotation', async () => {
  const store = makeStore();
  const original = tokenResponse('a');
  store.secrets.set('github-user:' + githubUserId, {
    encrypted_record: vault.seal(JSON.stringify({
      version: 1,
      githubUserId,
      login: githubUser.login,
      accessToken: original.access_token,
      refreshToken: original.refresh_token,
      accessExpiresAt: new Date(now() - 1000).toISOString(),
      refreshExpiresAt: new Date(now() + 60 * 60_000).toISOString(),
    }), {
      ownerId: userId, connectorId: 'github', resourceId: 'github-user:' + githubUserId,
    }),
  });
  let tokenRequests = 0;
  let userRequests = 0;
  const fetchImpl = async (url) => {
    if (url === 'https://github.com/login/oauth/access_token') {
      tokenRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return jsonResponse(tokenResponse('e'));
    }
    if (url === 'https://api.github.com/user') {
      userRequests += 1;
      return jsonResponse(githubUser);
    }
    return jsonResponse({ message: 'not found' }, 404);
  };
  const { service } = serviceFor({ store, fetchImpl });
  const [first, second] = await Promise.all([
    service.getValidUserAccessToken({ userId, githubUserId }),
    service.getValidUserAccessToken({ userId, githubUserId }),
  ]);
  assert.equal(tokenRequests, 1);
  assert.equal(userRequests, 1);
  assert.equal(first.accessToken, second.accessToken);
  assert.equal(first.accessToken, tokenResponse('e').access_token);
});

test('missing credentials, missing refresh data and invalid account scope fail closed', async () => {
  assert.throws(() => createGithubAppOAuthService({
    clientId: '', clientSecret: 'secret', callbackUrl, publicAppUrl, stateSigningKey, store: makeStore(), vault,
  }), (error) => error.code === 'github_oauth_not_configured');

  const { service } = serviceFor({
    fetchImpl: async () => jsonResponse({ access_token: 'ghu_' + 'a'.repeat(40), expires_in: 28_800 }),
  });
  const started = await service.start({ userId });
  const state = new URL(started.authorizationUrl).searchParams.get('state');
  await assert.rejects(service.complete({
    state, code: 'code', cookieHeader: extractCookie(started.setCookie),
  }), (error) => error.code === 'github_oauth_invalid_token_response');

  await assert.rejects(service.getValidUserAccessToken({ userId, githubUserId: 0 }),
    (error) => error.code === 'github_oauth_invalid_github_user');
});
