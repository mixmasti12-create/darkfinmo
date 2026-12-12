import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const accountA = "11111111-1111-4111-8111-111111111111";
const accountB = "22222222-2222-4222-8222-222222222222";
const databaseName = "darkfinmo-agent-os-browser";
const roleIds = ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"];
const invocationRoles = roleIds.filter((agentId) => agentId !== "evolution-agent");
const timestamp = "2026-12-13T08:00:00.000Z";

const coreSource = await readFile(resolve(process.cwd(), "src/browser-agent-os/core.ts"), "utf8");
const schemaVersion = Number(coreSource.match(/BROWSER_AGENT_OS_SCHEMA_VERSION\s*=\s*(\d+)/)?.[1]);
assert.ok(Number.isSafeInteger(schemaVersion) && schemaVersion >= 1, "Browser Agent OS must declare a positive IndexedDB schema version.");

function chunksOf(result) {
  return (Array.isArray(result) ? result : [result]).flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBundle(input, name, format) {
  const result = await viteBuild({
    configFile: false,
    logLevel: "error",
    root: process.cwd(),
    build: {
      write: false,
      minify: false,
      target: "es2022",
      rollupOptions: { input: resolve(process.cwd(), input), output: { format, name } },
    },
  });
  const chunks = chunksOf(result);
  assert.equal(chunks.length, 1, name + " must be one self-contained browser bundle.");
  assert.ok(chunks[0].code.length > 1000);
  return chunks[0].code;
}

const [workerSource, runtimeSource] = await Promise.all([
  buildBundle("src/browser-agent-os/worker.ts", "DarkFinMoCloudSnapshotWorker", "iife"),
  buildBundle(".qa/browser-agent-os-cloud-snapshot-runtime-entry.ts", "DarkFinMoCloudSnapshotRuntime", "es"),
]);
assert.match(workerSource, /BrowserAgentOSCore/);
assert.match(runtimeSource, /BrowserAgentOSClient/);

const browser = await chromium.launch({ headless: true });
const contexts = [];

async function openProfile(name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  contexts.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.addInitScript(({ source }) => {
    const NativeWorker = globalThis.Worker;
    class AcceptanceWorker extends NativeWorker {
      constructor(_url, options) {
        super(URL.createObjectURL(new Blob([source], { type: "text/javascript" })), options);
      }
    }
    Object.defineProperty(globalThis, "Worker", { configurable: true, writable: true, value: AcceptanceWorker });
  }, { source: workerSource });

  const url = baseUrl + "/__darkfinmo-cloud-snapshot-" + name + "__";
  await page.route(url, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: '<!doctype html><html><head><meta charset="utf-8"></head><body><main></main></body></html>',
  }));
  assert.equal((await page.goto(url, { waitUntil: "domcontentloaded" }))?.status(), 200);
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  const health = await page.evaluate(async () => {
    const Runtime = window.__darkfinmoBrowserCloudSnapshotRuntime;
    if (!Runtime?.BrowserAgentOSClient) throw new Error("Browser Agent OS runtime bundle is missing.");
    const client = new Runtime.BrowserAgentOSClient();
    window.__darkfinmoBrowserCloudSnapshotClient = client;
    return client.health();
  });
  assert.equal(health.status, "ok");
  return { context, page, errors };
}

async function api(page, path, method = "GET", body = {}) {
  return page.evaluate(({ path, method, body }) => {
    const client = window.__darkfinmoBrowserCloudSnapshotClient;
    if (!client) throw new Error("Browser Agent OS client is unavailable.");
    return client.request(path, method, body);
  }, { path, method, body });
}

async function readStores(page, storeNames) {
  return page.evaluate(async ({ databaseName, schemaVersion, storeNames }) => {
    const opening = indexedDB.open(databaseName, schemaVersion);
    const db = await new Promise((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error ?? new Error("Could not open profile database."));
    });
    const tx = db.transaction(storeNames, "readonly");
    const values = await Promise.all(storeNames.map((name) => new Promise((resolve, reject) => {
      const request = tx.objectStore(name).getAll();
      request.onsuccess = () => resolve([name, request.result]);
      request.onerror = () => reject(request.error ?? new Error("Could not read " + name + "."));
    })));
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error ?? new Error("Profile read transaction failed."));
      tx.onabort = () => reject(tx.error ?? new Error("Profile read transaction aborted."));
    });
    db.close();
    return Object.fromEntries(values);
  }, { databaseName, schemaVersion, storeNames });
}

async function seedSource(page) {
  const memories = roleIds.map((agentId) => ({
    memoryId: "snapshot-memory-" + agentId, agentId, missionId: "snapshot-mission",
    taskId: "snapshot-running-task", memoryType: "reflection",
    title: "Private recovery note for " + agentId,
    content: "Private role-scoped note retained for " + agentId + ".", createdAt: timestamp,
  }));
  const workspaceEntries = roleIds.map((agentId) => ({
    entryId: "snapshot-entry-" + agentId, agentId, missionId: "snapshot-mission",
    entryType: "note", title: "Private workspace entry for " + agentId,
    content: "This private entry belongs to " + agentId + ".", createdAt: timestamp,
  }));
  const invocations = invocationRoles.map((agentId, index) => ({
    runId: "snapshot-model-run-" + agentId, missionId: "snapshot-mission",
    taskId: "snapshot-running-task", taskRunId: "snapshot-running-run", stepId: "step-" + agentId,
    agentId, modelId: "snapshot-local-model-" + agentId,
    providerId: "browser-webgpu", providerKind: "browser_webllm", executionLocation: "browser",
    status: "succeeded", promptHash: "sha256:" + "a".repeat(64), outputHash: "sha256:" + "b".repeat(64),
    durationMs: 40 + index, promptTemplateId: "darkfinmo-" + agentId + "-prompt-v1",
    inputContractId: "darkfinmo-" + agentId + "-input-v1", outputContractId: "darkfinmo-" + agentId + "-output-v1",
    idempotencyKey: "snapshot-invocation-" + agentId, createdAt: timestamp,
  }));
  const rows = {
    missions: [{
      missionId: "snapshot-mission", objective: "Synthetic Browser Agent OS cross-profile recovery fixture.",
      scope: "finance_only", status: "active", priority: 3, createdAt: timestamp, updatedAt: timestamp,
    }],
    tasks: [{
      taskId: "snapshot-running-task", missionId: "snapshot-mission", agentId: "data-scout",
      taskType: "finance_research", objective: "Running work must require manual review after restore.",
      status: "running", input: { autoDispatch: true, fixtureOnly: true },
      leaseUntil: "2026-12-13T08:30:00.000Z", createdAt: timestamp, updatedAt: timestamp,
    }],
    runs: [{
      runId: "snapshot-running-run", missionId: "snapshot-mission", taskId: "snapshot-running-task",
      agentId: "data-scout", status: "running", leaseUntil: "2026-12-13T08:30:00.000Z", startedAt: timestamp,
    }],
    memories,
    workspaceEntries,
    evidence: [{
      factId: "snapshot-source-fact", missionId: "snapshot-mission", domain: "example.org",
      title: "Synthetic source evidence for recovery acceptance", sourceUrl: "https://example.org/issuer-filing",
      capturedAt: timestamp, createdAt: timestamp,
    }],
    verifications: [{
      verificationId: "snapshot-risk-verification", missionId: "snapshot-mission",
      taskId: "snapshot-running-task", reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout",
      verificationStatus: "passed", reviewScope: "source-provenance",
      evidenceFactIds: ["snapshot-source-fact"], createdAt: timestamp,
    }],
    learningReviews: [{
      reviewId: "snapshot-evolution-review", missionId: "snapshot-mission", agentId: "evolution-agent",
      status: "advisory", evidenceRefs: ["snapshot-source-fact"],
      summary: "Synthetic Evolution review history; not an executable task.", completedAt: timestamp, createdAt: timestamp,
    }],
    invocations,
    models: [{
      modelName: "snapshot-installed-model", installed: true, availabilityLabel: "installed",
      lastVerifiedAt: timestamp, providerId: "browser-webgpu", providerKind: "browser_webllm",
    }],
    assignments: [{ agentId: "quant-strategist", modelName: "snapshot-installed-model", updatedAt: timestamp }],
    schedules: [{
      scheduleId: "snapshot-fixture-schedule", agentId: "data-scout", enabled: true,
      executionMode: "manual_only", updatedAt: timestamp,
    }],
  };
  await page.evaluate(async ({ databaseName, schemaVersion, rows }) => {
    const opening = indexedDB.open(databaseName, schemaVersion);
    const db = await new Promise((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error ?? new Error("Could not open source profile."));
    });
    const tx = db.transaction(Object.keys(rows), "readwrite");
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error ?? new Error("Could not seed source records."));
      tx.onabort = () => reject(tx.error ?? new Error("Source seed transaction aborted."));
    });
    for (const [name, items] of Object.entries(rows)) for (const item of items) tx.objectStore(name).put(item);
    await done;
    db.close();
  }, { databaseName, schemaVersion, rows });
}

try {
  const source = await openProfile("source");
  const wrongAccount = await openProfile("wrong-account-destination");
  const destination = await openProfile("clean-destination");
  try {
    await seedSource(source.page);
    await api(source.page, "/cloud-snapshot/bind-account", "POST", { userId: accountA });
    assert.equal((await api(source.page, "/cloud-snapshot/binding")).ownerUserId, accountA);

    const snapshot = await api(source.page, "/cloud-snapshot/export");
    assert.equal(snapshot.format, "darkfinmo-agent-os-cloud-snapshot");
    assert.equal(snapshot.formatVersion, 1);
    assert.equal(snapshot.schemaVersion, schemaVersion);
    assert.deepEqual([...new Set(snapshot.stores.invocations.map((item) => item.agentId))].sort(), [...invocationRoles].sort(),
      "Browser model invocation history must retain each executable role identity.");
    assert.deepEqual([...new Set(snapshot.stores.memories.map((item) => item.agentId))].sort(), [...roleIds].sort(),
      "Private memories for all six roles must be present in the Browser snapshot.");
    assert.deepEqual([...new Set(snapshot.stores.workspaceEntries.map((item) => item.agentId))].sort(), [...roleIds].sort(),
      "Private workspace entries for all six roles must be present.");
    assert.equal(snapshot.stores.evidence.length, 1);
    assert.equal(snapshot.stores.verifications.length, 1);
    assert.equal(snapshot.stores.learningReviews[0].agentId, "evolution-agent",
      "Evolution review history is preserved as advisory history, not a runnable task.");
    assert.equal(Object.hasOwn(snapshot.stores, "workspaces"), false,
      "Canonical private workspaces are initialized per Browser profile, not imported as shared mutable state.");
    assert.equal(Object.hasOwn(snapshot.stores, "claimDispositions"), false,
      "Owner disposition history is not silently copied into another profile.");
    assert.equal(JSON.stringify(snapshot).includes("tensorShardBytes"), false);
    assert.equal(JSON.stringify(snapshot).includes("modelWeightBytes"), false);

    const sourceBefore = await readStores(source.page, ["tasks", "runs", "models", "schedules"]);
    assert.equal(sourceBefore.tasks[0].status, "running");
    assert.equal(sourceBefore.tasks[0].input.autoDispatch, true);
    assert.equal(sourceBefore.models[0].installed, true);
    assert.equal(sourceBefore.schedules[0].enabled, true);

    await api(wrongAccount.page, "/cloud-snapshot/bind-account", "POST", { userId: accountB });
    const wrongAccountBinding = await api(wrongAccount.page, "/cloud-snapshot/binding");
    assert.equal(wrongAccountBinding.ownerUserId, accountB, "The isolated destination profile must persist Account B as its owner.");
    let accountMismatchError = null;
    let wrongRestoreResult = null;
    try {
      wrongRestoreResult = await api(wrongAccount.page, "/cloud-snapshot/restore", "POST", { snapshot, ownerUserId: accountA });
    } catch (error) {
      accountMismatchError = String(error?.message ?? error);
    }
    assert.ok(accountMismatchError, "Cross-account restore must reject; observed result: " + JSON.stringify(wrongRestoreResult));
    assert.match(accountMismatchError, /already linked to a different account/i, "Restore must explain the owner mismatch; actual rejection: " + accountMismatchError);
    const wrongProfileState = await readStores(wrongAccount.page, ["missions", "tasks", "invocations"]);
    assert.deepEqual(wrongProfileState.missions, []);
    assert.deepEqual(wrongProfileState.tasks, []);
    assert.deepEqual(wrongProfileState.invocations, []);

    const restored = await api(destination.page, "/cloud-snapshot/restore", "POST", { snapshot, ownerUserId: accountA });
    assert.equal(restored.restored, true);
    assert.equal(restored.accountBound, true);
    assert.equal(restored.automaticExecution, false);
    assert.ok(restored.restoredRecords > 0);

    const state = await readStores(destination.page, [
      "missions", "tasks", "runs", "memories", "workspaceEntries", "evidence",
      "verifications", "learningReviews", "invocations", "models", "assignments", "schedules", "workspaces",
    ]);
    assert.equal(state.missions.length, 1);
    assert.equal(state.tasks[0].status, "queued");
    assert.equal(state.tasks[0].input.autoDispatch, false);
    assert.equal(state.tasks[0].leaseUntil, null);
    assert.equal(state.runs[0].status, "recovered");
    assert.equal(state.runs[0].leaseUntil, null);
    assert.match(state.runs[0].summary, /must be reviewed before retry/);
    assert.deepEqual([...new Set(state.invocations.map((item) => item.agentId))].sort(), [...invocationRoles].sort());
    assert.deepEqual([...new Set(state.memories.map((item) => item.agentId))].sort(), [...roleIds].sort());
    assert.deepEqual([...new Set(state.workspaceEntries.map((item) => item.agentId))].sort(), [...roleIds].sort());
    assert.equal(state.evidence[0].factId, "snapshot-source-fact");
    assert.equal(state.verifications[0].verificationId, "snapshot-risk-verification");
    assert.equal(state.learningReviews[0].agentId, "evolution-agent");
    assert.equal(state.models[0].installed, false);
    assert.equal(state.models[0].availabilityLabel, "not downloaded on this browser");
    assert.equal(state.models[0].lastVerifiedAt, null);
    assert.equal(state.assignments[0].modelName, "snapshot-installed-model");
    assert.equal(state.schedules[0].enabled, false);
    assert.equal(state.workspaces.length, roleIds.length);
    assert.ok(state.workspaces.every((workspace) => workspace.visibility === "private"));

    const workerStatus = await api(destination.page, "/worker/status");
    assert.equal(workerStatus.enabled, false);
    assert.equal(workerStatus.automaticExecution, false);
    assert.equal(workerStatus.executionMode, "browser-foreground-manual");
    const cacheKeys = await destination.page.evaluate(() => typeof caches !== "undefined" ? caches.keys() : []);
    assert.deepEqual(cacheKeys, [], "Model binaries/caches must not be copied to a new browser profile.");

    let repeatRejected = false;
    try {
      await api(destination.page, "/cloud-snapshot/restore", "POST", { snapshot, ownerUserId: accountA });
    } catch (error) {
      repeatRejected = /clean browser Agent OS profile|Existing .* records were not changed|Restore is allowed only in a clean/.test(
        String(error?.message ?? error),
      );
    }
    assert.equal(repeatRejected, true, "A repeated restore must not overwrite existing employee/work records.");
    const afterRepeat = await readStores(destination.page, ["missions", "tasks", "invocations"]);
    assert.equal(afterRepeat.missions.length, 1);
    assert.equal(afterRepeat.tasks.length, 1);
    assert.equal(afterRepeat.invocations.length, invocationRoles.length);

    const sourceAfter = await readStores(source.page, ["tasks", "runs", "models", "schedules"]);
    assert.equal(sourceAfter.tasks[0].status, "running");
    assert.equal(sourceAfter.tasks[0].input.autoDispatch, true);
    assert.equal(sourceAfter.runs[0].status, "running");
    assert.equal(sourceAfter.models[0].installed, true);
    assert.equal(sourceAfter.schedules[0].enabled, true);

    for (const profile of [source, wrongAccount, destination]) assert.deepEqual(profile.errors, []);
    console.log(JSON.stringify({
      passed: true,
      browserProfiles: 3,
      accountMismatchRejected: true,
      allSixRoleMemoriesAndWorkspaceEntriesRestored: true,
      fiveBrowserModelInvocationsRestored: true,
      evolutionHistoryRestoredWithoutTaskExecution: true,
      runningWorkRequiresManualReview: true,
      restoredSchedulesDisarmed: true,
      modelAssetsNotCopied: true,
      repeatedRestoreCannotOverwrite: true,
      workerActivation: false,
    }, null, 2));
  } finally {
    for (const profile of [source, wrongAccount, destination]) {
      try { await profile.page.evaluate(() => window.__darkfinmoBrowserCloudSnapshotClient?.dispose()); } catch {}
    }
  }
} finally {
  for (const context of contexts) try { await context.close(); } catch {}
  await browser.close();
}
