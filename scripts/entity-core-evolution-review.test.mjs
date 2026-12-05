import test from "node:test";
import assert from "node:assert/strict";
import { runEntityCoreEvolutionReview } from "../src/entity-core-evolution-review.mjs";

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
      return { content: JSON.stringify(next) };
    },
  };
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
  const result = await runEntityCoreEvolutionReview({
    task,
    traceEvents,
    model,
    now: new Date("2026-12-05T06:02:00.000Z"),
  });
  assert.equal(seen.length, 3);
  assert.ok(seen.every((call) => call.options.system === "agent-os"));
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
  assert.ok(result.artifacts.some((item) => item.content.includes("Suggested re-research objective:")));
  assert.equal(result.followUpTasksCreated, 0);
  assert.equal(result.doctrineActivated, false);
  assert.equal(result.modelWeightsChanged, false);
  assert.ok(result.artifacts.length <= 4, "One review append must fit the existing workspace writer limit.");
  assert.ok(result.artifacts.every((item) => item.content.length <= 790));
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
  const result = await runEntityCoreEvolutionReview({ task, traceEvents, model });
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
  const result = await runEntityCoreEvolutionReview({ task, traceEvents, model });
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
  const result = await runEntityCoreEvolutionReview({ task, traceEvents, model });
  assert.equal(result.recommendations[0].status, "risk-review-needed");
  assert.equal(result.recommendations[0].riskReview.passed, false);
  assert.equal(result.doctrineActivated, false);
});

test("review refuses nonterminal tasks, mismatched traces and absent local model", async () => {
  const { task, traceEvents } = fixture();
  await assert.rejects(
    () => runEntityCoreEvolutionReview({ task: { ...task, status: "running" }, traceEvents, model: responseModel([]) }),
    /completed, failed or interrupted/,
  );
  await assert.rejects(
    () => runEntityCoreEvolutionReview({ task, traceEvents: traceEvents.map((item) => ({ ...item, traceId: "other-trace" })), model: responseModel([]) }),
    /no matching trace records/,
  );
  await assert.rejects(
    () => runEntityCoreEvolutionReview({ task, traceEvents }),
    /explicitly loaded local model/,
  );
});

test("Entity Core chat exposes review only as an explicit local-model action and does not enqueue a new task", async () => {
  const { readFile } = await import("node:fs/promises");
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /Review with Evolution Agent/);
  assert.match(chat, /runEntityCoreEvolutionReview\(\{ task, traceEvents, model \}\)/);
  assert.match(chat, /getBrowserModelKernelStatus\(\)\.loaded !== true/);
  assert.match(chat, /agentId: "evolution-agent"/);
  assert.match(chat, /stepId: "evolution-review"/);
  assert.match(chat, /recordEntityAgentWorkspaceArtifacts/);
  assert.doesNotMatch(chat.slice(chat.indexOf("const reviewTaskWithEvolution"), chat.indexOf("const onDrop")),
    /createUniversalEntityTask|enqueue_device_runner_task|createEntityTaskRecord/);
});
