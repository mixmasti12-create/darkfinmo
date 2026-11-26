# Market-data provider access and permission matrix — 2026-11-26

This is a release decision record, not legal advice. It distinguishes technical API access from permission to display, derive, or redistribute data in a public application.

| Source | Current DarkFinMo capability | Public-display/redistribution decision | Next required evidence |
|---|---|---|---|
| NSE / NSE Data | No public adapter; official instrument/calendar references only | Not enabled. Subscriber agreements, permitted purpose and distribution conditions apply. | Exchange/Data & Analytics agreement specifying the website, users, storage, derived-data and redistribution rights. |
| BSE | No public adapter; official instrument/calendar references only | Not enabled. BSE publishes product tariffs with distinct website/mobile redistribution products. | BSE agreement/tariff item explicitly covering intended application use. |
| Alpha Vantage | Existing server-side EOD daily-history adapter; API key and approval gates | Not enabled unless key is present and permitted display use is independently reviewed. A free quota is not a display licence. | Provider terms/permission and symbol/currency/exchange/freshness tests. |
| GetMarketHistory | Existing no-key US daily-summary endpoint | Derived summary only, US-listed symbols only; raw bars withheld and provider terms restrict bulk-reconstructable redistribution. | Continue endpoint probe, actual timestamp/freshness validation, and terms re-review on changes. |
| Twelve Data | No adapter in production | Free Basic is non-display/internal use; not a free public-market-data solution. | An eligible paid/contracted plan and public-display/redistribution entitlement before implementation. |
| Coinbase Exchange | Existing BTC-USD / ETH-USD adapter | Disabled pending provider-specific review/permission. Public endpoint availability alone is not sufficient. | Written terms/permission for non-personal web display, derived output and any redistribution. |
| Kraken | Existing BTC-USD / ETH-USD adapter | Disabled. Kraken documentation states prior permission is required for certain non-personal commercial public-API data uses. | Prior written permission for the exact application use. |

## Design decision

Do not add unofficial NSE/BSE scraping, reverse-engineered endpoints, browser scraping of exchange pages, guessed Yahoo Finance chart endpoints, or proxying through a different DarkFinMo/FinPilot project. A feed is accepted only when its technical contract and intended usage rights are both supported.

## Free-first route

The currently implementable no-additional-spend workflow is:

1. import a timestamped OHLCV CSV that the user is entitled to use;
2. validate chronology, timezones, OHLC consistency and duplicates;
3. record user-declared publisher/source and rights references;
4. keep the manifest source and rights state unverified;
5. run descriptive, historical and walk-forward analysis locally in Trading Intelligence;
6. withhold any market feed, signal or forecast when its source contract is not enabled.

The Market Research page's handoff for NSE/BSE, crypto and intraday work opens Trading Intelligence, where the user can import a permitted OHLCV CSV and preserve its declaration. This does not convert user-provided prices into a live quote.
