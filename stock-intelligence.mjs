import { listInstrumentMaster } from "./market-instruments.mjs";
import { getOfficialFilingGuide } from "./official-filing-guides.mjs";

const MAX_QUERY_LENGTH = 220;
const MAX_CANDIDATES = 8;
const SUPPORTED_TIME_RANGES = new Set(["", "day", "month", "year"]);
const US_EXCHANGES = new Set(["nasdaq-equity", "nyse-equity", "nyse-arca-equities"]);

function makeError(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

export function normalizeIntelligenceQuery(raw) {
  if (typeof raw !== "string") throw makeError("invalid_query", "Enter a stock, company, asset or financial research question.");
  const query = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (query.length < 2) throw makeError("invalid_query", "Enter at least two characters to search.");
  if (query.length > MAX_QUERY_LENGTH) throw makeError("invalid_query", "Search text must be 220 characters or fewer.");
  return query;
}

function normalizeExchange(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !/^[a-z0-9][a-z0-9-]{1,63}$/i.test(raw.trim())) {
    throw makeError("invalid_exchange", "Select a supported exchange identifier.", 400);
  }
  return raw.trim().toLowerCase();
}

function normalizeTimeRange(raw) {
  const value = raw === null || raw === undefined ? "" : raw;
  if (typeof value !== "string" || !SUPPORTED_TIME_RANGES.has(value)) {
    throw makeError("invalid_time_range", "Time range must be any date, past day, past month or past year.");
  }
  return value;
}

const MATCH_STOP_WORDS = new Set([
  "a", "an", "and", "are", "about", "at", "buy", "can", "chart", "compare", "could", "do", "for",
  "forecast", "good", "how", "i", "in", "invest", "investment", "is", "it",
  "me", "money", "my", "news", "now", "of", "on", "or", "please", "price", "recommend",
  "sell", "share", "shares", "should", "stock", "stocks", "the", "think", "to", "today", "you",
  "trend", "what", "when", "where", "which", "with", "would", "worth",
]);

function candidateLookupTerms(query) {
  const terms = [query];
  const trimmed = query.trim();
  const words = trimmed.match(/[A-Za-z0-9.^:_-]+/g) ?? [];
  const meaningfulPhrase = words.filter((word) => !MATCH_STOP_WORDS.has(word.toLowerCase())).join(" ");
  if (meaningfulPhrase && meaningfulPhrase.toLowerCase() !== trimmed.toLowerCase()) {
    // Remove common question words so "What about Tata Consultancy Services stock?"
    // can resolve its company-name phrase without losing the original user query.
    terms.push(meaningfulPhrase);
  }
  // A standalone lower-case ticker is safe to normalise because no natural-
  // language context is being discarded.
  if (!/\s/.test(trimmed) && /^[a-z0-9.^:_-]{2,16}$/i.test(trimmed)) {
    terms.push(trimmed.toUpperCase());
  }
  for (const token of query.split(/\s+/)) {
    const normalized = token.replace(/^[^A-Za-z0-9.^:_-]+|[^A-Za-z0-9.^:_-]+$/g, "");
    if (normalized.length < 2 || normalized.length > 24 || MATCH_STOP_WORDS.has(normalized.toLowerCase())) continue;
    if (normalized === normalized.toUpperCase() || /^[A-Z][a-z]/.test(normalized)) terms.push(normalized);
  }
  return [...new Set(terms)].slice(0, 8);
}

function rankInstrumentMatches(query, instruments) {
  const normalized = query.toLowerCase();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return instruments.map((instrument) => {
    const symbol = String(instrument.symbol ?? "").toLowerCase();
    const name = String(instrument.name ?? "").toLowerCase();
    let score = 0;
    let matchType = "reference_text";
    if (symbol === normalized) {
      score = 100;
      matchType = "exact_symbol";
    } else if (name === normalized) {
      score = 98;
      matchType = "exact_company_name";
    } else if (symbol.startsWith(normalized)) {
      score = 90;
      matchType = "symbol_prefix";
    } else if (name.startsWith(normalized)) {
      score = 86;
      matchType = "company_name_prefix";
    } else if (symbol.includes(normalized)) {
      score = 82;
      matchType = "symbol_contains";
    } else if (name.includes(normalized)) {
      score = 76;
      matchType = "company_name_contains";
    } else if (tokens.length > 1 && tokens.every((token) => name.includes(token))) {
      score = 70;
      matchType = "company_name_terms";
    }
    return { instrument, score, matchType };
  }).filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || String(a.instrument.symbol).localeCompare(String(b.instrument.symbol)));
}

function publicInstrument(item, matchType) {
  return {
    instrumentId: item.instrumentId ?? null,
    symbol: item.symbol,
    name: item.name,
    market: item.market,
    exchange: item.exchange,
    exchangeId: item.exchangeId ?? null,
    currency: item.currency ?? null,
    assetClass: item.assetClass,
    metadataStatus: item.metadataStatus ?? "reference_only_unverified",
    source: item.source ? {
      name: item.source.name ?? null,
      url: item.source.url ?? null,
      checkedOn: item.source.checkedOn ?? null,
    } : null,
    matchType,
  };
}

function buildEvidenceQueries(query, instrument) {
  if (!instrument) return [query];
  const name = instrument.name || instrument.symbol;
  const symbol = instrument.symbol;
  const combined = query.toLowerCase().includes(symbol.toLowerCase())
    ? query
    : query + " " + symbol;
  // One bounded search request preserves the user's actual question while
  // steering results toward the primary company and instrument sources.
  return [combined.length <= MAX_QUERY_LENGTH
    ? combined
    : (name + " " + symbol + " official company filings investor relations").slice(0, MAX_QUERY_LENGTH)];
}

function capability(status, message) {
  return { status, message };
}

function sourceSearchFailure(error) {
  return {
    code: typeof error?.code === "string" ? error.code : "search_unavailable",
    message: String(error?.message || "Free web research is currently unavailable.").slice(0, 220),
  };
}

export function createStockIntelligenceService(options = {}) {
  const instrumentLookup = options.instrumentLookup || listInstrumentMaster;
  const webSearch = options.webSearch;
  const marketHistory = options.marketHistory;
  const fundamentalsProvider = options.fundamentals ?? null;
  const now = options.now || (() => Date.now());

  async function research(rawQuery, settings = {}) {
    const query = normalizeIntelligenceQuery(rawQuery);
    const timeRange = normalizeTimeRange(settings.timeRange);
    const requestedExchange = normalizeExchange(settings.exchange);

    const matchesById = new Map();
    for (const lookupTerm of candidateLookupTerms(query)) {
      try {
        const rows = instrumentLookup({ query: lookupTerm });
        for (const match of rankInstrumentMatches(lookupTerm, Array.isArray(rows) ? rows : [])) {
          const item = match.instrument;
          const key = String(item.instrumentId ?? [
            item.symbol, item.exchangeId ?? "", item.name ?? "",
          ].join("|"));
          const current = matchesById.get(key);
          if (!current || match.score > current.score) {
            matchesById.set(key, { ...match, matchedTerm: lookupTerm });
          }
        }
      } catch {
        // One failed reference lookup must not suppress other tokens or web research.
      }
    }
    const unfilteredRanked = [...matchesById.values()]
      .sort((a, b) => b.score - a.score || String(a.instrument.symbol).localeCompare(String(b.instrument.symbol)));
    const ranked = requestedExchange
      ? unfilteredRanked.filter((item) =>
          String(item.instrument.exchangeId ?? "").toLowerCase() === requestedExchange)
      : unfilteredRanked;

    const topScore = ranked[0]?.score ?? 0;
    const topMatches = ranked.filter((item) => item.score === topScore);
    const isStrongMatch = topScore >= 98;
    const resolved = isStrongMatch && topMatches.length === 1 ? topMatches[0] : null;
    const resolutionStatus = resolved
      ? "matched_reference_catalog"
      : topMatches.length > 1 && topScore >= 86
        ? "ambiguous"
        : ranked.length
          ? "suggestions_only"
          : requestedExchange && unfilteredRanked.length
            ? "no_matches_for_requested_exchange"
            : "not_found_in_reference_catalog";

    const candidates = ranked.slice(0, MAX_CANDIDATES).map((item) =>
      publicInstrument(item.instrument, item.matchType));

    let search = null;
    let searchError = null;
    if (webSearch && typeof webSearch.search === "function") {
      const [searchQuery] = buildEvidenceQueries(query, resolved?.instrument);
      try {
        search = await webSearch.search(searchQuery, { timeRange });
      } catch (error) {
        searchError = sourceSearchFailure(error);
      }
    } else {
      searchError = { code: "search_not_configured", message: "The free web-research service is not configured on this deployment." };
    }

    let historical = {
      status: "not_requested",
      provider: null,
      data: null,
      message: "Historical market data was not requested because the search did not resolve to one unambiguous instrument."
    };
    if (resolved && US_EXCHANGES.has(resolved.instrument.exchangeId)) {
      let sourceInfo = null;
      try {
        sourceInfo = marketHistory?.getSources?.() ?? null;
      } catch {}
      if (sourceInfo?.enabled !== true) {
        historical = {
          status: "disabled_or_unavailable",
          provider: sourceInfo?.provider ?? "GetMarketHistory",
          data: null,
          message: "The no-key US historical-summary source is not enabled on this deployment."
        };
      } else {
        try {
          const summary = await marketHistory.getSummary(resolved.instrument.symbol);
          historical = {
            status: summary?.status === "stale" ? "stale" : "available",
            provider: summary?.provider ?? sourceInfo.provider ?? "GetMarketHistory",
            data: summary,
            message: "A derived daily-history summary is available. Raw candles are not exposed by this source."
          };
        } catch (error) {
          historical = {
            status: "unavailable_for_instrument",
            provider: sourceInfo?.provider ?? "GetMarketHistory",
            data: null,
            message: String(error?.message || "The historical source did not return usable data.").slice(0, 220),
            code: typeof error?.code === "string" ? error.code : "provider_unavailable"
          };
        }
      }
    } else if (resolved) {
      historical = {
        status: "user_import_required",
        provider: null,
        data: null,
        message: "This instrument is outside the currently connected historical-summary adapter. Import a permitted timestamped OHLCV file in Forecast Intelligence."
      };
    }

    let fundamentals = {
      status: resolved ? "issuer_filings_reference_only" : "not_requested",
      message: resolved
        ? "No verified company-fundamentals provider is available for this issuer."
        : "Resolve one exact equity instrument before retrieving issuer fundamentals.",
      data: null,
    };
    if (resolved && typeof fundamentalsProvider?.getCompanyFundamentals === "function") {
      try {
        fundamentals = await fundamentalsProvider.getCompanyFundamentals(resolved.instrument);
      } catch {
        fundamentals = {
          status: "provider_unavailable",
          message: "The issuer-fundamentals provider did not complete. No values were inferred.",
          data: null,
        };
      }
    }

    const hasEvidence = Boolean(search?.results?.length);
    const queryType = resolved
      ? "instrument"
      : resolutionStatus === "ambiguous"
        ? "ambiguous_instrument"
        : resolutionStatus === "suggestions_only"
          ? "instrument_suggestions"
          : "financial_or_market_topic";
    const timestamp = new Date(now()).toISOString();
    const officialFilings = resolved ? getOfficialFilingGuide(resolved.instrument, timestamp) : null;
    const historicalForecast = historical.data?.forecast && typeof historical.data.forecast === "object"
      ? historical.data.forecast
      : null;
    const forecastGenerated = historicalForecast?.generated === true;
    const forecastReason = typeof historicalForecast?.reason === "string"
      ? historicalForecast.reason
      : "No historical distribution forecast was generated from this instrument's available source data.";
    const scenarioCapability = forecastGenerated
      ? {
          status: historicalForecast.status ?? "experimental_historical_distribution",
          message: "Experimental historical return distributions only; these are not prospectively validated, calibrated or a buy/sell signal.",
          horizons: Array.isArray(historicalForecast.horizons) ? historicalForecast.horizons : []
        }
      : capability("not_generated", forecastReason);
    const result = {
      schemaVersion: 1,
      query,
      queryType,
      requestedExchange,
      generatedAt: timestamp,
      resolution: {
        status: resolutionStatus,
        instrument: resolved ? publicInstrument(resolved.instrument, resolved.matchType) : null,
        candidates,
        catalogStatus: "reference_only_unverified",
        pricesIncluded: false,
        warning: "The instrument catalogue is reference metadata. It does not independently verify current listing status or market-data rights."
      },
      research: {
        status: hasEvidence ? "evidence_found" : searchError ? "search_unavailable" : "no_results",
        provider: search?.provider ?? "SearXNG public metasearch",
        searchNode: search?.searchNode ?? null,
        retrievedAt: search?.retrievedAt ?? null,
        publicationDatesVerified: false,
        results: Array.isArray(search?.results) ? search.results : [],
        ...(Number.isSafeInteger(search?.withheldLowRelevanceCount)
          ? { withheldLowRelevanceCount: search.withheldLowRelevanceCount }
          : {}),
        error: searchError,
        warning: [
          "Search titles and excerpts are unverified source-discovery material. Open the original publisher before relying on a claim.",
          typeof search?.warning === "string" && search.warning.trim() ? search.warning.trim() : null
        ].filter(Boolean).join(" ")
      },
      marketData: {
        status: historical.status,
        provider: historical.provider,
        summary: historical.data,
        message: historical.message,
        rawCandlesReturned: false,
        realTimeQuote: false,
      },
      fiveYearHistory: capability(
        "not_connected",
        "No currently enabled provider in this workflow supplies a permitted, verified five-year raw OHLCV series for this instrument. Use a permitted import or connect an approved source."
      ),
      fundamentals,
      officialFilings,
      scenarios: scenarioCapability,
      investmentPlan: capability(
        "not_generated",
        "A numerical entry, target, stop-loss or expected-profit plan is not generated without validated price history, risk inputs and a model that passes its evaluation gates."
      ),
      forecast: historicalForecast
        ? { ...historicalForecast, generated: forecastGenerated, reason: forecastReason }
        : {
            status: "abstain",
            generated: false,
            validationStatus: "not_validated",
            reason: forecastReason
          },
      nextStep: resolved
        ? historical.status === "available" && historical.data
          ? "The permitted US historical summary, technical indicators and gated multi-horizon research are attached above. Review the actual latest-bar timestamp and the ABSTAIN/validation gates. For a full raw-history chart, independent backtest and prospective outcome scoring, import a permitted OHLCV dataset into Forecast Intelligence; this provider summary intentionally does not expose raw candles."
          : historical.status === "user_import_required"
            ? "No automatic historical source is connected for this exchange. Open Forecast Intelligence and import the official NSE CM UDiFF or BSE Equity UDiFF OHLCV CSV files from at least two dates. The file stays in this browser; declare its source, interval, corporate-action treatment and data rights."
            : historical.status === "stale"
              ? "The available historical source is stale. Do not treat its scenarios as current. Use a fresh permitted OHLCV import in Forecast Intelligence and review its source timestamp."
              : "Automatic historical data is disabled or unavailable on this deployment. No live quote or price path was inferred. Use Forecast Intelligence with a permitted timestamped OHLCV import and declare the source and corporate-action treatment."
        : resolutionStatus === "ambiguous"
          ? "Choose the exact exchange and instrument from the suggested matches before running instrument-specific market analysis."
          : resolutionStatus === "no_matches_for_requested_exchange"
            ? "No matching instrument was found on the selected exchange. Clear the exchange filter and choose from the available matches."
            : "Review the original sources and refine the question or search for a specific company, asset or instrument.",
      limitations: [
        "The curated instrument catalogue is a reference list, not proof of current listing status.",
        "Web search does not provide a verified price feed and does not replace publisher or exchange data.",
        "This workflow does not scrape Google results, bypass provider access controls or treat snippets as facts.",
        "Market-history summary availability is limited to the enabled provider's declared scope and does not provide five-year raw candles.",
        "An optional historical distribution may be produced only from fresh US daily data with the required non-overlapping sample floor; it is not calibrated, prospectively validated or a personalised investment recommendation."
      ],
    };
    return result;
  }

  function status() {
    let searchStatus = null;
    try { searchStatus = webSearch?.status?.() ?? null; } catch {}
    let marketStatus = null;
    try { marketStatus = marketHistory?.getSources?.() ?? null; } catch {}
    return {
      feature: "stock_intelligence_search_v1",
      apiKeyRequired: false,
      webResearch: searchStatus,
      historicalSummary: marketStatus,
      companyFundamentals: fundamentalsProvider?.status?.() ?? { enabled: false, provider: "not_configured", apiKeyRequired: false },
      rawCandleHistory: "not_connected",
      experimentalDistributionForecasts: "available_when_historical_source_enabled_and_sample_floor_met",
      multiHorizonModelResearch: "available_when_historical_source_enabled;directional_decisions_gated",
      validatedForecasts: "not_generated",
      liveQuotes: "not_connected",
      investmentRecommendations: "not_generated",
    };
  }

  return Object.freeze({ research, status });
}
