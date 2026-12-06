import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createNodeAgentOSHandoffAdapter,
  projectNodeAgentOSEvidenceHandoff,
  projectNodeAgentOSModelInvocationHandoff,
  projectNodeAgentOSTaskHandoff,
} from "./handoff-adapter.mjs";

const at = "2026-12-06T13:00:00.000Z";
const hash = value => "sha256:" + createHash("sha256").update(value).digest("hex");

function task(overrides = {}) {
  return {
    taskId: "task_01",
    missionId: "mission_01",
    parentTaskId: null,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "PRIVATE OBJECTIVE: investigate a listed company.",
    status: "queued",
    priority: 3,
    input: { symbol: "INFY", privateNote: "RAW TASK INPUT MUST NOT LEAK" },
    output: null,
    outputHash: null,
    verificationStatus: "pending",
    attempts: 0,
    leaseUntil: null,
    createdAt: at,
    updatedAt: at,
    completedAt: null,
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    factId: "fact_01",
    missionId: "mission_01",
    domain: "market_data",
    claim: "PRIVATE EVIDENCE CLAIM MUST NOT LEAK",
    sourceLocation: "https://example.com/filing",
    retrievedAtUtc: at,
    ttlSeconds: 600,
    content: "PRIVATE EVIDENCE BODY MUST NOT LEAK",
    contentSha256: hash("private evidence body"),
    recordedByAgentId: "data-scout",
    freshness: { status: "fresh", expiresAt: "2026-12-06T13:10:00.000Z" },
    createdAt: at,
    ...overrides,
  };
}

test("Node task projection emits only stable metadata and a digest of the private input", () => {
  const projected = projectNodeAgentOSTaskHandoff(task());
  assert.equal(projected.sourceRuntime, "node-agent-os");
  assert.deepEqual(projected.taskRef, { runtime: "node-agent-os", kind: "task", id: "task_01" });
  assert.deepEqual(projected.missionRef, { runtime: "node-agent-os", kind: "mission", id: "mission_01" });
  assert.equal(projected.requesterAgentId, "commander");
  assert.deepEqual(projected.assignedAgentIds, ["data-scout"]);
  assert.equal(projected.status, "queued");
  assert.equal(projected.handoffState, "requested");
  assert.equal(projected.approvalGate, "not_recorded");
  assert.equal(projected.approvalState, "unknown");
  assert.match(projected.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(projected).includes("PRIVATE OBJECTIVE"), false);
  assert.equal(JSON.stringify(projected).includes("RAW TASK INPUT MUST NOT LEAK"), false);
  assert.equal(Object.hasOwn(projected, "input"), false);
  assert.equal(Object.hasOwn(projected, "objective"), false);

  const unverifiedCompletion = projectNodeAgentOSTaskHandoff(task({
    status: "completed", verificationStatus: "pending",
  }));
  assert.equal(unverifiedCompletion.handoffState, "review_requested");
  const verifiedCompletion = projectNodeAgentOSTaskHandoff(task({
    status: "completed", verificationStatus: "passed",
  }));
  assert.equal(verifiedCompletion.handoffState, "completed");
  const rejectedCompletion = projectNodeAgentOSTaskHandoff(task({
    status: "completed", verificationStatus: "failed",
  }));
  assert.equal(rejectedCompletion.handoffState, "blocked");
});

test("Node task projection preserves local parent lineage and maps lifecycle states", () => {
  const projected = projectNodeAgentOSTaskHandoff(task({
    parentTaskId: "parent_01",
    status: "waiting_children",
    leaseUntil: "2026-12-06T13:02:00.000Z",
  }));
  assert.deepEqual(projected.parentTaskRef, { runtime: "node-agent-os", kind: "task", id: "parent_01" });
  assert.equal(projected.handoffState, "waiting");
  assert.equal(projected.leaseExpiresAt, "2026-12-06T13:02:00.000Z");
  assert.throws(() => projectNodeAgentOSTaskHandoff(task({ status: "unknown_status" })), /cannot be projected safely/);
  assert.throws(() => projectNodeAgentOSTaskHandoff(task({ agentId: "evolution-agent" })), /Evolution Agent is advisory-only/);
});

test("Node evidence projection exposes provenance hashes and timestamps, not evidence content", () => {
  const projected = projectNodeAgentOSEvidenceHandoff(evidence());
  assert.equal(projected.sourceRuntime, "node-agent-os");
  assert.deepEqual(projected.evidenceRef, { runtime: "node-agent-os", kind: "evidence", id: "fact_01" });
  assert.deepEqual(projected.sourceRef, { kind: "public_url", value: "https://example.com/filing" });
  assert.equal(projected.ownerAgentId, "data-scout");
  assert.equal(projected.contentHash, evidence().contentSha256);
  assert.equal(projected.retrievedAtUtc, at);
  assert.equal(projected.expiresAtUtc, "2026-12-06T13:10:00.000Z");
  assert.equal(projected.verificationState, "unverified");
  const json = JSON.stringify(projected);
  assert.equal(json.includes("PRIVATE EVIDENCE CLAIM"), false);
  assert.equal(json.includes("PRIVATE EVIDENCE BODY"), false);
  assert.equal(Object.hasOwn(projected, "claim"), false);
  assert.equal(Object.hasOwn(projected, "content"), false);
});

test("Node evidence projection replaces query-bearing or non-public sources with opaque references", () => {
  const projected = projectNodeAgentOSEvidenceHandoff(evidence({
    sourceLocation: "https://example.com/file?api_key=DO_NOT_EXPOSE&view=latest",
  }));
  assert.deepEqual(projected.sourceRef, { kind: "internal_record", value: "node-agent-os:evidence:fact_01" });
  assert.equal(JSON.stringify(projected).includes("DO_NOT_EXPOSE"), false);
  assert.equal(JSON.stringify(projected).includes("api_key"), false);

  const credentialPath = projectNodeAgentOSEvidenceHandoff(evidence({
    sourceLocation: "https://example.com/Bearer abcdefghijklmnopqrstuvwxyz123456",
  }));
  assert.equal(credentialPath.sourceRef.kind, "internal_record");
  assert.equal(JSON.stringify(credentialPath).includes("abcdefghijklmnopqrstuvwxyz123456"), false);
});

test("Node model invocation projection omits raw errors and records only bounded usage metadata", () => {
  const projected = projectNodeAgentOSModelInvocationHandoff({
    runId: "infer_01",
    agentId: "quant-strategist",
    modelName: "local-finance-model",
    status: "failed",
    usage: { promptTokens: 12, generatedTokens: 7, unsupportedField: "ignored" },
    outputHash: null,
    error: "PRIVATE PROMPT AND PROVIDER ERROR MUST NOT LEAK",
    createdAt: at,
  });
  assert.equal(projected.providerKind, "local_agent_os");
  assert.equal(projected.executionLocation, "node-local");
  assert.equal(projected.status, "failed");
  assert.equal(projected.errorCode, "model_invocation_failed");
  assert.deepEqual(projected.usage, { promptTokens: 12, generatedTokens: 7, totalTokens: 19 });
  assert.equal(JSON.stringify(projected).includes("PRIVATE PROMPT"), false);
  assert.equal(Object.hasOwn(projected, "error"), false);
  assert.equal(Object.hasOwn(projected, "prompt"), false);
});

test("adapter lists are read-only, bounded, filtered and independently projected", () => {
  const calls = [];
  const core = {
    listMissions(limit) {
      calls.push(["missions", limit]);
      return [{
        missionId: "mission_01",
        tasks: [task({ taskId: "task_old", updatedAt: "2026-12-05T13:00:00.000Z" }), task({ taskId: "task_new", updatedAt: at })],
      }];
    },
    listEvidence(missionId, limit) {
      calls.push(["evidence", missionId, limit]);
      return [evidence(), evidence({ factId: "fact_other", recordedByAgentId: "risk-auditor" })];
    },
    listModelInvocations(input) {
      calls.push(["models", input]);
      return [
        {
          runId: "infer_01", agentId: "quant-strategist", modelName: "local-finance-model",
          status: "succeeded", usage: { promptTokens: 2, generatedTokens: 3 }, outputHash: hash("result"), createdAt: at,
        },
        {
          runId: "infer_02", agentId: "data-scout", modelName: "local-research-model",
          status: "succeeded", usage: { promptTokens: 4, generatedTokens: 5 }, outputHash: hash("research"), createdAt: at,
        },
      ];
    },
  };
  const adapter = createNodeAgentOSHandoffAdapter(core);
  const result = adapter.listAll({ limit: 1, agentId: "data-scout" });
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].taskRef.id, "task_new");
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].ownerAgentId, "data-scout");
  assert.equal(result.modelInvocations.length, 1);
  assert.equal(result.modelInvocations[0].agentId, "data-scout");
  assert.deepEqual(calls[0], ["missions", 100]);
  assert.deepEqual(calls[1], ["evidence", null, 200]);
  assert.deepEqual(calls[2], ["models", { agentId: "data-scout", limit: 200 }]);
  assert.equal(Object.isFrozen(result), true);
});

test("adapter requires source readers and never accepts a writable-only core", () => {
  assert.throws(() => createNodeAgentOSHandoffAdapter({}), /read-only mission, evidence and model-invocation readers/);
});
