# ML Workbench v1 — research and implementation plan

Research date: 2026-11-09

## Research reviewed

Six targeted searches (30 result slots) were followed by direct review of seven authoritative sources:

- Scikit-learn TimeSeriesSplit: https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html — chronological folds, expanding training windows, and the need to keep test periods in the future.
- Scikit-learn common pitfalls: https://scikit-learn.org/stable/common_pitfalls.html — leakage prevention; fit preprocessing on training data and only transform held-out data.
- Scikit-learn model evaluation: https://scikit-learn.org/stable/modules/model_evaluation.html — regression/classification metrics, confusion matrices, probability scores, and metric limitations.
- Forecasting: Principles and Practice, forecast accuracy: https://otexts.com/fpp3/accuracy.html — naive baselines and scale-dependent/scale-free forecast errors.
- Forecasting: Principles and Practice, time-series cross-validation: https://otexts.com/fpp3/tscv.html — rolling forecasting origin and evaluation that uses only prior observations.
- Hyndman time-series cross-validation: https://robjhyndman.com/hyndsight/tscv/ — rolling-origin evaluation for forecast accuracy.
- Gneiting, Balabdaoui and Raftery (2007): https://academic.oup.com/jrsssb/article/69/2/243/7109375 — calibration, sharpness and proper scoring rules for probabilistic predictions.
- MLflow Tracking: https://mlflow.org/docs/latest/tracking/ — experiment parameters, metrics, run metadata and artifact lineage.
- Government of Canada scientific method: https://science.gc.ca/site/science/en/office-chief-science-advisor/scientific-integrity/resources-and-tools-effective-science-advice/science-shorts-2-scientific-method — hypotheses, testing, analysis and replication.

## Product boundary

ML Workbench is a local, transparent model-evaluation tool. It is not an investment recommendation engine and does not claim that a model is profitable, generally predictive, or scientifically validated. It makes no network calls and stores no dataset or experiment in browser/server storage. The current dataset and last experiment remain in page memory only.

## Tasks and models

### Regression

- Target: numeric column.
- Features: user-selected numeric columns only.
- Candidate: ridge linear regression with a small fixed L2 penalty.
- Baseline: training-set mean predictor.
- Metrics: MAE, RMSE and R-squared.
- Fit feature means/scales and imputation values on training rows only; apply those exact values to the test rows.
- Mark whether the candidate beats the baseline on the selected holdout metric. Never describe a lower error as proof of generalization.

### Classification

- Target: categorical, boolean, or user-selected discrete column.
- Candidate: multinomial softmax logistic regression.
- Baseline: Laplace-smoothed majority-class predictor.
- Metrics: accuracy, balanced accuracy, macro F1, log loss, multiclass Brier score, and confusion matrix.
- Limit v1 to at most eight classes. Report classes absent from training and small-sample warnings.

### Time-series forecast

- Target: numeric series; rows must already be in time order.
- Optional time column is checked for monotonic ordering; rows are never silently reordered.
- Evaluation: one-step-ahead rolling forecasting origin. Each forecast uses only values observed before that forecast; after an observation settles, it may be used for the next one-step forecast.
- Methods: last-value naive, trailing five-observation mean, and drift.
- Metrics: MAE, RMSE and MASE, with MASE scale computed from training-only naive errors.
- This is not a multi-step future forecast and is not a substitute for a longer rolling backtest.

## Split and leakage controls

- Chronological 80/20 holdout is the default and preserves row order.
- Seeded random 80/20 split is available only with a warning that rows must be independent and identically distributed; classification uses stratification.
- Minimum 20 usable target rows, at least 10 training rows and at least 5 test rows.
- Preprocessing statistics are calculated from training rows only. Test labels are never used to fit model weights or feature transforms.
- Repeatedly changing targets/features after inspecting the holdout can overfit the holdout. The UI must state this limitation.
- No hyperparameter search or automatic model selection in v1.

## Resource limits

- Maximum 5,000 usable rows.
- Maximum 10 selected numeric features.
- Maximum 8 classification classes.
- Logistic regression uses fixed, bounded iterations; model execution occurs in a Web Worker.
- Unsupported or too-small datasets produce a clear explanation rather than a fabricated score.

## Experiment provenance

Each completed run records in memory and exports: source filename, row/column counts, target, selected features, task, split method, fixed seed, model name, fixed hyperparameters, train/test counts, excluded target rows, metrics, warnings and run timestamp. Raw rows are not included in the experiment export.

## Implementation modules

- dataset-session.ts — in-memory handoff from Data Studio.
- experiment-session.ts — in-memory latest-run record for the Scientist Lab.
- ml-engine.js — bounded split, train-only preprocessing, regression, classification and rolling-origin forecast algorithms.
- ml-workbench.worker.ts — off-main-thread model execution.
- ml-workbench.tsx / ml-workbench.css — model controls, metrics, baseline comparison and prediction tables.
- scripts/ml-engine.test.mjs — numerical correctness, leakage, deterministic split, baselines, limits and forecast-origin tests.

## Acceptance tests

1. Regression: exact synthetic linear signal; ridge model should beat the training-mean baseline on a chronological holdout.
2. Leakage: test-set extremes must not affect preprocessing means/scales.
3. Classification: separable two-class and multi-class examples; confusion matrix and probability metrics are finite.
4. Baselines: majority and mean baseline metrics are computed from training data only.
5. Random split: fixed seed yields identical train/test membership and stratification preserves train examples for each class where possible.
6. Forecast: linear trend is forecast correctly by drift; first test prediction uses only training history; MASE denominator uses training-only differences.
7. Guardrails: too few rows, too many features/classes, constant target, unseen test class and non-monotonic time column produce explicit warnings/errors.
8. Browser: import in Data Studio, switch to ML Workbench without re-uploading, run regression/classification/forecast, inspect predictions, scan both pages with axe WCAG 2.1 AA, check mobile layout, and verify no network upload or persistent storage.

## Next stage

Scientist Lab will consume Data Studio evidence and ML Workbench run metadata to generate a reproducible, evidence-linked research report. It may suggest hypotheses and follow-up tests, but it must distinguish observations from hypotheses, flag multiple comparisons, avoid causal claims, and never claim independent replication when none occurred.
