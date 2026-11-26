export type ResearchStance = "BUY" | "HOLD" | "SELL" | "ABSTAIN";
export type HorizonValidationStatus =
  | "insufficient_history"
  | "insufficient_current_regime_history"
  | "insufficient_validation"
  | "not_better_than_base_rate"
  | "candidate_beats_base_rate";

export interface MultiHorizonDecisionInputBar {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  sourceStatus?: string;
  [key: string]: unknown;
}
export interface MultiHorizonDecisionOptions {
  horizons?: number[];
  asOfIndex?: number;
  minAnalogueSamples?: number;
  minValidationPredictions?: number;
  transactionCostBps?: number;
  validationFraction?: number;
  directionThreshold?: number;
}
export interface MultiHorizonHorizonResult {
  horizonBars: number;
  asOf: string | null;
  currentRegime: string;
  stance: ResearchStance;
  validationStatus: HorizonValidationStatus | "insufficient_history";
  sampleCount: number;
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
  validationStart: string | null;
  validationEnd: string | null;
  modelBrierScore: number | null;
  baseRateBrierScore: number | null;
  brierImprovementPct: number | null;
}
export interface MultiHorizonDecisionReport {
  engine: string;
  modelVersion: string;
  status: "insufficient_history" | "insufficient_evidence" | "no_benchmark_edge" | "research_candidate_has_benchmark_edge";
  sourceStatus: string;
  asOf: string | null;
  generatedAt: string;
  horizons: MultiHorizonHorizonResult[];
  limitations: string[];
}
export const MULTI_HORIZON_MODEL_VERSION: string;
export const MULTI_HORIZON_LIMITS: Readonly<{
  minBars: number; maxBars: number; maxHorizons: number; maxHorizonBars: number;
  maxAnalogueSamples: number; maxValidationPredictions: number;
}>;
export function buildMultiHorizonDecision(
  bars: MultiHorizonDecisionInputBar[],
  options?: MultiHorizonDecisionOptions
): MultiHorizonDecisionReport;
