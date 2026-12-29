import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const coreSource = await readFile(resolve(process.cwd(), "src/browser-agent-os/core.ts"), "utf8");
const schemaVersionMatch = coreSource.match(/BROWSER_AGENT_OS_SCHEMA_VERSION\s*=\s*(\d+)/);
assert.ok(schemaVersionMatch, "The production Browser Agent OS schema version must be declared.");
const schemaVersion = Number(schemaVersionMatch[1]);
assert.ok(Number.isSafeInteger(schemaVersion) && schemaVersion >= 1,
  "The production Browser Agent OS schema version must be a positive integer.");

function chunksOf(result) {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBrowserBundle(input, format, name) {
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
        output: { format, name },
      },
    },
  });
  const chunks = chunksOf(result);
  assert.equal(chunks.length, 1, name + " must build to one self-contained browser chunk.");
  return chunks[0].code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "iife", "DarkFinMoQuotaFailureWorker"),
  buildBrowserBundle(".qa/browser-agent-runtime-entry.ts", "es", "DarkFinMoQuotaFailureRuntime"),
]);

const quotaInjection = "(() => {"
  + " const originalPut = IDBObjectStore.prototype.put; let injected = false;"
  + " Object.defineProperty(IDBObjectStore.prototype, 'put', { configurable: true, writable: true,"
  + " value: function (...args) {"
  + " if (!injected && this.name === 'agents') { injected = true;"
  + " throw new DOMException('Simulated Browser Agent OS storage quota exhaustion.', 'QuotaExceededError');"
  + " } return originalPut.apply(this, args); } }); })();";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  await context.addInitScript(({ source }) => {
    const NativeWorker = globalThis.Worker;
    class QuotaFailureWorker extends NativeWorker {
      constructor(_url, options) {
        const blob = new Blob([source], { type: "text/javascript" });
        const blobUrl = URL.createObjectURL(blob);
        super(blobUrl, options);
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true, writable: true, value: QuotaFailureWorker,
    });
  }, { source: quotaInjection + "\n" + workerSource });

  const acceptanceUrl = baseUrl + "/__darkfinmo-agent-os-quota-failure__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset='utf-8'><title>Agent OS quota recovery acceptance</title></head><body></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200);

  await page.addScriptTag({ content: runtimeSource, type: "module" });
  const initialization = await page.evaluate(async () => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    if (!runtime?.BrowserAgentOSClient) throw new Error("The production Browser Agent OS client bundle was not installed.");
    const client = new runtime.BrowserAgentOSClient();
    window.__darkfinmoQuotaFailureClient = client;
    try {
      await client.request("/health");
      return { rejected: false, error: null };
    } catch (error) {
      return { rejected: true, error: String(error?.message ?? error) };
    }
  });
  assert.equal(initialization.rejected, true,
    "Browser Agent OS initialization must reject when an agent seed write fails.");
  assert.match(initialization.error, /quota exhaustion|QuotaExceededError/i,
    "The worker must preserve a bounded explanation of the storage failure.");

  const state = await page.evaluate(async (version) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-agent-os-browser", version);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Could not open the Browser Agent OS database for rollback inspection."));
    });
    try {
      const names = Array.from(db.objectStoreNames);
      const transaction = db.transaction(names, "readonly");
      const completed = new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error ?? new Error("Rollback inspection transaction failed."));
        transaction.onabort = () => reject(transaction.error ?? new Error("Rollback inspection transaction aborted."));
      });
      const counts = await Promise.all(names.map((name) => new Promise((resolve, reject) => {
        const request = transaction.objectStore(name).count();
        request.onsuccess = () => resolve([name, request.result]);
        request.onerror = () => reject(request.error ?? new Error("Could not inspect Browser Agent OS store count."));
      })));
      await completed;
      return Object.fromEntries(counts);
    } finally {
      db.close();
    }
  }, schemaVersion);

  assert.ok(Object.keys(state).includes("agents") && Object.keys(state).includes("meta"),
    "The production Browser Agent OS schema must exist after the failed initialization attempt.");
  for (const [storeName, count] of Object.entries(state)) {
    assert.equal(count, 0,
      "A failed seed transaction must not leave partially initialized records in " + storeName + ".");
  }

  // The one-shot quota fault has now cleared. The same worker/client must be
  // able to retry initialization without requiring a full page reload.
  const recovered = await page.evaluate(async (version) => {
    const client = window.__darkfinmoQuotaFailureClient;
    const health = await client.request("/health");
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-agent-os-browser", version);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Could not reopen Browser Agent OS after its retry."));
    });
    try {
      const names = Array.from(db.objectStoreNames);
      const transaction = db.transaction(names, "readonly");
      const completed = new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error ?? new Error("Retried Browser Agent OS inspection failed."));
        transaction.onabort = () => reject(transaction.error ?? new Error("Retried Browser Agent OS inspection was aborted."));
      });
      const counts = await Promise.all(names.map((name) => new Promise((resolve, reject) => {
        const request = transaction.objectStore(name).count();
        request.onsuccess = () => resolve([name, request.result]);
        request.onerror = () => reject(request.error ?? new Error("Could not inspect retried Browser Agent OS state."));
      })));
      await completed;
      return { health, counts: Object.fromEntries(counts) };
    } finally {
      db.close();
    }
  }, schemaVersion);
  assert.equal(recovered.health.status, "ok",
    "The same Browser Agent OS worker must recover after the transient initialization failure.");
  assert.ok((recovered.counts.agents ?? 0) >= 6,
    "A successful in-place retry must seed the full permanent workforce.");
  assert.ok((recovered.counts.skills ?? 0) > 0 && (recovered.counts.workspaces ?? 0) > 0,
    "A successful in-place retry must seed skills and private workspaces.");
  assert.ok((recovered.counts.meta ?? 0) >= 2,
    "A successful in-place retry must commit schema and creator metadata.");

  assert.deepEqual(pageErrors, [], "Quota-aborted Browser Agent OS initialization must not produce uncaught page errors.");
  console.log("PASS: Browser Agent OS atomically rejects a synchronous quota failure with every store empty, then retries successfully in the same worker after the one-shot storage fault clears.");
} finally {
  await page.evaluate(() => window.__darkfinmoQuotaFailureClient?.dispose()).catch(() => undefined);
  await context.close();
  await browser.close();
}
