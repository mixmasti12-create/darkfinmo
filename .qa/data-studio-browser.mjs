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
  await page.getByRole("button", { name: "Scientist Lab" }).click();
  await page.locator("#page-scientist-lab").waitFor({ state: "visible" });
  await page.getByLabel("Research question (optional)").fill("Does visitor count help explain revenue?");
  await page.getByRole("button", { name: "Generate research report" }).click();
  await page.getByText("Research report generated locally. Review each evidence item and caveat.", { exact: true }).waitFor({ timeout: 10000 });
  await page.getByRole("heading", { name: "Research observations" }).waitFor();
  await page.getByRole("heading", { name: "Hypotheses to test" }).waitFor();
  await page.getByRole("heading", { name: "Evidence register" }).waitFor();

  const scientistAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    scientistAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Scientist Lab should have no WCAG 2.1 AA axe violations",
  );

  const [markdownDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report Markdown" }).click(),
  ]);
  assert.match(markdownDownload.suggestedFilename(), /sample-scientist-report\.md$/);

  const [jsonDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report JSON" }).click(),
  ]);
  assert.match(jsonDownload.suggestedFilename(), /sample-scientist-report\.json$/);

  await page.getByRole("button", { name: "Data Studio" }).click();
  await page.locator("#page-data-studio").waitFor({ state: "visible" });

  const csvRows = ["date,visitors,revenue,segment"];
  for (let index = 1; index <= 40; index += 1) {
    const date = new Date(Date.UTC(2026, 0, index)).toISOString().slice(0, 10);
    csvRows.push([date, index, 2 * index + 3, index <= 20 ? "low" : "high"].join(","));
  }
  const csv = csvRows.join("\n");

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

  await page.getByRole("button", { name: "ML Workbench" }).click();
  await page.locator("#page-ml-workbench").waitFor({ state: "visible" });
  await page.getByLabel("Task").selectOption("regression");
  await page.getByLabel("Target column").selectOption("revenue");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByText("Ridge linear regression", { exact: true }).waitFor();
  await page.getByText("Beats baseline on RMSE", { exact: true }).waitFor();

  const mlAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    mlAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "ML Workbench should have no WCAG 2.1 AA axe violations",
  );

  await page.getByLabel("Task").selectOption("classification");
  await page.getByLabel("Target column").selectOption("segment");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByText("Softmax logistic regression", { exact: true }).waitFor();
  await page.getByText("Beats baseline on macro F1", { exact: true }).waitFor();

  await page.getByLabel("Task").selectOption("forecast");
  await page.getByLabel("Target column").selectOption("revenue");
  await page.getByLabel("Time column (optional)").selectOption("date");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("rowheader", { name: "Drift (linear trend)" }).waitFor();

  const [experimentDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export experiment JSON" }).click(),
  ]);
  assert.match(experimentDownload.suggestedFilename(), /sample-experiment\.json$/);

  await page.getByRole("button", { name: "Data Studio" }).click();
  await page.locator("#page-data-studio").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Clear dataset" }).click();
  await page.getByRole("heading", { name: "Start with a dataset" }).waitFor();
  assert.equal(postRequests.length, 0, "Importing and modeling a local file must not send POST requests");

  await page.getByRole("button", { name: "Scientist Lab" }).click();
  await page.locator("#page-scientist-lab").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 390, height: 844 });
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(pageOverflow <= 2, "Scientist Lab should not cause horizontal page overflow on a mobile viewport");
  assert.deepEqual(pageErrors, [], "The browser should not report uncaught page errors");
  console.log("Data Studio browser smoke passed: local import, analysis, export, reset, mobile layout and WCAG scan.");
} finally {
  await context.close();
  await browser.close();
}
