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

## Use boundary

This collector is intended for one user's personal research in the current browser. It does not create a public or multi-user quote feed, redistribute provider data, enable paid resale, or train a shared/hosted AI model. Kraken's API guide states that prior permission may be needed for certain non-personal commercial uses of public-endpoint data. Obtain written permission before using the feed for a public, shared, commercial or third-party application. Read and comply with the provider's current terms before connecting.

- Public WebSocket feed documentation: https://docs.kraken.com/api/docs/websocket-v2/trade
- Kraken API use guidance: https://docs-legacy.kraken.com/api/docs/guides/global-intro/
- Kraken terms: https://www.kraken.com/legal/global-terms

The provider's public stream is venue-specific: it represents trades on Kraken, not a consolidated global price. Availability, coverage, timestamp semantics, message delivery and network reachability are not guaranteed by DarkFinMo.

## Dot identity and record fields

Each accepted observation contains:
- schema version;
- provider, endpoint and channel;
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
1. Source Scout — displays the configured public source and connection state.
2. Collection Operator — receives only the requested trade channel and two allowed symbols.
3. Provenance Clerk — fingerprints each accepted event and records timestamp lineage.
4. Integrity Auditor — rejects stale/future/malformed events and suppresses duplicates.
5. Research Analyst — aggregates received trades into one-minute OHLCV bars without filling gaps.
6. Forecast Gatekeeper — exports data for evaluation but does not issue a prediction or bypass the existing forecast/holdout evidence gates.
7. Rights Steward — keeps the collector personal-use-only and records the source terms.

The stream only runs after an explicit user click and stops when the user pauses it or leaves the page. No server worker, broker, order API or trading action is involved.

## Forecast handoff

The CSV contains one-minute bars reconstructed from actual received trades. It is not a full historical backfill. Missing trading minutes are not invented. The exported file can be imported in Forecast Intelligence and then evaluated with that system's existing chronological, non-overlapping validation, baseline comparisons, final holdout and class-count constraints. The Dot Ledger itself never says that a forecast is accurate or profitable.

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
