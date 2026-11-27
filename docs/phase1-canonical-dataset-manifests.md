# Phase 1 — canonical OHLCV dataset manifests

**Implementation slice:** 2026-11-25  
**Status:** Manifest schema v3 and user-supplied corporate-action transformations are merged and live on the preview in PR #45. Earlier schema-v1/v2 saved manifests remain versioned historical records.  
**Module:** `market-dataset.mjs`  
**Contract version:** 3 (`darkfinmo-ohlcv-canonical-v3` includes user-supplied corporate-action event declarations and applied-event audit metadata)

## Purpose

Give imported historical OHLCV data a reproducible content identity before a strategy run is saved. The earlier compact fingerprint included only the first and last close and row count, so changes to interior bars could go undetected. This slice replaces that fingerprint with a SHA-256 digest over every normalized OHLCV row used by the run.

## Canonicalization

`createMarketDatasetManifest(bars, options)` validates and normalizes up to 100,000 bars:

- Symbol and venue identity are normalized.
- Timestamps must have an explicit ISO 8601 timezone and are normalized to UTC.
- Each symbol/venue series must be strictly chronological.
- Duplicate symbol/venue/timestamp bars are rejected.
- Open/high/low/close must be positive finite values with consistent OHLC relationships.
- Volume must be non-negative and finite, or null.
- Canonical rows are ordered deterministically by symbol, exchange and timestamp.
- The declared interval (when supplied) is part of the hash. The importer does not infer an interval when the user does not provide one.

The canonical payload contains the contract identifier, declared interval and every normalized row's symbol, exchange, timestamp, OHLC and volume. The hash is `sha256:<64 lowercase hexadecimal characters>`.

A missing Web Crypto SHA-256 implementation fails explicitly; there is no compact or weak fallback hash.

## Corporate-action adjustment declaration (manifest contract v2)

Manifest v2 adds an `adjustmentTreatment` input. The selected treatment is included in the canonical payload before SHA-256 calculation, so the same normalized OHLCV values declared under different adjustment treatments produce different dataset hashes.

Supported values:
- `unknown_unverified` — safe default when the source documentation does not establish the adjustment method.
- `raw_unadjusted`
- `split_adjusted`
- `dividend_adjusted`
- `split_and_dividend_adjusted`
- `total_return_adjusted`
- `provider_adjusted_unspecified`
- `not_applicable`

The manifest stores the treatment with a separate declaration status:
- `not_declared` for the default `unknown_unverified`.
- `user_declared_unverified` for any explicit selection.

The Trading Intelligence import screen exposes the treatment selector after a valid CSV is loaded. The label and helper text make clear that this is a user declaration. It does not change OHLC values, apply corporate-action transformations, validate a provider's adjustment method or upgrade source verification. The default remains unknown; users should only select a specific treatment when the source documentation supports it.

This change versions the canonicalization contract from `darkfinmo-ohlcv-canonical-v1` to `darkfinmo-ohlcv-canonical-v2`. Older saved run manifests remain identifiable by their schema/canonicalization version and are not silently relabelled.

## Corporate-action application and manifest contract v3

Manifest v3 builds on the earlier v2 declaration selector. The v2 selector still defaults to `unknown_unverified` and remains a file-level statement; it does not itself alter imported bars.

A separate `market-corporate-actions.mjs` engine can apply explicit user-supplied split and cash-dividend events:

- **Split:** for a declared `newShares : oldShares` ratio, OHLC strictly before the ex-date is multiplied by `oldShares / newShares`; volume is multiplied by `newShares / oldShares`.
- **Cash dividend:** for a declared cash amount and currency, OHLC strictly before ex-date is multiplied by `(previousClose - dividendPerShare) / previousClose`; volume is unchanged. The entered previous close and timestamp must match the latest matching imported bar for the same symbol and exchange before the ex-date.
- Ex-date rows and later rows are not transformed.
- Different ex-dates are applied in chronological order. Multiple events for the same instrument/ex-date are rejected in this version rather than assigned an invented order.

The Trading Intelligence import workspace accepts a JSON list of event records and displays each event's factor, ex-date, source reference and affected-row count. The engine always applies a fresh event set to the original in-memory imported CSV bars, not to a prior adjusted result; the Reset to raw CSV action restores the original bars and clears the applied-event audit.

The event record requires symbol, exchange, ex-date, type, source name and source reference. An optional source URL must be HTTPS. A split requires positive integer share counts. A dividend requires a positive cash amount, three-letter currency, positive reference close and timezone-qualified reference-close timestamp. The reference close must exactly match the latest previous bar in the imported series.

Every event is explicitly labelled `user_supplied_unverified`. The application does not fetch or verify an issuer notice, exchange circular, event ratio, dividend amount, or source URL. The transformation is deterministic arithmetic on user-supplied inputs, not independent confirmation of the event.

### Manifest v3 canonical payload

The v3 SHA-256 payload contains:
- The canonicalization identifier, declared interval and every normalized OHLCV row.
- The selected adjustment treatment.
- Canonically ordered corporate-action event records, including symbol, exchange, ex-date, event type, split ratio or dividend amount/currency/reference close, computed price/quantity factors, affected row count, formula and user-supplied source name/reference/HTTPS URL.

Changing an event factor or source reference changes the dataset hash. The returned manifest includes the normalized `adjustmentEvents` audit array but still contains no raw OHLCV rows. The event set is validated against the selected treatment and must remain `user_supplied_unverified`; callers cannot use manifest input to promote a user event to an exchange/provider-verified state.

When a backtest is saved, the UI passes only events for the selected instrument (symbol and exchange) into that selected-series manifest. The resulting SHA-256 identifies the adjusted bars and the corresponding user-supplied event declarations together.

### Corporate-action limitations

- Cash-dividend adjustment here is a backward **price adjustment**, not an investor total-return series. The app does not book dividend cash, reinvest distributions or simulate dividend entitlement/payment.
- No rights issues, spin-offs, mergers, demergers, symbol changes, return-of-capital events, taxes or withholding are implemented.
- No multiple events on the same instrument/ex-date, tick/lot rounding or event feed ingestion.
- No upstream issuer/exchange verification or source-licensing verification is provided.
- Unknown or incomplete event facts must remain unadjusted; the engine fails when ratios, ex-dates or dividend reference closes are missing or inconsistent.

See [Phase 1 corporate-action adjustment details](phase1-corporate-action-adjustments.md) for the input contract, formulas, examples and acceptance coverage.

## Manifest contents

The returned manifest includes:

- Schema and canonicalization versions.
- SHA-256 content hash.
- Total rows and distinct symbol/venue groups.
- Global first/last observation timestamps.
- Interval and whether it was undeclared or user-declared-but-unverified.
- Per-instrument row counts and observed ranges.
- Optional instrument-master ID matches. Those matches are labelled `reference_match_unverified`; unresolved entries keep a null instrument ID.
- Source state fixed to `user_supplied_unverified`, `sourceVerified: false`, and `user_supplied_rights_unverified`.
- OHLC, chronology, duplicate, timestamp and volume validation summaries.
- Explicit limitations explaining that a hash does not verify the publisher, price truth, listing, provider permissions, or corporate-action treatment.

The instrument summary is capped at 250 deterministic entries. The total `instrumentCount` is preserved and `instrumentSummaryTruncated` discloses when the summary was capped.

## Trading Intelligence integration

When a private strategy run is saved, DarkFinMo now generates a canonical manifest for the exact selected instrument series used by the backtest. The database `data_hash` field receives the full SHA-256 content hash, and the summary manifest is included in the saved metrics. Raw OHLCV rows are not uploaded or included in the manifest.

The browser's imported dataset remains in local memory as before. Private cloud saving remains gated by sign-in and the not-yet-applied Neon migration 0004.

## Acceptance tests

- Identical normalized rows yield the same hash across different timezone offsets and cross-instrument input ordering.
- A changed interior OHLCV value or declared interval changes the hash.
- Stable instrument mapping is recorded only as an unverified reference match.
- Unresolved symbols remain unmapped.
- Missing timezones, impossible calendar dates, non-chronological series, duplicate bars, invalid OHLC and invalid volume are rejected.
- Manifest output contains no raw row array.
- Missing Web Crypto fails instead of falling back to a summary hash.
- Summary output remains bounded for large instrument universes.

## Scope boundaries

- The content hash identifies normalized OHLCV content, not the original CSV file bytes. Two source files that normalize to the same canonical bars and interval share the same content hash.
- No upstream publisher, exchange listing or provider right is verified by hashing.
- Adjustment treatment is recorded as user-declared/unverified metadata; this does not provide corporate-action data, adjustment calculation, action verification or corporate-action adjustment status from an independent source. Currency validation, exchange calendar eligibility and source licensing remain separate data-quality gates.
- This does not connect a live market feed or enable broker execution.


## Instrument identity — symbol plus exchange (2026-11-27)

The CSV import, scanner, active-instrument selector, backtest input, local paper positions and local price alerts now use a stable compound instrument key: the normalized symbol together with the normalized exchange. The same ticker on NSE and BSE is therefore two separate instruments; its timestamps, selected bars, paper position and mark price are not mixed across venues.

The CSV parser validates strictly increasing timestamps per symbol/exchange pair and preserves a separate instrument list even when a ticker appears on multiple exchanges. The scanner emits the compound key, and the UI selection uses it rather than a ticker-only value. Paper portfolio valuation is keyed by the same instrument identity. Existing browser-local alerts without an exchange migrate to an explicit null exchange; they are not silently assigned to a venue.

This corrects identity isolation but does not authenticate a listing. Imported exchange codes remain user-supplied, instrument reference matches remain unverified, and no market-data provider or exchange feed has been connected. The current private alert table has no exchange column, so saving a venue-specific browser alert to cloud is blocked rather than losing its venue identity. No database migration was applied in this slice.


## User-declared bar interval in Trading Intelligence (2026-11-27)

The OHLCV import workspace now collects an optional bar-interval declaration (for example, 5m, 1h or 1d). Blank remains `not_declared`; the application never infers a timeframe from timestamp spacing, since missing sessions, gaps and exchange holidays can make that inference misleading. A non-empty value is recorded as `user_declared_unverified` and is included in the canonical SHA-256 payload for both saved backtests and multi-horizon decision research. Changing the declaration clears prior computed research and invalidates the prior trial-matrix validation state. Selecting an interval does not validate the source or confirm that the bars actually match that interval.


## Cross-exchange identity regression coverage — 2026-11-27

The canonical manifest uses normalized symbol plus normalized exchange as the instrument key for chronology checks, duplicate-bar detection, canonical row ordering and instrument summaries. Two listings with the same ticker can therefore carry observations at the same timestamp without being merged. The exchange field is part of the canonical SHA-256 payload, so changing the declared venue changes the dataset fingerprint.

The corporate-action engine applies a declared event only to bars whose normalized symbol and exchange both match the event. Regression tests now cover interleaved same-ticker NSE/BSE rows in the manifest and a split event for NSE leaving the BSE listing unchanged.

These tests establish deterministic identity isolation, not listing authenticity. Instrument-reference mappings and imported source declarations remain unverified until corroborated by an authorised exchange or provider source.
