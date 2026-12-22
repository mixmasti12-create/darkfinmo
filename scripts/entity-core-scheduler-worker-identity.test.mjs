import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  createEntityCoreSchedulerWorkerIdentityVerifier,
  EntityCoreSchedulerWorkerIdentityError,
} from "../src/entity-core-scheduler-worker-identity.mjs";

const NOW = Date.parse("2026-12-22T10:00:00.000Z");
const WORKER_ID = "worker.data-scout.primary";
const KEY_ID = "worker-key.data-scout.primary";
const TOKEN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DOMAIN = "darkfinmo-worker-credential.v1\n";

function fixture(overrides = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const identity = {
    keyId: KEY_ID,
    workerId: WORKER_ID,
    status: "active",
    publicKey,
    credentialVersion: 4,
    agentIds: ["data-scout"],
    ...overrides.identity,
  };
  const consumed = new Set();
  const calls = { registry: 0, consume: 0 };
  const verifier = createEntityCoreSchedulerWorkerIdentityVerifier({
    now: () => NOW,
    resolveWorkerIdentity: async keyId => {
      calls.registry += 1;
      assert.equal(keyId, KEY_ID);
      return overrides.resolveIdentity ? overrides.resolveIdentity(identity) : identity;
    },
    consumeCredential: async request => {
      calls.consume += 1;
      if (overrides.consumeError) throw new Error("replay store offline");
      const key = request.keyId + ":" + request.credentialId;
      if (consumed.has(key)) return false;
      consumed.add(key);
      return true;
    },
  });
  function issue(claimOverrides = {}) {
    const payload = {
      iss: "darkfinmo-worker-authority",
      aud: "darkfinmo-entity-core-scheduler",
      kid: KEY_ID,
      sub: WORKER_ID,
      jti: TOKEN_ID,
      iat: Math.floor(NOW / 1000) - 1,
      exp: Math.floor(NOW / 1000) + 120,
      credentialVersion: 4,
      ...claimOverrides,
    };
    const segment = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const signature = sign(null, Buffer.from(DOMAIN + segment, "utf8"), privateKey).toString("base64url");
    return "dfw1." + segment + "." + signature;
  }
  return { verifier, issue, calls, identity, consumed };
}

test("verifies a short-lived Ed25519 credential and derives role scope from the trusted registry", async () => {
  const value = fixture();
  const principal = await value.verifier.verify(value.issue());
  assert.deepEqual(principal, {
    workerId: WORKER_ID,
    keyId: KEY_ID,
    credentialId: TOKEN_ID,
    credentialVersion: 4,
    authorizedAgentIds: ["data-scout"],
    authenticatedAt: new Date(NOW).toISOString(),
    expiresAt: new Date(NOW + 119_000).toISOString(),
  });
  assert.equal(value.calls.registry, 1);
  assert.equal(value.calls.consume, 1);
});

test("rejects a caller-modified worker identity without consuming the credential", async () => {
  const value = fixture();
  const token = value.issue({ sub: "worker.risk-auditor" });
  await assert.rejects(value.verifier.verify(token), error =>
    error instanceof EntityCoreSchedulerWorkerIdentityError && error.code === "worker_identity_revoked");
  assert.equal(value.calls.consume, 0);
});

test("rejects tampered signatures before credential consumption", async () => {
  const value = fixture();
  const token = value.issue();
  const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
  await assert.rejects(value.verifier.verify(tampered), error =>
    error instanceof EntityCoreSchedulerWorkerIdentityError
      && error.code === "worker_credential_signature_invalid");
  assert.equal(value.calls.consume, 0);
});

test("rejects unknown, revoked and version-rotated registry identities", async () => {
  const unknown = fixture({ resolveIdentity: () => null });
  await assert.rejects(unknown.verifier.verify(unknown.issue()), error => error?.code === "worker_identity_unknown");

  const revoked = fixture({ identity: { status: "revoked" } });
  await assert.rejects(revoked.verifier.verify(revoked.issue()), error => error?.code === "worker_identity_inactive");

  const rotated = fixture({ identity: { credentialVersion: 5 } });
  await assert.rejects(rotated.verifier.verify(rotated.issue()), error => error?.code === "worker_identity_revoked");
});

test("rejects expired, future-issued and overlong credentials", async () => {
  const expired = fixture();
  await assert.rejects(
    expired.verifier.verify(expired.issue({ iat: Math.floor(NOW / 1000) - 600, exp: Math.floor(NOW / 1000) - 20 })),
    error => error?.code === "worker_credential_expired",
  );

  const future = fixture();
  await assert.rejects(
    future.verifier.verify(future.issue({ iat: Math.floor(NOW / 1000) + 60 })),
    error => error?.code === "worker_credential_expired",
  );

  const longLived = fixture();
  await assert.rejects(
    longLived.verifier.verify(longLived.issue({ exp: Math.floor(NOW / 1000) + 900 })),
    error => error?.code === "worker_credential_expired",
  );
});

test("rejects unsupported employee roles and duplicate role grants in the trusted registry", async () => {
  const unsupported = fixture({ identity: { agentIds: ["evolution-agent"] } });
  await assert.rejects(
    unsupported.verifier.verify(unsupported.issue()),
    error => error?.code === "worker_role_not_authorized",
  );

  const duplicate = fixture({ identity: { agentIds: ["data-scout", "data-scout"] } });
  await assert.rejects(
    duplicate.verifier.verify(duplicate.issue()),
    error => error?.code === "worker_role_not_authorized",
  );
});

test("credential replay is rejected by the mandatory one-use reservation", async () => {
  const value = fixture();
  await value.verifier.verify(value.issue());
  await assert.rejects(
    value.verifier.verify(value.issue()),
    error => error?.code === "worker_credential_replayed",
  );
  assert.equal(value.calls.consume, 2);
});

test("registry and replay-store outages fail closed", async () => {
  const registryDown = createEntityCoreSchedulerWorkerIdentityVerifier({
    now: () => NOW,
    resolveWorkerIdentity: async () => { throw new Error("database unavailable"); },
    consumeCredential: async () => true,
  });
  const valid = fixture();
  await assert.rejects(
    registryDown.verify(valid.issue()),
    error => error?.code === "worker_identity_unavailable",
  );

  const replayDown = fixture({ consumeError: true });
  await assert.rejects(
    replayDown.verifier.verify(replayDown.issue()),
    error => error?.code === "worker_credential_replay_store_unavailable",
  );
});

test("rejects missing replay protection and malformed credential formats", async () => {
  assert.throws(
    () => createEntityCoreSchedulerWorkerIdentityVerifier({
      resolveWorkerIdentity: async () => null,
    }),
    error => error?.code === "invalid_worker_identity_config",
  );
  const value = fixture();
  for (const malformed of ["", "worker-id", "dfw1.payload", "dfw2.payload.signature", "dfw1..signature"]) {
    await assert.rejects(value.verifier.verify(malformed));
  }
});
