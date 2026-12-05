import test from "node:test";
import assert from "node:assert/strict";
import { createInitialEntityState } from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentStateAdapters } from "../src/entity-core-agent-state-adapters.mjs";

test("state adapters persist per-agent memory and checkpoint data through injected Entity Core storage", async () => {
  let state = createInitialEntityState();
  const saves = [];
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      saves.push(next);
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    now: () => new Date("2026-12-05T03:40:00.000Z"),
    makeId: (prefix) => prefix + "-test",
  });

  await adapters.memory.append({
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    entries: [{ title: "Primary-source rule", content: "Prefer official and first-party sources." }],
  });
  const scoutMemory = await adapters.memory.read({
    agentId: "data-scout", taskId: "task-1", objective: "official first-party sources", limit: 4,
  });
  const quantMemory = await adapters.memory.read({
    agentId: "quant-strategist", taskId: "task-1", objective: "official first-party sources", limit: 4,
  });
  assert.equal(scoutMemory.length, 1);
  assert.equal(quantMemory.length, 0);
  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.memories.length, 0);

  await adapters.checkpoints.save({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1", stepId: "collect",
    phase: "completed", recordedAt: "2026-12-05T03:40:00.000Z",
    state: { evidenceRefs: ["official-source-1"] },
  });
  const checkpoint = await adapters.checkpoints.load({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1", stepId: "collect",
  });
  assert.deepEqual(checkpoint, { evidenceRefs: ["official-source-1"] });
  assert.equal(await adapters.checkpoints.load({
    agentId: "risk-auditor", taskId: "task-1", traceId: "trace-1", stepId: "collect",
  }), null);
  assert.equal(saves.length, 2);
});

test("parallel agent state writes are serialized and do not overwrite sibling updates", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      state = next;
      return { supported: true };
    },
    now: () => new Date("2026-12-05T03:40:00.000Z"),
    makeId: (prefix) => prefix + "-" + Math.random().toString(36).slice(2),
  });

  await Promise.all([
    adapters.memory.append({
      agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
      entries: [{ title: "Source rules", content: "Keep source timestamps." }],
    }),
    adapters.memory.append({
      agentId: "quant-strategist", taskId: "task-1", traceId: "trace-1",
      entries: [{ title: "Quant rules", content: "Keep calculation assumptions." }],
    }),
    adapters.checkpoints.save({
      agentId: "risk-auditor", taskId: "task-1", traceId: "trace-1", stepId: "audit",
      phase: "started", recordedAt: "2026-12-05T03:40:00.000Z", state: { reviewed: false },
    }),
  ]);

  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["quant-strategist"].length, 1);
  assert.equal(state.agentCheckpoints.length, 1);
  assert.equal(state.agentCheckpoints[0].agentId, "risk-auditor");
});

test("state adapters surface non-persistent storage failures instead of reporting durable writes", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async () => ({ supported: false, backend: "memory-only", message: "IndexedDB unavailable." }),
  });
  await assert.rejects(
    () => adapters.memory.append({
      agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
      entries: [{ title: "Private note", content: "Do not claim durable persistence." }],
    }),
    /IndexedDB unavailable/,
  );
  assert.equal(state.agentMemories["data-scout"], undefined);
});
