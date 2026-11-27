import { classifyMarketRegimes } from "./trading-engine.js";

export const MULTI_HORIZON_MODEL_VERSION = "regime-analogue-research-v4";
export const MIN_SETTLED_OUTCOMES_PER_CLASS = 20;
export const MULTI_HORIZON_LIMITS = Object.freeze({
  minBars: 80, maxBars: 100_000, maxHorizons: 5, maxHorizonBars: 252,
  maxAnalogueSamples: 10_000, maxValidationPredictions: 10_000,
});
const CLASS_NAMES = Object.freeze(["up", "down", "hold"]);
const CLASS_COUNT = 3;
const MIN_CLASS_SUPPORTED_SAMPLES = MIN_SETTLED_OUTCOMES_PER_CLASS * CLASS_COUNT;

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
function classIndexForReturn(returnPct, costPct) {
  if (returnPct > costPct) return 0;
  if (returnPct < -costPct) return 1;
  return 2;
}
function add(bucket, record, costPct) {
  bucket.count += 1;
  bucket.returns.push(record.returnPct);
  const classIndex = classIndexForReturn(record.returnPct, costPct);
  if (classIndex === 0) bucket.up += 1;
  else if (classIndex === 1) bucket.down += 1;
  else bucket.flat += 1;
}
function getClassCounts(bucket) {
  return {
    up: bucket?.up ?? 0,
    down: bucket?.down ?? 0,
    hold: bucket?.flat ?? 0,
  };
}
function hasMinimumClassCoverage(bucket) {
  const counts = getClassCounts(bucket);
  return CLASS_NAMES.every((name) => counts[name] >= MIN_SETTLED_OUTCOMES_PER_CLASS);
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
function toOneHot(classIndex) {
  return [0, 1, 2].map((index) => index === classIndex ? 1 : 0);
}
function brierScore(pairs) {
  if (!pairs.length) return null;
  return pairs.reduce((sum, pair) => {
    const classLoss = pair.probabilities.reduce(
      (classSum, probability, index) => classSum + (probability - pair.actual[index]) ** 2,
      0,
    );
    return sum + classLoss / CLASS_COUNT;
  }, 0) / pairs.length;
}
function logLoss(pairs) {
  if (!pairs.length) return null;
  const epsilon = 1e-12;
  return pairs.reduce((sum, pair) => {
    const actualIndex = pair.actual.findIndex((value) => value === 1);
    return sum - Math.log(Math.max(epsilon, Math.min(1, pair.probabilities[actualIndex])));
  }, 0) / pairs.length;
}
function classCalibrationDiagnostics(pairs) {
  if (!pairs.length) return CLASS_NAMES.map((className) => ({
    className, sampleCount: 0, meanPredictedProbabilityPct: null,
    observedFrequencyPct: null, absoluteGapPct: null,
  }));
  return CLASS_NAMES.map((className, classIndex) => {
    const meanProbability = pairs.reduce((sum, pair) => sum + pair.probabilities[classIndex], 0) / pairs.length;
    const observedCount = pairs.reduce((sum, pair) => sum + pair.actual[classIndex], 0);
    const observedFrequency = observedCount / pairs.length;
    return {
      className,
      sampleCount: observedCount,
      meanPredictedProbabilityPct: meanProbability * 100,
      observedFrequencyPct: observedFrequency * 100,
      absoluteGapPct: Math.abs(meanProbability - observedFrequency) * 100,
    };
  });
}
function normalizedProbabilities(bucket) {
  if (!bucket?.count) return null;
  return [bucket.up, bucket.down, bucket.flat].map((count) => count / bucket.count);
}

function evaluateHorizon(bars, regimes, horizon, options) {
  const costPct = options.transactionCostBps / 100;
  const records = new Map();
  for (let origin = 70; origin + horizon < bars.length; origin += horizon) {
    const regime = regimes[origin]?.regime;
    if (!regime || regime === "insufficient_history") continue;
    const returnPct = (bars[origin + horizon].close / bars[origin].close - 1) * 100;
    records.set(origin, { originIndex: origin, targetIndex: origin + horizon, regime, returnPct });
  }
  const orderedRecords = [...records.values()];
  const currentIndex = bars.length - 1;
  const currentRegime = regimes[currentIndex]?.regime ?? "insufficient_history";

  // Freeze the final holdout boundary on the same horizon-spaced origin grid.
  const rawHoldoutStart = Math.floor(bars.length * (1 - options.holdoutFraction));
  const holdoutStart = 70 + Math.max(1, Math.ceil((rawHoldoutStart - 70) / horizon)) * horizon;
  const holdoutEnd = bars.length - horizon - 1;

  // Current-regime frequencies used for the displayed research stance are
  // estimated only from outcomes that had settled by the holdout boundary.
  const currentBucket = newBucket();
  for (const record of orderedRecords) {
    if (record.originIndex < holdoutStart && record.targetIndex <= holdoutStart &&
        record.regime === currentRegime) {
      add(currentBucket, record, costPct);
    }
  }
  const currentClassCounts = getClassCounts(currentBucket);
  const currentHasClassSupport = hasMinimumClassCoverage(currentBucket);
  const currentSummary = currentRegime === "insufficient_history" || !currentHasClassSupport
    ? null : summarize(currentBucket, costPct);

  // Split validation from the final chronological holdout.
  const requestedValidationStart = Math.max(
    70 + horizon + options.minAnalogueSamples,
    Math.floor(bars.length * options.validationFraction),
  );
  const validationStart = 70 + Math.ceil((requestedValidationStart - 70) / horizon) * horizon;
  // The last validation label may finish at the first holdout decision bar, but
  // no validation outcome may extend into a holdout forward-return interval.
  const validationEnd = holdoutStart - horizon;

  // Expanding walk-forward validation. A label enters training only after its
  // target bar has closed; validation ends before the untouched holdout begins.
  const trainingAll = newBucket();
  const trainingByRegime = new Map();
  const addTraining = (bucket, byRegime, record) => {
    add(bucket, record, costPct);
    const grouped = byRegime.get(record.regime) ?? newBucket();
    add(grouped, record, costPct);
    byRegime.set(record.regime, grouped);
  };
  let nextMaturedRecord = 0;
  const addMaturedThrough = (predictionOrigin) => {
    while (nextMaturedRecord < orderedRecords.length &&
      orderedRecords[nextMaturedRecord].targetIndex <= predictionOrigin &&
      orderedRecords[nextMaturedRecord].originIndex < holdoutStart) {
      addTraining(trainingAll, trainingByRegime, orderedRecords[nextMaturedRecord]);
      nextMaturedRecord += 1;
    }
  };
  addMaturedThrough(validationStart);

  const modelPairs = [];
  const rollingPriorPairs = [];
  const uniformPairs = [];
  const validationClassCounts = { up: 0, down: 0, hold: 0 };
  let validationOriginsConsidered = 0;
  for (let origin = validationStart; origin <= validationEnd; origin += horizon) {
    if (origin > validationStart) addMaturedThrough(origin);
    validationOriginsConsidered += 1;
    const actual = records.get(origin);
    const group = trainingByRegime.get(regimes[origin]?.regime);
    if (!actual || !hasMinimumClassCoverage(trainingAll) ||
        trainingAll.count < options.minAnalogueSamples ||
        !group || group.count < options.minAnalogueSamples ||
        !hasMinimumClassCoverage(group)) continue;

    const actualClassIndex = classIndexForReturn(actual.returnPct, costPct);
    const actualVector = toOneHot(actualClassIndex);
    modelPairs.push({ probabilities: normalizedProbabilities(group), actual: actualVector });
    rollingPriorPairs.push({ probabilities: normalizedProbabilities(trainingAll), actual: actualVector });
    uniformPairs.push({ probabilities: [1 / 3, 1 / 3, 1 / 3], actual: actualVector });
    if (actualClassIndex === 0) validationClassCounts.up += 1;
    else if (actualClassIndex === 1) validationClassCounts.down += 1;
    else validationClassCounts.hold += 1;
  }

  const modelBrier = brierScore(modelPairs);
  const rollingPriorBrier = brierScore(rollingPriorPairs);
  const uniformBrier = brierScore(uniformPairs);
  const modelLoss = logLoss(modelPairs);
  const rollingPriorLoss = logLoss(rollingPriorPairs);
  const uniformLoss = logLoss(uniformPairs);
  const trainingClassCounts = getClassCounts(trainingAll);
  const validationClassCoverageComplete = CLASS_NAMES.every(
    (name) => validationClassCounts[name] >= MIN_SETTLED_OUTCOMES_PER_CLASS,
  );

  let validationStatus = "insufficient_validation";
  if (currentRegime === "insufficient_history" || !currentHasClassSupport ||
      currentBucket.count < options.minAnalogueSamples) {
    validationStatus = "insufficient_current_regime_history";
  } else if (!hasMinimumClassCoverage(trainingAll) ||
      trainingAll.count < options.minAnalogueSamples) {
    validationStatus = "insufficient_training_class_history";
  } else if (modelPairs.length < options.minValidationPredictions) {
    validationStatus = "insufficient_validation";
  } else if (!validationClassCoverageComplete) {
    validationStatus = "insufficient_class_coverage";
  } else if (modelBrier !== null && rollingPriorBrier !== null && uniformBrier !== null &&
      modelLoss !== null && rollingPriorLoss !== null && uniformLoss !== null &&
      modelBrier + 1e-12 < rollingPriorBrier &&
      modelBrier + 1e-12 < uniformBrier &&
      modelLoss + 1e-12 < rollingPriorLoss &&
      modelLoss + 1e-12 < uniformLoss) {
    validationStatus = "candidate_beats_benchmarks";
  } else {
    validationStatus = "not_better_than_benchmarks";
  }

  // Freeze the final-holdout training pool at the first holdout decision bar.
  // No outcome whose origin is inside the holdout can be admitted to this pool.
  const holdoutTrainingAll = newBucket();
  const holdoutTrainingByRegime = new Map();
  let holdoutTrainingMaxTargetIndex = null;
  for (const record of orderedRecords) {
    if (record.originIndex < holdoutStart && record.targetIndex <= holdoutStart) {
      addTraining(holdoutTrainingAll, holdoutTrainingByRegime, record);
      holdoutTrainingMaxTargetIndex = record.targetIndex;
    }
  }
  const holdoutTrainingClassCounts = getClassCounts(holdoutTrainingAll);
  const holdoutModelPairs = [];
  const holdoutPriorPairs = [];
  const holdoutUniformPairs = [];
  const holdoutClassCounts = { up: 0, down: 0, hold: 0 };
  let holdoutOriginsConsidered = 0;

  // The holdout model and baselines remain frozen for the entire holdout. Each
  // scored origin advances by h bars, so forward outcome windows do not overlap.
  for (let origin = holdoutStart; origin <= holdoutEnd; origin += horizon) {
    holdoutOriginsConsidered += 1;
    const actual = records.get(origin);
    const group = holdoutTrainingByRegime.get(regimes[origin]?.regime);
    if (!actual || !hasMinimumClassCoverage(holdoutTrainingAll) ||
        holdoutTrainingAll.count < options.minAnalogueSamples ||
        !group || group.count < options.minAnalogueSamples ||
        !hasMinimumClassCoverage(group)) continue;

    const actualClassIndex = classIndexForReturn(actual.returnPct, costPct);
    const actualVector = toOneHot(actualClassIndex);
    holdoutModelPairs.push({ probabilities: normalizedProbabilities(group), actual: actualVector });
    holdoutPriorPairs.push({ probabilities: normalizedProbabilities(holdoutTrainingAll), actual: actualVector });
    holdoutUniformPairs.push({ probabilities: [1 / 3, 1 / 3, 1 / 3], actual: actualVector });
    if (actualClassIndex === 0) holdoutClassCounts.up += 1;
    else if (actualClassIndex === 1) holdoutClassCounts.down += 1;
    else holdoutClassCounts.hold += 1;
  }

  const holdoutModelBrier = brierScore(holdoutModelPairs);
  const holdoutPriorBrier = brierScore(holdoutPriorPairs);
  const holdoutUniformBrier = brierScore(holdoutUniformPairs);
  const holdoutModelLoss = logLoss(holdoutModelPairs);
  const holdoutPriorLoss = logLoss(holdoutPriorPairs);
  const holdoutUniformLoss = logLoss(holdoutUniformPairs);
  const holdoutClassCoverageComplete = CLASS_NAMES.every(
    (name) => holdoutClassCounts[name] >= MIN_SETTLED_OUTCOMES_PER_CLASS,
  );

  let holdoutStatus = "insufficient_holdout_validation";
  if (!hasMinimumClassCoverage(holdoutTrainingAll) ||
      holdoutTrainingAll.count < options.minAnalogueSamples) {
    holdoutStatus = "insufficient_holdout_training_history";
  } else if (holdoutModelPairs.length < options.minValidationPredictions) {
    holdoutStatus = "insufficient_holdout_validation";
  } else if (!holdoutClassCoverageComplete) {
    holdoutStatus = "insufficient_holdout_class_coverage";
  } else if (holdoutModelBrier !== null && holdoutPriorBrier !== null && holdoutUniformBrier !== null &&
      holdoutModelLoss !== null && holdoutPriorLoss !== null && holdoutUniformLoss !== null &&
      holdoutModelBrier + 1e-12 < holdoutPriorBrier &&
      holdoutModelBrier + 1e-12 < holdoutUniformBrier &&
      holdoutModelLoss + 1e-12 < holdoutPriorLoss &&
      holdoutModelLoss + 1e-12 < holdoutUniformLoss) {
    holdoutStatus = "candidate_beats_benchmarks";
  } else {
    holdoutStatus = "not_better_than_benchmarks";
  }

  const validationPass = validationStatus === "candidate_beats_benchmarks";
  const holdoutPass = holdoutStatus === "candidate_beats_benchmarks";
  const selectionBiasPass = options.declaredTrialCount !== null && options.trialInventoryComplete === true;
  let decisionEligibilityStatus = "blocked_validation";
  if (validationPass && !holdoutPass) decisionEligibilityStatus = "blocked_final_holdout";
  if (validationPass && holdoutPass && !selectionBiasPass) decisionEligibilityStatus = "blocked_incomplete_trial_inventory";
  if (validationPass && holdoutPass && selectionBiasPass) decisionEligibilityStatus = "eligible_research_candidate";
  const selectionBiasAuditStatus = options.declaredTrialCount === null
    ? "missing_trial_count"
    : options.trialInventoryComplete ? "self_declared_inventory" : "inventory_not_complete";

  let stance = "ABSTAIN";
  if (decisionEligibilityStatus === "eligible_research_candidate" && currentSummary) {
    if (currentSummary.probabilityUpPct / 100 >= options.directionThreshold && currentSummary.meanNetReturnPct > 0) stance = "BUY";
    else if (currentSummary.probabilityDownPct / 100 >= options.directionThreshold && currentSummary.meanGrossReturnPct < -costPct) stance = "SELL";
    else stance = "HOLD";
  }

  const bestBaselineBrier = rollingPriorBrier === null || uniformBrier === null
    ? null : Math.min(rollingPriorBrier, uniformBrier);
  const bestBaselineLoss = rollingPriorLoss === null || uniformLoss === null
    ? null : Math.min(rollingPriorLoss, uniformLoss);
  const modelBrierImprovementPct = modelBrier !== null && bestBaselineBrier > 0
    ? (bestBaselineBrier - modelBrier) / bestBaselineBrier * 100 : null;
  const modelLogLossImprovementPct = modelLoss !== null && bestBaselineLoss > 0
    ? (bestBaselineLoss - modelLoss) / bestBaselineLoss * 100 : null;
  const bestHoldoutBaselineBrier = holdoutPriorBrier === null || holdoutUniformBrier === null
    ? null : Math.min(holdoutPriorBrier, holdoutUniformBrier);
  const bestHoldoutBaselineLoss = holdoutPriorLoss === null || holdoutUniformLoss === null
    ? null : Math.min(holdoutPriorLoss, holdoutUniformLoss);
  const holdoutBrierImprovementPct = holdoutModelBrier !== null && bestHoldoutBaselineBrier > 0
    ? (bestHoldoutBaselineBrier - holdoutModelBrier) / bestHoldoutBaselineBrier * 100 : null;
  const holdoutLogLossImprovementPct = holdoutModelLoss !== null && bestHoldoutBaselineLoss > 0
    ? (bestHoldoutBaselineLoss - holdoutModelLoss) / bestHoldoutBaselineLoss * 100 : null;

  return {
    horizonBars: horizon,
    asOf: bars[currentIndex].timestamp,
    currentRegime,
    stance,
    validationStatus,
    holdoutStatus,
    decisionEligibilityStatus,
    sampleCount: currentSummary?.sampleCount ?? 0,
    currentClassCounts,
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
    validationOriginsConsidered,
    validationStrideBars: horizon,
    validationNonOverlapping: true,
    minimumSettledOutcomesPerClass: MIN_SETTLED_OUTCOMES_PER_CLASS,
    validationClassCounts,
    trainingClassCounts,
    validationStartIndex: validationStart,
    validationEndIndex: validationEnd,
    validationStart: validationStart < bars.length ? bars[validationStart].timestamp : null,
    validationEnd: validationEnd >= validationStart && validationEnd < bars.length ? bars[validationEnd].timestamp : null,
    modelBrierScore: modelBrier,
    baseRateBrierScore: rollingPriorBrier,
    rollingPriorBrierScore: rollingPriorBrier,
    uniformBrierScore: uniformBrier,
    modelLogLossScore: modelLoss,
    rollingPriorLogLossScore: rollingPriorLoss,
    uniformLogLossScore: uniformLoss,
    brierImprovementPct: modelBrierImprovementPct,
    logLossImprovementPct: modelLogLossImprovementPct,
    classCalibrationDiagnostics: classCalibrationDiagnostics(modelPairs),
    holdoutFraction: options.holdoutFraction,
    holdoutStartIndex: holdoutStart,
    holdoutEndIndex: holdoutEnd,
    holdoutStart: holdoutStart < bars.length ? bars[holdoutStart].timestamp : null,
    holdoutEnd: holdoutEnd >= holdoutStart && holdoutEnd < bars.length ? bars[holdoutEnd].timestamp : null,
    holdoutStrideBars: horizon,
    holdoutNonOverlapping: true,
    holdoutTrainingMaxTargetIndex,
    holdoutTrainingClassCounts,
    holdoutPredictionCount: holdoutModelPairs.length,
    holdoutOriginsConsidered,
    holdoutClassCounts,
    holdoutModelBrierScore: holdoutModelBrier,
    holdoutRollingPriorBrierScore: holdoutPriorBrier,
    holdoutUniformBrierScore: holdoutUniformBrier,
    holdoutModelLogLossScore: holdoutModelLoss,
    holdoutRollingPriorLogLossScore: holdoutPriorLoss,
    holdoutUniformLogLossScore: holdoutUniformLoss,
    holdoutBrierImprovementPct,
    holdoutLogLossImprovementPct,
    holdoutClassCalibrationDiagnostics: classCalibrationDiagnostics(holdoutModelPairs),
    declaredTrialCount: options.declaredTrialCount,
    trialInventoryComplete: options.trialInventoryComplete,
    selectionBiasAuditStatus,
  };
}

function validateDatasetManifest(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.contentHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value.contentHash) ||
      typeof value.canonicalization !== "string" ||
      value.source?.sourceVerified !== false ||
      value.source?.rightsStatus !== "user_supplied_rights_unverified" ||
      Object.hasOwn(value, "rows") || Object.hasOwn(value, "observations")) {
    fail("Decision research requires a canonical dataset manifest summary; raw market rows and verified-source claims are not accepted.");
  }
  return value;
}

export function buildMultiHorizonDecision(inputBars, options = {}) {
  if (!Array.isArray(inputBars) || !inputBars.length) fail("Import a chronological OHLCV dataset before running decision research.");
  const asOfIndex = options.asOfIndex === undefined ? inputBars.length - 1 : Number(options.asOfIndex);
  if (!Number.isInteger(asOfIndex) || asOfIndex < 0 || asOfIndex >= inputBars.length) fail("The as-of bar index is outside the supplied dataset.");
  const bars = validateBars(inputBars, asOfIndex);
  const datasetManifest = validateDatasetManifest(options.datasetManifest);
  const horizons = options.horizons ?? [1, 5, 20];
  if (!Array.isArray(horizons) || !horizons.length || horizons.length > MULTI_HORIZON_LIMITS.maxHorizons) {
    fail("Choose between 1 and " + MULTI_HORIZON_LIMITS.maxHorizons + " forecast horizons.");
  }
  const normalizedHorizons = horizons.map((value) => wholeNumber(value, "Each horizon", 1, MULTI_HORIZON_LIMITS.maxHorizonBars));
  if (new Set(normalizedHorizons).size !== normalizedHorizons.length) fail("Forecast horizons must be unique.");
  normalizedHorizons.sort((a, b) => a - b);
  const requestedAnalogueSamples = wholeNumber(
    options.minAnalogueSamples ?? MIN_CLASS_SUPPORTED_SAMPLES,
    "Minimum analogue samples", 1, MULTI_HORIZON_LIMITS.maxAnalogueSamples,
  );
  const requestedValidationPredictions = wholeNumber(
    options.minValidationPredictions ?? MIN_CLASS_SUPPORTED_SAMPLES,
    "Minimum validation predictions", 1, MULTI_HORIZON_LIMITS.maxValidationPredictions,
  );
  const normalized = {
    minAnalogueSamples: Math.max(MIN_CLASS_SUPPORTED_SAMPLES, requestedAnalogueSamples),
    minValidationPredictions: Math.max(MIN_CLASS_SUPPORTED_SAMPLES, requestedValidationPredictions),
    transactionCostBps: Number(options.transactionCostBps ?? 30),
    validationFraction: Number(options.validationFraction ?? 0.65),
    directionThreshold: Number(options.directionThreshold ?? 0.6),
    holdoutFraction: Number(options.holdoutFraction ?? 0.2),
    declaredTrialCount: options.declaredTrialCount === undefined || options.declaredTrialCount === null
      ? null : wholeNumber(options.declaredTrialCount, "Declared strategy trial count", 1, 1_000_000),
    trialInventoryComplete: options.trialInventoryComplete === true,
  };
  if (!Number.isFinite(normalized.transactionCostBps) || normalized.transactionCostBps < 0 || normalized.transactionCostBps > 10_000) fail("Round-trip transaction costs must be between 0 and 10,000 basis points.");
  if (!(normalized.validationFraction >= 0.5 && normalized.validationFraction <= 0.9)) fail("Validation fraction must be between 0.5 and 0.9.");
  if (!(normalized.directionThreshold > 0.5 && normalized.directionThreshold <= 0.95)) fail("Directional threshold must be above 0.5 and no higher than 0.95.");
  if (!(normalized.holdoutFraction >= 0.1 && normalized.holdoutFraction <= 0.35)) fail("Final holdout fraction must be between 0.10 and 0.35.");
  if (!(normalized.validationFraction < 1 - normalized.holdoutFraction)) fail("Validation fraction must end before the final holdout begins.");
  if (options.trialInventoryComplete !== undefined && typeof options.trialInventoryComplete !== "boolean") fail("Trial inventory completeness must be explicitly true or false.");
  if (normalized.trialInventoryComplete && normalized.declaredTrialCount === null) fail("A complete trial inventory requires a declared strategy trial count.");

  const generatedAt = new Date().toISOString();
  const limitations = [
    "Research candidate from historical regime analogues; not a production forecast or investment recommendation.",
    "Both training and validation origins are spaced by the requested horizon. Their scored forward-return windows do not overlap, but serial dependence means they are not guaranteed to be statistically independent.",
    "Every scored validation prediction uses only training outcomes whose target bar had fully closed by that prediction origin.",
    "At least 20 non-overlapping, fully settled training outcomes and 20 non-overlapping validation outcomes are required separately for UP, DOWN and HOLD; the minimum cannot be lowered by caller options.",
    "The final chronological holdout uses a frozen training pool ending at its first decision bar. No holdout outcome is fed back into the model or current-regime probability estimate.",
    "The final holdout is exposed in the report. Using its results to revise a strategy, model or parameter invalidates it as an untouched holdout; a new future holdout is then required.",
    "The declared strategy-trial count and completeness flag are user disclosures, not independently audited. They do not calculate a Deflated Sharpe Ratio or Probability of Backtest Overfitting; those require the complete comparable trial-return matrix and additional assumptions.",
    "The regime-analogue candidate must beat both uniform-probability and rolling-prior baselines on both multiclass Brier score and log loss before a directional stance is eligible.",
    "Class-level calibration gaps are descriptive diagnostics. Proper scoring rules jointly reflect calibration, discrimination and outcome uncertainty; no score alone certifies calibration.",
    "Input OHLCV source, exchange identity, completeness, corporate actions and data-use rights are not independently verified.",
    "Horizons are imported bar counts, not calendar days; duration depends on the dataset interval.",
    "Historical analogues may fail after structural breaks, news shocks, gaps, changing costs or liquidity conditions.",
    "Transaction costs are assumed; taxes, market impact, variable slippage, gaps and liquidity are not fully modeled.",
    "No current quote is fetched, no raw external price feed is inferred, and no trade is placed.",
  ];
  if (bars.length < MULTI_HORIZON_LIMITS.minBars) {
    return {
      engine: "DarkFinMo multi-horizon decision research",
      modelVersion: MULTI_HORIZON_MODEL_VERSION,
      status: "insufficient_history",
      sourceStatus: bars[bars.length - 1]?.sourceStatus ?? "unknown_unverified",
      datasetManifest,
      selectionBiasAudit: {
        declaredTrialCount: normalized.declaredTrialCount,
        trialInventoryComplete: normalized.trialInventoryComplete,
        status: normalized.declaredTrialCount === null ? "missing_trial_count"
          : normalized.trialInventoryComplete ? "self_declared_inventory" : "inventory_not_complete",
        deflatedSharpeRatio: "not_computed",
        probabilityOfBacktestOverfitting: "not_computed",
      },
      asOf: bars[bars.length - 1]?.timestamp ?? null,
      generatedAt,
      horizons: normalizedHorizons.map((horizonBars) => ({
        horizonBars, asOf: bars[bars.length - 1]?.timestamp ?? null,
        currentRegime: "insufficient_history", stance: "ABSTAIN", validationStatus: "insufficient_history",
        sampleCount: 0, currentClassCounts: { up: 0, down: 0, hold: 0 },
        probabilityUpPct: null, probabilityDownPct: null, probabilityFlatPct: null,
        meanGrossReturnPct: null, meanNetReturnPct: null, medianNetReturnPct: null,
        percentile5NetReturnPct: null, percentile95NetReturnPct: null,
        transactionCostAssumptionBpsRoundTrip: normalized.transactionCostBps,
        validationPredictionCount: 0, validationOriginsConsidered: 0,
        validationStrideBars: horizonBars, validationNonOverlapping: true,
        minimumSettledOutcomesPerClass: MIN_SETTLED_OUTCOMES_PER_CLASS,
        validationClassCounts: { up: 0, down: 0, hold: 0 },
        trainingClassCounts: { up: 0, down: 0, hold: 0 },
        validationStart: null, validationEnd: null,
        modelBrierScore: null, baseRateBrierScore: null, rollingPriorBrierScore: null,
        uniformBrierScore: null, modelLogLossScore: null, rollingPriorLogLossScore: null,
        uniformLogLossScore: null, brierImprovementPct: null, logLossImprovementPct: null,
        classCalibrationDiagnostics: classCalibrationDiagnostics([]),
        holdoutStatus: "insufficient_holdout_history",
        decisionEligibilityStatus: "blocked_insufficient_history",
        holdoutFraction: normalized.holdoutFraction,
        holdoutStartIndex: null, holdoutEndIndex: null, holdoutStart: null, holdoutEnd: null,
        holdoutStrideBars: horizonBars, holdoutNonOverlapping: true,
        holdoutTrainingMaxTargetIndex: null,
        holdoutTrainingClassCounts: { up: 0, down: 0, hold: 0 },
        holdoutPredictionCount: 0, holdoutOriginsConsidered: 0,
        holdoutClassCounts: { up: 0, down: 0, hold: 0 },
        holdoutModelBrierScore: null, holdoutRollingPriorBrierScore: null, holdoutUniformBrierScore: null,
        holdoutModelLogLossScore: null, holdoutRollingPriorLogLossScore: null, holdoutUniformLogLossScore: null,
        holdoutBrierImprovementPct: null, holdoutLogLossImprovementPct: null,
        holdoutClassCalibrationDiagnostics: classCalibrationDiagnostics([]),
        declaredTrialCount: normalized.declaredTrialCount,
        trialInventoryComplete: normalized.trialInventoryComplete,
        selectionBiasAuditStatus: normalized.declaredTrialCount === null ? "missing_trial_count"
          : !normalized.trialInventoryComplete ? "inventory_not_complete" : "self_declared_inventory",
      })),
      limitations,
    };
  }
  const regimes = classifyMarketRegimes(bars);
  const horizonResults = normalizedHorizons.map((horizon) => evaluateHorizon(bars, regimes, horizon, normalized));
  const hasEligibleCandidate = horizonResults.some(
    (result) => result.decisionEligibilityStatus === "eligible_research_candidate",
  );
  const hasPairedValidationAndHoldoutPass = horizonResults.some(
    (result) => result.validationStatus === "candidate_beats_benchmarks" &&
      result.holdoutStatus === "candidate_beats_benchmarks",
  );
  const hasValidationPass = horizonResults.some((result) => result.validationStatus === "candidate_beats_benchmarks");
  const allValidationInsufficient = horizonResults.every((result) =>
    ["insufficient_history", "insufficient_current_regime_history", "insufficient_training_class_history",
      "insufficient_validation", "insufficient_class_coverage"].includes(result.validationStatus),
  );
  const allHoldoutInsufficient = horizonResults.every((result) =>
    ["insufficient_holdout_history", "insufficient_holdout_training_history",
      "insufficient_holdout_validation", "insufficient_holdout_class_coverage"].includes(result.holdoutStatus),
  );
  const allInsufficient = allValidationInsufficient || allHoldoutInsufficient;
  const status = hasEligibleCandidate ? "eligible_research_candidate"
    : hasValidationPass && !hasPairedValidationAndHoldoutPass ? "blocked_final_holdout"
      : hasPairedValidationAndHoldoutPass ? "blocked_incomplete_trial_inventory"
        : allInsufficient ? "insufficient_evidence"
          : "no_benchmark_edge";
  return {
    engine: "DarkFinmo multi-horizon decision research",
    modelVersion: MULTI_HORIZON_MODEL_VERSION,
    status,
    sourceStatus: bars[bars.length - 1]?.sourceStatus ?? "unknown_unverified",
    datasetManifest,
    selectionBiasAudit: {
      declaredTrialCount: normalized.declaredTrialCount,
      trialInventoryComplete: normalized.trialInventoryComplete,
      status: normalized.declaredTrialCount === null ? "missing_trial_count"
        : normalized.trialInventoryComplete ? "self_declared_inventory" : "inventory_not_complete",
      deflatedSharpeRatio: "not_computed",
      probabilityOfBacktestOverfitting: "not_computed",
    },
    asOf: bars[bars.length - 1].timestamp,
    generatedAt,
    horizons: horizonResults,
    limitations,
  };
}
