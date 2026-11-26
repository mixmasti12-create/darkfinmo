import { useEffect, useState } from "react";
import "./market-history-panel.css";

type SourceInfo = {
  provider?: string;
  status?: string;
  enabled?: boolean;
  apiKeyRequired?: boolean;
  dataset?: string;
  coverage?: string;
  interval?: string;
  maximumBars?: number;
  cacheTtlSeconds?: number;
  rawBarsReturnedToClient?: boolean;
  rawRedistributionAllowed?: boolean;
  derivedWorksPermitted?: boolean;
  forecastGenerated?: boolean;
  documentation?: string;
  terms?: string;
  limitations?: string[];
};

type HistorySummary = {
  provider: string;
  symbol: string;
  dataset: string;
  status: string;
  dataMode: string;
  interval: string;
  currency: string;
  retrievedAt: string;
  checkedAt: string;
  sample: {
    barsAnalyzed: number;
    windowStart: string;
    windowEnd: string;
    latestBarAgeHours: number;
    freshnessStatus: string;
  };
  metrics: {
    windowReturnPct: number;
    dailyReturnStdDevPct: number;
    maxDrawdownPct: number;
    windowRangePct: number;
    positiveDays: number;
    negativeDays: number;
    unchangedDays: number;
  };
  cache: {
    hit: boolean;
    ageSeconds: number;
    ttlSeconds: number;
  };
  rawSeriesIncluded: false;
  rawBarsReturnedToClient: false;
  forecastGenerated: false;
  decision: "abstain";
  disclaimer: string;
};

function isSourceInfo(value: unknown): value is SourceInfo {
  return Boolean(value && typeof value === "object"
    && typeof (value as SourceInfo).provider === "string"
    && typeof (value as SourceInfo).enabled === "boolean");
}

function isHistorySummary(value: unknown): value is HistorySummary {
  if (!value || typeof value !== "object") return false;
  const item = value as HistorySummary;
  return typeof item.symbol === "string"
    && typeof item.provider === "string"
    && typeof item.retrievedAt === "string"
    && typeof item.sample?.barsAnalyzed === "number"
    && typeof item.sample?.latestBarAgeHours === "number"
    && typeof item.sample?.freshnessStatus === "string"
    && typeof item.metrics?.windowReturnPct === "number"
    && typeof item.metrics?.dailyReturnStdDevPct === "number"
    && typeof item.metrics?.maxDrawdownPct === "number"
    && typeof item.metrics?.windowRangePct === "number"
    && item.rawBarsReturnedToClient === false
    && item.forecastGenerated === false;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleString();
}

function formatPct(value: number) {
  return (value > 0 ? "+" : "") + value.toFixed(2) + "%";
}

export function MarketHistoryPanel() {
  const [source, setSource] = useState<SourceInfo | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [symbol, setSymbol] = useState("AAPL");
  const [summary, setSummary] = useState<HistorySummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Choose a US ticker and run historical research to view a derived summary.");

  useEffect(() => {
    const controller = new AbortController();
    async function loadSource() {
      try {
        const response = await fetch("/api/v1/market/history-sources", {
          cache: "no-store",
          signal: controller.signal,
          headers: { accept: "application/json" },
        });
        const payload: unknown = await response.json();
        if (!response.ok || !isSourceInfo(payload)) {
          throw new Error("The market-history source registry is unavailable.");
        }
        setSource(payload);

      } catch (caught) {
        if (controller.signal.aborted) return;
        setSourceError(caught instanceof Error ? caught.message : "Could not read market source status.");

      }
    }
    void loadSource();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const onMarketSearch = (event: Event) => {
      const value = (event as CustomEvent<unknown>).detail;
      if (typeof value === "string") {
        setSymbol(value.toUpperCase());
        void runResearch(value);
      }
    };
    document.addEventListener("darkfinmo:market-search", onMarketSearch);
    return () => document.removeEventListener("darkfinmo:market-search", onMarketSearch);
  }, [source]);

  async function runResearch(rawSymbol: string) {
    const cleanSymbol = rawSymbol.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.^-]{0,15}$/.test(cleanSymbol)) {
      setError("Enter a valid US ticker symbol using 1–16 letters, numbers, dots, hyphens, or a leading caret.");
      setSummary(null);
      return;
    }
    if (source?.enabled !== true) {
      setError("The historical provider is not enabled here. Import a permitted timestamped OHLCV CSV in Trading Intelligence instead.");
      return;
    }
    setBusy(true);
    setError("");
    setSummary(null);
    setStatus("Requesting delayed daily history and validating its timestamps…");
    try {
      const response = await fetch("/api/v1/market/history-summary?symbol=" + encodeURIComponent(cleanSymbol), {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = payload && typeof payload === "object" && "message" in payload
          ? String((payload as { message: unknown }).message)
          : "The provider did not return a usable historical summary.";
        throw new Error(message);
      }
      if (!isHistorySummary(payload)) {
        throw new Error("The provider response did not satisfy the expected derived-summary contract.");
      }
      setSymbol(cleanSymbol);
      setSummary(payload);
      setStatus("Historical summary received. Review the source timestamp and freshness before interpreting it.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Historical research failed.");
      setStatus("No usable historical summary was returned.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mh-shell">
      <header className="pagehead">
        <div>
          <div className="eyebrow">Verified source · delayed daily data</div>
          <h1>Market Research</h1>
          <p className="sub">Inspect derived historical statistics from the no-key US daily market-history source. This is not a live quote or a forecast.</p>
        </div>
        <span className="badge">US daily · derived only</span>
      </header>

      <section className="mh-source card" aria-labelledby="mh-source-title">
        <div className="cardhead">
          <div>
            <h2 id="mh-source-title">Market source status</h2>
            <p className="tiny muted">{source?.provider ?? "Checking provider"} · {source?.dataset ?? "stocks/us"}</p>
          </div>
          <span className={"badge " + (source?.enabled ? "" : "amber")}>{source?.enabled ? "Enabled" : source ? "Offline" : "Checking"}</span>
        </div>
        <p className="mh-status" role="status" aria-live="polite">{source ? (source.enabled ? "Historical US daily summaries are enabled on this deployment." : "Historical US daily summaries are not enabled on this deployment.") : "Checking market source status…"}</p>
        {sourceError ? <p className="mh-error" role="alert">{sourceError}</p> : null}
        <div className="mh-source-grid">
          <div><span>Coverage</span><strong>Eligible US-listed stocks and ETFs</strong></div>
          <div><span>Interval</span><strong>Daily bars only</strong></div>
          <div><span>Raw data</span><strong>Never returned to the browser</strong></div>
          <div><span>Forecasts</span><strong>Not generated</strong></div>
        </div>
        <p className="tiny muted mh-limits">
          Individual ticker coverage is confirmed by the provider response. OTC and NSE/BSE instruments are not covered by this adapter.
          The source is schema-checked but not independently cross-checked against a second provider.
        </p>
        <div className="mh-links">
          {source?.documentation ? <a href={source.documentation} target="_blank" rel="noreferrer">Provider documentation</a> : null}
          {source?.terms ? <a href={source.terms} target="_blank" rel="noreferrer">Provider terms</a> : null}
        </div>
      </section>

      <section className="card mh-query" aria-labelledby="mh-query-title">
        <div className="cardhead">
          <div>
            <h2 id="mh-query-title">Research a US ticker</h2>
            <p className="tiny muted">One user-triggered request. Results are cached for up to six hours.</p>
          </div>
        </div>
        <form className="mh-form" onSubmit={(event) => { event.preventDefault(); void runResearch(symbol); }}>
          <label htmlFor="mh-symbol">Ticker symbol</label>
          <div className="mh-input-row">
            <input id="mh-symbol" name="symbol" autoCapitalize="characters" autoComplete="off" spellCheck={false}
              maxLength={16} value={symbol} onChange={(event) => setSymbol(event.currentTarget.value.toUpperCase())}
              aria-describedby="mh-query-help" />
            <button className="btn primary" type="submit" disabled={busy || source?.enabled !== true}>
              {busy ? "Researching…" : "Run historical research"}
            </button>
          </div>
          <p id="mh-query-help" className="tiny muted">Example: AAPL, MSFT or SPY. The provider may not cover every ticker.</p>
        </form>
        {error ? <div className="mh-error" role="alert">{error}</div> : null}
        <p className="mh-status" role="status" aria-live="polite">{status}</p>
      </section>

      {summary ? (
        <section className="mh-results" aria-labelledby="mh-results-title">
          <div className="cardhead mh-results-heading">
            <div><h2 id="mh-results-title">{summary.symbol} · historical summary</h2>
              <p className="tiny muted">{summary.sample.barsAnalyzed} daily observations · {formatDate(summary.sample.windowStart)} to {formatDate(summary.sample.windowEnd)}</p>
            </div>
            <span className={"badge " + (summary.sample.freshnessStatus === "stale" ? "amber" : "")}>{summary.sample.freshnessStatus}</span>
          </div>
          <div className="mh-metrics">
            <article className="card mh-metric"><span>Window return</span><strong className={summary.metrics.windowReturnPct >= 0 ? "positive" : "negative"}>{formatPct(summary.metrics.windowReturnPct)}</strong><small>First to last available close</small></article>
            <article className="card mh-metric"><span>Daily return volatility</span><strong>{summary.metrics.dailyReturnStdDevPct.toFixed(2)}%</strong><small>Sample standard deviation</small></article>
            <article className="card mh-metric"><span>Maximum drawdown</span><strong className="negative">{summary.metrics.maxDrawdownPct.toFixed(2)}%</strong><small>Within the returned sample</small></article>
            <article className="card mh-metric"><span>Window high–low range</span><strong>{summary.metrics.windowRangePct.toFixed(2)}%</strong><small>Relative to first close</small></article>
          </div>
          <div className="card mh-evidence">
            <h3>Source and freshness</h3>
            <dl>
              <div><dt>Provider retrieval</dt><dd>{formatDate(summary.retrievedAt)}</dd></div>
              <div><dt>Latest source bar</dt><dd>{formatDate(summary.sample.windowEnd)}</dd></div>
              <div><dt>Latest bar age</dt><dd>{summary.sample.latestBarAgeHours.toFixed(1)} hours ({summary.sample.freshnessStatus})</dd></div>
              <div><dt>Session direction counts</dt><dd>{summary.metrics.positiveDays} positive · {summary.metrics.negativeDays} negative · {summary.metrics.unchangedDays} unchanged</dd></div>
              <div><dt>Cache</dt><dd>{summary.cache.hit ? "Cached" : "Fresh provider retrieval"} · {summary.cache.ageSeconds}s old</dd></div>
            </dl>
            <p className="tiny muted">{summary.disclaimer}</p>
          </div>
        </section>
      ) : (
        <section className="mh-empty card">
          <div className="mh-empty-mark" aria-hidden="true">↗</div>
          <h2>No summary requested yet</h2>
          <p>Start with a US ticker above. DarkFinMo will show only derived metrics and the actual source-bar age, not raw prices or a made-up chart.</p>
        </section>
      )}

      <section className="mh-boundaries notice" role="note">
        <span aria-hidden="true">ⓘ</span>
        <div><strong>Data boundary:</strong> The provider supplies historical daily data, not streaming or intraday prices. Its guide describes publication at least 48 hours after a session, but its terms do not guarantee latency; use the actual timestamp and age shown in each result. Bars are not split/dividend adjusted. No buy/sell probability, target, expected profit, trade recommendation or forecast is produced.</div>
      </section>
      <section className="mh-next card">
        <div><h2>Research your own exchange data</h2><p className="tiny muted">For NSE/BSE, crypto, intraday or other markets, import a permitted timestamped OHLCV CSV into Trading Intelligence. The source, agreement reference and usage-rights declaration are recorded but never independently verified.</p></div>
        <button className="btn" type="button" onClick={() => document.dispatchEvent(new CustomEvent("darkfinmo:navigate", { detail: "trading" }))}>Open Trading Intelligence</button>
      </section>
    </div>
  );
}
