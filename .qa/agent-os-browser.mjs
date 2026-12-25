import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 960 },
  isMobile: false,
  hasTouch: true,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const pageErrors = [];
page.on("pageerror", error => pageErrors.push(error.message));

// Keep Agent OS and all other application workers real. Intercept only the
// shared WebLLM model worker so this browser test can stop a pending load
// without downloading model artifacts or requiring a physical GPU.
await page.addInitScript(() => {
  const NativeWorker = window.Worker;
  const modelWorkers = [];
  const workerMessages = [];
  function WorkerForModelCancellation(url, options) {
    if (!String(url).includes("browser-model-inference.worker")) {
      return new NativeWorker(url, options);
    }
    const listeners = new Map();
    const worker = {
      url: String(url),
      options,
      postedMessages: [],
      terminated: false,
      addEventListener(type, listener) {
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener(type, listener) {
        listeners.get(type)?.delete(listener);
      },
      postMessage(message) {
        this.postedMessages.push(message);
        workerMessages.push(message);
      },
      terminate() {
        this.terminated = true;
      },
    };
    Object.setPrototypeOf(worker, NativeWorker.prototype);
    modelWorkers.push(worker);
    return worker;
  }
  WorkerForModelCancellation.prototype = NativeWorker.prototype;
  Object.setPrototypeOf(WorkerForModelCancellation, NativeWorker);
  Object.defineProperty(window, "Worker", {
    configurable: true,
    writable: true,
    value: WorkerForModelCancellation,
  });
  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: {
      requestAdapter: async () => ({ features: new Set(["shader-f16"]) }),
    },
  });
  Object.defineProperty(navigator, "deviceMemory", {
    configurable: true,
    value: 8,
  });
  Object.defineProperty(navigator, "storage", {
    configurable: true,
    value: {
      estimate: async () => ({ quota: 100 * 1024 ** 3, usage: 0 }),
      persist: async () => true,
    },
  });
  Object.defineProperty(window, "__darkfinmoModelCancellationWorkers", { value: modelWorkers });
  Object.defineProperty(window, "__darkfinmoModelCancellationMessages", { value: workerMessages });
});

async function assertNoHorizontalOverflow(width) {
  await page.setViewportSize({ width, height: 844 });
  await page.waitForTimeout(300);
  const metrics = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll("body *")]
      .map(node => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          tag: node.tagName,
          id: node.id,
          className: typeof node.className === "string" ? node.className.slice(0, 100) : "",
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          overflowX: style.overflowX,
          text: (node.textContent || "").trim().slice(0, 80),
        };
      })
      .filter(item => item.width > 0 && item.right > viewport + 2)
      .sort((a, b) => b.right - a.right)
      .slice(0, 12);
    return {
      viewport,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      offenders,
      internalOverflow: [...document.querySelectorAll("body *")]
        .map(node => ({
          tag: node.tagName,
          id: node.id,
          className: typeof node.className === "string" ? node.className.slice(0, 100) : "",
          clientWidth: node.clientWidth,
          scrollWidth: node.scrollWidth,
        }))
        .filter(item => item.clientWidth > 0 && item.scrollWidth > item.clientWidth + 2)
        .slice(0, 12),
    };
  });
  assert.ok(
    metrics.document - metrics.viewport <= 2,
    "Unexpected horizontal overflow at " + width + "px: " + JSON.stringify(metrics),
  );
}

async function checkSeriousAccessibility(label) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = results.violations.filter(item => item.impact === "critical" || item.impact === "serious");
  assert.equal(
    serious.length,
    0,
    label + " has serious accessibility violations: " +
      JSON.stringify(serious.map(item => ({ id: item.id, impact: item.impact, nodes: item.nodes.length }))),
  );
}

try {
  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Built application must return HTTP 200.");
  await page.locator("#page-entity-core").waitFor({ state: "visible" });

  // Mission Control: connect only to the same-origin IndexedDB/Worker runtime.
  await page.locator('#sidebar .nav button[data-page="mission-control"]').click();
  await page.locator("#missionControlMount .mission-control").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Mission Control", exact: true }).waitFor({ state: "visible" });
  await page.locator(".mc-status.is-good").waitFor({ state: "visible" });
  assert.equal(
    await page.locator('#sidebar .nav button[data-page="mission-control"]').getAttribute("aria-current"),
    "page",
    "Mission Control must be the active navigation page.",
  );

  // A clean browser profile must start in Assist mode. The browser test then
  // explicitly opts in only to verify the toggle and no-model waiting state.
  await page.getByText("Assist mode · auto-run paused", { exact: true }).waitFor({ state: "visible" });
  const enableAutoRun = page.getByRole("button", { name: "Enable auto-run", exact: true });
  await enableAutoRun.waitFor({ state: "visible" });
  await enableAutoRun.click();
  await page.getByText("Autonomous finance mode enabled", { exact: true }).waitFor({ state: "visible" });
  const pauseAutoRun = page.getByRole("button", { name: "Pause auto-run", exact: true });
  await pauseAutoRun.waitFor({ state: "visible" });
  await page.getByText("Automatic mode is ready. Load and assign a browser-local model", { exact: false }).waitFor({ state: "visible" });
  await pauseAutoRun.click();
  await page.getByText("Assist mode · auto-run paused", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Enable auto-run", exact: true }).waitFor({ state: "visible" });

  const assignmentForm = page.locator(".mc-grid.two section.card").filter({ hasText: "Assign specialist work" }).locator("form");
  const assignmentSelects = assignmentForm.locator("select");
  await assignmentSelects.nth(1).selectOption("ux-intelligence");
  const taskTypeSelect = assignmentSelects.nth(2);
  assert.equal(await taskTypeSelect.locator('option[value="ux_audit"]').count(), 1,
    "UX Intelligence must expose a dedicated UX review task type.");
  assert.equal(await taskTypeSelect.locator('option[value="news_research"]').count(), 1,
    "UX Intelligence must retain news research as a separate capability.");
  assert.match(await assignmentForm.locator("textarea").last().getAttribute("placeholder") || "", /uxObservations/,
    "UX review input must request only user-supplied UX observations.");
  await taskTypeSelect.selectOption("news_research");
  const newsInput = assignmentForm.locator("textarea").last();
  assert.match(await newsInput.inputValue(), /"requestType"\s*:\s*"public_news_search"/,
    "News research must prefill the bounded manual public-search task schema.");
  assert.match(await newsInput.getAttribute("placeholder") || "", /public_news_search/,
    "News research must show the public-search input contract.");
  assert.match(await newsInput.inputValue(), /Latest RBI policy/,
    "News research must provide a usable starter query.");

  const tabs = ["Mission Control", "Agents", "Agent Workspaces", "Agent Communication", "Model Centre", "Round Table", "Learning & Doctrine", "Execution Ledger", "Commissioning Evidence"];
  for (const tab of tabs) {
    assert.equal(await page.getByRole("tab", { name: tab, exact: true }).count(), 1, "Mission Control tab exists: " + tab);
  }

  await page.getByRole("tab", { name: "Agents", exact: true }).click();
  const agentNames = await page.locator(".mc-agent-card h2").allTextContents();
  assert.deepEqual(
    agentNames.map(name => name.trim()).sort(),
    ["Commander", "Data Scout", "Quant Strategist", "Risk Auditor", "UX Intelligence", "Evolution Agent"].sort(),
    "All six registered identities, including the advisory Evolution Agent, must render.",
  );

  const evolutionCard = page.locator(".mc-agent-card").filter({ has: page.getByRole("heading", { name: "Evolution Agent", exact: true }) });
  assert.equal(await evolutionCard.getByText("Advisory · governed review only", { exact: true }).count(), 1,
    "Evolution Agent must be labelled as advisory-only.");
  assert.equal(await evolutionCard.getByText("Execution access", { exact: true }).count(), 1);
  assert.equal(await evolutionCard.getByText("Disabled", { exact: true }).count(), 1,
    "Evolution Agent must not expose task execution.");
  assert.equal(await evolutionCard.getByRole("button", { name: "Open workspace", exact: true }).count(), 1,
    "Evolution Agent must retain access to its own private workspace.");
  assert.equal(await evolutionCard.getByRole("button", { name: "Run next task", exact: true }).count(), 0,
    "Evolution Agent must not be dispatchable from the Agents screen.");

  await page.getByRole("tab", { name: "Model Centre", exact: true }).click();
  await page.getByRole("heading", { name: "Shared Browser Model Centre", exact: true }).waitFor({ state: "visible" });
  assert.ok(
    (await page.locator(".mc-panel").innerText()).includes("One WebLLM worker and one selected model are shared by Entity Core and the five task-execution roles"),
    "Model Centre must disclose a single shared kernel.",
  );
  assert.equal(await page.getByRole("button", { name: "Download and load selected model", exact: true }).count(), 1,
    "Model loading remains an explicit user action.");

  // The owner must explicitly consent, start the load, and be able to stop it.
  // Only the shared WebLLM model worker is held; no model artifacts are fetched.
  await page.getByText(/WebGPU available/).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Download and load selected model", exact: true }).click();
  const modelDownloadConsent = page.getByRole("checkbox", {
    name: /I authorize downloading the complete pinned artifact set/,
  });
  await modelDownloadConsent.waitFor({ state: "visible" });
  await modelDownloadConsent.check();
  await page.getByRole("button", { name: "Download and load selected model", exact: true }).click();
  const stopModelLoad = page.getByRole("button", { name: "Stop model load", exact: true });
  await stopModelLoad.waitFor({ state: "visible" });
  await page.waitForFunction(() =>
    window.__darkfinmoModelCancellationWorkers?.length === 1
      && window.__darkfinmoModelCancellationMessages?.some((message) =>
        message?.type === "darkfinmo-browser-model-load"),
  );
  await stopModelLoad.click();
  await page.getByText(
    "Browser model loading stopped. No model was loaded; cached model files remain available.",
    { exact: true },
  ).waitFor({ state: "visible" });
  const modelCentrePanel = page.locator(".mc-panel").filter({
    has: page.getByRole("heading", { name: "Shared Browser Model Centre", exact: true }),
  }).first();
  assert.equal(await modelCentrePanel.locator(".mc-error").count(), 0,
    "Expected owner cancellation must not remain visible in Model Centre's red error slot.");
  const cancelledModelWorker = await page.evaluate(() => ({
    count: window.__darkfinmoModelCancellationWorkers?.length ?? 0,
    terminated: window.__darkfinmoModelCancellationWorkers?.[0]?.terminated ?? false,
    sentLoadRequest: window.__darkfinmoModelCancellationMessages?.some((message) =>
      message?.type === "darkfinmo-browser-model-load") ?? false,
  }));
  assert.equal(cancelledModelWorker.count, 1, "Only the shared model worker should be intercepted.");
  assert.equal(cancelledModelWorker.sentLoadRequest, true, "The UI must reach the real kernel's model-load request.");
  assert.equal(cancelledModelWorker.terminated, true, "Stop must terminate the pending shared model worker.");
  assert.equal(await page.getByRole("button", { name: "Stop model load", exact: true }).count(), 0,
    "The stop control must disappear after cancellation.");
  assert.equal(await page.getByText(/The browser model worker stopped unexpectedly/i).count(), 0,
    "Expected owner cancellation must not be rendered as a generic worker failure.");

  await page.getByRole("tab", { name: "Round Table", exact: true }).click();
  await page.getByRole("heading", { name: "Round Table Debate Engine", exact: true }).waitFor({ state: "visible" });
  assert.ok((await page.locator(".mc-panel").innerText()).toLowerCase().includes("staging only"),
    "Round Table decisions remain staging-only.");
  assert.equal(await page.getByRole("button", { name: "Start two-round debate", exact: true }).count(), 1,
    "Round Table requires a visible explicit action.");

  // Check mobile layout without running a mission, loading a model or dispatching a task.
  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);
  await checkSeriousAccessibility("Mission Control");

  // Entity Core: the conversation is the default home; specialist tools stay behind an explicit toggle.
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.waitForTimeout(300); // Let the mobile drawer transition return to its desktop layout.
  await page.locator('#sidebar .nav button[data-page="entity-core"]').first().evaluate((button) => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  });
  await page.locator("#entityCoreMount .entity-chat").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "New chat", exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.getByRole("textbox", { name: "Message Entity Core", exact: true }).count(), 1,
    "A conversational composer must be the default Entity Core screen.");
  assert.equal(await page.getByRole("button", { name: "Load local model", exact: true }).count(), 1,
    "The shared local model requires a visible user action.");
  assert.match(await page.locator("#entityCoreMount .entity-chat").innerText(), /this browser profile/i);
  const sourceInput = page.locator("#entityCoreMount .entity-chat-file-input");
  await sourceInput.setInputFiles({
    name: "example-review.ts",
    mimeType: "text/typescript",
    buffer: Buffer.from("export const greeting: string = 'hello';"),
  });
  const sourceAttachment = page.getByText("example-review.ts", { exact: true });
  await sourceAttachment.waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await sourceAttachment.count(), 1,
    "A bounded source-code attachment should be accepted as local text.");
  assert.match(await page.locator("#entityCoreMount .entity-chat").innerText(), /read in this browser/i);
  await page.getByRole("button", { name: "Remove example-review.ts", exact: true }).click();
  await page.getByRole("textbox", { name: "Message Entity Core", exact: true }).fill("Explain what a TypeScript interface does.");
  await page.getByRole("textbox", { name: "Message Entity Core", exact: true }).press("Enter");
  await page.getByText("I have your coding request, but a generative model is not loaded.", { exact: false }).waitFor({ state: "visible" });
  assert.equal(
    await page.locator("#entityCoreMount .entity-chat-message.is-assistant.is-streaming").count(),
    0,
    "A no-model wait state must not show task-progress text as if local generation were running.",
  );
  const codingResponse = await page.locator("#entityCoreMount .entity-chat-message.is-assistant").last().innerText();
  assert.match(codingResponse, /I have not generated code, executed code or changed files/);
  const chatActivity = await page.locator("#entityCoreMount .entity-chat").innerText();
  assert.match(chatActivity, /Recent activity/i);
  assert.match(chatActivity, /waiting-for-input/);
  assert.doesNotMatch(codingResponse, /Task [a-f0-9]{8,} · waiting-for-input/i,
    "Internal task IDs remain in task history, not repeated beside the answer.");
  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);
  await checkSeriousAccessibility("Entity Core chat");

  await page.getByRole("button", { name: "Open tools", exact: true }).click();
  await page.locator("#entityCoreMount .entity-console").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Universal Entity Core", exact: true }).waitFor({ state: "visible" });
  assert.equal(
    await page.locator('#sidebar .nav button[data-page="entity-core"]').first().getAttribute("aria-current"),
    "page",
    "Entity Core must be the active navigation page.",
  );
  await page.getByRole("heading", { name: "Ask Entity Core", exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.getByRole("button", { name: "Start independent operation", exact: true }).count(), 1,
    "Entity Core remains paused until a user explicitly starts it.");
  assert.equal(await page.getByRole("button", { name: "Download and load starter model", exact: true }).count(), 1,
    "The local model is not downloaded automatically.");
  const entityText = await page.locator("#entityCoreMount").innerText();
  assert.match(entityText, /read-only tools/i, "Entity Core discloses its read-only tool boundary.");
  assert.match(entityText, /only while this DarkFinMo page is open and visible/i, "Entity Core discloses its foreground lifecycle.");
  assert.doesNotMatch(entityText, /private local Ollama model/i, "Stale Ollama architecture copy must be absent.");
  assert.match(entityText, /Registered Entity Core skills/);
  assert.match(entityText, /Public research intake/);
  assert.match(entityText, /Local document review/);
  assert.match(entityText, /Read-only source-code review/);
  assert.match(entityText, /GitHub repository review/);
  assert.match(entityText, /Render service diagnostics/);
  assert.match(entityText, /Connect and select a repository/i,
    "GitHub repository skill must disclose its connection and resource-selection prerequisite.");
  assert.match(entityText, /Connect and select a service/i,
    "Render service skill must disclose its connection and resource-selection prerequisite.");
  assert.match(entityText, /Select both GitHub and Render resources/i,
    "Connected-app comparison must disclose that both read-only resources are required.");
  assert.match(entityText, /12 Handlers Registered/i,
    "The rendered skill registry must report its actual registered handler count.");

  assert.doesNotMatch(entityText, /Handler unavailable/i,
    "Every rendered skill must map to a registered handler.");
  assert.match(entityText, /Connected app comparison/);
  assert.match(entityText, /Evidence-linked synthesis/);
  assert.match(entityText, /Evidence-linked synthesis/);
  assert.match(entityText, /Task and trace review/);
  assert.match(entityText, /Finance & News handoff/);
  assert.match(entityText, /First-party experience review/);
  assert.match(entityText, /commander human review/);
  assert.match(entityText, /original upload/i);

  // The former UX Intelligence checklist is available as a user-supplied Entity Core skill.
  await page.locator("#entityExperienceObservation").fill(
    "The primary action button label is unclear. Keyboard focus and screen reader text are missing. " +
    "On mobile the responsive layout overflows. The loading state has no retry after an error. " +
    "Privacy consent and data retention are not explained. The source timestamp is stale and risk disclosure is missing."
  );
  await page.getByRole("button", { name: "Review experience ↗", exact: true }).click();
  await page.getByText("Experience coverage index completed.", { exact: false }).waitFor({ state: "visible" });
  const uxText = await page.locator("#entityCoreMount").innerText();
  assert.match(uxText, /UX coverage index/);
  assert.match(uxText, /Task clarity and next action/);
  assert.match(uxText, /Accessibility and input support/);
  assert.match(uxText, /Evidence, uncertainty and risk disclosure/);
  assert.match(uxText, /Mentioned/);
  assert.match(uxText, /raw input not stored/);
  assert.equal(await page.locator("#entityExperienceObservation").inputValue(), "",
    "Raw UX observations should clear after the coverage review is generated.");

  // Entity Core reads a selected Markdown file locally without model loading or upload.
  await page.locator("#entityLocalDocument").setInputFiles({
    name: "browser-local-note.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Browser-local note\n\nThis fixture must remain in the browser and be stored only as bounded local excerpts."),
  });
  await page.getByRole("button", { name: "Analyse selected file ↗", exact: true }).click();
  await page.getByText("Document read locally in this browser.", { exact: false }).waitFor({ state: "visible" });
  const documentTaskRow = page.locator(".entity-task-ledger > ul > li")
    .filter({ hasText: "Analyse the selected local document" }).first();
  const documentTrace = documentTaskRow.locator(".entity-task-trace");
  await documentTrace.waitFor({ state: "visible", timeout: 10_000 });
  assert.match(await documentTrace.innerText(), /Trace events/i,
    "The local-document task row must render its own trace events.");
  let documentText = await page.locator("#entityCoreMount").innerText();
  assert.match(documentText, /Browser-local document analysis/);
  assert.match(documentText, /Browser-local note/);
  assert.match(documentText, /Original file not uploaded/);
  assert.equal(await page.locator("#entityLocalDocument").evaluate(input => input.value), "",
    "The selected File reference must be released after local document processing.");
  assert.equal(await page.getByRole("button", { name: "Download and load starter model", exact: true }).count(), 1,
    "Local document parsing must not download the browser model.");

  // CSV uses the same bounded local parser and displays its dataset summary.
  await page.locator("#entityLocalDocument").setInputFiles({
    name: "browser-local-data.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("group,value\nA,10\nB,20"),
  });
  await page.getByRole("button", { name: "Analyse selected file ↗", exact: true }).click();
  await page.getByText("Document read locally in this browser.", { exact: false }).waitFor({ state: "visible" });
  documentText = await page.locator("#entityCoreMount").innerText();
  assert.match(documentText, /CSV document: browser-local-data\.csv/);
  assert.match(documentText, /Data rows: 2/);
  assert.match(documentText, /Columns: 2/);
  assert.match(documentText, /Original file not uploaded/);

  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);
  await checkSeriousAccessibility("Entity Core");

  await page.locator("#menuBtn").click();
  await page.getByRole("button", { name: "Connections", exact: true }).click();
  await page.getByRole("heading", { name: "Connections", exact: true }).waitFor({ state: "visible" });
  const connectionsText = await page.locator("#connectionsMount").innerText();
  assert.match(connectionsText, /GitHub/);
  assert.match(connectionsText, /Render/);
  assert.match(connectionsText, /Connect GitHub · unavailable/);
  assert.match(connectionsText, /Render connector unavailable/);
  assert.match(connectionsText, /GitHub tokens stay on the server and are never placed in chat or browser storage/);
  assert.match(connectionsText, /metadata only; no access tokens or credential values are stored in this registry/i);
  assert.match(connectionsText, /The key is submitted directly to the secure connector endpoint and never stored in chat or browser storage/);
  await assertNoHorizontalOverflow(390);
  await assertNoHorizontalOverflow(320);
  await checkSeriousAccessibility("Connections");

  assert.deepEqual(pageErrors, [], "Mission Control, Entity Core and Connections must not produce uncaught browser errors.");
  console.log("PASS: Mission Control runtime, five task agents plus advisory Evolution Agent, shared Model Centre, staging-only Round Table, paused Entity Core, read-only disclosure, 390px/320px layout, and serious accessibility checks.");
} finally {
  await context.close();
  await browser.close();
}
