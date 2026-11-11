# DarkFinmo API reuse and free market-data path

Status: read-only compatibility investigation completed 2026-10-20 UTC. No FinPilot credentials were copied, no FinPilot market route was added, and no Render environment or production setting was changed.

## FinPilot Render API check

Live service checked: `https://finpilot-ai-8wn6.onrender.com` (Render service `finpilot-ai`, Free Node web service on `main`). A GitHub-hosted, GET-only probe confirmed:

- `GET /api/health` returns HTTP 200 after the free service warms up.
- The health response has `dataSources` and `dataProviders` properties; both were empty arrays in the public health response at probe time.
- The checked generic routes for instruments, market-data sources, quotes, and AI-OS market data returned HTTP 404.
- The checked `/openapi.json`, `/api/openapi.json`, `/swagger.json`, and `/api/docs` paths returned HTTP 404.
- The health route is useful as a public status check only. It does not provide prices, OHLC bars, or a public quote contract. No verified market-data endpoint was found.

Probe workflow: https://github.com/mixmasti12-create/darkfinmo/actions/runs/39490164961

**Decision:** do not route DarkFinmo quote/history calls to FinPilot. An unverified proxy dependency would couple two separate products, create a second free-service cold-start dependency, and still return no market data. Revisit only if a documented, intended-for-public-use endpoint and data-use permissions are supplied.

## Zero-cost alternatives already present in DarkFinmo

### 1. No API key: local CSV history

The One-Click Analysis CSV flow works locally for user-supplied historical prices, then submits only the validated series to `POST /api/v1/analysis/series` for descriptive calculations. It is not live data and does not create a future-price prediction. Preserve this as the fully offline path.

### 2. No API key: user-triggered research

Research Desk opens Google Search and other direct search links without scraping their pages. Its optional SearXNG fallback uses public community nodes and does not need a paid API key; availability is best-effort and results remain research leads until the user verifies the primary source.

### 3. Free-key daily equity history: Alpha Vantage

DarkFinmo already implements a daily OHLCV adapter via `GET /api/v1/equities/daily?symbol=...` and status via `GET /api/v1/equities/sources`. It uses `ALPHA_VANTAGE_API_KEY`, a strict local daily request cap of 20, and a six-hour response cache; it does not use the provider as a real-time feed. Alpha Vantage's published standard free tier is 25 requests/day and 5 requests/minute; intraday real-time and 15-minute delayed US stock data require premium entitlement. Sources: https://www.alphavantage.co/support/ and https://www.alphavantage.co/documentation/.

The data route remains disabled until (a) a free API key is configured as a Render secret and (b) the operator has reviewed and explicitly approved the relevant use/display rights. Do not toggle `DARKFINMO_ALPHA_VANTAGE_PUBLIC_DISPLAY_APPROVED` merely to bypass the gate. This investigation did not read or change Render secrets.

### 4. Public crypto exchange endpoints

DarkFinmo has separate Coinbase Exchange and Kraken last-trade adapters, but intentionally blocks retrieval/display until both provider permission checks are explicitly approved. They cover only BTC-USD and ETH-USD; they are not an equity fallback and are not enabled by this change.

## Why there is no automatic NSE scraping fallback

NSE's published data-use policy sets out subscription agreements and restrictions on use and redistribution; its website terms also prohibit systematic automated collection. A public webpage being reachable is not permission to scrape or redistribute market data. Sources: https://www.nseindia.com/static/market-data/nse-data-policy and https://www.nse.in/static/nse-terms-of-use.

Twelve Data's current API documentation also requires a key, and its support documentation lists complete India-market coverage under the Ultra plan; it is therefore not a reliable zero-cost Indian-equities fallback. Sources: https://twelvedata.com/docs and https://support.twelvedata.com/en/articles/5335783-trial.

## Recommended delivery sequence

1. Keep FinPilot out of DarkFinmo's runtime; use it only as an optional, non-blocking health/status link if ever needed.
2. Preserve no-key CSV analysis and user-triggered research as the guaranteed zero-cost path.
3. If a free API key is acceptable, configure Alpha Vantage only on the isolated DarkFinmo validation service, retain the 20-request/day guard and six-hour cache, and verify a real end-of-day response plus full provenance before displaying it. Keep display blocked until the provider terms are reviewed.
4. Do not label daily history as live or use it for intraday/trading claims. Never create a buy/sell forecast when source data is missing, stale, or unverified.
5. Add a second equity provider only after the free quota, Indian-symbol coverage, allowed display/redistribution, response timestamps, and provider error behavior are independently confirmed.

## Not done

- No FinPilot API is consumed by DarkFinmo; no quote endpoint could be verified.
- No Alpha Vantage or other API key was created or added.
- No display-rights approval flag was enabled.
- No DarkFinmo production Render service was modified.
- No claim is made that live equities, intraday quotes, or future predictions are now available.