import assert from "node:assert/strict";
import test from "node:test";
import {
  createInstrumentMasterRecord,
  getExchangeMasterRecord,
  getExchangeCalendarContext,
  getInstrumentMasterRecord,
  getRegularSessionContext,
  listExchangeCalendarCoverage,
  listExchangeMaster,
  listInstrumentMaster,
  MARKET_CALENDAR_LIMITATIONS
} from "./market-instruments.mjs";

test("exchange master exposes sourced India and US regular-session metadata", () => {
  const exchanges = listExchangeMaster();
  assert.ok(exchanges.length >= 5);
  assert.equal(getExchangeMasterRecord("NSE").timeZone, "Asia/Kolkata");
  assert.equal(getExchangeMasterRecord("BSE").regularSession.open, "09:15");
  assert.equal(getExchangeMasterRecord("NASDAQ").regularSession.close, "16:00");
  assert.equal(getExchangeMasterRecord("NYSE_ARCA").timeZone, "America/New_York");
  assert.ok(exchanges.every((exchange) => exchange.source.url.startsWith("https://")));
  assert.deepEqual(listExchangeMaster({ country: "IN" }).map((exchange) => exchange.code), ["NSE", "BSE"]);
});

test("reference instruments have stable venue-aware identifiers but stay unverified", () => {
  const items = listInstrumentMaster();
  assert.equal(items.length, 9);
  const nifty = items.find((item) => item.symbol === "NIFTY 50");
  assert.equal(nifty.instrumentId, "nse-equity:index:nifty-50");
  assert.equal(nifty.exchangeId, "nse-equity");
  assert.equal(nifty.metadataStatus, "unverified_reference");
  assert.equal(nifty.source.verified, false);
  assert.equal(nifty.tickSize, null);
  assert.equal(nifty.lotSize, null);
  assert.equal(nifty.quantityStep, null);
  assert.equal(getInstrumentMasterRecord(nifty.instrumentId).symbol, "NIFTY 50");
  assert.equal(items.find((item) => item.symbol === "BTC-USD").exchangeId, null);
});

test("instrument master supports stable text, market, exchange and asset-class filters", () => {
  assert.equal(listInstrumentMaster({ query: "nifty" }).length, 1);
  assert.equal(listInstrumentMaster({ market: "India" }).length, 4);
  assert.ok(listInstrumentMaster({ exchange: "NASDAQ" }).every((item) => item.exchangeId === "nasdaq-equity"));
  assert.equal(listInstrumentMaster({ assetClass: "crypto" }).length, 2);
  assert.equal(listInstrumentMaster({ exchange: "NYSE ARCA" })[0].symbol, "SPY");
});

test("instrument identifiers and source verification are validated", () => {
  const good = createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", market: "India", exchangeId: "NSE",
    assetClass: "equity", currency: "INR", tickSize: null, lotSize: null, quantityStep: null,
    metadataStatus: "user_supplied_unverified",
    source: { id: "user-import", name: "User supplied", verified: false }
  });
  assert.equal(good.instrumentId, "nse-equity:equity:abc");
  assert.equal(good.metadataStatus, "user_supplied_unverified");
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "../BAD", name: "Bad", exchangeId: "NSE", assetClass: "equity",
    source: { id: "user-import", name: "User supplied", verified: false }
  }), /symbol/i);
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", exchangeId: "UNKNOWN", assetClass: "equity",
    source: { id: "user-import", name: "User supplied", verified: false }
  }), /exchangeId/i);
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", exchangeId: "NSE", assetClass: "equity",
    metadataStatus: "exchange_verified",
    source: { id: "bad-source", name: "Not verified", verified: false }
  }), /verified/i);
  assert.throws(() => createInstrumentMasterRecord({
    symbol: "ABC", name: "Example Security", exchangeId: "NSE", assetClass: "equity",
    source: { id: "bad-source", name: "Insecure URL", url: "http://invalid.example", verified: false }
  }), /HTTPS/i);
});

test("NSE regular session uses exchange-local time and excludes its closing boundary", () => {
  const open = getRegularSessionContext("NSE", "2026-11-25T03:45:00Z");
  assert.equal(open.localTime, "09:15");
  assert.equal(open.withinRegularSessionWindow, true);
  assert.equal(open.status, "within_regular_session_window");
  assert.equal(open.tradingDayConfirmed, false);
  assert.equal(open.holidayCalendarStatus, "published_official_schedule");
  assert.equal(open.scheduledTradingDay, true);
  assert.equal(open.calendarSource.id, "nse-cmtr-71775-2026");
  const close = getRegularSessionContext("NSE", "2026-11-25T10:00:00Z");
  assert.equal(close.localTime, "15:30");
  assert.equal(close.withinRegularSessionWindow, false);
  assert.equal(close.reason, "at_or_after_regular_session_close");
});

test("US market session uses IANA daylight-saving rules rather than a fixed UTC offset", () => {
  const winter = getRegularSessionContext("NASDAQ", "2026-01-05T14:30:00Z");
  assert.equal(winter.localTime, "09:30");
  assert.equal(winter.withinRegularSessionWindow, true);
  const summer = getRegularSessionContext("NASDAQ", "2026-07-06T13:30:00Z");
  assert.equal(summer.localTime, "09:30");
  assert.equal(summer.withinRegularSessionWindow, true);
  assert.equal(getRegularSessionContext("NYSE_ARCA", "2026-07-06T20:00:00Z").withinRegularSessionWindow, false);
});

test("session evaluator identifies weekends but never claims a holiday-aware market-open result", () => {
  const saturday = getRegularSessionContext("NSE", "2026-11-28T04:00:00Z");
  assert.equal(saturday.status, "non_trading_weekday");
  assert.equal(saturday.withinRegularSessionWindow, false);
  assert.equal(saturday.tradingDayConfirmed, false);
  assert.equal(saturday.specialSessionCalendarStatus, "exceptional_sessions_not_comprehensively_configured");
  assert.ok(MARKET_CALENDAR_LIMITATIONS.some((item) => /never proof/i.test(item)));
});

test("NSE official 2026 capital-market holidays block regular session windows", () => {
  const context = getRegularSessionContext("NSE", "2026-12-25T04:00:00Z");
  assert.equal(context.localDate, "2026-12-25");
  assert.equal(context.status, "official_exchange_holiday");
  assert.equal(context.reason, "official_exchange_holiday");
  assert.equal(context.withinRegularSessionWindow, false);
  assert.equal(context.scheduledTradingDay, false);
  assert.equal(context.holiday.name, "Christmas");
  assert.equal(context.calendarSource.url, "https://nsearchives.nseindia.com/content/circulars/CMTR71775.pdf");
  assert.equal(context.tradingDayConfirmed, false);
});

test("NSE additional January 15 circular overrides the original annual weekday schedule", () => {
  const context = getRegularSessionContext("NSE", "2026-01-15T04:00:00Z");
  assert.equal(context.status, "official_exchange_holiday");
  assert.equal(context.scheduledTradingDay, false);
  assert.equal(context.withinRegularSessionWindow, false);
  assert.match(context.holiday.name, /Municipal Corporation Election/);
  assert.equal(context.calendarSource.id, "nse-cmtr-71775-2026");
  assert.equal(context.holiday.source.id, "nse-cmtr-72260-2026");
  assert.equal(context.holiday.source.url, "https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf");
});

test("BSE 2026 equity calendar is venue-specific and includes its additional election closure", () => {
  const context = getRegularSessionContext("BSE", "2026-01-15T04:00:00Z");
  assert.equal(context.status, "official_exchange_holiday");
  assert.equal(context.scheduledTradingDay, false);
  assert.equal(context.withinRegularSessionWindow, false);
  assert.match(context.holiday.name, /Municipal Corporation Elections/);
  assert.equal(context.calendarSource.id, "bse-notice-20251212-8-2026");
  assert.equal(context.holiday.source.id, "bse-notice-20260112-8");
  assert.equal(context.holiday.source.url, "https://bigul.co/pdf/20260112-8%201.pdf");
  assert.equal(context.supplementalSources[0].id, "bse-notice-20260112-8");
  const christmas = getRegularSessionContext("BSE", "2026-12-25T04:00:00Z");
  assert.equal(christmas.status, "official_exchange_holiday");
  const muhurat = getRegularSessionContext("BSE", "2026-11-08T09:00:00Z");
  assert.equal(muhurat.status, "within_special_session_window");
  assert.equal(muhurat.withinRegularSessionWindow, false);
  assert.equal(muhurat.withinSpecialSessionWindow, true);
  assert.equal(muhurat.withinScheduledSessionWindow, true);
  assert.equal(muhurat.scheduledTradingDay, false);
  assert.equal(muhurat.scheduledSpecialSession, true);
  assert.equal(muhurat.session.open, "14:20");
  assert.equal(muhurat.session.close, "15:30");
  assert.equal(muhurat.specialSession.segment, "equity_cash_continuous_trading_non_cas");
  assert.equal(muhurat.specialSession.source.id, "bse-notice-20261019-9");
  assert.equal(muhurat.specialSession.source.url, "https://www.bseindia.com/downloads/UploadDocs/Notices/20261019-9/20261019-9.pdf");
  assert.equal(muhurat.tradingDayConfirmed, false);
  const close = getRegularSessionContext("BSE", "2026-11-08T10:00:00Z");
  assert.equal(close.status, "at_or_after_special_session_close");
  assert.equal(close.withinSpecialSessionWindow, false);
});

test("NSE Muhurat 2026 cash-equity continuous session uses the later published special timetable", () => {
  const context = getRegularSessionContext("NSE", "2026-11-08T09:00:00Z");
  assert.equal(context.localDate, "2026-11-08");
  assert.equal(context.localTime, "14:30");
  assert.equal(context.status, "within_special_session_window");
  assert.equal(context.withinRegularSessionWindow, false);
  assert.equal(context.withinSpecialSessionWindow, true);
  assert.equal(context.withinScheduledSessionWindow, true);
  assert.equal(context.scheduledTradingDay, false);
  assert.equal(context.scheduledSpecialSession, true);
  assert.equal(context.session.type, "special");
  assert.equal(context.session.open, "14:20");
  assert.equal(context.session.close, "15:30");
  assert.equal(context.specialSession.segment, "capital_market_equity_cash_non_cas_continuous_trading");
  assert.equal(context.specialSession.source.id, "nse-cmtr-76941-2026");
  assert.equal(context.specialSession.source.url, "https://nsearchives.nseindia.com/content/circulars/CMTR76941.pdf");
  assert.equal(context.tradingDayConfirmed, false);

  const close = getRegularSessionContext("NSE", "2026-11-08T10:00:00Z");
  assert.equal(close.localTime, "15:30");
  assert.equal(close.withinSpecialSessionWindow, false);
  assert.equal(close.status, "at_or_after_special_session_close");
});

test("NSE Muhurat CAS securities retain their shorter continuous-trading boundary as metadata", () => {
  const context = getExchangeCalendarContext("NSE", "2026-11-08");
  assert.equal(context.specialSession.closeAuction.continuousTradingEnd, "15:15");
  assert.equal(context.specialSession.closeAuction.orderEntryStart, "15:20");
  assert.equal(context.specialSession.closeAuction.matchingEnd, "15:35");
});


test("Nasdaq 2026 holiday and early-close schedule is applied to the regular session", () => {
  const holiday = getRegularSessionContext("NASDAQ", "2026-11-26T15:00:00Z");
  assert.equal(holiday.status, "official_exchange_holiday");
  assert.equal(holiday.holiday.name, "Thanksgiving Day");
  assert.equal(holiday.withinRegularSessionWindow, false);

  const beforeClose = getRegularSessionContext("NASDAQ", "2026-11-27T17:59:00Z");
  assert.equal(beforeClose.localTime, "12:59");
  assert.equal(beforeClose.session.close, "13:00");
  assert.equal(beforeClose.session.nominalClose, "16:00");
  assert.equal(beforeClose.earlyClose.name, "Day after Thanksgiving");
  assert.equal(beforeClose.withinRegularSessionWindow, true);

  const atClose = getRegularSessionContext("NASDAQ", "2026-11-27T18:00:00Z");
  assert.equal(atClose.localTime, "13:00");
  assert.equal(atClose.withinRegularSessionWindow, false);
  assert.equal(atClose.reason, "at_or_after_early_close");
});

test("all Nasdaq 2027 published closures and the early close are applied to the regular session", () => {
  const holidays = [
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
  ];

  for (const [date, name] of holidays) {
    const result = getRegularSessionContext("NASDAQ", date + "T15:00:00Z");
    assert.equal(result.status, "official_exchange_holiday", date);
    assert.equal(result.holiday.name, name, date);
    assert.equal(result.withinRegularSessionWindow, false, date);
    assert.equal(result.scheduledTradingDay, false, date);
    assert.equal(result.tradingDayConfirmed, false, date);
    assert.equal(result.calendarSource.id, "nasdaq-us-holidays-2027", date);
  }

  const ordinarySession = getRegularSessionContext("NASDAQ", "2027-01-04T15:00:00Z");
  assert.equal(ordinarySession.status, "within_regular_session_window");
  assert.equal(ordinarySession.scheduledTradingDay, true);
  assert.equal(ordinarySession.tradingDayConfirmed, false);

  const beforeClose = getRegularSessionContext("NASDAQ", "2027-11-26T17:59:00Z");
  assert.equal(beforeClose.localTime, "12:59");
  assert.equal(beforeClose.session.close, "13:00");
  assert.equal(beforeClose.session.nominalClose, "16:00");
  assert.equal(beforeClose.earlyClose.name, "Day after Thanksgiving");
  assert.equal(beforeClose.withinRegularSessionWindow, true);

  const atClose = getRegularSessionContext("NASDAQ", "2027-11-26T18:00:00Z");
  assert.equal(atClose.localTime, "13:00");
  assert.equal(atClose.withinRegularSessionWindow, false);
  assert.equal(atClose.reason, "at_or_after_early_close");
});

test("NYSE 2027 holidays and early close use the published year-specific schedule", () => {
  const holiday = getRegularSessionContext("NYSE", "2027-01-18T15:00:00Z");
  assert.equal(holiday.status, "official_exchange_holiday");
  assert.equal(holiday.holiday.name, "Martin Luther King Jr. Day");
  assert.equal(holiday.calendarSource.url, "https://www.nyse.com/trade/hours-calendars");

  const beforeClose = getRegularSessionContext("NYSE_ARCA", "2027-11-26T17:59:00Z");
  assert.equal(beforeClose.localTime, "12:59");
  assert.equal(beforeClose.session.close, "13:00");
  assert.equal(beforeClose.session.earlyClose, true);
  assert.equal(beforeClose.withinRegularSessionWindow, true);
  const atClose = getRegularSessionContext("NYSE_ARCA", "2027-11-26T18:00:00Z");
  assert.equal(atClose.withinRegularSessionWindow, false);
  assert.equal(atClose.reason, "at_or_after_early_close");
});

test("unsupported exchange-years remain uncovered instead of borrowing another venue's holiday list", () => {
  const nse2027 = getExchangeCalendarContext("NSE", "2027-01-01");
  assert.equal(nse2027.holidayCalendarStatus, "year_not_covered");
  assert.equal(nse2027.scheduledTradingDay, null);
  const bse2026 = getExchangeCalendarContext("BSE", "2026-12-25");
  assert.equal(bse2026.holidayCalendarStatus, "published_official_schedule");
  assert.equal(bse2026.scheduledTradingDay, false);
  assert.equal(bse2026.holiday.name, "Christmas");
  assert.equal(bse2026.source.id, "bse-notice-20251212-8-2026");
  const bseMunicipalElection = getRegularSessionContext("BSE", "2026-01-15T04:00:00Z");
  assert.equal(bseMunicipalElection.status, "official_exchange_holiday");
  assert.match(bseMunicipalElection.holiday.name, /Municipal Corporation Elections/);
  assert.equal(bseMunicipalElection.withinRegularSessionWindow, false);
  const nse2027Jan18 = getExchangeCalendarContext("NSE", "2027-01-18");
  assert.equal(nse2027Jan18.holidayCalendarStatus, "year_not_covered");
  assert.equal(nse2027Jan18.holiday, null);
  const bse2027 = getExchangeCalendarContext("BSE", "2027-01-18");
  assert.equal(bse2027.holidayCalendarStatus, "year_not_covered");
  assert.equal(bse2027.holiday, null);
});

test("exchange calendar coverage lists only the official venue/year combinations loaded", () => {
  const coverage = listExchangeCalendarCoverage();
  assert.deepEqual(coverage.map((item) => item.exchangeId + ":" + item.year), [
    "nse-equity:2026",
    "bse-equity:2026",
    "nasdaq-equity:2026",
    "nyse-equity:2026",
    "nyse-arca-equities:2026",
    "nasdaq-equity:2027",
    "nyse-equity:2027",
    "nyse-arca-equities:2027",
    "nyse-equity:2028",
    "nyse-arca-equities:2028"
  ]);
  assert.ok(coverage.every((item) => item.source.url.startsWith("https://")));
  assert.equal(listExchangeCalendarCoverage({ exchange: "BSE" }).length, 1);
});

test("exchange calendar context rejects invalid date strings", () => {
  assert.throws(() => getExchangeCalendarContext("NSE", "2026-02-30"), /valid YYYY-MM-DD/i);
  assert.throws(() => getExchangeCalendarContext("NSE", "2026-11-25T00:00:00Z"), /valid YYYY-MM-DD/i);
});

test("session evaluator rejects missing or timezone-free timestamps and unsupported venues", () => {
  assert.throws(() => getRegularSessionContext("NSE", "2026-11-25T09:30:00"), /explicit timezone/i);
  assert.throws(() => getRegularSessionContext("NO-SUCH-EXCHANGE", "2026-11-25T09:30:00Z"), /supported exchange/i);
});


test("NYSE Arca publishes a separately scoped 23/5 extended-session reference effective 2026-12-06", () => {
  const arca = getExchangeMasterRecord("NYSE_ARCA");
  const schedule = arca.extendedSessionSchedule;
  assert.equal(schedule.id, "nyse-arca-extended-hours-2026-12-06");
  assert.equal(schedule.effectiveFrom, "2026-12-06");
  assert.equal(schedule.status, "published_schedule_reference_only");
  assert.equal(schedule.timeZone, "America/New_York");
  assert.deepEqual(
    schedule.sessions.map((session) => [session.id, session.opensAt, session.closesAt]),
    [
      ["overnight", "21:00", "04:00"],
      ["early", "04:00", "09:30"],
      ["core", "09:30", "16:00"],
      ["late", "16:00", "20:00"]
    ]
  );
  assert.deepEqual(schedule.sessions[0].startWeekdays, [0, 1, 2, 3, 4]);
  assert.equal(schedule.sessions[0].endsNextCalendarDay, true);
  assert.deepEqual(schedule.dailyPause.weekdays, [1, 2, 3, 4]);
  assert.equal(schedule.dailyPause.opensAt, "20:00");
  assert.equal(schedule.dailyPause.resumesAt, "21:00");
  assert.equal(schedule.orderControls.sessionDesignationRequired, true);
  assert.match(schedule.source.url, /^https:\/\//);
  assert.equal(schedule.source.id, "nyse-arca-rm-26-08");
});

test("NYSE Arca extended schedule metadata is defensively copied and does not change the core-only evaluator", () => {
  const first = getExchangeMasterRecord("NYSE_ARCA");
  first.extendedSessionSchedule.sessions[0].startWeekdays.push(6);
  first.extendedSessionSchedule.dailyPause.weekdays.push(5);
  first.extendedSessionSchedule.riskDisclosure[0] = "mutated";
  const second = getExchangeMasterRecord("NYSE_ARCA");
  assert.deepEqual(second.extendedSessionSchedule.sessions[0].startWeekdays, [0, 1, 2, 3, 4]);
  assert.deepEqual(second.extendedSessionSchedule.dailyPause.weekdays, [1, 2, 3, 4]);
  assert.match(second.extendedSessionSchedule.riskDisclosure[0], /lower liquidity/i);

  const overnight = getRegularSessionContext("NYSE_ARCA", "2026-12-07T02:00:00Z");
  assert.equal(overnight.localDate, "2026-12-06");
  assert.equal(overnight.localTime, "21:00");
  assert.equal(overnight.withinRegularSessionWindow, false);
  assert.equal(overnight.tradingDayConfirmed, false);

  const core = getRegularSessionContext("NYSE_ARCA", "2026-12-07T14:30:00Z");
  assert.equal(core.localTime, "09:30");
  assert.equal(core.withinRegularSessionWindow, true);
  assert.equal(core.tradingDayConfirmed, false);
});


test("NYSE and NYSE Arca 2028 holidays and core early closes use the published schedule", () => {
  const holiday = getRegularSessionContext("NYSE", "2028-06-19T14:00:00Z");
  assert.equal(holiday.status, "official_exchange_holiday");
  assert.equal(holiday.holiday.name, "Juneteenth National Independence Day");
  assert.equal(holiday.calendarSource.url, "https://www.nyse.com/trade/hours-calendars");

  const newYearsDay = getExchangeCalendarContext("NYSE", "2028-01-01");
  assert.equal(newYearsDay.holidayCalendarStatus, "published_official_schedule");
  assert.equal(newYearsDay.weekend, true);
  assert.equal(newYearsDay.holiday, null);
  assert.equal(newYearsDay.scheduledTradingDay, false);

  const beforeIndependenceEveClose = getRegularSessionContext("NYSE_ARCA", "2028-07-03T16:59:00Z");
  assert.equal(beforeIndependenceEveClose.localTime, "12:59");
  assert.equal(beforeIndependenceEveClose.session.close, "13:00");
  assert.equal(beforeIndependenceEveClose.session.earlyClose, true);
  assert.equal(beforeIndependenceEveClose.withinRegularSessionWindow, true);

  const atIndependenceEveClose = getRegularSessionContext("NYSE_ARCA", "2028-07-03T17:00:00Z");
  assert.equal(atIndependenceEveClose.withinRegularSessionWindow, false);
  assert.equal(atIndependenceEveClose.reason, "at_or_after_early_close");

  const afterThanksgivingClose = getRegularSessionContext("NYSE", "2028-11-24T18:00:00Z");
  assert.equal(afterThanksgivingClose.localTime, "13:00");
  assert.equal(afterThanksgivingClose.withinRegularSessionWindow, false);
  assert.equal(afterThanksgivingClose.reason, "at_or_after_early_close");
});
