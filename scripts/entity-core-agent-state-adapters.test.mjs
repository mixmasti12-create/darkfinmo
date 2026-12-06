import test from "node:test";
import assert from "node:assert/strict";
import { createInitialEntityState } from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentStateAdapters } from "../src/entity-core-agent-state-adapters.mjs";

test("state adapters persist per-agent memory and checkpoint data through injected Entity Core storage", async () => {
  let state = {
    ...createInitialEntityState(),
    tasks: [{ taskId: "task-1", traceId: "trace-1", executionRunId: "run-1", status: "running" }],
  };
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

  const checkpoint = await adapters.checkpoints.save({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1", executionRunId: "run-1", stepId: "collect",
    phase: "completed", recordedAt: "2026-12-05T03:40:00.000Z",
    state: { evidenceRefs: ["official-source-1"] },
  });
  assert.equal(checkpoint.phase, "completed");
  assert.ok(checkpoint.checkpointId);
  const loadedCheckpoint = await adapters.checkpoints.load({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1", executionRunId: "run-1", stepId: "collect",
  });
  assert.deepEqual(loadedCheckpoint.state, { evidenceRefs: ["official-source-1"] });
  assert.equal(loadedCheckpoint.checkpointId, checkpoint.checkpointId);
  assert.equal(await adapters.checkpoints.load({
    agentId: "risk-auditor", taskId: "task-1", traceId: "trace-1", executionRunId: "run-1", stepId: "collect",
  }), null);

  const invocation = await adapters.toolInvocations.start({
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    stepId: "collect",
    toolId: "entity-core-public-research",
    executorId: "entity-core-agent:data-scout",
    permissionKeys: ["entity.research.read"],
    attempt: 1,
    payload: { query: "PRIVATE USER INPUT MUST NOT BE STORED" },
  });
  assert.equal(invocation.status, "running");
  await adapters.toolInvocations.finish({
    invocationId: invocation.invocationId,
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    executionRunId: "run-1",
    status: "succeeded",
    output: { summary: "PRIVATE CAPABILITY OUTPUT MUST NOT BE STORED" },
  });
  assert.equal(state.agentToolInvocations[0].status, "succeeded");
  assert.match(state.agentToolInvocations[0].inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(state.agentToolInvocations[0].outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(state).includes("PRIVATE USER INPUT"), false);
  assert.equal(JSON.stringify(state).includes("PRIVATE CAPABILITY OUTPUT"), false);
  assert.ok(saves.length >= 4);
});

test("task workspaces persist bounded artifacts by agent, task and trace", async () => {
  let state = createInitialEntityState();
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    now: () => new Date("2026-12-05T03:40:00.000Z"),
    makeId: (prefix) => prefix + "-workspace-test",
  });

  const empty = await adapters.workspaces.load({
    agentId: "data-scout", taskId: "task-workspace-1", traceId: "trace-workspace-1",
  });
  assert.deepEqual(empty.artifacts, []);

  await adapters.workspaces.append({
    agentId: "data-scout",
    taskId: "task-workspace-1",
    traceId: "trace-workspace-1",
    stepId: "collect",
    entries: [{
      title: "Evidence summary",
      content: "Collected current filings and exchange disclosures.",
      evidenceRefs: ["filing-1", "exchange-1"],
    }],
  });

  const scoutWorkspace = await adapters.workspaces.load({
    agentId: "data-scout", taskId: "task-workspace-1", traceId: "trace-workspace-1",
  });
  assert.equal(scoutWorkspace.artifacts.length, 1);
  assert.equal(scoutWorkspace.artifacts[0].content, "Collected current filings and exchange disclosures.");
  assert.deepEqual(scoutWorkspace.artifacts[0].evidenceRefs, ["filing-1", "exchange-1"]);
  assert.equal((await adapters.workspaces.load({
    agentId: "risk-auditor", taskId: "task-workspace-1", traceId: "trace-workspace-1",
  })).artifacts.length, 0);
  assert.equal((await adapters.workspaces.load({
    agentId: "data-scout", taskId: "different-task", traceId: "trace-workspace-1",
  })).artifacts.length, 0);
  assert.equal((await adapters.workspaces.load({
    agentId: "data-scout", taskId: "task-workspace-1", traceId: "different-trace",
  })).artifacts.length, 0);

  await assert.rejects(() => adapters.workspaces.append({
    agentId: "data-scout",
    taskId: "task-workspace-1",
    traceId: "trace-workspace-2",
    stepId: "collect",
    entries: [{ title: "Trace mismatch", content: "Must not overwrite a different task trace." }],
  }), /task trace does not match/);
  await assert.rejects(() => adapters.workspaces.append({
    agentId: "data-scout",
    taskId: "task-workspace-1",
    traceId: "trace-workspace-1",
    stepId: "collect",
    entries: [{ title: "Credential leak", content: "api_key=sk_test_very_long_sensitive_value" }],
  }), /sensitive-value validation/);
  assert.equal(state.agentWorkspaces.length, 1);
});

test("parallel agent state writes are serialized and do not overwrite sibling updates", async () => {
  let state = {
    ...createInitialEntityState(),
    tasks: [{ taskId: "task-1", traceId: "trace-1", executionRunId: "run-1", status: "running" }],
  };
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
      agentId: "risk-auditor", taskId: "task-1", traceId: "trace-1", executionRunId: "run-1", stepId: "audit",
      phase: "started", recordedAt: "2026-12-05T03:40:00.000Z", state: { reviewed: false },
    }),
    adapters.workspaces.append({
      agentId: "ux-intelligence", taskId: "task-1", traceId: "trace-1", stepId: "review",
      entries: [{ title: "UX notes", content: "Keep the task status explicit." }],
    }),
  ]);

  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["quant-strategist"].length, 1);
  assert.equal(state.agentCheckpoints.length, 1);
  assert.equal(state.agentCheckpoints[0].agentId, "risk-auditor");
  assert.equal(state.agentWorkspaces.length, 1);
  assert.equal(state.agentWorkspaces[0].agentId, "ux-intelligence");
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
