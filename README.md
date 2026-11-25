# DarkFinMo — AI Scientist & Data Intelligence Workspace

## Run

Requirements: Node.js 22.12 or newer.

- `npm ci` — install the exact locked dependencies.
- `npm run dev` — start the Node API and Vite development server; open `http://127.0.0.1:5173`.
- `npm run typecheck`, `npm test`, `npm run build` and `npm run test:built` — validate source, unit/integration behaviour, production assets and the built Node server.
- `npm start` — start the Node server after the production build has completed.

## Application status

The GitHub `main` branch now contains the merged Phase 1–11 application work (merge commit `23940e7c28c7d7408159f65f80cf7b952a642a4f`, 2026-11-11). The React + TypeScript + Vite modules are mounted into the existing application shell and include navigation, account UI, Data Studio, ML Workbench, Scientist Lab and Research Desk. The intended first screen is now Data Studio, so users can begin with their own CSV data instead of the fictional finance overview. This is an integrated codebase, but it is not yet a production-ready autonomous scientist or financial trading system.

The Node server serves `dist/index.html` when a production build exists and falls back to `legacy-index.html` when the build output is missing. Deployments must therefore run the full build command; running only `npm test` can leave the website serving the legacy/demo shell.


## API

- `GET /api/health` reports service health and explicitly marks market data, forecasting, persistence and authentication as not configured. It also includes Render's actual Git branch/commit identifiers when those built-in runtime values are present, plus a UTC `checkedAt` timestamp. Market Explorer now displays that revision next to its health check so it can be compared with Render deployment records; this does not prove third-party market providers are currently available.
- `GET /api/v1/instruments` returns instrument metadata only (symbol, market, exchange, currency, type); optional `q` and `market` filters are supported. No prices are returned.
- Canonical market-data provenance records use schema version 1 across crypto exchange snapshots, daily equity history, API-supplied series, and browser-local CSV imports. Each record distinguishes source event/bar time from actual provider retrieval time, browser/server receipt time, validation time, and cache age. Provider failures keep retrieval time null. Records include instrument, exchange, currency, interval, freshness, quality flags, verification status, and data-use rights status. Unknown listing currency or exchange remains null instead of being guessed.
- Public API access is not proof of commercial display or redistribution permission. Public crypto and Alpha Vantage responses are currently marked as unreviewed for display rights; verify the specific provider and exchange terms before offering their data in a public or commercial product.
- `GET /api/v1/market/quote?symbol=BTC-USD|ETH-USD` returns HTTP 503 with `market_data_rights_unverified` and makes no upstream request by default. It remains disabled until applicable provider terms or written permissions permit this application use and the operator deliberately configures both `DARKFINMO_COINBASE_PUBLIC_DISPLAY_APPROVED=true` and `DARKFINMO_KRAKEN_PUBLIC_DISPLAY_APPROVED=true` in Render. Those flags are operator declarations, not a substitute for permission. If enabled after rights review, each source keeps `quotedAt`, `retrievedAt`, and `checkedAt` separate. Snapshots are exchange-specific, not a consolidated quote or trading signal.
- The Market Explorer's **Source Health & Freshness** panel reports service health, coverage, provider configuration and permission-gate state. It does not claim that a configured feed is live. Public quote retrieval remains blocked unless the applicable provider-use rights are confirmed and explicitly enabled; the panel never generates a forecast or fills missing timestamps with invented values.
- `GET /api/v1/equities/daily?symbol=...` returns HTTP 503 with `market_data_rights_unverified` by default even when an Alpha Vantage key exists. Enable only after confirming the provider's terms permit this application use and deliberately setting `DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED=true` in Render. If enabled, it reports `retrievedAt` separately from `checkedAt` and date-only `latestBarDate`; it remains end-of-day history, not a live quote.

- The default Research Desk action opens Google Search directly in a user-initiated browser tab; Google News, Google Finance, Bing, DuckDuckGo, Brave and Wikipedia are listed as direct links. The default route makes no search API request and does not scrape Google pages.
- The in-app `GET /api/v1/research/search?q=...&time_range=day|month|year` feature is an optional, explicitly user-triggered fallback across public SearXNG nodes. It needs no paid API key, but depends on third-party community-node availability and is not required for the core research workflow. Its result metadata includes a DarkFinmo retrieval timestamp; source publication dates are retained only when the search source supplies valid, unambiguous values.
- Research Desk lets the user save an original HTTPS source URL, title, optional user-supplied publication date, and their own notes in browser-local storage, remove notes, and export notes as JSON. DarkFinmo does not fetch these source pages or mark them as independently verified. Google Finance data must not be copied, stored, reprocessed, or redistributed without required written permission.

- `POST /api/v1/analysis` validates the symbol and horizon, then returns HTTP 503 until approved market-data and forecasting adapters exist. It never fabricates a forecast.
- `POST /api/v1/analysis/series` accepts 20–200 timestamped positive closing prices supplied by the caller and returns descriptive historical metrics: sample return, trailing returns, 5/20-period simple moving averages, per-bar return volatility, and maximum drawdown. It clearly marks the source as unverified and always abstains from predicting future prices.
- `GET/POST /api/v1/forecasts` returns HTTP 503 until authenticated, durable, user-scoped persistence is implemented.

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

The Market Explorer and main-analysis quote placeholders and charts are fictional demo values. Public crypto and Alpha Vantage data retrieval/display are disabled by default pending review of the applicable permissions. The local CSV analysis workflow remains available without a market-data provider. The main analysis page does not have a validated forecasting model behind it. The Agent Council describes intended roles; it does not make live AI calls. Paper trading is browser-local simulation, not a broker connection. Learning Lab records are not model training and manually entered outcomes are not source-verified. No API keys, credentials or real orders are used.

### Market data policy

No upstream market-data provider is connected. Do not scrape exchange websites or assume that an accessible web endpoint grants the right to collect, train on, redistribute or commercialize its data. NSE's published website terms prohibit systematic automated collection; its market-data policy separately describes subscription agreements and restrictions on redistribution and commercial use. See:
- https://www.nse.in/static/nse-terms-of-use
- https://www.nseindia.com/static/market-data/nse-data-policy

The safe next step is an adapter for a provider/source whose documented terms permit the intended use, or a user-supplied data import with provenance and timestamps. Live prices must not be shown unless the source, timestamp, currency and freshness have been verified.

## Trading Intelligence — merged on GitHub main

Trading Intelligence v1 was merged through [PR #36](https://github.com/mixmasti12-create/darkfinmo/pull/36) on 2026-11-25. Merge commit: `2d3cdd7258a99b78b6c2ed75172226a34c9b2d35`.

### Available capabilities
- Import chronological OHLCV CSV with explicit timezones and source provenance.
- Scan 20-bar breakouts, moving-average reclaim, RSI oversold bounce, bull-flag consolidation and opening-range breakouts.
- Confirm historical completed-bar entry conditions and calculate stop/target levels.
- Run chronological long-only backtests with next-bar entries, estimated fees/slippage, gap-aware stops and conservative same-bar handling.
- Evaluate fixed strategy rules on non-overlapping chronological walk-forward folds and group results by descriptive entry-time trend/volatility regimes.
- Run reproducible moving-block bootstrap simulations over completed historical trade returns. These are return-sequence resamples, not synthetic price paths or forecasts.
- Calculate position size and enforce deterministic paper-trading risk checks.
- Use a browser-local simulated ledger with buy/sell-to-close flows, fees and slippage.
- Save permitted aggregate strategy metrics, paper orders, alert rules and user-supplied research metadata to private cloud storage only when the required Neon migration is installed on an active isolated validation branch.
- Review evidence and limitations through the deterministic Trading Scientist Council.

### Current boundaries
- Imported price history remains user-supplied and unverified unless independently validated. No approved live equity/intraday provider is connected.
- Alerts evaluate imported data locally; no continuous background polling or push/email delivery is included.
- The council is deterministic rule-based software, not a connected multi-agent LLM.
- Paper fills are simulations. There is no broker adapter, live order API, margin, short selling or real exchange execution.
- The current Time Machine bootstraps completed trade returns; historical intraday price-path simulation is a separate v2 roadmap item.
- Neon migration `0004_trading_intelligence.sql` is prepared but not applied. The inspected DarkFinMo Neon validation branches are archived. Private cloud paper persistence is therefore not accepted for this release; browser-local paper trading remains the available path.
- No Neon default/production migration has been applied.

See [v1 implementation and acceptance](docs/trading-intelligence-v1.md) and the [Trading Intelligence v2 master plan](docs/trading-intelligence-v2-plan.md).

## Deployment and verification

**Trading Intelligence v1 is merged and live on the DarkFinMo preview.**

- GitHub source of truth: `main`.
- Trading Intelligence v1 merge: [PR #36](https://github.com/mixmasti12-create/darkfinmo/pull/36), commit `2d3cdd7258a99b78b6c2ed75172226a34c9b2d35`.
- Lazy-load performance improvement: [PR #38](https://github.com/mixmasti12-create/darkfinmo/pull/38), commit `7b3218f2e2ef87da7e87652394faf3cd763321d0`.
- Public preview: https://darkfinmo-preview.onrender.com
- Render service: `darkfinmo-preview` (`srv-db95quuk1f9s73fn31h0`), Singapore, Free plan, Node. Automatic deploys remain disabled.
- Latest Render deployment: `dep-dc3ic0s0916s738sdogg`, status `live`, completed 2026-11-25 18:17:30 UTC.
- Deployment mirror: GitLab project `darkfinmo/darkfinmo`, branch `deploy/github-main-snapshot-2026-11-11`, commit `1c783d450caf02778d584b5c6ed10d2a53d813f0`. Its 147 tracked file blobs match the GitHub `main` tree; one GitLab-only archival note is preserved. GitHub remains the development source of truth. The GitLab mirror is used because Render could not access the private GitHub repository through its connected Git provider.

### Release verification

- GitHub typecheck, 237 unit/integration tests, production build and built-server/API smoke checks passed on the lazy-load PR: [CI run 45673058811](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45673058811).
- The dedicated browser workflow passed the full Trading Intelligence journey, initial unloaded-state/deferred-script checks, 390px mobile layout, axe accessibility and mocked account-isolation tests: [browser run 45673058843](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45673058843).
- Render build passed **237 tests, 0 failures**, production build and built-server smoke checks.
- Render deployment completed successfully, started `npm start`, logged `Your service is live` and `Available at your primary URL`; no error-level app logs were returned.
- Render retains `/api/health` as the service health-check path. The deployment reached Render status `live`; this environment could not independently retrieve the health JSON body through its web-fetch path.
- The Trading Intelligence workspace is loaded on first navigation, not in the initial dashboard bundle. Render build assets: initial entry `579.80 KB` (169.14 KB gzip), deferred Trading Intelligence `84.16 KB` (24.37 KB gzip). Before this split the initial entry was `661.88 KB` (192.05 KB gzip). A generic Vite warning remains because the rest of the application entry still exceeds 500 KB.

Do not change `darkfinmo-react-validation`, `darkfinmo-isolated-validation` or unrelated services as part of this release. Keep Render automatic deploys off until a direct GitHub provider connection is established and separately verified. Do not sync both `render.yaml` and `render-preview-react.yaml` against the same Render service.

### Capabilities and remaining boundaries

- The page is a quantitative research and simulated-trading workspace. It is not a live brokerage system.
- Imported OHLCV remains user-supplied/unverified. No approved real-time equity or intraday provider is connected.
- Neon migration `0004_trading_intelligence.sql` is prepared but not applied. The inspected Neon validation branches are archived; private cloud paper persistence is not accepted for this release. Browser-local paper trading remains available.
- No broker adapter, real order API, margin, short selling or actual exchange execution.
- The current Time Machine is a moving-block bootstrap of completed trade returns; intraday historical price-path simulation belongs to the v2 roadmap.
- Alerts are evaluated locally against imported bars; background notification delivery is not included.
- FinPilot AI remains attached to its separate repository and service.

## Browser CSV import

The One-Click Analysis page includes a local-first CSV workflow. `Validate & preview` parses locally and shows the first five rows before data is sent. `Analyze history` posts only the symbol and 20–200 timestamped positive numeric closes to `POST /api/v1/analysis/series`. It accepts a maximum 16 KiB file and requires exactly the columns `timestamp,close` (either order); timestamps must be real ISO 8601 date-times with an explicit timezone and strictly chronological. The sample CSV is illustrative only. The import is not saved, does not establish source authenticity, and does not create a future forecast. The parser uses a bounded format and renders values as text, not HTML. These controls align with OWASP general file-input principles; they are not a substitute for server-side validation or production security review. Reference: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
