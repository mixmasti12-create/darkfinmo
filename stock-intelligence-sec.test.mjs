import assert from "node:assert/strict";
import test from "node:test";
import { createStockIntelligenceService } from "./stock-intelligence.mjs";

test("stock intelligence attaches SEC fundamentals to an unambiguous US equity result", async () => {
  let receivedInstrument = null;
  const fundamentals = {
    async getCompanyFundamentals(instrument) {
      receivedInstrument = instrument;
      return {
        status: "available",
        message: "Annual issuer fundamentals are available from SEC EDGAR.",
        data: {
          company: { cik: "0000320193", secName: "Apple Inc.", matchedName: "Apple Inc.", exchange: "Nasdaq", ticker: "AAPL" },
          currency: "USD",
          retrievedAt: "2026-11-27T00:00:00.000Z",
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
      };
    },
    status() {
      return { provider: "test SEC EDGAR", enabled: true, apiKeyRequired: false };
    },
  };

  const service = createStockIntelligenceService({ fundamentals });
  const report = await service.search({ query: "AAPL", exchange: "NASDAQ" });

  assert.ok(receivedInstrument, "the selected instrument should be passed to the fundamentals provider");
  assert.equal(receivedInstrument.symbol, "AAPL");
  assert.equal(receivedInstrument.exchangeId, "nasdaq-equity");
  assert.equal(receivedInstrument.assetClass, "equity");
  assert.equal(report.fundamentals.status, "available");
  assert.equal(report.fundamentals.data.company.cik, "0000320193");
  assert.equal(report.fundamentals.data.annualPeriods[0].revenue, 400_000_000_000);
  assert.equal(report.scenarios.status, "not_generated");
  assert.equal(report.investmentPlan.status, "not_generated");
});

test("ambiguous stock searches do not fetch issuer fundamentals", async () => {
  let calls = 0;
  const fundamentals = {
    async getCompanyFundamentals() {
      calls += 1;
      return { status: "available", message: "unexpected", data: null };
    },
  };
  const service = createStockIntelligenceService({ fundamentals });
  const report = await service.search({ query: "ABC" });

  assert.equal(calls, 0);
  assert.notEqual(report.fundamentals.status, "available");
});
