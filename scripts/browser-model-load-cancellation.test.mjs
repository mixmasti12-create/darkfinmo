import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { raceBrowserModelLoadWithAbort } from "../src/browser-model-load-cancellation.mjs";
import { BrowserModelKernel, DEFAULT_SHARED_BROWSER_MODEL_ID } from "../src/browser-model-kernel.ts";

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


test("owner cancellation disposes the real browser model kernel worker and clears loading state", async () => {
  const originalWorkerDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");

  class PendingLoadWorker {
    static instances = [];
    listeners = new Map();
    posted = [];
    terminated = false;

    constructor() {
      PendingLoadWorker.instances.push(this);
    }

    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    postMessage(message) {
      this.posted.push(message);
      // Deliberately leave the model-load request pending until the owner stops it.
    }

    terminate() {
      this.terminated = true;
    }
  }

  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    writable: true,
    value: PendingLoadWorker,
  });

  const kernel = new BrowserModelKernel();
  try {
    const loading = kernel.load(DEFAULT_SHARED_BROWSER_MODEL_ID);
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(PendingLoadWorker.instances.length, 1);
    const worker = PendingLoadWorker.instances[0];
    assert.ok(worker.posted.some((message) => message.type === "darkfinmo-browser-model-load"));
    assert.equal(kernel.getStatus().loading, true);

    assert.equal(kernel.cancelLoad("Browser model loading was cancelled by the owner test."), true);
    await assert.rejects(loading, (error) => {
      assert.equal(error.name, "AbortError", "owner cancellation must have a distinct non-error UI disposition");
      assert.match(error.message, /cancelled by the owner test/);
      return true;
    });

    assert.equal(worker.terminated, true, "cancelling must terminate the actual worker, not only reject the UI wait");
    assert.equal(kernel.getStatus().loading, false);
    assert.equal(kernel.getStatus().loaded, false);
    assert.equal(kernel.getStatus().modelAttestation, null);
    assert.match(kernel.getStatus().message, /loading cancelled/i);
    assert.equal(kernel.getStatus().lastError, null, "expected owner cancellation must not populate the Model Centre error field");
    assert.equal(kernel.cancelLoad(), false, "a completed cancellation cannot be applied twice");
  } finally {
    await kernel.unload().catch(() => undefined);
    if (originalWorkerDescriptor) {
      Object.defineProperty(globalThis, "Worker", originalWorkerDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "Worker");
    }
  }
});


test("inference interruption terminates the worker even when WebLLM disposal throws", () => {
  const kernel = new BrowserModelKernel();
  let terminated = false;
  const engine = {
    chat: { completions: { create: async () => ({}) } },
    unload: async () => {},
    interruptGenerate() {},
    dispose() {
      throw new Error("WebLLM disposal failed.");
    },
  };
  const worker = {
    terminate() {
      terminated = true;
    },
  };
  kernel.engine = engine;
  kernel.worker = worker;
  kernel.status = { ...kernel.getStatus(), loaded: true, modelId: DEFAULT_SHARED_BROWSER_MODEL_ID };

  const cancellation = new Error("The owning task was cancelled.");
  cancellation.name = "AbortError";
  assert.doesNotThrow(() => kernel.interruptInference(engine, cancellation));
  assert.equal(terminated, true, "worker termination must continue after a disposal exception");
  assert.equal(kernel.getStatus().loaded, false, "the shared kernel must clear its loaded state");
  assert.equal(kernel.getStatus().loading, false);
});


test("cancelling an inference request queued behind another task does not stop the active worker", async () => {
  const kernel = new BrowserModelKernel();
  let inferenceCalls = 0;
  let finishActiveInference;
  let workerTerminated = false;
  const engine = {
    chat: {
      completions: {
        create: async () => {
          inferenceCalls += 1;
          return new Promise((resolve) => {
            finishActiveInference = () => resolve({
              choices: [{ message: { content: JSON.stringify({ answer: "active result" }) } }],
            });
          });
        },
      },
    },
    unload: async () => {},
    interruptGenerate() {},
    dispose() {},
  };
  const worker = {
    terminate() {
      workerTerminated = true;
    },
  };
  kernel.engine = engine;
  kernel.worker = worker;
  kernel.status = { ...kernel.getStatus(), loaded: true, modelId: DEFAULT_SHARED_BROWSER_MODEL_ID };

  const messages = [{ role: "user", content: "Run the active request." }];
  const active = kernel.generate(messages, {
    temperature: 0,
    maxTokens: 32,
    system: "entity-core",
  });

  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(inferenceCalls, 1, "the first inference must own the serialized worker");

    const queuedController = new AbortController();
    const queued = kernel.generate(messages, {
      temperature: 0,
      maxTokens: 32,
      system: "entity-core",
      signal: queuedController.signal,
    });
    queuedController.abort(new Error("The queued task was cancelled."));

    finishActiveInference();
    const activeResult = await active;
    await assert.rejects(queued, (error) => error?.name === "AbortError");

    assert.equal(activeResult.content, JSON.stringify({ answer: "active result" }));
    assert.equal(inferenceCalls, 1, "a cancelled queued task must never reach the model worker");
    assert.equal(workerTerminated, false, "cancelling a queued task must not terminate the active task's worker");
    assert.equal(kernel.getStatus().loaded, true, "the active task must leave the shared model loaded");
  } finally {
    await kernel.unload().catch(() => undefined);
  }
});


test("Mission Control presents owner model-load cancellation as a neutral stopped state", async () => {
  const missionControl = await readFile(new URL("../src/mission-control.tsx", import.meta.url), "utf8");
  const start = missionControl.indexOf("const loadSharedBrowserModel = useCallback");
  const end = missionControl.indexOf("const testSharedBrowserModel = useCallback", start);
  assert.ok(start >= 0 && end > start, "the shared model load handler must remain available");
  const handler = missionControl.slice(start, end);
  assert.match(handler, /caught instanceof Error && caught\.name === "AbortError"/);
  assert.match(handler, /setError\(""\)/, "owner cancellation must clear the error banner");
  assert.match(handler, /Browser model loading stopped/);
  assert.match(handler, /setError\(errorMessage\(caught\)\)/, "non-cancellation failures must remain visible");
});


test("owner cancellation during prior-model unload disposes the old worker and prevents replacement startup", async () => {
  const originalWorkerDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  let replacementWorkerConstructions = 0;
  class UnexpectedReplacementWorker {
    constructor() {
      replacementWorkerConstructions += 1;
    }
  }
  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    writable: true,
    value: UnexpectedReplacementWorker,
  });

  let markUnloadStarted;
  const unloadStarted = new Promise((resolve) => { markUnloadStarted = resolve; });
  let rejectUnload;
  let disposedReason = null;
  let previousWorkerTerminated = false;
  const previousEngine = {
    chat: { completions: { create: async () => ({}) } },
    unload: () => new Promise((_resolve, reject) => {
      rejectUnload = reject;
      markUnloadStarted();
    }),
    interruptGenerate() {},
    dispose(reason) {
      disposedReason = reason ?? null;
      rejectUnload?.(reason instanceof Error ? reason : new Error("Previous model engine disposed."));
    },
  };
  const previousWorker = {
    terminate() {
      previousWorkerTerminated = true;
    },
  };
  const kernel = new BrowserModelKernel();
  kernel.engine = previousEngine;
  kernel.worker = previousWorker;
  kernel.status = {
    ...kernel.getStatus(),
    loaded: true,
    loading: false,
    modelId: DEFAULT_SHARED_BROWSER_MODEL_ID,
  };

  try {
    const replacement = kernel.load("SmolLM2-360M-Instruct-q4f32_1-MLC");
    await unloadStarted;
    assert.equal(kernel.getStatus().loading, true,
      "the model replacement must show as loading while the prior model unload is pending");

    assert.equal(kernel.cancelLoad("Owner stopped model replacement during prior unload."), true);
    await assert.rejects(replacement, (error) => {
      assert.equal(error.name, "AbortError");
      assert.match(error.message, /stopped model replacement during prior unload/i);
      return true;
    });

    assert.equal(disposedReason?.name, "AbortError",
      "cancellation must dispose the prior engine whose unload operation was still pending");
    assert.equal(previousWorkerTerminated, true,
      "the prior shared worker must be terminated after its unload is cancelled");
    assert.equal(replacementWorkerConstructions, 0,
      "a cancelled replacement must not create a new browser model worker");
    assert.equal(kernel.getStatus().loading, false);
    assert.equal(kernel.getStatus().loaded, false);
    assert.equal(kernel.getStatus().lastError, null,
      "owner cancellation during replacement remains a neutral stopped state");
  } finally {
    await kernel.unload().catch(() => undefined);
    if (originalWorkerDescriptor) {
      Object.defineProperty(globalThis, "Worker", originalWorkerDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "Worker");
    }
  }
});


test("a retired model worker cannot publish a late attestation into a later same-model load", async () => {
  const originalWorkerDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");

  class AttestationRaceWorker {
    static instances = [];
    listeners = new Map();
    posted = [];
    terminated = false;

    constructor() {
      AttestationRaceWorker.instances.push(this);
    }

    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    postMessage(message) {
      this.posted.push(message);
      if (message?.type === "darkfinmo-browser-model-load" || message?.kind === "unload") {
        queueMicrotask(() => this.dispatchMessage({
          kind: "return",
          uuid: message.uuid,
          content: undefined,
        }));
      }
    }

    dispatchMessage(data) {
      const event = { data };
      for (const listener of this.listeners.get("message") ?? []) listener(event);
    }

    terminate() {
      this.terminated = true;
    }
  }

  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    writable: true,
    value: AttestationRaceWorker,
  });

  const kernel = new BrowserModelKernel();
  const modelId = DEFAULT_SHARED_BROWSER_MODEL_ID;
  const retiredAttestation = {
    modelId,
    modelDigest: "sha256:" + "a".repeat(64),
  };
  const currentAttestation = {
    modelId,
    modelDigest: "sha256:" + "b".repeat(64),
  };

  try {
    await kernel.load(modelId);
    const retiredWorker = AttestationRaceWorker.instances[0];
    assert.ok(retiredWorker);
    assert.equal(kernel.getStatus().loaded, true);

    await kernel.unload();
    assert.equal(retiredWorker.terminated, true);
    assert.equal(kernel.getStatus().modelAttestation, null);

    await kernel.load(modelId);
    const activeWorker = AttestationRaceWorker.instances[1];
    assert.ok(activeWorker);
    assert.notEqual(activeWorker, retiredWorker);
    assert.equal(kernel.getStatus().loaded, true);
    assert.equal(kernel.getStatus().modelAttestation, null);

    // Simulate a MessageEvent that was already queued on the retired worker
    // when it was terminated. Matching only modelId is insufficient when the
    // same model is loaded again in a new worker generation.
    retiredWorker.dispatchMessage({
      type: "darkfinmo-browser-model-attestation",
      attestation: retiredAttestation,
    });
    assert.equal(kernel.getStatus().modelAttestation, null,
      "a retired worker must not restore its previous load attestation");

    activeWorker.dispatchMessage({
      type: "darkfinmo-browser-model-attestation",
      attestation: currentAttestation,
    });
    assert.equal(kernel.getStatus().modelAttestation, currentAttestation,
      "the currently active worker may publish its own attestation");
  } finally {
    await kernel.unload().catch(() => undefined);
    if (originalWorkerDescriptor) {
      Object.defineProperty(globalThis, "Worker", originalWorkerDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "Worker");
    }
  }
});

