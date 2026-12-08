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
  CoordinationSystem,
} from "./protocol.mjs";

type CoordinationMessage = CoordinationMessageDraft & {
  messageId: string;
  status: "pending" | "read" | "completed" | "rejected" | "expired";
  createdAt: string;
  updatedAt: string;
  idempotencyKey?: string;
  expiresAt?: string | null;
};

type DispatchOutcomeReceipt = {
  receiptId: string;
  sourceMessageId: string;
  sourceRuntime: "entity-core";
  sourceTaskRef: { runtime: "entity-core"; kind: "task"; id: string };
  sourceMessageRef: { runtime: "entity-core"; kind: "message"; id: string };
  targetRuntime: "browser-agent-os" | "node-agent-os";
  targetRecipientId: "commander";
  outcome: "accepted" | "rejected" | "expired";
  targetMissionRef: { runtime: "browser-agent-os" | "node-agent-os"; kind: "mission"; id: string } | null;
  decidedAt: string;
  expiresAt: string | null;
};

type CoordinationKnowledge = CoordinationKnowledgeDraft & {
  entryId: string;
  status: "active" | "withdrawn";
  createdAt: string;
  updatedAt: string;
  withdrawnAt: string | null;
};

type DispatchTargetRuntime = "browser-agent-os" | "node-agent-os";

function dispatchTargetRuntime(recipientSystem: CoordinationSystem): DispatchTargetRuntime | null {
  if (recipientSystem === "agent-os") return "browser-agent-os";
  if (recipientSystem === "node-agent-os") return "node-agent-os";
  return null;
}

function isEntityCoreCommanderHandoff(message: Pick<CoordinationMessageDraft,
  "senderSystem" | "senderId" | "recipientSystem" | "recipientId" | "messageType" | "entityTaskRef"
>): boolean {
  return message.senderSystem === "entity-core"
    && message.senderId === "entity-core"
    && dispatchTargetRuntime(message.recipientSystem) !== null
    && message.recipientId === "commander"
    && message.messageType === "handoff"
    && typeof message.entityTaskRef === "string"
    && Boolean(message.entityTaskRef.trim());
}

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
        const receipts = db.objectStoreNames.contains("dispatchReceipts")
          ? opening.transaction!.objectStore("dispatchReceipts")
          : db.createObjectStore("dispatchReceipts", { keyPath: "receiptId" });
        for (const [name, keyPath] of [
          ["sourceMessageId", "sourceMessageId"],
          ["outcome", "outcome"],
          ["decidedAt", "decidedAt"],
        ]) {
          if (!receipts.indexNames.contains(name)) {
            receipts.createIndex(name, keyPath, { unique: name === "sourceMessageId" });
          }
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

  private async getAll<T>(storeName: "messages" | "knowledge" | "dispatchReceipts"): Promise<T[]> {
    const db = await this.database();
    const transaction = db.transaction(storeName, "readonly");
    return requestValue(transaction.objectStore(storeName).getAll()) as Promise<T[]>;
  }

  private async getOne<T>(storeName: "messages" | "knowledge" | "dispatchReceipts", key: string): Promise<T | null> {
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
    ];
    const sameDraft = immutableFields.every((field) => existing[field] === draft[field])
      && existing.idempotencyKey === draft.idempotencyKey;
    if (!sameDraft) {
      throw new Error("The idempotency key is already bound to a different coordination message.");
    }
    return existing;
  }

  private async write(
    stores: Array<"messages" | "knowledge" | "dispatchReceipts">,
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
    const [messages, knowledge, dispatchReceipts] = await Promise.all([
      this.getAll<CoordinationMessage>("messages"),
      this.getAll<CoordinationKnowledge>("knowledge"),
      this.getAll<DispatchOutcomeReceipt>("dispatchReceipts"),
    ]);
    return {
      service: "darkfinmo-coordination-bus",
      messageCount: messages.length,
      dispatchReceiptCount: dispatchReceipts.length,
      pendingForEntityCore: messages.filter((item) => item.recipientSystem === "entity-core" && item.status === "pending").length,
      pendingForAgentOS: messages.filter((item) => item.recipientSystem === "agent-os" && item.status === "pending").length,
      pendingForNodeAgentOS: messages.filter((item) => item.recipientSystem === "node-agent-os" && item.status === "pending").length,
      activeKnowledgeCount: knowledge.filter((item) => item.status === "active").length,
      withdrawnKnowledgeCount: knowledge.filter((item) => item.status === "withdrawn").length,
    };
  }

  async listMessages(systemInput: string, limitInput?: number): Promise<CoordinationMessage[]> {
    if (systemInput !== "entity-core" && systemInput !== "agent-os" && systemInput !== "node-agent-os") {
      throw new Error("Message listing must specify Entity Core, Browser Agent OS or Node Agent OS.");
    }
    const messages = await this.getAll<CoordinationMessage>("messages");
    return messages
      .filter((item) => item.senderSystem === systemInput || item.recipientSystem === systemInput)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, boundedLimit(limitInput, 100));
  }

  async sendMessage(input: Record<string, unknown>): Promise<CoordinationMessage> {
    const draft = normalizeMessageDraft(input);
    const idempotencyKey = draft.idempotencyKey;
    if (idempotencyKey) {
      const existing = await this.findMessageByIdempotencyKey(idempotencyKey);
      if (existing) return this.assertSameIdempotentMessage(existing, draft);
    }

    const timestamp = nowIso();
    const isCommanderHandoff = isEntityCoreCommanderHandoff(draft);
    const message: CoordinationMessage = {
      ...draft,
      messageId: makeId("cbmsg"),
      status: "pending",
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(isCommanderHandoff
        ? { expiresAt: new Date(Date.parse(timestamp) + 7 * 24 * 60 * 60 * 1000).toISOString() }
        : {}),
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
    if (status !== "read" && status !== "completed" && status !== "rejected" && status !== "expired") {
      throw new Error("Message status must be read, completed, rejected or expired.");
    }
    const actor = normalizeActor(input.actorSystem, input.actorId);
    const existing = await this.getOne<CoordinationMessage>("messages", messageId);
    if (!existing) throw new Error("Coordination message was not found.");
    if (!canRecipientUpdateMessage(existing, actor.system, actor.id)) {
      throw new Error("Only the addressed recipient may update this message.");
    }
    const dispatchTarget = dispatchTargetRuntime(existing.recipientSystem);
    const isDispatchHandoff = isEntityCoreCommanderHandoff(existing) && dispatchTarget !== null;
    const terminalStatuses = new Set(["completed", "rejected", "expired"]);
    if (status === "expired" && !isDispatchHandoff) {
      throw new Error("Only an Entity Core-to-Commander finance handoff can receive a dispatch expiry outcome.");
    }
    if (terminalStatuses.has(existing.status) && status !== existing.status) {
      throw new Error("A terminal coordination message cannot change status.");
    }
    const includesMissionRef = Object.prototype.hasOwnProperty.call(input, "missionRef");
    if (includesMissionRef) {
      if (status !== "completed" || !isDispatchHandoff) {
        throw new Error("Only Commander can link a Finance & News mission to an Entity Core handoff.");
      }
    }
    const suppliedMissionRef = typeof input.missionRef === "string" ? input.missionRef.trim() : undefined;
    if (includesMissionRef && (!suppliedMissionRef || suppliedMissionRef.length > 120)) {
      throw new Error("A linked mission reference must contain 1 to 120 characters.");
    }
    if (existing.status === "completed" && suppliedMissionRef !== undefined && existing.missionRef !== suppliedMissionRef) {
      throw new Error("A completed handoff cannot be relinked to a different Finance & News mission.");
    }
    if (isDispatchHandoff && status === "completed" && !(suppliedMissionRef || existing.missionRef)) {
      throw new Error("Accepting an Entity Core handoff requires its committed target Finance mission reference.");
    }
    if (isDispatchHandoff && (status === "rejected" || status === "expired")
      && (existing.missionRef || suppliedMissionRef)) {
      throw new Error("A handoff with a committed target mission cannot be rejected or expired.");
    }
    if (isDispatchHandoff && status === "expired") {
      const expiry = typeof existing.expiresAt === "string" ? Date.parse(existing.expiresAt) : NaN;
      if (!Number.isFinite(expiry) || Date.now() < expiry) {
        throw new Error("An Entity Core handoff can be marked expired only after its recorded expiry time.");
      }
    }

    const previousReceipt = isDispatchHandoff && terminalStatuses.has(status)
      ? await this.getOne<DispatchOutcomeReceipt>("dispatchReceipts", "dispatch_receipt_" + messageId)
      : null;
    const receiptOutcome = status === "completed" ? "accepted" : status;
    const missionRef = suppliedMissionRef ?? existing.missionRef ?? null;
    if (previousReceipt) {
      if (previousReceipt.outcome !== receiptOutcome
        || (previousReceipt.targetMissionRef?.id ?? null) !== missionRef) {
        throw new Error("The source handoff already has a different terminal dispatch receipt.");
      }
      return {
        messageId,
        status,
        updatedAt: existing.updatedAt,
        dispatchReceipt: previousReceipt,
      };
    }

    const updated: CoordinationMessage = {
      ...existing,
      status,
      ...(suppliedMissionRef !== undefined ? { missionRef: suppliedMissionRef } : {}),
      updatedAt: nowIso(),
    };
    const receipt: DispatchOutcomeReceipt | null = isDispatchHandoff && terminalStatuses.has(status)
      ? {
          receiptId: "dispatch_receipt_" + messageId,
          sourceMessageId: messageId,
          sourceRuntime: "entity-core",
          sourceTaskRef: { runtime: "entity-core", kind: "task", id: existing.entityTaskRef as string },
          sourceMessageRef: { runtime: "entity-core", kind: "message", id: messageId },
          targetRuntime: dispatchTarget!,
          targetRecipientId: "commander",
          outcome: receiptOutcome as "accepted" | "rejected" | "expired",
          targetMissionRef: receiptOutcome === "accepted" && missionRef
            ? { runtime: dispatchTarget!, kind: "mission", id: missionRef }
            : null,
          decidedAt: updated.updatedAt,
          expiresAt: typeof existing.expiresAt === "string" ? existing.expiresAt : null,
        }
      : null;

    try {
      await this.write(
        receipt ? ["messages", "dispatchReceipts"] : ["messages"],
        (transaction) => {
          transaction.objectStore("messages").put(updated);
          if (receipt) transaction.objectStore("dispatchReceipts").add(receipt);
        },
        receipt ? "dispatch-outcome-recorded" : "message-updated",
        receipt?.receiptId ?? messageId,
      );
    } catch (error) {
      if (receipt) {
        const [latestMessage, committedReceipt] = await Promise.all([
          this.getOne<CoordinationMessage>("messages", messageId),
          this.getOne<DispatchOutcomeReceipt>("dispatchReceipts", receipt.receiptId),
        ]);
        if (latestMessage?.status === status && committedReceipt
          && committedReceipt.outcome === receipt.outcome
          && (committedReceipt.targetMissionRef?.id ?? null) === missionRef) {
          return { messageId, status, updatedAt: latestMessage.updatedAt, dispatchReceipt: committedReceipt };
        }
      }
      throw error;
    }
    return {
      messageId,
      status,
      updatedAt: updated.updatedAt,
      ...(receipt ? { dispatchReceipt: receipt } : {}),
    };
  }

  async getDispatchReceipt(receiptIdInput: string): Promise<DispatchOutcomeReceipt | null> {
    const receiptId = typeof receiptIdInput === "string" ? receiptIdInput.trim() : "";
    if (!receiptId || receiptId.length > 180) throw new Error("A valid dispatch receipt ID is required.");
    return this.getOne<DispatchOutcomeReceipt>("dispatchReceipts", receiptId);
  }

  async listDispatchReceipts(limitInput?: number): Promise<DispatchOutcomeReceipt[]> {
    const receipts = await this.getAll<DispatchOutcomeReceipt>("dispatchReceipts");
    return receipts
      .sort((left, right) => right.decidedAt.localeCompare(left.decidedAt))
      .slice(0, boundedLimit(limitInput, 100));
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
    if (method === "GET" && route === "/dispatch-receipts") {
      return { receipts: await this.listDispatchReceipts(limit) };
    }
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
