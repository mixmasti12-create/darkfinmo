import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
});
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const pageErrors = [];
let researchSearchCalls = 0;
let researchPageCalls = 0;
page.on("pageerror", (error) => pageErrors.push(error.message));
await page.route("**/api/v1/research/search*", async (route) => {
  researchSearchCalls += 1;
  const query = new URL(route.request().url()).searchParams.get("q") ?? "";
  if (query.includes("provider-unavailable")) {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: "search_unavailable",
        message: "All configured public search sources and the news-only fallback are unavailable. Use a direct public search link; no source result was retrieved.",
        apiKeyRequired: false,
        fallbackAvailable: true,
      }),
    });
    return;
  }
  if (query.includes("empty-source-results")) {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        retrievedAt: "2026-12-05T12:02:00.000Z",
        results: [],
        warning: "All configured public search sources returned no eligible results.",
      }),
    });
    return;
  }
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      retrievedAt: "2026-12-05T12:00:00.000Z",
      results: [{
        title: "Mutex locks — programming guide",
        url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Atomics",
        snippet: "A mutex coordinates access to shared mutable state between concurrent tasks.",
        publishedAt: "2026-12-01",
      }],
    }),
  });
});
await page.route("**/api/v1/research/page", async (route) => {
  researchPageCalls += 1;
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      title: "Mutex locks — programming guide",
      publishedAt: "2026-12-01",
      retrievedAt: "2026-12-05T12:01:00.000Z",
      text: "A mutex coordinates access to shared mutable state between concurrent tasks. It prevents simultaneous updates from corrupting a shared resource. This captured page text is a deterministic test fixture, not a claim about a live publisher page.",
    }),
  });
});

async function assertNoHorizontalOverflow() {
  const metrics = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  assert.ok(
    metrics.document - metrics.viewport <= 2,
    "Entity Core chat must not overflow horizontally: " + JSON.stringify(metrics),
  );
}

async function expandDisclosure(disclosure) {
  const isOpen = await disclosure.evaluate((element) =>
    element instanceof HTMLDetailsElement && element.open
  );
  if (!isOpen) await disclosure.locator("summary").click();
}

async function readPersistedPublicResearchResult() {
  return page.evaluate(async () => {
    const taskMessages = [...document.querySelectorAll(
      '.entity-chat-message.is-assistant[data-task-id]:not([data-task-id=""])',
    )];
    const taskId = taskMessages.at(-1)?.getAttribute("data-task-id") ?? null;
    if (!taskId) throw new Error("The published assistant chat message has no task identity.");
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-conversations", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Could not open persisted chat history."));
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(["conversations"], "readonly");
        const request = transaction.objectStore("conversations").getAll();
        request.onsuccess = () => {
          const conversations = Array.isArray(request.result) ? request.result : [];
          const matches = conversations.flatMap((conversation) => {
            const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];
            return messages.filter((message) =>
              message?.role === "assistant"
              && message.taskId === taskId
              && message?.result?.capabilityId === "general.public-web-research"
            ).map((message) => message.result);
          });
          if (matches.length !== 1) {
            reject(new Error("The task's canonical public-research result was not found exactly once in local conversation history."));
            return;
          }
          resolve(matches[0]);
        };
        request.onerror = () => reject(request.error ?? new Error("Could not read persisted public-research result."));
      });
    } finally {
      db.close();
    }
  });
}

async function readLatestTaskDispatch(capabilityId) {
  return page.evaluate(async (expectedCapabilityId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const tasks = Array.isArray(state?.tasks) ? state.tasks : [];
    // Finance & News now has one Commander parent and separate direct Data Scout
    // and Risk Auditor children. Select the root explicitly, then inspect only
    // that root and its bounded direct children; never mix unrelated tasks.
    const task = [...tasks].reverse().find((item) =>
      item.capabilityId === expectedCapabilityId && !item.parentTaskId);
    if (!task) return null;
    const children = tasks.filter((item) => item.parentTaskId === task.taskId);
    const taskIds = new Set([task.taskId, ...children.map((item) => item.taskId)]);
    return {
      taskId: task.taskId,
      children: children.map((item) => ({
        taskId: item.taskId,
        parentTaskId: item.parentTaskId,
        status: item.status,
      })),
      events: (state?.taskTrace ?? []).filter((event) => taskIds.has(event.taskId)).map((event) => ({
        taskId: event.taskId,
        eventType: event.orchestrationEventType,
        agentId: event.agentId,
        toolId: event.toolId,
      })),
      checkpoints: (task.capabilityCheckpoints ?? []).map((item) => ({
        stageId: item.stageId,
        status: item.status,
        agentId: item.agentId,
        executorId: item.executorId,
        summary: item.summary,
        output: item.output ?? null,
      })),
    };
  }, capabilityId);
}

try {
  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Entity Core test target must return HTTP 200.");
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" }).waitFor({ state: "visible" });
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });

  const modelStatus = await page.locator(".entity-chat-model").innerText();
  assert.match(modelStatus, /No model loaded/i, "A fresh browser profile should not silently start a local model.");

  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Search for mutex locks in programming and cite sources.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();

  const trace = page.locator('[aria-label="Task execution trace"]');
  await trace.waitFor({ state: "visible" });
  assert.equal(await trace.evaluate((element) => element.open), false,
    "Task internals are collapsed by default rather than occupying the main chat view.");
  const retrievalAnswer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Retrieval-only summary/ }).last();
  await retrievalAnswer.waitFor({ state: "visible" });
  const retrievalAnswerText = await retrievalAnswer.innerText();
  assert.match(retrievalAnswerText, /Mutex locks — programming guide/,
    "The originating chat turn must contain the retrieved source title.");
  assert.match(retrievalAnswerText, /Unverified page excerpt/,
    "The no-model result must expose a clearly labelled excerpt.");
  assert.match(retrievalAnswerText, /Search results retrieved: 2026-12-05T12:00:00.000Z/,
    "The originating chat answer must preserve the search-discovery timestamp.");
  assert.match(retrievalAnswerText, /Original page retrieved: 2026-12-05T12:01:00.000Z/,
    "The originating chat answer must separately preserve the original-page retrieval timestamp.");
  assert.match(retrievalAnswerText, /Evidence boundary:.*Source claims remain unverified/s,
    "The retrieval-only answer must retain the report's evidence boundary.");
  assert.doesNotMatch(retrievalAnswerText, /Execution plan ·|Planned agent roles:|Task [a-f0-9]{8,}/i,
    "The answer-first transcript must not repeat internal plan or task identifiers.");
  const sourceDisclosure = retrievalAnswer.locator("details.entity-chat-sources");
  await sourceDisclosure.waitFor({ state: "visible" });
  assert.equal(await sourceDisclosure.evaluate((element) => element.open), false,
    "Verbose source metadata stays collapsed until requested.");
  assert.match(await sourceDisclosure.locator("summary").innerText(), /Sources \(1\) · unverified leads/i);
  await expandDisclosure(sourceDisclosure);
  assert.equal(await sourceDisclosure.locator("a").count(), 1,
    "The full source link remains available when the owner opens source inspection.");

  const structuredResult = await readPersistedPublicResearchResult();
  assert.ok(structuredResult, "The published research answer must persist a structured result envelope.");
  assert.equal(structuredResult.schemaVersion, 1);
  assert.equal(structuredResult.sourceStatus, "accepted");
  assert.equal(structuredResult.evidence.status, "metadata_reviewed_claims_unverified");
  assert.equal(structuredResult.evidence.verification.status, "passed");
  assert.equal(structuredResult.evidence.verification.reviewerAgentId, "risk-auditor");
  assert.equal(structuredResult.evidence.verification.sourceClaimsIndependentlyVerified, false,
    "Risk Auditor metadata/report checks must not be misrepresented as verification of publisher claims.");
  assert.equal(structuredResult.degradedMode, "retrieval_only");
  assert.equal(structuredResult.timestamps.searchRetrievedAt, "2026-12-05T12:00:00.000Z");
  assert.deepEqual(structuredResult.timestamps.pageRetrievedAt, ["2026-12-05T12:01:00.000Z"]);
  assert.equal(structuredResult.sources[0].url, "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Atomics");
  const evidenceDisclosure = page.locator(".entity-chat-result-evidence");
  assert.equal(await evidenceDisclosure.count(), 1,
    "The evidence status and limitations must be surfaced in the originating chat transcript.");
  assert.match(await evidenceDisclosure.locator("summary").innerText(), /source metadata reviewed · claims unverified · retrieval-only/i);
  await expandDisclosure(evidenceDisclosure);
  assert.match(await evidenceDisclosure.innerText(), /Publisher claims were not independently verified/i);
  assert.match(await evidenceDisclosure.innerText(), /deterministic retrieval digest/i);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.locator('.entity-chat-message.is-assistant[data-task-id]:not([data-task-id=""])').last()
    .waitFor({ state: "attached" });
  const restoredStructuredResult = await readPersistedPublicResearchResult();
  assert.deepEqual(restoredStructuredResult, structuredResult,
    "The canonical result envelope and evidence boundary must survive conversation reload.");

  await expandDisclosure(trace);
  await trace.getByText(/task completed/i).first().waitFor({ state: "visible" });
  await trace.getByText(/capability progress/i).first().waitFor({ state: "visible" });
  assert.equal(researchSearchCalls, 1, "The initial public research stage runs exactly once.");
  assert.equal(researchPageCalls, 1, "Data Scout retrieves the selected page through the deterministic page-reader fixture.");
  const publicResearchDispatch = await readLatestTaskDispatch("general.public-web-research");
  assert.ok(publicResearchDispatch?.events.some((event) =>
    event.eventType === "step_started"
      && event.toolId === "entity-core-public-research"
      && event.agentId === "data-scout"),
  "Public research is executed by Data Scout's dedicated registered handler.");

  assert.ok(publicResearchDispatch?.events.some((event) =>
    event.eventType === "step_started"
      && event.toolId === "entity-core-public-research-risk-audit"
      && event.agentId === "risk-auditor"),
  "Risk Auditor must execute a separate dependency-gated public-evidence review step.");
  assert.ok(publicResearchDispatch?.events.some((event) =>
    event.eventType === "step_started"
      && event.toolId === "entity-core-public-research-synthesis"
      && event.agentId === "commander"),
  "Commander must execute a separate synthesis step after Risk Auditor.");
  assert.ok(publicResearchDispatch?.events.some((event) => event.eventType === "task_completed"),
    "The public research task must complete after the no-model retrieval report passes Risk review: "
      + JSON.stringify(publicResearchDispatch?.events.map((event) => event.eventType) ?? []));
  const searchCheckpoint = publicResearchDispatch?.checkpoints.find((item) => item.stageId === "public-search");
  assert.equal(searchCheckpoint?.output?.sources?.[0]?.pageStatus, "retrieved-unverified",
    "The browser test exercises captured page text, not a search-snippet-only record.");
  const riskCheckpoint = publicResearchDispatch?.checkpoints.find((item) => item.stageId === "evidence-ledger");
  assert.equal(riskCheckpoint?.agentId, "risk-auditor",
    "The persisted public-research evidence ledger must retain Risk Auditor ownership.");
  assert.equal(riskCheckpoint?.executorId, "entity-evidence-ledger");
  assert.equal(riskCheckpoint?.output?.audit?.sourceClaimsIndependentlyVerified, false,
    "Source metadata checks must not be represented as proof that external claims are true.");

  await trace.getByText(/task completed/i).first().waitFor({ state: "visible" });
  const eventTypes = await trace.locator("li .entity-chat-execution-trace-meta span").allTextContents();
  assert.ok(eventTypes.some((value) => value.includes("task planned")), "Trace records the original plan event.");
  assert.ok(eventTypes.some((value) => value.includes("task started")), "Trace records task start.");
  assert.ok(eventTypes.some((value) => value.includes("step started")), "Trace records executor start.");
  assert.ok(eventTypes.some((value) => value.includes("task completed")), "Trace records successful Risk-gated publication.");
  assert.ok(eventTypes.some((value) => value.includes("capability progress")), "Trace records in-handler checkpoints.");

  const recentActivity = page.locator(".entity-chat-recent-tasks");
  await recentActivity.waitFor({ state: "visible" });
  assert.match(await recentActivity.innerText(), /completed/i, "The task ledger preserves the completed research disposition.");

  await assertNoHorizontalOverflow();

  // The conversation and task trace must survive a same-profile page reload.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  const userRequestMessage = page.locator(".entity-chat-message.is-user").filter({
    hasText: "Search for mutex locks in programming and cite sources.",
  });
  await userRequestMessage.waitFor({ state: "visible" });
  assert.equal(await userRequestMessage.count(), 1, "The originating user request is present exactly once in the transcript.");
  const restoredTrace = page.locator('[aria-label="Task execution trace"]');
  await restoredTrace.waitFor({ state: "visible" });
  assert.equal(await restoredTrace.evaluate((element) => element.open), false,
    "Task details return to the compact default after reload.");
  await expandDisclosure(restoredTrace);
  const restoredEvents = await restoredTrace.locator("li .entity-chat-execution-trace-meta span").allTextContents();
  assert.ok(restoredEvents.some((value) => value.includes("task completed")), "The saved research task trace survives reload.");

  // Exercise the no-source path as a completed retrieval result. Even when
  // every candidate is withheld, the originating answer must retain the
  // search retrieval timestamp and the provider limitation.
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Search for empty-source-results in public research and cite sources.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const emptyResultAnswer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Data Scout did not retrieve any usable public source leads for this request\./ }).last();
  await emptyResultAnswer.waitFor({ state: "visible" });
  const emptyResultText = await emptyResultAnswer.innerText();
  assert.match(emptyResultText, /Public search results retrieved: 2026-12-05T12:02:00\.000Z/,
    "A successful search with no eligible links must still preserve the search timestamp.");
  assert.match(emptyResultText, /Research warning: .*All configured public search sources returned no eligible results\./s,
    "The originating answer must explain why no sources were available, including the provider warning.");
  assert.match(emptyResultText, /Source status: No usable public source records passed the available metadata checks\./,
    "The report must make the empty evidence set explicit.");
  assert.match(emptyResultText, /Evidence boundary:.*Source claims remain unverified/s,
    "The no-source report must retain the evidence boundary.");
  const emptyResultTrace = page.locator('[aria-label="Task execution trace"]').last();
  await emptyResultTrace.waitFor({ state: "visible" });
  await expandDisclosure(emptyResultTrace);
  await emptyResultTrace.getByText(/task completed/i).first().waitFor({ state: "visible" });
  const emptyResultDispatch = await readLatestTaskDispatch("general.public-web-research");
  const emptySearchCheckpoint = emptyResultDispatch?.checkpoints.find((item) => item.stageId === "public-search");
  assert.equal(emptySearchCheckpoint?.output?.retrievedAt, "2026-12-05T12:02:00.000Z",
    "The durable public-search checkpoint must preserve the top-level retrieval timestamp.");
  assert.equal(emptySearchCheckpoint?.output?.sources?.length, 0,
    "No malformed or absent source record may be invented.");
  assert.ok(emptyResultDispatch?.events.some((event) => event.eventType === "task_completed"),
    "A completed empty-source research task remains a terminal completed result.");
  assert.equal(researchSearchCalls, 2, "The empty-source scenario issues one additional search request.");
  assert.equal(researchPageCalls, 1, "No source page is requested when the search result set is empty.");


  // The zero-source result must remain visible in the same conversation after
  // reload, not only in the transient execution panel or checkpoint store.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  const restoredEmptyRequest = page.locator(".entity-chat-message.is-user").filter({
    hasText: "Search for empty-source-results in public research and cite sources.",
  });
  await restoredEmptyRequest.waitFor({ state: "visible" });
  assert.equal(await restoredEmptyRequest.count(), 1,
    "The zero-source request remains present exactly once after reload.");
  const restoredEmptyAnswer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Data Scout did not retrieve any usable public source leads for this request\./ }).last();
  await restoredEmptyAnswer.waitFor({ state: "visible" });
  const restoredEmptyText = await restoredEmptyAnswer.innerText();
  assert.match(restoredEmptyText, /Public search results retrieved: 2026-12-05T12:02:00\.000Z/,
    "The zero-source assistant answer retains the retrieval timestamp after reload.");
  assert.match(restoredEmptyText, /Research warning: .*All configured public search sources returned no eligible results\./s,
    "The provider limitation remains visible after reload.");
  assert.match(restoredEmptyText, /Source status: No usable public source records passed the available metadata checks\./,
    "The empty evidence status remains visible after reload.");
  assert.match(restoredEmptyText, /Evidence boundary:.*Source claims remain unverified/s,
    "The evidence boundary remains visible after reload.");
  const restoredEmptyTrace = page.locator('[aria-label="Task execution trace"]').last();
  await restoredEmptyTrace.waitFor({ state: "visible" });
  await expandDisclosure(restoredEmptyTrace);
  await restoredEmptyTrace.getByText(/task completed/i).first().waitFor({ state: "visible" });
  const restoredEmptyDispatch = await readLatestTaskDispatch("general.public-web-research");
  const restoredEmptyCheckpoint = restoredEmptyDispatch?.checkpoints.find((item) => item.stageId === "public-search");
  assert.equal(restoredEmptyCheckpoint?.output?.retrievedAt, "2026-12-05T12:02:00.000Z",
    "The restored durable checkpoint keeps the search timestamp.");
  assert.ok(restoredEmptyDispatch?.events.some((event) => event.eventType === "task_completed"),
    "The restored zero-source task remains terminal and completed.");

  // Structured HTTP failures must survive normalization and appear in the
  // originating conversation instead of being replaced by a generic status.
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Search for provider-unavailable in public research and explain the limitation.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const unavailableAnswer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "Public research unavailable (HTTP 503 (search_unavailable))" }).last();
  await unavailableAnswer.waitFor({ state: "visible" });
  const unavailableText = await unavailableAnswer.innerText();
  assert.ok(
    unavailableText.includes("All configured public search sources and the news-only fallback are unavailable."),
    "The server-provided explanation must be preserved in the originating answer.");
  assert.ok(
    unavailableText.includes("Use a direct public search link; no source result was retrieved."),
    "The owner must receive the available fallback guidance rather than a generic HTTP error.");
  assert.ok(
    unavailableText.includes("Source status: No usable public source records passed the available metadata checks."),
    "A provider failure must not be presented as a successful empty-source retrieval.");
  assert.match(unavailableText, /Evidence boundary:.*Source claims remain unverified/s);
  const unavailableTrace = page.locator('[aria-label="Task execution trace"]').last();
  await unavailableTrace.waitFor({ state: "visible" });
  await expandDisclosure(unavailableTrace);
  await unavailableTrace.getByText(/task completed/i).first().waitFor({ state: "visible" });
  const unavailableDispatch = await readLatestTaskDispatch("general.public-web-research");
  const unavailableCheckpoint = unavailableDispatch?.checkpoints.find((item) => item.stageId === "public-search");
  assert.equal(unavailableCheckpoint?.status, "failed",
    "The durable checkpoint must distinguish provider unavailability from a completed empty search.");
  assert.ok(unavailableDispatch?.events.some((event) => event.eventType === "task_completed"),
    "The bounded explanatory result must complete in the original chat turn.");
  assert.equal(researchSearchCalls, 3, "The unavailable-provider scenario issues one additional public-search request.");
  assert.equal(researchPageCalls, 1, "No source page is fetched when the search endpoint returns an unavailable outcome.");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  const restoredUnavailableAnswer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: "Public research unavailable (HTTP 503 (search_unavailable))" }).last();
  await restoredUnavailableAnswer.waitFor({ state: "visible" });
  assert.ok((await restoredUnavailableAnswer.innerText()).includes("All configured public search sources and the news-only fallback are unavailable."),
    "The real search failure reason remains visible after conversation reload.");

  // Use an ordinary conversational task to exercise no-model interruption
  // recovery separately; public research itself now completes from retrieved
  // evidence without requiring the local model.
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Explain what a mutex is in one paragraph.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const conversationTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(conversationTrace);
  await conversationTrace.getByText(/General conversation is waiting for an explicitly loaded local model/i).waitFor({ state: "visible" });
  await conversationTrace.getByText(/task waiting/i).last().waitFor({ state: "visible" });

  // Simulate a browser/app interruption after a durable checkpoint, then use
  // the explicit recovery control in the same originating conversation.
  const interrupted = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    const task = state?.tasks?.slice().reverse().find((item) => item.status === "waiting-for-input");
    if (!task) throw new Error("Could not find the waiting task to simulate interruption.");
    const previousDocumentSessionId = task.executionSessionId;
    if (typeof previousDocumentSessionId !== "string" || !previousDocumentSessionId.trim()) {
      throw new Error("The waiting task has no persisted document execution identity.");
    }
    // Model a hard page interruption while the task is running. The page reload
    // generates a new document identity, so startup must interrupt the prior run.
    task.status = "running";
    task.completedAt = null;
    task.updatedAt = new Date().toISOString();
    task.executionHeartbeatAt = task.updatedAt;
    task.summary = "Browser session stopped after a saved checkpoint.";
    task.resumeAttempts = task.resumeAttempts ?? 0;
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("entity-state", "readwrite");
      transaction.objectStore("entity-state").put({ key: "primary", state });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    return {
      taskId: task.taskId,
      traceId: task.traceId,
      conversationId: task.conversationId,
      evidenceMemoryIds: [...(task.evidenceMemoryIds ?? [])],
      executionSessionId: previousDocumentSessionId,
    };
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  // The note is hidden at narrow mobile widths. Wait for the durable state
  // transition itself, then assert the React recovery panel.
  await page.waitForFunction(async (taskId) => {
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
      return state?.tasks?.some((item) => item.taskId === taskId && item.status === "interrupted") === true;
    } finally {
      db.close();
    }
  }, interrupted.taskId, { timeout: 15_000 });
  const recoveryPanel = page.locator('[aria-label="Interrupted task recovery"]');
  await recoveryPanel.waitFor({ state: "visible" });
  await recoveryPanel.getByRole("button", { name: "Resume task", exact: true }).click();
  const recoveryTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(recoveryTrace);
  await recoveryTrace.getByText(/User explicitly resumed this interrupted task/i).waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const trace = document.querySelector('[aria-label="Task execution trace"]');
    const lastEvent = trace?.querySelector("ol > li:last-child .entity-chat-execution-trace-meta span");
    return (lastEvent?.textContent ?? "").includes("task waiting");
  });
  await page.locator(".entity-chat-recent-tasks").getByText(/waiting-for-input/i).waitFor({ state: "visible" });
  // Verify through the exact task ID returned by the interruption checkpoint.
  const persistedResume = await page.evaluate(async (taskId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const task = state?.tasks?.find((item) => item.taskId === taskId);
    const taskEvents = (state?.taskTrace ?? []).filter((event) => event.taskId === taskId);
    const orderedSequences = taskEvents.map((event) => event.sequence).filter(Number.isInteger);
    return task ? {
      taskId: task.taskId,
      traceId: task.traceId,
      conversationId: task.conversationId,
      status: task.status,
      resumeAttempts: task.resumeAttempts,
      evidenceMemoryIds: task.evidenceMemoryIds,
      matchingTaskCount: (state?.tasks ?? []).filter((item) => item.taskId === taskId).length,
      orderedSequences,
      checkpointStages: (task.capabilityCheckpoints ?? []).map((item) => ({
        stageId: item.stageId,
        status: item.status,
        inputFingerprint: item.inputFingerprint,
        evidenceMemoryIds: item.evidenceMemoryIds,
      })),
    } : null;
  }, interrupted.taskId);
  assert.ok(persistedResume, "The resumed task remains in the local task ledger.");
  assert.equal(persistedResume.taskId, interrupted.taskId, "Recovery keeps the original task ID.");
  assert.equal(persistedResume.traceId, interrupted.traceId, "Recovery keeps the original trace ID.");
  assert.equal(persistedResume.conversationId, interrupted.conversationId, "Recovery stays in the originating conversation.");
  assert.equal(persistedResume.status, "waiting-for-input", "The ordinary conversational request parks truthfully because no local model was loaded.");
  assert.equal(persistedResume.resumeAttempts, 1, "The explicit retry is counted.");
  assert.equal(persistedResume.matchingTaskCount, 1, "Recovery does not create a duplicate task record.");
  assert.ok(persistedResume.orderedSequences.every((value, index, all) => index === 0 || value > all[index - 1]),
    "Execution event sequence remains strictly increasing across recovery.");
  assert.deepEqual(persistedResume.evidenceMemoryIds, interrupted.evidenceMemoryIds, "Previously saved evidence links are preserved.");
  assert.ok(Array.isArray(persistedResume.checkpointStages),
    "The interrupted ordinary conversation retains its checkpoint collection.");
  assert.equal(researchSearchCalls, 3, "Recovering the separate conversation task must not issue an additional public search.");

  // A new conversation must not display another conversation's execution events.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.locator('[aria-label="Task execution trace"]').count(), 0,
    "A new conversation must not inherit another conversation's trace.");

  // Finance & News uses the same Entity Core entry point and returns a
  // timestamped source report without requiring a local model.
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Research recent RBI monetary policy news and explain the likely economic transmission channels.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const financeTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(financeTrace);
  try {
    await financeTrace.getByText(/Finance & News report was saved to the originating conversation/i)
      .waitFor({ state: "visible", timeout: 15_000 });
  } catch (error) {
    const taskTree = await page.evaluate(async () => {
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
        const parent = [...(state?.tasks ?? [])].reverse().find((item) =>
          item.capabilityId === "finance-news.direct-research" && !item.parentTaskId);
        if (!parent) return { parent: null };
        const ids = new Set([parent.taskId, ...(parent.childTaskIds ?? [])]);
        return {
          parent: {
            taskId: parent.taskId,
            traceId: parent.traceId,
            status: parent.status,
            summary: parent.summary,
            childTaskIds: parent.childTaskIds ?? [],
            checkpoints: (parent.capabilityCheckpoints ?? []).map((item) => ({
              stageId: item.stageId, status: item.status, summary: item.summary,
            })),
          },
          children: (state?.tasks ?? []).filter((item) => ids.has(item.taskId) && item.taskId !== parent.taskId)
            .map((item) => ({
              taskId: item.taskId, parentTaskId: item.parentTaskId, status: item.status, summary: item.summary,
              agentIds: item.executionPlan?.steps?.map((step) => step.agentId) ?? [],
              checkpoints: (item.capabilityCheckpoints ?? []).map((checkpoint) => ({
                stageId: checkpoint.stageId, status: checkpoint.status, summary: checkpoint.summary,
              })),
            })),
          events: (state?.taskTrace ?? []).filter((item) => ids.has(item.taskId)).slice(-45)
            .map((item) => ({
              taskId: item.taskId, eventType: item.orchestrationEventType ?? item.eventType,
              status: item.status, stepId: item.stepId, agentId: item.agentId,
              toolId: item.toolId, summary: item.summary,
            })),
          invocations: (state?.executionToolInvocations ?? []).filter((item) => ids.has(item.taskId))
            .map((item) => ({
              taskId: item.taskId, stepId: item.stepId, agentId: item.agentId, toolId: item.toolId,
              status: item.status, resultDisposition: item.resultDisposition, error: item.error,
            })),
          verifications: (state?.executionVerifications ?? []).filter((item) => ids.has(item.taskId))
            .map((item) => ({
              taskId: item.taskId, reviewedTaskId: item.reviewedTaskId,
              reviewScope: item.reviewScope, verificationStatus: item.verificationStatus,
            })),
        };
      } finally {
        db.close();
      }
    });
    const latestAssistant = await page.locator(".entity-chat-message.is-assistant").last().innerText().catch(() => "");
    throw new Error(
      "Finance & News browser acceptance did not reach its published task event. "
      + "Persisted task tree: " + JSON.stringify(taskTree)
      + " Latest assistant message: " + latestAssistant.slice(0, 1_200)
      + " Original wait error: " + (error instanceof Error ? error.message : String(error)),
    );
  }
  const financeAssistantMessage = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Finance & News research report/i });
  await financeAssistantMessage.waitFor({ state: "visible" });
  const financeAnswer = await financeAssistantMessage.last().innerText();
  assert.match(financeAnswer, /Finance & News research report/i, "Finance research returns its report in the same chat.");
  assert.equal(researchSearchCalls, 4, "The initial, empty-source, unavailable-provider, and Finance & News scenarios each use the public search adapter once.");
  const financeDispatch = await readLatestTaskDispatch("finance-news.direct-research");
  const financeScoutEvent = financeDispatch?.events.find((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-finance-news" && event.agentId === "data-scout");
  const financeRiskEvent = financeDispatch?.events.find((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-finance-news-risk-audit" && event.agentId === "risk-auditor");
  const financeCommanderEvent = financeDispatch?.events.find((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-finance-news-synthesis" && event.agentId === "commander");
  assert.ok(financeScoutEvent, "Data Scout collects Finance & News evidence as its own graph step.");
  assert.ok(financeRiskEvent, "Risk Auditor validates Finance & News source metadata as a dependent graph step.");
  assert.ok(financeCommanderEvent, "Commander synthesizes the report only after the Risk Auditor step.");
  assert.equal(financeDispatch.children.length, 2, "Commander delegates exactly two bounded direct specialist child tasks.");
  assert.ok(financeDispatch.children.some((child) =>
    child.taskId === financeScoutEvent.taskId && child.parentTaskId === financeDispatch.taskId),
  "Data Scout's step is persisted under its own direct child-task identity.");
  assert.ok(financeDispatch.children.some((child) =>
    child.taskId === financeRiskEvent.taskId && child.parentTaskId === financeDispatch.taskId),
  "Risk Auditor's step is persisted under a distinct direct child-task identity.");
  assert.notEqual(financeScoutEvent.taskId, financeRiskEvent.taskId,
    "Data Scout and Risk Auditor must have separate task identities.");
  assert.equal(financeCommanderEvent.taskId, financeDispatch.taskId,
    "Commander retains ownership of the parent task and synthesis step.");

  // UX Intelligence reviews explicit first-party observations without
  // claiming live-site inspection or accessibility conformance.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Review the UX of this product flow: A user opens the dashboard, selects a data source, grants read-only access, waits for a long-running research task, and returns to the same chat. Assess clarity, consent, accessibility, error recovery, loading states, and mobile navigation.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const uxTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(uxTrace);
  await uxTrace.getByText(/UX Intelligence prepared the six-dimension observation index/i).waitFor({ state: "visible" });
  const uxAssistantMessage = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /First-party experience review/i });
  await uxAssistantMessage.waitFor({ state: "visible" });
  const uxAnswer = await uxAssistantMessage.last().innerText();
  assert.match(uxAnswer, /UX|user experience|accessibility/i, "UX Intelligence returns its findings in the originating chat.");
  const uxDispatch = await readLatestTaskDispatch("general.first-party-experience-review");
  assert.ok(uxDispatch?.events.some((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-ux-review" && event.agentId === "ux-intelligence"),
  "UX review is dispatched through its scoped UX Intelligence adapter.");

  // Task history reads the local ledger and makes the device/profile boundary explicit.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Show my recent task history.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const historyTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(historyTrace);
  await historyTrace.getByText(/Task history report is ready for the originating conversation/i).waitFor({ state: "visible" });
  const historyAssistantMessage = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /Recent Entity Core activity/i });
  await historyAssistantMessage.waitFor({ state: "visible" });
  const historyAnswer = await historyAssistantMessage.last().innerText();
  assert.match(historyAnswer, /Recent Entity Core activity/i);
  assert.match(historyAnswer, /local task records only/i);
  const historyDispatch = await readLatestTaskDispatch("general.local-evidence-memory");
  assert.ok(historyDispatch?.events.some((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-task-history" && event.agentId === "commander"),
  "Task history is dispatched through its scoped local-ledger adapter.");

  // Local documents stay in this browser profile. After interruption, the
  // original file must be explicitly reattached before the task can resume.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  const documentBytes = Buffer.from(
    "Project update: API migration is in progress. The rollback plan is incomplete. Customer communication has no assigned owner. Release approval is on hold until both risks have named owners.",
    "utf8",
  );
  const uploadFile = {
    name: "meeting-notes.txt",
    mimeType: "text/plain",
    buffer: documentBytes,
  };
  await page.locator("input.entity-chat-file-input").setInputFiles(uploadFile);
  await page.locator(".entity-chat-pending-files").getByText("meeting-notes.txt").waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "Message Entity Core" })
    .fill("Summarize the attached meeting notes and identify unresolved risks.");
  await page.getByRole("button", { name: "Send ↑", exact: true }).click();
  const documentTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(documentTrace);
  await documentTrace.getByText(/This request is waiting for an explicitly loaded local model/i).waitFor({ state: "visible" });
  // Wait until the user-facing request has fully left its submit callback before simulating a browser crash.
  await page.waitForFunction(() => {
    const composer = document.querySelector('textarea[aria-label="Message Entity Core"]');
    const button = document.querySelector(".entity-chat-send");
    return composer instanceof HTMLTextAreaElement && !composer.disabled
      && button instanceof HTMLButtonElement && button.textContent?.trim() === "Send ↑";
  }, null, { timeout: 30_000 });
  const localFileMessage = page.locator(".entity-chat-message.is-user").filter({ hasText: "meeting-notes.txt" });
  await localFileMessage.waitFor({ state: "visible" });
  assert.equal(await localFileMessage.locator(".entity-chat-attachment").count(), 1,
    "The originating chat records the locally analyzed attachment.");

  const interruptedDocument = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    const task = [...(state?.tasks ?? [])].reverse().find((item) => item.capabilityId === "general.local-document-analysis");
    if (!task) throw new Error("The local document task was not persisted.");
    if (task.status !== "waiting-for-input") {
      throw new Error("The local-document request had not settled before the interruption simulation: " + task.status);
    }
    task.status = "running";
    task.completedAt = null;
    task.updatedAt = new Date().toISOString();
    task.executionHeartbeatAt = task.updatedAt;
    task.summary = "Browser session stopped after local document intake.";
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("entity-state", "readwrite");
      transaction.objectStore("entity-state").put({ key: "primary", state });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    return {
      taskId: task.taskId,
      traceId: task.traceId,
      conversationId: task.conversationId,
      capabilityId: task.capabilityId,
      executionPlanPresent: Boolean(task.executionPlan),
      resumeAttempts: task.resumeAttempts ?? 0,
      coordinationMessageId: task.coordinationMessageId ?? null,
      linkedMissionId: task.linkedMissionId ?? null,
    };
  });
  // Create a newer empty chat after the interrupted task has been persisted. On reload,
  // the task conversation is deliberately no longer the newest history row.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  const newerConversationId = await page.locator(".entity-chat").getAttribute("data-active-conversation-id");
  assert.ok(newerConversationId && newerConversationId !== interruptedDocument.conversationId,
    "A newer empty conversation must be active before reload.");
  await page.waitForFunction(async ({ taskConversationId, newerConversationId }) => {
    const opening = indexedDB.open("darkfinmo-conversations", 1);
    const db = await new Promise((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const conversations = await new Promise((resolve, reject) => {
      const request = db.transaction("conversations", "readonly").objectStore("conversations").getAll();
      request.onsuccess = () => { resolve(request.result ?? []); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    });
    const taskConversation = conversations.find((item) => item.conversationId === taskConversationId);
    const newerConversation = conversations.find((item) => item.conversationId === newerConversationId);
    const latest = [...conversations].sort((left, right) =>
      String(right.updatedAt ?? "").localeCompare(String(left.updatedAt ?? ""))
    )[0];
    return Boolean(taskConversation && newerConversation
      && latest?.conversationId === newerConversationId
      && Date.parse(newerConversation.updatedAt) >= Date.parse(taskConversation.updatedAt));
  }, { taskConversationId: interruptedDocument.conversationId, newerConversationId }, { timeout: 30_000 });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  // The chat shell and composer can render before the independent history
  // and task-ledger hydration effects finish. Wait for the original transcript
  // and the startup recovery transition before asserting on their combined UI.
  await page.waitForFunction(() => {
    const composer = document.querySelector('textarea[aria-label="Message Entity Core"]');
    return composer instanceof HTMLTextAreaElement && !composer.disabled;
  }, null, { timeout: 30_000 });
  const originalDocumentMessage = page.locator(".entity-chat-message.is-user").filter({
    hasText: "Summarize the attached meeting notes and identify unresolved risks.",
  });
  await originalDocumentMessage.waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(async (taskId) => {
    const opening = indexedDB.open("darkfinmo-entity-memory", 4);
    const db = await new Promise((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return state?.tasks?.some((task) => task.taskId === taskId && task.status === "interrupted") ?? false;
  }, interruptedDocument.taskId, { timeout: 30_000 });
  const recoveryState = await page.evaluate(async (taskId) => {
    const opening = indexedDB.open("darkfinmo-entity-memory", 4);
    const db = await new Promise((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const task = (state?.tasks ?? []).find((item) => item.taskId === taskId);
    const chat = document.querySelector(".entity-chat");
    return {
      status: task?.status ?? null,
      conversationId: task?.conversationId ?? null,
      executionPlanPresent: Boolean(task?.executionPlan),
      capabilityId: task?.capabilityId ?? null,
      resumeAttempts: task?.resumeAttempts ?? 0,
      coordinationMessageId: task?.coordinationMessageId ?? null,
      linkedMissionId: task?.linkedMissionId ?? null,
      activeConversationId: chat?.getAttribute("data-active-conversation-id") ?? null,
      interruptedRecoveryCount: chat?.getAttribute("data-interrupted-recovery-count") ?? null,
    };
  }, interruptedDocument.taskId);
  assert.equal(recoveryState.status, "interrupted", "The interrupted task remains in the durable local ledger.");
  assert.equal(recoveryState.conversationId, interruptedDocument.conversationId, "The original task remains bound to its originating conversation.");
  assert.equal(recoveryState.activeConversationId, interruptedDocument.conversationId, "The reloaded chat must display the task's originating conversation.");
  assert.equal(recoveryState.executionPlanPresent, true, "Resume is allowed only when the saved execution plan is present.");
  assert.equal(recoveryState.capabilityId, "general.local-document-analysis");
  assert.equal(recoveryState.resumeAttempts < 3, true, "The task must remain within the resume-attempt limit.");
  assert.equal(recoveryState.coordinationMessageId, null, "An unrelated Commander handoff must not be shown in local recovery.");
  assert.equal(recoveryState.linkedMissionId, null, "A delegated mission must not be shown as a local interrupted task.");
  assert.equal(Number(recoveryState.interruptedRecoveryCount) > 0, true,
    "React must project the eligible durable task into the active conversation's recovery list. State: " + JSON.stringify(recoveryState));
  const documentRecovery = page.locator('[aria-label="Interrupted task recovery"]');
  await documentRecovery.waitFor({ state: "visible", timeout: 15_000 });
  const documentRecoveryItem = documentRecovery.locator(".entity-chat-task-recovery-item")
    .filter({ hasText: "Summarize the attached meeting notes" });
  await documentRecoveryItem.waitFor({ state: "visible" });
  assert.match(await documentRecoveryItem.innerText(), /Reattach the original local file\(s\) before resuming/i);
  const resumeDocumentButton = documentRecoveryItem.locator("button");
  await assert.equal(await resumeDocumentButton.isDisabled(), true,
    "Resume stays disabled while the original local file is missing.");
  await page.locator("input.entity-chat-file-input").setInputFiles(uploadFile);
  await page.locator(".entity-chat-pending-files").getByText("meeting-notes.txt").waitFor({ state: "visible" });
  await page.waitForFunction((taskIdPrefix) => {
    const panel = document.querySelector('[aria-label="Interrupted task recovery"]');
    const item = [...(panel?.querySelectorAll(".entity-chat-task-recovery-item") ?? [])]
      .find((candidate) => candidate.textContent?.includes("Previous task " + taskIdPrefix));
    return item?.querySelector('button[aria-label="Resume task"], button')?.disabled === false;
  }, interruptedDocument.taskId.slice(0, 14));
  await resumeDocumentButton.click();
  const resumedDocumentTrace = page.locator('[aria-label="Task execution trace"]');
  await expandDisclosure(resumedDocumentTrace);
  await resumedDocumentTrace.getByText(/User explicitly resumed this interrupted task/i).waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const trace = document.querySelector('[aria-label="Task execution trace"]');
    const lastEvent = trace?.querySelector("ol > li:last-child .entity-chat-execution-trace-meta span");
    return (lastEvent?.textContent ?? "").includes("task waiting");
  });
  const resumedDocument = await page.evaluate(async (taskId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const task = (state?.tasks ?? []).find((item) => item.taskId === taskId);
    return task ? {
      taskId: task.taskId,
      traceId: task.traceId,
      conversationId: task.conversationId,
      status: task.status,
      resumeAttempts: task.resumeAttempts,
      count: (state?.tasks ?? []).filter((item) => item.taskId === taskId).length,
    } : null;
  }, interruptedDocument.taskId);
  assert.ok(resumedDocument, "The resumed document task remains in the task ledger.");
  assert.equal(resumedDocument.taskId, interruptedDocument.taskId);
  assert.equal(resumedDocument.traceId, interruptedDocument.traceId);
  assert.equal(resumedDocument.conversationId, interruptedDocument.conversationId);
  assert.equal(resumedDocument.status, "waiting-for-input");
  assert.equal(resumedDocument.resumeAttempts, 1);
  assert.equal(resumedDocument.count, 1, "Reattachment resumes the original task without duplicating it.");
  const documentDispatch = await readLatestTaskDispatch("general.local-document-analysis");
  assert.ok(documentDispatch?.events.some((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-local-documents" && event.agentId === "data-scout"),
  "Data Scout executes local-file intake as its own graph step.");
  assert.ok(documentDispatch?.events.some((event) =>
    event.eventType === "step_started" && event.toolId === "entity-core-local-documents-synthesis" && event.agentId === "commander"),
  "Commander executes dependent document synthesis after Data Scout intake.");
  const documentCheckpoint = documentDispatch?.checkpoints.find((item) => item.stageId === "local-document-analysis");
  assert.equal(documentCheckpoint?.status, "completed", "Data Scout records a completed local-document intake checkpoint.");
  assert.equal(documentCheckpoint?.agentId, "data-scout", "The local-document intake checkpoint retains Data Scout ownership.");
  assert.match(documentCheckpoint?.summary ?? "", /Data Scout validated 1 local file/);
  assert.doesNotMatch(JSON.stringify(documentCheckpoint), /Project update: API migration is in progress/,
    "The durable checkpoint stores bounded file metadata, not local file contents.");

  // Two form submissions dispatched in the same JavaScript turn must be
  // serialized before React has a chance to render the busy state.
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.getByText("What are we working on?", { exact: true }).waitFor({ state: "visible" });
  const duplicatePrompt = "Explain what a database transaction is.";
  await page.getByRole("textbox", { name: "Message Entity Core" }).fill(duplicatePrompt);
  await page.evaluate(() => {
    const form = document.querySelector(".entity-chat-composer");
    if (!(form instanceof HTMLFormElement)) throw new Error("Entity Core composer form is missing.");
    form.requestSubmit();
    form.requestSubmit();
  });
  const duplicateAnswer = page.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /I have not invented an answer/i }).last();
  await duplicateAnswer.waitFor({ state: "visible" });
  assert.equal(
    await page.locator(".entity-chat-message.is-user").filter({ hasText: duplicatePrompt }).count(),
    1,
    "A rapid duplicate form submission must create one user transcript message.",
  );
  const duplicateTaskState = await page.evaluate(async (query) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 4);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
      request.onsuccess = () => resolve(request.result?.state ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const tasks = (state?.tasks ?? []).filter((task) =>
      task.query === query && task.capabilityId === "general.conversation-assistance"
    );
    return { count: tasks.length, status: tasks[0]?.status ?? null };
  }, duplicatePrompt);
  assert.deepEqual(duplicateTaskState, { count: 1, status: "waiting-for-input" },
    "Re-entrant submission creates one canonical task and preserves the explicit no-model wait state.");

  await assertNoHorizontalOverflow();
  // The browser Lock Manager must exclude a second tab for the same origin/task key.
  const browserLockApiType = await page.evaluate(() => typeof navigator.locks);
  assert.equal(browserLockApiType, "object",
    "The test browser must expose Web Locks so cross-tab task execution can fail closed safely.");
  const contenderPage = await context.newPage();
  contenderPage.setDefaultTimeout(15_000);
  await contenderPage.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await contenderPage.locator(".entity-chat").waitFor({ state: "visible" });
  const browserLockName = "darkfinmo:entity-core:browser-profile-execution";
  await page.evaluate(async (name) => {
    let release;
    let resolveReady;
    const hold = new Promise((resolve) => { release = resolve; });
    const ready = new Promise((resolve) => { resolveReady = resolve; });
    window.__releaseDarkFinMoRegressionLock = release;
    window.__darkFinMoRegressionLockRequest = navigator.locks.request(name, { mode: "exclusive" }, async (lock) => {
      resolveReady(Boolean(lock));
      await hold;
    });
    if (!(await ready)) throw new Error("The first browser tab could not acquire the test lock.");
  }, browserLockName);
  const contenderAcquired = await contenderPage.evaluate(async (name) =>
    navigator.locks.request(name, { mode: "exclusive", ifAvailable: true }, (lock) => Boolean(lock)),
  browserLockName);
  assert.equal(contenderAcquired, false, "A second tab must not acquire the shared browser-profile execution lock.");
  await page.evaluate(() => window.__releaseDarkFinMoRegressionLock());
  await page.evaluate(() => window.__darkFinMoRegressionLockRequest);
  const acquiredAfterRelease = await contenderPage.evaluate(async (name) =>
    navigator.locks.request(name, { mode: "exclusive", ifAvailable: true }, (lock) => Boolean(lock)),
  browserLockName);
  assert.equal(acquiredAfterRelease, true, "The browser profile may execute another task after its active tab releases the lock.");
  await contenderPage.close();

  // When task state cannot be durably committed, the chat must not dispatch a
  // capability executor or claim that a task is recoverable.
  const unavailableStoragePage = await context.newPage();
  let unavailableStorageResearchCalls = 0;
  await unavailableStoragePage.addInitScript(() => {
    const originalOpen = IDBFactory.prototype.open;
    Object.defineProperty(IDBFactory.prototype, "open", {
      configurable: true,
      writable: true,
      value: function (name, version) {
        if (name === "darkfinmo-entity-memory") {
          throw new DOMException("Simulated durable task storage failure.", "UnknownError");
        }
        return originalOpen.call(this, name, version);
      },
    });
  });
  await unavailableStoragePage.route("**/api/v1/research/search*", async (route) => {
    unavailableStorageResearchCalls += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ retrievedAt: "2026-12-05T12:00:00.000Z", results: [] }) });
  });
  await unavailableStoragePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await unavailableStoragePage.locator(".entity-chat").waitFor({ state: "visible" });
  const storageFailurePrompt = "Research a current public technology announcement.";
  await unavailableStoragePage.getByRole("textbox", { name: "Message Entity Core" }).fill(storageFailurePrompt);
  await unavailableStoragePage.getByRole("button", { name: "Send ↑", exact: true }).click();
  await unavailableStoragePage.locator(".entity-chat-message.is-assistant")
    .filter({ hasText: /cannot safely start or continue this task because durable browser storage is unavailable/i })
    .waitFor({ state: "visible" });
  assert.equal(unavailableStorageResearchCalls, 0,
    "Entity Core must not start research when the task state write did not commit to IndexedDB.");
  await unavailableStoragePage.close();

  assert.deepEqual(pageErrors, [], "Entity Core chat must not produce uncaught browser errors.");
  console.log("PASS: Entity Core cross-tab task exclusion, fail-closed durable persistence, general research/recovery, Finance & News graph, duplicate-submit suppression, UX review, local history and document recovery.");
} finally {
  await context.close();
  await browser.close();
}
