# Multi-horizon decision research v2 — non-overlapping class-balanced validation

**Status:** implemented as a research-only validation upgrade. This does not promote a live forecast model, enable a market-data provider, or enable trading.

## Why v2 was required

The previous evaluator advanced its validation origin by one bar for every horizon. For a five- or twenty-bar label, adjacent forward-return windows share most of their realized returns. Counting those predictions as separate observations overstates the effective validation sample and can make weak evidence look more substantial than it is.

The previous gate also required a minimum total number of outcomes, but did not require coverage of all three outcomes. A data set dominated by UP could therefore report an apparently adequate sample while providing too little DOWN or HOLD evidence.

## Validation protocol

For each horizon (h):

1. Candidate origins start after the warm-up period and advance by exactly (h) bars.
2. The corresponding outcome interval is the next (h) bars. With the same alignment, adjacent outcome windows do not overlap in either the training pool or the out-of-sample validation pool.
3. At a prediction origin (t), training observations are admitted only when their target bar has fully closed at or before (t).
4. Training outcomes are added as their target bars mature. No future label is available to a past prediction.
5. Each observation is classified after the configured round-trip cost threshold as UP, DOWN or HOLD.

Non-overlapping label windows do not prove statistical independence: market returns and regimes can remain serially dependent. Reports disclose this explicitly.

## Hard class-coverage rule

Each candidate must have at least **20 fully settled, non-overlapping training outcomes and 20 non-overlapping validation outcomes in each class**:

- UP: forward return exceeds the assumed round-trip cost;
- DOWN: forward return is below the negative assumed round-trip cost;
- HOLD: forward return remains within the cost band.

That implies at least 60 qualifying observations in the training pool and at least 60 scored out-of-sample predictions. Caller options cannot reduce the 20-per-class or 60-total floors. Training support is also required within the current regime before its historical frequencies can be shown as a candidate probability distribution.

When any class is under-covered, the horizon returns **ABSTAIN**. A class imbalance is reported rather than patched with synthetic observations, oversampling, fabricated labels or a lower threshold.

## Benchmark and scoring gate

The current regime-analogue method is evaluated on exactly the same out-of-sample prediction origins as two simple probability baselines:

1. **Rolling prior:** the empirical UP/DOWN/HOLD frequencies available from the training observations at that prediction time.
2. **Uniform:** one-third probability for each class.

The candidate is eligible for a research-only directional view only when it strictly improves on **both** baselines on both multiclass Brier score and log loss. Ties, a mixed result, missing metrics or inadequate class coverage keep the stance at ABSTAIN.

Reports include model, rolling-prior and uniform scores; UP/DOWN/HOLD validation counts; training/current-regime class counts; horizon stride; validation range; and pooled class calibration-gap diagnostics.

Brier score and log loss are proper probabilistic scoring rules, but they combine calibration, discrimination/resolution and outcome uncertainty. A better aggregate score alone is not a calibration certificate. The class-level mean-probability versus observed-frequency gaps are descriptive diagnostics and do not independently prove calibration.

## Dataset reproducibility

Every Trading Intelligence decision report is bound to the canonical manifest for the selected instrument. The report retains the SHA-256 dataset hash, canonicalization version, interval/adjustment metadata and the user-declared source/rights provenance summary. The manifest contains no raw OHLCV rows.

The imported source and rights states remain explicitly unverified. A hash proves which normalized rows and declarations were evaluated; it does not prove that the exchange produced the file, that its values are true, or that the user may redistribute it.

## Acceptance and test coverage

- Training and validation origins advance in the requested horizon stride.
- Outcome windows in training and validation do not overlap.
- Training and validation class counts are reported separately.
- Every class requires at least 20 settled observations in the training pool, current regime and validation pool before a non-abstaining result is eligible.
- Caller-supplied lower thresholds cannot weaken the evidence floor.
- A model candidate must beat both uniform and rolling-prior baselines on both Brier and log loss.
- An as-of replay is unchanged by bars after the decision timestamp.
- Invalid OHLC, timezone-free timestamps, malformed horizons, unsupported source-verification claims and raw-row manifests are rejected.
- Browser tests confirm that one-directional synthetic data produces ABSTAIN, shows per-class OOS counts and explains the non-overlapping protocol.
- Decision reports retain the canonical v4 dataset hash and source/rights declarations.

## Data coverage and deployment boundary

This phase does not add an NSE, BSE, US equity or crypto price provider. User-owned, timestamped CSV remains the route into local research. India exchange data is not treated as a free production feed merely because some pages or downloads are publicly accessible.

NSE's published EOD/historical subscription information and its 2026 domestic pricing document describe subscription-based products and separate website/mobile display media. BSE also publishes distinct data products and subscription/contact processes. Provider access, public display and redistribution must be reviewed independently before an adapter is enabled.

## Research and primary references

- [scikit-learn TimeSeriesSplit](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html) documents chronological splits and the optional gap between training and test sets.
- [scikit-learn probability calibration](https://scikit-learn.org/stable/modules/calibration.html) explains calibration curves and the combined interpretation and limits of Brier score and log loss.
- [NSE EOD/historical data subscription](https://www.nseindia.in/static/market-data/eod-historical-data-subscription).
- [NSE Data & Analytics domestic pricing effective 1 April 2026](https://nsearchives.nseindia.com/web/mediaattachment/2026-03/NSE_Pricing_file_-_Domestic_clients_20260309171343.pdf).
- [BSE market-data products](https://www.bseindia.com/marketdata-products).
- [SEBI circular on securities market-data access and usage terms](https://www.sebi.gov.in/legal/circulars/feb-2022/approach-to-securities-market-data-access-and-terms-of-usage-of-data-provided-by-data-sources-in-indian-securities-market_56420.html).

## Subsequent Phase 5 work

The frozen final-holdout and user-declared selection-audit slice is described in [multi-horizon decision research v4](multi-horizon-decision-research-v4.md). It adds a separate horizon-aligned final holdout and requires a disclosed, user-declared count of all strategy/parameter trials. That declaration is not an independent audit and is not a DSR/PBO correction.

Phase 5 remains incomplete. Still required are an auditable trial-return matrix, defensible DSR/PBO calculation with documented assumptions, event-driven portfolio backtesting, realistic cost/market-impact models, independent return-sequence bootstrap, intraday price-path simulation and explicit gap/halts/liquidity stress scenarios.
