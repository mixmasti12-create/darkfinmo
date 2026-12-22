/**
 * Server-side verification of short-lived, one-use Entity Core worker credentials.
 *
 * The resolver and replay consumer are trusted composition-root dependencies:
 * the resolver reads an active key/worker/role record from a server-owned
 * registry, and the consumer atomically reserves each credential ID. Neither
 * dependency may be supplied by an HTTP request or an untrusted capability.
 *
 * Credentials use Ed25519 only. A worker ID is derived from the verified
 * registry record; callers never choose the persisted worker identity.
 */
import { createPublicKey, verify as verifySignature } from "node:crypto";

export const ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA =
  "entity-core.scheduler-worker-identity.v1";

export const ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS = Object.freeze({
  maxCredentialBytes: 8_192,
  maxCredentialLifetimeSeconds: 300,
  maxClockSkewSeconds: 15,
  maxAgentRoles: 5,
});

const ISSUER = "darkfinmo-worker-authority";
const AUDIENCE = "darkfinmo-entity-core-scheduler";
const DOMAIN = "darkfinmo-worker-credential.v1\n";
const WORKER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AGENT_IDS = new Set([
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
]);

export class EntityCoreSchedulerWorkerIdentityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EntityCoreSchedulerWorkerIdentityError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EntityCoreSchedulerWorkerIdentityError(code, message);
}

function plainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    fail("invalid_worker_credential", field + " must be a plain object.");
  }
  return value;
}

function decodeSegment(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    fail("invalid_worker_credential", field + " is not canonical base64url.");
  }
  let bytes;
  try { bytes = Buffer.from(value, "base64url"); }
  catch { fail("invalid_worker_credential", field + " could not be decoded."); }
  if (!bytes.length || bytes.toString("base64url") !== value) {
    fail("invalid_worker_credential", field + " is not canonical base64url.");
  }
  return bytes;
}

function parsePayload(segment) {
  const bytes = decodeSegment(segment, "credential payload");
  let value;
  try { value = JSON.parse(bytes.toString("utf8")); }
  catch { fail("invalid_worker_credential", "Credential payload is not valid UTF-8 JSON."); }
  return plainObject(value, "credential payload");
}

function normalizeIdentityRecord(value, expectedKeyId) {
  const identity = plainObject(value, "worker identity registry record");
  const keyId = identity.keyId;
  const workerId = identity.workerId;
  if (identity.status !== "active"
    || typeof keyId !== "string" || !KEY_ID.test(keyId) || keyId !== expectedKeyId
    || typeof workerId !== "string" || !WORKER_ID.test(workerId)
    || !Number.isSafeInteger(identity.credentialVersion) || identity.credentialVersion < 1
    || !Array.isArray(identity.agentIds) || identity.agentIds.length < 1
    || identity.agentIds.length > ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS.maxAgentRoles) {
    fail("worker_identity_inactive", "The worker registry record is inactive or malformed.");
  }
  const agentIds = [...new Set(identity.agentIds)];
  if (agentIds.length !== identity.agentIds.length
    || agentIds.some((agentId) => typeof agentId !== "string" || !AGENT_IDS.has(agentId))) {
    fail("worker_role_not_authorized", "The worker registry contains an unsupported or duplicate employee role.");
  }

  let publicKey;
  try { publicKey = createPublicKey(identity.publicKey); }
  catch { fail("worker_identity_key_invalid", "The worker registry public key is invalid."); }
  if (publicKey.asymmetricKeyType !== "ed25519") {
    fail("worker_identity_key_invalid", "Worker identity keys must use Ed25519.");
  }
  return Object.freeze({
    keyId,
    workerId,
    publicKey,
    credentialVersion: identity.credentialVersion,
    agentIds: Object.freeze(agentIds),
  });
}

/**
 * Create a verifier using trusted server-owned registry and replay-store
 * adapters. consumeCredential must atomically return true only once for the
 * (keyId, credentialId) pair and retain that reservation through expiresAt.
 */
export function createEntityCoreSchedulerWorkerIdentityVerifier(options) {
  plainObject(options, "worker identity verifier options");
  if (typeof options.resolveWorkerIdentity !== "function"
    || typeof options.consumeCredential !== "function") {
    fail("invalid_worker_identity_config",
      "A trusted identity-registry resolver and atomic credential replay consumer are required.");
  }
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const maxLifetime = options.maxCredentialLifetimeSeconds
    ?? ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS.maxCredentialLifetimeSeconds;
  const clockSkew = options.clockSkewSeconds
    ?? ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS.maxClockSkewSeconds;
  if (!Number.isSafeInteger(maxLifetime) || maxLifetime < 1
    || maxLifetime > ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS.maxCredentialLifetimeSeconds
    || !Number.isSafeInteger(clockSkew) || clockSkew < 0
    || clockSkew > ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS.maxClockSkewSeconds) {
    fail("invalid_worker_identity_config", "Worker credential lifetime or clock-skew bounds are invalid.");
  }

  return Object.freeze({
    schema: ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_SCHEMA,
    async verify(credential) {
      if (typeof credential !== "string"
        || Buffer.byteLength(credential, "utf8") > ENTITY_CORE_SCHEDULER_WORKER_IDENTITY_LIMITS.maxCredentialBytes) {
        fail("invalid_worker_credential", "A bounded signed worker credential is required.");
      }
      const parts = credential.split(".");
      if (parts.length !== 3 || parts[0] !== "dfw1") {
        fail("invalid_worker_credential", "Worker credential format or version is unsupported.");
      }
      const payloadBytes = decodeSegment(parts[1], "credential payload");
      const signature = decodeSegment(parts[2], "credential signature");
      if (signature.length !== 64) fail("invalid_worker_credential", "Ed25519 signatures must contain 64 bytes.");
      const payload = parsePayload(parts[1]);
      const allowedKeys = ["aud", "credentialVersion", "exp", "iat", "iss", "jti", "kid", "sub"];
      if (Object.keys(payload).sort().join(",") !== allowedKeys.sort().join(",")) {
        fail("invalid_worker_credential", "Worker credential contains missing or unsupported claims.");
      }
      if (payload.iss !== ISSUER || payload.aud !== AUDIENCE
        || typeof payload.kid !== "string" || !KEY_ID.test(payload.kid)
        || typeof payload.sub !== "string" || !WORKER_ID.test(payload.sub)
        || typeof payload.jti !== "string" || !UUID.test(payload.jti)
        || !Number.isSafeInteger(payload.iat) || !Number.isSafeInteger(payload.exp)
        || !Number.isSafeInteger(payload.credentialVersion) || payload.credentialVersion < 1) {
        fail("invalid_worker_credential", "Worker credential claims are invalid.");
      }

      const timestamp = now();
      const nowMs = timestamp instanceof Date ? timestamp.getTime() : timestamp;
      if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
        fail("invalid_worker_identity_clock", "The worker identity verifier clock is invalid.");
      }
      const nowSeconds = Math.floor(nowMs / 1000);
      if (payload.iat > nowSeconds + clockSkew
        || payload.exp <= nowSeconds - clockSkew
        || payload.exp <= payload.iat
        || payload.exp - payload.iat > maxLifetime) {
        fail("worker_credential_expired", "Worker credential is expired, not yet valid, or exceeds its permitted lifetime.");
      }

      let resolved;
      try { resolved = await options.resolveWorkerIdentity(payload.kid); }
      catch { fail("worker_identity_unavailable", "The trusted worker identity registry could not be read."); }
      if (!resolved) fail("worker_identity_unknown", "Worker credential key is not registered.");
      const identity = normalizeIdentityRecord(resolved, payload.kid);
      if (identity.workerId !== payload.sub
        || identity.credentialVersion !== payload.credentialVersion) {
        fail("worker_identity_revoked", "Worker credential does not match the active registry identity version.");
      }

      const signedBytes = Buffer.from(DOMAIN + parts[1], "utf8");
      let signatureValid = false;
      try { signatureValid = verifySignature(null, signedBytes, identity.publicKey, signature); }
      catch { signatureValid = false; }
      if (!signatureValid) fail("worker_credential_signature_invalid", "Worker credential signature verification failed.");

      const expiresAt = new Date(payload.exp * 1000).toISOString();
      let consumed = false;
      try {
        consumed = await options.consumeCredential(Object.freeze({
          keyId: identity.keyId,
          workerId: identity.workerId,
          credentialId: payload.jti.toLowerCase(),
          expiresAt,
        })) === true;
      } catch {
        fail("worker_credential_replay_store_unavailable", "The trusted one-use credential store could not confirm replay protection.");
      }
      if (!consumed) fail("worker_credential_replayed", "Worker credential has already been consumed.");

      return Object.freeze({
        workerId: identity.workerId,
        keyId: identity.keyId,
        credentialId: payload.jti.toLowerCase(),
        credentialVersion: identity.credentialVersion,
        authorizedAgentIds: identity.agentIds,
        authenticatedAt: new Date(nowMs).toISOString(),
        expiresAt,
      });
    },
  });
}
