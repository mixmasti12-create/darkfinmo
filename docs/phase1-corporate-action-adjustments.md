# Phase 1 — user-supplied corporate-action adjustments

**Implementation slice:** 2026-11-26  
**Status:** deterministic split and cash-dividend adjustment engine implemented on a feature branch; merge and preview deployment are pending.  
**Engine:** `market-corporate-actions.mjs`  
**Dataset manifest:** schema v3, `darkfinmo-ohlcv-canonical-v3`

## Purpose and trust boundary

A manifest label such as `split_adjusted` or `dividend_adjusted` is not itself a transformation. This slice adds an explicit, auditable transformation path for historical OHLCV bars using event facts entered by the user.

DarkFinMo does **not** retrieve, infer or verify the issuer/exchange corporate-action event. The user must supply:
- Instrument symbol and exchange.
- Ex-date.
- Split ratio, or cash dividend per share and currency.
- A source name and source reference; an HTTPS URL may also be supplied.

Every event is retained as `user_supplied_unverified`. A URL/source citation is evidence of what the user entered, not an assertion that the source was independently fetched, verified or licensed.

## Supported transformations

### Share split

For a declared ratio `newShares : oldShares`, the engine adjusts only bars strictly **before** the ex-date:

- Historical OHLC price factor: `oldShares / newShares`.
- Historical volume factor: `newShares / oldShares`.
- Rows on the ex-date or after it are not transformed.

The ratio must use positive integer share counts. The engine records the factors, formula and number of affected rows.

### Cash dividend

The user supplies:
- Positive cash dividend per share and three-letter currency code.
- The previous close and its timestamp.
- The timestamp must identify the latest matching imported bar for the same symbol and exchange before the ex-date.
- The entered reference close must match that imported bar's closing value.

The historical price factor is:

`(previousClose - cashDividendPerShare) / previousClose`

That price factor is applied to OHLC strictly before the ex-date; volume is unchanged. The dividend must be smaller than the reference close. The engine does not convert currencies or estimate taxes.

This is a backward **price-adjusted** series, not an investor total-return series. It does not add the dividend to paper cash, reinvest the dividend, or simulate a dividend entitlement/payment.

## Multiple events and deterministic order

- Events are sorted deterministically by ex-date, symbol, exchange and type.
- Different ex-dates for the same instrument are applied cumulatively in chronological order.
- Multiple corporate-action events for the same instrument/ex-date are rejected in this version. This prevents the engine from guessing the order or interaction of a split and dividend on one date.
- Events must overlap the imported instrument coverage, with at least one bar before and one bar on/after the ex-date.
- The event set is applied to the original imported bars in memory; re-applying from the editor does not compound the previous adjusted result.
- A reset action restores the exact originally imported CSV bars and clears the applied-event audit.

## Dataset manifest v3

Manifest v3 changes the canonicalization identifier to `darkfinmo-ohlcv-canonical-v3`.

The canonical SHA-256 payload contains:
- Every normalized OHLCV row.
- Declared bar interval.
- Adjustment treatment.
- Canonically ordered corporate-action events, including instrument, ex-date, type, ratio/amount, computed factors, affected-row count, formula and user-supplied source name/reference/URL.

Consequently, changing the source reference or event factors changes the manifest hash even when the adjusted OHLCV rows are otherwise identical. A previous v2 manifest remains an identifiable historical record; it is not silently relabelled as v3.

The Trading Intelligence Save Backtest path includes only applied event records for the selected symbol/exchange in that instrument's manifest. Raw CSV rows remain in browser memory and are not copied into the manifest.

## Validation and safeguards

- Event object, symbol, exchange, ex-date, type, ratio, price/volume factor and source metadata validation.
- HTTPS-only optional source URL; source name and source reference required.
- Cash dividend must point to the latest pre-ex-date bar and match its imported close.
- No zero/negative prices, invalid OHLCV output or non-finite transformation results.
- Duplicate event identifiers and same-instrument/same-ex-date multi-events are rejected.
- Manifest validator checks user-unverified provenance, formula/factor consistency and that the overall treatment agrees with the included event types.
- Unit tests cover split and dividend transformations, cumulative ex-dates, exact reference-close matching, no mutation of original rows, source URL/provenance, no-data/out-of-range events, ratio/value rejection, event hashing and deterministic output.
- Browser acceptance imports a synthetic CSV, applies a split event, checks factor/affected-row audit and resets the dataset.

## Deliberate exclusions

- No exchange/issuer event feed, provider action feed, external API, scraping or automatic event discovery.
- No verified corporate-action reference database.
- No rights issues, spin-offs, mergers, demergers, symbol changes, return-of-capital events or tax/withholding.
- No handling of multiple actions on one ex-date for one instrument.
- No price/volume rounding to venue tick size or quantity lot; those instrument constraints are not independently verified yet.
- No cash-dividend booking in the paper ledger and no dividend reinvestment.
- No representation that a user-entered source name/reference makes a corporate action verified.

The system continues to fail closed when event facts are incomplete or do not match the imported series. If the event source, ex-date, split ratio, dividend amount/currency or previous close is unknown, leave the dataset unadjusted and the treatment as `unknown_unverified`.

