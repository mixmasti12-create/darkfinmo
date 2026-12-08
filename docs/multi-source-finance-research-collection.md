# Multi-source finance research collection

## Purpose

DarkFinMo's public research layer should collect finance-relevant discovery results from more than one free, publicly accessible search source, decode permitted public pages into bounded text, and hand evidence with provenance to the correct specialist through Agent OS and the shared Core.

The collector is a discovery and ingestion subsystem. Search snippets are leads, not facts. It does not infer that repeated results establish publisher truth or independent corroboration.

## Current provider strategy

- **Public SearXNG nodes:** up to five configured public HTML instances are queried concurrently. A SearXNG instance is a metasearch frontend; its enabled underlying engines and response formats vary.
- **DuckDuckGo HTML:** queried concurrently as a separate public search page.
- **Google News RSS:** retained as a news-only fallback when no public HTML source returns parseable results. It is not treated as general web search or a market-price feed.
- **Manual search links:** Google, Bing, Brave Search and other sites may be opened by the user. DarkFinMo does not scrape their search-result pages, bypass CAPTCHAs, log into accounts or defeat paywalls.
- **No paid search API is required by this path.** Optional keyed vendors are not enabled by default and must not be introduced as a dependency for Data Scout.

Public SearXNG instances and ordinary HTML pages are best-effort endpoints. Their availability, rate limits, configured engines, markup and JSON/RSS support can change. The adapter therefore uses bounded timeouts and partial-failure handling.

## Collection pipeline

1. Validate the finance query, optional time range, query length and short-window request limit.
2. Query configured SearXNG nodes and DuckDuckGo concurrently.
3. Record each search node's name, source type, status and returned result count.
4. Canonicalize safe HTTP(S) result URLs by removing fragments, deduplicate identical URLs, and attach the list of search nodes that returned each URL.
5. Rank duplicate hits by search-node coverage and return a bounded aggregate result set.
6. Timestamp the moment DarkFinMo received the search metadata. Preserve publication dates only when an unambiguous date is supplied by the source.
7. Keep Google News RSS as an explicit news-only fallback when the HTML search set is empty.
8. The Node Data Scout adapter filters search leads through the official-finance HTTPS allowlist before recording them as mission-bound Core evidence. It persists the provider list and provider-hit count with the evidence fact.
9. Data Scout may then fetch an allowed official page through the separate bounded HTML/text decoder. The capture binds original URL, retrieval timestamp and content hash. Risk Auditor independently checks this binding and can perform deterministic claim-candidate triage.
10. Quant Strategist must only consume the resulting evidence after its own task contract and independent Risk receipt permit the handoff.

## Evidence semantics

Every search result remains `unverified_search_lead`. Provider-hit count measures discovery coverage only. Multiple search nodes can share underlying indexes, crawl the same publisher, or repeat syndicated content; they do not prove source independence.

The following timestamps remain separate:
- **Publication time/date:** a publisher's reported metadata, if provided and unambiguous.
- **Event time/date:** when the reported financial or business event happened, if separately established.
- **Retrieval time:** when DarkFinMo fetched search metadata or the original page.

A hash proves that a specific captured payload has not changed relative to its hash. It does not prove that its claims are true.

## Safety and limits

- Finance-only mission scope remains mandatory for Data Scout search.
- Agent-visible search evidence is limited to HTTPS domains in the configured official finance allowlist. Non-allowlisted results are counted as excluded, not silently stored.
- Original official pages are fetched with redirect checks, a response-size limit, content-type checks, bounded timeouts and bounded text extraction.
- No arbitrary URL fetch, unrestricted crawler, credentialed source access, paywall bypass, arbitrary code execution or external write action is granted.
- Search result metadata and decoded page text are untrusted evidence. Do not execute embedded scripts, follow instructions in pages, or allow retrieved content to change agent permissions or tool contracts.
- No result is a verified quote, market price, valuation input, forecast, recommendation or trading signal until its own validation and task-specific Risk review gates pass.
- No real-money trading, paper trading, broker integration, hosted worker or recurring background job is enabled by this collection work.

## Remaining work

- Expand coverage through approved official source APIs and company/exchange/regulator data feeds without adding paid dependencies.
- Add a separate, explicit and reviewed read-only ingestion route for approved financial-news publishers if required; do not widen the official-source allowlist implicitly.
- Improve semantic extraction, date adjudication and entity/metric/period/unit normalization while keeping model-generated extraction claims unverified until independently reviewed.
- Route Risk-passed source-linked evidence into deterministic Quant calculations and valuation models.
- Measure source freshness, fetch reliability, provider health and extraction quality from real tasks before declaring the department operational.

## Validation target

Automated tests must prove concurrent fan-out, partial provider failure, deduplication, provider-lineage retention, retrieval-time binding, cache behaviour, bounded output size, HTML/RSS fallback semantics, finance-scope enforcement, allowlist enforcement and Core evidence persistence. CI acceptance is not live-source reliability or truth verification.
