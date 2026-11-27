const SEC_TICKER_EXCHANGE_URL = "https://www.sec.gov/files/company_tickers_exchange.json";
const SEC_COMPANY_FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts";
const DEFAULT_USER_AGENT = "";
const ALLOWED_ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F", "40-F/A"]);
const MAX_ANNUAL_PERIODS = 5;
const DEFAULT_REQUEST_INTERVAL_MS = 250;
const LEGAL_NAME_STOP_WORDS = new Set([
  "inc", "incorporated", "corp", "corporation", "company", "co", "limited", "ltd",
  "plc", "holdings", "holding", "class", "cl", "ordinary", "the",
]);

const METRIC_CONCEPTS = Object.freeze({
  revenue: {
    "us-gaap": [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "SalesRevenueNet",
      "Revenues",
    ],
    "ifrs-full": ["Revenue", "RevenueFromContractsWithCustomers"],
    instant: false,
  },
  netIncome: {
    "us-gaap": ["NetIncomeLoss", "NetIncomeLossAttributableToParent", "ProfitLoss"],
    "ifrs-full": ["ProfitLoss"],
    instant: false,
  },
  operatingCashFlow: {
    "us-gaap": [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
    "ifrs-full": ["CashFlowsFromUsedInOperatingActivities"],
    instant: false,
  },
  totalAssets: {
    "us-gaap": ["Assets"],
    "ifrs-full": ["Assets"],
    instant: true,
  },
});

function makeError(code, message, statusCode = 503) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function normalizeTicker(value) {
  return String(value ?? "").trim().toUpperCase();
}

function normalizedCompanyTokens(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && !LEGAL_NAME_STOP_WORDS.has(token));
}

function namesCompatible(left, right) {
  const leftTokens = new Set(normalizedCompanyTokens(left));
  const rightTokens = new Set(normalizedCompanyTokens(right));
  if (!leftTokens.size || !rightTokens.size) return false;
  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return overlap / Math.max(leftTokens.size, rightTokens.size) >= 0.65;
}

function normalizeTickerExchangeRows(payload) {
  if (!payload || typeof payload !== "object") return [];
  const fields = Array.isArray(payload.fields) ? payload.fields : [];
  const rawRows = Array.isArray(payload.data)
    ? payload.data.map((row) => {
        if (Array.isArray(row)) return Object.fromEntries(fields.map((field, index) => [field, row[index]]));
        return row;
      })
    : Object.values(payload).filter((row) => row && typeof row === "object");

  return rawRows.map((row) => ({
    cik: Number(row.cik ?? row.cik_str),
    name: String(row.name ?? row.title ?? "").trim(),
    ticker: normalizeTicker(row.ticker),
    exchange: String(row.exchange ?? "").trim(),
  })).filter((row) => Number.isInteger(row.cik) && row.cik > 0
    && row.name && row.ticker && row.exchange);
}

function chooseAnnualRecords(records, instant = false) {
  const valid = records.filter((record) => {
    if (!record || !ALLOWED_ANNUAL_FORMS.has(String(record.form ?? ""))) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(record.end ?? ""))) return false;
    if (instant) return !record.start;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(record.start ?? ""))) return false;
    const durationDays = (Date.parse(record.end) - Date.parse(record.start)) / 86_400_000 + 1;
    return durationDays >= 300 && durationDays <= 400;
  });

  const byEnd = new Map();
  for (const record of valid) {
    const current = byEnd.get(record.end);
    const filed = String(record.filed ?? "");
    const currentFiled = String(current?.filed ?? "");
    if (!current || filed > currentFiled
      || (filed === currentFiled && String(record.accn ?? "") > String(current.accn ?? ""))) {
      byEnd.set(record.end, record);
    }
  }
  return [...byEnd.values()]
    .sort((left, right) => right.end.localeCompare(left.end))
    .slice(0, MAX_ANNUAL_PERIODS);
}

function currencyUnits(units) {
  return Object.keys(units ?? {}).filter((unit) => /^[A-Z]{3}$/.test(unit));
}

function selectUnit(units, preferredCurrency, instant) {
  const available = currencyUnits(units);
  // Do not mix a fact from a different currency into a report formatted using
  // the issuer's revenue currency. Missing same-currency facts stay unavailable.
  if (preferredCurrency) return available.includes(preferredCurrency) ? preferredCurrency : null;
  return available.map((unit) => ({
    unit,
    count: chooseAnnualRecords(units[unit], instant).length,
  })).sort((left, right) => right.count - left.count || left.unit.localeCompare(right.unit))[0]?.unit ?? null;
}

function extractMetric(companyFacts, key, preferredCurrency = null) {
  const definition = METRIC_CONCEPTS[key];
  if (!definition) return null;
  const taxonomies = ["us-gaap", "ifrs-full"];

  for (const taxonomy of taxonomies) {
    const concepts = definition[taxonomy] ?? [];
    for (const concept of concepts) {
      const units = companyFacts?.facts?.[taxonomy]?.[concept]?.units;
      if (!units || typeof units !== "object") continue;
      const unit = selectUnit(units, preferredCurrency, definition.instant);
      if (!unit) continue;
      const records = chooseAnnualRecords(units[unit], definition.instant);
      if (!records.length) continue;
      return {
        taxonomy,
        tag: concept,
        unit,
        records,
      };
    }
  }
  return null;
}

function finiteFactValue(record) {
  const value = Number(record?.val);
  return Number.isFinite(value) ? value : null;
}

function factReference(metric, record) {
  if (!metric || !record) return null;
  return {
    taxonomy: metric.taxonomy,
    tag: metric.tag,
    unit: metric.unit,
    form: record.form ?? null,
    filedAt: record.filed ?? null,
    accessionNumber: record.accn ?? null,
    periodStart: record.start ?? null,
    periodEnd: record.end ?? null,
  };
}

function buildAnnualFundamentals(companyFacts, mapping, retrievedAt, factsUrl) {
  const revenue = extractMetric(companyFacts, "revenue");
  const netIncome = extractMetric(companyFacts, "netIncome", revenue?.unit ?? null);
  const currency = revenue?.unit ?? netIncome?.unit ?? null;
  const operatingCashFlow = extractMetric(companyFacts, "operatingCashFlow", currency);
  const totalAssets = extractMetric(companyFacts, "totalAssets", currency);

  const metrics = { revenue, netIncome, operatingCashFlow, totalAssets };
  const ends = new Set();
  for (const metric of Object.values(metrics)) {
    for (const record of metric?.records ?? []) ends.add(record.end);
  }
  const periods = [...ends].sort((left, right) => right.localeCompare(left)).slice(0, MAX_ANNUAL_PERIODS);
  const recordByEnd = (metric, end) => metric?.records?.find((record) => record.end === end) ?? null;

  const annualPeriods = periods.map((periodEnd) => {
    const revenueRecord = recordByEnd(revenue, periodEnd);
    const netIncomeRecord = recordByEnd(netIncome, periodEnd);
    const cashFlowRecord = recordByEnd(operatingCashFlow, periodEnd);
    const assetsRecord = recordByEnd(totalAssets, periodEnd);
    const revenueValue = finiteFactValue(revenueRecord);
    const netIncomeValue = finiteFactValue(netIncomeRecord);
    return {
      fiscalYear: Number(revenueRecord?.fy ?? netIncomeRecord?.fy ?? periodEnd.slice(0, 4)),
      fiscalPeriod: revenueRecord?.fp ?? netIncomeRecord?.fp ?? "FY",
      periodStart: revenueRecord?.start ?? netIncomeRecord?.start ?? null,
      periodEnd,
      revenue: revenueValue,
      netIncome: netIncomeValue,
      operatingCashFlow: finiteFactValue(cashFlowRecord),
      totalAssets: finiteFactValue(assetsRecord),
      netMarginPct: revenueValue && netIncomeValue !== null
        ? netIncomeValue / revenueValue * 100
        : null,
      revenueGrowthPct: null,
      sources: {
        revenue: factReference(revenue, revenueRecord),
        netIncome: factReference(netIncome, netIncomeRecord),
        operatingCashFlow: factReference(operatingCashFlow, cashFlowRecord),
        totalAssets: factReference(totalAssets, assetsRecord),
      },
    };
  });

  for (let index = 0; index < annualPeriods.length - 1; index += 1) {
    const current = annualPeriods[index];
    const previous = annualPeriods[index + 1];
    if (current.revenue === null || previous.revenue === null || previous.revenue === 0) continue;
    const daysBetweenPeriodEnds = (Date.parse(current.periodEnd) - Date.parse(previous.periodEnd)) / 86_400_000;
    if (daysBetweenPeriodEnds >= 330 && daysBetweenPeriodEnds <= 400) {
      current.revenueGrowthPct = (current.revenue / previous.revenue - 1) * 100;
    }
  }

  const latestFiledAt = annualPeriods
    .flatMap((period) => Object.values(period.sources).map((source) => source?.filedAt ?? null))
    .filter(Boolean)
    .sort()
    .at(-1) ?? null;

  return {
    company: {
      cik: String(mapping.cik).padStart(10, "0"),
      secName: companyFacts?.entityName ?? mapping.name,
      matchedName: mapping.name,
      exchange: mapping.exchange,
      ticker: mapping.ticker,
    },
    currency,
    retrievedAt,
    latestFiledAt,
    periodCount: annualPeriods.length,
    annualPeriods,
    source: {
      name: "SEC EDGAR CompanyFacts",
      url: factsUrl,
      filingsUrl: "https://www.sec.gov/edgar/browse/?CIK=" + mapping.cik,
      tickerExchangeUrl: SEC_TICKER_EXCHANGE_URL,
      citationLabel: "SEC company facts and filings",
      rightsNote: "Values are transcribed from public SEC XBRL facts. Check the linked filing for context, restatements and accounting definitions.",
    },
    warnings: [
      "Annual periods and fiscal year ends differ by company; compare only aligned periods.",
      "Values are reported in the issuer's filing currency and are not converted.",
      "The SEC ticker/exchange directory is a reference association; verify the issuer name and filing before relying on it.",
      "No real-time share price, valuation multiple, future target or investment recommendation is included.",
    ],
  };
}

export function createSecCompanyFactsService(options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const userAgent = String(options.userAgent
    ?? process.env.DARKFINMO_SEC_USER_AGENT
    ?? DEFAULT_USER_AGENT).trim();
  const userAgentEmail = userAgent.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  const userAgentProduct = userAgent.replace(userAgentEmail, "").trim();
  const userAgentContactConfigured = userAgentProduct.length > 0 && userAgentEmail.length > 0;
  const mappingCacheTtlMs = Number.isFinite(options.mappingCacheTtlMs)
    ? Math.max(0, options.mappingCacheTtlMs)
    : 24 * 60 * 60 * 1000;
  const factsCacheTtlMs = Number.isFinite(options.factsCacheTtlMs)
    ? Math.max(0, options.factsCacheTtlMs)
    : 6 * 60 * 60 * 1000;
  const requestIntervalMs = Number.isFinite(options.requestIntervalMs)
    ? Math.max(0, options.requestIntervalMs)
    : DEFAULT_REQUEST_INTERVAL_MS;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(1000, options.timeoutMs) : 12_000;

  let mappingCache = null;
  const factsCache = new Map();
  let requestQueue = Promise.resolve();
  let lastRequestAt = 0;

  async function fetchJson(url) {
    if (typeof fetchImpl !== "function") {
      throw makeError("sec_fetch_unavailable", "The server's outbound HTTP client is unavailable.");
    }
    if (!userAgentContactConfigured) {
      throw makeError("sec_user_agent_not_configured", "SEC EDGAR access requires a declared User-Agent containing a product name and contact email. Configure DARKFINMO_SEC_USER_AGENT before enabling automated requests.");
    }

    const request = requestQueue.then(async () => {
      const waitMs = Math.max(0, requestIntervalMs - (now() - lastRequestAt));
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      lastRequestAt = now();

      const requestOptions = {
        headers: {
          "User-Agent": userAgent,
          Accept: "application/json",
        },
      };
      if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
        requestOptions.signal = AbortSignal.timeout(timeoutMs);
      }

      let response;
      try {
        response = await fetchImpl(url, requestOptions);
      } catch {
        throw makeError("sec_network_unavailable", "SEC EDGAR could not be reached from this deployment.");
      }
      if (!response?.ok) {
        const status = Number(response?.status);
        const code = status === 429 ? "sec_rate_limited"
          : status === 403 ? "sec_access_denied"
            : "sec_source_unavailable";
        throw makeError(code, status === 429
          ? "SEC EDGAR rate-limited the request. Retry after the provider's cooldown."
          : status === 403
            ? "SEC EDGAR declined the request. Check the declared application User-Agent and fair-access policy."
            : "SEC EDGAR did not return a successful response.");
      }

      try {
        return await response.json();
      } catch {
        throw makeError("sec_invalid_response", "SEC EDGAR returned data that could not be read as JSON.");
      }
    });
    requestQueue = request.catch(() => {});
    return request;
  }

  async function getTickerExchangeRows() {
    if (mappingCache && mappingCache.expiresAt > now()) return mappingCache.rows;
    const payload = await fetchJson(SEC_TICKER_EXCHANGE_URL);
    const rows = normalizeTickerExchangeRows(payload);
    if (!rows.length) throw makeError("sec_invalid_reference", "SEC's ticker/exchange reference file has an unexpected format.");
    mappingCache = { rows, expiresAt: now() + mappingCacheTtlMs };
    return rows;
  }

  async function getCompanyFacts(cik) {
    const cacheKey = String(cik);
    const cached = factsCache.get(cacheKey);
    if (cached && cached.expiresAt > now()) return cached.result;
    const factsUrl = SEC_COMPANY_FACTS_URL + "/CIK" + cacheKey.padStart(10, "0") + ".json";
    const value = await fetchJson(factsUrl);
    const result = { value, factsUrl };
    factsCache.delete(cacheKey);
    factsCache.set(cacheKey, { result, expiresAt: now() + factsCacheTtlMs });
    while (factsCache.size > 128) factsCache.delete(factsCache.keys().next().value);
    return result;
  }

  async function getCompanyFundamentals(instrument = {}) {
    const symbol = normalizeTicker(instrument.symbol);
    const name = String(instrument.name ?? "").trim();
    if (!symbol || !name) {
      return {
        status: "not_available",
        message: "A resolved symbol and issuer name are required before SEC fundamentals can be matched.",
        data: null,
      };
    }
    if (instrument.assetClass !== "equity") {
      return {
        status: "not_supported_asset_class",
        message: "The SEC company-facts feed covers operating-company filings, not this asset class.",
        data: null,
      };
    }

    const expectedExchange = instrument.exchangeId === "nasdaq-equity" ? "Nasdaq"
      : instrument.exchangeId === "nyse-equity" ? "NYSE"
        : null;
    if (!expectedExchange) {
      return {
        status: "issuer_filings_reference_only",
        message: "Automated SEC fundamentals are not configured for this exchange. Review the issuer's official filings from the research sources.",
        data: null,
      };
    }

    if (!userAgentContactConfigured) {
      return {
        status: "configuration_required",
        message: "Configure a declared SEC User-Agent with a product name and contact email before enabling automated EDGAR access.",
        data: null,
      };
    }

    try {
      const rows = await getTickerExchangeRows();
      const matches = rows.filter((row) => row.ticker === symbol && row.exchange.toLowerCase() === expectedExchange.toLowerCase());
      let mapping = matches.length === 1 ? matches[0] : null;
      if (matches.length > 1) {
        const nameMatches = matches.filter((row) => namesCompatible(name, row.name));
        mapping = nameMatches.length === 1 ? nameMatches[0] : null;
      }
      if (!mapping) {
        const status = matches.length > 1 ? "ambiguous_sec_mapping" : "no_sec_listing_match";
        return {
          status,
          message: matches.length > 1
            ? "The SEC reference contains multiple exact ticker/exchange matches. No issuer facts were selected."
            : "No exact ticker/exchange match was found in the SEC issuer reference. No company facts were inferred.",
          data: null,
        };
      }
      if (!namesCompatible(name, mapping.name)) {
        return {
          status: "issuer_name_mismatch",
          message: "The SEC issuer name does not sufficiently match the selected instrument. No company facts were returned.",
          data: null,
        };
      }

      const cik = String(mapping.cik).padStart(10, "0");
      const factsResult = await getCompanyFacts(cik);
      const retrievedAt = new Date(now()).toISOString();
      const data = buildAnnualFundamentals(factsResult.value, mapping, retrievedAt, factsResult.factsUrl);
      if (!data.periodCount) {
        return {
          status: "no_annual_facts",
          message: "The matched SEC issuer has no supported annual XBRL facts for the selected metrics.",
          data: {
            ...data,
            warnings: [...data.warnings, "No supported annual revenue, net income, operating cash-flow or asset facts were found."],
          },
        };
      }
      return {
        status: "available",
        message: "Annual issuer fundamentals are available from SEC EDGAR. Values are as filed and kept in the issuer's reported currency.",
        data,
      };
    } catch (error) {
      return {
        status: error?.code === "sec_rate_limited" ? "rate_limited"
          : error?.code === "sec_access_denied" ? "provider_access_denied"
            : "provider_unavailable",
        message: String(error?.message || "SEC fundamentals are temporarily unavailable.").slice(0, 240),
        errorCode: typeof error?.code === "string" ? error.code : "sec_provider_error",
        data: null,
      };
    }
  }

  function status() {
    return {
      provider: "SEC EDGAR CompanyFacts",
      enabled: typeof fetchImpl === "function" && userAgentContactConfigured,
      apiKeyRequired: false,
      rateLimitRequestsPerSecond: requestIntervalMs > 0 ? Math.floor(1000 / requestIntervalMs) : null,
      coveredExchanges: ["Nasdaq", "NYSE"],
      metrics: ["annual revenue", "annual net income", "annual operating cash flow", "total assets"],
      maxAnnualPeriods: MAX_ANNUAL_PERIODS,
      mappingCacheHours: mappingCacheTtlMs / 3_600_000,
      factsCacheHours: factsCacheTtlMs / 3_600_000,
      userAgentContactConfigured,
    };
  }

  return Object.freeze({ getCompanyFundamentals, status });
}

export { SEC_TICKER_EXCHANGE_URL, SEC_COMPANY_FACTS_URL };
