import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEntityCoreSpecialistResearchSources,
  reviewEntityCoreSpecialistResearchMetadata,
} from "../src/entity-core-specialist-research-contract.mjs";

const source = (id = "one") => ({
  title: "Official public report " + id,
  url: "https://example.gov/reports/" + id,
  snippet: "A short public-source excerpt.",
  publishedAt: "2026-12-15",
  retrievedAt: "2026-12-16T02:00:00.000Z",
  pageTitle: "Report " + id,
  pageRetrievedAt: "2026-12-16T02:01:00.000Z",
  pageExcerpt: "A bounded excerpt.",
  pageStatus: "retrieved-unverified",
});

test("specialist research metadata is normalized to safe HTTPS URLs and short excerpts", () => {
  const result = normalizeEntityCoreSpecialistResearchSources([
    { ...source(), snippet: "x".repeat(1000), pageExcerpt: "y".repeat(1000) },
  ]);
  assert.equal(result.invalidCount, 0);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].snippet.length, 360);
  assert.equal(result.sources[0].pageExcerpt.length, 420);
  assert.equal(result.sources[0].url, "https://example.gov/reports/one");
});

test("unsafe URLs, missing timestamps and duplicate sources are rejected", () => {
  const result = normalizeEntityCoreSpecialistResearchSources([
    source("one"),
    source("one"),
    { ...source("two"), url: "http://example.gov/report" },
    { ...source("three"), retrievedAt: "not-a-date" },
  ]);
  assert.equal(result.sources.length, 1);
  assert.equal(result.invalidCount, 3);
});

test("metadata review passes only with bounded sources and matching durable tool receipt references", () => {
  const sources = [source("one"), source("two")];
  const result = reviewEntityCoreSpecialistResearchMetadata({
    sources,
    toolResults: [{ invocationReceiptId: "receipt-1", output: { sources } }],
    toolInvocationReceiptIds: ["receipt-1"],
  });
  assert.equal(result.status, "passed");
  assert.ok(result.checks.every((check) => check.status === "passed"));
  assert.match(result.summary, /claims remain unverified/);
});

test("metadata review rejects missing receipts, invalid timestamps and duplicate URLs", () => {
  const result = reviewEntityCoreSpecialistResearchMetadata({
    sources: [source("one"), { ...source("two"), url: source("one").url }],
    toolResults: [{ invocationReceiptId: "receipt-other" }],
    toolInvocationReceiptIds: ["receipt-1"],
  });
  assert.equal(result.status, "failed");
  assert.ok(result.checks.some((check) => check.status === "failed"));
});

test("metadata review refuses an empty specialist result and malformed input", () => {
  assert.equal(reviewEntityCoreSpecialistResearchMetadata({
    sources: [], toolResults: [{ invocationReceiptId: "r" }], toolInvocationReceiptIds: ["r"],
  }).status, "failed");
  assert.throws(() => reviewEntityCoreSpecialistResearchMetadata(null), /input must be an object/);
});
test("metadata review rejects negative or fractional upstream invalid-source counts", () => {
  const toolResults = [{
    invocationReceiptId: "receipt-1",
    output: { sources: [source("one")] },
  }];
  for (const invalidSourceCount of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    const result = reviewEntityCoreSpecialistResearchMetadata({
      sources: [source("one")],
      invalidSourceCount,
      toolResults,
      toolInvocationReceiptIds: ["receipt-1"],
    });
    assert.equal(result.status, "failed");
    assert.ok(result.checks.some((check) => check.checkId === "source_rows_complete" && check.status === "failed"));
  }
});
