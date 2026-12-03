import { createCipheriv, createDecipheriv, createPublicKey, randomBytes, verify as verifySignature } from 'node:crypto';

const TOKEN_LIMIT = 16 * 1024;
const JWKS_LIMIT = 64 * 1024;
const CACHE_MS = 300_000;
const SKEW_SECONDS = 30;
const SECRET_LIMIT = 8192;

function reject(message, statusCode = 401) {
  const error = new Error(message);
  error.code = 'connector_security_rejected';
  error.statusCode = statusCode;
  throw error;
}

function decodePart(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) reject('Malformed token.');
  const bytes = Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (bytes.toString('base64url') !== value) reject('Malformed token.');
  return bytes;
}

function decodeJson(value) {
  const bytes = decodePart(value);
  if (bytes.length > 8192) reject('Token segment too large.');
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) reject('Malformed token claims.');
    return parsed;
  } catch {
    reject('Malformed token claims.');
  }
}

function httpsUrl(value) {
  let parsed;
  try { parsed = new URL(value); } catch { reject('Invalid trusted URL.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) reject('Trusted URL must use HTTPS.');
  return parsed.toString();
}

export function readBearerToken(header) {
  if (typeof header !== 'string' || header.length > TOKEN_LIMIT + 16) return null;
  const match = header.match(/^Bearer ([A-Za-z0-9._-]+)$/i);
  return match && match[1].length <= TOKEN_LIMIT ? match[1] : null;
}

export function createNeonSessionVerifier({ jwksUrl, issuer, expectedAudiences = [], fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  if (!jwksUrl || !issuer || typeof fetchImpl !== 'function') return null;
  const keyUrl = httpsUrl(jwksUrl);
  const expectedIssuer = new URL(httpsUrl(issuer)).origin;
  const audiencesAllowed = new Set([expectedIssuer, ...expectedAudiences.filter((value) => typeof value === 'string' && value.trim())]);
  let jwksCache = null;

  async function keys(refresh = false) {
    if (!refresh && jwksCache && jwksCache.until > now()) return jwksCache.value;
    let response;
    try {
      response = await fetchImpl(keyUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    } catch { reject('Neon Auth key service unavailable.', 503); }
    if (!response || !response.ok) reject('Neon Auth key service unavailable.', 503);
    let document;
    try {
      const raw = await response.text();
      if (Buffer.byteLength(raw) > JWKS_LIMIT) reject('Neon Auth key response too large.', 503);
      document = JSON.parse(raw);
    } catch { reject('Invalid Neon Auth key response.', 503); }
    if (!document || !Array.isArray(document.keys) || document.keys.length < 1 || document.keys.length > 100) reject('Invalid Neon Auth key response.', 503);
    const result = new Map();
    for (const key of document.keys) {
      if (!key || typeof key.kid !== 'string' || !key.kid || key.kid.length > 256) continue;
      if (result.has(key.kid)) reject('Duplicate Neon Auth key identifier.', 503);
      result.set(key.kid, key);
    }
    jwksCache = { value: result, until: now() + CACHE_MS };
    return result;
  }

  return async function verifySession(token) {
    if (typeof token !== 'string' || !token || token.length > TOKEN_LIMIT) reject('Invalid bearer token.');
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => !part)) reject('Invalid bearer token.');
    const header = decodeJson(parts[0]);
    const claims = decodeJson(parts[1]);
    const allowedHeaderFields = new Set(['alg', 'typ', 'kid']);
    if (Object.keys(header).some((field) => !allowedHeaderFields.has(field))) reject('Unsupported token header field.');
    if ((header.typ !== undefined && header.typ !== 'JWT') || header.alg !== 'EdDSA' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 256) reject('Token algorithm not allowed.');
    const signature = decodePart(parts[2]);
    if (signature.length !== 64) reject('Invalid token signature.');
    let jwk = (await keys()).get(header.kid);
    if (!jwk) jwk = (await keys(true)).get(header.kid);
    if (!jwk || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string' || (jwk.use && jwk.use !== 'sig') || (jwk.alg && jwk.alg !== 'EdDSA') || ('d' in jwk) || (jwk.key_ops !== undefined && (!Array.isArray(jwk.key_ops) || !jwk.key_ops.includes('verify')))) reject('Untrusted token signing key.');
    let key;
    try { key = createPublicKey({ key: jwk, format: 'jwk' }); } catch { reject('Invalid token signing key.'); }
    const signed = Buffer.from(parts[0] + '.' + parts[1], 'ascii');
    let valid = false;
    try { valid = verifySignature(null, signed, key, signature); } catch { valid = false; }
    if (!valid) reject('Invalid token signature.');
    const current = Math.floor(now() / 1000);
    if (claims.iss !== expectedIssuer) reject('Invalid token issuer.');
    if (typeof claims.sub !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub)) reject('Invalid token subject.');
    if (!Number.isFinite(claims.exp) || claims.exp <= current) reject('Expired token.');
    if (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > current + SKEW_SECONDS)) reject('Token not active.');
    if (claims.iat !== undefined && (!Number.isFinite(claims.iat) || claims.iat > current + SKEW_SECONDS)) reject('Invalid token issue time.');
    if (claims.aud !== undefined) {
      const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!audience.some((item) => audiencesAllowed.has(item))) reject('Invalid token audience.');
    }
    return Object.freeze({ userId: claims.sub, issuer: expectedIssuer, expiresAt: claims.exp });
  };
}

export function decodeConnectorEncryptionKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.trim())) reject('Encryption key must be base64 encoded.');
  const encoded = value.trim();
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) reject('Encryption key must contain exactly 32 bytes.');
  return key;
}

function vaultField(value, bytes, maximum) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) reject('Invalid secret record.');
  const decoded = Buffer.from(value, 'base64');
  if (!decoded.length || decoded.length > maximum || decoded.toString('base64') !== value || (bytes && decoded.length !== bytes)) {
    reject('Invalid secret record.');
  }
  return decoded;
}

function connectorAssociatedData(context, keyVersion) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) {
    reject('Connector secret owner and resource context are required.');
  }
  const fields = ['ownerId', 'connectorId', 'resourceId'].map((field) => context[field]);
  if (fields.some((value) => typeof value !== 'string' || !value.trim() || value.length > 256 || value.includes('\0'))) {
    reject('Connector secret owner and resource context are required.');
  }
  return Buffer.from([
    'darkfinmo:connector-secret:v2',
    keyVersion,
    ...fields,
  ].join('\0'), 'utf8');
}

/**
 * AES-256-GCM credential vault.
 * AAD binds each ciphertext to its authenticated owner, connector and selected
 * resource. The versioned key ring supports controlled rotation without
 * rewriting existing records before the old key is retired.
 */
export function createConnectorSecretVault({
  keys,
  activeKeyVersion,
  key,
  keyVersion = 'v1',
  randomBytesImpl = randomBytes,
  now = () => new Date(),
} = {}) {
  const suppliedKeys = keys || (key ? { [keyVersion]: key } : null);
  if (!suppliedKeys || typeof suppliedKeys !== 'object' || Array.isArray(suppliedKeys)) {
    reject('A connector vault key ring is required.');
  }
  const activeVersion = activeKeyVersion || keyVersion;
  if (typeof activeVersion !== 'string' || !/^[A-Za-z0-9._-]{1,32}$/.test(activeVersion)) reject('Invalid active vault key version.');
  if (typeof randomBytesImpl !== 'function' || typeof now !== 'function') reject('Vault nonce and clock functions are required.');

  const keyring = new Map();
  for (const [version, suppliedKey] of Object.entries(suppliedKeys)) {
    if (!/^[A-Za-z0-9._-]{1,32}$/.test(version)) reject('Invalid vault key version.');
    const bytes = Buffer.isBuffer(suppliedKey)
      ? Buffer.from(suppliedKey)
      : decodeConnectorEncryptionKey(suppliedKey);
    if (bytes.length !== 32) reject('Vault keys must contain exactly 32 bytes.');
    keyring.set(version, bytes);
  }
  if (!keyring.has(activeVersion)) reject('Active vault key version is unavailable.');

  return Object.freeze({
    seal(secret, context) {
      if (typeof secret !== 'string' || !secret || secret.length > SECRET_LIMIT) reject('Secret empty or too large.');
      const aad = connectorAssociatedData(context, activeVersion);
      const iv = randomBytesImpl(12);
      if (!Buffer.isBuffer(iv) || iv.length !== 12) reject('Secure nonce unavailable.');
      const cipher = createCipheriv('aes-256-gcm', keyring.get(activeVersion), iv, { authTagLength: 16 });
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
      return Object.freeze({
        version: 2,
        algorithm: 'aes-256-gcm',
        keyVersion: activeVersion,
        iv: iv.toString('base64'),
        authTag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
        createdAt: now().toISOString(),
      });
    },
    open(record, context) {
      if (!record || typeof record !== 'object' || Array.isArray(record) || record.version !== 2 || record.algorithm !== 'aes-256-gcm') {
        reject('Incompatible secret record.');
      }
      const recordKeyVersion = record.keyVersion;
      const secretKey = keyring.get(recordKeyVersion);
      if (!secretKey) reject('Unknown vault key version.');
      const aad = connectorAssociatedData(context, recordKeyVersion);
      const iv = vaultField(record.iv, 12, 12);
      const tag = vaultField(record.authTag, 16, 16);
      const ciphertext = vaultField(record.ciphertext, null, SECRET_LIMIT * 4);
      try {
        const decipher = createDecipheriv('aes-256-gcm', secretKey, iv, { authTagLength: 16 });
        decipher.setAAD(aad);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      } catch {
        reject('Secret authentication failed.');
      }
    },
  });
}
