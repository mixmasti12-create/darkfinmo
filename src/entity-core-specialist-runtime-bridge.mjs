import { validateEntityCoreTaskScopedSpecialist } from "./entity-core-specialist-factory.mjs";

export const ENTITY_CORE_SPECIALIST_EXECUTOR_PREFIX = "entity-core-specialist:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_REGISTERED_TOOL_CONTRACTS = 40;
const MAX_TOOL_INPUT_BYTES = 8_000;
const MAX_TOOL_RESULT_BYTES = 16_000;
const MAX_MEMORY_ITEMS = 8;
const MAX_MEMORY_ENTRY_BYTES = 2_000;
const MAX_WORKSPACE_ENTRIES = 3;
const MAX_WORKSPACE_ENTRY_BYTES = 4_000;

function requiredText(value, field, max = 180) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) throw new Error(field + " must contain 1 to " + max + " characters.");
  return result;
}

function cloneJson(value, field, maxBytes) {
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { throw new Error(field + " must be serialisable JSON."); }
  if (typeof encoded !== "string" || new TextEncoder().encode(encoded).byteLength > maxBytes) {
    throw new Error(field + " exceeds its runtime byte limit.");
  }
  try { return JSON.parse(encoded); }
  catch { throw new Error(field + " must be valid JSON."); }
}

function object(value, field, maxBytes) {
  const result = cloneJson(value, field, maxBytes);
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error(field + " must be a structured object.");
  }
  return result;
}

function idList(value, field, max = 20) {
  if (!Array.isArray(value) || value.length > max) throw new Error(field + " must be a bounded array.");
  const result = value.map((item, index) => requiredText(item, field + "[" + index + "]", 180));
  if (new Set(result).size !== result.length) throw new Error(field + " cannot contain duplicate IDs.");
  return result;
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
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")).join("");
}

function bytes(value) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function matchesBinding(specialist, task) {
  return specialist.taskBinding.taskId === task.taskId
    && specialist.taskBinding.traceId === task.traceId
    && specialist.taskBinding.executionRunId === task.executionRunId;
}

function executorIdFor(specialistId) {
  return ENTITY_CORE_SPECIALIST_EXECUTOR_PREFIX + requiredText(specialistId, "Specialist ID", 150);
}

function normalizeContract(value, specialist) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const toolId = typeof value.toolId === "string" ? value.toolId.trim() : "";
  const contractId = typeof value.contractId === "string" ? value.contractId.trim() : "";
  const capabilityId = typeof value.capabilityId === "string" ? value.capabilityId.trim() : "";
  const registrationStatus = value.registrationStatus;
  if (!toolId || toolId.length > 120 || contractId !== "entity-core:" + toolId
    || !specialist.capabilityIds.includes(capabilityId)
    || value.runtime !== "entity-core"
    || value.executable !== true
    || !["enabled", "session-only"].includes(registrationStatus)) return null;
  let permissionKeys;
  try { permissionKeys = idList(value.permissionKeys, "Tool permission keys", 12); }
  catch { return null; }
  if (!permissionKeys.length || permissionKeys.some((key) => !specialist.permissionCeiling.includes(key))) return null;
  return Object.freeze({
    contractId,
    toolId,
    capabilityId,
    permissionKeys: Object.freeze(permissionKeys),
    registrationStatus,
    executable: true,
    inputContractId: requiredText(value.inputContractId, "Tool input contract ID", 180),
    outputContractId: requiredText(value.outputContractId, "Tool output contract ID", 180),
    executorId: requiredText(value.executorId, "Tool executor ID", 180),
    dataBoundary: requiredText(value.dataBoundary, "Tool data boundary", 240),
  });
}

function normalizeToolContracts(rows, specialist) {
  if (!Array.isArray(rows) || rows.length > MAX_REGISTERED_TOOL_CONTRACTS) {
    throw new Error("The host tool registry returned an invalid contract list.");
  }
  const normalized = [];
  const ids = new Set();
  for (const row of rows) {
    const contract = normalizeContract(row, specialist);
    if (!contract) continue;
    if (ids.has(contract.contractId)) throw new Error("The host tool registry returned a duplicate contract ID.");
    ids.add(contract.contractId);
    normalized.push(contract);
  }
  if (!normalized.length) throw new Error("No executable host tool is registered within this specialist's reviewed capability and permission ceiling.");
  return normalized;
}

function normalizePlan(value, allowedContracts, specialist) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Specialist planning adapter returned an invalid plan.");
  }
  const summary = requiredText(value.summary, "Specialist work plan summary", 500);
  if (!Array.isArray(value.toolCalls) || value.toolCalls.length < 1
    || value.toolCalls.length > specialist.resourceLimits.maxToolInvocations) {
    throw new Error("Specialist plan must request at least one tool call and remain within its invocation budget.");
  }
  const calls = value.toolCalls.map((call, index) => {
    if (!call || typeof call !== "object" || Array.isArray(call)) {
      throw new Error("Specialist tool call " + (index + 1) + " is invalid.");
    }
    const contractId = requiredText(call.toolContractId, "Specialist tool contract ID", 180);
    if (!allowedContracts.has(contractId)) {
      throw new Error("Specialist plan selected a tool outside its host-bound allowlist.");
    }
    return {
      toolContractId: contractId,
      input: object(call.input, "Specialist tool input", MAX_TOOL_INPUT_BYTES),
    };
  });
  return { summary, toolCalls: calls };
}

function normalizeMemoryEntries(value, allowedEvidenceRefs) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 6) throw new Error("Specialist memory proposals exceeded their limit.");
  return value.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Specialist memory entry " + (index + 1) + " is invalid.");
    }
    const evidenceRefs = idList(item.evidenceRefs ?? [], "Specialist memory evidence references", 8);
    if (evidenceRefs.some((reference) => !allowedEvidenceRefs.has(reference))) {
      throw new Error("Specialist memory may reference only recorded tool receipts.");
    }
    const entry = {
      title: requiredText(item.title, "Specialist memory title", 120),
      content: requiredText(item.content, "Specialist memory content", 1_000),
      source: requiredText(item.source ?? "specialist-task", "Specialist memory source", 100),
      evidenceRefs,
    };
    if (bytes(entry) > MAX_MEMORY_ENTRY_BYTES) throw new Error("Specialist memory entry exceeds its byte limit.");
    return entry;
  });
}

function normalizeWorkspaceEntries(value, allowedEvidenceRefs) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_WORKSPACE_ENTRIES) {
    throw new Error("Specialist workspace proposals exceeded their limit.");
  }
  return value.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Specialist workspace entry " + (index + 1) + " is invalid.");
    }
    const evidenceRefs = idList(item.evidenceRefs ?? [], "Specialist workspace evidence references", 8);
    if (evidenceRefs.some((reference) => !allowedEvidenceRefs.has(reference))) {
      throw new Error("Specialist workspace may reference only recorded tool receipts.");
    }
    const entry = {
      title: requiredText(item.title, "Specialist workspace title", 120),
      content: requiredText(item.content, "Specialist workspace content", 2_500),
      evidenceRefs,
    };
    if (bytes(entry) > MAX_WORKSPACE_ENTRY_BYTES) throw new Error("Specialist workspace entry exceeds its byte limit.");
    return entry;
  });
}

function createBoundedSignal(parentSignal, timeoutMs) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parentSignal.reason ?? new Error("Parent task was cancelled."));
  if (parentSignal?.aborted) abortFromParent();
  else parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Specialist execution wall-time budget expired.")), timeoutMs);
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", abortFromParent);
    },
  };
}

/**
 * Binds a reviewed task-scoped specialist definition to live Entity Core tools.
 * All persistence, permission, tool execution, memory, workspace and Risk review
 * adapters are host-owned. The bridge never grants a permission or creates a
 * permanent employee identity.
 */
export function createEntityCoreSpecialistRuntimeBridge(options = {}) {
  const requiredFunctions = [
    ["getAuthenticatedAccountId", options.getAuthenticatedAccountId],
    ["listToolContracts", options.tools?.listContracts],
    ["invokeTool", options.tools?.invoke],
    ["authorizeToolInvocation", options.authorizeToolInvocation],
    ["plan", options.plan],
    ["synthesize", options.synthesize],
    ["load specialist", options.specialists?.load],
    ["list active specialists", options.specialists?.listActive],
    ["persist binding", options.specialists?.persistBinding],
    ["reserve tool invocation", options.specialists?.reserveToolInvocation],
    ["record tool invocation", options.specialists?.recordToolInvocation],
    ["disable specialist runtime binding", options.specialists?.disableBinding],
    ["retire specialist", options.specialists?.retire],
    ["read private memory", options.memory?.read],
    ["append private memory", options.memory?.append],
    ["purge private memory", options.memory?.purge],
    ["load private workspace", options.workspaces?.load],
    ["append private workspace", options.workspaces?.append],
    ["purge private workspace", options.workspaces?.purge],
    ["Risk Auditor review", options.riskReview],
  ];
  for (const [label, fn] of requiredFunctions) {
    if (typeof fn !== "function") throw new Error("Specialist runtime bridge requires the host " + label + " adapter.");
  }
  const now = options.now ?? (() => new Date());
  const bindings = new Map();
  const attachedOrchestrators = new Map();

  async function accountId() {
    const value = await options.getAuthenticatedAccountId();
    if (typeof value !== "string" || !UUID.test(value)) {
      throw new Error("Task-scoped specialist execution requires a verified signed-in owner account.");
    }
    return value.toLowerCase();
  }

  function assertLive(specialist, signal, deadline) {
    if (signal?.aborted) throw new Error("Specialist execution was cancelled or exceeded its wall-time budget.");
    const current = now();
    if (!(current instanceof Date) || !Number.isFinite(current.getTime())) throw new Error("Specialist runtime clock is invalid.");
    if (current.getTime() >= deadline || current.getTime() >= Date.parse(specialist.lifecycle.expiresAt)) {
      throw new Error("Specialist execution exceeded its enforced lifetime or wall-time budget.");
    }
  }

  async function loadDefinition(specialistOrId, ownerAccountId) {
    // Treat the host's account-scoped durable record as authoritative. A
    // structurally valid caller-supplied object is never sufficient identity.
    const specialistId = typeof specialistOrId === "string"
      ? requiredText(specialistOrId, "Specialist ID", 150)
      : requiredText(specialistOrId?.specialistId, "Specialist ID", 150);
    const loaded = await options.specialists.load({ accountId: ownerAccountId, specialistId });
    if (!validateEntityCoreTaskScopedSpecialist(loaded) || loaded.specialistId !== specialistId) {
      throw new Error("Host persistence returned an invalid or mismatched task-scoped specialist identity.");
    }
    if (loaded.lifecycle.status !== "created" || loaded.permissionPolicy.permissionGrantStatus !== "not-granted"
      || loaded.executionBinding.enabled !== false || loaded.executionBinding.status !== "awaiting-host-runtime-binding") {
      throw new Error("Specialist identity is not eligible for a new host runtime binding.");
    }
    return deepFreeze(cloneJson(loaded, "Persisted specialist identity", 16_000));
  }

  async function getCurrentContracts(specialist, expectedContracts, expectedAccountId) {
    if (await accountId() !== expectedAccountId) throw new Error("Owner account changed before a specialist tool invocation.");
    const rows = await options.tools.listContracts({
      accountId: expectedAccountId,
      specialistId: specialist.specialistId,
      capabilityIds: [...specialist.capabilityIds],
    });
    if (await accountId() !== expectedAccountId) throw new Error("Owner account changed while the live tool registry was checked.");
    const current = normalizeToolContracts(rows, specialist);
    const currentById = new Map(current.map((item) => [item.contractId, item]));
    for (const expected of expectedContracts) {
      const refreshed = currentById.get(expected.contractId);
      if (!refreshed
        || refreshed.toolId !== expected.toolId
        || refreshed.capabilityId !== expected.capabilityId
        || refreshed.executorId !== expected.executorId
        || refreshed.inputContractId !== expected.inputContractId
        || refreshed.outputContractId !== expected.outputContractId
        || refreshed.registrationStatus !== expected.registrationStatus
        || refreshed.permissionKeys.length !== expected.permissionKeys.length
        || expected.permissionKeys.some((key) => !refreshed.permissionKeys.includes(key))) {
        throw new Error("A bound specialist tool contract changed or is no longer executable; execution was denied.");
      }
    }
    return currentById;
  }

  async function bind(specialistOrId) {
    const ownerAccountId = await accountId();
    const specialist = await loadDefinition(specialistOrId, ownerAccountId);
    const contractRows = await options.tools.listContracts({
      accountId: ownerAccountId,
      specialistId: specialist.specialistId,
      capabilityIds: [...specialist.capabilityIds],
    });
    if (await accountId() !== ownerAccountId) throw new Error("Owner account changed while specialist tools were being resolved.");
    const contracts = normalizeToolContracts(contractRows, specialist);
    const contractIds = contracts.map((item) => item.contractId);
    const expiry = Math.min(Date.parse(specialist.lifecycle.expiresAt),
      now().getTime() + specialist.resourceLimits.maxWallTimeMs);
    if (!Number.isFinite(expiry) || expiry <= now().getTime()) {
      throw new Error("Expired specialist identities cannot be bound to the runtime.");
    }
    if (await accountId() !== ownerAccountId) throw new Error("Owner account changed before the specialist binding was persisted.");
    const persisted = await options.specialists.persistBinding({
      accountId: ownerAccountId,
      specialistId: specialist.specialistId,
      taskBinding: { ...specialist.taskBinding },
      toolContractIds: contractIds,
      validUntil: new Date(expiry).toISOString(),
      requirePerInvocationAuthorization: true,
      requireIndependentRiskReview: true,
      requireTaskEphemeralMemory: true,
      requireTaskEphemeralWorkspace: true,
    });
    if (!persisted || persisted.persisted !== true
      || typeof persisted.bindingId !== "string" || !persisted.bindingId.trim()
      || persisted.accountId !== ownerAccountId
      || persisted.specialistId !== specialist.specialistId
      || persisted.taskId !== specialist.taskBinding.taskId
      || persisted.traceId !== specialist.taskBinding.traceId
      || persisted.executionRunId !== specialist.taskBinding.executionRunId
      || persisted.validUntil !== new Date(expiry).toISOString()
      || !Array.isArray(persisted.toolContractIds)
      || persisted.toolContractIds.length !== contractIds.length
      || persisted.toolContractIds.some((id, index) => id !== contractIds[index])) {
      throw new Error("The host did not durably confirm the exact specialist runtime binding; execution remains disabled.");
    }
    if (await accountId() !== ownerAccountId) throw new Error("Owner account changed while the specialist binding was being persisted.");
    const binding = Object.freeze({
      accountId: ownerAccountId,
      bindingId: persisted.bindingId,
      specialist,
      contracts: Object.freeze(contracts),
      executorId: executorIdFor(specialist.specialistId),
      validUntil: new Date(expiry).toISOString(),
    });
    bindings.set(specialist.specialistId, binding);
    return Object.freeze({
      specialistId: specialist.specialistId,
      executorId: binding.executorId,
      bindingId: binding.bindingId,
      toolContractIds: [...contractIds],
      validUntil: binding.validUntil,
    });
  }

  async function executeBinding(binding, input = {}) {
    const specialist = binding.specialist;
    if (bindings.get(specialist.specialistId) !== binding) {
      throw new Error("Specialist runtime binding was revoked or retired.");
    }
    const task = input.task;
    const step = input.step;
    if (!task || typeof task !== "object" || task.ownerId !== binding.accountId
      || !matchesBinding(specialist, task)) {
      throw new Error("Specialist execution does not match its authenticated owner, parent task, trace and run.");
    }
    if (!step || step.executorId !== binding.executorId || step.agentId !== specialist.supervisorAgentId) {
      throw new Error("Only the supervising Commander may dispatch this task-scoped specialist executor.");
    }
    if (await accountId() !== binding.accountId) throw new Error("Owner account changed after specialist binding.");
    if (bindings.get(specialist.specialistId) !== binding) {
      throw new Error("Specialist runtime binding was revoked or retired.");
    }
    const start = now();
    const deadline = Math.min(Date.parse(binding.validUntil),
      start.getTime() + specialist.resourceLimits.maxWallTimeMs);
    if (!(start instanceof Date) || !Number.isFinite(start.getTime()) || deadline <= start.getTime()) {
      throw new Error("Specialist runtime binding is expired.");
    }
    const bounded = createBoundedSignal(input.signal, deadline - start.getTime());
    const signal = bounded.signal;
    const assertExecutionActive = () => {
      assertLive(specialist, signal, deadline);
      if (bindings.get(specialist.specialistId) !== binding) {
        throw new Error("Specialist runtime binding was revoked or retired during execution.");
      }
    };
    let totalOutputBytes = 0;
    let memoryEntries = [];
    let workspaceEntries = [];
    try {
      assertExecutionActive();
      const memory = await options.memory.read({
        accountId: binding.accountId,
        specialistId: specialist.specialistId,
        taskBinding: { ...specialist.taskBinding },
        namespace: specialist.memoryPolicy.namespace,
        limit: MAX_MEMORY_ITEMS,
      });
      if (await accountId() !== binding.accountId) throw new Error("Owner account changed while specialist memory was being loaded.");
      if (!Array.isArray(memory) || memory.length > MAX_MEMORY_ITEMS) {
        throw new Error("Specialist memory adapter returned an invalid task-private memory set.");
      }
      const privateMemory = memory.map((item, index) => object(item, "Specialist private memory " + (index + 1), MAX_MEMORY_ENTRY_BYTES));
      const workspaceValue = await options.workspaces.load({
        accountId: binding.accountId,
        specialistId: specialist.specialistId,
        taskBinding: { ...specialist.taskBinding },
        namespace: specialist.workspacePolicy.namespace,
      });
      const workspace = object(workspaceValue, "Specialist private workspace", 12_000);
      if (await accountId() !== binding.accountId) throw new Error("Owner account changed while specialist workspace was being loaded.");
      assertExecutionActive();

      const allowed = new Map(binding.contracts.map((contract) => [contract.contractId, contract]));
      if (await accountId() !== binding.accountId) throw new Error("Owner account changed before specialist planning.");
      const plan = normalizePlan(await options.plan({
        specialist: object(specialist, "Specialist identity", 16_000),
        task: object(task, "Parent task", 20_000),
        step: object(step, "Specialist task step", 4_000),
        priorOutputs: cloneJson(input.priorOutputs ?? [], "Prior task outputs", 12_000),
        privateMemory,
        workspace,
        tools: binding.contracts.map((contract) => object(contract, "Specialist tool contract", 2_000)),
        signal,
      }), allowed, specialist);
      assertExecutionActive();

      const toolResults = [];
      const receipts = [];
      for (const call of plan.toolCalls) {
        assertExecutionActive();
        const expectedContract = allowed.get(call.toolContractId);
        if (!expectedContract) throw new Error("Specialist selected a tool outside its bound contract set.");
        let contract = (await getCurrentContracts(specialist, [expectedContract], binding.accountId)).get(call.toolContractId);
        if (!contract) throw new Error("Specialist selected a tool that is no longer registered.");
        const authorizationInput = {
          accountId: binding.accountId,
          operation: "specialist.tool.invoke",
          specialistId: specialist.specialistId,
          bindingId: binding.bindingId,
          taskBinding: { ...specialist.taskBinding },
          permissionKeys: [...contract.permissionKeys],
          toolContractId: contract.contractId,
          task: object(task, "Parent task", 20_000),
          step: object(step, "Specialist task step", 4_000),
          context: object(input.context ?? {}, "Specialist execution context", 8_000),
        };
        let permitted = false;
        try { permitted = await options.authorizeToolInvocation(authorizationInput) === true; }
        catch { permitted = false; }
        if (!permitted) throw new Error("Core authorization denied specialist tool " + contract.toolId + ".");
        assertExecutionActive();

        const reservation = await options.specialists.reserveToolInvocation({
          accountId: binding.accountId,
          specialistId: specialist.specialistId,
          bindingId: binding.bindingId,
          taskBinding: { ...specialist.taskBinding },
          toolContractId: contract.contractId,
          maxToolInvocations: specialist.resourceLimits.maxToolInvocations,
        });
        if (!reservation || reservation.accepted !== true || reservation.persisted !== true
          || reservation.accountId !== binding.accountId
          || reservation.specialistId !== specialist.specialistId
          || reservation.bindingId !== binding.bindingId
          || !Number.isSafeInteger(reservation.invocationCount)
          || reservation.invocationCount < 1
          || reservation.invocationCount > specialist.resourceLimits.maxToolInvocations) {
          throw new Error("Durable specialist invocation budget reservation failed; the tool was not executed.");
        }
        assertExecutionActive();
        // Recheck the allowlisted contract after the durable reservation too.
        // A tool may be disabled or narrowed while the reservation adapter awaits.
        contract = (await getCurrentContracts(specialist, [expectedContract], binding.accountId)).get(call.toolContractId);
        if (!contract) throw new Error("Specialist tool is no longer registered after budget reservation.");
        authorizationInput.permissionKeys = [...contract.permissionKeys];
        permitted = false;
        try { permitted = await options.authorizeToolInvocation(authorizationInput) === true; }
        catch { permitted = false; }
        if (!permitted) throw new Error("Core authorization was revoked before specialist tool invocation.");
        assertExecutionActive();

        let toolOutput;
        let invocationStatus = "succeeded";
        let toolError = null;
        try {
          toolOutput = object(await options.tools.invoke({
            accountId: binding.accountId,
            specialistId: specialist.specialistId,
            bindingId: binding.bindingId,
            specialist: object(specialist, "Specialist identity", 16_000),
            task: object(task, "Parent task", 20_000),
            step: object(step, "Specialist task step", 4_000),
            contract: object(contract, "Specialist tool contract", 2_000),
            input: cloneJson(call.input, "Specialist tool input", MAX_TOOL_INPUT_BYTES),
            signal,
          }), "Specialist tool output", MAX_TOOL_RESULT_BYTES);
          // A provider may ignore AbortSignal or resolve after the deadline.
          // Revalidate before creating any durable success receipt.
          assertExecutionActive();
          const outputBytes = bytes(toolOutput);
          totalOutputBytes += outputBytes;
          if (totalOutputBytes > specialist.resourceLimits.maxOutputBytes) {
            throw new Error("Specialist tool results exceeded the aggregate output byte budget.");
          }
        } catch (error) {
          invocationStatus = "failed";
          toolError = error instanceof Error ? error.message.slice(0, 240) : "Specialist tool failed.";
        }
        if (await accountId() !== binding.accountId) {
          throw new Error("Owner account changed while a specialist tool was executing; its result cannot be attached to another account.");
        }
        const recorded = await options.specialists.recordToolInvocation({
          accountId: binding.accountId,
          specialistId: specialist.specialistId,
          bindingId: binding.bindingId,
          taskBinding: { ...specialist.taskBinding },
          toolContractId: contract.contractId,
          invocationCount: reservation.invocationCount,
          status: invocationStatus,
          ...(invocationStatus === "succeeded" ? { output: toolOutput } : { error: toolError }),
        });
        if (!recorded || recorded.persisted !== true
          || recorded.accountId !== binding.accountId
          || recorded.specialistId !== specialist.specialistId
          || recorded.bindingId !== binding.bindingId
          || recorded.taskId !== task.taskId
          || recorded.traceId !== task.traceId
          || recorded.executionRunId !== task.executionRunId
          || recorded.toolContractId !== contract.contractId
          || typeof recorded.receiptId !== "string" || !recorded.receiptId.trim()) {
          throw new Error("A specialist tool invocation lacks its exact durable task-bound receipt.");
        }
        if (recorded.invocationCount !== reservation.invocationCount) {
          throw new Error("Specialist tool receipt does not match its durable invocation-budget reservation.");
        }
        if (invocationStatus !== "succeeded") {
          throw new Error("Specialist tool " + contract.toolId + " failed; its failure receipt was preserved.");
        }
        receipts.push(recorded);
        toolResults.push({
          toolContractId: contract.contractId,
          invocationReceiptId: recorded.receiptId,
          output: toolOutput,
        });
      }

      assertExecutionActive();
      if (await accountId() !== binding.accountId) throw new Error("Owner account changed before specialist synthesis.");
      const synthesized = await options.synthesize({
        specialist: object(specialist, "Specialist identity", 16_000),
        task: object(task, "Parent task", 20_000),
        step: object(step, "Specialist task step", 4_000),
        plan,
        toolResults: cloneJson(toolResults, "Specialist tool results", specialist.resourceLimits.maxOutputBytes),
        privateMemory,
        workspace,
        signal,
      });
      if (!synthesized || typeof synthesized !== "object" || Array.isArray(synthesized)) {
        throw new Error("Specialist synthesis adapter returned an invalid deliverable.");
      }
      for (const key of Object.keys(synthesized)) {
        if (!["summary", "result", "memoryEntries", "workspaceEntries"].includes(key)) {
          throw new Error("Specialist synthesis returned unsupported output field " + key + ".");
        }
      }
      const summary = requiredText(synthesized.summary, "Specialist deliverable summary", 800);
      const result = object(synthesized.result, "Specialist deliverable", specialist.resourceLimits.maxOutputBytes);
      const allowedEvidenceRefs = new Set(receipts.map((item) => item.receiptId));
      memoryEntries = normalizeMemoryEntries(synthesized.memoryEntries, allowedEvidenceRefs);
      workspaceEntries = normalizeWorkspaceEntries(synthesized.workspaceEntries, allowedEvidenceRefs);
      const proposed = { summary, result, memoryEntries, workspaceEntries };
      totalOutputBytes += bytes(proposed);
      if (totalOutputBytes > specialist.resourceLimits.maxOutputBytes) {
        throw new Error("Specialist deliverable exceeded its aggregate output byte budget.");
      }

      assertExecutionActive();
      if (await accountId() !== binding.accountId) throw new Error("Owner account changed before specialist Risk review.");
      const deliverable = { summary, result };
      const deliverableHash = await sha256(stableJson(deliverable), "specialist deliverable");
      const toolInvocationReceiptIds = receipts.map((item) => item.receiptId);
      const review = await options.riskReview({
        accountId: binding.accountId,
        reviewerAgentId: specialist.requiredReviewerAgentId,
        specialistId: specialist.specialistId,
        bindingId: binding.bindingId,
        taskBinding: { ...specialist.taskBinding },
        task: object(task, "Parent task", 20_000),
        step: object(step, "Specialist task step", 4_000),
        specialist: object(specialist, "Specialist identity", 16_000),
        plan,
        toolResults: cloneJson(toolResults, "Specialist tool results", specialist.resourceLimits.maxOutputBytes),
        toolInvocationReceiptIds,
        deliverable,
        deliverableHash,
      });
      const reviewReceiptsMatch = Array.isArray(review?.toolInvocationReceiptIds)
        && review.toolInvocationReceiptIds.length === toolInvocationReceiptIds.length
        && review.toolInvocationReceiptIds.every((receiptId, index) => receiptId === toolInvocationReceiptIds[index]);
      const reviewShapeValid = Boolean(review)
        && review.persisted === true
        && review.reviewerAgentId === "risk-auditor"
        && typeof review.passed === "boolean"
        && review.status === (review.passed ? "passed" : "failed")
        && review.accountId === binding.accountId
        && review.taskId === task.taskId && review.traceId === task.traceId
        && review.executionRunId === task.executionRunId
        && review.specialistId === specialist.specialistId
        && review.bindingId === binding.bindingId
        && review.deliverableHash === deliverableHash
        && SHA256_DIGEST.test(review.reviewOutputHash ?? "")
        && reviewReceiptsMatch
        && typeof review.receiptId === "string" && Boolean(review.receiptId.trim());
      if (!reviewShapeValid) {
        throw new Error("Risk Auditor did not persist a digest-bound review receipt for the exact specialist deliverable and tool receipts.");
      }
      if (!review.passed) {
        throw new Error("Risk Auditor vetoed the specialist deliverable; its failed review receipt was durably recorded.");
      }
      assertExecutionActive();

      if (await accountId() !== binding.accountId) throw new Error("Owner account changed before reviewed specialist output was stored.");
      if (memoryEntries.length) {
        const saved = await options.memory.append({
          accountId: binding.accountId,
          specialistId: specialist.specialistId,
          taskBinding: { ...specialist.taskBinding },
          namespace: specialist.memoryPolicy.namespace,
          entries: memoryEntries,
          evidenceRefs: receipts.map((item) => item.receiptId),
        });
        if (await accountId() !== binding.accountId) throw new Error("Owner account changed during specialist private-memory persistence.");
        if (!saved || saved.persisted !== true || saved.accountId !== binding.accountId
          || saved.specialistId !== specialist.specialistId
          || saved.taskId !== task.taskId || saved.traceId !== task.traceId
          || saved.executionRunId !== task.executionRunId
          || saved.namespace !== specialist.memoryPolicy.namespace) {
          throw new Error("Specialist private memory write lacks its exact durable namespace receipt.");
        }
      }
      if (workspaceEntries.length) {
        const saved = await options.workspaces.append({
          accountId: binding.accountId,
          specialistId: specialist.specialistId,
          taskBinding: { ...specialist.taskBinding },
          namespace: specialist.workspacePolicy.namespace,
          stepId: step.stepId,
          entries: workspaceEntries,
          evidenceRefs: receipts.map((item) => item.receiptId),
        });
        if (await accountId() !== binding.accountId) throw new Error("Owner account changed during specialist workspace persistence.");
        if (!saved || saved.persisted !== true || saved.accountId !== binding.accountId
          || saved.specialistId !== specialist.specialistId
          || saved.taskId !== task.taskId || saved.traceId !== task.traceId
          || saved.executionRunId !== task.executionRunId
          || saved.namespace !== specialist.workspacePolicy.namespace) {
          throw new Error("Specialist private workspace write lacks its exact durable namespace receipt.");
        }
      }
      assertExecutionActive();
      return {
        summary,
        result,
        specialistId: specialist.specialistId,
        executionBindingReceiptId: binding.bindingId,
        toolInvocationReceiptIds: receipts.map((item) => item.receiptId),
        riskReviewReceiptId: review.receiptId,
        riskReviewOutputHash: review.reviewOutputHash,
        evidenceRefs: receipts.map((item) => item.receiptId),
      };
    } finally {
      bounded.cleanup();
    }
  }

  function registrationFor(binding) {
    const executor = (input) => executeBinding(binding, input);
    return Object.freeze({
      specialistId: binding.specialist.specialistId,
      executorId: binding.executorId,
      bindingId: binding.bindingId,
      toolContractIds: binding.contracts.map((contract) => contract.contractId),
      validUntil: binding.validUntil,
      executor,
    });
  }

  async function register(specialistOrId) {
    const specialistId = typeof specialistOrId === "string"
      ? requiredText(specialistOrId, "Specialist ID", 150)
      : requiredText(specialistOrId?.specialistId, "Specialist ID", 150);
    const existing = bindings.get(specialistId);
    if (existing) {
      if (await accountId() !== existing.accountId) throw new Error("Owner account changed after specialist binding.");
      return registrationFor(existing);
    }
    const result = await bind(specialistOrId);
    return registrationFor(bindings.get(result.specialistId));
  }

  async function registerWithOrchestrator(orchestrator, specialistOrId) {
    if (!orchestrator || typeof orchestrator.registerExecutor !== "function"
      || typeof orchestrator.unregisterExecutor !== "function"
      || typeof orchestrator.getExecutorIds !== "function") {
      throw new Error("Specialist orchestrator integration requires register, unregister and executor-list methods.");
    }
    const requestedSpecialistId = typeof specialistOrId === "string"
      ? requiredText(specialistOrId, "Specialist ID", 150)
      : requiredText(specialistOrId?.specialistId, "Specialist ID", 150);
    const expectedExecutorId = executorIdFor(requestedSpecialistId);
    const existingIds = orchestrator.getExecutorIds();
    if (!Array.isArray(existingIds)) throw new Error("Universal Entity Core orchestrator returned an invalid executor registry.");
    if (existingIds.includes(expectedExecutorId)) {
      throw new Error("The specialist executor ID is already occupied in this orchestrator.");
    }
    const registration = await register(specialistOrId);
    const registeredId = orchestrator.registerExecutor(registration.executorId, registration.executor);
    if (registeredId !== registration.executorId || !orchestrator.getExecutorIds().includes(registration.executorId)) {
      throw new Error("Universal Entity Core orchestrator did not confirm the specialist executor registration.");
    }
    const attached = attachedOrchestrators.get(registration.specialistId) ?? new Set();
    attached.add(orchestrator);
    attachedOrchestrators.set(registration.specialistId, attached);
    return Object.freeze({ ...registration, registeredWithOrchestrator: true });
  }

  function detachRuntimeRegistration(specialistId) {
    const attached = attachedOrchestrators.get(specialistId);
    if (attached) {
      for (const orchestrator of attached) {
        try { orchestrator.unregisterExecutor(executorIdFor(specialistId)); }
        catch { /* Durable revocation already prevents tool execution. */ }
      }
      attachedOrchestrators.delete(specialistId);
    }
    bindings.delete(specialistId);
  }

  async function retire(specialistIdInput, reasonInput) {
    const specialistId = requiredText(specialistIdInput, "Specialist ID", 150);
    const reason = requiredText(reasonInput, "Specialist retirement reason", 40);
    if (!["completed", "failed", "cancelled", "expired"].includes(reason)) {
      throw new Error("Specialist retirement reason is not permitted.");
    }
    const ownerAccountId = await accountId();
    const active = await options.specialists.load({ accountId: ownerAccountId, specialistId });
    if (!validateEntityCoreTaskScopedSpecialist(active) || active.specialistId !== specialistId) {
      throw new Error("Specialist retirement requires the exact persisted, owner-scoped specialist identity.");
    }
    if (reason === "expired" && now().getTime() < Date.parse(active.lifecycle.expiresAt)) {
      throw new Error("A specialist cannot be retired as expired before its expiry time.");
    }
    const disabled = await options.specialists.disableBinding({
      accountId: ownerAccountId,
      specialistId,
      taskBinding: { ...active.taskBinding },
      requireFutureInvocationRevocation: true,
      requireNoInFlightExecutions: true,
    });
    if (!disabled || disabled.disabled !== true || disabled.noInFlightExecutions !== true
      || disabled.accountId !== ownerAccountId || disabled.specialistId !== specialistId
      || disabled.taskId !== active.taskBinding.taskId
      || disabled.traceId !== active.taskBinding.traceId
      || disabled.executionRunId !== active.taskBinding.executionRunId) {
      throw new Error("Specialist retirement cannot purge private data until its exact runtime binding is revoked and in-flight work is fenced.");
    }
    // Stop new calls through this process immediately; a failed purge is
    // retriable by specialist ID but does not leave an executable local callback.
    detachRuntimeRegistration(specialistId);
    const memoryPurge = await options.memory.purge({
      accountId: ownerAccountId,
      specialistId,
      taskBinding: { ...active.taskBinding },
      namespace: active.memoryPolicy.namespace,
      requirePurgeConfirmation: true,
    });
    if (!memoryPurge || memoryPurge.purged !== true
      || memoryPurge.accountId !== ownerAccountId || memoryPurge.specialistId !== specialistId
      || memoryPurge.taskId !== active.taskBinding.taskId
      || memoryPurge.traceId !== active.taskBinding.traceId
      || memoryPurge.executionRunId !== active.taskBinding.executionRunId
      || memoryPurge.namespace !== active.memoryPolicy.namespace) {
      throw new Error("Specialist retirement cannot continue without confirmed private-memory purge.");
    }
    const workspacePurge = await options.workspaces.purge({
      accountId: ownerAccountId,
      specialistId,
      taskBinding: { ...active.taskBinding },
      namespace: active.workspacePolicy.namespace,
      requirePurgeConfirmation: true,
    });
    if (!workspacePurge || workspacePurge.purged !== true
      || workspacePurge.accountId !== ownerAccountId || workspacePurge.specialistId !== specialistId
      || workspacePurge.taskId !== active.taskBinding.taskId
      || workspacePurge.traceId !== active.taskBinding.traceId
      || workspacePurge.executionRunId !== active.taskBinding.executionRunId
      || workspacePurge.namespace !== active.workspacePolicy.namespace) {
      throw new Error("Specialist retirement cannot continue without confirmed private-workspace purge.");
    }
    const retired = await options.specialists.retire({
      accountId: ownerAccountId,
      specialistId,
      taskBinding: { ...active.taskBinding },
      reason,
      disableRuntimeBinding: true,
      purgePrivateMemory: true,
      purgePrivateWorkspace: true,
      requirePurgeConfirmation: true,
    });
    if (!retired || retired.retired !== true || retired.bindingDisabled !== true
      || retired.privateMemoryPurged !== true || retired.privateWorkspacePurged !== true
      || retired.accountId !== ownerAccountId
      || retired.specialistId !== specialistId
      || retired.taskId !== active.taskBinding.taskId
      || retired.traceId !== active.taskBinding.traceId
      || retired.executionRunId !== active.taskBinding.executionRunId) {
      throw new Error("Specialist retirement remains incomplete until binding and both private stores are confirmed purged.");
    }
    if (await accountId() !== ownerAccountId) throw new Error("Owner account changed during specialist retirement.");
    detachRuntimeRegistration(specialistId);
    return Object.freeze({ specialistId, retired: true, reason });
  }

  async function retireForTask(taskIdInput, reasonInput) {
    const taskId = requiredText(taskIdInput, "Parent task ID", 120);
    const reason = requiredText(reasonInput, "Specialist retirement reason", 40);
    if (!["completed", "failed", "cancelled"].includes(reason)) {
      throw new Error("Parent task closeout requires a completed, failed or cancelled disposition.");
    }
    const ownerAccountId = await accountId();
    const active = await options.specialists.listActive({ accountId: ownerAccountId, taskId });
    if (!Array.isArray(active) || active.length > 3) {
      throw new Error("Host persistence returned an invalid active specialist set for the parent task.");
    }
    const results = [];
    for (const specialist of active) {
      if (!validateEntityCoreTaskScopedSpecialist(specialist) || specialist.taskBinding.taskId !== taskId) {
        throw new Error("Parent task closeout found a mismatched or invalid specialist identity.");
      }
      results.push(await retire(specialist.specialistId, reason));
    }
    return results;
  }

  /**
   * Revoke and purge temporary specialists after their original task has
   * settled but the browser session now belongs to a different account.
   * The host adapter is deletion-only and must prove the original task/run
   * and execution-session lineage before any local state is changed.
   */
  async function retireForTaskAfterOwnerSwitch(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new TypeError("Former-owner specialist closeout requires a structured input.");
    }
    const ownerAccountId = requiredText(input.accountId, "Former owner account ID", 80).toLowerCase();
    if (!UUID.test(ownerAccountId)) throw new Error("Former owner account ID must be a canonical UUID.");
    const taskBinding = input.taskBinding;
    if (!taskBinding || typeof taskBinding !== "object" || Array.isArray(taskBinding)) {
      throw new Error("Former-owner closeout requires the exact original task binding.");
    }
    const binding = {
      taskId: requiredText(taskBinding.taskId, "Parent task ID", 120),
      traceId: requiredText(taskBinding.traceId, "Parent trace ID", 120),
      executionRunId: requiredText(taskBinding.executionRunId, "Parent execution-run ID", 180),
    };
    const executionSessionId = requiredText(input.executionSessionId, "Original execution session ID", 120);
    const reason = requiredText(input.reason, "Specialist retirement reason", 40);
    if (!["completed", "failed", "cancelled"].includes(reason)) {
      throw new Error("Former-owner closeout requires a completed, failed or cancelled task disposition.");
    }
    if (typeof options.specialists.retireAfterOwnerSwitch !== "function") {
      throw new Error("The local specialist store does not support former-owner cleanup; no fallback mutation was attempted.");
    }

    const receipt = await options.specialists.retireAfterOwnerSwitch({
      accountId: ownerAccountId,
      taskBinding: binding,
      executionSessionId,
      reason,
      requireTerminalTask: true,
      requireDifferentAuthenticatedAccount: true,
      requireLocalOnlyCleanup: true,
    });
    if (!receipt || receipt.retired !== true || receipt.bindingDisabled !== true
      || receipt.privateMemoryPurged !== true || receipt.privateWorkspacePurged !== true
      || receipt.accountId !== ownerAccountId
      || receipt.taskId !== binding.taskId
      || receipt.traceId !== binding.traceId
      || receipt.executionRunId !== binding.executionRunId
      || receipt.executionSessionId !== executionSessionId
      || !Array.isArray(receipt.specialistIds)
      || receipt.specialistIds.length > 500
      || receipt.specialistIds.some((id) => typeof id !== "string" || !id.trim())
      || new Set(receipt.specialistIds).size !== receipt.specialistIds.length
      || !Number.isSafeInteger(receipt.interruptedReservationCount)
      || receipt.interruptedReservationCount < 0) {
      throw new Error("The local host did not confirm exact former-owner task cleanup, binding revocation and both private-store purges.");
    }
    for (const specialistId of receipt.specialistIds) {
      const activeBinding = bindings.get(specialistId);
      if (activeBinding && (activeBinding.accountId !== ownerAccountId
        || !matchesBinding(activeBinding.specialist, binding))) {
        throw new Error("Former-owner cleanup returned a specialist ID bound to a different owner or task.");
      }
    }
    for (const specialistId of receipt.specialistIds) detachRuntimeRegistration(specialistId);
    return Object.freeze({
      retired: true,
      bindingDisabled: true,
      privateMemoryPurged: true,
      privateWorkspacePurged: true,
      accountId: ownerAccountId,
      taskId: binding.taskId,
      traceId: binding.traceId,
      executionRunId: binding.executionRunId,
      executionSessionId,
      specialistIds: [...receipt.specialistIds],
      interruptedReservationCount: receipt.interruptedReservationCount,
    });
  }

  async function retireExpired() {
    const ownerAccountId = await accountId();
    const active = await options.specialists.listActive({ accountId: ownerAccountId });
    if (!Array.isArray(active) || active.length > 500) {
      throw new Error("Host persistence returned an invalid active specialist set for expiry processing.");
    }
    if (active.some((item) => !validateEntityCoreTaskScopedSpecialist(item))) {
      throw new Error("Expiry processing found a malformed active specialist identity; no record was silently skipped.");
    }
    const current = now().getTime();
    const expired = active.filter((item) => current >= Date.parse(item.lifecycle.expiresAt));
    const results = [];
    for (const specialist of expired) results.push(await retire(specialist.specialistId, "expired"));
    return results;
  }

  return Object.freeze({
    register,
    registerWithOrchestrator,
    retire,
    retireForTask,
    retireForTaskAfterOwnerSwitch,
    retireExpired,
    getExecutors() {
      return Object.fromEntries([...bindings.entries()].map(([specialistId, binding]) => [
        executorIdFor(specialistId), (input) => executeBinding(binding, input),
      ]));
    },
    getExecutorIds() {
      return [...bindings.keys()].map(executorIdFor).sort();
    },
  });
}
