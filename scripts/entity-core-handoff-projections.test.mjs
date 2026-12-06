import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createEntityCoreHandoffProjection } from "../src/entity-core-handoff-projections.mjs";
import {
  validateModelInvocationEnvelope,
  validateExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const at = "2026-12-06T13:00:00.000Z";
const hash = (value) => "sha256:" + createHash("sha256").update(value).digest("hex");

function task(overrides = {}) {
  return {
    taskId: "entity-task-01",
    traceId: "trace-01",
    query: "PRIVATE USER REQUEST: investigate listed company results.",
    domain: "finance-news",
    capabilityId: "finance-news.direct-research",
    status: "completed",
    summary: "PRIVATE TASK SUMMARY MUST NOT LEAK",
    evidenceMemoryIds: ["memory-01"],
    executionPlan: {
      version: 1,
      route: "finance-news",
      capabilityId: "finance-news.direct-research",
      approvalGate: "commander-human-review",
      createdAt: at,
      selectedAgentIds: ["data-scout", "risk-auditor"],
      steps: [{ stepId: "source-review", agentId: "data-scout" }],
    },
    capabilityCheckpoints: [
      {
        stageId: "evidence-ledger", stageIndex: 3, status: "completed",
        inputFingerprint: hash("private task"), agentId: "data-scout",
        executorId: "entity-evidence-ledger", summary: "Stored source links",
        evidenceMemoryIds: ["memory-01"], attempt: 1, recordedAt: at,
      },
      {
        stageId: "risk-review", stageIndex: 4, status: "completed",
        inputFingerprint: hash("private task"), agentId: "risk-auditor",
        executorId: "entity-evidence-ledger", summary: "Checked provenance",
        evidenceMemoryIds: ["memory-01"], attempt: 1, recordedAt: at,
      },
    ],
    canonicalTaskVersion: 4,
    createdAt: "2026-12-06T12:00:00.000Z",
    updatedAt: at,
    completedAt: at,
    ...overrides,
  };
}

function memory(overrides = {}) {
  return {
    id: "memory-01",
    kind: "research",
    title: "PRIVATE SOURCE TITLE MUST NOT LEAK",
    content: [
      "PRIVATE SOURCE EXCERPT MUST NOT LEAK",
      "Search publication: 2026-12-04T10:00:00.000Z",
      "Search retrieved: 2026-12-05T11:00:00.000Z",
      "Page retrieval status: search-snippet-only",
    ].join("\n"),
    source: "www.example.com",
    sourceUrl: "https://www.example.com/filing",
    confidence: 0.5,
    verification: "unverified-source",
    recordedAt: at,
    ...overrides,
  };
}

function state(overrides = {}) {
  return {
    schemaVersion: 1,
    entityId: "darkfinmo-autonomous-entity",
    status: "paused",
    cycleCount: 0,
    goals: [],
    memories: [memory()],
    tasks: [task()],
    taskTrace: [],
    // These stores must never be read or serialized into handoff payloads.
    agentMemories: {
      "data-scout": [{ id: "private-agent-memory", content: "PRIVATE AGENT MEMORY MUST NOT LEAK" }],
    },
    agentWorkspaces: [{
      agentId: "data-scout",
      entries: [{ content: "PRIVATE WORKSPACE MUST NOT LEAK" }],
    }],
    modelUsage: {
      goalCalls: 8,
      successfulCalls: 7,
      failedCalls: 1,
      promptTokens: 400,
      generatedTokens: 200,
      inferenceTimeMs: 9000,
      usageReports: 8,
      modelAssistedCycles: 7,
      deterministicFallbackCycles: 1,
      lastCallAt: at,
      lastModelName: "private-model-usage-summary",
    },
    lastCycleAt: null,
    lastResearchAt: null,
    lastAuditFingerprint: null,
    lastModelCheckAt: null,
    lastReflectionAt: null,
    lastDecision: "not-started",
    reasoningMode: "local-model",
    selectedModel: "private-model",
    lastError: null,
    ...overrides,
  };
}

test("Entity Core task projection identifies the human requester and keeps task content private", async () => {
  const source = state();
  const adapter = createEntityCoreHandoffProjection({
    loadState: async () => source,
    now: () => new Date(at),
  });
  const result = await adapter.project();

  assert.equal(result.sourceRuntime, "entity-core");
  assert.equal(result.sourceScope, "browser-local");
  assert.equal(result.readOnly, true);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].taskRef.id, "entity-task-01");
  assert.equal(result.tasks[0].requesterKind, "user");
  assert.equal(Object.hasOwn(result.tasks[0], "requesterAgentId"), false);
  assert.deepEqual(result.tasks[0].assignedAgentIds, ["data-scout", "risk-auditor"]);
  assert.equal(result.tasks[0].capabilityId, "finance-news.direct-research");
  assert.equal(result.tasks[0].status, "completed");
  assert.equal(result.tasks[0].handoffState, "review_requested");
  assert.equal(result.tasks[0].approvalGate, "commander-human-review");
  assert.equal(result.tasks[0].approvalState, "unknown");
  assert.equal(result.tasks[0].inputHash, hash(JSON.stringify({ query: task().query })));
  const serialized = JSON.stringify(result);
  for (const privateValue of [
    "PRIVATE USER REQUEST",
    "PRIVATE TASK SUMMARY",
    "PRIVATE SOURCE TITLE",
    "PRIVATE SOURCE EXCERPT",
    "PRIVATE AGENT MEMORY",
    "PRIVATE WORKSPACE",
    "private-model-usage-summary",
    "private-model",
  ]) {
    assert.equal(serialized.includes(privateValue), false, privateValue + " must not be projected");
  }
});

test("Entity Core maps waiting task status and reports unknown approval state without inventing a grant", async () => {
  const waiting = task({
    status: "waiting-for-approval",
    executionPlan: {
      version: 1,
      route: "finance-news",
      capabilityId: "finance-news.direct-research",
      approvalGate: "local-model-opt-in",
      createdAt: at,
      selectedAgentIds: ["commander"],
      steps: [],
    },
  });
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({ tasks: [waiting] }),
    now: () => at,
  }).project();
  assert.equal(result.tasks[0].status, "waiting_for_approval");
  assert.equal(result.tasks[0].handoffState, "waiting");
  assert.equal(result.tasks[0].approvalGate, "model-opt-in");
  assert.equal(result.tasks[0].approvalState, "pending");
});

test("Entity Core evidence projection uses task/checkpoint linkage and exports hashes only", async () => {
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state(),
    now: () => at,
  }).project();
  assert.equal(result.evidence.length, 1);
  const evidence = result.evidence[0];
  assert.deepEqual(evidence.evidenceRef, { runtime: "entity-core", kind: "evidence", id: "memory-01" });
  assert.deepEqual(evidence.taskRef, { runtime: "entity-core", kind: "task", id: "entity-task-01" });
  assert.equal(evidence.ownerAgentId, "data-scout");
  assert.deepEqual(evidence.sourceRef, { kind: "public_url", value: "https://www.example.com/filing" });
  assert.equal(evidence.retrievedAtUtc, "2026-12-05T11:00:00.000Z");
  assert.equal(evidence.publishedAtUtc, "2026-12-04T10:00:00.000Z");
  assert.equal(evidence.contentHash, await (async () => {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(memory().content));
    return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  })());
  assert.equal(evidence.freshness, "unknown");
  assert.equal(evidence.verificationState, "unverified");
  assert.equal(JSON.stringify(evidence).includes("PRIVATE SOURCE EXCERPT"), false);
});

test("Entity Core replaces signed or credential-bearing source URLs with opaque references", async () => {
  const unsafe = memory({
    sourceUrl: "https://example.com/filing?api_key=private-secret&view=latest",
  });
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({ memories: [unsafe] }),
    now: () => at,
  }).project();
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].sourceRef.kind, "internal_record");
  assert.equal(JSON.stringify(result.evidence[0]).includes("private-secret"), false);
  assert.equal(JSON.stringify(result.evidence[0]).includes("api_key"), false);
});

test("Entity Core skips evidence whose retrieval time or source owner cannot be established", async () => {
  const noTimestamp = memory({ content: "A source excerpt with no retrieval metadata." });
  const noOwner = task({ capabilityCheckpoints: [] });
  const noOwnerState = state({ tasks: [noOwner], memories: [memory()] });
  const noTimestampState = state({ memories: [noTimestamp] });

  const first = await createEntityCoreHandoffProjection({
    loadState: async () => noTimestampState,
    now: () => at,
  }).project();
  assert.equal(first.evidence.length, 0);
  assert.equal(first.skipped.evidence[0].reasonCode, "missing_retrieval_timestamp");

  const second = await createEntityCoreHandoffProjection({
    loadState: async () => noOwnerState,
    now: () => at,
  }).project();
  assert.equal(second.evidence.length, 0);
  assert.equal(second.skipped.evidence[0].reasonCode, "ambiguous_evidence_owner");

  const riskOnlyTask = task({
    capabilityCheckpoints: [{
      stageId: "risk-review", stageIndex: 4, status: "completed",
      inputFingerprint: hash("private task"), agentId: "risk-auditor",
      executorId: "entity-evidence-ledger", summary: "Checked provenance",
      evidenceMemoryIds: ["memory-01"], attempt: 1, recordedAt: at,
    }],
  });
  const third = await createEntityCoreHandoffProjection({
    loadState: async () => state({ tasks: [riskOnlyTask], memories: [memory()] }),
    now: () => at,
  }).project();
  assert.equal(third.evidence.length, 0, "Risk Auditor review is not evidence-source ownership");
  assert.equal(third.skipped.evidence[0].reasonCode, "ambiguous_evidence_owner");
});

test("Entity Core skips a deduplicated memory linked to multiple tasks rather than choosing one task", async () => {
  const secondTask = task({
    taskId: "entity-task-02",
    query: "Second task",
    evidenceMemoryIds: ["memory-01"],
  });
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({ tasks: [task(), secondTask] }),
    now: () => at,
  }).project();
  assert.equal(result.evidence.length, 0);
  assert.equal(result.skipped.evidence[0].reasonCode, "ambiguous_task_linkage");
});

function modelInvocation(overrides = {}) {
  return {
    invocationId: "entity-infer-01",
    agentId: "commander",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "qwen3.5-0.5b",
    executionLocation: "browser",
    taskId: "entity-task-01",
    stepId: "model-synthesis",
    promptTemplateId: "entity-core.chat-response.v1",
    promptHash: hash("PRIVATE MODEL PROMPT MUST NOT LEAK"),
    inputContractId: "entity-core.chat-response.input.v1",
    outputContractId: "entity-core.chat-response.output.v1",
    status: "succeeded",
    outputHash: hash("PRIVATE MODEL RESPONSE MUST NOT LEAK"),
    durationMs: 123,
    usage: { promptTokens: 42, generatedTokens: 18 },
    safetyDisposition: "not_evaluated",
    recordedAt: at,
    privatePrompt: "PRIVATE MODEL PROMPT MUST NOT LEAK",
    privateResponse: "PRIVATE MODEL RESPONSE MUST NOT LEAK",
    ...overrides,
  };
}

test("Entity Core projects durable browser-local model invocation metadata without prompt or response content", async () => {
  const invocation = modelInvocation();
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state(),
    listModelInvocations: async ({ limit }) => {
      assert.equal(limit, 200);
      return [invocation];
    },
    now: () => at,
  }).project();
  assert.equal(result.modelInvocations.length, 1);
  const projected = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(projected), true);
  assert.equal(projected.sourceRuntime, "entity-core");
  assert.equal(projected.providerRuntime, "entity-core");
  assert.deepEqual(projected.invocationRef, {
    runtime: "entity-core", kind: "model-invocation", id: "entity-infer-01",
  });
  assert.deepEqual(projected.taskRef, {
    runtime: "entity-core", kind: "task", id: "entity-task-01",
  });
  assert.deepEqual(projected.stepRef, {
    runtime: "entity-core", kind: "step", id: "model-synthesis",
  });
  assert.equal(projected.agentId, "commander");
  assert.equal(projected.providerId, "browser-webgpu");
  assert.equal(projected.providerKind, "browser_webllm");
  assert.equal(projected.modelId, "qwen3.5-0.5b");
  assert.equal(projected.promptHash, invocation.promptHash);
  assert.equal(projected.outputHash, invocation.outputHash);
  assert.equal(projected.inputContractId, "entity-core.chat-response.input.v1");
  assert.equal(projected.outputContractId, "entity-core.chat-response.output.v1");
  assert.equal(projected.durationMs, 123);
  assert.deepEqual(projected.usage, { promptTokens: 42, generatedTokens: 18 });
  assert.equal(projected.safetyDisposition, "not_evaluated");
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("PRIVATE MODEL PROMPT MUST NOT LEAK"), false);
  assert.equal(serialized.includes("PRIVATE MODEL RESPONSE MUST NOT LEAK"), false);
  assert.equal(serialized.includes("privatePrompt"), false);
  assert.equal(serialized.includes("privateResponse"), false);
  assert.equal(result.summary.modelInvocations.projected, 1);
  assert.equal(result.skipped.modelInvocations.length, 0);
});

test("Entity Core skips model invocation records with unsupported providers or unresolved task references", async () => {
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state(),
    listModelInvocations: async () => [
      modelInvocation({ providerId: "local-agent-os-companion", providerKind: "local_agent_os" }),
      modelInvocation({ taskId: "missing-task" }),
      modelInvocation({ modelId: "browser-model-not-reported" }),
      modelInvocation({ status: "unknown" }),
    ],
    now: () => at,
  }).project();
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(result.skipped.modelInvocations.length, 4);
  assert.ok(result.skipped.modelInvocations.every((row) => row.reasonCode));
  assert.equal(JSON.stringify(result.skipped).includes("PRIVATE MODEL"), false);
});


test("Entity Core projects a receipt only for a persisted single-agent session and keeps the result summary hash-only", async () => {
  const taskRow = task({
    status: "completed",
    summary: "PRIVATE COMPLETED RESULT SUMMARY MUST NOT LEAK",
    executionSessionId: "shared-browser-tab-session-01",
    executionRunId: "entity-run-01",
    createdAt: "2026-12-06T12:00:00.000Z",
    updatedAt: "2026-12-06T12:20:00.000Z",
    completedAt: "2026-12-06T12:20:00.000Z",
    evidenceMemoryIds: ["memory-01"],
    capabilityCheckpoints: [{
      stageId: "source-review", stageIndex: 1, status: "completed",
      inputFingerprint: hash("private task"), agentId: "data-scout",
      executorId: "entity-core-public-research", summary: "Source review completed",
      evidenceMemoryIds: ["memory-01"], attempt: 1, recordedAt: "2026-12-06T12:15:00.000Z",
    }],
  });
  const taskTrace = [
    {
      eventId: "event-start", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-01", eventType: "status_changed", fromStatus: "created", status: "running",
      occurredAt: "2026-12-06T12:05:00.000Z", summary: "Execution started", evidenceMemoryIds: [],
    },
    {
      eventId: "event-end", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-01", eventType: "status_changed", fromStatus: "running", status: "completed",
      occurredAt: "2026-12-06T12:20:00.000Z", summary: "Task completed", evidenceMemoryIds: ["memory-01"],
    },
  ];
  const invocation = modelInvocation({
    agentId: "data-scout",
    recordedAt: "2026-12-06T12:12:00.000Z",
  });
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({
      tasks: [taskRow],
      taskTrace,
      memories: [memory({ recordedAt: "2026-12-06T12:15:00.000Z" })],
    }),
    listModelInvocations: async () => [invocation],
    now: () => at,
  }).project();
  assert.equal(result.executionReceipts.length, 1);
  const receipt = result.executionReceipts[0];
  assert.equal(validateExecutionReceiptEnvelope(receipt), true);
  assert.equal(receipt.sourceRuntime, "entity-core");
  assert.deepEqual(receipt.taskRef, { runtime: "entity-core", kind: "task", id: taskRow.taskId });
  assert.deepEqual(receipt.runRef, { runtime: "entity-core", kind: "run", id: "entity-run-01" });
  assert.notEqual(receipt.runRef.id, "shared-browser-tab-session-01");
  assert.equal(receipt.agentId, "data-scout");
  assert.equal(receipt.outcome, "completed");
  assert.match(receipt.resultHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(receipt.modelInvocationRefs, [{ runtime: "entity-core", kind: "model-invocation", id: "entity-infer-01" }]);
  assert.deepEqual(receipt.evidenceRefs, [{ runtime: "entity-core", kind: "evidence", id: "memory-01" }]);
  assert.deepEqual(receipt.toolInvocationRefs, []);
  assert.deepEqual(receipt.checkpointRefs, [], "Entity Core capability snapshots have no persisted unique checkpoint IDs");
  assert.equal(receipt.verificationStatus, "not_recorded", "a Risk review checkpoint is not an independent verification record");
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("PRIVATE COMPLETED RESULT SUMMARY"), false);
  assert.equal(serialized.includes("PRIVATE MODEL PROMPT"), false);
  assert.equal(serialized.includes("PRIVATE MODEL RESPONSE"), false);
  assert.equal(result.summary.executionReceipts.projected, 1);
  assert.match(result.metadataCoverage.executionCheckpoints, /stable local IDs/);
  assert.match(result.metadataCoverage.independentVerification, /source-provenance/);
});

test("Entity Core projects per-step multi-agent receipts with tool, checkpoint and independent Risk Auditor evidence", async () => {
  const taskRow = task({
    status: "completed",
    executionRunId: "entity-run-multi-step",
    createdAt: "2026-12-06T12:00:00.000Z",
    updatedAt: "2026-12-06T12:20:00.000Z",
    completedAt: "2026-12-06T12:20:00.000Z",
    evidenceMemoryIds: ["memory-01"],
  });
  const taskTrace = [
    {
      eventId: "run-start", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "status_changed", fromStatus: "created", status: "running",
      occurredAt: "2026-12-06T12:05:00.000Z", summary: "Run started", evidenceMemoryIds: [],
    },
    {
      eventId: "scout-start", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "execution_event", orchestrationEventType: "step_started",
      stepId: "collect-public-evidence", agentId: "data-scout", toolId: "entity-core-public-research",
      occurredAt: "2026-12-06T12:06:00.000Z", summary: "Data Scout started", evidenceMemoryIds: [],
    },
    {
      eventId: "scout-end", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "execution_event", orchestrationEventType: "step_completed",
      stepId: "collect-public-evidence", agentId: "data-scout", toolId: "entity-core-public-research",
      occurredAt: "2026-12-06T12:09:00.000Z", summary: "Data Scout completed", evidenceMemoryIds: ["memory-01"],
    },
    {
      eventId: "risk-start", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "execution_event", orchestrationEventType: "step_started",
      stepId: "audit-public-evidence", agentId: "risk-auditor", toolId: "entity-core-public-research-risk-audit",
      occurredAt: "2026-12-06T12:10:00.000Z", summary: "Risk Auditor started", evidenceMemoryIds: [],
    },
    {
      eventId: "risk-end", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "execution_event", orchestrationEventType: "step_completed",
      stepId: "audit-public-evidence", agentId: "risk-auditor", toolId: "entity-core-public-research-risk-audit",
      occurredAt: "2026-12-06T12:12:00.000Z", summary: "Risk Auditor completed", evidenceMemoryIds: ["memory-01"],
    },
    {
      eventId: "commander-start", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "execution_event", orchestrationEventType: "step_started",
      stepId: "synthesize-public-evidence", agentId: "commander", toolId: "entity-core-public-research-synthesis",
      occurredAt: "2026-12-06T12:13:00.000Z", summary: "Commander started", evidenceMemoryIds: [],
    },
    {
      eventId: "commander-end", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "execution_event", orchestrationEventType: "step_completed",
      stepId: "synthesize-public-evidence", agentId: "commander", toolId: "entity-core-public-research-synthesis",
      occurredAt: "2026-12-06T12:18:00.000Z", summary: "Commander completed", evidenceMemoryIds: [],
    },
    {
      eventId: "run-end", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", eventType: "status_changed", fromStatus: "running", status: "completed",
      occurredAt: "2026-12-06T12:20:00.000Z", summary: "Run completed", evidenceMemoryIds: ["memory-01"],
    },
  ];
  const executionToolInvocations = [
    {
      invocationId: "tool-scout-1", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", stepId: "collect-public-evidence",
      agentId: "data-scout", toolId: "entity-core-public-research", capabilityId: "general.public-web-research",
      permissionKeys: ["entity.research.read"], inputHash: hash("scout-input"), outputHash: hash("scout-output"),
      status: "succeeded", startedAtUtc: "2026-12-06T12:06:00.000Z", endedAtUtc: "2026-12-06T12:09:00.000Z",
      durationMs: 3000, resultDisposition: "completed",
    },
    {
      invocationId: "tool-risk-1", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", stepId: "audit-public-evidence",
      agentId: "risk-auditor", toolId: "entity-core-public-research-risk-audit", capabilityId: "general.public-web-research",
      permissionKeys: ["entity.evidence.review"], inputHash: hash("risk-input"), outputHash: hash("risk-output"),
      status: "succeeded", startedAtUtc: "2026-12-06T12:10:00.000Z", endedAtUtc: "2026-12-06T12:12:00.000Z",
      durationMs: 2000, resultDisposition: "completed",
    },
    {
      invocationId: "tool-commander-1", taskId: taskRow.taskId, traceId: taskRow.traceId,
      executionRunId: "entity-run-multi-step", stepId: "synthesize-public-evidence",
      agentId: "commander", toolId: "entity-core-public-research-synthesis", capabilityId: "general.public-web-research",
      permissionKeys: ["entity.task.coordinate"], inputHash: hash("commander-input"), outputHash: hash("commander-output"),
      status: "succeeded", startedAtUtc: "2026-12-06T12:13:00.000Z", endedAtUtc: "2026-12-06T12:18:00.000Z",
      durationMs: 5000, resultDisposition: "completed",
    },
  ];
  const agentCheckpoints = [
    { checkpointId: "checkpoint-scout-1", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: "entity-run-multi-step", agentId: "data-scout", stepId: "collect-public-evidence", phase: "completed", attempt: 1, recordedAt: "2026-12-06T12:09:00.000Z", state: {} },
    { checkpointId: "checkpoint-risk-1", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: "entity-run-multi-step", agentId: "risk-auditor", stepId: "audit-public-evidence", phase: "completed", attempt: 1, recordedAt: "2026-12-06T12:12:00.000Z", state: {} },
    { checkpointId: "checkpoint-commander-1", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: "entity-run-multi-step", agentId: "commander", stepId: "synthesize-public-evidence", phase: "completed", attempt: 1, recordedAt: "2026-12-06T12:18:00.000Z", state: {} },
  ];
  const executionVerifications = [{
    verificationId: "verification-scout-1",
    taskId: taskRow.taskId,
    traceId: taskRow.traceId,
    executionRunId: "entity-run-multi-step",
    reviewerAgentId: "risk-auditor",
    reviewedAgentId: "data-scout",
    reviewedStepId: "collect-public-evidence",
    reviewScope: "source-provenance",
    verificationStatus: "passed",
    reviewedOutputHash: hash("data-scout-output"),
    reviewOutputHash: hash("risk-audit-output"),
    claimsIndependentlyVerified: false,
    evidenceRefs: ["memory-01"],
    recordedAtUtc: "2026-12-06T12:12:00.000Z",
  }];
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({
      tasks: [taskRow],
      taskTrace,
      memories: [memory({ recordedAt: "2026-12-06T12:08:00.000Z" })],
      executionToolInvocations,
      agentCheckpoints,
      executionVerifications,
    }),
    now: () => at,
  }).project();

  assert.equal(result.executionReceipts.length, 3, "multi-agent sessions are represented as run-bound step receipts");
  const scout = result.executionReceipts.find((item) => item.agentId === "data-scout");
  const risk = result.executionReceipts.find((item) => item.agentId === "risk-auditor");
  const commander = result.executionReceipts.find((item) => item.agentId === "commander");
  for (const receipt of result.executionReceipts) assert.equal(validateExecutionReceiptEnvelope(receipt), true);
  assert.deepEqual(scout.toolInvocationRefs, [{ runtime: "entity-core", kind: "tool-invocation", id: "tool-scout-1" }]);
  assert.deepEqual(scout.checkpointRefs, [{ runtime: "entity-core", kind: "checkpoint", id: "checkpoint-scout-1" }]);
  assert.equal(scout.verificationStatus, "passed");
  assert.equal(scout.reviewerAgentId, "risk-auditor");
  assert.deepEqual(scout.verificationRef, { runtime: "entity-core", kind: "verification", id: "verification-scout-1" });
  assert.equal(scout.verificationAtUtc, "2026-12-06T12:12:00.000Z");
  assert.equal(scout.recordedAtUtc, scout.verificationAtUtc);
  assert.equal(risk.verificationStatus, "not_recorded", "Risk Auditor cannot self-certify its own work");
  assert.equal(commander.verificationStatus, "not_recorded");
  assert.equal(result.summary.executionReceipts.projected, 3);
  assert.equal(JSON.stringify(result).includes("PRIVATE TASK SUMMARY MUST NOT LEAK"), false);
  assert.match(result.metadataCoverage.executionTools, /source-owned capability invocation records/);
  assert.match(result.metadataCoverage.independentVerification, /neither verifies underlying publisher or market claims/);
});

test("Entity Core does not fabricate receipts for multi-agent sessions or tasks without a persisted session ID", async () => {
  const multi = task({
    executionSessionId: "shared-browser-tab-session-multi",
    executionRunId: "entity-run-multi",
    status: "completed",
    summary: "Multi-agent completion",
    completedAt: "2026-12-06T12:20:00.000Z",
    capabilityCheckpoints: [
      {
        stageId: "research", stageIndex: 1, status: "completed", inputFingerprint: hash("private"),
        agentId: "data-scout", executorId: "research", summary: "Research done",
        evidenceMemoryIds: [], attempt: 1, recordedAt: "2026-12-06T12:15:00.000Z",
      },
      {
        stageId: "risk", stageIndex: 2, status: "completed", inputFingerprint: hash("private"),
        agentId: "risk-auditor", executorId: "audit", summary: "Risk reviewed",
        evidenceMemoryIds: [], attempt: 1, recordedAt: "2026-12-06T12:18:00.000Z",
      },
    ],
  });
  const noSession = task({ taskId: "entity-task-no-session", status: "completed", summary: "No session" });
  const taskTrace = [
    { eventId: "start", taskId: multi.taskId, traceId: multi.traceId, executionRunId: "entity-run-multi", eventType: "status_changed", fromStatus: "created", status: "running", occurredAt: "2026-12-06T12:05:00.000Z", summary: "Started", evidenceMemoryIds: [] },
    { eventId: "end", taskId: multi.taskId, traceId: multi.traceId, executionRunId: "entity-run-multi", eventType: "status_changed", fromStatus: "running", status: "completed", occurredAt: "2026-12-06T12:20:00.000Z", summary: "Completed", evidenceMemoryIds: [] },
  ];
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({ tasks: [multi, noSession], memories: [], taskTrace }),
    now: () => at,
  }).project();
  assert.equal(result.executionReceipts.length, 0);
  assert.equal(result.skipped.executionReceipts.length, 2);
  assert.deepEqual(
    result.skipped.executionReceipts.map((item) => item.reasonCode),
    ["ambiguous_multi_agent_session", "missing_execution_run_id"],
  );
});

test("Entity Core does not fabricate model invocation records from aggregate usage", async () => {
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({
      modelUsage: { successfulCalls: 7, promptTokens: 10, generatedTokens: 20, lastModelName: "aggregated-model" },
    }),
    now: () => at,
  }).project();
  assert.deepEqual(result.modelInvocations, []);
  assert.equal(result.summary.modelInvocations.sourceRows, 0);
  assert.match(result.metadataCoverage.modelInvocations, /browser_local_webllm_metadata_and_hashes_only/);
});

test("Entity Core projection is read-only, bounded and safe when browser state is unavailable", async () => {
  let reads = 0;
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => { reads += 1; return null; },
    now: () => at,
  }).project({ taskLimit: 1, evidenceLimit: 1 });
  assert.equal(reads, 1);
  assert.deepEqual(result.tasks, []);
  assert.deepEqual(result.evidence, []);
  assert.deepEqual(result.executionReceipts, []);
  assert.equal(result.readOnly, true);

  const malformed = await createEntityCoreHandoffProjection({
    loadState: async () => ({ schemaVersion: 1, entityId: "wrong" }),
    now: () => at,
  }).project();
  assert.deepEqual(malformed.tasks, []);
  assert.deepEqual(malformed.evidence, []);
  assert.deepEqual(malformed.executionReceipts, []);
});

test("Entity Core task projection skips Evolution Agent execution assignments", async () => {
  const invalidTask = task({
    executionPlan: {
      version: 1,
      route: "finance-news",
      capabilityId: "finance-news.direct-research",
      approvalGate: "user-action",
      createdAt: at,
      selectedAgentIds: ["evolution-agent"],
      steps: [],
    },
  });
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({ tasks: [invalidTask] }),
    now: () => at,
  }).project();
  assert.equal(result.tasks.length, 0);
  assert.equal(result.skipped.tasks[0].reasonCode, "contract_validation_failed");
});


test("Entity Core projects Quantitative-output integrity verification onto the Quant Strategist step receipt", async () => {
  const taskRow = task({
    status: "completed",
    executionRunId: "finance-run-quant-review",
    createdAt: "2026-12-07T12:00:00.000Z",
    updatedAt: "2026-12-07T12:13:00.000Z",
    completedAt: "2026-12-07T12:13:00.000Z",
    evidenceMemoryIds: ["finance-memory-01"],
  });
  const runId = "finance-run-quant-review";
  const taskTrace = [
    { eventId: "finance-run-start", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "status_changed", fromStatus: "created", status: "running", occurredAt: "2026-12-07T12:00:00.000Z", summary: "Started", evidenceMemoryIds: [] },
    { eventId: "finance-scout-start", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_started", stepId: "collect-finance-evidence", agentId: "data-scout", toolId: "entity-core-finance-news", occurredAt: "2026-12-07T12:01:00.000Z", summary: "Data Scout started", evidenceMemoryIds: [] },
    { eventId: "finance-scout-end", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_completed", stepId: "collect-finance-evidence", agentId: "data-scout", toolId: "entity-core-finance-news", occurredAt: "2026-12-07T12:03:00.000Z", summary: "Data Scout completed", evidenceMemoryIds: ["finance-memory-01"] },
    { eventId: "finance-quant-start", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_started", stepId: "analyze-finance-instrument", agentId: "quant-strategist", toolId: "entity-core-finance-news-quant", occurredAt: "2026-12-07T12:04:00.000Z", summary: "Quant started", evidenceMemoryIds: [] },
    { eventId: "finance-quant-end", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_completed", stepId: "analyze-finance-instrument", agentId: "quant-strategist", toolId: "entity-core-finance-news-quant", occurredAt: "2026-12-07T12:06:00.000Z", summary: "Quant completed", evidenceMemoryIds: [] },
    { eventId: "finance-risk-start", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_started", stepId: "audit-finance-evidence", agentId: "risk-auditor", toolId: "entity-core-finance-news-risk-audit", occurredAt: "2026-12-07T12:07:00.000Z", summary: "Risk started", evidenceMemoryIds: [] },
    { eventId: "finance-risk-end", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_completed", stepId: "audit-finance-evidence", agentId: "risk-auditor", toolId: "entity-core-finance-news-risk-audit", occurredAt: "2026-12-07T12:09:00.000Z", summary: "Risk completed", evidenceMemoryIds: ["finance-memory-01"] },
    { eventId: "finance-commander-start", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_started", stepId: "synthesize-finance-report", agentId: "commander", toolId: "entity-core-finance-news-synthesis", occurredAt: "2026-12-07T12:10:00.000Z", summary: "Commander started", evidenceMemoryIds: [] },
    { eventId: "finance-commander-end", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "execution_event", orchestrationEventType: "step_completed", stepId: "synthesize-finance-report", agentId: "commander", toolId: "entity-core-finance-news-synthesis", occurredAt: "2026-12-07T12:12:00.000Z", summary: "Commander completed", evidenceMemoryIds: [] },
    { eventId: "finance-run-end", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, eventType: "status_changed", fromStatus: "running", status: "completed", occurredAt: "2026-12-07T12:13:00.000Z", summary: "Run completed", evidenceMemoryIds: ["finance-memory-01"] },
  ];
  const executionToolInvocations = [
    ["finance-tool-scout", "collect-finance-evidence", "data-scout", "entity-core-finance-news", "2026-12-07T12:01:00.000Z", "2026-12-07T12:03:00.000Z"],
    ["finance-tool-quant", "analyze-finance-instrument", "quant-strategist", "entity-core-finance-news-quant", "2026-12-07T12:04:00.000Z", "2026-12-07T12:06:00.000Z"],
    ["finance-tool-risk", "audit-finance-evidence", "risk-auditor", "entity-core-finance-news-risk-audit", "2026-12-07T12:07:00.000Z", "2026-12-07T12:09:00.000Z"],
    ["finance-tool-commander", "synthesize-finance-report", "commander", "entity-core-finance-news-synthesis", "2026-12-07T12:10:00.000Z", "2026-12-07T12:12:00.000Z"],
  ].map(([invocationId, stepId, agentId, toolId, startedAtUtc, endedAtUtc]) => ({
    invocationId, taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId,
    stepId, agentId, toolId, capabilityId: "finance-news.direct-research",
    permissionKeys: ["entity.evidence.review"], inputHash: hash(invocationId), outputHash: hash(invocationId + "-output"),
    status: "succeeded", startedAtUtc, endedAtUtc, durationMs: 2000, resultDisposition: "completed",
  }));
  const agentCheckpoints = [
    { checkpointId: "finance-checkpoint-scout", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, agentId: "data-scout", stepId: "collect-finance-evidence", phase: "completed", attempt: 1, recordedAt: "2026-12-07T12:03:00.000Z", state: {} },
    { checkpointId: "finance-checkpoint-quant", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, agentId: "quant-strategist", stepId: "analyze-finance-instrument", phase: "completed", attempt: 1, recordedAt: "2026-12-07T12:06:00.000Z", state: {} },
    { checkpointId: "finance-checkpoint-risk", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, agentId: "risk-auditor", stepId: "audit-finance-evidence", phase: "completed", attempt: 1, recordedAt: "2026-12-07T12:09:00.000Z", state: {} },
    { checkpointId: "finance-checkpoint-commander", taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId, agentId: "commander", stepId: "synthesize-finance-report", phase: "completed", attempt: 1, recordedAt: "2026-12-07T12:12:00.000Z", state: {} },
  ];
  const executionVerifications = [
    {
      verificationId: "finance-verification-scout",
      taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId,
      reviewerAgentId: "risk-auditor", reviewedAgentId: "data-scout",
      reviewedStepId: "collect-finance-evidence", reviewScope: "source-provenance",
      verificationStatus: "passed", reviewedOutputHash: hash("scout-output"),
      reviewOutputHash: hash("scout-review"), claimsIndependentlyVerified: false,
      evidenceRefs: ["finance-memory-01"], recordedAtUtc: "2026-12-07T12:09:00.000Z",
    },
    {
      verificationId: "finance-verification-quant",
      taskId: taskRow.taskId, traceId: taskRow.traceId, executionRunId: runId,
      reviewerAgentId: "risk-auditor", reviewedAgentId: "quant-strategist",
      reviewedStepId: "analyze-finance-instrument", reviewScope: "quantitative-output-integrity",
      verificationStatus: "passed", reviewedOutputHash: hash("quant-output"),
      reviewOutputHash: hash("quant-review"), claimsIndependentlyVerified: false,
      reviewChecks: [{ checkId: "forecast_horizon_integrity", status: "not_applicable" }],
      evidenceRefs: [], recordedAtUtc: "2026-12-07T12:09:00.000Z",
    },
  ];
  const result = await createEntityCoreHandoffProjection({
    loadState: async () => state({
      tasks: [taskRow],
      taskTrace,
      memories: [memory({ id: "finance-memory-01", recordedAt: "2026-12-07T12:02:00.000Z" })],
      executionToolInvocations,
      agentCheckpoints,
      executionVerifications,
    }),
    now: () => at,
  }).project();

  assert.equal(result.executionReceipts.length, 4);
  const scout = result.executionReceipts.find((item) => item.agentId === "data-scout");
  const quant = result.executionReceipts.find((item) => item.agentId === "quant-strategist");
  const risk = result.executionReceipts.find((item) => item.agentId === "risk-auditor");
  const commander = result.executionReceipts.find((item) => item.agentId === "commander");
  assert.equal(scout.verificationStatus, "passed");
  assert.deepEqual(scout.verificationRef, { runtime: "entity-core", kind: "verification", id: "finance-verification-scout" });
  assert.equal(quant.verificationStatus, "passed");
  assert.equal(quant.reviewerAgentId, "risk-auditor");
  assert.deepEqual(quant.verificationRef, { runtime: "entity-core", kind: "verification", id: "finance-verification-quant" });
  assert.equal(quant.verificationAtUtc, "2026-12-07T12:09:00.000Z");
  assert.equal(risk.verificationStatus, "not_recorded");
  assert.equal(commander.verificationStatus, "not_recorded");
  for (const receipt of result.executionReceipts) assert.equal(validateExecutionReceiptEnvelope(receipt), true);
});
