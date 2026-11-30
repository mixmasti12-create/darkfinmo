# DarkFinMo Data Recovery Core — Dot Ledger

## Purpose

The Dot Ledger is a user-started, browser-local observation collector. It is designed for traceability, duplicate prevention, timestamp integrity and controlled handoff into Forecast Intelligence. "Dot" is an identity/provenance marker, not a stealth mechanism and not a hidden access method.

## Current live source

- Provider: Kraken Spot public WebSocket API v2
- Endpoint: `wss://ws.kraken.com/v2`
- Channel: `trade`
- Symbols: BTC/USD and ETH/USD
- Authentication: public channel; no API key or account token
- Source timestamp: provider `timestamp` on each trade event
- Local timestamps: `retrievedAt` and `receivedAt`
- Storage: IndexedDB in the current browser profile only
- Server upload/sync: none
- Retention: bounded to the latest 5,000 observations in the browser store
- Export: one-minute OHLCV CSV that Forecast Intelligence can import

The collector uses the provider's documented public WebSocket interface; it does not scrape Kraken webpages, imitate another browser, hide its identity, defeat Cloudflare, bypass authentication or evade provider controls.

## Historical candle recovery

The same workspace also supports a user-triggered public Kraken Spot REST OHLC request:

- Endpoint: `https://api.kraken.com/0/public/OHLC`
- No API key or account login is required for the documented public endpoint.
- Supported symbols in this collector: BTC/USD and ETH/USD.
- User-selected intervals: 1, 5, 15, 30, 60, 240, 1440, 10080 and 21600 minutes.
- Kraken returns up to 720 most recent response rows. Its final row is the still-open interval; DarkFinMo excludes it and stores only committed candles. Thus the maximum committed rows can be one fewer than the 720-row response limit.
- Older candles cannot be retrieved through this endpoint. This is a bounded recent-history backfill, not full market history.
- Each candle keeps the provider interval-start timestamp, the local retrieval/receipt time, OHLC, VWAP, volume, trade count, source URL, selected interval, stable dot ID and SHA-256 content fingerprint.
- Historical candles use a separate IndexedDB object store from live trades. Corrected provider records replace the same symbol/interval/timestamp identity while recording the previous hash and incrementing a local revision.
- Export is available only for one symbol and one interval at a time, in Forecast Intelligence's canonical OHLCV CSV format.
- The endpoint's currently open candle is excluded deliberately; missing intervals are not created or interpolated.

For deeper history, Kraken publishes downloadable OHLCVT ZIP archives. These contain separate CSV files by pair and intervals from 1 minute to 1 day and beyond. The full archive is large and must be downloaded and extracted manually; the current Data Recovery REST button does not download multi-gigabyte archives or claim to import them automatically. Use the official archive page linked in the UI and inspect its manifest/source details before importing any data.

The REST endpoint and archive both describe Kraken venue data only. They are not consolidated market prices or guaranteed global prices.

## Use boundary

This collector is intended for one user's personal research in the current browser. It does not create a public or multi-user quote feed, redistribute provider data, enable paid resale, or train a shared/hosted AI model. Kraken's API guide and website terms may require prior written permission for third-party applications and non-personal/commercial use. Before enabling either REST backfill or the WebSocket stream, review the current provider terms and obtain any required written permission for this third-party interface. The consent control is an explicit user attestation; it is not proof that permission has been granted.

- Public WebSocket feed documentation: https://docs.kraken.com/api/docs/websocket-v2/trade
- Public REST OHLC documentation: https://docs.kraken.com/api/reference/market-data/get-ohlc-data
- Downloadable historical OHLCVT archives: https://support.kraken.com/articles/360047124832-downloadable-historical-ohlcvt-open-high-low-close-volume-trades-data
- Kraken API use guidance: https://docs-legacy.kraken.com/api/docs/guides/global-intro/
- Kraken terms: https://www.kraken.com/legal/global-terms

The provider's public stream is venue-specific: it represents trades on Kraken, not a consolidated global price. Availability, coverage, timestamp semantics, message delivery and network reachability are not guaranteed by DarkFinMo.

## Dot identity and record fields

Each accepted observation contains:
- schema version;
- provider, endpoint and channel or REST request mode;
- symbol and venue;
- provider trade ID;
- side, order type, price and quantity;
- original provider event timestamp and normalized ISO timestamp;
- local receipt/retrieval timestamps;
- deterministic SHA-256 content hash and stable `DFM.DOT.v1.*` identity;
- explicit personal-research usage classification and quality checks.

Replayed trade IDs are idempotently deduplicated. Provider timestamps are never replaced by local time. Old, future-dated, malformed, unsupported or non-positive observations are rejected, not silently repaired.

## Operating agents

These are deterministic, bounded software agents—not independent LLMs or background workers:
1. Source Scout — displays the configured public WebSocket/REST source and connection state.
2. Collection Operator — receives only the user-requested trade channel and two allowed symbols.
3. Provenance Clerk — fingerprints accepted events/candles and records provider-to-retrieval timestamp lineage. A local hash is not a provider signature.
4. Integrity Auditor — rejects malformed/future/stale trade events, validates OHLC ranges/chronology and suppresses duplicate identities.
5. History Retriever — fetches user-requested public OHLC candles, excludes the current open candle, keeps historical OHLC records separate from live ticks and records any local candle revisions.
6. Research Analyst — aggregates live trades into one-minute OHLCV bars and inspects historical candles without filling gaps.
7. Forecast Gatekeeper — exports data for evaluation but does not issue a prediction or bypass the existing forecast/holdout evidence gates.
8. Rights Steward — keeps the collector personal-use-only and records the source terms.

The stream only runs after an explicit user click and stops when the user pauses it or leaves the page. No server worker, broker, order API or trading action is involved.

## Forecast handoff

The live-trade CSV contains one-minute bars reconstructed from actual received trades. It is not a full historical backfill. A separate historical CSV can be exported from the committed REST OHLC candle ledger for one selected market and interval. Missing candles are not invented. Both exports can be imported in Forecast Intelligence and then evaluated with that system's existing chronological, non-overlapping validation, baseline comparisons, final holdout and class-count constraints. The Dot Ledger itself never says that a forecast is accurate or profitable.

## Sources that remain gated

- NSE: automated collection of the NSE website is disallowed by its website terms. Real-time feeds are a separately subscribed/licensed product. Use the existing manual UDiFF EOD import only when the source and applicable data-use rights permit it.
- BSE: continue to use official user-selected files or data products covered by the applicable agreement; no undocumented endpoint scraping.
- Coinbase Market Data: excluded from the AI forecast/research collector because its current terms prohibit third-party display/redistribution and AI/ML model training or improvement without express written consent.
- SEC EDGAR: no-key issuer filing/facts APIs exist, but automated access needs a declared, contactable User-Agent and fair-access controls. Existing company-facts coverage remains subject to its configuration status.
- RBI, World Bank and Eurostat: useful for historical or periodic macroeconomic series, not live exchange quotes. Store each observation's source publication date separately from local retrieval time.

## Limitations

- No free, no-key source discovered here provides licensed real-time NSE equities/options/futures quotes for public redistribution.
- The current live stream is crypto-only and Kraken-venue-specific.
- The app must not turn provider API reachability into a claim that redistribution or commercial display is licensed.
- The collector's IndexedDB is browser-local; clearing browser data or changing devices will not sync or restore it. Export backups regularly.
- The REST OHLC endpoint is limited to the latest 720 response rows per pair/interval, and its open final candle is excluded. Downloaded OHLCVT archives are much larger and are not automatically imported by the current screen.
