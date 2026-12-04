import { createMarketRecord, MARKET_RECORD_SCHEMA_VERSION } from "./market-record.mjs";
import { buildHistoricalDistributionForecast } from "./historical-distribution-forecast.mjs";
import { calculateHistoricalTechnicalIndicators } from "./market-technical-indicators.mjs";
import { buildMultiHorizonDecision } from "./src/multi-horizon-decision.js";

const BASE_URL = "https://getmarkethistory.com";
const FETCH_TIMEOUT_MS = 6_000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_RESPONSE_BYTES = 500_000;
const MAX_PREVIEW_BARS = 600;
const MAX_HISTORY_DAYS = 730;
const MAX_BAR_AGE_HOURS = 24 * 7;
const DEFAULT_REQUESTS_PER_HOUR = 30;
const MIN_PROVIDER_REQUEST_INTERVAL_MS = 30_000;
const MAX_CACHE_ENTRIES = 250;
const MAX_SYMBOL_LENGTH = 16;

function providerDateRange(nowMs) {
  const end = new Date(nowMs);
  const start = new Date(nowMs - MAX_HISTORY_DAYS * 24 * 60 * 60 * 1000);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

function fail(code, message, statusCode = 503) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function validSymbol(raw) {
  if (typeof raw !== "string") throw fail("invalid_symbol", "Enter a valid US-listed ticker symbol.", 400);
  const symbol = raw.trim().toUpperCase();
  if (!symbol || symbol.length > MAX_SYMBOL_LENGTH || !/^[A-Z0-9][A-Z0-9.^-]*$/.test(symbol)) {
    throw fail("invalid_symbol", "Ticker must contain 1–16 letters, numbers, dots, hyphens, or a leading index caret.", 400);
  }
  return symbol;
}

function numberValue(raw, field, allowZero = false) {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || (allowZero ? value < 0 : value <= 0)) {
    throw fail("invalid_upstream_payload", "The historical provider returned an invalid " + field + ".", 502);
  }
  return value;
}

function timestampMs(raw) {
  let value;
  if (typeof raw === "number" || (typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw.trim()))) {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) return NaN;
    if (numeric >= 1e18) value = numeric / 1e6;
    else if (numeric >= 1e15) value = numeric / 1e3;
    else if (numeric >= 1e12) value = numeric;
    else value = numeric * 1e3;
  } else if (typeof raw === "string") {
    value = Date.parse(raw);
  }
  return Number.isFinite(value) && value > 0 ? value : NaN;
}

function buildResearchCandidate(bars) {
  const input = Array.isArray(bars) ? bars.map((bar) => ({
    timestamp: new Date(bar.time).toISOString(),
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    sourceStatus: "provider_unverified",
  })) : [];
  try {
    const report = buildMultiHorizonDecision(input, {
      horizons: [1, 5, 20],
      transactionCostBps: 30,
      validationFraction: 0.65,
      holdoutFraction: 0.20,
      trialInventoryComplete: false,
      declaredTrialCount: null,
    });
    return {
      engine: report.engine,
      modelVersion: report.modelVersion,
      status: report.status,
      sourceStatus: report.sourceStatus,
      asOf: report.asOf,
      generatedAt: report.generatedAt,
      selectionBiasAuditStatus: report.selectionBiasAudit?.status ?? "unavailable",
      directionalDecisionEnabled: false,
      horizons: report.horizons.slice(0, 3).map((item) => ({
        horizonBars: item.horizonBars,
        stance: item.stance,
        currentRegime: item.currentRegime,
        validationStatus: item.validationStatus,
        holdoutStatus: item.holdoutStatus,
        decisionEligibilityStatus: item.decisionEligibilityStatus,
        sampleCount: item.sampleCount,
        currentClassCounts: item.currentClassCounts,
        probabilityUpPct: item.probabilityUpPct,
        probabilityDownPct: item.probabilityDownPct,
        probabilityFlatPct: item.probabilityFlatPct,
        meanNetReturnPct: item.meanNetReturnPct,
        medianNetReturnPct: item.medianNetReturnPct,
        percentile5NetReturnPct: item.percentile5NetReturnPct,
        percentile95NetReturnPct: item.percentile95NetReturnPct,
        validationPredictionCount: item.validationPredictionCount,
        validationClassCounts: item.validationClassCounts,
        modelBrierScore: item.modelBrierScore,
        rollingPriorBrierScore: item.rollingPriorBrierScore,
        uniformBrierScore: item.uniformBrierScore,
        modelLogLossScore: item.modelLogLossScore,
        rollingPriorLogLossScore: item.rollingPriorLogLossScore,
        uniformLogLossScore: item.uniformLogLossScore,
        holdoutPredictionCount: item.holdoutPredictionCount,
        holdoutClassCounts: item.holdoutClassCounts,
        holdoutModelBrierScore: item.holdoutModelBrierScore,
        holdoutRollingPriorBrierScore: item.holdoutRollingPriorBrierScore,
        holdoutUniformBrierScore: item.holdoutUniformBrierScore,
        holdoutModelLogLossScore: item.holdoutModelLogLossScore,
        holdoutRollingPriorLogLossScore: item.holdoutRollingPriorLogLossScore,
        holdoutUniformLogLossScore: item.holdoutUniformLogLossScore,
        minimumSettledOutcomesPerClass: item.minimumSettledOutcomesPerClass,
        selectionBiasAuditStatus: item.selectionBiasAuditStatus,
      })),
      limitations: report.limitations.slice(0, 8),
    };
  } catch (error) {
    return {
      engine: "DarkFinMo multi-horizon decision research",
      modelVersion: "unavailable",
      status: "unavailable",
      sourceStatus: "provider_unverified",
      asOf: input.at(-1)?.timestamp ?? null,
      generatedAt: new Date().toISOString(),
      selectionBiasAuditStatus: "unavailable",
      directionalDecisionEnabled: false,
      horizons: [],
      reason: error instanceof Error ? error.message.slice(0, 220) : "The research candidate could not be evaluated.",
      limitations: ["The research candidate is not an approved production forecast."],
    };
  }
}

function parseRows(body, expectedSymbol) {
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
    rows = [payload.bars, payload.data, payload.results, payload.rows, payload.items].find(Array.isArray);
    if (!rows && ("timestamp" in payload || "time" in payload || "t" in payload)) rows = [payload];
  }
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > MAX_PREVIEW_BARS) {
    throw fail("invalid_upstream_payload", "The historical provider returned an unexpected number of daily bars.", 502);
  }

  const parsed = rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw fail("invalid_upstream_payload", "The historical provider returned an invalid daily bar.", 502);
    }
    if (row.symbol !== undefined && String(row.symbol).trim().toUpperCase() !== expectedSymbol) {
      throw fail("invalid_upstream_payload", "The historical provider returned a different ticker than requested.", 502);
    }
    if (row.is_gap === true || (Number(row.gap_fill_method) || 0) !== 0) {
      throw fail("invalid_upstream_payload", "Synthetic gap-filled bars are not accepted.", 502);
    }
    const time = timestampMs(row.timestamp ?? row.time ?? row.datetime ?? row.date ?? row.t);
    const open = numberValue(row.open ?? row.o, "open");
    const high = numberValue(row.high ?? row.h, "high");
    const low = numberValue(row.low ?? row.l, "low");
    const close = numberValue(row.close ?? row.c, "close");
    if (!Number.isFinite(time) || low > Math.min(open, close) || high < Math.max(open, close) || high < low) {
      throw fail("invalid_upstream_payload", "The historical provider returned inconsistent OHLC or timestamp values.", 502);
    }
    if (row.volume !== undefined && row.volume !== null) numberValue(row.volume, "volume", true);
    return { time, open, high, low, close };
  }).sort((a, b) => a.time - b.time);

  const deduped = [];
  for (const bar of parsed) {
    if (deduped.length && deduped[deduped.length - 1].time === bar.time) deduped[deduped.length - 1] = bar;
    else deduped.push(bar);
  }
  if (deduped.length < 2) throw fail("insufficient_history", "At least two distinct daily observations are required.", 502);
  return deduped;
}

function standardDeviation(values) {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function round(value) {
  return Number(value.toFixed(4));
}

function buildWeeklyIndexedTrend(bars) {
  const buckets = new Map();
  const dayMs = 24 * 60 * 60 * 1000;
  for (const bar of bars) {
    const date = new Date(bar.time);
    const utcDay = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    const weekStart = new Date(utcDay - daysSinceMonday * dayMs).toISOString().slice(0, 10);
    const existing = buckets.get(weekStart);
    if (existing) existing.close = bar.close;
    else buckets.set(weekStart, { date: weekStart, close: bar.close });
  }
  const weeks = [...buckets.values()].slice(-104);
  const firstClose = weeks[0]?.close;
  const points = Number.isFinite(firstClose) && firstClose > 0
    ? weeks.map((week) => ({ date: week.date, indexedClose: round((week.close / firstClose) * 100) }))
    : [];
  return {
    type: "indexed_weekly_close",
    interval: "1w",
    basis: "first_week_close_100",
    indexBase: 100,
    points,
    rawPricesReturned: false
  };
}

function summarize(symbol, bars, options) {
  const { nowMs, retrievedAt, cacheHit, cacheAgeSeconds, cacheTtlSeconds } = options;
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (last.time > nowMs + 5 * 60_000) {
    throw fail("future_upstream_timestamp", "The historical provider returned a future-dated daily bar.", 502);
  }

  const ageHours = Math.max(0, (nowMs - last.time) / 3_600_000);
  const dailyReturns = [];
  let peak = first.close;
  let maxDrawdownPct = 0;
  let highest = first.high;
  let lowest = first.low;
  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    highest = Math.max(highest, bar.high);
    lowest = Math.min(lowest, bar.low);
    peak = Math.max(peak, bar.close);
    maxDrawdownPct = Math.min(maxDrawdownPct, (bar.close / peak - 1) * 100);
    if (i > 0) dailyReturns.push((bar.close / bars[i - 1].close - 1) * 100);
  }

  const maxBarAgeDays = ageHours / 24;
  const stale = ageHours > MAX_BAR_AGE_HOURS;
  const checkedAt = new Date(nowMs).toISOString();
  const sourceTime = new Date(last.time).toISOString();
  const observedFrom = new Date(first.time).toISOString().slice(0, 10);
  const observedThrough = new Date(last.time).toISOString().slice(0, 10);
  const freshnessStatus = stale ? "stale" : ageHours < 24 ? "fresh" : "delayed";
  const provenance = createMarketRecord({
    symbol,
    assetClass: "equity",
    exchange: "US consolidated tape",
    currency: "USD",
    interval: "1d",
    providerId: "getmarkethistory-stocks-us",
    providerName: "GetMarketHistory · US consolidated tape",
    sourceTime,
    sourceTimeType: "bar_open_timestamp",
    retrievedAt,
    receivedAt: null,
    checkedAt,
    observedFrom,
    observedThrough,
    freshnessStatus,
    ageSeconds: Math.round(ageHours * 3600),
    ageDays: Number(maxBarAgeDays.toFixed(2)),
    cacheHit,
    cacheAgeSeconds,
    cacheTtlSeconds,
    rightsStatus: "terms_permitted_derived_outputs",
    sourceVerified: false,
    qualityFlags: [
      "daily_historical_bars",
      "raw_as_traded_values",
      "us_consolidated_tape",
      "derived_summary_only",
      "raw_bars_not_disclosed",
      "provider_response_received",
      "ohlc_payload_validated",
      "not_independently_cross_checked",
      "not_a_live_quote",
      "derived_weekly_index_chart",
      "exact_daily_prices_withheld",
      ...(stale ? ["source_data_stale"] : [])
    ]
  });

  const historicalForecast = buildHistoricalDistributionForecast(bars, {
    nowMs,
    maxBarAgeHours: MAX_BAR_AGE_HOURS
  });
  const technicalIndicators = calculateHistoricalTechnicalIndicators(bars);
  const modelResearch = buildResearchCandidate(bars);

  return {
    provider: "GetMarketHistory",
    symbol,
    dataset: "stocks/us",
    status: stale ? "stale" : "available",
    dataMode: "historical_daily_derived_summary_with_weekly_indexed_chart",
    interval: "1d",
    currency: "USD",
    sourceVenue: "US consolidated tape",
    retrievedAt,
    checkedAt,
    sample: {
      barsAnalyzed: bars.length,
      windowStart: new Date(first.time).toISOString(),
      windowEnd: sourceTime,
      latestBarAgeHours: round(ageHours),
      freshnessStatus
    },
    chart: buildWeeklyIndexedTrend(bars),
    technicalIndicators,
    modelResearch,
    metrics: {
      windowReturnPct: round((last.close / first.close - 1) * 100),
      dailyReturnStdDevPct: round(standardDeviation(dailyReturns)),
      maxDrawdownPct: round(maxDrawdownPct),
      windowRangePct: round((highest - lowest) / first.close * 100),
      positiveDays: dailyReturns.filter((value) => value > 0).length,
      negativeDays: dailyReturns.filter((value) => value < 0).length,
      unchangedDays: dailyReturns.filter((value) => value === 0).length
    },
    provenance,
    cache: { hit: cacheHit, ageSeconds: cacheAgeSeconds, ttlSeconds: cacheTtlSeconds },
    rawSeriesIncluded: false,
    rawBarsReturnedToClient: false,
    forecast: historicalForecast,
    forecastGenerated: historicalForecast.generated,
    decision: "abstain",
    disclaimer: "Historical US stocks/ETF daily bars only; the provider guide describes sessions as published at least 48 hours after the session, but its Terms provide no latency guarantee; check the actual latest-bar timestamp and age shown above. Bars are raw/as-traded and not adjusted for splits or dividends. The provider response is schema-checked but not independently cross-checked against a second source. The displayed weekly chart is a rebased derived index (first week = 100), not exact prices or raw candles. An experimental historical-return distribution may be included when fresh non-overlapping samples are sufficient. A separate regime-analogue candidate may include probabilities and benchmark diagnostics, but directional decisions remain blocked until chronological validation, final holdout, class-coverage and trial-inventory gates all pass. Neither output is a personalised investment recommendation. India/NSE/BSE data and broker execution data are not provided. Raw bars, volume and exact price levels are withheld."
  };
}

/**
 * Keyless daily US-equity sample. Provider terms permit derived works, not redistribution
 * of raw bars. This adapter keeps daily bars server-side and returns derived metrics,
 * an indexed weekly trend chart and experimental return distributions. Set the deployment
 * flag to "false" to disable the provider route.
 */
export function createMarketHistoryPreviewService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? Math.min(options.timeoutMs, 10_000) : FETCH_TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0 ? options.cacheTtlMs : CACHE_TTL_MS;
  const configuredEnabled = String(process.env.DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED ?? "").trim().toLowerCase();
  const enabled = typeof options.enabled === "boolean"
    ? options.enabled
    : !["false", "0", "off", "disabled"].includes(configuredEnabled);
  const configuredRequestLimit = Number.isInteger(options.requestsPerHour) ? options.requestsPerHour : DEFAULT_REQUESTS_PER_HOUR;
  const requestsPerHour = Math.max(1, Math.min(120, configuredRequestLimit));
  const cache = new Map();
  const inFlight = new Map();
  const requestTimes = [];
  const testOnlyInitialCooldownMs = options.testOnlyInitialCooldownMs === 0 ? 0 : MIN_PROVIDER_REQUEST_INTERVAL_MS;
  let lastProviderRequestAt = now() - (MIN_PROVIDER_REQUEST_INTERVAL_MS - testOnlyInitialCooldownMs);

  function getSources() {
    return {
      provider: "GetMarketHistory",
      status: enabled ? "enabled_historical_daily_summary" : "disabled_by_deployment_config",
      enabled,
      apiKeyRequired: false,
      dataset: "stocks/us",
      endpoint: "https://getmarkethistory.com/api/v1/bars/stocks/us/{ticker}/1d?start={start}&end={end}",
      maximumHistoryDays: MAX_HISTORY_DAYS,
      coverage: "US exchange-listed stocks and ETFs in the provider's stocks/us dataset; OTC is excluded. India/NSE/BSE datasets are not used. Coverage for an individual ticker is confirmed by the provider response.",
      sourceVenue: "US consolidated tape (all US exchanges)",
      interval: "1d",
      maximumBars: MAX_PREVIEW_BARS,
      cacheTtlSeconds: Math.floor(cacheTtlMs / 1000),
      localRequestLimitPerHour: requestsPerHour,
      localRequestIntervalSeconds: MIN_PROVIDER_REQUEST_INTERVAL_MS / 1000,
      providerAddressLimitSeconds: 30,
      startupCooldownSeconds: MIN_PROVIDER_REQUEST_INTERVAL_MS / 1000,
      singleInstanceRateLimiter: true,
      rawBarsReturnedToClient: false,
      rawRedistributionAllowed: false,
      derivedWorksPermitted: true,
      rightsStatus: "terms_permitted_derived_outputs",
      experimentalForecasts: "derived_historical_distribution_when_fresh_sample_floor_met",
      multiHorizonModelResearch: "walk_forward_and_holdout_candidate_with_trial_inventory_gate",
      directionalDecisionsEnabled: false,
      validatedForecasts: false,
      forecastGenerated: "conditional_on_source_history",
      limitations: [
        "Historical daily bars only; the keyless date-range sample covers up to two years; not streaming, live, intraday, broker or execution prices.",
        "The provider guide describes sessions as published at least 48 hours after the session, but the Terms provide no latency guarantee and warn data may be late or revised; each result exposes the actual latest-bar timestamp and age, and is never labelled a live quote.",
        "The keyless provider endpoint allows at most one request per IP address every 30 seconds; DarkFinMo enforces the same spacing plus a stricter 30-request rolling-hour budget per process. A fresh process waits 30 seconds before its first upstream request so a restart cannot reset the provider-address cooldown.",
        "The limiter is process-local; do not horizontally scale this adapter without replacing it with a shared per-egress-IP limiter.",
        "Indian NSE/BSE datasets are not provided by this adapter; individual US ticker coverage must be confirmed by the provider response.",
        "Only derived statistics and a weekly index rebased to 100 are returned. Raw OHLCV bars, exact closes and volume are not republished.",
        "Provider bars are raw/as-traded, not split- or dividend-adjusted; corporate-action discontinuities may affect derived returns and drawdown.",
        "The provider response is schema-checked but not independently cross-checked against a second data provider.",
        "Provider terms permit derived works that do not allow recipients to reconstruct the raw bars in bulk; raw data redistribution is prohibited.",
        "Provider availability and freshness can change without notice; there is no service-level agreement.",
        "An experimental distribution of non-overlapping 5- and 20-session historical returns may be generated when enough fresh observations exist; it is not prospectively validated, calibrated or a buy/sell decision."
      ],
      documentation: "https://getmarkethistory.com/docs/quickstart",
      coverageDocumentation: "https://getmarkethistory.com/docs/coverage",
      terms: "https://getmarkethistory.com/docs/terms"
    };
  }

  function currentCacheInfo(cached, currentMs) {
    return {
      hit: true,
      ageSeconds: Math.max(0, Math.floor((currentMs - cached.cachedAt) / 1000)),
      ttlSeconds: Math.floor(cacheTtlMs / 1000)
    };
  }

  function enforceLocalRequestLimit(currentMs) {
    if (lastProviderRequestAt !== null && currentMs - lastProviderRequestAt < MIN_PROVIDER_REQUEST_INTERVAL_MS) {
      const retryAfterSeconds = Math.ceil((MIN_PROVIDER_REQUEST_INTERVAL_MS - (currentMs - lastProviderRequestAt)) / 1000);
      throw fail("local_request_interval", "The provider permits only one keyless request per IP every 30 seconds. Retry in about " + retryAfterSeconds + " seconds or use the cached result.", 429);
    }
    const cutoff = currentMs - 60 * 60 * 1000;
    while (requestTimes.length && requestTimes[0] <= cutoff) requestTimes.shift();
    if (requestTimes.length >= requestsPerHour) {
      throw fail("local_request_limit", "DarkFinMo reached its conservative hourly limit for free historical requests. Use CSV import or retry after the rolling hour resets.", 429);
    }
    requestTimes.push(currentMs);
    lastProviderRequestAt = currentMs;
  }

  async function retrieveBars(symbol) {
    const range = providerDateRange(now());
    const url = BASE_URL + "/api/v1/bars/stocks/us/" + encodeURIComponent(symbol) +
      "/1d?start=" + range.start + "&end=" + range.end;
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
      throw fail(timedOut ? "provider_timeout" : "provider_unavailable", "Free delayed historical market data could not be reached.", 503);
    }
    if (!response || !response.ok) {
      if (response?.status === 400 || response?.status === 404) {
        throw fail("unsupported_symbol", "The free US historical dataset does not include this ticker.", 404);
      }
      if (response?.status === 429) throw fail("provider_rate_limited", "The free historical provider is rate-limited. Try again later.", 503);
      throw fail("provider_unavailable", "The free historical provider returned an unsuccessful response.", 503);
    }

    let body;
    try { body = await response.text(); }
    catch { throw fail("invalid_upstream_json", "The historical provider response could not be read.", 502); }
    const retrievedAt = new Date(now()).toISOString();
    if (typeof body !== "string" || Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES) {
      throw fail("upstream_payload_too_large", "The historical provider response exceeded the safe size limit.", 502);
    }
    const bars = parseRows(body, symbol);
    return { bars, retrievedAt };
  }

  async function getSummary(rawSymbol) {
    const symbol = validSymbol(rawSymbol);
    if (!enabled) throw fail("provider_disabled", "The free delayed historical research route is not enabled on this deployment.", 503);
    const currentMs = now();
    const cached = cache.get(symbol);
    if (cached && currentMs >= cached.cachedAt && currentMs - cached.cachedAt < cacheTtlMs) {
      const info = currentCacheInfo(cached, currentMs);
      return summarize(symbol, cached.bars, {
        nowMs: currentMs,
        retrievedAt: cached.retrievedAt,
        cacheHit: true,
        cacheAgeSeconds: info.ageSeconds,
        cacheTtlSeconds: info.ttlSeconds
      });
    }
    if (inFlight.has(symbol)) return inFlight.get(symbol);

    enforceLocalRequestLimit(currentMs);
    const pending = (async () => {
      const result = await retrieveBars(symbol);
      const checkedAtMs = now();
      const payload = summarize(symbol, result.bars, {
        nowMs: checkedAtMs,
        retrievedAt: result.retrievedAt,
        cacheHit: false,
        cacheAgeSeconds: 0,
        cacheTtlSeconds: Math.floor(cacheTtlMs / 1000)
      });
      cache.set(symbol, { bars: result.bars, retrievedAt: result.retrievedAt, cachedAt: checkedAtMs });
      if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
      return payload;
    })();
    inFlight.set(symbol, pending);
    try {
      return await pending;
    } finally {
      inFlight.delete(symbol);
    }
  }

  return Object.freeze({ getSources, getSummary });
}
