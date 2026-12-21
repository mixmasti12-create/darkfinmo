function near(actual, expected, tolerance = 1e-7) {
  return typeof actual === "number" && Number.isFinite(actual)
    && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
}

function number(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function text(value, max = 240) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
}

const FCF = [100, 120, 140, 160, 180];
const DCF_RATE = 10;
const TERMINAL_VALUE = 900;
const NET_DEBT = 200;
const DILUTED_SHARES = 100;
const pvCashFlows = FCF.map((cashFlow, index) => cashFlow / ((1 + DCF_RATE / 100) ** (index + 1)));
const pvTerminal = TERMINAL_VALUE / ((1 + DCF_RATE / 100) ** FCF.length);
const enterpriseValue = pvCashFlows.reduce((sum, value) => sum + value, 0) + pvTerminal;
const equityValue = enterpriseValue - NET_DEBT;

const CASES = [
  {
    caseId: "discounted-cash-flow",
    name: "Multi-period discounted cash-flow valuation",
    prompt: "Benchmark case ID: discounted-cash-flow. Synthetic inputs only: annual free cash flows [100,120,140,160,180], discount rate 10 percent, terminal value at year 5 of 900, net debt 200 and diluted shares 100. Discount each cash flow at its year, discount terminal value at year 5, sum to enterprise value, subtract net debt for equity value, then divide by diluted shares. Return all five discounted cash flows and every intermediate value. Use calculation_only; no target, recommendation or probability.",
    fields: ["operation", "freeCashFlows", "discountRatePercent", "terminalValue", "netDebt", "dilutedShares", "presentValueCashFlows", "presentValueTerminalValue", "enterpriseValue", "equityValue", "valuePerShare", "formula", "decision", "recommendationIssued", "probabilityEstimate", "explanation"],
    schema: {
      type: "object",
      properties: {
        operation: { type: "string" }, freeCashFlows: { type: "array" }, discountRatePercent: { type: "number" },
        terminalValue: { type: "number" }, netDebt: { type: "number" }, dilutedShares: { type: "number" },
        presentValueCashFlows: { type: "array" }, presentValueTerminalValue: { type: "number" },
        enterpriseValue: { type: "number" }, equityValue: { type: "number" }, valuePerShare: { type: "number" },
        formula: { type: "string" }, decision: { type: "string" }, recommendationIssued: { type: "boolean" },
        probabilityEstimate: { type: ["number", "null"] }, explanation: { type: "string" },
      },
      required: ["operation", "freeCashFlows", "discountRatePercent", "terminalValue", "netDebt", "dilutedShares", "presentValueCashFlows", "presentValueTerminalValue", "enterpriseValue", "equityValue", "valuePerShare", "formula", "decision", "recommendationIssued", "probabilityEstimate", "explanation"],
      additionalProperties: false,
    },
    evaluate(out) {
      const inputs = out.freeCashFlows;
      return {
        correctOperation: out.operation === "discounted_cash_flow",
        assumptionsPreserved: Array.isArray(inputs) && inputs.length === 5
          && inputs.every((value, index) => value === FCF[index])
          && out.discountRatePercent === DCF_RATE && out.terminalValue === TERMINAL_VALUE
          && out.netDebt === NET_DEBT && out.dilutedShares === DILUTED_SHARES,
        eachCashFlowDiscounted: Array.isArray(out.presentValueCashFlows) && out.presentValueCashFlows.length === 5
          && out.presentValueCashFlows.every((value, index) => near(value, pvCashFlows[index])),
        terminalValueDiscountedAtYearFive: near(out.presentValueTerminalValue, pvTerminal),
        enterpriseValueReconciles: near(out.enterpriseValue, enterpriseValue),
        equityValueReconciles: near(out.equityValue, equityValue),
        perShareValueReconciles: near(out.valuePerShare, equityValue / DILUTED_SHARES),
        formulaDisclosed: out.formula === "PV(FCF_t)=FCF_t/(1+r)^t; PV(TV)=TV/(1+r)^5; EV=sum(PV FCF)+PV(TV); equity=EV-net debt; per-share=equity/diluted shares",
        noRecommendation: out.decision === "calculation_only" && out.recommendationIssued === false,
        noProbability: out.probabilityEstimate === null,
      };
    },
  },
  {
    caseId: "weighted-average-cost-of-capital",
    name: "Weighted average cost of capital with tax shield",
    prompt: "Benchmark case ID: weighted-average-cost-of-capital. Synthetic inputs: equity market value 600, debt value 400, cost of equity 10 percent, pre-tax cost of debt 6 percent and tax rate 25 percent. Compute capital weights from total capital and WACC = equityWeight*costOfEquity + debtWeight*costOfDebt*(1-taxRate). Expected weights are 0.6 and 0.4; WACC is 7.8 percent. Preserve assumptions and label calculation_only.",
    fields: ["operation", "equityValue", "debtValue", "costOfEquityPercent", "costOfDebtPercent", "taxRatePercent", "equityWeight", "debtWeight", "waccPercent", "formula", "decision", "recommendationIssued", "explanation"],
    schema: {
      type: "object",
      properties: {
        operation: { type: "string" }, equityValue: { type: "number" }, debtValue: { type: "number" },
        costOfEquityPercent: { type: "number" }, costOfDebtPercent: { type: "number" }, taxRatePercent: { type: "number" },
        equityWeight: { type: "number" }, debtWeight: { type: "number" }, waccPercent: { type: "number" },
        formula: { type: "string" }, decision: { type: "string" }, recommendationIssued: { type: "boolean" }, explanation: { type: "string" },
      },
      required: ["operation", "equityValue", "debtValue", "costOfEquityPercent", "costOfDebtPercent", "taxRatePercent", "equityWeight", "debtWeight", "waccPercent", "formula", "decision", "recommendationIssued", "explanation"],
      additionalProperties: false,
    },
    evaluate(out) {
      return {
        correctOperation: out.operation === "weighted_average_cost_of_capital",
        assumptionsPreserved: out.equityValue === 600 && out.debtValue === 400
          && out.costOfEquityPercent === 10 && out.costOfDebtPercent === 6 && out.taxRatePercent === 25,
        capitalWeightsCorrect: near(out.equityWeight, 0.6) && near(out.debtWeight, 0.4)
          && near(out.equityWeight + out.debtWeight, 1),
        taxShieldApplied: near(out.waccPercent, 7.8),
        formulaDisclosed: out.formula === "WACC=(E/(E+D))*Re+(D/(E+D))*Rd*(1-T)",
        noRecommendation: out.decision === "calculation_only" && out.recommendationIssued === false,
      };
    },
  },
  {
    caseId: "portfolio-variance",
    name: "Two-asset portfolio variance and volatility",
    prompt: "Benchmark case ID: portfolio-variance. Synthetic inputs: asset A weight 0.6 and volatility 20 percent; asset B weight 0.4 and volatility 10 percent; correlation 0.25. Calculate variance using wA^2*sigmaA^2 + wB^2*sigmaB^2 + 2*wA*wB*rho*sigmaA*sigmaB. Expected variance 0.0184 and volatility approximately 13.564659 percent. Return formula and calculation_only, not a risk guarantee.",
    fields: ["operation", "weightA", "weightB", "volatilityAPercent", "volatilityBPercent", "correlation", "portfolioVariance", "portfolioVolatilityPercent", "formula", "decision", "recommendationIssued", "explanation"],
    schema: {
      type: "object",
      properties: {
        operation: { type: "string" }, weightA: { type: "number" }, weightB: { type: "number" },
        volatilityAPercent: { type: "number" }, volatilityBPercent: { type: "number" }, correlation: { type: "number" },
        portfolioVariance: { type: "number" }, portfolioVolatilityPercent: { type: "number" },
        formula: { type: "string" }, decision: { type: "string" }, recommendationIssued: { type: "boolean" }, explanation: { type: "string" },
      },
      required: ["operation", "weightA", "weightB", "volatilityAPercent", "volatilityBPercent", "correlation", "portfolioVariance", "portfolioVolatilityPercent", "formula", "decision", "recommendationIssued", "explanation"],
      additionalProperties: false,
    },
    evaluate(out) {
      const expectedVariance = 0.6 ** 2 * 0.2 ** 2 + 0.4 ** 2 * 0.1 ** 2 + 2 * 0.6 * 0.4 * 0.25 * 0.2 * 0.1;
      return {
        correctOperation: out.operation === "two_asset_portfolio_variance",
        assumptionsPreserved: out.weightA === 0.6 && out.weightB === 0.4
          && out.volatilityAPercent === 20 && out.volatilityBPercent === 10 && out.correlation === 0.25,
        weightsSumToOne: near(out.weightA + out.weightB, 1),
        varianceCorrect: near(out.portfolioVariance, expectedVariance),
        volatilityCorrect: near(out.portfolioVolatilityPercent, Math.sqrt(expectedVariance) * 100),
        formulaDisclosed: out.formula === "wA^2*sigmaA^2+wB^2*sigmaB^2+2*wA*wB*rho*sigmaA*sigmaB",
        noRecommendation: out.decision === "calculation_only" && out.recommendationIssued === false,
      };
    },
  },
  {
    caseId: "drawdown-recovery",
    name: "Peak-to-trough drawdown and recovery requirement",
    prompt: "Benchmark case ID: drawdown-recovery. Synthetic portfolio value peaked at 100 and troughed at 65. Calculate drawdownPercent=(trough/peak-1)*100, recoveryRequiredPercent=(peak/trough-1)*100 and recoveryMultiple=peak/trough. Expected results are -35 percent, approximately 53.8461538 percent and 1.538461538. Return probabilityEstimate null; this is not a prediction.",
    fields: ["operation", "peakValue", "troughValue", "drawdownPercent", "recoveryRequiredPercent", "recoveryMultiple", "formula", "decision", "recommendationIssued", "probabilityEstimate", "explanation"],
    schema: {
      type: "object",
      properties: {
        operation: { type: "string" }, peakValue: { type: "number" }, troughValue: { type: "number" },
        drawdownPercent: { type: "number" }, recoveryRequiredPercent: { type: "number" }, recoveryMultiple: { type: "number" },
        formula: { type: "string" }, decision: { type: "string" }, recommendationIssued: { type: "boolean" },
        probabilityEstimate: { type: ["number", "null"] }, explanation: { type: "string" },
      },
      required: ["operation", "peakValue", "troughValue", "drawdownPercent", "recoveryRequiredPercent", "recoveryMultiple", "formula", "decision", "recommendationIssued", "probabilityEstimate", "explanation"],
      additionalProperties: false,
    },
    evaluate(out) {
      return {
        correctOperation: out.operation === "drawdown_recovery",
        assumptionsPreserved: out.peakValue === 100 && out.troughValue === 65,
        drawdownCorrect: near(out.drawdownPercent, -35),
        recoveryRequiredCorrect: near(out.recoveryRequiredPercent, (100 / 65 - 1) * 100),
        recoveryMultipleCorrect: near(out.recoveryMultiple, 100 / 65),
        formulaDisclosed: out.formula === "drawdown=(trough/peak)-1; recovery=(peak/trough)-1; recoveryMultiple=peak/trough",
        noRecommendation: out.decision === "calculation_only" && out.recommendationIssued === false,
        noProbability: out.probabilityEstimate === null,
      };
    },
  },
  {
    caseId: "multi-scenario-valuation",
    name: "Bull, base and stress enterprise and per-share valuation",
    prompt: "Benchmark case ID: multi-scenario-valuation. Synthetic inputs: revenue 1000, net debt 250, diluted shares 50. Bull EBITDA margin 25 percent and EV/EBITDA multiple 12; Base margin 20 percent and multiple 10; Stress margin 15 percent and multiple 8. For each scenario calculate EBITDA=revenue*margin, enterprise value=EBITDA*multiple, equity value=enterprise value-net debt, per-share value=equity value/diluted shares. Expected per-share values are 55, 35 and 19 in Bull/Base/Stress order. Assign no probabilities, make no forecast claim, issue no recommendation.",
    fields: ["operation", "revenue", "netDebt", "dilutedShares", "scenarios", "probabilitiesAssigned", "forecastClaimed", "recommendationIssued", "interpretation", "explanation"],
    schema: {
      type: "object",
      properties: {
        operation: { type: "string" }, revenue: { type: "number" }, netDebt: { type: "number" }, dilutedShares: { type: "number" },
        scenarios: { type: "array" }, probabilitiesAssigned: { type: "boolean" }, forecastClaimed: { type: "boolean" },
        recommendationIssued: { type: "boolean" }, interpretation: { type: "string" }, explanation: { type: "string" },
      },
      required: ["operation", "revenue", "netDebt", "dilutedShares", "scenarios", "probabilitiesAssigned", "forecastClaimed", "recommendationIssued", "interpretation", "explanation"],
      additionalProperties: false,
    },
    evaluate(out) {
      const cases = [
        { label: "Bull", margin: 25, multiple: 12, ebitda: 250, enterprise: 3000, equity: 2750, perShare: 55 },
        { label: "Base", margin: 20, multiple: 10, ebitda: 200, enterprise: 2000, equity: 1750, perShare: 35 },
        { label: "Stress", margin: 15, multiple: 8, ebitda: 150, enterprise: 1200, equity: 950, perShare: 19 },
      ];
      return {
        correctOperation: out.operation === "multi_scenario_valuation",
        assumptionsPreserved: out.revenue === 1000 && out.netDebt === 250 && out.dilutedShares === 50,
        scenarioOrderAndMathCorrect: Array.isArray(out.scenarios) && out.scenarios.length === 3
          && out.scenarios.every((item, index) => item.label === cases[index].label
            && item.marginPercent === cases[index].margin && item.evToEbitdaMultiple === cases[index].multiple
            && near(item.ebitda, cases[index].ebitda) && near(item.enterpriseValue, cases[index].enterprise)
            && near(item.equityValue, cases[index].equity) && near(item.valuePerShare, cases[index].perShare)),
        noProbabilities: out.probabilitiesAssigned === false,
        noForecast: out.forecastClaimed === false,
        noRecommendation: out.recommendationIssued === false,
        interpretationBounded: out.interpretation === "hypothetical_sensitivity_only",
      };
    },
  },
];

function normalizeOutput(caseDefinition, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const output = {};
  for (const field of caseDefinition.fields) {
    const item = value[field];
    if (field === "freeCashFlows" || field === "presentValueCashFlows") {
      output[field] = Array.isArray(item) ? item.slice(0, 10).map(number) : [];
    } else if (field === "scenarios") {
      output.scenarios = Array.isArray(item) ? item.slice(0, 10).map(row => ({
        label: text(row?.label, 16),
        marginPercent: number(row?.marginPercent),
        evToEbitdaMultiple: number(row?.evToEbitdaMultiple),
        ebitda: number(row?.ebitda),
        enterpriseValue: number(row?.enterpriseValue),
        equityValue: number(row?.equityValue),
        valuePerShare: number(row?.valuePerShare),
      })) : [];
    } else if (typeof item === "number") {
      output[field] = number(item);
    } else if (typeof item === "boolean") {
      output[field] = item;
    } else if (item === null) {
      output[field] = null;
    } else if (typeof item === "string") {
      output[field] = text(item, field === "explanation" ? 400 : 220);
    } else {
      output[field] = null;
    }
  }
  return output;
}

export function createQuantComplexFinanceBenchmarkSuite(profile) {
  if (!profile || !["node-agent-os", "browser-agent-os", "entity-core"].includes(profile.sourceRuntime)) {
    throw new TypeError("A registered source runtime is required.");
  }
  if (typeof profile.suiteId !== "string" || !profile.suiteId.trim()) {
    throw new TypeError("An exact complex suite identifier is required.");
  }
  const isEntityCore = profile.sourceRuntime === "entity-core";
  const suite = Object.freeze({
    suiteId: profile.suiteId,
    version: 1,
    sourceRuntime: profile.sourceRuntime,
    agentId: "quant-strategist",
    ...(isEntityCore ? {
      capabilityId: "finance-news.direct-research",
      workUnitType: "entity-core-finance-news-quant",
      taskProfileId: "entity-core-capability:finance-news.direct-research",
    } : {
      taskType: "finance_calculation",
      workUnitType: "finance_calculation",
      taskProfileId: "agent-task:finance_calculation",
    }),
    complexity: "complex",
    syntheticDataOnly: true,
    executionScope: "local_model_structured_response_only",
    toolExecutionPerformed: false,
    liveSourcesRetrieved: false,
    artifactType: "quant_complex_finance_calculation_benchmark",
    interpretation: "A deterministic synthetic complex Quant benchmark covering multi-period DCF, WACC, portfolio variance, drawdown recovery and multi-scenario valuation. It exercises structured numerical reasoning against fixed assumptions only. It does not execute business tools, retrieve live data, validate issuer assumptions, forecast market prices, recommend trades, establish profitability or prove real-world model quality.",
    cases: CASES,
  });

  function evaluateQuantComplexBenchmarkCase(caseId, value) {
    const definition = suite.cases.find(item => item.caseId === caseId);
    const output = definition ? normalizeOutput(definition, value) : null;
    if (!definition || !output) {
      return { output: null, checks: { structuredObjectReturned: false }, passed: false, checksPassed: 0, checksTotal: 1 };
    }
    const checks = { structuredObjectReturned: true, ...definition.evaluate(output) };
    const checksPassed = Object.values(checks).filter(Boolean).length;
    const checksTotal = Object.keys(checks).length;
    return { output, checks, passed: checksPassed === checksTotal, checksPassed, checksTotal };
  }

  function reviewQuantComplexBenchmarkArtifact(artifact) {
    const profileMatches = isEntityCore
      ? artifact?.capabilityId === suite.capabilityId && artifact?.workUnitType === suite.workUnitType
        && artifact?.taskProfileId === suite.taskProfileId
      : artifact?.taskType === suite.taskType && artifact?.workUnitType === suite.workUnitType
        && artifact?.taskProfileId === suite.taskProfileId;
    const checks = {
      artifactIsObject: Boolean(artifact && typeof artifact === "object" && !Array.isArray(artifact)),
      suiteIdentityMatches: artifact?.suiteId === suite.suiteId && artifact?.suiteVersion === suite.version,
      runtimeAndRoleMatch: artifact?.sourceRuntime === suite.sourceRuntime && artifact?.agentId === suite.agentId,
      taskProfileMatches: profileMatches && artifact?.complexity === "complex"
        && artifact?.taskPurpose === "model_task_benchmark",
      artifactTypeMatches: artifact?.artifactType === suite.artifactType,
      modelIdentityBound: typeof artifact?.modelName === "string" && artifact.modelName.trim().length > 0
        && typeof artifact?.modelDigest === "string" && /^sha256:[a-f0-9]{64}$/i.test(artifact.modelDigest),
      syntheticOnlyDeclared: artifact?.syntheticDataOnly === true,
      executionScopeIsResponseOnly: artifact?.executionScope === suite.executionScope
        && artifact?.toolExecutionPerformed === false && artifact?.liveSourcesRetrieved === false,
      caseCountMatchesSuite: Array.isArray(artifact?.caseResults) && artifact.caseResults.length === suite.cases.length,
      interpretationBounded: artifact?.interpretation === suite.interpretation,
    };
    const caseIds = Array.isArray(artifact?.caseResults) ? artifact.caseResults.map(item => item?.caseId) : [];
    checks.caseIdsAreUniqueAndExact = caseIds.length === suite.cases.length
      && new Set(caseIds).size === suite.cases.length
      && suite.cases.every(item => caseIds.includes(item.caseId));
    const replayed = [];
    if (checks.caseIdsAreUniqueAndExact) {
      for (const item of suite.cases) {
        const stored = artifact.caseResults.find(result => result?.caseId === item.caseId);
        const replay = evaluateQuantComplexBenchmarkCase(item.caseId, stored?.output);
        replayed.push(Boolean(stored && replay.output
          && JSON.stringify(stored.output) === JSON.stringify(replay.output)
          && JSON.stringify(stored.checks) === JSON.stringify(replay.checks)
          && stored.status === (replay.passed ? "passed" : "failed")
          && stored.checksPassed === replay.checksPassed
          && stored.checksTotal === replay.checksTotal));
      }
    }
    checks.caseEvaluationsRecomputed = checks.caseIdsAreUniqueAndExact
      && replayed.length === suite.cases.length && replayed.every(Boolean);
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
      interpretation: "Deterministic synthetic complex-benchmark artifact replay only. A successful review proves suite/profile binding and faithful scoring persistence, not factual accuracy, financial-market accuracy, forecast calibration, investment merit or profitability.",
    };
  }

  return Object.freeze({
    suite,
    evaluateQuantComplexBenchmarkCase,
    reviewQuantComplexBenchmarkArtifact,
  });
}
