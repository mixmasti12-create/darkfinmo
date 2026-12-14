import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTITY_CORE_SPECIALIST_FACTORY_LIMITS,
  ENTITY_CORE_SPECIALIST_TEMPLATE_IDS,
  createEntityCoreSpecialistFactory,
  listEntityCoreSpecialistTemplates,
  validateEntityCoreTaskScopedSpecialist,
} from "../src/entity-core-specialist-factory.mjs";
import { ENTITY_CORE_AGENT_IDS } from "../src/entity-core-agent-runtime.mjs";

const registeredSkills = [
  "general.public-web-research",
  "general.local-document-analysis",
  "general.coding-assistance",
  "general.first-party-experience-review",
];
const registeredCapabilities = [...registeredSkills];

function makeFactory(overrides = {}) {
  const records = { reservations: [], retirements: [] };
  const durableActiveCounts = new Map();
  let sequence = 0;
  const factory = createEntityCoreSpecialistFactory({
    listRegisteredSkillIds: async () => registeredSkills,
    listRegisteredCapabilityIds: async () => registeredCapabilities,
    reserveSpecialist: async (input) => {
      records.reservations.push(input);
      const activeCount = (durableActiveCounts.get(input.taskId) ?? 0) + 1;
      if (activeCount > input.maxActiveSpecialistsPerTask) {
        return { accepted: false, persisted: false, activeCount: activeCount - 1 };
      }
      durableActiveCounts.set(input.taskId, activeCount);
      return { accepted: true, persisted: true, activeCount };
    },
    retireSpecialist: async (input) => {
      records.retirements.push(input);
      return { retired: true, privateMemoryPurged: true, privateWorkspacePurged: true };
    },
    now: () => new Date("2026-12-14T10:00:00.000Z"),
    makeId: () => "entity-specialist_test-" + (++sequence),
    ...overrides,
  });
  return { factory, records };
}

const parentTask = {
  taskId: "task-123",
  traceId: "trace-456",
  executionRunId: "run-789",
};

test("the reviewed specialist catalogue is bounded and does not alter the six permanent employees", () => {
  const templates = listEntityCoreSpecialistTemplates();
  assert.equal(templates.length, 4);
  assert.deepEqual(ENTITY_CORE_SPECIALIST_TEMPLATE_IDS, templates.map((item) => item.templateId));
  assert.deepEqual(ENTITY_CORE_AGENT_IDS, [
    "commander",
    "data-scout",
    "quant-strategist",
    "risk-auditor",
    "ux-intelligence",
    "evolution-agent",
  ]);
  assert.ok(templates.every((item) => item.supervisorAgentId === "commander"
    && item.requiredReviewerAgentId === "risk-auditor"
    && item.permissionGrantStatus === "not-granted"
    && item.executionBindingRequired === true));
  templates[0].skillIds.push("unreviewed.skill");
  assert.ok(!listEntityCoreSpecialistTemplates()[0].skillIds.includes("unreviewed.skill"));
});

test("specialist creation is task-bound, has a distinct identity, private ephemeral scopes and bounded authority", async () => {
  const { factory, records } = makeFactory();
  const specialist = await factory.create({
    templateId: "public-source-domain-researcher.v1",
    taskBinding: parentTask,
    objective: "Investigate public agricultural export standards.",
    scope: "Use only public official sources; report conflicts and missing dates.",
    limits: { maxToolInvocations: 3, maxWallTimeMs: 60_000 },
  });
  assert.equal(specialist.identityKind, "task-scoped-specialist");
  assert.ok(specialist.specialistId.startsWith("entity-specialist_"));
  assert.equal(Object.hasOwn(specialist, "agentId"), false);
  assert.equal(Object.hasOwn(specialist, "canonicalAgentId"), false);
  assert.deepEqual(specialist.taskBinding, parentTask);
  assert.equal(specialist.supervisorAgentId, "commander");
  assert.equal(specialist.requiredReviewerAgentId, "risk-auditor");
  assert.deepEqual(specialist.capabilityIds, ["general.public-web-research"]);
  assert.equal(specialist.resourceLimits.maxToolInvocations, 3);
  assert.equal(specialist.resourceLimits.maxWallTimeMs, 60_000);
  assert.equal(specialist.executionBinding.enabled, false);
  assert.deepEqual(specialist.executionBinding.toolContractIds, []);
  assert.equal(specialist.permissionPolicy.permissionGrantStatus, "not-granted");
  assert.equal(specialist.permissionPolicy.authorizeEveryToolInvocation, true);
  assert.equal(specialist.memoryPolicy.scope, "task-ephemeral");
  assert.equal(specialist.memoryPolicy.crossEmployeeAccess, false);
  assert.equal(specialist.memoryPolicy.persistAfterExpiry, false);
  assert.equal(specialist.workspacePolicy.scope, "task-ephemeral");
  assert.equal(specialist.workspacePolicy.crossEmployeeAccess, false);
  assert.notEqual(specialist.memoryPolicy.namespace, specialist.workspacePolicy.namespace);
  assert.equal(specialist.delegationPolicy.canSpawnSpecialists, false);
  assert.equal(specialist.delegationPolicy.canGrantPermissions, false);
  assert.equal(specialist.delegationPolicy.canExpandScope, false);
  assert.equal(specialist.delegationPolicy.maxDepth, 0);
  assert.equal(validateEntityCoreTaskScopedSpecialist(specialist), true);
  assert.equal(records.reservations.length, 1);
  assert.equal(records.reservations[0].atomicPerTaskLimitRequired, true);
  assert.equal(records.reservations[0].maxActiveSpecialistsPerTask, 3);
  assert.equal(factory.getActiveCount(parentTask.taskId), 1);
});

test("creation fails closed if the live registry lacks the reviewed skill or capability", async () => {
  const skillFactory = makeFactory({ listRegisteredSkillIds: async () => [] }).factory;
  await assert.rejects(() => skillFactory.create({
    templateId: "public-source-domain-researcher.v1",
    taskBinding: parentTask,
    objective: "Research a domain.",
    scope: "Public sources only.",
  }), /not fully backed by the live registry/);
  const capabilityFactory = makeFactory({ listRegisteredCapabilityIds: async () => [] }).factory;
  await assert.rejects(() => capabilityFactory.create({
    templateId: "structured-data-methods-analyst.v1",
    taskBinding: parentTask,
    objective: "Analyze a spreadsheet.",
    scope: "Selected file only.",
  }), /not fully backed by the live registry/);
});

test("unreviewed templates, out-of-template skills and capabilities are rejected", async () => {
  const { factory } = makeFactory();
  const request = {
    taskBinding: parentTask,
    objective: "Review supplied evidence.",
    scope: "Stay within the task.",
  };
  await assert.rejects(() => factory.create({ ...request, templateId: "arbitrary-prompt.v1" }), /reviewed, registered template/);
  await assert.rejects(() => factory.create({
    ...request,
    templateId: "public-source-domain-researcher.v1",
    skillIds: ["general.coding-assistance"],
  }), /exceeds the reviewed template/);
  await assert.rejects(() => factory.create({
    ...request,
    templateId: "public-source-domain-researcher.v1",
    capabilityIds: ["general.github-repository-review"],
  }), /exceeds the reviewed template/);
});

test("caller cannot forge canonical identity, supervisor, reviewer, permissions, tools, delegation or expiry", async () => {
  const { factory } = makeFactory();
  const base = {
    templateId: "public-source-domain-researcher.v1",
    taskBinding: parentTask,
    objective: "Research a topic.",
    scope: "Public sources only.",
  };
  for (const key of [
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
  ]) {
    await assert.rejects(() => factory.create({ ...base, [key]: "forged" }), /cannot set identity, permission, tool/);
  }
});

test("resource budgets and input sizes cannot exceed reviewed template ceilings", async () => {
  const { factory } = makeFactory();
  const base = {
    templateId: "software-quality-reviewer.v1",
    taskBinding: parentTask,
    objective: "Review this code.",
    scope: "Source text only.",
  };
  await assert.rejects(() => factory.create({ ...base, limits: { maxToolInvocations: 4 } }), /within the reviewed template limit/);
  await assert.rejects(() => factory.create({ ...base, limits: { maxLifetimeMs: 30 * 60 * 1000 } }), /within the reviewed template limit/);
  await assert.rejects(() => factory.create({ ...base, limits: { unrestricted: true } }), /Unknown specialist resource limits/);
  await assert.rejects(() => factory.create({ ...base, objective: "x".repeat(601) }), /objective/);
  await assert.rejects(() => factory.create({ ...base, scope: "x".repeat(1_001) }), /scope/);
  assert.equal(ENTITY_CORE_SPECIALIST_FACTORY_LIMITS.maxActiveSpecialistsPerTask, 3);
});

test("the factory enforces a local per-task count and requires atomic durable reservation", async () => {
  const { factory } = makeFactory();
  for (let index = 0; index < 3; index++) {
    await factory.create({
      templateId: "public-source-domain-researcher.v1",
      taskBinding: parentTask,
      objective: "Research task " + index,
      scope: "Public sources only.",
    });
  }
  await assert.rejects(() => factory.create({
    templateId: "public-source-domain-researcher.v1",
    taskBinding: parentTask,
    objective: "Fourth specialist.",
    scope: "Public sources only.",
  }), /per-task active specialist limit/);

  const nonAtomic = makeFactory({
    reserveSpecialist: async () => ({ accepted: true, persisted: false, activeCount: 1 }),
  }).factory;
  await assert.rejects(() => nonAtomic.create({
    templateId: "public-source-domain-researcher.v1",
    taskBinding: parentTask,
    objective: "Attempt non-durable creation.",
    scope: "Public sources only.",
  }), /not durably reserved/);
});

test("concurrent specialist creation keeps the durable per-task limit and monotonic observed count", async () => {
  const durableCounts = new Map();
  let reservationQueue = Promise.resolve();
  const reserveSpecialist = async (input) => {
    const decision = reservationQueue.then(() => {
      const current = durableCounts.get(input.taskId) ?? 0;
      if (current >= input.maxActiveSpecialistsPerTask) {
        return { accepted: false, persisted: false, activeCount: current };
      }
      const next = current + 1;
      durableCounts.set(input.taskId, next);
      return { accepted: true, persisted: true, activeCount: next };
    });
    reservationQueue = decision.then(() => undefined);
    const result = await decision;
    // Deliberately return lower reservation counts later than higher counts.
    await new Promise((resolve) => setTimeout(resolve, (4 - Math.min(result.activeCount, 3)) * 3));
    return result;
  };
  const { factory } = makeFactory({ reserveSpecialist });
  const requests = Array.from({ length: 8 }, (_, index) => factory.create({
    templateId: "public-source-domain-researcher.v1",
    taskBinding: parentTask,
    objective: "Research concurrent request " + index,
    scope: "Use public sources only and preserve provenance.",
  }));
  const outcomes = await Promise.allSettled(requests);
  const accepted = outcomes.filter((item) => item.status === "fulfilled");
  const rejected = outcomes.filter((item) => item.status === "rejected");
  assert.equal(accepted.length, ENTITY_CORE_SPECIALIST_FACTORY_LIMITS.maxActiveSpecialistsPerTask);
  assert.equal(rejected.length, 8 - ENTITY_CORE_SPECIALIST_FACTORY_LIMITS.maxActiveSpecialistsPerTask);
  assert.equal(durableCounts.get(parentTask.taskId), ENTITY_CORE_SPECIALIST_FACTORY_LIMITS.maxActiveSpecialistsPerTask);
  assert.equal(factory.getActiveCount(parentTask.taskId), ENTITY_CORE_SPECIALIST_FACTORY_LIMITS.maxActiveSpecialistsPerTask,
    "A delayed lower reservation response must not regress the observed active count.");
  assert.ok(accepted.every((item) => item.value.executionBinding.enabled === false),
    "A successful reservation still does not grant executable tool access.");
});

test("specialist retirement requires explicit private-memory and workspace purge confirmation", async () => {
  const { factory, records } = makeFactory();
  const specialist = await factory.create({
    templateId: "structured-data-methods-analyst.v1",
    taskBinding: parentTask,
    objective: "Analyze selected tabular data.",
    scope: "One user-selected file only.",
  });
  const result = await factory.retire({ specialistId: specialist.specialistId, reason: "completed" });
  assert.equal(result.retired, true);
  assert.equal(result.reason, "completed");
  assert.equal(factory.getActiveCount(parentTask.taskId), 0);
  assert.equal(records.retirements[0].purgePrivateMemory, true);
  assert.equal(records.retirements[0].purgePrivateWorkspace, true);
  assert.equal(records.retirements[0].requirePurgeConfirmation, true);
  assert.deepEqual(await factory.retire({ specialistId: specialist.specialistId, reason: "completed" }), {
    specialistId: specialist.specialistId,
    retired: true,
    alreadyRetired: true,
  });

  const weakPurge = makeFactory({
    retireSpecialist: async () => ({ retired: true, privateMemoryPurged: false, privateWorkspacePurged: true }),
  }).factory;
  const weakSpecialist = await weakPurge.create({
    templateId: "accessibility-evidence-reviewer.v1",
    taskBinding: { ...parentTask, taskId: "task-weak" },
    objective: "Review supplied interaction notes.",
    scope: "Owner-supplied observations only.",
  });
  await assert.rejects(() => weakPurge.retire({ specialistId: weakSpecialist.specialistId, reason: "completed" }), /private memory and workspace are purged/);
});

test("expiry cannot be asserted early and host runtime binding remains required", async () => {
  const { factory } = makeFactory();
  const specialist = await factory.create({
    templateId: "software-quality-reviewer.v1",
    taskBinding: parentTask,
    objective: "Review supplied source text.",
    scope: "No code execution or repository writes.",
  });
  assert.equal(specialist.executionBinding.status, "awaiting-host-runtime-binding");
  assert.equal(specialist.executionBinding.enabled, false);
  await assert.rejects(() => factory.retire({ specialistId: specialist.specialistId, reason: "expired" }), /before its enforced expiry/);
  assert.equal(validateEntityCoreTaskScopedSpecialist({ ...specialist, agentId: "commander" }), false);
  assert.equal(validateEntityCoreTaskScopedSpecialist({
    ...specialist,
    delegationPolicy: { ...specialist.delegationPolicy, canSpawnSpecialists: true },
  }), false);
});

test("specialist definitions are JSON-safe and do not expose any private memory content", async () => {
  const { factory } = makeFactory();
  const specialist = await factory.create({
    templateId: "accessibility-evidence-reviewer.v1",
    taskBinding: parentTask,
    objective: "Review interaction findings for accessibility risks.",
    scope: "Only supplied observations; do not claim formal conformance.",
  });
  const serialized = JSON.stringify(specialist);
  assert.match(serialized, /task-ephemeral/);
  assert.doesNotMatch(serialized, /privateMemory|memoryEntries|secret|credential/i);
  assert.ok(specialist.lifecycle.expiresAt);
  assert.equal(validateEntityCoreTaskScopedSpecialist(JSON.parse(serialized)), true);
});
