# Historical US market summary adapter — 2026-11-26

## Purpose and scope

This adapter adds an optional, no-key **historical daily research summary** for symbols present in GetMarketHistory's `stocks/us` dataset. It is not a live quote feed, not an Indian-market feed, and not a forecasting or trading integration.

Provider documentation says `stocks/us` contains exchange-listed US stocks and ETFs from the US consolidated tape, with OTC excluded. A no-key request without dates returns the newest 100 daily bars for one ticker. Supplying `start` and `end` allows a one-ticker daily request over the last two years, subject to the provider's 30-second per-address interval. Individual ticker support is still confirmed only by the actual provider response.

- Provider: [GetMarketHistory API reference](https://getmarkethistory.com/docs/api/reference)
- Stock dataset coverage: [Historical US stock market data](https://getmarkethistory.com/docs/guides/historical-stock-market-data/)
- Bar schema and timestamps: [Data and formats](https://getmarkethistory.com/docs/formats/)
- License: [Terms of Service](https://getmarkethistory.com/docs/terms)

## Provider endpoint and terms

The adapter uses:

`GET https://getmarkethistory.com/api/v1/bars/stocks/us/{ticker}/1d?start=YYYY-MM-DD&end=YYYY-MM-DD`

No API key is required. The free date-range sample is limited to one ticker and a maximum two-year daily window (up to 600 returned bars in DarkFinMo's bounded parser); the provider documents one keyless sample request per address every 30 seconds. Requests without a date range return the newest 100 bars; DarkFinMo uses the documented date-range form.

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
- Response guard: 500 KB maximum body, 600 bars maximum, six-second default timeout. The requested interval is clamped to the most recent two years.
- Stale rule: actual latest bar age greater than seven days.
- The request limiter is process-local. Keep the Render service single-instance; do not horizontally scale this adapter until a shared per-egress-IP limiter is implemented.

## Deployment gate

The adapter is disabled by default in `.env.example`. The public Render preview currently has an explicit deployment override with `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED=true`; this override applies only to `darkfinmo-preview`, not to new or other environments. The feature remains a historical US daily research summary, not a live feed or forecast.

The provider's no-key endpoint and derived-output terms were reviewed in the implementation work. The public preview release workflow [run 45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396) passed on 2026-11-27 against the actual Render deployment. It verified the exact release identity and public homepage/assets, then fetched the AAPL summary and confirmed:
- finite derived return, volatility, drawdown and range metrics;
- source bar timestamp, provider retrieval time and actual latest-bar age;
- `terms_permitted_derived_outputs` provenance and `sourceVerified=false`;
- no raw OHLCV, exact close prices, volume, forecast or buy/sell decision in the response;
- the provider address cooldown and single-instance rate-limit metadata.

The successful probe does **not** authorize forecasts, model training, live quotes, redistribution of raw data or any use on NSE/BSE. New deployments must keep the environment default false until their own terms, provider and public-response review is complete.

## Coverage boundaries

- US exchange-listed stocks/ETFs present in `stocks/us` only; OTC is excluded.
- NSE/BSE and Indian listings are not served by this adapter. Continue to use user-supplied CSV until a separately licensed India-market source is available.
- Unsupported symbols receive a controlled 404; provider throttling/unavailability returns a controlled error. No fallback substitutes a different instrument or fabricates values.
- Existing CSV import remains the fallback when the provider is unavailable.

## Remaining work

1. Keep the successful derived-summary feature enabled only on the existing preview while monitoring actual provider age, errors and the 30-second per-IP cooldown.
2. Keep `.env.example` false and require a separate explicit terms/configuration review before enabling any other environment.
3. Do not interpret a valid historical summary as a live quote, forecast, training dataset authorization or permission to redistribute raw data.
4. Keep validated forecasting, autonomous model promotion, live market feeds and broker execution as separate later phases.


## Verified preview override — 2026-11-27

The live preview's deployment flag is true, despite the global `.env.example` default remaining false. This was verified by the public API in hosted workflow [45972372396](https://github.com/mixmasti12-create/darkfinmo/actions/runs/45972372396). The workflow fetched AAPL's current summary and passed all derived-only response, provenance, timestamp and freshness assertions. It printed no raw prices and made no user/database writes. No Render environment variable was changed during that verification; the preview override pre-existed.

Do not copy the preview's enabled flag into production, another preview or a multi-instance service without a separate provider-terms and rate-limit review. The limiter is process-local and the provider permits only one keyless request per egress IP every 30 seconds.
