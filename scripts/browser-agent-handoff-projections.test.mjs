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
  validateModelInvocationEnvelope,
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

function modelInvocation(overrides = {}) {
  return {
    runId: "infer_browser_private_001",
    taskRunId: "run_browser_001",
    taskId: "tsk_browser_private_001",
    missionId: "mis_browser_private_001",
    agentId: "data-scout",
    stepId: "agent-model-action",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId: "qwen3.5-0.5b",
    executionLocation: "browser",
    promptTemplateId: "browser-agent-os.specialist-action.v1",
    promptHash: "sha256:" + "b".repeat(64),
    inputContractId: "browser-agent-os.specialist-action.input.v1",
    outputContractId: "browser-agent-os.specialist-action.output.v1",
    status: "succeeded",
    outputHash: "sha256:" + "c".repeat(64),
    durationMs: 1530,
    usage: { promptTokens: 420, generatedTokens: 180 },
    safetyDisposition: "not_evaluated",
    idempotencyKey: "task:tsk_browser_private_001:run_browser_001:agent-model-action:v1",
    privatePrompt: "PRIVATE MODEL PROMPT MUST NOT LEAVE",
    privateResponse: "PRIVATE MODEL RESPONSE MUST NOT LEAVE",
    createdAt,
    ...overrides,
  };
}

function fixtureCore({ missions, evidenceRows, modelInvocations } = {}) {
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
    async listModelInvocations(input) {
      calls.push(["listModelInvocations", input]);
      return modelInvocations ?? [];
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
    ["listModelInvocations", { limit: 200 }],
  ]);
  assert.equal(result.summary.tasks.projected, 1);
  assert.equal(result.summary.evidence.projected, 1);
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(
    result.metadataCoverage.modelInvocations,
    "source_native_browser_local_model_calls_hashes_and_metadata_only; tool_invocations_are_excluded",
  );
});

test("Browser Agent OS projects source-native model invocation metadata without prompt or response content", async () => {
  const core = fixtureCore({ modelInvocations: [modelInvocation()] });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.modelInvocations.length, 1);
  const invocation = result.modelInvocations[0];
  assert.equal(validateModelInvocationEnvelope(invocation), true);
  assert.equal(invocation.sourceRuntime, "browser-agent-os");
  assert.equal(invocation.providerRuntime, "browser-agent-os");
  assert.equal(invocation.invocationRef.id, "infer_browser_private_001");
  assert.deepEqual(invocation.taskRef, {
    runtime: "browser-agent-os", kind: "task", id: "tsk_browser_private_001",
  });
  assert.deepEqual(invocation.stepRef, {
    runtime: "browser-agent-os", kind: "step", id: "agent-model-action",
  });
  assert.equal(invocation.agentId, "data-scout");
  assert.equal(invocation.providerId, "browser-webgpu");
  assert.equal(invocation.providerKind, "browser_webllm");
  assert.equal(invocation.modelId, "qwen3.5-0.5b");
  assert.equal(invocation.promptHash, "sha256:" + "b".repeat(64));
  assert.equal(invocation.inputContractId, "browser-agent-os.specialist-action.input.v1");
  assert.equal(invocation.outputContractId, "browser-agent-os.specialist-action.output.v1");
  assert.equal(invocation.outputHash, "sha256:" + "c".repeat(64));
  assert.equal(invocation.durationMs, 1530);
  assert.deepEqual(invocation.usage, { promptTokens: 420, generatedTokens: 180 });
  assert.equal(invocation.safetyDisposition, "not_evaluated");
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("PRIVATE MODEL PROMPT"), false);
  assert.equal(serialized.includes("PRIVATE MODEL RESPONSE"), false);
  assert.equal(serialized.includes("idempotencyKey"), false);
  assert.equal(result.summary.modelInvocations.projected, 1);
  assert.equal(result.skipped.modelInvocations.length, 0);
});

test("Browser Agent OS skips invocation rows whose task, mission or agent correlation is invalid", async () => {
  const core = fixtureCore({ modelInvocations: [
    modelInvocation({ agentId: "quant-strategist" }),
    modelInvocation({ taskId: "tsk_missing" }),
    modelInvocation({ missionId: "mis_outside_finance" }),
    modelInvocation({ status: "invented_status" }),
  ] });
  const result = await createBrowserAgentOSHandoffProjection({ core, now: () => new Date(createdAt) }).project();
  assert.equal(result.modelInvocations.length, 0);
  assert.equal(result.skipped.modelInvocations.length, 3, "the non-finance mission is excluded before row projection");
  assert.ok(result.skipped.modelInvocations.every((row) => row.reasonCode));
  assert.equal(JSON.stringify(result.skipped).includes("PRIVATE MODEL"), false);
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
      task(),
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
    ["listModelInvocations", { limit: 200 }],
  ]);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.summary.tasks.omittedByLimit, 1);
  assert.equal(result.evidence.length, 2);
});

test("Browser Agent OS projection exposes only a read method and fails closed without source readers", async () => {
  assert.throws(
    () => createBrowserAgentOSHandoffProjection({ core: {} }),
    /requires mission, evidence and read-only model-invocation adapters/,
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
  const declarations = await readFile(new URL("../src/browser-agent-os/handoff-projections.d.mts", import.meta.url), "utf8");
  assert.match(declarations, /modelInvocationLimit\?: number/);
  assert.match(declarations, /listModelInvocations\(/);
  assert.match(declarations, /modelInvocations: readonly Record<string, unknown>\[\]/);
  assert.match(declarations, /skipped:[\s\S]*modelInvocations/);
  assert.match(core, /createBrowserAgentOSHandoffProjection/);
  assert.match(core, /method === "GET" && route === "\/handoffs"/);
  assert.doesNotMatch(core, /method === "POST" && route === "\/handoffs"/);
  assert.match(core, /listStored\(storeName: "evidence"/);
  assert.match(core, /async recordModelInvocation/);
  assert.match(core, /method === "POST" && route === "\/runtime\/model-invocations"/);
  assert.match(core, /writeForActiveRun\(agentId, taskId, taskRunId, \["invocations", "trace"\]/);
  assert.match(core, /const sameContent = existing\.missionId === missionId/);
  assert.match(core, /assignment\.modelName !== modelId/);
  assert.match(core, /promptHash/);
  assert.match(core, /outputHash/);
});
