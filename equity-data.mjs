import { createMarketRecord, MARKET_RECORD_SCHEMA_VERSION } from "./market-record.mjs";

const FETCH_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_DAILY_REQUEST_LIMIT = 20; // leave headroom under the provider's 25/day free limit
const MAX_BAR_AGE_DAYS = 7;
const MAX_SYMBOL_LENGTH = 25;

function makeError(code, message, statusCode) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function normalizedSymbol(raw) {
  const symbol = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!symbol || symbol.length > MAX_SYMBOL_LENGTH || !/^[A-Z0-9][A-Z0-9._:-]*$/.test(symbol)) {
    throw makeError("invalid_symbol", "Enter a valid exchange-qualified stock symbol.", 400);
  }
  return symbol;
}
function numberField(value, fieldName, allowZero = false) {
  const valueNumber = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(valueNumber) || (allowZero ? valueNumber < 0 : valueNumber <= 0)) {
    throw makeError("invalid_upstream_payload", "The market-data provider returned an invalid " + fieldName + ".");
  }
  return valueNumber;
}
function parseDailyRows(payload) {
  const series = payload && payload["Time Series (Daily)"];
  if (!series || typeof series !== "object" || Array.isArray(series)) {
    if (payload && (payload.Note || payload.Information)) {
      const message = String(payload.Note || payload.Information).toLowerCase();
      if (message.includes("frequency") || message.includes("rate") || message.includes("limit") || message.includes("call")) {
        throw makeError("rate_limited", "The market-data provider returned a usage-limit message.", 429);
      }
      throw makeError("provider_message", "The provider did not return daily bars. Check the API entitlement or symbol.", 502);
    }
    if (payload && payload["Error Message"]) {
      throw makeError("invalid_symbol", "The provider did not recognise this symbol.", 400);
    }
    throw makeError("invalid_upstream_payload", "The market-data provider returned no daily time series.", 502);
  }
  const rows = Object.entries(series).map(([date, bar]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw makeError("invalid_upstream_timestamp", "The provider returned an invalid daily-bar date.", 502);
    }
    const parsedDate = new Date(date + "T00:00:00.000Z");
    if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw makeError("invalid_upstream_timestamp", "The provider returned an invalid daily-bar date.", 502);
    }
    if (!bar || typeof bar !== "object") {
      throw makeError("invalid_upstream_payload", "The provider returned an invalid daily-bar row.", 502);
    }
    const open = numberField(bar["1. open"], "open");
    const high = numberField(bar["2. high"], "high");
    const low = numberField(bar["3. low"], "low");
    const close = numberField(bar["4. close"], "close");
    const volume = numberField(bar["5. volume"], "volume", true);
    if (low > Math.min(open, close) || high < Math.max(open, close) || high < low) {
      throw makeError("invalid_upstream_payload", "The provider returned inconsistent OHLC values.", 502);
    }
    return { date, open, high, low, close, volume };
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length || rows.length > 100) {
    throw makeError("invalid_upstream_payload", "The provider returned an unexpected number of daily bars.", 502);
  }
  return rows;
}

export function createEquityDataService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const apiKey = typeof options.apiKey === "string" ? options.apiKey.trim() : String(process.env.ALPHA_VANTAGE_API_KEY || "").trim();
  const publicDisplayApproved = typeof options.publicDisplayApproved === "boolean"
    ? options.publicDisplayApproved
    : String(process.env.DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED || "").trim().toLowerCase() === "true";
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : FETCH_TIMEOUT_MS;
  const configuredLimit = Number.isInteger(options.dailyRequestLimit) ? options.dailyRequestLimit : DEFAULT_DAILY_REQUEST_LIMIT;
  const dailyRequestLimit = Math.max(1, Math.min(DEFAULT_DAILY_REQUEST_LIMIT, configuredLimit));
  const cache = new Map();
  let requestDay = "";
  let requestsToday = 0;

  function updateUsageDay() {
    const day = new Date(now()).toISOString().slice(0, 10);
    if (day !== requestDay) {
      requestDay = day;
      requestsToday = 0;
    }
  }
  function getStatus() {
    updateUsageDay();
    return {
      provider: "Alpha Vantage",
      configured: Boolean(apiKey),
      displayEnabled: Boolean(apiKey) && publicDisplayApproved,
      rightsStatus: publicDisplayApproved ? "operator_declared_permission" : "unreviewed_for_display",
      operatorDeclarationPresent: publicDisplayApproved,
      dataMode: "end_of_day_daily_bars",
      realtimeConfigured: false,
      apiKeyRequired: true,
      dailyRequestLimit,
      requestsUsedToday: requestsToday,
      requestsRemainingToday: Math.max(0, dailyRequestLimit - requestsToday),
      cacheTtlSeconds: Math.floor(cacheTtlMs / 1000)
    };
  }
  function getSources() {
    const status = getStatus();
    return {
      recordSchemaVersion: MARKET_RECORD_SCHEMA_VERSION,
      displayRightsVerified: false,
      operatorDeclarationPresent: publicDisplayApproved,
      displayEnabled: status.displayEnabled,
      accessStatus: status.displayEnabled ? "operator_declared_permission_not_independently_verified" : "blocked_pending_written_permission",
      status: !status.configured ? "api_key_required" : !publicDisplayApproved ? "display_permission_required" : "operator_declared_not_independently_verified",
      coverage: "Global equity daily OHLCV; exact symbol/exchange support must be confirmed by provider response",
      provider: {
        id: "alpha-vantage-daily",
        name: "Alpha Vantage",
        endpoint: "TIME_SERIES_DAILY",
        authentication: "server_side_api_key",
        apiKeyRequired: true,
        rightsStatus: publicDisplayApproved ? "operator_declared_permission" : "unreviewed_for_display",
        displayEnabled: status.displayEnabled,
        requiredApprovalSetting: "DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED",
        documentation: "https://www.alphavantage.co/documentation/#daily",
        freeTier: {
          apiRequestsPerDay: 25,
          adapterSafetyLimitPerDay: dailyRequestLimit,
          intradayAndRealtimeUsEquityQuotes: "premium_only"
        }
      },
      limitations: [
        "This adapter returns end-of-day daily bars, not a live quote, intraday price, or broker execution price.",
        "The standard daily endpoint returns up to the latest 100 bars; this adapter requests compact history only.",
        "Bars are raw/as-traded and may contain corporate-action discontinuities.",
        "An API key alone does not grant public display or redistribution rights. Alpha Vantage's terms must permit this application use.",
        "The approval flag is an operator declaration, not independent proof of display or redistribution rights.",
        "Public retrieval/display stays disabled unless provider terms or written permission allow this use and DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED=true is deliberately set.",
        "The canonical provenance record leaves listing currency and exchange unverified until confirmed.",
        "No forecast or trading signal is created from these observations."
      ],
      statusDetails: { configured: status.configured, realtimeConfigured: false }
    };
  }

  function attachProvenance(payload, cacheInfo) {
    const cache = { hit: Boolean(cacheInfo.hit), ageSeconds: Number.isFinite(cacheInfo.ageSeconds) ? cacheInfo.ageSeconds : 0, ttlSeconds: Math.floor(cacheTtlMs / 1000) };
    const flags = ["end_of_day_daily_bars", "listing_currency_not_normalized", "listing_exchange_unverified"];
    if (!publicDisplayApproved) flags.push("display_rights_unreviewed");
    else flags.push("operator_permission_declaration_not_independently_verified");
    if (payload.status === "stale") flags.push("stale_observations");
    if (cache.hit) flags.push("cache_hit");
    return {
      ...payload, currency: null, currencyStatus: "not_normalized", cache,
      provenance: createMarketRecord({
        symbol: payload.symbol, assetClass: "equity", exchange: null, currency: null, interval: "1d",
        providerId: "alpha-vantage-daily", providerName: "Alpha Vantage",
        sourceTime: payload.latestBarDate || null, sourceTimeType: payload.latestBarDate ? "daily_bar_date" : "none",
        observedFrom: payload.observations?.[0]?.date || null, observedThrough: payload.latestBarDate || null,
        retrievedAt: payload.retrievedAt || null, receivedAt: null, checkedAt: payload.checkedAt,
        freshnessStatus: payload.status === "available" ? "fresh" : payload.status === "stale" ? "stale" : "unknown",
        ageSeconds: null, ageDays: Number.isFinite(payload.latestBarAgeDays) ? payload.latestBarAgeDays : null,
        cacheHit: cache.hit, cacheAgeSeconds: cache.ageSeconds, cacheTtlSeconds: cache.ttlSeconds,
        rightsStatus: publicDisplayApproved ? "operator_declared_permission" : "unreviewed_for_display",
        sourceVerified: Boolean(payload.retrievedAt && payload.latestBarDate && Array.isArray(payload.observations) && payload.observations.length),
        qualityFlags: flags
      })
    };
  }

  async function getDailySeries(rawSymbol) {
    const symbol = normalizedSymbol(rawSymbol);
    if (!apiKey) throw makeError("api_key_required", "Equity daily history is not configured. Add ALPHA_VANTAGE_API_KEY as a Render environment secret to enable this adapter.", 503);
    if (!publicDisplayApproved) {
      throw makeError(
        "market_data_rights_unverified",
        "Public equity history retrieval and display are disabled until Alpha Vantage terms permit this application use and the explicit approval setting is enabled.",
        503
      );
    }

    updateUsageDay();
    const cached = cache.get(symbol);
    const currentMs = now();
    if (cached && currentMs - cached.cachedAtMs < cacheTtlMs) {
      return attachProvenance(cached.payload, {
        hit: true,
        ageSeconds: Math.max(0, Math.floor((currentMs - cached.cachedAtMs) / 1000))
      });
    }
    if (requestsToday >= dailyRequestLimit) {
      throw makeError("daily_request_limit", "DarkFinmo's conservative daily provider-request budget has been reached. Try after the UTC day resets or use the CSV import workflow.", 429);
    }

    const url = new URL("https://www.alphavantage.co/query");
    url.searchParams.set("function", "TIME_SERIES_DAILY");
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("outputsize", "compact");
    url.searchParams.set("apikey", apiKey);
    requestsToday += 1; // count failed upstream attempts conservatively too
    let response;
    try {
      const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: { accept: "application/json" },
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      const code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : "network_error";
      throw makeError(code, "The market-data provider could not be reached.", 502);
    }
    if (!response || !response.ok) {
      const status = Number(response?.status) || 0;
      throw makeError(status === 429 ? "rate_limited" : "upstream_http_error", "The market-data provider returned an unsuccessful response.", status === 429 ? 429 : 502);
    }
    let payload;
    try { payload = await response.json(); }
    catch { throw makeError("invalid_upstream_json", "The market-data provider returned invalid JSON.", 502); }
    const retrievedAtMs = now();

    const rows = parseDailyRows(payload);
    const checkedAtMs = now();
    const latest = rows[rows.length - 1];
    const checkedDay = new Date(checkedAtMs);
    const utcToday = Date.UTC(checkedDay.getUTCFullYear(), checkedDay.getUTCMonth(), checkedDay.getUTCDate());
    const latestDayMs = Date.parse(latest.date + "T00:00:00.000Z");
    const latestBarAgeDays = Math.floor((utcToday - latestDayMs) / 86_400_000);
    if (latestBarAgeDays < 0) throw makeError("future_daily_bar", "The provider returned a daily bar dated in the future.", 502);
    const result = {
      provider: "Alpha Vantage",
      symbol,
      status: latestBarAgeDays > MAX_BAR_AGE_DAYS ? "stale" : "available",
      dataMode: "end_of_day_daily_bars",
      currency: null,
      currencyStatus: "not_normalized",
      retrievedAt: new Date(retrievedAtMs).toISOString(),
      checkedAt: new Date(checkedAtMs).toISOString(),
      latestBarDate: latest.date,
      latestBarAgeDays,
      observations: rows,
      observationCount: rows.length,
      decision: "abstain",
      forecastGenerated: false,
      disclaimer: "Historical end-of-day, raw/as-traded OHLCV data only. Not a current quote or trading signal. Verify listing, currency, licensing, freshness, corporate actions, and forecast validity separately."
    };
    const decorated = attachProvenance(result, { hit: false, ageSeconds: 0 });
    cache.set(symbol, { cachedAtMs: checkedAtMs, payload: decorated });
    return decorated;
  }
  return Object.freeze({ getDailySeries, getStatus, getSources });
}
