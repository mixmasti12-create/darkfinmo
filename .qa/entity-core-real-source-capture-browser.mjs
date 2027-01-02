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

// This acceptance stubs only the browser Worker boundary for the separate
// owner-triggered Evolution review. It does not download or execute a model.
// The five-specialist finance mission below still captures the actual SEC page.
await page.addInitScript(() => {
  window.__darkfinmoEvolutionMockCalls = [];
  window.__darkfinmoSpecialistMockCalls = [];
  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: {
      requestAdapter: async () => ({ features: { has: () => false } }),
    },
  });

  // Record actual profile-lock request origins without changing Web Locks
  // ordering or ownership. This lets a failed owner-review test identify the
  // operation that still owns the single-profile execution lane.
  window.__darkfinmoProfileLockObservations = [];
  const nativeLockRequest = navigator.locks.request.bind(navigator.locks);
  Object.defineProperty(navigator.locks, "request", {
    configurable: true,
    value(name, optionsOrCallback, callbackMaybe) {
      const options = typeof optionsOrCallback === "function" ? undefined : optionsOrCallback;
      const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : callbackMaybe;
      const observation = {
        name: String(name),
        mode: options?.mode ?? "exclusive",
        ifAvailable: options?.ifAvailable ?? null,
        requestedAt: Date.now(),
        acquiredAt: null,
        releasedAt: null,
        granted: null,
        stack: (new Error("Web Lock request origin")).stack?.split(/\r?\n/).slice(2, 14).join(" | ") ?? "",
      };
      window.__darkfinmoProfileLockObservations.push(observation);
      const observedCallback = async (lock) => {
        observation.acquiredAt = Date.now();
        observation.granted = Boolean(lock);
        try {
          return await callback(lock);
        } finally {
          observation.releasedAt = Date.now();
        }
      };
      return options === undefined
        ? nativeLockRequest(name, observedCallback)
        : nativeLockRequest(name, options, observedCallback);
    },
  });

  class SyntheticEvolutionWorker extends EventTarget {
    constructor() {
      super();
      this.closed = false;
      this.streams = new Map();
    }

    postMessage(message) {
      const respond = (content) => {
        if (this.closed) return;
        this.dispatchEvent(new MessageEvent("message", {
          data: { kind: "return", uuid: message?.uuid, content },
        }));
      };

      window.setTimeout(() => {
        if (message?.type === "darkfinmo-browser-model-load") {
          respond(null);
          return;
        }
        if (message?.kind === "chatCompletionStreamInit") {
          const streamId = message.content?.streamId;
          const messages = message.content?.request?.messages ?? [];
          const system = messages.find((item) => item.role === "system")?.content ?? "";
          if (typeof streamId !== "string"
            || !system.includes("You are DarkFinMo Entity Core, one general-purpose assistant for this user's work.")) {
            respond("Unexpected streaming model request in the synthetic browser fixture.");
            return;
          }
          this.streams.set(streamId, {
            chunk: {
              choices: [{
                delta: {
                  content: JSON.stringify({
                    answer: "Synthetic browser acceptance only: the two retrieved test records describe separate hypothetical public-policy leads. Their contents and publisher identities remain unverified. This fixture cannot establish tax eligibility, effective dates, legal interpretation or any real-world policy conclusion.",
                    needs: [],
                    followUpQuestion: "",
                  }),
                },
              }],
              usage: { prompt_tokens: 24, completion_tokens: 48 },
            },
          });
          window.__darkfinmoSpecialistMockCalls.push("public-research-synthesis");
          respond(null);
          return;
        }
        if (message?.kind === "completionStreamNextChunk") {
          const streamId = message.content?.streamId;
          const stream = typeof streamId === "string" ? this.streams.get(streamId) : null;
          if (stream?.chunk) {
            const chunk = stream.chunk;
            stream.chunk = null;
            respond(chunk);
          } else {
            if (typeof streamId === "string") this.streams.delete(streamId);
            // The pinned worker client treats a non-object response as EOF.
            respond(undefined);
          }
          return;
        }
        if (message?.kind === "completionStreamReturn") {
          const streamId = message.content?.streamId;
          if (typeof streamId === "string") this.streams.delete(streamId);
          respond(null);
          return;
        }
        if (message?.kind === "chatCompletionNonStreaming") {
          const messages = message.content?.request?.messages ?? [];
          const system = messages.find((item) => item.role === "system")?.content ?? "";
          let role;
          let payload;
          if (system.includes("You are DarkFinMo Entity Core, one general-purpose assistant for this user's work.")) {
            role = "public-research-synthesis";
            payload = {
              answer: "Synthetic browser acceptance only: the two retrieved test records describe separate hypothetical public-policy leads. Their contents and publisher identities remain unverified. This fixture cannot establish tax eligibility, effective dates, legal interpretation or any real-world policy conclusion.",
              needs: [],
              followUpQuestion: "",
            };
            window.__darkfinmoSpecialistMockCalls.push(role);
          } else if (system.includes("You are Commander conducting")) {
            role = "commander";
            payload = {
              summary: "The completed Finance & News task retained the captured source and its review checkpoints.",
              diagnosticThemes: ["Source-verification caveats remain explicit in the saved report."],
            };
          } else if (system.includes("You are Evolution Agent")) {
            role = "evolution-agent";
            payload = {
              summary: "The published report keeps its source-verification limitations visible, and the UX review is persisted separately.",
              recommendations: [{
                title: "Keep verification gaps prominent in owner review",
                observation: "The report retains explicit source-verification caveats and a separate UX review checkpoint.",
                recommendation: "Keep a concise source-verification gap note adjacent to the owner-facing report review.",
                targetAgentId: "ux-intelligence",
                expectedEffect: "Reduce owner-review ambiguity about source-verification gaps.",
                successMetric: "Count owner-review clarification requests about source verification before and after.",
                riskNote: "An added caveat could clutter the report and obscure its key findings.",
                testPlan: "Replay the bounded signed-in owner-review browser fixture against the report.",
                rollbackPlan: "Remove the added gap note and restore the previous report-review presentation.",
                resourceImpact: "Local text-only output; no external service or recurring compute cost.",
                sourceReferences: [
                  { type: "checkpoint", id: "finance-report-ux-review" },
                  { type: "checkpoint", id: "finance-report-published" },
                ],
              }],
            };
          } else if (system.includes("You are Risk Auditor separately assessing")) {
            role = "risk-auditor";
            payload = {
              passed: true,
              explanation: "This narrow presentation recommendation is grounded in the exact UX review and published-report checkpoints.",
              objections: [],
            };
          } else {
            role = "unexpected";
            payload = { error: "Unexpected model role in Evolution acceptance." };
          }
          window.__darkfinmoEvolutionMockCalls.push(role);
          respond({
            choices: [{ message: { content: JSON.stringify(payload) } }],
            usage: { prompt_tokens: 24, completion_tokens: 18 },
          });
          return;
        }
        if (message?.kind === "unload") {
          this.streams.clear();
          respond(null);
        }
      }, 0);
    }

    terminate() {
      this.closed = true;
    }
  }

  Object.defineProperty(window, "Worker", {
    configurable: true,
    writable: true,
    value: SyntheticEvolutionWorker,
  });
});
const pageErrors = [];
const authRequests = [];
const ownerAccountId = "11111111-1111-4111-8111-111111111111";
const ownerFixtureTime = "2026-12-13T10:00:00.000Z";
const calls = { publicSearch: 0, instrumentSearch: 0, actualPageReader: [] };
const specialistMissionCalls = { search: 0, pages: 0, queries: [] };
const emptyResultsMissionCalls = { search: 0, queries: [] };
const cancellationMissionCalls = { search: 0, pages: 0, queries: [] };
let cancellationSearchAbortExpected = false;
let cancellationSearchStartedResolve = () => {};
const cancellationSearchStarted = new Promise((resolve) => {
  cancellationSearchStartedResolve = resolve;
});
let cancellationSearchReleaseResolve = () => {};
const cancellationSearchRelease = new Promise((resolve) => {
  cancellationSearchReleaseResolve = resolve;
});
const switchedAccountId = "22222222-2222-4222-8222-222222222222";
let activeAuthAccountId = ownerAccountId;
const accountSwitchMissionCalls = { search: 0, pages: 0, queries: [] };
let accountSwitchSearchStartedResolve = () => {};
const accountSwitchSearchStarted = new Promise((resolve) => {
  accountSwitchSearchStartedResolve = resolve;
});
let accountSwitchSearchReleaseResolve = () => {};
const accountSwitchSearchRelease = new Promise((resolve) => {
  accountSwitchSearchReleaseResolve = resolve;
});
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error" && pageErrors.length < 20) {
    pageErrors.push("console: " + message.text().slice(0, 300));
  }
});
page.on("requestfailed", (request) => {
  const failedUrl = new URL(request.url());
  let failedQuery = failedUrl.searchParams.get("q") ?? "";
  if (request.method() === "POST") {
    try { failedQuery = request.postDataJSON()?.query ?? ""; } catch { failedQuery = ""; }
  }
  const expectedOwnerCancellationAbort = cancellationSearchAbortExpected
    && failedUrl.pathname === "/api/v1/research/search"
    && /offshore wind permitting policy/i.test(failedQuery);
  if (expectedOwnerCancellationAbort) return;
  if (pageErrors.length < 20) {
    pageErrors.push("requestfailed: " + failedUrl.pathname + " · "
      + (request.failure()?.errorText ?? "unknown"));
  }
});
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
      // The Commander task is the root; Data Scout and Risk Auditor now own
      // separate direct children, so never select a child as the mission root.
      const task = [...tasks].reverse().find((item) =>
        item.domain === "finance-news"
        && item.capabilityId === "finance-news.direct-research"
        && !item.parentTaskId);
      if (!task) return {
        task: null,
        recentTasks: tasks.slice(-5).map((item) => ({
          taskId: item.taskId,
          parentTaskId: item.parentTaskId ?? null,
          domain: item.domain,
          capabilityId: item.capabilityId,
          query: item.query,
          status: item.status,
        })),
      };
      const children = tasks.filter((item) => item.parentTaskId === task.taskId);
      const childAgentId = (item) => item?.executionPlan?.steps?.length === 1
        ? item.executionPlan.steps[0].agentId : null;
      const dataScoutTask = children.find((item) => childAgentId(item) === "data-scout") ?? null;
      const riskAuditorTask = children.find((item) => childAgentId(item) === "risk-auditor") ?? null;
      const parentCheckpoints = task.capabilityCheckpoints ?? [];
      const scoutCheckpoints = dataScoutTask?.capabilityCheckpoints ?? [];
      const riskCheckpoints = riskAuditorTask?.capabilityCheckpoints ?? [];
      const checkpoint = (rows, stageId) => rows.find((item) => item.stageId === stageId) ?? null;
      const parentCheckpoint = (stageId) => checkpoint(parentCheckpoints, stageId);
      const scoutCheckpoint = (stageId) => checkpoint(scoutCheckpoints, stageId);
      const riskCheckpoint = (stageId) => checkpoint(riskCheckpoints, stageId);
      const publicSearchCheckpoint = scoutCheckpoint("public-search");
      const dataScoutOutputCheckpoint = scoutCheckpoint("data-scout-agent-output");
      const instrumentCheckpoint = scoutCheckpoint("instrument-research");
      const sourceRiskCheckpoint = riskCheckpoint("risk-review");
      const evidenceCheckpoint = riskCheckpoint("evidence-ledger");
      const sensitivityCheckpoint = parentCheckpoint("quantitative-sensitivity");
      const quantRiskCheckpoint = parentCheckpoint("quantitative-integrity-review");
      const financeReportUxCheckpoint = parentCheckpoint("finance-report-ux-review");
      const commanderReportRiskCheckpoint = parentCheckpoint("commander-report-risk-review");
      const financeReportPublishedCheckpoint = parentCheckpoint("finance-report-published");
      const sourceOutput = instrumentCheckpoint?.output ?? dataScoutOutputCheckpoint?.output ?? null;
      const sources = Array.isArray(sourceOutput?.sources) ? sourceOutput.sources : [];
      const taskRows = [task, dataScoutTask, riskAuditorTask].filter(Boolean);
      const taskIds = new Set(taskRows.map((item) => item.taskId));
      const allCheckpoints = taskRows.flatMap((item) => item.capabilityCheckpoints ?? []);
      const memoryIds = [...new Set([
        ...taskRows.flatMap((item) => item.evidenceMemoryIds ?? []),
        ...allCheckpoints.flatMap((item) => item.evidenceMemoryIds ?? []),
      ])];
      const memories = (state?.memories ?? []).filter((item) => memoryIds.includes(item.id));
      const verifications = (state?.executionVerifications ?? [])
        .filter((item) => taskIds.has(item.taskId));
      const invocations = (state?.executionToolInvocations ?? [])
        .filter((item) => taskIds.has(item.taskId))
        .sort((left, right) => Date.parse(left.startedAtUtc) - Date.parse(right.startedAtUtc));
      const traceEvents = (state?.taskTrace ?? [])
        .filter((event) => taskIds.has(event.taskId));
      const childSummary = (child) => child ? ({
        taskId: child.taskId,
        parentTaskId: child.parentTaskId ?? null,
        traceId: child.traceId,
        executionRunId: child.executionRunId,
        status: child.status,
        agentId: childAgentId(child),
        capabilityId: child.capabilityId,
        evidenceMemoryIds: child.evidenceMemoryIds ?? [],
      }) : null;
      return {
        task: {
          taskId: task.taskId,
          traceId: task.traceId,
          executionRunId: task.executionRunId,
          status: task.status,
          domain: task.domain,
          capabilityId: task.capabilityId,
          canonicalAccountId: task.canonicalAccountId ?? null,
          executionSessionId: task.executionSessionId ?? null,
          query: task.query,
          summary: task.summary,
          evidenceMemoryIds: task.evidenceMemoryIds ?? [],
        },
        dataScoutChild: childSummary(dataScoutTask),
        riskAuditorChild: childSummary(riskAuditorTask),
        children: children.map(childSummary),
        checkpoints: parentCheckpoints.map((item) => ({
          stageId: item.stageId,
          status: item.status,
          agentId: item.agentId,
          executorId: item.executorId,
          evidenceMemoryIds: item.evidenceMemoryIds ?? [],
        })),
        dataScoutCheckpoints: scoutCheckpoints.map((item) => ({
          stageId: item.stageId,
          status: item.status,
          agentId: item.agentId,
          executorId: item.executorId,
          evidenceMemoryIds: item.evidenceMemoryIds ?? [],
        })),
        riskAuditorCheckpoints: riskCheckpoints.map((item) => ({
          stageId: item.stageId,
          status: item.status,
          agentId: item.agentId,
          executorId: item.executorId,
          evidenceMemoryIds: item.evidenceMemoryIds ?? [],
        })),
        financeReportUxReview: financeReportUxCheckpoint?.output?.financeReportUxReview ?? null,
        financeReportUxCheckpoint: financeReportUxCheckpoint ? {
          stageId: financeReportUxCheckpoint.stageId,
          status: financeReportUxCheckpoint.status,
          agentId: financeReportUxCheckpoint.agentId,
          executorId: financeReportUxCheckpoint.executorId,
          evidenceMemoryIds: financeReportUxCheckpoint.evidenceMemoryIds ?? [],
        } : null,
        commanderReportRiskCheckpoint: commanderReportRiskCheckpoint ? {
          stageId: commanderReportRiskCheckpoint.stageId,
          status: commanderReportRiskCheckpoint.status,
          agentId: commanderReportRiskCheckpoint.agentId,
          executorId: commanderReportRiskCheckpoint.executorId,
          evidenceMemoryIds: commanderReportRiskCheckpoint.evidenceMemoryIds ?? [],
        } : null,
        financeReportPublishedCheckpoint: financeReportPublishedCheckpoint ? {
          stageId: financeReportPublishedCheckpoint.stageId,
          status: financeReportPublishedCheckpoint.status,
          agentId: financeReportPublishedCheckpoint.agentId,
          executorId: financeReportPublishedCheckpoint.executorId,
          evidenceMemoryIds: financeReportPublishedCheckpoint.evidenceMemoryIds ?? [],
        } : null,
        publicSearchOutput: publicSearchCheckpoint?.output ?? null,
        publicSearchEvidenceMemoryIds: publicSearchCheckpoint?.evidenceMemoryIds ?? [],
        dataScoutOutput: dataScoutOutputCheckpoint?.output ?? null,
        quantitativeReviewMaterial: sourceOutput?.quantitativeReviewMaterial ?? dataScoutOutputCheckpoint?.output?.quantitativeReviewMaterial ?? null,
        quantitativeSensitivity: sensitivityCheckpoint?.output?.quantSourceSensitivity ?? null,
        quantitativeRiskReview: quantRiskCheckpoint?.output?.quantitativeReview ?? null,
        sources: sources.map((source) => ({
          title: source.title,
          url: source.url,
          entityContextHint: source.entityContextHint ?? null,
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
        quantSourceCandidateReview: sourceRiskCheckpoint?.output?.quantSourceCandidateReview ?? null,
        sourceRiskEvidenceMemoryIds: sourceRiskCheckpoint?.evidenceMemoryIds ?? [],
        evidenceCheckpoint: evidenceCheckpoint?.output ?? null,
        evidenceLedgerMemoryIds: evidenceCheckpoint?.evidenceMemoryIds ?? [],
        memoryIds,
        memories,
        verifications,
        invocations,
        evolutionArtifacts: (state?.agentWorkspaces ?? [])
          .filter((workspace) => taskIds.has(workspace.taskId)
            && workspace.agentId === "evolution-agent")
          .flatMap((workspace) => workspace.artifacts ?? [])
          .filter((artifact) => artifact.stepId === "evolution-review")
          .map((artifact) => ({
            title: artifact.title,
            stepId: artifact.stepId,
            content: artifact.content,
            evidenceRefs: artifact.evidenceRefs ?? [],
          })),
        traceEvents: traceEvents.map((event) => ({
          taskId: event.taskId,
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

async function readSpecialistMission(queryFragment = "renewable hydrogen tax policy") {
  return page.evaluate(async (targetQueryFragment) => {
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
        item.capabilityId === "general.public-web-research"
        && !item.parentTaskId
        && typeof item.query === "string"
        && item.query.toLowerCase().includes(targetQueryFragment.toLowerCase()));
      if (!task) {
        return {
          task: null,
          recentTasks: tasks.slice(-6).map((item) => ({
            taskId: item.taskId,
            parentTaskId: item.parentTaskId ?? null,
            capabilityId: item.capabilityId,
            query: item.query,
            status: item.status,
          })),
        };
      }
      const records = (state?.taskScopedSpecialists ?? []).filter((record) =>
        record?.specialist?.taskBinding?.taskId === task.taskId);
      const specialistIds = new Set(records.map((record) => record.specialist.specialistId));
      return {
        task: {
          taskId: task.taskId,
          traceId: task.traceId,
          executionRunId: task.executionRunId,
          status: task.status,
          summary: task.summary ?? null,
          failureReason: task.failureReason ?? task.error ?? null,
          capabilityId: task.capabilityId,
          canonicalAccountId: task.canonicalAccountId ?? null,
          executionSessionId: task.executionSessionId ?? null,
          query: task.query,
          capabilityCheckpoints: (task.capabilityCheckpoints ?? []).map((checkpoint) => ({
            stageId: checkpoint.stageId,
            status: checkpoint.status,
            executorId: checkpoint.executorId,
            summary: checkpoint.summary,
            attempt: checkpoint.attempt,
          })),
          executionPlanSteps: (task.executionPlan?.steps ?? []).map((step) => ({
            stepId: step.stepId,
            agentId: step.agentId,
            executorId: step.executorId,
            dependsOn: step.dependsOn ?? [],
          })),
        },
        specialists: records.map((record) => ({
          specialistId: record.specialist.specialistId,
          templateId: record.specialist.templateId,
          taskBinding: record.specialist.taskBinding,
          retired: record.retired,
          retirementReason: record.retirementReason ?? null,
          bindingStatus: record.binding?.status ?? null,
          toolReceipts: (record.toolReceipts ?? []).map((receipt) => ({
            status: receipt.status,
            toolContractId: receipt.toolContractId,
            invocationCount: receipt.invocationCount,
          })),
          reservations: (record.reservations ?? []).map((reservation) => ({
            status: reservation.status,
            toolContractId: reservation.toolContractId,
            invocationCount: reservation.invocationCount,
          })),
          riskReviews: (record.riskReviews ?? []).map((review) => ({
            status: review.status,
            reviewerAgentId: review.reviewerAgentId,
            reviewType: review.reviewType,
            toolInvocationReceiptIds: review.toolInvocationReceiptIds ?? [],
          })),
        })),
        privateMemoryCount: (state?.taskScopedSpecialistMemory ?? [])
          .filter((item) => specialistIds.has(item.specialistId)).length,
        privateWorkspaceCount: (state?.taskScopedSpecialistWorkspaces ?? [])
          .filter((item) => specialistIds.has(item.specialistId)).length,
        traceEvents: (state?.taskTrace ?? [])
          .filter((event) => event.taskId === task.taskId)
          .map((event) => ({
            eventType: event.orchestrationEventType,
            agentId: event.agentId,
            stepId: event.stepId,
            toolId: event.toolId,
          })),
        executionInvocations: (state?.executionToolInvocations ?? [])
          .filter((item) => item.taskId === task.taskId)
          .map((item) => ({
            stepId: item.stepId,
            agentId: item.agentId,
            toolId: item.toolId,
            status: item.status,
            resultDisposition: item.resultDisposition,
          })),
        riskVerifications: (state?.executionVerifications ?? [])
          .filter((item) => item.taskId === task.taskId)
          .map((item) => ({
            reviewedStepId: item.reviewedStepId,
            reviewerStepId: item.reviewerStepId,
            verificationStatus: item.verificationStatus,
            reviewScope: item.reviewScope,
          })),
      };
    } finally {
      db.close();
    }
  }, queryFragment);
}

try {
  await page.route("**/api/v1/research/search", async (route) => {
    const searchRequest = route.request();
    const searchBody = searchRequest.method() === "POST" ? searchRequest.postDataJSON() : null;
    const searchQuery = typeof searchBody?.query === "string"
      ? searchBody.query
      : new URL(searchRequest.url()).searchParams.get("q") ?? "";
    if (/source-free public test evidence/i.test(searchQuery)) {
      emptyResultsMissionCalls.search += 1;
      emptyResultsMissionCalls.queries.push(searchQuery);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          retrievedAt: new Date().toISOString(),
          results: [],
          warning: "Synthetic empty-result fixture: no public source adapter returned a usable lead.",
        }),
      });
      return;
    }
    if (/offshore wind permitting policy/i.test(searchQuery)) {
      cancellationMissionCalls.search += 1;
      cancellationMissionCalls.queries.push(searchQuery);
      const supplemental = /official reports primary sources/i.test(searchQuery);
      if (supplemental) {
        cancellationSearchStartedResolve(searchQuery);
        await cancellationSearchRelease;
        try { await route.abort("aborted"); } catch {}
        return;
      }
      const retrievedAt = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          retrievedAt,
          results: [{
            title: "Synthetic coastal permitting register",
            url: "https://research.example.test/wind/offshore-permitting-register",
            snippet: "Synthetic browser fixture describing a hypothetical public coastal permitting register.",
            publishedAt: "2026-12-10T10:00:00.000Z",
          }],
        }),
      });
      return;
    }
    if (/owner context switching policy/i.test(searchQuery)) {
      accountSwitchMissionCalls.search += 1;
      accountSwitchMissionCalls.queries.push(searchQuery);
      const supplemental = /official reports primary sources/i.test(searchQuery);
      if (supplemental) {
        accountSwitchSearchStartedResolve(searchQuery);
        await accountSwitchSearchRelease;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            retrievedAt: new Date().toISOString(),
            results: [{
              title: "Synthetic account-switch governance register",
              url: "https://research.example.test/account-switch/supplemental-governance-register",
              snippet: "Synthetic fixture describing an example public governance register.",
              publishedAt: "2026-12-11T10:00:00.000Z",
            }],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          retrievedAt: new Date().toISOString(),
          results: [{
            title: "Synthetic account-switch policy register",
            url: "https://research.example.test/account-switch/policy-register",
            snippet: "Synthetic fixture describing an example public account-switch policy register.",
            publishedAt: "2026-12-10T10:00:00.000Z",
          }],
        }),
      });
      return;
    }
    if (/renewable hydrogen tax policy/i.test(searchQuery)) {
      specialistMissionCalls.search += 1;
      specialistMissionCalls.queries.push(searchQuery);
      const supplemental = specialistMissionCalls.search > 1;
      const retrievedAt = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          retrievedAt,
          results: [supplemental ? {
            title: "Synthetic public finance tax-incentive notice",
            url: "https://research.example.test/supplemental/tax-incentive-notice",
            snippet: "Synthetic browser fixture describing a separate public tax-incentive notice.",
            publishedAt: "2026-12-11T10:00:00.000Z",
          } : {
            title: "Synthetic energy ministry hydrogen policy register",
            url: "https://research.example.test/baseline/hydrogen-policy-register",
            snippet: "Synthetic browser fixture describing a public energy-policy register.",
            publishedAt: "2026-12-10T10:00:00.000Z",
          }],
        }),
      });
      return;
    }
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

  await page.route("**/api/v1/research/page", async (route) => {
    let requestedUrl = "";
    try {
      const body = route.request().postDataJSON();
      requestedUrl = body && typeof body.url === "string" ? body.url : "";
    } catch {}
    if (!requestedUrl.includes("research.example.test")) {
      await route.continue();
      return;
    }
    const cancellationMission = requestedUrl.includes("/wind/");
    const accountSwitchMission = requestedUrl.includes("/account-switch/");
    if (cancellationMission) cancellationMissionCalls.pages += 1;
    else if (accountSwitchMission) accountSwitchMissionCalls.pages += 1;
    else specialistMissionCalls.pages += 1;
    const supplemental = requestedUrl.includes("/supplemental/");
    const retrievedAt = new Date().toISOString();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        title: cancellationMission
          ? "Synthetic coastal permitting register"
          : accountSwitchMission
            ? "Synthetic account-switch policy register"
            : supplemental
              ? "Synthetic public finance tax-incentive notice"
              : "Synthetic energy ministry hydrogen policy register",
        publishedAt: cancellationMission || accountSwitchMission ? "2026-12-10T10:00:00.000Z"
          : supplemental ? "2026-12-11T10:00:00.000Z" : "2026-12-10T10:00:00.000Z",
        retrievedAt,
        text: cancellationMission
          ? "Synthetic acceptance content only. This hypothetical coastal permitting register describes a public permitting process. It is not a real regulator publication or legal requirement."
          : accountSwitchMission
            ? "Synthetic acceptance content only. This hypothetical account-switch policy register is a browser fixture and makes no real institutional or legal claim."
            : supplemental
              ? "Synthetic acceptance content only. The public finance notice describes a hypothetical tax-incentive scope and its stated effective period. This text is not a real legal instrument or policy claim."
              : "Synthetic acceptance content only. The energy ministry register describes a hypothetical renewable hydrogen programme and its stated document date. This text is not a real government publication or policy claim.",
      }),
    });
  });

  // Owner-triggered Evolution requires an authenticated account context.
  // Use the same synthetic Neon session shape as the signed-in owner-review
  // browser acceptance rather than exercising the guest path.
  await page.route("https://auth.fixture.test/**", async (route) => {
    const request = route.request();
    authRequests.push({ method: request.method(), url: request.url() });
    const requestUrl = new URL(request.url());
    const corsHeaders = {
      "access-control-allow-origin": new URL(baseUrl).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization,content-type,x-requested-with",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "content-type": "application/json",
    };
    const reply = async (body, status = 200) => route.fulfill({
      status,
      headers: corsHeaders,
      body: JSON.stringify(body),
    });
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders, body: "" });
      return;
    }
    if (requestUrl.pathname.endsWith("/sign-out") && request.method() === "POST") {
      activeAuthAccountId = null;
      await reply({ success: true });
      return;
    }
    if (requestUrl.pathname.endsWith("/sign-in/email") && request.method() === "POST") {
      const credentials = request.postDataJSON();
      if (credentials?.email === "workforce-switch@example.test"
        && credentials?.password === "Workforce-Switch-123!") {
        activeAuthAccountId = switchedAccountId;
      } else if (credentials?.email === "workforce-owner@example.test"
        && credentials?.password === "Workforce-Owner-123!") {
        activeAuthAccountId = ownerAccountId;
      } else {
        activeAuthAccountId = null;
        await reply({ message: "Invalid email or password", code: "INVALID_EMAIL_OR_PASSWORD" }, 401);
        return;
      }
      const switched = activeAuthAccountId === switchedAccountId;
      await reply({
        token: "synthetic-session-token-" + activeAuthAccountId,
        user: {
          id: activeAuthAccountId,
          name: switched ? "Workforce Switch" : "Workforce Owner",
          email: switched ? "workforce-switch@example.test" : "workforce-owner@example.test",
          emailVerified: true,
          createdAt: ownerFixtureTime,
          updatedAt: ownerFixtureTime,
        },
      });
      return;
    }
    if (requestUrl.pathname.endsWith("/get-session") || activeAuthAccountId) {
      if (!activeAuthAccountId) {
        await reply(null);
        return;
      }
      const switched = activeAuthAccountId === switchedAccountId;
      await reply({
        session: {
          id: "session-" + activeAuthAccountId,
          token: "synthetic-session-token-" + activeAuthAccountId,
          userId: activeAuthAccountId,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: ownerFixtureTime,
          updatedAt: ownerFixtureTime,
        },
        user: {
          id: activeAuthAccountId,
          name: switched ? "Workforce Switch" : "Workforce Owner",
          email: switched ? "workforce-switch@example.test" : "workforce-owner@example.test",
          emailVerified: true,
          createdAt: ownerFixtureTime,
          updatedAt: ownerFixtureTime,
        },
      });
      return;
    }
    await reply({ message: "No active synthetic session", code: "UNAUTHORIZED" }, 401);
  });
  await page.route("https://data.fixture.test/**", async (route) => {
    const corsHeaders = {
      "access-control-allow-origin": new URL(baseUrl).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization,content-type,prefer,accept-profile,content-profile",
      "access-control-allow-methods": "GET,POST,OPTIONS,PATCH,DELETE",
      "content-type": "application/json",
      "content-range": "0-0/1",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders, body: "" });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: corsHeaders,
      body: JSON.stringify(activeAuthAccountId ? [{
        user_id: activeAuthAccountId,
        display_name: activeAuthAccountId === switchedAccountId ? "Workforce Switch" : "Workforce Owner",
      }] : []),
    });
  });

  await page.route("**/api/v1/intelligence/search", async (route) => {
    const searchBody = route.request().method() === "POST" ? route.request().postDataJSON() : null;
    const searchQuery = typeof searchBody?.query === "string"
      ? searchBody.query
      : new URL(route.request().url()).searchParams.get("q") || "";
    assert.match(searchQuery, /AAPL|Apple/i);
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
  await page.waitForFunction(() =>
    document.querySelector("#accountButton")?.textContent?.includes("Account · Workforce Owner") ?? false,
    { timeout: 20_000 },
  );
  assert.ok(authRequests.some((item) => item.url.includes("get-session")),
    "The qualification must use the application's signed-session lookup.");
  assert.match(await page.locator(".entity-chat-model").innerText(), /No model loaded/i,
    "The test must not download a model, call a paid model provider, or use cloud fallback.");

  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(query);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  // Poll the authoritative IndexedDB task record rather than depending on
  // the optional visible trace panel, which can be absent after the report
  // replaces the active progress view.
  const deadline = Date.now() + 90_000;
  let result = await readFinanceTask();
  while (!result?.task || ["created", "running"].includes(result.task.status)) {
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(300);
    result = await readFinanceTask();
  }
  if (!result?.task || result.task.status !== "completed") {
    throw new Error("Real-source Finance & News task did not complete. Bounded diagnostics: "
      + JSON.stringify({
        calls,
        pageErrors,
        task: result?.task ?? null,
        recentTasks: result?.recentTasks ?? [],
        checkpoints: result?.checkpoints ?? [],
        bodyText: (await page.locator("body").innerText().catch(() => "")).slice(-1_000),
      }));
  }

  assert.ok(result.traceEvents.length > 0, "The completed Finance & News task must retain task-linked trace records in IndexedDB.");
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
  assert.equal(result.children.length, 2,
    "Commander must persist exactly two direct specialist children for the Finance & News source mission.");
  const dataScoutChild = result.dataScoutChild;
  const riskAuditorChild = result.riskAuditorChild;
  assert.ok(dataScoutChild && riskAuditorChild,
    "The parent task must retain distinct Data Scout and Risk Auditor child-task records.");
  for (const child of [dataScoutChild, riskAuditorChild]) {
    assert.equal(child.parentTaskId, result.task.taskId);
    assert.equal(child.capabilityId, result.task.capabilityId);
    assert.equal(child.status, "completed");
    assert.ok(child.taskId && child.traceId && child.executionRunId);
  }
  assert.notEqual(dataScoutChild.taskId, riskAuditorChild.taskId);
  assert.notEqual(dataScoutChild.executionRunId, riskAuditorChild.executionRunId);
  const sourceCaptureCheckpoint = result.dataScoutCheckpoints.find((item) => item.stageId === "instrument-research");
  assert.equal(sourceCaptureCheckpoint?.status, "completed",
    "The Data Scout child must persist the bounded SEC page-capture manifest.");
  assert.equal(sourceCaptureCheckpoint?.agentId, "data-scout",
    "Data Scout must own the actual public-source capture stage.");
  assert.ok(Array.isArray(result.dataScoutOutput.sources));
  assert.equal(result.sources.length, 1);

  const secRelease = result.sources.find((source) => source.url === secReleaseUrl);
  assert.ok(secRelease, "The SEC Form 8-K exhibit must remain bound to the instrument research source manifest.");
  assert.equal(secRelease.pageStatus, "retrieved-unverified",
    "The SEC exhibit must be retrieved by the production server-side reader, not accepted as a search snippet.");
  assert.equal(secRelease.entityContextHint, "Apple Inc.",
    "The structured instrument-resolution entity hint must survive inside the captured source manifest.");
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

  const sourceRisk = result.verifications.find((item) =>
    item.taskId === riskAuditorChild.taskId
    && item.traceId === riskAuditorChild.traceId
    && item.executionRunId === riskAuditorChild.executionRunId
    && item.reviewScope === "source-provenance");
  assert.ok(sourceRisk, "A separate Risk Auditor source-provenance receipt must exist on the Risk child task.");
  assert.equal(sourceRisk.reviewedTaskId, dataScoutChild.taskId);
  assert.equal(sourceRisk.reviewedTraceId, dataScoutChild.traceId);
  assert.equal(sourceRisk.reviewedExecutionRunId, dataScoutChild.executionRunId);
  assert.equal(sourceRisk.verificationStatus, "passed");
  assert.equal(sourceRisk.reviewedAgentId, "data-scout");
  assert.equal(sourceRisk.reviewedStepId, "collect-finance-evidence");
  assert.equal(sourceRisk.reviewerAgentId, "risk-auditor");
  assert.equal(sourceRisk.reviewerStepId, "audit-finance-evidence");
  assert.equal(sourceRisk.claimsIndependentlyVerified, false);
  assert.match(sourceRisk.reviewedOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.match(sourceRisk.reviewOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);

  const dataScoutInvocation = result.invocations.find((item) =>
    item.taskId === dataScoutChild.taskId
    && item.traceId === dataScoutChild.traceId
    && item.executionRunId === dataScoutChild.executionRunId
    && item.agentId === "data-scout" && item.stepId === "collect-finance-evidence");
  const riskInvocation = result.invocations.find((item) =>
    item.taskId === riskAuditorChild.taskId
    && item.traceId === riskAuditorChild.traceId
    && item.executionRunId === riskAuditorChild.executionRunId
    && item.agentId === "risk-auditor" && item.stepId === "audit-finance-evidence");
  assert.ok(dataScoutInvocation && riskInvocation,
    "Data Scout and independent Risk Auditor must each have a persisted tool invocation.");
  assert.equal(dataScoutInvocation.status, "succeeded");
  assert.equal(riskInvocation.status, "succeeded");
  assert.equal(sourceRisk.reviewedToolInvocationId, dataScoutInvocation.invocationId);
  assert.equal(sourceRisk.reviewedToolOutputHash, dataScoutInvocation.outputHash);
  assert.equal(sourceRisk.reviewerToolInvocationId, riskInvocation.invocationId);
  assert.equal(sourceRisk.reviewerToolOutputHash, riskInvocation.outputHash);

  assert.ok(result.riskAuditorCheckpoints.some((item) =>
    item.stageId === "evidence-ledger" && item.status === "completed"),
  "Risk Auditor must persist its evidence-ledger checkpoint on its own child task.");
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

  // Extend the real-source acceptance through UX Intelligence, final Risk review
  // and Commander publication. Entity Core must persist the exact UX review
  // artifact as a typed task checkpoint, not merely retain its progress label.
  // These records must belong to the same task/run;
  // a detached UX note or a green report with no exact Risk receipt is rejected.
  assert.equal(result.financeReportUxCheckpoint?.stageId, "finance-report-ux-review");
  assert.equal(result.financeReportUxCheckpoint?.status, "completed");
  assert.equal(result.financeReportUxCheckpoint?.agentId, "ux-intelligence");
  assert.ok(result.financeReportUxCheckpoint.evidenceMemoryIds.length >= 1);
  assert.equal(result.commanderReportRiskCheckpoint?.stageId, "commander-report-risk-review");
  assert.equal(result.commanderReportRiskCheckpoint?.status, "completed");
  assert.equal(result.commanderReportRiskCheckpoint?.agentId, "risk-auditor");
  assert.equal(result.financeReportPublishedCheckpoint?.stageId, "finance-report-published");
  assert.equal(result.financeReportPublishedCheckpoint?.status, "completed");
  assert.equal(result.financeReportPublishedCheckpoint?.agentId, "commander");

  const financeReportUxReview = result.financeReportUxReview;
  assert.equal(financeReportUxReview?.reviewType, "finance-report-presentation-review.v1");
  assert.equal(financeReportUxReview?.verificationStatus, "passed");
  assert.match(financeReportUxReview?.reportSha256 ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(financeReportUxReview?.evidenceRefs, result.financeReportUxCheckpoint.evidenceMemoryIds);
  assert.ok(financeReportUxReview?.checks?.length >= 5);
  assert.ok(financeReportUxReview.checks.every((item) => item.status === "passed"));

  const financeInvocation = (agentId, stepId) => result.invocations.find((item) =>
    item.taskId === result.task.taskId
    && item.traceId === result.task.traceId
    && item.executionRunId === result.task.executionRunId
    && item.agentId === agentId && item.stepId === stepId);
  const commanderDraftInvocation = financeInvocation("commander", "synthesize-finance-report");
  const uxReviewInvocation = financeInvocation("ux-intelligence", "review-finance-report-ux");
  const reportRiskInvocation = financeInvocation("risk-auditor", "audit-finance-report");
  const reportPublishInvocation = financeInvocation("commander", "publish-finance-report");
  if (reportPublishInvocation && reportPublishInvocation.status !== "succeeded") {
    console.error("ENTITY_CORE_FINAL_PUBLICATION_DIAGNOSTICS " + JSON.stringify({
      task: result.task,
      checkpoints: result.checkpoints,
      finalCheckpoints: {
        ux: result.financeReportUxCheckpoint,
        reportRisk: result.commanderReportRiskCheckpoint,
        published: result.financeReportPublishedCheckpoint,
      },
      invocations: result.invocations.map((item) => ({
        agentId: item.agentId, stepId: item.stepId, toolId: item.toolId,
        status: item.status, resultDisposition: item.resultDisposition,
        invocationId: item.invocationId, error: item.error ?? null,
      })),
      verifications: result.verifications.map((item) => ({
        reviewerAgentId: item.reviewerAgentId, reviewedAgentId: item.reviewedAgentId,
        reviewedStepId: item.reviewedStepId, reviewScope: item.reviewScope,
        verificationStatus: item.verificationStatus, reviewSummary: item.reviewSummary,
      })),
      traceEvents: result.traceEvents,
      pageErrors,
    }));
  }
  for (const [name, invocation] of [
    ["Commander report draft", commanderDraftInvocation],
    ["UX Intelligence exact-report review", uxReviewInvocation],
    ["final Risk Auditor report review", reportRiskInvocation],
    ["Commander publication", reportPublishInvocation],
  ]) {
    assert.ok(invocation, name + " must have a persisted tool invocation.");
    assert.equal(invocation.status, "succeeded", name + " must have succeeded.");
    assert.equal(invocation.taskId, result.task.taskId);
    assert.equal(invocation.traceId, result.task.traceId);
    assert.equal(invocation.executionRunId, result.task.executionRunId);
    assert.match(invocation.outputHash ?? "", /^sha256:[a-f0-9]{64}$/);
  }

  const reportRisk = result.verifications.find((item) =>
    item.taskId === result.task.taskId
    && item.traceId === result.task.traceId
    && item.executionRunId === result.task.executionRunId
    && item.reviewScope === "commander-output-integrity"
    && item.reviewedAgentId === "commander"
    && item.reviewedStepId === "synthesize-finance-report"
    && item.reviewerAgentId === "risk-auditor"
    && item.reviewerStepId === "audit-finance-report"
    && item.verificationStatus === "passed");
  assert.ok(reportRisk, "Risk Auditor must independently verify the exact Commander report after UX review.");
  assert.equal(reportRisk.reviewedToolInvocationId, commanderDraftInvocation.invocationId);
  assert.equal(reportRisk.reviewedToolOutputHash, commanderDraftInvocation.outputHash);
  assert.equal(reportRisk.reviewerToolInvocationId, reportRiskInvocation.invocationId);
  assert.equal(reportRisk.reviewerToolOutputHash, reportRiskInvocation.outputHash);
  assert.match(reportRisk.reviewOutputHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.ok(reportRisk.reviewChecks?.some((check) =>
    check.checkId === "ux_review_bound_to_exact_report" && check.status === "passed"),
  "Final Risk must explicitly attest the UX review is bound to the exact report.");

  const requiredFiveRoleEvents = [
    ["data-scout", "collect-finance-evidence"],
    ["risk-auditor", "audit-finance-evidence"],
    ["quant-strategist", "analyze-finance-instrument"],
    ["risk-auditor", "audit-finance-quantitative-output"],
    ["commander", "synthesize-finance-report"],
    ["ux-intelligence", "review-finance-report-ux"],
    ["risk-auditor", "audit-finance-report"],
    ["commander", "publish-finance-report"],
  ];
  for (const [agentId, stepId] of requiredFiveRoleEvents) {
    assert.ok(result.traceEvents.some((event) => event.agentId === agentId && event.stepId === stepId),
      agentId + " must have a trace event for " + stepId + ".");
  }
  assert.equal(result.traceEvents.some((event) => event.agentId === "evolution-agent"), false,
    "Evolution must not be inserted into the ordinary specialist dispatch graph.");

  // Prove the source-derived Quant path is either fully hash-bound and Risk-recomputed,
  // or explicitly withheld when no single unambiguous numeric claim can be extracted.
  const candidateReview = result.quantSourceCandidateReview;
  assert.ok(candidateReview && candidateReview.version === 1,
    "Risk must persist a versioned source-candidate review from the captured SEC page.");
  assert.equal(candidateReview.status, "passed",
    "The SEC revenue sentence must bind only to its immediately preceding same-paragraph issuer/period context.");
  assert.equal(candidateReview.candidateCount, 1,
    "The same captured page must yield exactly one unambiguous source-bound revenue candidate.");
  assert.equal(candidateReview.candidate?.entityKey, "apple_inc");
  assert.equal(candidateReview.candidate?.entityLabel, "Apple Inc");
  assert.equal(candidateReview.candidate?.metricKey, "revenue");
  assert.equal(candidateReview.candidate?.reportingPeriodKey, "Q4:2026");
  assert.equal(candidateReview.candidate?.normalizedValue, 114_500_000_000);
  assert.equal(candidateReview.candidate?.unitKey, "currency:USD");
  assert.equal(candidateReview.candidate?.sourcePageHash, secRelease.pageExcerptSha256);
  assert.equal(candidateReview.candidate?.contextMode, "previous_sentence_same_paragraph");
  assert.match(candidateReview.candidate?.contextSentenceHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.match(candidateReview.candidate?.entityHintHash ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.ok(Array.isArray(candidateReview.checks));
  assert.ok(candidateReview.checks.some((item) =>
    item.checkId === "captured_page_excerpt_hash_matches" && item.status === "passed"));
  assert.ok(candidateReview.checks.some((item) =>
    item.checkId === "resolved_page_url_lineage_is_well_formed" && item.status === "passed"));
  assert.equal(candidateReview.crossSourceComparison?.claimTruthStatus, "not_assessed");
  assert.equal(candidateReview.crossSourceComparison?.sourceIndependenceStatus, "not_assessed");
  assert.equal(result.quantitativeRiskReview?.verificationStatus, "passed");
  const riskChecks = result.quantitativeRiskReview.checks ?? [];
  const riskCheck = (checkId) => riskChecks.find((item) => item.checkId === checkId)?.status;
  assert.equal(riskCheck("risk_candidate_review_matches_independent_reextraction"), "passed",
    "Risk must independently re-extract the source candidate review from the exact captured page.");
  assert.equal(riskCheck("source_date_lineage_matches_independent_reextraction"), "passed");
  assert.equal(riskCheck("cross_source_value_comparison_matches_independent_reextraction"), "passed");
  if (candidateReview.status === "passed") {
    assert.ok(candidateReview.candidate && typeof candidateReview.candidate.candidateId === "string");
    assert.equal(candidateReview.candidate.claimTruthStatus, "not_assessed");
    assert.equal(candidateReview.candidate.sourceIndependenceStatus, "not_assessed");
    assert.equal(candidateReview.candidate.sourcePageHash, secRelease.pageExcerptSha256);
    assert.ok(result.quantitativeSensitivity,
      "One Risk-approved exact numeric candidate must produce its bounded source-derived sensitivity.");
    assert.equal(result.quantitativeSensitivity.candidateId, candidateReview.candidate.candidateId);
    assert.equal(result.quantitativeSensitivity.sourcePageHash, secRelease.pageExcerptSha256);
    assert.equal(result.quantitativeSensitivity.baseValue, 114_500_000_000);
    assert.equal(result.quantitativeSensitivity.contextMode, "previous_sentence_same_paragraph");
    assert.equal(result.quantitativeSensitivity.contextSentenceHash, candidateReview.candidate.contextSentenceHash);
    assert.equal(result.quantitativeSensitivity.entityHintHash, candidateReview.candidate.entityHintHash);
    assert.equal(result.quantitativeSensitivity.claimTruthStatus, "not_assessed");
    assert.equal(result.quantitativeSensitivity.sourceIndependenceStatus, "not_assessed");
    assert.equal(result.quantitativeSensitivity.interpretation, "illustrative_sensitivity_not_forecast");
    assert.match(result.quantitativeSensitivity.resultHash ?? "", /^sha256:[a-f0-9]{64}$/);
    assert.equal(riskCheck("quant_source_candidate_matches_risk_receipt"), "passed");
    assert.equal(riskCheck("source_candidate_sensitivity_formula_and_hash_match"), "passed",
      "Risk must independently recompute every scenario and the sensitivity result hash.");
    assert.equal(riskCheck("source_candidate_sensitivity_is_not_a_forecast"), "passed");
    assert.equal(riskCheck("source_candidate_sensitivity_not_fabricated_when_unavailable"), undefined);
  } else {
    assert.equal(candidateReview.candidate, null,
      "Ambiguous or unavailable source extraction must not select a numeric claim.");
    assert.equal(result.quantitativeSensitivity, null,
      "Quant must not manufacture a source-derived sensitivity without one unambiguous candidate.");
    assert.equal(riskCheck("source_candidate_sensitivity_not_fabricated_when_unavailable"), "passed",
      "Risk must independently confirm that unavailable/ambiguous source data was not fabricated into a sensitivity.");
    assert.equal(riskCheck("source_candidate_sensitivity_formula_and_hash_match"), "not_applicable");
  }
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
    "The exact real SEC page capture, issuer hint, hash and retrieval metadata must reconstruct from Entity Core's own IndexedDB store.");
  assert.equal(afterReload.sources[0].entityContextHint, "Apple Inc.");
  const restoredQuantRisk = afterReload.verifications.find((item) => item.verificationId === quantRisk.verificationId);
  assert.equal(restoredQuantRisk?.reviewOutputHash, quantRisk.reviewOutputHash);
  assert.equal(afterReload.quantitativeReviewMaterial?.forecast?.status, "abstain");
  assert.deepEqual(afterReload.quantSourceCandidateReview, beforeReload.quantSourceCandidateReview,
    "The exact Risk-reviewed numeric-candidate decision and comparison lineage must survive reload.");
  assert.deepEqual(afterReload.quantitativeSensitivity, beforeReload.quantitativeSensitivity,
    "The exact source-bound Quant sensitivity or its explicit absence must survive reload.");
  assert.deepEqual(afterReload.quantitativeRiskReview, beforeReload.quantitativeRiskReview,
    "The independent Risk review checks for candidate extraction and sensitivity must survive reload.");
  assert.deepEqual(afterReload.financeReportUxReview, beforeReload.financeReportUxReview,
    "The exact UX Intelligence report hash and evidence references must survive same-profile reload.");
  assert.deepEqual(afterReload.financeReportUxCheckpoint, beforeReload.financeReportUxCheckpoint);
  assert.deepEqual(afterReload.commanderReportRiskCheckpoint, beforeReload.commanderReportRiskCheckpoint);
  assert.deepEqual(afterReload.financeReportPublishedCheckpoint, beforeReload.financeReportPublishedCheckpoint);
  const restoredReportRisk = afterReload.verifications.find((item) =>
    item.verificationId === reportRisk.verificationId);
  assert.equal(restoredReportRisk?.reviewOutputHash, reportRisk.reviewOutputHash);
  assert.equal(restoredReportRisk?.reviewedToolInvocationId, commanderDraftInvocation.invocationId);
  assert.equal(restoredReportRisk?.reviewerToolInvocationId, reportRiskInvocation.invocationId);
  for (const [agentId, stepId, original] of [
    ["commander", "synthesize-finance-report", commanderDraftInvocation],
    ["ux-intelligence", "review-finance-report-ux", uxReviewInvocation],
    ["risk-auditor", "audit-finance-report", reportRiskInvocation],
    ["commander", "publish-finance-report", reportPublishInvocation],
  ]) {
    const restored = afterReload.invocations.find((item) =>
      item.taskId === result.task.taskId
      && item.traceId === result.task.traceId
      && item.executionRunId === result.task.executionRunId
      && item.agentId === agentId && item.stepId === stepId);
    assert.equal(restored?.invocationId, original.invocationId);
    assert.equal(restored?.outputHash, original.outputHash);
  }
  const restoredRisk = afterReload.verifications.find((item) => item.verificationId === sourceRisk.verificationId);
  assert.equal(restoredRisk.reviewOutputHash, sourceRisk.reviewOutputHash);
  assert.equal(afterReload.dataScoutChild.taskId, dataScoutChild.taskId);
  assert.equal(afterReload.dataScoutChild.traceId, dataScoutChild.traceId);
  assert.equal(afterReload.dataScoutChild.executionRunId, dataScoutChild.executionRunId);
  assert.equal(afterReload.riskAuditorChild.taskId, riskAuditorChild.taskId);
  assert.equal(afterReload.riskAuditorChild.traceId, riskAuditorChild.traceId);
  assert.equal(afterReload.riskAuditorChild.executionRunId, riskAuditorChild.executionRunId);
  assert.deepEqual(afterReload.dataScoutCheckpoints, beforeReload.dataScoutCheckpoints);
  assert.deepEqual(afterReload.riskAuditorCheckpoints, beforeReload.riskAuditorCheckpoints);
  assert.deepEqual(
    { publicSearch: calls.publicSearch, instrumentSearch: calls.instrumentSearch, pageCaptureCount: calls.actualPageReader.length },
    callsBeforeReload,
    "Reload must reconstruct saved evidence without repeating the instrument-search lead or real SEC page fetch.",
  );
  assert.deepEqual(pageErrors, [], "The real-source browser run must not emit uncaught application errors.");

  // Evolution is a sixth, distinct employee. Its review is not a normal
  // finance-plan step: without an explicitly loaded local model, the UI must
  // expose only the disabled owner action and must not auto-run a review.
  assert.equal(afterReload.traceEvents.some((event) => event.agentId === "evolution-agent"), false);
  const parentTaskCard = page.locator(`[data-task-id="${beforeReload.task.taskId}"]`);
  await parentTaskCard.waitFor({ state: "visible" });
  const handoffPanel = parentTaskCard.locator('details[data-task-tree-parent]');
  await handoffPanel.waitFor({ state: "visible" });
  assert.match(await handoffPanel.locator("summary").innerText(), /Specialist handoffs · 2\/2 complete/);
  await handoffPanel.locator("summary").click();
  const handoffRows = handoffPanel.locator("[data-parent-task-id]");
  assert.equal(await handoffRows.count(), 2,
    "The command centre must nest both specialist executions under the Commander parent, not list them as separate missions.");
  const handoffText = (await handoffRows.allInnerTexts()).join("\n");
  assert.match(handoffText, /Data Scout/);
  assert.match(handoffText, /Risk Auditor/);
  assert.match(handoffText, /completed · \d+\/\d+ checkpoints/);
  assert.match(handoffText, /Task .* · trace /);
  const evolutionAction = parentTaskCard.getByRole("button", { name: "Load local model to review", exact: true });
  await evolutionAction.waitFor({ state: "visible" });
  assert.equal(await evolutionAction.isDisabled(), true,
    "Evolution must remain owner-triggered and unavailable until the owner loads the browser-local model.");
  assert.match(await page.locator(".entity-chat-model").innerText(), /No model loaded/i);

  // The owner now explicitly loads the browser-local Model Centre. The test
  // Worker returns deterministic fixture responses so the real Entity Core
  // review, provenance checks, Risk gate and workspace persistence are exercised
  // without downloading weights or representing the fixture as real inference.
  const loadModel = page.getByRole("button", { name: "Load local model", exact: true });
  await loadModel.waitFor({ state: "visible" });
  const modelDownloadDialogs = [];
  const acceptExplicitModelDownloadConsent = async (dialog) => {
    modelDownloadDialogs.push({ type: dialog.type(), message: dialog.message() });
    if (dialog.message().includes("Approve this browser-local model download?")) {
      await dialog.accept();
    } else {
      await dialog.dismiss();
    }
  };
  page.on("dialog", acceptExplicitModelDownloadConsent);
  await loadModel.click();
  await page.getByText("Browser-local model ready", { exact: true }).waitFor({ state: "visible" });
  page.off("dialog", acceptExplicitModelDownloadConsent);
  assert.equal(modelDownloadDialogs.length, 1,
    "The owner must see one explicit consent prompt before this large browser-local model download.");
  assert.equal(modelDownloadDialogs[0].type, "confirm");
  assert.match(modelDownloadDialogs[0].message, /Exact fresh-download estimate:/);
  assert.match(modelDownloadDialogs[0].message, /Available GPU memory, GPU headroom and runtime overhead are not exposed/);
  assert.match(modelDownloadDialogs[0].message, /Approve this browser-local model download\\?/);

  const readyEvolutionAction = parentTaskCard.getByRole("button", { name: "Review with Evolution Agent", exact: true });
  await readyEvolutionAction.waitFor({ state: "visible" });
  assert.equal(await readyEvolutionAction.isDisabled(), false,
    "The owner review action must become available only after the explicit local-model load.");
  const evolutionSaved = parentTaskCard.getByRole("button", { name: "Evolution review saved", exact: true });
  const evolutionRunning = parentTaskCard.getByRole("button", { name: "Evolution review running…", exact: true });
  const evolutionError = page.getByRole("alert");
  let evolutionAccepted = false;
  let transientLockRetryCount = 0;
  for (let attempt = 0; attempt < 3 && !evolutionAccepted; attempt += 1) {
    await readyEvolutionAction.waitFor({ state: "visible" });
    await readyEvolutionAction.click();
    // Wait for this click's running state first so a previous attempt's
    // already-rendered alert cannot be mistaken for the new attempt's result.
    await Promise.race([
      evolutionRunning.waitFor({ state: "visible" }),
      evolutionSaved.waitFor({ state: "visible" }),
    ]);
    if (await evolutionSaved.count() > 0) {
      evolutionAccepted = true;
      break;
    }
    await Promise.race([
      evolutionSaved.waitFor({ state: "visible" }),
      evolutionError.waitFor({ state: "visible" }),
    ]);
    evolutionAccepted = await evolutionSaved.count() > 0;
    if (evolutionAccepted) break;

    const rejection = await evolutionError.innerText().catch(() => "No owner-facing error text was rendered.");
    if (!/foreground Entity Core operation is already active in this browser profile/i.test(rejection)) {
      throw new Error("Owner-triggered Evolution review was rejected by Entity Core: " + rejection);
    }
    transientLockRetryCount += 1;
    try {
      // The normal UI uses fail-fast profile locking. A just-finished browser
      // request can still be followed by short startup/outbox/recovery work.
      // Do not bypass it: wait until both held and queued profile operations
      // drain, then let the owner explicitly retry the same review action.
      await page.waitForFunction(async () => {
        const state = await navigator.locks.query();
        return state.held.length === 0 && state.pending.length === 0;
      }, null, { timeout: 15_000 });
    } catch {
      const locks = await page.evaluate(() => navigator.locks.query().then((state) => ({
        held: state.held.map((item) => ({ name: item.name, mode: item.mode })),
        pending: state.pending.map((item) => ({ name: item.name, mode: item.mode })),
      })));
      throw new Error("Evolution review was safely blocked by profile lock contention; the profile lock queue did not drain for owner retry: "
        + JSON.stringify(locks));
    }
  }
  if (!evolutionAccepted) {
    const diagnostics = await page.evaluate(async () => {
      const lockState = await navigator.locks.query().catch((error) => ({ error: String(error) }));
      return {
        accountButton: document.querySelector("#accountButton")?.textContent ?? null,
        modelStatus: document.querySelector(".entity-chat-model")?.innerText ?? null,
        reviewAction: [...document.querySelectorAll("button")]
          .find((button) => /Review with Evolution Agent|Evolution review running|Evolution review saved/.test(button.textContent ?? ""))
          ?.outerHTML.slice(0, 800) ?? null,
        lockState,
        mockCalls: window.__darkfinmoEvolutionMockCalls ?? [],
        lockObservations: (window.__darkfinmoProfileLockObservations ?? [])
          .filter((item) => item.name === "darkfinmo:entity-core:browser-profile-execution")
          .slice(-16),
      };
    });
    throw new Error("Owner-triggered Evolution review did not persist. Attempts: "
      + JSON.stringify({ transientLockRetryCount, authRequests, pageErrors, diagnostics }));
  }

  const afterEvolution = await readFinanceTask();
  assert.equal(afterEvolution.task.taskId, beforeReload.task.taskId,
    "Evolution must review the same completed Finance & News task.");
  assert.equal(afterEvolution.task.traceId, beforeReload.task.traceId,
    "Evolution must remain bound to the same task trace.");
  assert.equal(afterEvolution.evolutionArtifacts.length, 2,
    "Evolution must persist the diagnosis and one Risk-reviewed advisory proposal.");
  assert.ok(afterEvolution.evolutionArtifacts.some((artifact) =>
    artifact.title === "Post-task diagnosis" && artifact.stepId === "evolution-review"));
  const proposalArtifact = afterEvolution.evolutionArtifacts.find((artifact) =>
    artifact.title === "Improvement proposal 1: Keep verification gaps prominent in owner review");
  assert.ok(proposalArtifact, "The Risk-reviewed proposal must be persisted in Evolution Agent's workspace.");
  assert.ok(proposalArtifact.evidenceRefs.includes("checkpoint:finance-report-ux-review")
    || proposalArtifact.evidenceRefs.includes("finance-report-ux-review"),
    "The proposal must preserve its exact task checkpoint reference.");
  assert.match(afterEvolution.evolutionArtifacts[0].content, /No follow-up task was created or executed/i);

  assert.ok(authRequests.some((item) => item.url.includes("get-session")),
    "The owner-triggered review must remain bound to the signed-in browser session.");
  const syntheticEvolutionCalls = await page.evaluate(() => window.__darkfinmoEvolutionMockCalls ?? []);
  assert.deepEqual(syntheticEvolutionCalls, ["commander", "evolution-agent", "risk-auditor"],
    "Evolution must record distinct Commander diagnosis, Evolution assessment and independent Risk review calls.");
  assert.equal(afterEvolution.traceEvents.some((event) => event.agentId === "evolution-agent"), false,
    "The post-task Evolution review must stay outside ordinary specialist mission dispatch.");
  assert.deepEqual(pageErrors, [], "The owner-triggered Evolution review must not emit uncaught application errors.");

  const specialistPrompt = "Please perform a deep dive into 2026 renewable hydrogen tax policy and official government incentives. Compare primary sources and cite evidence.";
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(specialistPrompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const specialistDeadline = Date.now() + 90_000;
  let specialistResult = await readSpecialistMission();
  const specialistCloseoutConfirmed = (result) =>
    result.task?.status !== "completed"
      || (result.specialists?.length === 1 && result.specialists[0].retired === true);
  while (!specialistResult.task
    || ["created", "planned", "running", "waiting"].includes(specialistResult.task.status)
    || !specialistCloseoutConfirmed(specialistResult)) {
    if (Date.now() >= specialistDeadline) break;
    await page.waitForTimeout(300);
    specialistResult = await readSpecialistMission();
  }
  if (!specialistResult.task || specialistResult.task.status !== "completed") {
    throw new Error("The signed-in deep-research specialist mission did not complete. Bounded diagnostics: "
      + JSON.stringify({
        calls: specialistMissionCalls,
        task: specialistResult.task ?? null,
        recentTasks: specialistResult.recentTasks ?? [],
        specialists: specialistResult.specialists ?? [],
        traceEvents: specialistResult.traceEvents ?? [],
        executionInvocations: specialistResult.executionInvocations ?? [],
        riskVerifications: specialistResult.riskVerifications ?? [],
        specialistModelCalls: await page.evaluate(() => window.__darkfinmoSpecialistMockCalls ?? []),
        bodyText: (await page.locator("body").innerText().catch(() => "")).slice(-1_200),
        pageErrors: pageErrors.slice(-10),
      }));
  }

  assert.equal(specialistResult.task.capabilityId, "general.public-web-research");
  assert.deepEqual(
    await page.evaluate(() => window.__darkfinmoSpecialistMockCalls ?? []),
    ["public-research-synthesis"],
    "Commander must synthesize the Risk-reviewed source leads before the independent report Risk gate and publication.",
  );
  assert.equal(specialistMissionCalls.search, 2,
    "Data Scout must perform its primary search and the temporary specialist must perform exactly one supplementary public search.");
  assert.equal(specialistMissionCalls.pages, 2,
    "Both bounded public-search results must pass through the same-origin page reader.");
  assert.match(specialistMissionCalls.queries[0], /renewable hydrogen tax policy/i);
  assert.match(specialistMissionCalls.queries[1], /official reports primary sources/i,
    "The specialist must use the deterministic public-source expansion, not a second copy of the original query.");
  assert.ok(specialistResult.task.executionPlanSteps.some((step) =>
    step.stepId === "expand-public-evidence"
      && step.agentId === "commander"
      && typeof step.executorId === "string"
      && step.executorId.startsWith("entity-core-specialist:")),
  "The root Commander plan must include the registered temporary specialist step.");
  assert.ok(specialistResult.traceEvents.some((event) =>
    event.eventType === "step_started"
      && event.stepId === "expand-public-evidence"
      && event.agentId === "commander"),
  "The temporary specialist step must execute in the same parent task trace.");
  assert.equal(specialistResult.specialists.length, 1,
    "Exactly one temporary researcher must be persisted for the deep-research parent task.");
  const specialist = specialistResult.specialists[0];
  assert.equal(specialist.templateId, "public-source-domain-researcher.v1");
  assert.equal(specialist.taskBinding.taskId, specialistResult.task.taskId);
  assert.equal(specialist.taskBinding.traceId, specialistResult.task.traceId);
  assert.equal(specialist.taskBinding.executionRunId, specialistResult.task.executionRunId);
  assert.equal(specialist.retired, true,
    "The temporary researcher must be durably retired before the parent task is reported complete.");
  assert.equal(specialist.retirementReason, "completed");
  assert.equal(specialist.bindingStatus, "disabled",
    "The specialist runtime binding must be revoked before completion.");
  assert.equal(specialist.toolReceipts.length, 1,
    "The specialist may use exactly one registered public-search tool invocation.");
  assert.equal(specialist.toolReceipts[0].status, "succeeded");
  assert.equal(specialist.riskReviews.length, 1,
    "The specialist deliverable must have one persisted Risk Auditor review receipt.");
  assert.equal(specialist.riskReviews[0].reviewerAgentId, "risk-auditor");
  assert.equal(specialist.riskReviews[0].status, "passed");
  assert.equal(specialist.riskReviews[0].reviewType, "specialist-deliverable-integrity");
  assert.equal(specialistResult.privateMemoryCount, 0,
    "Temporary private memory must be purged when the specialist retires.");
  assert.equal(specialistResult.privateWorkspaceCount, 0,
    "Temporary private workspace must be purged when the specialist retires.");

  // P0: assert the finished research answer is published into the same
  // originating chat transcript as the user's request, not only in the task
  // ledger or execution trace. The fixture answer is synthetic and deliberately
  // states its own evidence limitations.
  const originatingTranscript = page.locator(".entity-chat-transcript");
  const originatingUserMessage = originatingTranscript
    .locator(".entity-chat-message.is-user")
    .filter({ hasText: specialistPrompt });
  await originatingUserMessage.waitFor({ state: "visible" });
  const publishedResearchAnswer = originatingTranscript
    .locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Synthetic browser acceptance only: the two retrieved test records/ });
  await publishedResearchAnswer.waitFor({ state: "visible" });
  const publishedAnswerText = await publishedResearchAnswer.last().innerText();
  assert.match(publishedAnswerText,
    /tax eligibility, effective dates, legal interpretation or any real-world policy conclusion/i,
    "The assistant answer must preserve the fixture's explicit uncertainty instead of turning synthetic leads into claims.");
  const publishedSources = publishedResearchAnswer.last().locator("details.entity-chat-sources");
  await publishedSources.waitFor({ state: "attached" });
  assert.match(await publishedSources.locator("summary").innerText(),
    /^SOURCES \(2\) · UNVERIFIED LEADS$/i,
    "The originating assistant answer must expose both accepted public-source leads as unverified sources.");
  await publishedSources.locator("summary").click();
  const publishedSourceText = await publishedSources.innerText();
  assert.match(publishedSourceText, /Synthetic energy ministry hydrogen policy register/);
  assert.match(publishedSourceText, /Synthetic public finance tax-incentive notice/);
  assert.match(publishedSourceText, /Search publication:/);
  assert.match(publishedSourceText, /Search retrieved:/);
  assert.deepEqual(pageErrors, [],
    "The live chat-to-specialist browser mission must not emit uncaught application errors.");
  console.log("PASS: Signed-in Entity Core chat → one temporary public-research specialist → exact task/run/owner binding → one read-only search receipt → persisted Risk Auditor verdict → runtime revocation and private-store purge (synthetic public-source fixture only).");

  // When search returns no usable evidence, Commander must publish a
  // deterministic retrieval-only limitation report instead of asking a local
  // model to generate unsupported current facts.
  const emptyResultsPrompt = "Please research the source-free public test evidence for the DarkFinMo empty-result acceptance case.";
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(emptyResultsPrompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const emptyResultsDeadline = Date.now() + 45_000;
  let emptyResultsTask = await readSpecialistMission("source-free public test evidence");
  while (!emptyResultsTask.task || ["created", "planned", "running", "waiting"].includes(emptyResultsTask.task.status)) {
    if (Date.now() >= emptyResultsDeadline) break;
    await page.waitForTimeout(300);
    emptyResultsTask = await readSpecialistMission("source-free public test evidence");
  }
  assert.equal(emptyResultsTask.task?.status, "completed",
    "A zero-source public-research request must finish with an explicit retrieval-only report. Diagnostics: "
      + JSON.stringify({ task: emptyResultsTask.task ?? null, searchCalls: emptyResultsMissionCalls, pageErrors: pageErrors.slice(-8) }));
  assert.equal(emptyResultsTask.task.capabilityId, "general.public-web-research");
  assert.deepEqual(emptyResultsMissionCalls.search, 1,
    "The empty-result case must perform one public search.");
  assert.equal(emptyResultsMissionCalls.queries.length, 1);
  assert.deepEqual(await page.evaluate(() => window.__darkfinmoSpecialistMockCalls ?? []),
    ["public-research-synthesis"],
    "Commander must not call the generative model when no usable public source leads passed review.");
  const emptyResultsTranscript = page.locator(".entity-chat-transcript");
  const emptyResultsAnswer = emptyResultsTranscript.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /did not retrieve any usable public source leads for this request/i });
  await emptyResultsAnswer.waitFor({ state: "visible" });
  const emptyResultsText = await emptyResultsAnswer.last().innerText();
  assert.match(emptyResultsText, /Synthetic empty-result fixture: no public source adapter returned a usable lead/i);
  assert.match(emptyResultsText, /Source status: No usable public source records passed the available metadata checks/i);
  assert.match(emptyResultsText, /Evidence boundary: Risk Auditor checks source metadata and report integrity only/i);
  assert.deepEqual(pageErrors, [],
    "The deterministic no-evidence report must not emit uncaught browser errors.");
  console.log("PASS: empty public-search result → Data Scout/Risk provenance checks → deterministic retrieval-only answer → unsupported model synthesis skipped.");

  // Start a second non-finance mission and cancel it while the temporary
  // specialist's one permitted search is in flight. This exercises the real
  // chat -> Commander -> Universal Runtime -> specialist abort -> terminal
  // parent transition -> binding revocation -> private-store purge path.
  const cancellationPrompt = "Please perform a deep dive into offshore wind permitting policy in 2026. Compare official public agency guidance and cite primary sources.";
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(cancellationPrompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const cancellationSearchQuery = await Promise.race([
    cancellationSearchStarted,
    page.waitForTimeout(45_000).then(async () => {
      const diagnostic = await readSpecialistMission("offshore wind permitting policy");
      throw new Error("The signed-in cancellation mission never reached its temporary specialist search. Diagnostics: "
        + JSON.stringify({
          calls: cancellationMissionCalls,
          task: diagnostic.task ?? null,
          specialists: diagnostic.specialists ?? [],
          recentTasks: diagnostic.recentTasks ?? [],
          pageErrors: pageErrors.slice(-8),
        }));
    }),
  ]);
  assert.match(cancellationSearchQuery, /official reports primary sources/i);
  let cancellationResult = await readSpecialistMission("offshore wind permitting policy");
  const cancellationStartDeadline = Date.now() + 15_000;
  while (!cancellationResult.task
    || cancellationResult.task.status !== "running"
    || cancellationResult.specialists?.length !== 1) {
    if (Date.now() >= cancellationStartDeadline) break;
    await page.waitForTimeout(150);
    cancellationResult = await readSpecialistMission("offshore wind permitting policy");
  }
  if (!cancellationResult.task || cancellationResult.task.status !== "running"
    || cancellationResult.specialists?.length !== 1) {
    throw new Error("The owner cancellation mission did not reach the expected running specialist state. Diagnostics: "
      + JSON.stringify({
        calls: cancellationMissionCalls,
        task: cancellationResult.task ?? null,
        specialists: cancellationResult.specialists ?? [],
        pageErrors: pageErrors.slice(-8),
      }));
  }
  assert.equal(cancellationResult.specialists[0].retired, false,
    "The temporary specialist must be active before the owner cancels the parent task.");
  assert.equal(cancellationResult.specialists[0].bindingStatus, "enabled");
  assert.equal(cancellationMissionCalls.search, 2,
    "The cancellation scenario must complete Data Scout's baseline search and reach the single specialist search.");
  assert.equal(cancellationMissionCalls.pages, 1,
    "Data Scout must capture the baseline public page before the specialist search is cancelled.");

  const cancelTaskButton = page.getByRole("button", { name: "Cancel task", exact: true });
  await cancelTaskButton.waitFor({ state: "visible", timeout: 15_000 });
  cancellationSearchAbortExpected = true;
  await cancelTaskButton.click();
  await page.waitForTimeout(150);
  cancellationSearchReleaseResolve();

  const cancellationCloseoutDeadline = Date.now() + 60_000;
  let cancellationCloseout = await readSpecialistMission("offshore wind permitting policy");
  const cancellationClosed = (result) =>
    result.task?.status === "cancelled"
      && result.specialists?.length === 1
      && result.specialists[0].retired === true;
  while (!cancellationClosed(cancellationCloseout)) {
    if (Date.now() >= cancellationCloseoutDeadline) break;
    await page.waitForTimeout(200);
    cancellationCloseout = await readSpecialistMission("offshore wind permitting policy");
  }
  if (!cancellationClosed(cancellationCloseout)) {
    throw new Error("Owner cancellation did not close and retire the temporary specialist. Diagnostics: "
      + JSON.stringify({
        calls: cancellationMissionCalls,
        task: cancellationCloseout.task ?? null,
        specialists: cancellationCloseout.specialists ?? [],
        traceEvents: cancellationCloseout.traceEvents ?? [],
        pageErrors: pageErrors.slice(-10),
      }));
  }

  const cancelledSpecialist = cancellationCloseout.specialists[0];
  assert.equal(cancellationCloseout.task.status, "cancelled");
  assert.equal(cancelledSpecialist.retirementReason, "cancelled");
  assert.equal(cancelledSpecialist.bindingStatus, "disabled",
    "Owner cancellation must revoke the temporary runtime binding.");
  assert.ok(cancelledSpecialist.toolReceipts.length <= 1,
    "Cancellation must not exceed the reviewed single-search invocation budget.");
  assert.ok(cancelledSpecialist.toolReceipts.every((receipt) => receipt.status !== "succeeded"),
    "A cancelled in-flight search must not be promoted to successful specialist evidence.");
  assert.equal(cancelledSpecialist.riskReviews.length, 0,
    "The specialist must not be synthesized or reviewed after its in-flight search is cancelled.");
  assert.equal(cancellationCloseout.privateMemoryCount, 0,
    "Owner cancellation must purge temporary private memory.");
  assert.equal(cancellationCloseout.privateWorkspaceCount, 0,
    "Owner cancellation must purge the temporary private workspace.");
  assert.ok(cancellationCloseout.traceEvents.some((event) => event.eventType === "task_cancelled"),
    "The parent task ledger must record the owner's cancellation disposition.");

  // Re-open the same browser profile and confirm the cancelled terminal state,
  // revoked binding and empty private stores survive reload/recovery.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).waitFor({ state: "visible", timeout: 30_000 });
  const recoveredCancellation = await readSpecialistMission("offshore wind permitting policy");
  assert.equal(recoveredCancellation.task.status, "cancelled");
  assert.equal(recoveredCancellation.specialists.length, 1);
  assert.equal(recoveredCancellation.specialists[0].retired, true);
  assert.equal(recoveredCancellation.specialists[0].retirementReason, "cancelled");
  assert.equal(recoveredCancellation.specialists[0].bindingStatus, "disabled");
  assert.equal(recoveredCancellation.privateMemoryCount, 0);
  assert.equal(recoveredCancellation.privateWorkspaceCount, 0);
  assert.deepEqual(pageErrors, [],
    "Owner cancellation and same-profile recovery must not leave uncaught application errors.");
  console.log("PASS: Owner cancelled a running chat-dispatched temporary specialist; the parent task became terminal, the specialist binding was revoked, its private stores were purged and the cancelled state survived same-profile reload (synthetic public-search fixture only).");

  // Switch to a different authenticated account while a temporary
  // specialist's one permitted search is in flight. The late response must
  // not become an attachable tool receipt, Risk-reviewed output or private
  // write under either account.
  const accountSwitchPrompt = "Please perform a deep dive into owner context switching policy. Compare public guidance and cite sources.";
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(accountSwitchPrompt);
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const accountSwitchQuery = await Promise.race([
    accountSwitchSearchStarted,
    page.waitForTimeout(45_000).then(async () => {
      const diagnostic = await readSpecialistMission("owner context switching policy");
      throw new Error("The account-switch mission never reached its temporary specialist search. Diagnostics: "
        + JSON.stringify({
          calls: accountSwitchMissionCalls,
          task: diagnostic.task ?? null,
          specialists: diagnostic.specialists ?? [],
          pageErrors: pageErrors.slice(-8),
        }));
    }),
  ]);
  assert.match(accountSwitchQuery, /official reports primary sources/i);
  let accountSwitchResult = await readSpecialistMission("owner context switching policy");
  const accountSwitchStartDeadline = Date.now() + 15_000;
  while (!accountSwitchResult.task
    || accountSwitchResult.task.status !== "running"
    || accountSwitchResult.specialists?.length !== 1
    || accountSwitchResult.specialists[0].retired) {
    if (Date.now() >= accountSwitchStartDeadline) break;
    await page.waitForTimeout(150);
    accountSwitchResult = await readSpecialistMission("owner context switching policy");
  }
  assert.equal(accountSwitchResult.task.status, "running");
  const accountSwitchOriginalExecutionSessionId = accountSwitchResult.task.executionSessionId;
  assert.ok(typeof accountSwitchOriginalExecutionSessionId === "string" && accountSwitchOriginalExecutionSessionId.length > 0,
    "The in-flight task must retain its original browser execution-session identity before the owner switches.");
  assert.equal(accountSwitchResult.specialists.length, 1);
  assert.equal(accountSwitchResult.specialists[0].bindingStatus, "enabled");
  assert.equal(accountSwitchMissionCalls.search, 2);
  assert.equal(accountSwitchMissionCalls.pages, 1);

  await page.locator("#accountButton").click();
  await page.locator("#accountPopover").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector("#accountButton")?.textContent?.trim() === "Sign in",
    { timeout: 15_000 },
  );
  await page.locator("#accountEmail").fill("workforce-switch@example.test");
  await page.locator("#accountPassword").fill("Workforce-Switch-123!");
  await page.locator("#accountForm button[type=submit]").click();
  await page.getByText("Signed in; private profile loaded.", { exact: true }).waitFor({ timeout: 15_000 });
  await page.waitForFunction(() =>
    document.querySelector("#accountButton")?.textContent?.includes("Account · Workforce Switch") ?? false,
    { timeout: 15_000 },
  );
  assert.ok(authRequests.some((item) => item.url.endsWith("/sign-out")));
  assert.ok(authRequests.some((item) => item.url.endsWith("/sign-in/email")));
  assert.equal(activeAuthAccountId, switchedAccountId,
    "The browser auth fixture must remain on the newly signed-in account after the former owner's late result is discarded.");

  accountSwitchSearchReleaseResolve();
  const accountSwitchCloseoutDeadline = Date.now() + 60_000;
  let accountSwitchCloseout = await readSpecialistMission("owner context switching policy");
  while (["created", "planned", "running", "waiting"].includes(accountSwitchCloseout.task?.status ?? "created")) {
    if (Date.now() >= accountSwitchCloseoutDeadline) break;
    await page.waitForTimeout(200);
    accountSwitchCloseout = await readSpecialistMission("owner context switching policy");
  }
  if (!accountSwitchCloseout.task
    || !["failed", "cancelled"].includes(accountSwitchCloseout.task.status)) {
    throw new Error("The account-switched specialist task did not fail closed. Diagnostics: "
      + JSON.stringify({
        calls: accountSwitchMissionCalls,
        task: accountSwitchCloseout.task ?? null,
        specialists: accountSwitchCloseout.specialists ?? [],
        traceEvents: accountSwitchCloseout.traceEvents ?? [],
        pageErrors: pageErrors.slice(-10),
      }));
  }
  assert.equal(accountSwitchCloseout.specialists.length, 1);
  assert.equal(accountSwitchCloseout.specialists[0].retired, true,
    "An owner-switch fence must durably retire the temporary specialist after its task fails closed.");
  assert.equal(accountSwitchCloseout.specialists[0].bindingStatus, "disabled",
    "The former owner's specialist runtime binding must be revoked before account-switch closeout.");
  assert.equal(accountSwitchCloseout.specialists[0].reservations.length, 1);
  assert.equal(accountSwitchCloseout.specialists[0].reservations[0].status, "interrupted",
    "A reservation without a durable result receipt must be marked interrupted, not synthesized as evidence.");
  assert.equal(accountSwitchCloseout.specialists[0].toolReceipts.length, 0,
    "The late result after account switching must not receive a success or fabricated failure output receipt.");
  assert.ok(["failed", "cancelled"].includes(accountSwitchCloseout.specialists[0].retirementReason),
    "The specialist retirement reason must preserve a terminal fail-closed disposition.");
  assert.equal(accountSwitchCloseout.task.canonicalAccountId, ownerAccountId,
    "The task must remain bound to the account that created it; it must not be rebound to the new session.");
  assert.equal(accountSwitchCloseout.task.executionSessionId, accountSwitchOriginalExecutionSessionId,
    "Former-owner cleanup must match the original task execution-session identity.");
  assert.ok(accountSwitchCloseout.specialists[0].toolReceipts.every((receipt) => receipt.status !== "succeeded"),
    "A result returned after the account switch must never receive a successful tool receipt.");
  assert.equal(accountSwitchCloseout.specialists[0].riskReviews.length, 0,
    "No cross-account result may reach the specialist Risk review.");
  assert.equal(accountSwitchCloseout.privateMemoryCount, 0,
    "No former-owner result may be written to temporary private memory after the account switch.");
  assert.equal(accountSwitchCloseout.privateWorkspaceCount, 0,
    "No former-owner result may be written to the temporary private workspace after the account switch.");
  assert.deepEqual(pageErrors, [],
    "An in-flight account switch must fail closed without uncaught application errors.");
  console.log("PASS: Owner switched accounts during a running temporary specialist; the former-owner local binding was revoked, its private stores purged, its unresolved reservation interrupted, and the late result produced no tool receipt or Risk-reviewed output (synthetic public-search and auth fixtures only).");

  console.log("PASS: Entity Core retrieved and hash-bound the SEC filing page; Data Scout, source Risk, Quant, Quant Risk, Commander, UX Intelligence and final Risk completed the same Finance & News task; Commander publication was gated by the exact report Risk receipt; task evidence survived same-profile reload. The owner explicitly loaded the browser-local Model Centre and clicked the separate Evolution action; Entity Core persisted its Commander diagnosis, Evolution assessment and independent Risk-reviewed advisory proposal against the same task and trace. Evolution used deterministic synthetic Worker responses only: no model weights were downloaded and this does not prove real model inference quality, owner/device acceptance, claim truth, publisher authenticity, source independence, forecast quality or reuse rights.");
  console.log(JSON.stringify({ entityCoreSourceBoundQuantAcceptance: {
    sourceUrl: secRelease.url,
    sourcePageHash: secRelease.pageExcerptSha256,
    candidateReviewStatus: candidateReview.status,
    capturedPageCount: candidateReview.capturedPageCount,
    candidateCount: candidateReview.candidateCount,
    candidate: candidateReview.candidate ? {
      candidateId: candidateReview.candidate.candidateId,
      entity: candidateReview.candidate.entityLabel,
      metric: candidateReview.candidate.metricKey,
      reportingPeriod: candidateReview.candidate.reportingPeriodKey,
      normalizedValue: candidateReview.candidate.normalizedValue,
      unit: candidateReview.candidate.unitKey,
      claimTruthStatus: candidateReview.candidate.claimTruthStatus,
      sourceIndependenceStatus: candidateReview.candidate.sourceIndependenceStatus,
    } : null,
    sensitivity: result.quantitativeSensitivity ? {
      candidateId: result.quantitativeSensitivity.candidateId,
      baseValue: result.quantitativeSensitivity.baseValue,
      unit: result.quantitativeSensitivity.unitKey,
      scenarios: result.quantitativeSensitivity.scenarios,
      resultHash: result.quantitativeSensitivity.resultHash,
      interpretation: result.quantitativeSensitivity.interpretation,
    } : null,
    risk: {
      status: result.quantitativeRiskReview.verificationStatus,
      candidateReextraction: riskCheck("risk_candidate_review_matches_independent_reextraction"),
      dateLineage: riskCheck("source_date_lineage_matches_independent_reextraction"),
      crossSourceComparison: riskCheck("cross_source_value_comparison_matches_independent_reextraction"),
      sensitivityFormulaAndHash: riskCheck("source_candidate_sensitivity_formula_and_hash_match"),
      noFabricatedSensitivity: riskCheck("source_candidate_sensitivity_not_fabricated_when_unavailable"),
    },
    forecastStatus: result.quantitativeReviewMaterial.forecast.status,
    marketDataStatus: result.quantitativeReviewMaterial.marketData.status,
    recoveredAfterReload: true,
    claimTruth: "not_assessed",
    publisherAuthenticity: "not_assessed",
    sourceIndependence: "not_assessed",
    reuseRights: "not_assessed",
  } }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
