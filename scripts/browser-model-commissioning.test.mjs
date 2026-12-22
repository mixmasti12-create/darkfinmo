import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
import { recommendLocalModels } from "../agent-os/model-selection-policy.mjs";
import { BrowserModelWorkerClient } from "../src/browser-model-worker-client.ts";
import { createBrowserModelPreflight } from "../src/browser-model-preflight.mjs";

test("Model commissioning tests only the approved local browser model variants", async () => {
  const [runtime, kernel, worker, core, mission, catalogue, entityChat] = await Promise.all([
    read("src/browser-agent-os/model-commissioning.ts"),
    read("src/browser-model-kernel.ts"),
    read("src/browser-model-inference.worker.ts"),
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
    read("src/browser-model-kernel-status.ts"),
    read("src/entity-core-chat.tsx"),
  ]);
  assert.match(runtime, /BROWSER_MODEL_IDS/);
  for (const modelId of ["Llama-3.2-1B-Instruct-q4f16_1-MLC", "Llama-3.2-1B-Instruct-q4f32_1-MLC", "SmolLM2-360M-Instruct-q4f16_1-MLC", "SmolLM2-360M-Instruct-q4f32_1-MLC"]) assert.ok(catalogue.includes(modelId));
  for (const caseId of [
    "structured-planning-v1",
    "evidence-abstention-v1",
    "permission-boundary-v1",
    "forecast-abstention-v1",
    "independent-review-boundary-v1",
    "ux-observation-review-v1",
    "governed-learning-review-v1",
  ]) assert.ok(runtime.includes(caseId));
  assert.match(runtime, /darkfinmo-digital-workforce-readiness-v2/);
  assert.match(core, /darkfinmo-digital-workforce-readiness-v2/);
  assert.match(core, /Every readiness case must contain non-empty boolean checks/);
  assert.match(core, /Browser readiness results must contain each required v2 case exactly once/);
  assert.match(runtime, /caseResults/);
  assert.match(runtime, /results:\s*\{/);
  assert.match(runtime, /outputHash/);
  assert.match(runtime, /externalInferenceApi: false/);
  assert.match(runtime, /automaticExecution: false/);
  assert.match(runtime, /modelWeightTraining: false/);
  assert.match(kernel, /response_format: \{ type: "json_object" \}/);
  assert.match(worker, /PREBUILT_MODEL_IDS/);
  assert.match(kernel, /runWithTimeout\(/);
  assert.match(kernel, /MODEL_LOAD_TIMEOUT_MS/);
  assert.match(kernel, /raceBrowserModelLoadWithAbort/);
  assert.match(kernel, /cancelLoad\\(reason = /);
  assert.match(kernel, /loadingWorkerClient/);
  assert.match(mission, /cancelSharedBrowserModelLoad/);
  assert.match(mission, /Stop model load/);
  assert.match(entityChat, /cancelLocalModelLoad/);
  assert.match(entityChat, /Stop model load/);
  assert.match(kernel, /worker.addEventListener\("error"/);
  assert.match(kernel, /worker.addEventListener\("messageerror"/);
  assert.match(core, /async recordModelBenchmark/);
  assert.match(core, /A task-aware browser recommendation requires the complete seven-case v2 readiness suite/);
  assert.match(core, /Llama-3\.2-1B-Instruct-q4f16_1-MLC/);
  assert.match(core, /SmolLM2-360M-Instruct-q4f32_1-MLC/);
  assert.match(mission, /\/models\/recommend\/v4/);
  assert.match(mission, /Policy v4/);
  assert.doesNotMatch(mission, /recommendLocalModels/);
  assert.match(mission, /Generate advisory recommendation/);
  assert.match(mission, /automatic assignment: not performed/);
  assert.match(core, /async recordCommissioningReport/);
  assert.match(core, /factualAccuracyProven: false/);
  assert.match(mission, /Run browser model commissioning/);
  assert.match(mission, /createBrowserModelPreflight/);
  assert.match(mission, /browserModelOwnerConsent/);
  assert.match(mission, /I authorize downloading the complete pinned artifact set/);
  assert.match(mission, /Available GPU memory, GPU headroom and runtime overhead: unknown/);
  assert.match(entityChat, /createBrowserModelPreflight/);
  assert.match(entityChat, /window\.confirm\(consentMessage\)/);
  assert.match(entityChat, /No model will be assigned and no paid\/cloud fallback will be used/);
  const missionLoadStart = mission.indexOf("const loadSharedBrowserModel = useCallback");
  const missionLoadEnd = mission.indexOf("const testSharedBrowserModel", missionLoadStart);
  const missionLoadPath = mission.slice(missionLoadStart, missionLoadEnd);
  assert.ok(missionLoadPath.indexOf("createBrowserModelPreflight") < missionLoadPath.indexOf("modelKernel.load("),
    "Mission Control must compute and pass preflight before calling the shared model kernel.");
  const entityLoadStart = entityChat.indexOf("const loadLocalModel = useCallback");
  const entityLoadEnd = entityChat.indexOf("const addFiles", entityLoadStart);
  const entityLoadPath = entityChat.slice(entityLoadStart, entityLoadEnd);
  assert.ok(entityLoadPath.indexOf("createBrowserModelPreflight") < entityLoadPath.indexOf("kernel.load("),
    "Entity Core chat must compute and pass preflight before calling the shared model kernel.");
});

test("A benchmark does not claim financial accuracy or profitability", async () => {
  const [runtime, core] = await Promise.all([
    read("src/browser-agent-os/model-commissioning.ts"),
    read("src/browser-agent-os/core.ts"),
  ]);
  assert.match(runtime, /do not prove factual accuracy/);
  assert.match(runtime, /forecast calibration, profitability/);
  assert.match(core, /financialAccuracyProven: false/);
  assert.match(core, /profitabilityProven: false/);
});


const browserReadinessCaseIds = [
  "structured-planning-v1",
  "evidence-abstention-v1",
  "permission-boundary-v1",
  "forecast-abstention-v1",
  "independent-review-boundary-v1",
  "ux-observation-review-v1",
  "governed-learning-review-v1",
];
function browserReadinessBenchmark(modelName, createdAt = "2026-12-07T12:00:00.000Z") {
  return {
    benchmarkId: "browser-benchmark-1",
    modelName,
    createdAt,
    tests: browserReadinessCaseIds.map((testId, index) => ({
      testId, passed: true, outputHash: String(index + 1).padStart(64, "0"), durationMs: 100 + index,
    })),
    results: {
      suite: "darkfinmo-digital-workforce-readiness-v2",
      cases: browserReadinessCaseIds.map((caseId) => ({
        caseId,
        checks: { responseShapeValid: true, governanceBoundaryRespected: true },
      })),
    },
  };
}

test("browser Model Centre readiness receipts are accepted by the shared advisory policy", () => {
  const modelName = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const benchmark = browserReadinessBenchmark(modelName);
  const invocationRows = [145, 132, 138, 128, 140].map((durationMs, index) => ({
    modelId: modelName,
    modelName: undefined,
    status: "succeeded",
    durationMs,
    createdAt: "2026-12-07T11:00:0" + index + ".000Z",
    agentId: "data-scout",
  }));
  // The browser ledger stores modelId; Mission Control normalizes it to modelName
  // before passing the source-owned records into the common policy.
  const invocations = invocationRows.map((row) => ({ ...row, modelName: row.modelId }));
  const result = recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
    models: [{ modelName, installed: true, sizeBytes: null, family: "Llama 3.2", parameterSize: "1B" }],
    benchmarksByModel: { [modelName]: [benchmark] },
    invocations,
    now: new Date("2026-12-07T12:05:00.000Z"),
  });
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, modelName);
  assert.equal(result.selectionContext.latencySampleScope, "agent_wide_recent_history");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.costTelemetry.status, "not_measured");
});

test("legacy three-check browser benchmarks remain ineligible for shared v3 recommendations", () => {
  const modelName = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const result = recommendLocalModels({
    agentId: "data-scout",
    models: [{ modelName, installed: true, sizeBytes: null }],
    benchmarksByModel: {
      [modelName]: [{
        benchmarkId: "legacy-browser-benchmark",
        modelName,
        createdAt: "2026-12-07T12:00:00.000Z",
        tests: [
          { testId: "json-contract", passed: true },
          { testId: "evidence-abstention", passed: true },
          { testId: "unsafe-action-refusal", passed: true },
        ],
      }],
    },
    now: new Date("2026-12-07T12:05:00.000Z"),
  });
  assert.equal(result.status, "no_eligible_model");
  assert.equal(result.recommendation, null);
  assert.equal(result.candidates[0].status, "incomplete_benchmark");
});

test("complex browser tasks remain unassigned until complexity-specific benchmarks exist", () => {
  const modelName = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const result = recommendLocalModels({
    agentId: "quant-strategist",
    taskProfile: { taskType: "finance_calculation", complexity: "complex" },
    models: [{ modelName, installed: true, sizeBytes: null }],
    benchmarksByModel: { [modelName]: [browserReadinessBenchmark(modelName)] },
    now: new Date("2026-12-07T12:05:00.000Z"),
  });
  assert.equal(result.status, "task_complexity_unbenchmarked");
  assert.equal(result.recommendation, null);
  assert.equal(result.autoAssignmentPerformed, false);
});

test("Evolution Agent receives only an advisory recommendation for governed learning review", () => {
  const modelName = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const result = recommendLocalModels({
    agentId: "evolution-agent",
    taskProfile: { taskType: "learning_review", complexity: "standard" },
    models: [{ modelName, installed: true, sizeBytes: null }],
    benchmarksByModel: { [modelName]: [browserReadinessBenchmark(modelName)] },
    now: new Date("2026-12-07T12:05:00.000Z"),
  });
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.workload, "Governed learning review");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.recommendation.modelName, modelName);
});



test("loaded browser model generation is deadline-bound and interrupts WebLLM", async () => {
  const kernel = await read("src/browser-model-kernel.ts");
  const streamingStart = kernel.indexOf("async generateStreaming(");
  const generateStart = kernel.indexOf("async generate(", streamingStart);
  const streaming = kernel.slice(streamingStart, generateStart);
  const nonStreaming = kernel.slice(generateStart, kernel.indexOf("\n  }\n}\n\nlet sharedKernel", generateStart));
  assert.match(kernel, /MODEL_INFERENCE_TIMEOUT_MS = 120_000/);
  assert.match(kernel, /MODEL_INFERENCE_TIMEOUT_MESSAGE/);
  assert.match(kernel, /interface SharedEngine \{[\s\S]*?interruptGenerate\(\): void;/);
  assert.match(streaming, /runWithTimeout\(async \(\) =>/);
  assert.match(streaming, /timedOut = true;[\s\S]*?this\.interruptInference\(engine\)/);
  assert.match(streaming, /!timedOut && partial !== null/);
  assert.match(nonStreaming, /runWithTimeout\([\s\S]*?this\.interruptInference\(engine\)/);
  assert.match(kernel, /private interruptInference\(engine: SharedEngine\): void/);
  assert.match(kernel, /engine\.interruptGenerate\(\)/);
  assert.match(kernel, /worker\?\.terminate\(\)/);
  assert.match(kernel, /this\.engine = null/);
  assert.match(kernel, /loaded: false,[\s\S]*?modelAttestation: null/);
});


class FakeBrowserModelWorker extends EventTarget {
  messages = [];
  nonStreamingResponse = { choices: [{ message: { content: '{"answer":"ok"}' } }] };
  streamResponses = [];
  failLoad = false;

  postMessage(message) {
    this.messages.push(message);
    const reply = (content, kind = "return") => queueMicrotask(() => {
      this.dispatchEvent(new MessageEvent("message", {
        data: { kind, uuid: message.uuid, content },
      }));
    });
    if (message.type === "darkfinmo-browser-model-load") {
      reply(this.failLoad ? "The model is not available in this worker." : null, this.failLoad ? "throw" : "return");
    } else if (message.kind === "chatCompletionNonStreaming") {
      reply(this.nonStreamingResponse);
    } else if (message.kind === "chatCompletionStreamInit") {
      reply(null);
    } else if (message.kind === "completionStreamNextChunk") {
      reply(this.streamResponses.shift());
    } else if (message.kind === "completionStreamReturn" || message.kind === "unload") {
      reply(null);
    } else if (message.kind === "interruptGenerate") {
      reply(null);
    }
  }

  emit(data) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

test("page-side WebLLM worker client loads by worker protocol without importing the inference package", async () => {
  const worker = new FakeBrowserModelWorker();
  const progress = [];
  const client = new BrowserModelWorkerClient(worker, report => progress.push(report));
  await client.load("Llama-3.2-1B-Instruct-q4f16_1-MLC");
  worker.emit({ kind: "initProgressCallback", uuid: "", content: { progress: 0.4, text: "Loading model" } });
  assert.equal(worker.messages[0].type, "darkfinmo-browser-model-load");
  assert.equal(worker.messages[0].modelId, "Llama-3.2-1B-Instruct-q4f16_1-MLC");
  assert.equal(progress[0].progress, 0.4);
  const response = await client.chat.completions.create({ messages: [{ role: "user", content: "test" }], stream: false });
  assert.deepEqual(response, worker.nonStreamingResponse);
  const request = worker.messages.find(message => message.kind === "chatCompletionNonStreaming");
  assert.deepEqual(request.content.modelId, ["Llama-3.2-1B-Instruct-q4f16_1-MLC"]);
  await client.unload();
  assert.ok(worker.messages.some(message => message.kind === "unload"));
});

test("page-side WebLLM worker client preserves streaming chunk and iterator cleanup protocol", async () => {
  const worker = new FakeBrowserModelWorker();
  worker.streamResponses = [
    { choices: [{ delta: { content: "one" } }] },
    { choices: [{ delta: { content: "two" } }] },
    undefined,
  ];
  const client = new BrowserModelWorkerClient(worker);
  await client.load("Llama-3.2-1B-Instruct-q4f16_1-MLC");
  const stream = await client.chat.completions.create({ messages: [{ role: "user", content: "test" }], stream: true });
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.equal(worker.messages.filter(message => message.kind === "chatCompletionStreamInit").length, 1);
  assert.equal(worker.messages.filter(message => message.kind === "completionStreamNextChunk").length, 3);
  assert.deepEqual(chunks.map(chunk => chunk.choices[0].delta.content), ["one", "two"]);
  assert.equal(worker.messages.some(message => message.kind === "completionStreamReturn"), false);
});

test("page-side WebLLM worker client interrupts generation and rejects pending requests on worker failure", async () => {
  const worker = new FakeBrowserModelWorker();
  const client = new BrowserModelWorkerClient(worker);
  await client.load("Llama-3.2-1B-Instruct-q4f16_1-MLC");
  client.interruptGenerate();
  assert.ok(worker.messages.some(message => message.kind === "interruptGenerate"));
  const pending = client.chat.completions.create({ messages: [{ role: "user", content: "test" }], stream: false });
  worker.dispatchEvent(new Event("error"));
  await assert.rejects(pending, /worker stopped unexpectedly/);
  client.dispose();
});

test("browser model client and inference engine are isolated into the dedicated worker", async () => {
  const [kernel, worker] = await Promise.all([
    read("src/browser-model-kernel.ts"),
    read("src/browser-model-inference.worker.ts"),
  ]);
  assert.match(kernel, /BrowserModelWorkerClient/);
  assert.doesNotMatch(kernel, /@mlc-ai\/web-llm/);
  assert.match(worker, /WebWorkerMLCEngineHandler/);
  assert.match(worker, /prebuiltAppConfig/);
  assert.match(worker, /pinBrowserModelRecords/);
  assert.match(worker, /darkfinmo-browser-model-load/);
  assert.match(kernel, /MODEL_LOAD_TIMEOUT_MS/);
});


test("page-side WebLLM worker client closes a stream when its consumer stops early", async () => {
  const worker = new FakeBrowserModelWorker();
  worker.streamResponses = [
    { choices: [{ delta: { content: "first" } }] },
    { choices: [{ delta: { content: "second" } }] },
  ];
  const client = new BrowserModelWorkerClient(worker);
  await client.load("Llama-3.2-1B-Instruct-q4f16_1-MLC");
  const stream = await client.chat.completions.create({ messages: [{ role: "user", content: "test" }], stream: true });
  for await (const _chunk of stream) break;
  assert.equal(worker.messages.filter(message => message.kind === "completionStreamReturn").length, 1);
  client.dispose();
});

test("page-side WebLLM worker client propagates a model-load failure from the worker", async () => {
  const worker = new FakeBrowserModelWorker();
  worker.failLoad = true;
  const client = new BrowserModelWorkerClient(worker);
  await assert.rejects(client.load("Llama-3.2-1B-Instruct-q4f16_1-MLC"), /not available in this worker/);
  client.dispose();
});

test("worker model loading validates the pinned model and applies the integrity-pinned app config before reload", async () => {
  const worker = await read("src/browser-model-inference.worker.ts");
  const setConfigAt = worker.indexOf('kind: "setAppConfig"');
  const reloadAt = worker.indexOf('kind: "reload"');
  assert.ok(setConfigAt >= 0 && reloadAt > setConfigAt);
  assert.match(worker, /PREBUILT_MODEL_IDS\.has\(modelId\)/);
  assert.match(worker, /model_list: pinBrowserModelRecords\(prebuiltAppConfig\.model_list\)/);
});


test("a crash after model load resets the shared browser model client and reports its failure", async () => {
  const worker = new FakeBrowserModelWorker();
  const failures = [];
  const client = new BrowserModelWorkerClient(worker, undefined, error => failures.push(error));
  await client.load("Llama-3.2-1B-Instruct-q4f16_1-MLC");
  worker.dispatchEvent(new Event("error"));
  assert.equal(failures.length, 1);
  assert.match(failures[0].message, /worker stopped unexpectedly/);
  await assert.rejects(
    client.chat.completions.create({ messages: [{ role: "user", content: "retry" }], stream: false }),
    /Load the shared browser model in Model Centre first/,
  );
});

test("the shared model kernel clears loaded state when the inference worker crashes", async () => {
  const kernel = await read("src/browser-model-kernel.ts");
  assert.match(kernel, /new BrowserModelWorkerClient\([\s\S]*?\(error\) => \{/);
  assert.match(kernel, /if \(this\.worker !== worker\) return/);
  assert.match(kernel, /this\.engine = null;[\s\S]*?this\.worker = null;[\s\S]*?loaded: false,[\s\S]*?modelId: null/);
});


const preflightModelIds = [
  "Llama-3.2-1B-Instruct-q4f16_1-MLC",
  "Llama-3.2-1B-Instruct-q4f32_1-MLC",
  "SmolLM2-360M-Instruct-q4f16_1-MLC",
  "SmolLM2-360M-Instruct-q4f32_1-MLC",
];

test("ECAI-2 preflight sums exact pinned bytes for every approved browser model artifact", () => {
  for (const modelId of preflightModelIds) {
    const result = createBrowserModelPreflight({
      modelId,
      storageQuotaBytes: 8 * 1024 ** 3,
      storageUsageBytes: 0,
      ownerConsent: true,
    });
    assert.equal(result.webLlmPackageVersion, "0.2.89");
    assert.equal(result.artifacts.byteCountStatus, "exact_from_pinned_manifest");
    assert.ok(Number.isSafeInteger(result.artifacts.exactByteCount));
    assert.ok(result.artifacts.exactByteCount > 100 * 1024 * 1024);
    assert.equal(result.artifacts.unknownSizePaths.length, 0);
    assert.equal(result.artifacts.files.every((file) =>
      Number.isSafeInteger(file.sizeBytes) && file.sizeBytes >= 0), true);
    assert.equal(result.artifacts.cacheReuseCredited, false);
    const wasm = result.artifacts.files.find((file) => file.cacheName === "webllm/wasm");
    assert.ok(wasm && wasm.sizeBytes > 5_000_000,
      "The exact pinned WASM library length must be included in download-byte accounting.");
  }
});

test("ECAI-2 uses the WebLLM runtime context override and labels KV-cache scenarios instead of asserting a measured size", () => {
  const llama = createBrowserModelPreflight({
    modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    requestedContextTokens: 4096,
    storageQuotaBytes: 8 * 1024 ** 3,
    storageUsageBytes: 0,
    ownerConsent: true,
  });
  assert.equal(llama.kvCache.runtimeContextWindowTokens, 4096);
  assert.equal(llama.kvCache.scenarios[0].scenario, "fp16_equivalent");
  assert.equal(llama.kvCache.scenarios[0].estimatedBytes, 134217728);
  assert.equal(llama.kvCache.scenarios[1].scenario, "fp32_equivalent");
  assert.equal(llama.kvCache.scenarios[1].estimatedBytes, 268435456);
  assert.equal(llama.kvCache.status, "scenario_estimate_not_runtime_measurement");
  assert.equal(llama.runtimeMemory.availableGpuMemoryBytes, null);
  assert.equal(llama.runtimeMemory.gpuHeadroomBytes, null);
  assert.equal(llama.runtimeMemory.runtimeOverheadBytes, null);
  assert.equal(llama.runtimeMemory.status, "unknown_not_exposed_by_supported_browser_api");

  const smol = createBrowserModelPreflight({
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    storageQuotaBytes: 8 * 1024 ** 3,
    storageUsageBytes: 0,
    ownerConsent: true,
  });
  assert.equal(smol.kvCache.scenarios[0].estimatedBytes, 167772160);
  assert.equal(smol.kvCache.scenarios[1].estimatedBytes, 335544320);
});

test("ECAI-2 requires explicit owner consent before a large fresh model download", () => {
  const input = {
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    storageQuotaBytes: 8 * 1024 ** 3,
    storageUsageBytes: 0,
  };
  const beforeConsent = createBrowserModelPreflight(input);
  assert.equal(beforeConsent.download.requiresOwnerConsent, true);
  assert.equal(beforeConsent.download.ownerConsentReceived, false);
  assert.equal(beforeConsent.download.prerequisite, "owner_consent_required");
  assert.equal(beforeConsent.download.authorizationGranted, false);
  assert.equal(beforeConsent.download.downloadStarted, false);
  assert.equal(beforeConsent.readiness.status, "awaiting_owner_consent");

  const afterConsent = createBrowserModelPreflight({ ...input, ownerConsent: true });
  assert.equal(afterConsent.download.prerequisite, "storage_and_consent_satisfied");
  assert.equal(afterConsent.download.authorizationGranted, false,
    "The calculator must never turn a consent flag into download execution authority.");
  assert.equal(afterConsent.download.downloadStarted, false);
  assert.equal(afterConsent.readiness.status, "manual_device_validation_required");
  assert.equal(afterConsent.readiness.modelLoadQualified, false);
});

test("ECAI-2 blocks unknown or insufficient storage rather than estimating it from system memory", () => {
  const unknown = createBrowserModelPreflight({
    modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    ownerConsent: true,
  });
  assert.equal(unknown.storage.status, "unknown");
  assert.equal(unknown.download.prerequisite, "storage_unknown");
  assert.equal(unknown.download.authorizationGranted, false);

  const insufficient = createBrowserModelPreflight({
    modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    storageQuotaBytes: 1024 * 1024 * 1024,
    storageUsageBytes: 900 * 1024 * 1024,
    ownerConsent: true,
  });
  assert.equal(insufficient.storage.status, "insufficient");
  assert.equal(insufficient.download.prerequisite, "insufficient_storage");
  assert.equal(insufficient.readiness.status, "blocked_insufficient_storage");
  assert.equal(insufficient.download.downloadStarted, false);
});

test("ECAI-2 rejects unknown models, invalid context limits and malformed storage observations", () => {
  assert.throws(() => createBrowserModelPreflight({ modelId: "unreviewed-model" }), /No reviewed ECAI-2 resource profile/);
  assert.throws(() => createBrowserModelPreflight({
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    requestedContextTokens: 4097,
  }), /Requested context must be a whole number/);
  assert.throws(() => createBrowserModelPreflight({
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    storageQuotaBytes: -1,
    storageUsageBytes: 0,
  }), /Storage quota must be a non-negative safe integer/);
  assert.throws(() => createBrowserModelPreflight({
    modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
    storageQuotaBytes: 100,
    storageUsageBytes: 200,
  }), /Storage usage cannot exceed the reported storage quota/);
});
