import type { ParsedTabularDataset } from "./tabular-csv.mjs";
export interface DatasetColumnProfile {
  key: string; name: string; index: number; inferredType: "empty" | "numeric" | "date" | "boolean" | "categorical" | "text";
  nonEmptyCount: number; missingCount: number; distinctCount: number; numericParseFailures: number; outlierCount: number;
}
export interface DatasetProfile {
  rowCount: number; columnCount: number; columns: DatasetColumnProfile[];
  quality: { missingCells: number; duplicateRows: number; duplicateHeaders: string[]; constantColumns: string[]; numericParseFailures: number; potentialOutliers: number };
  fingerprint: string; fingerprintMethod: string;
}
export declare function profileDataset(dataset: ParsedTabularDataset): DatasetProfile;
