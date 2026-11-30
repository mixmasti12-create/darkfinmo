import { useEffect, useMemo, useRef, useState } from "react";
import {
  assessDataRecoveryAgents,
  createDotRecord,
  deduplicateDotRecords,
  exportMinuteBarsCsv,
  KRAKEN_API_GUIDE,
  KRAKEN_PUBLIC_WS_DOCS,
  KRAKEN_PUBLIC_WS_URL,
  KRAKEN_TERMS_URL,
  DATA_RECOVERY_LIMITS,
  type DataRecoveryDotRecord,
} from "../data-recovery-core.mjs";
import {
  listDataRecoveryDots,
  saveDataRecoveryDots,
} from "./data-recovery-store";
import "./data-recovery-console.css";

type ConnectionState = "stopped" | "connecting" | "connected" | "disconnected" | "error";

function displayDate(value: string | null | undefined): string {
  if (!value) return "Not supplied";
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toLocaleString() : "Invalid timestamp";
}

function formatPrice(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(value);
}

function agentLabel(status: string): string {
  return status.replaceAll("_", " ");
}

function downloadJson(fileName: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(fileName: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataRecoveryConsole() {
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionState>("stopped");
  const [records, setRecords] = useState<DataRecoveryDotRecord[]>([]);
  const [rejectedCount, setRejectedCount] = useState(0);
  const [lastMessageAt, setLastMessageAt] = useState<string | null>(null);
  const [storeReady, setStoreReady] = useState(false);
  const [storeStatus, setStoreStatus] = useState("Loading browser-local observation ledger…");
  const [storeError, setStoreError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [notice, setNotice] = useState("No market data is collected until you accept the personal-research scope and start the stream.");
  const socketRef = useRef<WebSocket | null>(null);
  const recordsRef = useRef<DataRecoveryDotRecord[]>([]);
  const processingRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void listDataRecoveryDots(DATA_RECOVERY_LIMITS.maximumStoredRecords)
      .then((saved) => {
        if (!active) return;
        const normalized = deduplicateDotRecords(saved).records as DataRecoveryDotRecord[];
        recordsRef.current = normalized;
        setRecords(normalized);
        setStoreReady(true);
        setStoreStatus(normalized.length + " saved observation(s) loaded from this browser.");
      })
      .catch((error) => {
        if (!active) return;
        setStoreError(error instanceof Error ? error.message : "The browser-local ledger could not be loaded.");
        setStoreStatus("Local storage is not ready. Live capture remains disabled until the ledger can be opened.");
      });
    return () => {
      active = false;
      mountedRef.current = false;
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close(1000, "DarkFinMo page closed");
      }
    };
  }, []);

  const agentReport = useMemo(() => assessDataRecoveryAgents(records, {
    connectionStatus,
    rejectedCount,
  }), [records, connectionStatus, rejectedCount]);

  const lastPriceBySymbol = useMemo(() => {
    const result: Record<string, DataRecoveryDotRecord> = {};
    for (const record of records) {
      const current = result[record.symbol];
      if (!current || Date.parse(record.sourceTimestamp) > Date.parse(current.sourceTimestamp)) {
        result[record.symbol] = record;
      }
    }
    return result;
  }, [records]);

  const exportResult = useMemo(() => exportMinuteBarsCsv(records), [records]);
  const canExport = exportResult.bars.length >= 2 && exportResult.instrumentCount > 0;

  function stopStream() {
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      socket.close(1000, "User paused the personal research capture");
    }
    setConnectionStatus("stopped");
    setNotice("Capture paused. The observations already saved in this browser remain available.");
  }

  function acceptRecord(record: DataRecoveryDotRecord) {
    const merged = deduplicateDotRecords([...recordsRef.current, record]).records
      .slice(-DATA_RECOVERY_LIMITS.maximumStoredRecords) as DataRecoveryDotRecord[];
    recordsRef.current = merged;
    if (mountedRef.current) {
      setRecords(merged);
      setStoreStatus(merged.length + " observation(s) stored locally in this browser.");
    }
    void saveDataRecoveryDots([record]).catch((error) => {
      if (mountedRef.current) {
        setStoreError(error instanceof Error ? error.message : "A new observation could not be saved locally.");
        setStoreStatus("The latest event is visible in this session but could not be persisted.");
      }
    });
  }

  function startStream() {
    if (!storeReady) {
      setConnectionError("The browser-local ledger is not ready. No live data will be collected until storage is available.");
      return;
    }
    if (!consentAccepted) {
      setConnectionError("Accept the personal-research-only source scope before connecting.");
      return;
    }
    if (socketRef.current && (socketRef.current.readyState === WebSocket.OPEN || socketRef.current.readyState === WebSocket.CONNECTING)) return;
    setConnectionError("");
    setRejectedCount(0);
    setLastMessageAt(null);
    setConnectionStatus("connecting");
    setNotice("Opening the documented public Kraken WebSocket. No key, account login or private endpoint is used.");
    let socket: WebSocket;
    try {
      socket = new WebSocket(KRAKEN_PUBLIC_WS_URL);
    } catch (error) {
      setConnectionStatus("error");
      setConnectionError(error instanceof Error ? error.message : "The browser could not create a WebSocket connection.");
      return;
    }
    socketRef.current = socket;

    socket.onopen = () => {
      if (socketRef.current !== socket) return;
      setConnectionStatus("connecting");
      setNotice("Socket opened. Waiting for Kraken to acknowledge the public trade subscription.");
      try {
        socket.send(JSON.stringify({
          method: "subscribe",
          params: {
            channel: "trade",
            symbol: ["BTC/USD", "ETH/USD"],
            snapshot: false,
          },
          req_id: 1,
        }));
      } catch {
        socketRef.current = null;
        setConnectionStatus("error");
        setConnectionError("The public trade subscription could not be sent. No observations were collected.");
        socket.close(1000, "Subscription send failed");
      }
    };

    socket.onmessage = (event) => {
      if (socketRef.current !== socket || typeof event.data !== "string") return;
      setLastMessageAt(new Date().toISOString());
      if (event.data.length > 500_000) {
        setRejectedCount((value) => value + 1);
        return;
      }
      let payload: any;
      try {
        payload = JSON.parse(event.data);
      } catch {
        setRejectedCount((value) => value + 1);
        return;
      }
      if (payload?.success === false || payload?.error) {
        const message = typeof payload.error === "string" ? payload.error : "The provider declined the subscription.";
        socketRef.current = null;
        setConnectionError(message.slice(0, 240));
        setConnectionStatus("error");
        socket.close(1000, "Provider declined public trade subscription");
        return;
      }
      if (payload?.method === "subscribe") {
        if (payload.success === true && payload.result?.channel === "trade") {
          setConnectionStatus("connected");
          setNotice("Kraken acknowledged the trade subscription. Accepted events will be timestamped and saved in this browser.");
        }
        return;
      }
      if (payload?.channel !== "trade" || !Array.isArray(payload.data)) return;
      for (const trade of payload.data) {
        processingRef.current = processingRef.current.then(async () => {
          try {
            const record = await createDotRecord(trade);
            if (socketRef.current === socket && mountedRef.current) acceptRecord(record);
          } catch {
            if (mountedRef.current) setRejectedCount((value) => value + 1);
          }
        }).catch(() => {
          if (mountedRef.current) setRejectedCount((value) => value + 1);
        });
      }
    };

    socket.onerror = () => {
      if (socketRef.current !== socket) return;
      setConnectionStatus("error");
      setConnectionError("The public source connection failed. Check network access or provider availability; no fallback scraping will be attempted.");
    };

    socket.onclose = (event) => {
      if (socketRef.current !== socket) return;
      socketRef.current = null;
      setConnectionStatus(event.wasClean ? "stopped" : "disconnected");
      setNotice(event.wasClean
        ? "Capture stopped. Locally saved observations remain available."
        : "The source connection closed unexpectedly. Reconnect manually; the collector does not hide retries or evade provider controls.");
    };
  }

  function exportForForecast() {
    if (!canExport) return;
    downloadCsv("darkfinmo-kraken-personal-research-ohlcv.csv", exportResult.csv);
    setNotice("Exported one-minute OHLCV bars. Import the CSV into Forecast Intelligence. This is not a validated forecast or a consolidated market feed.");
  }

  const stateLabel = connectionStatus === "connected" ? "Connected"
    : connectionStatus === "connecting" ? "Connecting"
      : connectionStatus === "error" ? "Connection error"
        : connectionStatus === "disconnected" ? "Disconnected"
          : "Paused";

  return (
    <div className="dr-shell">
      <header className="pagehead">
        <div>
          <div className="eyebrow">Local-first data acquisition · no-key research</div>
          <h1>Data Recovery Core</h1>
          <p className="sub">A transparent capture ledger with timestamp lineage, deterministic quality agents and a controlled Forecast Intelligence handoff.</p>
        </div>
        <span className="badge">DFM Dot Ledger · v1</span>
      </header>

      <section className="dr-legal-notice" role="note">
        <strong>Personal research only.</strong> This collector is local to this browser and is not a public data service. Kraken's public feed does not need an API key, but its usage terms still apply. Do not use this path for shared or commercial display, redistribution or third-party access without the provider's written permission. It does not collect NSE/BSE website content or bypass access controls.
        <div className="dr-source-links">
          <a href={KRAKEN_PUBLIC_WS_DOCS} target="_blank" rel="noopener noreferrer">Kraken trade-feed documentation</a>
          <a href={KRAKEN_API_GUIDE} target="_blank" rel="noopener noreferrer">Kraken API use guidance</a>
          <a href={KRAKEN_TERMS_URL} target="_blank" rel="noopener noreferrer">Kraken terms</a>
        </div>
      </section>

      <section className="card dr-control-card" aria-labelledby="dr-control-title">
        <div className="cardhead">
          <div>
            <h2 id="dr-control-title">Public trade capture</h2>
            <p className="tiny muted">BTC/USD and ETH/USD · Kraken spot venue · trade events only</p>
          </div>
          <span className={"dr-state dr-state-" + connectionStatus}>{stateLabel}</span>
        </div>
        <label className="dr-consent">
          <input type="checkbox" checked={consentAccepted} onChange={(event) => setConsentAccepted(event.currentTarget.checked)} disabled={connectionStatus === "connected" || connectionStatus === "connecting"} />
          I will use this only for my personal research in this browser, will not share or redistribute the feed, and have reviewed the provider's current terms.
        </label>
        <div className="dr-actions">
          <button className="btn primary" type="button" onClick={startStream} disabled={!storeReady || !consentAccepted || connectionStatus === "connected" || connectionStatus === "connecting"}>Start public capture</button>
          <button className="btn" type="button" onClick={stopStream} disabled={connectionStatus !== "connected" && connectionStatus !== "connecting"}>Pause capture</button>
          <button className="btn" type="button" onClick={exportForForecast} disabled={!canExport}>Export OHLCV for Forecast Intelligence</button>
          <button className="btn ghost" type="button" onClick={() => downloadJson("darkfinmo-dot-ledger.json", { schemaVersion: 1, exportedAt: new Date().toISOString(), usageScope: "personal_research_only", source: "Kraken Spot public trade feed", observations: records })} disabled={!records.length}>Backup Dot Ledger JSON</button>
        </div>
        <p className="dr-status" role="status" aria-live="polite">{notice}</p>
        {connectionError ? <p className="dr-error" role="alert">{connectionError}</p> : null}
        <p className="tiny muted">Last WebSocket message: {displayDate(lastMessageAt)} · Last accepted provider trade: {displayDate(agentReport.latestSourceTimestamp)} · Retrieved by this browser: {displayDate(agentReport.latestReceivedAt)}</p>
      </section>

      <section className="grid stats dr-stats">
        <article className="card"><span className="dr-metric-label">Saved observations</span><strong>{agentReport.observations.toLocaleString("en-IN")}</strong><small>Browser-local dot ledger</small></article>
        <article className="card"><span className="dr-metric-label">One-minute bars</span><strong>{agentReport.minuteBars.toLocaleString("en-IN")}</strong><small>No gap filling or interpolation</small></article>
        <article className="card"><span className="dr-metric-label">Source freshness</span><strong>{agentReport.freshness.replaceAll("_", " ")}</strong><small>{agentReport.ageMs === null ? "No trade received" : Math.round(agentReport.ageMs / 1000) + " seconds since latest provider event"}</small></article>
        <article className="card"><span className="dr-metric-label">Rejected / duplicate</span><strong>{agentReport.rejected.toLocaleString("en-IN")} / {agentReport.duplicateIds.toLocaleString("en-IN")}</strong><small>Invalid or repeated events are not counted twice</small></article>
      </section>

      <section className="grid two dr-columns">
        <div className="card">
          <div className="cardhead"><h2>Latest venue-specific observations</h2><span className="badge">Provider timestamps</span></div>
          <div className="dr-latest-grid">
            {["BTC/USD", "ETH/USD"].map((symbol) => {
              const record = lastPriceBySymbol[symbol];
              return (
                <article key={symbol} className="dr-price-card">
                  <span>{symbol} · Kraken</span>
                  <strong>{formatPrice(record?.price)}</strong>
                  <small>Provider event: {displayDate(record?.sourceTimestamp)}</small>
                  <small>Received: {displayDate(record?.receivedAt)}</small>
                  <small>Dot: {record?.dotId ? record.dotId.slice(0, 28) + "…" : "Waiting for first event"}</small>
                </article>
              );
            })}
          </div>
          <p className="tiny muted">These prices describe the latest trades on Kraken only. They are not a consolidated BTC/ETH market price, bid/ask quote or trading recommendation.</p>
        </div>

        <div className="card">
          <div className="cardhead"><h2>Operating agents</h2><span className="badge">Deterministic · local</span></div>
          <div className="dr-agent-list">
            {agentReport.agents.map((agent) => (
              <article key={agent.id} className="dr-agent">
                <span className={"dr-agent-dot dr-agent-dot-" + agent.status} aria-hidden="true" />
                <div><strong>{agent.name}</strong><small>{agent.detail}</small></div>
                <span className="dr-agent-status">{agentLabel(agent.status)}</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="card dr-ledger-card">
        <div className="cardhead">
          <div><h2>Dot observation ledger</h2><p className="tiny muted">Each row carries the source event time, local receipt time and stable fingerprint. This ledger never uploads to DarkFinMo's server.</p></div>
          <span className="badge">{records.length.toLocaleString("en-IN")} / {DATA_RECOVERY_LIMITS.maximumStoredRecords.toLocaleString("en-IN")}</span>
        </div>
        {storeStatus ? <p className="dr-status" role="status">{storeStatus}</p> : null}
        {storeError ? <p className="dr-error" role="alert">{storeError}</p> : null}
        {records.length ? (
          <div className="tablewrap">
            <table className="dr-ledger-table">
              <thead><tr><th>Dot ID</th><th>Instrument</th><th>Price</th><th>Quantity</th><th>Provider event time</th><th>Received time</th></tr></thead>
              <tbody>
                {[...records].sort((left, right) => Date.parse(right.sourceTimestamp) - Date.parse(left.sourceTimestamp)).slice(0, 15).map((record) => (
                  <tr key={record.dotId}>
                    <td><code title={record.contentHash}>{record.dotId.slice(0, 23)}…</code></td>
                    <td>{record.symbol} · {record.exchange}</td>
                    <td>{formatPrice(record.price)}</td>
                    <td>{record.quantity}</td>
                    <td>{displayDate(record.sourceTimestamp)}</td>
                    <td>{displayDate(record.receivedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No observations saved yet. Accept the personal-research scope and start the public capture.</div>}
      </section>

      <section className="dr-handoff" role="note">
        <strong>Forecast boundary:</strong> {exportResult.bars.length} eligible minute bar(s) across {exportResult.instrumentCount} instrument(s) are ready for CSV export. {exportResult.droppedSingleBarInstruments > 0 ? exportResult.droppedSingleBarInstruments + " instrument(s) with fewer than two complete minute bars are excluded." : ""} The forecast is still ABSTAIN. Forecast Intelligence must evaluate longer chronological data against its existing rolling-prior and uniform baselines, class-count requirements and separate final holdout before any model can be promoted.
      </section>

      <footer className="footer">
        <span>Data Recovery Core · DFM Dot Ledger v1 · browser-local only</span>
        <span>No hidden collection · no paid API · no trading or automated deployment</span>
      </footer>
    </div>
  );
}
