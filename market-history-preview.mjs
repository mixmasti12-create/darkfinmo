const BASE_URL = "https://getmarkethistory.com";
const FETCH_TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_RESPONSE_BYTES = 750_000;
const MAX_PREVIEW_BARS = 120;
const MAX_BAR_AGE_HOURS = 72;

function fail(code, message, statusCode = 503) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function validSymbol(raw) {
  if (typeof raw !== "string") throw fail("invalid_symbol", "Enter a valid ticker symbol.", 400);
  const symbol = raw.trim().toUpperCase();
  if (!symbol || symbol.length > 16 || !/^[A-Z0-9][A-Z0-9.^-]*$/.test(symbol)) {
    throw fail("invalid_symbol", "Ticker must be 1–16 letters, digits, dots, hyphens, or a leading index caret.", 400);
  }
  return symbol;
}

function numberValue(raw, field) {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw fail("invalid_upstream_payload", "The historical provider returned an invalid " + field + ".", 502);
  }
  return value;
}

function timestampMs(raw) {
  let result;
  if (typeof raw === "number" || (typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw.trim()))) {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) return NaN;
    if (numeric >= 1e18) result = numeric / 1e6;       // nanoseconds
    else if (numeric >= 1e15) result = numeric / 1e3; // microseconds
    else if (numeric >= 1e12) result = numeric;       // milliseconds
    else result = numeric * 1e3;                     // seconds
  } else if (typeof raw === "string") {
    result = Date.parse(raw);
  }
  return Number.isFinite(result) && result > 0 ? result : NaN;
}

function parseRows(body) {
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    try {
      payload = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line));
    } catch {
      throw fail("invalid_upstream_json", "The historical provider returned an unsupported response.", 502);
    }
  }

  let rows;
  if (Array.isArray(payload)) rows = payload;
  else if (payload && typeof payload === "object") {
    rows = [payload.bars, payload.data, payload.results, payload.rows].find(Array.isArray);
    if (!rows && ("timestamp" in payload || "time" in payload || "t" in payload)) rows = [payload];
  }
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > MAX_PREVIEW_BARS) {
    throw fail("invalid_upstream_payload", "The historical provider returned an unexpected number of hourly bars.", 502);
  }

  const bars = rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw fail("invalid_upstream_payload", "The historical provider returned an invalid bar.", 502);
    }
    const time = timestampMs(row.timestamp ?? row.time ?? row.datetime ?? row.date ?? row.t);
    const open = numberValue(row.open ?? row.o, "open");
    const high = numberValue(row.high ?? row.h, "high");
    const low = numberValue(row.low ?? row.l, "low");
    const close = numberValue(row.close ?? row.c, "close");
    if (!Number.isFinite(time) || low > Math.min(open, close) || high < Math.max(open, close) || high < low) {
      throw fail("invalid_upstream_payload", "The historical provider returned inconsistent OHLC/timestamp values.", 502);
    }
    return { time, open, high, low, close };
  }).sort((a, b) => a.time - b.time);

  const deduped = [];
  for (const bar of bars) {
    if (deduped.length && deduped[deduped.length - 1].time === bar.time) deduped[deduped.length - 1] = bar;
    else deduped.push(bar);
  }
  if (deduped.length < 2) throw fail("insufficient_history", "At least two distinct hourly observations are required.", 502);
  return deduped;
}

function summarize(symbol, bars, nowMs, cacheHit, cacheAgeSeconds) {
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (last.time > nowMs + 5 * 60_000) {
    throw fail("future_upstream_timestamp", "The historical provider returned a future-dated bar.", 502);
  }
  const returns = [];
  let peak = first.close;
  let maxDrawdown = 0;
  let highest = first.high;
  let lowest = first.low;
  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    highest = Math.max(highest, bar.high);
    lowest = Math.min(lowest, bar.low);
    peak = Math.max(peak, bar.close);
    maxDrawdown = Math.min(maxDrawdown, ((bar.close / peak) - 1) * 100);
    if (i > 0) returns.push((bar.close / bars[i - 1].close - 1) * 100);
  }
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  const hourlyStdDev = Math.sqrt(variance);
  const ageHours = Math.max(0, (nowMs - last.time) / 3_600_000);

  return {
    provider: "Market History",
    symbol,
    status: ageHours > MAX_BAR_AGE_HOURS ? "stale" : "available",
    dataMode: "historical_hourly_derived_summary",
    interval: "1h",
    source: "stocks",
    sample: {
      barsAnalyzed: bars.length,
      windowStart: new Date(first.time).toISOString(),
      windowEnd: new Date(last.time).toISOString(),
      latestBarAgeHours: Number(ageHours.toFixed(2)),
      freshnessStatus: ageHours > MAX_BAR_AGE_HOURS ? "stale" : "recent"
    },
    metrics: {
      windowReturnPct: Number(((last.close / first.close - 1) * 100).toFixed(4)),
      hourlyReturnStdDevPct: Number(hourlyStdDev.toFixed(4)),
      maxDrawdownPct: Number(maxDrawdown.toFixed(4)),
      windowRangePct: Number(((highest - lowest) / first.close * 100).toFixed(4))
    },
    cache: { hit: cacheHit, ageSeconds: cacheAgeSeconds },
    rawSeriesIncluded: false,
    forecastGenerated: false,
    decision: "abstain",
    disclaimer: "Derived historical summary only. It is not a real-time quote, a price forecast, or investment advice."
  };
}

/**
 * Free, no-key Market History preview. The API terms permit derived analyses but prohibit
 * republishing its raw bars, so this adapter never returns raw OHLC values or the series.
 */
export function createMarketHistoryPreviewService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? Math.min(options.timeoutMs, 10_000) : FETCH_TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const enabled = typeof options.enabled === "boolean"
    ? options.enabled
    : String(process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED || "").trim().toLowerCase() === "true";
  const cache = new Map();

  function getSources() {
    return {
      provider: "Market History",
      status: enabled ? "free_preview_not_yet_live_verified" : "disabled_by_deployment_config",
      enabled,
      apiKeyRequired: false,
      authentication: "none_for_single_ticker_hourly_preview",
      endpoint: "https://getmarkethistory.com/api/v1/bars/stocks/{ticker}/1h?format=json",
      coverage: "Historical hourly preview for listed tickers in the provider's stocks dataset; Indian NSE/BSE coverage is not confirmed.",
      maximumBars: 100,
      cacheTtlSeconds: Math.floor(cacheTtlMs / 1000),
      rawBarsReturnedToClient: false,
      forecastGenerated: false,
      limitations: [
        "This is historical hourly data, not a live or consolidated quote.",
        "Free no-key preview is limited to one ticker and the provider's public sample.",
        "Only derived summary metrics are returned; raw bars are never republished by this adapter.",
        "Provider availability, coverage and freshness can change without notice; there is no SLA.",
        "Unsupported symbols return a controlled unavailable response. There is no fabricated fallback."
      ],
      documentation: "https://getmarkethistory.com/docs/quickstart",
      terms: "https://getmarkethistory.com/docs/terms"
    };
  }

  async function getSummary(rawSymbol) {
    const symbol = validSymbol(rawSymbol);
    if (!enabled) throw fail("provider_disabled", "The free historical preview is disabled on this deployment.", 503);
    const currentMs = now();
    const cached = cache.get(symbol);
    if (cached && currentMs >= cached.cachedAt && currentMs - cached.cachedAt < cacheTtlMs) {
      return summarize(symbol, cached.bars, currentMs, true, Math.floor((currentMs - cached.cachedAt) / 1000));
    }

    const url = BASE_URL + "/api/v1/bars/stocks/" + encodeURIComponent(symbol) + "/1h?format=json";
    let response;
    try {
      const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
      response = await fetchImpl(url, {
        method: "GET",
        headers: { accept: "application/json" },
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      throw fail(timedOut ? "provider_timeout" : "provider_unavailable", "Free historical market data could not be reached.", 503);
    }

    if (!response || !response.ok) {
      if (response?.status === 400 || response?.status === 404) {
        throw fail("unsupported_symbol", "The free historical preview does not include this symbol or interval.", 404);
      }
      if (response?.status === 429) {
        throw fail("provider_rate_limited", "The free historical preview is rate-limited. Try again later.", 503);
      }
      throw fail("provider_unavailable", "The free historical provider returned an unsuccessful response.", 503);
    }

    let body;
    try { body = await response.text(); }
    catch { throw fail("invalid_upstream_json", "The historical provider response could not be read.", 502); }
    if (Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES) {
      throw fail("upstream_payload_too_large", "The historical provider response exceeded the safe size limit.", 502);
    }
    const bars = parseRows(body);
    const summary = summarize(symbol, bars, currentMs, false, 0);
    cache.set(symbol, { bars, cachedAt: currentMs });
    if (cache.size > 250) cache.delete(cache.keys().next().value);
    return summary;
  }

  return { getSources, getSummary };
}
