export interface ShadowForecastRecord {
  schemaVersion: 1;
  id: string;
  kind: "shadow_forecast";
  instrument: string;
  exchange: string | null;
  interval: string;
  sourceName: string;
  sourceReference: string;
  adjustmentTreatment: string;
  datasetFingerprint: string | null;
  modelVersion: string;
  reportStatus: string;
  researchEligibilityStatus: string;
  stance: string;
  asOf: string;
  asOfClose: number;
  horizonBars: number;
  probabilities: { up: number; down: number; hold: number };
  transactionCostAssumptionBpsRoundTrip: number;
  recordedAt: string;
  status: "pending" | "scored";
  outcome: null | {
    targetTimestamp: string;
    targetClose: number;
    actualReturnPct: number;
    actualClass: "up" | "down" | "hold";
    brierScore: number;
    logLossScore: number;
    scoredAt: string;
    outcomeSourceName: string;
    outcomeSourceReference: string;
    sourceVerified: false;
  };
}

export interface ShadowForecastIdentity {
  instrument: string;
  exchange: string | null;
  interval: string;
  sourceName: string;
  sourceReference: string;
  adjustmentTreatment: string;
}

export interface ForecastCalibrationBin {
  binIndex: number;
  lowerBound: number;
  upperBound: number;
  count: number;
  meanPredictedProbability: number | null;
  observedFrequency: number | null;
}

export interface ForecastCalibrationSummary {
  binCount: number;
  /** Number of forecasts; each contributes one event observation per class. */
  sampleCount: number;
  /** Class- and bin-weighted absolute difference between predicted and observed frequencies. */
  expectedCalibrationError: number;
  byClass: {
    up: ForecastCalibrationBin[];
    down: ForecastCalibrationBin[];
    hold: ForecastCalibrationBin[];
  };
}

export interface ShadowForecastScorecard {
  modelVersion: string;
  instrument: string;
  exchange: string | null;
  interval: string;
  sourceName: string;
  sourceReference: string;
  adjustmentTreatment: string;
  datasetFingerprint: string | null;
  horizonBars: number;
  transactionCostAssumptionBpsRoundTrip: number;
  count: number;
  meanBrierScore: number;
  meanLogLossScore: number;
  uniformBrierScore: number;
  uniformLogLossScore: number;
  rollingPriorBrierScore: number;
  rollingPriorLogLossScore: number;
  rollingPriorBrierImprovementPct: number;
  rollingPriorLogLossImprovementPct: number;
  rollingPriorWindow: number;
  rollingPriorMeanHistoryCount: number;
  rollingPriorForecastsWithHistory: number;
  brierImprovementPct: number;
  logLossImprovementPct: number;
  beatsUniformBaseline: boolean;
  beatsRollingPriorBaseline: boolean;
  classCounts: { up: number; down: number; hold: number };
  calibration: ForecastCalibrationSummary;
  /** Permanently false for this prospective journal; it is not a promotion gate. */
  promotionEligible: false;
}

export function createShadowForecastRecords(report: unknown, context: {
  instrument: string; exchange?: string | null; interval: string; sourceName: string;
  sourceReference?: string; adjustmentTreatment: string; asOfClose: number;
  recordedAt?: string; idPrefix: string;
}): ShadowForecastRecord[];
export function parseShadowForecastLedger(serialized: string): ShadowForecastRecord[];
export function reconcileShadowForecasts(records: ShadowForecastRecord[], bars: Array<{timestamp:string;close:number}>, identity: ShadowForecastIdentity, options?: {scoredAt?:string}): {
  records: ShadowForecastRecord[]; newlyScored: number; blocked: Array<{id:string;reason:string}>;
};
export function summarizeShadowForecasts(records: ShadowForecastRecord[]): ShadowForecastScorecard[];
export function sameFrozenShadowForecast(left: ShadowForecastRecord, right: ShadowForecastRecord): boolean;
