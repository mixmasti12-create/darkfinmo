import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const query = "Research Apple Inc's 2026 annual financial-report filing metadata from the Securities and Exchange Commission filing index. Cross-check the filing identity against the company's investor-relations listing. Distinguish filing date, reporting period and retrieval time; do not infer financial performance or investment implications.";
const secIndexUrl = "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.html";
const issuerUrl = "https://investor.apple.com/sec-filings/sec-filings-details/default.aspx?FilingId=19895604";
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
        dataScoutOutput: dataScoutOutput?.output ?? null,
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
            title: "Securities and Exchange Commission — Apple Inc. Form 10-K filing index",
            url: secIndexUrl,
            snippet: "Fixed acceptance lead only. The filing index itself must be retrieved before any filing date or reporting period is used.",
            engine: "Deterministic real-source qualification input",
            publishedDate: null,
          },
          {
            title: "Apple Investor Relations — SEC filing detail",
            url: issuerUrl,
            snippet: "Fixed acceptance lead only. The issuer page is a secondary cross-check; no filing fact is asserted from this snippet.",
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

  const secIndex = result.sources.find((source) => source.url === secIndexUrl);
  const issuer = result.sources.find((source) => source.url === issuerUrl);
  assert.ok(secIndex, "The regulator filing index must remain bound to the exact Data Scout source manifest.");
  assert.ok(issuer, "The issuer-hosted filing detail must remain bound to the same manifest.");
  assert.equal(secIndex.pageStatus, "retrieved-unverified",
    "The SEC filing index must be fetched by the server-side reader, not accepted as a search snippet.");
  assert.equal(typeof secIndex.pageExcerpt, "string");
  assert.ok(secIndex.pageExcerpt.length >= 120);
  assert.match(secIndex.pageExcerpt, /Form 10-K/i);
  assert.match(secIndex.pageExcerpt, /0000320193-26-000026/i);
  assert.match(secIndex.pageExcerpt, /2026-11-03/i, "The captured SEC index must contain its filing date.");
  assert.match(secIndex.pageExcerpt, /2026-09-26/i, "The captured SEC index must contain the period-of-report date separately.");
  assert.match(secIndex.pageExcerptSha256, /^sha256:[a-f0-9]{64}$/);
  const actualHash = "sha256:" + createHash("sha256").update(secIndex.pageExcerpt, "utf8").digest("hex");
  assert.equal(secIndex.pageExcerptSha256, actualHash,
    "The saved digest must bind the exact printable excerpt returned by the real SEC page reader.");
  assert.ok(Number.isFinite(Date.parse(secIndex.pageRetrievedAt)));
  assert.ok(Number.isFinite(Date.parse(secIndex.retrievedAt)));
  assert.equal(secIndex.publishedAt, null,
    "The fixed search lead supplies no publication date; filing dates in the captured body are not promoted into publication metadata.");
  assert.match(secIndex.pageFinalUrl, /^https:\/\//);
  assert.ok(["declared_unverified", "not_reported", "declared_unusable"].includes(secIndex.pageCanonicalUrlStatus));

  if (issuer.pageStatus === "retrieved-unverified") {
    assert.match(issuer.pageExcerpt, /Form 10-K/i);
    assert.match(issuer.pageExcerptSha256, /^sha256:[a-f0-9]{64}$/);
  } else {
    assert.equal(issuer.pageStatus, "search-snippet-only",
      "The Apple Investor Relations lead remains a search lead when its page is not retrievable.");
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

  assert.ok(result.evidenceLedgerMemoryIds.length >= 1,
    "Risk must link at least one persisted source-memory ID into its evidence-ledger checkpoint.");
  assert.ok(result.memoryIds.length >= 1, "The completed task must retain source-linked evidence memory.");
  assert.ok(result.memories.some((memory) =>
    memory.kind === "research" && memory.sourceUrl === secIndexUrl
      && memory.content.includes(secIndex.pageExcerptSha256)),
  "The bounded persisted memory record must bind the SEC URL and exact page hash, not only the search snippet.");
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

  console.log("PASS: Entity Core Data Scout retrieved the real SEC EDGAR filing index through the production public-page reader, persisted exact excerpt/hash/timestamps, received an invocation-bound Risk source-provenance receipt, and recovered the same evidence after reload. Search leads were fixed test inputs; claim truth, independent corroboration and reuse rights remain unassessed.");
} finally {
  await context.close();
  await browser.close();
}
