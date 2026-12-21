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
      taskId: "chromium-risk-veto-parent-task",
      traceId: "chromium-risk-veto-trace",
      executionRunId: "chromium-risk-veto-run",
      ownerId: accountId,
      objective: "Check that a failed independent Risk review blocks temporary-specialist publication.",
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
      toolCalls: [],
      reservations: [],
      invocations: [],
      riskReviews: [],
      memoryWrites: [],
      workspaceWrites: [],
    };
    let specialist;
    let synthesisCalls = 0;
    let riskReviewReceipt = null;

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
      makeId: () => "entity-specialist_chromium-risk-veto",
    });

    const bridge = createEntityCoreSpecialistRuntimeBridge({
      getAuthenticatedAccountId: async () => accountId,
      tools: {
        listContracts: async () => [contract],
        invoke: async (input) => {
          records.toolCalls.push({ toolId: input.contract.toolId, input: input.input });
          return { items: [{ title: "Synthetic source lead", url: "https://example.test/risk-veto-source" }] };
        },
      },
      authorizeToolInvocation: async () => true,
      plan: async () => ({
        summary: "Use one bounded read-only public search.",
        toolCalls: [{ toolContractId: contract.contractId, input: { query: "risk veto browser acceptance" } }],
      }),
      synthesize: async ({ toolResults }) => {
        synthesisCalls += 1;
        const evidenceRefs = toolResults.map((item) => item.invocationReceiptId);
        return {
          summary: "A candidate deliverable requiring independent Risk review.",
          result: { findings: ["Synthetic candidate finding."] },
          memoryEntries: [{ title: "candidate", content: "not saved unless Risk passes", evidenceRefs }],
          workspaceEntries: [{ title: "candidate", content: "not saved unless Risk passes", evidenceRefs }],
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
          bindingId: "chromium-risk-veto-binding",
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
            receiptId: "chromium-risk-veto-tool-receipt",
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
        riskReviewReceipt = {
          persisted: true,
          reviewerAgentId: "risk-auditor",
          passed: false,
          status: "failed",
          explanation: "Synthetic independent Risk veto fixture.",
          accountId: input.accountId,
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          specialistId: input.specialistId,
          bindingId: input.bindingId,
          deliverableHash: input.deliverableHash,
          reviewOutputHash: "sha256:" + "1".repeat(64),
          toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
          receiptId: "chromium-risk-veto-review-receipt",
        };
        return riskReviewReceipt;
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
      scope: "Use public sources only and publish nothing unless Risk approves.",
      limits: { maxWallTimeMs: 10_000 },
    });
    const registration = await bridge.register(specialist);
    const step = {
      stepId: "specialist-risk-veto-search",
      agentId: "commander",
      executorId: registration.executorId,
      instruction: "Run one bounded search, synthesize and submit the candidate to Risk.",
      expectedOutcome: "A Risk-approved source-backed deliverable.",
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
      toolCalls: records.toolCalls.length,
      reservations: records.reservations.length,
      invocations: records.invocations.map((item) => ({ status: item.status, receiptId: "chromium-risk-veto-tool-receipt" })),
      synthesisCalls,
      riskReviewRequestCount: records.riskReviews.length,
      riskReviewReceipt: riskReviewReceipt && {
        reviewerAgentId: riskReviewReceipt.reviewerAgentId,
        passed: riskReviewReceipt.passed,
        status: riskReviewReceipt.status,
        receiptId: riskReviewReceipt.receiptId,
        deliverableHash: riskReviewReceipt.deliverableHash,
        toolInvocationReceiptIds: riskReviewReceipt.toolInvocationReceiptIds,
      },
      memoryWrites: records.memoryWrites.length,
      workspaceWrites: records.workspaceWrites.length,
    };
  });

  assert.match(result.executionError || "", /Risk Auditor vetoed the specialist deliverable/);
  assert.equal(result.deliverableReturned, false, "A vetoed temporary-specialist deliverable must not reach Commander.");
  assert.equal(result.toolCalls, 1);
  assert.equal(result.reservations, 1);
  assert.equal(result.invocations.length, 1);
  assert.equal(result.invocations[0].status, "succeeded", "The source retrieval receipt remains distinct from the failed deliverable review.");
  assert.equal(result.synthesisCalls, 1, "The candidate is synthesized before the independent Risk gate.");
  assert.equal(result.riskReviewRequestCount, 1);
  assert.equal(result.riskReviewReceipt.reviewerAgentId, "risk-auditor");
  assert.equal(result.riskReviewReceipt.passed, false);
  assert.equal(result.riskReviewReceipt.status, "failed");
  assert.equal(result.riskReviewReceipt.receiptId, "chromium-risk-veto-review-receipt");
  assert.match(result.riskReviewReceipt.deliverableHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(result.riskReviewReceipt.toolInvocationReceiptIds, ["chromium-risk-veto-tool-receipt"]);
  assert.equal(result.memoryWrites, 0, "Risk veto must prevent private-memory persistence.");
  assert.equal(result.workspaceWrites, 0, "Risk veto must prevent private-workspace persistence.");

  console.log("PASS: Chromium executed the real Entity Core specialist factory/runtime bridge; independent Risk Auditor veto blocked Commander-facing output and both private-store writes while preserving separate tool and failed-review receipts (synthetic host adapters only).");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
