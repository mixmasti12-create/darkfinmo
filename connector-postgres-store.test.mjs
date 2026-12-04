import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresConnectorStore } from "./connector-postgres-store.mjs";

const userId = "123e4567-e89b-42d3-a456-426614174000";
const stateHash = "a".repeat(64);
const fixedNow = () => new Date("2026-12-03T12:00:00.000Z");
const encryptedRecord = Object.freeze({
  version: 2, algorithm: "aes-256-gcm", keyVersion: "v1",
  iv: Buffer.alloc(12, 1).toString("base64"),
  authTag: Buffer.alloc(16, 2).toString("base64"),
  ciphertext: Buffer.from("encrypted-only").toString("base64"),
});

function fakePool({ respond = () => ({ rows: [], rowCount: 0 }), throwOn = null } = {}) {
  const calls = [];
  let released = 0;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql).trim(), params });
      if (throwOn && String(sql).includes(throwOn)) throw new Error("database error with hidden details");
      return respond(String(sql).trim(), params, calls.length);
    },
    release() { released += 1; },
  };
  return { calls, get released() { return released; }, pool: { async connect() { return client; } } };
}


test("credential refresh lock holds one RLS transaction for re-read, rotation and audit", async () => {
  const db = fakePool({ respond: (sql) => {
    if (sql.startsWith("SELECT encrypted_record")) return { rows: [{ encrypted_record: encryptedRecord }], rowCount: 1 };
    if (sql.startsWith("INSERT")) return { rows: [{ id: "audit-locked" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  const result = await store.withCredentialLock({
    userId, resourceId: "github-user:24680",
    action: async (locked) => {
      const current = await locked.getEncryptedSecret({
        connectorId: "github", resourceId: "github-user:24680", secretKind: "github_user_tokens",
      });
      assert.ok(current.encrypted_record);
      await locked.putEncryptedSecret({
        connectorId: "github", resourceId: "github-user:24680", secretKind: "github_user_tokens",
        encryptedRecord, expiresAt: "2026-12-03T20:00:00.000Z",
      });
      await locked.appendAuditEvent({
        connectorId: "github", eventType: "credential_rotated",
        actionSummary: "Rotated GitHub credentials",
        resourceRefs: [{ githubUserId: 24680 }],
      });
      return "refreshed";
    },
  });
  assert.equal(result, "refreshed");
  const sql = db.calls.map((call) => call.sql).join("\n");
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended/);
  assert.match(sql, /SELECT encrypted_record/);
  assert.match(sql, /INSERT INTO public\.user_connector_secrets/);
  assert.match(sql, /INSERT INTO public\.user_connector_audit_events/);
  assert.equal(db.calls[0].sql, "BEGIN");
  assert.equal(db.calls.at(-1).sql, "COMMIT");
  assert.equal(db.calls.filter((call) => call.sql === "BEGIN").length, 1);
  assert.equal(db.calls.filter((call) => call.sql === "COMMIT").length, 1);
});

test("every operation enters the connector role and transaction-local verified subject", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("INSERT") ? { rows: [{ id: "state-1" }], rowCount: 1 } : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  await store.createOAuthState({ userId, stateHash, expiresAt: "2026-12-03T12:05:00.000Z", pkceVerifierRecord: encryptedRecord });
  assert.deepEqual(db.calls.slice(0, 3).map((call) => call.sql), [
    "BEGIN", "SET LOCAL ROLE darkfinmo_connector_service", "SELECT set_config('request.jwt.claims', $1, true)",
  ]);
  assert.match(db.calls[3].sql, /INSERT INTO public\.user_connector_oauth_states/);
  assert.match(db.calls[3].sql, /pkce_verifier_record/);
  assert.deepEqual(JSON.parse(db.calls[2].params[0]), { sub: userId, role: "authenticated" });
  assert.equal(db.calls[3].params[0], stateHash);
  assert.equal(db.calls[3].params[1], JSON.stringify(encryptedRecord));
  assert.equal(db.calls.at(-1).sql, "COMMIT");
  assert.equal(db.released, 1);
  await assert.rejects(store.createOAuthState({ userId: "not-a-uuid", stateHash, expiresAt: "2026-12-03T12:05:00.000Z", pkceVerifierRecord: encryptedRecord }), /UUID/);
});

test("OAuth state is consumed once and the update checks account, expiry and unused state", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("UPDATE") ? { rows: [{ id: "state-1", pkce_verifier_record: encryptedRecord }], rowCount: 1 } : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  assert.deepEqual(await store.consumeOAuthState({ userId, stateHash }), { id: "state-1", pkce_verifier_record: encryptedRecord });
  const update = db.calls.find((call) => call.sql.startsWith("UPDATE"));
  assert.match(update.sql, /user_id = public\.current_user_id\(\)/);
  assert.match(update.sql, /consumed_at IS NULL/);
  assert.match(update.sql, /expires_at > now\(\)/);
  assert.deepEqual(update.params, [stateHash]);
  const empty = fakePool();
  assert.equal(await createPostgresConnectorStore({ pool: empty.pool }).consumeOAuthState({ userId, stateHash }), null);
});

test("encrypted credential records are parameterized; no plaintext token field is stored or returned", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("INSERT") ? { rows: [{ id: "secret-1", secret_kind: "github_user_tokens" }], rowCount: 1 } : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  const row = await store.putEncryptedSecret({
    userId, connectorId: "github", resourceId: "github:1234", secretKind: "github_user_tokens", encryptedRecord,
  });
  assert.equal(row.id, "secret-1");
  const insert = db.calls.find((call) => call.sql.startsWith("INSERT"));
  assert.match(insert.sql, /encrypted_record/);
  assert.equal(insert.params[3], JSON.stringify(encryptedRecord));
  assert.equal(Object.hasOwn(row, "accessToken"), false);
  await assert.rejects(store.putEncryptedSecret({
    userId, connectorId: "github", resourceId: "github:1234", secretKind: "render_api_key", encryptedRecord,
  }), /does not match/);
  await assert.rejects(store.putEncryptedSecret({
    userId, connectorId: "github", resourceId: "github:1234", secretKind: "github_user_tokens",
    encryptedRecord: { version: 1, ciphertext: "plaintext" },
  }), /AES-256-GCM/);
});

test("repository grants are tied to the verified account and reject inconsistent repository labels", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("INSERT") ? { rows: [{ id: "grant-1", repository_full_name: "acme/ledger-app" }], rowCount: 1 } : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  const row = await store.upsertRepositoryGrant({
    userId, githubUserId: 24680, repositoryId: 45678, owner: "acme", name: "ledger-app", fullName: "acme/ledger-app",
  });
  assert.equal(row.id, "grant-1");
  const insert = db.calls.find((call) => call.sql.startsWith("INSERT"));
  assert.match(insert.sql, /public\.current_user_id\(\)/);
  assert.deepEqual(insert.params, ["24680", 45678, "acme", "ledger-app", "acme/ledger-app"]);
  await assert.rejects(store.upsertRepositoryGrant({
    userId, githubUserId: 24680, repositoryId: 45678, owner: "acme", name: "ledger-app", fullName: "evil/secrets",
  }), /does not match/);
});

test("connector state and audit operations are owner-scoped and use bounded metadata", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("UPDATE") || sql.startsWith("INSERT") ? { rows: [{ id: "row-1" }], rowCount: 1 } : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  assert.equal(await store.revokeRepositoryGrant({ userId, grantId: "123e4567-e89b-42d3-a456-426614174001" }), true);
  await store.appendAuditEvent({
    userId, connectorId: "github", eventType: "accessed", actionSummary: "Read selected repository metadata",
    resourceRefs: [{ repositoryId: 45678 }], taskRef: "task-abc",
  });
  await store.upsertConnectorLink({
    userId, connectorId: "github", connectionState: "connected_read_only", providerAccountId: "24680",
    providerLabel: "acme-maintainer", selectedResources: [{ id: "45678", label: "acme/ledger-app" }],
    permissionSummary: { readOnly: true },
  });
  const sql = db.calls.map((call) => call.sql).join("\n");
  assert.match(sql, /user_id = public\.current_user_id\(\)/);
  assert.match(sql, /INSERT INTO public\.user_connector_audit_events/);
  assert.match(sql, /INSERT INTO public\.user_connector_links/);
});



test("repository grant verification requires owner, linked GitHub account, exact repository and active state", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("SELECT")
    ? { rows: [{ id: "grant-1" }], rowCount: 1 } : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  assert.equal(await store.assertRepositoryGrant({
    userId, githubUserId: 24680, repositoryId: 45678, repositoryFullName: "acme/ledger-app",
  }), true);
  const query = db.calls.find((call) => call.sql.includes("FROM public.user_connector_repository_grants"));
  assert.match(query.sql, /provider_account_id = \$1/);
  assert.match(query.sql, /repository_id = \$2/);
  assert.match(query.sql, /revoked_at IS NULL/);
  assert.deepEqual(query.params, ["24680", 45678, "acme/ledger-app"]);
});

test("connector readiness requires all credential, OAuth-state and repository-grant tables", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("SELECT to_regclass")
    ? { rows: [{
      connector_links: true,
      audit_events: true,
      encrypted_secrets: true,
      oauth_states: false,
      repository_grants: true,
    }], rowCount: 1 }
    : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  const result = await store.getConnectorReadiness({ userId });
  assert.equal(result.ready, false);
  assert.equal(result.encrypted_secrets, true);
  assert.equal(result.oauth_states, false);
  assert.equal(db.calls.at(-1).sql, "COMMIT");
});

test("connector status lookup is restricted to the verified account and requested provider", async () => {
  const db = fakePool({ respond: (sql) => sql.startsWith("SELECT")
    ? { rows: [{ connector_id: "github", connection_state: "connected_read_only", provider_label: "acme-maintainer" }], rowCount: 1 }
    : { rows: [], rowCount: 0 } });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  const link = await store.getConnectorLink({ userId, connectorId: "github" });
  assert.equal(link.connection_state, "connected_read_only");
  const select = db.calls.find((call) => call.sql.includes("FROM public.user_connector_links"));
  assert.match(select.sql, /user_id = public\.current_user_id\(\)/);
  assert.deepEqual(select.params, ["github"]);
});

test("database failures are redacted and transactions roll back and release", async () => {
  const db = fakePool({ throwOn: "INSERT INTO public.user_connector_oauth_states" });
  const store = createPostgresConnectorStore({ pool: db.pool, now: fixedNow });
  await assert.rejects(
    store.createOAuthState({ userId, stateHash, expiresAt: "2026-12-03T12:05:00.000Z", pkceVerifierRecord: encryptedRecord }),
    (error) => error.code === "connector_store_operation_failed" && !error.message.includes("hidden details"),
  );
  assert.equal(db.calls.at(-1).sql, "ROLLBACK");
  assert.equal(db.released, 1);
});

test("OAuth state, encrypted secret and audit input limits fail closed", async () => {
  const store = createPostgresConnectorStore({ pool: fakePool().pool, now: fixedNow });
  await assert.rejects(store.createOAuthState({ userId, stateHash: "not-a-digest", expiresAt: "2026-12-03T12:05:00.000Z", pkceVerifierRecord: encryptedRecord }), /digest/);
  await assert.rejects(store.createOAuthState({ userId, stateHash, expiresAt: "2026-12-03T12:20:00.000Z", pkceVerifierRecord: encryptedRecord }), /ten minutes/);
  await assert.rejects(store.createOAuthState({ userId, stateHash, expiresAt: "2026-12-03T11:59:00.000Z", pkceVerifierRecord: encryptedRecord }), /ten minutes/);
  await assert.rejects(store.appendAuditEvent({ userId, connectorId: "github", eventType: "token_exported", actionSummary: "Expose token" }), /event type/);
  await assert.rejects(store.upsertConnectorLink({ userId, connectorId: "github", connectionState: "connected_write_pending_approval" }), /state/);
});
