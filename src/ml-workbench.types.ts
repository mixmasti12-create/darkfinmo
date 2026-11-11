import type { ParsedDataset } from "./data-studio.types";

export type MlMode = "regression" | "classification" | "forecast";
export type SplitMethod = "chronological" | "random";

export interface MlOptions {
  mode: MlMode;
  targetColumn: string;
  featureColumns?: string[];
  splitMethod?: SplitMethod;
  testFraction?: number;
  seed?: number;
  timeColumn?: string;
  forecastHorizon?: number;
}

export interface MlSplit {
  method: string;
  trainCount: number;
  testCount: number;
  excludedTargetRows: number;
  trainEndRowIndex?: number;
  testStartRowIndex?: number;
  evaluatedTestCount?: number;
  unseenTestClassCount?: number;
}

export interface MlPreprocessing {
  featureNames: string[];
  featureMeans: number[];
  featureScales: number[];
  fitRows: number;
  fitOn: "training-only";
}

export interface RegressionMetrics {
  mae: number;
  rmse: number;
  r2: number | null;
}

export interface ClassificationMetrics {
  accuracy: number;
  balancedAccuracy: number;
  macroF1: number;
  logLoss: number;
  brierScore: number;
}

export interface ForecastMetrics {
  mae: number;
  rmse: number;
  mase: number | null;
}

export interface RegressionPrediction {
  rowIndex: number;
  actual: number;
  predicted: number;
  baseline: number;
}

export interface ClassificationPrediction {
  rowIndex: number;
  actual: string;
  predicted: string;
  probabilities: Record<string, number>;
}

export interface ForecastPrediction {
  rowIndex: number;
  originRowIndex: number;
  historyEndRowIndex: number;
  horizon: number;
  actual: number;
  naive: number;
  movingAverage: number;
  drift: number;
}

export interface RegressionResult {
  task: "regression";
  model: string;
  baseline: string;
  metrics: RegressionMetrics;
  baselineMetrics: RegressionMetrics;
  beatsBaseline: boolean;
  split: MlSplit;
  preprocessing: MlPreprocessing;
  predictions: RegressionPrediction[];
  warnings: string[];
  config: Record<string, unknown>;
}

export interface ClassificationResult {
  task: "classification";
  model: string;
  baseline: string;
  classes: string[];
  metrics: ClassificationMetrics;
  baselineMetrics: ClassificationMetrics;
  beatsBaseline: boolean;
  split: MlSplit;
  preprocessing: MlPreprocessing;
  confusionMatrix: { labels: string[]; matrix: number[][] };
  predictions: ClassificationPrediction[];
  warnings: string[];
  config: Record<string, unknown>;
}

export interface ForecastHorizonMetric {
  horizon: number;
  forecastCount: number;
  metrics: ForecastMetrics;
}

export interface ForecastMethodResult {
  name: string;
  metrics: ForecastMetrics;
  horizonMetrics: ForecastHorizonMetric[];
  predictions: ForecastPrediction[];
}

export interface ForecastResult {
  task: "forecast";
  methods: ForecastMethodResult[];
  bestByMae: string;
  bestByMaeByHorizon: Array<{ horizon: number; method: string; mae: number; forecastCount: number }>;
  forecastHorizon: number;
  originCount: number;
  split: MlSplit;
  warnings: string[];
  config: Record<string, unknown>;
}

export type MlResult = RegressionResult | ClassificationResult | ForecastResult;

export interface MlWorkerRequest {
  id: number;
  dataset: ParsedDataset;
  options: MlOptions;
}

export type MlWorkerResponse =
  | { id: number; ok: true; result: MlResult }
  | { id: number; ok: false; error: string };

export interface ExperimentRecord {
  id: number;
  runAt: string;
  sourceFile: string;
  rowCount: number;
  columnCount: number;
  result: MlResult;
}
