import test from "node:test";
import assert from "node:assert/strict";
import { assessEntityCoreSourceDiversity, formatEntityCoreSourceDiversitySummary } from "../src/entity-core-source-diversity.mjs";

test("source diversity groups known hostnames by curated directory label without claiming independence", () => {
  const result = assessEntityCoreSourceDiversity([
    { url: "https://www.reuters.com/world/example" },
    { url: "https://reuters.com/markets/example" },
    { url: "https://apnews.com/article/example" },
    { url: "https://www.example-finance.test/story" },
    { url: "https://www.example-finance.test/story" },
  ]);

  assert.equal(result.version, 1);
  assert.equal(result.sourceCount, 4, "duplicate URLs do not inflate source count");
  assert.equal(result.uniqueHostCount, 4, "subdomains remain distinct observed hostnames");
  assert.equal(result.registeredIdentityCount, 2, "Reuters aliases share one curated identity group");
  assert.equal(result.registeredPublisherCount, 2);
  assert.equal(result.registeredOfficialCount, 0);
  assert.equal(result.unregisteredHostCount, 1);
  assert.deepEqual(result.registeredIdentities, [
    { canonicalName: "Associated Press", category: "publisher" },
    { canonicalName: "Reuters", category: "publisher" },
  ]);
  assert.equal(result.status, "multiple_registered_domain_labels");
  assert.equal(result.interpretation, "domain_registry_diversity_only_not_publisher_independence");
  assert.equal(result.publisherAuthenticityStatus, "not_assessed");
  assert.equal(result.documentAuthorshipStatus, "not_assessed");
  assert.equal(result.sourceIndependenceStatus, "not_assessed");
  assert.equal(result.claimTruthStatus, "not_assessed");
  assert.equal(result.contentReuseRightsStatus, "not_assessed");
});

test("source diversity distinguishes official entities from publisher labels", () => {
  const result = assessEntityCoreSourceDiversity([
    { url: "https://www.sec.gov/Archives/example" },
    { url: "https://www.reuters.com/world/example" },
  ]);

  assert.equal(result.registeredIdentityCount, 2);
  assert.equal(result.registeredPublisherCount, 1);
  assert.equal(result.registeredOfficialCount, 1);
  assert.equal(result.status, "multiple_registered_domain_labels");
});

test("source diversity fails closed on unsafe URLs and handles a single hostname", () => {
  const result = assessEntityCoreSourceDiversity([
    { url: "http://reuters.com/story" },
    { url: "https://user:password@reuters.com/story" },
    { url: "https://reuters.com/story" },
    { url: "not a url" },
  ]);

  assert.equal(result.sourceCount, 1);
  assert.equal(result.uniqueHostCount, 1);
  assert.equal(result.registeredIdentityCount, 1);
  assert.equal(result.status, "single_hostname");
});

test("source diversity has an explicit empty-source state", () => {
  const result = assessEntityCoreSourceDiversity([]);
  assert.equal(result.sourceCount, 0);
  assert.equal(result.uniqueHostCount, 0);
  assert.equal(result.status, "no_sources");
});


test("source diversity separates retrieved-but-unverified pages from search-snippet-only leads", () => {
  const result = assessEntityCoreSourceDiversity([
    { url: "https://www.reuters.com/world/retrieved", pageStatus: "retrieved-unverified" },
    { url: "https://www.sec.gov/Archives/snippet", pageStatus: "search-snippet-only" },
    { url: "https://example.test/story", pageStatus: "search-snippet-only" },
    { url: "https://example.test/story", pageStatus: "retrieved-unverified" },
    { url: "https://unknown.test/legacy", pageStatus: null },
  ]);

  assert.equal(result.sourceCount, 4, "capture counts are based on unique accepted HTTPS URLs.");
  assert.equal(result.retrievedPageCount, 1,
    "A retrieved page remains explicitly unverified and is counted only once.");
  assert.equal(result.snippetOnlyCount, 2);
  assert.equal(result.unclassifiedCount, 1,
    "Missing legacy page status must not be misreported as a search snippet or captured page.");
  assert.equal(result.captureCoverageStatus, "unclassified_capture_status");
  assert.equal(result.publisherAuthenticityStatus, "not_assessed");
  assert.equal(result.documentAuthorshipStatus, "not_assessed");
  assert.equal(result.sourceIndependenceStatus, "not_assessed");
  assert.equal(result.claimTruthStatus, "not_assessed");
  assert.equal(result.contentReuseRightsStatus, "not_assessed");
});

test("source diversity reports all-retrieved and all-snippet capture states", () => {
  const retrieved = assessEntityCoreSourceDiversity([
    { url: "https://www.reuters.com/a", pageStatus: "retrieved-unverified" },
    { url: "https://www.sec.gov/b", pageStatus: "retrieved-unverified" },
  ]);
  const snippets = assessEntityCoreSourceDiversity([
    { url: "https://www.reuters.com/a", pageStatus: "search-snippet-only" },
  ]);

  assert.equal(retrieved.captureCoverageStatus, "all_pages_retrieved_unverified");
  assert.equal(retrieved.retrievedPageCount, 2);
  assert.equal(retrieved.snippetOnlyCount, 0);
  assert.equal(retrieved.unclassifiedCount, 0);
  assert.equal(snippets.captureCoverageStatus, "all_search_snippet_only");
  assert.equal(snippets.retrievedPageCount, 0);
  assert.equal(snippets.snippetOnlyCount, 1);
  assert.equal(snippets.unclassifiedCount, 0);
});


test("owner-facing source identity coverage names directory labels without implying independent corroboration", () => {
  const diversity = assessEntityCoreSourceDiversity([
    { url: "https://www.reuters.com/world/example" },
    { url: "https://reuters.com/markets/example" },
    { url: "https://apnews.com/article/example" },
    { url: "https://www.unknown-finance.test/story" },
  ]);
  const summary = formatEntityCoreSourceDiversitySummary(diversity);

  assert.ok(summary.includes("Source identity coverage (hostname registry labels only)"));
  assert.ok(summary.includes("Observed 4 unique HTTPS source URL(s) across 4 hostname(s)."));
  assert.ok(summary.includes("Associated Press (publisher), Reuters (publisher)"));
  assert.ok(summary.includes("1 unregistered hostname(s)."));
  assert.ok(summary.includes("metadata-only directory labels"));
  assert.ok(summary.includes("do not authenticate a publisher or document"));
  assert.ok(summary.includes("editorial independence, verify claim truth, or assess reuse rights."));
  assert.doesNotMatch(summary, /independently corroborated|independent sources/);
});

test("owner-facing source identity coverage fails closed on malformed structured counts", () => {
  assert.equal(formatEntityCoreSourceDiversitySummary(null), "");
  assert.equal(formatEntityCoreSourceDiversitySummary({ sourceCount: 99 }), "");
});
