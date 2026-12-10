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
  assert.equal(calls[0].args.p_complexity, "unclassified");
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


test("Entity Core model evidence joins the owner-scoped canonical task to matching local browser invocations", async () => {
  const localInvocations = [
    {
      invocationId: "entity-infer-valid",
      agentId: "data-scout",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      modelId: "qwen2.5-0.5b",
      executionLocation: "browser",
      taskId: "task_client_123",
      stepId: "collect-evidence",
      promptTemplateId: "entity-core.research.v1",
      promptHash: "sha256:" + "a".repeat(64),
      inputContractId: "entity-core.research.input.v1",
      status: "succeeded",
      outputHash: "sha256:" + "b".repeat(64),
      durationMs: 340,
      usage: { promptTokens: 240, generatedTokens: 80 },
      safetyDisposition: "permitted",
      recordedAt: "2026-12-07T12:00:00.000Z",
    },
    {
      invocationId: "entity-infer-other-task",
      agentId: "data-scout",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      modelId: "qwen2.5-0.5b",
      executionLocation: "browser",
      taskId: "another-client-task",
      stepId: "collect-evidence",
      promptTemplateId: "entity-core.research.v1",
      promptHash: "sha256:" + "c".repeat(64),
      inputContractId: "entity-core.research.input.v1",
      status: "succeeded",
      outputHash: "sha256:" + "d".repeat(64),
      durationMs: 340,
      usage: {},
      safetyDisposition: "permitted",
      recordedAt: "2026-12-07T12:00:00.000Z",
    },
  ];
  const invocationReads = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    listModelInvocations: async ({ taskId: requestedTaskId, limit }) => {
      invocationReads.push({ taskId: requestedTaskId, limit });
      return localInvocations.filter((item) => item.taskId === requestedTaskId);
    },
    rpc: async (name, args) => {
      assert.equal(name, "get_entity_core_task");
      assert.deepEqual(args, { p_task_id: taskId });
      return { data: [{
        task_id: taskId,
        client_task_id: "task_client_123",
        trace_id: "trace_client_123",
        conversation_id: "conversation_123",
        source_surface: "entity_core_web",
        capability_id: "general.public-web-research",
        objective: "Private task objective must not appear in model evidence.",
        complexity: "standard",
        status: "completed",
        version: 4,
        event_sequence: 8,
        execution_policy: "foreground_user_initiated",
        assigned_agent_ids: ["commander", "data-scout", "risk-auditor"],
        summary: "Completed.",
        created_at: "2026-12-07T11:00:00.000Z",
        updated_at: "2026-12-07T12:00:00.000Z",
      }] };
    },
  });

  const result = await adapter.listTaskModelEvidence({
    taskId,
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.status, "evidence");
  assert.equal(result.sourceRuntime, "entity-core");
  assert.equal(result.taskId, taskId);
  assert.equal(result.clientTaskId, "task_client_123");
  assert.equal(result.capabilityId, "general.public-web-research");
  assert.equal(result.taskStatus, "completed");
  assert.equal(result.complexity, "standard");
  assert.equal(result.recordCount, 1);
  assert.equal(result.eligibleRecordCount, 1);
  assert.equal(result.rejectedInvocationCount, 0);
  assert.equal(result.cohortStatus, "available");
  assert.equal(result.cohorts.length, 1);
  assert.equal(result.records[0].sourceTaskId, taskId);
  assert.equal(result.records[0].taskProfileId, "entity-core-capability:general.public-web-research");
  assert.equal(result.records[0].sourceStepId, "collect-evidence");
  assert.deepEqual(invocationReads.map((item) => item.taskId), [taskId, "task_client_123"]);
  assert.equal(invocationReads.every((item) => item.limit === 100), true);
  assert.equal(JSON.stringify(result).includes("Private task objective"), false);
});

test("Entity Core model evidence stays pending until canonical task closeout and keeps legacy complexity unclassified", async () => {
  let task = {
    task_id: taskId,
    client_task_id: "task_client_123",
    trace_id: "trace_client_123",
    source_surface: "entity_core_web",
    capability_id: "general.public-web-research",
    objective: "A task.",
    complexity: "standard",
    status: "running",
    version: 1,
    event_sequence: 2,
    execution_policy: "foreground_user_initiated",
    assigned_agent_ids: ["commander"],
    summary: null,
    created_at: "2026-12-07T11:00:00.000Z",
    updated_at: "2026-12-07T11:00:00.000Z",
  };
  const invocation = {
    invocationId: "entity-infer-pending",
    agentId: "commander",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "qwen2.5-0.5b",
    executionLocation: "browser",
    taskId: "task_client_123",
    stepId: "chat-response",
    promptTemplateId: "entity-core.chat-response.v1",
    promptHash: "sha256:" + "e".repeat(64),
    inputContractId: "entity-core.chat-response.input.v1",
    status: "succeeded",
    outputHash: "sha256:" + "f".repeat(64),
    durationMs: 50,
    usage: {},
    safetyDisposition: "permitted",
    recordedAt: "2026-12-07T12:00:00.000Z",
  };
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    listModelInvocations: async () => [invocation],
    rpc: async () => ({ data: [task] }),
  });

  const running = await adapter.listTaskModelEvidence({
    taskId,
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(running.cohortStatus, "awaiting_terminal_task");
  assert.equal(running.recordCount, 0);
  assert.equal(running.rejectedInvocationCount, 1);

  task = { ...task, status: "completed" };
  delete task.complexity;
  const legacy = await adapter.listTaskModelEvidence({
    taskId,
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(legacy.complexity, "unclassified");
  assert.equal(legacy.cohortStatus, "unclassified");
  assert.equal(legacy.recordCount, 1);
  assert.equal(legacy.cohorts.length, 0);
});

test("Entity Core task evidence is restricted to reviewer identities and fails closed on account switching", async () => {
  let sessionCall = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(++sessionCall <= 2 ? userId : otherUserId),
    listModelInvocations: async () => [],
    rpc: async () => ({ data: [{
      task_id: taskId,
      client_task_id: "task_client_123",
      trace_id: "trace_client_123",
      source_surface: "entity_core_web",
      capability_id: "general.public-web-research",
      objective: "A task.",
      complexity: "standard",
      status: "completed",
      version: 1,
      event_sequence: 2,
      execution_policy: "foreground_user_initiated",
      assigned_agent_ids: ["commander", "risk-auditor"],
      summary: null,
      created_at: "2026-12-07T11:00:00.000Z",
      updated_at: "2026-12-07T12:00:00.000Z",
    }] }),
  });

  await assert.rejects(
    adapter.listTaskModelEvidence({ taskId, requestedByAgentId: "data-scout" }),
    /Commander or Risk Auditor/,
  );

  sessionCall = 0;
  await assert.rejects(
    adapter.listTaskModelEvidence({ taskId }),
    /account changed while reading/,
  );
});


test("Entity Core v4 cohorts count only exact-capability tasks with same-run Risk Auditor approval", async () => {
  const tasks = Array.from({ length: 6 }, (_, index) => ({
    task_id: uuid(100 + index),
    client_task_id: "entity-client-" + index,
    trace_id: "entity-trace-" + index,
    conversation_id: "conversation_" + index,
    source_surface: "entity_core_web",
    capability_id: "general.public-web-research",
    objective: "Private objective " + index,
    complexity: "routine",
    status: "completed",
    version: 4,
    event_sequence: 8,
    execution_policy: "foreground_user_initiated",
    assigned_agent_ids: ["commander", "data-scout", "risk-auditor"],
    summary: "Completed.",
    created_at: "2026-12-07T10:00:00.000Z",
    updated_at: "2026-12-07T12:00:00.000Z",
  }));
  const invocations = tasks.map((task, index) => ({
    invocationId: "entity-invocation-" + index,
    agentId: "data-scout",
    accountId: userId,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    executionLocation: "browser",
    taskId: task.client_task_id,
    stepId: "collect-public-evidence",
    executionRunId: "entity-run-" + index,
    promptTemplateId: "entity-core.research.v1",
    promptHash: "sha256:" + "a".repeat(64),
    inputContractId: "entity-core.research.input.v1",
    status: "succeeded",
    outputHash: "sha256:" + "b".repeat(64),
    durationMs: 300 + index,
    usage: {},
    safetyDisposition: "permitted",
    recordedAt: "2026-12-07T11:00:00.000Z",
  }));
  const verifications = tasks.slice(0, 5).map((task, index) => ({
    verificationId: "verification-" + index,
    taskId: task.client_task_id,
    traceId: task.trace_id,
    executionRunId: "entity-run-" + index,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-public-evidence",
    reviewerStepId: "audit-public-evidence",
    reviewedInvocationId: "entity-invocation-" + index,
    reviewedModelOutputHash: "sha256:" + "b".repeat(64),
    reviewedToolInvocationId: "tool-data-scout-" + index,
    reviewedToolOutputHash: "sha256:" + "e".repeat(64),
    reviewerToolInvocationId: "tool-risk-" + index,
    reviewerToolOutputHash: "sha256:" + "f".repeat(64),
    accountId: userId,
    reviewScope: "source-provenance",
    verificationStatus: "passed",
    claimsIndependentlyVerified: false,
    reviewedOutputHash: "sha256:" + "c".repeat(64),
    reviewOutputHash: "sha256:" + "d".repeat(64),
    evidenceRefs: ["source-" + index],
    recordedAtUtc: "2026-12-07T11:30:00.000Z",
  }));
  const toolInvocations = tasks.slice(0, 5).flatMap((task, index) => [
    {
      invocationId: "tool-data-scout-" + index,
      taskId: task.client_task_id,
      traceId: task.trace_id,
      executionRunId: "entity-run-" + index,
      stepId: "collect-public-evidence",
      agentId: "data-scout",
      accountId: userId,
      status: "succeeded",
      resultDisposition: index === 1 ? "blocked" : "completed",
      outputHash: "sha256:" + "e".repeat(64),
    },
    {
      invocationId: "tool-risk-" + index,
      taskId: task.client_task_id,
      traceId: task.trace_id,
      executionRunId: "entity-run-" + index,
      stepId: "audit-public-evidence",
      agentId: "risk-auditor",
      accountId: userId,
      status: "succeeded",
      resultDisposition: index === 0 ? "blocked" : "completed",
      outputHash: "sha256:" + "f".repeat(64),
    },
  ]);
  const sessionReads = { count: 0 };
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => { sessionReads.count += 1; return session(); },
    rpc: async (name, args) => {
      if (name === "list_entity_core_tasks") {
        assert.equal(args.p_limit, 100);
        return { data: tasks };
      }
      if (name === "get_entity_core_task") {
        const task = tasks.find((item) => item.task_id === args.p_task_id);
        assert.ok(task, "task reads must remain inside the signed-in account's list");
        return { data: [task] };
      }
      throw new Error("Unexpected RPC " + name);
    },
    listModelInvocations: async ({ taskId: requestedTaskId }) =>
      invocations.filter((item) => item.taskId === requestedTaskId),
    listTaskVerifications: async ({ taskId: requestedTaskId }) =>
      verifications.filter((item) => item.taskId === requestedTaskId),
    listTaskToolInvocations: async ({ taskId: requestedTaskId }) =>
      toolInvocations.filter((item) => item.taskId === requestedTaskId),
  });

  const result = await adapter.listTaskModelEvidenceCohort({
    agentId: "data-scout",
    capabilityId: "general.public-web-research",
    complexity: "routine",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.status, "evidence");
  assert.equal(result.sourceRuntime, "entity-core");
  assert.equal(result.terminalTaskCount, 6);
  assert.equal(result.verifiedInvocationCount, 3, "blocked target and Risk tools cannot contribute to a verified cohort");
  assert.equal(result.verificationRejectedCount, 3);
  assert.equal(result.distinctTaskCount, 3);
  assert.equal(result.records.length, 3);
  assert.equal(result.records.every((item) => item.sourceRuntime === "entity-core"), true);
  assert.equal(result.records.every((item) => item.taskProfileId === "entity-core-capability:general.public-web-research"), true);
  assert.equal(result.records.every((item) => typeof item.sourceRunId === "string"), true);
  assert.equal(JSON.stringify(result).includes("Private objective"), false);
  assert.ok(sessionReads.count > 10, "owner session should be rechecked across canonical and local evidence reads");
});

test("Entity Core v4 rejects mismatched target, reviewer and account lineage plus stale reviews", async () => {
  const tasks = Array.from({ length: 6 }, (_, index) => ({
    task_id: uuid(200 + index),
    client_task_id: "entity-client-bound-" + index,
    trace_id: "entity-trace-bound-" + index,
    conversation_id: "conversation_bound_" + index,
    source_surface: "entity_core_web",
    capability_id: "general.public-web-research",
    objective: "Private objective " + index,
    complexity: "routine",
    status: "completed",
    version: 4,
    event_sequence: 8,
    execution_policy: "foreground_user_initiated",
    assigned_agent_ids: ["commander", "data-scout", "risk-auditor"],
    summary: "Completed.",
    created_at: "2026-12-07T10:00:00.000Z",
    updated_at: "2026-12-07T12:00:00.000Z",
  }));
  const invocations = tasks.map((task, index) => ({
    invocationId: "bound-invocation-" + index,
    agentId: "data-scout",
    accountId: userId,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    executionLocation: "browser",
    taskId: task.client_task_id,
    stepId: "collect-public-evidence",
    executionRunId: "bound-run-" + index,
    promptTemplateId: "entity-core.data-scout-synthesis.v1",
    promptHash: "sha256:" + "a".repeat(64),
    inputContractId: "entity-core.data-scout-synthesis.input.v1",
    status: "succeeded",
    outputHash: "sha256:" + String(index).repeat(64),
    durationMs: 300 + index,
    usage: {},
    safetyDisposition: "requires_review",
    recordedAt: "2026-12-07T11:00:00.000Z",
  }));
  const validVerifications = tasks.slice(0, 5).map((task, index) => ({
    verificationId: "bound-verification-" + index,
    taskId: task.client_task_id,
    traceId: task.trace_id,
    executionRunId: "bound-run-" + index,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-public-evidence",
    reviewerStepId: "audit-public-evidence",
    reviewedInvocationId: "bound-invocation-" + index,
    reviewedModelOutputHash: "sha256:" + String(index).repeat(64),
    reviewedToolInvocationId: "bound-tool-data-scout-" + index,
    reviewedToolOutputHash: "sha256:" + "e".repeat(64),
    reviewerToolInvocationId: "bound-tool-risk-" + index,
    reviewerToolOutputHash: "sha256:" + "f".repeat(64),
    accountId: userId,
    reviewScope: "source-provenance",
    verificationStatus: "passed",
    claimsIndependentlyVerified: false,
    reviewedOutputHash: "sha256:" + "c".repeat(64),
    reviewOutputHash: "sha256:" + "d".repeat(64),
    evidenceRefs: ["source-" + index],
    recordedAtUtc: "2026-12-07T11:30:00.000Z",
  }));
  const toolInvocations = tasks.slice(0, 5).flatMap((task, index) => [
    {
      invocationId: "bound-tool-data-scout-" + index,
      taskId: task.client_task_id,
      traceId: task.trace_id,
      executionRunId: "bound-run-" + index,
      stepId: "collect-public-evidence",
      agentId: "data-scout",
      accountId: userId,
      status: "succeeded",
      resultDisposition: "completed",
      outputHash: "sha256:" + "e".repeat(64),
    },
    {
      invocationId: "bound-tool-risk-" + index,
      taskId: task.client_task_id,
      traceId: task.trace_id,
      executionRunId: "bound-run-" + index,
      stepId: "audit-public-evidence",
      agentId: "risk-auditor",
      accountId: userId,
      status: "succeeded",
      resultDisposition: "completed",
      outputHash: "sha256:" + "f".repeat(64),
    },
  ]);
  const verifications = validVerifications.map((item, index) => {
    if (index === 0) return { ...item, reviewedStepId: "different-step" };
    if (index === 1) return { ...item, reviewedModelOutputHash: "sha256:" + "f".repeat(64) };
    if (index === 2) return { ...item, accountId: otherUserId };
    if (index === 3) return { ...item, reviewerToolInvocationId: "missing-reviewer-invocation" };
    if (index === 4) return { ...item, recordedAtUtc: "2026-10-01T11:30:00.000Z" };
    return item;
  });
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      if (name === "list_entity_core_tasks") {
        assert.equal(args.p_limit, 100);
        return { data: tasks };
      }
      if (name === "get_entity_core_task") {
        const task = tasks.find((item) => item.task_id === args.p_task_id);
        assert.ok(task);
        return { data: [task] };
      }
      throw new Error("Unexpected RPC " + name);
    },
    listModelInvocations: async ({ taskId }) => invocations.filter((item) => item.taskId === taskId),
    listTaskVerifications: async ({ taskId }) => verifications.filter((item) => item.taskId === taskId),
    listTaskToolInvocations: async ({ taskId }) => toolInvocations.filter((item) => item.taskId === taskId),
  });
  const result = await adapter.listTaskModelEvidenceCohort({
    agentId: "data-scout",
    capabilityId: "general.public-web-research",
    complexity: "routine",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.verifiedInvocationCount, 0);
  assert.equal(result.distinctTaskCount, 0);
  assert.equal(result.verificationRejectedCount, 6);
  assert.equal(result.records.length, 0);
});

test("Entity Core v4 evidence fails closed when the account changes during cohort collection", async () => {
  let sessionCount = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(++sessionCount < 5 ? userId : otherUserId),
    rpc: async (name) => {
      if (name === "list_entity_core_tasks") return { data: [{
        task_id: taskId, client_task_id: "entity-client-one", trace_id: "entity-trace-one",
        conversation_id: null, source_surface: "entity_core_web", capability_id: "general.public-web-research",
        objective: "Research.", complexity: "routine", status: "completed", version: 1, event_sequence: 2,
        execution_policy: "foreground_user_initiated", assigned_agent_ids: ["data-scout"], summary: null,
        created_at: "2026-12-07T10:00:00.000Z", updated_at: "2026-12-07T12:00:00.000Z",
      }] };
      return { data: [{
        task_id: taskId, client_task_id: "entity-client-one", trace_id: "entity-trace-one",
        conversation_id: null, source_surface: "entity_core_web", capability_id: "general.public-web-research",
        objective: "Research.", complexity: "routine", status: "completed", version: 1, event_sequence: 2,
        execution_policy: "foreground_user_initiated", assigned_agent_ids: ["data-scout"], summary: null,
        created_at: "2026-12-07T10:00:00.000Z", updated_at: "2026-12-07T12:00:00.000Z",
      }] };
    },
    listModelInvocations: async () => [],
    listTaskVerifications: async () => [],
  });
  await assert.rejects(() => adapter.listTaskModelEvidenceCohort({
    agentId: "data-scout",
    capabilityId: "general.public-web-research",
    complexity: "routine",
  }), /active account changed/);
});


test("Entity Core v4 cohorts recognize every registered producer-role Risk review scope and reject cross-role scope reuse", async () => {
  const capabilityId = "general.employee-evidence-scope-test";
  const now = "2026-12-08T13:00:00.000Z";

  async function collectCohort(agentId, reviewScope) {
    const tasks = Array.from({ length: 6 }, (_, index) => ({
      task_id: uuid(300 + index),
      client_task_id: "scope-client-" + index,
      trace_id: "scope-trace-" + index,
      conversation_id: "scope-conversation-" + index,
      source_surface: "entity_core_web",
      capability_id: capabilityId,
      objective: "Private scope-test objective " + index,
      complexity: "routine",
      status: "completed",
      version: 4,
      event_sequence: 8,
      execution_policy: "foreground_user_initiated",
      assigned_agent_ids: [agentId, "risk-auditor"],
      summary: "Completed.",
      created_at: "2026-12-08T09:00:00.000Z",
      updated_at: "2026-12-08T12:00:00.000Z",
    }));

    const invocations = tasks.map((task, index) => ({
      invocationId: "scope-model-" + index,
      agentId,
      accountId: userId,
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
      executionLocation: "browser",
      taskId: task.client_task_id,
      stepId: "specialist-work",
      executionRunId: "scope-run-" + index,
      promptTemplateId: "entity-core.scope-test.v1",
      promptHash: "sha256:" + "a".repeat(64),
      inputContractId: "entity-core.scope-test.input.v1",
      status: "succeeded",
      outputHash: "sha256:" + String(index + 1).repeat(64),
      durationMs: 250 + index,
      usage: {},
      safetyDisposition: "permitted",
      recordedAt: "2026-12-08T10:00:00.000Z",
    }));

    const verifications = tasks.slice(0, 5).map((task, index) => ({
      verificationId: "scope-review-" + index,
      taskId: task.client_task_id,
      traceId: task.trace_id,
      executionRunId: "scope-run-" + index,
      reviewerAgentId: "risk-auditor",
      reviewedAgentId: agentId,
      reviewedStepId: "specialist-work",
      reviewerStepId: "risk-review",
      reviewedInvocationId: "scope-model-" + index,
      reviewedModelOutputHash: "sha256:" + String(index + 1).repeat(64),
      reviewedToolInvocationId: "scope-tool-" + index,
      reviewedToolOutputHash: "sha256:" + "e".repeat(64),
      reviewerToolInvocationId: "scope-risk-tool-" + index,
      reviewerToolOutputHash: "sha256:" + "f".repeat(64),
      accountId: userId,
      reviewScope,
      verificationStatus: "passed",
      claimsIndependentlyVerified: false,
      reviewedOutputHash: "sha256:" + "c".repeat(64),
      reviewOutputHash: "sha256:" + "d".repeat(64),
      evidenceRefs: ["scope-evidence-" + index],
      recordedAtUtc: "2026-12-08T10:30:00.000Z",
    }));

    const toolInvocations = tasks.slice(0, 5).flatMap((task, index) => [
      {
        invocationId: "scope-tool-" + index,
        taskId: task.client_task_id,
        traceId: task.trace_id,
        executionRunId: "scope-run-" + index,
        stepId: "specialist-work",
        agentId,
        accountId: userId,
        status: "succeeded",
        resultDisposition: "completed",
        outputHash: "sha256:" + "e".repeat(64),
      },
      {
        invocationId: "scope-risk-tool-" + index,
        taskId: task.client_task_id,
        traceId: task.trace_id,
        executionRunId: "scope-run-" + index,
        stepId: "risk-review",
        agentId: "risk-auditor",
        accountId: userId,
        status: "succeeded",
        resultDisposition: "completed",
        outputHash: "sha256:" + "f".repeat(64),
      },
    ]);

    const adapter = createEntityCoreTaskLedgerAdapter({
      getSession: async () => session(),
      rpc: async (name, args) => {
        if (name === "list_entity_core_tasks") {
          assert.equal(args.p_limit, 100);
          return { data: tasks };
        }
        if (name === "get_entity_core_task") {
          const task = tasks.find((item) => item.task_id === args.p_task_id);
          assert.ok(task, "canonical task reads must remain account-scoped");
          return { data: [task] };
        }
        throw new Error("Unexpected RPC " + name);
      },
      listModelInvocations: async ({ taskId }) =>
        invocations.filter((item) => item.taskId === taskId),
      listTaskVerifications: async ({ taskId }) =>
        verifications.filter((item) => item.taskId === taskId),
      listTaskToolInvocations: async ({ taskId }) =>
        toolInvocations.filter((item) => item.taskId === taskId),
    });

    return adapter.listTaskModelEvidenceCohort({
      agentId,
      capabilityId,
      complexity: "routine",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      now,
    });
  }

  const supportedScopes = [
    ["data-scout", "source-provenance"],
    ["quant-strategist", "quantitative-output-integrity"],
    ["ux-intelligence", "experience-report-integrity"],
    ["commander", "commander-output-integrity"],
    ["commander", "public-research-output-integrity"],
    ["commander", "connected-system-report-integrity"],
  ];

  for (const [agentId, reviewScope] of supportedScopes) {
    const result = await collectCohort(agentId, reviewScope);
    assert.equal(result.status, "evidence", agentId + " / " + reviewScope);
    assert.equal(result.verifiedInvocationCount, 5, agentId + " / " + reviewScope);
    assert.equal(result.distinctTaskCount, 5, agentId + " / " + reviewScope);
    assert.equal(result.records.length, 5, agentId + " / " + reviewScope);
    assert.equal(result.records.every((item) => item.agentId === agentId), true);
    assert.equal(result.records.every((item) => item.sourceRuntime === "entity-core"), true);
    assert.equal(JSON.stringify(result).includes("Private scope-test objective"), false);
  }

  const mismatched = await collectCohort("ux-intelligence", "commander-output-integrity");
  assert.equal(mismatched.verifiedInvocationCount, 0);
  assert.equal(mismatched.distinctTaskCount, 0);
  assert.equal(mismatched.verificationRejectedCount, 6);
  assert.equal(mismatched.records.length, 0);
});


test("Entity Core v4 keeps omitted or invalid cohort complexity unclassified instead of assuming routine", async () => {
  const tasks = [{
    task_id: uuid(990),
    client_task_id: "entity-client-unclassified-default",
    trace_id: "entity-trace-unclassified-default",
    conversation_id: "entity-conversation-unclassified-default",
    source_surface: "entity_core_web",
    capability_id: "general.public-web-research",
    objective: "Private task objective must not enter model evidence.",
    complexity: "routine",
    status: "completed",
    version: 1,
    event_sequence: 2,
    execution_policy: "foreground_user_initiated",
    assigned_agent_ids: ["commander", "data-scout", "risk-auditor"],
    summary: "Completed.",
    created_at: "2026-12-09T09:00:00.000Z",
    updated_at: "2026-12-09T10:00:00.000Z",
  }];
  let taskReadCount = 0;
  let invocationReadCount = 0;
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      assert.equal(name, "list_entity_core_tasks");
      assert.equal(args.p_limit, 100);
      taskReadCount += 1;
      return { data: tasks };
    },
    listModelInvocations: async () => {
      invocationReadCount += 1;
      return [];
    },
    listTaskVerifications: async () => [],
    listTaskToolInvocations: async () => [],
  });

  for (const complexity of [undefined, "not-a-registered-complexity"]) {
    const result = await adapter.listTaskModelEvidenceCohort({
      agentId: "data-scout",
      capabilityId: "general.public-web-research",
      ...(complexity === undefined ? {} : { complexity }),
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      now: "2026-12-09T11:00:00.000Z",
    });
    assert.equal(result.status, "evidence");
    assert.equal(result.complexity, "unclassified");
    assert.equal(result.terminalTaskCount, 0,
      "A task explicitly classified as routine must not be borrowed when the request omits or misstates complexity.");
    assert.equal(result.distinctTaskCount, 0);
    assert.equal(result.records.length, 0);
    assert.equal(result.cohorts.length, 0);
  }
  assert.equal(taskReadCount, 2);
  assert.equal(invocationReadCount, 0,
    "Unclassified requests must not read or aggregate routine task invocation evidence.");
});


function recoveryTaskRow(status = "running") {
  return {
    task_id: taskId,
    client_task_id: "task_client_123",
    trace_id: "trace_client_123",
    conversation_id: "conversation_123",
    source_surface: "entity_core_web",
    capability_id: "general.public-web-research",
    objective: "Recover the state of a bounded public research task.",
    status,
    version: 7,
    event_sequence: 4,
    checkpoint_sequence: 1,
    execution_policy: "foreground_user_initiated",
    complexity: "standard",
    assigned_agent_ids: ["commander", "data-scout", "risk-auditor"],
    summary: "The task was interrupted while collecting public sources.",
    created_at: "2026-12-10T10:00:00.000Z",
    updated_at: "2026-12-10T10:05:00.000Z",
  };
}

function recoveryEventRow() {
  return {
    event_id: uuid(20), task_id: taskId, sequence: 4,
    event_type: "task_progress", from_status: "running", to_status: "running",
    source_surface: "entity_core_web", actor_type: "agent", actor_id: "data-scout",
    summary: "Saved a bounded research progress event.",
    details_json: { completedStep: "collect-public-sources" },
    created_at: "2026-12-10T10:05:00.000Z",
  };
}

function recoveryCheckpointRow() {
  return {
    checkpoint_id: uuid(21), task_id: taskId, sequence: 1,
    source_surface: "entity_core_web", source_sequence: 1,
    agent_id: "data-scout", step_id: "collect-public-sources",
    phase: "progress", progress: 40,
    state_json: { acceptedSourceCount: 2, nextCursor: "page-3" },
    created_at: "2026-12-10T10:04:00.000Z",
  };
}

test("read-only recovery bundle joins canonical task, events and checkpoints for one authenticated account", async () => {
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "get_entity_core_task") return { data: [recoveryTaskRow("interrupted")] };
      if (name === "list_entity_core_task_events") return { data: [recoveryEventRow()] };
      if (name === "list_entity_core_task_checkpoints") return { data: [recoveryCheckpointRow()] };
      throw new Error("Unexpected write or execution RPC: " + name);
    },
  });

  const bundle = await adapter.readRecoveryBundle(taskId, {
    accountId: userId,
    eventLimit: 1,
    checkpointLimit: 1,
  });
  assert.equal(bundle.status, "recovery_bundle");
  assert.equal(bundle.accountId, userId);
  assert.equal(bundle.task.taskId, taskId);
  assert.equal(bundle.task.status, "interrupted");
  assert.equal(bundle.events[0].sequence, 4);
  assert.equal(bundle.checkpoints[0].stepId, "collect-public-sources");
  assert.equal(bundle.eventsMayBeTruncated, true);
  assert.equal(bundle.checkpointsMayBeTruncated, true);
  assert.equal(bundle.resumeDisposition, "owner_review_required");
  assert.equal(bundle.resumeRequiresExplicitOwnerAction, true);
  assert.equal(bundle.automaticExecutionStarted, false);
  assert.equal(bundle.executionClaimAcquired, false);
  assert.equal(bundle.privateWorkspaceIncluded, false);
  assert.equal(bundle.privateMemoryIncluded, false);
  assert.equal(bundle.attachmentsIncluded, false);
  assert.deepEqual(calls.map(item => item.name), [
    "get_entity_core_task",
    "list_entity_core_task_events",
    "list_entity_core_task_checkpoints",
  ]);
  assert.equal(calls.some(item => /claim|resume|execute|write|update|save/i.test(item.name)), false);
  assert.equal(calls[1].args.p_limit, 1);
  assert.equal(calls[2].args.p_limit, 1);
});

test("terminal recovery bundles are review-only and never imply that a completed task can resume", async () => {
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async name => {
      if (name === "get_entity_core_task") return { data: [recoveryTaskRow("completed")] };
      if (name === "list_entity_core_task_events") return { data: [] };
      if (name === "list_entity_core_task_checkpoints") return { data: [] };
      throw new Error("Unexpected RPC: " + name);
    },
  });
  const bundle = await adapter.readRecoveryBundle(taskId);
  assert.equal(bundle.status, "recovery_bundle");
  assert.equal(bundle.resumeDisposition, "terminal_review_only");
  assert.equal(bundle.resumeRequiresExplicitOwnerAction, true);
  assert.equal(bundle.automaticExecutionStarted, false);
  assert.equal(bundle.executionClaimAcquired, false);
  assert.equal(bundle.eventsMayBeTruncated, false);
  assert.equal(bundle.checkpointsMayBeTruncated, false);
});

test("recovery bundle aborts if the authenticated owner changes between canonical task and event reads", async () => {
  const accounts = [userId, userId, otherUserId, otherUserId];
  let sessionReads = 0;
  const calls = [];
  const adapter = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(accounts[sessionReads++] ?? otherUserId),
    rpc: async name => {
      calls.push(name);
      if (name === "get_entity_core_task") return { data: [recoveryTaskRow()] };
      if (name === "list_entity_core_task_events") return { data: [recoveryEventRow()] };
      if (name === "list_entity_core_task_checkpoints") return { data: [recoveryCheckpointRow()] };
      throw new Error("Unexpected RPC: " + name);
    },
  });
  await assert.rejects(adapter.readRecoveryBundle(taskId), /account changed while reading canonical task events/);
  assert.deepEqual(calls, ["get_entity_core_task", "list_entity_core_task_events"]);
});

test("recovery bundle is unavailable when signed out or when the canonical ledger migration is missing", async () => {
  const signedOut = createEntityCoreTaskLedgerAdapter({
    getSession: async () => ({ data: { session: null, user: null } }),
    rpc: async () => { throw new Error("Recovery RPC must not run while signed out."); },
  });
  assert.deepEqual(await signedOut.readRecoveryBundle(taskId), {
    status: "unavailable", reason: "signed_out",
  });

  const missing = createEntityCoreTaskLedgerAdapter({
    getSession: async () => session(),
    rpc: async () => ({
      error: { code: "PGRST202", message: "Could not find the function in schema cache." },
    }),
  });
  assert.deepEqual(await missing.readRecoveryBundle(taskId), {
    status: "unavailable", reason: "migration_not_installed",
  });
});
