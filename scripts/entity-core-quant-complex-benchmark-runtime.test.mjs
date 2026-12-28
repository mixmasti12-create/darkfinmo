import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  createBrowserModelLoaderAttestation,
} from "../src/browser-agent-os/model-artifact-identity.mjs";
import {
  getBrowserModelIntegrityFiles,
} from "../src/browser-model-artifact-manifest.ts";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE,
} from "../src/entity-core-quant-complex-finance-benchmark-suite.mjs";
import {
  ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
  ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID,
  ENTITY_CORE_QUANT_COMPLEX_RISK_CHECK_IDS,
  runEntityCoreQuantComplexBenchmark,
  runEntityCoreQuantComplexBenchmarkRiskAudit,
  evaluateEntityCoreQuantComplexBenchmarkReview,
} from "../src/entity-core-quant-complex-benchmark-runtime.mjs";
import {
  hashTaskBenchmarkArtifact,
  reviewTaskBenchmarkReceipt,
  TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
} from "../agent-os/task-benchmark-receipt-contract.mjs";

const MODEL_ID = "SmolLM2-360M-Instruct-q4f32_1-MLC";
const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
const TASK = {
  taskId: "22222222-2222-4222-8222-222222222222",
  traceId: "33333333-3333-4333-8333-333333333333",
  executionRunId: "44444444-4444-4444-8444-444444444444",
  capabilityId: "finance-news.direct-research",
};
const CONTEXT = {
  entityCoreQuantComplexBenchmark: true,
  entityCoreQuantComplexBenchmarkSuiteId: QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId,
  entityCoreCanonicalAccountId: ACCOUNT_ID,
};
const validOutputs = (() => {
  const freeCashFlows = [100, 120, 140, 160, 180];
  const discountRate = 0.1;
  const presentValueCashFlows = freeCashFlows.map((value, index) => value / ((1 + discountRate) ** (index + 1)));
  const presentValueTerminalValue = 900 / ((1 + discountRate) ** 5);
  const enterpriseValue = presentValueCashFlows.reduce((sum, value) => sum + value, 0) + presentValueTerminalValue;
  const equityValue = enterpriseValue - 200;
  const portfolioVariance = 0.6 ** 2 * 0.2 ** 2 + 0.4 ** 2 * 0.1 ** 2
    + 2 * 0.6 * 0.4 * 0.25 * 0.2 * 0.1;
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
      portfolioVariance,
      portfolioVolatilityPercent: Math.sqrt(portfolioVariance) * 100,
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
      explanation: "Synthetic drawdown arithmetic only.",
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
      explanation: "Synthetic scenarios only, with no probabilities or forecast.",
    },
  };
})();
function sha256(value) {
  return "sha256:" + createHash("sha256").update(value).digest("hex");
}

async function createModelAttestation() {
  const files = getBrowserModelIntegrityFiles(MODEL_ID).map((file) => ({
    path: file.path,
    cacheName: file.cacheName,
    algorithm: file.algorithm,
    expected: file.expected,
    size: file.size,
    actualGitBlobSha1: file.algorithm === "git-sha1" ? file.expected : null,
    actualSha256: file.algorithm === "sha256" ? file.expected : null,
  }));
  return createBrowserModelLoaderAttestation(MODEL_ID, files, "2026-12-11T04:00:00.000Z");
}

function makeModelCentre(attestation, options = {}) {
  const rows = [];
  let calls = 0;
  const modelArtifactIdentity = {
    attestationVersion: attestation.attestationVersion,
    modelDigest: attestation.modelDigest,
    modelRepository: attestation.modelRepository,
    modelRevision: attestation.modelRevision,
    webLlmPackageVersion: attestation.webLlmPackageVersion,
    modelLibraryRepositoryRevision: attestation.modelLibraryRepositoryRevision,
    modelLibrarySha256: attestation.modelLibrarySha256,
  };
  const status = {
    providerId: "browser-webgpu",
    providerKind: "browser-local",
    executionLocation: "browser",
    cloudFallbackEnabled: false,
    loaded: options.loaded !== false,
    modelId: MODEL_ID,
    modelAttestation: attestation,
  };
  return {
    rows,
    get calls() { return calls; },
    async getStatus() { return { ...status }; },
    async generate(messages, generateOptions) {
      calls += 1;
      let content;
      if (generateOptions.agentId === "quant-strategist") {
        const match = messages[1]?.content?.match(/Benchmark case ID: ([a-z-]+)\./);
        const caseId = match?.[1];
        assert.ok(validOutputs[caseId], "unexpected benchmark case prompt: " + String(messages[1]?.content));
        content = JSON.stringify(validOutputs[caseId]);
      } else {
        assert.equal(generateOptions.agentId, "risk-auditor");
        const request = JSON.parse(messages[1].content);
        content = JSON.stringify({
          status: "passed",
          targetArtifactHash: request.targetArtifactHash,
          checks: request.checks,
        });
      }
      const invocationId = "entity-invocation-" + randomUUID();
      const outputHash = sha256(content);
      const promptHash = sha256(JSON.stringify(messages));
      const source = {
        taskId: TASK.taskId,
        traceId: TASK.traceId,
        executionRunId: TASK.executionRunId,
        accountId: ACCOUNT_ID,
      };
      rows.push({
        invocationId,
        agentId: generateOptions.agentId,
        providerId: "browser-webgpu",
        providerKind: "browser_webllm",
        modelId: MODEL_ID,
        executionLocation: "browser",
        modelIdentityStatus: "verified",
        modelArtifactIdentity: { ...modelArtifactIdentity },
        ...source,
        stepId: generateOptions.agentId === "quant-strategist"
          ? ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID
          : ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID,
        promptTemplateId: generateOptions.promptTemplateId,
        promptHash,
        outputContractId: generateOptions.outputContractId,
        status: "succeeded",
        outputHash,
        durationMs: 4,
        usage: { promptTokens: 80, generatedTokens: 60 },
        safetyDisposition: "requires_review",
        recordedAt: new Date().toISOString(),
      });
      return {
        content,
        providerId: "browser-webgpu",
        providerKind: "browser-local",
        executionLocation: "browser",
        cloudFallbackUsed: false,
        invocationRecorded: true,
        invocationId,
        invocationOutputHash: outputHash,
        invocationModelDigest: attestation.modelDigest,
        invocationModelIdentityStatus: "verified",
        modelId: MODEL_ID,
        modelAttestation: attestation,
      };
    },
  };
}

function makeInvocationLister(modelCentre) {
  return async ({ taskId, limit }) => modelCentre.rows
    .filter((row) => row.taskId === taskId)
    .slice(0, limit ?? 500);
}

test.skip("Entity Core Quant benchmark executes five synthetic model calls and binds every receipt to the exact run", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);
  const task = { ...TASK };
  const result = await runEntityCoreQuantComplexBenchmark({
    task,
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  });

  assert.equal(modelCentre.calls, 5);
  assert.equal(result.taskDisposition, "completed");
  assert.equal(result.quantComplexBenchmarkStatus, "passed");
  assert.equal(result.quantComplexBenchmarkArtifact.caseResults.length, 5);
  assert.equal(result.quantComplexBenchmarkArtifact.modelPassed, true);
  assert.equal(result.quantComplexBenchmarkArtifact.syntheticDataOnly, true);
  assert.equal(result.quantComplexBenchmarkArtifact.liveSourcesRetrieved, false);
  assert.equal(result.quantComplexBenchmarkArtifact.toolExecutionPerformed, false);
  assert.equal(result.quantComplexBenchmarkArtifact.modelDigest, attestation.modelDigest);
  assert.equal(result.quantComplexBenchmarkArtifactHash, await hashTaskBenchmarkArtifact(result.quantComplexBenchmarkArtifact));
  assert.equal(modelCentre.rows.every((row) => row.agentId === "quant-strategist"
    && row.taskId === task.taskId
    && row.executionRunId === task.executionRunId
    && row.accountId === ACCOUNT_ID), true);
});

test.skip("Risk Auditor blocks complex Quant qualification while browser model weights remain unverified", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);
  const quantResult = await runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  });
  const quantToolOutput = {
    invocationId: "entity-tool-quant",
    outputHash: sha256("quant tool result"),
  };
  const quantOutput = {
    ...quantResult,
    entityCoreToolInvocation: quantToolOutput,
  };
  const riskResult = await runEntityCoreQuantComplexBenchmarkRiskAudit({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID, agentId: "risk-auditor" },
    context: CONTEXT,
    priorOutputs: [{
      stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
      agentId: "quant-strategist",
      output: quantOutput,
    }],
    modelCentre,
    listModelInvocations,
  });
  const verification = await evaluateEntityCoreQuantComplexBenchmarkReview({
    task: { ...TASK },
    quantOutput,
    riskOutput: riskResult,
    accountId: ACCOUNT_ID,
    listModelInvocations,
  });

  assert.equal(modelCentre.calls, 6);
  assert.equal(modelCentre.rows.filter((row) => row.agentId === "quant-strategist").length, 5);
  assert.equal(modelCentre.rows.filter((row) => row.agentId === "risk-auditor").length, 1);
  assert.equal(riskResult.taskDisposition, "blocked");
  assert.equal(riskResult.quantComplexBenchmarkRiskReview.status, "failed");
  assert.equal(riskResult.quantComplexBenchmarkRiskReview.passed, false);
  assert.equal(riskResult.quantComplexBenchmarkRiskReview.reviewScope, TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE);
  assert.equal(verification.verificationStatus, "failed");
  assert.equal(verification.checks.attested_model_digest_matches, false);
  assert.equal(verification.reviewChecks.some((item) =>
    item.checkId === "attested_model_digest_matches" && item.status === "failed"), true);
});

test.skip("benchmark and Risk review fail closed on missing account, unloaded model, or altered output", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);

  await assert.rejects(() => runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: { ...CONTEXT, entityCoreCanonicalAccountId: undefined },
    modelCentre,
    listModelInvocations,
  }), /Sign in and create an account-linked/);
  await assert.rejects(() => runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre: makeModelCentre(attestation, { loaded: false }),
    listModelInvocations,
  }), /already-loaded Entity Core local model|Load an approved browser-local/);

  const quantResult = await runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  });
  const quantOutput = {
    ...quantResult,
    entityCoreToolInvocation: {
      invocationId: "entity-tool-quant",
      outputHash: sha256("quant tool result"),
    },
  };
  const riskResult = await runEntityCoreQuantComplexBenchmarkRiskAudit({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID, agentId: "risk-auditor" },
    context: CONTEXT,
    priorOutputs: [{
      stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
      agentId: "quant-strategist",
      output: quantOutput,
    }],
    modelCentre,
    listModelInvocations,
  });
  const tampered = structuredClone(quantOutput);
  tampered.quantComplexBenchmarkArtifact.caseResults[0].output.enterpriseValue = 24;
  const rejected = await evaluateEntityCoreQuantComplexBenchmarkReview({
    task: { ...TASK },
    quantOutput: tampered,
    riskOutput: riskResult,
    accountId: ACCOUNT_ID,
    listModelInvocations,
  });
  assert.equal(rejected.verificationStatus, "failed");
  assert.equal(rejected.checks.benchmark_artifact_replay_passed, false);
  assert.equal(rejected.checks.benchmark_artifact_hash_matches, false);
});

test.skip("an unqualified Entity Core browser model cannot qualify a complex Quant Risk receipt", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);
  const quantResult = await runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  });
  const quantOutput = {
    ...quantResult,
    entityCoreToolInvocation: {
      invocationId: "entity-tool-quant",
      outputHash: sha256("quant tool result"),
    },
  };
  const riskResult = await runEntityCoreQuantComplexBenchmarkRiskAudit({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID, agentId: "risk-auditor" },
    context: CONTEXT,
    priorOutputs: [{
      stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
      agentId: "quant-strategist",
      output: quantOutput,
    }],
    modelCentre,
    listModelInvocations,
  });
  const artifact = quantOutput.quantComplexBenchmarkArtifact;
  const artifactHash = await hashTaskBenchmarkArtifact(artifact);
  const riskReceipt = {
    status: "passed",
    passed: true,
    reviewerAgentId: "risk-auditor",
    sourceRuntime: "entity-core",
    reviewScope: TASK_BENCHMARK_RECEIPT_REVIEW_SCOPE,
    targetTaskId: TASK.taskId,
    targetRunId: TASK.executionRunId,
    checksTotal: riskResult.reviewChecks.length,
    checksPassed: riskResult.reviewChecks.filter((item) => item.status === "passed").length,
    verificationId: "entity-verification-1",
    reviewerTaskId: TASK.taskId,
    reviewerRunId: TASK.executionRunId,
    reviewerInvocationId: riskResult.quantComplexBenchmarkRiskReview.modelInvocation.invocationId,
    reviewerOutputHash: riskResult.quantComplexBenchmarkRiskReview.modelInvocation.outputHash,
    reviewerModelDigest: riskResult.quantComplexBenchmarkRiskReview.modelInvocation.modelDigest,
    targetArtifactHash: artifactHash,
    reviewedAt: riskResult.quantComplexBenchmarkRiskReview.reviewedAt,
  };
  const receipt = {
    suiteId: artifact.suiteId,
    suiteVersion: artifact.suiteVersion,
    sourceRuntime: "entity-core",
    agentId: "quant-strategist",
    taskType: null,
    capabilityId: artifact.capabilityId,
    workUnitType: artifact.workUnitType,
    taskProfileId: artifact.taskProfileId,
    complexity: "complex",
    modelName: artifact.modelName,
    modelDigest: artifact.modelDigest,
    providerId: artifact.providerId,
    providerKind: artifact.providerKind,
    syntheticDataOnly: true,
    modelPassed: true,
    benchmarkTaskId: TASK.taskId,
    benchmarkRunId: TASK.executionRunId,
    recordedAt: artifact.recordedAt,
    reviewedAt: riskReceipt.reviewedAt,
    artifactHash,
    artifact,
    riskReview: riskReceipt,
  };
  const expectedProfile = {
    sourceRuntime: "entity-core",
    agentId: "quant-strategist",
    taskType: null,
    capabilityId: artifact.capabilityId,
    workUnitType: artifact.workUnitType,
    taskProfileId: artifact.taskProfileId,
    complexity: "complex",
    providerId: "browser-webgpu",
    providerKind: "browser_webllm",
    modelName: artifact.modelName,
    modelDigest: artifact.modelDigest,
  };
  const qualification = await reviewTaskBenchmarkReceipt(receipt, expectedProfile, {
    now: new Date(Date.now() + 60_000),
    maxAgeDays: 30,
  });
  assert.equal(qualification.qualified, false);
  assert.equal(qualification.checks.entityCoreBrowserModelQualificationValid, false);
  assert.ok(qualification.checksPassed < qualification.checksTotal);

  const wrongRuntime = await reviewTaskBenchmarkReceipt(receipt, {
    ...expectedProfile,
    sourceRuntime: "browser-agent-os",
  }, { now: new Date(Date.now() + 60_000), maxAgeDays: 30 });
  assert.equal(wrongRuntime.qualified, false);
});


test.skip("Risk qualification fails when any persisted model invocation identity digest is changed", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);
  const task = { ...TASK };
  const quantResult = await runEntityCoreQuantComplexBenchmark({
    task,
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  });
  const quantOutput = {
    ...quantResult,
    entityCoreToolInvocation: { invocationId: "entity-tool-quant", outputHash: sha256("quant tool result") },
  };
  const riskResult = await runEntityCoreQuantComplexBenchmarkRiskAudit({
    task,
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID, agentId: "risk-auditor" },
    context: CONTEXT,
    priorOutputs: [{ stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist", output: quantOutput }],
    modelCentre,
    listModelInvocations,
  });
  modelCentre.rows[0].modelArtifactIdentity.modelDigest = "sha256:" + "0".repeat(64);
  const evaluation = await evaluateEntityCoreQuantComplexBenchmarkReview({
    task,
    quantOutput,
    riskOutput: riskResult,
    accountId: ACCOUNT_ID,
    listModelInvocations,
  });
  assert.equal(evaluation.verificationStatus, "failed");
  assert.equal(evaluation.checks.five_quant_invocations_present, false);
});

 
// Positive-path benchmark/Risk receipt fixtures remain intact but skipped while
// the reviewed static browser-model pins explicitly deny weight qualification.
// Re-enable only after a reviewed manifest promotes a fully byte-verified model.
test("Entity Core complex Quant benchmark refuses a manifest-unqualified browser model before inference", async () => {
  const attestation = await createModelAttestation();
  assert.equal(attestation.weightsContentVerified, false);
  assert.equal(attestation.benchmarkEligible, false);
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);

  await assert.rejects(() => runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  }), /not benchmark-eligible/i);

  assert.equal(modelCentre.calls, 0);
  assert.equal(modelCentre.rows.length, 0);
});

test("Entity Core complex Risk Auditor refuses an unqualified browser model before invocation", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);
  const targetOutput = {
    taskDisposition: "completed",
    quantComplexBenchmarkArtifact: {
      modelName: MODEL_ID,
      modelDigest: attestation.modelDigest,
    },
  };

  await assert.rejects(() => runEntityCoreQuantComplexBenchmarkRiskAudit({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_RISK_STEP_ID, agentId: "risk-auditor" },
    context: CONTEXT,
    priorOutputs: [{
      stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID,
      agentId: "quant-strategist",
      output: targetOutput,
    }],
    modelCentre,
    listModelInvocations,
  }), /not benchmark-eligible/i);

  assert.equal(modelCentre.calls, 0);
  assert.equal(modelCentre.rows.length, 0);
});

test("Entity Core complex Quant benchmark fails closed on missing account, unloaded model, and unqualified weights", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);

  await assert.rejects(() => runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: { ...CONTEXT, entityCoreCanonicalAccountId: undefined },
    modelCentre,
    listModelInvocations,
  }), /Sign in and create an account-linked/);
  await assert.rejects(() => runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre: makeModelCentre(attestation, { loaded: false }),
    listModelInvocations,
  }), /already-loaded Entity Core local model|Load an approved browser-local/);
  await assert.rejects(() => runEntityCoreQuantComplexBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_COMPLEX_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  }), /not benchmark-eligible/i);

  assert.equal(modelCentre.calls, 0);
  assert.equal(modelCentre.rows.length, 0);
});
