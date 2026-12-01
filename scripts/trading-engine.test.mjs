import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  backtestStrategy,
  backtestPortfolio,
  analyzeRegimePerformance,
  classifyMarketRegimes,
  buildTradingCouncil,
  calculatePaperPortfolio,
  calculatePositionSize,
  calculateRsi,
  evaluateEntry,
  planExitLevels,
  checkPriceAlert,
  parseOhlcvCsv,
  getInstrumentKey,
  scanMarket,
  simulateBacktest,
  simulatePaperFill,
  runWalkForwardEvaluation,
  validateTradeRisk,
} from "../src/trading-engine.js";

function makeBars(count, overrides = {}) {
  const bars = [];
  for (let index = 0; index < count; index += 1) {
    const close = overrides[index]?.close ?? 100;
    const open = overrides[index]?.open ?? close;
    const high = overrides[index]?.high ?? Math.max(open, close) + 0.5;
    const low = overrides[index]?.low ?? Math.min(open, close) - 0.5;
    const time = Date.UTC(2026, 0, 1 + index);
    bars.push({
      symbol: "TEST",
      exchange: "NSE",
      timestamp: new Date(time).toISOString(),
      time,
      sessionDate: new Date(time).toISOString().slice(0, 10),
      open, high, low, close,
      volume: 1000,
      sourceStatus: "user_supplied_unverified",
    });
  }
  return bars;
}

test("OHLCV CSV import validates required columns, timezones, chronology and OHLC relationships", () => {
  const input = [
    "timestamp,symbol,exchange,open,high,low,close,volume",
    "2026-01-01T09:15:00+05:30,RELIANCE,NSE,100,102,99,101,1000",
    "2026-01-01T09:20:00+05:30,RELIANCE,NSE,101,103,100,102,1200",
  ].join("\n");
  const result = parseOhlcvCsv(input);
  assert.equal(result.rows, 2);
  assert.deepEqual(result.symbols, ["RELIANCE"]);
  assert.deepEqual(result.instruments, [{ key: getInstrumentKey("RELIANCE", "NSE"), symbol: "RELIANCE", exchange: "NSE" }]);
  assert.equal(result.bars[0].sourceStatus, "user_supplied_unverified");
  assert.equal(result.bars[0].exchange, "NSE");
  assert.throws(() => parseOhlcvCsv("timestamp,open,high,low,close\n2026-01-01T09:15:00,1,2,0.5,1.5"), /explicit timezone/i);
  assert.throws(() => parseOhlcvCsv("timestamp,open,high,low,close\n2026-01-01,10,9,8,8.5"), /inconsistent/i);
  assert.throws(() => parseOhlcvCsv("timestamp,open,high,low,close\n2026-01-02T00:00:00Z,1,2,0.5,1.5\n2026-01-01T00:00:00Z,1,2,0.5,1.5"), /increasing/i);
});

test("Google Sheets-style OHLCV CSV applies the user-declared ticker and exchange when absent from columns", () => {
  const input = [
    "Date,Open,High,Low,Close,Volume",
    "2026-01-01,100,102,99,101,1000",
    "2026-01-02,101,103,100,102,1200",
  ].join("\n");
  const result = parseOhlcvCsv(input, { defaultSymbol: "AAPL", defaultExchange: "NASDAQ" });
  assert.equal(result.rows, 2);
  assert.deepEqual(result.symbols, ["AAPL"]);
  assert.deepEqual(result.instruments, [{
    key: getInstrumentKey("AAPL", "NASDAQ"),
    symbol: "AAPL",
    exchange: "NASDAQ",
  }]);
  assert.equal(result.bars[0].sourceStatus, "user_supplied_unverified");
  assert.throws(() => parseOhlcvCsv(input, {
    defaultSymbol: "AAPL",
    defaultExchange: "NASDAQ;DROP",
  }), /default exchange is invalid/i);
});

test("scanner reports current rule matches without turning them into recommendations", () => {
  const bars = makeBars(24, { 23: { open: 100.5, close: 102, high: 102.5, low: 100 } });
  const result = scanMarket(bars);
  assert.equal(result.scannedSymbols, 1);
  assert.equal(result.hitCount, 1);
  assert.ok(result.hits[0].signals.some((signal) => signal.strategy === "breakout_20d"));
  assert.match(result.note, /not forecasts/i);
  assert.equal(result.sourceStatus, "user_supplied_unverified");
});

test("RSI is bounded and produces a high value for a consistently rising series", () => {
  const bars = makeBars(20, Object.fromEntries(Array.from({ length: 20 }, (_, index) => [
    index,
    { open: 100 + index, close: 100 + index, high: 100.5 + index, low: 99.5 + index },
  ])));
  const value = calculateRsi(bars, 19);
  assert.ok(value >= 0 && value <= 100);
  assert.equal(value, 100);
});

test("backtester enters on the next bar and closes a same-bar stop/target collision conservatively", () => {
  const overrides = {
    25: { open: 100, close: 102, high: 102.5, low: 99.5 },
    26: { open: 102, close: 102, high: 104, low: 99 },
    35: { open: 100, close: 103, high: 103.5, low: 99.5 },
    36: { open: 103, close: 103, high: 105, low: 100 },
  };
  const bars = makeBars(55, overrides);
  const result = backtestStrategy(bars, {
    strategy: "breakout_20d",
    startingCapital: 100000,
    riskPct: 1,
    targetR: 2,
  });
  assert.ok(result.tradeCount >= 1);
  assert.equal(result.trades[0].entryTime, bars[26].timestamp);
  assert.ok(result.trades[0].reason === "stop_first_same_bar" || result.trades[0].reason === "stop" || result.trades[0].reason === "gap_through_stop" || result.trades[0].reason === "time_exit");
  assert.ok(result.feesPaid >= 0);
  assert.ok(result.maxDrawdownPct >= 0);
  assert.ok(result.limitations.some((item) => /historical results/i.test(item)));
});

test("moving-block bootstrap is reproducible and reports distribution rather than a prediction", () => {
  const backtest = { returnSamples: [0.01, -0.02, 0.015, 0.005, -0.01, 0.02, 0.003, -0.004] };
  const first = simulateBacktest(backtest, { replays: 500, seed: 42, blockLength: 3 });
  const second = simulateBacktest(backtest, { replays: 500, seed: 42, blockLength: 3 });
  assert.deepEqual(first, second);
  assert.equal(first.replays, 500);
  assert.ok(first.percentile5ReturnPct <= first.percentile95ReturnPct);
  assert.ok(first.probabilityOfLossPct >= 0 && first.probabilityOfLossPct <= 100);
  assert.match(first.method, /moving-block bootstrap/i);
  assert.throws(() => simulateBacktest({ returnSamples: [0.1, -0.1] }, { replays: 500 }), /five completed/i);
});

test("position sizing obeys max loss, position cap and lot increment", () => {
  const size = calculatePositionSize({
    capital: 100000,
    availableCash: 100000,
    entry: 250,
    stop: 245,
    maxLoss: 500,
    maxPositionPct: 20,
    lotSize: 10,
    quantityStep: 10,
  });
  assert.equal(size.quantity % 10, 0);
  assert.ok(size.estimatedMaximumLoss <= 500);
  assert.ok(size.estimatedNotional <= 20000);
  assert.throws(() => calculatePositionSize({ capital: 1000, entry: 100, stop: 101, maxLoss: 10 }), /below the entry/i);
});

test("risk gate blocks invalid stops, poor reward/risk and daily loss breaches", () => {
  const passing = validateTradeRisk({
    entry: 100,
    stop: 95,
    target: 110,
    minimumRewardRisk: 2,
    dailyLoss: 0,
    maxDailyLoss: 1000,
    proposedRisk: 500,
    tradesToday: 1,
    maxTradesPerDay: 3,
    isPaper: true,
  });
  assert.equal(passing.passed, true);
  const blocked = validateTradeRisk({
    entry: 100,
    stop: 99,
    target: 100.5,
    minimumRewardRisk: 1,
    dailyLoss: 1000,
    maxDailyLoss: 1000,
    tradesToday: 3,
    maxTradesPerDay: 3,
    isPaper: true,
  });
  assert.equal(blocked.passed, false);
  assert.ok(blocked.blockers.length >= 2);
  const oversized = validateTradeRisk({
    entry: 100, stop: 95, target: 110, minimumRewardRisk: 1,
    dailyLoss: 700, proposedRisk: 400, maxDailyLoss: 1000,
    tradesToday: 0, maxTradesPerDay: 3, isPaper: true,
  });
  assert.equal(oversized.passed, false, "Booked loss plus proposed stop risk cannot exceed the daily cap.");
});

test("OHLCV import keeps the same ticker separate across exchanges and validates chronology per listing", () => {
  const input = [
    "timestamp,symbol,exchange,open,high,low,close,volume",
    "2026-01-01T09:15:00+05:30,ABC,NSE,100,102,99,101,1000",
    "2026-01-01T09:15:00+05:30,ABC,BSE,200,202,199,201,1000",
    "2026-01-01T09:20:00+05:30,ABC,NSE,101,103,100,102,1100",
    "2026-01-01T09:20:00+05:30,ABC,BSE,201,203,200,202,1100",
  ].join("\n");
  const result = parseOhlcvCsv(input);
  assert.equal(result.rows, 4);
  assert.deepEqual(result.symbols, ["ABC"]);
  assert.deepEqual(result.instruments, [
    { key: getInstrumentKey("ABC", "BSE"), symbol: "ABC", exchange: "BSE" },
    { key: getInstrumentKey("ABC", "NSE"), symbol: "ABC", exchange: "NSE" },
  ]);
  assert.equal(result.bars[0].exchange, "NSE");
  assert.throws(() => parseOhlcvCsv([
    "timestamp,symbol,exchange,open,high,low,close",
    "2026-01-02T00:00:00Z,ABC,NSE,1,2,0.5,1.5",
    "2026-01-01T00:00:00Z,ABC,NSE,1,2,0.5,1.5",
  ].join("\n")), /symbol and exchange/i);
});

test("scanner treats identical tickers on two exchanges as separate instruments", () => {
  const nse = makeBars(24, { 23: { open: 100.5, close: 102, high: 102.5, low: 100 } });
  const bse = makeBars(24, { 23: { open: 200.5, close: 202, high: 202.5, low: 200 } })
    .map((bar) => ({ ...bar, exchange: "BSE" }));
  const result = scanMarket([...nse, ...bse]);
  assert.equal(result.scannedSymbols, 2);
  assert.equal(result.hitCount, 2);
  assert.deepEqual(result.hits.map((hit) => hit.exchange).sort(), ["BSE", "NSE"]);
  assert.equal(new Set(result.hits.map((hit) => hit.instrumentKey)).size, 2);
});

test("paper portfolio separates the same ticker across exchanges and applies venue-specific marks", () => {
  const nseBuy = simulatePaperFill({ side: "buy", quantity: 2, referencePrice: 10, feeBps: 0, slippageBps: 0, filledAt: "2026-01-01T00:00:00Z" });
  const bseBuy = simulatePaperFill({ side: "buy", quantity: 3, referencePrice: 20, feeBps: 0, slippageBps: 0, filledAt: "2026-01-01T00:01:00Z" });
  const result = calculatePaperPortfolio(1000, [
    { ...nseBuy, symbol: "ABC", exchange: "NSE" },
    { ...bseBuy, symbol: "ABC", exchange: "BSE" },
  ], {
    [getInstrumentKey("ABC", "NSE")]: 12,
    [getInstrumentKey("ABC", "BSE")]: 18,
  });
  assert.equal(result.positions.length, 2);
  const nse = result.positions.find((position) => position.exchange === "NSE");
  const bse = result.positions.find((position) => position.exchange === "BSE");
  assert.equal(nse.quantity, 2);
  assert.equal(nse.marketPrice, 12);
  assert.equal(nse.marketValue, 24);
  assert.equal(bse.quantity, 3);
  assert.equal(bse.marketPrice, 18);
  assert.equal(bse.marketValue, 54);
});

test("paper fill uses explicit slippage and fees, and portfolio refuses implicit short positions", () => {
  const buy = simulatePaperFill({ side: "buy", quantity: 10, referencePrice: 10, feeBps: 10, slippageBps: 0, filledAt: "2026-01-01T00:00:00Z" });
  const sell = simulatePaperFill({ side: "sell", quantity: 5, referencePrice: 12, feeBps: 10, slippageBps: 0, filledAt: "2026-01-02T00:00:00Z" });
  const portfolio = calculatePaperPortfolio(1000, [
    { ...buy, symbol: "TEST" },
    { ...sell, symbol: "TEST" },
  ], { TEST: 12 });
  assert.equal(portfolio.cash, 959.84);
  assert.equal(portfolio.positions[0].quantity, 5);
  assert.equal(portfolio.positions[0].averageCost, 10.01);
  assert.equal(portfolio.realizedPnl, 9.89);
  assert.equal(portfolio.simulatedOnly, true);
  const impossibleShort = calculatePaperPortfolio(1000, [
    { ...simulatePaperFill({ side: "sell", quantity: 1, referencePrice: 10 }), symbol: "TEST" },
  ]);
  assert.equal(impossibleShort.positions.length, 0);
});

test("price alerts trigger only on the configured direction", () => {
  assert.equal(checkPriceAlert({ condition: "above", targetPrice: 120 }, 121), true);
  assert.equal(checkPriceAlert({ condition: "above", targetPrice: 120 }, 119), false);
  assert.equal(checkPriceAlert({ condition: "below", targetPrice: 90 }, 89), true);
  assert.equal(checkPriceAlert({ condition: "below", targetPrice: 90 }, 91), false);
});

test("trading council stays deterministic and discloses missing verified sources", () => {
  const council = buildTradingCouncil({
    bars: makeBars(40),
    sourceStatus: "user_supplied_unverified",
    scan: { scannedSymbols: 1, hitCount: 0 },
  });
  assert.equal(council.mode, "deterministic-rule-review");
  assert.equal(council.status, "needs-review");
  assert.equal(council.findings.length, 6);
  assert.ok(council.safeguards.some((item) => /not an LLM/i.test(item)));
});

test("entry confirmation uses the first qualifying imported close and expires old triggers", () => {
  const sessionDate = "2026-01-05";
  const bars = Array.from({ length: 7 }, (_, index) => {
    const close = index < 3 ? 100 : index === 3 ? 102 : 103;
    const time = Date.UTC(2026, 0, 5, 9, 15 + index * 5);
    return {
      symbol: "TEST", exchange: "NSE", timestamp: new Date(time).toISOString(), time,
      sessionDate, open: close - 0.2, high: close + 0.5, low: close - 0.5, close,
      volume: 1000, sourceStatus: "user_supplied_unverified",
    };
  });
  const triggered = evaluateEntry(bars, "opening_range_breakout", { openingRangeBars: 3, expiryBars: 3 });
  assert.equal(triggered.status, "triggered");
  assert.equal(triggered.entryPrice, 102);
  assert.equal(triggered.ageBars, 3);
  assert.equal(triggered.barClosureStatus, "imported_record_not_independently_confirmed");
  const expired = evaluateEntry(bars, "opening_range_breakout", { openingRangeBars: 3, expiryBars: 2 });
  assert.equal(expired.status, "expired");
  const level = evaluateEntry(bars, "level", { level: 102.5, expiryBars: 3 });
  assert.equal(level.status, "triggered");
  assert.equal(level.entryPrice, 103);
});

test("exit planner computes ATR and opening-range stop/target levels", () => {
  const bars = makeBars(25);
  const atrPlan = planExitLevels(bars, 110, { entryIndex: 24, stopRule: "atr", atrMultiple: 1.5, targetR: 2 });
  assert.ok(atrPlan.stop < atrPlan.entry);
  assert.ok(atrPlan.target > atrPlan.entry);
  assert.equal(atrPlan.rewardRisk, 2);

  const sessionDate = "2026-01-05";
  const sessionBars = Array.from({ length: 5 }, (_, index) => {
    const close = index < 3 ? 100 : 102;
    const time = Date.UTC(2026, 0, 5, 9, 15 + index * 5);
    return {
      symbol: "TEST", exchange: "NSE", timestamp: new Date(time).toISOString(), time,
      sessionDate, open: close - 0.2, high: close + 0.5, low: close - 0.5, close,
      volume: 1000, sourceStatus: "user_supplied_unverified",
    };
  });
  const rangePlan = planExitLevels(sessionBars, 102, { entryIndex: 3, stopRule: "opening_range_low", targetR: 2 });
  assert.equal(rangePlan.stop, 99.5);
  assert.equal(rangePlan.target, 107);
  assert.throws(() => planExitLevels(sessionBars, 99, { entryIndex: 3, stopRule: "opening_range_low" }), /below the entry/i);
});

test("risk inputs reject invalid basis points and simulation parameters", () => {
  assert.throws(() => calculatePositionSize({
    capital: 10000, entry: 100, stop: 95, maxLoss: 100, feeBps: NaN,
  }), /basis points/i);
  assert.throws(() => simulatePaperFill({
    side: "buy", quantity: 1, referencePrice: 100, slippageBps: 10001,
  }), /basis points/i);
  assert.throws(() => simulateBacktest({
    returnSamples: [0.01, -0.01, 0.02, 0.01, -0.005],
  }, { replays: 100, seed: 1, blockLength: NaN }), /block length/i);
});

test("paper portfolio auto-counts today's entries and realized losses", () => {
  const today = new Date("2026-11-23T12:00:00Z");
  const oldBuy = simulatePaperFill({ side: "buy", quantity: 10, referencePrice: 10, feeBps: 0, slippageBps: 0, filledAt: "2026-11-20T12:00:00Z" });
  const todayBuy = simulatePaperFill({ side: "buy", quantity: 5, referencePrice: 12, feeBps: 0, slippageBps: 0, filledAt: "2026-11-23T09:00:00Z" });
  const todaySell = simulatePaperFill({ side: "sell", quantity: 5, referencePrice: 9, feeBps: 0, slippageBps: 0, filledAt: "2026-11-23T10:00:00Z" });
  const result = calculatePaperPortfolio(1000, [
    { ...oldBuy, symbol: "TEST" },
    { ...todayBuy, symbol: "TEST" },
    { ...todaySell, symbol: "TEST" },
  ], {}, today);
  assert.equal(result.entriesToday, 1);
  assert.equal(result.realizedPnlToday, -8.33);
  assert.equal(result.dailyLossToday, 8.33);
});


function makePortfolioBars(symbol, exchange, signalIndex = 29, overrides = {}) {
  return makeBars(34, {
    [signalIndex]: { open: 109.5, high: 111, low: 109, close: 110 },
    [signalIndex + 1]: { open: 110, high: 112, low: 108.5, close: 111 },
    [signalIndex + 2]: { open: 111, high: 112, low: 109.5, close: 111 },
    ...overrides,
  }).map((bar) => ({ ...bar, symbol, exchange }));
}

test("event-driven portfolio backtest enters only on each instrument's next available bar and reconciles shared cash", () => {
  const bars = [
    ...makePortfolioBars("AAA", "NSE"),
    ...makePortfolioBars("BBB", "NSE"),
  ];
  const result = backtestPortfolio(bars, {
    strategy: "breakout_20d",
    startingCapital: 100000,
    riskPct: 1,
    maxPositionPct: 20,
    maxGrossExposurePct: 40,
    maxOpenPositions: 2,
    holdBars: 2,
    feeBps: 10,
    slippageBps: 5,
  });
  assert.equal(result.instruments, 2);
  assert.ok(result.tradeCount >= 2);
  assert.ok(result.trades.every((trade) => trade.entryIndex === 30));
  assert.ok(result.trades.every((trade) => Date.parse(trade.entryTime) > Date.parse(trade.signalTime)));
  assert.equal(result.reconciliation.passed, true);
  assert.ok(Math.abs(result.reconciliation.delta) <= 0.02);
  assert.ok(result.equityCurve.every((point) => point.cash >= -0.01));
  assert.ok(result.maxGrossExposurePct <= 40.001);
  assert.equal(result.currency, "INR");
  assert.match(result.method, /shared long-only cash ledger/i);
});

test("event-driven portfolio backtest enforces shared cash deterministically for simultaneous entries", () => {
  const bars = [
    ...makePortfolioBars("AAA", "NSE"),
    ...makePortfolioBars("BBB", "NSE"),
  ];
  const result = backtestPortfolio(bars, {
    startingCapital: 1000,
    riskPct: 100,
    maxPositionPct: 100,
    maxGrossExposurePct: 100,
    maxOpenPositions: 5,
    holdBars: 2,
    feeBps: 0,
    slippageBps: 0,
  });
  assert.equal(result.entryAttempts, 2);
  assert.equal(result.tradeCount, 1);
  assert.equal(result.rejectedEntryCount, 1);
  assert.ok(result.equityCurve.every((point) => point.cash >= -0.001));
  assert.equal(result.reconciliation.passed, true);
});

test("event-driven portfolio backtest resolves same-bar stop and target ambiguity against the portfolio", () => {
  const bars = makePortfolioBars("AAA", "NSE", 29, {
    30: { open: 110, high: 140, low: 80, close: 115 },
  });
  const other = makePortfolioBars("BBB", "NSE");
  const result = backtestPortfolio([...bars, ...other], {
    startingCapital: 100000,
    riskPct: 1,
    maxPositionPct: 10,
    maxGrossExposurePct: 20,
    maxOpenPositions: 2,
    holdBars: 2,
    stopAtrMultiple: 0.1,
    minStopPct: 0.005,
    feeBps: 0,
    slippageBps: 0,
  });
  const firstInstrument = result.trades.find((trade) => trade.symbol === "AAA");
  assert.ok(firstInstrument);
  assert.equal(firstInstrument.reason, "stop_first_same_bar");
  assert.ok(firstInstrument.netPnl < 0);
});

test("event-driven portfolio backtest keeps exchange-qualified tickers separate", () => {
  const result = backtestPortfolio([
    ...makePortfolioBars("SAME", "NSE"),
    ...makePortfolioBars("SAME", "BSE"),
  ], {
    startingCapital: 100000,
    riskPct: 1,
    maxPositionPct: 20,
    maxGrossExposurePct: 40,
    maxOpenPositions: 2,
    holdBars: 2,
    feeBps: 0,
    slippageBps: 0,
  });
  assert.equal(result.instrumentKeys.length, 2);
  assert.deepEqual(result.trades.map((trade) => trade.exchange).sort(), ["BSE", "NSE"]);
});

test("event-driven portfolio backtest refuses mixed currencies and invalid chronology", () => {
  assert.throws(() => backtestPortfolio([
    ...makePortfolioBars("AAA", "NSE"),
    ...makePortfolioBars("BBB", "NASDAQ"),
  ]), /multiple currencies/i);
  const nonChronological = makePortfolioBars("AAA", "NSE");
  [nonChronological[29], nonChronological[30]] = [nonChronological[30], nonChronological[29]];
  assert.throws(() => backtestPortfolio([
    ...nonChronological,
    ...makePortfolioBars("BBB", "NSE"),
  ]), /strictly chronological/i);
});

function makeTrendingBars(count) {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + index * 1.2 + Math.sin(index / 3) * 0.4;
    const time = Date.UTC(2026, 0, 1 + index);
    return {
      symbol: "TREND",
      exchange: "NSE",
      timestamp: new Date(time).toISOString(),
      time,
      sessionDate: new Date(time).toISOString().slice(0, 10),
      open: close - 0.2,
      high: close + 1.0,
      low: close - 1.0,
      close,
      volume: 10000,
      sourceStatus: "user_supplied_unverified",
    };
  });
}

test("walk-forward evaluation uses chronological forward folds and compounds fold equity", () => {
  const bars = makeTrendingBars(180);
  const result = runWalkForwardEvaluation(bars, {
    strategy: "breakout_20d",
    startingCapital: 100000,
    riskPct: 1,
    targetR: 2,
    warmupBars: 60,
    testBars: 30,
    stepBars: 30,
  });
  assert.equal(result.foldCount, 4);
  assert.equal(result.folds[0].startIndex, 60);
  assert.equal(result.folds[0].endIndex, 89);
  assert.equal(result.folds[1].startIndex, 90);
  assert.equal(result.folds[1].startingCapital, result.folds[0].endingCapital);
  assert.ok(result.folds.every((fold) => fold.tradeCount >= 0));
  assert.match(result.method, /out-of-sample/i);
  assert.throws(() => runWalkForwardEvaluation(makeTrendingBars(180), { warmupBars: 60, testBars: 30, stepBars: 15 }), /step bars must be at least test bars/i);
  assert.throws(() => runWalkForwardEvaluation(makeTrendingBars(40)), /at least 50 chronological/i);
});

test("market regime analysis groups trades by entry-time trend and trailing volatility", () => {
  const bars = makeTrendingBars(140);
  const regimes = classifyMarketRegimes(bars);
  assert.equal(regimes.length, bars.length);
  assert.equal(regimes[0].regime, "insufficient_history");
  assert.ok(regimes.at(-1).trend === "uptrend");
  const backtest = backtestStrategy(bars, { strategy: "breakout_20d", startingCapital: 100000 });
  assert.ok(backtest.tradeCount > 0);
  assert.ok(backtest.trades.every((trade) => Number.isInteger(trade.entryIndex)));
  const report = analyzeRegimePerformance(bars, backtest);
  assert.equal(report.results.reduce((sum, item) => sum + item.tradeCount, 0), backtest.tradeCount);
  assert.ok(report.results.every((item) => ["descriptive_sample", "small_sample"].includes(item.sampleStatus)));
  assert.match(report.method, /descriptive grouping/i);
});


test("forward paper-ledger migration scopes sell inventory by symbol and exchange", async () => {
  const originalMigration = await readFile(new URL("../db/migrations/0004_trading_intelligence.sql", import.meta.url), "utf8");
  const migration = await readFile(new URL("../db/migrations/0005_paper_ledger_exchange_identity.sql", import.meta.url), "utf8");
  const trigger = migration.split("CREATE OR REPLACE FUNCTION public.enforce_trading_paper_order_limits()")[1]?.split("END;")[0] ?? "";
  assert.doesNotMatch(originalMigration, /order_row\.exchange IS NOT DISTINCT FROM NEW\.exchange/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS trading_paper_orders_account_instrument_filled_idx/);
  assert.match(trigger, /INTO available_cash[\s\S]*?WHERE order_row\.account_id = NEW\.account_id[\s\S]*?AND order_row\.user_id = NEW\.user_id[\s\S]*?AND order_row\.state = 'simulated_filled'/);
  assert.match(trigger, /INTO held_quantity[\s\S]*?WHERE order_row\.account_id = NEW\.account_id[\s\S]*?AND order_row\.user_id = NEW\.user_id[\s\S]*?AND order_row\.symbol = NEW\.symbol[\s\S]*?AND order_row\.exchange IS NOT DISTINCT FROM NEW\.exchange[\s\S]*?AND order_row\.state = 'simulated_filled'/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.enforce_trading_paper_order_limits\(\)/);
  assert.match(migration, /BEGIN;[\s\S]*COMMIT;/);
});


test("investment planner risk checks are analysis-only and never imply an executable paper or live order", () => {
  const result = validateTradeRisk({
    entry: 100,
    stop: 95,
    target: 110,
    minimumRewardRisk: 1,
    dailyLoss: 0,
    maxDailyLoss: 3000,
    proposedRisk: 100,
    tradesToday: 0,
    maxTradesPerDay: 5,
    analysisOnly: true,
    dataAgeMs: 60 * 60 * 1000,
  });
  const execution = result.checks.find((check) => check.id === "execution-mode");
  const freshness = result.checks.find((check) => check.id === "data-age");
  assert.equal(execution.passed, true);
  assert.match(execution.message, /analysis only/i);
  assert.match(execution.message, /cannot place orders/i);
  assert.equal(freshness.passed, true);
  assert.equal(freshness.warning, true);
  assert.match(freshness.message, /not a verified live quote/i);
  assert.equal(result.passed, true);
});
