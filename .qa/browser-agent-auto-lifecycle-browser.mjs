import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";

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
        output: { format: name === "DarkFinMoAutoLifecycleRuntime" ? "es" : "iife", name },
      },
    },
  });
  const chunks = chunksOf(result);
  const entryChunk = chunks.find((chunk) => chunk.isEntry);
  assert.ok(entryChunk, name + " must produce a browser entry chunk.");
  assert.ok(entryChunk.code.length > 1000, name + " entry bundle must not be empty.");
  if (name === "DarkFinMoAutoLifecycleRuntime") {
    assert.match(entryChunk.code, /createBrowserAgentAutoRuntime/);
    assert.match(entryChunk.code, /getBrowserModelKernel/, "The production lazy model-kernel path must remain present in the entry bundle.");
  }
  return entryChunk.code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "DarkFinMoAutoLifecycleWorker"),
  buildBrowserBundle(".qa/browser-agent-auto-runtime-entry.ts", "DarkFinMoAutoLifecycleRuntime"),
]);
assert.match(workerSource, /BrowserAgentOSCore/, "The browser worker must contain the production IndexedDB core.");
assert.match(runtimeSource, /createBrowserAgentAutoRuntime/, "The acceptance bundle must contain the production site-open coordinator.");
assert.match(runtimeSource, /runBrowserAgentTask/, "The coordinator bundle must contain the production specialist executor.");
assert.match(runtimeSource, /runBrowserLearningReview/, "The coordinator bundle must contain the production governed learning review.");

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, isMobile: false, deviceScaleFactor: 1 });
const page = await context.newPage();
page.setDefaultTimeout(25_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  await context.addInitScript(({ source }) => {
    const NativeWorker = globalThis.Worker;
    class AcceptanceWorker extends NativeWorker {
      constructor(_url, options) {
        const blobUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        super(blobUrl, options);
      }
    }
    Object.defineProperty(globalThis, "Worker", { configurable: true, writable: true, value: AcceptanceWorker });
  }, { source: workerSource });

  await context.route("**/api/v1/research/search", async (route) => {
    const request = route.request();
    const requestBody = request.method() === "POST" ? request.postDataJSON() : null;
    const query = typeof requestBody?.query === "string"
      ? requestBody.query
      : new URL(request.url()).searchParams.get("q") ?? "";
    const retrievedAt = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "ok",
        query,
        provider: "Synthetic acceptance search",
        searchNode: "browser-agent-acceptance",
        retrievedAt,
        timeRange: "week",
        newsOnlyFallback: false,
        warning: "Synthetic search lead; not a real publisher result.",
        results: [{
          title: "Synthetic public financial-news report",
          url: "https://www.reuters.com/world/markets/synthetic-acceptance/",
          snippet: "Synthetic page content supplied only for the Browser Agent OS lifecycle test.",
          engine: "acceptance-fixture",
          publishedDate: "2026-12-07",
          publicationDateStatus: "available",
          retrievedAt,
        }],
      }),
    });
  });
  await context.route("**/api/v1/research/page", async (route) => {
    const payload = JSON.parse(route.request().postData() ?? "{}");
    const sourceUrl = "https://www.reuters.com/world/markets/synthetic-acceptance/";
    if (payload.url !== sourceUrl) {
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "unexpected_acceptance_url" }) });
      return;
    }
    const retrievedAt = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "extracted_unverified_public_page",
        sourceUrl,
        finalUrl: sourceUrl,
        canonicalUrl: sourceUrl,
        retrievedAt,
        title: "Synthetic public financial-news report",
        description: "Synthetic acceptance content only.",
        publishedAt: "2026-12-07",
        publisherDeclaredName: "Synthetic publisher attribution",
        publisherDeclaredAuthors: ["Acceptance Fixture"],
        text: "This is synthetic public-page text used solely to exercise the Browser Agent OS acceptance workflow. It contains no real-world market claim and must not be treated as a genuine publisher report. The test verifies capture provenance, timestamps, source ownership, evidence persistence and independent Risk review before UX consumption.",
        wordCount: 56,
        contentType: "text/html",
        limitation: "Synthetic acceptance response; no external publisher was contacted.",
      }),
    });
  });

  const acceptanceUrl = baseUrl + "/__darkfinmo-auto-lifecycle-acceptance__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>DarkFinMo auto lifecycle acceptance</title></head><body><main id=\"acceptance-root\"></main></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Chromium must load the isolated same-origin acceptance page.");
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const firstPage = await page.evaluate(async ({ modelId }) => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const bundle = window.__darkfinmoAutoLifecycleAcceptance;
    if (!bundle) throw new Error("The production Browser Agent OS auto-runtime acceptance bundle was not installed.");
    const client = new bundle.BrowserAgentOSClient();
    const taskIdsByAgent = {};
    const dataScoutTaskIds = new Set();
    const evidenceByTask = new Map();
    let activeClaim = null;
    let modelState = { loaded: true, modelId };
    let learningResult = null;

    const api = async (path, method = "GET", body) => {
      const result = await client.request(path, method, body);
      if (path === "/runtime/claim-next" && result.status === "claimed") activeClaim = result;
      if (method === "POST" && path.endsWith("/tasks") && result.taskId
        && ["data-scout", "quant-strategist", "ux-intelligence"].includes(body?.agentId)) {
        taskIdsByAgent[body.agentId] = result.taskId;
        if (body.agentId === "data-scout") dataScoutTaskIds.add(result.taskId);
      }
      if (method === "POST" && path.endsWith("/delegated-tasks") && Array.isArray(result)) {
        for (const child of result) {
          if (child?.taskId && ["data-scout", "quant-strategist", "ux-intelligence"].includes(child.agentId)) {
            taskIdsByAgent[child.agentId] = child.taskId;
            if (child.agentId === "data-scout") dataScoutTaskIds.add(child.taskId);
          }
        }
      }
      if (path === "/runtime/evidence" && method === "POST" && result.factId && body?.taskId) {
        const ids = evidenceByTask.get(body.taskId) ?? [];
        ids.push(result.factId);
        evidenceByTask.set(body.taskId, ids);
      }
      return result;
    };

    const modelKernel = {
      getStatus: () => ({ ...modelState }),
      generate: async (messages) => {
        const system = String(messages?.[0]?.content ?? "");
        const prompt = String(messages?.[1]?.content ?? "");
        const payloadStart = prompt.indexOf("\n");
        const payload = payloadStart >= 0 ? JSON.parse(prompt.slice(payloadStart + 1)) : {};

        if (system.includes("You are Commander preparing the accountable mission post-mortem.")) {
          return { content: JSON.stringify({ summary: "Synthetic lifecycle post-mortem: specialist work completed and independently reviewed.", diagnosticThemes: ["Preserve source dates and reviewer lineage."] }) };
        }
        if (system.includes("You are Evolution Agent, the independent meta-improvement analyst")) {
          const evidence = Array.isArray(payload.evidence) ? payload.evidence : [];
          const factId = evidence.find((item) => typeof item.factId === "string")?.factId;
          return {
            content: JSON.stringify({
              summary: "One bounded process improvement is proposed from this synthetic mission's persisted evidence.",
              candidates: factId ? [{
                title: "Keep source dates distinct",
                ruleText: "Retain publication date, event date and retrieval timestamp as separate fields when triaging finance sources.",
                agentIds: ["data-scout", "ux-intelligence"],
                sourceReferences: [{ type: "evidence", id: factId }],
              }] : [],
            }),
          };
        }
        if (system.includes("You are Risk Auditor reviewing a proposed private agent doctrine rule.")) {
          return { content: JSON.stringify({ passed: true, explanation: "The proposed rule is narrow and linked to an existing fresh mission evidence record.", objections: [] }) };
        }

        const claim = activeClaim;
        const task = claim?.task;
        const agentId = claim?.agentId;
        if (!task || !agentId) throw new Error("A task model invocation occurred without a live Browser Agent OS claim.");
        const evidenceFactIds = evidenceByTask.get(task.taskId) ?? [];
        const shared = { requestReview: false, reviewReason: "", delegations: [], calculationIds: [] };

        if (agentId === "risk-auditor") {
          const targetTaskId = task.input?.targetTaskId;
          const isScout = dataScoutTaskIds.has(targetTaskId);
          const isUx = targetTaskId === taskIdsByAgent["ux-intelligence"];
          const isQuant = targetTaskId === taskIdsByAgent["quant-strategist"];
          if (!isScout && !isUx && !isQuant) throw new Error("Risk Auditor received a target outside the lifecycle mission's completed research or Quant tasks.");
          return {
            content: JSON.stringify({
              ...shared,
              summary: "Independently reviewed the exact completed research artifact and its source-owned records.",
              findings: ["Task, artifact and linked evidence references were checked against the mission ledger."],
              limitations: ["Synthetic source inputs do not establish real-world market or publisher-claim truth."],
              openQuestions: ["External factual corroboration remains outside this isolated test."],
              confidence: 0.86,
              evidenceFactIds: evidenceByTask.get(targetTaskId) ?? [],
            }),
            promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
          };
        }

        if (agentId === "data-scout") {
          return {
            content: JSON.stringify({
              ...shared,
              summary: "Stored the supplied synthetic official finance source lead with provenance.",
              findings: ["One allowlisted official source capture was persisted."],
              limitations: ["The captured text is synthetic and was not fetched from the remote source."],
              openQuestions: ["No factual claim about RBI policy is asserted."],
              confidence: 0.72,
              evidenceFactIds,
            }),
            promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
          };
        }

        if (agentId === "quant-strategist") {
          const calculationIds = Array.isArray(payload.localTool?.calculationIds)
            ? payload.localTool.calculationIds.filter((value) => typeof value === "string") : [];
          return {
            content: JSON.stringify({
              ...shared,
              summary: "Calculated the hypothetical percentage change deterministically and retained its calculation reference.",
              findings: ["The supplied hypothetical change from 100 to 105 is 5%."],
              limitations: ["This is arithmetic on supplied hypothetical values, not a market observation, forecast or trade signal."],
              openQuestions: [],
              confidence: 0.9,
              evidenceFactIds: [],
              calculationIds,
            }),
            promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
          };
        }

        if (agentId === "ux-intelligence") {
          const localTool = JSON.parse(payload.localTool?.resultExcerpt ?? "{}");
          if (localTool.status === "awaiting_data_scout") {
            return {
              content: JSON.stringify({
                ...shared,
                summary: "Delegated the public-news query to Data Scout and yielded pending the exact Risk-reviewed source brief.",
                findings: ["One bounded Data Scout child was requested with the parent's query and auto-dispatch mode unchanged."],
                limitations: ["No source content was consumed before Data Scout retrieval and independent Risk review."],
                openQuestions: ["Awaiting the Data Scout child and its separate Risk Auditor receipt."],
                confidence: 0.7,
                evidenceFactIds: [],
                delegations: [{
                  agentId: "data-scout",
                  taskType: "finance_research",
                  objective: "Search approved public finance/news sources and capture the exact owner query for Risk review.",
                  priority: 4,
                  input: {
                    requestType: "owner_public_news_research",
                    targetAgentId: "data-scout",
                    query: localTool.query,
                    limit: 3,
                    autoDispatch: true,
                  },
                }],
              }),
              promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
            };
          }
          if (localTool.status === "ready") {
            return {
              content: JSON.stringify({
                ...shared,
                summary: "Synthesized the exact Data Scout public-news capture after its independent Risk Auditor receipt passed.",
                findings: ["The synthetic source record is linked to its original retrieval and publication metadata."],
                limitations: ["The source and publisher are synthetic; Risk verified record integrity, not publisher authenticity or claim truth."],
                openQuestions: ["No real-market conclusion can be drawn from this acceptance fixture."],
                confidence: 0.75,
                evidenceFactIds: payload.localTool?.evidenceFactIds ?? [],
              }),
              promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
            };
          }
          return {
            content: JSON.stringify({
              ...shared,
              summary: "UX Intelligence is waiting for the exact Data Scout child to complete and pass independent Risk review.",
              findings: ["No unverified source content was consumed."],
              limitations: ["Synthesis remains blocked until the exact review receipt exists."],
              openQuestions: ["Awaiting Data Scout and Risk Auditor."],
              confidence: 0.7,
              evidenceFactIds: [],
            }),
            promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
          };
        }
        throw new Error("Unexpected executing role: " + agentId);
      },
    };

    await bundle.activateSyntheticKernelAttestation(modelId);
    await api("/models/register", "POST", { modelName: modelId });
    for (const agentId of ["commander", "data-scout", "quant-strategist", "ux-intelligence", "risk-auditor"]) {
      await api("/models/assign", "POST", { agentId, modelName: modelId });
    }

    const manualMission = await api("/missions", "POST", {
      objective: "Keep the manually queued task outside the page auto-dispatch lane.",
      scope: "finance_only",
      priority: 5,
    });
    const manualTask = await api("/missions/" + encodeURIComponent(manualMission.missionId) + "/tasks", "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Manual work must remain queued when the page coordinator runs.",
      priority: 5,
      input: {
        autoDispatch: false,
        sources: [{
          sourceName: "Synthetic manual source",
          title: "Manual task isolation fixture",
          claim: "Synthetic manual test fixture only.",
          sourceLocation: "https://www.rbi.org.in/",
          content: "Synthetic excerpt only.",
          retrievedAtUtc: new Date().toISOString(),
          ttlSeconds: 3600,
        }],
      },
    });

    window.localStorage.setItem("darkfinmo.agent-os.auto-runtime.v1", "true");
    const controller = bundle.createBrowserAgentAutoRuntime({
      autoStart: false,
      dependencies: {
        createApi: () => api,
        getModelStatus: () => ({ ...modelState }),
        subscribeModelStatus: () => () => undefined,
        getModelKernel: async () => modelKernel,
        runLearningReview: async (...args) => {
          learningResult = await bundle.runBrowserLearningReview(...args);
          return learningResult;
        },
      },
    });
    if (!controller.getStatus().enabled) throw new Error("The fixture must begin with a persisted owner auto-run opt-in.");

    const retrievedAt = new Date().toISOString();
    const report = {
      query: "Synthetic RBI finance-news lifecycle acceptance",
      generatedAt: retrievedAt,
      research: {
        retrievedAt,
        results: [
          {
            title: "Synthetic official finance-source lead",
            url: "https://www.rbi.org.in/",
            snippet: "Synthetic test capture; not a real RBI statement.",
            engine: "acceptance-fixture",
            publishedDate: "2026-12-07",
            eventDate: "2026-12-06",
            retrievedAt,
          },
          {
            title: "Synthetic financial-news publisher lead",
            url: "https://www.reuters.com/",
            snippet: "Synthetic test capture; not a real Reuters report.",
            engine: "acceptance-fixture",
            publishedDate: "2026-12-07",
            eventDate: "2026-12-06",
            retrievedAt,
          },
          {
            title: "Untrusted source must be rejected",
            url: "https://untrusted.example/",
            snippet: "This source is intentionally outside the finance/news allowlist.",
            retrievedAt,
          },
        ],
      },
    };
    const emit = () => document.dispatchEvent(new CustomEvent("darkfinmo:research-report-ready", { detail: { report } }));
    emit();
    emit();

    let researchMission = null;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const missions = (await api("/missions?limit=120")).missions;
      researchMission = missions.find((item) => item.objective === "Research public finance sources for: " + report.query) ?? null;
      if (researchMission?.tasks?.length === 2) break;
      await wait(50);
    }
    if (!researchMission || researchMission.tasks.length !== 2) {
      throw new Error("A validated report did not preserve both official-source and publisher-news work units.");
    }
    const newsTask = researchMission.tasks.find((task) => task.agentId === "ux-intelligence");
    const officialTask = researchMission.tasks.find((task) => task.agentId === "data-scout");
    if (!newsTask || newsTask.input?.autoDispatch !== true
      || newsTask.input?.requestType !== "public_news_search"
      || newsTask.input?.query !== report.query || newsTask.input?.limit !== 3
      || newsTask.input?.newsArticles !== undefined
      || !officialTask || officialTask.input?.autoDispatch !== true
      || officialTask.input?.sources?.length !== 1
      || officialTask.input.sources[0].sourceLocation !== "https://www.rbi.org.in/") {
      throw new Error("The report must keep official Data Scout source capture separate from the governed publisher-news parent.");
    }
    taskIdsByAgent["ux-intelligence"] = newsTask.taskId;
    taskIdsByAgent["data-scout"] = officialTask.taskId;
    dataScoutTaskIds.add(officialTask.taskId);

    // First prove a successful Quant Strategist job with a deterministic formula
    // and a separate Risk review; then retain the unsupported-operation failure case.
    const calculationTask = await api("/missions/" + encodeURIComponent(researchMission.missionId) + "/tasks", "POST", {
      agentId: "quant-strategist",
      requestedByAgentId: "commander",
      taskType: "finance_calculation",
      objective: "Calculate a supplied hypothetical percentage change and preserve its deterministic calculation record.",
      priority: 2,
      input: { autoDispatch: true, calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } },
    });
    if (!calculationTask?.taskId || calculationTask.input?.autoDispatch !== true) {
      throw new Error("The deterministic Quant calculation acceptance task was not queued with explicit automatic dispatch approval.");
    }
    taskIdsByAgent["quant-strategist"] = calculationTask.taskId;

    // A separate unsupported deterministic operation must still fail terminally.
    const calculationFailureTask = await api("/missions/" + encodeURIComponent(researchMission.missionId) + "/tasks", "POST", {
      agentId: "quant-strategist",
      requestedByAgentId: "commander",
      taskType: "finance_calculation",
      objective: "Exercise an unsupported calculation operation and preserve its failed execution receipt.",
      priority: 1,
      input: { autoDispatch: true, calculation: { operation: "unsupported_acceptance_operation" } },
    });
    if (!calculationFailureTask?.taskId || calculationFailureTask.input?.autoDispatch !== true) {
      throw new Error("The deterministic calculator-failure acceptance task was not queued with explicit automatic dispatch approval.");
    }
    // The failed Quant fixture was inserted after the successful job. Restore
    // the exact successful task identity used by the independent Risk model.
    taskIdsByAgent["quant-strategist"] = calculationTask.taskId;

    const missionId = researchMission.missionId;
    const runsForMission = async () => (await api("/runs?limit=120")).runs.filter((run) => run.missionId === missionId);
    const assertNoRun = async (label) => {
      const before = await runsForMission();
      await controller.tick();
      const after = await runsForMission();
      if (after.length !== before.length) throw new Error(label + " unexpectedly executed queued work.");
    };

    const hiddenDescriptor = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await assertNoRun("A hidden page");
    if (hiddenDescriptor) Object.defineProperty(document, "visibilityState", hiddenDescriptor);
    else delete document.visibilityState;

    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await controller.tick();
    if (controller.getStatus().state !== "offline") throw new Error("Offline page state did not pause the coordinator.");
    delete navigator.onLine;

    modelState = { loaded: false, modelId: null };
    await controller.tick();
    if (controller.getStatus().state !== "waiting_for_model") throw new Error("The coordinator did not wait for the already-loaded local model.");
    if ((await runsForMission()).length !== 0) throw new Error("The missing-model gate claimed a task.");

    modelState = { loaded: true, modelId: "not-the-assigned-browser-model" };
    await controller.tick();
    if (controller.getStatus().state !== "waiting_for_assignment") throw new Error("The coordinator did not fail closed on a model assignment mismatch.");
    if ((await runsForMission()).length !== 0) throw new Error("The assignment-mismatch gate claimed a task.");

    modelState = { loaded: true, modelId };
    let releaseLock;
    let lockEntered;
    const lockReady = new Promise((resolve) => { lockEntered = resolve; });
    const heldLock = navigator.locks.request("darkfinmo-agent-os-auto-runtime", { mode: "exclusive" }, async () => {
      lockEntered();
      await new Promise((resolve) => { releaseLock = resolve; });
    });
    await lockReady;
    await controller.tick();
    if (controller.getStatus().state !== "waiting_for_lock") throw new Error("Cross-tab lock contention did not prevent a concurrent automatic tick.");
    releaseLock();
    await heldLock;

    const beforeFirstTick = await runsForMission();
    await controller.tick();
    const afterFirstTick = await runsForMission();
    if (afterFirstTick.length - beforeFirstTick.length !== 1) {
      throw new Error("One coordinator tick must execute exactly one specialist task.");
    }
    const afterFirstMission = (await api("/missions?limit=120")).missions.find((item) => item.missionId === missionId);
    const completedCount = afterFirstMission.tasks.filter((task) => task.status === "completed").length;
    if (completedCount !== 0
      || afterFirstMission.tasks.length !== 5
      || afterFirstMission.tasks.filter((task) => task.status === "waiting_children").length !== 1
      || afterFirstMission.tasks.filter((task) => task.agentId === "data-scout" && task.status === "queued").length !== 2
      || !afterFirstMission.tasks.some((task) => task.agentId === "data-scout" && task.parentTaskId && task.status === "queued")) {
      throw new Error("The first site-open tick must delegate one Data Scout child and suspend the UX parent without consuming sources: "
        + JSON.stringify(afterFirstMission.tasks.map((task) => [task.agentId, task.taskType, task.status])));
    }
    const manualAfterFirstTick = (await api("/missions?limit=120")).missions
      .find((item) => item.missionId === manualMission.missionId)?.tasks?.find((task) => task.taskId === manualTask.taskId);
    if (manualAfterFirstTick?.status !== "queued") throw new Error("The coordinator executed manually queued work.");

    controller.setEnabled(false);
    const pausedRunCount = (await runsForMission()).length;
    await controller.tick();
    if ((await runsForMission()).length !== pausedRunCount || controller.getStatus().state !== "paused") {
      throw new Error("Pause did not stop execution while preserving the persisted task/run history.");
    }
    controller.stop();
    client.dispose();
    window.localStorage.setItem("darkfinmo.agent-os.auto-runtime.v1", "true");

    return {
      missionId,
      calculationTaskId: calculationTask.taskId,
      failureTaskId: calculationFailureTask.taskId,
      manualMissionId: manualMission.missionId,
      manualTaskId: manualTask.taskId,
      firstTickRunCount: afterFirstTick.length,
      firstTickCompletedCount: completedCount,
      coordinatorOptInPersisted: true,
      duplicateReportSuppressed: true,
      hiddenAndOfflineGatesVerified: true,
      missingModelAndAssignmentGatesVerified: true,
      crossTabLockGateVerified: true,
      pausePreservedRunCount: pausedRunCount,
    };
  }, { modelId });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const resumedPage = await page.evaluate(async ({ modelId, missionId, calculationTaskId, failureTaskId, manualMissionId, manualTaskId }) => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const bundle = window.__darkfinmoAutoLifecycleAcceptance;
    if (!bundle) throw new Error("The production auto-runtime bundle did not survive a browser reload.");
    const client = new bundle.BrowserAgentOSClient();
    const missionBefore = (await client.request("/missions?limit=120")).missions.find((item) => item.missionId === missionId);
    if (!missionBefore || missionBefore.tasks.length !== 5
      || missionBefore.tasks.filter((task) => task.status === "completed").length !== 0
      || missionBefore.tasks.filter((task) => task.status === "waiting_children").length !== 1
      || missionBefore.tasks.filter((task) => task.status === "queued").length !== 4
      || missionBefore.tasks.filter((task) => task.agentId === "data-scout" && task.status === "queued").length !== 2) {
      throw new Error("The official Data Scout task, delegated news child, waiting UX parent and two Quant tasks did not persist across reload: "
        + JSON.stringify(missionBefore?.tasks?.map((task) => [task.agentId, task.taskType, task.status])));
    }
    const taskIdsByAgent = Object.fromEntries(missionBefore.tasks
      .filter((task) => ["data-scout", "ux-intelligence"].includes(task.agentId))
      .map((task) => [task.agentId, task.taskId]));
    const dataScoutTaskIds = new Set(missionBefore.tasks
      .filter((task) => task.agentId === "data-scout")
      .map((task) => task.taskId));
    taskIdsByAgent["quant-strategist"] = calculationTaskId;
    const evidenceByTask = new Map();
    const storedEvidence = await client.request("/evidence?missionId=" + encodeURIComponent(missionId));
    for (const item of storedEvidence.evidence) {
      const ids = evidenceByTask.get(item.taskId) ?? [];
      ids.push(item.factId);
      evidenceByTask.set(item.taskId, ids);
    }
    let activeClaim = null;
    let modelState = { loaded: true, modelId };
    let learningResult = null;

    const api = async (path, method = "GET", body) => {
      const result = await client.request(path, method, body);
      if (path === "/runtime/claim-next" && result.status === "claimed") activeClaim = result;
      if (path.endsWith("/tasks") && method === "POST" && result.taskId
        && ["data-scout", "quant-strategist", "ux-intelligence"].includes(body?.agentId)) {
        taskIdsByAgent[body.agentId] = result.taskId;
        if (body.agentId === "data-scout") dataScoutTaskIds.add(result.taskId);
      }
      if (path.endsWith("/delegated-tasks") && method === "POST" && Array.isArray(result)) {
        for (const child of result) {
          if (child?.taskId && ["data-scout", "quant-strategist", "ux-intelligence"].includes(child.agentId)) {
            taskIdsByAgent[child.agentId] = child.taskId;
            if (child.agentId === "data-scout") dataScoutTaskIds.add(child.taskId);
          }
        }
      }
      if (path === "/runtime/evidence" && method === "POST" && result.factId && body?.taskId) {
        const ids = evidenceByTask.get(body.taskId) ?? [];
        ids.push(result.factId);
        evidenceByTask.set(body.taskId, ids);
      }
      return result;
    };

    const modelKernel = {
      getStatus: () => ({ ...modelState }),
      generate: async (messages) => {
        const system = String(messages?.[0]?.content ?? "");
        const prompt = String(messages?.[1]?.content ?? "");
        const payloadStart = prompt.indexOf("\n");
        const payload = payloadStart >= 0 ? JSON.parse(prompt.slice(payloadStart + 1)) : {};
        if (system.includes("You are Commander preparing the accountable mission post-mortem.")) {
          return { content: JSON.stringify({ summary: "Synthetic lifecycle post-mortem completed after reload.", diagnosticThemes: ["Retain exact source and reviewer lineage."] }) };
        }
        if (system.includes("You are Evolution Agent, the independent meta-improvement analyst")) {
          const factId = (Array.isArray(payload.evidence) ? payload.evidence : []).find((item) => typeof item.factId === "string")?.factId;
          return { content: JSON.stringify({
            summary: "A narrow evidence-linked research-process proposal was generated from the completed mission.",
            candidates: factId ? [{
              title: "Keep source dates distinct",
              ruleText: "Keep publication date, event date and retrieval timestamp as separate source fields.",
              agentIds: ["data-scout", "ux-intelligence"],
              sourceReferences: [{ type: "evidence", id: factId }],
            }] : [],
          }) };
        }
        if (system.includes("You are Risk Auditor reviewing a proposed private agent doctrine rule.")) {
          return { content: JSON.stringify({ passed: true, explanation: "The evidence-linked process rule is bounded and supported by this mission record.", objections: [] }) };
        }

        const task = activeClaim?.task;
        const agentId = activeClaim?.agentId;
        if (!task || !agentId) throw new Error("A post-reload model call occurred without an active task claim.");
        const shared = { requestReview: false, reviewReason: "", delegations: [], calculationIds: [] };
        if (agentId === "risk-auditor") {
          const targetTaskId = task.input?.targetTaskId;
          const isScout = dataScoutTaskIds.has(targetTaskId);
          const isUx = targetTaskId === taskIdsByAgent["ux-intelligence"];
          const isQuant = targetTaskId === taskIdsByAgent["quant-strategist"];
          if (!isScout && !isUx && !isQuant) throw new Error("Post-reload Risk Auditor received an unknown target task.");
          return { content: JSON.stringify({
            ...shared,
            summary: "Independently verified the persisted research artifact and its linked evidence after reload.",
            findings: ["The exact task, artifact and evidence lineage remained available after browser restart."],
            limitations: ["Synthetic inputs do not establish external factual truth."],
            openQuestions: [],
            confidence: 0.85,
            evidenceFactIds: evidenceByTask.get(targetTaskId) ?? [],
          }), promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1 };
        }
        if (agentId === "quant-strategist") {
          const calculationIds = Array.isArray(payload.localTool?.calculationIds)
            ? payload.localTool.calculationIds.filter((value) => typeof value === "string") : [];
          return { content: JSON.stringify({
            ...shared,
            summary: "Completed the deterministic hypothetical percentage calculation after reload.",
            findings: ["The supplied hypothetical change from 100 to 105 is 5%."],
            limitations: ["The calculation uses supplied hypothetical inputs only and is not a market forecast."],
            openQuestions: [],
            confidence: 0.9,
            evidenceFactIds: [],
            calculationIds,
          }), promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1 };
        }
        if (agentId === "data-scout") {
          return { content: JSON.stringify({
            ...shared,
            summary: "Captured the synthetic public-news source and retained its persisted evidence lineage after reload.",
            findings: ["The allowlisted page capture is linked to source-owned evidence and the exact public-search invocation."],
            limitations: ["All source content in this acceptance is synthetic and unverified."],
            openQuestions: [],
            confidence: 0.78,
            evidenceFactIds: evidenceByTask.get(task.taskId) ?? [],
          }), promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1 };
        }
        if (agentId === "ux-intelligence") {
          const localTool = JSON.parse(payload.localTool?.resultExcerpt ?? "{}");
          if (localTool.status === "awaiting_data_scout") {
            return { content: JSON.stringify({
              ...shared,
              summary: "Delegated the exact public-news query to Data Scout and yielded.",
              findings: ["One bounded Data Scout child was delegated."],
              limitations: ["No source content was consumed before its independent Risk review."],
              openQuestions: ["Awaiting the Data Scout child and Risk receipt."],
              confidence: 0.7,
              evidenceFactIds: [],
              delegations: [{
                agentId: "data-scout",
                taskType: "finance_research",
                objective: "Search approved public finance/news sources and capture the exact owner query for Risk review.",
                priority: 4,
                input: {
                  requestType: "owner_public_news_research",
                  targetAgentId: "data-scout",
                  query: localTool.query,
                  limit: 3,
                  autoDispatch: true,
                },
              }],
            }), promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1 };
          }
          if (localTool.status === "ready") {
            return { content: JSON.stringify({
              ...shared,
              summary: "Synthesized the exact Risk-reviewed Data Scout brief after browser reload.",
              findings: ["Source evidence, publication and retrieval metadata remain attached to the original Data Scout task."],
              limitations: ["Synthetic source; Risk verified capture integrity only."],
              openQuestions: [],
              confidence: 0.75,
              evidenceFactIds: payload.localTool?.evidenceFactIds ?? [],
            }), promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1 };
          }
          return { content: JSON.stringify({
            ...shared,
            summary: "Waiting for Data Scout's exact child task and passing Risk receipt.",
            findings: ["The parent did not consume the pending source artifact."],
            limitations: ["Synthesis is blocked until the Risk review passes."],
            openQuestions: ["Awaiting the Risk Auditor."],
            confidence: 0.7,
            evidenceFactIds: [],
          }), promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1 };
        }
        throw new Error("Unexpected post-reload role: " + agentId);
      },
    };

    const controller = bundle.createBrowserAgentAutoRuntime({
      autoStart: false,
      dependencies: {
        createApi: () => api,
        getModelStatus: () => ({ ...modelState }),
        subscribeModelStatus: () => () => undefined,
        getModelKernel: async () => modelKernel,
        runLearningReview: async (...args) => {
          learningResult = await bundle.runBrowserLearningReview(...args);
          return learningResult;
        },
      },
    });
    if (!controller.getStatus().enabled) throw new Error("Persisted auto-run opt-in was not restored after reload.");

    const tickHistory = [];
    let learningReviewPersisted = false;
    for (let index = 0; index < 20; index += 1) {
      const beforeRuns = (await api("/runs?limit=120")).runs.filter((run) => run.missionId === missionId);
      await controller.tick();
      const afterRuns = (await api("/runs?limit=120")).runs.filter((run) => run.missionId === missionId);
      const delta = afterRuns.length - beforeRuns.length;
      if (delta > 1) throw new Error("One coordinator tick executed more than one task after reload.");
      const mission = (await api("/missions?limit=120")).missions.find((item) => item.missionId === missionId);
      tickHistory.push({
        index: index + 1,
        runsBefore: beforeRuns.length,
        runsAfter: afterRuns.length,
        tasks: mission.tasks.map((task) => ({ agentId: task.agentId, taskType: task.taskType, status: task.status })),
        state: controller.getStatus().state,
        message: controller.getStatus().message,
      });
      const reviewList = await api("/learning/reviews?limit=120");
      learningReviewPersisted = reviewList.reviews.some((review) => review.missionId === missionId);
      const sourceTasks = mission.tasks.filter((task) => task.agentId === "data-scout" && task.taskType === "finance_research");
      const uxParentTask = mission.tasks.find((task) => task.agentId === "ux-intelligence" && task.taskType === "news_research");
      const quantTask = mission.tasks.find((task) => task.taskId === calculationTaskId);
      const allPrimaryTasksRiskPassed = sourceTasks.length === 2
        && sourceTasks.every((task) => task.status === "completed" && task.verificationStatus === "passed")
        && [uxParentTask, quantTask].every((task) => task?.status === "completed" && task.verificationStatus === "passed");
      if (learningReviewPersisted && allPrimaryTasksRiskPassed) break;
      await wait(5);
    }

    const finalMission = (await api("/missions?limit=120")).missions.find((item) => item.missionId === missionId);
    const [evidence, calculations, artifacts, verifications, reviews, rules, memories, manualMissions, allRuns, toolInvocations] = await Promise.all([
      api("/evidence?missionId=" + encodeURIComponent(missionId)),
      api("/calculations?missionId=" + encodeURIComponent(missionId)),
      api("/artifacts?missionId=" + encodeURIComponent(missionId)),
      api("/verifications?missionId=" + encodeURIComponent(missionId)),
      api("/learning/reviews?limit=120"),
      api("/learning/rules?limit=120"),
      api("/memory?agentId=evolution-agent&limit=120"),
      api("/missions?limit=120"),
      api("/runs?limit=120"),
      api("/tool-invocations?limit=120"),
    ]);
    const missionReviews = reviews.reviews.filter((item) => item.missionId === missionId);
    const missionRules = rules.rules.filter((item) => item.missionId === missionId);
    const missionVerifications = verifications.verifications;
    const reviewedDataScoutTasks = finalMission.tasks.filter((item) => item.agentId === "data-scout" && item.taskType === "finance_research");
    const uxTask = finalMission.tasks.find((item) => item.agentId === "ux-intelligence" && item.taskType !== "risk_review");
    const delegatedNewsTask = reviewedDataScoutTasks.find((item) => item.parentTaskId === uxTask?.taskId);
    const delegatedNewsFactIds = evidence.evidence
      .filter((item) => item.taskId === delegatedNewsTask?.taskId && item.agentId === "data-scout")
      .map((item) => String(item.factId)).sort();
    const delegatedOutputFactIds = Array.isArray(delegatedNewsTask?.output?.evidenceFactIds)
      ? delegatedNewsTask.output.evidenceFactIds.map((item) => String(item)).sort()
      : [];
    const delegatedEvidenceOwnershipPass = Boolean(delegatedNewsTask) && delegatedNewsFactIds.length > 0
      && JSON.stringify(delegatedOutputFactIds) === JSON.stringify(delegatedNewsFactIds);
    const quantTask = finalMission.tasks.find((item) => item.taskId === calculationTaskId);
    const allPrimaryTasksReviewed = reviewedDataScoutTasks.length === 2
      && reviewedDataScoutTasks.every((task) => task.status === "completed" && task.verificationStatus === "passed"
        && missionVerifications.some((item) => item.taskId === task.taskId && item.reviewerAgentId === "risk-auditor" && item.passed === true))
      && [uxTask, quantTask].every((task) => task?.status === "completed" && task.verificationStatus === "passed"
        && missionVerifications.some((item) => item.taskId === task.taskId && item.reviewerAgentId === "risk-auditor" && item.passed === true));
    const manualTaskAfter = manualMissions.missions.find((item) => item.missionId === manualMissionId)
      ?.tasks?.find((item) => item.taskId === manualTaskId);

    const failedCalculationTask = finalMission.tasks.find((task) => task.taskId === failureTaskId);
    const failedCalculationRun = allRuns.runs.find((run) => run.missionId === missionId
      && run.taskId === failureTaskId && run.agentId === "quant-strategist");
    const failedToolInvocation = toolInvocations.invocations.find((item) =>
      item.missionId === missionId && item.taskId === failureTaskId
      && item.agentId === "quant-strategist" && item.status === "failed");
    const successfulCalculationTask = finalMission.tasks.find((task) => task.taskId === calculationTaskId);
    const successfulCalculation = calculations.calculations.find((item) => item.taskId === calculationTaskId);
    const successfulCalculationInvocation = toolInvocations.invocations.find((item) =>
      item.missionId === missionId && item.taskId === calculationTaskId
      && item.agentId === "quant-strategist" && item.status === "succeeded");
    const completedTasks = finalMission.tasks.filter((task) => task.status === "completed");
    if (finalMission.tasks.length !== 9 || completedTasks.length !== 8
      || !failedCalculationTask || failedCalculationTask.status !== "failed"
      || !failedCalculationRun || failedCalculationRun.status !== "failed"
      || !failedToolInvocation || !String(failedToolInvocation.summary ?? "").includes("Unsupported calculation operation")
      || !successfulCalculationTask || successfulCalculationTask.status !== "completed" || successfulCalculationTask.verificationStatus !== "passed"
      || !successfulCalculation || successfulCalculation.result.percentChange !== 5
      || !successfulCalculation.inputHash || !successfulCalculation.resultHash
      || !successfulCalculationInvocation || !delegatedEvidenceOwnershipPass) {
      throw new Error("The full lifecycle must complete and Risk-review the deterministic Quant task, retain the failed calculator task/run/tool receipt, and preserve all other specialist work: "
        + JSON.stringify({
          tasks: finalMission.tasks.map((task) => ({
            taskId: task.taskId,
            agentId: task.agentId,
            taskType: task.taskType,
            status: task.status,
            verificationStatus: task.verificationStatus,
            parentTaskId: task.parentTaskId ?? null,
            targetTaskId: task.input?.targetTaskId ?? null,
          })),
          verifications: verifications.verifications.filter((item) => finalMission.tasks.some((task) => task.taskId === item.taskId)).map((item) => ({
            taskId: item.taskId, passed: item.passed, critical: item.critical, reason: item.reason,
            checks: item.checks, newsEvidenceDiagnostics: item.newsEvidenceDiagnostics ?? [],
            uxVerifiedDataScoutLineageDiagnostics: item.uxVerifiedDataScoutLineageDiagnostics ?? null,
          })),
          childArtifacts: artifacts.artifacts.filter((item) => finalMission.tasks.some((task) => task.taskId === item.taskId && task.agentId === "data-scout" && task.parentTaskId)).map((item) => ({
            taskId: item.taskId, toolId: item.content?.toolId, toolArguments: item.content?.toolArguments, toolOutput: item.content?.toolOutput,
          })),
          childEvidence: evidence.evidence.filter((item) => finalMission.tasks.some((task) => task.taskId === item.taskId && task.agentId === "data-scout" && task.parentTaskId)).map((item) => ({
            factId: item.factId, taskId: item.taskId, missionId: item.missionId, agentId: item.agentId,
            sourceName: item.sourceName, publicationDate: item.publicationDate, eventDate: item.eventDate,
            sourceLocation: item.sourceLocation, retrievedAtUtc: item.retrievedAtUtc,
            freshness: item.freshness, contentSha256: item.contentSha256,
            claim: item.claim, content: String(item.content ?? "").slice(0, 1_200),
          })),
          tickHistory,
          coordinatorState: controller.getStatus(),
        }));
    }
    if (!allPrimaryTasksReviewed || missionVerifications.length !== 4 || missionVerifications.some((item) => item.passed !== true)) {
      throw new Error("Risk Auditor did not independently pass the Data Scout, UX Intelligence and successful Quant artifacts: "
        + JSON.stringify({
          allPrimaryTasksReviewed,
          verificationCount: missionVerifications.length,
          primaryTasks: [...reviewedDataScoutTasks, uxTask, quantTask].map((task) => task ? ({
            taskId: task.taskId, agentId: task.agentId, taskType: task.taskType,
            status: task.status, verificationStatus: task.verificationStatus,
          }) : null),
          verifications: missionVerifications.map((item) => ({
            taskId: item.taskId, reviewerTaskId: item.reviewerTaskId,
            passed: item.passed, critical: item.critical,
            checks: item.checks, reason: item.reason,
          })),
        }));
    }
    if (evidence.evidence.length < 2 || calculations.calculations.length !== 1 || artifacts.artifacts.length !== 8) {
      throw new Error("Both official/news source-owned evidence records, the deterministic Quant calculation or all eight completed primary/reviewer artifacts were not persisted.");
    }
    if (missionReviews.length !== 1 || !learningResult || learningResult.automaticReview !== true || learningResult.modelWeightsChanged !== false) {
      throw new Error("Evolution review did not run exactly once through the governed automatic-review path.");
    }
    if (missionRules.length !== 1 || missionRules[0].status !== "candidate"
      || missionRules[0].riskStatus !== "passed" || missionRules[0].approvedByAgentId) {
      throw new Error("Evolution output was not retained as an inactive Risk-reviewed candidate awaiting Commander approval.");
    }
    if (!memories.memories.some((item) => item.missionId === missionId && item.agentId === "evolution-agent")) {
      throw new Error("Evolution Agent's private learning record did not persist.");
    }
    if (manualTaskAfter?.status !== "queued") throw new Error("The site-open runtime claimed a manually queued task.");
    if (tickHistory.some((tick) => tick.runsAfter - tick.runsBefore > 1)) {
      throw new Error("The page coordinator exceeded its one-task-per-tick execution bound.");
    }
    controller.stop();
    client.dispose();
    return {
      taskCount: finalMission.tasks.length,
      completedTaskCount: finalMission.tasks.filter((task) => task.status === "completed").length,
      independentRiskReviews: missionVerifications.length,
      persistedEvidence: evidence.evidence.length,
      persistedArtifacts: artifacts.artifacts.length,
      evolutionReviewCount: missionReviews.length,
      inactiveDoctrineCandidates: missionRules.length,
      evolutionMemorySaved: true,
      manualTaskRemainedQueued: true,
      tickHistory,
    };
  }, {
    modelId,
    missionId: firstPage.missionId,
    calculationTaskId: firstPage.calculationTaskId,
    failureTaskId: firstPage.failureTaskId,
    manualMissionId: firstPage.manualMissionId,
    manualTaskId: firstPage.manualTaskId,
  });

  assert.equal(resumedPage.taskCount, 9);
  assert.equal(resumedPage.completedTaskCount, 8);
  assert.equal(resumedPage.independentRiskReviews, 4);
  assert.equal(resumedPage.evolutionReviewCount, 1);
  assert.equal(resumedPage.inactiveDoctrineCandidates, 1);
  assert.equal(resumedPage.manualTaskRemainedQueued, true);
  assert.equal(resumedPage.evolutionMemorySaved, true);
  assert.ok(resumedPage.tickHistory.length >= 4 && resumedPage.tickHistory.length <= 20);
  assert.deepEqual(pageErrors, [], "The acceptance page must not raise uncaught browser errors.");

  console.log(JSON.stringify({
    ok: true,
    acceptance: "site-open Browser Agent OS finance research -> exact one-task ticks -> Risk review -> gated Evolution review",
    firstPage,
    resumedPage,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
