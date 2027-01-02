import test from "node:test";
import assert from "node:assert/strict";
import { createSocialResearchService } from "./social-research.mjs";

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === "content-type" ? "application/json" : null },
    text: async () => JSON.stringify(payload),
  };
}
function blueskyPost() {
  return {
    uri: "at://did:plc:abc/app.bsky.feed.post/post123",
    indexedAt: "2026-11-29T12:00:00.000Z",
    record: { text: "Public market discussion", createdAt: "2026-11-29T11:59:00.000Z" },
    author: { did: "did:plc:abc", handle: "analyst.example", displayName: "Market Analyst" },
    likeCount: 12, repostCount: 3, replyCount: 2, quoteCount: 1,
  };
}
function mastodonPost(overrides = {}) {
  return {
    uri: "https://mastodon.social/users/trader/statuses/123",
    url: "https://mastodon.social/@trader/123",
    visibility: "public",
    created_at: "2026-11-29T10:00:00.000Z",
    content: "<p>Public <strong>markets finance</strong> discussion &amp; risk review.</p>",
    account: { acct: "trader@mastodon.social", username: "trader", display_name: "Market Trader" },
    reblogs_count: 2, favourites_count: 8, replies_count: 1,
    ...overrides,
  };
}

test("collects public Bluesky posts with timestamps and provenance", async () => {
  const calls = [];
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app"], mastodonInstances: [],
    now: () => Date.parse("2026-11-29T12:05:00.000Z"),
    fetchImpl: async (url) => { calls.push(url); return jsonResponse({ posts: [blueskyPost()] }); },
  });
  const result = await service.search("market risk");
  assert.match(calls[0], /app\.bsky\.feed\.searchPosts/);
  assert.equal(new URL(calls[0]).searchParams.get("q"), "market risk");
  assert.equal(result.status, "available");
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].platform, "Bluesky");
  assert.equal(result.results[0].publishedAt, "2026-11-29T11:59:00.000Z");
  assert.equal(result.results[0].retrievedAt, "2026-11-29T12:05:00.000Z");
  assert.equal(result.results[0].evidenceStatus, "unverified_social_post");
});

test("falls back to the alternate public Bluesky host after access is denied", async () => {
  const calls = [];
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app", "https://api.bsky.app"], mastodonInstances: [],
    fetchImpl: async (url) => {
      calls.push(url);
      return url.includes("public.api") ? jsonResponse({}, 403) : jsonResponse({ posts: [blueskyPost()] });
    },
  });
  const result = await service.search("central bank");
  assert.equal(calls.length, 2);
  assert.equal(result.sourceStatuses[0].fallbackUsed, true);
  assert.equal(result.resultCount, 1);
});

test("collects public Mastodon hashtags and excludes private posts and reblogs", async () => {
  let requested = "";
  const service = createSocialResearchService({
    blueskyHosts: [], mastodonInstances: ["https://mastodon.social"],
    fetchImpl: async (url) => {
      requested = url;
      return jsonResponse([mastodonPost(), mastodonPost({ visibility: "private" }), mastodonPost({ reblog: { id: "boost" } })]);
    },
  });
  const result = await service.search("markets", { hashtags: "#finance" });
  assert.match(requested, /timelines\/tag\/finance/);
  assert.equal(result.resultCount, 1);
  assert.equal(result.results[0].text, "Public markets finance discussion & risk review.");
  assert.equal(result.results[0].hashtag, "#finance");
  assert.equal(result.results[0].evidenceStatus, "unverified_social_post");
});

test("reports partial source failures instead of treating blocked sources as empty results", async () => {
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app"], mastodonInstances: ["https://mastodon.social"],
    fetchImpl: async (url) => url.includes("bsky") ? jsonResponse({ posts: [blueskyPost()] }) : jsonResponse({}, 401),
  });
  const result = await service.search("markets", { hashtags: "finance" });
  assert.equal(result.status, "partial");
  assert.ok(result.sourceStatuses.some((source) => source.platform === "Mastodon" && source.status === "unavailable"));
});

test("does not query Mastodon unless the user supplies hashtags", async () => {
  const calls = [];
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app"], mastodonInstances: ["https://mastodon.social"],
    fetchImpl: async (url) => { calls.push(url); return jsonResponse({ posts: [] }); },
  });
  await service.search("finance outlook");
  assert.equal(calls.length, 1);
});

test("rejects sensitive topics and hashtags before any public provider request", async () => {
  let calls = 0;
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app"],
    mastodonInstances: ["https://mastodon.social"],
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ posts: [] });
    },
  });
  for (const options of [
    { query: "Research my diabetes records", hashtags: "finance" },
    { query: "market policy", hashtags: "9876543210" },
    { query: "market policy", hashtags: "myHIVstatus" },
    { query: "market policy", hashtags: "ABCDE1234F" },
  ]) {
    await assert.rejects(
      service.search(options.query, { hashtags: options.hashtags }),
      (error) => error.code === "external_research_query_privacy_blocked"
        && error.statusCode === 400,
    );
  }
  assert.equal(calls, 0, "Sensitive topic or hashtag values must be blocked before Bluesky/Mastodon fetch.");
});

test("validates query, hashtags and result limits", async () => {
  const service = createSocialResearchService({ blueskyHosts: [], mastodonInstances: [] });
  await assert.rejects(service.search("x"), (error) => error.code === "invalid_query");
  await assert.rejects(service.search("markets", { hashtags: "a,b,c,d" }), (error) => error.code === "invalid_hashtags");
  await assert.rejects(service.search("markets", { limit: 31 }), (error) => error.code === "invalid_result_limit");
});

test("caches repeated collections and preserves the retrieval timestamp", async () => {
  let now = Date.parse("2026-11-29T12:00:00.000Z");
  let calls = 0;
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app"], mastodonInstances: [], now: () => now,
    fetchImpl: async () => { calls += 1; return jsonResponse({ posts: [] }); },
  });
  const first = await service.search("inflation");
  now += 30000;
  const second = await service.search("inflation");
  assert.equal(calls, 1);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 30);
  assert.equal(second.retrievedAt, first.retrievedAt);
});

test("status describes public sources and evidence limitations", () => {
  const status = createSocialResearchService().status();
  assert.equal(status.apiKeyRequired, false);
  assert.equal(status.paidProviderRequired, false);
  assert.ok(status.sources.some((source) => source.platform === "Bluesky"));
  assert.ok(status.sources.some((source) => source.platform === "Mastodon"));
  assert.ok(status.limitations.some((item) => item.includes("unverified")));
});

test("locally rate-limits uncached collection requests", async () => {
  const service = createSocialResearchService({
    blueskyHosts: [], mastodonInstances: [], now: () => 1000,
    fetchImpl: async () => jsonResponse({ posts: [] }),
  });
  for (let index = 0; index < 20; index += 1) await service.search("topic " + index);
  await assert.rejects(service.search("topic 21"), (error) => error.code === "social_rate_limited" && error.statusCode === 429);
});


test("filters Mastodon hashtag noise against meaningful search terms and reports matched words", async () => {
  const service = createSocialResearchService({
    blueskyHosts: [],
    mastodonInstances: ["https://mastodon.social"],
    fetchImpl: async () => jsonResponse([
      mastodonPost({ content: "<p>RBI policy update from the central bank</p>", id: "rbi-match" }),
      mastodonPost({ content: "<p>New stock picks and market outlook</p>", id: "market-noise" }),
      mastodonPost({ content: "<p>Finance community promotion and subscription deal</p>", id: "tag-noise" }),
    ]),
  });
  const result = await service.search("RBI monetary policy", { hashtags: "finance" });
  assert.equal(result.resultCount, 1);
  assert.match(result.results[0].text, /RBI policy update/);
  assert.deepEqual(result.results[0].matchedTerms, ["rbi", "policy"]);
});


test("requires two topic words for multi-word Mastodon queries to reduce hashtag noise", async () => {
  const service = createSocialResearchService({
    blueskyHosts: [],
    mastodonInstances: ["https://mastodon.social"],
    fetchImpl: async () => jsonResponse([
      mastodonPost({
        uri: "https://mastodon.social/users/trader/statuses/stock-market",
        content: "<p>A stock-market bottom is forming after a volatile week.</p>",
      }),
      mastodonPost({
        uri: "https://mastodon.social/users/trader/statuses/market-only",
        content: "<p>Market update and general discussion.</p>",
      }),
    ]),
  });
  const result = await service.search("stock market", { hashtags: "finance" });
  assert.equal(result.resultCount, 1);
  assert.deepEqual(result.results[0].matchedTerms, ["stock", "market"]);
});


test("social collector rejects oversized source responses before reading their bodies", async () => {
  let bodyRead = false;
  let cancelled = false;
  const service = createSocialResearchService({
    blueskyHosts: ["https://public.api.bsky.app"],
    mastodonInstances: [],
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: {
        get: (name) => name.toLowerCase() === "content-type"
          ? "application/json"
          : name.toLowerCase() === "content-length" ? "900000" : null,
      },
      body: { cancel: () => { cancelled = true; return Promise.resolve(); } },
      text: async () => { bodyRead = true; return JSON.stringify({ posts: [] }); },
    }),
  });
  const result = await service.search("market risk");
  assert.equal(result.status, "sources_unavailable");
  assert.equal(result.sourceStatuses[0].status, "unavailable");
  assert.equal(bodyRead, false);
  assert.equal(cancelled, true);
});
