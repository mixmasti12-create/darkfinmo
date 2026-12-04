import assert from "node:assert/strict";

const baseUrl = (process.env.DARKFINMO_PREVIEW_URL || "https://darkfinmo-preview.onrender.com").replace(/\/+$/, "");
const expectedBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH || "deploy/github-main-snapshot-2026-11-11";
const expectedCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT || "3903baddb4a1af1337ea294b0395f13f6ad1f57b";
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
  const body = await response.arrayBuffer();
  assert.ok(body.byteLength > 0, "Built asset must not be empty: " + path);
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
for (const asset of assets) await assertAsset(asset);

const health = await json("/api/health");
assert.equal(health.response.status, 200, "Health endpoint must return HTTP 200.");
assert.equal(health.value.service, "darkfinmo-web");
assert.equal(health.value.status, "ok");
assert.equal(health.value.mode, "local_first_research");
assert.equal(health.value.release?.branch, expectedBranch, "Render branch must match the approved preview snapshot.");
assert.equal(health.value.release?.commit, expectedCommit, "Render commit must exactly match the deployed preview snapshot.");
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
assert.equal(historySources.value.enabled, true, "Preview history-summary flag is enabled and must be tested against the live provider.");
assert.ok(["enabled_historical_daily_summary", "enabled_pending_live_provider_probe"].includes(historySources.value.status));
assert.equal(historySources.value.dataset, "stocks/us");
assert.equal(historySources.value.providerAddressLimitSeconds, 30);
assert.equal(historySources.value.localRequestLimitPerHour, 30);
assert.equal(historySources.value.singleInstanceRateLimiter, true);
assert.equal(historySources.value.rawBarsReturnedToClient, false);
assert.equal(historySources.value.rawRedistributionAllowed, false);
assert.equal(historySources.value.derivedWorksPermitted, true);
assert.equal(historySources.value.validatedForecasts, false);
assert.match(historySources.value.experimentalForecasts, /derived_historical_distribution/);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let historySummary = await json("/api/v1/market/history-summary?symbol=AAPL");
if (historySummary.response.status === 429 && historySummary.value.error === "local_request_interval") {
  process.stdout.write("Waiting for the preview's documented 30-second provider cooldown before one retry.\\n");
  await sleep(31_000);
  historySummary = await json("/api/v1/market/history-summary?symbol=AAPL");
}
assert.equal(historySummary.response.status, 200, "AAPL derived history summary must be available; received HTTP " + historySummary.response.status + " (" + String(historySummary.value.error || "unknown") + ").");
const history = historySummary.value;
assert.equal(history.provider, "GetMarketHistory");
assert.equal(history.symbol, "AAPL");
assert.equal(history.dataset, "stocks/us");
assert.equal(history.dataMode, "historical_daily_derived_summary");
assert.equal(history.interval, "1d");
assert.equal(history.status, "available");
assert.equal(history.rawSeriesIncluded, false);
assert.equal(history.rawBarsReturnedToClient, false);
assert.equal(history.decision, "abstain");
if (history.forecastGenerated === true) {
  assert.equal(history.forecast?.generated, true);
  assert.equal(history.forecast?.validationStatus, "not_validated");
  assert.ok(history.forecast.horizons.every((item) => item.generated === true && item.nonOverlappingSamples === true));
} else {
  assert.equal(history.forecast?.generated, false);
}
assert.equal(history.provenance?.source?.rightsStatus, "terms_permitted_derived_outputs");
assert.equal(history.provenance?.quality?.sourceVerified, false);
for (const field of ["bars", "observations", "ohlcv", "close", "lastClose", "volume"]) {
  assert.equal(Object.hasOwn(history, field), false, "Raw historical data must not be returned: " + field);
}
for (const key of ["windowReturnPct", "dailyReturnStdDevPct", "maxDrawdownPct", "windowRangePct"]) {
  assert.ok(Number.isFinite(history.metrics?.[key]), "Derived metric missing: " + key);
}
const latestBarAgeHours = Number(history.sample?.latestBarAgeHours);
assert.ok(Number.isFinite(latestBarAgeHours) && latestBarAgeHours >= 0 && latestBarAgeHours <= 168, "Latest daily bar must be within the seven-day freshness limit.");
assert.ok(Number.isFinite(Date.parse(history.provenance?.timestamps?.sourceTime)), "Source-bar timestamp missing.");
assert.ok(Number.isFinite(Date.parse(history.retrievedAt)), "Provider retrieval timestamp missing.");
assert.ok(Date.parse(history.provenance.timestamps.sourceTime) <= Date.parse(history.retrievedAt), "Source timestamp cannot be later than retrieval time.");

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
  "PASS: DarkFinMo public preview release " + expectedCommit.slice(0, 8) +
  "; homepage and " + assets.size + " built assets returned HTTP 200; health/release identity and reference metadata verified; " +
  "crypto, equity, historical-summary and forecast paths correctly abstain. No user data was written.\n"
);
