import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.DARKFINMO_BASE_URL ?? "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(15_000);
await page.addInitScript(() => {
  const originalAddEventListener = EventTarget.prototype.addEventListener;
  window.__darkfinmoClickListenerRegistrations = [];
  window.__darkfinmoReactStopHandlerCalls = 0;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (type === "click") {
      const target = this;
      const targetName = target === window ? "window"
        : target === document ? "document"
        : target instanceof Element
          ? target.tagName.toLowerCase() + (target.id ? "#" + target.id : "")
          : Object.prototype.toString.call(target);
      window.__darkfinmoClickListenerRegistrations.push({
        target: targetName,
        capture: typeof options === "boolean" ? options : options?.capture === true,
        listenerType: typeof listener,
        listenerSource: typeof listener === "function" ? String(listener).slice(0, 180) : "object-listener",
      });
    }
    return originalAddEventListener.call(this, type, listener, options);
  };
});

let searchCalls = 0;
let pageCalls = 0;
let settledSearchResponseCount = 0;
let expectedSearchResponses = 0;
let holdMatchingSearchResponses = true;
let resolveFirstSearchStarted;
let resolvePageRecoveryStarted;
let releaseFirstSearchResponse;
let releasePageRecoveryResponse;
let resolveSearchResponsesSettled;
let resolvePageResponseSettled;
const firstSearchStarted = new Promise((resolve) => { resolveFirstSearchStarted = resolve; });
const pageRecoveryStarted = new Promise((resolve) => { resolvePageRecoveryStarted = resolve; });
const firstSearchResponseGate = new Promise((resolve) => { releaseFirstSearchResponse = resolve; });
const pageRecoveryResponseGate = new Promise((resolve) => { releasePageRecoveryResponse = resolve; });
const allSearchResponsesSettled = new Promise((resolve) => { resolveSearchResponsesSettled = resolve; });
const pageResponseSettled = new Promise((resolve) => { resolvePageResponseSettled = resolve; });

const searchResult = {
  title: "Cancellation regression public page",
  url: "https://example.test/cancellation-regression",
  snippet: "A deterministic public page used to verify recovery cancellation.",
  engine: "Playwright fixture",
  publishedDate: null,
  publicationDateStatus: "not_provided",
  retrievedAt: "2026-12-22T11:30:00.000Z",
};
const searchPayload = {
  query: "Free Web Research cancellation regression",
  provider: "Free public HTML search",
  searchNode: "Playwright fixture",
  retrievedAt: "2026-12-22T11:30:00.000Z",
  resultCount: 1,
  results: [searchResult],
  cache: { hit: false, ageSeconds: 0 },
  warning: "Deterministic browser fixture; not live publisher evidence.",
};

await page.route("**/api/v1/research/search**", async (route) => {
  const interceptedQuery = new URL(route.request().url()).searchParams.get("q");
  if (interceptedQuery !== "Free Web Research cancellation regression") {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...searchPayload, query: interceptedQuery ?? "", resultCount: 0, results: [] }),
    });
    return;
  }
  searchCalls += 1;
  if (holdMatchingSearchResponses) {
    resolveFirstSearchStarted();
    // Hold every request for this query until the owner has stopped the search.
    await firstSearchResponseGate;
  }
  try {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(searchPayload),
    });
  } catch {
    // Fetch cancellation may close the intercepted request before this fixture settles.
  } finally {
    settledSearchResponseCount += 1;
    if (expectedSearchResponses > 0 && settledSearchResponseCount >= expectedSearchResponses) {
      resolveSearchResponsesSettled();
    }
  }
});

await page.route("**/api/v1/research/page", async (route) => {
  pageCalls += 1;
  resolvePageRecoveryStarted();
  // The test releases this response only after the owner has stopped recovery.
  await pageRecoveryResponseGate;
  try {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        sourceUrl: searchResult.url,
        finalUrl: searchResult.url,
        canonicalUrl: searchResult.url,
        title: "Cancellation regression public page",
        description: "Deterministic response used only by the browser regression test.",
        publishedAt: null,
        headings: ["Cancellation"],
        text: "This deterministic fixture must not appear after the owner cancels page recovery.",
        wordCount: 14,
        paragraphCount: 1,
        paragraphs: ["This deterministic fixture must not appear after the owner cancels page recovery."],
        retrievedAt: "2026-12-22T11:31:00.000Z",
        contentType: "text/html",
        status: "extracted_unverified_public_page",
      }),
    });
  } catch {
    // The browser may already have aborted the page import request.
  } finally {
    resolvePageResponseSettled();
  }
});

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  // On compact screens the workspace links live inside the inert mobile drawer.
  await page.locator("#menuBtn").click();
  await page.getByRole("button", { name: "Finance & News", exact: true }).click();
  const researchPanel = page.locator(".page.active .free-web-research");
  await researchPanel.waitFor({ state: "visible" });

  const query = researchPanel.getByRole("textbox", { name: "Search the public web" });
  await query.fill("Free Web Research cancellation regression");
  await researchPanel.getByRole("button", { name: "Search free web", exact: true }).click();
  await firstSearchStarted;
  await researchPanel.evaluate((panel) => {
    const stopButton = panel.querySelector(".free-web-search-form button[aria-label='Stop public web search']");
    if (!(stopButton instanceof HTMLButtonElement)) throw new Error("Stop button was not mounted in the active research panel.");
    const reactPropsKey = Object.keys(stopButton).find((key) => key.startsWith("__reactProps$"));
    const reactProps = reactPropsKey ? stopButton[reactPropsKey] : null;
    if (!reactProps || typeof reactProps.onClick !== "function") throw new Error("React Stop handler was not available for instrumentation.");
    const originalOnClick = reactProps.onClick;
    reactProps.onClick = (...args) => {
      window.__darkfinmoReactStopHandlerCalls += 1;
      return originalOnClick(...args);
    };
    stopButton.dataset.darkfinmoNativeClickCount = "0";
    window.__darkfinmoStopEventTrace = [];
    const traceNodes = [
      ["window", window],
      ["document", document],
      ["research-root", panel.closest("#researchDeskMount")],
      ["page", panel.closest(".page")],
      ["panel", panel],
      ["form", stopButton.closest("form")],
      ["button", stopButton],
    ].filter((entry) => entry[1]);
    for (const [label, node] of traceNodes) {
      node.addEventListener("click", (event) => {
        window.__darkfinmoStopEventTrace.push({ label, phase: "capture", eventPhase: event.eventPhase, cancelBubble: event.cancelBubble });
      }, true);
      node.addEventListener("click", (event) => {
        window.__darkfinmoStopEventTrace.push({ label, phase: "bubble", eventPhase: event.eventPhase, cancelBubble: event.cancelBubble });
      });
    }
    stopButton.addEventListener("click", () => {
      stopButton.dataset.darkfinmoNativeClickCount = String(Number(stopButton.dataset.darkfinmoNativeClickCount) + 1);
    }, { capture: true });
  });
  await researchPanel.getByRole("button", { name: "Stop public web search" }).click();
  let stoppedStatusObserved = false;
  try {
    await researchPanel.locator(".free-web-status").first().getByText("Search stopped. No partial results were added.", { exact: true }).waitFor({ state: "visible", timeout: 5_000 });
    stoppedStatusObserved = true;
  } catch {
    // Capture the actual component state below before failing the regression.
  }
  const stopUiSnapshot = await researchPanel.evaluate((panel) => ({
    activePageId: panel.closest(".page")?.id ?? null,
    searchNotice: panel.querySelector(".free-web-status")?.textContent?.trim() ?? null,
    stopEventTrace: window.__darkfinmoStopEventTrace ?? [],
    reactStopHandlerCalls: window.__darkfinmoReactStopHandlerCalls ?? 0,
    clickListenerRegistrations: (window.__darkfinmoClickListenerRegistrations ?? []).filter((listener) =>
      listener.target === "document" || listener.target.includes("#researchDeskMount")),
    buttons: Array.from(panel.querySelectorAll(".free-web-search-form button")).map((button) => {
      const reactPropsKey = Object.keys(button).find((key) => key.startsWith("__reactProps$"));
      const reactProps = reactPropsKey ? button[reactPropsKey] : null;
      return {
        text: button.textContent?.trim() ?? "",
        ariaLabel: button.getAttribute("aria-label"),
        disabled: button.disabled,
        visible: button.getClientRects().length > 0 && getComputedStyle(button).visibility !== "hidden",
        nativeClickCount: Number(button.dataset.darkfinmoNativeClickCount ?? 0),
        reactOnClickType: typeof reactProps?.onClick,
        reactOnClickSource: typeof reactProps?.onClick === "function" ? String(reactProps.onClick).slice(0, 500) : null,
      };
    }),
  }));
  console.log("Free Web Research search stop UI:", JSON.stringify({ stoppedStatusObserved, ...stopUiSnapshot }));
  assert.equal(stopUiSnapshot.reactStopHandlerCalls, 1,
    "the native click must dispatch the mounted React onClick handler: " + JSON.stringify(stopUiSnapshot));
  assert.equal(stoppedStatusObserved, true,
    "a real browser click must publish the stopped notice: " + JSON.stringify(stopUiSnapshot));
  assert.ok(stopUiSnapshot.buttons.some((button) => button.text === "Search free web" && button.visible),
    "the stop action must return the active search form to its idle submit control: " + JSON.stringify(stopUiSnapshot));
  const searchNoticeAfterStop = stopUiSnapshot.searchNotice;
  assert.equal(searchNoticeAfterStop, "Search stopped. No partial results were added.");
  assert.equal(searchNoticeAfterStop, "Search stopped. No partial results were added.",
    "the stop handler must update the visible Free Web Research status");

  // Release every held response only after cancellation has reached the active UI.
  expectedSearchResponses = searchCalls;
  assert.ok(expectedSearchResponses >= 1, "the search request must reach the intercepted public endpoint");
  holdMatchingSearchResponses = false;
  releaseFirstSearchResponse();
  await allSearchResponsesSettled;
  await page.waitForTimeout(100);
  const cancelledSearchCallCount = searchCalls;
  assert.equal(await researchPanel.locator(".free-web-results").count(), 0,
    "a late search response must not create results after the owner stops the search");
  assert.equal(await researchPanel.locator(".free-web-error").count(), 0,
    "an owner cancellation must not be surfaced as a search error");

  // Run a second search to obtain a result, then stop the page import itself.
  await researchPanel.getByRole("button", { name: "Search free web", exact: true }).click();
  await researchPanel.locator(".free-web-result").waitFor({ state: "visible" });
  assert.equal(searchCalls, cancelledSearchCallCount + 1,
    "a later search must work normally after cancellation");

  await researchPanel.getByRole("button", { name: "Bring into analysis", exact: true }).click();
  await pageRecoveryStarted;
  await researchPanel.getByRole("button", { name: "Stop public page recovery" }).click();
  await page.waitForFunction(() => {
    const status = document.querySelector(".page.active .free-web-research .free-web-import-status .free-web-status");
    return status?.textContent?.trim() === "Page recovery stopped. No page content was saved.";
  });

  releasePageRecoveryResponse();
  await pageResponseSettled;
  await page.waitForTimeout(100);
  assert.ok(pageCalls >= 1, "the page recovery should issue at least one request");
  assert.equal(await researchPanel.locator(".free-web-recovered").count(), 0,
    "a late page response must not become recovered content after the owner stops recovery");
  assert.equal(await researchPanel.locator(".free-web-error").count(), 0,
    "an owner cancellation must not be surfaced as a page-recovery error");

  console.log("Free Web Research stop-search and stop-recovery browser regressions passed.");
} finally {
  await browser.close();
}
