import test from "node:test";
import assert from "node:assert/strict";
import {
  createEntityCoreCapabilityDispatchPlan,
  createEntityCoreCapabilityExecutor,
  createEntityCoreCapabilityExecutors,
  getEntityCoreCapabilityExecutorId,
} from "../src/entity-core-capability-dispatch.mjs";

const routes = [
  ["general.conversation-assistance", "conversation-assistance", "entity-core-general-assistance", "commander"],
  ["general.coding-assistance", "coding-assistance", "entity-core-coding-assistance", "commander"],
  ["general.public-web-research", "public-web-research", "entity-core-public-research", "data-scout"],
  ["general.local-document-analysis", "local-document-analysis", "entity-core-local-documents", "data-scout"],
  ["general.local-document-analysis", "source-code-review", "entity-core-local-documents", "data-scout"],
  ["general.first-party-experience-review", "first-party-experience-review", "entity-core-ux-review", "ux-intelligence"],
  ["general.local-evidence-memory", "local-task-history", "entity-core-task-history", "commander"],
  ["general.github-readonly", "github-readonly", "entity-core-github-readonly", "data-scout"],
  ["general.render-readonly", "render-readonly", "entity-core-render-readonly", "data-scout"],
  ["general.connected-app-review", "connected-app-readonly", "entity-core-connected-app-review", "data-scout"],
  ["finance-news.direct-research", "finance-news-direct-research", "entity-core-finance-news", "data-scout"],
];

function invocation(capabilityId, executorId) {
  return {
    task: { capabilityId },
    step: { executorId },
    context: { userInitiated: true },
    priorOutputs: [],
  };
}

test("every supported chat capability resolves to its own executor and lead specialist", () => {
  for (const [capabilityId, route, executorId, agentId] of routes) {
    assert.equal(getEntityCoreCapabilityExecutorId(capabilityId, route), executorId);
    const plan = createEntityCoreCapabilityDispatchPlan({
      route,
      capabilityId,
      selectedAgentIds: ["risk-auditor", "commander"],
    }, new Date("2026-12-05T12:00:00.000Z"));
    assert.equal(plan.version, 1);
    assert.equal(plan.approvalGate, "user-action");
    assert.equal(plan.steps.length, 1);
    assert.equal(plan.steps[0].executorId, executorId);
    assert.equal(plan.steps[0].agentId, agentId);
    assert.deepEqual(plan.selectedAgentIds, ["commander", agentId, "risk-auditor"].filter((id, index, all) => all.indexOf(id) === index));
    assert.deepEqual(plan.steps[0].dependsOn, []);
  }
});

test("unsupported or mismatched capability routes fail closed", () => {
  assert.throws(() => getEntityCoreCapabilityExecutorId("unknown.capability", "conversation-assistance"), /No registered Entity Core executor/);
  assert.throws(() => getEntityCoreCapabilityExecutorId("general.github-readonly", "render-readonly"), /No registered Entity Core executor/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "",
    capabilityId: "general.conversation-assistance",
  }), /Route/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "conversation-assistance",
    capabilityId: "",
  }), /Capability ID/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "conversation-assistance",
    capabilityId: "general.conversation-assistance",
    selectedAgentIds: ["unknown-agent"],
  }), /invalid agent selection/);
});

test("scoped executor returns the actual completed state and deduplicated evidence references", async () => {
  let executed = false;
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news",
    capabilityId: "finance-news.direct-research",
    executeCapability: async (input) => {
      executed = true;
      assert.equal(input.task.capabilityId, "finance-news.direct-research");
    },
    readOutcome: () => ({
      status: "completed",
      summary: "Analysis completed.",
      evidenceMemoryIds: ["evidence-1", "evidence-1", "evidence-2"],
    }),
  });
  const output = await executor(invocation("finance-news.direct-research", "entity-core-finance-news"));
  assert.equal(executed, true);
  assert.equal(output.taskDisposition, "completed");
  assert.equal(output.summary, "Analysis completed.");
  assert.deepEqual(output.evidenceRefs, ["evidence-1", "evidence-2"]);
});

test("a scoped executor rejects another capability before invoking the shared handler", async () => {
  let executions = 0;
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-ux-review",
    capabilityId: "general.first-party-experience-review",
    executeCapability: async () => { executions += 1; },
    readOutcome: () => ({ status: "completed", summary: "Must not be reached." }),
  });
  await assert.rejects(
    () => executor(invocation("finance-news.direct-research", "entity-core-ux-review")),
    /refused a task or step outside its registered scope/,
  );
  await assert.rejects(
    () => executor(invocation("general.first-party-experience-review", "entity-core-finance-news")),
    /refused a task or step outside its registered scope/,
  );
  assert.equal(executions, 0);
});

test("the registry registers separate executor identities for supported capabilities", async () => {
  const registry = createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "completed", summary: "Handled." }),
  });
  assert.equal(Object.keys(registry).length, routes.length - 1);
  assert.equal(typeof registry["entity-core-general-assistance"], "function");
  assert.equal(typeof registry["entity-core-coding-assistance"], "function");
  assert.equal(typeof registry["entity-core-public-research"], "function");
  assert.equal(typeof registry["entity-core-finance-news"], "function");
  assert.equal(typeof registry["entity-core-ux-review"], "function");
  const output = await registry["entity-core-public-research"](
    invocation("general.public-web-research", "entity-core-public-research"),
  );
  assert.equal(output.taskDisposition, "completed");
});

test("the registry selects independent per-capability implementations and keeps fallback isolated", async () => {
  let fallbackCalls = 0;
  let historyCalls = 0;
  const registry = createEntityCoreCapabilityExecutors({
    executeCapability: async () => { fallbackCalls += 1; },
    handlers: {
      "entity-core-task-history": async (input) => {
        historyCalls += 1;
        assert.equal(input.task.capabilityId, "general.local-evidence-memory");
        assert.equal(input.step.executorId, "entity-core-task-history");
      },
    },
    readOutcome: () => ({ status: "completed", summary: "Completed by the selected handler." }),
  });

  const history = await registry["entity-core-task-history"](
    invocation("general.local-evidence-memory", "entity-core-task-history"),
  );
  const research = await registry["entity-core-public-research"](
    invocation("general.public-web-research", "entity-core-public-research"),
  );

  assert.equal(history.taskDisposition, "completed");
  assert.equal(research.taskDisposition, "completed");
  assert.equal(historyCalls, 1, "Task history must execute its dedicated handler exactly once.");
  assert.equal(fallbackCalls, 1, "The legacy fallback must run only for a capability without a dedicated handler.");
  assert.throws(() => createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    handlers: { "entity-core-not-registered": async () => undefined },
    readOutcome: () => ({ status: "completed" }),
  }), /unregistered executor/);
  assert.throws(() => createEntityCoreCapabilityExecutors({
    executeCapability: async () => undefined,
    handlers: { "entity-core-ux-review": null },
    readOutcome: () => ({ status: "completed" }),
  }), /must be a function/);
});

test("capability executors preserve waiting and delegation states", async () => {
  for (const [status, expected] of [
    ["waiting-for-input", "waiting-for-input"],
    ["waiting-for-approval", "waiting-for-approval"],
    ["delegated", "delegated"],
  ]) {
    const executor = createEntityCoreCapabilityExecutor({
      executorId: "entity-core-general-assistance",
      capabilityId: "general.conversation-assistance",
      executeCapability: async () => undefined,
      readOutcome: () => ({ status, summary: "The task is waiting." }),
    });
    const result = await executor(invocation("general.conversation-assistance", "entity-core-general-assistance"));
    assert.equal(result.taskDisposition, expected);
  }
});

test("capability executors do not convert failures, interruption or missing task state into success", async () => {
  const failed = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-finance-news",
    capabilityId: "finance-news.direct-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "failed", summary: "The connector failed." }),
  });
  assert.equal((await failed(invocation("finance-news.direct-research", "entity-core-finance-news"))).taskDisposition, "failed");

  const interrupted = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research",
    capabilityId: "general.public-web-research",
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "interrupted", evidenceMemoryIds: ["saved-checkpoint"] }),
  });
  const interruptedResult = await interrupted(invocation("general.public-web-research", "entity-core-public-research"));
  assert.equal(interruptedResult.taskDisposition, "blocked");
  assert.deepEqual(interruptedResult.evidenceRefs, ["saved-checkpoint"]);

  const missing = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-task-history",
    capabilityId: "general.local-evidence-memory",
    executeCapability: async () => undefined,
    readOutcome: () => null,
  });
  assert.equal((await missing(invocation("general.local-evidence-memory", "entity-core-task-history"))).taskDisposition, "blocked");
});

test("capability executor surfaces handler exceptions to the universal orchestrator", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executorId: "entity-core-public-research",
    capabilityId: "general.public-web-research",
    executeCapability: async () => { throw new Error("research source timed out"); },
    readOutcome: () => ({ status: "completed", summary: "Must not be read." }),
  });
  await assert.rejects(
    () => executor(invocation("general.public-web-research", "entity-core-public-research")),
    /research source timed out/,
  );
});
