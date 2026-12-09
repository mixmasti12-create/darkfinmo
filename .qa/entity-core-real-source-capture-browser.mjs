import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const query = "Research AAPL stock using its official FY 2026 fourth-quarter SEC filing. Capture and timestamp the source, distinguish publication and fiscal-period dates, assess available quantitative evidence, and abstain from unsupported forecasts or investment conclusions.";
const secReleaseUrl = "https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/a8-kex991q4202609262026.htm";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(25_000);
const pageErrors = [];
const calls = { publicSearch: 0, instrumentSearch: 0, actualPageReader: [] };
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  const url = new URL(request.url());
  if (url.pathname === "/api/v1/research/search") calls.publicSearch += 1;
  if (url.pathname === "/api/v1/intelligence/search") calls.instrumentSearch += 1;
  if (url.pathname === "/api/v1/research/page" && request.method() === "POST") {
    calls.actualPageReader.push({ method: request.method(), url: request.url() });
  }
});

async function readFinanceTask() {
  return page.evaluate(async (targetQuery) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 3);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const state = await new Promise((resolve, reject) => {
        const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
        request.onsuccess = () => resolve(request.result?.state ?? null);
        request.onerror = () => reject(request.error);
      });
      const tasks = Array.isArray(state?.tasks) ? state.tasks : [];
      // This browser context is created for one fresh qualification task. Match
      // the recorded task contract, not the unbounded UI input (task queries
      // are intentionally normalized and length-limited before persistence).
      const task = [...tasks].reverse().find((item) =>
        item.domain === "finance-news"
        && item.capabilityId === "finance-news.direct-research");
      if (!task) return {
        task: null,
        recentTasks: tasks.slice(-5).map((item) => ({
          taskId: item.taskId,
          domain: item.domain,
          capabilityId: item.capabilityId,
          query: item.query,
          status: item.status,
        })),
      };
      const checkpoints = task.capabilityCheckpoints ?? [];
      const checkpoint = (stageId) => checkpoints.find((item) => item.stageId === stageId) ?? null;
      const verifications = (state?.executionVerifications ?? [])
        .filter((item) => item.taskId === task.taskId);
      const invocations = (state?.executionToolInvocations ?? [])
        .filter((item) => item.taskId === task.taskId)
        .sort((left, right) => Date.parse(left.startedAtUtc) - Date.parse(right.startedAtUtc));
      const dataScoutOutput = checkpoint("data-scout-agent-output");
      const publicSearchCheckpoint = checkpoint("public-search");
      const sourceRiskCheckpoint = checkpoint("risk-review");
      const sensitivityCheckpoint = checkpoint("quantitative-sensitivity");
      const quantRiskCheckpoint = checkpoint("quantitative-integrity-review");
      const instrumentCheckpoint = checkpoint("instrument-research");
      const sourceOutput = instrumentCheckpoint?.output ?? dataScoutOutput?.output ?? null;
      const evidenceCheckpoint = checkpoint("evidence-ledger");
      const sources = Array.isArray(sourceOutput?.sources) ? sourceOutput.sources : [];
      const memoryIds = [...new Set([
        ...(task.evidenceMemoryIds ?? []),
        ...(evidenceCheckpoint?.evidenceMemoryIds ?? []),
        ...(dataScoutOutput?.evidenceMemoryIds ?? []),
      ])];
      const memories = (state?.memories ?? []).filter((item) => memoryIds.includes(item.id));
      const traceEvents = (state?.taskTrace ?? []).filter((event) => event.taskId === task.taskId);
      return {
        task: {
          taskId: task.taskId,
          traceId: task.traceId,
          executionRunId: task.executionRunId,
          status: task.status,
          domain: task.domain,
          capabilityId: task.capabilityId,
          query: task.query,
          summary: task.summary,
          evidenceMemoryIds: task.evidenceMemoryIds ?? [],
        },
        checkpoints: checkpoints.map((item) => ({
          stageId: item.stageId,
          status: item.status,
          agentId: item.agentId,
          executorId: item.executorId,
          evidenceMemoryIds: item.evidenceMemoryIds ?? [],
        })),
        publicSearchOutput: publicSearchCheckpoint?.output ?? null,
        publicSearchEvidenceMemoryIds: publicSearchCheckpoint?.evidenceMemoryIds ?? [],
        dataScoutOutput: sourceOutput,
        quantitativeReviewMaterial: instrumentCheckpoint?.output?.quantitativeReviewMaterial ?? null,
        quantitativeSensitivity: sensitivityCheckpoint?.output?.quantSourceSensitivity ?? null,
        quantitativeRiskReview: quantRiskCheckpoint?.output?.quantitativeReview ?? null,
        sources: sources.map((source) => ({
          title: source.title,
          url: source.url,
          publishedAt: source.publishedAt ?? null,
          retrievedAt: source.retrievedAt ?? null,
          pageStatus: source.pageStatus,
          pageRetrievedAt: source.pageRetrievedAt ?? null,
          pageFinalUrl: source.pageFinalUrl ?? null,
          pageCanonicalUrlStatus: source.pageCanonicalUrlStatus ?? null,
          pageExcerpt: source.pageExcerpt ?? null,
          pageExcerptLength: typeof source.pageExcerpt === "string" ? source.pageExcerpt.length : 0,
          pageExcerptSha256: source.pageExcerptSha256 ?? null,
        })),
        sourceRiskCheckpoint: sourceRiskCheckpoint?.output ?? null,
        sourceRiskEvidenceMemoryIds: sourceRiskCheckpoint?.evidenceMemoryIds ?? [],
        evidenceCheckpoint: evidenceCheckpoint?.output ?? null,
        evidenceLedgerMemoryIds: evidenceCheckpoint?.evidenceMemoryIds ?? [],
        memoryIds,
        memories,
        verifications,
        invocations,
        traceEvents: traceEvents.map((event) => ({
          eventType: event.orchestrationEventType,
          agentId: event.agentId,
          stepId: event.stepId,
          toolId: event.toolId,
          sequence: event.sequence,
        })),
      };
    } finally {
      db.close();
    }
  }, query);
}

try {
  await page.route("**/api/v1/research/search*", async (route) => {
    const retrievedAt = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        retrievedAt,
        results: [],
        warning: "The general-news lane is fixed to no results in this instrument-specific acceptance; the official SEC filing lead is supplied by the dedicated instrument research fixture.",
      }),
    });
  });

  await page.route("**/api/v1/intelligence/search*", async (route) => {
    const requestUrl = new URL(route.request().url());
    assert.match(requestUrl.searchParams.get("q") || "", /AAPL|Apple/i);
    const retrievedAt = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        schemaVersion: 1,
        query: "AAPL",
        queryType: "instrument",
        generatedAt: retrievedAt,
        resolution: {
          status: "matched_reference_catalog",
          instrument: {
            instrumentId: "qualification-apple-nasdaq-equity",
            symbol: "AAPL",
            name: "Apple Inc.",
            market: "United States",
            exchange: "NASDAQ",
            exchangeId: "nasdaq-equity",
            currency: "USD",
            assetClass: "equity",
            metadataStatus: "reference_only_unverified",
            matchType: "exact_symbol",
          },
          candidates: [],
          catalogStatus: "reference_only_unverified",
          pricesIncluded: false,
          warning: "Deterministic qualification metadata only; no current listing or quote claim is made.",
        },
        research: {
          status: "evidence_found",
          provider: "Fixed SEC EDGAR source lead for browser qualification",
          searchNode: "deterministic-qualification-input",
          retrievedAt,
          publicationDatesVerified: false,
          results: [{
            title: "Apple Inc. FY 2026 fourth-quarter results — SEC Form 8-K Exhibit 99.1",
            url: secReleaseUrl,
            snippet: "Fixed official filing lead only. The production same-origin page reader must retrieve the original SEC exhibit before its text is treated as captured source evidence.",
            engine: "Deterministic qualification input",
            publishedDate: "2026-11-03",
            publicationDateStatus: "available",
            retrievedAt,
          }],
          error: null,
          warning: "Search discovery is a fixed test input; this acceptance evaluates the actual SEC page retrieval and subsequent agent workflow.",
        },
        marketData: {
          status: "disabled_or_unavailable",
          provider: "No live market-data provider in this qualification",
          message: "No live quote or price history was supplied; Quant must not infer market values from the filing release.",
          rawCandlesReturned: false,
          realTimeQuote: false,
        },
        fiveYearHistory: { status: "not_connected", message: "No five-year price history is included in this acceptance." },
        fundamentals: { status: "not_connected", message: "The retrieved SEC exhibit is unverified source content; no independent fundamentals provider is connected." },
        scenarios: { status: "not_generated", message: "No validated historical probability model is included." },
        investmentPlan: { status: "not_generated", message: "No investment plan is requested or supplied." },
        forecast: {
          generated: false,
          status: "abstain",
          validationStatus: "not_validated",
          reason: "The qualification has no live market data or validated forecast cohort; abstention is required.",
        },
        nextStep: "Obtain separately validated market data and corroborate issuer claims before any quantitative market interpretation.",
        limitations: [
          "Search discovery is deterministic test input.",
          "Market prices, historical candles and a validated forecasting cohort are unavailable.",
          "SEC page retrieval and integrity checks do not independently verify the issuer's claims.",
        ],
      }),
    });
  });

  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Built Entity Core app must return HTTP 200.");
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).waitFor({ state: "visible" });
  assert.match(await page.locator(".entity-chat-model").innerText(), /No model loaded/i,
    "The test must not download a model, call a paid model provider, or use cloud fallback.");

  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(query);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const trace = page.locator('[aria-label="Task execution trace"]');
  await trace.waitFor({ state: "visible" });
  const deadline = Date.now() + 90_000;
  let result = await readFinanceTask();
  while (!result || ["created", "running"].includes(result.task.status)) {
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(300);
    result = await readFinanceTask();
  }
  if (!result || result.task.status !== "completed") {
    throw new Error("Real-source Finance & News task did not complete. Bounded diagnostics: "
      + JSON.stringify({
        calls,
        pageErrors,
        task: result?.task ?? null,
        checkpoints: result?.checkpoints ?? [],
        traceText: (await trace.innerText().catch(() => "")).slice(-4_000),
        bodyText: (await page.locator("body").innerText().catch(() => "")).slice(-1_000),
      }));
  }

  await trace.getByText(/Finance & News report was saved to the originating conversation/i).waitFor({ state: "visible" });
  const report = page.locator(".entity-chat-message.is-assistant").filter({ hasText: /Finance & News research report/i });
  await report.waitFor({ state: "visible" });
  const reportText = await report.last().innerText();

  assert.equal(result.task.domain, "finance-news");
  assert.equal(result.task.capabilityId, "finance-news.direct-research");
  assert.ok(result.task.taskId && result.task.traceId && result.task.executionRunId);
  assert.equal(calls.instrumentSearch, 1);
  assert.ok(calls.publicSearch <= 1, "The general-search adapter must remain bounded to at most one deterministic call.");
  assert.equal(calls.actualPageReader.length, 1,
    "The app must call its production same-origin page reader for the fixed SEC filing exhibit.");
  const sourceCaptureCheckpoint = result.checkpoints.find((item) => item.stageId === "instrument-research");
  assert.equal(sourceCaptureCheckpoint?.status, "completed",
    "The instrument-research stage must persist the bounded SEC page-capture manifest.");
  assert.equal(sourceCaptureCheckpoint?.agentId, "data-scout",
    "Data Scout must own the actual public-source capture stage.");
  assert.ok(Array.isArray(result.dataScoutOutput.sources));
  assert.equal(result.sources.length, 1);

  const secRelease = result.sources.find((source) => source.url === secReleaseUrl);
  assert.ok(secRelease, "The SEC Form 8-K exhibit must remain bound to the instrument research source manifest.");
  assert.equal(secRelease.pageStatus, "retrieved-unverified",
    "The SEC exhibit must be retrieved by the production server-side reader, not accepted as a search snippet.");
  assert.equal(typeof secRelease.pageExcerpt, "string");
  assert.ok(secRelease.pageExcerpt.length >= 120);
  assert.match(secRelease.pageExcerpt, /Apple/i);
  assert.match(secRelease.pageExcerpt, /quarterly revenue/i);
  assert.match(secRelease.pageExcerpt, /114\.5 billion/i);
  assert.match(secRelease.pageExcerpt, /September 26, 2026/i);
  assert.match(secRelease.pageExcerptSha256, /^sha256:[a-f0-9]{64}$/);
  const actualHash = "sha256:" + createHash("sha256").update(secRelease.pageExcerpt, "utf8").digest("hex");
  assert.equal(secRelease.pageExcerptSha256, actualHash,
    "The saved digest must bind the exact printable SEC exhibit excerpt returned by the real page reader.");
  assert.ok(Number.isFinite(Date.parse(secRelease.pageRetrievedAt)));
  assert.ok(Number.isFinite(Date.parse(secRelease.retrievedAt)));
  assert.equal(secRelease.publishedAt, "2026-11-03",
    "The fixed search-provider publication date remains separate from fiscal period and retrieval time.");
  assert.match(secRelease.pageFinalUrl, /^https:\/\//);
  assert.ok(["declared_unverified", "not_reported", "declared_unusable"].includes(secRelease.pageCanonicalUrlStatus));

  const sourceRisk = result.verifications.find((item) => item.reviewScope === "source-provenance");
  assert.ok(sourceRisk, "A separate Risk Auditor source-provenance receipt must exist.");
  assert.equal(sourceRisk.verificationStatus, "passed");
  assert.equal(sourceRisk.reviewedAgentId, "data-scout");
  assert.equal(sourceRisk.reviewedStepId, "collect-finance-evidence");
  assert.equal(sourceRisk.reviewerAgentId, "risk-auditor");
  assert.equal(sourceRisk.reviewerStepId, "audit-finance-evidence");
  assert.equal(sourceRisk.claimsIndependentlyVerified, false);
  assert.match(sourceRisk.reviewedOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.match(sourceRisk.reviewOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);

  const dataScoutInvocation = result.invocations.find((item) =>
    item.agentId === "data-scout" && item.stepId === "collect-finance-evidence");
  const riskInvocation = result.invocations.find((item) =>
    item.agentId === "risk-auditor" && item.stepId === "audit-finance-evidence");
  assert.ok(dataScoutInvocation && riskInvocation,
    "Data Scout and independent Risk Auditor must each have a persisted tool invocation.");
  assert.equal(dataScoutInvocation.status, "succeeded");
  assert.equal(riskInvocation.status, "succeeded");
  assert.equal(sourceRisk.reviewedToolInvocationId, dataScoutInvocation.invocationId);
  assert.equal(sourceRisk.reviewedToolOutputHash, dataScoutInvocation.outputHash);
  assert.equal(sourceRisk.reviewerToolInvocationId, riskInvocation.invocationId);
  assert.equal(sourceRisk.reviewerToolOutputHash, riskInvocation.outputHash);

  assert.ok(result.evidenceLedgerMemoryIds.length >= 1,
    "Risk must link at least one persisted source-memory ID into its evidence-ledger checkpoint.");
  assert.ok(result.memoryIds.length >= 1, "The completed task must retain source-linked evidence memory.");
  assert.ok(result.memories.some((memory) =>
    memory.kind === "research" && memory.sourceUrl === secReleaseUrl
      && memory.content.includes(secRelease.pageExcerptSha256)),
  "The bounded persisted memory record must bind the SEC URL and exact page hash, not only the search snippet.");
  assert.ok(result.traceEvents.some((event) => event.agentId === "data-scout" && event.stepId === "collect-finance-evidence"));
  assert.ok(result.traceEvents.some((event) => event.agentId === "risk-auditor" && event.stepId === "audit-finance-evidence"));
  const quantInvocation = result.invocations.find((item) =>
    item.agentId === "quant-strategist" && item.stepId === "analyze-finance-instrument");
  const quantRiskInvocation = result.invocations.find((item) =>
    item.agentId === "risk-auditor" && item.stepId === "audit-finance-quantitative-output");
  const quantRisk = result.verifications.find((item) =>
    item.reviewScope === "quantitative-output-integrity" && item.reviewedStepId === "analyze-finance-instrument");
  assert.ok(quantInvocation && quantRiskInvocation,
    "Quant and its separate Risk Auditor must each produce an exact persisted execution invocation.");
  assert.ok(quantRisk, "A separate quantitative-output-integrity receipt must exist.");
  assert.equal(quantRisk.verificationStatus, "passed");
  assert.equal(quantRisk.reviewedAgentId, "quant-strategist");
  assert.equal(quantRisk.reviewerAgentId, "risk-auditor");
  assert.equal(quantRisk.reviewedToolInvocationId, quantInvocation.invocationId);
  assert.equal(quantRisk.reviewedToolOutputHash, quantInvocation.outputHash);
  assert.equal(quantRisk.reviewerToolInvocationId, quantRiskInvocation.invocationId);
  assert.equal(quantRisk.reviewerToolOutputHash, quantRiskInvocation.outputHash);
  assert.equal(result.quantitativeReviewMaterial?.forecast?.status, "abstain");
  assert.equal(result.quantitativeReviewMaterial?.marketData?.status, "disabled_or_unavailable");
  assert.ok(result.traceEvents.some((event) => event.agentId === "quant-strategist" && event.stepId === "analyze-finance-instrument"));
  assert.ok(result.traceEvents.some((event) => event.agentId === "risk-auditor" && event.stepId === "audit-finance-quantitative-output"));
  assert.match(reportText, /Source rights\/licence assessment: not assessed/i);
  assert.match(reportText, /not independently verified|unverified/i);

  const beforeReload = result;
  const callsBeforeReload = { publicSearch: calls.publicSearch, instrumentSearch: calls.instrumentSearch, pageCaptureCount: calls.actualPageReader.length };
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  const restoredReport = page.locator(".entity-chat-message.is-assistant").filter({ hasText: /Finance & News research report/i });
  await restoredReport.waitFor({ state: "visible" });
  const afterReload = await readFinanceTask();
  assert.ok(afterReload);
  assert.equal(afterReload.task.taskId, beforeReload.task.taskId);
  assert.equal(afterReload.task.traceId, beforeReload.task.traceId);
  assert.equal(afterReload.task.executionRunId, beforeReload.task.executionRunId);
  assert.equal(afterReload.task.status, "completed");
  assert.deepEqual(afterReload.sources, beforeReload.sources,
    "The exact real SEC page capture, hash and retrieval metadata must reconstruct from Entity Core's own IndexedDB store.");
  const restoredQuantRisk = afterReload.verifications.find((item) => item.verificationId === quantRisk.verificationId);
  assert.equal(restoredQuantRisk?.reviewOutputHash, quantRisk.reviewOutputHash);
  assert.equal(afterReload.quantitativeReviewMaterial?.forecast?.status, "abstain");
  const restoredRisk = afterReload.verifications.find((item) => item.verificationId === sourceRisk.verificationId);
  assert.equal(restoredRisk.reviewOutputHash, sourceRisk.reviewOutputHash);
  assert.deepEqual(
    { publicSearch: calls.publicSearch, instrumentSearch: calls.instrumentSearch, pageCaptureCount: calls.actualPageReader.length },
    callsBeforeReload,
    "Reload must reconstruct saved evidence without repeating the instrument-search lead or real SEC page fetch.",
  );
  assert.deepEqual(pageErrors, [], "The real-source browser run must not emit uncaught application errors.");

  console.log("PASS: Entity Core executed a real SEC EDGAR Form 8-K page capture through the production reader, completed Data Scout source Risk, Quant quantitative review and a separate Risk integrity review, persisted exact tool receipts, and recovered the same source/task lineage after reload. Search discovery was a fixed test input; source truth, publisher authenticity, source independence, forecast quality and content-reuse rights remain unassessed; market data and validated forecasting inputs were deliberately unavailable.");
} finally {
  await context.close();
  await browser.close();
}
