import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

async function runWorker(mode, profileDir) {
const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const sourceUrl = "https://investor.example.test/reports/fy2025";
const pageExcerpt = "Apple Inc. reported revenue of USD 95 billion for FY 2025.";
const expectedPageHash = "sha256:" + createHash("sha256").update(pageExcerpt, "utf8").digest("hex");
const now = () => new Date().toISOString();
const context = await chromium.launchPersistentContext(profileDir, {
  headless: true,
  viewport: { width: 1280, height: 900 },
});
for (const restoredPage of context.pages()) await restoredPage.close().catch(() => undefined);
const page = await context.newPage();
page.setDefaultTimeout(20_000);

const calls = { publicSearch: 0, instrumentSearch: 0, pageRead: 0 };
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function seedPreKillWorkspaceArtifact(task) {
  return page.evaluate(async ({ taskId, traceId, recordedAt }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const row = await new Promise((resolve, reject) => {
        const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
      if (!row?.state || row.state.schemaVersion !== 1) {
        throw new Error("The Entity Core primary state must exist before seeding the recovery fixture.");
      }
      const existing = (row.state.agentWorkspaces ?? []).find((item) =>
        item.agentId === "data-scout" && item.taskId === taskId
      );
      if (existing && existing.traceId !== traceId) {
        throw new Error("The pre-kill workspace fixture found a task/trace ownership mismatch.");
      }
      const artifact = {
        id: "pre-kill-workspace-" + taskId,
        stepId: "process-recovery-fixture",
        title: "Pre-SIGKILL private workspace artifact",
        content: "Synthetic recovery fixture persisted before SIGKILL; this note is not market evidence.",
        evidenceRefs: [],
        recordedAt,
      };
      const workspace = {
        agentId: "data-scout",
        taskId,
        traceId,
        artifacts: [...(existing?.artifacts ?? []).filter((item) => item.id !== artifact.id), artifact].slice(-12),
        updatedAt: recordedAt,
      };
      const nextState = {
        ...row.state,
        agentWorkspaces: [
          ...(row.state.agentWorkspaces ?? []).filter((item) =>
            !(item.agentId === "data-scout" && item.taskId === taskId)
          ),
          workspace,
        ],
      };
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("entity-state", "readwrite");
        transaction.objectStore("entity-state").put({ key: "primary", state: nextState });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error("Pre-kill workspace fixture write failed."));
        transaction.onabort = () => reject(transaction.error ?? new Error("Pre-kill workspace fixture write aborted."));
      });
      return { artifact, workspace };
    } finally {
      db.close();
    }
  }, { taskId: task.taskId, traceId: task.traceId, recordedAt: now() });
}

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
      const task = [...(state?.tasks ?? [])].reverse().find((item) =>
        item.capabilityId === "finance-news.direct-research"
        && /AAPL stock source-bound sensitivity/i.test(item.query ?? ""));
      if (!task) return null;
      const checkpoints = task.capabilityCheckpoints ?? [];
      const checkpoint = (stageId) => checkpoints.find((item) => item.stageId === stageId) ?? null;
      const sourceReviewCheckpoint = checkpoint("risk-review");
      const sensitivityCheckpoint = checkpoint("quantitative-sensitivity");
      const quantRiskCheckpoint = checkpoint("quantitative-integrity-review");
      const instrumentCheckpoint = checkpoint("instrument-research");
      const instrumentSources = Array.isArray(instrumentCheckpoint?.output?.sources)
        ? instrumentCheckpoint.output.sources : [];
      const capturedPage = instrumentSources.find((item) => item?.pageStatus === "retrieved-unverified") ?? null;
      const verifications = (state?.executionVerifications ?? [])
        .filter((item) => item.taskId === task.taskId);
      const invocations = (state?.executionToolInvocations ?? [])
        .filter((item) => item.taskId === task.taskId)
        .sort((left, right) => Date.parse(left.startedAtUtc) - Date.parse(right.startedAtUtc));
      const events = (state?.taskTrace ?? [])
        .filter((event) => event.taskId === task.taskId)
        .map((event) => ({
          eventType: event.orchestrationEventType,
          agentId: event.agentId,
          stepId: event.stepId,
          toolId: event.toolId,
          sequence: event.sequence,
        }));
      const agentCheckpoints = (state?.agentCheckpoints ?? [])
        .filter((item) => item.taskId === task.taskId)
        .map((item) => ({
          agentId: item.agentId,
          stepId: item.stepId,
          phase: item.phase,
          attempt: item.attempt,
          executionRunId: item.executionRunId ?? null,
          checkpointId: item.checkpointId ?? null,
        }));
      const agentWorkspaces = (state?.agentWorkspaces ?? [])
        .filter((item) => item.taskId === task.taskId)
        .map((item) => ({
          agentId: item.agentId,
          taskId: item.taskId,
          traceId: item.traceId,
          updatedAt: item.updatedAt,
          artifacts: (Array.isArray(item.artifacts) ? item.artifacts : []).map((artifact) => ({
            id: artifact.id,
            stepId: artifact.stepId,
            title: artifact.title,
            content: artifact.content,
            evidenceRefs: artifact.evidenceRefs ?? [],
            recordedAt: artifact.recordedAt,
          })),
        }))
        .sort((left, right) => left.agentId.localeCompare(right.agentId));
      return {
        taskId: task.taskId,
        query: task.query,
        capabilityInputFingerprint: task.capabilityInputFingerprint ?? null,
        traceId: task.traceId,
        executionRunId: task.executionRunId,
        status: task.status,
        summary: task.summary,
        resumeAttempts: task.resumeAttempts ?? 0,
        executionHeartbeatAt: task.executionHeartbeatAt ?? null,
        agentCheckpoints,
        agentWorkspaces,
        checkpoints: checkpoints.map((item) => ({
          stageId: item.stageId,
          status: item.status,
          inputFingerprint: item.inputFingerprint ?? null,
          agentId: item.agentId,
          executorId: item.executorId,
          summary: item.summary,
          output: item.output ?? null,
        })),
        sourcePageExcerpt: capturedPage?.pageExcerpt ?? null,
        sourcePageHash: capturedPage?.pageExcerptSha256 ?? null,
        candidateReview: sourceReviewCheckpoint?.output?.quantSourceCandidateReview ?? null,
        sensitivity: sensitivityCheckpoint?.output?.quantSourceSensitivity ?? null,
        riskReview: quantRiskCheckpoint?.output?.quantitativeReview ?? null,
        verifications,
        invocations,
        events,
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
    if (mode === "prepare") {
      try {
        const task = await readFinanceTask();
        assert.ok(task, "The canonical Finance & News task must be persisted before page retrieval.");
        assert.equal(task.status, "running");
        assert.ok(task.taskId && task.traceId && task.executionRunId);
        assert.equal(task.checkpoints.find((item) => item.stageId === "public-search")?.status, "completed",
          "The completed public-search checkpoint must be durable before the process is killed.");
        assert.deepEqual(task.checkpoints.find((item) => item.stageId === "public-search")?.output?.sources, [],
          "The synthetic public search has a completed empty result set; its explicit empty array must be durable.");
        assert.ok(task.agentCheckpoints.some((item) =>
          item.agentId === "data-scout" && item.phase === "started" && item.executionRunId === task.executionRunId),
          "Data Scout's started checkpoint must be persisted while page capture is in flight.");
        const preKillWorkspace = await seedPreKillWorkspaceArtifact(task);
        const stateWithWorkspace = await readFinanceTask();
        const preKillWorkspaceEntry = stateWithWorkspace.agentWorkspaces
          .find((workspace) => workspace.agentId === "data-scout" && workspace.taskId === task.taskId)
          ?.artifacts.find((artifact) => artifact.id === preKillWorkspace.artifact.id);
        assert.ok(preKillWorkspaceEntry, "The pre-kill private workspace artifact must be durably readable before SIGKILL.");
        assert.equal(preKillWorkspaceEntry.content, preKillWorkspace.artifact.content);
        assert.equal(preKillWorkspaceEntry.stepId, "process-recovery-fixture");
        const heartbeat = Date.parse(task.executionHeartbeatAt ?? "");
        assert.ok(Number.isFinite(heartbeat) && Date.now() - heartbeat < 120_000,
          "The task heartbeat must still be fresh when the browser process is killed.");
        process.send?.({
          type: "checkpoint-ready",
          payload: {
            task: {
              taskId: task.taskId,
              traceId: task.traceId,
              executionRunId: task.executionRunId,
              status: task.status,
              publicSearchStatus: task.checkpoints.find((item) => item.stageId === "public-search")?.status,
              workspaceArtifactId: preKillWorkspace.artifact.id,
              workspaceArtifactContent: preKillWorkspace.artifact.content,
            },
            calls: { ...calls },
          },
        });
      } catch (error) {
        process.send?.({ type: "worker-error", error: error instanceof Error ? error.stack || error.message : String(error) });
      }
      await new Promise(() => {});
      return;
    }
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

  let interruptedBeforeResume = null;
  if (mode === "resume") {
    const recovery = page.locator('[aria-label="Interrupted task recovery"]');
    await recovery.waitFor({ state: "visible", timeout: 30_000 });
    interruptedBeforeResume = await readFinanceTask();
    assert.ok(interruptedBeforeResume, "The original task must be restored after the process restart.");
    assert.equal(interruptedBeforeResume.status, "interrupted",
      "Startup under the new process session must immediately expose the interrupted task.");
    assert.equal(interruptedBeforeResume.taskId, process.env.DARKFINMO_EXPECTED_TASK_ID);
    assert.equal(interruptedBeforeResume.traceId, process.env.DARKFINMO_EXPECTED_TRACE_ID);
    assert.equal(interruptedBeforeResume.executionRunId, process.env.DARKFINMO_EXPECTED_RUN_ID);
    assert.equal(interruptedBeforeResume.checkpoints.find((item) => item.stageId === "public-search")?.status, "completed");
    assert.ok(interruptedBeforeResume.agentCheckpoints.some((item) =>
      item.agentId === "data-scout" && item.phase === "started"
        && item.executionRunId === interruptedBeforeResume.executionRunId),
      "The prior Data Scout started checkpoint must be retained for audit.");
    const restoredWorkspace = interruptedBeforeResume.agentWorkspaces
      .find((workspace) => workspace.agentId === "data-scout"
        && workspace.taskId === interruptedBeforeResume.taskId
        && workspace.traceId === interruptedBeforeResume.traceId);
    const restoredArtifact = restoredWorkspace?.artifacts.find((artifact) =>
      artifact.id === process.env.DARKFINMO_EXPECTED_WORKSPACE_ARTIFACT_ID
    );
    assert.ok(restoredArtifact,
      "The exact Data Scout private workspace artifact written before SIGKILL must survive fresh-process recovery.");
    assert.equal(restoredArtifact.content, process.env.DARKFINMO_EXPECTED_WORKSPACE_ARTIFACT_CONTENT);
    assert.equal(restoredArtifact.stepId, "process-recovery-fixture");
    const interruptedTaskRow = recovery.locator(`.entity-chat-task-recovery-item[data-task-id="${interruptedBeforeResume.taskId}"]`);
    await interruptedTaskRow.waitFor({ state: "visible" });
    const resumeTaskButton = interruptedTaskRow.getByRole("button", { name: "Resume task", exact: true });
    assert.equal(await resumeTaskButton.count(), 1,
      "Recovery must expose exactly one resume action for the selected Commander task.");
    assert.equal(await resumeTaskButton.isEnabled(), true,
      "The original Commander task must be resumable without selecting a disabled child action.");
    await resumeTaskButton.click();
  } else {
    const request = "Research AAPL stock source-bound sensitivity from the captured FY 2025 issuer page.";
    await page.getByRole("textbox", { name: "Message Entity Core" }).fill(request);
    await page.getByRole("button", { name: "Send ↑", exact: true }).click();
    if (mode === "prepare") await new Promise(() => {});
  }

  const trace = page.locator('[aria-label="Task execution trace"]');
  await trace.waitFor({ state: "visible" });
  // The task ledger is authoritative. Wait for a terminal task state before
  // asserting on its rendered trace, and report persisted stage details on
  // failure instead of hiding the executor's actual disposition behind a UI timeout.
  const workflowDeadline = Date.now() + (mode === "resume" ? 70_000 : 35_000);
  let currentFinanceTask = await readFinanceTask();
  while (!currentFinanceTask
    || ["created", "running"].includes(currentFinanceTask.status)
    // Resume begins asynchronously after the click: the task remains interrupted
    // while submit reacquires the profile lock and commits the new execution run.
    // Do not mistake that short-lived ledger state for a terminal disposition.
    || (mode === "resume" && currentFinanceTask.status === "interrupted"
      && (currentFinanceTask.resumeAttempts ?? 0) === (interruptedBeforeResume?.resumeAttempts ?? 0))) {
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
        && /AAPL stock source-bound sensitivity/i.test(item.query ?? ""));
      return task?.status === "completed";
    } finally {
      db.close();
    }
  }, { timeout: 25_000 });

  const beforeReload = await readFinanceTask();
  assert.ok(beforeReload, "The canonical Entity Core Finance & News task must be persisted.");
  assert.equal(beforeReload.status, "completed");
  if (mode === "resume") {
    assert.ok(interruptedBeforeResume);
    assert.equal(beforeReload.taskId, interruptedBeforeResume.taskId);
    assert.equal(beforeReload.traceId, interruptedBeforeResume.traceId);
    assert.notEqual(beforeReload.executionRunId, interruptedBeforeResume.executionRunId,
      "Resume must keep task/trace identity and create a new execution-run ID.");
    assert.equal(beforeReload.resumeAttempts, 1);
    const publicSearchBefore = interruptedBeforeResume.checkpoints.find((item) => item.stageId === "public-search");
    const publicSearchAfter = beforeReload.checkpoints.find((item) => item.stageId === "public-search");
    console.log("ENTITY_CORE_PROCESS_RECOVERY_DIAGNOSTIC " + JSON.stringify({
      originalQuery: interruptedBeforeResume.query,
      resumedQuery: beforeReload.query,
      originalFingerprint: interruptedBeforeResume.capabilityInputFingerprint,
      resumedFingerprint: beforeReload.capabilityInputFingerprint,
      originalPublicSearchFingerprint: publicSearchBefore?.inputFingerprint ?? null,
      resumedPublicSearchFingerprint: publicSearchAfter?.inputFingerprint ?? null,
      originalPublicSearchHasSources: Array.isArray(publicSearchBefore?.output?.sources),
      resumedPublicSearchHasSources: Array.isArray(publicSearchAfter?.output?.sources),
    }));
    assert.equal(calls.publicSearch, 0,
      "The completed public-search read must be reused rather than fetched again.");
    assert.equal(calls.instrumentSearch, 1);
    assert.equal(calls.pageRead, 1);
    assert.deepEqual(publicSearchAfter?.output, publicSearchBefore?.output,
      "The completed public-search checkpoint output must survive process restart.");
    assert.ok(beforeReload.agentCheckpoints.some((item) =>
      item.agentId === "data-scout" && item.phase === "completed"
        && item.executionRunId === beforeReload.executionRunId),
      "The resumed Data Scout run must persist a completed specialist checkpoint.");
  }
  assert.equal(beforeReload.sourcePageExcerpt, pageExcerpt,
    "The browser page-text sanitizer must preserve every printable source character.");
  assert.equal(beforeReload.sourcePageHash, expectedPageHash,
    "The persisted digest must cover the exact captured page excerpt.");
  assert.ok(beforeReload.taskId && beforeReload.traceId && beforeReload.executionRunId,
    "The completed workflow retains canonical task, trace and execution-run identities.");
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

  const expectedWorkspaceAgents = ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"];
  assert.deepEqual(
    beforeReload.agentWorkspaces.map((workspace) => workspace.agentId).sort(),
    expectedWorkspaceAgents,
    "The resumed Entity Core Finance & News workflow must persist a private task workspace for every participating employee.",
  );
  for (const workspace of beforeReload.agentWorkspaces) {
    assert.equal(workspace.taskId, beforeReload.taskId);
    assert.equal(workspace.traceId, beforeReload.traceId);
    assert.ok(workspace.artifacts.length > 0, workspace.agentId + " must persist at least one task-local workspace artifact.");
    for (const artifact of workspace.artifacts) {
      assert.ok(artifact.id && artifact.stepId && artifact.title && artifact.content && artifact.recordedAt);
      assert.ok(Array.isArray(artifact.evidenceRefs) && artifact.evidenceRefs.length <= 6);
    }
  }
  const workspaceSteps = new Map(beforeReload.agentWorkspaces.map((workspace) => [
    workspace.agentId, new Set(workspace.artifacts.map((artifact) => artifact.stepId)),
  ]));
  assert.ok(workspaceSteps.get("data-scout").has("collect-finance-evidence"));
  assert.ok(workspaceSteps.get("quant-strategist").has("analyze-finance-instrument"));
  assert.ok(workspaceSteps.get("commander").has("synthesize-finance-report"));
  assert.ok(workspaceSteps.get("commander").has("publish-finance-report"));
  assert.ok(workspaceSteps.get("risk-auditor").has("audit-finance-evidence"));
  assert.ok(workspaceSteps.get("risk-auditor").has("audit-finance-quantitative-output"));
  assert.ok(workspaceSteps.get("risk-auditor").has("audit-finance-report"));
  assert.ok(workspaceSteps.get("ux-intelligence").has("review-finance-report-ux"),
    "UX Intelligence must persist a task-local artifact for the exact Commander draft it reviews.");

  const invocationFor = (stepId, agentId) => beforeReload.invocations.find((item) =>
    item.stepId === stepId
      && item.agentId === agentId
      && item.executionRunId === beforeReload.executionRunId);
  const requiredInvocations = [
    ["collect-finance-evidence", "data-scout", "entity-core-finance-news"],
    ["audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit"],
    ["analyze-finance-instrument", "quant-strategist", "entity-core-finance-news-quant"],
    ["audit-finance-quantitative-output", "risk-auditor", "entity-core-finance-news-risk-audit"],
    ["synthesize-finance-report", "commander", "entity-core-finance-news-synthesis"],
    ["review-finance-report-ux", "ux-intelligence", "entity-core-finance-news-ux-review"],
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
  assert.ok(commanderRisk?.reviewChecks?.some((item) =>
    item.checkId === "ux_review_bound_to_exact_report" && item.status === "passed"),
  "Risk Auditor must verify that UX Intelligence reviewed the exact Commander report before publication.");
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
  assert.equal(afterReload.sourcePageExcerpt, pageExcerpt);
  assert.equal(afterReload.sourcePageHash, expectedPageHash);
  assert.equal(afterReload.candidateReview?.candidate?.candidateId, beforeReload.candidateReview.candidate.candidateId);
  assert.equal(afterReload.candidateReview?.candidate?.sourcePageHash, expectedPageHash);
  assert.equal(afterReload.sensitivity?.resultHash, beforeReload.sensitivity.resultHash);
  assert.equal(afterReload.riskReview?.verificationStatus, "passed");
  assert.deepEqual(afterReload.agentWorkspaces, beforeReload.agentWorkspaces,
    "Each employee's task/trace-scoped workspace artifacts must survive a fresh browser page and Worker initialization.");
  assert.equal(afterReload.verifications.find((item) => item.verificationId === quantRisk.verificationId)?.reviewOutputHash,
    quantRisk.reviewOutputHash);
  assert.deepEqual(calls, callCountsBeforeReload,
    "Reload must reconstruct the completed task without repeating public search or page retrieval.");
  assert.deepEqual(pageErrors, [], "The browser must not emit uncaught application errors.");

  console.log("PASS: Entity Core Data Scout → source Risk → candidate-derived Quant sensitivity → quantitative Risk → Commander → report Risk → publish, including exact invocation receipts, private task-workspace artifacts for all participating employees and IndexedDB page-reload recovery.");
  if (mode === "resume") process.send?.({
    type: "recovery-complete",
    payload: {
      taskId: beforeReload.taskId,
      traceId: beforeReload.traceId,
      oldExecutionRunId: interruptedBeforeResume?.executionRunId,
      newExecutionRunId: beforeReload.executionRunId,
      resumeAttempts: beforeReload.resumeAttempts,
      calls,
    },
  });
} finally {
  await context.close();
}

}

const scriptPath = fileURLToPath(import.meta.url);

function processTree(rootPid) {
  const raw = execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" });
  const children = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (!match) continue;
    const pid = Number(match[1]);
    const ppid = Number(match[2]);
    const entry = { pid, command: match[3] };
    const list = children.get(ppid) ?? [];
    list.push(entry);
    children.set(ppid, list);
  }
  const result = [];
  const visit = (pid) => {
    for (const child of children.get(pid) ?? []) {
      visit(child.pid);
      result.push(child);
    }
  };
  visit(rootPid);
  return result;
}

function startWorker(mode, profileDir, expectedTask = null) {
  return spawn(process.execPath, [scriptPath, "--worker", mode], {
    env: {
      ...process.env,
      DARKFINMO_RECOVERY_PROFILE: profileDir,
      ...(expectedTask ? {
        DARKFINMO_EXPECTED_TASK_ID: expectedTask.taskId,
        DARKFINMO_EXPECTED_TRACE_ID: expectedTask.traceId,
        DARKFINMO_EXPECTED_RUN_ID: expectedTask.executionRunId,
        DARKFINMO_EXPECTED_WORKSPACE_ARTIFACT_ID: expectedTask.workspaceArtifactId,
        DARKFINMO_EXPECTED_WORKSPACE_ARTIFACT_CONTENT: expectedTask.workspaceArtifactContent,
      } : {}),
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
}

function waitForWorkerMessage(child, expectedType, timeoutMs = 90_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for worker message: " + expectedType));
    }, timeoutMs);
    const onMessage = (message) => {
      if (message?.type === "worker-error") {
        cleanup();
        reject(new Error("Recovery worker failed: " + message.error));
      } else if (message?.type === expectedType) {
        cleanup();
        resolve(message.payload);
      }
    };
    const onExit = (code, signal) => {
      cleanup();
      reject(new Error("Worker exited before " + expectedType + " (code=" + code + ", signal=" + signal + ")."));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };
    child.on("message", onMessage);
    child.on("exit", onExit);
  });
}

function waitForWorkerExit(child, timeoutMs = 15_000) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Recovery worker did not exit after completing its acceptance run."));
    }, timeoutMs);
    const onExit = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("exit", onExit);
    };
    child.on("exit", onExit);
  });
}

async function killWorkerProcessTree(child) {
  assert.ok(Number.isInteger(child.pid), "The worker must have a process ID.");
  const descendants = processTree(child.pid);
  assert.ok(descendants.some((item) => /(?:chrome|chromium|headless_shell)/i.test(item.command)),
    "The prepare worker must own a real Chromium descendant before the test claims to perform an OS browser-process kill.");
  for (const item of descendants) {
    try { process.kill(item.pid, "SIGKILL"); } catch (error) {
      if (error?.code !== "ESRCH") throw error;
    }
  }
  try { process.kill(child.pid, "SIGKILL"); } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("SIGKILLed worker did not exit.")), 15_000);
    child.once("exit", (_code, signal) => {
      clearTimeout(timer);
      if (signal !== "SIGKILL") reject(new Error("Worker was not terminated by SIGKILL: " + signal));
      else resolve();
    });
  });
}

async function runParent() {
  const profileDir = mkdtempSync(path.join(tmpdir(), "darkfinmo-entity-core-process-recovery-"));
  let prepareWorker = null;
  let resumeWorker = null;
  try {
    prepareWorker = startWorker("prepare", profileDir);
    const prepared = await waitForWorkerMessage(prepareWorker, "checkpoint-ready");
    assert.equal(prepared.task.status, "running");
    assert.equal(prepared.task.publicSearchStatus, "completed");
    assert.ok(prepared.task.workspaceArtifactId);
    assert.equal(prepared.task.workspaceArtifactContent,
      "Synthetic recovery fixture persisted before SIGKILL; this note is not market evidence.");
    assert.equal(prepared.calls.publicSearch, 1);
    assert.equal(prepared.calls.instrumentSearch, 1);
    assert.equal(prepared.calls.pageRead, 1);

    await killWorkerProcessTree(prepareWorker);
    prepareWorker = null;

    resumeWorker = startWorker("resume", profileDir, prepared.task);
    const completed = await waitForWorkerMessage(resumeWorker, "recovery-complete", 120_000);
    await waitForWorkerExit(resumeWorker);
    resumeWorker = null;
    assert.equal(completed.taskId, prepared.task.taskId);
    assert.equal(completed.traceId, prepared.task.traceId);
    assert.notEqual(completed.newExecutionRunId, prepared.task.executionRunId);
    assert.equal(completed.oldExecutionRunId, prepared.task.executionRunId);
    assert.equal(completed.resumeAttempts, 1);
    assert.equal(completed.calls.publicSearch, 0);
    assert.equal(completed.calls.instrumentSearch, 1);
    assert.equal(completed.calls.pageRead, 1);
    console.log("PASS: Entity Core recovered the same task after Chromium and its Node worker were SIGKILLed, restored a pre-existing Data Scout private workspace artifact, created a new execution run, and reused the durable completed public-search checkpoint.");
  } finally {
    if (prepareWorker && prepareWorker.exitCode === null) await killWorkerProcessTree(prepareWorker).catch(() => undefined);
    if (resumeWorker && resumeWorker.exitCode === null) await killWorkerProcessTree(resumeWorker).catch(() => undefined);
    rmSync(profileDir, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--worker") {
  const mode = process.argv[3];
  const profileDir = process.env.DARKFINMO_RECOVERY_PROFILE;
  if (!profileDir) throw new Error("DARKFINMO_RECOVERY_PROFILE is required.");
  await runWorker(mode, profileDir);
} else {
  await runParent();
}
