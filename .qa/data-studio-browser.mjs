import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const baseURL = process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const postRequests = [];

page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("request", (request) => {
  if (request.method() === "POST") postRequests.push(request.url());
});

try {
  await page.goto(baseURL, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Data Studio" }).click();
  await page.locator("#page-data-studio").waitFor({ state: "visible" });

  const csv = [
    "date,visitors,revenue",
    "2026-01-01,10,100",
    "2026-01-02,20,250",
    "2026-01-03,15,180",
    "2026-01-04,30,400",
  ].join("\n");

  await page.locator("#ds-file").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.getByRole("button", { name: "Analyze dataset" }).click();
  await page.getByText("Analysis complete. Your file was processed locally and was not uploaded.", { exact: true }).waitFor({ timeout: 15000 });

  assert.equal(await page.getByRole("heading", { name: "Column profile" }).count(), 1);
  assert.equal(await page.getByRole("heading", { name: "Histogram chart" }).count(), 1);
  assert.ok(await page.getByText("visitors", { exact: true }).count() > 0);

  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    accessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Data Studio should have no WCAG 2.1 AA axe violations",
  );

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export summary CSV" }).click(),
  ]);
  assert.match(download.suggestedFilename(), /sample-summary\.csv$/);

  await page.getByRole("button", { name: "Clear dataset" }).click();
  await page.getByRole("heading", { name: "Start with a dataset" }).waitFor();
  assert.equal(postRequests.length, 0, "Importing and analyzing a local file must not send POST requests");

  await page.setViewportSize({ width: 390, height: 844 });
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(pageOverflow <= 2, "Data Studio should not cause horizontal page overflow on a mobile viewport");
  assert.deepEqual(pageErrors, [], "The browser should not report uncaught page errors");
  console.log("Data Studio browser smoke passed: local import, analysis, export, reset, mobile layout and WCAG scan.");
} finally {
  await context.close();
  await browser.close();
}
