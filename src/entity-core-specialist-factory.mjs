/**
 * Bounded Entity Core task-scoped specialist factory.
 *
 * This module issues reviewed specialist definitions only. It deliberately
 * does not execute tools, grant permissions or extend the six canonical agent
 * identities. Host integration must bind the definition to registered tools,
 * re-authorize every invocation and persist isolated memory/workspace records.
 */

const CORE_SUPERVISOR = "commander";
const CORE_REVIEWER = "risk-auditor";
const MAX_ACTIVE_SPECIALISTS_PER_TASK = 3;
const MAX_SPECIALIST_LIFETIME_MS = 15 * 60 * 1000;
const MAX_OBJECTIVE_CHARS = 600;
const MAX_SCOPE_CHARS = 1_000;

const TEMPLATE_ROWS = [
  {
    templateId: "public-source-domain-researcher.v1",
    templateVersion: 1,
    displayName: "Public-source domain researcher",
    specialty: "Narrow domain research using permitted public sources and evidence comparison.",
    skillIds: ["general.public-web-research"],
    capabilityIds: ["general.public-web-research"],
    permissionCeiling: ["entity.research.read", "entity.evidence.record"],
    dataBoundary: "Public information only. No private accounts, credentials, paywall bypass, source-term evasion or claim-truth assertion.",
    maxToolInvocations: 6,
    maxWallTimeMs: 180_000,
    maxOutputBytes: 12_000,
    maxLifetimeMs: MAX_SPECIALIST_LIFETIME_MS,
  },
  {
    templateId: "structured-data-methods-analyst.v1",
    templateVersion: 1,
    displayName: "Structured-data methods analyst",
    specialty: "Task-scoped analysis of owner-selected tabular documents and reproducible transformations.",
    skillIds: ["general.local-document-analysis"],
    capabilityIds: ["general.local-document-analysis"],
    permissionCeiling: ["entity.document.read", "entity.analysis.calculate"],
    dataBoundary: "Only files explicitly selected for this task. No shell execution, external upload, file-system traversal or data redistribution.",
    maxToolInvocations: 4,
    maxWallTimeMs: 150_000,
    maxOutputBytes: 12_000,
    maxLifetimeMs: MAX_SPECIALIST_LIFETIME_MS,
  },
  {
    templateId: "software-quality-reviewer.v1",
    templateVersion: 1,
    displayName: "Software quality reviewer",
    specialty: "Read-only code-quality and design review against a user-supplied task scope.",
    skillIds: ["general.coding-assistance"],
    capabilityIds: ["general.coding-assistance"],
    permissionCeiling: ["entity.document.read", "entity.analysis.calculate"],
    dataBoundary: "User-supplied source text only. No code execution, shell access, repository writes, commits, deployments, secrets or credential access.",
    maxToolInvocations: 3,
    maxWallTimeMs: 120_000,
    maxOutputBytes: 8_000,
    maxLifetimeMs: 10 * 60 * 1000,
  },
  {
    templateId: "accessibility-evidence-reviewer.v1",
    templateVersion: 1,
    displayName: "Accessibility evidence reviewer",
    specialty: "Review of supplied interaction observations for accessibility and usability risks.",
    skillIds: ["general.first-party-experience-review"],
    capabilityIds: ["general.first-party-experience-review"],
    permissionCeiling: ["entity.experience.review"],
    dataBoundary: "User-supplied observations only. No live-site telemetry, screenshots, automated WCAG certification or production UI changes.",
    maxToolInvocations: 3,
    maxWallTimeMs: 90_000,
    maxOutputBytes: 8_000,
    maxLifetimeMs: 10 * 60 * 1000,
  },
];

const TEMPLATE_BY_ID = new Map(TEMPLATE_ROWS.map((row) => [row.templateId, row]));
const FORBIDDEN_INPUT_KEYS = new Set([
  "agentId",
  "canonicalAgentId",
  "supervisorAgentId",
  "reviewerAgentId",
  "permissionKeys",
  "permissions",
  "toolIds",
  "toolContractIds",
  "executorIds",
  "parentSpecialistId",
  "canSpawnSpecialists",
  "canGrantPermissions",
  "expiresAt",
  "memoryNamespace",
  "workspaceNamespace",
]);

function cleanText(value, field, max) {
  if (typeof value !== "string") throw new TypeError(field + " must be text.");
  const result = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!result || result.length > max) {
    throw new Error(field + " must contain 1 to " + max + " characters.");
  }
  return result;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const entry of Object.values(value)) deepFreeze(entry);
  return Object.freeze(value);
}

function defaultId(prefix) {
  if (globalThis.crypto?.randomUUID) return prefix + "_" + globalThis.crypto.randomUUID();
  defaultId.counter = (defaultId.counter ?? 0) + 1;
  return prefix + "_" + Date.now().toString(36) + "_" + defaultId.counter.toString(36);
}

function normalizeSelectedIds(value, allowed, field) {
  const selected = value === undefined ? [...allowed] : value;
  if (!Array.isArray(selected) || selected.length < 1 || selected.length > allowed.length) {
    throw new Error(field + " must select one or more capabilities from the reviewed template.");
  }
  const unique = [...new Set(selected.map((item) => cleanText(item, field + " item", 120)))];
  if (unique.length !== selected.length) throw new Error(field + " cannot contain duplicates.");
  const outside = unique.filter((item) => !allowed.includes(item));
  if (outside.length) throw new Error(field + " exceeds the reviewed template: " + outside.join(", ") + ".");
  return unique;
}

function normalizeLimit(value, fallback, maximum, field) {
  const selected = value === undefined ? fallback : value;
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > maximum) {
    throw new RangeError(field + " must be a positive integer within the reviewed template limit (" + maximum + ").");
  }
  return selected;
}

function normalizeTaskBinding(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Specialist creation requires a canonical parent task binding.");
  }
  return {
    taskId: cleanText(value.taskId, "Parent task ID", 120),
    traceId: cleanText(value.traceId, "Parent trace ID", 120),
    executionRunId: cleanText(value.executionRunId, "Parent execution-run ID", 180),
  };
}

function assertNoIdentityOrAuthorityOverrides(input) {
  const attempted = Object.keys(input).filter((key) => FORBIDDEN_INPUT_KEYS.has(key));
  if (attempted.length) {
    throw new Error("Specialist callers cannot set identity, permission, tool, supervisor, reviewer, delegation or lifecycle authority fields: " + attempted.join(", ") + ".");
  }
}

function normalizeLimits(value, template) {
  if (value === undefined) value = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Specialist resource limits must be an object.");
  }
  const allowed = new Set(["maxToolInvocations", "maxWallTimeMs", "maxOutputBytes", "maxLifetimeMs"]);
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length) throw new Error("Unknown specialist resource limits: " + unknown.join(", ") + ".");
  return {
    maxToolInvocations: normalizeLimit(value.maxToolInvocations, template.maxToolInvocations, template.maxToolInvocations, "Maximum tool invocations"),
    maxWallTimeMs: normalizeLimit(value.maxWallTimeMs, template.maxWallTimeMs, template.maxWallTimeMs, "Maximum wall time"),
    maxOutputBytes: normalizeLimit(value.maxOutputBytes, template.maxOutputBytes, template.maxOutputBytes, "Maximum output bytes"),
    maxLifetimeMs: normalizeLimit(value.maxLifetimeMs, template.maxLifetimeMs, template.maxLifetimeMs, "Maximum specialist lifetime"),
  };
}

function availableIdSet(value, field) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error(field + " must return an explicit array of registered identifiers.");
  }
  return new Set(value);
}

export const ENTITY_CORE_SPECIALIST_FACTORY_LIMITS = Object.freeze({
  maxActiveSpecialistsPerTask: MAX_ACTIVE_SPECIALISTS_PER_TASK,
  maxLifetimeMs: MAX_SPECIALIST_LIFETIME_MS,
  maxObjectiveChars: MAX_OBJECTIVE_CHARS,
  maxScopeChars: MAX_SCOPE_CHARS,
});

export const ENTITY_CORE_SPECIALIST_TEMPLATE_IDS = Object.freeze(TEMPLATE_ROWS.map((row) => row.templateId));

export function listEntityCoreSpecialistTemplates() {
  return TEMPLATE_ROWS.map((row) => ({
    ...clone(row),
    skillIds: [...row.skillIds],
    capabilityIds: [...row.capabilityIds],
    permissionCeiling: [...row.permissionCeiling],
    supervisorAgentId: CORE_SUPERVISOR,
    requiredReviewerAgentId: CORE_REVIEWER,
    executionBindingRequired: true,
    permissionGrantStatus: "not-granted",
  }));
}

export function validateEntityCoreTaskScopedSpecialist(value) {
  try {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    if (value.schemaVersion !== 1 || value.identityKind !== "task-scoped-specialist") return false;
    if (Object.hasOwn(value, "agentId") || Object.hasOwn(value, "canonicalAgentId")) return false;
    const template = TEMPLATE_BY_ID.get(value.templateId);
    if (!template || value.templateVersion !== template.templateVersion) return false;
    const binding = normalizeTaskBinding(value.taskBinding);
    if (!binding.taskId || !binding.traceId || !binding.executionRunId) return false;
    if (value.supervisorAgentId !== CORE_SUPERVISOR || value.requiredReviewerAgentId !== CORE_REVIEWER) return false;
    if (!Array.isArray(value.skillIds) || value.skillIds.some((id) => !template.skillIds.includes(id))) return false;
    if (!Array.isArray(value.capabilityIds) || value.capabilityIds.some((id) => !template.capabilityIds.includes(id))) return false;
    if (JSON.stringify(value.permissionCeiling) !== JSON.stringify(template.permissionCeiling)) return false;
    if (value.executionBinding?.enabled !== false || value.executionBinding?.status !== "awaiting-host-runtime-binding") return false;
    if (!Array.isArray(value.executionBinding?.toolContractIds) || value.executionBinding.toolContractIds.length !== 0) return false;
    if (value.delegationPolicy?.canSpawnSpecialists !== false
      || value.delegationPolicy?.canGrantPermissions !== false
      || value.delegationPolicy?.canExpandScope !== false
      || value.delegationPolicy?.maxDepth !== 0) return false;
    if (value.memoryPolicy?.scope !== "task-ephemeral"
      || value.memoryPolicy?.crossEmployeeAccess !== false
      || value.memoryPolicy?.persistAfterExpiry !== false) return false;
    if (value.workspacePolicy?.scope !== "task-ephemeral"
      || value.workspacePolicy?.crossEmployeeAccess !== false
      || value.workspacePolicy?.persistAfterExpiry !== false) return false;
    const createdAt = Date.parse(value.lifecycle?.createdAt);
    const expiresAt = Date.parse(value.lifecycle?.expiresAt);
    if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt)
      || expiresAt <= createdAt || expiresAt - createdAt > template.maxLifetimeMs) return false;
    const limits = value.resourceLimits;
    if (!limits
      || !Number.isSafeInteger(limits.maxToolInvocations) || limits.maxToolInvocations < 1 || limits.maxToolInvocations > template.maxToolInvocations
      || !Number.isSafeInteger(limits.maxWallTimeMs) || limits.maxWallTimeMs < 1 || limits.maxWallTimeMs > template.maxWallTimeMs
      || !Number.isSafeInteger(limits.maxOutputBytes) || limits.maxOutputBytes < 1 || limits.maxOutputBytes > template.maxOutputBytes
      || !Number.isSafeInteger(limits.maxLifetimeMs) || limits.maxLifetimeMs < 1 || limits.maxLifetimeMs > template.maxLifetimeMs) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Host adapter contract:
 * - listRegisteredSkillIds/listRegisteredCapabilityIds read the live registry.
 * - reserveSpecialist atomically enforces the per-task cap and persists the spec
 *   under the authenticated account and parent task.
 * - retireSpecialist closes the persisted identity and purges its private memory
 *   and workspace. It must not return success until that purge is confirmed.
 */
export function createEntityCoreSpecialistFactory(options = {}) {
  if (typeof options.listRegisteredSkillIds !== "function"
    || typeof options.listRegisteredCapabilityIds !== "function"
    || typeof options.reserveSpecialist !== "function"
    || typeof options.retireSpecialist !== "function") {
    throw new Error("Entity Core specialist factory requires live registry, atomic reservation and private-data retirement adapters.");
  }
  const now = options.now ?? (() => new Date());
  const makeId = options.makeId ?? defaultId;
  const issued = new Map();
  const retired = new Set();
  const activeByTask = new Map();

  async function create(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new TypeError("Specialist creation input must be an object.");
    }
    assertNoIdentityOrAuthorityOverrides(input);
    const templateId = cleanText(input.templateId, "Reviewed specialist template ID", 120);
    const template = TEMPLATE_BY_ID.get(templateId);
    if (!template) throw new Error("Specialist creation requires a reviewed, registered template.");
    const taskBinding = normalizeTaskBinding(input.taskBinding);
    const objective = cleanText(input.objective, "Specialist objective", MAX_OBJECTIVE_CHARS);
    const scope = cleanText(input.scope, "Specialist scope", MAX_SCOPE_CHARS);
    const limits = normalizeLimits(input.limits, template);

    const [skillRows, capabilityRows] = await Promise.all([
      options.listRegisteredSkillIds(),
      options.listRegisteredCapabilityIds(),
    ]);
    const registeredSkills = availableIdSet(skillRows, "Registered skill IDs");
    const registeredCapabilities = availableIdSet(capabilityRows, "Registered capability IDs");
    const missingSkills = template.skillIds.filter((id) => !registeredSkills.has(id));
    const missingCapabilities = template.capabilityIds.filter((id) => !registeredCapabilities.has(id));
    if (missingSkills.length || missingCapabilities.length) {
      throw new Error("Reviewed specialist template is not fully backed by the live registry. Missing skills: "
        + (missingSkills.join(", ") || "none") + "; missing capabilities: "
        + (missingCapabilities.join(", ") || "none") + ".");
    }

    const skillIds = normalizeSelectedIds(input.skillIds, template.skillIds, "Specialist skill IDs");
    const capabilityIds = normalizeSelectedIds(input.capabilityIds, template.capabilityIds, "Specialist capability IDs");
    const activeCount = activeByTask.get(taskBinding.taskId) ?? 0;
    if (activeCount >= MAX_ACTIVE_SPECIALISTS_PER_TASK) {
      throw new Error("The per-task active specialist limit has been reached.");
    }

    const createdDate = now();
    if (!(createdDate instanceof Date) || !Number.isFinite(createdDate.getTime())) {
      throw new Error("Specialist factory clock returned an invalid timestamp.");
    }
    const createdAt = createdDate.toISOString();
    const expiresAt = new Date(createdDate.getTime() + limits.maxLifetimeMs).toISOString();
    const specialistId = cleanText(makeId("entity-specialist"), "Generated specialist ID", 160);
    if (!specialistId.startsWith("entity-specialist_") || issued.has(specialistId)) {
      throw new Error("Specialist factory must generate a unique task-scoped specialist identity.");
    }

    const namespace = "entity-core:specialist:" + specialistId + ":" + taskBinding.taskId;
    const specialist = deepFreeze({
      schemaVersion: 1,
      specialistId,
      identityKind: "task-scoped-specialist",
      templateId: template.templateId,
      templateVersion: template.templateVersion,
      displayName: template.displayName,
      specialty: template.specialty,
      taskBinding,
      objective,
      scope,
      skillIds,
      capabilityIds,
      permissionCeiling: [...template.permissionCeiling],
      supervisorAgentId: CORE_SUPERVISOR,
      requiredReviewerAgentId: CORE_REVIEWER,
      resourceLimits: limits,
      dataBoundary: template.dataBoundary,
      memoryPolicy: {
        scope: "task-ephemeral",
        namespace: namespace + ":memory",
        crossEmployeeAccess: false,
        persistAfterExpiry: false,
        shareWithCanonicalEmployees: false,
      },
      workspacePolicy: {
        scope: "task-ephemeral",
        namespace: namespace + ":workspace",
        crossEmployeeAccess: false,
        persistAfterExpiry: false,
        shareWithCanonicalEmployees: false,
      },
      permissionPolicy: {
        permissionGrantStatus: "not-granted",
        authorizeEveryToolInvocation: true,
        canGrantPermissions: false,
      },
      executionBinding: {
        status: "awaiting-host-runtime-binding",
        enabled: false,
        toolContractIds: [],
      },
      publicationPolicy: {
        requiredReviewerAgentId: CORE_REVIEWER,
        reviewRequiredBeforePublication: true,
        selfApprovalAllowed: false,
      },
      delegationPolicy: {
        canSpawnSpecialists: false,
        canGrantPermissions: false,
        canExpandScope: false,
        canChangeObjective: false,
        maxDepth: 0,
      },
      lifecycle: {
        status: "created",
        createdAt,
        expiresAt,
        erasePrivateDataOnTaskTerminal: true,
      },
    });

    if (!validateEntityCoreTaskScopedSpecialist(specialist)) {
      throw new Error("Specialist factory generated a definition that failed its own contract validation.");
    }
    const reservation = await options.reserveSpecialist({
      specialist: clone(specialist),
      taskId: taskBinding.taskId,
      traceId: taskBinding.traceId,
      maxActiveSpecialistsPerTask: MAX_ACTIVE_SPECIALISTS_PER_TASK,
      atomicPerTaskLimitRequired: true,
    });
    if (!reservation || reservation.accepted !== true || reservation.persisted !== true
      || !Number.isSafeInteger(reservation.activeCount)
      || reservation.activeCount < 1
      || reservation.activeCount > MAX_ACTIVE_SPECIALISTS_PER_TASK) {
      throw new Error("Specialist creation was not durably reserved under the per-task limit; no executable employee was created.");
    }
    issued.set(specialistId, specialist);
    // The durable reservation adapter is authoritative across runtime
    // instances. Concurrent creates can resolve out of order, so never let a
    // delayed lower count overwrite a newer observed reservation count.
    activeByTask.set(
      taskBinding.taskId,
      Math.max(activeByTask.get(taskBinding.taskId) ?? 0, reservation.activeCount),
    );
    return clone(specialist);
  }

  async function retire(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new TypeError("Specialist retirement input must be an object.");
    }
    const specialistId = cleanText(input.specialistId, "Specialist ID", 160);
    const reason = cleanText(input.reason, "Specialist retirement reason", 40);
    if (!["completed", "failed", "cancelled", "expired"].includes(reason)) {
      throw new Error("Specialist retirement reason is not permitted.");
    }
    if (retired.has(specialistId)) return { specialistId, retired: true, alreadyRetired: true };
    const specialist = issued.get(specialistId);
    if (!specialist) throw new Error("Specialist retirement requires an identity issued by this factory instance.");
    if (reason === "expired" && now().getTime() < Date.parse(specialist.lifecycle.expiresAt)) {
      throw new Error("A specialist cannot be marked expired before its enforced expiry time.");
    }
    const result = await options.retireSpecialist({
      specialistId,
      taskBinding: clone(specialist.taskBinding),
      reason,
      purgePrivateMemory: true,
      purgePrivateWorkspace: true,
      requirePurgeConfirmation: true,
    });
    if (!result || result.retired !== true || result.privateMemoryPurged !== true
      || result.privateWorkspacePurged !== true) {
      throw new Error("Specialist retirement remains incomplete until its private memory and workspace are purged.");
    }
    retired.add(specialistId);
    const taskId = specialist.taskBinding.taskId;
    activeByTask.set(taskId, Math.max(0, (activeByTask.get(taskId) ?? 1) - 1));
    return { specialistId, retired: true, alreadyRetired: false, reason };
  }

  return Object.freeze({
    listTemplates: listEntityCoreSpecialistTemplates,
    create,
    retire,
    getActiveCount(taskId) {
      const id = cleanText(taskId, "Parent task ID", 120);
      return activeByTask.get(id) ?? 0;
    },
  });
}
