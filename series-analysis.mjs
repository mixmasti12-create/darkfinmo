import { createMarketRecord, MARKET_RECORD_SCHEMA_VERSION } from "./market-record.mjs";

const MIN_POINTS = 20;
const MAX_POINTS = 200;
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 ._:-]{0,31}$/;

function invalid(code, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = 400;
  return error;
}
function mean(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}
function movingAverage(values, period) {
  return values.length < period ? null : mean(values.slice(-period));
}
function percentChange(start, end) {
  return ((end / start) - 1) * 100;
}
function normalizeZonedTimestamp(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const hour = Number(match[4]), minute = Number(match[5]), second = Number(match[6] || 0);
  const offsetHour = Number(match[10] || 0), offsetMinute = Number(match[11] || 0);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] ||
      hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}

/** Descriptive statistics for caller-supplied prices; never generates a forecast. */
export function analyzeCloseSeries(input) {
  const receivedAt = new Date().toISOString();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('invalid_payload', 'Provide an object with a symbol and a points array.');
  }
  if (typeof input.symbol !== 'string' || !SYMBOL_PATTERN.test(input.symbol.trim().toUpperCase())) {
    throw invalid('invalid_symbol', 'Symbol must contain 1–32 safe letters, digits, spaces, dots, underscores, colons, or hyphens.');
  }
  if (!Array.isArray(input.points)) {
    throw invalid('invalid_points', 'Provide a points array of timestamped closing prices.');
  }
  if (input.points.length < MIN_POINTS) {
    throw invalid('insufficient_observations', `At least ${MIN_POINTS} observations are required for descriptive analysis.`);
  }
  if (input.points.length > MAX_POINTS) {
    throw invalid('too_many_observations', `No more than ${MAX_POINTS} observations may be submitted per request.`);
  }
  const points = input.points.map((point, index) => {
    if (!point || typeof point !== 'object' || Array.isArray(point)) {
      throw invalid('invalid_point', `Observation ${index + 1} must be an object.`);
    }
    const timestamp = normalizeZonedTimestamp(point.timestamp);
    if (!timestamp) {
      throw invalid('invalid_timestamp', `Observation ${index + 1} must be a valid ISO 8601 timestamp with an explicit timezone.`);
    }
    if (typeof point.close !== 'number' || !Number.isFinite(point.close) || point.close <= 0) {
      throw invalid('invalid_close', `Observation ${index + 1} must have a finite positive numeric close.`);
    }
    return { timestamp, close: point.close };
  });
  for (let i = 1; i < points.length; i += 1) {
    if (Date.parse(points[i].timestamp) <= Date.parse(points[i - 1].timestamp)) {
      throw invalid('invalid_timestamp_order', 'Timestamps must be strictly increasing with no duplicates.');
    }
  }
  const closes = points.map((point) => point.close);
  const barReturnsPct = closes.slice(1).map((close, index) => percentChange(closes[index], close));
  const averageReturn = mean(barReturnsPct);
  const variance = barReturnsPct.length > 1
    ? barReturnsPct.reduce((total, value) => total + ((value - averageReturn) ** 2), 0) / (barReturnsPct.length - 1)
    : 0;
  const volatilityPctPerBar = Math.sqrt(variance);
  let peak = closes[0];
  let maxDrawdownPct = 0;
  for (const close of closes) {
    if (close > peak) peak = close;
    const drawdown = ((close / peak) - 1) * 100;
    if (drawdown < maxDrawdownPct) maxDrawdownPct = drawdown;
  }
  const sma5 = movingAverage(closes, 5);
  const sma20 = movingAverage(closes, 20);
  const delta = ((closes.at(-1) / sma20) - 1) * 100;
  const trend = Math.abs(delta) < 0.1 ? 'near_sma20' : delta > 0 ? 'above_sma20' : 'below_sma20';
  const checkedAt = new Date().toISOString();
  const symbol = input.symbol.trim().toUpperCase();
  const provenance = createMarketRecord({
    symbol, assetClass: "unknown", exchange: null, currency: null, interval: "unknown",
    providerId: "user-supplied-series", providerName: "User-supplied time series",
    sourceTime: points.at(-1).timestamp, sourceTimeType: "observation_timestamp_range_end",
    observedFrom: points[0].timestamp, observedThrough: points.at(-1).timestamp,
    retrievedAt: null, receivedAt, checkedAt, freshnessStatus: "unverified", ageSeconds: null, ageDays: null,
    cacheHit: false, cacheAgeSeconds: 0, cacheTtlSeconds: 0,
    rightsStatus: "user_supplied_rights_unverified", sourceVerified: false,
    qualityFlags: ["source_not_independently_verified", "currency_not_declared", "exchange_not_declared", "interval_not_declared"]
  });
  return {
    symbol,
    source: 'user_supplied',
    sourceVerified: false,
    recordSchemaVersion: MARKET_RECORD_SCHEMA_VERSION,
    receivedAt,
    checkedAt,
    provenance,
    observations: points.length,
    firstTimestamp: points[0].timestamp,
    lastTimestamp: points.at(-1).timestamp,
    firstClose: closes[0],
    lastClose: closes.at(-1),
    totalReturnPct: percentChange(closes[0], closes.at(-1)),
    trailingReturn5BarsPct: closes.length >= 6 ? percentChange(closes.at(-6), closes.at(-1)) : null,
    trailingReturn20BarsPct: closes.length >= 21 ? percentChange(closes.at(-21), closes.at(-1)) : null,
    sma5,
    sma20,
    trend,
    volatilityPctPerBar,
    maxDrawdownPct,
    decision: 'abstain',
    forecast: { status: 'not_generated', reason: 'This endpoint reports historical descriptive statistics only; no validated forecasting model is connected.' },
    limitations: [
      'Prices were supplied by the caller and have not been independently verified.',
      'Volatility is the sample standard deviation of observed close-to-close percentage changes per bar; it is not annualized.',
      'Moving averages and historical returns describe the supplied sample and do not predict future performance.',
      'No buy/sell recommendation, probability, target, or expected profit was generated.'
    ]
  };
}
