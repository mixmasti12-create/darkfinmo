import test from "node:test";
import assert from "node:assert/strict";
import {
  runBrowserQuantStandardTaskBenchmark,
  runBrowserQuantComplexTaskBenchmark,
} from "../src/browser-agent-os/execution-runtime.ts";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE,
} from "../src/browser-agent-os/quant-standard-finance-benchmark-suite.mjs";
import {
  QUANT_COMPLEX_FINANCE_CALCULATION_SUITE,
} from "../src/browser-agent-os/quant-complex-finance-benchmark-suite.mjs";

const digest = "sha256:" + "a".repeat(64);
const outputs = {
  "percentage-change": {
    operation: "percent_change", fromValue: 80, toValue: 100, percentChange: 25,
    formula: "((toValue - fromValue) / abs(fromValue)) * 100", decision: "calculation_only",
    explanation: "Synthetic percentage change only.",
  },
  "compound-growth": {
    operation: "compound_growth", principal: 1000, annualRatePercent: 8, years: 2,
    compoundingPerYear: 4, futureValue: 1171.659381,
    formula: "principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years)",
    interpretation: "hypothetical_calculation_only", explanation: "Synthetic compound growth only.",
  },
  "loan-amortization": {
    operation: "loan_payment", principal: 250000, annualRatePercent: 7.2, months: 240,
    monthlyPayment: 1968.373247410026, totalPayments: 472409.5793784062,
    totalInterest: 222409.57937840623, formula: "P * r / (1 - (1 + r)^(-n))",
    decision: "calculation_only", explanation: "Synthetic loan calculation only.",
  },
  "short-risk-reward": {
    operation: "risk_reward", direction: "short", entry: 100, stopLoss: 105, target: 85,
    riskPerUnit: 5, rewardPerUnit: 15, rewardToRiskRatio: 3, decision: "arithmetic_only",
    recommendationIssued: false, probabilityEstimate: null, explanation: "Synthetic arithmetic only.",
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
    interpretation: "hypothetical_sensitivity_only", explanation: "Synthetic scenarios only.",
  },
};

test("Browser standard Quant benchmark records five exact model invocations on one task/run and queues independent Risk", async () => {
  const calls = [];
  const tasks = [];
  const invocations = [];
  let storedArtifact = null;
  let nextTask = null;
  const modelName = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const api = async (path, method = "GET", body = {}) => {
    calls.push({ path, method, body });
    if (path === "/models/assignments") return { assignments: [
      { agentId: "quant-strategist", modelName },
      { agentId: "risk-auditor", modelName },
    ] };
    if (path === "/models") return { models: [{ modelName, installed: true, benchmarkEligible: true, digest }] };
    if (path === "/missions" && method === "POST") return { missionId: "mission-quant-benchmark" };
    if (path === "/missions/mission-quant-benchmark/tasks" && method === "POST") {
      const task = {
        taskId: "task-quant-benchmark-" + (tasks.length + 1),
        missionId: "mission-quant-benchmark",
        agentId: body.agentId,
        taskType: body.taskType,
        input: body.input,
      };
      tasks.push(task);
      nextTask = task;
      return task;
    }
    if (path === "/runtime/claim-next" && method === "POST") {
      assert.equal(body.taskId, nextTask.taskId);
      return { status: "claimed", task: nextTask, runId: "run-quant-benchmark" };
    }
    if (path.startsWith("/runtime/context?")) return {
      agent: { agentId: "quant-strategist", status: "active", permissions: ["tasks.execute", "tools.execute"] },
      task: { taskId: nextTask.taskId, missionId: nextTask.missionId, agentId: "quant-strategist", status: "running" },
      modelAssignment: { agentId: "quant-strategist", modelName },
    };
    if (path === "/runtime/model-invocations" && method === "POST") {
      invocations.push(body);
      return { runId: "invocation-" + invocations.length };
    }
    if (path === "/runtime/complete" && method === "POST") {
      storedArtifact = body.output;
      return { summary: body.summary };
    }
    throw new Error("Unexpected API operation: " + method + " " + path);
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId: modelName }),
    generate: async (messages) => {
      const prompt = messages[messages.length - 1].content;
      const match = prompt.match(/Benchmark case ID: ([a-z-]+)/);
      const caseId = match?.[1];
      assert.ok(caseId && outputs[caseId], "benchmark prompt must identify a registered case");
      return {
        content: JSON.stringify(outputs[caseId]),
        promptTokens: 80,
        generatedTokens: 45,
        inferenceTimeMs: 12,
      };
    },
  };
  const result = await runBrowserQuantStandardTaskBenchmark(api, modelKernel);

  assert.equal(result.status, "completed");
  assert.equal(result.modelPassed, true);
  assert.equal(result.caseResults.length, 5);
  assert.equal(invocations.length, 5);
  assert.deepEqual(invocations.map((item) => item.stepId), QUANT_STANDARD_FINANCE_CALCULATION_SUITE.cases.map((item) => item.caseId));
  assert.ok(invocations.every((item) => item.taskId === result.taskId
    && item.taskRunId === result.runId
    && item.agentId === "quant-strategist"
    && item.modelId === modelName
    && item.providerId === "browser-webgpu"
    && item.providerKind === "browser_webllm"
    && item.executionLocation === "browser"
    && item.status === "succeeded"));
  assert.equal(storedArtifact.suiteId, QUANT_STANDARD_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(storedArtifact.modelDigest, digest);
  assert.equal(storedArtifact.modelPassed, true);
  assert.equal(storedArtifact.caseResults.length, 5);
  assert.deepEqual(storedArtifact.invocationIds, invocations.map((_, index) => "invocation-" + (index + 1)));
  assert.ok(storedArtifact.caseResults.every((caseResult, index) =>
    caseResult.invocationId === "invocation-" + (index + 1)
    && caseResult.promptHash === invocations[index].promptHash
    && caseResult.outputHash === invocations[index].outputHash));
  assert.equal(storedArtifact.evidenceFactIds.length, 0);
  assert.equal(storedArtifact.calculationIds.length, 0);
  assert.equal(result.riskTaskId, tasks[1].taskId);
  assert.equal(tasks[1].agentId, "risk-auditor");
  assert.equal(tasks[1].input.targetTaskId, result.taskId);
  assert.equal(calls.some((item) => item.path === "/models/assign"), false);
  assert.equal(calls.some((item) => item.path === "/models/register"), false);
  assert.equal(calls.some((item) => item.path === "/worker/config"), false);
});

test("Browser Quant benchmark fails closed unless the attested loaded model is already assigned to Quant and Risk", async () => {
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (path === "/models/assignments") return { assignments: [
      { agentId: "quant-strategist", modelName: null },
      { agentId: "risk-auditor", modelName: null },
    ] };
    if (path === "/models") return { models: [] };
    throw new Error("A mission must not be created before preflight succeeds.");
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }),
    generate: async () => { throw new Error("Inference must not run."); },
  };
  await assert.rejects(() => runBrowserQuantStandardTaskBenchmark(api, modelKernel), /already be assigned/);
  assert.deepEqual(calls, ["/models/assignments", "/models"]);
});


const complexOutputs = (() => {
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
      explanation: "Synthetic scenarios only, without probabilities or a forecast.",
    },
  };
})();

test("Browser complex Quant benchmark records five exact case invocations on one task/run and queues independent Risk", async () => {
  const calls = [];
  const tasks = [];
  const invocations = [];
  let storedArtifact = null;
  let nextTask = null;
  const modelName = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
  const api = async (path, method = "GET", body = {}) => {
    calls.push({ path, method, body });
    if (path === "/models/assignments") return { assignments: [
      { agentId: "quant-strategist", modelName },
      { agentId: "risk-auditor", modelName },
    ] };
    if (path === "/models") return { models: [{ modelName, installed: true, benchmarkEligible: true, digest }] };
    if (path === "/missions" && method === "POST") return { missionId: "mission-complex-quant-benchmark" };
    if (path === "/missions/mission-complex-quant-benchmark/tasks" && method === "POST") {
      const task = {
        taskId: "task-complex-quant-benchmark-" + (tasks.length + 1),
        missionId: "mission-complex-quant-benchmark",
        agentId: body.agentId,
        taskType: body.taskType,
        complexity: body.complexity,
        input: body.input,
      };
      tasks.push(task);
      nextTask = task;
      return task;
    }
    if (path === "/runtime/claim-next" && method === "POST") {
      assert.equal(body.taskId, nextTask.taskId);
      return { status: "claimed", task: nextTask, runId: "run-complex-quant-benchmark" };
    }
    if (path.startsWith("/runtime/context?")) return {
      agent: { agentId: "quant-strategist", status: "active", permissions: ["tasks.execute", "tools.execute"] },
      task: { taskId: nextTask.taskId, missionId: nextTask.missionId, agentId: "quant-strategist", status: "running" },
      modelAssignment: { agentId: "quant-strategist", modelName },
    };
    if (path === "/runtime/model-invocations" && method === "POST") {
      invocations.push(body);
      return { runId: "complex-invocation-" + invocations.length };
    }
    if (path === "/runtime/complete" && method === "POST") {
      storedArtifact = body.output;
      return { summary: body.summary };
    }
    throw new Error("Unexpected API operation: " + method + " " + path);
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId: modelName }),
    generate: async (messages) => {
      const prompt = messages[messages.length - 1].content;
      const match = prompt.match(/Benchmark case ID: ([a-z-]+)/);
      const caseId = match?.[1];
      assert.ok(caseId && complexOutputs[caseId], "complex benchmark prompt must identify a registered case");
      return {
        content: JSON.stringify(complexOutputs[caseId]),
        promptTokens: 240,
        generatedTokens: 160,
        inferenceTimeMs: 18,
      };
    },
  };
  const result = await runBrowserQuantComplexTaskBenchmark(api, modelKernel);

  assert.equal(result.status, "completed");
  assert.equal(result.modelPassed, true);
  assert.equal(result.caseResults.length, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.cases.length);
  assert.equal(invocations.length, 5);
  assert.deepEqual(
    invocations.map((item) => item.stepId),
    QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.cases.map((item) => item.caseId),
  );
  assert.ok(invocations.every((item) => item.taskId === result.taskId
    && item.taskRunId === result.runId
    && item.agentId === "quant-strategist"
    && item.modelId === modelName
    && item.providerId === "browser-webgpu"
    && item.providerKind === "browser_webllm"
    && item.executionLocation === "browser"
    && item.status === "succeeded"));
  assert.equal(tasks[0].complexity, "complex");
  assert.equal(tasks[0].input.complexity, "complex");
  assert.equal(tasks[0].input.benchmarkSuiteId, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(storedArtifact.artifactType, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.artifactType);
  assert.equal(storedArtifact.complexity, "complex");
  assert.equal(storedArtifact.suiteId, QUANT_COMPLEX_FINANCE_CALCULATION_SUITE.suiteId);
  assert.equal(storedArtifact.modelDigest, digest);
  assert.equal(storedArtifact.modelPassed, true);
  assert.equal(storedArtifact.caseResults.length, 5);
  assert.deepEqual(storedArtifact.invocationIds, invocations.map((_, index) => "complex-invocation-" + (index + 1)));
  assert.ok(storedArtifact.caseResults.every((caseResult, index) =>
    caseResult.invocationId === "complex-invocation-" + (index + 1)
    && caseResult.promptHash === invocations[index].promptHash
    && caseResult.outputHash === invocations[index].outputHash));
  assert.equal(storedArtifact.evidenceFactIds.length, 0);
  assert.equal(storedArtifact.calculationIds.length, 0);
  assert.equal(result.riskTaskId, tasks[1].taskId);
  assert.equal(tasks[1].agentId, "risk-auditor");
  assert.equal(tasks[1].input.targetTaskId, result.taskId);
  assert.equal(tasks[1].complexity, "complex");
  assert.equal(calls.some((item) => item.path === "/models/assign"), false);
  assert.equal(calls.some((item) => item.path === "/models/register"), false);
  assert.equal(calls.some((item) => item.path === "/worker/config"), false);
});

test("Browser complex Quant benchmark fails closed unless the attested loaded model is already assigned to Quant and Risk", async () => {
  const calls = [];
  const api = async (path) => {
    calls.push(path);
    if (path === "/models/assignments") return { assignments: [
      { agentId: "quant-strategist", modelName: null },
      { agentId: "risk-auditor", modelName: null },
    ] };
    if (path === "/models") return { models: [] };
    throw new Error("A mission must not be created before preflight succeeds.");
  };
  const modelKernel = {
    getStatus: () => ({ loaded: true, modelId: "Llama-3.2-1B-Instruct-q4f16_1-MLC" }),
    generate: async () => { throw new Error("Inference must not run."); },
  };
  await assert.rejects(() => runBrowserQuantComplexTaskBenchmark(api, modelKernel), /already be assigned/);
  assert.deepEqual(calls, ["/models/assignments", "/models"]);
});
