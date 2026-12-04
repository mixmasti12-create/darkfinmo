import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { buildOhlcvChartSeries, type OhlcvChartBar } from "../ohlcv-chart-data.mjs";

type Props = {
  bars: Array<{
    time: number;
    timestamp: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number | null;
  }>;
  symbol: string;
  exchange: string | null;
  sourceName: string;
  sourceReference: string;
  fileName: string;
  interval: string;
  adjustmentTreatment: string;
  rightsClaim: string;
  hasAppliedCorporateActions: boolean;
};

function numberLabel(value: number, maximumFractionDigits = 6) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits }).format(value);
}

function displayDate(value: string) {
  return value.replace("T", " ").replace(/\.000Z$/, " UTC").replace(/Z$/, " UTC");
}

function isDailyOrSlowerInterval(interval: string) {
  const value = interval.trim();
  return /^(?:\d+)?(?:d|day|days|w|wk|week|weeks|mo|month|months|y|year|years)$/i.test(value) ||
    /^(?:\d+)?M$/.test(value);
}

function sourceAxisLabel(value: string, interval: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/);
  if (!match) return value.slice(0, 19).replace("T", " ");
  if (isDailyOrSlowerInterval(interval)) return match[1];
  return match[1] + " " + match[2] + " " + match[3];
}

function safeSourceReference(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.toString();
  } catch {
    // A source reference may be a document ID or agreement clause rather than a URL.
  }
  return null;
}

export function OhlcvCandlestickChart({
  bars,
  symbol,
  exchange,
  sourceName,
  sourceReference,
  fileName,
  interval,
  adjustmentTreatment,
  rightsClaim,
  hasAppliedCorporateActions,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredBar, setHoveredBar] = useState<OhlcvChartBar | null>(null);
  const series = useMemo(() => {
    try {
      return { ...buildOhlcvChartSeries(bars), error: "" };
    } catch (error) {
      return {
        points: [] as OhlcvChartBar[],
        totalBars: Array.isArray(bars) ? bars.length : 0,
        truncated: false,
        error: error instanceof Error ? error.message : "The OHLCV data could not be charted."
      };
    }
  }, [bars]);
  const latestBar = series.points[series.points.length - 1] ?? null;
  const displayedBar = hoveredBar ?? latestBar;
  const volumeCount = series.points.filter((bar) => bar.volume !== null).length;

  useEffect(() => {
    const container = containerRef.current;
    const points = series.points;
    if (!container || points.length < 2) return;

    const themeRoot = container.closest(".trading-intelligence") ?? container;
    const styles = window.getComputedStyle(themeRoot);
    const css = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
    const background = css("--panel", "#11151f");
    const text = css("--text", "#c7cedb");
    const grid = css("--line", "#2b3241");
    const up = "#35ad91";
    const down = "#df737e";
    const sourceTimeLabels = new Map<number, string>(
      points.map((bar) => [Math.floor(bar.time / 1000), sourceAxisLabel(bar.timestamp, interval)])
    );
    const decimals = Math.min(8, Math.max(2, ...points.map((bar) => {
      const value = String(bar.close);
      return value.includes(".") ? value.split(".")[1].length : 0;
    })));

    const chart = createChart(container, {
      autoSize: true,
      height: 352,
      layout: {
        background: { type: ColorType.Solid, color: background },
        textColor: text,
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: grid },
        horzLines: { color: grid },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: grid, scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: {
        borderColor: grid,
        timeVisible: !isDailyOrSlowerInterval(interval),
        secondsVisible: false,
        rightOffset: 3,
        tickMarkFormatter: (time: Time) => {
          if (typeof time !== "number") return "";
          const sourceLabel = sourceTimeLabels.get(time);
          if (sourceLabel) return sourceLabel;
          const utc = new Date(time * 1000).toISOString();
          return isDailyOrSlowerInterval(interval) ? utc.slice(0, 10) : utc.slice(0, 16).replace("T", " ") + " UTC";
        },
      },
      localization: {
        locale: "en-IN",
        priceFormatter: (price: number) => numberLabel(price, decimals),
      },
    });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: down,
      borderUpColor: up,
      borderDownColor: down,
      wickUpColor: up,
      wickDownColor: down,
      priceFormat: { type: "price", precision: decimals, minMove: 10 ** -decimals },
    });
    candles.setData(points.map((bar) => ({
      time: Math.floor(bar.time / 1000) as UTCTimestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    })));

    const volumes = chart.addSeries(HistogramSeries, {
      priceScaleId: "volume",
      priceFormat: { type: "volume" },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumes.setData(points.flatMap((bar) => bar.volume === null ? [] : [{
      time: Math.floor(bar.time / 1000) as UTCTimestamp,
      value: bar.volume,
      color: bar.close >= bar.open ? "rgba(53,173,145,0.48)" : "rgba(223,115,126,0.48)",
    }]));
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      borderVisible: false,
    });
    chart.timeScale().fitContent();

    const byTimestamp = new Map<number, OhlcvChartBar>(
      points.map((bar) => [Math.floor(bar.time / 1000), bar])
    );
    const onCrosshairMove = (event: { time?: unknown }) => {
      setHoveredBar(typeof event.time === "number" ? byTimestamp.get(event.time) ?? null : null);
    };
    chart.subscribeCrosshairMove(onCrosshairMove);
    setHoveredBar(null);

    return () => {
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      chart.remove();
    };
  }, [series.points]);

  const rightsLabel = rightsClaim === "unknown_unverified"
    ? "Data-use rights not verified"
    : "User-declared rights · not independently verified";
  const sourceUrl = safeSourceReference(sourceReference);
  const hasChart = series.points.length >= 2 && !series.error;

  return (
    <section className="card ti-price-chart" aria-label="Imported OHLCV candlestick chart">
      <div className="ti-section-head">
        <div>
          <span className="eyebrow">Exact imported observations</span>
          <h2>{symbol}{exchange ? " · " + exchange : ""} price chart</h2>
          <p>Actual OHLC values from the selected browser-local dataset. No quote, candle or missing interval is generated.</p>
        </div>
        <span className="ti-tag ti-tag-warn">User-supplied / unverified</span>
      </div>
      {displayedBar ? (
        <div className="ti-price-chart-values" aria-live="polite">
          <span>{displayDate(displayedBar.timestamp)}</span>
          <span>O <strong>{numberLabel(displayedBar.open)}</strong></span>
          <span>H <strong>{numberLabel(displayedBar.high)}</strong></span>
          <span>L <strong>{numberLabel(displayedBar.low)}</strong></span>
          <span>C <strong>{numberLabel(displayedBar.close)}</strong></span>
          {displayedBar.volume !== null ? <span>Vol <strong>{numberLabel(displayedBar.volume, 0)}</strong></span> : null}
        </div>
      ) : null}
      {hasChart ? (
        <div className="ti-price-chart-canvas" ref={containerRef} role="region"
          aria-label={"Interactive candlestick chart with " + series.points.length + " OHLC observations for " + symbol}/>
      ) : (
        <div className="ti-empty">
          <strong>{series.error || "At least two valid bars are needed for a candlestick chart."}</strong>
          <p>The imported values remain available in the scanner and analysis tools. No price points were fabricated.</p>
        </div>
      )}
      <div className="ti-price-chart-meta">
        <span>{sourceName}</span>
        <span>{fileName}</span>
        <span>Interval: {interval.trim() || "not declared"}</span>
        <span>Corporate actions: {hasAppliedCorporateActions ? "user-supplied adjustments applied" : adjustmentTreatment.replaceAll("_", " ")}</span>
        <span>{rightsLabel}</span>
        <span>{volumeCount.toLocaleString("en-IN")} volume observations</span>
        <span>{series.points[0] ? displayDate(series.points[0].timestamp) : "—"} → {latestBar ? displayDate(latestBar.timestamp) : "—"}</span>
        <span>{series.points.length.toLocaleString("en-IN")} / {series.totalBars.toLocaleString("en-IN")} bars shown</span>
        {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer">Source reference</a> : null}
        {series.truncated ? <span>Large dataset: showing the latest 50,000 chronological bars.</span> : null}
      </div>
      <p className="ti-price-chart-attribution">
        TradingView Lightweight Charts™ · Copyright (c) 2025 TradingView, Inc. ·
        {" "}<a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">TradingView</a>
      </p>
    </section>
  );
}
