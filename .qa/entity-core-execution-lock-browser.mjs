import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const firstPage = await context.newPage();
const secondPage = await context.newPage();

try {
  const [firstResponse, secondResponse] = await Promise.all([
    firstPage.goto(baseUrl, { waitUntil: "domcontentloaded" }),
    secondPage.goto(baseUrl, { waitUntil: "domcontentloaded" }),
  ]);
  assert.equal(firstResponse?.status(), 200, "The first same-origin tab must load.");
  assert.equal(secondResponse?.status(), 200, "The second same-origin tab must load.");

  const lockName = await firstPage.evaluate(async () => {
    const module = await import("/src/entity-core-execution-lock.mjs");
    const claim = await module.acquireEntityTaskExecutionLock({
      taskId: "browser-tab-active-task",
      traceId: "browser-tab-lock-acceptance",
    });
    window.__darkfinmoFirstProfileClaim = claim;
    return claim.name;
  });
  assert.equal(lockName, "darkfinmo:entity-core:browser-profile-execution");

  const competingTask = await secondPage.evaluate(async () => {
    const module = await import("/src/entity-core-execution-lock.mjs");
    try {
      await module.acquireEntityTaskExecutionLock({
        taskId: "browser-tab-competing-task",
        traceId: "browser-tab-lock-acceptance",
      });
      return { rejected: false, code: null };
    } catch (error) {
      return { rejected: true, code: error?.code ?? null };
    }
  });
  assert.deepEqual(competingTask, { rejected: true, code: "already_running" },
    "A second foreground task must fail closed while another tab owns the shared profile lane.");

  await secondPage.evaluate(async () => {
    const module = await import("/src/entity-core-execution-lock.mjs");
    window.__darkfinmoMaintenanceStatus = "queued";
    window.__darkfinmoMaintenancePromise = module.acquireEntityTaskExecutionLock(
      { taskId: "browser-tab-outbox-maintenance", traceId: "browser-tab-lock-acceptance" },
      undefined,
      { waitForAvailable: true },
    ).then((claim) => {
      window.__darkfinmoMaintenanceClaim = claim;
      window.__darkfinmoMaintenanceStatus = "acquired";
    }).catch((error) => {
      window.__darkfinmoMaintenanceStatus = "failed";
      window.__darkfinmoMaintenanceError = String(error?.message ?? error);
    });
    return true;
  });

  await secondPage.waitForFunction(() => window.__darkfinmoMaintenanceStatus === "queued");
  await secondPage.waitForTimeout(100);
  const statusWhileBusy = await secondPage.evaluate(() => window.__darkfinmoMaintenanceStatus);
  assert.equal(statusWhileBusy, "queued",
    "Maintenance must wait instead of entering while foreground work owns the profile lock.");

  await firstPage.evaluate(async () => {
    await window.__darkfinmoFirstProfileClaim.release();
  });
  await secondPage.waitForFunction(() => window.__darkfinmoMaintenanceStatus === "acquired",
    { timeout: 10_000 });
  await secondPage.evaluate(async () => {
    await window.__darkfinmoMaintenanceClaim.release();
  });

  const finalStatus = await secondPage.evaluate(() => window.__darkfinmoMaintenanceStatus);
  assert.equal(finalStatus, "acquired");
  console.log("PASS: cross-tab foreground exclusion and queued maintenance recovery share one Web Lock.");
} finally {
  await context.close();
  await browser.close();
}
