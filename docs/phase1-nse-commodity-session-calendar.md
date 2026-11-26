# Phase 1 — NSE Commodity Derivatives session calendar (2026)

**Implementation slice:** 2026-11-26  
**Status:** merged into GitHub `main` by [PR #46](https://github.com/mixmasti12-create/darkfinmo/pull/46) and deployed to the Render preview in `dep-dc42j5bl550s7380jnd0` on 2026-11-26 12:45:14 UTC. GitHub main CI passed; Render's build ran 298 tests with 0 failures and the deployment completed successfully.  
**Segment ID:** `nse-commodity-derivatives`  
**Coverage:** NSE Commodity Derivatives annual holiday schedule for 2026, plus the published 15 January 2026 morning-session amendment.

## Why this is a separate calendar

The NSE Commodity Derivatives segment has two sessions and its holiday table can close one session while keeping the other open. It must not be represented by the NSE cash-equity holiday calendar or by a single exchange-wide `open/closed` flag.

The annual holiday circular records:
- Morning session: 09:00–17:00 IST.
- Evening session: 17:00 onwards, with the end time depending on commodity category and the published US-DST period.
- Individual holiday dates with separate Morning and Evening `Open` / `Closed` statuses.

The API therefore returns morning and evening status independently, with separate status sources, evening close-rule sources and schedule-basis fields.

## Official sources

1. [NSE Circular 67/2025 — Trading holidays for the Commodity Derivatives Segment (2026)](https://nsearchives.nseindia.com/content/circulars/COM71784.pdf), issued 15 December 2025. It identifies 16 weekday holidays and separately lists four Saturday/Sunday dates. It states that Muhurat Trading will occur on 8 November 2026 but that timings will be notified subsequently.
2. [NSE Circular 03/2026 — Morning-session holiday on 15 January 2026](https://nsearchives.nseindia.com/content/circulars/COM72263.pdf), issued 12 January 2026. It closes the Commodity Derivatives morning session for Maharashtra municipal-corporation elections and explicitly keeps the evening session open from 17:00 to 23:55 IST.
3. [NSE Circular 07/2026 — Commodity Derivatives trading hours](https://nsearchives.nseindia.com/content/circulars/COM72699.pdf), issued 9 February 2026. For internationally referenceable non-agri commodities, it sets 09:00–23:30 from 9 March through 30 October 2026 inclusive.
4. [NSE Market Timings — Commodity Derivatives](https://betanseapi.nseindia.com/static/market-data/market-timings). It distinguishes non-agri commodity evening close (23:30 in the spring/summer US-DST period; 23:55 in the fall/winter period) from internationally referenceable agri commodities (21:00).

## Implemented session model

The new `market-segment-calendars.mjs` module exposes:

- `listMarketSegmentCalendarCoverage()` — segment identity, covered year, source metadata and session descriptions.
- `getMarketSegmentCalendarContext(segmentId, date, commodityCategory?)` — per-date session states and applicable session windows.

Supported category values:
- `internationally_referenceable_non_agri`
- `internationally_referenceable_agri`

If the category is not supplied, the API returns `closeByCategory` for the evening session and leaves `closesAt: null`. It does not choose a product category on the user's behalf.

### Session rules

| Date / condition | Morning session | Evening session |
|---|---|---|
| Ordinary weekday not listed as a holiday | Open 09:00–17:00 | Open from 17:00; category-specific close |
| 1 January 2026 | Open 09:00–17:00 | Closed |
| Full-session holiday (e.g. Good Friday, 3 April) | Closed | Closed |
| Partial-session holiday (e.g. Holi, 3 March) | Closed | Open from 17:00; category-specific close |
| 15 January 2026 election amendment | Closed | Open 17:00–23:55 (explicit Circular 03/2026) |
| Weekend date listed in the annual circular | Closed | Closed |
| Muhurat date, 8 November 2026 | Regular morning session closed | Regular evening session closed; separate Muhurat hours pending |
| Date in 2027 | Uncovered | Uncovered |

### Evening close resolution

- Internationally referenceable non-agri commodities: 23:30 during 9 March–30 October 2026 inclusive; 23:55 outside that date range.
- Internationally referenceable agri commodities: 21:00.
- The 15 January 2026 supplemental circular explicitly states 23:55 for the evening session on that date.
- If `commodityCategory` is omitted, category-specific evening closes are returned but the single `closesAt` field remains null.

The model reports published schedule metadata only. It does not confirm that the live market is accepting orders, that a specific commodity contract is eligible, or that an exchange system has not issued an ad-hoc closure or halt.

## API routes

- `GET /api/v1/exchange-segments` returns configured market-segment calendar coverage.
- `GET /api/v1/exchange-segments/calendar?segment=nse-commodity-derivatives&date=2026-03-03` returns session-specific statuses and category close options.
- Add `commodityCategory=internationally_referenceable_non_agri` or `commodityCategory=internationally_referenceable_agri` to resolve the evening `closesAt` field.

The API returns `liveMarketConnected: false` and `tradingDayConfirmed: false`.

## Deliberate limitations

- Only NSE Commodity Derivatives 2026 is configured. BSE commodity schedules and future NSE calendar years remain uncovered.
- No currency-derivatives or F&O calendar dates are copied into this segment.
- Commodity evening close differs by commodity category; an unknown category is not guessed.
- The annual circular lists holiday dates and session statuses; it is not a dynamic status feed for emergency closures, system incidents or trading halts.
- The 8 November 2026 Commodity Derivatives Muhurat session remains announced with its hours pending in the annual commodity circular. The separately published cash-equity session timings are not imported into the commodity schedule.
- No price, quote, order or broker connectivity is created by this calendar.

## Acceptance tests

- Official 2026 calendar coverage and source references.
- January 1 morning-open/evening-closed exception.
- Full-session holidays and partial morning-only closures.
- Category-specific evening close and the published 9 March–30 October non-agri close window.
- 15 January supplemental morning-closed/evening-open amendment and explicit 23:55 close.
- Muhurat schedule remains hours-pending and both regular sessions stay closed.
- 2027 and unconfigured segments return uncovered status.
- API route tests for coverage, session states and missing parameters.
