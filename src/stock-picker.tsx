import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { runWithTimeout } from "./async-operation-timeout.mjs";
import type { InstrumentReferenceRecord } from "../instrument-reference.mjs";
import "./stock-picker.css";

type Instrument = {
  instrumentId?: string | null;
  symbol: string;
  name: string;
  market: string;
  exchange: string;
  exchangeId: string | null;
  currency: string | null;
  assetClass: string;
  metadataStatus?: string;
  origin: "curated" | "local";
  searchFields: string[];
};

type InstrumentPayload = {
  items?: Array<{
    instrumentId?: string;
    symbol?: string;
    name?: string;
    market?: string;
    exchange?: string;
    exchangeId?: string | null;
    currency?: string | null;
    assetClass?: string;
    metadataStatus?: string;
  }>;
  count?: number;
  catalogStatus?: string;
};

type MarketFilter = "All" | "India" | "United States" | "Crypto";
type AssetFilter = "all" | "equity" | "etf" | "index" | "crypto";

const EXCHANGE_ID: Record<string, string> = {
  NSE: "nse-equity",
  BSE: "bse-equity",
  NASDAQ: "nasdaq-equity",
  NYSE: "nyse-equity",
  NYSE_ARCA: "nyse-arca-equities",
};

function marketForExchange(exchange: string, fallback = "Unknown"): string {
  const key = exchange.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (key === "NSE" || key === "BSE" || key.startsWith("NSE_") || key.startsWith("BSE_")) return "India";
  if (key.includes("NASDAQ") || key.includes("NYSE") || key === "ARCA") return "United States";
  if (key.includes("CRYPTO")) return "Crypto";
  return fallback;
}

function localInstrument(record: InstrumentReferenceRecord): Instrument {
  const exchangeId = EXCHANGE_ID[record.exchange] ?? null;
  const market = marketForExchange(record.exchange, "Unknown");
  const exchange = record.exchange === "NYSE_ARCA" ? "NYSE Arca" : record.exchange;
  return {
    instrumentId: exchangeId ? exchangeId + ":" + record.symbol : record.exchange + ":" + record.symbol,
    symbol: record.symbol,
    name: record.name ?? record.symbol,
    market,
    exchange,
    exchangeId,
    currency: market === "India" ? "INR" : market === "United States" ? "USD" : null,
    assetClass: record.assetClass ?? (record.isEtf ? "etf" : "equity"),
    metadataStatus: "user_supplied_reference_unverified",
    origin: "local",
    searchFields: [
      record.symbol, record.name ?? "", record.isin ?? "", record.series ?? "",
      record.scripCode ?? "", record.marketCategory ?? "", record.securityType ?? ""
    ],
  };
}

function catalogInstrument(item: NonNullable<InstrumentPayload["items"]>[number]): Instrument | null {
  if (!item.symbol || !item.name) return null;
  return {
    instrumentId: item.instrumentId,
    symbol: item.symbol,
    name: item.name,
    market: marketForExchange(item.exchangeId ?? item.exchange ?? "", item.market ?? "Unknown"),
    exchange: item.exchange ?? "Unknown",
    exchangeId: item.exchangeId ?? null,
    currency: item.currency ?? null,
    assetClass: item.assetClass ?? "equity",
    metadataStatus: item.metadataStatus ?? "unverified_reference",
    origin: "curated",
    searchFields: [item.symbol, item.name, item.market ?? "", item.exchange ?? "", item.assetClass ?? ""],
  };
}

export function StockPicker({
  localReferences,
  onSelect,
}: {
  localReferences: InstrumentReferenceRecord[];
  onSelect: (instrument: {
    symbol: string;
    name: string;
    exchange: string;
    exchangeId: string | null;
  }) => void;
}) {
  const [catalog, setCatalog] = useState<Instrument[]>([]);
  const [catalogCount, setCatalogCount] = useState(0);
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogStatus, setCatalogStatus] = useState("Loading the starter instrument catalogue…");
  const [selectionStatus, setSelectionStatus] = useState("");
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState<MarketFilter>("All");
  const [asset, setAsset] = useState<AssetFilter>("all");
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    async function loadCatalog() {
      try {
        const { response, payload } = await runWithTimeout(async () => {
          const response = await fetch("/api/v1/instruments", {
            cache: "no-store",
            signal: controller.signal,
            headers: { accept: "application/json" },
          });
          const payload: unknown = await response.json();
          return { response, payload };
        }, {
          timeoutMs: 20_000,
          errorMessage: "The starter instrument catalogue timed out after 20 seconds. Retry or use a local exchange import.",
          onTimeout: () => {
            timedOut = true;
            controller.abort();
          },
        });
        if (!active) return;
        if (!response.ok) throw new Error("The starter instrument catalogue is unavailable.");
        if (!payload || typeof payload !== "object" || !Array.isArray((payload as InstrumentPayload).items)) {
          throw new Error("The starter instrument catalogue returned an unsupported format.");
        }
        const value = payload as InstrumentPayload;
        const items = value.items ?? [];
        setCatalog(items.map(catalogInstrument).filter((item): item is Instrument => item !== null));
        setCatalogCount(Number.isInteger(value.count) ? Number(value.count) : items.length);
        setCatalogError("");
        setCatalogStatus("Starter catalogue ready. Listings are reference metadata only.");
      } catch (error) {
        if (!active || (controller.signal.aborted && !timedOut)) return;
        setCatalog([]);
        setCatalogCount(0);
        setCatalogError(error instanceof Error ? error.message : "Could not load the starter catalogue.");
        setCatalogStatus("Starter catalogue unavailable. Local imports can still be selected.");
      } finally {
        if (active) setCatalogLoading(false);
      }
    }
    void loadCatalog();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const instruments = useMemo(() => {
    const merged = new Map<string, Instrument>();
    for (const item of catalog) {
      const key = (item.exchangeId ?? item.exchange) + ":" + item.symbol.toUpperCase();
      merged.set(key, item);
    }
    for (const record of localReferences) {
      const item = localInstrument(record);
      const key = (item.exchangeId ?? item.exchange) + ":" + item.symbol.toUpperCase();
      merged.set(key, item);
    }
    return [...merged.values()];
  }, [catalog, localReferences]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return instruments
      .filter((item) => market === "All" || item.market === market)
      .filter((item) => asset === "all" || item.assetClass.toLowerCase() === asset)
      .filter((item) => !needle || [
        item.symbol, item.name, item.market, item.exchange, ...item.searchFields
      ].some((field) => field.toLowerCase().includes(needle)))
      .sort((a, b) => a.symbol.localeCompare(b.symbol))
      .slice(0, expanded ? 60 : 24);
  }, [asset, expanded, instruments, market, query]);

  const localCount = localReferences.length;
  return (
    <section className="sp-shell card" aria-labelledby="sp-title">
      <div className="sp-heading">
        <div>
          <div className="eyebrow">Instrument finder</div>
          <h2 id="sp-title">Choose a stock or asset</h2>
          <p>Find a symbol, company or exchange listing, then send it to Stock Intelligence.</p>
        </div>
        <span className="badge">{instruments.length.toLocaleString("en-IN")} references</span>
      </div>

      <div className="sp-controls">
        <label className="sp-search">
          Search symbol, company, ISIN or code
          <input
            aria-label="Find a stock or asset"
            value={query}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.currentTarget.value)}
            placeholder="e.g. RELIANCE, TCS, Apple, HDFCBANK…"
            autoComplete="off"
          />
        </label>
        <label className="sp-asset-filter">
          Asset type
          <select aria-label="Stock picker asset type" value={asset} onChange={(event) => setAsset(event.currentTarget.value as AssetFilter)}>
            <option value="all">All types</option>
            <option value="equity">Stocks</option>
            <option value="etf">ETFs</option>
            <option value="index">Indexes</option>
            <option value="crypto">Crypto</option>
          </select>
        </label>
      </div>

      <div className="sp-market-filters" role="group" aria-label="Filter instruments by market">
        {(["All", "India", "United States", "Crypto"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={market === value}
            className={market === value ? "active" : ""}
            onClick={() => setMarket(value)}
          >
            {value}
          </button>
        ))}
      </div>

      <div className="sp-results-heading">
        <strong>{catalogLoading && filtered.length === 0 ? "Loading starter list…" : filtered.length.toLocaleString("en-IN") + " shown"}</strong>
        <span>{catalogLoading ? localCount + " locally imported · starter list loading" : catalogCount + " built-in reference(s) · " + localCount + " locally imported"}</span>
      </div>
      <p className="sp-status" role="status" aria-live="polite" aria-atomic="true">{selectionStatus || catalogStatus}</p>

      {catalogError ? <p className="sp-warning" role="status">{catalogError} Local imports can still be selected.</p> : null}

      <div className="sp-grid">
        {filtered.map((item) => (
          <article className="sp-item" key={(item.exchangeId ?? item.exchange) + ":" + item.symbol}>
            <div className="sp-item-main">
              <div className="sp-symbol">{item.symbol}</div>
              <div className="sp-name">{item.name}</div>
              <div className="sp-meta">{item.exchange} · {item.market} · {item.currency ?? "Currency unconfirmed"}</div>
            </div>
            <div className="sp-item-footer">
              <span className={item.origin === "local" ? "sp-origin local" : "sp-origin"}>
                {item.origin === "local" ? "Local import" : "Starter list"} · unverified
              </span>
              <button type="button" className="btn" aria-label={"Use " + item.symbol + " in Stock Intelligence search"} onClick={() => {
                onSelect({
                  symbol: item.symbol, name: item.name, exchange: item.exchange, exchangeId: item.exchangeId
                });
                setSelectionStatus(item.symbol + " (" + item.exchange + ") selected. Run intelligence search above to check source coverage.");
              }}>
                Use in search
              </button>
            </div>
          </article>
        ))}
        {catalogLoading && filtered.length === 0 ? (
          <div className="sp-empty sp-loading">Loading the starter instrument catalogue…</div>
        ) : null}
        {!catalogLoading && filtered.length === 0 ? (
          <div className="sp-empty">No matching reference was found. Import an exchange directory below or search the name directly.</div>
        ) : null}
      </div>

      {instruments.length > filtered.length && filtered.length >= 24 && !expanded ? (
        <button className="btn sp-more" type="button" onClick={() => setExpanded(true)}>Show more instruments</button>
      ) : null}
      {expanded ? <button className="btn sp-more" type="button" onClick={() => setExpanded(false)}>Show fewer instruments</button> : null}

      <p className="sp-disclosure">
        The built-in list is a small starter catalogue, not every listed company. Imported exchange files stay in this browser only. All listings and rights are unverified; the picker has no prices or live quote feed. A locally imported symbol may still be unknown to the server-side research catalogue.
      </p>
    </section>
  );
}
