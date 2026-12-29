import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.env.DARKFINMO_BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const pageErrors = [];

const filing = {
  taxonomy: "us-gaap",
  tag: "RevenueFromContractWithCustomerExcludingAssessedTax",
  unit: "USD",
  form: "10-K",
  filedAt: "2025-10-31",
  accessionNumber: "0000320193-25-000079",
  periodStart: "2024-09-29",
  periodEnd: "2025-09-27",
};

const report = {
  schemaVersion: 1,
  query: "AAPL",
  queryType: "instrument",
  requestedExchange: null,
  generatedAt: "2026-11-27T12:00:00.000Z",
  resolution: {
    status: "matched_reference_catalog",
    instrument: {
      instrumentId: "apple-nasdaq-equity",
      symbol: "AAPL",
      name: "Apple Inc.",
      market: "United States",
      exchange: "NASDAQ",
      exchangeId: "nasdaq-equity",
      currency: "USD",
      assetClass: "equity",
      metadataStatus: "reference_only_unverified",
      matchType: "exact_symbol",
    },
    candidates: [],
    catalogStatus: "reference_only_unverified",
    pricesIncluded: false,
    warning: "The instrument catalogue is reference metadata, not proof of a current listing.",
  },
  research: {
    status: "evidence_found",
    provider: "Synthetic browser fixture",
    searchNode: null,
    retrievedAt: "2026-11-27T12:00:00.000Z",
    publicationDatesVerified: false,
    results: [
      { title: "Apple reports quarterly results", url: "https://investor.apple.com/news/", snippet: "Synthetic source snippet for browser verification.", engine: "Synthetic Search", publishedDate: "2026-10-28", publicationDateStatus: "available", retrievedAt: "2026-11-27T12:00:00.000Z" },
      { title: "Apple investor relations", url: "https://investor.apple.com/", snippet: "Second synthetic source snippet.", engine: "Synthetic Search", publishedDate: null, publicationDateStatus: "not_provided", retrievedAt: "2026-11-27T12:00:00.000Z" },
    ],
    error: null,
    warning: "Source-discovery records are synthetic in this browser test.",
  },
  marketData: {
    status: "available",
    provider: "GetMarketHistory",
    summary: {
      provider: "GetMarketHistory",
      symbol: "AAPL",
      status: "available",
      retrievedAt: "2026-11-27T12:00:00.000Z",
      sample: { barsAnalyzed: 500, windowStart: "2024-11-27T00:00:00.000Z", windowEnd: "2026-11-25T00:00:00.000Z", latestBarAgeHours: 48, freshnessStatus: "delayed" },
       chart: {
         type: "indexed_weekly_close",
         interval: "1w",
         basis: "first_week_close_100",
         indexBase: 100,
         rawPricesReturned: false,
         points: [
           { date: "2024-11-25", indexedClose: 100 },
           { date: "2025-02-24", indexedClose: 104.2 },
           { date: "2025-05-26", indexedClose: 101.8 },
           { date: "2025-08-25", indexedClose: 110.5 },
           { date: "2025-11-24", indexedClose: 108.9 },
           { date: "2026-02-23", indexedClose: 116.4 },
           { date: "2026-05-25", indexedClose: 113.8 },
           { date: "2026-08-24", indexedClose: 121.3 },
           { date: "2026-11-23", indexedClose: 112.2 }
         ]
       },
      metrics: { windowReturnPct: 12.2, dailyReturnStdDevPct: 1.4, maxDrawdownPct: -9.4, windowRangePct: 25.8, positiveDays: 280, negativeDays: 220, unchangedDays: 0 },
      forecast: {
        status: "experimental_available",
        generated: true,
        reason: "Historical forward-return distributions are available. They have not passed prospective model validation.",
        validationStatus: "not_validated",
        sourceAgeHours: 48,
        horizonUnit: "trading_sessions",
        roundTripCostAssumptionBps: 30,
        horizons: [
          { horizonBars: 5, generated: true, nonOverlappingSamples: true, sampleCount: 96, probabilityUpPct: 47.9, probabilityDownPct: 32.3, probabilityFlatPct: 19.8, medianReturnPct: 0.31, percentile5ReturnPct: -4.1, percentile95ReturnPct: 5.4, evidenceStrength: "limited" },
          { horizonBars: 20, generated: true, nonOverlappingSamples: true, sampleCount: 24, probabilityUpPct: 50.0, probabilityDownPct: 29.2, probabilityFlatPct: 20.8, medianReturnPct: 1.1, percentile5ReturnPct: -8.2, percentile95ReturnPct: 10.7, evidenceStrength: "very_limited" },
        ],
      },
      modelResearch: {
        engine: "DarkFinMo multi-horizon decision research",
        modelVersion: "regime-analogue-research-v4",
        status: "blocked_incomplete_trial_inventory",
        sourceStatus: "provider_unverified",
        asOf: "2026-11-25T00:00:00.000Z",
        generatedAt: "2026-11-27T12:00:00.000Z",
        selectionBiasAuditStatus: "missing_trial_count",
        directionalDecisionEnabled: false,
        horizons: [
          { horizonBars: 1, stance: "ABSTAIN", currentRegime: "trend_up",
            validationStatus: "candidate_beats_benchmarks", holdoutStatus: "candidate_beats_benchmarks",
            decisionEligibilityStatus: "blocked_incomplete_trial_inventory",
            sampleCount: 90, currentClassCounts: { up: 38, down: 30, hold: 22 },
            probabilityUpPct: 42.2, probabilityDownPct: 34.1, probabilityFlatPct: 23.7,
            meanNetReturnPct: 0.12, medianNetReturnPct: 0.08, percentile5NetReturnPct: -1.8, percentile95NetReturnPct: 2.1,
            validationPredictionCount: 72, validationClassCounts: { up: 26, down: 25, hold: 21 },
            modelBrierScore: 0.211, rollingPriorBrierScore: 0.229, uniformBrierScore: 0.234,
            modelLogLossScore: 0.91, rollingPriorLogLossScore: 0.97, uniformLogLossScore: 1.01,
            holdoutPredictionCount: 65, holdoutClassCounts: { up: 22, down: 22, hold: 21 },
            holdoutModelBrierScore: 0.218, holdoutRollingPriorBrierScore: 0.231, holdoutUniformBrierScore: 0.235,
            holdoutModelLogLossScore: 0.93, holdoutRollingPriorLogLossScore: 0.98, holdoutUniformLogLossScore: 1.02,
            minimumSettledOutcomesPerClass: 20, selectionBiasAuditStatus: "missing_trial_count" },
          { horizonBars: 5, stance: "ABSTAIN", validationStatus: "insufficient_validation",
            holdoutStatus: "insufficient_holdout_validation", decisionEligibilityStatus: "blocked_validation",
            sampleCount: 0, currentClassCounts: { up: 0, down: 0, hold: 0 }, minimumSettledOutcomesPerClass: 20 },
          { horizonBars: 20, stance: "ABSTAIN", validationStatus: "insufficient_training_class_history",
            holdoutStatus: "insufficient_holdout_training_history", decisionEligibilityStatus: "blocked_validation",
            sampleCount: 0, currentClassCounts: { up: 0, down: 0, hold: 0 }, minimumSettledOutcomesPerClass: 20 },
        ],
        limitations: ["Candidate only; final decisions remain disabled."],
      },
      technicalIndicators: {
        status: "available",
        method: "SMA20/SMA50 distance, Wilder RSI14 and MACD(12,26,9)",
        sampleBars: 500,
        movingAverage20DistancePct: 2.1,
        movingAverage50DistancePct: 4.8,
        rsi14: 61.7,
        rsi14State: "neutral_zone",
        macdHistogramPctOfClose: 0.12,
        macdState: "positive_momentum",
        trendState: "uptrend",
        rawPricesReturned: false,
      },
      disclaimer: "Experimental historical distribution only; raw prices are not returned.",
    },
    message: "No live market data is configured.",
    rawCandlesReturned: false,
    realTimeQuote: false,
  },
  fiveYearHistory: { status: "not_connected", message: "No five-year history is connected." },
  fundamentals: {
    status: "available",
    message: "Annual issuer facts are available from SEC EDGAR.",
    data: {
      company: {
        cik: "0000320193",
        secName: "Apple Inc.",
        matchedName: "Apple Inc.",
        exchange: "Nasdaq",
        ticker: "AAPL",
      },
      currency: "USD",
      retrievedAt: "2026-11-27T12:00:00.000Z",
      latestFiledAt: "2025-10-31",
      periodCount: 1,
      annualPeriods: [{
        fiscalYear: 2025,
        fiscalPeriod: "FY",
        periodStart: "2024-09-29",
        periodEnd: "2025-09-27",
        revenue: 400_000_000_000,
        netIncome: 100_000_000_000,
        operatingCashFlow: 110_000_000_000,
        totalAssets: 350_000_000_000,
        netMarginPct: 25,
        revenueGrowthPct: 4,
        sources: {
          revenue: filing,
          netIncome: { ...filing, tag: "NetIncomeLoss" },
          operatingCashFlow: { ...filing, tag: "NetCashProvidedByUsedInOperatingActivities" },
          totalAssets: { ...filing, tag: "Assets", periodStart: null },
        },
      }],
      source: {
        name: "SEC EDGAR CompanyFacts",
        url: "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json",
        filingsUrl: "https://www.sec.gov/edgar/browse/?CIK=320193",
        tickerExchangeUrl: "https://www.sec.gov/files/company_tickers_exchange.json",
        citationLabel: "SEC company facts and filings",
        rightsNote: "Values are transcribed from public SEC XBRL facts. Check the linked filing for accounting definitions and amendments.",
      },
      warnings: ["Synthetic data used for browser verification only."],
    },
  },
  scenarios: {
    status: "experimental_available",
    message: "Experimental historical distribution only; not prospectively validated.",
    horizons: [
      { horizonBars: 5, generated: true, nonOverlappingSamples: true, sampleCount: 96, probabilityUpPct: 47.9, probabilityDownPct: 32.3, probabilityFlatPct: 19.8, medianReturnPct: 0.31, percentile5ReturnPct: -4.1, percentile95ReturnPct: 5.4 },
      { horizonBars: 20, generated: true, nonOverlappingSamples: true, sampleCount: 24, probabilityUpPct: 50.0, probabilityDownPct: 29.2, probabilityFlatPct: 20.8, medianReturnPct: 1.1, percentile5ReturnPct: -8.2, percentile95ReturnPct: 10.7 },
    ],
  },
  investmentPlan: { status: "not_generated", message: "An investment plan is not generated by this fixture." },
  forecast: {
    status: "experimental_available",
    generated: true,
    validationStatus: "not_validated",
    reason: "Historical forward-return distributions are available. They have not passed prospective model validation.",
    horizons: [
      { horizonBars: 5, generated: true, nonOverlappingSamples: true, sampleCount: 96, probabilityUpPct: 47.9, probabilityDownPct: 32.3, probabilityFlatPct: 19.8, medianReturnPct: 0.31, percentile5ReturnPct: -4.1, percentile95ReturnPct: 5.4 },
      { horizonBars: 20, generated: true, nonOverlappingSamples: true, sampleCount: 24, probabilityUpPct: 50.0, probabilityDownPct: 29.2, probabilityFlatPct: 20.8, medianReturnPct: 1.1, percentile5ReturnPct: -8.2, percentile95ReturnPct: 10.7 },
    ],
  },
  nextStep: "Review the issuer filings.",
  limitations: ["No live market prices or recommendation are produced."],
};



const indiaReport = {
  ...report,
  query: "TCS",
  resolution: {
    ...report.resolution,
    instrument: {
      ...report.resolution.instrument,
      symbol: "TCS",
      name: "Tata Consultancy Services",
      market: "India",
      exchange: "NSE",
      exchangeId: "nse-equity",
      currency: "INR",
    },
  },
  research: { ...report.research, results: [], error: null },
  marketData: { ...report.marketData, status: "user_import_required", summary: null },
  fundamentals: {
    status: "issuer_filings_reference_only",
    message: "Automated fundamentals are not connected for this issuer. Use the official exchange documents below.",
    data: null,
  },
  officialFilings: {
    schemaVersion: 1,
    status: "official_portal_guide_only",
    exchangeId: "nse-equity",
    exchange: "National Stock Exchange of India",
    symbol: "TCS",
    companyName: "Tata Consultancy Services",
    preparedAt: "2026-11-27T12:00:00.000Z",
    links: [
      { label: "NSE annual reports", url: "https://www.nseindia.in/companies-listing/corporate-filings-annual-reports", purpose: "Annual reports submitted by listed companies." },
      { label: "NSE financial results and XBRL", url: "https://www.nseindia.in/companies-listing/corporate-integrated-filing", purpose: "Financial results with CSV and XBRL attachment options." },
      { label: "SEBI corporate-filings directory", url: "https://www.sebi.gov.in/curation/corporate_filings.html", purpose: "Official exchange-filing navigation." },
    ],
    instructions: "Search the resolved symbol or company name on the NSE page. Select the correct period and verify whether the filing is original or revised and whether it is standalone or consolidated.",
    evidenceNote: "NSE states that annual reports shown on its portal are based on company submissions. DarkFinMo links to the source portal but does not download, parse or independently validate those filings.",
    dataImported: false,
    numericFactsAvailable: false,
  },
};

try {
  await context.route("**/api/v1/intelligence/search/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        feature: "stock_intelligence_search_v1",
        apiKeyRequired: false,
        webResearch: { apiKeyRequired: false, metasearchNodesConfigured: 1 },
        historicalSummary: { provider: "GetMarketHistory", enabled: true, status: "enabled_historical_daily_summary" },
        companyFundamentals: {
          provider: "SEC EDGAR CompanyFacts",
          enabled: false,
          apiKeyRequired: false,
          coveredExchanges: ["Nasdaq", "NYSE"],
          userAgentContactConfigured: false,
        },
      }),
    });
  });
  await context.route("**/api/v1/research/page", async (route) => {
    const requestBody = route.request().postDataJSON();
    const url = requestBody?.url;
    const title = url === "https://investor.apple.com/news/" ? "Apple reports quarterly results" : "Apple investor relations";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        title,
        publishedAt: url === "https://investor.apple.com/news/" ? "2026-10-28" : null,
        retrievedAt: "2026-11-27T12:00:02.000Z",
        text: "Synthetic publisher page text. The page content is unverified and shown for source review.",
      }),
    });
  });
  await context.route("**/api/v1/intelligence/search", async (route) => {
    const request = route.request();
    const requestBody = request.method() === "POST" ? request.postDataJSON() : null;
    const query = typeof requestBody?.query === "string"
      ? requestBody.query
      : new URL(request.url()).searchParams.get("q");
    const payload = query === "TCS" ? indiaReport : report;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });

  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(baseURL, { waitUntil: "networkidle" });
  const overviewText = (await page.locator("#page-overview").textContent()) ?? "";
  assert.match(overviewText, /Research before you decide/);
  assert.match(overviewText, /Stock Intelligence/);
  assert.match(overviewText, /Forecast Intelligence/);
  assert.doesNotMatch(overviewText, /Finance preview|Paper balance|Portfolio trajectory|Demo only/);
  assert.equal(await page.locator("#page-paper").count(), 0, "the legacy simulated paper-trading screen should be removed");
  const retiredAnalysisText = (await page.locator("#page-analysis").textContent()) ?? "";
  assert.match(retiredAnalysisText, /One-Click Analysis has moved/);
  const retiredAnalysisCard = (await page.locator("#page-analysis > .card").textContent()) ?? "";
  assert.doesNotMatch(retiredAnalysisCard, /Paper Trading Arena|Simulated order ticket|Run a local demo report/);
  await page.getByRole("button", { name: "More tools", exact: true }).click();
  await page.locator('button[data-page="markets"]').click();
  await page.getByRole("heading", { name: "Stock & Financial Intelligence" }).waitFor();
  const stockPicker = page.locator(".sp-shell");
  await stockPicker.waitFor();
  const stockResultsHeading = stockPicker.locator(".sp-results-heading");
  await stockResultsHeading.filter({ hasText: /9 built-in reference/ }).waitFor({ timeout: 10000 });
  assert.match(await stockResultsHeading.innerText(), /9 built-in reference/);
  await stockPicker.getByRole("button", { name: "India", exact: true }).click();
  assert.ok(await stockPicker.getByRole("button", { name: "Use TCS" }).count() >= 1, "India filter should include TCS from the curated instrument endpoint");
  assert.equal(await stockPicker.getByRole("button", { name: "Use AAPL" }).count(), 0, "India filter should exclude US instruments");
  await stockPicker.getByRole("button", { name: "United States", exact: true }).click();
  assert.ok(await stockPicker.getByRole("button", { name: "Use AAPL" }).count() >= 1, "US filter should include Nasdaq stocks");
  assert.ok(await stockPicker.getByRole("button", { name: "Use SPY" }).count() >= 1, "US filter should include NYSE Arca funds");
  await stockPicker.getByRole("button", { name: "All", exact: true }).click();

  await page.getByLabel("Instrument reference file").setInputFiles({
    name: "nse-reference-fixture.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([
      "SYMBOL,NAME OF COMPANY,SERIES,ISIN NUMBER,MARKET LOT,TICK SIZE",
      "HDFCBANK,HDFC Bank Limited,EQ,INE040A01034,1,0.05",
     ].join("\n"), "utf8"),
  });
  await stockPicker.getByRole("button", { name: "Use HDFCBANK" }).waitFor({ timeout: 10000 });
  assert.match(await stockPicker.getByRole("button", { name: "Use HDFCBANK" }).locator("xpath=../..").innerText(), /Local import/);
  await stockPicker.getByRole("button", { name: "Use HDFCBANK" }).click();
  assert.equal(await page.locator("#si-query").inputValue(), "HDFCBANK", "selecting a local import should fill the research search");
  await page.locator("#si-query").fill("AAPL");
  await page.getByRole("button", { name: "Run intelligence search" }).click();

  await page.getByRole("heading", { name: "SEC annual fundamentals" }).waitFor();
  const modelPanel = page.locator(".si-model-research");
  await modelPanel.getByText("ABSTAIN · research only").waitFor();
  assert.match(await modelPanel.innerText(), /1-session horizon/);
  assert.match(await modelPanel.innerText(), /UP 42\.2%/);
  assert.match(await modelPanel.innerText(), /blocked incomplete trial inventory/i);
  assert.match(await modelPanel.innerText(), /trial inventory has not been audited/i);
  const trendChart = page.locator(".si-trend-chart");
  await trendChart.waitFor();
  assert.match(await trendChart.innerText(), /Weekly price trend/);
  assert.match(await trendChart.innerText(), /first week = 100/);
  assert.equal(await trendChart.locator("svg polyline").count(), 1, "weekly derived price chart should render one SVG trend line");

  const technicalView = page.locator(".si-technical-view");
  await technicalView.waitFor();
  assert.match(await technicalView.innerText(), /uptrend/i);
  assert.match(await technicalView.innerText(), /RSI14/);
  const evidencePanel = page.locator(".si-research-sources");
  const retrievedPublisherExcerpts = evidencePanel.getByText(/Synthetic publisher page text/);
  assert.equal(await retrievedPublisherExcerpts.count(), 2, "both source pages should show their retrieved excerpts");
  await Promise.all([
    retrievedPublisherExcerpts.nth(0).waitFor(),
    retrievedPublisherExcerpts.nth(1).waitFor(),
  ]);
  assert.match(await evidencePanel.innerText(), /Page text retrieved · unverified/);
  assert.match(await evidencePanel.innerText(), /Page retrieved:/);
  const scenarioPanel = page.locator(".si-scenarios");
  await scenarioPanel.getByText("Experimental · unvalidated").waitFor();
  assert.match(await scenarioPanel.innerText(), /5-session horizon/);
  assert.match(await scenarioPanel.innerText(), /20-session horizon/);
  assert.match(await scenarioPanel.innerText(), /UP 47\.9%/);
  assert.match(await scenarioPanel.innerText(), /DOWN 32\.3%/);
  assert.match(await scenarioPanel.innerText(), /not a buy\/sell signal|system remains in abstain mode/i);
  assert.equal(await scenarioPanel.locator(".si-probability-track").count(), 2);

  const fundamentalsTable = page.locator(".si-fundamentals-table");
  await fundamentalsTable.waitFor();
  const rowText = await fundamentalsTable.locator("tbody tr").first().innerText();
  assert.match(rowText, /2025/);
  assert.match(rowText, /25\.0%/);
  assert.match(rowText, /4\.0%/);
  assert.equal(await fundamentalsTable.locator("tbody tr").count(), 1);

  const companyFactsLink = page.getByRole("link", { name: "SEC CompanyFacts" });
  assert.equal(await companyFactsLink.getAttribute("href"), report.fundamentals.data.source.url);
  const issuerFilingsLink = page.getByRole("link", { name: "SEC issuer filings" });
  assert.equal(await issuerFilingsLink.getAttribute("href"), report.fundamentals.data.source.filingsUrl);
  const revenueFilingLink = fundamentalsTable.getByRole("link", { name: /10-K · filed 2025-10-31/ }).first();
  assert.match(await revenueFilingLink.getAttribute("href"), /0000320193-25-000079-index\.html$/);

  await page.setViewportSize({ width: 390, height: 844 });
  const tableViewport = page.locator(".si-fundamentals-table-wrap");
  const scrollState = await tableViewport.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    canScroll: element.scrollWidth > element.clientWidth,
  }));
  assert.equal(scrollState.canScroll, true, "the fundamentals table should scroll inside its own container on mobile");
  const bodyOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(bodyOverflow, false, "the page should not gain horizontal overflow from the fundamentals table");

  await page.locator("#si-query").fill("TCS");
  await page.getByRole("button", { name: "Run intelligence search" }).click();
  await page.getByRole("heading", { name: "National Stock Exchange of India filings for TCS" }).waitFor();
  const nseAnnualReports = page.getByRole("link", { name: "NSE annual reports" });
  assert.equal(await nseAnnualReports.getAttribute("href"), "https://www.nseindia.in/companies-listing/corporate-filings-annual-reports");
  const nseXbrl = page.getByRole("link", { name: "NSE financial results and XBRL" });
  assert.equal(await nseXbrl.getAttribute("href"), "https://www.nseindia.in/companies-listing/corporate-integrated-filing");
  assert.equal(await page.locator(".si-fundamentals-table").count(), 0, "document links must not appear as imported numeric fundamentals");
  const officialLinks = page.locator(".si-official-filings-links");
  assert.equal(await officialLinks.locator("a").count(), 3);
  const directSearchLinks = page.locator(".si-search-fallback-links a");
  assert.ok(await directSearchLinks.count() >= 4, "at least four direct search alternatives should remain available when metasearch returns no results");
  const googleSearch = page.getByRole("link", { name: "Google", exact: true });
  assert.match(await googleSearch.getAttribute("href"), /google\.com\/search\?q=TCS/);
  const braveSearch = page.getByRole("link", { name: "Brave Search", exact: true });
  assert.match(await braveSearch.getAttribute("href"), /search\.brave\.com\/search\?q=TCS/);

  const importer = page.locator(".ifi-shell");
  await importer.waitFor();
  assert.match(await importer.innerText(), /Import issuer filing facts/);
  assert.match(await importer.innerText(), /browser-local review/);
  await importer.locator('input[type="file"]').setInputFiles({
    name: "tcs-mini-instance.xml",
    mimeType: "application/xml",
    buffer: Buffer.from(`<?xml version="1.0"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance" xmlns:in-ci="https://example.test/taxonomy" xmlns:iso4217="http://www.xbrl.org/2003/iso4217">
  <xbrli:context id="duration"><xbrli:entity><xbrli:identifier scheme="https://example.test/CIN">L12345MH2000PLC123456</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-07-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="instant"><xbrli:entity><xbrli:identifier scheme="https://example.test/CIN">L12345MH2000PLC123456</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:instant>2026-09-30</xbrli:instant></xbrli:period></xbrli:context>
  <xbrli:unit id="INR"><xbrli:measure>iso4217:INR</xbrli:measure></xbrli:unit>
  <in-ci:RevenueFromOperations contextRef="duration" unitRef="INR" decimals="-3">1234567</in-ci:RevenueFromOperations>
  <in-ci:Assets contextRef="instant" unitRef="INR" decimals="-3">9876543</in-ci:Assets>
</xbrli:xbrl>`)
  });
  await importer.getByLabel("Filing source URL (exchange or issuer document)").fill("https://www.nseindia.com/companies-listing/corporate-integrated-filing");
  await importer.getByLabel("Filing date").fill("2026-11-14");
  await importer.getByLabel("Reporting period end").fill("2026-09-30");
  await importer.getByLabel("Declared currency").fill("INR");
  await importer.locator('.ifi-grid label:has-text("Audit status") select').selectOption("unaudited");
  await importer.getByLabel("Statement basis").selectOption("consolidated");
  await importer.getByRole("checkbox").check();
  await importer.getByRole("button", { name: "Validate filing locally" }).click();
  await importer.getByText(/2 numeric fact\(s\) parsed locally/).waitFor();
  assert.equal(await importer.locator(".ifi-facts-table tbody tr").count(), 2);
  assert.match(await importer.locator(".ifi-facts-table").innerText(), /RevenueFromOperations/);
  assert.match(await importer.innerText(), /raw tag not mapped/);
  assert.equal(await importer.getByRole("button", { name: "Export reviewed JSON" }).count(), 1);
  await importer.getByLabel("Declared currency").fill("USD");
  assert.equal(await importer.getByRole("checkbox").isChecked(), false, "editing filing metadata must clear the user review confirmation");
  assert.equal(await importer.getByRole("button", { name: "Export reviewed JSON" }).count(), 0, "an edited filing must not retain a stale export");
  await importer.getByLabel("Declared currency").fill("INR");
  await importer.getByRole("checkbox").check();
  await importer.getByRole("button", { name: "Validate filing locally" }).click();
  await importer.getByText(/2 numeric fact\(s\) parsed locally/).waitFor();
  const exportWait = page.waitForEvent("download");
  await importer.getByRole("button", { name: "Export reviewed JSON" }).click();
  const exportFile = await exportWait;
  assert.equal(exportFile.suggestedFilename(), "darkfinmo-tcs-issuer-filing-facts.json");

  const finalBodyOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(finalBodyOverflow, false, "the official filing guide should remain within the mobile viewport");
  assert.deepEqual(pageErrors, [], "the Stock Intelligence page should not throw browser errors");

  console.log("PASS: Stock Intelligence SEC fundamentals, official NSE filing fallback, local XBRL import/export and mobile layout.");
} finally {
  await context.close();
  await browser.close();
}
