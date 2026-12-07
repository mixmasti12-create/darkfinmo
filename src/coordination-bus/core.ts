import {
  COORDINATION_BUS_CHANNEL,
  COORDINATION_BUS_DB_NAME,
  COORDINATION_BUS_SCHEMA_VERSION,
  canAuthorWithdrawKnowledge,
  canRecipientUpdateMessage,
  normalizeActor,
  normalizeKnowledgeDraft,
  normalizeMessageDraft,
} from "./protocol.mjs";
import type {
  CoordinationKnowledgeDraft,
  CoordinationMessageDraft,
} from "./protocol.mjs";

type CoordinationMessage = CoordinationMessageDraft & {
  messageId: string;
  status: "pending" | "read" | "accepted" | "completed" | "rejected" | "expired";
  decisionRecordedAtUtc?: string;
  createdAt: string;
  updatedAt: string;
  idempotencyKey?: string;
};

type CoordinationKnowledge = CoordinationKnowledgeDraft & {
  entryId: string;
  status: "active" | "withdrawn";
  createdAt: string;
  updatedAt: string;
  withdrawnAt: string | null;
};

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Coordination database request failed."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Coordination database transaction was aborted."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Coordination database transaction failed."));
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  const randomId = globalThis.crypto?.randomUUID?.();
  return prefix + "_" + (randomId ?? (Date.now().toString(36) + "_" + Math.random().toString(36).slice(2)));
}

function boundedLimit(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(250, Math.floor(value as number)));
}

export class BrowserCoordinationBusCore {
  private databasePromise: Promise<IDBDatabase> | null = null;

  private database(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise;
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new Error("IndexedDB is unavailable. Coordination is not persistent in this browser."));
    }
    this.databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(COORDINATION_BUS_DB_NAME, COORDINATION_BUS_SCHEMA_VERSION);
      opening.onupgradeneeded = () => {
        const db = opening.result;
        const messages = db.objectStoreNames.contains("messages")
          ? opening.transaction!.objectStore("messages")
          : db.createObjectStore("messages", { keyPath: "messageId" });
        for (const [name, keyPath] of [
          ["senderSystem", "senderSystem"],
          ["recipientSystem", "recipientSystem"],
          ["recipientId", "recipientId"],
          ["status", "status"],
          ["createdAt", "createdAt"],
        ]) {
          if (!messages.indexNames.contains(name)) messages.createIndex(name, keyPath, { unique: false });
        }
        if (!messages.indexNames.contains("idempotencyKey")) {
          messages.createIndex("idempotencyKey", "idempotencyKey", { unique: true });
        }
        const knowledge = db.objectStoreNames.contains("knowledge")
          ? opening.transaction!.objectStore("knowledge")
          : db.createObjectStore("knowledge", { keyPath: "entryId" });
        for (const [name, keyPath] of [
          ["authorSystem", "authorSystem"],
          ["status", "status"],
          ["kind", "kind"],
          ["createdAt", "createdAt"],
        ]) {
          if (!knowledge.indexNames.contains(name)) knowledge.createIndex(name, keyPath, { unique: false });
        }
      };
      opening.onsuccess = () => {
        const db = opening.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      opening.onerror = () => reject(opening.error ?? new Error("Could not open the browser-local coordination database."));
      opening.onblocked = () => reject(new Error("Coordination database upgrade is blocked by another open DarkFinMo tab. Close stale tabs and retry."));
    }).catch((error) => {
      this.databasePromise = null;
      throw error;
    });
    return this.databasePromise;
  }

  private async getAll<T>(storeName: "messages" | "knowledge"): Promise<T[]> {
    const db = await this.database();
    const transaction = db.transaction(storeName, "readonly");
    return requestValue(transaction.objectStore(storeName).getAll()) as Promise<T[]>;
  }

  private async getOne<T>(storeName: "messages" | "knowledge", key: string): Promise<T | null> {
    const db = await this.database();
    const transaction = db.transaction(storeName, "readonly");
    const result = await requestValue(transaction.objectStore(storeName).get(key));
    return (result as T | undefined) ?? null;
  }

  private async findMessageByIdempotencyKey(key: string): Promise<CoordinationMessage | null> {
    const db = await this.database();
    const transaction = db.transaction("messages", "readonly");
    const index = transaction.objectStore("messages").index("idempotencyKey");
    const result = await requestValue(index.get(key));
    return (result as CoordinationMessage | undefined) ?? null;
  }

  private assertSameIdempotentMessage(
    existing: CoordinationMessage,
    draft: CoordinationMessageDraft,
  ): CoordinationMessage {
    const immutableFields: Array<keyof CoordinationMessageDraft> = [
      "senderSystem",
      "senderId",
      "recipientSystem",
      "recipientId",
      "messageType",
      "subject",
      "body",
      "entityTaskRef",
      "expiresAtUtc",
    ];
    const sameDraft = immutableFields.every((field) => existing[field] === draft[field])
      && existing.idempotencyKey === draft.idempotencyKey;
    if (!sameDraft) {
      throw new Error("The idempotency key is already bound to a different coordination message.");
    }
    return existing;
  }

  private async write(
    stores: Array<"messages" | "knowledge">,
    operation: (transaction: IDBTransaction) => void,
    eventType: string,
    recordId: string,
  ): Promise<void> {
    const db = await this.database();
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(stores, "readwrite", { durability: "strict" });
    } catch {
      transaction = db.transaction(stores, "readwrite");
    }
    const done = transactionDone(transaction);
    try {
      operation(transaction);
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }
    await done;
    this.notify(eventType, recordId);
  }

  private notify(type: string, recordId: string): void {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      const channel = new BroadcastChannel(COORDINATION_BUS_CHANNEL);
      channel.postMessage({ schemaVersion: 1, type, recordId, occurredAt: nowIso() });
      channel.close();
    } catch {
      // IndexedDB remains the durable source of truth when live notifications are unavailable.
    }
  }

  async health(): Promise<Record<string, unknown>> {
    await this.database();
    return {
      service: "darkfinmo-coordination-bus",
      mode: "browser_local",
      status: "ok",
      database: COORDINATION_BUS_DB_NAME,
      schemaVersion: COORDINATION_BUS_SCHEMA_VERSION,
      notifications: typeof BroadcastChannel !== "undefined" ? "broadcast_channel" : "manual_refresh",
    };
  }

  async snapshot(): Promise<Record<string, unknown>> {
    const [messages, knowledge] = await Promise.all([
      this.getAll<CoordinationMessage>("messages"),
      this.getAll<CoordinationKnowledge>("knowledge"),
    ]);
    return {
      service: "darkfinmo-coordination-bus",
      messageCount: messages.length,
      pendingForEntityCore: messages.filter((item) => item.recipientSystem === "entity-core" && item.status === "pending").length,
      pendingForAgentOS: messages.filter((item) => item.recipientSystem === "agent-os" && item.status === "pending").length,
      activeKnowledgeCount: knowledge.filter((item) => item.status === "active").length,
      withdrawnKnowledgeCount: knowledge.filter((item) => item.status === "withdrawn").length,
    };
  }

  private async expireDueMessages(): Promise<number> {
    const db = await this.database();
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(["messages"], "readwrite", { durability: "strict" });
    } catch {
      transaction = db.transaction(["messages"], "readwrite");
    }
    const done = transactionDone(transaction);
    const store = transaction.objectStore("messages");
    const request = store.getAll();
    const expiredIds: string[] = [];
    request.onsuccess = () => {
      // Evaluate and write against the same serialized read/write transaction.
      // A delayed expiry sweep can therefore never overwrite a concurrently
      // recorded Commander acceptance or rejection.
      const now = nowIso();
      for (const raw of request.result as CoordinationMessage[]) {
        if ((raw.status !== "pending" && raw.status !== "read")
          || typeof raw.expiresAtUtc !== "string"
          || !Number.isFinite(Date.parse(raw.expiresAtUtc))
          || Date.parse(raw.expiresAtUtc) > Date.parse(now)) continue;
        const expired: CoordinationMessage = {
          ...raw,
          status: "expired",
          decisionRecordedAtUtc: new Date(Date.parse(raw.expiresAtUtc)).toISOString(),
          updatedAt: now,
        };
        store.put(expired);
        expiredIds.push(expired.messageId);
      }
    };
    await done;
    if (expiredIds.length) this.notify("messages-expired", expiredIds[0]);
    return expiredIds.length;
  }

  async listMessages(systemInput: string, limitInput?: number): Promise<CoordinationMessage[]> {
    if (systemInput !== "entity-core" && systemInput !== "agent-os") throw new Error("Message listing must specify Entity Core or Agent OS.");
    await this.expireDueMessages();
    const messages = await this.getAll<CoordinationMessage>("messages");
    return messages
      .filter((item) => item.senderSystem === systemInput || item.recipientSystem === systemInput)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, boundedLimit(limitInput, 100));
  }

  async sendMessage(input: Record<string, unknown>): Promise<CoordinationMessage> {
    await this.expireDueMessages();
    const draft = normalizeMessageDraft(input);
    const idempotencyKey = draft.idempotencyKey;
    if (idempotencyKey) {
      const existing = await this.findMessageByIdempotencyKey(idempotencyKey);
      if (existing) return this.assertSameIdempotentMessage(existing, draft);
    }

    const timestamp = nowIso();
    const message: CoordinationMessage = {
      ...draft,
      messageId: makeId("cbmsg"),
      status: "pending",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    try {
      await this.write(["messages"], (transaction) => {
        transaction.objectStore("messages").add(message);
      }, "message-created", message.messageId);
      return message;
    } catch (error) {
      if (idempotencyKey) {
        // A concurrent tab may have committed the same key after our initial read.
        // The unique IndexedDB index arbitrates the race; return only an identical draft.
        const raced = await this.findMessageByIdempotencyKey(idempotencyKey);
        if (raced) return this.assertSameIdempotentMessage(raced, draft);
      }
      throw error;
    }
  }

  async updateMessageStatus(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const messageId = typeof input.messageId === "string" ? input.messageId.trim() : "";
    const status = input.status;
    if (!messageId) throw new Error("Message ID is required.");
    if (status !== "read" && status !== "accepted" && status !== "completed" && status !== "rejected") {
      throw new Error("Message status must be read, accepted, completed or rejected.");
    }
    const actor = normalizeActor(input.actorSystem, input.actorId);
    const db = await this.database();
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(["messages"], "readwrite", { durability: "strict" });
    } catch {
      transaction = db.transaction(["messages"], "readwrite");
    }
    const done = transactionDone(transaction);
    const store = transaction.objectStore("messages");
    const request = store.get(messageId);
    let result: Record<string, unknown> | null = null;
    let changed = false;
    let deferredError: Error | null = null;
    request.onsuccess = () => {
      try {
        const existing = request.result as CoordinationMessage | undefined;
        if (!existing) throw new Error("Coordination message was not found.");
        if (!canRecipientUpdateMessage(existing, actor.system, actor.id)) {
          throw new Error("Only the addressed recipient may update this message.");
        }
        const now = nowIso();
        const nowMs = Date.parse(now);
        if ((existing.status === "pending" || existing.status === "read")
          && typeof existing.expiresAtUtc === "string"
          && Number.isFinite(Date.parse(existing.expiresAtUtc))
          && Date.parse(existing.expiresAtUtc) <= nowMs) {
          const expired: CoordinationMessage = {
            ...existing,
            status: "expired",
            decisionRecordedAtUtc: new Date(Date.parse(existing.expiresAtUtc)).toISOString(),
            updatedAt: now,
          };
          store.put(expired);
          changed = true;
          result = { messageId, status: "expired", updatedAt: expired.updatedAt };
          deferredError = new Error("The Commander approval window expired. No mission was created.");
          return;
        }
        if (existing.status === "completed" || existing.status === "rejected" || existing.status === "expired") {
          if (status !== existing.status) throw new Error("A terminal coordination message cannot change status.");
          if (status === "completed" && Object.prototype.hasOwnProperty.call(input, "missionRef")
            && input.missionRef !== existing.missionRef) {
            throw new Error("A completed handoff cannot be relinked to a different Finance & News mission.");
          }
          result = { messageId, status: existing.status, updatedAt: existing.updatedAt };
          return;
        }
        if (existing.status === "accepted" && status === "accepted") {
          result = { messageId, status: existing.status, updatedAt: existing.updatedAt };
          return;
        }
        if (existing.status === "accepted" && status !== "completed") {
          throw new Error("An accepted handoff decision can only be completed with its linked mission.");
        }
        const isCommanderFinanceHandoff = existing.senderSystem === "entity-core"
          && existing.senderId === "entity-core"
          && existing.recipientSystem === "agent-os"
          && existing.recipientId === "commander"
          && existing.messageType === "handoff"
          && Boolean(existing.entityTaskRef);
        if (status === "accepted") {
          if (!isCommanderFinanceHandoff || (existing.status !== "pending" && existing.status !== "read")
            || Object.prototype.hasOwnProperty.call(input, "missionRef")) {
            throw new Error("Only the addressed Commander can persist an accepted handoff decision before mission creation.");
          }
        }
        if (status === "completed" && isCommanderFinanceHandoff && existing.status !== "accepted") {
          throw new Error("A Finance & News handoff must persist the Commander acceptance decision before its mission can be linked.");
        }
        const includesMissionRef = Object.prototype.hasOwnProperty.call(input, "missionRef");
        if (status === "completed" && isCommanderFinanceHandoff && !includesMissionRef) {
          throw new Error("An accepted Finance & News handoff requires its linked mission reference before completion.");
        }
        if (includesMissionRef) {
          if (status !== "completed" || !isCommanderFinanceHandoff) {
            throw new Error("Only Commander can link a Finance & News mission to an Entity Core handoff.");
          }
        }
        const missionRef = typeof input.missionRef === "string" ? input.missionRef.trim() : undefined;
        if (includesMissionRef && (!missionRef || missionRef.length > 120)) {
          throw new Error("A linked mission reference must contain 1 to 120 characters.");
        }
        const updatedAt = now;
        const updated: CoordinationMessage = {
          ...existing,
          status,
          ...(missionRef !== undefined ? { missionRef: missionRef || null } : {}),
          ...((status === "accepted" || status === "rejected") && !existing.decisionRecordedAtUtc
            ? { decisionRecordedAtUtc: updatedAt } : {}),
          updatedAt,
        };
        store.put(updated);
        changed = true;
        result = { messageId, status, updatedAt };
      } catch (error) {
        deferredError = error instanceof Error ? error : new Error("Coordination message update was rejected.");
        try { transaction.abort(); } catch { /* The transaction may already be inactive. */ }
      }
    };
    request.onerror = () => {
      deferredError = request.error instanceof Error ? request.error : new Error("Coordination message lookup failed.");
      try { transaction.abort(); } catch { /* The transaction may already be inactive. */ }
    };
    try {
      await done;
    } catch (error) {
      throw deferredError ?? error;
    }
    if (deferredError) throw deferredError;
    if (!result) throw new Error("Coordination message update produced no result.");
    if (changed) this.notify("message-updated", messageId);
    return result;
  }

  async listKnowledge(includeWithdrawn = false, limitInput?: number): Promise<CoordinationKnowledge[]> {
    const entries = await this.getAll<CoordinationKnowledge>("knowledge");
    return entries
      .filter((entry) => includeWithdrawn || entry.status === "active")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, boundedLimit(limitInput, 100));
  }

  async publishKnowledge(input: Record<string, unknown>): Promise<CoordinationKnowledge> {
    const draft = normalizeKnowledgeDraft(input);
    const timestamp = nowIso();
    const entry: CoordinationKnowledge = {
      ...draft,
      entryId: makeId("cbknow"),
      status: "active",
      createdAt: timestamp,
      updatedAt: timestamp,
      withdrawnAt: null,
    };
    await this.write(["knowledge"], (transaction) => {
      transaction.objectStore("knowledge").add(entry);
    }, "knowledge-published", entry.entryId);
    return entry;
  }

  async withdrawKnowledge(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
    if (!entryId) throw new Error("Knowledge entry ID is required.");
    const actor = normalizeActor(input.actorSystem, input.actorId);
    const existing = await this.getOne<CoordinationKnowledge>("knowledge", entryId);
    if (!existing) throw new Error("Shared knowledge entry was not found.");
    if (!canAuthorWithdrawKnowledge(existing, actor.system, actor.id)) {
      throw new Error("Only the publishing identity may withdraw its own active entry.");
    }
    const timestamp = nowIso();
    const updated: CoordinationKnowledge = { ...existing, status: "withdrawn", updatedAt: timestamp, withdrawnAt: timestamp };
    await this.write(["knowledge"], (transaction) => {
      transaction.objectStore("knowledge").put(updated);
    }, "knowledge-withdrawn", entryId);
    return { entryId, status: updated.status, withdrawnAt: updated.withdrawnAt };
  }

  async request(path: string, method: "GET" | "POST" = "GET", body: Record<string, unknown> = {}): Promise<unknown> {
    const url = new URL(path, "https://darkfinmo-coordination.invalid");
    const route = url.pathname;
    const limit = Math.max(1, Math.min(250, Number(url.searchParams.get("limit") ?? 100) || 100));
    if (method === "GET" && route === "/health") return this.health();
    if (method === "GET" && route === "/snapshot") return this.snapshot();
    if (method === "GET" && route === "/messages") {
      const system = url.searchParams.get("system") ?? "";
      return { messages: await this.listMessages(system, limit) };
    }
    if (method === "POST" && route === "/messages") return this.sendMessage(body);
    if (method === "POST" && route === "/messages/status") return this.updateMessageStatus(body);
    if (method === "GET" && route === "/knowledge") {
      return { entries: await this.listKnowledge(url.searchParams.get("includeWithdrawn") === "1", limit) };
    }
    if (method === "POST" && route === "/knowledge") return this.publishKnowledge(body);
    const withdrawMatch = route.match(/^\/knowledge\/([^/]+)\/withdraw$/);
    if (method === "POST" && withdrawMatch) {
      return this.withdrawKnowledge({ ...body, entryId: decodeURIComponent(withdrawMatch[1]) });
    }
    throw new Error("Unknown coordination bus route: " + method + " " + route);
  }
}
