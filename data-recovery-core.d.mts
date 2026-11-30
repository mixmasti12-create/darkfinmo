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
export const DATA_RECOVERY_SCHEMA_VERSION: number;
export const KRAKEN_PUBLIC_WS_URL: string;
export const KRAKEN_PUBLIC_WS_DOCS: string;
export const KRAKEN_API_GUIDE: string;
export const KRAKEN_TERMS_URL: string;
export const DATA_RECOVERY_SUPPORTED_SYMBOLS: readonly string[];
export const DATA_RECOVERY_LIMITS: Readonly<{ maximumStoredRecords: number; maximumSourceAgeMs: number; maximumFutureSkewMs: number; maximumMinuteBars: number }>;
export function normalizeKrakenTrade(trade: unknown, options?: { now?: number }): Omit<DataRecoveryDotRecord, "dotId" | "contentHash" | "identityKey">;
export function createDotRecord(trade: unknown, options?: { now?: number; crypto?: Crypto }): Promise<DataRecoveryDotRecord>;
export function deduplicateDotRecords(records: readonly DataRecoveryDotRecord[]): { records: DataRecoveryDotRecord[]; duplicates: number };
export function buildMinuteBars(records: readonly DataRecoveryDotRecord[]): DataRecoveryMinuteBar[];
export function exportMinuteBarsCsv(records: readonly DataRecoveryDotRecord[]): { csv: string; bars: DataRecoveryMinuteBar[]; instrumentCount: number; droppedSingleBarInstruments: number };
export function assessDataRecoveryAgents(records: readonly DataRecoveryDotRecord[], options?: { now?: number; rejectedCount?: number; connectionStatus?: string }): {
  connectionStatus: string; observations: number; duplicateIds: number; rejected: number; minuteBars: number; instrumentCount: number;
  latestSourceTimestamp: string | null; latestReceivedAt: string | null; ageMs: number | null; freshness: string;
  agents: DataRecoveryAgent[]; forecastStatus: "abstain"; forecastGenerated: false;
};
