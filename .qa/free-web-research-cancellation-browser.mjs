import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.DARKFINMO_BASE_URL ?? "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(15_000);

let searchCalls = 0;
let pageCalls = 0;
let resolveFirstSearchStarted;
let resolvePageRecoveryStarted;
const firstSearchStarted = new Promise((resolve) => { resolveFirstSearchStarted = resolve; });
const pageRecoveryStarted = new Promise((resolve) => { resolvePageRecoveryStarted = resolve; });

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
  searchCalls += 1;
  if (searchCalls === 1) {
    resolveFirstSearchStarted();
    // Keep the first response pending long enough for the owner to stop it.
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
  try {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(searchPayload),
    });
  } catch {
    // Fetch cancellation may close the intercepted request before this fixture settles.
  }
});

await page.route("**/api/v1/research/page", async (route) => {
  pageCalls += 1;
  resolvePageRecoveryStarted();
  // The UI must suppress this late fixture response after the owner stops recovery.
  await new Promise((resolve) => setTimeout(resolve, 900));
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
  }
});

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  // On compact screens the workspace links live inside the inert mobile drawer.
  await page.locator("#menuBtn").click();
  await page.getByRole("button", { name: "Finance & News", exact: true }).click();
  await page.locator(".free-web-research").waitFor({ state: "visible" });

  const query = page.getByRole("textbox", { name: "Search the public web" });
  await query.fill("Free Web Research cancellation regression");
  await page.getByRole("button", { name: "Search free web", exact: true }).click();
  await firstSearchStarted;
  await page.getByRole("button", { name: "Stop public web search" }).click();
  await page.getByText("Search stopped. No partial results were added.", { exact: true }).waitFor({ state: "visible" });

  // Let the intercepted response settle and prove it cannot repopulate cancelled results.
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.equal(searchCalls, 1, "the first search should issue one request");
  assert.equal(await page.locator(".free-web-results").count(), 0,
    "a late search response must not create results after the owner stops the search");
  assert.equal(await page.locator(".free-web-error").count(), 0,
    "an owner cancellation must not be surfaced as a search error");

  // Run a second search to obtain a result, then stop the page import itself.
  await page.getByRole("button", { name: "Search free web", exact: true }).click();
  await page.locator(".free-web-result").waitFor({ state: "visible" });
  assert.equal(searchCalls, 2, "a later search must work normally after cancellation");

  await page.getByRole("button", { name: "Bring into analysis", exact: true }).click();
  await pageRecoveryStarted;
  await page.getByRole("button", { name: "Stop public page recovery" }).click();
  await page.getByText("Page recovery stopped. No page content was saved.", { exact: true }).waitFor({ state: "visible" });

  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.equal(pageCalls, 1, "the page recovery should issue one request");
  assert.equal(await page.locator(".free-web-recovered").count(), 0,
    "a late page response must not become recovered content after the owner stops recovery");
  assert.equal(await page.locator(".free-web-error").count(), 0,
    "an owner cancellation must not be surfaced as a page-recovery error");

  console.log("Free Web Research stop-search and stop-recovery browser regressions passed.");
} finally {
  await browser.close();
}
