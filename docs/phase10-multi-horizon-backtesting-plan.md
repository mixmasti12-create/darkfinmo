# Phase 10 — Multi-horizon Rolling-Origin Forecast Backtesting

Status: implemented and preview-verified. Full CI and browser workflow passed; the browser acceptance exercises forecast horizons and exports.

Date: 2026-11-11  
Branch: feat/phase10-multi-horizon-backtesting  
Base: feat/phase9-reproducibility-bundles @ 36a219ed

## Research basis

- Tashman-style rolling-origin evaluation is recommended for out-of-sample forecasting because a single fixed origin can overrepresent one phase of a series. The 2022 review *Forecast evaluation for data scientists: common pitfalls and best practices* discusses rolling-origin, expanding/sliding training windows and common leakage paths: https://doi.org/10.1007/s10618-022-00894-5
- Microsoft Learn describes rolling forecasts over several prediction windows, with context length, forecast horizon and origin step size as distinct parameters. It cautions that short test periods relative to the horizon make error estimates noisy: https://learn.microsoft.com/en-us/azure/machine-learning/concept-automl-forecasting-evaluation?view=azureml-api-2
- scikit-learn's leakage guidance reinforces splitting first and fitting preprocessing only on training data: https://scikit-learn.org/stable/common_pitfalls

## Current limitation found in source

ML Workbench forecasts only one step ahead. It advances the origin by one observation and immediately consumes the next actual value. This is valid for a one-step operational setting where each new actual is available, but it does not measure performance for a fixed multi-step forecast issued once and held for several periods. A pooled score also hides how errors change as the forecast horizon increases.

## Implemented design for this phase

- User can choose a fixed forecast horizon of 1, 3, 5 or 10 observations.
- The existing chronological 80/20 holdout is preserved.
- At each origin, naive, moving-average and drift baselines issue predictions for the selected horizon.
- Actual values inside a forecast window are not fed back into history until the next origin. The next origin advances by one full horizon, producing non-overlapping evaluation windows.
- All forecast methods use the same origins, actual values and horizon positions.
- Results include overall MAE/RMSE/MASE plus horizon-specific counts and metrics.
- The UI exposes origin, horizon and target row in prediction records so the evaluation can be audited.
- The result warns when the test period yields too few origins and when the final window is partial.
- Horizon metrics are descriptive test results, not independent observations; overlapping windows are avoided in this phase.

## Safeguards

- Input time order is validated; the app never silently sorts rows.
- Only information before each origin is used to produce that origin's forecast.
- No future actual inside a multi-step window is used to update the same window's predictions.
- MASE scale is computed from the initial training segment only.
- Naive, moving-average and drift baselines remain visible.
- No model promotion, trading recommendation, price target or profitability claim is made.
- This remains a classical baseline benchmark, not a neural or generative forecasting model.

## Tests

- Horizon 1 preserves the existing one-step behavior.
- Horizon 3/5/10 produces consistent origins and horizon-specific sample counts.
- Same-origin naive and moving-average forecasts remain fixed across the window; drift advances by lead time.
- The next origin may consume actual observations from the previous completed window.
- Partial final windows are handled and reported.
- Invalid horizon values are rejected.
- Timestamp order checks and baseline comparisons continue to pass.
- Browser smoke verifies horizon selection, horizon-specific metrics, prediction-origin labels, export and mobile accessibility.

## Current branch status

Implemented in the feature branch source and integrated into ML Workbench. The UI exposes 1-, 3-, 5- and 10-step horizons, horizon-specific error metrics and fixed non-overlapping rolling-origin windows. Automated tests cover fixed-history windows, short final windows, invalid horizons and baseline comparisons. GitHub CI and browser acceptance passed on the current source snapshot; the feature is included in the isolated preview. No main merge or production deploy is performed.
