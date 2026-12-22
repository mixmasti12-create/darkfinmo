import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { recommendLocalModels } from "../agent-os/model-selection-policy.mjs";
import { createBrowserModelLoaderAttestation } from "../src/browser-agent-os/model-artifact-identity.mjs";
import { getBrowserModelIntegrityFiles } from "../src/browser-model-artifact-manifest.ts";
import { BrowserModelKernel, DEFAULT_SHARED_BROWSER_MODEL_ID } from "../src/browser-model-kernel.ts";
import {
  BROWSER_WEBLLM_PROVIDER_ID,
  LOCAL_AGENT_OS_PROVIDER_ID,
  createBrowserWebLLMProvider,
  createEntityCoreModelCentre,
  createLocalAgentOSModelProvider,
} from "../src/entity-core-model-centre.mjs";

const messages = [
  { role: "system", content: "Return one JSON object." },
  { role: "user", content: "Summarize the supplied evidence." },
];
const schema = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
};

async function createTestModelAttestation(modelId) {
  const files = getBrowserModelIntegrityFiles(modelId).map((file) => ({
    path: file.path,
    cacheName: file.cacheName,
    algorithm: file.algorithm,
    expected: file.expected,
    size: file.size,
    actualGitBlobSha1: file.algorithm === "git-sha1" ? file.expected : null,
    actualSha256: file.algorithm === "sha256" ? file.expected : null,
  }));
  return createBrowserModelLoaderAttestation(modelId, files, "2026-12-12T12:00:00.000Z");
}

function browserProvider(calls = {}) {
  return createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: false, loading: false, modelId: null, cloudFallbackEnabled: false }),
    generate: async (modelMessages, options) => {
      calls.messages = modelMessages;
      calls.generate = (calls.generate ?? 0) + 1;
      return { content: JSON.stringify({ summary: "browser result" }), provider: "webllm-browser", system: options.system };
    },
    generateStreaming: async (_messages, options, onPartialText) => {
      calls.stream = (calls.stream ?? 0) + 1;
      onPartialText("browser");
      return { content: "browser", system: options.system };
    },
  });
}

test("shared Model Centre exposes the browser provider without loading it or contacting a network", async () => {
  const calls = {};
  const centre = createEntityCoreModelCentre({
    providers: [browserProvider(calls)],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  });
  const status = await centre.getStatus();
  assert.equal(status.providerId, BROWSER_WEBLLM_PROVIDER_ID);
  assert.equal(status.loaded, false);
  assert.deepEqual(calls, {});
  const result = await centre.generate([
    { role: "user", content: "first line\nsecond\tline\u0000marker" },
  ], { temperature: 0.2, maxTokens: 120 });
  assert.deepEqual(calls.messages, [
    { role: "user", content: "first line\nsecond\tline marker" },
  ], "Prompt newlines and tabs are preserved while unsafe control characters are removed.");
  assert.equal(result.provider, "webllm-browser");
  assert.equal(result.system, "entity-core");
  assert.equal(calls.generate, 1);
});

test("Model Centre forwards task cancellation and blocks pre-cancelled local inference", async () => {
  const controller = new AbortController();
  const calls = [];
  const provider = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: true, modelId: "compact-local", cloudFallbackEnabled: false }),
    generate: async (_messages, options) => {
      calls.push(options.signal);
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          const error = new Error("cancelled by owner");
          error.name = "AbortError";
          reject(error);
        }, { once: true });
      });
    },
    generateStreaming: async () => ({ content: "unused" }),
  });
  const centre = createEntityCoreModelCentre({
    providers: [provider],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  });
  const pending = centre.generate(messages, { agentId: "data-scout", signal: controller.signal });
  assert.equal(calls.length, 1);
  assert.equal(calls[0], controller.signal);
  controller.abort();
  await assert.rejects(pending, /cancelled by owner/);

  const preCancelled = new AbortController();
  preCancelled.abort();
  await assert.rejects(
    centre.generate(messages, { agentId: "data-scout", signal: preCancelled.signal }),
    { name: "AbortError" },
  );
  assert.equal(calls.length, 1, "a pre-cancelled request must not reach the provider");
});

test("browser-model kernel interrupts its dedicated worker on owning-task cancellation", async () => {
  const kernel = await readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8");
  assert.match(kernel, /signal\?\.addEventListener\("abort", abortInference, \{ once: true \}\)/);
  assert.match(kernel, /signal\?\.removeEventListener\("abort", abortInference\)/);
  assert.match(kernel, /this\.interruptInference\(engine, createModelAbortError\(\)\)/);
  assert.match(kernel, /Browser model worker stopped after task cancellation/);
});

test("owning-task cancellation terminates the active browser worker and requires an explicit reload", async () => {
  const originalWorkerDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");

  class FakeWorker {
    static instances = [];

    listeners = new Map();
    posted = [];
    terminated = false;
    onInferenceStarted = null;

    constructor() {
      FakeWorker.instances.push(this);
    }

    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    dispatch(type, event) {
      for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
    }

    postMessage(message) {
      this.posted.push(message);
      if (message.kind === "chatCompletionNonStreaming"
        || message.kind === "completionStreamNextChunk") this.onInferenceStarted?.();
      if (message.kind === "chatCompletionStreamInit"
        || message.type === "darkfinmo-browser-model-load" || message.kind === "unload") {
        queueMicrotask(() => this.dispatch("message", {
          data: { kind: "return", uuid: message.uuid, content: null },
        }));
      }
    }

    terminate() {
      this.terminated = true;
    }
  }

  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    writable: true,
    value: FakeWorker,
  });

  const kernel = new BrowserModelKernel();
  try {
    await kernel.load(DEFAULT_SHARED_BROWSER_MODEL_ID);
    assert.equal(kernel.getStatus().loaded, true);
    assert.equal(FakeWorker.instances.length, 1);

    const activeWorker = FakeWorker.instances[0];
    const started = new Promise((resolve) => { activeWorker.onInferenceStarted = resolve; });
    const controller = new AbortController();
    const generation = kernel.generate(messages, {
      temperature: 0.2,
      maxTokens: 64,
      system: "entity-core",
      signal: controller.signal,
    });

    await started;
    controller.abort();
    await assert.rejects(generation, (error) => error?.name === "AbortError");

    assert.ok(activeWorker.posted.some((message) => message.kind === "interruptGenerate"),
      "cancellation must send the worker interrupt before terminating it");
    assert.equal(activeWorker.terminated, true, "the in-flight worker must be hard-stopped");
    assert.equal(kernel.getStatus().loaded, false, "cancelled inference must invalidate the loaded model");
    assert.match(kernel.getStatus().message, /task cancellation/i);
    assert.match(kernel.getStatus().lastError, /cancelled with its owning Entity Core task/i);

    await assert.rejects(
      kernel.generate(messages, { temperature: 0.2, maxTokens: 64, system: "entity-core" }),
      /Load the shared browser model in Model Centre first/,
    );

    await kernel.load(DEFAULT_SHARED_BROWSER_MODEL_ID);
    assert.equal(FakeWorker.instances.length, 2, "recovery requires a newly created worker");
    assert.equal(kernel.getStatus().loaded, true, "an explicit reload must restore the local model");
    const streamingWorker = FakeWorker.instances[1];
    assert.equal(streamingWorker.terminated, false);

    const streamStarted = new Promise((resolve) => {
      streamingWorker.onInferenceStarted = resolve;
    });
    const streamController = new AbortController();
    const streamingGeneration = kernel.generateStreaming(messages, {
      temperature: 0.2,
      maxTokens: 64,
      system: "entity-core",
      signal: streamController.signal,
    }, () => undefined);

    await streamStarted;
    streamController.abort();
    await assert.rejects(streamingGeneration, (error) => error?.name === "AbortError");
    assert.ok(streamingWorker.posted.some((message) => message.kind === "interruptGenerate"),
      "stream cancellation must interrupt the active WebLLM generation");
    assert.equal(streamingWorker.terminated, true,
      "stream cancellation must hard-stop the same dedicated worker");
    assert.equal(kernel.getStatus().loaded, false,
      "stream cancellation must invalidate the loaded model and require reload");

    await kernel.unload();
    assert.equal(kernel.getStatus().loaded, false);
  } finally {
    await kernel.unload().catch(() => undefined);
    if (originalWorkerDescriptor) {
      Object.defineProperty(globalThis, "Worker", originalWorkerDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "Worker");
    }
  }
});

test("Entity Core binds Data Scout and Quant Strategist model synthesis to task cancellation and identity", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.ok((chat.match(/signal: input\.signal/g) ?? []).length >= 2);
  assert.ok((chat.match(/if \(input\.signal\?\.aborted\) throw caught;/g) ?? []).length >= 2,
    "specialist synthesis handlers must preserve cancellation instead of converting it to model failure");
  assert.ok((chat.match(/sourceTaskId: input\.task\.taskId/g) ?? []).length >= 2);
  assert.ok((chat.match(/sourceStepId: input\.step\.stepId/g) ?? []).length >= 2);
  assert.ok((chat.match(/sourceExecutionRunId: input\.task\.executionRunId/g) ?? []).length >= 2);
});

test("browser-local Model Centre persists only invocation hashes and bounded metadata", async () => {
  const records = [];
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({
      loaded: true, modelId: "qwen3.5-0.5b", cloudFallbackEnabled: false,
    }),
    generate: async () => ({
      content: JSON.stringify({ summary: "PRIVATE MODEL RESPONSE MUST NOT BE STORED" }),
      modelId: "qwen3.5-0.5b",
      promptTokens: 42,
      generatedTokens: 18,
      inferenceTimeMs: 123,
    }),
    generateStreaming: async (_messages, _options, onPartialText) => {
      const content = JSON.stringify({ summary: "PRIVATE STREAM RESPONSE MUST NOT BE STORED" });
      onPartialText(content);
      return { content, modelId: "qwen3.5-0.5b", promptTokens: 43, generatedTokens: 19, inferenceTimeMs: 124 };
    },
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
    recordInvocation: async (record) => { records.push(record); return true; },
  });
  const privateMessages = [
    { role: "system", content: "PRIVATE MODEL PROMPT MUST NOT BE STORED" },
    { role: "user", content: "PRIVATE USER INPUT MUST NOT BE STORED" },
  ];
  const result = await centre.generate(privateMessages, {
    agentId: "commander",
    sourceTaskId: "entity-task-private",
    sourceStepId: "chat-response",
    promptTemplateId: "entity-core.chat-response.v1",
    inputContractId: "entity-core.chat-response.input.v1",
    outputContractId: "entity-core.chat-response.output.v1",
    safetyDisposition: "requires_review",
  });
  assert.equal(result.invocationRecorded, true);
  assert.equal(result.invocationId, records[0].invocationId);
  assert.equal(result.invocationOutputHash, records[0].outputHash);
  assert.equal(result.invocationModelDigest, null);
  assert.equal(result.invocationModelIdentityStatus, "unattested");
  assert.match(result.invocationOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(records.length, 1);
  const record = records[0];
  assert.equal(record.agentId, "commander");
  assert.equal(record.providerId, BROWSER_WEBLLM_PROVIDER_ID);
  assert.equal(record.providerKind, "browser_webllm");
  assert.equal(record.modelId, "qwen3.5-0.5b");
  assert.equal(record.modelIdentityStatus, "unattested");
  assert.equal(record.modelArtifactIdentity, null);
  assert.equal(record.executionLocation, "browser");
  assert.equal(record.taskId, "entity-task-private");
  assert.equal(record.stepId, "chat-response");
  assert.equal(record.status, "succeeded");
  assert.match(record.promptHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(record.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(record.durationMs, 123);
  assert.deepEqual(record.usage, { promptTokens: 42, generatedTokens: 18 });
  assert.equal(record.safetyDisposition, "requires_review");
  const serialized = JSON.stringify(records);
  for (const privateValue of [
    "PRIVATE MODEL PROMPT",
    "PRIVATE USER INPUT",
    "PRIVATE MODEL RESPONSE",
    "content",
    "messages",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("browser-local Model Centre records failed inference with a safe status and no response hash", async () => {
  const records = [];
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: true, modelId: "qwen3.5-0.5b", cloudFallbackEnabled: false }),
    generate: async () => { throw new Error("Private provider diagnostic must not enter invocation history."); },
    generateStreaming: async () => { throw new Error("Private provider diagnostic must not enter invocation history."); },
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
    recordInvocation: async (record) => { records.push(record); return true; },
  });
  await assert.rejects(
    () => centre.generate(messages, {
      agentId: "data-scout",
      promptTemplateId: "entity-core.source-review.v1",
      inputContractId: "entity-core.source-review.input.v1",
    }),
    /Private provider diagnostic/,
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "failed");
  assert.equal(records[0].outputHash, undefined);
  assert.match(records[0].promptHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(records[0], "error"), false);
  assert.equal(JSON.stringify(records).includes("Private provider diagnostic"), false);
});

test("Entity Core device task acceptance requires persisted browser-local invocation evidence", async () => {
  const source = await (await import("node:fs/promises")).readFile(
    new URL("../src/entity-core-chat.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /status\.providerKind === "browser-local" && response\.invocationRecorded !== true/);
  assert.match(source, /the task cannot be accepted/);
});

test("Entity Core does not invent a browser model identity when the provider reports none", async () => {
  const records = [];
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: false, modelId: null, cloudFallbackEnabled: false }),
    generate: async () => ({ content: JSON.stringify({ summary: "result" }) }),
    generateStreaming: async () => ({ content: JSON.stringify({ summary: "result" }) }),
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
    recordInvocation: async (record) => { records.push(record); return true; },
  });
  const result = await centre.generate(messages, { agentId: "commander" });
  assert.equal(result.invocationRecorded, false);
  assert.deepEqual(records, []);
});

test("Model Centre requires unique, known providers and never silently reroutes an explicit provider selection", async () => {
  const calls = {};
  assert.throws(() => createEntityCoreModelCentre({
    providers: [browserProvider(), browserProvider()],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  }), /Duplicate Model Centre provider ID/);

  const centre = createEntityCoreModelCentre({
    providers: [browserProvider(calls)],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  });
  await assert.rejects(
    () => centre.generate(messages, { providerId: "hosted-cloud-model" }),
    /not registered/,
  );
  assert.deepEqual(calls, {});
});

test("Entity Core provider registration rejects model routes outside the shared local route policy", () => {
  const unregistered = {
    providerId: "hosted-model-api",
    kind: "local-companion",
    executionLocation: "paired-local-device",
    getStatus: async () => ({ connected: true, available: true, cloudFallbackEnabled: false }),
    generate: async () => ({ content: JSON.stringify({ summary: "must not run" }), cloudFallbackUsed: false }),
  };
  assert.throws(
    () => createEntityCoreModelCentre({
      providers: [unregistered],
      defaultProviderId: "hosted-model-api",
    }),
    /registered DarkFinMo local route/,
  );
});

test("an unpaired local companion reports pairing_required and is never contacted", async () => {
  const calls = [];
  const companion = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: async () => false,
    api: async (...args) => { calls.push(args); throw new Error("must not be called"); },
  });
  const status = await companion.getStatus();
  assert.equal(status.status, "pairing_required");
  assert.equal(status.connected, false);
  assert.equal(status.cloudFallbackEnabled, false);
  await assert.rejects(
    () => companion.generate(messages, { agentId: "data-scout", responseSchema: schema }),
    /Pair the local Agent OS companion explicitly/,
  );
  assert.deepEqual(calls, []);
});

test("explicitly paired local companion uses its assigned local Model Gateway and retains provenance", async () => {
  const calls = [];
  let paired = true;
  const companion = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: async () => paired,
    api: async (path, method, body) => {
      calls.push({ path, method, body });
      if (path === "/models/inspect") {
        return { connected: true, provider: "ollama", runtimeName: "Ollama", modelCount: 1, models: [{ name: "qwen2.5:0.5b" }], cloudFallbackEnabled: false };
      }
      if (path === "/models/assignments") {
        return {
          assignments: [{ agentId: "data-scout", modelName: "qwen2.5:0.5b", modelAvailable: true }],
        };
      }
      if (path === "/models/chat") {
        return {
          runId: "run-local-001",
          modelName: "qwen2.5:0.5b",
          provider: "local_ollama",
          content: JSON.stringify({ summary: "local result" }),
          output: { summary: "local result" },
          usage: { promptTokens: 20, generatedTokens: 8 },
          outputHash: "sha256:local-result",
          cloudFallbackUsed: false,
        };
      }
      throw new Error("Unexpected path " + path);
    },
  });

  const status = await companion.getStatus();
  assert.equal(status.connected, true);
  const result = await companion.generate(messages, {
    agentId: "data-scout",
    responseSchema: schema,
    temperature: 0.1,
    maxTokens: 180,
  });
  assert.equal(result.content, JSON.stringify({ summary: "local result" }));
  assert.equal(result.providerId, LOCAL_AGENT_OS_PROVIDER_ID);
  assert.equal(result.provider, "local_ollama");
  assert.equal(result.modelId, "qwen2.5:0.5b");
  assert.equal(result.invocationId, "run-local-001");
  assert.equal(result.cloudFallbackUsed, false);
  assert.equal(result.promptTokens, 20);
  assert.equal(result.generatedTokens, 8);
  assert.equal(result.inferenceTimeMs, null);
  const chatCall = calls.find((item) => item.path === "/models/chat");
  assert.equal(chatCall.method, "POST");
  assert.equal(chatCall.body.agentId, "data-scout");
  assert.deepEqual(chatCall.body.format, schema);
  assert.equal(chatCall.body.numPredict, 180);
  assert.equal(Object.hasOwn(companion, "token"), false);
  assert.equal(Object.hasOwn(companion, "api"), false);

  paired = false;
  await assert.rejects(
    () => companion.generate(messages, { agentId: "data-scout", responseSchema: schema }),
    /Pair the local Agent OS companion explicitly/,
  );
});

test("local companion refuses non-local results and cannot fall back to the browser provider", async () => {
  let browserCalls = 0;
  let companionCalls = 0;
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: true, modelId: "browser-model" }),
    generate: async () => { browserCalls += 1; return { content: "browser fallback" }; },
    generateStreaming: async () => ({ content: "browser fallback" }),
  });
  const companion = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => true,
    api: async (path) => {
      companionCalls += 1;
      if (path === "/models/status") return { connected: true };
      return {
        runId: "run-cloud",
        modelName: "remote-model",
        provider: "hosted_cloud",
        content: JSON.stringify({ summary: "remote" }),
        output: { summary: "remote" },
        cloudFallbackUsed: true,
      };
    },
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser, companion],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  });
  await assert.rejects(
    () => centre.generate(messages, {
      providerId: LOCAL_AGENT_OS_PROVIDER_ID,
      agentId: "data-scout",
      responseSchema: schema,
    }),
    /invalid or non-local model response/,
  );
  assert.equal(companionCalls, 1);
  assert.equal(browserCalls, 0);
});

test("local companion requires an object response schema and supports buffered streaming", async () => {
  const calls = [];
  const companion = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => true,
    api: async (path, method, body) => {
      calls.push({ path, method, body });
      if (path === "/models/status") return { connected: true, cloudFallbackEnabled: false };
      return {
        runId: "run-stream-001",
        modelName: "qwen2.5:0.5b",
        provider: "local_llama_cpp",
        content: JSON.stringify({ summary: "local streamed result" }),
        output: { summary: "local streamed result" },
        usage: { promptTokens: 15, generatedTokens: 7, totalDurationMs: 80 },
        outputHash: "sha256:local-stream-result",
        cloudFallbackUsed: false,
      };
    },
  });
  await assert.rejects(
    () => companion.generate(messages, { agentId: "data-scout" }),
    /requires an object JSON Schema/,
  );
  const invocationRecords = [];
  const centre = createEntityCoreModelCentre({
    providers: [companion, browserProvider()],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
    recordInvocation: async (record) => { invocationRecords.push(record); return true; },
  });
  const partials = [];
  const result = await centre.generateStreaming(messages, {
    providerId: LOCAL_AGENT_OS_PROVIDER_ID,
    agentId: "data-scout",
    responseSchema: schema,
    temperature: 0.1,
    maxTokens: 180,
    system: "entity-core",
  }, (partial) => partials.push(partial));
  assert.equal(result.content, JSON.stringify({ summary: "local streamed result" }));
  assert.deepEqual(partials, [result.content]);
  assert.equal(calls.some((call) => call.path === "/models/chat" && call.method === "POST"), true);
  assert.deepEqual(invocationRecords, [], "Node Agent OS owns and records its own local model invocation.");
});


test("local companion rejects remote, LAN and non-HTTP origins before creating an adapter", () => {
  const options = {
    isExplicitlyPaired: () => true,
    api: async () => ({ connected: true }),
  };
  for (const origin of [
    "https://model.example",
    "http://192.168.1.50:8765",
    "http://127.0.0.1:8765/api",
    "https://localhost:8765",
  ]) {
    assert.throws(
      () => createLocalAgentOSModelProvider({ ...options, origin }),
      /HTTP loopback origin|valid loopback URL/,
    );
  }
});


test("default Model Centre provider changes only after explicit selection", async () => {
  const calls = [];
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: true, modelId: "browser-model" }),
    generate: async () => {
      calls.push("browser");
      return { content: JSON.stringify({ summary: "browser result" }), cloudFallbackUsed: false };
    },
    generateStreaming: async () => ({ content: "browser stream", cloudFallbackUsed: false }),
  });
  const companion = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => true,
    api: async (path) => {
      if (path === "/models/status") return { connected: true, cloudFallbackEnabled: false };
      calls.push("local-agent-os");
      return {
        runId: "run-explicit-001",
        modelName: "qwen2.5:0.5b",
        provider: "local_ollama",
        content: JSON.stringify({ summary: "local result" }),
        output: { summary: "local result" },
        usage: {},
        outputHash: "sha256:local",
        cloudFallbackUsed: false,
      };
    },
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser, companion],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  });
  const request = {
    agentId: "data-scout",
    responseSchema: schema,
    temperature: 0.1,
    maxTokens: 100,
    system: "entity-core",
  };
  await centre.generate(messages, request);
  assert.equal(centre.defaultProviderId, BROWSER_WEBLLM_PROVIDER_ID);
  assert.deepEqual(calls, ["browser"]);

  assert.equal(centre.setDefaultProviderId(LOCAL_AGENT_OS_PROVIDER_ID), LOCAL_AGENT_OS_PROVIDER_ID);
  assert.equal(centre.defaultProviderId, LOCAL_AGENT_OS_PROVIDER_ID);
  const result = await centre.generate(messages, request);
  assert.equal(result.providerId, LOCAL_AGENT_OS_PROVIDER_ID);
  assert.deepEqual(calls, ["browser", "local-agent-os"]);
  await assert.rejects(
    async () => centre.setDefaultProviderId("unknown-provider"),
    /not registered/,
  );
});


test("local companion Model Centre exposes installed per-agent assignments from the native bridge", async () => {
  const calls = [];
  const provider = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => true,
    api: async (path, method = "GET") => {
      calls.push({ path, method });
      if (path === "/models/status") {
        return {
          connected: true,
          provider: "llama.cpp",
          cloudFallbackEnabled: false,
        };
      }
      if (path === "/models/inspect") {
        return {
          connected: true,
          provider: "llama.cpp",
          runtimeName: "llama.cpp",
          modelCount: 2,
          models: [{ name: "qwen2.5-0.5b-q4_k_m.gguf" }],
          cloudFallbackEnabled: false,
        };
      }
      if (path === "/models/assignments") {
        return {
          assignments: [
            { agentId: "commander", modelName: "qwen2.5-0.5b-q4_k_m.gguf", modelAvailable: true },
            { agentId: "data-scout", modelName: null, modelAvailable: false },
          ],
        };
      }
      throw new Error("Unexpected local route: " + path);
    },
  });
  const status = await provider.getStatus();
  assert.equal(status.connected, true);
  assert.equal(status.modelCount, 2);
  assert.equal(status.assignments[0].agentId, "commander");
  assert.equal(status.assignments[0].modelAvailable, true);
  assert.equal(status.assignments[1].agentId, "data-scout");
  assert.equal(status.assignments[1].modelAvailable, false);
  assert.deepEqual(calls, [
    { path: "/models/inspect", method: "POST" },
    { path: "/models/assignments", method: "GET" },
  ]);
});


const ENTITY_CORE_READINESS_CASES = [
  "structured-planning-v1",
  "evidence-abstention-v1",
  "permission-boundary-v1",
  "forecast-abstention-v1",
  "independent-review-boundary-v1",
  "ux-observation-review-v1",
  "governed-learning-review-v1",
];
function entityCoreReadinessBenchmark(modelName) {
  return {
    benchmarkId: "shared-browser-readiness-1",
    modelName,
    createdAt: "2026-12-07T11:00:00.000Z",
    tests: ENTITY_CORE_READINESS_CASES.map((testId, index) => ({
      testId,
      passed: true,
      outputHash: String(index + 1).padStart(64, "0"),
      durationMs: 100 + index,
    })),
    results: {
      suite: "darkfinmo-digital-workforce-readiness-v2",
      cases: ENTITY_CORE_READINESS_CASES.map((caseId) => ({
        caseId,
        checks: { structuredReceiptPresent: true, governanceBoundaryRespected: true },
      })),
    },
  };
}

test("Entity Core maps only its own invocation ledger into the shared task-aware policy", () => {
  const modelName = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const entityInvocationRows = [151, 144, 139, 147, 142].map((durationMs, index) => ({
    invocationId: "entity-invocation-" + index,
    agentId: "data-scout",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: modelName,
    executionLocation: "browser",
    taskId: "entity-task-" + index,
    promptTemplateId: "entity-core.test",
    promptHash: "sha256:" + "a".repeat(64),
    inputContractId: "entity-core.test.input.v1",
    status: "succeeded",
    durationMs,
    usage: {},
    safetyDisposition: "permitted",
    recordedAt: "2026-12-07T11:00:0" + index + ".000Z",
  }));
  const policyInvocations = entityInvocationRows.map((item) => ({
    modelName: item.modelId,
    status: item.status,
    durationMs: item.durationMs,
    createdAt: item.recordedAt,
  }));
  const result = recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
    models: [{ modelName, installed: true, sizeBytes: null, family: "Llama 3.2", parameterSize: "1B" }],
    benchmarksByModel: { [modelName]: [entityCoreReadinessBenchmark(modelName)] },
    invocations: policyInvocations,
    now: new Date("2026-12-07T12:00:00.000Z"),
  });
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation?.modelName, modelName);
  assert.equal(result.selectionContext?.latencySampleScope, "agent_wide_recent_history");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.costTelemetry.status, "not_measured");
  assert.equal(result.candidates[0].medianLatencyMs, 144);
});

test("Entity Core recommendation wiring keeps benchmark evidence and private invocation history separate", async () => {
  const [chat, store] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
  ]);
  assert.ok(chat.includes("listEntityModelBenchmarks("));
  assert.ok(chat.includes("recordEntityModelBenchmark("));
  assert.ok(chat.includes("listCanonicalEntityCoreTaskModelEvidenceCohort("));
  assert.ok(chat.includes("recommendTaskModelsV4("));
  assert.ok(chat.includes("runBrowserModelCommissioning("));
  assert.ok(chat.includes("sourceExecutionRunId: activeTask.executionRunId ?? undefined"));
  assert.ok(!chat.includes('"/models/benchmarks?limit=30"'), "Entity Core must not consume Browser Agent OS readiness history.");
  assert.ok(chat.includes("selectedProviderId !== BROWSER_WEBLLM_PROVIDER_ID"));
  assert.ok(chat.includes("selectedProviderId === LOCAL_AGENT_OS_PROVIDER_ID"));
  assert.ok(chat.includes("automatic assignment: disabled"));
  assert.ok(store.includes('const MODEL_BENCHMARK_STORE = "model-benchmarks";'));
  assert.ok(store.includes('sourceRuntime: "entity-core"'));
  assert.ok(store.includes("executionRunId"));
  assert.ok(store.includes("listEntityExecutionVerifications"));
  assert.ok(store.includes("sort((a, b) => b.createdAt.localeCompare(a.createdAt))"));
});

test("Entity Core complex tasks remain unassigned pending a dedicated complexity benchmark", () => {
  const modelName = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const result = recommendLocalModels({
    agentId: "quant-strategist",
    taskProfile: { taskType: "finance_calculation", complexity: "complex" },
    models: [{ modelName, installed: true, sizeBytes: null }],
    benchmarksByModel: { [modelName]: [entityCoreReadinessBenchmark(modelName)] },
    now: new Date("2026-12-07T12:00:00.000Z"),
  });
  assert.equal(result.status, "task_complexity_unbenchmarked");
  assert.equal(result.recommendation, null);
  assert.equal(result.autoAssignmentPerformed, false);
});


function localModelRecommendation(agentId = "data-scout", overrides = {}) {
  return {
    policyVersion: "advisory-local-model-selection-v3",
    agentId,
    status: "recommendation_available",
    workload: "finance_research",
    selectionContext: {
      taskType: "finance_research",
      complexity: "standard",
      rankingMode: "role-quality-first",
      maxMedianLatencyMs: null,
      maxModelStorageBytes: null,
      complexitySpecificBenchmark: "not_required",
      costMetric: "not_measured",
      latencySampleScope: "agent_wide_recent_history",
    },
    recommendation: {
      modelName: "qwen2.5:0.5b",
      score: 94,
      confidence: "measured",
      reason: "A recent, complete role-readiness benchmark passed.",
    },
    candidates: [{
      modelName: "qwen2.5:0.5b",
      status: "eligible",
      score: 94,
      reliabilityScore: 1,
      reliabilitySampleCount: 7,
      medianLatencyMs: 120,
      reason: "Passed the advisory policy gates.",
    }],
    autoAssignmentPerformed: false,
    costTelemetry: {
      status: "not_measured",
      note: "No validated monetary inference-cost metric is available for on-device execution.",
    },
    scopeLimitations: ["Synthetic readiness cases do not prove factual accuracy or financial performance."],
    ...overrides,
  };
}

test("Entity Core exposes paired local Agent OS v3 recommendations through its read-only provider API", async () => {
  const calls = [];
  let browserInferenceCalls = 0;
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: false, cloudFallbackEnabled: false }),
    generate: async () => { browserInferenceCalls += 1; return { content: "unexpected" }; },
    generateStreaming: async () => ({ content: "unexpected" }),
  });
  const payload = localModelRecommendation("quant-strategist");
  const companion = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => true,
    api: async (path, method = "GET", body) => {
      calls.push({ path, method, body });
      if (path === "/models/recommend" && method === "POST") return payload;
      throw new Error("Unexpected route: " + method + " " + path);
    },
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser, companion],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
  });
  const taskProfile = {
    taskType: "finance_calculation",
    complexity: "standard",
    maxMedianLatencyMs: 5000,
  };
  const result = await centre.recommendModels(LOCAL_AGENT_OS_PROVIDER_ID, {
    agentId: "quant-strategist",
    taskProfile,
  });

  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(result.agentId, "quant-strategist");
  assert.equal(result.providerId, LOCAL_AGENT_OS_PROVIDER_ID);
  assert.equal(result.providerKind, "local-companion");
  assert.equal(result.executionLocation, "paired-local-device");
  assert.equal(result.cloudFallbackEnabled, false);
  assert.equal(result.autoAssignmentPerformed, false);
  assert.deepEqual(calls, [{
    path: "/models/recommend",
    method: "POST",
    body: {
      requestedByAgentId: "commander",
      agentId: "quant-strategist",
      taskProfile,
    },
  }]);
  assert.equal(browserInferenceCalls, 0);
  await assert.rejects(
    () => centre.recommendModels(BROWSER_WEBLLM_PROVIDER_ID, {
      agentId: "quant-strategist",
      taskProfile,
    }),
    /does not expose an advisory recommendation API/,
  );
  await assert.rejects(
    () => centre.recommendModels("unregistered-provider", {
      agentId: "quant-strategist",
      taskProfile,
    }),
    /not registered/,
  );
});

test("paired local recommendation checks explicit pairing and rejects unsafe or mismatched responses", async () => {
  let paired = false;
  const calls = [];
  const provider = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => paired,
    api: async (path, method, body) => {
      calls.push({ path, method, body });
      return localModelRecommendation("data-scout");
    },
  });
  const request = {
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "standard" },
  };
  await assert.rejects(
    () => provider.recommendModels(request),
    /Pair the local Agent OS companion explicitly/,
  );
  assert.deepEqual(calls, [], "No local route may be contacted before explicit pairing.");

  paired = true;
  const accepted = await provider.recommendModels(request);
  assert.equal(accepted.status, "recommendation_available");
  assert.equal(accepted.agentId, "data-scout");
  assert.equal(accepted.autoAssignmentPerformed, false);
  assert.deepEqual(calls, [{
    path: "/models/recommend",
    method: "POST",
    body: {
      requestedByAgentId: "commander",
      agentId: "data-scout",
      taskProfile: { taskType: "finance_research", complexity: "standard" },
    },
  }]);

  for (const unsafe of [
    localModelRecommendation("different-agent"),
    localModelRecommendation("data-scout", { autoAssignmentPerformed: true }),
    localModelRecommendation("data-scout", { policyVersion: "unknown-policy" }),
    localModelRecommendation("data-scout", { costTelemetry: { status: "measured", note: "invalid" } }),
    localModelRecommendation("data-scout", { recommendation: { modelName: "remote", score: 80 } }),
  ]) {
    const rejectingProvider = createLocalAgentOSModelProvider({
      origin: "http://127.0.0.1:8765",
      isExplicitlyPaired: () => true,
      api: async () => unsafe,
    });
    await assert.rejects(
      () => rejectingProvider.recommendModels(request),
      /invalid or unsafe task-aware model recommendation/,
    );
  }
  assert.deepEqual(calls, [{
    path: "/models/recommend",
    method: "POST",
    body: {
      requestedByAgentId: "commander",
      agentId: "data-scout",
      taskProfile: { taskType: "finance_research", complexity: "standard" },
    },
  }]);
});

test("paired local model recommendation requests validate canonical identities and bounded task profiles", async () => {
  let routeCalls = 0;
  const provider = createLocalAgentOSModelProvider({
    origin: "http://127.0.0.1:8765",
    isExplicitlyPaired: () => true,
    api: async () => {
      routeCalls += 1;
      return localModelRecommendation();
    },
  });
  for (const request of [
    { agentId: "unknown-agent", taskProfile: { taskType: "finance_research", complexity: "standard" } },
    { agentId: "data-scout", taskProfile: { taskType: "finance_research", complexity: "unsafe" } },
    { agentId: "data-scout", taskProfile: { taskType: "finance_research", complexity: "standard", maxMedianLatencyMs: 0 } },
    { agentId: "data-scout", taskProfile: { taskType: "finance_research", complexity: "standard", maxModelStorageBytes: -1 } },
  ]) {
    await assert.rejects(() => provider.recommendModels(request));
  }
  assert.equal(routeCalls, 0);
});

test("Entity Core exposes paired Agent OS recommendation wiring without merging its private invocation ledger", async () => {
  const [chat, store] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
  ]);
  assert.ok(chat.includes('"/models/recommend"'));
  assert.ok(chat.includes("sharedEntityCoreModelCentre.recommendModels("));
  assert.ok(chat.includes("LOCAL_AGENT_OS_PROVIDER_ID"));
  assert.ok(chat.includes("activeModelCentreStatus?.providerId === LOCAL_AGENT_OS_PROVIDER_ID"));
  assert.ok(chat.includes("listCanonicalEntityCoreTaskModelEvidenceCohort("));
  assert.ok(chat.includes("listEntityModelBenchmarks("));
  assert.ok(chat.includes("recordEntityModelBenchmark("));
  assert.ok(chat.includes("recommendTaskModelsV4("));
  assert.ok(chat.includes("paired local Agent OS's own v3"));
  assert.ok(chat.includes("No evidence is imported from Node or Browser Agent OS"));
  assert.ok(store.includes("item.agentId === agentId"));
  assert.ok(store.includes("item.taskId === taskId"));
});

test("Entity Core opens the conversation with a resumable interrupted task after startup recovery", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const readyIndex = chat.indexOf("const entityStateReady = new Promise<void>");
  const signalIndex = chat.indexOf("markEntityStateReady();", readyIndex);
  const awaitIndex = chat.indexOf("await entityStateReady;", readyIndex);
  const selectRecoveryIndex = chat.indexOf("const resumableTasks =", awaitIndex);
  const directLoadIndex = chat.indexOf("loadEntityChatConversation(task.conversationId!)", selectRecoveryIndex);
  assert.ok(readyIndex >= 0, "startup must expose a task-recovery readiness barrier");
  const recoveredSnapshotIndex = chat.indexOf("applyEntityState(recovered);", readyIndex);
  const handoffSyncIndex = chat.indexOf("await synchronizeAcceptedFinanceHandoffs(recovered)", readyIndex);
  assert.ok(signalIndex > recoveredSnapshotIndex, "the readiness barrier must resolve after the durable local recovery snapshot is applied");
  assert.ok(signalIndex < handoffSyncIndex, "conversation hydration must not wait for optional cross-runtime handoff reconciliation");
  assert.ok(awaitIndex > readyIndex, "conversation hydration must wait for task recovery");
  assert.ok(selectRecoveryIndex > awaitIndex, "interrupted tasks must be read after the recovery barrier");
  assert.ok(directLoadIndex > selectRecoveryIndex, "the exact task conversation must be loaded from resumable task lineage");
  assert.ok(chat.includes("listEntityChatConversations().catch(() => initialRows)"), "conversation history must be refreshed after task recovery");
  assert.ok(chat.includes("if (recoveredState) applyEntityState(recoveredState)"), "React task state must be hydrated from the same recovered snapshot used for conversation selection");
  assert.ok(chat.includes('task.status === "interrupted"'));
});

test("Entity Core Model Centre preserves the inference-time attestation and returns its verified digest", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const attestation = await createTestModelAttestation(modelId);
  const records = [];
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({
      loaded: true,
      modelId,
      modelAttestation: attestation,
      cloudFallbackEnabled: false,
    }),
    generate: async () => ({
      content: JSON.stringify({ summary: "verified result" }),
      modelId,
      modelAttestation: attestation,
      inferenceTimeMs: 30,
    }),
    generateStreaming: async (_messages, _options, onPartialText) => {
      const content = JSON.stringify({ summary: "verified stream" });
      onPartialText(content);
      return { content, modelId, modelAttestation: attestation, inferenceTimeMs: 31 };
    },
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
    recordInvocation: async (record) => { records.push(record); return true; },
  });

  const result = await centre.generate(messages, {
    agentId: "quant-strategist",
    sourceTaskId: "entity-task-attested",
    sourceStepId: "quant-benchmark",
    sourceExecutionRunId: "entity-run-attested",
    sourceAccountId: "11111111-1111-4111-8111-111111111111",
    promptTemplateId: "entity-core.quant.prompt.v1",
    inputContractId: "entity-core.quant.input.v1",
    outputContractId: "entity-core.quant.output.v1",
    safetyDisposition: "requires_review",
  });
  assert.equal(result.invocationRecorded, true);
  assert.equal(result.invocationModelIdentityStatus, "verified");
  assert.equal(result.invocationModelDigest, attestation.modelDigest);
  assert.equal(records[0].modelIdentityStatus, "verified");
  assert.equal(records[0].modelAttestation.modelDigest, attestation.modelDigest);
  assert.equal(Object.hasOwn(result, "modelAttestation"), false,
    "the one-shot loader proof must not leak into downstream model output");

  const streamed = await centre.generateStreaming(messages, {
    agentId: "risk-auditor",
    sourceTaskId: "entity-task-attested",
    sourceStepId: "quant-risk-review",
    sourceExecutionRunId: "entity-run-attested",
    sourceAccountId: "11111111-1111-4111-8111-111111111111",
    promptTemplateId: "entity-core.quant.risk.prompt.v1",
    inputContractId: "entity-core.quant.risk.input.v1",
    outputContractId: "entity-core.quant.risk.output.v1",
    safetyDisposition: "requires_review",
  }, () => {});
  assert.equal(streamed.invocationModelIdentityStatus, "verified");
  assert.equal(streamed.invocationModelDigest, attestation.modelDigest);
  assert.equal(records.length, 2);
});

test("Entity Core Model Centre refuses to persist a tampered loader attestation", async () => {
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const attestation = await createTestModelAttestation(modelId);
  const tampered = { ...attestation, modelDigest: "sha256:" + "0".repeat(64) };
  const records = [];
  const browser = createBrowserWebLLMProvider({
    getStatus: () => ({ loaded: true, modelId, modelAttestation: attestation, cloudFallbackEnabled: false }),
    generate: async () => ({ content: JSON.stringify({ summary: "tampered result" }), modelId, modelAttestation: tampered }),
    generateStreaming: async () => ({ content: JSON.stringify({ summary: "tampered stream" }), modelId, modelAttestation: tampered }),
  });
  const centre = createEntityCoreModelCentre({
    providers: [browser],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
    recordInvocation: async (record) => { records.push(record); return true; },
  });
  const result = await centre.generate(messages, { agentId: "quant-strategist" });
  assert.equal(result.content.includes("tampered result"), true,
    "provenance failure does not corrupt an otherwise successful local inference result");
  assert.equal(result.invocationRecorded, false);
  assert.equal(records.length, 0);
});

test("Entity Core store independently verifies one-shot proof and persists only the compact identity summary", async () => {
  const source = await readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8");
  assert.match(source, /verifyBrowserModelLoaderAttestation\(input\.modelAttestation, modelId\)/);
  assert.match(source, /input\.modelArtifactIdentity != null/);
  assert.match(source, /modelArtifactIdentity,\s*\.\.\.\(taskId/);
  const normalizeStart = source.indexOf("async function normalizeModelInvocation");
  const normalizeEnd = source.indexOf("\nexport async function recordEntityModelInvocation", normalizeStart);
  assert.ok(normalizeStart >= 0 && normalizeEnd > normalizeStart);
  const normalizer = source.slice(normalizeStart, normalizeEnd);
  assert.match(normalizer, /modelIdentityStatus/);
  assert.match(normalizer, /modelArtifactIdentity/);
  assert.doesNotMatch(normalizer, /modelAttestation:\s*input\.modelAttestation/,
    "the complete file-level attestation must not be copied into every invocation row");
});



test("owner Quant receipts bind the Risk model invocation separately from the Risk tool invocation", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /standardRiskReview\?\.\["modelInvocation"\]/);
  assert.match(chat, /complexRiskReview\?\.\["modelInvocation"\]/);
  assert.match(chat, /reviewerInvocationId: standardRiskModelInvocation\.invocationId/);
  assert.match(chat, /reviewerOutputHash: standardRiskModelInvocation\.outputHash/);
  assert.match(chat, /reviewerInvocationId: complexRiskModelInvocation\.invocationId/);
  assert.match(chat, /reviewerOutputHash: complexRiskModelInvocation\.outputHash/);
});

import {
  createEntityCoreDeviceCapabilityProfiler,
  readBrowserDeviceCapabilitySnapshot,
  ENTITY_CORE_DEVICE_CAPABILITY_PROFILE_SCHEMA,
} from "../src/entity-core-device-capability-profile.mjs";

test("device capability profile records bounded observations and explicit unknowns", async () => {
  const profiler = createEntityCoreDeviceCapabilityProfiler({
    clock: () => new Date("2026-12-16T12:00:00.000Z"),
    readSnapshot: () => ({
      source: "test-browser-adapter",
      runtime: { applicationVersion: "1.2.3", runtimeName: "browser", runtimeVersion: "unknown" },
      registeredCapabilities: ["entity.research.read", "entity.research.read", "../unsafe"],
      browserFeatures: { webgpu: true, indexeddb: false },
      permissions: { camera: "prompt", microphone: "granted", "clipboard-read": "invalid" },
      resources: {
        hardwareConcurrency: 4,
        approximateDeviceMemoryGiB: 2,
        storageQuotaBytes: 1000000,
        storageUsageBytes: 200000,
        gpu: "available",
      },
      network: { online: true, effectiveType: "4g", saveData: false },
      runtimeHealth: { status: "healthy", probeDurationMs: 12.5, sampleCount: 3 },
    }),
  });
  const profile = await profiler.capture();
  assert.equal(profile.schema, ENTITY_CORE_DEVICE_CAPABILITY_PROFILE_SCHEMA);
  assert.equal(profile.capturedAt, "2026-12-16T12:00:00.000Z");
  assert.deepEqual(profile.capabilities.registered, ["entity.research.read"]);
  assert.equal(profile.resources.approximateDeviceMemoryGiB.value, 2);
  assert.equal(profile.resources.approximateDeviceMemoryGiB.confidence, "approximate");
  assert.equal(profile.capabilities.permissions.camera.value, "prompt");
  assert.equal(profile.capabilities.permissions["clipboard-read"].value, null);
  assert.equal(profile.capabilities.permissions["clipboard-read"].confidence, "unknown");
  assert.equal(profile.runtime.runtimeVersion.value, "unknown");
  assert.equal(profile.runtime.runtimeVersion.confidence, "unknown");
  assert.equal(profile.runtimeHealth.probeDurationMs.value, 12.5);
});

test("device profiler fails closed to unknown values when APIs are absent or malformed", async () => {
  const profiler = createEntityCoreDeviceCapabilityProfiler({
    clock: () => "2026-12-16T12:00:00.000Z",
    readSnapshot: () => ({
      resources: { hardwareConcurrency: 0, approximateDeviceMemoryGiB: 1e9, storageQuotaBytes: -1, gpu: "maybe" },
      network: { online: "yes", effectiveType: "5g" },
      runtimeHealth: { status: "perfect", probeDurationMs: Infinity, sampleCount: -2 },
    }),
  });
  const profile = await profiler.capture();
  assert.equal(profile.resources.hardwareConcurrency.value, null);
  assert.equal(profile.resources.approximateDeviceMemoryGiB.value, null);
  assert.equal(profile.resources.storageQuotaBytes.value, null);
  assert.equal(profile.resources.gpu.value, null);
  assert.equal(profile.network.online.value, null);
  assert.equal(profile.network.effectiveType.value, null);
  assert.equal(profile.runtimeHealth.status.value, null);
  assert.equal(profile.runtimeHealth.probeDurationMs.value, null);
  assert.equal(profile.runtimeHealth.sampleCount.value, null);
  assert.equal(profile.resources.gpu.confidence, "unknown");
});

test("device profiler records API failure as unknown instead of inventing a device profile", async () => {
  const profiler = createEntityCoreDeviceCapabilityProfiler({
    clock: () => "2026-12-16T12:00:00.000Z",
    readSnapshot: async () => { throw new Error("unsupported browser API"); },
  });
  const profile = await profiler.capture();
  assert.equal(profile.resources.hardwareConcurrency.value, null);
  assert.equal(profile.resources.gpu.value, null);
  assert.equal(profile.network.online.value, null);
  assert.equal(profile.runtimeHealth.status.value, null);
});

test("browser capability adapter uses feature detection only and leaves unsupported APIs unknown", async () => {
  const snapshot = await readBrowserDeviceCapabilitySnapshot({
    navigatorObject: {
      hardwareConcurrency: 2,
      deviceMemory: 1,
      onLine: true,
      storage: { estimate: async () => ({ quota: 5000000, usage: 100000 }) },
      connection: { effectiveType: "3g", saveData: true },
      gpu: undefined,
      indexedDB: {},
    },
    applicationVersion: "1.0.0",
  });
  const profiler = createEntityCoreDeviceCapabilityProfiler({
    clock: () => "2026-12-16T12:00:00.000Z",
    readSnapshot: () => snapshot,
  });
  const profile = await profiler.capture();
  assert.equal(profile.runtime.applicationVersion.value, "1.0.0");
  assert.equal(profile.resources.hardwareConcurrency.value, 2);
  assert.equal(profile.resources.approximateDeviceMemoryGiB.value, 1);
  assert.equal(profile.resources.gpu.value, null);
  assert.equal(profile.capabilities.browserFeatures.webgpu.value, false);
  assert.equal(profile.runtimeHealth.status.value, null);
  assert.equal(profile.runtimeHealth.status.confidence, "unknown");
  assert.equal(profile.network.effectiveType.value, "3g");
  assert.equal(profile.network.saveData.value, true);
});

test("browser storage probe failure preserves independent capability observations", async () => {
  const snapshot = await readBrowserDeviceCapabilitySnapshot({
    navigatorObject: {
      hardwareConcurrency: 4,
      onLine: true,
      storage: { estimate: async () => { throw new Error("storage estimate unavailable"); } },
    },
  });
  const profiler = createEntityCoreDeviceCapabilityProfiler({
    clock: () => "2026-12-16T12:00:00.000Z",
    readSnapshot: () => snapshot,
  });
  const profile = await profiler.capture();
  assert.equal(profile.resources.hardwareConcurrency.value, 4);
  assert.equal(profile.resources.storageQuotaBytes.value, null);
  assert.equal(profile.resources.storageQuotaBytes.confidence, "unknown");
  assert.equal(profile.network.online.value, true);
  assert.equal(profile.runtimeHealth.status.value, null);
});
