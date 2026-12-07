import assert from "node:assert/strict";
import test from "node:test";
import {
  ENTITY_CORE_TASK_EVENT_TYPES,
  ENTITY_CORE_TASK_STATUS,
  isEntityCoreTaskTransitionAllowed,
  normalizeEntityCoreTaskCheckpoint,
  normalizeEntityCoreTaskDraft,
  normalizeEntityCoreTaskEvent,
  normalizeEntityCoreTaskRecord,
  validateEntityCoreTaskTransition,
} from "../src/entity-core-task-contract.mjs";

const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

function draft(overrides = {}) {
  return {
    clientTaskId: "task_client_1",
    traceId: "trace_client_1",
    conversationId: "conversation_1",
    sourceSurface: "entity_core_web",
    capabilityId: "general.public-web-research",
    objective: "Research the latest RBI policy and summarize the public evidence.",
    idempotencyKey: uuid(1),
    executionPolicy: "foreground_user_initiated",
    assignedAgentIds: ["commander", "data-scout", "risk-auditor"],
    plan: { route: "public-web-research", steps: [{ stepId: "collect", executorId: "entity-core-public-research" }] },
    ...overrides,
  };
}

test("canonical task draft normalizes identity, source, agents and plan without leaking extra fields", () => {
  const normalized = normalizeEntityCoreTaskDraft({
    ...draft(),
    ignoredAdminField: true,
    assignedAgentIds: ["commander", "data-scout", "commander"],
  });
  assert.equal(normalized.clientTaskId, "task_client_1");
  assert.equal(normalized.sourceSurface, "entity_core_web");
  assert.deepEqual(normalized.assignedAgentIds, ["commander", "data-scout"]);
  assert.deepEqual(normalized.plan, draft().plan);
  assert.equal("ignoredAdminField" in normalized, false);
  assert.equal(normalized.executionPolicy, "foreground_user_initiated");
});

test("canonical tasks accept bounded IDs and optional conversation linkage", () => {
  const normalized = normalizeEntityCoreTaskDraft(draft({ conversationId: null, executionPolicy: "manual_only" }));
  assert.equal(normalized.conversationId, null);
  assert.equal(normalized.executionPolicy, "manual_only");
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ clientTaskId: "x".repeat(121) })), /clientTaskId/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ traceId: "" })), /traceId/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ idempotencyKey: "not-a-uuid" })), /idempotencyKey/);
});

test("canonical task drafts reject unknown execution surfaces, capabilities and agents", () => {
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ sourceSurface: "unknown" })), /sourceSurface/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ capabilityId: "not a capability" })), /capabilityId/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ assignedAgentIds: ["rogue-agent"] })), /assignedAgentIds/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ assignedAgentIds: [] })), /assignedAgentIds/);
});

test("canonical objectives reject shell, privileged execution, deployment and paper/live trading requests", () => {
  for (const objective of [
    "Run a shell command on the server.",
    "Execute arbitrary code on the user's device.",
    "Deploy to production after the review.",
    "Research paper trading signals.",
    "Research a paper-trading simulator.",
    "Review a live-trading platform.",
    "Place a live buy order through a broker.",
    "Read API secrets from the environment.",
  ]) assert.throws(() => normalizeEntityCoreTaskDraft(draft({ objective })), /prohibited operation/);
});

test("canonical task policy does not allow background execution by implication", () => {
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ executionPolicy: "background_authorized" })), /background execution/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ executionPolicy: "automatic" })), /background execution/);
});

test("canonical task objectives and nested plan strings reject credential-like values", () => {
  for (const objective of [
    "Review this token: ghp_123456789012345678901234567890123456",
    "Check this header: Bearer abcdefghijklmnopqrstuvwxyz123456",
    "Use password=hunter2 to log in.",
    "Inspect JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefghijklmnop",
  ]) assert.throws(() => normalizeEntityCoreTaskDraft(draft({ objective })), /credential-like value/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({
    plan: { userText: "Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456" },
  })), /credential-like value/);
});

test("task plans and event details reject credential and privileged-operation keys", () => {
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ plan: { steps: [{ apiKey: "secret" }] } })), /blocked credential/);
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ plan: { nested: { shell: "run" } } })), /blocked credential/);
  assert.throws(() => normalizeEntityCoreTaskEvent({
    eventId: uuid(2), taskId: uuid(3), sequence: 1, eventType: "task_progress",
    sourceSurface: "entity_core_web", actorType: "agent", details: { authorization: "token" },
    occurredAt: "2026-12-05T00:00:00.000Z",
  }), /blocked credential/);
});

test("task and event summaries reject credential-like values", () => {
  assert.throws(() => normalizeEntityCoreTaskRecord({
    task_id: uuid(7), client_task_id: "task_7", trace_id: "trace_7",
    source_surface: "entity_core_web", capability_id: "general.public-web-research",
    objective: "Research public sources.", status: "running", version: 2,
    event_sequence: 3, execution_policy: "foreground_user_initiated",
    summary: "Header: Bearer abcdefghijklmnopqrstuvwxyz123456",
    created_at: "2026-12-05T10:00:00.000Z", updated_at: "2026-12-05T10:01:00.000Z",
  }), /credential-like value/);
  assert.throws(() => normalizeEntityCoreTaskEvent({
    event_id: uuid(8), task_id: uuid(7), sequence: 2, event_type: "task_progress",
    source_surface: "entity_core_web", actor_type: "agent",
    summary: "Use password=hunter2 to access.", details: {},
    created_at: "2026-12-05T10:02:00.000Z",
  }), /credential-like value/);
});

test("task records normalize database snake_case rows and reject invalid status/version", () => {
  const row = normalizeEntityCoreTaskRecord({
    task_id: uuid(4), client_task_id: "task_client_1", trace_id: "trace_client_1",
    conversation_id: "conversation_1", source_surface: "entity_core_web",
    capability_id: "general.public-web-research", objective: "Research public evidence.",
    status: "running", version: 3, event_sequence: 5, execution_policy: "foreground_user_initiated",
    summary: "Data Scout is collecting public sources.",
    created_at: "2026-12-05T10:00:00.000Z", updated_at: "2026-12-05T10:01:00.000Z",
  });
  assert.equal(row.taskId, uuid(4));
  assert.equal(row.status, "running");
  assert.equal(row.version, 3);
  assert.throws(() => normalizeEntityCoreTaskRecord({ ...row, status: "wat" }), /status/);
  assert.throws(() => normalizeEntityCoreTaskRecord({ ...row, version: 0 }), /version/);
});

test("canonical lifecycle accepts valid progress and blocks terminal-state resurrection", () => {
  assert.equal(ENTITY_CORE_TASK_STATUS.length, 14);
  assert.equal(ENTITY_CORE_TASK_EVENT_TYPES.includes("checkpoint_saved"), true);
  assert.equal(validateEntityCoreTaskTransition("created", "planned"), true);
  assert.equal(validateEntityCoreTaskTransition("running", "completed"), true);
  assert.equal(validateEntityCoreTaskTransition("interrupted", "queued"), true);
  assert.equal(isEntityCoreTaskTransitionAllowed("completed", "running"), false);
  assert.equal(isEntityCoreTaskTransitionAllowed("cancelled", "queued"), false);
  assert.throws(() => validateEntityCoreTaskTransition("completed", "running"), /cannot move/);
});

test("task events require ordered sequence, known event, source and actor", () => {
  const event = normalizeEntityCoreTaskEvent({
    event_id: uuid(5), task_id: uuid(4), sequence: 2, event_type: "task_started",
    from_status: "queued", to_status: "running", source_surface: "android_device",
    actor_type: "device", actor_id: "device-1", summary: "Android device claimed the task.",
    details_json: { progress: 0 }, created_at: "2026-12-05T10:02:00.000Z",
  });
  assert.equal(event.sequence, 2);
  assert.equal(event.status, "running");
  assert.equal(event.actorType, "device");
  assert.throws(() => normalizeEntityCoreTaskEvent({ ...event, sequence: 0 }), /sequence/);
  assert.throws(() => normalizeEntityCoreTaskEvent({ ...event, eventType: "custom_action" }), /eventType/);
});

test("checkpoints bind an allowed agent, step, bounded progress and safe payload", () => {
  const checkpoint = normalizeEntityCoreTaskCheckpoint({
    task_id: uuid(4), sequence: 4, agent_id: "risk-auditor", step_id: "audit-evidence",
    phase: "progress", progress: 65, state_json: { auditedSources: 4 },
    created_at: "2026-12-05T10:03:00.000Z",
  });
  assert.equal(checkpoint.sequence, 4);
  assert.equal(checkpoint.progress, 65);
  assert.equal(checkpoint.agentId, "risk-auditor");
  assert.throws(() => normalizeEntityCoreTaskCheckpoint({ ...checkpoint, agentId: "root" }), /agentId/);
  assert.throws(() => normalizeEntityCoreTaskCheckpoint({ ...checkpoint, progress: 101 }), /progress/);
  assert.throws(() => normalizeEntityCoreTaskCheckpoint({ ...checkpoint, state: { privateKey: "x" } }), /blocked credential/);
});

test("task payloads enforce byte and nesting limits", () => {
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ plan: { text: "x".repeat(33_000) } })), /byte limit/);
  const deepPlan = { a: { b: { c: { d: { e: { f: { g: true } } } } } } };
  assert.throws(() => normalizeEntityCoreTaskDraft(draft({ plan: deepPlan })), /nesting depth/);
  assert.throws(() => normalizeEntityCoreTaskEvent({
    eventId: uuid(2), taskId: uuid(3), sequence: 1, eventType: "task_progress",
    sourceSurface: "entity_core_web", actorType: "agent", details: { body: "x".repeat(3_000) },
    occurredAt: "2026-12-05T00:00:00.000Z",
  }), /byte limit/);
});


test("Entity Core complexity is explicit, validated and backward-safe", () => {
  assert.equal(normalizeEntityCoreTaskDraft(draft({ complexity: "complex" })).complexity, "complex");
  assert.equal(normalizeEntityCoreTaskDraft(draft()).complexity, "unclassified");
  for (const invalid of ["critical", "medium", 2]) {
    assert.throws(() => normalizeEntityCoreTaskDraft(draft({ complexity: invalid })), /complexity/);
  }
  const row = normalizeEntityCoreTaskRecord({
    task_id: uuid(41), client_task_id: "task_client_41", trace_id: "trace_41",
    source_surface: "entity_core_web", capability_id: "general.public-web-research",
    objective: "Research public sources.", status: "completed", version: 2,
    event_sequence: 3, execution_policy: "foreground_user_initiated",
    created_at: "2026-12-07T10:00:00.000Z", updated_at: "2026-12-07T11:00:00.000Z",
  });
  assert.equal(row.complexity, "unclassified");
  assert.deepEqual(row.assignedAgentIds, []);
  assert.deepEqual(normalizeEntityCoreTaskRecord({
    task_id: uuid(42), client_task_id: "task_client_42", trace_id: "trace_42",
    source_surface: "entity_core_web", capability_id: "general.public-web-research",
    objective: "Research public sources.", status: "completed", version: 2,
    event_sequence: 3, execution_policy: "foreground_user_initiated",
    complexity: "standard", assigned_agent_ids: ["commander", "risk-auditor"],
    created_at: "2026-12-07T10:00:00.000Z", updated_at: "2026-12-07T11:00:00.000Z",
  }).assignedAgentIds, ["commander", "risk-auditor"]);
  assert.throws(() => normalizeEntityCoreTaskRecord({
    task_id: uuid(43), client_task_id: "task_client_43", trace_id: "trace_43",
    source_surface: "entity_core_web", capability_id: "general.public-web-research",
    objective: "Research public sources.", status: "completed", version: 2,
    event_sequence: 3, execution_policy: "foreground_user_initiated",
    complexity: "critical",
    created_at: "2026-12-07T10:00:00.000Z", updated_at: "2026-12-07T11:00:00.000Z",
  }), /complexity/);
});
