import assert from "node:assert/strict";
import test from "node:test";
import {
  getMarketSegmentCalendarContext,
  listMarketSegmentCalendarCoverage,
  MARKET_SEGMENT_CALENDAR_SCHEMA_VERSION
} from "./market-segment-calendars.mjs";

test("lists a separately scoped NSE Commodity Derivatives 2026 calendar", () => {
  const [coverage] = listMarketSegmentCalendarCoverage();
  assert.equal(coverage.segmentId, "nse-commodity-derivatives");
  assert.equal(coverage.year, 2026);
  assert.equal(coverage.timeZone, "Asia/Kolkata");
  assert.equal(coverage.annualSource.id, "nse-com-71784-2026");
  assert.equal(coverage.holidayCount, 20);
  assert.equal(coverage.supplementalDateCount, 1);
});

test("models January 1 2026 as morning open and evening closed", () => {
  const context = getMarketSegmentCalendarContext("nse-commodity-derivatives", "2026-01-01");
  assert.equal(context.schemaVersion, MARKET_SEGMENT_CALENDAR_SCHEMA_VERSION);
  assert.equal(context.calendarStatus, "published_official_schedule");
  assert.equal(context.holiday.name, "New Year");
  assert.equal(context.sessions.morning.status, "open");
  assert.equal(context.sessions.morning.opensAt, "09:00");
  assert.equal(context.sessions.morning.closesAt, "17:00");
  assert.equal(context.sessions.evening.status, "closed");
  assert.equal(context.tradingDayConfirmed, false);
});

test("models an all-session holiday as closed in both commodity sessions", () => {
  const context = getMarketSegmentCalendarContext("nse-commodity-derivatives", "2026-04-03");
  assert.equal(context.holiday.name, "Good Friday");
  assert.equal(context.sessions.morning.status, "closed");
  assert.equal(context.sessions.evening.status, "closed");
  assert.equal(context.sessions.morning.opensAt, null);
  assert.equal(context.sessions.evening.closesAt, null);
});

test("models a partial morning closure with an evening session retained", () => {
  const context = getMarketSegmentCalendarContext("nse-commodity-derivatives", "2026-03-03");
  assert.equal(context.holiday.name, "Holi");
  assert.equal(context.sessions.morning.status, "closed");
  assert.equal(context.sessions.evening.status, "open");
  assert.equal(context.sessions.evening.opensAt, "17:00");
  assert.equal(context.sessions.evening.closeByCategory.internationallyReferenceableNonAgri, "23:55");
  assert.equal(context.sessions.evening.closeByCategory.internationallyReferenceableAgri, "21:00");
  assert.equal(context.sessions.evening.closesAt, null);
  assert.deepEqual(context.sessions.evening.closeRuleSources.map((source) => source.id), [
    "nse-market-timings-commodity"
  ]);
  assert.equal(context.limitations.some((item) => /category differs/i.test(item)), false);
});

test("resolves category-specific evening hours and non-agri seasonal close", () => {
  const winter = getMarketSegmentCalendarContext(
    "nse-commodity-derivatives",
    "2026-02-10",
    "internationally_referenceable_non_agri"
  );
  assert.equal(winter.sessions.evening.closesAt, "23:55");
  const summer = getMarketSegmentCalendarContext(
    "nse-commodity-derivatives",
    "2026-07-10",
    "internationally_referenceable_non_agri"
  );
  assert.equal(summer.sessions.evening.closesAt, "23:30");
  const afterDstPeriod = getMarketSegmentCalendarContext(
    "nse-commodity-derivatives",
    "2026-11-10",
    "internationally_referenceable_non_agri"
  );
  assert.equal(afterDstPeriod.sessions.evening.closesAt, "23:55");
  const agri = getMarketSegmentCalendarContext(
    "nse-commodity-derivatives",
    "2026-03-03",
    "internationally_referenceable_agri"
  );
  assert.equal(agri.sessions.evening.closesAt, "21:00");
});

test("cites the seasonal non-agri hours circular inside its 9 March to 30 October window", () => {
  const context = getMarketSegmentCalendarContext(
    "nse-commodity-derivatives",
    "2026-07-10",
    "internationally_referenceable_non_agri"
  );
  assert.equal(context.sessions.evening.status, "open");
  assert.equal(context.sessions.evening.closesAt, "23:30");
  assert.deepEqual(context.sessions.evening.closeRuleSources.map((source) => source.id), [
    "nse-com-72699-2026",
    "nse-market-timings-commodity"
  ]);
});

test("applies the January 15 2026 commodity election notice over the annual calendar", () => {
  const context = getMarketSegmentCalendarContext("nse-commodity-derivatives", "2026-01-15");
  assert.equal(context.holiday, null);
  assert.equal(context.supplementalNotice.source.id, "nse-com-72263-2026");
  assert.equal(context.sessions.morning.status, "closed");
  assert.equal(context.sessions.morning.source.id, "nse-com-72263-2026");
  assert.equal(context.sessions.evening.status, "open");
  assert.equal(context.sessions.evening.opensAt, "17:00");
  assert.equal(context.sessions.evening.closesAt, "23:55");
  assert.equal(context.sessions.evening.closeBasis, "explicit_segment_circular");
  assert.deepEqual(context.sessions.evening.closeRuleSources.map((source) => source.id), ["nse-com-72263-2026"]);
});

test("does not guess or borrow equity Muhurat hours for NSE Commodity Derivatives", () => {
  const context = getMarketSegmentCalendarContext("nse-commodity-derivatives", "2026-11-08");
  assert.equal(context.weekend, true);
  assert.equal(context.sessions.morning.status, "closed");
  assert.equal(context.sessions.evening.status, "closed");
  assert.equal(context.specialSession.status, "announced_hours_pending");
  assert.equal(context.specialSession.open, null);
  assert.equal(context.specialSession.close, null);
});

test("keeps 2027 and unknown segments uncovered", () => {
  const nextYear = getMarketSegmentCalendarContext("nse-commodity-derivatives", "2027-01-01");
  assert.equal(nextYear.calendarStatus, "year_not_covered");
  assert.equal(nextYear.sessions.morning, null);
  assert.throws(() => getMarketSegmentCalendarContext("bse-commodity-derivatives", "2026-01-01"), {
    code: "unsupported_market_segment"
  });
});

test("rejects invalid dates and commodity categories", () => {
  assert.throws(() => getMarketSegmentCalendarContext("nse-commodity-derivatives", "2026-02-30"), {
    code: "invalid_market_segment_date"
  });
  assert.throws(() => getMarketSegmentCalendarContext(
    "nse-commodity-derivatives",
    "2026-01-01",
    "unknown_agri"
  ), { code: "invalid_commodity_category" });
});
