import test from "node:test";
import assert from "node:assert/strict";
import {
  createEntityCoreCapabilityDispatchPlan,
  createEntityCoreCapabilityExecutor,
} from "../src/entity-core-capability-dispatch.mjs";

test("capability dispatch plan keeps Commander first and retains selected universal roles", () => {
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    selectedAgentIds: ["risk-auditor", "data-scout", "commander", "quant-strategist"],
  }, new Date("2026-12-05T12:00:00.000Z"));
  assert.equal(plan.version, 1);
  assert.equal(plan.approvalGate, "user-action");
  assert.deepEqual(plan.selectedAgentIds, ["commander", "risk-auditor", "data-scout", "quant-strategist"]);
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].executorId, "entity-core-chat-capability");
  assert.deepEqual(plan.steps[0].dependsOn, []);
});

test("capability dispatch rejects unknown agent identities and incomplete capability metadata", () => {
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "",
    capabilityId: "general.conversation-assistance",
  }), /Route/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "conversation",
    capabilityId: "",
  }), /Capability ID/);
  assert.throws(() => createEntityCoreCapabilityDispatchPlan({
    route: "conversation",
    capabilityId: "general.conversation-assistance",
    selectedAgentIds: ["unknown-agent"],
  }), /invalid agent selection/);
});

test("capability executor returns the actual completed state and deduplicated evidence references", async () => {
  let executed = false;
  const executor = createEntityCoreCapabilityExecutor({
    executeCapability: async () => { executed = true; },
    readOutcome: () => ({
      status: "completed",
      summary: "Analysis completed.",
      evidenceMemoryIds: ["evidence-1", "evidence-1", "evidence-2"],
    }),
  });
  const output = await executor();
  assert.equal(executed, true);
  assert.equal(output.taskDisposition, "completed");
  assert.equal(output.summary, "Analysis completed.");
  assert.deepEqual(output.evidenceRefs, ["evidence-1", "evidence-2"]);
});

test("capability executor preserves all waiting and delegation states", async () => {
  for (const [status, expected] of [
    ["waiting-for-input", "waiting-for-input"],
    ["waiting-for-approval", "waiting-for-approval"],
    ["delegated", "delegated"],
  ]) {
    const executor = createEntityCoreCapabilityExecutor({
      executeCapability: async () => undefined,
      readOutcome: () => ({ status, summary: "The task is waiting." }),
    });
    const result = await executor();
    assert.equal(result.taskDisposition, expected);
  }
});

test("capability executor does not turn failures, interruption or missing task state into success", async () => {
  const failed = createEntityCoreCapabilityExecutor({
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "failed", summary: "The connector failed." }),
  });
  assert.equal((await failed()).taskDisposition, "failed");

  const interrupted = createEntityCoreCapabilityExecutor({
    executeCapability: async () => undefined,
    readOutcome: () => ({ status: "interrupted", evidenceMemoryIds: ["saved-checkpoint"] }),
  });
  const interruptedResult = await interrupted();
  assert.equal(interruptedResult.taskDisposition, "blocked");
  assert.deepEqual(interruptedResult.evidenceRefs, ["saved-checkpoint"]);

  const missing = createEntityCoreCapabilityExecutor({
    executeCapability: async () => undefined,
    readOutcome: () => null,
  });
  assert.equal((await missing()).taskDisposition, "blocked");
});

test("capability executor surfaces handler exceptions to the universal orchestrator", async () => {
  const executor = createEntityCoreCapabilityExecutor({
    executeCapability: async () => { throw new Error("research source timed out"); },
    readOutcome: () => ({ status: "completed", summary: "Must not be read." }),
  });
  await assert.rejects(() => executor(), /research source timed out/);
});
