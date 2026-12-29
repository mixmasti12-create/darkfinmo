import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\/+$/, "");
const browser = await chromium.launch({ headless: true });

async function prepareFullHistoryContext({ failAfterPrune = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "+ New chat", exact: true }).waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const shell = document.querySelector(".entity-chat");
    const composer = document.querySelector('textarea[aria-label="Message Entity Core"]');
    return Boolean(shell?.getAttribute("data-active-conversation-id")
      && composer instanceof HTMLTextAreaElement && !composer.disabled);
  }, undefined, { timeout: 30_000 });

  const seededIds = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-conversations", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Could not open local conversation history."));
    });
    const ids = Array.from({ length: 80 }, (_, index) => "quota-history-" + String(index).padStart(3, "0"));
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(["conversations"], "readwrite");
      const store = transaction.objectStore("conversations");
      store.clear();
      for (let index = 0; index < ids.length; index += 1) {
        const timestamp = new Date(Date.UTC(2025, 0, 1, 0, index)).toISOString();
        store.put({
          conversationId: ids[index],
          title: "Seeded history " + String(index).padStart(3, "0"),
          createdAt: timestamp,
          updatedAt: timestamp,
          messages: [],
        });
      }
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not seed bounded chat history."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Chat history seed was aborted."));
    });
    db.close();
    return ids;
  });

  // Model a full retention store: a put is rejected until the same transaction
  // has queued an old-row deletion. The second scenario rejects even after that
  // deletion to verify IndexedDB's transaction rollback preserves prior history.
  await page.evaluate((rejectAfterPrune) => {
    const deletedInTransaction = new WeakSet();
    const originalDelete = IDBObjectStore.prototype.delete;
    const originalPut = IDBObjectStore.prototype.put;
    Object.defineProperty(IDBObjectStore.prototype, "delete", {
      configurable: true,
      writable: true,
      value: function (...args) {
        if (this.name === "conversations") deletedInTransaction.add(this.transaction);
        return originalDelete.apply(this, args);
      },
    });
    Object.defineProperty(IDBObjectStore.prototype, "put", {
      configurable: true,
      writable: true,
      value: function (...args) {
        if (this.name === "conversations"
          && (!deletedInTransaction.has(this.transaction) || rejectAfterPrune)) {
          throw new DOMException("No room for another retained conversation until the quota write succeeds.", "QuotaExceededError");
        }
        return originalPut.apply(this, args);
      },
    });
  }, failAfterPrune);

  return { context, page, seededIds, pageErrors };
}

async function inspectHistory(page, expectedId) {
  return page.evaluate(async (conversationId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("darkfinmo-conversations", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Could not reopen local conversation history."));
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(["conversations"], "readonly");
        const request = transaction.objectStore("conversations").getAll();
        request.onsuccess = () => {
          const rows = Array.isArray(request.result) ? request.result : [];
          resolve({
            count: rows.length,
            targetConversation: rows.find((row) => row.conversationId === conversationId) ?? null,
            oldestRetained: rows.find((row) => row.conversationId === "quota-history-000") ?? null,
            retainedSeedCount: rows.filter((row) => row.conversationId.startsWith("quota-history-")).length,
          });
        };
        request.onerror = () => reject(request.error ?? new Error("Could not inspect retained conversation history."));
      });
    } finally {
      db.close();
    }
  }, expectedId);
}

try {
  // Success path: make room first, then persist and expose the new conversation.
  const success = await prepareFullHistoryContext();
  try {
    const beforeId = await success.page.locator(".entity-chat").getAttribute("data-active-conversation-id");
    await success.page.getByRole("button", { name: "+ New chat", exact: true }).click();
    await success.page.waitForFunction((previousId) => {
      const shell = document.querySelector(".entity-chat");
      const currentId = shell?.getAttribute("data-active-conversation-id");
      return Boolean(currentId && currentId !== previousId);
    }, beforeId);

    const afterId = await success.page.locator(".entity-chat").getAttribute("data-active-conversation-id");
    assert.ok(afterId && !success.seededIds.includes(afterId),
      "A new conversation must become active only after its durable save succeeds.");
    const saved = await inspectHistory(success.page, afterId);
    assert.equal(saved.count, 80, "History retention must remain bounded at 80 conversations.");
    assert.ok(saved.targetConversation, "The new conversation must be committed in IndexedDB.");
    assert.equal(saved.oldestRetained, null, "The oldest conversation must be pruned to make room.");
    assert.equal(saved.retainedSeedCount, 79, "Exactly one oldest history row must be removed.");
    assert.deepEqual(success.pageErrors, [], "Quota-aware history retention must not produce uncaught browser errors.");
  } finally {
    await success.context.close();
  }

  // Rollback path: if the new put still fails after the prune was queued, the
  // transaction must abort as a unit and retain all 80 original conversations.
  const rollback = await prepareFullHistoryContext({ failAfterPrune: true });
  try {
    const beforeId = await rollback.page.locator(".entity-chat").getAttribute("data-active-conversation-id");
    await rollback.page.getByRole("button", { name: "+ New chat", exact: true }).click();
    await rollback.page.getByText(/Local history could not be saved:/i).waitFor({ state: "visible" });
    const afterId = await rollback.page.locator(".entity-chat").getAttribute("data-active-conversation-id");
    assert.equal(afterId, beforeId, "A failed save must not expose an uncommitted new conversation.");
    const preserved = await inspectHistory(rollback.page, afterId);
    assert.equal(preserved.count, 80, "A failed new-row write must leave the original history count unchanged.");
    assert.equal(preserved.oldestRetained?.conversationId, "quota-history-000",
      "IndexedDB must roll the queued prune back when the new put fails.");
    assert.equal(preserved.retainedSeedCount, 80, "All original conversations must survive the aborted transaction.");
    assert.equal(preserved.targetConversation, null,
      "The previous active conversation was deliberately removed before seeding and must not be fabricated.");
    assert.deepEqual(rollback.pageErrors, [], "A quota-aborted retention transaction must be handled without uncaught browser errors.");
  } finally {
    await rollback.context.close();
  }

  console.log("PASS: Entity Core chat prunes the oldest retained conversation before the new row write; a subsequent quota failure aborts atomically and restores the prior history.");
} finally {
  await browser.close();
}
