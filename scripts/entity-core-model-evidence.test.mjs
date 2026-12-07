import test from "node:test";
import assert from "node:assert/strict";
import { createAccountScopedEntityModelInvocationRecorder } from "../src/entity-core-account-scoped-invocation.mjs";
import { buildEntityCoreTaskModelEvidence } from "../src/entity-core-model-evidence.mjs";

const accountA = "11111111-1111-4111-8111-111111111111";
const accountB = "22222222-2222-4222-8222-222222222222";
const task = {
  taskId: "33333333-3333-4333-8333-333333333333",
  clientTaskId: "local-task-1",
  capabilityId: "finance.company-research",
  status: "completed",
  assignedAgentIds: ["commander", "data-scout", "risk-auditor"],
};
function invocation(overrides = {}) {
  return {
    invocationId: "invocation-1",
    accountId: accountA,
    agentId: "data-scout",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "qwen3.5-0.5b",
    executionLocation: "browser",
    taskId: "local-task-1",
    stepId: "research-summary",
    status: "succeeded",
    outputHash: "sha256:" + "a".repeat(64),
    durationMs: 225,
    safetyDisposition: "permitted",
    recordedAt: "2026-12-07T12:00:00.000Z",
    ...overrides,
  };
}

test("account recorder binds the authenticated account and ignores caller-supplied account IDs", async () => {
  const stored = [];
  const record = createAccountScopedEntityModelInvocationRecorder({
    getSession: async () => ({ data: { session: { user: { id: accountA } }, user: { id: accountA } } }),
    recordInvocation: async value => { stored.push(value); return true; },
  });
  assert.equal(await record({ invocationId: "inv-1", accountId: accountB, agentId: "data-scout" }), true);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].accountId, accountA);
});

test("signed-out invocation is stored without account identity and cannot become account evidence", async () => {
  const stored = [];
  const record = createAccountScopedEntityModelInvocationRecorder({
    getSession: async () => ({ data: { session: null, user: null } }),
    recordInvocation: async value => { stored.push(value); return true; },
  });
  await record({ invocationId: "inv-2", accountId: accountA, agentId: "commander" });
  assert.equal("accountId" in stored[0], false);
});

test("failed session verification prevents account-owned model invocation recording", async () => {
  const record = createAccountScopedEntityModelInvocationRecorder({
    getSession: async () => ({ error: new Error("session unavailable") }),
    recordInvocation: async () => { throw new Error("must not persist"); },
  });
  await assert.rejects(record({ invocationId: "inv-3", agentId: "commander" }), /could not be verified/);
});

test("Entity Core evidence resolves local task identity against a canonical account task", () => {
  const result = buildEntityCoreTaskModelEvidence({
    accountId: accountA, task, invocations: [invocation()], now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.sourceRuntime, "entity-core");
  assert.equal(result.taskId, task.taskId);
  assert.equal(result.clientTaskId, task.clientTaskId);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].sourceTaskId, task.taskId);
  assert.equal(result.records[0].taskProfileId, "entity-core-capability:finance.company-research");
  assert.equal(result.complexity, "unclassified");
  assert.equal(result.cohortStatus, "unclassified");
  assert.equal(result.cohorts.length, 0);
});

test("Entity Core evidence excludes unscoped, other-account, wrong-task and unassigned-agent invocations", () => {
  const result = buildEntityCoreTaskModelEvidence({
    accountId: accountA, task,
    invocations: [
      invocation(),
      invocation({ invocationId: "legacy", accountId: undefined }),
      invocation({ invocationId: "other-account", accountId: accountB }),
      invocation({ invocationId: "wrong-task", taskId: "another-local-task" }),
      invocation({ invocationId: "unassigned", agentId: "evolution-agent" }),
    ],
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(result.recordCount, 1);
  assert.equal(result.rejectedInvocationCount, 4);
});

test("Entity Core evidence awaits terminal task and requires canonical agent assignment data", () => {
  const running = buildEntityCoreTaskModelEvidence({
    accountId: accountA, task: { ...task, status: "running" }, invocations: [invocation()],
    now: "2026-12-07T13:00:00.000Z",
  });
  assert.equal(running.recordCount, 0);
  assert.equal(running.cohortStatus, "awaiting_terminal_task");
  assert.throws(() => buildEntityCoreTaskModelEvidence({
    accountId: accountA, task: { ...task, assignedAgentIds: [] }, invocations: [],
  }), /assignments/);
});

test("Entity Core evidence rejects invalid account IDs and keeps stale records out of cohorts", () => {
  assert.throws(() => buildEntityCoreTaskModelEvidence({ accountId: "not-uuid", task, invocations: [] }), /account UUID/);
  const stale = buildEntityCoreTaskModelEvidence({
    accountId: accountA, task, invocations: [invocation()],
    now: "2027-02-01T12:00:00.000Z", maxAgeDays: 30,
  });
  assert.equal(stale.recordCount, 1);
  assert.equal(stale.eligibleRecordCount, 0);
  assert.equal(stale.cohorts.length, 0);
});
