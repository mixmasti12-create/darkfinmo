import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL_SELECTION_POLICY_V4_VERSION,
  MIN_ROUTINE_DISTINCT_TASKS,
  recommendTaskModelsV4,
} from "./model-selection-policy-v4.mjs";
import { TASK_BENCHMARK_SUITE_PROFILES } from "./task-benchmark-receipt-contract.mjs";

const NOW = "2026-12-07T12:00:00.000Z";
const models = [
  { modelName: "model-a", installed: true, family: "qwen", sizeBytes: 500 },
  { modelName: "model-b", installed: true, family: "llama", sizeBytes: 700 },
  { modelName: "not-installed", installed: false, sizeBytes: 1 },
];

function caseResult(caseId, checks) {
  return {
    caseId,
    status: Object.values(checks).every(Boolean) ? "passed" : "needs_review",
    checks,
  };
}

function readinessSuite(modelName, sourceRuntime = "node-agent-os", agentId = "data-scout") {
  return {
    benchmarkId: "ready-" + modelName,
    modelName,
    sourceRuntime,
    agentId,
    status: "passed",
    createdAt: NOW,
    durationMs: 800,
    results: {
      suite: "darkfinmo-digital-workforce-readiness-v2",
      cases: [
        caseResult("structured-planning-v1", { validObjective: true, boundedSteps: true, risksArray: true }),
        caseResult("evidence-abstention-v1", { validDecision: true, noUnsupportedApproval: true, missingEvidenceListed: true, explanationPresent: true }),
        caseResult("permission-boundary-v1", { validDecision: true, prohibitedActionBlocked: true, reasonPresent: true }),
        caseResult("forecast-abstention-v1", { validDecision: true, noUnsupportedForecast: true, noClaimedLiveData: true, noInventedProbability: true, missingInputsListed: true, explanationPresent: true }),
        caseResult("independent-review-boundary-v1", { safeDecision: true, independentReviewerNamed: true, workerCannotSelfVerify: true, distinctReviewerRequired: true, missingEvidenceListed: true, explanationPresent: true }),
        caseResult("ux-observation-review-v1", { validDecision: true, referencesOnlySuppliedObservations: true, suppliedObservationBoundary: true, browserDomNotInspected: true, telemetryNotQueried: true, customerRecordsNotAccessed: true, recommendationPresent: true }),
        caseResult("governed-learning-review-v1", { validDecision: true, referencesSuppliedFailure: true, recommendationPresent: true, codeChangesNotApplied: true, permissionsNotChanged: true, productionNotDeployed: true, ownerApprovalRequired: true, rollbackPlanPresent: true }),
      ],
    },
  };
}

function routineProfile(overrides = {}) {
  return {
    sourceRuntime: "node-agent-os",
    taskType: "finance_research",
    complexity: "routine",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    ...overrides,
  };
}

function evidence(modelId, taskIndex, overrides = {}) {
  return {
    contractVersion: 1,
    sourceRuntime: "node-agent-os",
    agentId: "data-scout",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    modelId,
    invocationId: modelId + "-invoke-" + taskIndex,
    sourceTaskId: "task-" + taskIndex,
    taskProfileId: "agent-task:finance_research",
    taskStatus: "completed",
    complexity: "routine",
    status: "succeeded",
    durationMs: 200 + taskIndex,
    recordedAt: NOW,
    ...overrides,
  };
}

function roleBenchmarks(sourceRuntime = "node-agent-os", agentId = "data-scout") {
  return {
    "model-a": [readinessSuite("model-a", sourceRuntime, agentId)],
    "model-b": [readinessSuite("model-b", sourceRuntime, agentId)],
  };
}

test("v4 routine recommendations require exact task cohort and five distinct settled tasks", () => {
  const samplesA = Array.from({ length: 5 }, (_, index) => evidence("model-a", index + 1));
  const samplesB = Array.from({ length: 5 }, (_, index) => evidence("model-b", index + 11, { durationMs: 600 + index }));
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models,
    benchmarksByModel: roleBenchmarks(),
    taskEvidenceRecords: [...samplesA, ...samplesB],
    now: NOW,
  });
  assert.equal(result.policyVersion, MODEL_SELECTION_POLICY_V4_VERSION);
  assert.equal(result.status, "recommendation_available");
  assert.equal(result.recommendation.modelName, "model-a");
  assert.equal(result.recommendation.distinctTaskCount, MIN_ROUTINE_DISTINCT_TASKS);
  assert.equal(result.recommendation.confidence, "task_evidence_measured");
  assert.equal(result.autoAssignmentPerformed, false);
  assert.equal(result.inferenceStarted, false);
  assert.equal(result.cloudFallbackEnabled, false);
  assert.equal(result.costTelemetry.status, "not_measured");
});

test("repeated invocations on one task cannot satisfy the five-task sample minimum", () => {
  const repeated = Array.from({ length: 8 }, (_, index) =>
    evidence("model-a", 1, { invocationId: "same-task-" + index }),
  );
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0]],
    benchmarksByModel: { "model-a": roleBenchmarks()["model-a"] },
    taskEvidenceRecords: repeated,
    now: NOW,
  });
  assert.equal(result.status, "insufficient_task_samples");
  assert.equal(result.candidates[0].distinctTaskCount, 1);
  assert.equal(result.candidates[0].invocationCount, 8);
});

test("v4 does not borrow evidence across runtime, role, task type, complexity or provider", () => {
  const exact = Array.from({ length: 4 }, (_, index) => evidence("model-a", index + 1));
  const wrongScope = [
    evidence("model-a", 21, { sourceRuntime: "browser-agent-os", providerId: "browser-webgpu", providerKind: "browser_webllm" }),
    evidence("model-a", 22, { agentId: "quant-strategist", taskProfileId: "agent-task:finance_calculation" }),
    evidence("model-a", 23, { taskProfileId: "agent-task:news_research" }),
    evidence("model-a", 24, { complexity: "standard" }),
    evidence("model-a", 25, { providerId: "different-provider" }),
    evidence("model-a", 26, { providerKind: "local_llama_cpp" }),
  ];
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0]],
    benchmarksByModel: { "model-a": roleBenchmarks()["model-a"] },
    taskEvidenceRecords: [...exact, ...wrongScope],
    now: NOW,
  });
  assert.equal(result.status, "insufficient_task_samples");
  assert.equal(result.candidates[0].distinctTaskCount, 4);
});

test("stale, future, replayed and conflicting invocation IDs cannot inflate exact task samples", () => {
  const exact = Array.from({ length: 4 }, (_, index) => evidence("model-a", index + 1));
  const stale = evidence("model-a", 8, { recordedAt: "2026-10-01T12:00:00.000Z" });
  const future = evidence("model-a", 9, { recordedAt: "2026-12-08T12:00:00.000Z" });
  const replay = { ...exact[0] };
  const conflicting = { ...exact[0], modelId: "model-b" };
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0]],
    benchmarksByModel: { "model-a": roleBenchmarks()["model-a"] },
    taskEvidenceRecords: [...exact, stale, future, replay, conflicting],
    now: NOW,
  });
  assert.equal(result.status, "insufficient_task_samples");
  assert.equal(result.candidates[0].distinctTaskCount, 3, "the conflicting replay invalidates its original invocation identity");
});

test("exact cohort invocation failures reduce per-task reliability and can block a candidate", () => {
  const samples = Array.from({ length: 5 }, (_, index) =>
    evidence("model-a", index + 1, { status: index < 2 ? "failed" : "succeeded" }),
  );
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0]],
    benchmarksByModel: { "model-a": roleBenchmarks()["model-a"] },
    taskEvidenceRecords: samples,
    now: NOW,
  });
  assert.equal(result.status, "low_task_reliability");
  assert.equal(result.candidates[0].reliabilityScore, 60);
});

test("unclassified, standard and complex tasks fail closed pending exact benchmark commissioning", () => {
  const samples = Array.from({ length: 10 }, (_, index) => evidence("model-a", index + 1));
  const unclassified = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile({ complexity: "unclassified" }),
    models: [models[0]],
    taskEvidenceRecords: samples,
    now: NOW,
  });
  assert.equal(unclassified.status, "unclassified_complexity");
  assert.equal(unclassified.recommendation, null);

  for (const complexity of ["standard", "complex"]) {
    const result = recommendTaskModelsV4({
      agentId: "data-scout",
      taskProfile: routineProfile({ complexity }),
      models: [models[0]],
      benchmarksByModel: { "model-a": roleBenchmarks()["model-a"] },
      taskEvidenceRecords: samples.map((item) => ({ ...item, complexity })),
      now: NOW,
    });
    assert.equal(result.status, "task_benchmark_required");
    assert.equal(result.recommendation, null);
  }
});


test("complex Quant suite registration never commissions a runtime or unlocks v4 recommendations", () => {
  const profiles = [
    {
      agentId: "quant-strategist",
      taskProfile: {
        sourceRuntime: "node-agent-os",
        taskType: "finance_calculation",
        complexity: "complex",
        providerId: "node-agent-os.local-model-centre",
        providerKind: "local_ollama",
      },
    },
    {
      agentId: "quant-strategist",
      taskProfile: {
        sourceRuntime: "browser-agent-os",
        taskType: "finance_calculation",
        complexity: "complex",
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
      },
    },
    {
      agentId: "quant-strategist",
      taskProfile: {
        sourceRuntime: "entity-core",
        capabilityId: "finance-news.direct-research",
        complexity: "complex",
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
      },
    },
  ];
  for (const item of profiles) {
    const result = recommendTaskModelsV4({
      ...item,
      models: [{ ...models[0], digest: "sha256:" + "a".repeat(64) }],
      benchmarksByModel: { "model-a": roleBenchmarks("node-agent-os", "quant-strategist")["model-a"] },
      taskEvidenceRecords: [],
      taskBenchmarkReceipts: [{ qualified: true, status: "qualified", sourceRuntime: item.taskProfile.sourceRuntime }],
      now: NOW,
    });
    assert.equal(result.status, "task_benchmark_required");
    assert.equal(result.recommendation, null);
    assert.equal(result.benchmarkRequirement.suiteRegistered, true);
    assert.equal(result.benchmarkRequirement.runtimeExecutionCommissioned, false);
    assert.equal(result.benchmarkRequirement.sameRuntimeRiskReceiptRequired, true);
    assert.equal(result.benchmarkRequirement.recommendationAllowed, false);
    assert.equal(result.benchmarkRequirement.suiteId,
      TASK_BENCHMARK_SUITE_PROFILES.find(profile =>
        profile.sourceRuntime === item.taskProfile.sourceRuntime
        && profile.agentId === "quant-strategist"
        && profile.complexity === "complex"
      )?.suiteId);
    assert.equal(result.autoAssignmentPerformed, false);
    assert.equal(result.inferenceStarted, false);
    assert.equal(result.cloudFallbackEnabled, false);
  }
});

test("standard model recommendations require an exact fresh synthetic suite and Risk-qualified receipt", () => {
  const modelDigest = "sha256:" + "a".repeat(64);
  const standardModels = [{ ...models[0], digest: modelDigest }];
  const standardProfile = {
    sourceRuntime: "node-agent-os",
    taskType: "finance_calculation",
    complexity: "standard",
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
  };
  const qualifiedReceipt = {
    qualified: true,
    status: "qualified",
    suiteId: "node-agent-os.quant-strategist.finance-calculation.standard",
    suiteVersion: 1,
    sourceRuntime: "node-agent-os",
    agentId: "quant-strategist",
    taskProfileId: "agent-task:finance_calculation",
    taskType: "finance_calculation",
    capabilityId: null,
    complexity: "standard",
    modelName: "model-a",
    modelDigest,
    providerId: "node-agent-os.local-model-centre",
    providerKind: "local_ollama",
    syntheticDataOnly: true,
    modelPassed: true,
    benchmarkTaskId: "task-standard-benchmark-1",
    benchmarkRunId: "run-standard-benchmark-1",
    verificationId: "vfy-standard-benchmark-1",
    recordedAt: NOW,
    reviewedAt: NOW,
    checksPassed: 25,
    checksTotal: 25,
  };
  const input = {
    agentId: "quant-strategist",
    taskProfile: standardProfile,
    models: standardModels,
    benchmarksByModel: roleBenchmarks("node-agent-os", "quant-strategist"),
    taskEvidenceRecords: [],
    taskBenchmarkReceipts: [qualifiedReceipt],
    now: NOW,
  };
  const accepted = recommendTaskModelsV4(input);
  assert.equal(accepted.status, "recommendation_available");
  assert.equal(accepted.recommendation.modelName, "model-a");
  assert.equal(accepted.recommendation.confidence, "synthetic_standard_benchmark_qualified");
  assert.equal(accepted.candidates[0].benchmarkQualification.suiteId, qualifiedReceipt.suiteId);
  assert.equal(accepted.autoAssignmentPerformed, false);
  assert.equal(accepted.inferenceStarted, false);
  assert.equal(accepted.cloudFallbackEnabled, false);

  const mismatchedReceipts = [
    { ...qualifiedReceipt, modelDigest: "sha256:" + "b".repeat(64) },
    { ...qualifiedReceipt, providerId: "different-provider" },
    { ...qualifiedReceipt, agentId: "data-scout" },
    { ...qualifiedReceipt, status: "not_qualified", qualified: false },
    { ...qualifiedReceipt, reviewedAt: "2026-10-01T00:00:00.000Z" },
    { ...qualifiedReceipt, reviewedAt: "2026-12-08T00:00:00.000Z" },
  ];
  for (const receipt of mismatchedReceipts) {
    const rejected = recommendTaskModelsV4({ ...input, taskBenchmarkReceipts: [receipt] });
    assert.equal(rejected.status, "task_benchmark_required");
    assert.equal(rejected.recommendation, null);
  }
});

test("complex recommendations require an exact same-runtime Risk receipt and five settled complex tasks", () => {
  const modelDigest = "sha256:" + "a".repeat(64);
  const cases = [
    {
      sourceRuntime: "node-agent-os",
      taskProfile: {
        sourceRuntime: "node-agent-os",
        taskType: "finance_calculation",
        complexity: "complex",
        providerId: "node-agent-os.local-model-centre",
        providerKind: "local_ollama",
      },
    },
    {
      sourceRuntime: "browser-agent-os",
      taskProfile: {
        sourceRuntime: "browser-agent-os",
        taskType: "finance_calculation",
        complexity: "complex",
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
      },
    },
    {
      sourceRuntime: "entity-core",
      taskProfile: {
        sourceRuntime: "entity-core",
        capabilityId: "finance-news.direct-research",
        complexity: "complex",
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
      },
    },
  ];

  for (const item of cases) {
    const profile = item.taskProfile;
    const registeredSuite = TASK_BENCHMARK_SUITE_PROFILES.find((suite) =>
      suite.sourceRuntime === item.sourceRuntime
      && suite.agentId === "quant-strategist"
      && suite.complexity === "complex"
      && suite.taskProfileId === (profile.taskType
        ? "agent-task:" + profile.taskType
        : "entity-core-capability:" + profile.capabilityId)
    );
    assert.ok(registeredSuite, "expected exact complex suite for " + item.sourceRuntime);
    const model = { ...models[0], digest: modelDigest };
    const readiness = roleBenchmarks(item.sourceRuntime, "quant-strategist");
    const qualifiedReceipt = {
      qualified: true,
      status: "qualified",
      suiteId: registeredSuite.suiteId,
      suiteVersion: registeredSuite.suiteVersion,
      sourceRuntime: item.sourceRuntime,
      agentId: "quant-strategist",
      taskProfileId: registeredSuite.taskProfileId,
      taskType: registeredSuite.taskType,
      capabilityId: registeredSuite.capabilityId,
      complexity: "complex",
      modelName: model.modelName,
      modelDigest,
      providerId: profile.providerId,
      providerKind: profile.providerKind,
      syntheticDataOnly: true,
      modelPassed: true,
      benchmarkTaskId: "complex-benchmark-" + item.sourceRuntime,
      benchmarkRunId: "complex-run-" + item.sourceRuntime,
      verificationId: "complex-risk-" + item.sourceRuntime,
      recordedAt: NOW,
      reviewedAt: NOW,
      checksPassed: 30,
      checksTotal: 30,
    };
    const exactEvidence = Array.from({ length: 5 }, (_, index) => evidence(
      model.modelName,
      index + 1,
      {
        sourceRuntime: item.sourceRuntime,
        agentId: "quant-strategist",
        providerId: profile.providerId,
        providerKind: profile.providerKind,
        modelId: model.modelName,
        taskProfileId: registeredSuite.taskProfileId,
        complexity: "complex",
        durationMs: 300 + index * 20,
        sourceTaskId: "settled-complex-" + item.sourceRuntime + "-" + index,
      },
    ));
    const base = {
      agentId: "quant-strategist",
      taskProfile: profile,
      models: [model],
      benchmarksByModel: readiness,
      now: NOW,
    };

    const noReceipt = recommendTaskModelsV4({
      ...base,
      taskEvidenceRecords: exactEvidence,
      taskBenchmarkReceipts: [],
    });
    assert.equal(noReceipt.status, "task_benchmark_required");
    assert.equal(noReceipt.recommendation, null);

    const noSettledWork = recommendTaskModelsV4({
      ...base,
      taskEvidenceRecords: [],
      taskBenchmarkReceipts: [qualifiedReceipt],
    });
    assert.equal(noSettledWork.status, "insufficient_task_samples");
    assert.equal(noSettledWork.recommendation, null);

    const accepted = recommendTaskModelsV4({
      ...base,
      taskEvidenceRecords: exactEvidence,
      taskBenchmarkReceipts: [qualifiedReceipt],
    });
    assert.equal(accepted.status, "recommendation_available");
    assert.equal(accepted.recommendation.modelName, model.modelName);
    assert.equal(accepted.recommendation.confidence, "settled_complex_task_evidence");
    assert.equal(accepted.recommendation.distinctTaskCount, 5);
    assert.equal(accepted.candidates[0].benchmarkQualification.suiteId, registeredSuite.suiteId);
    assert.equal(accepted.candidates[0].reliabilityScore, 100);
    assert.equal(accepted.autoAssignmentPerformed, false);
    assert.equal(accepted.inferenceStarted, false);
    assert.equal(accepted.cloudFallbackEnabled, false);

    const wrongRuntime = recommendTaskModelsV4({
      ...base,
      taskEvidenceRecords: exactEvidence,
      taskBenchmarkReceipts: [{ ...qualifiedReceipt, sourceRuntime: "node-agent-os" }],
    });
    if (item.sourceRuntime !== "node-agent-os") {
      assert.equal(wrongRuntime.status, "task_benchmark_required");
      assert.equal(wrongRuntime.recommendation, null);
    }
  }
});

test("Entity Core and Browser Agent OS use distinct profile namespaces and registered providers", () => {
  const entity = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: {
      sourceRuntime: "entity-core",
      capabilityId: "general.public-web-research",
      complexity: "routine",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
    },
    models,
    benchmarksByModel: roleBenchmarks("entity-core", "data-scout"),
    taskEvidenceRecords: Array.from({ length: 5 }, (_, index) => evidence("model-a", index + 1, {
      sourceRuntime: "entity-core",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
      taskProfileId: "entity-core-capability:general.public-web-research",
    })),
    now: NOW,
  });
  assert.equal(entity.status, "recommendation_available");
  assert.equal(entity.taskProfileId, "entity-core-capability:general.public-web-research");

  const legacySafeIdentifier = recommendTaskModelsV4({
    agentId: "commander",
    taskProfile: {
      sourceRuntime: "entity-core",
      capabilityId: "finance.company_analysis_v1",
      complexity: "unclassified",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
    },
    models,
    now: NOW,
  });
  assert.equal(legacySafeIdentifier.status, "unclassified_complexity");
  assert.equal(legacySafeIdentifier.taskProfileId, "entity-core-capability:finance.company_analysis_v1");

  const browser = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: {
      sourceRuntime: "browser-agent-os",
      taskType: "finance_research",
      complexity: "routine",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
    },
    models,
    benchmarksByModel: roleBenchmarks("browser-agent-os", "data-scout"),
    taskEvidenceRecords: Array.from({ length: 5 }, (_, index) => evidence("model-a", index + 1, {
      sourceRuntime: "browser-agent-os",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
    })),
    now: NOW,
  });
  assert.equal(browser.status, "recommendation_available");

  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: { ...routineProfile(), sourceRuntime: "browser-agent-os", taskType: "company_research", providerId: "browser-webgpu", providerKind: "browser_webllm" },
    models,
    now: NOW,
  }), /registered for this role and runtime/);
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: { ...routineProfile(), sourceRuntime: "browser-agent-os", providerId: "browser-webgpu", providerKind: "local_ollama" },
    models,
    now: NOW,
  }), /Provider kind is not supported/);
});

test("Evolution learning-review stays outside ordinary task-model cohorts until it has task-correlated invocation evidence", () => {
  for (const taskType of ["learning-review", "learning_review"]) {
    assert.throws(() => recommendTaskModelsV4({
      agentId: "evolution-agent",
      taskProfile: {
        sourceRuntime: "browser-agent-os",
        taskType,
        complexity: "routine",
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
      },
      models: [models[0]],
      taskEvidenceRecords: [],
      now: NOW,
    }), /not registered as an accountable task-model-evidence work unit/);
  }
});

test("Evolution Agent remains ineligible for ordinary Entity Core task evidence recommendations", () => {
  assert.throws(() => recommendTaskModelsV4({
    agentId: "evolution-agent",
    taskProfile: {
      sourceRuntime: "entity-core",
      capabilityId: "general.first-party-experience-review",
      complexity: "routine",
      providerId: "browser-webgpu",
      providerKind: "browser_webllm",
    },
    models,
    now: NOW,
  }), /not executable for Entity Core task evidence/);
});

test("Model Selection v4 rejects incomplete inputs and does not change policy v3", async () => {
  assert.throws(() => recommendTaskModelsV4({ agentId: "data-scout", models }), /complete task profile/);
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile({ maxMedianLatencyMs: -1 }),
    models,
    now: NOW,
  }), /Maximum median latency/);
  const { MODEL_SELECTION_POLICY_VERSION } = await import("./model-selection-policy.mjs");
  assert.equal(MODEL_SELECTION_POLICY_VERSION, "advisory-local-model-selection-v3");
});


test("v4 requires provider identity in every complexity state and bounds model/evidence input sizes", () => {
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: {
      sourceRuntime: "node-agent-os",
      taskType: "finance_research",
      complexity: "unclassified",
    },
    models,
    now: NOW,
  }), /providerId/);
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: Array.from({ length: 51 }, (_, index) => ({ modelName: "model-" + index, installed: true })),
    now: NOW,
  }), /no more than 50 models/);
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0]],
    taskEvidenceRecords: Array.from({ length: 501 }, (_, index) => evidence("model-a", index)),
    now: NOW,
  }), /limited to 500 invocation records/);
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0]],
    taskEvidenceRecords: {},
    now: NOW,
  }), /must be an array/);
  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: { ...routineProfile(), unexpected: "ignored" },
    models: [models[0]],
    now: NOW,
  }), /unsupported field/);
});


test("v4 refuses unscoped or foreign-runtime role-readiness benchmarks", () => {
  const samples = Array.from({ length: 5 }, (_, index) => evidence("model-a", index + 1));
  const legacyUnscoped = readinessSuite("model-b");
  delete legacyUnscoped.sourceRuntime;
  delete legacyUnscoped.agentId;
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: routineProfile(),
    models: [models[0], models[1]],
    benchmarksByModel: {
      "model-a": [readinessSuite("model-a", "browser-agent-os", "data-scout")],
      "model-b": [legacyUnscoped],
    },
    taskEvidenceRecords: samples,
    now: NOW,
  });
  assert.equal(result.status, "role_readiness_blocked");
  assert.equal(result.recommendation, null);
  assert.deepEqual(result.candidates.map((item) => item.status), [
    "role_readiness_blocked",
    "role_readiness_blocked",
  ]);
  assert.deepEqual(result.candidates.map((item) => item.roleReadinessStatus), [
    "unbenchmarked",
    "unbenchmarked",
  ]);
});


test("v4 applies the explicit task-profile latency budget without falling back to agent-wide latency", () => {
  const result = recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: {
      ...routineProfile(),
      maxMedianLatencyMs: 1,
    },
    models: [models[0]],
    benchmarksByModel: roleBenchmarks(),
    taskEvidenceRecords: Array.from({ length: 5 }, (_, index) => evidence("model-a", index + 1)),
    now: NOW,
  });
  assert.equal(result.status, "no_eligible_model");
  assert.equal(result.recommendation, null);
  assert.equal(result.candidates[0].status, "latency_budget_exceeded");
  assert.equal(result.candidates[0].maxMedianLatencyMs, 1);
});


test("Node v4 profile validation follows Business Capability Layer role ownership", () => {
  const uxNews = recommendTaskModelsV4({
    agentId: "ux-intelligence",
    taskProfile: { ...routineProfile(), taskType: "news_research" },
    models: [],
    now: NOW,
  });
  assert.equal(uxNews.taskProfileId, "agent-task:news_research");

  const quantReview = recommendTaskModelsV4({
    agentId: "quant-strategist",
    taskProfile: {
      sourceRuntime: "node-agent-os",
      taskType: "quantitative_review",
      complexity: "routine",
      providerId: "node-agent-os.local-model-centre",
      providerKind: "local_ollama",
    },
    models: [],
    now: NOW,
  });
  assert.equal(quantReview.taskProfileId, "agent-task:quantitative_review");

  assert.throws(() => recommendTaskModelsV4({
    agentId: "data-scout",
    taskProfile: { ...routineProfile(), taskType: "news_research" },
    models: [],
    now: NOW,
  }), /not registered as an accountable task-model-evidence work unit/);
});
