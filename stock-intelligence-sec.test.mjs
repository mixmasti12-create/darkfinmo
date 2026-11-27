import assert from "node:assert/strict";
import test from "node:test";
import { createStockIntelligenceService } from "./stock-intelligence.mjs";

function instrument(symbol, name, exchangeId = "nasdaq-equity") {
  return {
    instrumentId: "sec-test-" + symbol + "-" + exchangeId,
    symbol,
    name,
    market: "United States",
    exchange: exchangeId === "nasdaq-equity" ? "NASDAQ" : "NYSE",
    exchangeId,
    currency: "USD",
    assetClass: "equity",
  };
}

function createDeps({ rows, fundamentalsProvider } = {}) {
  const calls = { fundamentals: [], search: [], history: [] };
  const service = createStockIntelligenceService({
    instrumentLookup: () => rows ?? [],
    webSearch: {
      search: async (query) => {
        calls.search.push(query);
        return {
          provider: "Test source discovery",
          searchNode: "test-node",
          retrievedAt: "2026-11-27T10:00:00.000Z",
          results: [],
        };
      },
      status: () => ({ apiKeyRequired: false }),
    },
    marketHistory: {
      getSources: () => ({ enabled: false, provider: "test-market-history" }),
      getSummary: async (symbol) => {
        calls.history.push(symbol);
        return null;
      },
    },
    fundamentals: fundamentalsProvider ? {
      async getCompanyFundamentals(selected) {
        calls.fundamentals.push(selected);
        return fundamentalsProvider(selected);
      },
      status: () => ({ enabled: true, provider: "test-sec-edgar", apiKeyRequired: false }),
    } : null,
    now: () => Date.parse("2026-11-27T10:01:00.000Z"),
  });
  return { service, calls };
}

test("stock intelligence attaches SEC fundamentals only to an unambiguous resolved US equity", async () => {
  const { service, calls } = createDeps({
    rows: [instrument("AAPL", "Apple Inc.")],
    fundamentalsProvider: async () => ({
      status: "available",
      message: "Annual issuer facts are available from SEC EDGAR.",
      data: {
        company: { cik: "0000320193", secName: "Apple Inc.", matchedName: "Apple Inc.", exchange: "Nasdaq", ticker: "AAPL" },
        currency: "USD",
        retrievedAt: "2026-11-27T10:00:00.000Z",
        latestFiledAt: "2026-10-30",
        periodCount: 1,
        annualPeriods: [{
          fiscalYear: 2026,
          fiscalPeriod: "FY",
          periodStart: "2025-09-28",
          periodEnd: "2026-09-26",
          revenue: 400_000_000_000,
          netIncome: 100_000_000_000,
          operatingCashFlow: 110_000_000_000,
          totalAssets: 350_000_000_000,
          netMarginPct: 25,
          revenueGrowthPct: null,
          sources: { revenue: null, netIncome: null, operatingCashFlow: null, totalAssets: null },
        }],
        source: {
          name: "SEC EDGAR CompanyFacts",
          url: "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json",
          filingsUrl: "https://www.sec.gov/edgar/browse/?CIK=320193",
          tickerExchangeUrl: "https://www.sec.gov/files/company_tickers_exchange.json",
          citationLabel: "SEC company facts and filings",
          rightsNote: "Values are transcribed from public SEC XBRL facts.",
        },
        warnings: [],
      },
    }),
  });
  const report = await service.research("AAPL");

  assert.equal(report.resolution.status, "matched_reference_catalog");
  assert.equal(report.fundamentals.status, "available");
  assert.equal(report.fundamentals.data.company.cik, "0000320193");
  assert.equal(report.fundamentals.data.annualPeriods[0].revenue, 400_000_000_000);
  assert.equal(calls.fundamentals.length, 1);
  assert.deepEqual(calls.fundamentals[0], {
    instrumentId: "sec-test-AAPL-nasdaq-equity",
    symbol: "AAPL",
    name: "Apple Inc.",
    market: "United States",
    exchange: "NASDAQ",
    exchangeId: "nasdaq-equity",
    currency: "USD",
    assetClass: "equity",
  });
  assert.equal(report.scenarios.status, "not_generated");
  assert.equal(report.investmentPlan.status, "not_generated");
});

test("ambiguous ticker matches do not call SEC fundamentals", async () => {
  const { service, calls } = createDeps({
    rows: [
      instrument("ABC", "ABC Inc.", "nasdaq-equity"),
      instrument("ABC", "ABC Limited", "nyse-equity"),
    ],
    fundamentalsProvider: async () => ({
      status: "available",
      message: "Should not be called",
      data: null,
    }),
  });
  const report = await service.research("ABC");

  assert.equal(report.resolution.status, "ambiguous");
  assert.equal(calls.fundamentals.length, 0);
  assert.notEqual(report.fundamentals.status, "available");
});

test("fundamentals provider failures are explicit and do not fabricate results", async () => {
  const { service } = createDeps({
    rows: [instrument("AAPL", "Apple Inc.")],
    fundamentalsProvider: async () => { throw new Error("provider is down"); },
  });
  const report = await service.research("AAPL");

  assert.equal(report.fundamentals.status, "provider_unavailable");
  assert.equal(report.fundamentals.data, null);
  assert.equal(report.forecast.generated, false);
});
