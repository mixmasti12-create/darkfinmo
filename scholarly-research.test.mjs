import assert from "node:assert/strict";
async function postScholarlySearch(base, payload) {
  return fetch(base + "/api/v1/research/scholarly", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDarkFinmoServer } from "./server.mjs";
import { createScholarlyResearchService } from "./scholarly-research.mjs";

function crossrefResponse(items) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ status: "ok", message: { items } })
  };
}

function work(overrides = {}) {
  return {
    DOI: "10.1234/example.2026.01",
    title: ["A reproducible study of testable systems"],
    author: [{ given: "Ada", family: "Lovelace" }, { given: "Alan", family: "Turing" }],
    published: { "date-parts": [[2026, 4, 9]] },
    "container-title": ["Journal of Reproducible Examples"],
    publisher: "Example Press",
    type: "journal-article",
    URL: "https://publisher.example/article",
    "is-referenced-by-count": 12,
    abstract: "<jats:p>Do not expose this abstract.</jats:p>",
    ...overrides
  };
}

test("normalizes Crossref records into safe, timestamped metadata without abstracts", async () => {
  let requestedUrl = "";
  let requestHeaders;
  const fixedTime = Date.parse("2026-11-11T10:00:00.000Z");
  const service = createScholarlyResearchService({
    now: () => fixedTime,
    fetchImpl: async (url, init) => {
      requestedUrl = url;
      requestHeaders = init.headers;
      return crossrefResponse([
        work(),
        work({ DOI: "10.1234/example.2026.01", title: ["A duplicate DOI record"] }),
        work({ DOI: null, URL: "javascript:alert(1)", title: ["Unsafe URL without valid fallback"] }),
        work({ DOI: null, URL: "https://publisher.example/second", title: ["A second record"], published: { "date-parts": [[2024]] } })
      ]);
    }
  });

  const result = await service.search("reproducible systems", { rows: 5 });
  const request = new URL(requestedUrl);
  assert.equal(request.origin, "https://api.crossref.org");
  assert.equal(request.pathname, "/works");
  assert.equal(request.searchParams.get("query"), "reproducible systems");
  assert.equal(request.searchParams.get("rows"), "5");
  assert.match(requestHeaders["user-agent"], /DarkFinmoResearchDesk/);
  assert.equal(result.provider, "Crossref");
  assert.equal(result.apiKeyRequired, false);
  assert.equal(result.resultCount, 2);
  assert.equal(result.results[0].title, "A reproducible study of testable systems");
  assert.deepEqual(result.results[0].authors, ["Ada Lovelace", "Alan Turing"]);
  assert.equal(result.results[0].publicationDate, "2026-04-09");
  assert.equal(result.results[0].publicationDatePrecision, "day");
  assert.equal(result.results[0].journal, "Journal of Reproducible Examples");
  assert.equal(result.results[0].doiUrl, "https://doi.org/10.1234/example.2026.01");
  assert.equal(result.results[0].retrievedAt, "2026-11-11T10:00:00.000Z");
  assert.equal("abstract" in result.results[0], false);
  assert.equal(JSON.stringify(result).includes("Do not expose this abstract"), false);
  assert.equal(result.results[1].publicationYear, 2024);
  assert.equal(result.results[1].publicationDatePrecision, "year");
  assert.equal(result.cache.hit, false);
});

test("does not invent missing or invalid publication dates", async () => {
  const service = createScholarlyResearchService({
    fetchImpl: async () => crossrefResponse([
      work({ DOI: "10.1234/no-date", published: undefined, "published-print": undefined, issued: undefined }),
      work({ DOI: "10.1234/invalid-date", published: { "date-parts": [[2026, 2, 30]] }, "published-print": undefined, issued: undefined })
    ])
  });
  const result = await service.search("missing publication date");
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].publicationDate, null);
  assert.equal(result.results[0].publicationYear, null);
  assert.equal(result.results[0].publicationDatePrecision, "not_provided");
  assert.equal(result.results[1].publicationDate, null);
  assert.equal(result.results[1].publicationDatePrecision, "not_provided");
});

test("validates query and result limits before contacting Crossref", async () => {
  let calls = 0;
  const service = createScholarlyResearchService({
    fetchImpl: async () => { calls += 1; return crossrefResponse([]); }
  });
  await assert.rejects(service.search(" "), (error) => error.code === "invalid_query" && error.statusCode === 400);
  await assert.rejects(service.search("x".repeat(181)), (error) => error.code === "invalid_query" && error.statusCode === 400);
  await assert.rejects(service.search("science", { rows: 21 }), (error) => error.code === "invalid_result_limit" && error.statusCode === 400);
  assert.equal(calls, 0);
});

test("uses a ten-minute cache for repeated normalized queries", async () => {
  let currentTime = Date.parse("2026-11-11T10:00:00.000Z");
  let calls = 0;
  const service = createScholarlyResearchService({
    now: () => currentTime,
    fetchImpl: async () => { calls += 1; return crossrefResponse([work()]); }
  });
  const first = await service.search("Memory Research");
  currentTime += 30_000;
  const second = await service.search("  memory   research ");
  assert.equal(calls, 1);
  assert.equal(second.cache.hit, true);
  assert.equal(second.cache.ageSeconds, 30);
  assert.equal(second.retrievedAt, first.retrievedAt);
});

test("returns a retryable provider rate-limit error without fabricating results", async () => {
  const service = createScholarlyResearchService({
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) })
  });
  await assert.rejects(
    service.search("rate limited query"),
    (error) => error.code === "research_provider_rate_limited" && error.statusCode === 429
  );
});

test("applies a per-process request limit to distinct uncached searches", async () => {
  let currentTime = 1000;
  const service = createScholarlyResearchService({
    now: () => currentTime,
    requestsPerMinute: 1,
    fetchImpl: async () => crossrefResponse([])
  });
  await service.search("first query");
  await assert.rejects(
    service.search("second query"),
    (error) => error.code === "research_rate_limited" && error.statusCode === 429
  );
  currentTime += 60_001;
  const result = await service.search("second query");
  assert.equal(result.status, "ok");
});

test("HTTP endpoint exposes scholarly metadata and explicit provider status", async () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const app = createDarkFinmoServer({
    htmlPath: join(here, "test-fixtures", "index.html"),
    scholarlyResearch: createScholarlyResearchService({
      fetchImpl: async () => crossrefResponse([work()])
    })
  });
  await new Promise((resolve, reject) => {
    app.once("error", reject);
    app.listen(0, "127.0.0.1", resolve);
  });
  const origin = "http://127.0.0.1:" + app.address().port;
  try {
    const statusResponse = await fetch(origin + "/api/v1/research/scholarly/status");
    const status = await statusResponse.json();
    assert.equal(statusResponse.status, 200);
    assert.equal(status.provider, "Crossref REST API");
    assert.equal(status.fullTextFetched, false);

    const response = await postScholarlySearch(origin, { query: "research methods", rows: "5" });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "Crossref");
    assert.equal(body.resultCount, 1);
    assert.equal(body.results[0].doi, "10.1234/example.2026.01");
    assert.equal(body.results[0].retrievedAt, body.retrievedAt);

    const invalid = await postScholarlySearch(origin, { query: "x" });
    const invalidBody = await invalid.json();
    assert.equal(invalid.status, 400);
    assert.equal(invalidBody.error, "invalid_query");
    assert.equal(invalidBody.fallbackAvailable, true);
  } finally {
    await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
  }
});
