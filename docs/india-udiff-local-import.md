# Local NSE/BSE UDiFF historical import — 2026-11-27

## Status

Implemented in the GitHub feature branch `feat/india-udiff-import-and-two-year-us-history`. It is not live until its pull request passes CI/browser checks, merges to `main`, is synchronized to the Render GitLab mirror and receives a successful manual Render deployment.

## Purpose

Forecast Intelligence can now accept locally selected daily cash-market bhavcopy files using the official exchange UDiFF column vocabulary. This is a file-import route for user-controlled historical research, not an exchange API, automated download service or public market-data feed.

- [NSE All Reports](https://www.nseindia.in/all-reports) — choose “CM-UDiFF Common Bhavcopy Final”; extract the CSV from each downloaded ZIP before selecting it in DarkFinMo.
- [BSE Historical Bhavcopy](https://www.bseindia.com/markets/marketinfo/bhavcopy) — choose the Equity Cash UDiFF bhavcopy archive and extract the CSV where the selected download is compressed.
- [NSE Forms & Formats / UDiFF](https://www.nseindia.in/static/resources/forms-formats-members) — official file-format guidance and sample/test files.
- [NSE Data Sharing & Usage Policy](https://www.nseindia.in/static/market-data/nse-data-policy) — review before any use beyond locally permitted research.

## Accepted UDiFF layout

The importer recognizes the ISO-tagged cash-market fields by name, not by column position:

- `TradDt` — ISO trading date, `YYYY-MM-DD`
- `Sgmt` — segment; only `CM` is accepted
- `FinInstrmTp` — instrument type; only `STK` is accepted
- `TckrSymb` — ticker
- `SctySrs` — venue-specific classification: NSE must be `EQ`; for BSE it is the scrip-group field, defined as `Char(2)` in BSE’s public standardized EOD format. BSE `STK` rows therefore accept a non-empty alphanumeric group code of up to two characters rather than requiring `EQ`.
- `OpnPric`, `HghPric`, `LwPric`, `ClsPric` — daily OHLC
- `TtlTradgVol` — traded volume

NSE and BSE UDiFF share the common ISO-tag vocabulary, but `SctySrs` does not mean the same thing for both exchanges: NSE uses the equity settlement series `EQ`, while BSE uses a scrip-group code. BSE’s public standardized EOD format defines the `SctySrs` tag as “Scrip Group” with a `Char(2)` field ([BSE format document](https://www.bseindia.com/downloads1/Annexure1_EOD_File_Formats_Equity_segment_Trading_side.pdf)). The importer validates that width and a conservative alphanumeric character set rather than applying an NSE-only `EQ` filter. The selected exchange remains a user assertion and is not cryptographically authenticated from the file.

## Import behaviour and limits

- Select one or more CSV files from the same exchange and the same CM daily bhavcopy format. At least two distinct trading dates are needed for each retained instrument.
- The importer filters out non-CM segments, non-STK instrument types, unsupported venue-specific series/group values and rows with zero prices. NSE is restricted to EQ; BSE accepts its alphanumeric scrip-group codes. This avoids mixing derivatives, debt, ETFs/other instrument classes and unrelated records into one ticker history.
- Symbols with only one usable observation across the selected files are excluded. Repeated symbol/date records are rejected; select each daily file only once.
- OHLC values, dates, volume, row widths, file sizes and supported column names are validated. Files are parsed in the browser and converted to the existing chronological OHLCV format.
- Source files are bounded to 5 MiB each, 20 MiB combined and 100 files. Normalized output remains within the existing 2 MiB Forecast Intelligence limit.
- Symbols containing ampersands (for example `M&M`) are accepted throughout the local instrument, dataset and corporate-action validation path.
- The imported interval is `1d`, because UDiFF CM Bhavcopy is a daily file. Corporate-action treatment remains unknown unless the user separately supplies reviewed adjustment data.

## Provenance and rights boundary

The source name and reference are prefilled from the chosen venue's official navigation page, but the selected file is not verified against that page. Instrument identity, file authenticity, adjustment state and permitted usage remain user-supplied/unverified. The importer does not authenticate a publisher, crawl exchange pages, fetch data, upload a file, persist it to Neon, or claim that public download access is a redistribution licence.

NSE's data policy and exchange subscriber terms must be reviewed before commercial/public display, redistribution or building a shared feed. A user-provided file may be used only in ways permitted by the user's own rights and applicable agreement. DarkFinMo's interface keeps the rights declaration at `unknown_unverified` by default and does not elevate it automatically.

The import is available to the existing local Forecast Intelligence workflow. It does not automatically create a forecast, recommendation or model-weight update. Existing chronological validation, non-overlapping outcome windows, uniform/rolling-prior comparisons and the minimum 20 settled UP, DOWN and HOLD outcomes per required evidence class remain unchanged.

## Verification targets

The implementation includes unit tests for NSE EQ filtering, representative one- and two-character BSE scrip-group values, multi-date aggregation, non-CM/non-STK filtering, malformed group values, one-observation instruments, duplicate dates, invalid dates/numbers/OHLC, size limits and ampersand tickers. The Forecast Intelligence browser smoke imports two UDiFF fixture dates, verifies the ticker/exchange and daily interval, then restores its existing synthetic test dataset.

