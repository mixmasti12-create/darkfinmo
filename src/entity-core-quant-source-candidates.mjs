const MAX_SOURCES = 6;
const MAX_AGE_MS = 72 * 60 * 60 * 1_000;
const FUTURE_SKEW_MS = 5 * 60 * 1_000;
const METRICS = Object.freeze([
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

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function sha256(value) {
  if (!globalThis.crypto?.subtle) throw new Error("Secure hashing is unavailable; Entity Core source candidates cannot be created.");
  return globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}
function normalizePeriod(value) {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  const fiscal = normalized.match(/^FY\s?(\d{4})(?:[-/ ](\d{2,4}))?$/i);
  if (fiscal) {
    const start = Number(fiscal[1]);
    if (!fiscal[2]) return "FY:" + fiscal[1];
    let end = Number(fiscal[2]);
    if (fiscal[2].length === 2) {
      end += Math.floor(start / 100) * 100;
      if (end < start) end += 100;
    }
    return end >= start && end <= start + 2 ? "FY:" + fiscal[1] + "-" + end : null;
  }
  const quarter = normalized.match(/^Q([1-4])\s+(?:FY\s?)?(\d{4})$/i);
  return quarter ? "Q" + quarter[1] + ":" + quarter[2] : null;
}
function getEntity(sentence) {
  const corporate = [...sentence.matchAll(new RegExp(ENTITY_PATTERN.source, "g"))];
  const authorities = AUTHORITY_ENTITIES.filter(([, pattern]) => pattern.test(sentence));
  if (corporate.length + authorities.length !== 1) return null;
  if (corporate.length === 1) {
    const name = corporate[0][1];
    return {
      key: name.toLowerCase().replace(/\bincorporated\b/g, "inc")
        .replace(/\bcorporation\b/g, "corp").replace(/\blimited\b/g, "ltd")
        .replace(/[.,]/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, "_"),
      label: name.replace(/[.,]+$/, "").trim(),
    };
  }
  return { key: authorities[0][0], label: authorities[0][0].replace(/_/g, " ") };
}
function getMetric(sentence) {
  const matches = [];
  for (const [key, pattern] of METRICS) {
    pattern.lastIndex = 0;
    if (pattern.test(sentence)) matches.push(key);
    pattern.lastIndex = 0;
  }
  return matches.length === 1 ? matches[0] : null;
}
function parseNumericValue(sentence, period) {
  const text = sentence.replace(period, " ");
  const pattern = /(?:(₹|INR\b|Rs\.?|USD\b|EUR\b|GBP\b|\$|€|£)\s*)?(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|percent\b|bps\b|basis points\b|lakh\b|crore\b|million\b|billion\b|trillion\b)?/gi;
  const matches = [...text.matchAll(pattern)].filter((match) => /\d/.test(match[2] ?? ""));
  if (matches.length !== 1) return null;
  const [, rawCurrency, rawNumber, rawUnit] = matches[0];
  const displayValue = Number(rawNumber.replace(/,/g, ""));
  if (!Number.isFinite(displayValue)) return null;
  const token = (rawCurrency ?? "").toUpperCase();
  const currency = token === "₹" || token === "RS" || token === "RS." || token === "INR" ? "INR"
    : token === "USD" || token === "$" ? "USD"
      : token === "EUR" || token === "€" ? "EUR"
        : token === "GBP" || token === "£" ? "GBP" : null;
  const unit = (rawUnit ?? "").toLowerCase();
  if (["%", "percent", "bps", "basis points"].includes(unit)) {
    if (currency || displayValue < 0 || displayValue > 1_000_000) return null;
    return {
      displayValue,
      normalizedValue: Number((unit === "bps" || unit === "basis points" ? displayValue / 100 : displayValue).toFixed(8)),
      unitKey: "percent",
      displayUnit: unit === "bps" || unit === "basis points" ? "bps" : "%",
    };
  }
  if (!currency || displayValue < 0) return null;
  const scale = unit === "lakh" ? 100_000 : unit === "crore" ? 10_000_000
    : unit === "million" ? 1_000_000 : unit === "billion" ? 1_000_000_000
      : unit === "trillion" ? 1_000_000_000_000 : 1;
  const normalizedValue = displayValue * scale;
  if (!Number.isFinite(normalizedValue) || normalizedValue > 1e15) return null;
  return { displayValue, normalizedValue: Number(normalizedValue.toFixed(8)), unitKey: "currency:" + currency, displayUnit: currency + (unit ? " " + unit : "") };
}
function sentencesFrom(text) {
  return text.replace(/\r/g, "\n").split(/(?<=[.!?])\s+|\n+/u)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length >= 30 && item.length <= 500);
}

/**
 * Lexical candidate extraction only. It requires an explicitly retrieved full-page
 * excerpt and a fresh retrieval timestamp. It does not validate publisher identity,
 * claim truth, source independence or the financial meaning of a statement.
 */
export async function extractEntityCoreQuantSourceCandidates(sources, sourceTaskId, options = {}) {
  if (!Array.isArray(sources) || sources.length > MAX_SOURCES
    || typeof sourceTaskId !== "string" || !sourceTaskId.trim() || sourceTaskId.length > 160) return [];
  const nowValue = options.now instanceof Date ? options.now.getTime()
    : Number.isFinite(Date.parse(options.now)) ? Date.parse(options.now) : Date.now();
  const maxAgeMs = Number.isFinite(options.maxAgeMs) && options.maxAgeMs > 0
    ? Math.min(options.maxAgeMs, MAX_AGE_MS) : MAX_AGE_MS;
  const candidates = [];
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    if (!isRecord(source) || source.pageStatus !== "retrieved-unverified"
      || typeof source.pageExcerpt !== "string" || source.pageExcerpt.length < 20
      || source.pageExcerpt.length > 2_200 || typeof source.pageRetrievedAt !== "string") continue;
    let url;
    try { url = new URL(source.url); } catch { continue; }
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) continue;
    const retrievedAtMs = Date.parse(source.pageRetrievedAt);
    if (!Number.isFinite(retrievedAtMs) || retrievedAtMs > nowValue + FUTURE_SKEW_MS
      || nowValue - retrievedAtMs > maxAgeMs) continue;
    const pageRetrievedAt = new Date(retrievedAtMs).toISOString();
    const pageExcerpt = source.pageExcerpt.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim();
    if (pageExcerpt.length < 20) continue;
    const pageExcerptSha256 = "sha256:" + await sha256(pageExcerpt);
    const seen = new Set();
    for (const sentence of sentencesFrom(pageExcerpt)) {
      const normalizedSentence = sentence.toLowerCase().replace(/[^a-z0-9%₹$€£]+/g, " ").trim();
      if (seen.has(normalizedSentence)) continue;
      seen.add(normalizedSentence);
      const periodMatch = sentence.match(/\b(?:FY\s?\d{4}(?:[-/ ]\d{2,4})?|Q[1-4]\s+(?:FY\s?)?\d{4})\b/i);
      if (!periodMatch) continue;
      const reportingPeriodKey = normalizePeriod(periodMatch[0]);
      const entity = getEntity(sentence);
      const metricKey = getMetric(sentence);
      const numeric = parseNumericValue(sentence, periodMatch[0]);
      if (!reportingPeriodKey || !entity || !metricKey || !numeric) continue;
      const statementSha256 = "sha256:" + await sha256(normalizedSentence);
      const candidateDigest = await sha256([
        sourceTaskId, String(index), url.href, pageRetrievedAt, pageExcerptSha256, statementSha256,
      ].join("\n"));
      candidates.push({
        candidateId: "entity_claim_" + candidateDigest.slice(0, 24),
        sourceTaskId,
        sourceRef: "S" + (index + 1),
        sourceTitle: typeof source.pageTitle === "string" && source.pageTitle.trim()
          ? source.pageTitle.trim().slice(0, 220) : String(source.title ?? "").slice(0, 220),
        sourceUrl: url.href,
        sourceHost: url.hostname.toLowerCase().replace(/^www\./, ""),
        pageRetrievedAt,
        pageExcerptSha256,
        statementSha256,
        entityKey: entity.key,
        entityLabel: entity.label,
        metricKey,
        reportingPeriod: periodMatch[0].replace(/\s+/g, " ").trim(),
        reportingPeriodKey,
        displayValue: numeric.displayValue,
        normalizedValue: numeric.normalizedValue,
        unitKey: numeric.unitKey,
        displayUnit: numeric.displayUnit,
        candidateStatus: "candidate_unverified",
        claimTruthStatus: "not_assessed",
        sourceIndependenceStatus: "not_assessed",
        interpretation: "illustrative_sensitivity_not_forecast",
      });
      if (candidates.length >= 3) return candidates;
    }
  }
  return candidates;
}

const CANDIDATE_BINDING_FIELDS = Object.freeze([
  "candidateId", "sourceTaskId", "sourceRef", "sourceTitle", "sourceUrl", "sourceHost",
  "pageRetrievedAt", "pageExcerptSha256", "statementSha256", "entityKey", "entityLabel",
  "metricKey", "reportingPeriod", "reportingPeriodKey", "displayValue", "normalizedValue",
  "unitKey", "displayUnit", "candidateStatus", "claimTruthStatus",
  "sourceIndependenceStatus", "interpretation",
]);

export function matchEntityCoreQuantSourceCandidateSet(reviewedCandidates, recomputedCandidates) {
  if (!Array.isArray(reviewedCandidates) || !Array.isArray(recomputedCandidates)
    || reviewedCandidates.length !== recomputedCandidates.length
    || reviewedCandidates.length > 3) return false;
  return reviewedCandidates.every((reviewed, index) => {
    const recomputed = recomputedCandidates[index];
    return isRecord(reviewed) && isRecord(recomputed)
      && CANDIDATE_BINDING_FIELDS.every((field) => reviewed[field] === recomputed[field])
      && typeof reviewed.sourceEvidenceRef === "string" && Boolean(reviewed.sourceEvidenceRef.trim());
  });
}

export function createEntityCoreQuantSourceBoundSensitivity(candidate, sourceEvidenceRef, sourceRiskVerificationId) {
  if (!isRecord(candidate) || candidate.candidateStatus !== "candidate_unverified"
    || candidate.claimTruthStatus !== "not_assessed" || candidate.sourceIndependenceStatus !== "not_assessed"
    || candidate.interpretation !== "illustrative_sensitivity_not_forecast"
    || typeof candidate.normalizedValue !== "number" || !Number.isFinite(candidate.normalizedValue)
    || candidate.normalizedValue < 0 || !/^sha256:[a-f0-9]{64}$/.test(candidate.pageExcerptSha256 ?? "")
    || !/^sha256:[a-f0-9]{64}$/.test(candidate.statementSha256 ?? "")
    || typeof sourceEvidenceRef !== "string" || !sourceEvidenceRef.trim()
    || typeof sourceRiskVerificationId !== "string" || !sourceRiskVerificationId.trim()) {
    throw new Error("Entity Core source-bound sensitivity requires one valid, Risk-reviewed, unverified source candidate and its exact evidence/verification references.");
  }
  const baseValue = candidate.normalizedValue;
  const assumptions = Object.freeze({ bullChangePercent: 25, baseChangePercent: 0, stressChangePercent: -20 });
  const scenario = (label, changePercent) => ({
    label, changePercent,
    value: Math.round(baseValue * (1 + changePercent / 100) * 1e8) / 1e8,
  });
  return Object.freeze({
    schemaVersion: 1,
    operation: "scenario_sensitivity",
    candidateId: candidate.candidateId,
    sourceTaskId: candidate.sourceTaskId,
    sourceRef: candidate.sourceRef,
    sourceEvidenceRef: sourceEvidenceRef.trim(),
    sourceRiskVerificationId: sourceRiskVerificationId.trim(),
    sourceUrl: candidate.sourceUrl,
    sourceHost: candidate.sourceHost,
    pageRetrievedAt: candidate.pageRetrievedAt,
    pageExcerptSha256: candidate.pageExcerptSha256,
    statementSha256: candidate.statementSha256,
    entityKey: candidate.entityKey,
    entityLabel: candidate.entityLabel,
    metricKey: candidate.metricKey,
    reportingPeriodKey: candidate.reportingPeriodKey,
    baseValue,
    unitKey: candidate.unitKey,
    assumptions,
    scenarios: [
      scenario("Bull", assumptions.bullChangePercent),
      scenario("Base", assumptions.baseChangePercent),
      scenario("Stress", assumptions.stressChangePercent),
    ],
    candidateStatus: "candidate_unverified",
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "illustrative_sensitivity_not_forecast",
    note: "Hypothetical sensitivity cases use fixed, explicit assumptions. They are not predictions, probabilities or investment recommendations.",
  });
}

export function reviewEntityCoreQuantSourceBoundSensitivity(candidate, sensitivity, sourceEvidenceRefs, sourceRiskVerification) {
  const checks = [];
  const check = (checkId, passed) => checks.push({ checkId, status: passed ? "passed" : "failed" });
  const record = isRecord(candidate) && isRecord(sensitivity);
  check("source_candidate_present", record);
  if (!record) return { verificationStatus: "failed", checks };
  check("source_candidate_unverified_state_preserved",
    candidate.candidateStatus === "candidate_unverified"
      && candidate.claimTruthStatus === "not_assessed"
      && candidate.sourceIndependenceStatus === "not_assessed"
      && candidate.interpretation === "illustrative_sensitivity_not_forecast");
  check("source_risk_receipt_passed",
    isRecord(sourceRiskVerification)
      && sourceRiskVerification.verificationStatus === "passed"
      && sourceRiskVerification.reviewedAgentId === "data-scout"
      && sourceRiskVerification.reviewScope === "source-provenance"
      && sourceRiskVerification.verificationId === sensitivity.sourceRiskVerificationId);
  check("candidate_source_evidence_reference_present",
    Array.isArray(sourceEvidenceRefs) && sourceEvidenceRefs.includes(sensitivity.sourceEvidenceRef));
  let expected = null;
  try {
    expected = createEntityCoreQuantSourceBoundSensitivity(
      candidate, sensitivity.sourceEvidenceRef, sensitivity.sourceRiskVerificationId,
    );
  } catch {}
  check("candidate_identity_and_source_hash_bound",
    Boolean(expected)
      && sensitivity.candidateId === expected.candidateId
      && sensitivity.sourceTaskId === expected.sourceTaskId
      && sensitivity.sourceRef === expected.sourceRef
      && sensitivity.sourceUrl === expected.sourceUrl
      && sensitivity.pageExcerptSha256 === expected.pageExcerptSha256
      && sensitivity.statementSha256 === expected.statementSha256
      && sensitivity.pageRetrievedAt === expected.pageRetrievedAt);
  check("derived_base_value_matches_candidate",
    Boolean(expected) && sensitivity.baseValue === candidate.normalizedValue
      && sensitivity.unitKey === candidate.unitKey);
  check("scenario_assumptions_and_values_recompute",
    Boolean(expected)
      && JSON.stringify(sensitivity.assumptions) === JSON.stringify(expected.assumptions)
      && JSON.stringify(sensitivity.scenarios) === JSON.stringify(expected.scenarios));
  check("no_forecast_or_advice_boundary",
    sensitivity.claimTruthStatus === "not_assessed"
      && sensitivity.sourceIndependenceStatus === "not_assessed"
      && sensitivity.interpretation === "illustrative_sensitivity_not_forecast"
      && typeof sensitivity.note === "string" && /not predictions, probabilities or investment recommendations/i.test(sensitivity.note));
  return {
    verificationStatus: checks.every((item) => item.status === "passed") ? "passed" : "failed",
    checks,
    summary: checks.every((item) => item.status === "passed")
      ? "Risk Auditor independently recomputed the Entity Core source-candidate-to-sensitivity lineage. Publisher claim truth remains not assessed."
      : "Risk Auditor failed to verify the exact Entity Core source-candidate sensitivity lineage.",
  };
}
