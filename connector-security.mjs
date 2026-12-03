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
    if (header.alg !== 'EdDSA' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 256) reject('Token algorithm not allowed.');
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
    if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 160) reject('Invalid token subject.');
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

export function createConnectorSecretVault({ key, keyVersion = 'v1', randomBytesImpl = randomBytes, now = () => new Date() } = {}) {
  const secretKey = Buffer.from(key || []);
  if (secretKey.length !== 32) reject('Vault key must contain exactly 32 bytes.');
  if (typeof keyVersion !== 'string' || !/^[A-Za-z0-9._-]{1,32}$/.test(keyVersion)) reject('Invalid vault key version.');
  const aad = Buffer.from('darkfinmo:connector-secret:v1:' + keyVersion, 'utf8');
  return Object.freeze({
    seal(secret) {
      if (typeof secret !== 'string' || !secret || secret.length > SECRET_LIMIT) reject('Secret empty or too large.');
      const iv = randomBytesImpl(12);
      if (!Buffer.isBuffer(iv) || iv.length !== 12) reject('Secure nonce unavailable.');
      const cipher = createCipheriv('aes-256-gcm', secretKey, iv);
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
      return Object.freeze({ version: 1, algorithm: 'aes-256-gcm', keyVersion, iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64'), createdAt: now().toISOString() });
    },
    open(record) {
      if (!record || record.version !== 1 || record.algorithm !== 'aes-256-gcm' || record.keyVersion !== keyVersion) reject('Incompatible secret record.');
      const iv = Buffer.from(record.iv || '', 'base64');
      const tag = Buffer.from(record.authTag || '', 'base64');
      const ciphertext = Buffer.from(record.ciphertext || '', 'base64');
      if (iv.length !== 12 || tag.length !== 16 || ciphertext.length > SECRET_LIMIT * 4) reject('Invalid secret record.');
      try {
        const decipher = createDecipheriv('aes-256-gcm', secretKey, iv);
        decipher.setAAD(aad);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      } catch { reject('Secret authentication failed.'); }
    },
  });
}
