import test from "node:test";
import assert from "node:assert/strict";
import {
  runBrowserQuantStandardTaskBenchmark,
} from "../src/browser-agent-os/execution-runtime.ts";
import {
  QUANT_STANDARD_FINANCE_CALCULATION_SUITE,
} from "../src/browser-agent-os/quant-standard-finance-benchmark-suite.mjs";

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
