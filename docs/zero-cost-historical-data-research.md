# Zero-cost historical market-data workflow

Updated: 2026-11-27

## Decision

DarkFinMo should be historical-data-first when a verified live feed is unavailable. Discover sources with Google Search, verify the source and its current data-use terms, download or export one instrument's daily history, import the CSV in the browser, and run chronological analysis only after the instrument, exchange, interval, timezone and corporate-action treatment are declared.

This is a manual research workflow. It does not turn Google results into quotes, scrape Google Finance, bypass provider rate limits, or make external data publicly available through DarkFinMo.

## 1. Google Sheets historical import

In Google Sheets, enter a formula such as:

`=GOOGLEFINANCE("NASDAQ:AAPL","all",TODAY()-730,TODAY(),"DAILY")`

The `all` historical attribute returns Date, Open, High, Low, Close and Volume where the instrument is supported. For another instrument, change the exchange prefix and ticker. Check the result before exporting; Google does not support most international exchanges and not every attribute is available for every symbol.

1. In Sheets, create a blank sheet and paste the formula into cell A1.
2. Confirm that the returned ticker, exchange and date range are correct.
3. Format the Date column as `yyyy-mm-dd` so the export has ISO dates.
4. Use **File → Download → Comma-separated values (.csv)**.
5. In DarkFinMo → Forecast Intelligence → Import OHLCV history, select **Google Sheets · GOOGLEFINANCE CSV**, enter the exact ticker and exchange prefix, then select the downloaded CSV.
6. Keep the source and rights declaration unverified unless the source terms specifically permit your intended use.

Google documents historical OHLCV fields and the formula syntax, but it also says historical values cannot be accessed through the Sheets API or Apps Script; quotes may be delayed by up to 20 minutes; most international exchanges are unsupported; and the service is not for financial-industry professional use. This is therefore a manual personal-research fallback, not a production quote provider, automatic download service, or professional market-data licence.

Official source: https://support.google.com/docs/answer/3093281

## 2. India: official exchange bhavcopies

For NSE cash equities, use the official **CM-UDiFF Common Bhavcopy Final (ZIP)** from https://www.nseindia.in/all-reports. Extract the CSV before import. The older “CM - Bhavcopy (csv)” and “CM - Common Bhavcopy (csv)” report entries are marked discontinued from 2024-07-08; use the UDiFF ZIP report instead.

For BSE cash equities, use its official Equity Cash UDiFF bhavcopy archive at https://www.bseindia.com/markets/marketinfo/bhavcopy.

The DarkFinMo UDiFF importer is deliberately restricted to CM/STK rows, applies NSE EQ-series and BSE Scrip Group field validation separately, rejects duplicate symbol/date rows, and keeps a ticker only when at least two distinct sessions are present.

A public report download is not a blanket grant to display or redistribute market data. NSE's current data-sharing policy says that data ownership remains with NSE/NSE Data and that redistribution is governed by the relevant agreement; commercial market-data access is priced. Do not upload exchange files to a shared service or publish raw bars without an applicable permission.

Official policy: https://www.nseindia.in/static/market-data/nse-data-policy

## 3. United States: optional no-key historical research sample

GetMarketHistory documents a free no-account daily-bars sample for one US equity ticker over up to the most recent two years, using a dated request once per address every 30 seconds. Other timeframes, several tickers, and bulk requests use its metered/keyed route; this workflow must not call those routes.

Example CSV URL pattern:

`https://getmarkethistory.com/api/v1/bars/stocks/us/AAPL/1d?start=2024-11-27&end=2026-11-27&format=csv`

The provider's terms effective 2026-11-23 give keyless requests the same data licence: internal research/backtesting and derived works are permitted; raw data redistribution or bulk reconstruction is not. The provider says the bars are raw/as-traded, not adjusted for splits or dividends; market data can be late, gapped, revised or wrong; and there is no service-level agreement. Do not expose the raw bars in the DarkFinMo UI, a file download, an API, or a public dataset. Derived metrics may only be used within the provider's restrictions.

Official sources:
- Quickstart: https://getmarkethistory.com/docs/quickstart
- CSV download guide: https://getmarkethistory.com/docs/guides/download-historical-price-data/
- Terms: https://getmarkethistory.com/docs/terms

## 4. Exploratory AAPL sample: 2024-11-27 to 2026-11-27

A single no-key daily CSV query returned 499 AAPL observations from 2024-11-27 through the latest available bar on 2026-11-24. The query's requested end date was 2026-11-27, but the latest source observation was three calendar days earlier. No gap-filled bars were reported by the provider response.

Derived checks from that sample:

| Measure | Result |
|---|---:|
| First close | USD 234.99 (2024-11-27) |
| Latest close | USD 354.19 (2026-11-24) |
| Unadjusted close-to-close price change | +50.726% |
| Daily return observations | 498 |
| Positive / negative / unchanged sessions | 265 / 233 / 0 |
| Daily return standard deviation | 1.825% |
| Annualized daily-return standard deviation (252-session convention) | 28.977% |
| Daily-close maximum drawdown | -33.319% |
| Drawdown peak / trough | 2024-12-26 / 2025-04-08 |

These are historical, unadjusted price calculations, not total returns. They exclude dividends and do not correct the raw close series for corporate actions. The sample was not independently reconciled with a second vendor.

### Exploratory replay of existing DarkFinMo rules

A research-only replay was calculated against the same one-symbol sample using the current trading engine's broad assumptions: next-bar-open entries, 1% equity risk budget, 25% position cap, ATR(14) × 1.5 or 0.5% minimum stop, 2R target, 20-bar maximum hold, 10 bps fees, 5 bps slippage, and stop-first handling when the same bar touches stop and target.

| Rule | Full-sample trades | Full-sample return | Walk-forward observation |
|---|---:|---:|---|
| 20-bar breakout | 15 | +3.481% | 17 trades, +1.433% compounded across 15 non-overlapping 30-bar test folds (60-bar initial warm-up); 6 positive, 6 negative, 3 with no trade |
| 20-bar moving-average reclaim | 17 | +5.596% | Not calculated |
| RSI oversold bounce | 4 | +0.321% | Not calculated |
| Bull-flag rule | 8 | -3.603% | Not calculated |

The unadjusted close-to-close hold return for the same dates was +50.726%; that is a different exposure profile and should not be compared as if it had the same risk, drawdown, capital usage or execution assumptions as the active strategies. Trade-level drawdown in the simulator is measured at completed trade exits, not continuously marked to market.

The replay is exploratory and has not been certified by a test run of the current project source or independently reconciled against another price source. It is one stock and a short period, with very few strategy trades. It cannot establish skill, profitability, calibration, or a production forecast.

## 5. DarkFinMo evaluation rules

- Preserve source name, source URL, retrieval/observation timestamps, exchange, currency, interval, raw/adjusted treatment and declared usage rights in the dataset manifest.
- Keep source identity as **user-supplied / unverified** until independently checked.
- Never silently join different exchanges or currencies for the same symbol.
- Check corporate actions and survivorship bias before comparing long historical windows.
- Use chronological, non-overlapping forward folds; never let a training window see future bars.
- Keep a simple baseline (buy-and-hold or a rolling-prior forecast) alongside every candidate.
- Do not promote UP/DOWN/HOLD forecasts until the existing evidence floor of at least 20 settled, non-overlapping outcomes in each class is satisfied and calibration/benchmark checks pass.
- Do not enable live quotes, public redistribution, workers, broker execution or trading from this workflow.

## Implementation status

The Google Sheets path is a manual CSV import in the browser. It does not connect a Google account, call a Google API, fetch a spreadsheet or upload the imported CSV. Google Search is provided as a user-initiated discovery link. The existing NSE/BSE UDiFF local importer remains separate. No raw AAPL bars from the provider have been committed to this repository.
