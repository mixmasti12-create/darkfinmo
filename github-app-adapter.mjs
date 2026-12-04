const GITHUB_API = 'https://api.github.com';
const GITHUB_API_VERSION = '2026-03-10';
const MAX_JSON_BYTES = 1024 * 1024;
const MAX_SOURCE_BYTES = 256 * 1024;
const MAX_USER_TOKEN_AGE_MS = 10 * 60 * 60 * 1000;

function fail(message, statusCode = 400, code = 'github_connector_invalid_request') {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
}

function positiveId(value, label) {
  const normalized = typeof value === 'number' ? String(value) : value;
  if (typeof normalized !== 'string' || !/^[1-9]\d{0,19}$/.test(normalized)) {
    fail(label + ' must be a positive numeric identifier.');
  }
  const number = Number(normalized);
  if (!Number.isSafeInteger(number) || number < 1) fail(label + ' is outside the supported range.');
  return number;
}

function normalizeOwner(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(value)) {
    fail('GitHub repository owner is invalid.');
  }
  return value;
}

function normalizeRepositoryName(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 100
    || value === '.' || value === '..' || !/^[A-Za-z0-9_.-]+$/.test(value)) {
    fail('GitHub repository name is invalid.');
  }
  return value;
}

function normalizeRepository(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('A selected repository grant is required.');
  const id = positiveId(input.id, 'Repository ID');
  const owner = normalizeOwner(input.owner);
  const name = normalizeRepositoryName(input.name);
  const fullName = owner + '/' + name;
  if (typeof input.fullName === 'string' && input.fullName.toLowerCase() !== fullName.toLowerCase()) {
    fail('Selected repository identity does not match its owner and name.');
  }
  return Object.freeze({ id, owner, name, fullName });
}

function normalizeGithubUserId(value) {
  return positiveId(value, 'GitHub user ID');
}

function normalizeRef(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 250
    || /[\u0000-\u0020\u007f]/.test(value) || value.startsWith('-')) {
    fail('Git reference is invalid.');
  }
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.endsWith('.lock'))) {
    fail('Git reference contains an invalid path segment.');
  }
  return value;
}

function normalizeFilePath(value) {
  if (typeof value !== 'string' || !value || value.length > 500 || value.startsWith('/')
    || value.includes('\\') || value.includes('\0') || value.includes('?') || value.includes('#')) {
    fail('Repository file path is invalid.');
  }
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.length > 120)) {
    fail('Repository file path contains an invalid segment.');
  }
  return segments.map(encodeURIComponent).join('/');
}

function safeHttpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password
      ? url.toString() : null;
  } catch {
    return null;
  }
}

async function readBoundedJson(response, maximumBytes = MAX_JSON_BYTES) {
  let raw;
  try { raw = await response.text(); }
  catch { fail('GitHub returned an unreadable response.', 502, 'github_connector_upstream_error'); }
  if (Buffer.byteLength(raw, 'utf8') > maximumBytes) {
    fail('GitHub response exceeded the connector size limit.', 502, 'github_connector_response_too_large');
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid');
    return parsed;
  } catch {
    fail('GitHub returned an invalid response.', 502, 'github_connector_invalid_upstream_response');
  }
}

function upstreamFailure(status) {
  if (status === 401) return fail('GitHub rejected the signed-in GitHub account token.', 401, 'github_connector_github_authentication_expired');
  if (status === 403 || status === 429) return fail('GitHub denied the read request or rate limit was reached.', 503, 'github_connector_rate_limited_or_forbidden');
  if (status === 404) return fail('The selected repository or resource was not found or is not accessible to this GitHub account.', 404, 'github_connector_resource_unavailable');
  if (status >= 500) return fail('GitHub is temporarily unavailable.', 503, 'github_connector_upstream_unavailable');
  return fail('GitHub rejected the read request.', 502, 'github_connector_upstream_error');
}

function boundedPageSize(value, fallback = 30) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1 || value > 100) fail('Page size must be an integer from 1 to 100.');
  return value;
}

function tokenExpiry(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') return Date.parse(value);
  return NaN;
}

/**
 * Creates a read-only GitHub App user-token adapter. A server-only resolver
 * must fetch the signed-in user's encrypted OAuth token from the credential
 * vault; this module never accepts a token from the browser or stores it.
 *
 * assertRepositoryGrant must verify the DarkFinMo owner, linked GitHub account
 * and selected repository binding in persistent server-controlled storage.
 * GitHub's /user identity check and repository permissions check then ensure
 * that the GitHub account itself can read the selected repository.
 */
export function createGithubAppReadOnlyAdapter({
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  if (typeof fetchImpl !== 'function' || typeof now !== 'function') {
    fail('GitHub connector runtime is not available.', 503, 'github_connector_not_configured');
  }

  async function githubGet(path, accessToken) {
    let response;
    try {
      response = await fetchImpl(GITHUB_API + path, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: {
          accept: 'application/vnd.github+json',
          authorization: 'Bearer ' + accessToken,
          'x-github-api-version': GITHUB_API_VERSION,
        },
      });
    } catch {
      fail('GitHub could not be reached securely.', 503, 'github_connector_network_error');
    }
    if (!response?.ok) upstreamFailure(response?.status ?? 502);
    return readBoundedJson(response);
  }

  return Object.freeze({
    async createRepositoryReader({ userId, githubUserId: githubUserIdInput, repository: repositoryInput,
      resolveUserAccessToken, assertRepositoryGrant } = {}) {
      if (typeof userId !== 'string' || !userId.trim() || userId.length > 256) {
        fail('Authenticated DarkFinMo user identity is required.', 401, 'github_connector_unauthorized');
      }
      const githubUserId = normalizeGithubUserId(githubUserIdInput);
      const repository = normalizeRepository(repositoryInput);
      if (typeof assertRepositoryGrant !== 'function' || typeof resolveUserAccessToken !== 'function') {
        fail('Persistent account-to-GitHub grant and token vault are unavailable.', 503, 'github_connector_grant_store_unavailable');
      }
      try {
        await assertRepositoryGrant(Object.freeze({
          userId,
          githubUserId,
          repositoryId: repository.id,
          repositoryFullName: repository.fullName,
        }));
      } catch {
        fail('This DarkFinMo account is not authorized for the selected GitHub repository.', 403, 'github_connector_repository_not_granted');
      }

      let tokenRecord;
      try {
        tokenRecord = await resolveUserAccessToken(Object.freeze({ userId, githubUserId }));
      } catch {
        fail('A connected GitHub App user session is unavailable.', 503, 'github_connector_user_token_unavailable');
      }
      if (!tokenRecord || typeof tokenRecord !== 'object' || Array.isArray(tokenRecord)
        || typeof tokenRecord.accessToken !== 'string' || !tokenRecord.accessToken.trim()
        || tokenRecord.accessToken.length > 8192
        || Number(tokenRecord.githubUserId) !== githubUserId) {
        fail('The stored GitHub account token does not match the linked account.', 403, 'github_connector_user_token_mismatch');
      }
      const expiresAt = tokenExpiry(tokenRecord.expiresAt);
      const current = now();
      if (!Number.isFinite(expiresAt) || expiresAt <= current || expiresAt > current + MAX_USER_TOKEN_AGE_MS) {
        fail('The linked GitHub account token is expired or has an unsupported lifetime.', 401, 'github_connector_user_token_expired');
      }
      const accessToken = tokenRecord.accessToken;

      // GitHub recommends user access tokens for user-initiated work. The
      // token is constrained by both the app grant and the user's own access.
      const githubUser = await githubGet('/user', accessToken);
      if (Number(githubUser.id) !== githubUserId) {
        fail('The connected GitHub token belongs to a different account.', 403, 'github_connector_user_identity_mismatch');
      }

      const base = '/repos/' + encodeURIComponent(repository.owner) + '/' + encodeURIComponent(repository.name);
      let repositoryData = null;
      async function verifyRepository() {
        if (repositoryData) return repositoryData;
        const data = await githubGet(base, accessToken);
        if (Number(data.id) !== repository.id || String(data.full_name ?? '').toLowerCase() !== repository.fullName.toLowerCase()) {
          fail('GitHub repository identity did not match the selected grant.', 502, 'github_connector_repository_identity_mismatch');
        }
        if (data.permissions?.pull !== true) {
          fail('The connected GitHub account does not have read permission for this repository.', 403, 'github_connector_repository_access_denied');
        }
        repositoryData = data;
        return repositoryData;
      }
      async function get(path) {
        await verifyRepository();
        return githubGet(path, accessToken);
      }

      return Object.freeze({
        async getRepository() {
          const data = await verifyRepository();
          return Object.freeze({
            id: repository.id,
            fullName: repository.fullName,
            private: data.private === true,
            visibility: typeof data.visibility === 'string' ? data.visibility : null,
            defaultBranch: typeof data.default_branch === 'string' ? data.default_branch : null,
            description: typeof data.description === 'string' ? data.description.slice(0, 1000) : null,
            language: typeof data.language === 'string' ? data.language.slice(0, 80) : null,
            updatedAt: typeof data.updated_at === 'string' ? data.updated_at : null,
            url: safeHttpsUrl(data.html_url),
          });
        },
        async listBranches({ perPage } = {}) {
          const data = await get(base + '/branches?per_page=' + boundedPageSize(perPage));
          if (!Array.isArray(data)) fail('GitHub returned an invalid branch list.', 502, 'github_connector_invalid_upstream_response');
          return data.slice(0, 100).map((item) => ({
            name: String(item.name ?? '').slice(0, 250),
            sha: typeof item.commit?.sha === 'string' ? item.commit.sha : null,
            protected: item.protected === true,
          })).filter((item) => item.name);
        },
        async listPullRequests({ state = 'open', perPage } = {}) {
          if (!['open', 'closed', 'all'].includes(state)) fail('Pull request state is invalid.');
          const data = await get(base + '/pulls?state=' + state + '&per_page=' + boundedPageSize(perPage));
          if (!Array.isArray(data)) fail('GitHub returned an invalid pull request list.', 502, 'github_connector_invalid_upstream_response');
          return data.slice(0, 100).map((item) => ({
            number: Number.isSafeInteger(item.number) ? item.number : null,
            title: typeof item.title === 'string' ? item.title.slice(0, 300) : '',
            state: ['open', 'closed'].includes(item.state) ? item.state : 'unknown',
            draft: item.draft === true,
            author: typeof item.user?.login === 'string' ? item.user.login.slice(0, 100) : null,
            headSha: typeof item.head?.sha === 'string' ? item.head.sha : null,
            baseBranch: typeof item.base?.ref === 'string' ? item.base.ref.slice(0, 250) : null,
            createdAt: typeof item.created_at === 'string' ? item.created_at : null,
            updatedAt: typeof item.updated_at === 'string' ? item.updated_at : null,
            url: safeHttpsUrl(item.html_url),
          })).filter((item) => item.number !== null);
        },
        async getFile({ path, ref } = {}) {
          const encodedPath = normalizeFilePath(path);
          const normalizedRef = normalizeRef(ref);
          const data = await get(base + '/contents/' + encodedPath + '?ref=' + encodeURIComponent(normalizedRef));
          if (data.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string') {
            fail('The selected repository path is not a supported text file.', 415, 'github_connector_unsupported_file');
          }
          if (Number.isFinite(data.size) && data.size > MAX_SOURCE_BYTES) {
            fail('Repository file exceeds the 256 KiB review limit.', 413, 'github_connector_file_too_large');
          }
          const encoded = data.content.replace(/\s+/g, '');
          if (!encoded || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
            fail('GitHub returned invalid file encoding.', 502, 'github_connector_invalid_file_encoding');
          }
          const bytes = Buffer.from(encoded, 'base64');
          if (bytes.length > MAX_SOURCE_BYTES || bytes.toString('base64') !== encoded) {
            fail('Repository file exceeds the 256 KiB review limit or has invalid encoding.', 413, 'github_connector_file_too_large');
          }
          let content;
          try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
          catch { fail('Binary or invalid UTF-8 repository files are not supported by read-only review.', 415, 'github_connector_unsupported_file'); }
          return Object.freeze({
            path: typeof data.path === 'string' ? data.path.slice(0, 500) : path,
            sha: typeof data.sha === 'string' ? data.sha : null,
            size: bytes.length,
            content,
            url: safeHttpsUrl(data.html_url),
          });
        },
        async listCheckRuns({ ref, perPage } = {}) {
          const sha = normalizeRef(ref);
          if (!/^[a-f0-9]{40,64}$/i.test(sha)) fail('A full commit SHA is required for check-run inspection.');
          const data = await get(base + '/commits/' + sha + '/check-runs?per_page=' + boundedPageSize(perPage, 50));
          if (!Array.isArray(data.check_runs)) fail('GitHub returned an invalid check-run list.', 502, 'github_connector_invalid_upstream_response');
          return data.check_runs.slice(0, 100).map((item) => ({
            name: typeof item.name === 'string' ? item.name.slice(0, 160) : 'Unnamed check',
            status: typeof item.status === 'string' ? item.status : 'unknown',
            conclusion: typeof item.conclusion === 'string' ? item.conclusion : null,
            startedAt: typeof item.started_at === 'string' ? item.started_at : null,
            completedAt: typeof item.completed_at === 'string' ? item.completed_at : null,
            url: safeHttpsUrl(item.html_url),
          }));
        },
      });
    },
  });
}
