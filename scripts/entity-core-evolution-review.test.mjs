import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildEntityCoreEvolutionResearchPrompt, formatEntityCoreEvolutionProposalArtifact, parseEntityCoreEvolutionProposalArtifact, runEntityCoreEvolutionReview } from "../src/entity-core-evolution-review.mjs";
import { createEntityCoreCapabilityDispatchPlan } from "../src/entity-core-capability-dispatch.mjs";
import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";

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
  },const candidate = {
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
  expectedEffect: "Reduce repeated research failures caused by unavailable sources.",
  successMetric: "Compare unsuccessful source attempts per query against a captured pre-change baseline.",
  riskNote: "A new source could add stale or misleading excerpts without independent corroboration.",
  testPlan: "Replay bounded query fixtures against unchanged and isolated candidate paths.",
  rollbackPlan: "Disable the candidate adapter and restore the prior registered source set.",
  resourceImpact: "Public HTTP only; bounded request and review overhead, no paid service.",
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
  assert.match(seen[2].messages[1].content, /successMetric/);
  assert.match(seen[2].messages[1].content, /rollbackPlan/);
  assert.match(seen[2].messages[1].content, /resourceImpact/);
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
  assert.equal(parsedProposal.proposalVersion, 2);
  assert.equal(parsedProposal.baselineStatus, "not-captured");
  assert.equal(parsedProposal.expectedEffect, candidate.expectedEffect.slice(0, 48));
  assert.equal(parsedProposal.successMetric, candidate.successMetric.slice(0, 48));
  assert.equal(parsedProposal.testPlan, candidate.testPlan.slice(0, 48));
  assert.equal(parsedProposal.rollbackPlan, candidate.rollbackPlan.slice(0, 48));
  const formattedProposal = formatEntityCoreEvolutionProposalArtifact(proposalArtifact.content);
  assert.match(formattedProposal, /Expected effect:/);
  assert.match(formattedProposal, /Success metric:/);
  assert.match(formattedProposal, /Test plan:/);
  assert.match(formattedProposal, /Rollback plan:/);
  assert.match(formattedProposal, /Resource impact:/);
  assert.match(formattedProposal, /Baseline status: not captured/);
  assert.match(formattedProposal, /Suggested re-research objective:/);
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


test("Evolution does not ask Risk Auditor to review a proposal that lacks measurable experiment controls", async () => {
  const { task, traceEvents } = fixture();
  const incomplete = { ...candidate };
  delete incomplete.expectedEffect;
  delete incomplete.successMetric;
  delete incomplete.riskNote;
  delete incomplete.testPlan;
  delete incomplete.rollbackPlan;
  delete incomplete.resourceImpact;
  const seen = [];
  const model = responseModel([
    { summary: "Task diagnosis.", diagnosticThemes: [] },
    { summary: "One incomplete improvement suggestion.", recommendations: [incomplete] },
  ], seen);
  const result = await runReview({ task, traceEvents, model });
  assert.equal(result.recommendationCount, 0);
  assert.equal(seen.length, 2, "Risk Auditor must not be asked to review an incomplete proposal.");
  assert.equal(result.followUpTasksCreated, 0);
  assert.equal(result.doctrineActivated, false);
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

function completedLinkedFixture() {
  const base = delegatedFixture();
  const task = {
    ...base.task,
    status: "completed",
    linkedMissionProgress: {
      missionStatus: "completed",
      totalTasks: 1,
      completedTasks: 1,
      failedTasks: 0,
      activeTasks: 0,
      latestSummary: "Data Scout completed the linked mission task and Risk Auditor verified its artifact.",
      updatedAt: "2026-12-05T06:05:00.000Z",
    },
  };
  const outputHash = "sha256:" + "a".repeat(64);
  const verificationId = "mission-verification-1";
  const artifactId = "mission-artifact-1";
  const runId = "mission-run-1";
  const mission = {
    ...base.linkedMissionSnapshot.mission,
    status: "running",
    scope: "finance_only",
  };
  const tasks = base.linkedMissionSnapshot.tasks.map((item) => ({
    ...item,
    status: "completed",
    verificationStatus: "passed",
    outputHash,
  }));
  const runs = [{
    runId,
    missionId: mission.missionId,
    taskId: tasks[0].taskId,
    agentId: "data-scout",
    status: "completed",
    summary: "Data Scout completed the linked mission task.",
    startedAt: "2026-12-05T06:02:00.000Z",
    finishedAt: tasks[0].completedAt,
  }];
  const artifacts = [{
    artifactId,
    missionId: mission.missionId,
    taskId: tasks[0].taskId,
    agentId: "data-scout",
    artifactType: "agent_result",
    summary: "The issuer disclosure research result.",
    contentHash: outputHash,
  }];
  const verifications = [{
    verificationId,
    missionId: mission.missionId,
    taskId: tasks[0].taskId,
    passed: true,
    reviewerAgentId: "risk-auditor",
    reason: "Risk Auditor independently verified the specialist artifact.",
  }];
  const terminalReceipt = {
    version: 1,
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: task.taskId },
    sourceMessageRef: { runtime: "entity-core", kind: "message", id: task.coordinationMessageId },
    targetMissionRef: { runtime: "browser-agent-os", kind: "mission", id: mission.missionId },
    outcome: "completed",
    targetTaskCount: 1,
    verifiedSpecialistTaskCount: 1,
    riskReviewTaskCount: 0,
    targetExecutionReceiptRefs: [{
      targetTaskRef: { runtime: "browser-agent-os", kind: "task", id: tasks[0].taskId },
      receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "mission-receipt-1" },
      runRef: { runtime: "browser-agent-os", kind: "run", id: runId },
      agentId: "data-scout",
      taskType: "finance_research",
      outcome: "completed",
      verificationStatus: "passed",
      reviewerAgentId: "risk-auditor",
      verificationRef: { runtime: "browser-agent-os", kind: "verification", id: verificationId },
      verificationAtUtc: "2026-12-05T06:05:00.000Z",
      resultHash: outputHash,
      resultArtifactId: artifactId,
    }],
    receiptId: "mission_execution_" + "b".repeat(32),
    resultHash: "",
    receiptCount: 1,
    openCriticalVetoCount: 0,
    recordedAtUtc: "2026-12-05T06:05:00.000Z",
  };
  const terminalMaterial = {
    version: 1,
    sourceTaskRef: terminalReceipt.sourceTaskRef,
    sourceMessageRef: terminalReceipt.sourceMessageRef,
    targetMissionRef: terminalReceipt.targetMissionRef,
    outcome: "completed",
    targetTaskCount: terminalReceipt.targetTaskCount,
    verifiedSpecialistTaskCount: terminalReceipt.verifiedSpecialistTaskCount,
    riskReviewTaskCount: terminalReceipt.riskReviewTaskCount,
    targetExecutionReceiptRefs: terminalReceipt.targetExecutionReceiptRefs,
  };
  const terminalDigest = createHash("sha256").update(JSON.stringify(terminalMaterial)).digest("hex");
  terminalReceipt.receiptId = "mission_execution_" + terminalDigest.slice(0, 32);
  terminalReceipt.resultHash = "sha256:" + terminalDigest;
  task.linkedMissionProgress.terminalReceipt = terminalReceipt;
  task.linkedMissionProgress.receiptSummary = {
    version: 1,
    targetRuntime: "browser-agent-os",
    sourceTaskId: task.taskId,
    coordinationMessageId: task.coordinationMessageId,
    missionId: mission.missionId,
    targetTaskIds: [tasks[0].taskId],
    targetTaskCount: 1,
    correlatedTaskCount: 1,
    taskCoverage: "complete",
    receiptCoverage: "complete",
    receiptCount: 1,
    receipts: [],
    riskVetoes: [],
    riskVetoCoverage: "complete",
    closeoutAssessment: {
      ready: true,
      outcome: "completed",
      openCriticalVetoCount: 0,
      targetTaskCount: 1,
      specialistTaskCount: 1,
      verifiedSpecialistTaskCount: 1,
      riskReviewTaskCount: 0,
    },
    projectedAt: "2026-12-05T06:05:00.000Z",
  };
  return {
    task,
    traceEvents: base.traceEvents,
    linkedMissionSnapshot: {
      ...base.linkedMissionSnapshot,
      mission,
      tasks,
      runs,
      artifacts,
      verifications,
      riskVetoes: [],
    },
  };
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

test("completed linked Entity Core tasks pass Evolution review only with a matching verified terminal mission receipt", async () => {
  const { task, traceEvents, linkedMissionSnapshot } = completedLinkedFixture();
  const seen = [];
  const model = responseModel([
    { summary: "Commander reconciled the completed Entity Core handoff and linked finance mission.", diagnosticThemes: ["The terminal receipt binds one completed specialist outcome."] },
    { summary: "The linked mission contains a Risk-verified Data Scout output.", recommendations: [{
      ...candidate,
      sourceReferences: [
        { type: "mission-task", id: "mission-task-1" },
        { type: "mission-artifact", id: "mission-artifact-1" },
        { type: "mission-verification", id: "mission-verification-1" },
      ],
    }] },
    { passed: true, explanation: "The proposal is grounded in the exact terminal receipt and verified mission records.", objections: [] },
  ], seen);

  const result = await runReview({
    task, traceEvents, linkedMissionSnapshot, model,
    now: new Date("2026-12-05T06:06:00.000Z"),
  });
  assert.equal(result.linkedMissionId, "mission-linked-1");
  assert.equal(result.recommendationCount, 1);
  assert.ok(seen.every((call) => call.options.system === "agent-os"));
  assert.equal(JSON.stringify(seen).includes(task.linkedMissionProgress.terminalReceipt.receiptId), true);
  assert.equal(result.followUpTasksCreated, 0);
  assert.equal(result.doctrineActivated, false);
  assert.equal(result.modelWeightsChanged, false);
});

test("completed linked mission review fails closed without the terminal receipt or exact Risk and artifact lineage", async () => {
  const base = completedLinkedFixture();
  const noReceipt = structuredClone(base.task);
  delete noReceipt.linkedMissionProgress.terminalReceipt;
  await assert.rejects(
    () => runReview({
      task: noReceipt, traceEvents: base.traceEvents,
      linkedMissionSnapshot: base.linkedMissionSnapshot, model: responseModel([]),
    }),
    /requires its persisted terminal mission receipt/,
  );

  const alteredReceipt = structuredClone(base.task);
  alteredReceipt.linkedMissionProgress.terminalReceipt.resultHash = "sha256:" + "d".repeat(64);
  await assert.rejects(
    () => runReview({
      task: alteredReceipt, traceEvents: base.traceEvents,
      linkedMissionSnapshot: base.linkedMissionSnapshot, model: responseModel([]),
    }),
    /hash does not match its canonical task, execution and Risk verification references/,
  );

  const wrongOutputHash = structuredClone(base.linkedMissionSnapshot);
  wrongOutputHash.tasks[0].outputHash = "sha256:" + "d".repeat(64);
  await assert.rejects(
    () => runReview({
      task: base.task, traceEvents: base.traceEvents,
      linkedMissionSnapshot: wrongOutputHash, model: responseModel([]),
    }),
    /does not match the target task identity or output hash/,
  );

  const missingArtifact = structuredClone(base.linkedMissionSnapshot);
  missingArtifact.artifacts = [];
  await assert.rejects(
    () => runReview({
      task: base.task, traceEvents: base.traceEvents,
      linkedMissionSnapshot: missingArtifact, model: responseModel([]),
    }),
    /does not match the exact persisted task artifact/,
  );

  const missingRisk = structuredClone(base.linkedMissionSnapshot);
  missingRisk.verifications = [];
  await assert.rejects(
    () => runReview({
      task: base.task, traceEvents: base.traceEvents,
      linkedMissionSnapshot: missingRisk, model: responseModel([]),
    }),
    /does not match the persisted Risk Auditor verification record/,
  );

  const unfinishedMission = structuredClone(base.linkedMissionSnapshot);
  unfinishedMission.mission.status = "blocked";
  await assert.rejects(
    () => runReview({
      task: base.task, traceEvents: base.traceEvents,
      linkedMissionSnapshot: unfinishedMission, model: responseModel([]),
    }),
    /does not point to a closeout-eligible finance-only mission/,
  );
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


test("Entity Core five-role Finance & News mission has a separate owner-triggered Evolution terminal review", async () => {
  const query = "Analyze AAPL stock, its issuer fundamentals and recent market data.";
  const plan = createEntityCoreCapabilityDispatchPlan({
    route: "finance-news-direct-research",
    capabilityId: "finance-news.direct-research",
    query,
  });
  const requiredMissionAgents = [
    "commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence",
  ];
  assert.deepEqual([...plan.selectedAgentIds].sort(), [...requiredMissionAgents].sort());
  assert.equal(plan.selectedAgentIds.includes("evolution-agent"), false,
    "Evolution is a separate terminal review, not a task-dispatch specialist.");
  assert.deepEqual(plan.steps.map((step) => step.stepId), [
    "collect-finance-evidence",
    "audit-finance-evidence",
    "analyze-finance-instrument",
    "audit-finance-quantitative-output",
    "synthesize-finance-report",
    "review-finance-report-ux",
    "audit-finance-report",
    "publish-finance-report",
  ]);

  for (const step of plan.steps) {
    const assignment = resolveBusinessCapabilityTaskAssignment({
      runtime: "entity-core",
      workUnitType: step.executorId,
      agentId: step.agentId,
    });
    assert.equal(assignment.allowed, true, step.executorId + " must have one exact BCL owner.");
    assert.equal(assignment.workUnitType, step.executorId);
    assert.equal(assignment.agentId, step.agentId);
    assert.equal(assignment.externalWriteAllowed, false);
  }
  const evolutionAssignment = resolveBusinessCapabilityTaskAssignment({
    runtime: "entity-core",
    workUnitType: "entity-core-evolution-review",
    agentId: "evolution-agent",
  });
  assert.equal(evolutionAssignment.allowed, true);
  assert.equal(evolutionAssignment.capabilityId, "organization.performance-improvement");
  assert.equal(evolutionAssignment.executionMode, "advisory");
  assert.equal(evolutionAssignment.approvalGate, "commander-human-review");
  assert.equal(evolutionAssignment.externalWriteAllowed, false);

  const taskId = "task-entity-core-finance-six-role";
  const traceId = "trace-entity-core-finance-six-role";
  const task = {
    taskId,
    traceId,
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    status: "completed",
    query,
    summary: "Commander published the source-linked Finance & News report after independent source, Quant and exact-report UX/Risk reviews.",
    evidenceMemoryIds: ["finance-evidence-source-1"],
    createdAt: "2026-12-11T10:00:00.000Z",
    completedAt: "2026-12-11T10:08:00.000Z",
    executionPlan: plan,
    capabilityCheckpoints: plan.steps.map((step, index) => ({
      stageId: step.stepId,
      stageIndex: index + 1,
      status: "completed",
      agentId: step.agentId,
      executorId: step.executorId,
      summary: step.expectedOutcome,
      evidenceMemoryIds: ["finance-evidence-source-1"],
      output: {
        analysis: "Synthetic acceptance checkpoint for " + step.stepId + ".",
      },
    })),
  };
  const traceEvents = [
    {
      eventId: "finance-mission-started",
      taskId,
      traceId,
      status: "running",
      eventType: "execution_event",
      orchestrationEventType: "task_started",
      occurredAt: task.createdAt,
      summary: "Commander started the Finance & News task.",
      evidenceMemoryIds: [],
    },
    ...plan.steps.map((step, index) => ({
      eventId: "finance-step-completed-" + (index + 1),
      taskId,
      traceId,
      status: "completed",
      eventType: "execution_event",
      orchestrationEventType: "step_completed",
      agentId: step.agentId,
      stepId: step.stepId,
      occurredAt: new Date(Date.parse(task.createdAt) + (index + 1) * 60_000).toISOString(),
      summary: step.agentId + " completed " + step.stepId + ".",
      evidenceMemoryIds: ["finance-evidence-source-1"],
    })),
    {
      eventId: "finance-mission-completed",
      taskId,
      traceId,
      status: "completed",
      eventType: "execution_event",
      orchestrationEventType: "task_completed",
      agentId: "commander",
      occurredAt: task.completedAt,
      summary: "Commander closed the report after every required dependency and verification passed.",
      evidenceMemoryIds: ["finance-evidence-source-1"],
    },
  ];

  const evolutionSourceStep = "review-finance-report-ux";
  const model = responseModel([
    {
      summary: "Commander confirms the Finance & News task reached its terminal state after each dependent specialist step.",
      diagnosticThemes: ["The report handoff retained separate source, calculation, UX and Risk checkpoints."],
    },
    {
      summary: "The completed task supports a bounded process observation; it does not establish a recurring failure pattern.",
      recommendations: [{
        title: "Retain exact report-to-review lineage",
        observation: "The completed plan records a distinct UX review and a dependent final Risk report audit.",
        recommendation: "Keep the Commander report hash, UX artifact and final Risk verification linked whenever the report is revised.",
        targetAgentId: "ux-intelligence",
        expectedEffect: "Reduce report revision errors.",
        successMetric: "Compare verified report revisions against the recorded baseline.",
        riskNote: "Extra review metadata could slow report closeout.",
        testPlan: "Replay the existing completed-report fixture and verify exact lineage.",
        rollbackPlan: "Restore the prior proposal format and keep report integrity gates unchanged.",
        resourceImpact: "Local text-only review; no external service or paid resource.",
        sourceReferences: [
          { type: "trace", id: "finance-step-completed-6" },
          { type: "checkpoint", id: evolutionSourceStep },
          { type: "trace", id: "finance-step-completed-7" },
        ],
      }],
    },
    {
      passed: true,
      explanation: "The suggestion is limited to preserving existing report, UX and Risk lineage and does not change authority.",
      objections: [],
    },
  ]);
  const result = await runReview({
    task,
    traceEvents,
    model,
    now: new Date("2026-12-11T10:10:00.000Z"),
  });

  assert.equal(result.taskId, taskId);
  assert.equal(result.traceId, traceId);
  assert.equal(result.linkedMissionId, null);
  assert.deepEqual(result.modelInvocations.map((item) => item.agentId), [
    "commander", "evolution-agent", "risk-auditor",
  ]);
  assert.ok(result.modelInvocations.every((item) => item.invocationId
    && /^sha256:[a-f0-9]{64}$/.test(item.outputHash)));
  const evolutionPrompt = model.seen[1].messages[1].content;
  for (const step of plan.steps) {
    assert.ok(evolutionPrompt.includes(step.stepId),
      "Evolution receives the same terminal task's " + step.stepId + " record.");
  }
  assert.ok(evolutionPrompt.includes(taskId));
  assert.ok(evolutionPrompt.includes(traceId));

  assert.equal(result.recommendationCount, 1);
  assert.equal(result.recommendations[0].status, "awaiting-human-approval");
  assert.equal(result.recommendations[0].riskReview.passed, true);
  assert.deepEqual(result.recommendations[0].sourceReferences, [
    { type: "trace", id: "finance-step-completed-6" },
    { type: "checkpoint", id: evolutionSourceStep },
    { type: "trace", id: "finance-step-completed-7" },
  ]);
  assert.equal(result.followUpTasksCreated, 0);
  assert.equal(result.doctrineActivated, false);
  assert.equal(result.modelWeightsChanged, false);
});


test("Evolution bounds large task evidence before every browser-model message", async () => {
  const { task } = fixture();
  task.capabilityCheckpoints = Array.from({ length: 24 }, (_, index) => ({
    stageId: "checkpoint-" + index,
    status: "completed",
    agentId: index % 2 ? "risk-auditor" : "data-scout",
    executorId: "fixture",
    summary: "Checkpoint summary ".repeat(18),
    evidenceMemoryIds: ["evidence-" + index],
    output: {
      analysis: "Detailed checkpoint analysis ".repeat(28),
      warning: "A bounded fixture warning ".repeat(12),
      sources: Array.from({ length: 4 }, (_, sourceIndex) => ({
        title: "Issuer filing source " + sourceIndex,
        url: "https://example.com/filing/" + index + "/" + sourceIndex,
        retrievedAt: "2026-12-05T06:00:30.000Z",
        publishedAt: null,
        snippet: "Captured source excerpt ".repeat(18),
        pageStatus: "retrieved",
      })),
    },
  }));
  const traceEvents = Array.from({ length: 40 }, (_, index) => ({
    eventId: "large-event-" + index,
    taskId: task.taskId,
    traceId: task.traceId,
    status: "completed",
    eventType: "execution_event",
    orchestrationEventType: "checkpoint_completed",
    occurredAt: new Date(Date.UTC(2026, 11, 5, 6, 0, index)).toISOString(),
    summary: "Long trace event summary ".repeat(16),
    evidenceMemoryIds: ["evidence-" + (index % 12)],
  }));
  const seen = [];
  const model = responseModel([
    { summary: "The bounded task snapshot shows the recorded execution and evidence limits.", diagnosticThemes: [] },
    { summary: "The review context retained representative task evidence within the local-model message budget.", recommendations: [] },
  ], seen);

  const result = await runReview({ task, traceEvents, model });
  assert.equal(result.modelInvocations.length, 2);
  assert.equal(seen.length, 2);
  for (const call of seen) {
    for (const message of call.messages) {
      assert.ok(message.content.length >= 1 && message.content.length <= 12_000,
        "Every Model Centre message must obey the 12,000-character input contract.");
    }
  }
  const userMessage = seen[0].messages.find((message) => message.role === "user");
  assert.ok(userMessage);
  const jsonStart = userMessage.content.indexOf("JSON only:\n");
  assert.ok(jsonStart >= 0);
  const boundedSnapshot = JSON.parse(userMessage.content.slice(jsonStart + "JSON only:\n".length));
  assert.ok(boundedSnapshot.reviewContextCoverage);
  assert.ok(boundedSnapshot.availableSourceReferences.some((reference) =>
    reference.type === "checkpoint" && reference.id === "checkpoint-23"),
  "The exact reference for a retained checkpoint must remain citable after compaction.");
  assert.ok(boundedSnapshot.reviewContextCoverage.sourceReferences.included > 0);
  assert.ok(boundedSnapshot.reviewContextCoverage.traceEvents.truncated);
  assert.ok(boundedSnapshot.reviewContextCoverage.capabilityCheckpoints.truncated);
});
