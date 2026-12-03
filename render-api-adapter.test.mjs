import assert from "node:assert/strict";
import test from "node:test";
import { createRenderReadOnlyAdapter } from "./render-api-adapter.mjs";

const workspaceId = "tea-workspace123";
const serviceId = "srv-service123";
const service = {
  id: serviceId,
  ownerId: workspaceId,
  name: "DarkFinMo",
  type: "web_service",
  region: "singapore",
  branch: "main",
  repo: "https://github.com/example/darkfinmo",
  suspended: "not_suspended",
  dashboardUrl: "https://dashboard.render.com/web/srv-service123",
  serviceDetails: { url: "https://darkfinmo.onrender.com", envVars: [{ key: "SECRET", value: "never expose" }] },
  envVars: [{ key: "TOKEN", value: "never expose" }],
};

function response(body, status = 200) {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === "content-length" ? String(Buffer.byteLength(text)) : null },
    text: async () => text,
  };
}

test("Render adapter fixes the official HTTPS API origin and rejects arbitrary endpoints", () => {
  assert.throws(() => createRenderReadOnlyAdapter({ apiBase: "https://attacker.example/v1" }), /fixed official HTTPS endpoint/);
  assert.throws(() => createRenderReadOnlyAdapter({ apiBase: "http://api.render.com/v1" }), /fixed official HTTPS endpoint/);
});

test("workspace verification uses a read-only service listing and exposes no credential", async () => {
  const calls = [];
  const adapter = createRenderReadOnlyAdapter({
    now: () => new Date("2026-12-03T12:00:00.000Z"),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response([{ service }]);
    },
  });
  const result = await adapter.verifyWorkspace({ apiKey: "render_test_key_123456", workspaceId });
  assert.deepEqual(result, { workspaceId, verifiedAt: "2026-12-03T12:00:00.000Z", access: "read_only" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[0].options.headers.authorization, "Bearer render_test_key_123456");
  assert.match(calls[0].url, /ownerId=tea-workspace123/);
  assert.doesNotMatch(JSON.stringify(result), /render_test_key|SECRET|never expose/);
});

test("service listing filters by exact workspace and strips secret-bearing fields", async () => {
  const adapter = createRenderReadOnlyAdapter({
    fetchImpl: async () => response([{ service }]),
  });
  const result = await adapter.listServices({ apiKey: "render_test_key_123456", workspaceId });
  assert.equal(result.services[0].id, serviceId);
  assert.equal(result.services[0].serviceUrl, "https://darkfinmo.onrender.com");
  assert.equal("envVars" in result.services[0], false);
  assert.doesNotMatch(JSON.stringify(result), /never expose|SECRET|TOKEN/);
});

test("service response from another workspace is rejected", async () => {
  const adapter = createRenderReadOnlyAdapter({
    fetchImpl: async () => response([{ service: { ...service, ownerId: "tea-otherworkspace" } }]),
  });
  await assert.rejects(
    adapter.listServices({ apiKey: "render_test_key_123456", workspaceId }),
    (error) => error.code === "render_connector_scope_mismatch" && error.statusCode === 502,
  );
});

test("deploy history revalidates service workspace and returns only bounded deploy fields", async () => {
  const calls = [];
  const adapter = createRenderReadOnlyAdapter({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/services/" + serviceId)) return response({ service });
      return response([{ deploy: { id: "dep-12345", status: "live", trigger: "api", commit: { id: "abc123", message: "Release", secret: "hidden" }, createdAt: "2026-12-03T10:00:00Z", environment: { SECRET: "hidden" } } }]);
    },
  });
  const result = await adapter.listDeploys({ apiKey: "render_test_key_123456", workspaceId, serviceId, limit: 10 });
  assert.equal(calls.length, 2);
  assert.equal(result.deploys[0].id, "dep-12345");
  assert.equal(result.deploys[0].commit.message, "Release");
  assert.doesNotMatch(JSON.stringify(result), /hidden|environment/);
  assert.ok(calls.every((call) => call.options.method === "GET"));
});

test("logs require a bounded valid time range and revalidate service scope", async () => {
  const calls = [];
  const adapter = createRenderReadOnlyAdapter({
    now: () => new Date("2026-12-03T12:00:00.000Z"),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/services/" + serviceId)) return response({ service });
      return response({ logs: [{ id: "log-1", timestamp: "2026-12-03T11:30:00Z", message: "healthy", labels: [{ name: "level", value: "info" }] }], hasMore: false });
    },
  });
  const result = await adapter.listLogs({ apiKey: "render_test_key_123456", workspaceId, serviceId });
  assert.equal(result.logs[0].message, "healthy");
  assert.match(calls[1].url, /resource=srv-service123/);
  assert.match(calls[1].url, /ownerId=tea-workspace123/);
  await assert.rejects(
    adapter.listLogs({ apiKey: "render_test_key_123456", workspaceId, serviceId, startTime: "2026-12-01T00:00:00Z", endTime: "2026-12-03T12:00:00Z" }),
    /no longer than 24 hours/,
  );
});

test("Render log output redacts common credential-shaped values", async () => {
  const adapter = createRenderReadOnlyAdapter({
    fetchImpl: async (url) => {
      if (url.endsWith("/services/" + serviceId)) return response({ service });
      return response({
        logs: [{
          id: "log-redact",
          timestamp: "2026-12-03T11:30:00Z",
          message: "Authorization: Bearer abc.def.ghi api_key=private-value password:hello",
          labels: [{ name: "text", value: "refresh_token=private-refresh" }],
        }],
        hasMore: false,
      });
    },
  });
  const result = await adapter.listLogs({ apiKey: "render_test_key_123456", workspaceId, serviceId });
  assert.doesNotMatch(JSON.stringify(result), /abc\.def\.ghi|private-value|private-refresh|password:hello/);
  assert.match(result.logs[0].message, /Bearer \[REDACTED\]/);
});

test("Render upstream errors never disclose response body or credentials", async () => {
  const adapter = createRenderReadOnlyAdapter({
    fetchImpl: async () => response({ error: "secret token leaked by provider" }, 403),
  });
  await assert.rejects(
    adapter.verifyWorkspace({ apiKey: "render_test_key_123456", workspaceId }),
    (error) => error.statusCode === 403 && !error.message.includes("secret token"),
  );
});

test("Render adapter rejects malformed IDs, keys and excessive response sizes", async () => {
  const adapter = createRenderReadOnlyAdapter({ fetchImpl: async () => response([{ service }]) });
  await assert.rejects(adapter.listServices({ apiKey: "short", workspaceId }), /credential is unavailable/);
  await assert.rejects(adapter.listServices({ apiKey: "render_test_key_123456", workspaceId: "other" }), /Workspace ID is invalid/);
  const oversized = createRenderReadOnlyAdapter({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => String(3 * 1024 * 1024) },
      text: async () => "{}",
    }),
  });
  await assert.rejects(oversized.listServices({ apiKey: "render_test_key_123456", workspaceId }), /size limit/);
});
