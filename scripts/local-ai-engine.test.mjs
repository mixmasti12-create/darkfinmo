import assert from "node:assert/strict";
import test from "node:test";
import { createLocalAiMessageHandler } from "../src/local-ai-engine.ts";

function runtime(overrides = {}) {
  const calls = [];
  return {
    calls,
    async load(backend, progress) {
      calls.push(["load", backend]);
      progress({ status: "progress", file: "model_q4.onnx", progress: 42, loaded: 100, total: 238 });
      return overrides.load?.(backend, progress);
    },
    async generate(prompt) {
      calls.push(["generate", prompt]);
      return overrides.generate ? overrides.generate(prompt) : "Draft output";
    },
    async unload() {
      calls.push(["unload"]);
      return overrides.unload?.();
    },
    async clearCache() {
      calls.push(["clear-cache"]);
      return overrides.clearCache?.();
    }
  };
}

function handlerFor(modelRuntime, posted = []) {
  return createLocalAiMessageHandler(modelRuntime, (event) => posted.push(event), {
    modelId: "onnx-community/SmolLM2-360M-Instruct-ONNX",
    maxPromptCharacters: 20,
    maxOutputCharacters: 30
  });
}

test("load reports progress and only marks the model ready after runtime resolves", async () => {
  const modelRuntime = runtime();
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  await handle({ type: "load", requestId: "load-1", backend: "wasm" });
  assert.deepEqual(modelRuntime.calls, [["load", "wasm"]]);
  assert.equal(posted[0].type, "progress");
  assert.equal(posted[0].progress.file, "model_q4.onnx");
  assert.equal(posted[1].type, "loaded");
  assert.equal(posted[1].backend, "wasm");
});

test("generation is blocked until a model has loaded", async () => {
  const posted = [];
  const handle = handlerFor(runtime(), posted);
  await handle({ type: "generate", requestId: "gen-1", prompt: "draft an outline" });
  assert.equal(posted[0].type, "error");
  assert.match(posted[0].message, /Load the local model/);
});

test("prompts are validated and bounded before model execution", async () => {
  const modelRuntime = runtime();
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  await handle({ type: "load", requestId: "load-1", backend: "wasm" });
  await handle({ type: "generate", requestId: "empty", prompt: " " });
  await handle({ type: "generate", requestId: "long", prompt: "x".repeat(21) });
  assert.equal(posted.filter((event) => event.type === "error").length, 2);
  assert.equal(modelRuntime.calls.filter((call) => call[0] === "generate").length, 0);
});

test("generation returns a bounded draft and no evidence/provenance is attached", async () => {
  const modelRuntime = runtime({ generate: async () => "x".repeat(80) });
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  await handle({ type: "load", requestId: "load-1", backend: "wasm" });
  await handle({ type: "generate", requestId: "gen-1", prompt: "draft a test plan" });
  const result = posted.find((event) => event.type === "generated");
  assert.equal(result.text.length, 30);
  assert.equal("evidence" in result, false);
  assert.equal("citations" in result, false);
});

test("a single model cannot be loaded twice or switched without unloading", async () => {
  const modelRuntime = runtime();
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  await handle({ type: "load", requestId: "load-1", backend: "wasm" });
  await handle({ type: "load", requestId: "load-2", backend: "webgpu" });
  assert.equal(posted.at(-1).type, "error");
  assert.match(posted.at(-1).message, /already loaded/);
  assert.equal(modelRuntime.calls.filter((call) => call[0] === "load").length, 1);
});

test("busy runtime rejects overlapping operations", async () => {
  let finishLoad;
  const modelRuntime = runtime({
    load: async () => new Promise((resolve) => { finishLoad = resolve; })
  });
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  const pending = handle({ type: "load", requestId: "load-1", backend: "wasm" });
  await Promise.resolve();
  await handle({ type: "generate", requestId: "gen-1", prompt: "draft an outline" });
  assert.ok(posted.some((event) => event.type === "error" && event.requestId === "gen-1"));
  finishLoad();
  await pending;
  assert.equal(posted.at(-1).type, "loaded");
});

test("load failure cleans up the partially initialized runtime and leaves model unloaded", async () => {
  const modelRuntime = runtime({ load: async () => { throw new Error("device allocation failed"); } });
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  await handle({ type: "load", requestId: "load-1", backend: "wasm" });
  assert.ok(modelRuntime.calls.some((call) => call[0] === "unload"));
  assert.equal(posted.at(-1).type, "error");
  await handle({ type: "generate", requestId: "gen-1", prompt: "draft test plan" });
  assert.match(posted.at(-1).message, /Load the local model/);
});

test("cache deletion is blocked until model is unloaded", async () => {
  const modelRuntime = runtime();
  const posted = [];
  const handle = handlerFor(modelRuntime, posted);
  await handle({ type: "load", requestId: "load-1", backend: "wasm" });
  await handle({ type: "clear-cache", requestId: "clear-1" });
  assert.equal(posted.at(-1).type, "error");
  assert.match(posted.at(-1).message, /Unload the model/);
  await handle({ type: "unload", requestId: "unload-1" });
  await handle({ type: "clear-cache", requestId: "clear-2" });
  assert.equal(posted.at(-1).type, "cache-cleared");
});

test("load backend and command envelope are validated", async () => {
  const posted = [];
  const handle = handlerFor(runtime(), posted);
  await handle({ type: "load", requestId: "load-1", backend: "remote" });
  await handle({ type: "unknown", requestId: "bad" });
  await handle({ type: "generate", prompt: "hello" });
  assert.equal(posted.length, 2, "commands without a request ID are ignored because no safe response correlation is possible");
  assert.ok(posted.every((event) => event.type === "error"));
});
