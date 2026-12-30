import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const ownerAccountId = "11111111-1111-4111-8111-111111111111";
const virtualAuthId = "\0darkfinmo-recovery-controls-auth";

const authFixturePlugin = {
  name: "darkfinmo-recovery-controls-auth-fixture",
  enforce: "pre",
  resolveId(source, importer) {
    const normalizedImporter = (importer || "").replace(/\\/g, "/");
    if (source === "./auth-client" && normalizedImporter.endsWith("/src/entity-core-recovery-controls.tsx")) {
      return virtualAuthId;
    }
    return null;
  },
  load(id) {
    if (id !== virtualAuthId) return null;
    return [
      "export const authConfigured = true;",
      "export const neonClient = { auth: { getSession: async () => ({ data: { user: { id: \"" + ownerAccountId + "\" } }, error: null }) } };",
    ].join("\n");
  },
};

async function buildBrowserBundle(input) {
  const result = await viteBuild({
    configFile: false,
    logLevel: "error",
    root: process.cwd(),
    plugins: [react(), authFixturePlugin],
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
  assert.equal(chunks.length, 1, "The recovery-controls acceptance runtime must bundle as one browser module.");
  return chunks[0].code;
}

const runtimeSource = await buildBrowserBundle(".qa/entity-core-recovery-controls-runtime-entry.ts");
assert.match(runtimeSource, /Destination merge estimate/);
assert.match(runtimeSource, /previewEntityCoreAccountRecoveryMerge/);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  const acceptanceUrl = baseUrl + "/__darkfinmo-entity-core-recovery-controls__";
  await context.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset='utf-8'><title>Entity Core recovery controls acceptance</title></head><body><main id='root'></main></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200);
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  await page.evaluate(() => {
    const runtime = globalThis.__darkfinmoEntityCoreRecoveryControlsAcceptance;
    if (typeof runtime?.mount !== "function") throw new Error("Recovery controls acceptance runtime did not initialize.");
    runtime.mount(document.querySelector("#root"));
  });
  await page.getByRole("heading", { name: "Entity Core recovery", exact: true }).waitFor();

  const backup = await page.evaluate(async () => {
    const runtime = globalThis.__darkfinmoEntityCoreRecoveryControlsAcceptance;
    return runtime.seedAndCreateBackup();
  });
  assert.ok(backup.encrypted.length > 100, "An encrypted fixture backup must be created.");

  const file = {
    name: "darkfinmo-entity-core-recovery-preview.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup.encrypted, "utf8"),
  };
  await page.locator("#entity-core-recovery-file").setInputFiles(file);
  await page.locator("#entity-core-recovery-restore-passphrase").fill("incorrect preview passphrase");
  await page.getByRole("button", { name: "Inspect backup", exact: true }).click();
  const wrongPassphrase = page.getByRole("alert");
  await wrongPassphrase.waitFor();
  assert.match(await wrongPassphrase.innerText(), /could not be decrypted|check the passphrase/i);
  const stateAfterRejectedInspection = await page.evaluate(async () => {
    const state = await globalThis.__darkfinmoEntityCoreRecoveryControlsAcceptance.loadEntityState();
    return state.tasks.map((task) => ({ taskId: task.taskId, summary: task.summary }));
  });
  assert.deepEqual(stateAfterRejectedInspection, [{
    taskId: backup.destinationTaskId,
    summary: backup.destinationSummary,
  }], "A wrong passphrase must not change destination data.");

  await page.locator("#entity-core-recovery-restore-passphrase").fill(backup.passphrase);
  await page.getByRole("button", { name: "Inspect backup", exact: true }).click();
  const mergePreview = page.locator('[aria-label="Destination merge preview"]');
  await mergePreview.waitFor();
  const previewText = await mergePreview.innerText();
  assert.match(previewText, /1 tasks/);
  assert.match(previewText, /4 existing identity matches/);
  assert.match(previewText, /3 same-ID content conflicts/);
  assert.match(previewText, /tasks 1/);
  assert.match(previewText, /traceEvents 3/);
  assert.match(previewText, /traceEvents 2/);
  assert.match(previewText, /Existing destination records win/);
  assert.match(previewText, /Read-only preview under the profile lock/);
  await page.getByRole("button", { name: "Restore reviewed merge", exact: true }).waitFor();

  const stateAfterPreview = await page.evaluate(async () => {
    const state = await globalThis.__darkfinmoEntityCoreRecoveryControlsAcceptance.loadEntityState();
    return state.tasks.map((task) => ({ taskId: task.taskId, summary: task.summary }));
  });
  assert.deepEqual(stateAfterPreview, stateAfterRejectedInspection,
    "Inspecting a valid backup must not mutate the destination profile.");

  await page.getByRole("button", { name: "Restore reviewed merge", exact: true }).click();
  await page.getByText(/Added 1 tasks/i).waitFor();
  const restored = await page.evaluate(async () => {
    const state = await globalThis.__darkfinmoEntityCoreRecoveryControlsAcceptance.loadEntityState();
    return state.tasks.map((task) => ({
      taskId: task.taskId,
      summary: task.summary,
      status: task.status,
    }));
  });
  assert.deepEqual(restored.find((task) => task.taskId === backup.destinationTaskId), {
    taskId: backup.destinationTaskId,
    summary: backup.destinationSummary,
    status: "completed",
  }, "An existing same-ID local task must win over the conflicting backup copy.");
  assert.deepEqual(restored.find((task) => task.taskId === backup.importedTaskId), {
    taskId: backup.importedTaskId,
    summary: "New task from encrypted backup.",
    status: "completed",
  }, "A new backup task must be added after the owner confirms the reviewed merge.");
  assert.equal(restored.length, 2);
  assert.deepEqual(pageErrors, [], "The owner recovery UI must complete without uncaught browser errors.");
  console.log("PASS: real Entity Core owner recovery panel — wrong passphrase fail-closed, read-only destination merge preview, conflict disclosure, existing-local-wins merge and imported task persistence.");
} finally {
  await browser.close();
}
