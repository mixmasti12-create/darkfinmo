import test from "node:test";
import assert from "node:assert/strict";
import { createWorldBankDataService } from "../world-bank-data.mjs";

function response(body, url = "https://api.worldbank.org/v2/mock") {
  return {
    status: 200,
    url,
    async text() { return JSON.stringify(body); },
  };
}
function worldBankRows(values) {
  return [
    { page: 1, pages: 1, per_page: 20, total: values.length },
    values.map(([date, value]) => ({
      date,
      value,
      country: { id: "IND", value: "India" },
      indicator: { id: "NY.GDP.MKTP.KD.ZG", value: "GDP growth (annual %)" },
    })),
  ];
}

test("World Bank service returns annual GDP growth observations for a named country", async () => {
  const calls = [];
  const service = createWorldBankDataService({
    now: () => new Date("2026-12-04T08:00:00.000Z"),
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), options });
      return response(worldBankRows([["2025", 6.5], ["2024", 6.1], ["2023", 7.2]]), url);
    },
  });
  const result = await service.research("Compare India's GDP growth");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.hostname, "api.worldbank.org");
  assert.equal(calls[0].url.pathname, "/v2/country/IND/indicator/NY.GDP.MKTP.KD.ZG");
  assert.equal(calls[0].url.searchParams.get("format"), "json");
  assert.equal(calls[0].url.searchParams.get("date"), "2016:2025");
  assert.equal(calls[0].options.method, "GET");
  assert.equal(result.provider, "World Bank Indicators API v2");
  assert.equal(result.series[0].country.name, "India");
  assert.deepEqual(result.series[0].observations.map((item) => item.year), ["2025", "2024", "2023"]);
  assert.equal(result.series[0].observations[0].value, 6.5);
  assert.match(result.note, /not intraday market prices/);
});

test("World Bank service fetches only matching annual macro indicators", async () => {
  const calls = [];
  const service = createWorldBankDataService({
    fetchImpl: async (url) => {
      calls.push(new URL(url));
      return response(worldBankRows([["2024", 5.2]]), url);
    },
  });
  const result = await service.research("India GDP growth and inflation");
  assert.equal(calls.length, 2);
  assert.ok(calls.some((url) => url.pathname.endsWith("/NY.GDP.MKTP.KD.ZG")));
  assert.ok(calls.some((url) => url.pathname.endsWith("/FP.CPI.TOTL.ZG")));
  assert.equal(result.series.length, 2);
});

test("World Bank comparison queries balance indicators across two named economies", async () => {
  const calls = [];
  const service = createWorldBankDataService({
    fetchImpl: async (url) => {
      calls.push(new URL(url));
      return response(worldBankRows([["2024", 3.1]]), url);
    },
  });
  const result = await service.research("Compare GDP growth and inflation in India and US");
  assert.equal(calls.length, 4);
  assert.deepEqual([...new Set(calls.map((url) => url.pathname.split("/")[3]))], ["IND", "USA"]);
  assert.equal(result.series.length, 4);
});

test("World Bank service selects government debt, exports, annual FX and listed-market indicators by definition", async () => {
  const cases = [
    ["India public debt", "GC.DOD.TOTL.GD.ZS"],
    ["India exports", "NE.EXP.GNFS.ZS"],
    ["India exchange rate", "PA.NUS.FCRF"],
    ["India market capitalization", "CM.MKT.LCAP.GD.ZS"],
    ["India stocks traded", "CM.MKT.TRAD.GD.ZS"],
  ];
  for (const [query, indicatorCode] of cases) {
    let requestedPath = "";
    const service = createWorldBankDataService({
      fetchImpl: async (url) => {
        requestedPath = new URL(url).pathname;
        return response(worldBankRows([["2024", 12.3]]), url);
      },
    });
    const result = await service.research(query);
    assert.ok(requestedPath.endsWith("/" + indicatorCode), query + " should resolve to " + indicatorCode);
    assert.equal(result.series[0].indicator.code, indicatorCode);
  }
});

test("general macro requests use World aggregates and only the bounded default indicators", async () => {
  const calls = [];
  const service = createWorldBankDataService({
    fetchImpl: async (url) => {
      calls.push(new URL(url));
      return response(worldBankRows([["2024", 3.1]]), url);
    },
  });
  const result = await service.research("Give me a macroeconomic overview");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => url.pathname.includes("/country/WLD/")));
  assert.equal(result.series.length, 2);
});

test("World Bank parser excludes blank and non-numeric observations instead of treating blanks as zero", async () => {
  const service = createWorldBankDataService({
    fetchImpl: async (url) => ({
      status: 200,
      url,
      async text() {
        return JSON.stringify([
          { page: 1, pages: 1, total: 4 },
          [{ date: "2025", value: "" }, { date: "2024", value: null }, { date: "2023", value: "not-reported" }, { date: "2022", value: "3.4" }],
        ]);
      },
    }),
  });
  const result = await service.research("India GDP growth");
  assert.deepEqual(result.series[0].observations.map((item) => [item.year, item.value]), [["2022", 3.4]]);
});

test("World Bank service avoids unsupported financial market requests and personal budget queries", async () => {
  let calls = 0;
  const service = createWorldBankDataService({ fetchImpl: async () => { calls += 1; return response([]); } });
  const markets = await service.research("Compare two technology stocks");
  const personal = await service.research("Help with my monthly budget and salary");
  assert.equal(markets.series.length, 0);
  assert.equal(personal.series.length, 0);
  assert.equal(calls, 0);
});

test("World Bank service bounds response size and refuses a redirected non-official host", async () => {
  const tooLarge = createWorldBankDataService({
    fetchImpl: async (url) => ({ status: 200, url, async text() { return "x".repeat(160_001); } }),
  });
  const oversizedResult = await tooLarge.research("India GDP");
  assert.equal(oversizedResult.series.length, 0);
  assert.match(oversizedResult.warnings[0], /exceeded the configured size limit/);

  const redirected = createWorldBankDataService({
    fetchImpl: async () => response([], "https://example.com/redirect"),
  });
  const redirectResult = await redirected.research("India GDP");
  assert.equal(redirectResult.series.length, 0);
  assert.match(redirectResult.warnings[0], /redirected outside its fixed official host/);
});

test("World Bank streaming response reader stops when the byte ceiling is exceeded", async () => {
  const service = createWorldBankDataService({
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(160_001));
      },
    }), { status: 200, headers: { "content-type": "application/json" } }),
  });
  const result = await service.research("India GDP");
  assert.equal(result.series.length, 0);
  assert.match(result.warnings[0], /exceeded the configured size limit/);
});

test("World Bank service retries after a complete provider outage instead of caching it", async () => {
  let calls = 0;
  const service = createWorldBankDataService({
    fetchImpl: async () => {
      calls += 1;
      const error = new Error("Temporary provider outage");
      error.code = "temporary_outage";
      throw error;
    },
  });
  const first = await service.research("India GDP growth");
  const second = await service.research("India GDP growth");
  assert.equal(first.series.length, 0);
  assert.equal(second.series.length, 0);
  assert.equal(calls, 2);
});
test("World Bank service retries a partial failure instead of caching an incomplete indicator set", async () => {
  let calls = 0;
  const service = createWorldBankDataService({
    fetchImpl: async (url) => {
      calls += 1;
      if (new URL(url).pathname.endsWith("/FP.CPI.TOTL.ZG")) {
        const error = new Error("Temporary CPI data outage");
        error.code = "temporary_outage";
        throw error;
      }
      return response(worldBankRows([["2024", 6.1]]), url);
    },
  });
  const first = await service.research("India GDP growth and inflation");
  const second = await service.research("India GDP growth and inflation");
  assert.equal(first.series.length, 1);
  assert.equal(first.warnings.length, 1);
  assert.equal(second.series.length, 1);
  assert.equal(second.warnings.length, 1);
  assert.equal(calls, 4, "Both indicators must be retried on the next request.");
});

test("World Bank service caches repeated official requests within its short TTL", async () => {
  let calls = 0;
  let timestamp = "2026-12-04T08:00:00.000Z";
  const service = createWorldBankDataService({
    now: () => new Date(timestamp),
    fetchImpl: async (url) => { calls += 1; return response(worldBankRows([["2024", 4.2]]), url); },
  });
  await service.research("India GDP growth");
  const cached = await service.research("India GDP growth");
  assert.equal(calls, 1);
  assert.equal(cached.cacheHit, true);
  assert.equal(cached.retrievedAt, timestamp);
});

test("World Bank status is explicit about public, no-key access", () => {
  const service = createWorldBankDataService({ fetchImpl: async () => response([]) });
  assert.deepEqual(service.status(), {
    provider: "World Bank Indicators API v2",
    available: true,
    providerConnectivityChecked: false,
    authenticationRequired: false,
    annualSeries: true,
    maximumConcurrentSeries: 8,
  });
});
