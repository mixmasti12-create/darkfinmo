# DarkFinMo Financial Intelligence and Prospective Forecast Learning

**Status:** the prospective journal and authenticated sync code are merged into `main` through PR #75. This branch adds time-safe rolling-prior and reliability-calibration diagnostics; the enhancements are not yet merged or deployed.
**Decision:** remove paper-order simulation as a primary user-facing feature. Use an immutable, prospective forecast journal to evaluate forecasts against later market observations.
**Scope:** evaluation metrics and scorecard presentation only. No provider permission, secret, production database, background worker, broker integration or Render setting is changed.

## 1. Product objective

A financial search should produce a complete, evidence-linked investigation rather than a chart or a simulated order ticket. The intended path is:

1. Resolve the instrument, exchange, currency and asset class.
2. Obtain permitted source data and preserve event time, retrieval time, interval, corporate-action treatment and use-rights status.
3. Analyse historical candles, volatility, trend, drawdown, corporate actions and fundamental disclosures where available.
4. Produce conditional bullish, base and bearish scenarios across explicit horizons.
5. Explain assumptions, probabilities where validated, risk, invalidation conditions and what evidence would change the conclusion.
6. Record eligible or experimental forecasts prospectively and score them only after their target outcomes are observed.

The current source code is not yet a validated global stock forecasting service. Market-provider rights gates and data coverage remain as currently configured. A CSV import is an evidence path, not live data.

## 2. Paper trading decision

Paper trading does not inherently train an AI. An order simulator records an action under assumptions about fills, fees, slippage and liquidity. Unless that action is linked to a frozen forecast, a later independently observed outcome and a scored evaluation, it is only a simulated transaction ledger.

Even when linked, it can bias the learning set toward cases where the model chose to trade, omit abstentions, and create false confidence from unrealistic execution assumptions. A strategy can appear profitable in a simulated account without demonstrating calibrated forecasting skill.

For this reason:

- Remove the Paper Trading tab and simulated order ticket from the primary website experience.
- Do not describe simulated returns, paper P&L or agent self-scores as AI learning or model skill.
- Keep existing paper-related source modules, database tables, migrations and historical records intact during this transition. They are not deleted or migrated by this change.
- Retain historical backtesting and Monte Carlo research as offline analytical tools, clearly identified as historical simulations rather than prospective evidence.
- Use a prospective forecast journal as the primary source of ongoing forecast-performance evidence.

## 3. Prospective shadow-forecast journal

The first implementation uses `src/forecast-learning.js` and the Forecast Learning tab in the existing Forecast Intelligence workspace.

### Forecast capture

After the user runs the existing multi-horizon decision-research engine, they can explicitly record its probability distributions for the current instrument and selected horizons. Each record stores:

- instrument, exchange, interval and as-of candle timestamp;
- reference close and horizon in bars;
- model version and research/validation eligibility status;
- UP, DOWN and HOLD probability distribution;
- transaction-cost assumption used to define outcome classes;
- declared source name/reference and corporate-action treatment;
- original dataset fingerprint where available;
- recording timestamp and pending/scored state.

The record is a **shadow forecast**. It does not execute an order, create an investment recommendation, or claim the model has passed its evaluation gates. Experimental probabilities can be tracked even when the research engine abstains; the original eligibility state remains visible and the record cannot promote a model.

### Outcome settlement

A later user import can settle a pending record only when all matching conditions hold:

- exact instrument and exchange identity;
- same declared candle interval;
- same source name and source reference;
- same corporate-action treatment;
- exact original as-of timestamp is present;
- the original reference close still matches within a strict numerical tolerance;
- the complete future horizon of candles exists.

The outcome is the close-to-close return from the original as-of candle to the candle exactly `horizonBars` later. The stored transaction-cost assumption is used to classify the outcome as UP, DOWN or HOLD. The outcome records the later candle timestamp, close, realised return, class and scoring timestamp.

The engine never silently substitutes a different source, interval, reference close or adjustment treatment. Incompatible records remain pending; changed reference candles are reported and not scored. Existing scored records are immutable and are not rescored when a later CSV is imported.

### Evaluation

For each scored record, the journal calculates:

- multiclass Brier score, averaged across UP/DOWN/HOLD classes;
- multiclass log loss;
- observed outcome counts by class.

Scorecards are grouped separately by model version, instrument, exchange, interval, source declaration, corporate-action treatment, dataset fingerprint and horizon. They must never pool different horizons or instruments into one headline score.

Scorecards compare every model forecast with both a fixed uniform three-class baseline and a time-aware rolling-prior baseline. For each forecast, the rolling prior uses up to the 50 most recent unique matured outcomes from the exact same instrument, exchange, interval, source declaration, dataset fingerprint, horizon and transaction-cost assumption. A prior outcome is eligible only when its target candle and settlement timestamp were both known before the later forecast was recorded. Multiple model versions forecasting the same origin count as one market observation; conflicting labels at one origin are excluded. Add-one smoothing yields a uniform prior when no eligible outcomes exist. The scorecard also reports ten equal-width reliability bins per class and a class-weighted expected calibration error (ECE). These diagnostics are descriptive only: they are not proof of profitability, calibration across every regime, statistical significance, or permission to promote the model. Scorecards remain separated by model, market/data identity, horizon and cost assumption.

The journal can store records locally or, when the signed-in user's Neon table exists, in that account's private cloud store. Migration 0006 is source-controlled and validated on an isolated Neon test project, but it is not installed on the production/default Neon branch. Production private sync therefore remains unavailable until a production migration and authenticated end-to-end verification are explicitly completed.

### Storage and privacy

- Unsynced forecasts are stored in account-partitioned browser-local storage and are exportable as JSON.
- Migration 0006 adds an account-owned `forecast_learning_records` table. The Forecast Learning screen has an explicit **Sync private account** action using the existing Neon Auth session and Data API.
- The table uses row-level security and the authenticated-user default for `user_id`; the client never supplies an owner ID.
- The original forecast JSON is immutable. The database permits only a user's own pending row to transition once to scored, and the settlement trigger checks the supplied outcome source against the original forecast source.
- Cloud records remain in cloud-only React state and are not written back into the shared browser-local journal. On sign-out they are removed from the visible in-memory state.
- Unsynced local journal storage is partitioned by the signed-in account ID; anonymous device records use a separate key. Account-specific local records are hidden after sign-out and restored only when that account signs in again.
- Cloud storage contains forecast probabilities, model/data identity and scored outcome metadata. Raw CSV candle arrays, credentials and browser files are not uploaded.
- Migration 0006 was applied and validated on the isolated, non-default Neon branch `darkfinmo-active-preview-2026-11-26`. The database accepted a mathematically valid settlement once and rejected a second settlement, changes to the frozen prediction, and a Brier score inconsistent with the probabilities. The validation rows were removed and the table is empty. The migration has **not** been applied to production or any default Neon branch.

## 4. How this improves the AI

The journal creates a prospective evaluation dataset that includes the forecast probabilities and the outcome that happened later. This is better evidence than paper P&L because it evaluates forecasts even when the model abstains or no trade would have been placed.

It enables a future model-improvement cycle:

1. Freeze model version, input cutoff, source identity, probabilities and horizon at forecast time.
2. Wait until the outcome is fully settled.
3. Score the unchanged forecast against the observed outcome and simple baselines.
4. Segment errors by asset, horizon, volatility regime and data source.
5. Form a falsifiable research question about a specific failure pattern.
6. Train a candidate only on information that was available before the candidate evaluation period.
7. Compare candidate and existing model on chronological, non-overlapping validation and a fresh untouched future holdout.
8. Promote only after all evidence and operational gates pass; retain rollback and per-version history.

The first implementation measures and stores prospective performance; **it does not automatically update weights or train a new model**. A journal is an evaluation instrument, not a training algorithm. Automated adaptation is a later phase and must use only matured records with temporal leakage controls.

The existing multi-horizon engine's minimum of 20 settled, non-overlapping UP, DOWN and HOLD outcomes per required evidence set remains unchanged. Existing uniform and rolling-prior evaluation gates must not be weakened. A scorecard with a small number of live/prospective outcomes is shown as early evidence, never as a validated model ranking.

## 5. Why chronological evaluation remains mandatory

Financial observations are ordered and often dependent. Randomly shuffling adjacent returns can leak future regime information and produce an unrealistic estimate of forecast performance. Validation must therefore use data ordered by time, with a gap or horizon-aware split when forward outcome windows overlap.

Use the mature forecast only after its complete future window has closed. A new model must be evaluated on later outcomes that were not used for model choice. Repeatedly inspecting a holdout and changing the model invalidates that holdout for the changed candidate.

Research basis:
- scikit-learn, [TimeSeriesSplit](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html): time-ordered splits avoid training on future observations and evaluating on past observations.
- Gneiting and Raftery, [Strictly Proper Scoring Rules, Prediction, and Estimation](https://sites.stat.washington.edu/raftery/Research/PDF/Gneiting2007jasa.pdf): proper scoring rules evaluate probabilistic forecasts against outcomes and reward honest probability assignments.

## 6. Website changes in this slice

- Rename the user-facing Trading Intelligence navigation item and workspace header to **Forecast Intelligence**.
- Replace the Paper Trading tab with **Forecast Learning**.
- Add explicit capture, maturity reconciliation, scorecards and JSON export.
- Make planner calculations depend on declared capital/risk inputs rather than an open paper account balance.
- Preserve existing scanner, strategy analysis, backtesting, Time Machine, investment planner, research evidence, decision-research report, library and deterministic council tools.
- Preserve existing navigation page IDs and route event contracts.

The underlying paper-order implementation and legacy data tables remain in the repository for compatibility in this slice, but their order-entry UI is no longer reachable through the workspace tabs. A later cleanup may remove obsolete client code after confirming no other module depends on it and after preserving any existing account records.

## 7. Remaining work

1. Run typecheck, all Node tests, production build and built-server smoke on this branch.
2. Apply migration 0006 to an isolated Neon validation branch, not the production/default branch, and test row-level security, owner isolation and one-time settlement with two test accounts.
3. Run the authenticated account-sync browser suite, including sign-out isolation and duplicate sync.
4. Collect enough prospective, source-verified outcomes to evaluate rolling-prior and calibration diagnostics by market regime, with non-overlapping chronological splits and the existing class minimums intact.
5. Extend Stock Intelligence v1 from source discovery into primary-source company and fundamental-data extraction, with issuer/filing timestamps, source provenance and reconciliation; do not present snippets as verified fundamentals.
6. Add permitted historical-data coverage and corporate-action verification per exchange; do not scrape restricted exchange pages or claim that public API access grants redistribution rights.
7. Build candidate forecast models only after prospective/historical benchmark evidence, interval calibration, chronological holdouts and data-use rights pass.
8. Build controlled self-improvement: isolated code branches, reproducible experiments, CI/security checks, preview deployment, release verification and rollback. The live model and financial safeguards cannot silently rewrite and deploy themselves.
9. Resolve the existing GitHub-to-Render source mismatch through a reviewed deployment change. Production auto-deploy and secrets remain unchanged in this branch.

## 8. Release boundary

This branch does not enable live prices, real-time quotes, validated investment forecasts, personalised investment advice, automatic model promotion, broker execution, new provider keys or any paid services. Migration 0006 is source-controlled but has not been applied to production or any default Neon branch. No production database or Render configuration has been changed. The journal remains a user-triggered evaluation tool built on experimental research probabilities; private account sync becomes available only after the migration is applied and validated in an isolated environment.
