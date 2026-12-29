import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTITY_CORE_AGENT_IDS,
  ENTITY_CORE_AGENT_PROFILES,
  createEntityCoreAgentRuntime,
} from "../src/entity-core-agent-runtime.mjs";
import { createInitialEntityState } from "../src/autonomous-entity-core.ts";
import { createEntityCoreAgentCapabilityExecutors } from "../src/entity-core-agent-dispatch.mjs";
import { createEntityCoreAgentStateAdapters } from "../src/entity-core-agent-state-adapters.mjs";
import { reviewFirstPartyExperience } from "../src/entity-core-experience-review.ts";
import { verifyEntityCoreExperienceReview } from "../src/entity-core-experience-review-audit.mjs";
import { createUniversalEntityOrchestrator } from "../src/entity-core-orchestrator.mjs";
import { verifyEntityCoreFinanceReport } from "../src/entity-core-finance-report-audit.mjs";

const FINANCE_REPORT_UX_CHECKS = [
  "report_length_bounded",
  "report_section_hierarchy_clear",
  "request_scope_visible",
  "accepted_sources_attributed",
  "limitations_and_no_trade_boundary_visible",
];

function financeReportUxReceipt(reportSha256, evidenceRefs = ["memory-finance-1"]) {
  return {
    reviewType: "finance-report-presentation-review.v1",
    reportSha256,
    verificationStatus: "passed",
    summary: "UX Intelligence completed bounded presentation checks for the exact report.",
    evidenceRefs: [...evidenceRefs],
    checks: FINANCE_REPORT_UX_CHECKS.map((checkId) => ({ checkId, status: "passed" })),
  };
}
import {
  buildEntityCorePublicResearchRetrievalSummary,
  buildEntityCorePublicResearchReportText,
  verifyEntityCorePublicResearchReport,
} from "../src/entity-core-public-research-report-audit.mjs";
import {
  buildEntityCoreLocalDocumentReportText,
  createEntityCoreLocalDocumentManifest,
  verifyEntityCoreLocalDocumentReport,
} from "../src/entity-core-local-document-report-audit.mjs";
import {
  buildEntityCoreConnectorReportText,
  createEntityCoreConnectorEvidenceManifest,
  verifyEntityCoreConnectorReport,
} from "../src/entity-core-connector-report-audit.mjs";

function makeRuntime(overrides = {}) {
  const calls = { memoryReads: [], memoryWrites: [], checkpointLoads: [], checkpoints: [], skills: [], workspaces: [], authorization: [] };
  const runtime = createEntityCoreAgentRuntime({
    handlers: {
      "data-scout": async ({ identity, privateMemory, resumeCheckpoint, skills, workspace, modelCentre }) => {
        assert.equal(identity.agentId, "data-scout");
        assert.equal(privateMemory[0].owner, "data-scout");
        assert.equal(resumeCheckpoint.checkpointOwner, "data-scout");
        assert.equal(skills[0].agentId, "data-scout");
        assert.equal(workspace.owner, "data-scout");
        assert.equal(modelCentre.id, "shared-model-centre");
        return {
          summary: "Collected two source leads.",
          evidenceRefs: ["source-1", "source-2"],
          memoryEntries: [{ title: "Research pattern", content: "Prefer primary sources and retain retrieval timestamps." }],
        };
      },
      ...(overrides.handlers ?? {}),
    },
    memory: {
      read: async ({ agentId, taskId, limit }) => {
        calls.memoryReads.push({ agentId, taskId, limit });
        return [{ owner: agentId, title: "Private note" }];
      },
      append: async ({ agentId, entries }) => {
        calls.memoryWrites.push({ agentId, entries });
      },
      ...(overrides.memory ?? {}),
    },
    checkpoints: {
      load: async ({ agentId, taskId }) => {
        calls.checkpointLoads.push({ agentId, taskId });
        return { checkpointOwner: agentId, resume: true };
      },
      save: async (checkpoint) => { calls.checkpoints.push(checkpoint); },
      ...(overrides.checkpoints ?? {}),
    },
    loadSkills: async ({ agentId }) => {
      calls.skills.push(agentId);
      return [{ agentId, skillId: agentId + ".approved-skill" }];
    },
    createWorkspace: async ({ agentId }) => {
      calls.workspaces.push(agentId);
      return { owner: agentId, files: [] };
    },
    modelCentre: { id: "shared-model-centre" },
    ...overrides,
    authorize: async (request) => {
      calls.authorization.push(request);
      return overrides.authorize ? overrides.authorize(request) : true;
    },
  });
  return { runtime, calls };
}

function invocation(agentId = "data-scout", executorId = "entity-core-agent:data-scout") {
  return {
    task: {
      taskId: "task-1",
      traceId: "trace-1",
      objective: "Research this user request.",
      capabilityId: "general.public-web-research",
      status: "running",
    },
    step: {
      stepId: "collect",
      instruction: "Collect public evidence.",
      expectedOutcome: "Timestamped evidence records.",
      agentId,
      executorId,
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  };
}

test("authenticated account identity is forwarded to all Entity Core private workspace and checkpoint operations", async () => {
  const accountId = "11111111-1111-4111-8111-111111111111";
  const seen = { memoryRead: null, memoryWrite: null, checkpointLoad: null, checkpointWrites: [], workspaceLoad: null, workspaceWrite: null };
  const { runtime } = makeRuntime({
    handlers: {
      "data-scout": async () => ({
        summary: "Owner-scoped report summary.",
        evidenceRefs: ["source-a"],
        memoryEntries: [{ title: "Research preference", content: "Prioritize primary sources." }],
        workspaceEntries: [{ title: "Research notes", content: "Bounded owner-specific research notes." }],
      }),
    },
    memory: {
      read: async (input) => {
        seen.memoryRead = input;
        return [];
      },
      append: async (input) => { seen.memoryWrite = input; },
    },
    checkpoints: {
      load: async (input) => {
        seen.checkpointLoad = input;
        return null;
      },
      save: async (input) => { seen.checkpointWrites.push(input); },
    },
    workspaces: {
      load: async (input) => {
        seen.workspaceLoad = input;
        return { agentId: input.agentId, taskId: input.taskId, traceId: input.traceId, artifacts: [] };
      },
      append: async (input) => { seen.workspaceWrite = input; },
    },
  });
  const request = invocation();
  request.task.executionRunId = "owner-bound-run";
  request.context.entityCoreCanonicalAccountId = accountId;
  await runtime.getExecutors()["entity-core-agent:data-scout"](request);

  assert.equal(seen.memoryRead.accountId, accountId);
  assert.equal(seen.checkpointLoad.accountId, accountId);
  assert.equal(seen.workspaceLoad.accountId, accountId);
  assert.equal(seen.memoryWrite.accountId, accountId);
  assert.ok(seen.checkpointWrites.length >= 2);
  assert.ok(seen.checkpointWrites.every((item) => item.accountId === accountId));
  assert.equal(seen.workspaceWrite.accountId, accountId);
});

test("agent Model Centre calls are bound to immutable role, task, run, step and selected-provider identity", async () => {
  const calls = [];
  const statusProviders = [];
  const centre = {
    defaultProviderId: "browser-webgpu",
    getStatus: async () => { throw new Error("The scoped status read must not follow a changed default provider."); },
    getProviderStatus: async (providerId) => {
      statusProviders.push(providerId);
      return { providerId, status: "ready" };
    },
    generate: async (messages, options) => {
      calls.push({ method: "generate", messages, options });
      return { content: "A bounded specialist result." };
    },
    generateStreaming: async (messages, options, onPartialText) => {
      calls.push({ method: "generateStreaming", messages, options });
      if (typeof onPartialText === "function") onPartialText("partial");
      return { content: "A streamed specialist result." };
    },
    recommendModels: async () => { throw new Error("Agent handlers must not receive recommendation or provider-mutation APIs."); },
    setDefaultProviderId: () => { throw new Error("Agent handlers must not receive provider-mutation APIs."); },
  };
  const { runtime } = makeRuntime({
    modelCentre: centre,
    handlers: {
      "data-scout": async ({ modelCentre }) => {
        const status = await modelCentre.getStatus();
        assert.equal(status.providerId, "browser-webgpu");
        const ordinary = await modelCentre.generate(
          [{ role: "user", content: "Summarize these supplied sources." }],
          { temperature: 0.2, maxTokens: 128 },
        );
        const streamed = await modelCentre.generateStreaming(
          [{ role: "user", content: "Stream the evidence summary." }],
          { temperature: 0.1, maxTokens: 96 },
          () => {},
        );
        assert.equal(ordinary.content, "A bounded specialist result.");
        assert.equal(streamed.content, "A streamed specialist result.");
        assert.equal(modelCentre.defaultProviderId, "browser-webgpu");
        assert.equal(typeof modelCentre.recommendModels, "undefined");
        assert.equal(typeof modelCentre.setDefaultProviderId, "undefined");
        await assert.rejects(
          () => modelCentre.generate([], { agentId: "risk-auditor" }),
          /cannot override its immutable agentId binding/,
        );
        await assert.rejects(
          () => modelCentre.generate([], { sourceTaskId: "another-task" }),
          /cannot override its immutable sourceTaskId binding/,
        );
        await assert.rejects(
          () => modelCentre.generate([], { sourceStepId: "another-step" }),
          /cannot override its immutable sourceStepId binding/,
        );
        await assert.rejects(
          () => modelCentre.generate([], { sourceExecutionRunId: "another-run" }),
          /cannot override its immutable sourceExecutionRunId binding/,
        );
        await assert.rejects(
          () => modelCentre.generate([], { providerId: "local-agent-os-companion" }),
          /cannot override the explicitly selected Model Centre provider/,
        );
        await assert.rejects(
          () => modelCentre.generate([], { sourceAccountId: "22222222-2222-4222-8222-222222222222" }),
          /authenticated task context/,
        );
        await assert.rejects(
          () => modelCentre.generate([], { system: "agent-os" }),
          /cannot override its immutable system binding/,
        );
        return { summary: "Model-backed Data Scout result.", evidenceRefs: ["source-1"] };
      },
    },
  });
  const request = invocation();
  request.task.executionRunId = "run-model-provenance-1";
  request.step.stepId = "collect-public-evidence";
  request.context.entityCoreCanonicalAccountId = "11111111-1111-4111-8111-111111111111";
  const result = await runtime.getExecutors()["entity-core-agent:data-scout"](request);

  assert.equal(result.summary, "Model-backed Data Scout result.");
  assert.equal(calls.length, 2);
  assert.deepEqual(statusProviders, ["browser-webgpu"]);
  for (const call of calls) {
    assert.equal(call.options.system, "entity-core");
    assert.equal(call.options.sourceRuntime, "entity-core");
    assert.equal(call.options.agentId, "data-scout");
    assert.equal(call.options.sourceTaskId, "task-1");
    assert.equal(call.options.sourceStepId, "collect-public-evidence");
    assert.equal(call.options.sourceExecutionRunId, "run-model-provenance-1");
    assert.equal(call.options.sourceAccountId, "11111111-1111-4111-8111-111111111111");
    assert.equal(call.options.providerId, "browser-webgpu");
  }
  assert.deepEqual(calls.map((call) => call.method), ["generate", "generateStreaming"]);
});

test("all six Entity Core roles bind Model Centre inference to the exact task, run, step, account and selected provider", async () => {
  const calls = [];
  const providerId = "browser-webgpu";
  const accountId = "11111111-1111-4111-8111-111111111111";
  const centre = {
    defaultProviderId: providerId,
    generate: async (messages, options) => {
      calls.push({ messages, options });
      return { content: "Bound result for " + options.agentId + "." };
    },
    recommendModels: async () => {
      throw new Error("Role handlers must not receive model recommendation controls.");
    },
    setDefaultProviderId: () => {
      throw new Error("Role handlers must not receive provider mutation controls.");
    },
  };
  const handlers = Object.fromEntries(ENTITY_CORE_AGENT_IDS.map((agentId) => [
    agentId,
    async ({ identity, task, step, modelCentre }) => {
      assert.equal(identity.agentId, agentId);
      assert.equal(task.agentId, agentId);
      assert.equal(step.agentId, agentId);
      assert.equal(typeof modelCentre.recommendModels, "undefined");
      assert.equal(typeof modelCentre.setDefaultProviderId, "undefined");
      const response = await modelCentre.generate(
        [{ role: "user", content: "Complete only the bounded " + agentId + " task." }],
        { temperature: 0.1, maxTokens: 128 },
      );
      assert.equal(response.content, "Bound result for " + agentId + ".");
      return { summary: response.content, evidenceRefs: [] };
    },
  ]));
  const { runtime } = makeRuntime({
    handlers,
    modelCentre: centre,
    authorize: async () => true,
  });

  const invocations = [];
  for (const [index, agentId] of ENTITY_CORE_AGENT_IDS.entries()) {
    const request = {
      task: {
        taskId: "task-model-centre-" + agentId,
        traceId: "trace-model-centre-" + agentId,
        executionRunId: "run-model-centre-" + agentId,
        agentId,
        objective: "Complete the bounded " + agentId + " model-provenance task.",
        capabilityId: "entity-core.role-acceptance",
        status: "running",
      },
      step: {
        stepId: "step-model-centre-" + agentId,
        instruction: "Perform only the registered role responsibility.",
        expectedOutcome: "One bounded role-owned result.",
        agentId,
        executorId: "entity-core-agent:" + agentId,
        attempt: index + 1,
        status: "running",
      },
      context: {
        userInitiated: true,
        entityCoreCanonicalAccountId: accountId,
      },
      priorOutputs: [],
    };
    const result = await runtime.getExecutors()["entity-core-agent:" + agentId](request);
    assert.equal(result.summary, "Bound result for " + agentId + ".");
    invocations.push({
      agentId,
      taskId: request.task.taskId,
      runId: request.task.executionRunId,
      stepId: request.step.stepId,
    });
  }

  assert.equal(calls.length, 6);
  assert.deepEqual(calls.map((call) => call.options.agentId), ENTITY_CORE_AGENT_IDS);
  for (const invocation of invocations) {
    const matching = calls.filter((call) => call.options.agentId === invocation.agentId);
    assert.equal(matching.length, 1, invocation.agentId + " must emit one invocation for this bounded step.");
    const options = matching[0].options;
    assert.equal(options.system, "entity-core");
    assert.equal(options.sourceRuntime, "entity-core");
    assert.equal(options.agentId, invocation.agentId);
    assert.equal(options.sourceTaskId, invocation.taskId);
    assert.equal(options.sourceExecutionRunId, invocation.runId);
    assert.equal(options.sourceStepId, invocation.stepId);
    assert.equal(options.sourceAccountId, accountId);
    assert.equal(options.providerId, providerId);
  }

  const evolution = calls.find((call) => call.options.agentId === "evolution-agent");
  assert.ok(evolution);
  assert.match(
    ENTITY_CORE_AGENT_PROFILES["evolution-agent"].autonomy,
    /Advisory only/,
    "Evolution's model invocation remains an advisory review, not a normal specialist execution privilege.",
  );
  assert.ok(!ENTITY_CORE_AGENT_PROFILES["evolution-agent"].permissions.some((permission) =>
    /task\.execute|tool\.execute|trade|deploy|permission\.manage/i.test(permission),
  ));
});

test("Entity Core reauthorizes each Model Centre inference and blocks permission revocation before the provider call", async () => {
  for (const method of ["generate", "generateStreaming"]) {
    let inferencePermitted = true;
    let providerCalls = 0;
    const centre = {
      defaultProviderId: "browser-webgpu",
      generate: async () => {
        providerCalls += 1;
        return { content: "Provider must not run after revocation." };
      },
      generateStreaming: async () => {
        providerCalls += 1;
        return { content: "Provider must not stream after revocation." };
      },
    };
    const { runtime, calls } = makeRuntime({
      modelCentre: centre,
      authorize: async (request) => request.operation !== "agent.execute" || inferencePermitted,
      handlers: {
        "data-scout": async ({ modelCentre }) => {
          // Simulate Core permission revocation after task execution began but
          // immediately before the specialist attempts model inference.
          inferencePermitted = false;
          if (method === "generate") {
            return modelCentre.generate([{ role: "user", content: "Continue research." }], { maxTokens: 64 });
          }
          return modelCentre.generateStreaming(
            [{ role: "user", content: "Continue research." }],
            { maxTokens: 64 },
          );
        },
      },
    });
    const request = invocation();
    request.task.executionRunId = "run-revocation-" + method;

    await assert.rejects(
      () => runtime.getExecutors()["entity-core-agent:data-scout"](request),
      /Core permission check denied data-scout Model Centre inference/,
      method + " must re-check the live Core authorization before contacting the provider.",
    );
    assert.equal(providerCalls, 0, method + " must not reach the provider after permission revocation.");
    assert.equal(
      calls.authorization.filter(item => item.operation === "agent.execute").length,
      2,
      method + " must perform one initial task authorization and one immediate pre-inference reauthorization.",
    );
    assert.equal(calls.checkpoints.at(-1).phase, "failed",
      "A denied inference attempt must remain a failed checkpoint, not a successful task result.");
  }
});

test("all six Entity Core roles block inference after pause or cancellation at the model boundary", async () => {
  const modes = [
    "role-paused-before-inference",
    "task-cancelled-before-inference",
    "role-paused-during-authorization",
    "task-cancelled-during-authorization",
  ];
  const methods = ["generate", "generateStreaming"];

  for (const agentId of ENTITY_CORE_AGENT_IDS) {
    for (const method of methods) {
      for (const mode of modes) {
        let agentStatus = "active";
        let providerCalls = 0;
        let executeAuthorizationCalls = 0;
        const controller = new AbortController();
        const modelCentre = {
          defaultProviderId: "browser-webgpu",
          generate: async () => {
            providerCalls += 1;
            return { content: "A cancelled or paused role must not reach the provider." };
          },
          generateStreaming: async () => {
            providerCalls += 1;
            return { content: "A cancelled or paused role must not reach the provider." };
          },
        };
        const authorize = async (request) => {
          if (request.operation === "agent.execute") {
            executeAuthorizationCalls += 1;
            // The first agent.execute check is the task-start authorization.
            // The second, when reached, is the Model Centre pre-inference check.
            if (executeAuthorizationCalls === 2) {
              if (mode === "role-paused-during-authorization") agentStatus = "paused";
              if (mode === "task-cancelled-during-authorization") {
                controller.abort("Owner requested cancellation during model authorization.");
              }
            }
          }
          return true;
        };
        const handler = async ({ modelCentre: scopedModelCentre }) => {
          if (mode === "role-paused-before-inference") agentStatus = "paused";
          if (mode === "task-cancelled-before-inference") {
            controller.abort("Owner requested cancellation before model authorization.");
          }
          if (method === "generate") {
            return scopedModelCentre.generate(
              [{ role: "user", content: "Continue the bounded task." }],
              { maxTokens: 64 },
            );
          }
          return scopedModelCentre.generateStreaming(
            [{ role: "user", content: "Continue the bounded task." }],
            { maxTokens: 64 },
          );
        };
        const workspaceWrites = [];
        const { runtime, calls } = makeRuntime({
          getAgentStatus: async () => agentStatus,
          modelCentre,
          authorize,
          workspaces: {
            load: async ({ agentId: owner, taskId, traceId }) => ({
              agentId: owner, taskId, traceId, artifacts: [],
            }),
            append: async (input) => { workspaceWrites.push(input); },
          },
          handlers: { [agentId]: handler },
        });
        const request = invocation(agentId, "entity-core-agent:" + agentId);
        request.task.executionRunId = "run-" + agentId + "-" + method + "-" + mode;
        request.context.signal = controller.signal;

        await assert.rejects(
          () => runtime.getExecutors()["entity-core-agent:" + agentId](request),
          new RegExp("Core permission check denied " + agentId + " Model Centre inference"),
          agentId + "/" + method + "/" + mode + " must deny the provider call.",
        );
        assert.equal(providerCalls, 0, agentId + "/" + method + "/" + mode + " must not reach Model Centre.");
        assert.equal(calls.checkpoints[0].phase, "started");
        assert.equal(calls.checkpoints.at(-1).phase, "failed",
          agentId + "/" + method + "/" + mode + " must remain a failed checkpoint, never a success.");
        assert.deepEqual(calls.memoryWrites, [],
          agentId + "/" + method + "/" + mode + " must not persist model-derived private memory.");
        assert.deepEqual(workspaceWrites, [],
          agentId + "/" + method + "/" + mode + " must not persist a successful workspace artifact.");
      }
    }
  }
});

test("agent Model Centre refuses an account ID when authenticated task context is absent", async () => {
  let providerCalls = 0;
  const { runtime } = makeRuntime({
    modelCentre: {
      defaultProviderId: "browser-webgpu",
      generate: async () => {
        providerCalls += 1;
        return { content: "Must not be called." };
      },
    },
    handlers: {
      "data-scout": async ({ modelCentre }) => {
        await assert.rejects(
          () => modelCentre.generate(
            [{ role: "user", content: "Research." }],
            { sourceAccountId: "11111111-1111-4111-8111-111111111111" },
          ),
          /must come from the authenticated task context/,
        );
        return { summary: "Account override was rejected.", evidenceRefs: [] };
      },
    },
  });
  const request = invocation();
  request.task.executionRunId = "run-account-provenance-1";
  const result = await runtime.getExecutors()["entity-core-agent:data-scout"](request);
  assert.equal(result.summary, "Account override was rejected.");
  assert.equal(providerCalls, 0);
});
test("agent Model Centre refuses an invocation without an execution-run identity", async () => {
  let providerCalls = 0;
  const { runtime } = makeRuntime({
    modelCentre: {
      defaultProviderId: "browser-webgpu",
      generate: async () => {
        providerCalls += 1;
        return { content: "Must not be called." };
      },
    },
    handlers: {
      "data-scout": async ({ modelCentre }) => modelCentre.generate(
        [{ role: "user", content: "Research." }],
        { maxTokens: 64 },
      ),
    },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /requires an execution-run identity for auditable provenance/,
  );
  assert.equal(providerCalls, 0);
});

test("the universal runtime exposes six stable agent identities with separated responsibilities", () => {
  assert.deepEqual(ENTITY_CORE_AGENT_IDS, [
    "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
  ]);
  assert.equal(Object.keys(ENTITY_CORE_AGENT_PROFILES).length, 6);
  assert.match(ENTITY_CORE_AGENT_PROFILES["evolution-agent"].autonomy, /Advisory only/);
  assert.match(ENTITY_CORE_AGENT_PROFILES["quant-strategist"].autonomy, /cannot execute trades/);
  for (const profile of Object.values(ENTITY_CORE_AGENT_PROFILES)) {
    assert.ok(profile.permissions.includes("entity.workspace.read"));
    assert.ok(profile.permissions.includes("entity.workspace.write"));
  }
});

test("agent handler task envelopes avoid duplicating completed step outputs already supplied as priorOutputs", async () => {
  const largeOutput = { detail: "x".repeat(13_000) };
  const { runtime, calls } = makeRuntime({
    handlers: {
      "data-scout": async ({ task, priorOutputs }) => {
        assert.equal(task.taskId, "task-1");
        assert.equal(task.objective, "Research this user request.");
        assert.equal(task.steps[0].stepId, "earlier-research");
        assert.equal(task.steps[0].status, "completed");
        assert.equal(task.steps[0].output, null,
          "the handler task view must not duplicate the completed output body");
        assert.equal(priorOutputs[0].stepId, "earlier-research");
        assert.equal(priorOutputs[0].output.detail.length, 13_000,
          "the separately bounded priorOutputs channel retains the complete specialist result");
        return { summary: "Used the separately supplied completed research output." };
      },
    },
  });
  const request = invocation();
  request.task.steps = [{
    stepId: "earlier-research",
    instruction: "Collect the earlier research result.",
    expectedOutcome: "A completed, source-linked research result.",
    agentId: "data-scout",
    executorId: "entity-core-agent:data-scout",
    dependsOn: [],
    status: "completed",
    attempt: 1,
    startedAt: "2026-12-09T00:00:00.000Z",
    completedAt: "2026-12-09T00:00:01.000Z",
    output: largeOutput,
    error: null,
  }];
  request.priorOutputs = [{
    stepId: "earlier-research",
    agentId: "data-scout",
    output: largeOutput,
  }];

  const result = await runtime.getExecutors()["entity-core-agent:data-scout"](request);
  assert.equal(result.summary, "Used the separately supplied completed research output.");
  assert.equal(request.task.steps[0].output, largeOutput,
    "the source-owned task passed into execution must remain unchanged");
  const executeAuthorization = calls.authorization.find((item) => item.operation === "agent.execute");
  assert.equal(executeAuthorization.task.steps[0].output.detail.length, 13_000,
    "Core authorization continues to evaluate the full canonical task");
});

test("a fresh Entity Core runtime reloads a private workspace artifact committed before process restart", async () => {
  let durableState = createInitialEntityState();
  const createDurableAdapters = () => createEntityCoreAgentStateAdapters({
    loadState: async () => structuredClone(durableState),
    saveState: async (nextState) => {
      durableState = structuredClone(nextState);
      return { supported: true, backend: "indexeddb" };
    },
    now: () => new Date("2026-12-09T10:00:00.000Z"),
    makeId: (prefix) => prefix + "-workspace-recovery",
  });

  const beforeRestart = createDurableAdapters();
  await beforeRestart.workspaces.append({
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    stepId: "process-recovery-fixture",
    entries: [{
      title: "Pre-restart private note",
      content: "This bounded note was committed before the worker process restarted.",
      evidenceRefs: ["evidence-fixture-1"],
    }],
  });

  // A new adapter/runtime instance represents the process that starts after recovery.
  const afterRestart = createDurableAdapters();
  const persisted = await afterRestart.workspaces.load({
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
  });
  assert.equal(persisted.artifacts.length, 1);
  assert.equal(persisted.artifacts[0].title, "Pre-restart private note");
  assert.equal(persisted.artifacts[0].content,
    "This bounded note was committed before the worker process restarted.");

  const { runtime } = makeRuntime({
    workspaces: afterRestart.workspaces,
    handlers: {
      "data-scout": async ({ workspace }) => {
        assert.equal(workspace.agentId, "data-scout");
        assert.equal(workspace.taskId, "task-1");
        assert.equal(workspace.traceId, "trace-1");
        assert.equal(workspace.artifacts.length, 1);
        assert.equal(workspace.artifacts[0].id, persisted.artifacts[0].id);
        assert.equal(workspace.artifacts[0].content,
          "This bounded note was committed before the worker process restarted.");
        return {
          summary: "Resumed Data Scout work with its restored private workspace.",
          evidenceRefs: ["evidence-fixture-1"],
        };
      },
    },
  });

  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.workspaceWriteStatus, "saved");
  assert.equal(durableState.agentWorkspaces.find((item) =>
    item.agentId === "data-scout" && item.taskId === "task-1"
  ).artifacts[0].content, "This bounded note was committed before the worker process restarted.");
});

test("all six Entity Core roles retain identity-scoped memory, workspaces and terminal checkpoints", async () => {
  const records = {
    memoryReads: [],
    memoryWrites: [],
    checkpointLoads: [],
    checkpoints: [],
    skillLoads: [],
    workspaceLoads: [],
    workspaceWrites: [],
    authorizations: [],
  };

  const handlers = Object.fromEntries(ENTITY_CORE_AGENT_IDS.map((agentId) => [
    agentId,
    async ({ identity, task, step, privateMemory, resumeCheckpoint, skills, workspace }) => {
      assert.equal(identity.agentId, agentId);
      assert.equal(task.agentId, agentId);
      assert.equal(step.agentId, agentId);
      assert.deepEqual(privateMemory, [{
        owner: agentId,
        taskId: task.taskId,
        title: "Private note for " + agentId,
      }]);
      assert.deepEqual(resumeCheckpoint, {
        owner: agentId,
        taskId: task.taskId,
        resume: true,
      });
      assert.deepEqual(skills, [{ agentId, skillId: agentId + ".approved-skill" }]);
      assert.equal(workspace.agentId, agentId);
      assert.equal(workspace.taskId, task.taskId);

      if (agentId === "evolution-agent") {
        assert.ok(identity.permissions.includes("entity.improvement.propose"));
        assert.ok(identity.permissions.includes("entity.agent.evaluate"));
        assert.ok(!identity.permissions.some((permission) =>
          /task\.execute|tool\.execute|trade|deploy|permission\.manage/i.test(permission)
        ));
        return {
          summary: "Reviewed the recorded failure pattern and prepared a bounded improvement proposal.",
          proposalType: "reviewed-improvement-proposal",
          memoryEntries: [{
            title: "Evaluation pattern",
            content: "Compare the proposed change against the recorded failure evidence.",
          }],
          workspaceEntries: [{
            title: "Improvement proposal",
            content: "A reversible proposal requiring owner review.",
          }],
        };
      }

      return {
        summary: "Completed the bounded " + identity.role + " work for " + agentId + ".",
        evidenceRefs: [agentId + "-evidence"],
        memoryEntries: [{
          title: agentId + " working note",
          content: "Keep this observation inside the assigned employee's private memory.",
        }],
        workspaceEntries: [{
          title: agentId + " deliverable",
          content: "A role-scoped acceptance artifact.",
          evidenceRefs: [agentId + "-evidence"],
        }],
      };
    },
  ]));

  const runtime = createEntityCoreAgentRuntime({
    handlers,
    memory: {
      read: async ({ agentId, taskId, limit }) => {
        records.memoryReads.push({ agentId, taskId, limit });
        return [{ owner: agentId, taskId, title: "Private note for " + agentId }];
      },
      append: async (input) => { records.memoryWrites.push(input); },
    },
    checkpoints: {
      load: async ({ agentId, taskId }) => {
        records.checkpointLoads.push({ agentId, taskId });
        return { owner: agentId, taskId, resume: true };
      },
      save: async (input) => { records.checkpoints.push(input); },
    },
    loadSkills: async ({ agentId }) => {
      records.skillLoads.push(agentId);
      return [{ agentId, skillId: agentId + ".approved-skill" }];
    },
    workspaces: {
      load: async ({ agentId, taskId, traceId }) => {
        records.workspaceLoads.push({ agentId, taskId, traceId });
        return { agentId, taskId, traceId, artifacts: [] };
      },
      append: async (input) => { records.workspaceWrites.push(input); },
    },
    authorize: async (request) => {
      records.authorizations.push({
        operation: request.operation,
        agentId: request.agentId,
        permissionKeys: request.permissionKeys,
      });
      return ENTITY_CORE_AGENT_IDS.includes(request.agentId);
    },
  });

  const executors = runtime.getExecutors();
  assert.deepEqual(runtime.getExecutorIds().sort(), ENTITY_CORE_AGENT_IDS
    .map((agentId) => "entity-core-agent:" + agentId).sort());

  const results = [];
  for (const agentId of ENTITY_CORE_AGENT_IDS) {
    const taskId = "task-" + agentId;
    const traceId = "trace-" + agentId;
    const stepId = "step-" + agentId;
    const output = await executors["entity-core-agent:" + agentId]({
      task: {
        taskId,
        traceId,
        agentId,
        objective: "Complete the bounded " + ENTITY_CORE_AGENT_PROFILES[agentId].role + " acceptance task.",
        capabilityId: "entity-core.role-acceptance",
        status: "running",
      },
      step: {
        stepId,
        instruction: "Perform only the work allowed by this employee's registered role.",
        expectedOutcome: "An identity-scoped result with persistent evidence references.",
        agentId,
        executorId: "entity-core-agent:" + agentId,
        attempt: 1,
        status: "running",
      },
      context: { userInitiated: true, acceptanceFixture: true },
      priorOutputs: [],
    });
    results.push(output);
    assert.equal(output.agentId, agentId);
    assert.equal(output.memoryWriteStatus, "saved");
    assert.equal(output.workspaceWriteStatus, "saved");
    assert.equal(Object.hasOwn(output, "memoryEntries"), false);
    assert.equal(Object.hasOwn(output, "workspaceEntries"), false);
  }

  assert.equal(results.length, 6);
  assert.deepEqual(records.memoryReads.map((item) => item.agentId), ENTITY_CORE_AGENT_IDS);
  assert.deepEqual(records.checkpointLoads.map((item) => item.agentId), ENTITY_CORE_AGENT_IDS);
  assert.deepEqual(records.skillLoads, ENTITY_CORE_AGENT_IDS);
  assert.deepEqual(records.workspaceLoads.map((item) => item.agentId), ENTITY_CORE_AGENT_IDS);
  assert.deepEqual(records.memoryWrites.map((item) => item.agentId), ENTITY_CORE_AGENT_IDS);
  assert.deepEqual(records.workspaceWrites.map((item) => item.agentId), ENTITY_CORE_AGENT_IDS);

  for (const agentId of ENTITY_CORE_AGENT_IDS) {
    const memoryWrite = records.memoryWrites.find((item) => item.agentId === agentId);
    const workspaceWrite = records.workspaceWrites.find((item) => item.agentId === agentId);
    const checkpoints = records.checkpoints.filter((item) => item.agentId === agentId);

    assert.equal(memoryWrite.taskId, "task-" + agentId);
    assert.equal(workspaceWrite.taskId, "task-" + agentId);
    assert.equal(workspaceWrite.traceId, "trace-" + agentId);
    assert.equal(workspaceWrite.stepId, "step-" + agentId);
    assert.deepEqual(checkpoints.map((item) => item.phase), ["started", "completed"]);
    assert.ok(checkpoints.every((item) => item.taskId === "task-" + agentId));
    assert.ok(checkpoints.every((item) => item.traceId === "trace-" + agentId));
    assert.ok(checkpoints.every((item) => item.state.executorId === "entity-core-agent:" + agentId));
  }

  const evolution = results.find((item) => item.agentId === "evolution-agent");
  assert.equal(evolution.proposalType, "reviewed-improvement-proposal");
  assert.match(evolution.summary, /improvement proposal/);
  assert.ok(!records.authorizations.some((item) =>
    item.agentId === "evolution-agent"
    && item.permissionKeys?.some((permission) => /task\.execute|tool\.execute|trade|deploy/i.test(permission))
  ));
});

test("a role-scoped executor receives only its own private memory and saves agent checkpoints", async () => {
  const { runtime, calls } = makeRuntime();
  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());

  assert.equal(output.agentId, "data-scout");
  assert.equal(output.summary, "Collected two source leads.");
  assert.deepEqual(output.evidenceRefs, ["source-1", "source-2"]);
  assert.equal(output.memoryWriteStatus, "saved");
  assert.equal(Object.hasOwn(output, "memoryEntries"), false);
  assert.deepEqual(calls.memoryReads, [{ agentId: "data-scout", taskId: "task-1", limit: 6 }]);
  assert.deepEqual(calls.memoryWrites, [{
    agentId: "data-scout",
    entries: [{
      title: "Research pattern",
      content: "Prefer primary sources and retain retrieval timestamps.",
      source: "agent-reflection",
      evidenceRefs: [],
    }],
  }]);
  assert.deepEqual(calls.checkpoints.map((item) => item.phase), ["started", "completed"]);
  assert.ok(calls.checkpoints.every((item) => item.agentId === "data-scout"));
  assert.deepEqual(calls.skills, ["data-scout"]);
  assert.deepEqual(calls.workspaces, ["data-scout"]);
});

test("the runtime reloads the same agent's task workspace and saves its bounded step artifact", async () => {
  const calls = { loads: [], writes: [] };
  const priorArtifact = {
    id: "artifact-prior",
    stepId: "collect",
    title: "Prior research",
    content: "Official filing links were collected.",
    evidenceRefs: ["filing-1"],
    recordedAt: "2026-12-05T04:00:00.000Z",
  };
  const { runtime } = makeRuntime({
    handlers: {
      "data-scout": async ({ workspace }) => {
        assert.equal(workspace.agentId, "data-scout");
        assert.equal(workspace.taskId, "task-1");
        assert.equal(workspace.artifacts.length, 1);
        assert.equal(workspace.artifacts[0].id, "artifact-prior");
        return {
          summary: "Verified the filing dates against the issuer page.",
          evidenceRefs: ["filing-1", "issuer-page-2"],
          workspaceEntries: [{
            title: "Verification notes",
            content: "Issuer filing date and exchange publication date agree.",
            evidenceRefs: ["filing-1", "issuer-page-2"],
          }],
        };
      },
    },
    workspaces: {
      load: async (input) => {
        calls.loads.push(input);
        return {
          agentId: input.agentId,
          taskId: input.taskId,
          traceId: input.traceId,
          artifacts: [priorArtifact],
          updatedAt: "2026-12-05T04:00:00.000Z",
        };
      },
      append: async (input) => { calls.writes.push(input); },
    },
  });

  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.workspaceWriteStatus, "saved");
  assert.equal(Object.hasOwn(output, "workspaceEntries"), false);
  assert.deepEqual(calls.loads, [{
    agentId: "data-scout", taskId: "task-1", traceId: "trace-1",
  }]);
  assert.equal(calls.writes.length, 1);
  assert.deepEqual(calls.writes[0], {
    agentId: "data-scout",
    taskId: "task-1",
    traceId: "trace-1",
    stepId: "collect",
    entries: [
      {
        title: "Step result: collect",
        content: "Verified the filing dates against the issuer page.",
        evidenceRefs: ["filing-1", "issuer-page-2"],
      },
      {
        title: "Verification notes",
        content: "Issuer filing date and exchange publication date agree.",
        evidenceRefs: ["filing-1", "issuer-page-2"],
      },
    ],
  });
});

test("agent execution is denied by default unless the explicit Core authorizer grants its role permissions", async () => {
  const { runtime, calls } = makeRuntime({ authorize: () => false });
  assert.equal(await runtime.authorizeStep(invocation()), false);
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /permission check denied/,
  );
  assert.equal(calls.memoryReads.length, 0);
  assert.equal(calls.checkpoints.length, 0);
});

test("executor identity cannot be substituted or used by another agent", async () => {
  const { runtime } = makeRuntime();
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](
      invocation("risk-auditor", "entity-core-agent:data-scout"),
    ),
    /outside its registered identity/,
  );
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](
      invocation("data-scout", "entity-core-agent:commander"),
    ),
    /outside its registered identity/,
  );
});

test("private memory writes have their own permission check and denied proposals stay private", async () => {
  const { runtime, calls } = makeRuntime({
    authorize: (request) => request.operation !== "memory.write",
  });
  const output = await runtime.getExecutors()["entity-core-agent:data-scout"](invocation());
  assert.equal(output.memoryWriteStatus, "denied");
  assert.equal(calls.memoryWrites.length, 0);
  assert.ok(calls.authorization.some((request) => request.operation === "memory.write"));
});

test("failed agent work records a failed checkpoint and never produces a success output", async () => {
  const { runtime, calls } = makeRuntime({
    handlers: { "data-scout": async () => { throw new Error("source adapter unavailable"); } },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /source adapter unavailable/,
  );
  assert.deepEqual(calls.checkpoints.map((item) => item.phase), ["started", "failed"]);
  assert.match(calls.checkpoints.at(-1).state.error, /source adapter unavailable/);
});

test("only explicitly registered agent handlers become universal task executors", () => {
  const { runtime } = makeRuntime();
  assert.deepEqual(runtime.getExecutorIds(), ["entity-core-agent:data-scout"]);
  assert.equal(awaitableNoop(runtime), true);
  assert.equal(runtime.getAgentProfile("commander").agentId, "commander");
});

function awaitableNoop(runtime) {
  return !runtime.getExecutors()["entity-core-agent:commander"];
}

test("missing private-memory, checkpoint or authorizer adapters fail closed", () => {
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    authorize: () => true,
    checkpoints: { load: async () => null, save: async () => undefined },
  }), /private-memory/);
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    authorize: () => true,
    memory: { read: async () => [], append: async () => undefined },
  }), /checkpoint/);
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: {},
    memory: { read: async () => [], append: async () => undefined },
    checkpoints: { load: async () => null, save: async () => undefined },
  }), /authorizer/);
});

test("unknown handlers and malformed private-memory records are rejected", async () => {
  assert.throws(() => createEntityCoreAgentRuntime({
    handlers: { "unknown-agent": async () => ({}) },
    memory: { read: async () => [], append: async () => undefined },
    checkpoints: { load: async () => null, save: async () => undefined },
    authorize: () => true,
  }), /Unknown Entity Core agent/);

  const { runtime } = makeRuntime({
    memory: {
      read: async () => ({ shared: true }),
      append: async () => undefined,
    },
  });
  await assert.rejects(
    () => runtime.getExecutors()["entity-core-agent:data-scout"](invocation()),
    /invalid number of records/,
  );
});


test("chat capability steps execute inside the matching universal agent runtime", async () => {
  let state = createInitialEntityState();
  const capabilityCalls = [];
  const executionPlan = {
    version: 1,
    route: "public-web-research",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [{
      stepId: "collect-public-evidence",
      instruction: "Collect timestamped public evidence.",
      expectedOutcome: "A bounded evidence set.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      dependsOn: [],
    }],
  };
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan,
    capabilityExecutors: {
      "entity-core-public-research": async (input) => {
        capabilityCalls.push({
          taskId: input.task.taskId,
          capabilityId: input.task.capabilityId,
          stepId: input.step.stepId,
          agentId: input.step.agentId,
          executorId: input.step.executorId,
          entityAgentId: input.context.entityAgent.agentId,
          workspace: input.context.entityAgent.workspace,
          modelCentre: input.context.entityAgent.modelCentre,
        });
        return {
          taskDisposition: "completed",
          summary: "Collected two timestamped source leads.",
          evidenceRefs: ["source-1", "source-2"],
          memoryEntries: [{
            title: "Research preference",
            content: "Preserve source URLs and retrieval timestamps.",
            evidenceRefs: ["source-1"],
          }],
        };
      },
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb", message: "saved" };
    },
    authorize: async ({ operation, agentId, task, step, context }) => (
      context.userInitiated === true
      && task.taskId === "task-bridge-1"
      && task.traceId === "trace-bridge-1"
      && task.conversationId === "conversation-bridge-1"
      && task.capabilityId === "general.public-web-research"
      && step.agentId === agentId
      && step.executorId === "entity-core-agent:" + agentId
      && context.entityCoreCapabilityExecutorId === "entity-core-public-research"
      && ["agent.execute", "memory.read", "memory.write", "workspace.read", "workspace.write"].includes(operation)
    ),
    loadSkills: async ({ agentId, capabilityId }) => [{
      agentId,
      capabilityId,
      skillId: "general.public-web-research",
      requiredToolContracts: [{
        executorId: "entity-core-public-research",
        contractId: "entity-core:entity-core-public-research",
        permissionKeys: ["entity.research.read"],
      }],
    }],
    modelCentre: { id: "shared-browser-model-kernel" },
  });

  assert.deepEqual(bridge.getAgentIds(), ["data-scout"]);
  assert.deepEqual(bridge.getExecutorIds(), ["entity-core-public-research"]);
  const result = await bridge.executors["entity-core-public-research"]({
    task: {
      taskId: "task-bridge-1",
      traceId: "trace-bridge-1",
      executionRunId: "run-bridge-1",
      conversationId: "conversation-bridge-1",
      objective: "Research the selected topic.",
      capabilityId: "general.public-web-research",
      status: "running",
    },
    step: {
      stepId: "collect-public-evidence",
      instruction: "Collect timestamped public evidence.",
      expectedOutcome: "A bounded evidence set.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  });

  assert.equal(result.agentId, "data-scout");
  assert.equal(result.taskDisposition, "completed");
  assert.equal(result.memoryWriteStatus, "saved");
  assert.deepEqual(result.evidenceRefs, ["source-1", "source-2"]);
  assert.equal(result.workspaceWriteStatus, "saved");
  assert.equal(capabilityCalls.length, 1);
  assert.equal(capabilityCalls[0].executorId, "entity-core-public-research", "the underlying handler receives its original capability identity");
  assert.equal(capabilityCalls[0].agentId, "data-scout");
  assert.equal(capabilityCalls[0].entityAgentId, "data-scout");
  assert.equal(capabilityCalls[0].modelCentre.id, "shared-browser-model-kernel");
  assert.equal(state.agentMemories["data-scout"].length, 1);
  assert.equal(state.agentMemories["data-scout"][0].evidenceRefs[0], "source-1");
  assert.equal(state.agentCheckpoints.length, 1);
  assert.equal(state.agentCheckpoints[0].agentId, "data-scout");
  assert.equal(state.agentCheckpoints[0].phase, "completed");
  assert.equal(state.agentCheckpoints[0].executionRunId, "run-bridge-1");
  assert.match(state.agentCheckpoints[0].checkpointId, /^agent-checkpoint_/);
  assert.equal(state.executionToolInvocations.length, 1);
  assert.equal(state.executionToolInvocations[0].toolId, "entity-core-public-research");
  assert.equal(state.executionToolInvocations[0].executionRunId, "run-bridge-1");
  assert.equal(state.executionToolInvocations[0].status, "succeeded");
  assert.equal(state.executionToolInvocations[0].permissionKeys[0], "entity.research.read");
  assert.match(state.executionToolInvocations[0].inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(state.executionToolInvocations[0].outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(state.agentWorkspaces.length, 1);
  assert.equal(state.agentWorkspaces[0].agentId, "data-scout");
  assert.equal(state.agentWorkspaces[0].artifacts.length, 1);
  assert.equal(state.agentWorkspaces[0].artifacts[0].content, "Collected two timestamped source leads.");
});

test("Risk Auditor stores a separate source-provenance verification against a different agent's completed step", async () => {
  let state = createInitialEntityState();
  const plan = {
    version: 1,
    route: "public-web-research",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [
      {
        stepId: "collect-public-evidence",
        instruction: "Collect timestamped public evidence.",
        expectedOutcome: "A bounded evidence set.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
        dependsOn: [],
      },
      {
        stepId: "audit-public-evidence",
        instruction: "Review Data Scout source provenance.",
        expectedOutcome: "An independently recorded provenance review.",
        agentId: "risk-auditor",
        executorId: "entity-core-public-research-risk-audit",
        dependsOn: ["collect-public-evidence"],
      },
    ],
  };
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: plan,
    capabilityExecutors: {
      "entity-core-public-research": async () => ({
        taskDisposition: "completed",
        summary: "Data Scout collected timestamped public source leads.",
        evidenceRefs: ["memory-source-01"],
      }),
      "entity-core-public-research-risk-audit": async () => ({
        taskDisposition: "completed",
        summary: "Risk Auditor checked HTTPS URL, retrieval timestamps and duplicate sources.",
        evidenceRefs: ["memory-source-01"],
      }),
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    authorize: async () => true,
    loadSkills: async ({ agentId, capabilityId }) => [{
      agentId,
      capabilityId,
      skillId: capabilityId,
      requiredToolContracts: [{
        executorId: agentId === "data-scout"
          ? "entity-core-public-research" : "entity-core-public-research-risk-audit",
        contractId: "entity-core:" + agentId,
        permissionKeys: agentId === "data-scout"
          ? ["entity.research.read"] : ["entity.evidence.review"],
      }],
    }],
  });
  const task = {
    taskId: "task-verified-01",
    traceId: "trace-verified-01",
    executionRunId: "run-verified-01",
    conversationId: "conversation-verified-01",
    objective: "Research and check source provenance.",
    capabilityId: "general.public-web-research",
    status: "running",
  };
  const scout = await bridge.executors["entity-core-public-research"]({
    task,
    step: {
      stepId: "collect-public-evidence",
      instruction: "Collect evidence.",
      expectedOutcome: "Evidence.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  });
  const risk = await bridge.executors["entity-core-public-research-risk-audit"]({
    task,
    step: {
      stepId: "audit-public-evidence",
      instruction: "Review provenance.",
      expectedOutcome: "Review.",
      agentId: "risk-auditor",
      executorId: "entity-core-public-research-risk-audit",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [{
      stepId: "collect-public-evidence",
      agentId: "data-scout",
      output: scout,
    }],
  });

  assert.equal(risk.agentId, "risk-auditor");
  assert.equal(state.executionToolInvocations.length, 2);
  assert.equal(state.executionVerifications.length, 1);
  const review = state.executionVerifications[0];
  assert.equal(review.reviewerAgentId, "risk-auditor");
  assert.equal(review.reviewedAgentId, "data-scout");
  assert.equal(review.reviewedStepId, "collect-public-evidence");
  assert.equal(review.reviewScope, "source-provenance");
  assert.equal(review.verificationStatus, "passed");
  assert.equal(review.claimsIndependentlyVerified, false,
    "metadata review must not be represented as independent proof of publisher claims");
  assert.deepEqual(review.evidenceRefs, ["memory-source-01"]);
  assert.match(review.reviewedOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(review.reviewOutputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(state.executionVerifications).includes("collected timestamped"), false);
});

test("Risk Auditor records a completed no-source public-research disposition without fabricating a provenance pass", async () => {
  let state = createInitialEntityState();
  const plan = {
    version: 1,
    route: "public-web-research",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [
      {
        stepId: "collect-public-evidence",
        instruction: "Collect timestamped public evidence.",
        expectedOutcome: "A bounded evidence set or an explicit no-source disposition.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
        dependsOn: [],
      },
      {
        stepId: "audit-public-evidence",
        instruction: "Review Data Scout's source-collection disposition.",
        expectedOutcome: "An independently recorded source review or a completed no-source abstention.",
        agentId: "risk-auditor",
        executorId: "entity-core-public-research-risk-audit",
        dependsOn: ["collect-public-evidence"],
      },
    ],
  };
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: plan,
    capabilityExecutors: {
      "entity-core-public-research": async () => ({
        taskDisposition: "completed",
        sourceDisposition: "no_sources",
        sourceCount: 0,
        sources: [],
        summary: "Data Scout's public search returned no eligible source leads.",
        evidenceRefs: [],
      }),
      "entity-core-public-research-risk-audit": async () => ({
        taskDisposition: "completed",
        sourceDisposition: "no_sources",
        reviewedSourceCount: 0,
        acceptedSourceCount: 0,
        rejectedSourceCount: 0,
        summary: "Risk Auditor confirmed zero source leads. No publisher claims were verified.",
        evidenceRefs: [],
      }),
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    authorize: async () => true,
    loadSkills: async ({ agentId, capabilityId }) => [{
      agentId,
      capabilityId,
      skillId: capabilityId,
      requiredToolContracts: [{
        executorId: agentId === "data-scout"
          ? "entity-core-public-research" : "entity-core-public-research-risk-audit",
        contractId: "entity-core:" + agentId,
        permissionKeys: agentId === "data-scout"
          ? ["entity.research.read"] : ["entity.evidence.review"],
      }],
    }],
  });
  const task = {
    taskId: "task-empty-public-research",
    traceId: "trace-empty-public-research",
    executionRunId: "run-empty-public-research",
    conversationId: "conversation-empty-public-research",
    objective: "Research a topic and disclose when no sources are available.",
    capabilityId: "general.public-web-research",
    status: "running",
  };
  const scout = await bridge.executors["entity-core-public-research"]({
    task,
    step: {
      stepId: "collect-public-evidence",
      instruction: "Collect evidence.",
      expectedOutcome: "Evidence or explicit no-source disposition.",
      agentId: "data-scout",
      executorId: "entity-core-public-research",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [],
  });
  const risk = await bridge.executors["entity-core-public-research-risk-audit"]({
    task,
    step: {
      stepId: "audit-public-evidence",
      instruction: "Review source collection.",
      expectedOutcome: "Independent review or abstention disposition.",
      agentId: "risk-auditor",
      executorId: "entity-core-public-research-risk-audit",
      attempt: 1,
      status: "running",
    },
    context: { userInitiated: true },
    priorOutputs: [{
      stepId: "collect-public-evidence",
      agentId: "data-scout",
      output: scout,
    }],
  });

  assert.equal(risk.agentId, "risk-auditor");
  assert.equal(risk.taskDisposition, "completed");
  assert.equal(risk.sourceProvenanceStatus, "no_sources");
  assert.match(risk.summary, /zero usable public source leads/i);
  assert.equal(state.executionToolInvocations.length, 2,
    "Both Data Scout collection and Risk Auditor's explicit empty-result review must retain tool receipts.");
  assert.equal(state.executionVerifications.length, 0,
    "An empty source set must not create a false passed source-provenance verification.");
});

test("chat agent bridge blocks capability execution when the Core agent permission check is denied", async () => {
  let state = createInitialEntityState();
  let capabilityCalls = 0;
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [{
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
        dependsOn: [],
      }],
    },
    capabilityExecutors: {
      "entity-core-public-research": async () => {
        capabilityCalls += 1;
        return { taskDisposition: "completed", summary: "Should not run." };
      },
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true };
    },
    authorize: async () => false,
  });

  await assert.rejects(
    () => bridge.executors["entity-core-public-research"]({
      task: {
        taskId: "task-denied",
        traceId: "trace-denied",
        conversationId: "conversation-denied",
        objective: "Research.",
        capabilityId: "general.public-web-research",
      },
      step: {
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
      },
      context: { userInitiated: true },
      priorOutputs: [],
    }),
    /permission check denied/,
  );
  assert.equal(capabilityCalls, 0);
  assert.equal(state.agentCheckpoints.length, 0);
});

test("chat agent bridge rejects a capability step whose role or executor does not match the immutable plan", async () => {
  const state = createInitialEntityState();
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan: {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [{
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "data-scout",
        executorId: "entity-core-public-research",
        dependsOn: [],
      }],
    },
    capabilityExecutors: {
      "entity-core-public-research": async () => ({ taskDisposition: "completed", summary: "Should not run." }),
    },
    loadState: async () => state,
    saveState: async () => ({ supported: true }),
    authorize: async () => true,
  });
  await assert.rejects(
    () => bridge.executors["entity-core-public-research"]({
      task: { taskId: "task-mismatch", traceId: "trace-mismatch", objective: "Research.", capabilityId: "general.public-web-research" },
      step: {
        stepId: "collect-public-evidence",
        instruction: "Collect public evidence.",
        expectedOutcome: "Evidence records.",
        agentId: "risk-auditor",
        executorId: "entity-core-public-research",
      },
      context: { userInitiated: true },
      priorOutputs: [],
    }),
    /outside its planned specialist binding/,
  );
});


function validQuantitativeReviewMaterial() {
  return {
    materialVersion: 1,
    generatedAt: "2026-12-07T08:00:00.000Z",
    queryType: "instrument",
    resolution: {
      status: "matched_reference_catalog",
      catalogStatus: "reference_only_unverified",
      pricesIncluded: false,
      instrument: {
        symbol: "AAPL",
        exchangeId: "nasdaq-equity",
        currency: "USD",
        assetClass: "equity",
        metadataStatus: "reference_only_unverified",
      },
    },
    research: {
      status: "evidence_found",
      retrievedAt: "2026-12-07T08:00:01.000Z",
      publicationDatesVerified: false,
      resultCount: 2,
    },
    marketData: {
      status: "available",
      rawCandlesReturned: false,
      realTimeQuote: false,
      summary: {
        retrievedAt: "2026-12-07T07:59:00.000Z",
        checkedAt: "2026-12-07T07:59:00.000Z",
        rawBarsReturnedToClient: false,
        rawSeriesIncluded: false,
        forecastGenerated: false,
        decision: "abstain",
        sample: { barsAnalyzed: 100 },
        metrics: { windowReturnPct: 12, dailyReturnStdDevPct: 1.2, maxDrawdownPct: -8, windowRangePct: 22 },
        modelResearch: {
          status: "blocked_incomplete_trial_inventory",
          directionalDecisionEnabled: false,
          selectionBiasAuditStatus: "missing_trial_count",
          horizons: [{
            horizonBars: 1,
            stance: "ABSTAIN",
            decisionEligibilityStatus: "blocked_incomplete_trial_inventory",
            sampleCount: 90,
          }],
        },
      },
    },
    fiveYearHistory: { status: "not_connected" },
    fundamentals: { status: "issuer_filings_reference_only" },
    scenarios: { status: "not_generated" },
    investmentPlan: { status: "not_generated" },
    forecast: { generated: false, status: "abstain", validationStatus: "not_validated", horizons: [] },
  };
}

test("Risk Auditor records a distinct Quant integrity review and blocks Commander when Quant output is missing review material", async () => {
  async function executeFinanceGraph({
    includeQuantMaterial,
    sourceRiskPass = true,
    quantitativeReviewPass = true,
    omitQuantCommentaryCheck = null,
  }) {
    let state = createInitialEntityState();
    let commanderCalls = 0;
    let quantCalls = 0;
    let commanderPriorOutputs = [];
    const executionPlan = {
      version: 1,
      route: "finance-news-direct-research",
      capabilityId: "finance-news.direct-research",
      approvalGate: "user-action",
      steps: [
        {
          stepId: "collect-finance-evidence",
          instruction: "Collect timestamped public finance evidence.",
          expectedOutcome: "A bounded source set.",
          agentId: "data-scout",
          executorId: "entity-core-finance-news",
          dependsOn: [],
        },
        {
          stepId: "audit-finance-evidence",
          instruction: "Review Data Scout source provenance before Quant executes.",
          expectedOutcome: "A passing source-provenance review or a blocking disposition.",
          agentId: "risk-auditor",
          executorId: "entity-core-finance-news-risk-audit",
          dependsOn: ["collect-finance-evidence"],
        },
        {
          stepId: "analyze-finance-instrument",
          instruction: "Resolve an instrument only after the exact source Risk receipt passes.",
          expectedOutcome: "A structured instrument research result or explicit limitation.",
          agentId: "quant-strategist",
          executorId: "entity-core-finance-news-quant",
          dependsOn: ["audit-finance-evidence"],
        },
        {
          stepId: "audit-finance-quantitative-output",
          instruction: "Independently review the exact Quant output and persisted invocation.",
          expectedOutcome: "A separate quantitative integrity receipt or blocking disposition.",
          agentId: "risk-auditor",
          executorId: "entity-core-finance-news-risk-audit",
          dependsOn: ["analyze-finance-instrument"],
        },
        {
          stepId: "synthesize-finance-report",
          instruction: "Synthesize only after source and quantitative Risk gates pass.",
          expectedOutcome: "A report carrying both independent review outcomes.",
          agentId: "commander",
          executorId: "entity-core-finance-news-synthesis",
          dependsOn: ["audit-finance-quantitative-output"],
        },
      ],
    };
    const bridge = createEntityCoreAgentCapabilityExecutors({
      executionPlan,
      capabilityExecutors: {
        "entity-core-finance-news": async () => ({
          taskDisposition: "completed",
          summary: "Data Scout collected two timestamped source leads.",
          evidenceRefs: ["memory-finance-1"],
        }),
        "entity-core-finance-news-quant": async () => {
          quantCalls += 1;
          return {
            taskDisposition: "completed",
            summary: "Quant Strategist returned instrument research and quantitative status.",
            evidenceRefs: [],
            ...(includeQuantMaterial ? {
            quantitativeReviewMaterial: validQuantitativeReviewMaterial(),
            quantitativeSynthesis: {
              status: "completed",
              message: "Bounded qualitative commentary was persisted.",
              summary: "The supplied deterministic material records its own coverage state.",
              summaryRefs: ["Q1"],
              observations: [],
              gaps: [],
              modelInvocation: {
                invocationId: "quant-model-invocation-01",
                outputHash: "sha256:" + "a".repeat(64),
              },
            },
            modelInvocation: {
              invocationId: "quant-model-invocation-01",
              outputHash: "sha256:" + "a".repeat(64),
            },
            } : {}),
          };
        },
        "entity-core-finance-news-risk-audit": async (input) => ({
          taskDisposition: "completed",
          summary: "Risk Auditor completed the " + input.step.stepId + " review.",
          evidenceRefs: input.step.stepId === "audit-finance-evidence" && !sourceRiskPass
            ? [] : ["memory-finance-1"],
          ...(input.step.stepId === "audit-finance-quantitative-output" ? {
            quantitativeReview: {
              verificationStatus: quantitativeReviewPass ? "passed" : "failed",
              summary: quantitativeReviewPass
                ? "Quant deterministic material and persisted commentary review passed."
                : "Quant commentary review failed its exact invocation check.",
              checks: [
                { checkId: "review_material_present", status: "passed" },
                { checkId: "investment_plan_not_fabricated", status: "passed" },
                { checkId: "quant_synthesis_status_explicit", status: "passed" },
                { checkId: "quant_synthesis_summary_safe", status: "passed" },
                { checkId: "quant_synthesis_summary_citations_bound", status: "passed" },
                { checkId: "quant_synthesis_observations_safe_and_cited", status: "passed" },
                { checkId: "quant_synthesis_gaps_bounded_and_safe", status: "passed" },
                { checkId: "quant_synthesis_invocation_receipt_valid", status: "passed" },
                { checkId: "quant_synthesis_invocation_persisted_for_exact_task_step", status: quantitativeReviewPass ? "passed" : "failed" },
                { checkId: "quant_synthesis_report_matches_reviewed_fields", status: "passed" },
              ].filter((item) => item.checkId !== omitQuantCommentaryCheck),
            },
          } : {}),
        }),
        "entity-core-finance-news-synthesis": async (input) => {
          commanderCalls += 1;
          commanderPriorOutputs = input.priorOutputs;
          return {
            taskDisposition: "completed",
            summary: "Commander synthesized the reviewed finance result.",
            evidenceRefs: ["memory-finance-1"],
          };
        },
      },
      loadState: async () => state,
      listModelInvocations: async ({ taskId }) => includeQuantMaterial ? [{
        invocationId: "quant-model-invocation-01",
        agentId: "quant-strategist",
        taskId,
        stepId: "analyze-finance-instrument",
        executionRunId: "finance-run-valid-quant",
        accountId: null,
        status: "succeeded",
        outputHash: "sha256:" + "a".repeat(64),
      }] : [],
      saveState: async (next) => {
        state = next;
        return { supported: true, backend: "indexeddb" };
      },
      authorize: async () => true,
      loadSkills: async ({ agentId, capabilityId }) => [{
        agentId,
        capabilityId,
        skillId: capabilityId,
        requiredToolContracts: [{
          executorId: ({
            "data-scout": "entity-core-finance-news",
            "quant-strategist": "entity-core-finance-news-quant",
            "risk-auditor": "entity-core-finance-news-risk-audit",
            commander: "entity-core-finance-news-synthesis",
          })[agentId],
          contractId: "entity-core:" + agentId,
          permissionKeys: ({
            "data-scout": ["entity.research.read", "entity.evidence.record"],
            "quant-strategist": ["entity.analysis.calculate", "entity.scenario.model"],
            "risk-auditor": ["entity.evidence.review", "entity.risk.veto"],
            commander: ["entity.task.synthesize"],
          })[agentId],
        }],
      }],
    });
    const orchestrator = createUniversalEntityOrchestrator({
      planner: () => executionPlan,
      executors: bridge.executors,
      authorize: async () => true,
    });
    const planned = orchestrator.plan({
      query: "Analyze AAPL and review source and quantitative integrity.",
      taskId: includeQuantMaterial ? "finance-task-valid-quant" : "finance-task-missing-quant",
      traceId: includeQuantMaterial ? "finance-trace-valid-quant" : "finance-trace-missing-quant",
      executionRunId: includeQuantMaterial ? "finance-run-valid-quant" : "finance-run-missing-quant",
      conversationId: "finance-conversation",
    });
    const result = await orchestrator.execute(planned.task, { userInitiated: true });
    return { state, result, commanderCalls, quantCalls, commanderPriorOutputs };
  }

  const passed = await executeFinanceGraph({ includeQuantMaterial: true });
  assert.equal(passed.result.status, "completed");
  assert.equal(passed.commanderCalls, 1);
  assert.equal(passed.quantCalls, 1);
  assert.equal(passed.state.executionVerifications.length, 2);
  const sourceReview = passed.state.executionVerifications.find((item) => item.reviewScope === "source-provenance");
  const quantReview = passed.state.executionVerifications.find((item) => item.reviewScope === "quantitative-output-integrity");
  assert.equal(sourceReview.reviewedAgentId, "data-scout");
  assert.equal(sourceReview.verificationStatus, "passed");
  assert.ok(sourceReview.reviewedToolInvocationId);
  assert.ok(sourceReview.reviewerToolInvocationId);
  assert.ok(sourceReview.reviewerToolOutputHash);
  assert.equal(sourceReview.reviewerStepId, "audit-finance-evidence");
  assert.equal(sourceReview.verificationId ? sourceReview.reviewedStepId : null, "collect-finance-evidence");
  assert.equal(quantReview.reviewerStepId, "audit-finance-quantitative-output");
  assert.equal(quantReview.reviewedAgentId, "quant-strategist");
  assert.equal(quantReview.reviewedStepId, "analyze-finance-instrument");
  assert.equal(quantReview.verificationStatus, "passed");
  assert.equal(quantReview.reviewedInvocationId, "quant-model-invocation-01");
  assert.equal(quantReview.reviewedModelOutputHash, "sha256:" + "a".repeat(64));
  assert.ok(quantReview.reviewedToolInvocationId);
  assert.ok(quantReview.reviewedToolOutputHash);
  assert.ok(quantReview.reviewerToolInvocationId);
  assert.ok(quantReview.reviewChecks.some((item) => item.checkId === "investment_plan_not_fabricated" && item.status === "passed"));
  assert.ok(quantReview.reviewChecks.some((item) =>
    item.checkId === "quant_synthesis_invocation_persisted_for_exact_task_step" && item.status === "passed"));
  assert.equal(quantReview.claimsIndependentlyVerified, false);
  const riskOutput = passed.commanderPriorOutputs.find((item) => item.stepId === "audit-finance-quantitative-output");
  assert.equal(riskOutput.output.quantitativeReviewStatus, "passed");
  assert.match(riskOutput.output.summary, /underlying publisher and market claims were not independently verified/);

  const blocked = await executeFinanceGraph({ includeQuantMaterial: false });
  assert.equal(blocked.result.status, "blocked");
  assert.equal(blocked.commanderCalls, 0, "Commander cannot synthesize when Quant integrity review fails.");
  const failedQuantReview = blocked.state.executionVerifications.find((item) =>
    item.reviewScope === "quantitative-output-integrity");
  assert.equal(failedQuantReview.reviewedAgentId, "quant-strategist");
  assert.equal(failedQuantReview.verificationStatus, "failed");
  assert.ok(failedQuantReview.reviewChecks.some((item) =>
    item.checkId === "agent_runtime_quantitative_material_rechecked" && item.status === "failed"));
  const riskInvocation = blocked.state.executionToolInvocations.find((item) =>
    item.agentId === "risk-auditor" && item.stepId === "audit-finance-quantitative-output");
  assert.equal(riskInvocation.status, "succeeded", "the Quant Risk tool executed, but its disposition blocks dependent synthesis");
  assert.equal(riskInvocation.resultDisposition, "blocked");

  const commentaryBlocked = await executeFinanceGraph({
    includeQuantMaterial: true,
    quantitativeReviewPass: false,
  });
  assert.equal(commentaryBlocked.result.status, "blocked");
  assert.equal(commentaryBlocked.commanderCalls, 0,
    "Commander cannot synthesize when the Quant commentary invocation review fails.");
  const failedCommentaryReview = commentaryBlocked.state.executionVerifications.find((item) =>
    item.reviewScope === "quantitative-output-integrity");
  assert.equal(failedCommentaryReview.verificationStatus, "failed");
  assert.ok(failedCommentaryReview.reviewChecks.some((item) =>
    item.checkId === "quant_synthesis_invocation_persisted_for_exact_task_step" && item.status === "failed"));

  const missingCommentaryCheck = await executeFinanceGraph({
    includeQuantMaterial: true,
    omitQuantCommentaryCheck: "quant_synthesis_report_matches_reviewed_fields",
  });
  assert.equal(missingCommentaryCheck.result.status, "blocked");
  assert.equal(missingCommentaryCheck.commanderCalls, 0,
    "A partial Quant commentary checklist cannot authorize Commander synthesis.");
  const partialReview = missingCommentaryCheck.state.executionVerifications.find((item) =>
    item.reviewScope === "quantitative-output-integrity");
  assert.equal(partialReview.verificationStatus, "failed");
  assert.ok(partialReview.reviewChecks.some((item) =>
    item.checkId === "quant_synthesis_report_matches_reviewed_fields" && item.status === "failed"));

  const sourceBlocked = await executeFinanceGraph({ includeQuantMaterial: true, sourceRiskPass: false });
  assert.equal(sourceBlocked.result.status, "blocked");
  assert.equal(sourceBlocked.quantCalls, 0, "Quant must not start when the source Risk receipt fails.");
  assert.equal(sourceBlocked.commanderCalls, 0, "Commander must not start when source Risk fails.");
  const failedSourceReview = sourceBlocked.state.executionVerifications.find((item) =>
    item.reviewScope === "source-provenance");
  assert.equal(failedSourceReview.verificationStatus, "failed");
  assert.equal(failedSourceReview.reviewerStepId, "audit-finance-evidence");
});

test("Risk Auditor independently verifies the UX Intelligence report and fail-closes inconsistent output", async () => {
  const observation = "The main task button is not clear on mobile. Loading errors have no retry action. Keyboard focus is not visible, and privacy permissions are unclear.";
  const timestamp = "2026-12-08T00:00:00.000Z";
  const validMaterial = reviewFirstPartyExperience(observation, new Date(timestamp));

  const directValid = verifyEntityCoreExperienceReview(observation, validMaterial);
  assert.equal(directValid.verificationStatus, "passed");
  assert.ok(directValid.checks.every((check) => check.status === "passed"));

  const directTampered = verifyEntityCoreExperienceReview(observation, {
    ...validMaterial,
    dimensions: validMaterial.dimensions.map((item, index) => index === 0
      ? { ...item, evidenceQuote: "This text was not supplied by the user." }
      : item),
  });
  assert.equal(directTampered.verificationStatus, "failed");
  assert.ok(directTampered.checks.some((check) => check.status === "failed"));

  async function executeUxGraph(material, suffix) {
    let state = createInitialEntityState();
    const plan = {
      version: 1,
      route: "first-party-experience-review",
      capabilityId: "general.first-party-experience-review",
      approvalGate: "user-action",
      steps: [
        {
          stepId: "review-first-party-experience",
          instruction: "Index supplied first-party observations.",
          expectedOutcome: "A bounded deterministic report.",
          agentId: "ux-intelligence",
          executorId: "entity-core-ux-review",
          dependsOn: [],
        },
        {
          stepId: "audit-first-party-experience",
          instruction: "Independently recompute and verify the report.",
          expectedOutcome: "A task-bound integrity record.",
          agentId: "risk-auditor",
          executorId: "entity-core-ux-review-risk-audit",
          dependsOn: ["review-first-party-experience"],
        },
      ],
    };
    const bridge = createEntityCoreAgentCapabilityExecutors({
      executionPlan: plan,
      capabilityExecutors: {
        "entity-core-ux-review": async () => ({
          taskDisposition: "completed",
          summary: "UX Intelligence indexed six user-observation dimensions.",
          evidenceRefs: [],
          experienceReviewMaterial: material,
        }),
        "entity-core-ux-review-risk-audit": async () => ({
          taskDisposition: "completed",
          summary: "Risk Auditor completed the deterministic report-integrity check.",
          evidenceRefs: [],
        }),
      },
      loadState: async () => state,
      saveState: async (next) => {
        state = next;
        return { supported: true, backend: "indexeddb" };
      },
      authorize: async () => true,
      loadSkills: async ({ agentId }) => [{
        agentId,
        skillId: "general.first-party-experience-review",
        requiredToolContracts: [{
          executorId: agentId === "ux-intelligence"
            ? "entity-core-ux-review"
            : "entity-core-ux-review-risk-audit",
          contractId: "entity-core:" + agentId,
          permissionKeys: agentId === "ux-intelligence"
            ? ["entity.experience.review", "entity.workspace.read", "entity.workspace.write"]
            : ["entity.evidence.review", "entity.risk.veto", "entity.workspace.read", "entity.workspace.write"],
        }],
      }],
    });
    const orchestrator = createUniversalEntityOrchestrator({
      planner: () => plan,
      executors: bridge.executors,
      authorize: async () => true,
    });
    const planned = orchestrator.plan({
      query: "Review our first-party experience observations.",
      taskId: "ux-task-" + suffix,
      traceId: "ux-trace-" + suffix,
      executionRunId: "ux-run-" + suffix,
      conversationId: "ux-conversation",
    });
    const result = await orchestrator.execute(planned.task, {
      userInitiated: true,
      entityCoreUxObservation: observation,
    });
    return { state, result };
  }

  const passed = await executeUxGraph(validMaterial, "valid");
  assert.equal(passed.result.status, "completed");
  const accepted = passed.state.executionVerifications.find((item) =>
    item.reviewScope === "experience-report-integrity");
  assert.equal(accepted.reviewerAgentId, "risk-auditor");
  assert.equal(accepted.reviewedAgentId, "ux-intelligence");
  assert.equal(accepted.reviewedStepId, "review-first-party-experience");
  assert.equal(accepted.verificationStatus, "passed");
  assert.ok(accepted.reviewChecks.every((check) => check.status === "passed"));
  assert.equal(accepted.claimsIndependentlyVerified, false);
  assert.equal(JSON.stringify(passed.state.executionVerifications).includes(observation), false,
    "The raw user observation must not be stored in the verification ledger.");

  const blocked = await executeUxGraph({
    ...validMaterial,
    dimensions: validMaterial.dimensions.map((item, index) => index === 0
      ? { ...item, evidenceQuote: "This text was not supplied by the user." }
      : item),
  }, "tampered");
  assert.equal(blocked.result.status, "blocked");
  const rejected = blocked.state.executionVerifications.find((item) =>
    item.reviewScope === "experience-report-integrity");
  assert.equal(rejected.verificationStatus, "failed");
  assert.ok(rejected.reviewChecks.some((check) => check.status === "failed"));
  const riskInvocation = blocked.state.executionToolInvocations.find((item) =>
    item.agentId === "risk-auditor" && item.stepId === "audit-first-party-experience");
  assert.equal(riskInvocation.status, "succeeded");
  assert.equal(riskInvocation.resultDisposition, "blocked");
});


test("Commander Finance & News report integrity checks exact reconstruction, accepted evidence and limitation language", () => {
  const expectedReportText = [
    "Finance & News research report",
    "",
    "Public source leads (not yet independently verified)",
    "Publisher link: https://example.com/filing",
    "",
    "Evidence boundary",
    "Search titles and excerpts are discovery leads, not verified facts.",
    "No trade, broker order or external financial transaction was performed.",
  ].join("\n");
  const reportSha256 = "sha256:" + "e".repeat(64);
  const valid = verifyEntityCoreFinanceReport({
    commanderReport: {
      reportText: expectedReportText,
      evidenceRefs: ["memory-1"],
    },
    expectedReportText,
    expectedEvidenceRefs: ["memory-1"],
    acceptedSourceUrls: ["https://example.com/filing"],
    expectedReportSha256: reportSha256,
    financeReportUxReview: financeReportUxReceipt(reportSha256, ["memory-1"]),
  });
  assert.equal(valid.verificationStatus, "passed");
  assert.ok(valid.checks.every((item) => item.status === "passed"));
  assert.equal(valid.summary.includes("claims remain unverified"), true);

  const tampered = verifyEntityCoreFinanceReport({
    commanderReport: {
      reportText: expectedReportText.replace("not verified facts", "verified market facts"),
      evidenceRefs: ["foreign-memory"],
    },
    expectedReportText,
    expectedEvidenceRefs: ["memory-1"],
    acceptedSourceUrls: ["https://example.com/filing", "https://example.com/second"],
    expectedReportSha256: reportSha256,
    financeReportUxReview: financeReportUxReceipt(reportSha256, ["memory-1"]),
  });
  assert.equal(tampered.verificationStatus, "failed");
  assert.ok(tampered.checks.some((item) => item.checkId === "report_matches_deterministic_rebuild" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "evidence_references_match_accepted_ledger" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "accepted_source_urls_present" && item.status === "failed"));
});

test("Commander Finance & News report is published only after a persisted exact Risk Auditor review", async () => {
  async function executeFinanceGraph({ reviewPass, pauseAfterDraft = false }) {
    let state = createInitialEntityState();
    let publishCalls = 0;
    const commanderReport = {
      reportText: "A deterministic Finance & News draft tied to the accepted evidence ledger.",
      evidenceRefs: ["memory-finance-1"],
    };
    const financeReportSha256 = "sha256:" + "f".repeat(64);
    const financeUxReview = financeReportUxReceipt(financeReportSha256, ["memory-finance-1"]);
    const executionPlan = {
      version: 1,
      route: "finance-news-direct-research",
      capabilityId: "finance-news.direct-research",
      approvalGate: "user-action",
      steps: [
        {
          stepId: "collect-finance-evidence",
          instruction: "Collect timestamped public finance evidence.",
          expectedOutcome: "A bounded source set.",
          agentId: "data-scout",
          executorId: "entity-core-finance-news",
          dependsOn: [],
        },
        {
          stepId: "audit-finance-evidence",
          instruction: "Review Data Scout source provenance.",
          expectedOutcome: "A source-provenance verification.",
          agentId: "risk-auditor",
          executorId: "entity-core-finance-news-risk-audit",
          dependsOn: ["collect-finance-evidence"],
        },
        {
          stepId: "synthesize-finance-report",
          instruction: "Commander creates an unpublished evidence-linked report draft.",
          expectedOutcome: "A bounded draft with accepted evidence references.",
          agentId: "commander",
          executorId: "entity-core-finance-news-synthesis",
          dependsOn: ["audit-finance-evidence"],
        },
        {
          stepId: "review-finance-report-ux",
          instruction: "UX Intelligence checks presentation and disclosures on the exact Commander draft.",
          expectedOutcome: "A five-check presentation receipt bound to the draft hash and accepted evidence.",
          agentId: "ux-intelligence",
          executorId: "entity-core-finance-news-ux-review",
          dependsOn: ["synthesize-finance-report"],
        },
        {
          stepId: "audit-finance-report",
          instruction: "Risk Auditor independently rebuilds and checks the Commander draft and exact UX receipt.",
          expectedOutcome: "A task/run/step/invocation-bound commander-output-integrity verification.",
          agentId: "risk-auditor",
          executorId: "entity-core-finance-news-commander-risk-audit",
          dependsOn: ["review-finance-report-ux"],
        },
        {
          stepId: "publish-finance-report",
          instruction: "Commander publishes and closes only after the persisted Risk verification passes.",
          expectedOutcome: "A published, independently reviewed Finance & News report.",
          agentId: "commander",
          executorId: "entity-core-finance-news-publish",
          dependsOn: ["audit-finance-report"],
        },
      ],
    };
    const bridge = createEntityCoreAgentCapabilityExecutors({
      executionPlan,
      capabilityExecutors: {
        "entity-core-finance-news": async () => ({
          taskDisposition: "completed",
          summary: "Data Scout collected one timestamped source lead.",
          evidenceRefs: ["memory-finance-1"],
        }),
        "entity-core-finance-news-risk-audit": async () => ({
          taskDisposition: "completed",
          summary: "Risk Auditor checked source URL and retrieval metadata.",
          evidenceRefs: ["memory-finance-1"],
        }),
        "entity-core-finance-news-synthesis": async () => ({
          taskDisposition: "completed",
          summary: "Commander prepared an unpublished report draft.",
          evidenceRefs: ["memory-finance-1"],
          commanderReport,
        }),
        "entity-core-finance-news-ux-review": async () => ({
          taskDisposition: "completed",
          summary: financeUxReview.summary,
          evidenceRefs: ["memory-finance-1"],
          financeReportUxReview: financeUxReview,
        }),
        "entity-core-finance-news-commander-risk-audit": async () => ({
          taskDisposition: "completed",
          summary: reviewPass
            ? "Commander report matched the deterministic rebuild and accepted evidence ledger."
            : "Commander report failed deterministic reconstruction.",
          evidenceRefs: ["memory-finance-1"],
          commanderReportReview: {
            checks: [
              { checkId: "commander_report_present", status: "passed" },
              { checkId: "report_matches_deterministic_rebuild", status: reviewPass ? "passed" : "failed" },
              { checkId: "evidence_references_match_accepted_ledger", status: "passed" },
              { checkId: "accepted_source_urls_present", status: "passed" },
              { checkId: "limitations_and_no_trade_boundary_preserved", status: "passed" },
              { checkId: "ux_review_bound_to_exact_report", status: "passed" },
            ],
          },
        }),
        "entity-core-finance-news-publish": async () => {
          publishCalls += 1;
          const persisted = state.executionVerifications.find((item) =>
            item.reviewScope === "commander-output-integrity");
          assert.ok(persisted, "Commander publish must observe the persisted Risk verification");
          assert.equal(persisted.verificationStatus, "passed");
          assert.ok(persisted.reviewedToolInvocationId);
          assert.ok(persisted.reviewerToolInvocationId);
          assert.ok(persisted.reviewedToolOutputHash);
          assert.ok(persisted.reviewerToolOutputHash);
          return {
            taskDisposition: "completed",
            summary: "Commander published the Risk-approved report.",
            evidenceRefs: ["memory-finance-1"],
          };
        },
      },
      loadState: async () => state,
      saveState: async (next) => {
        state = next;
        return { supported: true, backend: "indexeddb" };
      },
      authorize: async () => true,
      loadSkills: async ({ agentId }) => {
        const contracts = {
          "data-scout": [
            { executorId: "entity-core-finance-news", permissionKeys: ["entity.research.read", "entity.evidence.record"] },
          ],
          "risk-auditor": [
            { executorId: "entity-core-finance-news-risk-audit", permissionKeys: ["entity.evidence.review", "entity.risk.veto"] },
            { executorId: "entity-core-finance-news-commander-risk-audit", permissionKeys: ["entity.evidence.review", "entity.risk.veto"] },
          ],
          "ux-intelligence": [
            { executorId: "entity-core-finance-news-ux-review", permissionKeys: ["entity.experience.review", "entity.workspace.read", "entity.workspace.write"] },
          ],
          commander: [
            { executorId: "entity-core-finance-news-synthesis", permissionKeys: ["entity.task.synthesize"] },
            { executorId: "entity-core-finance-news-publish", permissionKeys: ["entity.task.synthesize"] },
          ],
        };
        return [{
          agentId,
          skillId: "finance-news.direct-research",
          requiredToolContracts: (contracts[agentId] ?? []).map((item) => ({
            ...item,
            contractId: "entity-core:" + item.executorId,
          })),
        }];
      },
    });
    const orchestrator = createUniversalEntityOrchestrator({
      planner: () => executionPlan,
      executors: bridge.executors,
      authorize: async () => true,
    });
    const taskRequest = {
      query: "Research the requested company and produce a finance report.",
      taskId: reviewPass ? "finance-commander-review-pass" : "finance-commander-review-fail",
      traceId: reviewPass ? "finance-commander-trace-pass" : "finance-commander-trace-fail",
      executionRunId: reviewPass ? "finance-commander-run-pass" : "finance-commander-run-fail",
      conversationId: "finance-commander-conversation",
    };
    let result;
    if (pauseAfterDraft) {
      // Simulate a browser interruption after the Commander tool has completed
      // and its receipt is persisted, but before pending Risk/publish steps start.
      const draftPlan = { ...executionPlan, steps: executionPlan.steps.slice(0, 3) };
      const draftOrchestrator = createUniversalEntityOrchestrator({
        planner: () => draftPlan,
        executors: bridge.executors,
        authorize: async () => true,
      });
      const draftTask = draftOrchestrator.plan(taskRequest);
      result = await draftOrchestrator.execute(draftTask.task, { userInitiated: true });
      assert.equal(result.status, "completed");
      assert.equal(result.task.steps.find((step) => step.stepId === "synthesize-finance-report")?.status, "completed");
      assert.equal(state.executionToolInvocations.find((item) =>
        item.stepId === "synthesize-finance-report")?.resultDisposition, "completed");

      const completePlan = orchestrator.plan(taskRequest).task;
      const resumedTask = result.task;
      resumedTask.steps.push(...completePlan.steps.slice(3));
      resumedTask.status = "waiting_for_approval";
      delete resumedTask.completedAt;
      delete resumedTask.result;
      result = await orchestrator.resume(resumedTask, { userInitiated: true, approvalGranted: true });
    } else {
      const planned = orchestrator.plan(taskRequest);
      result = await orchestrator.execute(planned.task, { userInitiated: true });
    }
    return { result, state, publishCalls };
  }

  const passed = await executeFinanceGraph({ reviewPass: true, pauseAfterDraft: true });
  assert.equal(passed.result.status, "completed", JSON.stringify({ taskError: passed.result.task.error, steps: passed.result.task.steps.map((step) => ({ stepId: step.stepId, status: step.status, error: step.error })) }));
  assert.equal(passed.publishCalls, 1);
  const passedReview = passed.state.executionVerifications.find((item) =>
    item.reviewScope === "commander-output-integrity");
  assert.equal(passedReview.reviewedAgentId, "commander");
  assert.equal(passedReview.reviewedStepId, "synthesize-finance-report");
  assert.equal(passedReview.reviewerStepId, "audit-finance-report");
  assert.equal(passedReview.verificationStatus, "passed");
  assert.ok(passedReview.reviewChecks.every((item) => item.status === "passed"));

  const blocked = await executeFinanceGraph({ reviewPass: false });
  assert.equal(blocked.result.status, "blocked");
  assert.equal(blocked.publishCalls, 0, "Commander must not publish a failed report.");
  const failedReview = blocked.state.executionVerifications.find((item) =>
    item.reviewScope === "commander-output-integrity");
  assert.equal(failedReview.verificationStatus, "failed");
  assert.ok(failedReview.reviewChecks.some((item) => item.status === "failed"));
});

test("empty public search publishes a retrieval-only limitation report after exact Risk review", async () => {
  let state = createInitialEntityState();
  let publishCalls = 0;
  const query = "Find current public information about a newly launched public policy.";
  const retrievedAt = "2026-12-28T03:15:00.000Z";
  const retrievalOnlyAnswer = buildEntityCorePublicResearchRetrievalSummary({
    query,
    sources: [],
    retrievedAt,
    warning: "The public search provider returned no eligible source leads.",
  });
  const commanderReport = {
    draftAnswer: retrievalOnlyAnswer,
    reportText: buildEntityCorePublicResearchReportText(retrievalOnlyAnswer, []),
    evidenceRefs: [],
    synthesisMode: "retrieval-only",
  };
  const executionPlan = {
    version: 1,
    route: "public-web-research",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [
      { stepId: "collect-public-evidence", instruction: "Collect public source leads.", expectedOutcome: "Sources or an explicit no-source disposition.", agentId: "data-scout", executorId: "entity-core-public-research", dependsOn: [] },
      { stepId: "audit-public-evidence", instruction: "Review the source-collection disposition.", expectedOutcome: "A provenance review or a completed no-source abstention.", agentId: "risk-auditor", executorId: "entity-core-public-research-risk-audit", dependsOn: ["collect-public-evidence"] },
      { stepId: "synthesize-public-evidence", instruction: "Prepare a retrieval-only report when no usable sources exist.", expectedOutcome: "An unpublished report with explicit source limitations.", agentId: "commander", executorId: "entity-core-public-research-synthesis", dependsOn: ["audit-public-evidence"] },
      { stepId: "audit-public-research-report", instruction: "Verify the exact retrieval-only Commander report.", expectedOutcome: "A persisted report-integrity review.", agentId: "risk-auditor", executorId: "entity-core-public-research-commander-risk-audit", dependsOn: ["synthesize-public-evidence"] },
      { stepId: "publish-public-research-report", instruction: "Publish only after the report-integrity review passes.", expectedOutcome: "A published retrieval-only limitation report.", agentId: "commander", executorId: "entity-core-public-research-publish", dependsOn: ["audit-public-research-report"] },
    ],
  };
  const reportChecks = [
    "public_research_report_present",
    "public_report_matches_deterministic_rebuild",
    "public_evidence_refs_match_accepted_ledger",
    "public_accepted_source_urls_present",
    "public_source_truth_limits_preserved",
  ].map((checkId) => ({ checkId, status: "passed" }));
  const bridge = createEntityCoreAgentCapabilityExecutors({
    executionPlan,
    capabilityExecutors: {
      "entity-core-public-research": async () => ({
        taskDisposition: "completed",
        sourceDisposition: "no_sources",
        sourceCount: 0,
        sources: [],
        retrievedAt,
        summary: "Data Scout returned zero usable public source leads.",
        evidenceRefs: [],
      }),
      "entity-core-public-research-risk-audit": async () => ({
        taskDisposition: "completed",
        sourceDisposition: "no_sources",
        reviewedSourceCount: 0,
        acceptedSourceCount: 0,
        rejectedSourceCount: 0,
        summary: "Risk Auditor recorded a no-source abstention. No source claims were verified.",
        evidenceRefs: [],
      }),
      "entity-core-public-research-synthesis": async () => ({
        taskDisposition: "completed",
        summary: "Commander prepared a retrieval-only public-research report.",
        evidenceRefs: [],
        commanderReport,
      }),
      "entity-core-public-research-commander-risk-audit": async () => ({
        taskDisposition: "completed",
        summary: "Risk Auditor verified the exact retrieval-only report envelope.",
        evidenceRefs: [],
        commanderReportReview: { checks: reportChecks },
      }),
      "entity-core-public-research-publish": async () => {
        publishCalls += 1;
        const review = state.executionVerifications.find((item) =>
          item.reviewedStepId === "synthesize-public-evidence"
          && item.reviewerStepId === "audit-public-research-report");
        assert.ok(review, "publication must follow a persisted exact report review");
        assert.equal(review.verificationStatus, "passed");
        assert.ok(review.reviewedToolInvocationId);
        assert.ok(review.reviewerToolInvocationId);
        assert.ok(review.reviewedToolOutputHash);
        assert.ok(review.reviewerToolOutputHash);
        assert.equal(state.executionVerifications.length, 1,
          "the no-source abstention must not fabricate a source-provenance pass");
        return { taskDisposition: "completed", summary: "Commander published the retrieval-only report.", evidenceRefs: [] };
      },
    },
    loadState: async () => state,
    saveState: async (next) => {
      state = next;
      return { supported: true, backend: "indexeddb" };
    },
    authorize: async () => true,
    loadSkills: async ({ agentId }) => {
      const executors = {
        "data-scout": ["entity-core-public-research"],
        "risk-auditor": ["entity-core-public-research-risk-audit", "entity-core-public-research-commander-risk-audit"],
        commander: ["entity-core-public-research-synthesis", "entity-core-public-research-publish"],
      };
      return [{
        agentId,
        skillId: "general.public-web-research",
        requiredToolContracts: (executors[agentId] ?? []).map((executorId) => ({
          executorId,
          contractId: "entity-core:" + executorId,
          permissionKeys: ["entity.research.read"],
        })),
      }];
    },
  });
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => executionPlan,
    executors: bridge.executors,
    authorize: async () => true,
  });
  const planned = orchestrator.plan({
    query,
    taskId: "public-empty-retrieval-task",
    traceId: "public-empty-retrieval-trace",
    executionRunId: "public-empty-retrieval-run",
    conversationId: "public-empty-retrieval-conversation",
  });
  const result = await orchestrator.execute(planned.task, { userInitiated: true });

  assert.equal(result.status, "completed", JSON.stringify({
    error: result.task.error,
    steps: result.task.steps.map((step) => ({ stepId: step.stepId, status: step.status, error: step.error })),
  }));
  assert.equal(publishCalls, 1);
  assert.equal(state.executionToolInvocations.length, 5,
    "each of the five planned steps must retain an exact completed invocation receipt");
  assert.equal(state.executionVerifications.length, 1);
  assert.match(commanderReport.reportText, /did not retrieve any usable public source leads/i);
  assert.match(commanderReport.reportText, /Source status: No usable public source records/i);
  assert.match(commanderReport.reportText, /Evidence boundary:/);
  assert.doesNotMatch(commanderReport.reportText, /https:\/\//,
    "a retrieval-only report must not imply that any source URL was accepted");
});

test("public-research report integrity binds its exact draft, accepted URLs and evidence references", () => {
  const sources = [{
    title: "Issuer investor update",
    url: "https://example.com/investors/update",
    publishedAt: "2026-12-08",
    retrievedAt: "2026-12-08T01:00:00.000Z",
  }];
  const draftAnswer = "The issuer published an operational update.";
  const reportText = buildEntityCorePublicResearchReportText(draftAnswer, sources);
  const valid = verifyEntityCorePublicResearchReport({
    commanderReport: { reportText, draftAnswer, evidenceRefs: ["memory-public-1"] },
    expectedEvidenceRefs: ["memory-public-1"],
    acceptedSources: sources,
    acceptedSourceUrls: [sources[0].url],
  });
  assert.equal(valid.verificationStatus, "passed");
  assert.ok(valid.checks.every((item) => item.status === "passed"));
  const tampered = verifyEntityCorePublicResearchReport({
    commanderReport: {
      reportText: reportText.replace(sources[0].url, "https://example.org/unapproved"),
      draftAnswer,
      evidenceRefs: ["foreign-memory"],
    },
    expectedEvidenceRefs: ["memory-public-1"],
    acceptedSources: sources,
    acceptedSourceUrls: [sources[0].url],
  });
  assert.equal(tampered.verificationStatus, "failed");
  assert.ok(tampered.checks.some((item) => item.checkId === "public_report_matches_deterministic_rebuild" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "public_evidence_refs_match_accepted_ledger" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "public_accepted_source_urls_present" && item.status === "failed"));
  assert.throws(() => buildEntityCorePublicResearchReportText(draftAnswer, [{
    ...sources[0], url: "http://example.com/insecure",
  }]), /HTTPS/);
});


test("public-research Commander output is withheld until its exact Risk verification is persisted", async () => {
  async function executePublicGraph({ reviewPass }) {
    let state = createInitialEntityState();
    let publishCalls = 0;
    const commanderReport = {
      reportText: "Public research draft\\n\\nAccepted sources\\n\\nEvidence boundary",
      draftAnswer: "Public research draft",
      evidenceRefs: ["memory-public-1"],
    };
    const executionPlan = {
      version: 1,
      route: "public-web-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [
        { stepId: "collect-public-evidence", instruction: "Collect source leads.", expectedOutcome: "A bounded source set.", agentId: "data-scout", executorId: "entity-core-public-research", dependsOn: [] },
        { stepId: "audit-public-evidence", instruction: "Review source provenance.", expectedOutcome: "A source-provenance review.", agentId: "risk-auditor", executorId: "entity-core-public-research-risk-audit", dependsOn: ["collect-public-evidence"] },
        { stepId: "synthesize-public-evidence", instruction: "Prepare an unpublished report.", expectedOutcome: "An evidence-linked draft.", agentId: "commander", executorId: "entity-core-public-research-synthesis", dependsOn: ["audit-public-evidence"] },
        { stepId: "audit-public-research-report", instruction: "Review exact Commander output.", expectedOutcome: "A persisted output-integrity review.", agentId: "risk-auditor", executorId: "entity-core-public-research-commander-risk-audit", dependsOn: ["synthesize-public-evidence"] },
        { stepId: "publish-public-research-report", instruction: "Publish only after a passing review.", expectedOutcome: "A Risk-approved report.", agentId: "commander", executorId: "entity-core-public-research-publish", dependsOn: ["audit-public-research-report"] },
      ],
    };
    const reviewChecks = [
      { checkId: "public_research_report_present", status: "passed" },
      { checkId: "public_report_matches_deterministic_rebuild", status: reviewPass ? "passed" : "failed" },
      { checkId: "public_evidence_refs_match_accepted_ledger", status: "passed" },
      { checkId: "public_accepted_source_urls_present", status: "passed" },
      { checkId: "public_source_truth_limits_preserved", status: "passed" },
    ];
    const bridge = createEntityCoreAgentCapabilityExecutors({
      executionPlan,
      capabilityExecutors: {
        "entity-core-public-research": async () => ({
          taskDisposition: "completed", summary: "Data Scout collected one public source lead.", evidenceRefs: ["memory-public-1"],
        }),
        "entity-core-public-research-risk-audit": async () => ({
          taskDisposition: "completed", summary: "Risk Auditor checked the HTTPS source and retrieval timestamp.", evidenceRefs: ["memory-public-1"],
        }),
        "entity-core-public-research-synthesis": async () => ({
          taskDisposition: "completed", summary: "Commander prepared an unpublished public-research draft.",
          evidenceRefs: ["memory-public-1"], commanderReport,
        }),
        "entity-core-public-research-commander-risk-audit": async () => ({
          taskDisposition: "completed",
          summary: reviewPass ? "Commander report matched the deterministic rebuild and accepted evidence ledger." : "Commander report failed deterministic reconstruction.",
          evidenceRefs: ["memory-public-1"], commanderReportReview: { checks: reviewChecks },
        }),
        "entity-core-public-research-publish": async () => {
          publishCalls += 1;
          const persisted = state.executionVerifications.find((item) => item.reviewedStepId === "synthesize-public-evidence");
          assert.ok(persisted, "publication must observe a persisted Risk Auditor verification");
          assert.equal(persisted.verificationStatus, "passed");
          assert.ok(persisted.reviewedToolInvocationId);
          assert.ok(persisted.reviewerToolInvocationId);
          assert.ok(persisted.reviewedToolOutputHash);
          assert.ok(persisted.reviewerToolOutputHash);
          return { taskDisposition: "completed", summary: "Commander published the Risk-approved public-research report.", evidenceRefs: ["memory-public-1"] };
        },
      },
      loadState: async () => state,
      saveState: async (next) => { state = next; return { supported: true, backend: "indexeddb" }; },
      authorize: async () => true,
      loadSkills: async ({ agentId }) => {
        const contracts = {
          "data-scout": [
            { executorId: "entity-core-public-research", permissionKeys: ["entity.research.read", "entity.evidence.record"] },
          ],
          "risk-auditor": [
            { executorId: "entity-core-public-research-risk-audit", permissionKeys: ["entity.evidence.review", "entity.risk.veto"] },
            { executorId: "entity-core-public-research-commander-risk-audit", permissionKeys: ["entity.evidence.review", "entity.risk.veto"] },
          ],
          commander: [
            { executorId: "entity-core-public-research-synthesis", permissionKeys: ["entity.task.synthesize"] },
            { executorId: "entity-core-public-research-publish", permissionKeys: ["entity.task.synthesize"] },
          ],
        };
        return [{
          agentId, skillId: "general.public-web-research",
          requiredToolContracts: (contracts[agentId] ?? []).map((item) => ({ ...item, contractId: "entity-core:" + item.executorId })),
        }];
      },
    });
    const orchestrator = createUniversalEntityOrchestrator({
      planner: () => executionPlan, executors: bridge.executors, authorize: async () => true,
    });
    const taskRequest = {
      query: "Research a public company and produce a source-linked report.",
      taskId: reviewPass ? "public-commander-review-pass" : "public-commander-review-fail",
      traceId: reviewPass ? "public-commander-trace-pass" : "public-commander-trace-fail",
      executionRunId: reviewPass ? "public-commander-run-pass" : "public-commander-run-fail",
      conversationId: "public-commander-conversation",
    };
    const planned = orchestrator.plan(taskRequest);
    const result = await orchestrator.execute(planned.task, { userInitiated: true });
    return { result, state, publishCalls };
  }
  const passed = await executePublicGraph({ reviewPass: true });
  assert.equal(passed.result.status, "completed", JSON.stringify({
    taskError: passed.result.task.error,
    steps: passed.result.task.steps.map((step) => ({ stepId: step.stepId, status: step.status, error: step.error })),
  }));
  assert.equal(passed.publishCalls, 1);
  const passedReview = passed.state.executionVerifications.find((item) => item.reviewedStepId === "synthesize-public-evidence");
  assert.equal(passedReview.reviewedAgentId, "commander");
  assert.equal(passedReview.reviewerStepId, "audit-public-research-report");
  assert.equal(passedReview.reviewScope, "public-research-output-integrity");
  assert.equal(passedReview.verificationStatus, "passed");
  assert.ok(passedReview.reviewChecks.every((item) => item.status === "passed"));
  const blocked = await executePublicGraph({ reviewPass: false });
  assert.equal(blocked.result.status, "blocked");
  assert.equal(blocked.publishCalls, 0, "Commander must not publish a failed public-research report.");
  const failedReview = blocked.state.executionVerifications.find((item) => item.reviewedStepId === "synthesize-public-evidence");
  assert.equal(failedReview.verificationStatus, "failed");
  assert.ok(failedReview.reviewChecks.some((item) => item.status === "failed"));
});


test("local-document report integrity binds extracted-text digests and the exact Data Scout manifest", async () => {
  const files = [
    {
      fileName: "quarterly-notes.md",
      kind: "markdown",
      fileSize: 82,
      chunks: [{ title: "quarterly-notes.md · excerpt 1/1", content: "Quarterly note: operating costs increased." }],
      warnings: [],
    },
    {
      // Same basename is allowed; the digest distinguishes the selected file content.
      fileName: "quarterly-notes.md",
      kind: "markdown",
      fileSize: 86,
      chunks: [{ title: "quarterly-notes.md · excerpt 1/1", content: "Quarterly note: cash conversion improved." }],
      warnings: ["The parser truncated a long table."],
    },
  ];
  const manifest = await createEntityCoreLocalDocumentManifest(files);
  assert.equal(manifest.length, 2);
  assert.match(manifest[0].extractedTextSha256, /^sha256:[a-f0-9]{64}$/);
  assert.notEqual(manifest[0].extractedTextSha256, manifest[1].extractedTextSha256);
  assert.deepEqual(Object.keys(manifest[0]), [
    "fileName", "kind", "fileSize", "extractedCharacters", "chunkCount", "parserWarningCount", "extractedTextSha256",
  ]);

  const draftAnswer = "The selected notes describe higher operating costs and improved cash conversion.";
  const reportText = buildEntityCoreLocalDocumentReportText(draftAnswer, manifest);
  const valid = verifyEntityCoreLocalDocumentReport({
    commanderReport: {
      reportText,
      draftAnswer,
      evidenceRefs: [],
      localDocumentManifest: manifest,
    },
    expectedManifest: manifest,
  });
  assert.equal(valid.verificationStatus, "passed");
  assert.ok(valid.checks.every((item) => item.status === "passed"));

  const tamperedManifest = manifest.map((item, index) => index === 0
    ? { ...item, extractedTextSha256: "sha256:" + "0".repeat(64) } : item);
  const tampered = verifyEntityCoreLocalDocumentReport({
    commanderReport: {
      reportText: reportText.replace(manifest[0].extractedTextSha256, tamperedManifest[0].extractedTextSha256),
      draftAnswer,
      evidenceRefs: ["unexpected-memory-reference"],
      localDocumentManifest: tamperedManifest,
    },
    expectedManifest: manifest,
  });
  assert.equal(tampered.verificationStatus, "failed");
  assert.ok(tampered.checks.some((item) => item.checkId === "report_matches_deterministic_rebuild" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "local_document_manifest_matches_intake" && item.status === "failed"));
  assert.ok(tampered.checks.some((item) => item.checkId === "evidence_references_match_local_manifest" && item.status === "failed"));
  assert.throws(() => buildEntityCoreLocalDocumentReportText(draftAnswer, []), /one to 3 selected file manifests/);
});



test("local-document Commander output is published only after exact persisted Risk verification", async () => {
  async function executeLocalDocumentGraph({ reviewPass }) {
    let state = createInitialEntityState();
    let publishCalls = 0;
    const files = [{
      fileName: "financial-notes.md",
      kind: "markdown",
      fileSize: 96,
      chunks: [{
        title: "financial-notes.md · excerpt 1/1",
        content: "User-selected local file: financial-notes.md\\nExcerpt 1/1\\nOperating costs increased.",
      }],
      warnings: [],
    }];
    const manifest = await createEntityCoreLocalDocumentManifest(files);
    const draftAnswer = "The selected notes indicate that operating costs increased.";
    const commanderReport = {
      reportText: buildEntityCoreLocalDocumentReportText(draftAnswer, manifest),
      draftAnswer,
      evidenceRefs: [],
      localDocumentManifest: manifest,
    };
    const executionPlan = {
      version: 1,
      route: "local-document-analysis",
      capabilityId: "general.local-document-analysis",
      approvalGate: "user-action",
      steps: [
        {
          stepId: "collect-local-document-context",
          instruction: "Data Scout validates local files and records only the exact manifest.",
          expectedOutcome: "A bounded browser-local file manifest with extracted-text digests.",
          agentId: "data-scout",
          executorId: "entity-core-local-documents",
          dependsOn: [],
        },
        {
          stepId: "synthesize-local-document-analysis",
          instruction: "Commander creates an unpublished report bound to the manifest.",
          expectedOutcome: "An unpublished manifest-bound report draft.",
          agentId: "commander",
          executorId: "entity-core-local-documents-synthesis",
          dependsOn: ["collect-local-document-context"],
        },
        {
          stepId: "audit-local-document-analysis",
          instruction: "Risk Auditor verifies the exact report and local file manifest.",
          expectedOutcome: "A persisted local-document commander-output-integrity verification.",
          agentId: "risk-auditor",
          executorId: "entity-core-local-documents-commander-risk-audit",
          dependsOn: ["synthesize-local-document-analysis"],
        },
        {
          stepId: "publish-local-document-analysis",
          instruction: "Commander publishes only after the exact Risk verification passes.",
          expectedOutcome: "A manifest-bound, independently verified local-document report.",
          agentId: "commander",
          executorId: "entity-core-local-documents-publish",
          dependsOn: ["audit-local-document-analysis"],
        },
      ],
    };
    const reviewChecks = [
      { checkId: "commander_report_present", status: "passed" },
      { checkId: "report_matches_deterministic_rebuild", status: "passed" },
      { checkId: "local_document_manifest_matches_intake", status: reviewPass ? "passed" : "failed" },
      { checkId: "local_document_content_digests_valid", status: "passed" },
      { checkId: "evidence_references_match_local_manifest", status: "passed" },
      { checkId: "privacy_and_untrusted_input_limits_preserved", status: "passed" },
    ];
    const bridge = createEntityCoreAgentCapabilityExecutors({
      executionPlan,
      capabilityExecutors: {
        "entity-core-local-documents": async () => ({
          taskDisposition: "completed",
          summary: "Data Scout validated one browser-local text file and computed its extracted-text digest.",
          evidenceRefs: [],
          fileManifest: manifest,
        }),
        "entity-core-local-documents-synthesis": async () => ({
          taskDisposition: "completed",
          summary: "Commander prepared an unpublished browser-local report.",
          evidenceRefs: [],
          commanderReport,
        }),
        "entity-core-local-documents-commander-risk-audit": async () => ({
          taskDisposition: "completed",
          summary: reviewPass
            ? "Risk Auditor verified the exact local-document draft and Data Scout manifest."
            : "Risk Auditor detected a manifest mismatch and blocked the Commander report.",
          evidenceRefs: [],
          commanderReportReview: { checks: reviewChecks },
        }),
        "entity-core-local-documents-publish": async () => {
          publishCalls += 1;
          const persisted = state.executionVerifications.find((item) =>
            item.reviewedStepId === "synthesize-local-document-analysis");
          assert.ok(persisted, "publication must observe a persisted local-document Risk verification");
          assert.equal(persisted.verificationStatus, "passed");
          assert.equal(persisted.reviewedAgentId, "commander");
          assert.equal(persisted.reviewerAgentId, "risk-auditor");
          assert.equal(persisted.reviewerStepId, "audit-local-document-analysis");
          assert.equal(persisted.reviewChecks.length, 6);
          assert.ok(persisted.reviewedToolInvocationId);
          assert.ok(persisted.reviewerToolInvocationId);
          assert.ok(persisted.reviewedToolOutputHash);
          assert.ok(persisted.reviewerToolOutputHash);
          return {
            taskDisposition: "completed",
            summary: "Commander published the local-document report after Risk approval.",
            evidenceRefs: [],
          };
        },
      },
      loadState: async () => state,
      saveState: async (next) => {
        state = next;
        return { supported: true, backend: "indexeddb" };
      },
      authorize: async () => true,
      loadSkills: async ({ agentId }) => {
        const contracts = {
          "data-scout": [
            { executorId: "entity-core-local-documents", permissionKeys: ["entity.research.read", "entity.evidence.record"] },
          ],
          "risk-auditor": [
            { executorId: "entity-core-local-documents-commander-risk-audit", permissionKeys: ["entity.evidence.review", "entity.risk.veto"] },
          ],
          commander: [
            { executorId: "entity-core-local-documents-synthesis", permissionKeys: ["entity.task.synthesize"] },
            { executorId: "entity-core-local-documents-publish", permissionKeys: ["entity.task.synthesize"] },
          ],
        };
        return [{
          agentId,
          skillId: "general.local-document-analysis",
          requiredToolContracts: (contracts[agentId] ?? []).map((item) => ({
            ...item,
            contractId: "entity-core:" + item.executorId,
          })),
        }];
      },
    });
    const orchestrator = createUniversalEntityOrchestrator({
      planner: () => executionPlan,
      executors: bridge.executors,
      authorize: async () => true,
    });
    const taskRequest = {
      query: "Analyze the attached local financial notes.",
      taskId: reviewPass ? "local-document-review-pass" : "local-document-review-fail",
      traceId: reviewPass ? "local-document-trace-pass" : "local-document-trace-fail",
      executionRunId: reviewPass ? "local-document-run-pass" : "local-document-run-fail",
      conversationId: "local-document-conversation",
    };
    const planned = orchestrator.plan(taskRequest);
    const result = await orchestrator.execute(planned.task, { userInitiated: true });
    return { result, state, publishCalls };
  }

  const passed = await executeLocalDocumentGraph({ reviewPass: true });
  assert.equal(passed.result.status, "completed", JSON.stringify({
    taskError: passed.result.task.error,
    steps: passed.result.task.steps.map((step) => ({ stepId: step.stepId, status: step.status, error: step.error })),
  }));
  assert.equal(passed.publishCalls, 1);
  const passedReview = passed.state.executionVerifications.find((item) =>
    item.reviewedStepId === "synthesize-local-document-analysis");
  assert.equal(passedReview.reviewScope, "commander-output-integrity");
  assert.equal(passedReview.verificationStatus, "passed");
  assert.ok(passedReview.reviewChecks.every((item) => item.status === "passed"));

  const blocked = await executeLocalDocumentGraph({ reviewPass: false });
  assert.equal(blocked.result.status, "blocked");
  assert.equal(blocked.publishCalls, 0, "Commander must not publish a report when the local file manifest fails Risk review.");
  const failedReview = blocked.state.executionVerifications.find((item) =>
    item.reviewedStepId === "synthesize-local-document-analysis");
  assert.equal(failedReview.verificationStatus, "failed");
  assert.ok(failedReview.reviewChecks.some((item) => item.status === "failed"));
});





test("selected connector report integrity binds provider scope, fresh context digest and accepted source links", async () => {
  const cases = [
    {
      provider: "github",
      context: "Repository: sample-org/sample-repo\nBranch: main\nCommit: abc123",
      source: { title: "Selected GitHub repository", url: "https://github.com/sample-org/sample-repo", publishedAt: null },
    },
    {
      provider: "render",
      context: "Render service: web-api\nStatus: live\nLatest deploy: succeeded",
      source: { title: "Selected Render service", url: "https://dashboard.render.com/web/srv-example", publishedAt: null },
    },
  ];
  for (const item of cases) {
    const manifest = await createEntityCoreConnectorEvidenceManifest(item.provider, {
      handled: true,
      context: item.context,
      sources: [item.source],
    });
    assert.match(manifest.contextSha256, /^sha256:[a-f0-9]{64}$/);
    assert.equal(manifest.provider, item.provider);
    assert.equal(manifest.contextCharacters, item.context.length);
    const draftAnswer = "The selected read-only resource returned bounded metadata.";
    const reportText = buildEntityCoreConnectorReportText(draftAnswer, manifest);
    const valid = verifyEntityCoreConnectorReport({
      expectedProvider: item.provider,
      expectedManifest: manifest,
      dataScoutManifest: manifest,
      commanderReport: {
        reportText,
        draftAnswer,
        evidenceRefs: [],
        connectorEvidenceManifest: manifest,
      },
    });
    assert.equal(valid.verificationStatus, "passed");
    assert.ok(valid.checks.every((check) => check.status === "passed"));
    const changedContext = await createEntityCoreConnectorEvidenceManifest(item.provider, {
      handled: true,
      context: item.context + "\nA newer provider state appeared.",
      sources: [item.source],
    });
    const changed = verifyEntityCoreConnectorReport({
      expectedProvider: item.provider,
      expectedManifest: changedContext,
      dataScoutManifest: manifest,
      commanderReport: {
        reportText,
        draftAnswer,
        evidenceRefs: [],
        connectorEvidenceManifest: manifest,
      },
    });
    assert.equal(changed.verificationStatus, "failed");
    assert.ok(changed.checks.some((check) => check.checkId === "data_scout_manifest_matches_fresh_read" && check.status === "failed"));
    assert.ok(changed.checks.some((check) => check.checkId === "connector_context_digest_matches_fresh_read" && check.status === "failed"));
  }
  await assert.rejects(
    () => createEntityCoreConnectorEvidenceManifest("github", {
      handled: true,
      context: "Repository: sample",
      sources: [{ title: "Unapproved host", url: "https://evil.example/repository", publishedAt: null }],
    }),
    /allowed HTTPS provider link/,
  );
  await assert.rejects(
    () => createEntityCoreConnectorEvidenceManifest("render", {
      handled: true,
      context: "Render service: web-api",
      sources: [{ title: "Insecure link", url: "http://dashboard.render.com/web/srv-example", publishedAt: null }],
    }),
    /allowed HTTPS provider link/,
  );
});



test("GitHub and Render reports publish only after the exact fresh-provider Risk verification", async () => {
  async function executeConnectorGraph({ provider, reviewPass }) {
    let state = createInitialEntityState();
    let publishCalls = 0;
    const capabilityId = provider === "github" ? "general.github-readonly" : "general.render-readonly";
    const readExecutor = "entity-core-" + provider + "-readonly";
    const synthesisExecutor = "entity-core-" + provider + "-synthesis";
    const auditExecutor = "entity-core-" + provider + "-commander-risk-audit";
    const publishExecutor = "entity-core-" + provider + "-publish";
    const context = provider === "github"
      ? "Repository: sample-org/sample-repo\nBranch: main\nCommit: abc123"
      : "Render service: web-api\nStatus: live\nLatest deploy: succeeded";
    const source = provider === "github"
      ? { title: "Selected GitHub repository", url: "https://github.com/sample-org/sample-repo", publishedAt: null }
      : { title: "Selected Render service", url: "https://dashboard.render.com/web/srv-example", publishedAt: null };
    const manifest = await createEntityCoreConnectorEvidenceManifest(provider, {
      handled: true, context, sources: [source],
    });
    const freshManifest = reviewPass ? manifest : await createEntityCoreConnectorEvidenceManifest(provider, {
      handled: true, context: context + "\nA newer provider state appeared.", sources: [source],
    });
    const draftAnswer = "The selected provider returned bounded read-only metadata.";
    const commanderReport = {
      reportText: buildEntityCoreConnectorReportText(draftAnswer, manifest),
      draftAnswer,
      evidenceRefs: [],
      connectorEvidenceManifest: manifest,
    };
    const executionPlan = {
      version: 1,
      route: provider + "-readonly",
      capabilityId,
      approvalGate: "user-action",
      steps: [
        {
          stepId: "read-selected-resource",
          instruction: "Data Scout reads only the explicitly selected provider resource.",
          expectedOutcome: "A bounded provider context manifest.",
          agentId: "data-scout",
          executorId: readExecutor,
          dependsOn: [],
        },
        {
          stepId: "synthesize-selected-resource-report",
          instruction: "Commander prepares an unpublished report.",
          expectedOutcome: "A provider-manifest-bound report draft.",
          agentId: "commander",
          executorId: synthesisExecutor,
          dependsOn: ["read-selected-resource"],
        },
        {
          stepId: "refresh-selected-resource-for-risk",
          instruction: "Data Scout re-fetches the same explicitly selected provider after Commander synthesis.",
          expectedOutcome: "A fresh provider manifest for independent Risk comparison.",
          agentId: "data-scout",
          executorId: readExecutor,
          dependsOn: ["synthesize-selected-resource-report"],
        },
        {
          stepId: "audit-selected-resource-report",
          instruction: "Risk Auditor compares the exact Commander report with the original and fresh Data Scout manifests.",
          expectedOutcome: "A persisted selected-resource output-integrity verification.",
          agentId: "risk-auditor",
          executorId: auditExecutor,
          dependsOn: ["refresh-selected-resource-for-risk"],
        },
        {
          stepId: "publish-selected-resource-report",
          instruction: "Commander publishes only after the exact Risk review passes.",
          expectedOutcome: "A source-linked, independently verified selected-resource report.",
          agentId: "commander",
          executorId: publishExecutor,
          dependsOn: ["audit-selected-resource-report"],
        },
      ],
    };
    const reviewChecks = [
      { checkId: "commander_report_present", status: "passed" },
      { checkId: "report_matches_deterministic_rebuild", status: "passed" },
      { checkId: "connector_provider_matches_selected_scope", status: "passed" },
      { checkId: "data_scout_manifest_matches_fresh_read", status: reviewPass ? "passed" : "failed" },
      { checkId: "connector_context_digest_matches_fresh_read", status: "passed" },
      { checkId: "accepted_source_links_match_fresh_read", status: "passed" },
      { checkId: "read_only_and_unverified_claims_boundary_preserved", status: "passed" },
    ];
    const bridge = createEntityCoreAgentCapabilityExecutors({
      executionPlan,
      capabilityExecutors: {
        [readExecutor]: async (input) => ({
          taskDisposition: "completed",
          summary: input.step.stepId === "refresh-selected-resource-for-risk"
            ? "Data Scout refreshed the selected " + provider + " resource in read-only mode."
            : "Data Scout fetched one selected " + provider + " resource in read-only mode.",
          evidenceRefs: [],
          connectorEvidenceManifest: input.step.stepId === "refresh-selected-resource-for-risk" ? freshManifest : manifest,
        }),
        [synthesisExecutor]: async () => ({
          taskDisposition: "completed",
          summary: "Commander prepared an unpublished selected-resource report.",
          evidenceRefs: [],
          commanderReport,
        }),
        [auditExecutor]: async (input) => {
          const initialManifest = input.priorOutputs.find((item) =>
            item.stepId === "read-selected-resource")?.output?.connectorEvidenceManifest;
          const reReadManifest = input.priorOutputs.find((item) =>
            item.stepId === "refresh-selected-resource-for-risk")?.output?.connectorEvidenceManifest;
          assert.deepEqual(initialManifest, manifest);
          assert.deepEqual(reReadManifest, freshManifest);
          return ({
          taskDisposition: "completed",
          summary: reviewPass
            ? "Risk Auditor matched the report against the fresh selected provider manifest."
            : "Risk Auditor detected that the fresh selected provider context differed from the intake manifest.",
          evidenceRefs: [],
          commanderReportReview: { checks: reviewChecks },
          });
        },
        [publishExecutor]: async () => {
          publishCalls += 1;
          const persisted = state.executionVerifications.find((item) =>
            item.reviewedStepId === "synthesize-selected-resource-report");
          assert.ok(persisted, "publication must observe a persisted selected-resource Risk review");
          assert.equal(persisted.verificationStatus, "passed");
          assert.equal(persisted.reviewedAgentId, "commander");
          assert.equal(persisted.reviewerAgentId, "risk-auditor");
          assert.equal(persisted.reviewerStepId, "audit-selected-resource-report");
          assert.equal(persisted.reviewChecks.length, 7);
          assert.ok(persisted.reviewedToolInvocationId);
          assert.ok(persisted.reviewerToolInvocationId);
          assert.ok(persisted.reviewedToolOutputHash);
          assert.ok(persisted.reviewerToolOutputHash);
          return {
            taskDisposition: "completed",
            summary: "Commander published the " + provider + " read-only report after Risk approval.",
            evidenceRefs: [],
          };
        },
      },
      loadState: async () => state,
      saveState: async (next) => {
        state = next;
        return { supported: true, backend: "indexeddb" };
      },
      authorize: async () => true,
      loadSkills: async ({ agentId }) => {
        const contracts = {
          "data-scout": [
            { executorId: readExecutor, permissionKeys: ["entity.research.read", "entity.evidence.record"] },
          ],
          "risk-auditor": [
            { executorId: auditExecutor, permissionKeys: ["entity.evidence.review", "entity.risk.veto"] },
          ],
          commander: [
            { executorId: synthesisExecutor, permissionKeys: ["entity.task.synthesize"] },
            { executorId: publishExecutor, permissionKeys: ["entity.task.synthesize"] },
          ],
        };
        return [{
          agentId,
          skillId: capabilityId,
          requiredToolContracts: (contracts[agentId] ?? []).map((item) => ({
            ...item,
            contractId: "entity-core:" + item.executorId,
          })),
        }];
      },
    });
    const orchestrator = createUniversalEntityOrchestrator({
      planner: () => executionPlan,
      executors: bridge.executors,
      authorize: async () => true,
    });
    const taskRequest = {
      query: provider === "github" ? "Review sample-org/sample-repo" : "Review Render service web-api",
      taskId: provider + "-connector-review-" + (reviewPass ? "pass" : "fail"),
      traceId: provider + "-connector-trace-" + (reviewPass ? "pass" : "fail"),
      executionRunId: provider + "-connector-run-" + (reviewPass ? "pass" : "fail"),
      conversationId: "connector-review-conversation",
    };
    const planned = orchestrator.plan(taskRequest);
    const result = await orchestrator.execute(planned.task, { userInitiated: true });
    return { result, state, publishCalls };
  }

  for (const provider of ["github", "render"]) {
    const passed = await executeConnectorGraph({ provider, reviewPass: true });
    assert.equal(passed.result.status, "completed", JSON.stringify({
      provider,
      taskError: passed.result.task.error,
      steps: passed.result.task.steps.map((step) => ({ stepId: step.stepId, status: step.status, error: step.error })),
    }));
    assert.equal(passed.publishCalls, 1);
    const passedReview = passed.state.executionVerifications.find((item) =>
      item.reviewedStepId === "synthesize-selected-resource-report");
    assert.equal(passedReview.reviewScope, "connected-system-report-integrity");
    assert.equal(passedReview.verificationStatus, "passed");
    assert.ok(passedReview.reviewChecks.every((item) => item.status === "passed"));

    const blocked = await executeConnectorGraph({ provider, reviewPass: false });
    assert.equal(blocked.result.status, "blocked");
    assert.equal(blocked.publishCalls, 0, provider + " Commander must not publish a report after a fresh-context mismatch.");
    const failedReview = blocked.state.executionVerifications.find((item) =>
      item.reviewedStepId === "synthesize-selected-resource-report");
    assert.equal(failedReview.verificationStatus, "failed");
    assert.ok(failedReview.reviewChecks.some((item) => item.checkId === "data_scout_manifest_matches_fresh_read" && item.status === "failed"));
  }
});


test("Risk Auditor interruption retains its started checkpoint and isolates a restarted execution run", async () => {
  const durableCheckpoints = [];
  let signalFirstHandlerEntered;
  let resolveFirstHandler;
  const firstHandlerEntered = new Promise((resolve) => {
    signalFirstHandlerEntered = resolve;
  });

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const findCheckpoint = ({ agentId, taskId, stepId, executionRunId }) =>
    [...durableCheckpoints].reverse().find((checkpoint) =>
      checkpoint.agentId === agentId
      && checkpoint.taskId === taskId
      && checkpoint.stepId === stepId
      && checkpoint.executionRunId === executionRunId) ?? null;

  const first = makeRuntime({
    handlers: {
      "risk-auditor": async ({ task, step, resumeCheckpoint }) => {
        signalFirstHandlerEntered({ task, step, resumeCheckpoint });
        return new Promise((resolve) => {
          resolveFirstHandler = resolve;
        });
      },
    },
    checkpoints: {
      load: async (input) => {
        const checkpoint = findCheckpoint(input);
        return checkpoint ? clone(checkpoint.state) : null;
      },
      save: async (checkpoint) => {
        durableCheckpoints.push(clone(checkpoint));
      },
    },
  });

  const firstRequest = invocation("risk-auditor", "entity-core-agent:risk-auditor");
  firstRequest.task.taskId = "task-risk-interruption";
  firstRequest.task.traceId = "trace-risk-interruption";
  firstRequest.task.executionRunId = "run-risk-interruption-1";
  firstRequest.task.capabilityId = "finance-news.direct-research";
  firstRequest.step.stepId = "audit-finance-evidence";
  firstRequest.step.instruction = "Independently review the completed Data Scout evidence.";
  firstRequest.step.expectedOutcome = "A persisted Risk Auditor provenance verification.";
  firstRequest.context.entityCoreCanonicalAccountId = "11111111-1111-4111-8111-111111111111";

  // Deliberately leave the handler pending to model abrupt loss while the
  // independent review is active. The checkpoint must already be durable.
  const abandonedExecution = first.runtime.getExecutors()["entity-core-agent:risk-auditor"](firstRequest);
  const entered = await firstHandlerEntered;
  assert.equal(entered.task.executionRunId, "run-risk-interruption-1");
  assert.equal(entered.step.stepId, "audit-finance-evidence");
  assert.equal(entered.resumeCheckpoint, null);
  assert.equal(typeof resolveFirstHandler, "function");

  const interruptedCheckpoint = findCheckpoint({
    agentId: "risk-auditor",
    taskId: "task-risk-interruption",
    stepId: "audit-finance-evidence",
    executionRunId: "run-risk-interruption-1",
  });
  assert.ok(interruptedCheckpoint, "The Risk Auditor checkpoint must be persisted before its handler begins.");
  assert.equal(interruptedCheckpoint.phase, "started");
  assert.equal(interruptedCheckpoint.state.attempt, 1);
  assert.equal(interruptedCheckpoint.state.executorId, "entity-core-agent:risk-auditor");
  assert.equal(durableCheckpoints.filter((item) =>
    item.agentId === "risk-auditor" && item.taskId === "task-risk-interruption"
      && item.stepId === "audit-finance-evidence"
      && item.executionRunId === "run-risk-interruption-1").length, 1,
  "An active reviewer must have one durable started checkpoint and no premature completion.");

  // Snapshot only durable state, then construct a fresh runtime as a process
  // restart would. A different execution run must not inherit the old run's
  // checkpoint data merely because task/trace/step identities match.
  const restartedCheckpointStore = clone(durableCheckpoints);
  let restartedResumeCheckpoint = "not-loaded";
  const restartedWrites = [];
  const restarted = makeRuntime({
    handlers: {
      "risk-auditor": async ({ task, step, resumeCheckpoint }) => {
        restartedResumeCheckpoint = resumeCheckpoint;
        assert.equal(task.executionRunId, "run-risk-interruption-2");
        assert.equal(step.stepId, "audit-finance-evidence");
        return {
          summary: "Risk Auditor completed one fresh review after restart.",
          evidenceRefs: ["source-memory-01"],
        };
      },
    },
    checkpoints: {
      load: async (input) => {
        const checkpoint = [...restartedCheckpointStore].reverse().find((item) =>
          item.agentId === input.agentId
          && item.taskId === input.taskId
          && item.stepId === input.stepId
          && item.executionRunId === input.executionRunId) ?? null;
        return checkpoint ? clone(checkpoint.state) : null;
      },
      save: async (checkpoint) => {
        restartedWrites.push(clone(checkpoint));
      },
    },
  });

  const restartedRequest = clone(firstRequest);
  restartedRequest.task.executionRunId = "run-risk-interruption-2";
  restartedRequest.step.attempt = 2;
  const result = await restarted.runtime.getExecutors()["entity-core-agent:risk-auditor"](restartedRequest);

  assert.equal(restartedResumeCheckpoint, null,
    "A restarted run must not consume a stale checkpoint from the previous execution run.");
  assert.equal(result.summary, "Risk Auditor completed one fresh review after restart.");
  assert.deepEqual(restartedWrites.map((item) => item.phase), ["started", "completed"]);
  assert.ok(restartedWrites.every((item) => item.executionRunId === "run-risk-interruption-2"));
  assert.equal(restartedWrites[0].state.attempt, 2,
    "The retried Risk Auditor step must retain the orchestrator's incremented attempt number.");
  assert.equal(interruptedCheckpoint.phase, "started",
    "The abandoned execution's persisted checkpoint remains an interrupted audit record.");
  assert.equal(interruptedCheckpoint.executionRunId, "run-risk-interruption-1");

  // Keep the deliberately abandoned execution explicit: its handler is never
  // released and therefore cannot write a completed checkpoint after the
  // simulated restart snapshot has been taken.
  assert.ok(abandonedExecution instanceof Promise);
});

test("completed same-run agent checkpoints replay their stored output without repeating side effects", async () => {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const accountId = "11111111-1111-4111-8111-111111111111";
  const taskId = "task-risk-completed-replay";
  const traceId = "trace-risk-completed-replay";
  const executionRunId = "run-risk-completed-replay";
  const stepId = "review-completed-evidence";
  const expectedExecutorId = "entity-core-agent:risk-auditor";
  const completedOutput = {
    summary: "Risk Auditor completed the exact review before restart.",
    evidenceRefs: ["evidence-risk-receipt-01"],
    agentId: "risk-auditor",
    memoryWriteStatus: "saved",
    workspaceWriteStatus: "saved",
  };
  const storedRecord = {
    checkpointId: "checkpoint-risk-completed-replay",
    agentId: "risk-auditor",
    taskId,
    traceId,
    executionRunId,
    accountId,
    stepId,
    phase: "completed",
    attempt: 1,
    recordedAt: "2026-12-29T09:00:00.000Z",
    state: {
      attempt: 1,
      executorId: expectedExecutorId,
      output: completedOutput,
    },
  };

  let handlerCalls = 0;
  let memoryReads = 0;
  let memoryWrites = 0;
  let workspaceReads = 0;
  let workspaceWrites = 0;
  let checkpointWrites = 0;
  let skillLoads = 0;
  const authorizationOperations = [];
  const { runtime } = makeRuntime({
    handlers: {
      "risk-auditor": async () => {
        handlerCalls += 1;
        return { summary: "This must never execute for a completed checkpoint." };
      },
    },
    authorize: async ({ operation }) => {
      authorizationOperations.push(operation);
      return true;
    },
    memory: {
      read: async () => {
        memoryReads += 1;
        return [];
      },
      append: async () => { memoryWrites += 1; },
    },
    workspaces: {
      load: async () => {
        workspaceReads += 1;
        return { agentId: "risk-auditor", taskId, traceId, artifacts: [] };
      },
      append: async () => { workspaceWrites += 1; },
    },
    loadSkills: async () => {
      skillLoads += 1;
      return [];
    },
    checkpoints: {
      load: async () => {
        throw new Error("The full checkpoint-record adapter must replace the legacy state-only load.");
      },
      loadRecord: async (input) => {
        assert.deepEqual(input, {
          agentId: "risk-auditor",
          taskId,
          traceId,
          executionRunId,
          stepId,
          accountId,
        });
        return clone(storedRecord);
      },
      save: async () => { checkpointWrites += 1; },
    },
  });

  const request = invocation("risk-auditor", expectedExecutorId);
  request.task.taskId = taskId;
  request.task.traceId = traceId;
  request.task.executionRunId = executionRunId;
  request.task.capabilityId = "finance-news.direct-research";
  request.step.stepId = stepId;
  request.step.attempt = 1;
  request.context.entityCoreCanonicalAccountId = accountId;

  const result = await runtime.getExecutors()[expectedExecutorId](request);

  assert.deepEqual(result, completedOutput,
    "a completed checkpoint must return the exact persisted step output");
  assert.equal(handlerCalls, 0, "the agent handler and its possible external effects must not run again");
  assert.equal(memoryReads, 0, "completed replay must not re-read private memory");
  assert.equal(memoryWrites, 0, "completed replay must not append duplicate private memory");
  assert.equal(workspaceReads, 0, "completed replay must not reopen the task workspace");
  assert.equal(workspaceWrites, 0, "completed replay must not append duplicate artifacts");
  assert.equal(checkpointWrites, 0, "completed replay must not rewrite or downgrade the immutable checkpoint");
  assert.equal(skillLoads, 0, "completed replay does not need to reload skills");
  assert.deepEqual(authorizationOperations, ["agent.execute", "memory.read", "workspace.read"],
    "current execution, private-memory and workspace read permissions must be checked before replay");

  for (const deniedOperation of ["memory.read", "workspace.read"]) {
    let deniedHandlerCalls = 0;
    const denied = makeRuntime({
      handlers: {
        "risk-auditor": async () => {
          deniedHandlerCalls += 1;
          return { summary: "Denied checkpoint replay must not execute." };
        },
      },
      authorize: async ({ operation }) => operation !== deniedOperation,
      checkpoints: {
        load: async () => null,
        loadRecord: async () => clone(storedRecord),
        save: async () => {},
      },
      workspaces: {
        load: async () => ({ agentId: "risk-auditor", taskId, traceId, artifacts: [] }),
        append: async () => {},
      },
    });
    await assert.rejects(
      denied.runtime.getExecutors()[expectedExecutorId](clone(request)),
      deniedOperation === "memory.read"
        ? /Private memory access was not authorized/
        : /task workspace access/,
      deniedOperation + " denial must block cached checkpoint output.",
    );
    assert.equal(deniedHandlerCalls, 0,
      deniedOperation + " denial must not restart the completed agent handler.");
  }
});

test("started full checkpoint records still resume through the agent handler", async () => {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const taskId = "task-risk-started-record";
  const traceId = "trace-risk-started-record";
  const executionRunId = "run-risk-started-record";
  const stepId = "audit-started-review";
  const accountId = "11111111-1111-4111-8111-111111111111";
  const resumeState = {
    attempt: 1,
    executorId: "entity-core-agent:risk-auditor",
    cursor: "after-source-classification",
  };
  const record = {
    checkpointId: "checkpoint-risk-started-record",
    agentId: "risk-auditor",
    taskId,
    traceId,
    executionRunId,
    accountId,
    stepId,
    phase: "started",
    attempt: 1,
    recordedAt: "2026-12-29T09:00:00.000Z",
    state: resumeState,
  };
  let receivedCheckpoint = null;
  let handlerCalls = 0;
  const writes = [];
  const { runtime } = makeRuntime({
    handlers: {
      "risk-auditor": async ({ resumeCheckpoint }) => {
        handlerCalls += 1;
        receivedCheckpoint = clone(resumeCheckpoint);
        return {
          summary: "Risk Auditor resumed the unfinished review.",
          evidenceRefs: ["source-risk-01"],
        };
      },
    },
    checkpoints: {
      load: async () => {
        throw new Error("Full record lookup should be used when available.");
      },
      loadRecord: async (input) => {
        assert.deepEqual(input, {
          agentId: "risk-auditor", taskId, traceId, executionRunId, stepId, accountId,
        });
        return clone(record);
      },
      save: async (checkpoint) => { writes.push(clone(checkpoint)); },
    },
  });
  const request = invocation("risk-auditor", "entity-core-agent:risk-auditor");
  request.task.taskId = taskId;
  request.task.traceId = traceId;
  request.task.executionRunId = executionRunId;
  request.step.stepId = stepId;
  request.context.entityCoreCanonicalAccountId = accountId;

  const result = await runtime.getExecutors()["entity-core-agent:risk-auditor"](request);

  assert.equal(handlerCalls, 1);
  assert.deepEqual(receivedCheckpoint, resumeState,
    "started checkpoints must still reach the handler as state-only resume data");
  assert.equal(result.summary, "Risk Auditor resumed the unfinished review.");
  assert.deepEqual(writes.map((item) => item.phase), ["started", "completed"]);
  assert.ok(writes.every((item) => item.executionRunId === executionRunId));
});

test("completed checkpoint replay fails closed on identity mismatch or malformed cached output", async () => {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const accountId = "11111111-1111-4111-8111-111111111111";
  const request = invocation("risk-auditor", "entity-core-agent:risk-auditor");
  request.task.taskId = "task-risk-replay-validation";
  request.task.traceId = "trace-risk-replay-validation";
  request.task.executionRunId = "run-risk-replay-validation";
  request.step.stepId = "audit";
  request.context.entityCoreCanonicalAccountId = accountId;

  const base = {
    checkpointId: "checkpoint-risk-replay-validation",
    agentId: "risk-auditor",
    taskId: request.task.taskId,
    traceId: request.task.traceId,
    executionRunId: request.task.executionRunId,
    accountId,
    stepId: request.step.stepId,
    phase: "completed",
    attempt: 1,
    recordedAt: "2026-12-29T09:00:00.000Z",
    state: {
      attempt: 1,
      executorId: "entity-core-agent:risk-auditor",
      output: {
        summary: "Valid saved result.",
        evidenceRefs: ["evidence-01"],
        agentId: "risk-auditor",
      },
    },
  };

  const invalidCases = [
    {
      name: "wrong trace identity",
      record: { ...base, traceId: "foreign-trace" },
      error: /identity does not match/,
    },
    {
      name: "wrong account identity",
      record: { ...base, accountId: "22222222-2222-4222-8222-222222222222" },
      error: /identity does not match/,
    },
    {
      name: "wrong execution run",
      record: { ...base, executionRunId: "another-run" },
      error: /identity does not match/,
    },
    {
      name: "outer attempt differs from completed state",
      record: { ...base, attempt: 2 },
      error: /metadata is invalid/,
    },
    {
      name: "completed state attempt differs from outer record",
      record: { ...base, state: { ...base.state, attempt: 2 } },
      error: /metadata is invalid/,
    },
    {
      name: "wrong agent executor",
      record: { ...base, state: { ...base.state, executorId: "entity-core-agent:data-scout" } },
      error: /metadata is invalid/,
    },
    {
      name: "output owned by another agent",
      record: { ...base, state: { ...base.state, output: { ...base.state.output, agentId: "data-scout" } } },
      error: /belongs to another agent/,
    },
  ];

  for (const invalid of invalidCases) {
    let handlerCalls = 0;
    let checkpointWrites = 0;
    const { runtime } = makeRuntime({
      handlers: {
        "risk-auditor": async () => {
          handlerCalls += 1;
          return { summary: "Invalid checkpoints must not execute." };
        },
      },
      checkpoints: {
        load: async () => null,
        loadRecord: async () => invalid.record,
        save: async () => { checkpointWrites += 1; },
      },
    });

    await assert.rejects(
      runtime.getExecutors()["entity-core-agent:risk-auditor"](clone(request)),
      invalid.error,
      invalid.name,
    );
    assert.equal(handlerCalls, 0, invalid.name + " must not invoke the handler.");
    assert.equal(checkpointWrites, 0, invalid.name + " must not modify the persisted record.");
  }

  let legacyHandlerCalls = 0;
  const legacyRecord = {
    ...base,
    executionRunId: null,
  };
  const legacy = makeRuntime({
    handlers: {
      "risk-auditor": async () => {
        legacyHandlerCalls += 1;
        return { summary: "Legacy completed execution must not be replayed ambiguously." };
      },
    },
    checkpoints: {
      load: async () => null,
      loadRecord: async () => legacyRecord,
      save: async () => {},
    },
  });
  const legacyRequest = clone(request);
  legacyRequest.task.executionRunId = null;
  await assert.rejects(
    legacy.runtime.getExecutors()["entity-core-agent:risk-auditor"](legacyRequest),
    /explicit execution-run identity/,
  );
  assert.equal(legacyHandlerCalls, 0);
});
