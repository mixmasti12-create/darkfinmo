import { createInitialEntityModelUsage, normalizeEntityAgentWorkspaces } from "./autonomous-entity-core";
import type { EntityState } from "./autonomous-entity-core";

const DATABASE_NAME = "darkfinmo-entity-memory";
const DATABASE_VERSION = 1;
const STORE_NAME = "entity-state";
const ENTITY_AGENT_MEMORY_OWNERS = new Set([
  "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
]);
function normalizeAgentMemories(value: unknown): EntityState["agentMemories"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([agentId, records]) => ENTITY_AGENT_MEMORY_OWNERS.has(agentId) && Array.isArray(records))
    .map(([agentId, records]) => [agentId, records.slice(-80)])) as EntityState["agentMemories"];
}
function normalizeAgentCheckpoints(value: unknown): NonNullable<EntityState["agentCheckpoints"]> {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item && typeof item === "object"
    && ENTITY_AGENT_MEMORY_OWNERS.has(item.agentId)
    && typeof item.taskId === "string"
    && typeof item.traceId === "string"
    && typeof item.stepId === "string"
    && ["started", "completed", "failed"].includes(item.phase)
    && Number.isInteger(item.attempt)
    && typeof item.recordedAt === "string"
    && item.state && typeof item.state === "object" && !Array.isArray(item.state)).slice(-480);
}
const PRIMARY_KEY = "primary";
export const ENTITY_STATE_CHANGED_EVENT = "darkfinmo:entity-state-changed";
export interface EntityPersistenceStatus { supported: boolean; backend: "indexeddb" | "memory-only"; message: string }
let memoryFallback: EntityState | null = null;
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is unavailable."));
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open private entity memory."));
    request.onblocked = () => reject(new Error("Private entity memory upgrade is blocked by another open tab."));
  }).catch((error) => { databasePromise = null; throw error; });
  return databasePromise;
}
export function inspectEntityPersistence(): EntityPersistenceStatus {
  return typeof indexedDB === "undefined"
    ? { supported: false, backend: "memory-only", message: "IndexedDB is unavailable; memory will not survive a reload." }
    : { supported: true, backend: "indexeddb", message: "Entity memory is stored locally in this browser profile; it is not uploaded or synced between devices." };
}
export async function loadEntityState(): Promise<EntityState | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(PRIMARY_KEY);
      request.onsuccess = () => {
        const row = request.result as { state?: EntityState } | undefined;
        const state = row?.state;
        if (state?.schemaVersion === 1 && state.entityId === "darkfinmo-autonomous-entity") {
          const hydrated = {
            ...state,
            tasks: Array.isArray(state.tasks) ? state.tasks : [],
            taskTrace: Array.isArray(state.taskTrace) ? state.taskTrace : [],
            agentMemories: normalizeAgentMemories(state.agentMemories),
            agentCheckpoints: normalizeAgentCheckpoints(state.agentCheckpoints),
            agentWorkspaces: normalizeEntityAgentWorkspaces(state.agentWorkspaces),
            modelUsage: { ...createInitialEntityModelUsage(), ...(state.modelUsage ?? {}) },
          };
          memoryFallback = hydrated; resolve(hydrated);
        } else resolve(memoryFallback);
      };
      request.onerror = () => reject(request.error ?? new Error("Could not read entity memory."));
    });
  } catch { return memoryFallback; }
}
export async function saveEntityState(state: EntityState): Promise<EntityPersistenceStatus> {
  const normalized = {
    ...state,
    tasks: Array.isArray(state.tasks) ? state.tasks : [],
    taskTrace: Array.isArray(state.taskTrace) ? state.taskTrace : [],
    agentMemories: normalizeAgentMemories(state.agentMemories),
    agentCheckpoints: normalizeAgentCheckpoints(state.agentCheckpoints),
    agentWorkspaces: normalizeEntityAgentWorkspaces(state.agentWorkspaces),
    modelUsage: { ...createInitialEntityModelUsage(), ...(state.modelUsage ?? {}) },
  };
  memoryFallback = normalized;
  let result: EntityPersistenceStatus;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put({ key: PRIMARY_KEY, state: normalized });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not persist entity memory."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Entity memory transaction was aborted."));
    });
    result = { supported: true, backend: "indexeddb", message: "Entity memory saved locally in this browser profile." };
  } catch {
    result = { supported: false, backend: "memory-only", message: "Persistent local storage is unavailable; memory is temporary until this page is closed." };
  }
  // Chat, the legacy Entity Core console and the task ledger share this same
  // state record. Notify mounted surfaces after a committed or fallback save.
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent<EntityState>(ENTITY_STATE_CHANGED_EVENT, { detail: normalized }));
  }
  return result;
}

export interface EntityTaskExecutionClaimOptions {
  leaseMs?: number;
  now?: () => number;
}

interface StoredEntityTaskExecutionClaim {
  key: string;
  taskId: string;
  traceId: string;
  ownerId: string;
  expiresAt: number;
  updatedAt: number;
}

function normalizeClaimIdentity(value: unknown, field: string, max = 160): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

function entityTaskClaimKey(taskId: string, traceId: string): string {
  return "task-claim:" + encodeURIComponent(taskId) + ":" + encodeURIComponent(traceId);
}

function claimLease(options: EntityTaskExecutionClaimOptions = {}): { now: number; leaseMs: number } {
  const now = options.now?.() ?? Date.now();
  const leaseMs = options.leaseMs ?? 120_000;
  if (!Number.isFinite(now) || now < 0) throw new TypeError("Task claim clock must return a non-negative timestamp.");
  if (!Number.isInteger(leaseMs) || leaseMs < 1_000 || leaseMs > 600_000) {
    throw new RangeError("Task claim lease must be between 1,000 and 600,000 milliseconds.");
  }
  return { now, leaseMs };
}

async function updateEntityTaskClaim(
  taskIdInput: string,
  traceIdInput: string,
  ownerIdInput: string,
  mode: "acquire" | "renew" | "release",
  options: EntityTaskExecutionClaimOptions = {},
): Promise<boolean> {
  const taskId = normalizeClaimIdentity(taskIdInput, "Task ID");
  const traceId = normalizeClaimIdentity(traceIdInput, "Trace ID");
  const ownerId = normalizeClaimIdentity(ownerIdInput, "Claim owner ID");
  const key = entityTaskClaimKey(taskId, traceId);
  const { now, leaseMs } = claimLease(options);
  const db = await openDatabase();

  return new Promise<boolean>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(key);
    let changed = false;

    request.onsuccess = () => {
      const row = request.result as { claim?: StoredEntityTaskExecutionClaim } | undefined;
      const current = row?.claim;
      if (mode === "acquire") {
        const heldByAnotherOwner = current
          && current.expiresAt > now
          && current.ownerId !== ownerId;
        if (!heldByAnotherOwner) {
          const claim: StoredEntityTaskExecutionClaim = {
            key, taskId, traceId, ownerId,
            expiresAt: now + leaseMs,
            updatedAt: now,
          };
          store.put({ key, claim });
          changed = true;
        }
      } else if (mode === "renew") {
        if (current?.ownerId === ownerId && current.expiresAt > now) {
          store.put({
            key,
            claim: { ...current, expiresAt: now + leaseMs, updatedAt: now },
          });
          changed = true;
        }
      } else if (current?.ownerId === ownerId) {
        store.delete(key);
        changed = true;
      }
    };

    request.onerror = () => {
      try { transaction.abort(); } catch { /* Transaction may already be inactive. */ }
    };
    transaction.oncomplete = () => resolve(changed);
    transaction.onerror = () => reject(transaction.error ?? new Error("Entity task claim transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Entity task claim transaction was aborted."));
  });
}

/**
 * Atomically claims one task/trace identity across tabs in this browser profile.
 * This IndexedDB lease is intentionally local; it is not a server/distributed lock.
 */
export function acquireEntityTaskExecutionClaim(
  taskId: string,
  traceId: string,
  ownerId: string,
  options: EntityTaskExecutionClaimOptions = {},
): Promise<boolean> {
  return updateEntityTaskClaim(taskId, traceId, ownerId, "acquire", options);
}

/** Extends a live claim only while it is still owned by the caller. */
export function renewEntityTaskExecutionClaim(
  taskId: string,
  traceId: string,
  ownerId: string,
  options: EntityTaskExecutionClaimOptions = {},
): Promise<boolean> {
  return updateEntityTaskClaim(taskId, traceId, ownerId, "renew", options);
}

/** Releases only the matching owner's claim; stale owners cannot release a newer claim. */
export function releaseEntityTaskExecutionClaim(
  taskId: string,
  traceId: string,
  ownerId: string,
  options: EntityTaskExecutionClaimOptions = {},
): Promise<boolean> {
  return updateEntityTaskClaim(taskId, traceId, ownerId, "release", options);
}

export async function clearEntityState(): Promise<void> {
  memoryFallback = null;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(PRIMARY_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear entity memory."));
    });
  } catch { /* local memory is cleared even when IndexedDB is unavailable */ }
}
