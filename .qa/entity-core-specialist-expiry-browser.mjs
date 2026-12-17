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
      taskId: "chromium-expiry-parent-task",
      traceId: "chromium-expiry-trace",
      executionRunId: "chromium-expiry-run",
      ownerId: accountId,
      objective: "Verify task-scoped specialist expiry while a tool call is in flight.",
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
      reservations: [],
      invocations: [],
      memoryWrites: [],
      workspaceWrites: [],
      riskReviews: [],
      toolCalls: [],
    };
    let specialist;
    let synthesisCalls = 0;
    let releaseTool;
    let markToolStarted;
    let markToolAborted;
    const toolStarted = new Promise((resolve) => { markToolStarted = resolve; });
    const toolAborted = new Promise((resolve) => { markToolAborted = resolve; });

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
      makeId: () => "entity-specialist_chromium-expiry",
    });

    const bridge = createEntityCoreSpecialistRuntimeBridge({
      getAuthenticatedAccountId: async () => accountId,
      tools: {
        listContracts: async () => [contract],
        invoke: async (input) => {
          records.toolCalls.push({ toolId: input.contract.toolId, started: true });
          markToolStarted();
          await new Promise((resolve) => {
            releaseTool = resolve;
            if (input.signal.aborted) markToolAborted();
            else input.signal.addEventListener("abort", markToolAborted, { once: true });
          });
          // This adapter deliberately ignores AbortSignal and returns after
          // expiry, modelling a remote/local provider that is not cooperative.
          return { items: [{ title: "Late result", url: "https://example.test/late-result" }] };
        },
      },
      authorizeToolInvocation: async () => true,
      plan: async () => ({
        summary: "Perform one bounded public search.",
        toolCalls: [{ toolContractId: contract.contractId, input: { query: "bounded public research" } }],
      }),
      synthesize: async () => {
        synthesisCalls += 1;
        return {
          summary: "This must not be reached after expiry.",
          result: { findings: ["Must not be published."] },
          memoryEntries: [{ title: "late", content: "must not persist", evidenceRefs: [] }],
          workspaceEntries: [{ title: "late", content: "must not persist", evidenceRefs: [] }],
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
          bindingId: "chromium-expiry-binding",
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
            receiptId: "chromium-expiry-failure-receipt",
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
          accountId: input.accountId,
          taskId: input.task.taskId,
          traceId: input.task.traceId,
          executionRunId: input.task.executionRunId,
          specialistId: input.specialistId,
          bindingId: input.bindingId,
          deliverableHash: input.deliverableHash,
          reviewOutputHash: "sha256:" + "0".repeat(64),
          toolInvocationReceiptIds: [...input.toolInvocationReceiptIds],
          receiptId: "unexpected-risk-review",
        };
      },
      now: () => new Date(),
    });

    const wait = (promise, label) => Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out.")), 8_000)),
    ]);

    specialist = await factory.create({
      templateId: "public-source-domain-researcher.v1",
      taskBinding: {
        taskId: task.taskId,
        traceId: task.traceId,
        executionRunId: task.executionRunId,
      },
      objective: "Research one bounded public domain question.",
      scope: "Read anonymous public sources only; do not persist results after expiry.",
      limits: { maxWallTimeMs: 1_500 },
    });
    const registration = await bridge.register(specialist);
    const step = {
      stepId: "specialist-expiry-search",
      agentId: "commander",
      executorId: registration.executorId,
      instruction: "Run one public search within the specialist's reviewed resource budget.",
      expectedOutcome: "A source-backed, Risk-reviewed specialist result.",
    };

    const execution = registration.executor({ task, step });
    await wait(toolStarted, "Specialist tool invocation");
    await wait(toolAborted, "Specialist expiry abort");
    const signalAbortedBeforeRelease = true;
    releaseTool();

    let executionError = null;
    try {
      await wait(execution, "Specialist execution closeout");
    } catch (error) {
      executionError = error instanceof Error ? error.message : String(error);
    }

    return {
      signalAbortedBeforeRelease,
      executionError,
      toolCalls: records.toolCalls.length,
      reservations: records.reservations.length,
      invocations: records.invocations.map((item) => ({
        status: item.status,
        hasOutput: Object.hasOwn(item, "output"),
        error: item.error ?? null,
      })),
      synthesisCalls,
      riskReviewCalls: records.riskReviews.length,
      memoryWrites: records.memoryWrites.length,
      workspaceWrites: records.workspaceWrites.length,
      specialistId: specialist.specialistId,
    };
  });

  assert.equal(result.signalAbortedBeforeRelease, true, "The browser runtime must abort the specialist at its wall-time deadline.");
  assert.match(result.executionError || "", /Specialist tool public-search failed; its failure receipt was preserved/);
  assert.equal(result.toolCalls, 1, "The public tool must have started before the deadline.");
  assert.equal(result.reservations, 1, "The durable invocation budget must remain consumed.");
  assert.equal(result.invocations.length, 1, "The late provider return must leave exactly one durable receipt.");
  assert.equal(result.invocations[0].status, "failed", "A post-expiry return must not become successful evidence.");
  assert.equal(result.invocations[0].hasOutput, false, "The failure receipt must not contain provider output.");
  assert.equal(result.synthesisCalls, 0, "Commander-facing synthesis must not receive late output.");
  assert.equal(result.riskReviewCalls, 0, "Risk Auditor must not review late output.");
  assert.equal(result.memoryWrites, 0, "Late output must not enter specialist private memory.");
  assert.equal(result.workspaceWrites, 0, "Late output must not enter specialist private workspace.");

  console.log("PASS: Chromium executed the real Entity Core specialist factory/runtime bridge; an abort-ignoring tool returned after expiry and produced only a failed receipt, with no synthesis, Risk review or private-store writes (synthetic host adapters; no production owner/device claim).");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
