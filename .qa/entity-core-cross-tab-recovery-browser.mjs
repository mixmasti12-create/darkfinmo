import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const ownerAccountId = "11111111-1111-4111-8111-111111111111";
const fixtureTime = "2026-12-12T12:00:00.000Z";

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
  assert.equal(chunks.length, 1, "The recovery acceptance runtime must bundle as one browser module.");
  return chunks[0].code;
}

const runtimeSource = await buildBrowserBundle(".qa/entity-core-cross-tab-recovery-runtime-entry.ts");
assert.match(runtimeSource, /restoreEntityCoreAccountRecoverySnapshot/);
assert.match(runtimeSource, /subscribeEntityCoreStateInvalidation/);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const firstPage = await context.newPage();
const secondPage = await context.newPage();
firstPage.setDefaultTimeout(15_000);
secondPage.setDefaultTimeout(15_000);

try {
  const acceptanceUrl = baseUrl + "/__darkfinmo-entity-core-cross-tab-recovery__";
  await context.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset='utf-8'><title>Entity Core recovery acceptance</title></head><body></body></html>",
  }));
  const [firstResponse, secondResponse] = await Promise.all([
    firstPage.goto(acceptanceUrl, { waitUntil: "domcontentloaded" }),
    secondPage.goto(acceptanceUrl, { waitUntil: "domcontentloaded" }),
  ]);
  assert.equal(firstResponse?.status(), 200);
  assert.equal(secondResponse?.status(), 200);
  await Promise.all([
    firstPage.addScriptTag({ content: runtimeSource, type: "module" }),
    secondPage.addScriptTag({ content: runtimeSource, type: "module" }),
  ]);

  const seeded = await firstPage.evaluate(async ({ ownerAccountId, fixtureTime }) => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    if (typeof runtime?.createInitialEntityState !== "function") {
      throw new Error("The Entity Core recovery acceptance runtime did not initialize.");
    }
    const timestamp = new Date(fixtureTime);
    const createCompletedTask = (state, taskId) => {
      let idSequence = 0;
      const makeId = (prefix) => prefix + "-" + taskId + "-" + (++idSequence);
      const created = runtime.createEntityTaskRecord(state, {
        taskId,
        traceId: "trace-" + taskId,
        conversationId: "conversation-" + taskId,
        query: "Research recent RBI monetary policy announcements and their timing.",
        domain: "finance-news",
        capabilityId: "finance-news.direct-research",
        complexity: "standard",
      }, timestamp, makeId);
      let next = runtime.transitionEntityTaskRecord(created.state, taskId, "running", {
        summary: "A completed fixture task for the cross-tab recovery test.",
        executionRunId: "run-" + taskId,
      }, timestamp, makeId);
      next = runtime.transitionEntityTaskRecord(next, taskId, "completed", {
        summary: "Persisted completed fixture task " + taskId,
        evidenceMemoryIds: [],
      }, timestamp, makeId);
      return {
        ...next,
        tasks: next.tasks.map((task) => task.taskId === taskId
          ? { ...task, canonicalAccountId: ownerAccountId }
          : task),
      };
    };

    const currentState = createCompletedTask(runtime.createInitialEntityState(), "task-existing");
    let backupState = createCompletedTask(currentState, "task-from-backup");
    backupState = runtime.appendEntityAgentMemories(backupState, "data-scout", [{
      title: "RBI source coverage memory",
      content: "Data Scout retained source coverage notes for the RBI policy task.",
      source: "entity-core.recovery.acceptance",
      evidenceRefs: [],
    }], fixtureTime, () => "private-memory-from-backup", ownerAccountId);
    backupState = runtime.recordEntityAgentWorkspaceArtifacts(backupState, {
      agentId: "data-scout",
      taskId: "task-from-backup",
      traceId: "trace-task-from-backup",
      stepId: "collect-finance-evidence",
      entries: [{
        title: "Official policy source index",
        content: "RBI policy release and implementation notice were indexed.",
        evidenceRefs: [],
      }],
      accountId: ownerAccountId,
    }, timestamp, () => "workspace-artifact-from-backup");
    const invocation = {
      invocationId: "model-invocation-from-backup",
      agentId: "data-scout",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      modelId: "SmolLM2-360M-Instruct-q4f32_1-MLC",
      executionLocation: "browser",
      taskId: "task-from-backup",
      stepId: "collect-finance-evidence",
      executionRunId: "run-task-from-backup",
      accountId: ownerAccountId,
      promptTemplateId: "entity-core.cross-tab-recovery.prompt.v1",
      promptHash: "sha256:" + "a".repeat(64),
      inputContractId: "entity-core.cross-tab-recovery.input.v1",
      outputContractId: "entity-core.cross-tab-recovery.output.v1",
      status: "succeeded",
      outputHash: "sha256:" + "b".repeat(64),
      durationMs: 42,
      usage: { promptTokens: 8, generatedTokens: 12 },
      safetyDisposition: "permitted",
      recordedAt: fixtureTime,
    };
    const snapshot = runtime.createEntityCoreRecoverySnapshot(
      backupState,
      ownerAccountId,
      fixtureTime,
      { modelInvocations: [invocation], taskBenchmarkReceipts: [] },
    );
    const saved = await runtime.saveEntityState(currentState);
    if (!saved.supported || saved.backend !== "indexeddb") {
      throw new Error("The existing Entity Core task fixture was not persisted to IndexedDB.");
    }
    window.__darkfinmoRecoverySnapshot = snapshot;
    return {
      currentTasks: currentState.tasks.map((task) => task.taskId),
      backupTasks: snapshot.state.tasks.map((task) => task.taskId),
      backupInvocations: snapshot.state.modelInvocations.map((item) => item.invocationId),
      backupPrivateMemoryIds: (snapshot.state.agentMemories?.["data-scout"] ?? []).map((item) => item.id),
      backupWorkspaceArtifactIds: (snapshot.state.agentWorkspaces ?? []).flatMap((workspace) =>
        workspace.artifacts.map((artifact) => artifact.id)),
    };
  }, { ownerAccountId, fixtureTime });

  assert.deepEqual(seeded.currentTasks, ["task-existing"]);
  assert.deepEqual(seeded.backupTasks, ["task-existing", "task-from-backup"]);
  assert.deepEqual(seeded.backupInvocations, ["model-invocation-from-backup"]);
  assert.deepEqual(seeded.backupPrivateMemoryIds, ["private-memory-from-backup"],
    "The encrypted snapshot must include account-owned private employee memory.");
  assert.deepEqual(seeded.backupWorkspaceArtifactIds, ["workspace-artifact-from-backup"],
    "The encrypted snapshot must include the task-linked agent workspace artifact.");

  const peerBeforeRestore = await secondPage.evaluate(async () => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    const state = await runtime.loadEntityState();
    return (state?.tasks ?? []).map((task) => task.taskId);
  });
  assert.deepEqual(peerBeforeRestore, ["task-existing"],
    "The peer tab first hydrates the pre-restore IndexedDB snapshot, so a later refresh must replace stale memory.");

  await secondPage.evaluate(async () => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    window.__darkfinmoPeerRefreshEvents = [];
    window.__darkfinmoPeerRefreshComplete = false;
    window.__darkfinmoPeerUnsubscribe = runtime.subscribeEntityCoreStateInvalidation(() => {
      window.__darkfinmoPeerRefreshEvents.push("invalidation_received");
      void (async () => {
        let refreshLock;
        try {
          refreshLock = await runtime.acquireEntityTaskExecutionLock({
            taskId: "browser-peer-recovery-refresh",
            traceId: "browser-peer-recovery-refresh",
          }, undefined, { waitForAvailable: true });
          window.__darkfinmoPeerRefreshEvents.push("profile_lock_acquired");
          const state = await runtime.loadEntityState();
          const modelInvocations = await runtime.listEntityModelInvocations({ taskId: "task-from-backup" });
          window.__darkfinmoPeerReloadedState = {
            taskIds: (state?.tasks ?? []).map((task) => task.taskId),
            restoredTaskStatus: state?.tasks?.find((task) => task.taskId === "task-from-backup")?.status ?? null,
            modelInvocationIds: modelInvocations.map((item) => item.invocationId),
            privateMemoryIds: Object.values(state?.agentMemories ?? {}).flat().map((item) => item.id).sort(),
            workspaceArtifactIds: (state?.agentWorkspaces ?? []).flatMap((workspace) =>
              workspace.artifacts.map((artifact) => artifact.id)).sort(),
          };
        } catch (error) {
          window.__darkfinmoPeerRefreshError = String(error?.message ?? error);
        } finally {
          if (refreshLock) await refreshLock.release();
          window.__darkfinmoPeerRefreshEvents.push("refresh_lock_released");
          window.__darkfinmoPeerRefreshComplete = true;
        }
      })();
    });
    window.__darkfinmoPeerListenerReady = true;
  });
  await secondPage.waitForFunction(() => window.__darkfinmoPeerListenerReady === true);

  // A task already holding the profile-wide Web Lock must prevent restore.
  const activeClaim = await secondPage.evaluate(async () => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    const claim = await runtime.acquireEntityTaskExecutionLock({
      taskId: "browser-active-finance-task",
      traceId: "browser-active-finance-task",
    });
    window.__darkfinmoActiveTaskClaim = claim;
    return claim.name;
  });
  assert.equal(activeClaim, "darkfinmo:entity-core:browser-profile-execution");

  const rejectedRestore = await firstPage.evaluate(async (ownerAccountId) => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    try {
      await runtime.restoreEntityCoreAccountRecoverySnapshot(window.__darkfinmoRecoverySnapshot, {
        getCurrentAccountId: async () => ownerAccountId,
      });
      return { rejected: false, code: null };
    } catch (error) {
      return { rejected: true, code: error?.code ?? null };
    }
  }, ownerAccountId);
  assert.deepEqual(rejectedRestore, { rejected: true, code: "already_running" },
    "Store-level restore must fail closed while a different tab owns the Entity Core task lock.");

  const stateAfterRejectedRestore = await firstPage.evaluate(async () => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    const state = await runtime.loadEntityState();
    return (state?.tasks ?? []).map((task) => task.taskId);
  });
  assert.deepEqual(stateAfterRejectedRestore, ["task-existing"],
    "A rejected restore must leave the pre-restore IndexedDB state untouched.");
  const notificationsBeforeCommit = await secondPage.evaluate(() => window.__darkfinmoPeerRefreshEvents.length);
  assert.equal(notificationsBeforeCommit, 0, "A refused restore must not invalidate other tabs.");

  await secondPage.evaluate(async () => {
    await window.__darkfinmoActiveTaskClaim.release();
  });

  const restored = await firstPage.evaluate(async (ownerAccountId) => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    return runtime.restoreEntityCoreAccountRecoverySnapshot(window.__darkfinmoRecoverySnapshot, {
      getCurrentAccountId: async () => ownerAccountId,
    });
  }, ownerAccountId);
  assert.equal(restored.supported, true);
  assert.equal(restored.counts.importedTasks, 1);
  assert.equal(restored.counts.importedModelInvocations, 1);

  await secondPage.waitForFunction(() => window.__darkfinmoPeerRefreshComplete === true, undefined, { timeout: 10_000 });
  const peerAfterRestore = await secondPage.evaluate(() => ({
    events: window.__darkfinmoPeerRefreshEvents,
    state: window.__darkfinmoPeerReloadedState,
    error: window.__darkfinmoPeerRefreshError ?? null,
  }));
  assert.equal(peerAfterRestore.error, null, "The peer tab must be able to acquire the lock and reload IndexedDB.");
  assert.deepEqual(peerAfterRestore.events, [
    "invalidation_received",
    "profile_lock_acquired",
    "refresh_lock_released",
  ]);
  assert.deepEqual(peerAfterRestore.state.taskIds, ["task-existing", "task-from-backup"]);
  assert.equal(peerAfterRestore.state.restoredTaskStatus, "completed",
    "The imported terminal task must remain terminal and must not be re-executed.");
  assert.deepEqual(peerAfterRestore.state.modelInvocationIds, ["model-invocation-from-backup"],
    "The separate Entity Core model-invocation ledger must be restored with the task.");
  assert.deepEqual(peerAfterRestore.state.privateMemoryIds, ["private-memory-from-backup"],
    "Peer tabs must observe restored account-owned private memory after cross-tab invalidation.");
  assert.deepEqual(peerAfterRestore.state.workspaceArtifactIds, ["workspace-artifact-from-backup"],
    "Peer tabs must observe restored task workspace artifacts after cross-tab invalidation.");

  await secondPage.evaluate(() => {
    window.__darkfinmoPeerUnsubscribe?.();
  });

  // Transfer the encrypted backup through a real file input into an isolated browser profile.
  const recoveryPassphrase = "darkfinmo-independent-profile-recovery-test";
  const encryptedBackup = await firstPage.evaluate(async (passphrase) => {
    const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
    return runtime.encryptEntityCoreRecoverySnapshot(window.__darkfinmoRecoverySnapshot, passphrase);
  }, recoveryPassphrase);
  assert.equal(typeof encryptedBackup, "string");
  assert.ok(encryptedBackup.length > 100, "The exported backup must contain an encrypted envelope.");

  const independentContext = await browser.newContext();
  try {
    await independentContext.route(acceptanceUrl, (route) => route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><head><meta charset='utf-8'><title>Independent Entity Core recovery profile</title></head><body></body></html>",
    }));
    const independentPage = await independentContext.newPage();
    independentPage.setDefaultTimeout(15_000);
    const independentResponse = await independentPage.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
    assert.equal(independentResponse?.status(), 200);
    await independentPage.addScriptTag({ content: runtimeSource, type: "module" });

    const destinationSeed = await independentPage.evaluate(async ({ ownerAccountId, fixtureTime }) => {
      const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
      const timestamp = new Date(fixtureTime);
      const taskId = "task-independent-profile-local";
      const created = runtime.createEntityTaskRecord(runtime.createInitialEntityState(), {
        taskId,
        traceId: "trace-" + taskId,
        conversationId: "conversation-" + taskId,
        query: "Research RBI monetary policy and review the destination profile's existing local task.",
        domain: "finance-news",
        capabilityId: "finance-news.direct-research",
        complexity: "standard",
      }, timestamp, (prefix) => prefix + "-" + taskId);
      let next = runtime.transitionEntityTaskRecord(created.state, taskId, "running", {
        summary: "A task that exists only in the destination browser profile.",
        executionRunId: "run-" + taskId,
      }, timestamp, (prefix) => prefix + "-running-" + taskId);
      next = runtime.transitionEntityTaskRecord(next, taskId, "completed", {
        summary: "Destination-only task retained across recovery import.",
        evidenceMemoryIds: [],
      }, timestamp, (prefix) => prefix + "-completed-" + taskId);
      let ownedState = {
        ...next,
        tasks: next.tasks.map((task) => task.taskId === taskId
          ? { ...task, canonicalAccountId: ownerAccountId }
          : task),
      };
      ownedState = runtime.appendEntityAgentMemories(ownedState, "commander", [{
        title: "Destination-only private memory",
        content: "This local Commander memory must remain after importing another profile's backup.",
        source: "entity-core.destination-profile.acceptance",
        evidenceRefs: [],
      }], fixtureTime, () => "private-memory-local-profile", ownerAccountId);
      ownedState = runtime.recordEntityAgentWorkspaceArtifacts(ownedState, {
        agentId: "commander",
        taskId,
        traceId: "trace-" + taskId,
        stepId: "destination-review",
        entries: [{
          title: "Destination-only workspace artifact",
          content: "This local workspace must remain after backup merge.",
          evidenceRefs: [],
        }],
        accountId: ownerAccountId,
      }, timestamp, () => "workspace-artifact-local-profile");
      const saved = await runtime.saveEntityState(ownedState);
      if (!saved.supported || saved.backend !== "indexeddb") {
        throw new Error("The independent profile's local task was not persisted to its own IndexedDB.");
      }
      const state = await runtime.loadEntityState();
      return {
        taskIds: (state?.tasks ?? []).map((task) => task.taskId),
        privateMemoryIds: Object.values(state?.agentMemories ?? {}).flat().map((item) => item.id).sort(),
        workspaceArtifactIds: (state?.agentWorkspaces ?? []).flatMap((workspace) =>
          workspace.artifacts.map((artifact) => artifact.id)).sort(),
      };
    }, { ownerAccountId, fixtureTime });
    assert.deepEqual(destinationSeed, {
      taskIds: ["task-independent-profile-local"],
      privateMemoryIds: ["private-memory-local-profile"],
      workspaceArtifactIds: ["workspace-artifact-local-profile"],
    }, "The second browser context must begin with isolated tasks, private memory and workspace state.");

    await independentPage.evaluate(() => {
      const input = document.createElement("input");
      input.type = "file";
      input.id = "entity-core-recovery-backup";
      input.accept = "application/json,.json";
      document.body.append(input);
    });
    await independentPage.locator("#entity-core-recovery-backup").setInputFiles({
      name: "darkfinmo-entity-core-recovery.json",
      mimeType: "application/json",
      buffer: Buffer.from(encryptedBackup, "utf8"),
    });

    const imported = await independentPage.evaluate(async ({ ownerAccountId, otherAccountId, passphrase }) => {
      const runtime = globalThis.__darkfinmoEntityCoreCrossTabRecoveryAcceptance;
      const file = document.querySelector("#entity-core-recovery-backup")?.files?.[0];
      if (!file) throw new Error("The encrypted backup file was not selected.");
      const bytes = new Uint8Array(await file.arrayBuffer());

      let wrongPassphraseRejected = false;
      try {
        await runtime.decryptEntityCoreRecoverySnapshot(bytes, "incorrect-recovery-passphrase", ownerAccountId);
      } catch {
        wrongPassphraseRejected = true;
      }

      let wrongAccountRejected = false;
      try {
        await runtime.decryptEntityCoreRecoverySnapshot(bytes, passphrase, otherAccountId);
      } catch {
        wrongAccountRejected = true;
      }

      const snapshot = await runtime.decryptEntityCoreRecoverySnapshot(bytes, passphrase, ownerAccountId);
      const restored = await runtime.restoreEntityCoreAccountRecoverySnapshot(snapshot, {
        getCurrentAccountId: async () => ownerAccountId,
      });
      const stateAfterFirstImport = await runtime.loadEntityState();
      const repeatedRestore = await runtime.restoreEntityCoreAccountRecoverySnapshot(snapshot, {
        getCurrentAccountId: async () => ownerAccountId,
      });
      const state = await runtime.loadEntityState();
      const modelInvocations = await runtime.listEntityModelInvocations({ taskId: "task-from-backup" });
      return {
        wrongPassphraseRejected,
        wrongAccountRejected,
        importedTaskCount: restored.counts.importedTasks,
        repeatedImportCounts: repeatedRestore.counts,
        stateUnchangedAfterRepeat: JSON.stringify(state) === JSON.stringify(stateAfterFirstImport),
        taskIds: (state?.tasks ?? []).map((task) => task.taskId),
        restoredTaskStatus: state?.tasks?.find((task) => task.taskId === "task-from-backup")?.status ?? null,
        modelInvocationIds: modelInvocations.map((item) => item.invocationId),
        privateMemoryIds: Object.values(state?.agentMemories ?? {}).flat().map((item) => item.id).sort(),
        workspaceArtifactIds: (state?.agentWorkspaces ?? []).flatMap((workspace) =>
          workspace.artifacts.map((artifact) => artifact.id)).sort(),
      };
    }, {
      ownerAccountId,
      otherAccountId: "22222222-2222-4222-8222-222222222222",
      passphrase: recoveryPassphrase,
    });

    assert.equal(imported.wrongPassphraseRejected, true,
      "An encrypted backup must reject an incorrect passphrase before writing destination state.");
    assert.equal(imported.wrongAccountRejected, true,
      "An encrypted backup must reject a different signed-in account before writing destination state.");
    assert.equal(imported.importedTaskCount, 2);
    assert.equal(imported.stateUnchangedAfterRepeat, true,
      "re-importing the encrypted backup into the independent profile must not mutate its persisted IndexedDB state");
    assert.equal(imported.repeatedImportCounts.importedTasks, 0);
    assert.equal(imported.repeatedImportCounts.importedTaskTraceEvents, 0);
    assert.equal(imported.repeatedImportCounts.importedEvidenceMemories, 0);
    assert.equal(imported.repeatedImportCounts.importedPrivateMemories, 0);
    assert.equal(imported.repeatedImportCounts.importedCheckpoints, 0);
    assert.equal(imported.repeatedImportCounts.importedWorkspaceArtifacts, 0);
    assert.equal(imported.repeatedImportCounts.importedToolInvocations, 0);
    assert.equal(imported.repeatedImportCounts.importedRiskVerifications, 0);
    assert.equal(imported.repeatedImportCounts.importedOwnerDispositions, 0);
    assert.equal(imported.repeatedImportCounts.importedModelInvocations, 0);
    assert.equal(imported.repeatedImportCounts.importedTaskBenchmarkReceipts, 0);
    assert.deepEqual(imported.taskIds, [
      "task-independent-profile-local",
      "task-existing",
      "task-from-backup",
    ], "Recovery must merge into the destination profile without dropping its pre-existing task.");
    assert.equal(imported.restoredTaskStatus, "completed",
      "A terminal task imported into another profile must remain terminal and must not be re-executed.");
    assert.deepEqual(imported.modelInvocationIds, ["model-invocation-from-backup"],
      "The separate Entity Core model-invocation evidence must travel with the encrypted backup.");
    assert.deepEqual(imported.privateMemoryIds, ["private-memory-from-backup", "private-memory-local-profile"],
      "Encrypted recovery must restore source private memory while preserving destination private memory.");
    assert.deepEqual(imported.workspaceArtifactIds, ["workspace-artifact-from-backup", "workspace-artifact-local-profile"],
      "Encrypted recovery must restore source task workspaces while preserving destination workspace artifacts.");
  } finally {
    await independentContext.close();
  }

  console.log("PASS: encrypted Entity Core backup transferred through a file input into a separate Chromium profile; wrong-passphrase/account rejection, task merge and model-evidence restore verified.");
  console.log("PASS: actual two-tab IndexedDB recovery, profile-lock exclusion, model-evidence restore and BroadcastChannel refresh.");
} finally {
  await context.close();
  await browser.close();
}
