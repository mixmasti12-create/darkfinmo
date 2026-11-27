import assert from "node:assert/strict";

const baseUrl = (process.env.DARKFINMO_PRODUCTION_URL || "https://darkfinmo-production.onrender.com").replace(/\/+$/, "");
const expectedBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH || "deploy/github-main-snapshot-2026-11-11";
const expectedCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT || "a88c80cd77dab4ea01ce4c58b7016c8660eae8d7";
const expectedAuthUrl = "https://ep-cold-haze-biolua19.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";
const expectedDataApiUrl = "https://ep-cold-haze-biolua19.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb/rest/v1";

async function request(path, options = {}) {
  return fetch(baseUrl + path, {
    ...options,
    headers: {
      accept: "application/json, text/html;q=0.9, */*;q=0.8",
      "cache-control": "no-cache, no-store",
      pragma: "no-cache",
      "user-agent": "DarkFinMo-Production-Release-Probe/1.0",
      ...(options.headers || {})
    },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000)
  });
}

async function json(path, options = {}) {
  const response = await request(path, options);
  const body = await response.text();
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    throw new Error(path + " returned non-JSON HTTP " + response.status + ".");
  }
  return { response, value };
}

async function asset(path) {
  const response = await request(path, { headers: { accept: "*/*" } });
  assert.equal(response.status, 200, "Built asset must load: " + path);
  const body = new Uint8Array(await response.arrayBuffer());
  assert.ok(body.byteLength > 0, "Built asset must not be empty: " + path);
  return body;
}

const homepage = await request("/");
assert.equal(homepage.status, 200, "Production homepage must return HTTP 200.");
assert.match(homepage.headers.get("content-type") || "", /text\/html/i, "Homepage must be HTML.");
const html = await homepage.text();
assert.match(html, /Neon Auth · production branch/, "Settings must identify the dedicated production Auth branch.");
assert.doesNotMatch(html, /Neon Auth · preview branch|connected on this preview|browser-tested on this preview/i, "Production UI must not describe its dedicated backend as a preview.");
assert.match(html, /production email OTP delivery/i, "Production UI must disclose that email delivery is not yet verified.");
assert.match(
  html,
  /<section class=["']page active["'] id=["']page-overview["']/i,
  "The evidence-first Research Workspace Overview must be the initial visible page."
);
assert.match(html, /Research before you decide\./i, "The initial page must show the real research-workspace message.");
assert.match(
  html,
  /<section class=["']page["'] id=["']page-data-studio["']/i,
  "Data Studio must remain available as a separate inactive workspace."
);
assert.doesNotMatch(
  html,
  /<section class=["']page(?: [^"']*)?["'] id=["']page-paper["']/i,
  "The user-facing simulated Paper Trading page must remain retired."
);
const assets = new Set();
for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
  const url = new URL(match[1], baseUrl);
  if (!url.pathname.startsWith("/assets/")) continue;
  assert.equal(url.origin, new URL(baseUrl).origin, "Built asset must be served from the same origin.");
  assets.add(url.pathname);
}
assert.ok(assets.size >= 2, "Homepage must reference compiled JS and CSS assets.");
let jsBundle = "";
for (const path of assets) {
  const body = await asset(path);
  if (path.endsWith(".js")) jsBundle += new TextDecoder().decode(body);
}
assert.ok(jsBundle.includes(expectedAuthUrl), "Production bundle must contain its dedicated Neon Auth URL.");
assert.ok(jsBundle.includes(expectedDataApiUrl), "Production bundle must contain its dedicated Neon Data API URL.");
assert.ok(jsBundle.includes("Download private account data"), "Signed-in account UI must expose its private-data export action.");
assert.ok(jsBundle.includes("darkfinmo-account-data-export"), "The account export must use the versioned DarkFinMo data format.");
assert.ok(jsBundle.includes("not a Neon database backup"), "The account export must disclose that it is not a database backup.");

assert.ok(jsBundle.includes("not a Neon database backup"), "The account export must disclose that it is not a database backup.");

const importerChunk = jsBundle.match(/market-history-panel-[A-Za-z0-9_-]+[.]js/);
assert.ok(importerChunk, "The production client must reference the Stock Intelligence panel chunk.");
const importerBundle = new TextDecoder().decode(await asset("/assets/" + importerChunk[0]));
assert.ok(importerBundle.includes("Import issuer filing facts"), "The production Stock Intelligence bundle must include the issuer filing importer UI.");
assert.ok(importerBundle.includes("Validate filing locally"), "The production bundle must include the local filing validation action.");
assert.ok(importerBundle.includes("darkfinmo-issuer-facts-template.csv"), "The production bundle must include the normalized filing CSV template.");

const health = await json("/api/health");
assert.equal(health.response.status, 200, "Production health endpoint must return HTTP 200.");
assert.equal(health.value.service, "darkfinmo-web");
assert.equal(health.value.status, "ok");
assert.equal(health.value.mode, "local_first_research");
assert.equal(health.value.release?.branch, expectedBranch, "Render branch mismatch.");
assert.equal(health.value.release?.commit, expectedCommit, "Render commit mismatch.");
assert.equal(health.value.forecastEngine, "not_configured");
assert.equal(health.value.realtimeEquities, false);
assert.equal(health.value.liveTrading, false);
assert.equal(health.value.capabilities?.validatedFinancialForecasts, "not_configured");
assert.equal(health.value.capabilities?.liveBrokerExecution, "disabled");
assert.ok(String(health.value.authentication || "").startsWith("neon_auth_configured"), "Neon Auth must be configured.");
assert.ok(String(health.value.persistence || "").startsWith("neon_data_api_configured"), "Neon Data API must be configured.");
assert.equal(health.value.capabilities?.historicalUsDailySummary, "disabled", "Production historical provider must remain off by default.");

const intelligenceStatus = await json("/api/v1/intelligence/search/status");
assert.equal(intelligenceStatus.response.status, 200, "Stock Intelligence capability endpoint must return HTTP 200.");
assert.equal(intelligenceStatus.value.feature, "stock_intelligence_search_v1");
assert.equal(intelligenceStatus.value.apiKeyRequired, false, "The core search workflow must not require a paid API key.");
assert.equal(intelligenceStatus.value.rawCandleHistory, "not_connected");
assert.equal(intelligenceStatus.value.validatedForecasts, "not_generated");
assert.equal(intelligenceStatus.value.liveQuotes, "not_connected");
const companyFundamentalsStatus = intelligenceStatus.value.companyFundamentals;
assert.equal(companyFundamentalsStatus?.provider, "SEC EDGAR CompanyFacts");
assert.equal(companyFundamentalsStatus?.apiKeyRequired, false);
assert.ok(Array.isArray(companyFundamentalsStatus?.coveredExchanges));
assert.equal(typeof companyFundamentalsStatus?.enabled, "boolean");
assert.equal(typeof companyFundamentalsStatus?.userAgentContactConfigured, "boolean");
if (!companyFundamentalsStatus.userAgentContactConfigured) {
  assert.equal(companyFundamentalsStatus.enabled, false, "SEC access must stay disabled without its contact identity.");
}

const directFallbacks = intelligenceStatus.value.webResearch?.directFallbacks;
assert.ok(Array.isArray(directFallbacks), "Direct web-search fallbacks must be discoverable when public metasearch is unavailable.");
for (const provider of ["Google", "Bing", "DuckDuckGo", "Brave Search"]) {
  assert.ok(directFallbacks.some((item) => item.name === provider), "Missing direct search fallback: " + provider);
}

const stockResearch = await json("/api/v1/intelligence/search?q=AAPL");
assert.equal(stockResearch.response.status, 200, "AAPL Stock Intelligence query must return a report.");
assert.equal(stockResearch.value.schemaVersion, 1);
assert.equal(stockResearch.value.query, "AAPL");
assert.equal(stockResearch.value.resolution?.status, "matched_reference_catalog");
assert.equal(stockResearch.value.resolution?.instrument?.symbol, "AAPL");
assert.equal(stockResearch.value.resolution?.pricesIncluded, false);
assert.equal(stockResearch.value.research?.publicationDatesVerified, false);
assert.ok(Array.isArray(stockResearch.value.research?.results), "Research evidence must be an array even when public search is temporarily unavailable.");
assert.equal(stockResearch.value.marketData?.rawCandlesReturned, false);
assert.equal(stockResearch.value.marketData?.realTimeQuote, false);
assert.equal(stockResearch.value.fiveYearHistory?.status, "not_connected");
assert.equal(stockResearch.value.scenarios?.status, "not_generated");
assert.equal(stockResearch.value.investmentPlan?.status, "not_generated");
assert.equal(stockResearch.value.forecast?.status, "abstain");
assert.equal(stockResearch.value.forecast?.generated, false);
assert.equal(typeof stockResearch.value.fundamentals?.status, "string");
assert.equal(typeof stockResearch.value.fundamentals?.message, "string");
if (!companyFundamentalsStatus.userAgentContactConfigured) {
  assert.equal(stockResearch.value.fundamentals.status, "configuration_required");
  assert.equal(stockResearch.value.fundamentals.data, null, "Missing SEC contact must fail closed without inferred fundamentals.");
}
if (stockResearch.value.fundamentals.status === "available") {
  assert.equal(stockResearch.value.fundamentals.data?.source?.name, "SEC EDGAR CompanyFacts");
  assert.equal(stockResearch.value.fundamentals.data?.company?.ticker, "AAPL");
  assert.ok(Array.isArray(stockResearch.value.fundamentals.data?.annualPeriods));
  assert.ok(stockResearch.value.fundamentals.data.annualPeriods.length > 0);
}
 
const indianResearch = await json("/api/v1/intelligence/search?q=TCS");
assert.equal(indianResearch.response.status, 200, "TCS Stock Intelligence query must return a report.");
assert.equal(indianResearch.value.schemaVersion, 1);
assert.equal(indianResearch.value.resolution?.status, "matched_reference_catalog");
assert.equal(indianResearch.value.resolution?.instrument?.symbol, "TCS");
assert.equal(indianResearch.value.resolution?.instrument?.exchangeId, "nse-equity");
assert.equal(indianResearch.value.fundamentals?.data, null, "The NSE source guide must not masquerade as imported fundamentals.");
assert.equal(indianResearch.value.officialFilings?.status, "official_portal_guide_only");
assert.equal(indianResearch.value.officialFilings?.dataImported, false);
assert.equal(indianResearch.value.officialFilings?.numericFactsAvailable, false);
assert.ok(indianResearch.value.officialFilings?.links?.some((item) => item.url === "https://www.nseindia.in/companies-listing/corporate-filings-annual-reports"));
assert.ok(indianResearch.value.officialFilings?.links?.some((item) => item.url === "https://www.nseindia.in/companies-listing/corporate-integrated-filing"));


const moneyTopic = await json("/api/v1/intelligence/search?q=RBI%20repo%20rate");
assert.equal(moneyTopic.response.status, 200, "General financial-topic search must return a report.");
assert.equal(moneyTopic.value.queryType, "financial_or_market_topic");
assert.equal(moneyTopic.value.marketData?.status, "not_requested");
assert.equal(moneyTopic.value.forecast?.generated, false);

const instruments = await json("/api/v1/instruments?market=India");
assert.equal(instruments.response.status, 200);
assert.ok(Array.isArray(instruments.value.items) && instruments.value.items.length > 0);
assert.equal(instruments.value.pricesIncluded, false);
assert.equal(instruments.value.marketDataConnected, false);
assert.equal(instruments.value.catalogStatus, "reference_only_unverified");

const exchanges = await json("/api/v1/exchanges");
assert.equal(exchanges.response.status, 200);
assert.ok(Array.isArray(exchanges.value.items) && exchanges.value.items.length > 0);
assert.equal(exchanges.value.pricesIncluded, false);

const historySources = await json("/api/v1/market/history-sources");
assert.equal(historySources.response.status, 200);
assert.equal(historySources.value.enabled, false);
assert.equal(historySources.value.status, "disabled_by_deployment_config");
assert.equal(historySources.value.rawBarsReturnedToClient, false);

const history = await json("/api/v1/market/history-summary?symbol=AAPL");
assert.equal(history.response.status, 503);
assert.equal(history.value.error, "provider_disabled");
assert.equal(history.value.forecastGenerated, false);

const cryptoQuote = await json("/api/v1/market/quote?symbol=BTC-USD");
assert.equal(cryptoQuote.response.status, 503);
assert.equal(cryptoQuote.value.error, "market_data_rights_unverified");
assert.equal(cryptoQuote.value.displayEnabled, false);
assert.equal(cryptoQuote.value.forecastGenerated, false);

const equityDaily = await json("/api/v1/equities/daily?symbol=AAPL");
assert.equal(equityDaily.response.status, 503);
assert.ok(["api_key_required", "market_data_rights_unverified"].includes(equityDaily.value.error));
assert.equal(equityDaily.value.forecastGenerated, false);

const analysis = await json("/api/v1/analysis", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ symbol: "AAPL", horizon: "5 trading days" })
});
assert.equal(analysis.response.status, 503);
assert.equal(analysis.value.error, "capability_not_configured");
assert.equal(Object.hasOwn(analysis.value, "forecast"), false);
assert.equal(Object.hasOwn(analysis.value, "prediction"), false);

const forecastJournal = await json("/api/v1/forecasts");
assert.equal(forecastJournal.response.status, 503);
assert.ok(forecastJournal.value.error);

process.stdout.write(
  "PASS: DarkFinMo production " + expectedCommit.slice(0, 8) +
  "; homepage and " + assets.size + " built assets returned HTTP 200; " +
  "release identity, isolated Neon Auth/Data API bundle, instrument and exchange metadata verified; " +
  "live quotes, validated forecasts and broker execution remain disabled; SEC fundamentals " +
  (companyFundamentalsStatus.enabled ? "provider is configured" : "provider is gated pending its contact identity") +
  ". No user data was written.\n"
);
