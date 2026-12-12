import test from "node:test";
import assert from "node:assert/strict";
import { summarizeEntityCoreSourceIdentityCoverage } from "../src/entity-core-source-identity-coverage.mjs";

test("groups registered hostname aliases without treating them as independent publishers", () => {
  const result = summarizeEntityCoreSourceIdentityCoverage([
    { url: "https://www.bbc.com/news/markets", pageStatus: "retrieved-unverified" },
    { url: "https://www.bbc.co.uk/news/business", pageStatus: "search-snippet-only" },
    { url: "https://www.reuters.com/markets/example", pageStatus: "retrieved-unverified" },
    { url: "https://unknown-finance.example/story", pageStatus: "retrieved-unverified" },
  ]);

  assert.equal(result.version, 1);
  assert.equal(result.sourceUrlCount, 4);
  assert.equal(result.distinctHostnameCount, 4);
  assert.equal(result.retrievedPageCount, 3);
  assert.equal(result.snippetOnlyCount, 1);
  assert.equal(result.registeredIdentityCount, 2);
  assert.deepEqual(result.registeredIdentities.map((item) => item.canonicalName), ["BBC", "Reuters"]);
  assert.equal(result.registeredIdentities.find((item) => item.canonicalName === "BBC").sourceUrlCount, 2);
  assert.equal(result.unregisteredHostCount, 1);
  assert.deepEqual(result.unregisteredHosts, ["unknown-finance.example"]);
  assert.equal(result.publisherAuthenticityStatus, "not_assessed");
  assert.equal(result.sourceIndependenceStatus, "not_assessed");
  assert.equal(result.claimTruthStatus, "not_assessed");
  assert.match(result.summary, /do not prove distinct ownership, editorial independence/);
  assert.match(result.summary, /remain not assessed/);
});

test("deduplicates canonical URLs and ignores unsafe or malformed URL records", () => {
  const result = summarizeEntityCoreSourceIdentityCoverage([
    { url: "https://www.reuters.com/world/example", pageStatus: "retrieved-unverified" },
    { url: "https://www.reuters.com/world/example", pageStatus: "search-snippet-only" },
    { url: "http://reuters.com/insecure", pageStatus: "retrieved-unverified" },
    { url: "https://user:pass@reuters.com/private", pageStatus: "retrieved-unverified" },
    { url: "not a URL", pageStatus: "retrieved-unverified" },
    { url: "javascript:alert(1)", pageStatus: "retrieved-unverified" },
  ]);

  assert.equal(result.sourceUrlCount, 1);
  assert.equal(result.distinctHostnameCount, 1);
  assert.equal(result.retrievedPageCount, 1);
  assert.equal(result.snippetOnlyCount, 0);
  assert.equal(result.registeredIdentityCount, 1);
  assert.equal(result.registeredIdentities[0].canonicalName, "Reuters");
});

test("keeps unknown hosts visible and never upgrades them into publisher identity claims", () => {
  const result = summarizeEntityCoreSourceIdentityCoverage([
    { url: "https://alpha-finance.example/a", pageStatus: "search-snippet-only" },
    { url: "https://beta-finance.example/b", pageStatus: "search-snippet-only" },
  ]);

  assert.equal(result.registeredIdentityCount, 0);
  assert.equal(result.unregisteredHostCount, 2);
  assert.deepEqual(result.unregisteredHosts, ["alpha-finance.example", "beta-finance.example"]);
  assert.equal(result.publisherAuthenticityStatus, "not_assessed");
  assert.equal(result.sourceIndependenceStatus, "not_assessed");
  assert.equal(result.claimTruthStatus, "not_assessed");
});

test("returns an explicit empty coverage result for an empty or non-array input", () => {
  for (const input of [[], null, undefined, "not-sources"]) {
    const result = summarizeEntityCoreSourceIdentityCoverage(input);
    assert.equal(result.sourceUrlCount, 0);
    assert.equal(result.registeredIdentityCount, 0);
    assert.equal(result.unregisteredHostCount, 0);
    assert.match(result.summary, /No accepted HTTPS source URLs/);
  }
});
