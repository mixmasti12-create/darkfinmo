import test from "node:test";
import assert from "node:assert/strict";
import { assessEntityCoreSourceDiversity } from "../src/entity-core-source-diversity.mjs";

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
