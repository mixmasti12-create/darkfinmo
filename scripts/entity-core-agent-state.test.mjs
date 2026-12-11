import test from "node:test";
import assert from "node:assert/strict";
import {
  appendEntityAgentMemories,
  createInitialEntityAgentOperationalState,
  createInitialEntityState,
  ENTITY_MAX_AGENT_STATUS_EVENTS,
  getEntityAgentOperationalStatus,
  transitionEntityTaskRecord,
  getEntityAgentCheckpoint,
  recordEntityAgentCheckpoint,
  retrieveEntityAgentMemories,
  setEntityAgentOperationalStatus,
} from "../src/autonomous-entity-core.ts";
import { readFile } from "node:fs/promises";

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

test("per-agent task-step checkpoints preserve attempts and do not downgrade completed work", () => {
  let state = createInitialEntityState();
  const checkpoint = {
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    stepId: "source-collection",
    phase: "started",
    state: { adapter: "public-search", cursor: 0 },
  };
  state = recordEntityAgentCheckpoint(state, checkpoint, now);
  let saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "source-collection");
  assert.equal(saved.phase, "started");
  assert.equal(saved.attempt, 1);

  state = recordEntityAgentCheckpoint(state, { ...checkpoint, phase: "failed", state: { reason: "temporary timeout" } }, now);
  saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "source-collection");
  assert.equal(saved.phase, "failed");
  assert.equal(saved.attempt, 1);

  state = recordEntityAgentCheckpoint(state, { ...checkpoint, phase: "started", state: { adapter: "public-search", cursor: 2 } }, now);
  saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "source-collection");
  assert.equal(saved.attempt, 2);

  state = recordEntityAgentCheckpoint(state, {
    ...checkpoint,
    phase: "completed",
    state: { evidenceRefs: ["source-1", "source-2"] },
  }, now);
  saved = getEntityAgentCheckpoint(state, "data-scout", "task-1", "source-collection");
  assert.equal(saved.phase, "completed");
  assert.equal(saved.attempt, 2);

  const completedState = state;
  state = recordEntityAgentCheckpoint(state, { ...checkpoint, phase: "started", state: { cursor: 0 } }, now);
  assert.equal(state, completedState, "completed checkpoints are immutable and cannot be restarted");
  assert.equal(getEntityAgentCheckpoint(state, "risk-auditor", "task-1", "source-collection"), null);
});

test("agent checkpoint records reject invalid phases and oversized or non-object state", () => {
  const state = createInitialEntityState();
  const base = {
    agentId: "risk-auditor",
    taskId: "task-1",
    traceId: "trace-1",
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
});


test("checkpoint lookup never falls back across an explicitly requested execution run", () => {
  let state = createInitialEntityState();
  let checkpointIndex = 0;
  const makeId = (prefix) => prefix + "-test-" + (++checkpointIndex);
  const base = {
    agentId: "data-scout",
    taskId: "task-isolated",
    traceId: "trace-isolated",
    stepId: "research",
    phase: "completed",
  };

  state = recordEntityAgentCheckpoint(state, {
    ...base,
    executionRunId: "run-one",
    state: { cursor: "run-one" },
  }, now, makeId);
  state = recordEntityAgentCheckpoint(state, {
    ...base,
    executionRunId: "run-two",
    state: { cursor: "run-two" },
  }, now, makeId);

  assert.equal(
    getEntityAgentCheckpoint(state, "data-scout", "task-isolated", "research", "run-one").state.cursor,
    "run-one",
  );
  assert.equal(
    getEntityAgentCheckpoint(state, "data-scout", "task-isolated", "research", "run-two").state.cursor,
    "run-two",
  );
  assert.equal(
    getEntityAgentCheckpoint(state, "data-scout", "task-isolated", "research", "run-three"),
    null,
    "an unknown explicit run ID must not return the latest checkpoint from another run",
  );
  assert.equal(
    getEntityAgentCheckpoint(state, "data-scout", "task-isolated", "research", ""),
    null,
    "an explicitly empty run ID must fail closed",
  );
  assert.equal(
    getEntityAgentCheckpoint(state, "data-scout", "task-isolated", "research", "   "),
    null,
    "an explicitly whitespace-only run ID must fail closed",
  );
  assert.equal(
    getEntityAgentCheckpoint(state, "data-scout", "task-isolated", "research", null).state.cursor,
    "run-two",
    "legacy callers without a run ID retain latest-checkpoint compatibility",
  );
});

test("Entity Core employee pause and resume are isolated and append an audit event", () => {
  let state = createInitialEntityAgentOperationalState();
  assert.equal(getEntityAgentOperationalStatus(state, "commander"), "active");
  assert.equal(getEntityAgentOperationalStatus(state, "data-scout"), "active");

  let eventNumber = 0;
  const makeId = (prefix) => prefix + "-" + (++eventNumber);
  state = setEntityAgentOperationalStatus(state, "data-scout", "paused", now, makeId);
  assert.equal(getEntityAgentOperationalStatus(state, "data-scout"), "paused");
  assert.equal(getEntityAgentOperationalStatus(state, "commander"), "active");
  assert.equal(getEntityAgentOperationalStatus(state, "quant-strategist"), "active");
  assert.deepEqual(state.events.at(-1), {
    eventId: "entity-agent-status-1",
    agentId: "data-scout",
    previousStatus: "active",
    status: "paused",
    occurredAt: now.toISOString(),
    source: "entity-core-web",
  });

  const unchanged = setEntityAgentOperationalStatus(state, "data-scout", "paused", now, makeId);
  assert.equal(unchanged, state, "re-applying the current status must not create a duplicate event");

  state = setEntityAgentOperationalStatus(state, "data-scout", "active", now, makeId);
  assert.equal(getEntityAgentOperationalStatus(state, "data-scout"), "active");
  assert.equal(state.events.length, 2);
  assert.equal(state.events[1].previousStatus, "paused");
  assert.equal(state.events[1].status, "active");
  assert.equal(state.events[1].eventId, "entity-agent-status-2");
});

test("the live Entity Core dispatcher reads the dedicated employee-control record at every role gate", async () => {
  const source = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(source, /getAgentStatus: async \(agentId: EntityCoreAgentId\)/);
  assert.match(source, /loadEntityAgentOperationalState\(\)/);
  assert.match(source, /getEntityAgentOperationalStatus\(operationalState, agentId\)/);
});

test("employee status rejects unknown roles and invalid values", () => {
  const state = createInitialEntityAgentOperationalState();
  assert.throws(
    () => setEntityAgentOperationalStatus(state, "unknown-agent", "paused"),
    /Unknown Entity Core agent/,
  );
  assert.throws(
    () => setEntityAgentOperationalStatus(state, "risk-auditor", "sleeping"),
    /must be active or paused/,
  );
});

test("employee status audit history is bounded", () => {
  let state = createInitialEntityAgentOperationalState();
  let id = 0;
  for (let index = 0; index < ENTITY_MAX_AGENT_STATUS_EVENTS + 12; index += 1) {
    state = setEntityAgentOperationalStatus(
      state,
      "data-scout",
      index % 2 === 0 ? "paused" : "active",
      now,
      (prefix) => prefix + "-" + (++id),
    );
  }
  assert.equal(state.events.length, ENTITY_MAX_AGENT_STATUS_EVENTS);
});

test("Entity Core employee controls are mounted and use the standalone durable status record", async () => {
  const [home, controls, store] = await Promise.all([
    readFile(new URL("../src/entity-core-home.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-agent-controls.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
  ]);
  assert.match(home, /<EntityCoreAgentControls \/>/);
  assert.match(controls, /updateEntityAgentOperationalStatus\(agentId, desired\)/);
  assert.match(controls, /ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT/);
  assert.match(store, /const AGENT_OPERATIONAL_STATE_KEY = "agent-operational-state"/);
  assert.match(store, /store\.put\(\{ key: AGENT_OPERATIONAL_STATE_KEY, state: nextState \}\)/);
});

test("owner cancellation is a persisted terminal Entity Core task state", () => {
  const initial = {
    tasks: [{
      taskId: "task-cancel-1",
      traceId: "trace-cancel-1",
      status: "running",
      summary: null,
      evidenceMemoryIds: [],
      executionRunId: "run-cancel-1",
      completedAt: null,
      updatedAt: now.toISOString(),
    }],
    taskTrace: [],
  };
  const cancelled = transitionEntityTaskRecord(
    initial,
    "task-cancel-1",
    "cancelled",
    { summary: "Owner requested cancellation." },
    now,
    (prefix) => prefix + "-cancelled",
  );
  assert.equal(cancelled.tasks[0].status, "cancelled");
  assert.equal(cancelled.tasks[0].summary, "Owner requested cancellation.");
  assert.equal(cancelled.tasks[0].completedAt, now.toISOString());
  assert.equal(cancelled.tasks[0].cancelledAt, now.toISOString());
  assert.equal(cancelled.taskTrace.at(-1).status, "cancelled");
  assert.throws(
    () => transitionEntityTaskRecord(cancelled, "task-cancel-1", "running", {}, now),
    /Invalid Entity Core task transition/,
    "a cancelled task must not be resumed as if it had merely been interrupted",
  );
});
