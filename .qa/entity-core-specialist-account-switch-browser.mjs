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

    const accountA = "00000000-0000-4000-8000-000000000001";
    const accountB = "00000000-0000-4000-8000-000000000002";
    let currentAccountId = accountA;
    let specialist;
    let synthesisCalls = 0;
    const records = {
      toolCalls: [],
      reservations: [],
      invocations: [],
      riskReviews: [],
      memoryWrites: [],
      workspaceWrites: [],
    };
    const task = {
      taskId: "chromium-account-switch-parent-task",
      traceId: "chromium-account-switch-trace",
      executionRunId: "chromium-account-switch-run",
      ownerId: accountA,
      objective: "Verify an account switch fences an in-flight temporary specialist result.",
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
      makeId: () => "entity-specialist_chromium-account-switch",
    });

    const bridge = createEntityCoreSpecialistRuntimeBridge({
      getAuthenticatedAccountId: async () => currentAccountId,
      tools: {
        listContracts: async () => [contract],
        invoke: async (input) => {
          records.toolCalls.push({
            accountIdAtInvocation: currentAccountId,
            toolId: input.contract.toolId,
            taskId: input.task.taskId,
          });
          // Simulate a signed-in account switch while the permitted tool call
          // is in flight. Its result belongs to the previous account context.
          currentAccountId = accountB;
          return { items: [{ title: "Former-account result", url: "https://example.test/former-account" }] };
        },
      },
      authorizeToolInvocation: async () => true,
      plan: async () => ({
        summary: "Use one bounded read-only public search.",
        toolCalls: [{ toolContractId: contract.contractId, input: { query: "account switch fencing" } }],
      }),
      synthesize: async () => {
        synthesisCalls += 1;
        return {
          summary: "Must not publish after an account switch.",
          result: { findings: ["Cross-account result blocked."] },
          memoryEntries: [],
          workspaceEntries: [],
        };
      },
      specialists: {
        load: async ({ accountId, specialistId }) => {
          if (accountId !== accountA || !specialist || specialist.specialistId !== specialistId) {
            throw new Error("Unknown account-scoped specialist.");
          }
          return specialist;
        },
        listActive: async ({ accountId }) => accountId === accountA ? [specialist] : [],
        persistBinding: async (input) => ({
          persisted: true,
          bindingId: "chromium-account-switch-binding",
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
          toolContractIds: input.toolContractIds,
          validUntil: input.validUntil,
        }),
        reserveToolInvocation: async (input) => {
          records.reservations.push(input);
          return {
            accepted: true,
            persisted: true,
            accountId: input.accountId,
            specialistId: input.specialistId,
            bindingId: input.bindingId,
            invocationCount: 1,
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
            receiptId: "chromium-account-switch-tool-receipt",
          };
        },
        disableBinding: async (input) => ({
          disabled: true,
          noInFlightExecutions: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
        }),
        retire: async (input) => ({
          retired: true,
          bindingDisabled: true,
          privateMemoryPurged: true,
          privateWorkspacePurged: true,
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.taskBinding.taskId,
          traceId: input.taskBinding.traceId,
          executionRunId: input.taskBinding.executionRunId,
        }),
      },
      memory: {
        read: async () => [],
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
        purge: async () => ({ purged: true }),
      },
      workspaces: {
        load: async () => ({ artifacts: [] }),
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
        purge: async () => ({ purged: true }),
      },
      riskReview: async (input) => {
        records.riskReviews.push(input);
        return {
          persisted: true,
          reviewerAgentId: "risk-auditor",
          passed: true,
          status: "passed",
          receiptId: "chromium-account-switch-risk-receipt",
          accountId: input.accountId,
          specialistId: input.specialistId,
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          bindingId: input.bindingId,
          deliverableHash: input.deliverableHash,
          reviewOutputHash: "sha256:" + "2".repeat(64),
          toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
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
      objective: "Research one bounded public question under independent review.",
      scope: "Use public sources only; account switching must invalidate all in-flight output.",
      limits: { maxWallTimeMs: 10_000 },
    });

    const registration = await bridge.register(specialist);
    const step = {
      stepId: "specialist-account-switch-search",
      agentId: "commander",
      executorId: registration.executorId,
      instruction: "Run one bounded public search and preserve account isolation.",
      expectedOutcome: "A result attached only to the account that authorized the task.",
    };

    let deliverableReturned = false;
    let executionError = null;
    try {
      await registration.executor({ task, step });
      deliverableReturned = true;
    } catch (error) {
      executionError = error instanceof Error ? error.message : String(error);
    }

    return {
      executionError,
      deliverableReturned,
      activeAccountId: currentAccountId,
      originalAccountId: accountA,
      switchedAccountId: accountB,
      toolCalls: records.toolCalls,
      reservations: records.reservations.length,
      invocations: records.invocations.length,
      synthesisCalls,
      riskReviews: records.riskReviews.length,
      memoryWrites: records.memoryWrites.length,
      workspaceWrites: records.workspaceWrites.length,
    };
  });

  assert.match(result.executionError || "", /Owner account changed while a specialist tool was executing/);
  assert.equal(result.deliverableReturned, false, "A prior-account result must not reach Commander.");
  assert.equal(result.activeAccountId, result.switchedAccountId);
  assert.equal(result.toolCalls.length, 1, "The test must switch accounts while the tool is actually in flight.");
  assert.equal(result.toolCalls[0].accountIdAtInvocation, result.originalAccountId);
  assert.equal(result.reservations, 1, "The scoped tool budget is reserved before execution.");
  assert.equal(result.invocations, 0, "No attachable success receipt may be recorded after the account switch.");
  assert.equal(result.synthesisCalls, 0, "Commander-facing synthesis must not receive cross-account output.");
  assert.equal(result.riskReviews, 0, "Risk review must not run against output from a different account context.");
  assert.equal(result.memoryWrites, 0, "No private memory may be written after the account switch.");
  assert.equal(result.workspaceWrites, 0, "No private workspace may be written after the account switch.");

  console.log("PASS: Chromium executed the real Entity Core specialist factory/runtime bridge; an in-flight account switch fenced the former-account result before receipt attachment, synthesis, Risk review or private-store writes. Synthetic authenticated-session adapters only; no owner sign-in or real account data was used.");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
