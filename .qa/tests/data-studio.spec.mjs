import { test, expect } from "@playwright/test";

async function openDataStudio(page, testInfo) {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const response = await page.goto("/", { waitUntil: "load", timeout: 45_000 });
  expect(response).not.toBeNull();
  expect(response.status()).toBe(200);
  await expect(page.locator("#globalSearch")).toBeVisible();

  const nav = page.locator('#sidebar .nav button[data-page="data-studio"]');
  if (testInfo.project.name.startsWith("mobile-")) {
    const sidebar = page.locator("#sidebar");
    if (!(await sidebar.evaluate((element) => element.classList.contains("open")))) {
      await page.locator("#menuBtn").click();
    }
    await nav.click();
    await expect(sidebar).not.toHaveClass(/open/);
  } else {
    await nav.click();
  }
  await expect(page.locator("#page-data-studio")).toHaveClass(/active/);
  await expect(page.locator("#dataStudioMount")).toBeVisible();
  return pageErrors;
}

async function readDownload(download) {
  const stream = await download.createReadStream();
  let content = "";
  for await (const chunk of stream) content += chunk.toString("utf8");
  return content;
}

test("Data Studio profiles a local CSV, charts it, and exports metadata without raw values", async ({ page }, testInfo) => {
  const pageErrors = await openDataStudio(page, testInfo);
  const writes = [];
  page.on("request", (request) => {
    if (["POST", "PUT", "PATCH"].includes(request.method())) writes.push(request.url());
  });

  await expect(page.locator(".dataStudio")).toContainText("No API upload");
  const csv = [
    "date,revenue,units,segment,note",
    "2026-01-01,10,1,A,SECRET_VALUE",
    "2026-01-02,20,2,B,alpha",
    "2026-01-03,30,3,A,beta",
    "2026-01-04,40,4,B,gamma",
    "2026-01-05,1000,5,A,delta",
    "2026-01-06,60,,B,epsilon"
  ].join("\n");
  await page.locator('input[aria-label="Choose CSV dataset"]').setInputFiles({
    name: "scientific-observations.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8")
  });

  await expect(page.locator(".ds-status")).toContainText("Loaded 6 rows and 5 columns");
  await expect(page.locator(".ds-metric").nth(0)).toContainText("6");
  await expect(page.locator(".ds-metric").nth(1)).toContainText("5");
  await expect(page.locator(".ds-metric").nth(2)).toContainText("1");
  await expect(page.locator(".dataStudio")).toContainText("numeric");
  await expect(page.locator(".dataStudio")).toContainText("Potential IQR outliers: 1");
  await expect(page.locator(".dataStudio")).toContainText("Pearson correlation");

  await page.locator("#dsChartKind").selectOption("line");
  await expect(page.locator('svg[aria-label="Line chart in original row order"]')).toBeVisible();
  await page.locator("#dsChartKind").selectOption("scatter");
  await expect(page.locator('svg[aria-label="Scatter plot of selected numeric columns"]')).toBeVisible();

  const summaryPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export summary CSV" }).click();
  const summaryDownload = await summaryPromise;
  expect(summaryDownload.suggestedFilename()).toBe("darkfinmo-data-studio-summary.csv");

  const metadataPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export metadata JSON" }).click();
  const metadataDownload = await metadataPromise;
  expect(metadataDownload.suggestedFilename()).toBe("darkfinmo-data-studio-metadata.json");
  const metadata = await readDownload(metadataDownload);
  expect(metadata).not.toContain("SECRET_VALUE");
  expect(JSON.parse(metadata).privacy).toContain("no upload");
  expect(writes, "CSV import and analysis must not send data to server APIs").toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("SECRET_VALUE");
  expect(pageErrors).toEqual([]);
});

test("Data Studio rejects malformed and oversized files before analysis", async ({ page }, testInfo) => {
  const pageErrors = await openDataStudio(page, testInfo);
  const input = page.locator('input[aria-label="Choose CSV dataset"]');

  await input.setInputFiles({
    name: "malformed.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('a,b\n"unterminated,1', "utf8")
  });
  await expect(page.locator(".ds-status.error")).toContainText("ends inside a quoted field");
  await expect(page.locator(".ds-metric")).toHaveCount(0);

  await input.setInputFiles({
    name: "invalid-utf8.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([0x61, 0x2c, 0xff])
  });
  await expect(page.locator(".ds-status.error")).toContainText("valid UTF-8 encoding");
  await expect(page.locator(".ds-metric")).toHaveCount(0);

  await input.setInputFiles({
    name: "too-large.csv",
    mimeType: "text/csv",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 97)
  });
  await expect(page.locator(".ds-status.error")).toContainText("exceeds the 5 MiB limit");
  await expect(page.locator(".ds-metric")).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
