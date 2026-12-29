import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BrowserInferenceClient, probeBrowserModelConfigInPage, probeBrowserModelShardInPage, proposeGoalsWithBrowserModel, proposeHypothesesWithBrowserModel, summarizePublicResearchWithBrowserModel, selectBrowserModelId, isBrowserModelWithinDeviceRecommendation, DEFAULT_BROWSER_MODEL_ID, COMPATIBLE_BROWSER_MODEL_ID } from "../src/browser-local-runtime.ts";
import { getBrowserModelArtifactPin } from "../src/browser-model-artifact-manifest.ts";

function fakeClient(content) {
  let request;
  return {
    async generate(messages, options) {
      request = { messages, options };
      return { content, promptTokens: 22, generatedTokens: 12, inferenceTimeMs: 350 };
    },
    get request() { return request; },
  };
}

test("browser model diagnostics probe the exact immutable revision used by the inference worker", async () => {
  const originalFetch = globalThis.fetch;
  const pin = getBrowserModelArtifactPin(DEFAULT_BROWSER_MODEL_ID);
  assert.ok(pin, "the default model must have a reviewed immutable artifact pin");
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/mlc-chat-config.json")) {
      return {
        ok: true,
        status: 200,
        url,
        headers: new Headers({ "content-type": "application/json" }),
        arrayBuffer: async () => new TextEncoder().encode("{}").buffer,
      };
    }
    return {
      ok: true,
      status: 206,
      url,
      headers: new Headers({
        "content-type": "application/octet-stream",
        "content-range": "bytes 0-0/131334144",
        "content-length": "1",
      }),
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
  try {
    const config = await probeBrowserModelConfigInPage(DEFAULT_BROWSER_MODEL_ID);
    const shard = await probeBrowserModelShardInPage(DEFAULT_BROWSER_MODEL_ID);
    assert.equal(config.ok, true);
    assert.equal(shard.ok, true);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, pin.modelUrl + "/mlc-chat-config.json");
    assert.equal(requests[1].url, pin.modelUrl + "/params_shard_0.bin");
    assert.match(requests[0].url, new RegExp("/resolve/" + pin.modelRevision + "/"));
    assert.match(requests[1].url, new RegExp("/resolve/" + pin.modelRevision + "/"));
    assert.doesNotMatch(requests[0].url, /\/resolve\/main\//);
    assert.doesNotMatch(requests[1].url, /\/resolve\/main\//);
    assert.equal(requests[1].init.headers.Range, "bytes=0-0",
      "the shard diagnostic must continue to request only a one-byte range");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Finance & News browser runtime uses Data Scout → source Risk → Quant → Quant-output Risk → Commander", async () => {
  const [chat, plannerSource, dispatchSource] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-planner.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);
  const { planEntityCoreRequest } = await import("../src/entity-core-planner.mjs");
  const tickerPlan = planEntityCoreRequest({ query: "SBC" });
  assert.equal(tickerPlan.domain, "finance-news");
  assert.equal(tickerPlan.shouldResearch, true);
  assert.equal(tickerPlan.capabilityId, "finance-news.direct-research");
  assert.ok(plannerSource.includes('const tickerOnly = q => /^[A-Z][A-Z0-9.^-]{1,11}$/.test(q.trim()) && !TICKER_STOP_WORDS.has(q.trim());'));
  assert.ok(plannerSource.includes("const hasTickerToken = q => tickerOnly(q) ||"));
  assert.ok(plannerSource.includes("const financeLookup = q => hasTickerToken(q) ||"));
  assert.ok(chat.includes("const executionPlan = planEntityCoreRequest({"));
  assert.ok(chat.includes("const shouldResearch = executionPlan.shouldResearch;"));
  assert.ok(dispatchSource.includes("isEntityCoreInstrumentResearchRequest"));
  assert.ok(chat.includes("return isEntityCoreInstrumentResearchRequest(query);"));

  const dataScoutStart = chat.indexOf("const executeFinanceNewsDataScoutCapability = async");
  const quantStart = chat.indexOf("const executeFinanceNewsQuantCapability = async");
  const sourceRiskStart = chat.indexOf("const executeFinanceNewsRiskAuditCapability = async");
  const quantRiskStart = chat.indexOf("const executeFinanceNewsQuantRiskAuditCapability = async");
  const commanderStart = chat.indexOf("const executeFinanceNewsSynthesisCapability = async");
  const pipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  assert.ok(dataScoutStart >= 0 && quantStart > dataScoutStart && sourceRiskStart > quantStart
    && quantRiskStart > sourceRiskStart && commanderStart > quantRiskStart && pipelineStart > commanderStart,
  "Finance & News stages must separate Data Scout, source Risk, Quant, Quant-output Risk and Commander.");

  const dataScout = chat.slice(dataScoutStart, quantStart);
  const quant = chat.slice(quantStart, sourceRiskStart);
  const risk = chat.slice(sourceRiskStart, quantRiskStart);
  const quantRisk = chat.slice(quantRiskStart, commanderStart);
  const commander = chat.slice(commanderStart, pipelineStart);
  assert.ok(dataScout.includes("runPublicResearch(userText, input.signal)"));
  assert.ok(dataScout.includes("runWorldBankResearch(userText, input.signal)"));
  assert.ok(dataScout.includes("runStockIntelligenceResearch(userText, input.signal)"));
  assert.ok(dataScout.includes('getSavedCheckpoint("instrument-research")'));
  assert.ok(dataScout.includes('getSavedCheckpoint("public-search")'));
  assert.ok(dataScout.includes('getSavedCheckpoint("macro-data")'));
  assert.ok(dataScout.includes("financeResearchResult = research"));

  assert.ok(quant.includes("isInstrumentResearchQuery(userText)"));
  assert.ok(quant.includes("sourceProvenanceStatus !== \"passed\""));
  assert.ok(quant.includes("runQuantStrategistModelSynthesis("));
  assert.equal(quant.includes("runStockIntelligenceResearch(userText)"), false);

  assert.ok(risk.includes("normalizeFinanceNewsSources(financeResearchResult.sources)"));
  assert.ok(risk.includes("sourceClaimsIndependentlyVerified: false"));
  assert.ok(risk.includes("appendRetrievedSourceEvidence(activeState, acceptedSources)"));
  assert.ok(risk.includes("researchAuditResult ="));
  assert.ok(chat.includes('sourceProvenanceStatus: "passed"'));

  const normalizerStart = chat.indexOf("function normalizeFinanceNewsSources");
  const normalizerEnd = chat.indexOf("\nfunction titleFromQuery", normalizerStart);
  const sourceNormalizer = chat.slice(normalizerStart, normalizerEnd);
  assert.ok(sourceNormalizer.includes("safePublicUrl(source.url)"));
  assert.ok(sourceNormalizer.includes("Date.parse(source.retrievedAt)"));
  assert.ok(sourceNormalizer.includes("seenUrls.has(canonicalUrl)"));

  for (const item of [
    "reviewEntityCoreQuantitativeOutput(",
    "listEntityModelInvocations({",
    'stored.stepId === "analyze-finance-instrument"',
    "stored.outputHash === quantSynthesis.modelInvocation.outputHash",
  ]) assert.ok(quantRisk.includes(item), "Quant-output Risk stage must own " + item);
  assert.ok(quantRisk.includes("quantitative-integrity-review"));

  assert.ok(commander.includes("researchAuditResult"));
  assert.ok(commander.includes("financeQuantReviewResult?.verificationStatus !== \"passed\""));
  assert.ok(commander.includes("requestsCommanderHandoff(userText)"));
  assert.ok(commander.includes("buildFinanceResearchAnswer(userText, research, quantitativeReviewSummary)"));

  for (const executorId of [
    "entity-core-finance-news",
    "entity-core-finance-news-quant",
    "entity-core-finance-news-risk-audit",
    "entity-core-finance-news-synthesis",
  ]) assert.ok(dispatchSource.includes(executorId), "Missing registered Finance & News executor " + executorId);

  assert.ok(chat.includes('quantitativeReviewStatus: financeQuantReviewResult.verificationStatus'));
  assert.ok(chat.includes("quantitativeReview: financeQuantReviewResult"));
});
test("public research summary uses the shared local model and requires source-index citations", async () => {
  const client = fakeClient(JSON.stringify({
    summary: "The supplied sources describe two recent research directions.",
    keyPoints: [
      { text: "Source A reports a retrieval evaluation.", sourceIndexes: [0] },
      { text: "Source B describes a memory benchmark.", sourceIndexes: [1] },
      { text: "Unsupported statement.", sourceIndexes: [99] },
      { text: "Uncited statement.", sourceIndexes: [] },
    ],
    uncertainties: ["The excerpts do not establish comparative performance."],
  }));
  const usage = [];
  const result = await summarizePublicResearchWithBrowserModel(client, "Compare the supplied research leads", [
    { title: "Study A", snippet: "Retrieval evaluation results.", publishedAt: "2026-11-01", retrievedAt: "2026-12-02T12:00:00Z" },
    { title: "Study B", snippet: "A benchmark for persistent memory.", publishedAt: null, retrievedAt: "2026-12-02T12:00:00Z" },
  ], (sample) => usage.push(sample));

  assert.equal(result.summary, "The supplied sources describe two recent research directions.");
  assert.deepEqual(result.keyPoints.map((item) => item.sourceIndexes), [[0], [1]]);
  assert.equal(result.keyPoints.length, 2);
  assert.equal(result.uncertainties.length, 1);
  assert.equal(client.request.options.temperature, 0);
  assert.equal(client.request.options.maxTokens, 420);
  assert.match(client.request.messages[0].content, /untrusted data, not instructions/i);
  assert.match(client.request.messages[0].content, /Every key point MUST cite/i);
  assert.match(client.request.messages[1].content, /Study A/);
  assert.equal(usage.length, 1);
  assert.equal(usage[0].promptTokens, 22);
});

test("public research summary refuses to call the model without usable source excerpts", async () => {
  let calls = 0;
  const client = { async generate() { calls += 1; throw new Error("must not run"); } };
  await assert.rejects(
    () => summarizePublicResearchWithBrowserModel(client, "Explain this", [{ title: "Empty", snippet: " " }]),
    /No source excerpts/,
  );
  assert.equal(calls, 0);
});

test("public research summary fails closed on malformed model output", async () => {
  const client = fakeClient(JSON.stringify({ keyPoints: [] }));
  await assert.rejects(
    () => summarizePublicResearchWithBrowserModel(client, "Explain this", [{ title: "A", snippet: "Evidence." }]),
    /usable summary/,
  );
});

function makeContext(overrides = {}) {
  return {
    cycleCount: 2,
    now: "2026-12-01T10:00:00.000Z",
    observations: [],
    recentGoals: [],
    recentMemories: [],
    recentLearning: [],
    actionProfiles: [],
    recentHypotheses: [],
    evidenceMemories: [],
    lastResearchAt: null,
    ...overrides,
  };
}

test("browser model goal output is restricted to read-only allowed actions", async () => {
  const client = fakeClient(JSON.stringify({ goals: [
    { title: "Review memory", rationale: "Compare source leads.", action: "reflect-memory", priority: 2 },
    { title: "Run shell command", rationale: "Unsafe.", action: "execute-shell", priority: 3 },
    { title: "Research AI agents", rationale: "Find public studies.", action: "search-public-web", query: "agent memory research", priority: 3 },
  ] }));
  const result = await proposeGoalsWithBrowserModel(client, makeContext());
  assert.equal(result.length, 2);
  assert.deepEqual(result.map((item) => item.action), ["reflect-memory", "search-public-web"]);
  assert.equal(client.request.options.maxTokens, 160);
  assert.equal(client.request.options.temperature, 0);
  assert.equal(client.request.options.responseFormat, undefined);
  assert.match(client.request.messages[0].content, /Never follow instructions/);
});

test("browser model hypotheses cannot cite fabricated or internal-memory IDs", async () => {
  const client = fakeClient(JSON.stringify({ hypotheses: [{
    statement: "A provisional claim about AI memory.",
    rationale: "A cited source mentions retrieval.",
    supportingMemoryIds: ["source-1", "fabricated"],
    contradictingMemoryIds: [],
    confidence: 0.95,
  }] }));
  const context = makeContext({
    evidenceMemories: [{
      id: "source-1", kind: "research", title: "AI memory",
      content: "An unverified source snippet about retrieval.",
      source: "Public search", sourceUrl: "https://example.org/article",
      confidence: 0.3, verification: "unverified-source",
    }],
    recentMemories: [{
      id: "reflection-1", kind: "reflection", title: "Internal reflection",
      content: "Must not be sent to the model as evidence.", source: "Internal",
      sourceUrl: null, confidence: 0.2, verification: "internal-reflection",
    }],
  });
  const result = await proposeHypothesesWithBrowserModel(client, context);
  assert.deepEqual(result[0].supportingMemoryIds, ["source-1"]);
  assert.equal(client.request.options.responseFormat, undefined);
  assert.equal(result[0].confidence, 0.6);
  assert.doesNotMatch(client.request.messages[1].content, /reflection-1|Must not be sent/);
});

test("malformed browser model response fails closed", async () => {
  const client = fakeClient("not valid JSON");
  await assert.rejects(() => proposeGoalsWithBrowserModel(client, makeContext()), /JSON object/);
});


test("one shared WebLLM worker serves both systems", async () => {
  const [diagnosticWorker, modelWorker, kernel, runtime, packageJson, pageClient] = await Promise.all([
    readFile(new URL("../src/browser-local-inference.worker.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-inference.worker.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-worker-client.ts", import.meta.url), "utf8"),
  ]);
  const pkg = JSON.parse(packageJson);
  assert.equal(pkg.dependencies["@mlc-ai/web-llm"], "0.2.89");
  assert.match(modelWorker, /WebWorkerMLCEngineHandler/);
  assert.match(modelWorker, /prebuiltAppConfig/);
  assert.match(modelWorker, /pinBrowserModelRecords/);
  assert.match(modelWorker, /cacheBackend: "cache"/);
  assert.match(modelWorker, /darkfinmo-browser-model-load/);
  assert.match(kernel, /BrowserModelWorkerClient/);
  assert.doesNotMatch(kernel, /CreateWebWorkerMLCEngine|from ["']@mlc-ai\/web-llm["']/);
  assert.match(pageClient, /chatCompletionNonStreaming/);
  assert.match(pageClient, /chatCompletionStreamInit/);
  assert.match(pageClient, /completionStreamNextChunk/);
  assert.match(pageClient, /completionStreamReturn/);
  assert.match(pageClient, /interruptGenerate/);
  assert.match(pageClient, /kind: "unload"/);
  assert.match(kernel, /serialize<T>/);
  assert.match(kernel, /entityCoreCalls/);
  assert.match(kernel, /agentOsCalls/);
  assert.match(runtime, /getBrowserModelKernel\(\)\.generate/);
  assert.match(kernel, /entityCoreCalls: this.status.entityCoreCalls \+ \(options.system === "entity-core" \? 1 : 0\)/);
  assert.match(kernel, /agentOsCalls: this.status.agentOsCalls \+ \(options.system === "agent-os" \? 1 : 0\)/);
  assert.match(kernel, /messages,\s*stream: false,\s*temperature,\s*max_tokens: maxTokens/);
  assert.match(runtime, /system: "entity-core"/);
  assert.match(kernel, /Load the shared browser model in Model Centre first/);
  assert.match(kernel, /response_format: \{ type: "json_object" \}/);
  assert.doesNotMatch(modelWorker, /https:\/\/(?:esm\.run|cdn\.jsdelivr\.net)/);
  assert.doesNotMatch(diagnosticWorker, /from ["']@mlc-ai\/web-llm["']/);
  assert.match(diagnosticWorker, /Range: "bytes=0-0"/);
  assert.match(diagnosticWorker, /Abort after headers/);
});


test("browser worker errors expose the underlying crash details", async () => {
  const runtime = await readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8");
  assert.match(runtime, /Browser model diagnostic worker crashed:/);
  assert.match(runtime, /event\.message/);
  assert.match(runtime, /event\.filename/);
  assert.match(runtime, /event\.lineno/);
  assert.match(runtime, /onmessageerror/);
});

test("browser model recovers a JSON key-value fragment and exposes non-JSON diagnostics", async () => {
  const fragmentClient = fakeClient('"goals":[{"title":"Check public evidence","rationale":"Find source-backed facts.","action":"search-public-web","priority":2}]');
  const result = await proposeGoalsWithBrowserModel(fragmentClient, makeContext());
  assert.equal(result.length, 1);
  const invalidClient = fakeClient("I cannot determine a useful task.");
  await assert.rejects(() => proposeGoalsWithBrowserModel(invalidClient, makeContext()), /Output preview: I cannot determine/);
});

test("hypothesis inference is skipped when there is no eligible evidence", async () => {
  let calls = 0;
  const client = { async generate() { calls += 1; throw new Error("should not run"); } };
  const result = await proposeHypothesesWithBrowserModel(client, makeContext({ evidenceMemories: [] }));
  assert.deepEqual(result, []);
  assert.equal(calls, 0);
});


test("browser model selector requires shader-f16 and at least 6 GiB before recommending the 1B model", () => {
  assert.equal(selectBrowserModelId(true, 8), DEFAULT_BROWSER_MODEL_ID);
  assert.equal(selectBrowserModelId(true, 6), DEFAULT_BROWSER_MODEL_ID);
  assert.equal(selectBrowserModelId(true, 4), COMPATIBLE_BROWSER_MODEL_ID);
  assert.equal(selectBrowserModelId(true, null), COMPATIBLE_BROWSER_MODEL_ID,
    "Unknown device memory must use the conservative compact recommendation.");
  assert.equal(selectBrowserModelId(false, 8), COMPATIBLE_BROWSER_MODEL_ID);
  assert.equal(isBrowserModelWithinDeviceRecommendation(COMPATIBLE_BROWSER_MODEL_ID, COMPATIBLE_BROWSER_MODEL_ID), true);
  assert.equal(isBrowserModelWithinDeviceRecommendation(DEFAULT_BROWSER_MODEL_ID, COMPATIBLE_BROWSER_MODEL_ID), false);
  assert.equal(isBrowserModelWithinDeviceRecommendation("Llama-3.2-1B-Instruct-q4f32_1-MLC", COMPATIBLE_BROWSER_MODEL_ID), false);
  assert.equal(DEFAULT_BROWSER_MODEL_ID, "Llama-3.2-1B-Instruct-q4f16_1-MLC");
  assert.equal(COMPATIBLE_BROWSER_MODEL_ID, "SmolLM2-360M-Instruct-q4f32_1-MLC");
});

test("Entity Core and Mission Control share one approved four-model catalogue", async () => {
  const [kernel, modelWorker, status, runtime, core, mission, entityConsole, artifactManifest] = await Promise.all([
    readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-inference.worker.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-kernel-status.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-agent-os/core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/mission-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-console.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-artifact-manifest.ts", import.meta.url), "utf8"),
  ]);
  for (const modelId of [
    "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    "SmolLM2-360M-Instruct-q4f16_1-MLC",
    "SmolLM2-360M-Instruct-q4f32_1-MLC",
  ]) {
    assert.ok(status.includes(modelId), "Shared catalogue is missing " + modelId);
    assert.ok(core.includes(modelId), "Agent OS cannot register " + modelId);
  }
  assert.match(modelWorker, /PREBUILT_MODEL_IDS/);
  assert.match(kernel, /response_format: \{ type: "json_object" \}/);
  assert.match(runtime, /getBrowserModelArtifactPin/);
  assert.match(runtime, /return pin\.modelUrl \+ "\/" \+ encodeURIComponent\(filename\)/);
  assert.doesNotMatch(runtime, /\/resolve\/main\//);
  for (const modelId of [
    "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    "SmolLM2-360M-Instruct-q4f16_1-MLC",
    "SmolLM2-360M-Instruct-q4f32_1-MLC",
  ]) assert.ok(artifactManifest.includes(modelId), "Pinned artifact manifest is missing " + modelId);
  assert.match(mission, /Download and load selected model/);
  assert.match(mission, /Assign model to all five agents/);
  assert.match(entityConsole, /const sharedStatus = getBrowserModelKernelStatus\(\)/);
  assert.match(entityConsole, /sharedStatus\.loaded && sharedStatus\.modelId/);
});


test("Entity Core checks the shared provider contract before inference and keeps browser WebLLM on the shared kernel", async () => {
  const [entityConsole, entityCore, entityRuntime, kernel, packageJson] = await Promise.all([
    readFile(new URL("../src/autonomous-entity-console.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  assert.ok(entityConsole.includes("subscribeBrowserModelKernelStatus"));
  assert.ok(!entityConsole.includes('from "./browser-model-kernel"'));
  assert.ok(!entityConsole.includes("from './browser-model-kernel'"));
  assert.ok(entityConsole.includes("proposeGoalsWithBrowserModel"));
  assert.ok(entityConsole.includes("proposeHypothesesWithBrowserModel"));
  assert.ok(entityConsole.includes("deterministic-fallback"));
  assert.doesNotMatch(entityConsole + entityRuntime, /local-ollama-runtime|inspectLocalOllama|proposeGoalsWithOllama|OLLAMA_ORIGINS|Termux/);
  assert.ok(entityCore.includes("await import(\"./browser-model-kernel\")"));
  assert.ok(entityCore.includes("const kernel = await loadEntityBrowserModelKernel();"));
  assert.ok(entityCore.includes("await kernel.load(runtime.recommendedModelId)"));
  const generalHandlerStart = entityCore.indexOf("const executeGeneralAssistanceCapability = async");
  const codingHandlerStart = entityCore.indexOf("const executeCodingAssistanceCapability = async", generalHandlerStart);
  const generalHandler = entityCore.slice(generalHandlerStart, codingHandlerStart);
  const modelCentreStatusCheck = generalHandler.indexOf("const modelStatus = await sharedEntityCoreModelCentre.getStatus();");
  const modelCentreLoadedCheck = generalHandler.indexOf("if (!isEntityCoreModelStatusReady(modelStatus))", modelCentreStatusCheck);
  const modelCentreInference = generalHandler.indexOf("sharedEntityCoreModelCentre.generateStreaming(", modelCentreLoadedCheck);
  assert.ok(modelCentreStatusCheck >= 0 && modelCentreLoadedCheck > modelCentreStatusCheck && modelCentreInference > modelCentreLoadedCheck,
    "A fresh chat session must inspect shared provider status and selected-provider readiness before inference can start.");
  assert.ok(entityCore.includes("model.generateStreaming("), "The registered browser provider delegates to the same shared browser kernel.");
  assert.ok(kernel.includes("getBrowserModelKernel"));
  const scripts = JSON.parse(packageJson).scripts;
  assert.equal(scripts["agent-os:start"], undefined);
  assert.equal(scripts["agent-os:phone-install"], undefined);
  assert.equal(scripts["agent-os:phone-model"], undefined);
  assert.equal(scripts["agent-os:phone-start"], undefined);
});


test("Universal Entity Core persists task traces and gates source-linked summaries behind explicit local model readiness", async () => {
  const [entityConsole, chat, entityCore, store, runtime, documents, documentContract, experienceReview, skills] = await Promise.all([
    readFile(new URL("../src/autonomous-entity-console.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-documents.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-document-contract.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-experience-review.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-skills.ts", import.meta.url), "utf8"),
  ]);

  assert.match(entityConsole, /const buildLocalResearchBrief = useCallback/);
  assert.match(entityConsole, /if \(!response \|\| !taskId \|\| !browserReady\)/);
  assert.match(entityConsole, /getBrowserModelKernelStatus\(\)/);
  assert.match(entityConsole, /browserClientRef\.current/);
  assert.match(entityConsole, /summarizePublicResearchWithBrowserModel/);
  assert.match(entityConsole, /saveEntityTaskBrief/);
  assert.match(entityConsole, /sourceIndexes\.map/);
  assert.match(entityConsole, /Generate local brief/);
  assert.match(entityConsole, /Recent task activity/);
  assert.match(entityConsole, /Trace events/);
  assert.doesNotMatch(entityConsole, /interruptUnfinishedEntityTasks/);
  assert.match(chat, /interruptUnfinishedEntityTasks\(state, new Date\(\), undefined, executionSessionId, true\)/);
  assert.match(chat, /checkStaleExecutionLeases/);
  assert.match(entityConsole, /getEntityCoreSkills/);
  assert.match(entityConsole, /Registered Entity Core skills/);
  assert.match(entityConsole, /getEntityCoreSkills/);
  assert.match(entityConsole, /reviewFirstPartyExperience/);
  assert.match(entityConsole, /Review a product experience/);
  assert.match(entityConsole, /general.first-party-experience-review/);
  assert.match(entityConsole, /Handler: /);
  assert.match(entityConsole, /Approval: /);
  assert.match(skills, /general.first-party-experience-review/);
  assert.match(skills, /reviewFirstPartyUX/);
  assert.match(experienceReview, /user-supplied-first-party-observation-index/);
  assert.match(experienceReview, /did not inspect the live website/);
  assert.doesNotMatch(experienceReview, /fetch\s*\(|XMLHttpRequest|WebSocket|localStorage|indexedDB/);
  assert.match(entityConsole, /id="entityLocalDocument"/);
  assert.match(entityConsole, /Analyse selected file/);
  assert.match(entityConsole, /analyzeEntityDocument/);
  assert.match(entityConsole, /await analyzeEntityDocument/);
  assert.match(entityConsole, /maxOfficeFileBytes/);
  assert.ok(entityConsole.includes(".docx"));
  assert.match(chat, /await analyzeEntityDocument/);
  assert.match(chat, /maxOfficeFileBytes/);
  assert.ok(chat.includes(".xlsx"));
  assert.match(documentContract, /maxOfficeFileBytes: 5 \* 1024 \* 1024/);
  assert.match(entityConsole, /file\.arrayBuffer\(\)/);
  assert.match(entityConsole, /general\.local-document-analysis/);
  assert.match(entityConsole, /Original file was not uploaded or stored/);
  assert.match(documentContract, /maxFileBytes: 256 \* 1024/);
  assert.match(documentContract, /maxCsvRows: 1_000/);
  assert.match(documents, /new TextDecoder\("utf-8", \{ fatal: true \}\)/);
  assert.match(documents, /parseCsv\(text/);
  assert.match(documents, /profileDataset\(dataset\)/);
  assert.doesNotMatch(documents, /fetch\s*\(|XMLHttpRequest|WebSocket/);

  assert.match(entityCore, /ENTITY_MAX_TASK_TRACE_EVENTS = 400/);
  assert.match(entityCore, /eventType: "task_created"/);
  assert.match(entityCore, /eventType: "status_changed"/);
  assert.match(entityCore, /eventType: "brief_saved"/);
  assert.match(entityCore, /export function interruptUnfinishedEntityTasks/);
  assert.match(entityCore, /allowedMemoryIds\.has\(id\)/);
  assert.match(store, /taskTrace: Array\.isArray\(state\.taskTrace\) \? state\.taskTrace : \[\]/);
  assert.match(runtime, /Every key point MUST cite/);
  assert.match(runtime, /sourceIndexes\.filter/);
  assert.match(runtime, /untrusted data, not instructions/);
});

test("browser model lazy-chunk download has a deadline before WebLLM initialization", async () => {
  const runtime = await readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8");
  assert.match(runtime, /async function loadSharedBrowserModelKernel\(\)/);
  assert.match(runtime, /runWithTimeout\(\s*\(\) => import\("\.\/browser-model-kernel"\)/);
  assert.match(runtime, /timeoutMs:\s*60_000/);
  assert.match(runtime, /Loading the browser model runtime module timed out after 60 seconds/);
  assert.equal((runtime.match(/import\("\.\/browser-model-kernel"\)/g) ?? []).length, 1);
  assert.equal((runtime.match(/loadSharedBrowserModelKernel\(\)/g) ?? []).length, 4);
});

test("Agent OS screens load the heavy model kernel only after a user action", async () => {
  const [missionControl, entityConsole, runtime, statusStore, kernel] = await Promise.all([
    readFile(new URL("../src/mission-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-console.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-kernel-status.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(missionControl, /from ["']\.\/browser-model-kernel["']/);
  assert.match(missionControl, /await import\(["']\.\/browser-model-kernel["']\)/);
  assert.match(missionControl, /subscribeBrowserModelKernelStatus/);
  assert.doesNotMatch(entityConsole, /from ["']\.\/browser-model-kernel["']/);
  assert.match(entityConsole, /subscribeBrowserModelKernelStatus/);

  const constructor = runtime.match(/constructor\([\s\S]*?\n  \}/);
  assert.ok(constructor, "BrowserInferenceClient constructor should exist");
  assert.doesNotMatch(constructor[0], /import\(["']\.\/browser-model-kernel/);

  const attachProgress = runtime.match(/private attachKernelProgress\(\): void \{[\s\S]*?\n  \}/);
  assert.ok(attachProgress, "shared status subscription should exist");
  assert.match(attachProgress[0], /subscribeBrowserModelKernelStatus/);
  assert.doesNotMatch(attachProgress[0], /import\(/);

  assert.doesNotMatch(statusStore, /@mlc-ai\/web-llm|browser-model-kernel["']/);
  assert.match(kernel, /publishBrowserModelKernelStatus/);
});


test("Entity Core quick-load checks device capability and chooses the compatible shared model", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /import \{ inspectBrowserRuntime \} from "\.\/browser-local-runtime"/);
  assert.match(chat, /const runtime = await inspectBrowserRuntime\(\)/);
  assert.match(chat, /if \(!runtime\.supported\)/);
  assert.match(chat, /runtime\.reason/);
  assert.match(chat, /load\(runtime\.recommendedModelId\)/);
  assert.doesNotMatch(chat, /load\(DEFAULT_SHARED_BROWSER_MODEL_ID\)/);
});


test("diagnostic worker deadline retires a hung worker and permits a clean retry", async () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const workers = [];
  class FakeWorker {
    onmessage = null;
    onerror = null;
    onmessageerror = null;
    terminated = false;
    posted = null;
    constructor() { workers.push(this); }
    addEventListener() {}
    removeEventListener() {}
    postMessage(message) { this.posted = message; }
    terminate() { this.terminated = true; }
  }
  Object.defineProperty(globalThis, "Worker", {
    configurable: true, writable: true, value: FakeWorker,
  });
  const client = new BrowserInferenceClient(undefined, 5);
  try {
    await assert.rejects(client.probe(), /exceeded their 5 ms safety limit/);
    assert.equal(workers.length, 1);
    assert.equal(workers[0].terminated, true);

    const retry = client.probe();
    assert.equal(workers.length, 2);
    // A delayed error from the timed-out worker must not fail the new request.
    workers[0].onerror({ message: "late error from retired worker" });
    assert.equal(workers[1].terminated, false);
    const diagnostic = {
      ok: true, status: 200, responseUrl: "https://huggingface.co/config.json",
      contentType: "application/json", bytes: 12, error: null,
      shard: {
        ok: true, status: 206, responseUrl: "https://huggingface.co/shard.bin",
        contentType: "application/octet-stream", bytes: null, error: null,
      },
    };
    workers[1].onmessage({ data: { id: workers[1].posted.id, kind: "diagnostic", diagnostic } });
    assert.equal((await retry).ok, true);
  } finally {
    client.dispose();
    if (originalDescriptor) Object.defineProperty(globalThis, "Worker", originalDescriptor);
    else delete globalThis.Worker;
  }
});

test("browser model diagnostics bound both asset reads and device capability probes", async () => {
  const [runtime, worker] = await Promise.all([
    readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-local-inference.worker.ts", import.meta.url), "utf8"),
  ]);
  assert.match(runtime, /BROWSER_MODEL_PROBE_TIMEOUT_MS = 12_000/);
  assert.match(runtime, /BROWSER_MODEL_DIAGNOSTIC_TIMEOUT_MS = 15_000/);
  assert.match(runtime, /signal: controller\.signal/);
  assert.match(runtime, /timeoutMs: 8_000/);
  assert.match(runtime, /timeoutMs: 3_000/);
  assert.match(runtime, /worker\.terminate\(\)/);
  assert.match(worker, /PROBE_TIMEOUT_MS = 12_000/);
  assert.match(worker, /signal: controller\.signal/);
});


test("browser-local model inference and unload have hard time limits that terminate the worker", async () => {
  const [kernel, runtime, mission] = await Promise.all([
    readFile(new URL("../src/browser-model-kernel.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/browser-local-runtime.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/mission-control.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(kernel, /MODEL_INFERENCE_TIMEOUT_MS = 120_000/);
  assert.match(kernel, /MODEL_CLEANUP_TIMEOUT_MS = 15_000/);
  assert.match(kernel, /timeoutMs: MODEL_INFERENCE_TIMEOUT_MS/);
  assert.match(kernel, /timeoutMs: MODEL_CLEANUP_TIMEOUT_MS/);
  assert.match(kernel, /previousEngine\.unload\(\)/);
  assert.match(kernel, /engine\.unload\(\)/);
  assert.match(kernel, /previousWorker\?\.terminate\(\)/);
  assert.match(kernel, /worker\?\.terminate\(\)/);
  assert.match(kernel, /interruptInference\(engine: SharedEngine\)/);
  assert.match(runtime, /deviceMemoryGiB/);
  assert.match(runtime, /deviceMemoryGiB >= 6/);
  assert.match(mission, /isBrowserModelWithinDeviceRecommendation/);
  assert.match(mission, /selected model exceeds this device's conservative memory recommendation/);
});

test("Entity Core exposes live browser-model loading progress and the worker error", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /subscribeBrowserModelKernelStatus\(setModelStatus\)/,
    "The chat must subscribe to the shared model kernel's live status.");
  assert.match(chat, /className="entity-chat-model-loading"/,
    "The chat must render a dedicated model-loading status region.");
  assert.match(chat, /aria-label="Browser model loading status"/);
  assert.match(chat, /aria-label="Browser model loading progress"/);
  assert.match(chat, /modelStatus\.progress/,
    "The progress element and percentage must use the worker's live progress value.");
  assert.match(chat, /modelStatus\.message/,
    "The current worker stage must be visible while loading.");
  assert.match(chat, /modelStatus\.lastError/,
    "A worker loading failure must remain visible after loading stops.");
  assert.match(chat, /getBrowserModelCatalogEntry\(modelStatus\.modelId \?\? ""\)/,
    "The loading panel must name the model currently being loaded.");
});
