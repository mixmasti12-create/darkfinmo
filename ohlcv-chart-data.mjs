const DEFAULT_MAX_CHART_BARS = 50_000;
const MAX_ALLOWED_CHART_BARS = 50_000;

function fail(message) {
  throw new TypeError(message);
}

/**
 * Validate and prepare original OHLCV observations for a candlestick chart.
 * Timestamps are epoch milliseconds from the import parser; prices are never resampled.
 */
export function buildOhlcvChartSeries(bars, options = {}) {
  if (!Array.isArray(bars)) fail("The selected OHLCV rows are unavailable.");
  if (!bars.length) return { points: [], totalBars: 0, truncated: false };

  const requestedMax = Number.isInteger(options.maxBars) ? options.maxBars : DEFAULT_MAX_CHART_BARS;
  const maxBars = Math.max(1, Math.min(MAX_ALLOWED_CHART_BARS, requestedMax));
  const normalized = bars.map((raw, index) => {
    if (!raw || typeof raw !== "object") fail("Chart observation " + (index + 1) + " is not an object.");
    const time = Number(raw.time);
    const timestamp = typeof raw.timestamp === "string" ? raw.timestamp : "";
    if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(Date.parse(timestamp))) {
      fail("Chart observation " + (index + 1) + " has an invalid source timestamp.");
    }
    if (Math.abs(Date.parse(timestamp) - time) > 1000) {
      fail("Chart observation " + (index + 1) + " has conflicting timestamp fields.");
    }
    const values = ["open", "high", "low", "close"].map((field) => Number(raw[field]));
    if (values.some((value) => !Number.isFinite(value) || value <= 0)) {
      fail("Chart observation " + (index + 1) + " has an invalid OHLC value.");
    }
    const [open, high, low, close] = values;
    if (high < Math.max(open, close, low) || low > Math.min(open, close, high) || high < low) {
      fail("Chart observation " + (index + 1) + " has inconsistent high/low values.");
    }
    const volume = raw.volume === null || raw.volume === undefined ? null : Number(raw.volume);
    if (volume !== null && (!Number.isFinite(volume) || volume < 0)) {
      fail("Chart observation " + (index + 1) + " has an invalid volume value.");
    }
    return { time, timestamp, open, high, low, close, volume };
  });

  normalized.sort((a, b) => a.time - b.time);
  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index].time === normalized[index - 1].time) {
      fail("The selected OHLCV rows contain duplicate timestamps.");
    }
    if (Math.floor(normalized[index].time / 1000) === Math.floor(normalized[index - 1].time / 1000)) {
      fail("The selected OHLCV rows contain multiple observations within one chart timestamp second. A second-resolution chart cannot represent them without losing their time identity.");
    }
  }
  const points = normalized.length > maxBars ? normalized.slice(-maxBars) : normalized;
  return {
    points,
    totalBars: normalized.length,
    truncated: points.length < normalized.length,
  };
}
