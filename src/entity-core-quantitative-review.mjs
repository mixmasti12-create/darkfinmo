import { reviewEntityCoreSourceSensitivity } from "./entity-core-source-candidate-sensitivity.mjs";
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
export function createEntityCoreQuantitativeReviewMaterial(value) {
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
  const rawSensitivity = record(data.sourceBoundSensitivity);
  const rawBinding = record(rawSensitivity?.sourceBinding);
  const rawSnapshot = record(rawSensitivity?.sourceCandidateSnapshot);
  const sourceBoundSensitivity = rawSensitivity && rawBinding && rawSnapshot
    ? {
        schemaVersion: rawSensitivity.schemaVersion,
        operation: text(rawSensitivity.operation, 40),
        status: text(rawSensitivity.status, 40),
        sourceBinding: {
          sourceTaskId: text(rawBinding.sourceTaskId, 180),
          sourceStepId: text(rawBinding.sourceStepId, 80),
          candidateId: text(rawBinding.candidateId, 100),
          sourceContentHash: text(rawBinding.sourceContentHash, 64),
          claimHash: text(rawBinding.claimHash, 64),
          sourceUrl: text(rawBinding.sourceUrl, 500),
          pageRetrievedAt: date(rawBinding.pageRetrievedAt),
          metricKey: text(rawBinding.metricKey, 80),
          reportingPeriodKey: text(rawBinding.reportingPeriodKey, 40),
          unitKey: text(rawBinding.unitKey, 40),
        },
        sourceCandidateSnapshot: {
          candidateId: text(rawSnapshot.candidateId, 100),
          entityKey: text(rawSnapshot.entityKey, 180),
          metricKey: text(rawSnapshot.metricKey, 80),
          reportingPeriodKey: text(rawSnapshot.reportingPeriodKey, 40),
          normalizedValue: finite(rawSnapshot.normalizedValue),
          unitKey: text(rawSnapshot.unitKey, 40),
          sourceContentHash: text(rawSnapshot.sourceContentHash, 64),
          claimHash: text(rawSnapshot.claimHash, 64),
          claimTruthStatus: text(rawSnapshot.claimTruthStatus, 40),
          sourceIndependenceStatus: text(rawSnapshot.sourceIndependenceStatus, 40),
        },
        baseValue: finite(rawSensitivity.baseValue),
        unitKey: text(rawSensitivity.unitKey, 40),
        assumptions: Array.isArray(rawSensitivity.assumptions) ? rawSensitivity.assumptions.slice(0, 3).flatMap((item) => {
          const assumption = record(item);
          return assumption && typeof assumption.scenarioId === "string" && typeof assumption.label === "string"
            && Number.isFinite(assumption.relativeChangePct)
            ? [{ scenarioId: text(assumption.scenarioId, 30), label: text(assumption.label, 80), relativeChangePct: assumption.relativeChangePct }]
            : [];
        }) : [],
        scenarios: Array.isArray(rawSensitivity.scenarios) ? rawSensitivity.scenarios.slice(0, 3).flatMap((item) => {
          const scenario = record(item);
          return scenario && typeof scenario.scenarioId === "string" && typeof scenario.label === "string"
            && Number.isFinite(scenario.relativeChangePct) && Number.isFinite(scenario.impliedValue)
            ? [{
                scenarioId: text(scenario.scenarioId, 30),
                label: text(scenario.label, 80),
                relativeChangePct: scenario.relativeChangePct,
                impliedValue: scenario.impliedValue,
                interpretation: text(scenario.interpretation, 80),
              }]
            : [];
        }) : [],
        forecastGenerated: boolean(rawSensitivity.forecastGenerated),
        tradingDecisionGenerated: boolean(rawSensitivity.tradingDecisionGenerated),
        interpretation: text(rawSensitivity.interpretation, 700),
        calculationHash: text(rawSensitivity.calculationHash, 64),
      }
    : null;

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
      resultCount: Array.isArray(research.results) ? Math.min(100, research.results.length) : 0,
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
    ...(sourceBoundSensitivity ? { sourceBoundSensitivity } : {}),
  };
}

function check(checks, checkId, passed, notApplicable = false) {
  checks.push({
    checkId,
    status: notApplicable ? "not_applicable" : passed ? "passed" : "failed",
  });
}

/**
 * Deterministic structural review only. It validates response consistency and
 * safety gates; it does not verify underlying source claims, issuers or prices.
 */
export function reviewEntityCoreQuantitativeOutput(material, sourceContext = {}) {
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

  const sourceCandidate = record(sourceContext.sourceCandidate);
  const sourceRiskStatus = sourceContext.sourceRiskStatus ?? "failed";
  if (input.sourceBoundSensitivity) {
    const sourceReview = reviewEntityCoreSourceSensitivity(input.sourceBoundSensitivity, sourceCandidate, sourceRiskStatus);
    for (const item of sourceReview.checks) {
      check(checks, "source_sensitivity_" + item.checkId, item.status === "passed");
    }
    check(checks, "source_bound_sensitivity_review", sourceReview.verificationStatus === "passed");
  } else if (sourceContext.requireSourceBoundSensitivity === true) {
    check(checks, "source_bound_sensitivity_required", false);
  } else {
    check(checks, "source_bound_sensitivity_review", true, true);
  }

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

  const failed = checks.filter((item) => item.status === "failed");
  return {
    verificationStatus: failed.length ? "failed" : "passed",
    summary: failed.length
      ? "Quantitative-output integrity review failed " + failed.length + " structural guardrail check(s): "
        + failed.map((item) => item.checkId).join(", ") + ". This is not a finding about the truth of underlying market or publisher claims."
      : "Quantitative-output integrity review passed structural checks for instrument resolution, source metadata, market-data boundaries and forecast abstention/consistency. Underlying market and publisher claims were not independently verified.",
    checks,
  };
}
