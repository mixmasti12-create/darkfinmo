function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function safePublicUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}

export function summarizeInstrumentIntelligence(data: Record<string, unknown>): string {
  const record = (value: unknown): Record<string, unknown> | null =>
    value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const textValue = (value: unknown, max = 240): string =>
    typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
  const numberValue = (value: unknown): string =>
    typeof value === "number" && Number.isFinite(value)
      ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value)
      : "";
  const resolution = record(data.resolution);
  const instrument = record(resolution?.instrument);
  const candidates = Array.isArray(resolution?.candidates) ? resolution.candidates.slice(0, 4) : [];
  const marketData = record(data.marketData);
  const marketSummary = record(marketData?.summary);
  const sample = record(marketSummary?.sample);
  const technical = record(marketSummary?.technicalIndicators);
  const modelResearch = record(marketSummary?.modelResearch);
  const metrics = record(marketSummary?.metrics);
  const chart = record(marketSummary?.chart);
  const fundamentals = record(data.fundamentals);
  const history = record(data.fiveYearHistory);
  const forecast = record(data.forecast);
  const filings = record(data.officialFilings);
  const scenarios = record(data.scenarios);
  const investmentPlan = record(data.investmentPlan);
  const parts: string[] = [];

  if (resolution) {
    parts.push("Instrument resolution: " + textValue(resolution.status, 80) + " (reference catalogue only; not proof of a current listing).");
    if (instrument) {
      parts.push("Resolved instrument: " + [
        textValue(instrument.symbol, 40),
        textValue(instrument.name, 120),
        textValue(instrument.exchange, 50),
        textValue(instrument.market, 50),
      ].filter(Boolean).join(" · "));
    } else if (candidates.length) {
      parts.push("Instrument candidates (not selected): " + candidates.flatMap((raw) => {
        const candidate = record(raw);
        return candidate ? [[textValue(candidate.symbol, 24), textValue(candidate.name, 70), textValue(candidate.exchange, 40)].filter(Boolean).join(" · ")] : [];
      }).join("; "));
    }
  }
  if (marketData) {
    parts.push("Historical data: " + textValue(marketData.status, 80) + " · " + textValue(marketData.provider, 80)
      + " · " + textValue(marketData.message, 220));
    if (marketSummary) {
      const metricNames = [
        ["windowReturnPct", "window return %"],
        ["dailyReturnStdDevPct", "daily volatility %"],
        ["maxDrawdownPct", "maximum drawdown %"],
        ["windowRangePct", "window range %"],
      ] as const;
      const metricText = metricNames.flatMap(([key, label]) => {
        const value = numberValue(metrics?.[key]);
        return value ? [label + " " + value] : [];
      });
      const latestDate = textValue(marketSummary.latestBarDate, 30) || textValue(sample?.windowEnd, 40);
      const bars = numberValue(sample?.barsAnalyzed);
      parts.push("Historical summary only: " + [
        latestDate ? "latest window/date " + latestDate : "",
        bars ? bars + " bars" : "",
        ...metricText,
        "raw candles and real-time quote not returned",
      ].filter(Boolean).join("; "));
      if (technical) {
        parts.push("Historical technical view: " + textValue(technical.status, 40) +
          " · trend=" + textValue(technical.trendState, 30) +
          " · SMA20 distance=" + numberValue(technical.movingAverage20DistancePct) + "%" +
          " · SMA50 distance=" + numberValue(technical.movingAverage50DistancePct) + "%" +
          " · RSI14=" + numberValue(technical.rsi14) + " (" + textValue(technical.rsi14State, 30) + ")" +
          " · MACD histogram/close=" + numberValue(technical.macdHistogramPctOfClose) + "%" +
          " (" + textValue(technical.macdState, 30) + ")");
      }
      if (chart && Array.isArray(chart.points)) {
        const chartRows = chart.points.slice(-48).map((raw) => record(raw))
          .filter((point): point is Record<string, unknown> => Boolean(point
            && isIsoDate(point.date)
            && typeof point.indexedClose === "number"
            && Number.isFinite(point.indexedClose)));
        if (chartRows.length > 1) {
          const values = chartRows.map((point) => point.indexedClose as number);
          const min = Math.min(...values);
          const max = Math.max(...values);
          const glyphs = "▁▂▃▄▅▆▇█";
          const span = Math.max(0.0001, max - min);
          const sparkline = values.map((value) => glyphs[Math.round(((value - min) / span) * 7)]).join("");
          parts.push("Weekly relative-price chart (first week rebased to 100): " + sparkline
            + " · " + textValue(chartRows[0].date, 20) + " → " + textValue(chartRows[chartRows.length - 1].date, 20)
            + " · latest index " + numberValue(values[values.length - 1])
            + ". Relative index only; not a current quote or exact price series.");
        }
      }
  if (forecast) {
    parts.push("Forecast: " + textValue(forecast.status, 80) + " · generated=" + String(forecast.generated === true)
      + " · validation=" + textValue(forecast.validationStatus, 60) + " · " + textValue(forecast.reason, 140));
    const horizons = Array.isArray(forecast.horizons) ? forecast.horizons.slice(0, 2) : [];
    for (const raw of horizons) {
      const horizon = record(raw);
      if (!horizon || horizon.generated !== true) continue;
      const pct = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? numberValue(value) + "%" : "n/a";
      parts.push("Experimental " + numberValue(horizon.horizonBars) + "-session historical distribution (" +
        numberValue(horizon.sampleCount) + " non-overlapping samples): UP " + pct(horizon.probabilityUpPct) +
        " / DOWN " + pct(horizon.probabilityDownPct) + " / FLAT " + pct(horizon.probabilityFlatPct) +
        "; median " + pct(horizon.medianReturnPct) + "; 5th–95th percentile " +
        pct(horizon.percentile5ReturnPct) + " to " + pct(horizon.percentile95ReturnPct) +
        "; evidence " + textValue(horizon.evidenceStrength, 40) + ".");
    }
  }
            if (modelResearch) {
        parts.push("Regime model: " + textValue(modelResearch.status, 44) +
          " · trial=" + textValue(modelResearch.selectionBiasAuditStatus, 32) +
          " · directional=disabled");
        const modelHorizons = Array.isArray(modelResearch.horizons) ? modelResearch.horizons.slice(0, 3) : [];
        for (const raw of modelHorizons) {
          const horizon = record(raw);
          if (!horizon) continue;
          const pct = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? numberValue(value) + "%" : "n/a";
          parts.push("Model " + numberValue(horizon.horizonBars) + "-session: " +
            textValue(horizon.stance, 12) + " · UP " + pct(horizon.probabilityUpPct) +
            "/DOWN " + pct(horizon.probabilityDownPct) + "/HOLD " + pct(horizon.probabilityFlatPct) +
            " · n=" + numberValue(horizon.sampleCount) +
            " · " + textValue(horizon.decisionEligibilityStatus, 40));
        }
      }
    }
  }
  if (history) parts.push("Five-year raw history: " + textValue(history.status, 80) + " · " + textValue(history.message, 180));
  if (fundamentals) parts.push("Issuer fundamentals: " + textValue(fundamentals.status, 80) + " · " + textValue(fundamentals.message, 180));
  if (filings) {
    parts.push("Official filing guide: " + textValue(filings.status, 80) + " · " + textValue(filings.exchange, 80)
      + (Array.isArray(filings.links) ? " · " + filings.links.slice(0, 3).flatMap((raw) => {
        const link = record(raw);
        const url = safePublicUrl(link?.url);
        const label = textValue(link?.label, 80);
        return url && label ? [label + " " + url] : [];
      }).join("; ") : ""));
  }
  if (scenarios) parts.push("Scenario modelling: " + textValue(scenarios.status, 80) + " · " + textValue(scenarios.message, 140));
  if (investmentPlan) parts.push("Investment plan: " + textValue(investmentPlan.status, 80) + " · " + textValue(investmentPlan.message, 140));
  const nextStep = textValue(data.nextStep, 220);
  if (nextStep) parts.push("Recommended next evidence step: " + nextStep);
  return parts.join("\n").slice(0, 2_200);
}
