import test from "node:test";
import assert from "node:assert/strict";
import { createEntityCoreSpecialistFactory } from "../src/entity-core-specialist-factory.mjs";
import { createEntityCoreSpecialistRuntimeBridge } from "../src/entity-core-specialist-runtime-bridge.mjs";

const ACCOUNT = "00000000-0000-4000-8000-000000000001";
const TASK = Object.freeze({
  taskId: "parent-task-001",
  traceId: "trace-001",
  executionRunId: "run-001",
  ownerId: ACCOUNT,
  objective: "Research a bounded non-finance domain question.",
  capabilityId: "general.public-web-research",
});
const CONTRACT = Object.freeze({
  runtime: "entity-core",
  contractId: "entity-core:public-search",
  toolId: "public-search",
  capabilityId: "general.public-web-research",
  permissionKeys: ["entity.research.read"],
  registrationStatus: "enabled",
  executable: true,
  inputContractId: "entity-core.public-search.input.v1",
  outputContractId: "entity-core.public-search.output.v1",
  executorId: "entity-core-public-search",
  dataBoundary: "Public anonymous HTTP sources only.",
});

function makeHarness(overrides = {}) {
  const records = {
    bindings: [],
    reservations: [],
    disables: [],
    invocations: [],
    memoryReads: [],
    memoryWrites: [],
    memoryPurges: [],
    workspaceReads: [],
    workspaceWrites: [],
    workspacePurges: [],
    reviews: [],
    retirements: [],
    toolCalls: [],
    authorizations: [],
  };
  let currentAccountId = ACCOUNT;
  let currentTime = new Date("2026-12-14T10:00:00.000Z");
  let invocationCount = 0;
  let idSequence = 0;
  const registry = {
    listRegisteredSkillIds: async () => [
      "general.public-web-research",
      "general.local-document-analysis",
      "general.coding-assistance",
      "general.first-party-experience-review",
    ],
    listRegisteredCapabilityIds: async () => [
      "general.public-web-research",
      "general.local-document-analysis",
      "general.coding-assistance",
      "general.first-party-experience-review",
    ],
    reserveSpecialist: async () => ({ accepted: true, persisted: true, activeCount: 1 }),
    retireSpecialist: async () => ({ retired: true, privateMemoryPurged: true, privateWorkspacePurged: true }),
    now: () => currentTime,
    makeId: () => "entity-specialist_test-" + (++idSequence),
  };
  const factory = createEntityCoreSpecialistFactory(registry);
  const toolContracts = [CONTRACT];
  let specialist;
  const bridgeOptions = {
    getAuthenticatedAccountId: async () => currentAccountId,
    tools: {
      listContracts: async ({ accountId }) => {
        assert.equal(accountId, currentAccountId);
        return toolContracts;
      },
      invoke: async (input) => {
        records.toolCalls.push(input);
        return { items: [{ title: "A public result", url: "https://example.org/source" }] };
      },
    },
    authorizeToolInvocation: async (input) => {
      records.authorizations.push(input);
      return true;
    },
    plan: async () => ({
      summary: "Use the registered public search capability.",
      toolCalls: [{ toolContractId: CONTRACT.contractId, input: { query: "bounded public research" } }],
    }),
    synthesize: async () => ({
      summary: "Completed a bounded public-source research task.",
      result: { findings: ["The source was retrieved."] },
      memoryEntries: [],
      workspaceEntries: [],
    }),
    specialists: {
      load: async ({ accountId, specialistId }) => {
        assert.equal(accountId, currentAccountId);
        assert.equal(specialistId, specialist.specialistId);
        return specialist;
      },
      listActive: async ({ accountId, taskId }) => {
        assert.equal(accountId, currentAccountId);
        return taskId && taskId !== TASK.taskId ? [] : [specialist];
      },
      persistBinding: async (input) => {
        records.bindings.push(input);
        return {
          persisted: true,
          bindingId: "binding-001",
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          toolContractIds: input.toolContractIds,
          validUntil: input.validUntil,
        };
      },
      reserveToolInvocation: async (input) => {
        records.reservations.push(input);
        invocationCount += 1;
        const accepted = invocationCount <= input.maxToolInvocations;
        return {
          accepted,
          persisted: accepted,
          accountId: input.accountId,
          specialistId: input.specialistId,
          bindingId: input.bindingId,
          invocationCount,
        };
      },
      recordToolInvocation: async (input) => {
        records.invocations.push(input);
        return {
          persisted: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          bindingId: input.bindingId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          toolContractId: input.toolContractId,
          invocationCount: input.invocationCount,
          receiptId: "tool-receipt-" + input.invocationCount,
        };
      },
      disableBinding: async (input) => {
        records.disables.push(input);
        return {
          disabled: true,
          noInFlightExecutions: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
        };
      },
      retire: async (input) => {
        records.retirements.push(input);
        return {
          retired: true,
          bindingDisabled: true,
          privateMemoryPurged: true,
          privateWorkspacePurged: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
        };
      },
    },
    memory: {
      read: async (input) => {
        records.memoryReads.push(input);
        return [];
      },
      append: async (input) => {
        records.memoryWrites.push(input);
        return {
          persisted: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          namespace: input.namespace,
        };
      },
      purge: async (input) => {
        records.memoryPurges.push(input);
        return {
          purged: true, accountId: input.accountId, specialistId: input.specialistId,
          taskId: input.taskBinding.taskId, traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId, namespace: input.namespace,
        };
      },
    },
    workspaces: {
      load: async (input) => {
        records.workspaceReads.push(input);
        return { artifacts: [] };
      },
      append: async (input) => {
        records.workspaceWrites.push(input);
        return {
          persisted: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          namespace: input.namespace,
        };
      },
      purge: async (input) => {
        records.workspacePurges.push(input);
        return {
          purged: true, accountId: input.accountId, specialistId: input.specialistId,
          taskId: input.taskBinding.taskId, traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId, namespace: input.namespace,
        };
      },
    },
    riskReview: async (input) => {
      records.reviews.push(input);
      return {
        persisted: true,
        reviewerAgentId: "risk-auditor",
        passed: true,
        status: "passed",
        accountId: input.accountId,
        taskId: input.task.taskId,
        traceId: input.task.traceId,
        executionRunId: input.task.executionRunId,
        specialistId: input.specialistId,
        bindingId: input.bindingId,
        deliverableHash: input.deliverableHash,
        reviewOutputHash: "sha256:" + "0".repeat(64),
        toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
        receiptId: "risk-review-001",
      };
    },
    now: () => currentTime,
  };
  bridgeOptions.tools = { ...bridgeOptions.tools, ...(overrides.tools ?? {}) };
  bridgeOptions.specialists = { ...bridgeOptions.specialists, ...(overrides.specialists ?? {}) };
  bridgeOptions.memory = { ...bridgeOptions.memory, ...(overrides.memory ?? {}) };
  bridgeOptions.workspaces = { ...bridgeOptions.workspaces, ...(overrides.workspaces ?? {}) };
  for (const [key, value] of Object.entries(overrides)) {
    if (!["tools", "specialists", "memory", "workspaces"].includes(key)) bridgeOptions[key] = value;
  }
  const bridge = createEntityCoreSpecialistRuntimeBridge(bridgeOptions);
  return {
    records,
    bridge,
    factory,
    async createSpecialist(limits = {}) {
      specialist = await factory.create({
        templateId: "public-source-domain-researcher.v1",
        taskBinding: {
          taskId: TASK.taskId,
          traceId: TASK.traceId,
          executionRunId: TASK.executionRunId,
        },
        objective: "Identify credible public sources about one narrow domain question.",
        scope: "Use anonymous public sources only; preserve retrieval lineage and limitations.",
        limits,
      });
      return specialist;
    },
    setAccount(value) { currentAccountId = value; },
    setNow(value) { currentTime = value; },
    setContracts(value) { toolContracts.splice(0, toolContracts.length, ...value); },
    setInvocationCount(value) { invocationCount = value; },
    getSpecialist() { return specialist; },
  };
}

async function bindDefault(harness) {
  const specialist = await harness.createSpecialist();
  const bound = await harness.bridge.register(specialist);
  return { specialist, bound, step: {
    stepId: "specialist-research",
    agentId: "commander",
    executorId: bound.executorId,
    instruction: "Research the requested domain question.",
    expectedOutcome: "A source-backed, Risk-reviewed specialist result.",
  } };
}

test("runtime binding registers a separate task-scoped executor without changing canonical employee identities", async () => {
  const h = makeHarness();
  const { specialist, bound } = await bindDefault(h);
  assert.match(bound.executorId, /^entity-core-specialist:/);
  assert.equal(bound.specialistId, specialist.specialistId);
  assert.notEqual(bound.specialistId, "data-scout");
  assert.deepEqual(bound.toolContractIds, [CONTRACT.contractId]);
  assert.equal(h.records.bindings[0].requirePerInvocationAuthorization, true);
  assert.equal(h.records.bindings[0].requireIndependentRiskReview, true);
  assert.equal(h.records.bindings[0].requireTaskEphemeralMemory, true);
  assert.equal(h.records.bindings[0].requireTaskEphemeralWorkspace, true);
  assert.deepEqual(h.bridge.getExecutorIds(), [bound.executorId]);
});

test("a caller-supplied specialist object cannot override the persisted owner-scoped identity", async () => {
  let observedObjective;
  const h = makeHarness({
    tools: {
      invoke: async (input) => {
        observedObjective = input.specialist.objective;
        return { items: [{ title: "A public result", url: "https://example.org/source" }] };
      },
    },
  });
  const specialist = await h.createSpecialist();
  const forged = { ...specialist, objective: "Caller-substituted objective." };
  const bound = await h.bridge.register(forged);
  const step = {
    stepId: "specialist-research",
    agentId: "commander",
    executorId: bound.executorId,
    instruction: "Research the requested domain question.",
    expectedOutcome: "A source-backed, Risk-reviewed specialist result.",
  };
  await bound.executor({ task: TASK, step });
  assert.equal(observedObjective, specialist.objective);
  assert.notEqual(observedObjective, forged.objective);
});

test("execution binds account, parent task, trace and run and exposes only Risk-approved receipt-backed output", async () => {
  const h = makeHarness();
  const { specialist, bound, step } = await bindDefault(h);
  const output = await bound.executor({ task: TASK, step, context: { source: "owner-request" }, priorOutputs: [] });
  assert.equal(output.specialistId, specialist.specialistId);
  assert.equal(output.executionBindingReceiptId, "binding-001");
  assert.deepEqual(output.toolInvocationReceiptIds, ["tool-receipt-1"]);
  assert.equal(output.riskReviewReceiptId, "risk-review-001");
  assert.deepEqual(output.evidenceRefs, ["tool-receipt-1"]);
  assert.equal(h.records.authorizations.length, 2, "Authorization is rechecked immediately before invocation.");
  assert.equal(h.records.reservations.length, 1);
  assert.equal(h.records.invocations.length, 1);
  assert.equal(h.records.reviews.length, 1);
  assert.equal(h.records.toolCalls.length, 1);
  assert.equal(h.records.reviews[0].reviewerAgentId, "risk-auditor");
});

test("a mismatched owner, parent task, trace, execution run or supervising employee fails before tools run", async (t) => {
  const cases = [
    ["wrong owner", { ...TASK, ownerId: "00000000-0000-4000-8000-000000000002" }],
    ["wrong task", { ...TASK, taskId: "other-task" }],
    ["wrong trace", { ...TASK, traceId: "other-trace" }],
    ["wrong run", { ...TASK, executionRunId: "other-run" }],
  ];
  for (const [label, task] of cases) {
    await t.test(label, async () => {
      const h = makeHarness();
      const { bound, step } = await bindDefault(h);
      await assert.rejects(bound.executor({ task, step }), /does not match its authenticated owner, parent task, trace and run/);
      assert.equal(h.records.toolCalls.length, 0);
    });
  }
  const h = makeHarness();
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step: { ...step, agentId: "data-scout" } }),
    /Only the supervising Commander/);
  assert.equal(h.records.toolCalls.length, 0);
});

test("runtime binding rejects absent, disabled, unregistered and permission-escalating tool contracts", async (t) => {
  const cases = [
    ["empty registry", []],
    ["disabled contract", [{ ...CONTRACT, executable: false, registrationStatus: "disabled" }]],
    ["permission escalation", [{ ...CONTRACT, permissionKeys: ["entity.research.read", "entity.shell.execute"] }]],
    ["capability mismatch", [{ ...CONTRACT, capabilityId: "general.render-readonly" }]],
  ];
  for (const [label, contracts] of cases) {
    await t.test(label, async () => {
      const h = makeHarness({ tools: {
        listContracts: async () => contracts,
        invoke: async () => { throw new Error("must not execute"); },
      } });
      const specialist = await h.createSpecialist();
      await assert.rejects(h.bridge.register(specialist), /No executable host tool|runtime binding|permission|capability/);
      assert.deepEqual(h.bridge.getExecutorIds(), []);
    });
  }
});

test("a plan cannot select a tool outside the persisted allowlist", async () => {
  const h = makeHarness({
    plan: async () => ({
      summary: "Attempt unsupported tool.",
      toolCalls: [{ toolContractId: "entity-core:arbitrary-shell", input: {} }],
    }),
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /outside its host-bound allowlist/);
  assert.equal(h.records.toolCalls.length, 0);
});

test("tool contracts are revalidated against the live registry before invocation", async () => {
  const h = makeHarness();
  const { bound, step } = await bindDefault(h);
  h.setContracts([{ ...CONTRACT, executable: false, registrationStatus: "disabled" }]);
  await assert.rejects(bound.executor({ task: TASK, step }), /No executable host tool|no longer executable/);
  assert.equal(h.records.toolCalls.length, 0);
});

test("tool contracts are revalidated again after durable budget reservation", async () => {
  let registryReads = 0;
  const h = makeHarness({
    tools: {
      listContracts: async () => {
        registryReads += 1;
        return registryReads >= 3
          ? [{ ...CONTRACT, executable: false, registrationStatus: "disabled" }]
          : [CONTRACT];
      },
    },
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /No executable host tool|no longer registered/);
  assert.equal(h.records.reservations.length, 1);
  assert.equal(h.records.toolCalls.length, 0);
});

test("Core permission revocation after durable budget reservation prevents the external tool call", async () => {
  let checks = 0;
  const h = makeHarness({
    authorizeToolInvocation: async (input) => {
      checks += 1;
      return checks === 1;
    },
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /revoked before specialist tool invocation/);
  assert.equal(h.records.reservations.length, 1);
  assert.equal(h.records.toolCalls.length, 0);
  assert.equal(h.records.invocations.length, 0);
});

test("the durable invocation counter enforces the specialist budget across repeated task invocations", async () => {
  const h = makeHarness();
  const specialist = await h.createSpecialist({ maxToolInvocations: 1 });
  const bound = await h.bridge.register(specialist);
  const step = {
    stepId: "specialist-research",
    agentId: "commander",
    executorId: bound.executorId,
    instruction: "Run one source read per invocation.",
    expectedOutcome: "The durable one-call budget is shared across retries.",
  };
  const first = await bound.executor({ task: TASK, step });
  assert.equal(first.toolInvocationReceiptIds.length, 1);
  await assert.rejects(bound.executor({ task: TASK, step }), /budget reservation failed/);
  assert.equal(h.records.toolCalls.length, 1);
  assert.equal(h.records.reservations.length, 2);
});

test("an unpersisted invocation reservation fails closed", async () => {
  const h = makeHarness({
    specialists: {
      reserveToolInvocation: async (input) => ({
        accepted: true, persisted: false, accountId: input.accountId,
        specialistId: input.specialistId, bindingId: input.bindingId, invocationCount: 1,
      }),
    },
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /budget reservation failed/);
  assert.equal(h.records.toolCalls.length, 0);
});

test("a failed tool invocation is recorded but never synthesized or published", async () => {
  const h = makeHarness({
    tools: {
      listContracts: async () => [CONTRACT],
      invoke: async () => { throw new Error("provider unavailable"); },
    },
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /failure receipt was preserved/);
  assert.equal(h.records.invocations.length, 1);
  assert.equal(h.records.invocations[0].status, "failed");
  assert.equal(h.records.reviews.length, 0);
});

test("an unpersisted specialist Risk review receipt fails closed", async () => {
  const h = makeHarness({
    riskReview: async (input) => ({
      persisted: false,
      reviewerAgentId: "risk-auditor",
      passed: true,
      status: "passed",
      accountId: input.accountId,
      taskId: input.task.taskId,
      traceId: input.task.traceId,
      executionRunId: input.task.executionRunId,
      specialistId: input.specialistId,
      bindingId: input.bindingId,
      deliverableHash: input.deliverableHash,
      reviewOutputHash: "sha256:" + "2".repeat(64),
      toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
      receiptId: "unpersisted-risk-review",
    }),
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(
    bound.executor({ task: TASK, step }),
    /did not persist a digest-bound review receipt/,
  );
  assert.equal(h.records.memoryWrites.length, 0);
  assert.equal(h.records.workspaceWrites.length, 0);
});

test("a persisted specialist Risk review receipt for another deliverable is rejected", async () => {
  const h = makeHarness({
    riskReview: async (input) => ({
      persisted: true,
      reviewerAgentId: "risk-auditor",
      passed: true,
      status: "passed",
      accountId: input.accountId,
      taskId: input.task.taskId,
      traceId: input.task.traceId,
      executionRunId: input.task.executionRunId,
      specialistId: input.specialistId,
      bindingId: input.bindingId,
      deliverableHash: "sha256:" + "9".repeat(64),
      reviewOutputHash: "sha256:" + "3".repeat(64),
      toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
      receiptId: "wrong-deliverable-risk-review",
    }),
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(
    bound.executor({ task: TASK, step }),
    /did not persist a digest-bound review receipt/,
  );
  assert.equal(h.records.memoryWrites.length, 0);
  assert.equal(h.records.workspaceWrites.length, 0);
});

test("Risk veto blocks memory and workspace publication", async () => {
  const h = makeHarness({
    riskReview: async (input) => ({
      persisted: true,
      reviewerAgentId: "risk-auditor", passed: false, status: "failed", accountId: input.accountId,
      taskId: input.task.taskId, traceId: input.task.traceId,
      executionRunId: input.task.executionRunId, specialistId: input.specialistId,
      bindingId: input.bindingId, deliverableHash: input.deliverableHash,
      reviewOutputHash: "sha256:" + "1".repeat(64),
      toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
      receiptId: "risk-veto",
    }),
    synthesize: async () => ({
      summary: "Unreviewed work.",
      result: { findings: ["Not publishable."] },
      memoryEntries: [{ title: "Unsafe", content: "Do not store.", evidenceRefs: ["tool-receipt-1"] }],
      workspaceEntries: [{ title: "Unsafe", content: "Do not store.", evidenceRefs: ["tool-receipt-1"] }],
    }),
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /Risk Auditor vetoed the specialist deliverable/);
  assert.equal(h.records.memoryWrites.length, 0);
  assert.equal(h.records.workspaceWrites.length, 0);
});

test("private memory and workspace remain on the specialist's isolated namespaces and require write receipts", async () => {
  const h = makeHarness({
    synthesize: async () => ({
      summary: "Saved an evidence-backed specialist result.",
      result: { findings: ["Verified source metadata."] },
      memoryEntries: [{ title: "Source note", content: "One source was retrieved.", evidenceRefs: ["tool-receipt-1"] }],
      workspaceEntries: [{ title: "Research note", content: "One source was retrieved.", evidenceRefs: ["tool-receipt-1"] }],
    }),
  });
  const { specialist, bound, step } = await bindDefault(h);
  const output = await bound.executor({ task: TASK, step });
  assert.equal(h.records.memoryReads[0].namespace, specialist.memoryPolicy.namespace);
  assert.equal(h.records.workspaceReads[0].namespace, specialist.workspacePolicy.namespace);
  assert.equal(h.records.memoryWrites[0].namespace, specialist.memoryPolicy.namespace);
  assert.equal(h.records.workspaceWrites[0].namespace, specialist.workspacePolicy.namespace);
  assert.notEqual(specialist.memoryPolicy.namespace, specialist.workspacePolicy.namespace);
  assert.deepEqual(output.evidenceRefs, ["tool-receipt-1"]);
});

test("fabricated evidence references cannot be written to specialist memory or workspace", async () => {
  const h = makeHarness({
    synthesize: async () => ({
      summary: "Fabricated reference attempt.",
      result: { findings: ["Untrusted."] },
      memoryEntries: [{ title: "Note", content: "Fake source reference.", evidenceRefs: ["made-up-receipt"] }],
    }),
  });
  const { bound, step } = await bindDefault(h);
  await assert.rejects(bound.executor({ task: TASK, step }), /only recorded tool receipts/);
  assert.equal(h.records.memoryWrites.length, 0);
});

test("a changed signed-in owner account invalidates an existing runtime binding", async () => {
  const h = makeHarness();
  const { bound, step } = await bindDefault(h);
  h.setAccount("00000000-0000-4000-8000-000000000002");
  await assert.rejects(bound.executor({ task: TASK, step }), /Owner account changed after specialist binding/);
  assert.equal(h.records.toolCalls.length, 0);
});

test("an owner account switch during an in-flight specialist tool blocks result attachment and review", async () => {
  let h;
  let synthesisCalls = 0;
  h = makeHarness({
    tools: {
      invoke: async (input) => {
        h.records.toolCalls.push(input);
        h.setAccount("00000000-0000-4000-8000-000000000002");
        return { items: [{ title: "A result from the former owner context", url: "https://example.org/source" }] };
      },
    },
    synthesize: async () => {
      synthesisCalls += 1;
      return {
        summary: "Must not publish after account switching.",
        result: { findings: ["Blocked."] },
        memoryEntries: [],
        workspaceEntries: [],
      };
    },
  });
  const { bound, step } = await bindDefault(h);

  await assert.rejects(
    bound.executor({ task: TASK, step }),
    /Owner account changed while a specialist tool was executing/,
  );

  assert.equal(h.records.toolCalls.length, 1, "The account switch must occur while the permitted tool is in flight.");
  assert.equal(h.records.reservations.length, 1, "The durable invocation budget must be reserved before tool execution.");
  assert.equal(h.records.invocations.length, 0, "A result from the prior owner context must not receive an attachable success receipt.");
  assert.equal(synthesisCalls, 0, "Commander-facing specialist synthesis must not receive cross-account results.");
  assert.equal(h.records.reviews.length, 0, "Risk review must not run after the owner context changes.");
  assert.equal(h.records.memoryWrites.length, 0, "No specialist memory may be written after the account switch.");
  assert.equal(h.records.workspaceWrites.length, 0, "No specialist workspace may be written after the account switch.");
});

test("specialist wall-time expiry aborts an in-flight tool and preserves only a failed invocation receipt", async () => {
  let h;
  let toolStarted = false;
  let abortObserved = false;
  let synthesisCalls = 0;
  h = makeHarness({
    tools: {
      invoke: async (input) => {
        h.records.toolCalls.push(input);
        toolStarted = true;
        await new Promise((resolve, reject) => {
          if (input.signal.aborted) {
            abortObserved = true;
            reject(input.signal.reason ?? new Error("aborted"));
            return;
          }
          input.signal.addEventListener("abort", () => {
            abortObserved = true;
            reject(input.signal.reason ?? new Error("aborted"));
          }, { once: true });
        });
        return { items: [{ title: "Must not complete", url: "https://example.org/source" }] };
      },
    },
    synthesize: async () => {
      synthesisCalls += 1;
      return {
        summary: "Must not publish after wall-time expiry.",
        result: { findings: ["Blocked."] },
        memoryEntries: [],
        workspaceEntries: [],
      };
    },
  });
  const specialist = await h.createSpecialist({ maxWallTimeMs: 250 });
  const bound = await h.bridge.register(specialist);
  const step = {
    stepId: "specialist-research",
    agentId: "commander",
    executorId: bound.executorId,
    instruction: "Research the requested domain question.",
    expectedOutcome: "A source-backed, Risk-reviewed specialist result.",
  };

  await assert.rejects(
    bound.executor({ task: TASK, step }),
    /Specialist tool public-search failed/,
  );

  assert.equal(toolStarted, true, "The timeout must occur after the permitted tool has started.");
  assert.equal(abortObserved, true, "The bounded specialist signal must abort the in-flight tool.");
  assert.equal(h.records.reservations.length, 1, "The durable invocation budget must remain consumed.");
  assert.equal(h.records.invocations.length, 1, "The interrupted tool must retain one failure receipt.");
  assert.equal(h.records.invocations[0].status, "failed");
  assert.equal(synthesisCalls, 0, "Commander-facing synthesis must not receive an expired tool result.");
  assert.equal(h.records.reviews.length, 0, "Risk review must not run after the specialist execution expires.");
  assert.equal(h.records.memoryWrites.length, 0, "Expired work must not enter specialist memory.");
  assert.equal(h.records.workspaceWrites.length, 0, "Expired work must not enter the specialist workspace.");
});

test("a tool that resolves after specialist wall-time expiry receives only a failed receipt", async () => {
  let h;
  let releaseTool;
  let markToolStarted;
  let markAbort;
  const toolStarted = new Promise((resolve) => { markToolStarted = resolve; });
  const toolAborted = new Promise((resolve) => { markAbort = resolve; });
  let synthesisCalls = 0;
  h = makeHarness({
    tools: {
      invoke: async (input) => {
        h.records.toolCalls.push(input);
        const pendingTool = new Promise((resolve) => { releaseTool = resolve; });
        if (input.signal.aborted) markAbort();
        else input.signal.addEventListener("abort", markAbort, { once: true });
        markToolStarted();
        await pendingTool;
        // Deliberately ignore the aborted signal and return a late success.
        return { items: [{ title: "Late provider result", url: "https://example.org/late-result" }] };
      },
    },
    synthesize: async () => {
      synthesisCalls += 1;
      return { summary: "Must not publish a result returned after expiry.", result: { findings: ["Blocked."] }, memoryEntries: [], workspaceEntries: [] };
    },
  });
  const specialist = await h.createSpecialist({ maxWallTimeMs: 250 });
  const bound = await h.bridge.register(specialist);
  const step = { stepId: "specialist-research", agentId: "commander", executorId: bound.executorId,
    instruction: "Research the requested domain question.", expectedOutcome: "A source-backed, Risk-reviewed specialist result." };
  const execution = bound.executor({ task: TASK, step });
  await toolStarted;
  await toolAborted;
  releaseTool();
  await assert.rejects(execution, /Specialist tool public-search failed; its failure receipt was preserved/);
  assert.equal(h.records.toolCalls.length, 1);
  assert.equal(h.records.reservations.length, 1);
  assert.equal(h.records.invocations.length, 1);
  assert.equal(h.records.invocations[0].status, "failed", "A provider result returned after the deadline must never be persisted as successful evidence.");
  assert.equal(synthesisCalls, 0);
  assert.equal(h.records.reviews.length, 0);
  assert.equal(h.records.memoryWrites.length, 0);
  assert.equal(h.records.workspaceWrites.length, 0);
});
test("wall-time and expiry budgets stop work before a result can be reviewed or published", async () => {
  const h = makeHarness();
  const { specialist, bound, step } = await bindDefault(h);
  h.setNow(new Date(specialist.lifecycle.expiresAt));
  await assert.rejects(bound.executor({ task: TASK, step }), /expired|lifetime/i);
  assert.equal(h.records.toolCalls.length, 0);
});

test("a previously captured specialist executor is fenced after retirement", async () => {
  const h = makeHarness();
  const { specialist, bound, step } = await bindDefault(h);
  const first = await bound.executor({ task: TASK, step });
  assert.equal(first.specialistId, specialist.specialistId);
  assert.equal(h.records.toolCalls.length, 1);
  const retired = await h.bridge.retire(bound.specialistId, "cancelled");
  assert.equal(retired.retired, true);
  assert.deepEqual(h.bridge.getExecutorIds(), []);
  await assert.rejects(bound.executor({ task: TASK, step }), /runtime binding was revoked or retired/i,
    "A caller retaining the old callback must not execute after its binding is retired.");
  assert.equal(h.records.toolCalls.length, 1, "A stale executor reference must not reach a tool after retirement.");
  assert.equal(h.records.reservations.length, 1, "A stale executor reference must not reserve another invocation.");
  assert.equal(h.records.invocations.length, 1, "A stale executor reference must not create another receipt.");
  assert.equal(h.records.reviews.length, 1, "A stale executor reference must not reach Risk review.");
});
test("temporary specialist executors attach to and detach from the existing Universal Entity Core orchestrator", async () => {
  const h = makeHarness();
  const specialist = await h.createSpecialist();
  const executors = new Map();
  const orchestrator = {
    registerExecutor(id, executor) {
      if (executors.has(id)) throw new Error("duplicate executor");
      executors.set(id, executor);
      return id;
    },
    unregisterExecutor(id) {
      return executors.delete(id);
    },
    getExecutorIds() {
      return [...executors.keys()].sort();
    },
  };
  const attached = await h.bridge.registerWithOrchestrator(orchestrator, specialist);
  assert.equal(attached.registeredWithOrchestrator, true);
  assert.equal(executors.has(attached.executorId), true);
  const step = {
    stepId: "specialist-research",
    agentId: "commander",
    executorId: attached.executorId,
    instruction: "Delegate one bounded research step.",
    expectedOutcome: "A Risk-reviewed result with tool evidence.",
  };
  const output = await executors.get(attached.executorId)({ task: TASK, step });
  assert.equal(output.specialistId, specialist.specialistId);
  await h.bridge.retireForTask(TASK.taskId, "completed");
  assert.deepEqual(orchestrator.getExecutorIds(), []);
});

test("orchestrator executor collisions are rejected rather than overwritten", async () => {
  const h = makeHarness();
  const specialist = await h.createSpecialist();
  const executorId = "entity-core-specialist:" + specialist.specialistId;
  const orchestrator = {
    registerExecutor() { throw new Error("must not overwrite"); },
    unregisterExecutor() { return true; },
    getExecutorIds() { return [executorId]; },
  };
  await assert.rejects(h.bridge.registerWithOrchestrator(orchestrator, specialist), /already occupied/);
  assert.deepEqual(h.bridge.getExecutorIds(), []);
  assert.equal(h.records.bindings.length, 0);
});

test("retirement refuses to purge while the host cannot confirm in-flight execution fencing", async () => {
  const h = makeHarness({
    specialists: {
      disableBinding: async (input) => ({
        disabled: true,
        noInFlightExecutions: false,
        accountId: input.accountId,
        specialistId: input.specialistId,
        taskId: input.taskBinding.taskId,
        traceId: input.taskBinding.traceId,
        executionRunId: input.taskBinding.executionRunId,
      }),
    },
  });
  const { bound } = await bindDefault(h);
  await assert.rejects(h.bridge.retire(bound.specialistId, "cancelled"), /runtime binding is revoked and in-flight work is fenced/);
  assert.equal(h.records.memoryPurges.length, 0);
  assert.equal(h.records.workspacePurges.length, 0);
  assert.equal(h.records.retirements.length, 0);
  assert.deepEqual(h.bridge.getExecutorIds(), [bound.executorId]);
});

test("private-store purge receipts must match the exact specialist task, trace and run", async () => {
  const h = makeHarness({
    memory: {
      purge: async (input) => ({
        purged: true,
        accountId: input.accountId,
        specialistId: input.specialistId,
        taskId: "another-task",
        traceId: input.taskBinding.traceId,
        executionRunId: input.taskBinding.executionRunId,
        namespace: input.namespace,
      }),
    },
  });
  const { bound } = await bindDefault(h);
  await assert.rejects(h.bridge.retire(bound.specialistId, "failed"), /confirmed private-memory purge/);
  assert.equal(h.records.disables.length, 1);
  assert.equal(h.records.workspacePurges.length, 0);
  assert.deepEqual(h.bridge.getExecutorIds(), []);
  assert.equal(h.records.retirements.length, 0);
});

test("a confirmed revocation removes local executor before a failed private-store purge", async () => {
  const h = makeHarness({
    memory: {
      purge: async (input) => ({
        purged: false, accountId: input.accountId, specialistId: input.specialistId, namespace: input.namespace,
      }),
    },
  });
  const { bound } = await bindDefault(h);
  await assert.rejects(h.bridge.retire(bound.specialistId, "failed"), /confirmed private-memory purge/);
  assert.equal(h.records.disables.length, 1);
  assert.equal(h.records.workspacePurges.length, 0);
  assert.deepEqual(h.bridge.getExecutorIds(), []);
  assert.equal(h.records.retirements.length, 0);
});

test("parent task closeout disables binding and confirms both private-data purges", async () => {
  const h = makeHarness();
  const { specialist, bound } = await bindDefault(h);
  const results = await h.bridge.retireForTask(TASK.taskId, "completed");
  assert.equal(results.length, 1);
  assert.equal(results[0].specialistId, specialist.specialistId);
  assert.equal(h.records.retirements[0].disableRuntimeBinding, true);
  assert.equal(h.records.retirements[0].purgePrivateMemory, true);
  assert.equal(h.records.retirements[0].purgePrivateWorkspace, true);
  assert.deepEqual(h.bridge.getExecutorIds(), []);
});

test("a final lifecycle write failure does not restore an already revoked specialist executor", async () => {
  const h = makeHarness({
    specialists: {
      retire: async (input) => ({
        retired: true, bindingDisabled: true, privateMemoryPurged: true,
        privateWorkspacePurged: false, accountId: input.accountId,
        specialistId: input.specialistId, taskId: input.taskBinding.taskId,
        traceId: input.taskBinding.traceId, executionRunId: input.taskBinding.executionRunId,
      }),
    },
  });
  const { bound } = await bindDefault(h);
  await assert.rejects(h.bridge.retire(bound.specialistId, "failed"), /remains incomplete/);
  assert.deepEqual(h.bridge.getExecutorIds(), []);
  assert.equal(h.records.disables.length, 1);
  assert.equal(h.records.memoryWrites.length, 0);
});

test("expiry cleanup reads only the authenticated owner's active specialist records", async () => {
  const h = makeHarness();
  const { specialist } = await (async () => {
    const s = await h.createSpecialist();
    return { specialist: s };
  })();
  h.setNow(new Date(specialist.lifecycle.expiresAt));
  const results = await h.bridge.retireExpired();
  assert.equal(results.length, 1);
  assert.equal(results[0].reason, "expired");
});

test("cancelled orchestrator signal stops the specialist before external work", async () => {
  const h = makeHarness();
  const { bound, step } = await bindDefault(h);
  const controller = new AbortController();
  controller.abort(new Error("owner cancelled"));
  await assert.rejects(bound.executor({ task: TASK, step, signal: controller.signal }), /cancelled|budget/);
  assert.equal(h.records.toolCalls.length, 0);
});


test("former-owner closeout revokes and purges the exact task after an account switch", async () => {
  let cleanupInput;
  const h = makeHarness({
    specialists: {
      retireAfterOwnerSwitch: async (input) => {
        cleanupInput = input;
        return {
          retired: true,
          bindingDisabled: true,
          privateMemoryPurged: true,
          privateWorkspacePurged: true,
          accountId: input.accountId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          executionSessionId: input.executionSessionId,
          specialistIds: [specialistId],
          interruptedReservationCount: 1,
        };
      },
    },
  });
  const { specialist, bound } = await bindDefault(h);
  const specialistId = specialist.specialistId;
  h.setAccount("00000000-0000-4000-8000-000000000002");

  const result = await h.bridge.retireForTaskAfterOwnerSwitch({
    accountId: ACCOUNT,
    taskBinding: {
      taskId: TASK.taskId,
      traceId: TASK.traceId,
      executionRunId: TASK.executionRunId,
    },
    executionSessionId: "former-owner-session-001",
    reason: "cancelled",
  });

  assert.equal(cleanupInput.accountId, ACCOUNT);
  assert.deepEqual(cleanupInput.taskBinding, {
    taskId: TASK.taskId,
    traceId: TASK.traceId,
    executionRunId: TASK.executionRunId,
  });
  assert.equal(cleanupInput.executionSessionId, "former-owner-session-001");
  assert.equal(cleanupInput.requireTerminalTask, true);
  assert.equal(cleanupInput.requireDifferentAuthenticatedAccount, true);
  assert.equal(cleanupInput.requireLocalOnlyCleanup, true);
  assert.equal(result.retired, true);
  assert.equal(result.bindingDisabled, true);
  assert.equal(result.privateMemoryPurged, true);
  assert.equal(result.privateWorkspacePurged, true);
  assert.deepEqual(result.specialistIds, [specialistId]);
  assert.equal(result.interruptedReservationCount, 1);
  assert.deepEqual(h.bridge.getExecutorIds(), [],
    "A confirmed former-owner cleanup must detach the old local executor.");
  assert.ok(bound.executorId.startsWith("entity-core-specialist:"));
});
