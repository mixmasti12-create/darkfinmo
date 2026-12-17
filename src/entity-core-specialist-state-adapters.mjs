import { validateEntityCoreTaskScopedSpecialist } from "./entity-core-specialist-factory.mjs";

const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_SPECIALISTS = 500;
const MAX_ACTIVE_PER_TASK = 3;
const MAX_PRIVATE_ENTRIES = 6;
const MAX_TOOL_RECEIPTS = 6;
const MAX_RISK_REVIEWS = 6;
const MAX_TOOL_CONTRACTS = 12;
const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_RECORD_BYTES = 24_000;
const SENSITIVE_VALUE = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b|\b(?:password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\s*[:=]\s*[^\s,;]{6,}|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----)/i;

function requiredText(value, field, max = 180) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + " must contain 1 to " + max + " characters.");
  }
  return value.trim();
}

function cloneJson(value, field, maxBytes = MAX_RECORD_BYTES) {
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { throw new TypeError(field + " must be serialisable JSON."); }
  if (typeof encoded !== "string" || new TextEncoder().encode(encoded).byteLength > maxBytes) {
    throw new Error(field + " exceeds its storage limit.");
  }
  try { return JSON.parse(encoded); }
  catch { throw new TypeError(field + " must be valid JSON."); }
}

function stableJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

async function sha256(value, field) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto is required to record a specialist " + field + " digest.");
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeTaskBinding(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Specialist task binding must be an object.");
  }
  return {
    taskId: requiredText(value.taskId, "Task ID", 120),
    traceId: requiredText(value.traceId, "Trace ID", 120),
    executionRunId: requiredText(value.executionRunId, "Execution run ID", 180),
  };
}

function sameBinding(left, right) {
  return left?.taskId === right.taskId
    && left?.traceId === right.traceId
    && left?.executionRunId === right.executionRunId;
}

function assertPrivateText(value, field, max) {
  const text = requiredText(value, field, max);
  if (SENSITIVE_VALUE.test(text)) throw new Error(field + " contains a credential-like value.");
  return text;
}

function taskScopedRecords(state) {
  if (state.taskScopedSpecialists === undefined) return [];
  if (!Array.isArray(state.taskScopedSpecialists) || state.taskScopedSpecialists.length > MAX_SPECIALISTS) {
    throw new Error("Stored task-scoped specialist registry is invalid or exceeds its bound.");
  }
  return state.taskScopedSpecialists;
}

function privateCollection(state, field) {
  const value = state[field];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_SPECIALISTS * MAX_PRIVATE_ENTRIES) {
    throw new Error("Stored specialist private " + field + " collection is invalid or exceeds its bound.");
  }
  return value;
}

function findSpecialistRecord(state, accountId, specialistId) {
  const matches = taskScopedRecords(state).filter((item) =>
    item && typeof item === "object"
      && item.accountId === accountId
      && item.specialist?.specialistId === specialistId);
  if (matches.length !== 1) throw new Error("The exact owner-scoped specialist record was not found.");
  const record = matches[0];
  if (!validateEntityCoreTaskScopedSpecialist(record.specialist)
    || record.retired !== false
    && record.retired !== true
    || !Number.isSafeInteger(record.invocationCount)
    || record.invocationCount < 0
    || !Array.isArray(record.reservations)
    || !Array.isArray(record.toolReceipts)
    || (record.riskReviews !== undefined
      && (!Array.isArray(record.riskReviews) || record.riskReviews.length > MAX_RISK_REVIEWS
        || record.riskReviews.some((item) => !validateRiskReviewShape(item))))) {
    throw new Error("The persisted specialist registry record failed validation.");
  }
  return record;
}

function assertTask(state, accountId, inputBinding, requireRunning = false) {
  const binding = normalizeTaskBinding(inputBinding);
  const matches = (Array.isArray(state.tasks) ? state.tasks : []).filter((task) =>
    task && task.taskId === binding.taskId);
  if (matches.length !== 1) throw new Error("Specialist operation requires one exact parent task in Entity Core state.");
  const task = matches[0];
  if (task.parentTaskId || task.canonicalAccountId !== accountId
    || task.traceId !== binding.traceId
    || task.executionRunId !== binding.executionRunId) {
    throw new Error("Specialist operation does not match the signed-in owner's root task, trace and execution run.");
  }
  if (requireRunning && task.status !== "running") {
    throw new Error("New specialist work is permitted only while its exact parent task is running.");
  }
  return { task, binding };
}

function validateReservationShape(item) {
  return item && typeof item === "object"
    && Number.isSafeInteger(item.invocationCount) && item.invocationCount > 0
    && typeof item.reservationId === "string"
    && typeof item.toolContractId === "string"
    && ["reserved", "succeeded", "failed", "interrupted"].includes(item.status)
    && typeof item.expiresAt === "string"
    && Number.isFinite(Date.parse(item.expiresAt));
}

function validateRiskReviewShape(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)
    || typeof item.receiptId !== "string" || !item.receiptId.trim()
    || typeof item.accountId !== "string" || !ACCOUNT_UUID.test(item.accountId)
    || typeof item.specialistId !== "string" || !item.specialistId.trim()
    || typeof item.bindingId !== "string" || !item.bindingId.trim()
    || typeof item.taskId !== "string" || !item.taskId.trim()
    || typeof item.traceId !== "string" || !item.traceId.trim()
    || typeof item.executionRunId !== "string" || !item.executionRunId.trim()
    || item.reviewerAgentId !== "risk-auditor"
    || item.reviewType !== "specialist-deliverable-integrity"
    || !["passed", "failed"].includes(item.status)
    || !SHA256_DIGEST.test(item.deliverableHash ?? "")
    || !SHA256_DIGEST.test(item.reviewOutputHash ?? "")
    || typeof item.summary !== "string" || !item.summary.trim() || item.summary.length > 800
    || typeof item.recordedAt !== "string" || !Number.isFinite(Date.parse(item.recordedAt))
    || !Array.isArray(item.toolInvocationReceiptIds)
    || item.toolInvocationReceiptIds.length < 1
    || item.toolInvocationReceiptIds.length > MAX_TOOL_RECEIPTS
    || new Set(item.toolInvocationReceiptIds).size !== item.toolInvocationReceiptIds.length
    || !Array.isArray(item.toolInvocationReceiptRefs)
    || item.toolInvocationReceiptRefs.length !== item.toolInvocationReceiptIds.length
    || !Array.isArray(item.reviewChecks)
    || item.reviewChecks.length < 1
    || item.reviewChecks.length > 16) return false;
  if (item.toolInvocationReceiptIds.some((id) => typeof id !== "string" || !id.trim())
    || item.toolInvocationReceiptRefs.some((receipt, index) =>
      !receipt || typeof receipt !== "object" || Array.isArray(receipt)
      || receipt.receiptId !== item.toolInvocationReceiptIds[index]
      || !SHA256_DIGEST.test(receipt.outputHash ?? "")
      || typeof receipt.toolContractId !== "string" || !receipt.toolContractId.trim()
      || !Number.isSafeInteger(receipt.invocationCount) || receipt.invocationCount < 1)) return false;
  if (item.reviewChecks.some((check) =>
    !check || typeof check !== "object" || Array.isArray(check)
    || typeof check.checkId !== "string" || !/^[a-z][a-z0-9_]{0,79}$/.test(check.checkId)
    || !["passed", "failed", "not_applicable"].includes(check.status))) return false;
  if (new Set(item.reviewChecks.map((check) => check.checkId)).size !== item.reviewChecks.length) return false;
  if (item.status === "passed" && item.reviewChecks.some((check) => check.status !== "passed")) return false;
  if (item.status === "failed" && !item.reviewChecks.some((check) => check.status === "failed")) return false;
  return true;
}

function receiptId(makeId) {
  return requiredText(makeId("specialist-tool-receipt"), "Tool receipt ID", 180);
}

export function createEntityCoreSpecialistStateAdapters(options = {}) {
  for (const [name, value] of [
    ["readState", options.readState],
    ["updateState", options.updateState],
    ["requireSignedInAccount", options.requireSignedInAccount],
    ["getCurrentAccountId", options.getCurrentAccountId],
    ["now", options.now],
    ["makeId", options.makeId],
  ]) {
    if (typeof value !== "function") throw new Error("Specialist state adapters require " + name + ".");
  }

  async function currentAccount() {
    let value;
    try { value = await options.getCurrentAccountId(); }
    catch { throw new Error("The signed-in account could not be verified for specialist execution."); }
    if (typeof value !== "string" || !ACCOUNT_UUID.test(value)) {
      throw new Error("Task-scoped specialists require a verified signed-in owner account.");
    }
    return options.requireSignedInAccount(value.toLowerCase());
  }

  async function ownerFor(inputAccountId) {
    const owner = requiredText(inputAccountId, "Account ID", 80).toLowerCase();
    if (!ACCOUNT_UUID.test(owner)) throw new TypeError("Specialist account ID must be a canonical UUID.");
    return options.requireSignedInAccount(owner);
  }

  function nowIso() {
    const value = options.now();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error("Specialist storage clock returned an invalid timestamp.");
    }
    return value.toISOString();
  }

  function recordsFor(state, accountId, taskId) {
    const owned = taskScopedRecords(state).filter((record) =>
      record && record.accountId === accountId
      && (!taskId || record.specialist?.taskBinding?.taskId === taskId));
    if (owned.some((record) => record.retired !== false && record.retired !== true)) {
      throw new Error("The owner-scoped specialist registry contains an invalid retirement state.");
    }
    return owned.filter((record) => record.retired === false);
  }

  async function loadSpecialist(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const state = await options.readState();
    const record = findSpecialistRecord(state ?? {}, accountId, specialistId);
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while loading the specialist identity.");
    return cloneJson(record.specialist, "Persisted specialist identity", 16_000);
  }

  async function listActiveSpecialists(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const taskId = input.taskId == null ? null : requiredText(input.taskId, "Task ID", 120);
    const state = await options.readState();
    const listed = recordsFor(state ?? {}, accountId, taskId);
    if (listed.some((record) => !validateEntityCoreTaskScopedSpecialist(record.specialist))) {
      throw new Error("The owner-scoped specialist registry contains a malformed active identity.");
    }
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while listing task-scoped specialists.");
    return listed.map((record) => cloneJson(record.specialist, "Specialist identity", 16_000));
  }

  async function reserveSpecialist(input = {}) {
    const specialist = cloneJson(input.specialist, "Specialist definition", 16_000);
    if (!validateEntityCoreTaskScopedSpecialist(specialist)) throw new Error("Only a reviewed task-scoped specialist definition can be reserved.");
    const accountId = await currentAccount();
    const binding = normalizeTaskBinding(specialist.taskBinding);
    if (input.taskId !== binding.taskId || input.traceId !== binding.traceId
      || input.atomicPerTaskLimitRequired !== true
      || input.maxActiveSpecialistsPerTask !== MAX_ACTIVE_PER_TASK) {
      throw new Error("Specialist reservation omitted its exact task binding or atomic concurrency limit.");
    }
    let acknowledgement = null;
    await options.updateState(async (state) => {
      const { task } = assertTask(state, accountId, binding, true);
      if (task.status !== "running") throw new Error("Specialist creation requires a running Commander parent task.");
      const records = [...taskScopedRecords(state)];
      if (records.some((record) => record.specialist?.specialistId === specialist.specialistId)) {
        throw new Error("Specialist identity ID already exists in the durable registry.");
      }
      const ownedTaskRecords = records.filter((record) =>
        record.accountId === accountId
        && record.specialist?.taskBinding?.taskId === binding.taskId);
      if (ownedTaskRecords.some((record) =>
        (record.retired !== false && record.retired !== true)
        || !validateEntityCoreTaskScopedSpecialist(record.specialist))) {
        throw new Error("The owner/task-scoped specialist registry contains an invalid identity or lifecycle state.");
      }
      const active = ownedTaskRecords.filter((record) =>
        record.retired === false
        && Date.parse(record.specialist.lifecycle.expiresAt) > options.now().getTime());
      if (active.length >= MAX_ACTIVE_PER_TASK) {
        acknowledgement = { accepted: false, persisted: false, activeCount: active.length };
        return state;
      }
      if (records.length >= MAX_SPECIALISTS) throw new Error("The bounded specialist registry is full; no existing identity was deleted.");
      const createdAt = nowIso();
      records.push({
        accountId,
        specialist,
        binding: null,
        invocationCount: 0,
        reservations: [],
        toolReceipts: [],
        riskReviews: [],
        retired: false,
        createdAt,
        updatedAt: createdAt,
      });
      acknowledgement = { accepted: true, persisted: true, activeCount: active.length + 1 };
      return { ...state, taskScopedSpecialists: records };
    });
    if (!acknowledgement) throw new Error("Specialist reservation was not acknowledged by durable Entity Core storage.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed during specialist reservation.");
    return acknowledgement;
  }

  async function persistBinding(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    const contractIds = input.toolContractIds;
    const validUntil = requiredText(input.validUntil, "Specialist binding expiry", 40);
    if (!Array.isArray(contractIds) || contractIds.length < 1 || contractIds.length > MAX_TOOL_CONTRACTS
      || contractIds.some((id) => typeof id !== "string" || !id.trim())
      || new Set(contractIds).size !== contractIds.length
      || !Number.isFinite(Date.parse(validUntil))) {
      throw new Error("Specialist runtime binding contains invalid tool contracts or expiry.");
    }
    const bindingId = requiredText(options.makeId("specialist-binding"), "Specialist binding ID", 180);
    let acknowledgement = null;
    await options.updateState((state) => {
      assertTask(state, accountId, binding, true);
      const record = findSpecialistRecord(state, accountId, specialistId);
      if (!sameBinding(record.specialist.taskBinding, binding) || record.retired) {
        throw new Error("Specialist binding does not match the persisted owner-scoped identity.");
      }
      if (record.binding) throw new Error("A specialist identity can be bound only once; create a new task-scoped identity.");
      const expiry = Date.parse(validUntil);
      const specialistExpiry = Date.parse(record.specialist.lifecycle.expiresAt);
      const current = options.now().getTime();
      if (!Number.isFinite(expiry) || expiry <= current || expiry > specialistExpiry) {
        throw new Error("Specialist runtime binding cannot outlive its approved task-scoped identity.");
      }
      const nextBinding = {
        bindingId,
        taskBinding: binding,
        toolContractIds: [...contractIds],
        validUntil: new Date(expiry).toISOString(),
        status: "enabled",
      };
      const records = taskScopedRecords(state).map((item) => item === record
        ? { ...record, binding: nextBinding, updatedAt: nowIso() }
        : item);
      acknowledgement = {
        persisted: true,
        bindingId,
        accountId,
        specialistId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
        toolContractIds: [...contractIds],
        validUntil: nextBinding.validUntil,
      };
      return { ...state, taskScopedSpecialists: records };
    });
    if (!acknowledgement) throw new Error("Specialist runtime binding was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed during specialist runtime binding.");
    return acknowledgement;
  }

  async function reserveToolInvocation(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    const bindingId = requiredText(input.bindingId, "Binding ID", 180);
    const toolContractId = requiredText(input.toolContractId, "Tool contract ID", 180);
    const maximum = input.maxToolInvocations;
    if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > MAX_TOOL_RECEIPTS) {
      throw new Error("Specialist invocation request has an invalid reviewed budget.");
    }
    let acknowledgement = null;
    await options.updateState((state) => {
      assertTask(state, accountId, binding, true);
      const record = findSpecialistRecord(state, accountId, specialistId);
      if (record.retired || !record.binding || record.binding.status !== "enabled"
        || record.binding.bindingId !== bindingId
        || !sameBinding(record.specialist.taskBinding, binding)
        || !record.binding.toolContractIds.includes(toolContractId)
        || Date.parse(record.binding.validUntil) <= options.now().getTime()) {
        throw new Error("Specialist invocation is not permitted by its live owner/task-bound runtime binding.");
      }
      const reservations = record.reservations.filter(validateReservationShape);
      if (reservations.length !== record.reservations.length) throw new Error("Specialist invocation ledger contains a malformed reservation.");
      const existingInFlight = reservations.filter((item) =>
        item.status === "reserved" && Date.parse(item.expiresAt) > options.now().getTime());
      if (existingInFlight.length) {
        acknowledgement = { accepted: false, persisted: false, accountId, specialistId, bindingId, invocationCount: record.invocationCount };
        return state;
      }
      const invocationCount = record.invocationCount + 1;
      if (invocationCount > maximum || invocationCount > record.specialist.resourceLimits.maxToolInvocations) {
        acknowledgement = { accepted: false, persisted: false, accountId, specialistId, bindingId, invocationCount };
        return state;
      }
      const reservation = {
        reservationId: requiredText(options.makeId("specialist-reservation"), "Reservation ID", 180),
        accountId,
        specialistId,
        bindingId,
        taskBinding: binding,
        toolContractId,
        invocationCount,
        status: "reserved",
        reservedAt: nowIso(),
        expiresAt: new Date(Math.min(
          Date.parse(record.binding.validUntil),
          options.now().getTime() + record.specialist.resourceLimits.maxWallTimeMs,
        )).toISOString(),
      };
      const nextRecord = {
        ...record,
        invocationCount,
        reservations: [...reservations.map((item) => item.status === "reserved"
          ? { ...item, status: "interrupted", completedAt: nowIso() } : item), reservation].slice(-MAX_TOOL_RECEIPTS),
        updatedAt: nowIso(),
      };
      const records = taskScopedRecords(state).map((item) => item === record ? nextRecord : item);
      acknowledgement = { accepted: true, persisted: true, accountId, specialistId, bindingId, invocationCount };
      return { ...state, taskScopedSpecialists: records };
    });
    if (!acknowledgement) throw new Error("Specialist invocation-budget reservation was not persisted.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed during invocation-budget reservation.");
    return acknowledgement;
  }

  async function recordToolInvocation(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    const bindingId = requiredText(input.bindingId, "Binding ID", 180);
    const toolContractId = requiredText(input.toolContractId, "Tool contract ID", 180);
    const invocationCount = input.invocationCount;
    const status = input.status;
    if (!Number.isSafeInteger(invocationCount) || invocationCount < 1
      || !["succeeded", "failed"].includes(status)) {
      throw new Error("Specialist tool receipt has an invalid invocation count or terminal status.");
    }
    const digestMaterial = status === "succeeded"
      ? cloneJson(input.output, "Specialist tool result", MAX_RECORD_BYTES)
      : { error: requiredText(input.error, "Specialist tool failure", 240) };
    const outputHash = await sha256(stableJson(digestMaterial), "tool output");
    const createdReceiptId = receiptId(options.makeId);
    let acknowledgement = null;
    await options.updateState((state) => {
      assertTask(state, accountId, binding, false);
      const record = findSpecialistRecord(state, accountId, specialistId);
      if (record.retired || !record.binding || record.binding.status !== "enabled"
        || record.binding.bindingId !== bindingId
        || Date.parse(record.binding.validUntil) <= options.now().getTime()
        || !sameBinding(record.specialist.taskBinding, binding)) {
        throw new Error("Specialist tool receipt does not match a live persisted binding and task identity.");
      }
      const reservation = record.reservations.find((item) =>
        validateReservationShape(item)
        && item.invocationCount === invocationCount
        && item.bindingId === bindingId
        && item.toolContractId === toolContractId
        && sameBinding(item.taskBinding, binding));
      const recordedAt = options.now().getTime();
      if (!reservation || reservation.status !== "reserved"
        || !Number.isFinite(recordedAt)
        || Date.parse(reservation.expiresAt) <= recordedAt) {
        throw new Error("Specialist tool receipt has no matching unexpired durable invocation reservation.");
      }
      const nextReservations = record.reservations.map((item) => item === reservation
        ? { ...item, status, completedAt: nowIso() }
        : item);
      const receipt = {
        receiptId: createdReceiptId,
        accountId,
        specialistId,
        bindingId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
        toolContractId,
        invocationCount,
        status,
        outputHash,
        recordedAt: nowIso(),
      };
      const nextRecord = {
        ...record,
        reservations: nextReservations,
        toolReceipts: [...record.toolReceipts, receipt].slice(-MAX_TOOL_RECEIPTS),
        updatedAt: nowIso(),
      };
      const records = taskScopedRecords(state).map((item) => item === record ? nextRecord : item);
      acknowledgement = {
        persisted: true,
        accountId,
        specialistId,
        bindingId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
        toolContractId,
        invocationCount,
        receiptId: createdReceiptId,
        outputHash,
        status,
      };
      return { ...state, taskScopedSpecialists: records };
    });
    if (!acknowledgement) throw new Error("Specialist tool receipt was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while recording a specialist tool receipt.");
    return acknowledgement;
  }

  /**
   * Persist a task-scoped Risk Auditor verdict for one exact specialist
   * deliverable. Raw deliverables and tool output are never copied here:
   * only the deliverable digest, the review digest, bounded checks and links
   * to already-persisted successful tool receipts are retained.
   */
  async function recordRiskReview(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    const bindingId = requiredText(input.bindingId, "Binding ID", 180);
    if (input.reviewerAgentId !== "risk-auditor") {
      throw new Error("Task-scoped specialist publication requires the canonical Risk Auditor reviewer.");
    }
    const status = input.status;
    if (!["passed", "failed"].includes(status)) {
      throw new Error("Specialist Risk review status must be passed or failed.");
    }
    const deliverableHash = requiredText(input.deliverableHash, "Specialist deliverable hash", 80);
    if (!SHA256_DIGEST.test(deliverableHash)) {
      throw new Error("Specialist Risk review requires the SHA-256 digest of the exact deliverable.");
    }
    const toolInvocationReceiptIds = input.toolInvocationReceiptIds;
    if (!Array.isArray(toolInvocationReceiptIds)
      || toolInvocationReceiptIds.length < 1
      || toolInvocationReceiptIds.length > MAX_TOOL_RECEIPTS) {
      throw new Error("Specialist Risk review requires one to six exact tool receipt references.");
    }
    const receiptIds = toolInvocationReceiptIds.map((id) =>
      requiredText(id, "Specialist tool receipt reference", 180));
    if (new Set(receiptIds).size !== receiptIds.length) {
      throw new Error("Specialist Risk review cannot contain duplicate tool receipt references.");
    }
    const summary = assertPrivateText(input.summary, "Risk review summary", 800);
    if (!Array.isArray(input.reviewChecks) || input.reviewChecks.length < 1 || input.reviewChecks.length > 16) {
      throw new Error("Specialist Risk review requires one to sixteen bounded deterministic review checks.");
    }
    const reviewChecks = input.reviewChecks.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)
        || typeof item.checkId !== "string"
        || !/^[a-z][a-z0-9_]{0,79}$/.test(item.checkId)
        || !["passed", "failed", "not_applicable"].includes(item.status)) {
        throw new Error("Specialist Risk review check " + (index + 1) + " is malformed.");
      }
      return { checkId: item.checkId, status: item.status };
    });
    if (new Set(reviewChecks.map((item) => item.checkId)).size !== reviewChecks.length) {
      throw new Error("Specialist Risk review check IDs must be unique.");
    }
    if (status === "passed" && reviewChecks.some((item) => item.status !== "passed")) {
      throw new Error("A passing specialist Risk review requires every deterministic check to pass.");
    }
    if (status === "failed" && !reviewChecks.some((item) => item.status === "failed")) {
      throw new Error("A failed specialist Risk review requires at least one failed deterministic check.");
    }

    const createdReceiptId = requiredText(options.makeId("specialist-risk-review"), "Risk review receipt ID", 180);
    let acknowledgement = null;
    let reviewOutputHash = null;

    await options.updateState(async (state) => {
      assertTask(state, accountId, binding, true);
      const record = findSpecialistRecord(state, accountId, specialistId);
      if (record.retired || !record.binding || record.binding.status !== "enabled"
        || record.binding.bindingId !== bindingId
        || !sameBinding(record.specialist.taskBinding, binding)
        || Date.parse(record.binding.validUntil) <= options.now().getTime()) {
        throw new Error("Specialist Risk review does not match a live owner/task-bound runtime binding.");
      }
      const storedReceipts = Array.isArray(record.toolReceipts) ? record.toolReceipts : [];
      const bindingReceipts = storedReceipts.filter((item) =>
        item.bindingId === bindingId
        && item.accountId === accountId
        && item.specialistId === specialistId
        && item.taskId === binding.taskId
        && item.traceId === binding.traceId
        && item.executionRunId === binding.executionRunId);
      const matchedReceipts = bindingReceipts.filter((item) => receiptIds.includes(item.receiptId));
      if (matchedReceipts.length !== receiptIds.length
        || bindingReceipts.length !== receiptIds.length
        || matchedReceipts.some((item) => item.status !== "succeeded"
          || !SHA256_DIGEST.test(item.outputHash ?? ""))) {
        throw new Error("Specialist Risk review must reference every exact successful tool receipt for its binding and no others.");
      }
      const toolInvocationReceiptRefs = receiptIds.map((receiptId) => {
        const receipt = matchedReceipts.find((item) => item.receiptId === receiptId);
        return {
          receiptId,
          outputHash: receipt.outputHash,
          toolContractId: receipt.toolContractId,
          invocationCount: receipt.invocationCount,
        };
      });
      const reviewMaterial = {
        accountId,
        specialistId,
        bindingId,
        taskBinding: binding,
        reviewerAgentId: "risk-auditor",
        reviewType: "specialist-deliverable-integrity",
        status,
        deliverableHash,
        toolInvocationReceiptRefs,
        summary,
        reviewChecks,
      };
      reviewOutputHash = await sha256(stableJson(reviewMaterial), "Risk review output");
      const existingReviews = record.riskReviews ?? [];
      if (existingReviews.some((item) => item.receiptId === createdReceiptId)) {
        throw new Error("Specialist Risk review receipt ID collided with an existing durable review receipt.");
      }
      const duplicate = existingReviews.find((item) =>
        item.bindingId === bindingId
        && item.deliverableHash === deliverableHash
        && item.reviewerAgentId === "risk-auditor");
      if (duplicate) {
        if (duplicate.reviewOutputHash !== reviewOutputHash
          || duplicate.status !== status
          || duplicate.toolInvocationReceiptIds.length !== receiptIds.length
          || duplicate.toolInvocationReceiptIds.some((id, index) => id !== receiptIds[index])) {
          throw new Error("Entity Core refuses a conflicting specialist Risk review retry for the same deliverable.");
        }
        acknowledgement = {
          persisted: true,
          replayed: true,
          accountId,
          specialistId,
          bindingId,
          taskId: binding.taskId,
          traceId: binding.traceId,
          executionRunId: binding.executionRunId,
          reviewerAgentId: "risk-auditor",
          passed: duplicate.status === "passed",
          status: duplicate.status,
          deliverableHash: duplicate.deliverableHash,
          reviewOutputHash: duplicate.reviewOutputHash,
          toolInvocationReceiptIds: [...duplicate.toolInvocationReceiptIds],
          receiptId: duplicate.receiptId,
        };
        return state;
      }
      if (existingReviews.length >= MAX_RISK_REVIEWS) {
        throw new Error("The bounded specialist Risk review ledger is full; no prior audit receipt was deleted.");
      }
      const recordedAt = nowIso();
      const reviewReceipt = {
        receiptId: createdReceiptId,
        accountId,
        specialistId,
        bindingId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
        reviewerAgentId: "risk-auditor",
        reviewType: "specialist-deliverable-integrity",
        status,
        deliverableHash,
        reviewOutputHash,
        toolInvocationReceiptIds: receiptIds,
        toolInvocationReceiptRefs,
        summary,
        reviewChecks,
        recordedAt,
      };
      const nextRecord = {
        ...record,
        riskReviews: [...existingReviews, reviewReceipt],
        updatedAt: recordedAt,
      };
      const records = taskScopedRecords(state).map((item) => item === record ? nextRecord : item);
      acknowledgement = {
        persisted: true,
        replayed: false,
        accountId,
        specialistId,
        bindingId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
        reviewerAgentId: "risk-auditor",
        passed: status === "passed",
        status,
        deliverableHash,
        reviewOutputHash,
        toolInvocationReceiptIds: receiptIds,
        receiptId: createdReceiptId,
      };
      return { ...state, taskScopedSpecialists: records };
    });

    if (!acknowledgement) throw new Error("Specialist Risk review was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while persisting the specialist Risk review.");
    return acknowledgement;
  }

  async function disableBinding(input = {}) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    if (input.requireFutureInvocationRevocation !== true || input.requireNoInFlightExecutions !== true) {
      throw new Error("Specialist retirement requires explicit future-call revocation and in-flight fencing.");
    }
    let acknowledgement = null;
    await options.updateState((state) => {
      assertTask(state, accountId, binding, false);
      const record = findSpecialistRecord(state, accountId, specialistId);
      if (!sameBinding(record.specialist.taskBinding, binding)) throw new Error("Specialist disable request has a mismatched task binding.");
      if (!record.binding) {
        acknowledgement = {
          disabled: true, noInFlightExecutions: true, accountId, specialistId,
          taskId: binding.taskId, traceId: binding.traceId, executionRunId: binding.executionRunId,
        };
        return state;
      }
      const current = options.now().getTime();
      const activeReservations = record.reservations.filter((item) =>
        validateReservationShape(item) && item.status === "reserved" && Date.parse(item.expiresAt) > current);
      if (activeReservations.length) {
        acknowledgement = {
          disabled: false, noInFlightExecutions: false, accountId, specialistId,
          taskId: binding.taskId, traceId: binding.traceId, executionRunId: binding.executionRunId,
        };
        return state;
      }
      const nextReservations = record.reservations.map((item) =>
        validateReservationShape(item) && item.status === "reserved"
          ? { ...item, status: "interrupted", completedAt: nowIso() }
          : item);
      const nextRecord = {
        ...record,
        binding: { ...record.binding, status: "disabled", disabledAt: nowIso() },
        reservations: nextReservations,
        updatedAt: nowIso(),
      };
      const records = taskScopedRecords(state).map((item) => item === record ? nextRecord : item);
      acknowledgement = {
        disabled: true, noInFlightExecutions: true, accountId, specialistId,
        taskId: binding.taskId, traceId: binding.traceId, executionRunId: binding.executionRunId,
      };
      return { ...state, taskScopedSpecialists: records };
    });
    if (!acknowledgement) throw new Error("Specialist binding disablement was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while disabling a specialist runtime binding.");
    return acknowledgement;
  }

  async function retireSpecialistRecord(input = {}, requireDisabledBinding = false) {
    const accountId = await ownerFor(input.accountId);
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    let acknowledgement = null;
    await options.updateState((state) => {
      assertTask(state, accountId, binding, false);
      const record = findSpecialistRecord(state, accountId, specialistId);
      if (!sameBinding(record.specialist.taskBinding, binding)) throw new Error("Specialist retirement has a mismatched task binding.");
      if (requireDisabledBinding && record.binding?.status !== "disabled") {
        throw new Error("Specialist retirement requires its durable runtime binding to be disabled.");
      }
      if (!requireDisabledBinding && (input.purgePrivateMemory !== true || input.purgePrivateWorkspace !== true || input.requirePurgeConfirmation !== true)) {
        throw new Error("Factory retirement requires explicit private-memory and workspace purge confirmation.");
      }
      const inFlight = record.reservations.some((item) =>
        validateReservationShape(item) && item.status === "reserved" && Date.parse(item.expiresAt) > options.now().getTime());
      if (inFlight) throw new Error("Specialist retirement is blocked while a tool invocation is still in flight.");
      const memories = privateCollection(state, "taskScopedSpecialistMemory");
      const workspaces = privateCollection(state, "taskScopedSpecialistWorkspaces");
      const retainedMemory = memories.filter((item) => !(item.accountId === accountId && item.specialistId === specialistId));
      const retainedWorkspace = workspaces.filter((item) => !(item.accountId === accountId && item.specialistId === specialistId));
      if (retainedMemory.length !== memories.length || retainedWorkspace.length !== workspaces.length) {
        throw new Error("Specialist private memory and workspace must be explicitly purged before identity retirement.");
      }
      const records = taskScopedRecords(state).map((item) => item === record
        ? {
          ...record,
          retired: true,
          retiredAt: nowIso(),
          retirementReason: requiredText(input.reason, "Specialist retirement reason", 40),
          ...(record.binding ? { binding: { ...record.binding, status: "disabled", disabledAt: record.binding.disabledAt ?? nowIso() } } : {}),
          updatedAt: nowIso(),
        }
        : item);
      acknowledgement = {
        retired: true,
        bindingDisabled: true,
        privateMemoryPurged: true,
        privateWorkspacePurged: true,
        accountId,
        specialistId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
      };
      return { ...state, taskScopedSpecialists: records };
    });
    if (!acknowledgement) throw new Error("Specialist retirement was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while retiring a specialist.");
    return acknowledgement;
  }

  function privateScope(input, accountId, type) {
    const specialistId = requiredText(input.specialistId, "Specialist ID", 150);
    const binding = normalizeTaskBinding(input.taskBinding);
    const namespace = requiredText(input.namespace, "Private namespace", 300);
    const recordField = type === "memory" ? "memoryPolicy" : "workspacePolicy";
    return { specialistId, binding, namespace, recordField };
  }

  async function readPrivate(input = {}, type = "memory") {
    const accountId = await ownerFor(input.accountId);
    const scope = privateScope(input, accountId, type);
    const state = await options.readState();
    const record = findSpecialistRecord(state ?? {}, accountId, scope.specialistId);
    if (!sameBinding(record.specialist.taskBinding, scope.binding)
      || record.specialist[scope.recordField]?.namespace !== scope.namespace
      || record.retired
      || !record.binding || record.binding.status !== "enabled"
      || Date.parse(record.binding.validUntil) <= options.now().getTime()) {
      throw new Error("Specialist private data read is outside its enabled owner/task-bound namespace.");
    }
    const field = type === "memory" ? "taskScopedSpecialistMemory" : "taskScopedSpecialistWorkspaces";
    const collection = privateCollection(state ?? {}, field);
    const matches = collection.filter((item) =>
      item.accountId === accountId
      && item.specialistId === scope.specialistId
      && sameBinding(item.taskBinding, scope.binding)
      && item.namespace === scope.namespace);
    if (matches.length > 1) throw new Error("Specialist private namespace has duplicate records.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed while reading specialist private data.");
    if (type === "memory") return matches.length ? cloneJson(matches[0].entries, "Private specialist memory", 12_000) : [];
    return matches.length ? cloneJson(matches[0], "Private specialist workspace", 12_000) : {
      accountId, specialistId: scope.specialistId, taskBinding: scope.binding,
      namespace: scope.namespace, artifacts: [], updatedAt: nowIso(),
    };
  }

  async function appendPrivate(input = {}, type = "memory") {
    const accountId = await ownerFor(input.accountId);
    const scope = privateScope(input, accountId, type);
    const stepId = type === "workspace" ? requiredText(input.stepId, "Workspace step ID", 120) : null;
    const entries = input.entries;
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_PRIVATE_ENTRIES) {
      throw new Error("Specialist private writes require one to six bounded entries.");
    }
    const prepared = entries.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Specialist private entry " + (index + 1) + " is invalid.");
      const title = assertPrivateText(item.title, "Private entry title", 120);
      const content = assertPrivateText(item.content, "Private entry content", type === "memory" ? 1_000 : 2_500);
      const evidenceRefs = Array.isArray(item.evidenceRefs) ? [...new Set(item.evidenceRefs.map((id) =>
        requiredText(id, "Evidence receipt reference", 180)))] : [];
      if (evidenceRefs.length > 8) throw new Error("Specialist private entry contains too many evidence references.");
      return {
        ...(type === "workspace" ? { id: requiredText(options.makeId("specialist-workspace-entry"), "Workspace entry ID", 180), stepId } : {}),
        title,
        content,
        ...(type === "memory" ? { source: requiredText(item.source ?? "specialist-task", "Memory source", 100) } : {}),
        evidenceRefs,
        recordedAt: nowIso(),
      };
    });
    const totalBytes = new TextEncoder().encode(JSON.stringify(prepared)).byteLength;
    if (totalBytes > 12_000) throw new Error("Specialist private entries exceed their aggregate storage bound.");
    let acknowledgement = null;
    await options.updateState((state) => {
      const { task } = assertTask(state, accountId, scope.binding, true);
      if (task.status !== "running") throw new Error("Specialist private data may be written only while its parent task is running.");
      const record = findSpecialistRecord(state, accountId, scope.specialistId);
      if (record.retired || !record.binding || record.binding.status !== "enabled"
        || record.specialist[scope.recordField]?.namespace !== scope.namespace
        || !sameBinding(record.specialist.taskBinding, scope.binding)
        || Date.parse(record.binding.validUntil) <= options.now().getTime()) {
        throw new Error("Specialist private write is outside its enabled owner/task-bound namespace.");
      }
      const receipts = new Set(record.toolReceipts
        .filter((item) => item.status === "succeeded")
        .map((item) => item.receiptId));
      for (const entry of prepared) {
        if (entry.evidenceRefs.some((reference) => !receipts.has(reference))) {
          throw new Error("Specialist private memory/workspace may reference only its own successful durable tool receipts.");
        }
      }
      const field = type === "memory" ? "taskScopedSpecialistMemory" : "taskScopedSpecialistWorkspaces";
      const collection = privateCollection(state, field);
      const matches = collection.filter((item) =>
        item.accountId === accountId && item.specialistId === scope.specialistId
        && sameBinding(item.taskBinding, scope.binding) && item.namespace === scope.namespace);
      if (matches.length > 1) throw new Error("Specialist private namespace has duplicate records.");
      const current = matches[0];
      const currentEntries = current
        ? (type === "memory" ? current.entries : current.artifacts)
        : [];
      if (!Array.isArray(currentEntries) || currentEntries.length + prepared.length > MAX_PRIVATE_ENTRIES) {
        throw new Error("Specialist private namespace reached its six-entry retention limit.");
      }
      const nextEntries = [...currentEntries, ...prepared];
      const nextRecord = {
        accountId,
        specialistId: scope.specialistId,
        taskBinding: scope.binding,
        namespace: scope.namespace,
        ...(type === "memory" ? { entries: nextEntries } : { artifacts: nextEntries }),
        updatedAt: nowIso(),
      };
      const retained = collection.filter((item) => !(
        item.accountId === accountId && item.specialistId === scope.specialistId
        && sameBinding(item.taskBinding, scope.binding) && item.namespace === scope.namespace));
      if (!current && collection.length >= MAX_SPECIALISTS * MAX_PRIVATE_ENTRIES) {
        throw new Error("The bounded specialist private store is full; no existing record was deleted.");
      }
      const nextCollection = [...retained, nextRecord];
      acknowledgement = {
        persisted: true, accountId, specialistId: scope.specialistId,
        taskId: scope.binding.taskId, traceId: scope.binding.traceId,
        executionRunId: scope.binding.executionRunId, namespace: scope.namespace,
      };
      return { ...state, [field]: nextCollection };
    });
    if (!acknowledgement) throw new Error("Specialist private write was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed during specialist private write.");
    return acknowledgement;
  }

  async function purgePrivate(input = {}, type = "memory") {
    const accountId = await ownerFor(input.accountId);
    const scope = privateScope(input, accountId, type);
    if (input.requirePurgeConfirmation !== true) throw new Error("Specialist private-data purge requires explicit confirmation.");
    let acknowledgement = null;
    await options.updateState((state) => {
      assertTask(state, accountId, scope.binding, false);
      const record = findSpecialistRecord(state, accountId, scope.specialistId);
      if (!sameBinding(record.specialist.taskBinding, scope.binding)
        || record.specialist[scope.recordField]?.namespace !== scope.namespace) {
        throw new Error("Specialist private-data purge has a mismatched owner, task or namespace.");
      }
      if (record.binding?.status !== "disabled" && record.binding !== null) {
        throw new Error("Specialist private data cannot be purged before runtime binding revocation.");
      }
      const field = type === "memory" ? "taskScopedSpecialistMemory" : "taskScopedSpecialistWorkspaces";
      const collection = privateCollection(state, field);
      const retained = collection.filter((item) => !(
        item.accountId === accountId && item.specialistId === scope.specialistId
        && sameBinding(item.taskBinding, scope.binding) && item.namespace === scope.namespace));
      const nextState = retained.length === collection.length ? state : { ...state, [field]: retained };
      acknowledgement = {
        purged: true, accountId, specialistId: scope.specialistId,
        taskId: scope.binding.taskId, traceId: scope.binding.traceId,
        executionRunId: scope.binding.executionRunId, namespace: scope.namespace,
      };
      return nextState;
    });
    if (!acknowledgement) throw new Error("Specialist private-data purge was not durably acknowledged.");
    if (await currentAccount() !== accountId) throw new Error("Owner account changed during specialist private-data purge.");
    return acknowledgement;
  }

  /**
   * Delete-only recovery for a task that has already reached a terminal state
   * after its owner signed out or switched accounts. This operates solely on
   * the current browser-local Entity Core snapshot: it never reads private
   * content, changes the parent task, or invokes a cloud persistence adapter.
   */
  async function retireAfterOwnerSwitch(input = {}) {
    const accountId = requiredText(input.accountId, "Former owner account ID", 80).toLowerCase();
    if (!ACCOUNT_UUID.test(accountId)) throw new TypeError("Former owner account ID must be a canonical UUID.");
    const binding = normalizeTaskBinding(input.taskBinding);
    const executionSessionId = requiredText(input.executionSessionId, "Original execution session ID", 120);
    const reason = requiredText(input.reason, "Specialist retirement reason", 40);
    if (!["completed", "failed", "cancelled"].includes(reason)
      || input.requireTerminalTask !== true
      || input.requireDifferentAuthenticatedAccount !== true
      || input.requireLocalOnlyCleanup !== true) {
      throw new Error("Owner-switch cleanup requires an explicit terminal task, changed account and local-only deletion contract.");
    }

    let activeAccountId = null;
    try { activeAccountId = await options.getCurrentAccountId(); }
    catch { throw new Error("The current session could not be checked before former-owner cleanup."); }
    if (activeAccountId !== null && activeAccountId !== undefined) {
      if (typeof activeAccountId !== "string" || !ACCOUNT_UUID.test(activeAccountId)) {
        throw new Error("The current session account is invalid; former-owner cleanup was not attempted.");
      }
      if (activeAccountId.toLowerCase() === accountId) {
        throw new Error("The original owner is still signed in; use the normal owner-authorized specialist closeout.");
      }
    }

    let acknowledgement = null;
    await options.updateState((state) => {
      const taskRows = (Array.isArray(state.tasks) ? state.tasks : [])
        .filter((task) => task && task.taskId === binding.taskId);
      if (taskRows.length !== 1) throw new Error("Former-owner cleanup requires one exact local parent task.");
      const task = taskRows[0];
      if (task.parentTaskId
        || task.canonicalAccountId !== accountId
        || task.traceId !== binding.traceId
        || task.executionRunId !== binding.executionRunId
        || task.executionSessionId !== executionSessionId) {
        throw new Error("Former-owner cleanup does not match the original task, trace, run, owner and execution session.");
      }
      if (!["completed", "failed", "cancelled", "interrupted"].includes(task.status)) {
        throw new Error("Former-owner cleanup is permitted only after the original task is durably terminal.");
      }
      const terminalReason = task.status === "completed" ? "completed"
        : task.status === "failed" ? "failed" : "cancelled";
      if (terminalReason !== reason) {
        throw new Error("Former-owner cleanup reason does not match the original task's terminal disposition.");
      }

      const records = taskScopedRecords(state);
      const matching = records.filter((record) =>
        record && record.accountId === accountId
        && record.specialist?.taskBinding?.taskId === binding.taskId);
      if (matching.length > MAX_ACTIVE_PER_TASK) {
        throw new Error("Former-owner cleanup found more task-scoped specialists than the reviewed per-task limit.");
      }
      for (const record of matching) {
        if (!validateEntityCoreTaskScopedSpecialist(record.specialist)
          || (record.retired !== false && record.retired !== true)
          || !sameBinding(record.specialist.taskBinding, binding)
          || !Array.isArray(record.reservations)
          || !Array.isArray(record.toolReceipts)) {
          throw new Error("Former-owner cleanup found a malformed or mismatched specialist record; no partial purge was committed.");
        }
        if (record.binding && (
          typeof record.binding.bindingId !== "string"
          || !record.binding.bindingId.trim()
          || !sameBinding(record.binding.taskBinding, binding)
          || !["enabled", "disabled"].includes(record.binding.status)
        )) {
          throw new Error("Former-owner cleanup found a malformed runtime binding; no private data was purged.");
        }
        if (record.reservations.some((reservation) => !validateReservationShape(reservation))) {
          throw new Error("Former-owner cleanup found a malformed tool reservation; no private data was purged.");
        }
      }

      const specialistIds = new Set(matching.map((record) => record.specialist.specialistId));
      const memories = privateCollection(state, "taskScopedSpecialistMemory");
      const workspaces = privateCollection(state, "taskScopedSpecialistWorkspaces");
      for (const item of [...memories, ...workspaces]) {
        if (item?.accountId === accountId && specialistIds.has(item.specialistId)
          && !sameBinding(item.taskBinding, binding)) {
          throw new Error("Former-owner private data contains mismatched task lineage; no partial purge was committed.");
        }
      }

      const retiredAt = nowIso();
      const nextRecords = records.map((record) => {
        if (record.accountId !== accountId || !specialistIds.has(record.specialist.specialistId)) return record;
        const reservations = record.reservations.map((reservation) =>
          reservation.status === "reserved"
            ? { ...reservation, status: "interrupted", completedAt: retiredAt }
            : reservation);
        return {
          ...record,
          reservations,
          retired: true,
          retiredAt: record.retiredAt ?? retiredAt,
          retirementReason: record.retirementReason ?? reason,
          ...(record.binding
            ? { binding: { ...record.binding, status: "disabled", disabledAt: record.binding.disabledAt ?? retiredAt } }
            : {}),
          updatedAt: retiredAt,
        };
      });
      const nextMemories = memories.filter((item) =>
        !(item?.accountId === accountId && specialistIds.has(item.specialistId)));
      const nextWorkspaces = workspaces.filter((item) =>
        !(item?.accountId === accountId && specialistIds.has(item.specialistId)));

      acknowledgement = {
        retired: true,
        bindingDisabled: true,
        privateMemoryPurged: true,
        privateWorkspacePurged: true,
        accountId,
        taskId: binding.taskId,
        traceId: binding.traceId,
        executionRunId: binding.executionRunId,
        executionSessionId,
        specialistIds: [...specialistIds],
        interruptedReservationCount: matching.reduce((count, record) =>
          count + record.reservations.filter((reservation) => reservation.status === "reserved").length, 0),
      };
      return {
        ...state,
        taskScopedSpecialists: nextRecords,
        taskScopedSpecialistMemory: nextMemories,
        taskScopedSpecialistWorkspaces: nextWorkspaces,
      };
    });
    if (!acknowledgement) throw new Error("Former-owner specialist cleanup was not durably acknowledged in local storage.");
    return acknowledgement;
  }

  return Object.freeze({
    specialists: Object.freeze({
      load: loadSpecialist,
      listActive: listActiveSpecialists,
      reserveSpecialist,
      persistBinding,
      reserveToolInvocation,
      recordToolInvocation,
      recordRiskReview,
      disableBinding,
      retire: (input) => retireSpecialistRecord(input, true),
      retireSpecialist: async (input) => retireSpecialistRecord({
        ...input,
        accountId: input.accountId ?? await currentAccount(),
      }, false),
      retireAfterOwnerSwitch,
    }),
    memory: Object.freeze({
      read: (input) => readPrivate(input, "memory"),
      append: (input) => appendPrivate(input, "memory"),
      purge: (input) => purgePrivate(input, "memory"),
    }),
    workspaces: Object.freeze({
      load: (input) => readPrivate(input, "workspace"),
      append: (input) => appendPrivate(input, "workspace"),
      purge: (input) => purgePrivate(input, "workspace"),
    }),
  });
}
