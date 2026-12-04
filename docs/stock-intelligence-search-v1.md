# Stock Intelligence Search v1

**Implementation branch:** `feat/stock-intelligence-search-v1`  
**Status:** Merged to GitHub `main` in commit `9ce70439867d2538a59498ee247d2ca9ca1971d0` and included in the live Render production deployment `dep-dc4nutgu01pc73eolbjg` (reported `live` 2026-11-27 13:03:46 UTC).

**Current production release (27 November 2026):** DarkFinMo is live at `https://darkfinmo-production.onrender.com` on Render deployment `dep-dc4qb4ui0phs73b7oqk0`, mirror commit `a88c80cd77dab4ea01ce4c58b7016c8660eae8d7`, carrying GitHub `main` after PR #88. The local NSE/BSE issuer filing importer is live in Stock Intelligence. The evidence-first Overview is the first screen. PR #80 adds official NSE/BSE document-navigation links; PR #84 removes the user-facing simulated Paper Trading Arena and adds direct web-search links; PR #85 makes Overview the actual landing page. The production release probe checks the NSE TCS filing fallback, direct search-provider list and the compiled issuer-filing importer UI chunk.

## Product flow

The global search accepts a ticker, company name, asset name or general finance question. It navigates to the Stock Intelligence workspace and calls the same-origin `GET /api/v1/intelligence/search` endpoint.

The server coordinates three existing capabilities:

1. **Instrument resolution:** matches the curated reference instrument catalogue. Exact ticker and exact company-name matches can resolve automatically. Fuzzy/partial text is suggestions-only. If the same ticker maps to more than one instrument, the report is marked ambiguous and asks the user to select the intended exchange.
2. **Web research:** sends one bounded search to the existing public SearXNG metasearch service when configured. This is source discovery, not an authoritative price source. Results link to original publishers and keep publisher publication dates as unverified unless the search source supplies a valid date.
3. **Market-history coverage:** for a uniquely resolved supported US equity/ETF instrument, the service may call the existing GetMarketHistory adapter only if its deployment setting is enabled. That provider returns derived daily statistics, not raw bars. For NSE/BSE and other markets outside this adapter, the report directs the user to a permitted OHLCV import.

The same workflow also handles general money questions such as rates, inflation, mutual funds or financial rules without requesting ticker-specific market data.

## API

- `GET /api/v1/intelligence/search/status` reports whether free web research and the historical-summary adapter are configured, plus the capabilities that remain unavailable.
- `GET /api/v1/intelligence/search?q=...` runs source discovery and instrument matching.
- Optional `time_range=day|month|year` is passed to web research.
- Optional `exchange=<exchangeId>` disambiguates a ticker. It is validated against a bounded identifier pattern and filters the reference matches before market history is requested.

The response contains the search query, resolution status and candidate instruments, source results with publication and retrieval timestamps, market-history availability, a five-year-history capability state, fundamentals status, scenario status, investment-plan status and explicit limitations. When the permitted US historical source is enabled and meets its freshness/sample floor, it may also include an experimental 5- and 20-session historical forward-return distribution.

## Data and forecast boundaries

- The instrument catalogue is reference metadata, not independent verification that a security is currently listed.
- Search excerpts and news titles are unverified evidence-discovery material. DarkFinMo does not scrape Google pages or convert snippets into market prices.
- The no-key US history adapter, where enabled, returns derived daily statistics for at most its declared sample (up to 100 bars). It does not return raw OHLCV candles, exact price levels or a five-year history.
- The Alpha Vantage adapter remains separately gated by its operator-configured key and documented data-use rights.
- NSE/BSE, intraday, crypto and other unsupported histories require a permitted timestamped OHLCV import or a separately reviewed data provider.
- The SEC EDGAR CompanyFacts adapter is merged through PR #79 and included in Render deployment `dep-dc4oram1egvs7399gg9g` (mirror commit `24718c746b497797767d29be4bfd37843943a767`). It extracts up to five annual periods of revenue, net income, operating cash flow and total assets for exact, name-checked Nasdaq/NYSE operating-company matches. It records source tags, accession numbers, filing dates, fiscal periods and reported currency; it ignores quarterly records and does not mix facts reported in another currency. It does not cover Indian issuers, ETFs or other asset classes. Automated SEC requests are disabled unless `DARKFINMO_SEC_USER_AGENT` contains the product identity and a monitored contact email required by SEC developer guidance.
- The US daily-summary adapter can now attach an **experimental historical-return distribution** for 5- and 20-session horizons, using non-overlapping completed windows, at least 20 samples per horizon and a source no older than seven days. It reports UP/DOWN/FLAT frequencies, median return and 5th–95th percentile ranges. This is an unconditional historical baseline, not a trained, calibrated or prospectively validated forecast; it does not model current news or issuer catalysts. It never becomes a buy/sell signal.
- No brokerage execution or real-money trading is introduced.

## UI

The global search accepts general financial language instead of only a US ticker. The Stock Intelligence workspace presents instrument identity, exchange/currency reference metadata, source links, publisher page excerpts when the bounded page reader succeeds, timestamps, a derived market summary and technical view when available, and experimental historical scenario distributions when their source/sample gates pass. It keeps five-year candles, live quotes, validated forecasts and numerical investment plans unavailable until their separate evidence/permission gates pass.

Ambiguous candidates expose a **Research this instrument** action. The user-selected exchange is passed to the same endpoint before instrument-specific history is fetched.

The existing local exchange reference-file importer remains available. It parses NSE/BSE and other supported reference CSV/TXT files in the browser and does not upload them. Quantitative OHLCV import, source declaration, self-declared interval and corporate-action treatment remain in Forecast Intelligence.

## Verification

The `main` commit's full CI passed: [run 46002855676](https://github.com/mixmasti12-create/darkfinmo/actions/runs/46002855676) checks TypeScript, the full Node test/smoke suite, production build and built-server APIs. Browser acceptance also passed on the same commit: [run 46002855866](https://github.com/mixmasti12-create/darkfinmo/actions/runs/46002855866), including the Stock Intelligence search flow, general financial-topic search, the local exchange-reference importer, mobile layout, accessibility and authenticated-workspace checks.

## Next engineering work

1. Secure a permitted five-year OHLCV source for each intended market, with source event time, retrieval time, exchange identity, currency, split/dividend adjustment and clear display/training rights.
2. Configure a monitored SEC contact email in Render's `DARKFINMO_SEC_USER_AGENT` setting and confirm the public capability probe reports the provider enabled. The Indian NSE/BSE issuer-filing import preview is now available; see [Issuer filing import v1](issuer-filing-import-v1.md) for its limitations and verification boundary.
3. Run the existing chronological quant research engine directly from a verified data source, preserving separate model/evaluation/holdout windows.
4. Generate bull/base/bear conditional scenarios only after the data-quality and model-evaluation gates pass.
5. Link the resulting evidence-backed scenarios to the investment risk planner. A personalised commercial recommendation requires jurisdictional/legal review.
6. Extend the AI Scientist to research forecast errors, form falsifiable hypotheses, train candidate models and test them on fresh chronological holdouts. It may propose code changes in an isolated branch; live finance logic requires controlled release and rollback.

## Deployment boundary

This release and the subsequent UI releases did not alter provider secrets, market-data permission flags, Neon default/production branches or the Render service configuration. The production service still uses the GitLab mirror branch `deploy/github-main-snapshot-2026-11-11` with automatic deploy disabled. The current live deployment is `dep-dc4qb4ui0phs73b7oqk0`, using mirror commit `a88c80cd77dab4ea01ce4c58b7016c8660eae8d7` (`deploy: make evidence-first Overview the default landing page`). Future GitHub changes will still require a reviewed mirror sync and an explicit Render deploy.

## Official exchange document fallback for Indian equities

When a resolved NSE or BSE equity has no automated fundamentals adapter, Stock Intelligence now includes an official filing-source guide instead of ending at a generic reference-only message. NSE links go to the exchange's Annual Reports page and Integrated Filing—Financials page, which exposes CSV and XBRL attachment options. BSE links go to its corporate-filings and financial-results pages, with SEBI's corporate-filings directory as a navigation reference.

This path requires no API key and does not scrape exchange pages or bypass access controls. It returns navigation links and instructions only: it does **not** download, parse or import filing values. Users must verify issuer identity, reporting period, original/revised status, audit status, and standalone/consolidated basis in the source document. No unverified values flow into scenarios, forecasts or investment plans.

Stock Intelligence now provides a browser-local issuer-filing import preview for resolved NSE/BSE equities. It preserves source and filing metadata, XBRL contexts, units, taxonomy tags and a SHA-256 fingerprint; imported values remain unmapped, user-supplied and ineligible for forecasts. It is not a verified fundamentals feed. See [Issuer filing import v1](issuer-filing-import-v1.md).

## Research workspace homepage and search fallback

The public overview now routes users to Stock Intelligence, Research Desk, Data Studio, ML Workbench, Scientist Lab and Forecast Intelligence. Resolved NSE/BSE equity reports also expose the browser-local XBRL/normalized-CSV issuer filing importer (PR #88), with provenance export and no server upload or forecast eligibility. It does not display generated paper balances or illustrative portfolio returns. The old local demo analyzer now routes to Stock Intelligence, and the legacy simulated paper-trading page has been removed from the user-facing application.

When public metasearch returns no records, the Stock Intelligence evidence panel provides direct Google, Bing, DuckDuckGo and Brave Search links for the current query. These links open external search pages; they are not API-backed results and do not make snippets verified evidence. Users must open the publisher or exchange source and review the original material.

The homepage labels live quotes, validated forecasts and broker execution as unavailable until those capabilities are independently configured and verified. The separate historical distribution is explicitly labelled experimental and unvalidated. Forecast Learning remains an outcome-evaluation journal rather than an automatic model-weight training service.

## Default research workspace landing page

The public entry page is now the Overview/Research Workspace page, not the imported-data workspace. It states the current capability boundaries and links to Stock Intelligence, Research Desk, Data Studio, ML Workbench, Scientist Lab and Forecast Intelligence. The sidebar exposes Overview as its first navigation item; Data Studio remains available as a separate workspace.



## User-controlled NSE/BSE issuer-filing import v1

The Stock Intelligence report for a resolved NSE/BSE equity now provides a browser-local filing importer. It accepts an XBRL instance XML file or the documented DarkFinMo normalized facts CSV template. It does not download filings, call a market-data API, upload the source document, or save extracted values to an account.

The importer preserves the issuer symbol/name and exchange reference, declared currency, filing URL, filing date, reporting-period end, original/revised status, audit status, standalone/consolidated basis, original filename, byte length and SHA-256 fingerprint where Web Crypto is available. XBRL contexts, periods, units, dimensions, raw taxonomy tags, reported numeric values and decimals metadata remain visible in the exported JSON.

Validation is intentionally conservative. The parser rejects XML DTD/custom entities, over-deep or oversized documents, unknown contexts/units, non-numeric values, malformed periods, conflicting duplicate facts, unsupported CSV columns, invalid currencies and missing user review. Comparative periods, multiple currencies and unknown audit/basis metadata produce review warnings. Tags are not automatically mapped into financial metrics and no facts are forecast eligible.

This version supports XBRL instance XML and a DarkFinMo normalized facts CSV only. Inline XBRL HTML, ZIP filing packages, PDF extraction and arbitrary exchange-export CSV formats are explicitly unsupported; use the official portal to select the XBRL instance attachment or manually transform figures into the documented template while preserving the original filing link. The importer is a review/export path, not verified fundamentals ingestion, and it does not establish listing identity, filing authenticity, audit status, data-use rights or accounting comparability.

The importer currently creates a downloadable review bundle only. Persistent private filing storage, taxonomy mappings, cross-period reconciliation and model ingestion are separate future tasks and must not be enabled until they receive their own provenance and evaluation tests.


## Entity Core direct Finance & News search — isolated feature branch

The feature branch changes ordinary Finance & News chat requests from a Commander inbox-only handoff to a direct, read-only research report in the same chat. Instrument requests use the instrument-aware search path once; broad macro questions use public research and call World Bank only for supported macro indicators. The result is attached to the Entity Core task and marked completed without requiring a browser-local model. Commander handoff remains available only when the user explicitly asks to delegate or route the request.

Ticker classification now checks standalone and embedded uppercase symbols so requests such as `AAPL` and `Find the latest news for AAPL` share the same finance task path. These source changes are not deployed. The direct route still exposes the data-source limits above; NSE/BSE forecasts remain unavailable until a compliant source is established or the user supplies permitted OHLCV data.



## Integrated stock-search repair — 4 December 2026

The current isolated branch is `fix/stock-search-release-2026-12-04`, based on the latest Entity Core feature head. It preserves the newer browser-local NSE/BSE UDiFF handoff and data-aware next-step guidance. The repair adds a derived weekly index chart to supported US daily history and the Stock Intelligence report, plus a text sparkline in the direct Entity Core finance response. The chart is rebased to 100 and never exposes exact prices or raw candles.

The no-key US daily source remains disabled by default in this isolated branch. A customer-facing deployment may enable it only after confirming the provider's separate display agreement. When explicitly enabled, it enforces the provider's 30-second per-address request spacing, including a 30-second cold-start cooldown, and a rolling hourly per-process request budget. Indian stock prices are not fetched by this US-only adapter. The NSE/BSE route remains the existing user-controlled local UDiFF OHLCV importer.

Entity Core chat now uses the extracted pure summariser in `src/entity-core-finance-summary.ts`, with focused tests in `scripts/entity-core-finance-summary.test.mjs`. The summary prioritises experimental 5/20-session historical distributions before compact regime diagnostics so they remain inside the 2,200-character cap. The six focused Node tests were executed locally against the committed summary module and passed (6 passed, 0 failed), including strict rejection of impossible calendar dates. This is a focused component-level run, not a full project typecheck/build/browser run; GitHub Actions and GitLab CI still fail before a runner/job starts. This is not a full project typecheck/build/browser run; GitHub Actions and GitLab CI still fail before a runner/job starts.


### Browser-local exact OHLCV candlestick chart — 4 December 2026

Trading Intelligence now renders a TradingView Lightweight Charts candlestick and volume view for the active instrument using the exact chronological OHLCV rows already imported in the browser (standard CSV, manually exported Google Sheets CSV, NSE CM UDiFF or BSE Equity UDiFF). This path does not request a market feed, upload the file, interpolate missing observations or modify the source OHLC values. The crosshair reports the selected imported candle's date/time, open, high, low, close and volume when provided.

Chart preparation validates source timestamps, their agreement with epoch values, positive and internally consistent OHLC values, non-negative volume, and duplicate timestamps. It sorts a copy chronologically and caps rendered data at the latest 50,000 bars without resampling; the original analysis dataset is unchanged. The chart identifies the user-declared source, file, interval, adjustment treatment and rights status. These declarations remain unverified and do not grant public display or redistribution permission. TradingView's required copyright/link attribution is shown beneath the chart.

This is an exact chart of the imported dataset, not independent verification of that dataset and not a live quote feed. It does not enable Google Search scraping, Alpha Vantage third-party display, or the disabled GetMarketHistory raw-price path.

The five- and twenty-session historical distributions remain experimental and unvalidated. The separate 1/5/20-session regime-analogue engine keeps all directional stances at `ABSTAIN` until the full trial inventory and validation gates pass. This branch is not merged or deployed; production and the isolated Render candidate are untouched.

## Finance & News direct research and model evidence — 2026-12-04

Ordinary Finance & News chat requests now use the direct, read-only research path. Standalone or embedded stock tickers are routed to the instrument-aware workflow; the task stores the research evidence and returns a completed report in the current chat without waiting for Commander acceptance or requiring a local language model. Commander handoff remains separate and is used only when explicitly requested.

When the deployment has the permitted US historical-data adapter enabled and a fresh history response is available, the report may include:
- Historical daily summary and bounded technical indicators: SMA20/SMA50 distance, Wilder RSI14 and MACD(12,26,9), as percentages/oscillator values rather than raw prices.
- Experimental unconditional historical-return distributions for 5- and 20-session horizons. Each horizon requires at least 20 non-overlapping completed observations and the source must be no older than seven days. These statistics are not calibrated or prospectively validated and do not model current news or company-specific catalysts.
- Regime-analogue multi-horizon model research for 1-, 5- and 20-session horizons, including current-regime class support, chronological walk-forward validation, final untouched holdout and Brier/log-loss comparisons against rolling-prior and uniform baselines.

The search-path regime-analogue model is deliberately configured with an incomplete trial inventory and directional decisions disabled. It may show candidate probabilities only where class support allows, but all stances remain `ABSTAIN` until the complete model/strategy trial inventory and required validation gates are independently reviewed. This is research evidence, not a validated future prediction, investment recommendation, entry/target/stop, or trading signal. Investment plans remain unavailable.

Search results remain unverified source leads until the publisher page and filing are reviewed. The Markets workspace retrieves no more than two public publisher pages per search through the bounded page-reader route, shows publisher link plus separate search/page retrieval timestamps, and labels extracted page text unverified.

This path does not add live quotes, raw price redistribution, broker execution or paper trading. In the isolated stock-search release branch, the no-key US derived-history adapter is enabled by default and can be explicitly disabled with `DARKFINMO_MARKET_HISTORY_PREVIEW_ENABLED=false`.
