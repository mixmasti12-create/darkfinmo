export const MARKET_SEGMENT_CALENDAR_SCHEMA_VERSION = 1;

const SEGMENT_ID = "nse-commodity-derivatives";
const YEAR = 2026;
const TIME_ZONE = "Asia/Kolkata";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const ANNUAL_SOURCE = Object.freeze({
  id: "nse-com-71784-2026",
  name: "NSE Circular 67/2025 — Trading holidays for Commodity Derivatives Segment (2026)",
  url: "https://nsearchives.nseindia.com/content/circulars/COM71784.pdf",
  issuedOn: "2025-12-15",
  checkedOn: "2026-11-26"
});

const ELECTION_SOURCE = Object.freeze({
  id: "nse-com-72263-2026",
  name: "NSE Circular 03/2026 — Morning-session holiday on 15 January 2026, Commodity Derivatives",
  url: "https://nsearchives.nseindia.com/content/circulars/COM72263.pdf",
  issuedOn: "2026-01-12",
  checkedOn: "2026-11-26"
});

const HOURS_SOURCE = Object.freeze({
  id: "nse-com-72699-2026",
  name: "NSE Circular 07/2026 — Commodity Derivatives trading hours (9 March–30 October 2026)",
  url: "https://nsearchives.nseindia.com/content/circulars/COM72699.pdf",
  issuedOn: "2026-02-09",
  checkedOn: "2026-11-26"
});

const MARKET_TIMINGS_SOURCE = Object.freeze({
  id: "nse-market-timings-commodity",
  name: "NSE Market Timings — Commodity Derivatives",
  url: "https://betanseapi.nseindia.com/static/market-data/market-timings",
  checkedOn: "2026-11-26"
});

const HOLIDAY_ROWS = [
  ["2026-01-01", "New Year", "open", "closed"],
  ["2026-01-26", "Republic Day", "closed", "closed"],
  ["2026-03-03", "Holi", "closed", "open"],
  ["2026-03-26", "Shri Ram Navami", "closed", "open"],
  ["2026-03-31", "Shri Mahavir Jayanti", "closed", "open"],
  ["2026-04-03", "Good Friday", "closed", "closed"],
  ["2026-04-14", "Dr. Baba Saheb Ambedkar Jayanti", "closed", "open"],
  ["2026-05-01", "Maharashtra Day", "closed", "open"],
  ["2026-05-28", "Bakri Id", "closed", "open"],
  ["2026-06-26", "Muharram", "closed", "open"],
  ["2026-09-14", "Ganesh Chaturthi", "closed", "open"],
  ["2026-10-02", "Mahatma Gandhi Jayanti", "closed", "closed"],
  ["2026-10-20", "Dussehra", "closed", "open"],
  ["2026-11-10", "Diwali-Balipratipada", "closed", "open"],
  ["2026-11-24", "Prakash Gurpurb Sri Guru Nanak Dev", "closed", "open"],
  ["2026-12-25", "Christmas", "closed", "closed"],
  ["2026-02-15", "Mahashivratri", "closed", "closed"],
  ["2026-03-21", "Id-Ul-Fitr (Ramadan Eid)", "closed", "closed"],
  ["2026-08-15", "Independence Day", "closed", "closed"],
  ["2026-11-08", "Diwali Laxmi Pujan", "closed", "closed"]
];

const HOLIDAYS = new Map(HOLIDAY_ROWS.map(([date, name, morning, evening]) => [
  date,
  Object.freeze({ date, name, morning, evening, source: ANNUAL_SOURCE })
]));

const SUPPLEMENTAL_DATES = new Map([
  ["2026-01-15", Object.freeze({
    date: "2026-01-15",
    name: "Maharashtra Municipal Corporation Election",
    morning: "closed",
    evening: "open",
    eveningOpen: "17:00",
    eveningClose: "23:55",
    source: ELECTION_SOURCE,
    note: "NSE Circular COM72263 explicitly specifies the evening session as 17:00–23:55."
  })]
]);

const MUHURAT_SPECIAL_SESSION = Object.freeze({
  date: "2026-11-08",
  name: "Muhurat Trading / Diwali Laxmi Pujan",
  status: "announced_hours_pending",
  open: null,
  close: null,
  source: ANNUAL_SOURCE,
  notes: [
    "The annual Commodity Derivatives holiday circular marks both regular sessions closed on this date.",
    "The circular separately announces Muhurat Trading but says its timings will be notified subsequently.",
    "Cash-equity and other segment Muhurat timings must not be copied into the Commodity Derivatives schedule."
  ]
});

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

function isWeekend(dateValue) {
  const day = new Date(dateValue + "T00:00:00.000Z").getUTCDay();
  return day === 0 || day === 6;
}

function nonAgriEveningClose(dateValue) {
  // Circular COM/72699 makes 23:30 effective 9 Mar through 30 Oct 2026.
  if (dateValue >= "2026-03-09" && dateValue <= "2026-10-30") return "23:30";
  return "23:55";
}

function normalizeCategory(value) {
  if (value === null || value === undefined || value === "") return null;
  const category = String(value).trim().toLowerCase();
  if (category === "internationally_referenceable_non_agri") return category;
  if (category === "internationally_referenceable_agri") return category;
  throw invalid(
    "invalid_commodity_category",
    "commodityCategory must be internationally_referenceable_non_agri or internationally_referenceable_agri."
  );
}

function eveningWindow(dateValue, category, overrideClose = null) {
  const closeByCategory = {
    internationallyReferenceableNonAgri: nonAgriEveningClose(dateValue),
    internationallyReferenceableAgri: "21:00"
  };
  if (overrideClose) {
    return {
      opensAt: "17:00",
      closesAt: overrideClose,
      closeBasis: "explicit_segment_circular",
      closeByCategory,
      categorySpecificOverride: false
    };
  }
  const closesAt = category === "internationally_referenceable_non_agri"
    ? closeByCategory.internationallyReferenceableNonAgri
    : category === "internationally_referenceable_agri"
      ? closeByCategory.internationallyReferenceableAgri
      : null;
  return {
    opensAt: "17:00",
    closesAt,
    closeBasis: closesAt ? "published_category_schedule" : "category_required_to_resolve_evening_close",
    closeByCategory,
    categorySpecificOverride: false
  };
}

function createSession(status, window, source, scheduleBasis) {
  return {
    status,
    opensAt: status === "open" ? window.opensAt : null,
    closesAt: status === "open" ? window.closesAt : null,
    closeByCategory: status === "open" ? window.closeByCategory : null,
    closeBasis: status === "open" ? window.closeBasis : null,
    source,
    scheduleBasis
  };
}

export function listMarketSegmentCalendarCoverage() {
  return [{
    segmentId: SEGMENT_ID,
    exchange: "NSE",
    name: "NSE Commodity Derivatives",
    country: "IN",
    timeZone: TIME_ZONE,
    year: YEAR,
    calendarStatus: "published_official_schedule",
    annualSource: { ...ANNUAL_SOURCE },
    supplementalSources: [{ ...ELECTION_SOURCE }, { ...HOURS_SOURCE }],
    marketTimingsSource: { ...MARKET_TIMINGS_SOURCE },
    holidayCount: HOLIDAY_ROWS.length,
    supplementalDateCount: SUPPLEMENTAL_DATES.size,
    specialSessionCount: 1,
    sessionTypes: [
      { id: "morning", opensAt: "09:00", closesAt: "17:00" },
      {
        id: "evening",
        opensAt: "17:00",
        closeByCategory: {
          internationallyReferenceableNonAgri: "23:30 or 23:55 depending on published US-DST period",
          internationallyReferenceableAgri: "21:00"
        }
      }
    ],
    status: "session_specific_holiday_schedule; not a live market-status feed"
  }];
}

export function getMarketSegmentCalendarContext(segmentValue, dateValue, categoryValue = null) {
  const segmentId = typeof segmentValue === "string" ? segmentValue.trim().toLowerCase() : "";
  if (segmentId !== SEGMENT_ID) {
    throw invalid("unsupported_market_segment", "Only nse-commodity-derivatives has a configured segment calendar.");
  }
  if (!validDate(dateValue)) {
    throw invalid("invalid_market_segment_date", "date must be a valid YYYY-MM-DD calendar date.");
  }
  const commodityCategory = normalizeCategory(categoryValue);
  const year = Number(dateValue.slice(0, 4));
  if (year !== YEAR) {
    return {
      schemaVersion: MARKET_SEGMENT_CALENDAR_SCHEMA_VERSION,
      segmentId,
      exchange: "NSE",
      date: dateValue,
      year,
      timeZone: TIME_ZONE,
      calendarStatus: "year_not_covered",
      commodityCategory,
      sessions: { morning: null, evening: null },
      specialSession: null,
      source: null,
      limitations: [
        "Only the NSE Commodity Derivatives 2026 holiday circular and the cited 2026 amendments are configured.",
        "No other exchange or market segment calendar is borrowed to fill an uncovered year."
      ]
    };
  }

  const supplemental = SUPPLEMENTAL_DATES.get(dateValue) ?? null;
  const holiday = HOLIDAYS.get(dateValue) ?? null;
  const weekend = isWeekend(dateValue);
  let morningStatus = holiday?.morning ?? (weekend ? "closed" : "open");
  let eveningStatus = holiday?.evening ?? (weekend ? "closed" : "open");
  let morningSource = holiday?.source ?? null;
  let eveningSource = holiday?.source ?? null;
  let morningBasis = holiday ? "annual_holiday_schedule" : weekend ? "weekly_weekend_closure" : "weekday_not_listed_as_annual_holiday";
  let eveningBasis = morningBasis;
  let explicitEveningClose = null;
  if (supplemental) {
    morningStatus = supplemental.morning;
    eveningStatus = supplemental.evening;
    morningSource = supplemental.source;
    eveningSource = supplemental.source;
    morningBasis = "supplemental_session_specific_exchange_circular";
    eveningBasis = "supplemental_session_specific_exchange_circular";
    explicitEveningClose = supplemental.eveningClose;
  }

  const morning = createSession(
    morningStatus,
    { opensAt: "09:00", closesAt: "17:00" },
    morningSource ? { ...morningSource } : null,
    morningBasis
  );
  const evening = createSession(
    eveningStatus,
    eveningWindow(dateValue, commodityCategory, explicitEveningClose),
    eveningSource ? { ...eveningSource } : commodityCategory
      ? { ...MARKET_TIMINGS_SOURCE }
      : { ...HOURS_SOURCE },
    eveningBasis
  );

  const specialSession = dateValue === MUHURAT_SPECIAL_SESSION.date
    ? { ...MUHURAT_SPECIAL_SESSION, source: { ...MUHURAT_SPECIAL_SESSION.source }, notes: [...MUHURAT_SPECIAL_SESSION.notes] }
    : null;
  if (evening.status === "open") {
    evening.closeRuleSources = explicitEveningClose
      ? [{ ...ELECTION_SOURCE }]
      : [
          ...(dateValue >= "2026-03-09" && dateValue <= "2026-10-30" ? [{ ...HOURS_SOURCE }] : []),
          { ...MARKET_TIMINGS_SOURCE }
        ];
  } else {
    evening.closeRuleSources = [];
  }

  return {
    schemaVersion: MARKET_SEGMENT_CALENDAR_SCHEMA_VERSION,
    segmentId,
    exchange: "NSE",
    segmentName: "Commodity Derivatives",
    date: dateValue,
    year,
    timeZone: TIME_ZONE,
    calendarStatus: "published_official_schedule",
    weekday: new Date(dateValue + "T00:00:00.000Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" }),
    weekend,
    holiday: holiday ? { name: holiday.name, source: { ...holiday.source } } : null,
    supplementalNotice: supplemental ? {
      name: supplemental.name,
      note: supplemental.note,
      source: { ...supplemental.source }
    } : null,
    commodityCategory,
    sessions: { morning, evening },
    specialSession,
    sources: {
      annualHolidayCalendar: { ...ANNUAL_SOURCE },
      tradingHours: { ...HOURS_SOURCE },
      marketTimings: { ...MARKET_TIMINGS_SOURCE },
      supplementalNotice: supplemental ? { ...ELECTION_SOURCE } : null
    },
    liveMarketConnected: false,
    tradingDayConfirmed: false,
    interpretation: "published_session_schedule_only_not_live_market_confirmation",
    limitations: [
      "The annual 2026 holiday circular specifies morning/evening session status but does not identify a specific commodity contract category for every open evening.",
      "The evening close differs by commodity category. When commodityCategory is omitted, the category-specific evening closes are returned but closesAt remains null.",
      "Non-agri timing is 23:30 for the 9 March–30 October 2026 period in Circular COM/72699 and 23:55 outside that period per NSE's published commodity market-timings table.",
      "Internationally referenceable agri commodities have a 21:00 market close according to NSE market timings.",
      "The 8 November 2026 Muhurat session is announced, but this Commodity Derivatives annual circular says its hours will be notified subsequently. No cash-equity or F&O special hours are inferred.",
      "No ad-hoc exchange closures, trading halts, instrument eligibility, live quotes, market connectivity or order acceptance are represented."
    ]
  };
}
