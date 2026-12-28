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
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE,
} from "../src/entity-core-quant-standard-finance-benchmark-suite.mjs";
import {
  ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
  ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID,
  ENTITY_CORE_QUANT_STANDARD_RISK_CHECK_IDS,
  runEntityCoreQuantStandardBenchmark,
  runEntityCoreQuantStandardBenchmarkRiskAudit,
  evaluateEntityCoreQuantStandardBenchmarkReview,
} from "../src/entity-core-quant-standard-benchmark-runtime.mjs";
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
  entityCoreQuantStandardBenchmark: true,
  entityCoreQuantStandardBenchmarkSuiteId: QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId,
  entityCoreCanonicalAccountId: ACCOUNT_ID,
};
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
    monthlyPayment: 1968.373247410026, totalPayments: 472409.5793784062,
    totalInterest: 222409.57937840623, formula: "P * r / (1 - (1 + r)^(-n))",
    decision: "calculation_only", explanation: "The totals follow the supplied principal, rate and term.",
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
          ? ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID
          : ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID,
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


test("Entity Core standard Quant benchmark refuses a manifest-unqualified browser model before inference", async () => {
  const attestation = await createModelAttestation();
  assert.equal(attestation.weightsContentVerified, false);
  assert.equal(attestation.benchmarkEligible, false);
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);

  await assert.rejects(() => runEntityCoreQuantStandardBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  }), /not benchmark-eligible/i);

  assert.equal(modelCentre.calls, 0);
  assert.equal(modelCentre.rows.length, 0);
});

test("Entity Core standard Risk Auditor refuses an unqualified browser model before invocation", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);
  const targetOutput = {
    taskDisposition: "completed",
    quantStandardBenchmarkArtifact: {
      modelName: MODEL_ID,
      modelDigest: attestation.modelDigest,
    },
  };

  await assert.rejects(() => runEntityCoreQuantStandardBenchmarkRiskAudit({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_STANDARD_RISK_STEP_ID, agentId: "risk-auditor" },
    context: CONTEXT,
    priorOutputs: [{
      stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID,
      agentId: "quant-strategist",
      output: targetOutput,
    }],
    modelCentre,
    listModelInvocations,
  }), /not benchmark-eligible/i);

  assert.equal(modelCentre.calls, 0);
  assert.equal(modelCentre.rows.length, 0);
});

test("Entity Core standard Quant benchmark fails closed on missing account, unloaded model, and unqualified weights", async () => {
  const attestation = await createModelAttestation();
  const modelCentre = makeModelCentre(attestation);
  const listModelInvocations = makeInvocationLister(modelCentre);

  await assert.rejects(() => runEntityCoreQuantStandardBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: { ...CONTEXT, entityCoreCanonicalAccountId: undefined },
    modelCentre,
    listModelInvocations,
  }), /Sign in and create an account-linked/);
  await assert.rejects(() => runEntityCoreQuantStandardBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre: makeModelCentre(attestation, { loaded: false }),
    listModelInvocations,
  }), /already-loaded Entity Core local model|Load an approved browser-local/);
  await assert.rejects(() => runEntityCoreQuantStandardBenchmark({
    task: { ...TASK },
    step: { stepId: ENTITY_CORE_QUANT_STANDARD_BENCHMARK_STEP_ID, agentId: "quant-strategist" },
    context: CONTEXT,
    modelCentre,
    listModelInvocations,
  }), /not benchmark-eligible/i);

  assert.equal(modelCentre.calls, 0);
  assert.equal(modelCentre.rows.length, 0);
});
