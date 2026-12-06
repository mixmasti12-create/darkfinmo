import test from "node:test";
import assert from "node:assert/strict";
import {
  SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION,
  createTaskHandoffEnvelope,
  validateTaskHandoffEnvelope,
  createEvidenceHandoffEnvelope,
  validateEvidenceHandoffEnvelope,
  createModelInvocationEnvelope,
  validateModelInvocationEnvelope,
  createExecutionReceiptEnvelope,
  validateExecutionReceiptEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);
const at = "2026-12-06T10:00:00.000Z";

function nodeTask(overrides = {}) {
  return {
    sourceRuntime: "node-agent-os",
    targetRuntime: "browser-agent-os",
    taskRef: { runtime: "node-agent-os", kind: "task", id: "tsk_01JEXAMPLE" },
    missionRef: { runtime: "node-agent-os", kind: "mission", id: "mis_01JEXAMPLE" },
    parentTaskRef: { runtime: "node-agent-os", kind: "task", id: "tsk_PARENT" },
    requestRef: { runtime: "node-agent-os", kind: "message", id: "msg_01JEXAMPLE" },
    checkpointRef: { runtime: "node-agent-os", kind: "checkpoint", id: "chk_01JEXAMPLE" },
    payloadRef: { runtime: "node-agent-os", kind: "payload", id: "input_01JEXAMPLE" },
    requesterAgentId: "commander",
    assignedAgentIds: ["quant-strategist", "risk-auditor"],
    taskType: "finance_calculation",
    inputContractId: "node-agent-os.finance_calculation.input.v1",
    inputHash: "sha256:" + hashA,
    idempotencyHash: hashB,
    status: "queued",
    handoffState: "requested",
    approvalGate: "approved-task",
    approvalState: "pending",
    executionPolicy: "foreground_user_initiated",
    version: 3,
    eventSequence: 8,
    createdAt: at,
    updatedAt: "2026-12-06T10:00:05.000Z",
    deadlineAt: "2026-12-06T10:01:30.000Z",
    leaseExpiresAt: "2026-12-06T10:00:30.000Z",
    expiresAt: "2026-12-06T10:02:00.000Z",
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    sourceRuntime: "node-agent-os",
    evidenceRef: { runtime: "node-agent-os", kind: "evidence", id: "fin_01JEXAMPLE" },
    artifactRef: { runtime: "node-agent-os", kind: "artifact", id: "artifact_01JEXAMPLE" },
    taskRef: { runtime: "node-agent-os", kind: "task", id: "tsk_01JEXAMPLE" },
    missionRef: { runtime: "node-agent-os", kind: "mission", id: "mis_01JEXAMPLE" },
    sourceRef: { kind: "public_url", value: "https://www.rbi.org.in/example" },
    ownerAgentId: "data-scout",
    evidenceType: "public-source-capture",
    domain: "monetary_policy",
    publisher: "Reserve Bank of India",
    publishedAtUtc: "2026-12-05T08:00:00Z",
    eventAtUtc: "2026-12-04T12:30:00Z",
    retrievedAtUtc: "2026-12-06T09:00:00Z",
    ttlSeconds: 86400,
    expiresAtUtc: "2026-12-07T09:00:00Z",
    contentHash: hashA,
    freshness: "fresh",
    verificationState: "verified",
    reviewerAgentId: "risk-auditor",
    reviewRef: { runtime: "node-agent-os", kind: "review", id: "review_01JEXAMPLE" },
    ...overrides,
  };
}

function invocation(overrides = {}) {
  return {
    sourceRuntime: "entity-core",
    providerRuntime: "node-agent-os",
    invocationRef: { runtime: "node-agent-os", kind: "model-invocation", id: "infer_01JEXAMPLE" },
    taskRef: { runtime: "entity-core", kind: "task", id: "ab23c812-4cde-4c2e-8d1a-0d1edaaab123" },
    stepRef: { runtime: "entity-core", kind: "step", id: "step-data-scout-01" },
    agentId: "data-scout",
    providerId: "local-agent-os-companion",
    providerKind: "local_agent_os",
    providerVersion: "0.4.0",
    modelId: "qwen2.5:7b",
    modelVersion: "7b-instruct-q4",
    executionLocation: "paired-local-device",
    promptTemplateId: "entity-core.public-research.v2",
    promptHash: hashB,
    inputContractId: "entity-core.general.public-web-research.input.v1",
    outputContractId: "entity-core.general.public-web-research.output.v1",
    status: "succeeded",
    outputHash: "sha256:" + hashA,
    durationMs: 824,
    usage: { promptTokens: 420, generatedTokens: 180, totalTokens: 600 },
    safetyDisposition: "permitted",
    recordedAt: at,
    ...overrides,
  };
}

function executionReceipt(overrides = {}) {
  return {
    sourceRuntime: "browser-agent-os",
    receiptRef: { runtime: "browser-agent-os", kind: "execution-receipt", id: "receipt_01JEXAMPLE" },
    taskRef: { runtime: "browser-agent-os", kind: "task", id: "task_01JEXAMPLE" },
    runRef: { runtime: "browser-agent-os", kind: "run", id: "run_01JEXAMPLE" },
    stepRef: { runtime: "browser-agent-os", kind: "step", id: "research-and-summarize" },
    agentId: "data-scout",
    outcome: "completed",
    startedAtUtc: "2026-12-06T10:00:00.000Z",
    endedAtUtc: "2026-12-06T10:01:00.000Z",
    recordedAtUtc: "2026-12-06T10:03:00.000Z",
    resultRef: { runtime: "browser-agent-os", kind: "artifact", id: "artifact_01JEXAMPLE" },
    resultHash: "sha256:" + hashA,
    modelInvocationRefs: [
      { runtime: "browser-agent-os", kind: "model-invocation", id: "infer_01JEXAMPLE" },
    ],
    toolInvocationRefs: [
      { runtime: "browser-agent-os", kind: "tool-invocation", id: "tool_01JEXAMPLE" },
    ],
    checkpointRefs: [
      { runtime: "browser-agent-os", kind: "checkpoint", id: "checkpoint_01JEXAMPLE" },
    ],
    evidenceRefs: [
      { runtime: "node-agent-os", kind: "evidence", id: "evidence_01JEXAMPLE" },
    ],
    verificationStatus: "passed",
    reviewerAgentId: "risk-auditor",
    verificationRef: { runtime: "browser-agent-os", kind: "verification", id: "verification_01JEXAMPLE" },
    verificationAtUtc: "2026-12-06T10:02:00.000Z",
    ...overrides,
  };
}

test("task handoff preserves runtime-local identifiers and freezes metadata-only references", () => {
  const result = createTaskHandoffEnvelope(nodeTask());
  assert.equal(SHARED_HANDOFF_CONTRACT_SCHEMA_VERSION, 1);
  assert.equal(result.kind, "task_handoff");
  assert.equal(result.contractId, "task-handoff:node-agent-os:tsk_01JEXAMPLE");
  assert.equal(result.taskRef.id, "tsk_01JEXAMPLE");
  assert.equal(result.missionRef.id, "mis_01JEXAMPLE");
  assert.equal(result.parentTaskRef.id, "tsk_PARENT");
  assert.equal(result.deadlineAt, "2026-12-06T10:01:30.000Z");
  assert.equal(result.leaseExpiresAt, "2026-12-06T10:00:30.000Z");
  assert.equal(result.targetRuntime, "browser-agent-os");
  assert.deepEqual(result.assignedAgentIds, ["quant-strategist", "risk-auditor"]);
  assert.equal(result.inputHash, "sha256:" + hashA);
  assert.equal(result.idempotencyHash, "sha256:" + hashB);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.taskRef));
  assert.ok(Object.isFrozen(result.assignedAgentIds));
  assert.equal(validateTaskHandoffEnvelope(result), true);
});

test("target task handoffs preserve exact Entity Core origin without merging runtime-local IDs", () => {
  const result = createTaskHandoffEnvelope(nodeTask({
    originRef: {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-origin-01" },
      coordinationMessageId: "cbmsg-origin-01",
    },
  }));
  assert.deepEqual(result.originRef, {
    sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-origin-01" },
    coordinationMessageId: "cbmsg-origin-01",
  });
  assert.equal(result.taskRef.runtime, "node-agent-os");
  assert.equal(result.taskRef.id, "tsk_01JEXAMPLE");
  assert.ok(Object.isFrozen(result.originRef));
  assert.ok(Object.isFrozen(result.originRef.sourceTaskRef));
  assert.equal(validateTaskHandoffEnvelope(result), true);

  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    originRef: {
      sourceTaskRef: { runtime: "browser-agent-os", kind: "task", id: "entity-task-origin-01" },
      coordinationMessageId: "cbmsg-origin-01",
    },
  })), /must remain in its owning runtime/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    originRef: {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-origin-01" },
      coordinationMessageId: "",
    },
  })), /coordinationMessageId/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    originRef: {
      sourceTaskRef: { runtime: "entity-core", kind: "task", id: "entity-task-origin-01" },
      coordinationMessageId: "cbmsg-origin-01",
      rawObjective: "must be rejected",
    },
  })), /contains unsupported field rawObjective/);
});

test("user-originated Entity Core tasks do not impersonate an agent requester", () => {
  const result = createTaskHandoffEnvelope({
    sourceRuntime: "entity-core",
    taskRef: { runtime: "entity-core", kind: "task", id: "entity-task-local-01" },
    requesterKind: "user",
    assignedAgentIds: ["data-scout", "risk-auditor"],
    capabilityId: "finance-news.direct-research",
    inputContractId: "entity-core.user-request.v1",
    status: "waiting_for_approval",
    handoffState: "waiting",
    approvalGate: "commander-human-review",
    approvalState: "unknown",
    createdAt: at,
    updatedAt: at,
  });
  assert.equal(result.requesterKind, "user");
  assert.equal(Object.hasOwn(result, "requesterAgentId"), false);
  assert.equal(result.approvalGate, "commander-human-review");
  assert.equal(result.approvalState, "unknown");
  assert.equal(validateTaskHandoffEnvelope(result), true);
  assert.throws(() => createTaskHandoffEnvelope({
    ...result,
    requesterAgentId: "commander",
  }), /must be omitted when requesterKind is user/);
});

test("Entity Core UUID task IDs remain opaque and do not need a Node/Browser ID format", () => {
  const result = createTaskHandoffEnvelope({
    sourceRuntime: "entity-core",
    taskRef: { runtime: "entity-core", kind: "task", id: "ab23c812-4cde-4c2e-8d1a-0d1edaaab123" },
    requesterAgentId: "commander",
    assignedAgentIds: ["data-scout"],
    capabilityId: "general.public-web-research",
    inputContractId: "entity-core.general.public-web-research.input.v1",
    status: "waiting_for_approval",
    handoffState: "waiting",
    approvalGate: "user-action",
    approvalState: "pending",
    createdAt: at,
    updatedAt: at,
  });
  assert.equal(result.taskRef.id, "ab23c812-4cde-4c2e-8d1a-0d1edaaab123");
  assert.equal(result.missionRef, undefined,
    "Entity Core task records need not be forced to invent a Node-style mission ID");
  assert.equal(result.handoffState, "waiting");
});

test("task handoffs reject mismatched local references, bad approvals and raw input payloads", () => {
  assert.throws(
    () => createTaskHandoffEnvelope(nodeTask({
      missionRef: { runtime: "entity-core", kind: "mission", id: "other-runtime" },
    })),
    /owning runtime's local identifier space/,
  );
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    assignedAgentIds: ["data-scout", "data-scout"],
  })), /cannot contain duplicates/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    approvalGate: "none",
    approvalState: "pending",
  })), /not-required when approvalGate is none/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    input: { raw: "private task body" },
  })), /cannot carry raw payloads or private content/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    prompt: "raw prompt",
  })), /cannot carry raw payloads or private content/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    assignedAgentIds: ["evolution-agent"],
  })), /Evolution Agent is advisory-only/);
  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    requestRef: { runtime: "node-agent-os", kind: "artifact", id: "unexpected" },
  })), /message or inbox message/);
  assert.throws(() => validateTaskHandoffEnvelope(null), /plain JSON object/);
});


test("task handoffs preserve unknown approval metadata without implying that no gate exists", () => {
  const result = createTaskHandoffEnvelope(nodeTask({
    approvalGate: "not_recorded",
    approvalState: "unknown",
  }));
  assert.equal(result.approvalGate, "not_recorded");
  assert.equal(result.approvalState, "unknown");
  assert.equal(validateTaskHandoffEnvelope(result), true);

  assert.throws(() => createTaskHandoffEnvelope(nodeTask({
    approvalGate: "not_recorded",
    approvalState: "pending",
  })), /must be unknown when the source runtime does not record an approval gate/);
  const knownGateUnknownDisposition = createTaskHandoffEnvelope(nodeTask({
    approvalGate: "approved-task",
    approvalState: "unknown",
  }));
  assert.equal(knownGateUnknownDisposition.approvalGate, "approved-task");
  assert.equal(knownGateUnknownDisposition.approvalState, "unknown");
  assert.equal(validateTaskHandoffEnvelope(knownGateUnknownDisposition), true);
});

test("evidence handoff preserves distinct publication, event and retrieval timestamps without copying content", () => {
  const result = createEvidenceHandoffEnvelope(evidence());
  assert.equal(result.kind, "evidence_handoff");
  assert.equal(result.contractId, "evidence-handoff:node-agent-os:fin_01JEXAMPLE");
  assert.equal(result.publishedAtUtc, "2026-12-05T08:00:00.000Z");
  assert.equal(result.eventAtUtc, "2026-12-04T12:30:00.000Z");
  assert.equal(result.retrievedAtUtc, "2026-12-06T09:00:00.000Z");
  assert.equal(result.contentHash, "sha256:" + hashA);
  assert.equal(result.reviewRef.id, "review_01JEXAMPLE");
  assert.equal(result.artifactRef.id, "artifact_01JEXAMPLE");
  assert.equal(result.evidenceType, "public-source-capture");
  assert.equal(result.claim, undefined);
  assert.equal(validateEvidenceHandoffEnvelope(result), true);
  assert.ok(Object.isFrozen(result.sourceRef));
});

test("evidence handoff never invents missing publisher/event dates and permits opaque source references", () => {
  const result = createEvidenceHandoffEnvelope(evidence({
    sourceRef: { kind: "user_supplied_reference", value: "upload_ref_01JEXAMPLE" },
    publishedAtUtc: undefined,
    eventAtUtc: undefined,
    verificationState: "unverified",
    reviewerAgentId: undefined,
    reviewRef: undefined,
  }));
  assert.equal(result.publishedAtUtc, undefined);
  assert.equal(result.eventAtUtc, undefined);
  assert.equal(result.retrievedAtUtc, "2026-12-06T09:00:00.000Z");
  assert.equal(result.freshness, "fresh");
  assert.equal(result.verificationState, "unverified");
});

test("evidence handoffs reject non-UTC dates, unreviewed verified claims and content bodies", () => {
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    publishedAtUtc: "2026-12-05T08:00:00+01:00",
  })), /must be expressed in UTC with Z/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    verificationState: "verified",
    reviewerAgentId: undefined,
  })), /is required when verificationState records an auditor decision/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    content: "raw source excerpt",
  })), /cannot carry raw payloads or private content/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    sourceRef: { kind: "public_url", value: "http://example.com" },
  })), /must be a valid HTTPS source URL/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    sourceRef: { kind: "public_url", value: "https://user:pass@example.com/report" },
  })), /embedded credentials/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    sourceRef: { kind: "public_url", value: "https://example.com/report?token=privatevalue123" },
  })), /credential-bearing query parameters/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    sourceRef: { kind: "read_only_query_ref", value: "SELECT * FROM private_records" },
  })), /opaque local reference, not query text/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    verificationState: "vetoed",
    reviewerAgentId: "commander",
    vetoRef: { runtime: "node-agent-os", kind: "veto", id: "veto_01JEXAMPLE" },
  })), /must be Risk Auditor when verificationState is vetoed/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    verificationState: "vetoed",
    vetoRef: undefined,
  })), /required when verificationState is vetoed/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    verificationState: "failed",
    reviewerAgentId: undefined,
  })), /auditor decision/);
  assert.throws(() => createEvidenceHandoffEnvelope(evidence({
    contentHash: "not-a-hash",
  })), /SHA-256 digest/);
});

test("model invocation links a caller task to a provider-owned local invocation without retaining prompts or outputs", () => {
  const result = createModelInvocationEnvelope(invocation());
  assert.equal(result.kind, "model_invocation");
  assert.equal(result.contractId, "model-invocation:node-agent-os:infer_01JEXAMPLE");
  assert.equal(result.sourceRuntime, "entity-core");
  assert.equal(result.providerRuntime, "node-agent-os");
  assert.equal(result.providerVersion, "0.4.0");
  assert.equal(result.taskRef.id, "ab23c812-4cde-4c2e-8d1a-0d1edaaab123");
  assert.equal(result.invocationRef.id, "infer_01JEXAMPLE");
  assert.equal(result.promptHash, "sha256:" + hashB);
  assert.equal(result.outputHash, "sha256:" + hashA);
  assert.deepEqual(result.usage, { promptTokens: 420, generatedTokens: 180, totalTokens: 600 });
  assert.equal(result.prompt, undefined);
  assert.equal(result.response, undefined);
  assert.equal(validateModelInvocationEnvelope(result), true);
  assert.ok(Object.isFrozen(result.usage));
});

test("model invocation failure metadata requires a sanitized error code and preserves safety disposition", () => {
  const result = createModelInvocationEnvelope(invocation({
    status: "failed",
    outputHash: undefined,
    errorCode: "local_model_timeout",
    safetyDisposition: "not_evaluated",
  }));
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "local_model_timeout");
  assert.equal(result.outputHash, undefined);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    status: "failed",
    outputHash: undefined,
    errorCode: undefined,
  })), /required for failed or timed-out/);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    prompt: "private system prompt",
  })), /cannot carry raw payloads or private content/);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    privateMemory: ["another agent's private note"],
  })), /cannot carry raw payloads or private content/);
});

test("model invocation enforces caller/provider reference boundaries and bounded usage", () => {
  assert.throws(() => createModelInvocationEnvelope(invocation({
    invocationRef: { runtime: "browser-agent-os", kind: "model-invocation", id: "inv_wrong_runtime" },
  })), /must remain in its owning runtime's local identifier space/);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    stepRef: { runtime: "node-agent-os", kind: "step", id: "step_wrong_runtime" },
  })), /must remain in its owning runtime's local identifier space/);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    usage: { promptTokens: -1 },
  })), /must be an integer/);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    durationMs: 3_600_001,
  })), /must be an integer/);
  assert.throws(() => createModelInvocationEnvelope(invocation({
    errorCode: "Local model failed: password=abcdef123",
  })), /safe characters|machine-readable/);
});

test("execution receipt links a real agent outcome to tool, model, checkpoint, evidence and independent review references", () => {
  const result = createExecutionReceiptEnvelope(executionReceipt());
  assert.equal(result.kind, "execution_receipt");
  assert.equal(result.contractId, "execution-receipt:browser-agent-os:receipt_01JEXAMPLE");
  assert.equal(result.sourceRuntime, "browser-agent-os");
  assert.equal(result.receiptRef.id, "receipt_01JEXAMPLE");
  assert.equal(result.taskRef.id, "task_01JEXAMPLE");
  assert.equal(result.runRef.id, "run_01JEXAMPLE");
  assert.equal(result.stepRef.id, "research-and-summarize");
  assert.equal(result.agentId, "data-scout");
  assert.equal(result.outcome, "completed");
  assert.equal(result.resultHash, "sha256:" + hashA);
  assert.equal(result.modelInvocationRefs[0].id, "infer_01JEXAMPLE");
  assert.equal(result.toolInvocationRefs[0].kind, "tool-invocation");
  assert.equal(result.checkpointRefs[0].id, "checkpoint_01JEXAMPLE");
  assert.equal(result.evidenceRefs[0].runtime, "node-agent-os");
  assert.equal(result.verificationStatus, "passed");
  assert.equal(result.reviewerAgentId, "risk-auditor");
  assert.equal(result.verificationRef.id, "verification_01JEXAMPLE");
  assert.equal(validateExecutionReceiptEnvelope(result), true);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.modelInvocationRefs));
  assert.ok(Object.isFrozen(result.modelInvocationRefs[0]));
});

test("execution receipt can represent a real blocked or waiting attempt without inventing a deliverable", () => {
  const waiting = createExecutionReceiptEnvelope(executionReceipt({
    outcome: "waiting_for_input",
    resultRef: undefined,
    resultHash: undefined,
    verificationStatus: "not_recorded",
    reviewerAgentId: undefined,
    verificationRef: undefined,
    verificationAtUtc: undefined,
    toolInvocationRefs: [],
    modelInvocationRefs: [],
    checkpointRefs: [],
    evidenceRefs: [],
  }));
  assert.equal(waiting.outcome, "waiting_for_input");
  assert.equal(waiting.resultRef, undefined);
  assert.deepEqual(waiting.modelInvocationRefs, []);
  const blocked = createExecutionReceiptEnvelope(executionReceipt({
    outcome: "blocked",
    resultRef: undefined,
    resultHash: undefined,
    verificationStatus: "not_recorded",
    reviewerAgentId: undefined,
    verificationRef: undefined,
    verificationAtUtc: undefined,
    errorCode: "permission_denied",
  }));
  assert.equal(blocked.errorCode, "permission_denied");
});

test("completed execution receipt requires a result reference or result hash", () => {
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    resultRef: undefined,
    resultHash: undefined,
  })), /required when an execution receipt reports completed work/);
});

test("execution receipt requires an independent reviewer and proof reference for recorded pass/fail decisions", () => {
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    reviewerAgentId: "data-scout",
  })), /must identify an agent other than the worker/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    verificationRef: undefined,
  })), /requires reviewerAgentId, verificationRef and verificationAtUtc/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    verificationAtUtc: undefined,
  })), /requires reviewerAgentId, verificationRef and verificationAtUtc/);
});

test("execution receipt enforces time order, local task/run identity and machine-readable failure codes", () => {
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    endedAtUtc: "2026-12-06T09:59:59.000Z",
  })), /cannot be earlier than its corresponding/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    recordedAtUtc: "2026-12-06T10:00:59.000Z",
  })), /cannot be earlier than its corresponding/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    taskRef: { runtime: "node-agent-os", kind: "task", id: "task_01JEXAMPLE" },
  })), /must remain in its owning runtime's local identifier space/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    runRef: { runtime: "node-agent-os", kind: "run", id: "run_01JEXAMPLE" },
  })), /must remain in its owning runtime's local identifier space/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    outcome: "failed",
    resultRef: undefined,
    resultHash: undefined,
    errorCode: undefined,
    verificationStatus: "not_recorded",
    reviewerAgentId: undefined,
    verificationRef: undefined,
    verificationAtUtc: undefined,
  })), /is required for failed, blocked or interrupted/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    outcome: "failed",
    resultRef: undefined,
    resultHash: undefined,
    errorCode: "Provider failed Bearer private-secret-token",
    verificationStatus: "not_recorded",
    reviewerAgentId: undefined,
    verificationRef: undefined,
    verificationAtUtc: undefined,
  })), /safe characters|machine-readable/);
});

test("execution receipt rejects duplicate invocation references and raw payloads", () => {
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    modelInvocationRefs: [
      { runtime: "browser-agent-os", kind: "model-invocation", id: "infer_01JEXAMPLE" },
      { runtime: "browser-agent-os", kind: "model-invocation", id: "infer_01JEXAMPLE" },
    ],
  })), /cannot contain duplicate references/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    prompt: "private user prompt",
  })), /cannot carry raw payloads or private content/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    result: { answer: "private answer text" },
  })), /cannot carry raw payloads or private content/);
  assert.throws(() => createExecutionReceiptEnvelope(executionReceipt({
    toolInvocationRefs: [{ runtime: "browser-agent-os", kind: "artifact", id: "wrong-kind" }],
  })), /must be tool-invocation/);
});

