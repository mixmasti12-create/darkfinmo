import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { chromium } from "playwright";
import {
  createInitialEntityState,
  createEntityTaskRecord,
  transitionEntityTaskRecord,
} from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentStateAdapters } from "../src/entity-core-agent-state-adapters.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const origin = new URL(baseUrl).origin;
const accountId = "11111111-1111-4111-8111-111111111111";
const fixtureTime = "2026-12-09T10:00:00.000Z";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const pageErrors = [];
const authRequests = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function sha256(value) {
  const bytes = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function buildOwnerReviewFixture() {
  let state = createInitialEntityState();
  const taskId = "task-entity-owner-review-positive-e2e";
  const traceId = "trace-entity-owner-review-positive-e2e";
  const conversationId = "chat-entity-owner-review-positive-e2e";
  const executionRunId = "run-entity-owner-review-positive-e2e";
  const memoryId = "memory-entity-owner-review-positive-e2e";
  const fingerprint = "a1b2c3d4";
  const sourceUrl = "https://investor.example.test/reports/fy2025";
  const sourceTitle = "Synthetic issuer annual results — owner review fixture";
  const claim = "Example Holdings Ltd reported annual revenue of INR 125 crore for FY2026; synthetic acceptance fixture only.";
  const pageHash = await sha256(claim);
  const modelInvocation = {
    invocationId: "model-invocation-entity-owner-review-positive-e2e",
    agentId: "data-scout",
    taskId,
    stepId: "collect-finance-evidence",
    executionRunId,
    accountId,
    status: "succeeded",
    outputHash: await sha256("synthetic Data Scout model output"),
  };
  const source = {
    title: sourceTitle,
    url: sourceUrl,
    snippet: "Synthetic owner-review browser fixture; not a real publisher claim.",
    publishedAt: "2026-12-08T00:00:00.000Z",
    retrievedAt: fixtureTime,
    pageTitle: sourceTitle,
    pagePublishedAt: "2026-12-08T00:00:00.000Z",
    pageRetrievedAt: fixtureTime,
    pageStatus: "retrieved-unverified",
    pageExcerptSha256: pageHash,
  };
  const dataScoutSynthesis = {
    status: "completed",
    message: "Synthetic Data Scout source-linked finding for browser acceptance.",
    summary: "One synthetic claim was linked to one captured-page fixture.",
    summarySourceRefs: ["S1"],
    findings: [{ claim, sourceRefs: ["S1"] }],
    gaps: ["The fixture is synthetic and does not establish a real issuer claim."],
    reportText: "Synthetic report text is intentionally not copied into the owner disposition.",
    modelId: "synthetic-browser-acceptance",
    modelInvocation,
  };
  const { state: created } = createEntityTaskRecord(state, {
    taskId,
    traceId,
    conversationId,
    query: "Research AAPL stock source provenance for owner review",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    complexity: "standard",
  }, new Date(fixtureTime), (prefix) => prefix + "-entity-owner-review-e2e");
  state = created;
  state = transitionEntityTaskRecord(state, taskId, "running", {
    executionRunId,
    summary: "Data Scout is collecting source evidence.",
  }, new Date(fixtureTime), (prefix) => prefix + "-entity-owner-review-running");
  state = transitionEntityTaskRecord(state, taskId, "completed", {
    summary: "Synthetic Finance & News task completed for owner-review browser acceptance.",
    evidenceMemoryIds: [memoryId],
  }, new Date(fixtureTime), (prefix) => prefix + "-entity-owner-review-completed");

  const checkpoint = {
    stageId: "data-scout-agent-output",
    stageIndex: 1,
    status: "completed",
    inputFingerprint: fingerprint,
    agentId: "data-scout",
    executorId: "entity-core-finance-news",
    summary: "Data Scout saved one timestamped synthetic source lead.",
    evidenceMemoryIds: [memoryId],
    output: {
      sources: [source],
      quantitativeReviewMaterial: null,
      dataScoutSynthesis,
    },
    attempt: 1,
    recordedAt: fixtureTime,
  };
  state = {
    ...state,
    tasks: state.tasks.map((task) => task.taskId === taskId ? {
      ...task,
      canonicalAccountId: accountId,
      evidenceMemoryIds: [memoryId],
      capabilityInputFingerprint: fingerprint,
      capabilityCheckpoints: [checkpoint],
    } : task),
    memories: [{
      id: memoryId,
      kind: "research",
      title: sourceTitle.slice(0, 120),
      content: "Synthetic captured-page source memory for browser acceptance only.",
      source: "investor.example.test",
      sourceUrl,
      confidence: 0.3,
      verification: "unverified-source",
      recordedAt: fixtureTime,
    }],
  };

  let stateSequence = 0;
  const adapters = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb", message: "synthetic fixture persisted" };
    },
    getCurrentAccountId: async () => accountId,
    listModelInvocations: async ({ taskId: requestedTaskId }) => requestedTaskId === taskId ? [modelInvocation] : [],
    now: () => new Date(fixtureTime),
    makeId: (prefix) => prefix + "-entity-owner-review-" + (++stateSequence),
  });

  async function completeToolInvocation(agentId, stepId, toolId, output) {
    const started = await adapters.toolInvocations.start({
      taskId,
      traceId,
      executionRunId,
      stepId,
      agentId,
      toolId,
      capabilityId: "finance-news.direct-research",
      accountId,
      permissionKeys: ["entity.evidence.read"],
      inputManifest: { taskId, stepId, fixture: "synthetic-owner-review-e2e" },
    });
    const saved = await adapters.toolInvocations.finish({
      invocationId: started.invocationId,
      status: "succeeded",
      output,
    });
    return saved.executionToolInvocations.find((item) => item.invocationId === started.invocationId);
  }

  const dataScoutOutput = {
    summary: checkpoint.summary,
    evidenceRefs: [memoryId],
    sources: [source],
    dataScoutSynthesis,
    modelInvocation,
  };
  const dataScoutInvocation = await completeToolInvocation(
    "data-scout",
    "collect-finance-evidence",
    "entity-core-finance-news",
    dataScoutOutput,
  );
  const riskInvocation = await completeToolInvocation(
    "risk-auditor",
    "audit-finance-evidence",
    "entity-core-finance-news-risk-audit",
    { summary: "Synthetic source metadata/invocation integrity review completed.", taskDisposition: "completed" },
  );
  const reviewedOutput = {
    status: "completed",
    summary: checkpoint.summary,
    sources: [source],
    quantitativeReviewMaterial: null,
    dataScoutSynthesis,
    modelInvocation,
    entityCoreToolInvocation: {
      invocationId: dataScoutInvocation.invocationId,
      outputHash: dataScoutInvocation.outputHash,
    },
  };
  await adapters.verifications.record({
    taskId,
    traceId,
    executionRunId,
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-finance-evidence",
    reviewerStepId: "audit-finance-evidence",
    reviewedToolInvocationId: dataScoutInvocation.invocationId,
    reviewedToolOutputHash: dataScoutInvocation.outputHash,
    reviewerToolInvocationId: riskInvocation.invocationId,
    accountId,
    reviewScope: "source-provenance",
    reviewedOutput,
    reviewSummary: "Synthetic test: exact Data Scout output and source metadata lineage were checked.",
    evidenceRefs: [memoryId],
    verificationStatus: "passed",
  });
  const verification = state.executionVerifications.find((item) =>
    item.taskId === taskId && item.reviewScope === "source-provenance");
  assert.ok(verification, "The synthetic fixture must contain a passing invocation-bound Risk receipt.");

  const ownerAdapter = createEntityCoreAgentStateAdapters({
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    getCurrentAccountId: async () => accountId,
    now: () => new Date(fixtureTime),
    makeId: (prefix) => prefix + "-projection-check",
  });
  const projection = await ownerAdapter.claimDispositions.project({
    accountId,
    taskId,
    traceId,
    executionRunId,
    verificationId: verification.verificationId,
    reviewedOutput,
  });
  assert.equal(projection.readiness, "risk_passed_unverified_claims_available");
  assert.equal(projection.candidates.length, 1);

  const conversation = {
    conversationId,
    title: "Synthetic owner review acceptance",
    createdAt: fixtureTime,
    updatedAt: fixtureTime,
    messages: [{
      messageId: "message-entity-owner-review-positive-e2e",
      role: "assistant",
      content: "The synthetic Finance & News task is complete. Review its source-linked claim.",
      createdAt: fixtureTime,
      taskId,
      taskStatus: "completed",
      status: "complete",
    }],
  };
  return {
    state,
    conversation,
    taskId,
    candidateId: projection.candidates[0].candidateId,
    claim,
  };
}

async function seedBrowserStorage(fixture) {
  await page.evaluate(async ({ state, conversation }) => {
    const openEntity = () => new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-entity-memory", 3);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("entity-state")) {
          db.createObjectStore("entity-state", { keyPath: "key" });
        }
        const invocations = db.objectStoreNames.contains("model-invocations")
          ? request.transaction.objectStore("model-invocations")
          : db.createObjectStore("model-invocations", { keyPath: "invocationId" });
        if (!invocations.indexNames.contains("agentId")) invocations.createIndex("agentId", "agentId");
        if (!invocations.indexNames.contains("taskId")) invocations.createIndex("taskId", "taskId");
        if (!invocations.indexNames.contains("recordedAt")) invocations.createIndex("recordedAt", "recordedAt");
        const benchmarks = db.objectStoreNames.contains("model-benchmarks")
          ? request.transaction.objectStore("model-benchmarks")
          : db.createObjectStore("model-benchmarks", { keyPath: "benchmarkId" });
        if (!benchmarks.indexNames.contains("modelName")) benchmarks.createIndex("modelName", "modelName");
        if (!benchmarks.indexNames.contains("agentId")) benchmarks.createIndex("agentId", "agentId");
        if (!benchmarks.indexNames.contains("createdAt")) benchmarks.createIndex("createdAt", "createdAt");
      };
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("entity-state", "readwrite");
        transaction.objectStore("entity-state").put({ key: "primary", state });
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => { db.close(); reject(transaction.error); };
        transaction.onabort = () => { db.close(); reject(transaction.error); };
      };
      request.onerror = () => reject(request.error);
    });
    const openConversations = () => new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-conversations", 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("conversations")) {
          const store = request.result.createObjectStore("conversations", { keyPath: "conversationId" });
          store.createIndex("updatedAt", "updatedAt");
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("conversations", "readwrite");
        const store = transaction.objectStore("conversations");
        store.clear();
        store.put(conversation);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => { db.close(); reject(transaction.error); };
        transaction.onabort = () => { db.close(); reject(transaction.error); };
      };
      request.onerror = () => reject(request.error);
    });
    await openEntity();
    await openConversations();
  }, { state: fixture.state, conversation: fixture.conversation });
}

try {
  const fixture = await buildOwnerReviewFixture();

  await page.route("https://auth.fixture.test/**", async (route) => {
    authRequests.push({ method: route.request().method(), url: route.request().url() });
    const corsHeaders = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization,content-type,x-requested-with",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "content-type": "application/json",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders, body: "" });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        session: {
          id: "session-entity-owner-review-positive-e2e",
          token: "synthetic-owner-review-session-token",
          userId: accountId,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: fixtureTime,
          updatedAt: fixtureTime,
        },
        user: {
          id: accountId,
          name: "Workforce Owner",
          email: "workforce-owner@example.test",
          emailVerified: true,
          createdAt: fixtureTime,
          updatedAt: fixtureTime,
        },
      }),
    });
  });

  await page.route("https://data.fixture.test/**", async (route) => {
    const corsHeaders = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization,content-type,prefer,accept-profile,content-profile",
      "access-control-allow-methods": "GET,POST,OPTIONS,PATCH,DELETE",
      "content-type": "application/json",
      "content-range": "0-0/1",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders, body: "" });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: corsHeaders,
      body: JSON.stringify([{ user_id: accountId, display_name: "Workforce Owner" }]),
    });
  });

  const response = await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "The built DarkFinMo app must return HTTP 200.");
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.waitForFunction(() =>
    document.querySelector("#accountButton")?.textContent?.includes("Account · Workforce Owner") ?? false,
  { timeout: 20_000 });

  await seedBrowserStorage(fixture);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.waitForFunction(() =>
    document.querySelector("#accountButton")?.textContent?.includes("Account · Workforce Owner") ?? false,
  { timeout: 20_000 });

  const panel = page.locator(".entity-core-owner-review");
  await panel.waitFor({ state: "visible" });
  await panel.getByText(fixture.claim, { exact: true }).waitFor({ state: "visible" });
  assert.match(await panel.innerText(), /Entity Core · local browser profile/);
  assert.match(await panel.innerText(), /Risk Auditor checked source provenance and invocation integrity only/i);
  const rationale = panel.locator("textarea");
  await rationale.fill("I reviewed the synthetic source record and its Risk lineage; this remains test evidence, not a real issuer claim.");
  const submit = panel.getByRole("button", { name: "Supported after review", exact: true });
  assert.equal(await submit.isEnabled(), true, "A complete rationale should enable the selected owner disposition.");
  await submit.click();
  await panel.getByText(/Revision 1 · Supported after review/).waitFor({ state: "visible" });

  async function readOwnerDispositions() {
    return page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("darkfinmo-entity-memory", 3);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const request = db.transaction("entity-state", "readonly").objectStore("entity-state").get("primary");
          request.onsuccess = () => resolve(request.result?.state?.executionClaimDispositions ?? []);
          request.onerror = () => reject(request.error);
        });
      } finally {
        db.close();
      }
    });
  }

  const beforeReload = await readOwnerDispositions();
  assert.equal(beforeReload.length, 1, "The owner click must create one persisted append-only disposition.");
  const saved = beforeReload[0];
  assert.equal(saved.accountId, accountId);
  assert.equal(saved.taskId, fixture.taskId);
  assert.equal(saved.candidateId, fixture.candidateId);
  assert.equal(saved.disposition, "supported_after_review");
  assert.equal(saved.reviewerType, "signed_in_account_owner");
  assert.equal(saved.reviewAuthority, "signed_in_account_local_action");
  assert.equal(saved.claimTruthStatus, "not_assessed");
  assert.equal(saved.sourceIndependenceStatus, "not_assessed");
  assert.equal(saved.automatedVerification, "not_performed");
  assert.equal(saved.quantitativeApproval, "not_approved");
  assert.match(saved.candidateHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(saved.reviewedOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(saved.rationale.length >= 20, true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  const restoredPanel = page.locator(".entity-core-owner-review");
  await restoredPanel.waitFor({ state: "visible" });
  await restoredPanel.getByText(/Revision 1 · Supported after review/).waitFor({ state: "visible" });
  const afterReload = await readOwnerDispositions();
  assert.equal(afterReload.length, 1, "Reload must not replay or duplicate the owner disposition.");
  assert.equal(afterReload[0].dispositionId, saved.dispositionId);
  assert.equal(afterReload[0].requestId, saved.requestId);
  assert.equal(afterReload[0].candidateHash, saved.candidateHash);
  assert.equal(afterReload[0].reviewOutputHash, saved.reviewOutputHash);
  assert.equal(afterReload[0].rationale, saved.rationale);
  assert.deepEqual(pageErrors, [], "The browser must not emit uncaught application errors.");
  assert.ok(authRequests.some((item) => item.url.includes("get-session")),
    "The test must exercise the application's current-session lookup rather than bypass its auth adapter.");
  console.log("PASS: Entity Core signed-in owner disposition → append-only local ledger → page-reload reconstruction (synthetic auth session and synthetic evidence).");
} finally {
  await context.close();
  await browser.close();
}
