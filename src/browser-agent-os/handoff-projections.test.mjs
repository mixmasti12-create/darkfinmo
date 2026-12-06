import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createBrowserAgentOSHandoffProjection,
} from "./handoff-projections.mjs";
import {
  validateTaskHandoffEnvelope,
  validateEvidenceHandoffEnvelope,
} from "../../shared/agent-handoff-contract.mjs";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const at = "2026-12-06T14:00:00.000Z";
const digest = "sha256:" + "a".repeat(64);

function task(overrides = {}) {
  return {
    taskId: "task_browser_01",
    missionId: "mission_browser_01",
    parentTaskId: null,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Private task objective must not be exported.",
    status: "queued",
    input: { symbol: "INFY", privateQuery: "PRIVATE TASK INPUT MUST NOT LEAK" },
    createdAt: at,
    updatedAt: at,
    verificationStatus: "pending",
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    factId: "fact_browser_01",
    missionId: "mission_browser_01",
    taskId: "task_browser_01",
    agentId: "data-scout",
    domain: "rbi.org.in",
    sourceName: "Reserve Bank of India",
    publicationDate: "2026-12-05T10:00:00Z",
    eventDate: "2026-12-05",
    claim: "PRIVATE EVIDENCE CLAIM MUST NOT LEAK",
    sourceLocation: "https://www.rbi.org.in/example",
    retrievedAtUtc: at,
    ttlSeconds: 3600,
    freshness: { status: "fresh", expiresAt: "2026-12-06T15:00:00.000Z" },
    content: "PRIVATE EVIDENCE BODY MUST NOT LEAK",
    contentSha256: digest,
    verificationStatus: "unverified_search_lead",
    ...overrides,
  };
}

function fakeCore({ tasks = [task()], evidenceRows = [evidence()] } = {}) {
  const calls = [];
  return {
    calls,
    async listMissions(limit) {
      calls.push(["missions", limit]);
      return [{ missionId: "mission_browser_01", tasks }];
    },
    async listStored(name, input) {
      calls.push(["stored", name, input]);
      assert.equal(name, "evidence");
      return evidenceRows;
    },
  };
}

test("Browser Agent OS projection emits local task/evidence envelopes without private content", async () => {
  const core = fakeCore();
  const result = await createBrowserAgentOSHandoffProjection({
    core, now: () => new Date(at),
  }).project();

  assert.equal(result.sourceRuntime, "browser-agent-os");
  assert.equal(result.readOnly, true);
  assert.equal(result.generatedAt, at);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.evidence.length, 1);
  assert.equal(validateTaskHandoffEnvelope(result.tasks[0]), true);
  assert.equal(validateEvidenceHandoffEnvelope(result.evidence[0]), true);

  const taskEnvelope = result.tasks[0];
  assert.deepEqual(taskEnvelope.taskRef, { runtime: "browser-agent-os", kind: "task", id: "task_browser_01" });
  assert.deepEqual(taskEnvelope.missionRef, { runtime: "browser-agent-os", kind: "mission", id: "mission_browser_01" });
  assert.equal(taskEnvelope.requesterType, "agent");
  assert.equal(taskEnvelope.requesterAgentId, "commander");
  assert.deepEqual(taskEnvelope.assignedAgentIds, ["data-scout"]);
  assert.equal(taskEnvelope.status, "queued");
  assert.equal(taskEnvelope.handoffState, "requested");
  assert.equal(taskEnvelope.approvalGate, "not_recorded");
  assert.equal(taskEnvelope.approvalState, "unknown");
  assert.match(taskEnvelope.inputHash, /^sha256:[a-f0-9]{64}$/);

  const fact = result.evidence[0];
  assert.deepEqual(fact.evidenceRef, { runtime: "browser-agent-os", kind: "evidence", id: "fact_browser_01" });
  assert.deepEqual(fact.taskRef, { runtime: "browser-agent-os", kind: "task", id: "task_browser_01" });
  assert.equal(fact.ownerAgentId, "data-scout");
  assert.equal(fact.publisher, "Reserve Bank of India");
  assert.equal(fact.publishedAtUtc, "2026-12-05T10:00:00.000Z");
  assert.equal(fact.eventAtUtc, undefined, "date-only source dates are not converted into invented UTC instants");
  assert.equal(fact.verificationState, "unverified");
  assert.equal(fact.freshness, "fresh");

  const serialized = JSON.stringify(result);
  for (const secret of [
    "Private task objective",
    "PRIVATE TASK INPUT",
    "PRIVATE EVIDENCE CLAIM",
    "PRIVATE EVIDENCE BODY",
  ]) assert.equal(serialized.includes(secret), false, secret + " must not be exported");
  assert.equal(Object.hasOwn(taskEnvelope, "input"), false);
  assert.equal(Object.hasOwn(fact, "content"), false);
});

test("Browser Agent OS projection bounds reads and reports omitted work", async () => {
  const tasks = Array.from({ length: 4 }, (_, index) => task({
    taskId: "task_" + index,
    updatedAt: new Date(Date.parse(at) + index * 1000).toISOString(),
  }));
  const core = fakeCore({ tasks, evidenceRows: [] });
  const result = await createBrowserAgentOSHandoffProjection({
    core, now: () => new Date(at),
  }).project({ missionLimit: 999, taskLimit: 2, evidenceLimit: 999 });
  assert.equal(result.tasks.length, 2);
  assert.equal(result.summary.tasks.sourceRows, 4);
  assert.equal(result.summary.tasks.omittedByLimit, 2);
  assert.deepEqual(core.calls, [
    ["missions", 100],
    ["stored", "evidence", { limit: 200 }],
  ]);
});

test("Browser Agent OS evidence source URLs with signed parameters or embedded credentials become opaque refs", async () => {
  const core = fakeCore({
    tasks: [],
    evidenceRows: [
      evidence({ factId: "signed_01", sourceLocation: "https://example.com/doc?signature=do-not-export" }),
      evidence({ factId: "credential_01", sourceLocation: "https://user:password@example.com/doc" }),
      evidence({ factId: "bearer_01", sourceLocation: "https://example.com/Bearer abcdefghijklmnopqrstuvwxyz123456" }),
    ],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(at) }).project();
  assert.equal(result.evidence.length, 3);
  for (const fact of result.evidence) {
    assert.equal(fact.sourceRef.kind, "internal_record");
  }
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("do-not-export"), false);
  assert.equal(serialized.includes("password"), false);
  assert.equal(serialized.includes("abcdefghijklmnopqrstuvwxyz123456"), false);
});

test("Browser Agent OS projection skips malformed rows without exporting source error text", async () => {
  const core = fakeCore({
    tasks: [task({ status: "future_private_state", objective: "PRIVATE BAD ROW" })],
    evidenceRows: [evidence({ retrievedAtUtc: "not-a-date", content: "PRIVATE BAD EVIDENCE" })],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(at) }).project();
  assert.equal(result.tasks.length, 0);
  assert.equal(result.evidence.length, 0);
  assert.equal(result.skipped.tasks[0].reasonCode, "unsupported_source_status");
  assert.equal(result.skipped.evidence[0].reasonCode, "invalid_source_metadata");
  assert.equal(JSON.stringify(result).includes("PRIVATE BAD"), false);
});

test("Browser Agent OS does not invent model invocation records from tool invocations", async () => {
  const core = fakeCore({ tasks: [], evidenceRows: [] });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(at) }).project();
  assert.deepEqual(result.modelInvocations, []);
  assert.equal(result.metadataCoverage.modelInvocations, "no_persisted_browser_model_invocation_writer");
  assert.equal(result.summary.modelInvocations.sourceRows, 0);
});

test("Browser Agent OS handoff projection rejects writable-only or missing source adapters", () => {
  assert.throws(() => createBrowserAgentOSHandoffProjection({ core: {} }), /mission and evidence read methods/);
});
