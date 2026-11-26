# Multi-horizon decision research v1

## Purpose

This phase adds a locally computed research candidate for 1-, 5- and 20-bar horizons on imported OHLCV data. It is not the production forecast endpoint and does not fetch, scrape or invent prices.

## Method

- Classify each completed bar using the existing trend and relative-ATR regime labels.
- Construct forward close-to-close return observations only where the target bar exists.
- At each rolling validation origin, train only on historical outcomes whose target bar had already completed by that origin. The conditional candidate uses earlier observations from the same regime; the benchmark uses the unconditional prior base rate.
- Score whether a return exceeds the configured round-trip cost assumption with a Brier score. Compare the model and base-rate benchmark on identical validation origins.
- Report the current regime analogue distribution: sample count, up/down/flat frequencies, mean/median net return and 5th/95th percentile net returns.
- Record the last imported bar timestamp separately from the calculation timestamp.

## Decision gate

A horizon returns ABSTAIN unless it has the configured minimum analogue count, required rolling out-of-sample predictions and a lower Brier score than the prior base-rate benchmark. Only then may it display a research-only BUY, HOLD or SELL stance. This is a minimum research gate, not statistical proof, a calibrated probability guarantee or production model promotion.

## Data and limitations

- Input is user-supplied CSV OHLCV labelled user_supplied_unverified.
- Horizons are bar counts, not calendar days; duration depends on the dataset interval.
- Transaction costs are configurable assumptions. Taxes, market impact, borrow costs, variable slippage, gaps and liquidity are not fully modeled.
- Historical regime analogues may fail after structural breaks or new information.
- Brier score combines calibration, discrimination and outcome uncertainty; a lower score alone is not a calibration certificate.
- The report cannot override separate deterministic risk checks. No brokerage execution is available.

## Research references

- scikit-learn time-series validation guidance: https://scikit-learn.org/stable/modules/cross_validation.html
- TimeSeriesSplit documentation: https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html
- Probability calibration and Brier score: https://scikit-learn.org/stable/modules/calibration.html
