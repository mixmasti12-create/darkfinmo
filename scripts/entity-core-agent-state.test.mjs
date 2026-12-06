import test from "node:test";
import assert from "node:assert/strict";
import {
  appendEntityAgentMemories,
  createInitialEntityState,
  getEntityAgentCheckpoint,
  recordEntityAgentCheckpoint,
  retrieveEntityAgentMemories,
  startEntityAgentToolInvocation,
  finishEntityAgentToolInvocation,
} from "../src/autonomous-entity-core.ts";

const now = new Date("2026-12-05T03:30:00.000Z");

test("agent memory is stored in separate namespaces and is not added to shared Entity memory", () => {
  let state = createInitialEntityState();
  state = appendEntityAgentMemories(state, "data-scout", [{
    title: "Research source preference",
    content: "Prefer primary sources and retain retrieval timestamps for evidence review.",
    evidenceRefs: ["source-1"],
  }], now.toISOString(), (prefix) => prefix + "-scout");
  state = appendEntityAgentMemories(state, "quant-strategist", [{
    title: "Calculation preference",
    content: "Keep deterministic formulas and input assumptions alongside scenario outputs.",
    evidenceRefs: ["calculation-1"],
  }], now.toISOString(), (prefix) => prefix + "-quant");

  assert.equal(state.memories.length, 0, "private agent memory must not be mixed into shared Entity memory");
  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["quant-strategist"].length, 1);
  assert.equal(state.agentMemories["data-scout"][0].verification, "internal-reflection");
  assert.deepEqual(state.agentMemories["data-scout"][0].evidenceRefs, ["source-1"]);
  assert.equal(retrieveEntityAgentMemories(state, "data-scout", "primary sources retrieval timestamps", 4, now).length, 1);
  assert.equal(retrieveEntityAgentMemories(state, "quant-strategist", "primary sources retrieval timestamps", 4, now).length, 0);
  assert.equal(retrieveEntityAgentMemories(state, "quant-strategist", "deterministic formulas scenario outputs", 4, now).length, 1);
});

test("agent memory deduplicates within its owner, stays separate across owners and enforces bounded writes", () => {
  let state = createInitialEntityState();
  const draft = {
    title: "Evidence handling",
    content: "Preserve publisher, source URL and retrieval timestamp.",
    source: "agent-reflection",
  };
  state = appendEntityAgentMemories(state, "data-scout", [draft, draft], now.toISOString(), (prefix) => prefix + "-1");
  assert.equal(state.agentMemories["data-scout"].length, 1);

  state = appendEntityAgentMemories(state, "risk-auditor", [draft], now.toISOString(), (prefix) => prefix + "-2");
  assert.equal(state.agentMemories["risk-auditor"].length, 1);
  assert.equal(state.agentMemories["data-scout"].length, 1);

  assert.throws(() => appendEntityAgentMemories(state, "data-scout", Array.from({ length: 7 }, () => draft), now.toISOString()), /no more than six/);
  assert.throws(() => appendEntityAgentMemories(state, "unknown-agent", [draft], now.toISOString()), /Unknown Entity Core agent/);
  assert.throws(() => appendEntityAgentMemories(state, "data-scout", [{
    ...draft,
    evidenceRefs: Array.from({ length: 21 }, (_, index) => "ref-" + index),
  }], now.toISOString()), /twenty evidence records/);
});

function runningTaskState(taskId = "task-1", traceId = "trace-1", executionRunId = "run-1") {
  const state = createInitialEntityState();
  return {
    ...state,
    tasks: [{ taskId, traceId, executionRunId, status: "running" }],
  };
}

test("per-agent task-step checkpoints preserve run IDs, attempts and completed immutability", () => {
  let id = 0;
  let state = runningTaskState();
  const checkpoint = {
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    stepId: "source-collection",
    phase: "started",
    state: { adapter: "public-search", cursor: 0 },
  };
  state = recordEntityAgentCheckpoint(state, checkpoint, now, (prefix) => prefix + "-" + (++id));
  let saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "trace-1", "run-1", "source-collection");
  assert.equal(saved.phase, "started");
  assert.equal(saved.attempt, 1);
  const firstCheckpointId = saved.checkpointId;

  state = recordEntityAgentCheckpoint(state, { ...checkpoint, phase: "failed", state: { reason: "temporary timeout" } }, now, (prefix) => prefix + "-" + (++id));
  saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "trace-1", "run-1", "source-collection");
  assert.equal(saved.phase, "failed");
  assert.equal(saved.attempt, 1);
  assert.equal(saved.checkpointId, firstCheckpointId);

  state = recordEntityAgentCheckpoint(state, { ...checkpoint, phase: "started", state: { adapter: "public-search", cursor: 2 } }, now, (prefix) => prefix + "-" + (++id));
  saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "trace-1", "run-1", "source-collection");
  assert.equal(saved.attempt, 2);
  assert.notEqual(saved.checkpointId, firstCheckpointId);
  assert.equal(state.agentCheckpoints.length, 2, "retry retains the prior failed attempt");

  state = recordEntityAgentCheckpoint(state, {
    ...checkpoint,
    phase: "completed",
    state: { evidenceRefs: ["source-1", "source-2"] },
  }, now, (prefix) => prefix + "-" + (++id));
  saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "trace-1", "run-1", "source-collection");
  assert.equal(saved.phase, "completed");
  assert.equal(saved.attempt, 2);

  const completedState = state;
  state = recordEntityAgentCheckpoint(state, { ...checkpoint, phase: "started", state: { cursor: 0 } }, now, (prefix) => prefix + "-" + (++id));
  assert.equal(state, completedState, "completed checkpoints are immutable and cannot be restarted");
  assert.equal(getEntityAgentCheckpoint(state, "risk-auditor", "task-1", "trace-1", "run-1", "source-collection"), null);
  assert.equal(getEntityAgentCheckpoint(state, "data-scout", "task-1", "trace-1", "different-run", "source-collection"), null);
});

test("agent checkpoint records reject invalid phases and oversized or non-object state", () => {
  const state = runningTaskState();
  const base = {
    agentId: "risk-auditor",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    stepId: "review",
    phase: "started",
    state: { finding: "No unsupported claims found." },
  };
  assert.throws(() => recordEntityAgentCheckpoint(state, { ...base, phase: "running" }), /phase is invalid/);
  assert.throws(() => recordEntityAgentCheckpoint(state, { ...base, state: [] }), /structured object/);
  assert.throws(() => recordEntityAgentCheckpoint(state, {
    ...base,
    state: { content: "x".repeat(41_000) },
  }), /40 KB limit/);
  assert.throws(() => recordEntityAgentCheckpoint(state, { ...base, executionRunId: "stale-run" }), /active source task/);
});

test("a started invocation can close when the same run moves to waiting-for-input, but no new call can start", () => {
  const inputHash = "sha256:" + "c".repeat(64);
  const outputHash = "sha256:" + "d".repeat(64);
  let state = runningTaskState();
  state = startEntityAgentToolInvocation(state, {
    invocationId: "tool-call-waiting",
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    stepId: "source-collection",
    toolId: "entity-core-public-research",
    executorId: "entity-core-agent:data-scout",
    permissionKeys: ["entity.research.read"],
    attempt: 1,
    inputHash,
  }, now);
  state = {
    ...state,
    tasks: state.tasks.map((task) => ({ ...task, status: "waiting-for-input" })),
  };
  assert.throws(() => startEntityAgentToolInvocation(state, {
    invocationId: "late-tool-call",
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    stepId: "follow-up",
    toolId: "entity-core-public-research",
    executorId: "entity-core-agent:data-scout",
    permissionKeys: ["entity.research.read"],
    attempt: 1,
    inputHash,
  }, now), /active source task/);
  state = finishEntityAgentToolInvocation(state, {
    invocationId: "tool-call-waiting",
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    status: "succeeded",
    outputHash,
  }, new Date(now.getTime() + 100));
  assert.equal(state.agentToolInvocations[0].status, "succeeded");
});

test("Entity Core records hash-only capability tool invocations with exact owner and run fencing", () => {
  const hashA = "sha256:" + "a".repeat(64);
  const hashB = "sha256:" + "b".repeat(64);
  const startedAt = new Date("2026-12-06T10:00:00.000Z");
  let state = runningTaskState();
  state = startEntityAgentToolInvocation(state, {
    invocationId: "tool-call-1",
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    stepId: "collect",
    toolId: "entity-core-public-research",
    executorId: "entity-core-agent:data-scout",
    permissionKeys: ["entity.research.read", "entity.evidence.write"],
    attempt: 1,
    inputHash: hashA,
  }, startedAt);
  assert.equal(state.agentToolInvocations.length, 1);
  assert.equal(state.agentToolInvocations[0].status, "running");
  assert.equal(JSON.stringify(state).includes("PRIVATE USER INPUT"), false);

  state = finishEntityAgentToolInvocation(state, {
    invocationId: "tool-call-1",
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    status: "succeeded",
    outputHash: hashB,
  }, new Date("2026-12-06T10:00:02.500Z"));
  assert.equal(state.agentToolInvocations[0].status, "succeeded");
  assert.equal(state.agentToolInvocations[0].durationMs, 2500);
  assert.equal(state.agentToolInvocations[0].outputHash, hashB);
  assert.equal(JSON.stringify(state).includes("PRIVATE CAPABILITY OUTPUT"), false);
  assert.throws(() => finishEntityAgentToolInvocation(state, {
    invocationId: "tool-call-1",
    agentId: "risk-auditor",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    status: "succeeded",
    outputHash: hashB,
  }), /owner or run/);
  assert.throws(() => finishEntityAgentToolInvocation(state, {
    invocationId: "tool-call-1",
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    status: "succeeded",
    outputHash: hashB,
  }), /terminal state/);
});
