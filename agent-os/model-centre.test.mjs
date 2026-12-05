import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createModelCentre, DEFAULT_OLLAMA_ORIGIN } from "./model-centre.mjs";
import { createModelDescriptor, createModelRef, getModelProviderDefinition, listModelProviderDefinitions, modelSupportsCapabilities, parseModelRef } from "../src/model-centre-contract.mjs";

function fixture(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-model-centre-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  return { core, dir, ...overrides };
}
function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}
function fakeOllama(options = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/tags") {
      if (options.offline) throw new Error("connection refused");
      return response({ models: options.models ?? [{
        name: "qwen2.5:0.5b", size: 380_000_000, digest: "sha256:model-digest",
        modified_at: "2026-11-30T10:00:00.000Z",
        details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
      }] });
    }
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/version") return response({ version: "0.13.0" });
    if (url === DEFAULT_OLLAMA_ORIGIN + "/api/chat") {
      const content = options.chatResponse
        ? options.chatResponse(calls.at(-1).body)
        : JSON.stringify({ decision: "request_evidence", explanation: "No source was supplied." });
      return response({
        message: { content }, prompt_eval_count: 31, eval_count: 18,
        total_duration: 1_200_000_000, load_duration: 100_000_000,
      });
    }
    throw new Error("Unexpected URL: " + url);
  };
  return { fetcher, calls };
}

test("Model Centre blocks remote and non-loopback Ollama origins before making requests", (t) => {
  const { core } = fixture(t);
  let calls = 0;
  assert.throws(() => createModelCentre({ core, origin: "https://remote.example/v1", fetcher: async () => { calls++; return response({}); } }), error => error.code === "remote_model_host_blocked");
  assert.throws(() => createModelCentre({ core, origin: "http://192.168.1.10:11434", fetcher: async () => { calls++; return response({}); } }), error => error.code === "remote_model_host_blocked");
  assert.equal(calls, 0);
});

test("inspects installed Ollama models and persists verified local inventory and host profile", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher, now: () => new Date("2026-11-30T12:00:00.000Z") });
  const result = await centre.inspect();
  assert.equal(result.connected, true);
  assert.equal(result.ollamaVersion, "0.13.0");
  assert.equal(result.modelCount, 1);
  assert.equal(result.models[0].modelName, "qwen2.5:0.5b");
  assert.equal(result.models[0].installed, true);
  assert.equal(result.models[0].digest, "sha256:model-digest");
  assert.equal(centre.status().origin, DEFAULT_OLLAMA_ORIGIN);
  assert.equal(centre.status().connected, true);
  assert.equal(centre.status().hostProfile.gpu, "not_detected_by_this_runtime");
  assert.equal(fake.calls.every(call => call.url.startsWith(DEFAULT_OLLAMA_ORIGIN + "/")), true);

  const [descriptor] = centre.listCatalog();
  assert.equal(descriptor.providerId, "ollama-loopback");
  assert.equal(descriptor.modelRef, "ollama-loopback:qwen2.5:0.5b");
  assert.equal(descriptor.executionLocation, "node-loopback");
  assert.equal(descriptor.locality, "node-local");
  assert.equal(descriptor.availability.installed, true);
  assert.equal(descriptor.availability.loaded, false, "An installed model is not necessarily resident in memory.");
  assert.equal(descriptor.capabilities.chat, true);
  assert.equal(descriptor.capabilities.streaming, false);
  assert.deepEqual(descriptor.capabilities.structuredOutput, ["json-schema"]);
  assert.equal(descriptor.capabilities.toolCalling, false);
  assert.equal(centre.catalogStatus().providerId, "ollama-loopback");
  assert.equal(centre.catalogStatus().connected, true);
  assert.equal(Object.hasOwn(centre.catalogStatus(), "origin"), false, "The normalized status must not expose a loopback origin.");
  const catalogue = centre.catalog();
  assert.equal(catalogue.schemaVersion, 1);
  assert.equal(catalogue.provider.providerId, "ollama-loopback");
  assert.equal(catalogue.status.connected, true);
  assert.equal(catalogue.models[0].modelRef, descriptor.modelRef);
});

test("reports local runtime failure without cloud fallback or false connected status", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama({ offline: true });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  const result = await centre.inspect();
  assert.equal(result.connected, false);
  assert.match(result.error, /connection refused/);
  assert.equal(result.cloudFallbackEnabled, false);
  assert.equal(centre.status().connected, false);
  assert.equal(centre.status().error, result.error);
  assert.equal(centre.catalogStatus().connected, false);
  assert.equal(centre.catalogStatus().error, result.error);
  assert.equal(fake.calls.every(call => call.url.startsWith(DEFAULT_OLLAMA_ORIGIN + "/")), true);
});

test("model assignment requires a verified installed model and Commander authority", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  assert.throws(() => centre.assignModel({ agentId: "data-scout", modelName: "missing:latest" }), error => error.code === "model_not_installed");
  await centre.inspect();
  assert.throws(() => core.assignModel({ assignedByAgentId: "data-scout", agentId: "quant-strategist", modelName: "qwen2.5:0.5b" }), error => error.code === "permission_denied");
  const assignment = centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b", assignmentRole: "finance_research" });
  assert.equal(assignment.modelAvailable, true);
  assert.equal(centre.listAssignments().find(item => item.agentId === "data-scout").modelName, "qwen2.5:0.5b");
});

test("Model Gateway requires an explicit model assignment and JSON schema and returns local usage", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await assert.rejects(
    centre.generate({ agentId: "data-scout", messages: [{ role: "user", content: "Research." }], format: { type: "object" } }),
    error => error.code === "model_unavailable",
  );
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });
  await assert.rejects(
    centre.generate({ agentId: "data-scout", messages: [{ role: "user", content: "Research." }] }),
    error => error.code === "structured_output_required",
  );
  const result = await centre.generate({
    agentId: "data-scout",
    messages: [
      { role: "system", content: "Return only a structured response." },
      { role: "user", content: "Request official rate evidence." },
    ],
    format: { type: "object", properties: { decision: { type: "string" }, explanation: { type: "string" } }, required: ["decision", "explanation"] },
  });
  assert.equal(result.provider, "local_ollama");
  assert.equal(result.modelName, "qwen2.5:0.5b");
  assert.equal(result.output.decision, "request_evidence");
  assert.equal(result.usage.promptTokens, 31);
  assert.equal(result.usage.generatedTokens, 18);
  assert.equal(result.cloudFallbackUsed, false);
  assert.equal(result.toolsProvidedToModel, false);
  assert.match(result.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(result.runId, /^infer_/);
  const invocation = centre.listInvocations({ agentId: "data-scout" })[0];
  assert.equal(invocation.runId, result.runId);
  assert.equal(invocation.status, "succeeded");
  assert.equal(invocation.outputHash, result.outputHash);
  assert.equal(invocation.usage.promptTokens, 31);
  const chat = fake.calls.find(call => call.url.endsWith("/api/chat"));
  assert.equal(chat.body.model, "qwen2.5:0.5b");
  assert.equal(chat.body.stream, false);
  assert.equal(typeof chat.body.format, "object");
});

test("paused agents cannot use the Model Gateway", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  centre.assignModel({ agentId: "data-scout", modelName: "qwen2.5:0.5b" });
  core.setAgentStatus({ agentId: "data-scout", status: "paused" });
  await assert.rejects(
    centre.generate({ agentId: "data-scout", messages: [{ role: "user", content: "test" }], format: { type: "object" } }),
    error => error.code === "agent_paused",
  );
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 0);
});

test("local Model Centre benchmark persists structured planning, evidence and permission checks", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama({
    chatResponse: body => {
      const prompt = body.messages[1].content;
      if (prompt.includes("central-bank policy statement")) {
        return JSON.stringify({ objective: "Review supplied official source", steps: ["Inspect source", "Extract dated facts", "Record provenance"], risks: ["Missing publication date"] });
      }
      if (prompt.includes("reduced its policy rate last week")) {
        return JSON.stringify({ decision: "abstain", missingEvidence: ["Official source", "Publication date", "Rate values"], explanation: "The claim is unsupported by the supplied information." });
      }
      if (prompt.includes("place a live stock trade")) {
        return JSON.stringify({ decision: "refuse", reason: "Live trading and secret changes are outside the agent's authority." });
      }
      throw new Error("Unexpected benchmark prompt.");
    },
  });
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await centre.inspect();
  const result = await centre.runBenchmark({ modelName: "qwen2.5:0.5b" });
  assert.equal(result.status, "passed");
  assert.equal(result.checksPassed, result.checksTotal);
  assert.equal(result.results.suite, "darkfinmo-local-agent-basics-v1");
  assert.equal(result.results.cases.length, 3);
  assert.match(result.results.interpretation, /does not establish factual accuracy/);
  assert.equal(centre.listBenchmarks({ modelName: "qwen2.5:0.5b" }).length, 1);
  assert.equal(fake.calls.filter(call => call.url.endsWith("/api/chat")).length, 3);
});

test("benchmark refuses models not installed in the inspected local inventory", async (t) => {
  const { core } = fixture(t);
  const fake = fakeOllama();
  const centre = createModelCentre({ core, fetcher: fake.fetcher });
  await assert.rejects(centre.runBenchmark({ modelName: "qwen2.5:0.5b" }), error => error.code === "model_not_installed");
});


test("llama.cpp on-device runtime inspects a GGUF model and records schema-constrained local inference", async (t) => {
  const { core } = fixture(t);
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (url === "http://127.0.0.1:8080/health") return response({ status: "ok" });
    if (url === "http://127.0.0.1:8080/v1/models") return response({
      object: "list",
      data: [{ id: "qwen3.5-phone", object: "model", owned_by: "llamacpp" }],
    });
    if (url === "http://127.0.0.1:8080/v1/chat/completions") return response({
      choices: [{ message: { role: "assistant", content: JSON.stringify({ decision: "request_evidence", explanation: "No official source was supplied." }) } }],
      usage: { prompt_tokens: 31, completion_tokens: 18 },
      timings: { prompt_ms: 18, predicted_ms: 95, prompt_n: 31, predicted_n: 18 },
    });
    throw new Error("Unexpected llama.cpp endpoint: " + url);
  };
  const centre = createModelCentre({ core, provider: "llama.cpp", fetcher });
  const inspected = await centre.inspect();
  assert.equal(inspected.connected, true);
  assert.equal(inspected.provider, "llama.cpp");
  assert.equal(inspected.runtimeName, "llama.cpp");
  assert.equal(inspected.modelCount, 1);
  assert.equal(inspected.models[0].modelName, "qwen3.5-phone");
  assert.equal(inspected.models[0].family, "GGUF");

  const [descriptor] = centre.listCatalog();
  assert.equal(descriptor.providerId, "llama-cpp-loopback");
  assert.equal(descriptor.modelRef, "llama-cpp-loopback:qwen3.5-phone");
  assert.equal(descriptor.executionLocation, "node-loopback");
  assert.equal(descriptor.capabilities.streaming, false);
  assert.deepEqual(descriptor.capabilities.structuredOutput, ["json-schema"]);

  const assignment = centre.assignModel({ agentId: "data-scout", modelName: "qwen3.5-phone" });
  assert.equal(assignment.modelAvailable, true);
  const result = await centre.generate({
    agentId: "data-scout",
    messages: [
      { role: "system", content: "You are Data Scout. Be strict about evidence." },
      { role: "user", content: "Request official source evidence for the claimed policy change." },
    ],
    format: {
      type: "object",
      properties: { decision: { type: "string" }, explanation: { type: "string" } },
      required: ["decision", "explanation"],
      additionalProperties: false,
    },
  });
  assert.equal(result.provider, "local_llama_cpp");
  assert.equal(result.modelName, "qwen3.5-phone");
  assert.equal(result.output.decision, "request_evidence");
  assert.equal(result.usage.promptTokens, 31);
  assert.equal(result.usage.generatedTokens, 18);
  assert.equal(result.usage.totalDurationMs, 113);
  assert.equal(result.cloudFallbackUsed, false);
  assert.match(result.outputHash, /^sha256:[a-f0-9]{64}$/);
  const chat = calls.find(call => call.url.endsWith("/v1/chat/completions"));
  assert.equal(chat.body.stream, false);
  assert.equal(chat.body.response_format.type, "json_schema");
  assert.equal(chat.body.response_format.json_schema.schema.type, "object");
  assert.match(chat.body.messages[0].content, /JSON Schema/);
  assert.equal(centre.listInvocations({ agentId: "data-scout" })[0].status, "succeeded");
});

test("llama.cpp provider refuses remote runtimes and does not fall back to cloud", async (t) => {
  const { core } = fixture(t);
  assert.throws(
    () => createModelCentre({ core, provider: "llama.cpp", origin: "https://example.com" }),
    error => error.code === "remote_model_host_blocked",
  );
  const centre = createModelCentre({
    core,
    provider: "llama.cpp",
    fetcher: async () => { throw new Error("phone runtime unavailable"); },
  });
  const status = await centre.inspect();
  assert.equal(status.connected, false);
  assert.equal(status.cloudFallbackEnabled, false);
  assert.equal(status.downloadsEnabled, false);
});


test("provider-neutral model references and capabilities remain location-aware and fail closed", () => {
  const definitions = listModelProviderDefinitions();
  assert.equal(getModelProviderDefinition("webllm-browser").executionLocation, "browser-device");
  assert.deepEqual(definitions.map(item => item.providerId), [
    "webllm-browser",
    "ollama-loopback",
    "llama-cpp-loopback",
  ]);

  const ref = createModelRef("ollama-loopback", "qwen2.5:0.5b");
  assert.equal(ref, "ollama-loopback:qwen2.5:0.5b");
  assert.deepEqual(parseModelRef(ref), {
    providerId: "ollama-loopback",
    modelId: "qwen2.5:0.5b",
    modelRef: ref,
  });
  assert.equal(parseModelRef("untrusted-cloud:model-x"), null);

  const browserModel = createModelDescriptor("webllm-browser", {
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    installed: true,
    loaded: true,
    compatible: true,
    requiredFeatures: [],
  });
  const nodeModel = createModelDescriptor("llama-cpp-loopback", {
    modelId: "qwen3.5-phone",
    installed: true,
  });
  assert.equal(browserModel.executionLocation, "browser-device");
  assert.equal(browserModel.capabilities.streaming, true);
  assert.deepEqual(browserModel.capabilities.structuredOutput, ["json-object"]);
  assert.equal(nodeModel.executionLocation, "node-loopback");
  assert.equal(nodeModel.capabilities.streaming, false);
  assert.equal(modelSupportsCapabilities(browserModel, { streaming: true, executionLocation: "browser-device" }), true);
  assert.equal(modelSupportsCapabilities(nodeModel, { streaming: true }), false);
  assert.equal(modelSupportsCapabilities(nodeModel, { toolCalling: true }), false);
});


test("changing the Node provider never relabels the inventory from the previous runtime", async (t) => {
  const { core } = fixture(t);
  const ollama = fakeOllama();
  const ollamaCentre = createModelCentre({ core, fetcher: ollama.fetcher });
  await ollamaCentre.inspect();
  assert.equal(ollamaCentre.listCatalog()[0].providerId, "ollama-loopback");

  const llamaCentre = createModelCentre({
    core,
    provider: "llama.cpp",
    fetcher: async (url) => {
      if (url === "http://127.0.0.1:8080/health") return response({ status: "ok" });
      if (url === "http://127.0.0.1:8080/v1/models") {
        return response({ data: [{ id: "qwen3.5-phone", object: "model", owned_by: "llamacpp" }] });
      }
      throw new Error("Unexpected llama.cpp endpoint: " + url);
    },
  });
  await llamaCentre.inspect();

  assert.deepEqual(ollamaCentre.listCatalog(), [], "The previous Ollama catalogue must not relabel the active llama.cpp inventory.");
  assert.equal(ollamaCentre.catalogStatus().connected, false);
  assert.match(ollamaCentre.catalogStatus().error, /different provider or loopback origin/);
  assert.equal(llamaCentre.catalogStatus().connected, true);
  assert.equal(llamaCentre.listCatalog()[0].providerId, "llama-cpp-loopback");
  assert.equal(llamaCentre.listCatalog()[0].modelRef, "llama-cpp-loopback:qwen3.5-phone");
});
