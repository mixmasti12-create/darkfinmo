import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const agentIds = [
  "commander",
  "data-scout",
  "quant-strategist",
  "risk-auditor",
  "ux-intelligence",
  "evolution-agent",
];
const entryTypes = ["plan", "research_brief", "calculation_plan", "audit_checklist", "note", "decision"];
const privateMarker = "browser-agent-private-workspace-reload-acceptance-marker";

function chunksOf(result) {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBrowserBundle(input, name, format) {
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
  const entryChunk = chunksOf(result).find((chunk) => chunk.isEntry);
  assert.ok(entryChunk, name + " must produce a browser entry chunk.");
  assert.ok(entryChunk.code.length > 1000, name + " entry bundle must not be empty.");
  return entryChunk.code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "DarkFinMoWorkspaceWorker", "iife"),
  buildBrowserBundle(".qa/browser-agent-workspace-reload-entry.ts", "DarkFinMoWorkspaceRuntime", "es"),
]);

assert.match(workerSource, /BrowserAgentOSCore/, "The Worker bundle must contain the production Browser Agent OS IndexedDB core.");
assert.match(runtimeSource, /BrowserAgentOSClient/, "The runtime bundle must contain the production Browser Agent OS client.");

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  isMobile: false,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(25_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  await context.addInitScript(({ source }) => {
    const NativeWorker = globalThis.Worker;
    class AcceptanceWorker extends NativeWorker {
      constructor(_url, options) {
        const blobUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        super(blobUrl, options);
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      writable: true,
      value: AcceptanceWorker,
    });
  }, { source: workerSource });

  const acceptanceUrl = baseUrl + "/__darkfinmo-browser-private-workspace-reload__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>Browser Agent OS private workspace reload acceptance</title></head><body><main id=\"acceptance-root\"></main></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Chromium must load the isolated same-origin acceptance page.");
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const seeded = await page.evaluate(async ({ agentIds, entryTypes, privateMarker }) => {
    const bundle = window.__darkfinmoBrowserWorkspaceReload;
    if (!bundle) throw new Error("The Browser Agent OS workspace acceptance runtime was not installed.");
    const client = new bundle.BrowserAgentOSClient();
    const api = (path, method = "GET", body = {}) => client.request(path, method, body);
    try {
      const health = await client.health();
      if (health?.service !== "darkfinmo-agent-os-browser" || health?.mode !== "browser_local") {
        throw new Error("The production Browser Agent OS Worker did not initialize its browser-local IndexedDB runtime.");
      }

      const initial = await api("/workspaces");
      if (!Array.isArray(initial?.workspaces) || initial.workspaces.length !== agentIds.length) {
        throw new Error("All six Browser Agent OS private workspaces must initialize independently.");
      }
      const initializedAgentIds = initial.workspaces.map((item) => item.agentId).sort();
      if (JSON.stringify(initializedAgentIds) !== JSON.stringify([...agentIds].sort())) {
        throw new Error("The Browser Agent OS workspace registry does not contain the six canonical employee identities.");
      }

      const createdEntries = [];
      for (let index = 0; index < agentIds.length; index += 1) {
        const agentId = agentIds[index];
        const content = privateMarker + ":" + agentId + ":private-review-context";
        const entry = await api("/workspaces/entries", "POST", {
          agentId,
          entryType: entryTypes[index],
          title: "Private restart acceptance note for " + agentId,
          content,
        });
        if (entry?.agentId !== agentId || entry?.visibility !== "private" || entry?.content !== content) {
          throw new Error("Browser Agent OS did not save a private workspace entry for " + agentId + ".");
        }
        createdEntries.push(entry);
      }

      const workspaceViews = [];
      for (const agentId of agentIds) {
        const view = await api("/workspaces/" + encodeURIComponent(agentId));
        const ownEntries = view?.entries ?? [];
        if (ownEntries.length !== 1 || ownEntries[0].agentId !== agentId) {
          throw new Error("Workspace entry ownership was not isolated for " + agentId + ".");
        }
        if (ownEntries.some((entry) => entry.visibility !== "private")) {
          throw new Error("A Browser Agent OS workspace entry was not marked private for " + agentId + ".");
        }
        workspaceViews.push({
          agentId,
          workspaceId: view.workspace?.agentId,
          entryIds: ownEntries.map((entry) => entry.entryId),
        });
      }

      const trace = await api("/trace?limit=120");
      const traceContainsPrivateContent = JSON.stringify(trace?.trace ?? []).includes(privateMarker);
      if (traceContainsPrivateContent) {
        throw new Error("Private workspace entry content leaked into the shared Browser Agent OS trace ledger.");
      }

      await client.dispose();
      return {
        createdEntries,
        workspaceViews,
        traceContainsPrivateContent,
        expectedRegistryCount: initial.workspaces.length,
      };
    } catch (error) {
      client.dispose();
      throw error;
    }
  }, { agentIds, entryTypes, privateMarker });

  assert.equal(seeded.createdEntries.length, agentIds.length);
  assert.equal(seeded.workspaceViews.length, agentIds.length);
  assert.equal(seeded.traceContainsPrivateContent, false);

  // A full page reload terminates the original Worker; a new client must reopen the same IndexedDB database.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });

  const recovered = await page.evaluate(async ({ agentIds, expected, privateMarker }) => {
    const bundle = window.__darkfinmoBrowserWorkspaceReload;
    if (!bundle) throw new Error("The Browser Agent OS workspace runtime did not reload.");
    const client = new bundle.BrowserAgentOSClient();
    const api = (path, method = "GET", body = {}) => client.request(path, method, body);
    try {
      await client.health();
      const registry = await api("/workspaces");
      const registryIds = (registry?.workspaces ?? []).map((item) => item.agentId).sort();
      if (JSON.stringify(registryIds) !== JSON.stringify([...agentIds].sort())) {
        throw new Error("The six Browser Agent OS workspaces did not survive page reload.");
      }

      const views = [];
      for (const agentId of agentIds) {
        const view = await api("/workspaces/" + encodeURIComponent(agentId));
        const ownEntries = view?.entries ?? [];
        const expectedEntry = expected.find((item) => item.agentId === agentId);
        if (!expectedEntry || ownEntries.length !== 1) {
          throw new Error("The expected private workspace entry count was not restored for " + agentId + ".");
        }
        const entry = ownEntries[0];
        if (entry.entryId !== expectedEntry.entryId
          || entry.agentId !== agentId
          || entry.entryType !== expectedEntry.entryType
          || entry.title !== expectedEntry.title
          || entry.content !== expectedEntry.content
          || entry.visibility !== "private"
          || entry.createdAt !== expectedEntry.createdAt
          || entry.updatedAt !== expectedEntry.updatedAt) {
          throw new Error("Private workspace entry identity or content changed after reload for " + agentId + ".");
        }
        if (ownEntries.some((item) => item.agentId !== agentId)) {
          throw new Error("A different employee's private workspace entry leaked into " + agentId + "'s view.");
        }
        const metric = registry.workspaces.find((item) => item.agentId === agentId)?.metrics?.entries;
        if (metric !== 1) {
          throw new Error("The Browser Agent OS workspace entry count did not recover for " + agentId + ".");
        }
        views.push({ agentId, entryId: entry.entryId, visibility: entry.visibility, content: entry.content });
      }

      const trace = await api("/trace?limit=120");
      const traceContainsPrivateContent = JSON.stringify(trace?.trace ?? []).includes(privateMarker);
      if (traceContainsPrivateContent) {
        throw new Error("Private workspace content appeared in shared trace after page reload.");
      }
      return { views, traceContainsPrivateContent, registryCount: registry.workspaces.length };
    } finally {
      client.dispose();
    }
  }, { agentIds, expected: seeded.createdEntries, privateMarker });

  assert.equal(recovered.registryCount, 6);
  assert.equal(recovered.views.length, 6);
  assert.equal(recovered.traceContainsPrivateContent, false);
  for (let index = 0; index < agentIds.length; index += 1) {
    assert.equal(recovered.views[index].agentId, agentIds[index]);
    assert.equal(recovered.views[index].entryId, seeded.createdEntries[index].entryId);
    assert.equal(recovered.views[index].visibility, "private");
    assert.equal(recovered.views[index].content, seeded.createdEntries[index].content);
  }
  assert.deepEqual(pageErrors, [], "The isolated Browser Agent OS reload acceptance page must have no runtime errors.");

  console.log(JSON.stringify({
    status: "passed",
    runtime: "browser-agent-os",
    persistence: "IndexedDB page reload and fresh Web Worker restart",
    agentCount: recovered.views.length,
    workspaceEntriesRecovered: recovered.views.length,
    crossAgentIsolation: true,
    privateTraceContent: false,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
