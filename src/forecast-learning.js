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
  if (!value || typeof value !== "object") return null;
  const probabilities = {
    up: Number(value.up),
    down: Number(value.down),
    hold: Number(value.hold),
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
    const probabilities = normalizeProbabilities({
      up: Number(horizon?.probabilityUpPct) / 100,
      down: Number(horizon?.probabilityDownPct) / 100,
      hold: Number(horizon?.probabilityFlatPct) / 100,
    });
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

function isStoredRecord(record) {
  return Boolean(record && typeof record === "object" &&
    record.schemaVersion === 1 && record.kind === "shadow_forecast" &&
    typeof record.id === "string" && record.id.length <= 100 &&
    typeof record.instrument === "string" &&
    (record.exchange === null || typeof record.exchange === "string") &&
    typeof record.interval === "string" &&
    typeof record.sourceName === "string" &&
    typeof record.sourceReference === "string" &&
    typeof record.adjustmentTreatment === "string" &&
    typeof record.modelVersion === "string" &&
    validTimestamp(record.asOf) && validTimestamp(record.recordedAt) &&
    Number.isFinite(record.asOfClose) && record.asOfClose > 0 &&
    Number.isInteger(record.horizonBars) && record.horizonBars > 0 &&
    normalizeProbabilities(record.probabilities) !== null &&
    ["pending", "scored"].includes(record.status) &&
    (record.status !== "scored" || Boolean(record.outcome && typeof record.outcome === "object")));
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
  const indexByTimestamp = new Map();
  for (let index = 0; index < bars.length; index += 1) {
    const timestamp = bars[index]?.timestamp;
    if (validTimestamp(timestamp)) {
      if (indexByTimestamp.has(timestamp)) fail("The imported OHLCV series contains duplicate timestamps.");
      indexByTimestamp.set(timestamp, index);
    }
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

/** Aggregates prospective scores by model, instrument, interval and horizon. */
export function summarizeShadowForecasts(records) {
  const groups = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (!isStoredRecord(record) || record.status !== "scored") continue;
    const key = [record.modelVersion, record.instrument, record.exchange ?? "", record.interval, record.horizonBars].join("|");
    if (!groups.has(key)) {
      groups.set(key, {
        modelVersion: record.modelVersion,
        instrument: record.instrument,
        exchange: record.exchange,
        interval: record.interval,
        horizonBars: record.horizonBars,
        count: 0,
        brierTotal: 0,
        logLossTotal: 0,
        classCounts: { up: 0, down: 0, hold: 0 },
      });
    }
    const group = groups.get(key);
    group.count += 1;
    group.brierTotal += Number(record.outcome.brierScore);
    group.logLossTotal += Number(record.outcome.logLossScore);
    if (Object.hasOwn(group.classCounts, record.outcome.actualClass)) {
      group.classCounts[record.outcome.actualClass] += 1;
    }
  }

  return [...groups.values()].map((group) => {
    const meanBrierScore = group.brierTotal / group.count;
    const meanLogLossScore = group.logLossTotal / group.count;
    const uniformBrierScore = 2 / 9;
    const uniformLogLossScore = Math.log(3);
    return {
      modelVersion: group.modelVersion,
      instrument: group.instrument,
      exchange: group.exchange,
      interval: group.interval,
      horizonBars: group.horizonBars,
      count: group.count,
      meanBrierScore,
      meanLogLossScore,
      uniformBrierScore,
      uniformLogLossScore,
      brierImprovementPct: (uniformBrierScore - meanBrierScore) / uniformBrierScore * 100,
      logLossImprovementPct: (uniformLogLossScore - meanLogLossScore) / uniformLogLossScore * 100,
      beatsUniformBaseline: meanBrierScore < uniformBrierScore && meanLogLossScore < uniformLogLossScore,
      classCounts: group.classCounts,
      promotionEligible: false,
    };
  });
}
