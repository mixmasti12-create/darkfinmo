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

test("task creation refuses to attach a previously account-bound task to another signed-in user", async () => {
  let rpcCalls = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(otherUserId),
    rpc: async () => {
      rpcCalls += 1;
      return { data: { taskId, status: "planned", version: 1, eventSequence: 1, createdAt: "2026-12-05T10:00:00.000Z" } };
    },
  });
  await assert.rejects(
    adapter.createTask(createInput({ accountId: userId })),
    /active account changed before/,
  );
  assert.equal(rpcCalls, 0);
});

test("account changes during a request fail closed even if the RPC returns a task", async () => {
  let calls = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(++calls === 1 ? userId : otherUserId),
    rpc: async () => ({ data: { taskId, status: "planned", version: 1, eventSequence: 1, createdAt: "2026-12-05T10:00:00.000Z" } }),
  });
  await assert.rejects(adapter.createTask(createInput()), /active account changed during/);
});

test("canonical history reads use bounded owner-scoped RPCs and normalize parent task rows", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: [{
        task_id: taskId, client_task_id: "task_client_123", trace_id: "trace_client_123",
        conversation_id: "conversation_123", source_surface: "entity_core_web",
        capability_id: "general.public-web-research",
        objective: "Research public evidence.", status: "running", version: 3,
        event_sequence: 4, checkpoint_sequence: 1,
        execution_policy: "foreground_user_initiated", summary: "Collecting evidence.",
        created_at: "2026-12-05T10:00:00.000Z", updated_at: "2026-12-05T10:01:00.000Z",
      }] };
    },
  });
  const result = await adapter.listTasks(500);
  assert.equal(result.status, "listed");
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].taskId, taskId);
  assert.equal(result.tasks[0].version, 3);
  assert.equal(calls[0].name, "list_entity_core_tasks");
  assert.equal(calls[0].args.p_limit, 100);
  assert.equal("p_user_id" in calls[0].args, false);
});

test("canonical task event and checkpoint history use account-bound read RPCs", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "list_entity_core_task_events") return { data: [{
        event_id: uuid(5), task_id: taskId, sequence: 2, event_type: "task_started",
        from_status: "planned", to_status: "running", source_surface: "entity_core_web",
        actor_type: "system", actor_id: "entity-core-web", summary: "Started.",
        details_json: {}, created_at: "2026-12-05T10:02:00.000Z",
      }] };
      return { data: [{
        checkpoint_id: uuid(6), task_id: taskId, sequence: 1,
        source_surface: "entity_core_web", source_sequence: 1,
        agent_id: "data-scout", step_id: "collect-sources", phase: "progress",
        progress: 40, state_json: { acceptedSourceCount: 2 },
        created_at: "2026-12-05T10:03:00.000Z",
      }] };
    },
  });
  const events = await adapter.listEvents(taskId, 1, 600);
  const checkpoints = await adapter.listCheckpoints(taskId, 0, 600);
  assert.equal(events.events[0].sequence, 2);
  assert.equal(events.events[0].status, "running");
  assert.equal(checkpoints.checkpoints[0].agentId, "data-scout");
  assert.equal(checkpoints.checkpoints[0].progress, 40);
  assert.equal(calls[0].args.p_after_sequence, 1);
  assert.equal(calls[0].args.p_limit, 200);
  assert.equal(calls[1].name, "list_entity_core_task_checkpoints");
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
    claimantId: uuid(9), claimGeneration: 4,
    eventType: "task_started", status: "running", sourceSurface: "entity_core_web",
    actorType: "system", summary: "Entity Core started the task.",
  });
  assert.equal(result.status, "recorded");
  assert.equal(result.version, 2);
  assert.equal(calls[0].name, "record_entity_core_task_event");
  assert.equal(calls[0].args.p_expected_version, 1);
  assert.equal(calls[0].args.p_idempotency_key, uuid(2));
  assert.equal(calls[0].args.p_claimant_id, uuid(9));
  assert.equal(calls[0].args.p_claim_generation, 4);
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
    claimantId: uuid(9), claimGeneration: 4,
    agentId: "data-scout", stepId: "collect-public-evidence",
    phase: "progress", progress: 40, state: { acceptedSourceCount: 2 },
  });
  assert.equal(result.status, "saved");
  assert.equal(result.version, 3);
  assert.equal(calls[0].name, "save_entity_core_task_checkpoint");
  assert.equal(calls[0].args.p_agent_id, "data-scout");
  assert.equal(calls[0].args.p_expected_version, 2);
  assert.equal(calls[0].args.p_claimant_id, uuid(9));
  assert.equal(calls[0].args.p_claim_generation, 4);
});

test("adapter rejects malformed server acknowledgements and does not expose an unchecked task row", async () => {
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => ({ data: { taskId: "not-a-uuid", status: "running" } }),
  });
  await assert.rejects(adapter.createTask(createInput()), /did not confirm a valid task identity/);
});


test("canonical execution claim is account-bound and returns a server-confirmed fencing generation", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: {
        acquired: true, taskId, claimantId: uuid(9), generation: 4,
        leaseExpiresAt: "2026-12-05T10:02:00.000Z", status: "running", version: 7,
      } };
    },
  });
  const result = await adapter.claimExecution({
    taskId, claimantId: uuid(9), accountId: userId, leaseSeconds: 90,
    sourceSurface: "entity_core_web",
  });
  assert.equal(result.status, "claimed");
  assert.equal(result.generation, 4);
  assert.equal(result.version, 7);
  assert.equal(calls[0].name, "claim_entity_core_task_execution");
  assert.equal(calls[0].args.p_task_id, taskId);
  assert.equal(calls[0].args.p_claimant_id, uuid(9));
  assert.equal(calls[0].args.p_lease_seconds, 90);
  assert.equal("p_user_id" in calls[0].args, false);
});

test("canonical execution claims report competing owners and ineligible tasks without exposing the owner token", async () => {
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => ({ data: { acquired: false, reason: "already_claimed", taskId, status: "running", version: 5 } }),
  });
  const result = await adapter.claimExecution({ taskId, claimantId: uuid(10) });
  assert.deepEqual(result, { status: "denied", reason: "already_claimed", taskId, accountId: userId });
});

test("execution lease renewal and release are fenced by claimant and generation", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "renew_entity_core_task_execution_claim") {
        return { data: { renewed: false, taskId, generation: 4, leaseExpiresAt: null } };
      }
      return { data: { released: false, taskId, generation: 4 } };
    },
  });
  const renewed = await adapter.renewExecutionClaim({ taskId, claimantId: uuid(9), generation: 4 });
  const released = await adapter.releaseExecutionClaim({ taskId, claimantId: uuid(9), generation: 4 });
  assert.equal(renewed.status, "lost");
  assert.equal(released.status, "released");
  assert.equal(released.released, false);
  assert.equal(calls[0].name, "renew_entity_core_task_execution_claim");
  assert.equal(calls[0].args.p_generation, 4);
  assert.equal(calls[1].name, "release_entity_core_task_execution_claim");
  assert.equal(calls[1].args.p_generation, 4);
});

test("execution lease adapter rejects malformed claims and out-of-range lease durations before RPC", async () => {
  let calls = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => { calls += 1; return { data: {} }; },
  });
  await assert.rejects(
    adapter.claimExecution({ taskId, claimantId: uuid(11), leaseSeconds: 10 }),
    /between 30 and 180/,
  );
  await assert.rejects(
    adapter.renewExecutionClaim({ taskId, claimantId: uuid(11), generation: 0 }),
    /positive integer/,
  );
  assert.equal(calls, 0);
});


test("event and checkpoint writes refuse to call the server without a current claimant and generation", async () => {
  let calls = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => { calls += 1; return { data: {} }; },
  });
  await assert.rejects(adapter.recordEvent({
    taskId, expectedVersion: 1, idempotencyKey: uuid(12),
    eventType: "task_progress",
  }), /claimantId must be a UUID/);
  await assert.rejects(adapter.recordEvent({
    taskId, expectedVersion: 1, idempotencyKey: uuid(12),
    claimantId: uuid(9), claimGeneration: 0, eventType: "task_progress",
  }), /claimGeneration must be a positive integer/);
  await assert.rejects(adapter.saveCheckpoint({
    taskId, expectedVersion: 1, idempotencyKey: uuid(13),
    agentId: "data-scout", stepId: "fetch", phase: "progress", progress: 5,
  }), /claimantId must be a UUID/);
  await assert.rejects(adapter.saveCheckpoint({
    taskId, expectedVersion: 1, idempotencyKey: uuid(13),
    claimantId: uuid(9), claimGeneration: 0,
    agentId: "data-scout", stepId: "fetch", phase: "progress", progress: 5,
  }), /claimGeneration must be a positive integer/);
  assert.equal(calls, 0);
});
