export const STRATEGY_TRIAL_LEDGER_SCHEMA_VERSION = 1;
export const STRATEGY_TRIAL_LEDGER_MIN_TRIALS = 2;
export const STRATEGY_TRIAL_LEDGER_MIN_OBSERVATIONS = 20;

function fail(message) {
  throw new Error(message);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizedText(value, label, maxLength = 160) {
  if (typeof value !== "string") fail(label + " must be text.");
  const result = value.trim();
  if (!result || result.length > maxLength) fail(label + " must contain 1 to " + maxLength + " characters.");
  return result;
}

function validTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && (value === date.toISOString() || value === date.toISOString().replace(".000Z", "Z"));
}

/**
 * Validates a user-supplied matrix of comparable strategy returns.
 * It checks structural comparability only; it does not authenticate the
 * strategy inventory, source data, configuration hashes, or performance.
 */
export function validateStrategyTrialLedger(input) {
  if (!isRecord(input)) fail("Import a JSON object containing a strategy trial ledger.");
  if (input.schemaVersion !== STRATEGY_TRIAL_LEDGER_SCHEMA_VERSION) {
    fail("Unsupported strategy trial ledger schema version.");
  }
  const datasetHash = normalizedText(input.datasetHash, "Dataset SHA-256");
  if (!/^[a-f0-9]{64}$/i.test(datasetHash)) fail("Dataset SHA-256 must be 64 hexadecimal characters.");
  const horizonBars = Number(input.horizonBars);
  if (!Number.isInteger(horizonBars) || horizonBars < 1 || horizonBars > 252) {
    fail("Horizon must be an integer from 1 to 252 bars.");
  }
  if (input.returnUnit !== "percent") fail('Return unit must be "percent" (net percentage return per interval).');
  if (!Array.isArray(input.trials) || input.trials.length < STRATEGY_TRIAL_LEDGER_MIN_TRIALS) {
    fail("At least two strategy trials are required for a comparable matrix.");
  }
  if (input.trials.length > 1000) fail("A ledger may contain at most 1,000 strategy trials.");

  const trialIds = new Set();
  const configFingerprints = new Set();
  let referenceTimestamps = null;
  const trials = input.trials.map((trial, index) => {
    if (!isRecord(trial)) fail("Trial " + (index + 1) + " must be an object.");
    const trialId = normalizedText(trial.trialId, "Trial ID", 120);
    const strategyName = normalizedText(trial.strategyName, "Strategy name", 120);
    const configFingerprint = normalizedText(trial.configFingerprint, "Configuration fingerprint", 160);
    if (trialIds.has(trialId)) fail("Trial IDs must be unique.");
    if (configFingerprints.has(configFingerprint)) fail("Configuration fingerprints must be unique; duplicate configurations are not separate trials.");
    trialIds.add(trialId);
    configFingerprints.add(configFingerprint);
    if (!Array.isArray(trial.returns) || trial.returns.length < STRATEGY_TRIAL_LEDGER_MIN_OBSERVATIONS) {
      fail("Every trial needs at least 20 aligned net-return observations.");
    }
    const returns = trial.returns.map((entry, returnIndex) => {
      if (!isRecord(entry) || !validTimestamp(entry.timestamp)) {
        fail("Trial " + trialId + " return " + (returnIndex + 1) + " needs a valid UTC timestamp.");
      }
      const netReturnPct = Number(entry.netReturnPct);
      if (!Number.isFinite(netReturnPct) || Math.abs(netReturnPct) > 100_000) {
        fail("Trial " + trialId + " contains an invalid net percentage return.");
      }
      return { timestamp: entry.timestamp, netReturnPct };
    });
    for (let i = 1; i < returns.length; i += 1) {
      if (Date.parse(returns[i].timestamp) <= Date.parse(returns[i - 1].timestamp)) {
        fail("Return timestamps must be strictly increasing with no duplicates.");
      }
    }
    const timestamps = returns.map((entry) => entry.timestamp);
    if (referenceTimestamps === null) referenceTimestamps = timestamps;
    else if (timestamps.length !== referenceTimestamps.length ||
      timestamps.some((timestamp, i) => timestamp !== referenceTimestamps[i])) {
      fail("All trials must use exactly the same ordered return timestamps; partial or misaligned series cannot be compared.");
    }
    return { trialId, strategyName, configFingerprint, returns };
  });

  return {
    schemaVersion: STRATEGY_TRIAL_LEDGER_SCHEMA_VERSION,
    status: "comparable_matrix_validated",
    datasetHash: datasetHash.toLowerCase(),
    horizonBars,
    returnUnit: "percent",
    trialCount: trials.length,
    observationCount: referenceTimestamps.length,
    firstReturnAt: referenceTimestamps[0],
    lastReturnAt: referenceTimestamps[referenceTimestamps.length - 1],
    trialInventoryCompleteness: "user_attested_not_independently_verified",
    datasetAndStrategyProvenance: "user_supplied_not_independently_verified",
    deflatedSharpeRatio: "not_computed",
    probabilityOfBacktestOverfitting: "not_computed",
    limitations: [
      "Structural comparability only: dataset identity, strategy configurations, costs and reported returns are not independently authenticated.",
      "The user must attest that every attempted configuration, including discarded trials, is included; this validator cannot discover omitted experiments.",
      "No Deflated Sharpe Ratio or Probability of Backtest Overfitting is computed by this intake validator.",
      "A comparable return matrix does not establish predictive edge, statistical independence, or future profitability.",
    ],
    trials,
  };
}
