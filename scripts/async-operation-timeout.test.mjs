import test from "node:test";
import assert from "node:assert/strict";
import { runWithTimeout } from "../src/async-operation-timeout.mjs";

test("returns a completed operation and does not run timeout cleanup", async () => {
  let timedOut = false;
  const result = await runWithTimeout(
    async () => "completed",
    { timeoutMs: 100, errorMessage: "must not time out", onTimeout: () => { timedOut = true; } },
  );
  assert.equal(result, "completed");
  assert.equal(timedOut, false);
});

test("preserves an operation error instead of converting it to a timeout", async () => {
  const failure = new Error("upstream failed");
  await assert.rejects(
    runWithTimeout(() => Promise.reject(failure), { timeoutMs: 100, errorMessage: "deadline" }),
    (error) => error === failure,
  );
});

test("rejects a never-settling operation at its deadline and runs cleanup", async () => {
  let cleanedUp = false;
  await assert.rejects(
    runWithTimeout(
      () => new Promise(() => {}),
      {
        timeoutMs: 10,
        errorMessage: "search timed out",
        onTimeout: () => { cleanedUp = true; },
      },
    ),
    /search timed out/,
  );
  assert.equal(cleanedUp, true);
});

test("aborts an in-flight request when the deadline expires", async () => {
  const controller = new AbortController();
  await assert.rejects(
    runWithTimeout(
      () => new Promise(() => {}),
      {
        timeoutMs: 10,
        errorMessage: "request timed out",
        onTimeout: () => controller.abort(),
      },
    ),
    /request timed out/,
  );
  assert.equal(controller.signal.aborted, true);
});

test("rejects invalid timeout configuration immediately", () => {
  assert.throws(
    () => runWithTimeout(() => Promise.resolve(), { timeoutMs: 0, errorMessage: "bad" }),
    /positive finite number/,
  );
});
