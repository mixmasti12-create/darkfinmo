import test from "node:test";
import assert from "node:assert/strict";
import {
  SHARED_HANDOFF_SCHEMA_VERSION,
  normalizeTaskHandoffEnvelope,
  normalizeEvidenceArtifactHandoff,
  normalizeModelInvocationHandoff,
  createTaskHandoffRegistry,
  createEvidenceHandoffRegistry,
  createModelInvocationRegistry,
} from "../shared/agent-handoff-contracts.mjs";

const digest = "sha256:" + "a".repeat(64);
const timestamp = "2026-12-06T12:00:00.000Z";

function task(overrides = {}) {
  return {
    handoffId: "node-agent-os:task-001",
    sourceRuntime: "node-agent-os",
    targetRuntime: "browser-agent-os",
    missionId: "mission-001",
    taskId: "task-001",
    parentTaskId: null,
    requestingAgentId: "commander",
    assignedAgentId: "data-scout",
    taskType: "finance_research",
    capabilityId: "finance.research",
    status: "queued",
    inputContractId: "node-agent-os.finance.research.input.v1",
    inputHash: digest,
    outputContractId: "browser-agent-os.finance.research.output.v1",
    outputHash: null,
    executionPolicy: "foreground_user_initiated",
    approvalGate: "approved-task",
    idempotencyKey: "mission-001:task-001",
    correlationId: "trace-001",
    checkpointRef: null,
    deadlineAt: null,
    leaseExpiresAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    handoffId: "node-agent-os:evidence-001",
    sourceRuntime: "node-agent-os",
    targetRuntime: "entity-core",
    artifactId: "evidence-001",
    missionId: "mission-001",
    taskId: "task-001",
    ownerAgentId: "data-scout",
    artifactType: "evidence_fact",
    contentHash: digest,
    sourceRef: "sec:filing:000001",
    sourceUrl: "https://www.sec.gov/Archives/edgar/data/1/filing.htm",
    sourcePublisher: "U.S. Securities and Exchange Commission",
    sourceDomain: "sec.gov",
    sourcePublishedAt: "2026-12-05T09:00:00Z",
    eventAt: "2026-12-04T00:00:00Z",
    observedAt: "2026-12-05T09:30:00Z",
    retrievedAt: timestamp,
    freshness: "fresh",
    evidenceRefs: ["source:sec:000001"],
    verificationStatus: "pending",
    reviewerAgentId: null,
    vetoRef: null,
    createdAt: timestamp,
    ...overrides,
  };
}

function invocation(overrides = {}) {
  return {
    invocationId: "ollama:run-001",
    runtime: "node-agent-os",
    agentId: "data-scout",
    taskId: "task-001",
    stepId: "step-001",
    providerId: "local_ollama",
    modelId: "qwen-local",
    modelVersion: "q4_k_m",
    promptTemplateId: "agent-os.next-action.v1",
    promptTemplateHash: digest,
    inputContractId: "node-agent-os.next-action.input.v1",
    outputContractId: "node-agent-os.next-action.output.v1",
    inputHash: digest,
    outputHash: digest,
    status: "succeeded",
    createdAt: timestamp,
    startedAt: timestamp,
    completedAt: timestamp,
    usage: { promptTokens: 300, generatedTokens: 80, totalTokens: 380 },
    latencyMs: 1450,
    safetyDisposition: "allowed",
    errorCode: null,
    retryAttempt: 0,
    executionLocation: "node_local_agent_os",
    cloudFallbackUsed: false,
    ...overrides,
  };
}

test("task handoff preserves stable references and normalized lifecycle metadata only", () => {
  const result = normalizeTaskHandoffEnvelope(task());
  assert.equal(result.schemaVersion, SHARED_HANDOFF_SCHEMA_VERSION);
  assert.equal(result.handoffId, "node-agent-os:task-001");
  assert.equal(result.sourceRuntime, "node-agent-os");
  assert.equal(result.targetRuntime, "browser-agent-os");
  assert.equal(result.parentTaskId, null);
  assert.equal(result.inputHash, digest);
  assert.equal(result.status, "queued");
  assert.ok(Object.isFrozen(result));
  assert.equal("input" in result, false, "the task body must not cross the metadata boundary");
  assert.equal("objective" in result, false, "private objective text is not part of the shared handoff");
});

test("task handoff rejects unknown runtimes, unsafe states, malformed hashes and embedded task bodies", () => {
  assert.throws(() => normalizeTaskHandoffEnvelope(task({ sourceRuntime: "unknown" })), /registered DarkFinMo runtime/);
  assert.throws(() => normalizeTaskHandoffEnvelope(task({ status: "paper_trading" })), /supported handoff state/);
  assert.throws(() => normalizeTaskHandoffEnvelope(task({ inputHash: "not-a-hash" })), /sha256-prefixed/);
  assert.throws(() => normalizeTaskHandoffEnvelope(task({ input: { password: "x" } })), /unsupported field/);
  assert.throws(() => normalizeTaskHandoffEnvelope(task({ createdAt: "2026-12-06" })), /ISO-8601 timestamp/);
  assert.throws(() => normalizeTaskHandoffEnvelope({ ...task(), taskType: null, capabilityId: null }), /taskType or capabilityId/);
});

test("task handoff registries enforce unique handoff identities", () => {
  assert.equal(createTaskHandoffRegistry([task()]).length, 1);
  assert.throws(() => createTaskHandoffRegistry([task(), task()]), /duplicate handoffId/);
});

test("evidence handoff preserves source/event/retrieval time semantics and verification", () => {
  const result = normalizeEvidenceArtifactHandoff(evidence({
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
  }));
  assert.equal(result.sourcePublishedAt, "2026-12-05T09:00:00.000Z");
  assert.equal(result.eventAt, "2026-12-04T00:00:00.000Z");
  assert.equal(result.retrievedAt, timestamp);
  assert.equal(result.verificationStatus, "passed");
  assert.equal(result.reviewerAgentId, "risk-auditor");
  assert.ok(Object.isFrozen(result.evidenceRefs));
  assert.equal("content" in result, false, "raw evidence content is excluded");
});

test("evidence handoff rejects unsafe URLs, unreviewed pass claims and missing veto links", () => {
  assert.throws(() => normalizeEvidenceArtifactHandoff(evidence({ sourceUrl: "http://example.com" })), /public HTTPS URL/);
  assert.throws(() => normalizeEvidenceArtifactHandoff(evidence({ sourceUrl: "https://user:pass@example.com" })), /embedded credentials/);
  assert.throws(() => normalizeEvidenceArtifactHandoff(evidence({ verificationStatus: "passed" })), /reviewerAgentId is required/);
  assert.throws(() => normalizeEvidenceArtifactHandoff(evidence({ verificationStatus: "vetoed" })), /vetoRef is required/);
  assert.throws(() => normalizeEvidenceArtifactHandoff(evidence({ content: "raw source text" })), /unsupported field/);
});

test("evidence handoff registries reject duplicate artefact references", () => {
  assert.equal(createEvidenceHandoffRegistry([evidence()]).length, 1);
  assert.throws(() => createEvidenceHandoffRegistry([evidence(), evidence()]), /duplicate handoffId/);
});

test("model invocation handoff carries only template identity/hash and bounded telemetry", () => {
  const result = normalizeModelInvocationHandoff(invocation());
  assert.equal(result.invocationId, "ollama:run-001");
  assert.equal(result.promptTemplateHash, digest);
  assert.equal(result.usage.totalTokens, 380);
  assert.equal(result.cloudFallbackUsed, false);
  assert.equal(result.safetyDisposition, "allowed");
  assert.equal("prompt" in result, false);
  assert.equal("messages" in result, false);
  assert.equal("output" in result, false);
  assert.ok(Object.isFrozen(result.usage));
});

test("model invocation handoff rejects prompt content, raw errors, invalid usage and cloud fallback claims", () => {
  assert.throws(() => normalizeModelInvocationHandoff(invocation({ prompt: "private prompt contents" })), /unsupported field/);
  assert.throws(() => normalizeModelInvocationHandoff(invocation({ error: "full provider stacktrace" })), /unsupported field/);
  assert.throws(() => normalizeModelInvocationHandoff(invocation({ usage: { promptTokens: -1 } })), /non-negative safe integer/);
  assert.throws(() => normalizeModelInvocationHandoff(invocation({ errorCode: "model failed: raw text" })), /stable machine-readable code/);
  assert.throws(() => normalizeModelInvocationHandoff(invocation({ promptTemplateHash: "plaintext prompt" })), /sha256-prefixed/);
});

test("model invocation registries enforce unique invocation identities", () => {
  assert.equal(createModelInvocationRegistry([invocation()]).length, 1);
  assert.throws(() => createModelInvocationRegistry([invocation(), invocation()]), /duplicate invocationId/);
});
