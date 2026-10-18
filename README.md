# DarkFinmo website foundation

## Run
Requirements: Node.js 22.12 or newer. For the legacy app, run `npm test`, then `npm start`. The backend remains Node built-ins only; the React/Vite toolchain is used for the incremental frontend migration.

## Incremental frontend migration

The React + TypeScript + Vite work is isolated on the draft branch `feat/phase1-react-vite-nav-shell`; it is not merged or deployed. It migrates the navigation shell first and keeps the existing page workflows, APIs, permission gates, and demo/forecast abstention logic in place.

On that branch, install the pinned dependencies with `npm ci`. Start the backend plus Vite dev server with `npm run dev`, then open `http://127.0.0.1:5173`. The dev server forwards same-origin `/api` requests to the Node backend on port 3000.

Validation commands:
- `npm run typecheck` — strict TypeScript check for the migrated source.
- `npm test` — existing unit/integration checks plus app smoke checks.
- `npm run build` — produce the versioned client in `dist/`.
- `npm run test:built` — launch the Node server and verify it serves the compiled bundle, legacy modules, and health API.

The Node server serves `dist/index.html` when a build exists and retains `legacy-index.html` as fallback if no compiled bundle is present. The production Render build command has **not** been changed; upgrade the isolated validation service first only after the exact service settings can be safely updated and verified.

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

## Deployment and verification

Dedicated private source repository: https://gitlab.com/darkfinmo/darkfinmo (branch `main`). It contains only DarkFinmo app files, tests, and docs. The free Render validation service is live at https://darkfinmo-isolated-validation.onrender.com from the isolated repository and has recorded 66/66 tests plus smoke-check success. A protected source archive is available from that service; `DARKFINMO_SOURCE_BACKUP_TOKEN` is configured as a Render environment secret and is not committed. The established preview at https://darkfinmo-preview.onrender.com has been switched to the dedicated repository: Render confirms `https://gitlab.com/darkfinmo/darkfinmo`, branch `main`, blank root directory, build `npm test`, and start `npm start`. The code build recorded 66/66 tests plus smoke-check success. Render settings now show `/api/health` configured for the established preview, and the settings-only deployment is live. The separate validation service at https://darkfinmo-isolated-validation.onrender.com still has no HTTP health-check path configured. Direct public HTTP inspection from this checking environment is unavailable; this does not establish that the service is down, but the JSON response has not been independently observed here. For any recreated service, use repository root, build `npm test`, start `npm start`, and `/api/health` as the health-check path. Keep DarkFinmo separate from FinPilot AI production and DarkLight.

**Current automated test/build gate — Render:** both DarkFinmo Render services watch the private GitLab repository's `main` branch, and both run `npm test` as the build command before deploying a commit. On the latest verified commit, both builds reported 66 tests passed, 0 failed, and `DarkFinmo smoke checks passed`. Render documents that when a build command fails, the deploy fails and the prior successful service continues running: https://render.com/docs/deploys . This provides an automated main-branch build/test gate at no extra cost without linking a new CI account. It is **not** a separate pull-request check or branch-protection status. GitLab-hosted CI was failing immediately before jobs started; its old pipeline records are historical failures, not successful tests. The unused CircleCI scaffold was removed because enabling it required a one-time third-party authorization that has not been performed. Do not claim a standalone CI service is active.


FinPilot AI production remains attached to its own original GitHub repository and `main`; no DarkFinmo source is deployed to it.

## Browser CSV import

The One-Click Analysis page includes a local-first CSV workflow. `Validate & preview` parses locally and shows the first five rows before data is sent. `Analyze history` posts only the symbol and 20–200 timestamped positive numeric closes to `POST /api/v1/analysis/series`. It accepts a maximum 16 KiB file and requires exactly the columns `timestamp,close` (either order); timestamps must be real ISO 8601 date-times with an explicit timezone and strictly chronological. The sample CSV is illustrative only. The import is not saved, does not establish source authenticity, and does not create a future forecast. The parser uses a bounded format and renders values as text, not HTML. These controls align with OWASP general file-input principles; they are not a substitute for server-side validation or production security review. Reference: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
