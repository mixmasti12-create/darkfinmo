import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import "./market-history-panel.css";
import {
  parseInstrumentReferenceFile,
  SUPPORTED_REFERENCE_EXCHANGES,
  INSTRUMENT_REFERENCE_MAX_BYTES,
  type InstrumentReferenceImport,
  type SupportedReferenceExchange,
} from "../instrument-reference.mjs";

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
  const [referenceExchange, setReferenceExchange] = useState<SupportedReferenceExchange>("NSE");
  const [referenceSource, setReferenceSource] = useState("");
  const [referenceCatalog, setReferenceCatalog] = useState<InstrumentReferenceImport | null>(null);
  const [referenceFileName, setReferenceFileName] = useState("");
  const [referenceQuery, setReferenceQuery] = useState("");
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState("");
  const [referenceStatus, setReferenceStatus] = useState("Choose an exchange reference CSV or TXT file to build a browser-local catalogue.");
  const filteredReferenceRecords = useMemo(() => {
    if (!referenceCatalog) return [];
    const query = referenceQuery.trim().toLowerCase();
    return referenceCatalog.records
      .filter((record) => !query || [
        record.symbol, record.name ?? "", record.isin ?? "", record.series ?? "",
        record.scripCode ?? "", record.marketCategory ?? "", record.securityType ?? ""
      ].some((field) => field.toLowerCase().includes(query)))
      .slice(0, 30);
  }, [referenceCatalog, referenceQuery]);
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

  async function runResearch(rawSymbol: string) {
    const cleanSymbol = rawSymbol.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.^-]{0,15}$/.test(cleanSymbol)) {
      setError("Enter a valid US ticker symbol using 1–16 letters, numbers, dots, hyphens, or a leading caret.");
      setSummary(null);
      return;
    }
    if (source?.enabled !== true) {
      setError("The historical provider is not enabled here. Import a permitted timestamped OHLCV CSV in Forecast Intelligence instead.");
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
        <div><h2>Research your own exchange data</h2><p className="tiny muted">For NSE/BSE, crypto, intraday or other markets, import a permitted timestamped OHLCV CSV into Forecast Intelligence. The source, agreement reference and usage-rights declaration are recorded but never independently verified.</p></div>
        <button className="btn" type="button" onClick={() => document.dispatchEvent(new CustomEvent("darkfinmo:navigate", { detail: "trading" }))}>Open Forecast Intelligence</button>
      </section>
    </div>
  );
}
