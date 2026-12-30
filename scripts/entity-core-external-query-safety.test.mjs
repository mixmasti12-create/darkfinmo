import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  assertEntityCoreExternalResearchQuerySafe,
  assertEntityCoreExternalResearchHashtagsSafe,
  inspectEntityCoreExternalResearchQuery,
} from "../src/entity-core-external-query-safety.mjs";
import { normalizeEntityCorePublicSearchQuery } from "../src/entity-core-public-search-query.mjs";
import { createDarkFinmoServer } from "../server.mjs";
import { createFreeWebSearchService } from "../web-search.mjs";
import { readFile as readTextFile } from "node:fs/promises";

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


test("blocks first-person health status, income and direct contact phrasing", () => {
  for (const query of [
    "I'm pregnant and need current medical guidance",
    "I am a diabetic and want treatment information",
    "I am HIV-positive and need current care options",
    "My income is ₹12,00,000 per year; compare my household finances",
    "Review my net worth and monthly expenses",
    "Phone number: +91 9876543210",
    "I live at 12 Example Street, Mysuru",
  ]) {
    const inspection = inspectEntityCoreExternalResearchQuery(query);
    assert.equal(inspection.allowed, false, query);
    assert.throws(
      () => assertEntityCoreExternalResearchQuerySafe(query),
      (error) => error.code === "external_research_query_privacy_blocked"
        && !error.message.includes(query),
    );
  }

  for (const query of [
    "Research pregnancy rates in India",
    "How do phone number portability rules work?",
    "Explain public net-worth disclosure requirements",
  ]) {
    assert.equal(inspectEntityCoreExternalResearchQuery(query).allowed, true, query);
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

test("personal minor and special-category details are blocked while general research stays eligible", () => {
  for (const query of [
    "Research my child's school records",
    "Find details about my 11-year-old son's education file",
    "Summarize my religion and political opinions",
    "Compare my ethnicity and sexual orientation for a personal profile",
    "Research my biometric data and DNA profile",
    "Review my consumer credit report",
  ]) {
    assert.equal(inspectEntityCoreExternalResearchQuery(query).allowed, false, query);
  }
  assert.equal(inspectEntityCoreExternalResearchQuery("Research education policy for children under 13").allowed, true);
  assert.equal(inspectEntityCoreExternalResearchQuery("Compare public credit reporting regulations").allowed, true);
  assert.equal(inspectEntityCoreExternalResearchQuery("Research religious diversity in India").allowed, true);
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

test("social hashtag privacy screening expands compact personal tags and identifier-shaped tags", () => {
  for (const hashtags of [
    "mydiabetes",
    "myReligion",
    "my_child",
    "myHIVstatus",
    "9876543210",
    "ABCDE1234F",
    "myABCDE1234F",
    "private.owner@example.com",
  ]) {
    assert.throws(
      () => assertEntityCoreExternalResearchHashtagsSafe(hashtags),
      (error) => error.code === "external_research_query_privacy_blocked"
        && !error.message.includes(hashtags),
      hashtags,
    );
  }
  for (const hashtags of ["climate,energy", "renewableEnergy", "RBI2026", "public-health-policy"]) {
    assert.equal(assertEntityCoreExternalResearchHashtagsSafe(hashtags), true, hashtags);
  }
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
    const routeStart = server.lastIndexOf("if ((req.method === 'GET' || req.method === 'POST')", callIndex);
    const routeBlock = server.slice(routeStart, callIndex + call.length);
    assert.ok(routeBlock.includes("assertEntityCoreExternalResearchQuerySafe(query)"),
      name + " route must reject private query data.");
    assert.ok(routeBlock.indexOf("assertEntityCoreExternalResearchQuerySafe(query)") < routeBlock.indexOf(call),
      name + " route must guard before invoking its provider.");
  }
  const socialRouteMarker = "if ((req.method === 'GET' || req.method === 'POST') && path === '/api/v1/research/social/search')";
  const socialRouteStart = server.indexOf(socialRouteMarker);
  const socialRouteCall = server.indexOf("socialResearch.search(query, { hashtags, limit })", socialRouteStart);
  assert.ok(socialRouteStart >= 0 && socialRouteCall > socialRouteStart,
    "The social-search route and provider call must remain discoverable.");
  const socialRouteBlock = server.slice(socialRouteStart, socialRouteCall + "socialResearch.search(query, { hashtags, limit })".length);
  assert.ok(socialRouteBlock.includes("assertEntityCoreExternalResearchHashtagsSafe(hashtags)"),
    "Social research must screen the separate hashtag field before provider dispatch.");
  assert.ok(socialRouteBlock.indexOf("assertEntityCoreExternalResearchQuerySafe(query)")
    < socialRouteBlock.indexOf("assertEntityCoreExternalResearchHashtagsSafe(hashtags)"));
  assert.ok(socialRouteBlock.indexOf("assertEntityCoreExternalResearchHashtagsSafe(hashtags)")
    < socialRouteBlock.indexOf("socialResearch.search(query, { hashtags, limit })"));

  assert.match(webSearch, /assertEntityCoreExternalResearchQuerySafe\(query\)/,
    "The web-search service must defend callers that do not enter through an HTTP route.");
  assert.equal(server.split('fallbackAvailable: error.code !== "external_research_query_privacy_blocked"').length - 1, 2,
    "General and scholarly privacy blocks must not advertise an external fallback for the same sensitive query.");
});


test("Browser Agent OS public-news search helper uses POST JSON and never a query URL", async () => {
  const helper = await readTextFile(new URL("../src/browser-agent-os/free-research-search.mjs", import.meta.url), "utf8");
  assert.match(helper, /const url = SEARCH_ENDPOINT;/);
  assert.match(helper, /method: "POST"/);
  assert.match(helper, /body: JSON.stringify\(\{ query \}\)/);
  assert.doesNotMatch(helper, /SEARCH_ENDPOINT\s*\+\s*["']\?q=/);
  const lifecycle = await readTextFile(new URL("../.qa/browser-agent-auto-lifecycle-browser.mjs", import.meta.url), "utf8");
  assert.match(lifecycle, /requestBody\?\.query/);
  assert.doesNotMatch(lifecycle, /searchFreeResearch.*GET/i);
});

test("in-app research surfaces send queries in POST bodies and server accepts those bodies", async () => {
  const calls = [];
  const telemetry = [];
  const server = createDarkFinmoServer({
    webSearch: {
      status: () => ({ apiKeyRequired: false }),
      search: async (query, options = {}) => {
        calls.push({ service: "web", query, options });
        return {
          query,
          status: "ok",
          provider: "test-search",
          retrievedAt: "2026-12-29T00:00:00.000Z",
          results: [],
          searchSources: [],
        };
      },
    },
    stockIntelligence: {
      status: () => ({ feature: "test" }),
      research: async (query, options = {}) => {
        calls.push({ service: "stock", query, options });
        return { query, requestedExchange: options.exchange ?? null };
      },
    },
    worldBankData: {
      status: () => ({ available: true }),
      research: async (query) => {
        calls.push({ service: "world-bank", query });
        return { query, provider: "test-world-bank" };
      },
    },
    socialResearch: {
      status: () => ({ available: true }),
      search: async (query, options = {}) => {
        calls.push({ service: "social", query, options });
        return { query, hashtags: options.hashtags, limit: options.limit };
      },
    },
    scholarlyResearch: {
      status: () => ({ available: true }),
      search: async (query, options = {}) => {
        calls.push({ service: "scholarly", query, options });
        return { query, rows: options.rows, results: [] };
      },
    },
    publicSearchTelemetry: (event) => telemetry.push(event),
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const origin = "http://127.0.0.1:" + address.port;
  async function post(path, body) {
    const response = await fetch(origin + path, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
    return { response, body: await response.json() };
  }

  try {
    const publicQuery = "general policy question";
    const publicResult = await post("/api/v1/research/search", { query: publicQuery, timeRange: "month" });
    assert.equal(publicResult.response.status, 200);
    assert.equal(publicResult.body.query, publicQuery);

    const stockQuery = "RBI repo rate";
    const stockResult = await post("/api/v1/intelligence/search", { query: stockQuery, exchange: "nse-equity" });
    assert.equal(stockResult.response.status, 200);
    assert.equal(stockResult.body.query, stockQuery);
    assert.equal(stockResult.body.requestedExchange, "nse-equity");

    const macroQuery = "India GDP growth";
    const macroResult = await post("/api/v1/research/world-bank", { query: macroQuery });
    assert.equal(macroResult.response.status, 200);
    assert.equal(macroResult.body.query, macroQuery);

    const socialQuery = "renewable energy policy";
    const socialResult = await post("/api/v1/research/social/search", {
      query: socialQuery, hashtags: "climate,energy", limit: "15",
    });
    assert.equal(socialResult.response.status, 200);
    assert.equal(socialResult.body.query, socialQuery);
    assert.equal(socialResult.body.hashtags, "climate,energy");

    const blockedHashtags = await post("/api/v1/research/social/search", {
      query: socialQuery, hashtags: "9876543210", limit: "15",
    });
    assert.equal(blockedHashtags.response.status, 400);
    assert.equal(blockedHashtags.body.error, "external_research_query_privacy_blocked");
    assert.doesNotMatch(blockedHashtags.body.message, /9876543210/);

    const scholarlyQuery = "renewable energy policy";
    const scholarlyResult = await post("/api/v1/research/scholarly", { query: scholarlyQuery, rows: "10" });
    assert.equal(scholarlyResult.response.status, 200);
    assert.equal(scholarlyResult.body.query, scholarlyQuery);

    assert.deepEqual(calls.map(({ service }) => service), ["web", "stock", "world-bank", "social", "scholarly"],
      "A privacy-blocked hashtag request must not invoke the social provider.");
    assert.equal(calls[0].options.timeRange, "month");
    assert.equal(calls[1].options.exchange, "nse-equity");
    assert.equal(calls[3].options.hashtags, "climate,energy");
    assert.equal(calls[4].options.rows, "10");
    assert.equal(telemetry.length, 1);
    assert.equal(telemetry[0].method, "POST");
    assert.equal(JSON.stringify(telemetry).includes(publicQuery), false,
      "public-search telemetry must not include query text");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const chat = await readFile(new URL("../src/entity-core-chat.tsx", import.meta.url), "utf8");
  const freeWeb = await readFile(new URL("../src/free-web-research.tsx", import.meta.url), "utf8");
  const desk = await readFile(new URL("../src/research-desk.tsx", import.meta.url), "utf8");
  const social = await readFile(new URL("../src/social-research.tsx", import.meta.url), "utf8");
  const marketHistory = await readFile(new URL("../src/market-history-panel.tsx", import.meta.url), "utf8");
  const autonomousConsole = await readFile(new URL("../src/autonomous-entity-console.tsx", import.meta.url), "utf8");
  const diagnostics = await readFile(new URL("../src/entity-core-diagnostics.tsx", import.meta.url), "utf8");
  for (const [name, source, route] of [
    ["Entity Core public search", chat, "/api/v1/research/search"],
    ["Entity Core issuer search", chat, "/api/v1/intelligence/search"],
    ["Entity Core macro search", chat, "/api/v1/research/world-bank"],
    ["Free Web Research", freeWeb, "/api/v1/research/search"],
    ["Research Desk", desk, "/api/v1/research/scholarly"],
    ["Social Research", social, "/api/v1/research/social/search"],
    ["Market History issuer search", marketHistory, 'fetch("/api/v1/intelligence/search",'],

  ]) {
    const routeIndex = source.indexOf(route);
    assert.ok(routeIndex >= 0, name + " must reference its same-origin search endpoint.");
    const window = source.slice(routeIndex, routeIndex + 650);
    assert.match(window, /method:\s*["']POST["']/, name + " must use POST.");
    assert.match(window, /body:\s*JSON\.stringify/, name + " must put query parameters in JSON body.");
    assert.doesNotMatch(window, /\?q=/, name + " must not put query text in the URL.");
  }
  assert.ok(autonomousConsole.includes('postJson("/api/v1/research/search", { query: goal.query })'),
    "Autonomous Entity Console must send goal research through its POST helper.");
  assert.ok(autonomousConsole.includes('method: "POST"') && autonomousConsole.includes("body: JSON.stringify(payload)"),
    "Autonomous Entity Console POST helper must put research text in the JSON body.");
  assert.ok(!autonomousConsole.includes("/api/v1/research/search?q="),
    "Autonomous Entity Console must not put research query text in a URL.");
  assert.match(diagnostics, /fetch\("\/api\/v1\/intelligence\/search",\{method:"POST"/,
    "Entity Core diagnostics must send its research probe in a POST body.");
  assert.match(diagnostics, /body:JSON\.stringify\(\{query:"RBI repo rate"/,
    "Entity Core diagnostics must keep its query in the request body.");
  assert.match(freeWeb, /directQueryInspection = inspectEntityCoreExternalResearchQuery\(query\.trim\(\)\)/,
    "Free Web Research must screen direct provider fallbacks before linking query text.");
  assert.match(freeWeb, /directLinks = directQueryInspection\.allowed \?/, 
    "Free Web Research must withhold direct engine links for blocked queries.");
  assert.match(marketHistory, /if \(!inspectEntityCoreExternalResearchQuery\(phrase\)\.allowed\) return null;/,
    "Market History must suppress direct search links for blocked queries.");
});
