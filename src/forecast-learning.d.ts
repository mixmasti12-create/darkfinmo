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
export function createShadowForecastRecords(report: unknown, context: {
  instrument: string; exchange?: string | null; interval: string; sourceName: string;
  sourceReference?: string; adjustmentTreatment: string; asOfClose: number;
  recordedAt?: string; idPrefix: string;
}): ShadowForecastRecord[];
export function parseShadowForecastLedger(serialized: string): ShadowForecastRecord[];
export function reconcileShadowForecasts(records: ShadowForecastRecord[], bars: Array<{timestamp:string;close:number}>, identity: ShadowForecastIdentity, options?: {scoredAt?:string}): {
  records: ShadowForecastRecord[]; newlyScored: number; blocked: Array<{id:string;reason:string}>;
};
export function summarizeShadowForecasts(records: ShadowForecastRecord[]): Array<{
  modelVersion:string; instrument:string; exchange:string|null; interval:string;
  sourceName:string; sourceReference:string; adjustmentTreatment:string; datasetFingerprint:string|null; horizonBars:number;
  count:number; meanBrierScore:number; meanLogLossScore:number; uniformBrierScore:number;
  uniformLogLossScore:number; brierImprovementPct:number; logLossImprovementPct:number;
  beatsUniformBaseline:boolean; classCounts:{up:number;down:number;hold:number}; promotionEligible:false;
}>;

export function sameFrozenShadowForecast(left: ShadowForecastRecord, right: ShadowForecastRecord): boolean;
