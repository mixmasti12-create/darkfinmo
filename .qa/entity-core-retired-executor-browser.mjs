import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded" });

  const result = await page.evaluate(async () => {
    const { createEntityCoreSpecialistFactory } = await import("/src/entity-core-specialist-factory.mjs");
    const { createEntityCoreSpecialistRuntimeBridge } = await import("/src/entity-core-specialist-runtime-bridge.mjs");

    const accountId = "00000000-0000-4000-8000-000000000001";
    const task = {
      taskId: "chromium-retired-executor-parent-task",
      traceId: "chromium-retired-executor-trace",
      executionRunId: "chromium-retired-executor-run",
      ownerId: accountId,
      objective: "Verify a retired temporary specialist cannot execute through a stale callback.",
      capabilityId: "general.public-web-research",
    };
    const contract = {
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
    };
    const records = {
      toolCalls: 0,
      reservations: 0,
      invocations: 0,
      riskReviews: 0,
      memoryWrites: 0,
      workspaceWrites: 0,
      memoryPurgeCalls: 0,
      workspacePurgeCalls: 0,
      disableCalls: 0,
      retireCalls: 0,
    };
    let specialist;
    let memoryRows = [];
    let workspaceRows = [];

    const factory = createEntityCoreSpecialistFactory({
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
      retireSpecialist: async () => ({
        retired: true,
        privateMemoryPurged: true,
        privateWorkspacePurged: true,
      }),
      now: () => new Date(),
      makeId: () => "entity-specialist_chromium-retired-executor",
    });

    const bindingReceipt = (input) => ({
      accountId: input.accountId,
      specialistId: input.specialistId,
      taskId: input.taskBinding.taskId,
      traceId: input.taskBinding.traceId,
      executionRunId: input.taskBinding.executionRunId,
      namespace: input.namespace,
    });

    const bridge = createEntityCoreSpecialistRuntimeBridge({
      getAuthenticatedAccountId: async () => accountId,
      tools: {
        listContracts: async () => [contract],
        invoke: async () => {
          records.toolCalls += 1;
          return { items: [{ title: "Synthetic source lead", url: "https://example.test/retired-executor-source" }] };
        },
      },
      authorizeToolInvocation: async () => true,
      plan: async () => ({
        summary: "Use one bounded public search.",
        toolCalls: [{ toolContractId: contract.contractId, input: { query: "retired executor fencing" } }],
      }),
      synthesize: async ({ toolResults }) => {
        const evidenceRefs = toolResults.map((item) => item.invocationReceiptId);
        return {
          summary: "A bounded candidate deliverable that is stored only in task-private namespaces.",
          result: { findings: ["Synthetic browser fixture."] },
          memoryEntries: [{ title: "candidate memory", content: "task-scoped only", evidenceRefs }],
          workspaceEntries: [{ title: "candidate workspace", content: "task-scoped only", evidenceRefs }],
        };
      },
      specialists: {
        load: async ({ specialistId }) => {
          if (!specialist || specialist.specialistId !== specialistId) throw new Error("Unknown specialist.");
          return specialist;
        },
        listActive: async () => [specialist],
        persistBinding: async (input) => ({
          persisted: true,
          bindingId: "chromium-retired-executor-binding",
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          toolContractIds: input.toolContractIds,
          validUntil: input.validUntil,
        }),
        reserveToolInvocation: async (input) => {
          records.reservations += 1;
          return {
            accepted: true,
            persisted: true,
            accountId: input.accountId,
            specialistId: input.specialistId,
            bindingId: input.bindingId,
            invocationCount: records.reservations,
          };
        },
        recordToolInvocation: async (input) => {
          records.invocations += 1;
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
            receiptId: "chromium-retired-executor-tool-receipt",
          };
        },
        disableBinding: async (input) => {
          records.disableCalls += 1;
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
          records.retireCalls += 1;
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
        read: async () => [...memoryRows],
        append: async (input) => {
          records.memoryWrites += input.entries.length;
          memoryRows.push(...input.entries);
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
          records.memoryPurgeCalls += 1;
          memoryRows = [];
          return { purged: true, ...bindingReceipt(input) };
        },
      },
      workspaces: {
        load: async () => ({ artifacts: [...workspaceRows] }),
        append: async (input) => {
          records.workspaceWrites += input.entries.length;
          workspaceRows.push(...input.entries);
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
          records.workspacePurgeCalls += 1;
          workspaceRows = [];
          return { purged: true, ...bindingReceipt(input) };
        },
      },
      riskReview: async (input) => {
        records.riskReviews += 1;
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
          reviewOutputHash: "sha256:" + "a".repeat(64),
          toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
          receiptId: "chromium-retired-executor-risk-receipt",
        };
      },
      now: () => new Date(),
    });

    specialist = await factory.create({
      templateId: "public-source-domain-researcher.v1",
      taskBinding: {
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: task.executionRunId,
      },
      objective: "Perform one bounded public-source research step.",
      scope: "Public anonymous sources only; private data remains task-ephemeral.",
    });
    const registration = await bridge.register(specialist);
    const step = {
      stepId: "specialist-retired-executor-search",
      agentId: "commander",
      executorId: registration.executorId,
      instruction: "Run one permitted search and submit the result for Risk review.",
      expectedOutcome: "A Risk-approved result, followed by retirement and purge.",
    };

    const initialOutput = await registration.executor({ task, step });
    const beforeRetirement = {
      outputReturned: Boolean(initialOutput?.riskReviewReceiptId),
      toolCalls: records.toolCalls,
      reservations: records.reservations,
      invocations: records.invocations,
      riskReviews: records.riskReviews,
      memoryRows: memoryRows.length,
      workspaceRows: workspaceRows.length,
      executors: bridge.getExecutorIds().length,
    };

    const firstRetirement = await bridge.retire(registration.specialistId, "completed");
    const afterRetirement = {
      retired: firstRetirement.retired,
      executors: bridge.getExecutorIds().length,
      memoryRows: memoryRows.length,
      workspaceRows: workspaceRows.length,
    };

    let staleExecutorError = null;
    try {
      await registration.executor({ task, step });
    } catch (error) {
      staleExecutorError = error instanceof Error ? error.message : String(error);
    }

    const secondRetirement = await bridge.retire(registration.specialistId, "completed");
    return {
      beforeRetirement,
      afterRetirement,
      staleExecutorError,
      secondRetirement: { retired: secondRetirement.retired, reason: secondRetirement.reason },
      afterStaleAttempt: {
        toolCalls: records.toolCalls,
        reservations: records.reservations,
        invocations: records.invocations,
        riskReviews: records.riskReviews,
        memoryWrites: records.memoryWrites,
        workspaceWrites: records.workspaceWrites,
        memoryRows: memoryRows.length,
        workspaceRows: workspaceRows.length,
        memoryPurgeCalls: records.memoryPurgeCalls,
        workspacePurgeCalls: records.workspacePurgeCalls,
        disableCalls: records.disableCalls,
        retireCalls: records.retireCalls,
        executors: bridge.getExecutorIds().length,
      },
    };
  });

  assert.equal(result.beforeRetirement.outputReturned, true);
  assert.equal(result.beforeRetirement.toolCalls, 1);
  assert.equal(result.beforeRetirement.reservations, 1);
  assert.equal(result.beforeRetirement.invocations, 1);
  assert.equal(result.beforeRetirement.riskReviews, 1);
  assert.equal(result.beforeRetirement.memoryRows, 1);
  assert.equal(result.beforeRetirement.workspaceRows, 1);
  assert.equal(result.afterRetirement.retired, true);
  assert.equal(result.afterRetirement.executors, 0);
  assert.equal(result.afterRetirement.memoryRows, 0);
  assert.equal(result.afterRetirement.workspaceRows, 0);
  assert.match(result.staleExecutorError || "", /runtime binding was revoked or retired/i);
  assert.equal(result.secondRetirement.retired, true,
    "A repeated retirement must remain idempotently confirmed by the owner-scoped host adapters.");
  assert.deepEqual(result.afterStaleAttempt, {
    toolCalls: 1,
    reservations: 1,
    invocations: 1,
    riskReviews: 1,
    memoryWrites: 1,
    workspaceWrites: 1,
    memoryRows: 0,
    workspaceRows: 0,
    memoryPurgeCalls: 2,
    workspacePurgeCalls: 2,
    disableCalls: 2,
    retireCalls: 2,
    executors: 0,
  });

  console.log("PASS: Chromium executed the real Entity Core specialist factory/runtime bridge; retirement revoked the executor, purged both task-private stores, blocked a previously captured callback, and accepted repeated idempotent closeout (synthetic host adapters only).");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
