import assert from "node:assert/strict";
import test from "node:test";
import {
  acquireEntityTaskExecutionLock,
  entityTaskExecutionLockName,
  EntityTaskExecutionLockError,
} from "../src/entity-core-execution-lock.mjs";

function createLockManager() {
  const held = new Set();
  const queues = new Map();

  function releaseAndRunNext(name) {
    held.delete(name);
    const queue = queues.get(name);
    const next = queue?.shift();
    if (!next) return;
    if (!queue.length) queues.delete(name);
    held.add(name);
    Promise.resolve()
      .then(() => next.callback({ name, mode: "exclusive" }))
      .then(next.resolve, next.reject)
      .finally(() => releaseAndRunNext(name));
  }

  function runImmediately(name, callback, resolve, reject) {
    held.add(name);
    Promise.resolve()
      .then(() => callback({ name, mode: "exclusive" }))
      .then(resolve, reject)
      .finally(() => releaseAndRunNext(name));
  }

  return {
    held,
    request(name, options, callback) {
      assert.equal(options.mode, "exclusive");
      assert.ok(options.ifAvailable === true || options.ifAvailable === undefined);
      if (held.has(name) && options.ifAvailable === true) {
        return Promise.resolve(callback(null));
      }

      return new Promise((resolve, reject) => {
        if (held.has(name)) {
          assert.equal(options.ifAvailable, undefined,
            "queued requests must omit ifAvailable so the browser waits for the profile lock");
          const queue = queues.get(name) ?? [];
          queue.push({ callback, resolve, reject });
          queues.set(name, queue);
          return;
        }
        runImmediately(name, callback, resolve, reject);
      });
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

test("maintenance can queue behind active work and acquire the same profile lock after release", async () => {
  const lockManager = createLockManager();
  const first = await acquireEntityTaskExecutionLock({ taskId: "task_1", traceId: "trace_1" }, lockManager);
  let maintenanceAcquired = false;
  const queuedMaintenance = acquireEntityTaskExecutionLock(
    { taskId: "entity-core-outbox-maintenance", traceId: "maintenance" },
    lockManager,
    { waitForAvailable: true },
  ).then((claim) => {
    maintenanceAcquired = true;
    return claim;
  });
  await Promise.resolve();
  assert.equal(maintenanceAcquired, false, "maintenance must not enter while foreground work owns the lock");
  assert.equal(lockManager.held.size, 1);
  await first.release();
  const maintenance = await queuedMaintenance;
  assert.equal(maintenanceAcquired, true, "maintenance must resume when foreground work releases the lock");
  assert.equal(lockManager.held.size, 1);
  await maintenance.release();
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
