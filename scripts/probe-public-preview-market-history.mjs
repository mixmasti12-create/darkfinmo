const baseUrl = (process.env.DARKFINMO_PREVIEW_URL || "https://darkfinmo-preview.onrender.com").replace(/\/+$/, "");
const expectedBranch = process.env.DARKFINMO_EXPECTED_RENDER_BRANCH || "deploy/github-main-snapshot-2026-11-11";
const expectedCommit = process.env.DARKFINMO_EXPECTED_RENDER_COMMIT || "3903baddb4a1af1337ea294b0395f13f6ad1f57b";
const requestTimeoutMs = 90_000;
const cooldownWaitMs = 31_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function fetchJson(path) {
  const response = await fetch(baseUrl + path, {
    method: "GET",
    headers: { accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(requestTimeoutMs)
  });
  const body = await response.text();
  let json;
  try { json = JSON.parse(body); }
  catch { throw new Error(path + " returned non-JSON HTTP " + response.status); }
  return { response, json };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  const health = await fetchJson("/api/health");
  assert(health.response.ok, "public health endpoint returned HTTP " + health.response.status);
  assert(health.json.status === "ok", "public service health is not ok");
  assert(health.json.release?.branch === expectedBranch, "Render branch mismatch: " + String(health.json.release?.branch));
  assert(typeof health.json.release?.commit === "string" && /^[a-f0-9]{40}$/i.test(health.json.release.commit), "Render deployment commit is missing or invalid");
  const deployedCommit = health.json.release.commit;
  assert(deployedCommit === expectedCommit, "Render release commit mismatch: " + deployedCommit);
  assert(health.json.mode === "local_first_research", "Preview must serve the built local-first research application.");
  assert(health.json.forecastEngine === "not_configured", "forecast engine must remain explicitly unconfigured");
  assert(health.json.realtimeEquities === false, "real-time equities must remain disabled");
  assert(health.json.liveTrading === false, "live trading must remain disabled");

  const sources = await fetchJson("/api/v1/market/history-sources");
  assert(sources.response.ok, "market history source registry returned HTTP " + sources.response.status);
  assert(sources.json.provider === "GetMarketHistory", "unexpected historical provider");
  assert(sources.json.enabled === true, "historical daily summary is not enabled on the public preview");
  assert(["enabled_historical_daily_summary", "enabled_pending_live_provider_probe"].includes(sources.json.status), "unexpected historical source status: " + String(sources.json.status));
  assert(sources.json.dataset === "stocks/us", "unexpected dataset");
  assert(sources.json.providerAddressLimitSeconds === 30, "provider per-address throttle is missing");
  assert(sources.json.singleInstanceRateLimiter === true, "single-instance rate-limit guard is missing");
  assert(sources.json.rawBarsReturnedToClient === false, "raw bars must never be returned to clients");
  assert(sources.json.rawRedistributionAllowed === false, "raw redistribution must remain prohibited");
  assert(sources.json.derivedWorksPermitted === true, "derived-output license status is missing");
  assert.equal(sources.json.validatedForecasts, false, "source registry must keep validated forecasts disabled");
  assert.match(sources.json.experimentalForecasts, /derived_historical_distribution/);

  let summary = await fetchJson("/api/v1/market/history-summary?symbol=AAPL");
  if (summary.response.status === 429 && summary.json.error === "local_request_interval") {
    process.stdout.write("Preview has just restarted; waiting for the documented provider-address cooldown before retrying once.\n");
    await sleep(cooldownWaitMs);
    summary = await fetchJson("/api/v1/market/history-summary?symbol=AAPL");
  }

  assert(summary.response.ok, "AAPL historical summary returned HTTP " + summary.response.status + " (" + String(summary.json.error || "unknown error") + ")");
  const data = summary.json;
  assert(data.provider === "GetMarketHistory" && data.symbol === "AAPL", "response symbol/provider mismatch");
  assert(data.dataMode === "historical_daily_derived_summary" && data.interval === "1d", "response is not daily historical summary data");
  assert(data.status === "available", "AAPL historical sample is not currently fresh enough to use: " + String(data.status));
  assert(data.rawSeriesIncluded === false && data.rawBarsReturnedToClient === false, "response contains or advertises raw market bars");
  assert(data.decision === "abstain", "historical distribution must never be promoted to an actionable decision");
  if (data.forecastGenerated === true) {
    assert(data.forecast?.generated === true, "forecast flag must match the embedded experimental report");
    assert(data.forecast.validationStatus === "not_validated", "experimental distribution must remain unvalidated");
    assert(data.forecast.horizons.every((item) => item.generated === true && item.nonOverlappingSamples === true), "only non-overlapping historical distributions may be surfaced");
  } else {
    assert(data.forecast?.generated === false, "missing forecast must be explicit");
  }
  assert(data.provenance?.source?.rightsStatus === "terms_permitted_derived_outputs", "derived-output provenance is missing");
  assert(data.provenance?.quality?.sourceVerified === false, "single-source provider data must not be claimed as independently verified");

  for (const field of ["bars", "observations", "ohlcv", "close", "lastClose", "volume"]) {
    assert(!Object.hasOwn(data, field), "raw historical field leaked in response: " + field);
  }
  const metrics = data.metrics || {};
  for (const key of ["windowReturnPct", "dailyReturnStdDevPct", "maxDrawdownPct", "windowRangePct"]) {
    assert(Number.isFinite(metrics[key]), "missing or invalid derived metric: " + key);
  }

  const ageHours = Number(data.sample?.latestBarAgeHours);
  assert(Number.isFinite(ageHours) && ageHours >= 0 && ageHours <= 168, "latest daily bar is future-dated or beyond the seven-day freshness window");
  assert(Number.isFinite(Date.parse(data.provenance.timestamps.sourceTime)), "source bar-open timestamp is missing");
  assert(Number.isFinite(Date.parse(data.retrievedAt)), "provider retrieval timestamp is missing");
  assert(Date.parse(data.provenance.timestamps.sourceTime) <= Date.parse(data.retrievedAt), "source timestamp is later than DarkFinMo retrieval time");

  process.stdout.write(
    "PASS: public DarkFinMo historical summary API; Render release " +
    deployedCommit.slice(0, 8) + "; AAPL " + data.sample.barsAnalyzed +
    " daily observations; latest bar age " + ageHours.toFixed(1) +
    " hours; derived metrics and provenance present; raw prices and forecasts absent.\n"
  );
} catch (error) {
  process.stderr.write("Public preview historical-summary probe failed: " + (error instanceof Error ? error.message : "unknown error") + "\n");
  process.exitCode = 1;
}
