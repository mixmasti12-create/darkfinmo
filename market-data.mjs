import { createMarketRecord, MARKET_RECORD_SCHEMA_VERSION } from "./market-record.mjs";

const SUPPORTED_SYMBOLS = Object.freeze({
  "BTC-USD": Object.freeze({ coinbaseProduct: "BTC-USD", krakenPair: "XBTUSD" }),
  "ETH-USD": Object.freeze({ coinbaseProduct: "ETH-USD", krakenPair: "ETHUSD" })
});

const CACHE_TTL_MS = 30_000;
const FETCH_TIMEOUT_MS = 4_000;
const MAX_TRADE_AGE_MS = 120_000;
const MAX_FUTURE_SKEW_MS = 30_000;
const MAX_DIVERGENCE_PCT = 1.0;

function makeError(code, message, statusCode) {
  const error = new Error(message);
  error.code = code;
  if (statusCode) error.statusCode = statusCode;
  return error;
}
function parsePrice(value) {
  const price = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(price) || price <= 0) throw makeError("invalid_upstream_price", "The source returned an invalid price.");
  return price;
}
function parseTime(value) {
  let time;
  if (typeof value === "number") {
    time = value * 1000;
  } else if (typeof value === "string" && value.trim() !== "" &&
      Number.isFinite(Number(value.trim())) &&
      Number(value.trim()) >= 1_000_000_000 &&
      Number(value.trim()) < 100_000_000_000) {
    // Kraken returns Unix-epoch seconds as a numeric string in trade rows.
    time = Number(value.trim()) * 1000;
  } else {
    time = Date.parse(value);
  }
  if (!Number.isFinite(time) || time <= 0) throw makeError("invalid_upstream_timestamp", "The source returned an invalid trade timestamp.");
  return time;
}
async function getJson(fetchImpl, url, timeoutMs) {
  let response;
  try {
    const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
    response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json" },
      ...(signal ? { signal } : {})
    });
  } catch (error) {
    const code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "network_error";
    throw makeError(code, "The public market-data source could not be reached.");
  }
  if (!response || !response.ok) {
    const status = Number(response?.status) || 0;
    throw makeError(status === 429 ? "rate_limited" : "upstream_http_error", "The public market-data source returned an unsuccessful response.");
  }
  try {
    return await response.json();
  } catch {
    throw makeError("invalid_upstream_json", "The public market-data source returned an invalid response.");
  }
}
async function fetchCoinbase(fetchImpl, product, timeoutMs, now) {
  const data = await getJson(fetchImpl, "https://api.exchange.coinbase.com/products/" + product + "/ticker", timeoutMs);
  const retrievedAt = new Date(now()).toISOString();
  return {
    provider: "Coinbase Exchange",
    price: parsePrice(data?.price),
    quotedAt: new Date(parseTime(data?.time)).toISOString(),
    retrievedAt
  };
}
async function fetchKraken(fetchImpl, pair, timeoutMs, now) {
  const url = "https://api.kraken.com/0/public/Trades?pair=" + encodeURIComponent(pair) + "&count=1";
  const data = await getJson(fetchImpl, url, timeoutMs);
  const retrievedAt = new Date(now()).toISOString();
  if (!Array.isArray(data?.error) || data.error.length > 0 || !data?.result || typeof data.result !== "object") {
    throw makeError("invalid_upstream_payload", "The public market-data source returned an unsuccessful payload.");
  }
  const tradesKey = Object.keys(data.result).find((key) => key !== "last");
  const trades = tradesKey ? data.result[tradesKey] : null;
  const trade = Array.isArray(trades) ? trades.at(-1) : null;
  if (!Array.isArray(trade) || trade.length < 3) {
    throw makeError("invalid_upstream_payload", "No recent trade was found in the source response.");
  }
  return {
    provider: "Kraken",
    price: parsePrice(trade[0]),
    quotedAt: new Date(parseTime(trade[2])).toISOString(),
    retrievedAt
  };
}
function assessSource(raw, nowMs) {
  const quotedAtMs = Date.parse(raw.quotedAt);
  const ageMs = nowMs - quotedAtMs;
  const timestampFields = {
    retrievedAt: raw.retrievedAt || null,
    checkedAt: new Date(nowMs).toISOString()
  };
  if (!Number.isFinite(quotedAtMs) || quotedAtMs <= 0) return { provider: raw.provider, ...timestampFields, status: "unavailable", reason: "invalid_upstream_timestamp" };
  if (ageMs < -MAX_FUTURE_SKEW_MS) return { provider: raw.provider, ...timestampFields, status: "unavailable", reason: "future_timestamp" };
  const common = {
    provider: raw.provider,
    price: raw.price,
    currency: "USD",
    quotedAt: raw.quotedAt,
    ...timestampFields,
    ageSeconds: Math.max(0, Math.round(ageMs / 1000))
  };
  if (ageMs > MAX_TRADE_AGE_MS) return { ...common, status: "stale", reason: "trade_too_old" };
  return { ...common, status: "ok" };
}
function sourceFailure(provider, error, checkedAtMs) {
  const allowed = new Set([
    "timeout", "network_error", "rate_limited", "upstream_http_error",
    "invalid_upstream_json", "invalid_upstream_payload", "invalid_upstream_price",
    "invalid_upstream_timestamp"
  ]);
  return {
    provider,
    status: "unavailable",
    reason: allowed.has(error?.code) ? error.code : "source_error",
    retrievedAt: null,
    checkedAt: new Date(checkedAtMs).toISOString()
  };
}


function approvalFlag(optionValue, envName) {
  if (typeof optionValue === "boolean") return optionValue;
  return String(process.env[envName] || "").trim().toLowerCase() === "true";
}

function resolveDisplayRights(options = {}) {
  const coinbaseApproved = approvalFlag(options.coinbaseDisplayApproved, "DARKFINMO_COINBASE_PUBLIC_DISPLAY_APPROVED");
  const krakenApproved = approvalFlag(options.krakenDisplayApproved, "DARKFINMO_KRAKEN_PUBLIC_DISPLAY_APPROVED");
  return { coinbaseApproved, krakenApproved, displayEnabled: coinbaseApproved && krakenApproved };
}

function buildSourceRecord(source, symbol, cacheInfo, rightsStatus) {
  const ageSeconds = Number.isFinite(source.ageSeconds) ? source.ageSeconds + (cacheInfo.ageSeconds || 0) : null;
  let freshnessStatus = source.status === "ok" ? "fresh" : source.status === "stale" ? "stale" : "unavailable";
  if (ageSeconds !== null && ageSeconds > MAX_TRADE_AGE_MS / 1000) freshnessStatus = "stale";
  const flags = ["exchange_specific_snapshot", "not_a_consolidated_quote"];
  if (rightsStatus === "unreviewed_for_display") flags.push("display_rights_unreviewed");
  if (rightsStatus === "operator_declared_permission") flags.push("operator_permission_declaration_not_independently_verified");
  if (source.status !== "ok") flags.push(source.reason || "source_unavailable");
  if (cacheInfo.hit) flags.push("cache_hit");
  return createMarketRecord({
    symbol, assetClass: "crypto", exchange: source.provider || null, currency: "USD", interval: "last_trade",
    providerId: source.provider === "Coinbase Exchange" ? "coinbase-exchange" : "kraken",
    providerName: source.provider || "Unknown public source",
    sourceTime: source.quotedAt || null, sourceTimeType: source.quotedAt ? "trade_timestamp" : "none",
    retrievedAt: source.retrievedAt || null, receivedAt: null, checkedAt: source.checkedAt,
    freshnessStatus, ageSeconds, ageDays: null,
    cacheHit: Boolean(cacheInfo.hit), cacheAgeSeconds: cacheInfo.hit ? cacheInfo.ageSeconds : 0,
    cacheTtlSeconds: Number.isFinite(cacheInfo.ttlSeconds) ? cacheInfo.ttlSeconds : 0,
    rightsStatus,
    sourceVerified: Boolean(source.quotedAt && source.retrievedAt && Number.isFinite(source.price)),
    qualityFlags: flags
  });
}

export const marketDataPolicy = Object.freeze({
  maxTradeAgeSeconds: MAX_TRADE_AGE_MS / 1000,
  maximumSourceDivergencePct: MAX_DIVERGENCE_PCT,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  recordSchemaVersion: MARKET_RECORD_SCHEMA_VERSION,
  displayRequiresWrittenPermission: true
});

export function getMarketDataSources(options = {}) {
  const rights = resolveDisplayRights(options);
  const accessStatus = rights.displayEnabled ? "operator_declared_permission_not_independently_verified" : "blocked_pending_written_permission";
  return {
    recordSchemaVersion: MARKET_RECORD_SCHEMA_VERSION,
    displayEnabled: rights.displayEnabled,
    displayRightsVerified: false,
    operatorDeclarationPresent: rights.displayEnabled,
    accessStatus,
    requiredApprovalSettings: [
      "DARKFINMO_COINBASE_PUBLIC_DISPLAY_APPROVED",
      "DARKFINMO_KRAKEN_PUBLIC_DISPLAY_APPROVED"
    ],
    coverage: {
      supportedSymbols: Object.keys(SUPPORTED_SYMBOLS),
      crypto: rights.displayEnabled
        ? "permission-gated exchange-specific last-trade snapshots with independent source checks and separate trade/retrieval/validation timestamps"
        : "disabled_pending_written_permission",
      equities: "not_configured"
    },
    sources: [
      {
        id: "coinbase-exchange",
        name: "Coinbase Exchange",
        type: "public_exchange_api",
        authentication: "not_required_for_public_ticker",
        quoteTimestamp: "exchange trade timestamp",
        rightsStatus: rights.coinbaseApproved ? "operator_declared_permission" : "unreviewed_for_display",
        displayEnabled: rights.displayEnabled,
        documentation: "https://www.coinbase.com/legal/market_data"
      },
      {
        id: "kraken",
        name: "Kraken",
        type: "public_exchange_api",
        authentication: "not_required_for_public_ticker",
        quoteTimestamp: "exchange trade timestamp",
        rightsStatus: rights.krakenApproved ? "operator_declared_permission" : "unreviewed_for_display",
        displayEnabled: rights.displayEnabled,
        documentation: "https://docs-legacy.kraken.com/api/docs/guides/global-intro/"
      }
    ],
    limitations: [
      "These are exchange-specific crypto last trades, not a consolidated market-wide quote.",
      "Equity and index price feeds are not configured.",
      "Source agreement is a guardrail, not proof that a price is suitable for trading or forecasting.",
      rights.displayEnabled
        ? "The operator approval flags are declarations only; DarkFinMo has not independently verified written display or redistribution permission."
        : "Public crypto retrieval/display is disabled. Obtain required written permission and then deliberately set both provider approval variables in the service environment.",
      "Each source response carries canonical provenance schema version 1; all data remains descriptive-only."
    ]
  };
}

/** Fetches independent public exchange trades; never generates a forecast or trade signal. */
export function createMarketDataService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : FETCH_TIMEOUT_MS;
  const displayRights = resolveDisplayRights(options);
  const cache = new Map();

  async function getCryptoQuote(rawSymbol) {
    const symbol = typeof rawSymbol === "string" ? rawSymbol.trim().toUpperCase() : "";
    const mapping = SUPPORTED_SYMBOLS[symbol];
    if (!mapping) throw makeError("unsupported_symbol", "Supported public crypto pairs are BTC-USD and ETH-USD.", 400);
    if (!displayRights.displayEnabled) {
      throw makeError(
        "market_data_rights_unverified",
        "Public crypto market-data retrieval and display are disabled until written permission for both Coinbase and Kraken use is secured and both approval settings are explicitly enabled.",
        503
      );
    }

    const currentMs = now();
    const cached = cache.get(symbol);
    if (cached && currentMs - cached.cachedAtMs < cacheTtlMs) {
      const cacheInfo = { hit: true, ageSeconds: Math.max(0, Math.floor((currentMs - cached.cachedAtMs) / 1000)), ttlSeconds: Math.floor(cacheTtlMs / 1000) };
      return {
        ...cached.payload,
        sources: cached.payload.sources.map((source) => ({ ...source, record: buildSourceRecord(source, symbol, cacheInfo, "operator_declared_permission") })),
        cache: cacheInfo
      };
    }

    const [coinbaseResult, krakenResult] = await Promise.allSettled([
      fetchCoinbase(fetchImpl, mapping.coinbaseProduct, timeoutMs, now),
      fetchKraken(fetchImpl, mapping.krakenPair, timeoutMs, now)
    ]);
    const checkedAtMs = now();
    const sources = [
      coinbaseResult.status === "fulfilled" ? assessSource(coinbaseResult.value, checkedAtMs) : sourceFailure("Coinbase Exchange", coinbaseResult.reason, checkedAtMs),
      krakenResult.status === "fulfilled" ? assessSource(krakenResult.value, checkedAtMs) : sourceFailure("Kraken", krakenResult.reason, checkedAtMs)
    ];
    const sourceRetrievalTimes = sources.map((source) => Date.parse(source.retrievedAt || "")).filter(Number.isFinite);
    const retrievedAt = sourceRetrievalTimes.length ? new Date(Math.max(...sourceRetrievalTimes)).toISOString() : null;
    const fresh = sources.filter((source) => source.status === "ok");
    let status = "unavailable";
    let divergencePct = null;
    let indicativePrice = null;
    if (fresh.length === 1) {
      status = "single_source";
    } else if (fresh.length === 2) {
      divergencePct = Number((Math.abs(fresh[0].price - fresh[1].price) / ((fresh[0].price + fresh[1].price) / 2) * 100).toFixed(5));
      if (divergencePct <= MAX_DIVERGENCE_PCT) {
        status = "corroborated";
        indicativePrice = Number(((fresh[0].price + fresh[1].price) / 2).toFixed(8));
      } else {
        status = "sources_disagree";
      }
    }
    const cacheInfo = { hit: false, ageSeconds: 0, ttlSeconds: Math.floor(cacheTtlMs / 1000) };
    const sourceRecords = sources.map((source) => ({ ...source, record: buildSourceRecord(source, symbol, cacheInfo, "operator_declared_permission") }));
    const payload = {
      symbol,
      currency: "USD",
      status,
      retrievedAt,
      checkedAt: new Date(checkedAtMs).toISOString(),
      dataMode: "exchange_last_trade_snapshot",
      sources: sourceRecords,
      divergencePct,
      maximumSourceDivergencePct: MAX_DIVERGENCE_PCT,
      indicativePrice,
      decision: "abstain",
      forecastGenerated: false,
      disclaimer: "Exchange-specific last trades only. A corroborated sample average is not a consolidated market quote or a trading signal.",
      cache: cacheInfo
    };
    cache.set(symbol, { payload, cachedAtMs: checkedAtMs });
    return payload;
  }

  return Object.freeze({
    getCryptoQuote,
    getMarketDataSources: () => getMarketDataSources({
      coinbaseDisplayApproved: displayRights.coinbaseApproved,
      krakenDisplayApproved: displayRights.krakenApproved
    })
  });
}
