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

function sha256(value) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Secure browser hashing is unavailable; source-candidate IDs cannot be created.");
  }
  return globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

function normalizePeriod(value) {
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

function getEntity(sentence) {
  const corporateMatches = [...sentence.matchAll(new RegExp(ENTITY_PATTERN.source, "g"))];
  const authorities = AUTHORITY_ENTITIES.filter(([, pattern]) => pattern.test(sentence));
  // Do not select the first match when a sentence names multiple possible issuers or authorities.
  if (corporateMatches.length + authorities.length !== 1) return null;
  if (corporateMatches.length === 1) {
    const corporate = corporateMatches[0][1];
    return {
      key: corporate.toLowerCase().replace(/\bincorporated\b/g, "inc")
        .replace(/\bcorporation\b/g, "corp").replace(/\blimited\b/g, "ltd")
        .replace(/[.,]/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, "_"),
      label: corporate.replace(/[.,]+$/, "").trim(),
    };
  }
  return { key: authorities[0][0], label: authorities[0][0].replace(/_/g, " ") };
}

function getMetric(sentence) {
  const matches = [];
  for (const [key, pattern] of FINANCIAL_METRICS) {
    // These patterns are global for phrase extraction; reset before every
    // sentence so an earlier match cannot suppress a later candidate.
    pattern.lastIndex = 0;
    if (pattern.test(sentence)) matches.push(key);
    pattern.lastIndex = 0;
  }
  return matches.length === 1 ? matches[0] : null;
}

function parseNumericValue(sentence, periodLabel) {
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
  if (!Number.isFinite(normalizedValue) || normalizedValue < 0 || normalizedValue > 1e15) return null;
  return {
    displayValue,
    normalizedValue: Number(normalizedValue.toFixed(8)),
    unitKey: "currency:" + currency,
    displayUnit: currency + (unit ? " " + unit : ""),
  };
}

function sentencesFrom(text) {
  return text.replace(/\r/g, "\n").split(/(?<=[.!?])\s+|\n+/u)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length >= 30 && item.length <= 500);
}

/**
 * Deterministic lexical extraction only. It does not validate publisher identity,
 * claim truth, source independence or the financial meaning of the statement.
 */
export async function extractBrowserQuantSourceCandidates(evidenceFacts, sourceTaskId) {
  if (!Array.isArray(evidenceFacts) || typeof sourceTaskId !== "string" || !sourceTaskId.trim()) return [];
  const candidates = [];
  for (const fact of evidenceFacts) {
    if (!fact || fact.taskId !== sourceTaskId || fact.agentId !== "data-scout"
      || fact.freshness?.status !== "fresh" || typeof fact.content !== "string"
      || typeof fact.factId !== "string" || typeof fact.sourceLocation !== "string"
      || !fact.sourceLocation.startsWith("https://")) continue;
    let host;
    try {
      const url = new URL(fact.sourceLocation);
      if (url.username || url.password || url.port && url.port !== "443") continue;
      host = url.hostname.toLowerCase().replace(/^www\./, "");
    } catch { continue; }
    const seen = new Set();
    for (const sentence of sentencesFrom(fact.content)) {
      const normalizedSentence = sentence.toLowerCase().replace(/[^a-z0-9%₹$€£]+/g, " ").trim();
      if (seen.has(normalizedSentence)) continue;
      seen.add(normalizedSentence);
      const periodMatch = sentence.match(/\b(?:FY\s?\d{4}(?:[-/ ]\d{2,4})?|Q[1-4]\s+(?:FY\s?)?\d{4})\b/i);
      if (!periodMatch) continue;
      const periodKey = normalizePeriod(periodMatch[0]);
      const entity = getEntity(sentence);
      const metricKey = getMetric(sentence);
      const numeric = parseNumericValue(sentence, periodMatch[0]);
      if (!periodKey || !entity || !metricKey || !numeric) continue;
      const digest = await sha256(fact.factId + "\n" + normalizedSentence);
      candidates.push({
        candidateId: "browser_claim_" + digest.slice(0, 20),
        sourceTaskId,
        sourceFactId: fact.factId,
        entityKey: entity.key,
        entityLabel: entity.label,
        metricKey,
        reportingPeriod: periodMatch[0].replace(/\s+/g, " ").trim(),
        reportingPeriodKey: periodKey,
        displayValue: numeric.displayValue,
        normalizedValue: numeric.normalizedValue,
        unitKey: numeric.unitKey,
        displayUnit: numeric.displayUnit,
        sourceHost: host,
        sourceUrl: fact.sourceLocation,
        retrievedAtUtc: fact.retrievedAtUtc,
        claimTruthStatus: "not_assessed",
        sourceIndependenceStatus: "not_assessed",
        interpretation: "illustrative_sensitivity_not_forecast",
      });
      if (candidates.length >= 3) return candidates;
    }
  }
  return candidates;
}


function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function validateBrowserQuantSourceCandidateLineage({
  binding,
  candidateReview,
  expectedCandidate,
  calculation,
  evidenceFactIds,
  requestedCalculation,
}) {
  if (!isRecord(binding) || !isRecord(candidateReview) || !isRecord(expectedCandidate)
    || !isRecord(calculation) || !isRecord(calculation.inputs)
    || !isRecord(requestedCalculation) || !Array.isArray(evidenceFactIds)) return false;
  const inputs = calculation.inputs;
  const storedBinding = inputs.sourceBinding;
  const snapshot = inputs.sourceCandidateSnapshot;
  if (!isRecord(storedBinding) || !isRecord(snapshot)) return false;
  const sameNumber = (left, right) => Number.isFinite(Number(left)) && Number.isFinite(Number(right))
    && Math.abs(Number(left) - Number(right)) <= 1e-8;
  return calculation.operation === "scenario_sensitivity"
    && binding.sourceTaskId === expectedCandidate.sourceTaskId
    && binding.candidateId === expectedCandidate.candidateId
    && binding.sourceFactId === expectedCandidate.sourceFactId
    && candidateReview.sourceTaskId === expectedCandidate.sourceTaskId
    && candidateReview.candidateId === expectedCandidate.candidateId
    && candidateReview.sourceFactId === expectedCandidate.sourceFactId
    && candidateReview.normalizedValue === expectedCandidate.normalizedValue
    && candidateReview.unitKey === expectedCandidate.unitKey
    && candidateReview.metricKey === expectedCandidate.metricKey
    && candidateReview.reportingPeriodKey === expectedCandidate.reportingPeriodKey
    && candidateReview.retrievedAtUtc === expectedCandidate.retrievedAtUtc
    && candidateReview.claimTruthStatus === "not_assessed"
    && candidateReview.sourceIndependenceStatus === "not_assessed"
    && candidateReview.interpretation === "illustrative_sensitivity_not_forecast"
    && evidenceFactIds.includes(String(expectedCandidate.sourceFactId))
    && inputs.baseValue === expectedCandidate.normalizedValue
    && storedBinding.sourceTaskId === expectedCandidate.sourceTaskId
    && storedBinding.candidateId === expectedCandidate.candidateId
    && storedBinding.sourceFactId === expectedCandidate.sourceFactId
    && snapshot.sourceTaskId === expectedCandidate.sourceTaskId
    && snapshot.candidateId === expectedCandidate.candidateId
    && snapshot.sourceFactId === expectedCandidate.sourceFactId
    && snapshot.entityKey === expectedCandidate.entityKey
    && snapshot.metricKey === expectedCandidate.metricKey
    && snapshot.reportingPeriodKey === expectedCandidate.reportingPeriodKey
    && snapshot.normalizedValue === expectedCandidate.normalizedValue
    && snapshot.unitKey === expectedCandidate.unitKey
    && snapshot.retrievedAtUtc === expectedCandidate.retrievedAtUtc
    && !Object.prototype.hasOwnProperty.call(requestedCalculation, "baseValue")
    && sameNumber(inputs.bullChangePercent, requestedCalculation.bullChangePercent)
    && sameNumber(inputs.baseChangePercent, requestedCalculation.baseChangePercent)
    && sameNumber(inputs.stressChangePercent, requestedCalculation.stressChangePercent);
}
