function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
function emaSeries(values, period) {
  const result = Array(values.length).fill(null);
  if (values.length < period) return result;
  let current = average(values.slice(0, period));
  result[period - 1] = current;
  const alpha = 2 / (period + 1);
  for (let index = period; index < values.length; index += 1) {
    current = values[index] * alpha + current * (1 - alpha);
    result[index] = current;
  }
  return result;
}
function rsi14(closes) {
  if (closes.length < 15) return null;
  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= 14; index += 1) {
    const difference = closes[index] - closes[index - 1];
    gains += Math.max(0, difference);
    losses += Math.max(0, -difference);
  }
  let averageGain = gains / 14;
  let averageLoss = losses / 14;
  for (let index = 15; index < closes.length; index += 1) {
    const difference = closes[index] - closes[index - 1];
    averageGain = (averageGain * 13 + Math.max(0, difference)) / 14;
    averageLoss = (averageLoss * 13 + Math.max(0, -difference)) / 14;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  return 100 - (100 / (1 + averageGain / averageLoss));
}
function pct(value) { return Number(value.toFixed(4)); }

/**
 * Calculate non-price technical indicators from server-held daily bars.
 * Returns bounded percentages/oscillators only; never returns a price level or candle.
 */
export function calculateHistoricalTechnicalIndicators(bars) {
  const closes = Array.isArray(bars)
    ? bars.map((bar) => Number(bar?.close)).filter((value) => Number.isFinite(value) && value > 0)
    : [];
  const base = {
    status: "insufficient_history",
    method: "SMA20/SMA50 distance, Wilder RSI14 and MACD(12,26,9)",
    sampleBars: closes.length,
    movingAverage20DistancePct: null,
    movingAverage50DistancePct: null,
    rsi14: null,
    rsi14State: "unavailable",
    macdHistogramPctOfClose: null,
    macdState: "unavailable",
    trendState: "unavailable",
    rawPricesReturned: false,
    limitations: [
      "Technical indicators are calculated from a single provider's raw/as-traded daily closes, without split/dividend adjustment.",
      "Indicators describe historical price behaviour; they do not model news, fundamentals, liquidity, future catalysts or regime shifts.",
      "No exact prices, raw candles, volume or price series are returned. This is not an investment signal."
    ]
  };
  if (closes.length < 50) {
    return { ...base, reason: "At least 50 valid daily observations are required for the SMA50-based technical view." };
  }
  const last = closes[closes.length - 1];
  const sma20 = average(closes.slice(-20));
  const sma50 = average(closes.slice(-50));
  const rsi = rsi14(closes);
  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);
  const macd = closes.map((_, index) =>
    ema12[index] === null || ema26[index] === null ? null : ema12[index] - ema26[index]
  );
  const validMacd = macd.filter((value) => value !== null);
  const signalValues = emaSeries(validMacd, 9);
  const macdLine = macd[macd.length - 1];
  const signalLine = signalValues[signalValues.length - 1];
  const histogram = macdLine === null || signalLine === null ? null : macdLine - signalLine;
  const trendState = last > sma20 && sma20 > sma50
    ? "uptrend"
    : last < sma20 && sma20 < sma50
      ? "downtrend"
      : "mixed";
  return {
    ...base,
    status: "available",
    movingAverage20DistancePct: pct((last / sma20 - 1) * 100),
    movingAverage50DistancePct: pct((last / sma50 - 1) * 100),
    rsi14: rsi === null ? null : pct(rsi),
    rsi14State: rsi === null ? "unavailable" : rsi >= 70 ? "overbought_zone" : rsi <= 30 ? "oversold_zone" : "neutral_zone",
    macdHistogramPctOfClose: histogram === null ? null : pct(histogram / last * 100),
    macdState: histogram === null ? "unavailable" : histogram > 0 ? "positive_momentum" : histogram < 0 ? "negative_momentum" : "neutral_momentum",
    trendState,
    reason: "Derived technical indicators from " + closes.length + " daily observations."
  };
}
