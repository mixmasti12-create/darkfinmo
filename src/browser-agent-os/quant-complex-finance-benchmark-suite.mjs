import { createQuantComplexFinanceBenchmarkSuite } from "../../shared/quant-complex-finance-benchmark-suite.mjs";

const registration = createQuantComplexFinanceBenchmarkSuite({
  sourceRuntime: "browser-agent-os",
  suiteId: "browser-agent-os.quant-strategist.finance-calculation.complex",
});

export const QUANT_COMPLEX_FINANCE_CALCULATION_SUITE = registration.suite;
export const evaluateQuantComplexBenchmarkCase = registration.evaluateQuantComplexBenchmarkCase;
export const reviewQuantComplexBenchmarkArtifact = registration.reviewQuantComplexBenchmarkArtifact;
