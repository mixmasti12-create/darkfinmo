import test from "node:test";
import assert from "node:assert/strict";
import {
  createEntityCoreQuantitativeReviewMaterial,
  reviewEntityCoreQuantitativeOutput,
} from "../src/entity-core-quantitative-review.mjs";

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

function validQuantSynthesis(overrides = {}) {
  const value = {
    status: "completed",
    message: "Quant Strategist completed bounded commentary.",
    summary: "The structured material describes evidence coverage and its validation limits.",
    summaryRefs: ["Q1", "S1"],
    observations: [{ text: "The retrieved record includes an explicit source timestamp.", refs: ["S1"] }],
    gaps: ["Publisher claims remain unverified."],
    reportText: [
      "Quant Strategist local-model evidence commentary — non-directional and not investment advice",
      "",
      "The structured material describes evidence coverage and its validation limits. [Q1, S1]",
      "",
      "Evidence-coverage observations",
      "- The retrieved record includes an explicit source timestamp. [S1]",
      "",
      "Evidence gaps",
      "- Publisher claims remain unverified.",
      "",
      "The deterministic Risk Auditor checks remain authoritative. This commentary does not verify source claims or establish an investment decision.",
    ].join("\n"),
    modelInvocation: {
      invocationId: "quant-invocation-1",
      outputHash: "sha256:" + "a".repeat(64),
    },
    ...overrides,
  };
  return value;
}

test("Risk Auditor independently accepts the exact bounded Quant commentary and its invocation receipt", () => {
  const result = reviewEntityCoreQuantitativeOutput(
    createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse()),
    validQuantSynthesis(),
    ["Q1", "S1"],
    true,
  );
  assert.equal(result.verificationStatus, "passed");
  for (const checkId of [
    "quant_synthesis_summary_safe",
    "quant_synthesis_summary_citations_bound",
    "quant_synthesis_observations_safe_and_cited",
    "quant_synthesis_gaps_bounded_and_safe",
    "quant_synthesis_invocation_receipt_valid",
    "quant_synthesis_report_matches_reviewed_fields",
  ]) assert.ok(result.checks.some((item) => item.checkId === checkId && item.status === "passed"), checkId);
});

test("Risk Auditor rejects a well-formed Quant commentary hash without an exact persisted task-step invocation", () => {
  const result = reviewEntityCoreQuantitativeOutput(
    createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse()),
    validQuantSynthesis(),
    ["Q1", "S1"],
    false,
  );
  assert.equal(result.verificationStatus, "failed");
  assert.ok(result.checks.some((item) =>
    item.checkId === "quant_synthesis_invocation_persisted_for_exact_task_step" && item.status === "failed"));
});

test("Risk Auditor rejects Quant commentary with out-of-scope citations, numeric claims or changed report text", () => {
  const badCases = [
    validQuantSynthesis({ summaryRefs: ["Q1", "S2"] }),
    validQuantSynthesis({ summary: "The issuer returned 12 percent." }),
    validQuantSynthesis({ reportText: "Changed after Quant review." }),
    validQuantSynthesis({ modelInvocation: { invocationId: "bad", outputHash: "not-a-hash" } }),
  ];
  for (const synthesis of badCases) {
    const result = reviewEntityCoreQuantitativeOutput(
      createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse()),
      synthesis,
      ["Q1", "S1"],
    );
    assert.equal(result.verificationStatus, "failed");
  }
});

test("Risk Auditor records when optional Quant model commentary was unavailable without treating it as accepted", () => {
  const result = reviewEntityCoreQuantitativeOutput(
    createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse()),
    { status: "not_available", message: "No loaded browser-local model." },
    ["Q1"],
  );
  assert.equal(result.verificationStatus, "passed");
  assert.ok(result.checks.some((item) =>
    item.checkId === "quant_synthesis_commentary_not_accepted" && item.status === "not_applicable"));
});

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

test("review material can use the exact bounded Data Scout result count without retaining result payloads", () => {
  const response = stockIntelligenceResponse();
  response.research.results = [];
  const material = createEntityCoreQuantitativeReviewMaterial(response, 1);
  assert.equal(material.research.resultCount, 1);
  assert.equal(JSON.stringify(material).includes("PRIVATE PUBLISHER CLAIM"), false);
});

test("Risk Auditor preserves the bounded accepted-result count after review material normalization", () => {
  const material = createEntityCoreQuantitativeReviewMaterial(stockIntelligenceResponse());
  assert.equal(material.research.resultCount, 1);
  const result = reviewEntityCoreQuantitativeOutput(material);
  assert.equal(result.verificationStatus, "passed");
  assert.ok(result.checks.some((item) =>
    item.checkId === "research_status_matches_result_count" && item.status === "passed"));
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
