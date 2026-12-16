import test from "node:test";
import assert from "node:assert/strict";
import {
  ENTITY_CORE_AGENT_IDS,
  createUniversalEntityTask,
  createUniversalEntityOrchestrator,
} from "../src/entity-core-orchestrator.mjs";

function idFactory() {
  let value = 0;
  return (prefix) => prefix + "-" + (++value);
}
function clockFactory() {
  let value = Date.parse("2026-12-05T12:00:00.000Z");
  return () => new Date(value += 1000);
}
function financePlan() {
  return {
    version: 1,
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    approvalGate: "user-action",
    steps: [
      { stepId: "search-public-sources", instruction: "Search public sources.", expectedOutcome: "Timestamped source evidence." },
      { stepId: "calculate-scenarios", instruction: "Calculate supported scenarios.", expectedOutcome: "Reproducible scenario calculations." },
      { stepId: "verify-evidence", instruction: "Audit sources and assumptions.", expectedOutcome: "Risk review and evidence gaps." },
      { stepId: "synthesize-answer", instruction: "Synthesize the final answer.", expectedOutcome: "One evidence-linked report." },
    ],
  };
}

test("one universal task envelope preserves chat ownership, route and ordered step dependencies", () => {
  const task = createUniversalEntityTask({
    query: "Research a company and analyse its risks.",
    conversationId: "conversation-1",
    ownerId: "account-1",
    executionPlan: financePlan(),
  }, { now: clockFactory(), makeId: idFactory() });

  assert.equal(task.schemaVersion, 1);
  assert.equal(task.status, "planned");
  assert.equal(task.conversationId, "conversation-1");
  assert.equal(task.ownerId, "account-1");
  assert.deepEqual(task.selectedAgentIds, ["commander", "data-scout", "quant-strategist", "risk-auditor"]);
  assert.deepEqual(task.steps.map((step) => step.dependsOn), [[], ["search-public-sources"], ["calculate-scenarios"], ["verify-evidence"]]);
  assert.deepEqual(ENTITY_CORE_AGENT_IDS, [
    "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent",
  ]);
});

test("invalid requests, duplicate step IDs, unsupported gates and oversized plans are rejected", () => {
  assert.throws(() => createUniversalEntityTask({ query: "", executionPlan: financePlan() }), /User request/);
  assert.throws(() => createUniversalEntityTask({ query: "valid", executionPlan: { ...financePlan(), approvalGate: "automatic" } }), /approval gate/);
  const duplicate = financePlan();
  duplicate.steps[1].stepId = duplicate.steps[0].stepId;
  assert.throws(() => createUniversalEntityTask({ query: "valid", executionPlan: duplicate }), /duplicate step ID/);
  const tooMany = financePlan();
  tooMany.steps = Array.from({ length: 13 }, (_, index) => ({
    stepId: "step-" + index, instruction: "Do step.", expectedOutcome: "Step result.",
  }));
  assert.throws(() => createUniversalEntityTask({ query: "valid", executionPlan: tooMany }), /between one and twelve/);
});

test("simple tasks remain lightweight while multi-step requests select the relevant specialist roles", () => {
  const simple = createUniversalEntityTask({
    query: "Explain what a balance sheet is.",
    executionPlan: {
      version: 1, route: "conversation-assistance", capabilityId: "general.conversation-assistance",
      approvalGate: "local-model-opt-in",
      steps: [{ stepId: "understand-request", instruction: "Understand the question.", expectedOutcome: "A clear response objective." }],
    },
  }, { makeId: idFactory() });
  assert.deepEqual(simple.selectedAgentIds, ["commander"]);

  const complex = createUniversalEntityTask({ query: "Research and audit.", executionPlan: financePlan() }, { makeId: idFactory() });
  assert.ok(complex.selectedAgentIds.includes("data-scout"));
  assert.ok(complex.selectedAgentIds.includes("quant-strategist"));
  assert.ok(complex.selectedAgentIds.includes("risk-auditor"));
  assert.ok(complex.selectedAgentIds.includes("commander"));
});

test("planner is the one entry point and emits a durable task-planned event", () => {
  const observed = [];
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => financePlan(),
    now: clockFactory(),
    makeId: idFactory(),
    onEvent: (event) => observed.push(event),
  });
  const planned = orchestrator.plan({
    query: "Analyse the company.",
    conversationId: "chat-22",
    ownerId: "user-7",
  });
  assert.equal(planned.task.objective, "Analyse the company.");
  assert.equal(planned.task.conversationId, "chat-22");
  assert.equal(planned.task.ownerId, "user-7",
    "the authenticated account identity must be preserved on the Universal Agent task envelope");
  assert.equal(planned.events[0].type, "task_planned");
  assert.equal(observed.length, 1);
  assert.equal(observed[0].taskId, planned.task.taskId);
});

test("approval and model gates stop execution before invoking tools", async () => {
  let calls = 0;
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "finance-handoff", capabilityId: "finance-news.commander-handoff",
      approvalGate: "commander-human-review",
      steps: [{ stepId: "plan", instruction: "Prepare the mission.", expectedOutcome: "A reviewed mission plan." }],
    }),
    executors: { commander: async () => { calls += 1; return { ok: true }; } },
    makeId: idFactory(),
  });
  const planned = orchestrator.plan({ query: "Review this research request." });
  const result = await orchestrator.execute(planned.task);
  assert.equal(result.status, "waiting_for_approval");
  assert.equal(calls, 0);

  const modelOrchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "conversation", capabilityId: "general.conversation-assistance",
      approvalGate: "local-model-opt-in",
      steps: [{ stepId: "answer", instruction: "Answer.", expectedOutcome: "A response." }],
    }),
    executors: { commander: async () => { calls += 1; return { answer: "ok" }; } },
    makeId: idFactory(),
  });
  const modelTask = modelOrchestrator.plan({ query: "Explain this." });
  const waiting = await modelOrchestrator.execute(modelTask.task);
  assert.equal(waiting.status, "waiting_for_input");
  assert.equal(calls, 0);
});

test("registered agent executors run in dependency order and return outputs to the same task", async () => {
  const calls = [];
  const observed = [];
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => financePlan(),
    executors: {
      "data-scout": async ({ step }) => { calls.push(step.stepId); return { evidenceRefs: ["source-1"], summary: "Sources collected." }; },
      "quant-strategist": async ({ priorOutputs, step }) => { calls.push(step.stepId); assert.equal(priorOutputs.length, 1); return { calculation: 12 }; },
      "risk-auditor": async ({ priorOutputs, step }) => { calls.push(step.stepId); assert.equal(priorOutputs.length, 2); return { reviewed: true }; },
      commander: async ({ priorOutputs, task, step }) => { calls.push(step.stepId); assert.equal(task.conversationId, "conversation-8"); assert.equal(priorOutputs.length, 3); return { report: "Completed." }; },
    },
    authorize: async () => true,
    now: clockFactory(),
    makeId: idFactory(),
    onEvent: (event) => observed.push(event),
  });
  const planned = orchestrator.plan({ query: "Research this company.", conversationId: "conversation-8" });
  const result = await orchestrator.execute(planned.task);
  assert.equal(result.status, "completed");
  assert.deepEqual(calls, ["search-public-sources", "calculate-scenarios", "verify-evidence", "synthesize-answer"]);
  assert.equal(result.task.result.outputs.length, 4);
  assert.equal(result.task.steps.every((step) => step.status === "completed"), true);
  assert.ok(observed.some((event) => event.type === "task_completed"));
  const sequences = observed.map((event) => event.sequence);
  assert.deepEqual(sequences, [...sequences].sort((a, b) => a - b));
});

test("missing executors fail closed and are never reported as completed", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => financePlan(),
    executors: { "data-scout": async () => ({ evidenceRefs: [] }) },
    authorize: () => true,
    makeId: idFactory(),
  });
  const planned = orchestrator.plan({ query: "Research the issuer." });
  const result = await orchestrator.execute(planned.task);
  assert.equal(result.status, "blocked");
  assert.equal(result.task.steps[0].status, "completed");
  assert.equal(result.task.steps[1].status, "blocked");
  assert.match(result.task.error, /No executor is registered/);
  assert.equal(result.task.result, null);
});

test("permission denial blocks the step before its executor is called", async () => {
  let called = false;
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "document-review", capabilityId: "general.local-document-analysis",
      approvalGate: "user-action",
      steps: [{ stepId: "extract", instruction: "Extract a document.", expectedOutcome: "Bounded text." }],
    }),
    executors: { "data-scout": async () => { called = true; return { content: "unexpected" }; } },
    authorize: () => false,
    makeId: idFactory(),
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Review the uploaded file." }).task);
  assert.equal(result.status, "blocked");
  assert.equal(result.task.steps[0].status, "blocked");
  assert.equal(called, false);
});

test("executor failures are traced and prevent dependent steps from running", async () => {
  let secondCalled = false;
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "two-step", capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [
        { stepId: "collect", instruction: "Collect evidence.", expectedOutcome: "Evidence." , agentId: "data-scout" },
        { stepId: "review", instruction: "Verify evidence.", expectedOutcome: "Review.", agentId: "risk-auditor" },
      ],
    }),
    executors: {
      "data-scout": async () => { throw new Error("provider timeout"); },
      "risk-auditor": async () => { secondCalled = true; return { ok: true }; },
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Research." }).task);
  assert.equal(result.status, "failed");
  assert.equal(result.task.steps[0].status, "failed");
  assert.equal(secondCalled, false);
  assert.match(result.events.at(-1).summary, /step failed/i);
});

test("terminal tasks cannot be silently rerun", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "simple", capabilityId: "general.conversation-assistance",
      approvalGate: "user-action",
      steps: [{ stepId: "answer", instruction: "Answer.", expectedOutcome: "Response." }],
    }),
    executors: { commander: async () => ({ answer: "done" }) },
    authorize: () => true,
    makeId: idFactory(),
  });
  const completed = await orchestrator.execute(orchestrator.plan({ query: "Hello." }).task);
  assert.equal(completed.status, "completed");
  await assert.rejects(() => orchestrator.execute(completed.task), /terminal task/);
});

test("executor registry exposes only explicitly registered adapter IDs", () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => financePlan(),
    executors: { "data-scout": async () => ({}) },
  });
  assert.deepEqual(orchestrator.getExecutorIds(), ["data-scout"]);
});

test("executor execution is denied by default when no Core authorizer is connected", async () => {
  let called = false;
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "conversation", capabilityId: "general.conversation-assistance",
      approvalGate: "user-action",
      steps: [{ stepId: "respond", instruction: "Respond.", expectedOutcome: "Answer.", agentId: "commander" }],
    }),
    executors: { commander: async () => { called = true; return { answer: "unsafe" }; } },
    makeId: idFactory(),
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Explain this." }).task);
  assert.equal(result.status, "blocked");
  assert.equal(result.task.steps[0].status, "blocked");
  assert.equal(called, false);
  assert.match(result.task.error, /permission/);
});


test("blocked tasks resume prerequisites before their dependent steps", async () => {
  const calls = [];
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "research", capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [
        { stepId: "collect", instruction: "Collect sources.", expectedOutcome: "Source records.", agentId: "data-scout" },
        { stepId: "verify", instruction: "Verify collected evidence.", expectedOutcome: "Evidence review.", agentId: "risk-auditor" },
      ],
    }),
    authorize: () => true,
    makeId: idFactory(),
  });
  const planned = orchestrator.plan({ query: "Research a current topic." });
  const blocked = await orchestrator.execute(planned.task);
  assert.equal(blocked.status, "blocked");
  assert.match(blocked.task.error, /No executor is registered/);
  assert.equal(blocked.task.steps[0].status, "blocked");
  assert.equal(blocked.task.steps[1].status, "pending");
  orchestrator.registerExecutor("data-scout", async () => {
    calls.push("collect");
    return { evidenceRefs: ["source-7"], summary: "Collected." };
  });
  orchestrator.registerExecutor("risk-auditor", async ({ priorOutputs }) => {
    calls.push("verify");
    assert.equal(priorOutputs.length, 1);
    return { summary: "Evidence verified." };
  });
  const resumed = await orchestrator.resume(blocked.task);
  assert.equal(resumed.status, "completed");
  assert.deepEqual(calls, ["collect", "verify"]);
  assert.deepEqual(resumed.task.evidenceRefs, ["source-7"]);
  assert.ok(resumed.events.some((event) => event.type === "task_completed"));
});

test("approval-waiting tasks resume only after approval is explicitly provided", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "restricted-read", capabilityId: "general.github-readonly",
      approvalGate: "commander-human-review",
      steps: [{ stepId: "inspect", instruction: "Inspect selected read-only source.", expectedOutcome: "Bounded report.", agentId: "data-scout" }],
    }),
    executors: { "data-scout": async () => ({ report: "Read-only result." }) },
    authorize: () => true,
    makeId: idFactory(),
  });
  const waiting = await orchestrator.execute(orchestrator.plan({ query: "Review this selected resource." }).task);
  assert.equal(waiting.status, "waiting_for_approval");
  const result = await orchestrator.resume(waiting.task, { approvalGranted: true });
  assert.equal(result.status, "completed");
});

test("planned and waiting tasks can be cancelled with an auditable reason", async () => {
  const observed = [];
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => financePlan(),
    makeId: idFactory(),
    onEvent: (event) => observed.push(event),
  });
  const planned = orchestrator.plan({ query: "Research a market topic." });
  const result = orchestrator.cancel(planned.task, "The user stopped this request.");
  assert.equal(result.status, "cancelled");
  assert.match(result.task.error, /user stopped/i);
  assert.ok(result.task.steps.every((step) => step.status === "skipped"));
  assert.equal(result.events[0].type, "task_cancelled");
  assert.equal(observed.at(-1).taskId, planned.task.taskId);
  await assert.rejects(() => orchestrator.execute(result.task), /terminal task/);
});

test("orchestrator refuses duplicate execution claims and unsafe cancellation of an in-flight task", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "simple", capabilityId: "general.conversation-assistance",
      approvalGate: "user-action",
      steps: [{ stepId: "respond", instruction: "Respond.", expectedOutcome: "Answer.", agentId: "commander" }],
    }),
    executors: { commander: async () => ({ answer: "done" }) },
    authorize: () => true,
    makeId: idFactory(),
  });
  const planned = orchestrator.plan({ query: "Hello." });
  const running = { ...planned.task, status: "running" };
  await assert.rejects(() => orchestrator.execute(running), /cannot be claimed a second time/);
  assert.throws(() => orchestrator.cancel(running), /cancelActive\(\).*cooperative cancellation/);
});


test("a capability executor can return waiting-for-input without being marked as a completed task", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "general-conversation", capabilityId: "general.conversation-assistance",
      approvalGate: "user-action",
      steps: [{ stepId: "dispatch", instruction: "Dispatch the active capability.", expectedOutcome: "Explicit capability disposition.", agentId: "commander", executorId: "capability" }],
    }),
    executors: {
      capability: async () => ({
        taskDisposition: "waiting-for-input",
        summary: "The local model must be loaded first.",
      }),
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Explain a topic." }).task);
  assert.equal(result.status, "waiting_for_input");
  assert.equal(result.task.status, "waiting_for_input");
  assert.equal(result.task.steps[0].status, "blocked");
  assert.match(result.task.steps[0].error, /local model must be loaded/i);
  assert.equal(result.task.result, null);
  assert.ok(result.events.some((event) => event.type === "task_waiting"));
});

test("a capability executor can report a failure disposition without a false successful task result", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "connector-read", capabilityId: "general.github-readonly",
      approvalGate: "user-action",
      steps: [{ stepId: "dispatch", instruction: "Read the selected resource.", expectedOutcome: "Explicit capability disposition.", agentId: "commander", executorId: "capability" }],
    }),
    executors: {
      capability: async () => ({
        taskDisposition: "failed",
        summary: "The selected connector failed.",
        error: "HTTP 503",
      }),
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Inspect my selected resource." }).task);
  assert.equal(result.status, "failed");
  assert.equal(result.task.result, null);
  assert.equal(result.task.error, "HTTP 503");
  assert.ok(result.events.some((event) => event.type === "task_failed"));
});


test("waiting-for-input disposition keeps the capability step resumable after new input", async () => {
  let calls = 0;
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "local-model-chat", capabilityId: "general.conversation-assistance",
      approvalGate: "user-action",
      steps: [{ stepId: "respond", instruction: "Generate an answer.", expectedOutcome: "A response.", agentId: "commander", executorId: "capability" }],
    }),
    executors: {
      capability: async () => {
        calls += 1;
        return calls === 1
          ? { taskDisposition: "waiting-for-input", summary: "Load a local model first." }
          : { taskDisposition: "completed", summary: "Response generated.", answer: "Done." };
      },
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const planned = orchestrator.plan({ query: "Explain this concept." });
  const waiting = await orchestrator.execute(planned.task);
  assert.equal(waiting.status, "waiting_for_input");
  assert.equal(waiting.task.steps[0].status, "blocked");
  const resumed = await orchestrator.resume(waiting.task, { modelReady: true });
  assert.equal(resumed.status, "completed");
  assert.equal(calls, 2);
});

test("waiting-for-approval handoff cannot be silently completed by a generic resume", async () => {
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "commander-handoff", capabilityId: "finance-news.commander-handoff",
      approvalGate: "user-action",
      steps: [{ stepId: "send-handoff", instruction: "Send a review handoff.", expectedOutcome: "Commander inbox entry.", agentId: "commander", executorId: "handoff" }],
    }),
    executors: {
      handoff: async () => ({ taskDisposition: "waiting-for-approval", summary: "Waiting for Commander review." }),
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const waiting = await orchestrator.execute(orchestrator.plan({ query: "Please send this for review." }).task);
  assert.equal(waiting.status, "waiting_for_approval");
  assert.equal(waiting.task.steps[0].status, "completed");
  await assert.rejects(() => orchestrator.resume(waiting.task, { approvalGranted: true }), /approved continuation step/);
});


test("restarted orchestration attempts continue the prior task event sequence", async () => {
  const observed = [];
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1, route: "public-research", capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [{ stepId: "search", instruction: "Search.", expectedOutcome: "Sources.", agentId: "data-scout" }],
    }),
    executors: { "data-scout": async () => ({ result: "done" }) },
    authorize: () => true,
    makeId: idFactory(),
    onEvent: (event) => observed.push(event),
  });
  const planned = orchestrator.plan({
    query: "Research the source.",
    taskId: "same-task-after-recovery",
    traceId: "same-trace-after-recovery",
    initialEventSequence: 12,
  });
  assert.equal(planned.events[0].sequence, 13);
  const result = await orchestrator.execute(planned.task);
  assert.equal(result.events[0].sequence, 14);
  assert.ok(result.events.every((event, index) => index === 0 || event.sequence > result.events[index - 1].sequence));
  assert.equal(result.events.at(-1).sequence, 17);
});


test("explicit task dependencies preserve independent specialist lanes and shared downstream dependencies", async () => {
  const calls = [];
  const plan = {
    version: 1,
    route: "finance-multi-agent-review",
    capabilityId: "finance-news.direct-research",
    approvalGate: "user-action",
    steps: [
      { stepId: "collect", instruction: "Collect source evidence.", expectedOutcome: "Timestamped evidence.", agentId: "data-scout", dependsOn: [] },
      { stepId: "calculate", instruction: "Calculate scenarios.", expectedOutcome: "Reproducible calculations.", agentId: "quant-strategist", dependsOn: [] },
      { stepId: "review", instruction: "Audit both work products.", expectedOutcome: "Independent risk review.", agentId: "risk-auditor", dependsOn: ["collect", "calculate"] },
      { stepId: "synthesize", instruction: "Prepare the final answer.", expectedOutcome: "One verified report.", agentId: "commander", dependsOn: ["review"] },
    ],
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan,
    executors: {
      "data-scout": async ({ step }) => { calls.push(step.stepId); return { evidenceRefs: ["source-1"] }; },
      "quant-strategist": async ({ step }) => { calls.push(step.stepId); return { calculation: 42 }; },
      "risk-auditor": async ({ priorOutputs, step }) => {
        calls.push(step.stepId);
        assert.deepEqual(priorOutputs.map((item) => item.stepId), ["collect", "calculate"]);
        return { reviewed: true };
      },
      commander: async ({ priorOutputs, step }) => {
        calls.push(step.stepId);
        assert.deepEqual(priorOutputs.map((item) => item.stepId), ["collect", "calculate", "review"]);
        return { report: "Verified report." };
      },
    },
    authorize: () => true,
    makeId: idFactory(),
  });

  const planned = orchestrator.plan({ query: "Research, calculate and audit this finance topic." });
  assert.deepEqual(planned.task.steps.map((step) => step.dependsOn), [
    [], [], ["collect", "calculate"], ["review"],
  ]);
  const result = await orchestrator.execute(planned.task);
  assert.equal(result.status, "completed");
  assert.deepEqual(calls, ["collect", "calculate", "review", "synthesize"]);
  assert.equal(result.task.steps.every((step) => step.status === "completed"), true);
});

test("explicit dependency graphs reject unknown, duplicate, self and forward references", () => {
  const baseStep = (stepId, dependsOn = []) => ({
    stepId,
    instruction: "Execute this step.",
    expectedOutcome: "A structured result.",
    dependsOn,
  });
  const makePlan = (steps) => ({
    version: 1,
    route: "dependency-validation",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps,
  });
  const task = (steps) => createUniversalEntityTask({
    query: "Validate the task dependency graph.",
    executionPlan: makePlan(steps),
  }, { makeId: idFactory() });

  assert.throws(() => task([baseStep("first", ["missing"])]), /unknown dependency/);
  assert.throws(() => task([baseStep("first", ["first"])]), /cannot depend on itself/);
  assert.throws(() => task([baseStep("first"), baseStep("second", ["first", "first"])]), /duplicate dependency/);
  assert.throws(() => task([baseStep("first", ["second"]), baseStep("second")]), /must precede dependent step/);
});


test("independent dependency-ready specialist steps execute concurrently before their review barrier", async () => {
  const started = [];
  const finished = [];
  let releaseWave;
  const release = new Promise((resolve) => { releaseWave = resolve; });
  let resolveBothStarted;
  const bothStarted = new Promise((resolve) => { resolveBothStarted = resolve; });
  const plan = {
    version: 1,
    route: "parallel-specialist-review",
    capabilityId: "finance-news.direct-research",
    approvalGate: "user-action",
    steps: [
      { stepId: "research", instruction: "Collect source evidence.", expectedOutcome: "Verified source leads.", agentId: "data-scout", dependsOn: [] },
      { stepId: "quantify", instruction: "Calculate scenarios.", expectedOutcome: "Reproducible calculations.", agentId: "quant-strategist", dependsOn: [] },
      { stepId: "audit", instruction: "Audit both results.", expectedOutcome: "Independent verification.", agentId: "risk-auditor", dependsOn: ["research", "quantify"] },
      { stepId: "synthesize", instruction: "Prepare the final answer.", expectedOutcome: "One verified report.", agentId: "commander", dependsOn: ["audit"] },
    ],
  };
  const waitAtBarrier = async (stepId) => {
    started.push(stepId);
    if (started.length === 2) resolveBothStarted();
    await release;
    finished.push(stepId);
    return { summary: stepId + " complete." };
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan,
    maxConcurrentSteps: 2,
    executors: {
      "data-scout": async () => waitAtBarrier("research"),
      "quant-strategist": async () => waitAtBarrier("quantify"),
      "risk-auditor": async ({ priorOutputs }) => {
        assert.deepEqual(priorOutputs.map((item) => item.stepId), ["research", "quantify"]);
        return { summary: "Both outputs independently reviewed." };
      },
      commander: async ({ priorOutputs }) => {
        assert.deepEqual(priorOutputs.map((item) => item.stepId), ["research", "quantify", "audit"]);
        return { report: "Complete." };
      },
    },
    authorize: () => true,
    makeId: idFactory(),
  });

  const execution = orchestrator.execute(orchestrator.plan({ query: "Research, quantify and independently audit." }).task);
  let timeout;
  await Promise.race([
    bothStarted,
    new Promise((resolve) => { timeout = setTimeout(resolve, 500); }),
  ]);
  clearTimeout(timeout);
  const bothLanesStartedBeforeRelease = started.length === 2;
  releaseWave();
  const result = await execution;

  assert.equal(bothLanesStartedBeforeRelease, true, "both independent specialists must start before either finishes");
  assert.deepEqual(finished, ["research", "quantify"]);
  assert.equal(result.status, "completed");
  assert.equal(result.task.steps.every((step) => step.status === "completed"), true);
});

test("bounded concurrency rejects invalid worker limits", () => {
  assert.throws(() => createUniversalEntityOrchestrator({
    planner: () => financePlan(),
    maxConcurrentSteps: 5,
  }), /between one and four/);
});

test("concurrent duplicate execute calls share one in-flight task claim", async () => {
  let calls = 0;
  let releaseExecution;
  let signalStarted;
  const executionGate = new Promise((resolve) => { releaseExecution = resolve; });
  const started = new Promise((resolve) => { signalStarted = resolve; });
  const plan = {
    version: 1,
    route: "concurrent-duplicate",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [{
      stepId: "collect",
      instruction: "Collect the requested public evidence.",
      expectedOutcome: "One bounded evidence result.",
      agentId: "data-scout",
      dependsOn: [],
    }],
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan,
    executors: {
      "data-scout": async () => {
        calls += 1;
        signalStarted();
        await executionGate;
        return { summary: "Evidence collection completed once." };
      },
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const planned = orchestrator.plan({
    query: "Research the requested public evidence.",
    taskId: "task_concurrent_duplicate",
    traceId: "trace_concurrent_duplicate",
  });

  const firstExecution = orchestrator.execute(planned.task);
  const secondExecution = orchestrator.execute(planned.task);
  await started;
  assert.equal(calls, 1, "a second caller must join the in-flight claim rather than invoke the executor again");

  releaseExecution();
  const [first, second] = await Promise.all([firstExecution, secondExecution]);
  assert.equal(first.status, "completed");
  assert.deepEqual(second, first);
  assert.notEqual(second, first, "each caller receives an independent result snapshot");
  assert.notEqual(second.task, first.task, "callers cannot mutate the other caller's task result");
  assert.equal(calls, 1);
});

test("separate task identities can execute concurrently without sharing claims or results", async () => {
  const startedTasks = [];
  let releaseWave;
  let signalBothStarted;
  const executionGate = new Promise((resolve) => { releaseWave = resolve; });
  const bothStarted = new Promise((resolve) => { signalBothStarted = resolve; });
  const plan = {
    version: 1,
    route: "concurrent-independent-tasks",
    capabilityId: "general.public-web-research",
    approvalGate: "user-action",
    steps: [{
      stepId: "collect",
      instruction: "Collect evidence for this task.",
      expectedOutcome: "A task-local result.",
      agentId: "data-scout",
      dependsOn: [],
    }],
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan,
    executors: {
      "data-scout": async ({ task }) => {
        startedTasks.push(task.taskId);
        if (startedTasks.length === 2) signalBothStarted();
        await executionGate;
        return { summary: "Completed " + task.taskId };
      },
    },
    authorize: () => true,
    makeId: idFactory(),
  });
  const firstTask = orchestrator.plan({
    query: "Research task one.",
    taskId: "task_concurrent_one",
    traceId: "trace_concurrent_one",
  }).task;
  const secondTask = orchestrator.plan({
    query: "Research task two.",
    taskId: "task_concurrent_two",
    traceId: "trace_concurrent_two",
  }).task;

  const firstExecution = orchestrator.execute(firstTask);
  const secondExecution = orchestrator.execute(secondTask);
  await bothStarted;
  assert.deepEqual(new Set(startedTasks), new Set(["task_concurrent_one", "task_concurrent_two"]));

  releaseWave();
  const [first, second] = await Promise.all([firstExecution, secondExecution]);
  assert.equal(first.status, "completed");
  assert.equal(second.status, "completed");
  assert.equal(first.task.taskId, "task_concurrent_one");
  assert.equal(second.task.taskId, "task_concurrent_two");
  assert.notDeepEqual(first, second);
});

test("running task cancellation waits for the active step and prevents subsequent steps", async () => {
  let notifyStarted;
  let settleActiveStep;
  let observedSignal;
  let laterStepCalls = 0;
  const started = new Promise((resolve) => { notifyStarted = resolve; });
  const activeStep = new Promise((resolve) => { settleActiveStep = resolve; });
  const observed = [];
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => ({
      version: 1,
      route: "three-step-research",
      capabilityId: "general.public-web-research",
      approvalGate: "user-action",
      steps: [
        { stepId: "collect", instruction: "Collect sources.", expectedOutcome: "Source evidence.", agentId: "data-scout" },
        { stepId: "calculate", instruction: "Calculate results.", expectedOutcome: "Reproducible calculations.", agentId: "quant-strategist" },
        { stepId: "audit", instruction: "Audit the result.", expectedOutcome: "Independent review.", agentId: "risk-auditor" },
      ],
    }),
    executors: {
      "data-scout": async ({ signal }) => {
        observedSignal = signal;
        notifyStarted();
        await activeStep;
        return { summary: "The active source collection step settled.", evidenceRefs: ["source-1"] };
      },
      "quant-strategist": async () => { laterStepCalls += 1; return { calculation: 1 }; },
      "risk-auditor": async () => { laterStepCalls += 1; return { reviewed: true }; },
    },
    authorize: () => true,
    makeId: idFactory(),
    onEvent: (event) => observed.push(event),
  });
  const planned = orchestrator.plan({ query: "Research and independently review this topic." });
  const execution = orchestrator.execute(planned.task);
  await started;
  const cancellation = orchestrator.cancelActive(planned.task, "Owner requested cancellation.");
  assert.equal(observedSignal.aborted, true, "the active executor receives the owner's cancellation signal");
  settleActiveStep();
  const [executionResult, cancellationResult] = await Promise.all([execution, cancellation]);
  assert.equal(executionResult.status, "cancelled");
  assert.equal(cancellationResult.status, "cancelled");
  assert.equal(executionResult.task.error, "Owner requested cancellation.");
  assert.equal(executionResult.task.steps[0].status, "completed", "the already-running read-only step is allowed to settle");
  assert.equal(executionResult.task.steps[1].status, "skipped");
  assert.equal(executionResult.task.steps[2].status, "skipped");
  assert.equal(laterStepCalls, 0, "no subsequent employee step starts after cancellation");
  assert.ok(observed.some((event) => event.type === "step_completed" && event.stepId === "collect"));
  assert.ok(observed.some((event) => event.type === "task_cancelled"));
  assert.equal(executionResult.task.cancelledAt, executionResult.task.updatedAt);
});

test("execution budgets are persisted on the task and reject invalid limits", () => {
  const planned = createUniversalEntityTask({
    query: "Run a bounded research task.",
    executionPlan: {
      ...financePlan(),
      executionBudget: { maxActiveMs: 60_000, maxTotalStepAttempts: 8, maxConcurrentSteps: 2 },
    },
  }, { now: clockFactory(), makeId: idFactory() });
  assert.deepEqual(planned.executionBudget, {
    maxActiveMs: 60_000, maxTotalStepAttempts: 8, maxConcurrentSteps: 2,
    activeTimeMs: 0, totalStepAttempts: 0,
  });
  const invalidBudgets = [
    { maxActiveMs: 999, maxTotalStepAttempts: 4, maxConcurrentSteps: 2 },
    { maxActiveMs: 60_000, maxTotalStepAttempts: 3, maxConcurrentSteps: 2 },
    { maxActiveMs: 60_000, maxTotalStepAttempts: 49, maxConcurrentSteps: 2 },
    { maxActiveMs: 60_000, maxTotalStepAttempts: 4, maxConcurrentSteps: 5 },
    { maxActiveMs: 60_000, maxTotalStepAttempts: 4, maxConcurrentSteps: 2, allowUnlimited: true },
  ];
  for (const executionBudget of invalidBudgets) {
    assert.throws(() => createUniversalEntityTask({
      query: "Invalid budget", executionPlan: { ...financePlan(), executionBudget },
    }), /Execution budget/);
  }
});

test("per-task concurrency budgets narrow the runtime ceiling", async () => {
  let active = 0, maximumActive = 0;
  const plan = {
    version: 1, route: "bounded-parallel", capabilityId: "general.bounded-parallel",
    approvalGate: "user-action",
    executionBudget: { maxActiveMs: 60_000, maxTotalStepAttempts: 3, maxConcurrentSteps: 1 },
    steps: ["a", "b", "c"].map((stepId) => ({
      stepId, instruction: "Run independent test work.", expectedOutcome: "Completed output.", dependsOn: [],
    })),
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan, maxConcurrentSteps: 4, authorize: async () => true,
    executors: {
      commander: async ({ step }) => {
        active += 1; maximumActive = Math.max(maximumActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return { summary: step.stepId };
      },
    },
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Run bounded parallel work." }).task);
  assert.equal(result.status, "completed");
  assert.equal(maximumActive, 1);
  assert.equal(result.task.executionBudget.totalStepAttempts, 3);
  assert.ok(result.task.executionBudget.activeTimeMs >= 0);
});

test("total step-attempt budget is retained across a waiting disposition", async () => {
  let firstCalls = 0, secondCalls = 0;
  const plan = {
    version: 1, route: "bounded-retry", capabilityId: "general.bounded-retry",
    approvalGate: "user-action",
    executionBudget: { maxActiveMs: 60_000, maxTotalStepAttempts: 2, maxConcurrentSteps: 1 },
    steps: [
      { stepId: "first", instruction: "Collect input.", expectedOutcome: "Input resolved." },
      { stepId: "second", instruction: "Complete follow-up.", expectedOutcome: "Follow-up completed." },
    ],
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan, authorize: async () => true,
    executors: {
      commander: async ({ step }) => {
        if (step.stepId === "first") {
          firstCalls += 1;
          return firstCalls === 1
            ? { taskDisposition: "waiting-for-input", summary: "Need owner input." }
            : { summary: "Input resolved." };
        }
        secondCalls += 1;
        return { summary: "Done." };
      },
    },
  });
  const first = await orchestrator.execute(orchestrator.plan({ query: "Bound retries." }).task);
  assert.equal(first.status, "waiting_for_input");
  assert.equal(first.task.executionBudget.totalStepAttempts, 1);
  const resumed = await orchestrator.resume(first.task);
  assert.equal(firstCalls, 2);
  assert.equal(secondCalls, 0);
  assert.equal(resumed.status, "failed");
  assert.match(resumed.task.error, /attempt budget exhausted/);
  assert.equal(resumed.task.executionBudget.totalStepAttempts, 2);
});

test("active-time budget cooperatively aborts an executor and prevents dependent work", async () => {
  let secondCalls = 0;
  const plan = {
    version: 1, route: "bounded-time", capabilityId: "general.bounded-time",
    approvalGate: "user-action",
    executionBudget: { maxActiveMs: 1_000, maxTotalStepAttempts: 2, maxConcurrentSteps: 1 },
    steps: [
      { stepId: "slow", instruction: "Wait for cancellation.", expectedOutcome: "Aborted by budget." },
      { stepId: "dependent", instruction: "Run after slow.", expectedOutcome: "Not started." },
    ],
  };
  const orchestrator = createUniversalEntityOrchestrator({
    planner: () => plan, authorize: async () => true,
    executors: {
      commander: async ({ step, signal }) => {
        if (step.stepId === "dependent") { secondCalls += 1; return { summary: "Should not run." }; }
        await new Promise((resolve) => {
          if (signal?.aborted) return resolve();
          signal?.addEventListener("abort", resolve, { once: true });
        });
        return { summary: "Cooperatively aborted." };
      },
    },
  });
  const result = await orchestrator.execute(orchestrator.plan({ query: "Enforce a wall-clock budget." }).task);
  assert.equal(result.status, "failed");
  assert.match(result.task.error, /active-time budget exhausted/);
  assert.equal(secondCalls, 0);
  assert.equal(result.task.executionBudget.activeTimeMs, 1_000);
  assert.equal(result.task.steps[0].status, "failed");
  assert.equal(result.task.steps[0].output, null,
    "A result returned after the budget abort must not be committed as completed evidence.");
  assert.deepEqual(result.outputs, [],
    "A late executor result must not be published as a successful task output.");
  assert.equal(result.events.filter((event) => event.type === "task_failed").length, 1,
    "Budget exhaustion must persist exactly one terminal failure receipt.");
  assert.equal(result.task.steps[1].status, "skipped");
});
