# Phase 11 — Forecast Uncertainty and Calibration

Status: implemented and preview-verified. Full CI and browser workflow passed; the diagnostics remain empirical residual intervals and are not described as conformal guarantees.

Date: 2026-11-11  
Branch: feat/phase11-forecast-interval-calibration  
Base: feat/phase10-multi-horizon-backtesting @ ec5502aa

## Research basis

- Xu and Xie (2021), *Conformal Prediction Interval for Dynamic Time-Series*, Proceedings of Machine Learning Research 139. EnbPI builds sequential intervals from out-of-sample residuals; its approximate marginal coverage results depend on assumptions including properties of the time-series errors and estimator quality. https://proceedings.mlr.press/v139/xu21h.html
- Xu and Xie (2023), *Sequential Predictive Conformal Inference for Time Series*, Proceedings of Machine Learning Research 202. SPCI forecasts future residual quantiles using serial dependence in past residuals; the paper establishes asymptotic conditional coverage under its estimation assumptions. https://proceedings.mlr.press/v202/xu23r.html
- Gibbs and Candès (2021), *Adaptive Conformal Inference Under Distribution Shift*, NeurIPS. ACI updates its miscoverage level from observed coverage errors and provides a long-run coverage-frequency result; it does not promise conditional coverage at every individual forecast origin. https://proceedings.neurips.cc/paper_files/paper/2021/hash/0d441de75945e5acbc865406fc9a2559-Abstract.html
- Wang and Hyndman, *Online conformal inference for multi-step time series forecasting*, arXiv:2410.13115v2 (2 February 2026; author publication page updated 5 November 2026). AcMCP explicitly handles delayed feedback and dependence among multi-step forecast errors. It is a materially more advanced online procedure and is not implemented in this phase. https://arxiv.org/abs/2410.13115 ; https://robjhyndman.com/publications/cpts.html
- Gneiting and Raftery (2007), *Strictly Proper Scoring Rules, Prediction, and Estimation*. Proper scores reward calibrated, sharp probabilistic forecasts. https://doi.org/10.1198/016214506000001437
- Ryan Tibshirani, *Forecast Scoring and Calibration* lecture notes (2023), explains interval score as interval width plus a penalty for observations outside the range. https://www.stat.berkeley.edu/~ryantibs/statlearn-s23/lectures/calibration.pdf

## Implementation in this slice

- Computes a descriptive central 90% historical residual range for the three existing point-forecast baselines: naïve, moving average and drift.
- For each method and each requested horizon, simulates rolling-origin forecasts wholly inside the initial chronological training segment. Each residual is from a forecast made before its target was observed.
- Residuals from the initial training segment only are used to set the lower and upper empirical residual quantiles. Holdout outcomes never widen or shift the interval.
- Uses at least 20 calibration residuals per method/horizon. When fewer are available, that method/horizon interval is withheld and the UI reports Insufficient calibration.
- Computes the lower and upper empirical residual quantiles using linear interpolation at the 5th and 95th percentiles.
- Reports per-horizon calibration count, holdout interval count, empirical coverage, average width and average interval score. The interval score penalizes both wide ranges and misses.
- Displays the available historical interval trace in ML Workbench.
- Scientist Lab summaries and Phase 9 reproducibility bundles retain aggregate interval diagnostics. Per-row interval traces are not added to the reproducibility bundle.
- Emits explicit warnings when any horizon lacks sufficient calibration data or the holdout coverage sample is small.

## Interpretation and safety limits

- These are **empirical historical residual ranges**, not split conformal or guaranteed 90% intervals.
- The 90% figure is a target used to select the training-residual quantiles. Time-series residuals are serially dependent and need not be exchangeable; coverage on future data can differ.
- The calibration origins are advanced one row to obtain more historical residuals. Their residuals are dependent; calibration count is not an independent sample size.
- A small calibration set, structural break, variance shift or short holdout can produce unstable widths and coverage. The app exposes counts and warnings rather than hiding this.
- Empirical coverage is measured on holdout outcomes after predictions are fixed. It is a diagnostic, not a guarantee for future observations.
- Interval score is reported alongside coverage and width so an excessively wide interval is not presented as automatically good.
- No live-market feed, external API, model download, server inference, data upload, trading action or financial advice is added.

## Next research gate

Evaluate a proper online multi-step calibration algorithm (such as AcMCP or a horizon-aware adaptive method) against this transparent baseline. That work must model delayed feedback and cross-horizon error dependence, preserve chronological evaluation, and report long-run versus local coverage separately. Do not claim a distribution-free guarantee unless the algorithm's assumptions and update protocol are implemented and tested exactly.

## Verification

- Unit tests cover 90% interval metadata, method/horizon metrics, empirical coverage, interval score, minimum calibration threshold and holdout leakage.
- Chromium browser QA checks interval summary/trace, JSON export and accessibility.
- TypeScript, full test suite, production build and built-server/API smoke checks are required before PR review.

## Current branch status

Implemented in the feature branch source and integrated into ML Workbench. Training-only residual calibration, minimum sample abstention, empirical holdout coverage, interval width and interval score are exposed with explicit non-conformal limitations. Automated tests cover calibration thresholds and holdout leakage. GitHub CI and browser acceptance passed on the current source snapshot; the feature is included in the isolated preview. No main merge or production deploy is performed.
