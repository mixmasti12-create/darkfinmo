import test from "node:test";
import assert from "node:assert/strict";
import {
  createStockIntelligenceService,
  normalizeIntelligenceQuery,
} from "./stock-intelligence.mjs";

function instrument(symbol, name, exchangeId = "nasdaq-equity") {
  return {
    instrumentId: "test-" + symbol.toLowerCase() + "-" + exchangeId + "-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    symbol,
    name,
    market: exchangeId.startsWith("nse") ? "India" : "United States",
    exchange: exchangeId === "nse-equity" ? "NSE" : "NASDAQ",
    exchangeId,
    currency: exchangeId === "nse-equity" ? "INR" : "USD",
    assetClass: "equity",
    metadataStatus: "unverified_reference",
    source: { name: "Test catalogue", url: "https://example.test/catalogue", checkedOn: "2026-11-25" },
  };
}

const summary = {
  provider: "GetMarketHistory",
  symbol: "AAPL",
  status: "available",
  dataMode: "historical_daily_derived_summary",
  interval: "1d",
  currency: "USD",
  retrievedAt: "2026-11-27T09:00:00Z",
  checkedAt: "2026-11-27T09:00:00Z",
  sample: { barsAnalyzed: 100, freshnessStatus: "delayed", latestBarAgeHours: 48 },
  chart: {
    type: "indexed_weekly_close",
    interval: "1w",
    basis: "first_week_close_100",
    indexBase: 100,
    rawPricesReturned: false,
    points: [
      { date: "2026-10-26", indexedClose: 100 },
      { date: "2026-11-02", indexedClose: 103.5 },
      { date: "2026-11-09", indexedClose: 101.2 }
    ]
  },
  metrics: { windowReturnPct: 12, dailyReturnStdDevPct: 1.2, maxDrawdownPct: -8, windowRangePct: 22 },
  rawBarsReturnedToClient: false,
  rawSeriesIncluded: false,
  forecastGenerated: false,
  decision: "abstain",
};

function createDeps({ rows, searchResult, sourceInfo, historyError, historyForecast, historyModelResearch } = {}) {
  const calls = { lookup: [], search: [], history: [] };
  const service = createStockIntelligenceService({
    instrumentLookup: (options) => {
      calls.lookup.push(options);
      return rows ?? [];
    },
    webSearch: {
      status: () => ({ apiKeyRequired: false }),
      search: async (query, settings) => {
        calls.search.push({ query, settings });
        if (searchResult instanceof Error) throw searchResult;
        return searchResult ?? {
          provider: "SearXNG public metasearch",
          searchNode: "searx.test",
          retrievedAt: "2026-11-27T09:01:00Z",
          results: [{ title: "Official company filing", url: "https://example.test/filing", snippet: "Source excerpt", publicationDateStatus: "not_provided" }],
        };
      },
    },
    marketHistory: {
      getSources: () => sourceInfo ?? { enabled: true, provider: "GetMarketHistory" },
      getSummary: async (symbol) => {
        calls.history.push(symbol);
        if (historyError) throw historyError;
        return {
          ...summary,
          ...(historyForecast ? { forecast: historyForecast, forecastGenerated: true } : {}),
          ...(historyModelResearch ? { modelResearch: historyModelResearch } : {}),
        };
      },
    },
    now: () => Date.parse("2026-11-27T09:02:00Z"),
  });
  return { service, calls };
}

test("normalizes query input but rejects control characters-only, short and oversized searches", () => {
  assert.equal(normalizeIntelligenceQuery("  TCS  "), "TCS");
  assert.equal(normalizeIntelligenceQuery("Repo rate in India"), "Repo rate in India");
  assert.throws(() => normalizeIntelligenceQuery("x"), /at least two characters/);
  assert.throws(() => normalizeIntelligenceQuery("  \n \t  "), /at least two characters/);
  assert.throws(() => normalizeIntelligenceQuery("A".repeat(221)), /220 characters/);
  assert.throws(() => normalizeIntelligenceQuery(null), /Enter a stock/);
});

test("resolves exact stock symbol and attaches permitted derived daily summary without calling it a forecast", async () => {
  const { service, calls } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  const result = await service.research("AAPL");
  assert.equal(result.resolution.status, "matched_reference_catalog");
  assert.equal(result.resolution.instrument.symbol, "AAPL");
  assert.equal(result.marketData.status, "available");
  assert.match(result.nextStep, /actual latest-bar timestamp/);
  assert.match(result.nextStep, /full raw-history chart/);
  assert.equal(result.marketData.summary.metrics.windowReturnPct, 12);
  assert.equal(result.marketData.summary.chart.type, "indexed_weekly_close");
  assert.equal(result.marketData.summary.chart.points.length, 3);
  assert.equal(result.marketData.summary.chart.rawPricesReturned, false);
  assert.equal("close" in result.marketData.summary.chart.points[0], false);
  assert.equal(result.marketData.rawCandlesReturned, false);
  assert.equal(result.forecast.status, "abstain");
  assert.equal(result.forecast.generated, false);
  assert.equal(result.scenarios.status, "not_generated");
  assert.equal(calls.history.length, 1);
  assert.equal(calls.search.length, 1);
  assert.match(calls.search[0].query, /AAPL/);
});

test("passes experimental unvalidated historical distributions into scenarios and forecast fields", async () => {
  const historyForecast = {
    status: "experimental_available",
    generated: true,
    validationStatus: "not_validated",
    reason: "Historical distribution only; not prospectively validated.",
    horizons: [
      { horizonBars: 5, generated: true, nonOverlappingSamples: true, sampleCount: 40,
        probabilityUpPct: 45, probabilityDownPct: 35, probabilityFlatPct: 20,
        medianReturnPct: 0.4, percentile5ReturnPct: -4.2, percentile95ReturnPct: 5.8 },
      { horizonBars: 20, generated: true, nonOverlappingSamples: true, sampleCount: 24,
        probabilityUpPct: 50, probabilityDownPct: 30, probabilityFlatPct: 20,
        medianReturnPct: 1.2, percentile5ReturnPct: -8.1, percentile95ReturnPct: 10.4 },
    ],
  };
  const { service } = createDeps({
    rows: [instrument("AAPL", "Apple Inc.")],
    historyForecast,
  });
  const result = await service.research("AAPL");
  assert.equal(result.forecast.generated, true);
  assert.equal(result.forecast.status, "experimental_available");
  assert.equal(result.forecast.validationStatus, "not_validated");
  assert.equal(result.scenarios.status, "experimental_available");
  assert.equal(result.scenarios.horizons.length, 2);
  assert.equal(result.forecast.horizons[0].nonOverlappingSamples, true);
  assert.equal(result.investmentPlan.status, "not_generated");
  assert.match(service.status().multiHorizonModelResearch, /directional_decisions_gated/);
});

test("passes through multi-horizon model research without promoting its ABSTAIN outputs", async () => {
  const modelResearch = {
    modelVersion: "regime-analogue-research-v4",
    status: "blocked_incomplete_trial_inventory",
    directionalDecisionEnabled: false,
    selectionBiasAuditStatus: "missing_trial_count",
    horizons: [
      { horizonBars: 1, stance: "ABSTAIN", validationStatus: "candidate_beats_benchmarks",
        holdoutStatus: "candidate_beats_benchmarks", decisionEligibilityStatus: "blocked_incomplete_trial_inventory",
        probabilityUpPct: 42, probabilityDownPct: 36, probabilityFlatPct: 22, sampleCount: 90 },
    ],
  };
  const { service } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")], historyModelResearch: modelResearch });
  const result = await service.research("AAPL");
  assert.equal(result.marketData.summary.modelResearch.status, "blocked_incomplete_trial_inventory");
  assert.equal(result.marketData.summary.modelResearch.directionalDecisionEnabled, false);
  assert.equal(result.marketData.summary.modelResearch.horizons[0].stance, "ABSTAIN");
  assert.equal(result.forecast.generated, false);
  assert.equal(result.investmentPlan.status, "not_generated");
});

test("company name exact match resolves to the instrument and retains original company name", async () => {
  const { service } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  const result = await service.research("Apple Inc.");
  assert.equal(result.resolution.instrument.symbol, "AAPL");
  assert.equal(result.resolution.instrument.name, "Apple Inc.");
});

test("ambiguous exact matches are returned as candidates and do not trigger instrument data fetch", async () => {
  const { service, calls } = createDeps({
    rows: [
      instrument("ABC", "ABC Limited", "nse-equity"),
      instrument("ABC", "ABC Inc.", "nasdaq-equity"),
    ],
  });
  const result = await service.research("ABC");
  assert.equal(result.resolution.status, "ambiguous");
  assert.equal(result.resolution.instrument, null);
  assert.equal(result.resolution.candidates.length, 2);
  assert.equal(result.marketData.status, "not_requested");
  assert.equal(calls.history.length, 0);
});

test("suggestions-only fuzzy matches do not choose a symbol or request market data", async () => {
  const { service, calls } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  const result = await service.research("appl");
  assert.equal(result.resolution.status, "suggestions_only");
  assert.equal(result.resolution.instrument, null);
  assert.equal(result.marketData.status, "not_requested");
  assert.equal(calls.history.length, 0);
});

test("financial topic search does not require a stock ticker and uses web source discovery", async () => {
  const { service, calls } = createDeps({ rows: [] });
  const result = await service.research("RBI repo rate");
  assert.equal(result.queryType, "financial_or_market_topic");
  assert.equal(result.research.status, "evidence_found");
  assert.equal(result.forecast.status, "abstain");
  assert.equal(result.fundamentals.status, "not_requested");
  assert.equal(calls.history.length, 0);
  assert.equal(calls.search.length, 1);
  assert.equal(calls.search[0].query, "RBI repo rate");
});

test("preserves public-search relevance warnings and withheld-result counts in financial research", async () => {
  const { service, calls } = createDeps({
    rows: [],
    searchResult: {
      provider: "Free public HTML search",
      searchNode: "Public search adapters",
      retrievedAt: "2026-12-22T06:40:00.000Z",
      results: [],
      withheldLowRelevanceCount: 3,
      warning: "No public result met the relevance threshold; all 3 low-relevance results were withheld. No search lead was passed to Entity Core.",
    },
  });

  const result = await service.research("RBI repo rate");
  assert.equal(calls.search.length, 1);
  assert.equal(result.research.status, "no_results");
  assert.deepEqual(result.research.results, []);
  assert.equal(result.research.withheldLowRelevanceCount, 3);
  assert.match(result.research.warning, /unverified source-discovery material/i);
  assert.match(result.research.warning, /no public result met the relevance threshold/i);
  assert.match(result.research.warning, /no search lead was passed to Entity Core/i);
});

test("five year data is reported as not connected when the adapter only provides a small derived summary", async () => {
  const { service } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  const result = await service.research("AAPL");
  assert.equal(result.fiveYearHistory.status, "not_connected");
  assert.match(result.fiveYearHistory.message, /five-year raw OHLCV/i);
});

test("disabled market history is shown as unavailable but web research still works", async () => {
  const { service, calls } = createDeps({
    rows: [instrument("AAPL", "Apple Inc.")],
    sourceInfo: { enabled: false, provider: "GetMarketHistory" },
  });
  const result = await service.research("AAPL");
  assert.equal(result.marketData.status, "disabled_or_unavailable");
  assert.equal(result.research.status, "evidence_found");
  assert.equal(calls.history.length, 0);
});

test("unsupported market and history failures remain explicit and do not create a fake price or forecast", async () => {
  const { service } = createDeps({
    rows: [instrument("TCS", "Tata Consultancy Services", "nse-equity")],
  });
  const result = await service.research("TCS");
  assert.equal(result.marketData.status, "user_import_required");
  assert.match(result.nextStep, /NSE CM UDiFF or BSE Equity UDiFF/);
  assert.match(result.nextStep, /file stays in this browser/);
  assert.equal(result.marketData.summary, null);
  assert.equal(result.forecast.generated, false);
});

test("source errors are returned alongside any instrument match instead of suppressing the whole report", async () => {
  const { service } = createDeps({
    rows: [instrument("AAPL", "Apple Inc.")],
    searchResult: Object.assign(new Error("Free public search is down"), { code: "search_unavailable" }),
  });
  const result = await service.research("AAPL");
  assert.equal(result.resolution.instrument.symbol, "AAPL");
  assert.equal(result.research.status, "search_unavailable");
  assert.equal(result.research.error.code, "search_unavailable");
  assert.equal(result.marketData.status, "available");
});

test("time filter is validated before any upstream work", async () => {
  const { service, calls } = createDeps({ rows: [] });
  await assert.rejects(service.research("RBI repo rate", { timeRange: "week" }), /Time range/);
  assert.equal(calls.search.length, 0);
});


test("resolves a ticker embedded in a natural-language investment question", async () => {
  const { service, calls } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  const result = await service.research("Should I buy AAPL now?");
  assert.equal(result.resolution.status, "matched_reference_catalog");
  assert.equal(result.resolution.instrument.symbol, "AAPL");
  assert.equal(result.query, "Should I buy AAPL now?");
  assert.equal(calls.history.length, 1);
  assert.equal(calls.search[0].query, "Should I buy AAPL now?");
});

test("resolves a company name embedded in a longer stock research question", async () => {
  const { service, calls } = createDeps({ rows: [instrument("TCS", "Tata Consultancy Services", "nse-equity")] });
  const result = await service.research("what do you think about tata consultancy services stock?");
  assert.equal(result.resolution.instrument.symbol, "TCS");
  assert.equal(result.marketData.status, "user_import_required");
  assert.equal(calls.history.length, 0);
});


test("exchange selection disambiguates duplicate symbols without changing the search query", async () => {
  const { service, calls } = createDeps({
    rows: [
      instrument("ABC", "ABC Limited", "nse-equity"),
      instrument("ABC", "ABC Inc.", "nasdaq-equity"),
    ],
  });
  const result = await service.research("ABC", { exchange: "nse-equity" });
  assert.equal(result.query, "ABC");
  assert.equal(result.requestedExchange, "nse-equity");
  assert.equal(result.resolution.status, "matched_reference_catalog");
  assert.equal(result.resolution.instrument.exchangeId, "nse-equity");
  assert.equal(result.marketData.status, "user_import_required");
  assert.equal(calls.history.length, 0);
});

test("invalid exchange selectors are rejected before market or web research", async () => {
  const { service, calls } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  await assert.rejects(service.research("AAPL", { exchange: "https://example.com" }), /supported exchange identifier/);
  assert.equal(calls.search.length, 0);
  assert.equal(calls.history.length, 0);
});


test("resolves a lower-case standalone ticker but does not resolve a partial company-name prefix", async () => {
  const { service, calls } = createDeps({ rows: [instrument("AAPL", "Apple Inc.")] });
  const tickerResult = await service.research("aapl");
  assert.equal(tickerResult.resolution.status, "matched_reference_catalog");
  assert.equal(tickerResult.resolution.instrument.symbol, "AAPL");
  assert.equal(calls.history.length, 1);

  const partialResult = await service.research("appl");
  assert.equal(partialResult.resolution.status, "suggestions_only");
  assert.equal(partialResult.resolution.instrument, null);
  assert.equal(calls.history.length, 1);
});

test("NSE and BSE equity research exposes official filing portals without inventing imported fundamentals", async () => {
  const nse = createDeps({ rows: [instrument("TCS", "Tata Consultancy Services", "nse-equity")] });
  const nseReport = await nse.service.research("TCS");
  assert.equal(nseReport.resolution.status, "matched_reference_catalog");
  assert.equal(nseReport.officialFilings.exchangeId, "nse-equity");
  assert.ok(nseReport.officialFilings.links.some((link) => link.url === "https://www.nseindia.in/companies-listing/corporate-filings-annual-reports"));
  assert.equal(nseReport.officialFilings.dataImported, false);
  assert.equal(nseReport.officialFilings.numericFactsAvailable, false);
  assert.equal(nseReport.fundamentals.data, null);

  const bseInstrument = { ...instrument("500209", "Infosys Limited", "bse-equity"), exchange: "BSE" };
  const bse = createDeps({ rows: [bseInstrument] });
  const bseReport = await bse.service.research("500209");
  assert.equal(bseReport.officialFilings.exchangeId, "bse-equity");
  assert.ok(bseReport.officialFilings.links.some((link) => link.url === "https://www.bseindia.com/corporates/Comp_Resultsnew.aspx"));
  assert.equal(bseReport.officialFilings.dataImported, false);
});
