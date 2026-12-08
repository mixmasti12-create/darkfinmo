import test from "node:test";
import assert from "node:assert/strict";
import {
  createEntityCoreQuantitativeReviewMaterial,
  reviewEntityCoreQuantitativeOutput,
} from "../src/entity-core-quantitative-review.mjs";
import {
  deriveEntityCoreSourceSensitivity,
  extractEntityCoreSourceCandidates,
} from "../src/entity-core-source-candidate-sensitivity.mjs";

function stockIntelligenceResponse(overrides = {}) {
  return {
    schemaVersion: 1,
    query: "PRIVATE USER QUERY MUST NOT BE STORED",
    queryType: "instrument",
    generatedAt: "2026-12-07T08:00:00.000Z",
    resolution: {
      status: "matched_reference_catalog",
      catalogStatus: "reference_only_unverified",
      pricesIncluded: false,
      instrument: {
        symbol: "AAPL",
        exchangeId: "nasdaq-equity",
        currency: "USD",
        assetClass: "equity",
        metadataStatus: "reference_only_unverified",
        source: { url: "https://private.example/catalogue" },
      },
    },
    research: {
      status: "evidence_found",
      retrievedAt: "2026-12-07T08:00:01.000Z",
      publicationDatesVerified: false,
      results: [{
        title: "PRIVATE PUBLISHER TITLE MUST NOT BE STORED",
        url: "https://private.example/article",
        snippet: "PRIVATE PUBLISHER CLAIM MUST NOT BE STORED",
      }],
    },
    marketData: {
      status: "available",
      rawCandlesReturned: false,
      realTimeQuote: false,
      summary: {
        status: "available",
        dataMode: "historical_daily_derived_summary",
        interval: "1d",
        currency: "USD",
        retrievedAt: "2026-12-07T07:59:00.000Z",
        checkedAt: "2026-12-07T07:59:00.000Z",
        rawBarsReturnedToClient: false,
        rawSeriesIncluded: false,
        forecastGenerated: false,
        decision: "abstain",
        sample: { barsAnalyzed: 100, freshnessStatus: "delayed", latestBarAgeHours: 24 },
        metrics: { windowReturnPct: 12, dailyReturnStdDevPct: 1.2, maxDrawdownPct: -8, windowRangePct: 22 },
        modelResearch: {
          status: "blocked_incomplete_trial_inventory",
          directionalDecisionEnabled: false,
          selectionBiasAuditStatus: "missing_trial_count",
          horizons: [{
            horizonBars: 1,
            stance: "ABSTAIN",
            decisionEligibilityStatus: "blocked_incomplete_trial_inventory",
            sampleCount: 90,
          }],
        },
      },
    },
    fiveYearHistory: { status: "not_connected", message: "PRIVATE MESSAGE" },
    fundamentals: { status: "issuer_filings_reference_only", data: { privateRevenue: 123456 } },
    scenarios: { status: "not_generated", message: "PRIVATE MESSAGE" },
    investmentPlan: { status: "not_generated", message: "PRIVATE MESSAGE" },
    forecast: {
      generated: false,
      status: "abstain",
      validationStatus: "not_validated",
      reason: "PRIVATE REASON",
    },
    limitations: ["PRIVATE LIMITATION"],
    ...overrides,
  };
}

test("review material is a bounded allowlist and excludes source text, URLs, user query and private provider fields", () => {
  const material = createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse());
  assert.equal(material.materialVersion, 1);
  assert.equal(material.resolution.instrument.symbol, "AAPL");
  assert.equal(material.research.resultCount, 1);
  assert.equal(material.research.publicationDatesVerified, false);
  assert.equal(material.marketData.realTimeQuote, false);
  assert.equal(material.marketData.summary.metrics.windowReturnPct, 12);
  const serialized = JSON.stringify(material);
  for (const privateValue of [
    "PRIVATE USER QUERY",
    "PRIVATE PUBLISHER TITLE",
    "PRIVATE PUBLISHER CLAIM",
    "private.example",
    "privateRevenue",
    "PRIVATE MESSAGE",
    "PRIVATE LIMITATION",
  ]) assert.equal(serialized.includes(privateValue), false, privateValue);
});

test("Risk Auditor passes internally consistent quantitative output without claiming factual verification", () => {
  const material = createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse());
  const result = reviewEntityCoreQuantitativeOutput(material);
  assert.equal(result.verificationStatus, "passed");
  assert.ok(result.checks.length >= 12);
  assert.ok(result.checks.every((item) => ["passed", "not_applicable"].includes(item.status)));
  assert.match(result.summary, /structural checks/);
  assert.match(result.summary, /not independently verified/);
});

test("Risk Auditor fails a Quant output that claims live quotes or exposes raw price candles", () => {
  const response = stockIntelligenceResponse({
    marketData: {
      status: "available",
      rawCandlesReturned: true,
      realTimeQuote: true,
      summary: {
        status: "available",
        retrievedAt: "2026-12-07T07:59:00.000Z",
        checkedAt: "2026-12-07T07:59:00.000Z",
        rawBarsReturnedToClient: false,
        rawSeriesIncluded: false,
        forecastGenerated: false,
        decision: "abstain",
        sample: { barsAnalyzed: 100 },
        metrics: { windowReturnPct: 1, dailyReturnStdDevPct: 1, maxDrawdownPct: -2, windowRangePct: 3 },
      },
    },
  });
  const result = reviewEntityCoreQuantitativeOutput(createEntityCoreQuantitativeReviewMaterial(response));
  assert.equal(result.verificationStatus, "failed");
  assert.ok(result.checks.some((item) => item.checkId === "no_realtime_quote_claimed" && item.status === "failed"));
  assert.ok(result.checks.some((item) => item.checkId === "no_raw_candles_exposed" && item.status === "failed"));
});

test("Risk Auditor fails inconsistent forecast distributions and invalid percentile ordering", () => {
  const response = stockIntelligenceResponse({
    forecast: {
      generated: true,
      status: "experimental_available",
      validationStatus: "not_validated",
      horizons: [{
        horizonBars: 20,
        sampleCount: 24,
        probabilityUpPct: 60,
        probabilityDownPct: 30,
        probabilityFlatPct: 30,
        percentile5ReturnPct: 4,
        medianReturnPct: 2,
        percentile95ReturnPct: 1,
      }],
    },
  });
  const result = reviewEntityCoreQuantitativeOutput(createEntityCoreQuantitativeReviewMaterial(response));
  assert.equal(result.verificationStatus, "failed");
  assert.ok(result.checks.some((item) => item.checkId === "forecast_horizon_integrity" && item.status === "failed"));
});

test("Risk Auditor rejects a missing review material instead of silently accepting the Quant step", () => {
  assert.equal(createEntityCoreQuantitativeReviewMaterial(null), null);
  const result = reviewEntityCoreQuantitativeOutput(null);
  assert.equal(result.verificationStatus, "failed");
  assert.deepEqual(result.checks, [{ checkId: "review_material_present", status: "failed" }]);
});


test("Risk Auditor does not accept quantitative integrity when instrument resolution is ambiguous", () => {
  const response = stockIntelligenceResponse({
    resolution: {
      status: "ambiguous",
      catalogStatus: "reference_only_unverified",
      pricesIncluded: false,
      instrument: null,
    },
    marketData: {
      status: "not_requested",
      rawCandlesReturned: false,
      realTimeQuote: false,
      summary: null,
    },
    fundamentals: { status: "not_requested" },
  });
  const result = reviewEntityCoreQuantitativeOutput(createEntityCoreQuantitativeReviewMaterial(response));
  assert.equal(result.verificationStatus, "failed");
  assert.ok(result.checks.some((item) =>
    item.checkId === "instrument_resolution_unambiguous" && item.status === "failed"));
});

test("Risk Auditor verifies candidate-derived sensitivity only against the exact passing source Risk receipt", async () => {
  const source = {
    title: "Acme Corporation FY 2025 financial results",
    url: "https://reports.example.test/acme/fy2025",
    retrievedAt: "2026-12-09T00:00:00.000Z",
    pageTitle: "Acme Corporation FY 2025 annual report",
    pageRetrievedAt: "2026-12-09T00:00:01.000Z",
    pageExcerpt: "Acme Corporation reported revenue of USD 500 million for FY 2025.",
    pageStatus: "retrieved-unverified",
  };
  const [candidate] = await extractEntityCoreSourceCandidates([source], "finance-task-quant-risk");
  const sensitivity = await deriveEntityCoreSourceSensitivity(candidate, { sourceRiskStatus: "passed" });
  const material = createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse({
    sourceBoundSensitivity: sensitivity,
  }));
  const accepted = reviewEntityCoreQuantitativeOutput(material, {
    sourceCandidate: candidate,
    sourceRiskStatus: "passed",
    requireSourceBoundSensitivity: true,
  });
  assert.equal(accepted.verificationStatus, "passed");
  assert.ok(accepted.checks.some((item) =>
    item.checkId === "source_bound_sensitivity_review" && item.status === "passed"));

  const mismatchedCandidate = { ...candidate, sourceContentHash: "f".repeat(64) };
  const mismatch = reviewEntityCoreQuantitativeOutput(material, {
    sourceCandidate: mismatchedCandidate,
    sourceRiskStatus: "passed",
    requireSourceBoundSensitivity: true,
  });
  assert.equal(mismatch.verificationStatus, "failed");
  assert.ok(mismatch.checks.some((item) =>
    item.checkId === "source_sensitivity_source_content_and_claim_hashes_match" && item.status === "failed"));

  const missing = reviewEntityCoreQuantitativeOutput(
    createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse()),
    { sourceCandidate: candidate, sourceRiskStatus: "passed", requireSourceBoundSensitivity: true },
  );
  assert.equal(missing.verificationStatus, "failed");
  assert.ok(missing.checks.some((item) =>
    item.checkId === "source_bound_sensitivity_required" && item.status === "failed"));
});
