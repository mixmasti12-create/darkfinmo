# Stock Intelligence Search v1

**Implementation branch:** `feat/stock-intelligence-search-v1`  
**Status:** Implemented and CI-validated on the feature branch; not yet merged or deployed.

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

The response contains the search query, resolution status and candidate instruments, source results with retrieval time, market-history availability, a five-year-history capability state, fundamentals status, scenario status, investment-plan status, forecast abstention and a list of explicit limitations.

## Data and forecast boundaries

- The instrument catalogue is reference metadata, not independent verification that a security is currently listed.
- Search excerpts and news titles are unverified evidence-discovery material. DarkFinMo does not scrape Google pages or convert snippets into market prices.
- The no-key US history adapter, where enabled, returns derived daily statistics for at most its declared sample (up to 100 bars). It does not return raw OHLCV candles, exact price levels or a five-year history.
- The Alpha Vantage adapter remains separately gated by its operator-configured key and documented data-use rights.
- NSE/BSE, intraday, crypto and other unsupported histories require a permitted timestamped OHLCV import or a separately reviewed data provider.
- Company fundamentals are discoverable through links, but this version does not ingest, reconcile or calculate audited financial metrics.
- Bull/base/bear scenarios, validated forecast probabilities, buy/sell signals, stop-loss, targets and numerical investment plans are **not generated** by this search workflow. It returns an abstention until the required verified history, corporate-action handling, risk inputs and validated model output exist.
- No brokerage execution or real-money trading is introduced.

## UI

The global search accepts general financial language instead of only a US ticker. The Stock Intelligence workspace presents instrument identity, exchange/currency reference metadata, source links, timestamps, a derived market summary when available, coverage cards for five-year candles/fundamentals/forecast, and explicit reasons when scenarios or an investment plan cannot yet be produced.

Ambiguous candidates expose a **Research this instrument** action. The user-selected exchange is passed to the same endpoint before instrument-specific history is fetched.

The existing local exchange reference-file importer remains available. It parses NSE/BSE and other supported reference CSV/TXT files in the browser and does not upload them. Quantitative OHLCV import, source declaration, self-declared interval and corporate-action treatment remain in Forecast Intelligence.

## Verification

The feature branch's latest full CI run checks TypeScript, all Node tests, production build and built-server smoke. Browser smoke checks cover global search, Stock Intelligence report rendering, general financial-topic search, the legacy local exchange-reference importer, responsive layout and accessibility. Use the GitHub Actions status for the exact tested commit in this branch.

## Next engineering work

1. Secure a permitted five-year OHLCV source for each intended market, with source event time, retrieval time, exchange identity, currency, split/dividend adjustment and clear display/training rights.
2. Ingest company filings and fundamentals from official sources with document timestamps, fiscal periods and restatement handling.
3. Run the existing chronological quant research engine directly from a verified data source, preserving separate model/evaluation/holdout windows.
4. Generate bull/base/bear conditional scenarios only after the data-quality and model-evaluation gates pass.
5. Link the resulting evidence-backed scenarios to the investment risk planner. A personalised commercial recommendation requires jurisdictional/legal review.
6. Extend the AI Scientist to research forecast errors, form falsifiable hypotheses, train candidate models and test them on fresh chronological holdouts. It may propose code changes in an isolated branch; live finance logic requires controlled release and rollback.

## Deployment boundary

This feature branch does not alter provider secrets, market-data permission flags, Neon default/production branches or Render settings. The configured Render production service still uses an older GitLab snapshot branch with automatic deploy disabled. Merging this PR to GitHub `main` alone will therefore not make the feature live; a reviewed mirror sync and explicit Render deploy remain separate release steps.
