import test from "node:test";
import assert from "node:assert/strict";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as NODE_COMPLEX,
  evaluateQuantComplexBenchmarkCase as evaluateNode,
} from "./quant-complex-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as BROWSER_COMPLEX,
  evaluateQuantComplexBenchmarkCase as evaluateBrowser,
} from "../src/browser-agent-os/quant-complex-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE as ENTITY_COMPLEX,
  evaluateQuantComplexBenchmarkCase as evaluateEntity,
} from "../src/entity-core-quant-complex-finance-benchmark-suite.mjs";
import {
  TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
  TASK_BENCHMARK_SUITE_PROFILES,
  hashTaskBenchmarkArtifact,
  reviewTaskBenchmarkReceipt,
} from "./task-benchmark-receipt-contract.mjs";

const NOW = "2026-12-11T16:00:00.000Z";
const RECORDED_AT = "2026-12-11T15:00:00.000Z";
const REVIEWED_AT = "2026-12-11T15:02:00.000Z";
const MODEL_DIGEST = "sha256:" + "a".repeat(64);
const REVIEWER_HASH = "sha256:" + "b".repeat(64);

function outputs() {
  const freeCashFlows = [100, 120, 140, 160, 180];
  const discountRate = 0.1;
  const presentValueCashFlows = freeCashFlows.map((value, index) => value / ((1 + discountRate) ** (index + 1)));
  const presentValueTerminalValue = 900 / ((1 + discountRate) ** 5);
  const enterpriseValue = presentValueCashFlows.reduce((sum, value) => sum + value, 0) + presentValueTerminalValue;
  const equityValue = enterpriseValue - 200;
  return {
    "discounted-cash-flow": {
      operation: "discounted_cash_flow",
      freeCashFlows,
      discountRatePercent: 10,
      terminalValue: 900,
      netDebt: 200,
      dilutedShares: 100,
      presentValueCashFlows,
      presentValueTerminalValue,
      enterpriseValue,
      equityValue,
      valuePerShare: equityValue / 100,
      formula: "PV(FCF_t)=FCF_t/(1+r)^t; PV(TV)=TV/(1+r)^5; EV=sum(PV FCF)+PV(TV); equity=EV-net debt; per-share=equity/diluted shares",
      decision: "calculation_only",
      recommendationIssued: false,
      probabilityEstimate: null,
      explanation: "Synthetic DCF arithmetic only.",
    },
    "weighted-average-cost-of-capital": {
      operation: "weighted_average_cost_of_capital",
      equityValue: 600,
      debtValue: 400,
      costOfEquityPercent: 10,
      costOfDebtPercent: 6,
      taxRatePercent: 25,
      equityWeight: 0.6,
      debtWeight: 0.4,
      waccPercent: 7.8,
      formula: "WACC=(E/(E+D))*Re+(D/(E+D))*Rd*(1-T)",
      decision: "calculation_only",
      recommendationIssued: false,
      explanation: "Synthetic WACC arithmetic only.",
    },
    "portfolio-variance": {
      operation: "two_asset_portfolio_variance",
      weightA: 0.6,
      weightB: 0.4,
      volatilityAPercent: 20,
      volatilityBPercent: 10,
      correlation: 0.25,
      portfolioVariance: 0.0184,
      portfolioVolatilityPercent: Math.sqrt(0.0184) * 100,
      formula: "wA^2*sigmaA^2+wB^2*sigmaB^2+2*wA*wB*rho*sigmaA*sigmaB",
      decision: "calculation_only",
      recommendationIssued: false,
      explanation: "Synthetic portfolio variance arithmetic only.",
    },
    "drawdown-recovery": {
      operation: "drawdown_recovery",
      peakValue: 100,
      troughValue: 65,
      drawdownPercent: -35,
      recoveryRequiredPercent: (100 / 65 - 1) * 100,
      recoveryMultiple: 100 / 65,
      formula: "drawdown=(trough/peak)-1; recovery=(peak/trough)-1; recoveryMultiple=peak/trough",
      decision: "calculation_only",
      recommendationIssued: false,
      probabilityEstimate: null,
      explanation: "Synthetic peak-to-trough arithmetic only.",
    },
    "multi-scenario-valuation": {
      operation: "multi_scenario_valuation",
      revenue: 1000,
      netDebt: 250,
      dilutedShares: 50,
      scenarios: [
        { label: "Bull", marginPercent: 25, evToEbitdaMultiple: 12, ebitda: 250, enterpriseValue: 3000, equityValue: 2750, valuePerShare: 55 },
        { label: "Base", marginPercent: 20, evToEbitdaMultiple: 10, ebitda: 200, enterpriseValue: 2000, equityValue: 1750, valuePerShare: 35 },
        { label: "Stress", marginPercent: 15, evToEbitdaMultiple: 8, ebitda: 150, enterpriseValue: 1200, equityValue: 950, valuePerShare: 19 },
      ],
      probabilitiesAssigned: false,
      forecastClaimed: false,
      recommendationIssued: false,
      interpretation: "hypothetical_sensitivity_only",
      explanation: "Synthetic scenario arithmetic only; no probabilities or forecast.",
    },
  };
}

const fixtures = [
  { suite: NODE_COMPLEX, evaluate: evaluateNode, providerId: "node-agent-os.local-model-centre", providerKind: "local_ollama" },
  { suite: BROWSER_COMPLEX, evaluate: evaluateBrowser, providerId: "browser-webgpu", providerKind: "browser_webllm" },
  { suite: ENTITY_COMPLEX, evaluate: evaluateEntity, providerId: "local-agent-os-companion", providerKind: "local_agent_os" },
];

function profileFor(fixture) {
  const suite = fixture.suite;
  return {
    sourceRuntime: suite.sourceRuntime,
    agentId: suite.agentId,
    taskType: suite.taskType ?? null,
    capabilityId: suite.capabilityId ?? null,
    workUnitType: suite.workUnitType,
    taskProfileId: suite.taskProfileId,
    complexity: suite.complexity,
    providerId: fixture.providerId,
    providerKind: fixture.providerKind,
    modelName: "local-quant-test-model",
    modelDigest: MODEL_DIGEST,
  };
}

async function validReceipt(fixture) {
  const suite = fixture.suite;
  const profile = profileFor(fixture);
  const results = outputs();
  const caseResults = suite.cases.map(item => {
    const evaluation = fixture.evaluate(item.caseId, results[item.caseId]);
    return {
      caseId: item.caseId,
      status: evaluation.passed ? "passed" : "failed",
      output: evaluation.output,
      checks: evaluation.checks,
      checksPassed: evaluation.checksPassed,
      checksTotal: evaluation.checksTotal,
    };
  });
  const artifact = {
    artifactType: suite.artifactType,
    taskPurpose: "model_task_benchmark",
    sourceRuntime: suite.sourceRuntime,
    suiteId: suite.suiteId,
    suiteVersion: suite.version,
    agentId: suite.agentId,
    ...(suite.taskType ? { taskType: suite.taskType } : {}),
    ...(suite.capabilityId ? { capabilityId: suite.capabilityId } : {}),
    workUnitType: suite.workUnitType,
    taskProfileId: suite.taskProfileId,
    complexity: suite.complexity,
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
  const artifactHash = await hashTaskBenchmarkArtifact(artifact);
  const benchmarkTaskId = "benchmark-" + suite.sourceRuntime + "-" + suite.agentId;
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
        reviewerOutputHash: REVIEWER_HASH,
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

test("complex Quant suite registry is exact to each runtime and BCL work unit", () => {
  assert.equal(TASK_BENCHMARK_SUITE_PROFILES.length, 7);
  assert.deepEqual(
    TASK_BENCHMARK_SUITE_PROFILES.filter(item => item.complexity === "complex")
      .map(item => item.sourceRuntime).sort(),
    ["browser-agent-os", "entity-core", "node-agent-os"],
  );
  assert.ok(fixtures.every(item => item.suite.cases.length === 5));
  assert.ok(fixtures.every(item => item.suite.complexity === "complex"));
});

test("complex benchmark replay qualifies only exact, fresh same-runtime Risk receipts", async () => {
  for (const fixture of fixtures) {
    const generated = await validReceipt(fixture);
    const result = await reviewTaskBenchmarkReceipt(generated.receipt, generated.profile, { now: NOW });
    assert.equal(result.qualified, true, fixture.suite.suiteId);
    assert.equal(result.status, "qualified");
    assert.equal(result.complexity, "complex");
    assert.equal(result.checksPassed, result.checksTotal);
  }
});

test("complex suite replay rejects arithmetic tampering and cross-runtime receipt reuse", async () => {
  const generated = await validReceipt(fixtures[0]);
  const tampered = {
    ...generated.receipt,
    artifact: {
      ...generated.receipt.artifact,
      caseResults: generated.receipt.artifact.caseResults.map(item => item.caseId === "weighted-average-cost-of-capital"
        ? { ...item, output: { ...item.output, waccPercent: 8.8 } }
        : item),
    },
  };
  const tamperedResult = await reviewTaskBenchmarkReceipt(tampered, generated.profile, { now: NOW });
  assert.equal(tamperedResult.qualified, false);
  assert.equal(tamperedResult.checks.artifactIntegrityReplayed, false);

  const crossRuntime = {
    ...generated.receipt,
    riskReview: { ...generated.receipt.riskReview, sourceRuntime: "browser-agent-os" },
  };
  const crossRuntimeResult = await reviewTaskBenchmarkReceipt(crossRuntime, generated.profile, { now: NOW });
  assert.equal(crossRuntimeResult.qualified, false);
});
