import {
  createInitialEntityState,
  interruptUnfinishedEntityTasks,
  normalizeEntityAgentWorkspaces,
} from "./autonomous-entity-core.ts";

export const ENTITY_CORE_RECOVERY_FORMAT = "darkfinmo-entity-core-recovery";
export const ENTITY_CORE_RECOVERY_VERSION = 1;
export const ENTITY_CORE_RECOVERY_MAX_BYTES = 8 * 1024 * 1024;
export const ENTITY_CORE_RECOVERY_MAX_FILE_BYTES = 12 * 1024 * 1024;
export const ENTITY_CORE_RECOVERY_KDF_ITERATIONS = 310_000;

const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AGENT_IDS = Object.freeze([
  "commander", "data-scout", "quant-strategist",
  "risk-auditor", "ux-intelligence", "evolution-agent",
]);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function requireAccountId(value) {
  if (typeof value !== "string" || !ACCOUNT_UUID.test(value)) {
    throw new TypeError("Recovery requires the currently signed-in account UUID.");
  }
  return value.toLowerCase();
}

function requirePlainObject(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(field + " must be a plain object.");
  }
  return value;
}

function safeJsonSize(value, maximum = ENTITY_CORE_RECOVERY_MAX_BYTES) {
  let encoded;
  try { encoded = JSON.stringify(value); } catch {
    throw new Error("Entity Core recovery data must contain serialisable JSON only.");
  }
  const size = encoder.encode(encoded).byteLength;
  if (size > maximum) throw new Error("Entity Core recovery data exceeds the " + maximum + " byte limit.");
  return size;
}

function cloneJson(value, field) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    throw new Error(field + " could not be serialised safely.");
  }
}

function accountPrivateMemories(agentMemories, accountId) {
  const source = agentMemories && typeof agentMemories === "object" && !Array.isArray(agentMemories)
    ? agentMemories : {};
  const result = {};
  for (const agentId of AGENT_IDS) {
    const records = Array.isArray(source[agentId]) ? source[agentId] : [];
    result[agentId] = records
      .filter((item) => item && typeof item === "object" && item.accountId === accountId)
      .slice(-80)
      .map((item) => cloneJson(item, "Private employee memory"));
  }
  return result;
}

function taskEvidenceIds(tasks) {
  const ids = new Set();
  for (const task of tasks) {
    for (const id of Array.isArray(task.evidenceMemoryIds) ? task.evidenceMemoryIds : []) {
      if (typeof id === "string" && id.trim()) ids.add(id);
    }
    for (const checkpoint of Array.isArray(task.capabilityCheckpoints) ? task.capabilityCheckpoints : []) {
      const output = checkpoint && checkpoint.output;
      for (const id of Array.isArray(output?.evidenceMemoryIds) ? output.evidenceMemoryIds : []) {
        if (typeof id === "string" && id.trim()) ids.add(id);
      }
    }
  }
  return ids;
}

/**
 * Creates a strictly account-filtered export. Legacy private memories without
 * an account binding are deliberately excluded rather than copied between owners.
 */
export function createEntityCoreRecoverySnapshot(state, input = {}) {
  requirePlainObject(state, "Entity Core state");
  const accountId = requireAccountId(input.accountId);
  const generatedAt = typeof input.generatedAt === "string" && Number.isFinite(Date.parse(input.generatedAt))
    ? new Date(input.generatedAt).toISOString()
    : new Date().toISOString();

  const tasks = (Array.isArray(state.tasks) ? state.tasks : [])
    .filter((task) => task && task.canonicalAccountId === accountId)
    .slice(-100)
    .map((task) => cloneJson(task, "Account task"));
  const taskIds = new Set(tasks.flatMap((task) => [task.taskId, task.canonicalTaskId])
    .filter((id) => typeof id === "string" && id.trim()));
  const modelInvocations = (Array.isArray(input.modelInvocations) ? input.modelInvocations : [])
    .filter((item) => item && item.accountId === accountId && taskIds.has(item.taskId))
    .slice(-1000)
    .map((item) => cloneJson(item, "Model invocation provenance"));
  const evidenceIds = taskEvidenceIds(tasks);
  const memories = (Array.isArray(state.memories) ? state.memories : [])
    .filter((memory) => memory && evidenceIds.has(memory.id))
    .slice(-160)
    .map((memory) => cloneJson(memory, "Task-linked evidence memory"));
  const taskTrace = (Array.isArray(state.taskTrace) ? state.taskTrace : [])
    .filter((event) => event && taskIds.has(event.taskId))
    .slice(-1200)
    .map((event) => cloneJson(event, "Task trace event"));

  const snapshot = {
    format: ENTITY_CORE_RECOVERY_FORMAT,
    version: ENTITY_CORE_RECOVERY_VERSION,
    accountId,
    generatedAt,
    source: "Entity Core local browser profile",
    tasks,
    taskTrace,
    memories,
    modelInvocations,
    agentMemories: accountPrivateMemories(state.agentMemories, accountId),
    agentCheckpoints: (Array.isArray(state.agentCheckpoints) ? state.agentCheckpoints : [])
      .filter((item) => item && taskIds.has(item.taskId))
      .slice(-480)
      .map((item) => cloneJson(item, "Employee checkpoint")),
    agentWorkspaces: normalizeEntityAgentWorkspaces(state.agentWorkspaces)
      .filter((item) => taskIds.has(item.taskId))
      .slice(-80)
      .map((item) => cloneJson(item, "Employee workspace")),
    executionToolInvocations: (Array.isArray(state.executionToolInvocations) ? state.executionToolInvocations : [])
      .filter((item) => item && taskIds.has(item.taskId)
        && (item.accountId == null || item.accountId === accountId))
      .slice(-1000)
      .map((item) => cloneJson(item, "Tool invocation record")),
    executionVerifications: (Array.isArray(state.executionVerifications) ? state.executionVerifications : [])
      .filter((item) => item && taskIds.has(item.taskId)
        && (item.accountId == null || item.accountId === accountId))
      .slice(-500)
      .map((item) => cloneJson(item, "Risk verification")),
    executionClaimDispositions: (Array.isArray(state.executionClaimDispositions) ? state.executionClaimDispositions : [])
      .filter((item) => item && item.accountId === accountId && taskIds.has(item.taskId))
      .slice(-500)
      .map((item) => cloneJson(item, "Owner claim disposition")),
  };

  if (!tasks.length) {
    throw new Error("There are no locally persisted Entity Core tasks linked to the signed-in account to export.");
  }
  safeJsonSize(snapshot);
  return snapshot;
}

export function validateEntityCoreRecoverySnapshot(value, expectedAccountId) {
  const snapshot = requirePlainObject(value, "Recovery snapshot");
  const accountId = requireAccountId(expectedAccountId);
  if (snapshot.format !== ENTITY_CORE_RECOVERY_FORMAT || snapshot.version !== ENTITY_CORE_RECOVERY_VERSION) {
    throw new Error("This is not a supported DarkFinMo Entity Core recovery file.");
  }
  if (requireAccountId(snapshot.accountId) !== accountId) {
    throw new Error("This recovery file belongs to a different signed-in account.");
  }
  if (typeof snapshot.generatedAt !== "string" || !Number.isFinite(Date.parse(snapshot.generatedAt))) {
    throw new Error("The recovery file has an invalid creation timestamp.");
  }
  const arrays = [
    ["tasks", 100], ["taskTrace", 1200], ["memories", 160], ["modelInvocations", 1000],
    ["agentCheckpoints", 480], ["agentWorkspaces", 80],
    ["executionToolInvocations", 1000], ["executionVerifications", 500],
    ["executionClaimDispositions", 500],
  ];
  for (const [key, maximum] of arrays) {
    if (!Array.isArray(snapshot[key]) || snapshot[key].length > maximum) {
      throw new Error("The recovery file contains an invalid " + key + " collection.");
    }
  }
  if (!snapshot.tasks.length) throw new Error("The recovery file contains no account task history.");
  const taskIds = new Set();
  const canonicalTaskIds = new Set();
  for (const task of snapshot.tasks) {
    requirePlainObject(task, "Recovery task");
    if (typeof task.taskId !== "string" || !task.taskId.trim()
      || typeof task.traceId !== "string" || !task.traceId.trim()
      || task.canonicalAccountId !== accountId
      || typeof task.query !== "string"
      || typeof task.createdAt !== "string"
      || !["created", "running", "waiting-for-input", "waiting-for-approval", "delegated",
        "completed", "failed", "interrupted", "cancelled"].includes(task.status)) {
      throw new Error("The recovery file contains a task outside the signed-in account or with an invalid task shape.");
    }
    if (taskIds.has(task.taskId)) throw new Error("The recovery file contains a duplicate task identity.");
    taskIds.add(task.taskId);
    if (typeof task.canonicalTaskId === "string") canonicalTaskIds.add(task.canonicalTaskId);
  }
  const allTaskIds = new Set([...taskIds, ...canonicalTaskIds]);
  const invocationIds = new Set();
  for (const invocation of snapshot.modelInvocations) {
    requirePlainObject(invocation, "Model invocation provenance");
    if (invocation.accountId !== accountId || !allTaskIds.has(invocation.taskId)
      || typeof invocation.invocationId !== "string" || invocationIds.has(invocation.invocationId)) {
      throw new Error("Model invocation provenance is invalid or crosses the signed-in account boundary.");
    }
    invocationIds.add(invocation.invocationId);
  }
  for (const key of ["agentCheckpoints", "agentWorkspaces", "executionToolInvocations", "executionVerifications", "executionClaimDispositions"]) {
    for (const item of snapshot[key]) {
      requirePlainObject(item, "Recovery " + key + " record");
      if (typeof item.taskId !== "string" || !taskIds.has(item.taskId)) {
        throw new Error("The recovery file contains " + key + " data outside its task set.");
      }
    }
  }
  const privateMemories = requirePlainObject(snapshot.agentMemories, "Private employee memories");
  for (const agentId of AGENT_IDS) {
    const records = privateMemories[agentId];
    if (!Array.isArray(records) || records.length > 80
      || records.some((item) => !item || typeof item !== "object" || item.accountId !== accountId)) {
      throw new Error("Private employee memory is invalid or crosses the signed-in account boundary.");
    }
  }
  safeJsonSize(snapshot);
  return cloneJson(snapshot, "Recovery snapshot");
}

export function restoreEntityCoreRecoverySnapshot(snapshotInput, currentState, input = {}) {
  const snapshot = validateEntityCoreRecoverySnapshot(snapshotInput, input.accountId);
  const current = currentState ?? createInitialEntityState();
  const occupied = (Array.isArray(current.tasks) && current.tasks.length > 0)
    || (Array.isArray(current.memories) && current.memories.length > 0)
    || (Array.isArray(current.agentCheckpoints) && current.agentCheckpoints.length > 0)
    || (Array.isArray(current.agentWorkspaces) && current.agentWorkspaces.length > 0)
    || (current.agentMemories && Object.values(current.agentMemories).some((items) => Array.isArray(items) && items.length > 0));
  if (occupied) {
    throw new Error("This browser profile already contains Entity Core history. Import into a clean profile to avoid overwriting or merging private work.");
  }

  let restored = {
    ...createInitialEntityState(),
    tasks: snapshot.tasks.map((task) => ({
      ...task,
      conversationId: null,
      executionSessionId: null,
      executionHeartbeatAt: null,
    })),
    taskTrace: snapshot.taskTrace,
    memories: snapshot.memories,
    agentMemories: snapshot.agentMemories,
    agentCheckpoints: snapshot.agentCheckpoints,
    agentWorkspaces: normalizeEntityAgentWorkspaces(snapshot.agentWorkspaces),
    executionToolInvocations: snapshot.executionToolInvocations,
    executionVerifications: snapshot.executionVerifications,
    executionClaimDispositions: snapshot.executionClaimDispositions,
  };

  // Restored foreground tasks are never treated as live work in the new profile.
  const restoredSessionId = "entity-core-recovery-import";
  restored = interruptUnfinishedEntityTasks(
    restored,
    input.now instanceof Date ? input.now : new Date(),
    input.makeId,
    restoredSessionId,
    true,
  );
  return restored;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function base64ToBytes(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length > ENTITY_CORE_RECOVERY_MAX_FILE_BYTES * 2) {
    throw new Error("Recovery file " + field + " is invalid.");
  }
  try {
    const binary = atob(value);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    throw new Error("Recovery file " + field + " is not valid Base64.");
  }
}

function requireCrypto(cryptoProvider) {
  const provider = cryptoProvider ?? globalThis.crypto;
  if (!provider?.subtle || typeof provider.getRandomValues !== "function") {
    throw new Error("Web Crypto is required for encrypted Entity Core recovery.");
  }
  return provider;
}

function requirePassphrase(value) {
  if (typeof value !== "string" || value.length < 12 || value.length > 1024) {
    throw new Error("Use a recovery passphrase between 12 and 1,024 characters.");
  }
  return value;
}

async function deriveAesKey(passphrase, salt, cryptoProvider) {
  const material = await cryptoProvider.subtle.importKey(
    "raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"],
  );
  return cryptoProvider.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ENTITY_CORE_RECOVERY_KDF_ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptEntityCoreRecoverySnapshot(snapshotInput, passphrase, cryptoProvider) {
  const provider = requireCrypto(cryptoProvider);
  const secret = requirePassphrase(passphrase);
  const snapshot = requirePlainObject(snapshotInput, "Recovery snapshot");
  safeJsonSize(snapshot);
  const salt = provider.getRandomValues(new Uint8Array(16));
  const iv = provider.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(secret, salt, provider);
  const plaintext = encoder.encode(JSON.stringify(snapshot));
  const ciphertext = await provider.subtle.encrypt({
    name: "AES-GCM",
    iv,
    additionalData: encoder.encode(ENTITY_CORE_RECOVERY_FORMAT + ":" + ENTITY_CORE_RECOVERY_VERSION),
    tagLength: 128,
  }, key, plaintext);
  return Object.freeze({
    format: ENTITY_CORE_RECOVERY_FORMAT,
    version: ENTITY_CORE_RECOVERY_VERSION,
    encryption: "AES-256-GCM",
    kdf: "PBKDF2-SHA-256",
    iterations: ENTITY_CORE_RECOVERY_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  });
}

export async function decryptEntityCoreRecoverySnapshot(envelopeInput, passphrase, cryptoProvider) {
  const provider = requireCrypto(cryptoProvider);
  const secret = requirePassphrase(passphrase);
  const envelope = requirePlainObject(envelopeInput, "Encrypted recovery envelope");
  if (envelope.format !== ENTITY_CORE_RECOVERY_FORMAT
    || envelope.version !== ENTITY_CORE_RECOVERY_VERSION
    || envelope.encryption !== "AES-256-GCM"
    || envelope.kdf !== "PBKDF2-SHA-256"
    || envelope.iterations !== ENTITY_CORE_RECOVERY_KDF_ITERATIONS) {
    throw new Error("The encrypted recovery file uses an unsupported format or security profile.");
  }
  const salt = base64ToBytes(envelope.salt, "salt");
  const iv = base64ToBytes(envelope.iv, "IV");
  const ciphertext = base64ToBytes(envelope.ciphertext, "ciphertext");
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 17
    || ciphertext.length > ENTITY_CORE_RECOVERY_MAX_BYTES + 16) {
    throw new Error("The encrypted recovery file has invalid cryptographic dimensions.");
  }
  const key = await deriveAesKey(secret, salt, provider);
  let plaintext;
  try {
    plaintext = await provider.subtle.decrypt({
      name: "AES-GCM",
      iv,
      additionalData: encoder.encode(ENTITY_CORE_RECOVERY_FORMAT + ":" + ENTITY_CORE_RECOVERY_VERSION),
      tagLength: 128,
    }, key, ciphertext);
  } catch {
    throw new Error("Recovery decryption failed. Check the passphrase and file integrity.");
  }
  let snapshot;
  try { snapshot = JSON.parse(decoder.decode(plaintext)); } catch {
    throw new Error("The decrypted recovery file is not valid UTF-8 JSON.");
  }
  safeJsonSize(snapshot);
  return snapshot;
}
