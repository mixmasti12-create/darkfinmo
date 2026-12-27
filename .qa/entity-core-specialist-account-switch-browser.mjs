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
    let accountSwitchPhase = "during_tool";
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
          if (accountSwitchPhase === "during_tool") currentAccountId = accountB;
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
          // Exercise the narrower time-of-check/time-of-use window after the
          // bridge has rechecked the owner but while the old-owner receipt is
          // being persisted. The receipt must stay bound to account A and the
          // bridge must stop before Commander synthesis.
          if (accountSwitchPhase === "during_receipt") currentAccountId = accountB;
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

    let firstDeliverableReturned = false;
    let firstExecutionError = null;
    try {
      await registration.executor({ task, step });
      firstDeliverableReturned = true;
    } catch (error) {
      firstExecutionError = error instanceof Error ? error.message : String(error);
    }
    const duringToolSwitch = {
      executionError: firstExecutionError,
      deliverableReturned: firstDeliverableReturned,
      activeAccountId: currentAccountId,
      toolCalls: records.toolCalls.length,
      reservations: records.reservations.length,
      invocations: records.invocations.length,
      synthesisCalls,
      riskReviews: records.riskReviews.length,
      memoryWrites: records.memoryWrites.length,
      workspaceWrites: records.workspaceWrites.length,
    };

    // Reset to the original owner and exercise a separate boundary: the
    // authenticated account changes inside the durable invocation-receipt
    // adapter, after the bridge's post-tool account check has already passed.
    currentAccountId = accountA;
    accountSwitchPhase = "during_receipt";
    const beforeReceiptSwitch = {
      toolCalls: records.toolCalls.length,
      reservations: records.reservations.length,
      invocations: records.invocations.length,
      synthesisCalls,
      riskReviews: records.riskReviews.length,
      memoryWrites: records.memoryWrites.length,
      workspaceWrites: records.workspaceWrites.length,
    };
    let secondDeliverableReturned = false;
    let secondExecutionError = null;
    try {
      await registration.executor({ task, step });
      secondDeliverableReturned = true;
    } catch (error) {
      secondExecutionError = error instanceof Error ? error.message : String(error);
    }
    const duringReceiptSwitch = {
      executionError: secondExecutionError,
      deliverableReturned: secondDeliverableReturned,
      activeAccountId: currentAccountId,
      toolCalls: records.toolCalls.length - beforeReceiptSwitch.toolCalls,
      reservations: records.reservations.length - beforeReceiptSwitch.reservations,
      invocations: records.invocations.length - beforeReceiptSwitch.invocations,
      invocationAccountIds: records.invocations.slice(beforeReceiptSwitch.invocations).map((item) => item.accountId),
      synthesisCalls: synthesisCalls - beforeReceiptSwitch.synthesisCalls,
      riskReviews: records.riskReviews.length - beforeReceiptSwitch.riskReviews,
      memoryWrites: records.memoryWrites.length - beforeReceiptSwitch.memoryWrites,
      workspaceWrites: records.workspaceWrites.length - beforeReceiptSwitch.workspaceWrites,
    };

    return {
      originalAccountId: accountA,
      switchedAccountId: accountB,
      duringToolSwitch,
      duringReceiptSwitch,
    };
  });

  assert.match(result.duringToolSwitch.executionError || "", /Owner account changed while a specialist tool was executing/);
  assert.equal(result.duringToolSwitch.deliverableReturned, false, "A former-account tool result must not reach Commander.");
  assert.equal(result.duringToolSwitch.activeAccountId, result.switchedAccountId);
  assert.equal(result.duringToolSwitch.toolCalls, 1, "The first scenario must switch accounts during the actual tool call.");
  assert.equal(result.duringToolSwitch.reservations, 1, "The first scenario reserves its scoped invocation budget.");
  assert.equal(result.duringToolSwitch.invocations, 0, "A result from the former account must not receive a success receipt.");
  assert.equal(result.duringToolSwitch.synthesisCalls, 0, "The first scenario must not invoke Commander synthesis.");
  assert.equal(result.duringToolSwitch.riskReviews, 0);
  assert.equal(result.duringToolSwitch.memoryWrites, 0);
  assert.equal(result.duringToolSwitch.workspaceWrites, 0);

  assert.match(result.duringReceiptSwitch.executionError || "", /Owner account changed before specialist synthesis/);
  assert.equal(result.duringReceiptSwitch.deliverableReturned, false, "A former-account receipt must not allow a deliverable to return.");
  assert.equal(result.duringReceiptSwitch.activeAccountId, result.switchedAccountId);
  assert.equal(result.duringReceiptSwitch.toolCalls, 1, "The second scenario completes one bounded tool call.");
  assert.equal(result.duringReceiptSwitch.reservations, 1);
  assert.equal(result.duringReceiptSwitch.invocations, 1, "The receipt is persisted only in the original owner's scope.");
  assert.deepEqual(result.duringReceiptSwitch.invocationAccountIds, [result.originalAccountId]);
  assert.equal(result.duringReceiptSwitch.synthesisCalls, 0, "The account check after receipt persistence must fence Commander synthesis.");
  assert.equal(result.duringReceiptSwitch.riskReviews, 0, "No Risk review may run after the owner switch.");
  assert.equal(result.duringReceiptSwitch.memoryWrites, 0, "No private memory may be written after the owner switch.");
  assert.equal(result.duringReceiptSwitch.workspaceWrites, 0, "No private workspace may be written after the owner switch.");

  console.log("PASS: Chromium executed the real Entity Core specialist factory/runtime bridge; account switches during tool execution and during old-owner receipt persistence were fenced before Commander synthesis, Risk review or private-store writes. Synthetic authenticated-session adapters only; no owner sign-in or real account data was used.");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
