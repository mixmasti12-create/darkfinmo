import { listInstrumentMaster } from "./market-instruments.mjs";

export const MARKET_DATASET_MANIFEST_SCHEMA_VERSION = 4;
export const MARKET_DATASET_CANONICALIZATION = "darkfinmo-ohlcv-canonical-v4";
export const MARKET_DATASET_SOURCE_RIGHTS_CLAIMS = Object.freeze([
  "unknown_unverified",
  "personal_noncommercial_declared",
  "internal_research_declared",
  "derived_outputs_declared",
  "public_display_permission_claimed",
  "public_redistribution_permission_claimed"
]);
const SOURCE_RIGHTS_CLAIM_SET = new Set(MARKET_DATASET_SOURCE_RIGHTS_CLAIMS);
export const MARKET_DATASET_ADJUSTMENT_TREATMENTS = Object.freeze([
  "unknown_unverified",
  "raw_unadjusted",
  "split_adjusted",
  "dividend_adjusted",
  "split_and_dividend_adjusted",
  "total_return_adjusted",
  "provider_adjusted_unspecified",
  "not_applicable"
]);
const ADJUSTMENT_TREATMENT_SET = new Set(MARKET_DATASET_ADJUSTMENT_TREATMENTS);
export const MAX_DATASET_ROWS = 100_000;

function invalid(code, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = 400;
  return error;
}

function normalizeSymbol(value) {
  const symbol = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[A-Z0-9][A-Z0-9 .:_&-]{0,39}$/.test(symbol)) {
    throw invalid("invalid_dataset_symbol", "Every dataset bar must have a valid instrument symbol.");
  }
  return symbol;
}

function normalizeExchange(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.trim().length > 80) {
    throw invalid("invalid_dataset_exchange", "exchange must be a short string or null.");
  }
  return value.trim().toUpperCase();
}

function normalizeTimestamp(value) {
  const match = typeof value === "string" && value.length <= 80
    ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/i.exec(value)
    : null;
  if (!match) {
    throw invalid("invalid_dataset_timestamp", "Dataset timestamps must be ISO 8601 date-times with explicit timezones.");
  }
  const dateOnly = match[1] + "-" + match[2] + "-" + match[3];
  const dateCheck = new Date(dateOnly + "T00:00:00.000Z");
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || 0);
  const offsetHour = Number(match[10] || 0);
  const offsetMinute = Number(match[11] || 0);
  if (!Number.isFinite(dateCheck.getTime()) || dateCheck.toISOString().slice(0, 10) !== dateOnly ||
      hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) {
    throw invalid("invalid_dataset_timestamp", "A dataset timestamp is not a valid ISO 8601 date-time.");
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    throw invalid("invalid_dataset_timestamp", "A dataset timestamp is invalid.");
  }
  return { milliseconds, timestamp: new Date(milliseconds).toISOString() };
}

function finitePrice(value, field) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw invalid("invalid_dataset_ohlc", field + " must be a positive finite number.");
  }
  return Object.is(number, -0) ? 0 : number;
}

function normalizeVolume(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw invalid("invalid_dataset_volume", "volume must be a non-negative finite number or null.");
  }
  return Object.is(number, -0) ? 0 : number;
}

function mapInstrumentReference(symbol, exchange) {
  let candidates = [];
  if (exchange) {
    try {
      candidates = listInstrumentMaster({ query: symbol, exchange });
    } catch {
      candidates = [];
    }
  } else {
    candidates = listInstrumentMaster({ query: symbol, assetClass: "crypto" });
  }
  const exact = candidates.filter((item) => item.symbol === symbol &&
    (exchange ? item.exchangeId !== null : item.assetClass === "crypto" && item.exchangeId === null));
  if (exact.length !== 1) {
    return {
      instrumentId: null,
      mappingStatus: "unresolved",
      metadataStatus: "not_matched",
      sourceVerified: false
    };
  }
  return {
    instrumentId: exact[0].instrumentId,
    mappingStatus: "reference_match_unverified",
    metadataStatus: exact[0].metadataStatus,
    sourceVerified: exact[0].source.verified === true
  };
}

function normalizeAdjustmentTreatment(value) {
  const treatment = value ?? "unknown_unverified";
  if (typeof treatment !== "string" || !ADJUSTMENT_TREATMENT_SET.has(treatment)) {
    throw invalid("invalid_dataset_adjustment_treatment", "adjustmentTreatment must be one of the declared dataset adjustment states.");
  }
  return {
    treatment,
    declarationStatus: treatment === "unknown_unverified" ? "not_declared" : "user_declared_unverified"
  };
}

function normalizeAdjustmentEvents(value) {
  const events = value ?? [];
  if (!Array.isArray(events) || events.length > 1_000) {
    throw invalid("invalid_dataset_adjustment_events", "adjustmentEvents must be an array of at most 1,000 user-supplied corporate-action events.");
  }
  const normalized = events.map((event, index) => {
    if (!event || typeof event !== "object" || Array.isArray(event)) {
      throw invalid("invalid_dataset_adjustment_event", "Adjustment event " + (index + 1) + " must be an object.");
    }
    const symbol = normalizeSymbol(event.symbol);
    const exchange = normalizeExchange(event.exchange ?? null);
    const exDate = event.exDate;
    if (typeof exDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(exDate)) {
      throw invalid("invalid_dataset_adjustment_event_date", "Every adjustment event requires a YYYY-MM-DD exDate.");
    }
    const date = new Date(exDate + "T00:00:00.000Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== exDate) {
      throw invalid("invalid_dataset_adjustment_event_date", "An adjustment event exDate is not a valid calendar date.");
    }
    if (event.type !== "split" && event.type !== "cash_dividend") {
      throw invalid("invalid_dataset_adjustment_event_type", "Only split and cash_dividend events can enter the canonical dataset manifest.");
    }
    if (event.sourceStatus !== "user_supplied_unverified" || event.source?.verificationStatus !== "user_supplied_unverified") {
      throw invalid("invalid_dataset_adjustment_event_provenance", "Corporate-action event provenance must remain user_supplied_unverified.");
    }
    const sourceName = typeof event.source?.name === "string" ? event.source.name.trim() : "";
    const sourceReference = typeof event.source?.reference === "string" ? event.source.reference.trim() : "";
    if (!sourceName || !sourceReference) {
      throw invalid("invalid_dataset_adjustment_event_source", "Every corporate-action event must preserve its source name and reference.");
    }
    let sourceUrl = null;
    if (event.source?.url !== null && event.source?.url !== undefined && event.source?.url !== "") {
      try { sourceUrl = new URL(String(event.source.url)).toString(); }
      catch { throw invalid("invalid_dataset_adjustment_event_source_url", "Corporate-action sourceUrl must be a valid HTTPS URL."); }
      if (!sourceUrl.startsWith("https://")) {
        throw invalid("invalid_dataset_adjustment_event_source_url", "Corporate-action sourceUrl must use HTTPS.");
      }
    }
    const priceFactor = Number(event.priceFactor);
    const quantityFactor = Number(event.quantityFactor);
    const affectedRows = Number(event.affectedRows);
    if (!Number.isFinite(priceFactor) || priceFactor <= 0 ||
        !Number.isFinite(quantityFactor) || quantityFactor <= 0 ||
        !Number.isInteger(affectedRows) || affectedRows < 1) {
      throw invalid("invalid_dataset_adjustment_event_factor", "Corporate-action factors must be positive and affectedRows must be a positive integer.");
    }
    const base = {
      eventId: typeof event.eventId === "string" ? event.eventId : [symbol, exchange ?? "UNQUALIFIED", exDate, event.type].join(":"),
      symbol, exchange, exDate, type: event.type, priceFactor, quantityFactor, affectedRows,
      sourceStatus: "user_supplied_unverified",
      formula: typeof event.formula === "string" ? event.formula : "",
      source: { name: sourceName, reference: sourceReference, url: sourceUrl, verificationStatus: "user_supplied_unverified" }
    };
    if (!base.formula) {
      throw invalid("invalid_dataset_adjustment_event_formula", "Every corporate-action event must preserve its formula description.");
    }
    if (event.type === "split") {
      const newShares = Number(event.newShares);
      const oldShares = Number(event.oldShares);
      if (!Number.isInteger(newShares) || newShares <= 0 || !Number.isInteger(oldShares) || oldShares <= 0) {
        throw invalid("invalid_dataset_adjustment_event_ratio", "Split events require positive integer newShares and oldShares.");
      }
      const expectedPriceFactor = oldShares / newShares;
      const expectedQuantityFactor = newShares / oldShares;
      if (Math.abs(priceFactor - expectedPriceFactor) > 1e-12 || Math.abs(quantityFactor - expectedQuantityFactor) > 1e-12) {
        throw invalid("invalid_dataset_adjustment_event_ratio", "Split event factors do not match its declared share ratio.");
      }
      return { ...base, newShares, oldShares };
    }
    const cashDividendPerShare = Number(event.cashDividendPerShare);
    const referenceClose = Number(event.referenceClose);
    const currency = typeof event.currency === "string" ? event.currency.trim().toUpperCase() : "";
    const referenceCloseTimestamp = typeof event.referenceCloseTimestamp === "string" ? event.referenceCloseTimestamp : "";
    if (!Number.isFinite(cashDividendPerShare) || cashDividendPerShare <= 0 ||
        !Number.isFinite(referenceClose) || referenceClose <= cashDividendPerShare ||
        !/^[A-Z]{3}$/.test(currency) ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(referenceCloseTimestamp) ||
        !Number.isFinite(Date.parse(referenceCloseTimestamp))) {
      throw invalid("invalid_dataset_adjustment_event_dividend", "Cash-dividend events require a positive amount, currency, reference close and reference-close timestamp.");
    }
    const expectedPriceFactor = (referenceClose - cashDividendPerShare) / referenceClose;
    if (Math.abs(priceFactor - expectedPriceFactor) > 1e-12 || Math.abs(quantityFactor - 1) > 1e-12) {
      throw invalid("invalid_dataset_adjustment_event_dividend", "Cash-dividend event factors do not match the declared previous-close calculation.");
    }
    return { ...base, cashDividendPerShare, currency, referenceClose, referenceCloseTimestamp };
  });
  normalized.sort((left, right) =>
    left.exDate.localeCompare(right.exDate) ||
    left.symbol.localeCompare(right.symbol) ||
    (left.exchange ?? "").localeCompare(right.exchange ?? "") ||
    left.type.localeCompare(right.type)
  );
  const keys = new Set();
  for (const event of normalized) {
    if (keys.has(event.eventId)) {
      throw invalid("duplicate_dataset_adjustment_event", "The dataset manifest cannot contain duplicate adjustment event identifiers.");
    }
    keys.add(event.eventId);
  }
  return normalized;
}

function normalizeSourceDeclaration(value) {
  const input = value ?? {};
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw invalid("invalid_dataset_source_declaration", "sourceDeclaration must be an object.");
  }
  const name = typeof input.name === "string" ? input.name.trim() : "User-supplied source";
  const reference = typeof input.reference === "string" ? input.reference.trim() : "";
  const rightsEvidenceReference = typeof input.rightsEvidenceReference === "string"
    ? input.rightsEvidenceReference.trim() : "";
  const rightsClaim = input.rightsClaim ?? "unknown_unverified";
  if (!name || name.length > 160) {
    throw invalid("invalid_dataset_source_name", "Source name must contain 1 to 160 characters.");
  }
  if (reference.length > 500 || rightsEvidenceReference.length > 500) {
    throw invalid("invalid_dataset_source_reference", "Source and rights-evidence references must be 500 characters or fewer.");
  }
  for (const [field, raw] of [["reference", reference], ["rightsEvidenceReference", rightsEvidenceReference]]) {
    if (!raw) continue;
    if (/^https?:/i.test(raw)) {
      let url;
      try { url = new URL(raw); }
      catch { throw invalid("invalid_dataset_source_reference", field + " must be a valid HTTPS URL or a short agreement reference."); }
      if (url.protocol !== "https:") {
        throw invalid("invalid_dataset_source_reference", field + " URLs must use HTTPS.");
      }
    }
  }
  if (typeof rightsClaim !== "string" || !SOURCE_RIGHTS_CLAIM_SET.has(rightsClaim)) {
    throw invalid("invalid_dataset_source_rights_claim", "rightsClaim must use a supported user-declared rights label.");
  }
  if ((rightsClaim === "public_display_permission_claimed" ||
       rightsClaim === "public_redistribution_permission_claimed") && !rightsEvidenceReference) {
    throw invalid("dataset_public_rights_evidence_required", "A public display or redistribution claim requires a source link or written-agreement reference. The claim will still remain unverified.");
  }
  const declarationStatus = name !== "User-supplied source" || reference || rightsEvidenceReference ||
      rightsClaim !== "unknown_unverified"
    ? "user_declared_unverified" : "not_declared";
  return {
    name,
    reference: reference || null,
    rightsClaim,
    rightsEvidenceReference: rightsEvidenceReference || null,
    declarationStatus,
    rightsStatus: "user_supplied_rights_unverified",
    sourceVerified: false
  };
}

function normalizeInterval(value) {
  if (value === null || value === undefined || value === "") {
    return { value: null, status: "not_declared" };
  }
  if (typeof value !== "string" || value.trim().length > 32) {
    throw invalid("invalid_dataset_interval", "interval must be a short string or null.");
  }
  return { value: value.trim().toLowerCase(), status: "user_declared_unverified" };
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Create a reproducible, content-addressed manifest for normalized OHLCV bars.
 * Raw rows are hashed but are not copied into the returned manifest.
 */
export async function createMarketDatasetManifest(bars, options = {}) {
  if (!Array.isArray(bars) || bars.length < 1 || bars.length > MAX_DATASET_ROWS) {
    throw invalid("invalid_dataset_size", "A dataset must contain 1 to " + MAX_DATASET_ROWS + " OHLCV bars.");
  }

  const interval = normalizeInterval(options.interval);
  const adjustment = normalizeAdjustmentTreatment(options.adjustmentTreatment);
  const adjustmentEvents = normalizeAdjustmentEvents(options.adjustmentEvents);
  const sourceDeclaration = normalizeSourceDeclaration(options.sourceDeclaration);
  const eventTypes = new Set(adjustmentEvents.map((event) => event.type));
  const expectedTreatment = eventTypes.size === 0 ? adjustment.treatment :
    eventTypes.has("split") && eventTypes.has("cash_dividend") ? "split_and_dividend_adjusted" :
      eventTypes.has("split") ? "split_adjusted" : "dividend_adjusted";
  if (adjustmentEvents.length && adjustment.treatment !== expectedTreatment) {
    throw invalid("adjustment_treatment_event_mismatch", "adjustmentTreatment must match the applied corporate-action event types.");
  }
  const lastByInstrument = new Map();
  const duplicateKeys = new Set();
  const canonicalRows = bars.map((bar, index) => {
    if (!bar || typeof bar !== "object" || Array.isArray(bar)) {
      throw invalid("invalid_dataset_bar", "Dataset row " + (index + 1) + " must be an OHLCV object.");
    }
    const symbol = normalizeSymbol(bar.symbol);
    const exchange = normalizeExchange(bar.exchange ?? null);
    const parsedTime = normalizeTimestamp(bar.timestamp);
    const instrumentKey = symbol + "\u0000" + (exchange ?? "");
    const duplicateKey = [symbol, exchange ?? "", parsedTime.timestamp].join("\u0000");
    if (duplicateKeys.has(duplicateKey)) {
      throw invalid("duplicate_dataset_bar", "A dataset cannot contain duplicate symbol/exchange/timestamp bars.");
    }
    const previous = lastByInstrument.get(instrumentKey);
    if (previous !== undefined && parsedTime.milliseconds <= previous) {
      throw invalid("invalid_dataset_chronology", "Timestamps must be strictly increasing for each symbol and exchange.");
    }
    lastByInstrument.set(instrumentKey, parsedTime.milliseconds);
    duplicateKeys.add(duplicateKey);

    const open = finitePrice(bar.open, "open");
    const high = finitePrice(bar.high, "high");
    const low = finitePrice(bar.low, "low");
    const close = finitePrice(bar.close, "close");
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      throw invalid("invalid_dataset_ohlc", "OHLC values are inconsistent for " + symbol + " at " + parsedTime.timestamp + ".");
    }
    const volume = normalizeVolume(bar.volume ?? null);


    return { symbol, exchange, timestamp: parsedTime.timestamp, open, high, low, close, volume };
  });

  canonicalRows.sort((left, right) =>
    compareText(left.symbol, right.symbol) ||
    compareText(left.exchange ?? "", right.exchange ?? "") ||
    compareText(left.timestamp, right.timestamp)
  );

  const canonicalPayload = JSON.stringify({
    canonicalization: MARKET_DATASET_CANONICALIZATION,
    interval: interval.value,
    adjustmentTreatment: adjustment.treatment,
    adjustmentEvents,
    sourceDeclaration,
    rows: canonicalRows
  });
  const cryptoProvider = Object.hasOwn(options, "crypto") ? options.crypto : globalThis.crypto;
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    const error = new Error("Web Crypto SHA-256 is unavailable; a reproducible dataset hash was not created.");
    error.code = "dataset_hash_unavailable";
    error.statusCode = 503;
    throw error;
  }

  const digest = await cryptoProvider.subtle.digest("SHA-256", new TextEncoder().encode(canonicalPayload));
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const groups = new Map();
  for (const row of canonicalRows) {
    const key = row.symbol + "\u0000" + (row.exchange ?? "");
    const group = groups.get(key) ?? { symbol: row.symbol, exchange: row.exchange, count: 0, firstTimestamp: row.timestamp, lastTimestamp: row.timestamp };
    group.count += 1;
    group.lastTimestamp = row.timestamp;
    groups.set(key, group);
  }

  const allInstrumentSummaries = [...groups.values()].map((group) => ({
    ...group,
    ...mapInstrumentReference(group.symbol, group.exchange)
  }));
  const MAX_INSTRUMENT_SUMMARIES = 250;
  const instruments = allInstrumentSummaries.slice(0, MAX_INSTRUMENT_SUMMARIES);
  const allTimes = canonicalRows.map((row) => row.timestamp).sort(compareText);

  return Object.freeze({
    schemaVersion: MARKET_DATASET_MANIFEST_SCHEMA_VERSION,
    canonicalization: MARKET_DATASET_CANONICALIZATION,
    hashAlgorithm: "SHA-256",
    contentHash: "sha256:" + hash,
    rowCount: canonicalRows.length,
    instrumentCount: allInstrumentSummaries.length,
    instrumentSummariesIncluded: instruments.length,
    instrumentSummaryTruncated: allInstrumentSummaries.length > instruments.length,
    firstTimestamp: allTimes[0],
    lastTimestamp: allTimes[allTimes.length - 1],
    interval,
    adjustment,
    adjustmentEvents,
    instruments,
    source: {
      type: "user_supplied_csv",
      verificationStatus: "user_supplied_unverified",
      sourceVerified: false,
      rightsStatus: "user_supplied_rights_unverified",
      declaration: sourceDeclaration
    },
    quality: {
      ohlcValidation: "passed",
      chronologicalValidation: "passed_per_symbol_and_exchange",
      duplicateBarCount: 0,
      timestamps: "normalized_to_utc_from_explicit_timezones",
      volume: "validated_non_negative_or_null",
      actionability: "descriptive_only"
    },
    limitations: [
      "The hash identifies canonical OHLCV rows, declared interval, adjustment treatment, supplied adjustment-event declarations, and the user-declared source/rights references; it does not verify the file publisher, exchange listing, provider rights, corporate actions, or the truth of the supplied prices.",
      "Source identity, evidence references, and rights labels are user declarations only. A public display or redistribution claim is never treated as licensed or independently verified by this manifest.",
      "Corporate-action events and adjustment treatment are user-supplied declarations. Deterministic transformations do not verify provider methodology or corporate-action source authenticity.",
      "Unknown adjustment treatment is the default. A user selection does not make raw, split-adjusted, dividend-adjusted, or total-return data independently verified.",
      "Instrument reference matches are explicitly unverified until an independent exchange or provider source confirms them.",
      "The manifest contains summary metadata only and does not retain or upload raw OHLCV rows."
    ]
  });
}
