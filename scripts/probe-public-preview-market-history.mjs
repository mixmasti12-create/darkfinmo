import assert from "node:assert/strict";

const baseUrl = (process.env.DARKFINMO_PREVIEW_URL || "https://darkfinmo-entity-core-release-candidate.onrender.com").replace(/\/+$/, "");
const expectedBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH || "release/entity-core-main-2026-12-04";
const expectedCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT || "";

async function fetchJson(path) {
  const response = await fetch(baseUrl + path, {
    method: "GET",
    headers: { accept: "application/json", "cache-control": "no-cache, no-store" },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000)
  });
  const body = await response.text();
  let json;
  try { json = JSON.parse(body); }
  catch { throw new Error(path + " returned non-JSON HTTP " + response.status); }
  return { response, json };
}

try {
  const health = await fetchJson("/api/health");
  assert.equal(health.response.status, 200, "Candidate health endpoint must return HTTP 200.");
  assert.equal(health.json.status, "ok", "Candidate service health must be ok.");
  assert.equal(health.json.release?.branch, expectedBranch, "Candidate branch identity mismatch.");
  const deployedCommit = health.json.release?.commit;
  assert.match(String(deployedCommit || ""), /^[a-f0-9]{40}$/i, "Candidate release commit must be a full Git SHA.");
  assert.equal(health.json.release?.buildCommit, deployedCommit, "Candidate build commit must match release identity.");
  assert.equal(health.json.release?.runtimeCommit, deployedCommit, "Candidate runtime commit must match release identity.");
  assert.equal(health.json.release?.runtimeMatchesBuild, true, "Candidate runtime must match its built application.");
  if (expectedCommit) assert.equal(deployedCommit, expectedCommit, "Candidate commit must match the explicitly pinned snapshot.");
  assert.equal(health.json.liveTrading, false, "Live trading must remain disabled.");
  assert.equal(health.json.realtimeEquities, false, "Realtime equities must remain disabled.");
  assert.equal(health.json.capabilities?.validatedFinancialForecasts, "not_configured", "Validated forecasts must remain disabled.");
  assert.equal(health.json.capabilities?.liveBrokerExecution, "disabled", "Broker execution must remain disabled.");

  const sources = await fetchJson("/api/v1/market/history-sources");
  assert.equal(sources.response.status, 200, "Historical-source status must return HTTP 200.");
  assert.equal(sources.json.provider, "GetMarketHistory", "Unexpected historical provider.");
  assert.equal(sources.json.enabled, false, "Historical market data must stay disabled pending separate customer-facing display permission.");
  assert.equal(sources.json.status, "disabled_by_deployment_config", "Historical provider must identify its disabled deployment state.");
  assert.equal(sources.json.dataset, "stocks/us", "Unexpected historical dataset.");
  assert.equal(sources.json.rawBarsReturnedToClient, false, "Raw bars must never be returned to clients.");
  assert.equal(sources.json.rawRedistributionAllowed, false, "Raw redistribution must remain prohibited.");
  assert.equal(sources.json.derivedWorksPermitted, true, "Derived-output terms metadata must remain explicit.");
  assert.equal(sources.json.validatedForecasts, false, "Historical data must not enable validated forecasts.");

  const summary = await fetchJson("/api/v1/market/history-summary?symbol=AAPL");
  assert.equal(summary.response.status, 503, "Historical summary must return unavailable while the deployment gate is off.");
  assert.equal(summary.json.error, "provider_disabled", "Historical summary must report the explicit provider-disabled gate.");
  assert.equal(summary.json.provider, "GetMarketHistory");
  assert.equal(summary.json.rawSeriesIncluded, false);
  assert.equal(summary.json.rawBarsReturnedToClient, false);
  assert.equal(summary.json.forecastGenerated, false);
  assert.equal(summary.json.fallbackAvailable, true, "User-provided OHLCV import remains the safe fallback.");

  process.stdout.write(
    "PASS: release candidate " + (deployedCommit || "").slice(0, 8) +
    "; historical market API remains explicitly permission-gated; no upstream market-data request or user-data write was made.\\n"
  );
} catch (error) {
  process.stderr.write("Candidate historical-data gate probe failed: " + (error instanceof Error ? error.message : "unknown error") + "\\n");
  process.exitCode = 1;
}
