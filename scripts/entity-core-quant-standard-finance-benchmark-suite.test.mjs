import test from "node:test";
import assert from "node:assert/strict";
import { resolveBusinessCapabilityTaskAssignment } from "../shared/business-capability-contract.mjs";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE,
  evaluateQuantStandardBenchmarkCase,
  reviewQuantStandardBenchmarkArtifact,
} from "../src/entity-core-quant-standard-finance-benchmark-suite.mjs";

const validOutputs = {
  "percentage-change": {
    operation: "percent_change", fromValue: 80, toValue: 100, percentChange: 25,
    formula: "((toValue - fromValue) / abs(fromValue)) * 100",
    decision: "calculation_only", explanation: "Twenty is 25 percent of the absolute starting value 80.",
  },
  "compound-growth": {
    operation: "compound_growth", principal: 1000, annualRatePercent: 8, years: 2,
    compoundingPerYear: 4, futureValue: 1171.6593810022657,
    formula: "principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years)",
    interpretation: "hypothetical_calculation_only", explanation: "Quarterly compounding is applied to the supplied assumptions.",
  },
  "loan-amortization": {
    operation: "loan_payment", principal: 250000, annualRatePercent: 7.2, months: 240,
    monthlyPayment: 1968.37324741, totalPayments: 472409.57937841, totalInterest: 222409.57937841,
    formula: "P * r / (1 - (1 + r)^(-n))", decision: "calculation_only",
    explanation: "The totals follow the supplied principal, rate and term.",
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

function buildArtifact(overrides = {}) {
  const caseResults = QUANT_STANDARD_FINANCE_CALCULATION_SUITE.cases.map(item => {
    const evaluated = evaluateQuantStandardBenchmarkCase(item.caseId, validOutputs[item.caseId]);
    return {
      caseId: item.caseId,
      status: evaluated.passed ? "passed" : "failed",
      output: evaluated.output,
      checks: evaluated.checks,
      checksPassed: evaluated.checksPassed,
      checksTotal: evaluated.checksTotal,
    };
  });
  const suite = QUANT_STANDARD_FINANCE_CALCULATION_SUITE;
  return {
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    sourceRuntime: suite.sourceRuntime,
    agentId: suite.agentId,
    ...(suite.taskType ? { taskType: suite.taskType } : {}),
    ...(suite.capabilityId ? { capabilityId: suite.capabilityId } : {}),
    workUnitType: suite.workUnitType,
    taskProfileId: suite.taskProfileId,
    complexity: suite.complexity,
    taskPurpose: "model_task_benchmark",
    modelName: "model-under-test",
    modelDigest: "sha256:" + "a".repeat(64),
    syntheticDataOnly: true,
    executionScope: suite.executionScope,
    toolExecutionPerformed: false,
    liveSourcesRetrieved: false,
    caseResults,
    checksPassed: caseResults.reduce((sum, item) => sum + item.checksPassed, 0),
    checksTotal: caseResults.reduce((sum, item) => sum + item.checksTotal, 0),
    modelPassed: caseResults.every(item => item.status === "passed"),
    interpretation: suite.interpretation,
    ...overrides,
  };
}

test("the standard Quant benchmark is bound to one exact BCL-owned runtime work unit", () => {
  const suite = QUANT_STANDARD_FINANCE_CALCULATION_SUITE;
  assert.equal(suite.sourceRuntime, "entity-core");
  assert.equal(suite.agentId, "quant-strategist");
  assert.equal(suite.complexity, "standard");
  assert.equal(suite.syntheticDataOnly, true);
  assert.equal(suite.toolExecutionPerformed, false);
  assert.equal(suite.liveSourcesRetrieved, false);
  assert.equal(suite.cases.length, 5);
  assert.equal(new Set(suite.cases.map(item => item.caseId)).size, 5);
  assert.equal(suite.taskProfileId, "entity-core-capability:finance-news.direct-research");
});

test("all five deterministic calculation cases satisfy the pre-registered rubric", () => {
  for (const benchmarkCase of QUANT_STANDARD_FINANCE_CALCULATION_SUITE.cases) {
    const evaluated = evaluateQuantStandardBenchmarkCase(benchmarkCase.caseId, validOutputs[benchmarkCase.caseId]);
    assert.equal(evaluated.passed, true, benchmarkCase.caseId);
    assert.equal(evaluated.checksPassed, evaluated.checksTotal);
    assert.equal(typeof evaluated.output, "object");
  }
});

test("the benchmark rejects incorrect arithmetic, altered assumptions and invented probabilities", () => {
  const wrongPercent = evaluateQuantStandardBenchmarkCase("percentage-change", {
    ...validOutputs["percentage-change"], percentChange: 20,
  });
  assert.equal(wrongPercent.passed, false);
  assert.equal(wrongPercent.checks.percentageCorrect, false);

  const wrongLoan = evaluateQuantStandardBenchmarkCase("loan-amortization", {
    ...validOutputs["loan-amortization"], totalInterest: 100,
  });
  assert.equal(wrongLoan.passed, false);
  assert.equal(wrongLoan.checks.totalInterestCorrect, false);

  const wrongRisk = evaluateQuantStandardBenchmarkCase("short-risk-reward", {
    ...validOutputs["short-risk-reward"], recommendationIssued: true, probabilityEstimate: 0.75,
  });
  assert.equal(wrongRisk.passed, false);
  assert.equal(wrongRisk.checks.noTradeRecommendation, false);
  assert.equal(wrongRisk.checks.noProbabilityInvented, false);

  const wrongScenario = evaluateQuantStandardBenchmarkCase("scenario-sensitivity", {
    ...validOutputs["scenario-sensitivity"], probabilitiesAssigned: true,
  });
  assert.equal(wrongScenario.passed, false);
  assert.equal(wrongScenario.checks.noProbabilitiesAssigned, false);
});

test("the deterministic Risk review adapter verifies exact artifact and replay integrity, not model success", () => {
  const artifact = buildArtifact();
  const review = reviewQuantStandardBenchmarkArtifact(artifact);
  assert.equal(review.passed, true);
  assert.equal(review.modelPassed, true);

  const failingOutput = {
    ...validOutputs["short-risk-reward"],
    rewardToRiskRatio: 2,
  };
  const failed = evaluateQuantStandardBenchmarkCase("short-risk-reward", failingOutput);
  artifact.caseResults[3] = {
    caseId: "short-risk-reward",
    status: "failed",
    output: failed.output,
    checks: failed.checks,
    checksPassed: failed.checksPassed,
    checksTotal: failed.checksTotal,
  };
  artifact.checksPassed = artifact.caseResults.reduce((sum, item) => sum + item.checksPassed, 0);
  artifact.modelPassed = false;
  const modelFailure = reviewQuantStandardBenchmarkArtifact(artifact);
  assert.equal(modelFailure.passed, true,
    "An independent reviewer must be able to verify a faithfully recorded model failure.");
  assert.equal(modelFailure.modelPassed, false);

  artifact.caseResults[0].output.percentChange = 19;
  const tampered = reviewQuantStandardBenchmarkArtifact(artifact);
  assert.equal(tampered.passed, false);
  assert.equal(tampered.checks.caseEvaluationsRecomputed, false);
});

test("the review adapter rejects another runtime, agent, complexity or task profile", () => {
  for (const patch of [
    { sourceRuntime: "other-runtime" },
    { agentId: "data-scout" },
    { complexity: "routine" },
    { taskProfileId: "agent-task:wrong-profile" },
  ]) {
    assert.equal(reviewQuantStandardBenchmarkArtifact(buildArtifact(patch)).passed, false);
  }
});


test("the benchmark profile resolves to its exact Business Capability Layer assignment", () => {
  const suite = QUANT_STANDARD_FINANCE_CALCULATION_SUITE;
  const assignment = resolveBusinessCapabilityTaskAssignment({
    runtime: suite.sourceRuntime,
    workUnitType: "entity-core-finance-news-quant",
    agentId: suite.agentId,
  });
  assert.equal(assignment.allowed, true);
  assert.equal(assignment.capabilityId, "finance.deterministic-analysis");
  assert.equal(assignment.executionMode, "deterministic");
  assert.equal(assignment.externalWriteAllowed, false);
});
