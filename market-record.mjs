export const MARKET_RECORD_SCHEMA_VERSION = 1;

const ASSET_CLASSES = new Set(["crypto", "equity", "unknown", "mixed"]);
const FRESHNESS_STATUSES = new Set(["fresh", "delayed", "stale", "unavailable", "unverified", "unknown"]);
const SOURCE_TIME_TYPES = new Set(["trade_timestamp", "bar_open_timestamp", "daily_bar_date", "observation_timestamp_range_end", "none"]);
const RIGHTS_STATUSES = new Set(["unreviewed_for_display", "user_supplied_rights_unverified", "operator_declared_permission", "terms_permitted_derived_outputs", "license_reviewed", "not_applicable"]);
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 ._:-]{0,39}$/;
const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const FLAG_PATTERN = /^[a-z0-9][a-z0-9_.:-]{0,79}$/;

function invalid(message) {
  const error = new Error(message);
  error.code = "invalid_market_record";
  error.statusCode = 400;
  return error;
}

function calendarDateIsValid(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeTimestamp(value, field, allowDateOnly = false) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || value.length > 80) throw invalid(field + " must be a timestamp string or null.");
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (!calendarDateIsValid(value)) throw invalid(field + " is not a valid calendar date.");
    if (!allowDateOnly) throw invalid(field + " requires a timestamp with an explicit timezone, not a date-only value.");
    return value;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/i.exec(value);
  if (!match) throw invalid(field + " must be ISO 8601 with an explicit timezone.");
  const date = match[1] + "-" + match[2] + "-" + match[3];
  const hour = Number(match[4]), minute = Number(match[5]), second = Number(match[6] || 0);
  const offsetHour = Number(match[10] || 0), offsetMinute = Number(match[11] || 0);
  if (!calendarDateIsValid(date) || hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) {
    throw invalid(field + " is not a valid ISO 8601 timestamp.");
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) throw invalid(field + " is not a valid ISO 8601 timestamp.");
  return new Date(milliseconds).toISOString();
}

function nullableNonnegativeNumber(value, field) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw invalid(field + " must be a non-negative finite number or null.");
  }
  return value;
}

export function createMarketRecord(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid("A market record input object is required.");
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_PATTERN.test(symbol)) throw invalid("symbol must be a non-empty safe instrument identifier.");
  if (!ASSET_CLASSES.has(input.assetClass)) throw invalid("assetClass is not supported.");
  const interval = typeof input.interval === "string" ? input.interval.trim().toLowerCase() : "";
  if (!interval || interval.length > 32) throw invalid("interval must be a short non-empty string.");

  const exchange = input.exchange === null || input.exchange === undefined || input.exchange === ""
    ? null
    : typeof input.exchange === "string" && input.exchange.trim().length <= 80
      ? input.exchange.trim()
      : (() => { throw invalid("exchange must be a short string or null."); })();
  const currency = input.currency === null || input.currency === undefined || input.currency === ""
    ? null
    : typeof input.currency === "string" ? input.currency.trim().toUpperCase() : "";
  if (currency !== null && !/^[A-Z]{3,5}$/.test(currency)) throw invalid("currency must be an ISO-style currency/asset code or null.");

  const providerId = typeof input.providerId === "string" ? input.providerId.trim().toLowerCase() : "";
  const providerName = typeof input.providerName === "string" ? input.providerName.trim() : "";
  if (!PROVIDER_ID_PATTERN.test(providerId)) throw invalid("providerId must be a stable lower-case identifier.");
  if (!providerName || providerName.length > 100) throw invalid("providerName must be a non-empty string of at most 100 characters.");
  if (!RIGHTS_STATUSES.has(input.rightsStatus)) throw invalid("rightsStatus must explicitly describe the data-use status.");
  if (!FRESHNESS_STATUSES.has(input.freshnessStatus)) throw invalid("freshnessStatus is not supported.");
  if (typeof input.sourceVerified !== "boolean") throw invalid("sourceVerified must be explicitly true or false.");

  const sourceTimeType = input.sourceTimeType;
  if (!SOURCE_TIME_TYPES.has(sourceTimeType)) throw invalid("sourceTimeType is not supported.");
  const sourceTime = normalizeTimestamp(input.sourceTime ?? null, "sourceTime", sourceTimeType === "daily_bar_date");
  if (sourceTimeType === "none" && sourceTime !== null) throw invalid("sourceTimeType 'none' requires a null sourceTime.");
  if (sourceTimeType !== "none" && sourceTime === null) throw invalid("A source timestamp is required for the selected sourceTimeType.");
  if (sourceTimeType === "daily_bar_date" && sourceTime && !/^\d{4}-\d{2}-\d{2}$/.test(sourceTime)) {
    throw invalid("daily_bar_date must remain a date-only value; do not invent an intraday time.");
  }
  if (sourceTimeType !== "none" && sourceTimeType !== "daily_bar_date" && sourceTime && /^\d{4}-\d{2}-\d{2}$/.test(sourceTime)) {
    throw invalid("Timestamp type requires an explicit timezone.");
  }

  const retrievedAt = normalizeTimestamp(input.retrievedAt ?? null, "retrievedAt");
  const receivedAt = normalizeTimestamp(input.receivedAt ?? null, "receivedAt");
  const checkedAt = normalizeTimestamp(input.checkedAt, "checkedAt");
  if (!checkedAt) throw invalid("checkedAt is required.");
  const observedFrom = normalizeTimestamp(input.observedFrom ?? null, "observedFrom", true);
  const observedThrough = normalizeTimestamp(input.observedThrough ?? null, "observedThrough", true);
  if (observedFrom && observedThrough && Date.parse(observedFrom) > Date.parse(observedThrough)) {
    throw invalid("observedFrom cannot be later than observedThrough.");
  }

  const ageSeconds = nullableNonnegativeNumber(input.ageSeconds ?? null, "ageSeconds");
  const ageDays = nullableNonnegativeNumber(input.ageDays ?? null, "ageDays");
  const cacheAgeSeconds = nullableNonnegativeNumber(input.cacheAgeSeconds ?? 0, "cacheAgeSeconds");
  const cacheTtlSeconds = nullableNonnegativeNumber(input.cacheTtlSeconds ?? 0, "cacheTtlSeconds");
  const cacheHit = input.cacheHit ?? false;
  if (typeof cacheHit !== "boolean") throw invalid("cacheHit must be a boolean.");
  if (cacheHit === false && cacheAgeSeconds !== 0) throw invalid("cacheAgeSeconds must be zero when cacheHit is false.");
  const flags = input.qualityFlags ?? [];
  if (!Array.isArray(flags) || flags.some(flag => typeof flag !== "string" || !FLAG_PATTERN.test(flag))) {
    throw invalid("qualityFlags must contain stable lower-case flag identifiers.");
  }

  return {
    schemaVersion: MARKET_RECORD_SCHEMA_VERSION,
    instrument: { symbol, assetClass: input.assetClass, exchange, currency, interval },
    source: { id: providerId, name: providerName, rightsStatus: input.rightsStatus },
    timestamps: { sourceTime, sourceTimeType, retrievedAt, receivedAt, checkedAt, observedFrom, observedThrough },
    freshness: { status: input.freshnessStatus, ageSeconds, ageDays, cacheHit, cacheAgeSeconds, cacheTtlSeconds },
    quality: {
      sourceVerified: input.sourceVerified,
      flags: [...new Set(flags)].sort(),
      actionability: "descriptive_only"
    }
  };
}
