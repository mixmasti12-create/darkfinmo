# Phase 6 — Research Desk v1

Date: 2026-11-11  
Branch: feat/phase6-research-desk  
Base: feat/phase5-scientist-lab

## Research findings

The existing Research Desk already provides user-initiated Google links, an optional public SearXNG fallback, and browser-local notes. It did not yet provide structured scholarly metadata search. This phase adds Crossref's public REST metadata endpoint as a separate discovery path. Crossref metadata is publisher/member-deposited bibliographic metadata; it is not an independent review of a paper's conclusions.

The first implementation is deliberately Crossref-only. It requires no API key, uses a bounded result count, one in-flight request, a per-process request limit and a ten-minute cache. It does not add a paid model, search API, or provider secret. A later OpenAlex adapter requires a separate current cost/limit review before activation.

Official provider reference: https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/

## Scope

- Add a server-side GET endpoint at /api/v1/research/scholarly.
- Search Crossref metadata with a 2–180 character query and 1–20 result limit.
- Normalize DOI, publisher/article URL, title, authors, journal, publisher, work type, valid publication date/year, citation count and DarkFinMo retrieval timestamp.
- Never infer missing publication dates. Label year-only and missing dates distinctly.
- Keep publisher URLs restricted to HTTPS and use DOI links only after DOI format validation.
- Deduplicate repeated DOI records.
- Return provider failures/rate limits as explicit errors; retain Google and community search as independent fallbacks.
- Add a React research panel within the existing Research Desk page, including citation copy and JSON metadata export.
- Do not fetch abstracts, article full text, or PDFs; do not persist search results or user datasets.

## Privacy, cost and evidence boundaries

- No user dataset is uploaded to Crossref.
- No model inference or external LLM is used.
- Search terms are sent to Crossref only when the user submits a search.
- Results are bibliographic discovery records, not proof of scientific validity or evidence that a claim is true.
- Publication dates are shown only when the provider supplies a valid date.
- Abstract/full-text content is omitted to avoid confusing metadata discovery with licensed access to article content.
- The provider may change response fields, rate limits or availability; the UI must abstain gracefully.
- The public endpoint has a conservative application-side request cap and ten-minute cache. The cache is in memory and is discarded on process restart.

## Verification plan

1. Unit tests cover URL safety, DOI normalization, deduplication, missing/invalid publication dates, omitted abstracts, query/result bounds, provider 429 responses, and cache behavior.
2. HTTP tests verify the server endpoint returns only the documented response shape and maps provider errors to safe client responses.
3. Typecheck and production build validate the React page.
4. Browser checks cover search, no-results, provider error, JSON export, DOI links, responsive layout and keyboard operation.
5. The deployed preview must report the expected branch/commit and pass a direct browser check before any release is called live.

## Release boundary

This phase is stacked on Phase 5 and is a draft until automated and browser checks pass. It does not merge into main, change Render settings, apply Neon migrations, change secrets, enable paid services, or alter financial market-data providers. Physical Android/iOS testing remains a separate acceptance task.
