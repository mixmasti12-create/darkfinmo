# User-owned OHLCV provenance and rights declarations — 2026-11-26

## Purpose

This release makes user-supplied historical OHLCV datasets more auditable without pretending that DarkFinMo has verified the publisher, listing, data quality beyond its structural checks, or the user's data-use rights.

It does **not** add a new market-data provider, scrape exchange pages, turn on provider permission flags, provide live quotes, or enable broker execution.

## User workflow

When a CSV is imported into Trading Intelligence, the user can record:

- the source or publisher name;
- a source URL or document/agreement reference;
- a declared usage basis (unknown, personal/non-commercial, internal research, derived outputs only, public display claimed, or public redistribution claimed);
- a supporting licence/agreement reference for public display or redistribution claims.

Public display and redistribution claims require an evidence reference before a saved strategy run can be created. That reference is still a user assertion. It is not checked against the provider, does not create a legal entitlement, and does not enable data publication by DarkFinMo.

## Canonical dataset manifest v4

The manifest canonicalization is now `darkfinmo-ohlcv-canonical-v4`.

Its SHA-256 input includes:

1. every normalized OHLCV row;
2. the declared data interval;
3. the declared corporate-action treatment;
4. user-supplied split/dividend event declarations and their source references;
5. the user-declared source name, source reference, rights claim, and rights-evidence reference.

Consequently, changing a source or rights declaration changes the content hash even when all market bars are identical. Repeated imports with equivalent normalized bars and identical declarations produce the same hash.

The manifest stores a summary only; it does not retain or upload raw OHLCV rows. Strategy-run persistence receives the selected instrument's dataset manifest and backtest metrics, not the imported CSV rows.

## Verification states are deliberately separate

Structural validation can confirm that timestamps are timezone-aware and chronological, OHLC values are internally consistent, volumes are non-negative, duplicate bars are absent, and a canonical SHA-256 hash can be created.

Those checks do **not** establish:

- that a publisher actually produced the file;
- that a symbol is currently listed on the stated venue;
- that prices or volumes match exchange records;
- that corporate actions are complete or independently verified;
- that the user has permission for internal, public-display, or redistribution use;
- that the data is current, live, or suitable for an execution decision.

For that reason, all imported datasets keep `sourceVerified=false` and `rightsStatus=user_supplied_rights_unverified`, including datasets whose user selects a public-display or redistribution claim.

## Provider and permission boundary

As of this release, no new data provider is enabled by this work.

- **NSE / NSE Data:** the published [Data Sharing & Usage Policy](https://www.nseindia.in/static/market-data/nse-data-policy) governs dissemination, display and redistribution. A commercial use or public website feed requires the relevant subscription agreement and permitted use; public webpage access is not an automated collection licence.
- **BSE:** the [Information Products tariff](https://www.bseindia.com/downloads1/Information_Products_Pricing_Sheet.pdf) defines separate products, subscriptions and website/mobile redistribution tariffs. It is not a blanket free web-display grant.
- **Twelve Data:** the [pricing page](https://twelvedata.com/pricing) describes the free Basic plan as internal/non-display use. A free key is therefore not treated as permission to display market data publicly.
- **Alpha Vantage:** its [support page](https://www.alphavantage.co/support/) advertises a limited free request quota, but the existing DarkFinMo adapter is an end-of-day daily-history adapter and its public-display gate remains separate from possession of an API key.
- **GetMarketHistory:** the existing no-key US daily-history adapter remains restricted to derived outputs that cannot be used to reconstruct raw bars in bulk; it does not cover NSE/BSE.
- **Kraken / Coinbase:** the existing crypto adapters remain disabled pending provider-specific written-use permission. Kraken's [API guide](https://docs.kraken.com/api/docs/guides/global-intro/) explicitly requires prior permission for certain non-personal commercial uses of publicly accessible API data. No permission flag is changed by this release.

A future provider adapter must carry a separate, reviewed source contract covering symbols/venues, timestamps, quota, freshness, adjustment methodology, and internal/public-display/redistribution rights. User-entered rights declarations are never a substitute for that provider approval.

## Acceptance tests

- A source identity, source reference, rights claim or rights-evidence reference change changes the canonical dataset hash.
- Equivalent normalized OHLCV data and equivalent declarations produce deterministic hashes.
- Public-display and redistribution claims require a written-agreement or evidence reference but remain unverified.
- Unsafe HTTP source URLs and unsupported rights claims are rejected.
- The manifest never returns raw bars or makes a source-verified claim.
- Browser tests verify the source and rights form and retain the existing chronological backtest, walk-forward, paper-only and mobile/accessibility coverage.

## Operational boundary

This release requires no new secret, provider account, environment variable, database migration, background worker, or Render configuration change. It does not change the live-market, forecast, broker, or data-provider permission gates.
