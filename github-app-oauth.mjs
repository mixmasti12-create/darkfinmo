import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const USER_URL = 'https://api.github.com/user';
const API_VERSION = '2026-03-10';
const COOKIE_NAME = '__Host-darkfinmo-github-oauth';
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(message, statusCode = 400, code = 'github_oauth_invalid_request') {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
}

function requireUserId(value) {
  if (typeof value !== 'string' || !USER_ID_PATTERN.test(value)) {
    fail('A verified DarkFinMo account is required.', 401, 'github_oauth_unauthorized');
  }
  return value.toLowerCase();
}

function requiredText(value, label, maxLength) {
  if (typeof value !== 'string') fail(label + ' is not configured.', 503, 'github_oauth_not_configured');
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) fail(label + ' is not configured.', 503, 'github_oauth_not_configured');
  return normalized;
}

function fixedHttpsUrl(value, label, rootOnly = false) {
  let url;
  try { url = new URL(value); }
  catch { fail(label + ' must be an HTTPS URL.', 503, 'github_oauth_not_configured'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
    || (rootOnly && url.pathname !== '/')) {
    fail(label + ' must be a fixed HTTPS URL without credentials, query or fragment.', 503, 'github_oauth_not_configured');
  }
  return url;
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest();
}

function constantTimeTextEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function encodeCookie(payload, signingKey) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', signingKey).update(body, 'ascii').digest('base64url');
  return body + '.' + signature;
}

function parseCookie(cookieHeader, signingKey, now) {
  if (typeof cookieHeader !== 'string' || cookieHeader.length > 8192) return null;
  const matches = cookieHeader.split(';').map((item) => item.trim())
    .filter((item) => item.startsWith(COOKIE_NAME + '='));
  if (matches.length !== 1) return null;
  const raw = matches[0].slice(COOKIE_NAME.length + 1);
  if (raw.length > 4096) return null;
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = createHmac('sha256', signingKey).update(parts[0], 'ascii').digest();
  let supplied;
  try { supplied = Buffer.from(parts[1], 'base64url'); } catch { return null; }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  let payload;
  try {
    const decoded = Buffer.from(parts[0], 'base64url');
    if (decoded.length > 2048) return null;
    payload = JSON.parse(decoded.toString('utf8'));
  } catch { return null; }
  if (!payload || typeof payload !== 'object' || payload.version !== 1
    || !USER_ID_PATTERN.test(payload.userId ?? '')
    || typeof payload.state !== 'string' || payload.state.length !== 43
    || !Number.isSafeInteger(payload.expiresAt) || payload.expiresAt <= now()) {
    return null;
  }
  return { userId: payload.userId.toLowerCase(), state: payload.state, expiresAt: payload.expiresAt };
}

function parseCookieHeader(header) {
  if (typeof header !== 'string') return '';
  return header;
}

function expiresAtFromTokenResponse(data, now) {
  if (!Number.isSafeInteger(data?.expires_in) || data.expires_in < 60 || data.expires_in > 28_800) {
    fail('GitHub returned an invalid access-token expiry.', 502, 'github_oauth_invalid_token_response');
  }
  if (!Number.isSafeInteger(data?.refresh_token_expires_in)
    || data.refresh_token_expires_in < 60 || data.refresh_token_expires_in > 15_897_600) {
    fail('GitHub returned an invalid refresh-token expiry.', 502, 'github_oauth_invalid_token_response');
  }
  return {
    accessExpiresAt: new Date(now() + data.expires_in * 1000).toISOString(),
    refreshExpiresAt: new Date(now() + data.refresh_token_expires_in * 1000).toISOString(),
  };
}

async function readGithubJson(response, label) {
  if (!response || typeof response.text !== 'function') fail(label + ' returned no response.', 502, 'github_oauth_upstream_error');
  let raw;
  try { raw = await response.text(); }
  catch { fail(label + ' response could not be read.', 502, 'github_oauth_upstream_error'); }
  if (Buffer.byteLength(raw, 'utf8') > MAX_RESPONSE_BYTES) {
    fail(label + ' response exceeded the size limit.', 502, 'github_oauth_response_too_large');
  }
  let data;
  try { data = JSON.parse(raw); }
  catch { fail(label + ' returned invalid JSON.', 502, 'github_oauth_invalid_upstream_response'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    fail(label + ' returned an invalid response.', 502, 'github_oauth_invalid_upstream_response');
  }
  return data;
}

function validateTokenResponse(data, now) {
  if (typeof data.access_token !== 'string' || !/^ghu_[A-Za-z0-9_]{10,500}$/.test(data.access_token)
    || typeof data.refresh_token !== 'string' || !/^ghr_[A-Za-z0-9_]{10,500}$/.test(data.refresh_token)
    || (data.token_type && String(data.token_type).toLowerCase() !== 'bearer')) {
    fail('GitHub did not return an expiring user token and refresh token.', 502, 'github_oauth_invalid_token_response');
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    ...expiresAtFromTokenResponse(data, now),
  };
}

function parseStoredTokens(raw, expectedGithubUserId) {
  let record = raw;
  if (typeof raw === 'string') {
    try { record = JSON.parse(raw); } catch { record = null; }
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)
    || record.version !== 1
    || Number(record.githubUserId) !== expectedGithubUserId
    || typeof record.login !== 'string'
    || typeof record.accessToken !== 'string' || !/^ghu_[A-Za-z0-9_]{10,500}$/.test(record.accessToken)
    || typeof record.refreshToken !== 'string' || !/^ghr_[A-Za-z0-9_]{10,500}$/.test(record.refreshToken)
    || !Number.isFinite(Date.parse(record.accessExpiresAt))
    || !Number.isFinite(Date.parse(record.refreshExpiresAt))) {
    fail('Stored GitHub credentials are invalid. Reconnect the account.', 401, 'github_oauth_reauthorization_required');
  }
  return record;
}

function secretContext(userId, githubUserId) {
  return {
    ownerId: userId,
    connectorId: 'github',
    resourceId: 'github-user:' + githubUserId,
  };
}

function oauthStateContext(userId, stateHash) {
  return {
    ownerId: userId,
    connectorId: 'github',
    resourceId: 'github-oauth-state:' + stateHash,
  };
}

/**
 * Server-only GitHub App web-authorization flow.
 *
 * Storage, vault and fetch are injected so no request handler can use a
 * browser-supplied token or silently fall back to public repository access.
 * Callback state is bound to the original DarkFinMo account by a signed
 * HttpOnly cookie and is consumed once in owner-scoped storage.
 */
export function createGithubAppOAuthService({
  clientId,
  clientSecret,
  callbackUrl,
  publicAppUrl,
  stateSigningKey,
  store,
  vault,
  fetchImpl = globalThis.fetch,
  randomBytesImpl = randomBytes,
  now = () => Date.now(),
} = {}) {
  const safeClientId = requiredText(clientId, 'GitHub App client ID', 200);
  const safeClientSecret = requiredText(clientSecret, 'GitHub App client secret', 500);
  const safeCallbackUrl = fixedHttpsUrl(callbackUrl, 'GitHub OAuth callback URL');
  const safeAppUrl = fixedHttpsUrl(publicAppUrl, 'DarkFinMo public app URL', true);
  if (safeCallbackUrl.origin !== safeAppUrl.origin) {
    fail('GitHub OAuth callback and DarkFinMo public app URL must use the same HTTPS origin.', 503, 'github_oauth_not_configured');
  }
  if (!Buffer.isBuffer(stateSigningKey) || stateSigningKey.length < 32) {
    fail('GitHub OAuth state signing key must contain at least 32 random bytes.', 503, 'github_oauth_not_configured');
  }
  if (!store || typeof store.createOAuthState !== 'function'
    || typeof store.consumeOAuthState !== 'function'
    || typeof store.putEncryptedSecret !== 'function'
    || typeof store.getEncryptedSecret !== 'function'
    || typeof store.deleteEncryptedSecret !== 'function'
    || typeof store.upsertConnectorLink !== 'function'
    || typeof store.appendAuditEvent !== 'function'
    || !vault || typeof vault.seal !== 'function' || typeof vault.open !== 'function'
    || typeof fetchImpl !== 'function' || typeof randomBytesImpl !== 'function' || typeof now !== 'function') {
    fail('GitHub OAuth storage or runtime is not available.', 503, 'github_oauth_not_configured');
  }

  function cookieHeader(signedPayload, maxAgeSeconds) {
    return COOKIE_NAME + '=' + signedPayload
      + '; Path=/; Max-Age=' + maxAgeSeconds
      + '; HttpOnly; Secure; SameSite=Lax';
  }

  function clearCookieHeader() {
    return COOKIE_NAME + '=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax';
  }

  async function githubRequest(url, options = {}) {
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      fail('GitHub could not be reached securely.', 503, 'github_oauth_network_error');
    }
    const data = await readGithubJson(response, 'GitHub');
    if (!response.ok || data.error) {
      const errorCode = typeof data.error === 'string' ? data.error : '';
      if (errorCode === 'bad_verification_code' || errorCode === 'bad_refresh_token'
        || errorCode === 'expired_token' || errorCode === 'incorrect_client_credentials') {
        fail('GitHub authorization expired or was rejected. Reconnect GitHub.', 401, 'github_oauth_reauthorization_required');
      }
      if (response.status === 429 || response.status === 403) {
        fail('GitHub rate limit or permission denied the request.', 503, 'github_oauth_rate_limited_or_forbidden');
      }
      fail('GitHub authorization could not be completed.', 502, 'github_oauth_upstream_error');
    }
    return data;
  }

  async function exchangeCode({ code, verifier }) {
    const body = new URLSearchParams({
      client_id: safeClientId,
      client_secret: safeClientSecret,
      code,
      redirect_uri: safeCallbackUrl.toString(),
      code_verifier: verifier,
    });
    const data = await githubRequest(TOKEN_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    return validateTokenResponse(data, now);
  }

  async function refreshTokens(refreshToken) {
    const body = new URLSearchParams({
      client_id: safeClientId,
      client_secret: safeClientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    const data = await githubRequest(TOKEN_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    return validateTokenResponse(data, now);
  }

  async function verifyGithubIdentity(accessToken) {
    const data = await githubRequest(USER_URL, {
      method: 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: 'Bearer ' + accessToken,
        'x-github-api-version': API_VERSION,
      },
    });
    if (!Number.isSafeInteger(data.id) || data.id < 1
      || typeof data.login !== 'string' || !/^[A-Za-z0-9-]{1,39}$/.test(data.login)) {
      fail('GitHub user identity could not be verified.', 502, 'github_oauth_identity_verification_failed');
    }
    return Object.freeze({ id: data.id, login: data.login });
  }

  const refreshLockTails = new Map();

  async function withRefreshLock(userId, resourceId, action) {
    if (typeof store.withCredentialLock === 'function') {
      return store.withCredentialLock({ userId, resourceId, action });
    }
    const key = userId + ':' + resourceId;
    const previous = refreshLockTails.get(key) || Promise.resolve();
    let unlock;
    const gate = new Promise((resolve) => { unlock = resolve; });
    const tail = previous.catch(() => {}).then(() => gate);
    refreshLockTails.set(key, tail);
    await previous.catch(() => {});
    try {
      return await action(store);
    } finally {
      unlock();
      if (refreshLockTails.get(key) === tail) refreshLockTails.delete(key);
    }
  }

  function sealTokenPair(userId, githubUser, tokenPair) {
    const record = {
      version: 1,
      githubUserId: githubUser.id,
      login: githubUser.login,
      accessToken: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      accessExpiresAt: tokenPair.accessExpiresAt,
      refreshExpiresAt: tokenPair.refreshExpiresAt,
    };
    return {
      encryptedRecord: vault.seal(JSON.stringify(record), secretContext(userId, githubUser.id)),
      expiresAt: tokenPair.accessExpiresAt,
    };
  }

  async function persistTokenPair(userId, githubUser, tokenPair, eventType, summary, storage = store) {
    const sealed = sealTokenPair(userId, githubUser, tokenPair);
    await storage.putEncryptedSecret({
      userId,
      connectorId: 'github',
      resourceId: 'github-user:' + githubUser.id,
      secretKind: 'github_user_tokens',
      encryptedRecord: sealed.encryptedRecord,
      expiresAt: sealed.expiresAt,
    });
    if (eventType) {
      await storage.appendAuditEvent({
        userId,
        connectorId: 'github',
        eventType,
        actionSummary: summary,
        resourceRefs: [{ githubUserId: githubUser.id }],
      });
    }
  }

  async function resolveUserAccessToken({ userId, githubUserId } = {}) {
      const token = await service.getValidUserAccessToken({ userId, githubUserId });
      return {
        accessToken: token.accessToken,
        githubUserId: token.githubUserId,
        expiresAt: token.expiresAt,
      };
  }

  const service = Object.freeze({
    cookieName: COOKIE_NAME,
    clearCookieHeader,

    async start({ userId: userIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      const state = randomBytesImpl(32).toString('base64url');
      const stateHash = createHash('sha256').update(state, 'utf8').digest('hex');
      const verifier = randomBytesImpl(32).toString('base64url');
      const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
      const expiry = now() + STATE_TTL_MS;
      const pkceVerifierRecord = vault.seal(verifier, oauthStateContext(userId, stateHash));
      await store.createOAuthState({
        userId,
        stateHash,
        expiresAt: new Date(expiry).toISOString(),
        pkceVerifierRecord,
      });

      const signedCookie = encodeCookie({
        version: 1,
        userId,
        state,
        expiresAt: expiry,
      }, stateSigningKey);
      const authorizeUrl = new URL(AUTHORIZE_URL);
      authorizeUrl.searchParams.set('client_id', safeClientId);
      authorizeUrl.searchParams.set('redirect_uri', safeCallbackUrl.toString());
      authorizeUrl.searchParams.set('state', state);
      authorizeUrl.searchParams.set('scope', 'offline_access');
      authorizeUrl.searchParams.set('code_challenge', challenge);
      authorizeUrl.searchParams.set('code_challenge_method', 'S256');
      authorizeUrl.searchParams.set('allow_signup', 'false');

      return Object.freeze({
        authorizationUrl: authorizeUrl.toString(),
        setCookie: cookieHeader(signedCookie, Math.floor(STATE_TTL_MS / 1000)),
      });
    },

    async complete({ state: stateInput, code: codeInput, error: providerError, cookieHeader: cookie } = {}) {
      const cookieSession = parseCookie(parseCookieHeader(cookie), stateSigningKey, now);
      if (!cookieSession || !constantTimeTextEqual(cookieSession.state, stateInput)) {
        fail('GitHub callback state did not match this browser session.', 400, 'github_oauth_state_mismatch');
      }
      const userId = cookieSession.userId;
      const stateHash = createHash('sha256').update(cookieSession.state, 'utf8').digest('hex');
      const stateRecord = await store.consumeOAuthState({ userId, stateHash });
      if (!stateRecord || !stateRecord.pkce_verifier_record) {
        fail('GitHub authorization state expired or was already used. Start again.', 400, 'github_oauth_state_expired');
      }
      if (providerError) {
        fail('GitHub authorization was not approved. No connection was created.', 400, 'github_oauth_access_denied');
      }
      if (typeof codeInput !== 'string' || !/^[A-Za-z0-9._-]{1,512}$/.test(codeInput)) {
        fail('GitHub authorization code is missing or invalid.', 400, 'github_oauth_invalid_code');
      }

      const verifier = vault.open(stateRecord.pkce_verifier_record, oauthStateContext(userId, stateHash));
      if (typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) {
        fail('Stored GitHub PKCE verifier was invalid. Start again.', 400, 'github_oauth_invalid_pkce');
      }
      const tokens = await exchangeCode({ code: codeInput, verifier });
      const githubUser = await verifyGithubIdentity(tokens.accessToken);
      const existingLink = await store.getConnectorLink({ userId, connectorId: 'github' });
      const existingGithubUserId = Number(existingLink?.provider_account_id);
      if (existingLink?.connection_state === 'connected_read_only'
        && Number.isSafeInteger(existingGithubUserId) && existingGithubUserId > 0
        && existingGithubUserId !== githubUser.id) {
        fail('This DarkFinMo account is already linked to a different GitHub identity. Disconnect that identity before connecting another account.', 409, 'github_oauth_identity_mismatch');
      }
      await persistTokenPair(userId, githubUser, tokens, null, '');
      await store.upsertConnectorLink({
        userId,
        connectorId: 'github',
        connectionState: 'connected_read_only',
        providerAccountId: String(githubUser.id),
        providerLabel: githubUser.login,
        selectedResources: [],
        permissionSummary: {
          provider: 'GitHub App user authorization',
          mode: 'user_token',
          readOnly: true,
          repositorySelection: 'not_selected',
          appPermissions: ['metadata:read', 'contents:read', 'pull_requests:read', 'checks:read'],
        },
      });
      await store.appendAuditEvent({
        userId,
        connectorId: 'github',
        eventType: 'connect_completed',
        actionSummary: 'Connected GitHub with read-only user authorization',
        resourceRefs: [{ githubUserId: githubUser.id }],
      });
      return Object.freeze({
        connected: true,
        githubUserId: githubUser.id,
        login: githubUser.login,
      });
    },

    async listAccessibleRepositories({ userId: userIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      const link = await store.getConnectorLink({ userId, connectorId: 'github' });
      const githubUserId = Number(link?.provider_account_id);
      if (!Number.isSafeInteger(githubUserId) || githubUserId < 1
        || link?.connection_state !== 'connected_read_only') {
        fail('Connect GitHub before listing repositories.', 401, 'github_oauth_not_connected');
      }
      const token = await service.getValidUserAccessToken({ userId, githubUserId });
      const identity = await verifyGithubIdentity(token.accessToken);
      if (identity.id !== githubUserId || identity.login.toLowerCase() !== String(link.provider_label ?? '').toLowerCase()) {
        fail('The stored GitHub token no longer matches the linked account. Reconnect GitHub.', 403, 'github_oauth_identity_mismatch');
      }
      const headers = {
        accept: 'application/vnd.github+json',
        authorization: 'Bearer ' + token.accessToken,
        'x-github-api-version': API_VERSION,
      };
      const installationsData = await githubRequest('https://api.github.com/user/installations?per_page=100&page=1', {
        method: 'GET',
        headers,
      });
      if (!Array.isArray(installationsData.installations)) {
        fail('GitHub returned an invalid installation list.', 502, 'github_oauth_invalid_upstream_response');
      }
      const installations = installationsData.installations.slice(0, 20);
      const repositories = new Map();
      let wasTruncated = Number(installationsData.total_count) > installations.length
        || installationsData.installations.length > installations.length;
      for (const installation of installations) {
        const installationId = Number(installation?.id);
        if (!Number.isSafeInteger(installationId) || installationId < 1) continue;
        const data = await githubRequest(
          'https://api.github.com/user/installations/' + installationId + '/repositories?per_page=100&page=1',
          { method: 'GET', headers },
        );
        if (!Array.isArray(data.repositories)) {
          fail('GitHub returned an invalid installation repository list.', 502, 'github_oauth_invalid_upstream_response');
        }
        const installationRepositories = data.repositories.slice(0, 100);
        if (Number(data.total_count) > installationRepositories.length || data.repositories.length > installationRepositories.length) {
          wasTruncated = true;
        }
        for (const item of installationRepositories) {
          const id = Number(item?.id);
          const owner = item?.owner?.login;
          const name = item?.name;
          const fullName = item?.full_name;
          if (!Number.isSafeInteger(id) || id < 1
            || typeof owner !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner)
            || typeof name !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(name)
            || typeof fullName !== 'string' || fullName.toLowerCase() !== (owner + '/' + name).toLowerCase()
            || item?.permissions?.pull !== true) continue;
          repositories.set(id, Object.freeze({
            id,
            owner,
            name,
            fullName: owner + '/' + name,
            private: item.private === true,
            defaultBranch: typeof item.default_branch === 'string' ? item.default_branch : null,
            description: typeof item.description === 'string' ? item.description.slice(0, 1000) : null,
            updatedAt: typeof item.updated_at === 'string' ? item.updated_at : null,
            url: typeof item.html_url === 'string' && item.html_url.startsWith('https://github.com/')
              ? item.html_url : null,
            installationId,
            installationAccount: typeof installation.account?.login === 'string'
              ? installation.account.login.slice(0, 100) : null,
          }));
          if (repositories.size >= 500) break;
        }
        if (repositories.size >= 500) {
          wasTruncated = true;
          break;
        }
      }
      return Object.freeze({
        repositories: [...repositories.values()],
        truncated: wasTruncated,
      });
    },

    async listSelectedRepositories({ userId: userIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      return store.listRepositoryGrants({ userId });
    },

    async selectRepository({ userId: userIdInput, repositoryId: repositoryIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      const repositoryId = Number(repositoryIdInput);
      if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) {
        fail('Repository selection ID is invalid.', 400, 'github_oauth_invalid_repository');
      }
      const available = await service.listAccessibleRepositories({ userId });
      const repository = available.repositories.find((item) => item.id === repositoryId);
      if (!repository) {
        fail('The selected repository is not accessible to both this GitHub user and DarkFinMo App.', 403, 'github_oauth_repository_not_accessible');
      }
      const link = await store.getConnectorLink({ userId, connectorId: 'github' });
      const githubUserId = Number(link?.provider_account_id);
      const existingGrants = await store.listRepositoryGrants({ userId });
      if (!existingGrants.some((item) => Number(item.repository_id) === repository.id) && existingGrants.length >= 50) {
        fail('At most 50 repositories can be selected for assistant access.', 409, 'github_oauth_repository_limit_reached');
      }
      const grant = await store.upsertRepositoryGrant({
        userId,
        githubUserId,
        repositoryId: repository.id,
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
      });
      const selected = Array.isArray(link?.selected_resources) ? link.selected_resources : [];
      const nextSelected = [
        ...selected.filter((item) => Number(item?.repositoryId ?? item?.id) !== repository.id),
        { repositoryId: repository.id, fullName: repository.fullName },
      ].slice(0, 50);
      const permissionSummary = link?.permission_summary && typeof link.permission_summary === 'object'
        ? link.permission_summary : {};
      await store.upsertConnectorLink({
        userId,
        connectorId: 'github',
        connectionState: 'connected_read_only',
        providerAccountId: String(githubUserId),
        providerLabel: link?.provider_label ?? null,
        selectedResources: nextSelected,
        permissionSummary: { ...permissionSummary, readOnly: true, selectedRepositoryCount: nextSelected.length },
      });
      await store.appendAuditEvent({
        userId,
        connectorId: 'github',
        eventType: 'scope_updated',
        actionSummary: 'Selected repository for read-only assistant access',
        resourceRefs: [{ repositoryId: repository.id, fullName: repository.fullName }],
      });
      return Object.freeze({
        grantId: grant?.id ?? null,
        repository: {
          id: repository.id,
          owner: repository.owner,
          name: repository.name,
          fullName: repository.fullName,
          private: repository.private,
          defaultBranch: repository.defaultBranch,
          url: repository.url,
        },
      });
    },

    async revokeRepositorySelection({ userId: userIdInput, repositoryId: repositoryIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      const repositoryId = Number(repositoryIdInput);
      if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) {
        fail('Repository selection ID is invalid.', 400, 'github_oauth_invalid_repository');
      }
      const link = await store.getConnectorLink({ userId, connectorId: 'github' });
      const githubUserId = Number(link?.provider_account_id);
      const grants = await store.listRepositoryGrants({ userId });
      const selected = grants.find((item) => Number(item.repository_id) === repositoryId);
      if (!selected) return false;
      const revoked = await store.revokeRepositoryGrant({ userId, grantId: selected.id });
      const resources = Array.isArray(link?.selected_resources) ? link.selected_resources : [];
      const nextSelected = resources.filter((item) => Number(item?.repositoryId ?? item?.id) !== repositoryId);
      const permissionSummary = link?.permission_summary && typeof link.permission_summary === 'object'
        ? link.permission_summary : {};
      await store.upsertConnectorLink({
        userId,
        connectorId: 'github',
        connectionState: 'connected_read_only',
        providerAccountId: String(githubUserId),
        providerLabel: link?.provider_label ?? null,
        selectedResources: nextSelected,
        permissionSummary: { ...permissionSummary, readOnly: true, selectedRepositoryCount: nextSelected.length },
      });
      await store.appendAuditEvent({
        userId,
        connectorId: 'github',
        eventType: 'scope_updated',
        actionSummary: 'Removed repository from read-only assistant access',
        resourceRefs: [{ repositoryId, fullName: selected.repository_full_name }],
      });
      return revoked;
    },

    async getSelectedRepository({ userId: userIdInput, repositoryId: repositoryIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      const repositoryId = Number(repositoryIdInput);
      if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) {
        fail('Repository selection ID is invalid.', 400, 'github_oauth_invalid_repository');
      }
      const link = await store.getConnectorLink({ userId, connectorId: 'github' });
      const githubUserId = Number(link?.provider_account_id);
      const grants = await store.listRepositoryGrants({ userId });
      const selected = grants.find((item) => Number(item.repository_id) === repositoryId);
      if (!selected) fail('This repository has not been selected for DarkFinMo access.', 403, 'github_oauth_repository_not_selected');
      const allowed = await store.assertRepositoryGrant({
        userId,
        githubUserId,
        repositoryId,
        repositoryFullName: selected.repository_full_name,
      });
      if (!allowed) fail('The repository selection is revoked or belongs to another account.', 403, 'github_oauth_repository_not_selected');
      return Object.freeze({
        id: Number(selected.repository_id),
        owner: selected.repository_owner,
        name: selected.repository_name,
        fullName: selected.repository_full_name,
      });
    },

    async getValidUserAccessToken({ userId: userIdInput, githubUserId: githubUserIdInput } = {}) {
      const userId = requireUserId(userIdInput);
      const githubUserId = Number(githubUserIdInput);
      if (!Number.isSafeInteger(githubUserId) || githubUserId < 1) {
        fail('Linked GitHub account identity is invalid.', 400, 'github_oauth_invalid_github_user');
      }
      const resourceId = 'github-user:' + githubUserId;
      const result = await withRefreshLock(userId, resourceId, async (credentialStore = store) => {
        // Re-read credentials only after acquiring the cross-process lock. A
        // concurrent request may already have refreshed and rotated the pair.
        const row = await credentialStore.getEncryptedSecret({
          userId,
          connectorId: 'github',
          resourceId,
          secretKind: 'github_user_tokens',
        });
        if (!row?.encrypted_record) {
          fail('GitHub is not connected to this DarkFinMo account.', 401, 'github_oauth_not_connected');
        }
        const raw = vault.open(row.encrypted_record, secretContext(userId, githubUserId));
        const current = parseStoredTokens(raw, githubUserId);
        const expiry = Date.parse(current.accessExpiresAt);
        if (expiry > now() + 60_000) {
          return Object.freeze({
            accessToken: current.accessToken,
            githubUserId,
            expiresAt: current.accessExpiresAt,
            refreshed: false,
            expectedLogin: current.login,
          });
        }
        if (Date.parse(current.refreshExpiresAt) <= now()) {
          fail('GitHub refresh token expired. Reconnect GitHub.', 401, 'github_oauth_reauthorization_required');
        }

        // Persist GitHub's one-time rotated refresh token before any follow-up
        // identity request. This preserves it if GitHub has a transient error
        // after rotating and invalidating the previous refresh token.
        const tokens = await refreshTokens(current.refreshToken);
        const expectedIdentity = { id: githubUserId, login: current.login };
        await persistTokenPair(
          userId,
          expectedIdentity,
          tokens,
          'credential_rotated',
          'Rotated GitHub user access and refresh tokens',
          credentialStore,
        );
        return Object.freeze({
          accessToken: tokens.accessToken,
          githubUserId,
          expiresAt: tokens.accessExpiresAt,
          refreshed: true,
          expectedLogin: current.login,
        });
      });

      // The replacement pair is durable before this independent identity
      // check. On a transient GitHub /user outage the next request can retry
      // verification without losing the newly rotated refresh token.
      if (result.refreshed) {
        const identity = await verifyGithubIdentity(result.accessToken);
        if (identity.id !== githubUserId || identity.login.toLowerCase() !== result.expectedLogin.toLowerCase()) {
          await store.deleteEncryptedSecret({
            userId,
            connectorId: 'github',
            resourceId,
            secretKind: 'github_user_tokens',
          });
          const link = await store.getConnectorLink({ userId, connectorId: 'github' });
          await store.upsertConnectorLink({
            userId,
            connectorId: 'github',
            connectionState: 'error',
            providerAccountId: String(githubUserId),
            providerLabel: link?.provider_label ?? result.expectedLogin,
            selectedResources: [],
            permissionSummary: { readOnly: true, reauthorizationRequired: true },
          });
          await store.appendAuditEvent({
            userId,
            connectorId: 'github',
            eventType: 'connect_failed',
            actionSummary: 'Refreshed GitHub token identity did not match the linked account',
            resourceRefs: [{ githubUserId }],
          });
          fail('Refreshed GitHub token identity changed. Reconnect GitHub.', 403, 'github_oauth_identity_mismatch');
        }
      }
      return Object.freeze({
        accessToken: result.accessToken,
        githubUserId,
        expiresAt: result.expiresAt,
      });
    },
    resolveUserAccessToken,

    redirectUrl(status) {
      const target = new URL(safeAppUrl);
      target.searchParams.set('connector', 'github');
      target.searchParams.set('status', status === 'connected' ? 'connected' : 'error');
      return target.toString();
    },
  });
  return service;
}
