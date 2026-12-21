import test from "node:test";
import assert from "node:assert/strict";
import {
  filterEntityCoreAgentWorkspaces,
  filterEntityCoreTaskTraceByAccount,
  filterEntityCoreTasksByAccount,
  matchesEntityCoreAccountScope,
  normalizeEntityCoreAccountScope,
} from "../src/entity-core-account-scope.mjs";

const accountA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const accountB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("owner-scope normalization is canonical and fails closed for invalid identities", () => {
  assert.equal(normalizeEntityCoreAccountScope(accountA.toUpperCase()), accountA);
  assert.equal(normalizeEntityCoreAccountScope(null), null);
  assert.equal(normalizeEntityCoreAccountScope(undefined), undefined);
  assert.equal(normalizeEntityCoreAccountScope("not-an-account"), "");
});

test("workspaces are visible only to their owning account or the unscoped session", () => {
  const workspaces = [
    { agentId: "evolution-agent", taskId: "task-a", accountId: accountA, artifacts: [{ content: "A private note" }] },
    { agentId: "evolution-agent", taskId: "task-b", accountId: accountB, artifacts: [{ content: "B private note" }] },
    { agentId: "data-scout", taskId: "legacy", artifacts: [{ content: "Legacy profile note" }] },
  ];
  assert.deepEqual(filterEntityCoreAgentWorkspaces(workspaces, accountA).map((item) => item.taskId), ["task-a"]);
  assert.deepEqual(filterEntityCoreAgentWorkspaces(workspaces, accountB).map((item) => item.taskId), ["task-b"]);
  assert.deepEqual(filterEntityCoreAgentWorkspaces(workspaces, null).map((item) => item.taskId), ["legacy"]);
  assert.deepEqual(filterEntityCoreAgentWorkspaces(workspaces, undefined), []);
  assert.deepEqual(filterEntityCoreAgentWorkspaces(workspaces, ""), []);
});

test("task history and traces cannot display other owners' records", () => {
  const tasks = [
    { taskId: "task-a", canonicalAccountId: accountA },
    { taskId: "task-b", canonicalAccountId: accountB },
    { taskId: "legacy" },
  ];
  const trace = [
    { taskId: "task-a", summary: "private A trace" },
    { taskId: "task-b", summary: "private B trace" },
    { taskId: "legacy", summary: "legacy trace" },
    { taskId: "orphan", summary: "unlinked trace" },
  ];
  assert.deepEqual(filterEntityCoreTasksByAccount(tasks, accountA).map((item) => item.taskId), ["task-a"]);
  assert.deepEqual(filterEntityCoreTaskTraceByAccount(trace, tasks, accountB).map((item) => item.taskId), ["task-b"]);
  assert.deepEqual(filterEntityCoreTaskTraceByAccount(trace, tasks, null).map((item) => item.taskId), ["legacy"]);
  assert.deepEqual(filterEntityCoreTaskTraceByAccount(trace, tasks, undefined), []);
  assert.equal(matchesEntityCoreAccountScope(accountA.toUpperCase(), accountA), true);
  assert.equal(matchesEntityCoreAccountScope(undefined, accountA), false);
  assert.equal(matchesEntityCoreAccountScope(undefined, null), true);
  assert.equal(matchesEntityCoreAccountScope(accountA, ""), false);
});
