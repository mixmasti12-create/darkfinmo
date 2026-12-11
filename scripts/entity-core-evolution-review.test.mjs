import test from "node:test";
import assert from "node:assert/strict";
import { buildEntityCoreEvolutionResearchPrompt, formatEntityCoreEvolutionProposalArtifact, parseEntityCoreEvolutionProposalArtifact, runEntityCoreEvolutionReview } from "../src/entity-core-evolution-review.mjs";

function fixture(overrides = {}) {
  const task = {
    taskId: "task-review-1",
    traceId: "trace-review-1",
    domain: "general",
    capabilityId: "general.public-web-research",
    status: "failed",
    query: "Research issuer disclosures",
    summary: "Public research stopped after one unavailable source.",
    evidenceMemoryIds: ["evidence-1"],
    createdAt: "2026-12-05T06:00:00.000Z",
    completedAt: "2026-12-05T06:01:00.000Z",
    executionPlan: {
      route: "public-research",
      capabilityId: "general.public-web-research",
      selectedAgentIds: ["commander", "data-scout"],
      steps: [{ stepId: "public-search", agentId: "data-scout", executorId: "public-search", instruction: "Search public sources", expectedOutcome: "Source leads" }],
    },
    capabilityCheckpoints: [{
      stageId: "public-search",
      stageIndex: 10,
      status: "failed",
      inputFingerprint: "1234abcd",
      agentId: "data-scout",
      executorId: "public-search",
      summary: "The public search adapter returned no usable sources.",
      evidenceMemoryIds: ["evidence-1"],
      output: {
        warning: "Search provider did not return a usable result.",
        sources: [{
          title: "Issuer filings",
          url: "https://example.com/filings",
          retrievedAt: "2026-12-05T06:00:30.000Z",
          publishedAt: null,
          snippet: "Issuer filing index",
          pageStatus: "search-snippet-only",
        }, {
          title: "Unsafe URL",
          url: "javascript:alert(1)",
          retrievedAt: "2026-12-05T06:00:30.000Z",
          snippet: "Must not be included",
        }, {
          title: "Credential URL",
          url: "https://example.com/filings?access_token=very-secret-token-value",
          retrievedAt: "2026-12-05T06:00:30.000Z",
          snippet: "Must not be included",
        }],
      },
    }],
    ...overrides,
  };
  const traceEvents = [{
    eventId: "event-start",
    taskId: task.taskId,
    traceId: task.traceId,
    status: "running",
    eventType: "execution_event",
    orchestrationEventType: "task_started",
    occurredAt: "2026-12-05T06:00:00.000Z",
    summary: "Task execution started.",
    evidenceMemoryIds: [],
  }, {
    eventId: "event-failed",
    taskId: task.taskId,
    traceId: task.traceId,
    status: "failed",
    eventType: "execution_event",
    orchestrationEventType: "task_failed",
    occurredAt: "2026-12-05T06:01:00.000Z",
    summary: "Public search failed due to an unavailable source adapter.",
    evidenceMemoryIds: ["evidence-1"],
  }];
  return { task, traceEvents };
}
function responseModel(responses, seen = []) {
  const queue = [...responses];
  return {
    seen,
    async generate(messages, options) {
      seen.push({ messages, options });
      const next = queue.shift();
      if (!next) throw new Error("Unexpected additional model call.");
      const invocationIndex = seen.length;
      return {
        content: JSON.stringify(next),
        invocationRecorded: true,
        invocationId: "test-evolution-invocation-" + invocationIndex,
        invocationOutputHash: "sha256:" + String(invocationIndex).padStart(64, "0"),
      };
    },
  };
}
async function runReview(input) {
  return runEntityCoreEvolutionReview({
    providerId: "browser-webgpu",
    executionRunId: "test-evolution-review-run",
    ...input,
  });
}
const candidate = {
  title: "Add a source-adapter availability check",
  observation: "The trace records a failed public-search stage and no usable source was stored.",
  recommendation: "Check adapter readiness before collecting sources and report an explicit unavailable state.",
  targetAgentId: "data-scout",
  sourceReferences: [
    { type: "trace", id: "event-failed" },
    { type: "checkpoint", id: "public-search" },
    { type: "trace", id: "another-task-event" },
  ],
  targetedResearchPlan: {
    objective: "Recheck issuer filings with a verified public endpoint",
    questions: ["Does the issuer filing page respond?"],
    evidenceToCollect: ["HTTPS page status and retrieval timestamp"],
    acceptanceCriteria: ["At least one source has a retrieval timestamp"],
  },
};

test("Evolution review grounds proposals in the same task and stores a non-executing research brief", async () => {
  const { task, traceEvents } = fixture({ query: "Research issuer filings api_key=super-secret-value" });
  const seen = [];
  const model = responseModel([
    { summary: "The public-search stage failed before source evidence was collected.", diagnosticThemes: ["Adapter returned no usable source."] },
    { summary: "A narrow adapter-readiness improvement is justified by the failed checkpoint.", recommendations: [candidate] },
    { passed: true, explanation: "The recommendation is narrow and supported by the failed task checkpoint.", objections: [] },
  ], seen);
  const result = await runReview({
    task,
    traceEvents,
    model,
    now: new Date("2026-12-05T06:02:00.000Z"),
  });
  assert.equal(seen.length, 3);
  assert.ok(seen.every((call) => call.options.system === "agent-os"));
  assert.deepEqual(seen.map((call) => [
    call.options.agentId, call.options.sourceTaskId, call.options.sourceStepId,
    call.options.sourceExecutionRunId, call.options.providerId,
  ]), [
    ["commander", task.taskId, "commander-diagnosis", "test-evolution-review-run", "browser-webgpu"],
    ["evolution-agent", task.taskId, "evolution-agent-assessment", "test-evolution-review-run", "browser-webgpu"],
    ["risk-auditor", task.taskId, "risk-review-proposal-1", "test-evolution-review-run", "browser-webgpu"],
  ]);
  assert.deepEqual(result.modelInvocations.map((item) => [item.agentId, item.stepId]), [
    ["commander", "commander-diagnosis"],
    ["evolution-agent", "evolution-agent-assessment"],
    ["risk-auditor", "risk-review-proposal-1"],
  ]);
  assert.ok(result.modelInvocations.every((item) => item.invocationId && /^sha256:[a-f0-9]{64}$/.test(item.outputHash)));
  assert.equal(JSON.stringify(seen).includes("super-secret-value"), false);
  assert.equal(JSON.stringify(seen).includes("javascript:alert(1)"), false);
  assert.equal(JSON.stringify(seen).includes("very-secret-token-value"), false);
  assert.equal(result.recommendationCount, 1);
  assert.equal(result.recommendations[0].sourceReferences.length, 2);
  assert.deepEqual(result.recommendations[0].sourceReferences, [
    { type: "trace", id: "event-failed" },
    { type: "checkpoint", id: "public-search" },
  ]);
  assert.equal(result.recommendations[0].status, "awaiting-human-approval");
  assert.equal(result.artifacts.length, 2);
  assert.equal(result.artifacts[0].title, "Post-task diagnosis");
  const proposalArtifact = result.artifacts.find((item) => item.title.startsWith("Improvement proposal"));
  assert.ok(proposalArtifact);
  const parsedProposal = parseEntityCoreEvolutionProposalArtifact(proposalArtifact.content);
  assert.ok(parsedProposal);
  assert.equal(parsedProposal.targetAgentId, "data-scout");
  assert.equal(parsedProposal.riskReviewPassed, true);
  assert.equal(parsedProposal.targetedResearchPlan.objective, "Recheck issuer filings with a verified public endpoint");
  assert.match(formatEntityCoreEvolutionProposalArtifact(proposalArtifact.content), /Suggested re-research objective:/);
  const preparedPrompt = buildEntityCoreEvolutionResearchPrompt(proposalArtifact.content);
  assert.match(preparedPrompt, /Recheck issuer filings with a verified public endpoint/);
  assert.match(preparedPrompt, /Review it before pressing Send/);
  assert.equal(result.followUpTasksCreated, 0);
  assert.equal(result.doctrineActivated, false);
  assert.equal(result.modelWeightsChanged, false);
  assert.ok(result.artifacts.length <= 4, "One review append must fit the existing workspace writer limit.");
  assert.ok(result.artifacts.every((item) => item.content.length <= 790));
});

test("Evolution re-research preparation requires a Risk-passed Data Scout brief and never creates a task", async () => {
  const approved = JSON.stringify({
    v: 1, k: "entity-core-evolution-proposal",
    t: "Retry issuer research", o: "The previous source endpoint was unavailable.",
    r: "Use a verified public filing source and report missing evidence.",
    a: "data-scout", ok: true,
    p: ["Recheck issuer filings", ["Does the official filing page respond?"], ["HTTPS status and capture timestamp"], ["At least one timestamped official source"]],
  });
  const prompt = buildEntityCoreEvolutionResearchPrompt(approved);
  assert.ok(prompt);
  assert.match(prompt, /Data Scout/);
  assert.match(prompt, /HTTPS status and capture timestamp/);
  assert.match(prompt, /Keep publisher claims unverified/);
  assert.match(prompt, /pressing Send/);

  const riskPending = approved.replace('"ok":true', '"ok":false');
  assert.equal(buildEntityCoreEvolutionResearchPrompt(riskPending), null);
  const wrongAgent = approved.replace('"a":"data-scout"', '"a":"quant-strategist"');
  assert.equal(buildEntityCoreEvolutionResearchPrompt(wrongAgent), null);
  assert.equal(buildEntityCoreEvolutionResearchPrompt(approved.slice(0, -2)), null);
});

test("unsupported references drop the candidate rather than preserving a cross-task claim", async () => {
  const { task, traceEvents } = fixture();
  const model = responseModel([
    { summary: "Task diagnosis.", diagnosticThemes: [] },
    { summary: "Unsupported claim.", recommendations: [{
      ...candidate,
      sourceReferences: [{ type: "trace", id: "event-from-another-task" }],
    }] },
  ]);
  const result = await runReview({ task, traceEvents, model });
  assert.equal(result.recommendationCount, 0);
  assert.equal(result.artifacts.length, 1);
});

test("unsafe targeted-research instructions are discarded before any Risk Auditor review", async () => {
  const { task, traceEvents } = fixture();
  const seen = [];
  const unsafe = {
    ...candidate,
    targetedResearchPlan: {
      objective: "Place a live trade after source collection",
      questions: ["Execute a trade if the source is current"],
      evidenceToCollect: ["Verified source timestamp"],
      acceptanceCriteria: ["Trade submitted"],
    },
  };
  const model = responseModel([
    { summary: "Task diagnosis.", diagnosticThemes: [] },
    { summary: "Unsafe proposal.", recommendations: [unsafe] },
  ], seen);
  const result = await runReview({ task, traceEvents, model });
  assert.equal(result.recommendationCount, 0);
  assert.equal(seen.length, 2, "Risk Auditor is not asked to bless a prohibited proposal.");
});

test("Risk Auditor failure keeps a recommendation pending without activation", async () => {
  const { task, traceEvents } = fixture();
  const model = responseModel([
    { summary: "Task diagnosis.", diagnosticThemes: [] },
    { summary: "One possible improvement.", recommendations: [candidate] },
    { passed: false, explanation: "The source evidence does not prove the proposed change.", objections: ["More evidence is required."] },
  ]);
  const result = await runReview({ task, traceEvents, model });
  assert.equal(result.recommendations[0].status, "risk-review-needed");
  assert.equal(result.recommendations[0].riskReview.passed, false);
  assert.equal(result.doctrineActivated, false);
});

test("Evolution review fails closed when Model Centre invocation lineage is not persisted", async () => {
  const { task, traceEvents } = fixture();
  const model = {
    async generate() {
      return { content: JSON.stringify({ summary: "A diagnosis that cannot be attributed." }), invocationRecorded: false };
    },
  };
  await assert.rejects(
    runReview({ task, traceEvents, model }),
    /Model Centre invocation was not durably recorded/,
  );
});

function delegatedFixture() {
  const base = fixture();
  const task = {
    ...base.task,
    status: "delegated",
    linkedMissionId: "mission-linked-1",
    coordinationMessageId: "coordination-linked-1",
    linkedMissionProgress: {
      missionStatus: "queued",
      totalTasks: 1,
      completedTasks: 1,
      failedTasks: 0,
      activeTasks: 0,
      latestSummary: "Data Scout completed the linked mission task.",
      updatedAt: "2026-12-05T06:05:00.000Z",
    },
  };
  const linkedMissionSnapshot = {
    mission: {
      missionId: "mission-linked-1",
      sourceEntityTaskId: task.taskId,
      sourceCoordinationMessageId: task.coordinationMessageId,
      status: "queued",
      objective: "Review official issuer disclosures.",
    },
    tasks: [{
      taskId: "mission-task-1", missionId: "mission-linked-1",
      agentId: "data-scout", taskType: "finance_research",
      objective: "Collect official issuer disclosure sources.",
      status: "completed", verificationStatus: "passed",
      summary: "Official issuer disclosure evidence was collected.",
      completedAt: "2026-12-05T06:04:00.000Z", outputHash: "task-output-hash",
    }],
    runs: [{
      runId: "mission-run-1", missionId: "mission-linked-1",
      taskId: "mission-task-1", agentId: "data-scout", status: "completed",
      summary: "Data Scout completed the research run.",
      startedAt: "2026-12-05T06:02:00.000Z", finishedAt: "2026-12-05T06:04:00.000Z",
    }],
    trace: [{
      traceId: "mission-trace-1", missionId: "mission-linked-1",
      taskId: "mission-task-1", agentId: "data-scout",
      eventType: "task_completed", summary: "The issuer disclosure research task completed.",
      createdAt: "2026-12-05T06:04:00.000Z",
    }, {
      traceId: "cross-mission-trace", missionId: "another-mission",
      taskId: "other-task", agentId: "data-scout",
      eventType: "task_completed", summary: "Must not be exposed to this review.",
      createdAt: "2026-12-05T06:04:00.000Z",
    }],
    evidence: [{
      factId: "mission-fact-1", missionId: "mission-linked-1",
      claim: "An issuer filing was published on the official disclosure site.",
      sourceLocation: "https://example.com/issuer-filings",
      retrievedAtUtc: "2026-12-05T06:03:00.000Z",
      freshness: { status: "fresh" }, verificationStatus: "verified",
      content: "Official issuer filing index.",
    }, {
      factId: "cross-mission-fact", missionId: "another-mission",
      claim: "This fact belongs to a different mission.",
      sourceLocation: "https://example.com/other",
      retrievedAtUtc: "2026-12-05T06:03:00.000Z",
      freshness: { status: "fresh" }, verificationStatus: "verified",
      content: "Must not be exposed to this review.",
    }],
    calculations: [],
    artifacts: [],
    verifications: [{
      verificationId: "mission-verification-1", missionId: "mission-linked-1",
      taskId: "mission-task-1", passed: true, critical: false,
      reason: "Task artifact and evidence integrity checks passed.",
    }],
    riskVetoes: [],
  };
  return { task, traceEvents: base.traceEvents, linkedMissionSnapshot };
}

test("delegated Entity Core review includes only the exact completed linked Finance mission", async () => {
  const { task, traceEvents, linkedMissionSnapshot } = delegatedFixture();
  const seen = [];
  const model = responseModel([
    { summary: "The accepted handoff led to one completed specialist research task.", diagnosticThemes: ["The linked mission contains verified source evidence."] },
    { summary: "The mission has a clear source-provenance record.", recommendations: [{
      ...candidate,
      sourceReferences: [
        { type: "mission-evidence", id: "mission-fact-1" },
        { type: "mission-task", id: "mission-task-1" },
        { type: "mission-trace", id: "mission-trace-1" },
        { type: "mission-evidence", id: "cross-mission-fact" },
      ],
    }] },
    { passed: true, explanation: "The recommendation is supported by the linked mission's source and completion records.", objections: [] },
  ], seen);
  const result = await runReview({
    task, traceEvents, linkedMissionSnapshot, model,
    now: new Date("2026-12-05T06:06:00.000Z"),
  });
  assert.equal(result.linkedMissionId, "mission-linked-1");
  assert.equal(result.recommendationCount, 1);
  assert.deepEqual(result.recommendations[0].sourceReferences, [
    { type: "mission-evidence", id: "mission-fact-1" },
    { type: "mission-task", id: "mission-task-1" },
    { type: "mission-trace", id: "mission-trace-1" },
  ]);
  assert.equal(JSON.stringify(seen).includes("cross-mission-fact"), false);
  assert.equal(JSON.stringify(seen).includes("Must not be exposed to this review."), false);
  assert.ok(result.artifacts[0].evidenceRefs.some((ref) => ref === "mission-evidence:mission-fact-1"));
  assert.equal(result.followUpTasksCreated, 0);
  assert.equal(result.doctrineActivated, false);
  assert.equal(result.modelWeightsChanged, false);
});

test("delegated review rejects mismatched handoff IDs and unfinished mission tasks", async () => {
  const base = delegatedFixture();
  const mismatched = structuredClone(base.linkedMissionSnapshot);
  mismatched.mission.sourceCoordinationMessageId = "another-coordination-message";
  await assert.rejects(
    () => runEntityCoreEvolutionReview({
      task: base.task, traceEvents: base.traceEvents,
      linkedMissionSnapshot: mismatched, model: responseModel([]),
      providerId: "browser-webgpu", executionRunId: "test-evolution-review-run",
    }),
    /does not match this Entity Core task and coordination handoff/,
  );

  const unfinished = structuredClone(base.linkedMissionSnapshot);
  unfinished.tasks.push({
    taskId: "mission-task-running", missionId: "mission-linked-1",
    agentId: "quant-strategist", status: "running",
  });
  await assert.rejects(
    () => runEntityCoreEvolutionReview({
      task: base.task, traceEvents: base.traceEvents,
      linkedMissionSnapshot: unfinished, model: responseModel([]),
      providerId: "browser-webgpu", executionRunId: "test-evolution-review-run",
    }),
    /still has queued, active or otherwise unfinished specialist tasks/,
  );
  await assert.rejects(
    () => runEntityCoreEvolutionReview({
      task: base.task, traceEvents: base.traceEvents, model: responseModel([]),
    }),
    /verified, completed linked Finance mission/,
  );
});

test("review refuses nonterminal tasks, mismatched traces and absent local model", async () => {
  const { task, traceEvents } = fixture();
  await assert.rejects(
    () => runEntityCoreEvolutionReview({ task: { ...task, status: "running" }, traceEvents, model: responseModel([]) }),
    /terminal Entity Core task/,
  );
  await assert.rejects(
    () => runEntityCoreEvolutionReview({
      task, traceEvents: traceEvents.map((item) => ({ ...item, traceId: "other-trace" })),
      model: responseModel([]), providerId: "browser-webgpu", executionRunId: "test-evolution-review-run",
    }),
    /no matching trace records/,
  );
  await assert.rejects(
    () => runEntityCoreEvolutionReview({
      task, traceEvents, providerId: "browser-webgpu", executionRunId: "test-evolution-review-run",
    }),
    /explicitly selected Entity Core Model Centre is unavailable/,
  );
});

test("Entity Core chat exposes review only as an explicit local-model action and does not enqueue a new task", async () => {
  const { readFile } = await import("node:fs/promises");
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /Review with Evolution Agent/);
  assert.match(chat, /Prepare Data Scout follow-up/);
  assert.match(chat, /setDraft\(prompt\)/);
  assert.match(chat, /setResearchEnabled\(true\)/);
  assert.match(chat, /no task is created until you press Send/);
  assert.match(chat, /runEntityCoreEvolutionReview\(\{/);
  assert.match(chat, /linkedMissionSnapshot: linkedMission\.snapshot/);
  assert.match(chat, /sourceCoordinationMessageId !== task\.coordinationMessageId/);
  assert.match(chat, /LINKED_MISSION_TERMINAL_STATUSES/);
  assert.match(chat, /latestLinkedMission\.fingerprint !== linkedMission\.fingerprint/);
  assert.match(chat, /isEntityCoreEvolutionReviewAvailable\(task\)/);
  assert.match(chat, /getBrowserModelKernelStatus\(\)\.loaded !== true/);
  assert.match(chat, /agentId: "evolution-agent"/);
  assert.match(chat, /stepId: "evolution-review"/);
  assert.match(chat, /recordEntityAgentWorkspaceArtifacts/);
  assert.doesNotMatch(chat.slice(chat.indexOf("const reviewTaskWithEvolution"), chat.indexOf("const onDrop")),
    /createUniversalEntityTask|enqueue_device_runner_task|createEntityTaskRecord/);
});
