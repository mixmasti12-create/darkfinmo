import type { MarketDatasetManifest } from "../market-dataset.mjs";

export type ResearchStance = "BUY" | "HOLD" | "SELL" | "ABSTAIN";
export type HorizonValidationStatus =
  | "insufficient_history"
  | "insufficient_current_regime_history"
  | "insufficient_training_class_history"
  | "insufficient_validation"
  | "insufficient_class_coverage"
  | "not_better_than_benchmarks"
  | "candidate_beats_benchmarks";

export interface DecisionClassCounts {
  up: number;
  down: number;
  hold: number;
}
export interface ClassCalibrationDiagnostic {
  className: "up" | "down" | "hold";
  sampleCount: number;
  meanPredictedProbabilityPct: number | null;
  observedFrequencyPct: number | null;
  absoluteGapPct: number | null;
}
export interface MultiHorizonDecisionInputBar {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  sourceStatus?: string;
}
export interface MultiHorizonDecisionOptions {
  horizons?: number[];
  asOfIndex?: number;
  minAnalogueSamples?: number;
  minValidationPredictions?: number;
  transactionCostBps?: number;
  validationFraction?: number;
  directionThreshold?: number;
  datasetManifest?: MarketDatasetManifest;
}
export interface MultiHorizonHorizonResult {
  horizonBars: number;
  asOf: string | null;
  currentRegime: string;
  stance: ResearchStance;
  validationStatus: HorizonValidationStatus;
  sampleCount: number;
  currentClassCounts: DecisionClassCounts;
  probabilityUpPct: number | null;
  probabilityDownPct: number | null;
  probabilityFlatPct: number | null;
  meanGrossReturnPct: number | null;
  meanNetReturnPct: number | null;
  medianNetReturnPct: number | null;
  percentile5NetReturnPct: number | null;
  percentile95NetReturnPct: number | null;
  transactionCostAssumptionBpsRoundTrip: number;
  validationPredictionCount: number;
  validationOriginsConsidered: number;
  validationStrideBars: number;
  validationNonOverlapping: true;
  minimumSettledOutcomesPerClass: number;
  validationClassCounts: DecisionClassCounts;
  trainingClassCounts: DecisionClassCounts;
  validationStart: string | null;
  validationEnd: string | null;
  modelBrierScore: number | null;
  baseRateBrierScore: number | null;
  rollingPriorBrierScore: number | null;
  uniformBrierScore: number | null;
  modelLogLossScore: number | null;
  rollingPriorLogLossScore: number | null;
  uniformLogLossScore: number | null;
  brierImprovementPct: number | null;
  logLossImprovementPct: number | null;
  classCalibrationDiagnostics: ClassCalibrationDiagnostic[];
}
export interface MultiHorizonDecisionReport {
  engine: string;
  modelVersion: string;
  status: "insufficient_history" | "insufficient_evidence" | "no_benchmark_edge" | "research_candidate_has_benchmark_edge";
  sourceStatus: string;
  datasetManifest: MarketDatasetManifest | null;
  asOf: string | null;
  generatedAt: string;
  horizons: MultiHorizonHorizonResult[];
  limitations: string[];
}
export const MULTI_HORIZON_MODEL_VERSION: string;
export const MIN_SETTLED_OUTCOMES_PER_CLASS: number;
export const MULTI_HORIZON_LIMITS: Readonly<{
  minBars: number; maxBars: number; maxHorizons: number; maxHorizonBars: number;
  maxAnalogueSamples: number; maxValidationPredictions: number;
}>;
export function buildMultiHorizonDecision(
  bars: MultiHorizonDecisionInputBar[],
  options?: MultiHorizonDecisionOptions
): MultiHorizonDecisionReport;
