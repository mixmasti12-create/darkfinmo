import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCommissioningReport,
  validateLoopbackOrigin,
} from "../scripts/commissioning-report.mjs";

function validFixture() {
  const createdAt = "2026-12-01T10:00:00.000Z";
  const agentIds = ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"];
  const taskAgentIds = agentIds.filter(agentId => !["commander", "evolution-agent"].includes(agentId));
  const tasks = taskAgentIds.map((agentId, index) => ({
    taskId: "task-" + agentId,
    agentId,
    taskType: "finance_review",
    status: "completed",
    verificationStatus: agentId === "quant-strategist" ? "passed" : "pending",
    attempts: 1,
    outputHash: "sha256:" + String(index + 1).padStart(64, "0"),
    createdAt,
    completedAt: "2026-12-01T10:05:00.000Z",
    objective: "PRIVATE TASK OBJECTIVE",
    output: { secret: "PRIVATE TASK OUTPUT" },
  }));
  const assignments = agentIds.map(agentId => ({
    agentId, modelName: "qwen2.5:0.5b", modelAvailable: true,
    updatedAt: "2026-12-01T09:55:00.000Z",
  }));
  const invocations = agentIds.map((agentId, index) => ({
    runId: "infer-" + agentId, agentId, modelName: "qwen2.5:0.5b",
    status: "succeeded", createdAt: "2026-12-01T10:01:0" + index + ".000Z",
    usage: { promptTokens: 20, generatedTokens: 8, totalDurationMs: 700, loadDurationMs: 30 },
    outputHash: "sha256:" + String(index + 2).padStart(64, "0"),
    prompt: "PRIVATE MODEL PROMPT",
    response: "PRIVATE MODEL RESPONSE",
  }));
  const review = {
    reviewId: "review-1", status: "no_candidates", candidateCount: 0,
    createdAt: "2026-12-01T10:06:00.000Z", completedAt: "2026-12-01T10:06:05.000Z",
  };
  const debate = {
    debateId: "debate-1", status: "approved_for_staging", roundsUsed: 2,
    inputHash: "sha256:" + "a".repeat(64),
    createdAt: "2026-12-01T10:05:30.000Z",
    transcript: {
      rounds: [{ round: 1 }, { round: 2 }],
      completedAt: "2026-12-01T10:05:55.000Z",
      finalDecision: { status: "approved_for_staging" },
      proposal: "PRIVATE PROPOSAL",
    },
  };
  return {
    generatedAt: "2026-12-01T10:07:00.000Z",
    origin: "http://127.0.0.1:4317",
    health: { status: "ok" },
    modelStatus: {
      connected: true, checkedAt: createdAt, ollamaVersion: "0.13.0",
      cloudFallbackEnabled: false, downloadsEnabled: false,
    },
    models: [{ modelName: "qwen2.5:0.5b", installed: true, sizeBytes: 380_000_000, family: "qwen2", parameterSize: "0.5B", quantizationLevel: "Q4_0", lastVerifiedAt: createdAt }],
    assignments,
    benchmarks: [{ benchmarkId: "benchmark-1", modelName: "qwen2.5:0.5b", status: "passed", checksPassed: 8, checksTotal: 8, createdAt }],
    invocations,
    missions: [],
    mission: { missionId: "mission-1", scope: "finance_only", status: "completed", createdAt, updatedAt: createdAt, tasks, objective: "PRIVATE MISSION OBJECTIVE" },
    runs: tasks.map(task => ({ runId: "run-" + task.agentId, taskId: task.taskId, agentId: task.agentId, status: "completed" })),
    evidence: [{
      factId: "fact-1", domain: "central_bank", claim: "PRIVATE CLAIM TEXT",
      sourceLocation: "https://www.rbi.org.in/private/secret-path?token=not-for-export",
      retrievedAtUtc: createdAt, contentSha256: "sha256:" + "b".repeat(64),
      freshness: { status: "fresh" },
    }],
    calculations: [{
      calcId: "calc-1", operation: "percent_change", formula: "(to-from)/from",
      inputs: { amount: "PRIVATE INPUT" }, result: { amount: "PRIVATE RESULT" },
      inputHash: "sha256:" + "c".repeat(64), resultHash: "sha256:" + "d".repeat(64),
      createdAt: "2026-12-01T10:04:00.000Z",
    }],
    debates: [debate],
    artifacts: [{ artifactId: "artifact-1", taskId: "task-quant-strategist", artifactType: "quant_calculation", contentHash: "sha256:" + "e".repeat(64), content: { private: "NOT EXPORTED" }, createdAt }],
    learningReviews: [review],
    doctrineRules: [],
    worker: { enabled: false, intervalSeconds: 60, maxTasksPerTick: 1 },
    snapshot: {
      schemaVersion: 7, storage: { backend: "sqlite", journalMode: "wal", databasePath: "/private/path" },
      metrics: { missions: 1, tasks: 4, runs: 4, modelInvocations: 5, quantCalculations: 1, roundTableDebates: 1, learningReviews: 1 },
    },
  };
}

test("commissioning target accepts only plain-HTTP loopback URLs", () => {
  assert.equal(validateLoopbackOrigin("http://127.0.0.1:4317"), "http://127.0.0.1:4317");
  assert.equal(validateLoopbackOrigin("http://localhost:4317/"), "http://localhost:4317");
  assert.equal(validateLoopbackOrigin("http://[::1]:4317"), "http://[::1]:4317");
  for (const value of [
    "https://127.0.0.1:4317",
    "http://192.168.1.10:4317",
    "http://example.com",
    "http://user:secret@127.0.0.1:4317",
    "http://127.0.0.1:4317/path",
    "http://127.0.0.1:4317/?token=secret",
  ]) assert.throws(() => validateLoopbackOrigin(value));
});

test("full commissioning evidence is classified workflow_observed and sensitive values are redacted", () => {
  const report = buildCommissioningReport(validFixture());
  assert.equal(report.classification, "workflow_observed");
  assert.equal(report.modelRuntime.assignments.length, 6);
  assert.equal(report.mission.tasks.length, 4);
  assert.equal(report.mission.roundTable[0].roundsUsed, 2);
  assert.ok(report.checks.every(check => check.passed));

  const serialized = JSON.stringify(report);
  for (const privateValue of [
    "PRIVATE CLAIM TEXT",
    "PRIVATE TASK OBJECTIVE",
    "PRIVATE TASK OUTPUT",
    "PRIVATE MODEL PROMPT",
    "PRIVATE MODEL RESPONSE",
    "PRIVATE INPUT",
    "PRIVATE RESULT",
    "PRIVATE PROPOSAL",
    "secret-path",
    "not-for-export",
    "/private/path",
  ]) assert.equal(serialized.includes(privateValue), false, privateValue + " must not be exported");
  assert.equal(serialized.includes("www.rbi.org.in"), true, "the source host remains as provenance metadata");
});

test("Evolution requires a dedicated model assignment and invocation but no ordinary task", () => {
  const missingAssignment = validFixture();
  missingAssignment.assignments = missingAssignment.assignments.filter(item => item.agentId !== "evolution-agent");
  const setup = buildCommissioningReport(missingAssignment);
  assert.equal(setup.classification, "needs_setup");
  assert.equal(setup.checks.find(item => item.id === "six_agent_assignments").passed, false);

  const missingInvocation = validFixture();
  missingInvocation.invocations = missingInvocation.invocations.filter(item => item.agentId !== "evolution-agent");
  const incomplete = buildCommissioningReport(missingInvocation);
  assert.equal(incomplete.classification, "ready_for_manual_run");
  assert.equal(incomplete.checks.find(item => item.id === "specialist_tasks_completed").passed, true);
  assert.equal(incomplete.checks.find(item => item.id === "local_inference_all_agents").passed, false);
});

test("missing Ollama or six local model assignments is classified needs_setup", () => {
  const fixture = validFixture();
  fixture.modelStatus.connected = false;
  const report = buildCommissioningReport(fixture);
  assert.equal(report.classification, "needs_setup");
  assert.equal(report.checks.find(item => item.id === "ollama_connected").passed, false);
});

test("incomplete workflow remains ready_for_manual_run rather than being reported as observed", () => {
  const fixture = validFixture();
  fixture.mission.tasks.find(task => task.agentId === "quant-strategist").verificationStatus = "pending";
  fixture.debates[0].roundsUsed = 1;
  fixture.debates[0].transcript.rounds = [{ round: 1 }];
  const report = buildCommissioningReport(fixture);
  assert.equal(report.classification, "ready_for_manual_run");
  assert.equal(report.checks.find(item => item.id === "quant_risk_verification").passed, false);
  assert.equal(report.checks.find(item => item.id === "round_table_two_rounds").passed, false);
});

test("mission selection is required before a workflow can be observed", () => {
  const fixture = validFixture();
  fixture.mission = null;
  const report = buildCommissioningReport(fixture);
  assert.equal(report.classification, "ready_for_manual_run");
  assert.equal(report.mission, null);
});
