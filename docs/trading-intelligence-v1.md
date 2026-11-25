# Trading Intelligence v1 — implementation and acceptance

Status: merged into GitHub `main` and deployed to the existing DarkFinMo preview on 2026-11-25. This is the v1 research and paper-trading release; it does not enable live market data or brokerage execution.

GitHub merge commit: `2d3cdd7258a99b78b6c2ed75172226a34c9b2d35` (PR [#36](https://github.com/mixmasti12-create/darkfinmo/pull/36))  
Lazy-load performance merge: `7b3218f2e2ef87da7e87652394faf3cd763321d0` (PR [#38](https://github.com/mixmasti12-create/darkfinmo/pull/38))  
Render preview: https://darkfinmo-preview.onrender.com  
Latest Render deploy: `dep-dc3ic0s0916s738sdogg` — `live`, completed 2026-11-25 18:17:30 UTC  
Deployment mirror commit: `1c783d450caf02778d584b5c6ed10d2a53d813f0` on GitLab branch `deploy/github-main-snapshot-2026-11-11`.

The latest GitHub-to-GitLab source sync matched all 147 tracked GitHub main file blobs; a GitLab-only historical snapshot note was preserved. GitHub remains the source of truth.

PR #38 defers the Trading Intelligence workspace until first navigation. Browser acceptance verifies the initial placeholder and a deferred JavaScript request on navigation. Render's measured initial entry is 579.80 KB (169.14 KB gzip), down from 661.88 KB (192.05 KB gzip); the separate Trading Intelligence asset is 84.16 KB (24.37 KB gzip). The generic app entry still triggers the Vite 500 KB warning.

## Deployment acceptance — 2026-11-25

- GitHub main merge: PR #36, commit `2d3cdd7258a99b78b6c2ed75172226a34c9b2d35`.
- GitHub typecheck/tests/build/built-server smoke: passed. Trading Intelligence browser acceptance: passed on the latest UI/engine code-changing commit.
- Render build: 237 tests passed, zero failed; Vite production build and built-server smoke passed.
- Render deploy: `dep-dc3i75rm8hqs73976f5g`, status `live`, completed 2026-11-25 18:07:06 UTC. App startup logs confirm the service is live; no error-level app logs were returned.
- The HTTP health-check path remains `/api/health`; the Render successful live deployment is the platform-level health acceptance. This environment could not independently fetch the health JSON body.
- The preview is deployed from the GitLab mirror branch because Render could not access the private GitHub repository through its Git-provider connection. The mirror content tree matched GitHub main at sync time. Automatic deploy remains disabled.
- Neon migration 0004 remains unapplied; available validation branches were archived. Use browser-local paper mode until a dedicated active isolated Neon branch is accepted.

## Product scope

Trading Intelligence is a DarkFinMo-native quantitative research and paper-trading workspace. It reuses the existing React/Vite application shell, account client and market-data policy boundaries.

### Data intake and provenance

- CSV accepts timestamp, open, high, low and close; symbol, exchange and volume are optional.
- Datetimes must include a timezone. Date-only values are interpreted as UTC midnight.
- Each instrument's rows must be strictly chronological. OHLC relationships and positive prices are validated before data is admitted.
- Import limits are 2 MiB and 100,000 rows.
- Data is labelled user_supplied_unverified. It is not a live quote, verified exchange feed or proof of display/redistribution rights.
- Intraday opening-range logic assumes the supplied session date and first three bars correspond to the instrument's exchange-local opening range. Use five-minute candles and exchange-local timestamp strings for the default 15-minute range.

### Scanner

The scanner checks the latest imported candle for:
- 20-bar high breakout
- 20-bar moving-average reclaim
- RSI-14 oversold bounce (Wilder smoothing)
- Bull-flag consolidation
- Opening-range breakout

A scan match is a rule match, not a trade recommendation. Instruments with insufficient history are identified rather than silently filled with invented values.

### Strategy Lab / Time Machine

- Long-only chronological backtest.
- Signal is evaluated on a completed candle; simulated entry is the next bar open.
- Stop distance uses the larger of 1.5 ATR and 0.5% of entry.
- Reward target defaults to 2R.
- Quantity is bounded by risk and notional caps.
- Fees and slippage are configurable basis points per side.
- If a bar touches stop and target, stop is assumed first. Gap-through-stop uses the bar open.
- The Time Machine performs deterministic moving-block resampling of completed trade returns. It reports return and drawdown distributions and loss-path frequency. It does not generate price paths, predict future returns or make 10,000 independent observations from 10,000 simulation paths.

The engine includes fixed-rule sequential walk-forward test folds and entry-time trend/relative-ATR regime grouping. This is descriptive out-of-sample evaluation, not parameter optimization. Intraday exchange-calendar correctness, continuously marked drawdown and broader regime validation remain outstanding.

### Entry and Exit Planner

- The entry evaluator checks the latest imported session for the first close above the 15-minute opening range or an explicit price level.
- Expiry bars mark old historical triggers as expired. The screen labels any trigger historical and states that import records do not independently prove candle closure or live market status.
- Exit planning supports ATR, opening-range low/midpoint, percentage or explicit price stops and a configurable target R multiple.

### Planner and Risk

The planner calculates quantity subject to:
- maximum loss per trade
- maximum position value
- available paper cash
- configurable fee and slippage assumptions
- lot / quantity step

The risk gate checks valid long entry/stop/target geometry, minimum reward/risk, the greater of user-entered and ledger-derived daily realized losses and entry counts, proposed stop risk, and simulated-only execution. Historical imported reference data is flagged as not-live rather than treated as a fresh market quote.

### Paper Trading

- Browser-local account is clearly labelled and persists only in that browser's local storage.
- The paper ledger automatically counts current-day simulated buy entries and net realized losses from its own fills. User-entered daily loss/trade counts may add activity outside this paper ledger; they cannot lower the ledger-derived values.
- Authenticated cloud accounts use the dedicated tables created by migration 0004, with account-owner RLS and an idempotency UUID per order.
- Simulated buys require a passing risk check, recalculated at the actual imported reference close, and sufficient cash.
- Sells may only reduce an existing paper position. Short selling is disabled.
- Fills apply configurable slippage and fees. Cash, average cost, realized P&L and marked open-position values are replayed from the append-only ledger.
- No broker adapter, live order API or actual exchange execution is included.

### News, company evidence and alerts

- Research links direct to public news search and official disclosure websites. Pages are opened by the user; the application does not scrape those pages or claim to have verified their contents.
- The user can save a source URL, title and personal notes. Database rows are restricted to user_supplied_unverified.
- Local alerts evaluate the most recent imported bars when a dataset is imported. They do not run in a worker, poll a live feed or send push notifications.
- Cloud alert persistence is available after migration 0004, but background delivery is a separate phase.

### Scientist Council

Six deterministic reviewers evaluate market scan coverage, input-data limits, backtest trades, simulation availability, risk status and source limitations. This is rule-based software, not an LLM. It cannot place or approve orders and cannot override risk controls.

## Database migration 0004

The migration creates:
- trading_paper_accounts
- trading_paper_orders
- trading_strategy_runs
- trading_alerts
- trading_research_evidence

Every table has user ownership, row-level security and a demo_only constraint. The paper-order state is constrained to simulated_filled; live broker states are not permitted.

Apply and inspect migration 0004 only on the isolated Neon validation branch. Do not apply it to Neon default/production. After isolated application, perform real authenticated browser acceptance using disposable test accounts, verify two-account isolation, duplicate-order rejection, cash/position reconciliation, alert/evidence saves and cleanup. Do not inspect real user data.

## Not included / acceptance still required

- No approved real-time equity or intraday provider. Existing display-rights checks remain unchanged.
- No automated news feed. Only direct source links and user-saved evidence.
- No exchange-calendar integration in v1. Intraday session boundaries still depend on supplied timestamps, so live exchange-session claims are not supported.
- Walk-forward evaluation and descriptive regime grouping are implemented with fixed strategy parameters; there is no parameter optimizer, statistical regime-significance claim or continuous-mark-to-market drawdown engine.
- No background alert worker or push/email notifications.
- No actual brokerage integration, real orders, margin, short selling or options.
- No production/default Neon migration.
- No Render deployment or service-setting modification.
- No physical-device browser acceptance.

## Version 1 scope boundary

The current Time Machine is a deterministic moving-block bootstrap of completed historical trade returns. It is not an intraday price-path simulator and must not be described as one. The v2 roadmap proposes a separately named historical price-path simulator, exchange-calendar service, event-driven portfolio backtester, multi-asset portfolio risk, and lifecycle paper execution. Those are future milestones, not v1 capabilities.

See [Trading Intelligence v2 master plan](trading-intelligence-v2-plan.md) for the dependency-ordered expansion roadmap.

## Validation

~~~sh
npm ci --include=dev --no-audit --no-fund
npm run typecheck
npm test
npm run build
npm run test:built
~~~

Browser acceptance should then verify import, scanner rules, strategy replay, seeded simulation reproducibility, planner blocks, local paper buy/sell, cloud account isolation on the validation branch, alert de-duplication, accessible mobile layout and zero horizontal overflow at narrow widths.

A successful GitHub CI run does not itself prove public market-provider access, live service cutover or production database readiness.
