# Phase 1 — Instrument and exchange data foundation

**Implementation slice:** 2026-11-25 to 2026-11-26  
**Status:** instrument/exchange/session foundation and partial official holiday-calendar coverage implemented; Phase 1 exit criteria remain in progress.  
**Scope:** instrument identity, exchange reference metadata, IANA session evaluation, year-specific official holiday/early-close schedules where verified, and explicit calendar coverage boundaries.

## What this adds

### Instrument master

`market-instruments.mjs` defines a versioned instrument master and provides:

- Stable `instrumentId` values scoped by venue, asset class and normalized symbol.
- Canonical symbol, display name, market, exchange ID, exchange display code, asset class, country and currency fields.
- Separate `tickSize`, `lotSize` and `quantityStep` fields. Unknown values remain `null`; the module does not guess a price increment or lot.
- A required metadata source and verification state.
- Filters for query, market, exchange and asset class.

The inherited nine-entry application reference list is retained for compatibility, but each seed is explicitly marked `unverified_reference`, with `source.verified=false`. Those rows are discovery/reference metadata, not proof of current listing, provider symbol mapping, liquidity, tradeability, or data rights. They carry no price fields and no assumed tick/lot sizes.

### Exchange master

The exchange reference list currently includes NSE cash equity, BSE T+1 continuous equity, Nasdaq equities, NYSE core equities and NYSE Arca core equities. Each venue includes:

- Stable internal exchange ID and display code.
- Country, region, currency and IANA timezone.
- A sourced regular/core session window.
- The exact source URL and source review date.
- An explicit schedule scope to prevent a cash/core window being confused with pre-market, post-market, T+0, derivatives, auctions or other segments.
- Where officially published, a separate `extendedSessionSchedule` reference with an effective date and source. This is descriptive metadata and does not make extended sessions executable in the regular-session evaluator.

### Session context API

`GET /api/v1/exchanges/session?exchange=NSE&timestamp=2026-11-25T03:45:00Z` returns exchange-local time and whether the instant falls inside the configured weekday/regular-session window, now adjusted for a listed holiday or early-close boundary when a verified calendar exists.

The response intentionally returns:

- `withinRegularSessionWindow`
- `tradingDayConfirmed: false`
- `holidayCalendarStatus` identifies a published year schedule, an uncovered year, or a venue without a configured calendar.
- `scheduledTradingDay` and `holiday` / `earlyClose` metadata reflect the loaded venue/year calendar.
- `specialSession` is surfaced separately; a published date without verified hours remains unavailable.
- `tradingDayConfirmed: false` and a decision that never states the market is open.

The evaluator uses the IANA timezone database through `Intl.DateTimeFormat`, so US daylight-saving changes are handled by the runtime rather than by hard-coded UTC offsets.

## Verified regular-session references

The published regular/core hours used in this slice are:

| Venue / segment | Timezone | Regular/core window | Scope |
|---|---|---|---|
| NSE cash equity | `Asia/Kolkata` | 09:15–15:30 | Normal/limited physical cash-equity session |
| BSE equity T+1 continuous | `Asia/Kolkata` | 09:15–15:30 | T+1 continuous trading reference only |
| Nasdaq Stock Market | `America/New_York` | 09:30–16:00 | Regular market hours |
| NYSE | `America/New_York` | 09:30–16:00 | Core trading session |
| NYSE Arca Equities | `America/New_York` | 09:30–16:00 | Core session only |

Sources: [NSE Market Timings & Holidays](https://www.nseindia.com/resources/exchange-communication-holidays), [BSE Equity Segment Master Circular](https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?attachedId=8a7fec3a-95bc-4bd2-82de-76e2a84e2915&id=20250429-51), [Nasdaq Equity 1 Rulebook](https://listingcenter.nasdaq.com/assets/RuleBook/Nasdaq/rules/Nasdaq%20Equity%201.html), [NYSE Trading Information](https://www.nyse.com/trade/trading-information), and [NYSE Hours & Calendars](https://www.nyse.com/trade/hours-calendars).

NSE's published cash-equity timings distinguish pre-open, regular trading, closing auction, closing session and other windows; this slice models only the stated regular cash-equity window. BSE's circular distinguishes T+1 continuous trading from T+0, special pre-open, auctions and other sessions; this slice models only T+1 continuous trading. Nasdaq's Rulebook defines Regular Market Hours as 09:30–16:00 ET. NYSE publishes its Core Trading Session as 09:30–16:00 ET.

NYSE Arca Regulatory Memo RM-26-08 (2026-11-10) publishes a 23/5 schedule effective 2026-12-06. The exchange master now exposes the four session windows, Sunday-to-Friday weekly span, Monday-Thursday 20:00-21:00 pause, weekday-holiday transition rule, overnight trade-date distinction, session-designation requirement and order/disclosure limitations as a separate `extendedSessionSchedule` reference. The established `regularSession` remains 09:30-16:00 ET and `getRegularSessionContext()` remains core-only. No overnight, early or late session status, trade-date allocation, order eligibility or live market status is calculated by this release.

## API surface

- `GET /api/v1/instruments?q=&market=&exchange=&assetClass=`
  - Returns stable IDs and source/metadata verification status.
  - Preserves the existing `symbol`, `name`, `market`, `exchange` and `type` display fields.
  - Explicitly states `catalogStatus: "reference_only_unverified"`, `pricesIncluded: false` and `marketDataConnected: false`.
- `GET /api/v1/exchanges`
  - Returns sourced exchange metadata, regular-session windows, calendar coverage and available schedule references.
  - NYSE Arca includes `extendedSessionSchedule` with source and effective date; this is reference metadata only and does not expand `/api/v1/exchanges/session` beyond the core session.
- `GET /api/v1/exchanges/session?exchange=&timestamp=`
  - Evaluates an ISO 8601 timestamp with an explicit timezone against the exchange-local weekday/regular-session window only.

## Official exchange calendar coverage

A partial official holiday and early-close calendar has now been added. Coverage is intentionally restricted to source-backed venue/year combinations:

- NSE cash equity: 2026 weekday holidays from NSE Capital Market Segment Circular 172/2025, plus the Sunday 2026-11-08 Muhurat special session.
- BSE equity/equity derivatives: 2026 weekday holidays and published Muhurat cash-equity hours, with independent notice provenance.
- Nasdaq Stock Market: 2026 U.S. market holidays and early closes.
- NYSE and NYSE Arca Equities: 2026 through 2028 holiday schedules and published core-session early closes. NYSE Arca remains core-only in the evaluator; a separate 23/5 schedule reference is exposed effective 2026-12-06.

BSE other segments, BSE 2027, NSE 2027 and Nasdaq 2027 are not inferred or borrowed from another venue. See [Phase 1 exchange holiday calendar coverage](phase1-exchange-holiday-calendars.md) for exact dates, sources, API fields and acceptance details.

## Deliberate limitations

- Official holiday and early-close schedules are loaded only for the venue/year combinations in the calendar coverage document. BSE non-equity segments, BSE 2027, NSE 2027 and Nasdaq 2027 remain uncovered. Emergency closures, halts, suspensions, auctions and intraday interruptions are not comprehensively ingested.
- NYSE Arca extended-session metadata is not a live status or executable schedule evaluator; the regular-session endpoint remains core-only until overnight trade-date, holiday, order-designation and interruption logic is separately implemented and tested.
- A scheduled trading day and weekday/session-window match are not confirmation that an exchange is actually open, that an instrument is trading, or that a quote is available.
- The seed instrument rows remain unverified. No provider/exchange instrument master or current security-listing feed is connected.
- No corporate-action adjustment state, delisting history or instrument lifecycle ingestion is added in this slice.
- No live market-data permission, API credential, or broker integration is activated.
- No Neon migration is required for this reference/domain layer.

## Acceptance covered by tests

- Stable venue-aware IDs and backward-compatible filters.
- Metadata source verification requirements and HTTPS source URLs.
- Unknown tick size, lot size and quantity step remain null.
- NSE session open/close boundaries and weekend handling.
- Nasdaq daylight-saving conversion in winter and summer.
- Explicit supported/uncovered calendar years, official holiday, early-close, Muhurat-hours-unavailable and no-live-market status.
- HTTP routes for instrument, exchange, calendar coverage, date lookup and session metadata.


## Browser-local exchange reference file import (2026-11-27)

Market Research now accepts a user-selected exchange reference CSV/TXT file for NSE, BSE, Nasdaq, NYSE or NYSE Arca. Parsing, exchange filtering, symbol/name/ISIN/series extraction, lot/tick parsing, duplicate checks and the SHA-256 fingerprint run entirely in the browser. Nasdaq pipe-delimited symbol-directory files are supported, including exclusion of the generated File Creation Time footer. BSE Scrip Master parsing keeps the numeric Scrip Code separate from the Instrument Code symbol. Nasdaq `otherlisted.txt` rows are filtered by the selected exchange code (NYSE N, NYSE Arca P).

The import is in-memory for the current browser session only. The file is not uploaded or saved to the account or service. The manifest marks source and rights as user-supplied/unverified; no listing, ISIN, current status, lot/tick value or rights grant is independently validated. The catalogue does not feed price, forecasting, paper-order or broker workflows. The parser fails closed on unsupported exchange, missing symbol column, duplicate exchange/symbol/series keys, invalid numeric lot/tick values, oversized input and unavailable SHA-256.

Official format and policy references surfaced in this review: [NSE securities available for trading](https://www.nseindia.in/static/market-data/securities-available-for-trading), [NSE Data Sharing & Usage Policy](https://www.nseindia.in/static/market-data/nse-data-policy), [BSE Standardised Security Master file format](https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?attachedId=e99e2ca5-95d7-4173-83da-7774412bbb2d&id=20220531-44) and [Nasdaq Symbol Directory definitions](https://nasdaqtrader.com/Trader.aspx?id=SymbolDirDefs). These pages describe available formats/field definitions or policy; they do not make a user-selected file independently verified or grant blanket redistribution permission.
