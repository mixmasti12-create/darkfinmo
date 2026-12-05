import assert from "node:assert/strict";
import test from "node:test";
import {
  acquireEntityTaskExecutionLock,
  entityTaskExecutionLockName,
  EntityTaskExecutionLockError,
} from "../src/entity-core-execution-lock.mjs";

function createLockManager() {
  const held = new Set();
  return {
    held,
    request(name, options, callback) {
      assert.equal(options.mode, "exclusive");
      assert.equal(options.ifAvailable, true);
      if (held.has(name)) return Promise.resolve(callback(null));
      held.add(name);
      return Promise.resolve()
        .then(() => callback({ name, mode: "exclusive" }))
        .finally(() => held.delete(name));
    },
  };
}

test("all task identities share one browser-profile execution lock to prevent snapshot write races", () => {
  const first = entityTaskExecutionLockName({ taskId: "task:a", traceId: "trace:b" });
  const second = entityTaskExecutionLockName({ taskId: "task", traceId: "a:trace:b" });
  assert.equal(first, "darkfinmo:entity-core:browser-profile-execution");
  assert.equal(second, first);
  assert.throws(() => entityTaskExecutionLockName({ taskId: "", traceId: "trace" }), /Task ID/);
  assert.throws(() => entityTaskExecutionLockName({ taskId: "task", traceId: "x".repeat(161) }), /Trace ID/);
});

test("a second tab cannot acquire a task already held by the first tab", async () => {
  const lockManager = createLockManager();
  const identity = { taskId: "task_shared_1", traceId: "trace_shared_1" };
  const first = await acquireEntityTaskExecutionLock(identity, lockManager);
  assert.equal(lockManager.held.size, 1);

  await assert.rejects(
    () => acquireEntityTaskExecutionLock(identity, lockManager),
    (error) => error instanceof EntityTaskExecutionLockError
      && error.code === "already_running"
      && /foreground Entity Core operation is already active in this browser profile/i.test(error.message),
  );
  assert.equal(lockManager.held.size, 1, "the rejected contender must not release the first tab's lock");

  await first.release();
  assert.equal(lockManager.held.size, 0);
  const resumed = await acquireEntityTaskExecutionLock(identity, lockManager);
  assert.equal(lockManager.held.size, 1, "an interrupted/finished task can be claimed after release");
  await resumed.release();
});

test("a second distinct task is blocked while another tab owns the profile execution lock", async () => {
  const lockManager = createLockManager();
  const first = await acquireEntityTaskExecutionLock({ taskId: "task_1", traceId: "trace_1" }, lockManager);
  await assert.rejects(
    () => acquireEntityTaskExecutionLock({ taskId: "task_2", traceId: "trace_2" }, lockManager),
    (error) => error instanceof EntityTaskExecutionLockError
      && error.code === "already_running"
      && /one foreground task at a time/i.test(error.message),
  );
  assert.equal(lockManager.held.size, 1);
  await first.release();
  assert.equal(lockManager.held.size, 0);
});

test("execution fails closed when the Web Locks API is unavailable or broken", async () => {
  await assert.rejects(
    () => acquireEntityTaskExecutionLock({ taskId: "task_1", traceId: "trace_1" }, null),
    (error) => error instanceof EntityTaskExecutionLockError && error.code === "unsupported",
  );
  await assert.rejects(
    () => acquireEntityTaskExecutionLock(
      { taskId: "task_2", traceId: "trace_2" },
      { request: async () => { throw new Error("lock service failed"); } },
    ),
    (error) => error instanceof EntityTaskExecutionLockError && error.code === "unavailable",
  );
});

test("release is idempotent and does not leave a browser lock held", async () => {
  const lockManager = createLockManager();
  const claim = await acquireEntityTaskExecutionLock({ taskId: "task_1", traceId: "trace_1" }, lockManager);
  await claim.release();
  await claim.release();
  assert.equal(lockManager.held.size, 0);
});
