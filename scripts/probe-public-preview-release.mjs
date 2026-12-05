import assert from "node:assert/strict";

const baseUrl = (process.env.DARKFINMO_PREVIEW_URL || "https://darkfinmo-entity-core-release-candidate.onrender.com").replace(/\/+$/, "");
const expectedBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH || "release/entity-core-main-2026-12-04";
const expectedCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT || "";
const expectedNeonAuthHost = process.env.DARKFINMO_EXPECTED_NEON_AUTH_HOST || "";
const expectedNeonDataApiHost = process.env.DARKFINMO_EXPECTED_NEON_DATA_API_HOST || "";
const timeoutMs = 30_000;

async function request(path, options = {}) {
  return fetch(baseUrl + path, {
    ...options,
    headers: {
      accept: "application/json, text/html;q=0.9, */*;q=0.8",
      "cache-control": "no-cache, no-store",
      pragma: "no-cache",
      "user-agent": "DarkFinMo-Public-Release-Probe/1.0",
      ...(options.headers || {})
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs)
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

async function assertAsset(path) {
  const response = await request(path, { headers: { accept: "*/*" } });
  assert.equal(response.status, 200, "Built asset must load: " + path);
  const body = await response.text();
  assert.ok(body.length > 0, "Built asset must not be empty: " + path);
  return body;
}

const homepage = await request("/");
assert.equal(homepage.status, 200, "Public preview homepage must return HTTP 200.");
assert.match(homepage.headers.get("content-type") || "", /text\/html/i, "Homepage must be HTML.");
const html = await homepage.text();
assert.match(html, /id=["']page-data-studio["']/, "Data Studio must be present in the built application shell.");
assert.match(html, /\/assets\/[^"' ]+\.js/, "Homepage must reference a compiled Vite JavaScript bundle.");
assert.match(html, /\/assets\/[^"' ]+\.css/, "Homepage must reference a compiled Vite stylesheet.");

const assets = new Set();
for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
  const url = new URL(match[1], baseUrl);
  if (!url.pathname.startsWith("/assets/")) continue;
  assert.equal(url.origin, new URL(baseUrl).origin, "Built asset must be served from the same origin.");
  assets.add(url.pathname);
}
assert.ok(assets.size >= 2, "Homepage must reference its compiled JS and CSS assets.");
const assetBodies = new Map();
for (const asset of assets) assetBodies.set(asset, await assertAsset(asset));

assert.ok(expectedNeonAuthHost, "Expected isolated Neon Auth host must be configured for this probe.");
assert.ok(expectedNeonDataApiHost, "Expected isolated Neon Data API host must be configured for this probe.");
const javascript = [...assetBodies.entries()]
  .filter(([path]) => /\\.m?js$/.test(path))
  .map(([, body]) => body)
  .join("\\n");
assert.ok(javascript.length > 0, "Homepage must expose at least one compiled JavaScript asset.");
assert.ok(
  javascript.includes(expectedNeonAuthHost),
  "Live browser bundle must use the approved isolated Neon Auth host."
);
assert.ok(
  javascript.includes(expectedNeonDataApiHost),
  "Live browser bundle must use the approved isolated Neon Data API host."
);

const health = await json("/api/health");
assert.equal(health.response.status, 200, "Health endpoint must return HTTP 200.");
assert.equal(health.value.service, "darkfinmo-web");
assert.equal(health.value.status, "ok");
assert.equal(health.value.mode, "local_first_research");
assert.equal(health.value.release?.branch, expectedBranch, "Render branch must match the approved preview snapshot.");
const deployedCommit = health.value.release?.commit;
assert.match(String(deployedCommit || ""), /^[a-f0-9]{40}$/i, "Render release commit must be a full Git commit SHA.");
assert.equal(health.value.release?.buildCommit, deployedCommit, "Render build commit must match the deployed release commit.");
assert.equal(health.value.release?.runtimeCommit, deployedCommit, "Render runtime commit must match the deployed release commit.");
assert.equal(health.value.release?.runtimeMatchesBuild, true, "Render runtime must match the built application.");
if (expectedCommit) assert.equal(deployedCommit, expectedCommit, "Render commit must match the explicitly pinned release snapshot.");
assert.equal(health.value.forecastEngine, "not_configured", "Forecast engine must remain disabled.");
assert.equal(health.value.realtimeEquities, false, "Realtime equities must remain disabled.");
assert.equal(health.value.liveTrading, false, "Live trading must remain disabled.");
assert.equal(health.value.capabilities?.validatedFinancialForecasts, "not_configured");
assert.equal(health.value.capabilities?.liveBrokerExecution, "disabled");
assert.ok(String(health.value.authentication || "").startsWith("neon_auth_configured"), "Preview Auth configuration must be present.");
assert.ok(String(health.value.persistence || "").startsWith("neon_data_api_configured"), "Preview workspace storage configuration must be present.");

const instruments = await json("/api/v1/instruments?market=India");
assert.equal(instruments.response.status, 200, "Instrument reference endpoint must return HTTP 200.");
assert.ok(Array.isArray(instruments.value.items) && instruments.value.items.length > 0, "India instrument reference list must be populated.");
assert.equal(instruments.value.pricesIncluded, false, "Instrument reference API must not fabricate or return prices.");
assert.equal(instruments.value.marketDataConnected, false, "Instrument metadata must not imply a live market connection.");
assert.equal(instruments.value.catalogStatus, "reference_only_unverified");

const exchanges = await json("/api/v1/exchanges");
assert.equal(exchanges.response.status, 200, "Exchange metadata endpoint must return HTTP 200.");
assert.ok(Array.isArray(exchanges.value.items) && exchanges.value.items.length > 0, "Exchange metadata must be populated.");
assert.equal(exchanges.value.pricesIncluded, false);

const cryptoQuote = await json("/api/v1/market/quote?symbol=BTC-USD");
assert.equal(cryptoQuote.response.status, 503, "Crypto quote must remain permission-gated.");
assert.equal(cryptoQuote.value.error, "market_data_rights_unverified");
assert.equal(cryptoQuote.value.displayEnabled, false);
assert.equal(cryptoQuote.value.forecastGenerated, false);

const equityDaily = await json("/api/v1/equities/daily?symbol=AAPL");
assert.equal(equityDaily.response.status, 503, "Equity history must remain unavailable until its data rights are configured.");
assert.ok(["api_key_required", "market_data_rights_unverified"].includes(equityDaily.value.error));
assert.equal(equityDaily.value.forecastGenerated, false);

const historySources = await json("/api/v1/market/history-sources");
assert.equal(historySources.response.status, 200, "Historical source registry must return HTTP 200.");
assert.equal(historySources.value.provider, "GetMarketHistory");
assert.equal(historySources.value.enabled, false, "Historical market data must remain disabled until separate customer-facing display permission is confirmed.");
assert.equal(historySources.value.status, "disabled_by_deployment_config");
assert.equal(historySources.value.dataset, "stocks/us");
assert.equal(historySources.value.providerAddressLimitSeconds, 30);
assert.equal(historySources.value.localRequestLimitPerHour, 30);
assert.equal(historySources.value.singleInstanceRateLimiter, true);
assert.equal(historySources.value.rawBarsReturnedToClient, false);
assert.equal(historySources.value.rawRedistributionAllowed, false);
assert.equal(historySources.value.derivedWorksPermitted, true);
assert.equal(historySources.value.validatedForecasts, false);

const disabledHistory = await json("/api/v1/market/history-summary?symbol=AAPL");
assert.equal(disabledHistory.response.status, 503, "Historical data must remain unavailable until display permission is verified.");
assert.equal(disabledHistory.value.error, "provider_disabled");
assert.equal(disabledHistory.value.provider, "GetMarketHistory");
assert.equal(disabledHistory.value.rawSeriesIncluded, false);
assert.equal(disabledHistory.value.rawBarsReturnedToClient, false);
assert.equal(disabledHistory.value.forecastGenerated, false);
assert.equal(disabledHistory.value.fallbackAvailable, true);

const intelligenceSearch = await json("/api/v1/intelligence/search/status");
assert.equal(intelligenceSearch.response.status, 200, "Stock research capability status must return HTTP 200.");
assert.equal(intelligenceSearch.value.feature, "stock_intelligence_search_v1");
assert.equal(intelligenceSearch.value.apiKeyRequired, false);
assert.equal(intelligenceSearch.value.webResearch?.apiKeyRequired, false);
assert.equal(intelligenceSearch.value.webResearch?.paidProviderRequired, false);

const worldBankStatus = await json("/api/v1/research/world-bank/status");
assert.equal(worldBankStatus.response.status, 200, "World Bank research status must return HTTP 200.");
assert.equal(worldBankStatus.value.provider, "World Bank Indicators API v2");
assert.equal(worldBankStatus.value.available, true);
assert.equal(worldBankStatus.value.authenticationRequired, false);

const scholarlyStatus = await json("/api/v1/research/scholarly/status");
assert.equal(scholarlyStatus.response.status, 200, "Scholarly research status must return HTTP 200.");
assert.equal(scholarlyStatus.value.provider, "Crossref REST API");
assert.equal(scholarlyStatus.value.apiKeyRequired, false);

const pageResearchStatus = await json("/api/v1/research/page/status");
assert.equal(pageResearchStatus.response.status, 200, "Public page extraction status must return HTTP 200.");
assert.equal(pageResearchStatus.value.mode, "public_https_html_extraction");
assert.equal(pageResearchStatus.value.apiKeyRequired, false);
assert.equal(pageResearchStatus.value.paidProviderRequired, false);

const analysis = await json("/api/v1/analysis", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ symbol: "AAPL", horizon: "5 trading days" })
});
assert.equal(analysis.response.status, 503, "Financial analysis must abstain until a validated model and approved feed are configured.");
assert.ok(analysis.value.error, "Unavailable analysis must return an explicit error.");
assert.match(String(analysis.value.message || ""), /not configured|unavailable|forecast/i);

const forecastJournal = await json("/api/v1/forecasts");
assert.equal(forecastJournal.response.status, 503, "Forecast journal must not be exposed as an active capability.");
assert.ok(forecastJournal.value.error);

process.stdout.write(
  "PASS: DarkFinMo release candidate " + (deployedCommit || "").slice(0, 8) +
  "; homepage and " + assets.size + " built assets returned HTTP 200; health/release identity and reference metadata verified; " +
  "crypto, equity, historical-summary and forecast paths correctly abstain. No user data was written.\n"
);
