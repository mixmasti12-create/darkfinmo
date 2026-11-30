export const DATA_RECOVERY_SCHEMA_VERSION = 1;
export const KRAKEN_PUBLIC_WS_URL = "wss://ws.kraken.com/v2";
export const KRAKEN_PUBLIC_WS_DOCS = "https://docs.kraken.com/api/docs/websocket-v2/trade";
export const KRAKEN_API_GUIDE = "https://docs-legacy.kraken.com/api/docs/guides/global-intro/";
export const KRAKEN_TERMS_URL = "https://www.kraken.com/legal/global-terms";
export const DATA_RECOVERY_SUPPORTED_SYMBOLS = Object.freeze(["BTC/USD", "ETH/USD"]);
export const DATA_RECOVERY_LIMITS = Object.freeze({
  maximumStoredRecords: 5_000,
  maximumSourceAgeMs: 120_000,
  maximumFutureSkewMs: 30_000,
  maximumMinuteBars: 20_000,
});

const SOURCE_ID = "kraken-spot-public-websocket-v2";
const SOURCE_NAME = "Kraken Spot public trade feed";
const SYMBOLS = new Set(DATA_RECOVERY_SUPPORTED_SYMBOLS);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function finitePositive(value, field) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw fail("invalid_trade_" + field, "The provider trade has an invalid " + field + ".");
  }
  return number;
}

function isoTimestamp(value) {
  if (typeof value !== "string" || value.length > 64) {
    throw fail("invalid_trade_timestamp", "The provider trade has no supported ISO timestamp.");
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
    throw fail("invalid_trade_timestamp", "The provider trade timestamp is not a valid date.");
  }
  return { raw: value, milliseconds, iso: new Date(milliseconds).toISOString() };
}

export function normalizeKrakenTrade(trade, options = {}) {
  if (!trade || typeof trade !== "object" || Array.isArray(trade)) {
    throw fail("invalid_trade_payload", "The provider trade must be an object.");
  }
  const symbol = typeof trade.symbol === "string" ? trade.symbol.trim().toUpperCase() : "";
  if (!SYMBOLS.has(symbol)) {
    throw fail("unsupported_trade_symbol", "Only BTC/USD and ETH/USD are enabled in this personal-research collector.");
  }
  const timestamp = isoTimestamp(trade.timestamp);
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  if (timestamp.milliseconds - now > DATA_RECOVERY_LIMITS.maximumFutureSkewMs) {
    throw fail("future_trade_timestamp", "The provider timestamp is too far in the future; the event was rejected.");
  }
  if (now - timestamp.milliseconds > DATA_RECOVERY_LIMITS.maximumSourceAgeMs) {
    throw fail("stale_trade_event", "The provider event is older than the capture freshness limit; it was not accepted as live.");
  }
  const tradeId = String(trade.trade_id ?? "").trim();
  if (!/^\d{1,32}$/.test(tradeId)) {
    throw fail("invalid_trade_id", "The provider trade identifier is missing or invalid.");
  }
  const side = String(trade.side ?? "").trim().toLowerCase();
  if (side !== "buy" && side !== "sell") {
    throw fail("invalid_trade_side", "The provider trade side is not recognized.");
  }
  const orderType = String(trade.ord_type ?? "").trim().toLowerCase();
  if (orderType && orderType !== "limit" && orderType !== "market") {
    throw fail("invalid_trade_order_type", "The provider trade order type is not recognized.");
  }
  const price = finitePositive(trade.price, "price");
  const quantity = finitePositive(trade.qty, "quantity");
  const receivedAt = new Date(now).toISOString();
  return {
    schemaVersion: DATA_RECOVERY_SCHEMA_VERSION,
    source: {
      id: SOURCE_ID,
      name: SOURCE_NAME,
      url: KRAKEN_PUBLIC_WS_DOCS,
      mode: "public_websocket",
      authentication: "not_required",
      usageScope: "personal_research_only",
    },
    symbol,
    exchange: "KRAKEN",
    currency: "USD",
    eventType: "trade",
    providerTradeId: tradeId,
    side,
    orderType: orderType || null,
    price,
    quantity,
    sourceTimestamp: timestamp.iso,
    sourceTimestampOriginal: timestamp.raw,
    sourceTimestampType: "provider_event_timestamp",
    retrievedAt: receivedAt,
    receivedAt,
    quality: {
      status: "accepted",
      ageMs: Math.max(0, now - timestamp.milliseconds),
      checks: ["valid_symbol", "positive_price", "positive_quantity", "valid_side", "valid_provider_timestamp", "fresh_event"],
    },
  };
}

async function sha256Hex(text, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw fail("dot_hash_unavailable", "SHA-256 is unavailable in this browser; the observation was not stored without its dot fingerprint.");
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (part) => part.toString(16).padStart(2, "0")).join("");
}

export async function createDotRecord(trade, options = {}) {
  const normalized = normalizeKrakenTrade(trade, options);
  const identity = JSON.stringify([
    normalized.source.id,
    normalized.symbol,
    normalized.providerTradeId,
    normalized.sourceTimestampOriginal,
    normalized.price,
    normalized.quantity,
    normalized.side,
  ]);
  const digest = await sha256Hex(identity, options.crypto ?? globalThis.crypto);
  return Object.freeze({
    ...normalized,
    dotId: "DFM.DOT.v1." + digest.slice(0, 32),
    contentHash: "sha256:" + digest,
    identityKey: SOURCE_ID + ":" + normalized.symbol + ":" + normalized.providerTradeId,
  });
}

export function deduplicateDotRecords(records) {
  const byId = new Map();
  let duplicates = 0;
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || typeof record.dotId !== "string") continue;
    if (byId.has(record.dotId)) {
      duplicates += 1;
      continue;
    }
    byId.set(record.dotId, record);
  }
  const unique = [...byId.values()].sort((left, right) =>
    Date.parse(left.sourceTimestamp) - Date.parse(right.sourceTimestamp) ||
    String(left.dotId).localeCompare(String(right.dotId))
  );
  return { records: unique, duplicates };
}

export function buildMinuteBars(records) {
  const valid = (Array.isArray(records) ? records : []).filter((record) =>
    record &&
    SYMBOLS.has(record.symbol) &&
    Number.isFinite(Date.parse(record.sourceTimestamp)) &&
    Number.isFinite(record.price) && record.price > 0 &&
    Number.isFinite(record.quantity) && record.quantity > 0
  );
  const ordered = [...valid].sort((left, right) =>
    Date.parse(left.sourceTimestamp) - Date.parse(right.sourceTimestamp)
  );
  const bars = new Map();
  for (const record of ordered) {
    const sourceMs = Date.parse(record.sourceTimestamp);
    const minuteStart = Math.floor(sourceMs / 60_000) * 60_000;
    const symbol = record.symbol.replace("/", "-");
    const key = symbol + ":" + minuteStart;
    const current = bars.get(key);
    if (!current) {
      bars.set(key, {
        timestamp: new Date(minuteStart).toISOString(),
        symbol,
        exchange: "KRAKEN",
        open: record.price,
        high: record.price,
        low: record.price,
        close: record.price,
        volume: record.quantity,
        quoteVolume: record.price * record.quantity,
        tradeCount: 1,
        firstSourceTimestamp: record.sourceTimestamp,
        lastSourceTimestamp: record.sourceTimestamp,
      });
      continue;
    }
    current.high = Math.max(current.high, record.price);
    current.low = Math.min(current.low, record.price);
    current.close = record.price;
    current.volume += record.quantity;
    current.quoteVolume += record.price * record.quantity;
    current.tradeCount += 1;
    current.lastSourceTimestamp = record.sourceTimestamp;
  }
  return [...bars.values()]
    .sort((left, right) => left.symbol.localeCompare(right.symbol) || left.timestamp.localeCompare(right.timestamp))
    .slice(-DATA_RECOVERY_LIMITS.maximumMinuteBars);
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function exportMinuteBarsCsv(records) {
  const allBars = buildMinuteBars(records);
  const counts = new Map();
  for (const bar of allBars) counts.set(bar.symbol, (counts.get(bar.symbol) ?? 0) + 1);
  const eligible = new Set([...counts.entries()].filter(([, count]) => count >= 2).map(([symbol]) => symbol));
  const bars = allBars.filter((bar) => eligible.has(bar.symbol));
  const header = "timestamp,symbol,exchange,open,high,low,close,volume";
  const rows = bars.map((bar) => [
    bar.timestamp,
    bar.symbol,
    bar.exchange,
    bar.open,
    bar.high,
    bar.low,
    bar.close,
    bar.volume,
  ].map(csvCell).join(","));
  return {
    csv: header + "\n" + rows.join("\n") + (rows.length ? "\n" : ""),
    bars,
    instrumentCount: eligible.size,
    droppedSingleBarInstruments: counts.size - eligible.size,
  };
}

export function assessDataRecoveryAgents(records, options = {}) {
  const items = Array.isArray(records) ? records : [];
  const deduped = deduplicateDotRecords(items);
  const unique = deduped.records;
  const bars = buildMinuteBars(unique);
  const last = unique.at(-1) ?? null;
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const ageMs = last ? Math.max(0, now - Date.parse(last.sourceTimestamp)) : null;
  const freshness = ageMs === null ? "no_observations" : ageMs <= 15_000 ? "fresh" : ageMs <= 120_000 ? "delayed" : "stale";
  const bySymbol = new Map();
  for (const record of unique) {
    if (!bySymbol.has(record.symbol)) bySymbol.set(record.symbol, []);
    bySymbol.get(record.symbol).push(record);
  }
  const rejected = Number.isFinite(options.rejectedCount) ? Math.max(0, options.rejectedCount) : 0;
  const socket = options.connectionStatus || "stopped";
  const agents = [
    {
      id: "source-scout",
      name: "Source Scout",
      status: socket === "connected" ? "active" : socket === "connecting" ? "working" : "idle",
      detail: "Kraken public spot trade feed · BTC/USD and ETH/USD · no API key.",
    },
    {
      id: "collection-operator",
      name: "Collection Operator",
      status: unique.length ? "active" : "waiting",
      detail: unique.length + " unique observation(s) captured in this browser.",
    },
    {
      id: "provenance-clerk",
      name: "Provenance & Dot Ledger",
      status: unique.length ? "verified_structure" : "waiting",
      detail: "Each accepted event has a stable dot ID, SHA-256 fingerprint, provider timestamp and local receipt timestamp.",
    },
    {
      id: "integrity-auditor",
      name: "Integrity Auditor",
      status: rejected > 0 || deduped.duplicates > 0 ? "review" : unique.length ? "active" : "waiting",
      detail: rejected + " rejected event(s), " + deduped.duplicates + " duplicate record(s) ignored.",
    },
    {
      id: "research-analyst",
      name: "Research Analyst",
      status: bars.length >= 2 ? "ready_for_review" : "collecting",
      detail: bars.length + " one-minute bar(s) reconstructed from provider-timestamped trades. No gap filling or price interpolation.",
    },
    {
      id: "forecast-gatekeeper",
      name: "Forecast Gatekeeper",
      status: "blocked",
      detail: "A live capture is not forecast validation. Existing non-overlapping UP/DOWN/HOLD evidence, holdout and benchmark gates remain mandatory.",
    },
    {
      id: "rights-steward",
      name: "Rights Steward",
      status: "personal_only",
      detail: "Local personal research only. No third-party display, redistribution, public feed, or commercial use is enabled by this collector.",
    },
  ];
  return {
    connectionStatus: socket,
    observations: unique.length,
    duplicateIds: deduped.duplicates,
    rejected,
    minuteBars: bars.length,
    instrumentCount: bySymbol.size,
    latestSourceTimestamp: last?.sourceTimestamp ?? null,
    latestReceivedAt: last?.receivedAt ?? null,
    ageMs,
    freshness,
    agents,
    forecastStatus: "abstain",
    forecastGenerated: false,
  };
}
