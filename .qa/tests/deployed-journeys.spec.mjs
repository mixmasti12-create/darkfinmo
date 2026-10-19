import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function openApp(page) {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const response = await page.goto("/", { waitUntil: "load", timeout: 45_000 });
  expect(response, "The deployed homepage must return a document response").not.toBeNull();
  expect(response.status()).toBe(200);
  await expect(page.locator("#globalSearch")).toBeVisible();
  await expect(page.locator("#page-overview")).toHaveClass(/active/);
  await expect(page.locator("#sidebar .nav button[data-page='analysis']")).toBeVisible();
  return pageErrors;
}

async function navigateTo(page, testInfo, pageId) {
  const sidebar = page.locator("#sidebar");
  const navButton = page.locator('#sidebar .nav button[data-page="' + pageId + '"]');

  if (testInfo.project.name === "mobile-chromium") {
    const isOpen = await sidebar.evaluate((element) => element.classList.contains("open"));
    if (!isOpen) await page.locator("#menuBtn").click();
    await navButton.click();
    await expect(sidebar).not.toHaveClass(/open/);
  } else {
    await navButton.click();
  }

  await expect(page.locator("#page-" + pageId)).toHaveClass(/active/);
}

function expectNoPageErrors(pageErrors) {
  expect(pageErrors, "This user journey should not raise uncaught JavaScript exceptions").toEqual([]);
}

test("Market Explorer filters a known demo instrument and opens its analysis", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "markets");

  await page.locator("#marketFilter").fill("TCS");
  const analyzeButton = page.locator('#marketRows button[data-analyze="TCS"]');
  await expect(analyzeButton).toBeVisible();
  await analyzeButton.click();

  await expect(page.locator("#page-analysis")).toHaveClass(/active/);
  await expect(page.locator("#analysisSymbol")).toHaveValue("TCS");
  expectNoPageErrors(pageErrors);
});

test("One-Click Analysis abstains for an unresolved symbol", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "analysis");

  await page.locator("#analysisSymbol").fill("QA-UNKNOWN-9876");
  await page.locator("#analysisForm button[type='submit']").click();

  await expect(page.locator("#analysisResult")).toContainText("No verified mapping");
  await expect(page.locator("#analysisResult")).toContainText(
    "No quote, percentage move, price path, or forecast has been generated."
  );
  expectNoPageErrors(pageErrors);
});

test("paper-trading demo records a simulated order locally without a trade API call", async ({ page }, testInfo) => {
  const apiPosts = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "POST" && url.pathname.startsWith("/api/")) apiPosts.push(url.pathname);
  });

  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "paper");

  // The default demo account has ₹1,000, while one TCS share costs more in the fictional table.
  // Use the ₹100 fictional demo asset so this test validates successful local order recording.
  await page.locator("#paperSymbol").selectOption("DARKFINMO-DEMO");
  await page.locator("#paperSide").selectOption("BUY");
  await page.locator("#paperQty").fill("1");
  await page.locator("#paperForm button[type='submit']").click();

  await expect(page.locator("#paperOrderCount")).toHaveText("1");
  await expect(page.locator("#orderRows")).toContainText("DARKFINMO-DEMO");
  await expect(page.locator("#orderRows")).toContainText("BUY");
  await expect(page.locator("#orderRows")).toContainText("Simulated");
  expect(apiPosts, "Paper trading must not send an order to a live API").toEqual([]);
  expectNoPageErrors(pageErrors);
});

test("Portfolio Studio can add and remove a local watchlist item", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "portfolio");

  await page.locator("#watchSymbol").fill("QA-WATCH-TEST");
  await page.locator("#watchForm button[type='submit']").click();
  await expect(page.locator("#portfolioList")).toContainText("QA-WATCH-TEST");

  await page.locator('#portfolioList button[data-remove-watch="QA-WATCH-TEST"]').click();
  await expect(page.locator("#portfolioList")).not.toContainText("QA-WATCH-TEST");
  expectNoPageErrors(pageErrors);
});

test("Risk Center calculates position size from capital and stop distance", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "risk");

  await page.locator("#riskCapital").fill("1000");
  await page.locator("#riskPercent").fill("1");
  await page.locator("#riskEntry").fill("100");
  await page.locator("#riskStop").fill("95");
  await page.locator("#riskForm button[type='submit']").click();

  await expect(page.locator("#riskOutput")).toContainText("Risk budget: ₹10.00");
  await expect(page.locator("#riskOutput")).toContainText("Indicative maximum: 2 whole units");
  expectNoPageErrors(pageErrors);
});

test("Research Desk creates a Google-first search URL without scraping results", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.open = function (url) {
      window.__darkfinmoTestOpenedResearchUrl = String(url || "");
      return null;
    };
  });

  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "research");

  const query = "DarkFinmo validation research";
  await page.locator("#researchQuery").fill(query);
  await page.locator("#researchTimeRange").selectOption("month");
  await page.locator("#researchForm button[type='submit']").click();

  await expect(page.locator("#researchSearchStatus")).toContainText("Google Search opened");
  const openedUrl = await page.evaluate(() => window.__darkfinmoTestOpenedResearchUrl);
  expect(openedUrl).toContain("https://www.google.com/search");
  const parsedUrl = new URL(openedUrl);
  expect(parsedUrl.searchParams.get("q")).toBe(query);
  await expect(page.locator("#researchEngineLinks")).toContainText("Bing");
  expectNoPageErrors(pageErrors);
});

test("Agent Council and Learning Lab expose the demo boundary and record a frozen forecast", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "council");

  await expect(page.locator("#page-council")).toContainText("CEO decision brief");
  await expect(page.locator("#page-council")).toContainText("Judge review");

  await navigateTo(page, testInfo, "learning");
  await expect(page.locator("#page-learning")).toContainText("Self-learning is not active in this prototype");

  await page.locator("#forecastSymbol").fill("TCS");
  await page.locator("#forecastDirection").selectOption("up");
  await page.locator("#forecastProbability").fill("61");
  await page.locator("#forecastHorizon").selectOption({ label: "5 trading days" });
  await page.locator("#forecastNote").fill("Invalidate if the demo price falls below the stated stop.");
  await page.locator("#forecastForm button[type='submit']").click();

  await expect(page.locator("#learningRecorded")).toHaveText("1");
  await expect(page.locator("#forecastRows")).toContainText("TCS");
  await expect(page.locator("#forecastRows")).toContainText("Pending");
  expectNoPageErrors(pageErrors);
});


test("global search hands a known demo symbol to One-Click Analysis", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await page.locator("#symbolInput").fill("TCS");
  await page.locator("#globalSearch button[type='submit']").click();

  await expect(page.locator("#page-analysis")).toHaveClass(/active/);
  await expect(page.locator("#analysisSymbol")).toHaveValue("TCS");
  await expect(page.locator("#analysisResult")).toContainText("Illustrative instrument report");
  await expect(page.locator("#analysisResult")).toContainText("DEMO — NOT LIVE");
  await expect(page.locator("#analysisChart")).toBeVisible();
  expectNoPageErrors(pageErrors);
});

test("CSV history import validates, analyzes descriptively, and draws only supplied closes", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "analysis");

  const csv = [
    "timestamp,close",
    ...Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString() + "," + (100 + i))
  ].join("\n");
  await page.locator("#csvSymbol").fill("QA-HISTORY");
  await page.locator("#csvFile").setInputFiles({
    name: "qa-history.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8")
  });
  await page.locator("#previewCsv").click();
  await expect(page.locator("#csvImportStatus")).toContainText("CSV validated");
  await expect(page.locator("#csvPreview")).toContainText("20 observations");
  await expect(page.locator("#analyzeCsv")).toBeEnabled();

  await page.locator("#analyzeCsv").click();
  await expect(page.locator("#csvResult")).toContainText("Historical descriptive statistics");
  await expect(page.locator("#csvResult svg[role='img']")).toBeVisible();
  await expect(page.locator("#csvResult")).toContainText("No forecast");
  await expect(page.locator("#csvResult")).toContainText("source has not been independently verified");
  expectNoPageErrors(pageErrors);
});

test("CSV import rejects fewer than 20 rows before enabling analysis", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  await navigateTo(page, testInfo, "analysis");

  const csv = [
    "timestamp,close",
    ...Array.from({ length: 19 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString() + "," + (100 + i))
  ].join("\n");
  await page.locator("#csvFile").setInputFiles({
    name: "too-short.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8")
  });
  await page.locator("#previewCsv").click();

  await expect(page.locator("#csvImportStatus")).toContainText("At least 20");
  await expect(page.locator("#analyzeCsv")).toBeDisabled();
  expectNoPageErrors(pageErrors);
});

test("React theme label follows the topbar and settings toggles and persists across reload", async ({ page }, testInfo) => {
  const pageErrors = await openApp(page);
  const themeButton = page.locator("#themeBtn");

  await expect(themeButton).toHaveText("☼");
  await themeButton.click();
  await expect(page.locator("body")).toHaveClass(/light/);
  await expect(themeButton).toHaveText("☾");

  await page.reload({ waitUntil: "load", timeout: 45_000 });
  await expect(page.locator("body")).toHaveClass(/light/);
  await expect(themeButton).toHaveText("☾");

  await navigateTo(page, testInfo, "settings");
  await page.locator("#settingsTheme").click();
  await expect(page.locator("body")).not.toHaveClass(/light/);
  await expect(themeButton).toHaveText("☼");

  await page.reload({ waitUntil: "load", timeout: 45_000 });
  await expect(page.locator("body")).not.toHaveClass(/light/);
  await expect(themeButton).toHaveText("☼");
  expectNoPageErrors(pageErrors);
});

test("responsive shell has no horizontal page overflow at target widths", async ({ page }) => {
  const pageErrors = await openApp(page);
  for (const width of [360, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await expect(page.locator("#globalSearch")).toBeVisible();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, `Unexpected horizontal page overflow at ${width}px`).toBeLessThanOrEqual(width);
  }
  expectNoPageErrors(pageErrors);
});


test("Neon Auth sign-up, sign-out, and profile reads stay isolated per account", async ({ page }) => {
  const pageErrors = [];
  const browserConsoleErrors = [];
  const authResponses = [];
  const authRequestFailures = [];
  const dataApiErrorBodies = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserConsoleErrors.push(message.text().slice(0, 400));
  });
  page.on("response", async (response) => {
    const url = new URL(response.url());
    if (url.hostname.includes("neonauth.") || url.hostname.includes("apirest.")) {
      authResponses.push({ host: url.hostname, path: url.pathname, status: response.status() });
      if (url.hostname.includes("apirest.") && response.status() >= 400) {
        try { dataApiErrorBodies.push({ path: url.pathname, status: response.status(), body: (await response.text()).slice(0, 1200) }); }
        catch { dataApiErrorBodies.push({ path: url.pathname, status: response.status(), body: "response body unavailable" }); }
      }
    }
  });
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    if (url.hostname.includes("neonauth.") || url.hostname.includes("apirest.")) {
      authRequestFailures.push({ host: url.hostname, path: url.pathname, failure: request.failure()?.errorText || "unknown" });
    }
  });
  const response = await page.goto("/", { waitUntil: "load", timeout: 45_000 });
  expect(response).not.toBeNull();
  expect(response.status()).toBe(200);

  const suffix = randomUUID();
  const firstName = "QA Alpha " + suffix.slice(0, 8);
  const secondName = "QA Beta " + suffix.slice(0, 8);
  const firstEmail = "darkfinmo-qa-alpha-" + suffix + "@example.com";
  const secondEmail = "darkfinmo-qa-beta-" + suffix + "@example.com";
  const password = "DfmoQA-" + randomUUID() + "-9A!";

  await page.locator("#accountButton").click();
  await expect(page.locator("#accountPopover")).toBeVisible();
  await expect(page.locator("#accountForm")).toBeVisible();
  await page.locator(".accountModeSwitch .accountTextButton").click();
  await expect(page.locator("#accountName")).toBeVisible();

  await page.locator("#accountName").fill(firstName);
  await page.locator("#accountEmail").fill(firstEmail);
  await page.locator("#accountPassword").fill(password);
  await page.locator("#accountForm button[type='submit']").click();

  await page.waitForTimeout(1_500);
  const firstProfileText = await page.locator("#accountProfile").textContent().catch(() => null);
  if (firstProfileText !== "Private profile: " + firstName) {
    console.log("NEON_AUTH_DIAGNOSTICS=" + JSON.stringify({
      accountError: await page.locator(".accountError").textContent().catch(() => null),
      accountStatus: await page.locator(".accountStatus").textContent().catch(() => null),
      accountProfile: firstProfileText,
      accountFormVisible: await page.locator("#accountForm").isVisible().catch(() => false),
      browserConsoleErrors,
      authResponses,
      authRequestFailures,
      dataApiErrorBodies
    }));
  }
  await expect(page.locator("#accountProfile")).toContainText("Private profile: " + firstName, { timeout: 2_000 });
  await expect(page.locator(".accountStatus")).toContainText("Account created and private profile saved.");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator("#accountForm")).toBeVisible();
  await expect(page.locator("#accountProfile")).toHaveCount(0);
  // Sign-out leaves the panel in sign-up mode, so the next account still has a name field.
  await expect(page.locator("#accountName")).toBeVisible();
  await page.locator("#accountName").fill(secondName);
  await page.locator("#accountEmail").fill(secondEmail);
  await page.locator("#accountPassword").fill(password);
  await page.locator("#accountForm button[type='submit']").click();

  await expect(page.locator("#accountProfile")).toContainText("Private profile: " + secondName, { timeout: 30_000 });
  await expect(page.locator("#accountProfile")).not.toContainText(firstName);
  await expect(page.locator(".accountStatus")).toContainText("Account created and private profile saved.");
  expectNoPageErrors(pageErrors);
});
