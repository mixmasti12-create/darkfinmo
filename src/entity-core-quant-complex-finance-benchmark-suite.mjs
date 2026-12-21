import { createQuantComplexFinanceBenchmarkSuite } from "../shared/quant-complex-finance-benchmark-suite.mjs";

const registration = createQuantComplexFinanceBenchmarkSuite({
  sourceRuntime: "entity-core",
  suiteId: "entity-core.quant-strategist.finance-news.complex",
});

export const QUANT_COMPLEX_FINANCE_CALCULATION_SUITE = registration.suite;
export const evaluateQuantComplexBenchmarkCase = registration.evaluateQuantComplexBenchmarkCase;
export const reviewQuantComplexBenchmarkArtifact = registration.reviewQuantComplexBenchmarkArtifact;
