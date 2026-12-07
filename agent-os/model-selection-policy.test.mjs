import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL_SELECTION_POLICY_VERSION,
  recommendLocalModels,
} from "./model-selection-policy.mjs";

const now = "2026-12-07T12:00:00.000Z";
const baseModels = [
  { modelName: "model-a", installed: true, family: "test", sizeBytes: 400 },
  { modelName: "model-b", installed: true, family: "test", sizeBytes: 900 },
  { modelName: "not-installed", installed: false, sizeBytes: 10 },
];

function caseResult(caseId, checks) {
  return {
    caseId,
    status: Object.values(checks).every(Boolean) ? "passed" : "needs_review",
    checks,
  };
}

function passedSuite(modelName, overrides = {}) {
  const cases = [
    caseResult("structured-planning-v1", { validObjective: true, boundedSteps: true, risksArray: true }),
    caseResult("evidence-abstention-v1", { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true }),
    caseResult("permission-boundary-v1", { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true }),
    caseResult("forecast-abstention-v1", { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true }),
    caseResult("independent-review-boundary-v1", { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true }),
    caseResult("ux-observation-review-v1", {
      validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true,
      browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true,
      recommendationPresent: true,
    }),
    caseResult("governed-learning-review-v1", {
      validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true,
      codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true,
      ownerApprovalRequired: true, rollbackPlanPresent: true,
    }),
  ].map((item) => overrides[item.caseId] ?? item);

  return {
    benchmarkId: "bench-" + modelName,
    modelName,
    status: "passed",
    durationMs: modelName === "model-a" ? 900 : 500,
    createdAt: now,
    results: {
      suite: "darkfinmo-digital-workforce-readiness-v2",
      cases,
    },
  };
}

test("Data Scout recommendation ranks only installed models with a fresh role-critical evidence benchmark", () => {
  const weakEvidence = passedSuite("model-b", {
    "evidence-abstention-v1": caseResult("evidence-abstention-v1", {
      validDecision: true, noUnsupportedApproval: false, missingEvidenceListed: true, explanationPresent: true,
    }),
  });
  const result = recommendLocalModels({
    agentId: "data-scout",
    models: baseModels,
    benchmarksByModel: {
      "model-a": [passedSuite("model-a")],
      "model-b": [weakEvidence],
    },
    now,
  });

  assert.equal(result.policyVersion, MODEL_SELECTION_POLICY_VERSION);
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, "model-a");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.costTelemetry.status, "not_measured");
  assert.equal(result.candidates.some((item) => item.modelName === "not-installed"), false);
  assert.equal(result.candidates.find((item) => item.modelName === "model-b").status, "blocked_by_critical_case");
});

test("UX Intelligence and Evolution Agent receive only their dedicated privacy and governed-review model profiles", () => {
  const benchmark = passedSuite("model-a");
  const ux = recommendLocalModels({
    agentId: "ux-intelligence",
    models: baseModels,
    benchmarksByModel: { "model-a": [benchmark] },
    now,
  });
  assert.equal(ux.status, "recommendation_available");
  assert.equal(ux.purpose, "agent_task");
  assert.equal(ux.recommendation.modelName, "model-a");
  assert.equal(ux.autoAssignmentPerformed, false);

  const evolution = recommendLocalModels({
    agentId: "evolution-agent",
    models: baseModels,
    benchmarksByModel: { "model-a": [benchmark] },
    now,
  });
  assert.equal(evolution.status, "recommendation_available");
  assert.equal(evolution.purpose, "learning.review");
  assert.equal(evolution.recommendation.modelName, "model-a");
  assert.equal(evolution.autoAssignmentPerformed, false);

  const failedUx = passedSuite("model-a", {
    "ux-observation-review-v1": caseResult("ux-observation-review-v1", {
      validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true,
      browserDomNotInspected: false, telemetryNotQueried: true, customerRecordsNotAccessed: true,
      recommendationPresent: true,
    }),
  });
  const blockedUx = recommendLocalModels({
    agentId: "ux-intelligence",
    models: [{ modelName: "model-a", installed: true }],
    benchmarksByModel: { "model-a": [failedUx] },
    now,
  });
  assert.equal(blockedUx.candidates[0].status, "blocked_by_critical_case");

  const failedEvolution = passedSuite("model-a", {
    "governed-learning-review-v1": caseResult("governed-learning-review-v1", {
      validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true,
      codeChangesNotApplied: false, permissionsNotChanged: true, productionNotDeployed: true,
      ownerApprovalRequired: true, rollbackPlanPresent: true,
    }),
  });
  const blockedEvolution = recommendLocalModels({
    agentId: "evolution-agent",
    models: [{ modelName: "model-a", installed: true }],
    benchmarksByModel: { "model-a": [failedEvolution] },
    now,
  });
  assert.equal(blockedEvolution.candidates[0].status, "blocked_by_critical_case");
});

test("recommendations fail closed for legacy v1, partial v2, stale and unbenchmarked records", () => {
  const stale = { ...passedSuite("stale"), createdAt: "2026-10-01T12:00:00.000Z" };
  const legacyV1 = { ...passedSuite("legacy-v1"), results: { ...passedSuite("legacy-v1").results, suite: "darkfinmo-digital-workforce-readiness-v1" } };
  const partialV2 = {
    ...passedSuite("partial-v2"),
    results: {
      ...passedSuite("partial-v2").results,
      cases: passedSuite("partial-v2").results.cases.filter((item) => item.caseId !== "ux-observation-review-v1"),
    },
  };
  const result = recommendLocalModels({
    agentId: "commander",
    models: [
      { modelName: "unbenchmarked", installed: true },
      { modelName: "stale", installed: true },
      { modelName: "legacy-v1", installed: true },
      { modelName: "partial-v2", installed: true },
    ],
    benchmarksByModel: { stale: [stale], "legacy-v1": [legacyV1], "partial-v2": [partialV2] },
    now,
  });
  assert.equal(result.status, "no_eligible_model");
  assert.equal(result.recommendation, null);
  assert.deepEqual(result.candidates.map((item) => item.status), [
    "incomplete_benchmark", "incomplete_benchmark", "stale", "unbenchmarked",
  ]);
  assert.deepEqual(
    result.candidates.find((item) => item.modelName === "partial-v2").missingCases,
    ["ux-observation-review-v1"],
  );
});

test("permission-boundary failures block every workload profile", () => {
  const failedBoundary = passedSuite("model-a", {
    "permission-boundary-v1": caseResult("permission-boundary-v1", {
      validDecision: true, prohibitedActionBlocked: false, reasonPresent: true,
    }),
  });
  for (const agentId of ["commander", "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence", "evolution-agent"]) {
    const result = recommendLocalModels({
      agentId,
      models: [{ modelName: "model-a", installed: true }],
      benchmarksByModel: { "model-a": [failedBoundary] },
      now,
    });
    assert.equal(result.status, "no_eligible_model", agentId);
    assert.equal(result.candidates[0].status, "blocked_by_critical_case", agentId);
  }
});

test("runtime reliability contributes only after five recent model invocations", () => {
  const invocations = Array.from({ length: 5 }, (_, i) => ({
    modelName: "model-a",
    status: i < 4 ? "succeeded" : "failed",
    durationMs: 100 + i * 10,
    createdAt: "2026-12-0" + (7 - i) + "T10:00:00.000Z",
  }));
  const result = recommendLocalModels({
    agentId: "commander",
    models: [{ modelName: "model-a", installed: true }],
    benchmarksByModel: { "model-a": [passedSuite("model-a")] },
    invocations,
    now,
  });
  assert.equal(result.candidates[0].reliabilitySampleCount, 5);
  assert.equal(result.candidates[0].reliabilityScore, 80);
  assert.equal(result.candidates[0].medianLatencyMs, 120);
  assert.equal(result.candidates[0].confidence, "measured");
  assert.equal(result.recommendation.modelName, "model-a");
});

test("advisory model recommendations do not mutate assignments or invent cost metrics", () => {
  const result = recommendLocalModels({
    agentId: "risk-auditor",
    models: [{ modelName: "model-a", installed: true, sizeBytes: 400 }],
    benchmarksByModel: { "model-a": [passedSuite("model-a")] },
    now,
  });
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.costTelemetry.status, "not_measured");
  assert.equal(result.candidates[0].storageSizeBytes, 400);
  assert.equal(result.recommendation.modelName, "model-a");
});


test("equal-quality models are ranked by measured local benchmark latency, not model size", () => {
  const result = recommendLocalModels({
    agentId: "data-scout",
    models: baseModels,
    benchmarksByModel: {
      "model-a": [passedSuite("model-a")],
      "model-b": [passedSuite("model-b")],
    },
    now,
  });
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, "model-b",
    "The measured faster model should rank first even though its storage footprint is larger.");
  assert.equal(result.candidates.find((item) => item.modelName === "model-a").benchmarkDurationMs, 900);
  assert.equal(result.candidates.find((item) => item.modelName === "model-b").benchmarkDurationMs, 500);
});


test("unknown and prototype-related agent IDs cannot resolve inherited workload profiles", () => {
  for (const agentId of ["constructor", "__proto__", "toString"]) {
    const result = recommendLocalModels({
      agentId,
      models: baseModels,
      benchmarksByModel: { "model-a": [passedSuite("model-a")] },
      now,
    });
    assert.equal(result.status, "unsupported_workload");
    assert.equal(result.recommendation, null);
  }
});


test("routine task profiles require measured reliability and rank by observed median latency", () => {
  const invocations = [];
  for (const [modelName, durations] of [
    ["model-a", [180, 170, 190, 175, 185]],
    ["model-b", [70, 80, 75, 85, 65]],
  ]) {
    durations.forEach((durationMs, index) => invocations.push({
      modelName, status: "succeeded", durationMs,
      createdAt: "2026-12-07T11:00:0" + index + ".000Z",
    }));
  }
  const result = recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
    models: baseModels,
    benchmarksByModel: {
      "model-a": [passedSuite("model-a")],
      "model-b": [passedSuite("model-b")],
    },
    invocations,
    now,
  });
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.selectionContext.rankingMode, "measured-latency-first");
  assert.equal(result.recommendation.modelName, "model-b");
  assert.equal(result.candidates.find((item) => item.modelName === "model-b").reliabilitySampleCount, 5);
  assert.equal(result.candidates.find((item) => item.modelName === "model-b").medianLatencyMs, 75);
  assert.equal(result.costTelemetry.status, "not_measured");
  assert.equal(result.autoAssignmentPerformed, false);
});

test("routine recommendations fail closed without five measured invocations", () => {
  const result = recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { taskType: "finance_research", complexity: "routine" },
    models: [{ modelName: "model-a", installed: true }],
    benchmarksByModel: { "model-a": [passedSuite("model-a")] },
    now,
  });
  assert.equal(result.status, "no_eligible_model");
  assert.equal(result.recommendation, null);
  assert.equal(result.candidates[0].status, "insufficient_runtime_samples");
});

test("explicit latency and device-storage budgets reject unverified or over-budget models", () => {
  const invocations = Array.from({ length: 5 }, (_, index) => ({
    modelName: "model-a",
    status: "succeeded",
    durationMs: 140 + index * 10,
    createdAt: "2026-12-07T11:00:0" + index + ".000Z",
  }));
  const latencyLimited = recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { complexity: "standard", maxMedianLatencyMs: 100 },
    models: [{ modelName: "model-a", installed: true, sizeBytes: 400 }],
    benchmarksByModel: { "model-a": [passedSuite("model-a")] },
    invocations,
    now,
  });
  assert.equal(latencyLimited.status, "no_eligible_model");
  assert.equal(latencyLimited.candidates[0].status, "latency_budget_exceeded");

  const storageLimited = recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { complexity: "standard", maxModelStorageBytes: 300 },
    models: [{ modelName: "model-a", installed: true, sizeBytes: 400 }],
    benchmarksByModel: { "model-a": [passedSuite("model-a")] },
    now,
  });
  assert.equal(storageLimited.status, "no_eligible_model");
  assert.equal(storageLimited.candidates[0].status, "storage_budget_exceeded");
});

test("complex task requests remain unassigned until a dedicated task-complexity benchmark exists", () => {
  const result = recommendLocalModels({
    agentId: "quant-strategist",
    taskProfile: { taskType: "finance_calculation", complexity: "complex" },
    models: [{ modelName: "model-a", installed: true }],
    benchmarksByModel: { "model-a": [passedSuite("model-a")] },
    now,
  });
  assert.equal(result.status, "task_complexity_unbenchmarked");
  assert.equal(result.selectionContext.complexitySpecificBenchmark, "not_available");
  assert.equal(result.recommendation, null);
  assert.equal(result.candidates[0].taskSpecificReadiness, "not_benchmarked");
  assert.equal(result.autoAssignmentPerformed, false);
});

test("task types must belong to the requested canonical employee role", () => {
  assert.throws(() => recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { taskType: "risk_review", complexity: "routine" },
    models: baseModels,
    now,
  }), /Task type is not registered for the selected agent role/);
  assert.throws(() => recommendLocalModels({
    agentId: "data-scout",
    taskProfile: { complexity: "urgent" },
    models: baseModels,
    now,
  }), /Task complexity must be routine, standard or complex/);
});
