/**
 * Cross-tab Entity Core task execution exclusion.
 *
 * Web Locks provides an origin-scoped, browser-managed exclusive lock. The
 * browser releases it when the owning document closes or crashes, so an
 * interrupted task can be explicitly resumed in a later session. We fail
 * closed when the API is unavailable rather than silently running without
 * cross-tab coordination.
 */

function cleanIdentity(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 160 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new TypeError(field + " must be non-empty bounded text.");
  }
  return value.trim();
}

export class EntityTaskExecutionLockError extends Error {
  constructor(code, message, options = {}) {
    super(message, options);
    this.name = "EntityTaskExecutionLockError";
    this.code = code;
  }
}

export function isEntityTaskExecutionLockError(value) {
  return value instanceof EntityTaskExecutionLockError;
}

export function entityTaskExecutionLockName(identity) {
  cleanIdentity(identity?.taskId, "Task ID");
  cleanIdentity(identity?.traceId, "Trace ID");
  // The Entity Core browser store currently commits one shared state snapshot.
  // A profile-wide lock prevents two different tabs from overwriting each other's
  // task/evidence/workspace updates while they run different requests.
  return "darkfinmo:entity-core:browser-profile-execution";
}

/**
 * Acquire the browser-profile execution lane and hold it until release() is
 * called. A competing tab receives an immediate "already_running" error
 * instead of waiting and mutating the shared state snapshot concurrently.
 */
/**
 * @param {{ waitForAvailable?: boolean }} [options]
 */
export async function acquireEntityTaskExecutionLock(
  identity,
  lockManager = globalThis.navigator?.locks,
  options = {},
) {
  const name = entityTaskExecutionLockName(identity);
  const waitForAvailable = options.waitForAvailable === true;
  if (!lockManager || typeof lockManager.request !== "function") {
    throw new EntityTaskExecutionLockError(
      "unsupported",
      "This browser cannot coordinate Entity Core tasks across tabs. Update the browser or Android WebView; no task execution was started.",
    );
  }

  let resolveAcquired;
  const acquiredPromise = new Promise((resolve) => { resolveAcquired = resolve; });
  let releaseHold;
  const holdPromise = new Promise((resolve) => { releaseHold = resolve; });
  let requestPromise;
  try {
    requestPromise = Promise.resolve(lockManager.request(
      name,
      { mode: "exclusive", ...(waitForAvailable ? {} : { ifAvailable: true }) },
      async (lock) => {
        if (!lock) {
          resolveAcquired(false);
          return;
        }
        resolveAcquired(true);
        await holdPromise;
      },
    ));
  } catch (error) {
    throw new EntityTaskExecutionLockError(
      "unavailable",
      "The browser could not establish a safe cross-tab task lock. No task execution was started.",
      { cause: error },
    );
  }

  requestPromise.catch((error) => resolveAcquired({ error }));
  const acquired = await acquiredPromise;
  if (acquired !== true) {
    try { await requestPromise; } catch (error) {
      throw new EntityTaskExecutionLockError(
        "unavailable",
        "The browser task lock failed before execution. No task execution was started.",
        { cause: error },
      );
    }
    if (acquired && typeof acquired === "object" && acquired.error) {
      throw new EntityTaskExecutionLockError(
        "unavailable",
        "The browser task lock failed before execution. No task execution was started.",
        { cause: acquired.error },
      );
    }
    throw new EntityTaskExecutionLockError(
      "already_running",
      "A foreground Entity Core operation is already active in this browser profile. This profile runs one foreground task at a time to protect shared task memory. I did not start a second operation. Switch to the active task or retry after it finishes.",
    );
  }

  let released = false;
  return {
    name,
    release: async () => {
      if (released) return;
      released = true;
      releaseHold();
      try {
        await requestPromise;
      } catch (error) {
        throw new EntityTaskExecutionLockError(
          "release_failed",
          "The task finished, but the browser did not confirm that its cross-tab lock was released.",
          { cause: error },
        );
      }
    },
  };
}
