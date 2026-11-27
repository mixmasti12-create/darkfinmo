const CLASS_NAMES = Object.freeze(["up", "down", "hold"]);
const MAX_LEDGER_RECORDS = 5000;
const EPSILON = 1e-12;

function fail(message) {
  throw new Error(message);
}

function cleanText(value, field, maxLength = 200) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    fail(field + " must be a non-empty string no longer than " + maxLength + " characters.");
  }
  return value.trim();
}

function normalizeOptionalText(value, maxLength = 500) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" || value.length > maxLength) {
    fail("A forecast source field is invalid or too long.");
  }
  return value.trim();
}

function normalizeProbabilities(value) {
  if (!value || typeof value !== "object" ||
      !["up", "down", "hold"].every((key) =>
        typeof value[key] === "number" && Number.isFinite(value[key]))) return null;
  const probabilities = {
    up: value.up,
    down: value.down,
    hold: value.hold,
  };
  const entries = Object.values(probabilities);
  if (!entries.every((item) => Number.isFinite(item) && item >= 0 && item <= 1)) return null;
  const total = entries.reduce((sum, item) => sum + item, 0);
  if (Math.abs(total - 1) > 0.002) return null;
  return probabilities;
}

function validTimestamp(value) {
  return typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) &&
    Number.isFinite(Date.parse(value));
}

function brierScore(probabilities, actualClass) {
  return CLASS_NAMES.reduce((sum, name) =>
    sum + (probabilities[name] - (name === actualClass ? 1 : 0)) ** 2, 0) / CLASS_NAMES.length;
}

function logLossScore(probabilities, actualClass) {
  return -Math.log(Math.max(EPSILON, Math.min(1, probabilities[actualClass])));
}

function sameIdentity(record, identity) {
  return record.instrument === identity.instrument &&
    record.exchange === (identity.exchange ?? null) &&
    record.interval === identity.interval &&
    record.sourceName === identity.sourceName &&
    record.sourceReference === (identity.sourceReference ?? "") &&
    record.adjustmentTreatment === identity.adjustmentTreatment;
}

/**
 * Creates immutable, prospective shadow-forecast records from the existing
 * research engine. Candidate probabilities are stored even when the model is
 * not eligible for a directional stance, but every record remains shadow-only.
 */
export function createShadowForecastRecords(report, context) {
  if (!report || report.engine !== "DarkFinMo multi-horizon decision research" ||
      typeof report.modelVersion !== "string" || !Array.isArray(report.horizons)) {
    fail("Run DarkFinMo multi-horizon decision research before recording shadow forecasts.");
  }
  const instrument = cleanText(context?.instrument, "Instrument", 64).toUpperCase();
  const interval = cleanText(context?.interval, "Bar interval", 32);
  const sourceName = cleanText(context?.sourceName, "Data source name", 160);
  const sourceReference = normalizeOptionalText(context?.sourceReference, 500);
  const adjustmentTreatment = cleanText(context?.adjustmentTreatment, "Corporate-action treatment", 64);
  const asOfClose = Number(context?.asOfClose);
  if (!Number.isFinite(asOfClose) || asOfClose <= 0) fail("The forecast reference close must be a positive finite number.");
  const recordedAt = context?.recordedAt ?? new Date().toISOString();
  if (!validTimestamp(recordedAt)) fail("The forecast recording timestamp must include a timezone.");
  const idPrefix = cleanText(context?.idPrefix, "Forecast ID prefix", 64);
  const exchange = context?.exchange === null || context?.exchange === undefined
    ? null : cleanText(context.exchange, "Exchange", 32).toUpperCase();

  const records = [];
  for (const horizon of report.horizons) {
    const horizonBars = Number(horizon?.horizonBars);
    const asOf = horizon?.asOf ?? report.asOf;
    const rawPercentages = [
      horizon?.probabilityUpPct,
      horizon?.probabilityDownPct,
      horizon?.probabilityFlatPct,
    ];
    const probabilities = rawPercentages.every((value) =>
      typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100)
      ? normalizeProbabilities({
          up: rawPercentages[0] / 100,
          down: rawPercentages[1] / 100,
          hold: rawPercentages[2] / 100,
        })
      : null;
    if (!Number.isInteger(horizonBars) || horizonBars < 1 || horizonBars > 252 ||
        !validTimestamp(asOf) || !probabilities) continue;

    records.push({
      schemaVersion: 1,
      id: idPrefix + "-" + horizonBars,
      kind: "shadow_forecast",
      instrument,
      exchange,
      interval,
      sourceName,
      sourceReference,
      adjustmentTreatment,
      datasetFingerprint: typeof report.datasetManifest?.contentHash === "string"
        ? report.datasetManifest.contentHash : null,
      modelVersion: report.modelVersion,
      reportStatus: typeof report.status === "string" ? report.status : "unknown",
      researchEligibilityStatus: typeof horizon.decisionEligibilityStatus === "string"
        ? horizon.decisionEligibilityStatus : "not_reported",
      stance: typeof horizon.stance === "string" ? horizon.stance : "ABSTAIN",
      asOf,
      asOfClose,
      horizonBars,
      probabilities,
      transactionCostAssumptionBpsRoundTrip: Number.isFinite(Number(horizon.transactionCostAssumptionBpsRoundTrip))
        ? Math.max(0, Number(horizon.transactionCostAssumptionBpsRoundTrip)) : 0,
      recordedAt,
      status: "pending",
      outcome: null,
    });
  }
  return records;
}

/**
 * Detects an identity collision where two runs claim the same instrument,
 * data cutoff, model version and horizon but disagree about the frozen
 * prediction. IDs and recording timestamps are intentionally ignored.
 */
export function sameFrozenShadowForecast(left, right) {
  if (!isStoredRecord(left) || !isStoredRecord(right)) return false;
  const scalarFields = [
    "instrument", "exchange", "interval", "sourceName", "sourceReference",
    "adjustmentTreatment", "datasetFingerprint", "modelVersion", "reportStatus",
    "researchEligibilityStatus", "stance", "asOf", "asOfClose", "horizonBars",
    "transactionCostAssumptionBpsRoundTrip",
  ];
  if (!scalarFields.every((field) => left[field] === right[field])) return false;
  return CLASS_NAMES.every((name) => left.probabilities[name] === right.probabilities[name]);
}

function isStoredRecord(record) {
  return Boolean(record && typeof record === "object" &&
    record.schemaVersion === 1 && record.kind === "shadow_forecast" &&
    typeof record.id === "string" && record.id.length <= 100 &&
    typeof record.instrument === "string" && record.instrument.length > 0 && record.instrument.length <= 64 &&
    (record.exchange === null || (typeof record.exchange === "string" && record.exchange.length <= 32)) &&
    typeof record.interval === "string" && record.interval.length > 0 && record.interval.length <= 32 &&
    typeof record.sourceName === "string" && record.sourceName.length > 0 && record.sourceName.length <= 160 &&
    typeof record.sourceReference === "string" && record.sourceReference.length <= 500 &&
    typeof record.adjustmentTreatment === "string" && record.adjustmentTreatment.length > 0 && record.adjustmentTreatment.length <= 64 &&
    typeof record.modelVersion === "string" && record.modelVersion.length > 0 && record.modelVersion.length <= 100 &&
    typeof record.reportStatus === "string" && typeof record.researchEligibilityStatus === "string" &&
    typeof record.stance === "string" &&
    (record.datasetFingerprint === null || typeof record.datasetFingerprint === "string") &&
    validTimestamp(record.asOf) && validTimestamp(record.recordedAt) &&
    Number.isFinite(record.asOfClose) && record.asOfClose > 0 &&
    Number.isInteger(record.horizonBars) && record.horizonBars > 0 && record.horizonBars <= 252 &&
    normalizeProbabilities(record.probabilities) !== null &&
    Number.isFinite(record.transactionCostAssumptionBpsRoundTrip) &&
    record.transactionCostAssumptionBpsRoundTrip >= 0 &&
    ["pending", "scored"].includes(record.status) &&
    (record.status === "pending" ? record.outcome === null : isValidOutcome(record.outcome)));
}

function isValidOutcome(outcome) {
  return Boolean(outcome && typeof outcome === "object" &&
    validTimestamp(outcome.targetTimestamp) &&
    Number.isFinite(outcome.targetClose) && outcome.targetClose > 0 &&
    Number.isFinite(outcome.actualReturnPct) &&
    ["up", "down", "hold"].includes(outcome.actualClass) &&
    Number.isFinite(outcome.brierScore) && outcome.brierScore >= 0 && outcome.brierScore <= 2 / 3 + 1e-9 &&
    Number.isFinite(outcome.logLossScore) && outcome.logLossScore >= 0 &&
    validTimestamp(outcome.scoredAt) &&
    typeof outcome.outcomeSourceName === "string" &&
    typeof outcome.outcomeSourceReference === "string" &&
    outcome.sourceVerified === false);
}

/** Returns only structurally valid records from a browser-local JSON journal. */
export function parseShadowForecastLedger(serialized) {
  if (typeof serialized !== "string" || !serialized.trim()) return [];
  try {
    const parsed = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredRecord).slice(-MAX_LEDGER_RECORDS);
  } catch {
    return [];
  }
}

/**
 * Scores only mature forecasts from the exact same instrument, interval,
 * source declaration and corporate-action treatment. Existing scores are
 * immutable; reference-bar mismatches are reported and never silently fixed.
 */
export function reconcileShadowForecasts(records, bars, identity, options = {}) {
  if (!Array.isArray(records) || !Array.isArray(bars)) fail("Forecast records and OHLCV bars must be arrays.");
  const scoredAt = options.scoredAt ?? new Date().toISOString();
  if (!validTimestamp(scoredAt)) fail("The scoring timestamp must include a timezone.");
  if (!identity || typeof identity !== "object" ||
      typeof identity.instrument !== "string" || typeof identity.interval !== "string" ||
      typeof identity.sourceName !== "string" || typeof identity.adjustmentTreatment !== "string") {
    fail("A complete instrument, interval, source and adjustment identity is required.");
  }
  const indexByTimestamp = new Map();
  let previousBarTime = -Infinity;
  for (let index = 0; index < bars.length; index += 1) {
    const timestamp = bars[index]?.timestamp;
    if (!validTimestamp(timestamp)) fail("Every outcome candle must have a timezone-aware timestamp.");
    const time = Date.parse(timestamp);
    if (time <= previousBarTime) fail("Outcome candles must be strictly chronological with no duplicate timestamps.");
    previousBarTime = time;
    indexByTimestamp.set(timestamp, index);
  }

  let newlyScored = 0;
  const blocked = [];
  const nextRecords = records.map((record) => {
    if (!isStoredRecord(record) || record.status !== "pending") return record;
    if (!sameIdentity(record, identity)) return record;
    const originIndex = indexByTimestamp.get(record.asOf);
    if (originIndex === undefined) return record;
    const originClose = Number(bars[originIndex]?.close);
    const tolerance = Math.max(1e-8, Math.abs(record.asOfClose) * 1e-8);
    if (!Number.isFinite(originClose) || Math.abs(originClose - record.asOfClose) > tolerance) {
      blocked.push({ id: record.id, reason: "reference_bar_changed" });
      return record;
    }
    const targetIndex = originIndex + record.horizonBars;
    if (targetIndex >= bars.length) return record;
    const targetBar = bars[targetIndex];
    const targetClose = Number(targetBar?.close);
    if (!(Number.isFinite(targetClose) && targetClose > 0) || !validTimestamp(targetBar?.timestamp)) {
      blocked.push({ id: record.id, reason: "invalid_target_bar" });
      return record;
    }

    const actualReturnPct = (targetClose / originClose - 1) * 100;
    const costPct = record.transactionCostAssumptionBpsRoundTrip / 100;
    const actualClass = actualReturnPct > costPct ? "up"
      : actualReturnPct < -costPct ? "down" : "hold";
    const outcome = {
      targetTimestamp: targetBar.timestamp,
      targetClose,
      actualReturnPct,
      actualClass,
      brierScore: brierScore(record.probabilities, actualClass),
      logLossScore: logLossScore(record.probabilities, actualClass),
      scoredAt,
      outcomeSourceName: identity.sourceName,
      outcomeSourceReference: identity.sourceReference ?? "",
      sourceVerified: false,
    };
    newlyScored += 1;
    return { ...record, status: "scored", outcome };
  });
  return { records: nextRecords, newlyScored, blocked };
}

const ROLLING_PRIOR_WINDOW = 50;
const CALIBRATION_BIN_COUNT = 10;

/**
 * The rolling-prior cohort deliberately excludes modelVersion. It represents
 * the recent class frequency for the exact same market/data identity, not a
 * baseline trained from the model currently being evaluated.
 */
function rollingPriorIdentity(record) {
  return JSON.stringify([
    record.instrument,
    record.exchange ?? "",
    record.interval,
    record.sourceName,
    record.sourceReference,
    record.adjustmentTreatment,
    record.datasetFingerprint ?? "",
    record.horizonBars,
    record.transactionCostAssumptionBpsRoundTrip,
  ]);
}

function buildRollingPriorCohort(records) {
  const byOrigin = new Map();
  for (const record of records) {
    const originTime = Date.parse(record.asOf);
    if (!byOrigin.has(originTime)) byOrigin.set(originTime, []);
    byOrigin.get(originTime).push({
      targetTime: Date.parse(record.outcome.targetTimestamp),
      settledTime: Date.parse(record.outcome.scoredAt),
      actualClass: record.outcome.actualClass,
    });
  }
  return [...byOrigin.entries()]
    .map(([originTime, observations]) => ({ originTime, observations }))
    .sort((left, right) => right.originTime - left.originTime);
}

function rollingPriorProbabilities(record, cohort) {
  const captureTime = Date.parse(record.recordedAt);
  const asOfTime = Date.parse(record.asOf);
  const counts = { up: 0, down: 0, hold: 0 };
  let historyCount = 0;

  // Cohorts are pre-indexed newest-first. Binary search skips all observations
  // at or after this forecast's origin before checking settlement eligibility.
  let low = 0;
  let high = cohort.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (cohort[middle].originTime >= asOfTime) low = middle + 1;
    else high = middle;
  }

  for (let index = low; index < cohort.length && historyCount < ROLLING_PRIOR_WINDOW; index += 1) {
    const origin = cohort[index];
    const eligibleClasses = new Set();
    for (const observation of origin.observations) {
      // Both the target candle and settlement must have been known when the
      // later forecast was recorded; otherwise the observation cannot inform it.
      if (observation.targetTime <= asOfTime && observation.settledTime <= captureTime) {
        eligibleClasses.add(observation.actualClass);
      }
    }
    // Different model versions for one origin count once. Conflicting labels
    // from eligible records are excluded rather than resolved arbitrarily.
    if (eligibleClasses.size !== 1) continue;
    const actualClass = eligibleClasses.values().next().value;
    counts[actualClass] += 1;
    historyCount += 1;
  }

  const total = historyCount + CLASS_NAMES.length;
  const probabilities = {
    up: (counts.up + 1) / total,
    down: (counts.down + 1) / total,
    hold: (counts.hold + 1) / total,
  };
  return { probabilities, historyCount };
}

function summarizeCalibration(records) {
  const binsByClass = Object.fromEntries(CLASS_NAMES.map((name) => [
    name,
    Array.from({ length: CALIBRATION_BIN_COUNT }, (_, binIndex) => ({
      binIndex,
      lowerBound: binIndex / CALIBRATION_BIN_COUNT,
      upperBound: (binIndex + 1) / CALIBRATION_BIN_COUNT,
      count: 0,
      probabilityTotal: 0,
      positiveTotal: 0,
    })),
  ]));
  let weightedGap = 0;
  let totalBinCount = 0;

  for (const record of records) {
    for (const name of CLASS_NAMES) {
      const probability = Math.max(0, Math.min(1, record.probabilities[name]));
      const binIndex = Math.min(CALIBRATION_BIN_COUNT - 1, Math.floor(probability * CALIBRATION_BIN_COUNT));
      const bin = binsByClass[name][binIndex];
      bin.count += 1;
      bin.probabilityTotal += probability;
      if (record.outcome.actualClass === name) bin.positiveTotal += 1;
    }
  }

  const byClass = {};
  for (const name of CLASS_NAMES) {
    byClass[name] = binsByClass[name].map((bin) => {
      const meanPredictedProbability = bin.count ? bin.probabilityTotal / bin.count : null;
      const observedFrequency = bin.count ? bin.positiveTotal / bin.count : null;
      if (bin.count && meanPredictedProbability !== null && observedFrequency !== null) {
        weightedGap += bin.count * Math.abs(meanPredictedProbability - observedFrequency);
        totalBinCount += bin.count;
      }
      return {
        binIndex: bin.binIndex,
        lowerBound: bin.lowerBound,
        upperBound: bin.upperBound,
        count: bin.count,
        meanPredictedProbability,
        observedFrequency,
      };
    });
  }

  return {
    binCount: CALIBRATION_BIN_COUNT,
    sampleCount: records.length,
    expectedCalibrationError: totalBinCount ? weightedGap / totalBinCount : 0,
    byClass,
  };
}

/** Aggregates prospective scores with time-safe rolling-prior and calibration diagnostics. */
export function summarizeShadowForecasts(records) {
  const validScored = (Array.isArray(records) ? records : [])
    .filter((record) => isStoredRecord(record) && record.status === "scored");
  const cohorts = new Map();
  for (const record of validScored) {
    const key = rollingPriorIdentity(record);
    if (!cohorts.has(key)) cohorts.set(key, []);
    cohorts.get(key).push(record);
  }

  for (const [key, cohortRecords] of cohorts.entries()) {
    cohorts.set(key, buildRollingPriorCohort(cohortRecords));
  }

  const groups = new Map();
  for (const record of validScored) {
    const key = JSON.stringify([
      record.modelVersion,
      record.instrument,
      record.exchange ?? "",
      record.interval,
      record.sourceName,
      record.sourceReference,
      record.adjustmentTreatment,
      record.datasetFingerprint ?? "",
      record.horizonBars,
      record.transactionCostAssumptionBpsRoundTrip,
    ]);
    if (!groups.has(key)) {
      groups.set(key, {
        modelVersion: record.modelVersion,
        instrument: record.instrument,
        exchange: record.exchange,
        interval: record.interval,
        sourceName: record.sourceName,
        sourceReference: record.sourceReference,
        adjustmentTreatment: record.adjustmentTreatment,
        datasetFingerprint: record.datasetFingerprint,
        horizonBars: record.horizonBars,
        transactionCostAssumptionBpsRoundTrip: record.transactionCostAssumptionBpsRoundTrip,
        records: [],
        brierTotal: 0,
        logLossTotal: 0,
        rollingPriorBrierTotal: 0,
        rollingPriorLogLossTotal: 0,
        rollingPriorHistoryTotal: 0,
        rollingPriorForecastsWithHistory: 0,
        classCounts: { up: 0, down: 0, hold: 0 },
      });
    }

    const group = groups.get(key);
    group.records.push(record);
    group.brierTotal += Number(record.outcome.brierScore);
    group.logLossTotal += Number(record.outcome.logLossScore);
    if (Object.hasOwn(group.classCounts, record.outcome.actualClass)) {
      group.classCounts[record.outcome.actualClass] += 1;
    }

    const prior = rollingPriorProbabilities(record, cohorts.get(rollingPriorIdentity(record)) ?? []);
    group.rollingPriorBrierTotal += brierScore(prior.probabilities, record.outcome.actualClass);
    group.rollingPriorLogLossTotal += logLossScore(prior.probabilities, record.outcome.actualClass);
    group.rollingPriorHistoryTotal += prior.historyCount;
    if (prior.historyCount > 0) group.rollingPriorForecastsWithHistory += 1;
  }

  return [...groups.values()].map((group) => {
    const count = group.records.length;
    const meanBrierScore = group.brierTotal / count;
    const meanLogLossScore = group.logLossTotal / count;
    const rollingPriorBrierScore = group.rollingPriorBrierTotal / count;
    const rollingPriorLogLossScore = group.rollingPriorLogLossTotal / count;
    const uniformBrierScore = 2 / 9;
    const uniformLogLossScore = Math.log(3);
    const calibration = summarizeCalibration(group.records);
    return {
      modelVersion: group.modelVersion,
      instrument: group.instrument,
      exchange: group.exchange,
      interval: group.interval,
      sourceName: group.sourceName,
      sourceReference: group.sourceReference,
      adjustmentTreatment: group.adjustmentTreatment,
      datasetFingerprint: group.datasetFingerprint,
      horizonBars: group.horizonBars,
      transactionCostAssumptionBpsRoundTrip: group.transactionCostAssumptionBpsRoundTrip,
      count,
      meanBrierScore,
      meanLogLossScore,
      uniformBrierScore,
      uniformLogLossScore,
      rollingPriorBrierScore,
      rollingPriorLogLossScore,
      rollingPriorBrierImprovementPct: (rollingPriorBrierScore - meanBrierScore) / rollingPriorBrierScore * 100,
      rollingPriorLogLossImprovementPct: (rollingPriorLogLossScore - meanLogLossScore) / rollingPriorLogLossScore * 100,
      rollingPriorWindow: ROLLING_PRIOR_WINDOW,
      rollingPriorMeanHistoryCount: group.rollingPriorHistoryTotal / count,
      rollingPriorForecastsWithHistory: group.rollingPriorForecastsWithHistory,
      brierImprovementPct: (uniformBrierScore - meanBrierScore) / uniformBrierScore * 100,
      logLossImprovementPct: (uniformLogLossScore - meanLogLossScore) / uniformLogLossScore * 100,
      beatsUniformBaseline: meanBrierScore < uniformBrierScore && meanLogLossScore < uniformLogLossScore,
      beatsRollingPriorBaseline: meanBrierScore < rollingPriorBrierScore && meanLogLossScore < rollingPriorLogLossScore,
      classCounts: group.classCounts,
      calibration,
      promotionEligible: false,
    };
  });
}
