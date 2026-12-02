# DarkFinMo Trading Intelligence v2 — master implementation plan

**Status:** approved development direction; implementation is staged behind v1 acceptance and release gates.  
**Base implementation:** `feat/trading-intelligence-v1` and PR #36.  
**Product:** India-first quantitative research and paper-trading platform, designed for additional markets without assuming their calendars, data rights or execution rules are interchangeable.

## Product thesis

DarkFinMo is not a collection of buy/sell signal widgets. It is an evidence-driven quantitative research and execution-simulation system. It must establish the identity and quality of the data, make every strategy and simulation reproducible, test strategies out of sample with realistic execution assumptions, enforce risk independently from AI, and maintain a reconciled paper ledger.

The core operating rule is:

1. Data is validated before it is analysed.
2. Research claims cite the dataset, source and method.
3. Strategies are tested before they are ranked.
4. Simulation outputs are distinguished from historical facts and forecasts.
5. Risk is enforced independently of the research/AI layer.
6. Paper execution is reconciled through an append-only ledger.
7. Broker connectivity is a later, separately reviewed product.

## Release boundaries

### Release 1 — Quant research and paper trading
- User-supplied OHLCV import with explicit provenance limitations.
- Instrument/exchange identity and validated session metadata.
- Rule-based scanner, trade planner and strategy registry.
- Reproducible chronological backtesting, costs and walk-forward evaluation.
- Distinct trade-return bootstrap and intraday price-path simulation reports.
- Trade and portfolio risk checks.
- Persistent paper-only order/fill ledger.
- Research evidence and deterministic Scientist Council.
- Mobile-accessible, tested web workspace.

### Release 2 — Approved market feeds and background monitoring
- Provider adapters only after terms, entitlement, quotas, currency, timestamp and display/use rights are confirmed.
- Live/delayed status and stale-data fail-closed behaviour.
- Exchange calendars, corporate actions and completed-candle processing.
- Background workers, alert delivery, provider-health monitoring and recovery.
- No exchange website scraping or assumption that a public endpoint grants data rights.

### Release 3 — Brokerage connectivity assessment
- Broker-specific integration and authentication.
- Broker order-state and fill reconciliation.
- Exchange/broker algorithmic-trading requirements and compliance review.
- Separate user authorisation and operational controls.
- Real execution remains disabled until those gates are independently satisfied.

## Target architecture

### Shared domain foundation
- Instrument master with stable internal IDs, exchange, symbol, asset type, currency, tick size, lot/quantity step, status and corporate-action metadata.
- Exchange calendar service with normal sessions, holidays, early closes, auctions and special sessions.
- Canonical OHLCV and quote contracts with event time, retrieval time, receipt time, validation time, completion status, interval, source, quality and use-rights status.
- Immutable dataset version/hash and reproducible experiment manifest.
- Explicit separation of source verification, data quality and data-use permissions.

### Market intelligence
- Multi-instrument scanner, technical strategy registry and configurable filters.
- Relative strength, trend, volatility, volume expansion, range breakout, mean reversion, gap, breadth and sector research.
- Candidate explanations with triggering inputs, missing history, invalidations and source limitations.
- A match score is not a calibrated probability of profit.

### Strategy and planning
- Versioned strategy definitions and parameter schemas.
- Completed-bar entry triggers, expiry, invalidation, market-session controls and multi-timeframe checks.
- Stops and targets derived from ATR, structure, opening range, percentage or explicit levels.
- Position sizing using risk budget, cash, fees, slippage, tick size, lot size and concentration constraints.

### Quantitative research
- Event-driven portfolio backtester with a shared cash/equity ledger.
- Next-observable-bar execution, conservative same-bar ambiguity, gap-aware stops and configurable spread/slippage/fees.
- Corporate actions, missing bars, halts, liquidity limits and partial fills represented or explicitly excluded.
- Chronological train/validation/test boundaries, anchored or rolling walk-forward evaluation and an untouched final holdout.
- Baselines, parameter-count disclosure, multiple-testing/selection-bias warnings and uncertainty intervals.
- Continuous mark-to-market equity/drawdown and benchmark comparisons.

### Simulation laboratory
Keep three methods distinct and separately labelled:
1. Trade-sequence moving-block bootstrap: resamples completed backtest trade returns and measures sequence/drawdown sensitivity.
2. Historical price-path simulation: samples time-aware historical intraday returns/bar shapes by regime to create synthetic price paths and evaluates entry/stop/target paths.
3. Stress scenarios: explicit gaps, volatility expansion, spread widening, costs, partial fills, missing data, halts, correlated losses and liquidity shocks.

All simulations record seed, data pool, sampling method, block/window, regime filter, engine version, source sample size and confidence/limitations. Number of simulation paths is not described as the number of independent historical observations.

### Risk intelligence
- Individual order risk, position risk and total portfolio heat.
- Daily realised and unrealised loss, maximum drawdown, exposure, concentration, correlation and liquidity checks.
- Instrument eligibility and market-session checks.
- Independent server/database enforcement and complete risk decision record.
- Risk restrictions block new entries but do not block legitimate position-reducing exits.
- AI cannot bypass or approve a failed deterministic risk decision.

### Paper execution and ledger
- Account, order, fill, ledger event, position snapshot, risk decision, audit event and journal records.
- Order lifecycle: created, validated, accepted, partially filled, filled, cancelled, rejected and expired.
- Append-only accounting events with deterministic replay and reconciliation.
- Idempotent client order IDs and database-side cash/inventory/ownership controls.
- Accurate cash, average cost, realised/unrealised P&L, fees and slippage.
- Currency-aware accounts and explicit quantity/lot rules.
- Background paper monitoring only after feed and calendar dependencies are accepted.

### Research intelligence and Scientist Council
- Source-linked company disclosures, earnings and news with publisher, event/publication/retrieval timestamps and verification status.
- Financial statement analysis with reporting-period and unit controls.
- Deterministic specialist checks remain authoritative for arithmetic and safety.
- Optional LLM research layer may summarise, compare and propose experiments, but must cite evidence, state uncertainty and cannot invent metrics, modify production strategies or override risk.
- Preserve disagreement and provenance in consolidated research reports.

## Dependency-ordered phases and acceptance gates

### Phase 0 — Stabilise v1
Deliver: fix browser selector/acceptance issues, reconcile docs, audit calculations and migration 0004, split large engine/UI bundles, retest mobile/accessibility and update release notes.
Exit: typecheck, complete unit tests, build, built-server smoke, full browser workflow, no uncaught errors and no serious accessibility violations.

### Phase 1 — Data foundation

**Status: instrument/exchange master, canonical dataset manifests, declaration hashing, user-supplied split/dividend transformations, partial holiday calendars and published special-session windows are implemented; Phase 1 exit remains in progress.**

Implemented:
- Versioned instrument master with venue-scoped stable IDs, explicit metadata provenance and nullable tick/lot/quantity increments.
- Reference exchange master for NSE/BSE cash equity and Nasdaq/NYSE/NYSE Arca core-equity sessions with source URLs and IANA timezones. NYSE Arca additionally exposes the published 23/5 schedule reference effective 2026-12-06; the core-session evaluator is unchanged.
- Weekday/regular-session window evaluator with IANA daylight-saving support.
- Version-controlled holiday/early-close calendars for NSE Capital Market 2026, BSE equity/equity-derivatives 2026, Nasdaq 2026 and NYSE/NYSE Arca 2026–2028, with per-venue/year source metadata and explicit uncovered states. NYSE Arca's RM-26-08 extended-hours timetable is a separate dated reference, not part of executable session evaluation.
- Separate NSE Commodity Derivatives 2026 session calendar with morning/evening holiday status, the 15 January morning-only election amendment, category-dependent evening closes, and a Muhurat-hours-pending state.
- Additional 15 January 2026 Maharashtra municipal-election closures recorded independently for NSE and BSE, with per-notice source provenance.
- Later NSE CMTR/76941 and BSE Notice 20261019-9 Muhurat 2026 cash-equity schedules represented as special Sunday sessions: 14:20–15:30 IST for non-CAS continuous trading; separate CAS closing-auction metadata is retained. NSE F&O's later 15:40 close is not applied to cash equity.
- Session API distinguishes regular weekday hours from timed special sessions and still does not claim live market confirmation.
- API routes for filtered instrument reference data, exchange metadata, calendar coverage/date lookup, exchange-local session context and a separate exchange-segment session calendar API.
- Explicit safeguards: no current listing/provider verification implied, no calendar borrowing between venues, no fabricated prices, and no inference that a schedule-window match proves the market is open.

See [Phase 1 instrument/exchange implementation details](phase1-instrument-exchange-foundation.md), [equity exchange calendar coverage](phase1-exchange-holiday-calendars.md) and [NSE Commodity Derivatives session calendar](phase1-nse-commodity-session-calendar.md).

**Implemented data-manifest slice:** `market-dataset.mjs` computes a versioned SHA-256 hash across every normalized OHLCV row, declared interval and declared adjustment treatment. It rejects duplicate/non-chronological rows and invalid timestamps/OHLC/volume, requires strong Web Crypto SHA-256, and attaches bounded metadata with explicit user-supplied/unverified provenance. Saved strategy runs use the full content hash for the exact selected instrument series and store a summary manifest without raw bars. See [Phase 1 canonical dataset manifest details](phase1-canonical-dataset-manifests.md). Reference matches do not verify a listing, provider or data-use rights.

**Implemented adjustment treatment extension (PR #41):** Manifest canonicalization v2 includes a user-declared corporate-action treatment in the SHA-256 input, defaulting to `unknown_unverified`. Explicit labels are retained as `user_declared_unverified`; they do not transform bars or verify corporate-action treatment.

**Implemented user-supplied transformation slice (PR pending):** `market-corporate-actions.mjs` applies explicit split and cash-dividend events to raw imported bars. Split adjustment scales pre-ex-date OHLC and volume using the declared share ratio; cash-dividend adjustment scales pre-ex-date OHLC by `(previousClose - dividendPerShare) / previousClose`, requiring an exact latest previous close from the imported series. Event source name/reference, factors, affected row count and formula are retained as `user_supplied_unverified`; no source is fetched or verified. Multiple events on one instrument/ex-date are rejected. Cash-dividend price adjustment is not a total-return portfolio simulation and does not book dividend cash. Manifest v3 hashes the adjusted bars together with the event declarations. See [corporate-action adjustment details](phase1-corporate-action-adjustments.md).

Still required before Phase 1 can be accepted:
- Provider/exchange source ingestion and independently verified instrument reference data.
- Canonical OHLCV contracts integrated end-to-end with instrument IDs and data-quality provenance, including import/backtest status and quality checks.
- Additional official calendar years and segments: BSE non-equity segments, BSE 2027 and NSE 2027, plus any further venue/year coverage only when official source schedules are published and verified. No inferred calendar dates.
- Official commodity-session year coverage beyond NSE Commodity Derivatives 2026, including BSE commodity and other NSE/BSE derivatives segments; session schedules must remain segment-specific.
- Comprehensive special-session hours, ad-hoc closure notices, halts, suspensions and auction eligibility/calendar data with source/version coverage.
- Independently verified issuer/exchange corporate-action event data and audited source verification; the current split/dividend calculator only transforms explicit user-supplied/unverified inputs. Additional corporate-action types, same-day multi-event sequencing, tick/lot rounding and portfolio dividend cash accounting remain unimplemented.
- Fixture coverage for missing/duplicate/invalid bars, adjusted/unadjusted source states, all supported calendar/special-session boundaries and reproducible dataset hashes.

Exit: tests must cover timezone/DST/session boundaries, holiday and early-close closures, special sessions, missing/duplicate/invalid bars, adjustment status and canonical import hashes across declared adjustment states; every source and coverage gap must be explicit.

### Phase 2 — Scanner 2.0
Deliver: strategy registry, multi-market candidate scans, configurable parameters, quality gates and explainable findings.
Exit: independent rule fixtures, insufficient-history outcomes, deterministic results and no unsupported live-price claims.

### Phase 3 — Planning
Deliver: robust entry/exit/expiry/invalidation and instrument-aware sizing.
Exit: completed-bar, tick/lot rounding, gap, stale-data and exchange-session edge tests.

### Phase 4 — Portfolio backtester
Deliver: event-driven multi-instrument execution and accounting.
Exit: accounting reconciliation, realistic costs, look-ahead/leakage tests, cash/exposure constraints, corporate-action policy and benchmark comparison.

### Phase 5 — Research validation and Time Machine
Deliver: walk-forward and final holdout, return bootstrap, intraday path simulation and stress scenarios.
Exit: reproducibility, correct separation of observed/simulated data, sample-size disclosures, seed stability and no future-data leakage.

**Implemented validation slices (v2/v4):** the regime-analogue multi-horizon evaluator advances training and validation origins by the forecast horizon, so forward-return outcome windows do not overlap. Training labels enter only after their target bars close. UP, DOWN and HOLD each require at least 20 settled observations in the required training, validation and final-holdout evidence sets; caller options cannot reduce the floor. The candidate must beat both uniform and rolling-prior baselines on Brier score and log loss in validation and in the frozen final holdout. The final holdout uses a fixed pre-holdout training pool and the report records the cutoff. A user-declared complete trial count is required before a directional research stance can be eligible. Reports explicitly do not calculate DSR/PBO because the full comparable trial-return matrix is not available. All decision reports remain bound to the canonical dataset v4 SHA-256 manifest; source and rights declarations remain unverified.

This is not Phase 5 completion. The trial inventory is self-declared and is not an independent audit; displayed holdout results can be overused, which invalidates that holdout for strategy changes. An auditable trial-return ledger, defensible DSR/PBO calculations, event-driven portfolio backtester, realistic cost/market-impact model, independent trade-sequence bootstrap, intraday path simulation and stress scenarios remain outstanding. See [multi-horizon decision research v2](multi-horizon-decision-research-v2.md) and [v4](multi-horizon-decision-research-v4.md).

### Phase 6 — Portfolio risk
Deliver: account/position/sector/correlation/exposure/drawdown rules and server-side risk decisions.
Exit: adversarial and concurrent-order tests proving hard limits cannot be bypassed and exits remain possible.

### Phase 7 — Paper execution 2.0
Deliver: order/fill lifecycle, append-only ledger and reconciliation.
Exit: order idempotency, partial fill/cancel/reject, race/cash/inventory isolation and exact ledger replay.

### Phase 8 — Approved data feeds and monitoring
Deliver: licensed providers, entitlement-aware source adapters, background ingestion and alerts.
Exit: written/provider terms evidence, quota/load tests, heartbeat/staleness recovery and operational monitoring.

### Phase 9 — Financial and event research
Deliver: source-linked news, disclosures, earnings and fundamental analysis.
Exit: publication-time correctness, duplication handling, source validation and period/unit reconciliation.

### Phase 10 — AI Scientist Council
Deliver: evidence-backed LLM support alongside deterministic reviewers, experiment registry and disagreement-aware reporting.
Exit: source citation tests, hallucination/unsupported-claim checks, no execution privilege and risk isolation.

### Phase 11 — Product and operational hardening
Deliver: mobile usability, performance/code splitting, accessibility, security review, backups/recovery, audit and release automation.
Exit: supported browser tests, production build and API smoke, dependency/security review, restore drill, observability and release runbook.

### Phase 12 — Broker/compliance assessment
Deliver: broker requirements, API integration design, regulatory review and operational controls.
Exit: separate explicit approval and documented evidence. This phase is not part of the paper-trading release.

## Persistence and deployment rules

- Migration 0004 must be reviewed and tested only on the isolated Neon validation branch first.
- Never apply migrations to Neon default/production just because the page is being deployed.
- Run disposable-account RLS tests with two independent accounts; verify order idempotency, cash, positions, alerts/evidence, cleanup and aggregate counts.
- Keep the established production/live service untouched until the preview is accepted.
- For the first website release, deploy the merged application to the explicitly isolated DarkFinMo preview service.
- Confirm Render source repository, branch, build command, start command, health-check path, exact deploy commit, and health response.
- Keep auto-deploy off for the first controlled cutover, then decide whether to enable deploy-after-CI.
- A Render trigger acknowledgement is not a live deployment; wait for status `live`, verify HTTP health and a browser workflow against the actual deployed URL.
- Do not claim live market data, production authentication/persistence, AI autonomy or real brokerage capability unless independently accepted.

## Current known v1 limitations

- CSV import is user-supplied and unverified; no approved real-time equity/intraday provider is connected.
- Exchange calendar and corporate-action engine are not part of v1.
- Current walk-forward uses fixed strategy parameters; no optimizer or significance claim.
- Current moving-block bootstrap resamples trade returns; it is not price-path simulation.
- Current regime classification is descriptive heuristic grouping.
- Alerts are local/import-triggered; no background delivery.
- Paper orders are simulated only. The current v1 immediate-fill model is not a full broker order lifecycle.
- Scientist Council is deterministic rule-based software, not a connected multi-agent LLM.
- Production/default Neon migration is not approved.
- Live brokerage execution is not implemented.

## Definition of done

A phase is complete only when implementation, automated tests, browser or API acceptance, security/data-policy boundaries, documentation and the relevant deployed state all agree. Any unavailable provider permission, credential or service setting remains explicitly blocked; it is not replaced with a guessed source or a claim of completion.


### 2026-11-27 — compound instrument identity

The CSV import, scanner, selected backtest series, browser-local alerts and paper portfolio now isolate instruments by normalized symbol plus exchange. This prevents a same-ticker listing on NSE and BSE from being merged into one chronology or paper position. The import and scanner expose stable compound keys; source/listing authenticity remains unverified. Venue-specific alerts are not saved to the current ticker-only cloud-alert table. See the Phase 1 canonical dataset-manifest documentation.


### 2026-11-27 — database paper-ledger exchange isolation

A new forward migration, `0005_paper_ledger_exchange_identity.sql`, updates the paper-order trigger to check sell inventory by account, user, ticker and null-safe exchange equality. This aligns the database trigger with the exchange-aware client ledger so an NSE buy cannot fund a BSE sell, nor vice versa. An account/instrument index supports the exact inventory lookup. Historical migration `0004` remains unchanged. The migration source and static regression test were updated only; migration `0005` has not been applied and no live database was altered.


### 2026-11-27 — import interval provenance

Trading Intelligence now captures an optional bar interval at CSV import. Blank is retained as `not_declared`; user-entered values are tagged `user_declared_unverified` and included in both backtest and decision-research canonical dataset hashes. The UI does not infer frequency from timestamp spacing and resets the declaration on a new import. This records the user's asserted dataset cadence without treating it as verified source metadata.


### 2026-11-27 — downstream exchange identity regression coverage

Canonical dataset manifests now have explicit regression coverage for interleaved rows of the same ticker on NSE and BSE, independent per-listing chronology/counts, and venue-sensitive content hashes. Corporate-action tests prove that a split entered for NSE does not transform the same ticker's BSE observations. The Trading Intelligence paper-storage status now states that migrations 0004 and 0005 are required in order; migration 0005 remains unapplied to the live database.

### 2026-11-27 — official 2027 calendar recheck

NYSE / NYSE Arca 2027 schedule remains covered. No exact, verifiable 2027 schedule could be retrieved from the official NSE, BSE or Nasdaq pages reviewed in this pass; those venue/year combinations remain uncovered and are not inferred from another exchange.


### 2026-11-27 — browser-local instrument reference catalogue

Market Research has a local-only import for NSE/BSE/Nasdaq/NYSE/NYSE Arca reference files. It parses NSE CSV, BSE Scrip Master fields and Nasdaq pipe-delimited directory files, preserves BSE Scrip Code separately from Instrument Code, filters Nasdaq other-listed rows by selected venue, and creates a SHA-256 fingerprint. Source, listing and rights states remain unverified; the file is not uploaded, saved or used as a price/forecast/trading input. See [Phase 1 exchange foundation](phase1-instrument-exchange-foundation.md).
