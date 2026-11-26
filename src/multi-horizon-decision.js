import { classifyMarketRegimes } from "./trading-engine.js";

export const MULTI_HORIZON_MODEL_VERSION = "regime-analogue-research-v1";
export const MULTI_HORIZON_LIMITS = Object.freeze({
  minBars: 80, maxBars: 100_000, maxHorizons: 5, maxHorizonBars: 252,
  maxAnalogueSamples: 10_000, maxValidationPredictions: 10_000,
});

function fail(message) { throw new Error(message); }
function wholeNumber(value, field, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    fail(field + " must be a whole number between " + min + " and " + max + ".");
  }
  return number;
}
function validateBars(input, asOfIndex) {
  if (!Array.isArray(input) || input.length < 2 || input.length > MULTI_HORIZON_LIMITS.maxBars) {
    fail("Provide between 2 and " + MULTI_HORIZON_LIMITS.maxBars.toLocaleString("en-IN") + " chronological OHLCV bars.");
  }
  const bars = input.slice(0, asOfIndex + 1);
  let previous = -Infinity;
  for (const bar of bars) {
    if (!bar || typeof bar !== "object") fail("Every market bar must be an object.");
    const timestamp = String(bar.timestamp ?? "");
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp)) fail("Every bar timestamp must include an explicit timezone.");
    const time = Date.parse(timestamp);
    if (!Number.isFinite(time) || time <= previous) fail("Bar timestamps must be valid and strictly increasing.");
    previous = time;
    const values = [bar.open, bar.high, bar.low, bar.close].map(Number);
    const [open, high, low, close] = values;
    if (!values.every(Number.isFinite) || values.some((value) => value <= 0) ||
        high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      fail("Every bar must contain valid positive OHLC prices.");
    }
  }
  return bars;
}
function newBucket() { return { count: 0, up: 0, down: 0, flat: 0, returns: [] }; }
function add(bucket, record, costPct) {
  bucket.count += 1;
  bucket.returns.push(record.returnPct);
  if (record.returnPct > costPct) bucket.up += 1;
  else if (record.returnPct < -costPct) bucket.down += 1;
  else bucket.flat += 1;
}
function quantile(sorted, fraction) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * fraction;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return low === high ? sorted[low] : sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}
function summarize(bucket, costPct) {
  if (!bucket.count) return null;
  const sorted = [...bucket.returns].sort((a, b) => a - b);
  const meanGross = bucket.returns.reduce((sum, value) => sum + value, 0) / bucket.count;
  return {
    sampleCount: bucket.count,
    probabilityUpPct: bucket.up / bucket.count * 100,
    probabilityDownPct: bucket.down / bucket.count * 100,
    probabilityFlatPct: bucket.flat / bucket.count * 100,
    meanGrossReturnPct: meanGross,
    meanNetReturnPct: meanGross - costPct,
    medianNetReturnPct: quantile(sorted, 0.5) - costPct,
    percentile5NetReturnPct: quantile(sorted, 0.05) - costPct,
    percentile95NetReturnPct: quantile(sorted, 0.95) - costPct,
  };
}
function brierScore(pairs) {
  if (!pairs.length) return null;
  return pairs.reduce((sum, pair) => {
    const classLoss = pair.probabilities.reduce(
      (classSum, probability, index) => classSum + (probability - pair.actual[index]) ** 2,
      0,
    );
    return sum + classLoss / 3;
  }, 0) / pairs.length;
}

function evaluateHorizon(bars, regimes, horizon, options) {
  const costPct = options.transactionCostBps / 100;
  const records = new Map();
  for (let origin = 70; origin + horizon < bars.length; origin += 1) {
    const regime = regimes[origin]?.regime;
    if (!regime || regime === "insufficient_history") continue;
    records.set(origin, {
      originIndex: origin,
      targetIndex: origin + horizon,
      regime,
      returnPct: (bars[origin + horizon].close / bars[origin].close - 1) * 100,
    });
  }

  const currentIndex = bars.length - 1;
  const currentRegime = regimes[currentIndex]?.regime ?? "insufficient_history";
  const currentBucket = newBucket();
  for (const record of records.values()) {
    if (record.targetIndex <= currentIndex && record.regime === currentRegime) add(currentBucket, record, costPct);
  }
  const currentSummary = currentRegime === "insufficient_history" ? null : summarize(currentBucket, costPct);
  const validationStart = Math.max(70 + horizon + options.minAnalogueSamples, Math.floor(bars.length * options.validationFraction));
  const trainingAll = newBucket();
  const trainingByRegime = new Map();
  const addTraining = (record) => {
    add(trainingAll, record, costPct);
    const grouped = trainingByRegime.get(record.regime) ?? newBucket();
    add(grouped, record, costPct);
    trainingByRegime.set(record.regime, grouped);
  };
  for (const record of records.values()) if (record.targetIndex <= validationStart) addTraining(record);

  const modelPairs = [];
  const basePairs = [];
  const validationEnd = bars.length - horizon - 1;
  for (let origin = validationStart; origin <= validationEnd; origin += 1) {
    const actual = records.get(origin);
    const group = trainingByRegime.get(regimes[origin]?.regime);
    if (actual && group?.count >= options.minAnalogueSamples && trainingAll.count >= options.minAnalogueSamples) {
      const actualClass = actual.returnPct > costPct ? [1, 0, 0]
        : actual.returnPct < -costPct ? [0, 1, 0] : [0, 0, 1];
      modelPairs.push({
        probabilities: [group.up / group.count, group.down / group.count, group.flat / group.count],
        actual: actualClass,
      });
      basePairs.push({
        probabilities: [trainingAll.up / trainingAll.count, trainingAll.down / trainingAll.count, trainingAll.flat / trainingAll.count],
        actual: actualClass,
      });
    }
    // Add only after the forward label has fully elapsed at the next origin.
    const matured = records.get(origin + 1 - horizon);
    if (matured && matured.targetIndex === origin + 1) addTraining(matured);
  }

  const modelBrier = brierScore(modelPairs);
  const baseBrier = brierScore(basePairs);
  let validationStatus = "insufficient_validation";
  if (currentRegime === "insufficient_history" || currentBucket.count < options.minAnalogueSamples) {
    validationStatus = "insufficient_current_regime_history";
  } else if (modelPairs.length < options.minValidationPredictions) {
    validationStatus = "insufficient_validation";
  } else if (modelBrier !== null && baseBrier !== null && modelBrier + 1e-12 < baseBrier) {
    validationStatus = "candidate_beats_base_rate";
  } else {
    validationStatus = "not_better_than_base_rate";
  }

  let stance = "ABSTAIN";
  if (validationStatus === "candidate_beats_base_rate" && currentSummary) {
    if (currentSummary.probabilityUpPct / 100 >= options.directionThreshold && currentSummary.meanNetReturnPct > 0) stance = "BUY";
    else if (currentSummary.probabilityDownPct / 100 >= options.directionThreshold && currentSummary.meanGrossReturnPct < -costPct) stance = "SELL";
    else stance = "HOLD";
  }
  return {
    horizonBars: horizon,
    asOf: bars[currentIndex].timestamp,
    currentRegime,
    stance,
    validationStatus,
    sampleCount: currentSummary?.sampleCount ?? 0,
    probabilityUpPct: currentSummary?.probabilityUpPct ?? null,
    probabilityDownPct: currentSummary?.probabilityDownPct ?? null,
    probabilityFlatPct: currentSummary?.probabilityFlatPct ?? null,
    meanGrossReturnPct: currentSummary?.meanGrossReturnPct ?? null,
    meanNetReturnPct: currentSummary?.meanNetReturnPct ?? null,
    medianNetReturnPct: currentSummary?.medianNetReturnPct ?? null,
    percentile5NetReturnPct: currentSummary?.percentile5NetReturnPct ?? null,
    percentile95NetReturnPct: currentSummary?.percentile95NetReturnPct ?? null,
    transactionCostAssumptionBpsRoundTrip: options.transactionCostBps,
    validationPredictionCount: modelPairs.length,
    validationStart: validationStart < bars.length ? bars[validationStart].timestamp : null,
    validationEnd: validationEnd >= validationStart ? bars[validationEnd].timestamp : null,
    modelBrierScore: modelBrier,
    baseRateBrierScore: baseBrier,
    brierImprovementPct: modelBrier !== null && baseBrier > 0 ? (baseBrier - modelBrier) / baseBrier * 100 : null,
  };
}

export function buildMultiHorizonDecision(inputBars, options = {}) {
  if (!Array.isArray(inputBars) || !inputBars.length) fail("Import a chronological OHLCV dataset before running decision research.");
  const asOfIndex = options.asOfIndex === undefined ? inputBars.length - 1 : Number(options.asOfIndex);
  if (!Number.isInteger(asOfIndex) || asOfIndex < 0 || asOfIndex >= inputBars.length) fail("The as-of bar index is outside the supplied dataset.");
  const bars = validateBars(inputBars, asOfIndex);
  const horizons = options.horizons ?? [1, 5, 20];
  if (!Array.isArray(horizons) || !horizons.length || horizons.length > MULTI_HORIZON_LIMITS.maxHorizons) {
    fail("Choose between 1 and " + MULTI_HORIZON_LIMITS.maxHorizons + " forecast horizons.");
  }
  const normalizedHorizons = horizons.map((value) => wholeNumber(value, "Each horizon", 1, MULTI_HORIZON_LIMITS.maxHorizonBars));
  if (new Set(normalizedHorizons).size !== normalizedHorizons.length) fail("Forecast horizons must be unique.");
  normalizedHorizons.sort((a, b) => a - b);
  const normalized = {
    minAnalogueSamples: wholeNumber(options.minAnalogueSamples ?? 20, "Minimum analogue samples", 5, MULTI_HORIZON_LIMITS.maxAnalogueSamples),
    minValidationPredictions: wholeNumber(options.minValidationPredictions ?? 30, "Minimum validation predictions", 5, MULTI_HORIZON_LIMITS.maxValidationPredictions),
    transactionCostBps: Number(options.transactionCostBps ?? 30),
    validationFraction: Number(options.validationFraction ?? 0.65),
    directionThreshold: Number(options.directionThreshold ?? 0.6),
  };
  if (!Number.isFinite(normalized.transactionCostBps) || normalized.transactionCostBps < 0 || normalized.transactionCostBps > 10_000) fail("Round-trip transaction costs must be between 0 and 10,000 basis points.");
  if (!(normalized.validationFraction >= 0.5 && normalized.validationFraction <= 0.9)) fail("Validation fraction must be between 0.5 and 0.9.");
  if (!(normalized.directionThreshold > 0.5 && normalized.directionThreshold <= 0.95)) fail("Directional threshold must be above 0.5 and no higher than 0.95.");

  const generatedAt = new Date().toISOString();
  const limitations = [
    "Research candidate from historical regime analogues; not a production forecast or investment recommendation.",
    "Rolling validation uses only outcomes whose forward horizon had fully elapsed before each prediction origin.",
    "Brier score is compared with an unconditional prior base-rate benchmark; one result does not prove stable calibration or profitability.",
    "Input OHLCV source, exchange identity, completeness, corporate actions and data-use rights are not independently verified.",
    "Horizons are imported bar counts, not calendar days; duration depends on the dataset interval.",
    "Historical analogues may fail after structural breaks, news shocks, gaps, changing costs or liquidity conditions.",
    "Transaction costs are assumed, not observed; taxes, market impact and variable slippage are not fully modeled.",
    "No current quote is fetched, no raw external price feed is inferred, and no trade is placed.",
  ];
  if (bars.length < MULTI_HORIZON_LIMITS.minBars) {
    return {
      engine: "DarkFinMo multi-horizon decision research",
      modelVersion: MULTI_HORIZON_MODEL_VERSION,
      status: "insufficient_history",
      sourceStatus: bars[bars.length - 1]?.sourceStatus ?? "unknown_unverified",
      asOf: bars[bars.length - 1]?.timestamp ?? null,
      generatedAt,
      horizons: normalizedHorizons.map((horizonBars) => ({
        horizonBars, asOf: bars[bars.length - 1]?.timestamp ?? null,
        currentRegime: "insufficient_history", stance: "ABSTAIN", validationStatus: "insufficient_history",
        sampleCount: 0, probabilityUpPct: null, probabilityDownPct: null, probabilityFlatPct: null,
        meanGrossReturnPct: null, meanNetReturnPct: null, medianNetReturnPct: null,
        percentile5NetReturnPct: null, percentile95NetReturnPct: null,
        transactionCostAssumptionBpsRoundTrip: normalized.transactionCostBps,
        validationPredictionCount: 0, validationStart: null, validationEnd: null,
        modelBrierScore: null, baseRateBrierScore: null, brierImprovementPct: null,
      })),
      limitations,
    };
  }
  const regimes = classifyMarketRegimes(bars);
  const horizonResults = normalizedHorizons.map((horizon) => evaluateHorizon(bars, regimes, horizon, normalized));
  const hasCandidate = horizonResults.some((result) => result.validationStatus === "candidate_beats_base_rate");
  const allInsufficient = horizonResults.every((result) =>
    ["insufficient_history", "insufficient_current_regime_history", "insufficient_validation"].includes(result.validationStatus),
  );
  return {
    engine: "DarkFinMo multi-horizon decision research",
    modelVersion: MULTI_HORIZON_MODEL_VERSION,
    status: allInsufficient ? "insufficient_evidence" : hasCandidate ? "research_candidate_has_benchmark_edge" : "no_benchmark_edge",
    sourceStatus: bars[bars.length - 1]?.sourceStatus ?? "unknown_unverified",
    asOf: bars[bars.length - 1].timestamp,
    generatedAt,
    horizons: horizonResults,
    limitations,
  };
}
