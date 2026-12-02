# Phase 1 — exchange holiday and early-close calendar coverage

**Implementation slice:** 2026-11-26  
**Status:** partial official-calendar coverage merged to `main`; Phase 1 remains in progress.  
**Module:** `market-instruments.mjs`

## Purpose

The earlier session evaluator only compared an instant with an exchange's weekday and regular-hours window. This slice applies year-specific official holiday and early-close entries where an exchange source was found, while preserving explicit uncovered states for other venues and years.

The calendar is versioned in source control. It is not a live calendar synchronisation service.

## Official schedule coverage included

| Exchange | Calendar year | Full-day closures | Early closes | Special-session data |
|---|---:|---:|---:|---|
| NSE cash equity | 2026 | 15 weekday holidays from the NSE Capital Market Segment circular | None listed in that circular | Muhurat Trading announced for 2026-11-08; the circular does not contain its session hours |
| Nasdaq Stock Market | 2026 | 10 U.S. market holidays | 2026-11-27 and 2026-12-24 at 13:00 ET | Not included |
| Nasdaq Stock Market | 2027 | 10 U.S. market holidays | 2027-11-26 at 13:00 ET | Not included |
| NYSE | 2026 | 10 U.S. market holidays | 2026-11-27 and 2026-12-24 at 13:00 ET | Not included |
| NYSE | 2027 | 10 U.S. market holidays | 2027-11-26 at 13:00 ET | Not included |
| NYSE | 2028 | 9 U.S. market holidays | 2028-07-03 and 2028-11-24 at 13:00 ET | Not included |
| NYSE Arca Equities | 2026 | Same NYSE-group calendar | Same NYSE-group core-session early closes | Core evaluator; separate 23/5 schedule reference effective 2026-12-06 |
| NYSE Arca Equities | 2027 | Same NYSE-group calendar | 2027-11-26 at 13:00 ET for the core-session model | Core evaluator; 23/5 schedule reference only |
| NYSE Arca Equities | 2028 | Same NYSE-group calendar | 2028-07-03 and 2028-11-24 at 13:00 ET for the core-session model | Core evaluator; 23/5 schedule reference only |

### NSE Capital Market Segment — 2026

The official NSE circular (NSE/CMTR/71775, circular 172/2025, dated 2025-12-12) lists these weekday trading holidays:

| Date | Holiday |
|---|---|
| 2026-01-26 | Republic Day |
| 2026-03-03 | Holi |
| 2026-03-26 | Shri Ram Navami |
| 2026-03-31 | Shri Mahavir Jayanti |
| 2026-04-03 | Good Friday |
| 2026-04-14 | Dr. Baba Saheb Ambedkar Jayanti |
| 2026-05-01 | Maharashtra Day |
| 2026-05-28 | Bakri Id |
| 2026-06-26 | Muharram |
| 2026-09-14 | Ganesh Chaturthi |
| 2026-10-02 | Mahatma Gandhi Jayanti |
| 2026-10-20 | Dussehra |
| 2026-11-10 | Diwali-Balipratipada |
| 2026-11-24 | Prakash Gurpurb Sri Guru Nanak Dev |
| 2026-12-25 | Christmas |

The same circular lists certain holidays falling on weekends. It specifically announces Muhurat Trading for Sunday 2026-11-08 but states that the timings will be notified subsequently. The code therefore surfaces the special-session announcement with null open/close times and status `timings_not_published_in_calendar_circular`. It does not treat that Sunday as a normal session or infer a time.

Source: [NSE Capital Market Segment Circular 172/2025 — Trading holidays for calendar year 2026](https://nsearchives.nseindia.com/content/circulars/CMTR71775.pdf).

### Nasdaq — 2026 U.S. market schedule

The official Nasdaq U.S. market schedule lists 2026 full-day closures on January 1, January 19, February 16, April 3, May 25, June 19, July 3, September 7, November 26 and December 25. It lists early closes at 13:00 ET on November 27 and December 24.

Source: [Nasdaq — U.S. Market Holidays & Trading Hours](https://www.nasdaq.com/market-activity/stock-market-holiday-schedule).

### Nasdaq — 2027 U.S. trading calendar

The official Nasdaq 2027 Trading Calendar identifies full-day exchange closures on January 1, January 18, February 15, March 26, May 31, June 18, July 5, September 6, November 25 and December 24. It also marks Friday November 26 as an early close at 13:00 ET.

Only full-day Nasdaq Stock Market closures and the 13:00 ET early-close boundary are imported into the regular-session calendar. Options and index event markers on the published calendar are not exchange-wide equity closures and are excluded. Extended-hours trading remains outside this evaluator.

Source: [Nasdaq — 2027 Trading Calendar](https://www.nasdaq.com/docs/2027-trading-calendar).

### NYSE / NYSE Arca — 2026 through 2028

The NYSE official calendar now publishes its U.S. holiday schedule through 2028. The 2028 full-day closures included here are January 17, February 21, April 14, May 29, June 19, July 4, September 4, November 23 and December 25. January 1, 2028 falls on Saturday and is not observed as an additional weekday holiday. The published 2028 early closes are July 3 (Independence Day Eve) and November 24 (the day after Thanksgiving), both at 13:00 ET for the core session.

The 2027 full-day closures are January 1, January 18, February 15, March 26, May 31, June 18, July 5, September 6, November 25 and December 24. November 26, 2027, the day after Thanksgiving, is an early close at 13:00 ET. For 2026 the schedule includes the 10 U.S. full-day holidays used in this slice and early closes at 13:00 ET on November 27 and December 24.

The NYSE published schedule states the core early-close times apply to each NYSE market. Its 2028 footnotes separately state that NYSE Arca's late session closes at 17:00 ET on July 3 and November 24. The current regular-session evaluator applies only the 13:00 ET core close; it does not evaluate late or extended session closures. NYSE Arca's separately sourced 23/5 schedule remains reference metadata only.

Source: [NYSE — Holidays & Trading Hours](https://www.nyse.com/trade/hours-calendars).

### NYSE Arca 23/5 schedule reference — 2026-11-26

NYSE Arca Regulatory Memo **RM-26-08**, issued 2026-11-10, states that expanded trading begins Sunday 2026-12-06. The exchange master exposes this schedule in `extendedSessionSchedule`:

| Session | Eastern Time |
|---|---|
| Overnight | 21:00–04:00, Sunday through Thursday start; ends the following calendar day |
| Early | 04:00–09:30, Monday–Friday |
| Core | 09:30–16:00, Monday–Friday |
| Late | 16:00–20:00, Monday–Friday |

The weekly window starts Sunday at 21:00 ET and stops Friday at 20:00 ET. A one-hour 20:00–21:00 pause applies Monday through Thursday. When a weekday holiday closes the Exchange, the Late session ends the prior evening and the next Overnight session begins at 21:00 ET on the holiday evening.

The memo distinguishes execution date from trade date in the Overnight session: 21:00 until before midnight ET carries the following calendar day's trade date; midnight to 04:00 ET carries the same calendar day's trade date. It also requires session designations for orders and restricts certain order types in Overnight and Early sessions. Extended-hours participation has additional disclosure requirements for lower liquidity, higher volatility, price changes, news sensitivity and wider spreads.

**Important implementation boundary:** this release exposes the published schedule, holiday rule, trade-date description and order-control notes as reference metadata only. The existing session evaluator remains core-only. It does not determine whether an extended session is currently open, calculate overnight trade dates, validate order-session designations, enforce restricted order types, incorporate halts or produce an order-eligibility decision.

Source: [NYSE Arca Regulatory Memo RM-26-08 — Extended Hours Trading for Equities (2026-11-10)](https://www.nyse.com/publicdocs/nyse/markets/nyse-arca/rule-interpretations/2026/Extended_Hours_Trading_%28Arca_Equities%29_%2811.10.2026%29.pdf).

## API behavior

- `GET /api/v1/exchanges` now returns a `calendarCoverage` list with exchange ID, year, source URL, checked date, holiday count, early-close count and special-session count.
- `GET /api/v1/exchanges/calendar?exchange=NSE&date=2026-12-25` returns the official schedule match for a requested venue/date.
- `GET /api/v1/exchanges/session?exchange=NASDAQ&timestamp=2026-11-27T18:00:00Z` applies the 13:00 ET early-close boundary to the regular-session window.

Calendar status values distinguish:
- `published_official_schedule`: a year-specific calendar record exists for that venue.
- `year_not_covered`: the venue has some calendar data, but not for that year.
- `not_configured`: no year-specific calendar is loaded for that venue.

A result can include `scheduledTradingDay`, `holiday`, `earlyClose`, `specialSession`, source metadata, and the applicable local session close. The existing `tradingDayConfirmed` remains false: an annual holiday schedule cannot rule out emergency closures, halts, suspensions, exchange-system incidents or later circulars.

The session endpoint uses IANA timezone conversion before matching the date and early-close boundary. US daylight-saving transitions are handled by the timezone database, not hard-coded offsets.

## Separate NSE Commodity Derivatives session calendar

The Commodity Derivatives segment is maintained in a separate calendar/API because its holiday circular can close only the morning or only the evening session. Do not apply NSE cash-equity holidays or session hours to this segment.

See [NSE Commodity Derivatives 2026 session calendar](phase1-nse-commodity-session-calendar.md). It records annual Circular COM/71784, the 15 January morning-session election amendment in COM/72263, and category-specific evening trading hours. The commodity Muhurat date (8 November 2026) remains announced with hours pending in the annual commodity circular and must not inherit cash-equity Muhurat timing.

## BSE and additional Indian exchange holiday updates — 2026-11-26

The BSE equity and equity-derivatives calendar for 2026 is now loaded independently from the NSE calendar.

- BSE Notice 20251212-8 lists the annual weekday holiday schedule and identifies Diwali / Laxmi Pujan on Sunday 2026-11-08 as a Muhurat Trading date with timings to be notified separately.
- BSE Notice 20260112-8 adds Thursday 2026-01-15 as a trading holiday for equity and equity-derivatives segments due to Maharashtra municipal corporation elections.
- NSE Circular NSE/CMTR/72260 (Circular Ref. 07/2026, 2026-01-12) independently adds the same 2026-01-15 date as a Capital Market Segment holiday, partially modifying its original annual circular.
- The BSE calendar is restricted to BSE equity/equity-derivatives coverage. No dates are copied from NSE to BSE or vice versa.
- BSE Muhurat hours remain null; the code surfaces the special-session date but does not infer hours.

Sources:
- [BSE Notice 20251212-8 — 2026 equity/equity-derivatives holidays](https://ebs.publicnow.com/view/D4BE5C5CC7A53646FD58A2FB3A2C7ABA58C8CFC9) (BSE Limited notice, distributed by Publicnow).
- [BSE Notice 20260112-8 — Maharashtra municipal corporation election closure](https://bigul.co/pdf/20260112-8%201.pdf) (copy of BSE notice).
- [NSE Circular NSE/CMTR/72260 — 15 January 2026 Capital Market holiday](https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf).

## Published Muhurat session hours — 2026-11-26 update

The annual holiday notices initially announced the Sunday 2026-11-08 Muhurat session with timings to follow. Later exchange notices published segment-specific session hours on 2026-10-19. This calendar now represents the **cash-equity continuous-trading window only** for each venue:

| Venue / segment | Continuous trading | Additional schedule detail |
|---|---|---|
| NSE Capital Market, non-CAS equity | 14:20–15:30 IST | CAS continuous trading ends 15:15; the circular then specifies auction entry 15:20–15:30, matching through 15:35 and post-close through 16:00 |
| BSE Equity, non-CAS | 14:20–15:30 IST | CAS securities follow their separate closing-auction path; the BSE notice also specifies trade modification through 16:15 |

Sources:
- [NSE Circular CMTR/76941 — 19 October 2026](https://nsearchives.nseindia.com/content/circulars/CMTR76941.pdf). The separate [NSE F&O circular FAOP/76940](https://archives.nseindia.com/content/circulars/FAOP76940.pdf) gives the derivatives continuous-trading window through 15:40; this equity calendar does not apply that F&O time to cash equities.
- [BSE Notice 20261019-9 — Equity segment Muhurat trading](https://www.bseindia.com/downloads/UploadDocs/Notices/20261019-9/20261019-9.pdf).

The session evaluator now keeps these special windows distinct from regular Monday–Friday hours:
- A timed Sunday special session can produce `withinSpecialSessionWindow: true` and `withinScheduledSessionWindow: true`.
- `withinRegularSessionWindow` remains false because this is not a normal weekday session.
- `scheduledTradingDay` remains false for the Sunday calendar date, while `scheduledSpecialSession` is true.
- `tradingDayConfirmed` remains false. This is an exchange-schedule match, not proof of current market connectivity, quote availability, or instrument eligibility.

## Deliberate coverage gaps

- BSE equity/equity-derivatives 2026 calendar is now included independently; BSE other segments and 2027 remain uncovered.
- Nasdaq 2027 is loaded from its official published trading calendar. NSE 2027 and BSE 2027 remain uncovered; the implementation does not copy another venue's schedule to fill those gaps. NYSE and NYSE Arca are covered through 2028.
- The 2026 NSE and BSE Muhurat cash-equity continuous-trading windows are published in later segment-specific notices and are now represented separately from regular sessions.
- No comprehensive ad-hoc/special-session ingestion, emergency closure feed, trading halt, auction, settlement calendar or intraday interruption service is included.
- Calendar entries are version-controlled constants. They require an explicit source review and code update when an exchange publishes a new circular or revision.
- A scheduled weekday and regular-session match is not proof of a live market, valid listing, quote availability, instrument eligibility or order acceptance.
- No market data, API credential, broker access or Neon migration is enabled by calendar support.

## Acceptance coverage

Tests cover:
- NSE 2026 Christmas and the additional 15 January municipal-election closure.
- BSE 2026 Christmas and the additional 15 January municipal-election closure, with separate per-notice source provenance.
- NSE Muhurat announcement with no invented session hours.
- Nasdaq 2026 Thanksgiving and the day-after-Thanksgiving 13:00 ET close boundary.
- All ten official Nasdaq 2027 full-day closures, the January 4 regular-session control date, and the November 26 13:00 ET early-close boundary.
- NYSE / NYSE Arca 2027 MLK holiday and day-after-Thanksgiving early-close boundary.
- NYSE / NYSE Arca 2028 Juneteenth holiday, January 1 weekend non-observation, July 3 and November 24 core early-close boundaries.
- Unsupported year and venue status, including no NSE 2027 and no BSE 2027 calendar.
- Calendar source/coverage listing and invalid date rejection.
- API response behavior for coverage, holidays and early closes.


## 2027 coverage review — 2026-12-02

The 2027 coverage was rechecked against primary exchange sources. Nasdaq's exact 2027 Trading Calendar PDF is now retrievable and has been incorporated into the venue-specific calendar registry and tests:

- **Nasdaq Stock Market:** the official 2027 calendar lists ten full-day exchange closures and a 13:00 ET early close on 2027-11-26. The implementation imports those exchange-wide dates only; separate options/index event markers are excluded.
- **NSE Capital Market:** the official Market Timings & Holidays page reviewed for this update still presents the 2026 schedule; no official NSE 2027 Capital Market holiday circular was verified. NSE 2027 remains `year_not_covered`.
- **BSE equity:** no official BSE 2027 equity holiday circular was verified in the sources reviewed. BSE 2027 remains `year_not_covered`; the BSE 2026 calendar is not carried forward.

Primary pages checked:
- Nasdaq — [2027 Trading Calendar](https://www.nasdaq.com/docs/2027-trading-calendar) and [U.S. Market Holidays & Trading Hours](https://www.nasdaq.com/market-activity/stock-market-holiday-schedule)
- NSE — [Market Timings & Holidays](https://www.nseindia.com/resources/exchange-communication-holidays)
- BSE — [Market Data / official data portal](https://marketdata.bseindia.com/)

The calendar API continues to expose NSE and BSE 2027 as uncovered until their exact official year-specific schedules are retrieved, reconciled and covered by tests. A year-specific schedule remains a reference to published market hours, not confirmation of live market state.
