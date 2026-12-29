import type { EntityTaskStatus } from "./autonomous-entity-core";

export type EntityChatRole = "user" | "assistant";
export interface EntityChatSource {
  title: string;
  url: string;
  snippet: string;
  publishedAt: string | null;
  retrievedAt: string;
  pageTitle?: string | null;
  pagePublishedAt?: string | null;
  pageRetrievedAt?: string | null;
  pageFinalUrl?: string | null;
  pageFinalUrlStatus?: "reported_unverified" | "not_reported" | "invalid";
  pageCanonicalUrl?: string | null;
  pageCanonicalUrlStatus?: "declared_unverified" | "not_reported" | "declared_unusable" | "invalid";
  pageExcerpt?: string | null;
  pageExcerptSha256?: string | null;
  /** Reference-only issuer hint from instrument resolution; Risk still requires an exact alias in the captured page. */
  entityContextHint?: string | null;
  pageStatus?: "retrieved-unverified" | "search-snippet-only" | null;
}
export interface EntityChatAttachment {
  fileName: string;
  kind: "text" | "markdown" | "csv" | "jsonl" | "source-code" | "word" | "spreadsheet" | "pdf";
  fileSize: number;
  preview: string;
  chunks: Array<{ title: string; content: string }>;
  warnings: string[];
}
export interface EntityChatMessage {
  messageId: string;
  role: EntityChatRole;
  content: string;
  createdAt: string;
  taskId?: string;
  taskStatus?: EntityTaskStatus;
  attachments?: Array<Pick<EntityChatAttachment, "fileName" | "kind" | "fileSize" | "preview" | "warnings">>;
  sources?: EntityChatSource[];
  needs?: string[];
  modelId?: string | null;
  usage?: { promptTokens: number | null; generatedTokens: number | null; inferenceTimeMs: number | null } | null;
  status?: "complete" | "running" | "failed" | "needs-input" | "waiting-for-approval";
}
export interface EntityChatConversation {
  conversationId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: EntityChatMessage[];
}

const DATABASE_NAME = "darkfinmo-conversations";
const DATABASE_VERSION = 1;
const STORE_NAME = "conversations";
const MAX_CONVERSATIONS = 80;
const MAX_MESSAGES_PER_CONVERSATION = 200;
const MAX_MESSAGE_CHARS = 16_000;

function makeId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return prefix + "_" + (uuid ?? [Date.now().toString(36), Math.random().toString(36).slice(2)].join("_"));
}
function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is unavailable in this browser."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "conversationId" });
        store.createIndex("updatedAt", "updatedAt");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local conversation history."));
    request.onblocked = () => reject(new Error("Conversation history is busy in another browser tab. Close the other tab and retry."));
  });
}
function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Conversation storage failed."));
    tx.onabort = () => reject(tx.error ?? new Error("Conversation storage was aborted."));
  });
}
function normalizeConversation(value: EntityChatConversation): EntityChatConversation {
  if (!value || typeof value !== "object" || typeof value.conversationId !== "string" || !value.conversationId) {
    throw new Error("Conversation identity is invalid.");
  }
  if (!Array.isArray(value.messages) || value.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
    throw new Error("A conversation can contain at most " + MAX_MESSAGES_PER_CONVERSATION + " messages.");
  }
  const messages = value.messages.map((message) => {
    if (!message || (message.role !== "user" && message.role !== "assistant")) throw new Error("Conversation message role is invalid.");
    if (typeof message.content !== "string" || message.content.length > MAX_MESSAGE_CHARS) throw new Error("Conversation message exceeds the local storage limit.");
    return message;
  });
  return {
    ...value,
    title: String(value.title || "New chat").slice(0, 100),
    messages,
    updatedAt: new Date().toISOString(),
  };
}
export function createEntityChatConversation(): EntityChatConversation {
  const now = new Date().toISOString();
  return { conversationId: makeId("chat"), title: "New chat", createdAt: now, updatedAt: now, messages: [] };
}
export function createEntityChatMessage(input: Omit<EntityChatMessage, "messageId" | "createdAt">): EntityChatMessage {
  return {
    ...input,
    messageId: makeId("msg"),
    createdAt: new Date().toISOString(),
  };
}
/**
 * Upsert a completed assistant result by task identity.
 *
 * A resumed publisher may run again after the report was persisted but before
 * the task ledger received its terminal checkpoint. Replacing the prior
 * assistant result prevents duplicate answers in the originating transcript.
 */
export function upsertEntityChatTaskResult(
  conversation: EntityChatConversation,
  message: EntityChatMessage,
): EntityChatConversation {
  if (message.role !== "assistant" || typeof message.taskId !== "string" || !message.taskId.trim()) {
    throw new TypeError("A task result must be an assistant message with a task identity.");
  }
  const messages = [...conversation.messages];
  let existingIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const existing = messages[index];
    if (existing.role === "assistant" && existing.taskId === message.taskId) {
      existingIndex = index;
      break;
    }
  }
  if (existingIndex >= 0) {
    const [existing] = messages.splice(existingIndex, 1);
    messages.push({
      ...message,
      messageId: existing.messageId,
    });
  } else {
    messages.push(message);
  }
  return {
    ...conversation,
    messages: messages.slice(-MAX_MESSAGES_PER_CONVERSATION),
  };
}

/**
 * Persist a task-bound assistant result before adopting it as the current
 * working transcript. A failed write leaves the caller's conversation
 * snapshot unchanged so failure handling cannot accidentally persist an
 * unsaved success message alongside its failure notice.
 */
export async function persistEntityChatTaskResult(
  conversation: EntityChatConversation,
  message: EntityChatMessage,
  save: (next: EntityChatConversation) => Promise<boolean>,
): Promise<EntityChatConversation> {
  if (typeof save !== "function") {
    throw new TypeError("A task-result persistence callback is required.");
  }
  const next = upsertEntityChatTaskResult(conversation, message);
  const saved = await save(next);
  if (saved !== true) {
    throw new Error("Task result was not confirmed in local conversation history.");
  }
  return next;
}

export async function saveEntityChatConversation(value: EntityChatConversation): Promise<void> {
  const conversation = normalizeConversation(value);
  const db = await openDatabase();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const done = transactionDone(tx);
  const store = tx.objectStore(STORE_NAME);
  const existingRequest = store.getAll();
  let preparationError: unknown;
  existingRequest.onsuccess = () => {
    try {
      const rows = Array.isArray(existingRequest.result)
        ? existingRequest.result as EntityChatConversation[] : [];
      const isUpdate = rows.some((item) => item.conversationId === conversation.conversationId);
      const excess = Math.max(0, rows.length + (isUpdate ? 0 : 1) - MAX_CONVERSATIONS);
      if (excess > 0) {
        // Free bounded history capacity in this same transaction before the
        // new row is written. If the put still fails, IndexedDB rolls the
        // deletions back atomically instead of losing an older conversation.
        const remove = rows
          .filter((item) => item.conversationId !== conversation.conversationId)
          .sort((a, b) => String(a.updatedAt ?? "").localeCompare(String(b.updatedAt ?? ""))
            || String(a.conversationId).localeCompare(String(b.conversationId)))
          .slice(0, excess);
        for (const item of remove) store.delete(item.conversationId);
      }
      store.put(conversation);
    } catch (error) {
      preparationError = error;
      try { tx.abort(); } catch { /* Preserve the original persistence failure. */ }
    }
  };
  try {
    await done;
  } catch (error) {
    if (preparationError instanceof Error) throw preparationError;
    throw error;
  }
}
export async function listEntityChatConversations(): Promise<EntityChatConversation[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_NAME, "readonly");
  const done = transactionDone(tx);
  const request = tx.objectStore(STORE_NAME).getAll();
  const rows = await new Promise<EntityChatConversation[]>((resolve, reject) => {
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result as EntityChatConversation[] : []);
    request.onerror = () => reject(request.error ?? new Error("Could not list conversation history."));
  });
  await done;
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export async function loadEntityChatConversation(conversationId: string): Promise<EntityChatConversation | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_NAME, "readonly");
  const done = transactionDone(tx);
  const request = tx.objectStore(STORE_NAME).get(conversationId);
  const row = await new Promise<EntityChatConversation | null>((resolve, reject) => {
    request.onsuccess = () => resolve((request.result as EntityChatConversation | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not open this conversation."));
  });
  await done;
  return row;
}
export async function deleteEntityChatConversation(conversationId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const done = transactionDone(tx);
  tx.objectStore(STORE_NAME).delete(conversationId);
  await done;
}
export const ENTITY_CHAT_STORAGE_POLICY = Object.freeze({
  backend: "indexeddb",
  rawFilesStored: false,
  scope: "this-browser-profile",
  crossDeviceSync: false,
  maxConversations: MAX_CONVERSATIONS,
  maxMessagesPerConversation: MAX_MESSAGES_PER_CONVERSATION,
});
