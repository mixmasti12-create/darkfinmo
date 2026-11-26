# Historical US market summary adapter — 2026-11-26

## Purpose and scope

This adapter adds an optional, no-key **historical daily research summary** for symbols present in GetMarketHistory's `stocks/us` dataset. It is not a live quote feed, not an Indian-market feed, and not a forecasting or trading integration.

Provider documentation says `stocks/us` contains exchange-listed US stocks and ETFs from the US consolidated tape, with OTC excluded. A no-key request to the daily-bars route returns the newest 100 daily bars for one ticker. Individual ticker support is still confirmed only by the actual provider response.

- Provider: [GetMarketHistory API reference](https://getmarkethistory.com/docs/api/reference)
- Stock dataset coverage: [Historical US stock market data](https://getmarkethistory.com/docs/guides/historical-stock-market-data/)
- Bar schema and timestamps: [Data and formats](https://getmarkethistory.com/docs/formats/)
- License: [Terms of Service](https://getmarkethistory.com/docs/terms)

## Provider endpoint and terms

The adapter uses:

`GET https://getmarkethistory.com/api/v1/bars/stocks/us/{ticker}/1d?format=json`

No API key is required. The free daily sample is limited to one ticker and the newest 100 daily bars; the provider documents one keyless sample request per address every 30 seconds.

The provider Terms of Service effective 23 November 2026 grant keyless `/api/v1/` users the same data license as account users. It permits internal research/backtesting/operations and the distribution of derived works (signals, indicators, models, charts, analyses) only where recipients cannot reconstruct raw bar series in bulk. Republishing or redistributing raw data is prohibited. The adapter therefore keeps the OHLCV rows server-side and returns only aggregated percentage statistics and metadata.

The provider's stock-data guide describes sessions as published at least 48 hours after a session. Its Terms also say there is no service-level agreement and data may be late, gapped, revised or wrong. DarkFinMo does not assume a fixed freshness age: it returns the actual latest bar-open timestamp, the server retrieval timestamp and the calculated age. It marks samples stale after seven days and rejects future-dated bars. It never calls this a streaming or live quote.

The provider stores bars raw/as-traded, without split/dividend adjustment. Corporate-action discontinuities can therefore affect historical return, range and drawdown summaries.

## API contract

- `GET /api/v1/market/history-sources` reports source coverage, endpoint, license scope, request limits, current deployment flag and limitations.
- `GET /api/v1/market/history-summary?symbol=AAPL` returns a derived historical summary only when `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED=true`.
- With the flag absent or false, the summary route returns HTTP 503 and does not call the provider.
- Returned metrics: sample window return, daily-return standard deviation, close-based maximum drawdown, high/low window range and positive/negative/unchanged session counts.
- Returned metadata: symbol, US consolidated source, bar interval, bar count/window, latest source bar time, DarkFinMo retrieval time, actual age, cache age, rights status and provenance.
- Raw OHLCV bars, exact closes, volume, raw observations and forecast values are never returned. `rawSeriesIncluded=false`, `rawBarsReturnedToClient=false`, `forecastGenerated=false`, `decision=abstain`, and `sourceVerified=false` are explicit.

The source response is schema-checked, but not independently cross-checked against a second data provider. The system does not convert this source into a buy/sell signal or train/promote a finance model from it.

## Rate, cache and runtime controls

- Provider-address spacing: at least one outbound request every 30 seconds.
- DarkFinMo local budget: at most 30 upstream requests per rolling hour per process.
- Cold-start cooldown: wait 30 seconds after service start before the first outbound request, so a process restart cannot immediately bypass the provider-address interval.
- Cache: six hours, in-memory, keyed by ticker; concurrent requests for the same ticker are coalesced.
- Response guard: 500 KB maximum body, 100 bars maximum, six-second default timeout.
- Stale rule: actual latest bar age greater than seven days.
- The request limiter is process-local. Keep the Render service single-instance; do not horizontally scale this adapter until a shared per-egress-IP limiter is implemented.

## Deployment and live acceptance

The adapter remains disabled by default in `.env.example`:

`DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED=false`

The DarkFinMo Render **preview** service currently has this flag set to `true` following the provider terms review, a successful live-source sample check, and a successful public HTTP acceptance run. This is a preview-only, single-instance deployment; it is not the separate production release.

Acceptance evidence:
- Provider live sample: GitHub Actions [run 45850200406](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45850200406) passed on 2026-11-26. It verified the no-key US daily endpoint, 100 observations, latest sample age 58.6 hours, valid timestamps/OHLC and did not print raw prices.
- Public preview API: GitHub Actions [run 45852867972](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45852867972) passed against `https://darkfinmo-preview.onrender.com`. It verified the Render release metadata and enabled source registry, then retrieved an AAPL derived summary with 100 daily observations and actual latest-bar age 58.8 hours; the response contained derived metrics/provenance and no raw prices or forecast.
- Render deployment: `dep-dc456ejl550s7387m96g`, status `live`, GitLab mirror commit `8f963e42b0a96ddd5cec2da660c610adf57f6f5e`.
- Current Render topology: one instance on the Free plan. The adapter's process-local per-egress limiter is therefore aligned with this preview service; do not scale it horizontally without replacing that limiter with shared state.
- Full GitHub CI passed after merge: [run 45852868022](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45852868022).

The provider probe workflow `.github/workflows/probe-delayed-market-history.yml` continues to run on qualifying pushes to GitHub `main` and can also be run manually. The separate public API acceptance `.github/workflows/verify-public-preview-market-history.yml` checks the currently deployed public URL and the raw-data/forecast abstention contract.

A successful provider probe or public summary response does **not** activate the forecast engine, autonomous model training, crypto or Alpha Vantage permissions, India market data, or broker execution. Those remain independent release gates. New environments still default to disabled; the flag was enabled only on the existing preview after explicit terms and endpoint review.

## Coverage boundaries

- US exchange-listed stocks/ETFs present in `stocks/us` only; OTC is excluded.
- NSE/BSE and Indian listings are not served by this adapter. Continue to use user-supplied CSV until a separately licensed India-market source is available.
- Unsupported symbols receive a controlled 404; provider throttling/unavailability returns a controlled error. No fallback substitutes a different instrument or fabricates values.
- Existing CSV import remains the fallback when the provider is unavailable.

## Remaining work

1. Merge the implementation only after GitHub CI passes.
2. Review the automatic live-provider probe result. Keep the Render flag disabled if it fails.
3. If the probe passes, decide separately whether to enable the historical-summary UI on the preview service.
4. Keep validated forecasting, autonomous model promotion, live market feeds and broker execution as separate later phases.
