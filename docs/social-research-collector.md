# Social Information Collector

DarkFinMo's Social Information Collector is a read-only public-post discovery feature. It supplements ordinary web search and public-page recovery; it does not replace primary sources.

## Sources

- **Bluesky:** searches public posts through the public AppView \`app.bsky.feed.searchPosts\` endpoint. It tries \`public.api.bsky.app\` first and \`api.bsky.app\` as a fallback when the first host is unavailable or rejects the request. Public endpoint behavior and rate limits can change.
- **Mastodon:** reads public hashtag timelines from a small configured set of instances. The user must provide hashtags. Unauthenticated full-text status search is not consistently available across instances, and a server can disable anonymous public timelines.
- **Reddit:** deliberately not connected. Reddit's current Responsible Builder Policy requires explicit API approval before accessing Reddit data.

## Data and safety boundaries

- Only public post text, source URL, public author label, available engagement counts, source timestamp, and DarkFinMo retrieval timestamp are returned.
- Private accounts, direct messages, posting, following, and account actions are out of scope. No authentication token or paid provider is required.
- Each source reports available/unavailable status so a blocked or rate-limited source is not misrepresented as having no matching posts.
- Mastodon results are filtered to public visibility; reblogs are omitted; only HTTPS post links are accepted.
- Query and result limits are bounded. Upstream requests have timeouts, response-size caps, a local rate limit and a short in-memory cache.
- Post content is not persisted on the DarkFinMo server. The user can export a JSON collection from the browser.
- Posts are unverified opinions or claims, not facts, market prices, investment recommendations, or validated evidence. Verify claims against independent primary sources.
- This is a bounded sample, not a complete archive, firehose, or exhaustive view of either social network.

## Endpoints

- \`GET /api/v1/research/social/status\`
- \`GET /api/v1/research/social/search?q=<topic>&hashtags=<comma-separated-tags>&limit=15\`

The topic is used for Bluesky text search. Optional Mastodon hashtags query public hashtag timeline endpoints. Result payloads include source-by-source status, provider-post timestamps, retrieval timestamps, and the \`unverified_social_posts\` evidence classification.
