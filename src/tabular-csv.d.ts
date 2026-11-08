import type { ParsedDataset } from "./data-studio.types";

export const CSV_LIMITS: Readonly<{
  maxBytes: number;
  maxRows: number;
  maxColumns: number;
  maxCells: number;
}>;

export function detectDelimiter(text: string): string;
export function parseCsv(
  input: string,
  options?: {
    delimiter?: string;
    hasHeader?: boolean;
    maxRows?: number;
    maxColumns?: number;
    maxCells?: number;
  },
): ParsedDataset;
