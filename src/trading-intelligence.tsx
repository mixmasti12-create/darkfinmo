import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { neonClient } from "./auth-client";
import { createMarketDatasetManifest } from "../market-dataset.mjs";
import { normalizeExchangeBhavcopyFiles, type ExchangeBhavcopyVenue } from "../exchange-bhavcopy-import.mjs";
import {
  applyCorporateActions,
  summarizeCorporateActionTreatment,
  type CorporateActionApplication,
  type CorporateActionInput,
} from "../market-corporate-actions.mjs";
import {
  STRATEGIES,
  backtestStrategy,
  backtestPortfolio,
  analyzeRegimePerformance,
  buildTradingCouncil,
  runWalkForwardEvaluation,
  calculatePositionSize,
  evaluateEntry,
  planExitLevels,
  parseOhlcvCsv,
  scanMarket,
  getInstrumentKey,
  simulateBacktest,
  validateTradeRisk,
  type BacktestResult,
  type PortfolioBacktestResult,
  type EntryEvaluation,
  type ImportedTradingData,
  type MonteCarloResult,
  type PositionSizeResult,
  type RiskCheck,
} from "./trading-engine.js";
import {
  saveTradingEvidence,
  saveTradingRun,
} from "./trading-store";
import { listWorkspaceRecords, saveWorkspaceRecord, type WorkspaceRecord } from "./workspace-store";
import { buildMultiHorizonDecision } from "./multi-horizon-decision.js";
import { syncShadowForecastLedger, shadowForecastRecordKey } from "./forecast-learning-store";
import { validateStrategyTrialLedgerSet } from "./strategy-trial-ledger.mjs";
import {
  createShadowForecastRecords,
  parseShadowForecastLedger,
  reconcileShadowForecasts,
  summarizeShadowForecasts,
  type ShadowForecastRecord,
} from "./forecast-learning.js";
import "./trading-intelligence.css";

type DatasetRightsClaim =
  | "unknown_unverified"
  | "personal_noncommercial_declared"
  | "internal_research_declared"
  | "derived_outputs_declared"
  | "public_display_permission_claimed"
  | "public_redistribution_permission_claimed";

type DatasetAdjustmentTreatment =
  | "unknown_unverified"
  | "raw_unadjusted"
  | "split_adjusted"
  | "dividend_adjusted"
  | "split_and_dividend_adjusted"
  | "total_return_adjusted"
  | "provider_adjusted_unspecified"
  | "not_applicable";
type TradingTab = "scanner" | "strategy" | "portfolio" | "planner" | "learning" | "research" | "decision" | "library" | "council";
type SavedDecisionReport = WorkspaceRecord<ReturnType<typeof buildMultiHorizonDecision>>;
const SHADOW_FORECAST_STORAGE_KEY = "darkfinmo-shadow-forecast-ledger-v1";

function shadowForecastStorageKey(ownerScope: string) {
  return SHADOW_FORECAST_STORAGE_KEY + ":" + ownerScope;
}

function loadShadowForecastLedger(ownerScope: string): ShadowForecastRecord[] {
  try {
    return typeof window === "undefined"
      ? []
      : parseShadowForecastLedger(window.localStorage.getItem(shadowForecastStorageKey(ownerScope)) ?? "");
  } catch {
    return [];
  }
}

function money(value: number, currency: string | null) {
  if (!Number.isFinite(value)) return "—";
  if (!currency) return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
}

function currencyForInstrument(symbol: string, exchange: string | null): string | null {
  const venue = (exchange ?? "").trim().toUpperCase();
  if (["NSE", "BSE", "NSE FO", "BSE FO"].includes(venue) || /(?:\.NS|\.BO)$/.test(symbol.toUpperCase())) return "INR";
  if (["NASDAQ", "NYSE", "NYSE ARCA", "NYSEARCA", "NYSE AMERICAN", "AMEX"].includes(venue)) return "USD";
  if (/(?:^|[-/])(?:USD|USDT|USDC)$/.test(symbol.toUpperCase())) return "USD";
  if (/(?:^|[-/])INR$/.test(symbol.toUpperCase())) return "INR";
  return null;
}

function number(value: number, digits = 2) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(value);
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "—";
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toLocaleString() : "Timestamp unavailable";
}

function downloadJson(fileName: string, payload: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <article className="ti-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {detail ? <small>{detail}</small> : null}
    </article>
  );
}

function StatusTag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad" }) {
  return <span className={"ti-tag ti-tag-" + tone}>{children}</span>;
}

function isDecisionResearchReport(value: unknown): value is ReturnType<typeof buildMultiHorizonDecision> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return candidate.engine === "DarkFinMo multi-horizon decision research" &&
    typeof candidate.modelVersion === "string" &&
    (candidate.asOf === null || typeof candidate.asOf === "string") &&
    Array.isArray(candidate.horizons);
}

export function TradingIntelligence() {
  const [tab, setTab] = useState<TradingTab>("scanner");
  const [data, setData] = useState<ImportedTradingData | null>(null);
  const [importFormat, setImportFormat] = useState<"standard" | "google-sheets" | "nse-udiff" | "bse-udiff">("standard");
  const [googleImportSymbol, setGoogleImportSymbol] = useState("AAPL");
  const [googleImportExchange, setGoogleImportExchange] = useState("NASDAQ");
  const [activeInstrumentKey, setActiveInstrumentKey] = useState("");
  const [fileName, setFileName] = useState("");
  const [barInterval, setBarInterval] = useState("");
  const [adjustmentTreatment, setAdjustmentTreatment] = useState<DatasetAdjustmentTreatment>("unknown_unverified");
  const [sourceName, setSourceName] = useState("User-supplied source");
  const [sourceReference, setSourceReference] = useState("");
  const [rightsClaim, setRightsClaim] = useState<DatasetRightsClaim>("unknown_unverified");
  const [rightsEvidenceReference, setRightsEvidenceReference] = useState("");
  const [rawBars, setRawBars] = useState<ImportedTradingData["bars"]>([]);
  const [corporateActionJson, setCorporateActionJson] = useState("[]");
  const [appliedCorporateActions, setAppliedCorporateActions] =
    useState<CorporateActionApplication<ImportedTradingData["bars"][number]> | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("Import chronological OHLCV candles to start. No market prices are fabricated.");
  const [busy, setBusy] = useState(false);

  const [strategy, setStrategy] = useState("breakout_20d");
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [portfolioBacktest, setPortfolioBacktest] = useState<PortfolioBacktestResult | null>(null);
  const [portfolioGrossCap, setPortfolioGrossCap] = useState("80");
  const [portfolioMaxPositions, setPortfolioMaxPositions] = useState("5");
  const [simulation, setSimulation] = useState<MonteCarloResult | null>(null);
  const [walkForward, setWalkForward] = useState<ReturnType<typeof runWalkForwardEvaluation> | null>(null);
  const [regimeAnalysis, setRegimeAnalysis] = useState<ReturnType<typeof analyzeRegimePerformance> | null>(null);
  const [walkWarmupBars, setWalkWarmupBars] = useState("60");
  const [walkTestBars, setWalkTestBars] = useState("30");
  const [walkStepBars, setWalkStepBars] = useState("30");
  const [riskPct, setRiskPct] = useState("1");
  const [startingCapital, setStartingCapital] = useState("100000");
  const [feeBps, setFeeBps] = useState("10");
  const [slippageBps, setSlippageBps] = useState("5");
  const [replays, setReplays] = useState("10000");
  const [seed, setSeed] = useState("19");

  const [entry, setEntry] = useState("");
  const [entrySetup, setEntrySetup] = useState<"opening_range_breakout" | "level">("opening_range_breakout");
  const [entryLevel, setEntryLevel] = useState("");
  const [entryExpiryBars, setEntryExpiryBars] = useState("3");
  const [exitStopRule, setExitStopRule] = useState("opening_range_low");
  const [exitTargetR, setExitTargetR] = useState("2");
  const [stop, setStop] = useState("");
  const [target, setTarget] = useState("");
  const [maxLoss, setMaxLoss] = useState("1000");
  const [maxPositionPct, setMaxPositionPct] = useState("25");
  const [maxDailyLoss, setMaxDailyLoss] = useState("3000");
  const [dailyLossSoFar, setDailyLossSoFar] = useState("0");
  const [quantityStep, setQuantityStep] = useState("1");
  const [tradesToday, setTradesToday] = useState("0");
  const [maxTradesPerDay, setMaxTradesPerDay] = useState("5");
  const [researchTitle, setResearchTitle] = useState("");
  const [researchUrl, setResearchUrl] = useState("");
  const [researchNotes, setResearchNotes] = useState("");
  const [researchStatus, setResearchStatus] = useState("Save only source links and your own notes. DarkFinMo does not scrape or verify the linked page.");
  const [council, setCouncil] = useState<ReturnType<typeof buildTradingCouncil> | null>(null);
  const [decisionReport, setDecisionReport] =
    useState<ReturnType<typeof buildMultiHorizonDecision> | null>(null);
  const [localForecastOwnerScope, setLocalForecastOwnerScope] = useState("anonymous");
  const [shadowForecasts, setShadowForecasts] = useState<ShadowForecastRecord[]>(() => loadShadowForecastLedger("anonymous"));
  const [cloudShadowForecasts, setCloudShadowForecasts] = useState<ShadowForecastRecord[]>([]);
  const [cloudRecordCount, setCloudRecordCount] = useState<number | null>(null);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState("Forecasts stay in this browser until you explicitly sync them to your signed-in account.");
  const [shadowForecastStatus, setShadowForecastStatus] = useState("No prospective shadow forecasts have been recorded in this browser yet.");
  const [trialInventoryComplete, setTrialInventoryComplete] = useState(false);
  const [trialMatrixJson, setTrialMatrixJson] = useState("");
  const [trialMatrixStatus, setTrialMatrixStatus] = useState("No comparable trial-return matrix has been validated.");
  const [validatedTrialMatrix, setValidatedTrialMatrix] = useState<ReturnType<typeof validateStrategyTrialLedgerSet> | null>(null);
  const [decisionSaveStatus, setDecisionSaveStatus] = useState("");
  const [savedDecisionReports, setSavedDecisionReports] = useState<SavedDecisionReport[]>([]);
  const [libraryStatus, setLibraryStatus] = useState("Saved decision reports are private to your signed-in account.");
  const [libraryBusy, setLibraryBusy] = useState(false);

  const activeInstrument = data?.instruments.find((item) => item.key === activeInstrumentKey) ?? null;
  const activeSymbol = activeInstrument?.symbol ?? "";
  const activeExchange = activeInstrument?.exchange ?? null;
  const currency = currencyForInstrument(activeSymbol, activeExchange);
  const selectedBars = useMemo(
    () => data ? data.bars.filter((bar) =>
      getInstrumentKey(bar.symbol, bar.exchange) === activeInstrumentKey
    ) : [],
    [data, activeInstrumentKey],
  );
  const lastBar = selectedBars.length ? selectedBars[selectedBars.length - 1] : null;
  const scanResult = useMemo(() => data ? scanMarket(data.bars) : null, [data]);
  const visibleShadowForecasts = useMemo(() => {
    const cloudKeys = new Set(cloudShadowForecasts.map(shadowForecastRecordKey));
    return [
      ...cloudShadowForecasts,
      ...shadowForecasts.filter((record) => !cloudKeys.has(shadowForecastRecordKey(record))),
    ].slice(-5000);
  }, [cloudShadowForecasts, shadowForecasts]);
  const forecastScorecards = useMemo(() => summarizeShadowForecasts(visibleShadowForecasts), [visibleShadowForecasts]);
  const pendingShadowForecastCount = visibleShadowForecasts.filter((record) => record.status === "pending").length;
  const scoredShadowForecastCount = visibleShadowForecasts.filter((record) => record.status === "scored").length;
  const entryEvaluation: EntryEvaluation | null = useMemo(() => {
    if (!selectedBars.length) return null;
    try {
      return evaluateEntry(selectedBars, entrySetup, {
        level: Number(entryLevel),
        openingRangeBars: 3,
        expiryBars: Number(entryExpiryBars),
      });
    } catch (caught) {
      return { status: "no-data", setup: entrySetup, reason: caught instanceof Error ? caught.message : "The entry check could not be completed." };
    }
  }, [selectedBars, entrySetup, entryLevel, entryExpiryBars]);
  const riskCheck: RiskCheck | null = useMemo(() => {
    const e = Number(entry);
    const s = Number(stop);
    const t = Number(target);
    if (!(e > 0 && s > 0 && t > 0)) return null;
    return validateTradeRisk({
      entry: e,
      stop: s,
      target: t,
      minimumRewardRisk: 1,
      dailyLoss: Number(dailyLossSoFar),
      maxDailyLoss: Number(maxDailyLoss),
      proposedRisk: Number(maxLoss) > 0 ? Number(maxLoss) : NaN,
      tradesToday: Number(tradesToday),
      maxTradesPerDay: Number(maxTradesPerDay),
      analysisOnly: true,
      dataAgeMs: lastBar ? Date.now() - lastBar.time : NaN,
    });
  }, [entry, stop, target, maxDailyLoss, maxLoss, dailyLossSoFar, tradesToday, maxTradesPerDay, lastBar]);
  const sizeResult: PositionSizeResult | null = useMemo(() => {
    const e = Number(entry);
    const s = Number(stop);
    const capital = Number(startingCapital);
    const risk = Number(maxLoss);
    if (!(e > 0 && s > 0 && e > s && capital > 0 && risk > 0)) return null;
    try {
      return calculatePositionSize({
        capital,
        availableCash: capital,
        entry: e,
        stop: s,
        maxLoss: risk,
        maxPositionPct: Number(maxPositionPct),
        feeBps: Number(feeBps),
        slippageBps: Number(slippageBps),
        quantityStep: Number(quantityStep),
        lotSize: Number(quantityStep),
      });
    } catch {
      return null;
    }
  }, [entry, stop, startingCapital, maxLoss, maxPositionPct, feeBps, slippageBps, quantityStep]);

  useEffect(() => {
    let active = true;
    const loadAccountScope = async () => {
      if (!neonClient) return;
      try {
        const session = await neonClient.auth.getSession();
        if (!active || session.error) return;
        const userId = session.data?.user?.id;
        if (typeof userId === "string" && /^[0-9a-f-]{36}$/i.test(userId)) {
          setLocalForecastOwnerScope(userId);
          setShadowForecasts(loadShadowForecastLedger(userId));
        }
      } catch {
        // Keep the anonymous device-only journal visible if session lookup fails.
      }
    };
    const onSignedIn = () => { void loadAccountScope(); };
    const onSignedOut = () => {
      setCloudShadowForecasts([]);
      setCloudRecordCount(null);
      setLocalForecastOwnerScope("anonymous");
      setShadowForecasts(loadShadowForecastLedger("anonymous"));
      setCloudSyncStatus("Signed out. Account-specific forecasts are hidden; anonymous device forecasts remain on this device.");
    };
    document.addEventListener("darkfinmo:account-signed-in", onSignedIn);
    document.addEventListener("darkfinmo:account-signed-out", onSignedOut);
    void loadAccountScope();
    return () => {
      active = false;
      document.removeEventListener("darkfinmo:account-signed-in", onSignedIn);
      document.removeEventListener("darkfinmo:account-signed-out", onSignedOut);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(shadowForecastStorageKey(localForecastOwnerScope), JSON.stringify(shadowForecasts));
    } catch {
      setShadowForecastStatus("Browser storage is unavailable. Forecast tracking remains in memory until this page closes.");
    }
  }, [shadowForecasts, localForecastOwnerScope]);

  useEffect(() => {
    if (!lastBar) return;
    setEntry(String(lastBar.close));
    setEntryLevel(String(lastBar.close));
    const riskDistance = Math.max(lastBar.close * 0.01, lastBar.high - lastBar.low);
    setStop(String(Math.max(0.01, lastBar.close - riskDistance)));
    setTarget(String(lastBar.close + riskDistance * 2));
    setBacktest(null);
    setPortfolioBacktest(null);
    setSimulation(null);
    setWalkForward(null);
    setRegimeAnalysis(null);
  }, [activeInstrumentKey, data?.importedAt]);

  function chooseTab(next: TradingTab) {
    setTab(next);
    setError("");
  }

  function updateBarInterval(value: string) {
    setBarInterval(value);
    setBacktest(null);
    setSimulation(null);
    setWalkForward(null);
    setRegimeAnalysis(null);
    setDecisionReport(null);
    setDecisionSaveStatus("");
    setValidatedTrialMatrix(null);
    setTrialInventoryComplete(false);
    setTrialMatrixStatus(
      value.trim()
        ? "Bar interval changed. The previous dataset identity and trial-matrix validation are no longer current."
        : "Bar interval is undeclared. The canonical manifest will preserve the unknown interval state."
    );
    setMessage(
      value.trim()
        ? "Bar interval declared as \"" + value.trim() + "\" by the user. It remains unverified; rerun research before saving evidence."
        : "Bar interval left undeclared. No frequency is inferred from timestamps."
    );
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const fileInput = event.currentTarget;
    const files = Array.from(fileInput.files ?? []);
    if (!files.length) return;
    setBusy(true);
    setError("");
    setBacktest(null);
    setSimulation(null);
    setCouncil(null);
    setDecisionReport(null);
    setDecisionSaveStatus("");
    try {
      let parsed: ImportedTradingData;
      let interval = "";
      let source = "User-supplied source";
      let sourceReferenceValue = "";
      let displayName = files[0].name;
      let importMessage = "";

      if (importFormat === "standard" || importFormat === "google-sheets") {
        if (files.length !== 1) throw new Error("Choose one OHLCV CSV file at a time.");
        const csvText = await files[0].text();
        if (importFormat === "google-sheets") {
          const symbol = googleImportSymbol.trim().toUpperCase();
          const exchange = googleImportExchange.trim().toUpperCase();
          if (!symbol || !exchange) throw new Error("Enter the exact Google Finance ticker and exchange prefix used in the formula.");
          parsed = parseOhlcvCsv(csvText, { defaultSymbol: symbol, defaultExchange: exchange });
          if (parsed.instruments.length !== 1 ||
              parsed.instruments[0].symbol !== symbol ||
              parsed.instruments[0].exchange !== exchange) {
            throw new Error("The CSV does not match the single ticker and exchange declared above. Export one GOOGLEFINANCE result only.");
          }
          interval = "1d";
          source = "Google Sheets GOOGLEFINANCE (manual CSV export)";
          sourceReferenceValue = "https://support.google.com/docs/answer/3093281";
          displayName = "Google Sheets · " + exchange + ":" + symbol;
          importMessage = "Imported " + parsed.rows.toLocaleString("en-IN") +
            " daily bar(s) for " + exchange + ":" + symbol +
            " from a manually exported Google Sheets CSV. The source, historical values and use rights remain unverified; this is not a live quote feed, no data was uploaded, and professional/public display use is not enabled.";
        } else {
          parsed = parseOhlcvCsv(csvText);
          importMessage = "Imported " + parsed.rows.toLocaleString("en-IN") + " chronological bar(s) across " + parsed.instruments.length + " symbol/exchange instrument(s). Exchange identity stays separate; source and listing status remain unverified.";
        }
      } else {
        const venue: ExchangeBhavcopyVenue = importFormat === "nse-udiff" ? "NSE" : "BSE";
        const inputs = await Promise.all(files.map(async (file) => ({
          fileName: file.name,
          text: await file.text(),
        })));
        const normalized = normalizeExchangeBhavcopyFiles(inputs, venue);
        parsed = parseOhlcvCsv(normalized.csv);
        interval = "1d";
        source = venue + " Capital Market UDiFF Bhavcopy (user-selected files)";
        sourceReferenceValue = venue === "NSE"
          ? "https://www.nseindia.in/all-reports"
          : "https://www.bseindia.com/markets/marketinfo/bhavcopy";
        displayName = venue + " UDiFF · " + normalized.fileCount + " daily files";
        importMessage = "Imported " + normalized.importedRows.toLocaleString("en-IN") +
          " daily bar(s) for " + normalized.instrumentCount.toLocaleString("en-IN") +
          " stock instrument(s) from " + normalized.fileCount + " " + venue + " UDiFF file(s). " +
          normalized.skippedNonCashRows.toLocaleString("en-IN") + " non-cash row(s), " +
          normalized.skippedNonStockRows.toLocaleString("en-IN") + " non-stock row(s), " +
          normalized.skippedUnsupportedSeriesRows.toLocaleString("en-IN") + " unsupported series/group row(s), " +
          normalized.skippedUnpricedRows.toLocaleString("en-IN") + " unpriced row(s), and " +
          normalized.droppedSingleObservationSymbols.toLocaleString("en-IN") +
          " single-observation instrument(s) were excluded. Data and rights remain user-supplied and unverified; nothing was uploaded.";
      }

      setRawBars(parsed.bars);
      setData(parsed);
      setAppliedCorporateActions(null);
      setCorporateActionJson("[]");
      setBarInterval(interval);
      setAdjustmentTreatment("unknown_unverified");
      setSourceName(source);
      setSourceReference(sourceReferenceValue);
      setRightsClaim("unknown_unverified");
      setRightsEvidenceReference("");
      setActiveInstrumentKey(parsed.instruments[0]?.key ?? "");
      setFileName(displayName);
      setMessage(importMessage);
    } catch (caught) {
      setData(null);
      setRawBars([]);
      setAppliedCorporateActions(null);
      setBarInterval("");
      setActiveInstrumentKey("");
      setFileName("");
      setError(caught instanceof Error ? caught.message : "The OHLCV file could not be imported.");
      setMessage("No data was accepted. Correct the file and import again.");
    } finally {
      setBusy(false);
      fileInput.value = "";
    }
  }

  function applyImportedCorporateActions() {
    if (!data || !rawBars.length) return;
    setError("");
    setBusy(true);
    try {
      if (corporateActionJson.length > 80_000) {
        throw new Error("Corporate-action JSON exceeds the 80 KiB input limit.");
      }
      const parsed: unknown = JSON.parse(corporateActionJson);
      if (!Array.isArray(parsed)) {
        throw new Error("Corporate-action input must be a JSON array of event objects.");
      }
      const result = applyCorporateActions(rawBars, parsed as CorporateActionInput[]);
      setData({ ...data, bars: result.bars });
      setAppliedCorporateActions(result);
      setBacktest(null);
      setSimulation(null);
      setWalkForward(null);
      setRegimeAnalysis(null);
      const adjustedRows = result.events.reduce((total, event) => total + event.affectedRows, 0);
      setMessage(
        "Applied " + result.eventCount + " user-supplied corporate-action event(s) to " +
        adjustedRows + " historical bar rows. Source events remain unverified; this is a backward price-adjusted series, not a total-return portfolio simulation.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Corporate-action events could not be applied.");
      setMessage("The currently displayed bars were not changed. Correct the event data or reset to the original CSV.");
    } finally {
      setBusy(false);
    }
  }

  function resetCorporateActionAdjustments() {
    if (!data || !rawBars.length) return;
    setData({ ...data, bars: rawBars });
    setAppliedCorporateActions(null);
    setAdjustmentTreatment("unknown_unverified");
    setBacktest(null);
    setSimulation(null);
    setWalkForward(null);
    setRegimeAnalysis(null);
    setError("");
    setMessage("Restored all imported OHLCV bars to their original CSV values. No corporate-action transformation is applied.");
  }

  function runBacktest() {
    if (!selectedBars.length) return;
    setBusy(true);
    setError("");
    try {
      const result = backtestStrategy(selectedBars, {
        strategy,
        startingCapital: Number(startingCapital),
        riskPct: Number(riskPct),
        feeBps: Number(feeBps),
        slippageBps: Number(slippageBps),
        targetR: 2,
        holdBars: 20,
        maxPositionPct: Number(maxPositionPct),
      });
      setBacktest(result);
      setRegimeAnalysis(analyzeRegimePerformance(selectedBars, result));
      setWalkForward(null);
      setSimulation(null);
      setMessage(result.tradeCount
        ? "Backtest complete. Signals were evaluated at bar close and simulated entries were filled at the next bar open."
        : "Backtest completed but produced no entries. Try another strategy or a longer dataset.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The strategy backtest failed.");
    } finally {
      setBusy(false);
    }
  }

  function runPortfolioBacktest() {
    if (!data || data.instruments.length < 2) return;
    setBusy(true);
    setError("");
    try {
      const result = backtestPortfolio(data.bars, {
        strategy,
        startingCapital: Number(startingCapital),
        riskPct: Number(riskPct),
        maxPositionPct: Number(maxPositionPct),
        maxGrossExposurePct: Number(portfolioGrossCap),
        maxOpenPositions: Number(portfolioMaxPositions),
        quantityStep: Number(quantityStep),
        feeBps: Number(feeBps),
        slippageBps: Number(slippageBps),
        holdBars: 20,
        targetR: 2,
      });
      setPortfolioBacktest(result);
      setMessage(result.tradeCount
        ? "Portfolio backtest reconciled. Signals used completed bars; each entry used the next available bar for that instrument."
        : "Portfolio backtest completed without entries. Try a different strategy or a longer imported history.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The portfolio backtest failed.");
    } finally {
      setBusy(false);
    }
  }

  function runWalkForward() {
    if (!selectedBars.length) return;
    setBusy(true);
    setError("");
    try {
      const result = runWalkForwardEvaluation(selectedBars, {
        strategy,
        startingCapital: Number(startingCapital),
        riskPct: Number(riskPct),
        feeBps: Number(feeBps),
        slippageBps: Number(slippageBps),
        targetR: 2,
        holdBars: 20,
        maxPositionPct: Number(maxPositionPct),
        warmupBars: Number(walkWarmupBars),
        testBars: Number(walkTestBars),
        stepBars: Number(walkStepBars),
      });
      setWalkForward(result);
      setMessage("Walk-forward evaluation completed on later chronological folds using fixed strategy parameters. No parameter optimization or future data was used to select the rules.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Walk-forward evaluation failed.");
    } finally {
      setBusy(false);
    }
  }

  function runSimulation() {
    if (!backtest) return;
    setError("");
    try {
      const result = simulateBacktest(backtest, { replays: Number(replays), seed: Number(seed), blockLength: 3 });
      setSimulation(result);
      setMessage("Moving-block resampling finished. These are scenario distributions based on historical simulated trades, not future price probabilities.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The simulation could not be completed.");
    }
  }

  async function saveBacktestToAccount() {
    if (!backtest || !data) return;
    setBusy(true);
    try {
      const selectedExchange = selectedBars[0]?.exchange ?? null;
      const instrumentAdjustmentEvents = (appliedCorporateActions?.events ?? []).filter(
        (event) => event.symbol === activeSymbol && event.exchange === selectedExchange,
      );
      const effectiveAdjustmentTreatment = instrumentAdjustmentEvents.length
        ? summarizeCorporateActionTreatment(instrumentAdjustmentEvents)
        : adjustmentTreatment;
      const datasetManifest = await createMarketDatasetManifest(selectedBars, {
        interval: barInterval.trim() || null,
        adjustmentTreatment: effectiveAdjustmentTreatment,
        adjustmentEvents: instrumentAdjustmentEvents,
        sourceDeclaration: {
          name: sourceName,
          reference: sourceReference,
          rightsClaim,
          rightsEvidenceReference,
        },
      });
      const dataHash = datasetManifest.contentHash;
      const saved = await saveTradingRun({
        title: fileName + " · " + activeSymbol + (activeExchange ? " · " + activeExchange : "") + " · " + backtest.strategy + " · " + new Date().toLocaleDateString(),
        strategy: backtest.strategy,
        dataHash,
        metrics: {
          datasetManifest,
          engine: backtest.engine,
          version: backtest.version,
          symbol: activeSymbol,
          exchange: activeExchange,
          instrumentKey: activeInstrumentKey,
          sourceStatus: data.sourceStatus,
          bars: backtest.bars,
          firstBar: backtest.firstBar,
          lastBar: backtest.lastBar,
          startingCapital: backtest.startingCapital,
          endingCapital: backtest.endingCapital,
          netProfit: backtest.netProfit,
          totalReturnPct: backtest.totalReturnPct,
          tradeCount: backtest.tradeCount,
          winRatePct: backtest.winRatePct,
          profitFactor: backtest.profitFactor,
          expectancy: backtest.expectancy,
          maxDrawdownPct: backtest.maxDrawdownPct,
          simulation,
          walkForward,
          regimeAnalysis,
        },
      });
      setMessage("Strategy run saved to the private account as " + saved.title + ". Canonical SHA-256 includes the source and rights declarations. Source and rights status remain user-declared / unverified; raw CSV rows were not uploaded.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The strategy run could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function saveResearchRecord() {
    if (!researchUrl.trim() || !researchTitle.trim()) {
      setError("Enter a source title and HTTPS URL.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const record = await saveTradingEvidence({
        symbol: activeSymbol || "GENERAL",
        sourceUrl: researchUrl,
        title: researchTitle,
        notes: researchNotes,
      });
      setResearchStatus("Saved source record " + record.id + ". Its content and claims remain user-supplied and unverified.");
      setResearchTitle("");
      setResearchUrl("");
      setResearchNotes("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The research record could not be saved.");
      setResearchStatus("The source was not saved. Confirm sign-in and the migration status.");
    } finally {
      setBusy(false);
    }
  }

  function validateTrialMatrix() {
    setValidatedTrialMatrix(null);
    try {
      const parsed = JSON.parse(trialMatrixJson);
      const matrix = validateStrategyTrialLedgerSet(parsed);
      setValidatedTrialMatrix(matrix);
      setTrialMatrixStatus(
        "Comparable horizon matrices validated: " + matrix.trialCount + " trials; " +
        matrix.horizons.map((ledger) => ledger.horizonBars + "-bar: " + ledger.observationCount + " aligned returns").join("; ") +
        ". DSR/PBO are still not computed.",
      );
    } catch (caught) {
      setTrialMatrixStatus(caught instanceof Error ? caught.message : "Trial matrix validation failed.");
    }
  }

  async function runDecisionResearch() {
    if (!selectedBars.length) return;
    setBusy(true);
    setError("");
    setDecisionSaveStatus("");
    try {
      const selectedExchange = selectedBars[0]?.exchange ?? null;
      const instrumentAdjustmentEvents = (appliedCorporateActions?.events ?? []).filter(
        (event) => event.symbol === activeSymbol && event.exchange === selectedExchange,
      );
      const effectiveAdjustmentTreatment = instrumentAdjustmentEvents.length
        ? summarizeCorporateActionTreatment(instrumentAdjustmentEvents)
        : adjustmentTreatment;
      const datasetManifest = await createMarketDatasetManifest(selectedBars, {
        interval: barInterval.trim() || null,
        adjustmentTreatment: effectiveAdjustmentTreatment,
        adjustmentEvents: instrumentAdjustmentEvents,
        sourceDeclaration: {
          name: sourceName,
          reference: sourceReference,
          rightsClaim,
          rightsEvidenceReference,
        },
      });
      if (validatedTrialMatrix && validatedTrialMatrix.datasetHash !== datasetManifest.contentHash.toLowerCase()) {
        throw new Error("Trial matrix dataset SHA-256 does not match the currently imported OHLCV dataset. Re-import a matrix for this exact dataset before running research.");
      }
      const report = buildMultiHorizonDecision(selectedBars, {
        horizons: [1, 5, 20],
        minAnalogueSamples: 60,
        minValidationPredictions: 60,
        transactionCostBps: 2 * (Number(feeBps) + Number(slippageBps)),
        holdoutFraction: 0.2,
        declaredTrialCount: validatedTrialMatrix ? validatedTrialMatrix.trialCount : null,
        trialInventoryComplete: trialInventoryComplete && Boolean(validatedTrialMatrix),
        datasetManifest,
      });
      setDecisionReport(report);
    } catch (caught) {
      setDecisionReport(null);
      setError(caught instanceof Error ? caught.message : "Decision research could not be completed.");
    } finally {
      setBusy(false);
    }
  }


  function recordCurrentShadowForecasts() {
    if (!decisionReport || !lastBar || !activeSymbol) {
      setShadowForecastStatus("Run Decision Research for an imported instrument before recording a forecast.");
      return;
    }
    if (!barInterval.trim()) {
      setShadowForecastStatus("Declare the imported candle interval before recording a forecast. It cannot be inferred from the timestamps.");
      return;
    }
    const idPrefix = window.crypto?.randomUUID?.();
    if (!idPrefix) {
      setShadowForecastStatus("This browser does not provide a secure random identifier. No forecast was recorded.");
      return;
    }
    try {
      const selectedExchange = selectedBars[0]?.exchange ?? null;
      const instrumentAdjustmentEvents = (appliedCorporateActions?.events ?? []).filter(
        (event) => event.symbol === activeSymbol && event.exchange === selectedExchange,
      );
      const effectiveAdjustmentTreatment = instrumentAdjustmentEvents.length
        ? summarizeCorporateActionTreatment(instrumentAdjustmentEvents)
        : adjustmentTreatment;
      const candidates = createShadowForecastRecords(decisionReport, {
        instrument: activeSymbol,
        exchange: activeExchange,
        interval: barInterval.trim(),
        sourceName,
        sourceReference,
        adjustmentTreatment: effectiveAdjustmentTreatment,
        asOfClose: lastBar.close,
        recordedAt: new Date().toISOString(),
        idPrefix,
      });
      const existingKeys = new Set(visibleShadowForecasts.map((record) =>
        [record.instrument, record.exchange ?? "", record.modelVersion, record.asOf, record.horizonBars, record.interval, record.sourceName, record.sourceReference, record.adjustmentTreatment, record.datasetFingerprint ?? ""].join("|"),
      ));
      const additions = candidates.filter((record) => !existingKeys.has(
        [record.instrument, record.exchange ?? "", record.modelVersion, record.asOf, record.horizonBars, record.interval, record.sourceName, record.sourceReference, record.adjustmentTreatment, record.datasetFingerprint ?? ""].join("|"),
      ));
      if (!additions.length) {
        setShadowForecastStatus(candidates.length
          ? "These model, instrument, source, timestamp and horizon forecasts are already recorded. Existing predictions were left unchanged."
          : "The research report has no valid probability distribution to record. Insufficient evidence remains an abstention.");
        return;
      }
      setShadowForecasts((current) => [...current, ...additions].slice(-5000));
      setShadowForecastStatus("Recorded " + additions.length + " immutable shadow forecast(s). They are experimental and are not investment recommendations.");
    } catch (caught) {
      setShadowForecastStatus(caught instanceof Error ? caught.message : "The shadow forecasts could not be recorded.");
    }
  }

  function reconcileRecordedForecasts() {
    if (!selectedBars.length || !activeSymbol) {
      setShadowForecastStatus("Import matching historical candles before reconciling forecast outcomes.");
      return;
    }
    if (!barInterval.trim()) {
      setShadowForecastStatus("Declare the imported candle interval before reconciling forecasts. An interval cannot be inferred from timestamps.");
      return;
    }
    const selectedExchange = selectedBars[0]?.exchange ?? null;
    const instrumentAdjustmentEvents = (appliedCorporateActions?.events ?? []).filter(
      (event) => event.symbol === activeSymbol && event.exchange === selectedExchange,
    );
    const effectiveAdjustmentTreatment = instrumentAdjustmentEvents.length
      ? summarizeCorporateActionTreatment(instrumentAdjustmentEvents)
      : adjustmentTreatment;
    try {
      const result = reconcileShadowForecasts(visibleShadowForecasts, selectedBars, {
        instrument: activeSymbol,
        exchange: activeExchange,
        interval: barInterval.trim(),
        sourceName,
        sourceReference,
        adjustmentTreatment: effectiveAdjustmentTreatment,
      });
      const currentCloudKeys = new Set(cloudShadowForecasts.map(shadowForecastRecordKey));
      setCloudShadowForecasts(result.records.filter((record) => currentCloudKeys.has(shadowForecastRecordKey(record))));
      setShadowForecasts(result.records.filter((record) => !currentCloudKeys.has(shadowForecastRecordKey(record))));
      setShadowForecastStatus(result.newlyScored
        ? "Scored " + result.newlyScored + " matured forecast(s) against later imported candles. Their source remains user-supplied and unverified."
        : result.blocked.length
          ? result.blocked.length + " forecast(s) were not scored because the original reference candle changed. No mismatched outcomes were recorded."
          : "No matching forecast has reached its target horizon yet, or the imported source/interval/adjustment identity does not match.");
    } catch (caught) {
      setShadowForecastStatus(caught instanceof Error ? caught.message : "Forecast outcomes could not be reconciled.");
    }
  }

  async function syncPrivateForecastHistory() {
    if (cloudSyncBusy) return;
    setCloudSyncBusy(true);
    setCloudSyncStatus("Checking your signed-in account and syncing the forecast journal…");
    try {
      const result = await syncShadowForecastLedger(visibleShadowForecasts);
      setCloudShadowForecasts(result.records);
      setShadowForecasts([]);
      setCloudRecordCount(result.cloudRecords);
      setCloudSyncStatus(
        "Private sync complete: " + result.cloudRecords + " account-owned forecast(s), " +
        result.uploaded + " newly uploaded and " + result.settled +
        " newly settled. Cloud outcomes take priority and cannot be overwritten."
      );
    } catch (caught) {
      setCloudSyncStatus(caught instanceof Error
        ? caught.message
        : "Private forecast history could not be synced. Local records have been preserved.");
    } finally {
      setCloudSyncBusy(false);
    }
  }

  function exportShadowForecastLedger() {
    downloadJson("darkfinmo-shadow-forecast-ledger.json", {
      format: "darkfinmo-shadow-forecast-ledger",
      version: 1,
      exportedAt: new Date().toISOString(),
      storage: "browser-local",
      sourceVerified: false,
      records: visibleShadowForecasts,
      note: "Prospective evaluation journal only. Exported outcomes are based on the user's imported OHLCV source and are not independently verified.",
    });
  }

  async function saveDecisionResearch() {
    if (!decisionReport) return;
    setBusy(true);
    setDecisionSaveStatus("");
    try {
      const record = await saveWorkspaceRecord(
        "experiment",
        ("Decision research · " + activeSymbol + " · " + (decisionReport.asOf ?? "undated")).slice(0, 120),
        decisionReport,
      );
      setDecisionSaveStatus("Saved to your private cloud workspace. Record " + record.id + ".");
    } catch (caught) {
      setDecisionSaveStatus(caught instanceof Error ? caught.message : "The report was not saved.");
    } finally {
      setBusy(false);
    }
  }

  async function loadSavedDecisionReports() {
    setLibraryBusy(true);
    setLibraryStatus("");
    try {
      const records = await listWorkspaceRecords<unknown>("experiment", 50);
      const matches: SavedDecisionReport[] = [];
      for (const record of records) {
        if (isDecisionResearchReport(record.payload)) {
          matches.push({ ...record, payload: record.payload });
        }
      }
      setSavedDecisionReports(matches);
      setLibraryStatus(matches.length
        ? "Loaded " + matches.length + " private decision report(s) for this account."
        : "No saved decision reports were found in this account. Save one from the Decision Research tab first.");
    } catch (caught) {
      setSavedDecisionReports([]);
      setLibraryStatus(caught instanceof Error ? caught.message : "Saved decision reports could not be loaded.");
    } finally {
      setLibraryBusy(false);
    }
  }

  function openSavedDecisionReport(record: SavedDecisionReport) {
    setDecisionReport(record.payload);
    setDecisionSaveStatus("Opened saved report from " + dateLabel(record.created_at) + ".");
    setTab("decision");
    setError("");
  }

  function runCouncil() {
    const next = buildTradingCouncil({
      bars: selectedBars,
      sourceStatus: data?.sourceStatus,
      scan: scanResult,
      backtest,
      simulation,
      risk: riskCheck,
    });
    setCouncil(next);
  }

  const tabs: Array<{ id: TradingTab; label: string }> = [
    { id: "scanner", label: "Scanner" },
    { id: "strategy", label: "Strategy Lab" },
    { id: "portfolio", label: "Portfolio Lab" },
    { id: "planner", label: "Planner & Risk" },
    { id: "learning", label: "Forecast Learning" },
    { id: "research", label: "Research" },
    { id: "decision", label: "Decision Research" },
    { id: "library", label: "Research Library" },
    { id: "council", label: "Scientist Council" },
  ];

  return (
    <section className="trading-intelligence">
      <header className="ti-header">
        <div>
          <div className="eyebrow">Financial research · Forecast intelligence</div>
          <h1>Forecast Intelligence</h1>
          <p className="sub">Research instruments, compare scenarios and evaluate prospective forecasts against later market outcomes.</p>
        </div>
        <div className="ti-header-status">
          <StatusTag tone="good">Shadow evaluation</StatusTag>
          <StatusTag tone="warn">No live quotes</StatusTag>
          <StatusTag>Local-first</StatusTag>
        </div>
      </header>

      <div className="ti-disclosure" role="note">
        <strong>Data and model status:</strong> imported data remains unverified until its origin and rights are independently checked. Shadow forecasts are experimental, do not execute trades and are scored only against later matching candles.
      </div>

      <section className="ti-import card" aria-labelledby="ti-import-title">
        <div className="ti-import-copy">
          <div className="eyebrow">Start with evidence</div>
          <h2 id="ti-import-title">Import OHLCV history</h2>
          <p>Standard CSV columns: timestamp, open, high, low, close; optional symbol, exchange and volume. Or import NSE/BSE CM UDiFF daily bhavcopy files (EQ-series only, from at least two dates). Extract NSE ZIP files before selection. Standard CSV date-times need an explicit timezone. Up to 100,000 rows and 2 MiB.</p>
          <div className="ti-import-status" role="status" aria-live="polite">{message}</div>
          {error ? <div className="ti-error" role="alert">{error}</div> : null}
          {data ? (
            <>
              <div className="ti-source-meta">
                <StatusTag tone="warn">User-supplied / unverified</StatusTag>
                <span>{fileName}</span>
                <span>{data.rows.toLocaleString("en-IN")} bars</span>
                <span>{data.instruments.length} symbol/exchange instruments</span>
                <span>Interval: {barInterval.trim() || "not declared"}</span>
              </div>
              <label className="ti-adjustment-field">
                Bar interval (self-declared)
                <input
                  type="text"
                  maxLength={32}
                  value={barInterval}
                  onChange={(event) => updateBarInterval(event.currentTarget.value)}
                  placeholder="e.g. 5m, 15m, 1h, 1d, 1wk"
                  aria-label="Bar interval (self-declared)"
                />
                <small>This value is not inferred from timestamps or independently verified. It is included in the canonical SHA-256 dataset manifest. Changing it invalidates prior backtest and decision evidence.</small>
              </label>
              <section className="ti-source-declaration" aria-labelledby="ti-source-declaration-title">
                <div>
                  <h3 id="ti-source-declaration-title">Data source and usage-rights declaration</h3>
                  <p>Record where this file came from and what your agreement allows. These fields are user assertions only: DarkFinMo does not authenticate the publisher, validate a licence, or enable public redistribution.</p>
                </div>
                <div className="ti-source-declaration-grid">
                  <label>
                    Data source / publisher
                    <input
                      maxLength={160}
                      value={sourceName}
                      onChange={(event) => setSourceName(event.currentTarget.value)}
                      placeholder="Provider, exchange, broker, or your own records"
                    />
                  </label>
                  <label>
                    Source URL or document reference
                    <input
                      maxLength={500}
                      value={sourceReference}
                      onChange={(event) => setSourceReference(event.currentTarget.value)}
                      placeholder="https://… or a document/agreement reference"
                    />
                  </label>
                  <label>
                    Your declared usage basis
                    <select value={rightsClaim} onChange={(event) => setRightsClaim(event.currentTarget.value as DatasetRightsClaim)}>
                      <option value="unknown_unverified">Unknown / not checked</option>
                      <option value="personal_noncommercial_declared">Personal / non-commercial use declared</option>
                      <option value="internal_research_declared">Internal research use declared</option>
                      <option value="derived_outputs_declared">Derived outputs only declared</option>
                      <option value="public_display_permission_claimed">Public display permission claimed</option>
                      <option value="public_redistribution_permission_claimed">Public redistribution permission claimed</option>
                    </select>
                  </label>
                  <label>
                    Agreement or rights-evidence reference
                    <input
                      maxLength={500}
                      value={rightsEvidenceReference}
                      onChange={(event) => setRightsEvidenceReference(event.currentTarget.value)}
                      placeholder="HTTPS link, agreement ID, clause or licence reference"
                    />
                  </label>
                </div>
                <small>Public display and redistribution claims require an evidence reference when the manifest is created. Even then, the manifest remains <strong>unverified</strong>; do not upload data unless your provider agreement allows this use.</small>
              </section>
              <label className="ti-adjustment-field">
                Corporate-action treatment (self-declared)
                <select value={adjustmentTreatment} onChange={(event) => setAdjustmentTreatment(event.currentTarget.value as DatasetAdjustmentTreatment)}>
                  <option value="unknown_unverified">Unknown / not verified (default)</option>
                  <option value="raw_unadjusted">Raw / unadjusted as supplied</option>
                  <option value="split_adjusted">Split-adjusted</option>
                  <option value="dividend_adjusted">Dividend-adjusted</option>
                  <option value="split_and_dividend_adjusted">Split and dividend-adjusted</option>
                  <option value="total_return_adjusted">Total-return adjusted</option>
                  <option value="provider_adjusted_unspecified">Provider-adjusted (method unspecified)</option>
                  <option value="not_applicable">Not applicable</option>
                </select>
                <small>This is a declaration about the file, not a transformation. Any events applied below take precedence for that instrument's saved manifest. Leave this unknown unless source documentation supports a choice.</small>
              </label>
              <section className="ti-corporate-actions" aria-labelledby="ti-corporate-actions-title">
                <div>
                  <h3 id="ti-corporate-actions-title">Apply supplied split / cash-dividend events</h3>
                  <p>Enter event facts from an issuer filing or exchange notice. DarkFinMo will not look up or infer missing ratios, amounts, ex-dates or previous closes.</p>
                </div>
                <label>
                  Corporate-action event JSON
                  <textarea
                    className="ti-corporate-action-json"
                    rows={6}
                    maxLength={80_000}
                    spellCheck={false}
                    value={corporateActionJson}
                    onChange={(event) => setCorporateActionJson(event.currentTarget.value)}
                    aria-describedby="ti-corporate-action-help"
                  />
                </label>
                <div className="ti-corporate-action-help" id="ti-corporate-action-help">
                  <small>
                    Split fields: type, symbol, exchange, exDate, newShares, oldShares, sourceName and sourceReference.
                    Cash-dividend fields: type, symbol, exchange, exDate, cashDividendPerShare, currency, referenceClose and referenceCloseTimestamp (an exact bar in this CSV).
                    sourceUrl is optional and must be HTTPS.
                  </small>
                  <small>Example split: {'[{"type":"split","symbol":"RELIANCE","exchange":"NSE","exDate":"2026-01-05","newShares":2,"oldShares":1,"sourceName":"Issuer notice","sourceReference":"Filing page 4"}]'}</small>
                </div>
                <div className="ti-actions">
                  <button type="button" className="btn" onClick={applyImportedCorporateActions} disabled={busy || !data}>Apply events from original CSV</button>
                  <button type="button" className="btn secondary" onClick={resetCorporateActionAdjustments} disabled={busy || !appliedCorporateActions}>Reset to raw CSV</button>
                </div>
                {appliedCorporateActions ? (
                  <div className="ti-corporate-action-result" role="status" aria-live="polite">
                    <div><StatusTag tone="warn">User-supplied / unverified</StatusTag><strong>{appliedCorporateActions.eventCount} event(s) applied</strong></div>
                    {appliedCorporateActions.events.map((event) => (
                      <p key={event.eventId}>
                        {event.symbol} · {event.type === "split" ? event.newShares + ":" + event.oldShares + " split" : event.cashDividendPerShare + " " + event.currency + " cash dividend"} · ex-date {event.exDate} · price factor {event.priceFactor.toFixed(8)} · {event.affectedRows.toLocaleString("en-IN")} pre-ex-date bar(s)
                      </p>
                    ))}
                    <small>Applied values remain derived from unverified user input. The manifest hashes the adjusted OHLCV bars and each supplied event's factors and source reference. Cash dividends are price-adjusted only; no dividend cash or reinvestment is simulated.</small>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
        <label className="ti-adjustment-field">
          Historical file format
          <select
            aria-label="Historical file format"
            value={importFormat}
            disabled={busy}
            onChange={(event) => setImportFormat(event.currentTarget.value as typeof importFormat)}
          >
            <option value="standard">Standard OHLCV CSV</option>
            <option value="google-sheets">Google Sheets · GOOGLEFINANCE CSV</option>
            <option value="nse-udiff">NSE CM UDiFF Bhavcopy CSV</option>
            <option value="bse-udiff">BSE Equity UDiFF Bhavcopy CSV</option>
          </select>
          <small>
            {importFormat === "google-sheets" ? (
              <>
                In Google Sheets, enter this formula in an empty sheet:
                {" "}
                <code>{'=GOOGLEFINANCE("' + googleImportExchange.trim().toUpperCase() + ":" + googleImportSymbol.trim().toUpperCase() + '","all",TODAY()-730,TODAY(),"DAILY")'}</code>
                {" "}
                The formula returns Date, Open, High, Low, Close and Volume where supported. Format the Date column as YYYY-MM-DD, then use File → Download → CSV. Import only one ticker per file. This is a manual personal-research path, not an automated Google feed. Google says historical values are not available through the Sheets API or Apps Script, most international exchanges are unsupported, and the service is not for financial-industry professional use. Check Google’s terms before using the data for other purposes.
              </>
            ) : (
              <>
                UDiFF imports require CSV files from at least two trading dates. For NSE, download “CM-UDiFF Common Bhavcopy Final” and extract each ZIP first. NSE imports accept EQ series; BSE imports use the Scrip Group field in SctySrs. Only CM / STK rows are imported. Files stay in this browser, and exchange download access does not grant public display or redistribution rights.
              </>
            )}
          </small>
        </label>
        {importFormat === "google-sheets" ? (
          <div className="ti-form-grid ti-form-grid-small">
            <label>
              Google Finance ticker
              <input
                value={googleImportSymbol}
                maxLength={32}
                onChange={(event) => setGoogleImportSymbol(event.currentTarget.value.toUpperCase())}
                placeholder="AAPL"
                autoComplete="off"
              />
            </label>
            <label>
              Google Finance exchange prefix
              <input
                value={googleImportExchange}
                maxLength={32}
                onChange={(event) => setGoogleImportExchange(event.currentTarget.value.toUpperCase())}
                placeholder="NASDAQ"
                autoComplete="off"
              />
            </label>
          </div>
        ) : null}
        <label className="ti-file-button">
          <input
            type="file"
            accept=".csv,text/csv"
            multiple={importFormat === "nse-udiff" || importFormat === "bse-udiff"}
            onChange={(event) => void importFile(event)}
            disabled={busy}
          />
          {busy ? "Processing…" : importFormat === "standard" ? "Choose OHLCV CSV" : importFormat === "google-sheets" ? "Choose Google Sheets CSV" : "Choose UDiFF CSV file(s)"}
        </label>
      </section>

      {data ? (
        <div className="ti-context-row">
          <label>
            Active instrument
            <select value={activeInstrumentKey} onChange={(event) => setActiveInstrumentKey(event.currentTarget.value)}>
              {data.instruments.map((instrument) => (
                <option key={instrument.key} value={instrument.key}>
                  {instrument.symbol} · {instrument.exchange ?? "Exchange unspecified"}
                </option>
              ))}
            </select>
          </label>
          <div><span>Latest imported bar</span><strong>{lastBar ? dateLabel(lastBar.timestamp) : "—"}</strong></div>
          <div><span>Reference close</span><strong>{lastBar ? money(lastBar.close, currency) : "—"}</strong></div>
          <div><span>Exchange</span><strong>{lastBar?.exchange ?? "Not supplied"}</strong></div>
        </div>
      ) : null}

      <nav className="ti-tabs" aria-label="Trading Intelligence sections">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? "active" : ""}
            aria-current={tab === item.id ? "page" : undefined}
            onClick={() => chooseTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {!data ? (
        <div className="ti-empty card">
          <h2>Waiting for historical data</h2>
          <p>Import a valid OHLCV CSV to activate the scanner, strategy evaluator, scenario analysis, investment planner and forecast-learning journal.</p>
          <p>For initial tests, use synthetic or historical data that you are permitted to use. The app will not silently request unapproved market feeds.</p>
        </div>
      ) : null}

      {tab === "scanner" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div><h2>Market scanner</h2><p>Rule-based candidate discovery on the last imported bar for each instrument.</p></div>
            <StatusTag tone={scanResult?.hitCount ? "good" : "neutral"}>{scanResult?.hitCount ?? 0} current matches</StatusTag>
          </div>
          <div className="ti-metrics">
            <Metric label="Instruments scanned" value={number(scanResult?.scannedSymbols ?? 0, 0)}/>
            <Metric label="Matching instruments" value={number(scanResult?.hitCount ?? 0, 0)}/>
            <Metric label="Latest active bars" value={number(data?.bars.length ?? 0, 0)}/>
            <Metric label="Source status" value="Unverified" detail="No provider identity inferred"/>
          </div>
          {scanResult?.hits.length ? (
            <div className="ti-table-wrap">
              <table className="ti-table">
                <thead><tr><th>Instrument</th><th>Last close</th><th>Last bar</th><th>Matched rules</th><th>Source</th></tr></thead>
                <tbody>
                  {scanResult.hits.map((hit) => (
                    <tr key={hit.instrumentKey}>
                      <td>
                        <button className="ti-text-button" type="button" onClick={() => setActiveInstrumentKey(hit.instrumentKey)}>
                          {hit.symbol} · {hit.exchange ?? "Exchange unspecified"}
                        </button>
                      </td>
                      <td>{money(hit.close, currency)}</td>
                      <td>{dateLabel(hit.timestamp)}</td>
                      <td><div className="ti-chip-list">{hit.signals.map((signal) => <StatusTag key={signal.strategy} tone="good">{signal.label}</StatusTag>)}</div></td>
                      <td><StatusTag tone="warn">Unverified import</StatusTag></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ti-empty"><strong>No current rule matches.</strong><p>That is a valid scan result. The scanner does not manufacture candidates.</p></div>
          )}
          {scanResult?.skipped.length ? (
            <details className="ti-details">
              <summary>{scanResult.skipped.length} instrument(s) have insufficient history for long-lookback rules</summary>
              <ul>{scanResult.skipped.slice(0, 20).map((item) => (
                <li key={item.instrumentKey}>{item.symbol} · {item.exchange ?? "Exchange unspecified"}: {item.reason}</li>
              ))}</ul>
            </details>
          ) : null}
          <div className="ti-rule-grid">
            {STRATEGIES.map((item) => <article key={item.id}><strong>{item.label}</strong><span>Minimum history: {item.lookback} bars</span></article>)}
          </div>
        </div>
      ) : null}

      {tab === "strategy" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div><h2>Strategy Lab & Time Machine</h2><p>Chronological historical replay with next-bar entries, fees, slippage and a conservative same-bar stop assumption.</p></div>
            <StatusTag tone="warn">Historical test only</StatusTag>
          </div>
          <div className="ti-form-grid">
            <label>Strategy
              <select value={strategy} onChange={(event) => setStrategy(event.currentTarget.value)}>
                {STRATEGIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
              </select>
            </label>
            <label>Starting capital
              <input type="number" min="1" value={startingCapital} onChange={(event) => setStartingCapital(event.currentTarget.value)}/>
            </label>
            <label>Risk per trade (%)
              <input type="number" min="0.1" max="5" step="0.1" value={riskPct} onChange={(event) => setRiskPct(event.currentTarget.value)}/>
            </label>
            <label>Max position (%)
              <input type="number" min="1" max="100" value={maxPositionPct} onChange={(event) => setMaxPositionPct(event.currentTarget.value)}/>
            </label>
            <label>Lot / quantity step
              <input type="number" min="0.000001" step="any" value={quantityStep} onChange={(event) => setQuantityStep(event.currentTarget.value)}/>
            </label>
            <label>Fees (bps per side)
              <input type="number" min="0" max="1000" value={feeBps} onChange={(event) => setFeeBps(event.currentTarget.value)}/>
            </label>
            <label>Slippage (bps per side)
              <input type="number" min="0" max="1000" value={slippageBps} onChange={(event) => setSlippageBps(event.currentTarget.value)}/>
            </label>
          </div>
          <div className="ti-actions">
            <button className="btn primary" type="button" onClick={runBacktest} disabled={!selectedBars.length || busy}>Run chronological backtest</button>
            <button className="btn" type="button" onClick={runWalkForward} disabled={!selectedBars.length || busy}>Run walk-forward evaluation</button>
            <button className="btn" type="button" onClick={() => backtest && downloadJson("darkfinmo-backtest.json", backtest)} disabled={!backtest}>Export backtest JSON</button>
            <button className="btn" type="button" onClick={() => void saveBacktestToAccount()} disabled={!backtest || busy}>Save metrics to private account</button>
          </div>
          <div className="ti-simulation-box">
            <div className="ti-section-head">
              <div><h3>Out-of-sample walk-forward</h3><p>Uses warmup history followed by sequential forward test windows. Strategy rules remain fixed; this is evaluation, not parameter optimization.</p></div>
              <StatusTag tone="warn">Chronological holdout</StatusTag>
            </div>
            <div className="ti-form-grid ti-form-grid-small">
              <label>Warmup bars
                <input type="number" min="50" step="1" value={walkWarmupBars} onChange={(event) => setWalkWarmupBars(event.currentTarget.value)}/>
              </label>
              <label>Test bars per fold
                <input type="number" min="10" step="1" value={walkTestBars} onChange={(event) => setWalkTestBars(event.currentTarget.value)}/>
              </label>
              <label>Step bars
                <input type="number" min="1" step="1" value={walkStepBars} onChange={(event) => setWalkStepBars(event.currentTarget.value)}/>
              </label>
            </div>
            <button className="btn" type="button" onClick={runWalkForward} disabled={!selectedBars.length || busy}>Evaluate fixed strategy on forward folds</button>
            {walkForward ? (
              <>
                <div className="ti-metrics">
                  <Metric label="Forward folds" value={number(walkForward.foldCount, 0)}/>
                  <Metric label="Out-of-sample trades" value={number(walkForward.totalTrades, 0)}/>
                  <Metric label="Compounded return" value={walkForward.totalReturnPct.toFixed(2) + "%"}/>
                  <Metric label="Ending capital" value={money(walkForward.endingCapital, currency)}/>
                </div>
                <div className="ti-table-wrap">
                  <table className="ti-table">
                    <thead><tr><th>Fold</th><th>Forward window</th><th>Trades</th><th>Return</th><th>Max drawdown</th><th>Ending equity</th></tr></thead>
                    <tbody>
                      {walkForward.folds.map((fold) => (
                        <tr key={fold.fold}>
                          <td>{fold.fold}</td>
                          <td>{dateLabel(fold.firstTestBar)} – {dateLabel(fold.lastTestBar)}</td>
                          <td>{fold.tradeCount}</td>
                          <td className={fold.returnPct >= 0 ? "positive" : "negative"}>{fold.returnPct.toFixed(2)}%</td>
                          <td>{fold.maxDrawdownPct.toFixed(2)}%</td>
                          <td>{money(fold.endingCapital, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details className="ti-details"><summary>Walk-forward methodology and limitations</summary><ul>{walkForward.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>
              </>
            ) : <p className="ti-helper">Requires at least 50 warmup bars and one forward window of 10 bars. Use non-overlapping test windows by setting Step bars equal to Test bars.</p>}
          </div>
          {backtest ? (
            <>
              <div className="ti-metrics">
                <Metric label="Net return" value={backtest.totalReturnPct.toFixed(2) + "%"}/>
                <Metric label="Win rate" value={backtest.winRatePct.toFixed(1) + "%"}/>
                <Metric label="Profit factor" value={backtest.profitFactor === null ? "∞" : number(backtest.profitFactor, 2)}/>
                <Metric label="Maximum drawdown" value={backtest.maxDrawdownPct.toFixed(2) + "%"}/>
                <Metric label="Completed trades" value={number(backtest.tradeCount, 0)}/>
                <Metric label="Net P&L" value={money(backtest.netProfit, currency)}/>
              </div>
              {regimeAnalysis ? (
                <div className="ti-simulation-box">
                  <div className="ti-section-head">
                    <div><h3>Market regime analysis</h3><p>Classifies each entry using prior trend and volatility data only. This is descriptive grouping, not prediction.</p></div>
                    <StatusTag tone="warn">Small samples flagged</StatusTag>
                  </div>
                  {regimeAnalysis.results.length ? (
                    <div className="ti-table-wrap">
                      <table className="ti-table">
                        <thead><tr><th>Entry regime</th><th>Trades</th><th>Win rate</th><th>Average R</th><th>Net P&amp;L</th><th>Sample status</th></tr></thead>
                        <tbody>
                          {regimeAnalysis.results.map((item) => (
                            <tr key={item.regime}>
                              <td>{item.regime}</td><td>{item.tradeCount}</td><td>{item.winRatePct.toFixed(1)}%</td>
                              <td>{item.averageR.toFixed(2)}</td><td>{money(item.netPnl, currency)}</td>
                              <td><StatusTag tone={item.sampleStatus === "descriptive_sample" ? "good" : "warn"}>{item.sampleStatus === "descriptive_sample" ? "20+ trades" : "Small sample"}</StatusTag></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="ti-helper">No completed trades are available for regime grouping.</p>}
                  <details className="ti-details"><summary>Regime classification limitations</summary><ul>{regimeAnalysis.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>
                </div>
              ) : null}
              <div className="ti-simulation-box">
                <div className="ti-section-head">
                  <div><h3>Time Machine · moving-block resampling</h3><p>Resamples completed historical trade returns in short blocks. It does not generate future prices.</p></div>
                  <StatusTag tone="warn">Scenario distribution</StatusTag>
                </div>
                <div className="ti-form-grid ti-form-grid-small">
                  <label>Simulation paths
                    <input type="number" min="100" max="100000" step="100" value={replays} onChange={(event) => setReplays(event.currentTarget.value)}/>
                  </label>
                  <label>Reproducible seed
                    <input type="number" value={seed} onChange={(event) => setSeed(event.currentTarget.value)}/>
                  </label>
                </div>
                <button className="btn primary" type="button" onClick={runSimulation} disabled={backtest.tradeCount < 5}>Run Time Machine</button>
                {simulation ? (
                  <div className="ti-metrics">
                    <Metric label="Median outcome" value={simulation.medianReturnPct.toFixed(2) + "%"}/>
                    <Metric label="5th percentile" value={simulation.percentile5ReturnPct.toFixed(2) + "%"}/>
                    <Metric label="95th percentile" value={simulation.percentile95ReturnPct.toFixed(2) + "%"}/>
                    <Metric label="Paths ending negative" value={simulation.probabilityOfLossPct.toFixed(2) + "%"}/>
                    <Metric label="Median drawdown" value={simulation.medianMaxDrawdownPct.toFixed(2) + "%"}/>
                    <Metric label="95th percentile drawdown" value={simulation.percentile95MaxDrawdownPct.toFixed(2) + "%"}/>
                  </div>
                ) : <p className="ti-helper">The Time Machine requires at least five completed historical trades. More paths do not compensate for a small or biased history.</p>}
              </div>
              <div className="ti-table-wrap">
                <table className="ti-table">
                  <thead><tr><th>Entry</th><th>Exit</th><th>Entry price</th><th>Exit price</th><th>Net P&L</th><th>Exit reason</th></tr></thead>
                  <tbody>
                    {backtest.trades.slice(-12).reverse().map((trade, index) => (
                      <tr key={trade.entryTime + "-" + index}>
                        <td>{dateLabel(trade.entryTime)}</td><td>{dateLabel(trade.exitTime)}</td>
                        <td>{money(trade.entryPrice, currency)}</td><td>{money(trade.exitPrice, currency)}</td>
                        <td className={trade.netPnl >= 0 ? "positive" : "negative"}>{money(trade.netPnl, currency)}</td><td>{trade.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details className="ti-details"><summary>Backtest limitations and assumptions</summary><ul>{backtest.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>
              {simulation ? <details className="ti-details"><summary>Time Machine methodology and limits</summary><ul>{simulation.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details> : null}
            </>
          ) : <div className="ti-empty">Run a backtest to view trade statistics. A rule match is not evidence of a profitable strategy.</div>}
        </div>
      ) : null}


      {tab === "portfolio" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div>
              <h2>Event-driven Portfolio Backtester</h2>
              <p>One shared cash ledger across imported instruments. Signals are evaluated after bar close and execute on each instrument's next available bar.</p>
            </div>
            <StatusTag tone="warn">Offline historical research · long-only</StatusTag>
          </div>
          <div className="ti-metrics">
            <Metric label="Imported instruments" value={number(data?.instruments.length ?? 0, 0)} detail="Symbol + exchange identity"/>
            <Metric label="Imported bars" value={number(data?.bars.length ?? 0, 0)} detail="User-supplied dataset"/>
            <Metric label="Currency" value={currencyForInstrument(data?.instruments[0]?.symbol ?? "", data?.instruments[0]?.exchange ?? null) ?? "Unspecified"} detail="Mixed-currency portfolios are blocked"/>
          </div>
          <div className="ti-form-grid">
            <label>Entry strategy
              <select value={strategy} onChange={(event) => setStrategy(event.currentTarget.value)}>
                {STRATEGIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
              </select>
            </label>
            <label>Starting shared cash
              <input type="number" min="1" value={startingCapital} onChange={(event) => setStartingCapital(event.currentTarget.value)}/>
            </label>
            <label>Risk per entry (% of equity)
              <input type="number" min="0.1" max="5" step="0.1" value={riskPct} onChange={(event) => setRiskPct(event.currentTarget.value)}/>
            </label>
            <label>Maximum position (% of equity)
              <input type="number" min="1" max="100" value={maxPositionPct} onChange={(event) => setMaxPositionPct(event.currentTarget.value)}/>
            </label>
            <label>Maximum gross exposure (%)
              <input type="number" min="1" max="100" value={portfolioGrossCap} onChange={(event) => setPortfolioGrossCap(event.currentTarget.value)}/>
            </label>
            <label>Maximum concurrent positions
              <input type="number" min="1" max="20" step="1" value={portfolioMaxPositions} onChange={(event) => setPortfolioMaxPositions(event.currentTarget.value)}/>
            </label>
            <label>Quantity step (user-declared)
              <input type="number" min="0.000001" step="any" value={quantityStep} onChange={(event) => setQuantityStep(event.currentTarget.value)}/>
            </label>
            <label>Fees (bps per side)
              <input type="number" min="0" max="1000" value={feeBps} onChange={(event) => setFeeBps(event.currentTarget.value)}/>
            </label>
            <label>Slippage (bps per side)
              <input type="number" min="0" max="1000" value={slippageBps} onChange={(event) => setSlippageBps(event.currentTarget.value)}/>
            </label>
          </div>
          <div className="ti-actions">
            <button className="btn primary" type="button" onClick={runPortfolioBacktest} disabled={!data || data.instruments.length < 2 || busy}>
              {busy ? "Running portfolio replay…" : "Run event-driven portfolio backtest"}
            </button>
            <button className="btn" type="button" onClick={() => portfolioBacktest && downloadJson("darkfinmo-portfolio-backtest.json", portfolioBacktest)} disabled={!portfolioBacktest}>
              Export portfolio report
            </button>
          </div>
          {data && data.instruments.length < 2 ? <p className="ti-helper">Import one OHLCV CSV with at least two symbol-and-exchange instruments. Each instrument needs at least 30 chronological bars.</p> : null}
          {portfolioBacktest ? (
            <>
              <div className="ti-metrics">
                <Metric label="Ending equity" value={number(portfolioBacktest.endingCapital) + (portfolioBacktest.currency ? " " + portfolioBacktest.currency : "")}/>
                <Metric label="Net P&L" value={(portfolioBacktest.netProfit >= 0 ? "+" : "") + number(portfolioBacktest.netProfit)} detail={portfolioBacktest.totalReturnPct.toFixed(2) + "% total return"}/>
                <Metric label="Maximum drawdown" value={portfolioBacktest.maxDrawdownPct.toFixed(2) + "%"}/>
                <Metric label="Completed trades" value={number(portfolioBacktest.tradeCount, 0)} detail={portfolioBacktest.winRatePct.toFixed(1) + "% profitable"}/>
                <Metric label="Profit factor" value={portfolioBacktest.profitFactor === null ? "No recorded losses" : portfolioBacktest.profitFactor.toFixed(2)}/>
                <Metric label="Fees paid" value={number(portfolioBacktest.feesPaid)}/>
                <Metric label="Peak gross exposure" value={portfolioBacktest.maxGrossExposurePct.toFixed(2) + "%"}/>
                <Metric label="Rejected entries" value={number(portfolioBacktest.rejectedEntryCount, 0)} detail="Risk and cash constraints"/>
              </div>
              <div className="ti-disclosure">
                <strong>Accounting reconciliation:</strong> {portfolioBacktest.reconciliation.passed ? "PASS" : "FAIL"} · ending equity {number(portfolioBacktest.reconciliation.endingCapital)} = starting cash {number(portfolioBacktest.reconciliation.startingCapital)} + realised net P&L {number(portfolioBacktest.reconciliation.realizedPnl)}. Difference: {portfolioBacktest.reconciliation.delta.toFixed(6)}.
              </div>
              <div className="ti-section-head"><div><h3>Instrument attribution</h3><p>Results are grouped by symbol and exchange; an identical ticker on NSE and BSE remains separate.</p></div></div>
              <div className="ti-table-wrap">
                <table className="ti-table">
                  <thead><tr><th>Instrument</th><th>Trades</th><th>Win rate</th><th>Net P&L</th><th>Fees</th></tr></thead>
                  <tbody>
                    {portfolioBacktest.instrumentAttribution.map((item) => (
                      <tr key={item.instrumentKey}>
                        <td>{item.symbol} · {item.exchange ?? "Exchange unspecified"}</td>
                        <td>{item.tradeCount}</td>
                        <td>{item.winRatePct.toFixed(1)}%</td>
                        <td className={item.netPnl >= 0 ? "positive" : "negative"}>{number(item.netPnl)}</td>
                        <td>{number(item.fees)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ti-section-head"><div><h3>Portfolio trade ledger</h3><p>Latest 20 completed trades. The complete ledger is in the JSON export.</p></div></div>
              <div className="ti-table-wrap">
                <table className="ti-table">
                  <thead><tr><th>Instrument</th><th>Signal</th><th>Entry</th><th>Exit</th><th>Quantity</th><th>Net P&L</th><th>Exit reason</th></tr></thead>
                  <tbody>
                    {portfolioBacktest.trades.slice(-20).reverse().map((trade, index) => (
                      <tr key={trade.instrumentKey + "-" + trade.entryTime + "-" + index}>
                        <td>{trade.symbol} · {trade.exchange ?? "—"}</td>
                        <td>{dateLabel(trade.signalTime)}</td>
                        <td>{dateLabel(trade.entryTime)}</td>
                        <td>{dateLabel(trade.exitTime)}</td>
                        <td>{number(trade.quantity, 4)}</td>
                        <td className={trade.netPnl >= 0 ? "positive" : "negative"}>{number(trade.netPnl)}</td>
                        <td>{trade.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details className="ti-details">
                <summary>Event-loop methodology and limitations</summary>
                <p>{portfolioBacktest.method}</p>
                <ul>{portfolioBacktest.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
              </details>
            </>
          ) : <div className="ti-empty">Run a portfolio replay after importing multiple instruments. No portfolio results are generated from demo prices or live market claims.</div>}
        </div>
      ) : null}

      {tab === "planner" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div><h2>Investment Planner & Risk Officer</h2><p>Define reference entry conditions, downside levels and capital limits before evaluating a plan.</p></div>
            <StatusTag tone={riskCheck?.passed ? "good" : "warn"}>{riskCheck ? (riskCheck.passed ? "PASS · checks" : "BLOCK · review required") : "Plan incomplete"}</StatusTag>
          </div>
          <section className="ti-entry-confirmation">
            <div className="ti-section-head">
              <div><h3>Completed-bar entry confirmation</h3><p>Checks the latest imported session. Candle interval and closure are not independently verified by a CSV import.</p></div>
              <StatusTag tone={entryEvaluation?.status === "triggered" ? "good" : entryEvaluation?.status === "expired" ? "bad" : "warn"}>{entryEvaluation?.status?.toUpperCase() ?? "NO DATA"}</StatusTag>
            </div>
            <div className="ti-form-grid ti-form-grid-small">
              <label>Entry setup
                <select value={entrySetup} onChange={(event) => setEntrySetup(event.currentTarget.value as "opening_range_breakout" | "level")}>
                  <option value="opening_range_breakout">15-minute opening-range breakout</option>
                  <option value="level">Explicit price-level breakout</option>
                </select>
              </label>
              {entrySetup === "level" ? <label>Trigger level
                <input type="number" min="0.000001" step="any" value={entryLevel} onChange={(event) => setEntryLevel(event.currentTarget.value)}/>
              </label> : null}
              <label>Expiry after trigger (bars)
                <input type="number" min="0" max="1000" step="1" value={entryExpiryBars} onChange={(event) => setEntryExpiryBars(event.currentTarget.value)}/>
              </label>
              <label>Stop calculation
                <select value={exitStopRule} onChange={(event) => setExitStopRule(event.currentTarget.value)}>
                  <option value="opening_range_low">Opening-range low</option>
                  <option value="opening_range_mid">Opening-range midpoint</option>
                  <option value="atr">ATR-based stop</option>
                  <option value="percent">Percentage stop</option>
                </select>
              </label>
              <label>Target (R multiple)
                <input type="number" min="0.1" max="10" step="0.1" value={exitTargetR} onChange={(event) => setExitTargetR(event.currentTarget.value)}/>
              </label>
            </div>
            <div className="ti-entry-result" role="status" aria-live="polite">
              <strong>{entryEvaluation?.reason ?? "Import OHLCV history to evaluate an entry."}</strong>
              {entryEvaluation?.level ? <span>Trigger level: {money(entryEvaluation.level, currency)}</span> : null}
              {entryEvaluation?.triggerBar ? <span>First qualifying close: {money(entryEvaluation.triggerBar.close, currency)} · {dateLabel(entryEvaluation.triggerBar.timestamp)}</span> : null}
              {entryEvaluation?.status === "triggered" ? <StatusTag tone="warn">Historical trigger · not live</StatusTag> : null}
            </div>
            <button className="btn" type="button" disabled={entryEvaluation?.status !== "triggered" || !selectedBars.length} onClick={() => {
              if (!entryEvaluation || entryEvaluation.status !== "triggered" || entryEvaluation.triggerIndex === undefined || !entryEvaluation.entryPrice) return;
              try {
                const plan = planExitLevels(selectedBars, entryEvaluation.entryPrice, {
                  entryIndex: entryEvaluation.triggerIndex,
                  stopRule: exitStopRule as "opening_range_low" | "opening_range_mid" | "atr" | "percent",
                  targetR: Number(exitTargetR),
                });
                setEntry(String(plan.entry));
                setStop(String(plan.stop));
                setTarget(String(plan.target));
                setMessage("Trade plan filled from the historical trigger and selected exit rule. Review all levels before acting outside this analysis tool.");
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : "The exit plan could not be calculated.");
              }
            }}>Use confirmed bar and calculate exits</button>
          </section>
          <div className="ti-form-grid">
            <label>Reference entry price
              <input type="number" min="0.000001" step="any" value={entry} onChange={(event) => setEntry(event.currentTarget.value)}/>
            </label>
            <label>Stop-loss price
              <input type="number" min="0.000001" step="any" value={stop} onChange={(event) => setStop(event.currentTarget.value)}/>
            </label>
            <label>Target price
              <input type="number" min="0.000001" step="any" value={target} onChange={(event) => setTarget(event.currentTarget.value)}/>
            </label>
            <label>Maximum loss per trade
              <input type="number" min="1" value={maxLoss} onChange={(event) => setMaxLoss(event.currentTarget.value)}/>
            </label>
            <label>Maximum daily loss
              <input type="number" min="1" value={maxDailyLoss} onChange={(event) => setMaxDailyLoss(event.currentTarget.value)}/>
            </label>
            <label>Other losses booked today (manual)
              <input type="number" min="0" value={dailyLossSoFar} onChange={(event) => setDailyLossSoFar(event.currentTarget.value)}/>
            </label>
            <label>Other entries today (manual)
              <input type="number" min="0" value={tradesToday} onChange={(event) => setTradesToday(event.currentTarget.value)}/>
            </label>
            <label>Maximum entries per day
              <input type="number" min="1" value={maxTradesPerDay} onChange={(event) => setMaxTradesPerDay(event.currentTarget.value)}/>
            </label>
            <label>Account capital
              <input type="number" min="1" value={startingCapital} onChange={(event) => setStartingCapital(event.currentTarget.value)}/>
            </label>
          </div>
          {sizeResult ? (
            <div className="ti-size-result">
              <div><span>Calculated quantity</span><strong>{number(sizeResult.quantity, 4)}</strong></div>
              <div><span>Estimated maximum loss</span><strong>{money(sizeResult.estimatedMaximumLoss, currency)}</strong></div>
              <div><span>Estimated notional</span><strong>{money(sizeResult.estimatedNotional, currency)}</strong></div>
              <div><span>Binding constraint</span><strong>{sizeResult.bindingConstraint}</strong></div>
              <small className="ti-helper">Quantity is a planning estimate, not an order instruction. Verify contract size, liquidity, taxes and execution assumptions independently.</small>
            </div>
          ) : <div className="ti-empty">Enter an entry above a valid stop to calculate position size.</div>}
          <div className="ti-risk-checks">
            <h3>Independent risk checks</h3>
            {riskCheck ? riskCheck.checks.map((check) => (
              <div className="ti-risk-row" key={check.id}>
                <StatusTag tone={check.passed ? (check.warning ? "warn" : "good") : "bad"}>{check.passed ? (check.warning ? "WARN" : "PASS") : "BLOCK"}</StatusTag>
                <span>{check.message}</span>
              </div>
            )) : <p className="ti-helper">Complete the entry, stop and target to run checks.</p>}
          </div>
          <details className="ti-details"><summary>Position-sizing assumptions</summary><p>Quantity is capped by maximum loss, maximum position value, declared capital, fee assumptions and slippage assumptions. Exchange lot sizes, taxes, market impact and gap risk must be configured for the instrument before treating this as an operational estimate.</p></details>
        </div>
      ) : null}

      {tab === "learning" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div><h2>Prospective Forecast Scorecard</h2><p>Record the model probabilities now, then score them only after the matching future candles are available.</p></div>
            <StatusTag tone="warn">Shadow only · no trade execution</StatusTag>
          </div>
          <div className="ti-metrics">
            <Metric label="Pending forecasts" value={number(pendingShadowForecastCount, 0)} detail="Waiting for their target horizons"/>
            <Metric label="Scored forecasts" value={number(scoredShadowForecastCount, 0)} detail="Later candles matched and evaluated"/>
            <Metric label="Model / horizon scorecards" value={number(forecastScorecards.length, 0)} detail="Kept separate by instrument and horizon"/>
            <Metric label="Storage" value={cloudRecordCount === null ? "This browser" : "Private account"} detail={cloudRecordCount === null ? "Local journal not yet synced" : cloudRecordCount + " account-owned records"}/>
          </div>
          <div className="ti-actions">
            <button className="btn primary" type="button" onClick={recordCurrentShadowForecasts} disabled={!decisionReport || !lastBar}>Record current research probabilities</button>
            <button className="btn" type="button" onClick={reconcileRecordedForecasts} disabled={!selectedBars.length || pendingShadowForecastCount === 0}>Reconcile against imported candles</button>
            <button className="btn" type="button" onClick={() => void syncPrivateForecastHistory()} disabled={cloudSyncBusy}>{cloudSyncBusy ? "Syncing private history…" : "Sync private account"}</button>
            <button className="btn" type="button" onClick={exportShadowForecastLedger} disabled={!visibleShadowForecasts.length}>Export forecast history</button>
          </div>
          <p className="ti-helper" role="status" aria-live="polite">{shadowForecastStatus}</p>
          <p className="ti-helper" role="status" aria-live="polite">{cloudSyncStatus}</p>
          {forecastScorecards.length ? (
            <div className="ti-table-wrap">
              <table className="ti-table">
                <thead><tr><th>Instrument</th><th>Model</th><th>Horizon</th><th>Scored</th><th>Source / adjustment / dataset</th><th>Brier · model / uniform / rolling prior</th><th>Log loss · model / uniform / rolling prior</th><th>Outcome mix</th><th>Calibration / diagnostic</th></tr></thead>
                <tbody>
                  {forecastScorecards.map((score) => (
                    <tr key={[score.modelVersion, score.instrument, score.exchange ?? "", score.interval, score.sourceName, score.sourceReference, score.adjustmentTreatment, score.datasetFingerprint ?? "", score.horizonBars, score.transactionCostAssumptionBpsRoundTrip].join("|")}>
                      <td>{score.instrument}{score.exchange ? " · " + score.exchange : ""}</td>
                      <td>{score.modelVersion}</td>
                      <td>{score.horizonBars} bars</td>
                      <td>{number(score.count, 0)}</td>
                      <td>{score.sourceName} · {score.adjustmentTreatment}{score.datasetFingerprint ? " · " + score.datasetFingerprint.slice(0, 10) : ""}</td>
                      <td>{score.meanBrierScore.toFixed(4)} / {score.uniformBrierScore.toFixed(4)} / {score.rollingPriorBrierScore.toFixed(4)}</td>
                      <td>{score.meanLogLossScore.toFixed(4)} / {score.uniformLogLossScore.toFixed(4)} / {score.rollingPriorLogLossScore.toFixed(4)}</td>
                      <td>UP {score.classCounts.up} · DOWN {score.classCounts.down} · HOLD {score.classCounts.hold}</td>
                      <td>
                        <StatusTag tone={score.beatsRollingPriorBaseline && score.beatsUniformBaseline ? "good" : "warn"}>
                          {score.rollingPriorForecastsWithHistory === 0
                            ? "No matured prior history"
                            : score.beatsRollingPriorBaseline
                              ? "Lower loss than rolling prior"
                              : "No rolling-prior edge yet"}
                        </StatusTag>
                        <div className="ti-helper">
                          Prior history avg {score.rollingPriorMeanHistoryCount.toFixed(1)}/{score.rollingPriorWindow}
                          {" · "}10-bin ECE {score.calibration.expectedCalibrationError.toFixed(3)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ti-empty"><strong>No prospective outcomes have been scored yet.</strong><p>Run Decision Research, record a shadow forecast, then import a later candle file from the same instrument, interval, source and adjustment treatment. The journal will wait until the full horizon has elapsed.</p></div>
          )}
          {pendingShadowForecastCount ? (
            <div className="ti-table-wrap">
              <table className="ti-table">
                <thead><tr><th>Pending forecast</th><th>Model</th><th>As of</th><th>Reference close</th><th>Horizon</th><th>Research gate</th></tr></thead>
                <tbody>
                  {visibleShadowForecasts.filter((record) => record.status === "pending").slice(-20).reverse().map((record) => (
                    <tr key={record.id}><td>{record.instrument}{record.exchange ? " · " + record.exchange : ""}</td><td>{record.modelVersion}</td><td>{dateLabel(record.asOf)}</td><td>{number(record.asOfClose, 4)}</td><td>{record.horizonBars} bars</td><td>{record.researchEligibilityStatus}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <div className="ti-disclosure"><strong>Learning boundary:</strong> this journal measures prospective model performance; it does not itself train or change model weights. The rolling-prior baseline uses up to 50 unique, already-matured outcomes from the same instrument, exchange, interval, source, dataset, horizon and cost assumption; outcomes settled after a forecast was recorded are excluded. Calibration uses ten probability bins per class, with ECE shown only as a descriptive diagnostic. Unsynced forecasts and outcomes stay in this browser until explicitly synced to the signed-in account. Every imported source remains unverified. Scores are not evidence of profitability or permission to promote a model. Model changes still require fresh chronological validation, holdout testing and the existing 20-per-class evidence floor.</div>
        </div>
      ) : null}

      {tab === "research" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div><h2>News & Company Intelligence</h2><p>Open primary and reputable sources directly; store references and your own notes without scraping or asserting unsupported facts.</p></div>
            <StatusTag tone="warn">Source verification required</StatusTag>
          </div>
          <div className="ti-link-grid">
            <a href={"https://news.google.com/search?q=" + encodeURIComponent(activeSymbol || "stock market")} target="_blank" rel="noopener noreferrer">Search latest news ↗</a>
            <a href="https://www.nseindia.com/companies-listing/corporate-filings-announcements" target="_blank" rel="noopener noreferrer">NSE corporate announcements ↗</a>
            <a href="https://www.bseindia.com/corporates/ann.html" target="_blank" rel="noopener noreferrer">BSE announcements ↗</a>
            <a href="https://www.sec.gov/edgar/search/" target="_blank" rel="noopener noreferrer">SEC EDGAR filings ↗</a>
          </div>
          <div className="ti-disclosure">Search links open external websites in a new tab. DarkFinMo does not claim to have read a headline or filing until you inspect the original source. The source record below is explicitly unverified.</div>
          <div className="ti-form-grid">
            <label>Instrument / company
              <input value={activeSymbol} readOnly/>
            </label>
            <label>Source title
              <input value={researchTitle} maxLength={240} onChange={(event) => setResearchTitle(event.currentTarget.value)} placeholder="Title from the original source"/>
            </label>
            <label className="ti-span-all">HTTPS source URL
              <input type="url" value={researchUrl} onChange={(event) => setResearchUrl(event.currentTarget.value)} placeholder="https://…"/>
            </label>
            <label className="ti-span-all">Your own research notes
              <textarea value={researchNotes} maxLength={3000} rows={4} onChange={(event) => setResearchNotes(event.currentTarget.value)} placeholder="Record what you verified, the publication time, and why it may matter."/>
            </label>
          </div>
          <div className="ti-actions">
            <button className="btn primary" type="button" onClick={() => void saveResearchRecord()} disabled={busy}>Save research evidence privately</button>
          </div>
          <p className="ti-helper" role="status">{researchStatus}</p>
          <details className="ti-details"><summary>How company fundamentals are handled</summary><p>Financial ratios and company disclosures are not inferred from a ticker alone. Import a permitted, timestamped dataset or inspect the relevant primary filing. A future provider adapter must meet data-use rights, coverage, timestamp, and quality acceptance before these figures appear as verified facts.</p></details>
        </div>
      ) : null}


      {tab === "decision" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div>
              <h2>Multi-horizon decision research</h2>
              <p>Compare 1-, 5- and 20-bar historical regime analogues. Each horizon has non-overlapping training and validation plus a separate final 20% holdout. UP, DOWN and HOLD each need at least 20 settled outcomes in the training set, validation set and separate 20% final holdout.</p>
            </div>
            <StatusTag tone="warn">Research candidate · imported data</StatusTag>
          </div>
          <p className="ti-helper">First run research without a trial matrix to obtain the canonical dataset SHA-256. Then prepare matching 1-, 5- and 20-bar net-return matrices for that exact dataset, paste the combined JSON below, validate it, attest that it includes every attempted configuration, and rerun research.</p>
          <div className="ti-holdout-audit">
            <label>Comparable strategy trial-return matrix (JSON)
              <textarea
                value={trialMatrixJson}
                onChange={(event) => {
                  setTrialMatrixJson(event.currentTarget.value);
                  setValidatedTrialMatrix(null);
                  setTrialMatrixStatus("Matrix changed; validate it again before running research.");
                }}
                rows={7}
                maxLength={2000000}
                placeholder='{"schemaVersion":1,"datasetHash":"64-character SHA-256","ledgers":[{"horizonBars":1,"returnUnit":"percent","trials":[...]},{"horizonBars":5,"returnUnit":"percent","trials":[...]},{"horizonBars":20,"returnUnit":"percent","trials":[...]}]}'
                aria-label="Comparable strategy trial-return matrix JSON"
              />
            </label>
            <div className="ti-actions">
              <button className="btn" type="button" onClick={validateTrialMatrix} disabled={!trialMatrixJson.trim() || busy}>Validate trial matrix</button>
            </div>
            <p className="ti-helper" role="status">{trialMatrixStatus}</p>
            {validatedTrialMatrix ? (
              <p className="ti-helper">Validated {validatedTrialMatrix.trialCount} unique configurations across 1-, 5- and 20-bar return matrices. Dataset and strategy provenance remain user-supplied; completeness still requires your attestation below.</p>
            ) : null}
            <label className="ti-trial-inventory-check">
              <input
                type="checkbox"
                checked={trialInventoryComplete}
                onChange={(event) => setTrialInventoryComplete(event.currentTarget.checked)}
                aria-label="I have included every strategy and parameter trial"
              />
              I attest that the matrix includes every strategy and parameter trial, including discarded variants
            </label>
          </div>
          <p className="ti-helper">The matrix validator checks comparable return dates and structure; it cannot discover omitted experiments or authenticate reported returns. Deflated Sharpe Ratio and Probability of Backtest Overfitting remain unavailable until the complete trial matrix and calculation assumptions are independently reviewed.</p>
          <div className="ti-actions">
            <button className="btn primary" type="button" onClick={runDecisionResearch} disabled={!selectedBars.length || busy}>Run decision research</button>
            <button className="btn" type="button" onClick={() => decisionReport && downloadJson("darkfinmo-decision-research-" + activeSymbol + ".json", decisionReport)} disabled={!decisionReport}>Export report</button>
            <button className="btn" type="button" onClick={() => void saveDecisionResearch()} disabled={!decisionReport || busy}>Save to private cloud</button>
          </div>
          {decisionReport ? (
            <>
              <div className="ti-council-status">
                <StatusTag tone={decisionReport.status === "eligible_research_candidate" ? "good" : decisionReport.status === "no_benchmark_edge" ? "bad" : "warn"}>
                  {decisionReport.status.replaceAll("_", " ").toUpperCase()}
                </StatusTag>
                <span>Last imported bar: {dateLabel(decisionReport.asOf)} · Calculated: {dateLabel(decisionReport.generatedAt)}</span>
              </div>
              <div className="ti-table-wrap">
                <table className="ti-table">
                  <thead>
                    <tr>
                      <th>Horizon</th><th>View</th><th>Up</th><th>Down</th><th>Flat</th>
                      <th>Mean net</th><th>5th–95th net</th><th>Analogue n</th><th>Analogue UP/DOWN/HOLD</th>
                      <th>Validation UP/DOWN/HOLD</th><th>Model Brier</th><th>Rolling prior</th><th>Uniform</th><th>Model log loss</th><th>Validation</th>
                      <th>Final holdout UP/DOWN/HOLD</th><th>Holdout</th>
                    </tr>
                  </thead>
                  <tbody>
                    {decisionReport.horizons.map((item) => (
                      <tr key={item.horizonBars}>
                        <td>{item.horizonBars} bars</td>
                        <td><StatusTag tone={item.stance === "BUY" ? "good" : item.stance === "SELL" ? "bad" : "warn"}>{item.stance}</StatusTag></td>
                        <td>{item.probabilityUpPct === null ? "—" : item.probabilityUpPct.toFixed(1) + "%"}</td>
                        <td>{item.probabilityDownPct === null ? "—" : item.probabilityDownPct.toFixed(1) + "%"}</td>
                        <td>{item.probabilityFlatPct === null ? "—" : item.probabilityFlatPct.toFixed(1) + "%"}</td>
                        <td>{item.meanNetReturnPct === null ? "—" : item.meanNetReturnPct.toFixed(2) + "%"}</td>
                        <td>{item.percentile5NetReturnPct === null || item.percentile95NetReturnPct === null ? "—" : item.percentile5NetReturnPct.toFixed(2) + "% to " + item.percentile95NetReturnPct.toFixed(2) + "%"}</td>
                        <td>{item.sampleCount.toLocaleString("en-IN")}</td>
                        <td>{item.currentClassCounts.up}/{item.currentClassCounts.down}/{item.currentClassCounts.hold}</td>
                        <td>{item.validationClassCounts.up}/{item.validationClassCounts.down}/{item.validationClassCounts.hold}</td>
                        <td>{item.modelBrierScore === null ? "—" : item.modelBrierScore.toFixed(4)}</td>
                        <td>{item.rollingPriorBrierScore === null ? "—" : item.rollingPriorBrierScore.toFixed(4)}</td>
                        <td>{item.uniformBrierScore === null ? "—" : item.uniformBrierScore.toFixed(4)}</td>
                        <td>{item.modelLogLossScore === null ? "—" : item.modelLogLossScore.toFixed(4)}</td>
                        <td>{item.validationStatus.replaceAll("_", " ")}</td>
                        <td>{item.holdoutClassCounts.up}/{item.holdoutClassCounts.down}/{item.holdoutClassCounts.hold}</td>
                        <td>{item.holdoutStatus.replaceAll("_", " ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ti-helper" role="status">{decisionSaveStatus || "Dataset hash: " + (decisionReport.datasetManifest?.contentHash ?? "unavailable") + ". Source and usage rights remain unverified. Trial inventory: " + decisionReport.selectionBiasAudit.status.replaceAll("_", " ") + "; declared trials: " + (decisionReport.selectionBiasAudit.declaredTrialCount ?? "not supplied") + ". DSR/PBO: not computed."}</p>
              <details className="ti-details">
                <summary>Method, validation windows and limitations</summary>
                <ul>{decisionReport.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
                <p>Trial selection audit: {decisionReport.selectionBiasAudit.status.replaceAll("_", " ")}; {decisionReport.selectionBiasAudit.declaredTrialCount ?? "No"} strategy trials declared. The inventory flag is self-reported. Deflated Sharpe Ratio and Probability of Backtest Overfitting are not computed because the complete set of comparable trial-return series is not available.</p>
                {decisionReport.horizons.map((item) => (
                  <p key={item.horizonBars}>
                    {item.horizonBars}-bar validation: {dateLabel(item.validationStart)} to {dateLabel(item.validationEnd)}.
                    Non-overlapping validation stride: {item.validationStrideBars} bars; considered origins: {item.validationOriginsConsidered}; scored outcomes: {item.validationPredictionCount}.
                    Model Brier improvement vs best baseline: {item.brierImprovementPct === null ? "not available" : item.brierImprovementPct.toFixed(2) + "%"}; log-loss improvement: {item.logLossImprovementPct === null ? "not available" : item.logLossImprovementPct.toFixed(2) + "%"}.
                  </p>
                ))}
                {decisionReport.horizons.map((item) => (
                  <p key={item.horizonBars + "-final-holdout"}>
                    {item.horizonBars}-bar final holdout ({(item.holdoutFraction * 100).toFixed(0)}%): {dateLabel(item.holdoutStart)} to {dateLabel(item.holdoutEnd)}.
                    Frozen training outcomes end at bar index {item.holdoutTrainingMaxTargetIndex ?? "not available"}; first holdout decision index {item.holdoutStartIndex ?? "not available"}.
                    Stride: {item.holdoutStrideBars} bars; considered origins: {item.holdoutOriginsConsidered}; scored holdout outcomes: {item.holdoutPredictionCount}.
                    Holdout UP/DOWN/HOLD: {item.holdoutClassCounts.up}/{item.holdoutClassCounts.down}/{item.holdoutClassCounts.hold}.
                    Holdout evidence status: {item.holdoutStatus.replaceAll("_", " ")}.
                    Model Brier: {item.holdoutModelBrierScore === null ? "not available" : item.holdoutModelBrierScore.toFixed(4)}; rolling prior: {item.holdoutRollingPriorBrierScore === null ? "not available" : item.holdoutRollingPriorBrierScore.toFixed(4)}; uniform: {item.holdoutUniformBrierScore === null ? "not available" : item.holdoutUniformBrierScore.toFixed(4)}.
                    Selection gate: {item.decisionEligibilityStatus.replaceAll("_", " ")}.
                  </p>
                ))}
                {decisionReport.horizons.map((item) => (
                  <div key={item.horizonBars + "-class-calibration"}>
                    <strong>{item.horizonBars}-bar class calibration gaps</strong>
                    <p>{item.classCalibrationDiagnostics.map((entry) => entry.className.toUpperCase() + ": " + (entry.absoluteGapPct === null ? "not available" : entry.absoluteGapPct.toFixed(1) + " pp")).join(" · ")}</p>
                  </div>
                ))}
              </details>
            </>
          ) : (
            <div className="ti-empty">
              <strong>Waiting for an imported dataset.</strong>
              <p>Import valid OHLCV history, declare every strategy and parameter configuration tried, then run decision research. The final 20% is kept as a separate horizon-aligned holdout; missing class evidence or an incomplete trial inventory keeps the result at ABSTAIN.</p>
            </div>
          )}
          <div className="ti-disclosure">
            <strong>Research-only:</strong> These are empirical historical frequencies and conditional return ranges, not guaranteed forecasts. Imported prices are not independently verified or live. A BUY or SELL view never places an order and cannot bypass the separate position-risk checks.
          </div>
        </div>
      ) : null}


      {tab === "library" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div>
              <h2>Private research library</h2>
              <p>Reopen decision reports that you explicitly saved to your account cloud workspace.</p>
            </div>
            <StatusTag tone="neutral">Account-scoped storage</StatusTag>
          </div>
          <div className="ti-actions">
            <button className="btn primary" type="button" onClick={() => void loadSavedDecisionReports()} disabled={libraryBusy}>
              {libraryBusy ? "Loading saved reports…" : "Load saved reports"}
            </button>
          </div>
          <p className="ti-helper" role="status">{libraryStatus}</p>
          {savedDecisionReports.length ? (
            <div className="ti-table-wrap">
              <table className="ti-table">
                <thead>
                  <tr><th>Saved report</th><th>Data cutoff</th><th>Saved at</th><th>Model status</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {savedDecisionReports.map((record) => (
                    <tr key={record.id}>
                      <td>{record.title}</td>
                      <td>{dateLabel(record.payload.asOf)}</td>
                      <td>{dateLabel(record.created_at)}</td>
                      <td>{record.payload.status.replaceAll("_", " ")}</td>
                      <td><button className="btn" type="button" onClick={() => openSavedDecisionReport(record)}>Open report</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ti-empty">
              <strong>No decision reports loaded.</strong>
              <p>Load your private cloud records above. If account storage is not configured or the workspace migration is unavailable, the exact storage error will appear here.</p>
            </div>
          )}
          <div className="ti-disclosure">
            <strong>Privacy and scope:</strong> The library reads only experiment records visible to the currently signed-in account through database row-level security. Decision reports store compact derived metrics and timestamps, not the original CSV rows or a claim that the source is live. The production database migration remains separately approval-gated.
          </div>
        </div>
      ) : null}

      {tab === "council" ? (
        <div className="ti-panel">
          <div className="ti-section-head">
            <div><h2>Trading Scientist Council</h2><p>Six deterministic reviewers challenge the data, strategy evidence, risk and source quality.</p></div>
            <StatusTag tone="warn">Rule-based · not an LLM</StatusTag>
          </div>
          <button className="btn primary" type="button" onClick={runCouncil} disabled={!data}>Run research council</button>
          {council ? (
            <>
              <div className="ti-council-status">
                <StatusTag tone={council.status === "review-ready" ? "good" : council.status === "blocked" ? "bad" : "warn"}>{council.status.toUpperCase()}</StatusTag>
                <span>Generated {dateLabel(council.generatedAt)}</span>
              </div>
              <div className="ti-council-grid">
                {council.findings.map((finding) => (
                  <article key={finding.id}>
                    <div><strong>{finding.name}</strong><StatusTag tone={finding.status === "complete" ? "good" : finding.status === "blocked" ? "bad" : "warn"}>{finding.status}</StatusTag></div>
                    <p>{finding.summary}</p>
                  </article>
                ))}
              </div>
              <div className="ti-disclosure"><strong>Safeguards</strong><ul>{council.safeguards.map((item) => <li key={item}>{item}</li>)}</ul></div>
              <button className="btn" type="button" onClick={() => downloadJson("darkfinmo-trading-council.json", council)}>Export council report</button>
            </>
          ) : <div className="ti-empty">Run the council to create an evidence-linked research review. It cannot place orders or override the risk engine.</div>}
        </div>
      ) : null}

      <footer className="ti-footer">
        <span>DarkFinMo Forecast Intelligence · research engine v1.0.0</span>
        <span>No brokerage execution · User-triggered evaluation · No guaranteed outcomes</span>
      </footer>
    </section>
  );
}
