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

    let directCompletionRejected = false;
    try {
      await left.updateMessageStatus({
        messageId: first.messageId,
        status: "completed",
        actorSystem: "agent-os",
        actorId: "commander",
        missionRef: "must-not-skip-approval-checkpoint",
      });
    } catch (error) {
      directCompletionRejected = /must persist the Commander acceptance decision/.test(String(error?.message ?? error));
    }
    const acceptedCheckpoint = await left.updateMessageStatus({
      messageId: first.messageId,
      status: "accepted",
      actorSystem: "agent-os",
      actorId: "commander",
    });
    const firstDecisionRecordedAtUtc = (await left.listMessages("entity-core"))
      .find((item) => item.messageId === first.messageId)?.decisionRecordedAtUtc ?? null;
    await left.updateMessageStatus({
      messageId: first.messageId,
      status: "accepted",
      actorSystem: "agent-os",
      actorId: "commander",
    });
    const repeatedDecisionRecordedAtUtc = (await left.listMessages("entity-core"))
      .find((item) => item.messageId === first.messageId)?.decisionRecordedAtUtc ?? null;
    const accepted = await left.updateMessageStatus({
      messageId: first.messageId,
      status: "completed",
      actorSystem: "agent-os",
      actorId: "commander",
      missionRef: "commander-approved-mission-42",
    });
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

    const pendingExpiry = await left.sendMessage({
      ...draft,
      subject: "Expiring pending Commander handoff",
      entityTaskRef: "entity-task-expired-pending",
      expiresAtUtc: "2001-01-01T00:00:00.000Z",
    });
    const readExpiry = await left.sendMessage({
      ...draft,
      subject: "Expiring read Commander handoff",
      entityTaskRef: "entity-task-expired-read",
      expiresAtUtc: "2099-01-01T00:00:00.000Z",
    });
    await left.updateMessageStatus({
      messageId: readExpiry.messageId,
      status: "read",
      actorSystem: "agent-os",
      actorId: "commander",
    });
    await page.evaluate(async (messageId) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("darkfinmo-coordination-bus", 2);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction("messages", "readwrite");
      const store = transaction.objectStore("messages");
      const request = store.get(messageId);
      request.onsuccess = () => store.put({
        ...request.result,
        expiresAtUtc: "2001-01-01T00:00:00.000Z",
      });
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
      db.close();
    }, readExpiry.messageId);

    const expiryMessages = await left.listMessages("entity-core");
    const expiredPending = expiryMessages.find((item) => item.messageId === pendingExpiry.messageId);
    const expiredRead = expiryMessages.find((item) => item.messageId === readExpiry.messageId);
    let expiredDecisionMutationRejected = false;
    try {
      await left.updateMessageStatus({
        messageId: pendingExpiry.messageId,
        status: "completed",
        actorSystem: "agent-os",
        actorId: "commander",
        missionRef: "must-not-create-mission",
      });
    } catch (error) {
      expiredDecisionMutationRejected = /terminal coordination message cannot change status/.test(String(error?.message ?? error));
    }
    const repeatExpiryRead = await right.listMessages("entity-core");
    const expiredAfterRepeat = repeatExpiryRead.find((item) => item.messageId === pendingExpiry.messageId);

    const raceDecisionMessage = await left.sendMessage({
      ...draft,
      subject: "Concurrent Commander decision test",
      entityTaskRef: "entity-task-concurrent-decision",
      expiresAtUtc: "2099-01-01T00:00:00.000Z",
    });
    const competingDecisions = await Promise.allSettled([
      left.updateMessageStatus({
        messageId: raceDecisionMessage.messageId,
        status: "accepted",
        actorSystem: "agent-os",
        actorId: "commander",
      }),
      right.updateMessageStatus({
        messageId: raceDecisionMessage.messageId,
        status: "rejected",
        actorSystem: "agent-os",
        actorId: "commander",
      }),
    ]);
    const raceDecisionRecord = (await left.listMessages("entity-core"))
      .find((item) => item.messageId === raceDecisionMessage.messageId);
    const oneDecisionWon = competingDecisions.filter((item) => item.status === "fulfilled").length === 1
      && competingDecisions.filter((item) => item.status === "rejected").length === 1
      && (raceDecisionRecord?.status === "accepted" || raceDecisionRecord?.status === "rejected")
      && typeof raceDecisionRecord?.decisionRecordedAtUtc === "string";

    const raceExpiryMessage = await left.sendMessage({
      ...draft,
      subject: "Concurrent expiry versus approval test",
      entityTaskRef: "entity-task-expiry-race",
      expiresAtUtc: "2001-01-01T00:00:00.000Z",
    });
    const competingExpiryAndAcceptance = await Promise.allSettled([
      left.listMessages("entity-core"),
      right.updateMessageStatus({
        messageId: raceExpiryMessage.messageId,
        status: "accepted",
        actorSystem: "agent-os",
        actorId: "commander",
      }),
    ]);
    const expiryRaceRecord = (await right.listMessages("entity-core"))
      .find((item) => item.messageId === raceExpiryMessage.messageId);
    const expiryWon = expiryRaceRecord?.status === "expired"
      && competingExpiryAndAcceptance[1].status === "rejected";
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
      acceptedStatus: accepted.status,
      duplicateAfterAcceptanceMessageId: duplicateAfterAcceptance.messageId,
      persistedStatus: persisted?.status,
      persistedMissionRef: persisted?.missionRef,
      messageCount: messages.length,
      expiredPendingStatus: expiredPending?.status,
      expiredReadStatus: expiredRead?.status,
      expiredDecisionMutationRejected,
      expiryIsIdempotent: expiredAfterRepeat?.status === "expired"
        && expiredAfterRepeat.updatedAt === expiredPending?.updatedAt,
      expiredPendingUpdatedAt: expiredPending?.updatedAt,
      expiredPendingExpiresAt: expiredPending?.expiresAtUtc,
      directCompletionRejected,
      acceptedCheckpointStatus: acceptedCheckpoint.status,
      firstDecisionRecordedAtUtc,
      repeatedDecisionRecordedAtUtc,
      oneDecisionWon,
      raceDecisionStatus: raceDecisionRecord?.status ?? null,
      raceDecisionRecordedAtUtc: raceDecisionRecord?.decisionRecordedAtUtc ?? null,
      expiryWon,
      expiryRaceStatus: expiryRaceRecord?.status ?? null,
    };
  });

  assert.equal(firstPass.databaseVersion, 2, "Coordination schema must upgrade to version two.");
  assert.equal(firstPass.preservedLegacy, true, "The schema upgrade must preserve v1 messages.");
  assert.equal(firstPass.firstMessageId, firstPass.concurrentRetryMessageId, "Concurrent retries must resolve to one message.");
  assert.equal(firstPass.duplicateCount, 1, "Only one message may exist for a source task and recipient.");
  assert.equal(firstPass.idempotencyKeyPresent, true);
  assert.equal(firstPass.changedPayloadRejected, true, "The same key must not be reused for different content.");
  assert.equal(firstPass.wrongRecipientRejected, true, "Only the addressed Commander may accept this handoff.");
  assert.equal(firstPass.terminalDecisionMutationRejected, true, "A completed handoff decision must be immutable.");
  assert.equal(firstPass.acceptedStatus, "completed");
  assert.equal(firstPass.directCompletionRejected, true, "Commander acceptance must be persisted before mission linking.");
  assert.equal(firstPass.acceptedCheckpointStatus, "accepted");
  assert.ok(firstPass.firstDecisionRecordedAtUtc, "The human approval decision timestamp must be persisted.");
  assert.equal(firstPass.repeatedDecisionRecordedAtUtc, firstPass.firstDecisionRecordedAtUtc,
    "Retrying the acceptance checkpoint must preserve its original decision timestamp.");
  assert.equal(firstPass.oneDecisionWon, true,
    "Two concurrent Commander decisions must serialize; exactly one outcome may be recorded.");
  assert.equal(firstPass.expiryWon, true,
    "A concurrent approval attempt must not overwrite a deadline that has already expired.");
  assert.equal(firstPass.expiryRaceStatus, "expired");
  assert.equal(firstPass.duplicateAfterAcceptanceMessageId, firstPass.firstMessageId);
  assert.equal(firstPass.persistedStatus, "completed");
  assert.equal(firstPass.persistedMissionRef, "commander-approved-mission-42");
  assert.equal(firstPass.messageCount, 6, "The legacy, accepted, expired, concurrent-decision and expiry-race rows must remain.");
  assert.equal(firstPass.expiredPendingStatus, "expired", "A due pending handoff must persist an expired terminal status.");
  assert.equal(firstPass.expiredReadStatus, "expired", "A due read handoff must also expire.");
  assert.equal(firstPass.expiredDecisionMutationRejected, true, "An expired handoff cannot later create an accepted mission.");
  assert.equal(firstPass.expiryIsIdempotent, true, "Repeated inbox reads must not rewrite an existing expiry receipt.");
  assert.equal(firstPass.expiredPendingExpiresAt, "2001-01-01T00:00:00.000Z");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: runtimeSource, type: "module" });
  const afterReload = await page.evaluate(async () => {
    const Runtime = globalThis.__darkfinmoCoordinationBusAcceptance.BrowserCoordinationBusCore;
    const core = new Runtime();
    const messages = await core.listMessages("agent-os");
    const message = messages.find((item) => item.entityTaskRef === "entity-task-idempotency-42");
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
      decisionRecordedAtUtc: message?.decisionRecordedAtUtc ?? null,
      raceDecisionStatus: messages.find((item) => item.entityTaskRef === "entity-task-concurrent-decision")?.status ?? null,
      raceDecisionRecordedAtUtc: messages.find((item) => item.entityTaskRef === "entity-task-concurrent-decision")?.decisionRecordedAtUtc ?? null,
      expiryRaceStatus: messages.find((item) => item.entityTaskRef === "entity-task-expiry-race")?.status ?? null,
      expiredStatuses: messages.filter((item) => item.entityTaskRef === "entity-task-expired-pending"
        || item.entityTaskRef === "entity-task-expired-read").map((item) => item.status),
    };
  });

  assert.equal(afterReload.messageCount, 6);
  assert.equal(afterReload.messageId, firstPass.firstMessageId);
  assert.equal(afterReload.status, "completed");
  assert.equal(afterReload.missionRef, "commander-approved-mission-42");
  assert.equal(afterReload.retryMessageId, firstPass.firstMessageId);
  assert.equal(afterReload.retryStatus, "completed");
  assert.equal(afterReload.decisionRecordedAtUtc, firstPass.firstDecisionRecordedAtUtc,
    "The acceptance decision checkpoint must survive the final mission-link update and page reload.");
  assert.deepEqual(afterReload.expiredStatuses, ["expired", "expired"],
    "Pending and read expiry outcomes must survive a full page reload.");
  assert.equal(afterReload.raceDecisionStatus, firstPass.raceDecisionStatus);
  assert.equal(afterReload.raceDecisionRecordedAtUtc, firstPass.raceDecisionRecordedAtUtc,
    "The winning concurrent Commander decision must remain immutable after reload.");
  assert.equal(afterReload.expiryRaceStatus, "expired",
    "The expiry outcome must remain durable after an approval/expiry race and page reload.");
  assert.deepEqual(pageErrors, [], "Coordination idempotency acceptance must not produce browser errors.");
  console.log("PASS: coordination bus schema v1→v2 migration, unique IndexedDB idempotency, Commander approval checkpoint, resumable mission link, pending/read expiry, terminal immutability and reload persistence.");
  console.log(JSON.stringify({ firstPass, afterReload }));
} finally {
  await context.close();
  await browser.close();
}
