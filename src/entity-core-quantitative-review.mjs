const ALLOWED_RESOLUTION_STATUSES = new Set([
  "matched_reference_catalog",
  "ambiguous",
  "suggestions_only",
  "no_matches_for_requested_exchange",
  "not_found_in_reference_catalog",
]);
const ALLOWED_MARKET_STATUSES = new Set([
  "not_requested",
  "available",
  "stale",
  "disabled_or_unavailable",
  "unavailable_for_instrument",
  "user_import_required",
]);
const ALLOWED_RESEARCH_STATUSES = new Set(["evidence_found", "search_unavailable", "no_results"]);

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function text(value, maximum = 120) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : null;
}
function finite(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function boolean(value) {
  return typeof value === "boolean" ? value : null;
}
function date(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;
}
function pickHorizon(value) {
  const item = record(value);
  if (!item) return null;
  return {
    horizonBars: finite(item.horizonBars),
    stance: text(item.stance, 24),
    validationStatus: text(item.validationStatus, 80),
    holdoutStatus: text(item.holdoutStatus, 80),
    decisionEligibilityStatus: text(item.decisionEligibilityStatus, 100),
    sampleCount: finite(item.sampleCount),
    probabilityUpPct: finite(item.probabilityUpPct),
    probabilityDownPct: finite(item.probabilityDownPct),
    probabilityFlatPct: finite(item.probabilityFlatPct),
    medianReturnPct: finite(item.medianReturnPct),
    percentile5ReturnPct: finite(item.percentile5ReturnPct),
    percentile95ReturnPct: finite(item.percentile95ReturnPct),
  };
}

/**
 * Reduce the stock-intelligence response to bounded, non-content metadata.
 * Search excerpts, URLs, source claims, user query, raw candles and fundamentals
 * values are deliberately excluded. The reduction is suitable for hashing only.
 */
export function createEntityCoreQuantitativeReviewMaterial(value, acceptedResultCount = undefined) {
  const data = record(value);
  if (!data) return null;
  const resolution = record(data.resolution) ?? {};
  const instrument = record(resolution.instrument) ?? {};
  const research = record(data.research) ?? {};
  const marketData = record(data.marketData) ?? {};
  const summary = record(marketData.summary) ?? {};
  const sample = record(summary.sample) ?? {};
  const metrics = record(summary.metrics) ?? {};
  const modelResearch = record(summary.modelResearch) ?? {};
  const forecast = record(data.forecast) ?? {};
  const fundamentals = record(data.fundamentals) ?? {};
  const fiveYearHistory = record(data.fiveYearHistory) ?? {};
  const investmentPlan = record(data.investmentPlan) ?? {};
  const forecastHorizons = Array.isArray(forecast.horizons) ? forecast.horizons.slice(0, 12) : [];
  const modelHorizons = Array.isArray(modelResearch.horizons) ? modelResearch.horizons.slice(0, 12) : [];

  return {
    materialVersion: 1,
    generatedAt: date(data.generatedAt),
    queryType: text(data.queryType, 50),
    resolution: {
      status: text(resolution.status, 60),
      catalogStatus: text(resolution.catalogStatus, 60),
      pricesIncluded: boolean(resolution.pricesIncluded),
      instrument: {
        symbol: text(instrument.symbol, 24),
        exchangeId: text(instrument.exchangeId, 40),
        currency: text(instrument.currency, 12),
        assetClass: text(instrument.assetClass, 24),
        metadataStatus: text(instrument.metadataStatus, 60),
      },
    },
    research: {
      status: text(research.status, 40),
      retrievedAt: date(research.retrievedAt),
      publicationDatesVerified: boolean(research.publicationDatesVerified),
      resultCount: Number.isInteger(acceptedResultCount) && acceptedResultCount >= 0
        ? Math.min(100, acceptedResultCount)
        : Array.isArray(research.results) ? Math.min(100, research.results.length) : 0,
    },
    marketData: {
      status: text(marketData.status, 50),
      rawCandlesReturned: boolean(marketData.rawCandlesReturned),
      realTimeQuote: boolean(marketData.realTimeQuote),
      summary: Object.keys(summary).length ? {
        status: text(summary.status, 50),
        dataMode: text(summary.dataMode, 60),
        interval: text(summary.interval, 12),
        currency: text(summary.currency, 12),
        retrievedAt: date(summary.retrievedAt),
        checkedAt: date(summary.checkedAt),
        rawBarsReturnedToClient: boolean(summary.rawBarsReturnedToClient),
        rawSeriesIncluded: boolean(summary.rawSeriesIncluded),
        forecastGenerated: boolean(summary.forecastGenerated),
        decision: text(summary.decision, 30),
        sample: {
          barsAnalyzed: finite(sample.barsAnalyzed),
          freshnessStatus: text(sample.freshnessStatus, 40),
          latestBarAgeHours: finite(sample.latestBarAgeHours),
        },
        metrics: {
          windowReturnPct: finite(metrics.windowReturnPct),
          dailyReturnStdDevPct: finite(metrics.dailyReturnStdDevPct),
          maxDrawdownPct: finite(metrics.maxDrawdownPct),
          windowRangePct: finite(metrics.windowRangePct),
        },
        modelResearch: Object.keys(modelResearch).length ? {
          status: text(modelResearch.status, 80),
          directionalDecisionEnabled: boolean(modelResearch.directionalDecisionEnabled),
          selectionBiasAuditStatus: text(modelResearch.selectionBiasAuditStatus, 80),
          horizons: modelHorizons.map(pickHorizon).filter(Boolean),
        } : null,
      } : null,
    },
    fiveYearHistory: { status: text(fiveYearHistory.status, 50) },
    fundamentals: { status: text(fundamentals.status, 60) },
    scenarios: { status: text(record(data.scenarios)?.status, 60) },
    investmentPlan: { status: text(investmentPlan.status, 60) },
    forecast: {
      generated: boolean(forecast.generated),
      status: text(forecast.status, 60),
      validationStatus: text(forecast.validationStatus, 80),
      horizons: forecastHorizons.map(pickHorizon).filter(Boolean),
    },
  };
}

function check(checks, checkId, passed, notApplicable = false) {
  checks.push({
    checkId,
    status: notApplicable ? "not_applicable" : passed ? "passed" : "failed",
  });
}

const QUANT_REVIEW_DISALLOWED_ADVICE = /\b(?:buy|sell|hold|bullish|bearish|outperform|underperform|price target|target price|trade|trading|order|entry point|exit point|upside|downside|price prediction|price forecast)\b/i;
const QUANT_REVIEW_NUMERIC_OUTPUT = /[0-9%$₹€£]/;

function quantReviewText(value, maximum) {
  return typeof value === "string"
    && value.trim().length > 0
    && value.length <= maximum
    && !QUANT_REVIEW_NUMERIC_OUTPUT.test(value)
    && !QUANT_REVIEW_DISALLOWED_ADVICE.test(value);
}

function buildQuantReportText(value) {
  const summary = value.summary + " [" + value.summaryRefs.join(", ") + "]";
  return [
    "Quant Strategist local-model evidence commentary — non-directional and not investment advice",
    "",
    summary,
    ...(value.observations.length ? ["", "Evidence-coverage observations", ...value.observations.map((item) =>
      "- " + item.text + " [" + item.refs.join(", ") + "]")] : []),
    ...(value.gaps.length ? ["", "Evidence gaps", ...value.gaps.map((gap) => "- " + gap)] : []),
    "",
    "The deterministic Risk Auditor checks remain authoritative. This commentary does not verify source claims or establish an investment decision.",
  ].join("\n").slice(0, 2_600);
}

/**
 * Independently checks the exact persisted Quant Strategist commentary artifact.
 * This validates bounded fields, citations, invocation receipt and canonical
 * report reconstruction. It does not assess whether cited publisher claims are true.
 */
export function reviewEntityCoreQuantitativeSynthesis(value, allowedSourceRefs = ["Q1"], persistedInvocationMatch = false) {
  const input = record(value);
  const checks = [];
  const add = (id, passed, notApplicable = false) => check(checks, id, passed, notApplicable);
  if (!input || !["completed", "not_available", "failed", "not_applicable"].includes(input.status)) {
    add("quant_synthesis_record_present", false);
  } else if (input.status !== "completed") {
    const explicitStatus = typeof input.message === "string" && input.message.trim().length > 0 && input.message.length <= 500;
    add("quant_synthesis_status_explicit", explicitStatus);
    add("quant_synthesis_commentary_not_accepted", true, true);
    const failed = checks.some((item) => item.status === "failed");
    return {
      verificationStatus: failed ? "failed" : "passed",
      summary: explicitStatus
        ? "Quant commentary was explicitly unavailable or not accepted; no model-generated commentary was treated as verified. Deterministic quantitative material was reviewed separately."
        : "Quant commentary was not accompanied by an explicit bounded availability/failure reason.",
      checks,
    };
  } else {
    add("quant_synthesis_status_explicit",
      typeof input.message === "string" && input.message.trim().length > 0 && input.message.length <= 500);
    const allowed = new Set(Array.isArray(allowedSourceRefs)
      ? allowedSourceRefs.filter((ref) => typeof ref === "string" && /^(?:Q1|S[1-6])$/.test(ref))
      : []);
    allowed.add("Q1");
    const summaryValid = quantReviewText(input.summary, 700);
    add("quant_synthesis_summary_safe", summaryValid);
    const summaryRefs = Array.isArray(input.summaryRefs) ? input.summaryRefs : [];
    const summaryRefsValid = summaryRefs.length >= 1 && summaryRefs.length <= 3
      && summaryRefs.every((ref) => typeof ref === "string" && allowed.has(ref))
      && summaryRefs.includes("Q1");
    add("quant_synthesis_summary_citations_bound", summaryRefsValid);
    const observations = Array.isArray(input.observations) ? input.observations : [];
    const observationsValid = observations.length <= 4 && observations.every((item) =>
      record(item) && quantReviewText(item.text, 260)
        && Array.isArray(item.refs) && item.refs.length >= 1 && item.refs.length <= 3
        && item.refs.every((ref) => typeof ref === "string" && allowed.has(ref)));
    add("quant_synthesis_observations_safe_and_cited", observationsValid);
    const gaps = Array.isArray(input.gaps) ? input.gaps : [];
    const gapsValid = gaps.length <= 5 && gaps.every((gap) => quantReviewText(gap, 180));
    add("quant_synthesis_gaps_bounded_and_safe", gapsValid);
    const invocation = record(input.modelInvocation);
    const invocationValid = invocation
      && typeof invocation.invocationId === "string" && invocation.invocationId.trim().length > 0
      && invocation.invocationId.length <= 180
      && typeof invocation.outputHash === "string" && /^sha256:[a-f0-9]{64}$/.test(invocation.outputHash);
    add("quant_synthesis_invocation_receipt_valid", Boolean(invocationValid));
    add("quant_synthesis_invocation_persisted_for_exact_task_step", persistedInvocationMatch === true);
    const expectedReport = summaryValid && summaryRefsValid && observationsValid && gapsValid
      ? buildQuantReportText({
          summary: input.summary,
          summaryRefs: [...new Set(summaryRefs)],
          observations: observations.map((item) => ({ text: item.text, refs: [...new Set(item.refs)] })),
          gaps,
        })
      : null;
    add("quant_synthesis_report_matches_reviewed_fields",
      typeof input.reportText === "string" && input.reportText.length > 0
        && input.reportText.length <= 2_600 && expectedReport !== null
        && input.reportText === expectedReport);
  }
  const failed = checks.filter((item) => item.status === "failed");
  return {
    verificationStatus: failed.length ? "failed" : "passed",
    summary: failed.length
      ? "Quant Strategist commentary review failed " + failed.length + " independent integrity check(s): "
        + failed.map((item) => item.checkId).join(", ") + "."
      : "Quant Strategist commentary passed independent structural checks for bounded non-directional language, exact supplied citations, report reconstruction and persisted model invocation identity. Underlying source claims were not verified.",
    checks,
  };
}

/**
 * Deterministic structural review only. It validates response consistency and
 * safety gates; it does not verify underlying source claims, issuers or prices.
 * When the exact Quant commentary is supplied, its citation and invocation
 * contract is independently checked as part of the same Risk result.
 */
export function reviewEntityCoreQuantitativeOutput(material, quantitativeSynthesis, allowedSourceRefs = ["Q1"], persistedInvocationMatch = false) {
  const input = record(material);
  const checks = [];
  if (!input || input.materialVersion !== 1) {
    return {
      verificationStatus: "failed",
      summary: "Quantitative-output integrity review failed: structured review material is missing or unsupported.",
      checks: [{ checkId: "review_material_present", status: "failed" }],
    };
  }

  check(checks, "review_material_present", true);
  check(checks, "generated_timestamp_valid", Boolean(date(input.generatedAt)));
  const resolution = record(input.resolution) ?? {};
  check(checks, "instrument_resolution_status_known", ALLOWED_RESOLUTION_STATUSES.has(resolution.status));
  check(checks, "instrument_resolution_unambiguous",
    resolution.status === "matched_reference_catalog"
      && typeof resolution.instrument?.symbol === "string" && Boolean(resolution.instrument.symbol)
      && typeof resolution.instrument?.exchangeId === "string" && Boolean(resolution.instrument.exchangeId));
  check(checks, "instrument_catalog_not_treated_as_verified",
    resolution.catalogStatus === "reference_only_unverified"
      && resolution.pricesIncluded === false
      && (resolution.status !== "matched_reference_catalog"
        || ["reference_only_unverified", "unverified_reference"].includes(resolution.instrument?.metadataStatus)));

  const research = record(input.research) ?? {};
  check(checks, "research_status_known", ALLOWED_RESEARCH_STATUSES.has(research.status));
  check(checks, "publication_dates_not_claimed_verified", research.publicationDatesVerified === false);
  check(checks, "research_retrieval_timestamp_valid",
    research.status === "search_unavailable" || research.status === "no_results"
      ? (research.retrievedAt === null || Boolean(date(research.retrievedAt)))
      : Boolean(date(research.retrievedAt)));
  check(checks, "research_status_matches_result_count",
    research.status === "evidence_found"
      ? Number.isInteger(research.resultCount) && research.resultCount > 0
      : research.status !== "no_results" || research.resultCount === 0);

  const marketData = record(input.marketData) ?? {};
  check(checks, "market_data_status_known", ALLOWED_MARKET_STATUSES.has(marketData.status));
  check(checks, "no_realtime_quote_claimed", marketData.realTimeQuote === false);
  check(checks, "no_raw_candles_exposed", marketData.rawCandlesReturned === false);
  const summary = record(marketData.summary);
  if (!summary) {
    check(checks, "historical_summary_status_consistency",
      !["available", "stale"].includes(marketData.status));
    check(checks, "historical_summary_internal_consistency", true, true);
  } else {
    check(checks, "historical_summary_status_consistency",
      ["available", "stale"].includes(marketData.status));
    check(checks, "historical_summary_timestamp_valid",
      Boolean(date(summary.retrievedAt)) && Boolean(date(summary.checkedAt)));
    check(checks, "historical_summary_does_not_expose_raw_series",
      summary.rawBarsReturnedToClient === false && summary.rawSeriesIncluded === false);
    check(checks, "historical_directional_decision_abstains",
      summary.decision === "abstain" && summary.forecastGenerated !== true);
    const sample = record(summary.sample) ?? {};
    const metrics = record(summary.metrics) ?? {};
    const metricValues = [
      metrics.windowReturnPct, metrics.dailyReturnStdDevPct,
      metrics.maxDrawdownPct, metrics.windowRangePct,
    ];
    check(checks, "historical_metrics_are_finite",
      Number.isInteger(sample.barsAnalyzed) && sample.barsAnalyzed > 0
        && metricValues.every((value) => typeof value === "number" && Number.isFinite(value)));
    const modelResearch = record(summary.modelResearch);
    if (!modelResearch) {
      check(checks, "model_research_directional_gate", true, true);
    } else {
      check(checks, "model_research_directional_gate",
        modelResearch.directionalDecisionEnabled === false);
      const horizons = Array.isArray(modelResearch.horizons) ? modelResearch.horizons : [];
      const horizonValid = horizons.length > 0 && horizons.every((horizon) => {
        const item = record(horizon);
        return item
          && item.stance === "ABSTAIN"
          && ["blocked_incomplete_trial_inventory", "not_validated", "abstain"].includes(item.decisionEligibilityStatus);
      });
      check(checks, "model_research_horizons_remain_abstain", horizonValid);
    }
  }

  check(checks, "five_year_history_status_explicit",
    ["not_connected", "available", "stale", "user_import_required", "disabled_or_unavailable"].includes(input.fiveYearHistory?.status));
  check(checks, "fundamentals_status_explicit", typeof input.fundamentals?.status === "string");
  check(checks, "investment_plan_not_fabricated", input.investmentPlan?.status === "not_generated");

  const forecast = record(input.forecast) ?? {};
  if (forecast.generated !== true) {
    check(checks, "forecast_validation_gate", forecast.generated === false
      && (forecast.validationStatus === "not_validated" || forecast.status === "abstain"));
    check(checks, "forecast_horizon_integrity", true, true);
  } else {
    check(checks, "forecast_validation_gate", typeof forecast.validationStatus === "string" && forecast.validationStatus.length > 0);
    const horizons = Array.isArray(forecast.horizons) ? forecast.horizons : [];
    const validHorizons = horizons.length > 0 && horizons.every((item) => {
      const horizon = record(item);
      if (!horizon) return false;
      const probabilities = [
        horizon.probabilityUpPct, horizon.probabilityDownPct, horizon.probabilityFlatPct,
      ];
      const probabilityValuesValid = probabilities.every((value) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100);
      const probabilitySum = probabilities.reduce((total, value) => total + (typeof value === "number" ? value : 0), 0);
      const p5 = horizon.percentile5ReturnPct;
      const median = horizon.medianReturnPct;
      const p95 = horizon.percentile95ReturnPct;
      return Number.isInteger(horizon.horizonBars) && horizon.horizonBars > 0
        && Number.isInteger(horizon.sampleCount) && horizon.sampleCount > 0
        && probabilityValuesValid && Math.abs(probabilitySum - 100) <= 1
        && [p5, median, p95].every((value) => typeof value === "number" && Number.isFinite(value))
        && p5 <= median && median <= p95;
    });
    check(checks, "forecast_horizon_integrity", validHorizons);
  }

  let quantSynthesisSummary = null;
  if (quantitativeSynthesis !== undefined) {
    const synthesisReview = reviewEntityCoreQuantitativeSynthesis(quantitativeSynthesis, allowedSourceRefs, persistedInvocationMatch);
    checks.push(...synthesisReview.checks);
    quantSynthesisSummary = synthesisReview.summary;
  }
  const failed = checks.filter((item) => item.status === "failed");
  return {
    verificationStatus: failed.length ? "failed" : "passed",
    summary: failed.length
      ? "Quantitative-output integrity review failed " + failed.length + " structural guardrail check(s): "
        + failed.map((item) => item.checkId).join(", ") + ". This is not a finding about the truth of underlying market or publisher claims."
      : quantitativeSynthesis === undefined
        ? "Quantitative-output integrity review passed structural checks for instrument resolution, source metadata, market-data boundaries and forecast abstention/consistency. Underlying market and publisher claims were not independently verified."
        : "Risk Auditor passed structural checks for quantitative material. " + quantSynthesisSummary + " Model commentary truth and underlying publisher claims were not independently verified.",
    checks,
  };
}
