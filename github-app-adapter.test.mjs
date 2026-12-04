import assert from 'node:assert/strict';
import test from 'node:test';
import { createGithubAppReadOnlyAdapter } from './github-app-adapter.mjs';

const githubUserId = 24680;
const repository = { id: 45678, owner: 'acme', name: 'ledger-app', fullName: 'acme/ledger-app' };
const userId = 'user-123';
const now = () => Date.parse('2026-12-03T12:00:00.000Z');
const userAccessToken = {
  accessToken: 'ghu-user-access-token',
  githubUserId,
  expiresAt: new Date(now() + 7 * 60 * 60_000).toISOString(),
};
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
function makeFetch({ routes = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const route = routes[String(url)];
    if (route instanceof Response) return route;
    if (route !== undefined) return jsonResponse(route);
    return jsonResponse({ message: 'not found' }, 404);
  };
  return { fetchImpl, calls };
}
function adapter(fetchImpl) {
  return createGithubAppReadOnlyAdapter({ fetchImpl, now });
}
async function readerFor(api, { assertRepositoryGrant = async () => {}, token = userAccessToken } = {}) {
  return api.createRepositoryReader({
    userId,
    githubUserId,
    repository,
    assertRepositoryGrant,
    resolveUserAccessToken: async (identity) => {
      assert.deepEqual(identity, { userId, githubUserId });
      return token;
    },
  });
}
const repoData = (overrides = {}) => ({
  id: repository.id,
  full_name: repository.fullName,
  private: true,
  visibility: 'private',
  default_branch: 'main',
  description: 'Ledger system',
  language: 'TypeScript',
  updated_at: '2026-12-02T11:00:00Z',
  html_url: 'https://github.com/acme/ledger-app',
  permissions: { pull: true, push: false, admin: false },
  ...overrides,
});
const userData = { id: githubUserId, login: 'acme-maintainer' };
const authRoutes = {
  'https://api.github.com/user': userData,
  'https://api.github.com/repos/acme/ledger-app': repoData(),
};

test('GitHub reader uses a server-resolved user token and verifies the linked GitHub identity', async () => {
  const { fetchImpl, calls } = makeFetch({ routes: authRoutes });
  const api = adapter(fetchImpl);
  const reader = await readerFor(api);
  assert.equal(typeof reader.getRepository, 'function');
  assert.deepEqual(calls.map((call) => call.url), ['https://api.github.com/user']);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.headers.authorization, 'Bearer ghu-user-access-token');
  assert.equal(JSON.stringify(reader).includes('ghu-user-access-token'), false);
});

test('Persistent account and repository grant is checked before resolving or using provider credentials', async () => {
  const { fetchImpl, calls } = makeFetch({ routes: authRoutes });
  const api = adapter(fetchImpl);
  await assert.rejects(
    api.createRepositoryReader({
      userId,
      githubUserId,
      repository,
      resolveUserAccessToken: async () => { throw new Error('must not be called'); },
      assertRepositoryGrant: async (grant) => {
        assert.deepEqual(grant, {
          userId,
          githubUserId,
          repositoryId: repository.id,
          repositoryFullName: repository.fullName,
        });
        throw new Error('not owned');
      },
    }),
    (error) => error.code === 'github_connector_repository_not_granted' && error.statusCode === 403,
  );
  assert.equal(calls.length, 0);
});

test('Repository reader exposes bounded metadata, branches, pull requests and check runs', async () => {
  const routes = {
    ...authRoutes,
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
  assert.equal(calls.length, 5, 'one /user request, one repository permission check and three data reads');
  assert.ok(calls.every((call) => call.init.headers.authorization === 'Bearer ghu-user-access-token'));
});

test('Repository content is decoded as bounded strict UTF-8 text only', async () => {
  const path = 'src/index.ts';
  const content = 'export const answer = 42;\n';
  const routes = {
    ...authRoutes,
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
    ...authRoutes,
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

test('A mismatched GitHub identity, expired token or repository with no pull permission fails closed', async () => {
  const { fetchImpl } = makeFetch({ routes: { ...authRoutes, 'https://api.github.com/user': { id: 99999, login: 'wrong-user' } } });
  await assert.rejects(readerFor(adapter(fetchImpl)),
    (error) => error.code === 'github_connector_user_identity_mismatch');

  const expiredToken = { ...userAccessToken, expiresAt: new Date(now() - 1000).toISOString() };
  const noCalls = makeFetch({ routes: authRoutes });
  await assert.rejects(readerFor(adapter(noCalls.fetchImpl), { token: expiredToken }),
    (error) => error.code === 'github_connector_user_token_expired');
  assert.equal(noCalls.calls.length, 0);

  const noPermission = makeFetch({ routes: {
    ...authRoutes,
    'https://api.github.com/repos/acme/ledger-app': repoData({ permissions: { pull: false, push: false, admin: false } }),
  } });
  const reader = await readerFor(adapter(noPermission.fetchImpl));
  await assert.rejects(reader.getRepository(),
    (error) => error.code === 'github_connector_repository_access_denied');
});

test('Repository identity mismatch and missing persisted grant/token stores are rejected', async () => {
  const badIdentity = makeFetch({ routes: {
    ...authRoutes,
    'https://api.github.com/repos/acme/ledger-app': repoData({ id: 99999, full_name: 'acme/other-repo' }),
  } });
  const reader = await readerFor(adapter(badIdentity.fetchImpl));
  await assert.rejects(reader.getRepository(),
    (error) => error.code === 'github_connector_repository_identity_mismatch');

  await assert.rejects(
    adapter(makeFetch().fetchImpl).createRepositoryReader({ userId, githubUserId, repository }),
    (error) => error.code === 'github_connector_grant_store_unavailable' && error.statusCode === 503,
  );
});
