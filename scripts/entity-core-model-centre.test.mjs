import test from "node:test";
import assert from "node:assert/strict";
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
  const centre = createEntityCoreModelCentre({
    providers: [companion, browserProvider()],
    defaultProviderId: BROWSER_WEBLLM_PROVIDER_ID,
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
