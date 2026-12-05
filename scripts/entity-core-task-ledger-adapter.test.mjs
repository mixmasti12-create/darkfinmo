import assert from "node:assert/strict";
import test from "node:test";
import { createEntityCoreTaskLedgerAdapter } from "../src/entity-core-task-ledger.mjs";

const userId = "11111111-1111-4111-8111-111111111111";
const otherUserId = "22222222-2222-4222-8222-222222222222";
const taskId = "33333333-3333-4333-8333-333333333333";
const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

function session(user = userId) {
  return { data: { session: { token: "signed-in-token" }, user: { id: user } } };
}
function createInput(overrides = {}) {
  return {
    clientTaskId: "task_client_123",
    traceId: "trace_client_123",
    conversationId: "conversation_123",
    sourceSurface: "entity_core_web",
    capabilityId: "general.public-web-research",
    objective: "Research a public policy announcement and summarize evidence.",
    idempotencyKey: uuid(1),
    assignedAgentIds: ["commander", "data-scout", "risk-auditor"],
    plan: { route: "public-web-research", steps: [{ stepId: "collect", executorId: "entity-core-public-research" }] },
    ...overrides,
  };
}

test("canonical adapter creates one account-bound task using the authenticated RPC and normalized fields", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: { taskId, clientTaskId: "task_client_123", status: "planned", version: 1, eventSequence: 1, createdAt: "2026-12-05T10:00:00.000Z", duplicate: false } };
    },
  });
  const result = await adapter.createTask(createInput({ ignoredAdminField: true }));
  assert.equal(result.status, "linked");
  assert.equal(result.task.taskId, taskId);
  assert.equal(result.task.status, "planned");
  assert.equal(result.task.sourceSurface, "entity_core_web");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "create_entity_core_task");
  assert.equal(calls[0].args.p_idempotency_key, uuid(1));
  assert.deepEqual(calls[0].args.p_assigned_agent_ids, ["commander", "data-scout", "risk-auditor"]);
  assert.equal("p_user_id" in calls[0].args, false);
  assert.equal("ignoredAdminField" in calls[0].args, false);
});

test("signed-out clients and missing migration are reported as unavailable without fabricated task IDs", async () => {
  const signedOut = createEntityCoreTaskLedgerAdapter({
    getSession: async () => ({ data: { session: null, user: null } }),
    rpc: async () => { throw new Error("RPC must not run while signed out."); },
  });
  assert.deepEqual(await signedOut.createTask(createInput()), { status: "unavailable", reason: "signed_out" });

  const missing = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => ({ error: { code: "PGRST202", message: "Could not find the function in schema cache." } }),
  });
  assert.deepEqual(await missing.createTask(createInput()), { status: "unavailable", reason: "migration_not_installed" });
});

test("account changes during a request fail closed even if the RPC returns a task", async () => {
  let calls = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(++calls === 1 ? userId : otherUserId),
    rpc: async () => ({ data: { taskId, status: "planned", version: 1, eventSequence: 1, createdAt: "2026-12-05T10:00:00.000Z" } }),
  });
  await assert.rejects(adapter.createTask(createInput()), /active account changed during/);
});

test("event adapter sends expected version and idempotency key and validates acknowledgement", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: { taskId, sequence: 2, version: 2, status: "running", duplicate: false } };
    },
  });
  const result = await adapter.recordEvent({
    taskId, accountId: userId, expectedVersion: 1, idempotencyKey: uuid(2),
    eventType: "task_started", status: "running", sourceSurface: "entity_core_web",
    actorType: "system", summary: "Entity Core started the task.",
  });
  assert.equal(result.status, "recorded");
  assert.equal(result.version, 2);
  assert.equal(calls[0].name, "record_entity_core_task_event");
  assert.equal(calls[0].args.p_expected_version, 1);
  assert.equal(calls[0].args.p_idempotency_key, uuid(2));
});

test("checkpoint adapter sends agent-owned progress with an expected task version", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: { taskId, sequence: 1, eventSequence: 3, version: 3, duplicate: false } };
    },
  });
  const result = await adapter.saveCheckpoint({
    taskId, accountId: userId, expectedVersion: 2, idempotencyKey: uuid(3),
    agentId: "data-scout", stepId: "collect-public-evidence",
    phase: "progress", progress: 40, state: { acceptedSourceCount: 2 },
  });
  assert.equal(result.status, "saved");
  assert.equal(result.version, 3);
  assert.equal(calls[0].name, "save_entity_core_task_checkpoint");
  assert.equal(calls[0].args.p_agent_id, "data-scout");
  assert.equal(calls[0].args.p_expected_version, 2);
});

test("adapter rejects malformed server acknowledgements and does not expose an unchecked task row", async () => {
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => ({ data: { taskId: "not-a-uuid", status: "running" } }),
  });
  await assert.rejects(adapter.createTask(createInput()), /did not confirm a valid task identity/);
});
