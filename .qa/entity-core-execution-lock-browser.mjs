import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");

async function buildBrowserBundle(input) {
  const result = await viteBuild({
    configFile: false,
    logLevel: "error",
    root: process.cwd(),
    build: {
      write: false,
      minify: false,
      target: "es2022",
      rollupOptions: {
        input: resolve(process.cwd(), input),
        output: { format: "es" },
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunks = outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
  assert.equal(chunks.length, 1, "The Entity Core execution-lock helper must bundle as one browser module.");
  return chunks[0].code;
}

const runtimeSource = await buildBrowserBundle(".qa/entity-core-execution-lock-runtime-entry.ts");
assert.match(runtimeSource, /acquireEntityTaskExecutionLock/);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const firstPage = await context.newPage();
const secondPage = await context.newPage();

try {
  const acceptanceUrl = baseUrl + "/__darkfinmo-entity-core-execution-lock__";
  await context.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset='utf-8'><title>Entity Core execution lock acceptance</title></head><body></body></html>",
  }));
  const [firstResponse, secondResponse] = await Promise.all([
    firstPage.goto(acceptanceUrl, { waitUntil: "domcontentloaded" }),
    secondPage.goto(acceptanceUrl, { waitUntil: "domcontentloaded" }),
  ]);
  await Promise.all([
    firstPage.addScriptTag({ content: runtimeSource, type: "module" }),
    secondPage.addScriptTag({ content: runtimeSource, type: "module" }),
  ]);
  assert.equal(firstResponse?.status(), 200, "The first same-origin tab must load.");
  assert.equal(secondResponse?.status(), 200, "The second same-origin tab must load.");

  const lockName = await firstPage.evaluate(async () => {
    const module = globalThis.__darkfinmoEntityTaskExecutionLockAcceptance;
    if (typeof module?.acquireEntityTaskExecutionLock !== "function") throw new Error("The bundled Entity Core lock helper did not load.");
    const claim = await module.acquireEntityTaskExecutionLock({
      taskId: "browser-tab-active-task",
      traceId: "browser-tab-lock-acceptance",
    });
    window.__darkfinmoFirstProfileClaim = claim;
    return claim.name;
  });
  assert.equal(lockName, "darkfinmo:entity-core:browser-profile-execution");

  const competingTask = await secondPage.evaluate(async () => {
    const module = globalThis.__darkfinmoEntityTaskExecutionLockAcceptance;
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
    const module = globalThis.__darkfinmoEntityTaskExecutionLockAcceptance;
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
