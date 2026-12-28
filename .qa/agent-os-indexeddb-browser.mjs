import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
const browserAgentOsCore = await readFile(resolve(process.cwd(), "src/browser-agent-os/core.ts"), "utf8");
const schemaVersionMatch = browserAgentOsCore.match(/BROWSER_AGENT_OS_SCHEMA_VERSION\s*=\s*(\d+)/);
assert.ok(schemaVersionMatch, "The production Browser Agent OS schema version must be declared.");
const browserAgentOsSchemaVersion = Number(schemaVersionMatch[1]);
assert.ok(Number.isSafeInteger(browserAgentOsSchemaVersion) && browserAgentOsSchemaVersion >= 1,
  "The production Browser Agent OS schema version must be a positive integer.");

function chunksOf(result) {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((item) => item.output ?? []).filter((item) => item.type === "chunk");
}

async function buildBrowserBundle(input, name) {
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
        output: { format: name === "DarkFinMoAcceptanceRuntime" ? "es" : "iife", name },
      },
    },
  });
  const chunks = chunksOf(result);
  assert.equal(chunks.length, 1, name + " must build to one self-contained browser chunk.");
  assert.ok(chunks[0].code.length > 1000, name + " bundle must not be empty.");
  return chunks[0].code;
}

const [workerSource, runtimeSource, coordinationSource] = await Promise.all([
  buildBrowserBundle("src/browser-agent-os/worker.ts", "DarkFinMoAcceptanceWorker"),
  buildBrowserBundle(".qa/browser-agent-runtime-entry.ts", "DarkFinMoAcceptanceRuntime"),
  buildBrowserBundle(".qa/coordination-bus-runtime-entry.ts", "DarkFinMoCoordinationAcceptanceRuntime"),
]);

assert.match(workerSource, /BrowserAgentOSCore/,
  "The browser worker bundle must include the production BrowserAgentOSCore.");
assert.match(runtimeSource, /runBrowserAgentTask/,
  "The runtime bundle must include the production Browser Agent OS execution function.");
assert.match(coordinationSource, /BrowserCoordinationBusCore/,
  "The coordination bundle must include the production Coordination Bus core.");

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
        const blob = new Blob([source], { type: "text/javascript" });
        const blobUrl = URL.createObjectURL(blob);
        super(blobUrl, options);
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true, writable: true, value: AcceptanceWorker,
    });
  }, { source: workerSource });

  const acceptanceUrl = baseUrl + "/__darkfinmo-agent-os-indexeddb-acceptance__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>DarkFinMo Agent OS acceptance</title></head><body><main id=\"acceptance-root\"></main></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Chromium must load the isolated same-origin acceptance page.");
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  await page.addScriptTag({ content: coordinationSource });

  const firstPass = await page.evaluate(async ({ modelId, browserAgentOsSchemaVersion }) => {
    const modelName = modelId;
    const runtime = window.__darkfinmoAcceptanceRuntime;
    if (!runtime) throw new Error("The production Browser Agent OS runtime bundle was not installed.");

    const client = new runtime.BrowserAgentOSClient();
    const coordinationRuntime = window.__darkfinmoCoordinationBusAcceptance;
    if (!coordinationRuntime?.BrowserCoordinationBusCore) {
      throw new Error("The production Coordination Bus runtime bundle was not installed.");
    }
    const coordination = new coordinationRuntime.BrowserCoordinationBusCore();
    await coordination.health();
    const crossRuntimeSourceTaskId = "entity-task-cross-runtime-recovery-fixture";
    const crossRuntimeMessage = await coordination.sendMessage({
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Recover one approved Entity Core task across runtime restarts",
      body: "Commander must create one finance-only target mission and preserve the exact source task and message IDs.",
      entityTaskRef: crossRuntimeSourceTaskId,
    });
    const crossRuntimeMission = await client.request("/missions", "POST", {
      objective: "Cross-runtime accepted-handoff recovery acceptance fixture.",
      scope: "finance_only",
      priority: 3,
      sourceEntityTaskId: crossRuntimeSourceTaskId,
      sourceCoordinationMessageId: crossRuntimeMessage.messageId,
    });
    const crossRuntimeCheckpointSet = await client.request("/dispatch-checkpoints?limit=100");
    const crossRuntimeCheckpoint = crossRuntimeCheckpointSet.checkpoints.find((item) =>
      item.sourceCoordinationMessageId === crossRuntimeMessage.messageId
    );
    if (!crossRuntimeCheckpoint || crossRuntimeCheckpoint.sourceEntityTaskId !== crossRuntimeSourceTaskId
      || crossRuntimeCheckpoint.targetMissionId !== crossRuntimeMission.missionId
      || crossRuntimeCheckpoint.outcome !== "awaiting_source_receipt"
      || crossRuntimeMessage.status !== "pending") {
      throw new Error("The two-ledger saga did not persist the target mission/checkpoint before source acknowledgement.");
    }

    const dispatchAcceptedTaskId = "entity-task-dispatch-accepted-fixture";
    const acceptedSourceMessage = await coordination.sendMessage({
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Accept synthetic finance handoff fixture",
      body: "Create one synthetic finance mission for the dispatch receipt acceptance test.",
      entityTaskRef: dispatchAcceptedTaskId,
    });
    const dispatchAcceptedSource = {
      sourceEntityTaskId: dispatchAcceptedTaskId,
      sourceCoordinationMessageId: acceptedSourceMessage.messageId,
      receiptId: "dispatch_receipt_" + acceptedSourceMessage.messageId,
    };
    const acceptedMission = await client.request("/missions", "POST", {
      objective: "Synthetic accepted handoff recovery fixture.",
      scope: "finance_only",
      priority: 3,
      sourceEntityTaskId: dispatchAcceptedSource.sourceEntityTaskId,
      sourceCoordinationMessageId: dispatchAcceptedSource.sourceCoordinationMessageId,
    });
    const acceptedSourceDecision = await coordination.updateMessageStatus({
      messageId: dispatchAcceptedSource.sourceCoordinationMessageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: acceptedMission.missionId,
    });
    if (acceptedSourceDecision.dispatchReceipt?.receiptId !== dispatchAcceptedSource.receiptId) {
      throw new Error("The source Coordination Bus did not persist the accepted fixture receipt.");
    }
    const acceptedCheckpoint = await client.request("/dispatch-checkpoints/reconcile", "POST", {
      ...dispatchAcceptedSource,
      outcome: "accepted",
      targetMissionId: acceptedMission.missionId,
    });
    const repeatedAcceptedCheckpoint = await client.request("/dispatch-checkpoints/reconcile", "POST", {
      ...dispatchAcceptedSource,
      outcome: "accepted",
      targetMissionId: acceptedMission.missionId,
    });
    const retriedMission = await client.request("/missions", "POST", {
      objective: "Retry must reuse the same accepted target mission.",
      scope: "finance_only",
      priority: 3,
      sourceEntityTaskId: dispatchAcceptedSource.sourceEntityTaskId,
      sourceCoordinationMessageId: dispatchAcceptedSource.sourceCoordinationMessageId,
    });
    let acceptedMissionMismatchRejected = false;
    try {
      await client.request("/dispatch-checkpoints/reconcile", "POST", {
        ...dispatchAcceptedSource,
        outcome: "accepted",
        targetMissionId: "different-target-mission",
      });
    } catch (error) {
      acceptedMissionMismatchRejected = /already committed target mission/.test(String(error?.message ?? error));
    }
    let terminalCheckpointMutationRejected = false;
    try {
      await client.request("/dispatch-checkpoints/reconcile", "POST", {
        ...dispatchAcceptedSource,
        outcome: "rejected",
        targetMissionId: null,
      });
    } catch (error) {
      terminalCheckpointMutationRejected = /terminal target dispatch checkpoint cannot be changed/.test(String(error?.message ?? error));
    }
    const rejectedSourceTaskId = "entity-task-dispatch-rejected-fixture";
    const rejectedSourceMessage = await coordination.sendMessage({
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Reject synthetic finance handoff fixture",
      body: "No target mission should be created for this rejected handoff.",
      entityTaskRef: rejectedSourceTaskId,
    });
    const rejectedSourceDecision = await coordination.updateMessageStatus({
      messageId: rejectedSourceMessage.messageId,
      status: "rejected",
      actorSystem: "agent-os",
      actorId: "commander",
    });
    const rejectedSource = {
      sourceEntityTaskId: rejectedSourceTaskId,
      sourceCoordinationMessageId: rejectedSourceMessage.messageId,
      receiptId: rejectedSourceDecision.dispatchReceipt?.receiptId,
    };
    if (rejectedSource.receiptId !== "dispatch_receipt_" + rejectedSourceMessage.messageId) {
      throw new Error("The source Coordination Bus did not persist the rejected fixture receipt.");
    }
    const rejectedCheckpoint = await client.request("/dispatch-checkpoints/reconcile", "POST", {
      ...rejectedSource,
      outcome: "rejected",
      targetMissionId: null,
    });
    const expiredSourceTaskId = "entity-task-dispatch-expired-fixture";
    const expiredSourceMessage = await coordination.sendMessage({
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Expire synthetic finance handoff fixture",
      body: "The fixture is expired before the Commander records its closure.",
      entityTaskRef: expiredSourceTaskId,
    });
    const expiryOpening = indexedDB.open("darkfinmo-coordination-bus", 3);
    const expiryDatabase = await new Promise((resolve, reject) => {
      expiryOpening.onsuccess = () => resolve(expiryOpening.result);
      expiryOpening.onerror = () => reject(expiryOpening.error ?? new Error("Could not open source receipt fixture database."));
    });
    const expiryTransaction = expiryDatabase.transaction(["messages"], "readwrite");
    const expiryStore = expiryTransaction.objectStore("messages");
    const expiryRead = expiryStore.get(expiredSourceMessage.messageId);
    expiryRead.onsuccess = () => expiryStore.put({
      ...expiryRead.result,
      expiresAt: "2026-12-06T00:00:00.000Z",
    });
    await new Promise((resolve, reject) => {
      expiryTransaction.oncomplete = resolve;
      expiryTransaction.onerror = () => reject(expiryTransaction.error ?? new Error("Could not persist expired fixture timestamp."));
      expiryTransaction.onabort = () => reject(expiryTransaction.error ?? new Error("Expired fixture timestamp transaction was aborted."));
    });
    expiryDatabase.close();
    const expiredSourceDecision = await coordination.updateMessageStatus({
      messageId: expiredSourceMessage.messageId,
      status: "expired",
      actorSystem: "agent-os",
      actorId: "commander",
    });
    const expiredSource = {
      sourceEntityTaskId: expiredSourceTaskId,
      sourceCoordinationMessageId: expiredSourceMessage.messageId,
      receiptId: expiredSourceDecision.dispatchReceipt?.receiptId,
    };
    if (expiredSource.receiptId !== "dispatch_receipt_" + expiredSourceMessage.messageId) {
      throw new Error("The source Coordination Bus did not persist the expired fixture receipt.");
    }
    const expiredCheckpoint = await client.request("/dispatch-checkpoints/reconcile", "POST", {
      ...expiredSource,
      outcome: "expired",
      targetMissionId: null,
    });
    let fabricatedSourceReceiptRejected = false;
    try {
      await client.request("/dispatch-checkpoints/reconcile", "POST", {
        sourceEntityTaskId: "entity-task-without-source-receipt",
        sourceCoordinationMessageId: "coord-message-without-source-receipt",
        receiptId: "dispatch_receipt_coord-message-without-source-receipt",
        outcome: "rejected",
        targetMissionId: null,
      });
    } catch (error) {
      fabricatedSourceReceiptRejected = /matching source-owned dispatch receipt/.test(String(error?.message ?? error));
    }
    const dispatchCheckpointsBeforeReload = await client.request("/dispatch-checkpoints?limit=100");
    if (acceptedCheckpoint.checkpointId !== repeatedAcceptedCheckpoint.checkpointId
      || acceptedCheckpoint.checkpointId !== (await client.request("/dispatch-checkpoints?limit=100"))
        .checkpoints.find((item) => item.sourceCoordinationMessageId === dispatchAcceptedSource.sourceCoordinationMessageId)?.checkpointId
      || retriedMission.missionId !== acceptedMission.missionId
      || !acceptedMissionMismatchRejected || !terminalCheckpointMutationRejected
      || !fabricatedSourceReceiptRejected
      || rejectedCheckpoint.outcome !== "rejected" || expiredCheckpoint.outcome !== "expired"
      || dispatchCheckpointsBeforeReload.checkpoints.length !== 4) {
      throw new Error("Dispatch checkpoint idempotency, source correlation, terminal immutability or rejected/expired persistence failed.");
    }

    const apiCalls = [];
    const taskIdsByAgent = {};
    const sourceSensitivityTaskIdsByAgent = {};
    let sourceSensitivityMissionId = null;
    let sourceSensitivityEvidenceFactId = null;
    let sourceSensitivityCalculationId = null;
    let activeClaim = null;
    let evidenceFactId = null;
    let calculationId = null;
    let modelCallCount = 0;

    const api = async (path, method = "GET", body) => {
      apiCalls.push({ path, method });
      const result = await client.request(path, method, body);
      if (path === "/runtime/claim-next" && result.status === "claimed") activeClaim = result;
      if (path === "/runtime/evidence" && method === "POST") {
        if (activeClaim?.task?.missionId === sourceSensitivityMissionId) sourceSensitivityEvidenceFactId = result.factId;
        else evidenceFactId = result.factId;
      }
      if (path === "/runtime/calculations" && method === "POST") {
        if (activeClaim?.task?.missionId === sourceSensitivityMissionId) sourceSensitivityCalculationId = result.calcId;
        else calculationId = result.calcId;
      }
      return result;
    };

    const setAgentPermissions = async (agentId, nextPermissions = null) => {
      const opening = indexedDB.open("darkfinmo-agent-os-browser", browserAgentOsSchemaVersion);
      const db = await new Promise((resolve, reject) => {
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error ?? new Error("Could not open the Agent OS authorization test database."));
      });
      const previous = await new Promise((resolve, reject) => {
        const tx = db.transaction(["agents"], "readwrite");
        const store = tx.objectStore("agents");
        const request = store.get(agentId);
        let priorPermissions = null;
        request.onsuccess = () => {
          if (!request.result) {
            try { tx.abort(); } catch {}
            return;
          }
          priorPermissions = Array.isArray(request.result.permissions) ? [...request.result.permissions] : [];
          if (Array.isArray(nextPermissions)) store.put({ ...request.result, permissions: [...nextPermissions] });
        };
        request.onerror = () => { try { tx.abort(); } catch {} };
        tx.oncomplete = () => resolve(priorPermissions);
        tx.onerror = () => reject(tx.error ?? new Error("Could not update test agent permissions."));
        tx.onabort = () => reject(tx.error ?? new Error("Agent permission test update was aborted."));
      });
      db.close();
      if (!Array.isArray(previous)) throw new Error("Could not read permissions for " + agentId + ".");
      return previous;
    };

    const modelKernel = {
      getStatus: () => ({ loaded: true, modelId }),
      generate: async () => {
        modelCallCount += 1;
        const agentId = activeClaim?.agentId;
        const task = activeClaim?.task;
        if (!task || !agentId) throw new Error("A deterministic model call occurred without an active task claim.");
        const sourceSensitivityRun = task.missionId === sourceSensitivityMissionId;
        const activeEvidenceFactId = sourceSensitivityRun ? sourceSensitivityEvidenceFactId : evidenceFactId;
        const activeCalculationId = sourceSensitivityRun ? sourceSensitivityCalculationId : calculationId;

        const shared = {
          evidenceFactIds: [],
          calculationIds: [],
          requestReview: false,
          reviewReason: "",
          delegations: [],
        };
        const outputs = {
          "data-scout": {
            summary: "Persisted the supplied synthetic issuer excerpt with provenance metadata.",
            findings: ["One test-only user-supplied source record was stored."],
            limitations: ["No network request or independent publisher-claim verification occurred."],
            openQuestions: ["The synthetic source claim is not factual evidence."],
            confidence: 0.55,
            evidenceFactIds: [activeEvidenceFactId],
            calculationIds: [],
          },
          "quant-strategist": {
            summary: sourceSensitivityRun && task.input?.sourceBinding
              ? "Derived a hypothetical bull/base/stress sensitivity from one exact Risk-reviewed source candidate."
              : "The hypothetical 100-to-105 input produces a deterministic 5% change.",
            findings: [sourceSensitivityRun && task.input?.sourceBinding
              ? "The sensitivity base value was re-derived from the persisted Data Scout candidate."
              : "The deterministic percentage-change calculation is 5%."],
            limitations: ["Candidate truth and source independence remain unassessed; this is not a forecast or recommendation."],
            openQuestions: [],
            confidence: 0.75,
            evidenceFactIds: sourceSensitivityRun && task.input?.sourceBinding ? [activeEvidenceFactId] : [],
            calculationIds: [activeCalculationId],
          },
          "ux-intelligence": {
            summary: "Reviewed the synthetic mobile observation without inspecting the DOM or telemetry.",
            findings: ["The user-supplied observation describes a wrapping issue at 320px."],
            limitations: ["No live DOM, telemetry or customer records were accessed."],
            openQuestions: [],
            confidence: 0.75,
            evidenceFactIds: [],
            calculationIds: [],
          },
        };

        if (agentId === "risk-auditor") {
          const targetTaskId = task.input?.targetTaskId;
          const isScout = targetTaskId === taskIdsByAgent["data-scout"]
            || targetTaskId === sourceSensitivityTaskIdsByAgent["data-scout"];
          const isQuant = targetTaskId === taskIdsByAgent["quant-strategist"]
            || targetTaskId === sourceSensitivityTaskIdsByAgent["quant-strategist"];
          const isUx = targetTaskId === taskIdsByAgent["ux-intelligence"];
          if (!isScout && !isQuant && !isUx) {
            throw new Error("Risk Auditor received a target task outside this acceptance mission.");
          }
          return {
            content: JSON.stringify({
              ...shared,
              summary: "Reviewed the stored specialist artifact and its source-owned records.",
              findings: ["The verifier must independently recompute hashes and deterministic calculations."],
              limitations: ["A passing integrity review does not establish publisher-claim truth."],
              openQuestions: ["Factual corroboration remains outside this synthetic test."],
              confidence: 0.8,
              evidenceFactIds: isScout || isQuant ? [activeEvidenceFactId] : [],
              calculationIds: isQuant ? [activeCalculationId] : [],
            }),
            promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
          };
        }

        const output = outputs[agentId];
        if (!output) throw new Error("Unexpected executing role: " + agentId);
        return {
          content: JSON.stringify({ ...shared, ...output }),
          promptTokens: 12, generatedTokens: 8, inferenceTimeMs: 1,
        };
      },
    };

    // Persist a real finance-handoff source task in Entity Core's own IndexedDB.
    // This makes the cross-runtime acceptance start from the same source record
    // that the production Entity Core console reconciles, rather than a string fixture.
    await runtime.clearEntityState();
    let entityState = runtime.createInitialEntityState();
    const sourceTaskResult = runtime.createEntityTaskRecord(entityState, {
      taskId: "entity-task-specialist-execution-fixture",
      traceId: "entity-trace-specialist-execution-fixture",
      conversationId: "qa-cross-runtime-terminal-receipt",
      query: "Research the supplied issuer financial disclosure and independently review the source provenance and hypothetical calculation.",
      domain: "finance-news",
      capabilityId: "finance-news.commander-handoff",
    }, new Date(), (prefix) => prefix + "-cross-runtime-qa");
    const executionSourceTaskId = sourceTaskResult.task.taskId;
    entityState = runtime.transitionEntityTaskRecord(
      sourceTaskResult.state,
      executionSourceTaskId,
      "waiting-for-approval",
      { summary: "Finance handoff awaits explicit Commander acceptance." },
      new Date(),
      (prefix) => prefix + "-cross-runtime-qa",
    );
    const initialEntityPersistence = await runtime.saveEntityState(entityState);
    if (!initialEntityPersistence.supported || initialEntityPersistence.backend !== "indexeddb") {
      throw new Error("The Entity Core source task must persist to its source-owned IndexedDB before handoff.");
    }

    const executionSourceMessage = await coordination.sendMessage({
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Run the approved finance research and verification workflow",
      body: "This synthetic owner-approved task must remain finance-only and return verified specialist deliverables to Entity Core.",
      entityTaskRef: executionSourceTaskId,
    });
    entityState = {
      ...entityState,
      tasks: entityState.tasks.map((task) => task.taskId === executionSourceTaskId
        ? { ...task, coordinationMessageId: executionSourceMessage.messageId }
        : task),
    };
    const sourceMessagePersistence = await runtime.saveEntityState(entityState);
    if (!sourceMessagePersistence.supported || sourceMessagePersistence.backend !== "indexeddb") {
      throw new Error("The exact Coordination Bus message ID must persist against the Entity Core source task.");
    }

    const mission = await api("/missions", "POST", {
      objective: "Synthetic owner-approved finance workflow: source capture, deterministic calculation, UX review and independent Risk Auditor verification.",
      scope: "finance_only",
      priority: 3,
      sourceEntityTaskId: executionSourceTaskId,
      sourceCoordinationMessageId: executionSourceMessage.messageId,
    });
    const executionSourceDecision = await coordination.updateMessageStatus({
      messageId: executionSourceMessage.messageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: mission.missionId,
    });
    const executionSourceReceipt = executionSourceDecision.dispatchReceipt;
    if (!executionSourceReceipt || executionSourceReceipt.outcome !== "accepted"
      || executionSourceReceipt.targetMissionRef?.id !== mission.missionId) {
      throw new Error("The main specialist execution mission requires its source-owned accepted handoff receipt.");
    }
    const executionTargetCheckpoint = await api("/dispatch-checkpoints/reconcile", "POST", {
      sourceEntityTaskId: executionSourceTaskId,
      sourceCoordinationMessageId: executionSourceMessage.messageId,
      receiptId: executionSourceReceipt.receiptId,
      outcome: executionSourceReceipt.outcome,
      targetMissionId: mission.missionId,
    });
    if (executionTargetCheckpoint.outcome !== "accepted"
      || executionTargetCheckpoint.sourceReceiptId !== executionSourceReceipt.receiptId) {
      throw new Error("The main specialist execution mission requires a reconciled target dispatch checkpoint.");
    }
    entityState = runtime.transitionEntityTaskRecord(
      entityState,
      executionSourceTaskId,
      "delegated",
      {
        coordinationMessageId: executionSourceMessage.messageId,
        linkedMissionId: mission.missionId,
        summary: "Commander accepted the Finance & News handoff and created its target mission.",
      },
      new Date(),
      (prefix) => prefix + "-cross-runtime-qa",
    );
    const delegatedEntityPersistence = await runtime.saveEntityState(entityState);
    if (!delegatedEntityPersistence.supported || delegatedEntityPersistence.backend !== "indexeddb") {
      throw new Error("The delegated Entity Core task and linked mission must persist to Entity Core IndexedDB.");
    }
    const readExecutionHandoff = async (messageId) => {
      if (messageId !== executionSourceMessage.messageId) return null;
      return (await coordination.listMessages("entity-core", 200))
        .find((item) => item.messageId === messageId) ?? null;
    };
    const tasks = {};
    const taskSpecs = [
      {
        agentId: "data-scout", taskType: "finance_research",
        objective: "Store one synthetic user-supplied issuer excerpt with provenance.",
        input: { sources: [{
          sourceName: "Synthetic issuer disclosure fixture",
          publicationDate: "2026-12-06",
          eventDate: "2026-12-06",
          claim: "Synthetic test fixture: one issuer filing excerpt was supplied.",
          sourceLocation: "https://www.rbi.org.in/",
          retrievedAtUtc: new Date().toISOString(),
          ttlSeconds: 3600,
          content: "Synthetic test excerpt only. No real issuer disclosure or market statement is asserted.",
        }] },
      },
      {
        agentId: "quant-strategist", taskType: "finance_calculation",
        objective: "Calculate a deterministic change using hypothetical supplied values.",
        input: { calculation: { operation: "percent_change", fromValue: 100, toValue: 105 } },
      },
      {
        agentId: "ux-intelligence", taskType: "ux_audit",
        objective: "Review a user-supplied synthetic 320px mobile observation.",
        input: { uxObservations: [{
          observationId: "indexeddb-mobile-fixture",
          area: "Finance report",
          observation: "At 320px the risk-summary label wraps and pushes its value below the fold.",
          severity: "medium",
          viewport: "320px",
        }] },
      },
    ];

    const taskCollectionPath = "/missions/" + encodeURIComponent(mission.missionId) + "/tasks";
    let malformedInputRejected = false;
    try {
      await api(taskCollectionPath, "POST", {
        ...taskSpecs[0], input: { sources: [] }, requestedByAgentId: "commander", priority: 3,
      });
    } catch (error) {
      malformedInputRejected = /user-supplied official source records/.test(String(error?.message ?? error));
    }
    if (!malformedInputRejected) throw new Error("Malformed task input was accepted into the queue.");

    const savedScoutPermissions = await setAgentPermissions("data-scout");
    try {
      await setAgentPermissions("data-scout", savedScoutPermissions.filter((item) => item !== "tasks.execute"));
      let missingExecutionPermissionRejected = false;
      try {
        await api(taskCollectionPath, "POST", { ...taskSpecs[0], requestedByAgentId: "commander", priority: 3 });
      } catch (error) {
        missingExecutionPermissionRejected = /tasks.execute/.test(String(error?.message ?? error));
      }
      if (!missingExecutionPermissionRejected) throw new Error("A recipient without tasks.execute permission received queued work.");

      await setAgentPermissions("data-scout", savedScoutPermissions.filter((item) => item !== "finance.research.readonly"));
      let missingToolPermissionRejected = false;
      try {
        await api(taskCollectionPath, "POST", { ...taskSpecs[0], requestedByAgentId: "commander", priority: 3 });
      } catch (error) {
        missingToolPermissionRejected = /finance.research.readonly/.test(String(error?.message ?? error));
      }
      if (!missingToolPermissionRejected) throw new Error("A recipient without its tool-specific permission received queued work.");
    } finally {
      await setAgentPermissions("data-scout", savedScoutPermissions);
    }

    for (const spec of taskSpecs) {
      const result = await api(taskCollectionPath, "POST", {
        ...spec, requestedByAgentId: "commander", priority: 3,
      });
      tasks[spec.agentId] = result;
    }

    for (const agentId of ["data-scout", "quant-strategist", "ux-intelligence"]) {
      taskIdsByAgent[agentId] = tasks[agentId].taskId;
    }
    const riskSpecs = [
      ["data-scout", tasks["data-scout"].taskId],
      ["quant-strategist", tasks["quant-strategist"].taskId],
      ["ux-intelligence", tasks["ux-intelligence"].taskId],
    ];
    for (const [targetAgentId, targetTaskId] of riskSpecs) {
      const result = await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
        agentId: "risk-auditor",
        requestedByAgentId: "commander",
        taskType: "risk_review",
        objective: "Independently review the completed " + targetAgentId + " artifact and source-owned integrity records.",
        input: { targetTaskId },
        priority: 3,
      });
      if (!tasks["risk-auditor"]) tasks["risk-auditor"] = [];
      tasks["risk-auditor"].push(result);
    }

    await runtime.activateSyntheticKernelAttestation(modelName);
    await api("/models/register", "POST", { modelName });
    for (const agentId of ["data-scout", "quant-strategist", "ux-intelligence", "risk-auditor"]) {
      await api("/models/assign", "POST", { agentId, modelName });
    }

    // Auto-dispatch must claim the exact selected task, not a higher-priority
    // manually queued task owned by the same specialist in the same mission.
    const autoClaimMission = await client.request("/missions", "POST", {
      objective: "Exact auto-dispatch claim isolation acceptance fixture.",
      scope: "finance_only",
      priority: 3,
    });
    const autoClaimTaskPath = "/missions/" + encodeURIComponent(autoClaimMission.missionId) + "/tasks";
    const manualHighPriorityTask = await client.request(autoClaimTaskPath, "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Manual task must remain untouched by the automatic coordinator.",
      input: { ...taskSpecs[0].input, autoDispatch: false },
      priority: 5,
    });
    const autoApprovedTask = await client.request(autoClaimTaskPath, "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Automatically approved task selected by exact task identity.",
      input: { ...taskSpecs[0].input, autoDispatch: true },
      priority: 2,
    });
    let missingAutomaticTaskIdRejected = false;
    try {
      await client.request("/runtime/claim-next", "POST", {
        agentId: "data-scout",
        missionId: autoClaimMission.missionId,
        autoDispatchOnly: true,
      });
    } catch (error) {
      missingAutomaticTaskIdRejected = /Automatic task claims require an exact task ID/.test(String(error?.message ?? error));
    }
    if (!missingAutomaticTaskIdRejected) {
      throw new Error("An automatic-only claim without task identity must fail closed.");
    }

    let autoClaimResult = null;
    try {
      autoClaimResult = await client.request("/runtime/claim-next", "POST", {
        agentId: "data-scout",
        missionId: autoClaimMission.missionId,
        taskId: autoApprovedTask.taskId,
        autoDispatchOnly: true,
      });
      if (autoClaimResult.status !== "claimed"
        || autoClaimResult.task?.taskId !== autoApprovedTask.taskId
        || autoClaimResult.task?.input?.autoDispatch !== true) {
        throw new Error("The automatic claim did not return the exact auto-approved task.");
      }
      const afterAutoClaim = await client.request("/missions?limit=100");
      const autoClaimMissionAfter = afterAutoClaim.missions.find((item) => item.missionId === autoClaimMission.missionId);
      const manualAfterAutoClaim = autoClaimMissionAfter?.tasks?.find((item) => item.taskId === manualHighPriorityTask.taskId);
      if (manualAfterAutoClaim?.status !== "queued") {
        throw new Error("The higher-priority manual task was changed by the automatic claim.");
      }
      await client.request("/runtime/fail", "POST", {
        agentId: "data-scout",
        taskId: autoApprovedTask.taskId,
        runId: autoClaimResult.runId,
        reason: "Automatic task-claim acceptance fixture completed; releasing its temporary lease.",
      });
      autoClaimResult = null;

      const manualRejectedFromAutoLane = await client.request("/runtime/claim-next", "POST", {
        agentId: "data-scout",
        missionId: autoClaimMission.missionId,
        taskId: manualHighPriorityTask.taskId,
        autoDispatchOnly: true,
      });
      if (manualRejectedFromAutoLane.status !== "idle") {
        throw new Error("A manually queued task was eligible for an automatic-only claim.");
      }
      const afterManualRejection = await client.request("/missions?limit=100");
      const manualAfterRejection = afterManualRejection.missions
        .find((item) => item.missionId === autoClaimMission.missionId)?.tasks
        ?.find((item) => item.taskId === manualHighPriorityTask.taskId);
      if (manualAfterRejection?.status !== "queued") {
        throw new Error("The manual task must remain queued after an automatic-only claim rejects it.");
      }
    } finally {
      if (autoClaimResult?.status === "claimed" && autoClaimResult.runId) {
        await client.request("/runtime/fail", "POST", {
          agentId: "data-scout",
          taskId: autoApprovedTask.taskId,
          runId: autoClaimResult.runId,
          reason: "Cleanup after exact auto-dispatch task-claim acceptance.",
        });
      }
    }

    const savedQuantPermissions = await setAgentPermissions("quant-strategist");
    try {
      await setAgentPermissions("quant-strategist", savedQuantPermissions.filter((item) => item !== "finance.calculate"));
      let claimPermissionRevalidated = false;
      try {
        await api("/runtime/claim-next", "POST", { agentId: "quant-strategist", missionId: mission.missionId });
      } catch (error) {
        claimPermissionRevalidated = /finance.calculate/.test(String(error?.message ?? error));
      }
      if (!claimPermissionRevalidated) throw new Error("A queued task was claimed after the target's tool permission had been removed.");
    } finally {
      await setAgentPermissions("quant-strategist", savedQuantPermissions);
    }

    const runs = [];
    for (const agentId of ["data-scout", "quant-strategist", "ux-intelligence"]) {
      const result = await runtime.runBrowserAgentTask(
        api, modelKernel, agentId, undefined, mission.missionId, readExecutionHandoff,
      );
      if (result.status !== "completed" || result.workspaceSaved !== true) {
        throw new Error(agentId + " did not complete and persist its private workspace result: " + (result.error ?? JSON.stringify(result)));
      }
      runs.push(result);
    }

    for (const targetAgentId of ["data-scout", "quant-strategist", "ux-intelligence"]) {
      const result = await runtime.runBrowserAgentTask(
        api, modelKernel, "risk-auditor", undefined, mission.missionId, readExecutionHandoff,
      );
      if (result.status !== "completed" || result.verification?.passed !== true || result.workspaceSaved !== true) {
        throw new Error("Risk Auditor failed its " + targetAgentId + " review or private workspace closeout: " + (result.error ?? JSON.stringify(result.verification ?? result)));
      }
      runs.push(result);
    }

    const expectedWorkspaceTaskIds = {
      "data-scout": [tasks["data-scout"].taskId],
      "quant-strategist": [tasks["quant-strategist"].taskId],
      "ux-intelligence": [tasks["ux-intelligence"].taskId],
      "risk-auditor": tasks["risk-auditor"].map((item) => item.taskId),
    };
    const privateWorkspaceViews = {};
    for (const workspaceAgentId of Object.keys(expectedWorkspaceTaskIds)) {
      privateWorkspaceViews[workspaceAgentId] = await api("/workspaces/" + encodeURIComponent(workspaceAgentId));
    }
    const privateWorkspaceOwnershipValid = Object.entries(privateWorkspaceViews).every(([workspaceAgentId, workspace]) => {
      const entries = Array.isArray(workspace.entries) ? workspace.entries : [];
      return entries.every((entry) => entry.agentId === workspaceAgentId && entry.visibility === "private")
        && expectedWorkspaceTaskIds[workspaceAgentId].every((sourceTaskId) => entries.some((entry) =>
          entry.entryType === "task_result" && entry.sourceTaskId === sourceTaskId
          && entry.createdByAgentId === workspaceAgentId
        ));
    });
    if (!privateWorkspaceOwnershipValid) {
      throw new Error("One or more Browser Agent OS employees failed to persist a task-linked result in their own private workspace.");
    }
    const savedScoutTaskResult = privateWorkspaceViews["data-scout"].entries.find((entry) =>
      entry.entryType === "task_result" && entry.sourceTaskId === tasks["data-scout"].taskId
    );
    const repeatedScoutTaskResult = await api("/workspaces/entries", "POST", {
      agentId: "data-scout", entryType: "task_result",
      title: savedScoutTaskResult.title, content: savedScoutTaskResult.content,
      missionId: savedScoutTaskResult.missionId, sourceTaskId: savedScoutTaskResult.sourceTaskId,
    });
    if (repeatedScoutTaskResult.entryId !== savedScoutTaskResult.entryId) {
      throw new Error("Retrying an already persisted Browser Agent OS task result created a duplicate workspace entry.");
    }

    let crossAgentWorkspaceWriteRejected = false;
    try {
      await api("/workspaces/entries", "POST", {
        agentId: "quant-strategist", entryType: "task_result",
        title: "Rejected cross-agent workspace write",
        content: "This fixture must not be saved in another employee's private workspace.",
        missionId: mission.missionId, sourceTaskId: tasks["data-scout"].taskId,
      });
    } catch (error) {
      crossAgentWorkspaceWriteRejected = /same agent and mission as a completed task/.test(String(error?.message ?? error));
    }
    if (!crossAgentWorkspaceWriteRejected) {
      throw new Error("A completed task-result record was allowed to cross into a different agent's private workspace.");
    }

    const workspaceProbeMission = await api("/missions", "POST", {
      objective: "Private workspace continuity acceptance probe.",
      scope: "finance_only", priority: 3,
    });
    const workspaceProbeTask = await api("/missions/" + encodeURIComponent(workspaceProbeMission.missionId) + "/tasks", "POST", {
      ...taskSpecs[0],
      objective: "Read prior Data Scout private workspace notes for this bounded research task.",
      requestedByAgentId: "commander", priority: 3,
    });
    const workspaceProbeClaim = await api("/runtime/claim-next", "POST", {
      agentId: "data-scout", missionId: workspaceProbeMission.missionId, taskId: workspaceProbeTask.taskId,
    });
    if (workspaceProbeClaim.status !== "claimed" || !workspaceProbeClaim.runId) {
      throw new Error("The private workspace continuity probe could not claim its exact Data Scout task.");
    }
    const workspaceProbeContext = await api("/runtime/context?agentId=data-scout&taskId=" + encodeURIComponent(workspaceProbeTask.taskId));
    const probeWorkspaceEntries = Array.isArray(workspaceProbeContext.workspaceEntries) ? workspaceProbeContext.workspaceEntries : [];
    const scoutWorkspaceLoaded = probeWorkspaceEntries.some((entry) =>
      entry.agentId === "data-scout" && entry.sourceTaskId === tasks["data-scout"].taskId
    );
    const crossAgentWorkspaceExcluded = probeWorkspaceEntries.every((entry) => entry.agentId === "data-scout")
      && !JSON.stringify(probeWorkspaceEntries).includes("100-to-105 input produces");
    await api("/runtime/fail", "POST", {
      agentId: "data-scout", taskId: workspaceProbeTask.taskId, runId: workspaceProbeClaim.runId,
      reason: "Cleanup after the private workspace context-read acceptance probe.",
    });
    if (!scoutWorkspaceLoaded || !crossAgentWorkspaceExcluded) {
      throw new Error("A new Data Scout task did not receive its own persisted workspace notes, or another agent's private workspace crossed the boundary.");
    }

    const [missionList,evidence,calculations,artifacts,checkpoints,toolInvocations,modelInvocations,verifications,runList,assignments,scoutMemory,quantMemory,uxMemory,riskMemory] = await Promise.all([
      api("/missions?limit=80"),
      api("/evidence?missionId=" + encodeURIComponent(mission.missionId)),
      api("/calculations?missionId=" + encodeURIComponent(mission.missionId)),
      api("/artifacts?missionId=" + encodeURIComponent(mission.missionId)),
      api("/checkpoints?limit=100"),
      api("/tool-invocations?limit=100"),
      api("/models/invocations?missionId=" + encodeURIComponent(mission.missionId)),
      api("/verifications?missionId=" + encodeURIComponent(mission.missionId)),
      api("/runs?limit=100"),
      api("/models/assignments"),
      api("/memory?agentId=data-scout"),
      api("/memory?agentId=quant-strategist"),
      api("/memory?agentId=ux-intelligence"),
      api("/memory?agentId=risk-auditor"),
    ]);

    const missionRecord = missionList.missions.find((item) => item.missionId === mission.missionId);
    const missionTasks = missionRecord?.tasks ?? [];
    const expectedTaskIds = [
      tasks["data-scout"].taskId,
      tasks["quant-strategist"].taskId,
      tasks["ux-intelligence"].taskId,
      ...tasks["risk-auditor"].map((item) => item.taskId),
    ];
    const missionCheckpoints = checkpoints.checkpoints.filter((item) => expectedTaskIds.includes(item.taskId));
    const missionTools = toolInvocations.invocations.filter((item) => expectedTaskIds.includes(item.taskId));
    const missionRuns = runList.runs.filter((item) => expectedTaskIds.includes(item.taskId));
    const taskOwners = new Map(missionTasks.map((item) => [item.taskId, item.agentId]));
    const runByTask = new Map(missionRuns.map((item) => [item.taskId, item]));
    const targetTaskIds = [tasks["data-scout"].taskId, tasks["quant-strategist"].taskId, tasks["ux-intelligence"].taskId];
    const allTaskRunLinksMatch = missionRuns.every((item) =>
      item.missionId === mission.missionId && item.agentId === taskOwners.get(item.taskId) && item.status === "completed"
    );
    const allTasksRetainAcceptedSourceLineage = missionTasks.length === 6 && missionTasks.every((item) =>
      item.sourceEntityTaskId === executionSourceTaskId
      && item.sourceCoordinationMessageId === executionSourceMessage.messageId
    );
    const allToolRunLinksMatch = missionTools.every((item) => {
      const run = runByTask.get(item.taskId);
      return Boolean(run && item.missionId === mission.missionId && item.agentId === run.agentId && item.runId === run.runId);
    });
    const allCheckpointRunLinksMatch = missionCheckpoints.every((item) => {
      const run = runByTask.get(item.taskId);
      return Boolean(run && item.agentId === run.agentId && item.runId === run.runId);
    });
    const allModelRunLinksMatch = modelInvocations.invocations.every((item) => {
      const run = runByTask.get(item.taskId);
      return Boolean(run && item.missionId === mission.missionId && item.agentId === run.agentId
        && item.taskRunId === run.runId && item.modelId === modelName && item.status === "succeeded");
    });
    const allArtifactsMatchOwners = artifacts.artifacts.every((item) =>
      item.missionId === mission.missionId && item.agentId === taskOwners.get(item.taskId)
    );
    const allVerificationsAreInvocationBound = verifications.verifications.every((item) => {
      const targetRun = runByTask.get(item.taskId);
      const reviewerRun = runByTask.get(item.reviewerTaskId);
      const targetArtifact = artifacts.artifacts.find((artifact) => artifact.artifactId === item.targetArtifactId);
      const reviewerInvocation = missionTools.find((invocation) => invocation.invocationId === item.reviewerInvocationId);
      return item.reviewerAgentId === "risk-auditor" &&
        item.reviewerToolId === "evidence-validator" &&
        targetTaskIds.includes(item.taskId) &&
        item.passed === true &&
        typeof item.reviewerOutputHash === "string" &&
        item.reviewerOutputHash === reviewerInvocation?.outputHash &&
        item.reviewerInputHash === reviewerInvocation?.inputHash &&
        reviewerInvocation?.toolId === "evidence-validator" &&
        reviewerInvocation?.status === "succeeded" &&
        reviewerInvocation?.agentId === "risk-auditor" &&
        reviewerInvocation?.taskId === item.reviewerTaskId &&
        reviewerInvocation?.runId === item.reviewerRunId &&
        taskOwners.get(item.reviewerTaskId) === "risk-auditor" &&
        reviewerRun?.runId === item.reviewerRunId &&
        reviewerRun?.taskId === item.reviewerTaskId &&
        reviewerRun?.agentId === "risk-auditor" &&
        reviewerRun?.missionId === mission.missionId &&
        reviewerRun?.status === "completed" &&
        targetRun?.runId === item.targetRunId &&
        targetRun?.taskId === item.taskId &&
        targetRun?.missionId === mission.missionId &&
        targetRun?.agentId === taskOwners.get(item.taskId) &&
        targetRun?.status === "completed" &&
        targetArtifact?.taskId === item.taskId &&
        targetArtifact?.missionId === mission.missionId &&
        targetArtifact?.contentHash === item.targetArtifactHash &&
        targetArtifact?.createdAt === targetRun?.finishedAt;
    });
    const privateMemories = {
      "data-scout": scoutMemory.memories,
      "quant-strategist": quantMemory.memories,
      "ux-intelligence": uxMemory.memories,
      "risk-auditor": riskMemory.memories,
    };
    const expectedMemoryTaskIds = {
      "data-scout": [tasks["data-scout"].taskId],
      "quant-strategist": [tasks["quant-strategist"].taskId],
      "ux-intelligence": [tasks["ux-intelligence"].taskId],
      "risk-auditor": tasks["risk-auditor"].map((item) => item.taskId),
    };
    const privateMemoryOwnershipValid = Object.entries(privateMemories).every(([agentId, memories]) =>
      memories.length === expectedMemoryTaskIds[agentId].length
      && memories.every((item) => item.agentId === agentId && expectedMemoryTaskIds[agentId].includes(item.taskId))
    );
    const persistedAssignmentsValid = ["data-scout", "quant-strategist", "ux-intelligence", "risk-auditor"]
      .every((agentId) => assignments.assignments.some((item) =>
        item.agentId === agentId && item.modelName === modelName && item.modelAvailable === true
      ));
    const evidenceId = evidence.evidence[0]?.factId;
    const calcId = calculations.calculations[0]?.calcId;
    if (!evidenceId || !calcId) throw new Error("Evidence or calculation did not persist to IndexedDB.");
    if (missionTasks.length !== 6 || missionTasks.some((item) => item.status !== "completed")) {
      throw new Error("Not all six IndexedDB-backed tasks reached completed status: " + JSON.stringify(missionTasks.map((item) => [item.agentId,item.status])));
    }
    const targetTasksPassed = ["data-scout", "quant-strategist", "ux-intelligence"]
      .every((agentId) => missionTasks.find((item) => item.taskId === tasks[agentId].taskId)?.verificationStatus === "passed");
    if (!targetTasksPassed || verifications.verifications.length !== 3 || !allVerificationsAreInvocationBound
      || verifications.verifications.some((item) => item.passed !== true)) {
      throw new Error("One or more independent Risk Auditor verifications did not pass.");
    }
    if (artifacts.artifacts.length !== 6) throw new Error("Expected six persisted specialist/reviewer artifacts; found " + artifacts.artifacts.length);
    if (missionCheckpoints.length !== 6) throw new Error("Expected six persisted run checkpoints; found " + missionCheckpoints.length);
    if (missionTools.length !== 6) throw new Error("Expected six persisted tool records, including the three independent verifier invocations; found " + missionTools.length);
    if (modelInvocations.invocations.length !== 6) throw new Error("Expected six model-invocation metadata records; found " + modelInvocations.invocations.length);
    if (verifications.verifications.length !== 3) throw new Error("Expected three Risk Auditor verification records; found " + verifications.verifications.length);
    if (missionRuns.length !== 6 || missionRuns.some((item) => item.status !== "completed") || !allTaskRunLinksMatch) {
      throw new Error("Expected six completed source-owned execution runs with exact task and agent ownership.");
    }
    if (!allToolRunLinksMatch || !allCheckpointRunLinksMatch || !allModelRunLinksMatch || !allArtifactsMatchOwners || !allVerificationsAreInvocationBound) {
      throw new Error("A persisted receipt, checkpoint, model invocation, artifact or verification failed exact task/run/agent correlation.");
    }
    if (!allTasksRetainAcceptedSourceLineage) {
      throw new Error("One or more specialist or Risk Auditor tasks lost the accepted Entity Core source task/message lineage.");
    }
    if (!privateMemoryOwnershipValid) {
      throw new Error("Private memory was missing, crossed agent boundaries or linked to the wrong task.");
    }
    if (!persistedAssignmentsValid) {
      throw new Error("One or more specialist model assignments did not persist with the commissioned model identity.");
    }
    if (evidence.evidence[0].verificationStatus !== "unverified_search_lead") {
      throw new Error("The test source must remain explicitly unverified.");
    }
    if (calculations.calculations[0].result.percentChange !== 5) {
      throw new Error("The deterministic browser calculation did not persist the expected result.");
    }
    if (runs.length !== 6 || modelCallCount !== 6) throw new Error("The deterministic injected model did not complete six expected role calls.");

    // Reconcile the real Entity Core task against source-owned Coordination Bus
    // and Browser Agent OS records. This calls the same read-only projection and
    // closeout functions used by the production Entity Core mission surface.
    const projectionCore = {
      async listMissions(limit) {
        return (await client.request("/missions?limit=" + limit)).missions;
      },
      async listRuns(input = {}) {
        return (await client.request("/runs?limit=" + (input.limit ?? 100))).runs;
      },
      async listModelInvocations(input = {}) {
        return (await client.request("/models/invocations?limit=" + (input.limit ?? 100))).invocations;
      },
      async listStored(storeName, input = {}) {
        const routes = {
          evidence: ["/evidence", "evidence"],
          artifacts: ["/artifacts", "artifacts"],
          checkpoints: ["/checkpoints", "checkpoints"],
          toolInvocations: ["/tool-invocations", "invocations"],
          verifications: ["/verifications", "verifications"],
          riskVetoes: ["/risk-vetoes", "vetoes"],
          trace: ["/trace", "trace"],
        };
        const route = routes[storeName];
        if (!route) throw new Error("Unsupported read-only Browser Agent OS projection store: " + storeName);
        const result = await client.request(route[0] + "?limit=" + (input.limit ?? 100));
        return result[route[1]];
      },
    };
    const handoffProjection = await runtime.createBrowserAgentOSHandoffProjection({
      core: projectionCore,
      now: () => new Date(),
    }).project({
      missionLimit: 200,
      taskLimit: 1000,
      evidenceLimit: 500,
      modelInvocationLimit: 500,
      executionReceiptLimit: 200,
    });
    const [entityStateBeforeCloseout, sourceMessages, sourceReceipt] = await Promise.all([
      runtime.loadEntityState(),
      coordination.listMessages("entity-core", 200),
      coordination.getDispatchReceipt(executionSourceReceipt.receiptId),
    ]);
    const sourceTaskBeforeCloseout = entityStateBeforeCloseout?.tasks?.find((item) => item.taskId === executionSourceTaskId);
    const mainExecutionAcceptedMessage = sourceMessages.find((item) => item.messageId === executionSourceMessage.messageId);
    const missionForCloseout = (await api("/missions?limit=80"))
      .missions.find((item) => item.missionId === mission.missionId);
    const sourceMessageIdentity = mainExecutionAcceptedMessage ? {
      entityTaskRef: mainExecutionAcceptedMessage.entityTaskRef,
      senderSystem: mainExecutionAcceptedMessage.senderSystem,
      senderId: mainExecutionAcceptedMessage.senderId,
      recipientSystem: mainExecutionAcceptedMessage.recipientSystem,
      recipientId: mainExecutionAcceptedMessage.recipientId,
      messageType: mainExecutionAcceptedMessage.messageType,
      status: mainExecutionAcceptedMessage.status,
      missionRef: mainExecutionAcceptedMessage.missionRef,
      messageId: mainExecutionAcceptedMessage.messageId,
    } : null;
    if (!sourceTaskBeforeCloseout || sourceTaskBeforeCloseout.taskId !== executionSourceTaskId
      || sourceTaskBeforeCloseout.status !== "delegated"
      || sourceTaskBeforeCloseout.coordinationMessageId !== executionSourceMessage.messageId
      || sourceTaskBeforeCloseout.linkedMissionId !== mission.missionId
      || !mainExecutionAcceptedMessage || mainExecutionAcceptedMessage.entityTaskRef !== executionSourceTaskId
      || mainExecutionAcceptedMessage.senderSystem !== "entity-core" || mainExecutionAcceptedMessage.senderId !== "entity-core"
      || mainExecutionAcceptedMessage.recipientSystem !== "agent-os" || mainExecutionAcceptedMessage.recipientId !== "commander"
      || mainExecutionAcceptedMessage.messageType !== "handoff" || mainExecutionAcceptedMessage.status !== "completed"
      || mainExecutionAcceptedMessage.missionRef !== mission.missionId
      || !sourceReceipt || sourceReceipt.outcome !== "accepted"
      || sourceReceipt.sourceTaskRef?.id !== executionSourceTaskId
      || sourceReceipt.sourceMessageRef?.id !== executionSourceMessage.messageId
      || sourceReceipt.targetMissionRef?.id !== mission.missionId
      || !missionForCloseout) {
      throw new Error("Cross-runtime source identity mismatch: " + JSON.stringify({
        expected: { sourceTaskId: executionSourceTaskId, messageId: executionSourceMessage.messageId, missionId: mission.missionId },
        actualTask: sourceTaskBeforeCloseout ? {
          taskId: sourceTaskBeforeCloseout.taskId,
          status: sourceTaskBeforeCloseout.status,
          coordinationMessageId: sourceTaskBeforeCloseout.coordinationMessageId,
          linkedMissionId: sourceTaskBeforeCloseout.linkedMissionId,
        } : null,
        actualMessage: sourceMessageIdentity,
        actualReceipt: sourceReceipt ? {
          receiptId: sourceReceipt.receiptId,
          outcome: sourceReceipt.outcome,
          sourceTaskRef: sourceReceipt.sourceTaskRef,
          sourceMessageRef: sourceReceipt.sourceMessageRef,
          targetMissionRef: sourceReceipt.targetMissionRef,
        } : null,
        missionFound: Boolean(missionForCloseout),
      }));
    }
    const closeout = await runtime.reconcileEntityCoreMissionTerminalReceipt({
      sourceTask: sourceTaskBeforeCloseout,
      message: mainExecutionAcceptedMessage,
      dispatchReceipt: sourceReceipt,
      mission: missionForCloseout,
      handoffProjection,
    });
    if (!closeout.terminalReceipt
      || closeout.receiptSummary.closeoutAssessment?.ready !== true
      || closeout.receiptSummary.taskCoverage !== "complete"
      || closeout.receiptSummary.receiptCoverage !== "complete"
      || closeout.receiptSummary.receipts.length !== 6
      || closeout.terminalReceipt.targetTaskCount !== 6
      || closeout.terminalReceipt.receiptCount !== 6
      || closeout.terminalReceipt.verifiedSpecialistTaskCount !== 3
      || closeout.terminalReceipt.riskReviewTaskCount !== 3
      || closeout.terminalReceipt.openCriticalVetoCount !== 0) {
      const [allMissionRuns, allMissionTrace] = await Promise.all([
        projectionCore.listRuns({ limit: 200 }),
        projectionCore.listStored("trace", { limit: 2400 }),
      ]);
      const skippedRunIds = new Set((handoffProjection.skipped?.executionReceipts ?? []).map((item) => item.sourceRef));
      const skippedRunDiagnostics = allMissionRuns.filter((run) => skippedRunIds.has(run.runId)).map((run) => {
        const task = missionForCloseout.tasks.find((item) => item.taskId === run.taskId);
        const relevantTraces = allMissionTrace.filter((trace) =>
          trace.agentId === run.agentId && (
            (trace.details?.taskId === run.taskId && trace.details?.runId === run.runId)
            || (trace.details?.reviewerTaskId === run.taskId && trace.details?.reviewerRunId === run.runId)
            || trace.details?.reviewerRunId === run.runId
          )
        );
        return {
          run: {
            runId: run.runId, taskId: run.taskId, agentId: run.agentId,
            status: run.status, startedAt: run.startedAt, finishedAt: run.finishedAt,
          },
          task: task ? {
            taskId: task.taskId, taskType: task.taskType, agentId: task.agentId,
            status: task.status, completedAt: task.completedAt, updatedAt: task.updatedAt,
          } : null,
          traces: relevantTraces.map((trace) => ({
            eventType: trace.eventType, agentId: trace.agentId, createdAt: trace.createdAt,
            details: {
              taskId: trace.details?.taskId, runId: trace.details?.runId,
              reviewerTaskId: trace.details?.reviewerTaskId, reviewerRunId: trace.details?.reviewerRunId,
              verificationId: trace.details?.verificationId, targetTaskId: trace.details?.targetTaskId,
            },
          })),
        };
      });
      throw new Error("Cross-runtime closeout did not produce six terminal receipts and three distinct Risk-verified specialist deliverables: "
        + JSON.stringify({
          assessment: closeout.receiptSummary.closeoutAssessment,
          projectionExecutionReceipts: handoffProjection.summary?.executionReceipts,
          skippedExecutionReceipts: handoffProjection.skipped?.executionReceipts,
          skippedRunDiagnostics,
          projectedReceiptOwners: handoffProjection.executionReceipts.map((item) => ({
            taskId: item.taskRef?.id, agentId: item.agentId, outcome: item.outcome,
            verificationStatus: item.verificationStatus,
          })),
        }));
    }
    const entityStateWithTerminalReceipt = runtime.updateEntityTaskMissionProgress(
      entityStateBeforeCloseout,
      executionSourceTaskId,
      mission.missionId,
      {
        missionStatus: closeout.missionStatus,
        totalTasks: closeout.totalTasks,
        completedTasks: closeout.completedTasks,
        failedTasks: closeout.failedTasks,
        activeTasks: closeout.activeTasks,
        latestSummary: closeout.latestSummary,
        updatedAt: closeout.updatedAt,
        receiptSummary: closeout.receiptSummary,
        terminalReceipt: closeout.terminalReceipt,
      },
      (prefix) => prefix + "-cross-runtime-closeout",
    );
    const terminalReceiptPersistence = await runtime.saveEntityState(entityStateWithTerminalReceipt);
    const entityStateAfterCloseout = await runtime.loadEntityState();
    const persistedSourceTask = entityStateAfterCloseout?.tasks?.find((item) => item.taskId === executionSourceTaskId);
    const persistedTerminalReceipt = persistedSourceTask?.linkedMissionProgress?.terminalReceipt;
    if (!terminalReceiptPersistence.supported || terminalReceiptPersistence.backend !== "indexeddb"
      || persistedSourceTask?.status !== "delegated"
      || persistedSourceTask.linkedMissionProgress?.receiptSummary?.closeoutAssessment?.ready !== true
      || JSON.stringify(persistedTerminalReceipt) !== JSON.stringify(closeout.terminalReceipt)) {
      throw new Error("Entity Core did not persist the complete source-owned terminal mission receipt to its IndexedDB store.");
    }
    let terminalReceiptMutationRejected = false;
    try {
      runtime.updateEntityTaskMissionProgress(
        entityStateAfterCloseout,
        executionSourceTaskId,
        mission.missionId,
        {
          missionStatus: closeout.missionStatus,
          totalTasks: closeout.totalTasks,
          completedTasks: closeout.completedTasks,
          failedTasks: closeout.failedTasks,
          activeTasks: closeout.activeTasks,
          latestSummary: closeout.latestSummary,
          updatedAt: closeout.updatedAt,
          receiptSummary: closeout.receiptSummary,
          terminalReceipt: {
            ...closeout.terminalReceipt,
            resultHash: "sha256:" + "0".repeat(64),
          },
        },
        (prefix) => prefix + "-tampered-terminal-closeout",
      );
    } catch (error) {
      terminalReceiptMutationRejected = /immutable/i.test(String(error?.message ?? error));
    }
    if (!terminalReceiptMutationRejected) {
      throw new Error("Entity Core accepted an attempted mutation of its persisted terminal mission receipt.");
    }

    // Execute a separate production Browser Agent OS source-bound sensitivity
    // workflow through the real task/tool/Risk APIs. Its records stay in the
    // Browser Agent OS IndexedDB ledger and must all be reconstructed after the
    // following full Chromium page reload.
    const sourceSensitivityMission = await api("/missions", "POST", {
      objective: "Browser Agent OS source-candidate-derived Quant sensitivity recovery acceptance fixture.",
      scope: "finance_only",
      priority: 3,
    });
    sourceSensitivityMissionId = sourceSensitivityMission.missionId;
    const sourceSensitivityTaskCollectionPath = "/missions/" + encodeURIComponent(sourceSensitivityMissionId) + "/tasks";
    const sourceSensitivityScoutTask = await api(sourceSensitivityTaskCollectionPath, "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      objective: "Capture one synthetic issuer statement with provenance for a source-bound sensitivity test.",
      priority: 3,
      input: {
        sources: [{
          sourceName: "Synthetic Acme Holdings filing fixture",
          publicationDate: "2026-12-08",
          eventDate: "2026-12-08",
          claim: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.",
          sourceLocation: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=browser-source-bound-sensitivity-fixture",
          retrievedAtUtc: new Date().toISOString(),
          ttlSeconds: 3600,
          content: "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26. This sentence is a synthetic acceptance fixture and does not report real company financial results.",
        }],
      },
    });
    sourceSensitivityTaskIdsByAgent["data-scout"] = sourceSensitivityScoutTask.taskId;
    const sourceSensitivityScoutRun = await runtime.runBrowserAgentTask(
      api, modelKernel, "data-scout", undefined, sourceSensitivityMissionId, readExecutionHandoff,
    );
    if (sourceSensitivityScoutRun.status !== "completed" || !sourceSensitivityEvidenceFactId) {
      throw new Error("Browser Agent OS Data Scout did not complete the source-candidate recovery fixture: "
        + JSON.stringify(sourceSensitivityScoutRun));
    }

    const sourceSensitivityScoutRiskTask = await api(sourceSensitivityTaskCollectionPath, "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      objective: "Independently verify the synthetic Data Scout source capture and candidate lineage.",
      input: { targetTaskId: sourceSensitivityScoutTask.taskId },
      priority: 3,
    });
    const sourceSensitivityScoutRiskRun = await runtime.runBrowserAgentTask(
      api, modelKernel, "risk-auditor", undefined, sourceSensitivityMissionId, readExecutionHandoff,
    );
    if (sourceSensitivityScoutRiskRun.status !== "completed" || sourceSensitivityScoutRiskRun.verification?.passed !== true) {
      throw new Error("Browser Agent OS Risk Auditor did not pass the source-candidate review: "
        + JSON.stringify(sourceSensitivityScoutRiskRun));
    }
    const scoutRiskDiagnostics = await Promise.all([
      api("/missions?limit=100"),
      api("/evidence?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/artifacts?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/verifications?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/tool-invocations?limit=200"),
      api("/runs?limit=200"),
    ]);
    const diagnosticMission = scoutRiskDiagnostics[0].missions.find((item) => item.missionId === sourceSensitivityMissionId);
    const diagnosticScoutTask = diagnosticMission?.tasks?.find((item) => item.taskId === sourceSensitivityScoutTask.taskId);
    const diagnosticRiskTask = diagnosticMission?.tasks?.find((item) => item.taskId === sourceSensitivityScoutRiskTask.taskId);
    const diagnosticScoutArtifact = scoutRiskDiagnostics[2].artifacts.filter((item) => item.taskId === sourceSensitivityScoutTask.taskId);
    const diagnosticRiskArtifacts = scoutRiskDiagnostics[2].artifacts.filter((item) => item.taskId === sourceSensitivityScoutRiskTask.taskId);
    const diagnosticSourceReceipts = scoutRiskDiagnostics[3].verifications.filter((item) => item.targetTaskId === sourceSensitivityScoutTask.taskId);
    const diagnosticSourceReceipt = diagnosticSourceReceipts.find((item) => item.passed === true);
    const diagnosticRiskInvocation = scoutRiskDiagnostics[4].invocations.find((item) =>
      item.invocationId === diagnosticSourceReceipt?.reviewerInvocationId
    );
    const diagnosticRiskRun = scoutRiskDiagnostics[5].runs.find((item) => item.runId === diagnosticSourceReceipt?.reviewerRunId);
    const sourceSensitivityCandidateProjection = await api(
      "/quant-source-candidates?missionId=" + encodeURIComponent(sourceSensitivityMissionId)
        + "&sourceTaskId=" + encodeURIComponent(sourceSensitivityScoutTask.taskId),
    );
    const sourceSensitivityCandidate = sourceSensitivityCandidateProjection.candidates?.[0];
    if (sourceSensitivityCandidateProjection.readiness !== "risk_passed_unverified_candidates_available"
      || sourceSensitivityCandidateProjection.candidates?.length !== 1
      || sourceSensitivityCandidate?.sourceFactId !== sourceSensitivityEvidenceFactId
      || sourceSensitivityCandidate?.normalizedValue !== 1_200_000_000
      || sourceSensitivityCandidate?.claimTruthStatus !== "not_assessed"
      || sourceSensitivityCandidate?.sourceIndependenceStatus !== "not_assessed") {
      throw new Error("The production Browser Agent OS candidate projection did not return the exact unverified numeric candidate: "
        + JSON.stringify({
          projection: sourceSensitivityCandidateProjection,
          riskRun: sourceSensitivityScoutRiskRun,
          scoutTask: diagnosticScoutTask,
          scoutArtifacts: diagnosticScoutArtifact.map((item) => ({ artifactId: item.artifactId, hash: item.contentHash, createdAt: item.createdAt })),
          riskTask: diagnosticRiskTask,
          riskArtifacts: diagnosticRiskArtifacts.map((item) => ({ artifactId: item.artifactId, hash: item.contentHash, createdAt: item.createdAt })),
          riskReceipts: diagnosticSourceReceipts,
          riskInvocation: diagnosticRiskInvocation,
          riskRunRecord: diagnosticRiskRun,
          sourceFacts: scoutRiskDiagnostics[1].evidence.map((item) => ({ factId: item.factId, taskId: item.taskId, agentId: item.agentId, sourceLocation: item.sourceLocation, fresh: item.freshness?.status, retrievalTime: item.retrievedAtUtc })),
        }));
    }

    const sourceSensitivityQuantTask = await api(sourceSensitivityTaskCollectionPath, "POST", {
      agentId: "quant-strategist",
      requestedByAgentId: "commander",
      taskType: "finance_calculation",
      objective: "Create a hypothetical bull/base/stress sensitivity from the exact Risk-reviewed Data Scout candidate.",
      priority: 3,
      input: {
        calculation: {
          operation: "scenario_sensitivity",
          bullChangePercent: 25,
          baseChangePercent: 5,
          stressChangePercent: -35,
        },
        sourceBinding: {
          sourceTaskId: sourceSensitivityScoutTask.taskId,
          candidateId: sourceSensitivityCandidate.candidateId,
          sourceFactId: sourceSensitivityCandidate.sourceFactId,
        },
      },
    });
    sourceSensitivityTaskIdsByAgent["quant-strategist"] = sourceSensitivityQuantTask.taskId;
    const sourceSensitivityQuantRun = await runtime.runBrowserAgentTask(
      api, modelKernel, "quant-strategist", undefined, sourceSensitivityMissionId, readExecutionHandoff,
    );
    if (sourceSensitivityQuantRun.status !== "completed" || !sourceSensitivityCalculationId) {
      throw new Error("Browser Agent OS Quant did not complete the source-bound scenario sensitivity: "
        + JSON.stringify(sourceSensitivityQuantRun));
    }

    const sourceSensitivityQuantRiskTask = await api(sourceSensitivityTaskCollectionPath, "POST", {
      agentId: "risk-auditor",
      requestedByAgentId: "commander",
      taskType: "risk_review",
      objective: "Independently verify the source-candidate-derived Quant sensitivity, source evidence, calculation and output.",
      input: { targetTaskId: sourceSensitivityQuantTask.taskId },
      priority: 3,
    });
    const sourceSensitivityQuantRiskRun = await runtime.runBrowserAgentTask(
      api, modelKernel, "risk-auditor", undefined, sourceSensitivityMissionId, readExecutionHandoff,
    );
    if (sourceSensitivityQuantRiskRun.status !== "completed" || sourceSensitivityQuantRiskRun.verification?.passed !== true) {
      throw new Error("Browser Agent OS Risk Auditor did not pass the source-bound Quant review: "
        + JSON.stringify(sourceSensitivityQuantRiskRun));
    }

    const [sensitivityMissions,sensitivityEvidence,sensitivityCalculations,sensitivityArtifacts,
      sensitivityVerifications,sensitivityToolInvocations,sensitivityRuns] = await Promise.all([
      api("/missions?limit=100"),
      api("/evidence?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/calculations?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/artifacts?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/verifications?missionId=" + encodeURIComponent(sourceSensitivityMissionId)),
      api("/tool-invocations?limit=100"),
      api("/runs?limit=100"),
    ]);
    const sourceSensitivityMissionRecord = sensitivityMissions.missions.find((item) => item.missionId === sourceSensitivityMissionId);
    const sourceSensitivityTasks = sourceSensitivityMissionRecord?.tasks ?? [];
    const persistedSourceSensitivityTask = sourceSensitivityTasks.find((item) => item.taskId === sourceSensitivityScoutTask.taskId);
    const persistedSourceSensitivityScoutRiskTask = sourceSensitivityTasks.find((item) => item.taskId === sourceSensitivityScoutRiskTask.taskId);
    const persistedSourceSensitivityQuantTask = sourceSensitivityTasks.find((item) => item.taskId === sourceSensitivityQuantTask.taskId);
    const persistedSourceSensitivityQuantRiskTask = sourceSensitivityTasks.find((item) => item.taskId === sourceSensitivityQuantRiskTask.taskId);
    const persistedSourceSensitivityFact = sensitivityEvidence.evidence.find((item) => item.factId === sourceSensitivityCandidate.sourceFactId);
    const persistedSourceSensitivityCalculation = sensitivityCalculations.calculations.find((item) => item.calcId === sourceSensitivityCalculationId);
    const persistedSourceSensitivityQuantArtifact = sensitivityArtifacts.artifacts.find((item) => item.taskId === sourceSensitivityQuantTask.taskId);
    const persistedSourceSensitivityScoutRiskArtifact = sensitivityArtifacts.artifacts.find((item) => item.taskId === sourceSensitivityScoutRiskTask.taskId);
    const persistedSourceSensitivityRiskArtifact = sensitivityArtifacts.artifacts.find((item) => item.taskId === sourceSensitivityQuantRiskTask.taskId);
    const persistedSourceSensitivityScoutReceipt = sensitivityVerifications.verifications.find((item) =>
      item.taskId === sourceSensitivityScoutTask.taskId && item.passed === true
    );
    const persistedSourceSensitivityQuantReceipt = sensitivityVerifications.verifications.find((item) =>
      item.taskId === sourceSensitivityQuantTask.taskId && item.passed === true
    );
    const persistedSourceSensitivityRiskInvocation = sensitivityToolInvocations.invocations.find((item) =>
      item.invocationId === persistedSourceSensitivityQuantReceipt?.reviewerInvocationId
    );
    const sourceSensitivityRuns = sensitivityRuns.runs.filter((item) =>
      [sourceSensitivityScoutTask.taskId, sourceSensitivityScoutRiskTask.taskId,
        sourceSensitivityQuantTask.taskId, sourceSensitivityQuantRiskTask.taskId].includes(item.taskId)
    );
    if (!persistedSourceSensitivityTask || persistedSourceSensitivityTask.verificationStatus !== "passed"
      || persistedSourceSensitivityScoutRiskTask?.status !== "completed"
      || !persistedSourceSensitivityScoutReceipt?.reviewerInvocationId
      || persistedSourceSensitivityScoutRiskArtifact?.contentHash !== persistedSourceSensitivityScoutRiskTask?.outputHash
      || persistedSourceSensitivityQuantTask?.status !== "completed"
      || persistedSourceSensitivityQuantTask?.verificationStatus !== "passed"
      || persistedSourceSensitivityQuantRiskTask?.status !== "completed"
      || !persistedSourceSensitivityFact
      || persistedSourceSensitivityCalculation?.operation !== "scenario_sensitivity"
      || persistedSourceSensitivityCalculation?.inputs?.baseValue !== sourceSensitivityCandidate.normalizedValue
      || persistedSourceSensitivityCalculation?.inputs?.sourceBinding?.candidateId !== sourceSensitivityCandidate.candidateId
      || persistedSourceSensitivityCalculation?.inputs?.sourceBinding?.sourceFactId !== sourceSensitivityCandidate.sourceFactId
      || persistedSourceSensitivityCalculation?.inputs?.sourceCandidateSnapshot?.normalizedValue !== sourceSensitivityCandidate.normalizedValue
      || persistedSourceSensitivityQuantArtifact?.contentHash !== persistedSourceSensitivityQuantTask.outputHash
      || persistedSourceSensitivityRiskArtifact?.contentHash !== persistedSourceSensitivityQuantRiskTask.outputHash
      || !persistedSourceSensitivityQuantReceipt?.reviewerInvocationId
      || persistedSourceSensitivityQuantReceipt.reviewerTaskId !== sourceSensitivityQuantRiskTask.taskId
      || persistedSourceSensitivityQuantReceipt.targetArtifactId !== persistedSourceSensitivityQuantArtifact?.artifactId
      || persistedSourceSensitivityQuantReceipt.targetArtifactHash !== persistedSourceSensitivityQuantArtifact?.contentHash
      || persistedSourceSensitivityRiskInvocation?.taskId !== sourceSensitivityQuantRiskTask.taskId
      || persistedSourceSensitivityRiskInvocation?.runId !== persistedSourceSensitivityQuantReceipt?.reviewerRunId
      || persistedSourceSensitivityRiskInvocation?.inputHash !== persistedSourceSensitivityQuantReceipt?.reviewerInputHash
      || persistedSourceSensitivityRiskInvocation?.outputHash !== persistedSourceSensitivityQuantReceipt?.reviewerOutputHash
      || persistedSourceSensitivityRiskInvocation?.status !== "succeeded"
      || sourceSensitivityRuns.length !== 4 || sourceSensitivityRuns.some((item) => item.status !== "completed")) {
      throw new Error("Browser Agent OS did not persist a complete source-candidate → sensitivity → separate Risk verification chain: "
        + JSON.stringify({
          sourceTask: persistedSourceSensitivityTask,
          sourceRiskTask: persistedSourceSensitivityScoutRiskTask,
          sourceRiskArtifact: persistedSourceSensitivityScoutRiskArtifact,
          sourceRiskReceipt: persistedSourceSensitivityScoutReceipt,
          quantTask: persistedSourceSensitivityQuantTask,
          quantRiskTask: persistedSourceSensitivityQuantRiskTask,
          calculation: persistedSourceSensitivityCalculation,
          quantArtifact: persistedSourceSensitivityQuantArtifact,
          riskArtifact: persistedSourceSensitivityRiskArtifact,
          quantReceipt: persistedSourceSensitivityQuantReceipt,
          riskInvocation: persistedSourceSensitivityRiskInvocation,
          runs: sourceSensitivityRuns,
        }));
    }
    const sourceSensitivityRiskReceipt = sensitivityVerifications.verifications.find((item) =>
      item.taskId === sourceSensitivityScoutTask.taskId && item.passed === true
    );
    const sourceSensitivityScoutRiskInvocation = sensitivityToolInvocations.invocations.find((item) =>
      item.invocationId === sourceSensitivityRiskReceipt?.reviewerInvocationId
    );
    if (!sourceSensitivityRiskReceipt || sourceSensitivityScoutRiskInvocation?.status !== "succeeded"
      || sourceSensitivityScoutRiskInvocation?.inputHash !== sourceSensitivityRiskReceipt.reviewerInputHash
      || sourceSensitivityScoutRiskInvocation?.outputHash !== sourceSensitivityRiskReceipt.reviewerOutputHash) {
      throw new Error("Browser Agent OS Data Scout source/Risk invocation lineage is incomplete.");
    }

    const browserSourceSensitivityRecovery = {
      missionId: sourceSensitivityMissionId,
      sourceTaskId: sourceSensitivityScoutTask.taskId,
      sourceRiskTaskId: sourceSensitivityScoutRiskTask.taskId,
      sourceRiskInvocationId: sourceSensitivityScoutRiskInvocation.invocationId,
      quantTaskId: sourceSensitivityQuantTask.taskId,
      quantRiskTaskId: sourceSensitivityQuantRiskTask.taskId,
      sourceFactId: sourceSensitivityCandidate.sourceFactId,
      candidateId: sourceSensitivityCandidate.candidateId,
      normalizedValue: sourceSensitivityCandidate.normalizedValue,
      calculationId: sourceSensitivityCalculationId,
      calculationInputHash: persistedSourceSensitivityCalculation.inputHash,
      calculationResultHash: persistedSourceSensitivityCalculation.resultHash,
      quantArtifactId: persistedSourceSensitivityQuantArtifact.artifactId,
      quantArtifactHash: persistedSourceSensitivityQuantArtifact.contentHash,
      riskArtifactId: persistedSourceSensitivityRiskArtifact.artifactId,
      riskArtifactHash: persistedSourceSensitivityRiskArtifact.contentHash,
      quantVerificationId: persistedSourceSensitivityQuantReceipt.verificationId,
      quantReviewerInvocationId: persistedSourceSensitivityRiskInvocation.invocationId,
      quantReviewerInputHash: persistedSourceSensitivityRiskInvocation.inputHash,
      quantReviewerOutputHash: persistedSourceSensitivityRiskInvocation.outputHash,
      riskVerificationId: sourceSensitivityRiskReceipt.verificationId,
      retrievedAtUtc: persistedSourceSensitivityFact.retrievedAtUtc,
    };

    // Persist a source-bound Quant candidate, source-owned evidence, completed
    // Data Scout/Risk tasks, the exact Risk run and invocation, and the receipt
    // directly to the production IndexedDB stores. The following page reload
    // must rebuild eligibility from these durable records, not from page state.
    const quantSourceRecovery = await (async () => {
      const missionId = "mission-browser-quant-restart-fixture";
      const sourceTaskId = "task-browser-quant-restart-scout";
      const reviewerTaskId = "task-browser-quant-restart-risk";
      const sourceRunId = "run-browser-quant-restart-scout";
      const reviewerRunId = "run-browser-quant-restart-risk";
      const sourceArtifactId = "artifact-browser-quant-restart-scout";
      const reviewerArtifactId = "artifact-browser-quant-restart-risk";
      const verificationId = "verification-browser-quant-restart";
      const reviewerInvocationId = "invocation-browser-quant-restart-risk";
      const sourceCompletedAt = new Date(Date.now() - 5_000).toISOString();
      const reviewerCompletedAt = new Date(Date.now() - 1_000).toISOString();
      const retrievedAtUtc = new Date(Date.now() - 30_000).toISOString();
      const sourceLocation = "https://issuer.example/investors/annual-report";
      const claim = "Acme Holdings Ltd reported revenue of INR 120 crore for FY2025-26.";
      const hashJson = async (value) => {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
        return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      };
      const sourceFact = {
        factId: "fact-browser-quant-restart-source",
        missionId,
        taskId: sourceTaskId,
        agentId: "data-scout",
        sourceName: "Synthetic issuer filing capture",
        publicationDate: "2026-12-08",
        eventDate: "2026-12-08",
        claim,
        sourceLocation,
        retrievedAtUtc,
        freshness: { status: "fresh", expiresAt: new Date(Date.now() + 3_600_000).toISOString(), ageSeconds: 30 },
        content: claim,
        idempotencyKey: sourceTaskId + ":source:0",
      };
      sourceFact.contentSha256 = await hashJson({
        sourceName: sourceFact.sourceName,
        publicationDate: sourceFact.publicationDate,
        eventDate: sourceFact.eventDate,
        claim: sourceFact.claim,
        sourceLocation: sourceFact.sourceLocation,
        retrievedAtUtc: sourceFact.retrievedAtUtc,
        content: sourceFact.content,
      });
      const sourceOutput = {
        schemaVersion: 1,
        missionId,
        taskId: sourceTaskId,
        agentId: "data-scout",
        status: "COMPLETED",
        summary: "Stored one synthetic issuer source capture with provenance.",
        findings: ["One explicitly supplied synthetic source capture was recorded."],
        limitations: ["The publisher claim remains unverified and is used only as an acceptance fixture."],
        toolOutput: {
          retrievalMode: "user_supplied_local_import",
          sourceCount: 1,
          networkRequests: 0,
        },
        evidenceFactIds: [sourceFact.factId],
        calculationIds: [],
        runId: sourceRunId,
      };
      const sourceOutputHash = await hashJson(sourceOutput);
      const sourceTask = {
        taskId: sourceTaskId,
        missionId,
        agentId: "data-scout",
        taskType: "finance_research",
        status: "completed",
        verificationStatus: "passed",
        output: sourceOutput,
        outputHash: sourceOutputHash,
        completedAt: sourceCompletedAt,
        createdAt: new Date(Date.now() - 10_000).toISOString(),
        updatedAt: sourceCompletedAt,
        input: { sources: [{ sourceName: sourceFact.sourceName }] },
      };
      const sourceRun = {
        runId: sourceRunId, missionId, taskId: sourceTaskId, agentId: "data-scout",
        status: "completed", startedAt: new Date(Date.now() - 8_000).toISOString(), finishedAt: sourceCompletedAt,
      };
      const sourceArtifact = {
        artifactId: sourceArtifactId, missionId, taskId: sourceTaskId,
        artifactType: "agent_runtime_result", content: sourceOutput,
        contentHash: sourceOutputHash, outputHash: sourceOutputHash, createdAt: sourceCompletedAt,
      };
      const reviewerInput = {
        targetTaskId: sourceTaskId,
        targetRunId: sourceRunId,
        targetArtifactId: sourceArtifactId,
        targetArtifactHash: sourceOutputHash,
        reviewerTaskId,
        reviewerRunId,
        reviewerAgentId: "risk-auditor",
        toolId: "evidence-validator",
      };
      const reviewerInputHash = await hashJson(reviewerInput);
      const reviewerContent = {
        verificationId,
        missionId,
        taskId: sourceTaskId,
        targetTaskId: sourceTaskId,
        targetRunId: sourceRunId,
        targetArtifactId: sourceArtifactId,
        targetArtifactHash: sourceOutputHash,
        reviewerTaskId,
        reviewerRunId,
        reviewerAgentId: "risk-auditor",
        reviewerInvocationId,
        reviewerInputHash,
        passed: true,
        critical: false,
        checks: { artifactHashMatchesTask: true, evidenceLinksExist: true, evidenceFresh: true },
      };
      const reviewerOutputHash = await hashJson(reviewerContent);
      const reviewerTask = {
        taskId: reviewerTaskId, missionId, agentId: "risk-auditor", taskType: "risk_review",
        status: "completed", verificationStatus: "pending", output: reviewerContent,
        outputHash: reviewerOutputHash, completedAt: reviewerCompletedAt,
        createdAt: sourceCompletedAt, updatedAt: reviewerCompletedAt, input: { targetTaskId: sourceTaskId },
      };
      const reviewerRun = {
        runId: reviewerRunId, missionId, taskId: reviewerTaskId, agentId: "risk-auditor",
        status: "completed", startedAt: sourceCompletedAt, finishedAt: reviewerCompletedAt,
      };
      const reviewerArtifact = {
        artifactId: reviewerArtifactId, missionId, taskId: reviewerTaskId,
        artifactType: "risk_verification_result", content: reviewerContent,
        contentHash: reviewerOutputHash, outputHash: reviewerOutputHash, createdAt: reviewerCompletedAt,
      };
      const verification = {
        verificationId, missionId, taskId: sourceTaskId, targetTaskId: sourceTaskId,
        targetRunId: sourceRunId, targetArtifactId: sourceArtifactId, targetArtifactHash: sourceOutputHash,
        reviewerAgentId: "risk-auditor", reviewerTaskId, reviewerRunId, reviewerInvocationId,
        reviewerInputHash, reviewerOutputHash, passed: true, critical: false,
        checks: { artifactHashMatchesTask: true, evidenceLinksExist: true, evidenceFresh: true },
      };
      const reviewerInvocation = {
        invocationId: reviewerInvocationId, missionId, taskId: reviewerTaskId, runId: reviewerRunId,
        agentId: "risk-auditor", toolId: "evidence-validator", status: "succeeded",
        inputHash: reviewerInputHash, outputHash: reviewerOutputHash, createdAt: reviewerCompletedAt,
      };
      const databaseOpening = indexedDB.open("darkfinmo-agent-os-browser", browserAgentOsSchemaVersion);
      const database = await new Promise((resolve, reject) => {
        databaseOpening.onsuccess = () => resolve(databaseOpening.result);
        databaseOpening.onerror = () => reject(databaseOpening.error ?? new Error("Could not reopen Browser Agent OS IndexedDB for the Quant recovery fixture."));
      });
      const records = {
        missions: [{
          missionId, scope: "finance_only", objective: "Synthetic source-bound Quant IndexedDB restart acceptance.",
          priority: 3, status: "completed", createdAt: sourceTask.createdAt, updatedAt: reviewerCompletedAt,
        }],
        tasks: [sourceTask, reviewerTask],
        evidence: [sourceFact],
        artifacts: [sourceArtifact, reviewerArtifact],
        runs: [sourceRun, reviewerRun],
        verifications: [verification],
        toolInvocations: [reviewerInvocation],
      };
      const transaction = database.transaction(Object.keys(records), "readwrite");
      for (const [storeName, items] of Object.entries(records)) {
        const store = transaction.objectStore(storeName);
        for (const item of items) store.put(item);
      }
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error ?? new Error("Quant recovery fixture transaction failed."));
        transaction.onabort = () => reject(transaction.error ?? new Error("Quant recovery fixture transaction was aborted."));
      });
      database.close();

      const projection = await api("/quant-source-candidates?missionId=" + encodeURIComponent(missionId));
      const candidate = projection.candidates?.[0];
      if (projection.readiness !== "risk_passed_unverified_candidates_available"
        || projection.candidates?.length !== 1 || candidate?.sourceTaskId !== sourceTaskId
        || candidate?.sourceFactId !== sourceFact.factId || candidate?.normalizedValue !== 1_200_000_000
        || candidate?.claimTruthStatus !== "not_assessed") {
        throw new Error("The persisted Browser Agent OS source/Risk chain did not produce its expected unverified Quant candidate before reload: "
          + JSON.stringify({ readiness: projection.readiness, candidates: projection.candidates }));
      }
      return {
        missionId, sourceTaskId, sourceFactId: sourceFact.factId,
        candidateId: candidate.candidateId, normalizedValue: candidate.normalizedValue,
        metricKey: candidate.metricKey, retrievedAtUtc,
        reviewerTaskId, reviewerRunId, reviewerInvocationId, verificationId,
      };
    })();

    await client.dispose();
    return {
      missionId: mission.missionId,
      modelId,
      quantSourceRecovery,
      browserSourceSensitivityRecovery,
      taskIds: expectedTaskIds,
      specialistExecutionHandoff: {
        sourceEntityTaskId: executionSourceTaskId,
        sourceCoordinationMessageId: executionSourceMessage.messageId,
        sourceReceiptId: executionSourceReceipt.receiptId,
        targetMissionId: mission.missionId,
        targetCheckpointId: executionTargetCheckpoint.checkpointId,
      },
      terminalCloseout: {
        sourceEntityTaskId: executionSourceTaskId,
        sourceCoordinationMessageId: executionSourceMessage.messageId,
        dispatchReceiptId: sourceReceipt.receiptId,
        targetMissionId: mission.missionId,
        terminalReceiptId: closeout.terminalReceipt.receiptId,
        resultHash: closeout.terminalReceipt.resultHash,
        targetTaskCount: closeout.terminalReceipt.targetTaskCount,
        verifiedSpecialistTaskCount: closeout.terminalReceipt.verifiedSpecialistTaskCount,
        riskReviewTaskCount: closeout.terminalReceipt.riskReviewTaskCount,
        openCriticalVetoCount: closeout.terminalReceipt.openCriticalVetoCount,
        persistedInEntityCoreIndexedDB: terminalReceiptPersistence.backend === "indexeddb",
        immutableMutationRejected: terminalReceiptMutationRejected,
      },
      dispatchCheckpointFixtures: {
        accepted: {
          sourceEntityTaskId: dispatchAcceptedSource.sourceEntityTaskId,
          sourceCoordinationMessageId: dispatchAcceptedSource.sourceCoordinationMessageId,
          targetMissionId: acceptedMission.missionId,
          checkpointId: acceptedCheckpoint.checkpointId,
          outcome: acceptedCheckpoint.outcome,
          stage: acceptedCheckpoint.stage,
        },
        rejected: {
          sourceEntityTaskId: rejectedSource.sourceEntityTaskId,
          sourceCoordinationMessageId: rejectedSource.sourceCoordinationMessageId,
          checkpointId: rejectedCheckpoint.checkpointId,
          outcome: rejectedCheckpoint.outcome,
        },
        expired: {
          sourceEntityTaskId: expiredSource.sourceEntityTaskId,
          sourceCoordinationMessageId: expiredSource.sourceCoordinationMessageId,
          checkpointId: expiredCheckpoint.checkpointId,
          outcome: expiredCheckpoint.outcome,
        },
        crossRuntime: {
          sourceEntityTaskId: crossRuntimeSourceTaskId,
          sourceCoordinationMessageId: crossRuntimeMessage.messageId,
          targetMissionId: crossRuntimeMission.missionId,
          checkpointId: crossRuntimeCheckpoint.checkpointId,
          outcome: crossRuntimeCheckpoint.outcome,
          stage: crossRuntimeCheckpoint.stage,
        },
        acceptedMissionMismatchRejected,
        terminalCheckpointMutationRejected,
        fabricatedSourceReceiptRejected,
      },
      evidenceId,
      calculationId: calcId,
      counts: {
        tasks: missionTasks.length,
        runs: missionRuns.length,
        checkpoints: missionCheckpoints.length,
        toolInvocations: missionTools.length,
        modelInvocations: modelInvocations.invocations.length,
        artifacts: artifacts.artifacts.length,
        verifications: verifications.verifications.length,
        privateMemories: Object.values(privateMemories).reduce((total, items) => total + items.length, 0),
        privateWorkspaceEntries: Object.values(privateWorkspaceViews).reduce((total, workspace) => total + workspace.entries.length, 0),
        assignedModels: assignments.assignments.filter((item) => item.modelName === modelName && item.modelAvailable).length,
      },
      authorization: {
        malformedInputRejected,
        missingExecutionPermissionRejected: true,
        missingToolPermissionRejected: true,
        claimPermissionRevalidated: true,
      },
      correlation: {
        taskRunLinks: allTaskRunLinksMatch,
        toolRunLinks: allToolRunLinksMatch,
        checkpointRunLinks: allCheckpointRunLinksMatch,
        modelRunLinks: allModelRunLinksMatch,
        artifactOwners: allArtifactsMatchOwners,
        invocationBoundIndependentReviews: allVerificationsAreInvocationBound,
        privateMemoryOwnership: privateMemoryOwnershipValid,
        privateWorkspaceOwnership: privateWorkspaceOwnershipValid,
        privateWorkspaceTaskContext: scoutWorkspaceLoaded && crossAgentWorkspaceExcluded,
        crossAgentWorkspaceWriteRejected,
        modelAssignments: persistedAssignmentsValid,
        acceptedSourceLineageOnAllSixTasks: allTasksRetainAcceptedSourceLineage,
        sourceReceiptAndTargetCheckpoint: executionSourceReceipt.receiptId === executionTargetCheckpoint.sourceReceiptId
          && executionTargetCheckpoint.targetMissionId === mission.missionId,
      },
      resultStatuses: runs.map((item) => [item.agentId,item.status]),
      apiRequests: apiCalls.length,
    };
  }, { modelId, browserAgentOsSchemaVersion });

  const researchFollowupLifecycle = await page.evaluate(async () => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    if (!runtime) throw new Error("The Browser Agent OS runtime bundle is unavailable for targeted research acceptance.");
    const client = new runtime.BrowserAgentOSClient();
    const request = (path, method = "GET", body) => client.request(path, method, body);
    const mission = await request("/missions", "POST", {
      objective: "Exercise a governed Data Scout re-research proposal in an isolated Chromium mission.",
      scope: "finance_only",
      priority: 2,
    });
    const seedTask = await request("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
      agentId: "data-scout",
      requestedByAgentId: "commander",
      taskType: "finance_research",
      complexity: "standard",
      objective: "Seed a failed research request and expired public-source capture for Evolution review.",
      input: {
        sources: [{
          sourceName: "Prior official source capture",
          publicationDate: "2020-01-01",
          eventDate: "2020-01-01",
          claim: "The earlier source capture is no longer current.",
          sourceLocation: "https://www.rbi.org.in/Scripts/NotificationUser.aspx",
          retrievedAtUtc: "2020-01-01T00:00:00.000Z",
          content: "Synthetic acceptance fixture: prior official source excerpt.",
        }],
      },
    });
    const claim = await request("/runtime/claim-next", "POST", {
      agentId: "data-scout", missionId: mission.missionId, taskId: seedTask.taskId,
    });
    if (claim.status !== "claimed" || !claim.runId) {
      throw new Error("The seeded Data Scout task could not be claimed for its failure fixture.");
    }
    const staleEvidence = await request("/runtime/evidence", "POST", {
      agentId: "data-scout",
      taskId: seedTask.taskId,
      runId: claim.runId,
      idempotencyKey: seedTask.taskId + ":expired-source-fixture",
      sourceName: "Prior official source capture",
      publicationDate: "2020-01-01",
      eventDate: "2020-01-01",
      claim: "The earlier source capture is no longer current.",
      sourceLocation: "https://www.rbi.org.in/Scripts/NotificationUser.aspx",
      content: "Synthetic acceptance fixture: prior official source excerpt.",
      retrievedAtUtc: "2020-01-01T00:00:00.000Z",
      ttlSeconds: 60,
    });
    if (staleEvidence.freshness?.status !== "stale") {
      throw new Error("The re-research source fixture must be stale before it can trigger a follow-up proposal.");
    }
    await request("/runtime/fail", "POST", {
      agentId: "data-scout", taskId: seedTask.taskId, runId: claim.runId,
      reason: "Synthetic acceptance fixture: original research source could not be refreshed.",
    });

    const decision = "passed";
    const passed = true;
    const explanation = "The cited failed Data Scout task and expired source capture justify a narrow public-source re-search. This is a review fixture, not proof of publisher truth.";
    const objections = [];
    const reviewMaterial = { decision, passed, explanation, objections };
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(reviewMaterial)));
    const outputHash = "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const review = await request("/learning/run", "POST", {
      missionId: mission.missionId,
      createdByAgentId: "commander",
      summary: "Synthetic acceptance review: one failed Data Scout task and an expired source support a bounded targeted follow-up.",
      candidates: [],
      researchFollowups: [{
        title: "Refresh the expired RBI source lead",
        objective: "Find a current official public source relevant to the stale source lead.",
        query: "RBI policy circular official source update",
        reason: "The prior Data Scout task failed and its official-source capture has expired.",
        expectedEvidence: "A current official RBI source result or a clearly reported no-results outcome.",
        priority: 2,
        sourceReferences: [{ type: "evidence", id: staleEvidence.factId }, { type: "task", id: seedTask.taskId }],
        riskReview: {
          reviewerAgentId: "risk-auditor",
          decision,
          passed,
          explanation,
          objections,
          reviewCallId: "review-call-chromium-followup-fixture",
          modelId: "synthetic-risk-review-fixture",
          reviewedAt: new Date().toISOString(),
          outputHash,
        },
      }],
    });
    if (review.researchFollowups?.length !== 1) throw new Error("Expected exactly one persisted targeted research proposal.");
    const proposal = review.researchFollowups[0];
    const withoutOwnerApproval = async (path, body) => {
      try { await request(path, "POST", body); return false; }
      catch { return true; }
    };
    const approvalRoute = "/learning/research-followups/" + encodeURIComponent(proposal.proposalId) + "/approve";
    const queueRoute = "/learning/research-followups/" + encodeURIComponent(proposal.proposalId) + "/queue";
    const approvalWithoutOwnerRejected = await withoutOwnerApproval(approvalRoute, { actorAgentId: "commander" });
    if (!approvalWithoutOwnerRejected) throw new Error("Research proposal approval unexpectedly succeeded without explicit owner approval.");
    const queueWithoutOwnerRejected = await withoutOwnerApproval(queueRoute, { actorAgentId: "commander" });
    if (!queueWithoutOwnerRejected) throw new Error("Research proposal queue unexpectedly succeeded without explicit owner approval.");

    const approved = await request(approvalRoute, "POST", { actorAgentId: "commander", ownerApproval: true });
    if (approved.status !== "approved" || approved.ownerApprovedAt == null) {
      throw new Error("The Risk-reviewed research proposal did not persist explicit Commander/owner approval.");
    }
    const queued = await request(queueRoute, "POST", { actorAgentId: "commander", ownerApproval: true });
    if (queued.proposal.status !== "queued" || queued.task.status !== "queued" || queued.task.input?.autoDispatch !== false) {
      throw new Error("The approved follow-up did not create an inactive manual Data Scout task.");
    }
    const repeated = await request(queueRoute, "POST", { actorAgentId: "commander", ownerApproval: true });
    if (repeated.reused !== true || repeated.task.taskId !== queued.task.taskId) {
      throw new Error("Repeated queue actions must recover the same Data Scout task rather than duplicate it.");
    }
    const automaticClaim = await request("/runtime/claim-next", "POST", {
      agentId: "data-scout",
      missionId: mission.missionId,
      taskId: queued.task.taskId,
      autoDispatchOnly: true,
    });
    if (automaticClaim.status !== "idle") {
      throw new Error("A targeted research follow-up must not be eligible for automatic dispatch.");
    }
    const stored = await request("/learning/research-followups?missionId=" + encodeURIComponent(mission.missionId));
    if (stored.proposals?.length !== 1 || stored.proposals[0].proposalHash !== queued.proposal.proposalHash) {
      throw new Error("Targeted research proposal lineage did not persist in its IndexedDB store.");
    }
    await client.dispose();
    return {
      missionId: mission.missionId,
      proposalId: proposal.proposalId,
      proposalHash: proposal.proposalHash,
      seedTaskId: seedTask.taskId,
      seedEvidenceId: staleEvidence.factId,
      queuedTaskId: queued.task.taskId,
      queuedTaskStatus: queued.task.status,
      queueReusedSameTask: repeated.reused === true,
      approvalWithoutOwnerRejected,
      queueWithoutOwnerRejected,
      automaticClaimStatus: automaticClaim.status,
    };
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  await page.addScriptTag({ content: coordinationSource });

  const reloadResult = await page.evaluate(async ({ missionId, taskIds, dispatchCheckpointFixtures, terminalCloseout, researchFollowupLifecycle, quantSourceRecovery, browserSourceSensitivityRecovery, browserAgentOsSchemaVersion }) => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    const coordinationRuntime = window.__darkfinmoCoordinationBusAcceptance;
    if (!runtime || !coordinationRuntime?.BrowserCoordinationBusCore) {
      throw new Error("One or both production runtime bundles did not reload.");
    }
    const client = new runtime.BrowserAgentOSClient();
    const coordination = new coordinationRuntime.BrowserCoordinationBusCore();
    await coordination.health();
    const request = (path) => client.request(path);
    const [
      missionList,evidence,calculations,artifacts,checkpoints,toolInvocations,modelInvocations,verifications,runList,assignments,
      scoutMemory,quantMemory,uxMemory,riskMemory,dispatchCheckpoints,researchFollowupData,
    ] = await Promise.all([
      request("/missions?limit=80"),
      request("/evidence?missionId=" + encodeURIComponent(missionId)),
      request("/calculations?missionId=" + encodeURIComponent(missionId)),
      request("/artifacts?missionId=" + encodeURIComponent(missionId)),
      request("/checkpoints?limit=100"),
      request("/tool-invocations?limit=100"),
      request("/models/invocations?missionId=" + encodeURIComponent(missionId)),
      request("/verifications?missionId=" + encodeURIComponent(missionId)),
      request("/runs?limit=100"),
      request("/models/assignments"),
      request("/memory?agentId=data-scout"),
      request("/memory?agentId=quant-strategist"),
      request("/memory?agentId=ux-intelligence"),
      request("/memory?agentId=risk-auditor"),
      request("/dispatch-checkpoints?limit=100"),
      request("/learning/research-followups?missionId=" + encodeURIComponent(researchFollowupLifecycle.missionId)),
    ]);
    const quantSourceProjectionAfterReload = await request(
      "/quant-source-candidates?missionId=" + encodeURIComponent(quantSourceRecovery.missionId),
    );
    const recoveredQuantCandidate = quantSourceProjectionAfterReload.candidates?.find((item) =>
      item.candidateId === quantSourceRecovery.candidateId
        && item.sourceTaskId === quantSourceRecovery.sourceTaskId
        && item.sourceFactId === quantSourceRecovery.sourceFactId
    );
    const browserSensitivityMission = missionList.missions.find((item) =>
      item.missionId === browserSourceSensitivityRecovery.missionId
    );
    const browserSensitivityTasks = browserSensitivityMission?.tasks ?? [];
    const browserSensitivityScoutTask = browserSensitivityTasks.find((item) =>
      item.taskId === browserSourceSensitivityRecovery.sourceTaskId
    );
    const browserSensitivitySourceRiskTask = browserSensitivityTasks.find((item) =>
      item.taskId === browserSourceSensitivityRecovery.sourceRiskTaskId
    );
    const browserSensitivityQuantTask = browserSensitivityTasks.find((item) =>
      item.taskId === browserSourceSensitivityRecovery.quantTaskId
    );
    const browserSensitivityRiskTask = browserSensitivityTasks.find((item) =>
      item.taskId === browserSourceSensitivityRecovery.quantRiskTaskId
    );
    const [browserSensitivityProjectionAfterReload,browserSensitivityEvidence,
      browserSensitivityCalculations,browserSensitivityArtifacts,browserSensitivityVerifications,
      browserSensitivityToolInvocations,browserSensitivityRuns] = await Promise.all([
      request("/quant-source-candidates?missionId=" + encodeURIComponent(browserSourceSensitivityRecovery.missionId)
        + "&sourceTaskId=" + encodeURIComponent(browserSourceSensitivityRecovery.sourceTaskId)),
      request("/evidence?missionId=" + encodeURIComponent(browserSourceSensitivityRecovery.missionId)),
      request("/calculations?missionId=" + encodeURIComponent(browserSourceSensitivityRecovery.missionId)),
      request("/artifacts?missionId=" + encodeURIComponent(browserSourceSensitivityRecovery.missionId)),
      request("/verifications?missionId=" + encodeURIComponent(browserSourceSensitivityRecovery.missionId)),
      request("/tool-invocations?limit=200"),
      request("/runs?limit=200"),
    ]);
    const recoveredBrowserSensitivityCandidate = browserSensitivityProjectionAfterReload.candidates?.find((item) =>
      item.candidateId === browserSourceSensitivityRecovery.candidateId
        && item.sourceTaskId === browserSourceSensitivityRecovery.sourceTaskId
        && item.sourceFactId === browserSourceSensitivityRecovery.sourceFactId
    );
    const recoveredBrowserSensitivityFact = browserSensitivityEvidence.evidence.find((item) =>
      item.factId === browserSourceSensitivityRecovery.sourceFactId
    );
    const recoveredBrowserSensitivityCalculation = browserSensitivityCalculations.calculations.find((item) =>
      item.calcId === browserSourceSensitivityRecovery.calculationId
    );
    const recoveredBrowserSensitivityQuantArtifact = browserSensitivityArtifacts.artifacts.find((item) =>
      item.artifactId === browserSourceSensitivityRecovery.quantArtifactId
    );
    const recoveredBrowserSensitivityRiskArtifact = browserSensitivityArtifacts.artifacts.find((item) =>
      item.artifactId === browserSourceSensitivityRecovery.riskArtifactId
    );
    const recoveredBrowserSensitivityVerification = browserSensitivityVerifications.verifications.find((item) =>
      item.verificationId === browserSourceSensitivityRecovery.quantVerificationId
    );
    const recoveredBrowserSensitivityInvocation = browserSensitivityToolInvocations.invocations.find((item) =>
      item.invocationId === browserSourceSensitivityRecovery.quantReviewerInvocationId
    );
    const recoveredBrowserSensitivitySourceInvocation = browserSensitivityToolInvocations.invocations.find((item) =>
      item.invocationId === browserSourceSensitivityRecovery.sourceRiskInvocationId
    );
    const browserSensitivityRunsAfterReload = browserSensitivityRuns.runs.filter((item) =>
      [browserSourceSensitivityRecovery.sourceTaskId, browserSourceSensitivityRecovery.sourceRiskTaskId,
        browserSourceSensitivityRecovery.quantTaskId, browserSourceSensitivityRecovery.quantRiskTaskId].includes(item.taskId)
    );
    const browserSourceSensitivityLineageSurvivedReload =
      browserSensitivityProjectionAfterReload.readiness === "risk_passed_unverified_candidates_available"
      && browserSensitivityProjectionAfterReload.candidates.length === 1
      && recoveredBrowserSensitivityCandidate?.candidateId === browserSourceSensitivityRecovery.candidateId
      && recoveredBrowserSensitivityCandidate?.normalizedValue === browserSourceSensitivityRecovery.normalizedValue
      && recoveredBrowserSensitivityCandidate?.claimTruthStatus === "not_assessed"
      && recoveredBrowserSensitivityCandidate?.sourceIndependenceStatus === "not_assessed"
      && browserSensitivityScoutTask?.status === "completed"
      && browserSensitivityScoutTask?.verificationStatus === "passed"
      && browserSensitivitySourceRiskTask?.status === "completed"
      && browserSensitivityQuantTask?.status === "completed"
      && browserSensitivityQuantTask?.verificationStatus === "passed"
      && browserSensitivityRiskTask?.status === "completed"
      && recoveredBrowserSensitivityFact?.taskId === browserSourceSensitivityRecovery.sourceTaskId
      && recoveredBrowserSensitivityCalculation?.operation === "scenario_sensitivity"
      && recoveredBrowserSensitivityCalculation?.inputs?.baseValue === browserSourceSensitivityRecovery.normalizedValue
      && recoveredBrowserSensitivityCalculation?.inputs?.sourceBinding?.sourceTaskId === browserSourceSensitivityRecovery.sourceTaskId
      && recoveredBrowserSensitivityCalculation?.inputs?.sourceBinding?.candidateId === browserSourceSensitivityRecovery.candidateId
      && recoveredBrowserSensitivityCalculation?.inputs?.sourceBinding?.sourceFactId === browserSourceSensitivityRecovery.sourceFactId
      && recoveredBrowserSensitivityCalculation?.inputHash === browserSourceSensitivityRecovery.calculationInputHash
      && recoveredBrowserSensitivityCalculation?.resultHash === browserSourceSensitivityRecovery.calculationResultHash
      && recoveredBrowserSensitivityQuantArtifact?.contentHash === browserSourceSensitivityRecovery.quantArtifactHash
      && recoveredBrowserSensitivityQuantArtifact?.taskId === browserSourceSensitivityRecovery.quantTaskId
      && recoveredBrowserSensitivityRiskArtifact?.contentHash === browserSourceSensitivityRecovery.riskArtifactHash
      && recoveredBrowserSensitivityRiskArtifact?.taskId === browserSourceSensitivityRecovery.quantRiskTaskId
      && recoveredBrowserSensitivityVerification?.passed === true
      && recoveredBrowserSensitivityVerification?.taskId === browserSourceSensitivityRecovery.quantTaskId
      && recoveredBrowserSensitivityVerification?.targetArtifactId === browserSourceSensitivityRecovery.quantArtifactId
      && recoveredBrowserSensitivityVerification?.targetArtifactHash === browserSourceSensitivityRecovery.quantArtifactHash
      && recoveredBrowserSensitivityVerification?.reviewerTaskId === browserSourceSensitivityRecovery.quantRiskTaskId
      && recoveredBrowserSensitivityVerification?.reviewerInvocationId === browserSourceSensitivityRecovery.quantReviewerInvocationId
      && recoveredBrowserSensitivityVerification?.reviewerInputHash === browserSourceSensitivityRecovery.quantReviewerInputHash
      && recoveredBrowserSensitivityVerification?.reviewerOutputHash === browserSourceSensitivityRecovery.quantReviewerOutputHash
      && recoveredBrowserSensitivityInvocation?.status === "succeeded"
      && recoveredBrowserSensitivityInvocation?.inputHash === browserSourceSensitivityRecovery.quantReviewerInputHash
      && recoveredBrowserSensitivityInvocation?.outputHash === browserSourceSensitivityRecovery.quantReviewerOutputHash
      && recoveredBrowserSensitivitySourceInvocation?.status === "succeeded"
      && browserSensitivityRunsAfterReload.length === 4
      && browserSensitivityRunsAfterReload.every((item) => item.status === "completed");
    const quantRecoveryDatabaseOpening = indexedDB.open("darkfinmo-agent-os-browser", browserAgentOsSchemaVersion);
    const quantRecoveryDatabase = await new Promise((resolve, reject) => {
      quantRecoveryDatabaseOpening.onsuccess = () => resolve(quantRecoveryDatabaseOpening.result);
      quantRecoveryDatabaseOpening.onerror = () => reject(quantRecoveryDatabaseOpening.error ?? new Error("Could not reopen the Quant source recovery ledger for tamper testing."));
    });
    const quantTamperTransaction = quantRecoveryDatabase.transaction(["toolInvocations"], "readwrite");
    const quantInvocationStore = quantTamperTransaction.objectStore("toolInvocations");
    const quantInvocationRead = quantInvocationStore.get(quantSourceRecovery.reviewerInvocationId);
    const browserSourceRiskInvocationRead = quantInvocationStore.get(browserSourceSensitivityRecovery.sourceRiskInvocationId);
    let tamperedLegacyCandidateInvocation = false;
    let tamperedBrowserSensitivitySourceInvocation = false;
    quantInvocationRead.onsuccess = () => {
      if (quantInvocationRead.result) {
        quantInvocationStore.put({ ...quantInvocationRead.result, inputHash: "sha256:forged-after-reload" });
        tamperedLegacyCandidateInvocation = true;
      }
    };
    browserSourceRiskInvocationRead.onsuccess = () => {
      if (browserSourceRiskInvocationRead.result) {
        quantInvocationStore.put({ ...browserSourceRiskInvocationRead.result, inputHash: "sha256:forged-browser-sensitivity-after-reload" });
        tamperedBrowserSensitivitySourceInvocation = true;
      }
    };
    await new Promise((resolve, reject) => {
      quantTamperTransaction.oncomplete = resolve;
      quantTamperTransaction.onerror = () => reject(quantTamperTransaction.error ?? new Error("Could not persist the tampered Quant Risk invocation."));
      quantTamperTransaction.onabort = () => reject(quantTamperTransaction.error ?? new Error("Quant Risk invocation tamper transaction was aborted."));
    });
    quantRecoveryDatabase.close();
    const quantProjectionAfterTamper = await request(
      "/quant-source-candidates?missionId=" + encodeURIComponent(quantSourceRecovery.missionId),
    );
    const browserSensitivityProjectionAfterTamper = await request(
      "/quant-source-candidates?missionId=" + encodeURIComponent(browserSourceSensitivityRecovery.missionId)
        + "&sourceTaskId=" + encodeURIComponent(browserSourceSensitivityRecovery.sourceTaskId),
    );
    const mission = missionList.missions.find((item) => item.missionId === missionId);
    const tasks = mission?.tasks ?? [];
    const researchMission = missionList.missions.find((item) => item.missionId === researchFollowupLifecycle.missionId);
    const researchTask = researchMission?.tasks?.find((item) => item.taskId === researchFollowupLifecycle.queuedTaskId);
    const researchProposal = researchFollowupData.proposals?.find((item) => item.proposalId === researchFollowupLifecycle.proposalId);
    const checkpointsForMission = checkpoints.checkpoints.filter((item) => taskIds.includes(item.taskId));
    const crossRuntimeFixture = dispatchCheckpointFixtures.crossRuntime;
    const sourceMessages = await coordination.listMessages("entity-core", 200);
    const sourceReceiptsBeforeDecision = await coordination.listDispatchReceipts(200);
    const persistedEntityState = await runtime.loadEntityState();
    const terminalSourceTask = persistedEntityState?.tasks?.find((item) => item.taskId === terminalCloseout.sourceEntityTaskId);
    const terminalSourceMessage = sourceMessages.find((item) => item.messageId === terminalCloseout.sourceCoordinationMessageId);
    const terminalDispatchReceipt = await coordination.getDispatchReceipt(terminalCloseout.dispatchReceiptId);
    const terminalProgress = terminalSourceTask?.linkedMissionProgress;
    const terminalReceiptAfterReload = terminalProgress?.terminalReceipt;
    const crossRuntimeSourceMessage = sourceMessages.find((item) => item.messageId === crossRuntimeFixture.sourceCoordinationMessageId);
    const crossRuntimeTargetMission = missionList.missions.find((item) => item.missionId === crossRuntimeFixture.targetMissionId);
    const crossRuntimeTargetCheckpoint = dispatchCheckpoints.checkpoints.find((item) =>
      item.sourceCoordinationMessageId === crossRuntimeFixture.sourceCoordinationMessageId
    );
    if (!crossRuntimeSourceMessage || crossRuntimeSourceMessage.entityTaskRef !== crossRuntimeFixture.sourceEntityTaskId
      || crossRuntimeSourceMessage.status !== "pending" || sourceReceiptsBeforeDecision.some((item) =>
        item.sourceMessageId === crossRuntimeFixture.sourceCoordinationMessageId
      )
      || !crossRuntimeTargetMission
      || crossRuntimeTargetMission.sourceEntityTaskId !== crossRuntimeFixture.sourceEntityTaskId
      || crossRuntimeTargetMission.sourceCoordinationMessageId !== crossRuntimeFixture.sourceCoordinationMessageId
      || !crossRuntimeTargetCheckpoint
      || crossRuntimeTargetCheckpoint.checkpointId !== crossRuntimeFixture.checkpointId
      || crossRuntimeTargetCheckpoint.outcome !== "awaiting_source_receipt") {
      throw new Error("After reload, the source message, target mission and awaiting-receipt checkpoint must retain exact cross-runtime lineage.");
    }
    const sourceDecision = await coordination.updateMessageStatus({
      messageId: crossRuntimeFixture.sourceCoordinationMessageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: crossRuntimeFixture.targetMissionId,
    });
    const crossRuntimeReceipt = sourceDecision.dispatchReceipt;
    if (!crossRuntimeReceipt || crossRuntimeReceipt.outcome !== "accepted"
      || crossRuntimeReceipt.sourceTaskRef?.id !== crossRuntimeFixture.sourceEntityTaskId
      || crossRuntimeReceipt.sourceMessageRef?.id !== crossRuntimeFixture.sourceCoordinationMessageId
      || crossRuntimeReceipt.targetMissionRef?.id !== crossRuntimeFixture.targetMissionId) {
      throw new Error("The source ledger failed to commit the accepted dispatch receipt with exact source and target references.");
    }
    const toolsForMission = toolInvocations.invocations.filter((item) => taskIds.includes(item.taskId));
    const runsForMission = runList.runs.filter((item) => taskIds.includes(item.taskId));
    const persistedDispatchCheckpoints = dispatchCheckpoints.checkpoints.filter((item) =>
      Object.values(dispatchCheckpointFixtures).some((fixture) =>
        fixture && typeof fixture === "object"
        && item.sourceCoordinationMessageId === fixture.sourceCoordinationMessageId
      )
    );
    const checkpointBySource = new Map(persistedDispatchCheckpoints.map((item) => [
      item.sourceCoordinationMessageId, item,
    ]));
    const assertions = {
      acceptedDispatchCheckpointSurvivedReload: checkpointBySource.get(dispatchCheckpointFixtures.accepted.sourceCoordinationMessageId)?.checkpointId
        === dispatchCheckpointFixtures.accepted.checkpointId
        && checkpointBySource.get(dispatchCheckpointFixtures.accepted.sourceCoordinationMessageId)?.outcome === "accepted"
        && checkpointBySource.get(dispatchCheckpointFixtures.accepted.sourceCoordinationMessageId)?.targetMissionId === dispatchCheckpointFixtures.accepted.targetMissionId,
      rejectedDispatchCheckpointSurvivedReload: checkpointBySource.get(dispatchCheckpointFixtures.rejected.sourceCoordinationMessageId)?.checkpointId
        === dispatchCheckpointFixtures.rejected.checkpointId
        && checkpointBySource.get(dispatchCheckpointFixtures.rejected.sourceCoordinationMessageId)?.outcome === "rejected",
      expiredDispatchCheckpointSurvivedReload: checkpointBySource.get(dispatchCheckpointFixtures.expired.sourceCoordinationMessageId)?.checkpointId
        === dispatchCheckpointFixtures.expired.checkpointId
        && checkpointBySource.get(dispatchCheckpointFixtures.expired.sourceCoordinationMessageId)?.outcome === "expired",
      crossRuntimeSourceTargetLineageSurvivedFirstReload: crossRuntimeSourceMessage.entityTaskRef === crossRuntimeFixture.sourceEntityTaskId
        && crossRuntimeTargetMission.missionId === crossRuntimeFixture.targetMissionId
        && crossRuntimeTargetCheckpoint.checkpointId === crossRuntimeFixture.checkpointId
        && crossRuntimeTargetCheckpoint.stage === "target_mission_committed",
      crossRuntimeSourceReceiptCommittedWhileTargetCheckpointStillAwaited: crossRuntimeReceipt.receiptId
        === "dispatch_receipt_" + crossRuntimeFixture.sourceCoordinationMessageId
        && crossRuntimeTargetCheckpoint.outcome === "awaiting_source_receipt",
      acceptedDispatchMismatchAndTerminalMutationWereRejected: dispatchCheckpointFixtures.acceptedMissionMismatchRejected
        && dispatchCheckpointFixtures.terminalCheckpointMutationRejected,
      fabricatedSourceReceiptWasRejected: dispatchCheckpointFixtures.fabricatedSourceReceiptRejected,
      entityCoreSourceTaskSurvivedReload: terminalSourceTask?.status === "delegated"
        && terminalSourceTask.coordinationMessageId === terminalCloseout.sourceCoordinationMessageId
        && terminalSourceTask.linkedMissionId === terminalCloseout.targetMissionId,
      entityCoreMissionProgressSurvivedReload: terminalProgress?.missionStatus === "completed"
        && terminalProgress.totalTasks === 6 && terminalProgress.completedTasks === 6
        && terminalProgress.failedTasks === 0 && terminalProgress.activeTasks === 0
        && terminalProgress.receiptSummary?.closeoutAssessment?.ready === true,
      entityCoreTerminalReceiptSurvivedReload: terminalReceiptAfterReload?.receiptId === terminalCloseout.terminalReceiptId
        && terminalReceiptAfterReload?.resultHash === terminalCloseout.resultHash
        && terminalReceiptAfterReload?.targetTaskCount === 6
        && terminalReceiptAfterReload?.receiptCount === 6
        && terminalReceiptAfterReload?.verifiedSpecialistTaskCount === 3
        && terminalReceiptAfterReload?.riskReviewTaskCount === 3
        && terminalReceiptAfterReload?.openCriticalVetoCount === 0,
      coordinationDispatchReceiptMatchesEntityTerminalReceipt: terminalSourceMessage?.status === "completed"
        && terminalSourceMessage.missionRef === terminalCloseout.targetMissionId
        && terminalDispatchReceipt?.receiptId === terminalCloseout.dispatchReceiptId
        && terminalDispatchReceipt?.outcome === "accepted"
        && terminalDispatchReceipt?.sourceTaskRef?.id === terminalCloseout.sourceEntityTaskId
        && terminalDispatchReceipt?.sourceMessageRef?.id === terminalCloseout.sourceCoordinationMessageId
        && terminalDispatchReceipt?.targetMissionRef?.id === terminalCloseout.targetMissionId,
      allTasksSurvivedReload: tasks.length === 6 && tasks.every((item) => item.status === "completed"),
      allRunsSurvivedReload: runsForMission.length === 6 && runsForMission.every((item) => item.status === "completed"),
      allCheckpointsSurvivedReload: checkpointsForMission.length === 6,
      allToolInvocationsSurvivedReload: toolsForMission.length === 6,
      allModelInvocationsSurvivedReload: modelInvocations.invocations.length === 6,
      allArtifactsSurvivedReload: artifacts.artifacts.length === 6,
      allIndependentVerificationsSurvivedReload: verifications.verifications.length === 3
        && verifications.verifications.every((item) => item.passed === true),
      targetedResearchProposalSurvivedReload: researchProposal?.status === "queued"
        && researchProposal.proposalHash === researchFollowupLifecycle.proposalHash
        && researchProposal.queuedTaskId === researchFollowupLifecycle.queuedTaskId,
      targetedResearchTaskSurvivedReloadAsManualOnly: researchTask?.status === "queued"
        && researchTask.agentId === "data-scout"
        && researchTask.taskType === "finance_research"
        && researchTask.input?.requestType === "targeted_research_followup"
        && researchTask.input?.autoDispatch === false
        && researchTask.input?.researchFollowupId === researchFollowupLifecycle.proposalId,
      sourceStillUnverified: evidence.evidence.length === 1 && evidence.evidence[0].verificationStatus === "unverified_search_lead",
      quantSourceCandidateAndInvocationLineageSurvivedPageReload:
        quantSourceProjectionAfterReload.readiness === "risk_passed_unverified_candidates_available"
        && quantSourceProjectionAfterReload.candidates.length === 1
        && recoveredQuantCandidate?.candidateId === quantSourceRecovery.candidateId
        && recoveredQuantCandidate?.sourceTaskId === quantSourceRecovery.sourceTaskId
        && recoveredQuantCandidate?.sourceFactId === quantSourceRecovery.sourceFactId
        && recoveredQuantCandidate?.normalizedValue === quantSourceRecovery.normalizedValue
        && recoveredQuantCandidate?.claimTruthStatus === "not_assessed",
      tamperedQuantRiskInvocationIsSuppressedAfterReload:
        quantProjectionAfterTamper.readiness === "exact_invocation_bound_risk_receipt_missing"
        && quantProjectionAfterTamper.candidates.length === 0,
      browserSourceBoundSensitivityAndRiskLineageSurvivedPageReload: browserSourceSensitivityLineageSurvivedReload,
      tamperedBrowserSourceRiskInvocationSuppressesSensitivityCandidateAfterReload:
        tamperedBrowserSensitivitySourceInvocation
        && browserSensitivityProjectionAfterTamper.readiness === "exact_invocation_bound_risk_receipt_missing"
        && browserSensitivityProjectionAfterTamper.candidates.length === 0,
      legacyCandidateTamperWasApplied: tamperedLegacyCandidateInvocation,
      deterministicCalculationStillPresent: calculations.calculations.length === 1
        && calculations.calculations[0].result.percentChange === 5,
      allModelAssignmentsSurvivedReload: ["data-scout", "quant-strategist", "ux-intelligence", "risk-auditor"]
        .every((agentId) => assignments.assignments.some((item) => item.agentId === agentId
          && item.modelName === "SmolLM2-360M-Instruct-q4f32_1-MLC" && item.modelAvailable === true)),
      privateMemorySurvivedWithoutCrossAgentLeakage: (() => {
        const belongsToAgent = (response, agentId) =>
          response.memories.every((item) => item.agentId === agentId);
        const missionMemories = (response) =>
          response.memories.filter((item) => taskIds.includes(item.taskId));
        return belongsToAgent(scoutMemory, "data-scout")
          && missionMemories(scoutMemory).length === 1
          && belongsToAgent(quantMemory, "quant-strategist")
          && missionMemories(quantMemory).length === 1
          && belongsToAgent(uxMemory, "ux-intelligence")
          && missionMemories(uxMemory).length === 1
          && belongsToAgent(riskMemory, "risk-auditor")
          && missionMemories(riskMemory).length === 3;
      })(),
      sourceSensitivityPrivateMemorySurvivedReload: (() => {
        const scout = scoutMemory.memories.filter((item) => item.taskId === browserSourceSensitivityRecovery.sourceTaskId);
        const quant = quantMemory.memories.filter((item) => item.taskId === browserSourceSensitivityRecovery.quantTaskId);
        const risk = riskMemory.memories.filter((item) =>
          [browserSourceSensitivityRecovery.sourceRiskTaskId, browserSourceSensitivityRecovery.quantRiskTaskId].includes(item.taskId));
        return scout.length === 1 && scout.every((item) => item.agentId === "data-scout")
          && quant.length === 1 && quant.every((item) => item.agentId === "quant-strategist")
          && risk.length === 2 && risk.every((item) => item.agentId === "risk-auditor");
      })(),
      allPersistedRecordsRetainTaskRunOwnership: runsForMission.every((run) =>
        tasks.some((task) => task.taskId === run.taskId && task.agentId === run.agentId)
      ) && toolsForMission.every((item) => runsForMission.some((run) =>
        run.runId === item.runId && run.taskId === item.taskId && run.agentId === item.agentId
      )) && checkpointsForMission.every((item) => runsForMission.some((run) =>
        run.runId === item.runId && run.taskId === item.taskId && run.agentId === item.agentId
      )) && modelInvocations.invocations.every((item) => runsForMission.some((run) =>
        run.runId === item.taskRunId && run.taskId === item.taskId && run.agentId === item.agentId
      )),
    };
    await client.dispose();
    return {
      assertions,
      crossRuntimeReceipt,
      crossRuntimeFixture,
      taskStatuses: tasks.map((item) => [item.agentId,item.status,item.verificationStatus]),
    };
  }, {
    missionId: firstPass.missionId,
    taskIds: firstPass.taskIds,
    dispatchCheckpointFixtures: firstPass.dispatchCheckpointFixtures,
    terminalCloseout: firstPass.terminalCloseout,
    researchFollowupLifecycle,
    quantSourceRecovery: firstPass.quantSourceRecovery,
    browserSourceSensitivityRecovery: firstPass.browserSourceSensitivityRecovery,
    browserAgentOsSchemaVersion,
  });

  for (const [name, passed] of Object.entries(reloadResult.assertions)) {
    assert.equal(passed, true, "IndexedDB reload persistence: " + name);
  }
  assert.equal(researchFollowupLifecycle.approvalWithoutOwnerRejected, true);
  assert.equal(researchFollowupLifecycle.queueWithoutOwnerRejected, true);
  assert.equal(researchFollowupLifecycle.queuedTaskStatus, "queued");
  assert.equal(researchFollowupLifecycle.queueReusedSameTask, true);
  assert.equal(researchFollowupLifecycle.automaticClaimStatus, "idle");


  // Simulate a second interruption: the source-owned receipt committed, but
  // the target-owned checkpoint has not yet been reconciled. Reload both runtimes
  // and recover only from the durable source receipt.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  await page.addScriptTag({ content: coordinationSource });
  const recoveryResult = await page.evaluate(async ({ fixture, receipt }) => {
    const runtime = window.__darkfinmoAcceptanceRuntime;
    const coordinationRuntime = window.__darkfinmoCoordinationBusAcceptance;
    if (!runtime || !coordinationRuntime?.BrowserCoordinationBusCore) {
      throw new Error("Both production runtimes must reload before dispatch recovery.");
    }
    const client = new runtime.BrowserAgentOSClient();
    const coordination = new coordinationRuntime.BrowserCoordinationBusCore();
    await coordination.health();
    const [messagesBefore, receiptsBefore, checkpointsBefore, missionsBefore] = await Promise.all([
      coordination.listMessages("entity-core", 200),
      coordination.listDispatchReceipts(200),
      client.request("/dispatch-checkpoints?limit=100"),
      client.request("/missions?limit=200"),
    ]);
    const sourceMessageBefore = messagesBefore.find((item) => item.messageId === fixture.sourceCoordinationMessageId);
    const sourceReceiptsBefore = receiptsBefore.filter((item) => item.sourceMessageId === fixture.sourceCoordinationMessageId);
    const targetCheckpointBefore = checkpointsBefore.checkpoints.find((item) =>
      item.sourceCoordinationMessageId === fixture.sourceCoordinationMessageId
    );
    const targetMissionsBefore = missionsBefore.missions.filter((item) =>
      item.sourceCoordinationMessageId === fixture.sourceCoordinationMessageId
    );
    if (!sourceMessageBefore || sourceMessageBefore.status !== "completed"
      || sourceMessageBefore.missionRef !== fixture.targetMissionId
      || sourceReceiptsBefore.length !== 1 || sourceReceiptsBefore[0].receiptId !== receipt.receiptId
      || !targetCheckpointBefore || targetCheckpointBefore.outcome !== "awaiting_source_receipt"
      || targetCheckpointBefore.sourceReceiptId !== null
      || targetCheckpointBefore.targetMissionId !== fixture.targetMissionId
      || targetMissionsBefore.length !== 1 || targetMissionsBefore[0].missionId !== fixture.targetMissionId) {
      throw new Error("The second restart did not expose the committed source receipt and still-pending target mirror.");
    }

    const reconciliationInput = {
      sourceEntityTaskId: fixture.sourceEntityTaskId,
      sourceCoordinationMessageId: fixture.sourceCoordinationMessageId,
      receiptId: receipt.receiptId,
      outcome: receipt.outcome,
      targetMissionId: receipt.targetMissionRef?.id ?? null,
    };
    const recoveredCheckpoint = await client.request("/dispatch-checkpoints/reconcile", "POST", reconciliationInput);
    const repeatedRecovery = await client.request("/dispatch-checkpoints/reconcile", "POST", reconciliationInput);
    const repeatedSourceDecision = await coordination.updateMessageStatus({
      messageId: fixture.sourceCoordinationMessageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: fixture.targetMissionId,
    });
    const [messagesAfter, receiptsAfter, checkpointsAfter, missionsAfter] = await Promise.all([
      coordination.listMessages("entity-core", 200),
      coordination.listDispatchReceipts(200),
      client.request("/dispatch-checkpoints?limit=100"),
      client.request("/missions?limit=200"),
    ]);
    const sourceMessageAfter = messagesAfter.find((item) => item.messageId === fixture.sourceCoordinationMessageId);
    const sourceReceiptsAfter = receiptsAfter.filter((item) => item.sourceMessageId === fixture.sourceCoordinationMessageId);
    const targetCheckpointAfter = checkpointsAfter.checkpoints.find((item) =>
      item.sourceCoordinationMessageId === fixture.sourceCoordinationMessageId
    );
    const targetMissionsAfter = missionsAfter.missions.filter((item) =>
      item.sourceCoordinationMessageId === fixture.sourceCoordinationMessageId
    );
    const result = {
      sourceStatus: sourceMessageAfter?.status,
      sourceMissionRef: sourceMessageAfter?.missionRef,
      sourceReceiptCount: sourceReceiptsAfter.length,
      sourceReceiptId: sourceReceiptsAfter[0]?.receiptId,
      targetMissionCount: targetMissionsAfter.length,
      targetMissionId: targetMissionsAfter[0]?.missionId,
      checkpointId: targetCheckpointAfter?.checkpointId,
      checkpointOutcome: targetCheckpointAfter?.outcome,
      checkpointStage: targetCheckpointAfter?.stage,
      checkpointReceiptId: targetCheckpointAfter?.sourceReceiptId,
      checkpointHistory: targetCheckpointAfter?.history?.map((item) => item.stage),
      repeatedCheckpointId: repeatedRecovery.checkpointId,
      repeatedReceiptId: repeatedSourceDecision.dispatchReceipt?.receiptId,
    };
    await client.dispose();
    return result;
  }, { fixture: reloadResult.crossRuntimeFixture, receipt: reloadResult.crossRuntimeReceipt });

  assert.equal(recoveryResult.sourceStatus, "completed");
  assert.equal(recoveryResult.sourceMissionRef, reloadResult.crossRuntimeFixture.targetMissionId);
  assert.equal(recoveryResult.sourceReceiptCount, 1);
  assert.equal(recoveryResult.sourceReceiptId, reloadResult.crossRuntimeReceipt.receiptId);
  assert.equal(recoveryResult.targetMissionCount, 1, "Recovery must not duplicate the target mission.");
  assert.equal(recoveryResult.targetMissionId, reloadResult.crossRuntimeFixture.targetMissionId);
  assert.equal(recoveryResult.checkpointId, reloadResult.crossRuntimeFixture.checkpointId);
  assert.equal(recoveryResult.checkpointOutcome, "accepted");
  assert.equal(recoveryResult.checkpointStage, "source_outcome_confirmed");
  assert.equal(recoveryResult.checkpointReceiptId, reloadResult.crossRuntimeReceipt.receiptId);
  assert.deepEqual(recoveryResult.checkpointHistory, ["target_mission_committed", "source_outcome_confirmed"]);
  assert.equal(recoveryResult.repeatedCheckpointId, reloadResult.crossRuntimeFixture.checkpointId);
  assert.equal(recoveryResult.repeatedReceiptId, reloadResult.crossRuntimeReceipt.receiptId);
  assert.deepEqual(pageErrors, [], "Real cross-runtime dispatch recovery must not produce browser errors.");
  console.log("PASS: exact auto-dispatch claims ignored a higher-priority manual task, rejected missing task identity and preserved the manual queue; Browser Agent OS reconstructed the same source-bound Quant candidate and Risk invocation lineage after a full page reload; Chromium also recovered one Entity Core → Coordination Bus → Browser Agent OS handoff across two page reloads without duplicate records. All publisher content in the Quant persistence fixture is synthetic; no real model or remote API was invoked.");
  console.log(JSON.stringify({ firstPass, reload: reloadResult, crossRuntimeRecovery: recoveryResult }));
} finally {
  await context.close();
  await browser.close();
}
