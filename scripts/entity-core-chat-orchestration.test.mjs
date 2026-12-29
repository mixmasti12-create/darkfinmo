import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { reviewEntityCoreFinanceReportPresentation } from "../src/entity-core-finance-report-ux.mjs";
import { verifyEntityCoreFinanceReport } from "../src/entity-core-finance-report-audit.mjs";
import { normalizeEntityCorePublicSearchQuery } from "../src/entity-core-public-search-query.mjs";
import { persistEntityChatTaskResult, upsertEntityChatTaskResult } from "../src/entity-chat-store.ts";

test("every new Entity Core chat task is planned through the universal envelope and keeps one task identity", async () => {
  const [chat, taskCore] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /createUniversalEntityTask/);
  assert.match(chat, /createUniversalEntityOrchestrator/);
  assert.match(chat, /createEntityCoreCapabilityDispatchPlan/);
  assert.match(chat, /createEntityCoreCapabilityExecutors/);
  assert.doesNotMatch(chat, /entity-core-chat-capability/);
  assert.match(chat, /dispatcherExecutorId/);
  assert.match(chat, /plannedCapabilitySteps = new Map/);
  assert.match(chat, /plannedStep\?\.executorId === step\.executorId/);
  assert.match(chat, /plannedStep\?\.agentId === step\.agentId/);
  assert.match(chat, /activeCapabilityExecutorId = dispatcherExecutorId/);
  assert.match(chat, /appendEntityTaskExecutionEvents/);
  assert.match(chat, /orchestrator\.execute\(dispatchedTask\.task/);
  assert.match(chat, /conversationId: conversationId/);
  assert.match(chat, /taskId: universalTask\.taskId,\s*traceId: universalTask\.traceId,\s*conversationId: conversationId/);
  assert.match(chat, /selectedAgentIds: universalTask\.selectedAgentIds/);
  assert.match(chat, /taskId: universalTask\.taskId/);
  assert.match(chat, /traceId: universalTask\.traceId/);
  assert.doesNotMatch(chat, /Execution plan ·|Planned agent roles:/,
    "Internal execution plans must stay in the task ledger rather than becoming permanent assistant messages.");
  assert.doesNotMatch(chat, /These are planned steps, not completed operations/,
    "The transcript must prioritize the completed deliverable over plan boilerplate.");
  assert.match(chat, /<details className="entity-chat-sources">/,
    "Source inspection remains available as a compact disclosure.");
  assert.match(chat, /Sources \(\{message\.sources\.length\}\) · unverified leads/);
  assert.match(chat, /<details className="entity-chat-execution-trace" aria-label="Task execution trace">/,
    "Execution evidence remains inspectable without dominating the chat.");
  assert.doesNotMatch(chat, /Task \{message\.taskId\.slice\(0, 14\)\}/,
    "Internal task identifiers must not be repeated beside every assistant answer.");
  assert.match(chat, /createEntityCoreCapabilityExecutor/);
  assert.match(taskCore, /taskId\?: string/);
  assert.match(taskCore, /traceId\?: string/);
  assert.match(taskCore, /Entity Core task ID already exists/);
});

test("local documents execute Data Scout intake, Commander draft, Risk review and gated publication", async () => {
  const [chat, dispatch] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(dispatch, /stepId: "collect-local-document-context"[\s\S]*?agentId: "data-scout"[\s\S]*?executorId[\s\S]*?dependsOn: \[\]/);
  assert.match(dispatch, /stepId: "synthesize-local-document-analysis"[\s\S]*?agentId: "commander"[\s\S]*?executorId: "entity-core-local-documents-synthesis"[\s\S]*?dependsOn: \["collect-local-document-context"\]/);
  assert.match(dispatch, /stepId: "audit-local-document-analysis"[\s\S]*?agentId: "risk-auditor"[\s\S]*?dependsOn: \["synthesize-local-document-analysis"\]/);
  assert.match(dispatch, /stepId: "publish-local-document-analysis"[\s\S]*?agentId: "commander"[\s\S]*?dependsOn: \["audit-local-document-analysis"\]/);
  assert.match(chat, /const executeLocalDocumentCapability = async/);
  assert.match(chat, /const executeLocalDocumentSynthesisCapability = async/);
  assert.match(chat, /const restoreLocalDocumentExecutionState = async/);
  assert.match(chat, /const executeLocalDocumentCommanderRiskAuditCapability = async/);
  assert.match(chat, /const executeLocalDocumentPublishCapability = async/);
  assert.ok(chat.includes("createEntityCoreLocalDocumentManifest(usableFiles)"));
  assert.ok(chat.includes("Commander publication requires a persisted passing Risk Auditor verification"));
  assert.ok(chat.includes('"entity-core-local-documents-commander-risk-audit": (input) =>'));
  assert.ok(chat.includes('"entity-core-local-documents-publish": (input) =>'));
  assert.match(chat, /"entity-core-local-documents": \(input\) =>/);
  assert.match(chat, /"entity-core-local-documents-synthesis": \(input\) =>/);
  assert.match(chat, /taskCapability === "general\.local-document-analysis" && !localDocumentResult/);
  assert.match(chat, /const usableFiles = attachmentsForPrompt\.filter\(\(file\) => file\.chunks\.length > 0\)/);
  assert.match(chat, /const prompt = attachmentPrompt\(usableFiles\)/);
  assert.ok(chat.includes("localDocumentResult = {") && chat.includes("fileNames: usableFiles.map((file) => file.fileName),") && chat.includes("manifest,"));
  assert.ok(chat.includes("{ analysis: summary, fileManifest: manifest }"));
  assert.match(chat, /readOutcome: \(input\) =>[\s\S]*?input\.step\.executorId === "entity-core-local-documents"/);
  assert.match(chat, /return localDocumentResult[\s\S]*?status: "completed"/);
  const localHandlerStart = chat.indexOf("const executeLocalDocumentCapability = async");
  const synthesisHandlerStart = chat.indexOf("const executeLocalDocumentSynthesisCapability = async", localHandlerStart);
  const publicResearchStart = chat.indexOf("const executePublicResearchCapability = async", synthesisHandlerStart);
  assert.ok(localHandlerStart >= 0 && synthesisHandlerStart > localHandlerStart && publicResearchStart > synthesisHandlerStart,
    "Document intake and Commander synthesis must remain separately bounded handlers.");
  const localHandler = chat.slice(localHandlerStart, synthesisHandlerStart);
  const synthesisHandler = chat.slice(synthesisHandlerStart, publicResearchStart);
  assert.match(localHandler, /Data Scout validated .* local file/);
  assert.match(synthesisHandler, /localDocumentResult/);
  assert.match(synthesisHandler, /await executeConversationCompletionPipeline\(\)/);
  assert.doesNotMatch(localHandler, /executeConversationCompletionPipeline/);
  assert.doesNotMatch(localHandler, /\b(?:eval|new Function|child_process|spawn|execFile)\b/);
});

test("public research executes Data Scout, Risk Auditor and Commander as dependent chat executors", async () => {
  const [chat, dispatch] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(dispatch, /stepId: "collect-public-evidence"[\s\S]*?agentId: "data-scout"[\s\S]*?executorId[\s\S]*?dependsOn: \[\]/);
  assert.match(dispatch, /stepId: "audit-public-evidence"[\s\S]*?agentId: "risk-auditor"[\s\S]*?dependsOn: \["collect-public-evidence"\]/);
  assert.match(dispatch, /stepId: "synthesize-public-evidence"[\s\S]*?agentId: "commander"[\s\S]*?dependsOn: \["audit-public-evidence"\]/);
  assert.match(dispatch, /stepId: "audit-public-research-report"[\s\S]*?agentId: "risk-auditor"[\s\S]*?dependsOn: \["synthesize-public-evidence"\]/);
  assert.match(dispatch, /stepId: "publish-public-research-report"[\s\S]*?agentId: "commander"[\s\S]*?dependsOn: \["audit-public-research-report"\]/);

  assert.match(chat, /const executePublicResearchCapability = async/);
  const publicResearchStart = chat.indexOf("async function runPublicResearch(");
  const stockResearchStart = chat.indexOf("async function runStockIntelligenceResearch(", publicResearchStart);
  assert.ok(publicResearchStart >= 0 && stockResearchStart > publicResearchStart,
    "general and finance research must keep separate search adapters");
  const publicResearchAdapter = chat.slice(publicResearchStart, stockResearchStart);
  assert.match(publicResearchAdapter, /warning:\s*\[\s*result\.warning,\s*typeof data\.warning === "string"/,
    "public-search relevance warnings must reach Entity Core's ResearchResponse");
  assert.match(chat, /if \(!sources\.length\) \{[\s\S]*?status: "no_sources"/,
    "empty or fully withheld search results must not trigger local-model synthesis");
  assert.match(chat, /textValueForResearch\(research\.warning, 220\)/,
    "finance/stock search warnings must be preserved before the Data Scout handoff");
  assert.match(chat, /"entity-core-public-research": \(input\) =>/);
  assert.match(chat, /"entity-core-public-research-risk-audit": \(input\) =>/);
  assert.match(chat, /"entity-core-public-research-synthesis": \(input\) =>/);
  assert.match(chat, /const executePublicResearchRiskAuditCapability = async/);
  assert.match(chat, /const executePublicResearchSynthesisCapability = async/);
  const sharedPipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  const retrievalOnlyGate = chat.indexOf("const shouldUseRetrievalOnlyPublicReport", sharedPipelineStart);
  const retrievalOnlyFallback = chat.indexOf("buildEntityCorePublicResearchRetrievalSummary", retrievalOnlyGate);
  assert.ok(retrievalOnlyGate > sharedPipelineStart && retrievalOnlyFallback > retrievalOnlyGate,
    "the deterministic retrieval-only summary must be inside the shared public-research pipeline");
  assert.match(chat, /!modelIsReady \|\| publicResearchResult!\.sources\.length === 0/,
    "public research without accepted evidence must bypass generative synthesis even when a model is loaded");
  assert.match(chat, /synthesisMode: "retrieval-only"/);
  assert.match(chat, /const retrievalOnlyReason = acceptedSources\.length === 0/);
  assert.match(chat, /synthesisMode: publicResearchCommanderDraft\.synthesisMode/);
  assert.match(chat, /const executePublicResearchCommanderRiskAuditCapability = async/);
  assert.ok(chat.includes("const restorePublicResearchExecutionState = ("));
  assert.ok(chat.includes("restorePublicResearchExecutionState(priorOutputs)"));
  assert.match(chat, /const executePublicResearchPublishCapability = async/);
  assert.match(chat, /publicResearchCommanderDraft = \{/);
  assert.match(chat, /It remains unpublished until Risk Auditor verifies/);
  assert.match(chat, /Commander publication requires a persisted passing Risk Auditor review/);
  assert.match(chat, /entity-core-public-research-commander-risk-audit/);
  assert.match(chat, /entity-core-public-research-publish/);
  assert.match(chat, /const dataScoutSynthesis = await runDataScoutModelSynthesis\(input, userText, research\.sources\)/);
  assert.match(chat, /publicResearchResult = \{[\s\S]*?dataScoutSynthesis,[\s\S]*?\};/);
  assert.match(chat, /return executePublicResearchCapability\(input\);/);
  assert.match(chat, /Risk Auditor reviewed .* public source lead/);
  assert.match(chat, /safePublicUrl\(source\.url\)/);
  assert.match(chat, /Date\.parse\(source\.retrievedAt\)/);
  assert.match(chat, /sourceClaimsIndependentlyVerified: false/);
  assert.match(chat, /Risk Auditor saved .* source-linked evidence item/);
  assert.match(chat, /Commander synthesis requires completed Data Scout collection and Risk Auditor review steps/);
  assert.match(chat, /getSavedCheckpoint\("public-search"\)/);
  assert.match(chat, /getSavedCheckpoint\("evidence-ledger"\)/);
  assert.match(chat, /savedEvidence\?\.status === "completed"/);
  assert.match(chat, /readOutcome: \(input\) =>/);
  assert.match(chat, /summary: researchAuditResult\.summary/);
  assert.match(chat, /Risk Auditor provenance review \(metadata checks only; source claims remain unverified\)/);
});

test("Entity Core forwards task cancellation through public, finance and technical research", async () => {
  const [chat, pageRetrieval] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-public-page-retrieval.mjs", import.meta.url), "utf8"),
  ]);
  const publicStart = chat.indexOf("const executePublicResearchCapability = async");
  const publicEnd = chat.indexOf("const executePublicResearchRiskAuditCapability = async", publicStart);
  const financeStart = chat.indexOf("const executeFinanceNewsDataScoutCapability = async");
  const financeEnd = chat.indexOf("const executeFinanceNewsQuantCapability = async", financeStart);
  const codingStart = chat.indexOf("const executeCodingAssistanceCapability = async");
  const codingEnd = chat.indexOf("const executePublicResearchCapability = async", codingStart);
  assert.ok(publicStart >= 0 && publicEnd > publicStart, "public research must remain a distinct executor");
  assert.ok(financeStart >= 0 && financeEnd > financeStart, "Finance & News Data Scout must remain a distinct executor");
  assert.ok(codingStart >= 0 && codingEnd > codingStart, "technical research must remain inside Commander coding assistance");
  const publicHandler = chat.slice(publicStart, publicEnd);
  const financeHandler = chat.slice(financeStart, financeEnd);
  const codingHandler = chat.slice(codingStart, codingEnd);

  assert.match(publicHandler, /runPublicResearch\(userText, input\.signal\)/);
  assert.match(financeHandler, /runPublicResearch\(userText, input\.signal\)/);
  assert.match(financeHandler, /runStockIntelligenceResearch\(userText, input\.signal\)/);
  assert.match(financeHandler, /runWorldBankResearch\(userText, input\.signal\)/);
  assert.match(codingHandler, /runPublicResearch\(userText, input\.signal\)/);
  assert.match(publicHandler, /if \(input\.signal\?\.aborted\) throw caught;/);
  assert.match(financeHandler, /if \(input\.signal\?\.aborted\) throw caught;/);
  assert.match(codingHandler, /if \(input\.signal\?\.aborted\) throw caught;/);

  assert.match(chat, /async function runPublicResearch\(query: string, parentSignal\?: AbortSignal\)/);
  assert.match(chat, /async function runStockIntelligenceResearch\(query: string, parentSignal\?: AbortSignal\)/);
  assert.match(chat, /async function runWorldBankResearch\(query: string, parentSignal\?: AbortSignal\)/);
  assert.match(chat, /retrievePublicResearchPages\(sources, parentSignal\)/);
  assert.match(pageRetrieval, /if \(parentSignal\?\.aborted\) throw caught;/);
  assert.match(chat, /"entity-core-coding-assistance": \(input\) => \{/);
});

test("coding assistance owns code generation and optional public technical research", async () => {
  const [chat, dispatch] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);
  const handlerStart = chat.indexOf("const executeCodingAssistanceCapability = async");
  const pipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  const publicResearchStart = chat.indexOf("const executePublicResearchCapability = async", pipelineStart);
  assert.ok(handlerStart >= 0 && pipelineStart > handlerStart && publicResearchStart > pipelineStart,
    "Coding assistance must be a dedicated handler outside the shared completion pipeline.");
  const handler = chat.slice(handlerStart, pipelineStart);
  const sharedPipeline = chat.slice(pipelineStart, publicResearchStart);

  assert.match(chat, /"entity-core-coding-assistance": \(input\) => \{\s*setActiveCapabilityIdentity\(input\);\s*return executeCodingAssistanceCapability\(input\);\s*\}/);
  assert.match(handler, /const executeCodingAssistanceCapability = async \(input: UniversalEntityExecutorInput\) =>/);
  assert.match(dispatch, /capabilityId: "general\.coding-assistance"[\s\S]*?executorId: "entity-core-coding-assistance"[\s\S]*?agentId: "commander"/);
  assert.match(handler, /taskCapability !== "general\.coding-assistance"/);
  assert.match(handler, /domain !== "general"/);
  assert.match(handler, /!codeAssistanceRequested/);
  assert.match(handler, /connectorIntent/);
  assert.match(handler, /attachmentsForPrompt\.length/);
  assert.match(handler, /shouldResearch/);
  assert.match(handler, /getSavedCheckpoint\("public-search"\)/);
  assert.match(handler, /let reusedCompletedPublicSearch = false/);
  assert.match(handler, /reusedCompletedPublicSearch = true/);
  assert.match(handler, /runPublicResearch\(userText, input\.signal\)/);
  assert.match(handler, /getSavedCheckpoint\("evidence-ledger"\)/);
  assert.match(handler, /savedEvidence\?\.status === "completed"[\s\S]*?!shouldResearch \|\| reusedCompletedPublicSearch/);
  assert.match(handler, /appendRetrievedSourceEvidence\(activeState, research\.sources\)/);
  assert.match(handler, /const modelStatus = await sharedEntityCoreModelCentre\.getStatus\(\)/);
  assert.ok(handler.includes("if (!isEntityCoreModelStatusReady(modelStatus))"));
  assert.match(handler, /Waiting for the user to load the shared local model before generating or reviewing code/);
  assert.match(handler, /No code was executed, no local file was changed and no repository write was made/);
  assert.match(handler, /retrieveEntityRelevantMemories\(activeState, userText, 5\)/);
  assert.match(handler, /working\.messages\.slice\(-10\)/);
  assert.match(handler, /CHAT_SYSTEM_PROMPT \+ "\\n\\n" \+ CODE_ASSISTANCE_SYSTEM_PROMPT/);
  assert.match(handler, /sharedEntityCoreModelCentre\.generateStreaming/);
  assert.match(handler, /maxTokens: 768/);
  assert.match(handler, /const reply = parseModelReply\(generated\.content\)/);
  assert.match(handler, /sources: responseSources/);
  assert.match(handler, /taskId: activeTask\.taskId/);
  assert.match(handler, /modelId: typeof generated\.modelId === "string" \? generated\.modelId : null/);
  assert.match(handler, /usage: generated/);
  assert.match(handler, /coding-assistance result was saved to the originating conversation/);
  const codingWaitTrace = handler.indexOf("Coding assistance is waiting for an explicitly loaded local model");
  const codingWaitMessage = handler.indexOf("I have your coding request, but a generative model is not loaded");
  assert.ok(codingWaitTrace >= 0 && codingWaitMessage > codingWaitTrace,
    "Coding wait trace must be persisted before its assistant response is visible.");
  assert.doesNotMatch(handler, /runStockIntelligenceResearch|runWorldBankResearch|runEntityConnectorRead|analyzeEntityDocument|CODE_EXECUTION|child_process|spawn\(/);
  assert.match(sharedPipeline, /taskCapability === "general\.coding-assistance"/);
  assert.ok(
    sharedPipeline.includes("content: codeAssistanceRequested")
      && sharedPipeline.includes("CODE_ASSISTANCE_SYSTEM_PROMPT"),
    "Uploaded source reviews handled by the local-document executor must retain the read-only coding prompt.",
  );
});

test("general conversation assistance is an independent Commander handler with explicit local-model fallback", async () => {
  const [chat, dispatch] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);
  const handlerStart = chat.indexOf("const executeGeneralAssistanceCapability = async");
  const codingHandlerStart = chat.indexOf("const executeCodingAssistanceCapability = async", handlerStart);
  const pipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  const publicResearchStart = chat.indexOf("const executePublicResearchCapability = async", pipelineStart);
  assert.ok(handlerStart >= 0 && codingHandlerStart > handlerStart && pipelineStart > codingHandlerStart && publicResearchStart > pipelineStart,
    "General conversation assistance must have a bounded dedicated handler outside the shared completion pipeline.");
  const handler = chat.slice(handlerStart, codingHandlerStart);
  const sharedPipeline = chat.slice(pipelineStart, publicResearchStart);

  assert.match(chat, /"entity-core-general-assistance": \(\) => executeGeneralAssistanceCapability\(\)/);
  assert.match(dispatch, /capabilityId: "general\.conversation-assistance"[\s\S]*?executorId: "entity-core-general-assistance"[\s\S]*?agentId: "commander"/);
  assert.match(handler, /taskCapability !== "general\.conversation-assistance"/);
  assert.match(handler, /domain !== "general"/);
  assert.match(handler, /shouldResearch/);
  assert.match(handler, /connectorIntent/);
  assert.match(handler, /attachmentsForPrompt\.length/);
  assert.match(handler, /codeAssistanceRequested/);
  assert.match(handler, /const modelStatus = await sharedEntityCoreModelCentre\.getStatus\(\)/);
  assert.ok(handler.includes("if (!isEntityCoreModelStatusReady(modelStatus))"));
  assert.match(handler, /Waiting for the user to load the shared local model/);
  assert.match(handler, /I have not invented an answer/);
  assert.match(handler, /retrieveEntityRelevantMemories\(activeState, userText, 5\)/);
  assert.match(handler, /working\.messages\.slice\(-10\)/);
  assert.match(handler, /role: "system", content: CHAT_SYSTEM_PROMPT/);
  assert.match(handler, /sharedEntityCoreModelCentre\.generateStreaming/);
  assert.match(handler, /const reply = parseModelReply\(generated\.content\)/);
  assert.match(handler, /taskId: activeTask\.taskId/);
  assert.match(handler, /modelId: typeof generated\.modelId === "string" \? generated\.modelId : null/);
  assert.match(handler, /usage: generated/);
  assert.match(handler, /general-assistance result was saved to the originating conversation/);
  const generalWaitTrace = handler.indexOf("General conversation is waiting for an explicitly loaded local model");
  const generalWaitMessage = handler.indexOf("I have your request, but a generative model is not loaded");
  assert.ok(generalWaitTrace >= 0 && generalWaitMessage > generalWaitTrace,
    "General-assistance wait trace must be persisted before its assistant response is visible.");
  assert.doesNotMatch(handler, /runPublicResearch|runStockIntelligenceResearch|runWorldBankResearch|runEntityConnectorRead|analyzeEntityDocument/);
  assert.doesNotMatch(handler, /CODE_ASSISTANCE_SYSTEM_PROMPT/);

  assert.match(sharedPipeline, /taskCapability === "general\.conversation-assistance"/);
  assert.doesNotMatch(sharedPipeline, /retrieveEntityRelevantMemories\(activeState, userText, 5\)[\s\S]*?general conversation/);
  const parserStart = chat.indexOf("function parseModelReply");
  const parserEnd = chat.indexOf("\n}", parserStart);
  const parser = chat.slice(parserStart, parserEnd);
  assert.match(parser, /const text = raw\.trim\(\)/);
  assert.match(parser, /return \{ answer: text, needs: \[\], followUpQuestion: "" \}/,
    "Plain-text local-model output remains a deterministic parsing fallback; it is not an offline factual fallback.");
});

test("Entity Core standard Quant receipts are isolated to the currently signed-in account", async () => {
  const [chat, store] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /const session = await neonClient\.auth\.getSession\(\)/);
  assert.match(chat, /accountId: benchmarkAccountId!/);
  assert.match(chat, /accountId: persistedTask\.canonicalAccountId/);
  assert.match(chat, /accountId: verification\.accountId/);
  assert.match(store, /input\.artifact\.accountId !== input\.accountId/);
  assert.match(store, /input\.riskReview\.accountId !== input\.accountId/);
  assert.match(store, /\.index\("accountId"\)\.getAll\(input\.accountId\)/);
  assert.match(store, /item\.accountId === input\.accountId/);
});

test("Finance & News enforces Data Scout → source Risk → Quant → Quant-output Risk → Commander", async () => {
  const [chat, dispatch] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);
  const dataScoutStart = chat.indexOf("const executeFinanceNewsDataScoutCapability = async");
  const quantStart = chat.indexOf("const executeFinanceNewsQuantCapability = async");
  const sourceRiskStart = chat.indexOf("const executeFinanceNewsRiskAuditCapability = async");
  const quantRiskStart = chat.indexOf("const executeFinanceNewsQuantRiskAuditCapability = async");
  const commanderStart = chat.indexOf("const executeFinanceNewsSynthesisCapability = async");
  const uxReviewStart = chat.indexOf("const executeFinanceNewsUxReviewCapability = async");
  const reportRiskStart = chat.indexOf("const executeFinanceNewsCommanderRiskAuditCapability = async");
  const publishStart = chat.indexOf("const executeFinanceNewsPublishCapability = async");
  const pipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  const publicResearchStart = chat.indexOf("const executePublicResearchCapability = async", pipelineStart);
  assert.ok(dataScoutStart >= 0 && quantStart > dataScoutStart && sourceRiskStart > quantStart
    && quantRiskStart > sourceRiskStart && commanderStart > quantRiskStart
    && uxReviewStart > commanderStart && reportRiskStart > uxReviewStart
    && publishStart > reportRiskStart
    && pipelineStart > commanderStart && publicResearchStart > pipelineStart,
  "Finance & News handlers must keep the source Risk gate before Quant and a separate Quant-output Risk gate before Commander.");
  const dataScout = chat.slice(dataScoutStart, quantStart);
  const quant = chat.slice(quantStart, sourceRiskStart);
  const sourceRisk = chat.slice(sourceRiskStart, quantRiskStart);
  const quantRisk = chat.slice(quantRiskStart, commanderStart);
  const commander = chat.slice(commanderStart, pipelineStart);
  const sharedPipeline = chat.slice(pipelineStart, publicResearchStart);

  assert.ok(chat.includes('"entity-core-finance-news": (input) => {'));
  assert.ok(chat.includes("return executeFinanceNewsDataScoutCapability(input);"));
  assert.ok(dataScout.includes("runPublicResearch(userText, input.signal)"));
  assert.ok(dataScout.includes("runWorldBankResearch(userText, input.signal)"));
  assert.ok(dataScout.includes("runStockIntelligenceResearch(userText, input.signal)"));
  assert.ok(dataScout.includes('getSavedCheckpoint("instrument-research")'));
  assert.ok(dataScout.includes("quantitativeReviewMaterial: instrument.quantitativeReviewMaterial"));
  assert.ok(dataScout.includes("financeResearchResult = research"));
  assert.ok(dataScout.includes('"data-scout-agent-output"')
    && dataScout.includes("dataScoutSynthesis,")
    && dataScout.includes("sources: research.sources"),
  "Data Scout must persist its exact source manifest and synthesis before handing the output to Risk.");
  assert.ok(chat.includes("sources: savedOutput.sources")
    && chat.includes("dataScoutSynthesis: savedOutput.dataScoutSynthesis"),
  "The dispatcher must return the checkpointed Data Scout output, not rebuild it from mutable in-memory state.");

  assert.ok(quant.includes("isInstrumentResearchQuery(userText)"));
  assert.ok(quant.includes("sourceProvenanceStatus !== \"passed\""));
  assert.ok(quant.includes("researchAuditResult"));
  assert.ok(quant.includes("runQuantStrategistModelSynthesis("));
  assert.equal(quant.includes("runStockIntelligenceResearch(userText)"), false,
    "Quant must not fetch a new unreviewed source set after Risk.");

  for (const item of [
    "normalizeFinanceNewsSources(financeResearchResult.sources)",
    "sourceClaimsIndependentlyVerified: false",
    "appendRetrievedSourceEvidence(activeState, acceptedSources)",
    "researchAuditResult =",
  ]) assert.ok(sourceRisk.includes(item), "Source Risk stage must own " + item);
  assert.ok(chat.includes('sourceProvenanceStatus: "passed"'),
    "The canonical Data Scout Risk step output must expose its passed provenance result.");
  assert.ok(chat.includes('taskDisposition: "completed"')
    && chat.includes("evidenceRefs: researchAuditResult.evidenceMemoryIds"),
  "The Data Scout Risk result must satisfy the dispatcher verification contract with saved evidence-memory IDs.");
  assert.ok(chat.includes('"data-scout-agent-output"')
    && chat.includes("sources: savedOutput.sources"),
  "The exact Data Scout source manifest must be persisted and returned for Risk and owner-review reconstruction.");

  for (const item of [
    "reviewEntityCoreQuantitativeOutput(",
    "listEntityModelInvocations({",
    'stored.stepId === "analyze-finance-instrument"',
    "stored.outputHash === quantSynthesis.modelInvocation.outputHash",
    "quantitative-integrity-review",
    "const quantitativeIntegrityReview = reviewEntityCoreQuantitativeOutput(",
    "financeQuantReviewResult = {",
    "reviewEntityCoreQuantSourceSensitivity({",
    "persistedInvocationMatch",
  ]) assert.ok(quantRisk.includes(item), "Quant-output Risk stage must own " + item);

  assert.ok(chat.includes("return input.step.stepId === ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID")
    && chat.includes('|| input.step.stepId === "audit-finance-quantitative-output"'));
  assert.ok(chat.includes("executeFinanceNewsQuantRiskAuditCapability(input)"));
  assert.ok(chat.includes("quantitativeReviewStatus: financeQuantReviewResult.verificationStatus"));
  assert.ok(chat.includes("quantitativeReview: financeQuantReviewResult"));
  assert.ok(dispatch.includes("normalizeQuantitativeSynthesis"));
  assert.ok(dispatch.includes("quantSynthesisBlocked"));
  assert.ok(dispatch.includes("isEntityCoreInstrumentResearchRequest"));
  assert.ok(dispatch.includes("entity-core-finance-news-risk-audit"));

  const sourceNormalizerStart = chat.indexOf("function normalizeFinanceNewsSources");
  const sourceNormalizerEnd = chat.indexOf("\nfunction titleFromQuery", sourceNormalizerStart);
  const sourceNormalizer = chat.slice(sourceNormalizerStart, sourceNormalizerEnd);
  for (const item of [
    "safePublicUrl(source.url)",
    "Date.parse(source.retrievedAt)",
    "seenUrls.has(canonicalUrl)",
  ]) assert.ok(sourceNormalizer.includes(item), "Shared source normalizer must own " + item);

  for (const item of [
    "researchAuditResult",
    "financeQuantReviewResult?.verificationStatus !== \"passed\"",
    "buildFinanceResearchAnswer(userText, research, quantitativeReviewSummary)",
    "requestsCommanderHandoff(userText)",
    'messageType: "handoff"',
    'taskStatus: "waiting-for-approval"',
    "no trade or external financial action was performed",
  ]) assert.ok(commander.toLowerCase().includes(item.toLowerCase()), "Commander stage must own " + item);

  assert.ok(!/runStockIntelligenceResearch|runWorldBankResearch|buildFinanceResearchAnswer|domain === "finance-news"/.test(sharedPipeline));
  assert.ok(sharedPipeline.includes('taskCapability === "finance-news.direct-research"'));
});
test("UX review and local task history use dedicated capability implementations instead of the shared fallback", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const dispatch = await readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8");
  const historyStart = chat.indexOf("const executeTaskHistoryCapability = async");
  const uxStart = chat.indexOf("const executeUxReviewCapability = async");
  const financeStart = chat.indexOf("const executeFinanceNewsDataScoutCapability = async");
  assert.ok(historyStart >= 0 && uxStart > historyStart && financeStart > uxStart);
  const history = chat.slice(historyStart, uxStart);
  const ux = chat.slice(uxStart, financeStart);
  const generalStart = chat.indexOf("const executeGeneralAssistanceCapability = async");
  const finance = chat.slice(financeStart, generalStart);
  const connectorWaitStart = chat.indexOf("const recordConnectorNeedsInput = async");
  const connectorWaitEnd = chat.indexOf("const executeTaskHistoryCapability = async", connectorWaitStart);
  const connectorWait = chat.slice(connectorWaitStart, connectorWaitEnd);
  const pipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  const localStart = chat.indexOf("const executeLocalDocumentCapability = async");
  const pipeline = chat.slice(pipelineStart, localStart);
  const localEnd = chat.indexOf("const executePublicResearchCapability = async", localStart);
  const local = chat.slice(localStart, localEnd);

  assert.match(chat, /"entity-core-task-history": \(\) => executeTaskHistoryCapability\(\)/);
  assert.match(chat, /"entity-core-ux-review": \(\) => executeUxReviewCapability\(\)/);
  assert.match(chat, /const uxObservationForExecution = taskCapability === "general\.first-party-experience-review"/);
  assert.match(chat, /const observation = uxObservationForExecution \?\? "";/);
  assert.match(chat, /entityCoreUxObservation: uxObservationForExecution/);
  assert.match(chat, /This capability requires its dedicated registered handler; the legacy fallback is not permitted/);
  assert.doesNotMatch(chat, /if \(taskTraceReviewRequested\) \{/);
  assert.doesNotMatch(chat, /if \(experienceReviewRequested\) \{/);
  assert.match(dispatch, /handlers\[definition\.executorId\] \?\? executeCapability/);
  assert.match(dispatch, /Capability handler references an unregistered executor/);

  assert.ok(
    history.indexOf("Task history report is ready for the originating conversation.")
      >= 0
      && history.indexOf("Task history report is ready for the originating conversation.")
        < history.indexOf("content: answer"),
    "Task-history completion must be persisted before its report is exposed in chat.",
  );
  const uxWait = ux.indexOf("UX review is waiting for sufficient first-party observations.");
  const uxWaitReply = ux.indexOf("content: reason", uxWait);
  const uxDone = ux.indexOf("UX Intelligence prepared the six-dimension observation index");
  const uxResult = ux.indexOf("uxReviewResultRef.current = { observation, review };");
  const riskStart = chat.indexOf("const executeUxReviewRiskAuditCapability = async");
  const riskEnd = chat.indexOf("const executeFinanceNewsDataScoutCapability = async", riskStart);
  const uxRiskAudit = chat.slice(riskStart, riskEnd);
  const riskDone = uxRiskAudit.indexOf("Risk Auditor completed deterministic report-integrity checks");
  const verificationGate = chat.indexOf("Entity Core cannot complete the UX review without a persisted passing Risk Auditor verification.");
  const finalUxReport = chat.indexOf("content: answer", verificationGate);
  const uxRejected = ux.indexOf("UX review is waiting for corrected first-party observations.");
  const uxRejectedReply = ux.indexOf("content: reason +", uxRejected);
  assert.ok(uxWait >= 0 && uxWaitReply > uxWait,
    "UX insufficient-input disposition must precede its chat response.");
  assert.ok(uxResult >= 0 && uxDone > uxResult,
    "UX Intelligence must persist its observation index before the Risk Auditor stage.");
  assert.ok(riskStart > uxStart && riskEnd > riskStart && riskDone >= 0,
    "Risk Auditor must execute as a distinct second UX capability stage.");
  assert.ok(verificationGate > riskStart && finalUxReport > verificationGate,
    "The final UX report must remain gated by a persisted passing Risk Auditor verification.");
  assert.ok(uxRejected >= 0 && uxRejectedReply > uxRejected,
    "UX validation-failure disposition must precede its waiting response.");

  assert.ok(
    connectorWait.indexOf("The connector read did not complete; it is waiting for the account")
      < connectorWait.indexOf("content: reason.join"),
    "Connector blocker state must be persisted before the waiting chat response.",
  );
  assert.ok(
    pipeline.indexOf("This request is waiting for an explicitly loaded local model; collected evidence is preserved.")
      < pipeline.indexOf("content: \"I have your request, but a generative model is not loaded."),
    "Shared research/document/connector model-unavailable state must be persisted before its response.",
  );
  for (const stage of [
    "Local document analysis is waiting for supported files.",
    "A local file failed the registered format or size validation.",
    "Local file intake is waiting for extractable text.",
  ]) {
    const trace = local.indexOf(stage);
    const response = local.indexOf("content: reason", trace);
    assert.ok(trace >= 0 && response > trace,
      "Local document wait stage must precede its chat response: " + stage);
  }

  const nodeHandoffStage = finance.indexOf("The Node Agent OS handoff was saved for Commander review; native owner approval is required before a mission is created, and specialist execution has not started.");
  const browserHandoffStage = finance.indexOf("The Browser Agent OS handoff was saved for Commander review; specialist mission execution has not started.");
  const handoffStage = Math.max(nodeHandoffStage, browserHandoffStage);
  const handoffReply = Math.max(
    finance.indexOf('content: financeHandoffTargetRuntime === "node-agent-os"'),
    finance.indexOf('content: "This request belongs with Finance & News.'),
  );
  const draftStage = finance.indexOf("Commander prepared the Finance & News draft. It remains unpublished until Risk Auditor verifies the exact report against accepted task evidence.");
  const reportRiskReview = finance.indexOf("const executeFinanceNewsCommanderRiskAuditCapability = async");
  const publishStage = finance.indexOf("const executeFinanceNewsPublishCapability = async");
  const verificationReceiptGate = finance.indexOf("const verificationMatchesReceipts", publishStage);
  const reportPublished = finance.indexOf("Commander published the Finance & News report after the exact Risk Auditor verification was persisted.", publishStage);
  const reportReply = finance.indexOf("const message = createEntityChatMessage", publishStage);
  const reportPersisted = finance.indexOf("Risk-approved Finance & News report was saved to the originating conversation.", reportReply);
  assert.ok(handoffStage >= 0 && handoffReply > handoffStage,
    "Finance Commander handoff disposition must be persisted before the chat response.");
  const financeUxStage = finance.indexOf("const executeFinanceNewsUxReviewCapability = async");
  assert.ok(draftStage >= 0 && financeUxStage > draftStage
    && reportRiskReview > financeUxStage && publishStage > reportRiskReview,
    "Commander must prepare an unpublished draft before the independent Risk report review and publish stage.");
  assert.ok(verificationReceiptGate > publishStage && reportPublished > verificationReceiptGate
    && reportReply > reportPublished,
    "Finance report publication and its chat response must remain behind the exact persisted Risk receipt gate.");
  assert.ok(reportPersisted > finance.indexOf("await persist(working);", reportReply),
    "The separate chat-result-saved event must confirm the report after its conversation message is persisted.");
});



test("GitHub and Render use Data Scout intake, Commander draft, Risk review and receipt-bound publication", async () => {
  const [chat, dispatch, connector] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-chat-connectors.ts", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /const executeSelectedConnectorCapability = async \(\s*expectedKind: EntityCoreConnectorProvider,\s*input: UniversalEntityExecutorInput,/);
  assert.match(chat, /const readSelectedConnectorFresh = async/);
  assert.match(chat, /const restoreSelectedConnectorRead = async/);
  assert.match(chat, /const executeSelectedConnectorSynthesisCapability = async/);
  assert.match(chat, /const executeSelectedConnectorCommanderRiskAuditCapability = async/);
  assert.match(chat, /const executeSelectedConnectorPublishCapability = async/);
  assert.match(chat, /createEntityCoreConnectorEvidenceManifest\(expectedKind, connectorRead\)/);
  assert.ok(chat.includes("{ connectorEvidenceManifest },"));
  assert.match(chat, /context no longer matches its Data Scout intake manifest/);
  assert.match(chat, /getPriorConnectorManifest\(priorOutputs, "refresh-selected-resource-for-risk"\)/);
  assert.ok(chat.includes("expectedManifest: freshDataScoutManifest ?? undefined"));
  assert.ok(chat.includes("dataScoutManifest: dataScoutManifest ?? undefined"));
  assert.match(chat, /Commander publication requires a persisted passing Risk Auditor verification/);
  assert.match(chat, /"entity-core-github-synthesis": \(input\) =>/);
  assert.match(chat, /"entity-core-render-synthesis": \(input\) =>/);
  assert.match(chat, /"entity-core-github-commander-risk-audit": \(input\) =>/);
  assert.match(chat, /"entity-core-render-commander-risk-audit": \(input\) =>/);
  assert.match(chat, /"entity-core-github-publish": \(input\) =>/);
  assert.match(chat, /"entity-core-render-publish": \(input\) =>/);
  const readHandlerStart = chat.indexOf("const executeSelectedConnectorCapability");
  const readHandlerEnd = chat.indexOf("const executeSelectedConnectorSynthesisCapability", readHandlerStart);
  assert.ok(readHandlerStart >= 0 && readHandlerEnd > readHandlerStart);
  assert.doesNotMatch(chat.slice(readHandlerStart, readHandlerEnd), /executeConversationCompletionPipeline/);
  const riskHandlerStart = chat.indexOf("const executeSelectedConnectorCommanderRiskAuditCapability");
  const publishHandlerStart = chat.indexOf("const executeSelectedConnectorPublishCapability", riskHandlerStart);
  assert.ok(riskHandlerStart >= 0 && publishHandlerStart > riskHandlerStart);
  assert.doesNotMatch(chat.slice(riskHandlerStart, publishHandlerStart), /readSelectedConnectorFresh|runEntityGithubReadOnly|runEntityRenderReadOnly/);
  assert.match(chat, /connectorReadResult = null;\s*connectorEvidenceManifest = null;\s*const connectorRead = await readSelectedConnectorFresh/);
  assert.match(chat, /if \(connectorIntent !== expectedKind\)/);
  assert.match(chat, /runEntityGithubReadOnly\(connectorQuery, \{ accessToken \}\)/);
  assert.match(chat, /runEntityRenderReadOnly\(connectorQuery, \{ accessToken \}\)/);
  assert.match(connector, /export async function runEntityGithubReadOnly/);
  assert.match(connector, /export async function runEntityRenderReadOnly/);
  assert.match(chat, /connectorReadResult = connectorRead/);
  assert.match(chat, /connectorRead\.needsInput\?\.length/);
  assert.match(chat, /const connectorEvidenceSources = connectorReadResult\?\.handled && !connectorReadResult\.needsInput\?\.length/);
  assert.match(chat, /const evidenceSources = \[...research\.sources, ...connectorEvidenceSources\]/);
  assert.match(chat, /Selected-resource report constraints/);
  assert.match(chat, /connectorIntent !== "github" && connectorIntent !== "render"/);
  for (const provider of ["github", "render"]) {
    assert.match(dispatch, new RegExp('capabilityId: "general\\.' + provider + '-readonly"[\\s\\S]*?executorId: "entity-core-' + provider + '-readonly"[\\s\\S]*?agentId: "data-scout"'));
    assert.match(dispatch, /stepId: "read-selected-resource"[\s\S]*?agentId: "data-scout"[\s\S]*?executorId,[\s\S]*?dependsOn: \[\]/);
    assert.match(dispatch, /stepId: "refresh-selected-resource-for-risk"[\s\S]*?agentId: "data-scout"[\s\S]*?executorId,[\s\S]*?dependsOn: \["synthesize-selected-resource-report"\]/);
    assert.match(dispatch, new RegExp('stepId: "audit-selected-resource-report"[\\s\\S]*?agentId: "risk-auditor"[\\s\\S]*?dependsOn: \\["refresh-selected-resource-for-risk"\\]'));
    assert.match(dispatch, new RegExp('stepId: "publish-selected-resource-report"[\\s\\S]*?agentId: "commander"[\\s\\S]*?dependsOn: \\["audit-selected-resource-report"\\]'));
  }
  assert.match(connector, /method: "GET"/);
  assert.match(connector, /The selected resource is not authorized for this account/);
  assert.match(connector, /The selected resource was not found or is no longer shared/);
});

test("chat submission synchronously prevents re-entrant duplicate requests and includes initial persistence in cleanup", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /const submitInFlightRef = useRef\(false\)/);
  assert.match(chat, /if \(busy \|\| submitInFlightRef\.current \|\| !existing\) return/);
  assert.match(chat, /submitInFlightRef\.current = true;\s*setBusy\(true\);/);
  assert.match(chat, /let working: EntityChatConversation = existing;[\s\S]*?try \{[\s\S]*?await acquireEntityTaskExecutionLock\(\{[\s\S]*?const latestConversation = await loadEntityChatConversation\(conversationId\);[\s\S]*?await persist\(working\);/);
  assert.match(chat, /finally \{[\s\S]*?submitInFlightRef\.current = false;[\s\S]*?setBusy\(false\);/);
});

test("the normal chat route still does not claim that planning alone has executed specialists", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /createUniversalEntityTask/);
  assert.doesNotMatch(chat, /Execution plan · |Planned agent roles:|These are planned steps, not completed operations/,
    "Planning is stored for execution and inspection, but is not emitted as an assistant answer.");
  assert.match(chat, /executionPlan: executionPlan\.plan/);
  assert.match(chat, /Only use the separate Commander inbox when the user explicitly asks/);
});


test("chat flushes orchestrator lifecycle events before capability checkpoints and after execution", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /pendingOrchestrationEvents: UniversalEntityExecutionEvent\[\]/);
  assert.match(chat, /const flushOrchestrationEvents = async/);
  assert.match(chat, /if \(event\.type !== "task_planned"\) pendingOrchestrationEvents\.push\(event\)/);
  assert.match(chat, /if \(!activeState\) return;\s*taskState = activeState;\s*await flushOrchestrationEvents\(\);\s*if \(taskState\) activeState = taskState;/);
  assert.match(chat, /type: "capability_progress",[\s\S]*?taskState = activeState;\s*setStreamingText\(summary\);/);
  assert.match(chat, /const dispatchResult = await orchestrator\.execute\(dispatchedTask\.task, \{\s*userInitiated: true,[\s\S]*?\}\);[\s\S]*?await flushOrchestrationEvents\(\);/);
  assert.match(chat, /entityCoreUxObservation: uxObservationForExecution/);
});


test("the originating chat renders its own persisted execution trace", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /const \[entityTaskTrace, setEntityTaskTrace\]/);
  assert.match(chat, /setEntityTaskTrace\(filterEntityCoreTaskTraceByAccount\(next\.taskTrace, persistedState\.tasks, ownerAccountId\)\)/);
  assert.match(chat, /setEntityTaskTrace\(filterEntityCoreTaskTraceByAccount\(state\?\.taskTrace, state\?\.tasks, accountId\)\)/);
  assert.match(chat, /activeTaskIds = useMemo/);
  assert.match(chat, /entityTaskTrace\s*\.filter\(\(event\) => activeTaskIds\.has\(event\.taskId\)\)/);
  assert.match(chat, /aria-label="Task execution trace"/);
  assert.match(chat, /event\.orchestrationEventType \?\? event\.eventType/);
  assert.match(chat, /event\.agentId, event\.stepId, event\.toolId/);
});


test("interrupted tasks can be resumed only from their originating chat and require missing local files to be reattached", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const core = await readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8");
  assert.match(chat, /resumeInterruptedEntityTask/);
  assert.match(chat, /heartbeatEntityTaskExecution/);
  assert.match(chat, /interruptUnfinishedEntityTasks\(state, new Date\(\), undefined, executionSessionId, true\)/);
  assert.match(chat, /window\.setInterval\(\(\) =>/);
  assert.match(chat, /interruptUnfinishedEntityTasks\(state, new Date\(\), undefined, executionSessionId, false\)/);
  assert.match(chat, /const ENTITY_CHAT_DOCUMENT_EXECUTION_SESSION_ID = createEntityChatDocumentExecutionSessionId\(\)/);
  assert.doesNotMatch(chat, /sessionStorage\.getItem\(ENTITY_CHAT_EXECUTION_SESSION_KEY\)/);
  assert.match(chat, /setInterval\(checkStaleExecutionLeases, 30_000\)/);
  assert.match(chat, /executionSessionId,/);
  assert.match(chat, /submit = useCallback\(async \(event\?: FormEvent<HTMLFormElement>, resumeTaskId\?: string, queryOverride\?: string\)/);
  assert.match(chat, /resumeCandidate\.conversationId !== conversationId/);
  assert.match(chat, /resumeCandidate\.status !== "interrupted"/);
  assert.match(chat, /Reattach the original local file\(s\) before resuming this task/);
  assert.match(chat, /The original user request is missing from this conversation/);
  assert.match(chat, /missingOriginalRequest \|\| missingFileNames\.length > 0/);
  assert.match(chat, /aria-label="Interrupted task recovery"/);
  assert.match(chat, /onClick=\{\(\) => void submit\(undefined, task\.taskId\)\}/);
  assert.match(chat, /disabled=\{busy \|\| loadingEntityState \|\| missingOriginalRequest \|\| missingFileNames\.length > 0\}/);
  assert.match(chat, /loadingEntityState \? "Recovering…" : busy \? "Working…" : "Resume task"/);
  assert.match(chat, /Automatic replay is disabled to avoid creating duplicate handoffs/);
  assert.match(core, /ENTITY_MAX_TASK_RESUMES = 3/);
  assert.match(core, /ENTITY_RESUMABLE_READ_ONLY_CAPABILITIES/);
  assert.match(core, /Only interrupted tasks can be resumed through recovery/);
  assert.match(core, /This task can only be resumed from its originating conversation/);
});


test("the chat reuses completed public search and evidence checkpoints for an unchanged request", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const core = await readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8");
  assert.match(chat, /fingerprintEntityCapabilityInput\(activeTask\.query, attachmentsForPrompt\)/,
    "capability checkpoint fingerprints must follow the exact active root or child task input");
  assert.match(chat, /getSavedCheckpoint\("public-search"\)/);
  assert.match(chat, /savedSearch\?\.status === "completed" && savedSearch\.output\?\.sources/);
  assert.match(chat, /Reused .* source lead\(s\) from the completed checkpoint/);
  assert.match(chat, /getSavedCheckpoint\("evidence-ledger"\)/);
  assert.match(chat, /savedEvidence\?\.status === "completed"/);
  assert.match(chat, /Reused .* previously saved evidence item\(s\)/);
  assert.match(core, /recordEntityTaskCapabilityCheckpoint/);
  assert.match(core, /getEntityTaskCapabilityCheckpoint/);
  assert.match(core, /inputChanged = Boolean\(task\.capabilityInputFingerprint/);
});

test("Entity Core skills use the concrete executor map, not hard-coded handler availability flags", async () => {
  const [chat, skills] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-skills.ts", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /const capabilityHandlerImplementations: Record<string,/);
  assert.match(chat, /handlers: capabilityHandlerImplementations/);
  assert.match(chat, /const registeredExecutorIds = Object\.keys\(capabilityHandlerImplementations\)/);
  assert.match(chat, /getEntityCoreToolContracts\(capabilities, registeredExecutorIds\)/);
  assert.match(chat, /getEntityCoreSkills\(capabilities, registeredExecutorIds\)/);
  assert.doesNotMatch(chat, /chatWithLocalModel:\s*true|readConnectedApps:\s*false/);
  assert.match(skills, /requiredExecutorIds: readonly string\[\]/);
  assert.match(skills, /definition\.requiredExecutorIds\.every\(\(executorId\) => registeredExecutors\.has\(executorId\)\)/);
});

test("main chat acquires an origin-scoped cross-tab lock before task mutation and executor dispatch", async () => {
  const [chat, lock] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-execution-lock.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /acquireEntityTaskExecutionLock/);
  const submitStart = chat.indexOf("const submit = useCallback(async (event?: FormEvent<HTMLFormElement>, resumeTaskId?: string, queryOverride?: string)");
  const submitTry = chat.indexOf("try {", submitStart);
  const profileLock = chat.indexOf("await acquireEntityTaskExecutionLock({", submitTry);
  const latestConversationRead = chat.indexOf("await loadEntityChatConversation(conversationId)", profileLock);
  const firstTranscriptWrite = chat.indexOf("await persist(working);", submitTry);
  assert.ok(submitStart >= 0 && submitTry > submitStart && profileLock > submitTry
    && latestConversationRead > profileLock && firstTranscriptWrite > latestConversationRead,
    "The profile-wide execution lock must be acquired before reloading the latest transcript and writing the next message.");
  assert.match(chat, /pendingRecord && \(!pendingTask \|\| pendingTask\.taskId !== pendingRecord\.taskId\)/);
  const submitEnd = chat.indexOf("const reviewTaskWithEvolution = useCallback", submitStart);
  const submitSegment = chat.slice(submitStart, submitEnd);
  assert.equal((submitSegment.match(/await acquireEntityTaskExecutionLock\(/g) ?? []).length, 1,
    "One browser-profile lock must cover the complete submit lifecycle.");

  const startupEffect = chat.indexOf("window.addEventListener(ENTITY_STATE_CHANGED_EVENT");
  const visibleHydration = chat.indexOf("const visibleState = await loadEntityState()", startupEffect);
  const startupLock = chat.indexOf("recoveryLock = await acquireEntityTaskExecutionLock(", startupEffect);
  const lockedReload = chat.indexOf("const state = await loadEntityState()", startupLock);
  const startupInterrupt = chat.indexOf("interruptUnfinishedEntityTasks(state, new Date(), undefined, executionSessionId, true)", lockedReload);
  assert.ok(startupEffect >= 0 && visibleHydration > startupEffect && startupLock > visibleHydration
    && lockedReload > startupLock && startupInterrupt > lockedReload,
    "Startup may hydrate read-only state first, but must acquire the profile lock and reload before examining or mutating task states.");

  const staleWatcher = chat.indexOf("const checkStaleExecutionLeases =");
  const staleLock = chat.indexOf("recoveryLock = await acquireEntityTaskExecutionLock({", staleWatcher);
  const staleInterrupt = chat.indexOf("interruptUnfinishedEntityTasks(state, new Date(), undefined, executionSessionId, false)", staleLock);
  assert.ok(staleWatcher >= 0 && staleLock > staleWatcher && staleInterrupt > staleLock,
    "The periodic stale-task watcher must acquire the profile lock before interrupting stale leases.");

  const missionSyncStart = chat.indexOf("const synchronizeAcceptedFinanceHandoffs = useCallback");
  const missionInboxRead = chat.indexOf('"/messages?system=entity-core&limit=150"', missionSyncStart);
  const missionAgentRead = chat.indexOf("await agentClient.health()", missionSyncStart);
  const missionLock = chat.indexOf("syncLock = await acquireEntityTaskExecutionLock", missionSyncStart);
  const missionReload = chat.indexOf("const currentState = await loadEntityState() ?? loadedState;", missionSyncStart);
  assert.ok(missionSyncStart >= 0 && missionInboxRead > missionSyncStart && missionAgentRead > missionInboxRead
    && missionLock > missionAgentRead && missionReload > missionLock,
    "Finance mission reconciliation must fetch remote state before taking the profile lock, then reload local state under the lock before writing.");
  const missionRefresh = chat.indexOf("const refreshMissionProgress =");
  const missionRefreshCall = chat.indexOf("synchronizeAcceptedFinanceHandoffs()", missionRefresh);
  const missionRefreshEnd = chat.indexOf("const client = getBrowserCoordinationBusClient()", missionRefresh);
  assert.ok(missionRefresh >= 0 && missionRefreshCall > missionRefresh && missionRefreshEnd > missionRefreshCall);
  assert.doesNotMatch(chat.slice(missionRefresh, missionRefreshEnd), /acquireEntityTaskExecutionLock/,
    "The refresh callback must not hold the profile lock across the synchronizer's network reads.");

  const evolutionStart = chat.indexOf("const reviewTaskWithEvolution = useCallback");
  const evolutionLock = chat.indexOf("reviewLock = await acquireEntityTaskExecutionLock({", evolutionStart);
  const evolutionRead = chat.indexOf("const sourceState = entityStateRef.current ?? await loadEntityState()", evolutionLock);
  assert.ok(evolutionStart >= 0 && evolutionLock > evolutionStart && evolutionRead > evolutionLock,
    "Evolution workspace review must acquire the profile lock before reading and writing shared Entity Core state.");
  assert.match(chat.slice(evolutionStart), /if \(reviewLock\)[\s\S]*?await reviewLock\.release\(\)/);
  assert.match(chat, /setLoadingEntityState\(false\)/);
  assert.match(chat, /loadingHistory \|\| loadingEntityState/);
  assert.match(chat, /if \(executionLockError\)[\s\S]*?setEntityAgentWorkspaces\(filterEntityCoreAgentWorkspaces\(latestState\.agentWorkspaces, ownerAccountId\)\)[\s\S]*?return;/);
  assert.match(chat, /if \(!persistence\.supported\)[\s\S]*?agent checkpoint or workspace could not be durably saved/);
  assert.match(chat, /if \(!result\.supported\)\s*\{[\s\S]*?durable browser storage is unavailable/);
  assert.match(chat, /if \(releaseExecutionLock\)[\s\S]*?await release\(\)/);
  assert.match(chat, /await loadEntityState\(\)[\s\S]*?latestTask = latestState\?\.tasks\?\.find[\s\S]*?setEntityAgentWorkspaces\(filterEntityCoreAgentWorkspaces\(latestState\.agentWorkspaces, ownerAccountId\)\)/);
  assert.match(lock, /waitForAvailable \? \{\} : \{ ifAvailable: true \}/);
  assert.match(lock, /darkfinmo:entity-core:browser-profile-execution/);
  assert.match(lock, /if \(!lockManager[\s\S]*?no task execution was started/i);
  assert.match(lock, /already_running/);
});

test("canonical outbox recovery and startup hydration serialize all snapshot writes through the profile lock", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const outboxStart = chat.indexOf("const flushCanonicalOutbox = async");
  const outboxEnd = chat.indexOf("const onSignedIn = () =>", outboxStart);
  assert.ok(outboxStart >= 0 && outboxEnd > outboxStart);
  const outbox = chat.slice(outboxStart, outboxEnd);
  const outboxLock = outbox.indexOf("await acquireEntityTaskExecutionLock");
  const outboxLoad = outbox.indexOf("await loadEntityState()");
  assert.ok(outboxLock >= 0 && outboxLoad > outboxLock,
    "Canonical outbox recovery must claim the shared profile lock before loading a writable snapshot.");
  assert.match(outbox, /waitForAvailable: true/);
  assert.match(outbox, /entityStateRef\.current = state/);
  assert.match(outbox, /await outboxLock\.release\(\)/);
  assert.match(outbox, /finally/);

  const startupStart = chat.indexOf("window.addEventListener(ENTITY_STATE_CHANGED_EVENT");
  const startupEnd = chat.indexOf("void listEntityChatConversations()", startupStart);
  const startup = chat.slice(startupStart, startupEnd);
  const visibleHydration = startup.indexOf("const visibleState = await loadEntityState()");
  const startupLock = startup.indexOf("recoveryLock = await acquireEntityTaskExecutionLock(");
  const recoveryRead = startup.indexOf("const state = await loadEntityState()", startupLock);
  const recoveryMutation = startup.indexOf("interruptUnfinishedEntityTasks(state", recoveryRead);
  assert.ok(visibleHydration >= 0 && startupLock > visibleHydration
    && recoveryRead > startupLock && recoveryMutation > recoveryRead,
    "Startup may hydrate read-only state before waiting, but must reload under the profile lock before recovery writes.");
  assert.match(startup, /waitForAvailable: true/);
});

test("startup recovery, stale-task repair, mission sync and Evolution reviews share the profile lock", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const startup = chat.slice(
    chat.indexOf("window.addEventListener(ENTITY_STATE_CHANGED_EVENT"),
    chat.indexOf("void listEntityChatConversations()", chat.indexOf("window.addEventListener(ENTITY_STATE_CHANGED_EVENT")),
  );
  const startupLock = startup.indexOf("await acquireEntityTaskExecutionLock");
  const startupInterrupt = startup.indexOf("interruptUnfinishedEntityTasks(");
  const startupRelease = startup.indexOf("await recoveryLock.release()");
  const startupMissionSync = startup.indexOf("synchronizeAcceptedFinanceHandoffs(recovered)");
  assert.ok(startupLock >= 0 && startupInterrupt > startupLock && startupRelease > startupInterrupt
    && startupMissionSync > startupRelease,
    "Startup must lock local recovery writes, release that lock, and only then start optional cross-runtime handoff reads.");
  assert.match(startup, /already_running[\s\S]*?applyEntityState\(recovered\)/);
  assert.match(startup, /setLoadingEntityState\(false\)/);

  const staleStart = chat.indexOf("const checkStaleExecutionLeases =");
  const staleEnd = chat.indexOf("const timer = window.setInterval(checkStaleExecutionLeases", staleStart);
  const staleWatcher = chat.slice(staleStart, staleEnd);
  assert.ok(staleWatcher.indexOf("await acquireEntityTaskExecutionLock") >= 0);
  assert.ok(staleWatcher.indexOf("await acquireEntityTaskExecutionLock") < staleWatcher.indexOf("interruptUnfinishedEntityTasks"));
  assert.match(staleWatcher, /already_running/);

  const refreshStart = chat.indexOf("const refreshMissionProgress =");
  const refreshEnd = chat.indexOf("const client = getBrowserCoordinationBusClient()", refreshStart);
  const missionRefresh = chat.slice(refreshStart, refreshEnd);
  assert.doesNotMatch(missionRefresh, /await acquireEntityTaskExecutionLock/,
    "The refresh callback must not hold a profile lock while waiting on remote services.");
  const synchronizerStart = chat.indexOf("const synchronizeAcceptedFinanceHandoffs = useCallback");
  const synchronizerEnd = chat.indexOf("\n\n  const persist =", synchronizerStart);
  const synchronizer = chat.slice(synchronizerStart, synchronizerEnd);
  assert.ok(synchronizer.indexOf("await agentClient.health()") < synchronizer.indexOf("syncLock = await acquireEntityTaskExecutionLock"));
  assert.ok(synchronizer.indexOf("syncLock = await acquireEntityTaskExecutionLock") < synchronizer.indexOf("persistSharedEntityState(next)"));

  const evolutionStart = chat.indexOf("const reviewTaskWithEvolution = useCallback");
  const evolutionEnd = chat.indexOf("const onDrop =", evolutionStart);
  const evolution = chat.slice(evolutionStart, evolutionEnd);
  assert.ok(evolution.indexOf("await acquireEntityTaskExecutionLock") >= 0);
  assert.ok(evolution.indexOf("await acquireEntityTaskExecutionLock") < evolution.indexOf("const sourceState ="));
  assert.match(evolution, /await reviewLock\.release\(\)/);
});

test("the legacy Autonomous Entity Console uses the same profile lock for all shared-state mutation paths", async () => {
  const consoleSource = await readFile(new URL("../src/autonomous-entity-console.tsx", import.meta.url), "utf8");
  assert.match(consoleSource, /acquireEntityTaskExecutionLock/);
  assert.match(consoleSource, /if \(!saved\.supported\)/);
  assert.doesNotMatch(consoleSource, /void saveEntityState\(next\)/);
  for (const [startMarker, endMarker, label] of [
    ["const submitEntityTask = useCallback", "const analyzeLocalDocument = useCallback", "public research task"],
    ["const analyzeLocalDocument = useCallback", "const reviewFirstPartyUX = useCallback", "local document analysis"],
    ["const reviewFirstPartyUX = useCallback", "const buildLocalResearchBrief = useCallback", "UX review"],
    ["const buildLocalResearchBrief = useCallback", "useEffect(() => {\n    let active = true;", "local-model brief"],
    ["const runCycle = useCallback", "useEffect(() => {\n    if (!state || state.status !== \"running\") return;", "autonomous cycle"],
  ]) {
    const start = consoleSource.indexOf(startMarker);
    const end = consoleSource.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, "Expected " + label + " handler boundaries.");
    const handler = consoleSource.slice(start, end);
    assert.ok(handler.indexOf("await acquireEntityTaskExecutionLock") >= 0, label + " must acquire the profile lock.");
    assert.ok(handler.indexOf("await acquireEntityTaskExecutionLock") < handler.indexOf("await persist("),
      label + " must acquire the profile lock before the first shared-state write.");
    assert.match(handler, /await executionLock\.release\(\)/, label + " must release the profile lock.");
  }
  assert.match(consoleSource, /const start = useCallback[\s\S]*?await acquireEntityTaskExecutionLock[\s\S]*?await persist\(setEntityStatus\(current, "running"\)\)/);
  assert.match(consoleSource, /const pause = useCallback[\s\S]*?await acquireEntityTaskExecutionLock[\s\S]*?await persist\(setEntityStatus\(latest, "paused"\)\)/);
  assert.match(consoleSource, /const runCycle = useCallback\(async \(\): Promise<boolean> =>/);
  assert.match(consoleSource, /return error\.code === "already_running" \? false : true/);
  assert.match(consoleSource, /shouldRetrySoon \? 1_000 : CYCLE_INTERVAL/,
    "A transient profile-lock conflict must retry without waiting for the five-minute autonomy interval.");
});


test("Entity Core closes an accepted linked Finance mission only after creating a verified source terminal receipt", async () => {
  const [chat, entityCore, receiptCorrelation] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-handoff-receipt-correlation.mjs", import.meta.url), "utf8"),
  ]);
  const syncStart = chat.indexOf("const synchronizeAcceptedFinanceHandoffs = useCallback");
  const syncEnd = chat.indexOf("\n  const persist = useCallback", syncStart);
  assert.ok(syncStart >= 0 && syncEnd > syncStart);
  const sync = chat.slice(syncStart, syncEnd);

  assert.match(chat, /createEntityCoreMissionTerminalReceipt/);
  assert.match(receiptCorrelation, /async function createEntityCoreMissionTerminalReceipt/);
  assert.match(sync, /receiptSummary\?\.closeoutAssessment\.ready === true/);
  assert.match(sync, /await createEntityCoreMissionTerminalReceipt\(/);
  assert.match(sync, /terminalReceipt\?\.recordedAtUtc\s*\?\?\s*new Date\(\)\.toISOString\(\)/);
  assert.match(sync, /terminalReceipt/);
  assert.match(sync, /updateEntityTaskMissionProgress\(/);
  assert.match(sync, /transitionEntityTaskRecord\(next, entityTask\.taskId, "completed"/);
  assert.match(sync, /if \(updatedEntityTask\?\.status === "delegated"\)/);
  assert.match(sync, /Entity Core terminal receipt/);
  assert.match(sync, /Hashing or any incomplete closeout must leave the source task delegated/);
  assert.match(entityCore, /A persisted Entity Core terminal mission receipt is immutable/);
  assert.match(entityCore, /complete Risk-verified closeout/);
  assert.match(entityCore, /independently verified execution receipt/);
});

test("Commander rejection and expiry receipts close the originating Entity Core approval task", async () => {
  const [chat, entityCore] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
  ]);
  const syncStart = chat.indexOf("const synchronizeAcceptedFinanceHandoffs = useCallback");
  const syncEnd = chat.indexOf("\n  const persist = useCallback", syncStart);
  assert.ok(syncStart >= 0 && syncEnd > syncStart, "Expected the source-owned Commander handoff reconciliation block.");
  const sync = chat.slice(syncStart, syncEnd);

  assert.match(sync, /message\.senderSystem !== "entity-core"/);
  assert.match(sync, /message\.recipientSystem !== "agent-os"/);
  assert.match(sync, /message\.recipientId !== "commander"/);
  assert.match(sync, /message\.messageType !== "handoff"/);
  assert.match(sync, /message\.status === "completed" && message\.missionRef/);
  assert.match(sync, /message\.status === "rejected" \|\| message\.status === "expired"/);
  assert.match(sync, /message\.status === "expired"/);
  assert.match(sync, /transitionEntityTaskRecord\(next, task\.taskId, "failed"/);
  assert.match(sync, /Commander declined this Finance & News handoff/);
  assert.match(sync, /Commander handoff expired before acceptance/);
  assert.match(sync, /No Agent OS mission was created and no specialist work started/);
  assert.match(sync, /coordinationMessageId: message\.messageId/);
  assert.match(sync, /linkedMissionId: null/);
  assert.match(entityCore, /"waiting-for-approval": \["delegated", "running", "failed", "interrupted", "cancelled"\]/);
  assert.match(sync, /correlateBrowserAgentMissionReceipts/);
  assert.match(sync, /sourceCoordinationMessageId/);
  assert.match(sync, /sourceEntityTaskId/);
  assert.match(sync, /\/handoffs\?limit=250&taskLimit=1000/);
  assert.match(sync, /receiptSummary/);
  assert.match(sync, /A mismatched or incomplete cross-runtime link is not promoted to a verified receipt/);
});

test("Entity Core Quant source sensitivity is bound to captured page hashes and both Risk receipts", async () => {
  const [chat, core, chatStore, candidateModule, pageRetrieval] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-chat-store.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-source-candidates.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-public-page-retrieval.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(chatStore, /pageExcerptSha256\?: string \| null/);
  assert.match(pageRetrieval, /source\.pageExcerptSha256 = await sha256EntityCoreSourceText\(pageExcerpt\)/);
  assert.match(chat, /const quantSourceCandidateReview = await assessEntityCoreQuantSourceCandidates\(acceptedSources\)/);
  assert.match(chat, /createEntityCoreQuantSourceSensitivity\(quantSourceCandidateReview\.candidate\)/);
  assert.match(chat, /reviewEntityCoreQuantSourceSensitivity\(\{/);
  assert.match(chat, /quantSourceCandidateReview: financeResearchResult\.quantSourceCandidateReview/);
  assert.match(chat, /quantSourceSensitivity: financeResearchResult\.quantSourceSensitivity/);
  assert.match(chat, /Source-bound hypothetical sensitivity \(not a forecast\)/);
  assert.match(chat, /Claim truth and source independence remain unassessed/);
  assert.match(core, /pageExcerptSha256: typeof item\.pageExcerptSha256 === "string"/);
  assert.match(core, /normalizeEntityCoreQuantSourceCandidateReview\(value\.quantSourceCandidateReview\)/);
  assert.match(core, /normalizeEntityCoreQuantSourceSensitivity\(value\.quantSourceSensitivity\)/);
  assert.match(candidateModule, /sourcePageHash/);
  assert.match(candidateModule, /claimTruthStatus: "not_assessed"/);
  assert.match(candidateModule, /sourceIndependenceStatus: "not_assessed"/);
  assert.match(candidateModule, /illustrative_sensitivity_not_forecast/);
  assert.match(candidateModule, /Risk Auditor independently re-extracted the hash-bound source candidate/);
});

test("Finance & News UX review checks presentation only and preserves evidence and trading boundaries", () => {
  const report = [
    "Finance & News research report",
    "",
    "Request: Analyze a listed company.",
    "",
    "Instrument and quantitative status",
    "No instrument-level quantitative report was returned for this request.",
    "",
    "Public source leads (not yet independently verified)",
    "1. Issuer filing",
    "Publisher link: https://example.com/filing",
    "",
    "Evidence boundary",
    "Search titles and excerpts are discovery leads, not verified facts. Unavailable market data is not inferred.",
    "Any historical-distribution scenario is experimental and unvalidated, not a calibrated prediction or personalised investment recommendation.",
    "No trade, broker order or external financial transaction was performed.",
  ].join("\n");
  const review = reviewEntityCoreFinanceReportPresentation({
    reportText: report,
    reportSha256: "sha256:" + "a".repeat(64),
    expectedRequest: "Analyze a listed company.",
    acceptedSourceUrls: ["https://example.com/filing"],
    evidenceRefs: ["evidence-1"],
  });
  assert.equal(review.verificationStatus, "passed");
  assert.equal(review.reviewType, "finance-report-presentation-review.v1");
  assert.equal(review.checks.length, 5);
  assert.deepEqual(review.evidenceRefs, ["evidence-1"]);
  assert.match(review.summary, /bounded presentation checks/i);
  const altered = reviewEntityCoreFinanceReportPresentation({
    reportText: report.replace("No trade, broker order or external financial transaction was performed.", ""),
    reportSha256: "sha256:" + "b".repeat(64),
    expectedRequest: "Analyze a listed company.",
    acceptedSourceUrls: ["https://example.com/filing"],
    evidenceRefs: ["evidence-1"],
  });
  assert.equal(altered.verificationStatus, "failed");
  assert.equal(altered.checks.find((item) => item.checkId === "limitations_and_no_trade_boundary_visible").status, "failed");
});

test("Risk Auditor requires UX review bound to the exact Finance & News report and evidence ledger", () => {
  const report = [
    "Finance & News research report",
    "",
    "Request: Analyze a listed company.",
    "",
    "Instrument and quantitative status",
    "No instrument-level quantitative report was returned for this request.",
    "",
    "Public source leads (not yet independently verified)",
    "1. Issuer filing",
    "Publisher link: https://example.com/filing",
    "",
    "Evidence boundary",
    "Search titles and excerpts are discovery leads, not verified facts. Unavailable market data is not inferred.",
    "Any historical-distribution scenario is experimental and unvalidated, not a calibrated prediction or personalised investment recommendation.",
    "No trade, broker order or external financial transaction was performed.",
  ].join("\n");
  const hash = "sha256:" + "c".repeat(64);
  const uxReview = reviewEntityCoreFinanceReportPresentation({
    reportText: report,
    reportSha256: hash,
    expectedRequest: "Analyze a listed company.",
    acceptedSourceUrls: ["https://example.com/filing"],
    evidenceRefs: ["evidence-1"],
  });
  const accepted = verifyEntityCoreFinanceReport({
    commanderReport: { reportText: report, evidenceRefs: ["evidence-1"] },
    expectedReportText: report,
    expectedEvidenceRefs: ["evidence-1"],
    acceptedSourceUrls: ["https://example.com/filing"],
    expectedReportSha256: hash,
    financeReportUxReview: uxReview,
  });
  assert.equal(accepted.verificationStatus, "passed");
  assert.equal(accepted.checks.length, 6);
  assert.equal(accepted.checks.at(-1).checkId, "ux_review_bound_to_exact_report");
  assert.equal(accepted.checks.at(-1).status, "passed");

  const mismatched = verifyEntityCoreFinanceReport({
    commanderReport: { reportText: report, evidenceRefs: ["evidence-1"] },
    expectedReportText: report,
    expectedEvidenceRefs: ["evidence-1"],
    acceptedSourceUrls: ["https://example.com/filing"],
    expectedReportSha256: "sha256:" + "d".repeat(64),
    financeReportUxReview: uxReview,
  });
  assert.equal(mismatched.verificationStatus, "failed");
  assert.equal(mismatched.checks.at(-1).status, "failed");
});

test("Entity Core complex Quant benchmark remains an owner-initiated account-bound task with its own Risk receipt", async () => {
  const [chat, capabilityDispatch, runtime, runtimeTypes, checkpointTypes, store] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-complex-benchmark-runtime.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-complex-benchmark-runtime.d.mts", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-store.ts", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /runEntityCoreQuantComplexBenchmark\(/);
  assert.match(chat, /runEntityCoreQuantComplexBenchmarkRiskAudit\(/);
  assert.match(chat, /entityCoreQuantComplexBenchmark: true/);
  assert.match(chat, /entityCoreQuantComplexBenchmarkSuiteId: "entity-core\.quant-strategist\.finance-news\.complex"/);
  assert.match(chat, /complexity: "complex"/);
  assert.match(chat, /item\.complexity === "complex"/);
  assert.match(chat, /ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID/);
  assert.match(chat, /ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID/);
  assert.match(chat, /recordEntityCoreTaskBenchmarkReceipt\([\s\S]*?complexity: "complex"/);
  assert.match(chat, /Same-runtime Risk receipt: qualified and saved/);
  assert.match(chat, /complex recommendation remains blocked/);
  assert.match(capabilityDispatch, /entity-core-quant-complex-benchmark/);
  assert.match(capabilityDispatch, /reviewQuantComplexBenchmarkArtifact\(/);
  assert.match(capabilityDispatch, /quantComplexBenchmarkRiskBlocked/);
  assert.match(runtime, /entityCoreQuantComplexBenchmarkSuiteId/);
  assert.match(runtime, /ACCOUNT_UUID/);
  assert.match(runtime, /verifyBrowserModelLoaderAttestation/);
  assert.match(runtime, /ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID/);
  assert.match(runtime, /all_five_model_cases_passed/);
  assert.match(runtimeTypes, /complexity: "complex"/);
  assert.match(runtimeTypes, /artifactType: "quant_complex_finance_calculation_benchmark"/);
  assert.match(checkpointTypes, /quantComplexBenchmark\?: Record<string, unknown>/);
  assert.match(checkpointTypes, /quantComplexBenchmarkRiskReview\?: Record<string, unknown>/);
  assert.match(store, /complexity: "standard" \| "complex"/);
  assert.match(store, /input\.complexity !== "standard" && input\.complexity !== "complex"/);
  assert.match(store, /reviewTaskBenchmarkReceipt\(input, expectedProfile/);
  assert.match(store, /input\.artifact\.accountId !== input\.accountId/);
  assert.match(store, /input\.riskReview\.accountId !== input\.accountId/);
  assert.match(store, /TASK_BENCHMARK_RECEIPT_STORE/);
});


test("Entity Core defers document, source-analysis, benchmark, Evolution and report-audit modules until capability use", async () => {
  const [chat, documentParser, documentContract, standardBenchmark, complexBenchmark, quantContract,
    sourceCandidates, sourceHash, evolutionRuntime, evolutionPresentation, main, entityHome, agentDispatch, capabilityDispatch] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-documents.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-document-contract.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-standard-benchmark-runtime.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-complex-benchmark-runtime.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-benchmark-contract.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-quant-source-candidates.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-source-hash.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-evolution-review.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-evolution-presentation.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/main.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-home.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-agent-dispatch.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
  ]);

  const staticImports = chat.match(/^import[\s\S]*?;[ \t]*$/gm) ?? [];
  const runtimeImports = staticImports.filter((statement) => !/^import\s+type\b/.test(statement.trim()));
  for (const modulePath of [
    "./entity-core-documents",
    "./entity-core-quant-standard-benchmark-runtime.mjs",
    "./entity-core-quant-complex-benchmark-runtime.mjs",
    "./entity-core-quant-source-candidates.mjs",
    "./entity-core-source-diversity.mjs",
    "./entity-core-quantitative-review.mjs",
    "./entity-core-evolution-review.mjs",
    "./entity-core-finance-report-audit.mjs",
    "./entity-core-finance-report-ux.mjs",
    "./entity-core-connector-report-audit.mjs",
    "./entity-core-local-document-report-audit.mjs",
    "./entity-core-public-research-report-audit.mjs",
    "./browser-agent-os/model-commissioning",
    "./entity-core-planner.mjs",
    "./entity-core-capability-dispatch.mjs",
    "./entity-core-agent-dispatch.mjs",
    "./entity-core-orchestrator.mjs",
    "./entity-core-finance-summary",
    "./entity-core-experience-review",
    "../shared/business-capability-contract.mjs",
    "../agent-os/model-selection-policy-v4.mjs",
  ]) {
    assert.equal(runtimeImports.some((statement) => statement.includes(modulePath)), false,
      modulePath + " must not be in Entity Core's initial static import graph");
    assert.ok(chat.includes('import("' + modulePath + '")'),
      modulePath + " must have an on-demand call-site import");
  }

  assert.ok(chat.includes('import type { EntityDocumentAnalysis } from "./entity-core-documents";'));
  assert.ok(chat.includes('import { verifyBrowserModelLoaderAttestation } from "./browser-agent-os/model-artifact-identity.mjs";'));
  assert.ok(chat.includes('from "./entity-core-instrument-request.mjs"'));
  assert.ok(chat.includes('import { createEntityCoreOutcomeReport, type EntityCoreOutcomeReportResult } from "./entity-core-outcome-report.mjs";'));
  assert.ok(capabilityDispatch.includes('from "./entity-core-instrument-request.mjs"'));
  assert.ok(chat.includes('verifyEntityCoreLocalDocumentReport,'));
  assert.ok(documentParser.includes('import { ENTITY_DOCUMENT_LIMITS } from "./entity-core-document-contract.mjs";'));
  assert.ok(documentContract.includes("maxOfficeFileBytes: 5 * 1024 * 1024"));
  assert.ok(chat.includes('import { ENTITY_DOCUMENT_LIMITS } from "./entity-core-document-contract.mjs";'));

  assert.ok(standardBenchmark.includes('from "./entity-core-quant-benchmark-contract.mjs"'));
  assert.ok(complexBenchmark.includes('from "./entity-core-quant-benchmark-contract.mjs"'));
  assert.ok(quantContract.includes("run-entity-core-quant-standard-benchmark"));
  assert.ok(quantContract.includes("run-entity-core-quant-complex-benchmark"));
  assert.ok(chat.includes("ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,"));

  assert.ok(sourceCandidates.includes('export { sha256EntityCoreSourceText } from "./entity-core-source-hash.mjs";'));
  assert.ok(sourceHash.includes('subtle.digest("SHA-256"'));
  assert.ok(evolutionRuntime.includes('from "./entity-core-evolution-presentation.mjs"'));
  assert.ok(evolutionPresentation.includes("export function buildEntityCoreEvolutionResearchPrompt"));
  assert.match(main, /const EntityCoreHome = lazy/);
  assert.match(entityHome, /const AutonomousEntityConsole = lazy/);
  for (const modulePath of [
    "./entity-core-quant-standard-benchmark-runtime.mjs",
    "./entity-core-quant-complex-benchmark-runtime.mjs",
    "./entity-core-quantitative-review.mjs",
  ]) {
    assert.equal(agentDispatch.includes('from "' + modulePath + '"'), false,
      modulePath + " must not be statically imported by the generic agent dispatcher");
    assert.ok(agentDispatch.includes('import("' + modulePath + '")'),
      modulePath + " must load only in its matching review step");
  }
});


test("Entity Core Finance & News Risk persists metadata-only source diversity without implying independence", async () => {
  const [chat, checkpointCore, sourceDiversity] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-source-diversity.mjs", import.meta.url), "utf8"),
  ]);
  const financeRiskStart = chat.indexOf("const executeFinanceNewsRiskAuditCapability = async");
  const financeQuantRiskStart = chat.indexOf("const executeFinanceNewsQuantRiskAuditCapability = async", financeRiskStart);
  assert.ok(financeRiskStart >= 0 && financeQuantRiskStart > financeRiskStart);
  const riskHandler = chat.slice(financeRiskStart, financeQuantRiskStart);
  assert.match(riskHandler, /await import\("\.\/entity-core-source-diversity\.mjs"\)/);
  assert.match(riskHandler, /assessEntityCoreSourceDiversity\(acceptedSources\)/);
  assert.match(riskHandler, /sourceDiversitySummary/);
  assert.match(riskHandler, /Page-capture coverage \(not source verification\)/);
  assert.match(riskHandler, /sourceDiversity\.retrievedPageCount/);
  assert.match(riskHandler, /sourceDiversity\.snippetOnlyCount/);
  assert.match(riskHandler, /sourceDiversity\.unclassifiedCount/);
  assert.match(riskHandler, /sourceDiversity,/);
  assert.match(chat, /sourceDiversity\?: EntityCoreSourceDiversity/);
  assert.match(chat, /Page capture coverage \(not source verification\)/);
  assert.match(chat, /retrieved but remain unverified/);
  assert.match(chat, /search-snippet-only/);
  assert.match(riskHandler, /Publisher authenticity, document authorship, editorial independence, claim truth and reuse rights remain unassessed/);
  assert.match(checkpointCore, /sourceDiversity\?: \{/);
  assert.match(checkpointCore, /rawSourceDiversity\.sourceIndependenceStatus === "not_assessed"/);
  assert.match(sourceDiversity, /getFinanceSourceIdentityForUrl/);
  assert.match(sourceDiversity, /sourceIndependenceStatus: "not_assessed"/);
  assert.match(sourceDiversity, /claimTruthStatus: "not_assessed"/);
  assert.match(sourceDiversity, /contentReuseRightsStatus: "not_assessed"/);
  assert.ok(chat.includes("formatEntityCoreSourceDiversitySummary(research.sourceDiversity)"));
  assert.ok(chat.includes("sourceIdentitySummary"));
});


test("Entity Core performs handoff network reads outside the profile lock and commits against a fresh snapshot", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const syncStart = chat.indexOf("const synchronizeAcceptedFinanceHandoffs = useCallback");
  const syncEnd = chat.indexOf("\n\n  const persist =", syncStart);
  assert.ok(syncStart >= 0 && syncEnd > syncStart, "The handoff synchronizer must remain a bounded Entity Core helper.");
  const synchronizer = chat.slice(syncStart, syncEnd);
  const inboxRead = synchronizer.indexOf('"/messages?system=entity-core&limit=150"');
  const missionRead = synchronizer.indexOf('}>("/missions?limit=200")');
  const lockAcquire = synchronizer.indexOf("syncLock = await acquireEntityTaskExecutionLock");
  const freshSnapshot = synchronizer.indexOf("const currentState = await loadEntityState() ?? loadedState;");
  const localPersist = synchronizer.indexOf("persistSharedEntityState(next)");
  const noOpGuard = synchronizer.indexOf("if (!hasInboxTransition && !hasMissionProgressToApply)");
  const noOpReturn = synchronizer.indexOf("return await loadEntityState() ?? loadedState;");
  assert.ok(inboxRead >= 0 && missionRead > inboxRead && noOpGuard > missionRead
    && noOpReturn > noOpGuard && lockAcquire > noOpReturn,
    "Coordination-bus and Browser Agent OS reads must finish before lock acquisition, and no-op refreshes must remain read-only.");
  assert.ok(freshSnapshot > lockAcquire && localPersist > freshSnapshot,
    "The synchronizer must reload the latest Entity Core snapshot under the lock before persisting a reconciliation.");
  assert.match(synchronizer, /finally\s*\{\s*if \(syncLock\)[\s\S]*?await syncLock\.release\(\)/);

  const startupStart = chat.indexOf('taskId: "entity-core-startup-recovery"');
  const startupRelease = chat.indexOf("await recoveryLock.release()", startupStart);
  const startupSync = chat.indexOf("await synchronizeAcceptedFinanceHandoffs(recovered)", startupStart);
  assert.ok(startupStart >= 0 && startupRelease > startupStart && startupSync > startupRelease,
    "Startup recovery must release its local snapshot lock before optional cross-runtime handoff reconciliation.");

  const refreshStart = chat.indexOf("const refreshMissionProgress = () =>");
  const refreshEnd = chat.indexOf("\n    };", refreshStart);
  assert.ok(refreshStart >= 0 && refreshEnd > refreshStart);
  const refresh = chat.slice(refreshStart, refreshEnd);
  assert.doesNotMatch(refresh, /acquireEntityTaskExecutionLock/,
    "Mission refresh must use the synchronizer's short commit lock, not hold a profile lock across remote reads.");
});


test("Entity Core assigns ordered retention priority to final Finance & News checkpoints", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const start = chat.indexOf("const ENTITY_CAPABILITY_STAGE_INDEX");
  const end = chat.indexOf("\n};", start);
  assert.ok(start >= 0 && end > start);
  const stageMap = chat.slice(start, end);
  const stageIndex = (stageId) => {
    const match = stageMap.match(new RegExp('"' + stageId + '"\\s*:\\s*(\\d+)'));
    return match ? Number(match[1]) : null;
  };
  const ux = stageIndex("finance-report-ux-review");
  const risk = stageIndex("commander-report-risk-review");
  const published = stageIndex("finance-report-published");
  const saved = stageIndex("chat-result-saved");
  assert.ok(Number.isInteger(ux) && ux < risk && risk < published && published < saved,
    "UX review, final Risk, publication and saved-chat checkpoints must have distinct ascending retention priorities.");
  assert.ok(saved > 90,
    "Final Finance & News checkpoints must sort after generic stage-90 work under the bounded checkpoint policy.");
});


test("Finance & News Commander executes Data Scout and Risk Auditor as separate bounded child tasks", async () => {
  const [chat, dispatch, taskCore, brief, agentDispatch, stateAdapters] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-capability-dispatch.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/autonomous-entity-core.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-risk-reviewed-child-brief.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-agent-dispatch.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-agent-state-adapters.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(dispatch, /createEntityCoreFinanceNewsChildDispatchPlans/);
  assert.match(dispatch, /dataScoutPlan/);
  assert.match(dispatch, /riskAuditorPlan/);
  assert.match(dispatch, /coordinate-finance-child-tasks/);
  assert.match(chat, /createEntityCoreFinanceNewsChildDispatchPlans\(baseDispatcherPlan\)/);
  assert.match(chat, /createEntityTaskRecord\(taskState, \{/);
  assert.match(chat, /executionPlan: dispatcherPlan as unknown as EntityExecutionPlan/);
  assert.match(chat, /const toRiskBriefTaskRecord = \(task: EntityTaskRecord\)/);
  assert.match(chat, /agentId: step\.agentId \?\? ""/);
  assert.match(chat, /executorId: step\.executorId \?\? ""/);
  assert.match(chat, /parentTaskId,/);
  assert.match(chat, /transitionEntityTaskRecord\(taskState, created\.task\.taskId, "running"/);
  assert.match(chat, /"collect-finance-evidence",\s*"data-scout",\s*"entity-core-finance-news"/);
  assert.match(chat, /"audit-finance-evidence",\s*"risk-auditor",\s*"entity-core-finance-news-risk-audit"/);
  assert.match(chat, /entityCoreReviewedChildTask/);
  assert.match(chat, /executeFinanceNewsRiskAuditCapability\(\s*input\.priorOutputs,\s*input\.context\.entityCoreReviewedChildTask,\s*\)/,
    "Risk Auditor recovery must receive the exact cross-task Data Scout child reference.");
  assert.match(chat, /reviewedChildRecord\?\.stepId !== "collect-finance-evidence"/);
  assert.match(chat, /item\.toolId === "entity-core-finance-news"/);
  assert.match(chat, /const scoutSources = Array\.isArray\(scoutOutput\?\.output\?\.sources\)/,
    "Recovery must reconstruct Risk review from the persisted Data Scout source manifest.");
  assert.match(chat, /scoutOutput\?\.output\?\.quantitativeReviewMaterial/,
    "Recovery must retain the original Data Scout quantitative review material.");
  assert.match(agentDispatch, /reviewedTaskId/);
  assert.match(stateAdapters, /reviewedTaskId/);
  assert.match(stateAdapters, /Cross-task Risk verification requires two completed-scope sibling children/);
  assert.match(chat, /createEntityCoreRiskReviewedChildBrief\(/);
  assert.match(chat, /financeNewsRiskReviewedChildBrief/);
  assert.match(chat, /UX Intelligence requires a completed Commander draft[\s\S]*validated persisted Data Scout\/Risk child brief/);
  assert.match(chat, /appendEntityTaskExecutionEvents\(nextState, taskId, events\)/);
  assert.match(chat, /isAuthorizedTaskStep/);
  assert.match(chat, /parent\?\.status === "running"/);
  assert.match(chat, /persisted\.parentTaskId === trackedTask!\.taskId/);
  assert.match(chat, /const childRoleFor = \(child: EntityTaskRecord\)/);
  assert.match(chat, /const readDirectChildren = \(parent: EntityTaskRecord, state: EntityState\)/);
  assert.match(chat, /agentId === "data-scout" && priorRisk\s*&& matchingChildren\[0\]\?\.status !== "completed"/,
    "A completed Data Scout child with its exact persisted output and invocation receipt must remain reusable when Risk is already present.");
  assert.doesNotMatch(chat, /agentId === "data-scout" && priorRisk\)\s*\{\s*throw new Error\("Commander cannot recover Data Scout after Risk Auditor has already started"\)/,
    "The pre-recovery guard must not reject a completed Data Scout child before the receipt-checked reuse path.");
  assert.match(chat, /childIds\.length > 2/);
  assert.match(chat, /new Set\(childIds\)\.size !== childIds\.length/);
  assert.match(chat, /existingChild\.status !== "interrupted"/);
  assert.match(chat, /resumeInterruptedEntityTask\(/);
  assert.match(chat, /completedChildOutput/);
  assert.match(chat, /serializedOutput\.length > 32_000/);
  assert.match(chat, /resultDisposition === "completed"/);
  assert.match(chat, /completedChildOutput: output/);
  assert.match(taskCore, /parentTask\.status !== "running"/);
  assert.match(taskCore, /parentTask\.parentTaskId/);
  assert.match(taskCore, /canonicalAccountId: parentTask\?\.canonicalAccountId \?\? null/);
  assert.match(brief, /dataScoutTask\.parentTaskId !== parent\.taskId/);
  assert.match(brief, /riskTask\.parentTaskId !== parent\.taskId/);
  assert.match(brief, /reviewedTaskId === scoutTask\.taskId/);
  assert.match(brief, /dataScoutTask\.status !== "completed" \|\| riskTask\.status !== "completed"/);
});


test("chat delegates page retrieval to the bounded concurrent helper", async () => {
  const [chat, retrieval] = await Promise.all([
    readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/entity-core-public-page-retrieval.mjs", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /retrieveEntityCorePublicResearchPages\(sources, parentSignal/);
  assert.match(retrieval, /Promise\.all\(/);
  assert.match(retrieval, /sources\.slice\(0, MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES\)\.map\(async \(source\) =>/);
  assert.match(retrieval, /timeoutMs/);
  assert.match(retrieval, /onTimeout: \(\) => linkedAbort\.controller\.abort\(\)/);
  assert.match(retrieval, /if \(parentSignal\?\.aborted\) throw caught;/);
});


test("chat progress label does not misrepresent research and orchestration activity as local generation", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.ok(chat.includes("<small>Working on your request…</small>"));
  assert.ok(!chat.includes("<small>Generating locally…</small>"));
});

test("public research bounds search requests and carries Data Scout synthesis into Commander context", async () => {
  const compact = normalizeEntityCorePublicSearchQuery("  Research the latest RBI policy " + String.fromCharCode(10) + " circulars   and implementation guidance.  ");
  assert.equal(compact.truncated, false);
  assert.equal(compact.query, "Research the latest RBI policy circulars and implementation guidance.");

  const longRequest = "Research the latest official public RBI policy circulars and implementation guidance, including effective dates, scope, affected institutions, implementation deadlines, and the regulator's original notice. ".repeat(3);
  const bounded = normalizeEntityCorePublicSearchQuery(longRequest);
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.query.length <= 220);
  assert.ok(bounded.query.length >= 120);
  assert.ok(longRequest.length > bounded.query.length);

  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const adapterStart = chat.indexOf("async function runPublicResearch(");
  const adapterEnd = chat.indexOf("async function runStockIntelligenceResearch(", adapterStart);
  assert.ok(adapterStart >= 0 && adapterEnd > adapterStart);
  const adapter = chat.slice(adapterStart, adapterEnd);
  assert.match(adapter, /normalizeEntityCorePublicSearchQuery\(query\)/);
  assert.match(adapter, /encodeURIComponent\(searchQuery\.query\)/);
  assert.match(adapter, /The public-search query was shortened to 220 characters/);
  assert.match(adapter, /full request was retained for synthesis/);

  const synthesisStart = chat.indexOf("const executeConversationCompletionPipeline = async");
  const synthesisEnd = chat.indexOf("const executeLocalDocumentCapability = async", synthesisStart);
  assert.ok(synthesisStart >= 0 && synthesisEnd > synthesisStart);
  const synthesisPipeline = chat.slice(synthesisStart, synthesisEnd);
  assert.match(synthesisPipeline, /Data Scout source-linked synthesis/);
  assert.match(synthesisPipeline, /dataScoutSynthesis\.reportText/);
  assert.match(synthesisPipeline, /dataScoutSynthesisContext/);
  const promptContextStart = synthesisPipeline.indexOf("const context = [", synthesisPipeline.indexOf("const dataScoutSynthesisContext"));
  const promptContextEnd = synthesisPipeline.indexOf("].filter(Boolean).join", promptContextStart);
  assert.ok(promptContextStart >= 0 && promptContextEnd > promptContextStart);
  assert.ok(synthesisPipeline.slice(promptContextStart, promptContextEnd).includes("dataScoutSynthesisContext"),
    "Commander must receive the persisted Data Scout synthesis rather than only raw source snippets.");
});


test("chat execution refuses to continue when the originating transcript checkpoint is not saved", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const submitStart = chat.indexOf("const submit = useCallback(");
  const outerCatch = chat.indexOf('    } catch (caught) {\n      const message = caught instanceof Error ? caught.message : "The assistant request failed.";', submitStart);
  assert.ok(submitStart >= 0 && outerCatch > submitStart,
    "the chat submit pipeline must have an explicit outer failure boundary");
  const submitBeforeFailure = chat.slice(submitStart, outerCatch);
  assert.match(submitBeforeFailure, /const persistRequired = async \(next: EntityChatConversation\): Promise<void>/);
  assert.match(submitBeforeFailure, /if \(!await persist\(next\)\) \{[\s\S]*?const lastCommitted = activeRef\.current;[\s\S]*?working = lastCommitted;[\s\S]*?throw new Error/);
  assert.doesNotMatch(submitBeforeFailure, /await persist\(working\)/,
    "every user-message and intermediate transcript checkpoint before the failure handler must be checked");
  const userMessageAppend = submitBeforeFailure.indexOf("messages: [...existing.messages, userMessage].slice(-200)");
  const firstRequiredSave = submitBeforeFailure.indexOf("await persistRequired(working)", userMessageAppend);
  const clearDraft = submitBeforeFailure.indexOf("setDraft(\"\")", userMessageAppend);
  assert.ok(userMessageAppend >= 0 && firstRequiredSave > userMessageAppend && clearDraft > firstRequiredSave,
    "the original user request must be durably saved before the composer is cleared or execution starts");
  assert.equal((chat.slice(outerCatch).match(/await persist\(working\)/g) ?? []).length, 1,
    "only the best-effort failure notice may ignore a local-save failure");
});

test("chat task-result upsert is idempotent across publisher retries", () => {
  const conversation = {
    conversationId: "chat-result-upsert",
    title: "Research",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    messages: [
      {
        messageId: "user-1",
        role: "user",
        content: "Research this topic.",
        createdAt: "2026-12-28T00:00:01.000Z",
      },
      {
        messageId: "assistant-waiting",
        role: "assistant",
        content: "Research is still running.",
        createdAt: "2026-12-28T00:00:02.000Z",
        taskId: "task-1",
        taskStatus: "waiting-for-input",
      },
      {
        messageId: "other-task-result",
        role: "assistant",
        content: "Unrelated completed result.",
        createdAt: "2026-12-28T00:00:03.000Z",
        taskId: "task-2",
        taskStatus: "completed",
      },
    ],
  };
  const firstResult = {
    messageId: "new-message-attempt-1",
    role: "assistant",
    content: "Retrieval-only report.",
    createdAt: "2026-12-28T00:01:00.000Z",
    taskId: "task-1",
    taskStatus: "completed",
    status: "complete",
  };
  const firstWrite = upsertEntityChatTaskResult(conversation, firstResult);
  assert.equal(firstWrite.messages.length, 3);
  assert.equal(firstWrite.messages[1].messageId, "other-task-result");
  assert.equal(firstWrite.messages[2].messageId, "assistant-waiting");
  assert.equal(firstWrite.messages[2].content, "Retrieval-only report.");

  const retryResult = {
    ...firstResult,
    messageId: "new-message-attempt-2",
    content: "Updated retrieval-only report.",
    createdAt: "2026-12-28T00:02:00.000Z",
  };
  const retriedWrite = upsertEntityChatTaskResult(firstWrite, retryResult);
  assert.equal(retriedWrite.messages.length, 3,
    "a publisher retry must replace the task's assistant result rather than append a duplicate");
  assert.equal(retriedWrite.messages[1].messageId, "other-task-result");
  assert.equal(retriedWrite.messages[2].messageId, "assistant-waiting",
    "the stable transcript message identity must be retained and the refreshed answer moved to the transcript tail");
  assert.equal(retriedWrite.messages[2].content, "Updated retrieval-only report.");
  assert.equal(conversation.messages[1].content, "Research is still running.",
    "upserting must not mutate the caller's conversation snapshot");
});

test("failed local task-result persistence does not adopt an unsaved answer", async () => {
  const conversation = {
    conversationId: "chat-result-save-failure",
    title: "Research",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    messages: [{
      messageId: "user-1",
      role: "user",
      content: "Research the requested topic.",
      createdAt: "2026-12-28T00:00:01.000Z",
    }],
  };
  const result = {
    messageId: "answer-1",
    role: "assistant",
    content: "A report that has not yet been saved.",
    createdAt: "2026-12-28T00:00:02.000Z",
    taskId: "task-save-failure",
    taskStatus: "completed",
    status: "complete",
  };
  let attemptedSnapshot;
  await assert.rejects(
    () => persistEntityChatTaskResult(conversation, result, async (next) => {
      attemptedSnapshot = next;
      return false;
    }),
    /not confirmed in local conversation history/,
  );
  assert.equal(attemptedSnapshot.messages.length, 2,
    "the save callback must receive the candidate answer for persistence");
  assert.equal(attemptedSnapshot.messages[1].taskId, "task-save-failure");
  assert.equal(conversation.messages.length, 1,
    "a rejected save must not mutate the caller's working conversation");
  assert.equal(conversation.messages.some((message) => message.taskId === "task-save-failure"), false,
    "failure handling must not retain an unsaved success message");

  await assert.rejects(
    () => persistEntityChatTaskResult(conversation, result, async () => {
      throw new Error("IndexedDB quota unavailable");
    }),
    /IndexedDB quota unavailable/,
  );
  assert.equal(conversation.messages.length, 1,
    "a thrown IndexedDB error must also leave the original transcript unchanged");
});

test("successful local task-result persistence returns the adopted snapshot", async () => {
  const conversation = {
    conversationId: "chat-result-save-success",
    title: "Research",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    messages: [],
  };
  const result = {
    messageId: "answer-1",
    role: "assistant",
    content: "A durably saved report.",
    createdAt: "2026-12-28T00:00:02.000Z",
    taskId: "task-save-success",
    taskStatus: "completed",
    status: "complete",
  };
  let savedSnapshot = null;
  const adopted = await persistEntityChatTaskResult(conversation, result, async (next) => {
    savedSnapshot = next;
    return true;
  });
  assert.equal(adopted, savedSnapshot);
  assert.equal(adopted.messages.length, 1);
  assert.equal(adopted.messages[0].taskId, "task-save-success");
  assert.equal(conversation.messages.length, 0,
    "the save helper must not mutate the original snapshot before returning the adopted one");
});

test("chat task-result upsert rejects non-assistant or unbound messages", () => {
  const conversation = {
    conversationId: "chat-result-invalid",
    title: "Research",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    messages: [],
  };
  assert.throws(() => upsertEntityChatTaskResult(conversation, {
    messageId: "user",
    role: "user",
    content: "not an assistant result",
    createdAt: "2026-12-28T00:00:00.000Z",
    taskId: "task-1",
  }), /assistant message with a task identity/);
  assert.throws(() => upsertEntityChatTaskResult(conversation, {
    messageId: "assistant",
    role: "assistant",
    content: "missing task",
    createdAt: "2026-12-28T00:00:00.000Z",
  }), /assistant message with a task identity/);
});

test("chat result publication requires a confirmed local save before recording task completion", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /const persist = useCallback\(async \(next: EntityChatConversation\): Promise<boolean>/);
  assert.match(chat, /await saveEntityChatConversation\(normalized\);[\s\S]*?return false;/);
  const persistStart = chat.indexOf("const persist = useCallback(async (next: EntityChatConversation): Promise<boolean>");
  const persistEnd = chat.indexOf("\n  }, [setCurrent]);", persistStart);
  const persistBody = chat.slice(persistStart, persistEnd);
  assert.ok(persistBody.indexOf("await saveEntityChatConversation(normalized)")
    < persistBody.indexOf("setCurrent(normalized)"),
  "the active transcript must not expose a result until IndexedDB confirms the write");
  assert.match(chat, /const persistTaskResult = async \(message: EntityChatMessage\): Promise<void>/);
  assert.match(chat, /working = await persistEntityChatTaskResult\(working, message, persist\)/);
  const publishStart = chat.indexOf("const executePublicResearchPublishCapability = async");
  const publishEnd = chat.indexOf("const readSelectedConnectorFresh = async", publishStart);
  assert.ok(publishStart >= 0 && publishEnd > publishStart);
  const publisher = chat.slice(publishStart, publishEnd);
  const transcriptSave = publisher.indexOf("await persistTaskResult(message)");
  const terminalState = publisher.indexOf('transitionEntityTaskRecord(\n            activeState,\n            activeTask.taskId,\n            "completed"');
  assert.ok(transcriptSave >= 0 && terminalState > transcriptSave,
    "the originating transcript must be saved before the task receives a completed state");
  assert.doesNotMatch(publisher, /await persist\(working\)/,
    "public-research publication must use the checked task-result persistence path");
});

