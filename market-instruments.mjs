export const INSTRUMENT_MASTER_SCHEMA_VERSION = 1;
export const EXCHANGE_MASTER_SCHEMA_VERSION = 1;

const ASSET_CLASSES = new Set(["equity", "etf", "index", "crypto", "fx", "future", "option"]);
const METADATA_STATUSES = new Set([
  "unverified_reference",
  "user_supplied_unverified",
  "provider_verified",
  "exchange_verified"
]);
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 ._:-]{0,39}$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

const EXCHANGE_DEFINITIONS = [
  {
    id: "nse-equity",
    code: "NSE",
    name: "National Stock Exchange of India",
    country: "IN",
    region: "India",
    currency: "INR",
    timeZone: "Asia/Kolkata",
    marketType: "equity",
    regularSession: {
      name: "Normal / cash equity session",
      segment: "cash_equity",
      open: "09:15",
      close: "15:30",
      weekdays: [1, 2, 3, 4, 5],
      scheduleScope: "regular_cash_session_only"
    },
    source: {
      id: "nse-market-timings",
      name: "NSE India — Market Timings & Holidays",
      url: "https://www.nseindia.com/resources/exchange-communication-holidays",
      checkedOn: "2026-11-25"
    }
  },
  {
    id: "bse-equity",
    code: "BSE",
    name: "BSE Limited",
    country: "IN",
    region: "India",
    currency: "INR",
    timeZone: "Asia/Kolkata",
    marketType: "equity",
    regularSession: {
      name: "Continuous equity trading (T+1 reference)",
      segment: "equity_continuous_t_plus_1",
      open: "09:15",
      close: "15:30",
      weekdays: [1, 2, 3, 4, 5],
      scheduleScope: "regular_t_plus_1_continuous_session_only"
    },
    source: {
      id: "bse-equity-master-circular",
      name: "BSE — Equity Segment Master Circular",
      url: "https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?attachedId=8a7fec3a-95bc-4bd2-82de-76e2a84e2915&id=20250429-51",
      checkedOn: "2026-11-25"
    }
  },
  {
    id: "nasdaq-equity",
    code: "NASDAQ",
    name: "The Nasdaq Stock Market",
    country: "US",
    region: "United States",
    currency: "USD",
    timeZone: "America/New_York",
    marketType: "equity",
    regularSession: {
      name: "Regular market hours",
      segment: "regular_equity",
      open: "09:30",
      close: "16:00",
      weekdays: [1, 2, 3, 4, 5],
      scheduleScope: "regular_session_only"
    },
    source: {
      id: "nasdaq-equity-rule-1",
      name: "Nasdaq Equity 1 Rulebook",
      url: "https://listingcenter.nasdaq.com/assets/RuleBook/Nasdaq/rules/Nasdaq%20Equity%201.html",
      checkedOn: "2026-11-25"
    }
  },
  {
    id: "nyse-equity",
    code: "NYSE",
    name: "New York Stock Exchange",
    country: "US",
    region: "United States",
    currency: "USD",
    timeZone: "America/New_York",
    marketType: "equity",
    regularSession: {
      name: "Core trading session",
      segment: "core_equity",
      open: "09:30",
      close: "16:00",
      weekdays: [1, 2, 3, 4, 5],
      scheduleScope: "core_session_only"
    },
    source: {
      id: "nyse-trading-information",
      name: "NYSE — Trading Information",
      url: "https://www.nyse.com/trade/trading-information",
      checkedOn: "2026-11-25"
    }
  },
  {
    id: "nyse-arca-equities",
    code: "NYSE_ARCA",
    displayCode: "NYSE Arca",
    name: "NYSE Arca Equities",
    country: "US",
    region: "United States",
    currency: "USD",
    timeZone: "America/New_York",
    marketType: "equity",
    regularSession: {
      name: "Core trading session",
      segment: "core_equity",
      open: "09:30",
      close: "16:00",
      weekdays: [1, 2, 3, 4, 5],
      scheduleScope: "core_session_only"
    },
    source: {
      id: "nyse-arca-hours-calendars",
      name: "NYSE — Hours & Calendars (NYSE Arca Equities)",
      url: "https://www.nyse.com/trade/hours-calendars",
      checkedOn: "2026-11-25"
    },
    notes: [
      "Only the core session is modelled in this version.",
      "NYSE Arca has published extended/overnight session changes effective 2026-12-06; those sessions are intentionally not inferred or enabled by this core-session model."
    ]
  }
];

const EXCHANGE_BY_ID = new Map(EXCHANGE_DEFINITIONS.map((exchange) => [exchange.id, exchange]));
const EXCHANGE_ALIASES = new Map();
for (const exchange of EXCHANGE_DEFINITIONS) {
  EXCHANGE_ALIASES.set(exchange.id.toLowerCase(), exchange.id);
  EXCHANGE_ALIASES.set(exchange.code.toLowerCase(), exchange.id);
  EXCHANGE_ALIASES.set(exchange.name.toLowerCase(), exchange.id);
}
EXCHANGE_ALIASES.set("nse", "nse-equity");
EXCHANGE_ALIASES.set("bse", "bse-equity");
EXCHANGE_ALIASES.set("nasdaq", "nasdaq-equity");
EXCHANGE_ALIASES.set("nyse", "nyse-equity");
EXCHANGE_ALIASES.set("nyse arca", "nyse-arca-equities");

function invalid(message) {
  const error = new Error(message);
  error.code = "invalid_instrument_master_record";
  error.statusCode = 400;
  return error;
}

function positiveOrNull(value, field) {
  if (value === null || value === undefined) return null;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) throw invalid(field + " must be a positive finite number or null.");
  return number;
}

function resolveExchangeId(value) {
  if (value === null || value === undefined || value === "") return null;
  const key = String(value).trim().toLowerCase();
  const id = EXCHANGE_ALIASES.get(key);
  if (!id) throw invalid("exchangeId must identify a supported exchange in the exchange master.");
  return id;
}

export function createInstrumentMasterRecord(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw invalid("An instrument record object is required.");
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_PATTERN.test(symbol)) throw invalid("symbol must be a safe non-empty instrument identifier.");

  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 160) throw invalid("name must contain 1 to 160 characters.");

  const assetClass = String(input.assetClass ?? input.type ?? "").trim().toLowerCase();
  if (!ASSET_CLASSES.has(assetClass)) throw invalid("assetClass is not supported.");

  const exchangeId = resolveExchangeId(input.exchangeId ?? null);
  if (assetClass !== "crypto" && !exchangeId) {
    throw invalid("A supported exchangeId is required for non-crypto instruments.");
  }
  const exchange = exchangeId ? EXCHANGE_BY_ID.get(exchangeId) : null;

  const currency = input.currency === null || input.currency === undefined || input.currency === ""
    ? null : String(input.currency).trim().toUpperCase();
  if (currency !== null && !CURRENCY_PATTERN.test(currency)) throw invalid("currency must be a three-letter currency code or null.");

  const metadataStatus = input.metadataStatus ?? "user_supplied_unverified";
  if (!METADATA_STATUSES.has(metadataStatus)) throw invalid("metadataStatus is not supported.");
  const sourceInput = input.source;
  if (!sourceInput || typeof sourceInput !== "object" || Array.isArray(sourceInput)) {
    throw invalid("An explicit metadata source is required.");
  }
  const sourceId = typeof sourceInput.id === "string" ? sourceInput.id.trim().toLowerCase() : "";
  const sourceName = typeof sourceInput.name === "string" ? sourceInput.name.trim() : "";
  if (!ID_PATTERN.test(sourceId) || !sourceName || sourceName.length > 120) {
    throw invalid("source must include a stable id and a non-empty name.");
  }
  if (typeof sourceInput.verified !== "boolean") throw invalid("source.verified must be explicitly true or false.");
  const sourceUrl = sourceInput.url === null || sourceInput.url === undefined ? null : String(sourceInput.url);
  if (sourceUrl !== null) {
    let parsed;
    try { parsed = new URL(sourceUrl); } catch { throw invalid("source.url must be a valid HTTPS URL or null."); }
    if (parsed.protocol !== "https:") throw invalid("source.url must use HTTPS.");
  }
  if (metadataStatus === "unverified_reference" && sourceInput.verified) {
    throw invalid("unverified_reference metadata cannot claim a verified source.");
  }
  if ((metadataStatus === "provider_verified" || metadataStatus === "exchange_verified") && !sourceInput.verified) {
    throw invalid("Verified metadata status requires source.verified=true.");
  }

  const tickSize = positiveOrNull(input.tickSize, "tickSize");
  const lotSize = positiveOrNull(input.lotSize, "lotSize");
  const quantityStep = positiveOrNull(input.quantityStep, "quantityStep");
  const status = input.status ?? "unknown";
  if (!new Set(["active", "inactive", "delisted", "unknown"]).has(status)) {
    throw invalid("status must be active, inactive, delisted, or unknown.");
  }
  const market = typeof input.market === "string" && input.market.trim()
    ? input.market.trim()
    : exchange?.region ?? (assetClass === "crypto" ? "Crypto" : "Unknown");
  const displayExchange = exchange?.displayCode ?? exchange?.code ?? (assetClass === "crypto" ? "Crypto" : "Unknown");

  return Object.freeze({
    schemaVersion: INSTRUMENT_MASTER_SCHEMA_VERSION,
    instrumentId: (exchangeId ?? "unlisted-crypto") + ":" + assetClass + ":" + symbol.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    symbol,
    name,
    market,
    exchange: displayExchange,
    exchangeName: exchange?.name ?? null,
    exchangeId,
    assetClass,
    type: assetClass,
    country: exchange?.country ?? null,
    currency,
    tickSize,
    lotSize,
    quantityStep,
    status,
    metadataStatus,
    source: Object.freeze({ id: sourceId, name: sourceName, url: sourceUrl, verified: sourceInput.verified })
  });
}

const LEGACY_REFERENCE_SOURCE = Object.freeze({
  id: "darkfinmo-legacy-reference",
  name: "DarkFinMo legacy reference catalogue (not independently verified)",
  url: null,
  verified: false
});

const REFERENCE_ROWS = [
  { symbol: "NIFTY 50", name: "NIFTY 50", market: "India", exchangeId: "nse-equity", currency: "INR", assetClass: "index" },
  { symbol: "RELIANCE", name: "Reliance Industries", market: "India", exchangeId: "nse-equity", currency: "INR", assetClass: "equity" },
  { symbol: "TCS", name: "Tata Consultancy Services", market: "India", exchangeId: "nse-equity", currency: "INR", assetClass: "equity" },
  { symbol: "INFY", name: "Infosys", market: "India", exchangeId: "nse-equity", currency: "INR", assetClass: "equity" },
  { symbol: "AAPL", name: "Apple Inc.", market: "Global", exchangeId: "nasdaq-equity", currency: "USD", assetClass: "equity" },
  { symbol: "MSFT", name: "Microsoft", market: "Global", exchangeId: "nasdaq-equity", currency: "USD", assetClass: "equity" },
  { symbol: "SPY", name: "S&P 500 ETF", market: "Global", exchangeId: "nyse-arca-equities", currency: "USD", assetClass: "etf" },
  { symbol: "BTC-USD", name: "Bitcoin", market: "Crypto", exchangeId: null, currency: "USD", assetClass: "crypto" },
  { symbol: "ETH-USD", name: "Ethereum", market: "Crypto", exchangeId: null, currency: "USD", assetClass: "crypto" }
];

const REFERENCE_INSTRUMENTS = Object.freeze(REFERENCE_ROWS.map((row) => createInstrumentMasterRecord({
  ...row,
  tickSize: null,
  lotSize: null,
  quantityStep: null,
  status: "unknown",
  metadataStatus: "unverified_reference",
  source: LEGACY_REFERENCE_SOURCE
})));

function copyExchange(exchange) {
  return {
    ...exchange,
    regularSession: { ...exchange.regularSession, weekdays: [...exchange.regularSession.weekdays] },
    source: { ...exchange.source },
    notes: Array.isArray(exchange.notes) ? [...exchange.notes] : []
  };
}

export function listExchangeMaster(options = {}) {
  const country = typeof options.country === "string" ? options.country.trim().toUpperCase() : "";
  return EXCHANGE_DEFINITIONS
    .filter((exchange) => !country || exchange.country === country)
    .map(copyExchange);
}

export function getExchangeMasterRecord(value) {
  const id = resolveExchangeId(value);
  return id ? copyExchange(EXCHANGE_BY_ID.get(id)) : null;
}

export function listInstrumentMaster(options = {}) {
  const query = typeof options.query === "string" ? options.query.trim().toLowerCase() : "";
  const market = typeof options.market === "string" ? options.market.trim().toLowerCase() : "";
  const exchangeId = options.exchange ? resolveExchangeId(options.exchange) : null;
  const assetClass = typeof options.assetClass === "string" ? options.assetClass.trim().toLowerCase() : "";
  return REFERENCE_INSTRUMENTS
    .filter((instrument) => {
      const fields = [instrument.symbol, instrument.name, instrument.market, instrument.exchange, instrument.exchangeId ?? "", instrument.assetClass];
      const matchesQuery = !query || fields.some((field) => field.toLowerCase().includes(query));
      const matchesMarket = !market || instrument.market.toLowerCase() === market;
      const matchesExchange = !exchangeId || instrument.exchangeId === exchangeId;
      const matchesClass = !assetClass || instrument.assetClass === assetClass;
      return matchesQuery && matchesMarket && matchesExchange && matchesClass;
    })
    .map((instrument) => ({ ...instrument, source: { ...instrument.source } }));
}

export function getInstrumentMasterRecord(instrumentId) {
  const id = typeof instrumentId === "string" ? instrumentId.trim().toLowerCase() : "";
  const found = REFERENCE_INSTRUMENTS.find((instrument) => instrument.instrumentId.toLowerCase() === id);
  return found ? { ...found, source: { ...found.source } } : null;
}

function parseOffsetTimestamp(value) {
  if (typeof value !== "string" || value.length > 80 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    const error = invalid("timestamp must be an ISO 8601 date-time with an explicit timezone.");
    error.code = "invalid_market_timestamp";
    throw error;
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    const error = invalid("timestamp is not a valid date-time.");
    error.code = "invalid_market_timestamp";
    throw error;
  }
  return milliseconds;
}

function localTimeParts(milliseconds, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(milliseconds));
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const weekday = ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 })[values.weekday];
  return {
    date: values.year + "-" + values.month + "-" + values.day,
    weekday,
    weekdayName: values.weekday,
    hour: Number(values.hour),
    minute: Number(values.minute)
  };
}

function minuteOfDay(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function getRegularSessionContext(exchangeValue, timestamp) {
  const exchangeId = resolveExchangeId(exchangeValue);
  if (!exchangeId) throw invalid("A supported exchange is required.");
  const exchange = EXCHANGE_BY_ID.get(exchangeId);
  if (!exchange.regularSession) {
    return {
      exchangeId,
      status: "session_schedule_not_configured",
      withinRegularSessionWindow: false,
      holidayCalendarStatus: "not_configured",
      tradingDayConfirmed: false
    };
  }

  const instant = parseOffsetTimestamp(timestamp);
  const local = localTimeParts(instant, exchange.timeZone);
  const currentMinute = local.hour * 60 + local.minute;
  const openMinute = minuteOfDay(exchange.regularSession.open);
  const closeMinute = minuteOfDay(exchange.regularSession.close);
  const weekday = exchange.regularSession.weekdays.includes(local.weekday);
  const withinRegularSessionWindow = weekday && currentMinute >= openMinute && currentMinute < closeMinute;
  const reason = !weekday ? "non_trading_weekday" :
    currentMinute < openMinute ? "before_regular_session" :
      currentMinute >= closeMinute ? "at_or_after_regular_session_close" : null;

  return {
    exchangeId,
    exchangeCode: exchange.code,
    exchangeName: exchange.name,
    timestamp: new Date(instant).toISOString(),
    localDate: local.date,
    localTime: String(local.hour).padStart(2, "0") + ":" + String(local.minute).padStart(2, "0"),
    localWeekday: local.weekdayName,
    timeZone: exchange.timeZone,
    session: {
      name: exchange.regularSession.name,
      segment: exchange.regularSession.segment,
      open: exchange.regularSession.open,
      close: exchange.regularSession.close,
      closeBoundary: "exclusive",
      scheduleScope: exchange.regularSession.scheduleScope
    },
    status: withinRegularSessionWindow ? "within_regular_session_window" : reason,
    reason,
    withinRegularSessionWindow,
    tradingDayConfirmed: false,
    holidayCalendarStatus: "not_configured",
    specialSessionCalendarStatus: "not_configured",
    coverage: "weekday_and_regular_hours_only",
    source: { ...exchange.source }
  };
}

export const MARKET_CALENDAR_LIMITATIONS = Object.freeze([
  "This phase models published regular/core session windows in the exchange timezone; it does not confirm that a venue is open on a specific date.",
  "Holiday, early-close, special-session, auction, suspension, and ad-hoc closure calendars are not configured.",
  "The US exchange model evaluates the regular/core session only. NYSE Arca extended and overnight sessions are not enabled here.",
  "A within-session result is only a schedule-window match, never proof of a live market, tradable instrument, quote availability, or order eligibility."
]);
