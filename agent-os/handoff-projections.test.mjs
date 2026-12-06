import test from "node:test";
import assert from "node:assert/strict";
import {
  createNodeAgentOSHandoffProjection,
  NODE_AGENT_OS_TASK_INPUT_CONTRACT_ID,
  NODE_AGENT_OS_MODEL_INPUT_CONTRACT_ID,
} from "./handoff-projections.mjs";
import {
  validateTaskHandoffEnvelope,
  validateEvidenceHandoffEnvelope,
  validateModelInvocationEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const createdAt = "2026-12-06T10:00:00.000Z";
const futureAt = "2026-12-06T11:00:00.000Z";

function sourceTask(overrides = {}) {
  return {
    taskId: "tsk_private_001",
    missionId: "mis_private_001",
    parentTaskId: null,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Private task objective must not be exported.",
    status: "queued",
    input: { privateQuery: "Do not export this task input." },
    output: null,
    outputHash: null,
    verificationStatus: "pending",
    attempts: 0,
    leaseUntil: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
    ...overrides,
  };
}

function sourceEvidence(overrides = {}) {
  return {
    factId: "fin_private_001",
    missionId: "mis_private_001",
    domain: "financial_research",
    claim: "Do not export this raw evidence claim.",
    sourceLocation: "https://www.rbi.org.in/example",
    retrievedAtUtc: createdAt,
    ttlSeconds: 3600,
    content: "Do not export this source body.",
    contentSha256: "sha256:" + "c".repeat(64),
    recordedByAgentId: "data-scout",
    freshness: { status: "fresh", expiresAt: futureAt, ageSeconds: 0 },
    createdAt,
    ...overrides,
  };
}

function sourceInvocation(overrides = {}) {
  return {
    runId: "infer_private_001",
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    status: "failed",
    usage: { promptTokens: 30, generatedTokens: 0, totalDurationMs: 812.4 },
    outputHash: null,
    error: "Do not export the unstructured provider error or response.",
    createdAt,
    ...overrides,
  };
}

function fixtureCore({ missions, evidence, invocations } = {}) {
  const calls = [];
  return {
    calls,
    listMissions(limit) {
      calls.push(["listMissions", limit]);
      return missions ?? [{ missionId: "mis_private_001", tasks: [sourceTask()] }];
    },
    listEvidence(missionId, limit) {
      calls.push(["listEvidence", missionId, limit]);
      return evidence ?? [sourceEvidence()];
    },
    listModelInvocations(input) {
      calls.push(["listModelInvocations", input]);
      return invocations ?? [sourceInvocation()];
    },
  };
}

test("Node Agent OS read-only projection creates task, evidence and model envelopes without exporting source content", () => {
  const core = fixtureCore();
  const projection = createNodeAgentOSHandoffProjection({
    core,
    now: () => new Date(createdAt),
  });
  const result = projection.project();

  assert.equal(result.sourceRuntime, "node-agent-os");
  assert.equal(result.readOnly, true);
  assert.equal(result.generatedAt, createdAt);
  assert.equal(result.tasks.length, 1, JSON.stringify(result.skipped));
  assert.equal(result.evidence.length, 1);
  assert.equal(result.modelInvocations.length, 1);

  const task = result.tasks[0];
  assert.equal(validateTaskHandoffEnvelope(task), true);
  assert.equal(task.approvalGate, "not_recorded");
  assert.equal(task.approvalState, "unknown");
  assert.equal(task.inputContractId, NODE_AGENT_OS_TASK_INPUT_CONTRACT_ID);
  assert.match(task.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(task.status, "queued");
  assert.equal(task.handoffState, "requested");
  assert.equal(task.taskRef.id, "tsk_private_001");
  assert.equal(task.missionRef.id, "mis_private_001");

  const fact = result.evidence[0];
  assert.equal(validateEvidenceHandoffEnvelope(fact), true);
  assert.equal(fact.sourceRef.kind, "public_url");
  assert.equal(fact.sourceRef.value, "https://www.rbi.org.in/example");
  assert.equal(fact.verificationState, "unverified");
  assert.equal(fact.contentHash, "sha256:" + "c".repeat(64));
  assert.equal(fact.missionRef.id, "mis_private_001");

  const invocation = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(invocation), true);
  assert.equal(invocation.providerId, "node-agent-os.local-model-centre");
  assert.equal(invocation.providerKind, "other_local");
  assert.equal(invocation.modelId, "qwen2.5:0.5b");
  assert.equal(invocation.inputContractId, NODE_AGENT_OS_MODEL_INPUT_CONTRACT_ID);
  assert.equal(invocation.status, "failed");
  assert.equal(invocation.errorCode, "inference_failed");
  assert.equal(invocation.safetyDisposition, "not_evaluated");
  assert.equal(invocation.taskRef, undefined,
    "the source inference row does not persist a task correlation");
  assert.equal(invocation.durationMs, 812);
  assert.deepEqual(invocation.usage, { promptTokens: 30, generatedTokens: 0 });

  const serialized = JSON.stringify(result);
  for (const privateValue of [
    "Private task objective must not be exported",
    "Do not export this task input",
    "Do not export this raw evidence claim",
    "Do not export this source body",
    "Do not export the unstructured provider error",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }

  assert.deepEqual(core.calls, [
    ["listMissions", 50],
    ["listEvidence", null, 100],
    ["listModelInvocations", { limit: 100 }],
  ]);
  assert.equal(result.summary.tasks.projected, 1);
  assert.equal(result.summary.evidence.projected, 1);
  assert.equal(result.summary.modelInvocations.projected, 1);
  assert.equal(result.metadataCoverage.taskApproval, "not_recorded_by_source_runtime");
  assert.equal(result.metadataCoverage.modelSafetyDisposition, "not_evaluated");
});

test("Node Agent OS model projection preserves explicit external caller task and step references", () => {
  const core = fixtureCore({
    invocations: [sourceInvocation({
      sourceRuntime: "entity-core",
      sourceTaskId: "entity-task-01",
      sourceStepId: "chat-synthesis",
      providerId: "local-agent-os-companion",
      providerKind: "local_agent_os",
      executionLocation: "paired-local-device",
      promptTemplateId: "entity-core.chat-conversation.v1",
      promptHash: "sha256:" + "e".repeat(64),
      inputContractId: "entity-core.chat.input.v1",
      outputContractId: "entity-core.chat.output.v1",
      durationMs: 945,
      safetyDisposition: "not_evaluated",
    })],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.modelInvocations.length, 1);
  const invocation = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(invocation), true);
  assert.equal(invocation.sourceRuntime, "entity-core");
  assert.equal(invocation.providerRuntime, "node-agent-os");
  assert.equal(invocation.invocationRef.runtime, "node-agent-os");
  assert.equal(invocation.invocationRef.id, "infer_private_001");
  assert.deepEqual(invocation.taskRef, {
    runtime: "entity-core", kind: "task", id: "entity-task-01",
  });
  assert.deepEqual(invocation.stepRef, {
    runtime: "entity-core", kind: "step", id: "chat-synthesis",
  });
  assert.equal(invocation.providerId, "local-agent-os-companion");
  assert.equal(invocation.providerKind, "local_agent_os");
  assert.equal(invocation.executionLocation, "paired-local-device");
  assert.equal(invocation.promptTemplateId, "entity-core.chat-conversation.v1");
  assert.equal(invocation.promptHash, "sha256:" + "e".repeat(64));
  assert.equal(invocation.inputContractId, "entity-core.chat.input.v1");
  assert.equal(invocation.outputContractId, "entity-core.chat.output.v1");
  assert.equal(invocation.durationMs, 945);
});

test("Node Agent OS projection uses only opaque hashes for read-only query references", () => {
  const core = fixtureCore({
    evidence: [sourceEvidence({ sourceLocation: "SELECT fact_id FROM evidence_facts WHERE domain='market_data'" })],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].sourceRef.kind, "read_only_query_ref");
  assert.match(result.evidence[0].sourceRef.value, /^sha256:[a-f0-9]{64}$/);
  assert.equal(result.evidence[0].sourceRef.value.includes("SELECT"), false);
});

test("projection fails closed for invalid source rows and records only safe skip metadata", () => {
  const core = fixtureCore({
    missions: [{ missionId: "mis_private_001", tasks: [
      sourceTask({ agentId: "evolution-agent" }),
      sourceTask({ taskId: "tsk_bad_status", status: "invented_status" }),
    ] }],
    evidence: [
      sourceEvidence({ sourceLocation: "https://example.org/report?access_token=private-secret-value" }),
    ],
    invocations: [sourceInvocation({ status: "untracked_status" })],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.tasks.length, 0);
  assert.equal(result.evidence.length, 0);
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(result.skipped.tasks.length, 2);
  assert.equal(result.skipped.evidence.length, 1);
  assert.equal(result.skipped.modelInvocations.length, 1);
  const skippedJson = JSON.stringify(result.skipped);
  assert.equal(skippedJson.includes("private-secret-value"), false);
  assert.equal(skippedJson.includes("Do not export"), false);
  assert.ok(result.skipped.tasks.every(item => item.reasonCode));
});

test("projection bounds source reads and reports task rows omitted by the selected limit", () => {
  const core = fixtureCore({
    missions: [{
      missionId: "mis_private_001",
      tasks: [sourceTask(), sourceTask({ taskId: "tsk_private_002" })],
    }],
    evidence: [],
    invocations: [],
  });
  const result = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project({
    missionLimit: 10_000,
    taskLimit: 1,
    evidenceLimit: -5,
    invocationLimit: 500,
  });
  assert.deepEqual(core.calls, [
    ["listMissions", 100],
    ["listEvidence", null, 1],
    ["listModelInvocations", { limit: 200 }],
  ]);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.summary.tasks.sourceRows, 2);
  assert.equal(result.summary.tasks.omittedByLimit, 1);
});

test("projection requires explicit read adapters and has no write API", () => {
  assert.throws(
    () => createNodeAgentOSHandoffProjection({ core: {} }),
    /requires mission, evidence and model-invocation read adapters/,
  );
  const core = fixtureCore({ evidence: [], invocations: [], missions: [] });
  const projection = createNodeAgentOSHandoffProjection({ core, now: () => new Date(createdAt) });
  assert.deepEqual(Object.keys(projection), ["project"]);
  assert.equal(typeof projection.project, "function");
});
