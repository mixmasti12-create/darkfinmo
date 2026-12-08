import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build as viteBuild } from "vite";
import { chromium } from "playwright";
const baseUrl = (process.env.DARKFINMO_AGENT_OS_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");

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
  assert.equal(chunks.length, 1, "The coordination runtime must bundle as one browser module.");
  return chunks[0].code;
}

const runtimeSource = await buildBrowserBundle(".qa/coordination-bus-runtime-entry.ts");
assert.match(runtimeSource, /BrowserCoordinationBusCore/);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  const acceptanceUrl = baseUrl + "/__darkfinmo-coordination-bus-idempotency__";
  await page.route(acceptanceUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html><head><meta charset='utf-8'><title>Coordination Bus acceptance</title></head><body></body></html>",
  }));
  const response = await page.goto(acceptanceUrl, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Chromium must load the isolated same-origin acceptance page.");

  const legacySeed = await page.evaluate(async () => {
    const databaseName = "darkfinmo-coordination-bus";
    const opening = indexedDB.open(databaseName, 1);
    const db = await new Promise((resolve, reject) => {
      opening.onupgradeneeded = () => {
        const database = opening.result;
        const messages = database.createObjectStore("messages", { keyPath: "messageId" });
        for (const [name, keyPath] of [
          ["senderSystem", "senderSystem"],
          ["recipientSystem", "recipientSystem"],
          ["recipientId", "recipientId"],
          ["status", "status"],
          ["createdAt", "createdAt"],
        ]) messages.createIndex(name, keyPath, { unique: false });
        const knowledge = database.createObjectStore("knowledge", { keyPath: "entryId" });
        for (const [name, keyPath] of [
          ["authorSystem", "authorSystem"],
          ["status", "status"],
          ["kind", "kind"],
          ["createdAt", "createdAt"],
        ]) knowledge.createIndex(name, keyPath, { unique: false });
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const timestamp = "2026-12-07T00:00:00.000Z";
    const transaction = db.transaction("messages", "readwrite");
    transaction.objectStore("messages").add({
      messageId: "legacy-v1-message",
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Existing task from schema version one",
      body: "Preserve this record during the coordination schema upgrade.",
      missionRef: null,
      entityTaskRef: "legacy-source-task",
      status: "pending",
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    return { databaseName, oldSchemaVersion: 1, seededMessageId: "legacy-v1-message" };
  });
  assert.equal(legacySeed.oldSchemaVersion, 1);

  await page.addScriptTag({ content: runtimeSource, type: "module" });
  const firstPass = await page.evaluate(async () => {
    const runtime = globalThis.__darkfinmoCoordinationBusAcceptance;
    if (!runtime?.BrowserCoordinationBusCore) throw new Error("Coordination Bus runtime did not load.");
    const left = new runtime.BrowserCoordinationBusCore();
    const right = new runtime.BrowserCoordinationBusCore();
    const health = await left.health();
    const oldMessages = await left.listMessages("entity-core");
    const preservedLegacy = oldMessages.some((item) => item.messageId === "legacy-v1-message");

    const draft = {
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Review Entity Core task 42",
      body: "Commander review is required before an Agent OS mission can begin.",
      entityTaskRef: "entity-task-idempotency-42",
    };
    const [first, concurrentRetry] = await Promise.all([
      left.sendMessage(draft),
      right.sendMessage(draft),
    ]);
    const afterConcurrentSend = await left.listMessages("entity-core");
    const duplicateCount = afterConcurrentSend.filter((item) =>
      item.entityTaskRef === draft.entityTaskRef && item.messageType === "handoff"
    ).length;

    let changedPayloadRejected = false;
    try {
      await right.sendMessage({ ...draft, body: "A different payload must not reuse the same idempotency key." });
    } catch (error) {
      changedPayloadRejected = /idempotency key is already bound/.test(String(error?.message ?? error));
    }

    let wrongRecipientRejected = false;
    try {
      await left.updateMessageStatus({
        messageId: first.messageId,
        status: "completed",
        actorSystem: "agent-os",
        actorId: "data-scout",
        missionRef: "wrong-mission",
      });
    } catch (error) {
      wrongRecipientRejected = /addressed recipient/.test(String(error?.message ?? error));
    }

    if (!first.expiresAt || Date.parse(first.expiresAt) <= Date.now()) {
      throw new Error("A Commander handoff must persist a future expiry timestamp.");
    }
    const accepted = await left.updateMessageStatus({
      messageId: first.messageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: "commander-approved-mission-42",
    });
    const repeatedAccepted = await right.updateMessageStatus({
      messageId: first.messageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: "commander-approved-mission-42",
    });
    const acceptedReceipt = accepted.dispatchReceipt;
    const repeatedAcceptedReceipt = repeatedAccepted.dispatchReceipt;

    // Node Agent OS is a distinct Coordination Bus recipient. A Browser Agent OS
    // identity must not be able to accept or create a Node-target receipt.
    const nodeDraft = {
      ...draft,
      recipientSystem: "node-agent-os",
      recipientId: "commander",
      subject: "Review Entity Core task 45 for Node Agent OS",
      entityTaskRef: "entity-task-node-idempotency-45",
    };
    const nodeMessage = await left.sendMessage(nodeDraft);
    if (!nodeMessage.expiresAt) throw new Error("A Node Commander handoff must persist its own expiry timestamp.");
    let wrongNodeRecipientRejected = false;
    try {
      await left.updateMessageStatus({
        messageId: nodeMessage.messageId,
        status: "completed",
        actorSystem: "agent-os",
        actorId: "commander",
        missionRef: "wrong-browser-mission-45",
      });
    } catch (error) {
      wrongNodeRecipientRejected = /addressed recipient/.test(String(error?.message ?? error));
    }
    const nodeAccepted = await left.updateMessageStatus({
      messageId: nodeMessage.messageId,
      status: "completed",
      actorSystem: "node-agent-os",
      actorId: "commander",
      missionRef: "node-approved-mission-45",
    });
    const repeatedNodeAccepted = await right.updateMessageStatus({
      messageId: nodeMessage.messageId,
      status: "completed",
      actorSystem: "node-agent-os",
      actorId: "commander",
      missionRef: "node-approved-mission-45",
    });
    const nodeReceipt = nodeAccepted.dispatchReceipt;
    const repeatedNodeReceipt = repeatedNodeAccepted.dispatchReceipt;
    const nodeMessages = await left.listMessages("node-agent-os");

    const rejectedMessage = await left.sendMessage({
      ...draft,
      subject: "Reject Entity Core task 43",
      entityTaskRef: "entity-task-idempotency-43",
    });
    const rejected = await left.updateMessageStatus({
      messageId: rejectedMessage.messageId,
      status: "rejected",
      actorSystem: "agent-os",
      actorId: "commander",
    });

    const expiredMessage = await left.sendMessage({
      ...draft,
      subject: "Expire Entity Core task 44",
      entityTaskRef: "entity-task-idempotency-44",
    });
    let earlyExpiryRejected = false;
    try {
      await left.updateMessageStatus({
        messageId: expiredMessage.messageId,
        status: "expired",
        actorSystem: "agent-os",
        actorId: "commander",
      });
    } catch (error) {
      earlyExpiryRejected = /only after its recorded expiry time/.test(String(error?.message ?? error));
    }
    const expiryDatabaseOpening = indexedDB.open("darkfinmo-coordination-bus", 3);
    const expiryDatabase = await new Promise((resolve, reject) => {
      expiryDatabaseOpening.onsuccess = () => resolve(expiryDatabaseOpening.result);
      expiryDatabaseOpening.onerror = () => reject(expiryDatabaseOpening.error);
    });
    const expiryTransaction = expiryDatabase.transaction(["messages"], "readwrite");
    const expiryStore = expiryTransaction.objectStore("messages");
    const expiryRead = expiryStore.get(expiredMessage.messageId);
    expiryRead.onsuccess = () => expiryStore.put({
      ...expiryRead.result,
      expiresAt: "2026-12-06T00:00:00.000Z",
    });
    await new Promise((resolve, reject) => {
      expiryTransaction.oncomplete = resolve;
      expiryTransaction.onerror = () => reject(expiryTransaction.error);
      expiryTransaction.onabort = () => reject(expiryTransaction.error);
    });
    expiryDatabase.close();
    const expired = await left.updateMessageStatus({
      messageId: expiredMessage.messageId,
      status: "expired",
      actorSystem: "agent-os",
      actorId: "commander",
    });
    const dispatchReceipts = await left.listDispatchReceipts();
    const repeatedAcceptedReceiptId = repeatedAcceptedReceipt?.receiptId;
    const repeatedNodeReceiptId = repeatedNodeReceipt?.receiptId;
    let terminalDecisionMutationRejected = false;
    try {
      await left.updateMessageStatus({
        messageId: first.messageId,
        status: "rejected",
        actorSystem: "agent-os",
        actorId: "commander",
      });
    } catch (error) {
      terminalDecisionMutationRejected = /terminal coordination message cannot change status/.test(String(error?.message ?? error));
    }

    const duplicateAfterAcceptance = await right.sendMessage(draft);
    const messages = await left.listMessages("entity-core");
    const persisted = messages.find((item) => item.messageId === first.messageId);
    return {
      databaseVersion: health.schemaVersion,
      preservedLegacy,
      firstMessageId: first.messageId,
      concurrentRetryMessageId: concurrentRetry.messageId,
      duplicateCount,
      idempotencyKeyPresent: typeof first.idempotencyKey === "string" && first.idempotencyKey.length > 0,
      changedPayloadRejected,
      wrongRecipientRejected,
      terminalDecisionMutationRejected,
      earlyExpiryRejected,
      acceptedStatus: accepted.status,
      acceptedReceiptOutcome: acceptedReceipt?.outcome,
      acceptedReceiptId: acceptedReceipt?.receiptId,
      repeatedAcceptedReceiptId,
      rejectedStatus: rejected.status,
      rejectedReceiptOutcome: rejected.dispatchReceipt?.outcome,
      expiredStatus: expired.status,
      expiredReceiptOutcome: expired.dispatchReceipt?.outcome,
      dispatchReceiptCount: dispatchReceipts.length,
      duplicateAfterAcceptanceMessageId: duplicateAfterAcceptance.messageId,
      nodeMessageId: nodeMessage.messageId,
      nodeMessageStatus: nodeMessage.status,
      nodeRecipientCount: nodeMessages.length,
      nodeAcceptedStatus: nodeAccepted.status,
      nodeWrongRecipientRejected: wrongNodeRecipientRejected,
      nodeReceiptTargetRuntime: nodeReceipt?.targetRuntime,
      nodeReceiptOutcome: nodeReceipt?.outcome,
      nodeReceiptId: nodeReceipt?.receiptId,
      repeatedNodeReceiptId,
      nodeReceiptMissionRuntime: nodeReceipt?.targetMissionRef?.runtime,
      nodeReceiptMissionId: nodeReceipt?.targetMissionRef?.id,
      nodeRetryMessageId: (await right.sendMessage(nodeDraft)).messageId,
      persistedStatus: persisted?.status,
      persistedMissionRef: persisted?.missionRef,
      messageCount: messages.length,
    };
  });

  assert.equal(firstPass.databaseVersion, 3, "Coordination schema must upgrade to version three.");
  assert.equal(firstPass.preservedLegacy, true, "The schema upgrade must preserve v1 messages.");
  assert.equal(firstPass.firstMessageId, firstPass.concurrentRetryMessageId, "Concurrent retries must resolve to one message.");
  assert.equal(firstPass.duplicateCount, 1, "Only one message may exist for a source task and recipient.");
  assert.equal(firstPass.idempotencyKeyPresent, true);
  assert.equal(firstPass.changedPayloadRejected, true, "The same key must not be reused for different content.");
  assert.equal(firstPass.wrongRecipientRejected, true, "Only the addressed Commander may accept this handoff.");
  assert.equal(firstPass.terminalDecisionMutationRejected, true, "A completed handoff decision must be immutable.");
  assert.equal(firstPass.earlyExpiryRejected, true, "A handoff cannot expire before its recorded expiry time.");
  assert.equal(firstPass.acceptedStatus, "completed");
  assert.equal(firstPass.acceptedReceiptOutcome, "accepted");
  assert.equal(firstPass.acceptedReceiptId, firstPass.repeatedAcceptedReceiptId,
    "Repeated acceptance must return the same idempotent receipt.");
  assert.equal(firstPass.rejectedStatus, "rejected");
  assert.equal(firstPass.rejectedReceiptOutcome, "rejected");
  assert.equal(firstPass.expiredStatus, "expired");
  assert.equal(firstPass.expiredReceiptOutcome, "expired");
  assert.equal(firstPass.dispatchReceiptCount, 4, "Browser accepted/rejected/expired and Node accepted handoffs each need one durable receipt.");
  assert.equal(firstPass.nodeRecipientCount, 1);
  assert.equal(firstPass.nodeMessageStatus, "pending");
  assert.equal(firstPass.nodeAcceptedStatus, "completed");
  assert.equal(firstPass.nodeWrongRecipientRejected, true, "A Browser Agent OS actor cannot accept a Node-target handoff.");
  assert.equal(firstPass.nodeReceiptTargetRuntime, "node-agent-os");
  assert.equal(firstPass.nodeReceiptMissionRuntime, "node-agent-os");
  assert.equal(firstPass.nodeReceiptMissionId, "node-approved-mission-45");
  assert.equal(firstPass.nodeReceiptOutcome, "accepted");
  assert.equal(firstPass.nodeReceiptId, firstPass.repeatedNodeReceiptId);
  assert.equal(firstPass.nodeRetryMessageId, firstPass.nodeMessageId);
  assert.equal(firstPass.duplicateAfterAcceptanceMessageId, firstPass.firstMessageId);
  assert.equal(firstPass.persistedStatus, "completed");
  assert.equal(firstPass.persistedMissionRef, "commander-approved-mission-42");
  assert.equal(firstPass.messageCount, 5, "The legacy message and four Browser/Node handoffs must remain.");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  const afterReload = await page.evaluate(async () => {
    const Runtime = globalThis.__darkfinmoCoordinationBusAcceptance.BrowserCoordinationBusCore;
    const core = new Runtime();
    const messages = await core.listMessages("agent-os");
    const nodeMessages = await core.listMessages("node-agent-os");
    const receipts = await core.listDispatchReceipts();
    const message = messages.find((item) => item.entityTaskRef === "entity-task-idempotency-42");
    const nodeMessage = nodeMessages.find((item) => item.entityTaskRef === "entity-task-node-idempotency-45");
    const duplicate = await core.sendMessage({
      senderSystem: "entity-core",
      senderId: "entity-core",
      recipientSystem: "agent-os",
      recipientId: "commander",
      messageType: "handoff",
      subject: "Review Entity Core task 42",
      body: "Commander review is required before an Agent OS mission can begin.",
      entityTaskRef: "entity-task-idempotency-42",
    });
    return {
      messageCount: messages.length,
      messageId: message?.messageId,
      status: message?.status,
      missionRef: message?.missionRef,
      retryMessageId: duplicate.messageId,
      retryStatus: duplicate.status,
      receiptCount: receipts.length,
      receiptOutcomes: receipts.map((item) => item.outcome).sort(),
      acceptedReceiptPersisted: receipts.some((item) => item.sourceMessageId === message?.messageId
        && item.outcome === "accepted" && item.targetRuntime === "browser-agent-os"
        && item.targetMissionRef?.runtime === "browser-agent-os"
        && item.targetMissionRef?.id === "commander-approved-mission-42"),
      nodeMessageCount: nodeMessages.length,
      nodeMessageId: nodeMessage?.messageId,
      nodeMessageStatus: nodeMessage?.status,
      nodeMissionRef: nodeMessage?.missionRef,
      nodeReceiptPersisted: receipts.some((item) => item.sourceMessageId === nodeMessage?.messageId
        && item.outcome === "accepted" && item.targetRuntime === "node-agent-os"
        && item.targetMissionRef?.runtime === "node-agent-os"
        && item.targetMissionRef?.id === "node-approved-mission-45"),
    };
  });

  assert.equal(afterReload.messageCount, 4);
  assert.equal(afterReload.nodeMessageCount, 1);
  assert.equal(afterReload.nodeMessageId, firstPass.nodeMessageId);
  assert.equal(afterReload.nodeMessageStatus, "completed");
  assert.equal(afterReload.nodeMissionRef, "node-approved-mission-45");
  assert.equal(afterReload.nodeReceiptPersisted, true);
  assert.equal(afterReload.messageId, firstPass.firstMessageId);
  assert.equal(afterReload.status, "completed");
  assert.equal(afterReload.missionRef, "commander-approved-mission-42");
  assert.equal(afterReload.retryMessageId, firstPass.firstMessageId);
  assert.equal(afterReload.retryStatus, "completed");
  assert.equal(afterReload.receiptCount, 4, "Browser and Node terminal receipts must survive reload.");
  assert.deepEqual(afterReload.receiptOutcomes, ["accepted", "accepted", "expired", "rejected"]);
  assert.equal(afterReload.acceptedReceiptPersisted, true);
  assert.deepEqual(pageErrors, [], "Coordination dispatch receipt acceptance must not produce browser errors.");
  console.log("PASS: coordination bus schema v1→v3 migration, concurrent idempotent handoffs, Commander-only accepted/rejected/expired outcomes, immutable receipts and reload persistence.");
  console.log(JSON.stringify({ firstPass, afterReload }));
} finally {
  await context.close();
  await browser.close();
}
