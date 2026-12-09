import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const query = "Research Apple Inc's annual financial-report filing metadata from its official investor-relations filing detail page. Identify the filing form, filing date and reporting-period reference; keep filing dates separate from page retrieval time, and do not infer financial performance or investment implications.";
const issuerUrl = "https://investor.apple.com/sec-filings/sec-filings-details/default.aspx?FilingId=19895604";
const secIndexUrl = "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(25_000);
const pageErrors = [];
const calls = { fixedSearchLead: 0, actualPageReader: [] };
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  const url = new URL(request.url());
  if (url.pathname === "/api/v1/research/search") calls.fixedSearchLead += 1;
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
      const task = [...(state?.tasks ?? [])].reverse().find((item) =>
        item.capabilityId === "finance-news.direct-research"
        && item.query === targetQuery);
      if (!task) return null;
      const checkpoints = task.capabilityCheckpoints ?? [];
      const checkpoint = (stageId) => checkpoints.find((item) => item.stageId === stageId) ?? null;
      const verifications = (state?.executionVerifications ?? [])
        .filter((item) => item.taskId === task.taskId);
      const invocations = (state?.executionToolInvocations ?? [])
        .filter((item) => item.taskId === task.taskId)
        .sort((left, right) => Date.parse(left.startedAtUtc) - Date.parse(right.startedAtUtc));
      const dataScoutOutput = checkpoint("data-scout-agent-output");
      const sourceRiskCheckpoint = checkpoint("risk-review");
      const evidenceCheckpoint = checkpoint("evidence-ledger");
      const sources = Array.isArray(dataScoutOutput?.output?.sources) ? dataScoutOutput.output.sources : [];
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
        dataScoutOutput: dataScoutOutput?.output ?? null,
        sources,
        sourceRiskCheckpoint: sourceRiskCheckpoint?.output ?? null,
        evidenceCheckpoint: evidenceCheckpoint?.output ?? null,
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
    const requestUrl = new URL(route.request().url());
    assert.match(requestUrl.searchParams.get("q") || "", /Apple/i);
    calls.fixedSearchLead += 0; // request listener records the call exactly once
    const retrievedAt = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        retrievedAt,
        results: [
          {
            title: "Apple Investor Relations — SEC filing detail",
            url: issuerUrl,
            snippet: "Fixed acceptance lead only. The page reader must retrieve the issuer page before any filing detail is used.",
            engine: "Deterministic real-source qualification input",
            publishedDate: null,
          },
          {
            title: "SEC EDGAR — Apple Inc. Form 10-K filing index",
            url: secIndexUrl,
            snippet: "Fixed acceptance lead only. The SEC index is an additional regulator-hosted reference; no filing fact is asserted from this snippet.",
            engine: "Deterministic real-source qualification input",
            publishedDate: null,
          },
        ],
        warning: "Real-source qualification uses fixed public HTTPS source leads; live search-provider discovery is not part of this acceptance.",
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
  assert.equal(calls.fixedSearchLead, 1);
  assert.equal(calls.actualPageReader.length, 2,
    "The app must call its real same-origin page reader for the issuer lead and SEC reference.");
  assert.equal(result.checkpoints.find((item) => item.stageId === "data-scout-agent-output")?.status, "completed");
  assert.ok(Array.isArray(result.dataScoutOutput.sources));
  assert.equal(result.sources.length, 2);

  const issuer = result.sources.find((source) => source.url === issuerUrl);
  const secIndex = result.sources.find((source) => source.url === secIndexUrl);
  assert.ok(issuer, "The issuer page must remain bound to the exact Data Scout source manifest.");
  assert.ok(secIndex, "The SEC filing-index reference must remain bound to the same manifest.");
  assert.equal(issuer.pageStatus, "retrieved-unverified",
    "The issuer source must be fetched by the server-side reader, not accepted as a search snippet.");
  assert.equal(typeof issuer.pageExcerpt, "string");
  assert.ok(issuer.pageExcerpt.length >= 120);
  assert.match(issuer.pageExcerpt, /Form 10-K/i);
  assert.match(issuer.pageExcerpt, /Nov\s+03,\s+2026/i,
    "The actual issuer page should contain its filing date; it must not be inferred from search metadata.");
  assert.match(issuer.pageExcerptSha256, /^sha256:[a-f0-9]{64}$/);
  const actualHash = "sha256:" + createHash("sha256").update(issuer.pageExcerpt, "utf8").digest("hex");
  assert.equal(issuer.pageExcerptSha256, actualHash,
    "The saved digest must bind the exact printable excerpt returned by the real page reader.");
  assert.ok(Number.isFinite(Date.parse(issuer.pageRetrievedAt)));
  assert.ok(Number.isFinite(Date.parse(issuer.retrievedAt)));
  assert.equal(issuer.publishedAt, null,
    "The fixed search lead supplies no publication date; the page body date must not be promoted into publication metadata.");
  assert.equal(issuer.pageStatus, "retrieved-unverified");
  assert.match(issuer.pageFinalUrl, /^https:\/\//);
  assert.ok(["declared_unverified", "not_reported", "declared_unusable"].includes(issuer.pageCanonicalUrlStatus));

  if (secIndex.pageStatus === "retrieved-unverified") {
    assert.match(secIndex.pageExcerpt, /0000320193-26-000026|2026-11-03/i);
    assert.match(secIndex.pageExcerptSha256, /^sha256:[a-f0-9]{64}$/);
  } else {
    assert.equal(secIndex.pageStatus, "search-snippet-only",
      "The SEC lead remains explicitly unverified when the regulator page is unavailable.");
  }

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

  assert.ok(result.memoryIds.length >= 1, "Risk must persist source-linked evidence memory.");
  assert.ok(result.memories.some((memory) =>
    memory.kind === "research" && memory.sourceUrl === issuerUrl
      && memory.content.includes(issuer.pageExcerptSha256)),
  "The memory record must bind the issuer URL and exact page hash, not only the search snippet.");
  assert.ok(result.traceEvents.some((event) => event.agentId === "data-scout" && event.stepId === "collect-finance-evidence"));
  assert.ok(result.traceEvents.some((event) => event.agentId === "risk-auditor" && event.stepId === "audit-finance-evidence"));
  assert.ok(!result.invocations.some((item) => item.agentId === "quant-strategist"),
    "This metadata-only request must not invent a quantitative instrument analysis.");
  assert.match(reportText, /Source rights\/licence assessment: not assessed/i);
  assert.match(reportText, /not independently verified|unverified/i);

  const beforeReload = result;
  const callsBeforeReload = { fixedSearchLead: calls.fixedSearchLead, pageCaptureCount: calls.actualPageReader.length };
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
    "The exact real page capture, hash and retrieval metadata must reconstruct from Entity Core's own IndexedDB store.");
  const restoredRisk = afterReload.verifications.find((item) => item.verificationId === sourceRisk.verificationId);
  assert.equal(restoredRisk.reviewOutputHash, sourceRisk.reviewOutputHash);
  assert.deepEqual(
    { fixedSearchLead: calls.fixedSearchLead, pageCaptureCount: calls.actualPageReader.length },
    callsBeforeReload,
    "Reload must reconstruct saved evidence without repeating the fixed search lead or real public-page fetch.",
  );
  assert.deepEqual(pageErrors, [], "The real-source browser run must not emit uncaught application errors.");

  console.log("PASS: Entity Core Data Scout retrieved the real Apple Investor Relations filing-detail page through the production public-page reader, persisted exact excerpt/hash/timestamps, received an invocation-bound Risk source-provenance receipt, and recovered the same evidence after reload. Search leads were fixed test inputs; claim truth, source independence and reuse rights remain unassessed.");
} finally {
  await context.close();
  await browser.close();
}
