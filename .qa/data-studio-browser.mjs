import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const baseURL = process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const postRequests = [];
const modelHostRequests = [];

page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
page.on("request", (request) => {
  if (request.method() === "POST") postRequests.push(request.url());
  const hostname = new URL(request.url()).hostname;
  if (hostname === "huggingface.co" || hostname.endsWith(".huggingface.co") || hostname.endsWith(".hf.co")) {
    modelHostRequests.push(request.url());
  }
});

try {
  await page.route("**/api/v1/intelligence/search/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        feature: "stock_intelligence_search_v1",
        apiKeyRequired: false,
        webResearch: { mode: "free_public_web_metasearch", apiKeyRequired: false, metasearchNodesConfigured: 5 },
        historicalSummary: { provider: "GetMarketHistory", enabled: true, maximumBars: 100 },
        rawCandleHistory: "not_connected",
        validatedForecasts: "not_generated",
        liveQuotes: "not_connected"
      })
    });
  });
  await page.route("**/api/v1/intelligence/search", async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    const query = typeof body?.query === "string" ? body.query : null;
    const instrumentSearch = query === "AAPL";
    const instrument = instrumentSearch ? {
      instrumentId: "apple-inc",
      symbol: "AAPL",
      name: "Apple Inc.",
      market: "United States",
      exchange: "NASDAQ",
      exchangeId: "nasdaq-equity",
      currency: "USD",
      assetClass: "equity",
      metadataStatus: "unverified_reference",
      matchType: "exact_symbol"
    } : null;
    const summary = instrumentSearch ? {
      provider: "GetMarketHistory",
      symbol: "AAPL",
      dataset: "stocks/us",
      status: "available",
      dataMode: "historical_daily_derived_summary",
      interval: "1d",
      currency: "USD",
      retrievedAt: "2026-11-26T15:49:31.000Z",
      checkedAt: "2026-11-26T15:49:31.000Z",
      sample: {
        barsAnalyzed: 100,
        windowStart: "2026-07-01T13:30:00.000Z",
        windowEnd: "2026-11-24T14:30:00.000Z",
        latestBarAgeHours: 68.4,
        freshnessStatus: "delayed"
      },
      metrics: {
        windowReturnPct: 2.5,
        dailyReturnStdDevPct: 0.23,
        maxDrawdownPct: -1.2,
        windowRangePct: 4.1,
        positiveDays: 55,
        negativeDays: 43,
        unchangedDays: 1
      },
      rawSeriesIncluded: false,
      rawBarsReturnedToClient: false,
      forecastGenerated: false,
      decision: "abstain",
      disclaimer: "Derived historical statistics only. No raw prices or forecasts."
    } : null;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        schemaVersion: 1,
        query,
        queryType: instrumentSearch ? "instrument" : "financial_or_market_topic",
        generatedAt: "2026-11-27T10:00:00.000Z",
        resolution: {
          status: instrumentSearch ? "matched_reference_catalog" : "not_found_in_reference_catalog",
          instrument,
          candidates: [],
          catalogStatus: "reference_only_unverified",
          pricesIncluded: false,
          warning: "The instrument catalogue is reference metadata and does not verify a current listing."
        },
        research: {
          status: "evidence_found",
          provider: "SearXNG public metasearch",
          searchNode: "test-node",
          retrievedAt: "2026-11-27T10:00:00.000Z",
          publicationDatesVerified: false,
          results: [{
            title: instrumentSearch ? "Apple Investor Relations" : "Reserve Bank of India",
            url: "https://example.com/research",
            snippet: "Illustrative source excerpt.",
            engine: "test engine",
            publishedDate: null,
            publicationDateStatus: "not_provided",
            retrievedAt: "2026-11-27T10:00:00.000Z"
          }],
          error: null,
          warning: "Search excerpts are unverified source-discovery material."
        },
        marketData: {
          status: instrumentSearch ? "available" : "not_requested",
          provider: instrumentSearch ? "GetMarketHistory" : null,
          summary,
          message: instrumentSearch ? "A derived daily-history summary is available." : "No single instrument was resolved.",
          rawCandlesReturned: false,
          realTimeQuote: false
        },
        fiveYearHistory: { status: "not_connected", message: "No permitted verified five-year raw OHLCV series is connected." },
        fundamentals: { status: "web_sources_only", message: "Filings are discovered, not ingested or calculated." },
        scenarios: { status: "not_generated", message: "A verified historical dataset and calibrated model are required." },
        investmentPlan: { status: "not_generated", message: "Validated prices and risk inputs are required." },
        forecast: { status: "abstain", generated: false, reason: "No validated forecast model was run." },
        nextStep: "Import a permitted OHLCV dataset in Forecast Intelligence.",
        limitations: ["Search snippets are not verified market prices."]
      })
    });
  });

  await page.goto(baseURL, { waitUntil: "networkidle" });
  const navigationLabels = await page.locator("#sidebar .nav button").evaluateAll((buttons) => buttons.map((button) => button.textContent?.replace(button.querySelector(".ico")?.textContent ?? "", "").trim() ?? ""));
  assert.deepEqual(navigationLabels, [
    "Entity Core", "Finance & News", "Tasks & Activity", "Knowledge & Memory",
    "Skills & Models", "Connections", "Settings"
  ], "the sidebar should contain only implemented workspaces and tools");
  assert.equal(await page.locator("#page-entity-core").getAttribute("class"), "page active", "Entity Core must be the actual first screen");
  assert.equal(await page.locator("#page-data-studio").getAttribute("class"), "page", "Data Studio remains a separate workspace");

  await page.getByRole("button", { name: "More tools", exact: true }).click();
  await page.getByRole("button", { name: "Market Explorer", exact: true }).click();
  await page.locator("#page-markets").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Stock & Financial Intelligence", exact: true }).waitFor();
  await page.getByLabel("Search stocks, companies and financial topics").waitFor({ state: "visible" });
  await page.locator("#symbolInput").fill("AAPL");
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await page.getByRole("heading", { name: "Apple Inc. (AAPL)", exact: true }).waitFor();
  await page.getByText("+2.50%", { exact: true }).waitFor();
  await page.getByText("Five-year candles", { exact: true }).waitFor();
  await page.getByText("not connected", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Apple Investor Relations", exact: true }).waitFor();
  assert.equal(await page.getByText("Raw live quotes: not connected", { exact: true }).count(), 1, "the page should never imply that derived historical data is a live quote");
  const intelligenceAccessibility = await new AxeBuilder({ page })
    .include("#page-markets")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    intelligenceAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Stock Intelligence Search should have no WCAG 2.1 AA axe violations",
  );

  await page.locator("#symbolInput").fill("RBI repo rate");
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await page.getByRole("heading", { name: "RBI repo rate", exact: true }).waitFor();
  assert.equal(await page.getByText("not requested", { exact: true }).count(), 1, "general financial topics must not trigger an instrument price lookup");
  await page.locator(".si-next-step .btn").click();
  await page.locator("#page-trading").waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Data Studio" }).click();
  await page.locator("#page-data-studio").waitFor({ state: "visible" });

  const csvRows = ["date,visitors,revenue,segment"];
  for (let index = 1; index <= 40; index += 1) {
    const date = new Date(Date.UTC(2026, 0, index)).toISOString().slice(0, 10);
    csvRows.push([date, index, 2 * index + 3, index <= 20 ? "low" : "high"].join(","));
  }
  const csv = csvRows.join("\n");

  const dataStudioPostBaseline = postRequests.length;
  await page.locator("#ds-file").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });
  await page.getByRole("button", { name: "Analyze dataset" }).click();
  await page.getByText("Analysis complete. Your file was processed locally and was not uploaded.", { exact: true }).waitFor({ timeout: 15000 });

  assert.equal(await page.getByRole("heading", { name: "Column profile" }).count(), 1);
  assert.equal(await page.getByRole("heading", { name: "Histogram chart" }).count(), 1);
  assert.ok(await page.getByText("visitors", { exact: true }).count() > 0);

  const dataAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    dataAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Data Studio should have no WCAG 2.1 AA axe violations",
  );

  const [summaryDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export summary CSV" }).click(),
  ]);
  assert.match(summaryDownload.suggestedFilename(), /sample-summary\.csv$/);
  assert.equal(postRequests.length, dataStudioPostBaseline, "Data Studio local import and export must remain in the browser");

  await page.getByRole("button", { name: "Account Watchlist" }).click();
  await page.locator("#page-portfolio").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Private account watchlist" }).waitFor();
  assert.equal(await page.locator("#accountWatchlistMount .account-watchlist-form").count(), 1);
  assert.equal(await page.getByRole("button", { name: "Load account list" }).count(), 1);



  const mlWorkbenchPostBaseline = postRequests.length;
  await page.getByRole("button", { name: "ML Workbench" }).click();
  await page.locator("#page-ml-workbench").waitFor({ state: "visible" });
  await page.locator("#page-ml-workbench").getByLabel("Task").selectOption("regression");
  await page.getByLabel("Target column").selectOption("revenue");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByText("Ridge linear regression", { exact: true }).waitFor();
  await page.getByText("Beats baseline on RMSE", { exact: true }).waitFor();

  const mlAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    mlAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "ML Workbench should have no WCAG 2.1 AA axe violations",
  );

  await page.locator("#page-ml-workbench").getByLabel("Task").selectOption("classification");
  await page.getByLabel("Target column").selectOption("segment");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByText("Softmax logistic regression", { exact: true }).waitFor();
  await page.getByText("Beats baseline on macro F1", { exact: true }).waitFor();

  await page.locator("#page-ml-workbench").getByLabel("Task").selectOption("forecast");
  await page.getByLabel("Target column").selectOption("revenue");
  await page.locator("#page-ml-workbench").getByLabel(/Forecast horizon/).selectOption("3");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("table", { name: /Horizon-specific error across rolling origins/ }).waitFor();
  await page.getByText("Fixed-horizon rolling-origin predictions", { exact: true }).waitFor();
  assert.equal(await page.locator("#page-ml-workbench").getByLabel(/Forecast horizon/).inputValue(), "3");

  const [multiHorizonDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export experiment JSON" }).click(),
  ]);
  const multiHorizonPath = await multiHorizonDownload.path();
  assert.ok(multiHorizonPath);
  const multiHorizonExperiment = JSON.parse(await readFile(multiHorizonPath, "utf8"));
  assert.equal(multiHorizonExperiment.result.forecastHorizon, 3);
  assert.equal(multiHorizonExperiment.result.nominalIntervalCoverage, 0.9);
  assert.equal(multiHorizonExperiment.result.minimumIntervalCalibrationSamples, 20);
  assert.ok(multiHorizonExperiment.result.bestByMaeByHorizon.length >= 2);
  assert.ok(multiHorizonExperiment.result.methods.every((method) => method.horizonMetrics.length >= 2));
  assert.ok(multiHorizonExperiment.result.methods.every((method) => method.intervalMetrics.length >= 2));
  assert.ok(multiHorizonExperiment.result.methods.every((method) => method.intervalPredictions.length > 0));
  assert.equal(await page.getByRole("heading", { name: "Historical residual ranges · nominal 90% target" }).count(), 1);
  assert.equal(await page.getByRole("region", { name: "Forecast interval calibration quality table" }).count(), 1);

  const forecastTables = page.locator("#page-ml-workbench .ml-table-wrap");
  assert.ok(await forecastTables.count() >= 3);
  for (let index = 0; index < await forecastTables.count(); index += 1) {
    const tableRegion = forecastTables.nth(index);
    assert.equal(await tableRegion.getAttribute("tabindex"), "0");
    assert.equal(await tableRegion.getAttribute("role"), "region");
    assert.ok((await tableRegion.getAttribute("aria-label"))?.length > 0);
  }

  const forecastAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    forecastAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Multi-horizon ML Workbench should have no WCAG 2.1 AA axe violations",
  );

  await page.locator("#page-ml-workbench").getByLabel("Task").selectOption("forecast");
  await page.getByLabel("Target column").selectOption("revenue");
  await page.locator("#page-ml-workbench").getByLabel(/Forecast horizon/).selectOption("1");
  await page.getByLabel("Time column (optional)").selectOption("date");
  await page.getByRole("button", { name: "Run model" }).click();
  await page.getByText("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("region", { name: "Forecast method comparison table" }).getByRole("rowheader", { name: "Drift (linear trend)" }).waitFor();

  const [experimentDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export experiment JSON" }).click(),
  ]);
  assert.match(experimentDownload.suggestedFilename(), /sample-experiment\.json$/);
  assert.equal(postRequests.length, mlWorkbenchPostBaseline, "ML Workbench training and export must remain in the browser");

  const scientistLabPostBaseline = postRequests.length;
  await page.getByRole("button", { name: "Scientist Lab", exact: true }).click();
  await page.locator("#page-scientist-lab").waitFor({ state: "visible" });
  await page.getByLabel("Research question (optional)").fill("Does visitor count help explain revenue?");
  await page.getByRole("button", { name: "Generate research report" }).click();
  await page.getByText("Research report generated locally. Review each evidence item and caveat.", { exact: true }).waitFor({ timeout: 10000 });
  await page.getByLabel("Numeric measure").selectOption("2");
  await page.getByLabel("Group column").selectOption("3");
  await page.getByLabel("Group A").selectOption("low");
  await page.getByLabel("Group B").selectOption("high");
  await page.locator(".inference-lab").getByLabel("Resamples").selectOption("999");
  await page.getByRole("button", { name: "Run independent-groups analysis" }).click();
  await page.getByRole("heading", { name: "Permutation and bootstrap results" }).waitFor({ timeout: 10000 });
  await page.getByText("Two-sided permutation p-value", { exact: true }).waitFor();
  await page.getByText(/Invalid\/missing measure values excluded: 0/).waitFor();
  await page.getByLabel("Before measurement").selectOption("1");
  await page.getByLabel("After measurement").selectOption("2");
  await page.getByLabel("Bootstrap resamples").selectOption("999");
  await page.getByRole("button", { name: "Run paired measurements analysis" }).click();
  await page.getByRole("heading", { name: "Paired-measurement results" }).waitFor({ timeout: 10000 });
  await page.getByText("Matched pairs", { exact: true }).waitFor();
  await page.getByText("Standardized mean change (dᶻ)", { exact: true }).waitFor();
  await page.getByText("Sign-flip permutation p-value", { exact: true }).waitFor();
  await page.getByText(/Incomplete\/invalid rows excluded: 0/).waitFor();
  await page.getByRole("heading", { name: "Scientist Council Trace" }).waitFor();
  await page.getByRole("heading", { name: "Data Quality Auditor" }).waitFor();
  await page.getByRole("heading", { name: "Statistician" }).waitFor();
  await page.getByRole("heading", { name: "ML Evaluator" }).waitFor();
  await page.getByRole("heading", { name: "Reproducibility Auditor" }).waitFor();
  await page.getByRole("heading", { name: "Skeptical Evidence Reviewer" }).waitFor();
  await page.getByText("deterministic-local", { exact: true }).waitFor();

  await page.getByRole("heading", { name: "Local AI runtime readiness" }).waitFor();
  await page.getByRole("button", { name: "Check device readiness" }).click();
  await page.getByText("Device capability check completed. No model was downloaded or started.", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("heading", { name: "Local model catalogue" }).waitFor();
  const blockedDownload = page.getByRole("button", { name: "Download unavailable — manifest verification pending" });
  assert.equal(await blockedDownload.isDisabled(), true, "model download must remain disabled without a verified artifact manifest");
  await page.getByRole("button", { name: "Inspect DarkFinMo cache" }).click();
  await page.getByText(/DarkFinMo model cache inspected\./).waitFor({ timeout: 10000 });
  assert.equal(modelHostRequests.length, 0, "catalogue and cache inspection must not request model files from Hugging Face");
  await page.getByRole("heading", { name: "Research observations" }).waitFor();
  await page.getByRole("heading", { name: "Hypotheses to test" }).waitFor();
  await page.getByRole("heading", { name: "Evidence register" }).waitFor();

  const scientistAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    scientistAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Scientist Lab should have no WCAG 2.1 AA axe violations",
  );

  const [markdownDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report Markdown" }).click(),
  ]);
  assert.match(markdownDownload.suggestedFilename(), /sample-scientist-report\.md$/);

  const [jsonDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export report JSON" }).click(),
  ]);
  assert.match(jsonDownload.suggestedFilename(), /sample-scientist-report\.json$/);

  const [councilDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export council audit JSON" }).click(),
  ]);
  assert.match(councilDownload.suggestedFilename(), /sample-scientist-council-audit\.json$/);

  const [bundleDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export reproducibility bundle" }).click(),
  ]);
  assert.match(bundleDownload.suggestedFilename(), /sample-reproducibility-bundle\.json$/);
  const bundlePath = await bundleDownload.path();
  assert.ok(bundlePath, "reproducibility bundle should be saved by the browser download handler");
  const reproducibilityBundle = JSON.parse(await readFile(bundlePath, "utf8"));
  assert.equal(reproducibilityBundle.schemaVersion, "darkfinmo.reproducibility.v2");
  assert.equal(reproducibilityBundle.integrity.canonicalization, "DarkFinmo stable JSON v2");
  assert.equal(reproducibilityBundle.integrity.rawDatasetIncluded, false);
  assert.equal(reproducibilityBundle.integrity.predictionRowsIncluded, false);
  assert.equal("rows" in reproducibilityBundle.dataset, false);
  assert.equal(reproducibilityBundle.dataset.rowCount, 40);
  assert.ok(/^[a-f0-9]{64}$/.test(reproducibilityBundle.dataset.fingerprint));
  assert.ok(/^[a-f0-9]{64}$/.test(reproducibilityBundle.integrity.bundleFingerprint));
  assert.ok(reproducibilityBundle.provenance.entities.some((entity) => entity.type === "ScientistCouncilRun"));
  assert.ok(reproducibilityBundle.experiments.every((item) => !("predictions" in item)));

  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles(bundlePath);
  await page.getByText("Bundle check: verified", { exact: true }).waitFor({ timeout: 10000 });
  assert.ok(await page.getByText(/Bundle hash: verified · Loaded dataset: match/).count() > 0);
  assert.equal(postRequests.length, scientistLabPostBaseline, "Scientist Lab analysis and reports must remain in the browser");

  await page.getByRole("button", { name: "Entity Core", exact: true }).click();
  await page.locator("#page-entity-core").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Open tools", exact: true }).click();
  await page.getByRole("heading", { name: "Universal Entity Core", exact: true }).waitFor();
  await page.getByRole("heading", { name: "Operational learning loop" }).waitFor();
  await page.getByRole("heading", { name: "Provisional world model" }).waitFor();
  assert.equal((await page.getByText("Paused", { exact: true }).textContent())?.trim(), "Paused");
  await page.getByRole("button", { name: "Start independent operation" }).click();
  await page.getByText(/Completed: Refresh platform audit after environment change/).waitFor({ timeout: 15000 });
  assert.equal((await page.locator(".entity-metrics > div").nth(0).locator("strong").textContent())?.trim(), "1");
  assert.equal((await page.locator(".entity-metrics > div").nth(1).locator("strong").textContent())?.trim(), "1");
  await page.getByRole("button", { name: "Pause autonomy" }).click();
  await page.getByText("Autonomy paused. Existing memory is retained.", { exact: true }).waitFor();


  await page.route("**/api/v1/research/scholarly", async (route) => {
    const body = route.request().postDataJSON();
    assert.equal(body.query, "time-series forecasting under concept drift");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        query: "time-series forecasting under concept drift",
        status: "ok",
        provider: "Crossref",
        apiKeyRequired: false,
        resultCount: 1,
        retrievedAt: "2026-11-11T10:00:00.000Z",
        cache: { hit: false, ageSeconds: 0 },
        limitations: ["Metadata only."],
        results: [{
          id: "doi:10.1234/concept-drift.2026",
          title: "A benchmark for concept drift in time series",
          authors: ["A. Researcher", "B. Statistician"],
          publicationDate: "2026-02-10",
          publicationYear: 2026,
          publicationDatePrecision: "day",
          journal: "Methods in Data Science",
          publisher: "Example Press",
          type: "journal-article",
          doi: "10.1234/concept-drift.2026",
          doiUrl: "https://doi.org/10.1234/concept-drift.2026",
          articleUrl: "https://publisher.example/articles/concept-drift",
          citedByCount: 3,
          provider: "Crossref",
          retrievedAt: "2026-11-11T10:00:00.000Z"
        }]
      })
    });
  });

  await page.getByRole("button", { name: "Finance & News", exact: true }).click();
  await page.locator("#page-research").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Search → Bring back → Analyze" }).waitFor();
  await page.getByLabel("Search the public web").waitFor({ state: "visible" });
  await page.getByLabel("Paste a public page URL from Google or another search engine").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Import pasted URL" }).waitFor();
  await page.getByText(/No paid search provider is used/).waitFor();
  await page.getByLabel("Scholarly topic, method, author or DOI").fill("time-series forecasting under concept drift");
  await page.getByRole("button", { name: "Search scholarly works" }).click();
  await page.getByRole("heading", { name: "A benchmark for concept drift in time series" }).waitFor();
  assert.equal(await page.getByText("2026-02-10", { exact: true }).count(), 1);
  assert.equal(await page.getByRole("link", { name: "DOI: 10.1234/concept-drift.2026" }).getAttribute("href"), "https://doi.org/10.1234/concept-drift.2026");
  assert.equal(await page.locator("#researchForm").count(), 1, "legacy Google search fallback should remain available");

  const researchAccessibility = await new AxeBuilder({ page })
    .include(".research-desk-v1")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    researchAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "Research Desk should have no WCAG 2.1 AA axe violations",
  );

  const [researchDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  assert.match(researchDownload.suggestedFilename(), /darkfinmo-research-results\.json$/);

  // Import and search an NSE reference file entirely in the browser.
  await page.getByRole("button", { name: "Market Explorer", exact: true }).click();
  await page.locator("#page-markets").waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Stock & Financial Intelligence", exact: true }).waitFor();
  await page.getByLabel("Instrument reference exchange").selectOption("NSE");
  await page.getByLabel("Instrument reference source URL").fill(
    "https://www.nseindia.in/static/market-data/securities-available-for-trading",
  );
  await page.getByLabel("Instrument reference file").setInputFiles({
    name: "nse-reference-fixture.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([
      "SYMBOL,NAME OF COMPANY,SERIES,ISIN NUMBER,MARKET LOT,TICK SIZE",
      "RELIANCE,Reliance Industries Limited,EQ,INE002A01018,1,0.05",
      "TCS,Tata Consultancy Services Limited,EQ,INE467B01029,1,0.05",
    ].join("\n"), "utf8"),
  });
  await page.getByText(/2 reference listing\(s\) parsed for NSE/).waitFor({ timeout: 10000 });
  assert.equal(await page.locator(".mh-reference-table tbody tr").count(), 2);
  assert.match(await page.locator(".mh-reference-hash").innerText(), /sha256:/);
  assert.match(await page.locator(".mh-reference-results").innerText(), /user_supplied_unverified/);
  assert.match(await page.locator(".mh-reference-results").innerText(), /user_supplied_rights_unverified/);
  await page.getByLabel("Search imported instruments").fill("RELIANCE");
  assert.equal(await page.locator(".mh-reference-table tbody tr").count(), 1);
  assert.match(await page.locator(".mh-reference-table tbody").innerText(), /RELIANCE/);
  assert.doesNotMatch(await page.locator(".mh-reference-table tbody").innerText(), /Tata Consultancy/);

  // BSE Scrip Master keeps Instrument Code as the symbol and Scrip Code as a separate identifier.
  await page.getByLabel("Search imported instruments").fill("");
  await page.getByLabel("Instrument reference exchange").selectOption("BSE");
  await page.getByLabel("Instrument reference source URL").fill(
    "https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?attachedId=e99e2ca5-95d7-4173-83da-7774412bbb2d&id=20220531-44",
  );
  await page.getByLabel("Instrument reference file").setInputFiles({
    name: "bse-scrip-master-fixture.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([
      "Scrip Code,Instrument Code,Group Name,Scrip Name,ISIN CODE,Market Lot,Security Type Flag,New Tick Size",
      "500180,HDFCBANK,A,HDFC Bank Limited,INE040A01034,1,EQ,0.05",
    ].join("\n"), "utf8"),
  });
  await page.getByText(/1 reference listing\(s\) parsed for BSE/).waitFor({ timeout: 10000 });
  const bseRows = await page.locator(".mh-reference-table tbody").innerText();
  assert.match(bseRows, /HDFCBANK/);
  assert.match(bseRows, /Code 500180/);
  assert.match(bseRows, /0\.05/);

  const referenceAccessibility = await new AxeBuilder({ page })
    .include(".mh-reference")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    referenceAccessibility.violations.map((violation) => ({ id: violation.id, impact: violation.impact, description: violation.description })),
    [],
    "The local instrument reference importer should have no WCAG 2.1 AA axe violations",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileOverflow = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const elements = [...document.querySelectorAll("body *")];
    const offenders = elements
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id || null,
          className: typeof element.className === "string" ? element.className.slice(0, 160) : null,
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          text: (element.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 90),
        };
      })
      .filter((element) => element.right > viewportWidth + 2 || element.left < -2 || element.scrollWidth > element.clientWidth + 2)
      .slice(0, 30);
    return {
      viewportWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      offenders,
    };
  });
  const pageOverflow = mobileOverflow.documentWidth - mobileOverflow.viewportWidth;
  assert.ok(pageOverflow <= 2, "Stock Intelligence mobile viewport overflow diagnostic: " + JSON.stringify(mobileOverflow));

  assert.equal(modelHostRequests.length, 0, "the model registry must not download or contact the model host automatically");
  assert.deepEqual(pageErrors, [], "The browser should not report uncaught page errors");
  console.log("Data Studio, ML Workbench and Scientist Lab browser/accessibility checks passed.");
} finally {
  await context.close();
  await browser.close();
}
