import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  assertEntityCoreExternalResearchQuerySafe,
  inspectEntityCoreExternalResearchQuery,
} from "../src/entity-core-external-query-safety.mjs";
import { normalizeEntityCorePublicSearchQuery } from "../src/entity-core-public-search-query.mjs";
import { createFreeWebSearchService } from "../web-search.mjs";

test("ordinary public research terms remain eligible for external search", () => {
  for (const query of [
    "Research the latest RBI monetary policy circular",
    "Explain diabetes treatment guidelines in India",
    "How do API keys and OAuth tokens work?",
    "Find official Aadhaar enrolment guidance",
    "Compare public company annual reports",
  ]) {
    assert.deepEqual(inspectEntityCoreExternalResearchQuery(query), {
      allowed: true,
      reasonCode: null,
    }, query);
    assert.equal(assertEntityCoreExternalResearchQuerySafe(query), true);
  }
});

test("email addresses and likely personal contact details are blocked without echoing them", () => {
  for (const query of [
    "Research this account: owner.private@example.com",
    "Find details for my mobile number is +91 9876543210",
    "Search my home address: 12 Example Street, Mysuru",
    "Check my date of birth is 1990-04-12",
    "Find this UPI ID: owner.name@oksbi",
  ]) {
    const inspection = inspectEntityCoreExternalResearchQuery(query);
    assert.equal(inspection.allowed, false, query);
    assert.ok(inspection.reasonCode);
    assert.throws(
      () => assertEntityCoreExternalResearchQuerySafe(query),
      (error) => {
        assert.equal(error.code, "external_research_query_privacy_blocked");
        assert.equal(error.reasonCode, inspection.reasonCode);
        assert.doesNotMatch(error.message, /owner\.private|9876543210|Example Street|1990-04-12|owner\.name/);
        return true;
      },
    );
  }
});

test("authentication secrets and private-key material are blocked", () => {
  for (const query of [
    "Research this config: password=hunter2",
    "Search with API key: sk-123456789012345678901234567890",
    "My authorization is: Bearer abcdefghijklmnopqrstuvwxyz123456",
    "-----BEGIN PRIVATE KEY-----",
    "Use this GitHub token ghp_123456789012345678901234567890123456",
  ]) {
    assert.equal(inspectEntityCoreExternalResearchQuery(query).allowed, false, query);
  }
});

test("payment and government identifiers are blocked", () => {
  for (const query of [
    "Look up this card 4111 1111 1111 1111",
    "My Aadhaar number is 1234 5678 9012",
    "My PAN number is ABCDE1234F",
    "Find my passport number: X1234567",
    "Verify my SSN 123-45-6789",
  ]) {
    assert.equal(inspectEntityCoreExternalResearchQuery(query).allowed, false, query);
  }
});

test("personal health and finance details are blocked while generic topics remain eligible", () => {
  for (const query of [
    "Research my diagnosis of diabetes and blood test results",
    "I was diagnosed with HIV and need current treatment information",
    "Compare my bank account statement and salary details",
    "Research my investment portfolio and retirement account",
  ]) {
    assert.equal(inspectEntityCoreExternalResearchQuery(query).allowed, false, query);
  }
  assert.equal(inspectEntityCoreExternalResearchQuery("Research diabetes prevalence in India").allowed, true);
  assert.equal(inspectEntityCoreExternalResearchQuery("Compare public retirement policy programmes").allowed, true);
});

test("public-search normalization rejects likely private data before a request query can be built", () => {
  assert.throws(
    () => normalizeEntityCorePublicSearchQuery("Search this address owner.private@example.com"),
    (error) => error.code === "external_research_query_privacy_blocked",
  );
  assert.equal(
    normalizeEntityCorePublicSearchQuery("Search official RBI policy circulars").query,
    "Search official RBI policy circulars",
  );
});

test("all Entity Core research request helpers apply the privacy preflight before fetch", async () => {
  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const normalizer = await readFile(new URL("../src/entity-core-public-search-query.mjs", import.meta.url), "utf8");
  assert.match(normalizer, /assertEntityCoreExternalResearchQuerySafe\(normalized\)/);

  const stockStart = chat.indexOf("async function runStockIntelligenceResearch(");
  const worldBankStart = chat.indexOf("async function runWorldBankResearch(");
  assert.ok(stockStart >= 0 && worldBankStart > stockStart);
  const stock = chat.slice(stockStart, chat.indexOf("\nasync function ", stockStart + 10));
  const worldBank = chat.slice(worldBankStart, chat.indexOf("\nasync function ", worldBankStart + 10));
  assert.match(stock, /assertEntityCoreExternalResearchQuerySafe\(query\)/);
  assert.match(worldBank, /assertEntityCoreExternalResearchQuerySafe\(query\)/);
  assert.ok(stock.indexOf("assertEntityCoreExternalResearchQuerySafe(query)")
    < stock.indexOf("fetch("), "Stock/issuer research must reject private data before its request.");
  assert.ok(worldBank.indexOf("assertEntityCoreExternalResearchQuerySafe(query)")
    < worldBank.indexOf("fetch("), "World Bank research must reject private data before its request.");
});


test("server-side search blocks private data before any registered adapter runs", async () => {
  let upstreamCalls = 0;
  const service = createFreeWebSearchService({
    sourceAdapters: [],
    fetchImpl: async () => {
      upstreamCalls += 1;
      throw new Error("The test adapter must not be reached.");
    },
  });
  await assert.rejects(
    service.search("Find this private address owner.private@example.com"),
    (error) => error.code === "external_research_query_privacy_blocked" && error.statusCode === 400,
  );
  assert.equal(upstreamCalls, 0);
});

test("server API query entry points apply the same privacy guard before provider calls", async () => {
  const server = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
  const webSearch = await readFile(new URL("../web-search.mjs", import.meta.url), "utf8");
  const routeChecks = [
    ["stock-intelligence", "stockIntelligence.research(query"],
    ["world-bank", "worldBankData.research(query)"],
    ["general-search", "webSearch.search(query"],
    ["social-search", "socialResearch.search(query"],
    ["scholarly-search", "scholarlyResearch.search(query"],
  ];
  for (const [name, call] of routeChecks) {
    const callIndex = server.indexOf(call);
    assert.ok(callIndex >= 0, name + " provider call must remain discoverable.");
    const routeStart = server.lastIndexOf("if (req.method === 'GET'", callIndex);
    const routeBlock = server.slice(routeStart, callIndex + call.length);
    assert.ok(routeBlock.includes("assertEntityCoreExternalResearchQuerySafe(query)"),
      name + " route must reject private query data.");
    assert.ok(routeBlock.indexOf("assertEntityCoreExternalResearchQuerySafe(query)") < routeBlock.indexOf(call),
      name + " route must guard before invoking its provider.");
  }
  assert.match(webSearch, /assertEntityCoreExternalResearchQuerySafe\(query\)/,
    "The web-search service must defend callers that do not enter through an HTTP route.");
  assert.equal((server.match(/fallbackAvailable: error\\.code !== "external_research_query_privacy_blocked"/g) ?? []).length, 2,
    "General and scholarly privacy blocks must not advertise an external fallback for the same sensitive query.");
});
