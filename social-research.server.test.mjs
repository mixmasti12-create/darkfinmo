import test from "node:test";
import assert from "node:assert/strict";
import { createDarkFinmoServer } from "./server.mjs";

let server;
let baseUrl;
let lastQuery;

function postSocialSearch(base, payload) {
  return fetch(base + "/api/v1/research/social/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

test.before(async () => {
  const socialResearch = {
    status: () => ({ feature: "public_social_research_v1", apiKeyRequired: false, paidProviderRequired: false }),
    search: async (query, options = {}) => {
      if (query === "rate limited") {
        const error = new Error("Social collection is locally rate limited. Try again later.");
        error.code = "social_rate_limited";
        error.statusCode = 429;
        throw error;
      }
      if (query.length < 2) {
        const error = new Error("Topic must contain at least two characters.");
        error.code = "invalid_query";
        error.statusCode = 400;
        throw error;
      }
      lastQuery = { query, options };
      return {
        query, hashtags: options.hashtags ? options.hashtags.split(",") : [],
        status: "available", provider: "Public social platform APIs",
        resultCount: 1,
        results: [{ platform: "Bluesky", text: "Test public post", url: "https://bsky.app/profile/example.test/post/123" }],
        sourceStatuses: [{ platform: "Bluesky", source: "public.api.bsky.app", status: "available", resultCount: 1 }],
        retrievedAt: "2026-11-29T12:01:00.000Z",
        cache: { hit: false, ageSeconds: 0 },
        apiKeyRequired: false, paidProviderRequired: false,
        evidenceStatus: "unverified_social_posts", limitations: ["Unverified social posts."],
      };
    },
  };
  server = createDarkFinmoServer({ socialResearch });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = "http://127.0.0.1:" + server.address().port;
});

test.after(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("social collector status route reports public read-only mode", async () => {
  const response = await fetch(baseUrl + "/api/v1/research/social/status");
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.feature, "public_social_research_v1");
  assert.equal(body.apiKeyRequired, false);
  assert.equal(body.paidProviderRequired, false);
});

test("social collection route forwards topic, tags and result limit", async () => {
  const response = await postSocialSearch(baseUrl, { query: "market risk", hashtags: "finance,investing", limit: "12" });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(lastQuery.query, "market risk");
  assert.deepEqual(lastQuery.options, { hashtags: "finance,investing", limit: "12" });
  assert.equal(body.results[0].platform, "Bluesky");
});

test("social collection route returns controlled validation errors", async () => {
  const response = await postSocialSearch(baseUrl, { query: "x" });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.error, "invalid_query");
  assert.equal(body.apiKeyRequired, false);
});


test("social collection route returns HTTP 429 for local throttling", async () => {
  const response = await postSocialSearch(baseUrl, { query: "rate limited" });
  const body = await response.json();
  assert.equal(response.status, 429);
  assert.equal(body.error, "social_rate_limited");
  assert.equal(body.apiKeyRequired, false);
});
