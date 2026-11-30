import { useEffect, useMemo, useRef, useState } from "react";
import {
  assessDataRecoveryAgents,
  createDotRecord,
  deduplicateDotRecords,
  exportMinuteBarsCsv,
  exportKrakenHistoricalOhlcCsv,
  normalizeKrakenOhlcResponse,
  normalizeKrakenHistoricalTradesResponse,
  KRAKEN_API_GUIDE,
  KRAKEN_HISTORICAL_ARCHIVE_DOCS,
  KRAKEN_PUBLIC_REST_OHLC_DOCS,
  KRAKEN_PUBLIC_REST_OHLC_URL,
  KRAKEN_PUBLIC_REST_TRADES_DOCS,
  KRAKEN_PUBLIC_REST_TRADES_URL,
  KRAKEN_PUBLIC_WS_DOCS,
  KRAKEN_PUBLIC_WS_URL,
  KRAKEN_TERMS_URL,
  DATA_RECOVERY_LIMITS,
  DATA_RECOVERY_SUPPORTED_INTERVALS,
  type DataRecoveryDotRecord,
  type DataRecoveryHistoricalCandle,
  type DataRecoveryHistoricalTrade,
} from "../data-recovery-core.mjs";
import {
  listDataRecoveryDots,
  listDataRecoveryHistoricalCandles,
  listDataRecoveryHistoricalTrades,
  getDataRecoveryHistoricalTradeCursor,
  clearDataRecoveryHistoricalTradesForSymbol,
  saveDataRecoveryDots,
  saveDataRecoveryHistoricalCandles,
  saveDataRecoveryHistoricalTradePage,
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
  const [historicalCandles, setHistoricalCandles] = useState<DataRecoveryHistoricalCandle[]>([]);
  const [historicalTrades, setHistoricalTrades] = useState<DataRecoveryHistoricalTrade[]>([]);
  const [tradeCursors, setTradeCursors] = useState<Record<string, any>>({});
  const [tradeHistoryBusy, setTradeHistoryBusy] = useState(false);
  const [tradeHistoryStatus, setTradeHistoryStatus] = useState("No historical trades recovered yet. Begin from the earliest available timestamp.");
  const [tradeHistoryError, setTradeHistoryError] = useState("");
  const [historySymbol, setHistorySymbol] = useState<"BTC/USD" | "ETH/USD">("BTC/USD");
  const [historyInterval, setHistoryInterval] = useState(60);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyStatus, setHistoryStatus] = useState("No historical Kraken candles have been backfilled in this browser yet.");
  const [historyError, setHistoryError] = useState("");
  const [rejectedCount, setRejectedCount] = useState(0);
  const [lastMessageAt, setLastMessageAt] = useState<string | null>(null);
  const [storeReady, setStoreReady] = useState(false);
  const [storeStatus, setStoreStatus] = useState("Loading browser-local observation ledger…");
  const [storeError, setStoreError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [notice, setNotice] = useState("No market data is collected until you accept the displayed personal-research scope and explicitly start a historical backfill or live stream.");
  const socketRef = useRef<WebSocket | null>(null);
  const recordsRef = useRef<DataRecoveryDotRecord[]>([]);
  const processingRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const lastRestRequestAtRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void Promise.all([
      listDataRecoveryDots(DATA_RECOVERY_LIMITS.maximumStoredRecords),
      listDataRecoveryHistoricalCandles(DATA_RECOVERY_LIMITS.maximumHistoricalCandles),
      listDataRecoveryHistoricalTrades(DATA_RECOVERY_LIMITS.maximumHistoricalTrades),
      getDataRecoveryHistoricalTradeCursor("BTC/USD"),
      getDataRecoveryHistoricalTradeCursor("ETH/USD"),
    ])
      .then(([saved, savedHistory, savedTrades, btcCursor, ethCursor]) => {
        if (!active) return;
        const normalized = deduplicateDotRecords(saved).records as DataRecoveryDotRecord[];
        recordsRef.current = normalized;
        setRecords(normalized);
        setHistoricalCandles(savedHistory as DataRecoveryHistoricalCandle[]);
        setHistoricalTrades(savedTrades as DataRecoveryHistoricalTrade[]);
        setTradeCursors({ "BTC/USD": btcCursor, "ETH/USD": ethCursor });
        setStoreReady(true);
        setStoreStatus(normalized.length + " live observation(s), " + savedHistory.length + " OHLC candle(s), and " + savedTrades.length + " historical trade(s) loaded from this browser.");
      })
      .catch((error) => {
        if (!active) return;
        setStoreError(error instanceof Error ? error.message : "The browser-local ledger could not be loaded.");
        setStoreStatus("Local storage is not ready. Live capture and historical backfill remain disabled until the ledger can be opened.");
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
    historicalCandleCount: historicalCandles.length,
    historicalTradeCount: historicalTrades.length,
  }), [records, connectionStatus, rejectedCount, historicalCandles.length, historicalTrades.length]);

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

  const selectedHistoryCandles = useMemo(() => historicalCandles.filter((candle) =>
    candle.symbol === historySymbol && candle.intervalMinutes === historyInterval
  ), [historicalCandles, historySymbol, historyInterval]);
  const selectedHistoricalTrades = useMemo(() => historicalTrades.filter((trade) =>
    trade.symbol === historySymbol
  ), [historicalTrades, historySymbol]);
  const selectedTradeCursor = tradeCursors[historySymbol] ?? {
    symbol: historySymbol,
    nextCursor: "0",
    pagesCompleted: 0,
    storedTrades: 0,
    lastUpdatedAt: null,
    caughtUpAt: null,
  };
  const historicalTradeExport = useMemo(() =>
    selectedHistoricalTrades.length ? exportMinuteBarsCsv(selectedHistoricalTrades) : null,
    [selectedHistoricalTrades]
  );
  const historyExportResult = useMemo(() =>
    selectedHistoryCandles.length ? exportKrakenHistoricalOhlcCsv(selectedHistoryCandles) : null,
    [selectedHistoryCandles]
  );

  async function fetchHistoricalOhlc() {
    if (!storeReady || !consentAccepted || historyBusy) return;
    setHistoryBusy(true);
    setHistoryError("");
    setNotice("Preparing a user-triggered public REST OHLC backfill. No API key or private account endpoint is used.");
    try {
      const elapsed = Date.now() - lastRestRequestAtRef.current;
      if (elapsed < 1_100) {
        await new Promise<void>((resolve) => { window.setTimeout(resolve, 1_100 - elapsed); });
      }
      const pair = historySymbol === "BTC/USD" ? "XBTUSD" : "ETHUSD";
      const params = new URLSearchParams({
        pair,
        assetVersion: "1",
        interval: String(historyInterval),
      });
      const endpoint = KRAKEN_PUBLIC_REST_OHLC_URL + "?" + params.toString();
      const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(15_000) : undefined;
      lastRestRequestAtRef.current = Date.now();
      const response = await fetch(endpoint, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        headers: { accept: "application/json" },
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) {
        throw new Error("Kraken public OHLC returned HTTP " + response.status + ". Try again later; no other provider will be contacted automatically.");
      }
      const payload = await response.json() as unknown;
      const normalized = await normalizeKrakenOhlcResponse(payload, {
        symbol: historySymbol,
        intervalMinutes: historyInterval,
      });
      const saved = await saveDataRecoveryHistoricalCandles(normalized.candles);
      const refreshed = await listDataRecoveryHistoricalCandles(DATA_RECOVERY_LIMITS.maximumHistoricalCandles);
      if (!mountedRef.current) return;
      setHistoricalCandles(refreshed as DataRecoveryHistoricalCandle[]);
      setHistoryStatus(
        "Stored " + normalized.committedRows.toLocaleString("en-IN") + " committed candle(s) for " + historySymbol + " at the selected interval. " +
        normalized.excludedOpenCandleRows + " current open candle was excluded. " +
        saved.revised.toLocaleString("en-IN") + " existing candle(s) received a corrected source revision."
      );
      setNotice("Historical backfill completed. The saved candles remain local to this browser and can be exported for Forecast Intelligence.");
    } catch (error) {
      if (mountedRef.current) {
        setHistoryError(error instanceof Error ? error.message : "Historical OHLC backfill failed.");
        setHistoryStatus("No new historical records were accepted. Check the provider status and retry manually.");
      }
    } finally {
      if (mountedRef.current) setHistoryBusy(false);
    }
  }

  function exportHistoricalForForecast() {
    if (!historyExportResult || historyExportResult.rows < 2) return;
    downloadCsv(
      "darkfinmo-kraken-" + historySymbol.replace("/", "-") + "-" + historyInterval + "m-history.csv",
      historyExportResult.csv
    );
    setNotice(
      "Exported " + historyExportResult.rows.toLocaleString("en-IN") +
      " committed historical candles at the selected interval. The endpoint provides at most 720 response rows; the open candle is excluded."
    );
  }

  async function recoverHistoricalTradePages() {
    if (!storeReady || !consentAccepted || tradeHistoryBusy) return;
    setTradeHistoryBusy(true);
    setTradeHistoryError("");
    let cursor = String(selectedTradeCursor.nextCursor || "0");
    let pagesWithTrades = 0;
    let savedTrades = 0;
    let requestsMade = 0;
    let reachedCurrentEdge = false;
    try {
      for (let page = 0; page < DATA_RECOVERY_LIMITS.maximumTradePagesPerSession; page += 1) {
        const elapsed = Date.now() - lastRestRequestAtRef.current;
        if (elapsed < 1_100) {
          await new Promise<void>((resolve) => { window.setTimeout(resolve, 1_100 - elapsed); });
        }
        const requestedCursor = cursor;
        const pair = historySymbol === "BTC/USD" ? "XBTUSD" : "ETHUSD";
        const params = new URLSearchParams({
          pair,
          count: "1000",
          since: requestedCursor,
          assetVersion: "1",
        });
        lastRestRequestAtRef.current = Date.now();
        requestsMade += 1;
        setTradeHistoryStatus(
          "Requesting historical page " + (page + 1) + " of " +
          DATA_RECOVERY_LIMITS.maximumTradePagesPerSession + " for " + historySymbol +
          ". Saved cursor: " + requestedCursor + "."
        );
        const endpoint = KRAKEN_PUBLIC_REST_TRADES_URL + "?" + params.toString();
        const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(15_000) : undefined;
        const response = await fetch(endpoint, {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          headers: { accept: "application/json" },
          ...(signal ? { signal } : {}),
        });
        if (!response.ok) {
          throw new Error("Kraken public Trades returned HTTP " + response.status + ". The saved cursor was not advanced.");
        }
        const payload = await response.json() as unknown;
        const normalized = await normalizeKrakenHistoricalTradesResponse(payload, {
          symbol: historySymbol,
          pageCursor: requestedCursor,
        });
        const saved = await saveDataRecoveryHistoricalTradePage(
          historySymbol,
          normalized.trades,
          normalized.nextCursor,
          requestedCursor
        );
        cursor = saved.nextCursor;
        savedTrades += saved.saved;
        if (normalized.receivedRows > 0) pagesWithTrades += 1;
        const [allTrades, newCursor] = await Promise.all([
          listDataRecoveryHistoricalTrades(DATA_RECOVERY_LIMITS.maximumHistoricalTrades),
          getDataRecoveryHistoricalTradeCursor(historySymbol),
        ]);
        if (!mountedRef.current) return;
        setHistoricalTrades(allTrades as DataRecoveryHistoricalTrade[]);
        setTradeCursors((prior) => ({ ...prior, [historySymbol]: newCursor }));
        if (normalized.receivedRows === 0) {
          reachedCurrentEdge = true;
          break;
        }
        if (!normalized.cursorAdvanced) {
          throw new Error("The provider did not advance the historical cursor. Recovery stopped to avoid duplicates.");
        }
      }
      if (!mountedRef.current) return;
      if (reachedCurrentEdge) {
        setTradeHistoryStatus(
          "Caught up to the current Kraken history boundary. " + savedTrades.toLocaleString("en-IN") +
          " new historical trade(s) saved in " + requestsMade + " request(s). Resume later to check for newer trades."
        );
      } else {
        setTradeHistoryStatus(
          savedTrades.toLocaleString("en-IN") + " new historical trade(s) saved across " +
          pagesWithTrades + " non-empty page(s). Cursor saved. Click Resume to continue from the next page."
        );
      }
      setNotice(
        "Historical recovery saved " + savedTrades.toLocaleString("en-IN") +
        " new Kraken trade(s). Data remains in this browser; the next batch starts from the saved cursor."
      );
    } catch (error) {
      if (mountedRef.current) {
        setTradeHistoryError(error instanceof Error ? error.message : "Historical Trades recovery failed.");
        setTradeHistoryStatus("Recovery stopped. The last successfully committed page and cursor remain saved locally.");
      }
    } finally {
      if (mountedRef.current) setTradeHistoryBusy(false);
    }
  }

  async function clearArchivedHistoricalTrades() {
    if (!selectedHistoricalTrades.length) return;
    setTradeHistoryError("");
    try {
      const deleted = await clearDataRecoveryHistoricalTradesForSymbol(historySymbol);
      const remaining = await listDataRecoveryHistoricalTrades(DATA_RECOVERY_LIMITS.maximumHistoricalTrades);
      if (!mountedRef.current) return;
      setHistoricalTrades(remaining as DataRecoveryHistoricalTrade[]);
      setTradeHistoryStatus(
        "Cleared " + deleted.toLocaleString("en-IN") +
        " local " + historySymbol + " trade row(s). The saved pagination cursor was preserved at " +
        String(selectedTradeCursor.nextCursor || "0") +
        ". Export a JSON backup before using this control; backup files are not automatically merged."
      );
    } catch (error) {
      setTradeHistoryError(error instanceof Error ? error.message : "The local historical trade rows could not be cleared.");
    }
  }

  function exportHistoricalTradesForForecast() {
    if (!historicalTradeExport || historicalTradeExport.bars.length < 2) return;
    downloadCsv(
      "darkfinmo-kraken-" + historySymbol.replace("/", "-") + "-historical-trades-ohlcv.csv",
      historicalTradeExport.csv
    );
    setNotice(
      "Exported " + historicalTradeExport.bars.length.toLocaleString("en-IN") +
      " one-minute bars derived from " + selectedHistoricalTrades.length.toLocaleString("en-IN") +
      " provider time-and-sales rows. No missing intervals were created."
    );
  }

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
        <strong>Personal research only.</strong> This collector is local to this browser and is not a public data service. Kraken's public WebSocket and OHLC market-data endpoints do not require an API key, but the provider's usage terms still apply. Do not use this path for shared or commercial display, redistribution or third-party access without written permission. It does not collect NSE/BSE website content or bypass access controls. Dot hashes are local fingerprints, not provider signatures or proof of authenticity.
        <div className="dr-source-links">
          <a href={KRAKEN_PUBLIC_WS_DOCS} target="_blank" rel="noopener noreferrer">Kraken trade-feed documentation</a>
          <a href={KRAKEN_PUBLIC_REST_OHLC_DOCS} target="_blank" rel="noopener noreferrer">Kraken public OHLC documentation</a>
          <a href={KRAKEN_PUBLIC_REST_TRADES_DOCS} target="_blank" rel="noopener noreferrer">Kraken historical Trades documentation</a>
          <a href={KRAKEN_HISTORICAL_ARCHIVE_DOCS} target="_blank" rel="noopener noreferrer">Kraken historical OHLCVT archives</a>
          <a href={KRAKEN_API_GUIDE} target="_blank" rel="noopener noreferrer">Kraken API use guidance</a>
          <a href={KRAKEN_TERMS_URL} target="_blank" rel="noopener noreferrer">Kraken terms</a>
        </div>
      </section>

      <section className="card dr-control-card dr-trades-history-card" aria-labelledby="dr-trades-history-title">
        <div className="cardhead">
          <div>
            <h2 id="dr-trades-history-title">Historical time-and-sales recovery</h2>
            <p className="tiny muted">Public REST · no API key · up to 1,000 trades per request · three requests per click</p>
          </div>
          <span className="badge">Resumable cursor</span>
        </div>
        <div className="dr-history-form">
          <label>
            Market
            <select value={historySymbol} onChange={(event) => setHistorySymbol(event.currentTarget.value as "BTC/USD" | "ETH/USD")} disabled={historyBusy || tradeHistoryBusy}>
              <option value="BTC/USD">BTC/USD · Kraken</option>
              <option value="ETH/USD">ETH/USD · Kraken</option>
            </select>
          </label>
          <div className="dr-trade-cursor">
            <span>Saved pagination cursor</span>
            <code>{String(selectedTradeCursor.nextCursor || "0")}</code>
          </div>
        </div>
        <div className="dr-actions">
          <button className="btn primary" type="button" onClick={() => void recoverHistoricalTradePages()} disabled={!storeReady || !consentAccepted || tradeHistoryBusy || selectedHistoricalTrades.length >= DATA_RECOVERY_LIMITS.maximumHistoricalTrades}>
            {tradeHistoryBusy ? "Recovering historical trades…" : selectedTradeCursor.nextCursor === "0" ? "Begin from earliest available trade" : "Resume historical recovery"}
          </button>
          <button className="btn" type="button" onClick={exportHistoricalTradesForForecast} disabled={!historicalTradeExport || historicalTradeExport.bars.length < 2}>
            Export recovered trades as one-minute OHLCV
          </button>
          <button className="btn ghost" type="button" onClick={() => downloadJson("darkfinmo-kraken-historical-trades.json", { schemaVersion: 1, exportedAt: new Date().toISOString(), usageScope: "personal_research_only", source: "Kraken Spot public REST Trades", providerTradeIdAvailable: selectedHistoricalTrades.some((trade) => trade.providerTradeId !== null), trades: selectedHistoricalTrades, cursor: selectedTradeCursor })} disabled={!selectedHistoricalTrades.length}>
            Backup historical trades JSON
          </button>
          <button className="btn ghost" type="button" onClick={() => void clearArchivedHistoricalTrades()} disabled={!selectedHistoricalTrades.length || tradeHistoryBusy}>
            Clear saved tick rows (keep cursor)
          </button>
        </div>
        <p className="dr-status" role="status" aria-live="polite">{tradeHistoryStatus}</p>
        {tradeHistoryError ? <p className="dr-error" role="alert">{tradeHistoryError}</p> : null}
        <p className="tiny muted">
          Stored for {historySymbol}: {selectedHistoricalTrades.length.toLocaleString("en-IN")} trade(s) · {Number(selectedTradeCursor.pagesCompleted || 0).toLocaleString("en-IN")} page(s) completed ·
          {selectedTradeCursor.lastUpdatedAt ? " last updated " + displayDate(selectedTradeCursor.lastUpdatedAt) : " not yet started"}.
          Each press makes at most three requests with over one second between them. Browser-local retention is capped at 100,000 historical trades; active markets may need many batches and the cap can prevent complete recovery. Kraken's current seven-field rows include a provider trade ID; older six-field responses remain supported and are explicitly marked when the ID is absent.
        </p>
      </section>

      <section className="card dr-control-card dr-history-card" aria-labelledby="dr-history-title">
        <div className="cardhead">
          <div>
            <h2 id="dr-history-title">Historical OHLC backfill</h2>
            <p className="tiny muted">One public request per click · no API key · at most 720 response rows per pair and interval (the open candle is excluded)</p>
          </div>
          <span className="badge">Public REST · bounded</span>
        </div>
        <div className="dr-history-form">
          <label>
            Market
            <select value={historySymbol} onChange={(event) => setHistorySymbol(event.currentTarget.value as "BTC/USD" | "ETH/USD")} disabled={historyBusy}>
              <option value="BTC/USD">BTC/USD · Kraken</option>
              <option value="ETH/USD">ETH/USD · Kraken</option>
            </select>
          </label>
          <label>
            Candle interval
            <select value={String(historyInterval)} onChange={(event) => setHistoryInterval(Number(event.currentTarget.value))} disabled={historyBusy}>
              {DATA_RECOVERY_SUPPORTED_INTERVALS.map((value) => (
                <option key={value} value={String(value)}>
                  {value < 60 ? value + " minute(s)" : value === 60 ? "1 hour" : value === 240 ? "4 hours" : value === 1440 ? "1 day" : value === 10080 ? "1 week" : value === 21600 ? "15 days" : value + " minutes"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="dr-actions">
          <button className="btn primary" type="button" onClick={() => void fetchHistoricalOhlc()} disabled={!storeReady || !consentAccepted || historyBusy}>
            {historyBusy ? "Retrieving historical candles…" : "Fetch latest committed candles"}
          </button>
          <button className="btn" type="button" onClick={exportHistoricalForForecast} disabled={!historyExportResult || historyExportResult.rows < 2}>
            Export historical OHLC for Forecast Intelligence
          </button>
        </div>
        <p className="dr-status" role="status" aria-live="polite">{historyStatus}</p>
        {historyError ? <p className="dr-error" role="alert">{historyError}</p> : null}
        <p className="tiny muted">
          Stored for this selection: {selectedHistoryCandles.length.toLocaleString("en-IN")} committed candle(s).
          {historyExportResult ? " Coverage: " + displayDate(historyExportResult.firstTimestamp) + " → " + displayDate(historyExportResult.lastTimestamp) + "." : ""}
          {" "}Kraken's endpoint cannot retrieve older candles beyond its latest 720 entries. For deeper history, the official OHLCVT archive is linked above; it requires a manual download and extraction.
        </p>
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
          I will use this only for my personal research in this browser, will not share or redistribute the data, have reviewed the provider's current terms, and have obtained any written permission required for this third-party interface.
        </label>
        <div className="dr-actions">
          <button className="btn primary" type="button" onClick={startStream} disabled={!storeReady || !consentAccepted || connectionStatus === "connected" || connectionStatus === "connecting"}>Start public capture</button>
          <button className="btn" type="button" onClick={stopStream} disabled={connectionStatus !== "connected" && connectionStatus !== "connecting"}>Pause capture</button>
          <button className="btn" type="button" onClick={exportForForecast} disabled={!canExport}>Export OHLCV for Forecast Intelligence</button>
          <button className="btn ghost" type="button" onClick={() => downloadJson("darkfinmo-dot-ledger.json", { schemaVersion: 1, exportedAt: new Date().toISOString(), usageScope: "personal_research_only", liveSource: "Kraken Spot public trade feed", historicalSources: ["Kraken Spot public REST OHLC", "Kraken Spot public REST Trades"], observations: records, historicalCandles, historicalTrades, tradeCursors })} disabled={!records.length && !historicalCandles.length && !historicalTrades.length}>Backup Dot Ledger JSON</button>
        </div>
        <p className="dr-status" role="status" aria-live="polite">{notice}</p>
        {connectionError ? <p className="dr-error" role="alert">{connectionError}</p> : null}
        <p className="tiny muted">Last WebSocket message: {displayDate(lastMessageAt)} · Last accepted provider trade: {displayDate(agentReport.latestSourceTimestamp)} · Retrieved by this browser: {displayDate(agentReport.latestReceivedAt)}</p>
      </section>

      <section className="grid stats dr-stats">
        <article className="card"><span className="dr-metric-label">Saved observations</span><strong>{agentReport.observations.toLocaleString("en-IN")}</strong><small>Browser-local dot ledger</small></article>
        <article className="card"><span className="dr-metric-label">One-minute live bars</span><strong>{agentReport.minuteBars.toLocaleString("en-IN")}</strong><small>No gap filling or interpolation</small></article>
        <article className="card"><span className="dr-metric-label">Historical candles</span><strong>{agentReport.historicalCandleCount.toLocaleString("en-IN")}</strong><small>Separate provider OHLC history</small></article>
        <article className="card"><span className="dr-metric-label">Historical trades</span><strong>{agentReport.historicalTradeCount.toLocaleString("en-IN")}</strong><small>Resumable time-and-sales pages</small></article>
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

      <section className="card dr-ledger-card dr-trades-ledger-card">
        <div className="cardhead">
          <div><h2>Historical time-and-sales ledger</h2><p className="tiny muted">Provider timestamps remain separate from local retrieval times. The current API returns provider trade IDs; older rows without an ID are explicitly marked.</p></div>
          <span className="badge">{selectedHistoricalTrades.length.toLocaleString("en-IN")} stored</span>
        </div>
        {selectedHistoricalTrades.length ? (
          <div className="tablewrap">
            <table className="dr-ledger-table">
              <thead><tr><th>Dot ID</th><th>Provider trade ID</th><th>Instrument</th><th>Side</th><th>Price</th><th>Quantity</th><th>Provider time</th><th>Retrieved</th></tr></thead>
              <tbody>
                {[...selectedHistoricalTrades].sort((left, right) => right.sourceTimestampNanoseconds.localeCompare(left.sourceTimestampNanoseconds)).slice(0, 15).map((trade) => (
                  <tr key={trade.identityKey}>
                    <td><code title={trade.contentHash}>{trade.dotId.slice(0, 23)}…</code></td>
                    <td>{trade.providerTradeId ?? "Not supplied"}</td>
                    <td>{trade.symbol} · {trade.exchange}</td>
                    <td>{trade.side}</td>
                    <td>{formatPrice(trade.price)}</td>
                    <td>{trade.quantity}</td>
                    <td>{displayDate(trade.sourceTimestamp)}</td>
                    <td>{displayDate(trade.retrievedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No historical time-and-sales rows have been saved for {historySymbol}.</div>}
      </section>

      <section className="card dr-ledger-card dr-history-ledger-card">
        <div className="cardhead">
          <div><h2>Historical candle ledger</h2><p className="tiny muted">Provider interval-start timestamps and browser receipt times. Each committed candle is stored separately from live trades.</p></div>
          <span className="badge">{selectedHistoryCandles.length.toLocaleString("en-IN")} selected</span>
        </div>
        {selectedHistoryCandles.length ? (
          <div className="tablewrap">
            <table className="dr-ledger-table">
              <thead><tr><th>Dot ID</th><th>Instrument / interval</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th><th>Provider candle time</th><th>Retrieved</th></tr></thead>
              <tbody>
                {[...selectedHistoryCandles].sort((left, right) => right.sourceTimestamp.localeCompare(left.sourceTimestamp)).slice(0, 15).map((candle) => (
                  <tr key={candle.identityKey}>
                    <td><code title={candle.contentHash}>{candle.dotId.slice(0, 23)}…</code></td>
                    <td>{candle.symbol} · {candle.intervalMinutes} min</td>
                    <td>{formatPrice(candle.open)}</td>
                    <td>{formatPrice(candle.high)}</td>
                    <td>{formatPrice(candle.low)}</td>
                    <td>{formatPrice(candle.close)}</td>
                    <td>{candle.volume}</td>
                    <td>{displayDate(candle.sourceTimestamp)}</td>
                    <td>{displayDate(candle.retrievedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">No historical candles are saved for this selected market and interval.</div>}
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
