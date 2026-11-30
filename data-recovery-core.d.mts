export interface DataRecoveryDotRecord {
  schemaVersion: number;
  source: { id: string; name: string; url: string; mode: "public_websocket"; authentication: "not_required"; usageScope: "personal_research_only" };
  symbol: "BTC/USD" | "ETH/USD";
  exchange: "KRAKEN";
  currency: "USD";
  eventType: "trade";
  providerTradeId: string;
  side: "buy" | "sell";
  orderType: "limit" | "market" | null;
  price: number;
  quantity: number;
  sourceTimestamp: string;
  sourceTimestampOriginal: string;
  sourceTimestampType: "provider_event_timestamp";
  retrievedAt: string;
  receivedAt: string;
  quality: { status: "accepted"; ageMs: number; checks: string[] };
  dotId: string;
  contentHash: string;
  identityKey: string;
}
export interface DataRecoveryMinuteBar {
  timestamp: string; symbol: string; exchange: "KRAKEN";
  open: number; high: number; low: number; close: number; volume: number;
  quoteVolume: number; tradeCount: number; firstSourceTimestamp: string; lastSourceTimestamp: string;
}
export interface DataRecoveryAgent { id: string; name: string; status: string; detail: string }
export interface DataRecoveryHistoricalTrade {
  schemaVersion: number;
  source: { id: "kraken-spot-public-rest-trades"; name: string; url: string; mode: "public_rest_history"; authentication: "not_required"; usageScope: "personal_research_only"; pageCursor: string; pageNextCursor: string; rowIndex: number };
  symbol: "BTC/USD" | "ETH/USD";
  exchange: "KRAKEN";
  currency: "USD";
  eventType: "historical_trade";
  providerTradeId: string | null;
  providerTradeIdStatus: "provided_by_endpoint" | "not_provided_by_endpoint";
  side: "buy" | "sell";
  orderType: "limit" | "market";
  price: number;
  quantity: number;
  sourceTimestamp: string;
  sourceTimestampOriginal: string;
  sourceTimestampNanoseconds: string;
  sourceTimestampType: "provider_trade_timestamp_unix_seconds";
  retrievedAt: string;
  receivedAt: string;
  dotId: string;
  contentHash: string;
  identityKey: string;
  quality: { status: "accepted"; checks: string[] };
}
export const KRAKEN_PUBLIC_REST_TRADES_URL: string;
export const KRAKEN_PUBLIC_REST_TRADES_DOCS: string;
export function normalizeKrakenHistoricalTradesResponse(payload: unknown, options: {
  symbol: string; pageCursor: string; now?: number; crypto?: Crypto;
}): Promise<{
  symbol: string; exchange: "KRAKEN"; pageCursor: string; nextCursor: string; retrievedAt: string;
  receivedRows: number; trades: DataRecoveryHistoricalTrade[]; cursorAdvanced: boolean;
  providerTradeIdAvailable: boolean; tradesWithProviderTradeId: number; sourceCoverage: string; limitations: string[];
}>;
export interface DataRecoveryHistoricalCandle {
  schemaVersion: number;
  source: { id: "kraken-spot-public-rest-ohlc"; name: string; url: string; mode: "public_rest"; authentication: "not_required"; usageScope: "personal_research_only" };
  symbol: "BTC/USD" | "ETH/USD";
  exchange: "KRAKEN";
  currency: "USD";
  eventType: "historical_ohlc_candle";
  intervalMinutes: number;
  sourceTimestamp: string;
  sourceTimestampOriginal: string;
  sourceTimestampType: "provider_interval_start_epoch_seconds";
  isCommitted: true;
  open: number; high: number; low: number; close: number; vwap: number; volume: number; tradeCount: number;
  retrievedAt: string; receivedAt: string;
  dotId: string; contentHash: string; identityKey: string;
  quality: { status: "accepted"; checks: string[] };
}
export const KRAKEN_PUBLIC_REST_OHLC_URL: string;
export const KRAKEN_PUBLIC_REST_TRADES_URL: string;
export const KRAKEN_PUBLIC_REST_TRADES_DOCS: string;
export const KRAKEN_PUBLIC_REST_OHLC_DOCS: string;
export const KRAKEN_HISTORICAL_ARCHIVE_DOCS: string;
export const DATA_RECOVERY_SUPPORTED_INTERVALS: readonly number[];
export function normalizeKrakenOhlcResponse(payload: unknown, options: {
  symbol: string; intervalMinutes: number; now?: number; crypto?: Crypto;
}): Promise<{
  symbol: string; exchange: "KRAKEN"; intervalMinutes: number; retrievedAt: string;
  responseRows: number; committedRows: number; excludedOpenCandleRows: 1;
  latestCommittedTimestamp: string | null;
  candles: DataRecoveryHistoricalCandle[];
  sourceCoverage: "latest_720_response_window_only";
  limitations: string[];
}>;
export function exportKrakenHistoricalOhlcCsv(candles: readonly DataRecoveryHistoricalCandle[]): {
  csv: string; symbol: string; intervalMinutes: number; rows: number; firstTimestamp: string; lastTimestamp: string;
};
export const DATA_RECOVERY_SCHEMA_VERSION: number;
export const KRAKEN_PUBLIC_WS_URL: string;
export const KRAKEN_PUBLIC_WS_DOCS: string;
export const KRAKEN_API_GUIDE: string;
export const KRAKEN_TERMS_URL: string;
export const DATA_RECOVERY_SUPPORTED_SYMBOLS: readonly string[];
export const DATA_RECOVERY_LIMITS: Readonly<{ maximumStoredRecords: number; maximumSourceAgeMs: number; maximumFutureSkewMs: number; maximumMinuteBars: number; maximumHistoricalCandles: number; maximumHistoricalTrades: number; maximumTradePagesPerSession: number }>;
export function normalizeKrakenTrade(trade: unknown, options?: { now?: number }): Omit<DataRecoveryDotRecord, "dotId" | "contentHash" | "identityKey">;
export function createDotRecord(trade: unknown, options?: { now?: number; crypto?: Crypto }): Promise<DataRecoveryDotRecord>;
export function deduplicateDotRecords(records: readonly DataRecoveryDotRecord[]): { records: DataRecoveryDotRecord[]; duplicates: number };
export function buildMinuteBars(records: readonly (DataRecoveryDotRecord | DataRecoveryHistoricalTrade)[]): DataRecoveryMinuteBar[];
export function exportMinuteBarsCsv(records: readonly (DataRecoveryDotRecord | DataRecoveryHistoricalTrade)[]): { csv: string; bars: DataRecoveryMinuteBar[]; instrumentCount: number; droppedSingleBarInstruments: number };
export function assessDataRecoveryAgents(records: readonly DataRecoveryDotRecord[], options?: { now?: number; rejectedCount?: number; historicalCandleCount?: number; historicalTradeCount?: number; connectionStatus?: string }): {
  connectionStatus: string; observations: number; duplicateIds: number; rejected: number; minuteBars: number; historicalCandleCount: number; historicalTradeCount: number; instrumentCount: number;
  latestSourceTimestamp: string | null; latestReceivedAt: string | null; ageMs: number | null; freshness: string;
  agents: DataRecoveryAgent[]; forecastStatus: "abstain"; forecastGenerated: false;
};
