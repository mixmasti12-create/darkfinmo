# Phase 1 — canonical OHLCV dataset manifests

**Implementation slice:** 2026-11-25  
**Status:** SHA-256 manifest schema v2 is merged and live. Earlier schema-v1 saved manifests remain versioned historical records.  
**Module:** `market-dataset.mjs`  
**Contract version:** 2 (`darkfinmo-ohlcv-canonical-v2` includes the user-declared adjustment-treatment field)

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
