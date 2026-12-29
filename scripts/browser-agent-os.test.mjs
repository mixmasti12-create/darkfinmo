import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeAgentResponse, validateTaskInputs } from "../src/browser-agent-os/runtime-contract.mjs";
import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";
import { createModelEvidenceProjection, groupModelEvidenceByCohort } from "../agent-os/model-evidence-contract.mjs";
import { assertAgentTaskAuthorization } from "../src/browser-agent-os/task-authorization.mjs";
import { validateSharedAgentToolContractRegistry } from "../shared/agent-tool-contract.mjs";
import {
  rejectUnverifiedModelDigest,
  isBrowserModelBenchmarkEligible,
} from "../src/browser-agent-os/model-artifact-identity.mjs";
import {
  createModelRegistrationRequestBody,
  requireCurrentModelRegistrationAttestation,
} from "../src/browser-agent-os/model-registration-provenance.ts";
import {
  BROWSER_AGENT_TOOL_REGISTRY,
  BROWSER_AGENT_TOOL_CONTRACTS,
  BROWSER_AGENT_TOOL_REGISTRY_VERSION,
  getBrowserAgentToolContracts,
  resolveBrowserAgentTool,
  assertBrowserAgentSkillToolBindings,
  validateBrowserAgentToolRegistry,
} from "../src/browser-agent-os/tool-manifest.mjs";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");


// A model label is not an artifact attestation; missing provenance must stay ineligible.
test("Browser Agent OS model registration rejects caller-supplied artifact digests until trusted identity attestation exists", async () => {
  assert.equal(rejectUnverifiedModelDigest(undefined), null);
  assert.equal(rejectUnverifiedModelDigest(null), null);
  assert.equal(isBrowserModelBenchmarkEligible({
    modelId: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    weightsContentVerified: true,
    benchmarkEligible: true,
    modelDigest: "sha256:" + "a".repeat(64),
  }), false, "a caller cannot override the reviewed manifest's negative qualification flags");
  for (const value of [
    "sha256:" + "a".repeat(64),
    "sha256:" + "b".repeat(64),
    "unverified-model-hash",
    "",
    42,
    {},
  ]) {
    assert.throws(
      () => rejectUnverifiedModelDigest(value),
      /caller-supplied model digest.*trusted loader/i,
    );
  }
  const [core, client] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/client.ts"),
  ]);
  assert.match(core, /rejectUnverifiedModelDigest\(input\.digest\)/);
  assert.match(core, /requireCurrentModelRegistrationAttestation\(input, modelName\)/);
  assert.match(core, /verifyBrowserModelLoaderAttestation\(suppliedAttestation, modelName\)/);
  assert.doesNotMatch(core, /existing\?\.artifactAttestation/);
  assert.ok(core.includes("const benchmarkEligible = isBrowserModelBenchmarkEligible(artifactAttestation);"));
  assert.ok(core.includes("digest: benchmarkEligible ? artifactAttestation?.modelDigest ?? null : null,"));
  assert.doesNotMatch(core, /benchmarkEligible: Boolean\(artifactAttestation\)/);
  assert.match(client, /createModelRegistrationRequestBody\(body, getBrowserModelKernelStatus\(\)\)/);
});

test("model registration replaces caller claims with only the active loaded-kernel attestation", () => {
  const modelName = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const activeAttestation = {
    modelId: modelName,
    modelDigest: "sha256:" + "a".repeat(64),
  };
  const callerForgery = {
    modelId: modelName,
    modelDigest: "sha256:" + "b".repeat(64),
  };

  assert.deepEqual(
    createModelRegistrationRequestBody(
      { modelName, attestation: callerForgery },
      { loaded: true, loading: false, modelId: modelName, modelAttestation: activeAttestation },
    ),
    { modelName, attestation: activeAttestation },
  );
  assert.deepEqual(
    createModelRegistrationRequestBody(
      { modelName, attestation: callerForgery },
      { loaded: false, loading: false, modelId: modelName, modelAttestation: activeAttestation },
    ),
    { modelName },
  );
  assert.deepEqual(
    createModelRegistrationRequestBody(
      { modelName, attestation: callerForgery },
      { loaded: true, loading: true, modelId: modelName, modelAttestation: activeAttestation },
    ),
    { modelName },
  );
  const inactiveBody = createModelRegistrationRequestBody(
    { modelName, attestation: callerForgery },
    { loaded: false, loading: false, modelId: modelName, modelAttestation: activeAttestation },
  );
  assert.deepEqual(inactiveBody, { modelName });
  assert.throws(
    () => requireCurrentModelRegistrationAttestation(inactiveBody, modelName),
    /current active-kernel attestation/i,
  );
  assert.throws(
    () => requireCurrentModelRegistrationAttestation(
      { modelName, attestation: { modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" } },
      modelName,
    ),
    /current active-kernel attestation/i,
  );
  assert.deepEqual(
    requireCurrentModelRegistrationAttestation(
      { modelName, attestation: activeAttestation },
      modelName,
    ),
    activeAttestation,
  );
});

test("Browser standard Quant benchmark persists same-runtime Risk receipts and v4 consumes only fresh exact receipts", async () => {
  const [core, runtime, mission] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.match(core, /reviewTaskBenchmarkReceipt/);
  assert.match(core, /quantBenchmarkInvocationLineagePass/);
  assert.match(core, /caseResult\.invocationId === invocation\.runId/);
  assert.match(core, /caseResult\.promptHash === invocation\.promptHash/);
  assert.match(core, /targetTaskInput\.modelDigest === output\.modelDigest/);
  assert.match(core, /quantBenchmarkArtifactReview\?\.modelPassed === true/);
  assert.match(core, /taskBenchmarkReceipts,/);
  assert.match(core, /listQualifiedTaskBenchmarkReceipts/);
  assert.match(runtime, /runBrowserQuantStandardTaskBenchmark/);
  assert.match(runtime, /taskRunId: runId/);
  assert.match(runtime, /independent Risk Auditor verification/);
  assert.match(mission, /Run standard Quant benchmark \+ Risk review/);
  assert.match(mission, /activeRegisteredModel(?:\?\.|\.)benchmarkEligible === true/);
  assert.match(mission, /activeModelBenchmarkQualified = Boolean/);
  assert.match(mission, /&& activeModelBenchmarkQualified/);
  assert.match(mission, /pinned weight verification and explicit manifest qualification must pass/);
  assert.match(mission, /receipt\.qualified === true/);
  assert.match(core, /sourceRuntime: "browser-agent-os"/);
  assert.match(core, /TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE/);
});

test("Browser Agent OS Model Centre v4 uses only browser-owned task cohorts and remains advisory", async () => {
  const [core, mission] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
  ]);
  assert.ok(core.includes('import { recommendTaskModelsV4 } from "../../agent-os/model-selection-policy-v4.mjs"'));
  assert.ok(core.includes('sourceRuntime: "browser-agent-os"'));
  assert.ok(core.includes("listTaskModelEvidenceCohort({"));
  assert.ok(core.includes("taskEvidenceRecords: Array.isArray(evidenceHistory.records)"));
  assert.ok(core.includes('route === "/models/recommend/v4"'));
  assert.ok(core.includes("requestedByAgentId"));
  assert.ok(mission.includes('"/models/recommend/v4"'));
  assert.ok(mission.includes("Policy v4"));
  assert.ok(mission.includes("at least five distinct settled tasks"));
  assert.ok(!mission.includes("recommendLocalModels"));
  assert.ok(!mission.includes("models/invocations?agentId="));
});


test("Browser Agent OS task intake, delegation, evidence cohorts and execution use BCL ownership", async () => {
  const workUnits = [
    ["data-scout", "finance_research"],
    ["quant-strategist", "finance_calculation"],
    ["risk-auditor", "risk_review"],
    ["ux-intelligence", "news_research"],
    ["ux-intelligence", "ux_audit"],
  ];
  for (const [agentId, workUnitType] of workUnits) {
    const assignment = resolveBusinessCapabilityTaskAssignment({
      runtime: "browser-agent-os", agentId, workUnitType,
    });
    assert.equal(assignment.allowed, true, agentId + " / " + workUnitType);
    assert.equal(assignment.externalWriteAllowed, false);
  }
  for (const [agentId, workUnitType] of [
    ["data-scout", "news_research"],
    ["quant-strategist", "risk_review"],
    ["risk-auditor", "finance_calculation"],
    ["ux-intelligence", "finance_research"],
  ]) {
    const assignment = resolveBusinessCapabilityTaskAssignment({
      runtime: "browser-agent-os", agentId, workUnitType,
    });
    assert.equal(assignment.allowed, false, agentId + " / " + workUnitType);
  }

  const [core, runtime] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/execution-runtime.ts"),
  ]);
  assert.match(core, /import \{ resolveBusinessCapabilityTaskAssignment, type BusinessCapabilityAgentId \}/);
  assert.match(core, /function assertBrowserBusinessCapabilityTaskAssignment\(/);
  assert.match(core, /assertBrowserBusinessCapabilityTaskAssignment\(agentId, taskType, "Task creation"\)/);
  assert.match(core, /assertBrowserBusinessCapabilityTaskAssignment\(agentId, taskType, "Delegated task"\)/);
  assert.match(core, /assertBrowserBusinessCapabilityTaskAssignment\(agentId, taskType, "Task evidence profile"\)/);
  assert.doesNotMatch(core, /const allowedTypes: Record<string, string\[\]> =/);
  assert.doesNotMatch(core, /SAFE_TASK_TYPES/);
  assert.doesNotMatch(runtime, /expectedTaskTypes:/);
  assert.match(runtime, /resolveBusinessCapabilityTaskAssignment\(/);
  assert.match(runtime, /business capability mapping is missing or mismatched/);
});

test("Entity Core default chat uses local conversation history, bounded file parsing and explicit research", async () => {
  const [home, chat, store, documents, documentContract, css] = await Promise.all([
    read("src/entity-core-home.tsx"),
    read("src/entity-core-chat.tsx"),
    read("src/entity-chat-store.ts"),
    read("src/entity-core-documents.ts"),
    read("src/entity-core-document-contract.mjs"),
    read("src/entity-core-chat.css"),
  ]);
  assert.match(home, /<EntityCoreChat \/>/);
  assert.match(home, /AutonomousEntityConsole/);
  assert.match(home, /showResearchTools/);
  const skills = await read("src/entity-core-skills.ts");
  assert.match(skills, /general\.source-code-review/);
  assert.match(skills, /Read-only source-code review/);
  assert.match(skills, /no shell, code execution, repository write or deployment/);
  assert.match(chat, /Message Entity Core/);
  assert.match(chat, /Load local model/);
  assert.match(chat, /runPublicResearch/);
  assert.match(chat, /\/api\/v1\/research\/search/);
  assert.match(chat, /getBrowserModelKernel\(\)/);
  const modelKernel = await read("src/browser-model-kernel.ts");
  assert.match(modelKernel, /async generateStreaming/);
  assert.match(modelKernel, /stream: true/);
  assert.match(modelKernel, /stream_options: \{ include_usage: true \}/);
  assert.match(chat, /generateStreaming/);
  assert.match(chat, /is-streaming/);
  assert.match(chat, /finance-news/);
  assert.match(chat, /createEntityTaskRecord/);
  assert.match(chat, /transitionEntityTaskRecord/);
  assert.match(chat, /appendEntityResearchMemories/);
  assert.match(chat, /ENTITY_STATE_CHANGED_EVENT/);
  assert.match(chat, /waiting-for-input/);
  const entityStore = await read("src/autonomous-entity-store.ts");
  assert.match(entityStore, /dispatchEvent\(new CustomEvent<EntityState>\(ENTITY_STATE_CHANGED_EVENT/);
  assert.match(chat, /The specialists have not started work/);
  assert.match(chat, /selected-resource read-only connector supplies the evidence/);
  assert.match(chat, /original files are not uploaded/i);
  assert.match(chat, /Search web/);
  assert.match(chat, /What I need from you/);
  assert.match(chat, /\.ts,.tsx,.mjs,.cjs,.py/);
  assert.match(documents, /sourceExtensions = new Set/);
  assert.match(store, /darkfinmo-conversations/);
  assert.match(store, /MAX_CONVERSATIONS = 80/);
  assert.match(store, /IndexedDB/);
  assert.match(documents, /source-code/);
  assert.match(documents, /TextDecoder\("utf-8", \{ fatal: true \}\)/);
  assert.match(documents, /binary NUL/);
  assert.match(documentContract, /maxFileBytes: 256 \* 1024/);
  assert.doesNotMatch(documents, /eval\(|new Function|child_process|spawn\(/);
  assert.doesNotMatch(chat, /eval\(|new Function|child_process|spawn\(/);
  assert.match(css, /\.entity-chat-sidebar/);
  assert.match(css, /@media\(max-width:680px\)/);
});

test("Browser Agent OS declares six identities, five executable finance roles and a browser-owned persistent schema", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"]) {
    assert.ok(core.includes('agentId: "' + agentId + '"'), "Missing agent profile " + agentId);
  }
  for (const store of [
    "meta", "agents", "missions", "tasks", "messages", "memories", "evidence",
    "calculations", "artifacts", "runs", "checkpoints", "trace", "skills",
    "doctrine", "debates", "learningReviews", "schedules", "models",
    "assignments", "benchmarks", "invocations", "dispatchCheckpoints",
  ]) {
    assert.match(core, new RegExp("\\b" + store + ": \\{ keyPath:"), "Missing IndexedDB store " + store);
  }
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /indexedDB\.open\(BROWSER_AGENT_OS_DB_NAME/);
  assert.match(core, /outcome: "awaiting_source_receipt"/);
  assert.match(core, /async reconcileDispatchCheckpoint\(/);
  assert.match(core, /import \{ BrowserCoordinationBusCore \}/);
  assert.match(core, /await coordinationBus\.getDispatchReceipt\(receiptId\)/);
  assert.match(core, /matching source-owned dispatch receipt/);
  assert.match(core, /sourceReceiptId: receiptId/);
  assert.match(core, /route === "\/dispatch-checkpoints\/reconcile"/);
  const entityConsole = await read("src/autonomous-entity-console.tsx");
  assert.match(entityConsole, /setConnectorAvailability\(\{ githubReadOnlyAvailable: false, renderReadOnlyAvailable: false \}\)/);
  assert.match(entityConsole, /githubReadOnlyAvailable: githubReady && githubSelected > 0/);
  assert.match(entityConsole, /renderReadOnlyAvailable: renderReady && renderSelected > 0/);
  assert.match(core, /BROWSER_AGENT_OS_DB_NAME = "darkfinmo-agent-os-browser"/);
  assert.match(core, /BROWSER_AGENT_OS_SCOPE = "finance_only"/);
  assert.match(core, /agentId: "evolution-agent", displayName: "Evolution Agent"/);
  assert.match(core, /agentId: "ux-intelligence", displayName: "UX Intelligence", role: "ux_intelligence"/);
  assert.match(core, /canonicalAgentId: "ux-intelligence"/);
  assert.match(core, /from "\.\/tool-manifest\.mjs"/);
  assert.match(core, /assertBrowserAgentSkillToolBindings\(BROWSER_AGENT_SKILLS\)/);
  assert.match(core, /skillId: "ux-experience-review", agentId: "ux-intelligence"/);
  assert.match(core, /permittedToolIds: \["public-web-search"\]/,
    "Data Scout provenance review must not claim Risk Auditor's evidence-validator tool");
  assert.match(core, /ux.review.readonly/);
  assert.match(core, /Legacy UX skill retained for history/);
  assert.match(core, /status: "disabled"/);
  assert.match(core, /executionEnabled: agent\.agentId !== "evolution-agent"/);
  assert.match(core, /executionMode: agent\.agentId === "evolution-agent" \? "governed-review-only" : "manual-user-triggered"/);
  assert.match(core, /agentId === "evolution-agent".*advisory-only/);
  assert.match(core, /agentId === "evolution-agent".*cannot claim execution tasks/);
  assert.match(core, /agentStore\.put\(/);
  assert.match(core, /const status = prior && \["registered", "active", "paused"\]\.includes\(String\(prior\.status\)\)/);
  assert.match(core, /createdAt: typeof prior\?\.createdAt === "string" \? prior\.createdAt : timestamp/);
  assert.doesNotMatch(core, /agentStore\.add\(/, "Agent upsert must preserve the existing identity record");
});

test("Agent Core and worker do not call network APIs, Node services or localhost companions", async () => {
  const [core, worker, client] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/worker.ts"),
    read("src/browser-agent-os/client.ts"),
  ]);
  for (const [name, source] of [["core", core], ["worker", worker]]) {
    assert.doesNotMatch(source, /from ["']node:/, name + " must be browser native");
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|WebSocket/, name + " must not connect to external services");
    assert.doesNotMatch(source, /127\.0\.0\.1|localhost:4317|Authorization:\s*["']Bearer/, name + " must not use a local companion");
  }
  assert.match(worker, /new BrowserAgentOSCore\(\)/);
  assert.match(client, /new Worker\(new URL\("\.\/worker\.ts", import\.meta\.url\)/);
  assert.match(client, /postMessage\(\{ id, path, method, body: requestBody \}\)/);
});

test("Browser Agent OS records Commander-to-agent messages and separate agent memories", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const [mission, client] = await Promise.all([
    read("src/mission-control.tsx"),
    read("src/browser-agent-os/client.ts"),
  ]);
  assert.match(core, /async sendMessage\(/);
  assert.match(core, /async listMessages\(/);
  assert.match(core, /async updateMessageStatus\(/);
  assert.match(core, /async recordMemory\(/);
  assert.match(core, /async listMemory\(/);
  assert.match(core, /recipientAgentId/);
  assert.match(core, /senderAgentId/);
  assert.match(mission, /getBrowserAgentOSClient/);
  assert.match(mission, /sendAgentMessage/);
  assert.match(mission, /markAgentMessageRead/);
  assert.match(mission, /Agent Communication/);
  assert.match(client, /health\(\)/);
});

test("Mission Control is independent from Entity Core and no longer asks for a companion URL or bearer token", async () => {
  const [mission, entityStore] = await Promise.all([
    read("src/mission-control.tsx"),
    read("src/autonomous-entity-store.ts"),
  ]);
  assert.match(mission, /getBrowserAgentOSClient/);
  assert.doesNotMatch(mission, /safeLoopbackOrigin|http:\/\/127\.0\.0\.1:4317|originInput|token\.trim\(\)/);
  assert.doesNotMatch(mission, /autonomous-entity-core|autonomous-entity-store|proposeGoalsWithBrowserModel|proposeHypothesesWithBrowserModel/);
  assert.match(mission, /inspectBrowserRuntime/);
  assert.match(mission, /getBrowserModelKernel/);
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(entityStore, /darkfinmo-entity-memory/);
  assert.match(core, /darkfinmo-agent-os-browser/);
  assert.notEqual("darkfinmo-entity-memory", "darkfinmo-agent-os-browser");
});

test("Browser Model Centre persists one approved model and independent per-agent assignments", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /async registerModel\(/);
  assert.match(core, /Llama-3\.2-1B-Instruct-q4f16_1-MLC/);
  assert.match(core, /Llama-3\.2-1B-Instruct-q4f32_1-MLC/);
  assert.match(core, /SmolLM2-360M-Instruct-q4f16_1-MLC/);
  assert.match(core, /SmolLM2-360M-Instruct-q4f32_1-MLC/);
  assert.match(core, /requiredFeatures: \[\.\.\.variant\.requiredFeatures\]/);
  assert.match(core, /estimatedVramMb: 1129/);
  assert.match(core, /async listModels\(/);
  assert.match(core, /async listAssignments\(/);
  assert.match(core, /async assignModel\(/);
  assert.match(core, /tx\.objectStore\("assignments"\)\.put\(assignment\)/);
  assert.match(core, /Register and load the shared browser model before assigning it to an agent/);
  assert.match(mission, /modelKernel\.load\(selectedModel\.modelId\)/);
  assert.match(mission, /BROWSER_MODEL_CATALOG/);
  assert.doesNotMatch(mission, /\.\.\.\(attestation \? \{ attestation \} : \{\}\)/);
  assert.match(mission, /api\("\/models\/register", "POST", \{ modelName \}\)/);
  assert.match(mission, /selfTest\.status !== "ready"/);
  assert.match(mission, /browserCompatibilityNote/);
  assert.match(mission, /recommendedBrowserModelId/);
  assert.match(mission, /modelKernel\.generate\([\s\S]*system: "agent-os"/);
  assert.match(mission, /api\("\/models\/register", "POST"/);
  assert.match(mission, /api\("\/models\/assign", "POST"/);
});

test("Browser-native Round Table and manual dispatch are commissioned while automatic workers stay disabled", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /Automatic Agent OS execution is not available/);
  assert.match(core, /status: "browser_local_ready"/);
  assert.match(core, /: "manual-user-triggered"/);
  assert.match(core, /page_runtime_required/);
  assert.doesNotMatch(core, /Browser Model Centre is scheduled for Phase 2/);
  assert.match(mission, /Run next task/);
  assert.match(mission, /Commander mission plan/);
  assert.match(mission, /Start two-round debate/);
  assert.match(mission, /Run one manual dispatch cycle/);
  assert.match(mission, /Shared Browser Model Centre/);
  assert.match(mission, /Download and load selected model/);
  assert.match(mission, /Entity Core calls/);
  assert.match(mission, /Agent OS calls/);
  assert.match(mission, /assignments/);
  assert.match(mission, /Test Agent OS inference/);
  assert.match(mission, /Assign model to all five agents/);
  assert.match(mission, /Six Agent OS identities run in this browser worker: five task-execution roles plus the advisory-only Evolution Agent/);
  assert.match(mission, /Six Agent OS identities: five task-execution roles plus the governed Evolution Agent/);
  assert.match(mission, /Advisory · governed review only/);
  assert.match(mission, /No task queue, direct task claim, executable tool or independent model assignment/);
  assert.match(mission, /<option value=\{ADVISORY_AGENT\.id\}>\{ADVISORY_AGENT\.name\} · governed review only<\/option>/);
  assert.match(mission, /system: "agent-os"/);
  assert.doesNotMatch(mission, /Enable automatic execution|Run one tick now/);
});


test("Phase 3 creates six private workspaces, including the governed Evolution workspace, with least-privilege permissions", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /workspaces: \{ keyPath: "agentId"/);
  assert.match(core, /workspaceEntries: \{ keyPath: "entryId"/);
  assert.match(core, /visibility: "private"/);
  for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"]) {
    assert.ok(core.includes('agentId: "' + agentId + '"'), "Missing Phase 3 profile " + agentId);
  }
  for (const key of ["workspaceName:", "objective:", "operatingInstructions:", "memoryPolicy:", "promptVersion:"]) {
    assert.ok(core.includes(key), "Missing role profile field " + key);
  }
  assert.match(core, /plannedPermissions:/);
  assert.match(core, /Canonical role instructions and permissions migrate while user-selected status and timestamps survive/);
  assert.match(core, /workspaceStore\.put\(\{/);
  assert.match(core, /name: workspace\.name/);
  assert.match(core, /canonicalAgentId: "ux-intelligence"/);
  assert.match(core, /news-source-triage/);
  assert.match(core, /Legacy UX skill retained for history/);
  assert.match(core, /status: "disabled"/);
  assert.match(core, /const oldMemories = memoryStore\.getAll\(\)/);
  assert.match(core, /pre-workspace-memory/);
  assert.match(core, /confidence: typeof value\.confidence === "number" \? value\.confidence : 0\.5/);
  assert.match(mission, /Agent Workspaces/);
  assert.match(mission, /Operating instructions/);
  assert.match(mission, /Private memory policy/);
  assert.match(mission, /Open workspace/);
});

test("Browser public news is routed through Data Scout and exact Risk-reviewed evidence before UX consumption", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const contracts = await read("src/browser-agent-os/runtime-contract.mjs");
  const manifest = await read("src/browser-agent-os/tool-manifest.mjs");
  const newsCapture = await read("src/browser-agent-os/news-research-execution.mjs");
  const verifiedConsumption = await read("src/browser-agent-os/verified-news-consumption.mjs");

  assert.match(core, /verifyDataScoutNewsIntegrity/);
  assert.match(core, /newsEvidenceContentHashesMatch/);
  assert.match(core, /uxVerifiedDataScoutLineagePass/);
  assert.match(core, /Consume Risk-reviewed Data Scout brief/);
  assert.match(core, /automatically queued, independent Risk Auditor review/);
  assert.match(runtime, /executePublicNewsResearch/);
  assert.match(runtime, /consumeVerifiedDataScoutBrief/);
  assert.match(runtime, /awaiting_data_scout/);
  assert.match(runtime, /awaiting_risk_review/);
  assert.match(runtime, /evidenceVisibleToTask/);
  assert.match(runtime, /toolArguments: tool\.arguments/);
  assert.match(contracts, /owner_public_news_research/);
  assert.match(contracts, /news-source-triage/);
  assert.match(manifest, /manual_risk_gated_public_news_and_owner_supplied_sources/);
  assert.match(newsCapture, /data_scout_public_news_search/);
  assert.match(newsCapture, /eventDate: null/);
  assert.match(verifiedConsumption, /passing Risk Auditor receipt/);
  assert.match(verifiedConsumption, /reviewerInvocationId/);
});


test("private memory APIs require one agent identity and prevent cross-agent references", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /Private memory access requires one registered agent identity/);
  assert.match(core, /Private memory search requires one registered agent identity/);
  assert.match(core, /Private memory requests must specify one agentId/);
  assert.match(core, /Private memory search must specify one agentId/);
  assert.match(core, /item\.agentId === agentId/);
  assert.match(core, /task\.agentId !== agentId/);
  assert.match(core, /evidence IDs from the browser Agent OS ledger/);
  assert.match(core, /visibility: "private"/);
  assert.match(core, /route === "\/memory\/search"/);
  assert.match(mission, /\/memory\/search\?agentId=/);
  assert.match(mission, /\/memory\?agentId=/);
  assert.match(mission, /Private memory response did not match the selected agent/);
  assert.match(mission, /Save private memory/);
});

test("Phase 3 workspaces persist private entries and Phase 4 exposes bounded commissioned local tools", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const toolManifest = await read("src/browser-agent-os/tool-manifest.mjs");
  const mission = await read("src/mission-control.tsx");
  assert.match(core, /async listWorkspaces\(/);
  assert.match(core, /async getWorkspace\(/);
  assert.match(core, /async createWorkspaceEntry\(/);
  assert.match(core, /route\.match\(new RegExp\(/);
  assert.match(core, /workspaces\/entries/);
  assert.match(core, /route === "\/workspaces\/entries"/);
  assert.match(core, /route === "\/skills"/);
  assert.match(core, /route === "\/tools"/);
  assert.match(core, /BROWSER_AGENT_SKILLS = Object\.freeze/);
  assert.match(core, /export \{ BROWSER_AGENT_TOOL_REGISTRY, BROWSER_AGENT_TOOL_CONTRACTS, getBrowserAgentToolContracts \}/);
  assert.match(toolManifest, /BROWSER_AGENT_TOOL_REGISTRY = Object\.freeze/);
  assert.match(toolManifest, /inputContractId/);
  assert.match(toolManifest, /executionAdapterId/);
  assert.match(toolManifest, /executable: true/);
  assert.match(toolManifest, /status: "enabled"/);
  assert.match(toolManifest, /executionPhase: 4/);
  assert.match(core, /manual_user_triggered/);
  assert.ok(core.includes('if (method === "GET" && route === "/runtime/tools") return { tools: await this.listTools() };'));
  assert.match(mission, /Save workspace entry/);
  assert.match(mission, /Registered skills/);
  assert.match(mission, /Tool catalogue/);
  assert.match(mission, /executable: \{String\(tool\.executable\)\}/);
  assert.doesNotMatch(mission, /tools\.map\(tool =>.*execute|onExecuteTool/);
});

test("Workspace persistence remains strict while the page runtime uses explicit bounded opt-in tasks", async () => {
  const [core, mission, css] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
    read("src/mission-control.css"),
  ]);
  assert.match(core, /durability: "strict"/);
  assert.match(core, /catch \{\s*tx = this\.db\(\)\.transaction\(stores, "readwrite"\);/);
  assert.match(core, /executionEnabled: agent\.agentId !== "evolution-agent"/);
  assert.match(core, /executionMode: agent\.agentId === "evolution-agent" \? "governed-review-only" : "manual-user-triggered"/);
  assert.match(core, /automaticExecutionEnabled: false/);
  assert.match(core, /: "manual-user-triggered"/);
  assert.match(core, /page_runtime_required/);
  assert.match(core, /manual_user_triggered/);
  assert.match(mission, /Run next task/);
  assert.match(mission, /Run one manual dispatch cycle/);
  assert.match(mission, /Pause auto-run/);
  assert.match(mission, /automatic dispatch is limited to tasks created from completed financial searches/);
  assert.match(css, /\.mc-workspace-grid/);
  assert.match(css, /@media\(max-width:760px\)/);
});

test("Finance missions retain paired Entity Core and coordination provenance", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const panel = await read("src/coordination-bus/panel.tsx");
  assert.match(core, /sourceEntityTaskId/);
  assert.match(core, /sourceCoordinationMessageId/);
  assert.match(core, /intakeSource/);
  assert.match(core, /Entity Core mission intake requires both its source task and coordination message references/);
  assert.match(panel, /Accept & create Finance mission/);
  assert.match(panel, /sourceCoordinationMessageId === message\.messageId/);
});

test("Entity Core mission intake is idempotent per coordination message", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /sourceCoordinationMessageId", "sourceCoordinationMessageId"/);
  assert.match(core, /unique: [\s\S]{0,220}claimDispositions[\s\S]{0,80}requestId/);
  assert.match(core, /find\(\(item\) => item\.sourceCoordinationMessageId === sourceCoordinationMessageId\)/);
  assert.match(core, /The source message index arbitrates concurrent Commander acceptance/);
  assert.match(core, /sourceEntityTaskId, sourceCoordinationMessageId/);
  assert.match(core, /snapshot\.schemaVersion === 4/);
  assert.match(core, /\|\| snapshot\.schemaVersion === BROWSER_AGENT_OS_SCHEMA_VERSION/);
});

test("Entity Core offers browser-native Hindi speech and review-before-send dictation", async () => {
  const chat = await read("src/entity-core-chat.tsx");
  const css = await read("src/entity-core-chat.css");
  assert.match(chat, /utterance\.lang = selectedVoice\?\.lang \|\| speechLanguage/);
  assert.match(chat, /sharedEntityCoreModelCentre\.generate\(\[/);
  assert.match(chat, /speechText/);
  assert.match(chat, /Hindi translation generated locally/);
  assert.match(chat, /recognition\.lang = speechLanguage/);
  assert.match(chat, /setDraft\(\(current\) => current\.trim\(\) \? current\.trimEnd\(\) \+ " " \+ transcript : transcript\)/);
  assert.match(chat, /Speak in /);
  assert.match(chat, /Pause audio/);
  assert.match(chat, /Resume audio/);
  assert.match(chat, /Stop audio/);
  assert.match(chat, /dictation added to the message\. Review it before sending\./i);
  assert.match(chat, /recognition\.start\(\)/);
  assert.match(chat, /speechSynthesis\.cancel\(\)/);
  assert.match(chat, /entity-chat-voice-actions/);
  assert.match(css, /\.entity-chat-voice-actions/);
});

test("Entity Core chat dispatches user-supplied experience observations through its planned UX skill", async () => {
  const [chat, planner, skills] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/entity-core-planner.mjs"),
    read("src/entity-core-skills.ts"),
  ]);
  assert.match(chat, /experienceReviewRequested = executionPlan\.experienceReviewRequested/);
  assert.match(chat, /const executeUxReviewCapability = async/);
  assert.match(chat, /"entity-core-ux-review": \(\) => executeUxReviewCapability\(\)/);
  assert.match(chat, /const \{ reviewFirstPartyExperience: reviewExperience \} = await import\("\.\/entity-core-experience-review"\)/);
  assert.match(chat, /reviewExperience\(observation\)/);
  assert.match(planner, /experienceReviewRequested: experience/);
  assert.match(planner, /experience: "general\.first-party-experience-review"/);
  assert.match(skills, /reviewFirstPartyUX/);
});

test("Entity Core chat routes connector and local-activity work through the shared capability planner", async () => {
  const [chat, planner, taskCore] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/entity-core-planner.mjs"),
    read("src/autonomous-entity-core.ts"),
  ]);
  assert.match(chat, /connectorIntent = detectEntityConnectorIntent\(userText\)/);
  assert.match(chat, /planEntityCoreRequest\(\{/);
  assert.match(chat, /if \(taskTraceReviewRequested \|\| experienceReviewRequested/);
  assert.match(chat, /taskCapability === "general\.public-web-research" && !publicResearchResult/);
  assert.match(chat, /taskCapability === "general\.local-document-analysis" && !localDocumentResult/);
  assert.match(chat, /connectorIntent === "github" \|\| connectorIntent === "render"[\s\S]*?connectorReadResult/);
  assert.match(chat, /const executeTaskHistoryCapability = async/);
  assert.match(chat, /"entity-core-task-history": \(\) => executeTaskHistoryCapability\(\)/);
  assert.match(chat, /Recent Entity Core activity/);
  assert.match(chat, /This view uses local task records only/);
  assert.match(planner, /github: "general\.github-readonly"/);
  assert.match(planner, /render: "general\.render-readonly"/);
  assert.match(planner, /connected: "general\.connected-app-review"/);
  assert.match(planner, /activity: "general\.local-evidence-memory"/);
  assert.match(taskCore, /"general\.github-readonly"/);
  assert.match(taskCore, /"general\.render-readonly"/);
  assert.match(taskCore, /"general\.local-evidence-memory"/);
});


test("Skill Centre keeps combined GitHub and Render comparison unavailable until a dedicated executor exists", async () => {
  const [skills, capabilities, consoleSource] = await Promise.all([
    read("src/entity-core-skills.ts"),
    read("src/entity-core-capabilities.ts"),
    read("src/autonomous-entity-console.tsx"),
  ]);
  assert.match(skills, /skillId: "general\.connected-app-review"/);
  assert.match(skills, /handlerId: "readConnectedApps"/);
  assert.match(skills, /requiredExecutorIds: \["entity-core-connected-app-review"\]/);
  assert.doesNotMatch(skills, /"entity-core-connected-app-review",/);
  assert.match(skills, /Both user-selected resources must be connected/);
  assert.match(capabilities, /id: "general\.connected-app-review"/);
  assert.match(capabilities, /runtime\.githubReadOnlyAvailable && runtime\.renderReadOnlyAvailable/);
  assert.match(consoleSource, /getEntityCoreSkills\(capabilityRows, ENTITY_CORE_APPLICATION_EXECUTOR_IDS\)/);
  assert.match(consoleSource, /ENTITY_CORE_APPLICATION_EXECUTOR_IDS/);
});

test("the optional tools console does not interrupt a task owned by the active chat tab", async () => {
  const [consoleSource, chatSource] = await Promise.all([
    read("src/autonomous-entity-console.tsx"),
    read("src/entity-core-chat.tsx"),
  ]);
  assert.doesNotMatch(consoleSource, /interruptUnfinishedEntityTasks/);
  assert.match(chatSource, /interruptUnfinishedEntityTasks\(state, new Date\(\), undefined, executionSessionId, true\)/);
  assert.match(chatSource, /const ENTITY_CHAT_DOCUMENT_EXECUTION_SESSION_ID = createEntityChatDocumentExecutionSessionId\(\)/);
});

test("Entity Core uses the shared versioned planner and persists its plan without dumping internals into the transcript", async () => {
  const [chat, planner, registry, core] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/entity-core-planner.mjs"),
    read("src/entity-core-intent-registry.mjs"),
    read("src/autonomous-entity-core.ts"),
  ]);
  assert.match(chat, /await import\("\.\/entity-core-planner\.mjs"\)/);
  assert.match(chat, /const executionPlan = planEntityCoreRequest\(/);
  assert.match(chat, /executionPlan: executionPlan\.plan/,
    "The shared planner output remains attached to the canonical task.");
  assert.doesNotMatch(chat, /Execution plan · |These are planned steps, not completed operations/,
    "The internal plan is retained in the task ledger, not printed as assistant transcript filler.");
  assert.match(registry, /route: "finance-news-direct-research"/,
    "Finance & News remains an explicit capability in the typed planner registry.");
  assert.match(planner, /produce-analysis-and-scenarios/);
  assert.doesNotMatch(planner, /await-human-acceptance/);
  assert.match(planner, /preserve-source-provenance/);
  assert.match(core, /executionPlan\?: EntityExecutionPlan \| null/);
  assert.match(core, /executionPlan,\s*resumeAttempts: 0,\s*lastResumedAt: null,\s*executionSessionId: draft\.executionSessionId/);
});

test("Entity Core code assistance uses the local model without enabling code execution or repository writes", async () => {
  const [chat, planner, registry, skills, capabilities, consoleSource] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/entity-core-planner.mjs"),
    read("src/entity-core-intent-registry.mjs"),
    read("src/entity-core-skills.ts"),
    read("src/entity-core-capabilities.ts"),
    read("src/autonomous-entity-console.tsx"),
  ]);
  assert.match(chat, /const CODE_ASSISTANCE_SYSTEM_PROMPT/);
  assert.match(chat, /Never execute, import, compile, shell out, install packages, modify local files or write to a repository/);
  assert.match(chat, /const codeAssistanceRequested = executionPlan\.codeRelated/);
  assert.match(chat, /maxTokens: codeAssistanceRequested \? 768 : 512/);
  assert.match(registry, /route: "coding-assistance"/);
  assert.match(registry, /route: "source-code-review"/);
  assert.match(skills, /skillId: "general\.coding-assistance"/);
  assert.match(skills, /handlerId: "generateCodeWithLocalModel"/);
  assert.match(capabilities, /id: "general\.coding-assistance"/);
  assert.match(capabilities, /runtime\.localModelLoaded/);
  assert.match(consoleSource, /getEntityCoreSkills\(capabilityRows, ENTITY_CORE_APPLICATION_EXECUTOR_IDS\)/);
  assert.match(consoleSource, /ENTITY_CORE_APPLICATION_EXECUTOR_IDS/);
  assert.match(skills, /requiredExecutorIds: \["entity-core-coding-assistance"\]/);
  assert.match(chat, /"entity-core-coding-assistance": \(input\) => \{\s*setActiveCapabilityIdentity\(input\);\s*return executeCodingAssistanceCapability\(input\);\s*\}/);
  const codingHandlerStart = chat.indexOf("const executeCodingAssistanceCapability = async");
  const pipelineStart = chat.indexOf("const executeConversationCompletionPipeline = async", codingHandlerStart);
  assert.ok(codingHandlerStart >= 0 && pipelineStart > codingHandlerStart,
    "Coding assistance must remain a dedicated executor.");
  const handler = chat.slice(codingHandlerStart, pipelineStart);
  assert.match(handler, /const executeCodingAssistanceCapability = async \(input: UniversalEntityExecutorInput\) =>/);
});

test("Entity Core can export an assistant report as a local Markdown file with source provenance", async () => {
  const chat = await read("src/entity-core-chat.tsx");
  assert.match(chat, /const exportAssistantMessage = useCallback/);
  assert.match(chat, /text\/markdown;charset=utf-8/);
  assert.match(chat, /URL\.createObjectURL/);
  assert.match(chat, /URL\.revokeObjectURL/);
  assert.match(chat, /## Sources/);
  assert.match(chat, /source\.publishedAt/);
  assert.match(chat, /source\.retrievedAt/);
  assert.match(chat, /Export Markdown/);
});

test("Entity Core retrieves a bounded number of public pages after search and keeps provenance separate", async () => {
  const [chat, pageRetrieval, sourceCandidates, store, reader, readerTests] = await Promise.all([
    read("src/entity-core-chat.tsx"),
    read("src/entity-core-public-page-retrieval.mjs"),
    read("src/entity-core-quant-source-candidates.mjs"),
    read("src/entity-chat-store.ts"),
    read("research-page.mjs"),
    read("research-page.test.mjs"),
  ]);
  assert.match(pageRetrieval, /MAX_ENTITY_CORE_RESEARCH_PAGE_FETCHES = 2/);
  assert.match(pageRetrieval, /sanitizeEntityCoreCapturedPageExcerpt\(pageText\)/);
  assert.match(sourceCandidates, /MAX_SOURCE_EXCERPT_CHARS = 2_200/);
  assert.match(sourceCandidates, /function cleanExcerpt\(value\)/);
  assert.match(pageRetrieval, /fetchImpl\("\/api\/v1\/research\/page"/);
  assert.match(pageRetrieval, /pagePublishedAt/);
  assert.match(pageRetrieval, /pageRetrievedAt/);
  assert.match(pageRetrieval, /pageStatus = "retrieved-unverified"/);
  assert.match(chat, /did not return a valid retrieval timestamp; source dates were not invented/);
  assert.match(chat, /Search snippet only · page not retrieved/);
  assert.match(chat, /Extracted page text available · unverified/);
  assert.match(chat, /Retrieved page excerpt \(unverified\)/);
  assert.match(store, /pageExcerpt\?: string \| null/);
  assert.match(reader, /function resolvePublicAddress/);
  assert.match(reader, /isPublicIpv4/);
  assert.match(reader, /MAX_PAGE_BYTES = 1_000_000/);
  assert.match(reader, /MAX_REDIRECTS = 2/);
  assert.match(reader, /MAX_CALLS_PER_MINUTE = 12/);
  assert.match(readerTests, /validates every redirect hop/);
  assert.match(readerTests, /rejects DNS answers in private, loopback, link-local and reserved IPv4 ranges/);
});

test("Browser Agent OS rejects an evidence idempotency key reused for a different source URL", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const helper = await read("src/browser-agent-os/evidence-idempotency.mjs");
  assert.match(core, /url\.hash = ""/);
  assert.match(core, /existingUrl\.toString\(\) !== url\.toString\(\)/);
  assert.match(core, /different source URL; refusing to reuse an unrelated evidence record/);
  assert.match(helper, /createSourceEvidenceIdempotencyKey/);
  assert.match(helper, /crypto\.subtle\.digest\("SHA-256"/);
});

test("UX Intelligence news event timeline skill is versioned and treats grouping as unverified", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /skillId: "news-event-timeline"/);
  assert.match(core, /version: "2\.1\.0"/);
  assert.match(core, /repeated canonical URLs are duplicate-source candidates/);
  assert.match(core, /exact normalized headline plus explicit event date is a same-event candidate/);
  assert.match(core, /similar headlines are related candidates and remain separate/);
  assert.match(core, /never treat multiple grouped reports as independent corroboration/);
});

test("Browser Agent OS uses one versioned tool manifest for task routing and skill ownership", () => {
  assert.equal(BROWSER_AGENT_TOOL_REGISTRY_VERSION, "1.0.0");
  assert.equal(validateBrowserAgentToolRegistry(), true);
  assert.equal(validateSharedAgentToolContractRegistry(BROWSER_AGENT_TOOL_CONTRACTS), true);
  const contractsById = new Map(BROWSER_AGENT_TOOL_CONTRACTS.map((tool) => [tool.toolId, tool]));
  const browserRisk = contractsById.get("evidence-validator");
  assert.equal(browserRisk.contractId, "browser-agent-os:evidence-validator");
  assert.deepEqual(browserRisk.ownerAgentIds, ["risk-auditor"]);
  assert.deepEqual(browserRisk.executableAgentIds, ["risk-auditor"]);
  assert.deepEqual(browserRisk.permissionKeys, ["audit.verify"]);
  assert.equal(browserRisk.executorId, "browser-agent-execution-runtime");
  assert.equal(browserRisk.registrationStatus, "enabled");
  assert.equal(browserRisk.executable, true);
  assert.deepEqual(getBrowserAgentToolContracts("data-scout").map(item => item.toolId), ["public-web-search"]);
  assert.deepEqual(getBrowserAgentToolContracts("risk-auditor").map(item => item.toolId), ["evidence-validator"]);
  assert.deepEqual(getBrowserAgentToolContracts("quant-strategist").map(item => item.toolId), ["finance-calculator"]);
  assert.deepEqual(getBrowserAgentToolContracts("ux-intelligence").map(item => item.toolId).sort(), ["news-source-triage", "ux-experience-review"]);
  assert.deepEqual(getBrowserAgentToolContracts("evolution-agent"), []);
  assert.throws(() => getBrowserAgentToolContracts(""), /registered Browser Agent OS identity/);
  const byId = new Map(BROWSER_AGENT_TOOL_REGISTRY.map((tool) => [tool.toolId, tool]));
  assert.equal(byId.size, BROWSER_AGENT_TOOL_REGISTRY.length,
    "tool IDs must be unique");
  assert.equal(byId.get("public-web-search").agentIds[0], "data-scout");
  assert.equal(byId.get("evidence-validator").agentIds[0], "risk-auditor");
  assert.equal(byId.get("news-source-triage").agentIds[0], "ux-intelligence");
  assert.equal(byId.get("news-source-triage").taskTypes.includes("news_research"), true);
  assert.equal(byId.get("ux-experience-review").taskTypes.includes("ux_audit"), true);

  assert.equal(resolveBrowserAgentTool("data-scout", "finance_research").toolId, "public-web-search");
  assert.equal(resolveBrowserAgentTool("quant-strategist", "finance_calculation").toolId, "finance-calculator");
  assert.equal(resolveBrowserAgentTool("risk-auditor", "risk_review").toolId, "evidence-validator");
  assert.equal(resolveBrowserAgentTool("ux-intelligence", "news_research").toolId, "news-source-triage");
  assert.equal(resolveBrowserAgentTool("ux-intelligence", "ux_audit").toolId, "ux-experience-review");
  assert.equal(resolveBrowserAgentTool("ux-intelligence").toolId, "news-source-triage");
  assert.throws(() => resolveBrowserAgentTool("commander"), /Commander coordinates/i);
  assert.throws(() => resolveBrowserAgentTool("data-scout", "news_research"), /No enabled Browser Agent tool contract/i);

  assert.equal(assertBrowserAgentSkillToolBindings([
    { skillId: "data-scout-source-review", agentId: "data-scout", permittedToolIds: ["public-web-search"] },
    { skillId: "risk-evidence-review", agentId: "risk-auditor", permittedToolIds: ["evidence-validator"] },
    { skillId: "evolution-advisory", agentId: "evolution-agent", permittedToolIds: [] },
  ]), true);
  assert.throws(
    () => assertBrowserAgentSkillToolBindings([
      { skillId: "invalid-cross-agent-skill", agentId: "data-scout", permittedToolIds: ["evidence-validator"] },
    ]),
    /owned by another agent/i,
  );
  assert.throws(
    () => assertBrowserAgentSkillToolBindings([
      { skillId: "unknown-tool-skill", agentId: "data-scout", permittedToolIds: ["not-registered"] },
    ]),
    /unregistered tool/i,
  );
});

test("browser Agent OS delegation response schema accepts only bounded executable child requests", () => {
  const normalized = normalizeAgentResponse({
    summary: "The current task needs one calculation and a separate source capture.",
    delegations: [
      { agentId: "quant-strategist", taskType: "finance_calculation", objective: "Calculate a supplied percentage change.", input: { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } }, priority: 3 },
      { agentId: "data-scout", taskType: "finance_research", objective: "Capture the official source excerpt for the supplied finance claim.", input: { sources: [{ sourceName: "RBI", claim: "A supplied finance claim", sourceLocation: "https://www.rbi.org.in", content: "User supplied excerpt", retrievedAtUtc: "2026-12-06T00:00:00Z", ttlSeconds: 3600 }] } },
      { agentId: "ux-intelligence", taskType: "ux_audit", objective: "Review the supplied interface observations for mobile and accessibility issues.", input: { uxObservations: ["Mobile spacing and keyboard focus"] } },
    ],
  });
  assert.equal(normalized.delegations.length, 3);
  assert.equal(normalized.delegations[0].agentId, "quant-strategist");
  assert.equal(normalized.delegations[0].input.calculation.toValue, 105);
  assert.equal(normalized.delegations[1].taskType, "finance_research");
  assert.equal(normalized.delegations[2].agentId, "ux-intelligence");
  assert.equal(
    validateTaskInputs("quant-strategist", { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } }, "finance_calculation").toolId,
    "finance-calculator",
  );
  assert.equal(
    validateTaskInputs("ux-intelligence", { uxObservations: ["Mobile spacing and keyboard focus"] }, "ux_audit").toolId,
    "ux-experience-review",
  );
  assert.throws(
    () => validateTaskInputs("quant-strategist", { operation: "percent_change", fromValue: 100, toValue: 105 }, "finance_calculation"),
    /calculation object/i,
  );
  assert.throws(() => normalizeAgentResponse({
    summary: "Too many independent child requests.",
    delegations: Array.from({ length: 4 }, (_, index) => ({
      agentId: "quant-strategist", taskType: "finance_calculation",
      objective: "Calculate bounded sensitivity case " + index + ".",
      input: { operation: "percent_change", fromValue: 100, toValue: 101 + index },
    })),
  }), /at most three delegated child tasks/i);
  assert.throws(() => normalizeAgentResponse({
    summary: "Risk must independently verify work.",
    delegations: [{ agentId: "risk-auditor", taskType: "risk_review", objective: "Review a child artifact.", input: { targetTaskId: "task-1" } }],
  }), /only Data Scout, Quant Strategist or UX Intelligence|not permitted/i);
  assert.throws(() => normalizeAgentResponse({
    summary: "Prohibited output.",
    delegations: [{ agentId: "quant-strategist", taskType: "finance_calculation", objective: "Place a live trade.", input: {} }],
  }), /finance-only|prohibited/i);
  assert.throws(() => normalizeAgentResponse({
    summary: "This requires Commander review.",
    requestReview: true,
    delegations: [{ agentId: "data-scout", taskType: "finance_research", objective: "Capture the relevant official source.", input: { sources: [{}] } }],
  }), /cannot delegate.*requesting Commander review/i);
});

test("browser IndexedDB task lineage enforces permission, ownership, same-mission, depth and child-count boundaries", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /\["parentTaskId", "parentTaskId"\]/);
  assert.match(core, /requestedByAgentId === "commander"/);
  assert.match(core, /permissions\.includes\("tasks\.assign"\)/);
  assert.match(core, /permissions\.includes\("tasks\.request"\)/);
  assert.match(core, /parent\.agentId !== requestedByAgentId/);
  assert.match(core, /parent\.status !== "running"/);
  assert.match(core, /parent\.missionId !== missionId/);
  assert.match(core, /delegationDepth\(parentTaskIdInput, tasks\) >= MAX_TASK_DELEGATION_DEPTH/);
  assert.match(core, /MAX_TASK_DELEGATION_DEPTH = 2/);
  assert.match(core, /MAX_CHILD_TASKS_PER_PARENT = 3/);
  assert.match(core, /childCount >= MAX_CHILD_TASKS_PER_PARENT/);
  assert.match(core, /result = \{ \.\.\.duplicate, reused: true \}/);
  assert.match(core, /async enqueueDelegatedTasks\(/);
  assert.match(core, /projectedChildCount >= MAX_CHILD_TASKS_PER_PARENT/);
  assert.match(core, /delegation_batch_committed/);
  assert.match(core, /sameRequest/);
  assert.match(core, /Public-news delegation must create exactly one matching Data Scout child/);
  assert.match(core, /childInput\.autoDispatch !== parentInput\.autoDispatch/);
  assert.match(core, /requests\.length === 1/);
  assert.match(core, /item\.verificationStatus !== "failed"/);
  assert.match(core, /\["failed", "blocked", "cancelled"\]\.includes\(String\(item\.status\)\)/);
  assert.match(core, /delegatedTaskMatch/);
  assert.match(core, /messageType: "task_request"/);
  assert.match(core, /tx\.objectStore\("tasks"\)\.add\(task\)/);
  assert.match(core, /tx\.objectStore\("messages"\)\.add\(/);
  assert.match(core, /parentTaskId: parent\?\.taskId \?\? null/);
  assert.match(core, /handoffMessageId/);
});

test("browser parent context exposes only Risk-verified child artifacts and task-scoped inbox handoffs", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const contextStart = core.indexOf("async getTaskContext(");
  const contextEnd = core.indexOf("\n  async saveCheckpoint", contextStart);
  assert.ok(contextStart >= 0 && contextEnd > contextStart);
  const context = core.slice(contextStart, contextEnd);
  assert.match(context, /item\.parentTaskId === taskId/);
  assert.match(context, /child\.verificationStatus === "passed"/);
  assert.match(context, /agentId === "risk-auditor" && task\.taskType === "risk_review"/);
  assert.match(context, /riskTargetTaskId/);
  assert.match(context, /recordTaskId === taskId \|\| recordTaskId === riskTargetTaskId/);
  assert.match(context, /lineageTask\.verificationStatus !== "passed"/);
  assert.match(context, /parentTaskId === taskId\) return true/);
  assert.match(context, /visitedTaskIds\.has\(parentTaskId\)/);
  assert.match(context, /item\.missionId === task\.missionId && isRecordVisible\(item\.taskId\)/);
  assert.match(context, /visibleArtifacts\.slice\(-10\)/);
  assert.match(context, /\(message\.payload as Record<string, unknown> \| undefined\)\?\.taskId === taskId/);
  assert.match(context, /verifiedArtifact/);
  assert.match(context, /inboxMessages/);
  const childListStart = core.indexOf("async listChildTasks(");
  const childListEnd = core.indexOf("\n  async listMissions", childListStart);
  assert.ok(childListStart >= 0 && childListEnd > childListStart);
  const childList = core.slice(childListStart, childListEnd);
  assert.match(childList, /viewerAgentId === "commander"/);
  assert.match(childList, /tasks\.review/);
  assert.match(childList, /parent\.agentId !== viewerAgentId/);
  assert.match(childList, /child\.verificationStatus === "passed"/);
  assert.match(childList, /verifiedArtifact/);
});

test("browser parent waits, blocks on failed descendants, and can resume only after all child Risk checks pass", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const waitStart = core.indexOf("async waitForChildren(");
  const waitEnd = core.indexOf("\n  async completeTask", waitStart);
  assert.ok(waitStart >= 0 && waitEnd > waitStart);
  const wait = core.slice(waitStart, waitEnd);
  assert.match(wait, /parent\.status !== "running"/);
  assert.match(wait, /child\.verificationStatus === "failed"/);
  assert.match(wait, /status: "waiting_children"/);
  assert.match(wait, /status: "completed"/);
  assert.match(wait, /task_waiting_for_children/);
  const completeStart = core.indexOf("async completeTask(");
  const completeEnd = core.indexOf("\n  async blockTaskForReview", completeStart);
  const complete = core.slice(completeStart, completeEnd);
  assert.match(complete, /getAll\(\)/);
  assert.match(complete, /child\.status !== "completed" \|\| child\.verificationStatus !== "passed"/);
  assert.match(complete, /abort\(new Error\("Parent task cannot complete/);
  assert.match(complete, /Delegated children always receive a distinct top-level Risk task/);
  assert.match(complete, /existingReview/);
  assert.match(complete, /agentId: "risk-auditor"/);
  assert.match(complete, /taskType: "risk_review"/);
  assert.match(complete, /autoDispatch === true/);
  assert.match(complete, /\? \{ autoDispatch: true \}/);
  assert.match(complete, /input: \{/);
  assert.match(complete, /targetTaskId: taskId/);
  assert.match(complete, /delegated_child_risk_review_queued/);
  assert.match(complete, /handoffMessageId/);
  assert.match(complete, /tx\.objectStore\("messages"\)\.add\(/);
  assert.match(complete, /recipientAgentId: "risk-auditor"/);
  assert.match(complete, /handoffKind: "delegated_child_risk_review"/);
  assert.match(complete, /existingReview/);
  assert.match(complete, /autoDispatch === true/);
  assert.match(complete, /\? \{ autoDispatch: true \}/);
  assert.match(complete, /input: \{/);
  assert.match(complete, /targetTaskId: taskId/);
  assert.match(complete, /requestedByAgentId: "commander"/);
  assert.match(complete, /agentId: "risk-auditor"/);
  assert.match(core, /function blockDelegationAncestors/);
  assert.match(core, /failedDescendantTaskId/);
  assert.match(core, /failedDescendantAgentId/);
  assert.match(core, /blockDelegationAncestors\(tx, taskRows, runRows, updatedTask/);
  assert.match(core, /const riskTargetTaskId = updatedTask\.agentId === "risk-auditor"/);
  assert.match(core, /item\.taskId === riskTargetTaskId/);
  assert.match(core, /blockDelegationAncestors\(tx, taskRows, runRows, escalationSource/);
  const verificationStart = core.indexOf("async verifyTask(");
  const verificationEnd = core.indexOf("\n  async listModels", verificationStart);
  const verification = core.slice(verificationStart, verificationEnd);
  assert.match(verification, /delegated_parent_requeued/);
  assert.match(verification, /child\.status === "completed" && child\.verificationStatus === "passed"/);
  assert.match(verification, /openCriticalVeto/);
  assert.match(verification, /otherBlockedTasks/);
  assert.match(verification, /status: "queued"/);
  assert.match(verification, /const verifyTrace = \{[\s\S]*?createdAt: timestamp,/ ,
    "Risk terminal trace must share the exact reviewer task/run completion timestamp.");
  assert.match(core, /BROWSER_AGENT_OS_SCHEMA_VERSION = 9/);
  assert.match(core, /route === "\/runtime\/wait-children"/);
});

test("browser execution runtime creates bounded child handoffs then yields and resumes from its checkpoint", async () => {
  const runtime = await read("src/browser-agent-os/execution-runtime.ts");
  const contract = await read("src/browser-agent-os/runtime-contract.mjs");
  const mission = await read("src/mission-control.tsx");
  assert.match(runtime, /delegations/);
  assert.match(runtime, /parentTaskId: context\.task\.parentTaskId/);
  assert.match(runtime, /delegatedChildren: context\.delegatedChildren/);
  assert.match(runtime, /inboxMessages: context\.inboxMessages/);
  assert.match(runtime, /\/missions\/.*\/delegated-tasks/);
  assert.match(runtime, /Committing delegated tasks and inbox handoffs atomically/);
  assert.match(runtime, /\/runtime\/wait-children/);
  assert.match(runtime, /status: "waiting_for_children"/);
  assert.match(runtime, /resume it from its saved tool checkpoint/);
  assert.match(contract, /input\.delegations\.length > 3/);
  assert.match(contract, /"ux-intelligence": \["news_research", "ux_audit"\]/);
  assert.doesNotMatch(contract, /"risk-auditor": \["risk_review"\]/);
  assert.match(mission, /waitingChildren/);
  assert.match(mission, /waiting for delegated children/);
  assert.match(mission, /mc-task-children/);
});

test("an exact Browser Agent OS task claim does not recover another expired same-agent lease", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const claimStart = core.indexOf("async claimNextTask(");
  const claimEnd = core.indexOf("\n  async getTaskContext", claimStart);
  assert.ok(claimStart >= 0 && claimEnd > claimStart);
  const claim = core.slice(claimStart, claimEnd);
  const recoveryStart = claim.indexOf("for (const stale of tasks.filter((item) =>");
  const recoveryEnd = claim.indexOf(")) {", recoveryStart);
  assert.ok(recoveryStart >= 0 && recoveryEnd > recoveryStart);
  const recoveryFilter = claim.slice(recoveryStart, recoveryEnd);
  assert.match(recoveryFilter, /item\.agentId === agentId/);
  assert.match(recoveryFilter, /\(!requestedTaskId \|\| String\(item\.taskId \?\? ""\) === requestedTaskId\)/,
    "an exact claim must recover only the requested task's expired lease");
  assert.match(recoveryFilter, /\(!missionId \|\| item\.missionId === missionId\)/,
    "a mission-scoped claim must not recover another mission's task");
  assert.match(recoveryFilter, /item\.status === "running"/);
  assert.match(recoveryFilter, /item\.leaseUntil <= now/);
  assert.match(claim, /const next = tasks\.map\(\(item\) => recoveredTaskIds\.has/);
});

test("the first claim after lease expiry can immediately reclaim the recovered task", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const claimStart = core.indexOf("async claimNextTask(");
  const claimEnd = core.indexOf("\n  async getTaskContext", claimStart);
  assert.ok(claimStart >= 0 && claimEnd > claimStart);
  const claim = core.slice(claimStart, claimEnd);
  const recovery = claim.indexOf("const recoveredTaskIds = new Set<string>()");
  const requeue = claim.indexOf("leaseUntil: null", recovery);
  const candidate = claim.indexOf("const next = tasks.map((item) => recoveredTaskIds.has", requeue);
  const result = claim.indexOf('result = { status: "claimed"', candidate);
  assert.ok(recovery >= 0 && requeue > recovery && candidate > requeue && result > candidate,
    "Recovered task IDs must be reintroduced into the candidate list before returning idle.");
  assert.match(claim, /Expired user-triggered task lease was recovered and returned to the queue/);
  assert.match(claim, /leaseUntil: null, updatedAt: now/);
  assert.match(claim, /latestCheckpoint/);
});

test("cross-runtime handoff checkpoints persist one immutable terminal decision per source message", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const panel = await read("src/coordination-bus/panel.tsx");
  const chromiumAcceptance = await read(".qa/agent-os-indexeddb-browser.mjs");
  assert.match(core, /dispatchCheckpoints: \{ keyPath: "checkpointId"/);
  assert.match(core, /\["sourceCoordinationMessageId", "sourceCoordinationMessageId"\]/);
  assert.match(core, /unique: [\s\S]{0,220}claimDispositions[\s\S]{0,80}requestId/);
  assert.match(core, /target_mission_committed/);
  assert.match(core, /source_outcome_confirmed/);
  assert.match(core, /A terminal target dispatch checkpoint cannot be changed/);
  assert.match(panel, /Only the active Commander workspace can reconcile/);
  assert.match(core, /receiptId !== "dispatch_receipt_" \+ sourceCoordinationMessageId/);
  assert.match(core, /async listDispatchCheckpoints\(/);
  assert.match(core, /route === "\/dispatch-checkpoints"/);
  assert.match(core, /route === "\/dispatch-checkpoints\/reconcile"/);
  assert.match(panel, /Resume acceptance recovery/);
  assert.match(panel, /Reject handoff/);
  assert.match(panel, /Mark expired/);
  assert.match(panel, /Sync target checkpoint/);
  assert.match(panel, /syncTargetDispatchCheckpoint/);
  assert.match(chromiumAcceptance, /BrowserCoordinationBusCore/);
  assert.match(chromiumAcceptance, /await coordination\.sendMessage\(/);
  assert.match(chromiumAcceptance, /await client\.request\("\/missions", "POST"/);
  assert.match(chromiumAcceptance, /await coordination\.updateMessageStatus\(/);
  assert.match(chromiumAcceptance, /The second restart did not expose the committed source receipt/);
  assert.match(chromiumAcceptance, /await client\.request\("\/dispatch-checkpoints\/reconcile", "POST"/);
  assert.match(chromiumAcceptance, /second interruption/);
  assert.match(chromiumAcceptance, /executionSourceReceipt/);
  assert.match(chromiumAcceptance, /readExecutionHandoff/);
  assert.match(chromiumAcceptance, /allTasksRetainAcceptedSourceLineage/);
  assert.match(chromiumAcceptance, /acceptedSourceLineageOnAllSixTasks/);
  assert.match(chromiumAcceptance, /fabricatedSourceReceiptRejected/);
  assert.match(chromiumAcceptance, /The source Coordination Bus did not persist the/);
  assert.equal((chromiumAcceptance.match(/await page\.reload\(/g) ?? []).length, 2,
    "The real two-ledger browser test must restart both runtimes before source receipt and target checkpoint recovery.");
});

test("repeated expired browser task leases stop after the bounded attempt limit", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /MAX_TASK_LEASE_ATTEMPTS = 3/);
  assert.match(core, /const recoveryExhausted = attempts >= MAX_TASK_LEASE_ATTEMPTS/);
  assert.match(core, /status: recoveryExhausted \? "blocked" : "queued"/);
  assert.match(core, /recoveryBlockReason: "lease-attempt-limit"/);
  assert.match(core, /task_lease_recovery_exhausted/);
  assert.match(core, /blocked for Commander review/);
  assert.match(core, /const stores = \["agents", "tasks", "runs", "checkpoints", "trace", "messages"\]/);
  assert.match(core, /recipientAgentId: "commander"/);
  assert.match(core, /messageType: "review_request"/);
  assert.match(core, /recoveryBlockReason: "lease-attempt-limit"/);
  assert.match(core, /messageStore\.add\(/);
  assert.match(core, /reviewMessageId/);
  assert.match(core, /if \(!recoveryExhausted\) recoveredTaskIds\.add\(staleTaskId\)/);
});

test("Mission Control explains lease-exhausted blocked tasks with attempt count and review guidance", async () => {
  const mission = await read("src/mission-control.tsx");
  assert.match(mission, /attempts\?: number/);
  assert.match(mission, /recoveryBlockReason\?: string \| null/);
  assert.match(mission, /task\.recoveryBlockReason === "lease-attempt-limit"/);
  assert.match(mission, /reached the lease-recovery limit/);
  assert.match(mission, /paused for Commander review/);
  assert.match(mission, /will not be requeued automatically/);
  assert.match(mission, /mc-task-recovery-note/);
});

test("Commander inbox renders lease recovery requests with task context and a mission shortcut", async () => {
  const mission = await read("src/mission-control.tsx");
  const communicationStart = mission.indexOf("{tab === \"communication\"");
  const communicationEnd = mission.indexOf("{tab === \"trace\"", communicationStart);
  assert.ok(communicationStart >= 0 && communicationEnd > communicationStart);
  const inbox = mission.slice(communicationStart, communicationEnd);
  assert.match(inbox, /item\.messageType === "review_request"/);
  assert.match(inbox, /item\.payload\.reason/);
  assert.match(inbox, /item\.payload\.taskId/);
  assert.match(inbox, /item\.payload\.attempts/);
  assert.match(inbox, /item\.payload\.previousRunId/);
  assert.match(inbox, /Open affected mission/);
  assert.match(inbox, /void refresh\(item\.missionId \?\? undefined\)/);
  assert.doesNotMatch(inbox, /setSelectedMissionId\(item\.missionId/);
  assert.doesNotMatch(inbox, /void selectMission\(item\.missionId/);
  assert.match(mission, /className="mc-review-request"/);
});


test("specialist task authorization fails closed on missing role, tool and evidence permissions", async () => {
  const profile = (agentId, permissions) => ({ agentId, status: "active", permissions });
  const inputs = {
    "data-scout": {
      taskType: "finance_research",
      input: { sources: [{ claim: "supplied source claim" }] },
      permission: "finance.research.readonly",
      toolId: "public-web-search",
    },
    "quant-strategist": {
      taskType: "finance_calculation",
      input: { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } },
      permission: "finance.calculate",
      toolId: "finance-calculator",
    },
    "risk-auditor": {
      taskType: "risk_review",
      input: { targetTaskId: "task-1" },
      permission: "audit.verify",
      toolId: "evidence-validator",
    },
    "ux-intelligence": {
      taskType: "news_research",
      input: { newsArticles: [{
        publisher: "RBI",
        title: "Policy statement",
        claim: "The supplied article reports a policy decision.",
        sourceLocation: "https://www.rbi.org.in/",
        excerpt: "User-supplied source excerpt.",
      }] },
      permission: "news.intelligence.readonly",
      toolId: "news-source-triage",
    },
  };

  for (const [agentId, spec] of Object.entries(inputs)) {
    const permissions = ["tasks.execute", "tools.execute", spec.permission];
    if (agentId === "data-scout" || agentId === "ux-intelligence") permissions.push("evidence.create");
    const authorization = assertAgentTaskAuthorization(
      profile(agentId, permissions), agentId, spec.taskType, spec.input,
    );
    assert.deepEqual(authorization, { toolId: spec.toolId, permission: spec.permission });
  }
  const publicSearchAuthorization = assertAgentTaskAuthorization(
    profile("ux-intelligence", ["tasks.execute", "tools.execute", "news.intelligence.readonly", "evidence.create"]),
    "ux-intelligence",
    "news_research",
    { requestType: "public_news_search", query: "Latest RBI policy and banking updates", limit: 3, autoDispatch: false },
  );
  assert.deepEqual(publicSearchAuthorization, { toolId: "news-source-triage", permission: "news.intelligence.readonly" });
  const autoPublicSearchAuthorization = assertAgentTaskAuthorization(
    profile("ux-intelligence", ["tasks.execute", "tools.execute", "news.intelligence.readonly", "evidence.create"]),
    "ux-intelligence",
    "news_research",
    { requestType: "public_news_search", query: "Latest RBI policy", limit: 3, autoDispatch: true },
  );
  assert.deepEqual(autoPublicSearchAuthorization, { toolId: "news-source-triage", permission: "news.intelligence.readonly" });
  assert.throws(() => assertAgentTaskAuthorization(
    profile("ux-intelligence", ["tasks.execute", "tools.execute", "news.intelligence.readonly", "evidence.create"]),
    "ux-intelligence",
    "news_research",
    { requestType: "public_news_search", query: "Latest RBI policy", limit: 3 },
  ), /explicit owner-selected dispatch mode/);

  const dataScout = inputs["data-scout"];
  const basePermissions = ["tasks.execute", "tools.execute", "finance.research.readonly", "evidence.create"];
  assert.throws(
    () => assertAgentTaskAuthorization(profile("data-scout", ["tools.execute", "finance.research.readonly", "evidence.create"]), "data-scout", dataScout.taskType, dataScout.input),
    /tasks.execute/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization(profile("data-scout", ["tasks.execute", "finance.research.readonly", "evidence.create"]), "data-scout", dataScout.taskType, dataScout.input),
    /tools.execute/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization(profile("data-scout", ["tasks.execute", "tools.execute", "evidence.create"]), "data-scout", dataScout.taskType, dataScout.input),
    /finance.research.readonly/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization(profile("data-scout", basePermissions.filter((value) => value !== "evidence.create")), "data-scout", dataScout.taskType, dataScout.input),
    /evidence.create/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization({ ...profile("data-scout", basePermissions), status: "paused" }, "data-scout", dataScout.taskType, dataScout.input),
    /Paused agents/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization(profile("quant-strategist", ["tasks.execute", "tools.execute", "finance.calculate"]), "data-scout", dataScout.taskType, dataScout.input),
    /identity is not registered/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization(profile("data-scout", basePermissions), "data-scout", dataScout.taskType, { sources: [] }),
    /user-supplied official source records/,
  );
  assert.throws(
    () => assertAgentTaskAuthorization(profile("evolution-agent", ["learning.review"]), "evolution-agent", "finance_research", dataScout.input),
    /tasks.execute|No enabled executable tool/,
  );

  const core = await read("src/browser-agent-os/core.ts");
  assert.match(core, /assertAgentTaskAuthorization\(target, agentId, taskType, taskInput\)/);
  assert.match(core, /assertAgentTaskAuthorization\(target, request\.agentId, request\.taskType, request\.input\)/);
  assert.match(core, /assertAgentTaskAuthorization\(requester, requesterAgentId/);
  assert.match(core, /assertAgentTaskAuthorization\(agent, agentId, String\(next\.taskType/);
  assert.match(core, /assertAgentTaskAuthorization\(agent, agentId, String\(task\.taskType/);
  assert.match(core, /assertAgentTaskAuthorization\(reviewerAgent, reviewerAgentId/);
  assert.match(core, /\["agents", "tasks", "runs", \.\.\.additionalStores\]/);
  assert.match(core, /assertAgentTaskAuthorization\(agent, agentId, String\(task\.taskType\)/);
});


test("Browser Agent OS carries exact Entity Core origin metadata into top-level and delegated specialist tasks", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const taskStart = core.indexOf("async enqueueTask(");
  const taskEnd = core.indexOf("async enqueueDelegatedTasks(", taskStart);
  const childStart = taskEnd;
  const childEnd = core.indexOf("async sendMessage(", childStart);
  assert.ok(taskStart >= 0 && taskEnd > taskStart && childEnd > childStart);
  const enqueue = core.slice(taskStart, taskEnd);
  const delegated = core.slice(childStart, childEnd);
  assert.match(core, /function getEntityCoreMissionOrigin\(mission: Record<string, unknown>\)/);
  assert.match(core, /An Entity Core-origin mission must retain both its exact source task and accepted coordination message IDs/);
  assert.match(enqueue, /const entityCoreOrigin = getEntityCoreMissionOrigin\(mission\)/);
  assert.match(delegated, /const entityCoreOrigin = getEntityCoreMissionOrigin\(mission\)/);
  assert.match(enqueue, /\.\.\.entityCoreOrigin/);
  assert.match(delegated, /\.\.\.entityCoreOrigin/);
});


test("Browser Agent OS builds task-scoped model evidence only from its own terminal task, run and invocation records", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  for (const required of [
    "async listTaskModelEvidence(input: Record<string, unknown> = {})",
    "this.getOne<Record<string, unknown>>(\"tasks\", taskId)",
    "this.getOne<Record<string, unknown>>(\"agents\", requestedByAgentId)",
    "this.listModelInvocations({ taskId",
    "this.getAll<Record<string, unknown>>(\"runs\")",
    "sourceRun.taskId === taskId",
    "sourceRun.agentId === invocationAgentId",
    "sourceRun.missionId === task.missionId",
    "sourceRuntime: \"browser-agent-os\"",
    "route === \"/models/task-evidence\"",
    "includes(\"tasks.review\")",
    "complexity: request.complexity",
  ]) assert.ok(core.includes(required), "Missing Browser Agent OS evidence boundary: " + required);

  const projection = createModelEvidenceProjection({
    sourceRuntime: "browser-agent-os",
    task: { taskId: "browser-task-1", agentId: "data-scout", taskType: "finance_research", status: "completed", complexity: "standard", objective: "private objective" },
    invocation: {
      invocationId: "browser-inference-1", sourceRuntime: "browser-agent-os", sourceTaskId: "browser-task-1",
      sourceRunId: "browser-run-1", agentId: "data-scout", providerId: "browser-webgpu",
      providerKind: "browser_webllm", modelId: "qwen2.5-0.5b", status: "succeeded",
      durationMs: 200, recordedAt: "2026-12-07T12:00:00.000Z",
    },
  });
  const cohorts = groupModelEvidenceByCohort([projection], { now: "2026-12-07T13:00:00.000Z" });
  assert.equal(projection.sourceRuntime, "browser-agent-os");
  assert.equal(projection.taskProfileId, "agent-task:finance_research");
  assert.equal(cohorts.length, 1);
  assert.equal(cohorts[0].records.length, 1);
  assert.equal(JSON.stringify(projection).includes("private objective"), false);
});

test("Browser Agent OS task complexity remains explicitly unclassified unless declared", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  assert.ok(core.includes("const rawComplexity = input.complexity"));
  assert.ok(core.includes("Task complexity must be routine, standard, complex or unclassified."));
  assert.ok(core.includes("Delegated task complexity must be routine, standard, complex or unclassified."));
  assert.ok(core.includes("normalizeModelTaskComplexity(task.complexity)"));
});


test("Browser Agent OS cohort history uses verified terminal tasks and exact local model runs", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  for (const expected of [
    "async listTaskModelEvidenceCohort(input: Record<string, unknown> = {})",
    'this.getAll<Record<string, unknown>>("tasks")',
    'this.getAll<Record<string, unknown>>("runs")',
    'this.getAll<Record<string, unknown>>("invocations")',
    'task.verificationStatus !== "passed"',
    'invocation.taskRunId',
    'sourceRun.taskId === task.taskId',
    'sourceRun.agentId === agentId',
    'sourceRuntime: "browser-agent-os"',
    'maxInvocationsPerTask: 10',
    'maxTotalInvocations: taskLimit * 10',
    'completed_tasks_require_risk_auditor_pass',
    'route === "/models/task-evidence-history"',
  ]) assert.ok(core.includes(expected), "Missing Browser Agent OS history requirement: " + expected);

  const task = {
    taskId: "browser-history-task-1",
    agentId: "data-scout",
    taskType: "finance_research",
    status: "completed",
    verificationStatus: "passed",
    complexity: "routine",
  };
  const projection = createModelEvidenceProjection({
    sourceRuntime: "browser-agent-os",
    task,
    invocation: {
      invocationId: "browser-history-invocation-1",
      sourceRuntime: "browser-agent-os",
      sourceTaskId: task.taskId,
      sourceRunId: "browser-history-run-1",
      agentId: "data-scout",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      modelId: "qwen2.5-0.5b",
      status: "succeeded",
      durationMs: 220,
      recordedAt: "2026-12-07T12:00:00.000Z",
    },
  });
  const cohorts = groupModelEvidenceByCohort([projection], { now: "2026-12-07T13:00:00.000Z" });
  assert.equal(cohorts.length, 1);
  assert.equal(cohorts[0].records[0].sourceTaskId, task.taskId);
});


test("Browser Agent OS source-bound Quant candidate path stays browser-ledger-local and Risk-gated", async () => {
  const [core, runtime, contract, mission, candidateHelper] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/browser-agent-os/runtime-contract.mjs"),
    read("src/mission-control.tsx"),
    read("src/browser-agent-os/quant-source-candidates.mjs"),
  ]);
  assert.match(core, /route === "\/quant-source-candidates"/);
  assert.match(core, /listQuantSourceCandidates/);
  assert.match(core, /reviewerInvocationId/);
  assert.match(core, /sourceCandidateLineagePass/);
  assert.match(core, /validateBrowserQuantSourceCandidateLineage/);
  assert.match(core, /blocked_critical_veto/);
  assert.match(runtime, /Quant source candidate is no longer available/);
  assert.match(runtime, /sourceCandidateSnapshot/);
  assert.match(runtime, /source-bound sensitivity/);
  assert.match(runtime, /evidenceFactIds,/);
  assert.match(runtime, /sourceFactId/);
  assert.match(contract, /Source-bound Quant sensitivity must omit baseValue/);
  assert.match(mission, /Risk-reviewed Data Scout source candidate/);
  assert.match(mission, /Candidate truth and source independence are not assessed/);
  assert.match(mission, /sourceBinding:/);
  assert.match(candidateHelper, /claimTruthStatus: "not_assessed"/);
  assert.match(candidateHelper, /sourceIndependenceStatus: "not_assessed"/);
  assert.match(candidateHelper, /illustrative_sensitivity_not_forecast/);
  assert.doesNotMatch(candidateHelper, /from ["']node:/);
});


test("Browser Agent OS exposes a read-only Browser-ledger Evolution outcome evaluation", async () => {
  const [core, mission, helper] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/mission-control.tsx"),
    read("src/browser-agent-os/learning-impact.mjs"),
  ]);
  assert.match(core, /import \{ createBrowserLearningImpactReport \} from "\.\/learning-impact\.mjs"/);
  assert.match(core, /route === "\/learning\/impact"/);
  for (const store of ["tasks", "runs", "trace", "evidence", "calculations", "doctrine"]) {
    assert.match(core, new RegExp('this\\.getAll<Record<string, unknown>>\\("' + store + '"\\)'));
  }
  assert.match(mission, /api<BrowserLearningImpactReport>\("\/learning\/impact"\)/);
  assert.match(mission, /Browser outcome evaluation/);
  assert.match(mission, /Browser Agent OS ledger only/);
  assert.match(helper, /runtime: "browser-agent-os"/);
  assert.match(helper, /do not establish that doctrine caused a change/);
  assert.match(helper, /Browser records are not pooled with Node Agent OS or Entity Core/);
});


test("Browser Agent OS six-role mission acceptance is wired into CI with Commander news planning and governed Evolution", async () => {
  const [runtimeEntry, browserAcceptance, workflow, executionRuntime] = await Promise.all([
    read(".qa/browser-agent-runtime-entry.ts"),
    read(".qa/agent-os-six-role-browser.mjs"),
    read(".github/workflows/ci.yml"),
    read("src/browser-agent-os/execution-runtime.ts"),
  ]);
  assert.match(runtimeEntry, /planMissionWithCommander/);
  assert.match(runtimeEntry, /runBrowserLearningReview/);
  assert.match(browserAcceptance, /verifiedDeliverableCount: verifications\.length/);
  assert.match(browserAcceptance, /invocation\.outputHash === receipt\.reviewerOutputHash/);
  assert.match(browserAcceptance, /runBrowserLearningReview/);
  assert.match(browserAcceptance, /evolution-agent-governed-review/);
  assert.match(browserAcceptance, /automaticExecution !== false/);
  assert.match(workflow, /node \.qa\/agent-os-six-role-browser\.mjs/);
  assert.match(executionRuntime, /ux-intelligence.*news_research/);
});

test("Browser Agent OS v4 projects exact complex Quant receipts into the complex task-quality gate", async () => {
  const core = await read("src/browser-agent-os/core.ts");
  const receiptStart = core.indexOf("async listQualifiedTaskBenchmarkReceipts(");
  const receiptEnd = core.indexOf("\n  async recommendModelsV4(", receiptStart);
  const receiptProjection = core.slice(receiptStart, receiptEnd);
  assert.ok(receiptStart >= 0 && receiptEnd > receiptStart);
  assert.match(receiptProjection, /complexity: "standard" \| "complex"/);
  assert.match(receiptProjection, /const suite = complexity === "complex" \? BROWSER_QUANT_COMPLEX_SUITE : BROWSER_QUANT_STANDARD_SUITE/);
  assert.match(receiptProjection, /task\.complexity === complexity/);
  assert.match(receiptProjection, /input\.benchmarkSuiteId === suite\.suiteId/);
  assert.match(receiptProjection, /const benchmarkCaseIds = suite\.cases\.map/);
  assert.match(receiptProjection, /workUnitType: suite\.workUnitType/);
  assert.match(receiptProjection, /taskProfileId: suite\.taskProfileId/);
  assert.match(receiptProjection, /complexity,/);
  assert.match(receiptProjection, /sourceRuntime: "browser-agent-os"/);
  assert.match(receiptProjection, /verification\.reviewScope !== TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE/);
  assert.match(receiptProjection, /reviewerInvocationId/);
  assert.match(receiptProjection, /reviewTaskBenchmarkReceipt\(/);

  const recommendationStart = core.indexOf("async recommendModelsV4(");
  const recommendation = core.slice(recommendationStart);
  assert.match(recommendation, /taskProfile\.complexity === "standard" \|\| taskProfile\.complexity === "complex"/);
  assert.match(recommendation, /listQualifiedTaskBenchmarkReceipts\(agentId, taskType, taskProfile\.complexity, models, referenceTime\)/);
  assert.match(recommendation, /complexity: taskProfile\.complexity/);
  assert.match(recommendation, /qualifiedCount: taskBenchmarkReceipts\.length/);
  assert.match(recommendation, /taskProfile\.complexity !== "routine"/);
  assert.match(recommendation, /BROWSER_QUANT_COMPLEX_SUITE\.taskType/);
});

test("Browser complex Quant benchmark uses its exact suite, independent Risk replay and a still-blocked v4 profile", async () => {
  const [core, runtime, mission, policy, receiptContract] = await Promise.all([
    read("src/browser-agent-os/core.ts"),
    read("src/browser-agent-os/execution-runtime.ts"),
    read("src/mission-control.tsx"),
    read("agent-os/model-selection-policy-v4.mjs"),
    read("agent-os/task-benchmark-receipt-contract.mjs"),
  ]);
  assert.match(core, /QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as BROWSER_QUANT_COMPLEX_SUITE/);
  assert.match(core, /isQuantComplexBenchmarkTask/);
  assert.match(core, /targetTaskInput\.complexity === "complex"/);
  assert.match(core, /reviewQuantComplexBenchmarkArtifact\(output\)/);
  assert.match(core, /complexity: quantBenchmarkSuite\.complexity/);
  assert.match(core, /reviewTaskBenchmarkReceipt\(/);
  assert.match(core, /taskBenchmarkReceiptQualification: receiptQualification/);
  assert.match(runtime, /runBrowserQuantComplexTaskBenchmark/);
  assert.match(runtime, /evaluateQuantComplexBenchmarkCase/);
  assert.match(runtime, /reviewQuantComplexBenchmarkArtifact/);
  assert.match(runtime, /complexQuantBenchmark:/);
  assert.match(runtime, /COMPLEX QUANT MODEL-TASK BENCHMARK REVIEW/);
  assert.match(mission, /Run complex Quant benchmark \+ Risk review/);
  assert.match(mission, /complexity: "complex"/);
  assert.match(mission, /quantComplexBenchmarkResult\.receiptQualified/);
  assert.match(receiptContract, /QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as BROWSER_QUANT_COMPLEX_SUITE/);
  assert.match(policy, /runtimeExecutionCommissioned: false/);
  assert.match(policy, /recommendationAllowed: false/);
  assert.match(policy, /Recommendations remain blocked/);
  assert.match(policy, /qualified same-runtime Risk receipt/);
});
