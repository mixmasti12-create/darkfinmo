import assert from "node:assert/strict";
import test from "node:test";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDarkFinmoServer } from "./server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const userId = "123e4567-e89b-42d3-a456-426614174000";
const workspaceId = "tea-workspace123";
const serviceId = "srv-service123";
const origin = "https://darkfinmo.example";

function createHarness() {
  const calls = [];
  let link = null;
  let secret = null;
  const audits = [];
  const connectorStore = {
    async getConnectorReadiness() { return { ready: true }; },
    async getConnectorLink({ connectorId }) { return connectorId === "render" ? link : null; },
    async putEncryptedSecret(input) { calls.push(["putEncryptedSecret", input]); secret = input.encryptedRecord; return {}; },
    async getEncryptedSecret() { return secret ? { encrypted_record: secret } : null; },
    async deleteEncryptedSecret() { secret = null; calls.push(["deleteEncryptedSecret"]); return true; },
    async upsertConnectorLink(input) {
      link = {
        connector_id: "render",
        connection_state: input.connectionState,
        provider_account_id: input.providerAccountId,
        provider_label: input.providerLabel,
        selected_resources: input.selectedResources,
        permission_summary: input.permissionSummary,
      };
      calls.push(["upsertConnectorLink", input]);
      return link;
    },
    async appendAuditEvent(input) { audits.push(input); return {}; },
  };
  const connectorVault = {
    seal(value, context) { calls.push(["seal", context]); return { encrypted: "ciphertext", value }; },
    open(record, context) { calls.push(["open", context]); return record.value; },
  };
  const renderAdapter = {
    async verifyWorkspace(input) { calls.push(["verifyWorkspace", input]); return { workspaceId: input.workspaceId }; },
    async listServices(input) {
      calls.push(["listServices", input]);
      return { services: [{ id: serviceId, name: "DarkFinMo" }, { id: "srv-another123", name: "Other" }], truncated: false, retrievedAt: "2026-12-03T00:00:00Z" };
    },
    async getService(input) { calls.push(["getService", input]); return { id: input.serviceId, name: "DarkFinMo" }; },
    async listDeploys(input) { calls.push(["listDeploys", input]); return { deploys: [{ id: "dep-12345" }] }; },
    async listLogs(input) { calls.push(["listLogs", input]); return { logs: [{ id: "log-12345" }] }; },
  };
  const server = createDarkFinmoServer({
    htmlPath: join(HERE, "test-fixtures", "index.html"),
    connectorSessionVerifier: async (token) => token === "valid-session" ? { userId, expiresAt: 1796300000 } : null,
    connectorStore,
    connectorVault,
    renderAdapter,
    publicAppUrl: origin + "/",
  });
  return { server, calls, audits, getLink: () => link, hasSecret: () => Boolean(secret) };
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return "http://127.0.0.1:" + server.address().port;
}

async function request(base, path, { method = "GET", body, originHeader = origin, token = "valid-session" } = {}) {
  return fetch(base + path, {
    method,
    headers: {
      authorization: "Bearer " + token,
      ...(originHeader ? { origin: originHeader } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Render connector rejects unauthenticated and cross-origin credential submissions", async (t) => {
  const h = createHarness();
  const base = await listen(h.server);
  t.after(() => new Promise((resolve) => h.server.close(resolve)));
  const unauthorized = await fetch(base + "/api/v1/connectors/render/connect", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}",
  });
  assert.equal(unauthorized.status, 401);
  const forbidden = await request(base, "/api/v1/connectors/render/connect", {
    method: "POST", originHeader: "https://attacker.example",
    body: { workspaceId, apiKey: "render_secret_key_123456789" },
  });
  assert.equal(forbidden.status, 403);
  assert.equal(h.hasSecret(), false);
});

test("Render credential connect validates first, encrypts before storage and returns no key", async (t) => {
  const h = createHarness();
  const base = await listen(h.server);
  t.after(() => new Promise((resolve) => h.server.close(resolve)));
  const response = await request(base, "/api/v1/connectors/render/connect", {
    method: "POST", body: { workspaceId, apiKey: "render_secret_key_123456789" },
  });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.state, "connected_read_only");
  assert.deepEqual(data.selectedServices, []);
  assert.doesNotMatch(JSON.stringify(data), /render_secret_key|ciphertext/);
  assert.equal(h.hasSecret(), true);
  assert.deepEqual(h.calls.filter((item) => ["verifyWorkspace", "seal", "putEncryptedSecret"].includes(item[0])).map((item) => item[0]), [
    "verifyWorkspace", "seal", "putEncryptedSecret",
  ]);
  assert.equal(h.audits[0].eventType, "connect_completed");
});

test("Render service selection is explicit, capped and restricted to workspace services", async (t) => {
  const h = createHarness();
  const base = await listen(h.server);
  t.after(() => new Promise((resolve) => h.server.close(resolve)));
  await request(base, "/api/v1/connectors/render/connect", {
    method: "POST", body: { workspaceId, apiKey: "render_secret_key_123456789" },
  });
  const rejected = await request(base, "/api/v1/connectors/render/services/select", {
    method: "POST", body: { serviceIds: ["srv-not-in-workspace"] },
  });
  assert.equal(rejected.status, 403);
  const selected = await request(base, "/api/v1/connectors/render/services/select", {
    method: "POST", body: { serviceIds: [serviceId] },
  });
  assert.equal(selected.status, 200);
  assert.deepEqual((await selected.json()).selected, [serviceId]);
  assert.deepEqual(h.getLink().selected_resources, [serviceId]);
});

test("Render diagnostics require a selected service and resolve the encrypted key server-side", async (t) => {
  const h = createHarness();
  const base = await listen(h.server);
  t.after(() => new Promise((resolve) => h.server.close(resolve)));
  await request(base, "/api/v1/connectors/render/connect", {
    method: "POST", body: { workspaceId, apiKey: "render_secret_key_123456789" },
  });
  const blocked = await request(base, "/api/v1/connectors/render/services/" + serviceId + "/metadata");
  assert.equal(blocked.status, 403);
  await request(base, "/api/v1/connectors/render/services/select", {
    method: "POST", body: { serviceIds: [serviceId] },
  });
  const metadata = await request(base, "/api/v1/connectors/render/services/" + serviceId + "/metadata");
  assert.equal(metadata.status, 200);
  assert.equal((await metadata.json()).id, serviceId);
  const deploys = await request(base, "/api/v1/connectors/render/services/" + serviceId + "/deploys?limit=5");
  assert.equal(deploys.status, 200);
  const logs = await request(base, "/api/v1/connectors/render/services/" + serviceId + "/logs");
  assert.equal(logs.status, 200);
  assert.equal(h.audits.filter((item) => item.eventType === "accessed").length, 3);
  assert.ok(h.calls.some((item) => item[0] === "open" && item[1].ownerId === userId));
});

test("Render disconnect deletes the encrypted credential and revokes the connection", async (t) => {
  const h = createHarness();
  const base = await listen(h.server);
  t.after(() => new Promise((resolve) => h.server.close(resolve)));
  await request(base, "/api/v1/connectors/render/connect", {
    method: "POST", body: { workspaceId, apiKey: "render_secret_key_123456789" },
  });
  const response = await request(base, "/api/v1/connectors/render/disconnect", { method: "POST", body: {} });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { disconnected: true });
  assert.equal(h.hasSecret(), false);
  assert.equal(h.getLink().connection_state, "revoked");
  assert.equal(h.audits.at(-1).eventType, "disconnected");
});

test("Render status reports connection state without exposing credential material", async (t) => {
  const h = createHarness();
  const base = await listen(h.server);
  t.after(() => new Promise((resolve) => h.server.close(resolve)));
  await request(base, "/api/v1/connectors/render/connect", {
    method: "POST", body: { workspaceId, apiKey: "render_secret_key_123456789" },
  });
  const response = await request(base, "/api/v1/connectors/status");
  const body = await response.json();
  assert.equal(body.connectors.render.state, "connected_read_only");
  assert.equal(body.connectors.render.access, "read_only");
  assert.doesNotMatch(JSON.stringify(body), /render_secret_key|ciphertext/);
});
