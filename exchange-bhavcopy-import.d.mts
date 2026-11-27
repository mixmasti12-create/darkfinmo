export type ExchangeBhavcopyVenue = "NSE" | "BSE";
export interface ExchangeBhavcopyInputFile {
  fileName: string;
  text: string;
}
export interface ExchangeBhavcopyImport {
  csv: string;
  exchange: ExchangeBhavcopyVenue;
  fileCount: number;
  inputRows: number;
  importedRows: number;
  instrumentCount: number;
  firstDate: string;
  lastDate: string;
  skippedNonCashRows: number;
  skippedNonStockRows: number;
  skippedUnsupportedSeriesRows: number;
  skippedUnpricedRows: number;
  droppedSingleObservationSymbols: number;
  sourceStatus: "user_supplied_unverified";
  rightsStatus: "user_supplied_rights_unverified";
  limitations: string[];
}
export const EXCHANGE_BHAVCOPY_LIMITS: Readonly<{
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  maxRowsPerFile: number;
  maxImportedRows: number;
}>;
export function normalizeExchangeBhavcopyFiles(
  inputFiles: readonly ExchangeBhavcopyInputFile[],
  exchange: ExchangeBhavcopyVenue,
): ExchangeBhavcopyImport;
