import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createTimedAbortController } from "./search-request-guard.mjs";
import "./market-history-panel.css";
import { IssuerFilingImporter } from "./issuer-filing-importer";
import { StockPicker } from "./stock-picker";
import { queueForecastImportPrefill } from "./forecast-import-handoff";
import {
  parseInstrumentReferenceFile,
  SUPPORTED_REFERENCE_EXCHANGES,
  INSTRUMENT_REFERENCE_MAX_BYTES,
  type InstrumentReferenceImport,
  type SupportedReferenceExchange,
} from "../instrument-reference.mjs";

type SearchStatus = {
  feature?: string;
  apiKeyRequired?: boolean;
  webResearch?: { mode?: string; apiKeyRequired?: boolean; metasearchNodesConfigured?: number } | null;
  historicalSummary?: { provider?: string; enabled?: boolean; status?: string; maximumBars?: number } | null;
};

type InstrumentMatch = {
  instrumentId?: string | null;
  symbol: string;
  name: string;
  market?: string;
  exchange?: string;
  exchangeId?: string | null;
  currency?: string | null;
  assetClass?: string;
  metadataStatus?: string;
  matchType?: string;
};

type ResearchSource = {
  title: string;
  url: string;
  snippet?: string;
  engine?: string;
  publishedDate?: string | null;
  publicationDateStatus?: string;
  retrievedAt?: string;
  pageTitle?: string | null;
  pagePublishedAt?: string | null;
  pageRetrievedAt?: string | null;
  pageExcerpt?: string | null;
  pageStatus?: "retrieved-unverified" | "search-snippet-only" | null;
};

type HistoricalDistributionHorizon = {
  horizonBars: number;
  generated: boolean;
  status?: string;
  sampleCount?: number;
  minimumSampleCount?: number;
  nonOverlappingSamples?: boolean;
  probabilityUpPct?: number;
  probabilityDownPct?: number;
  probabilityFlatPct?: number;
  medianReturnPct?: number;
  percentile5ReturnPct?: number;
  percentile95ReturnPct?: number;
  evidenceStrength?: string;
};
type HistoricalDistributionForecast = {
  status: string;
  generated: boolean;
  reason: string;
  validationStatus?: string;
  asOf?: string | null;
  generatedAt?: string;
  sourceAgeHours?: number | null;
  horizonUnit?: string;
  roundTripCostAssumptionBps?: number;
  horizons?: HistoricalDistributionHorizon[];
  limitations?: string[];
};

type MultiHorizonResearchResult = {
  horizonBars: number;
  stance: "ABSTAIN" | "BUY" | "SELL" | "HOLD";
  currentRegime?: string;
  validationStatus?: string;
  holdoutStatus?: string;
  decisionEligibilityStatus?: string;
  sampleCount?: number;
  currentClassCounts?: { up: number; down: number; hold: number };
  probabilityUpPct?: number | null;
  probabilityDownPct?: number | null;
  probabilityFlatPct?: number | null;
  meanNetReturnPct?: number | null;
  medianNetReturnPct?: number | null;
  percentile5NetReturnPct?: number | null;
  percentile95NetReturnPct?: number | null;
  validationPredictionCount?: number;
  validationClassCounts?: { up: number; down: number; hold: number };
  modelBrierScore?: number | null;
  rollingPriorBrierScore?: number | null;
  uniformBrierScore?: number | null;
  modelLogLossScore?: number | null;
  rollingPriorLogLossScore?: number | null;
  uniformLogLossScore?: number | null;
  holdoutPredictionCount?: number;
  holdoutClassCounts?: { up: number; down: number; hold: number };
  holdoutModelBrierScore?: number | null;
  holdoutRollingPriorBrierScore?: number | null;
  holdoutUniformBrierScore?: number | null;
  holdoutModelLogLossScore?: number | null;
  holdoutRollingPriorLogLossScore?: number | null;
  holdoutUniformLogLossScore?: number | null;
  minimumSettledOutcomesPerClass?: number;
  selectionBiasAuditStatus?: string;
};
type MultiHorizonResearch = {
  engine: string;
  modelVersion: string;
  status: string;
  sourceStatus: string;
  asOf: string | null;
  generatedAt: string;
  selectionBiasAuditStatus: string;
  directionalDecisionEnabled: false;
  horizons: MultiHorizonResearchResult[];
  reason?: string;
  limitations?: string[];
};

type IndexedTrendPoint = { date: string; indexedClose: number };

type MarketSummary = {
  provider?: string;
  chart?: {
    type?: string;
    interval?: string;
    basis?: string;
    indexBase?: number;
    points?: IndexedTrendPoint[];
    rawPricesReturned?: false;
  };
  symbol?: string;
  status?: string;
  currency?: string;
  interval?: string;
  retrievedAt?: string;
  checkedAt?: string;
  sample?: {
    barsAnalyzed?: number;
    windowStart?: string;
    windowEnd?: string;
    latestBarAgeHours?: number;
    freshnessStatus?: string;
  };
  forecast?: HistoricalDistributionForecast;
  modelResearch?: MultiHorizonResearch;
  technicalIndicators?: {
    status: string;
    reason?: string;
    sampleBars?: number;
    movingAverage20DistancePct?: number | null;
    movingAverage50DistancePct?: number | null;
    rsi14?: number | null;
    rsi14State?: string;
    macdHistogramPctOfClose?: number | null;
    macdState?: string;
    trendState?: string;
    rawPricesReturned?: false;
    limitations?: string[];
  };
  metrics?: {
    windowReturnPct?: number;
    dailyReturnStdDevPct?: number;
    maxDrawdownPct?: number;
    windowRangePct?: number;
    positiveDays?: number;
    negativeDays?: number;
    unchangedDays?: number;
  };
  disclaimer?: string;
};

type SecFactSource = {
  taxonomy: string;
  tag: string;
  unit: string;
  form: string | null;
  filedAt: string | null;
  accessionNumber: string | null;
  periodStart: string | null;
  periodEnd: string | null;
};
type SecAnnualPeriod = {
  fiscalYear: number;
  fiscalPeriod: string;
  periodStart: string | null;
  periodEnd: string;
  revenue: number | null;
  netIncome: number | null;
  operatingCashFlow: number | null;
  totalAssets: number | null;
  netMarginPct: number | null;
  revenueGrowthPct: number | null;
  sources: {
    revenue: SecFactSource | null;
    netIncome: SecFactSource | null;
    operatingCashFlow: SecFactSource | null;
    totalAssets: SecFactSource | null;
  };
};
type SecCompanyFactsData = {
  company: {
    cik: string;
    secName: string;
    matchedName: string;
    exchange: string;
    ticker: string;
  };
  currency: string | null;
  retrievedAt: string;
  latestFiledAt: string | null;
  periodCount: number;
  annualPeriods: SecAnnualPeriod[];
  source: {
    name: string;
    url: string;
    filingsUrl: string;
    tickerExchangeUrl: string;
    citationLabel: string;
    rightsNote: string;
  };
  warnings: string[];
};
function formatSecAmount(value: number | null, currency: string | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (!currency) return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value) + " " + currency;
  }
}
function formatSecPercent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "—" : value.toFixed(1) + "%";
}
function secFilingUrl(cik: string, fact: SecFactSource | null): string | null {
  if (!fact?.accessionNumber || !/^\d{10}$/.test(cik) || !/^\d{10}-\d{2}-\d{6}$/.test(fact.accessionNumber)) return null;
  const accessionPath = fact.accessionNumber.replace(/-/g, "");
  return "https://www.sec.gov/Archives/edgar/data/" + Number(cik) + "/" + accessionPath + "/" + fact.accessionNumber + "-index.html";
}

type OfficialFilingGuide = {
  status: string;
  exchangeId: string;
  exchange: string;
  symbol: string;
  companyName: string;
  preparedAt: string;
  links: Array<{ label: string; url: string; purpose: string }>;
  instructions: string;
  evidenceNote: string;
  dataImported: boolean;
  numericFactsAvailable: boolean;
};

type IntelligenceReport = {
  schemaVersion: number;
  query: string;
  queryType: string;
  generatedAt: string;
  resolution: {
    status: string;
    instrument: InstrumentMatch | null;
    candidates: InstrumentMatch[];
    catalogStatus: string;
    pricesIncluded: false;
    warning: string;
  };
  research: {
    status: string;
    provider: string;
    searchNode: string | null;
    retrievedAt: string | null;
    publicationDatesVerified: false;
    results: ResearchSource[];
    error: { code: string; message: string } | null;
    warning: string;
  };
  marketData: {
    status: string;
    provider: string | null;
    summary: MarketSummary | null;
    message: string;
    rawCandlesReturned: false;
    realTimeQuote: false;
  };
  fiveYearHistory: { status: string; message: string };
  officialFilings?: OfficialFilingGuide | null;
  fundamentals: {
    status: string;
    message: string;
    data: SecCompanyFactsData | null;
    errorCode?: string;
  };
  scenarios: { status: string; message: string; horizons?: HistoricalDistributionHorizon[] };
  investmentPlan: { status: string; message: string };
  forecast: HistoricalDistributionForecast;
  nextStep: string;
  limitations: string[];
};

function isIntelligenceReport(value: unknown): value is IntelligenceReport {
  if (!value || typeof value !== "object") return false;
  const item = value as IntelligenceReport;
  return item.schemaVersion === 1
    && typeof item.query === "string"
    && typeof item.generatedAt === "string"
    && typeof item.resolution?.status === "string"
    && Array.isArray(item.resolution?.candidates)
    && typeof item.research?.status === "string"
    && Array.isArray(item.research?.results)
    && typeof item.marketData?.status === "string"
    && typeof item.forecast?.generated === "boolean"
    && Array.isArray(item.limitations);
}

function formatDate(value?: string | null) {
  if (!value) return "Not supplied";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function formatPct(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Unavailable";
  return (value > 0 ? "+" : "") + value.toFixed(2) + "%";
}
function probabilityWidth(value?: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "0%";
  return Math.max(0, Math.min(100, value)) + "%";
}
function formatProbability(value?: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(1) + "%";
}

const DIRECT_SEARCH_PROVIDERS = [
  { name: "Google", href: "https://www.google.com/search" },
  { name: "Bing", href: "https://www.bing.com/search" },
  { name: "DuckDuckGo", href: "https://html.duckduckgo.com/html/" },
  { name: "Brave Search", href: "https://search.brave.com/search" },
] as const;

function directSearchHref(base: string, query: string): string {
  const url = new URL(base);
  url.searchParams.set("q", query);
  return url.toString();
}

function capabilityLabel(status: string) {
  return status.replaceAll("_", " ");
}

function IndexedWeeklyTrend({ points }: { points: IndexedTrendPoint[] }) {
  const valid = points.filter((point) => typeof point.date === "string"
    && Number.isFinite(Date.parse(point.date))
    && typeof point.indexedClose === "number"
    && Number.isFinite(point.indexedClose)).slice(-104);
  if (valid.length < 2) return null;
  const values = valid.map((point) => point.indexedClose);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.0001, max - min);
  const left = 20, right = 740, top = 18, bottom = 150;
  const coordinates = valid.map((point, index) => ({
    x: left + (index / (valid.length - 1)) * (right - left),
    y: bottom - ((point.indexedClose - min) / span) * (bottom - top)
  }));
  const linePoints = coordinates.map((point) => point.x.toFixed(1) + "," + point.y.toFixed(1)).join(" ");
  const last = coordinates[coordinates.length - 1];
  return (
    <div className="si-trend-chart">
      <div className="si-trend-chart-head">
        <strong>Weekly price trend</strong>
        <span>Relative index · first week = 100</span>
      </div>
      <svg viewBox="0 0 760 170" role="img" aria-label={
        "Weekly relative-price trend from " + valid[0].date + " to " + valid[valid.length - 1].date +
        "; first observation 100, latest index " + values[values.length - 1].toFixed(2)
      }>
        {[0, 0.5, 1].map((fraction) => {
          const y = bottom - fraction * (bottom - top);
          return <line key={fraction} x1={left} y1={y} x2={right} y2={y} className="si-trend-chart-grid" />;
        })}
        <polyline points={linePoints} className="si-trend-chart-line" />
        <circle cx={last.x} cy={last.y} r="4.5" className="si-trend-chart-point" />
      </svg>
      <div className="si-trend-chart-foot">
        <span>{valid[0].date}</span>
        <span>Index {min.toFixed(1)}–{max.toFixed(1)}</span>
        <span>{valid[valid.length - 1].date}</span>
      </div>
      <p>Derived weekly closes, rebased to 100. Exact daily prices, OHLC candles and volume are not exposed.</p>
    </div>
  );
}

export function MarketHistoryPanel() {
  const [referenceExchange, setReferenceExchange] = useState<SupportedReferenceExchange>("NSE");
  const [referenceSource, setReferenceSource] = useState("");
  const [referenceCatalog, setReferenceCatalog] = useState<InstrumentReferenceImport | null>(null);
  const [referenceFileName, setReferenceFileName] = useState("");
  const [referenceQuery, setReferenceQuery] = useState("");
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState("");
  const [referenceStatus, setReferenceStatus] = useState("Choose an exchange reference CSV/TXT file to build a browser-local catalogue.");
  const [searchStatus, setSearchStatus] = useState<SearchStatus | null>(null);
  const [query, setQuery] = useState("");
  const [selectedExchangeId, setSelectedExchangeId] = useState<string | null>(null);
  const [report, setReport] = useState<IntelligenceReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Search a stock, company, ETF, crypto asset or financial question.");
  const activeResearchRequestRef = useRef<ReturnType<typeof createTimedAbortController> | null>(null);
  const secFundamentals = report?.fundamentals.data ?? null;
  const filteredReferenceRecords = useMemo(() => {
    if (!referenceCatalog) return [];
    const search = referenceQuery.trim().toLowerCase();
    return referenceCatalog.records
      .filter((record) => !search || [
        record.symbol, record.name ?? "", record.isin ?? "", record.series ?? "",
        record.scripCode ?? "", record.marketCategory ?? "", record.securityType ?? ""
      ].some((field) => field.toLowerCase().includes(search)))
      .slice(0, 30);
  }, [referenceCatalog, referenceQuery]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const response = await fetch("/api/v1/intelligence/search/status", {
          cache: "no-store",
          signal: controller.signal,
          headers: { accept: "application/json" },
        });
        const payload: unknown = await response.json();
        if (!response.ok || !payload || typeof payload !== "object") {
          throw new Error("The financial research capability registry is unavailable.");
        }
        setSearchStatus(payload as SearchStatus);
      } catch (caught) {
        if (controller.signal.aborted) return;
        setStatus(caught instanceof Error ? caught.message : "Could not read research capability status.");
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, []);

  useEffect(() => () => {
    const active = activeResearchRequestRef.current;
    activeResearchRequestRef.current = null;
    active?.dispose();
    active?.controller.abort();
  }, []);

  useEffect(() => {
    const onMarketSearch = (event: Event) => {
      const value = (event as CustomEvent<unknown>).detail;
      if (typeof value === "string" && value.trim().length >= 2) {
        setQuery(value);
        setSelectedExchangeId(null);
        void runResearch(value);
      }
    };
    document.addEventListener("darkfinmo:market-search", onMarketSearch);
    return () => document.removeEventListener("darkfinmo:market-search", onMarketSearch);
  }, []);

  async function runResearch(rawQuery: string, exchangeId?: string | null) {
    const previousRequest = activeResearchRequestRef.current;
    previousRequest?.dispose();
    previousRequest?.controller.abort();
    activeResearchRequestRef.current = null;
    setBusy(false);
    const cleanQuery = rawQuery.replace(/\s+/g, " ").trim();
    if (cleanQuery.length < 2 || cleanQuery.length > 220) {
      setError("Enter between 2 and 220 characters.");
      setReport(null);
      setStatus("The previous search was stopped. Enter a query between 2 and 220 characters.");
      return;
    }
    const request = createTimedAbortController(30_000);
    activeResearchRequestRef.current = request;
    setBusy(true);
    setError("");
    setReport(null);
    setStatus("Resolving the instrument, checking connected market-data coverage and gathering source links…");
    try {
      const searchUrl = new URL("/api/v1/intelligence/search", window.location.origin);
      searchUrl.searchParams.set("q", cleanQuery);
      if (exchangeId) searchUrl.searchParams.set("exchange", exchangeId);
      const response = await fetch(
        searchUrl.pathname + searchUrl.search,
        { cache: "no-store", headers: { accept: "application/json" }, signal: request.controller.signal },
      );
      const payload: unknown = await response.json();
      if (request.controller.signal.aborted || activeResearchRequestRef.current !== request) return;
      if (!response.ok) {
        const message = payload && typeof payload === "object" && "message" in payload
          ? String((payload as { message: unknown }).message)
          : "The research request could not be completed.";
        throw new Error(message);
      }
      if (!isIntelligenceReport(payload)) {
        throw new Error("The research service returned an unsupported report format.");
      }
      const sourceRows = payload.research.results ?? [];
      const enrichedRows = await Promise.all(sourceRows.map(async (source, index) => {
        if (index >= 2) return { ...source, pageStatus: "search-snippet-only" as const };
        try {
          const pageResponse = await fetch("/api/v1/research/page", {
            method: "POST",
            headers: { accept: "application/json", "content-type": "application/json" },
            cache: "no-store",
            signal: request.controller.signal,
            body: JSON.stringify({ url: source.url }),
          });
          const page = await pageResponse.json().catch(() => null) as Record<string, unknown> | null;
          if (request.controller.signal.aborted) throw new DOMException("Search request was aborted.", "AbortError");
          const pageText = typeof page?.text === "string" ? page.text.trim() : "";
          const pageRetrievedAt = typeof page?.retrievedAt === "string" && Number.isFinite(Date.parse(page.retrievedAt))
            ? new Date(page.retrievedAt).toISOString()
            : null;
          if (!pageResponse.ok || !pageText || !pageRetrievedAt) {
            return { ...source, pageStatus: "search-snippet-only" as const };
          }
          return {
            ...source,
            pageTitle: typeof page?.title === "string" ? page.title.slice(0, 220) : source.title,
            pagePublishedAt: typeof page?.publishedAt === "string" ? page.publishedAt.slice(0, 100) : null,
            pageRetrievedAt,
            pageExcerpt: pageText.slice(0, 1_600),
            pageStatus: "retrieved-unverified" as const,
          };
        } catch (caught) {
          if (request.controller.signal.aborted) throw caught;
          return { ...source, pageStatus: "search-snippet-only" as const };
        }
      }));
      if (request.controller.signal.aborted || activeResearchRequestRef.current !== request) return;
      const enrichedReport: IntelligenceReport = {
        ...payload,
        research: { ...payload.research, results: enrichedRows },
      };
      setReport(enrichedReport);
      document.dispatchEvent(new CustomEvent("darkfinmo:research-report-ready", { detail: { report: enrichedReport } }));
      setStatus("Research run completed. Review source coverage and limitations alongside the results. The Agent OS will check whether any returned sources qualify for follow-up.");
    } catch (caught) {
      if (request.controller.signal.aborted) {
        if (request.didTimeout() && activeResearchRequestRef.current === request) {
          setError("This search exceeded its 30-second time limit. Try again or narrow the search terms.");
          setStatus("The search was stopped safely; no partial report was accepted.");
        }
        return;
      }
      if (activeResearchRequestRef.current !== request) return;
      setError(caught instanceof Error ? caught.message : "Financial research failed.");
      setStatus("No research report was returned. Your search has not generated a forecast.");
    } finally {
      request.dispose();
      if (activeResearchRequestRef.current === request) {
        activeResearchRequestRef.current = null;
        setBusy(false);
      }
    }
  }

  async function importReferenceFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setReferenceBusy(true);
    setReferenceError("");
    setReferenceCatalog(null);
    setReferenceFileName(file.name);
    setReferenceStatus("Reading and validating the file locally in this browser…");
    try {
      if (file.size > INSTRUMENT_REFERENCE_MAX_BYTES) {
        throw new Error("The selected reference file exceeds the 5 MiB local-import limit.");
      }
      const parsed = await parseInstrumentReferenceFile(await file.text(), {
        exchange: referenceExchange,
        sourceFileName: file.name,
        sourceReference: referenceSource,
      });
      setReferenceCatalog(parsed);
      setReferenceQuery("");
      setReferenceStatus(
        parsed.rowCount.toLocaleString("en-IN") + " reference listing(s) parsed for " +
        parsed.exchange + ". All rows remain user-supplied and unverified; nothing was uploaded."
      );
    } catch (caught) {
      setReferenceCatalog(null);
      setReferenceError(caught instanceof Error ? caught.message : "The reference file could not be imported.");
      setReferenceStatus("No reference catalogue was accepted. Correct the file or choose another exchange file.");
    } finally {
      setReferenceBusy(false);
      input.value = "";
    }
  }

  function openForecastIntelligenceForReport() {
    const instrument = report?.resolution?.instrument;
    if (instrument?.symbol) {
      queueForecastImportPrefill({
        symbol: instrument.symbol,
        exchange: instrument.exchange ?? "",
        exchangeId: instrument.exchangeId ?? "",
      });
    }
    document.dispatchEvent(new CustomEvent("darkfinmo:navigate", { detail: "trading" }));
  }

  return (
    <div className="mh-shell">
      <header className="pagehead">
        <div>
          <div className="eyebrow">Financial intelligence · evidence-first search</div>
          <h1>Stock & Financial Intelligence</h1>
          <p className="sub">Search a company, stock, ETF, crypto asset or money topic. DarkFinMo checks source coverage and presents what it can support.</p>
        </div>
        <span className="badge">Research · no broker</span>
      </header>

      <section className="card si-search-card" aria-labelledby="si-search-title">
        <div className="cardhead">
          <div>
            <h2 id="si-search-title">What would you like to research?</h2>
            <p className="tiny muted">Examples: TCS, Apple, Bitcoin, RBI repo rate, inflation, mutual funds or tax rules.</p>
          </div>
          <span className="badge">{searchStatus?.webResearch?.apiKeyRequired === false ? "No search API key" : "Source discovery"}</span>
        </div>
        <form className="si-search-form" onSubmit={(event) => { event.preventDefault(); void runResearch(query, selectedExchangeId); }}>
          <label className="si-query-label" htmlFor="si-query">Stock, company, asset or financial question</label>
          <div className="si-query-row">
            <input
              id="si-query"
              value={query}
              onChange={(event) => { setQuery(event.currentTarget.value); setSelectedExchangeId(null); }}
              placeholder="Search a ticker, company or money topic…"
              maxLength={220}
              autoComplete="off"
            />
            <button className="btn primary" type="submit" disabled={busy || query.trim().length < 2}>
              {busy ? "Researching…" : "Run intelligence search"}
            </button>
          </div>
        </form>
        {query.trim().length >= 2 ? (
          <p className="tiny muted">
            <a
              className="btn secondary"
              href={"https://www.google.com/search?q=" + encodeURIComponent(query.trim() + " historical stock data OHLCV CSV")}
              target="_blank"
              rel="noopener noreferrer"
            >
              Search Google for historical data
            </a>
          </p>
        ) : null}
        <p className="mh-status" role="status" aria-live="polite">{busy ? "Researching…" : status}</p>
        {error ? <div className="mh-error" role="alert">{error}</div> : null}
        <div className="si-capability-line">
          <span>Web discovery: {searchStatus?.webResearch ? "configured · community nodes" : "checking"}</span>
          <span>Raw live quotes: not connected</span>
          <span>Model outlook: walk-forward research · ABSTAIN until validation and trial gates pass</span>
          <span>Validated forecasts: not enabled</span>
        </div>
      </section>

      <StockPicker
        localReferences={referenceCatalog?.records ?? []}
        onSelect={(instrument) => {
          setQuery(instrument.symbol);
          setSelectedExchangeId(instrument.exchangeId);
          setError("");
          setReport(null);
          setStatus("Selected " + instrument.symbol + " (" + instrument.exchange + "). Review the reference status, then run intelligence search.");
        }}
      />

      {report ? (
        <section className="si-report" aria-labelledby="si-report-title">
          <div className="card si-report-heading">
            <div className="si-report-title-row">
              <div>
                <div className="eyebrow">Research run · {report.queryType.replaceAll("_", " ")}</div>
                <h2 id="si-report-title">{report.resolution.instrument
                  ? report.resolution.instrument.name + " (" + report.resolution.instrument.symbol + ")"
                  : report.query}</h2>
                <p className="tiny muted">Generated {formatDate(report.generatedAt)} · {report.research.provider}</p>
              </div>
              <span className={"badge " + (report.resolution.instrument ? "" : "amber")}>
                {capabilityLabel(report.resolution.status)}
              </span>
            </div>
            {report.resolution.instrument ? (
              <div className="si-instrument-meta">
                <span>{report.resolution.instrument.exchange}</span>
                <span>{report.resolution.instrument.market}</span>
                <span>{report.resolution.instrument.currency ?? "Currency unconfirmed"}</span>
                <span>{report.resolution.instrument.assetClass}</span>
                <span>Reference metadata · unverified</span>
              </div>
            ) : null}
            {report.resolution.instrument ? (
              <div className="si-google-verification-links" aria-label="External Google stock research links">
                <a
                  href={"https://www.google.com/search?q=" + encodeURIComponent(
                    report.query + " " + report.resolution.instrument.symbol + " " +
                    report.resolution.instrument.exchange + " stock price quote"
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Check stock and requested date/time in Google Search
                </a>
                <a
                  href={"https://www.google.com/search?q=" + encodeURIComponent(
                    report.resolution.instrument.symbol + " " + report.resolution.instrument.exchange +
                    " historical stock price " + report.query
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Find historical price sources
                </a>
                <span>Manual source verification only. Search results are not captured as DarkFinMo price data.</span>
              </div>
            ) : null}
            {report.resolution.warning ? <p className="tiny muted">{report.resolution.warning}</p> : null}
            {report.resolution.candidates.length && !report.resolution.instrument ? (
              <div className="si-candidates">
                <strong>{report.resolution.status === "ambiguous" ? "More than one instrument matches" : "Possible instrument matches"}</strong>
                <p className="tiny muted">Choose the intended exchange and symbol before instrument-specific analysis. These are catalogue matches, not verified listings.</p>
                <div className="tablewrap">
                  <table className="si-candidate-table">
                    <thead><tr><th>Symbol</th><th>Company / asset</th><th>Exchange</th><th>Market</th><th>Currency</th><th>Action</th></tr></thead>
                    <tbody>{report.resolution.candidates.map((item, index) => (
                      <tr key={(item.instrumentId ?? item.symbol) + "-" + index}>
                        <td><strong>{item.symbol}</strong></td>
                        <td>{item.name}</td>
                        <td>{item.exchange}</td>
                        <td>{item.market}</td>
                        <td>{item.currency ?? "—"}</td>
                        <td><button className="btn" type="button" disabled={!item.exchangeId || busy} onClick={() => void runResearch(report.query, item.exchangeId)}>Research this instrument</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          <div className="si-capability-grid">
            <article className="card si-capability">
              <span>Historical market data</span>
              <strong>{capabilityLabel(report.marketData.status)}</strong>
              <p>{report.marketData.message}</p>
            </article>
            <article className="card si-capability">
              <span>Five-year candles</span>
              <strong>{capabilityLabel(report.fiveYearHistory.status)}</strong>
              <p>{report.fiveYearHistory.message}</p>
            </article>
            <article className="card si-capability">
              <span>Fundamentals</span>
              <strong>{capabilityLabel(report.fundamentals.status)}</strong>
              <p>{report.fundamentals.message}</p>
            </article>
            <article className="card si-capability">
              <span>Forecast evidence</span>
              <strong>{report.forecast.generated ? "Experimental distribution" : "Not generated"}</strong>
              <p>{report.forecast.generated ? "Not prospectively validated or calibrated. No actionable signal." : report.forecast.reason}</p>
            </article>
          </div>

          {report.officialFilings ? (
            <section className="si-official-filings-panel" aria-label="Official exchange filing sources">
              <div className="si-official-filings-heading">
                <div>
                  <div className="eyebrow">Alternative primary-source route</div>
                  <h3>{report.officialFilings.exchange} filings for {report.officialFilings.symbol}</h3>
                  <p>{report.officialFilings.companyName} · official exchange document portals</p>
                </div>
                <span className="si-official-filings-stamp">No API key · documents only</span>
              </div>
              <p className="si-official-filings-instructions">{report.officialFilings.instructions}</p>
              <div className="si-official-filings-links">
                {report.officialFilings.links.map((link) => (
                  <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
                    <strong>{link.label}</strong>
                    <small>{link.purpose}</small>
                  </a>
                ))}
              </div>
              <p className="si-official-filings-note">
                {report.officialFilings.evidenceNote} No statement values have been imported, so this panel does not feed the forecast or investment-plan engine.
              </p>
            </section>
          ) : null}

          {report.officialFilings && report.resolution.instrument ? (
            <IssuerFilingImporter
              key={report.resolution.instrument.instrumentId ?? report.resolution.instrument.symbol + "-" + report.resolution.instrument.exchangeId}
              instrument={{
                symbol: report.resolution.instrument.symbol,
                name: report.resolution.instrument.name,
                exchangeId: report.resolution.instrument.exchangeId as "nse-equity" | "bse-equity",
                exchange: report.resolution.instrument.exchange ?? report.officialFilings.exchange,
                currency: report.resolution.instrument.currency ?? null,
              }}
            />
          ) : null}

          {secFundamentals && secFundamentals.annualPeriods.length > 0 ? (
            <section className="si-fundamentals-panel" aria-label="SEC annual company fundamentals">
              <div className="si-fundamentals-heading">
                <div>
                  <div className="eyebrow">Official issuer filings</div>
                  <h3>SEC annual fundamentals</h3>
                  <p>{secFundamentals.company.secName} · {secFundamentals.company.exchange} · CIK {secFundamentals.company.cik}</p>
                </div>
                <span className="si-fundamentals-stamp">
                  {secFundamentals.currency ?? "Reported currency"}
                  {secFundamentals.latestFiledAt ? " · Latest filing " + secFundamentals.latestFiledAt : ""}
                </span>
              </div>
              <div className="si-fundamentals-table-wrap">
                <table className="si-fundamentals-table">
                  <caption>Latest annual XBRL facts as filed. Values preserve the issuer's reported currency and fiscal year.</caption>
                  <thead>
                    <tr>
                      <th>Fiscal year</th>
                      <th>Revenue</th>
                      <th>Net income</th>
                      <th>Operating cash flow</th>
                      <th>Total assets</th>
                      <th>Net margin</th>
                      <th>Revenue growth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {secFundamentals.annualPeriods.map((period) => (
                      <tr key={period.periodEnd}>
                        <td><strong>{period.fiscalYear}</strong><small>{period.periodEnd} · {period.fiscalPeriod}</small></td>
                        <td>
                          {formatSecAmount(period.revenue, secFundamentals?.currency ?? null)}
                          {secFilingUrl(secFundamentals.company.cik, period.sources.revenue)
                            ? <small><a href={secFilingUrl(secFundamentals.company.cik, period.sources.revenue) ?? undefined} target="_blank" rel="noreferrer">{period.sources.revenue?.form} · filed {period.sources.revenue?.filedAt}</a></small>
                            : null}
                        </td>
                        <td>
                          {formatSecAmount(period.netIncome, secFundamentals?.currency ?? null)}
                          {secFilingUrl(secFundamentals.company.cik, period.sources.netIncome)
                            ? <small><a href={secFilingUrl(secFundamentals.company.cik, period.sources.netIncome) ?? undefined} target="_blank" rel="noreferrer">{period.sources.netIncome?.form} · filed {period.sources.netIncome?.filedAt}</a></small>
                            : null}
                        </td>
                        <td>{formatSecAmount(period.operatingCashFlow, secFundamentals?.currency ?? null)}</td>
                        <td>{formatSecAmount(period.totalAssets, secFundamentals?.currency ?? null)}</td>
                        <td>{formatSecPercent(period.netMarginPct)}</td>
                        <td>{formatSecPercent(period.revenueGrowthPct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="si-fundamentals-footer">
                <span>Retrieved {formatDate(secFundamentals.retrievedAt)}</span>
                <a href={secFundamentals.source.url} target="_blank" rel="noreferrer">SEC CompanyFacts</a>
                <a href={secFundamentals.source.filingsUrl} target="_blank" rel="noreferrer">SEC issuer filings</a>
                <a href={secFundamentals.source.tickerExchangeUrl} target="_blank" rel="noreferrer">SEC ticker reference</a>
              </div>
              <p className="si-fundamentals-note">
                {secFundamentals.source.rightsNote} This is historical financial-statement data, not a live quote, valuation or investment recommendation.
              </p>
              {secFundamentals.warnings.map((warning) => <p className="si-fundamentals-note" key={warning}>{warning}</p>)}
            </section>
          ) : null}

          {report.marketData.summary?.metrics ? (
            <section className="card si-market-summary" aria-label="Derived historical market summary">
              <div className="cardhead">
                <div>
                  <h3>{report.marketData.summary.symbol ?? report.resolution.instrument?.symbol} · derived history summary</h3>
                  <p className="tiny muted">{report.marketData.provider} · {report.marketData.summary.sample?.barsAnalyzed ?? "—"} daily bars · latest source bar {formatDate(report.marketData.summary.sample?.windowEnd)}</p>
                </div>
                <span className={"badge " + (report.marketData.summary.sample?.freshnessStatus === "stale" ? "amber" : "")}>
                  {report.marketData.summary.sample?.freshnessStatus ?? "freshness unknown"}
                </span>
              </div>
              {report.marketData.summary.chart?.points ? (
                <IndexedWeeklyTrend points={report.marketData.summary.chart.points} />
              ) : null}
              <div className="si-metric-grid">
                <div className="si-metric"><span>Window return</span><strong>{formatPct(report.marketData.summary.metrics.windowReturnPct)}</strong></div>
                <div className="si-metric"><span>Daily volatility</span><strong>{formatPct(report.marketData.summary.metrics.dailyReturnStdDevPct)}</strong></div>
                <div className="si-metric"><span>Maximum drawdown</span><strong>{formatPct(report.marketData.summary.metrics.maxDrawdownPct)}</strong></div>
                <div className="si-metric"><span>Window range</span><strong>{formatPct(report.marketData.summary.metrics.windowRangePct)}</strong></div>
              </div>
              {report.marketData.summary.modelResearch ? (
                <section className="si-model-research" aria-label="Regime analogue model research">
                  <div className="si-model-heading">
                    <div>
                      <strong>Multi-horizon model research</strong>
                      <p>Regime-conditioned probabilities, chronological validation and a separate final holdout.</p>
                    </div>
                    <span className="badge amber">ABSTAIN · research only</span>
                  </div>
                  <div className="si-model-summary">
                    <span>Engine {report.marketData.summary.modelResearch.modelVersion}</span>
                    <span>As of {formatDate(report.marketData.summary.modelResearch.asOf)}</span>
                    <span>State: {capabilityLabel(report.marketData.summary.modelResearch.status)}</span>
                    <span>Trial inventory: {capabilityLabel(report.marketData.summary.modelResearch.selectionBiasAuditStatus)}</span>
                  </div>
                  {report.marketData.summary.modelResearch.reason ? (
                    <p className="tiny muted">{report.marketData.summary.modelResearch.reason}</p>
                  ) : null}
                  <div className="si-model-horizons">
                    {report.marketData.summary.modelResearch.horizons.map((horizon) => {
                      const hasProbabilities = [horizon.probabilityUpPct, horizon.probabilityDownPct, horizon.probabilityFlatPct]
                        .every((value) => typeof value === "number" && Number.isFinite(value));
                      return (
                        <article className="si-model-horizon" key={horizon.horizonBars}>
                          <div className="si-model-horizon-head">
                            <strong>{horizon.horizonBars}-session horizon</strong>
                            <span>{horizon.sampleCount ?? 0} current-regime analogue samples</span>
                          </div>
                          {hasProbabilities ? (
                            <>
                              <div className="si-probability-track" role="img" aria-label={
                                horizon.horizonBars + "-session model research probabilities: UP " + formatProbability(horizon.probabilityUpPct) +
                                ", DOWN " + formatProbability(horizon.probabilityDownPct) +
                                ", HOLD " + formatProbability(horizon.probabilityFlatPct)
                              }>
                                <span className="si-probability-up" style={{ width: probabilityWidth(horizon.probabilityUpPct) }} />
                                <span className="si-probability-flat" style={{ width: probabilityWidth(horizon.probabilityFlatPct) }} />
                                <span className="si-probability-down" style={{ width: probabilityWidth(horizon.probabilityDownPct) }} />
                              </div>
                              <div className="si-probability-legend">
                                <span><i className="si-dot si-probability-up" />UP {formatProbability(horizon.probabilityUpPct)}</span>
                                <span><i className="si-dot si-probability-flat" />HOLD {formatProbability(horizon.probabilityFlatPct)}</span>
                                <span><i className="si-dot si-probability-down" />DOWN {formatProbability(horizon.probabilityDownPct)}</span>
                              </div>
                              <div className="si-model-return-stats">
                                <span>Median net analogue return {formatPct(horizon.medianNetReturnPct)}</span>
                                <span>5th–95th percentile {formatPct(horizon.percentile5NetReturnPct)} to {formatPct(horizon.percentile95NetReturnPct)}</span>
                              </div>
                            </>
                          ) : (
                            <p className="tiny muted">No supported probability estimate. Current-regime counts: UP {horizon.currentClassCounts?.up ?? 0}, DOWN {horizon.currentClassCounts?.down ?? 0}, HOLD {horizon.currentClassCounts?.hold ?? 0}; at least {horizon.minimumSettledOutcomesPerClass ?? 20} settled samples per class are required.</p>
                          )}
                          <div className="si-model-gates">
                            <span>Stance: {horizon.stance}</span>
                            <span>Validation: {capabilityLabel(horizon.validationStatus ?? "unavailable")}</span>
                            <span>Holdout: {capabilityLabel(horizon.holdoutStatus ?? "unavailable")}</span>
                            <span>Eligibility: {capabilityLabel(horizon.decisionEligibilityStatus ?? "unavailable")}</span>
                            <span>Validation predictions: {horizon.validationPredictionCount ?? 0}</span>
                            <span>Holdout predictions: {horizon.holdoutPredictionCount ?? 0}</span>
                          </div>
                          {typeof horizon.modelBrierScore === "number" && typeof horizon.rollingPriorBrierScore === "number" &&
                          typeof horizon.uniformBrierScore === "number" ? (
                            <p className="tiny muted">Walk-forward Brier: model {horizon.modelBrierScore.toFixed(4)} · rolling prior {horizon.rollingPriorBrierScore.toFixed(4)} · uniform {horizon.uniformBrierScore.toFixed(4)}</p>
                          ) : null}
                          {typeof horizon.holdoutModelBrierScore === "number" && typeof horizon.holdoutRollingPriorBrierScore === "number" &&
                          typeof horizon.holdoutUniformBrierScore === "number" ? (
                            <p className="tiny muted">Untouched holdout Brier: model {horizon.holdoutModelBrierScore.toFixed(4)} · rolling prior {horizon.holdoutRollingPriorBrierScore.toFixed(4)} · uniform {horizon.holdoutUniformBrierScore.toFixed(4)}</p>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                  <p className="si-model-warning">
                    The search path intentionally forces ABSTAIN because the complete model/strategy trial inventory has not been audited. Candidate probabilities, when present, are research evidence—not a validated production forecast, personalised advice or a buy/sell instruction. No paper or live trade is made.
                  </p>
                </section>
              ) : null}
              {report.marketData.summary.technicalIndicators ? (
                <div className="si-technical-view" aria-label="Historical technical indicators">
                  <div className="si-technical-heading">
                    <strong>Historical technical view</strong>
                    <span>{report.marketData.summary.technicalIndicators.status === "available" ? report.marketData.summary.technicalIndicators.sampleBars + " observations" : "Insufficient history"}</span>
                  </div>
                  {report.marketData.summary.technicalIndicators.status === "available" ? (
                    <>
                      <div className="si-technical-grid">
                        <div><span>Trend structure</span><strong>{capabilityLabel(report.marketData.summary.technicalIndicators.trendState ?? "unavailable")}</strong></div>
                        <div><span>Price vs SMA20</span><strong>{formatPct(report.marketData.summary.technicalIndicators.movingAverage20DistancePct)}</strong></div>
                        <div><span>Price vs SMA50</span><strong>{formatPct(report.marketData.summary.technicalIndicators.movingAverage50DistancePct)}</strong></div>
                        <div><span>RSI14</span><strong>{report.marketData.summary.technicalIndicators.rsi14?.toFixed(1) ?? "Unavailable"} · {capabilityLabel(report.marketData.summary.technicalIndicators.rsi14State ?? "unavailable")}</strong></div>
                        <div><span>MACD histogram / close</span><strong>{formatPct(report.marketData.summary.technicalIndicators.macdHistogramPctOfClose)}</strong></div>
                        <div><span>Momentum</span><strong>{capabilityLabel(report.marketData.summary.technicalIndicators.macdState ?? "unavailable")}</strong></div>
                      </div>
                      <p className="tiny muted">Indicators use provider daily closes internally; exact prices and candles are not returned. They are descriptive, not buy/sell instructions.</p>
                    </>
                  ) : (
                    <p className="tiny muted">{report.marketData.summary.technicalIndicators.reason ?? "At least 50 observations are required for this view."}</p>
                  )}
                </div>
              ) : null}
              <p className="tiny muted">Provider retrieval: {formatDate(report.marketData.summary.retrievedAt)}. These are delayed historical statistics, not live prices or raw candles. {report.marketData.summary.disclaimer ?? ""}</p>
            </section>
          ) : null}

          <section className="card si-scenarios">
            <div className="cardhead">
              <div>
                <h3>Historical scenarios & risk context</h3>
                <p className="tiny muted">Empirical forward-return distributions, when sufficient recent history is available. Not a calibrated forecast.</p>
              </div>
              <span className={"badge " + (report.forecast.generated ? "amber" : "amber")}>
                {report.forecast.generated ? "Experimental · unvalidated" : "Insufficient evidence"}
              </span>
            </div>
            {report.forecast.generated ? (
              <div className="si-forecast-horizons">
                {(report.forecast.horizons ?? []).filter((horizon) => horizon.generated).slice(0, 2).map((horizon) => (
                  <article className="si-forecast-horizon" key={horizon.horizonBars}>
                    <div className="si-forecast-horizon-head">
                      <strong>{horizon.horizonBars}-session horizon</strong>
                      <span>{horizon.sampleCount ?? "—"} non-overlapping samples</span>
                    </div>
                    <div className="si-probability-track" role="img" aria-label={
                      horizon.horizonBars + "-session historical outcomes: up " + formatProbability(horizon.probabilityUpPct) +
                      ", down " + formatProbability(horizon.probabilityDownPct) +
                      ", flat " + formatProbability(horizon.probabilityFlatPct)
                    }>
                      <span className="si-probability-up" style={{ width: probabilityWidth(horizon.probabilityUpPct) }} />
                      <span className="si-probability-flat" style={{ width: probabilityWidth(horizon.probabilityFlatPct) }} />
                      <span className="si-probability-down" style={{ width: probabilityWidth(horizon.probabilityDownPct) }} />
                    </div>
                    <div className="si-probability-legend">
                      <span><i className="si-dot si-probability-up" />UP {formatProbability(horizon.probabilityUpPct)}</span>
                      <span><i className="si-dot si-probability-flat" />FLAT {formatProbability(horizon.probabilityFlatPct)}</span>
                      <span><i className="si-dot si-probability-down" />DOWN {formatProbability(horizon.probabilityDownPct)}</span>
                    </div>
                    <div className="si-forecast-stat-grid">
                      <div><span>Median historical return</span><strong>{formatPct(horizon.medianReturnPct)}</strong></div>
                      <div><span>Historical 5th–95th percentile</span><strong>{formatPct(horizon.percentile5ReturnPct)} to {formatPct(horizon.percentile95ReturnPct)}</strong></div>
                    </div>
                  </article>
                ))}
                <p className="si-forecast-warning">
                  These percentages describe past non-overlapping windows, not the probability that this stock will rise or fall next. The baseline is unconditional, single-source and unvalidated; it does not incorporate current news, earnings, corporate actions, taxes or liquidity. The system remains in abstain mode.
                </p>
              </div>
            ) : (
              <div className="si-not-generated-grid">
                <div><strong>Scenario analysis</strong><p>{report.scenarios.message || report.forecast.reason}</p></div>
              </div>
            )}
            <div className="si-not-generated-grid">
              <div><strong>Investment plan</strong><p>{report.investmentPlan.message}</p></div>
            </div>
            <div className="si-next-step">
              <p>{report.nextStep}</p>
              <button className="btn" type="button" onClick={openForecastIntelligenceForReport}>Open Forecast Intelligence</button>
            </div>
          </section>

          <section className="card si-research-sources">
            <div className="cardhead">
              <div><h3>Research evidence</h3><p className="tiny muted">{report.research.results.length} source-discovery result(s) · retrieved {formatDate(report.research.retrievedAt)}</p></div>
              <span className={"badge " + (report.research.status === "evidence_found" ? "" : "amber")}>{capabilityLabel(report.research.status)}</span>
            </div>
            {report.research.error ? <p className="mh-error">{report.research.error.message}</p> : null}
            {report.research.results.length ? (
              <div className="si-source-list">
                {report.research.results.map((source, index) => (
                  <article className="si-source" key={source.url + "-" + index}>
                    <div className="si-source-title">
                      <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
                      <span>{source.engine ?? "Web search"}</span>
                    </div>
                    {source.pageTitle ? <strong className="si-source-page-title">{source.pageTitle}</strong> : null}
                    {source.pageExcerpt ? <p>{source.pageExcerpt}</p> : source.snippet ? <p>{source.snippet}</p> : null}
                    <small>
                      Publisher date: {source.publicationDateStatus === "available" ? formatDate(source.publishedDate) : source.pagePublishedAt ? formatDate(source.pagePublishedAt) + " · unverified page metadata" : "Not supplied / unverified"}
                      {" · "}Search retrieved: {formatDate(source.retrievedAt)}
                      {source.pageRetrievedAt ? " · Page retrieved: " + formatDate(source.pageRetrievedAt) : ""}
                      {" · "}{source.pageStatus === "retrieved-unverified" ? "Page text retrieved · unverified" : "Search snippet only"}
                    </small>
                  </article>
                ))}
              </div>
            ) : (
              <div className="si-search-fallbacks">
                <p className="tiny muted">The in-app metasearch service returned no sources. Continue with a direct search; open the publisher or exchange document and verify its date and contents.</p>
                <div className="si-search-fallback-links" aria-label="Direct web search alternatives">
                  {DIRECT_SEARCH_PROVIDERS.map((provider) => {
                    const instrument = report.resolution.instrument;
                    const phrase = instrument
                      ? instrument.symbol + " " + instrument.name + " official filings financial results"
                      : report.query;
                    return (
                      <a key={provider.name} href={directSearchHref(provider.href, phrase)} target="_blank" rel="noopener noreferrer">
                        {provider.name}
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="si-search-fallbacks" aria-label="Official Indian daily market data source">
              <p className="tiny muted"><strong>Official India EOD data route:</strong> Open NSE All Reports, choose “CM-UDiFF Common Bhavcopy Final (ZIP)”, extract its CSV and import the permitted file through Forecast Intelligence. This is daily end-of-day data, not a live quote; verify the report date and NSE data-use policy before relying on or redistributing it.</p>
              <div className="si-search-fallback-links">
                <a href="https://www.nseindia.in/all-reports" target="_blank" rel="noopener noreferrer">NSE daily reports / Bhavcopy</a>
                <a href="https://www.nseindia.in/static/market-data/nse-data-policy" target="_blank" rel="noopener noreferrer">NSE data-use policy</a>
              </div>
            </div>
            <p className="tiny muted">{report.research.warning}</p>
          </section>

          <section className="notice si-boundaries" role="note">
            <strong>What this report does not claim:</strong> The instrument match is based on a reference catalogue, search excerpts are not independently verified, there is no live quote, and no buy/sell recommendation or guaranteed future direction is produced.
          </section>
        </section>
      ) : (
        <section className="mh-empty card">
          <div className="mh-empty-mark" aria-hidden="true">⌕</div>
          <h2>Ready to research</h2>
          <p>Search a listed stock, company, ETF, crypto asset or general money topic. DarkFinMo will report which information it found, which data source is available and what still needs verification.</p>
        </section>
      )}

      <section className="card mh-reference" aria-labelledby="mh-reference-title">
        <div className="cardhead">
          <div>
            <h2 id="mh-reference-title">Local exchange instrument reference</h2>
            <p className="tiny muted">Import a permitted exchange reference CSV/TXT file and search its symbols without uploading it.</p>
          </div>
          <span className="badge amber">Local only · unverified</span>
        </div>
        <p className="mh-reference-note">
          The file is parsed in this browser only. It is not sent to DarkFinMo, saved to an account, or treated as proof that a listing is current. A file download or public format does not grant market-data display or redistribution rights.
        </p>
        <div className="mh-reference-form">
          <label>
            Exchange
            <select aria-label="Instrument reference exchange" value={referenceExchange}
              onChange={(event) => {
                setReferenceExchange(event.currentTarget.value as SupportedReferenceExchange);
                setReferenceCatalog(null);
                setReferenceFileName("");
                setReferenceError("");
                setReferenceStatus("Choose a reference file for the selected exchange.");
              }}>
              {SUPPORTED_REFERENCE_EXCHANGES.map((exchange) => (
                <option key={exchange} value={exchange}>
                  {exchange === "NYSE_ARCA" ? "NYSE Arca" : exchange}
                </option>
              ))}
            </select>
          </label>
          <label>
            Source URL or document reference (optional)
            <input aria-label="Instrument reference source URL" type="url" maxLength={2048}
              value={referenceSource} onChange={(event) => setReferenceSource(event.currentTarget.value)}
              placeholder="https://exchange.example/reference-file" />
          </label>
          <label className="mh-reference-file">
            Reference CSV / TXT file
            <input aria-label="Instrument reference file" type="file" accept=".csv,.txt,text/csv,text/plain"
              disabled={referenceBusy} onChange={(event) => void importReferenceFile(event)} />
          </label>
        </div>
        <div className="mh-reference-status" role="status" aria-live="polite">
          {referenceBusy ? "Importing locally…" : referenceStatus}
          {referenceFileName ? <span> · {referenceFileName}</span> : null}
        </div>
        {referenceError ? <div className="mh-error" role="alert">{referenceError}</div> : null}
        <div className="mh-reference-links">
          <a href="https://www.nseindia.in/static/market-data/securities-available-for-trading" target="_blank" rel="noreferrer">NSE securities CSV catalogue</a>
          <a href="https://www.nseindia.in/static/market-data/nse-data-policy" target="_blank" rel="noreferrer">NSE data-use policy</a>
          <a href="https://www.bseindia.com/markets/MarketInfo/DownloadAttach.aspx?attachedId=e99e2ca5-95d7-4173-83da-7774412bbb2d&id=20220531-44" target="_blank" rel="noreferrer">BSE Scrip Master format</a>
          <a href="https://nasdaqtrader.com/Trader.aspx?id=SymbolDirDefs" target="_blank" rel="noreferrer">Nasdaq symbol-directory definitions</a>
        </div>
        <p className="tiny muted mh-reference-rights">
          NSE treats exchange identifiers within its market-data policy; check the applicable agreement before using or sharing a file. BSE format documentation and Nasdaq directory definitions describe file fields, not an automatic grant of redistribution rights.
        </p>
        {referenceCatalog ? (
          <div className="mh-reference-results">
            <div className="mh-reference-summary">
              <div><span>Imported listings</span><strong>{referenceCatalog.rowCount.toLocaleString("en-IN")}</strong></div>
              <div><span>Exchange</span><strong>{referenceCatalog.exchange === "NYSE_ARCA" ? "NYSE Arca" : referenceCatalog.exchange}</strong></div>
              <div><span>Delimiter</span><strong>{referenceCatalog.delimiter === "\t" ? "Tab" : referenceCatalog.delimiter === "|" ? "Pipe" : referenceCatalog.delimiter === ";" ? "Semicolon" : "Comma"}</strong></div>
              <div><span>File size</span><strong>{(referenceCatalog.fileBytes / 1024).toFixed(1)} KiB</strong></div>
              <div><span>Directory timestamp</span><strong>{referenceCatalog.fileCreationTime?.raw ?? "Not supplied"}</strong><small>Source value; timezone and freshness not verified</small></div>
            </div>
            <div className="mh-reference-hash">
              <span>Canonical file fingerprint · SHA-256</span>
              <code>{referenceCatalog.contentHash}</code>
              <small>Hash identifies this file and import selection; it does not verify its source or contents.</small>
            </div>
            <label className="mh-reference-search">
              Search imported symbols, company names, ISIN or series
              <input aria-label="Search imported instruments" value={referenceQuery}
                onChange={(event) => setReferenceQuery(event.currentTarget.value)}
                placeholder="e.g. RELIANCE, HDFCBANK, INE…" />
            </label>
            <div className="mh-reference-results-count">
              Showing {filteredReferenceRecords.length} of {referenceCatalog.records.length.toLocaleString("en-IN")} matching listings (maximum 30 displayed)
            </div>
            <div className="tablewrap">
              <table className="mh-reference-table">
                <thead><tr>
                  <th>Symbol / code</th><th>Security</th><th>Series</th><th>ISIN</th><th className="right">Lot</th><th className="right">Tick</th>
                </tr></thead>
                <tbody>
                  {filteredReferenceRecords.map((record) => (
                    <tr key={record.key}>
                      <td><strong>{record.symbol}</strong>{record.scripCode ? <small>Code {record.scripCode}</small> : null}</td>
                      <td>{record.name ?? "Name not supplied"}{record.securityType ? <small>{record.securityType}</small> : null}</td>
                      <td>{record.series ?? record.marketCategory ?? "—"}</td>
                      <td>{record.isin ?? "—"}</td>
                      <td className="right">{record.roundLotSize ?? "—"}</td>
                      <td className="right">{record.tickSize ?? "—"}</td>
                    </tr>
                  ))}
                  {filteredReferenceRecords.length === 0 ? (
                    <tr><td colSpan={6}>No matching instruments in this local file.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {referenceCatalog.warnings.length ? (
              <ul className="mh-reference-warnings">{referenceCatalog.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            ) : null}
            <p className="tiny muted">
              Reference state: {referenceCatalog.sourceStatus} · Usage rights: {referenceCatalog.rightsStatus} · Exchange identity: {referenceCatalog.records[0]?.exchangeIdentityStatus === "file_exchange_code_matched" ? "matched to the file's exchange code (not independently verified)" : "assigned from your exchange selection (not file-verified)"} · Listing verification: not performed.
            </p>
          </div>
        ) : null}
      </section>

      <section className="notice mh-boundaries" role="note">
        <span aria-hidden="true">ⓘ</span>
        <div><strong>Financial data boundary:</strong> Public web search is source discovery, not a market-price feed. Exchange reference files are user-supplied and unverified. This workflow does not generate investment scenarios or forecasts from snippets or incomplete price summaries. Do not treat it as personalised financial advice.</div>
      </section>

      <section className="mh-next card">
        <div><h2>Complete quantitative analysis with your market file</h2><p className="tiny muted">For NSE/BSE, intraday, crypto or other markets without an enabled licensed history source, download an official timestamped OHLCV file and import it in Forecast Intelligence. NSE CM UDiFF and BSE Equity UDiFF CSV formats are supported. Files are processed in this browser; declare the source, interval, adjustment treatment and data rights.</p></div>
        <button className="btn" type="button" onClick={openForecastIntelligenceForReport}>Open Forecast Intelligence</button>
      </section>
    </div>
  );
}
