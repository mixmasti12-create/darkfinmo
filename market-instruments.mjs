export const INSTRUMENT_MASTER_SCHEMA_VERSION = 1;
export const EXCHANGE_MASTER_SCHEMA_VERSION = 1;

const ASSET_CLASSES = new Set(["equity", "etf", "index", "crypto", "fx", "future", "option"]);
const METADATA_STATUSES = new Set([
  "unverified_reference",
  "user_supplied_unverified",
  "provider_verified",
  "exchange_verified"
]);
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 ._:&-]{0,39}$/;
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
    extendedSessionSchedule: {
      id: "nyse-arca-extended-hours-2026-12-06",
      effectiveFrom: "2026-12-06",
      status: "published_schedule_reference_only",
      schedule: "23_hours_per_day_5_days_per_week",
      timeZone: "America/New_York",
      weeklyWindow: {
        opens: { weekday: 0, time: "21:00" },
        closes: { weekday: 5, time: "20:00" },
        resumeAfterWeekend: { weekday: 0, time: "21:00" },
        description: "Trading begins Sunday at 21:00 ET, continues through Friday at 20:00 ET, and resumes Sunday at 21:00 ET."
      },
      sessions: [
        {
          id: "overnight",
          name: "Overnight Trading Session",
          opensAt: "21:00",
          closesAt: "04:00",
          startWeekdays: [0, 1, 2, 3, 4],
          endsNextCalendarDay: true,
          tradeDateRule: "Executions from 21:00 until before midnight ET carry the following calendar day's trade date; executions from 00:00 to 04:00 ET carry the same calendar day's trade date."
        },
        {
          id: "early",
          name: "Early Trading Session",
          opensAt: "04:00",
          closesAt: "09:30",
          weekdays: [1, 2, 3, 4, 5]
        },
        {
          id: "core",
          name: "Core Trading Session",
          opensAt: "09:30",
          closesAt: "16:00",
          weekdays: [1, 2, 3, 4, 5]
        },
        {
          id: "late",
          name: "Late Trading Session",
          opensAt: "16:00",
          closesAt: "20:00",
          weekdays: [1, 2, 3, 4, 5]
        }
      ],
      dailyPause: {
        opensAt: "20:00",
        resumesAt: "21:00",
        weekdays: [1, 2, 3, 4],
        description: "One-hour trading pause Monday through Thursday."
      },
      weekdayHolidayRule: "When the Exchange is closed for a Monday-Friday holiday, the Late Trading Session concludes the evening before the holiday; the next Overnight Trading Session begins at 21:00 ET on the holiday evening.",
      orderControls: {
        sessionDesignationRequired: true,
        ordersWithoutSessionDesignation: "rejected",
        restrictedDuringOvernightAndEarly: [
          "Market Orders",
          "Pegged Orders",
          "Market-on-Open Orders",
          "Directed Orders"
        ],
        restrictionNote: "The source memo describes these as examples and references additional rule-based restrictions; this list is not a complete order-eligibility engine."
      },
      riskDisclosure: [
        "Extended sessions may have lower liquidity, higher volatility, changing prices, greater news sensitivity and wider spreads.",
        "Exchange-member disclosures are required before accepting customer orders for extended-hours execution."
      ],
      source: {
        id: "nyse-arca-rm-26-08",
        name: "NYSE Arca Regulatory Memo RM-26-08 — Extended Hours Trading for Equities",
        url: "https://www.nyse.com/publicdocs/nyse/markets/nyse-arca/rule-interpretations/2026/Extended_Hours_Trading_%28Arca_Equities%29_%2811.10.2026%29.pdf",
        issuedOn: "2026-11-10",
        checkedOn: "2026-11-26"
      },
      limitations: [
        "This is a published schedule reference, not a live market-status feed or confirmation that any security is accepting orders.",
        "The regular-session evaluator remains core-session-only; it does not evaluate Overnight, Early or Late windows or assign overnight trade dates.",
        "Holiday transitions, order-session designations, order-type eligibility, halts, price protections and corporate-action restrictions are not implemented as executable decisions.",
        "Do not use this reference alone to create, route or validate orders."
      ]
    },
    notes: [
      "The regular-session evaluator intentionally remains core-session-only.",
      "A separately sourced extended-session schedule reference is exposed for the published 2026-12-06 NYSE Arca 23/5 schedule; no extended-session status or order-eligibility decision is made."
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

const CALENDAR_SOURCES = Object.freeze({
  nse2026: {
    id: "nse-cmtr-71775-2026",
    name: "NSE Capital Market Segment Circular 172/2025",
    url: "https://nsearchives.nseindia.com/content/circulars/CMTR71775.pdf",
    checkedOn: "2026-11-26",
    year: 2026,
    exchangeIds: ["nse-equity"],
    holidays: [
      ["2026-01-15", "Municipal Corporation Election in Maharashtra (additional circular 07/2026)", { id: "nse-cmtr-72260-2026", name: "NSE Circular 07/2026", url: "https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf" }],
      ["2026-01-26", "Republic Day"],
      ["2026-03-03", "Holi"],
      ["2026-03-26", "Shri Ram Navami"],
      ["2026-03-31", "Shri Mahavir Jayanti"],
      ["2026-04-03", "Good Friday"],
      ["2026-04-14", "Dr. Baba Saheb Ambedkar Jayanti"],
      ["2026-05-01", "Maharashtra Day"],
      ["2026-05-28", "Bakri Id"],
      ["2026-06-26", "Muharram"],
      ["2026-09-14", "Ganesh Chaturthi"],
      ["2026-10-02", "Mahatma Gandhi Jayanti"],
      ["2026-10-20", "Dussehra"],
      ["2026-11-10", "Diwali-Balipratipada"],
      ["2026-11-24", "Prakash Gurpurb Sri Guru Nanak Dev"],
      ["2026-12-25", "Christmas"]
    ],
    earlyCloses: [],
    specialSessions: [
      {
        date: "2026-11-08",
        name: "Muhurat Trading / Diwali Laxmi Pujan",
        open: "14:20",
        close: "15:30",
        status: "published_special_session_schedule",
        segment: "capital_market_equity_cash_non_cas_continuous_trading",
        closeAuction: {
          continuousTradingEnd: "15:15",
          orderEntryStart: "15:20",
          orderEntryEnd: "15:30",
          matchingEnd: "15:35",
          postCloseEnd: "16:00",
          appliesTo: "closing_auction_session_securities"
        },
        source: {
          id: "nse-cmtr-76941-2026",
          name: "NSE Circular 149/2026 — Muhurat Trading session on account of Diwali",
          url: "https://nsearchives.nseindia.com/content/circulars/CMTR76941.pdf",
          issuedOn: "2026-10-19"
        },
        notes: [
          "The 14:20–15:30 window is continuous trading for non-CAS securities.",
          "CAS securities stop continuous trading at 15:15 and follow the separately published closing-auction sequence."
        ]
      }
    ],
    notes: [
      "The circular separately lists weekend holidays; these do not change the weekday regular-session rule.",
      "NSE Circular CMTR/76941 dated 2026-10-19 later published the 2026-11-08 cash-equity special-session timetable; the separate CAS close and auction window are retained as metadata."
    ]
  },
  bse2026: {
    id: "bse-notice-20251212-8-2026",
    name: "BSE Trading Holidays 2026 — Equity and Equity Derivatives",
    url: "https://ebs.publicnow.com/view/D4BE5C5CC7A53646FD58A2FB3A2C7ABA58C8CFC9",
    checkedOn: "2026-11-26",
    year: 2026,
    exchangeIds: ["bse-equity"],
    holidays: [
      ["2026-01-15", "Municipal Corporation Elections in Maharashtra (Notice 20260112-8)", { id: "bse-notice-20260112-8", name: "BSE Notice 20260112-8", url: "https://bigul.co/pdf/20260112-8%201.pdf" }],
      ["2026-01-26", "Republic Day"],
      ["2026-03-03", "Holi"],
      ["2026-03-26", "Shri Ram Navami"],
      ["2026-03-31", "Shri Mahavir Jayanti"],
      ["2026-04-03", "Good Friday"],
      ["2026-04-14", "Dr. Baba Saheb Ambedkar Jayanti"],
      ["2026-05-01", "Maharashtra Day"],
      ["2026-05-28", "Bakri Id"],
      ["2026-06-26", "Muharram"],
      ["2026-09-14", "Ganesh Chaturthi"],
      ["2026-10-02", "Mahatma Gandhi Jayanti"],
      ["2026-10-20", "Dussehra"],
      ["2026-11-10", "Diwali Balipratipada"],
      ["2026-11-24", "Prakash Gurpurb Sri Guru Nanak Dev"],
      ["2026-12-25", "Christmas"]
    ],
    earlyCloses: [],
    specialSessions: [
      {
        date: "2026-11-08",
        name: "Muhurat Trading / Diwali Laxmi Pujan",
        open: "14:20",
        close: "15:30",
        status: "published_special_session_schedule",
        segment: "equity_cash_continuous_trading_non_cas",
        closeAuction: {
          continuousTradingEnd: "15:15",
          closingAuctionOrderEntryStart: "15:20",
          closingAuctionOrderEntryEnd: "15:30",
          appliesTo: "closing_auction_session_securities"
        },
        source: {
          id: "bse-notice-20261019-9",
          name: "BSE Notice 20261019-9 — Muhurat Trading Session for Equity Segment",
          url: "https://www.bseindia.com/downloads/UploadDocs/Notices/20261019-9/20261019-9.pdf",
          issuedOn: "2026-10-19"
        },
        notes: [
          "The 14:20–15:30 window is continuous trading for non-CAS securities.",
          "CAS securities stop continuous trading at 15:15 and follow the separately published closing-auction sequence."
        ]
      }
    ],
    supplementalSources: [
      { id: "bse-notice-20260112-8", name: "BSE Notice 20260112-8 — Municipal Corporation Elections in Maharashtra", url: "https://bigul.co/pdf/20260112-8%201.pdf", issuedOn: "2026-01-12" }
    ],
    notes: [
      "BSE Notice 20251212-8 lists the annual schedule; Notice 20260112-8 adds January 15, 2026 as an equity-segment trading holiday.",
      "BSE Notice 20261019-9 later published the 2026-11-08 equity special-session timetable; 14:20–15:30 continuous trading applies to non-CAS securities, with a separate CAS sequence.",
      "This calendar is for BSE equity and equity derivatives only; it must not be reused for commodity, currency, debt or mutual-fund segments."
    ]
  },
  nasdaq2026: {
    id: "nasdaq-us-holidays-2026",
    name: "Nasdaq U.S. Market Holiday Schedule 2026",
    url: "https://www.nasdaq.com/market-activity/stock-market-holiday-schedule",
    checkedOn: "2026-11-26",
    year: 2026,
    exchangeIds: ["nasdaq-equity"],
    holidays: [
      ["2026-01-01", "New Year's Day"],
      ["2026-01-19", "Martin Luther King Jr. Day"],
      ["2026-02-16", "Presidents Day"],
      ["2026-04-03", "Good Friday"],
      ["2026-05-25", "Memorial Day"],
      ["2026-06-19", "Juneteenth"],
      ["2026-07-03", "Independence Day (Observed)"],
      ["2026-09-07", "Labor Day"],
      ["2026-11-26", "Thanksgiving Day"],
      ["2026-12-25", "Christmas Day"]
    ],
    earlyCloses: [
      ["2026-11-27", "Day after Thanksgiving", "13:00"],
      ["2026-12-24", "Christmas Eve", "13:00"]
    ],
    specialSessions: [],
    notes: ["Regular Nasdaq Stock Market session only; extended-hours trading is not modelled."]
  },
  nyse2026: {
    id: "nyse-us-holidays-2026",
    name: "NYSE Holidays & Trading Hours 2026",
    url: "https://www.nyse.com/trade/hours-calendars",
    checkedOn: "2026-11-26",
    year: 2026,
    exchangeIds: ["nyse-equity", "nyse-arca-equities"],
    holidays: [
      ["2026-01-01", "New Year's Day"],
      ["2026-01-19", "Martin Luther King Jr. Day"],
      ["2026-02-16", "Washington's Birthday"],
      ["2026-04-03", "Good Friday"],
      ["2026-05-25", "Memorial Day"],
      ["2026-06-19", "Juneteenth National Independence Day"],
      ["2026-07-03", "Independence Day (Observed)"],
      ["2026-09-07", "Labor Day"],
      ["2026-11-26", "Thanksgiving Day"],
      ["2026-12-25", "Christmas Day"]
    ],
    earlyCloses: [
      ["2026-11-27", "Day after Thanksgiving", "13:00"],
      ["2026-12-24", "Christmas Eve", "13:00"]
    ],
    specialSessions: [],
    notes: ["NYSE Arca is modelled as core-session-only; its separate late session is not modelled."]
  },
  nasdaq2027: {
    id: "nasdaq-us-holidays-2027",
    name: "Nasdaq Trading Calendar 2027",
    url: "https://www.nasdaq.com/docs/2027-trading-calendar",
    checkedOn: "2026-12-02",
    year: 2027,
    exchangeIds: ["nasdaq-equity"],
    holidays: [
      ["2027-01-01", "New Year's Day"],
      ["2027-01-18", "Martin Luther King Jr. Day"],
      ["2027-02-15", "Presidents Day"],
      ["2027-03-26", "Good Friday"],
      ["2027-05-31", "Memorial Day"],
      ["2027-06-18", "Juneteenth National Independence Day (Observed)"],
      ["2027-07-05", "Independence Day (Observed)"],
      ["2027-09-06", "Labor Day"],
      ["2027-11-25", "Thanksgiving Day"],
      ["2027-12-24", "Christmas Day (Observed)"]
    ],
    earlyCloses: [
      ["2027-11-26", "Day after Thanksgiving", "13:00"]
    ],
    specialSessions: [],
    notes: [
      "Official Nasdaq 2027 Trading Calendar; regular Nasdaq Stock Market session only.",
      "Only exchange closure and 13:00 ET early-close dates are modelled; options and index event markers are excluded.",
      "Extended-hours trading is not modelled."
    ]
  },
  nyse2027: {
    id: "nyse-us-holidays-2027",
    name: "NYSE Holidays & Trading Hours 2027",
    url: "https://www.nyse.com/trade/hours-calendars",
    checkedOn: "2026-11-26",
    year: 2027,
    exchangeIds: ["nyse-equity", "nyse-arca-equities"],
    holidays: [
      ["2027-01-01", "New Year's Day"],
      ["2027-01-18", "Martin Luther King Jr. Day"],
      ["2027-02-15", "Washington's Birthday"],
      ["2027-03-26", "Good Friday"],
      ["2027-05-31", "Memorial Day"],
      ["2027-06-18", "Juneteenth National Independence Day (Observed)"],
      ["2027-07-05", "Independence Day (Observed)"],
      ["2027-09-06", "Labor Day"],
      ["2027-11-25", "Thanksgiving Day"],
      ["2027-12-24", "Christmas Day (Observed)"]
    ],
    earlyCloses: [
      ["2027-11-26", "Day after Thanksgiving", "13:00"]
    ],
    specialSessions: [],
    notes: [
      "NYSE Arca remains core-session-only in the regular-session evaluator; the separate 23/5 schedule is reference metadata only.",
      "The 2028 July 3 and November 24 early-close entries describe the core-session close; late-session closure is not evaluated."
    ]
  },
  nyse2028: {
    id: "nyse-us-holidays-2028",
    name: "NYSE Holidays & Trading Hours 2028",
    url: "https://www.nyse.com/trade/hours-calendars",
    checkedOn: "2026-11-26",
    year: 2028,
    exchangeIds: ["nyse-equity", "nyse-arca-equities"],
    holidays: [
      ["2028-01-17", "Martin Luther King Jr. Day"],
      ["2028-02-21", "Washington's Birthday"],
      ["2028-04-14", "Good Friday"],
      ["2028-05-29", "Memorial Day"],
      ["2028-06-19", "Juneteenth National Independence Day"],
      ["2028-07-04", "Independence Day"],
      ["2028-09-04", "Labor Day"],
      ["2028-11-23", "Thanksgiving Day"],
      ["2028-12-25", "Christmas Day"]
    ],
    earlyCloses: [
      ["2028-07-03", "Independence Day Eve", "13:00"],
      ["2028-11-24", "Day after Thanksgiving", "13:00"]
    ],
    specialSessions: [],
    notes: [
      "The official schedule states that January 1, 2028 falls on Saturday and no New Year's Day holiday is observed.",
      "NYSE Arca remains core-session-only in the regular-session evaluator; its separate 23/5 schedule is reference metadata only.",
      "The July 3 and November 24 entries apply the published 13:00 ET core-session close. NYSE Arca late-session closure at 17:00 ET is not evaluated."
    ]
  }
});

const EXCHANGE_CALENDAR_RECORDS = Object.freeze(
  Object.values(CALENDAR_SOURCES).flatMap((calendar) =>
    calendar.exchangeIds.map((exchangeId) => Object.freeze({
      ...calendar,
      exchangeId,
      holidays: calendar.holidays.map(([date, name, source = null]) => Object.freeze({ date, name, source })),
      earlyCloses: calendar.earlyCloses.map(([date, name, close]) => Object.freeze({ date, name, close })),
      specialSessions: calendar.specialSessions.map((session) => Object.freeze({ ...session }))
    }))
  )
);
const EXCHANGE_CALENDAR_BY_KEY = new Map(
  EXCHANGE_CALENDAR_RECORDS.map((calendar) => [calendar.exchangeId + ":" + calendar.year, calendar])
);


function validCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function listExchangeCalendarCoverage(options = {}) {
  const exchangeFilter = options.exchange ? resolveExchangeId(options.exchange) : null;
  return EXCHANGE_CALENDAR_RECORDS
    .filter((calendar) => !exchangeFilter || calendar.exchangeId === exchangeFilter)
    .map((calendar) => ({
      exchangeId: calendar.exchangeId,
      year: calendar.year,
      calendarId: calendar.id,
      name: calendar.name,
      source: { id: calendar.id, name: calendar.name, url: calendar.url, checkedOn: calendar.checkedOn },
      holidayCount: calendar.holidays.length,
      earlyCloseCount: calendar.earlyCloses.length,
      specialSessionCount: calendar.specialSessions.length,
      coverageStatus: "published_official_schedule",
      notes: [...calendar.notes]
    }));
}

export function getExchangeCalendarContext(exchangeValue, dateValue) {
  const exchangeId = resolveExchangeId(exchangeValue);
  if (!exchangeId) throw invalid("A supported exchange is required.");
  if (!validCalendarDate(dateValue)) {
    const error = invalid("date must be a valid YYYY-MM-DD calendar date.");
    error.code = "invalid_market_calendar_date";
    throw error;
  }
  const year = Number(dateValue.slice(0, 4));
  const calendar = EXCHANGE_CALENDAR_BY_KEY.get(exchangeId + ":" + year);
  if (!calendar) {
    const hasAnyCalendar = EXCHANGE_CALENDAR_RECORDS.some((item) => item.exchangeId === exchangeId);
    return {
      exchangeId,
      date: dateValue,
      year,
      holidayCalendarStatus: hasAnyCalendar ? "year_not_covered" : "not_configured",
      scheduledTradingDay: null,
      scheduledSpecialSession: false,
      holiday: null,
      earlyClose: null,
      specialSession: null,
      source: null,
      coverage: "no_official_calendar_for_requested_venue_and_year"
    };
  }
  const holiday = calendar.holidays.find((item) => item.date === dateValue) ?? null;
  const earlyClose = calendar.earlyCloses.find((item) => item.date === dateValue) ?? null;
  const specialSession = calendar.specialSessions.find((item) => item.date === dateValue) ?? null;
  const weekday = new Date(dateValue + "T00:00:00.000Z").getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  return {
    exchangeId,
    date: dateValue,
    year,
    holidayCalendarStatus: "published_official_schedule",
    scheduledTradingDay: !weekend && !holiday,
    scheduledSpecialSession: specialSession !== null,
    weekend,
    holiday,
    earlyClose,
    specialSession,
    specialSessionCalendarStatus: specialSession
      ? specialSession.status
      : "exceptional_sessions_not_comprehensively_configured",
    source: { id: calendar.id, name: calendar.name, url: calendar.url, checkedOn: calendar.checkedOn },
    supplementalSources: calendar.supplementalSources ? [...calendar.supplementalSources] : [],
    coverage: "published_holiday_and_early_close_schedule_only",
    notes: [...calendar.notes]
  };
}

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

function copyExtendedSessionSchedule(schedule) {
  if (!schedule) return undefined;
  return {
    ...schedule,
    weeklyWindow: {
      ...schedule.weeklyWindow,
      opens: { ...schedule.weeklyWindow.opens },
      closes: { ...schedule.weeklyWindow.closes },
      resumeAfterWeekend: { ...schedule.weeklyWindow.resumeAfterWeekend }
    },
    sessions: schedule.sessions.map((session) => ({
      ...session,
      ...(session.startWeekdays ? { startWeekdays: [...session.startWeekdays] } : {}),
      ...(session.weekdays ? { weekdays: [...session.weekdays] } : {})
    })),
    dailyPause: { ...schedule.dailyPause, weekdays: [...schedule.dailyPause.weekdays] },
    orderControls: {
      ...schedule.orderControls,
      restrictedDuringOvernightAndEarly: [...schedule.orderControls.restrictedDuringOvernightAndEarly]
    },
    riskDisclosure: [...schedule.riskDisclosure],
    source: { ...schedule.source },
    limitations: [...schedule.limitations]
  };
}

function copyExchange(exchange) {
  return {
    ...exchange,
    regularSession: { ...exchange.regularSession, weekdays: [...exchange.regularSession.weekdays] },
    ...(exchange.extendedSessionSchedule
      ? { extendedSessionSchedule: copyExtendedSessionSchedule(exchange.extendedSessionSchedule) }
      : {}),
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
      withinSpecialSessionWindow: false,
      withinScheduledSessionWindow: false,
      holidayCalendarStatus: "not_configured",
      tradingDayConfirmed: false
    };
  }

  const instant = parseOffsetTimestamp(timestamp);
  const local = localTimeParts(instant, exchange.timeZone);
  const calendar = getExchangeCalendarContext(exchangeId, local.date);
  const currentMinute = local.hour * 60 + local.minute;
  const regularOpenMinute = minuteOfDay(exchange.regularSession.open);
  const regularCloseClock = calendar.earlyClose?.close ?? exchange.regularSession.close;
  const regularCloseMinute = minuteOfDay(regularCloseClock);
  const weekday = exchange.regularSession.weekdays.includes(local.weekday);
  const publishedHoliday = calendar.holiday !== null;
  const specialSession = calendar.specialSession;
  const specialSessionPending = specialSession !== null && (!specialSession.open || !specialSession.close);
  const hasTimedSpecialSession = specialSession !== null && !specialSessionPending;
  const specialOpenMinute = hasTimedSpecialSession ? minuteOfDay(specialSession.open) : null;
  const specialCloseMinute = hasTimedSpecialSession ? minuteOfDay(specialSession.close) : null;

  const withinSpecialSessionWindow = hasTimedSpecialSession &&
    currentMinute >= specialOpenMinute && currentMinute < specialCloseMinute;
  const withinRegularSessionWindow = !hasTimedSpecialSession && weekday && !publishedHoliday && !specialSessionPending &&
    currentMinute >= regularOpenMinute && currentMinute < regularCloseMinute;
  const withinScheduledSessionWindow = withinRegularSessionWindow || withinSpecialSessionWindow;

  let reason = null;
  if (specialSessionPending) reason = "special_session_hours_unavailable";
  else if (publishedHoliday && !hasTimedSpecialSession) reason = "official_exchange_holiday";
  else if (hasTimedSpecialSession && currentMinute < specialOpenMinute) reason = "before_special_session";
  else if (hasTimedSpecialSession && currentMinute >= specialCloseMinute) reason = "at_or_after_special_session_close";
  else if (withinSpecialSessionWindow) reason = null;
  else if (!weekday) reason = "non_trading_weekday";
  else if (currentMinute < regularOpenMinute) reason = "before_regular_session";
  else if (currentMinute >= regularCloseMinute && calendar.earlyClose) reason = "at_or_after_early_close";
  else if (currentMinute >= regularCloseMinute) reason = "at_or_after_regular_session_close";

  let status = reason;
  if (specialSessionPending) status = "special_session_schedule_unavailable";
  else if (publishedHoliday && !hasTimedSpecialSession) status = "official_exchange_holiday";
  else if (withinSpecialSessionWindow) status = "within_special_session_window";
  else if (withinRegularSessionWindow) status = "within_regular_session_window";

  const activeSession = hasTimedSpecialSession
    ? {
        name: specialSession.name,
        segment: specialSession.segment ?? exchange.regularSession.segment,
        type: "special",
        open: specialSession.open,
        close: specialSession.close,
        closeBoundary: "exclusive",
        scheduleScope: specialSession.segment ?? "published_special_session_segment_only"
      }
    : {
        name: exchange.regularSession.name,
        segment: exchange.regularSession.segment,
        type: "regular",
        open: exchange.regularSession.open,
        close: regularCloseClock,
        nominalClose: exchange.regularSession.close,
        closeBoundary: "exclusive",
        scheduleScope: exchange.regularSession.scheduleScope,
        earlyClose: Boolean(calendar.earlyClose)
      };

  return {
    exchangeId,
    exchangeCode: exchange.code,
    exchangeName: exchange.name,
    timestamp: new Date(instant).toISOString(),
    localDate: local.date,
    localTime: String(local.hour).padStart(2, "0") + ":" + String(local.minute).padStart(2, "0"),
    localWeekday: local.weekdayName,
    timeZone: exchange.timeZone,
    session: activeSession,
    status,
    reason,
    withinRegularSessionWindow,
    withinSpecialSessionWindow,
    withinScheduledSessionWindow,
    scheduledTradingDay: calendar.scheduledTradingDay,
    scheduledSpecialSession: calendar.scheduledSpecialSession,
    tradingDayConfirmed: false,
    holidayCalendarStatus: calendar.holidayCalendarStatus,
    specialSessionCalendarStatus: calendar.specialSessionCalendarStatus ?? "not_configured",
    holiday: calendar.holiday,
    earlyClose: calendar.earlyClose,
    specialSession: calendar.specialSession,
    calendarSource: calendar.source,
    supplementalSources: calendar.supplementalSources ? [...calendar.supplementalSources] : [],
    calendarCoverage: calendar.coverage,
    coverage: calendar.holidayCalendarStatus === "published_official_schedule"
      ? "published_holiday_schedule_plus_regular_and_explicit_special_session_windows; ad_hoc_closures_not_included"
      : "weekday_and_regular_hours_only",
    source: { ...exchange.source }
  };
}

export const MARKET_CALENDAR_LIMITATIONS = Object.freeze([
  "This phase models published regular/core session windows in the exchange timezone; it does not confirm that a venue is open on a specific date.",
  "Holiday schedules are available only for venue/year combinations published in the exchange calendar registry; early closes are applied only where explicitly sourced.",
  "BSE holiday calendars and future NSE calendars remain uncovered where an official year-specific schedule was not verified.",
  "Special-session windows are evaluated only when an explicit segment-specific exchange notice supplies start/end times; their hours remain separate from regular weekday sessions.",
  "Ad-hoc closures, halts, auctions, suspensions and intraday interruptions are not represented by the annual calendar data.",
  "The US exchange model evaluates the regular/core session only. NYSE Arca extended and overnight sessions are not enabled here.",
  "A within-session result is only a schedule-window match, never proof of a live market, tradable instrument, quote availability, or order eligibility."
]);
