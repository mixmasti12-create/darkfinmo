const FORECAST_HORIZONS = Object.freeze([5, 20]);
const MIN_NON_OVERLAPPING_SAMPLES = 20;
const DEFAULT_ROUND_TRIP_COST_BPS = 30;

function quantile(sorted, fraction) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * fraction;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return low === high ? sorted[low] : sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}
function round(value) { return Number(value.toFixed(4)); }

/**
 * Experimental, non-overlapping historical forward-return distributions.
 * Input OHLCV bars stay server-side; the output contains bounded derived statistics only.
 * This is not the validated multi-horizon decision model.
 */
export function buildHistoricalDistributionForecast(bars, options = {}) {
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const maxBarAgeHours = Number.isFinite(options.maxBarAgeHours) && options.maxBarAgeHours > 0
    ? options.maxBarAgeHours : 168;
  const costBps = Number.isFinite(options.roundTripCostBps)
    ? Math.max(0, Math.min(1_000, options.roundTripCostBps)) : DEFAULT_ROUND_TRIP_COST_BPS;
  const latest = Array.isArray(bars) && bars.length ? bars[bars.length - 1] : null;
  const asOf = latest && Number.isFinite(latest.time) ? new Date(latest.time).toISOString() : null;
  const ageHours = latest && Number.isFinite(latest.time)
    ? Math.max(0, (nowMs - latest.time) / 3_600_000) : null;
  const base = {
    schemaVersion: 1,
    kind: "historical_forward_return_distribution",
    generated: false,
    status: "insufficient_history",
    method: "non-overlapping historical forward-return distribution",
    asOf,
    generatedAt: new Date(nowMs).toISOString(),
    sourceAgeHours: ageHours === null ? null : round(ageHours),
    horizonUnit: "trading_sessions",
    roundTripCostAssumptionBps: costBps,
    horizons: [],
    reason: "At least 20 completed, non-overlapping historical windows are required for each horizon.",
    validationStatus: "not_validated",
    limitations: [
      "Experimental historical-distribution estimate, not a validated or calibrated forecasting model.",
      "Uses unconditional historical forward returns; does not model current news, earnings, regime shifts or company-specific catalysts.",
      "Historical observations are not guaranteed to be independent or representative of future market conditions.",
      "Source bars are raw/as-traded and are not adjusted for splits or dividends; corporate-action discontinuities can distort the distribution.",
      "Source is not independently cross-checked against a second provider and is not a live quote.",
      "Probabilities classify historical returns using the declared round-trip cost threshold; they are not probabilities of investment profit after taxes, market impact or personalised costs.",
      "No exact prices, raw candles, volume or trade instructions are returned."
    ]
  };
  if (!latest || !Number.isFinite(latest.time) || ageHours === null) {
    return { ...base, status: "unavailable", reason: "A valid latest source-bar timestamp is not available." };
  }
  if (ageHours > maxBarAgeHours) {
    return { ...base, status: "stale_source", reason: "The latest historical observation is too old for a current scenario estimate." };
  }
  if (!Array.isArray(bars) || bars.length < 80) return base;

  const horizons = FORECAST_HORIZONS.map((horizonBars) => {
    const returns = [];
    for (let start = 0; start + horizonBars < bars.length; start += horizonBars) {
      const startClose = Number(bars[start]?.close);
      const endClose = Number(bars[start + horizonBars]?.close);
      if (!(Number.isFinite(startClose) && startClose > 0 && Number.isFinite(endClose) && endClose > 0)) continue;
      const returnPct = (endClose / startClose - 1) * 100;
      if (Number.isFinite(returnPct)) returns.push(returnPct);
    }
    if (returns.length < MIN_NON_OVERLAPPING_SAMPLES) {
      return {
        horizonBars, generated: false, status: "insufficient_non_overlapping_samples",
        sampleCount: returns.length, minimumSampleCount: MIN_NON_OVERLAPPING_SAMPLES,
        nonOverlappingSamples: true
      };
    }
    const sorted = [...returns].sort((a, b) => a - b);
    const thresholdPct = costBps / 100;
    const up = returns.filter((value) => value > thresholdPct).length;
    const down = returns.filter((value) => value < -thresholdPct).length;
    const flat = returns.length - up - down;
    const meanReturnPct = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    return {
      horizonBars, generated: true, status: "experimental_historical_distribution",
      sampleCount: returns.length, minimumSampleCount: MIN_NON_OVERLAPPING_SAMPLES,
      nonOverlappingSamples: true, sampleStrideBars: horizonBars,
      probabilityUpPct: round(up / returns.length * 100),
      probabilityDownPct: round(down / returns.length * 100),
      probabilityFlatPct: round(flat / returns.length * 100),
      meanReturnPct: round(meanReturnPct),
      medianReturnPct: round(quantile(sorted, 0.5)),
      percentile5ReturnPct: round(quantile(sorted, 0.05)),
      percentile25ReturnPct: round(quantile(sorted, 0.25)),
      percentile75ReturnPct: round(quantile(sorted, 0.75)),
      percentile95ReturnPct: round(quantile(sorted, 0.95)),
      flatOutcomeThresholdPct: round(thresholdPct),
      evidenceStrength: returns.length >= 80 ? "limited" : "very_limited"
    };
  });
  const generated = horizons.some((item) => item.generated);
  return {
    ...base,
    generated,
    status: generated ? (horizons.every((item) => item.generated) ? "experimental_available" : "experimental_partial")
      : "insufficient_non_overlapping_history",
    reason: generated
      ? "Historical forward-return distributions are available. They have not passed prospective model validation."
      : "The available history does not contain enough non-overlapping observations for the requested horizons.",
    horizons
  };
}
