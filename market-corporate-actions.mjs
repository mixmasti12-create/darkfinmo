const MAX_CORPORATE_ACTIONS = 1_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 .:_&-]{0,39}$/;

function invalid(code, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = 400;
  return error;
}

function validDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function positiveNumber(value, field) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw invalid("invalid_corporate_action_value", field + " must be a positive finite number.");
  }
  return number;
}

function normalizeExchange(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.trim().length > 80) {
    throw invalid("invalid_corporate_action_exchange", "exchange must be a short string or null.");
  }
  return value.trim().toUpperCase();
}

function normalizeTimestamp(value, field) {
  if (typeof value !== "string" || value.length > 80 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw invalid("invalid_corporate_action_timestamp", field + " must be an ISO 8601 timestamp with an explicit timezone.");
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    throw invalid("invalid_corporate_action_timestamp", field + " is not a valid timestamp.");
  }
  return new Date(milliseconds).toISOString();
}

function normalizeSource(input) {
  const name = typeof input.sourceName === "string" ? input.sourceName.trim() : "";
  if (!name || name.length > 160) {
    throw invalid("missing_corporate_action_source", "Every event requires a sourceName (for example, issuer filing, exchange notice, or user note).");
  }
  const reference = typeof input.sourceReference === "string" ? input.sourceReference.trim() : "";
  if (!reference || reference.length > 240) {
    throw invalid("missing_corporate_action_source", "Every event requires a sourceReference identifying the notice or document used.");
  }
  let url = null;
  if (input.sourceUrl !== undefined && input.sourceUrl !== null && input.sourceUrl !== "") {
    try { url = new URL(String(input.sourceUrl)).toString(); }
    catch { throw invalid("invalid_corporate_action_source_url", "sourceUrl must be a valid HTTPS URL."); }
    if (!url.startsWith("https://")) {
      throw invalid("invalid_corporate_action_source_url", "sourceUrl must use HTTPS.");
    }
  }
  return { name, reference, url, verificationStatus: "user_supplied_unverified" };
}

function normalizeAction(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw invalid("invalid_corporate_action", "Each corporate action must be an object.");
  }
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_PATTERN.test(symbol)) {
    throw invalid("invalid_corporate_action_symbol", "Every event must include a valid instrument symbol.");
  }
  const exchange = normalizeExchange(input.exchange ?? null);
  const exDate = input.exDate;
  if (!validDate(exDate)) {
    throw invalid("invalid_corporate_action_date", "exDate must be a valid YYYY-MM-DD calendar date.");
  }
  const type = input.type;
  if (type !== "split" && type !== "cash_dividend") {
    throw invalid("unsupported_corporate_action_type", "Only split and cash_dividend events are supported in this version.");
  }
  const source = normalizeSource(input);

  if (type === "split") {
    const newShares = positiveNumber(input.newShares, "newShares");
    const oldShares = positiveNumber(input.oldShares, "oldShares");
    if (!Number.isInteger(newShares) || !Number.isInteger(oldShares) || newShares > 1_000_000 || oldShares > 1_000_000) {
      throw invalid("invalid_split_ratio", "Split newShares and oldShares must be positive integers no greater than 1,000,000.");
    }
    return {
      eventId: [symbol, exchange ?? "UNQUALIFIED", exDate, "split"].join(":"),
      symbol, exchange, exDate, type,
      newShares, oldShares,
      priceFactor: oldShares / newShares,
      quantityFactor: newShares / oldShares,
      source
    };
  }

  const cashDividendPerShare = positiveNumber(input.cashDividendPerShare, "cashDividendPerShare");
  const currency = typeof input.currency === "string" ? input.currency.trim().toUpperCase() : "";
  if (!CURRENCY_PATTERN.test(currency)) {
    throw invalid("invalid_corporate_action_currency", "Dividend currency must be a three-letter currency code.");
  }
  const referenceClose = positiveNumber(input.referenceClose, "referenceClose");
  if (cashDividendPerShare >= referenceClose) {
    throw invalid("invalid_dividend_factor", "Cash dividend must be smaller than the verified-in-dataset previous close.");
  }
  const referenceCloseTimestamp = normalizeTimestamp(input.referenceCloseTimestamp, "referenceCloseTimestamp");
  return {
    eventId: [symbol, exchange ?? "UNQUALIFIED", exDate, "cash_dividend"].join(":"),
    symbol, exchange, exDate, type,
    cashDividendPerShare, currency,
    referenceClose, referenceCloseTimestamp,
    priceFactor: (referenceClose - cashDividendPerShare) / referenceClose,
    quantityFactor: 1,
    source
  };
}

function rowSessionDate(bar) {
  const date = typeof bar.sessionDate === "string" ? bar.sessionDate : String(bar.timestamp ?? "").slice(0, 10);
  if (!validDate(date)) {
    throw invalid("invalid_corporate_action_bar_date", "Every bar must have a valid sessionDate or timestamp date.");
  }
  return date;
}

function instrumentMatches(bar, action) {
  const symbol = typeof bar.symbol === "string" ? bar.symbol.trim().toUpperCase() : "";
  const exchange = normalizeExchange(bar.exchange ?? null);
  return symbol === action.symbol && exchange === action.exchange;
}

function validateEventCoverage(bars, action) {
  const matching = bars.filter((bar) => instrumentMatches(bar, action));
  if (!matching.length) {
    throw invalid("corporate_action_instrument_not_found", "No imported bars match corporate action " + action.eventId + ".");
  }
  const priorBars = matching.filter((bar) => rowSessionDate(bar) < action.exDate);
  const eventOrLaterBars = matching.filter((bar) => rowSessionDate(bar) >= action.exDate);
  if (!priorBars.length || !eventOrLaterBars.length) {
    throw invalid("corporate_action_outside_dataset", "Each corporate action must fall inside the imported instrument's date coverage, with bars both before and on/after exDate.");
  }
  if (action.type === "cash_dividend") {
    const referenced = matching.find((bar) => normalizeTimestamp(bar.timestamp, "bar.timestamp") === action.referenceCloseTimestamp);
    if (!referenced || rowSessionDate(referenced) >= action.exDate) {
      throw invalid("dividend_reference_close_missing", "referenceCloseTimestamp must match an imported bar for the same instrument before exDate.");
    }
    const latestPrior = priorBars.reduce((latest, bar) =>
      Date.parse(bar.timestamp) > Date.parse(latest.timestamp) ? bar : latest
    );
    if (normalizeTimestamp(latestPrior.timestamp, "latest prior bar timestamp") !== action.referenceCloseTimestamp) {
      throw invalid("dividend_reference_close_not_latest", "referenceCloseTimestamp must identify the latest imported bar before exDate.");
    }
    const close = Number(referenced.close);
    const tolerance = Math.max(1, Math.abs(close)) * 1e-9;
    if (!Number.isFinite(close) || Math.abs(close - action.referenceClose) > tolerance) {
      throw invalid("dividend_reference_close_mismatch", "referenceClose must exactly match the imported closing value at referenceCloseTimestamp.");
    }
  }
}

function treatmentFor(types) {
  const hasSplit = types.has("split");
  const hasDividend = types.has("cash_dividend");
  if (hasSplit && hasDividend) return "split_and_dividend_adjusted";
  if (hasSplit) return "split_adjusted";
  if (hasDividend) return "dividend_adjusted";
  return "unknown_unverified";
}

/**
 * Apply user-supplied split and cash-dividend events to historical bars.
 *
 * This does not fetch, verify or infer corporate actions. It requires explicit ex-dates,
 * split ratios or dividend inputs and an exact in-dataset previous close for dividends.
 * Price and volume transformations are backward adjustments for bars strictly before exDate.
 */
export function applyCorporateActions(bars, rawEvents) {
  if (!Array.isArray(bars) || !bars.length) {
    throw invalid("invalid_corporate_action_dataset", "Import OHLCV bars before applying corporate actions.");
  }
  if (!Array.isArray(rawEvents) || rawEvents.length < 1 || rawEvents.length > MAX_CORPORATE_ACTIONS) {
    throw invalid("invalid_corporate_action_count", "Provide between 1 and " + MAX_CORPORATE_ACTIONS + " corporate action event(s).");
  }
  const actions = rawEvents.map(normalizeAction)
    .sort((left, right) =>
      left.exDate.localeCompare(right.exDate) ||
      left.symbol.localeCompare(right.symbol) ||
      (left.exchange ?? "").localeCompare(right.exchange ?? "")
    );
  const eventKeys = new Set();
  for (const action of actions) {
    if (eventKeys.has(action.eventId)) {
      throw invalid("duplicate_corporate_action", "Duplicate corporate-action event: " + action.eventId + ".");
    }
    eventKeys.add(action.eventId);
    validateEventCoverage(bars, action);
  }

  const byInstrumentDate = new Set();
  for (const action of actions) {
    const key = action.symbol + "\u0000" + (action.exchange ?? "") + "\u0000" + action.exDate;
    if (byInstrumentDate.has(key)) {
      throw invalid("same_date_corporate_actions_unsupported", "Multiple events for the same instrument and exDate are not combined in this version; import a source-normalized series or separate the events.");
    }
    byInstrumentDate.add(key);
  }

  const transformedBars = bars.map((bar) => ({ ...bar }));
  const audit = [];
  for (const action of actions) {
    let affectedRows = 0;
    for (let index = 0; index < transformedBars.length; index += 1) {
      const bar = transformedBars[index];
      if (!instrumentMatches(bar, action) || rowSessionDate(bar) >= action.exDate) continue;
      const open = Number(bar.open) * action.priceFactor;
      const high = Number(bar.high) * action.priceFactor;
      const low = Number(bar.low) * action.priceFactor;
      const close = Number(bar.close) * action.priceFactor;
      const volume = bar.volume === null || bar.volume === undefined
        ? null : Number(bar.volume) * action.quantityFactor;
      if (![open, high, low, close].every((value) => Number.isFinite(value) && value > 0) ||
          (volume !== null && (!Number.isFinite(volume) || volume < 0))) {
        throw invalid("corporate_action_transform_overflow", "Applying " + action.eventId + " produced invalid OHLCV values.");
      }
      transformedBars[index] = { ...bar, open, high, low, close, volume };
      affectedRows += 1;
    }
    if (!affectedRows) {
      throw invalid("corporate_action_no_affected_rows", "Corporate action " + action.eventId + " does not adjust any imported pre-exDate bars.");
    }
    audit.push({
      ...action,
      sourceStatus: "user_supplied_unverified",
      formula: action.type === "split"
        ? "historical_OHLC_divided_by_newShares_over_oldShares_and_volume_multiplied_by_same_ratio"
        : "historical_OHLC_multiplied_by_(previousClose_minus_cashDividend)_over_previousClose",
      affectedRows
    });
  }

  const types = new Set(actions.map((action) => action.type));
  return Object.freeze({
    bars: transformedBars,
    events: audit,
    eventCount: audit.length,
    adjustmentTreatment: treatmentFor(types),
    sourceStatus: "user_supplied_unverified",
    limitations: [
      "Corporate-action events and source references were entered by the user and were not independently verified against an issuer, exchange or licensed provider.",
      "Split adjustment divides historical OHLC by the new-shares/old-shares ratio and multiplies historical volume by that ratio, only for bars strictly before exDate.",
      "Cash-dividend price adjustment multiplies historical OHLC by (previous close minus dividend per share) / previous close, using an exact previous close bar in this imported dataset; volume is unchanged.",
      "This is a backward price adjustment, not a total-return series. Cash dividends are not reinvested and portfolio cash distributions are not simulated.",
      "At most one corporate-action event per instrument/exDate is supported. Multi-event same-date handling, rights issues, spin-offs, mergers, symbol changes, taxes and currency conversion are not implemented.",
      "The transformation does not establish that the source OHLCV data or corporate-action event is authentic, complete, licensed or correct."
    ]
  });
}

export function summarizeCorporateActionTreatment(events) {
  if (!Array.isArray(events)) {
    throw invalid("invalid_corporate_action_events", "events must be an array.");
  }
  return treatmentFor(new Set(events.map((event) => event?.type).filter((type) => type === "split" || type === "cash_dividend")));
}
