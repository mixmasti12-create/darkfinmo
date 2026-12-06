import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createBrowserAgentOSHandoffProjection,
  BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID,
} from "../src/browser-agent-os/handoff-projections.mjs";
import {
  validateTaskHandoffEnvelope,
  validateEvidenceHandoffEnvelope,
} from "../shared/agent-handoff-contract.mjs";

const createdAt = "2026-12-06T10:00:00.000Z";
const retrievedAt = "2026-12-06T10:05:00.000Z";
const expiresAt = "2026-12-06T11:05:00.000Z";

function task(overrides = {}) {
  return {
    taskId: "tsk_browser_private_001",
    missionId: "mis_browser_private_001",
    parentTaskId: null,
    handoffMessageId: "msg_browser_private_001",
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "A private research task objective that must not leave IndexedDB.",
    status: "queued",
    input: { privateQuery: "Private task input must never be copied." },
    output: { privateResult: "Private output must never be copied." },
    outputHash: "sha256:" + "d".repeat(64),
    verificationStatus: "pending",
    attempts: 0,
    leaseUntil: null,
    createdAt,
    updatedAt: createdAt,
    completedAt: null,
    ...overrides,
  };
}

function mission(overrides = {}) {
  return {
    missionId: "mis_browser_private_001",
    objective: "Private mission objective must not leave IndexedDB.",
    scope: "finance_only",
    status: "running",
    createdByAgentId: "commander",
    createdAt,
    updatedAt: createdAt,
    tasks: [task()],
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    factId: "fact_browser_private_001",
    missionId: "mis_browser_private_001",
    taskId: "tsk_browser_private_001",
    agentId: "data-scout",
    domain: "www.rbi.org.in",
    sourceName: "Official financial source",
    publicationDate: "2026-12-06T09:00:00.000Z",
    eventDate: "2026-12-05T00:00:00.000Z",
    claim: "Private source claim must not leave IndexedDB.",
    sourceLocation: "https://www.rbi.org.in/example",
    retrievedAtUtc: retrievedAt,
    freshness: { status: "fresh", expiresAt, ageSeconds: 0 },
    content: "Private source content must not leave IndexedDB.",
    contentSha256: "sha256:" + "a".repeat(64),
    verificationStatus: "unverified_search_lead",
    idempotencyKey: "browser-private-evidence-key",
    createdAt,
    ...overrides,
  };
}

function fixtureCore({ missions, evidenceRows } = {}) {
  const calls = [];
  return {
    calls,
    async listMissions(limit) {
      calls.push(["listMissions", limit]);
      return missions ?? [mission()];
    },
    async listStored(storeName, input) {
      calls.push(["listStored", storeName, input]);
      assert.equal(storeName, "evidence");
      return evidenceRows ?? [evidence()];
    },
  };
}

test("Browser Agent OS projects task and evidence records without copying private content", async () => {
  const core = fixtureCore();
  const projection = createBrowserAgentOSHandoffProjection({
    core,
    now: () => new Date(createdAt),
  });
  const result = await projection.project();

  assert.equal(result.sourceRuntime, "browser-agent-os");
  assert.equal(result.readOnly, true);
  assert.equal(result.generatedAt, createdAt);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.evidence.length, 1);

  const item = result.tasks[0];
  assert.equal(validateTaskHandoffEnvelope(item), true);
  assert.equal(item.taskRef.id, "tsk_browser_private_001");
  assert.equal(item.missionRef.id, "mis_browser_private_001");
  assert.equal(item.requestRef.id, "msg_browser_private_001");
  assert.equal(item.assignedAgentIds[0], "data-scout");
  assert.equal(item.requesterAgentId, "commander");
  assert.equal(item.inputContractId, BROWSER_AGENT_OS_TASK_INPUT_CONTRACT_ID);
  assert.match(item.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(item.status, "queued");
  assert.equal(item.handoffState, "requested");
  assert.equal(item.approvalGate, "not_recorded");
  assert.equal(item.approvalState, "unknown");

  const fact = result.evidence[0];
  assert.equal(validateEvidenceHandoffEnvelope(fact), true);
  assert.equal(fact.evidenceRef.id, "fact_browser_private_001");
  assert.equal(fact.taskRef.id, "tsk_browser_private_001");
  assert.equal(fact.missionRef.id, "mis_browser_private_001");
  assert.equal(fact.sourceRef.kind, "public_url");
  assert.equal(fact.sourceRef.value, "https://www.rbi.org.in/example");
  assert.equal(fact.publisher, "Official financial source");
  assert.equal(fact.publishedAtUtc, "2026-12-06T09:00:00.000Z");
  assert.equal(fact.eventAtUtc, "2026-12-05T00:00:00.000Z");
  assert.equal(fact.retrievedAtUtc, retrievedAt);
  assert.equal(fact.expiresAtUtc, expiresAt);
  assert.equal(fact.ttlSeconds, 3600);
  assert.equal(fact.verificationState, "unverified");
  assert.equal(fact.contentHash, "sha256:" + "a".repeat(64));

  const serialized = JSON.stringify(result);
  for (const privateValue of [
    "A private research task objective",
    "Private task input must never be copied",
    "Private output must never be copied",
    "Private mission objective must not leave",
    "Private source claim must not leave",
    "Private source content must not leave",
    "browser-private-evidence-key",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }

  assert.deepEqual(core.calls, [
    ["listMissions", 80],
    ["listStored", "evidence", { limit: 100 }],
  ]);
  assert.equal(result.summary.tasks.projected, 1);
  assert.equal(result.summary.evidence.projected, 1);
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(
    result.metadataCoverage.modelInvocations,
    "no_model_invocation_writer_found_in_current_browser_runtime; tool_invocations_are_not_model_invocations",
  );
});

test("Browser Agent OS preserves only full timestamped publication and event dates, never fabricating precision", async () => {
  const core = fixtureCore({
    evidenceRows: [evidence({ publicationDate: "2026-12-06", eventDate: "5 December 2026" })],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].publishedAtUtc, undefined);
  assert.equal(result.evidence[0].eventAtUtc, undefined);
  assert.equal(
    result.metadataCoverage.evidencePublicationAndEventDates,
    "date_only_source_values_omitted_until_shared_contract_supports_day_precision",
  );
});

test("Browser Agent OS projection rejects invalid status, Evolution assignment and uncorrelated evidence", async () => {
  const core = fixtureCore({
    missions: [mission({ tasks: [
      task(),
      task({ taskId: "tsk_bad_status", status: "invented_status" }),
      task({ taskId: "tsk_evolution", agentId: "evolution-agent" }),
      task({ taskId: "tsk_valid" }),
    ] })],
    evidenceRows: [
      evidence({ sourceLocation: "http://example.org/insecure" }),
      evidence({ agentId: "ux-intelligence" }),
      evidence({ taskId: "tsk_missing" }),
    ],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.tasks.length, 2);
  assert.deepEqual(result.tasks.map((item) => item.taskRef.id), ["tsk_browser_private_001", "tsk_valid"]);
  assert.equal(result.evidence.length, 0);
  assert.equal(result.skipped.tasks.length, 2);
  assert.equal(result.skipped.evidence.length, 3);
  const skipped = JSON.stringify(result.skipped);
  assert.equal(skipped.includes("Private"), false);
  assert.equal(skipped.includes("insecure"), false);
  assert.ok(result.skipped.tasks.every((entry) => entry.reasonCode));
  assert.ok(result.skipped.evidence.every((entry) => entry.reasonCode));
});

test("Browser Agent OS projection is bounded and reports rows omitted by task and evidence limits", async () => {
  const core = fixtureCore({
    missions: [mission({ tasks: [
      task({ taskId: "tsk_first" }),
      task({ taskId: "tsk_second" }),
    ] })],
    evidenceRows: [evidence(), evidence({ factId: "fact_second" })],
  });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project({
    missionLimit: 50_000,
    taskLimit: 1,
    evidenceLimit: 5000,
  });
  assert.deepEqual(core.calls, [
    ["listMissions", 200],
    ["listStored", "evidence", { limit: 500 }],
  ]);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.summary.tasks.omittedByLimit, 1);
  assert.equal(result.evidence.length, 2);
});

test("Browser Agent OS projection exposes only a read method and fails closed without source readers", async () => {
  assert.throws(
    () => createBrowserAgentOSHandoffProjection({ core: {} }),
    /requires mission and read-only stored-record adapters/,
  );
  const projection = createBrowserAgentOSHandoffProjection({
    core: fixtureCore({ missions: [], evidenceRows: [] }),
    now: () => new Date(createdAt),
  });
  assert.deepEqual(Object.keys(projection), ["project"]);
  assert.equal(typeof projection.project, "function");
});

test("Browser Agent OS core exposes the projection through a GET-only route", async () => {
  const core = await readFile(new URL("../src/browser-agent-os/core.ts", import.meta.url), "utf8");
  assert.match(core, /createBrowserAgentOSHandoffProjection/);
  assert.match(core, /method === "GET" && route === "\/handoffs"/);
  assert.doesNotMatch(core, /method === "POST" && route === "\/handoffs"/);
  assert.match(core, /listStored\(storeName: "evidence"/);
});
