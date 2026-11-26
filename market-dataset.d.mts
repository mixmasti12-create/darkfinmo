export type DatasetRightsClaim =
  | "unknown_unverified"
  | "personal_noncommercial_declared"
  | "internal_research_declared"
  | "derived_outputs_declared"
  | "public_display_permission_claimed"
  | "public_redistribution_permission_claimed";
export interface DatasetSourceDeclaration {
  name: string;
  reference: string | null;
  rightsClaim: DatasetRightsClaim;
  rightsEvidenceReference: string | null;
  declarationStatus: "not_declared" | "user_declared_unverified";
  rightsStatus: "user_supplied_rights_unverified";
  sourceVerified: false;
}
export type DatasetAdjustmentTreatment =
  | "unknown_unverified"
  | "raw_unadjusted"
  | "split_adjusted"
  | "dividend_adjusted"
  | "split_and_dividend_adjusted"
  | "total_return_adjusted"
  | "provider_adjusted_unspecified"
  | "not_applicable";
export interface DatasetOhlcvBar {
  symbol: string;
  exchange: string | null;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}
export interface DatasetManifestInstrument {
  symbol: string;
  exchange: string | null;
  count: number;
  firstTimestamp: string;
  lastTimestamp: string;
  instrumentId: string | null;
  mappingStatus: "reference_match_unverified" | "unresolved";
  metadataStatus: string;
  sourceVerified: false;
}
export interface MarketDatasetManifest {
  schemaVersion: number;
  canonicalization: string;
  hashAlgorithm: "SHA-256";
  contentHash: string;
  rowCount: number;
  instrumentCount: number;
  firstTimestamp: string;
  lastTimestamp: string;
  interval: { value: string | null; status: "not_declared" | "user_declared_unverified" };
  adjustment: {
    treatment: DatasetAdjustmentTreatment;
    declarationStatus: "not_declared" | "user_declared_unverified";
  };
  adjustmentEvents: DatasetAdjustmentEvent[];
  instruments: DatasetManifestInstrument[];
  instrumentSummariesIncluded: number;
  instrumentSummaryTruncated: boolean;
  source: {
    type: "user_supplied_csv";
    verificationStatus: "user_supplied_unverified";
    sourceVerified: false;
    rightsStatus: "user_supplied_rights_unverified";
    declaration: DatasetSourceDeclaration;
  };
  quality: {
    ohlcValidation: "passed";
    chronologicalValidation: "passed_per_symbol_and_exchange";
    duplicateBarCount: 0;
    timestamps: "normalized_to_utc_from_explicit_timezones";
    volume: "validated_non_negative_or_null";
    actionability: "descriptive_only";
  };
  limitations: string[];
}
export interface DatasetCryptoProvider {
  subtle?: {
    digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
  };
}
export const MARKET_DATASET_MANIFEST_SCHEMA_VERSION: number;
export const MARKET_DATASET_CANONICALIZATION: string;
export const MARKET_DATASET_ADJUSTMENT_TREATMENTS: readonly DatasetAdjustmentTreatment[];
export const MARKET_DATASET_SOURCE_RIGHTS_CLAIMS: readonly DatasetRightsClaim[];
export const MAX_DATASET_ROWS: number;
export interface DatasetAdjustmentEvent {
  eventId: string;
  symbol: string;
  exchange: string | null;
  exDate: string;
  type: "split" | "cash_dividend";
  priceFactor: number;
  quantityFactor: number;
  affectedRows: number;
  sourceStatus: "user_supplied_unverified";
  formula: string;
  source: { name: string; reference: string; url: string | null; verificationStatus: "user_supplied_unverified" };
  newShares?: number;
  oldShares?: number;
  cashDividendPerShare?: number;
  currency?: string;
  referenceClose?: number;
  referenceCloseTimestamp?: string;
}
export function createMarketDatasetManifest(
  bars: readonly DatasetOhlcvBar[],
  options?: { interval?: string | null; adjustmentTreatment?: DatasetAdjustmentTreatment; adjustmentEvents?: readonly DatasetAdjustmentEvent[]; sourceDeclaration?: Partial<Pick<DatasetSourceDeclaration, "name" | "reference" | "rightsClaim" | "rightsEvidenceReference">>; crypto?: DatasetCryptoProvider | null }
): Promise<MarketDatasetManifest>;
