import { createInitialEntityAgentOperationalState, createInitialEntityModelUsage, normalizeEntityAgentWorkspaces, setEntityAgentOperationalStatus } from "./autonomous-entity-core";
import { hashTaskBenchmarkArtifact, reviewTaskBenchmarkReceipt } from "../agent-os/task-benchmark-receipt-contract.mjs";
import type { EntityAgentOperationalState, EntityAgentOperationalStatus, EntityCoreAgentId, EntityCoreExecutionVerification, EntityCoreToolInvocation, EntityModelInvocationRecord, EntityState } from "./autonomous-entity-core";

const DATABASE_NAME = "darkfinmo-entity-memory";
const DATABASE_VERSION = 4;
const STORE_NAME = "entity-state";
const MODEL_INVOCATION_STORE = "model-invocations";
const MODEL_BENCHMARK_STORE = "model-benchmarks";
const TASK_BENCHMARK_RECEIPT_STORE = "task-benchmark-receipts";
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
function normalizeEntityAgentOperationalState(value: unknown): EntityAgentOperationalState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const rawStatuses = record.statuses;
  if (record.schemaVersion !== 1 || !rawStatuses
    || typeof rawStatuses !== "object" || Array.isArray(rawStatuses)) return null;

  const initial = createInitialEntityAgentOperationalState();
  const expectedAgentIds = Object.keys(initial.statuses) as EntityCoreAgentId[];
  const statusEntries = Object.entries(rawStatuses);
  if (statusEntries.length !== expectedAgentIds.length
    || expectedAgentIds.some((agentId) => {
      const status = (rawStatuses as Record<string, unknown>)[agentId];
      return status !== "active" && status !== "paused";
    })
    || statusEntries.some(([agentId]) => !ENTITY_AGENT_MEMORY_OWNERS.has(agentId))) {
    return null;
  }
  const statuses = Object.fromEntries(expectedAgentIds.map((agentId) => [
    agentId,
    (rawStatuses as Record<string, EntityAgentOperationalStatus>)[agentId],
  ])) as EntityAgentOperationalState["statuses"];

  const rawEvents = record.events;
  if (!Array.isArray(rawEvents) || rawEvents.length > 400) return null;
  const events: EntityAgentOperationalState["events"] = [];
  for (const raw of rawEvents) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.eventId !== "string" || !item.eventId.trim()
      || typeof item.agentId !== "string" || !ENTITY_AGENT_MEMORY_OWNERS.has(item.agentId)
      || (item.previousStatus !== "active" && item.previousStatus !== "paused")
      || (item.status !== "active" && item.status !== "paused")
      || item.previousStatus === item.status
      || typeof item.occurredAt !== "string"
      || !Number.isFinite(Date.parse(item.occurredAt))
      || item.source !== "entity-core-web") {
      return null;
    }
    events.push({
      eventId: item.eventId,
      agentId: item.agentId as EntityCoreAgentId,
      previousStatus: item.previousStatus,
      status: item.status,
      occurredAt: new Date(item.occurredAt).toISOString(),
      source: "entity-core-web",
    });
  }
  const updatedAt = record.updatedAt === null
    ? null
    : typeof record.updatedAt === "string" && Number.isFinite(Date.parse(record.updatedAt))
      ? new Date(record.updatedAt).toISOString()
      : undefined;
  if (updatedAt === undefined) return null;
  if ((events.length === 0) !== (updatedAt === null)) return null;
  return { schemaVersion: 1, statuses, events, updatedAt };
}
export const ENTITY_STATE_CHANGED_EVENT = "darkfinmo:entity-state-changed";
export const ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT = "darkfinmo:entity-agent-operational-state-changed";
const AGENT_OPERATIONAL_STATE_KEY = "agent-operational-state";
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
      const invocations = db.objectStoreNames.contains(MODEL_INVOCATION_STORE)
        ? request.transaction!.objectStore(MODEL_INVOCATION_STORE)
        : db.createObjectStore(MODEL_INVOCATION_STORE, { keyPath: "invocationId" });
      if (!invocations.indexNames.contains("agentId")) invocations.createIndex("agentId", "agentId");
      if (!invocations.indexNames.contains("taskId")) invocations.createIndex("taskId", "taskId");
      if (!invocations.indexNames.contains("recordedAt")) invocations.createIndex("recordedAt", "recordedAt");
      const benchmarks = db.objectStoreNames.contains(MODEL_BENCHMARK_STORE)
        ? request.transaction!.objectStore(MODEL_BENCHMARK_STORE)
        : db.createObjectStore(MODEL_BENCHMARK_STORE, { keyPath: "benchmarkId" });
      if (!benchmarks.indexNames.contains("modelName")) benchmarks.createIndex("modelName", "modelName");
      if (!benchmarks.indexNames.contains("agentId")) benchmarks.createIndex("agentId", "agentId");
      if (!benchmarks.indexNames.contains("createdAt")) benchmarks.createIndex("createdAt", "createdAt");
      const taskReceipts = db.objectStoreNames.contains(TASK_BENCHMARK_RECEIPT_STORE)
        ? request.transaction!.objectStore(TASK_BENCHMARK_RECEIPT_STORE)
        : db.createObjectStore(TASK_BENCHMARK_RECEIPT_STORE, { keyPath: "receiptId" });
      if (!taskReceipts.indexNames.contains("agentId")) taskReceipts.createIndex("agentId", "agentId");
      if (!taskReceipts.indexNames.contains("accountId")) taskReceipts.createIndex("accountId", "accountId");
      if (!taskReceipts.indexNames.contains("modelName")) taskReceipts.createIndex("modelName", "modelName");
      if (!taskReceipts.indexNames.contains("recordedAt")) taskReceipts.createIndex("recordedAt", "recordedAt");
      if (!taskReceipts.indexNames.contains("taskProfileId")) taskReceipts.createIndex("taskProfileId", "taskProfileId");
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
/**
 * Read the separate employee-control record. A missing record means all six
 * Entity Core roles are active; an invalid existing record fails closed.
 */
export async function loadEntityAgentOperationalState(): Promise<EntityAgentOperationalState> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly")
      .objectStore(STORE_NAME).get(AGENT_OPERATIONAL_STATE_KEY);
    request.onsuccess = () => {
      const row = request.result as { state?: unknown } | undefined;
      if (!row) {
        resolve(createInitialEntityAgentOperationalState());
        return;
      }
      const normalized = normalizeEntityAgentOperationalState(row.state);
      if (!normalized) {
        reject(new Error("Stored Entity Core employee-control state is invalid; role execution is blocked."));
        return;
      }
      resolve(normalized);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read Entity Core employee-control state."));
  });
}

/**
 * Atomically changes one role in a dedicated IndexedDB record, independent of
 * task history, private memories and workspace snapshots. Other Entity Core
 * task writes therefore cannot overwrite a pause/resume decision.
 */
export async function updateEntityAgentOperationalStatus(
  agentId: EntityCoreAgentId,
  status: EntityAgentOperationalStatus,
  now = new Date(),
): Promise<EntityPersistenceStatus> {
  try {
    const db = await openDatabase();
    let nextState: EntityAgentOperationalState | null = null;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(AGENT_OPERATIONAL_STATE_KEY);
      request.onsuccess = () => {
        try {
          const row = request.result as { state?: unknown } | undefined;
          const current = row
            ? normalizeEntityAgentOperationalState(row.state)
            : createInitialEntityAgentOperationalState();
          if (!current) {
            throw new Error("Stored Entity Core employee-control state is invalid; role execution is blocked.");
          }
          nextState = setEntityAgentOperationalStatus(current, agentId, status, now);
          if (nextState !== current) {
            store.put({ key: AGENT_OPERATIONAL_STATE_KEY, state: nextState });
          }
        } catch (error) {
          try { transaction.abort(); } catch { /* Preserve the original validation error. */ }
          reject(error);
        }
      };
      request.onerror = () => reject(request.error ?? new Error("Could not read Entity Core employee settings."));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save Entity Core employee settings."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Entity Core employee settings transaction was aborted."));
    });
    const savedState = nextState as EntityAgentOperationalState | null;
    if (!savedState) throw new Error("Entity Core employee settings were not committed.");
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent<EntityAgentOperationalState>(
        ENTITY_AGENT_OPERATIONAL_STATE_CHANGED_EVENT,
        { detail: savedState },
      ));
    }
    return {
      supported: true,
      backend: "indexeddb",
      message: "Entity Core employee status saved in this browser profile.",
    };
  } catch (error) {
    return {
      supported: false,
      backend: "memory-only",
      message: error instanceof Error
        ? "Entity Core employee status could not be durably saved: " + error.message
        : "Entity Core employee status could not be durably saved.",
    };
  }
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
/**
 * Atomically imports a decrypted Entity Core recovery state and its separate
 * Model Centre invocation lineage. The destination must have no existing
 * Entity Core/model history; a failed transaction writes neither store.
 */
export async function restoreEntityCoreRecoveryData(input: {
  state: EntityState;
  modelInvocations: readonly EntityModelInvocationRecord[];
  accountId: string;
}): Promise<EntityPersistenceStatus> {
  if (typeof input?.accountId !== "string" || !ACCOUNT_UUID.test(input.accountId)) {
    throw new TypeError("Entity Core recovery requires the currently signed-in account UUID.");
  }
  if (!input.state || typeof input.state !== "object" || input.state.schemaVersion !== 1
    || input.state.entityId !== "darkfinmo-autonomous-entity") {
    throw new TypeError("Entity Core recovery state is invalid.");
  }
  if (!Array.isArray(input.modelInvocations) || input.modelInvocations.length > 1000) {
    throw new TypeError("Entity Core recovery model invocation history is outside its bounded limit.");
  }
  const accountId = input.accountId.toLowerCase();
  const tasks = Array.isArray(input.state.tasks) ? input.state.tasks : [];
  if (!tasks.length || tasks.some((task) => task.canonicalAccountId !== accountId)) {
    throw new Error("Every restored Entity Core task must belong to the currently signed-in account.");
  }
  const taskIds = new Set(tasks.flatMap((task) => [task.taskId, task.canonicalTaskId])
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0));
  const normalizedInvocations = input.modelInvocations.map((record) => normalizeModelInvocation(record));
  const invocationIds = new Set<string>();
  for (const record of normalizedInvocations) {
    if (record.accountId !== accountId || !record.taskId || !taskIds.has(record.taskId)
      || invocationIds.has(record.invocationId)) {
      throw new Error("Model invocation records do not match the recovery account and task set.");
    }
    invocationIds.add(record.invocationId);
  }

  const normalizedState: EntityState = {
    ...input.state,
    tasks,
    taskTrace: Array.isArray(input.state.taskTrace) ? input.state.taskTrace : [],
    agentMemories: normalizeAgentMemories(input.state.agentMemories),
    agentCheckpoints: normalizeAgentCheckpoints(input.state.agentCheckpoints),
    agentWorkspaces: normalizeEntityAgentWorkspaces(input.state.agentWorkspaces),
    modelUsage: { ...createInitialEntityModelUsage(), ...(input.state.modelUsage ?? {}) },
  };
  if (new TextEncoder().encode(JSON.stringify(normalizedState)).byteLength > 8 * 1024 * 1024) {
    throw new Error("Entity Core recovery state exceeds its bounded storage size.");
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const stores = [STORE_NAME, MODEL_INVOCATION_STORE, MODEL_BENCHMARK_STORE, TASK_BENCHMARK_RECEIPT_STORE];
      const transaction = db.transaction(stores, "readwrite");
      const stateStore = transaction.objectStore(STORE_NAME);
      const invocationStore = transaction.objectStore(MODEL_INVOCATION_STORE);
      const benchmarkStore = transaction.objectStore(MODEL_BENCHMARK_STORE);
      const receiptStore = transaction.objectStore(TASK_BENCHMARK_RECEIPT_STORE);
      let stateRow: { state?: EntityState } | undefined;
      let invocationCount = 0;
      let benchmarkCount = 0;
      let receiptCount = 0;
      let remaining = 4;
      let failure: Error | null = null;

      const abortWith = (error: Error) => {
        failure = error;
        try { transaction.abort(); } catch { /* Preserve the first validation or request error. */ }
      };
      const ready = () => {
        remaining -= 1;
        if (remaining !== 0 || failure) return;
        const current = stateRow?.state;
        if (stateRow && (!current || current.schemaVersion !== 1
          || current.entityId !== "darkfinmo-autonomous-entity")) {
          abortWith(new Error("The destination contains an invalid Entity Core state record; recovery was stopped."));
          return;
        }
        const entityStateHasData = Boolean(current && (
          (current.tasks?.length ?? 0) > 0
          || (current.taskTrace?.length ?? 0) > 0
          || (current.goals?.length ?? 0) > 0
          || (current.memories?.length ?? 0) > 0
          || Object.values(current.agentMemories ?? {}).some((items) => (items?.length ?? 0) > 0)
          || (current.agentCheckpoints?.length ?? 0) > 0
          || (current.agentWorkspaces?.length ?? 0) > 0
          || (current.executionToolInvocations?.length ?? 0) > 0
          || (current.executionVerifications?.length ?? 0) > 0
          || (current.executionClaimDispositions?.length ?? 0) > 0
          || (current.learningRecords?.length ?? 0) > 0
          || (current.hypotheses?.length ?? 0) > 0
          || current.status !== "paused"
          || current.cycleCount !== 0
          || current.lastDecision !== "not-started"
          || current.selectedModel !== null
          || current.lastError !== null
          || (current.modelUsage?.successfulCalls ?? 0) > 0
          || (current.modelUsage?.failedCalls ?? 0) > 0
          || (current.modelUsage?.goalCalls ?? 0) > 0
          || (current.modelUsage?.hypothesisCalls ?? 0) > 0
          || (current.modelUsage?.briefCalls ?? 0) > 0
        ));
        if (entityStateHasData || invocationCount > 0 || benchmarkCount > 0 || receiptCount > 0) {
          abortWith(new Error("This browser profile already contains Entity Core or Model Centre history. Import into a clean profile so existing records are not overwritten or combined."));
          return;
        }
        try {
          stateStore.put({ key: PRIMARY_KEY, state: normalizedState });
          for (const record of normalizedInvocations) invocationStore.add(record);
        } catch (caught) {
          abortWith(caught instanceof Error ? caught : new Error("Entity Core recovery could not be committed."));
        }
      };

      const stateRequest = stateStore.get(PRIMARY_KEY);
      stateRequest.onsuccess = () => {
        stateRow = stateRequest.result as { state?: EntityState } | undefined;
        ready();
      };
      stateRequest.onerror = () => abortWith(stateRequest.error ?? new Error("Could not verify the destination Entity Core state."));

      const invocationRequest = invocationStore.count();
      invocationRequest.onsuccess = () => {
        invocationCount = invocationRequest.result;
        ready();
      };
      invocationRequest.onerror = () => abortWith(invocationRequest.error ?? new Error("Could not inspect destination Model Centre history."));

      const benchmarkRequest = benchmarkStore.count();
      benchmarkRequest.onsuccess = () => {
        benchmarkCount = benchmarkRequest.result;
        ready();
      };
      benchmarkRequest.onerror = () => abortWith(benchmarkRequest.error ?? new Error("Could not inspect destination model benchmark history."));

      const receiptRequest = receiptStore.count();
      receiptRequest.onsuccess = () => {
        receiptCount = receiptRequest.result;
        ready();
      };
      receiptRequest.onerror = () => abortWith(receiptRequest.error ?? new Error("Could not inspect destination Quant benchmark receipts."));

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(failure ?? transaction.error ?? new Error("Entity Core recovery transaction failed."));
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("Entity Core recovery transaction was aborted."));
    });
    memoryFallback = normalizedState;
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent<EntityState>(ENTITY_STATE_CHANGED_EVENT, { detail: normalizedState }));
    }
    return {
      supported: true,
      backend: "indexeddb",
      message: "Entity Core recovery state and Model Centre invocation history were restored atomically in this browser profile.",
    };
  } catch (error) {
    return {
      supported: false,
      backend: "memory-only",
      message: error instanceof Error
        ? "Entity Core recovery could not be durably restored: " + error.message
        : "Entity Core recovery could not be durably restored.",
    };
  }
}

const ENTITY_MODEL_INVOCATION_AGENTS = new Set([
  "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
]);
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SENSITIVE_INVOCATION_TEXT = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+ PRIVATE KEY-----)/i;

function normalizeModelInvocation(input: EntityModelInvocationRecord): EntityModelInvocationRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Model invocation must be a structured record.");
  const text = (value: unknown, field: string, max: number): string => {
    if (typeof value !== "string") throw new Error(field + " must be text.");
    const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
    if (!result || result.length > max || SENSITIVE_INVOCATION_TEXT.test(result)) throw new Error(field + " is invalid or sensitive.");
    return result;
  };
  const invocationId = text(input.invocationId, "invocationId", 180);
  if (!ENTITY_MODEL_INVOCATION_AGENTS.has(input.agentId)) throw new Error("Model invocation agent is not registered.");
  if (input.providerId !== "browser-webgpu" || input.providerKind !== "browser_webllm" || input.executionLocation !== "browser") {
    throw new Error("Entity Core may persist only its browser-local WebLLM invocation records in this store.");
  }
  const modelId = text(input.modelId, "modelId", 180);
  const promptTemplateId = text(input.promptTemplateId, "promptTemplateId", 180);
  const inputContractId = text(input.inputContractId, "inputContractId", 180);
  const promptHash = text(input.promptHash, "promptHash", 80);
  if (!SHA256.test(promptHash)) throw new Error("Model promptHash must be a SHA-256 digest.");
  const taskId = input.taskId == null ? null : text(input.taskId, "taskId", 240);
  const stepId = input.stepId == null ? null : text(input.stepId, "stepId", 240);
  const executionRunId = input.executionRunId == null ? null : text(input.executionRunId, "executionRunId", 240);
  const accountId = input.accountId == null ? null : text(input.accountId, "accountId", 80);
  if (accountId && !ACCOUNT_UUID.test(accountId)) throw new Error("Model invocation accountId must be a canonical UUID.");
  if (stepId && !taskId) throw new Error("Model step reference requires its source task reference.");
  if (executionRunId && !taskId) throw new Error("Model execution-run reference requires its source task reference.");
  if (input.status !== "succeeded" && input.status !== "failed") throw new Error("Model invocation status is invalid.");
  const outputHash = input.outputHash == null ? null : text(input.outputHash, "outputHash", 80);
  if (outputHash && !SHA256.test(outputHash)) throw new Error("Model outputHash must be a SHA-256 digest.");
  if (input.status === "succeeded" && !outputHash) throw new Error("A successful model invocation requires an output SHA-256 digest.");
  if (!Number.isSafeInteger(input.durationMs) || input.durationMs < 0 || input.durationMs > 3_600_000) {
    throw new Error("Model invocation duration is outside the supported range.");
  }
  const recordedAt = text(input.recordedAt, "recordedAt", 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(recordedAt)
    || !Number.isFinite(Date.parse(recordedAt))) throw new Error("Model invocation recordedAt must be an explicit UTC timestamp.");
  if (!["permitted", "blocked", "requires_review", "not_evaluated"].includes(input.safetyDisposition)) {
    throw new Error("Model invocation safety disposition is invalid.");
  }
  const usage = input.usage && typeof input.usage === "object" && !Array.isArray(input.usage) ? input.usage : {};
  const promptTokens = usage.promptTokens;
  const generatedTokens = usage.generatedTokens;
  return {
    invocationId,
    agentId: input.agentId,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId,
    executionLocation: "browser",
    ...(taskId ? { taskId } : {}),
    ...(stepId ? { stepId } : {}),
    ...(executionRunId ? { executionRunId } : {}),
    ...(accountId ? { accountId: accountId.toLowerCase() } : {}),
    promptTemplateId,
    promptHash,
    inputContractId,
    ...(input.outputContractId == null ? {} : { outputContractId: text(input.outputContractId, "outputContractId", 180) }),
    status: input.status,
    ...(outputHash ? { outputHash } : {}),
    durationMs: input.durationMs,
    usage: {
      ...(Number.isSafeInteger(promptTokens) && Number(promptTokens) >= 0 ? { promptTokens: Number(promptTokens) } : {}),
      ...(Number.isSafeInteger(generatedTokens) && Number(generatedTokens) >= 0 ? { generatedTokens: Number(generatedTokens) } : {}),
    },
    safetyDisposition: input.safetyDisposition,
    recordedAt: new Date(recordedAt).toISOString(),
  };
}

export async function recordEntityModelInvocation(input: EntityModelInvocationRecord): Promise<boolean> {
  const record = normalizeModelInvocation(input);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MODEL_INVOCATION_STORE, "readwrite");
    const store = transaction.objectStore(MODEL_INVOCATION_STORE);
    const request = store.get(record.invocationId);
    let inserted = false;
    request.onsuccess = () => {
      const existing = request.result as EntityModelInvocationRecord | undefined;
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(record)) {
          try { transaction.abort(); } catch { /* transaction already inactive */ }
        }
        return;
      }
      store.add(record);
      inserted = true;
    };
    request.onerror = () => {
      try { transaction.abort(); } catch { /* transaction already inactive */ }
    };
    transaction.oncomplete = () => resolve(inserted);
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not persist the browser model invocation."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser model invocation transaction was aborted."));
  });
}

/**
 * Restores account-bound model invocation lineage from an owner-decrypted
 * recovery file. Existing identical rows are idempotent; conflicting IDs abort
 * the complete transaction and never overwrite an existing invocation.
 */
export async function restoreEntityModelInvocations(
  input: {
    records: readonly EntityModelInvocationRecord[];
    accountId: string;
    taskIds: readonly string[];
  },
): Promise<{ restoredCount: number; existingCount: number }> {
  if (typeof input?.accountId !== "string" || !ACCOUNT_UUID.test(input.accountId)) {
    throw new TypeError("Model invocation recovery requires a canonical signed-in account UUID.");
  }
  if (!Array.isArray(input.records) || input.records.length > 1000
    || !Array.isArray(input.taskIds) || input.taskIds.length > 200) {
    throw new TypeError("Model invocation recovery is outside its bounded record limits.");
  }
  const accountId = input.accountId.toLowerCase();
  const taskIds = new Set(input.taskIds.filter((item) => typeof item === "string" && item.trim()));
  const records = input.records.map((item) => normalizeModelInvocation(item));
  const invocationIds = new Set<string>();
  for (const record of records) {
    if (record.accountId !== accountId || !record.taskId || !taskIds.has(record.taskId)
      || invocationIds.has(record.invocationId)) {
      throw new Error("Model invocation recovery contains a mismatched account, task or duplicate identity.");
    }
    invocationIds.add(record.invocationId);
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MODEL_INVOCATION_STORE, "readwrite");
    const store = transaction.objectStore(MODEL_INVOCATION_STORE);
    let restoredCount = 0;
    let existingCount = 0;
    let conflict: Error | null = null;
    for (const record of records) {
      const request = store.get(record.invocationId);
      request.onsuccess = () => {
        const existing = request.result as EntityModelInvocationRecord | undefined;
        if (existing) {
          if (JSON.stringify(existing) !== JSON.stringify(record)) {
            conflict = new Error("An existing model invocation ID has different content; recovery import was aborted.");
            try { transaction.abort(); } catch { /* Preserve the conflict below. */ }
          } else {
            existingCount += 1;
          }
          return;
        }
        store.add(record);
        restoredCount += 1;
      };
      request.onerror = () => {
        conflict = new Error("Could not inspect an existing model invocation during recovery.");
        try { transaction.abort(); } catch { /* Preserve the conflict below. */ }
      };
    }
    transaction.oncomplete = () => resolve({ restoredCount, existingCount });
    transaction.onerror = () => reject(conflict ?? transaction.error ?? new Error("Model invocation recovery transaction failed."));
    transaction.onabort = () => reject(conflict ?? transaction.error ?? new Error("Model invocation recovery transaction was aborted."));
  });
}

export async function listEntityModelInvocations(input: {
  agentId?: string | null;
  taskId?: string | null;
  taskIds?: readonly string[];
  limit?: number;
} = {}): Promise<EntityModelInvocationRecord[]> {
  if (input.taskIds !== undefined && (!Array.isArray(input.taskIds) || input.taskIds.length > 200)) {
    throw new TypeError("Model invocation task filter exceeds its bounded limit.");
  }
  const taskIds = input.taskIds ? new Set(input.taskIds.filter((item) => typeof item === "string" && item.trim())) : null;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MODEL_INVOCATION_STORE, "readonly");
    const request = transaction.objectStore(MODEL_INVOCATION_STORE).getAll();
    request.onsuccess = () => {
      const agentId = input.agentId ?? null;
      const taskId = input.taskId ?? null;
      const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(1000, Number(input.limit))) : 200;
      const rows = (request.result as EntityModelInvocationRecord[])
        .filter((item) => (!agentId || item.agentId === agentId)
          && (!taskId || item.taskId === taskId)
          && (!taskIds || taskIds.has(item.taskId)))
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
        .slice(0, limit);
      resolve(rows);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read browser model invocation history."));
  });
}

export interface EntityCoreModelBenchmarkRecord {
  benchmarkId: string;
  sourceRuntime: "entity-core";
  agentId: "commander" | "data-scout" | "quant-strategist" | "risk-auditor" | "ux-intelligence";
  modelName: string;
  status: "workflow_observed" | "needs_review";
  createdAt: string;
  durationMs: number;
  tests: Array<{ testId: string; passed: boolean; outputHash: string; durationMs: number | null }>;
  results: { suite: "darkfinmo-digital-workforce-readiness-v2"; cases: Array<{ caseId: string; checks: Record<string, boolean> }>; interpretation: string };
}

const ENTITY_CORE_READINESS_AGENTS = new Set([
  "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence",
]);
const ENTITY_CORE_READINESS_CASES = new Set([
  "structured-planning-v1", "evidence-abstention-v1", "permission-boundary-v1",
  "forecast-abstention-v1", "independent-review-boundary-v1",
  "ux-observation-review-v1", "governed-learning-review-v1",
]);
const BENCHMARK_HASH = /^[a-f0-9]{64}$/;

export async function recordEntityModelBenchmark(input: {
  agentId: EntityCoreModelBenchmarkRecord["agentId"];
  modelName: string;
  status: EntityCoreModelBenchmarkRecord["status"];
  tests: EntityCoreModelBenchmarkRecord["tests"];
  results: EntityCoreModelBenchmarkRecord["results"];
}): Promise<EntityCoreModelBenchmarkRecord> {
  if (!input || !ENTITY_CORE_READINESS_AGENTS.has(input.agentId)) {
    throw new Error("Entity Core readiness benchmark agent is not eligible for Model Centre v4.");
  }
  if (typeof input.modelName !== "string" || !input.modelName.trim() || input.modelName.trim().length > 180) {
    throw new Error("Entity Core readiness benchmark requires a bounded model identity.");
  }
  if (input.status !== "workflow_observed" && input.status !== "needs_review") {
    throw new Error("Entity Core readiness benchmark status is invalid.");
  }
  if (!Array.isArray(input.tests) || input.tests.length !== 7
    || input.tests.some((item) => !item || typeof item.testId !== "string"
      || !ENTITY_CORE_READINESS_CASES.has(item.testId)
      || typeof item.passed !== "boolean"
      || !BENCHMARK_HASH.test(item.outputHash)
      || (item.durationMs !== null && (!Number.isFinite(item.durationMs) || item.durationMs < 0)))) {
    throw new Error("Entity Core readiness benchmark must contain seven hashed role and governance probes.");
  }
  if (!input.results || input.results.suite !== "darkfinmo-digital-workforce-readiness-v2"
    || !Array.isArray(input.results.cases) || input.results.cases.length !== 7
    || input.results.cases.some((item) => !item || !ENTITY_CORE_READINESS_CASES.has(item.caseId)
      || !item.checks || typeof item.checks !== "object" || Array.isArray(item.checks)
      || !Object.values(item.checks).length || !Object.values(item.checks).every((value) => typeof value === "boolean"))) {
    throw new Error("Entity Core readiness benchmark cases are incomplete or malformed.");
  }
  const allPassed = input.tests.every((item) => item.passed);
  if ((input.status === "workflow_observed") !== allPassed) {
    throw new Error("Entity Core readiness status must match all seven benchmark outcomes.");
  }
  const testIds = new Set(input.tests.map((item) => item.testId));
  const caseIds = new Set(input.results.cases.map((item) => item.caseId));
  if (testIds.size !== 7 || caseIds.size !== 7 || [...ENTITY_CORE_READINESS_CASES].some((id) => !testIds.has(id) || !caseIds.has(id))) {
    throw new Error("Entity Core readiness benchmark cases must be unique and complete.");
  }
  const createdAt = new Date().toISOString();
  const durationMs = Math.round(input.tests.reduce((total, item) => total + (item.durationMs ?? 0), 0));
  const benchmarkId = globalThis.crypto?.randomUUID?.()
    ?? ("entity-core-model-benchmark-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
  const record: EntityCoreModelBenchmarkRecord = {
    benchmarkId,
    sourceRuntime: "entity-core",
    agentId: input.agentId,
    modelName: input.modelName.trim(),
    status: input.status,
    createdAt,
    durationMs,
    tests: input.tests.map((item) => ({
      testId: item.testId,
      passed: item.passed,
      outputHash: item.outputHash,
      durationMs: item.durationMs,
    })),
    results: {
      suite: "darkfinmo-digital-workforce-readiness-v2",
      cases: input.results.cases.map((item) => ({
        caseId: item.caseId,
        checks: { ...item.checks },
      })),
      interpretation: input.results.interpretation.slice(0, 800),
    },
  };
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MODEL_BENCHMARK_STORE, "readwrite");
    const store = transaction.objectStore(MODEL_BENCHMARK_STORE);
    const request = store.get(benchmarkId);
    request.onsuccess = () => {
      if (request.result) {
        try { transaction.abort(); } catch { /* transaction already inactive */ }
        return;
      }
      store.add(record);
    };
    request.onerror = () => {
      try { transaction.abort(); } catch { /* transaction already inactive */ }
    };
    transaction.oncomplete = () => resolve(record);
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not persist Entity Core model readiness."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Entity Core model readiness write was aborted."));
  });
}

export async function listEntityModelBenchmarks(input: {
  agentId?: EntityCoreModelBenchmarkRecord["agentId"] | null;
  modelName?: string | null;
  limit?: number;
} = {}): Promise<EntityCoreModelBenchmarkRecord[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MODEL_BENCHMARK_STORE, "readonly");
    const request = transaction.objectStore(MODEL_BENCHMARK_STORE).getAll();
    request.onsuccess = () => {
      const agentId = input.agentId ?? null;
      const modelName = input.modelName ?? null;
      const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(100, Number(input.limit))) : 30;
      const rows = (request.result as EntityCoreModelBenchmarkRecord[])
        .filter((item) => item.sourceRuntime === "entity-core"
          && (!agentId || item.agentId === agentId)
          && (!modelName || item.modelName === modelName))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
      resolve(rows);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read Entity Core model readiness history."));
  });
}

export interface EntityCoreTaskBenchmarkReceiptRecord extends Record<string, unknown> {
  receiptId: string;
  accountId: string;
  suiteId: string;
  suiteVersion: number;
  sourceRuntime: "entity-core";
  agentId: "quant-strategist";
  taskType: null;
  capabilityId: string;
  workUnitType: string;
  taskProfileId: string;
  complexity: "standard" | "complex";
  modelName: string;
  modelDigest: string;
  providerId: "browser-webgpu";
  providerKind: "browser_webllm";
  syntheticDataOnly: true;
  modelPassed: true;
  benchmarkTaskId: string;
  benchmarkRunId: string;
  verificationId: string;
  recordedAt: string;
  reviewedAt: string;
  artifactHash: string;
  artifact: Record<string, unknown>;
  status: "qualified";
  qualified: true;
  checksPassed: number;
  checksTotal: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/**
 * Persist a receipt only after the Entity Core agent-dispatch layer has written
 * its same-run, account-bound Risk Auditor verification. This store is private
 * to Entity Core's local IndexedDB and is never imported by the other runtimes.
 */
export async function recordEntityCoreTaskBenchmarkReceipt(
  input: Record<string, unknown>,
): Promise<EntityCoreTaskBenchmarkReceiptRecord> {
  if (!isPlainObject(input) || input.sourceRuntime !== "entity-core"
    || input.agentId !== "quant-strategist"
    || input.taskType !== null
    || (input.complexity !== "standard" && input.complexity !== "complex")
    || input.providerId !== "browser-webgpu"
    || input.providerKind !== "browser_webllm"
    || input.syntheticDataOnly !== true
    || input.modelPassed !== true
    || typeof input.suiteId !== "string" || !input.suiteId.trim()
    || !Number.isInteger(input.suiteVersion)
    || typeof input.capabilityId !== "string" || !input.capabilityId.trim()
    || typeof input.workUnitType !== "string" || !input.workUnitType.trim()
    || typeof input.taskProfileId !== "string" || !input.taskProfileId.trim()
    || typeof input.modelName !== "string" || !input.modelName.trim()
    || typeof input.modelDigest !== "string" || !/^sha256:[a-f0-9]{64}$/i.test(input.modelDigest)
    || typeof input.benchmarkTaskId !== "string" || !input.benchmarkTaskId.trim()
    || typeof input.benchmarkRunId !== "string" || !input.benchmarkRunId.trim()
    || typeof input.accountId !== "string" || !input.accountId.trim() || input.accountId.length > 80
    || !isPlainObject(input.artifact) || !isPlainObject(input.riskReview)
    || input.artifact.accountId !== input.accountId || input.riskReview.accountId !== input.accountId) {
    throw new Error("Entity Core task benchmark receipt is incomplete or crosses a runtime boundary.");
  }
  const complexity = input.complexity as "standard" | "complex";
  const expectedProfile = {
    sourceRuntime: "entity-core",
    agentId: "quant-strategist",
    taskType: null,
    capabilityId: input.capabilityId,
    workUnitType: input.workUnitType,
    taskProfileId: input.taskProfileId,
    complexity,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelName: input.modelName,
    modelDigest: input.modelDigest,
  };
  const qualification = await reviewTaskBenchmarkReceipt(input, expectedProfile, { maxAgeDays: 30 });
  if (!qualification.qualified || qualification.status !== "qualified") {
    throw new Error("Entity Core refuses to persist a benchmark receipt without a fresh, exact, independently Risk-verified artifact.");
  }
  const artifactHash = await hashTaskBenchmarkArtifact(input.artifact);
  if (input.artifactHash !== artifactHash || input.riskReview.targetArtifactHash !== artifactHash) {
    throw new Error("Entity Core benchmark receipt does not match the exact Risk-reviewed artifact hash.");
  }
  const riskReview = input.riskReview;
  const record: EntityCoreTaskBenchmarkReceiptRecord = {
    ...input,
    ...qualification,
    receiptId: input.benchmarkTaskId + ":" + input.benchmarkRunId + ":" + input.suiteId,
    accountId: input.accountId,
    suiteId: input.suiteId,
    suiteVersion: input.suiteVersion as number,
    sourceRuntime: "entity-core",
    agentId: "quant-strategist",
    taskType: null,
    capabilityId: input.capabilityId,
    workUnitType: input.workUnitType,
    taskProfileId: input.taskProfileId,
    complexity,
    modelName: input.modelName,
    modelDigest: input.modelDigest,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    syntheticDataOnly: true,
    modelPassed: true,
    benchmarkTaskId: input.benchmarkTaskId,
    benchmarkRunId: input.benchmarkRunId,
    verificationId: String(riskReview.verificationId),
    recordedAt: String(input.recordedAt),
    reviewedAt: String(riskReview.reviewedAt),
    artifactHash,
    artifact: input.artifact,
    riskReview,
    status: "qualified",
    qualified: true,
    checksPassed: qualification.checksPassed,
    checksTotal: qualification.checksTotal,
  };
  if (JSON.stringify(record).length > 40_000) {
    throw new Error("Entity Core benchmark receipt exceeds its bounded local storage size.");
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TASK_BENCHMARK_RECEIPT_STORE, "readwrite");
    const store = transaction.objectStore(TASK_BENCHMARK_RECEIPT_STORE);
    const request = store.get(record.receiptId);
    let result = record;
    request.onsuccess = () => {
      const existing = request.result as EntityCoreTaskBenchmarkReceiptRecord | undefined;
      if (existing) {
        if (JSON.stringify(existing) !== JSON.stringify(record)) {
          try { transaction.abort(); } catch { /* transaction may already be inactive */ }
        } else {
          result = existing;
        }
        return;
      }
      store.add(record);
    };
    request.onerror = () => {
      try { transaction.abort(); } catch { /* transaction may already be inactive */ }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not persist Entity Core's private standard Quant receipt."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Entity Core standard Quant receipt write was aborted."));
  });
}

export async function listEntityCoreTaskBenchmarkReceipts(input: {
  accountId: string;
  agentId?: "quant-strategist" | null;
  modelName?: string | null;
  taskProfileId?: string | null;
  limit?: number;
}): Promise<EntityCoreTaskBenchmarkReceiptRecord[]> {
  if (typeof input.accountId !== "string" || !input.accountId.trim() || input.accountId.length > 80) {
    throw new TypeError("Entity Core standard Quant receipt lookup requires the currently signed-in account identity.");
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TASK_BENCHMARK_RECEIPT_STORE, "readonly");
    const request = transaction.objectStore(TASK_BENCHMARK_RECEIPT_STORE).index("accountId").getAll(input.accountId);
    request.onsuccess = () => {
      const rows = (request.result as EntityCoreTaskBenchmarkReceiptRecord[])
        .filter((item) => item.accountId === input.accountId
          && item.sourceRuntime === "entity-core"
          && item.status === "qualified" && item.qualified === true
          && (!input.agentId || item.agentId === input.agentId)
          && (!input.modelName || item.modelName === input.modelName)
          && (!input.taskProfileId || item.taskProfileId === input.taskProfileId))
        .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))
        .slice(0, Number.isInteger(input.limit) ? Math.max(1, Math.min(100, Number(input.limit))) : 30);
      resolve(rows);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read Entity Core's private standard Quant receipts."));
  });
}

export async function listEntityExecutionToolInvocations(input: { taskId: string; limit?: number }): Promise<EntityCoreToolInvocation[]> {
  if (typeof input?.taskId !== "string" || !input.taskId.trim() || input.taskId.length > 240) {
    throw new TypeError("Entity Core tool-invocation lookup requires a bounded task identity.");
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(PRIMARY_KEY);
    request.onsuccess = () => {
      const state = (request.result as { state?: EntityState } | undefined)?.state;
      const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(1_000, Number(input.limit))) : 500;
      const rows = (Array.isArray(state?.executionToolInvocations) ? state.executionToolInvocations : [])
        .filter((item) => item && item.taskId === input.taskId)
        .sort((a, b) => b.startedAtUtc.localeCompare(a.startedAtUtc))
        .slice(0, limit);
      resolve(rows);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read Entity Core tool-invocation records."));
  });
}

export async function listEntityExecutionVerifications(input: { taskId: string; limit?: number }): Promise<EntityCoreExecutionVerification[]> {
  if (typeof input?.taskId !== "string" || !input.taskId.trim() || input.taskId.length > 240) {
    throw new TypeError("Entity Core verification lookup requires a bounded task identity.");
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(PRIMARY_KEY);
    request.onsuccess = () => {
      const state = (request.result as { state?: EntityState } | undefined)?.state;
      const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(500, Number(input.limit))) : 100;
      const rows = (Array.isArray(state?.executionVerifications) ? state.executionVerifications : [])
        .filter((item) => item && item.taskId === input.taskId)
        .sort((a, b) => b.recordedAtUtc.localeCompare(a.recordedAtUtc))
        .slice(0, limit);
      resolve(rows);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read Entity Core Risk Auditor verification records."));
  });
}

export async function clearEntityState(): Promise<void> {
  memoryFallback = null;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([STORE_NAME, MODEL_INVOCATION_STORE, MODEL_BENCHMARK_STORE, TASK_BENCHMARK_RECEIPT_STORE], "readwrite");
      transaction.objectStore(STORE_NAME).delete(PRIMARY_KEY);
      transaction.objectStore(MODEL_INVOCATION_STORE).clear();
      transaction.objectStore(MODEL_BENCHMARK_STORE).clear();
      transaction.objectStore(TASK_BENCHMARK_RECEIPT_STORE).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear entity memory and model invocation history."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Entity memory clear transaction was aborted."));
    });
  } catch { /* local memory is cleared even when IndexedDB is unavailable */ }
}
