export interface StrategyTrialReturn {
  timestamp: string;
  netReturnPct: number;
}
export interface StrategyTrialInput {
  trialId: string;
  strategyName: string;
  configFingerprint: string;
  returns: StrategyTrialReturn[];
}
export interface StrategyTrialLedgerInput {
  schemaVersion: 1;
  datasetHash: string;
  horizonBars: number;
  returnUnit: "percent";
  trials: StrategyTrialInput[];
}
export interface ValidatedStrategyTrialLedger {
  schemaVersion: 1;
  status: "comparable_matrix_validated";
  datasetHash: string;
  horizonBars: number;
  returnUnit: "percent";
  trialCount: number;
  observationCount: number;
  firstReturnAt: string;
  lastReturnAt: string;
  trialInventoryCompleteness: "user_attested_not_independently_verified";
  datasetAndStrategyProvenance: "user_supplied_not_independently_verified";
  deflatedSharpeRatio: "not_computed";
  probabilityOfBacktestOverfitting: "not_computed";
  limitations: string[];
  trials: StrategyTrialInput[];
}
export const STRATEGY_TRIAL_LEDGER_SCHEMA_VERSION: 1;
export const STRATEGY_TRIAL_LEDGER_MIN_TRIALS: 2;
export const STRATEGY_TRIAL_LEDGER_MIN_OBSERVATIONS: 20;
export function validateStrategyTrialLedger(input: unknown): ValidatedStrategyTrialLedger;
