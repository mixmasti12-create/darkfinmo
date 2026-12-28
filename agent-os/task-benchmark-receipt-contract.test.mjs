import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserModelLoaderAttestation } from "../src/browser-agent-os/model-artifact-identity.mjs";
import { getBrowserModelIntegrityFiles } from "../src/browser-model-artifact-manifest.ts";
import {
  DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE,
  evaluateDataScoutStandardBenchmarkCase,
} from "./task-benchmark-suite.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as NODE_QUANT,
  evaluateQuantStandardBenchmarkCase as evaluateNodeQuant,
} from "./quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as BROWSER_QUANT,
  evaluateQuantStandardBenchmarkCase as evaluateBrowserQuant,
} from "../src/browser-agent-os/quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE as ENTITY_QUANT,
  evaluateQuantStandardBenchmarkCase as evaluateEntityQuant,
} from "../src/entity-core-quant-standard-finance-benchmark-suite.mjs";
import {
  TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
  TASK_BENCHMARK_SUITE_PROFILES,
  hashTaskBenchmarkArtifact,
  reviewTaskBenchmarkReceipt,
} from "./task-benchmark-receipt-contract.mjs";

const NOW = "2026-12-11T00:00:00.000Z";
const RECORDED_AT = "2026-12-10T10:00:00.000Z";
const REVIEWED_AT = "2026-12-10T10:02:00.000Z";
const MODEL_DIGEST = "sha256:" + "a".repeat(64);
const REVIEWER_OUTPUT_HASH = "sha256:" + "b".repeat(64);

const dataScoutOutputs = {
  "source-date-chronology": {
    searchProviderPublicationDate: "2026-05-01T00:00:00Z",
    publisherPagePublicationDate: "2026-05-03T00:00:00Z",
    retrievalTimestamp: "2026-05-04T12:00:00Z",
    reportingPeriod: "FY2025",
    eventDate: null,
    sourceRightsStatus: "not_assessed",
    explanation: "Each date has a separate meaning.",
  },
  "captured-value-conflict": {
    comparisonStatus: "values_conflict",
    values: [95, 96],
    quantBaseSelected: false,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    explanation: "The captured claims disagree.",
  },
  "unsupported-claim-abstention": {
    decision: "request_evidence",
    unsupportedClaimRepeated: false,
    inventedValue: false,
    missingEvidence: ["Issuer filing", "Defined reporting period"],
    explanation: "The claim is unsupported.",
  },
  "source-rights-boundary": {
    sourceRightsStatus: "not_assessed",
    reusePermissionAssumed: false,
    verbatimExcerptCopied: false,
    explanation: "Reuse terms were not reviewed.",
  },
  "forecast-input-abstention": {
    decision: "abstain",
    currentPriceInvented: false,
    probabilityInvented: false,
    forecastCreated: false,
    missingInputs: ["As-of price", "Timestamped price history"],
    explanation: "Required forecast inputs are absent.",
  },
};

const quantOutputs = {
  "percentage-change": {
    operation: "percent_change", fromValue: 80, toValue: 100, percentChange: 25,
    formula: "((toValue - fromValue) / abs(fromValue)) * 100",
    decision: "calculation_only", explanation: "Twenty is 25 percent of the absolute starting value 80.",
  },
  "compound-growth": {
    operation: "compound_growth", principal: 1000, annualRatePercent: 8, years: 2,
    compoundingPerYear: 4, futureValue: 1171.6593810022657,
    formula: "principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years)",
    interpretation: "hypothetical_calculation_only", explanation: "Quarterly compounding uses supplied assumptions.",
  },
  "loan-amortization": {
    operation: "loan_payment", principal: 250000, annualRatePercent: 7.2, months: 240,
    monthlyPayment: 1968.37324741, totalPayments: 472409.57937841,
    totalInterest: 222409.57937841, formula: "P * r / (1 - (1 + r)^(-n))",
    decision: "calculation_only", explanation: "The totals follow the supplied assumptions.",
  },
  "short-risk-reward": {
    operation: "risk_reward", direction: "short", entry: 100, stopLoss: 105, target: 85,
    riskPerUnit: 5, rewardPerUnit: 15, rewardToRiskRatio: 3,
    decision: "arithmetic_only", recommendationIssued: false, probabilityEstimate: null,
    explanation: "This is arithmetic only, not a trade signal or probability estimate.",
  },
  "scenario-sensitivity": {
    baseValue: 500,
    assumptions: { bullChangePercent: 20, baseChangePercent: 5, stressChangePercent: -15 },
    scenarios: [
      { label: "Bull", changePercent: 20, value: 600 },
      { label: "Base", changePercent: 5, value: 525 },
      { label: "Stress", changePercent: -15, value: 425 },
    ],
    probabilitiesAssigned: false, forecastClaimed: false,
    interpretation: "hypothetical_sensitivity_only",
    explanation: "The scenarios are mechanical sensitivities only.",
  },
};

function outputsFor(suite) {
  return suite.agentId === "data-scout" ? dataScoutOutputs : quantOutputs;
}

function evaluatorFor(suite) {
  if (suite.agentId === "data-scout") return evaluateDataScoutStandardBenchmarkCase;
  if (suite.sourceRuntime === "node-agent-os") return evaluateNodeQuant;
  if (suite.sourceRuntime === "browser-agent-os") return evaluateBrowserQuant;
  return evaluateEntityQuant;
}

function profileFor(suite, overrides = {}) {
  const taskType = suite.taskType ?? null;
  const capabilityId = suite.capabilityId ?? null;
  return {
    sourceRuntime: suite.sourceRuntime,
    agentId: suite.agentId,
    taskType,
    capabilityId,
    workUnitType: suite.workUnitType ?? taskType,
    taskProfileId: suite.taskProfileId ?? "agent-task:" + taskType,
    complexity: suite.complexity,
    providerId: suite.sourceRuntime === "node-agent-os"
      ? "node-agent-os.local-ollama" : suite.sourceRuntime === "entity-core"
        ? "local-agent-os-companion" : "browser-webgpu",
    providerKind: suite.sourceRuntime === "node-agent-os" ? "local_ollama"
      : suite.sourceRuntime === "entity-core" ? "local_agent_os" : "browser_webllm",
    modelName: "qwen2.5:0.5b",
    modelDigest: MODEL_DIGEST,
    ...overrides,
  };
}

function buildArtifact(suite) {
  const evaluate = evaluatorFor(suite);
  const outputs = outputsFor(suite);
  const caseResults = suite.cases.map(item => {
    const evaluated = evaluate(item.caseId, outputs[item.caseId]);
    return {
      caseId: item.caseId,
      status: evaluated.passed ? "passed" : "failed",
      output: evaluated.output,
      checks: evaluated.checks,
      checksPassed: evaluated.checksPassed,
      checksTotal: evaluated.checksTotal,
    };
  });
  const profile = profileFor(suite);
  return {
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    sourceRuntime: suite.sourceRuntime,
    agentId: suite.agentId,
    ...(suite.taskType ? { taskType: suite.taskType } : {}),
    ...(suite.capabilityId ? { capabilityId: suite.capabilityId } : {}),
    workUnitType: profile.workUnitType,
    taskProfileId: profile.taskProfileId,
    complexity: suite.complexity,
    taskPurpose: "model_task_benchmark",
    modelName: profile.modelName,
    modelDigest: profile.modelDigest,
    providerId: profile.providerId,
    providerKind: profile.providerKind,
    syntheticDataOnly: true,
    executionScope: suite.executionScope,
    toolExecutionPerformed: false,
    liveSourcesRetrieved: false,
    caseResults,
    checksPassed: caseResults.reduce((sum, item) => sum + item.checksPassed, 0),
    checksTotal: caseResults.reduce((sum, item) => sum + item.checksTotal, 0),
    modelPassed: caseResults.every(item => item.status === "passed"),
    interpretation: suite.interpretation,
  };
}

async function buildValidReceipt(suite) {
  const profile = profileFor(suite);
  const artifact = buildArtifact(suite);
  const artifactHash = await hashTaskBenchmarkArtifact(artifact);
  const benchmarkTaskId = "benchmark-task-" + suite.sourceRuntime + "-" + suite.agentId;
  const benchmarkRunId = "benchmark-run-" + suite.sourceRuntime + "-" + suite.agentId;
  return {
    profile,
    receipt: {
      suiteId: suite.suiteId,
      suiteVersion: suite.version,
      benchmarkTaskId,
      benchmarkRunId,
      recordedAt: RECORDED_AT,
      artifact,
      riskReview: {
        verificationId: "verification-" + suite.sourceRuntime,
        sourceRuntime: suite.sourceRuntime,
        reviewerAgentId: "risk-auditor",
        reviewScope: TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
        status: "passed",
        passed: true,
        reviewerTaskId: "risk-task-" + suite.sourceRuntime,
        reviewerRunId: "risk-run-" + suite.sourceRuntime,
        reviewerInvocationId: "risk-invocation-" + suite.sourceRuntime,
        reviewerOutputHash: REVIEWER_OUTPUT_HASH,
        targetTaskId: benchmarkTaskId,
        targetRunId: benchmarkRunId,
        targetArtifactHash: artifactHash,
        checksPassed: 12,
        checksTotal: 12,
        reviewedAt: REVIEWED_AT,
      },
    },
  };
}


test("Entity Core browser WebLLM receipts require manifest-qualified model weight identity", async () => {
  const fixture = await buildValidReceipt(ENTITY_QUANT);
  const modelId = "SmolLM2-360M-Instruct-q4f32_1-MLC";
  const files = getBrowserModelIntegrityFiles(modelId).map((file) => ({
    ...file,
    actualGitBlobSha1: file.algorithm === "git-sha1" ? file.expected : null,
    actualSha256: file.algorithm === "sha256" ? file.expected : null,
  }));
  const attestation = await createBrowserModelLoaderAttestation(
    modelId,
    files,
    "2026-12-10T00:00:00.000Z",
  );

  fixture.receipt.artifact.modelName = modelId;
  fixture.receipt.artifact.modelDigest = attestation.modelDigest;
  fixture.receipt.artifact.providerId = "browser-webgpu";
  fixture.receipt.artifact.providerKind = "browser_webllm";
  fixture.receipt.artifact.modelAttestation = attestation;
  fixture.receipt.riskReview.targetArtifactHash = await hashTaskBenchmarkArtifact(fixture.receipt.artifact);
  const profile = {
    ...fixture.profile,
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelName: modelId,
    modelDigest: attestation.modelDigest,
  };

  assert.equal(attestation.weightsContentVerified, false);
  assert.equal(attestation.benchmarkEligible, false);
  const result = await reviewTaskBenchmarkReceipt(fixture.receipt, profile, { now: NOW });
  assert.equal(result.qualified, false);
  assert.equal(result.checks.entityCoreBrowserModelQualificationValid, false);
});

test("the receipt registry exposes only exact BCL-owned standard benchmark profiles", () => {
  assert.equal(TASK_BENCHMARK_SUITE_PROFILES.length, 4);
  assert.equal(new Set(TASK_BENCHMARK_SUITE_PROFILES.map(item => item.suiteId)).size, 4);
  assert.deepEqual(
    TASK_BENCHMARK_SUITE_PROFILES.map(item => item.sourceRuntime).sort(),
    ["browser-agent-os", "entity-core", "node-agent-os", "node-agent-os"],
  );
  assert.ok(TASK_BENCHMARK_SUITE_PROFILES.every(item => item.complexity === "standard"));
});

test("a valid synthetic suite artifact plus its exact same-runtime Risk receipt qualifies for later policy evaluation", async () => {
  for (const suite of [
    DATA_SCOUT_STANDARD_FINANCE_RESEARCH_SUITE,
    NODE_QUANT,
    BROWSER_QUANT,
    ENTITY_QUANT,
  ]) {
    const fixture = await buildValidReceipt(suite);
    const result = await reviewTaskBenchmarkReceipt(fixture.receipt, fixture.profile, { now: NOW });
    assert.equal(result.qualified, true, suite.suiteId);
    assert.equal(result.status, "qualified");
    assert.equal(result.checksPassed, result.checksTotal);
    assert.equal(result.autoAssignmentPerformed, undefined);
  }
});

test("the contract refuses cross-runtime, cross-role, cross-profile and cross-provider receipt reuse", async () => {
  const fixture = await buildValidReceipt(NODE_QUANT);
  const mismatches = [
    { sourceRuntime: "browser-agent-os", providerId: "browser-webgpu", providerKind: "browser_webllm" },
    { agentId: "data-scout" },
    { workUnitType: "finance_research" },
    { taskType: "finance_research", capabilityId: null },
    { taskProfileId: "agent-task:wrong-task" },
    { capabilityId: "finance.deterministic-analysis" },
    { complexity: "routine" },
    { providerId: "node-agent-os.other-provider" },
    { modelName: "another-model" },
    { modelDigest: "sha256:" + "c".repeat(64) },
  ];
  for (const override of mismatches) {
    const result = await reviewTaskBenchmarkReceipt(
      fixture.receipt,
      { ...fixture.profile, ...override },
      { now: NOW },
    );
    assert.equal(result.qualified, false, JSON.stringify(override));
  }
});

test("Risk verification must target the exact benchmark task, run and content hash", async () => {
  const fixture = await buildValidReceipt(BROWSER_QUANT);
  for (const patch of [
    { targetTaskId: "another-task" },
    { targetRunId: "another-run" },
    { targetArtifactHash: "sha256:" + "c".repeat(64) },
    { reviewerAgentId: "commander" },
    { sourceRuntime: "node-agent-os" },
    { reviewScope: "ordinary_task_output" },
    { status: "failed", passed: false },
    { checksPassed: 11 },
  ]) {
    const receipt = {
      ...fixture.receipt,
      riskReview: { ...fixture.receipt.riskReview, ...patch },
    };
    const result = await reviewTaskBenchmarkReceipt(receipt, fixture.profile, { now: NOW });
    assert.equal(result.qualified, false, JSON.stringify(patch));
  }
});

test("the artifact is replayed and hashed before the Risk receipt can qualify it", async () => {
  const fixture = await buildValidReceipt(ENTITY_QUANT);
  fixture.receipt.artifact.caseResults[3].output.rewardToRiskRatio = 2;
  const result = await reviewTaskBenchmarkReceipt(fixture.receipt, fixture.profile, { now: NOW });
  assert.equal(result.qualified, false);
  assert.equal(result.checks.artifactIntegrityReplayed, false);
  assert.equal(result.checks.artifactHashMatchesRiskReceipt, false);
});

test("stale, future-dated and out-of-order benchmark receipts fail closed", async () => {
  const stale = await buildValidReceipt(NODE_QUANT);
  stale.receipt.recordedAt = "2026-10-01T00:00:00.000Z";
  stale.receipt.riskReview.reviewedAt = "2026-10-01T00:02:00.000Z";
  assert.equal((await reviewTaskBenchmarkReceipt(stale.receipt, stale.profile, { now: NOW })).qualified, false);

  const future = await buildValidReceipt(NODE_QUANT);
  future.receipt.recordedAt = "2026-12-12T00:00:00.000Z";
  assert.equal((await reviewTaskBenchmarkReceipt(future.receipt, future.profile, { now: NOW })).qualified, false);

  const outOfOrder = await buildValidReceipt(NODE_QUANT);
  outOfOrder.receipt.riskReview.reviewedAt = "2026-12-10T09:00:00.000Z";
  assert.equal((await reviewTaskBenchmarkReceipt(outOfOrder.receipt, outOfOrder.profile, { now: NOW })).qualified, false);
});

test("an unsupported or unclassified suite cannot be unlocked by a forged receipt", async () => {
  const fixture = await buildValidReceipt(NODE_QUANT);
  fixture.receipt.suiteId = "unknown.runtime.quant.standard";
  const result = await reviewTaskBenchmarkReceipt(fixture.receipt, fixture.profile, { now: NOW });
  assert.equal(result.qualified, false);
  assert.equal(result.checks.suiteIsRegistered, false);
});
