# Multi-horizon decision research v4 — frozen final holdout and selection audit

**Status:** research-only implementation. This adds a separate final chronological evaluation segment and a user-declared trial inventory disclosure. It does not validate the price source, calculate DSR/PBO, promote a model, enable a live data provider, or enable trading.

## Split protocol

For every requested horizon (h), origin indices share the same grid, beginning at the engine warm-up boundary and advancing by exactly (h) bars.

- Development/training and walk-forward validation occupy the chronological prefix.
- The final holdout defaults to the last 20% of imported bars. Its first origin is rounded forward to the same horizon grid.
- Validation ends no later than one horizon before the first holdout origin. Its final target bar may equal the first holdout origin, but may not enter a holdout outcome window.
- The static holdout model and probability baselines are formed only from labels whose origin is before the holdout and whose target bar has closed by the first holdout decision bar.
- The training cutoff index is recorded in every result. The cutoff must be no later than the holdout start.
- Holdout origins advance by (h), so their forward-return windows do not overlap. Validation and holdout outcome windows are disjoint.

The current-regime distribution shown beside the report is also restricted to outcomes that had settled by the holdout boundary. Holdout outcomes are scored against the frozen probabilities and are not fed back into the model or current-regime summary.

## Evidence gates

The existing 20-per-class requirement remains unchanged. Every directional research candidate needs at least 20 settled UP, 20 DOWN and 20 HOLD observations in each required training, walk-forward-validation and final-holdout evidence set. This implies at least 60 qualifying scored outcomes in validation and again in the holdout. Insufficient evidence returns ABSTAIN.

The candidate must still beat both the rolling-prior and uniform three-class probability baselines on both multiclass Brier score and log loss, separately in validation and the final holdout. A pass on validation alone is insufficient.

## Trial inventory disclosure

The user must enter the total number of strategy/parameter configurations attempted and explicitly attest whether that inventory is complete. Count reasonable variants that were tried, including discarded strategies, parameter choices, horizons, cost assumptions, feature sets and other selection paths relevant to the result.

This is intentionally described as a **user declaration**, not an independently audited ledger. Missing counts or an incomplete inventory block a directional stance. A self-declared count does not itself correct the resulting multiple-testing bias.

The report explicitly sets Deflated Sharpe Ratio (DSR) and Probability of Backtest Overfitting (PBO) to **not computed**. DSR needs the selected return series, the sample length and distribution moments, plus the number and dispersion of independent trials. PBO/CSCV needs a synchronous performance matrix for the full set of tried configurations and a disclosed selection process. The present regime-analogue report does not have that comparable strategy-return matrix, so calculating either statistic would be misleading.

## Holdout-use limitation

The report intentionally reveals holdout scores. The engine does not have an external trusted store that can prove the holdout was viewed only once, and it does not prevent an operator from repeatedly rerunning the same dataset or using the displayed result to change a strategy. Once the holdout result has been inspected and used to guide any change, that segment is no longer an untouched final test for the changed strategy; a new future holdout is required. The report states this limitation rather than claiming an enforceable one-time lock.

## Acceptance checks

- Holdout fraction defaults to 20% and is restricted to 10–35%; validation must end before it.
- Training, validation and holdout boundaries align to the horizon grid.
- No validation outcome window overlaps a holdout outcome window.
- The final-holdout training cutoff is no later than its first decision bar.
- Holdout windows do not overlap one another.
- The 20-per-class floor cannot be weakened through caller options.
- Validation and holdout counts are reported separately by UP/DOWN/HOLD.
- A directional stance requires validation pass, holdout pass and a complete declared trial inventory.
- Invalid trial counts, contradictory split fractions and malformed completeness declarations are rejected.
- Browser UI exposes the holdout dates, outcome counts, scores and selection gate.
- DSR/PBO remain explicitly unavailable in the absence of the full trial-return matrix.

## Research basis

- Bailey, Borwein, López de Prado and Zhu, *The Probability of Backtest Overfitting* (author-hosted paper): https://www.davidhbailey.com/dhbpapers/backtest-prob.pdf
- Bailey and López de Prado, *The Deflated Sharpe Ratio: Correcting for Selection Bias, Backtest Overfitting and Non-Normality* (author-hosted paper): https://www.davidhbailey.com/dhbpapers/deflated-sharpe.pdf
- scikit-learn, *TimeSeriesSplit*: https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html
- scikit-learn, *Probability calibration*: https://scikit-learn.org/stable/modules/calibration.html

The papers emphasise that the number of trials matters and that DSR/PBO have specific input and design requirements. These methods are not interchangeable with a simple user-entered count. Their own assumptions and limitations must be reviewed before any future implementation.

## Not completed by v4

A full auditable trial-return ledger, calculation of DSR/PBO, event-driven portfolio backtesting with realistic market impact, independent return-sequence bootstrap, intraday price-path simulations and explicit gap/halts/liquidity stress scenarios remain separate work. This release does not claim Phase 5 is complete.
