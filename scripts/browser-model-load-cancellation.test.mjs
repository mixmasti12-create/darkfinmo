import test from "node:test";
import assert from "node:assert/strict";
import { raceBrowserModelLoadWithAbort } from "../src/browser-model-load-cancellation.mjs";

test("browser model load returns its result when the worker operation completes", async () => {
  const controller = new AbortController();
  const result = await raceBrowserModelLoadWithAbort(
    async () => ({ modelId: "approved-local-model", loaded: true }),
    controller.signal,
  );
  assert.deepEqual(result, { modelId: "approved-local-model", loaded: true });
  assert.equal(controller.signal.aborted, false);
});

test("browser model load cancellation rejects promptly while the worker request is pending", async () => {
  const controller = new AbortController();
  let completeWorkerLoad;
  let operationStarted = false;
  const pending = raceBrowserModelLoadWithAbort(() => {
    operationStarted = true;
    return new Promise((resolve) => { completeWorkerLoad = resolve; });
  }, controller.signal);

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(operationStarted, true);
  controller.abort(new Error("Browser model loading was cancelled by the owner."));
  await assert.rejects(pending, /cancelled by the owner/);

  // The abandoned worker promise may settle later; it cannot turn the cancelled
  // operation back into a successful model load.
  completeWorkerLoad({ loaded: true });
});

test("an abort immediately after scheduling prevents the deferred worker operation from starting", async () => {
  const controller = new AbortController();
  let operationStarted = false;
  const pending = raceBrowserModelLoadWithAbort(() => {
    operationStarted = true;
    return Promise.resolve("unexpected");
  }, controller.signal);

  controller.abort(new Error("Stopped before worker start."));
  await assert.rejects(pending, /Stopped before worker start/);
  await Promise.resolve();
  assert.equal(operationStarted, false);
});

test("an already-aborted signal prevents the browser model load from starting", async () => {
  const controller = new AbortController();
  controller.abort(new Error("Cancelled before worker creation."));
  let operationStarted = false;

  await assert.rejects(
    raceBrowserModelLoadWithAbort(() => {
      operationStarted = true;
      return Promise.resolve("unexpected");
    }, controller.signal),
    /Cancelled before worker creation/,
  );
  assert.equal(operationStarted, false);
});

test("worker-load failures propagate without being rewritten as cancellation", async () => {
  const controller = new AbortController();
  await assert.rejects(
    raceBrowserModelLoadWithAbort(async () => {
      throw new Error("Pinned model integrity check failed.");
    }, controller.signal),
    /Pinned model integrity check failed/,
  );
  assert.equal(controller.signal.aborted, false);
});
