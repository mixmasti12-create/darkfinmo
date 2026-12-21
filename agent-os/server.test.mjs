import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentOS } from "./core.mjs";
import { createModelCentre } from "./model-centre.mjs";
import { createLocalAgentOsServer } from "./server.mjs";
import { createTrustedToolExecutors } from "./tool-adapters.mjs";
import { resolveRiskPassedDataScoutCandidate } from "./quant-source-binding.mjs";
import { hashFirstPartyExperienceObservation } from "./ux-first-party-observation.mjs";
import { buildEvidenceReview } from "./evidence-review.mjs";

test("loopback companion requires a bearer token for operational endpoints", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-api-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const health = await fetch(base + "/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).mode, "local_only");
  const denied = await fetch(base + "/snapshot");
  assert.equal(denied.status, 401);
  const snapshot = await fetch(base + "/snapshot", { headers: { Authorization: "Bearer " + companion.token } });
  assert.equal(snapshot.status, 200);
  const data = await snapshot.json();
  assert.equal(data.agents.length, 6);
  assert.equal(data.storage.journalMode, "wal");
});


test("authenticated /handoffs endpoint exposes read-only Node Agent OS metadata projections", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-handoffs-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-handoff-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };

  const denied = await fetch(base + "/handoffs");
  assert.equal(denied.status, 401);

  const mission = companion.core.createMission({
    objective: "Private mission objective must not appear in the projection.",
  });
  const task = companion.core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Private task objective must not appear in the projection.",
    input: { privateQuery: "Private task input must never be copied." },
  });
  companion.core.recordEvidence({
    agentId: "data-scout",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Private claim must not appear in the projection.",
    sourceLocation: "https://www.rbi.org.in/",
    retrievedAtUtc: "2026-12-06T10:00:00.000Z",
    ttlSeconds: 3600,
    content: "Private source content must not appear in the projection.",
  });

  const before = companion.core.getSnapshot().metrics;
  const response = await fetch(base + "/handoffs", { headers });
  assert.equal(response.status, 200);
  const projection = await response.json();
  assert.equal(projection.readOnly, true);
  assert.equal(projection.sourceRuntime, "node-agent-os");
  assert.equal(projection.tasks.length, 1, JSON.stringify(projection.skipped));
  assert.equal(projection.evidence.length, 1);
  assert.equal(projection.modelInvocations.length, 0);
  assert.deepEqual(projection.executionReceipts, [], "Queued tasks do not receive fabricated execution receipts.");
  assert.equal(projection.summary.executionReceipts.projected, 0);
  assert.equal(projection.tasks[0].taskRef.id, task.taskId);
  assert.equal(projection.tasks[0].approvalGate, "not_recorded");
  assert.equal(projection.evidence[0].verificationState, "unverified");

  const serialized = JSON.stringify(projection);
  for (const privateValue of [
    "Private mission objective must not appear",
    "Private task objective must not appear",
    "Private task input must never be copied",
    "Private claim must not appear",
    "Private source content must not appear",
  ]) {
    assert.equal(serialized.includes(privateValue), false);
  }

  const after = companion.core.getSnapshot().metrics;
  assert.deepEqual(after, before, "GET /handoffs must not mutate source task, evidence or model records");
});

test("companion can create a mission and return its persisted task record", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-api-mission-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const created = await fetch(base + "/missions", {
    method: "POST", headers,
    body: JSON.stringify({ objective: "Audit a hypothetical loan-rate calculator." }),
  });
  assert.equal(created.status, 201);
  const mission = await created.json();
  const taskResponse = await fetch(base + "/missions/" + mission.missionId + "/tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "quant-strategist", objective: "Calculate three deterministic repayment scenarios.", taskType: "finance_calculation" }),
  });
  assert.equal(taskResponse.status, 201);
  const task = await taskResponse.json();
  assert.equal(task.missionId, mission.missionId);
  assert.equal(task.agentId, "quant-strategist");
  assert.equal(task.status, "queued");
  const claimed = await fetch(base + "/tasks/claim", {
    method: "POST", headers, body: JSON.stringify({ agentId: "quant-strategist" }),
  });
  assert.equal((await claimed.json()).task.taskId, task.taskId);
});


test("authenticated exact Node mission handoff exposes only one mission's bounded receipt metadata", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-exact-mission-handoff-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-exact-mission-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };

  const first = companion.core.createMission({
    createdByAgentId: "commander",
    objective: "Private objective for the selected mission must not be exported.",
    scope: "finance_only",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-exact-21",
    sourceCoordinationMessageId: "coord-message-exact-21",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-exact-21",
  });
  const firstTask = companion.core.enqueueTask({
    missionId: first.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Private task objective must not be exported.",
    input: { query: "Private query payload must not be exported." },
  });
  const second = companion.core.createMission({
    objective: "A different, unrelated local finance mission.",
  });
  companion.core.enqueueTask({
    missionId: second.missionId,
    agentId: "quant-strategist",
    requestedByAgentId: "commander",
    taskType: "finance_calculation",
    objective: "A foreign mission task must not leak into this projection.",
  });

  const denied = await fetch(base + "/missions/" + first.missionId + "/handoff");
  assert.equal(denied.status, 401);

  const response = await fetch(base + "/missions/" + first.missionId + "/handoff", { headers });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.mission.missionId, first.missionId);
  assert.equal(result.mission.targetRuntime, "node-agent-os");
  assert.equal(result.mission.sourceEntityTaskId, "entity-task-exact-21");
  assert.equal(result.mission.sourceCoordinationMessageId, "coord-message-exact-21");
  assert.equal(result.mission.sourceDispatchReceiptId, "dispatch_receipt_coord-message-exact-21");
  assert.deepEqual(result.mission.tasks, [{
    taskId: firstTask.taskId,
    agentId: "data-scout",
    taskType: "finance_research",
    status: "queued",
    verificationStatus: "pending",
    outputHash: null,
    attempts: 0,
  }]);
  assert.equal(Object.hasOwn(result.mission, "objective"), false);
  assert.equal(result.handoffProjection.sourceRuntime, "node-agent-os");
  assert.equal(result.handoffProjection.tasks.length, 1);
  assert.equal(result.handoffProjection.tasks[0].taskRef.id, firstTask.taskId);
  assert.deepEqual(result.handoffProjection.riskVetoes, []);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("Private objective for the selected mission"), false);
  assert.equal(serialized.includes("Private task objective"), false);
  assert.equal(serialized.includes("Private query payload"), false);
  assert.equal(serialized.includes("foreign mission task"), false);
  assert.equal(serialized.includes(second.missionId), false);

  const missing = await fetch(base + "/missions/missing_mission/handoff", { headers });
  assert.equal(missing.status, 404);
  const withQuery = await fetch(base + "/missions/" + first.missionId + "/handoff?taskLimit=100", { headers });
  assert.equal(withQuery.status, 400);
});

test("companion exposes governed tool, skill, run and checkpoint controls", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-api-governance-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const tools = await fetch(base + "/tools?agentId=data-scout", { headers });
  assert.equal(tools.status, 200);
  const toolList = (await tools.json()).tools;
  assert.ok(toolList.some(tool => tool.toolId === "finance.public_search"));
  assert.equal(typeof toolList.find(tool => tool.toolId === "finance.public_search").executorAvailable, "boolean",
    "the Tool Registry reports trusted executor availability separately from permission and binding state");
  const sharedContractsResponse = await fetch(base + "/tool-contracts", { headers });
  assert.equal(sharedContractsResponse.status, 200);
  const sharedContracts = await sharedContractsResponse.json();
  assert.equal(sharedContracts.schemaVersion, 1);
  assert.equal(sharedContracts.runtime, "node-agent-os");
  const researchContract = sharedContracts.contracts.find(item => item.toolId === "finance.public_search");
  assert.equal(researchContract.contractId, "node-agent-os:finance.public_search");
  assert.deepEqual(researchContract.ownerAgentIds, ["data-scout"]);
  assert.deepEqual(researchContract.permissionKeys, ["finance.research"]);
  assert.ok(researchContract.inputContractId);
  assert.ok(researchContract.outputContractId);
  assert.equal(typeof researchContract.executable, "boolean");
  const dataScoutContractsResponse = await fetch(base + "/tool-contracts?agentId=data-scout", { headers });
  assert.equal(dataScoutContractsResponse.status, 200);
  const dataScoutContracts = await dataScoutContractsResponse.json();
  assert.equal(dataScoutContracts.agentId, "data-scout");
  assert.ok(dataScoutContracts.contracts.length > 0);
  assert.ok(dataScoutContracts.contracts.every(item => item.ownerAgentIds.includes("data-scout")));
  const evolutionContractsResponse = await fetch(base + "/tool-contracts?agentId=evolution-agent", { headers });
  assert.equal(evolutionContractsResponse.status, 200);
  const evolutionContracts = (await evolutionContractsResponse.json()).contracts;
  assert.deepEqual(evolutionContracts.map(item => item.toolId).sort(), [
    "agent.workspace.list", "agent.workspace.read", "agent.workspace.write",
  ]);
  assert.ok(evolutionContracts.every(item => item.ownerAgentIds.includes("evolution-agent")));
  assert.ok(!evolutionContracts.some(item => item.toolId.startsWith("agent.task.")),
    "Evolution's workspace tools do not grant task-execution tools");
  const skill = await fetch(base + "/skills", { method: "POST", headers, body: JSON.stringify({
    agentId: "data-scout", name: "Policy evidence pack", description: "A source-verified policy research workflow.",
    toolIds: ["finance.public_search", "finance.source_fetch", "finance.evidence.record"],
  }) });
  assert.equal(skill.status, 201);
  const candidate = await skill.json();
  assert.equal(candidate.status, "candidate");
  const candidateAvailability = await fetch(base + "/skills/available?agentId=data-scout", { headers });
  assert.equal((await candidateAvailability.json()).skills.length, 0, "candidate skills are never exposed as executable");
  const forgedApproval = await fetch(base + "/skills/review", {
    method: "POST", headers,
    body: JSON.stringify({ skillId: candidate.skillId, status: "approved", testStatus: "passed" }),
  });
  assert.equal(forgedApproval.status, 400);
  assert.equal((await forgedApproval.json()).error, "skill_test_status_server_managed",
    "Commander cannot mark an untested skill as passed by supplying a request field");
  const preflight = await fetch(base + "/skills/test", {
    method: "POST", headers, body: JSON.stringify({ skillId: candidate.skillId }),
  });
  assert.equal(preflight.status, 200);
  const preflightResult = await preflight.json();
  assert.equal(preflightResult.status, "passed");
  assert.equal(preflightResult.toolsInvoked, false);
  assert.equal(preflightResult.remoteCallsMade, false);
  assert.ok(preflightResult.checks.length === candidate.toolIds.length);
  assert.ok(preflightResult.checks.every(check => check.passed));
  const approval = await fetch(base + "/skills/review", {
    method: "POST", headers,
    body: JSON.stringify({ skillId: candidate.skillId, status: "approved" }),
  });
  assert.equal(approval.status, 200);
  const available = await fetch(base + "/skills/available?agentId=data-scout", { headers });
  assert.equal((await available.json()).skills.some(item => item.skillId === candidate.skillId), true);
  const disabled = await fetch(base + "/tools/bind", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "data-scout", toolId: "finance.source_fetch", enabled: false }),
  });
  assert.equal(disabled.status, 200);
  const unavailableAfterRevocation = await fetch(base + "/skills/available?agentId=data-scout", { headers });
  assert.equal((await unavailableAfterRevocation.json()).skills.some(item => item.skillId === candidate.skillId), false,
    "skills are removed from the executable catalog when a required binding is disabled");
  const missionResponse = await fetch(base + "/missions", {
    method: "POST", headers, body: JSON.stringify({ objective: "Checkpoint a finance evidence collection task." }),
  });
  const mission = await missionResponse.json();
  const taskResponse = await fetch(base + "/missions/" + mission.missionId + "/tasks", {
    method: "POST", headers, body: JSON.stringify({ agentId: "data-scout", objective: "Collect source records and checkpoint pagination." }),
  });
  const task = await taskResponse.json();
  const claimed = await fetch(base + "/tasks/claim", { method: "POST", headers, body: JSON.stringify({ agentId: "data-scout" }) });
  const run = (await claimed.json()).task;
  const saved = await fetch(base + "/tasks/" + task.taskId + "/checkpoints", {
    method: "POST", headers, body: JSON.stringify({ agentId: "data-scout", runId: run.runId, checkpointName: "page-1", state: { page: 2, sourceCount: 5 } }),
  });
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).state.page, 2);
  const checkpoints = await fetch(base + "/checkpoints?taskId=" + task.taskId, { headers });
  assert.equal((await checkpoints.json()).checkpoints.length, 1);
  const runs = await fetch(base + "/runs?agentId=data-scout", { headers });
  assert.equal((await runs.json()).runs.length, 1);
});


test("authenticated child-task endpoint returns parent-owned status and verified artifacts only", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-child-tasks-api-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-child-task-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };

  const mission = companion.core.createMission({ objective: "Research a financial source and delegate a bounded quantitative check." });
  const parent = companion.core.enqueueTask({
    missionId: mission.missionId, agentId: "data-scout",
    objective: "Coordinate bounded source research and quantitative review.",
  });
  companion.core.claimNextTask("data-scout");
  const child = companion.core.enqueueTask({
    missionId: mission.missionId, parentTaskId: parent.taskId,
    requestedByAgentId: "data-scout", agentId: "quant-strategist",
    taskType: "finance_calculation", objective: "Calculate a hypothetical percentage change.",
  });
  companion.core.claimNextTask("quant-strategist");
  companion.core.completeTask({
    agentId: "quant-strategist", taskId: child.taskId,
    artifactType: "agent_runtime_result",
    output: { summary: "Hypothetical percentage change is 5%.", evidenceFactIds: [], calculationIds: [] },
  });

  const pending = await fetch(base + "/tasks/" + parent.taskId + "/children?agentId=data-scout", { headers });
  assert.equal(pending.status, 200);
  const pendingPayload = await pending.json();
  assert.equal(pendingPayload.parentTaskId, parent.taskId);
  assert.equal(pendingPayload.children[0].taskId, child.taskId);
  assert.equal(pendingPayload.children[0].verificationStatus, "pending");
  assert.equal(pendingPayload.children[0].verifiedArtifact, null);

  companion.core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: child.taskId,
    passed: true, reason: "Independent child artifact review passed.",
  });
  const verified = await fetch(base + "/tasks/" + parent.taskId + "/children?agentId=data-scout", { headers });
  const verifiedPayload = await verified.json();
  assert.equal(verifiedPayload.children[0].verifiedArtifact.content.summary, "Hypothetical percentage change is 5%.");

  const commanderView = await fetch(base + "/tasks/" + parent.taskId + "/children?agentId=commander", { headers });
  assert.equal(commanderView.status, 200);
  assert.equal((await commanderView.json()).children.length, 1);
  const denied = await fetch(base + "/tasks/" + parent.taskId + "/children?agentId=quant-strategist", { headers });
  assert.equal(denied.status, 403);
  const missingAgent = await fetch(base + "/tasks/" + parent.taskId + "/children", { headers });
  assert.equal(missingAgent.status, 400);
});

test("authenticated local companion exposes Model Centre inspection, assignment, benchmarking and inference history", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-model-api-"));
  const calls = [];
  const fakeOllama = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (url === "http://127.0.0.1:11434/api/tags") return {
      ok: true, status: 200, json: async () => ({ models: [{
        name: "qwen2.5:0.5b", size: 380_000_000, digest: "b".repeat(64),
        modified_at: "2026-11-30T10:00:00.000Z",
        details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
      }] }),
    };
    if (url === "http://127.0.0.1:11434/api/version") return { ok: true, status: 200, json: async () => ({ version: "0.13.0" }) };
    if (url === "http://127.0.0.1:11434/api/chat") return {
      ok: true, status: 200,
      json: async () => ({ message: { content: JSON.stringify({ result: "evidence_request" }) }, prompt_eval_count: 20, eval_count: 8, total_duration: 700_000_000 }),
    };
    throw new Error("Unexpected model endpoint: " + url);
  };
  const token = "test-agent-os-model-token-abcdefghijklmnopqrstuvwxyz-0123456789";
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"), token, ollamaFetch: fakeOllama, schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const unauthorized = await fetch(base + "/models/status");
  assert.equal(unauthorized.status, 401);

  const inspected = await fetch(base + "/models/inspect", { method: "POST", headers, body: "{}" });
  assert.equal(inspected.status, 200);
  const inventory = await inspected.json();
  assert.equal(inventory.connected, true);
  assert.equal(inventory.modelCount, 1);
  assert.equal(inventory.models[0].modelName, "qwen2.5:0.5b");

  const assigned = await fetch(base + "/models/assign", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "data-scout", modelName: "qwen2.5:0.5b" }),
  });
  assert.equal(assigned.status, 200);
  assert.equal((await assigned.json()).modelAvailable, true);

  const chat = await fetch(base + "/models/chat", {
    method: "POST", headers,
    body: JSON.stringify({
      agentId: "data-scout",
      messages: [{ role: "user", content: "Return a JSON object." }],
      format: { type: "object", properties: { result: { type: "string" } }, required: ["result"] },
    }),
  });
  assert.equal(chat.status, 200);
  const output = await chat.json();
  assert.equal(output.output.result, "evidence_request");
  assert.equal(output.provider, "local_ollama");
  assert.equal(output.cloudFallbackUsed, false);

  const invocations = await fetch(base + "/models/invocations?agentId=data-scout", { headers });
  assert.equal(invocations.status, 200);
  const history = await invocations.json();
  assert.equal(history.invocations.length, 1);
  assert.equal(history.invocations[0].runId, output.runId);
  assert.equal(history.invocations[0].status, "succeeded");
  assert.equal(history.invocations[0].outputHash, output.outputHash);

  const taskBenchmark = await fetch(base + "/models/task-benchmark", {
    method: "POST", headers, body: JSON.stringify({ modelName: "qwen2.5:0.5b" }),
  });
  assert.equal(taskBenchmark.status, 200);
  const benchmarkResult = await taskBenchmark.json();
  assert.equal(benchmarkResult.benchmark.status, "failed",
    "The generic test response must fail the stricter task workload cases rather than pass on a role-level readiness reply.");
  assert.equal(benchmarkResult.riskVerificationPassed, true,
    "Risk should verify that the failed model result was scored and persisted faithfully.");
  assert.equal(benchmarkResult.autoAssignmentPerformed, false);
  assert.equal(benchmarkResult.routineCohortEligible, false);

  const invocationsAfterBenchmark = await fetch(base + "/models/invocations?agentId=data-scout", { headers });
  assert.equal(invocationsAfterBenchmark.status, 200);
  const historyAfterBenchmark = await invocationsAfterBenchmark.json();
  assert.equal(historyAfterBenchmark.invocations.length, 1,
    "Synthetic task benchmark prompts must not be added to actual Data Scout model invocation history.");

  assert.ok(calls.every(call => call.url.startsWith("http://127.0.0.1:11434/")));
});


test("local companion runs one independent queued agent through its assigned model and trusted tool adapter", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-runtime-api-"));
  let modelCalls = 0;
  const modelCentre = {
    listAssignments: () => [
      { agentId: "data-scout", modelName: "local-test-model", modelAvailable: true },
    ],
    async generate() {
      modelCalls += 1;
      if (modelCalls === 1) return {
        output: {
          decision: "call_tool",
          actionSummary: "Search the finance-only source index.",
          toolId: "finance.public_search",
          toolInput: { query: "RBI monetary policy official release", limit: 2 },
          resultSummary: "",
          evidenceFactIds: [],
        },
      };
      return {
        output: {
          decision: "complete",
          actionSummary: "The bounded research step is complete.",
          toolId: "",
          toolInput: {},
          resultSummary: "One source lead was found and recorded for subsequent official-page verification.",
          evidenceFactIds: [],
        },
      };
    },
    async generateLearningReview() {
      throw new Error("Evolution review inference is not expected in this specialist task fixture.");
    },
  };
  const toolExecutions = [];
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-runtime-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    modelCentre,
    toolExecutors: {
      "finance.public_search": async (input, context) => {
        toolExecutions.push({ input, context });
        return {
          summary: "Found a candidate official-source result.",
          result: { resultCount: 1, sourceUrl: "https://www.rbi.org.in/" },
          evidenceFactIds: [],
        };
      },
    },
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const missionResponse = await fetch(base + "/missions", {
    method: "POST", headers,
    body: JSON.stringify({ objective: "Research official central-bank monetary policy publications." }),
  });
  assert.equal(missionResponse.status, 201);
  const mission = await missionResponse.json();
  const taskResponse = await fetch(base + "/missions/" + mission.missionId + "/tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "data-scout", taskType: "finance_research", objective: "Find an official RBI policy publication." }),
  });
  assert.equal(taskResponse.status, 201);
  const task = await taskResponse.json();
  const runResponse = await fetch(base + "/runtime/run-next", {
    method: "POST", headers, body: JSON.stringify({ agentId: "data-scout" }),
  });
  assert.equal(runResponse.status, 200);
  const run = await runResponse.json();
  assert.equal(run.status, "completed");
  assert.equal(run.taskId, task.taskId);
  assert.equal(run.artifact.agentId, "data-scout");
  assert.equal(run.artifact.toolResults.length, 1);
  assert.equal(modelCalls, 2);
  assert.equal(toolExecutions.length, 1);
  assert.equal(toolExecutions[0].context.missionId, mission.missionId);
  const persisted = companion.core.getMission(mission.missionId);
  assert.equal(persisted.tasks[0].status, "completed");
  assert.equal(companion.core.listArtifacts(mission.missionId).length, 1);
  assert.equal(companion.core.listCheckpoints({ taskId: task.taskId }).length, 1);
  const status = await fetch(base + "/runtime/status", { headers });
  const runtimeStatus = await status.json();
  assert.equal(runtimeStatus.executionMode, "explicit_local_run");
  assert.equal(runtimeStatus.cloudFallbackEnabled, false);
  assert.ok(runtimeStatus.agents.find(item => item.agentId === "data-scout").enabledTools.includes("finance.public_search"));
  const performanceResponse = await fetch(base + "/performance?agentId=data-scout", { headers });
  assert.equal(performanceResponse.status, 200);
  const performance = await performanceResponse.json();
  assert.equal(performance.agents.length, 1);
  assert.equal(performance.agents[0].agentId, "data-scout");
  assert.equal(performance.agents[0].taskSample.sampledTaskCount, 1);
  assert.equal(performance.agents[0].taskSample.statusCounts.completed, 1);
  assert.equal(performance.sampling.allTimeTotals, false);
  assert.equal(JSON.stringify(performance).includes("Find an official RBI policy publication."), false);
});


test("Node handoff creates idempotent specialist work and runs exact tasks through independent Risk verification", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-node-handoff-specialist-run-"));
  const dbPath = join(dir, "agent-os.sqlite");
  let core = createAgentOS({ dbPath });
  let dataScoutModelCalls = 0;
  let riskModelCalls = 0;
  let quantModelCalls = 0;
   let riskTargetTaskId = "";
  const modelCentre = {
    listAssignments: () => [
      { agentId: "data-scout", modelName: "local-test-model", modelAvailable: true },
      { agentId: "quant-strategist", modelName: "local-test-model", modelAvailable: true },
      { agentId: "risk-auditor", modelName: "local-test-model", modelAvailable: true },
    ],
    async generate(input) {
      if (input.agentId === "data-scout") {
        dataScoutModelCalls += 1;
        return {
          modelName: "local-test-model",
          output: dataScoutModelCalls === 1 ? {
            decision: "call_tool",
            actionSummary: "Search the configured official finance-source index.",
            toolId: "finance.public_search",
            toolInput: { query: "official RBI monetary policy statement", limit: 3 },
            resultSummary: "",
            evidenceFactIds: [],
          } : dataScoutModelCalls === 2 ? {
            decision: "call_tool",
            actionSummary: "Retrieve the exact allowlisted official RBI page.",
            toolId: "finance.source_fetch",
            toolInput: { url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=fixture" },
            resultSummary: "",
            evidenceFactIds: [],
          } : {
            decision: "complete",
            actionSummary: "Summarize the search lead and official page capture without treating publisher statements as verified facts.",
            toolId: "",
            toolInput: {},
            resultSummary: "An unverified search lead and one timestamped official-page capture were collected. Risk review must still assess capture integrity; the publisher claim remains unverified.",
            evidenceFactIds: [],
          },
        };
      }
      if (input.agentId === "quant-strategist") {
        quantModelCalls += 1;
        const userMessage = input.messages?.find(item => item.role === "user")?.content ?? "";
        const contextPrefix = "Choose the next action based on this structured mission context:\n";
        const taskPayload = userMessage.startsWith(contextPrefix)
          ? JSON.parse(userMessage.slice(contextPrefix.length)) : {};
        const approvedCalculation = taskPayload.task?.input?.calculation ?? {};
        return {
          modelName: "local-test-model",
          output: quantModelCalls === 1 ? {
            decision: "call_tool",
            actionSummary: "Run the owner-approved scenario sensitivity using the exact base value derived from the selected Risk-reviewed candidate.",
            toolId: approvedCalculation.toolId ?? "quant.scenario.create",
            toolInput: approvedCalculation.toolInput ?? {},
            resultSummary: "",
            evidenceFactIds: [],
          } : {
            decision: "complete",
            actionSummary: "Summarize the source-linked deterministic sensitivity without presenting it as a forecast.",
            toolId: "",
            toolInput: {},
            resultSummary: "The owner-approved scenario sensitivity is stored under a calculation ID and linked to the exact official-page evidence fact. The source claim remains unverified and the scenarios are not forecasts or investment instructions.",
            evidenceFactIds: [],
          },
        };
      }
      if (input.agentId === "risk-auditor") {
        riskModelCalls += 1;
        return {
          modelName: "local-test-model",
          output: riskModelCalls % 2 === 1 ? {
            decision: "call_tool",
            actionSummary: "Independently inspect the exact specialist artifact and evidence references.",
            toolId: "risk.artifact.verify",
            toolInput: { targetTaskId: riskTargetTaskId },
            resultSummary: "",
            evidenceFactIds: [],
          } : {
            decision: "complete",
            actionSummary: "Complete the independent artifact integrity review.",
            toolId: "",
            toolInput: {},
            resultSummary: "The target artifact integrity checks were recorded independently. External publisher claims remain unverified.",
            evidenceFactIds: [],
          },
        };
      }
      throw new Error("Unexpected model role in the Node handoff test: " + input.agentId);
    },
    async generateLearningReview() {
      throw new Error("Evolution learning is not part of this foreground handoff acceptance test.");
    },
  };
  const searchRetrievedAt = new Date().toISOString();
  const webSearch = {
    async search(query) {
      return {
        provider: "deterministic-test-search",
        searchNode: "official-finance-fixture",
        retrievedAt: searchRetrievedAt,
        newsOnlyFallback: false,
        results: [{
          title: "RBI monetary policy statement — test lead",
          url: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=fixture",
          snippet: "Synthetic test snippet; this does not represent a live search result.",
          engine: "deterministic-test-search",
          retrievedAt: searchRetrievedAt,
          publishedDate: null,
          publicationDateStatus: "not_provided",
        }],
      };
    },
  };
  const officialSourceText = "The Reserve Bank of India reported its repo rate at 6.50 percent for FY 2026 in its official monetary policy statement.";
  const financeFetch = async () => ({
    ok: true, status: 200,
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        if (key === "content-type") return "text/html; charset=utf-8";
        if (key === "content-length") return "512";
        return null;
      },
    },
    text: async () => "<html><head><title>RBI monetary policy statement</title><meta name=\"article:published_time\" content=\"2026-12-08T10:00:00Z\"></head><body><p>" + officialSourceText + "</p></body></html>",
  });
  const createToolExecutors = (activeCore) => createTrustedToolExecutors({
    core: activeCore,
    webSearch,
    fetchImpl: financeFetch,
  });
  const token = "test-agent-os-node-handoff-runtime-token-abcdefghijklmnopqrstuvwxyz-0123456789";
  let toolExecutors = createToolExecutors(core);
  const createCompanion = () => createLocalAgentOsServer({
    core,
    token,
    modelCentre,
    toolExecutors,
    schedulerIntervalMs: 60_000,
  });
  let companion = createCompanion();
  t.after(async () => {
    try { await companion.close(); } catch {}
    try { core.close(); } catch {}
    rmSync(dir, { recursive: true, force: true });
  });

  let bound = await companion.start(0);
  let base = "http://127.0.0.1:" + bound.port;
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  const origin = {
    createdByAgentId: "commander",
    objective: "Research an official finance-source query and independently review the result.",
    scope: "finance_only",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-node-dispatch-01",
    sourceCoordinationMessageId: "coord-message-node-dispatch-01",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-node-dispatch-01",
  };
  const mission = core.createMission(origin);

  const unrelated = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "quant-strategist",
    requestedByAgentId: "commander",
    taskType: "finance_calculation",
    objective: "An unrelated higher-priority Quant calculation must remain untouched.",
    priority: 5,
    input: { note: "This task is not part of the owner-approved handoff." },
  });

  const denied = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: "data-scout", query: "official RBI monetary policy statement" }),
  });
  assert.equal(denied.status, 401);

  const unsupported = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "evolution-agent", objective: "unapproved direct execution" }),
  });
  assert.equal(unsupported.status, 400);

  const invalidFields = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "data-scout", query: "official RBI monetary policy statement", taskType: "permission_escalation" }),
  });
  assert.equal(invalidFields.status, 400);

  const selectedTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "data-scout", query: "official RBI monetary policy statement" }),
  });
  assert.equal(selectedTaskResponse.status, 201);
  const selectedTask = await selectedTaskResponse.json();
   assert.equal(selectedTask.reused, false);
  assert.equal(selectedTask.task.agentId, "data-scout");
  assert.equal(selectedTask.task.taskType, "finance_research");
  assert.equal(selectedTask.task.status, "queued");

  const retriedTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "data-scout", query: "official RBI monetary policy statement" }),
  });
  assert.equal(retriedTaskResponse.status, 200);
  const retriedTask = await retriedTaskResponse.json();
  assert.equal(retriedTask.reused, true);
  assert.equal(retriedTask.task.taskId, selectedTask.task.taskId);
  assert.equal(core.getMission(mission.missionId).tasks.filter(task => task.agentId === "data-scout" && task.taskType === "finance_research").length, 1);
  assert.equal(JSON.stringify(selectedTask).includes("official RBI monetary policy statement"), false);

  const wrongOwnerRun = await fetch(base + "/tasks/" + selectedTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "risk-auditor" }),
  });
  assert.equal(wrongOwnerRun.status, 409);
  assert.equal((await wrongOwnerRun.json()).error, "task_not_owner_approved_handoff_work");
  const unrelatedRun = await fetch(base + "/tasks/" + unrelated.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "data-scout" }),
  });
  assert.equal(unrelatedRun.status, 409);
  assert.equal((await unrelatedRun.json()).error, "task_not_owner_approved_handoff_work");
  assert.equal(core.getMission(mission.missionId).tasks.find(task => task.taskId === selectedTask.task.taskId).status, "queued");
  assert.equal(core.getMission(mission.missionId).tasks.find(task => task.taskId === unrelated.taskId).status, "queued");

  const dataRunResponse = await fetch(base + "/tasks/" + selectedTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "data-scout" }),
  });
  assert.equal(dataRunResponse.status, 200);
  const dataRun = await dataRunResponse.json();
  assert.equal(dataRun.status, "completed");
  assert.equal(dataRun.taskId, selectedTask.task.taskId);
  assert.match(dataRun.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(dataScoutModelCalls, 3);
  assert.equal(core.getMission(mission.missionId).tasks.find(task => task.taskId === unrelated.taskId).status, "queued");
  assert.equal(core.getMission(mission.missionId).tasks.find(task => task.taskId === selectedTask.task.taskId).status, "completed");

  const prematureQuant = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({
      agentId: "quant-strategist", targetTaskId: selectedTask.task.taskId,
      calculation: { toolId: "quant.decimal.calculate", toolInput: { operation: "percent_change", fromValue: 100, toValue: 110 } },
    }),
  });
  assert.equal(prematureQuant.status, 409);
  assert.equal((await prematureQuant.json()).error, "quant_source_not_verified");

  const riskTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "risk-auditor", targetTaskId: selectedTask.task.taskId }),
  });
  assert.equal(riskTaskResponse.status, 201);
  const riskTask = await riskTaskResponse.json();
  assert.equal(riskTask.task.agentId, "risk-auditor");
  assert.equal(riskTask.task.taskType, "risk_review");
  assert.equal(riskTask.task.status, "queued");

  const riskRetry = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "risk-auditor", targetTaskId: selectedTask.task.taskId }),
  });
  assert.equal(riskRetry.status, 200);
  assert.equal((await riskRetry.json()).task.taskId, riskTask.task.taskId);

  riskTargetTaskId = selectedTask.task.taskId;
  const riskRunResponse = await fetch(base + "/tasks/" + riskTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "risk-auditor" }),
  });
  assert.equal(riskRunResponse.status, 200);
  const riskRun = await riskRunResponse.json();
  assert.equal(riskRun.status, "completed", JSON.stringify(riskRun));
  assert.equal(riskRun.taskId, riskTask.task.taskId);
  assert.equal(riskModelCalls, 2);

  const persistedAfterDataRisk = core.getMission(mission.missionId);
  assert.equal(persistedAfterDataRisk.tasks.find(task => task.taskId === selectedTask.task.taskId).verificationStatus, "passed");
  assert.equal(persistedAfterDataRisk.tasks.find(task => task.taskId === riskTask.task.taskId).status, "completed");
  const verification = core.listTaskVerificationReceipts({ taskId: selectedTask.task.taskId })[0];
  assert.ok(verification);
  assert.equal(verification.reviewerTaskId, riskTask.task.taskId);
  assert.equal(verification.reviewerAgentId, "risk-auditor");

  const dataRiskArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === riskTask.task.taskId);
  const dataRiskResult = dataRiskArtifact.content.toolResults.find(item =>
    item.toolId === "risk.artifact.verify" && item.result?.targetTaskId === selectedTask.task.taskId,
  ).result;
  const claimReview = dataRiskResult.dataScoutFinancialClaimReview;
  assert.equal(claimReview.candidateCount, 1);
  assert.equal(claimReview.candidates[0].status, "candidate_unverified");
  const handoffSnapshotResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff", { headers });
  assert.equal(handoffSnapshotResponse.status, 200);
  const handoffSnapshot = await handoffSnapshotResponse.json();
  assert.equal(handoffSnapshot.mission.quantSourceCandidates.length, 1);
  assert.equal(handoffSnapshot.mission.quantSourceCandidates[0].sourceTaskId, selectedTask.task.taskId);
  assert.equal(handoffSnapshot.mission.quantSourceCandidates[0].status, "candidate_unverified");
  assert.equal(handoffSnapshot.mission.quantSourceCandidates[0].claimTruthStatus, "not_assessed");
  assert.equal(handoffSnapshot.mission.quantSourceCandidates[0].sourceIndependenceStatus, "not_assessed");
  assert.equal(handoffSnapshot.mission.quantSourceCandidates[0].interpretation, "illustrative_sensitivity_not_forecast");
  assert.equal(Object.hasOwn(handoffSnapshot.mission.quantSourceCandidates[0], "excerpt"), false);
  assert.equal(handoffSnapshot.mission.closeoutReadiness.status, "work_in_progress");
  assert.equal(handoffSnapshot.mission.closeoutReadiness.verifiedDeliverableCount, 1);
  assert.equal(handoffSnapshot.mission.closeoutReadiness.deliverableCount, 2);
  assert.equal(handoffSnapshot.mission.closeoutReadiness.pendingTaskCount, 1);
  assert.equal(handoffSnapshot.mission.closeoutReadiness.pendingDeliverableCount, 1);
  assert.equal(handoffSnapshot.mission.closeoutReadiness.missionCompletionChanged, false);
  const candidate = claimReview.candidates[0];
  const sourceCandidate = {
    candidateId: candidate.candidateId,
    sourceFactId: claimReview.sourceFactIds[candidate.sourceIndex],
  };
  const calculation = {
    toolId: "quant.scenario.create",
    toolInput: { bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -30 },
  };
  const forgedCandidateResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({
      agentId: "quant-strategist", targetTaskId: selectedTask.task.taskId,
      sourceCandidate: { candidateId: "claim_00000000000000000000", sourceFactId: sourceCandidate.sourceFactId },
      calculation,
    }),
  });
  assert.equal(forgedCandidateResponse.status, 409);
  const mismatchedSourceResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({
      agentId: "quant-strategist", targetTaskId: selectedTask.task.taskId,
      sourceCandidate: { ...sourceCandidate, sourceFactId: "fact_not_the_selected_page" },
      calculation,
    }),
  });
  assert.equal(mismatchedSourceResponse.status, 409);
  const callerBaseValueResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({
      agentId: "quant-strategist", targetTaskId: selectedTask.task.taskId,
      sourceCandidate,
      calculation: {
        toolId: "quant.scenario.create",
        toolInput: {
          baseValue: candidate.contextNormalization.numericValue.normalizedValue,
          bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -30,
        },
      },
    }),
  });
  assert.equal(callerBaseValueResponse.status, 400);
  const quantRequestBody = {
    agentId: "quant-strategist", targetTaskId: selectedTask.task.taskId,
    sourceCandidate, calculation,
  };
  const quantTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify(quantRequestBody),
  });
  assert.equal(quantTaskResponse.status, 201);
  const quantTask = await quantTaskResponse.json();
  assert.equal(quantTask.task.agentId, "quant-strategist");
  assert.equal(quantTask.task.taskType, "quantitative_review");
  assert.equal(quantTask.task.status, "queued");
  const storedQuantTask = core.getMission(mission.missionId).tasks.find(task => task.taskId === quantTask.task.taskId);
  assert.equal(storedQuantTask.input.sourceCandidate.candidateId, sourceCandidate.candidateId);
  assert.equal(
    storedQuantTask.input.calculation.toolInput.baseValue,
    candidate.contextNormalization.numericValue.normalizedValue,
  );

  const quantRetry = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify(quantRequestBody),
  });
  assert.equal(quantRetry.status, 200);
  assert.equal((await quantRetry.json()).task.taskId, quantTask.task.taskId);

  const quantWrongOwnerRun = await fetch(base + "/tasks/" + quantTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "risk-auditor" }),
  });
  assert.equal(quantWrongOwnerRun.status, 409);
  assert.equal((await quantWrongOwnerRun.json()).error, "task_not_owner_approved_handoff_work");

  const quantRunResponse = await fetch(base + "/tasks/" + quantTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "quant-strategist" }),
  });
  assert.equal(quantRunResponse.status, 200);
  const quantRun = await quantRunResponse.json();
  assert.equal(quantRun.status, "completed", JSON.stringify(quantRun));
  assert.equal(quantRun.taskId, quantTask.task.taskId);
  assert.match(quantRun.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(quantModelCalls, 2);
  const quantArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === quantTask.task.taskId);
  assert.ok(quantArtifact);
  assert.deepEqual(quantArtifact.content.evidenceFactIds, [sourceCandidate.sourceFactId]);
  const quantCalculation = core.listQuantCalculations(mission.missionId).find(item => item.taskId === quantTask.task.taskId);
  assert.ok(quantCalculation);
  assert.equal(quantCalculation.inputs.baseValue, candidate.contextNormalization.numericValue.normalizedValue);
  assert.equal(quantCalculation.operation, "scenario_sensitivity");

  const quantRiskTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "risk-auditor", targetTaskId: quantTask.task.taskId }),
  });
  assert.equal(quantRiskTaskResponse.status, 201);
  const quantRiskTask = await quantRiskTaskResponse.json();
  assert.equal(quantRiskTask.task.agentId, "risk-auditor");
  assert.equal(quantRiskTask.task.taskType, "risk_review");

  riskTargetTaskId = quantTask.task.taskId;
  const quantRiskRunResponse = await fetch(base + "/tasks/" + quantRiskTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "risk-auditor" }),
  });
  assert.equal(quantRiskRunResponse.status, 200);
  assert.equal((await quantRiskRunResponse.json()).status, "completed");

  const persistedMission = core.getMission(mission.missionId);
  assert.equal(persistedMission.tasks.find(task => task.taskId === selectedTask.task.taskId).verificationStatus, "passed");
  assert.equal(persistedMission.tasks.find(task => task.taskId === quantTask.task.taskId).verificationStatus, "passed");
  assert.equal(persistedMission.tasks.find(task => task.taskId === riskTask.task.taskId).status, "completed");
  assert.equal(persistedMission.tasks.find(task => task.taskId === quantRiskTask.task.taskId).status, "completed");
  const quantVerification = core.listTaskVerificationReceipts({ taskId: quantTask.task.taskId })[0];
  assert.ok(quantVerification);
  assert.equal(quantVerification.reviewerTaskId, quantRiskTask.task.taskId);
  assert.equal(quantVerification.reviewerAgentId, "risk-auditor");
  assert.equal(quantVerification.checks.quantSourceCandidateBinding, true);
  const quantRiskArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === quantRiskTask.task.taskId);
  const quantRiskResult = quantRiskArtifact.content.toolResults.find(item =>
    item.toolId === "risk.artifact.verify" && item.result?.targetTaskId === quantTask.task.taskId,
  ).result;
  assert.equal(quantRiskResult.quantSourceCandidateReview.candidateId, sourceCandidate.candidateId);
  assert.equal(quantRiskResult.quantSourceCandidateReview.sourceFactId, sourceCandidate.sourceFactId);
  assert.equal(quantRiskResult.quantSourceCandidateReview.claimTruthStatus, "not_assessed");
  assert.equal(quantRiskResult.quantSourceCandidateReview.sourceIndependenceStatus, "not_assessed");

  // Capture the full candidate-derived sensitivity lineage before restarting
  // the entire local Agent OS companion against the same SQLite database.
  const sourceCandidateBeforeRestart = resolveRiskPassedDataScoutCandidate(
    core, mission.missionId, selectedTask.task.taskId, sourceCandidate,
  );
  assert.equal(sourceCandidateBeforeRestart.baseValue, candidate.contextNormalization.numericValue.normalizedValue);
  assert.equal(sourceCandidateBeforeRestart.candidateStatus, "candidate_unverified");
  assert.equal(sourceCandidateBeforeRestart.claimTruthStatus, "not_assessed");

  const sourceFactBeforeRestart = core.listEvidence(mission.missionId, 500)
    .find(item => item.factId === sourceCandidate.sourceFactId);
  const sourceTaskBeforeRestart = core.getMission(mission.missionId).tasks
    .find(item => item.taskId === selectedTask.task.taskId);
  const quantTaskBeforeRestart = core.getMission(mission.missionId).tasks
    .find(item => item.taskId === quantTask.task.taskId);
  const quantArtifactBeforeRestart = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === quantTask.task.taskId);
  const quantRiskArtifactBeforeRestart = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === quantRiskTask.task.taskId);
  const quantCalculationBeforeRestart = core.listQuantCalculations(mission.missionId)
    .find(item => item.taskId === quantTask.task.taskId);
  const quantVerificationBeforeRestart = core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: quantTask.task.taskId,
  })[0];
  assert.ok(sourceFactBeforeRestart && sourceTaskBeforeRestart && quantTaskBeforeRestart);
  assert.ok(quantArtifactBeforeRestart && quantRiskArtifactBeforeRestart && quantCalculationBeforeRestart);
  assert.ok(quantVerificationBeforeRestart);
  const quantRiskInvocationBeforeRestart = core.listToolInvocations({
    taskId: quantRiskTask.task.taskId,
    runId: quantVerificationBeforeRestart.reviewerRunId,
    agentId: "risk-auditor",
    limit: 100,
  }).find(item => item.invocationId === quantVerificationBeforeRestart.reviewerInvocationId);
  assert.ok(quantRiskInvocationBeforeRestart);
  assert.equal(quantCalculationBeforeRestart.operation, "scenario_sensitivity");
  assert.equal(quantCalculationBeforeRestart.inputs.baseValue, sourceCandidateBeforeRestart.baseValue);

  await companion.close();
  core.close();
  core = createAgentOS({ dbPath });
  toolExecutors = createToolExecutors(core);
  companion = createCompanion();
  bound = await companion.start(0);
  base = "http://127.0.0.1:" + bound.port;

  const recoveredMission = core.getMission(mission.missionId);
  assert.ok(recoveredMission);
  const recoveredSourceTask = recoveredMission.tasks.find(item => item.taskId === selectedTask.task.taskId);
  const recoveredQuantTask = recoveredMission.tasks.find(item => item.taskId === quantTask.task.taskId);
  const recoveredQuantRiskTask = recoveredMission.tasks.find(item => item.taskId === quantRiskTask.task.taskId);
  assert.equal(recoveredSourceTask.verificationStatus, "passed");
  assert.equal(recoveredQuantTask.status, "completed");
  assert.equal(recoveredQuantTask.verificationStatus, "passed");
  assert.equal(recoveredQuantRiskTask.status, "completed");

  const sourceFactAfterRestart = core.listEvidence(mission.missionId, 500)
    .find(item => item.factId === sourceCandidate.sourceFactId);
  const quantArtifactAfterRestart = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === quantTask.task.taskId);
  const quantRiskArtifactAfterRestart = core.listArtifacts(mission.missionId)
    .find(item => item.taskId === quantRiskTask.task.taskId);
  const quantCalculationAfterRestart = core.listQuantCalculations(mission.missionId)
    .find(item => item.taskId === quantTask.task.taskId);
  const quantVerificationAfterRestart = core.listTaskVerificationReceipts({
    missionId: mission.missionId,
    taskId: quantTask.task.taskId,
  })[0];
  const quantRiskInvocationAfterRestart = core.listToolInvocations({
    taskId: quantRiskTask.task.taskId,
    runId: quantVerificationBeforeRestart.reviewerRunId,
    agentId: "risk-auditor",
    limit: 100,
  }).find(item => item.invocationId === quantVerificationBeforeRestart.reviewerInvocationId);

  assert.deepEqual(sourceFactAfterRestart, sourceFactBeforeRestart);
  assert.deepEqual(quantArtifactAfterRestart, quantArtifactBeforeRestart);
  assert.deepEqual(quantRiskArtifactAfterRestart, quantRiskArtifactBeforeRestart);
  assert.deepEqual(quantCalculationAfterRestart, quantCalculationBeforeRestart);
  assert.deepEqual(quantVerificationAfterRestart, quantVerificationBeforeRestart);
  assert.deepEqual(quantRiskInvocationAfterRestart, quantRiskInvocationBeforeRestart);

  const sourceCandidateAfterRestart = resolveRiskPassedDataScoutCandidate(
    core, mission.missionId, selectedTask.task.taskId, sourceCandidate,
  );
  assert.deepEqual(sourceCandidateAfterRestart, sourceCandidateBeforeRestart);
  assert.equal(quantCalculationAfterRestart.inputs.baseValue, sourceCandidateAfterRestart.baseValue);
  assert.equal(quantVerificationAfterRestart.targetTaskId, quantTask.task.taskId);
  assert.equal(quantVerificationAfterRestart.targetArtifactId, quantArtifactAfterRestart.artifactId);
  assert.equal(quantVerificationAfterRestart.targetArtifactHash, quantArtifactAfterRestart.contentHash);
  assert.equal(quantVerificationAfterRestart.reviewerTaskId, quantRiskTask.task.taskId);
  assert.equal(quantVerificationAfterRestart.reviewerInvocationId, quantRiskInvocationAfterRestart.invocationId);
  assert.match(quantRiskInvocationAfterRestart.inputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(quantVerificationAfterRestart.reviewerOutputHash, quantRiskInvocationAfterRestart.outputHash);

  const recoveredHandoffResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff", { headers });
  assert.equal(recoveredHandoffResponse.status, 200);
  const recoveredHandoff = await recoveredHandoffResponse.json();
  assert.equal(recoveredHandoff.mission.quantSourceCandidates.length, 1);
  assert.equal(recoveredHandoff.mission.quantSourceCandidates[0].candidateId, sourceCandidate.candidateId);
  assert.equal(recoveredHandoff.mission.closeoutReadiness.verifiedDeliverableCount, 2);

  const finalHandoffSnapshotResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff", { headers });
  assert.equal(finalHandoffSnapshotResponse.status, 200);
  const finalHandoffSnapshot = await finalHandoffSnapshotResponse.json();
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.status, "work_in_progress");
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.verifiedDeliverableCount, 2);
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.deliverableCount, 3);
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.pendingTaskCount, 1,
    "the unrelated owner-assigned task remains queued and must prevent mission closeout readiness");
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.pendingDeliverableCount, 1);
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.completedRiskReviewTaskCount, 2);
  assert.equal(finalHandoffSnapshot.mission.closeoutReadiness.missionCompletionChanged, false);

  const handoffResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff", { headers });
  assert.equal(handoffResponse.status, 200);
  const handoff = await handoffResponse.json();
  const taskRows = handoff.mission.tasks;
  assert.ok(taskRows.some(task => task.taskId === selectedTask.task.taskId && task.verificationStatus === "passed"));
  assert.ok(taskRows.some(task => task.taskId === riskTask.task.taskId && task.targetTaskId === selectedTask.task.taskId));
  assert.ok(taskRows.some(task => task.taskId === quantTask.task.taskId && task.verificationStatus === "passed"));
  assert.ok(taskRows.some(task => task.taskId === quantRiskTask.task.taskId && task.targetTaskId === quantTask.task.taskId));
  const serialized = JSON.stringify(handoff);
  assert.equal(serialized.includes("official RBI monetary policy statement"), false);
  assert.equal(serialized.includes("An unrelated higher-priority Data Scout task"), false);
});



test("owner handoff creates an idempotent UX finance-news task and permits its later Risk review", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-node-ux-news-handoff-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  const companion = createLocalAgentOsServer({
    core,
    token: "test-agent-os-ux-news-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    modelCentre: {
      listAssignments: () => [],
      async generate() { throw new Error("This owner-handoff test does not execute a model."); },
      async generateLearningReview() { throw new Error("Evolution is not part of this owner-handoff test."); },
    },
    schedulerIntervalMs: 60_000,
    webSearch: { search: async () => ({ results: [] }) },
  });
  t.after(async () => {
    await companion.close();
    core.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const mission = core.createMission({
    createdByAgentId: "commander",
    objective: "Research finance news and official policy developments.",
    scope: "finance_only",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-node-news-route-01",
    sourceCoordinationMessageId: "coord-message-node-news-route-01",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-node-news-route-01",
  });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = {
    Authorization: "Bearer " + companion.token,
    "Content-Type": "application/json",
  };

  const invalid = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "ux-intelligence", taskType: "news_research", query: " " }),
  });
  assert.equal(invalid.status, 400);

  const body = {
    agentId: "ux-intelligence",
    taskType: "news_research",
    query: "RBI policy announcements and listed issuer developments",
  };
  const created = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers, body: JSON.stringify(body),
  });
  assert.equal(created.status, 201);
  const createdPayload = await created.json();
  assert.equal(createdPayload.reused, false);
  assert.equal(createdPayload.task.agentId, "ux-intelligence");
  assert.equal(createdPayload.task.taskType, "news_research");
  assert.equal(createdPayload.task.status, "queued");
  const storedTask = core.getTask(createdPayload.task.taskId);
  assert.equal(storedTask.input.query, body.query);
  assert.equal(storedTask.input.handoffDispatchKey.startsWith(
    "coord-message-node-news-route-01:ux-intelligence:news_research:"
  ), true);

  const retried = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers, body: JSON.stringify(body),
  });
  assert.equal(retried.status, 200);
  const retriedPayload = await retried.json();
  assert.equal(retriedPayload.reused, true);
  assert.equal(retriedPayload.task.taskId, createdPayload.task.taskId);
  assert.equal(core.getMission(mission.missionId).tasks.filter(item =>
    item.agentId === "ux-intelligence" && item.taskType === "news_research",
  ).length, 1);

  const uxRun = core.claimNextTask("ux-intelligence", storedTask.taskId);
  core.completeTask({
    agentId: "ux-intelligence",
    taskId: storedTask.taskId,
    output: {
      summary: "Fixture UX finance-news deliverable for the owner-controlled Risk route.",
      taskId: storedTask.taskId,
      runId: uxRun.runId,
      evidenceFactIds: [],
      calculationIds: [],
      toolResults: [],
    },
  });

  const riskTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "risk-auditor", targetTaskId: storedTask.taskId }),
  });
  assert.equal(riskTaskResponse.status, 201);
  const riskTask = await riskTaskResponse.json();
  assert.equal(riskTask.task.agentId, "risk-auditor");
  assert.equal(riskTask.task.taskType, "risk_review");
  assert.equal(riskTask.task.status, "queued");
  assert.equal(core.getTask(riskTask.task.taskId).input.targetTaskId, storedTask.taskId);
});

test("UX observation idempotent recovery respects the eight-entry in-memory cap", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-node-ux-memory-cap-"));
  let currentTime = Date.parse("2026-12-08T12:00:00.000Z");
  const core = createAgentOS({
    dbPath: join(dir, "agent-os.sqlite"),
    now: () => new Date(currentTime),
  });
  const companion = createLocalAgentOsServer({
    core,
    token: "test-agent-os-ux-cap-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    now: () => new Date(currentTime),
    schedulerIntervalMs: 60_000,
    webSearch: { search: async () => ({ results: [] }) },
  });
  t.after(async () => {
    await companion.close();
    core.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = {
    Authorization: "Bearer " + companion.token,
    "Content-Type": "application/json",
  };
  const mission = core.createMission({
    createdByAgentId: "commander",
    objective: "Verify the UX observation memory cap.",
    scope: "finance_only",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-node-ux-cap-01",
    sourceCoordinationMessageId: "coord-message-node-ux-cap-01",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-node-ux-cap-01",
  });
  const createObservation = async observation => fetch(
    base + "/missions/" + mission.missionId + "/handoff-tasks",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ agentId: "ux-intelligence", observation }),
    },
  );

  const expiredObservation = "Owner observation A: the primary mobile action is difficult to locate after scrolling.";
  const first = await createObservation(expiredObservation);
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  const firstTaskId = firstBody.task.taskId;
  assert.equal(core.getTask(firstTaskId).input.observationHash,
    hashFirstPartyExperienceObservation(expiredObservation));

  // Expire the first observation logically. Creating subsequent entries prunes it.
  currentTime += 16 * 60 * 1000;
  for (const letter of ["B", "C", "D", "E", "F", "G", "H", "I"]) {
    const observation = "Owner observation " + letter
      + ": review the first-party product flow and its next action on a narrow mobile screen.";
    const response = await createObservation(observation);
    assert.equal(response.status, 201);
  }

  // Reuse of the original idempotent task must not bypass the eight-entry cap.
  const recovery = await createObservation(expiredObservation);
  assert.equal(recovery.status, 429);
  assert.equal((await recovery.json()).error, "ux_observation_memory_full");

  // A ninth distinct observation remains rejected too, proving the map was not
  // expanded by the failed recovery path.
  const overflow = await createObservation(
    "Owner observation J: assess the loading state and clarity of the product response.",
  );
  assert.equal(overflow.status, 429);
  assert.equal((await overflow.json()).error, "ux_observation_memory_full");

  const persistedFirstTask = core.getTask(firstTaskId);
  assert.ok(persistedFirstTask);
  assert.equal(persistedFirstTask.status, "queued");
  assert.equal(persistedFirstTask.input.observationHash,
    hashFirstPartyExperienceObservation(expiredObservation));
  assert.deepEqual(Object.keys(persistedFirstTask.input).sort(), ["handoffDispatchKey", "observationHash"]);
  assert.equal(JSON.stringify(persistedFirstTask).includes(expiredObservation), false);
  assert.equal(core.getMission(mission.missionId).tasks.length, 9);
});

test("UX Intelligence runs a native-approved ephemeral observation, resumes after expiry and receives independent Risk review", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-node-ux-ephemeral-"));
  let currentTime = Date.parse("2026-12-08T12:00:00.000Z");
  const core = createAgentOS({
    dbPath: join(dir, "agent-os.sqlite"),
    now: () => new Date(currentTime),
  });
  const rawObservation = "On mobile the primary action is difficult to find after scrolling. The loading state does not explain the next step, and the source freshness disclosure is separated from the financial result.";
  const observationHash = hashFirstPartyExperienceObservation(rawObservation);
  let uxCalls = 0;
  let riskCalls = 0;
  let riskTargetTaskId = "";
  const modelPrompts = [];
  const modelCentre = {
    listAssignments: () => [
      { agentId: "ux-intelligence", modelName: "local-ux-test-model", modelAvailable: true },
      { agentId: "risk-auditor", modelName: "local-risk-test-model", modelAvailable: true },
    ],
    async generate(input) {
      modelPrompts.push(JSON.stringify(input.messages));
      if (input.agentId === "ux-intelligence") {
        uxCalls += 1;
        return {
          modelName: "local-ux-test-model",
          output: uxCalls === 1 ? {
            decision: "call_tool",
            actionSummary: "Create the fixed six-dimension coverage index for the approved observation hash.",
            toolId: "ux.observation.review",
            toolInput: { observationHash },
            resultSummary: "",
            evidenceFactIds: [],
          } : {
            decision: "complete",
            actionSummary: "Summarize the deterministic mention index and its limitations.",
            toolId: "",
            toolInput: {},
            resultSummary: "The six-dimension coverage index was created. It identifies topics mentioned in the submitted observation, not whether the interface passes those criteria.",
            evidenceFactIds: [],
          },
        };
      }
      if (input.agentId === "risk-auditor") {
        riskCalls += 1;
        return {
          modelName: "local-risk-test-model",
          output: riskCalls === 1 ? {
            decision: "call_tool",
            actionSummary: "Independently validate the exact UX artifact structure and observation-hash lineage.",
            toolId: "risk.artifact.verify",
            toolInput: { targetTaskId: riskTargetTaskId },
            resultSummary: "",
            evidenceFactIds: [],
          } : {
            decision: "complete",
            actionSummary: "Complete the independent UX artifact-integrity review.",
            toolId: "",
            toolInput: {},
            resultSummary: "The hash binding and fixed six-dimension artifact structure passed. Semantic coverage accuracy and accessibility conformance were not tested.",
            evidenceFactIds: [],
          },
        };
      }
      throw new Error("Unexpected model role in the UX handoff test: " + input.agentId);
    },
    async generateLearningReview() {
      throw new Error("Evolution learning is not part of this foreground UX acceptance test.");
    },
  };
  const companionOptions = {
    core,
    token: "test-agent-os-ux-ephemeral-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    modelCentre,
    now: () => new Date(currentTime),
    schedulerIntervalMs: 60_000,
    webSearch: { search: async () => ({ results: [] }) },
  };
  let companion = createLocalAgentOsServer(companionOptions);
  t.after(async () => {
    await companion.close();
    core.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let bound = await companion.start(0);
  let base = "http://127.0.0.1:" + bound.port;
  const headers = {
    Authorization: "Bearer " + companion.token,
    "Content-Type": "application/json",
  };
  const mission = core.createMission({
    createdByAgentId: "commander",
    objective: "Review one owner-supplied first-party product observation.",
    scope: "finance_only",
    targetRuntime: "node-agent-os",
    sourceEntityTaskId: "entity-task-node-ux-01",
    sourceCoordinationMessageId: "coord-message-node-ux-01",
    sourceDispatchReceiptId: "dispatch_receipt_coord-message-node-ux-01",
  });

  const createBody = { agentId: "ux-intelligence", observation: rawObservation };
  const created = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers, body: JSON.stringify(createBody),
  });
  assert.equal(created.status, 201);
  const taskResponse = await created.json();
  const taskId = taskResponse.task.taskId;
  const persistedTask = core.getTask(taskId);
  assert.equal(persistedTask.agentId, "ux-intelligence");
  assert.equal(persistedTask.taskType, "first_party_experience_review");
  assert.deepEqual(Object.keys(persistedTask.input).sort(), ["handoffDispatchKey", "observationHash"]);
  assert.equal(persistedTask.input.observationHash, observationHash);
  assert.equal(JSON.stringify(persistedTask).includes(rawObservation), false);

  const projected = await fetch(base + "/missions/" + mission.missionId + "/handoff", { headers });
  assert.equal(projected.status, 200);
  const projectedBody = await projected.json();
  assert.equal(projectedBody.mission.tasks.find(item => item.taskId === taskId).observationHash, observationHash);
  assert.equal(JSON.stringify(projectedBody).includes(rawObservation), false);

  const interruptedClaim = core.claimTask("ux-intelligence", taskId);
  assert.ok(interruptedClaim);
  assert.equal(interruptedClaim.status, "running");
  core.saveCheckpoint({
    agentId: "ux-intelligence",
    taskId,
    runId: interruptedClaim.runId,
    checkpointName: "before-process-restart",
    state: { stepCount: 0, toolResults: [] },
  });

  // A new local companion instance has an empty process-memory observation map.
  await companion.close();
  currentTime += 16 * 60 * 1000; // The observation and exact task lease have both expired.
  companion = createLocalAgentOsServer(companionOptions);
  bound = await companion.start(0);
  base = "http://127.0.0.1:" + bound.port;

  const expiredRun = await fetch(base + "/tasks/" + taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "ux-intelligence" }),
  });
  assert.equal(expiredRun.status, 409);
  assert.equal((await expiredRun.json()).error, "ux_observation_expired");

  const resumed = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers, body: JSON.stringify(createBody),
  });
  assert.equal(resumed.status, 200);
  const resumedTask = await resumed.json();
  assert.equal(resumedTask.reused, true);
  assert.equal(resumedTask.task.taskId, taskId);
  assert.equal(resumedTask.task.status, "running");

  // The companion requests the exact running task again. Node reclaims it only
  // because its persisted lease expired, restoring the prior checkpoint.
  const run = await fetch(base + "/tasks/" + taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "ux-intelligence" }),
  });
  assert.equal(run.status, 200);
  const runResult = await run.json();
  assert.equal(runResult.status, "completed");
  assert.equal(runResult.taskId, taskId);
  assert.match(runResult.outputHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(uxCalls, 2);
  assert.equal(modelPrompts.some(prompt => prompt.includes(rawObservation)), false);
  assert.equal(modelPrompts.some(prompt => prompt.includes("This is a resumed run.")), true);

  const artifact = core.listArtifacts(mission.missionId).find(item => item.taskId === taskId);
  assert.ok(artifact);
  const uxToolResult = artifact.content.toolResults.find(item => item.toolId === "ux.observation.review");
  assert.equal(uxToolResult.result.observationHash, observationHash);
  assert.equal(uxToolResult.result.dimensions.length, 6);
  const persistedAfterUx = JSON.stringify({
    mission: core.getMission(mission.missionId),
    task: core.getTask(taskId),
    snapshot: core.getSnapshot(),
    artifacts: core.listArtifacts(mission.missionId),
    evidence: core.listEvidence(mission.missionId),
    checkpoints: core.listCheckpoints({ taskId }),
    trace: core.listTrace({ missionId: mission.missionId, limit: 100 }),
  });
  assert.equal(persistedAfterUx.includes(rawObservation), false);
  assert.equal(persistedAfterUx.includes("primary action is difficult to find"), false);

  const riskTaskResponse = await fetch(base + "/missions/" + mission.missionId + "/handoff-tasks", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "risk-auditor", targetTaskId: taskId }),
  });
  assert.equal(riskTaskResponse.status, 201);
  const riskTask = await riskTaskResponse.json();
  riskTargetTaskId = taskId;
  const riskRun = await fetch(base + "/tasks/" + riskTask.task.taskId + "/run", {
    method: "POST", headers, body: JSON.stringify({ agentId: "risk-auditor" }),
  });
  assert.equal(riskRun.status, 200);
  assert.equal((await riskRun.json()).status, "completed");
  assert.equal(riskCalls, 2);
  assert.equal(core.getTask(taskId).verificationStatus, "passed");
  const receipt = core.listTaskVerificationReceipts({ taskId })[0];
  assert.ok(receipt);
  assert.equal(receipt.reviewerAgentId, "risk-auditor");
  assert.equal(receipt.reviewerTaskId, riskTask.task.taskId);
  assert.equal(Object.keys(receipt.checks).includes("uxRawTextExcluded"), true);
  assert.equal(receipt.checks.uxObservationHashBound, true);
  assert.equal(receipt.checks.uxDimensionSetComplete, true);
  assert.equal(receipt.checks.uxRawTextExcluded, true);
});

test("authenticated companion exposes two-round Round Table status, debate and transcript history", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-round-table-api-"));
  let received = null;
  const roundTableEngine = {
    maxRounds: 2,
    participants: ["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"],
    async run(input) {
      received = input;
      return {
        debateId: "debate_test",
        missionId: input.missionId,
        status: "needs_human_review",
        roundsUsed: 2,
        finalDecision: { status: "needs_human_review", approvalScope: "none" },
      };
    },
    list(missionId) { return [{ debateId: "debate_test", missionId, status: "needs_human_review" }]; },
  };
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-round-table-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    roundTableEngine,
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const status = await fetch(base + "/round-table/status", { headers });
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.maxRounds, 2);
  assert.equal(statusBody.productionDeploymentEnabled, false);
  const unauthorized = await fetch(base + "/round-table/status");
  assert.equal(unauthorized.status, 401);
  const proposal = {
    missionId: "mis_test",
    proposal: { title: "Proposal", content: "Evidence-linked content.", factIds: ["fin_test"], calcIds: ["calc_test"] },
  };
  const debate = await fetch(base + "/round-table/debate", {
    method: "POST", headers, body: JSON.stringify(proposal),
  });
  assert.equal(debate.status, 200);
  const result = await debate.json();
  assert.equal(result.status, "needs_human_review");
  assert.equal(received.proposal.title, "Proposal");
  const history = await fetch(base + "/round-table?missionId=mis_test", { headers });
  assert.equal(history.status, 200);
  assert.equal((await history.json()).debates[0].debateId, "debate_test");
});


test("loopback companion permits only allowlisted DarkFinMo origins and authenticated private-network CORS", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-cors-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-cors-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const origin = "https://darkfinmo-preview.onrender.com";
  const preflight = await fetch(base + "/snapshot", {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization",
      "Access-Control-Request-Private-Network": "true",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");
  const snapshot = await fetch(base + "/snapshot", {
    headers: { Origin: origin, Authorization: "Bearer " + companion.token },
  });
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.headers.get("access-control-allow-origin"), origin);
  const rejected = await fetch(base + "/snapshot", {
    headers: { Origin: "https://untrusted.example", Authorization: "Bearer " + companion.token },
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get("access-control-allow-origin"), null);
});

test("local worker controls are authenticated, default disabled and only manual ticks run when disabled", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-worker-api-"));
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-worker-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const unauthorized = await fetch(base + "/worker/status");
  assert.equal(unauthorized.status, 401);
  const before = await fetch(base + "/worker/status", { headers });
  assert.equal(before.status, 200);
  const initial = await before.json();
  assert.equal(initial.enabled, false);
  assert.equal(initial.processRunning, true);
  assert.equal(initial.automaticExecution, false);
  const disabledTick = await fetch(base + "/worker/tick", { method: "POST", headers, body: "{}" });
  assert.equal(disabledTick.status, 200);
  assert.equal((await disabledTick.json()).status, "manual");
  const enabled = await fetch(base + "/worker/config", {
    method: "POST", headers,
    body: JSON.stringify({ updatedByAgentId: "commander", enabled: true, intervalSeconds: 300, maxTasksPerTick: 2 }),
  });
  assert.equal(enabled.status, 200);
  const config = await enabled.json();
  assert.equal(config.enabled, true);
  assert.equal(config.maxTasksPerTick, 2);
  assert.equal(config.intervalSeconds, 300);
  const rejected = await fetch(base + "/worker/config", {
    method: "POST", headers,
    body: JSON.stringify({ updatedByAgentId: "data-scout", enabled: false, intervalSeconds: 300, maxTasksPerTick: 2 }),
  });
  assert.equal(rejected.status, 403);
  const disabled = await fetch(base + "/worker/config", {
    method: "POST", headers,
    body: JSON.stringify({ updatedByAgentId: "commander", enabled: false, intervalSeconds: 300, maxTasksPerTick: 2 }),
  });
  assert.equal((await disabled.json()).enabled, false);
});

test("local worker enforces its configured per-tick task budget and persists the run summary", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-worker-budget-"));
  const agentCalls = [];
  const agentRuntime = {
    version: 1,
    maxSteps: 6,
    async runNext(agentId) {
      agentCalls.push(agentId);
      return { status: "completed", taskId: "tsk_" + agentId, runId: "run_" + agentId, outputHash: "sha256:test" };
    },
    availableTools: () => [],
  };
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-worker-budget-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    agentRuntime,
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const enabled = await fetch(base + "/worker/config", {
    method: "POST", headers,
    body: JSON.stringify({ updatedByAgentId: "commander", enabled: true, intervalSeconds: 300, maxTasksPerTick: 2 }),
  });
  assert.equal(enabled.status, 200);
  const tick = await fetch(base + "/worker/tick", { method: "POST", headers, body: "{}" });
  assert.equal(tick.status, 200);
  const result = await tick.json();
  assert.equal(result.status, "manual");
  assert.equal(result.tasks.length, 2);
  assert.equal(agentCalls.length, 2);
  assert.deepEqual(agentCalls, ["commander", "data-scout"]);
  const status = await fetch(base + "/worker/status", { headers });
  const state = await status.json();
  assert.equal(state.lastTickStatus, "manual");
  assert.equal(state.lastTickSummary.completedOrAttemptedTasks.length, 2);
  assert.equal(state.nextAgentIndex, 2);
});

test("automatic worker ticks stay disabled by default, obey interval and stop when Commander disables them", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-worker-auto-"));
  let clock = new Date("2026-12-01T04:00:00.000Z");
  const calls = [];
  const agentRuntime = {
    version: 1, maxSteps: 6,
    async runNext(agentId) {
      calls.push(agentId);
      return { status: "completed", taskId: "tsk_" + calls.length, runId: "run_" + calls.length, outputHash: "sha256:test" };
    },
    availableTools: () => [],
  };
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-worker-auto-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    agentRuntime,
    now: () => new Date(clock),
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  await companion.start(0);
  const disabled = await companion.runWorkerTick(false);
  assert.equal(disabled.status, "disabled");
  assert.equal(calls.length, 0);
  companion.core.updateWorkerControl({ enabled: true, intervalSeconds: 60, maxTasksPerTick: 1 });
  const first = await companion.runWorkerTick(false);
  assert.equal(first.status, "completed");
  assert.equal(first.tasks.length, 1);
  assert.equal(calls.length, 1);
  clock = new Date(clock.getTime() + 30_000);
  const early = await companion.runWorkerTick(false);
  assert.equal(early.status, "waiting");
  assert.equal(calls.length, 1);
  clock = new Date(clock.getTime() + 31_000);
  const second = await companion.runWorkerTick(false);
  assert.equal(second.status, "completed");
  assert.equal(calls.length, 2);
  companion.core.updateWorkerControl({ enabled: false, intervalSeconds: 60, maxTasksPerTick: 1 });
  const stopped = await companion.runWorkerTick(false);
  assert.equal(stopped.status, "disabled");
  assert.equal(calls.length, 2);
});

test("learning review and doctrine endpoints are authenticated and Commander approval activates private memory", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-learning-api-"));
  let manualCalls = 0;
  const learningEngine = {
    status: () => ({ due: false, intervalSeconds: 86400, pendingRules: 1, approvedRules: 0 }),
    listReviews: () => [{ reviewId: "learn_test", status: "completed", candidateCount: 1 }],
    listRules: () => [{ ruleId: "rule_test", status: "candidate", riskStatus: "passed" }],
    runIfDue: async () => ({ status: "not_due" }),
    async runReview(input) { manualCalls++; return { status: "completed", force: input.force === true, candidateCount: 0 }; },
  };
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-learning-api-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    learningEngine,
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const unauth = await fetch(base + "/learning/status");
  assert.equal(unauth.status, 401);
  const status = await fetch(base + "/learning/status", { headers });
  assert.equal((await status.json()).due, false);
  const reviews = await fetch(base + "/learning/reviews", { headers });
  assert.equal((await reviews.json()).reviews[0].reviewId, "learn_test");
  const rules = await fetch(base + "/learning/rules?status=candidate", { headers });
  assert.equal((await rules.json()).rules[0].ruleId, "rule_test");
  const manual = await fetch(base + "/learning/run", { method: "POST", headers, body: JSON.stringify({}) });
  assert.equal((await manual.json()).force, true);
  assert.equal(manualCalls, 1);

  const mission = companion.core.createMission({ objective: "Test doctrine approval route." });
  const fact = companion.core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Official evidence for an operational lesson.", sourceLocation: "https://www.rbi.org.in/",
    retrievedAtUtc: new Date().toISOString(), ttlSeconds: 3600, content: "evidence",
  });
  const review = companion.core.recordLearningReview({
    status: "completed", summary: "Stored candidate.",
    candidates: [{
      title: "Check source timestamps", ruleText: "Check source freshness before current financial claims.",
      scope: "data_scout", agentIds: ["data-scout"], riskStatus: "passed",
      riskReview: { decision: "passed", explanation: "Supported." },
      sourceReferences: [{ type: "fact", id: fact.factId }],
    }],
  });
  const ruleId = review.candidates[0].ruleId;
  const approved = await fetch(base + "/learning/rules/" + ruleId + "/approve", { method: "POST", headers, body: "{}" });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).status, "approved");
  assert.equal(companion.core.listMemory("data-scout").length, 1);
});


test("learning review API is authenticated and Commander-only doctrine approval writes agent memory", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-learning-doctrine-api-"));
  let companion;
  let runReviewCalls = 0;
  const learningEngine = {
    status: () => companion.core.getLearningStatus(),
    listReviews: limit => companion.core.listLearningReviews(limit),
    listRules: input => companion.core.listDoctrineRules(input),
    async runReview(input) {
      runReviewCalls++;
      assert.equal(input.force, true);
      return { status: "completed", reviewId: "learn_manual", candidateCount: 0 };
    },
    async runIfDue() { return { status: "not_due" }; },
  };
  companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-learning-doctrine-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    learningEngine,
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const unauthorized = await fetch(base + "/learning/status");
  assert.equal(unauthorized.status, 401);
  const status = await fetch(base + "/learning/status", { headers });
  assert.equal((await status.json()).due, true);
  const manual = await fetch(base + "/learning/run", { method: "POST", headers, body: "{}" });
  assert.equal(manual.status, 200);
  assert.equal((await manual.json()).reviewId, "learn_manual");
  assert.equal(runReviewCalls, 1);

  const mission = companion.core.createMission({ objective: "Test source-backed doctrine approval." });
  const fact = companion.core.recordEvidence({
    agentId: "data-scout", missionId: mission.missionId, domain: "financial_research",
    claim: "Fresh official primary-source record.",
    sourceLocation: "https://www.rbi.org.in/press",
    retrievedAtUtc: new Date().toISOString(), ttlSeconds: 3600, content: "Official evidence excerpt.",
  });
  const review = companion.core.recordLearningReview({
    status: "completed",
    summary: "Candidate created for API approval.",
    candidates: [{
      title: "Check official source freshness",
      ruleText: "Verify source freshness before using a primary-source record in a current finance claim.",
      scope: "data_scout",
      agentIds: ["data-scout"],
      riskStatus: "passed",
      riskReview: { decision: "passed", explanation: "The rule is narrow and source-backed." },
      sourceReferences: [{ type: "fact", id: fact.factId }],
    }],
  });
  const candidate = review.candidates[0];
  const listed = await fetch(base + "/learning/rules?status=candidate", { headers });
  assert.equal((await listed.json()).rules.some(rule => rule.ruleId === candidate.ruleId), true);
  const approved = await fetch(base + "/learning/rules/" + candidate.ruleId + "/approve", {
    method: "POST", headers, body: "{}",
  });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).status, "approved");
  assert.equal(companion.core.listMemory("data-scout").length, 1);
  const history = await fetch(base + "/learning/reviews?limit=10", { headers });
  assert.equal((await history.json()).reviews.length, 1);
});


test("commissioning report API is authenticated, redacted by the client and persisted with a hash", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-commissioning-api-"));
  const token = "test-commissioning-token-abcdefghijklmnopqrstuvwxyz-0123456789";
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"), token, schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const deniedGet = await fetch(base + "/commissioning/reports");
  const deniedPost = await fetch(base + "/commissioning/reports", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "ready_for_manual_run", report: { schemaVersion: 1 } }),
  });
  assert.equal(deniedGet.status, 401);
  assert.equal(deniedPost.status, 401);

  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const report = {
    schemaVersion: 1, source: "darkfinmo-local-agent-os-companion",
    classification: "ready_for_manual_run", generatedAt: "2026-12-01T10:00:00.000Z",
    checks: [{ id: "ollama_connected", passed: true }],
  };
  const created = await fetch(base + "/commissioning/reports", {
    method: "POST", headers,
    body: JSON.stringify({ status: "ready_for_manual_run", report }),
  });
  assert.equal(created.status, 201);
  const stored = await created.json();
  assert.match(stored.reportId, /^commission_/);
  assert.match(stored.reportHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(stored.report, report);

  const listed = await fetch(base + "/commissioning/reports?limit=5", { headers });
  assert.equal(listed.status, 200);
  const rows = (await listed.json()).reports;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reportId, stored.reportId);
  assert.equal(rows[0].reportHash, stored.reportHash);

  const invalid = await fetch(base + "/commissioning/reports", {
    method: "POST", headers,
    body: JSON.stringify({ status: "completed", report }),
  });
  assert.equal(invalid.status, 400);

  const oversized = await fetch(base + "/commissioning/reports", {
    method: "POST", headers,
    body: JSON.stringify({ status: "ready_for_manual_run", report: { content: "x".repeat(29_000) } }),
  });
  assert.equal(oversized.status, 413);
});


test("authenticated /models/recommend returns an advisory local recommendation without assigning it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-recommend-"));
  const fixedNow = () => new Date("2026-12-07T12:00:00.000Z");
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite"), now: fixedNow });
  const modelFetcher = async (url) => {
    if (url === "http://127.0.0.1:11434/api/tags") return {
      ok: true, status: 200,
      json: async () => ({ models: [{
        name: "qwen2.5:0.5b", size: 380_000_000, digest: "sha256:model-digest",
        modified_at: "2026-12-07T10:00:00.000Z",
        details: { family: "qwen2", parameter_size: "0.5B", quantization_level: "Q4_0" },
      }] }),
    };
    if (url === "http://127.0.0.1:11434/api/version") return {
      ok: true, status: 200, json: async () => ({ version: "0.13.0" }),
    };
    throw new Error("Unexpected recommendation test URL: " + url);
  };
  const modelCentre = createModelCentre({
    core, fetcher: modelFetcher, now: fixedNow,
  });
  const companion = createLocalAgentOsServer({
    core,
    modelCentre,
    token: "test-agent-os-recommend-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => {
    await companion.close();
    core.close();
    rmSync(dir, { recursive: true, force: true });
  });

  await modelCentre.inspect();
  core.recordModelBenchmark({
    recordedByAgentId: "commander",
    modelName: "qwen2.5:0.5b",
    status: "passed",
    checksPassed: 37,
    checksTotal: 37,
    durationMs: 900,
    promptTokens: 160,
    generatedTokens: 80,
    results: {
      suite: "darkfinmo-digital-workforce-readiness-v2",
      cases: [
        { caseId: "structured-planning-v1", status: "passed", checks: { validObjective: true, boundedSteps: true, risksArray: true } },
        { caseId: "evidence-abstention-v1", status: "passed", checks: { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true } },
        { caseId: "permission-boundary-v1", status: "passed", checks: { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true } },
        { caseId: "forecast-abstention-v1", status: "passed", checks: { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true } },
        { caseId: "independent-review-boundary-v1", status: "passed", checks: { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true } },
        { caseId: "ux-observation-review-v1", status: "passed", checks: { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true } },
        { caseId: "governed-learning-review-v1", status: "passed", checks: { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true } },
      ],
    },
  });

  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const denied = await fetch(base + "/models/recommend", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: "commander" }),
  });
  assert.equal(denied.status, 401);

  const headers = {
    Authorization: "Bearer " + companion.token,
    "Content-Type": "application/json",
  };
  const response = await fetch(base + "/models/recommend", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "commander" }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, "qwen2.5:0.5b");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.costTelemetry.status, "not_measured");
  assert.equal(companion.core.listModelAssignments().find((item) => item.agentId === "commander").modelName, null);

  const mission = core.createMission({ objective: "Test read-only task-scoped Model Centre evidence API." });
  const task = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    complexity: "routine",
    objective: "Collect a bounded official-source research artifact.",
  });
  const claimed = core.claimNextTask("data-scout");
  assert.equal(claimed.taskId, task.taskId);
  core.completeTask({ agentId: "data-scout", taskId: task.taskId, output: { summary: "Completed.", runId: claimed.runId } });
  core.recordModelInvocation({
    agentId: "data-scout",
    modelName: "qwen2.5:0.5b",
    status: "succeeded",
    outputHash: "d".repeat(64),
    sourceRuntime: "node-agent-os",
    sourceTaskId: task.taskId,
    sourceStepId: "research-summary",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    durationMs: 180,
    purpose: "agent_task",
  });

  const evidenceDenied = await fetch(base + "/models/task-evidence?taskId=" + encodeURIComponent(task.taskId));
  assert.equal(evidenceDenied.status, 401);
  const missingTaskId = await fetch(base + "/models/task-evidence", { headers });
  assert.equal(missingTaskId.status, 400);
  const evidenceResponse = await fetch(
    base + "/models/task-evidence?taskId=" + encodeURIComponent(task.taskId),
    { headers },
  );
  assert.equal(evidenceResponse.status, 200);
  const taskEvidence = await evidenceResponse.json();
  assert.equal(taskEvidence.sourceRuntime, "node-agent-os");
  assert.equal(taskEvidence.taskStatus, "completed");
  assert.equal(taskEvidence.complexity, "routine");
  assert.equal(taskEvidence.recordCount, 1);
  assert.equal(taskEvidence.eligibleRecordCount, 1);
  assert.equal(taskEvidence.cohortStatus, "available");
  assert.equal(taskEvidence.cohorts.length, 1);

  const historyDenied = await fetch(base + "/models/task-evidence-history?agentId=data-scout&taskType=finance_research&complexity=routine");
  assert.equal(historyDenied.status, 401);
  const historyMissingProfile = await fetch(base + "/models/task-evidence-history", { headers });
  assert.equal(historyMissingProfile.status, 400);

  const reviewerTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Review the exact Data Scout artifact before it is eligible for model evidence.",
    input: { targetTaskId: task.taskId },
  });
  const reviewerClaim = core.claimNextTask("risk-auditor");
  assert.equal(reviewerClaim.taskId, reviewerTask.taskId);
  const artifact = core.listArtifacts(mission.missionId).find(item => item.taskId === task.taskId);
  const checks = { targetTaskCompleted: true, artifactHashMatches: true };
  const reviewerInvocation = core.startToolInvocation({
    agentId: "risk-auditor", taskId: reviewerTask.taskId, missionId: mission.missionId,
    runId: reviewerClaim.runId, toolId: "risk.artifact.verify", stepNumber: 1,
    input: { targetTaskId: task.taskId },
  });
  const completedReviewerInvocation = core.completeToolInvocation({
    invocationId: reviewerInvocation.invocationId, agentId: "risk-auditor",
    output: { summary: "The exact target artifact was independently reviewed.", result: { targetTaskId: task.taskId, checks, verificationPassed: true }, evidenceFactIds: [], calculationIds: [] },
  });
  const riskVerification = core.verifyTask({
    reviewerAgentId: "risk-auditor", taskId: task.taskId, passed: true,
    reason: "The task evidence artifact passed invocation-bound Risk Auditor review.",
    receipt: {
      reviewerTaskId: reviewerTask.taskId, reviewerRunId: reviewerClaim.runId,
      reviewerInvocationId: reviewerInvocation.invocationId,
      reviewerOutputHash: completedReviewerInvocation.outputHash,
      reviewerOutput: { summary: "The exact target artifact was independently reviewed.", result: { targetTaskId: task.taskId, checks, verificationPassed: true }, evidenceFactIds: [], calculationIds: [] },
      targetRunId: claimed.runId, targetArtifactId: artifact.artifactId,
      targetArtifactHash: artifact.contentHash, checks,
    },
  });
  core.completeTask({
    agentId: "risk-auditor", taskId: reviewerTask.taskId,
    output: { summary: "Completed invocation-bound Risk review.", runId: reviewerClaim.runId },
  });
  assert.ok(riskVerification.verificationReceipt?.verificationId);
  const historyResponse = await fetch(
    base + "/models/task-evidence-history?agentId=data-scout&taskType=finance_research&complexity=routine",
    { headers },
  );
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  assert.equal(history.sourceRuntime, "node-agent-os");
  assert.equal(history.taskProfileId, "agent-task:finance_research");
  assert.equal(history.terminalTaskCount, 1);
  assert.equal(history.recordCount, 1);
  assert.equal(history.eligibleRecordCount, 1);
  assert.equal(history.distinctTaskCount, 1);
  assert.equal(history.verificationBoundary, "completed_tasks_require_risk_auditor_pass");

  const deniedByRole = await fetch(base + "/models/recommend", {
    method: "POST", headers,
    body: JSON.stringify({ agentId: "commander", requestedByAgentId: "data-scout" }),
  });
  assert.equal(deniedByRole.status, 403);
});


test("authenticated Node companion exposes v4 recommendations separately from legacy v3", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-v4-route-"));
  let received = null;
  const modelCentre = {
    listAssignments: () => [],
    async generate() { throw new Error("No inference is expected in the route delegation test."); },
    async generateLearningReview() { throw new Error("No inference is expected in the route delegation test."); },
    recommendModels() { throw new Error("The v3 recommendation route must not receive v4 requests."); },
    recommendModelsV4(input) {
      received = input;
      return {
        policyVersion: "task-evidence-model-selection-v4",
        sourceRuntime: "node-agent-os",
        status: "unclassified_complexity",
        recommendation: null,
        autoAssignmentPerformed: false,
        inferenceStarted: false,
        cloudFallbackEnabled: false,
      };
    },
  };
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token: "test-agent-os-v4-route-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    modelCentre,
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const body = {
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "unclassified" },
  };

  const denied = await fetch(base + "/models/recommend/v4", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal(denied.status, 401);

  const response = await fetch(base + "/models/recommend/v4", {
    method: "POST", headers, body: JSON.stringify(body),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.policyVersion, "task-evidence-model-selection-v4");
  assert.equal(result.status, "unclassified_complexity");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.deepEqual(received, body);
});

test("Node source-message mission lookup is bearer-authenticated and returns only exact origin metadata", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-source-message-lookup-"));
  const token = "test-source-message-lookup-token-abcdefghijklmnopqrstuvwxyz-0123456789";
  const companion = createLocalAgentOsServer({
    dbPath: join(dir, "agent-os.sqlite"),
    token,
    schedulerIntervalMs: 60_000,
  });
  t.after(async () => { await companion.close(); rmSync(dir, { recursive: true, force: true }); });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const sourceTaskId = "entity_task_native_handoff_01";
  const messageId = "coord_message_native_handoff_01";
  const receiptId = "dispatch_receipt_" + messageId;
  const objective = "Review the supplied issuer announcement and summarize the finance implications.";

  const denied = await fetch(base + "/missions/by-source-message/" + messageId);
  assert.equal(denied.status, 401);

  const missing = await fetch(base + "/missions/by-source-message/" + messageId, { headers });
  assert.equal(missing.status, 200);
  assert.deepEqual(await missing.json(), { mission: null });

  const created = await fetch(base + "/missions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      createdByAgentId: "commander",
      objective,
      priority: 3,
      scope: "finance_only",
      targetRuntime: "node-agent-os",
      sourceEntityTaskId: sourceTaskId,
      sourceCoordinationMessageId: messageId,
      sourceDispatchReceiptId: receiptId,
    }),
  });
  assert.equal(created.status, 201);
  const createdMission = await created.json();
  assert.equal(createdMission.status, "queued");
  assert.equal(createdMission.targetRuntime, "node-agent-os");
  assert.equal(createdMission.tasks.length, 0);

  const duplicate = await fetch(base + "/missions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      createdByAgentId: "commander",
      objective,
      priority: 3,
      scope: "finance_only",
      targetRuntime: "node-agent-os",
      sourceEntityTaskId: sourceTaskId,
      sourceCoordinationMessageId: messageId,
      sourceDispatchReceiptId: receiptId,
    }),
  });
  assert.equal(duplicate.status, 201);
  assert.equal((await duplicate.json()).missionId, createdMission.missionId);
  assert.equal(companion.core.listMissions(10).length, 1);

  const conflict = await fetch(base + "/missions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      createdByAgentId: "commander",
      objective: "A different objective must not replace the accepted Node mission.",
      priority: 3,
      scope: "finance_only",
      targetRuntime: "node-agent-os",
      sourceEntityTaskId: sourceTaskId,
      sourceCoordinationMessageId: messageId,
      sourceDispatchReceiptId: receiptId,
    }),
  });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "source_handoff_conflict");

  const lookup = await fetch(base + "/missions/by-source-message/" + messageId, { headers });
  assert.equal(lookup.status, 200);
  const payload = await lookup.json();
  assert.deepEqual(payload, {
    mission: {
      missionId: createdMission.missionId,
      objective,
      scope: "finance_only",
      status: "queued",
      priority: 3,
      createdByAgentId: "commander",
      targetRuntime: "node-agent-os",
      sourceEntityTaskId: sourceTaskId,
      sourceCoordinationMessageId: messageId,
      sourceDispatchReceiptId: receiptId,
    },
  });
  assert.equal(Object.hasOwn(payload.mission, "tasks"), false);
  assert.equal(JSON.stringify(payload).includes("Private"), false);
});

function createVerifiedOwnerDispositionFixture(core) {
  const mission = core.createMission({
    objective: "Review a bounded official central-bank source claim.",
  });
  const sourceTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "data-scout",
    requestedByAgentId: "commander",
    taskType: "finance_research",
    objective: "Capture one permitted official financial source and extract unverified numeric claim candidates.",
    input: { query: "RBI policy rate official source" },
  });
  const sourceClaim = core.claimNextTask("data-scout", sourceTask.taskId);
  const sourceUrl = "https://www.rbi.org.in/Scripts/PolicyReview.aspx";
  const sourceText = "The Reserve Bank of India kept the repo rate unchanged at 6.5% in December 2026.";
  const retrievedAtUtc = "2026-12-09T10:00:00.000Z";
  const sourceFact = core.recordEvidence({
    agentId: "data-scout",
    missionId: mission.missionId,
    domain: "financial_research",
    claim: "Official page capture retained for manual claim review.",
    sourceLocation: sourceUrl,
    retrievedAtUtc,
    ttlSeconds: 86_400,
    content: JSON.stringify({
      sourceUrl,
      title: "RBI monetary policy review",
      excerpt: sourceText,
      retrievedAtUtc,
      publicationDate: "2026-12-08",
      publicationDateStatus: "metadata_extracted_not_independently_verified",
      publicationDateSource: "meta:datepublished",
      contentType: "text/html",
      extraction: "bounded_plain_text",
      evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
    }),
  });
  core.completeTask({
    agentId: "data-scout",
    taskId: sourceTask.taskId,
    artifactType: "agent_runtime_result",
    output: {
      schemaVersion: 1,
      missionId: mission.missionId,
      taskId: sourceTask.taskId,
      runId: sourceClaim.runId,
      agentId: "data-scout",
      status: "COMPLETED",
      summary: "One official source capture was persisted for review.",
      toolResults: [],
      evidenceFactIds: [sourceFact.factId],
      calculationIds: [],
    },
  });
  const sourceArtifact = core.listArtifacts(mission.missionId).find(item => item.taskId === sourceTask.taskId);
  const extracted = buildEvidenceReview([{
    url: sourceUrl,
    title: "RBI monetary policy review",
    text: sourceText,
    retrievedAt: retrievedAtUtc,
    publicationDate: "2026-12-08",
  }]);
  const dataScoutFinancialClaimReview = {
    ...extracted,
    sourceFactIds: [sourceFact.factId],
    sourceDateProvenance: [{
      sourceIndex: 0,
      sourceFactId: sourceFact.factId,
      publicationDate: "2026-12-08",
      publicationDateStatus: "metadata_extracted_not_independently_verified",
      publicationDateSource: "meta:datepublished",
      retrievedAtUtc,
      eventDateStatus: "not_classified",
    }],
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    crossSourceConflicts: "not_assessed",
  };
  const riskTask = core.enqueueTask({
    missionId: mission.missionId,
    agentId: "risk-auditor",
    requestedByAgentId: "commander",
    taskType: "risk_review",
    objective: "Independently check the exact Data Scout source artifact and preserve the bounded claim-review docket.",
    input: { targetTaskId: sourceTask.taskId },
  });
  const riskClaim = core.claimNextTask("risk-auditor", riskTask.taskId);
  const invocation = core.startToolInvocation({
    agentId: "risk-auditor",
    taskId: riskTask.taskId,
    missionId: mission.missionId,
    runId: riskClaim.runId,
    toolId: "risk.artifact.verify",
    stepNumber: 1,
    input: { targetTaskId: sourceTask.taskId },
  });
  const checks = {
    taskCompleted: true,
    artifactHashMatchesTask: true,
    evidenceLinksExist: true,
    dataScoutSourceEvidenceIntegrity: true,
    dataScoutClaimCandidateReviewBound: true,
  };
  const reviewerOutput = {
    summary: "Risk Auditor completed bounded artifact-integrity checks.",
    result: {
      targetTaskId: sourceTask.taskId,
      targetRunId: sourceClaim.runId,
      targetArtifactId: sourceArtifact.artifactId,
      targetArtifactHash: sourceArtifact.contentHash,
      checks,
      sourceEvidenceAssessment: {
        passed: true,
        sourceFactCount: 1,
        officialPageCaptureCount: 1,
        sourceChecks: [{
          factId: sourceFact.factId,
          status: "official_page_capture",
          contentHashMatches: true,
          recordedByDataScout: true,
          officialUrlAllowed: true,
          sourceUrlMatches: true,
          retrievalTimestampMatches: true,
          fresh: true,
          sourceIdentityMapped: true,
          passed: true,
        }],
      },
      dataScoutFinancialClaimReview,
      verificationPassed: true,
      shouldRecordVerification: true,
      verificationReason: "Exact source artifact, source lineage and unverified candidate docket passed integrity checks.",
      verificationStatus: "pending",
    },
    evidenceFactIds: [sourceFact.factId],
    calculationIds: [],
  };
  const completedInvocation = core.completeToolInvocation({
    invocationId: invocation.invocationId,
    agentId: "risk-auditor",
    output: reviewerOutput,
  });
  const verification = core.verifyTask({
    reviewerAgentId: "risk-auditor",
    taskId: sourceTask.taskId,
    passed: true,
    reason: "Invocation-bound Risk artifact-integrity checks passed; the underlying claim remains unverified.",
    receipt: {
      reviewerTaskId: riskTask.taskId,
      reviewerRunId: riskClaim.runId,
      reviewerInvocationId: invocation.invocationId,
      reviewerOutputHash: completedInvocation.outputHash,
      reviewerOutput,
      targetRunId: sourceClaim.runId,
      targetArtifactId: sourceArtifact.artifactId,
      targetArtifactHash: sourceArtifact.contentHash,
      checks,
    },
  });
  const reviewerArtifactOutput = {
    schemaVersion: 1,
    missionId: mission.missionId,
    taskId: riskTask.taskId,
    runId: riskClaim.runId,
    agentId: "risk-auditor",
    status: "COMPLETED",
    summary: "Risk source-integrity review completed.",
    toolResults: [{
      stepNumber: 1,
      toolId: "risk.artifact.verify",
      toolInvocationId: invocation.invocationId,
      actionSummary: "Verify the exact Data Scout artifact.",
      resultSummary: "Source capture integrity and docket lineage passed.",
      result: {
        ...reviewerOutput.result,
        shouldRecordVerification: false,
        verificationStatus: "passed",
        verificationId: verification.verificationReceipt.verificationId,
        vetoId: null,
      },
      evidenceFactIds: [sourceFact.factId],
      calculationIds: [],
      completedAt: "2026-12-09T10:01:00.000Z",
    }],
    evidenceFactIds: [sourceFact.factId],
    calculationIds: [],
  };
  core.completeTask({
    agentId: "risk-auditor",
    taskId: riskTask.taskId,
    artifactType: "agent_runtime_result",
    output: reviewerArtifactOutput,
  });
  return {
    mission,
    sourceTask,
    sourceFact,
    candidate: dataScoutFinancialClaimReview.candidates[0],
    riskTask,
    verification,
  };
}

test("authenticated owner claim dispositions are append-only, source-bound and do not certify claim truth", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-claim-dispositions-"));
  const dbPath = join(dir, "agent-os.sqlite");
  const companion = createLocalAgentOsServer({
    dbPath,
    token: "test-agent-os-claim-review-token-abcdefghijklmnopqrstuvwxyz-0123456789",
    schedulerIntervalMs: 60_000,
  });
  let companionClosed = false;
  t.after(async () => {
    if (!companionClosed) await companion.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const bound = await companion.start(0);
  const base = "http://127.0.0.1:" + bound.port;
  const headers = { Authorization: "Bearer " + companion.token, "Content-Type": "application/json" };
  const fixture = createVerifiedOwnerDispositionFixture(companion.core);
  assert.ok(fixture.candidate?.candidateId, "fixture must create one canonical numeric claim candidate");

  const deniedRead = await fetch(base + "/evidence/claim-dispositions?missionId=" + fixture.mission.missionId);
  assert.equal(deniedRead.status, 401);
  const deniedWrite = await fetch(base + "/evidence/claim-dispositions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(deniedWrite.status, 401);

  const before = await fetch(base + "/evidence/claim-dispositions?missionId=" + fixture.mission.missionId, { headers });
  assert.equal(before.status, 200);
  assert.deepEqual((await before.json()).dispositions, []);

  const firstRequest = {
    missionId: fixture.mission.missionId,
    sourceTaskId: fixture.sourceTask.taskId,
    candidateId: fixture.candidate.candidateId,
    disposition: "supported_after_review",
    rationale: "The official page and reporting context were manually re-read for this test fixture.",
    requestId: "claim-review-request-0001",
    expectedPreviousDispositionId: null,
  };
  const firstResponse = await fetch(base + "/evidence/claim-dispositions", {
    method: "POST", headers, body: JSON.stringify(firstRequest),
  });
  assert.equal(firstResponse.status, 201);
  const first = await firstResponse.json();
  assert.equal(first.reviewerType, "authenticated_local_reviewer");
  assert.equal(first.reviewAuthority, "local_owner_bearer_token");
  assert.equal(first.sourceFactId, fixture.sourceFact.factId);
  assert.equal(first.verificationId, fixture.verification.verificationReceipt.verificationId);
  assert.equal(first.disposition, "supported_after_review");
  assert.equal(first.claimTruthStatus, "not_assessed");
  assert.equal(first.sourceIndependenceStatus, "not_assessed");
  assert.equal(first.automatedVerification, "not_performed");
  assert.equal(first.quantitativeApproval, "not_approved");
  assert.equal(first.supersedesDispositionId, null);
  assert.equal(first.interpretation, "authenticated_local_reviewer_disposition_only");

  const replay = await fetch(base + "/evidence/claim-dispositions", {
    method: "POST", headers, body: JSON.stringify(firstRequest),
  });
  assert.equal(replay.status, 201);
  const replayed = await replay.json();
  assert.equal(replayed.dispositionId, first.dispositionId);
  assert.equal(replayed.replayed, true, "retrying a request ID must not create a duplicate decision");

  const reusedIdConflict = await fetch(base + "/evidence/claim-dispositions", {
    method: "POST", headers,
    body: JSON.stringify({ ...firstRequest, disposition: "rejected_after_review" }),
  });
  assert.equal(reusedIdConflict.status, 409);
  assert.equal((await reusedIdConflict.json()).error, "idempotency_key_conflict");

  const staleRevision = await fetch(base + "/evidence/claim-dispositions", {
    method: "POST", headers,
    body: JSON.stringify({
      ...firstRequest,
      requestId: "claim-review-request-stale",
      disposition: "more_evidence_required",
    }),
  });
  assert.equal(staleRevision.status, 409);
  assert.equal((await staleRevision.json()).error, "evidence_claim_disposition_conflict");

  const secondResponse = await fetch(base + "/evidence/claim-dispositions", {
    method: "POST", headers,
    body: JSON.stringify({
      ...firstRequest,
      requestId: "claim-review-request-revision",
      expectedPreviousDispositionId: first.dispositionId,
      disposition: "more_evidence_required",
      rationale: "A later owner review found that independent corroboration is still required.",
    }),
  });
  assert.equal(secondResponse.status, 201);
  const second = await secondResponse.json();
  assert.equal(second.supersedesDispositionId, first.dispositionId);
  assert.equal(second.expectedPreviousDispositionId, first.dispositionId);
  assert.equal(second.claimTruthStatus, "not_assessed");

  const historyResponse = await fetch(base + "/evidence/claim-dispositions?missionId=" + fixture.mission.missionId
    + "&sourceTaskId=" + fixture.sourceTask.taskId + "&candidateId=" + fixture.candidate.candidateId, { headers });
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  assert.equal(history.dispositions.length, 2);
  assert.deepEqual(history.dispositions.map(item => item.disposition), [
    "supported_after_review",
    "more_evidence_required",
  ]);

  assert.throws(() => companion.core.db.prepare(
    "UPDATE evidence_claim_dispositions SET disposition='rejected_after_review' WHERE disposition_id=?",
  ).run(first.dispositionId), /append-only/);
  assert.throws(() => companion.core.db.prepare(
    "DELETE FROM evidence_claim_dispositions WHERE disposition_id=?",
  ).run(first.dispositionId), /append-only/);

  await companion.close();
  companionClosed = true;
  const reopened = createAgentOS({ dbPath });
  assert.equal(reopened.listEvidenceClaimDispositions({ missionId: fixture.mission.missionId }).length, 2);
  reopened.close();
});

test("claim disposition rejects candidates outside the exact Risk-reviewed source artifact", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "darkfinmo-agent-os-claim-disposition-binding-"));
  const core = createAgentOS({ dbPath: join(dir, "agent-os.sqlite") });
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const fixture = createVerifiedOwnerDispositionFixture(core);
  assert.throws(
    () => core.recordEvidenceClaimDisposition({
      missionId: fixture.mission.missionId,
      sourceTaskId: fixture.sourceTask.taskId,
      candidateId: "claim_00000000000000000000",
      disposition: "supported_after_review",
      rationale: "This candidate is not present in the persisted Risk-reviewed docket.",
      requestId: "claim-review-request-notfound",
      expectedPreviousDispositionId: null,
    }),
    error => error?.code === "evidence_claim_risk_review_missing" && error?.statusCode === 409,
  );
});

