import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
const SEC_INDEX_URL = "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html";
const RESEARCH_QUERY = "Apple Inc Form 10-K filing index accession 0000320193-26-000026 SEC official filing";

function chunksOf(result) {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBrowserBundle(input, name) {
  const result = await viteBuild({
    configFile: false,
    logLevel: "error",
    root: process.cwd(),
    build: {
      write: false,
      minify: false,
      target: "es2022",
      rollupOptions: {
        input: resolve(process.cwd(), input),
        output: { format: name === "DarkFinMoAcceptanceRuntime" ? "es" : "iife", name },
      },
    },
  });
  const chunks = chunksOf(result);
  assert.equal(chunks.length, 1, name + " must build to one self-contained browser chunk.");
  assert.ok(chunks[0].code.length > 1_000, name + " bundle must not be empty.");
  return chunks[0].code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "DarkFinMoAcceptanceWorker"),
  buildBrowserBundle(".qa/browser-agent-runtime-entry.ts", "DarkFinMoAcceptanceRuntime"),
]);
assert.match(workerSource, /BrowserAgentOSCore/, "The production Browser Agent OS worker must be bundled.");
assert.match(runtimeSource, /runBrowserAgentTask/, "The production specialist executor must be bundled.");
assert.match(runtimeSource, /runBrowserLearningReview/, "The production Evolution/Risk review path must be bundled.");

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  isMobile: false,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(25_000);
const pageErrors = [];
const timeline = [];
const searchCalls = [];
const pageReaderCalls = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  const url = new URL(request.url());
  if (url.pathname === "/api/v1/research/page" && request.method() === "POST") {
    pageReaderCalls.push({ url: request.url(), method: request.method() });
    timeline.push("page-reader");
  }
});

// Search discovery is intentionally a fixed qualification lead. The production
// page-reader endpoint is NOT intercepted: it must retrieve the live SEC filing-index page.
await page.route("**/api/v1/research/search", async (route) => {
  const request = route.request();
  const requestBody = request.method() === "POST" ? request.postDataJSON() : null;
  const query = typeof requestBody?.query === "string"
    ? requestBody.query
    : new URL(request.url()).searchParams.get("q") ?? "";
  searchCalls.push(query);
  timeline.push("search");
  const retrievedAt = new Date().toISOString();
  await route.fulfill({
    status: 200,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify({
      status: "ok",
      query,
      provider: "browser-real-source-fixed-qualification-lead",
      searchNode: "deterministic-test-input",
      retrievedAt,
      timeRange: null,
      newsOnlyFallback: false,
      warning: "Fixed test lead only. Data Scout must retrieve the original SEC filing-index page; this lead is not source evidence.",
      results: [{
        title: "Securities and Exchange Commission — Apple Inc. Form 10-K filing index",
        url: SEC_INDEX_URL,
        snippet: "Fixed acceptance lead only. Retrieve the original SEC filing-index page before using any of its text.",
        engine: "fixed_acceptance_input",
        publishedDate: null,
        publicationDateStatus: "not_provided",
        retrievedAt,
      }],
    }),
  });
});

try {
  const workerAcceptanceUrl = baseUrl + "/__darkfinmo-browser-real-source-acceptance__";
  await context.addInitScript(({ source }) => {
    const NativeWorker = globalThis.Worker;
    class AcceptanceWorker extends NativeWorker {
      constructor(_url, options) {
        const blob = new Blob([source], { type: "text/javascript" });
        super(URL.createObjectURL(blob), options);
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      writable: true,
      value: AcceptanceWorker,
    });
  }, { source: workerSource });

  await page.route(workerAcceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>DarkFinMo Browser real-source acceptance</title></head><body><main id=\"acceptance-root\"></main></body></html>",
  }));
  const response = await page.goto(workerAcceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Chromium must load the isolated same-origin acceptance page.");
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const firstPass = await page.evaluate(async ({ modelId, researchQuery, secIndexUrl }) => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    if (!runtime) throw new Error("The production Browser Agent OS runtime bundle was not installed.");

    const client = new runtime.BrowserAgentOSClient();
    const apiCalls = [];
    const writtenEvidence = [];
    const savedSpecialistInvocations = [];
    let activeClaim = null;
    let dataScoutEvidenceFactIds = [];
    let quantCalculationIds = [];
    let quantTaskId = null;

    const api = async (path, method = "GET", body) => {
      apiCalls.push({ path, method, body: body ? structuredClone(body) : null });
      if (path.includes("/validate-queued-task?")) timelineFromWindow.push("validate");
      const result = await client.request(path, method, body);
      if (path === "/runtime/claim-next" && result.status === "claimed") activeClaim = result;
      if (path === "/runtime/evidence" && method === "POST") {
        writtenEvidence.push(result);
        dataScoutEvidenceFactIds.push(result.factId);
      }
      if (path === "/runtime/calculations" && method === "POST" && typeof result.calcId === "string") quantCalculationIds.push(result.calcId);
      if (path === "/runtime/invocations" && method === "POST") savedSpecialistInvocations.push(result);
      return result;
    };

    const timelineFromWindow = [];
    // The outer Playwright timeline is reported by request interception; this
    // in-page list records that the approved proposal was revalidated first.

    await runtime.activateSyntheticKernelAttestation(modelId);
    await api("/models/register", "POST", { modelName: modelId });
    for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor"]) {
      await api("/models/assign", "POST", { agentId, modelName: modelId });
    }

    const mission = await api("/missions", "POST", {
      objective: "Browser Agent OS real-source qualification: owner-approved SEC filing-index source re-research, actual page capture, and independent Risk integrity verification. No forecast or trading action is requested.",
      scope: "finance_only",
      priority: 2,
    });

    // Seed one failed Data Scout task with no evidence. This is a real
    // persisted workflow-gap record, not a fabricated stale source claim.
    const seedTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      complexity: "standard",
      objective: "Seed a failed finance research request so Evolution can propose a targeted public-source re-research.",
      input: {
        sources: [{
          sourceName: "Prior SEC filing-index source lead",
          publicationDate: "2020-01-01",
          eventDate: "2020-01-01",
          claim: "Synthetic test fixture: the earlier source request was incomplete.",
          sourceLocation: "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html",
          retrievedAtUtc: "2020-01-01T00:00:00.000Z",
          content: "Synthetic workflow-gap fixture only. This text is not represented as real SEC filing-index source content.",
        }],
      },
    });
    const seedClaim = await api("/runtime/claim-next", "POST", {
      agentId: "data-scout", missionId: mission.missionId, taskId: seedTask.taskId,
    });
    if (seedClaim.status !== "claimed" || !seedClaim.runId) {
      throw new Error("The failed-task fixture could not be claimed by Data Scout.");
    }
    await api("/runtime/fail", "POST", {
      agentId: "data-scout",
      taskId: seedTask.taskId,
      runId: seedClaim.runId,
      reason: "Synthetic qualification fixture: the initial source request did not complete.",
    });
    activeClaim = null;
    dataScoutEvidenceFactIds = [];

    const modelKernel = {
      getStatus: () => ({ loaded: true, modelId }),
      generate: async (messages) => {
        const system = String(messages?.[0]?.content ?? "");

        if (system.includes("You are Commander preparing the accountable mission post-mortem.")) {
          return {
            content: JSON.stringify({
              summary: "The mission contains one failed Data Scout research request and has a specific public-source gap.",
              diagnosticThemes: ["Re-run the incomplete public-source research through the approved bounded capture path."],
            }),
            promptTokens: 60, generatedTokens: 45, inferenceTimeMs: 1,
          };
        }

        if (system.includes("You are Evolution Agent, the independent meta-improvement analyst for DarkFinMo.")) {
          return {
            content: JSON.stringify({
              summary: "A narrow targeted re-research proposal is justified by the failed Data Scout task.",
              candidates: [],
              researchFollowups: [{
                title: "Refresh the Apple Inc. Form 10-K source capture",
                objective: "Retrieve one current official Apple Inc. Form 10-K filing index for accession 0000320193-26-000026.",
                query: researchQuery,
                reason: "The exact cited Data Scout task failed before producing source evidence.",
                expectedEvidence: "One retrieved official SEC filing-index page with separate source URL and retrieval provenance, or an explicit capture failure.",
                priority: 2,
                sourceReferences: [{ type: "task", id: seedTask.taskId }],
              }],
            }),
            promptTokens: 90, generatedTokens: 85, inferenceTimeMs: 1,
          };
        }

        if (system.includes("You are Risk Auditor independently reviewing a proposed targeted Data Scout re-research request.")) {
          return {
            content: JSON.stringify({
              decision: "passed",
              passed: true,
              explanation: "The exact failed Data Scout task supports a narrow finance-only public-source follow-up. The proposal does not claim source truth or authorize execution.",
              objections: [],
            }),
            promptTokens: 75, generatedTokens: 50, inferenceTimeMs: 1,
          };
        }

        if (activeClaim?.agentId === "data-scout") {
          if (dataScoutEvidenceFactIds.length !== 1) {
            throw new Error("Data Scout inference did not receive exactly one persisted SEC filing-index page-capture evidence ID.");
          }
          return {
            content: JSON.stringify({
              summary: "Retrieved one Apple Inc. Form 10-K public page and persisted its source text with retrieval provenance.",
              findings: ["One fixed SEC search lead was inspected through the production same-origin page reader; the resulting page text remains unverified source content."],
              limitations: ["The search lead is a deterministic test input. This acceptance does not prove live search discovery, publisher authenticity, claim truth, source independence or content-reuse rights."],
              openQuestions: ["Does the captured release substantiate any specific policy claim? That question was not evaluated in this provenance acceptance."],
              confidence: 0.55,
              evidenceFactIds: dataScoutEvidenceFactIds,
              calculationIds: [],
              requestReview: false,
              reviewReason: "",
              delegations: [],
            }),
            promptTokens: 120, generatedTokens: 115, inferenceTimeMs: 1,
          };
        }

        if (activeClaim?.agentId === "quant-strategist") {
          if (quantCalculationIds.length !== 1) {
            throw new Error("Quant Strategist did not persist exactly one deterministic sensitivity calculation.");
          }
          return {
            content: JSON.stringify({
              summary: "Calculated a hypothetical three-scenario sensitivity using the exact Commander-supplied numeric assumptions.",
              findings: ["The SEC filing-index page remained contextual research evidence; no numeric value was extracted from it or used as the calculation base."],
              limitations: ["The base value 100 and bull/base/stress changes are synthetic Commander-supplied assumptions. This deterministic sensitivity is not a forecast, probability, valuation or investment recommendation."],
              openQuestions: ["No issuer valuation or market forecast was requested or established by this calculation."],
              confidence: 0.95,
              evidenceFactIds: dataScoutEvidenceFactIds,
              calculationIds: quantCalculationIds,
              requestReview: false,
              reviewReason: "",
              delegations: [],
            }),
            promptTokens: 125, generatedTokens: 100, inferenceTimeMs: 1,
          };
        }

        if (activeClaim?.agentId === "risk-auditor") {
          const reviewingQuant = activeClaim?.task?.input?.targetTaskId === quantTaskId;
          return {
            content: JSON.stringify({
              summary: reviewingQuant
                ? "Independently checked the exact Quant sensitivity artifact and recalculated its linked deterministic result."
                : "Independently checked the exact completed Data Scout artifact and its evidence lineage.",
              findings: ["The verifier must independently recompute the artifact hash, confirm task/run/evidence links and re-evaluate any linked calculation."],
              limitations: ["A passing integrity receipt proves structural and arithmetic consistency only; it does not establish claim truth, publisher authenticity, editorial independence, forecast quality or legal reuse rights."],
              openQuestions: ["No external claim-truth or publisher-authentication assessment was requested or performed."],
              confidence: 0.9,
              evidenceFactIds: dataScoutEvidenceFactIds,
              calculationIds: reviewingQuant ? quantCalculationIds : [],
              requestReview: false,
              reviewReason: "",
              delegations: [],
            }),
            promptTokens: 100, generatedTokens: 80, inferenceTimeMs: 1,
          };
        }

        throw new Error("Unexpected Browser Agent OS model invocation: " + system.slice(0, 180));
      },
    };

    const learning = await runtime.runBrowserLearningReview(api, modelKernel, mission.missionId, () => {}, {});
    if (learning.researchFollowups.length !== 1) {
      throw new Error("Evolution Agent and Risk Auditor did not persist exactly one targeted research proposal.");
    }
    const proposal = learning.researchFollowups[0];
    if (proposal.riskStatus !== "passed" || proposal.riskReview?.passed !== true || proposal.status !== "candidate") {
      throw new Error("The targeted research proposal did not carry a passing independent Risk review.");
    }

    const approvalRoute = "/learning/research-followups/" + encodeURIComponent(String(proposal.proposalId));
    const approvalWithoutOwnerRejected = await (async () => {
      try { await api(approvalRoute + "/approve", "POST", { actorAgentId: "commander" }); return false; }
      catch { return true; }
    })();
    if (!approvalWithoutOwnerRejected) throw new Error("Risk review was incorrectly treated as owner approval.");
    const queueWithoutOwnerRejected = await (async () => {
      try { await api(approvalRoute + "/queue", "POST", { actorAgentId: "commander" }); return false; }
      catch { return true; }
    })();
    if (!queueWithoutOwnerRejected) throw new Error("Research queue placement unexpectedly succeeded without explicit owner approval.");

    const approved = await api(approvalRoute + "/approve", "POST", {
      actorAgentId: "commander", ownerApproval: true,
    });
    if (approved.status !== "approved" || !approved.ownerApprovedAt) {
      throw new Error("The owner-approved research proposal was not durably persisted.");
    }
    const queued = await api(approvalRoute + "/queue", "POST", {
      actorAgentId: "commander", ownerApproval: true,
    });
    if (queued.proposal.status !== "queued" || queued.task.status !== "queued"
      || queued.task.input?.autoDispatch !== false) {
      throw new Error("The proposal did not create an explicitly manual, non-auto-dispatch Data Scout task.");
    }
    const repeated = await api(approvalRoute + "/queue", "POST", {
      actorAgentId: "commander", ownerApproval: true,
    });
    if (repeated.reused !== true || repeated.task.taskId !== queued.task.taskId) {
      throw new Error("Repeated queue placement duplicated the Data Scout task instead of recovering it.");
    }
    const automaticClaim = await api("/runtime/claim-next", "POST", {
      agentId: "data-scout",
      missionId: mission.missionId,
      taskId: queued.task.taskId,
      autoDispatchOnly: true,
    });
    if (automaticClaim.status !== "idle") {
      throw new Error("The owner-approved task became eligible for automatic execution despite autoDispatch=false.");
    }

    activeClaim = null;
    timelineFromWindow.length = 0;
    const dataScoutResult = await runtime.runBrowserAgentTask(
      api, modelKernel, "data-scout", undefined, mission.missionId, undefined, { taskId: queued.task.taskId },
    );
    if (dataScoutResult.status !== "completed" || dataScoutResult.taskId !== queued.task.taskId) {
      throw new Error("Browser Data Scout real-source execution failed: " + JSON.stringify(dataScoutResult));
    }
    if (dataScoutEvidenceFactIds.length !== 1) throw new Error("Data Scout did not persist exactly one SEC filing-index source fact.");
    const storedEvidence = (await api("/evidence?missionId=" + encodeURIComponent(mission.missionId))).evidence;
    const officialEvidence = storedEvidence.find((item) => item.factId === dataScoutEvidenceFactIds[0]);
    if (!officialEvidence) throw new Error("The live SEC filing-index capture was not persisted in Browser Agent OS IndexedDB.");
    if (officialEvidence.sourceLocation !== secIndexUrl) {
      throw new Error("Data Scout persisted a source URL other than the fixed SEC qualification lead.");
    }
    if (officialEvidence.freshness?.status !== "fresh") throw new Error("The retrieved page evidence is not fresh.");
    if (officialEvidence.verificationStatus !== "unverified_search_lead") {
      throw new Error("The page capture must remain unverified source content until independent review.");
    }
    if (!officialEvidence.content.includes("Page capture status: extracted_unverified_public_page")
      || !officialEvidence.content.includes("Retrieved page title:")
      || !officialEvidence.content.includes("Page retrieval timestamp:")
      || !officialEvidence.content.includes("Search retrieval timestamp:")
      || !officialEvidence.content.includes("Captured public page text (unverified):")) {
      throw new Error("The evidence record is missing page text or distinct source/retrieval provenance fields: " + JSON.stringify({
        sourceName: officialEvidence.sourceName,
        sourceLocation: officialEvidence.sourceLocation,
        verificationStatus: officialEvidence.verificationStatus,
        contentLength: String(officialEvidence.content ?? "").length,
        contentPreview: String(officialEvidence.content ?? "").slice(0, 3_200),
      }));
    if (!/Form 10-K/i.test(officialEvidence.content)
      || !/0000320193-26-000026/i.test(officialEvidence.content)
      || !/2026-11-03/i.test(officialEvidence.content)
      || !/2026-09-26/i.test(officialEvidence.content)) {
      throw new Error("The retrieved SEC filing-index page text did not contain the expected accession, filing date and reporting-period date.");
    }
      throw new Error("The captured source exceeds the bounded evidence size or has an invalid retrieval timestamp.");
    }

    const dataScoutMission = (await api("/missions?limit=120")).missions.find((item) => item.missionId === mission.missionId);
    const completedScoutTask = dataScoutMission?.tasks?.find((item) => item.taskId === queued.task.taskId);
    if (completedScoutTask?.status !== "completed" || completedScoutTask?.verificationStatus === "passed") {
      throw new Error("Data Scout task closeout was not persisted before the independent Risk task.");
    }
    const scoutArtifact = (await api("/artifacts?missionId=" + encodeURIComponent(mission.missionId))).artifacts
      .find((item) => item.taskId === queued.task.taskId);
    if (!scoutArtifact || !/^sha256:[a-f0-9]{64}$/.test(String(scoutArtifact.contentHash ?? ""))) {
      throw new Error("The completed Data Scout deliverable did not persist a content hash.");
    }

    const riskTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      complexity: "standard",
      objective: "Independently verify the exact Browser Data Scout SEC filing-index page-capture artifact, evidence links, freshness and invocation lineage.",
      input: { targetTaskId: queued.task.taskId },
    });
    activeClaim = null;
    const riskResult = await runtime.runBrowserAgentTask(
      api, modelKernel, "risk-auditor", undefined, mission.missionId, undefined, { taskId: riskTask.taskId },
    );
    if (riskResult.status !== "completed" || riskResult.taskId !== riskTask.taskId) {
      throw new Error("Browser Risk Auditor failed to verify the exact Data Scout artifact: " + JSON.stringify(riskResult));
    }
    if (riskResult.verification?.passed !== true) {
      throw new Error("The independent Browser Agent OS verification did not pass: " + JSON.stringify(riskResult.verification));
    }

    const [verificationData, invocationData, missionAfterRisk] = await Promise.all([
      api("/verifications?missionId=" + encodeURIComponent(mission.missionId)),
      api("/tool-invocations?limit=100"),
      api("/missions?limit=120"),
    ]);
    const receipt = verificationData.verifications.find((item) => item.taskId === queued.task.taskId);
    if (!receipt || receipt.passed !== true || receipt.critical !== false) {
      throw new Error("No passing invocation-bound Risk verification receipt was persisted for Data Scout.");
    }
    if (receipt.reviewerAgentId !== "risk-auditor" || receipt.reviewerTaskId !== riskTask.taskId
      || !receipt.reviewerRunId || receipt.reviewerToolId !== "evidence-validator"
      || !receipt.reviewerInvocationId
      || !/^sha256:[a-f0-9]{64}$/.test(String(receipt.reviewerInputHash ?? ""))
      || !/^sha256:[a-f0-9]{64}$/.test(String(receipt.reviewerOutputHash ?? ""))) {
      throw new Error("The Risk receipt is not bound to the separate reviewer task, run and exact verifier invocation.");
    }
    if (!Object.values(receipt.checks ?? {}).every((value) => value === true)) {
      throw new Error("One or more deterministic Risk integrity checks failed.");
    }
    const savedVerificationInvocation = invocationData.invocations.find((item) =>
      item.invocationId === receipt.reviewerInvocationId && item.taskId === riskTask.taskId
        && item.runId === receipt.reviewerRunId && item.toolId === "evidence-validator"
        && item.inputHash === receipt.reviewerInputHash && item.outputHash === receipt.reviewerOutputHash
    );
    if (!savedVerificationInvocation) {
      throw new Error("The Risk verifier invocation record does not match the exact verification receipt.");
    }
    const finalMission = missionAfterRisk.missions.find((item) => item.missionId === mission.missionId);
    const finalScoutTask = finalMission?.tasks?.find((item) => item.taskId === queued.task.taskId);
    const finalRiskTask = finalMission?.tasks?.find((item) => item.taskId === riskTask.taskId);
    if (finalScoutTask?.verificationStatus !== "passed" || finalRiskTask?.status !== "completed") {
      throw new Error("Risk verification did not update the Data Scout and reviewer task states.");
    }

    // Stage 2 — Quant performs a deterministic hypothetical sensitivity. The SEC filing index is context only; all numeric assumptions are explicitly supplied by Commander.
    const quantTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "quant-strategist",
      requestedByAgentId: "commander",
      taskType: "finance_calculation",
      complexity: "standard",
      objective: "Calculate the Commander-supplied hypothetical bull/base/stress sensitivity, retain the SEC source only as contextual research provenance, and make no forecast or investment recommendation.",
      input: { calculation: {
        operation: "scenario_sensitivity",
        baseValue: 100,
        bullChangePercent: 15,
        baseChangePercent: 5,
        stressChangePercent: -12,
      } },
    });
    quantTaskId = quantTask.taskId;
    quantCalculationIds = [];
    const quantResult = await runtime.runBrowserAgentTask(
      api, modelKernel, "quant-strategist", undefined, mission.missionId, undefined, { taskId: quantTask.taskId },
    );
    if (quantResult.status !== "completed" || quantResult.taskId !== quantTask.taskId) {
      throw new Error("Browser Quant Strategist failed to execute the Commander-supplied sensitivity: " + JSON.stringify(quantResult));
    }
    if (quantCalculationIds.length !== 1) throw new Error("Quant execution did not persist exactly one calculation record.");
    const [quantCalculationData, quantArtifactData] = await Promise.all([
      api("/calculations?missionId=" + encodeURIComponent(mission.missionId)),
      api("/artifacts?missionId=" + encodeURIComponent(mission.missionId)),
    ]);
    const quantCalculation = quantCalculationData.calculations.find((item) => item.calcId === quantCalculationIds[0] && item.taskId === quantTask.taskId);
    const quantArtifact = quantArtifactData.artifacts.find((item) => item.taskId === quantTask.taskId);
    if (!quantCalculation || quantCalculation.operation !== "scenario_sensitivity"
      || quantCalculation.inputs?.baseValue !== 100
      || quantCalculation.inputs?.bullChangePercent !== 15
      || quantCalculation.inputs?.baseChangePercent !== 5
      || quantCalculation.inputs?.stressChangePercent !== -12
      || Object.prototype.hasOwnProperty.call(quantCalculation.inputs ?? {}, "sourceBinding")
      || JSON.stringify(quantCalculation.result?.scenarios) !== JSON.stringify([
        { label: "Bull", changePercent: 15, value: 115 },
        { label: "Base", changePercent: 5, value: 105 },
        { label: "Stress", changePercent: -12, value: 88 },
      ])) {
      throw new Error("Quant did not persist the exact deterministic calculation from Commander-supplied assumptions.");
    }
    if (!quantArtifact || !/^sha256:[a-f0-9]{64}$/.test(String(quantArtifact.contentHash ?? ""))
      || !Array.isArray(quantArtifact.content?.calculationIds)
      || !quantArtifact.content.calculationIds.includes(quantCalculation.calcId)) {
      throw new Error("Quant's completed deliverable is not bound to its persisted deterministic calculation.");
    }

    // Stage 3 — a distinct Risk task independently verifies Quant's artifact and recalculates its stored formula.
    const quantRiskTask = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      complexity: "standard",
      objective: "Independently verify the exact Browser Quant sensitivity artifact, calculation hashes, arithmetic and invocation lineage.",
      input: { targetTaskId: quantTask.taskId },
    });
    const quantRiskResult = await runtime.runBrowserAgentTask(
      api, modelKernel, "risk-auditor", undefined, mission.missionId, undefined, { taskId: quantRiskTask.taskId },
    );
    if (quantRiskResult.status !== "completed" || quantRiskResult.taskId !== quantRiskTask.taskId
      || quantRiskResult.verification?.passed !== true) {
      throw new Error("The separate Browser Risk review did not pass for the Quant artifact: " + JSON.stringify(quantRiskResult));
    }
    const [quantVerificationData, quantInvocationData, finalMissionData] = await Promise.all([
      api("/verifications?missionId=" + encodeURIComponent(mission.missionId)),
      api("/tool-invocations?limit=100"),
      api("/missions?limit=120"),
    ]);
    const quantReceipt = quantVerificationData.verifications.find((item) => item.taskId === quantTask.taskId);
    if (!quantReceipt || quantReceipt.passed !== true || quantReceipt.critical !== false
      || quantReceipt.reviewerAgentId !== "risk-auditor" || quantReceipt.reviewerTaskId !== quantRiskTask.taskId
      || !quantReceipt.reviewerRunId || quantReceipt.reviewerToolId !== "evidence-validator"
      || !quantReceipt.reviewerInvocationId
      || !/^sha256:[a-f0-9]{64}$/.test(String(quantReceipt.reviewerInputHash ?? ""))
      || !/^sha256:[a-f0-9]{64}$/.test(String(quantReceipt.reviewerOutputHash ?? ""))
      || quantReceipt.checks?.calculationLinksExist !== true
      || quantReceipt.checks?.calculationHashesMatch !== true
      || quantReceipt.checks?.independentRecalculationsPass !== true) {
      throw new Error("No passing, independently recalculated, invocation-bound Risk receipt was persisted for Quant.");
    }
    const quantCalcReview = (quantReceipt.calculationReviews ?? []).find((item) => item.calcId === quantCalculation.calcId);
    if (quantCalcReview?.hashMatches !== true || quantCalcReview?.formulaMatches !== true) {
      throw new Error("Risk did not independently confirm the Quant calculation hashes and deterministic formula.");
    }
    if (!quantInvocationData.invocations.find((item) => item.invocationId === quantReceipt.reviewerInvocationId
      && item.taskId === quantRiskTask.taskId && item.runId === quantReceipt.reviewerRunId
      && item.toolId === "evidence-validator" && item.inputHash === quantReceipt.reviewerInputHash
      && item.outputHash === quantReceipt.reviewerOutputHash)) {
      throw new Error("The Quant Risk verifier invocation does not match its exact receipt.");
    }
    const finalQuantMission = finalMissionData.missions.find((item) => item.missionId === mission.missionId);
    const finalQuantTask = finalQuantMission?.tasks?.find((item) => item.taskId === quantTask.taskId);
    const finalQuantRiskTask = finalQuantMission?.tasks?.find((item) => item.taskId === quantRiskTask.taskId);
    if (finalQuantTask?.verificationStatus !== "passed" || finalQuantRiskTask?.status !== "completed") {
      throw new Error("Risk verification did not close the Quant and reviewer task states.");
    }

    const searchInvocation = apiCalls.find((call) => call.path === "/runtime/invocations" && call.body?.toolId === "public-web-search");
    if (!searchInvocation || searchInvocation.body.output?.sourceClaimsVerified !== false
      || searchInvocation.body.output?.pageCaptureCount !== 1
      || searchInvocation.body.output?.snippetOnlyCount !== 0
      || searchInvocation.body.output?.retrievalMode !== "free_public_search_with_bounded_page_capture") {
      throw new Error("The saved Data Scout tool invocation does not describe the bounded real page capture accurately.");
    }
    await client.dispose();

    return {
      missionId: mission.missionId,
      seedFailedTaskId: seedTask.taskId,
      proposalId: proposal.proposalId,
      proposalRiskStatus: proposal.riskStatus,
      proposalApproved: approved.status === "approved",
      queuedTaskId: queued.task.taskId,
      queueRetryReusedSameTask: repeated.reused === true,
      automaticClaimStatus: automaticClaim.status,
      dataScoutTaskId: queued.task.taskId,
      dataScoutRunId: dataScoutResult.runId,
      evidenceFactId: officialEvidence.factId,
      sourceUrl: officialEvidence.sourceLocation,
      sourceRetrievalTimestamp: officialEvidence.retrievedAtUtc,
      pageCaptureCharacters: officialEvidence.content.length,
      dataScoutArtifactHash: scoutArtifact.contentHash,
      riskTaskId: riskTask.taskId,
      riskRunId: receipt.reviewerRunId,
      riskVerificationId: receipt.verificationId,
      riskInvocationId: receipt.reviewerInvocationId,
      riskInputHash: receipt.reviewerInputHash,
      riskOutputHash: receipt.reviewerOutputHash,
      riskChecks: receipt.checks,
      quantTaskId: quantTask.taskId,
      quantRunId: quantResult.runId,
      quantCalculationId: quantCalculation.calcId,
      quantCalculationInputHash: quantCalculation.inputHash,
      quantCalculationResultHash: quantCalculation.resultHash,
      quantScenarioResults: quantCalculation.result.scenarios,
      quantArtifactHash: quantArtifact.contentHash,
      quantRiskTaskId: quantRiskTask.taskId,
      quantRiskRunId: quantReceipt.reviewerRunId,
      quantRiskVerificationId: quantReceipt.verificationId,
      quantRiskInvocationId: quantReceipt.reviewerInvocationId,
      quantRiskInputHash: quantReceipt.reviewerInputHash,
      quantRiskOutputHash: quantReceipt.reviewerOutputHash,
      quantRiskChecks: quantReceipt.checks,

      approvedOwnerGateTested: approvalWithoutOwnerRejected && queueWithoutOwnerRejected,
      evidenceRemainsUnverified: officialEvidence.verificationStatus === "unverified_search_lead",
    };
  }, { modelId, researchQuery: RESEARCH_QUERY, secIndexUrl: SEC_INDEX_URL });
  firstPass.pageReaderRequestCount = pageReaderCalls.length;
  firstPass.searchRequestCount = searchCalls.length;

  assert.deepEqual(searchCalls, [RESEARCH_QUERY], "The fixed search lead must be used once and only for discovery.");
  assert.equal(pageReaderCalls.length, 1, "The same-origin production page-reader endpoint must be called exactly once.");
  assert.deepEqual(pageErrors, [], "Browser real-source acceptance must not emit uncaught browser errors.");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  const reloadResult = await page.evaluate(async (accepted) => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    if (!runtime) throw new Error("The Browser Agent OS runtime bundle did not reload.");
    const client = new runtime.BrowserAgentOSClient();
    const request = (path) => client.request(path);
    const [missions,evidence,artifacts,verifications,invocations,followups,calculations] = await Promise.all([
      request("/missions?limit=120"),
      request("/evidence?missionId=" + encodeURIComponent(accepted.missionId)),
      request("/artifacts?missionId=" + encodeURIComponent(accepted.missionId)),
      request("/verifications?missionId=" + encodeURIComponent(accepted.missionId)),
      request("/tool-invocations?limit=100"),
      request("/learning/research-followups?missionId=" + encodeURIComponent(accepted.missionId)),
      request("/calculations?missionId=" + encodeURIComponent(accepted.missionId)),
    ]);
    const mission = missions.missions.find((item) => item.missionId === accepted.missionId);
    const scoutTask = mission?.tasks?.find((item) => item.taskId === accepted.dataScoutTaskId);
    const riskTask = mission?.tasks?.find((item) => item.taskId === accepted.riskTaskId);
    const source = evidence.evidence.find((item) => item.factId === accepted.evidenceFactId);
    const scoutArtifact = artifacts.artifacts.find((item) => item.taskId === accepted.dataScoutTaskId);
    const receipt = verifications.verifications.find((item) => item.verificationId === accepted.riskVerificationId);
    const invocation = invocations.invocations.find((item) => item.invocationId === accepted.riskInvocationId);
    const proposal = followups.proposals.find((item) => item.proposalId === accepted.proposalId);
    const quantTask = mission?.tasks?.find((item) => item.taskId === accepted.quantTaskId);
    const quantRiskTask = mission?.tasks?.find((item) => item.taskId === accepted.quantRiskTaskId);
    const quantArtifact = artifacts.artifacts.find((item) => item.taskId === accepted.quantTaskId);
    const quantCalculation = calculations.calculations.find((item) => item.calcId === accepted.quantCalculationId);
    const quantReceipt = verifications.verifications.find((item) => item.verificationId === accepted.quantRiskVerificationId);
    const quantInvocation = invocations.invocations.find((item) => item.invocationId === accepted.quantRiskInvocationId);
    if (scoutTask?.verificationStatus !== "passed" || riskTask?.status !== "completed"
      || source?.sourceLocation !== accepted.sourceUrl || source?.verificationStatus !== "unverified_search_lead"
      || scoutArtifact?.contentHash !== accepted.dataScoutArtifactHash
      || receipt?.passed !== true || receipt?.reviewerInputHash !== accepted.riskInputHash
      || receipt?.reviewerOutputHash !== accepted.riskOutputHash
      || invocation?.outputHash !== accepted.riskOutputHash || proposal?.status !== "queued"
      || quantTask?.verificationStatus !== "passed" || quantRiskTask?.status !== "completed"
      || quantArtifact?.contentHash !== accepted.quantArtifactHash
      || quantCalculation?.inputHash !== accepted.quantCalculationInputHash
      || quantCalculation?.resultHash !== accepted.quantCalculationResultHash
      || quantReceipt?.passed !== true || quantReceipt?.reviewerInputHash !== accepted.quantRiskInputHash
      || quantReceipt?.reviewerOutputHash !== accepted.quantRiskOutputHash
      || quantInvocation?.outputHash !== accepted.quantRiskOutputHash) {
      throw new Error("Browser Agent OS did not reconstruct its own real-source evidence, artifacts, proposal and Risk receipt after reload.");
    }
    await client.dispose();
    return {
      indexedDbReloadRecovered: true,
      sourceEvidenceId: source.factId,
      sourceEvidenceUrl: source.sourceLocation,
      dataScoutTaskStatus: scoutTask.status,
      dataScoutVerificationStatus: scoutTask.verificationStatus,
      dataScoutArtifactHash: scoutArtifact.contentHash,
      riskVerificationId: receipt.verificationId,
      riskInvocationId: invocation.invocationId,
      proposalStatus: proposal.status,
      quantTaskStatus: quantTask.status,
      quantVerificationStatus: quantTask.verificationStatus,
      quantCalculationId: quantCalculation.calcId,
      quantCalculationResult: quantCalculation.result,
      quantRiskVerificationId: quantReceipt.verificationId,
      quantRiskInvocationId: quantInvocation.invocationId,
      runtimeLedger: "browser-agent-os-indexeddb-only",
    };
  }, firstPass);

  assert.deepEqual(pageErrors, [], "The reloaded Browser Agent OS acceptance page must not emit uncaught browser errors.");
  console.log("PASS: Browser Agent OS completed owner-approved real SEC page capture, independent Data Scout Risk review, Commander-supplied deterministic Quant sensitivity, a second independent Risk recalculation/receipt, and same-profile IndexedDB recovery. Search discovery/model actions were deterministic test inputs; SEC claim truth, publisher authenticity, source independence and reuse rights were not assessed; the numeric assumptions are synthetic, not sourced, forecast or investment advice.");
  console.log(JSON.stringify({ browserRealSourceAcceptance: firstPass, reload: reloadResult }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
