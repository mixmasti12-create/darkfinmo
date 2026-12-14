import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const sourceUrl = "https://investor.example.test/reports/fy2025";
const pageExcerpt = "Apple Inc. reported revenue of USD 95 billion for FY 2025.";
const expectedPageHash = "sha256:" + createHash("sha256").update(pageExcerpt, "utf8").digest("hex");
const now = () => new Date().toISOString();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);

const calls = { publicSearch: 0, instrumentSearch: 0, pageRead: 0 };
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function readFinanceTask() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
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
      const task = [...tasks].reverse().find((item) =>
        item.capabilityId === "finance-news.direct-research"
        && !item.parentTaskId
        && /AAPL stock source-bound sensitivity/i.test(item.query ?? ""));
      if (!task) return null;

      // Child execution deliberately keeps Data Scout and source Risk in their
      // own task/trace/run records. Read only the two direct children indexed
      // by this Commander parent; do not flatten unrelated or nested tasks.
      const indexedChildIds = new Set(Array.isArray(task.childTaskIds) ? task.childTaskIds : []);
      const children = tasks.filter((item) =>
        item.parentTaskId === task.taskId && indexedChildIds.has(item.taskId));
      const childForAgent = (agentId) => children.find((item) =>
        item.executionPlan?.steps?.some((step) => step.agentId === agentId)) ?? null;
      const dataScoutTask = childForAgent("data-scout");
      const sourceRiskTask = childForAgent("risk-auditor");
      const workflowTasks = [task, dataScoutTask, sourceRiskTask].filter(Boolean);
      const workflowTaskIds = new Set(workflowTasks.map((item) => item.taskId));
      const checkpointsFor = (record) => (record?.capabilityCheckpoints ?? [])
        .map((item) => ({ ...item, taskId: record.taskId }));
      const parentCheckpoints = checkpointsFor(task);
      const scoutCheckpoints = checkpointsFor(dataScoutTask);
      const sourceRiskCheckpoints = checkpointsFor(sourceRiskTask);
      const checkpoints = [...parentCheckpoints, ...scoutCheckpoints, ...sourceRiskCheckpoints];
      const checkpoint = (rows, stageId) => rows.find((item) => item.stageId === stageId) ?? null;
      const sourceReviewCheckpoint = checkpoint(sourceRiskCheckpoints, "risk-review");
      const sensitivityCheckpoint = checkpoint(parentCheckpoints, "quantitative-sensitivity");
      const quantRiskCheckpoint = checkpoint(parentCheckpoints, "quantitative-integrity-review");
      const instrumentCheckpoint = checkpoint(scoutCheckpoints, "instrument-research");
      const instrumentSources = Array.isArray(instrumentCheckpoint?.output?.sources)
        ? instrumentCheckpoint.output.sources : [];
      const capturedPage = instrumentSources.find((item) => item?.pageStatus === "retrieved-unverified") ?? null;
      const verifications = (state?.executionVerifications ?? [])
        .filter((item) => workflowTaskIds.has(item.taskId) || workflowTaskIds.has(item.reviewedTaskId));
      const invocations = (state?.executionToolInvocations ?? [])
        .filter((item) => workflowTaskIds.has(item.taskId))
        .sort((left, right) => Date.parse(left.startedAtUtc) - Date.parse(right.startedAtUtc));
      const events = (state?.taskTrace ?? [])
        .filter((event) => workflowTaskIds.has(event.taskId))
        .map((event) => ({
          taskId: event.taskId,
          eventType: event.orchestrationEventType,
          agentId: event.agentId,
          stepId: event.stepId,
          toolId: event.toolId,
          sequence: event.sequence,
        }));
      return {
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: task.executionRunId,
        status: task.status,
        summary: task.summary,
        dataScoutTaskId: dataScoutTask?.taskId ?? null,
        sourceRiskTaskId: sourceRiskTask?.taskId ?? null,
        childTasks: children.map((item) => ({
          taskId: item.taskId,
          parentTaskId: item.parentTaskId,
          status: item.status,
          agentIds: item.executionPlan?.steps?.map((step) => step.agentId) ?? [],
        })),
        checkpoints,
        sourcePageExcerpt: capturedPage?.pageExcerpt ?? null,
        sourcePageHash: capturedPage?.pageExcerptSha256 ?? null,
        candidateReview: sourceReviewCheckpoint?.output?.quantSourceCandidateReview ?? null,
        sensitivity: sensitivityCheckpoint?.output?.quantSourceSensitivity ?? null,
        riskReview: quantRiskCheckpoint?.output?.quantitativeReview ?? null,
        verifications,
        invocations,
        events,
        evolutionArtifacts: (state?.agentWorkspaces ?? [])
          .filter((workspace) => workspace.agentId === "evolution-agent"
            && workspace.taskId === task.taskId
            && workspace.traceId === task.traceId)
          .flatMap((workspace) => workspace.artifacts ?? [])
          .filter((artifact) => artifact.stepId === "evolution-review"),
      };
    } finally {
      db.close();
    }
  });
}

try {
  await page.route("**/api/v1/research/search*", async (route) => {
    calls.publicSearch += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        retrievedAt: now(),
        results: [],
        warning: "Synthetic acceptance fixture: no general-news source was supplied.",
      }),
    });
  });

  await page.route("**/api/v1/intelligence/search*", async (route) => {
    calls.instrumentSearch += 1;
    const retrievedAt = now();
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
            instrumentId: "fixture-apple-nasdaq-equity",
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
          warning: "Synthetic test fixture; catalogue metadata is not proof of a current listing.",
        },
        research: {
          status: "evidence_found",
          provider: "Synthetic Entity Core browser acceptance",
          searchNode: null,
          retrievedAt,
          publicationDatesVerified: false,
          results: [{
            title: "Apple FY 2025 annual results — synthetic fixture",
            url: sourceUrl,
            snippet: "Synthetic test source. Numeric candidate extraction must use the subsequently captured page text, not this search snippet.",
            engine: "Synthetic fixture",
            publishedDate: "2025-10-31",
            publicationDateStatus: "available",
            retrievedAt,
          }],
          error: null,
          warning: "Synthetic fixture only; no live market or publisher claim is asserted.",
        },
        marketData: {
          status: "disabled_or_unavailable",
          provider: "No market-data provider in this acceptance fixture",
          message: "The browser acceptance deliberately supplies no quote or candle data.",
          rawCandlesReturned: false,
          realTimeQuote: false,
        },
        fiveYearHistory: { status: "not_connected", message: "No five-year history is included in the test fixture." },
        fundamentals: { status: "not_connected", message: "The synthetic issuer claim is not independently verified." },
        scenarios: { status: "not_generated", message: "No historical probability model is included." },
        investmentPlan: { status: "not_generated", message: "No investment plan is included." },
        forecast: {
          generated: false,
          status: "abstain",
          validationStatus: "not_validated",
          reason: "The browser fixture supplies no validated forecasting cohort.",
        },
        nextStep: "Independently corroborate any issuer claim against the original filing.",
        limitations: ["Synthetic data used for browser acceptance only."],
      }),
    });
  });

  await page.route("**/api/v1/research/page", async (route) => {
    calls.pageRead += 1;
    const request = route.request().postDataJSON();
    assert.equal(request?.url, sourceUrl, "Only the explicitly supplied synthetic issuer URL should be read.");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        title: "Apple FY 2025 annual results — synthetic captured page",
        publishedAt: "2025-10-31",
        retrievedAt: now(),
        text: pageExcerpt,
      }),
    });
  });

  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Entity Core test target must return HTTP 200.");
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).waitFor({ state: "visible" });
  assert.match(await page.locator(".entity-chat-model").innerText(), /No model loaded/i,
    "The test must not silently download or invoke a generative model.");

  const request = "Research AAPL stock source-bound sensitivity from the captured FY 2025 issuer page.";
  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(request);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const trace = page.locator('[aria-label="Task execution trace"]');
  await trace.waitFor({ state: "visible" });
  if (!(await trace.evaluate((element) => element.open))) {
    await trace.locator("summary").click();
  }
  // The task ledger is authoritative. Wait for a terminal task state before
  // asserting on its rendered trace, and report persisted stage details on
  // failure instead of hiding the executor's actual disposition behind a UI timeout.
  const workflowDeadline = Date.now() + 35_000;
  let currentFinanceTask = await readFinanceTask();
  while (!currentFinanceTask || ["created", "running"].includes(currentFinanceTask.status)) {
    if (Date.now() >= workflowDeadline) break;
    await page.waitForTimeout(250);
    currentFinanceTask = await readFinanceTask();
  }
  if (!currentFinanceTask || currentFinanceTask.status !== "completed") {
    const traceText = await trace.innerText().catch(() => "");
    const bodyText = await page.locator("body").innerText().catch(() => "");
    throw new Error("Finance & News task did not complete. Persisted diagnostic state: "
      + JSON.stringify({ calls, pageErrors, task: currentFinanceTask, traceText: traceText.slice(-5_000), bodyText: bodyText.slice(-1_500) }));
  }
  await trace.getByText(/Finance & News report was saved to the originating conversation/i).waitFor({ state: "visible" });
  const report = page.locator(".entity-chat-message.is-assistant").filter({
    hasText: /Finance & News research report/i,
  });
  await report.waitFor({ state: "visible" });
  const reportText = await report.last().innerText();
  assert.match(reportText, /Source-bound hypothetical sensitivity \(not a forecast\)/i);
  assert.match(reportText, /Claim truth and source independence remain unassessed/i);
  assert.match(reportText, /No trade, broker order or external financial transaction was performed/i);
  // The conversation can retain more than one completed Finance & News task.
  // Scope this assertion to the report from the task created above.
  const ownerReviewPanel = report.last().locator(".entity-core-owner-review");
  await ownerReviewPanel.waitFor({ state: "visible" });
  const ownerReviewText = await ownerReviewPanel.innerText();
  assert.match(ownerReviewText, /Entity Core · local browser profile/,
    "The Entity Core owner-review UI must identify its local persistence boundary.");
  assert.match(ownerReviewText,
    /Sign in with the account used for this task|No complete, persisted Data Scout source manifest with a passing Risk provenance receipt/i,
    "A guest session or incomplete lineage must be rejected instead of being allowed to record an owner disposition.");
  assert.equal(await ownerReviewPanel.locator(".entity-core-owner-review-claim").count(), 0,
    "No source claim may be dispositioned from a guest-only or incomplete owner-review context.");

  // Evolution is a separate owner-triggered terminal review, not part of the
  // Finance & News task dispatch. With no browser-local model loaded, the
  // completed task must expose the next action but keep it disabled.
  const recentTask = page.locator(`.entity-chat-recent-tasks > div[data-task-id="${currentFinanceTask.taskId}"]`);
  await recentTask.waitFor({ state: "visible" });
  const evolutionAction = recentTask.getByRole("button", { name: "Load local model to review", exact: true });
  await evolutionAction.waitFor({ state: "visible" });
  assert.equal(await evolutionAction.isDisabled(), true,
    "Evolution review must not run until the owner explicitly loads the browser-local model.");
  assert.equal(await evolutionAction.getAttribute("title"), "Load the browser-local model first");
  assert.deepEqual(currentFinanceTask.evolutionArtifacts, [],
    "A terminal Finance & News task must not receive an automatic Evolution review or doctrine artifact.");
  assert.doesNotMatch(await page.locator(".entity-chat-recent-tasks").innerText(), /Evolution review running|Evolution review saved/,
    "No synthetic UI status may imply that Evolution already reviewed this task.");

  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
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
        && !item.parentTaskId
        && /AAPL stock source-bound sensitivity/i.test(item.query ?? ""));
      return task?.status === "completed";
    } finally {
      db.close();
    }
  }, { timeout: 25_000 });

  const beforeReload = await readFinanceTask();
  assert.ok(beforeReload, "The canonical Entity Core Finance & News task must be persisted.");
  assert.equal(beforeReload.status, "completed");
  assert.equal(beforeReload.sourcePageExcerpt, pageExcerpt,
    "The browser page-text sanitizer must preserve every printable source character.");
  assert.equal(beforeReload.sourcePageHash, expectedPageHash,
    "The persisted digest must cover the exact captured page excerpt.");
  assert.ok(beforeReload.taskId && beforeReload.traceId && beforeReload.executionRunId,
    "The completed workflow retains canonical task, trace and execution-run identities.");
  const dataScoutOutput = beforeReload.checkpoints.find((item) => item.stageId === "data-scout-agent-output");
  assert.equal(dataScoutOutput?.status, "completed",
    "The exact Data Scout source manifest and synthesis must be stored as a completed task checkpoint.");
  assert.ok(Array.isArray(dataScoutOutput?.output?.sources),
    "The durable Data Scout checkpoint must retain the bounded source manifest.");
  assert.ok(dataScoutOutput?.output?.dataScoutSynthesis && typeof dataScoutOutput.output.dataScoutSynthesis === "object",
    "The durable Data Scout checkpoint must retain its structured synthesis for owner-review reconstruction.");
  assert.equal(beforeReload.candidateReview?.status, "passed",
    "Risk Auditor must select exactly one candidate from the captured page.");
  assert.equal(beforeReload.candidateReview?.candidate?.sourcePageHash, expectedPageHash);
  assert.equal(beforeReload.candidateReview?.candidate?.claimTruthStatus, "not_assessed");
  assert.equal(beforeReload.candidateReview?.candidate?.sourceIndependenceStatus, "not_assessed");
  assert.equal(beforeReload.sensitivity?.candidateId, beforeReload.candidateReview.candidate.candidateId);
  assert.equal(beforeReload.sensitivity?.sourcePageHash, expectedPageHash);
  assert.equal(beforeReload.sensitivity?.baseValue, 95_000_000_000);
  assert.equal(beforeReload.sensitivity?.displayValue, 95);
  assert.equal(beforeReload.sensitivity?.displayUnit, "USD billion");
  assert.equal(beforeReload.sensitivity?.resultHash?.length, 71);
  assert.equal(beforeReload.riskReview?.verificationStatus, "passed");
  assert.ok(beforeReload.riskReview.checks.some((item) =>
    item.checkId === "source_candidate_sensitivity_formula_and_hash_match" && item.status === "passed"));

  const invocationFor = (stepId, agentId) => beforeReload.invocations.find((item) =>
    item.stepId === stepId && item.agentId === agentId);
  const requiredInvocations = [
    ["collect-finance-evidence", "data-scout", "entity-core-finance-news"],
    ["audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit"],
    ["analyze-finance-instrument", "quant-strategist", "entity-core-finance-news-quant"],
    ["audit-finance-quantitative-output", "risk-auditor", "entity-core-finance-news-risk-audit"],
    ["synthesize-finance-report", "commander", "entity-core-finance-news-synthesis"],
    ["audit-finance-report", "risk-auditor", "entity-core-finance-news-commander-risk-audit"],
    ["publish-finance-report", "commander", "entity-core-finance-news-publish"],
  ];
  for (const [stepId, agentId, toolId] of requiredInvocations) {
    const invocation = invocationFor(stepId, agentId);
    assert.ok(invocation, "Missing persisted execution invocation for " + stepId + " / " + agentId + ".");
    assert.equal(invocation.toolId, toolId);
    assert.equal(invocation.status, "succeeded");
    assert.match(invocation.outputHash ?? "", /^sha256:[a-f0-9]{64}$/);
  }

  const sourceRisk = beforeReload.verifications.find((item) => item.reviewScope === "source-provenance");
  const quantRisk = beforeReload.verifications.find((item) =>
    item.reviewScope === "quantitative-output-integrity"
      && item.reviewedStepId === "analyze-finance-instrument");
  const commanderRisk = beforeReload.verifications.find((item) =>
    item.reviewScope === "commander-output-integrity"
      && item.reviewedStepId === "synthesize-finance-report");
  assert.equal(sourceRisk?.verificationStatus, "passed");
  assert.equal(quantRisk?.verificationStatus, "passed");
  assert.equal(commanderRisk?.verificationStatus, "passed");

  // Source Risk must verify the exact successful Data Scout output and its own
  // separate Risk tool invocation, not merely report a passing status.
  const dataScoutInvocation = invocationFor("collect-finance-evidence", "data-scout");
  const sourceRiskInvocation = invocationFor("audit-finance-evidence", "risk-auditor");
  assert.ok(dataScoutInvocation, "The source review needs the exact Data Scout tool invocation.");
  assert.ok(sourceRiskInvocation, "The source review needs its separate Risk Auditor tool invocation.");
  assert.equal(sourceRisk?.reviewedAgentId, "data-scout");
  assert.equal(sourceRisk?.reviewedStepId, "collect-finance-evidence");
  assert.equal(sourceRisk?.reviewerAgentId, "risk-auditor");
  assert.equal(sourceRisk?.reviewerStepId, "audit-finance-evidence");
  assert.equal(sourceRisk?.reviewedToolInvocationId, dataScoutInvocation.invocationId);
  assert.equal(sourceRisk?.reviewedToolOutputHash, dataScoutInvocation.outputHash);
  assert.equal(sourceRisk?.reviewerToolInvocationId, sourceRiskInvocation.invocationId);
  assert.equal(sourceRisk?.reviewerToolOutputHash, sourceRiskInvocation.outputHash);
  assert.equal(sourceRisk?.claimsIndependentlyVerified, false);
  assert.match(sourceRisk?.reviewedOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.match(sourceRisk?.reviewOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);

  const quantInvocation = invocationFor("analyze-finance-instrument", "quant-strategist");
  const quantRiskInvocation = invocationFor("audit-finance-quantitative-output", "risk-auditor");
  assert.equal(quantRisk.reviewedToolInvocationId, quantInvocation.invocationId);
  assert.equal(quantRisk.reviewedToolOutputHash, quantInvocation.outputHash);
  assert.equal(quantRisk.reviewerToolInvocationId, quantRiskInvocation.invocationId);
  assert.equal(quantRisk.reviewerToolOutputHash, quantRiskInvocation.outputHash);

  // Reload the actual Entity Core application and reconstruct the same workflow
  // from its browser-persistent Entity Core ledger, not from the test's fixture variables.
  const callCountsBeforeReload = { ...calls };
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.locator(".entity-chat-message.is-assistant").filter({
    hasText: /Finance & News research report/i,
  }).waitFor({ state: "visible" });
  const afterReload = await readFinanceTask();
  assert.ok(afterReload, "The original canonical task must be restored after browser reload.");
  assert.equal(afterReload.taskId, beforeReload.taskId, "Reload must preserve the exact task identity.");
  assert.equal(afterReload.traceId, beforeReload.traceId, "Reload must preserve the exact trace identity.");
  assert.equal(afterReload.executionRunId, beforeReload.executionRunId, "Reload must preserve the exact execution-run identity.");
  assert.equal(afterReload.status, "completed");
  const restoredDataScoutOutput = afterReload.checkpoints.find((item) => item.stageId === "data-scout-agent-output");
  assert.equal(restoredDataScoutOutput?.status, "completed",
    "The Data Scout source-manifest checkpoint survives an actual Entity Core page reload.");
  assert.deepEqual(restoredDataScoutOutput?.output?.sources, dataScoutOutput.output.sources,
    "Risk and owner review can reconstruct the exact saved source manifest after reload.");
  assert.deepEqual(restoredDataScoutOutput?.output?.dataScoutSynthesis, dataScoutOutput.output.dataScoutSynthesis,
    "Risk and owner review can reconstruct the exact saved Data Scout synthesis after reload.");
  assert.equal(afterReload.sourcePageExcerpt, pageExcerpt);
  assert.equal(afterReload.sourcePageHash, expectedPageHash);
  assert.equal(afterReload.candidateReview?.candidate?.candidateId, beforeReload.candidateReview.candidate.candidateId);
  assert.equal(afterReload.candidateReview?.candidate?.sourcePageHash, expectedPageHash);
  assert.equal(afterReload.sensitivity?.resultHash, beforeReload.sensitivity.resultHash);
  assert.equal(afterReload.riskReview?.verificationStatus, "passed");
  assert.deepEqual(afterReload.evolutionArtifacts, [],
    "Reload must preserve the fact that the separate Evolution review has not yet been owner-triggered.");
  const restoredRecentTask = page.locator(`.entity-chat-recent-tasks > div[data-task-id="${afterReload.taskId}"]`);
  const restoredEvolutionAction = restoredRecentTask.getByRole("button", { name: "Load local model to review", exact: true });
  assert.equal(await restoredEvolutionAction.isDisabled(), true,
    "The owner-only Evolution action remains gated after restoring the completed task.");
  const restoredSourceRisk = afterReload.verifications.find((item) => item.verificationId === sourceRisk.verificationId);
  assert.equal(restoredSourceRisk?.reviewedToolInvocationId, dataScoutInvocation.invocationId);
  assert.equal(restoredSourceRisk?.reviewedToolOutputHash, dataScoutInvocation.outputHash);
  assert.equal(restoredSourceRisk?.reviewerToolInvocationId, sourceRiskInvocation.invocationId);
  assert.equal(restoredSourceRisk?.reviewerToolOutputHash, sourceRiskInvocation.outputHash);
  assert.equal(afterReload.verifications.find((item) => item.verificationId === quantRisk.verificationId)?.reviewOutputHash,
    quantRisk.reviewOutputHash);
  assert.deepEqual(calls, callCountsBeforeReload,
    "Reload must reconstruct the completed task without repeating public search or page retrieval.");
  assert.deepEqual(pageErrors, [], "The browser must not emit uncaught application errors.");

  console.log("PASS: Entity Core Data Scout → source Risk → candidate-derived Quant sensitivity → quantitative Risk → Commander → report Risk → publish, including exact invocation receipts and IndexedDB page-reload recovery.");
} finally {
  await context.close();
  await browser.close();
}
