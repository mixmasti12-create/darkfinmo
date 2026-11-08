export interface TabularColumn { key: string; name: string; index: number }
export interface ParsedTabularDataset {
  headers: string[];
  columns: TabularColumn[];
  rows: string[][];
  rowCount: number;
  columnCount: number;
  delimiter: string;
  byteLength: number;
  duplicateHeaders: string[];
}
export declare function parseTabularCsv(input: string | Uint8Array | ArrayBuffer, options?: Record<string, unknown>): ParsedTabularDataset;
export declare const TABULAR_CSV_LIMITS: Readonly<{ maxBytes: number; maxRows: number; maxColumns: number; maxCellLength: number }>;
