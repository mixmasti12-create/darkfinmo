import assert from "node:assert/strict";
import test from "node:test";
import {
  createSecCompanyFactsService,
  SEC_TICKER_EXCHANGE_URL,
} from "./sec-company-facts.mjs";

const annualPeriods = [
  { start: "2020-09-27", end: "2021-09-25", revenue: 365, netIncome: 94, cashFlow: 105, assets: 351, fy: 2021, filed: "2021-10-29" },
  { start: "2021-09-26", end: "2022-09-24", revenue: 394, netIncome: 99, cashFlow: 108, assets: 353, fy: 2022, filed: "2022-10-28" },
  { start: "2022-09-25", end: "2023-09-30", revenue: 383, netIncome: 97, cashFlow: 110, assets: 352, fy: 2023, filed: "2023-11-03" },
  { start: "2023-10-01", end: "2024-09-28", revenue: 383, netIncome: 93, cashFlow: 100, assets: 360, fy: 2024, filed: "2024-11-01" },
  { start: "2024-09-29", end: "2025-09-27", revenue: 400, netIncome: 100, cashFlow: 110, assets: 350, fy: 2025, filed: "2025-10-31" },
];

function makeDurationFact(period, value, { form = "10-K", filed = period.filed, accn = "0000320193-25-000079" } = {}) {
  return {
    start: period.start,
    end: period.end,
    val: value * 1_000_000_000,
    accn,
    fy: period.fy,
    fp: "FY",
    form,
    filed,
  };
}

function makeInstantFact(period, value, { form = "10-K", filed = period.filed } = {}) {
  return {
    end: period.end,
    val: value * 1_000_000_000,
    accn: "0000320193-25-000079",
    fy: period.fy,
    fp: "FY",
    form,
    filed,
  };
}

const tickerReference = {
  fields: ["cik", "name", "ticker", "exchange"],
  data: [[320193, "Apple Inc.", "AAPL", "Nasdaq"]],
};

function makeCompanyFacts() {
  const revenueRows = annualPeriods.map((period) => makeDurationFact(period, period.revenue));
  // An amendment is the latest filed value for FY2024 and must replace the
  // original annual value rather than being double-counted.
  revenueRows.push(makeDurationFact(annualPeriods[3], 384, {
    form: "10-K/A",
    filed: "2025-02-01",
    accn: "0000320193-25-000010",
  }));
  // A quarterly 10-Q is deliberately present but must not be treated as a year.
  revenueRows.push({
    start: "2025-01-01",
    end: "2025-03-31",
    val: 95_000_000_000,
    accn: "0000320193-25-000050",
    fy: 2025,
    fp: "Q2",
    form: "10-Q",
    filed: "2025-05-01",
  });

  return {
    cik: 320193,
    entityName: "Apple Inc.",
    facts: {
      "us-gaap": {
        RevenueFromContractWithCustomerExcludingAssessedTax: {
          units: { USD: revenueRows },
        },
        NetIncomeLoss: {
          units: { USD: annualPeriods.map((period) => makeDurationFact(period, period.netIncome)) },
        },
        NetCashProvidedByUsedInOperatingActivities: {
          units: { USD: annualPeriods.map((period) => makeDurationFact(period, period.cashFlow)) },
        },
        Assets: {
          units: { USD: annualPeriods.map((period) => makeInstantFact(period, period.assets)) },
        },
      },
    },
  };
}

function createFakeFetch({ tickerPayload = tickerReference, factsPayload = makeCompanyFacts(), failure = null } = {}) {
  const calls = [];
  const fetch = async (url, requestOptions) => {
    calls.push({ url, requestOptions });
    if (failure) return { ok: false, status: failure.status };
    if (url === SEC_TICKER_EXCHANGE_URL) {
      return { ok: true, status: 200, json: async () => tickerPayload };
    }
    if (url.includes("/api/xbrl/companyfacts/")) {
      return { ok: true, status: 200, json: async () => factsPayload };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, calls };
}

const appleInstrument = {
  symbol: "AAPL",
  name: "Apple Inc.",
  exchangeId: "nasdaq-equity",
  assetClass: "equity",
};

test("SEC service returns five annual periods from an exact issuer match", async () => {
  const fake = createFakeFetch();
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test",
    fetch: fake.fetch,
    requestIntervalMs: 0,
    now: () => Date.parse("2026-11-27T00:00:00Z"),
  });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "available");
  assert.equal(result.data.company.cik, "0000320193");
  assert.equal(result.data.company.ticker, "AAPL");
  assert.equal(result.data.currency, "USD");
  assert.equal(result.data.periodCount, 5);
  assert.equal(result.data.annualPeriods[0].fiscalYear, 2025);
  assert.equal(result.data.annualPeriods[0].revenue, 400_000_000_000);
  assert.equal(result.data.annualPeriods[0].netIncome, 100_000_000_000);
  assert.equal(result.data.annualPeriods[0].operatingCashFlow, 110_000_000_000);
  assert.equal(result.data.annualPeriods[0].totalAssets, 350_000_000_000);
  assert.equal(result.data.annualPeriods[0].netMarginPct, 25);
  assert.ok(Math.abs(result.data.annualPeriods[0].revenueGrowthPct - (400 / 384 - 1) * 100) < 1e-12);
  assert.equal(result.data.annualPeriods[0].sources.revenue.form, "10-K");
  assert.equal(result.data.annualPeriods[1].revenue, 384_000_000_000);
  assert.equal(result.data.annualPeriods[1].sources.revenue.form, "10-K/A");
  assert.equal(result.data.source.name, "SEC EDGAR CompanyFacts");
  assert.ok(result.data.source.url.includes("CIK0000320193.json"));
  assert.equal(result.data.source.filingsUrl, "https://www.sec.gov/edgar/browse/?CIK=320193");
  assert.equal(fake.calls.length, 2);
  assert.ok(fake.calls.every((call) => /DarkFinMo Test Suite/.test(call.requestOptions.headers["User-Agent"]) && /sec-tests@example\.test/.test(call.requestOptions.headers["User-Agent"])));
});

test("SEC ticker mapping and company facts responses are cached", async () => {
  const fake = createFakeFetch();
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test",
    fetch: fake.fetch,
    requestIntervalMs: 0,
    now: () => Date.parse("2026-11-27T00:00:00Z"),
  });
  const first = await service.getCompanyFundamentals(appleInstrument);
  const second = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(first.status, "available");
  assert.equal(second.status, "available");
  assert.equal(second.data.source.url, first.data.source.url);
  assert.equal(fake.calls.length, 2);
  assert.equal(service.status().apiKeyRequired, false);
  assert.equal(service.status().userAgentContactConfigured, true);
});

test("non-US exchanges and non-equity instruments do not call SEC endpoints", async () => {
  const fake = createFakeFetch();
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test", fetch: fake.fetch, requestIntervalMs: 0 });
  const indianEquity = await service.getCompanyFundamentals({
    symbol: "TCS", name: "Tata Consultancy Services", exchangeId: "nse-equity", assetClass: "equity",
  });
  const etf = await service.getCompanyFundamentals({
    symbol: "SPY", name: "SPDR S&P 500 ETF Trust", exchangeId: "nyse-arca-equities", assetClass: "etf",
  });

  assert.equal(indianEquity.status, "issuer_filings_reference_only");
  assert.equal(etf.status, "not_supported_asset_class");
  assert.equal(fake.calls.length, 0);
});

test("SEC ticker mapping refuses an issuer-name mismatch", async () => {
  const fake = createFakeFetch({
    tickerPayload: {
      fields: ["cik", "name", "ticker", "exchange"],
      data: [[123456, "Different Industrial Holdings", "AAPL", "Nasdaq"]],
    },
  });
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test", fetch: fake.fetch, requestIntervalMs: 0 });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "issuer_name_mismatch");
  assert.equal(result.data, null);
  assert.equal(fake.calls.length, 1);
});

test("same ticker with duplicate exchange rows resolves only with a unique compatible company name", async () => {
  const fake = createFakeFetch({
    tickerPayload: {
      fields: ["cik", "name", "ticker", "exchange"],
      data: [
        [320193, "Apple Inc.", "AAPL", "Nasdaq"],
        [999999, "Apollo Global Management Inc.", "AAPL", "Nasdaq"],
      ],
    },
  });
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test", fetch: fake.fetch, requestIntervalMs: 0 });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "available");
  assert.equal(result.data.company.cik, "0000320193");
});

test("SEC access errors are visible without returning invented fundamentals", async () => {
  const fake = createFakeFetch({ failure: { status: 429 } });
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test", fetch: fake.fetch, requestIntervalMs: 0 });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "rate_limited");
  assert.equal(result.data, null);
});

test("no annual company facts produces an explicit unavailable result", async () => {
  const fake = createFakeFetch({ factsPayload: { cik: 320193, entityName: "Apple Inc.", facts: {} } });
  const service = createSecCompanyFactsService({ userAgent: "DarkFinMo Test Suite sec-tests@example.test", fetch: fake.fetch, requestIntervalMs: 0 });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "no_annual_facts");
  assert.equal(result.data.periodCount, 0);
  assert.match(result.message, /no supported annual XBRL facts/i);
});


test("SEC EDGAR access stays disabled until a product User-Agent and contact email are configured", async () => {
  const fake = createFakeFetch();
  const service = createSecCompanyFactsService({
    fetch: fake.fetch,
    requestIntervalMs: 0,
  });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "configuration_required");
  assert.equal(result.data, null);
  assert.equal(fake.calls.length, 0);
  assert.equal(service.status().enabled, false);
  assert.equal(service.status().userAgentContactConfigured, false);
});


test("facts reported in a different currency are omitted rather than converted or mislabeled", async () => {
  const facts = makeCompanyFacts();
  facts.facts["us-gaap"].NetIncomeLoss.units = {
    EUR: annualPeriods.map((period) => makeDurationFact(period, period.netIncome)),
  };
  const fake = createFakeFetch({ factsPayload: facts });
  const service = createSecCompanyFactsService({
    userAgent: "DarkFinMo Test Suite sec-tests@example.test",
    fetch: fake.fetch,
    requestIntervalMs: 0,
  });
  const result = await service.getCompanyFundamentals(appleInstrument);

  assert.equal(result.status, "available");
  assert.equal(result.data.currency, "USD");
  assert.equal(result.data.annualPeriods[0].revenue, 400_000_000_000);
  assert.equal(result.data.annualPeriods[0].netIncome, null);
  assert.equal(result.data.annualPeriods[0].netMarginPct, null);
});
