# DarkFinMo — AI Scientist & Data Intelligence Workspace

## Live beta — 27 November 2026

## Experimental Independent Entity Core

DarkFinMo's Scientist Lab now includes an experimental autonomous research entity. When explicitly started by the user, it can observe selected read-only DarkFinMo capability endpoints, generate its own research objectives, select and execute a small allowlisted action, preserve local memory, and decide when no useful task is available. The entity is part of DarkFinMo; it is not a separate product or repository.

- State, goal history and memory are saved in IndexedDB in the current browser profile. They are not uploaded or synced across devices.
- An optional Ollama connection can provide model-based goal proposals from a model running on the user's own computer. The browser connects only to the loopback address `127.0.0.1:11434`; the local Ollama service must allow the exact website origin. Do not use wildcard CORS origins.
- If no local model is available, the entity uses a deterministic fallback. That fallback is not generative reasoning or evidence of learning.
- Its current action allowlist is limited to read-only platform checks, local model availability checks, free public AI-related research search, and memory reflection. It cannot run shell commands, edit source code, access private account records, trade, change permissions, or deploy.
- It cycles about every three minutes while the page is visible. It is not an always-on server worker; pausing the page or closing the browser suspends operation.
- Each completed or blocked objective creates an operational learning record. The entity tracks evidence yield, source diversity and blocked actions, then uses that history when ranking later objectives. This is a tool-availability/productivity signal, not scientific accuracy or truth.
- During reflection, the local model may propose provisional world-model hypotheses, but every hypothesis must cite memory IDs that already exist. Unknown IDs are rejected; conflicting evidence is retained as contested; non-conflicting claims remain marked as needing corroboration. The model cannot verify its own claims.
- Retrieved snippets are stored as unverified research leads, not established facts. This experimental feature does not establish consciousness, independent scientific discovery, investment skill, or profitability.

The deterministic Scientist Council remains a separate evidence-review component. Its model-evaluation baselines and promotion safeguards are unchanged.

**Public website:** https://darkfinmo-production.onrender.com

This is the dedicated free-tier DarkFinMo production beta, using its own Neon project/database/Auth branch. Render service: `darkfinmo-production` (`srv-dc4l60e1egvs738s0r2g`). The latest active deployment is `dep-dc4qbgnhud4s73e87pm0`, reported `live` at 2026-11-27 15:47:56 UTC; its GitLab mirror commit is `a88c80cd77dab4ea01ce4c58b7016c8660eae8d7` (`sync: add local NSE and BSE issuer filing importer from GitHub main`), corresponding to GitHub `main` commit `fab26be4654df4a2d9d4fb01143080e4270657ce` (PR #88). The previous release `dep-dc4pkjdg1s2s73fbqr9g` introduced the evidence-first Overview as the actual first screen. GitHub CI run `46027327478` and browser acceptance run `46027327552` passed on the #88 source. Render's active production build ran 428 tests with zero failures, then completed the Vite build and built-server smoke checks. The live release includes the user-controlled browser-local NSE/BSE XBRL instance XML and normalized facts CSV importer; imported facts remain unmapped and cannot feed scenarios, forecasts or investment plans. The service remains connected to the GitLab mirror branch `deploy/github-main-snapshot-2026-11-11` with automatic deploy disabled; later source changes require a reviewed mirror sync and explicit Render deploy.

- PR #79 merged in `07422073a070771f7adcfd33d977411135a68bee`. Its head passed TypeScript, the full automated test/smoke suite, production build and built-server/API checks (run `46011817066`), plus browser acceptance for Stock Intelligence annual fundamentals, mobile scrolling and account-isolation checks (run `46011811104`).
- Latest browser acceptance passed for PR #79 head `046b3fd641ad70e78317cf93c4d19bb446b66d1d`: https://github.com/mixmasti12-create/darkfinmo/actions/runs/46011811104. It includes the SEC fundamentals table, SEC filing links, 390px mobile table scrolling, existing Forecast Intelligence and accessibility checks, and mock-auth account isolation. This is browser emulation, not a physical-device Android/iOS test.
- Private account-data export is implemented in the signed-in account panel and passed a two-account browser download/isolation test: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45988303754. It exports the 13 account-owned public tables through the current RLS-protected session, removes `user_id`, enforces a 500-row/table and 20 MiB total ceiling, and refuses incomplete/oversized exports. It deliberately excludes Neon Auth credentials/sessions and browser-local data. This is a portable JSON export, **not** a restorable database backup; an import/restore workflow and full Neon backup remain outstanding.
- PR #84 (`f760b624f73079a3a02597b26454e962ad5c5331`) replaced the simulated finance overview and user-facing Paper Trading Arena with an evidence-first research workspace, direct search links when free metasearch is down, and explicit capability disclosures. CI run `46018752290` and browser run `46018752297` passed.
- PR #85 (`665226a72fdeb577068603f6b6f2fea24f0ea740`) made Overview the actual initial page and first sidebar item; Data Studio remains a separate workspace. Core CI run `46020139994` and browser/mobile/account-isolation run `46020140114` passed.
- Production release verification run [46028583848](https://github.com/mixmasti12-create/darkfinmo/actions/runs/46028583848) passed against the active Render deployment. It checks the uncached homepage and built assets, `/api/health` release identity, disabled quote/forecast/trading gates, NSE filing routes and the compiled local issuer-filing importer UI.
- The production release probe has been updated to require Overview as the initial page and to expect the current Render mirror commit.
- PR #88 (`fab26be4654df4a2d9d4fb01143080e4270657ce`) adds the local NSE/BSE issuer-filing importer. It accepts XBRL instance XML or the normalized DarkFinMo facts CSV, validates and fingerprints the file in the browser, and exports a human-review JSON bundle. It does not upload or persist the file, verify the source or filing, map taxonomy values to financial metrics, or make the facts forecast/plan eligible. It is included in the active Render deployment `dep-dc4qbgnhud4s73e87pm0` (mirror commit `a88c80cd77dab4ea01ce4c58b7016c8660eae8d7`).
- The production settings/account copy no longer describes the dedicated production Neon backend as a preview. It now correctly says the backend is configured, while production email OTP delivery and populated-user recovery through a Render redeploy remain unverified. The release probe enforces this wording.
- Isolated production-schema Neon Auth/Data API browser test passed for two-user sign-up/sign-in, private profiles, dataset/experiment persistence, separate watchlists, RLS isolation, session loss, and saved-record recovery after a full local Node application-process restart: https://github.com/mixmasti12-create/darkfinmo/actions/runs/45981649161. Synthetic users were removed and the child branch was reset to zero rows with strict Auth/CORS settings restored. A same-commit Render redeploy subsequently recovered successfully with a fresh instance and an `ok` public health response; the production DB had zero user data at that time, so populated-user data continuity across a Render redeploy remains unverified. Production email OTP delivery and backup restore also remain unverified.
- The deployed beta includes **Stock Intelligence** one-click search for stocks, companies and general financial topics, and **Forecast Intelligence** with prospective forecast evaluation instead of the old paper-order ticket. The SEC EDGAR CompanyFacts adapter is now included in the production release for exact Nasdaq/NYSE operating-company matches. It extracts up to five annual periods of revenue, net income, operating cash flow and total assets with filing references and reported currency. Automated requests fail closed until `DARKFINMO_SEC_USER_AGENT` contains a product identity and monitored contact email; this release did not change Render environment variables or secrets. Legacy paper-order database structures and historical records are preserved for compatibility; no user records were deleted. The user-facing simulated Paper Trading Arena, order ticket and its local demo renderer have been removed; Forecast Intelligence remains an outcome-evaluation journal, not an automatic model-weight trainer. Licensed live NSE/BSE/US/crypto feeds, validated finance forecasts, automatic model promotion and broker execution remain disabled. The forecast journal supports explicit private Neon sync in code, but migration 0006 has only been applied/tested on an isolated non-default Neon branch; it is not applied to production, so production cloud forecast sync remains unavailable.
- Render Free can spin down after inactivity and wake slowly. This is a public beta, not an always-on production SLA. No paid upgrade or new paid provider was added. See https://render.com/docs/free.

---

## Run

Requirements: Node.js 22.12 or newer.

- `npm ci` — install the exact locked dependencies.
- `npm run dev` — start the Node API and Vite development server; open `http://127.0.0.1:5173`.
- `npm run typecheck`, `npm test`, `npm run build` and `npm run test:built` — validate source, unit/integration behaviour, production assets and the built Node server.
- `npm start` — start the Node server after the production build has completed.

## Application status

The GitHub `main` branch contains the integrated React + TypeScript + Vite application, including navigation, account UI, Overview, Data Studio, ML Workbench, Scientist Lab, Research Desk, Stock Intelligence and Forecast Intelligence. The evidence-first Overview is the default first screen; Data Studio remains a separate workspace for users who want to import and analyse their own CSV data. The application explicitly distinguishes implemented local tools from unavailable live quotes, validated forecasts, automatic model-weight training and broker execution. This is an integrated research workspace, but it is not yet a production-ready autonomous scientist or financial trading system.

The Node server serves `dist/index.html` when a production build exists and falls back to `legacy-index.html` when the build output is missing. Deployments must therefore run the full build command; running only `npm test` can leave the website serving the legacy/demo shell.


## API

- `GET /api/health` reports service health in `local_first_research` mode, explicit availability for local data analysis, model evaluation and Scientist tools, market-provider permission state, the disabled validated forecast engine and broker execution, and whether Neon Auth/Data API endpoints are configured. It includes Render branch/commit identifiers when available. The production schema/Auth/Data API passed a real-browser two-user acceptance run on a dedicated child branch derived from the new production database. Saved records were recovered after a full local Node application-process restart. A same-commit Render redeploy also recovered successfully, but the production database was empty then, so user-data continuity through that deploy remains unverified. The production default branch itself was not seeded with test users. Production email OTP delivery and backup restore remain unverified. The health route reports configuration, not a live forecast or trading capability.
- `GET /api/v1/instruments` returns instrument metadata only (symbol, market, exchange, currency, type); optional `q` and `market` filters are supported. No prices are returned.
- Canonical market-data provenance records use schema version 1 across crypto exchange snapshots, daily equity history, API-supplied series, and browser-local CSV imports. Each record distinguishes source event/bar time from actual provider retrieval time, browser/server receipt time, validation time, and cache age. Provider failures keep retrieval time null. Records include instrument, exchange, currency, interval, freshness, quality flags, verification status, and data-use rights status. Unknown listing currency or exchange remains null instead of being guessed.
- Public API access is not proof of commercial display or redistribution permission. Coinbase/Kraken and Alpha Vantage approval flags are operator declarations, not independent verification of written rights. Their market-data outputs remain disabled by default until applicable use terms or permissions are confirmed.
- `GET /api/v1/market/quote?symbol=BTC-USD|ETH-USD` returns HTTP 503 with `market_data_rights_unverified` and makes no upstream request by default. It remains disabled until applicable provider terms or written permissions permit this application use and the operator deliberately configures both `DARKFINMO_COINBASE_PUBLIC_DISPLAY_APPROVED=true` and `DARKFINMO_KRAKEN_PUBLIC_DISPLAY_APPROVED=true` in Render. Those flags are operator declarations, not a substitute for permission. If enabled after rights review, each source keeps `quotedAt`, `retrievedAt`, and `checkedAt` separate. Snapshots are exchange-specific, not a consolidated quote or trading signal.
- The Market Explorer's **Source Health & Freshness** panel reports service health, coverage, provider configuration and permission-gate state. It does not claim that a configured feed is live. Public quote retrieval remains blocked unless the applicable provider-use rights are confirmed and explicitly enabled; the panel never generates a forecast or fills missing timestamps with invented values.
- `GET /api/v1/equities/daily?symbol=...` returns HTTP 503 with `market_data_rights_unverified` by default even when an Alpha Vantage key exists. Enable only after confirming the provider's terms permit this application use and deliberately setting `DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED=true` in Render. If enabled, it reports `retrievedAt` separately from `checkedAt` and date-only `latestBarDate`; it remains end-of-day history, not a live quote.

- The default Research Desk action opens Google Search directly in a user-initiated browser tab; Google News, Google Finance, Bing, DuckDuckGo, Brave and Wikipedia are listed as direct links. The default route makes no search API request and does not scrape Google pages.
- `GET /api/v1/intelligence/search/status` and `GET /api/v1/intelligence/search?q=...&time_range=day|month|year&exchange=...` provide one-click stock/company and general financial-topic research. The workflow resolves exact symbols/company names against the curated reference catalogue, reports ambiguous tickers for exchange selection, links to public source-discovery results, and adds only the currently enabled derived US daily-history summary. It does not create a five-year raw price series, verify fundamentals, generate scenarios or issue a numerical investment plan. See [Stock Intelligence Search v1](docs/stock-intelligence-search-v1.md).
- The in-app `GET /api/v1/research/search?q=...&time_range=day|month|year` feature is an optional, explicitly user-triggered fallback across public SearXNG nodes. It needs no paid API key, but depends on third-party community-node availability and is not required for the core research workflow. Its result metadata includes a DarkFinmo retrieval timestamp; source publication dates are retained only when the search source supplies valid, unambiguous values.
- Research Desk lets the user save an original HTTPS source URL, title, optional user-supplied publication date, and their own notes in browser-local storage, remove notes, and export notes as JSON. DarkFinmo does not fetch these source pages or mark them as independently verified. Google Finance data must not be copied, stored, reprocessed, or redistributed without required written permission.

- `POST /api/v1/analysis` validates the symbol and horizon, then returns HTTP 503 until approved market-data and forecasting adapters exist. It never fabricates a forecast.
- `POST /api/v1/analysis/series` accepts 20–200 timestamped positive closing prices supplied by the caller and returns descriptive historical metrics: sample return, trailing returns, 5/20-period simple moving averages, per-bar return volatility, and maximum drawdown. It clearly marks the source as unverified and always abstains from predicting future prices.
- `GET /api/v1/market/history-sources` reports the historical US daily provider, its no-key access, per-result bar timestamps and derived-only rights. See the [historical market summary adapter specification](docs/market-history-derived-summary.md). `GET /api/v1/market/history-summary?symbol=AAPL` returns HTTP 503 when `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED` is off. That flag is **enabled on the public preview only**; its November 27 hosted release probe passed and verified derived percentage statistics/provenance only, with no raw bars, exact price levels or forecast. New/other environments retain the `.env.example` default of false.
- `GET/POST /api/v1/forecasts` remains unavailable. The Forecast Learning UI has an explicit authenticated Neon sync path, which requires migration 0006 to be applied and validated in the target environment; it is not a server-generated forecast API.

Example series request:

```json
{
  "symbol": "EXAMPLE",
  "points": [
    {"timestamp": "2026-01-01T00:00:00Z", "close": 100.0},
    {"timestamp": "2026-01-02T00:00:00Z", "close": 101.0}
  ]
}
```

The example is deliberately incomplete: at least 20 observations are required. Timestamps must be real ISO 8601 date-times with explicit timezones and strictly increasing; closes must be numeric, finite and positive. The request body is limited to 16 KiB. The endpoint is a descriptive-statistics tool, not a forecast engine; it does not calculate a buy/sell probability, target, expected profit or recommendation. It does not persist the submitted series.

## Security baseline and remaining gates

The built-in Node server limits JSON bodies to 16 KiB, sends controlled errors, has no CORS, does not log request bodies, and adds nosniff, frame-denial, no-referrer, permissions and content-security headers. This is a foundation, not a production security certification. Authentication, rate limiting, persistent storage, audit logs, session/CSRF review, provider integration, monitoring and security review remain required before multi-user production use.

The Market Explorer and main-analysis quote placeholders and charts remain illustrative demo values. Public Coinbase/Kraken crypto quotes and Alpha Vantage equity history remain permission-gated and are not enabled. The no-key GetMarketHistory adapter **is enabled on the public preview only** for historical US daily derived summaries; the November 27 public release probe passed and checked its actual latest-bar age, timestamp provenance and derived-only response contract. It is not a streaming/live quote, India/NSE/BSE feed, trading signal or forecast. The local CSV analysis workflow remains available. No validated forecasting model or autonomous model-promotion process is active. The Agent Council is deterministic workflow software, not a connected multi-agent LLM. Paper trading is simulated and no broker/exchange order API is connected.

### Market data policy

No real-time or India exchange feed is connected. Do not scrape exchange websites or assume that an accessible endpoint grants the right to collect, train on, redistribute or commercialize its data. The no-key GetMarketHistory adapter provides historical daily bars only for symbols supported by the US consolidated-stock dataset; it covers exchange-listed US stocks/ETFs, excludes OTC and does not cover NSE/BSE. It is enabled on `darkfinmo-preview` only; other environments retain the false default. The November 27 public preview probe passed. Individual ticker support is confirmed by provider response. Raw bars stay server-side; only terms-permitted derived statistics may be returned. NSE's website terms prohibit systematic automated collection; its market-data policy describes agreements and restrictions on redistribution and commercial use. See:
- https://www.nse.in/static/nse-terms-of-use
- https://www.nseindia.com/static/market-data/nse-data-policy

The US route uses the provider's keyless daily endpoint and its terms-permitted derived-output license; it withholds raw OHLCV, exposes each source bar's actual timestamp and age, caches results for six hours, and labels data stale after seven days. The provider's stock-data guide describes publication at least 48 hours after a session, but its Terms provide no latency/SLA guarantee, so the app never assumes an age and always shows the actual timestamp. The upstream free endpoint permits one request per egress address every 30 seconds; DarkFinMo additionally caps a process at 30 upstream requests per rolling hour. The limiter is process-local, so this integration must remain single-instance until a shared per-egress-IP limiter is introduced. The terms permit derived works that do not allow viewers to reconstruct raw bars in bulk, but prohibit raw-bar redistribution. This is historical daily data, not a streaming/live quote or a trade signal. Provider bars are raw/as-traded, not split- or dividend-adjusted; corporate-action discontinuities may affect derived statistics. Indian securities continue to use user-supplied CSV until a compliant, licensed NSE/BSE source is available.

## Forecast Intelligence and prospective learning

The underlying Trading Intelligence v1 analysis engine was merged through [PR #36](https://github.com/mixmasti12-create/darkfinmo/pull/36) on 2026-11-25. The current `main` branch changes the user-facing focus from simulated order entry to prospective forecast evaluation.

### Available analysis capabilities retained
- Import chronological OHLCV CSV with explicit timezones and source provenance.
- Scan technical patterns, moving-average conditions, RSI and breakout rules.
- Evaluate historical completed-bar entry conditions and calculate stop/target levels.
- Run chronological long-only backtests with next-bar entries, estimated fees/slippage, gap-aware stops and conservative same-bar handling.
- Evaluate strategy rules on non-overlapping chronological walk-forward folds and descriptive trend/volatility regimes.
- Run moving-block bootstrap resampling over completed historical strategy returns. These are return-sequence simulations, not synthetic price-path forecasts.
- Calculate illustrative position size from declared capital, risk limits, fees and slippage assumptions.
- Review evidence and limitations through the deterministic, rule-based Scientist Council.

### New prospective forecast-learning workflow
- Record the existing multi-horizon research engine's UP/DOWN/HOLD probabilities at a specific instrument, exchange, interval and candle close.
- Keep each forecast immutable and tied to its model version, source declaration, corporate-action treatment, timestamp, reference close and horizon.
- Reconcile only after the exact future horizon has elapsed and a later import matches the same source, interval, adjustment treatment and original reference close.
- Score settled probabilities with multiclass Brier score and log loss; compare with uniform and time-safe rolling-prior baselines, and display 10-bin per-class calibration diagnostics. Scorecards stay separate by model, instrument, source/data identity, horizon and transaction-cost assumption.
- Export the journal as JSON; explicit Sync private account writes forecasts and scored outcomes to a private Neon table using the signed-in account's RLS identity. Raw candle rows are not uploaded.
- Anonymous and account-specific local journals use separate browser-local storage keys; cloud records remain separate from localStorage and are hidden on sign-out.

### Boundaries
- Every imported price series remains user-supplied and unverified unless independently validated. No approved live equity/intraday provider is connected.
- The first journal implementation is an evaluation mechanism, not an online training algorithm. It does not update model weights, promote models or prove future profitability.
- The existing research engine may abstain or produce experimental probabilities. A shadow record is not a validated production forecast or investment recommendation.
- Migration 0006 defines an authenticated, owner-scoped forecast journal with immutable forecast payloads and a one-time pending-to-scored transition. It was applied and trigger-tested on the isolated non-default Neon preview branch; valid settlement passed, tampered scores and repeat updates were rejected, and test rows were removed. It has not been applied to the default or production database.
- The user-facing Paper Trading tab and simulated order ticket are removed from the current `main` branch. Existing paper-related modules, database tables and records are retained for compatibility; no records are deleted.
- Historical strategy backtests and the Time Machine remain analytical simulations; they are not prospective model-learning evidence.
- No broker adapter, live order API, margin, short selling or real exchange execution is introduced.
- The existing UP/DOWN/HOLD evidence minimums and chronological validation gates remain unchanged.

See [the Financial Intelligence and Forecast Learning plan](docs/financial-intelligence-and-forecast-learning-plan.md).

## Historical Phase 1 preview checkpoint — 27 November 2026 (morning)

**This older section records the Phase 1 preview deployment before the dedicated production release listed at the top of this README.**

- GitHub source of truth: `main`. Latest Phase 1 merge: [PR #46](https://github.com/mixmasti12-create/darkfinmo/pull/46), commit `09527bfea59216fab0bf8db6868733311573ab32`.
- Trading Intelligence v1: [PR #36](https://github.com/mixmasti12-create/darkfinmo/pull/36); lazy loading: [PR #38](https://github.com/mixmasti12-create/darkfinmo/pull/38); instrument/exchange master: [PR #39](https://github.com/mixmasti12-create/darkfinmo/pull/39); SHA-256 manifests: [PR #40](https://github.com/mixmasti12-create/darkfinmo/pull/40); adjustment declaration: [PR #41](https://github.com/mixmasti12-create/darkfinmo/pull/41); sourced holiday calendars: [PR #42](https://github.com/mixmasti12-create/darkfinmo/pull/42); BSE/revised NSE 2026 holidays: [PR #43](https://github.com/mixmasti12-create/darkfinmo/pull/43); Muhurat cash-equity hours: [PR #44](https://github.com/mixmasti12-create/darkfinmo/pull/44); user-supplied split/dividend adjustment and manifest v3: [PR #45](https://github.com/mixmasti12-create/darkfinmo/pull/45); separate NSE Commodity Derivatives 2026 sessions: [PR #46](https://github.com/mixmasti12-create/darkfinmo/pull/46).
- Public preview: https://darkfinmo-preview.onrender.com
- Render service: `darkfinmo-preview` (`srv-db95quuk1f9s73fn31h0`), Singapore, Free plan, Node. Automatic deploys remain disabled.
- Latest Render preview deployment (2026-11-27): `dep-dc4kaplg1s2s73eousvg`, status `live`, completed 08:56:10 UTC (14:26:10 IST). Its GitLab mirror snapshot commit is `3903baddb4a1af1337ea294b0395f13f6ad1f57b`, whose deployment message explicitly identifies GitHub `main` commit `46043ca6bdd1ede3a495c1da04dc5932defeced2` as the source.
- Latest GitHub `main` verification for `46043ca6`: [CI run 45969178747](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45969178747) passed typecheck, tests, Vite production build and built-server smoke checks; [browser run 45969178787](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45969178787) passed the local data-science, Trading Intelligence and authenticated-workspace browser suite. Render's latest build and deploy events also report success; auto-deploy remains disabled.
- Deployment source remains the GitLab mirror `darkfinmo/darkfinmo`, branch `deploy/github-main-snapshot-2026-11-11`; GitHub `main` is the development source of truth because Render cannot currently access the private GitHub repo through its connected provider. The mirror branch head has a later documentation-only commit; the deployed application is commit `34c7265c`.

### Release verification

- PR #46 validation reported **297 tests, zero failures**, typecheck, production build, and built-server/API smoke. Main-branch CI passed: [run 45822239743](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45822239743). Render's deployed build ran **298 tests, 298 passed, 0 failed**, then completed the production Vite build and DarkFinmo smoke checks; Render recorded the deployment as `live`.
- GitLab pipeline `3118915677` for the mirror commit was marked failed immediately and returned no job records. This is a separate GitLab CI issue; it did not prevent Render's independent build, tests or deployment from succeeding.
- PR #45 CI passed typecheck, **284 tests, zero failures**, production build and built-server/API smoke: [branch/main run 45819237900](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45819237900) and [PR validation run 45819411169](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45819411169).
- The Trading Intelligence browser workflow passed the synthetic CSV import, corporate-action split apply/audit/reset, risk checks, paper ledger, mobile layout and accessibility checks: [browser run 45818917136](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45818917136). Post-merge browser workflow also passed: [run 45819576308](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45819576308).
- The Render build started the `npm start` service after its test/build/smoke sequence and the deployment ended successfully. The external public `/api/health` JSON body was not independently retrieved from this execution environment; therefore the release is deployment-verified and build-smoke-verified, but not independently HTTP-body-verified here.
- Render retains `/api/health` as its health-check path. Deployment passed the platform live gate; this environment could not independently retrieve the public health JSON body or make a direct external API-body verification.
- Latest bundle output: 579.80 KB initial entry (169.14 KB gzip) and 125.45 KB deferred Trading Intelligence chunk (35.58 KB gzip). The generic Vite warning for the >500 KB main entry remains.

### Phase 1 instrument, exchange, dataset and corporate-action foundation

- `GET /api/v1/instruments?q=&market=&exchange=&assetClass=` returns stable venue-aware IDs and explicit metadata verification status.
- `GET /api/v1/exchanges` returns exchange metadata and per-venue/year holiday calendar coverage with source, checked date and date counts. NYSE Arca also exposes its published 23/5 session schedule effective 2026-12-06 as reference metadata; the session evaluator remains core-only and does not calculate extended-session availability or order eligibility.
- `GET /api/v1/exchanges/calendar?exchange=&date=` returns the published holiday, early-close or special-session entry for a requested date.
- `GET /api/v1/exchanges/session?exchange=&timestamp=` evaluates exchange-local regular-session windows using IANA timezones and applies explicit holiday, early-close and timed special-session records. Special Sunday windows remain separate from regular weekdays and `tradingDayConfirmed` remains false.
- `GET /api/v1/exchange-segments` returns configured market-segment calendar coverage.
- `GET /api/v1/exchange-segments/calendar?segment=nse-commodity-derivatives&date=2026-03-03&commodityCategory=internationally_referenceable_non_agri` returns separate morning/evening status and category-specific evening close options for the NSE Commodity Derivatives calendar.
- Equity calendar coverage includes NSE Capital Market 2026; BSE equity/equity-derivatives 2026; Nasdaq 2026; and NYSE/NYSE Arca 2026–2028. The separate NSE Commodity Derivatives calendar covers 2026 with morning/evening status and a 15 January morning-session amendment. BSE other segments, BSE 2027, NSE 2027 and Nasdaq 2027 remain uncovered. No dates are borrowed between venues.
- NSE Circular CMTR/76941 and BSE Notice 20261019-9 publish the 2026-11-08 Muhurat cash-equity special-session window as 14:20–15:30 IST for non-CAS securities. CAS securities have a separate closing-auction path; the NSE continuous-trading cut-off for CAS securities is 15:15. The NSE F&O 15:40 close is not applied to cash equities.
- The 15 January 2026 Maharashtra municipal-election closure is covered independently for NSE/BSE equity and NSE Commodity Derivatives, with per-notice provenance. The commodity segment keeps its morning session closed and evening session open 17:00–23:55 IST.
- Commodity evening closes are category-dependent: internationally referenceable non-agri commodities use 23:30 during the published 9 March–30 October 2026 period and 23:55 outside it; internationally referenceable agri commodities use 21:00. The API leaves `closesAt` null unless a category is supplied, except where a dated exchange circular explicitly states a closing time.
- NSE Commodity Derivatives Muhurat on 8 November remains announced with timings pending in the commodity circular; the cash-equity Muhurat hours are not reused.
- Unknown tick size, lot size and quantity step remain null. The inherited nine-item instrument catalogue stays `unverified_reference`.
- Dataset manifest v3 hashes normalized OHLCV rows, declared adjustment treatment and user-supplied corporate-action event declarations. Raw CSV rows are not uploaded in the manifest.
- The Trading Intelligence workspace can apply user-entered split ratios and cash-dividend amounts to historical OHLCV strictly before ex-date. Each event retains its source name/reference, factor, formula and affected-row count as `user_supplied_unverified`; the cash-dividend operation is price-only, not total-return cash accounting. The editor applies events from the original in-memory CSV and can reset to the raw dataset.

See [Phase 1 instrument/exchange implementation](docs/phase1-instrument-exchange-foundation.md), [official calendar coverage](docs/phase1-exchange-holiday-calendars.md), [NSE Commodity session calendar](docs/phase1-nse-commodity-session-calendar.md), [canonical dataset manifest details](docs/phase1-canonical-dataset-manifests.md), [corporate-action adjustment details](docs/phase1-corporate-action-adjustments.md) and the [Trading Intelligence v2 master plan](docs/trading-intelligence-v2-plan.md). **Phase 1 remains in progress** until independently verified provider/exchange data, uncovered calendar years/segments, verified corporate-action events and comprehensive data-quality gates are complete.

### Remaining release boundaries

- No approved real-time equity/intraday provider is connected. Imported OHLCV and reference instrument entries remain user-supplied or unverified where appropriate.
- No issuer/exchange corporate-action event feed or independent event verification is connected. Split/dividend transformations require user input; no dividend cash is posted to the paper ledger.
- Calendar data is source-backed but version-controlled; no dynamic exchange-circular ingestion, ad-hoc closure or halt feed is connected.
- Neon migration `0004_trading_intelligence.sql` is prepared but not applied. Private cloud paper persistence is not accepted; browser-local paper trading remains available.
- No broker adapter, real order API, margin, short selling or actual exchange execution.
- The current Time Machine is a moving-block bootstrap of completed trade returns; intraday historical price-path simulation remains on the v2 roadmap.
- Alerts are evaluated locally against imported bars; background notification delivery is not included.
- FinPilot AI remains attached to its separate repository and service.

Do not change `darkfinmo-react-validation`, `darkfinmo-isolated-validation` or unrelated services as part of this release. Keep Render automatic deploys off until a direct GitHub provider connection is established and separately verified. Do not sync both `render.yaml` and `render-preview-react.yaml` against the same Render service.

## Browser CSV import

The One-Click Analysis page includes a local-first CSV workflow. `Validate & preview` parses locally and shows the first five rows before data is sent. `Analyze history` posts only the symbol and 20–200 timestamped positive numeric closes to `POST /api/v1/analysis/series`. It accepts a maximum 16 KiB file and requires exactly the columns `timestamp,close` (either order); timestamps must be real ISO 8601 date-times with an explicit timezone and strictly chronological. The sample CSV is illustrative only. The import is not saved, does not establish source authenticity, and does not create a future forecast. The parser uses a bounded format and renders values as text, not HTML. These controls align with OWASP general file-input principles; they are not a substitute for server-side validation or production security review. Reference: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html


## Current release checkpoint — 2026-11-27

- GitHub `main` source deployed to the public preview: `46043ca6bdd1ede3a495c1da04dc5932defeced2`. The newest change adds a browser-local NSE, BSE, Nasdaq, NYSE and NYSE Arca reference-file importer with source/rights provenance, duplicate checks and SHA-256 fingerprinting. Imported files are kept in the current browser session and are not uploaded or used as price/forecast/order inputs.
- Render preview: [darkfinmo-preview.onrender.com](https://darkfinmo-preview.onrender.com), service `srv-db95quuk1f9s73fn31h0`, deploy `dep-dc4kaplg1s2s73eousvg`. Render reports the build and deployment succeeded and the service is live. The service remains on the GitLab mirror branch `deploy/github-main-snapshot-2026-11-11`, uses the full locked-install/typecheck/test/Vite-build/built-server-smoke command, and has automatic deploys disabled.
- This is a **public preview**, not a separate production release. The public page, two compiled assets, `/api/health`, instrument/exchange metadata, permission-gated crypto/equity routes, enabled historical-summary route and disabled forecast paths were independently checked by hosted read-only probe [45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396).
- The first screen is Data Studio. Local CSV analysis, ML evaluation, Scientist tools, Research Desk, Market Research and Trading Intelligence are available. The Finance Overview and demo instruments remain visibly illustrative. Approved live-market display is not enabled, the validated finance forecast engine remains unconfigured, autonomous model promotion is not active, and all order simulation remains paper-only with no broker/exchange execution.
- Phase 1 is not complete until remaining physical-device/mobile acceptance and a separately reviewed production deployment/data/auth setup are established. Do not interpret this preview deployment as production readiness.
- Open PR #3 remains a draft documentation roadmap for the broader AI Scientist workspace; it is not merged and does not supersede the active Phase 1 release gate.


## Historical production-release verification snapshot — 2026-11-27 (morning)

This was an earlier checkpoint and is superseded by the live 13:03 UTC deployment recorded at the top of this README. The old blockers below should not be read as the current release state.

- GitHub commit `8cde3d21542b0303756b15e8e76421ca2a837f9e` contains release-check hardening only; it is not yet deployed to Render. The application code running on the preview remains GitHub source `46043ca6bdd1ede3a495c1da04dc5932defeced2` via mirror commit `3903baddb4a1af1337ea294b0395f13f6ad1f57b`.
- GitHub CI [run 45971516739](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45971516739) passed typecheck, project tests, production Vite build and built-server smoke checks. The browser suite [run 45971516717](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45971516717) also passed local data-science, Trading Intelligence, accessibility and mock-auth workspace checks.
- The hosted read-only public deployment/Neon mapping audit [run 45971516656](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45971516656) fetched the preview homepage and JavaScript assets and confirmed the deployed preview bundle points to the isolated Neon preview branch. The separate `darkfinmo-react-validation` service points to Neon default `main`; it is explicitly not a safe target for account-write tests.
- The real Neon account/workspace E2E workflow is now **manual-only** because it creates synthetic users and writes private workspace records. Its expected Render release commit is updated to `3903baddb4a1af1337ea294b0395f13f6ad1f57b`, and the preflight now fails if the running release commit is missing or mismatched. No real-account E2E write test was run in this update.
- Read-only Neon inspection confirms the isolated preview branch is ready, its Neon Auth and Data API are active, and RLS is enabled on the private workspace and trading tables. The paper accounts/orders tables returned no rows at inspection time. Migration `0005_paper_ledger_exchange_identity.sql` is present in GitHub source but its new exchange-specific index is not present on the preview branch; do not treat this migration as applied.
- The Neon project's default `main` branch currently reports `ready` (not archived) in the live branch API. It was not modified by this check. Keep account writes on the isolated preview child branch only.
- Render workspace `My Workspace` currently has three DarkFinMo services: `darkfinmo-preview`, `darkfinmo-react-validation`, and `darkfinmo-isolated-validation`. None is a separately configured production service. The preview Neon Auth settings are preview-scoped (including localhost allowance and disabled email verification); do not reuse that branch as production Auth without a separate production security configuration.
- GitHub-hosted public release probe [45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396) fetched the public page and built assets and verified `/api/health`, exchange/instrument metadata, rights-gated crypto/equity responses, enabled historical derived summaries and forecast abstention. It made no writes. This runtime itself still cannot resolve the Render hostname for direct local curl.
- Production release remains blocked on a dedicated production service and isolated production database/Auth configuration, migration review/application, and physical-device acceptance. Crypto/equity live display, validated forecasting, autonomous model promotion and broker execution stay disabled; only the preview's historical US derived-summary endpoint is enabled.


## Public preview API acceptance — 2026-11-27

- The new read-only public release workflow [run 45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396) passed against the actual Render preview. It verified the homepage and two compiled Vite assets (HTTP 200), exact Render release branch/commit, health status, exchange/instrument reference metadata, rights-gated crypto/equity endpoints, historical US daily derived-summary output, and forecast/analysis abstention. The separate historical API/privacy probe also passed after the legacy health-mode and exact release pin were corrected: [runs 45972845024](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972845024) and [45972864767](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972864767).
- The preview's `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED` setting is currently **true**. The AAPL check returned a valid historical summary with finite derived metrics, source/retrieval timestamps and terms-permitted derived-output provenance; raw OHLCV, exact closes and volume were absent, `sourceVerified=false`, and `forecastGenerated=false`.
- This endpoint is historical US daily research only. It is not a real-time quote, does not cover NSE/BSE, and does not produce a buy/sell signal or forecast. `.env.example` continues to default the flag to false for new/other environments.
- Public crypto quotes, public Alpha Vantage equity history, production forecast generation and broker execution remain unavailable/disabled. The account-scoped forecast-sync code is included in the current application, but Neon migration 0006 has only been validated on an isolated non-default branch and is not installed in production; private cloud forecast sync therefore remains unavailable there. The successful preview probe created no accounts and wrote no user data.

- Latest documentation/source CI for the Phase 1 acceptance notes passed: [run 45972743333](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972743333). The follow-up full CI after the final historical-probe workflow pin was still running at the last status check.
