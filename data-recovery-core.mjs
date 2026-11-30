export const DATA_RECOVERY_SCHEMA_VERSION = 1;
export const KRAKEN_PUBLIC_WS_URL = "wss://ws.kraken.com/v2";
export const KRAKEN_PUBLIC_REST_OHLC_URL = "https://api.kraken.com/0/public/OHLC";
export const KRAKEN_PUBLIC_REST_TRADES_URL = "https://api.kraken.com/0/public/Trades";
export const KRAKEN_PUBLIC_REST_TRADES_DOCS = "https://docs.kraken.com/api-reference/market-data/get-recent-trades";
export const KRAKEN_PUBLIC_REST_OHLC_DOCS = "https://docs.kraken.com/api-reference/market-data/get-ohlc-data";
export const KRAKEN_HISTORICAL_ARCHIVE_DOCS = "https://support.kraken.com/articles/360047124832-downloadable-historical-ohlcvt-open-high-low-close-volume-trades-data";
export const DATA_RECOVERY_SUPPORTED_INTERVALS = Object.freeze([1, 5, 15, 30, 60, 240, 1440, 10080, 21600]);
export const KRAKEN_PUBLIC_WS_DOCS = "https://docs.kraken.com/api/docs/websocket-v2/trade";
export const KRAKEN_API_GUIDE = "https://docs-legacy.kraken.com/api/docs/guides/global-intro/";
export const KRAKEN_TERMS_URL = "https://www.kraken.com/legal/global-terms";
export const DATA_RECOVERY_SUPPORTED_SYMBOLS = Object.freeze(["BTC/USD", "ETH/USD"]);
export const DATA_RECOVERY_LIMITS = Object.freeze({
  maximumStoredRecords: 5_000,
  maximumSourceAgeMs: 120_000,
  maximumFutureSkewMs: 30_000,
  maximumMinuteBars: 20_000,
  maximumHistoricalCandles: 20_000,
  maximumHistoricalTrades: 100_000,
  maximumTradePagesPerSession: 3,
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

function unixSecondsToNanoseconds(value) {
  const text = String(value ?? "").trim();
  const match = /^(\d{1,12})(?:\.(\d{1,9}))?$/.exec(text);
  if (!match) throw fail("invalid_history_trade_timestamp", "Historical trade timestamp must be Unix seconds with up to nine fractional digits.");
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? "").padEnd(9, "0") || "0");
  return (whole * 1_000_000_000n + fraction).toString();
}

function sourceTimeFromNanoseconds(value) {
  const nanoseconds = BigInt(value);
  const milliseconds = Number(nanoseconds / 1_000_000n);
  if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) {
    throw fail("history_timestamp_out_of_range", "Historical trade timestamp is outside the supported JavaScript date range.");
  }
  return new Date(milliseconds).toISOString();
}

export async function normalizeKrakenHistoricalTradesResponse(payload, options = {}) {
  const symbol = typeof options.symbol === "string" ? options.symbol.trim().toUpperCase() : "";
  if (!SYMBOLS.has(symbol)) {
    throw fail("unsupported_history_symbol", "Only BTC/USD and ETH/USD are enabled in this historical trade collector.");
  }
  const pageCursor = String(options.pageCursor ?? "").trim();
  if (!/^\d{1,32}$/.test(pageCursor)) {
    throw fail("invalid_history_cursor", "The saved Kraken pagination cursor must be a decimal nanosecond string.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !payload.result || typeof payload.result !== "object") {
    throw fail("invalid_history_response", "Kraken returned an unsupported historical Trades response.");
  }
  if (Array.isArray(payload.error) && payload.error.length > 0) {
    throw fail("kraken_history_error", String(payload.error[0]).slice(0, 240));
  }
  const entries = Object.entries(payload.result).filter(([key, value]) => key !== "last" && Array.isArray(value));
  if (entries.length !== 1) {
    throw fail("invalid_history_pair_result", "The historical Trades response did not contain exactly one market-pair list.");
  }
  const rows = entries[0][1];
  if (rows.length > 1_000) {
    throw fail("history_page_too_large", "Kraken returned more than 1,000 historical trades in a page.");
  }
  const nextCursor = String(payload.result.last ?? "").trim();
  if (!/^\d{1,32}$/.test(nextCursor)) {
    throw fail("invalid_history_next_cursor", "Kraken did not return a usable nanosecond pagination cursor.");
  }
  if (rows.length > 0 && BigInt(nextCursor) <= BigInt(pageCursor)) {
    throw fail("history_cursor_did_not_advance", "Kraken returned trades without advancing its pagination cursor.");
  }

  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const retrievedAt = new Date(now).toISOString();
  const trades = [];
  const identicalRowOrdinals = new Map();
  let previousTimestamp = -1n;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (!Array.isArray(row) || row.length < 6) {
      throw fail("invalid_history_trade_row", "Historical trade row " + (index + 1) + " is incomplete.");
    }
    const price = finitePositive(row[0], "history_price");
    const quantity = finitePositive(row[1], "history_quantity");
    const sourceTimestampNanoseconds = unixSecondsToNanoseconds(row[2]);
    const timestampValue = BigInt(sourceTimestampNanoseconds);
    if (timestampValue < previousTimestamp) {
      throw fail("invalid_history_trade_chronology", "Historical trade rows must be in non-decreasing provider timestamp order.");
    }
    previousTimestamp = timestampValue;
    const sourceTimestamp = sourceTimeFromNanoseconds(sourceTimestampNanoseconds);
    const rawSide = String(row[3] ?? "").trim().toLowerCase();
    const rawOrderType = String(row[4] ?? "").trim().toLowerCase();
    if (rawSide !== "b" && rawSide !== "s") {
      throw fail("invalid_history_trade_side", "Historical trade row " + (index + 1) + " has an unsupported side.");
    }
    if (rawOrderType !== "l" && rawOrderType !== "m") {
      throw fail("invalid_history_trade_order_type", "Historical trade row " + (index + 1) + " has an unsupported order type.");
    }
    const misc = typeof row[5] === "string" ? row[5].slice(0, 120) : "";
    const providerTradeId = row.length >= 7 && row[6] !== null && row[6] !== undefined
      ? String(row[6]).trim()
      : null;
    if (providerTradeId !== null && !/^\d{1,32}$/.test(providerTradeId)) {
      throw fail("invalid_history_provider_trade_id", "Historical trade row " + (index + 1) + " has an invalid provider trade ID.");
    }
    const canonicalRow = JSON.stringify([symbol, sourceTimestampNanoseconds, price, quantity, rawSide, rawOrderType, misc]);
    const ordinal = identicalRowOrdinals.get(canonicalRow) ?? 0;
    identicalRowOrdinals.set(canonicalRow, ordinal + 1);
    const identityKey = providerTradeId !== null
      ? "kraken-spot-public-rest-trades:" + symbol + ":trade-id:" + providerTradeId
      : "kraken-spot-public-rest-trades:" + canonicalRow + ":" + ordinal;
    const digest = await sha256Hex(JSON.stringify([identityKey, canonicalRow]), options.crypto ?? globalThis.crypto);
    trades.push(Object.freeze({
      schemaVersion: DATA_RECOVERY_SCHEMA_VERSION,
      source: {
        id: "kraken-spot-public-rest-trades",
        name: "Kraken Spot public REST Trades",
        url: KRAKEN_PUBLIC_REST_TRADES_DOCS,
        mode: "public_rest_history",
        authentication: "not_required",
        usageScope: "personal_research_only",
        pageCursor,
        pageNextCursor: nextCursor,
        rowIndex: index,
      },
      symbol,
      exchange: "KRAKEN",
      currency: "USD",
      eventType: "historical_trade",
      providerTradeId,
      providerTradeIdStatus: providerTradeId === null ? "not_provided_by_endpoint" : "provided_by_endpoint",
      side: rawSide === "b" ? "buy" : "sell",
      orderType: rawOrderType === "l" ? "limit" : "market",
      price,
      quantity,
      sourceTimestamp,
      sourceTimestampOriginal: String(row[2]),
      sourceTimestampNanoseconds,
      sourceTimestampType: "provider_trade_timestamp_unix_seconds",
      retrievedAt,
      receivedAt: retrievedAt,
      dotId: "DFM.DOT.v1." + digest.slice(0, 32),
      contentHash: "sha256:" + digest,
      identityKey,
      quality: {
        status: "accepted",
        checks: ["valid_symbol", "positive_price", "positive_quantity", "provider_trade_timestamp", "chronological_page", "stable_trade_content_identity", ...(providerTradeId === null ? ["provider_trade_id_not_supplied"] : ["provider_trade_id_preserved"])],
      },
    }));
  }
  return {
    symbol,
    exchange: "KRAKEN",
    pageCursor,
    nextCursor,
    retrievedAt,
    receivedRows: rows.length,
    trades,
    cursorAdvanced: BigInt(nextCursor) > BigInt(pageCursor),
    providerTradeIdAvailable: trades.some((trade) => trade.providerTradeId !== null),
    tradesWithProviderTradeId: trades.filter((trade) => trade.providerTradeId !== null).length,
    sourceCoverage: pageCursor === "0" ? "requested_from_earliest_timestamp" : "resumed_from_saved_cursor",
    limitations: [
      "Each response contains at most 1,000 trades; historical recovery must continue with the returned last cursor.",
      "Full history requires many sequential requests and may take a long time for active markets. This UI intentionally limits each user click to three pages.",
      "The REST row schema does not provide a unique provider trade ID; the dot identity is derived from the source fields and occurrence order, not claimed as a provider identifier.",
      "This data is specific to Kraken's venue and is not a consolidated/global market feed.",
      "Public endpoint access does not grant redistribution or commercial display rights.",
    ],
  };
}

function sha256Hex(text, cryptoProvider) {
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


function finiteOhlcNumber(value, field, allowZero = false) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(number) || (allowZero ? number < 0 : number <= 0)) {
    throw fail("invalid_ohlc_" + field, "The Kraken OHLC row has an invalid " + field + " value.");
  }
  return number;
}

export async function normalizeKrakenOhlcResponse(payload, options = {}) {
  const symbol = typeof options.symbol === "string" ? options.symbol.trim().toUpperCase() : "";
  if (!SYMBOLS.has(symbol)) {
    throw fail("unsupported_ohlc_symbol", "Only BTC/USD and ETH/USD are enabled in this personal-research collector.");
  }
  const intervalMinutes = Number(options.intervalMinutes);
  if (!DATA_RECOVERY_SUPPORTED_INTERVALS.includes(intervalMinutes)) {
    throw fail("unsupported_ohlc_interval", "Choose a Kraken-supported public OHLC interval.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !payload.result || typeof payload.result !== "object") {
    throw fail("invalid_ohlc_response", "Kraken returned an unsupported OHLC response.");
  }
  if (Array.isArray(payload.error) && payload.error.length > 0) {
    throw fail("kraken_ohlc_error", String(payload.error[0]).slice(0, 240));
  }
  const resultEntries = Object.entries(payload.result).filter(([key, value]) => key !== "last" && Array.isArray(value));
  if (resultEntries.length !== 1) {
    throw fail("invalid_ohlc_pair_result", "The OHLC response did not contain exactly one market-pair candle list.");
  }
  const rows = resultEntries[0][1];
  if (rows.length < 2) {
    throw fail("insufficient_committed_ohlc", "Kraken returned no completed candles after excluding its current open candle.");
  }
  if (rows.length > 720) {
    throw fail("ohlc_row_limit", "Kraken returned more than its documented 720-candle response limit.");
  }

  // Kraken documents the final response row as the still-open interval.
  // Exclude it rather than presenting a partial candle as a settled observation.
  const committedRows = rows.slice(0, -1);
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const retrievedAt = new Date(now).toISOString();
  const candles = [];
  const seen = new Set();
  let previousTimestamp = -Infinity;

  for (let index = 0; index < committedRows.length; index += 1) {
    const row = committedRows[index];
    if (!Array.isArray(row) || row.length < 8) {
      throw fail("invalid_ohlc_row", "Kraken OHLC row " + (index + 1) + " is incomplete.");
    }
    const epochSeconds = Number(row[0]);
    if (!Number.isSafeInteger(epochSeconds) || epochSeconds <= 0) {
      throw fail("invalid_ohlc_timestamp", "Kraken OHLC row " + (index + 1) + " has an invalid epoch timestamp.");
    }
    const timestampMs = epochSeconds * 1000;
    if (!Number.isSafeInteger(timestampMs) || timestampMs <= previousTimestamp) {
      throw fail("invalid_ohlc_chronology", "Kraken OHLC candles must be strictly chronological with unique timestamps.");
    }
    previousTimestamp = timestampMs;
    const sourceTimestamp = new Date(timestampMs).toISOString();
    const open = finiteOhlcNumber(row[1], "open");
    const high = finiteOhlcNumber(row[2], "high");
    const low = finiteOhlcNumber(row[3], "low");
    const close = finiteOhlcNumber(row[4], "close");
    const vwap = finiteOhlcNumber(row[5], "vwap");
    const volume = finiteOhlcNumber(row[6], "volume", true);
    const tradeCount = Number(row[7]);
    if (!Number.isSafeInteger(tradeCount) || tradeCount < 0) {
      throw fail("invalid_ohlc_trade_count", "Kraken OHLC row " + (index + 1) + " has an invalid trade count.");
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      throw fail("invalid_ohlc_range", "Kraken OHLC row " + (index + 1) + " has inconsistent high/low values.");
    }
    const identityKey = "kraken-spot-public-rest-ohlc:" + symbol + ":" + intervalMinutes + ":" + epochSeconds;
    if (seen.has(identityKey)) {
      throw fail("duplicate_ohlc_timestamp", "Kraken returned duplicate candles for the same market and interval.");
    }
    seen.add(identityKey);
    const identity = JSON.stringify([
      identityKey, open, high, low, close, vwap, volume, tradeCount,
    ]);
    const digest = await sha256Hex(identity, options.crypto ?? globalThis.crypto);
    candles.push(Object.freeze({
      schemaVersion: DATA_RECOVERY_SCHEMA_VERSION,
      source: {
        id: "kraken-spot-public-rest-ohlc",
        name: "Kraken Spot public REST OHLC",
        url: KRAKEN_PUBLIC_REST_OHLC_DOCS,
        mode: "public_rest",
        authentication: "not_required",
        usageScope: "personal_research_only",
      },
      symbol,
      exchange: "KRAKEN",
      currency: "USD",
      eventType: "historical_ohlc_candle",
      intervalMinutes,
      sourceTimestamp,
      sourceTimestampOriginal: String(epochSeconds),
      sourceTimestampType: "provider_interval_start_epoch_seconds",
      isCommitted: true,
      open,
      high,
      low,
      close,
      vwap,
      volume,
      tradeCount,
      retrievedAt,
      receivedAt: retrievedAt,
      dotId: "DFM.DOT.v1." + digest.slice(0, 32),
      contentHash: "sha256:" + digest,
      identityKey,
      quality: {
        status: "accepted",
        checks: ["valid_symbol", "supported_interval", "provider_timestamp", "ohlc_range", "unique_timestamp", "open_candle_excluded"],
      },
    }));
  }
  return {
    symbol,
    exchange: "KRAKEN",
    intervalMinutes,
    retrievedAt,
    responseRows: rows.length,
    committedRows: candles.length,
    excludedOpenCandleRows: 1,
    latestCommittedTimestamp: candles.at(-1)?.sourceTimestamp ?? null,
    candles,
    sourceCoverage: "latest_720_response_window_only",
    limitations: [
      "Kraken REST OHLC returns at most the latest 720 candles for the selected pair and interval; older history is not available through this endpoint.",
      "The last response row represents the still-open interval and was excluded.",
      "These candles describe Kraken's venue only, not a consolidated market price.",
      "Provider download/API access does not automatically grant third-party display, redistribution or commercial-use permission.",
    ],
  };
}

export function exportKrakenHistoricalOhlcCsv(candles) {
  const rows = Array.isArray(candles) ? candles : [];
  if (!rows.length) throw fail("empty_historical_ohlc", "No historical Kraken candles are available to export.");
  const symbol = rows[0].symbol;
  const intervalMinutes = rows[0].intervalMinutes;
  const seen = new Set();
  const ordered = [...rows].sort((left, right) => left.sourceTimestamp.localeCompare(right.sourceTimestamp));
  for (const row of ordered) {
    if (row.symbol !== symbol || row.intervalMinutes !== intervalMinutes || row.isCommitted !== true) {
      throw fail("mixed_historical_ohlc_export", "Export one symbol and one interval of committed Kraken candles at a time.");
    }
    if (seen.has(row.sourceTimestamp)) {
      throw fail("duplicate_historical_ohlc_export", "Historical export contains duplicate candle timestamps.");
    }
    seen.add(row.sourceTimestamp);
  }
  const header = "timestamp,symbol,exchange,open,high,low,close,volume";
  const lines = ordered.map((row) => [
    row.sourceTimestamp,
    row.symbol.replace("/", "-"),
    row.exchange,
    row.open,
    row.high,
    row.low,
    row.close,
    row.volume,
  ].map(csvCell).join(","));
  return {
    csv: header + "\n" + lines.join("\n") + "\n",
    symbol,
    intervalMinutes,
    rows: ordered.length,
    firstTimestamp: ordered[0].sourceTimestamp,
    lastTimestamp: ordered.at(-1).sourceTimestamp,
  };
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

function observationTimeNanoseconds(record) {
  if (typeof record?.sourceTimestampNanoseconds === "string" && /^\\d{1,32}$/.test(record.sourceTimestampNanoseconds)) {
    return BigInt(record.sourceTimestampNanoseconds);
  }
  const milliseconds = Date.parse(record?.sourceTimestamp);
  return Number.isFinite(milliseconds) ? BigInt(milliseconds) * 1_000_000n : 0n;
}

export function buildMinuteBars(records) {
  const valid = (Array.isArray(records) ? records : []).filter((record) =>
    record &&
    SYMBOLS.has(record.symbol) &&
    Number.isFinite(Date.parse(record.sourceTimestamp)) &&
    Number.isFinite(record.price) && record.price > 0 &&
    Number.isFinite(record.quantity) && record.quantity > 0
  );
  const ordered = [...valid].sort((left, right) => {
    const leftTime = observationTimeNanoseconds(left);
    const rightTime = observationTimeNanoseconds(right);
    return leftTime < rightTime ? -1 : leftTime > rightTime ? 1 : 0;
  });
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
  const historicalCandleCount = Number.isFinite(options.historicalCandleCount) ? Math.max(0, options.historicalCandleCount) : 0;
  const historicalTradeCount = Number.isFinite(options.historicalTradeCount) ? Math.max(0, options.historicalTradeCount) : 0;
  const socket = options.connectionStatus || "stopped";
  const agents = [
    {
      id: "source-scout",
      name: "Source Scout",
      status: socket === "connected" ? "active" : socket === "connecting" ? "working" : "idle",
      detail: "Kraken public WebSocket trades plus user-triggered REST OHLC backfill · BTC/USD and ETH/USD · no API key.",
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
      status: unique.length ? "structure_validated" : "waiting",
      detail: "Each accepted event has a stable dot ID, SHA-256 fingerprint, provider timestamp and local receipt timestamp.",
    },
    {
      id: "integrity-auditor",
      name: "Integrity Auditor",
      status: rejected > 0 || deduped.duplicates > 0 ? "review" : unique.length ? "active" : "waiting",
      detail: rejected + " rejected event(s), " + deduped.duplicates + " duplicate record(s) ignored.",
    },
    {
      id: "history-retriever",
      name: "History Retriever",
      status: historicalCandleCount > 0 || historicalTradeCount > 0 ? "ready_for_review" : "waiting",
      detail: historicalTradeCount.toLocaleString("en-IN") + " historical trade(s) and " + historicalCandleCount.toLocaleString("en-IN") + " committed OHLC candle(s) saved locally. The Trades endpoint pages up to 1,000 ticks per request.",
    },
    {
      id: "research-analyst",
      name: "Research Analyst",
      status: bars.length >= 2 || historicalCandleCount >= 2 || historicalTradeCount >= 2 ? "ready_for_review" : "collecting",
      detail: bars.length + " live one-minute bar(s), " + historicalTradeCount.toLocaleString("en-IN") + " historical trade(s), and " + historicalCandleCount.toLocaleString("en-IN") + " historical OHLC candle(s) available. No gap filling or interpolation.",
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
    historicalCandleCount,
    historicalTradeCount,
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
