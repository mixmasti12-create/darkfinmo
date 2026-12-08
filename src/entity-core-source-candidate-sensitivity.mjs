const FINANCIAL_METRICS = Object.freeze([
  ["revenue", /\b(revenue|net sales|turnover)\b/gi],
  ["net_income", /\b(net income|net profit|profit after tax|PAT)\b/gi],
  ["earnings_per_share", /\b(earnings per share|EPS)\b/gi],
  ["share_price", /\b(share price|stock price|closing price|trading price)\b/gi],
  ["policy_rate", /\b(repo rate|policy rate|bank rate|federal funds rate)\b/gi],
  ["inflation", /\b(inflation|consumer price index|CPI|wholesale price index|WPI)\b/gi],
  ["gdp", /\b(GDP|gross domestic product)\b/gi],
  ["market_capitalization", /\b(market capitalization|market capitalisation|market cap)\b/gi],
  ["dividend", /\b(dividend|dividend per share|payout ratio)\b/gi],
  ["debt", /\b(total debt|borrowings|outstanding debt|liabilities)\b/gi],
]);

const ENTITY_PATTERN = /\b([A-Z][A-Za-z0-9&.'’()-]*(?:\s+[A-Z][A-Za-z0-9&.'’()-]*){0,4}\s+(?:Inc\.?|Incorporated|Corp\.?|Corporation|Ltd\.?|Limited|LLC|PLC))\b/;
const AUTHORITY_ENTITIES = Object.freeze([
  ["reserve_bank_of_india", /\b(?:Reserve Bank of India|RBI)\b/i],
  ["securities_and_exchange_board_of_india", /\b(?:Securities and Exchange Board of India|SEBI)\b/i],
  ["national_stock_exchange_of_india", /\b(?:National Stock Exchange of India|NSE)\b/i],
  ["bombay_stock_exchange", /\b(?:Bombay Stock Exchange|BSE)\b/i],
  ["federal_reserve", /\b(?:Federal Reserve(?: System)?|the Fed)\b/i],
  ["european_central_bank", /\b(?:European Central Bank|ECB)\b/i],
  ["bank_of_england", /\b(?:Bank of England|BoE)\b/i],
]);

const SCENARIO_ASSUMPTIONS = Object.freeze([
  { scenarioId: "stress", label: "Stress sensitivity", relativeChangePct: -10 },
  { scenarioId: "base", label: "Base reference", relativeChangePct: 0 },
  { scenarioId: "bull", label: "Bull sensitivity", relativeChangePct: 10 },
]);

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function sha256(value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === "undefined") {
    throw new Error("Secure hashing is unavailable; Entity Core cannot create a source-bound candidate.");
  }
  return globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

function normalizedPeriod(value) {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  const fiscal = normalized.match(/^FY\s?(\d{4})(?:[-/ ](\d{2,4}))?$/i);
  if (fiscal) {
    const startYear = Number(fiscal[1]);
    if (!fiscal[2]) return "FY:" + fiscal[1];
    let endYear = Number(fiscal[2]);
    if (fiscal[2].length === 2) {
      endYear += Math.floor(startYear / 100) * 100;
      if (endYear < startYear) endYear += 100;
    }
    if (endYear < startYear || endYear > startYear + 2) return null;
    return "FY:" + fiscal[1] + "-" + String(endYear);
  }
  const quarter = normalized.match(/^Q([1-4])\s+(?:FY\s?)?(\d{4})$/i);
  if (quarter) return "Q" + quarter[1] + ":" + quarter[2];
  return null;
}

function identifyEntity(sentence) {
  const corporateMatches = [...sentence.matchAll(new RegExp(ENTITY_PATTERN.source, "g"))];
  const authorities = AUTHORITY_ENTITIES.filter(([, pattern]) => pattern.test(sentence));
  if (corporateMatches.length + authorities.length !== 1) return null;
  if (corporateMatches.length === 1) {
    const label = corporateMatches[0][1];
    return {
      key: label.toLowerCase().replace(/\bincorporated\b/g, "inc")
        .replace(/\bcorporation\b/g, "corp").replace(/\blimited\b/g, "ltd")
        .replace(/[.,]/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, "_"),
      label: label.replace(/[.,]+$/, "").trim(),
    };
  }
  return { key: authorities[0][0], label: authorities[0][0].replace(/_/g, " ") };
}

function identifyMetric(sentence) {
  const matches = [];
  for (const [key, pattern] of FINANCIAL_METRICS) {
    pattern.lastIndex = 0;
    if (pattern.test(sentence)) matches.push(key);
    pattern.lastIndex = 0;
  }
  return matches.length === 1 ? matches[0] : null;
}

function parseNumericClaim(sentence, periodLabel) {
  const withoutPeriod = sentence.replace(periodLabel, " ");
  const pattern = /(?:(₹|INR\b|Rs\.?|USD\b|EUR\b|GBP\b|\$|€|£)\s*)?(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|percent\b|bps\b|basis points\b|lakh\b|crore\b|million\b|billion\b|trillion\b)?/gi;
  const matches = [...withoutPeriod.matchAll(pattern)].filter((match) => /\d/.test(match[2] ?? ""));
  if (matches.length !== 1) return null;

  const [, rawCurrency, rawNumber, rawUnit] = matches[0];
  const displayValue = Number(rawNumber.replace(/,/g, ""));
  if (!Number.isFinite(displayValue)) return null;
  const currencyToken = (rawCurrency ?? "").toUpperCase();
  const currency = currencyToken === "₹" || currencyToken === "RS" || currencyToken === "RS." || currencyToken === "INR"
    ? "INR"
    : currencyToken === "USD" || currencyToken === "$" ? "USD"
      : currencyToken === "EUR" || currencyToken === "€" ? "EUR"
        : currencyToken === "GBP" || currencyToken === "£" ? "GBP" : null;
  const unit = (rawUnit ?? "").toLowerCase();

  if (unit === "%" || unit === "percent" || unit === "bps" || unit === "basis points") {
    if (currency) return null;
    return {
      displayValue,
      normalizedValue: Number((unit === "bps" || unit === "basis points" ? displayValue / 100 : displayValue).toFixed(8)),
      unitKey: "percent",
      displayUnit: unit === "bps" || unit === "basis points" ? "bps" : "%",
    };
  }

  if (!currency) return null;
  const scale = unit === "lakh" ? 100_000
    : unit === "crore" ? 10_000_000
      : unit === "million" ? 1_000_000
        : unit === "billion" ? 1_000_000_000
          : unit === "trillion" ? 1_000_000_000_000 : 1;
  const normalizedValue = displayValue * scale;
  if (!Number.isFinite(normalizedValue) || normalizedValue <= 0 || normalizedValue > 1e15) return null;
  return {
    displayValue,
    normalizedValue: Number(normalizedValue.toFixed(8)),
    unitKey: "currency:" + currency,
    displayUnit: currency + (unit ? " " + unit : ""),
  };
}

function splitSentences(value) {
  return value.replace(/\r/g, "\n").split(/(?<=[.!?])\s+|\n+/u)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length >= 30 && item.length <= 500);
}

function safeSource(source) {
  if (!isRecord(source)
    || source.pageStatus !== "retrieved-unverified"
    || typeof source.pageExcerpt !== "string"
    || source.pageExcerpt.trim().length < 30
    || source.pageExcerpt.length > 20_000
    || typeof source.pageRetrievedAt !== "string"
    || !Number.isFinite(Date.parse(source.pageRetrievedAt))
    || typeof source.retrievedAt !== "string"
    || !Number.isFinite(Date.parse(source.retrievedAt))
    || typeof source.url !== "string") return null;
  try {
    const url = new URL(source.url);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    return { url: url.href, host: url.hostname.toLowerCase().replace(/^www\./, "") };
  } catch {
    return null;
  }
}

/**
 * Lexically extracts numeric claim candidates from captured Entity Core page
 * text only. It does not verify publisher identity, claim truth, issuer
 * attribution, source independence or financial meaning. Search snippets are
 * deliberately ineligible.
 */
export async function extractEntityCoreSourceCandidates(sources, sourceTaskId, options = {}) {
  if (!Array.isArray(sources) || typeof sourceTaskId !== "string" || !sourceTaskId.trim()) return [];
  const maxCandidates = Number.isInteger(options.maxCandidates)
    ? Math.min(5, Math.max(1, options.maxCandidates)) : 3;
  const candidates = [];
  for (const source of sources) {
    const safe = safeSource(source);
    if (!safe) continue;
    const pageText = source.pageExcerpt.trim();
    const sourceContentHash = await sha256(safe.url + "\n" + source.pageRetrievedAt + "\n" + pageText);
    const seen = new Set();
    for (const sentence of splitSentences(pageText)) {
      const normalizedSentence = sentence.toLowerCase().replace(/[^a-z0-9%₹$€£]+/g, " ").trim();
      if (seen.has(normalizedSentence)) continue;
      seen.add(normalizedSentence);
      const periodMatch = sentence.match(/\b(?:FY\s?\d{4}(?:[-/ ]\d{2,4})?|Q[1-4]\s+(?:FY\s?)?\d{4})\b/i);
      if (!periodMatch) continue;
      const reportingPeriodKey = normalizedPeriod(periodMatch[0]);
      const entity = identifyEntity(sentence);
      const metricKey = identifyMetric(sentence);
      const numeric = parseNumericClaim(sentence, periodMatch[0]);
      if (!reportingPeriodKey || !entity || !metricKey || !numeric) continue;
      const claimHash = await sha256(normalizedSentence);
      const candidateId = "entity_claim_" + (await sha256(
        sourceTaskId + "\ncollect-finance-evidence\n" + sourceContentHash + "\n" + claimHash,
      )).slice(0, 24);
      candidates.push({
        candidateId,
        sourceTaskId,
        sourceStepId: "collect-finance-evidence",
        sourceUrl: safe.url,
        sourceHost: safe.host,
        sourceTitle: typeof source.pageTitle === "string" && source.pageTitle.trim()
          ? source.pageTitle.trim().slice(0, 240) : String(source.title ?? "").slice(0, 240),
        sourceRetrievedAt: source.retrievedAt,
        pageRetrievedAt: source.pageRetrievedAt,
        sourceContentHash,
        claimHash,
        entityKey: entity.key,
        entityLabel: entity.label,
        metricKey,
        reportingPeriod: periodMatch[0].replace(/\s+/g, " ").trim(),
        reportingPeriodKey,
        claimText: sentence,
        displayValue: numeric.displayValue,
        normalizedValue: numeric.normalizedValue,
        unitKey: numeric.unitKey,
        displayUnit: numeric.displayUnit,
        candidateStatus: "unverified_candidate",
        claimTruthStatus: "not_assessed",
        sourceIndependenceStatus: "not_assessed",
        quantitativeUsePolicy: "sensitivity_only_after_exact_risk_source_review",
      });
      if (candidates.length >= maxCandidates) return candidates;
    }
  }
  return candidates;
}

/**
 * Builds a hypothetical sensitivity table from the source candidate itself.
 * The trusted caller must supply the completed source Risk disposition; the
 * model/client never supplies the numeric base value.
 */
export async function deriveEntityCoreSourceSensitivity(candidate, options = {}) {
  if (!isRecord(candidate)
    || options.sourceRiskStatus !== "passed"
    || candidate.candidateStatus !== "unverified_candidate"
    || candidate.claimTruthStatus !== "not_assessed"
    || candidate.sourceIndependenceStatus !== "not_assessed"
    || typeof candidate.candidateId !== "string"
    || typeof candidate.sourceTaskId !== "string"
    || candidate.sourceStepId !== "collect-finance-evidence"
    || !/^[a-f0-9]{64}$/.test(candidate.sourceContentHash ?? "")
    || !/^[a-f0-9]{64}$/.test(candidate.claimHash ?? "")
    || !Number.isFinite(candidate.normalizedValue)
    || candidate.normalizedValue <= 0
    || typeof candidate.unitKey !== "string"
    || typeof candidate.metricKey !== "string"
    || typeof candidate.reportingPeriodKey !== "string") {
    throw new Error("Entity Core source sensitivity requires one unverified candidate and its exact passing source Risk gate.");
  }
  const baseValue = candidate.normalizedValue;
  const scenarios = SCENARIO_ASSUMPTIONS.map((assumption) => ({
    ...assumption,
    impliedValue: Number((baseValue * (1 + assumption.relativeChangePct / 100)).toFixed(8)),
    interpretation: "hypothetical_sensitivity_not_forecast",
  }));
  const payload = {
    schemaVersion: 1,
    operation: "scenario_sensitivity",
    status: "illustrative_unvalidated",
    sourceBinding: {
      sourceTaskId: candidate.sourceTaskId,
      sourceStepId: candidate.sourceStepId,
      candidateId: candidate.candidateId,
      sourceContentHash: candidate.sourceContentHash,
      claimHash: candidate.claimHash,
      sourceUrl: candidate.sourceUrl,
      pageRetrievedAt: candidate.pageRetrievedAt,
      metricKey: candidate.metricKey,
      reportingPeriodKey: candidate.reportingPeriodKey,
      unitKey: candidate.unitKey,
    },
    sourceCandidateSnapshot: {
      candidateId: candidate.candidateId,
      entityKey: candidate.entityKey,
      metricKey: candidate.metricKey,
      reportingPeriodKey: candidate.reportingPeriodKey,
      normalizedValue: candidate.normalizedValue,
      unitKey: candidate.unitKey,
      sourceContentHash: candidate.sourceContentHash,
      claimHash: candidate.claimHash,
      claimTruthStatus: candidate.claimTruthStatus,
      sourceIndependenceStatus: candidate.sourceIndependenceStatus,
    },
    baseValue,
    unitKey: candidate.unitKey,
    assumptions: SCENARIO_ASSUMPTIONS.map((item) => ({ ...item })),
    scenarios,
    forecastGenerated: false,
    tradingDecisionGenerated: false,
    interpretation: "Illustrative sensitivity around one captured source claim; not a forecast, target price, recommendation or verified financial fact.",
  };
  return { ...payload, calculationHash: await sha256(JSON.stringify(payload)) };
}

/** Structural recheck used by Risk Auditor; never asserts the claim is true. */
export function reviewEntityCoreSourceSensitivity(sensitivity, expectedCandidate, sourceRiskStatus) {
  if (!isRecord(sensitivity) || !isRecord(expectedCandidate) || sourceRiskStatus !== "passed") {
    return { verificationStatus: "failed", checks: [{ checkId: "source_candidate_and_risk_gate_present", status: "failed" }] };
  }
  const checks = [];
  const push = (checkId, passed) => checks.push({ checkId, status: passed ? "passed" : "failed" });
  const binding = isRecord(sensitivity.sourceBinding) ? sensitivity.sourceBinding : {};
  const snapshot = isRecord(sensitivity.sourceCandidateSnapshot) ? sensitivity.sourceCandidateSnapshot : {};
  push("source_risk_gate_passed", sourceRiskStatus === "passed");
  push("source_candidate_identity_matches", binding.candidateId === expectedCandidate.candidateId
    && snapshot.candidateId === expectedCandidate.candidateId
    && binding.sourceTaskId === expectedCandidate.sourceTaskId
    && binding.sourceStepId === expectedCandidate.sourceStepId);
  push("source_content_and_claim_hashes_match", binding.sourceContentHash === expectedCandidate.sourceContentHash
    && binding.claimHash === expectedCandidate.claimHash
    && snapshot.sourceContentHash === expectedCandidate.sourceContentHash
    && snapshot.claimHash === expectedCandidate.claimHash);
  push("metric_period_and_unit_match", binding.metricKey === expectedCandidate.metricKey
    && binding.reportingPeriodKey === expectedCandidate.reportingPeriodKey
    && binding.unitKey === expectedCandidate.unitKey
    && snapshot.metricKey === expectedCandidate.metricKey
    && snapshot.reportingPeriodKey === expectedCandidate.reportingPeriodKey
    && snapshot.unitKey === expectedCandidate.unitKey);
  push("base_value_derived_from_source_candidate", sensitivity.baseValue === expectedCandidate.normalizedValue
    && snapshot.normalizedValue === expectedCandidate.normalizedValue);
  push("candidate_truth_and_independence_not_overstated", snapshot.claimTruthStatus === "not_assessed"
    && snapshot.sourceIndependenceStatus === "not_assessed"
    && expectedCandidate.claimTruthStatus === "not_assessed"
    && expectedCandidate.sourceIndependenceStatus === "not_assessed");
  push("sensitivity_not_forecast_or_trade", sensitivity.operation === "scenario_sensitivity"
    && sensitivity.forecastGenerated === false
    && sensitivity.tradingDecisionGenerated === false
    && sensitivity.status === "illustrative_unvalidated");
  const scenarios = Array.isArray(sensitivity.scenarios) ? sensitivity.scenarios : [];
  const expected = SCENARIO_ASSUMPTIONS;
  const scenarioPass = scenarios.length === expected.length && expected.every((assumption) => {
    const actual = scenarios.find((item) => item?.scenarioId === assumption.scenarioId);
    const expectedValue = Number((expectedCandidate.normalizedValue
      * (1 + assumption.relativeChangePct / 100)).toFixed(8));
    return actual
      && actual.relativeChangePct === assumption.relativeChangePct
      && actual.impliedValue === expectedValue
      && actual.interpretation === "hypothetical_sensitivity_not_forecast";
  });
  push("scenario_values_match_deterministic_assumptions", scenarioPass);
  push("calculation_hash_shape_valid", /^([a-f0-9]{64})$/.test(sensitivity.calculationHash ?? ""));
  push("source_url_is_https", typeof binding.sourceUrl === "string" && binding.sourceUrl.startsWith("https://"));
  return {
    verificationStatus: checks.every((item) => item.status === "passed") ? "passed" : "failed",
    summary: "Risk Auditor checked source-bound sensitivity arithmetic and lineage; source claims and financial meaning remain unverified.",
    checks,
  };
}

export function getEntityCoreSourceSensitivityAssumptions() {
  return SCENARIO_ASSUMPTIONS.map((item) => ({ ...item }));
}
