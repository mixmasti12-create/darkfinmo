export interface TradingBar {
  symbol: string;
  exchange: string | null;
  timestamp: string;
  time: number;
  sessionDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  sourceStatus: "user_supplied_unverified";
}
export interface StrategyDefinition { id: string; label: string; lookback: number; }
export interface ImportedTradingInstrument {
  key: string;
  symbol: string;
  exchange: string | null;
}
export interface ImportedTradingData {
  bars: TradingBar[];
  symbols: string[];
  instruments: ImportedTradingInstrument[];
  rows: number;
  columns: number;
  delimiter: string;
  sourceStatus: "user_supplied_unverified";
  importedAt: string;
  limitations: string[];
}
export interface ScanHit {
  instrumentKey: string;
  symbol: string;
  exchange: string | null;
  close: number;
  timestamp: string;
  rows: number;
  signals: Array<{ strategy: string; label: string; reference: number }>;
  sourceStatus: "user_supplied_unverified";
}
export interface BacktestTrade {
  symbol: string;
  strategy: string;
  entryTime: string;
  entryIndex: number;
  exitTime: string;
  entryPrice: number;
  exitPrice: number;
  stopPrice: number;
  targetPrice: number;
  quantity: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  rMultiple: number;
  returnPct: number;
  reason: string;
  equityAfter: number;
}
export interface BacktestResult {
  engine: string;
  version: string;
  strategy: string;
  bars: number;
  totalAvailableBars: number;
  startIndex: number;
  endIndex: number;
  firstBar: string;
  lastBar: string;
  startingCapital: number;
  endingCapital: number;
  netProfit: number;
  totalReturnPct: number;
  tradeCount: number;
  winRatePct: number;
  averageWin: number;
  averageLoss: number;
  profitFactor: number | null;
  expectancy: number;
  maxDrawdownPct: number;
  feesPaid: number;
  trades: BacktestTrade[];
  equityCurve: Array<{ timestamp: string; equity: number }>;
  returnSamples: number[];
  limitations: string[];
}
export interface MonteCarloResult {
  method: string;
  replays: number;
  seed: number;
  blockLength: number;
  sourceTrades: number;
  medianReturnPct: number;
  percentile5ReturnPct: number;
  percentile95ReturnPct: number;
  probabilityOfLossPct: number;
  averageReturnPct: number;
  worst5PctAverageReturnPct: number;
  medianMaxDrawdownPct: number;
  percentile95MaxDrawdownPct: number;
  limitations: string[];
}
export interface PositionSizeResult {
  quantity: number;
  entry: number;
  stop: number;
  riskPerUnit: number;
  estimatedMaximumLoss: number;
  estimatedNotional: number;
  bindingConstraint: string;
  warnings: string[];
}
export interface RiskCheck {
  passed: boolean;
  checks: Array<{ id: string; passed: boolean; warning?: boolean; message: string }>;
  rewardRisk: number;
  blockers: string[];
}
export interface PaperFill {
  side: "buy" | "sell";
  quantity: number;
  referencePrice: number;
  fillPrice: number;
  fees: number;
  notional: number;
  slippageBps: number;
  feeBps: number;
  state: "simulated_filled";
  simulated: true;
  filledAt: string;
}
export interface PaperOrder extends PaperFill {
  id?: string;
  symbol: string;
  exchange?: string | null;
}
export interface PaperPortfolio {
  initialCash: number;
  cash: number;
  positionValue: number;
  equity: number;
  realizedPnl: number;
  realizedPnlToday: number;
  dailyLossToday: number;
  entriesToday: number;
  unrealizedPnl: number;
  totalPnl: number;
  positions: Array<{ instrumentKey: string; symbol: string; exchange: string | null; quantity: number; averageCost: number; marketPrice: number; marketValue: number; unrealizedPnl: number }>;
  orderCount: number;
  simulatedOnly: true;
}

export interface PortfolioBacktestTrade {
  instrumentKey: string;
  symbol: string;
  exchange: string | null;
  strategy: string;
  signalTime: string;
  entryTime: string;
  exitTime: string;
  entryIndex: number;
  exitIndex: number;
  entryPrice: number;
  exitPrice: number;
  stopPrice: number;
  targetPrice: number;
  quantity: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  rMultiple: number;
  returnPct: number;
  reason: string;
}
export interface PortfolioBacktestResult {
  engine: string;
  version: string;
  method: string;
  currency: string | null;
  strategy: string;
  instruments: number;
  instrumentKeys: string[];
  bars: number;
  firstBar: string;
  lastBar: string;
  startingCapital: number;
  endingCapital: number;
  netProfit: number;
  totalReturnPct: number;
  tradeCount: number;
  winRatePct: number;
  averageWin: number;
  averageLoss: number;
  profitFactor: number | null;
  expectancy: number;
  realizedPnl: number;
  maxDrawdownPct: number;
  maxGrossExposurePct: number;
  maxOpenPositionsObserved: number;
  feesPaid: number;
  entryAttempts: number;
  rejectedEntryCount: number;
  rejectedEntries: Array<{ instrumentKey: string; symbol: string; exchange: string | null; signalTime: string; entryTime: string; reason: string }>;
  trades: PortfolioBacktestTrade[];
  equityCurve: Array<{ timestamp: string; equity: number; cash: number; marketValue: number; grossExposurePct: number; openPositions: number }>;
  instrumentAttribution: Array<{ instrumentKey: string; symbol: string; exchange: string | null; tradeCount: number; wins: number; losses: number; netPnl: number; fees: number; winRatePct: number }>;
  reconciliation: { passed: boolean; startingCapital: number; realizedPnl: number; endingCapital: number; delta: number };
  limitations: string[];
}

export const TRADING_ENGINE_VERSION: string;
export const TRADING_LIMITS: Readonly<{ maxCsvBytes: number; maxRows: number; maxReplays: number; minBacktestBars: number; maxDefaultHoldBars: number }>;
export const STRATEGIES: readonly StrategyDefinition[];
export function getInstrumentKey(symbol: string, exchange?: string | null): string;
export function parseOhlcvCsv(text: string, options?: { defaultSymbol?: string; defaultExchange?: string }): ImportedTradingData;
export function groupBars(bars: TradingBar[]): Map<string, TradingBar[]>;
export function simpleMovingAverage(bars: TradingBar[], index: number, period: number): number | null;
export function calculateRsi(bars: TradingBar[], index: number, period?: number): number | null;
export function calculateAtr(bars: TradingBar[], index: number, period?: number): number | null;
export function strategySignal(bars: TradingBar[], index: number, strategy: string, options?: Record<string, number>): { strategy: string; label: string; reference: number } | null;
export function scanMarket(bars: TradingBar[], options?: Record<string, number>): { scannedSymbols: number; hitCount: number; hits: ScanHit[]; skipped: Array<{ instrumentKey: string; symbol: string; exchange: string | null; reason: string }>; asOf: string; sourceStatus: string; note: string };
export function backtestStrategy(bars: TradingBar[], options?: Record<string, number | string>): BacktestResult;
export function backtestPortfolio(bars: TradingBar[], options?: Record<string, number | string>): PortfolioBacktestResult;
export function simulateBacktest(backtest: BacktestResult, options?: { replays?: number; seed?: number; blockLength?: number }): MonteCarloResult;
export function calculatePositionSize(options: Record<string, number>): PositionSizeResult;
export function validateTradeRisk(options: Record<string, number | boolean>): RiskCheck;
export function simulatePaperFill(options: Record<string, number | string>): PaperFill;
export function calculatePaperPortfolio(initialCash: number, orders: PaperOrder[], markPrices?: Record<string, number>, now?: Date | string | number): PaperPortfolio;
export function checkPriceAlert(alert: { condition: "above" | "below"; targetPrice: number }, price: number): boolean;
export function buildTradingCouncil(input?: Record<string, unknown>): { engine: string; version: string; mode: string; status: string; generatedAt: string; findings: Array<{ id: string; name: string; status: string; summary: string }>; safeguards: string[] };

export interface EntryEvaluation {
  status: "no-data" | "waiting" | "triggered" | "expired";
  setup: string;
  setupLabel?: string;
  level?: number | null;
  latestClose?: number;
  latestTimestamp?: string;
  triggerBar?: TradingBar;
  triggerIndex?: number;
  entryPrice?: number;
  triggeredAt?: string;
  ageBars?: number;
  barsSeen?: number;
  barsRequired?: number;
  sourceStatus?: "user_supplied_unverified";
  barClosureStatus?: "imported_record_not_independently_confirmed";
  historical?: boolean;
  reason: string;
}
export interface ExitPlan {
  entry: number;
  stop: number;
  target: number;
  riskPerShare: number;
  targetR: number;
  rewardRisk: number;
  stopRule: string;
  stopDescription: string;
  basedOnTimestamp: string;
  sourceStatus: "user_supplied_unverified";
  note: string;
}
export function evaluateEntry(bars: TradingBar[], setup: "opening_range_breakout" | "level", options?: { level?: number; openingRangeBars?: number; expiryBars?: number }): EntryEvaluation;
export function planExitLevels(bars: TradingBar[], entryPrice: number, options?: { entryIndex?: number; stopRule?: "atr" | "opening_range_low" | "opening_range_mid" | "percent" | "price"; atrPeriod?: number; atrMultiple?: number; openingRangeBars?: number; stopPct?: number; stopPrice?: number; targetR?: number }): ExitPlan;

export interface RegimePerformanceResult {
  method: string;
  results: Array<{
    regime: string;
    tradeCount: number;
    winRatePct: number;
    netPnl: number;
    averageR: number;
    profitFactor: number | null;
    sampleStatus: "descriptive_sample" | "small_sample";
  }>;
  limitations: string[];
}
export interface WalkForwardResult {
  method: string;
  strategy: string;
  warmupBars: number;
  testBars: number;
  stepBars: number;
  foldCount: number;
  startingCapital: number;
  endingCapital: number;
  netProfit: number;
  totalReturnPct: number;
  totalTrades: number;
  folds: Array<{
    fold: number;
    startIndex: number;
    endIndex: number;
    firstTestBar: string;
    lastTestBar: string;
    startingCapital: number;
    endingCapital: number;
    netProfit: number;
    returnPct: number;
    tradeCount: number;
    winRatePct: number;
    maxDrawdownPct: number;
    profitFactor: number | null;
  }>;
  limitations: string[];
}
export function classifyMarketRegimes(bars: TradingBar[], options?: Record<string, number>): Array<{
  timestamp: string;
  index: number;
  trend: string;
  volatility: string;
  atrPct: number | null;
  baselineAtrPct: number | null;
  regime: string;
}>;
export function analyzeRegimePerformance(bars: TradingBar[], backtest: BacktestResult, options?: Record<string, number>): RegimePerformanceResult;
export function runWalkForwardEvaluation(bars: TradingBar[], options?: Record<string, number | string>): WalkForwardResult;
