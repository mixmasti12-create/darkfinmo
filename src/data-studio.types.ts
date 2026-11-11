export type ColumnType = "number" | "boolean" | "date" | "text" | "mixed" | "empty";
export type ChartType = "line" | "bar" | "histogram" | "scatter";

export interface ParsedDataset {
  headers: string[];
  headerLabels: string[];
  rows: string[][];
  rowCount: number;
  columnCount: number;
  cellCount: number;
  delimiter: string;
  hasHeader: boolean;
  duplicateRows: number;
  duplicateHeaderCount: number;
  skippedBlankRows: number;
  shortRows: number;
  expandedRows: number;
  warnings: string[];
}

export interface ColumnProfile {
  index: number;
  name: string;
  type: ColumnType;
  nonEmptyCount: number;
  missingCount: number;
  invalidCount: number;
  uniqueCount: number;
  isConstant: boolean;
  outlierCount: number;
}

export interface DatasetProfile {
  rowCount: number;
  columnCount: number;
  missingCellCount: number;
  duplicateRowCount: number;
  duplicateHeaderCount: number;
  columns: ColumnProfile[];
  warnings: string[];
}

export interface NumericColumnStats {
  name: string;
  count: number;
  missingCount: number;
  invalidCount: number;
  mean: number | null;
  median: number | null;
  sampleStdDev: number | null;
  min: number | null;
  q1: number | null;
  q3: number | null;
  max: number | null;
}

export interface CategoryFrequency {
  value: string;
  count: number;
}

export interface CategoricalColumnStats {
  name: string;
  type: ColumnType;
  count: number;
  uniqueCount: number;
  frequencies: CategoryFrequency[];
}

export interface DatasetStats {
  numericColumns: NumericColumnStats[];
  categoricalColumns: CategoricalColumnStats[];
}

export interface CorrelationPair {
  xName: string;
  yName: string;
  correlation: number | null;
  nPairs: number;
  warning: string | null;
}

export interface AnalysisResult {
  dataset: ParsedDataset;
  profile: DatasetProfile;
  stats: DatasetStats;
  correlations: CorrelationPair[];
  fileName: string;
  fileSize: number;
}

export interface WorkerRequest {
  id: number;
  file: File;
  delimiter: string;
  hasHeader: boolean;
}

export type WorkerResponse =
  | { id: number; ok: true; result: AnalysisResult }
  | { id: number; ok: false; error: string };
