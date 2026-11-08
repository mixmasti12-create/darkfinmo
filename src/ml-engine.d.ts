import type { ParsedDataset } from "./data-studio.types";
import type { MlOptions, MlResult } from "./ml-workbench.types";

export const ML_LIMITS: Readonly<{
  maxRows: number;
  maxFeatures: number;
  maxClasses: number;
  minRows: number;
  minTrainRows: number;
  minTestRows: number;
}>;

export function runMlTask(dataset: ParsedDataset, options: MlOptions): MlResult;
export function runRegression(dataset: ParsedDataset, options: MlOptions): Extract<MlResult, { task: "regression" }>;
export function runClassification(dataset: ParsedDataset, options: MlOptions): Extract<MlResult, { task: "classification" }>;
export function runForecast(dataset: ParsedDataset, options: MlOptions): Extract<MlResult, { task: "forecast" }>;
