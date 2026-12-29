import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173/").replace(/\\/+$/, "");
const browser = await chromium.launch({ headless: true });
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

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.locator(".entity-chat").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "+ New chat", exact: true }).waitFor({ state: "visible" });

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

  // Model the quota failure that occurs when a new conversation is written
  // while the retention cap is already full. A delete in the same transaction
  // frees a retention slot; a put attempted before that delete is rejected.
  await page.evaluate(() => {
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
        if (this.name === "conversations" && !deletedInTransaction.has(this.transaction)) {
          throw new DOMException("No room for another retained conversation until older history is pruned.", "QuotaExceededError");
        }
        return originalPut.apply(this, args);
      },
    });
  });

  const beforeId = await page.locator(".entity-chat").getAttribute("data-active-conversation-id");
  await page.getByRole("button", { name: "+ New chat", exact: true }).click();
  await page.waitForFunction((previousId) => {
    const shell = document.querySelector(".entity-chat");
    const currentId = shell?.getAttribute("data-active-conversation-id");
    return Boolean(currentId && currentId !== previousId);
  }, beforeId);

  const afterId = await page.locator(".entity-chat").getAttribute("data-active-conversation-id");
  assert.ok(afterId && !seededIds.includes(afterId), "A new conversation must become active only after its durable save succeeds.");

  const saved = await page.evaluate(async (expectedId) => {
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
            newConversation: rows.find((row) => row.conversationId === expectedId) ?? null,
            oldestRetained: rows.find((row) => row.conversationId === "quota-history-000") ?? null,
            retainedSeedCount: rows.filter((row) => row.conversationId.startsWith("quota-history-")).length,
          });
        };
        request.onerror = () => reject(request.error ?? new Error("Could not inspect retained conversation history."));
      });
    } finally {
      db.close();
    }
  }, afterId);

  assert.equal(saved.count, 80, "History retention must remain bounded at 80 conversations.");
  assert.ok(saved.newConversation, "The new conversation must be committed in IndexedDB.");
  assert.equal(saved.oldestRetained, null, "The oldest conversation must be pruned to make room.");
  assert.equal(saved.retainedSeedCount, 79, "Exactly one oldest history row must be removed.");

  assert.deepEqual(pageErrors, [], "Quota-aware history retention must not produce uncaught browser errors.");
  console.log("PASS: Entity Core chat prunes the oldest retained conversation before the new row write in one atomic IndexedDB transaction when the 80-row history limit is full.");
} finally {
  await context.close();
  await browser.close();
}
