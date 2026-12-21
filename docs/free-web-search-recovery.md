# Free web search and public page recovery

## Purpose

Research Desk includes a user-controlled workflow for finding public web pages, bringing the selected page text back into DarkFinMo, and reviewing it in the browser without a paid search product, API key or external AI model.

## Flow

1. The browser submits a query to DarkFinMo's own /api/v1/research/search route.
2. The server searches ordinary HTML pages from a small set of community SearXNG nodes. If those fail, it tries DuckDuckGo's ordinary HTML search page. It does not request SearXNG JSON search output or scrape Google result pages.
3. The user opens the original result in a separate tab or selects Bring into analysis. When community search is unavailable, the user can search directly in Google/Bing/Brave and paste a copied public source URL into the manual import field.
4. The server retrieves only a public HTTPS page on port 443. It resolves the host, rejects private/reserved IPv4 destinations, pins the connection to the checked public address, validates redirects, and limits the page to 1 MB and two redirects with a bounded timeout.
5. DarkFinMo extracts the page title, description, optional unambiguous publication date, headings and readable text. It records original URL, final URL, canonical URL and DarkFinMo's retrieval timestamp.
6. The browser computes descriptive text metrics locally. The user can save the page in browser IndexedDB and export a JSON capture.

## Limits and evidence status

- Search nodes and public websites are third-party services. Availability and rate limits can change.
- No attempt is made to bypass sign-in, CAPTCHA, subscriptions, paywalls, robots restrictions or technical access controls. JavaScript-only pages and non-HTML file downloads may not be importable.
- Search-result snippets and extracted page text are unverified source content. Text analysis is a local navigational aid, not a fact check, scientific validation or financial prediction.
- Publication dates are retained only when the source supplies a date that can be validated without guessing.
- Recovered content is browser-local, limited to 25 pages and not synchronized to the account or other devices.
- The server's /api/v1/research/* routes are internal application endpoints. They are not paid third-party search or AI APIs. The feature uses normal HTTPS requests to public HTML pages, and the separate Crossref scholarly metadata panel remains a distinct provider integration.
- The default reader is IPv4-only for the destination connection. Sites that resolve only to IPv6 may not be importable.

## Validation

Automated tests cover HTML extraction, source metadata, missing publication dates, unsafe URLs, private/reserved destinations, redirect validation and limits, page size, page text insufficiency, cache timestamps, HTTP route behavior, and the no-key HTML search fallback. Browser smoke checks assert that the workflow is visible in Research Desk. Visual/mobile acceptance still requires a real browser run.


## Provider-neutral free-source registry

The server-side service accepts an optional trusted sourceAdapters registry. Each adapter has a stable ID, display name, reviewed source type, accessMode set to anonymous_public_http, requiresApiKey set to false, and a bounded run function. Supported types cover public metasearch nodes, direct public search pages, RSS/Atom feeds, and official public sources. Adapter results are normalized and URL-checked before joining the common result set.

The registry is an application-code extension point, not a browser setting or user-submitted URL list. Do not construct adapters from request bodies, imported data or untrusted configuration. Authenticated sources, paid endpoints, mandatory API keys and credential-bearing adapters are rejected. The default SearXNG and DuckDuckGo HTML adapters remain in place when no registry override is supplied; the Google News RSS fallback remains separate and explicitly news-only.

Each result preserves stable adapter IDs and display names. Duplicate URLs are merged while retaining adapter lineage; adapter-hit counts describe search coverage, not independent corroboration. The status endpoint reports adapter availability, attempt/success/failure timestamps and consecutive failures. Health is process-local and resets on server restart; it is diagnostic telemetry, not a persistent provider SLA or a truth score.
