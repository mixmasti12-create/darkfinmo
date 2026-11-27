export type SupportedReferenceExchange = "NSE" | "BSE" | "NASDAQ" | "NYSE" | "NYSE_ARCA";
export interface InstrumentReferenceRecord {
  key: string;
  exchange: SupportedReferenceExchange;
  symbol: string;
  name: string | null;
  isin: string | null;
  series: string | null;
  scripCode: string | null;
  marketCategory: string | null;
  securityType: string | null;
  assetClass: "equity" | "etf" | null;
  isEtf: boolean | null;
  isTestIssue: boolean | null;
  financialStatus: string | null;
  roundLotSize: number | null;
  tickSize: number | null;
  listingExchangeCode: string | null;
  mappingStatus: "user_supplied_reference_unverified";
  exchangeIdentityStatus: "file_exchange_code_matched" | "user_selected_exchange_unverified";
  sourceVerified: false;
}
export interface InstrumentReferenceImport {
  schemaVersion: number;
  contentHash: string;
  exchange: SupportedReferenceExchange;
  sourceFileName: string;
  sourceReference: string | null;
  sourceStatus: "user_supplied_unverified";
  rightsStatus: "user_supplied_rights_unverified";
  sourceVerified: false;
  fileBytes: number;
  rowCount: number;
  ignoredFooterRows: number;
  ignoredOtherExchangeRows: number;
  ignoredBlankSymbolRows: number;
  invalidIsinCount: number;
  delimiter: string;
  fileCreationTime: { raw: string; format: string } | null;
  records: InstrumentReferenceRecord[];
  limitations: string[];
  warnings: string[];
}
export const INSTRUMENT_REFERENCE_SCHEMA_VERSION: number;
export const INSTRUMENT_REFERENCE_MAX_BYTES: number;
export const INSTRUMENT_REFERENCE_MAX_ROWS: number;
export const SUPPORTED_REFERENCE_EXCHANGES: readonly SupportedReferenceExchange[];
export function parseInstrumentReferenceFile(
  text: string,
  options?: {
    exchange?: SupportedReferenceExchange | string;
    sourceFileName?: string;
    sourceReference?: string;
    crypto?: { subtle?: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> } } | null;
  }
): Promise<InstrumentReferenceImport>;
