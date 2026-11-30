import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalAgentOsServer } from "./server.mjs";

test("loopback companion requires a bearer token for operational endpoints", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-api-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const health = await fetch(base + "/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).mode, "local_only");
  const denied = await fetch(base + "/snapshot");
  assert.equal(denied.status, 401);
  const snapshot = await fetch(base + "/snapshot", { headers: { Authorization: "Bearer " + companion.token } });
  assert.equal(snapshot.status, 200);
  const data = await snapshot.json();
  assert.equal(data.agents.length, 5);
  assert.equal(data.storage.journalMode, "wal");
});

test("companion can create a mission and return its persisted task record", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-api-mission-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const created = await fetch(base + "/missions", {
    method: "POST", headers,
    body: JSON.stringify({ objective: "Audit a hypothetical loan-rate calculator." }),
  });
  assert.equal(created.status, 201);
  const mission = await created.json();
  const taskResponse = await fetch(base + "/missions/" + mission.missionId + "/tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "quant-strategist", objective: "Calculate three deterministic repayment scenarios.", taskType: "finance_calculation" }),
  });
  assert.equal(taskResponse.status, 201);
  const task = await taskResponse.json();
  assert.equal(task.missionId, mission.missionId);
  assert.equal(task.agentId, "quant-strategist");
  assert.equal(task.status, "queued");
  const claimed = await fetch(base + "/tasks/claim", {
    method: "POST", headers, body: JSON.stringify({ agentId: "quant-strategist" }),
  });
  assert.equal((await claimed.json()).task.taskId, task.taskId);
});
