const WORLD_BANK_API = "https://api.worldbank.org/v2";
const REQUEST_TIMEOUT_MS = 10_000;
const RESPONSE_LIMIT_BYTES = 160_000;
const DEFAULT_START_YEAR = 2016;
const DEFAULT_END_YEAR = 2025;

const COUNTRIES = Object.freeze([
  { code: "IND", name: "India", pattern: /\bindia\b|\bindian\b|\brbi\b/i },
  { code: "USA", name: "United States", pattern: /\b(?:united states|u\.s\.|usa|us economy|us gdp|us inflation|us markets?|american economy|(?:versus|vs\.?)\s+us|(?:and|between|compare)\s+us)\b/i },
  { code: "CHN", name: "China", pattern: /\bchina\b|\bchinese\b/i },
  { code: "JPN", name: "Japan", pattern: /\bjapan\b|\bjapanese\b/i },
  { code: "GBR", name: "United Kingdom", pattern: /\b(?:united kingdom|britain|british|uk economy)\b/i },
  { code: "DEU", name: "Germany", pattern: /\bgermany\b|\bgerman\b/i },
  { code: "FRA", name: "France", pattern: /\bfrance\b|\bfrench\b/i },
  { code: "BRA", name: "Brazil", pattern: /\bbrazil\b|\bbrazilian\b/i },
  { code: "CAN", name: "Canada", pattern: /\bcanada\b|\bcanadian\b/i },
  { code: "AUS", name: "Australia", pattern: /\baustralia\b|\baustralian\b/i },
  { code: "ZAF", name: "South Africa", pattern: /\bsouth africa\b/i },
  { code: "EMU", name: "Euro area", pattern: /\b(?:euro area|eurozone|euro zone)\b/i },
]);

const INDICATORS = Object.freeze([
  { code: "NY.GDP.MKTP.KD.ZG", name: "GDP growth (annual %)", unit: "% annual change", pattern: /\b(?:gdp|gross domestic product|economic growth|growth rate)\b/i },
  { code: "FP.CPI.TOTL.ZG", name: "Inflation, consumer prices (annual %)", unit: "% annual change", pattern: /\b(?:inflation|consumer prices?|cpi)\b/i },
  { code: "SL.UEM.TOTL.ZS", name: "Unemployment, total (% of labour force)", unit: "% of labour force", pattern: /\b(?:unemployment|jobless|labou?r market)\b/i },
  { code: "FR.INR.LEND", name: "Lending interest rate (%)", unit: "% annual rate", pattern: /\b(?:commercial lending rate|lending interest rate|bank lending rates?)\b/i },
  { code: "BN.CAB.XOKA.GD.ZS", name: "Current account balance (% of GDP)", unit: "% of GDP", pattern: /\b(?:current account|balance of payments)\b/i },
  { code: "SP.POP.TOTL", name: "Population, total", unit: "people", pattern: /\bpopulation\b/i },
  { code: "GC.DOD.TOTL.GD.ZS", name: "Central government debt, total (% of GDP)", unit: "% of GDP", pattern: /\b(?:central government debt|government debt|public debt|debt[- ]to[- ]gdp)\b/i },
  { code: "NE.EXP.GNFS.ZS", name: "Exports of goods and services (% of GDP)", unit: "% of GDP", pattern: /\b(?:exports?|export share|export dependence)\b/i },
  { code: "PA.NUS.FCRF", name: "Official exchange rate (LCU per US$, period average)", unit: "local currency units per US dollar · annual average", pattern: /\b(?:official exchange rate|exchange rate|foreign exchange|forex|rupee|currency)\b/i },
  { code: "CM.MKT.LCAP.GD.ZS", name: "Market capitalization of listed domestic companies (% of GDP)", unit: "% of GDP", pattern: /\b(?:market capitali[sz]ation|market cap|stock market size)\b/i },
  { code: "CM.MKT.TRAD.GD.ZS", name: "Stocks traded, total value (% of GDP)", unit: "% of GDP", pattern: /\b(?:stocks? traded|stock trading value|market turnover|trading value)\b/i },
]);

function makeError(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function safeQuery(value) {
  if (typeof value !== "string") throw makeError("invalid_query", "A macro research query is required.");
  const query = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (query.length < 2 || query.length > 220) throw makeError("invalid_query", "Macro research queries must contain 2 to 220 characters.");
  return query;
}

function selectCountries(query) {
  const selected = COUNTRIES.filter((item) => item.pattern.test(query)).slice(0, 2);
  return selected.length ? selected : [{ code: "WLD", name: "World" }];
}

function selectIndicators(query) {
  const selected = INDICATORS.filter((item) => item.pattern.test(query)).slice(0, 4);
  if (selected.length) return selected;
  // General macro questions get two broad, slow-moving context measures.
  if (/\b(?:economy|economic|macroeconomic|macro|central bank|monetary policy|fiscal policy|global growth|financial conditions)\b/i.test(query)) {
    return INDICATORS.filter((item) => item.code === "NY.GDP.MKTP.KD.ZG" || item.code === "FP.CPI.TOTL.ZG");
  }
  return [];
}

async function readBoundedJsonText(response) {
  const readerFactory = response?.body?.getReader;
  if (typeof readerFactory === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    let byteCount = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (!(chunk.value instanceof Uint8Array)) {
          throw makeError("provider_invalid_response", "The World Bank API returned a malformed response stream.", 502);
        }
        byteCount += chunk.value.byteLength;
        if (byteCount > RESPONSE_LIMIT_BYTES) {
          await reader.cancel().catch(() => {});
          throw makeError("provider_response_too_large", "The World Bank response exceeded the configured size limit.", 502);
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
      return text + decoder.decode();
    } finally {
      try { reader.releaseLock(); } catch { /* Some stream implementations release on cancellation. */ }
    }
  }
  const text = await response.text();
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > RESPONSE_LIMIT_BYTES) {
    throw makeError("provider_response_too_large", "The World Bank response exceeded the configured size limit.", 502);
  }
  return text;
}

function parseObservations(body, country, indicator) {
  if (!Array.isArray(body) || body.length < 2 || !Array.isArray(body[1])) {
    throw makeError("provider_invalid_response", "The World Bank API returned an unexpected response shape.", 502);
  }
  return body[1].flatMap((row) => {
    if (!row || typeof row !== "object" || typeof row.date !== "string") return [];
    if (row.value === null || row.value === undefined || row.value === "") return [];
    const value = Number(row.value);
    if (!Number.isFinite(value)) return [];
    return [{
      year: row.date.slice(0, 4),
      value,
      country: country.name,
      countryCode: country.code,
      indicator: indicator.name,
      indicatorCode: indicator.code,
      unit: indicator.unit,
    }];
  }).sort((a, b) => b.year.localeCompare(a.year)).slice(0, 6);
}

export function createWorldBankDataService(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  const timeoutMs = Number.isInteger(options.timeoutMs) ? Math.max(1_000, Math.min(30_000, options.timeoutMs)) : REQUEST_TIMEOUT_MS;
  const cacheTtlMs = Number.isInteger(options.cacheTtlMs) ? Math.max(0, Math.min(60 * 60_000, options.cacheTtlMs)) : 15 * 60_000;
  const cache = new Map();
  if (typeof fetchImpl !== "function") throw new Error("World Bank data requires a fetch implementation.");

  async function fetchSeries(country, indicator, startYear, endYear) {
    const url = new URL(WORLD_BANK_API + "/country/" + country.code + "/indicator/" + indicator.code);
    url.searchParams.set("format", "json");
    url.searchParams.set("per_page", "20");
    url.searchParams.set("date", startYear + ":" + endYear);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: controller.signal,
      });
      if (!response || response.status < 200 || response.status >= 300) {
        throw makeError("provider_unavailable", "The World Bank Indicators API returned HTTP " + (response?.status ?? "unknown") + ".", 503);
      }
      if (response.url) {
        const finalUrl = new URL(response.url);
        if (finalUrl.protocol !== "https:" || finalUrl.hostname !== "api.worldbank.org") {
          throw makeError("unsafe_provider_redirect", "The World Bank API redirected outside its fixed official host.", 502);
        }
      }
      const text = await readBoundedJsonText(response);
      let body;
      try { body = JSON.parse(text); }
      catch { throw makeError("provider_invalid_response", "The World Bank API returned invalid JSON.", 502); }
      return {
        url: url.toString(),
        observations: parseObservations(body, country, indicator),
      };
    } catch (error) {
      if (error?.name === "AbortError") throw makeError("provider_timeout", "The World Bank data request timed out.", 504);
      if (error?.code) throw error;
      throw makeError("provider_unavailable", "The World Bank data request failed.", 503);
    } finally {
      clearTimeout(timer);
    }
  }

  async function research(value) {
    const query = safeQuery(value);
    const countries = selectCountries(query);
    const indicators = selectIndicators(query);
    const retrievedAt = now().toISOString();
    if (!indicators.length) {
      return {
        provider: "World Bank Indicators API v2",
        retrievedAt,
        query,
        series: [],
        note: "No supported macro indicator matched this query. Public web search remains the discovery path.",
      };
    }
    const startYear = Number.isInteger(options.startYear) ? Math.max(1960, Math.min(2020, options.startYear)) : DEFAULT_START_YEAR;
    const endYear = Number.isInteger(options.endYear) ? Math.max(startYear, Math.min(2035, options.endYear)) : DEFAULT_END_YEAR;
    const cacheKey = JSON.stringify([countries.map((item) => item.code), indicators.map((item) => item.code), startYear, endYear]);
    const cached = cache.get(cacheKey);
    const cacheAge = cached ? Date.parse(retrievedAt) - cached.cachedAt : Number.POSITIVE_INFINITY;
    if (cached && cacheAge >= 0 && cacheAge < cacheTtlMs) {
      return { ...cached.result, retrievedAt, cacheHit: true };
    }
    const tasks = countries.flatMap((country) => indicators.map((indicator) => ({ country, indicator })));
    const settled = await Promise.allSettled(tasks.slice(0, 8).map(({ country, indicator }) =>
      fetchSeries(country, indicator, startYear, endYear),
    ));
    const series = [];
    const warnings = [];
    settled.forEach((result, index) => {
      const task = tasks[index];
      if (result.status === "rejected") {
        warnings.push(task.country.name + " · " + task.indicator.name + ": " + String(result.reason?.message || "Unavailable").slice(0, 120));
        return;
      }
      series.push({
        country: task.country,
        indicator: task.indicator,
        sourceUrl: result.value.url,
        observations: result.value.observations,
      });
    });
    const result = {
      provider: "World Bank Indicators API v2",
      authenticationRequired: false,
      paidProviderRequired: false,
      retrievedAt,
      query,
      series,
      warnings: warnings.slice(0, 4),
      note: "Annual macroeconomic/development observations, not intraday market prices. At most two explicitly identified countries and four indicators are retrieved per query. The most recent available observation year can lag the retrieval date. Lending rates are commercial lending-rate observations, not central-bank policy rates. Values are direct API observations and have not been independently audited. Preserve source attribution and review the individual dataset licence before redistribution.",
      cacheHit: false,
    };
    if (!cache.has(cacheKey) && cache.size >= 80) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    // Cache only complete responses. A partial outage must be retried so a missing
    // country/indicator series is not silently hidden for the full cache window.
    if (series.length > 0 && warnings.length === 0 && cacheTtlMs > 0) {
      cache.set(cacheKey, { cachedAt: Date.parse(retrievedAt), result });
    }
    return result;
  }

  return Object.freeze({
    status() {
      return {
        provider: "World Bank Indicators API v2",
        available: true,
        providerConnectivityChecked: false,
        authenticationRequired: false,
        annualSeries: true,
        maximumConcurrentSeries: 8,
      };
    },
    research,
  });
}

export const WORLD_BANK_INDICATOR_CATALOGUE = INDICATORS.map(({ code, name, unit }) => ({ code, name, unit }));
