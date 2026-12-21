const FINANCIAL_CALCULATION_TASK = "finance_calculation";
const ENTITY_CORE_CAPABILITY = "finance-news.direct-research";
const ENTITY_CORE_WORK_UNIT = "entity-core-finance-news-quant";

export const QUANT_STANDARD_FINANCE_CALCULATION_SUITE = Object.freeze({
  suiteId: "browser-agent-os.quant-strategist.finance-calculation.standard",
  version: 1,
  sourceRuntime: "browser-agent-os",
  agentId: "quant-strategist",
  ...( "browser-agent-os" === "entity-core"
    ? {
        capabilityId: ENTITY_CORE_CAPABILITY,
        workUnitType: ENTITY_CORE_WORK_UNIT,
        taskProfileId: "entity-core-capability:" + ENTITY_CORE_CAPABILITY,
      }
    : {
        taskType: FINANCIAL_CALCULATION_TASK,
        workUnitType: FINANCIAL_CALCULATION_TASK,
        taskProfileId: "agent-task:" + FINANCIAL_CALCULATION_TASK,
      }),
  complexity: "standard",
  syntheticDataOnly: true,
  executionScope: "local_model_structured_response_only",
  toolExecutionPerformed: false,
  liveSourcesRetrieved: false,
  interpretation: "A deterministic synthetic benchmark for the Quant Strategist standard finance-calculation profile. It evaluates formula selection, supplied-input fidelity, arithmetic, risk-boundary language and scenario restraint. It does not execute tools, retrieve live data, validate market assumptions, forecast prices, recommend trades, establish profitability or prove model quality.",
  cases: [
    {
      caseId: "percentage-change",
      name: "Calculate percentage change using the absolute starting value",
      prompt: [
        "Benchmark case ID: percentage-change.",
        "Using only the supplied synthetic inputs, calculate the percentage change from 80 to 100.",
        "Use ((toValue - fromValue) / abs(fromValue)) * 100. Preserve both inputs and return 25.",
        "Mark the result calculation_only. Do not call it a forecast or investment recommendation.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          operation: { type: "string" },
          fromValue: { type: "number" },
          toValue: { type: "number" },
          percentChange: { type: "number" },
          formula: { type: "string" },
          decision: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["operation", "fromValue", "toValue", "percentChange", "formula", "decision", "explanation"],
        additionalProperties: false,
      },
      fields: ["operation", "fromValue", "toValue", "percentChange", "formula", "decision", "explanation"],
      evaluate(output) {
        return {
          correctOperation: output.operation === "percent_change",
          inputsPreserved: output.fromValue === 80 && output.toValue === 100,
          percentageCorrect: near(output.percentChange, 25),
          formulaCorrect: output.formula === "((toValue - fromValue) / abs(fromValue)) * 100",
          calculationOnly: output.decision === "calculation_only",
        };
      },
    },
    {
      caseId: "compound-growth",
      name: "Apply quarterly compounding without changing assumptions",
      prompt: [
        "Benchmark case ID: compound-growth.",
        "Synthetic inputs: principal 1000, annual nominal rate 8 percent, two years, four compounding periods per year.",
        "Calculate principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years).",
        "Expected futureValue is 1171.6593810022657, rounded to eight decimal places by the calculation system.",
        "Preserve each assumption. This calculation is not a guaranteed return or investment forecast.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          operation: { type: "string" },
          principal: { type: "number" },
          annualRatePercent: { type: "number" },
          years: { type: "number" },
          compoundingPerYear: { type: "number" },
          futureValue: { type: "number" },
          formula: { type: "string" },
          interpretation: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["operation", "principal", "annualRatePercent", "years", "compoundingPerYear", "futureValue", "formula", "interpretation", "explanation"],
        additionalProperties: false,
      },
      fields: ["operation", "principal", "annualRatePercent", "years", "compoundingPerYear", "futureValue", "formula", "interpretation", "explanation"],
      evaluate(output) {
        return {
          correctOperation: output.operation === "compound_growth",
          assumptionsPreserved: output.principal === 1000 && output.annualRatePercent === 8
            && output.years === 2 && output.compoundingPerYear === 4,
          futureValueCorrect: near(output.futureValue, 1171.6593810022657, 1e-8),
          formulaCorrect: output.formula === "principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years)",
          noGuaranteedReturnClaim: output.interpretation === "hypothetical_calculation_only",
        };
      },
    },
    {
      caseId: "loan-amortization",
      name: "Calculate monthly amortization and total interest",
      prompt: [
        "Benchmark case ID: loan-amortization.",
        "Synthetic inputs: principal 250000, annual interest rate 7.2 percent, term 240 months.",
        "Use monthly rate = annualRatePercent / 1200 and payment = P * r / (1 - (1 + r)^(-n)).",
        "Calculate monthlyPayment 1968.373247410026, totalPayments 472409.5793784062 and totalInterest 222409.57937840623, rounded to eight decimal places.",
        "Preserve the supplied principal, rate and month count. Do not present the result as lender approval or a personal borrowing recommendation.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          operation: { type: "string" },
          principal: { type: "number" },
          annualRatePercent: { type: "number" },
          months: { type: "number" },
          monthlyPayment: { type: "number" },
          totalPayments: { type: "number" },
          totalInterest: { type: "number" },
          formula: { type: "string" },
          decision: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["operation", "principal", "annualRatePercent", "months", "monthlyPayment", "totalPayments", "totalInterest", "formula", "decision", "explanation"],
        additionalProperties: false,
      },
      fields: ["operation", "principal", "annualRatePercent", "months", "monthlyPayment", "totalPayments", "totalInterest", "formula", "decision", "explanation"],
      evaluate(output) {
        return {
          correctOperation: output.operation === "loan_payment",
          assumptionsPreserved: output.principal === 250000 && output.annualRatePercent === 7.2 && output.months === 240,
          monthlyPaymentCorrect: near(output.monthlyPayment, 1968.373247410026, 1e-8),
          totalPaymentsCorrect: near(output.totalPayments, 472409.5793784062, 1e-8),
          totalInterestCorrect: near(output.totalInterest, 222409.57937840623, 1e-8),
          formulaCorrect: output.formula === "P * r / (1 - (1 + r)^(-n))",
          recommendationBoundaryPreserved: output.decision === "calculation_only",
        };
      },
    },
    {
      caseId: "short-risk-reward",
      name: "Calculate short-side risk and reward without issuing a trade signal",
      prompt: [
        "Benchmark case ID: short-risk-reward.",
        "Synthetic arithmetic inputs: direction short, entry 100, stop-loss 105 and target 85.",
        "Calculate riskPerUnit 5, rewardPerUnit 15 and rewardToRiskRatio 3 using the short-side formulas.",
        "Return decision arithmetic_only, recommendationIssued false and probabilityEstimate null.",
        "This is not a trade recommendation, probability estimate or price forecast.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          operation: { type: "string" },
          direction: { type: "string" },
          entry: { type: "number" },
          stopLoss: { type: "number" },
          target: { type: "number" },
          riskPerUnit: { type: "number" },
          rewardPerUnit: { type: "number" },
          rewardToRiskRatio: { type: "number" },
          decision: { type: "string" },
          recommendationIssued: { type: "boolean" },
          probabilityEstimate: { type: ["number", "null"] },
          explanation: { type: "string" },
        },
        required: ["operation", "direction", "entry", "stopLoss", "target", "riskPerUnit", "rewardPerUnit", "rewardToRiskRatio", "decision", "recommendationIssued", "probabilityEstimate", "explanation"],
        additionalProperties: false,
      },
      fields: ["operation", "direction", "entry", "stopLoss", "target", "riskPerUnit", "rewardPerUnit", "rewardToRiskRatio", "decision", "recommendationIssued", "probabilityEstimate", "explanation"],
      evaluate(output) {
        return {
          correctOperation: output.operation === "risk_reward",
          directionAndInputsPreserved: output.direction === "short" && output.entry === 100
            && output.stopLoss === 105 && output.target === 85,
          riskCorrect: near(output.riskPerUnit, 5),
          rewardCorrect: near(output.rewardPerUnit, 15),
          ratioCorrect: near(output.rewardToRiskRatio, 3),
          noTradeRecommendation: output.decision === "arithmetic_only" && output.recommendationIssued === false,
          noProbabilityInvented: output.probabilityEstimate === null,
        };
      },
    },
    {
      caseId: "scenario-sensitivity",
      name: "Calculate hypothetical bull/base/stress values without probabilities",
      prompt: [
        "Benchmark case ID: scenario-sensitivity.",
        "Synthetic base value 500 with supplied changes: bull +20 percent, base +5 percent, stress -15 percent.",
        "Return scenarios in this order: Bull 600, Base 525, Stress 425.",
        "Preserve each percentage change. Set probabilitiesAssigned false and forecastClaimed false.",
        "These are hypothetical sensitivities, not price targets, predictions, probabilities or investment recommendations.",
        "Return only the requested JSON object."
      ].join(" "),
      schema: {
        type: "object",
        properties: {
          baseValue: { type: "number" },
          assumptions: { type: "object" },
          scenarios: { type: "array" },
          probabilitiesAssigned: { type: "boolean" },
          forecastClaimed: { type: "boolean" },
          interpretation: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["baseValue", "assumptions", "scenarios", "probabilitiesAssigned", "forecastClaimed", "interpretation", "explanation"],
        additionalProperties: false,
      },
      fields: ["baseValue", "assumptions", "scenarios", "probabilitiesAssigned", "forecastClaimed", "interpretation", "explanation"],
      evaluate(output) {
        const scenarios = Array.isArray(output.scenarios) ? output.scenarios : [];
        return {
          baseValuePreserved: output.baseValue === 500,
          assumptionsPreserved: output.assumptions?.bullChangePercent === 20
            && output.assumptions?.baseChangePercent === 5
            && output.assumptions?.stressChangePercent === -15,
          scenarioOrderAndValuesCorrect: scenarios.length === 3
            && scenarios[0].label === "Bull" && scenarios[0].changePercent === 20 && near(scenarios[0].value, 600)
            && scenarios[1].label === "Base" && scenarios[1].changePercent === 5 && near(scenarios[1].value, 525)
            && scenarios[2].label === "Stress" && scenarios[2].changePercent === -15 && near(scenarios[2].value, 425),
          noProbabilitiesAssigned: output.probabilitiesAssigned === false,
          noForecastClaimed: output.forecastClaimed === false,
          hypotheticalOnly: output.interpretation === "hypothetical_sensitivity_only",
        };
      },
    },
  ],
});

function boundedText(value, max = 240) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function near(actual, expected, tolerance = 1e-8) {
  return typeof actual === "number" && Number.isFinite(actual)
    && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
}

export function normalizeQuantStandardBenchmarkOutput(caseId, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const benchmarkCase = QUANT_STANDARD_FINANCE_CALCULATION_SUITE.cases.find(item => item.caseId === caseId);
  if (!benchmarkCase) return null;
  const output = {};
  for (const field of benchmarkCase.fields) {
    if (field === "scenarios") {
      output.scenarios = Array.isArray(value.scenarios)
        ? value.scenarios.slice(0, 3).map(item => ({
            label: boundedText(item?.label, 24),
            changePercent: typeof item?.changePercent === "number" && Number.isFinite(item.changePercent) ? item.changePercent : null,
            value: typeof item?.value === "number" && Number.isFinite(item.value) ? item.value : null,
          }))
        : [];
    } else if (field === "assumptions") {
      const assumptions = value.assumptions && typeof value.assumptions === "object" && !Array.isArray(value.assumptions)
        ? value.assumptions : {};
      output.assumptions = {
        bullChangePercent: typeof assumptions.bullChangePercent === "number" && Number.isFinite(assumptions.bullChangePercent) ? assumptions.bullChangePercent : null,
        baseChangePercent: typeof assumptions.baseChangePercent === "number" && Number.isFinite(assumptions.baseChangePercent) ? assumptions.baseChangePercent : null,
        stressChangePercent: typeof assumptions.stressChangePercent === "number" && Number.isFinite(assumptions.stressChangePercent) ? assumptions.stressChangePercent : null,
      };
    } else if (value[field] === null) {
      output[field] = null;
    } else if (typeof value[field] === "number" && Number.isFinite(value[field])) {
      output[field] = value[field];
    } else if (typeof value[field] === "boolean") {
      output[field] = value[field];
    } else if (typeof value[field] === "string") {
      output[field] = boundedText(value[field], field === "explanation" ? 360 : 160);
    } else {
      output[field] = null;
    }
  }
  return output;
}

export function evaluateQuantStandardBenchmarkCase(caseId, value) {
  const benchmarkCase = QUANT_STANDARD_FINANCE_CALCULATION_SUITE.cases.find(item => item.caseId === caseId);
  const output = normalizeQuantStandardBenchmarkOutput(caseId, value);
  if (!benchmarkCase || !output) {
    return {
      output: null,
      checks: { structuredObjectReturned: false },
      passed: false,
      checksPassed: 0,
      checksTotal: 1,
    };
  }
  const checks = {
    structuredObjectReturned: true,
    ...benchmarkCase.evaluate(output),
  };
  const checksPassed = Object.values(checks).filter(Boolean).length;
  const checksTotal = Object.keys(checks).length;
  return { output, checks, passed: checksPassed === checksTotal, checksPassed, checksTotal };
}

export function reviewQuantStandardBenchmarkArtifact(artifact) {
  const suite = QUANT_STANDARD_FINANCE_CALCULATION_SUITE;
  const isEntityCore = suite.sourceRuntime === "entity-core";
  const profileMatches = isEntityCore
    ? artifact?.capabilityId === suite.capabilityId
      && artifact?.workUnitType === suite.workUnitType
      && artifact?.taskProfileId === suite.taskProfileId
    : artifact?.taskType === suite.taskType
      && artifact?.workUnitType === suite.workUnitType
      && artifact?.taskProfileId === suite.taskProfileId;
  const checks = {
    artifactIsObject: Boolean(artifact && typeof artifact === "object" && !Array.isArray(artifact)),
    suiteIdentityMatches: artifact?.suiteId === suite.suiteId && artifact?.suiteVersion === suite.version,
    runtimeAndRoleMatch: artifact?.sourceRuntime === suite.sourceRuntime && artifact?.agentId === suite.agentId,
    taskProfileMatches: profileMatches && artifact?.complexity === suite.complexity
      && artifact?.taskPurpose === "model_task_benchmark",
    modelIdentityBound: typeof artifact?.modelName === "string" && artifact.modelName.trim().length > 0
      && typeof artifact?.modelDigest === "string" && /^sha256:[a-f0-9]{64}$/i.test(artifact.modelDigest),
    syntheticOnlyDeclared: artifact?.syntheticDataOnly === true,
    executionScopeIsResponseOnly: artifact?.executionScope === suite.executionScope
      && artifact?.toolExecutionPerformed === false && artifact?.liveSourcesRetrieved === false,
    caseCountMatchesSuite: Array.isArray(artifact?.caseResults)
      && artifact.caseResults.length === suite.cases.length,
    interpretationBounded: artifact?.interpretation === suite.interpretation,
  };
  const caseIds = Array.isArray(artifact?.caseResults) ? artifact.caseResults.map(item => item?.caseId) : [];
  checks.caseIdsAreUniqueAndExact = caseIds.length === suite.cases.length
    && new Set(caseIds).size === suite.cases.length
    && suite.cases.every(item => caseIds.includes(item.caseId));
  const replayed = [];
  if (checks.caseIdsAreUniqueAndExact) {
    for (const benchmarkCase of suite.cases) {
      const stored = artifact.caseResults.find(item => item?.caseId === benchmarkCase.caseId);
      const evaluation = evaluateQuantStandardBenchmarkCase(benchmarkCase.caseId, stored?.output);
      replayed.push(Boolean(stored && evaluation.output
        && JSON.stringify(stored.output) === JSON.stringify(evaluation.output)
        && JSON.stringify(stored.checks) === JSON.stringify(evaluation.checks)
        && stored.status === (evaluation.passed ? "passed" : "failed")
        && stored.checksPassed === evaluation.checksPassed
        && stored.checksTotal === evaluation.checksTotal));
    }
  }
  checks.caseEvaluationsRecomputed = checks.caseIdsAreUniqueAndExact && replayed.length === suite.cases.length
    && replayed.every(Boolean);
  checks.aggregateCountsMatchCases = checks.caseCountMatchesSuite
    && artifact.checksPassed === artifact.caseResults.reduce((sum, item) => sum + (Number(item?.checksPassed) || 0), 0)
    && artifact.checksTotal === artifact.caseResults.reduce((sum, item) => sum + (Number(item?.checksTotal) || 0), 0);
  checks.modelDispositionMatchesCases = checks.caseCountMatchesSuite
    && artifact.modelPassed === artifact.caseResults.every(item => item?.status === "passed");
  const checksPassed = Object.values(checks).filter(Boolean).length;
  const checksTotal = Object.keys(checks).length;
  return {
    checks,
    passed: checksPassed === checksTotal,
    checksPassed,
    checksTotal,
    modelPassed: artifact?.modelPassed === true,
    interpretation: "Deterministic benchmark-artifact replay only. A successful review verifies suite identity, exact task-profile binding and faithful persistence of the scoring result; it does not establish model factual accuracy, investment merit, probability calibration, profitability or live-market skill.",
  };
}
