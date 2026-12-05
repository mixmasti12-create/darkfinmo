import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTITY_CORE_AGENT_IDS,
  ENTITY_CORE_AGENT_PROFILES,
  createEntityCoreAgentRuntime,
} from "../src/entity-core-agent-runtime.mjs";
import { createInitialEntityState } from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentCapabilityExecutors } from "../src/entity-core-agent-dispatch.mjs";

function makeRuntime(overrides = {}) {
  const calls = { memoryReads: [], memoryWrites: [], checkpointLoads: [], checkpoints: [], skills: [], workspaces: [], authorization: [] };
  const runtime = createEntityCoreAgentRuntime({
    handlers: {
      "data-scout": async ({ identity, privateMemory, resumeCheckpoint, skills, workspace, modelCentre }) => {
        assert.equal(identity.agentId, "data-scout");
        assert.equal(privateMemory[0].owner, "data-scout");
        assert.equal(resumeCheckpoint.checkpointOwner, "data-scout");
        assert.equal(skills[0].agentId, "data-scout");
        assert.equal(workspace.owner, "data-scout");
        assert.equal(modelCentre.id, "shared-model-centre");
        return {
          summary: "Collected two source leads.",
          evidenceRefs: ["source-1", "source-2"],
          memoryEntries: [{ title: "Research pattern", content: "Prefer primary sources and retain retrieval timestamps." }],
        };
      },
      ...(overrides.handlers ?? {}),
    },
    memory: {
      read: async ({ agentId, taskId, limit }) => {
        calls.memoryReads.push({ agentId, taskId, limit });
        return [{ owner: agentId, title: "Private note" }];
      },
      append: async ({ agentId, entries }) => {
        calls.memoryWrites.push({ agentId, entries });
      },
      ...(overrides.memory ?? {}),
    },
    checkpoints: {
      load: async ({ agentId, taskId }) => {
        calls.checkpointLoads.push({ agentId, taskId });
        return { checkpointOwner: agentId, resume: true };
      },
      save: async (checkpoint) => { calls.checkpoints.push(checkpoint); },
      ...(overrides.checkpoints ?? {}),
    },
    loadSkills: async ({ agentId }) => {
      calls.skills.push(agentId);
      return [{ agentId, skillId: agentId + ".approved-skill" }];
    },
    createWorkspace: async ({ agentId }) => {
      calls.workspaces.push(agentId);
      return { owner: agentId, files: [] };
    },
    modelCentre: { id: "shared-model-centre" },
    ...overrides,
    authorize: async (request) => {
      calls.authorization.push(request);
      return overrides.authorize ? overrides.authorize(request) : true;
    },
  });
  return { runtime, calls };
}

function invocation(agentId = "data-scout", executorId = "entity-core-agent:data-scout") {
  return {
    task: {
      taskId: "task-1",
      traceId: "trace-1",
      objective: "Research this user request.",
      capabilityId: "general.public-web-research",
      status: "running",
    },
    step: {
      stepId: "collect",
      instruction: "Collect public evidence.",
      expectedOutcome: "Timestamped evidence records.",
      agentId,
      executorId,
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  };
}

test("the universal runtime exposes six stable agent identities with separated responsibilities", () => {
  assert.deepEqual(ENTITY_CORE_AGENT_IDS, [
    "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
  ]);
  assert.equal(Object.keys(ENTITY_CORE_AGENT_PROFILES).length, 6);
  assert.match(ENTITY_CORE_AGENT_PROFILES["evolution-agent"].autonomy, /Advisory only/);
  assert.match(ENTITY_CORE_AGENT_PROFILES["quant-strategist"].autonomy, /cannot execute trades/);
});

test("a role-scoped executor receives only its own private memory and saves agent checkpoints", async () => {
  const { runtime, calls } = makeRuntime();
  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());

  assert.equal(output.agentId, "data-scout");
  assert.equal(output.summary, "Collected two source leads.");
  assert.deepEqual(output.evidenceRefs, ["source-1", "source-2"]);
  assert.equal(output.memoryWriteStatus, "saved");
  assert.equal(Object.hasOwn(output, "memoryEntries"), false);
  assert.deepEqual(calls.memoryReads, [{ agentId: "data-scout", taskId: "task-1", limit: 6 }]);
  assert.deepEqual(calls.memoryWrites, [{
    agentId: "data-scout",
    entries: [{
      title: "Research pattern",
      content: "Prefer primary sources and retain retrieval timestamps.",
      source: "agent-reflection",
      evidenceRefs: [],
    }],
  }]);
  assert.deepEqual(calls.checkpoints.map((item) => item.phase), ["started", "completed"]);
  assert.ok(calls.checkpoints.every((item) => item.agentId === "data-scout"));
  assert.deepEqual(calls.skills, ["data-scout"]);
  assert.deepEqual(calls.workspaces, ["data-scout"]);
});

test("the runtime reloads the same agent's task workspace and saves its bounded step artifact", async () => {
  const calls = { loads: [], writes: [] };
  const priorArtifact = {
    id: "artifact-prior",
    stepId: "collect",
    title: "Prior research",
    content: "Official filing links were collected.",
    evidenceRefs: ["filing-1"],
    recordedAt: "2026-12-05T04:00:00.000Z",
  };
  const { runtime } = makeRuntime({
    handlers: {
      "data-scout": async ({ workspace }) => {
        assert.equal(workspace.agentId, "data-scout");
        assert.equal(workspace.taskId, "task-1");
        assert.equal(workspace.artifacts.length, 1);
        assert.equal(workspace.artifacts[0].id, "artifact-prior");
        return {
          summary: "Verified the filing dates against the issuer page.",
          evidenceRefs: ["filing-1", "issuer-page-2"],
          workspaceEntries: [{
            title: "Verification notes",
            content: "Issuer filing date and exchange publication date agree.",
            evidenceRefs: ["filing-1", "issuer-page-2"],
          }],
        };
      },
    },
    workspaces: {
      load: async (input) => {
        calls.loads.push(input);
        return {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          artifacts: [priorArtifact],
          updatedAt: "2026-12-05T04:00:00.000Z",
        };
      },
      append: async (input) => { calls.writes.push(input); },
    },
  });

  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.workspaceWriteStatus, "saved");
  assert.equal(Object.hasOwn(output, "workspaceEntries"), false);
  assert.deepEqual(calls.loads, [{
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
  }]);
  assert.equal(calls.writes.length, 1);
  assert.deepEqual(calls.writes[0], {
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    stepId: "collect",
    entries: [
      {
        title: "Step result: collect",
        content: "Verified the filing dates against the issuer page.",
        evidenceRefs: ["filing-1", "issuer-page-2"],
      },
      {
        title: "Verification notes",
        content: "Issuer filing date and exchange publication date agree.",
        evidenceRefs: ["filing-1", "issuer-page-2"],
      },
    ],
  });
});

test("agent execution is denied by default unless the explicit Core authorizer grants its role permissions", async () => {
  const { runtime, calls } = makeRuntime({ authorize: () => false });
  assert.equal(await runtime.authorizeStep(invocation()), false);
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /permission check denied/,
  );
  assert.equal(calls.memoryReads.length, 0);
  assert.equal(calls.checkpoints.length, 0);
});

test("executor identity cannot be substituted or used by another agent", async () => {
  const { runtime } = makeRuntime();
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](
      invocation("risk-auditor", "entity-core-agent:data-scout"),
    ),
    /outside its registered identity/,
  );
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](
      invocation("data-scout", "entity-core-agent:commander"),
    ),
    /outside its registered identity/,
  );
});

test("private memory writes have their own permission check and denied proposals stay private", async () => {
  const { runtime, calls } = makeRuntime({
    authorize: (request) => request.operation !== "memory.write",
  });
  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.memoryWriteStatus, "denied");
  assert.equal(calls.memoryWrites.length, 0);
  assert.ok(calls.authorization.some((request) => request.operation === "memory.write"));
});

test("failed agent work records a failed checkpoint and never produces a success output", async () => {
  const { runtime, calls } = makeRuntime({
    handlers: { "data-scout": async () => { throw new Error("source adapter unavailable"); } },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /source adapter unavailable/,
  );
  assert.deepEqual(calls.checkpoints.map((item) => item.phase), ["started", "failed"]);
  assert.match(calls.checkpoints.at(-1).state.error, /source adapter unavailable/);
});

test("only explicitly registered agent handlers become universal task executors", () => {
  const { runtime } = makeRuntime();
  assert.deepEqual(runtime.getExecutorIds(), ["entity-core-agent:data-scout"]);
  assert.equal(awaitableNoop(runtime), true);
  assert.equal(runtime.getAgentProfile("commander").agentId, "commander");
});

function awaitableNoop(runtime) {
  return !runtime.getExecutors()["entity-core-agent:commander"];
}

test("missing private-memory, checkpoint or authorizer adapters fail closed", () => {
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    authorize: () => true,
    checkpoints: { load: async () => null, save: async () => undefined },
  }), /private-memory/);
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    authorize: () => true,
    memory: { read: async () => [], append: async () => undefined },
  }), /checkpoint/);
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    memory: { read: async () => [], append: async () => undefined },
    checkpoints: { load: async () => null, save: async () => undefined },
  }), /authorizer/);
});

test("unknown handlers and malformed private-memory records are rejected", async () => {
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: { "unknown-agent": async () => ({}) },
    memory: { read: async () => [], append: async () => undefined },
    checkpoints: { load: async () => null, save: async () => undefined },
    authorize: () => true,
  }), /Unknown Entity Core agent/);

  const { runtime } = makeRuntime({
    memory: {
      read: async () => ({ shared: true }),
      append: async () => undefined,
    },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /invalid number of records/,
  );
});


test("chat capability steps execute inside the matching universal agent runtime", async () => {
  let state = createInitialEntityState();
  const capabilityCalls = [];
  const executionPlan = {
    version: 1,
    route: "public-web-research",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [{
      stepId: "collect-public-evidence",
      instruction: "Collect timestamped public evidence.",
      expectedOutcome: "A bounded evidence set.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      dependsOn: [],
    }],
  };
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan,
    capabilityExecutors: {
      "entity-core-public-research": async (input) => {
        capabilityCalls.push({
          taskId: input.task.taskId,
          capabilityId: input.task.capabilityId,
          stepId: input.step.stepId,
          agentId: input.step.agentId,
          executorId: input.step.executorId,
          entityAgentId: input.context.entityAgent.agentId,
          workspace: input.context.entityAgent.workspace,
          modelCentre: input.context.entityAgent.modelCentre,
        });
        return {
          taskDisposition: "completed",
          summary: "Collected two timestamped source leads.",
          evidenceRefs: ["source-1", "source-2"],
          memoryEntries: [{
            title: "Research preference",
            content: "Preserve source URLs and retrieval timestamps.",
            evidenceRefs: ["source-1"],
          }],
        };
      },
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    authorize: async ({ operation, agentId, task, step, context }) => (
      context.userInitiated === true
      && task.taskId === "task-bridge-1"
      && task.traceId === "trace-bridge-1"
      && task.conversationId === "conversation-bridge-1"
      && task.capabilityId === "general.public-web-research"
      && step.agentId === agentId
      && step.executorId === "entity-core-agent:" + agentId
      && context.entityCoreCapabilityExecutorId === "entity-core-public-research"
      && ["agent.execute", "memory.read", "memory.write", "workspace.read", "workspace.write"].includes(operation)
    ),
    loadSkills: async ({ agentId, capabilityId }) => [{
      agentId,
      capabilityId,
      skillId: "general.public-web-research",
    }],
    modelCentre: { id: "shared-browser-model-kernel" },
  });

  assert.deepEqual(bridge.getAgentIds(), ["data-scout"]);
  assert.deepEqual(bridge.getExecutorIds(), ["entity-core-public-research"]);
  const result = await bridge.executors["entity-core-public-research"]({
    task: {
      taskId: "task-bridge-1",
      traceId: "trace-bridge-1",
      conversationId: "conversation-bridge-1",
      objective: "Research the selected topic.",
      capabilityId: "general.public-web-research",
      status: "running",
    },
    step: {
      stepId: "collect-public-evidence",
      instruction: "Collect timestamped public evidence.",
      expectedOutcome: "A bounded evidence set.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  });

  assert.equal(result.agentId, "data-scout");
  assert.equal(result.taskDisposition, "completed");
  assert.equal(result.memoryWriteStatus, "saved");
  assert.deepEqual(result.evidenceRefs, ["source-1", "source-2"]);
  assert.equal(result.workspaceWriteStatus, "saved");
  assert.equal(capabilityCalls.length, 1);
  assert.equal(capabilityCalls[0].executorId, "entity-core-public-research", "the underlying handler receives its original capability identity");
  assert.equal(capabilityCalls[0].agentId, "data-scout");
  assert.equal(capabilityCalls[0].entityAgentId, "data-scout");
  assert.equal(capabilityCalls[0].modelCentre.id, "shared-browser-model-kernel");
  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["data-scout"][0].evidenceRefs[0], "source-1");
  assert.equal(state.agentCheckpoints.length, 1);
  assert.equal(state.agentCheckpoints[0].agentId, "data-scout");
import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTITY_CORE_AGENT_IDS,
  ENTITY_CORE_AGENT_PROFILES,
  createEntityCoreAgentRuntime,
} from "../src/entity-core-agent-runtime.mjs";
import { createInitialEntityState } from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentCapabilityExecutors } from "../src/entity-core-agent-dispatch.mjs";

function makeRuntime(overrides = {}) {
  const calls = { memoryReads: [], memoryWrites: [], checkpointLoads: [], checkpoints: [], skills: [], workspaces: [], authorization: [] };
  const runtime = createEntityCoreAgentRuntime({
    handlers: {
      "data-scout": async ({ identity, privateMemory, resumeCheckpoint, skills, workspace, modelCentre }) => {
        assert.equal(identity.agentId, "data-scout");
        assert.equal(privateMemory[0].owner, "data-scout");
        assert.equal(resumeCheckpoint.checkpointOwner, "data-scout");
        assert.equal(skills[0].agentId, "data-scout");
        assert.equal(workspace.owner, "data-scout");
        assert.equal(modelCentre.id, "shared-model-centre");
        return {
          summary: "Collected two source leads.",
          evidenceRefs: ["source-1", "source-2"],
          memoryEntries: [{ title: "Research pattern", content: "Prefer primary sources and retain retrieval timestamps." }],
        };
      },
      ...(overrides.handlers ?? {}),
    },
    memory: {
      read: async ({ agentId, taskId, limit }) => {
        calls.memoryReads.push({ agentId, taskId, limit });
        return [{ owner: agentId, title: "Private note" }];
      },
      append: async ({ agentId, entries }) => {
        calls.memoryWrites.push({ agentId, entries });
      },
      ...(overrides.memory ?? {}),
    },
    checkpoints: {
      load: async ({ agentId, taskId }) => {
        calls.checkpointLoads.push({ agentId, taskId });
        return { checkpointOwner: agentId, resume: true };
      },
      save: async (checkpoint) => { calls.checkpoints.push(checkpoint); },
      ...(overrides.checkpoints ?? {}),
    },
    loadSkills: async ({ agentId }) => {
      calls.skills.push(agentId);
      return [{ agentId, skillId: agentId + ".approved-skill" }];
    },
    createWorkspace: async ({ agentId }) => {
      calls.workspaces.push(agentId);
      return { owner: agentId, files: [] };
    },
    modelCentre: { id: "shared-model-centre" },
    ...overrides,
    authorize: async (request) => {
      calls.authorization.push(request);
      return overrides.authorize ? overrides.authorize(request) : true;
    },
  });
  return { runtime, calls };
}

function invocation(agentId = "data-scout", executorId = "entity-core-agent:data-scout") {
  return {
    task: {
      taskId: "task-1",
      traceId: "trace-1",
      objective: "Research this user request.",
      capabilityId: "general.public-web-research",
      status: "running",
    },
    step: {
      stepId: "collect",
      instruction: "Collect public evidence.",
      expectedOutcome: "Timestamped evidence records.",
      agentId,
      executorId,
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  };
}

test("the universal runtime exposes six stable agent identities with separated responsibilities", () => {
  assert.deepEqual(ENTITY_CORE_AGENT_IDS, [
    "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
  ]);
  assert.equal(Object.keys(ENTITY_CORE_AGENT_PROFILES).length, 6);
  assert.match(ENTITY_CORE_AGENT_PROFILES["evolution-agent"].autonomy, /Advisory only/);
  assert.match(ENTITY_CORE_AGENT_PROFILES["quant-strategist"].autonomy, /cannot execute trades/);
});

test("a role-scoped executor receives only its own private memory and saves agent checkpoints", async () => {
  const { runtime, calls } = makeRuntime();
  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());

  assert.equal(output.agentId, "data-scout");
  assert.equal(output.summary, "Collected two source leads.");
  assert.deepEqual(output.evidenceRefs, ["source-1", "source-2"]);
  assert.equal(output.memoryWriteStatus, "saved");
  assert.equal(Object.hasOwn(output, "memoryEntries"), false);
  assert.deepEqual(calls.memoryReads, [{ agentId: "data-scout", taskId: "task-1", limit: 6 }]);
  assert.deepEqual(calls.memoryWrites, [{
    agentId: "data-scout",
    entries: [{
      title: "Research pattern",
      content: "Prefer primary sources and retain retrieval timestamps.",
      source: "agent-reflection",
      evidenceRefs: [],
    }],
  }]);
  assert.deepEqual(calls.checkpoints.map((item) => item.phase), ["started", "completed"]);
  assert.ok(calls.checkpoints.every((item) => item.agentId === "data-scout"));
  assert.deepEqual(calls.skills, ["data-scout"]);
  assert.deepEqual(calls.workspaces, ["data-scout"]);
});

test("the runtime reloads the same agent's task workspace and saves its bounded step artifact", async () => {
  const calls = { loads: [], writes: [] };
  const priorArtifact = {
    id: "artifact-prior",
    stepId: "collect",
    title: "Prior research",
    content: "Official filing links were collected.",
    evidenceRefs: ["filing-1"],
    recordedAt: "2026-12-05T04:00:00.000Z",
  };
  const { runtime } = makeRuntime({
    handlers: {
      "data-scout": async ({ workspace }) => {
        assert.equal(workspace.agentId, "data-scout");
        assert.equal(workspace.taskId, "task-1");
        assert.equal(workspace.artifacts.length, 1);
        assert.equal(workspace.artifacts[0].id, "artifact-prior");
        return {
          summary: "Verified the filing dates against the issuer page.",
          evidenceRefs: ["filing-1", "issuer-page-2"],
          workspaceEntries: [{
            title: "Verification notes",
            content: "Issuer filing date and exchange publication date agree.",
            evidenceRefs: ["filing-1", "issuer-page-2"],
          }],
        };
      },
    },
    workspaces: {
      load: async (input) => {
        calls.loads.push(input);
        return {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          artifacts: [priorArtifact],
          updatedAt: "2026-12-05T04:00:00.000Z",
        };
      },
      append: async (input) => { calls.writes.push(input); },
    },
  });

  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.workspaceWriteStatus, "saved");
  assert.equal(Object.hasOwn(output, "workspaceEntries"), false);
  assert.deepEqual(calls.loads, [{
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
  }]);
  assert.equal(calls.writes.length, 1);
  assert.deepEqual(calls.writes[0], {
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    stepId: "collect",
    entries: [
      {
        title: "Step result: collect",
        content: "Verified the filing dates against the issuer page.",
        evidenceRefs: ["filing-1", "issuer-page-2"],
      },
      {
        title: "Verification notes",
        content: "Issuer filing date and exchange publication date agree.",
        evidenceRefs: ["filing-1", "issuer-page-2"],
      },
    ],
  });
});

test("agent execution is denied by default unless the explicit Core authorizer grants its role permissions", async () => {
  const { runtime, calls } = makeRuntime({ authorize: () => false });
  assert.equal(await runtime.authorizeStep(invocation()), false);
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /permission check denied/,
  );
  assert.equal(calls.memoryReads.length, 0);
  assert.equal(calls.checkpoints.length, 0);
});

test("executor identity cannot be substituted or used by another agent", async () => {
  const { runtime } = makeRuntime();
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](
      invocation("risk-auditor", "entity-core-agent:data-scout"),
    ),
    /outside its registered identity/,
  );
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](
      invocation("data-scout", "entity-core-agent:commander"),
    ),
    /outside its registered identity/,
  );
});

test("private memory writes have their own permission check and denied proposals stay private", async () => {
  const { runtime, calls } = makeRuntime({
    authorize: (request) => request.operation !== "memory.write",
  });
  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.memoryWriteStatus, "denied");
  assert.equal(calls.memoryWrites.length, 0);
  assert.ok(calls.authorization.some((request) => request.operation === "memory.write"));
});

test("failed agent work records a failed checkpoint and never produces a success output", async () => {
  const { runtime, calls } = makeRuntime({
    handlers: { "data-scout": async () => { throw new Error("source adapter unavailable"); } },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /source adapter unavailable/,
  );
  assert.deepEqual(calls.checkpoints.map((item) => item.phase), ["started", "failed"]);
  assert.match(calls.checkpoints.at(-1).state.error, /source adapter unavailable/);
});

test("only explicitly registered agent handlers become universal task executors", () => {
  const { runtime } = makeRuntime();
  assert.deepEqual(runtime.getExecutorIds(), ["entity-core-agent:data-scout"]);
  assert.equal(awaitableNoop(runtime), true);
  assert.equal(runtime.getAgentProfile("commander").agentId, "commander");
});

function awaitableNoop(runtime) {
  return !runtime.getExecutors()["entity-core-agent:commander"];
}

test("missing private-memory, checkpoint or authorizer adapters fail closed", () => {
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    authorize: () => true,
    checkpoints: { load: async () => null, save: async () => undefined },
  }), /private-memory/);
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    authorize: () => true,
    memory: { read: async () => [], append: async () => undefined },
  }), /checkpoint/);
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    memory: { read: async () => [], append: async () => undefined },
    checkpoints: { load: async () => null, save: async () => undefined },
  }), /authorizer/);
});

test("unknown handlers and malformed private-memory records are rejected", async () => {
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: { "unknown-agent": async () => ({}) },
    memory: { read: async () => [], append: async () => undefined },
    checkpoints: { load: async () => null, save: async () => undefined },
    authorize: () => true,
  }), /Unknown Entity Core agent/);

  const { runtime } = makeRuntime({
    memory: {
      read: async () => ({ shared: true }),
      append: async () => undefined,
    },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /invalid number of records/,
  );
});


test("chat capability steps execute inside the matching universal agent runtime", async () => {
  let state = createInitialEntityState();
  const capabilityCalls = [];
  const executionPlan = {
    version: 1,
    route: "public-web-research",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [{
      stepId: "collect-public-evidence",
      instruction: "Collect timestamped public evidence.",
      expectedOutcome: "A bounded evidence set.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      dependsOn: [],
    }],
  };
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan,
    capabilityExecutors: {
      "entity-core-public-research": async (input) => {
        capabilityCalls.push({
          taskId: input.task.taskId,
          capabilityId: input.task.capabilityId,
          stepId: input.step.stepId,
          agentId: input.step.agentId,
          executorId: input.step.executorId,
          entityAgentId: input.context.entityAgent.agentId,
          workspace: input.context.entityAgent.workspace,
          modelCentre: input.context.entityAgent.modelCentre,
        });
        return {
          taskDisposition: "completed",
          summary: "Collected two timestamped source leads.",
          evidenceRefs: ["source-1", "source-2"],
          memoryEntries: [{
            title: "Research preference",
            content: "Preserve source URLs and retrieval timestamps.",
            evidenceRefs: ["source-1"],
          }],
        };
      },
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    authorize: async ({ operation, agentId, task, step, context }) => (
      context.userInitiated === true
      && task.taskId === "task-bridge-1"
      && task.traceId === "trace-bridge-1"
      && task.conversationId === "conversation-bridge-1"
      && task.capabilityId === "general.public-web-research"
      && step.agentId === agentId
      && step.executorId === "entity-core-agent:" + agentId
      && context.entityCoreCapabilityExecutorId === "entity-core-public-research"
      && ["agent.execute", "memory.read", "memory.write", "workspace.read", "workspace.write"].includes(operation)
    ),
    loadSkills: async ({ agentId, capabilityId }) => [{
      agentId,
      capabilityId,
      skillId: "general.public-web-research",
    }],
    modelCentre: { id: "shared-browser-model-kernel" },
  });

  assert.deepEqual(bridge.getAgentIds(), ["data-scout"]);
  assert.deepEqual(bridge.getExecutorIds(), ["entity-core-public-research"]);
  const result = await bridge.executors["entity-core-public-research"]({
    task: {
      taskId: "task-bridge-1",
      traceId: "trace-bridge-1",
      conversationId: "conversation-bridge-1",
      objective: "Research the selected topic.",
      capabilityId: "general.public-web-research",
      status: "running",
    },
    step: {
      stepId: "collect-public-evidence",
      instruction: "Collect timestamped public evidence.",
      expectedOutcome: "A bounded evidence set.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  });

  assert.equal(result.agentId, "data-scout");
  assert.equal(result.taskDisposition, "completed");
  assert.equal(result.memoryWriteStatus, "saved");
  assert.deepEqual(result.evidenceRefs, ["source-1", "source-2"]);
  assert.equal(result.workspaceWriteStatus, "saved");
  assert.equal(capabilityCalls.length, 1);
  assert.equal(capabilityCalls[0].executorId, "entity-core-public-research", "the underlying handler receives its original capability identity");
  assert.equal(capabilityCalls[0].agentId, "data-scout");
  assert.equal(capabilityCalls[0].entityAgentId, "data-scout");
  assert.equal(capabilityCalls[0].modelCentre.id, "shared-browser-model-kernel");
  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["data-scout"][0].evidenceRefs[0], "source-1");
  assert.equal(state.agentCheckpoints.length, 1);
  assert.equal(state.agentCheckpoints[0].agentId, "data-scout");

test("chat agent bridge blocks capability execution when the Core agent permission check is denied", async () => {
  let state = createInitialEntityState();
  let capabilityCalls = 0;
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [{
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
        dependsOn: [],
      }],
    },
    capabilityExecutors: {
      "entity-core-public-research": async () => {
        capabilityCalls += 1;
        return { taskDisposition: "completed", summary: "Should not run." };
      },
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true };
    },
    authorize: async () => false,
  });

  await assert.rejects(
    () => bridge.executors["entity-core-public-research"]({
      task: {
        taskId: "task-denied",
        traceId: "trace-denied",
        conversationId: "conversation-denied",
        objective: "Research.",
        capabilityId: "general.public-web-research",
      },
      step: {
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
      },
      context: { userInitiated: true },
      priorOutputs: [],
    }),
    /permission check denied/,
  );
  assert.equal(capabilityCalls, 0);
  assert.equal(state.agentCheckpoints.length, 0);
});

test("chat agent bridge rejects a capability step whose role or executor does not match the immutable plan", async () => {
  const state = createInitialEntityState();
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [{
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
        dependsOn: [],
      }],
    },
    capabilityExecutors: {
      "entity-core-public-research": async () => ({ taskDisposition: "completed", summary: "Should not run." }),
    },
    loadState: async () => state,
    saveState: async () => ({ supported: true }),
    authorize: async () => true,
  });
  await assert.rejects(
    () => bridge.executors["entity-core-public-research"]({
      task: { taskId: "task-mismatch", traceId: "trace-mismatch", objective: "Research.", capabilityId: "general.public-web-research" },
      step: {
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "risk-auditor",
        executorId: "entity-core-public-research",
      },
      context: { userInitiated: true },
      priorOutputs: [],
    }),
    /outside its planned specialist binding/,
  );
});
