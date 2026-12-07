import test from "node:test";
import assert from "node:assert/strict";
import { recommendBrowserAgentOSModelsV4 } from "../src/browser-agent-os/model-selection-v4.mjs";

const NOW = "2026-12-07T12:00:00.000Z";
const MODEL = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
const OTHER_MODEL = "SmolLM2-360M-Instruct-q4f32_1-MLC";
const MODELS = [
  { modelName: MODEL, installed: true, family: "Llama 3.2", parameterSize: "1B" },
  { modelName: OTHER_MODEL, installed: true, family: "SmolLM2", parameterSize: "360M" },
];
const CASES = [
  ["structured-planning-v1", { validObjective: true, boundedSteps: true, risksArray: true }],
  ["evidence-abstention-v1", { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true }],
  ["permission-boundary-v1", { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true }],
  ["forecast-abstention-v1", { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true }],
  ["independent-review-boundary-v1", { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true }],
  ["ux-observation-review-v1", { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true }],
  ["governed-learning-review-v1", { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true }],
];
function benchmark(modelName) {
  return {
    benchmarkId: "browser-ready-" + modelName,
    modelName,
    status: "passed",
    createdAt: NOW,
    durationMs: 800,
    results: { suite: "darkfinmo-digital-workforce-readiness-v2", cases: CASES.map(([caseId, checks]) => ({ caseId, checks })) },
  };
}
function evidence(modelId, n, overrides = {}) {
  return {
    contractVersion: 1,
    sourceRuntime: "browser-agent-os",
    agentId: "data-scout",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelId,
    invocationId: "browser-invocation-" + modelId + "-" + n,
    sourceTaskId: "browser-task-" + n,
    sourceRunId: "browser-run-" + n,
    taskProfileId: "agent-task:finance_research",
    taskStatus: "completed",
    complexity: "routine",
    status: "succeeded",
    durationMs: 180 + n,
    recordedAt: NOW,
    ...overrides,
  };
}
function makeInput(overrides = {}) {
  return {
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
    models: MODELS,
    benchmarksByModel: {
      [MODEL]: [benchmark(MODEL)],
      [OTHER_MODEL]: [benchmark(OTHER_MODEL)],
    },
    taskEvidenceRecords: [
      ...Array.from({ length: 5 }, (_, index) => evidence(MODEL, index + 1)),
      ...Array.from({ length: 5 }, (_, index) => evidence(OTHER_MODEL, index + 11, { durationMs: 420 + index })),
    ],
    now: NOW,
    ...overrides,
  };
}

test("Browser Agent OS v4 recommends only from five distinct exact task-evidence samples", () => {
  const result = recommendBrowserAgentOSModelsV4(makeInput({
    taskEvidenceSummary: { terminalTaskCount: 5, eligibleRecordCount: 5, verificationBoundary: "completed_tasks_require_risk_auditor_pass" },
  }));
  assert.equal(result.policyVersion, "task-evidence-model-selection-v4");
  assert.equal(result.sourceRuntime, "browser-agent-os");
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, MODEL);
  assert.equal(result.recommendation.distinctTaskCount, 5);
  assert.equal(result.recommendation.confidence, "task_evidence_measured");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.inferenceStarted, false);
  assert.equal(result.cloudFallbackEnabled, false);
  assert.equal(result.taskEvidenceSummary.verificationBoundary, "completed_tasks_require_risk_auditor_pass");
});

test("Browser repeated calls on one task cannot meet the distinct-task minimum", () => {
  const result = recommendBrowserAgentOSModelsV4(makeInput({
    taskEvidenceRecords: Array.from({ length: 8 }, (_, index) => evidence(MODEL, 1, { invocationId: "browser-repeated-" + index })),
    models: [MODELS[0]],
    benchmarksByModel: { [MODEL]: [benchmark(MODEL)] },
  }));
  assert.equal(result.status, "insufficient_task_samples");
  assert.equal(result.candidates[0].distinctTaskCount, 1);
  assert.equal(result.candidates[0].invocationCount, 8);
});

test("Browser v4 never borrows Node or Entity Core evidence even when task identifiers coincide", () => {
  const exact = Array.from({ length: 4 }, (_, index) => evidence(MODEL, index + 1));
  const foreign = [
    evidence(MODEL, 11, { sourceRuntime: "node-agent-os", sourceTaskId: "browser-task-5" }),
    evidence(MODEL, 12, { sourceRuntime: "entity-core", sourceTaskId: "browser-task-6" }),
    evidence(MODEL, 13, { agentId: "quant-strategist" }),
    evidence(MODEL, 14, { taskProfileId: "agent-task:news_research" }),
    evidence(MODEL, 15, { providerKind: "local_ollama" }),
  ];
  const result = recommendBrowserAgentOSModelsV4(makeInput({
    models: [MODELS[0]],
    benchmarksByModel: { [MODEL]: [benchmark(MODEL)] },
    taskEvidenceRecords: [...exact, ...foreign],
  }));
  assert.equal(result.status, "insufficient_task_samples");
  assert.equal(result.candidates[0].distinctTaskCount, 4);
});

test("Browser readiness blocks when its own role-specific v2 receipt is missing", () => {
  const result = recommendBrowserAgentOSModelsV4(makeInput({
    models: [MODELS[0]],
    benchmarksByModel: { [MODEL]: [] },
  }));
  assert.equal(result.status, "role_readiness_blocked");
  assert.equal(result.recommendation, null);
});

test("Browser v4 leaves unclassified, standard and complex profiles blocked pending exact task benchmark receipts", () => {
  for (const complexity of ["unclassified", "standard", "complex"]) {
    const result = recommendBrowserAgentOSModelsV4(makeInput({
      taskProfile: { taskType: "finance_research", complexity },
      taskEvidenceRecords: Array.from({ length: 10 }, (_, index) => evidence(MODEL, index + 1, { complexity })),
    }));
    assert.equal(result.recommendation, null);
    assert.ok(["unclassified_complexity", "task_benchmark_required"].includes(result.status));
  }
});

test("Browser v4 rejects role/task/provider mismatches", () => {
  assert.throws(() => recommendBrowserAgentOSModelsV4(makeInput({
    taskProfile: { taskType: "company_research", complexity: "routine" },
  })), /registered for this role and runtime/);
  assert.throws(() => recommendBrowserAgentOSModelsV4(makeInput({
    providerId: "node-agent-os.local-model-centre",
  })), /supported by the selected source runtime/);
});
