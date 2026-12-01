import { parseCsv } from "./tabular-csv.js";

export const TRADING_ENGINE_VERSION = "1.0.0";
export const TRADING_LIMITS = Object.freeze({
  maxCsvBytes: 2 * 1024 * 1024,
  maxRows: 100_000,
  maxReplays: 100_000,
  minBacktestBars: 30,
  maxDefaultHoldBars: 30,
});
export const STRATEGIES = Object.freeze([
  { id: "breakout_20d", label: "20-bar high breakout", lookback: 21 },
  { id: "ma20_reclaim", label: "20-bar moving-average reclaim", lookback: 22 },
  { id: "oversold_bounce", label: "RSI oversold bounce", lookback: 16 },
  { id: "bull_flag", label: "Bull-flag consolidation", lookback: 15 },
  { id: "opening_range_breakout", label: "Opening-range breakout", lookback: 4 },
]);

function fail(message) {
  throw new Error(message);
}

function nonNegativeBps(value, field, fallback) {
  const number = Number(value ?? fallback);
  if (!Number.isFinite(number) || number < 0 || number > 10_000) {
    fail(field + " must be between 0 and 10,000 basis points.");
  }
  return number;
}

function finiteNumber(value, field, options = {}) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(number) || (options.allowZero ? number < 0 : number <= 0)) {
    fail("The " + field + " value must be " + (options.allowZero ? "a non-negative number." : "a positive number."));
  }
  return number;
}

function headerIndex(headers, aliases, required = true) {
  const normalized = headers.map((header) => String(header).trim().toLowerCase().replace(/[\s_-]+/g, ""));
  const index = normalized.findIndex((header) => aliases.includes(header));
  if (index < 0 && required) fail("CSV is missing a required column: " + aliases[0] + ".");
  return index;
}

function parseTimestamp(value) {
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const time = Date.parse(raw + "T00:00:00.000Z");
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== raw) {
      fail("A CSV date is invalid: " + raw);
    }
    return { time, sessionDate: raw };
  }
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    fail("Date-times must include an explicit timezone, such as Z or +05:30.");
  }
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) fail("A CSV timestamp is invalid: " + raw);
  return { time, sessionDate: raw.slice(0, 10) };
}

export function getInstrumentKey(symbol, exchange = null) {
  const normalizedSymbol = String(symbol ?? "").trim().toUpperCase();
  const normalizedExchange = typeof exchange === "string" ? exchange.trim().toUpperCase() || null : null;
  return JSON.stringify([normalizedSymbol, normalizedExchange]);
}

export function parseOhlcvCsv(text, options = {}) {
  if (typeof text !== "string" || !text.trim()) fail("Choose a non-empty OHLCV CSV file.");
  if (new TextEncoder().encode(text).byteLength > TRADING_LIMITS.maxCsvBytes) fail("The CSV exceeds the 2 MiB Trading Intelligence import limit.");
  const parsed = parseCsv(text, {
    maxRows: TRADING_LIMITS.maxRows,
    maxColumns: 20,
    maxCells: TRADING_LIMITS.maxRows * 20,
  });
  const headers = parsed.headers;
  const timeIndex = headerIndex(headers, ["timestamp", "datetime", "date", "time"]);
  const openIndex = headerIndex(headers, ["open", "o"]);
  const highIndex = headerIndex(headers, ["high", "h"]);
  const lowIndex = headerIndex(headers, ["low", "l"]);
  const closeIndex = headerIndex(headers, ["close", "adjclose", "c"]);
  const volumeIndex = headerIndex(headers, ["volume", "vol", "v"], false);
  const symbolIndex = headerIndex(headers, ["symbol", "ticker", "instrument"], false);
  const exchangeIndex = headerIndex(headers, ["exchange", "market"], false);
  const defaultSymbol = typeof options.defaultSymbol === "string" && options.defaultSymbol.trim()
    ? options.defaultSymbol.trim().toUpperCase()
    : "IMPORTED";
  const defaultExchange = typeof options.defaultExchange === "string"
    ? options.defaultExchange.trim().toUpperCase() || null
    : null;
  if (defaultExchange && (
    defaultExchange.length > 32 ||
    !/^[A-Z0-9][A-Z0-9 .:_&-]{0,31}$/.test(defaultExchange)
  )) {
    fail("The declared default exchange is invalid.");
  }

  if (!parsed.rows.length) fail("The CSV contains a header but no data rows.");
  const lastTimeByInstrument = new Map();
  const bars = parsed.rows.map((row, rowIndex) => {
    const symbol = symbolIndex >= 0
      ? String(row[symbolIndex] ?? "").trim().toUpperCase()
      : defaultSymbol;
    if (!/^[A-Z0-9][A-Z0-9 .:_&-]{0,31}$/.test(symbol)) {
      fail("Invalid or missing instrument symbol on CSV row " + (rowIndex + 2) + ".");
    }
    const exchange = exchangeIndex >= 0
      ? String(row[exchangeIndex] ?? "").trim().toUpperCase() || null
      : defaultExchange;
    const instrumentKey = getInstrumentKey(symbol, exchange);
    const stamp = parseTimestamp(row[timeIndex]);
    const previousTime = lastTimeByInstrument.get(instrumentKey);
    if (previousTime !== undefined && stamp.time <= previousTime) {
      fail("Timestamps must be strictly increasing for each symbol and exchange. Check CSV row " + (rowIndex + 2) + ".");
    }
    lastTimeByInstrument.set(instrumentKey, stamp.time);

    const open = finiteNumber(row[openIndex], "open");
    const high = finiteNumber(row[highIndex], "high");
    const low = finiteNumber(row[lowIndex], "low");
    const close = finiteNumber(row[closeIndex], "close");
    const volume = volumeIndex >= 0 && String(row[volumeIndex] ?? "").trim() !== ""
      ? finiteNumber(row[volumeIndex], "volume", { allowZero: true })
      : null;
    if (high < low || high < Math.max(open, close) || low > Math.min(open, close)) {
      fail("OHLC values are inconsistent on CSV row " + (rowIndex + 2) + ".");
    }
    return {
      symbol,
      exchange,
      timestamp: new Date(stamp.time).toISOString(),
      time: stamp.time,
      sessionDate: stamp.sessionDate,
      open,
      high,
      low,
      close,
      volume,
      sourceStatus: "user_supplied_unverified",
    };
  });

  const byInstrument = groupBars(bars);
  for (const [instrumentKey, rows] of byInstrument) {
    if (rows.length < 2) {
      const first = rows[0];
      fail(first.symbol + (first.exchange ? " (" + first.exchange + ")" : "") + " has fewer than two usable observations.");
    }
  }
  const instruments = [...byInstrument.entries()]
    .map(([key, rows]) => ({ key, symbol: rows[0].symbol, exchange: rows[0].exchange }))
    .sort((left, right) => left.symbol.localeCompare(right.symbol) ||
      String(left.exchange ?? "").localeCompare(String(right.exchange ?? "")));
  return {
    bars,
    symbols: [...new Set(instruments.map((item) => item.symbol))].sort(),
    instruments,
    rows: bars.length,
    columns: headers.length,
    delimiter: parsed.delimiter,
    sourceStatus: "user_supplied_unverified",
    importedAt: new Date().toISOString(),
    limitations: [
      "User-supplied historical data; source authenticity and display rights were not independently verified.",
      "The import is not a live market feed and does not contain an independently validated current quote.",
      "Use exchange-local timestamps for intraday session strategies; the session date follows the date portion of the supplied timestamp.",
    ],
  };
}

export function groupBars(bars) {
  const grouped = new Map();
  for (const bar of bars || []) {
    const key = getInstrumentKey(bar.symbol, bar.exchange ?? null);
    const list = grouped.get(key) || [];
    list.push(bar);
    grouped.set(key, list);
  }
  return grouped;
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function simpleMovingAverage(bars, index, period) {
  if (index + 1 < period) return null;
  const values = bars.slice(index - period + 1, index + 1).map((bar) => bar.close);
  return mean(values);
}

export function calculateRsi(bars, index, period = 14) {
  if (!Number.isInteger(period) || period < 2 || index < period) return null;
  let gainTotal = 0;
  let lossTotal = 0;
  for (let cursor = 1; cursor <= period; cursor += 1) {
    const change = bars[cursor].close - bars[cursor - 1].close;
    if (change > 0) gainTotal += change;
    else lossTotal -= change;
  }
  let averageGain = gainTotal / period;
  let averageLoss = lossTotal / period;
  for (let cursor = period + 1; cursor <= index; cursor += 1) {
    const change = bars[cursor].close - bars[cursor - 1].close;
    averageGain = (averageGain * (period - 1) + Math.max(0, change)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(0, -change)) / period;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  const relativeStrength = averageGain / averageLoss;
  return 100 - 100 / (1 + relativeStrength);
}

export function calculateAtr(bars, index, period = 14) {
  if (index < 1) return null;
  const start = Math.max(1, index - period + 1);
  const ranges = [];
  for (let cursor = start; cursor <= index; cursor += 1) {
    const current = bars[cursor];
    const previousClose = bars[cursor - 1].close;
    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previousClose),
      Math.abs(current.low - previousClose),
    ));
  }
  return mean(ranges);
}

const OPENING_RANGE_CACHE = new WeakMap();

function openingRangeMeta(bars, openingRangeBars) {
  let byPeriod = OPENING_RANGE_CACHE.get(bars);
  if (!byPeriod) {
    byPeriod = new Map();
    OPENING_RANGE_CACHE.set(bars, byPeriod);
  }
  if (byPeriod.has(openingRangeBars)) return byPeriod.get(openingRangeBars);
  const groups = new Map();
  for (let index = 0; index < bars.length; index += 1) {
    const key = bars[index].sessionDate;
    const group = groups.get(key) || [];
    group.push(index);
    groups.set(key, group);
  }
  const meta = new Map();
  for (const [sessionDate, indices] of groups) {
    if (indices.length <= openingRangeBars) continue;
    const rangeHigh = Math.max(...indices.slice(0, openingRangeBars).map((item) => bars[item].high));
    let firstBreakout = -1;
    for (let position = openingRangeBars; position < indices.length; position += 1) {
      if (bars[indices[position]].close > rangeHigh) {
        firstBreakout = indices[position];
        break;
      }
    }
    meta.set(sessionDate, { rangeHigh, firstBreakout });
  }
  byPeriod.set(openingRangeBars, meta);
  return meta;
}

function openingRangeSignal(bars, index, openingRangeBars = 3) {
  const current = bars[index];
  const session = openingRangeMeta(bars, openingRangeBars).get(current.sessionDate);
  return Boolean(session && session.firstBreakout === index);
}

export function strategySignal(bars, index, strategy, options = {}) {
  if (!Array.isArray(bars) || index < 0 || index >= bars.length) return null;
  const current = bars[index];
  if (strategy === "breakout_20d") {
    if (index < 20) return null;
    const priorHigh = Math.max(...bars.slice(index - 20, index).map((bar) => bar.high));
    if (current.close > priorHigh) return { strategy, label: "20-bar high breakout", reference: priorHigh };
  } else if (strategy === "ma20_reclaim") {
    if (index < 21) return null;
    const previousAverage = simpleMovingAverage(bars, index - 1, 20);
    const currentAverage = simpleMovingAverage(bars, index, 20);
    if (previousAverage !== null && currentAverage !== null &&
        bars[index - 1].close < previousAverage && current.close > currentAverage) {
      return { strategy, label: "20-bar moving-average reclaim", reference: currentAverage };
    }
  } else if (strategy === "oversold_bounce") {
    const previousRsi = calculateRsi(bars, index - 1, 14);
    if (index >= 15 && previousRsi !== null && previousRsi < 30 && current.close > bars[index - 1].close) {
      return { strategy, label: "RSI oversold bounce", reference: previousRsi };
    }
  } else if (strategy === "bull_flag") {
    if (index < 15) return null;
    const impulseStart = bars[index - 15].close;
    const impulseEnd = bars[index - 5].close;
    const impulseReturn = impulseStart > 0 ? (impulseEnd / impulseStart) - 1 : 0;
    const consolidation = bars.slice(index - 4, index + 1);
    const consolidationHigh = Math.max(...consolidation.map((bar) => bar.high));
    const consolidationLow = Math.min(...consolidation.map((bar) => bar.low));
    const rangePct = consolidationLow > 0 ? (consolidationHigh - consolidationLow) / consolidationLow : Infinity;
    if (impulseReturn >= (options.flagImpulsePct ?? 0.08) && rangePct <= (options.flagRangePct ?? 0.05) && current.close >= bars[index - 1].close) {
      return { strategy, label: "Bull-flag consolidation", reference: consolidationHigh };
    }
  } else if (strategy === "opening_range_breakout") {
    if (openingRangeSignal(bars, index, options.openingRangeBars ?? 3)) {
      const sessionBars = bars.filter((bar) => bar.sessionDate === current.sessionDate);
      const range = sessionBars.slice(0, options.openingRangeBars ?? 3);
      return { strategy, label: "Opening-range breakout", reference: Math.max(...range.map((bar) => bar.high)) };
    }
  }
  return null;
}


export function evaluateEntry(bars, setup, options = {}) {
  if (!Array.isArray(bars) || !bars.length) {
    return { status: "no-data", setup, reason: "Import chronological OHLCV bars first." };
  }
  if (!["opening_range_breakout", "level"].includes(setup)) fail("Choose an opening-range breakout or explicit price-level setup.");
  const expiryInput = Number(options.expiryBars ?? 3);
  if (!Number.isInteger(expiryInput) || expiryInput < 0 || expiryInput > 1000) {
    fail("Entry expiry must be a whole number between 0 and 1,000 bars.");
  }
  const latest = bars[bars.length - 1];
  const sessionBars = bars.filter((bar) => bar.sessionDate === latest.sessionDate);
  let level = null;
  let triggerBar = null;
  const setupLabel = setup === "opening_range_breakout" ? "Opening-range breakout" : "Price-level breakout";

  if (setup === "opening_range_breakout") {
    const rangeCount = Number(options.openingRangeBars ?? 3);
    if (!Number.isInteger(rangeCount) || rangeCount < 2 || rangeCount > 12) fail("Opening range must use 2–12 completed bars.");
    if (sessionBars.length <= rangeCount) {
      return {
        status: "waiting", setup, setupLabel,
        barsSeen: sessionBars.length, barsRequired: rangeCount + 1,
        reason: "The opening range is incomplete or there are no bars after it.",
        sourceStatus: "user_supplied_unverified",
        barClosureStatus: "imported_record_not_independently_confirmed",
      };
    }
    const range = sessionBars.slice(0, rangeCount);
    level = Math.max(...range.map((bar) => bar.high));
    triggerBar = sessionBars.slice(rangeCount).find((bar) => bar.close > level) ?? null;
  } else {
    level = finiteNumber(options.level, "breakout level");
    triggerBar = sessionBars.find((bar) => bar.close > level) ?? null;
  }

  if (!triggerBar) {
    return {
      status: "waiting", setup, setupLabel, level,
      latestClose: latest.close, latestTimestamp: latest.timestamp,
      reason: "No imported bar in the latest session has closed above the trigger level.",
      sourceStatus: "user_supplied_unverified",
      barClosureStatus: "imported_record_not_independently_confirmed",
    };
  }

  const triggerSessionIndex = sessionBars.findIndex((bar) => bar.timestamp === triggerBar.timestamp);
  const latestSessionIndex = sessionBars.length - 1;
  const ageBars = latestSessionIndex - triggerSessionIndex;
  const base = {
    setup, setupLabel, level, triggerBar,
    triggerIndex: bars.findIndex((bar) => bar.timestamp === triggerBar.timestamp),
    entryPrice: triggerBar.close,
    triggeredAt: triggerBar.timestamp,
    ageBars,
    sourceStatus: "user_supplied_unverified",
    barClosureStatus: "imported_record_not_independently_confirmed",
    historical: true,
  };
  if (ageBars > expiryInput) {
    return {
      ...base,
      status: "expired",
      reason: "The first qualifying imported close is older than the configured expiry window.",
    };
  }
  return {
    ...base,
    status: "triggered",
    reason: "An imported candle record closed above the trigger level. This is historical evidence, not a live entry instruction.",
  };
}

export function planExitLevels(bars, entryPrice, options = {}) {
  const entry = finiteNumber(entryPrice, "entry price");
  const rule = options.stopRule ?? "atr";
  const targetR = finiteNumber(options.targetR ?? 2, "target reward/risk");
  const entryIndex = Number.isInteger(options.entryIndex) ? options.entryIndex : (bars?.length ?? 0) - 1;
  if (!Array.isArray(bars) || entryIndex < 0 || entryIndex >= bars.length) fail("Select a valid completed bar for the exit plan.");
  const entryBar = bars[entryIndex];
  let stop = null;
  let ruleDescription = "";

  if (rule === "atr") {
    const period = Number(options.atrPeriod ?? 14);
    const multiple = finiteNumber(options.atrMultiple ?? 1.5, "ATR stop multiple");
    const atr = calculateAtr(bars, entryIndex, period);
    if (!(atr > 0)) fail("There is not enough valid history to calculate an ATR stop.");
    stop = entry - atr * multiple;
    ruleDescription = "ATR(" + period + ") × " + multiple;
  } else if (rule === "opening_range_low" || rule === "opening_range_mid") {
    const rangeCount = Number(options.openingRangeBars ?? 3);
    if (!Number.isInteger(rangeCount) || rangeCount < 2 || rangeCount > 12) fail("Opening range must use 2–12 bars.");
    const sessionBars = bars.slice(0, entryIndex + 1).filter((bar) => bar.sessionDate === entryBar.sessionDate);
    if (sessionBars.length < rangeCount) fail("Not enough session bars to calculate an opening-range stop.");
    const range = sessionBars.slice(0, rangeCount);
    const high = Math.max(...range.map((bar) => bar.high));
    const low = Math.min(...range.map((bar) => bar.low));
    stop = rule === "opening_range_low" ? low : (high + low) / 2;
    ruleDescription = rule === "opening_range_low" ? "Opening-range low" : "Opening-range midpoint";
  } else if (rule === "percent") {
    const percent = finiteNumber(options.stopPct ?? 1, "stop percentage");
    if (percent > 100) fail("Stop percentage cannot exceed 100%.");
    stop = entry * (1 - percent / 100);
    ruleDescription = percent + "% below entry";
  } else if (rule === "price") {
    stop = finiteNumber(options.stopPrice, "stop price");
    ruleDescription = "User-specified price";
  } else {
    fail("Choose ATR, opening-range low, opening-range midpoint, percentage or a price stop.");
  }

  if (!(stop > 0 && stop < entry)) fail("The calculated stop must be positive and below the entry.");
  const riskPerShare = entry - stop;
  const target = entry + riskPerShare * targetR;
  return {
    entry,
    stop: Number(stop.toFixed(6)),
    target: Number(target.toFixed(6)),
    riskPerShare: Number(riskPerShare.toFixed(6)),
    targetR,
    rewardRisk: targetR,
    stopRule: rule,
    stopDescription: ruleDescription,
    basedOnTimestamp: entryBar.timestamp,
    sourceStatus: "user_supplied_unverified",
    note: "A stop price is a planning level, not a guaranteed execution price. Gaps, spread and market impact can increase loss.",
  };
}

export function scanMarket(bars, options = {}) {
  const grouped = groupBars(bars);
  const hits = [];
  const skipped = [];
  for (const [instrumentKey, rows] of grouped) {
    const latestIndex = rows.length - 1;
    const latest = rows[latestIndex];
    const signals = STRATEGIES
      .filter((strategy) => strategy.id !== "opening_range_breakout")
      .map((strategy) => strategySignal(rows, latestIndex, strategy.id, options))
      .filter(Boolean);
    const rangeBars = Math.max(2, Math.min(12, Math.floor(options.openingRangeBars ?? 3)));
    const recentBreakoutWindow = Math.max(0, Math.min(50, Math.floor(options.breakoutFreshnessBars ?? 3)));
    const orbSession = openingRangeMeta(rows, rangeBars).get(latest.sessionDate);
    if (orbSession && orbSession.firstBreakout >= 0 &&
        latestIndex - orbSession.firstBreakout <= recentBreakoutWindow) {
      signals.push({
        strategy: "opening_range_breakout",
        label: "Opening-range breakout",
        reference: orbSession.rangeHigh,
        triggeredAt: rows[orbSession.firstBreakout].timestamp,
      });
    }
    if (signals.length) {
      hits.push({
        instrumentKey,
        symbol: latest.symbol,
        exchange: latest.exchange,
        close: latest.close,
        timestamp: latest.timestamp,
        rows: rows.length,
        signals,
        sourceStatus: "user_supplied_unverified",
      });
    }
    if (rows.length < 21) skipped.push({
      instrumentKey,
      symbol: latest.symbol,
      exchange: latest.exchange,
      reason: "Fewer than 21 bars; longer-lookback strategies cannot be evaluated."
    });
  }
  hits.sort((left, right) => right.signals.length - left.signals.length || left.symbol.localeCompare(right.symbol));
  return {
    scannedSymbols: grouped.size,
    hitCount: hits.length,
    hits,
    skipped,
    asOf: new Date().toISOString(),
    sourceStatus: "user_supplied_unverified",
    note: "Signals are rule matches on the last imported bar, not forecasts or instructions to trade.",
  };
}

function closePosition(openTrade, rawExit, exitBar, reason, equity, options) {
  const slip = nonNegativeBps(options.slippageBps, "Slippage", 5) / 10_000;
  const feeRate = nonNegativeBps(options.feeBps, "Fee", 10) / 10_000;
  const exitPrice = rawExit * (1 - slip);
  const fees = (openTrade.entryPrice * openTrade.quantity + exitPrice * openTrade.quantity) * feeRate;
  const grossPnl = (exitPrice - openTrade.entryPrice) * openTrade.quantity;
  const netPnl = grossPnl - fees;
  const riskCash = Math.max(0.000001, openTrade.riskPerUnit * openTrade.quantity);
  return {
    symbol: openTrade.symbol,
    strategy: openTrade.strategy,
    entryTime: openTrade.entryTime,
    entryIndex: openTrade.entryIndex,
    exitTime: exitBar.timestamp,
    entryPrice: Number(openTrade.entryPrice.toFixed(6)),
    exitPrice: Number(exitPrice.toFixed(6)),
    stopPrice: Number(openTrade.stopPrice.toFixed(6)),
    targetPrice: Number(openTrade.targetPrice.toFixed(6)),
    quantity: Number(openTrade.quantity.toFixed(6)),
    grossPnl: Number(grossPnl.toFixed(2)),
    fees: Number(fees.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    rMultiple: Number((netPnl / riskCash).toFixed(4)),
    returnPct: netPnl / Math.max(1, equity),
    reason,
  };
}

export function backtestStrategy(bars, options = {}) {
  if (!Array.isArray(bars) || bars.length < TRADING_LIMITS.minBacktestBars) {
    fail("Backtesting needs at least " + TRADING_LIMITS.minBacktestBars + " chronological OHLCV bars.");
  }
  const strategy = options.strategy || "breakout_20d";
  if (!STRATEGIES.some((item) => item.id === strategy)) fail("Choose a supported strategy.");
  const startingCapital = finiteNumber(options.startingCapital ?? 100_000, "starting capital");
  const riskPct = finiteNumber(options.riskPct ?? 1, "risk per trade");
  const maxPositionPct = finiteNumber(options.maxPositionPct ?? 25, "maximum position percentage");
  if (riskPct > 100 || maxPositionPct > 100) fail("Risk and maximum position percentages cannot exceed 100%.");
  const stopAtrMultiple = finiteNumber(options.stopAtrMultiple ?? 1.5, "ATR stop multiple");
  const targetR = finiteNumber(options.targetR ?? 2, "target reward/risk");
  const holdBarsInput = Number(options.holdBars ?? 20);
  if (!Number.isInteger(holdBarsInput) || holdBarsInput < 1) fail("Maximum holding bars must be a positive whole number.");
  const holdBars = Math.min(TRADING_LIMITS.maxDefaultHoldBars, holdBarsInput);
  const feeBps = nonNegativeBps(options.feeBps, "Fee", 10);
  const slippageBps = nonNegativeBps(options.slippageBps, "Slippage", 5);
  const slip = slippageBps / 10_000;
  const feeRate = feeBps / 10_000;
  const minStopPct = finiteNumber(options.minStopPct ?? 0.005, "minimum stop percentage");
  const startIndex = Math.max(20, Math.floor(Number(options.startIndex ?? 20)));
  const endIndex = Math.floor(Number(options.endIndex ?? (bars.length - 1)));
  if (!Number.isInteger(startIndex) || !Number.isInteger(endIndex) ||
      startIndex < 20 || endIndex >= bars.length || endIndex <= startIndex) {
    fail("Backtest evaluation bounds must be valid chronological indices, with at least 20 warmup bars and one future bar.");
  }
  let equity = startingCapital;
  let peak = equity;
  let maxDrawdownPct = 0;
  const trades = [];
  const equityCurve = [{ timestamp: bars[startIndex].timestamp, equity }];
  let index = startIndex;

  while (index < endIndex) {
    const signal = strategySignal(bars, index, strategy, options);
    if (!signal) { index += 1; continue; }
    const entryBar = bars[index + 1];
    const referenceEntry = entryBar.open;
    const entryPrice = referenceEntry * (1 + slip);
    const atr = calculateAtr(bars, index, 14) ?? entryPrice * 0.01;
    const priceRiskPerUnit = Math.max(atr * stopAtrMultiple, entryPrice * minStopPct);
    const estimatedCostsPerUnit = entryPrice * (2 * feeRate + 2 * slip);
    const riskPerUnit = priceRiskPerUnit + estimatedCostsPerUnit;
    const stopPrice = entryPrice - priceRiskPerUnit;
    const targetPrice = entryPrice + priceRiskPerUnit * targetR;
    const riskBudget = equity * (riskPct / 100);
    const positionCap = equity * (maxPositionPct / 100);
    const quantity = Math.floor(Math.min(riskBudget / riskPerUnit, positionCap / entryPrice) * 1000) / 1000;
    if (!(quantity > 0) || !(stopPrice > 0)) { index += 1; continue; }

    const openTrade = {
      symbol: entryBar.symbol,
      strategy,
      entryTime: entryBar.timestamp,
      entryIndex: index + 1,
      entryPrice,
      stopPrice,
      targetPrice,
      riskPerUnit,
      quantity,
    };
    let exitIndex = Math.min(endIndex, index + 1 + holdBars);
    let exitPrice = bars[exitIndex].close;
    let exitReason = "time_exit";
    for (let cursor = index + 1; cursor <= exitIndex; cursor += 1) {
      const bar = bars[cursor];
      const stopTouched = bar.low <= stopPrice;
      const targetTouched = bar.high >= targetPrice;
      if (stopTouched && targetTouched) {
        exitIndex = cursor;
        exitPrice = Math.min(bar.open, stopPrice);
        exitReason = "stop_first_same_bar";
        break;
      }
      if (stopTouched) {
        exitIndex = cursor;
        exitPrice = Math.min(bar.open, stopPrice);
        exitReason = bar.open < stopPrice ? "gap_through_stop" : "stop";
        break;
      }
      if (targetTouched) {
        exitIndex = cursor;
        exitPrice = Math.max(bar.open, targetPrice);
        exitReason = "target";
        break;
      }
    }
    const trade = closePosition(openTrade, exitPrice, bars[exitIndex], exitReason, equity, options);
    equity += trade.netPnl;
    peak = Math.max(peak, equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, peak > 0 ? ((peak - equity) / peak) * 100 : 0);
    trades.push({ ...trade, equityAfter: Number(equity.toFixed(2)) });
    equityCurve.push({ timestamp: bars[exitIndex].timestamp, equity: Number(equity.toFixed(2)) });
    index = exitIndex + 1;
  }

  const winners = trades.filter((trade) => trade.netPnl > 0);
  const losers = trades.filter((trade) => trade.netPnl < 0);
  const grossWins = winners.reduce((sum, trade) => sum + trade.netPnl, 0);
  const grossLosses = Math.abs(losers.reduce((sum, trade) => sum + trade.netPnl, 0));
  const returns = trades.map((trade) => trade.returnPct);
  return {
    engine: "DarkFinMo deterministic OHLC strategy backtester",
    version: TRADING_ENGINE_VERSION,
    strategy,
    bars: endIndex - startIndex + 1,
    totalAvailableBars: bars.length,
    startIndex,
    endIndex,
    firstBar: bars[startIndex].timestamp,
    lastBar: bars[endIndex].timestamp,
    startingCapital,
    endingCapital: Number(equity.toFixed(2)),
    netProfit: Number((equity - startingCapital).toFixed(2)),
    totalReturnPct: Number((((equity / startingCapital) - 1) * 100).toFixed(4)),
    tradeCount: trades.length,
    winRatePct: trades.length ? Number((winners.length / trades.length * 100).toFixed(2)) : 0,
    averageWin: winners.length ? Number((grossWins / winners.length).toFixed(2)) : 0,
    averageLoss: losers.length ? Number((grossLosses / losers.length).toFixed(2)) : 0,
    profitFactor: grossLosses ? Number((grossWins / grossLosses).toFixed(4)) : grossWins ? null : 0,
    expectancy: trades.length ? Number((trades.reduce((sum, trade) => sum + trade.netPnl, 0) / trades.length).toFixed(2)) : 0,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(4)),
    feesPaid: Number(trades.reduce((sum, trade) => sum + trade.fees, 0).toFixed(2)),
    trades,
    equityCurve,
    returnSamples: returns,
    limitations: [
      "Signals are evaluated only after a bar closes; entries are simulated at the next bar open.",
      "If one bar touches both stop and target, the backtest assumes the stop was hit first.",
      "Fees and slippage are configurable approximations; liquidity, queue position, taxes, halts and partial fills are not modeled.",
      "A user-supplied dataset may contain survivorship bias, missing bars, corporate-action errors or unverified timestamps.",
      "Maximum drawdown is measured at completed trade exits, not intrabar or continuously marked-to-market.",
      "Historical results do not establish future profitability; use a separate chronological holdout before evaluating a strategy.",
    ],
  };
}


function portfolioCurrencyFor(symbol, exchange) {
  const venue = String(exchange ?? "").trim().toUpperCase();
  const ticker = String(symbol ?? "").trim().toUpperCase();
  if (["NSE", "BSE", "NSE FO", "BSE FO"].includes(venue) || /(?:\.NS|\.BO)$/.test(ticker) || /(?:^|[-/])INR$/.test(ticker)) return "INR";
  if (["NASDAQ", "NYSE", "NYSE ARCA", "NYSEARCA", "NYSE AMERICAN", "AMEX"].includes(venue) || /(?:^|[-/])(?:USD|USDT|USDC)$/.test(ticker)) return "USD";
  return null;
}

function roundPortfolioMoney(value) {
  return Number(value.toFixed(2));
}

export function backtestPortfolio(bars, options = {}) {
  if (!Array.isArray(bars) || !bars.length) fail("Portfolio backtesting needs imported OHLCV bars for at least two instruments.");
  const grouped = groupBars(bars);
  if (grouped.size < 2) fail("Portfolio backtesting needs at least two distinct symbol-and-exchange instruments.");

  const strategy = options.strategy || "breakout_20d";
  if (!STRATEGIES.some((item) => item.id === strategy)) fail("Choose a supported portfolio strategy.");
  const startingCapital = finiteNumber(options.startingCapital ?? 100_000, "starting portfolio capital");
  const riskPct = finiteNumber(options.riskPct ?? 1, "portfolio risk per entry");
  const maxPositionPct = finiteNumber(options.maxPositionPct ?? 20, "maximum single-position percentage");
  const maxGrossExposurePct = finiteNumber(options.maxGrossExposurePct ?? 80, "maximum gross exposure percentage");
  const maxOpenPositionsInput = Number(options.maxOpenPositions ?? 5);
  const holdBarsInput = Number(options.holdBars ?? 20);
  const quantityStep = finiteNumber(options.quantityStep ?? 1, "portfolio quantity step");
  if (riskPct > 100 || maxPositionPct > 100 || maxGrossExposurePct > 100) fail("Portfolio risk, position and gross-exposure percentages cannot exceed 100%.");
  if (!Number.isInteger(maxOpenPositionsInput) || maxOpenPositionsInput < 1 || maxOpenPositionsInput > 20) fail("Maximum open positions must be a whole number from 1 to 20.");
  if (!Number.isInteger(holdBarsInput) || holdBarsInput < 1) fail("Maximum portfolio holding bars must be a positive whole number.");
  if (quantityStep <= 0 || quantityStep > 1_000_000) fail("Portfolio quantity step must be positive and no greater than 1,000,000.");
  const maxOpenPositions = maxOpenPositionsInput;
  const holdBars = Math.min(TRADING_LIMITS.maxDefaultHoldBars, holdBarsInput);
  const feeBps = nonNegativeBps(options.feeBps, "Portfolio fee", 10);
  const slippageBps = nonNegativeBps(options.slippageBps, "Portfolio slippage", 5);
  const feeRate = feeBps / 10_000;
  const slip = slippageBps / 10_000;
  const stopAtrMultiple = finiteNumber(options.stopAtrMultiple ?? 1.5, "portfolio ATR stop multiple");
  const targetR = finiteNumber(options.targetR ?? 2, "portfolio reward/risk target");
  const minStopPct = finiteNumber(options.minStopPct ?? 0.005, "portfolio minimum stop percentage");
  if (stopAtrMultiple <= 0 || targetR <= 0 || minStopPct <= 0 || minStopPct > 1) {
    fail("Portfolio stop, target and minimum stop assumptions must be positive and bounded.");
  }

  const knownCurrencies = new Set();
  const unknownCurrencyInstruments = [];
  const states = new Map();
  const timeline = new Map();
  for (const [instrumentKey, sourceRows] of grouped.entries()) {
    if (!Array.isArray(sourceRows) || sourceRows.length < TRADING_LIMITS.minBacktestBars) {
      fail("Every portfolio instrument needs at least " + TRADING_LIMITS.minBacktestBars + " chronological bars: " + instrumentKey + ".");
    }
    const rows = sourceRows.map((bar, index) => {
      const time = Number.isFinite(bar.time) ? bar.time : Date.parse(bar.timestamp);
      if (!Number.isFinite(time) || typeof bar.timestamp !== "string" || !Number.isFinite(Date.parse(bar.timestamp))) {
        fail("Portfolio timestamps must be valid ISO timestamps for " + instrumentKey + ".");
      }
      for (const field of ["open", "high", "low", "close"]) {
        if (!Number.isFinite(bar[field]) || bar[field] <= 0) fail("Portfolio " + field + " values must be positive and finite for " + instrumentKey + ".");
      }
      if (bar.high < Math.max(bar.open, bar.close, bar.low) || bar.low > Math.min(bar.open, bar.close, bar.high)) {
        fail("Portfolio OHLC values are inconsistent for " + instrumentKey + ".");
      }
      if (index > 0 && time <= (Number.isFinite(sourceRows[index - 1].time) ? sourceRows[index - 1].time : Date.parse(sourceRows[index - 1].timestamp))) {
        fail("Portfolio bars must be strictly chronological with no duplicate timestamps for " + instrumentKey + ".");
      }
      return { ...bar, time };
    });
    const inferredCurrency = portfolioCurrencyFor(rows[0].symbol, rows[0].exchange);
    if (inferredCurrency) knownCurrencies.add(inferredCurrency);
    else unknownCurrencyInstruments.push(instrumentKey);
    const state = {
      instrumentKey,
      symbol: rows[0].symbol,
      exchange: rows[0].exchange ?? null,
      rows,
      pending: null,
      position: null,
      lastMark: null,
    };
    states.set(instrumentKey, state);
    rows.forEach((bar, index) => {
      const event = timeline.get(bar.time) || [];
      event.push({ state, bar, index, isLast: index === rows.length - 1 });
      timeline.set(bar.time, event);
    });
  }

  const declaredCurrency = typeof options.currency === "string" ? options.currency.trim().toUpperCase() : "";
  if (declaredCurrency && !["INR", "USD"].includes(declaredCurrency)) fail("Portfolio currency must be INR or USD when explicitly declared.");
  if (knownCurrencies.size > 1) fail("The selected instruments span multiple currencies. Split them into separate portfolios or supply a verified FX-conversion dataset; no FX conversion is inferred.");
  if (declaredCurrency && knownCurrencies.size && !knownCurrencies.has(declaredCurrency)) fail("The declared portfolio currency conflicts with the exchange-derived instrument currency.");
  if (knownCurrencies.size === 1 && unknownCurrencyInstruments.length && !declaredCurrency) {
    fail("Some instruments have unknown currency while others have a known currency. Declare one consistent portfolio currency or separate the datasets.");
  }
  const currency = declaredCurrency || [...knownCurrencies][0] || null;

  let cash = startingCapital;
  let realizedPnl = 0;
  let feesPaid = 0;
  let peakEquity = startingCapital;
  let maxDrawdownPct = 0;
  let maxGrossExposurePctObserved = 0;
  let maxOpenPositionsObserved = 0;
  let entryAttempts = 0;
  const rejectedEntries = [];
  const trades = [];
  const equityCurve = [];
  const timestamps = [...timeline.keys()].sort((left, right) => left - right);
  const orderedEvents = timestamps.map((time) => timeline.get(time).sort((left, right) => left.state.instrumentKey.localeCompare(right.state.instrumentKey)));

  function currentGrossExposure() {
    let total = 0;
    for (const state of states.values()) {
      if (!state.position) continue;
      const mark = state.lastMark && state.lastMark.close > 0 ? state.lastMark.close : state.position.entryPrice;
      total += state.position.quantity * mark;
    }
    return total;
  }

  function currentEquity() {
    let value = cash;
    for (const state of states.values()) {
      if (!state.position) continue;
      const mark = state.lastMark && state.lastMark.close > 0 ? state.lastMark.close : state.position.entryPrice;
      value += state.position.quantity * mark;
    }
    return value;
  }

  function closePortfolioPosition(state, bar, index, rawExitPrice, reason) {
    const position = state.position;
    if (!position) return;
    const exitPrice = rawExitPrice * (1 - slip);
    const exitNotional = exitPrice * position.quantity;
    const exitFee = exitNotional * feeRate;
    const grossPnl = (exitPrice - position.entryPrice) * position.quantity;
    const totalFees = position.entryFee + exitFee;
    const netPnl = grossPnl - totalFees;
    cash += exitNotional - exitFee;
    realizedPnl += netPnl;
    feesPaid += exitFee;
    const riskCash = Math.max(0.000001, position.riskPerUnit * position.quantity);
    trades.push({
      instrumentKey: state.instrumentKey,
      symbol: state.symbol,
      exchange: state.exchange,
      strategy,
      signalTime: position.signalTime,
      entryTime: position.entryTime,
      exitTime: bar.timestamp,
      entryIndex: position.entryIndex,
      exitIndex: index,
      entryPrice: Number(position.entryPrice.toFixed(6)),
      exitPrice: Number(exitPrice.toFixed(6)),
      stopPrice: Number(position.stopPrice.toFixed(6)),
      targetPrice: Number(position.targetPrice.toFixed(6)),
      quantity: Number(position.quantity.toFixed(8)),
      grossPnl: roundPortfolioMoney(grossPnl),
      fees: roundPortfolioMoney(totalFees),
      netPnl: roundPortfolioMoney(netPnl),
      rMultiple: Number((netPnl / riskCash).toFixed(4)),
      returnPct: Number((netPnl / Math.max(0.01, position.entryPrice * position.quantity) * 100).toFixed(4)),
      reason,
    });
    state.position = null;
  }

  for (const events of orderedEvents) {
    // Pending entries are filled at the next available bar open, before that bar's
    // intrabar range is inspected. Simultaneous orders use stable instrument-key order.
    for (const event of events) {
      const { state, bar, index } = event;
      const pending = state.pending;
      state.pending = null;
      if (!pending) continue;
      entryAttempts += 1;
      if (state.position) {
        rejectedEntries.push({ instrumentKey: state.instrumentKey, symbol: state.symbol, exchange: state.exchange, signalTime: pending.signalTime, entryTime: bar.timestamp, reason: "An existing position already occupies this instrument." });
        continue;
      }
      const openCount = [...states.values()].filter((item) => item.position).length;
      if (openCount >= maxOpenPositions) {
        rejectedEntries.push({ instrumentKey: state.instrumentKey, symbol: state.symbol, exchange: state.exchange, signalTime: pending.signalTime, entryTime: bar.timestamp, reason: "Maximum concurrent positions reached." });
        continue;
      }
      const equityBeforeEntry = currentEquity();
      const entryPrice = bar.open * (1 + slip);
      const atr = calculateAtr(state.rows, pending.signalIndex, 14) ?? entryPrice * 0.01;
      const priceRiskPerUnit = Math.max(atr * stopAtrMultiple, entryPrice * minStopPct);
      const estimatedCostsPerUnit = entryPrice * (2 * feeRate + 2 * slip);
      const riskPerUnit = priceRiskPerUnit + estimatedCostsPerUnit;
      const stopPrice = entryPrice - priceRiskPerUnit;
      const targetPrice = entryPrice + priceRiskPerUnit * targetR;
      const riskBudget = equityBeforeEntry * (riskPct / 100);
      const positionValueCap = equityBeforeEntry * (maxPositionPct / 100);
      const grossExposureCap = equityBeforeEntry * (maxGrossExposurePct / 100);
      const grossExposure = currentGrossExposure();
      const riskQuantity = riskBudget / riskPerUnit;
      const positionQuantity = positionValueCap / entryPrice;
      const grossQuantity = Math.max(0, grossExposureCap - grossExposure) / entryPrice;
      const cashQuantity = Math.max(0, cash) / (entryPrice * (1 + feeRate));
      const rawQuantity = Math.min(riskQuantity, positionQuantity, grossQuantity, cashQuantity);
      const quantity = Math.floor((rawQuantity + 1e-10) / quantityStep) * quantityStep;
      if (!(quantity > 0) || !(stopPrice > 0) || !Number.isFinite(quantity)) {
        rejectedEntries.push({ instrumentKey: state.instrumentKey, symbol: state.symbol, exchange: state.exchange, signalTime: pending.signalTime, entryTime: bar.timestamp, reason: "Risk, gross exposure, position cap or available cash leaves no valid quantity." });
        continue;
      }
      const entryNotional = entryPrice * quantity;
      const entryFee = entryNotional * feeRate;
      if (entryNotional + entryFee > cash + 1e-8) {
        rejectedEntries.push({ instrumentKey: state.instrumentKey, symbol: state.symbol, exchange: state.exchange, signalTime: pending.signalTime, entryTime: bar.timestamp, reason: "Available shared cash cannot fund the simulated entry and fee." });
        continue;
      }
      cash -= entryNotional + entryFee;
      feesPaid += entryFee;
      state.lastMark = { close: entryPrice, time: bar.time };
      state.position = {
        signalTime: pending.signalTime,
        entryTime: bar.timestamp,
        entryIndex: index,
        entryPrice,
        entryNotional,
        entryFee,
        quantity,
        stopPrice,
        targetPrice,
        riskPerUnit,
      };
    }

    // Existing and newly opened positions are marked against this instrument's
    // bar. Same-bar stop/target ambiguity is resolved against the portfolio.
    for (const event of events) {
      const { state, bar, index, isLast } = event;
      const position = state.position;
      if (!position) continue;
      const stopTouched = bar.low <= position.stopPrice;
      const targetTouched = bar.high >= position.targetPrice;
      const heldBars = index - position.entryIndex + 1;
      if (stopTouched && targetTouched) {
        closePortfolioPosition(state, bar, index, Math.min(bar.open, position.stopPrice), "stop_first_same_bar");
      } else if (bar.open <= position.stopPrice) {
        closePortfolioPosition(state, bar, index, bar.open, "gap_through_stop");
      } else if (stopTouched) {
        closePortfolioPosition(state, bar, index, position.stopPrice, "stop");
      } else if (targetTouched) {
        // A target gap receives the target price only; no optimistic price improvement is assumed.
        closePortfolioPosition(state, bar, index, position.targetPrice, "target");
      } else if (heldBars >= holdBars) {
        closePortfolioPosition(state, bar, index, bar.close, "time_exit");
      } else if (isLast) {
        closePortfolioPosition(state, bar, index, bar.close, "end_of_data");
      }
    }

    for (const event of events) {
      event.state.lastMark = event.bar;
    }
    const equity = currentEquity();
    const grossExposure = currentGrossExposure();
    const openCount = [...states.values()].filter((item) => item.position).length;
    peakEquity = Math.max(peakEquity, equity);
    maxDrawdownPct = Math.max(maxDrawdownPct, peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0);
    maxGrossExposurePctObserved = Math.max(maxGrossExposurePctObserved, equity > 0 ? grossExposure / equity * 100 : 0);
    maxOpenPositionsObserved = Math.max(maxOpenPositionsObserved, openCount);
    equityCurve.push({
      timestamp: new Date(events[0].bar.time).toISOString(),
      equity: Number(equity.toFixed(2)),
      cash: Number(cash.toFixed(2)),
      marketValue: Number(grossExposure.toFixed(2)),
      grossExposurePct: Number((equity > 0 ? grossExposure / equity * 100 : 0).toFixed(4)),
      openPositions: openCount,
    });

    // Signals are evaluated only after the current bar has closed. Any order
    // created here can execute no earlier than the next available bar for it.
    for (const event of events) {
      const { state, bar, index, isLast } = event;
      if (isLast || state.position || state.pending) continue;
      const signal = strategySignal(state.rows, index, strategy, options);
      if (signal) state.pending = { signalTime: bar.timestamp, signalIndex: index };
    }
  }

  // Defensive finalization: this should be empty because each instrument's last bar
  // closes its position, but reject an inconsistent ledger rather than hiding it.
  const openAfterEnd = [...states.values()].filter((state) => state.position);
  if (openAfterEnd.length) fail("Portfolio reconciliation failed: one or more instruments remain open after their final bar.");
  const winners = trades.filter((trade) => trade.netPnl > 0);
  const losers = trades.filter((trade) => trade.netPnl < 0);
  const winningPnl = winners.reduce((sum, trade) => sum + trade.netPnl, 0);
  const losingPnl = Math.abs(losers.reduce((sum, trade) => sum + trade.netPnl, 0));
  const endingCapital = currentEquity();
  const reconciliationDelta = endingCapital - (startingCapital + realizedPnl);
  const byInstrument = new Map();
  for (const trade of trades) {
    const item = byInstrument.get(trade.instrumentKey) || {
      instrumentKey: trade.instrumentKey, symbol: trade.symbol, exchange: trade.exchange,
      tradeCount: 0, wins: 0, losses: 0, netPnl: 0, fees: 0,
    };
    item.tradeCount += 1;
    if (trade.netPnl > 0) item.wins += 1;
    else if (trade.netPnl < 0) item.losses += 1;
    item.netPnl += trade.netPnl;
    item.fees += trade.fees;
    byInstrument.set(trade.instrumentKey, item);
  }
  const instrumentAttribution = [...byInstrument.values()].map((item) => ({
    ...item, netPnl: roundPortfolioMoney(item.netPnl), fees: roundPortfolioMoney(item.fees),
    winRatePct: item.tradeCount ? Number((item.wins / item.tradeCount * 100).toFixed(2)) : 0,
  })).sort((left, right) => right.netPnl - left.netPnl);
  return {
    engine: "DarkFinMo event-driven multi-instrument portfolio backtester",
    version: TRADING_ENGINE_VERSION + "-portfolio-1",
    method: "Global chronological event loop with per-instrument next-available-bar entries and one shared long-only cash ledger.",
    currency,
    strategy,
    instruments: states.size,
    instrumentKeys: [...states.keys()].sort(),
    bars: bars.length,
    firstBar: new Date(timestamps[0]).toISOString(),
    lastBar: new Date(timestamps[timestamps.length - 1]).toISOString(),
    startingCapital: roundPortfolioMoney(startingCapital),
    endingCapital: roundPortfolioMoney(endingCapital),
    netProfit: roundPortfolioMoney(endingCapital - startingCapital),
    totalReturnPct: Number((((endingCapital / startingCapital) - 1) * 100).toFixed(4)),
    tradeCount: trades.length,
    winRatePct: trades.length ? Number((winners.length / trades.length * 100).toFixed(2)) : 0,
    averageWin: winners.length ? roundPortfolioMoney(winningPnl / winners.length) : 0,
    averageLoss: losers.length ? roundPortfolioMoney(losingPnl / losers.length) : 0,
    profitFactor: losingPnl ? Number((winningPnl / losingPnl).toFixed(4)) : winningPnl ? null : 0,
    expectancy: trades.length ? roundPortfolioMoney(realizedPnl / trades.length) : 0,
    realizedPnl: roundPortfolioMoney(realizedPnl),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(4)),
    maxGrossExposurePct: Number(maxGrossExposurePctObserved.toFixed(4)),
    maxOpenPositionsObserved,
    feesPaid: roundPortfolioMoney(feesPaid),
    entryAttempts,
    rejectedEntryCount: rejectedEntries.length,
    rejectedEntries: rejectedEntries.slice(0, 250),
    trades,
    equityCurve,
    instrumentAttribution,
    reconciliation: {
      passed: Math.abs(reconciliationDelta) <= 0.02,
      startingCapital: roundPortfolioMoney(startingCapital),
      realizedPnl: roundPortfolioMoney(realizedPnl),
      endingCapital: roundPortfolioMoney(endingCapital),
      delta: Number(reconciliationDelta.toFixed(8)),
    },
    limitations: [
      "All instruments share one cash balance and one declared currency. Mixed currencies are rejected; FX conversion is not inferred or simulated.",
      "The engine is long-only, uses one position per instrument, and rejects entries that exceed cash, per-position, gross-exposure or concurrent-position limits.",
      "Signals use completed bars and enter at the next available bar open. There is no same-bar look-ahead for new entries.",
      "When a bar touches both stop and target, the stop is assumed first. Target gaps are filled at the target, while stop gaps are filled at the worse opening price.",
      "Marks and drawdown update at observed bar closes; instruments without a bar at a timestamp retain their last available close. No bars or prices are interpolated.",
      "Fees and slippage are approximations. Taxes, exchange charges, market impact, liquidity, partial fills, halts, auctions and queue priority are not modeled.",
      "Corporate actions, cash dividends and FX conversions are not automatically applied. The source and adjustment status of imported bars remain user-supplied and unverified.",
      "Quantity increments are the declared simulation step, not verified exchange lot or tick metadata.",
      "This is deterministic historical research only. It does not create paper orders, connect to a broker, use live data or establish future profitability.",
    ],
  };
}


function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function classifyMarketRegimes(bars, options = {}) {
  if (!Array.isArray(bars) || !bars.length) return [];
  const volatilityLookback = Math.max(15, Math.min(120, Math.floor(options.volatilityLookback ?? 60)));
  const highVolatilityMultiple = finiteNumber(options.highVolatilityMultiple ?? 1.5, "high-volatility threshold");
  const lowVolatilityMultiple = finiteNumber(options.lowVolatilityMultiple ?? 0.67, "low-volatility threshold");
  if (lowVolatilityMultiple >= 1 || highVolatilityMultiple <= 1 ||
      lowVolatilityMultiple >= highVolatilityMultiple) {
    fail("Volatility regime thresholds must be ordered below and above 1.");
  }
  const volatility = bars.map((bar, index) => {
    const atr = calculateAtr(bars, index, 14);
    return atr !== null && bar.close > 0 ? atr / bar.close : null;
  });
  return bars.map((bar, index) => {
    const sma20 = simpleMovingAverage(bars, index, 20);
    const sma50 = simpleMovingAverage(bars, index, 50);
    let trend = "insufficient_history";
    if (sma20 !== null && sma50 !== null) {
      trend = bar.close > sma20 && sma20 > sma50
        ? "uptrend"
        : bar.close < sma20 && sma20 < sma50
          ? "downtrend"
          : "sideways";
    }
    const priorVolatility = volatility
      .slice(Math.max(0, index - volatilityLookback), index)
      .filter((value) => value !== null);
    const baseline = priorVolatility.length >= 15 ? median(priorVolatility) : null;
    const currentVolatility = volatility[index];
    let volatilityRegime = "unrated";
    if (baseline > 0 && currentVolatility !== null) {
      const ratio = currentVolatility / baseline;
      volatilityRegime = ratio >= highVolatilityMultiple
        ? "high_volatility"
        : ratio <= lowVolatilityMultiple
          ? "low_volatility"
          : "normal_volatility";
    }
    return {
      timestamp: bar.timestamp,
      index,
      trend,
      volatility: volatilityRegime,
      atrPct: currentVolatility === null ? null : Number((currentVolatility * 100).toFixed(4)),
      baselineAtrPct: baseline === null ? null : Number((baseline * 100).toFixed(4)),
      regime: trend === "insufficient_history" || volatilityRegime === "unrated"
        ? "insufficient_history"
        : trend + " / " + volatilityRegime,
    };
  });
}

export function analyzeRegimePerformance(bars, backtest, options = {}) {
  if (!Array.isArray(backtest?.trades)) fail("A completed backtest is required for regime analysis.");
  const regimes = classifyMarketRegimes(bars, options);
  const grouped = new Map();
  for (const trade of backtest.trades) {
    const regime = regimes[trade.entryIndex]?.regime ?? "insufficient_history";
    const list = grouped.get(regime) ?? [];
    list.push(trade);
    grouped.set(regime, list);
  }
  const results = [...grouped.entries()].map(([regime, trades]) => {
    const wins = trades.filter((trade) => trade.netPnl > 0);
    const losses = trades.filter((trade) => trade.netPnl < 0);
    const grossWins = wins.reduce((sum, trade) => sum + trade.netPnl, 0);
    const grossLosses = Math.abs(losses.reduce((sum, trade) => sum + trade.netPnl, 0));
    return {
      regime,
      tradeCount: trades.length,
      winRatePct: Number((wins.length / trades.length * 100).toFixed(2)),
      netPnl: Number(trades.reduce((sum, trade) => sum + trade.netPnl, 0).toFixed(2)),
      averageR: Number((trades.reduce((sum, trade) => sum + trade.rMultiple, 0) / trades.length).toFixed(4)),
      profitFactor: grossLosses ? Number((grossWins / grossLosses).toFixed(4)) : grossWins ? null : 0,
      sampleStatus: trades.length >= 20 ? "descriptive_sample" : "small_sample",
    };
  }).sort((left, right) => right.tradeCount - left.tradeCount);
  return {
    method: "Entry-time trend and relative ATR regime classification; descriptive grouping only",
    results,
    limitations: [
      "Trend uses the 20- and 50-bar simple moving averages; volatility compares current ATR/close with a trailing median of prior observations only.",
      "Regime labels are descriptive heuristics, not universally accepted market states or predictive signals.",
      "A small number of trades in a regime is not reliable statistical evidence. No statistical significance is implied.",
      "This report classifies the market regime at each simulated entry and does not optimize strategy parameters by regime.",
    ],
  };
}

export function runWalkForwardEvaluation(bars, options = {}) {
  if (!Array.isArray(bars) || bars.length < TRADING_LIMITS.minBacktestBars + 20) {
    fail("Walk-forward evaluation needs at least " + (TRADING_LIMITS.minBacktestBars + 20) + " chronological OHLCV bars.");
  }
  const warmupBars = Math.max(50, Math.floor(Number(options.warmupBars ?? 60)));
  const testBars = Math.max(10, Math.floor(Number(options.testBars ?? 30)));
  const stepBars = Math.floor(Number(options.stepBars ?? testBars));
  if (!Number.isInteger(warmupBars) || !Number.isInteger(testBars) || !Number.isInteger(stepBars) ||
      warmupBars < 50 || testBars < 10 || stepBars < testBars) {
    fail("Walk-forward step bars must be at least test bars to prevent overlapping test windows and double-counted returns.");
  }
  const strategy = options.strategy || "breakout_20d";
  let equity = finiteNumber(options.startingCapital ?? 100_000, "starting capital");
  const initialEquity = equity;
  const folds = [];
  let startIndex = warmupBars;
  while (startIndex < bars.length - 1) {
    const endIndex = Math.min(bars.length - 1, startIndex + testBars - 1);
    const result = backtestStrategy(bars, {
      ...options,
      strategy,
      startingCapital: equity,
      startIndex,
      endIndex,
    });
    folds.push({
      fold: folds.length + 1,
      startIndex,
      endIndex,
      firstTestBar: bars[startIndex].timestamp,
      lastTestBar: bars[endIndex].timestamp,
      startingCapital: equity,
      endingCapital: result.endingCapital,
      netProfit: result.netProfit,
      returnPct: result.totalReturnPct,
      tradeCount: result.tradeCount,
      winRatePct: result.winRatePct,
      maxDrawdownPct: result.maxDrawdownPct,
      profitFactor: result.profitFactor,
    });
    equity = result.endingCapital;
    startIndex += stepBars;
  }
  if (!folds.length) fail("No forward test folds could be constructed from this dataset.");
  return {
    method: "Expanding-history, chronological out-of-sample folds with a fixed, pre-specified strategy",
    strategy,
    warmupBars,
    testBars,
    stepBars,
    foldCount: folds.length,
    startingCapital: initialEquity,
    endingCapital: Number(equity.toFixed(2)),
    netProfit: Number((equity - initialEquity).toFixed(2)),
    totalReturnPct: Number((((equity / initialEquity) - 1) * 100).toFixed(4)),
    totalTrades: folds.reduce((sum, fold) => sum + fold.tradeCount, 0),
    folds,
    limitations: [
      "The warmup period provides indicator history; it is not used to optimize parameters in this implementation.",
      "Strategy rules and parameters are fixed before all forward folds. This is a walk-forward evaluation, not an automated strategy optimizer.",
      "Fold metrics compound the prior fold ending equity; each fold's risk limits apply to that fold's starting equity.",
      "Step bars must be at least test bars; equal values produce contiguous non-overlapping folds, while larger values leave gaps between test windows.",
      "Historical data quality, corporate actions, survivorship bias, exchange sessions and realistic execution costs still limit inference.",
    ],
  };
}

function seededRandom(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

function percentile(sorted, q) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function pathMetrics(sample) {
  let value = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (const tradeReturn of sample) {
    value *= Math.max(0, 1 + tradeReturn);
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak - value) / peak : 0);
  }
  return { totalReturnPct: (value - 1) * 100, maxDrawdownPct: maxDrawdown * 100 };
}

export function simulateBacktest(backtest, options = {}) {
  if (!Array.isArray(backtest?.returnSamples) || backtest.returnSamples.length < 5) {
    fail("Monte Carlo requires at least five completed backtest trades.");
  }
  const replayInput = Number(options.replays ?? 10_000);
  if (!Number.isInteger(replayInput)) fail("Simulation paths must be a whole number.");
  const replays = replayInput;
  if (replays < 100 || replays > TRADING_LIMITS.maxReplays) {
    fail("Choose between 100 and " + TRADING_LIMITS.maxReplays.toLocaleString("en-IN") + " simulation paths.");
  }
  const blockInput = Number(options.blockLength ?? 3);
  if (!Number.isInteger(blockInput) || blockInput < 1 || blockInput > 10) fail("Block length must be a whole number between 1 and 10.");
  const blockLength = blockInput;
  const seed = Number(options.seed ?? 19);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) fail("Simulation seed must be an unsigned 32-bit integer.");
  const random = seededRandom(seed);
  const source = backtest.returnSamples;
  const totalReturns = [];
  const drawdowns = [];
  let losingPaths = 0;
  for (let run = 0; run < replays; run += 1) {
    const sample = [];
    while (sample.length < source.length) {
      const start = Math.floor(random() * source.length);
      for (let offset = 0; offset < blockLength && sample.length < source.length; offset += 1) {
        sample.push(source[(start + offset) % source.length]);
      }
    }
    const metrics = pathMetrics(sample);
    totalReturns.push(metrics.totalReturnPct);
    drawdowns.push(metrics.maxDrawdownPct);
    if (metrics.totalReturnPct < 0) losingPaths += 1;
  }
  totalReturns.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  const tailCount = Math.max(1, Math.ceil(replays * 0.05));
  const tailMean = mean(totalReturns.slice(0, tailCount));
  return {
    method: "Deterministic moving-block bootstrap of historical trade returns",
    replays,
    seed,
    blockLength,
    sourceTrades: source.length,
    medianReturnPct: Number(percentile(totalReturns, 0.5).toFixed(4)),
    percentile5ReturnPct: Number(percentile(totalReturns, 0.05).toFixed(4)),
    percentile95ReturnPct: Number(percentile(totalReturns, 0.95).toFixed(4)),
    probabilityOfLossPct: Number((losingPaths / replays * 100).toFixed(2)),
    averageReturnPct: Number(mean(totalReturns).toFixed(4)),
    worst5PctAverageReturnPct: Number(tailMean.toFixed(4)),
    medianMaxDrawdownPct: Number(percentile(drawdowns, 0.5).toFixed(4)),
    percentile95MaxDrawdownPct: Number(percentile(drawdowns, 0.95).toFixed(4)),
    limitations: [
      "These are resampled sequences of already simulated historical trade returns, not simulated price paths or forecasts.",
      "Block bootstrapping retains short sequences of neighbouring trade outcomes but cannot reproduce every market regime or structural break.",
      "The number of replays is computational precision, not the number of independent historical observations.",
      "The result inherits every limitation of the backtest, input data and execution assumptions.",
    ],
  };
}

export function calculatePositionSize(options = {}) {
  const capital = finiteNumber(options.capital, "capital");
  const entry = finiteNumber(options.entry, "entry");
  const stop = finiteNumber(options.stop, "stop");
  const maxLoss = finiteNumber(options.maxLoss, "maximum loss");
  const maxPositionPct = finiteNumber(options.maxPositionPct ?? 25, "maximum position percentage");
  if (maxPositionPct > 100) fail("Maximum position percentage cannot exceed 100%.");
  const availableCash = finiteNumber(options.availableCash ?? capital, "available cash", { allowZero: true });
  const lotSize = finiteNumber(options.lotSize ?? 1, "lot size");
  const quantityStep = finiteNumber(options.quantityStep ?? 1, "quantity step");
  const feeBps = nonNegativeBps(options.feeBps, "Fee", 10);
  const slippageBps = nonNegativeBps(options.slippageBps, "Slippage", 5);
  if (stop >= entry) fail("For a long-only plan, the stop must be below the entry.");
  const priceRisk = entry - stop;
  const estimatedCostsPerUnit = entry * ((feeBps * 2 + slippageBps * 2) / 10_000);
  const riskPerUnit = priceRisk + estimatedCostsPerUnit;
  const riskLimitQty = maxLoss / riskPerUnit;
  const positionLimitQty = capital * (maxPositionPct / 100) / entry;
  const cashLimitQty = availableCash / (entry * (1 + feeBps / 10_000 + slippageBps / 10_000));
  const rawQty = Math.min(riskLimitQty, positionLimitQty, cashLimitQty);
  const scale = 100_000_000;
  const lotUnits = Math.round(lotSize * scale);
  const quantityUnits = Math.round(quantityStep * scale);
  const gcd = (left, right) => right === 0 ? left : gcd(right, left % right);
  if (!Number.isSafeInteger(lotUnits) || !Number.isSafeInteger(quantityUnits) || lotUnits <= 0 || quantityUnits <= 0) {
    fail("Lot size and quantity step exceed supported precision.");
  }
  const commonStepUnits = (lotUnits / gcd(lotUnits, quantityUnits)) * quantityUnits;
  if (!Number.isSafeInteger(commonStepUnits)) fail("The combined lot and quantity step is too large.");
  const step = commonStepUnits / scale;
  const quantity = Math.floor((rawQty + 1e-10) / step) * step;
  return {
    quantity: Number(quantity.toFixed(8)),
    entry,
    stop,
    riskPerUnit: Number(riskPerUnit.toFixed(6)),
    estimatedMaximumLoss: Number((quantity * riskPerUnit).toFixed(2)),
    estimatedNotional: Number((quantity * entry).toFixed(2)),
    bindingConstraint: quantity <= 0 ? "No quantity fits all configured limits." :
      rawQty === riskLimitQty ? "Maximum loss per trade" :
      rawQty === positionLimitQty ? "Maximum position exposure" : "Available cash",
    warnings: [
      "This is a paper-trading sizing estimate, not a recommendation.",
      "Stop prices do not guarantee execution at that price; gaps and liquidity can increase losses.",
      "Taxes, exchange charges, stamp duty and market impact depend on the instrument and jurisdiction and are not included unless supplied in the fee assumptions.",
    ],
  };
}

export function validateTradeRisk(options = {}) {
  const entry = Number(options.entry);
  const stop = Number(options.stop);
  const target = Number(options.target);
  const checks = [];
  const block = (id, message) => checks.push({ id, passed: false, message });
  const pass = (id, message) => checks.push({ id, passed: true, message });
  if (!(entry > 0 && stop > 0 && target > 0)) block("prices", "Entry, stop and target must be positive.");
  else pass("prices", "Entry, stop and target are positive.");
  if (entry > 0 && stop > 0 && stop < entry) pass("stop", "Protective stop is below the long entry.");
  else block("stop", "A long-only entry requires a stop strictly below entry.");
  if (entry > 0 && stop > 0 && target > entry) pass("target", "Target is above the entry.");
  else block("target", "Target must be above entry.");
  const risk = entry - stop;
  const reward = target - entry;
  const ratio = risk > 0 ? reward / risk : 0;
  const minimumRewardRisk = Number(options.minimumRewardRisk ?? 1);
  if (Number.isFinite(minimumRewardRisk) && minimumRewardRisk >= 0 && risk > 0 && ratio >= minimumRewardRisk) {
    pass("reward-risk", "Reward/risk " + ratio.toFixed(2) + " meets the " + minimumRewardRisk.toFixed(2) + " minimum.");
  } else {
    block("reward-risk", "Reward/risk is invalid or below the configured minimum.");
  }
  const dailyLoss = Number(options.dailyLoss ?? 0);
  const maxDailyLoss = Number(options.maxDailyLoss ?? 3000);
  const proposedRisk = Number(options.proposedRisk ?? 0);
  if (Number.isFinite(dailyLoss) && Number.isFinite(maxDailyLoss) && Number.isFinite(proposedRisk) &&
      dailyLoss >= 0 && proposedRisk > 0 && maxDailyLoss > 0 && dailyLoss + proposedRisk < maxDailyLoss) {
    pass("daily-loss", "Booked daily loss plus this proposed trade's stop risk fits the configured daily limit.");
  } else {
    block("daily-loss", "Booked daily loss plus the proposed trade risk reaches or exceeds the daily limit, or the risk inputs are invalid.");
  }
  const tradesInput = Number(options.tradesToday ?? 0);
  const maxTradesInput = Number(options.maxTradesPerDay ?? 5);
  const tradesToday = Math.floor(tradesInput);
  const maxTrades = Math.floor(maxTradesInput);
  if (Number.isInteger(tradesToday) && tradesToday >= 0 && Number.isInteger(maxTrades) && maxTrades >= 1 && tradesToday < maxTrades) {
    pass("trade-count", "Daily trade count is within the configured limit.");
  } else {
    block("trade-count", "The daily trade count is invalid or has reached its maximum.");
  }
  const analysisOnly = options.analysisOnly === true;
  const legacyPaperMode = !analysisOnly && options.isPaper !== false;
  if (analysisOnly) pass("execution-mode", "Analysis only; this planner cannot place orders.");
  else if (legacyPaperMode) pass("execution-mode", "Legacy paper simulation only; live brokerage is disabled.");
  else block("execution-mode", "Order execution is not supported by this research workspace.");
  const age = Number(options.dataAgeMs);
  const maxAge = Number(options.maxDataAgeMs ?? 15 * 60 * 1000);
  if (Number.isFinite(age) && age >= 0 && age <= maxAge) pass("data-age", "Reference data is inside the configured freshness window.");
  else if (analysisOnly) checks.push({ id: "data-age", passed: true, warning: true, message: "The reference price is historical or imported, not a verified live quote. Check its source and timestamp." });
  else if (legacyPaperMode) checks.push({ id: "data-age", passed: true, warning: true, message: "Historical/imported reference price is not a live quote; a legacy paper fill would be simulated." });
  else block("data-age", "A live order cannot use stale or unverified reference data.");
  const failed = checks.filter((item) => !item.passed);
  return { passed: failed.length === 0, checks, rewardRisk: Number(ratio.toFixed(4)), blockers: failed.map((item) => item.message) };
}

export function simulatePaperFill(options = {}) {
  const side = String(options.side || "").toLowerCase();
  if (!["buy", "sell"].includes(side)) fail("Paper orders support buy or sell.");
  const quantity = finiteNumber(options.quantity, "quantity");
  const referencePrice = finiteNumber(options.referencePrice, "reference price");
  const slippageBps = nonNegativeBps(options.slippageBps, "Slippage", 5);
  const feeBps = nonNegativeBps(options.feeBps, "Fee", 10);
  const direction = side === "buy" ? 1 : -1;
  const fillPrice = referencePrice * (1 + direction * slippageBps / 10_000);
  const fees = quantity * fillPrice * feeBps / 10_000;
  return {
    side,
    quantity: Number(quantity.toFixed(8)),
    referencePrice,
    fillPrice: Number(fillPrice.toFixed(6)),
    fees: Number(fees.toFixed(2)),
    notional: Number((quantity * fillPrice).toFixed(2)),
    slippageBps,
    feeBps,
    state: "simulated_filled",
    simulated: true,
    filledAt: options.filledAt || new Date().toISOString(),
  };
}

export function calculatePaperPortfolio(initialCash, orders, markPrices = {}, now = new Date()) {
  const cashStart = finiteNumber(initialCash, "initial paper cash", { allowZero: true });
  const today = new Date(now);
  if (!Number.isFinite(today.getTime())) fail("Paper portfolio calculation needs a valid current date.");
  const todayKey = today.toDateString();
  let cash = cashStart;
  let realizedPnl = 0;
  let realizedPnlToday = 0;
  let entriesToday = 0;
  const positions = new Map();
  const sortedOrders = [...(orders || [])].filter((order) => order.state === "simulated_filled")
    .sort((left, right) => String(left.filledAt).localeCompare(String(right.filledAt)));
  for (const order of sortedOrders) {
    const symbol = String(order.symbol || "").toUpperCase();
    const quantity = Number(order.quantity);
    const price = Number(order.fillPrice);
    const fees = Number(order.fees || 0);
    if (!symbol || !(quantity > 0 && price > 0 && fees >= 0)) continue;
    const orderDate = new Date(order.filledAt);
    if (!Number.isFinite(orderDate.getTime())) continue;
    const isToday = orderDate.toDateString() === todayKey;
    const exchange = typeof order.exchange === "string" ? order.exchange.trim().toUpperCase() || null : null;
    const instrumentKey = getInstrumentKey(symbol, exchange);
    const position = positions.get(instrumentKey) || { instrumentKey, symbol, exchange, quantity: 0, averageCost: 0 };
    if (order.side === "buy") {
      if (isToday) entriesToday += 1;
      const total = quantity * price + fees;
      cash -= total;
      const nextQuantity = position.quantity + quantity;
      position.averageCost = nextQuantity > 0
        ? (position.averageCost * position.quantity + quantity * price + fees) / nextQuantity
        : 0;
      position.quantity = nextQuantity;
    } else if (order.side === "sell" && quantity <= position.quantity + 1e-8) {
      cash += quantity * price - fees;
      const tradePnl = (price - position.averageCost) * quantity - fees;
      realizedPnl += tradePnl;
      if (isToday) realizedPnlToday += tradePnl;
      position.quantity -= quantity;
      if (position.quantity <= 1e-8) {
        positions.delete(instrumentKey);
        continue;
      }
    } else {
      continue;
    }
    positions.set(instrumentKey, position);
  }
  const openPositions = [...positions.values()].map((position) => {
    const mark = Number(markPrices[position.instrumentKey] ??
      (position.exchange === null ? markPrices[position.symbol] : undefined));
    const marketPrice = Number.isFinite(mark) && mark > 0 ? mark : position.averageCost;
    return {
      ...position,
      marketPrice,
      marketValue: position.quantity * marketPrice,
      unrealizedPnl: (marketPrice - position.averageCost) * position.quantity,
    };
  });
  const positionValue = openPositions.reduce((sum, item) => sum + item.marketValue, 0);
  const unrealizedPnl = openPositions.reduce((sum, item) => sum + item.unrealizedPnl, 0);
  return {
    initialCash: cashStart,
    cash: Number(cash.toFixed(2)),
    positionValue: Number(positionValue.toFixed(2)),
    equity: Number((cash + positionValue).toFixed(2)),
    realizedPnl: Number(realizedPnl.toFixed(2)),
    realizedPnlToday: Number(realizedPnlToday.toFixed(2)),
    dailyLossToday: Number(Math.max(0, -realizedPnlToday).toFixed(2)),
    entriesToday,
    unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
    totalPnl: Number((realizedPnl + unrealizedPnl).toFixed(2)),
    positions: openPositions,
    orderCount: sortedOrders.length,
    simulatedOnly: true,
  };
}

export function checkPriceAlert(alert, price) {
  const target = Number(alert?.targetPrice);
  const current = Number(price);
  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(current) || current <= 0) return false;
  if (alert.condition === "above") return current >= target;
  if (alert.condition === "below") return current <= target;
  return false;
}

export function buildTradingCouncil(input = {}) {
  const bars = Array.isArray(input.bars) ? input.bars : [];
  const scan = input.scan || { hits: [], scannedSymbols: 0 };
  const backtest = input.backtest || null;
  const simulation = input.simulation || null;
  const risk = input.risk || null;
  const sourceOk = input.sourceStatus === "user_supplied_unverified" && bars.length > 0;
  const findings = [
    {
      id: "market-research",
      name: "Market Research Agent",
      status: scan.scannedSymbols > 0 ? "complete" : "no-data",
      summary: scan.scannedSymbols > 0 ? "Scanned " + scan.scannedSymbols + " imported instrument(s); " + (scan.hitCount || 0) + " currently match at least one rule." : "No usable imported market dataset is available.",
    },
    {
      id: "data-auditor",
      name: "Data Quality Auditor",
      status: sourceOk ? "needs-review" : "blocked",
      summary: sourceOk ? bars.length + " imported bar(s) are available, but their origin and rights have not been independently verified." : "No verified data source is attached to this analysis.",
    },
    {
      id: "quant-researcher",
      name: "Quantitative Research Agent",
      status: backtest ? (backtest.tradeCount >= 5 ? "complete" : "needs-review") : "no-data",
      summary: backtest ? backtest.tradeCount + " backtest trade(s); return " + backtest.totalReturnPct.toFixed(2) + "% before any claim of out-of-sample validity." : "Run a strategy backtest to produce measurable historical evidence.",
    },
    {
      id: "scenario-reviewer",
      name: "Scenario Simulation Agent",
      status: simulation ? "needs-review" : "no-data",
      summary: simulation ? simulation.replays.toLocaleString("en-IN") + " moving-block resamples; loss-path frequency " + simulation.probabilityOfLossPct.toFixed(2) + "%." : "Simulation is unavailable until there are at least five backtest trades.",
    },
    {
      id: "risk-officer",
      name: "Risk Officer",
      status: risk ? (risk.passed ? "complete" : "blocked") : "needs-review",
      summary: risk ? (risk.passed ? "Current plan passes deterministic paper-risk checks." : risk.blockers.join(" ")) : "No complete entry, stop and target plan has been risk-checked.",
    },
    {
      id: "skeptical-reviewer",
      name: "Independent Evidence Reviewer",
      status: "needs-review",
      summary: "No primary news or company-disclosure feed is independently connected; verify official sources and use a chronological out-of-sample period before drawing conclusions.",
    },
  ];
  const hasBlocking = findings.some((item) => item.status === "blocked");
  const hasInsufficient = findings.some((item) => item.status === "no-data" || item.status === "needs-review");
  return {
    engine: "DarkFinMo deterministic local trading council",
    version: TRADING_ENGINE_VERSION,
    mode: "deterministic-rule-review",
    status: hasBlocking ? "blocked" : hasInsufficient ? "needs-review" : "review-ready",
    generatedAt: new Date().toISOString(),
    findings,
    safeguards: [
      "The council uses deterministic rules; it is not an LLM and does not independently retrieve news.",
      "An agent finding is not a buy/sell recommendation and cannot override a failed risk check.",
      "All imported data is marked user_supplied_unverified until the source, timestamps and rights are verified.",
      "Live brokerage execution is unavailable.",
    ],
  };
}
