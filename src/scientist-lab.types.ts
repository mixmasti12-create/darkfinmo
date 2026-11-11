import type { ExperimentRecord } from "./ml-workbench.types";

export interface ScientistEvidence {
  id: string;
  source: string;
  label: string;
  value: string;
  sampleSize?: number;
}

export interface ScientistObservation {
  id: string;
  category: "data-quality" | "association" | "model-evaluation" | "context";
  title: string;
  detail: string;
  evidenceIds: string[];
}

export interface ScientistHypothesis {
  id: string;
  statement: string;
  evidenceIds: string[];
  suggestedTest: string;
  caveat: string;
}

export interface ScientistExperimentSummary {
  id: number;
  runAt: string;
  sourceFile: string;
  task: string;
  model: string;
  targetColumn: string;
  featureColumns: string[];
  splitMethod: string;
  trainCount: number;
  testCount: number;
  metrics: Record<string, unknown> | Array<Record<string, unknown>>;
  baselineMetrics: Record<string, unknown> | null;
  beatsBaseline: boolean | null;
  bestByMae: string | null;
}

export interface ScientistReport {
  engine: string;
  version: string;
  generatedAt: string;
  researchQuestion: string;
  dataset: {
    fileName: string;
    rows: number;
    columns: number;
    delimiter: string;
    hasHeader: boolean;
    schema: Array<{
      name: string;
      type: string;
      missingCount: number;
      uniqueCount: number;
      outlierCount: number;
      isConstant: boolean;
    }>;
  };
  observations: ScientistObservation[];
  hypotheses: ScientistHypothesis[];
  experiments: ScientistExperimentSummary[];
  recommendations: string[];
  limitations: string[];
  evidence: ScientistEvidence[];
}

export type ScientistExperimentInput = ExperimentRecord;
