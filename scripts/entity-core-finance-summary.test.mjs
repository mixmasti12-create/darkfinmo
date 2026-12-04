import test from "node:test";
import assert from "node:assert/strict";
import { summarizeInstrumentIntelligence } from "../src/entity-core-finance-summary.ts";

const baseline = {
  schemaVersion: 1,
  query: "AAPL",
  generatedAt: "2026-12-04T09:00:00.000Z",
  resolution: {
    status: "matched_reference_catalog",
    instrument: { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", market: "United States" },
    candidates: []
  },
  marketData: {
    status: "available",
    provider: "GetMarketHistory",
    message: "Derived historical summary only.",
    summary: {
      sample: { barsAnalyzed: 504, windowEnd: "2026-12-03T14:30:00.000Z" },
      metrics: { windowReturnPct: 12.5, dailyReturnStdDevPct: 1.4, maxDrawdownPct: -8.2, windowRangePct: 25.6 },
      technicalIndicators: {
        status: "available", trendState: "uptrend", movingAverage20DistancePct: 2.1,
        movingAverage50DistancePct: 3.4, rsi14: 58.2, rsi14State: "neutral",
        macdHistogramPctOfClose: 0.18, macdState: "positive"
      },
      chart: {
        type: "indexed_weekly_close",
        indexBase: 100,
        rawPricesReturned: false,
        points: [
          { date: "2026-11-09", indexedClose: 100 },
          { date: "2026-11-16", indexedClose: 102.5 },
          { date: "2026-11-23", indexedClose: 99.4 },
          { date: "2026-11-30", indexedClose: 104.2 }
        ]
      },
      modelResearch: {
        status: "blocked_incomplete_trial_inventory",
        modelVersion: "regime-analogue-research-v4",
        selectionBiasAuditStatus: "missing_trial_count",
        horizons: [
          {
            horizonBars: 1, stance: "ABSTAIN", probabilityUpPct: 45,
            probabilityDownPct: 35, probabilityFlatPct: 20, sampleCount: 90,
            currentClassCounts: { up: 32, down: 31, hold: 27 },
            validationStatus: "candidate_beats_benchmarks",
            holdoutStatus: "candidate_beats_benchmarks",
            decisionEligibilityStatus: "blocked_incomplete_trial_inventory"
          },
          {
            horizonBars: 5, stance: "ABSTAIN", probabilityUpPct: 48,
            probabilityDownPct: 30, probabilityFlatPct: 22, sampleCount: 60,
            currentClassCounts: { up: 21, down: 20, hold: 19 },
            validationStatus: "candidate_beats_benchmarks",
            holdoutStatus: "candidate_beats_benchmarks",
            decisionEligibilityStatus: "blocked_incomplete_trial_inventory"
          },
          {
            horizonBars: 20, stance: "ABSTAIN", probabilityUpPct: 51,
            probabilityDownPct: 27, probabilityFlatPct: 22, sampleCount: 36,
            currentClassCounts: { up: 13, down: 12, hold: 11 },
            validationStatus: "not_better_than_benchmarks",
            holdoutStatus: "insufficient_holdout_validation",
            decisionEligibilityStatus: "blocked_validation"
          }
        ]
      }
    }
  },
  fundamentals: { status: "reference_only", message: "Issuer fundamentals unavailable." },
  fiveYearHistory: { status: "not_connected", message: "No five-year OHLCV source is connected." },
  officialFilings: {
    status: "available",
    exchange: "NASDAQ",
    links: [
      { label: "SEC company filings", url: "https://www.sec.gov/edgar/browse/?CIK=0000320193" },
      { label: "Unsafe link", url: "javascript:alert(1)" }
    ]
  },
  scenarios: { status: "experimental_available", message: "Historical scenarios only." },
  investmentPlan: { status: "not_generated", message: "No validated entry, target or stop is available." },
  forecast: {
    status: "experimental_available",
    generated: true,
    validationStatus: "not_validated",
    reason: "Historical distribution only; not prospectively validated.",
    horizons: [
      {
        horizonBars: 5, generated: true, sampleCount: 96,
        probabilityUpPct: 47.9, probabilityDownPct: 32.3, probabilityFlatPct: 19.8,
        medianReturnPct: 0.31, percentile5ReturnPct: -4.1, percentile95ReturnPct: 5.4,
        evidenceStrength: "limited"
      },
      {
        horizonBars: 20, generated: true, sampleCount: 24,
        probabilityUpPct: 50, probabilityDownPct: 29.2, probabilityFlatPct: 20.8,
        medianReturnPct: 1.1, percentile5ReturnPct: -8.2, percentile95ReturnPct: 10.7,
        evidenceStrength: "very_limited"
      }
    ]
  },
  nextStep: "Review the source timestamp and ABSTAIN gates."
};

test("Entity Core finance summary includes the derived weekly sparkline and source dates", () => {
  const summary = summarizeInstrumentIntelligence(baseline);
  assert.match(summary, /Resolved instrument: AAPL · Apple Inc. · NASDAQ · United States/);
  assert.match(summary, /Weekly relative-price chart \(first week rebased to 100\):/);
  assert.match(summary, /2026-11-09 → 2026-11-30/);
  assert.match(summary, /latest index 104.2/);
  assert.match(summary, /raw candles and real-time quote not returned/);
});

test("Entity Core finance summary includes all regime-analogue horizons while preserving ABSTAIN", () => {
  const summary = summarizeInstrumentIntelligence(baseline);
  assert.match(summary, /trial=missing_trial_count/);
  assert.match(summary, /Model 1-session: ABSTAIN/);
  assert.match(summary, /Model 5-session: ABSTAIN/);
  assert.match(summary, /Model 20-session: ABSTAIN/);
  assert.match(summary, /blocked_incomplete_trial_inventory/);
  assert.match(summary, /directional=disabled/);
});

test("Entity Core finance summary distinguishes historical distributions from validated forecasts", () => {
  const summary = summarizeInstrumentIntelligence(baseline);
  assert.match(summary, /Forecast: experimental_available · generated=true · validation=not_validated/);
  assert.match(summary, /Experimental 5-session historical distribution \(96 non-overlapping samples\)/);
  assert.match(summary, /UP 47\.9% \/ DOWN 32\.3% \/ FLAT 19\.8%/);
  assert.match(summary, /Experimental 20-session historical distribution \(24 non-overlapping samples\)/);
  assert.match(summary, /not prospectively validated/);
  assert.match(summary, /Investment plan: not_generated/);
  assert.match(summary, /Recommended next evidence step:/);
});

test("Entity Core summary omits malformed chart points and unsafe filing links", () => {
  const input = structuredClone(baseline);
  input.marketData.summary.chart.points = [
    { date: "bad-date", indexedClose: 100 },
    { date: "2026-11-30", indexedClose: NaN },
    { date: "2026-12-01", indexedClose: 101 }
  ];
  const summary = summarizeInstrumentIntelligence(input);
  assert.doesNotMatch(summary, /Weekly relative-price chart/);
  assert.match(summary, /SEC company filings https:\/\/www\.sec\.gov/);
  assert.doesNotMatch(summary, /javascript:/);
});

test("Entity Core summary rejects impossible calendar dates in the weekly trend", () => {
  const input = structuredClone(baseline);
  input.marketData.summary.chart.points = [
    { date: "2026-02-28", indexedClose: 100 },
    { date: "2026-02-31", indexedClose: 102 },
    { date: "2026-03-02", indexedClose: 103 }
  ];
  const summary = summarizeInstrumentIntelligence(input);
  assert.match(summary, /2026-02-28 → 2026-03-02/);
  assert.doesNotMatch(summary, /2026-02-31/);
});

test("Entity Core finance summary is bounded for oversized/untrusted fields", () => {
  const input = structuredClone(baseline);
  input.nextStep = "N".repeat(2000);
  const summary = summarizeInstrumentIntelligence(input);
  assert.ok(summary.length <= 2200);
  assert.doesNotMatch(summary, /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/);
});
