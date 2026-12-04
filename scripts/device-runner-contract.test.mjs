import test from "node:test";
import assert from "node:assert/strict";
import {
  DEVICE_RUNNER_MAX_INPUT_BYTES,
  DEVICE_RUNNER_TASK_DEFINITIONS,
  assertDeviceRunnerTaskTransition,
  canTransitionDeviceRunnerTask,
  normalizeDeviceRunnerCheckpoint,
  normalizeDeviceRunnerTask,
  normalizeDeviceRunnerTaskRequest,
} from "../src/device-runner/contract.mjs";

const NOW = Date.parse("2026-12-04T12:00:00.000Z");
const baseTask = (overrides = {}) => ({
  protocolVersion: 1,
  taskId: "task_00000001",
  accountId: "account_000001",
  deviceId: "device_000001",
  taskType: "code_review",
  objective: "Review the selected source files and report concrete defects.",
  input: { files: [{ path: "src/example.ts", content: "export const answer = 42;" }] },
  status: "claimed",
  approval: {
    status: "approved",
    approvedByAccountId: "account_000001",
    approvedAt: "2026-12-04T11:59:00.000Z",
  },
  lease: {
    ownerDeviceId: "device_000001",
    expiresAt: "2026-12-04T12:05:00.000Z",
    token: "12345678-1234-4234-8234-123456789012",
  },
  createdAt: "2026-12-04T11:58:00.000Z",
  expiresAt: "2026-12-04T12:10:00.000Z",
  attempt: 1,
  ...overrides,
});

test("device runner exposes a small, explicit task allowlist", () => {
  assert.deepEqual(Object.keys(DEVICE_RUNNER_TASK_DEFINITIONS), [
    "research", "repository_inspection", "code_review",
    "document_processing", "data_processing", "patch_proposal",
  ]);
  assert.equal(DEVICE_RUNNER_TASK_DEFINITIONS.patch_proposal.execution, "proposal_only");
  assert.equal(Object.hasOwn(DEVICE_RUNNER_TASK_DEFINITIONS, "shell"), false);
  assert.equal(Object.hasOwn(DEVICE_RUNNER_TASK_DEFINITIONS, "deployment"), false);
  assert.equal(Object.hasOwn(DEVICE_RUNNER_TASK_DEFINITIONS, "trading"), false);
});

test("user-approved task requests accept bounded types and reject dangerous objectives", () => {
  const request = normalizeDeviceRunnerTaskRequest({
    taskType: "code_review",
    objective: "Review the selected source files and report concrete defects.",
    input: { files: [{ path: "src/app.ts", content: "export const ok = true;" }] },
  });
  assert.equal(request.taskType, "code_review");
  assert.equal(request.objective, "Review the selected source files and report concrete defects.");
  assert.deepEqual(request.input.files[0].path, "src/app.ts");
  for (const objective of [
    "Run a shell command to install the dependency.",
    "Execute arbitrary code on the phone.",
    "Read API secrets and credentials.",
    "Place a live buy order through my broker.",
    "Create a paper trade for the stock.",
    "Deploy this change to production.",
  ]) {
    assert.throws(() => normalizeDeviceRunnerTaskRequest({
      taskType: "code_review", objective, input: {},
    }), /cannot request shell/);
  }
  assert.throws(() => normalizeDeviceRunnerTaskRequest({
    taskType: "terminal", objective: "Inspect source code.", input: {},
  }), /not enabled/);
  assert.throws(() => normalizeDeviceRunnerTaskRequest({
    taskType: "research", objective: "Research official sources.", input: { nested: { apiKey: "secret" } },
  }), /prohibited execution or credential field/);
  assert.throws(() => normalizeDeviceRunnerTaskRequest({
    taskType: "research", objective: "Research official sources.", input: { nested: { commandArguments: ["x"] } },
  }), /prohibited execution or credential field/);
});

test("device task protocol versions must match exactly", () => {
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({ protocolVersion: 2 }), { now: NOW }), /protocol version/);
});

test("only a server-claimed task with same-account approval and device lease normalizes", () => {
  const task = normalizeDeviceRunnerTask(baseTask(), { now: NOW });
  assert.equal(task.protocolVersion, 1);
  assert.equal(task.taskType, "code_review");
  assert.equal(task.executionPolicy.shell, false);
  assert.equal(task.executionPolicy.repositoryWrite, false);
  assert.equal(task.executionPolicy.deployment, false);
  assert.equal(task.executionPolicy.credentialAccess, false);
  assert.equal(task.executionPolicy.brokerExecution, false);
  assert.equal(task.lease.token, "12345678-1234-4234-8234-123456789012");
});

test("task must have explicit approval from its owning account", () => {
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    approval: { status: "pending", approvedByAccountId: "account_000001", approvedAt: "2026-12-04T11:59:00Z" },
  }), { now: NOW }), /explicit user approval/);
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    approval: { status: "approved", approvedByAccountId: "account_000002", approvedAt: "2026-12-04T11:59:00Z" },
  }), { now: NOW }), /does not belong/);
});

test("device may execute only tasks atomically claimed by the server", () => {
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({ status: "queued" }), { now: NOW }), /atomically claimed/);
});

test("device lease must belong to the registered device and remain live", () => {
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    lease: { ownerDeviceId: "device_000002", expiresAt: "2026-12-04T12:05:00Z" },
  }), { now: NOW }), /different device/);
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    lease: { ownerDeviceId: "device_000001", expiresAt: "2026-12-04T11:59:00Z", token: "12345678-1234-4234-8234-123456789012" },
  }), { now: NOW }), /lease is expired/);
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    lease: { ownerDeviceId: "device_000001", expiresAt: "2026-12-04T12:05:00Z", token: "not-a-token" },
  }), { now: NOW }), /lease token is invalid/);
});

test("expired tasks and invalid lifetime windows are rejected", () => {
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    expiresAt: "2026-12-04T11:59:59.000Z",
  }), { now: NOW }), /expired or has an invalid expiry/);
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    expiresAt: "2026-12-04T11:58:00.000Z",
  }), { now: NOW }), /expired or has an invalid expiry/);
});

test("unsupported task types are rejected rather than interpreted as commands", () => {
  for (const taskType of ["shell", "terminal", "run_command", "deployment", "trading", "execute_code"]) {
    assert.throws(() => normalizeDeviceRunnerTask(baseTask({ taskType }), { now: NOW }), /not enabled/);
  }
});

test("credential and execution fields are rejected recursively", () => {
  for (const input of [
    { nested: { api_key: "should-not-enter-task" } },
    { accessToken: "secret" },
    { command: "npm test" },
    { shell: "bash" },
    { deploy: true },
    { repository_write: true },
    { broker: { order: "BUY" } },
  ]) {
    assert.throws(() => normalizeDeviceRunnerTask(baseTask({ input }), { now: NOW }), /prohibited/);
  }
});

test("task payload must be plain, bounded JSON", () => {
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({ input: "not-an-object" }), { now: NOW }), /JSON object/);
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    input: { payload: "x".repeat(DEVICE_RUNNER_MAX_INPUT_BYTES + 1) },
  }), { now: NOW }), /byte limit/);
  assert.throws(() => normalizeDeviceRunnerTask(baseTask({
    input: { values: Array.from({ length: 101 }, (_, index) => index) },
  }), { now: NOW }), /100 entries/);
});

test("patch proposals are explicitly output-only and do not enable repository writes", () => {
  const task = normalizeDeviceRunnerTask(baseTask({ taskType: "patch_proposal" }), { now: NOW });
  assert.equal(task.executionPolicy.outputOnly, true);
  assert.equal(task.executionPolicy.repositoryWrite, false);
});

test("checkpoint is bound to its task, account and device", () => {
  const task = normalizeDeviceRunnerTask(baseTask(), { now: NOW });
  const checkpoint = normalizeDeviceRunnerCheckpoint({
    taskId: task.taskId,
    accountId: task.accountId,
    deviceId: task.deviceId,
    sequence: 1,
    progress: 35,
    stage: "reviewing-file-1-of-3",
    savedAt: "2026-12-04T12:00:30.000Z",
    data: { nextFileIndex: 1 },
  }, task);
  assert.equal(checkpoint.progress, 35);
  assert.equal(checkpoint.sequence, 1);

  assert.throws(() => normalizeDeviceRunnerCheckpoint({
    taskId: task.taskId,
    accountId: "account_000002",
    deviceId: task.deviceId,
    sequence: 2,
    progress: 40,
    stage: "wrong-account",
    savedAt: "2026-12-04T12:00:30.000Z",
    data: {},
  }, task), /ownership does not match/);
});

test("checkpoint progress, timestamp and payload are bounded", () => {
  const task = normalizeDeviceRunnerTask(baseTask(), { now: NOW });
  const checkpoint = (overrides = {}) => ({
    taskId: task.taskId,
    accountId: task.accountId,
    deviceId: task.deviceId,
    sequence: 1,
    progress: 35,
    stage: "processing",
    savedAt: "2026-12-04T12:00:30.000Z",
    data: {},
    ...overrides,
  });
  assert.throws(() => normalizeDeviceRunnerCheckpoint(checkpoint({ progress: 101 }), task), /between 0 and 100/);
  assert.throws(() => normalizeDeviceRunnerCheckpoint(checkpoint({ savedAt: "not-a-date" }), task), /ISO-8601/);
  assert.throws(() => normalizeDeviceRunnerCheckpoint(checkpoint({
    data: { text: "x".repeat(8_100) },
  }), task), /byte limit/);
});

test("task state transitions support recovery but terminal states cannot restart", () => {
  assert.equal(canTransitionDeviceRunnerTask("queued", "claimed"), true);
  assert.equal(canTransitionDeviceRunnerTask("queued", "failed"), true);
  assert.equal(canTransitionDeviceRunnerTask("claimed", "paused"), true);
  assert.equal(canTransitionDeviceRunnerTask("claimed", "queued"), false);
  assert.equal(canTransitionDeviceRunnerTask("claimed", "running"), true);
  assert.equal(canTransitionDeviceRunnerTask("running", "paused"), true);
  assert.equal(canTransitionDeviceRunnerTask("paused", "queued"), true);
  assert.equal(canTransitionDeviceRunnerTask("paused", "failed"), true);
  assert.equal(canTransitionDeviceRunnerTask("completed", "queued"), false);
  assert.equal(canTransitionDeviceRunnerTask("failed", "running"), false);
  assert.equal(canTransitionDeviceRunnerTask("cancelled", "claimed"), false);
  assert.deepEqual(assertDeviceRunnerTaskTransition("running", "completed"), {
    from: "running", to: "completed",
  });
  assert.throws(() => assertDeviceRunnerTaskTransition("completed", "running"), /Invalid device task state transition/);
});
