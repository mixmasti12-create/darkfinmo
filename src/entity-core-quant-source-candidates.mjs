import { getFinanceSourceIdentityForUrl } from "../agent-os/finance-source-identity.mjs";

const MAX_SOURCE_EXCERPT_CHARS = 2_200;
const MAX_CANDIDATES = 3;
const MAX_SOURCE_CAPTURE_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SOURCE_CAPTURE_FUTURE_SKEW_MS = 5 * 60 * 1000;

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

const DEFAULT_ASSUMPTIONS = Object.freeze({
  bullChangePercent: 10,
  baseChangePercent: 0,
  stressChangePercent: -10,
});

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function cleanExcerpt(value) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").trim().slice(0, MAX_SOURCE_EXCERPT_CHARS)
    : "";
}

/**
 * Normalize text captured from a public page before hashing and candidate
 * extraction. Reuse the same control-character policy as Risk intake.
 */
export function sanitizeEntityCoreCapturedPageExcerpt(value) {
  return cleanExcerpt(value);
}

function isFreshSourceCapture(value, now = Date.now()) {
  const timestamp = Date.parse(value ?? "");
  return Number.isFinite(timestamp)
    && timestamp <= now + MAX_SOURCE_CAPTURE_FUTURE_SKEW_MS
    && now - timestamp <= MAX_SOURCE_CAPTURE_AGE_MS;
}

function normalizeSourceDate(value) {
  if (typeof value !== "string" || !value.trim()) return { value: null, status: "not_reported" };
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return { value: null, status: "unparseable" };
  return { value: new Date(timestamp).toISOString(), status: "reported_unverified" };
}

const EVENT_DATE_MONTH_PATTERN = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const EVENT_DATE_TOKEN_PATTERN = "(?:20\\d{2}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?\\s+" + EVENT_DATE_MONTH_PATTERN + "\\s+20\\d{2}|" + EVENT_DATE_MONTH_PATTERN + "\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+20\\d{2})";
const EVENT_DATE_CUE_PATTERN = "(?:effective\\s+(?:on|from)|with\\s+effect\\s+from|(?:will\\s+)?takes?\\s+effect\\s+(?:on|from)|(?:was\\s+)?held\\s+on|occurred\\s+on|took\\s+place\\s+on|(?:was\\s+)?completed\\s+on|(?:was\\s+)?commenced\\s+on|(?:was\\s+)?entered\\s+into\\s+on|(?:was\\s+)?executed\\s+on|(?:was\\s+)?launched\\s+on|(?:was\\s+)?approved\\s+on|(?:was\\s+)?acquired\\s+on|(?:was\\s+)?closed\\s+on|(?:was\\s+)?appointed\\s+on|(?:was\\s+)?resigned\\s+on|(?:was\\s+)?resumed\\s+on|(?:was\\s+)?suspended\\s+on|(?:was\\s+)?terminated\\s+on|(?:was\\s+)?declared\\s+on)";
const EVENT_DATE_MONTHS = Object.freeze({ jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 });

function normalizeExplicitEventDate(value) {
  if (typeof value !== "string") return null;
  const token = value.trim().replace(/,/g, "").replace(/(st|nd|rd|th)\b/gi, "");
  let year;
  let month;
  let day;
  let match = token.match(/^(20\d{2})-(\d{2})-(\d{2})$/);
  if (match) {
    year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
  } else {
    match = token.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(20\d{2})$/);
    if (match) {
      day = Number(match[1]); month = EVENT_DATE_MONTHS[match[2].slice(0, 3).toLowerCase()]; year = Number(match[3]);
    } else {
      match = token.match(/^([A-Za-z]+)\s+(\d{1,2})\s+(20\d{2})$/);
      if (!match) return null;
      month = EVENT_DATE_MONTHS[match[1].slice(0, 3).toLowerCase()]; day = Number(match[2]); year = Number(match[3]);
    }
  }
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)
    || year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function isCanonicalEventDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function extractExplicitSourceEventDate(pageExcerpt) {
  const paragraphs = cleanExcerpt(pageExcerpt).replace(/\r/g, "\n").split(/\n+/u);
  const matches = [];
  for (const paragraph of paragraphs) {
    for (const sentence of sentencesFrom(paragraph)) {
      const pattern = new RegExp("\\b(?:" + EVENT_DATE_CUE_PATTERN + ")\\s+(?<date>" + EVENT_DATE_TOKEN_PATTERN + ")(?=$|[\\s.,;])", "gi");
      for (const match of sentence.matchAll(pattern)) {
        matches.push({ date: normalizeExplicitEventDate(match.groups?.date), sentence });
      }
    }
  }
  if (matches.length === 0) {
    return { eventDate: null, eventDateStatus: "not_extracted", eventDateBasis: null, eventDateEvidenceHash: null };
  }
  if (matches.length > 1) {
    return { eventDate: null, eventDateStatus: "ambiguous", eventDateBasis: null, eventDateEvidenceHash: null };
  }
  const match = matches[0];
  if (!match.date) {
    return { eventDate: null, eventDateStatus: "unparseable", eventDateBasis: null, eventDateEvidenceHash: null };
  }
  const evidenceHash = await sha256EntityCoreSourceText(match.sentence);
  if (!evidenceHash) {
    return { eventDate: null, eventDateStatus: "unparseable", eventDateBasis: null, eventDateEvidenceHash: null };
  }
  return {
    eventDate: match.date,
    eventDateStatus: "reported_unverified",
    eventDateBasis: "explicit_event_phrase",
    eventDateEvidenceHash: evidenceHash,
  };
}

function isValidEventDateLineage(item) {
  const hasBasis = Object.prototype.hasOwnProperty.call(item, "eventDateBasis");
  const hasEvidenceHash = Object.prototype.hasOwnProperty.call(item, "eventDateEvidenceHash");
  if (hasBasis !== hasEvidenceHash) return false;
  if (!hasBasis) return item.eventDate === null && item.eventDateStatus === "not_extracted";
  if (item.eventDateStatus === "reported_unverified") {
    return isCanonicalEventDate(item.eventDate)
      && item.eventDateBasis === "explicit_event_phrase"
      && typeof item.eventDateEvidenceHash === "string"
      && /^sha256:[a-f0-9]{64}$/.test(item.eventDateEvidenceHash);
  }
  return ["not_extracted", "ambiguous", "unparseable"].includes(item.eventDateStatus)
    && item.eventDate === null && item.eventDateBasis === null && item.eventDateEvidenceHash === null;
}

function toLegacyEntityCoreSourceDateLineage(value) {
  return value.map(({ eventDateBasis, eventDateEvidenceHash, ...item }) => item);
}

async function createSourceDateLineage(sources, candidates) {
  if (!Array.isArray(sources)) return [];
  const entries = await Promise.all(sources.slice(0, 6).map(async (source, sourceIndex) => {
    if (!isRecord(source) || source.pageStatus !== "retrieved-unverified") return null;
    const sourceUrl = safeHttpsUrl(source.url);
    if (!sourceUrl) return null;
    const pageUrls = normalizeSourcePageUrlMetadata(source);
    const searchDate = normalizeSourceDate(source.publishedAt);
    const pageDate = normalizeSourceDate(source.pagePublishedAt);
    const retrievedDate = normalizeSourceDate(source.pageRetrievedAt);
    const sourcePageHash = typeof source.pageExcerptSha256 === "string"
      && /^sha256:[a-f0-9]{64}$/.test(source.pageExcerptSha256)
      ? source.pageExcerptSha256 : null;
    const publicationDateBasis = pageDate.value
      ? "publisher_page_reported"
      : searchDate.value ? "search_provider_reported" : "not_reported";
    const reportingPeriodKeys = [...new Set(candidates
      .filter((candidate) => candidate.sourceIndex === sourceIndex)
      .map((candidate) => candidate.reportingPeriodKey))].slice(0, MAX_CANDIDATES);
    const eventDate = await extractExplicitSourceEventDate(source.pageExcerpt);
    return {
      sourceIndex,
      sourceUrl,
      sourcePageHash,
      pageFinalUrl: pageUrls.finalUrl,
      pageFinalUrlStatus: pageUrls.finalUrlStatus,
      pageCanonicalUrl: pageUrls.canonicalUrl,
      pageCanonicalUrlStatus: pageUrls.canonicalUrlStatus,
      searchProviderPublicationDate: searchDate.value,
      searchProviderPublicationDateStatus: searchDate.status,
      publisherPagePublicationDate: pageDate.value,
      publisherPagePublicationDateStatus: pageDate.status,
      publicationDateBasis,
      retrievalTimestamp: retrievedDate.value,
      retrievalTimestampStatus: retrievedDate.status,
      reportingPeriodKeys,
      ...eventDate,
      sourceRightsStatus: "not_assessed",
    };
  }));
  return entries.filter(Boolean);
}

function normalizeSourcePageUrlMetadata(source) {
  const rawFinalUrl = source?.pageFinalUrl ?? null;
  const rawFinalStatus = source?.pageFinalUrlStatus
    ?? (rawFinalUrl ? "reported_unverified" : "not_reported");
  let finalUrlStatus = ["reported_unverified", "not_reported", "invalid"].includes(rawFinalStatus)
    ? rawFinalStatus : "invalid";
  let finalUrl = finalUrlStatus === "reported_unverified" ? safeHttpsUrl(rawFinalUrl) : null;
  let valid = rawFinalStatus === finalUrlStatus;
  if (finalUrlStatus === "reported_unverified" && !finalUrl) {
    finalUrlStatus = "invalid";
    valid = false;
  }
  if (finalUrlStatus === "not_reported" && rawFinalUrl !== null) {
    finalUrlStatus = "invalid";
    valid = false;
  }
  if (finalUrlStatus === "invalid") {
    finalUrl = null;
    valid = false;
  }

  const rawCanonicalUrl = source?.pageCanonicalUrl ?? null;
  const rawCanonicalStatus = source?.pageCanonicalUrlStatus
    ?? (rawCanonicalUrl ? "declared_unverified" : "not_reported");
  let canonicalUrlStatus = ["declared_unverified", "not_reported", "declared_unusable", "invalid"].includes(rawCanonicalStatus)
    ? rawCanonicalStatus : "invalid";
  let canonicalUrl = canonicalUrlStatus === "declared_unverified" ? safeHttpsUrl(rawCanonicalUrl) : null;
  if (rawCanonicalStatus !== canonicalUrlStatus) valid = false;
  if (canonicalUrlStatus === "declared_unverified" && !canonicalUrl) {
    canonicalUrlStatus = "invalid";
    valid = false;
  }
  if (canonicalUrlStatus === "not_reported" && rawCanonicalUrl !== null) {
    canonicalUrlStatus = "invalid";
    valid = false;
  }
  if (canonicalUrlStatus === "declared_unusable" && rawCanonicalUrl !== null) {
    canonicalUrlStatus = "invalid";
    valid = false;
  }
  if (canonicalUrlStatus === "invalid") {
    canonicalUrl = null;
    valid = false;
  }

  return { valid, shapeValid: true, finalUrl, finalUrlStatus, canonicalUrl, canonicalUrlStatus };
}

function isCanonicalLineageDate(value, status) {
  if (status === "reported_unverified") {
    return typeof value === "string"
      && Number.isFinite(Date.parse(value))
      && new Date(value).toISOString() === value;
  }
  return value === null && ["not_reported", "unparseable"].includes(status);
}

function normalizeSourceDateLineage(value) {
  if (!Array.isArray(value) || value.length > 6) return null;
  const seen = new Set();
  const normalized = [];
  for (const item of value) {
    if (!isRecord(item) || !Number.isInteger(item.sourceIndex) || item.sourceIndex < 0 || item.sourceIndex > 5
      || seen.has(item.sourceIndex)) return null;
    const sourceUrl = safeHttpsUrl(item.sourceUrl);
    const sourcePageHash = item.sourcePageHash === null
      ? null
      : typeof item.sourcePageHash === "string" && /^sha256:[a-f0-9]{64}$/.test(item.sourcePageHash)
        ? item.sourcePageHash : undefined;
    const pageUrls = normalizeSourcePageUrlMetadata(item);
    if (!sourceUrl || sourcePageHash === undefined || !pageUrls.shapeValid
      || !isCanonicalLineageDate(item.searchProviderPublicationDate, item.searchProviderPublicationDateStatus)
      || !isCanonicalLineageDate(item.publisherPagePublicationDate, item.publisherPagePublicationDateStatus)
      || !isCanonicalLineageDate(item.retrievalTimestamp, item.retrievalTimestampStatus)
      || !["publisher_page_reported", "search_provider_reported", "not_reported"].includes(item.publicationDateBasis)
      || item.publicationDateBasis !== (item.publisherPagePublicationDateStatus === "reported_unverified"
        ? "publisher_page_reported"
        : item.searchProviderPublicationDateStatus === "reported_unverified" ? "search_provider_reported" : "not_reported")
      || !Array.isArray(item.reportingPeriodKeys) || item.reportingPeriodKeys.length > MAX_CANDIDATES
      || item.reportingPeriodKeys.some((period) => typeof period !== "string" || period.length > 30)
      || !isValidEventDateLineage(item)
      || item.sourceRightsStatus !== "not_assessed") return null;
    seen.add(item.sourceIndex);
    const hasExtendedEventDate = Object.prototype.hasOwnProperty.call(item, "eventDateBasis");
    normalized.push({
      sourceIndex: item.sourceIndex,
      sourceUrl,
      sourcePageHash,
      pageFinalUrl: pageUrls.finalUrl,
      pageFinalUrlStatus: pageUrls.finalUrlStatus,
      pageCanonicalUrl: pageUrls.canonicalUrl,
      pageCanonicalUrlStatus: pageUrls.canonicalUrlStatus,
      searchProviderPublicationDate: item.searchProviderPublicationDate,
      searchProviderPublicationDateStatus: item.searchProviderPublicationDateStatus,
      publisherPagePublicationDate: item.publisherPagePublicationDate,
      publisherPagePublicationDateStatus: item.publisherPagePublicationDateStatus,
      publicationDateBasis: item.publicationDateBasis,
      retrievalTimestamp: item.retrievalTimestamp,
      retrievalTimestampStatus: item.retrievalTimestampStatus,
      reportingPeriodKeys: [...new Set(item.reportingPeriodKeys)],
      eventDate: item.eventDate,
      eventDateStatus: item.eventDateStatus,
      ...(hasExtendedEventDate ? {
        eventDateBasis: item.eventDateBasis,
        eventDateEvidenceHash: item.eventDateEvidenceHash,
      } : {}),
      sourceRightsStatus: "not_assessed",
    });
  }
  return normalized;
}

const SCENARIO_DECIMAL_SCALE = 100_000_000n;

function toScenarioScaledInteger(value) {
  const negative = value < 0;
  const digits = Math.abs(value).toFixed(8).replace(".", "");
  const scaled = BigInt(digits);
  return negative ? -scaled : scaled;
}

function fromScenarioScaledInteger(value) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / SCENARIO_DECIMAL_SCALE;
  const fraction = (absolute % SCENARIO_DECIMAL_SCALE).toString().padStart(8, "0");
  return Number((negative ? "-" : "") + whole.toString() + "." + fraction);
}

function calculateSensitivityScenarioValue(baseValue, changePercent) {
  const baseScaled = toScenarioScaledInteger(baseValue);
  const changeScaled = toScenarioScaledInteger(changePercent);
  const percentageDenominator = 100n * SCENARIO_DECIMAL_SCALE;
  const percentageFactor = percentageDenominator + changeScaled;
  const numerator = baseScaled * percentageFactor;
  const rounded = (numerator + percentageDenominator / 2n) / percentageDenominator;
  return fromScenarioScaledInteger(rounded);
}

function safeHttpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function sha256EntityCoreSourceText(value) {
  if (typeof value !== "string" || !value.length) return null;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof TextEncoder === "undefined") return null;
  try {
    const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
    return "sha256:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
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
  const fiscalQuarter = normalized.match(/^(?:fiscal\s+(?:year\s+)?)?(\d{4})\s+(first|second|third|fourth|1st|2nd|3rd|4th|Q[1-4])\s+quarter$/i);
  if (fiscalQuarter) {
    const ordinal = fiscalQuarter[2].toLowerCase();
    const quarterNumber = ordinal.startsWith("q")
      ? Number(ordinal.slice(1))
      : ({ first: 1, second: 2, third: 3, fourth: 4, "1st": 1, "2nd": 2, "3rd": 3, "4th": 4 })[ordinal];
    return Number.isInteger(quarterNumber) ? "Q" + quarterNumber + ":" + fiscalQuarter[1] : null;
  }
  return null;
}

function findReportingPeriod(sentence) {
  const pattern = /\b(?:FY\s?\d{4}(?:[-/ ]\d{2,4})?|Q[1-4]\s+(?:FY\s?)?\d{4}|(?:fiscal\s+(?:year\s+)?)?\d{4}\s+(?:first|second|third|fourth|1st|2nd|3rd|4th|Q[1-4])\s+quarter)\b/gi;
  const matches = [...String(sentence ?? "").matchAll(pattern)];
  if (matches.length !== 1) return null;
  const label = matches[0][0].replace(/\s+/g, " ").trim();
  const key = normalizePeriod(label);
  return key ? { label, key } : null;
}

function getEntity(sentence) {
  const corporateMatches = [...sentence.matchAll(new RegExp(ENTITY_PATTERN.source, "g"))];
  const authorities = AUTHORITY_ENTITIES.filter(([, pattern]) => pattern.test(sentence));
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

function hasAmbiguousEntityMentions(sentence) {
  const corporateMatches = [...String(sentence ?? "").matchAll(new RegExp(ENTITY_PATTERN.source, "gi"))];
  const authorityMatches = AUTHORITY_ENTITIES.filter(([, pattern]) => {
    pattern.lastIndex = 0;
    const matched = pattern.test(String(sentence ?? ""));
    pattern.lastIndex = 0;
    return matched;
  });
  return corporateMatches.length + authorityMatches.length > 1;
}

function getMetric(sentence) {
  const matches = [];
  for (const [key, pattern] of FINANCIAL_METRICS) {
    pattern.lastIndex = 0;
    if (pattern.test(sentence)) matches.push(key);
    pattern.lastIndex = 0;
  }
  return matches.length === 1 ? matches[0] : null;
}

function currencyCode(rawCurrency) {
  const token = String(rawCurrency ?? "").toUpperCase();
  return token === "₹" || token === "RS" || token === "RS." || token === "INR"
    ? "INR"
    : token === "USD" || token === "$" ? "USD"
      : token === "EUR" || token === "€" ? "EUR"
        : token === "GBP" || token === "£" ? "GBP" : null;
}

function scaledCurrencyValue(displayValue, currency, rawUnit) {
  if (!currency || !Number.isFinite(displayValue) || displayValue <= 0) return null;
  const unit = String(rawUnit ?? "").toLowerCase();
  const scale = unit === "lakh" ? 100_000
    : unit === "crore" ? 10_000_000
      : unit === "million" ? 1_000_000
        : unit === "billion" ? 1_000_000_000
          : unit === "trillion" ? 1_000_000_000_000 : 1;
  const normalizedValue = displayValue * scale;
  if (!Number.isFinite(normalizedValue) || normalizedValue > 1e15) return null;
  return {
    displayValue,
    normalizedValue: Number(normalizedValue.toFixed(8)),
    unitKey: "currency:" + currency,
    displayUnit: currency + (unit ? " " + unit : ""),
  };
}

function parseNumericValue(sentence, periodLabel = null) {
  const withoutPeriod = periodLabel ? sentence.replace(periodLabel, " ") : sentence;
  const currencyPattern = /(?:(₹|INR\b|Rs\.?|USD\b|EUR\b|GBP\b|\$|€|£)\s*)(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(lakh\b|crore\b|million\b|billion\b|trillion\b)?/gi;
  const currencyMatches = [...withoutPeriod.matchAll(currencyPattern)];
  // A separate growth percentage is not a second currency value. More than one
  // explicit currency amount remains ambiguous and is never auto-selected.
  if (currencyMatches.length > 1) return null;
  if (currencyMatches.length === 1) {
    const [, rawCurrency, rawNumber, rawUnit] = currencyMatches[0];
    return scaledCurrencyValue(Number(rawNumber.replace(/,/g, "")), currencyCode(rawCurrency), rawUnit);
  }

  const percentPattern = /(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(%|percent\b|bps\b|basis points\b)/gi;
  const percentMatches = [...withoutPeriod.matchAll(percentPattern)];
  if (percentMatches.length !== 1) return null;
  const displayValue = Number(percentMatches[0][1].replace(/,/g, ""));
  const unit = percentMatches[0][2].toLowerCase();
  if (!Number.isFinite(displayValue) || displayValue <= 0 || displayValue > 100_000) return null;
  return {
    displayValue,
    normalizedValue: Number((unit === "bps" || unit === "basis points" ? displayValue / 100 : displayValue).toFixed(8)),
    unitKey: "percent",
    displayUnit: unit === "bps" || unit === "basis points" ? "bps" : "%",
  };
}

function sentencesFrom(text) {
  const protectedText = text.replace(/\b(Inc|Ltd|Corp|Co)\.\s/gi, "$1§ ");
  return protectedText.split(/(?<=[.!?])\s+/u)
    .map((item) => item.replace(/§ /g, ". ").replace(/\s+/g, " ").trim())
    .filter((item) => item.length >= 30 && item.length <= 500);
}

function paragraphSentenceGroups(text) {
  return String(text ?? "").replace(/\r/g, "\n").split(/\n+/u)
    .map((paragraph) => sentencesFrom(paragraph))
    .filter((sentences) => sentences.length > 0);
}

function getEntityFromHint(hint, contextSentence) {
  if (typeof hint !== "string" || hint.length > 120) return null;
  const normalizedHint = hint.replace(/\s+/g, " ").trim();
  const corporate = normalizedHint.match(ENTITY_PATTERN);
  if (!corporate || corporate[0].replace(/\.$/, "") !== normalizedHint.replace(/\.$/, "")) return null;
  const entity = getEntity(normalizedHint);
  if (!entity) return null;
  const alias = normalizedHint.replace(/\s+(?:Inc\.?|Incorporated|Corp\.?|Corporation|Ltd\.?|Limited|LLC|PLC)$/i, "").trim();
  if (alias.length < 2) return null;
  const normalizedContext = String(contextSentence ?? "").replace(/[®™]/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const normalizedAlias = alias.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!normalizedAlias) return null;
  const aliasPattern = new RegExp("(?:^| )" + normalizedAlias.split(" ").join("\\s+") + "(?: |$)", "g");
  const occurrences = [...normalizedContext.matchAll(aliasPattern)];
  if (occurrences.length !== 1) return null;
  const corporateMatches = [...String(contextSentence ?? "").matchAll(new RegExp(ENTITY_PATTERN.source, "gi"))];
  if (corporateMatches.length > 1) return null;
  if (corporateMatches.length === 1 && getEntity(corporateMatches[0][0])?.key !== entity.key) return null;
  return entity;
}

function sameCandidate(left, right) {
  return isRecord(left) && isRecord(right)
    && (left.contextMode ?? "same_sentence") === (right.contextMode ?? "same_sentence")
    && (left.contextSentenceHash ?? null) === (right.contextSentenceHash ?? null)
    && (left.entityHintHash ?? null) === (right.entityHintHash ?? null)
    && left.candidateId === right.candidateId
    && left.sourceIndex === right.sourceIndex
    && left.sourceUrl === right.sourceUrl
    && left.sourceTitle === right.sourceTitle
    && left.sourcePageHash === right.sourcePageHash
    && left.sourcePageRetrievedAt === right.sourcePageRetrievedAt
    && left.sourcePageFinalUrl === right.sourcePageFinalUrl
    && left.sourcePageFinalUrlStatus === right.sourcePageFinalUrlStatus
    && left.sourcePageCanonicalUrl === right.sourcePageCanonicalUrl
    && left.sourcePageCanonicalUrlStatus === right.sourcePageCanonicalUrlStatus
    && left.sentenceHash === right.sentenceHash
    && left.entityKey === right.entityKey
    && left.entityLabel === right.entityLabel
    && left.metricKey === right.metricKey
    && left.reportingPeriod === right.reportingPeriod
    && left.reportingPeriodKey === right.reportingPeriodKey
    && left.displayValue === right.displayValue
    && left.normalizedValue === right.normalizedValue
    && left.unitKey === right.unitKey
    && left.displayUnit === right.displayUnit
    && left.claimTruthStatus === "not_assessed"
    && right.claimTruthStatus === "not_assessed"
    && left.sourceIndependenceStatus === "not_assessed"
    && right.sourceIndependenceStatus === "not_assessed"
    && left.interpretation === "illustrative_sensitivity_not_forecast"
    && right.interpretation === "illustrative_sensitivity_not_forecast";
}

/**
 * Extracts lexical numeric candidates only from timestamped, bounded publisher
 * page excerpts whose stored SHA-256 still matches. It does not establish
 * publisher identity, claim truth, source independence or financial meaning.
 */
export async function extractEntityCoreQuantSourceCandidates(sources) {
  if (!Array.isArray(sources)) return [];
  const candidates = [];
  for (let sourceIndex = 0; sourceIndex < Math.min(sources.length, 6); sourceIndex += 1) {
    const source = sources[sourceIndex];
    if (!isRecord(source) || source.pageStatus !== "retrieved-unverified"
      || !normalizeSourcePageUrlMetadata(source).valid
      || !isFreshSourceCapture(source.pageRetrievedAt)
      || typeof source.pageExcerptSha256 !== "string"
      || !/^sha256:[a-f0-9]{64}$/.test(source.pageExcerptSha256)) continue;
    const url = safeHttpsUrl(source.url);
    const excerpt = cleanExcerpt(source.pageExcerpt);
    if (!url || !excerpt) continue;
    const capturedHash = await sha256EntityCoreSourceText(excerpt);
    if (capturedHash !== source.pageExcerptSha256) continue;
    const seen = new Set();
    const pageUrls = normalizeSourcePageUrlMetadata(source);
    const entityHint = typeof source.entityContextHint === "string"
      ? source.entityContextHint.replace(/\s+/g, " ").trim().slice(0, 120)
      : "";
    for (const sentences of paragraphSentenceGroups(excerpt)) {
      for (let sentenceIndex = 0; sentenceIndex < sentences.length; sentenceIndex += 1) {
        const sentence = sentences[sentenceIndex];
        const normalizedSentence = sentence.toLowerCase().replace(/[^a-z0-9%₹$€£]+/g, " ").trim();
        if (seen.has(normalizedSentence)) continue;
        seen.add(normalizedSentence);

        const directPeriod = findReportingPeriod(sentence);
        const directEntity = getEntity(sentence);
        const directMetric = getMetric(sentence);
        const directNumeric = parseNumericValue(sentence, directPeriod?.label ?? null);
        let contextMode = "same_sentence";
        let contextSentence = null;
        let entityHintHash = null;
        let period = directPeriod;
        let entity = directEntity;
        let metricKey = directMetric;
        let numeric = directNumeric;

        if (!period || !entity || !metricKey || !numeric) {
          const previous = sentenceIndex > 0 ? sentences[sentenceIndex - 1] : null;
          if (previous
            && !hasAmbiguousEntityMentions(sentence)
            && !hasAmbiguousEntityMentions(previous)) {
            const previousPeriod = findReportingPeriod(previous);
            const directPeriodKey = period?.key ?? null;
            const previousPeriodKey = previousPeriod?.key ?? null;
            if (directPeriodKey && previousPeriodKey && directPeriodKey !== previousPeriodKey) continue;

            const previousEntity = getEntity(previous);
            const hintedEntity = !previousEntity ? getEntityFromHint(entityHint, previous) : null;
            const previousContextEntity = previousEntity ?? hintedEntity;
            // A previous sentence may supply a reporting period only when its
            // issuer context is present and agrees with any issuer named by
            // the target sentence. Never move a period across company identity.
            if (directEntity && previousContextEntity && directEntity.key !== previousContextEntity.key) continue;
            const canUsePreviousContext = Boolean(previousContextEntity);
            const contextPeriod = period ?? (canUsePreviousContext ? previousPeriod : null);
            const contextEntity = entity ?? previousContextEntity;
            const contextMetric = metricKey ?? getMetric(previous);
            const contextNumeric = numeric ?? parseNumericValue(sentence, directPeriod?.label ?? null);
            if (contextPeriod && contextEntity && contextMetric && contextNumeric) {
              period = contextPeriod;
              entity = contextEntity;
              metricKey = contextMetric;
              numeric = contextNumeric;
              contextMode = "previous_sentence_same_paragraph";
              contextSentence = previous;
              if (hintedEntity) entityHintHash = await sha256EntityCoreSourceText(entityHint);
            }
          }
        }

        if (!period || !entity || !metricKey || !numeric) continue;
        const sentenceHash = await sha256EntityCoreSourceText(sentence);
        const contextSentenceHash = contextSentence
          ? await sha256EntityCoreSourceText(contextSentence)
          : null;
        if (!sentenceHash || (contextSentence && !contextSentenceHash)
          || (contextMode === "previous_sentence_same_paragraph" && !contextSentenceHash)) continue;
        const candidateDigestMaterial = contextMode === "same_sentence"
          ? url + "\n" + (pageUrls.finalUrl ?? "") + "\n" + (pageUrls.canonicalUrl ?? "")
            + "\n" + capturedHash + "\n" + sentenceHash
          : url + "\n" + (pageUrls.finalUrl ?? "") + "\n" + (pageUrls.canonicalUrl ?? "")
            + "\n" + capturedHash + "\n" + sentenceHash + "\n" + contextMode
            + "\n" + (contextSentenceHash ?? "") + "\n" + (entityHintHash ?? "");
        const candidateDigest = await sha256EntityCoreSourceText(candidateDigestMaterial);
        if (!candidateDigest) continue;
        candidates.push({
          candidateId: "entity_claim_" + candidateDigest.slice(7, 27),
          sourceIndex,
          sourceUrl: url,
          sourceTitle: typeof source.pageTitle === "string" && source.pageTitle.trim()
            ? source.pageTitle.trim().slice(0, 220)
            : (typeof source.title === "string" ? source.title.slice(0, 220) : "Captured public page"),
          sourcePageHash: capturedHash,
          sourcePageRetrievedAt: new Date(source.pageRetrievedAt).toISOString(),
          sourcePageFinalUrl: pageUrls.finalUrl,
          sourcePageFinalUrlStatus: pageUrls.finalUrlStatus,
          sourcePageCanonicalUrl: pageUrls.canonicalUrl,
          sourcePageCanonicalUrlStatus: pageUrls.canonicalUrlStatus,
          sentenceHash,
          ...(contextMode === "previous_sentence_same_paragraph" ? {
            contextMode,
            contextSentenceHash,
            entityHintHash,
          } : {}),
          entityKey: entity.key,
          entityLabel: entity.label,
          metricKey,
          reportingPeriod: period.label,
          reportingPeriodKey: period.key,
          displayValue: numeric.displayValue,
          normalizedValue: numeric.normalizedValue,
          unitKey: numeric.unitKey,
          displayUnit: numeric.displayUnit,
          claimTruthStatus: "not_assessed",
          sourceIndependenceStatus: "not_assessed",
          interpretation: "illustrative_sensitivity_not_forecast",
        });
        if (candidates.length >= MAX_CANDIDATES) return candidates;
      }
    }
  }
  return candidates;
}

function getRegisteredDomainIdentity(sourceUrl) {
  const identity = getFinanceSourceIdentityForUrl(sourceUrl);
  return identity ? {
    category: identity.category,
    canonicalName: identity.canonicalName,
    domain: identity.domain,
    identityGroup: identity.identityGroup,
  } : null;
}

function createEntityCoreClaimAssessment(valueComparisonStatus) {
  const status = valueComparisonStatus === "single_source" ? "single_source_only"
    : valueComparisonStatus === "values_agree" ? "matching_values_unverified"
      : valueComparisonStatus === "values_conflict" ? "conflicting_values"
        : "conflicting_values_within_source";
  return {
    version: 1,
    status,
    valueComparisonStatus,
    corroborationStatus: "not_assessed",
    publisherAuthenticityStatus: "not_assessed",
    documentAuthorshipStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    claimTruthStatus: "not_assessed",
    contentReuseRightsStatus: "not_assessed",
    chronologyInterpretation: "publication_and_event_dates_source_reported_unverified_retrieval_timestamp_recorded",
    uncertaintyReasons: [
      "publisher_authenticity_not_assessed",
      "document_authorship_not_assessed",
      "source_independence_not_assessed",
      "claim_truth_not_assessed",
      "content_reuse_rights_not_assessed",
    ],
  };
}

function createEntityCoreQuantSourceComparison(candidates) {
  const uniqueCandidates = [...new Map(candidates.slice(0, MAX_CANDIDATES)
    .map((candidate) => [candidate.candidateId, candidate])).values()];
  const grouped = new Map();
  for (const candidate of uniqueCandidates) {
    if (!isRecord(candidate) || !safeHttpsUrl(candidate.sourceUrl)) continue;
    const scopeKey = JSON.stringify([
      candidate.entityKey,
      candidate.metricKey,
      candidate.reportingPeriodKey,
      candidate.unitKey,
    ]);
    if (!grouped.has(scopeKey)) grouped.set(scopeKey, []);
    grouped.get(scopeKey).push(candidate);
  }

  const groups = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right))
    .map(([, items]) => {
      const byUrl = new Map();
      for (const item of items) {
        // Comparison deduplicates redirect aliases by the URL that actually served
        // the page. A publisher-declared canonical URL remains metadata only.
        const sourceUrl = safeHttpsUrl(item.sourcePageFinalUrl) ?? safeHttpsUrl(item.sourceUrl);
        if (!byUrl.has(sourceUrl)) {
          byUrl.set(sourceUrl, {
            sourceUrl,
            host: new URL(sourceUrl).hostname.toLowerCase(),
            registeredDomainIdentity: getRegisteredDomainIdentity(sourceUrl),
            candidateIds: [],
            sourceIndices: [],
            normalizedValues: [],
          });
        }
        const source = byUrl.get(sourceUrl);
        source.candidateIds.push(item.candidateId);
        source.sourceIndices.push(item.sourceIndex);
        source.normalizedValues.push(Number(item.normalizedValue));
      }
      const sources = [...byUrl.values()].map((source) => ({
        ...source,
        candidateIds: [...new Set(source.candidateIds)].sort(),
        sourceIndices: [...new Set(source.sourceIndices)].sort((left, right) => left - right),
        normalizedValues: [...new Set(source.normalizedValues)].sort((left, right) => left - right),
      })).sort((left, right) => left.sourceUrl.localeCompare(right.sourceUrl));
      const values = [...new Set(sources.flatMap((source) => source.normalizedValues))]
        .sort((left, right) => left - right);
      const sourceCount = sources.length;
      const distinctHostCount = new Set(sources.map((source) => source.host)).size;
      const registeredIdentities = [...new Map(sources
        .filter((source) => source.registeredDomainIdentity)
        .map((source) => [
          source.registeredDomainIdentity.identityGroup,
          source.registeredDomainIdentity,
        ])).values()]
        .sort((left, right) => left.identityGroup.localeCompare(right.identityGroup));
      const registeredIdentityCount = registeredIdentities.length;
      const unregisteredHostCount = new Set(sources
        .filter((source) => !source.registeredDomainIdentity)
        .map((source) => source.host)).size;
      const withinSourceConflict = sources.some((source) => source.normalizedValues.length > 1);
      const status = withinSourceConflict ? "within_source_conflict"
        : sourceCount < 2 ? "single_source"
          : values.length === 1 ? "values_agree" : "values_conflict";
      return {
        entityKey: items[0].entityKey,
        entityLabel: items[0].entityLabel,
        metricKey: items[0].metricKey,
        reportingPeriodKey: items[0].reportingPeriodKey,
        unitKey: items[0].unitKey,
        candidateCount: items.length,
        sourceCount,
        distinctHostCount,
        registeredIdentityCount,
        registeredIdentities,
        unregisteredHostCount,
        values,
        sources,
        status,
        claimAssessment: createEntityCoreClaimAssessment(status),
      };
    });

  const candidateCount = uniqueCandidates.length;
  const status = groups.length === 0 ? "not_available"
    : groups.length === 1 ? groups[0].status : "multiple_scopes";
  const coverageLimited = candidates.length >= MAX_CANDIDATES;
  return {
    version: 1,
    identityRegistryVersion: 1,
    captureLineageVersion: 1,
    claimAssessmentVersion: 1,
    status,
    candidateCount,
    coverageLimited,
    groups,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "observed_value_comparison_not_claim_verification",
    summary: groups.length === 0
      ? "No hash-matched numeric claims were available for source-value comparison. Claim truth and source independence remain unassessed."
      : "Compared up to " + candidateCount + " bounded numeric claim candidate(s) across " + groups.length
        + " entity/metric/period/unit scope(s). Agreement or conflict describes captured values only; registered domain identities are hostname labels, not publisher authentication or independence evidence."
        + (coverageLimited ? " The three-candidate extraction limit was reached, so additional claims may be unexamined." : ""),
  };
}

function normalizeEntityCoreQuantSourceComparison(value) {
  const statuses = ["not_available", "single_source", "values_agree", "values_conflict", "within_source_conflict", "multiple_scopes"];
  const groupStatuses = ["single_source", "values_agree", "values_conflict", "within_source_conflict"];
  const identityRegistryPresent = Object.prototype.hasOwnProperty.call(value ?? {}, "identityRegistryVersion");
  const captureLineagePresent = Object.prototype.hasOwnProperty.call(value ?? {}, "captureLineageVersion");
  const claimAssessmentPresent = Object.prototype.hasOwnProperty.call(value ?? {}, "claimAssessmentVersion");
  if (!isRecord(value) || value.version !== 1
    || (identityRegistryPresent && value.identityRegistryVersion !== 1)
    || (captureLineagePresent && value.captureLineageVersion !== 1)
    || (claimAssessmentPresent && value.claimAssessmentVersion !== 1)
    || !statuses.includes(value.status)
    || !Number.isInteger(value.candidateCount) || value.candidateCount < 0 || value.candidateCount > MAX_CANDIDATES
    || typeof value.coverageLimited !== "boolean"
    || !Array.isArray(value.groups) || value.groups.length > MAX_CANDIDATES
    || value.claimTruthStatus !== "not_assessed"
    || value.sourceIndependenceStatus !== "not_assessed"
    || value.interpretation !== "observed_value_comparison_not_claim_verification"
    || typeof value.summary !== "string" || value.summary.length > 500) return null;

  const groups = [];
  let countedCandidates = 0;
  for (const group of value.groups) {
    if (!isRecord(group)
      || typeof group.entityKey !== "string" || !/^[a-z0-9_]{1,120}$/.test(group.entityKey)
      || typeof group.entityLabel !== "string" || group.entityLabel.length > 220
      || typeof group.metricKey !== "string" || !/^[a-z_]{1,60}$/.test(group.metricKey)
      || typeof group.reportingPeriodKey !== "string" || group.reportingPeriodKey.length > 30
      || typeof group.unitKey !== "string" || !/^(?:currency:(?:INR|USD|EUR|GBP)|percent)$/.test(group.unitKey)
      || !Number.isInteger(group.candidateCount) || group.candidateCount < 1 || group.candidateCount > MAX_CANDIDATES
      || !Number.isInteger(group.sourceCount) || group.sourceCount < 1 || group.sourceCount > 6
      || !Number.isInteger(group.distinctHostCount) || group.distinctHostCount < 1 || group.distinctHostCount > group.sourceCount
      || (identityRegistryPresent && (
        !Number.isInteger(group.registeredIdentityCount) || group.registeredIdentityCount < 0 || group.registeredIdentityCount > group.sourceCount
        || !Array.isArray(group.registeredIdentities) || group.registeredIdentities.length > group.sourceCount
        || !Number.isInteger(group.unregisteredHostCount) || group.unregisteredHostCount < 0 || group.unregisteredHostCount > group.sourceCount
      ))
      || !Array.isArray(group.values) || group.values.length < 1 || group.values.length > MAX_CANDIDATES
      || group.values.some((number) => !Number.isFinite(number) || number <= 0 || number > 1e15)
      || !Array.isArray(group.sources) || group.sources.length !== group.sourceCount
      || !groupStatuses.includes(group.status)) return null;

    const sourceUrls = new Set();
    const hosts = new Set();
    const candidateIds = new Set();
    const sourceValues = new Set();
    const sources = [];
    let sourceConflict = false;
    for (const source of group.sources) {
      const sourceUrl = isRecord(source) ? safeHttpsUrl(source.sourceUrl) : null;
      if (!sourceUrl || sourceUrls.has(sourceUrl)
        || typeof source.host !== "string" || source.host !== new URL(sourceUrl).hostname.toLowerCase()
        || !Array.isArray(source.candidateIds) || source.candidateIds.length < 1 || source.candidateIds.length > MAX_CANDIDATES
        || source.candidateIds.some((id) => typeof id !== "string" || !/^entity_claim_[a-f0-9]{20}$/.test(id))
        || (captureLineagePresent && (
          !Array.isArray(source.sourceIndices) || source.sourceIndices.length < 1 || source.sourceIndices.length > MAX_CANDIDATES
          || source.sourceIndices.some((index) => !Number.isInteger(index) || index < 0 || index > 5)
          || new Set(source.sourceIndices).size !== source.sourceIndices.length
          || JSON.stringify([...source.sourceIndices].sort((left, right) => left - right)) !== JSON.stringify(source.sourceIndices)
        ))
        || !Array.isArray(source.normalizedValues) || source.normalizedValues.length < 1 || source.normalizedValues.length > MAX_CANDIDATES
        || source.normalizedValues.some((number) => !Number.isFinite(number) || number <= 0 || number > 1e15)) return null;
      const registeredDomainIdentity = getRegisteredDomainIdentity(sourceUrl);
      if (identityRegistryPresent && (!Object.prototype.hasOwnProperty.call(source, "registeredDomainIdentity")
        || JSON.stringify(source.registeredDomainIdentity) !== JSON.stringify(registeredDomainIdentity))) return null;
      sourceUrls.add(sourceUrl);
      hosts.add(source.host);
      for (const id of source.candidateIds) {
        if (candidateIds.has(id)) return null;
        candidateIds.add(id);
      }
      if (source.normalizedValues.length > 1) sourceConflict = true;
      for (const number of source.normalizedValues) sourceValues.add(number);
      sources.push({
        sourceUrl,
        host: source.host,
        ...(identityRegistryPresent ? { registeredDomainIdentity } : {}),
        candidateIds: [...source.candidateIds].sort(),
        ...(captureLineagePresent ? { sourceIndices: [...source.sourceIndices] } : {}),
        normalizedValues: [...new Set(source.normalizedValues)].sort((left, right) => left - right),
      });
    }
    const values = [...sourceValues].sort((left, right) => left - right);
    const expectedStatus = sourceConflict ? "within_source_conflict"
      : sourceUrls.size < 2 ? "single_source"
        : values.length === 1 ? "values_agree" : "values_conflict";
    const expectedClaimAssessment = createEntityCoreClaimAssessment(expectedStatus);
    if (claimAssessmentPresent
      ? JSON.stringify(group.claimAssessment) !== JSON.stringify(expectedClaimAssessment)
      : Object.prototype.hasOwnProperty.call(group, "claimAssessment")) return null;
    const registeredIdentities = [...new Map(sources
      .filter((source) => source.registeredDomainIdentity)
      .map((source) => [
        source.registeredDomainIdentity.identityGroup,
        source.registeredDomainIdentity,
      ])).values()]
      .sort((left, right) => left.identityGroup.localeCompare(right.identityGroup));
    const unregisteredHostCount = new Set(sources
      .filter((source) => !source.registeredDomainIdentity)
      .map((source) => source.host)).size;
    if (group.status !== expectedStatus
      || group.candidateCount !== candidateIds.size
      || group.distinctHostCount !== hosts.size
      || JSON.stringify([...group.values].sort((left, right) => left - right)) !== JSON.stringify(values)
      || (identityRegistryPresent && (
        group.registeredIdentityCount !== registeredIdentities.length
        || group.unregisteredHostCount !== unregisteredHostCount
        || JSON.stringify(group.registeredIdentities) !== JSON.stringify(registeredIdentities)
      ))) return null;
    countedCandidates += group.candidateCount;
    groups.push({
      entityKey: group.entityKey,
      entityLabel: group.entityLabel,
      metricKey: group.metricKey,
      reportingPeriodKey: group.reportingPeriodKey,
      unitKey: group.unitKey,
      candidateCount: group.candidateCount,
      sourceCount: group.sourceCount,
      distinctHostCount: group.distinctHostCount,
      ...(identityRegistryPresent ? {
        registeredIdentityCount: registeredIdentities.length,
        registeredIdentities,
        unregisteredHostCount,
      } : {}),
      values,
      sources: sources.sort((left, right) => left.sourceUrl.localeCompare(right.sourceUrl)),
      status: expectedStatus,
      ...(claimAssessmentPresent ? { claimAssessment: expectedClaimAssessment } : {}),
    });
  }
  const expectedOverallStatus = groups.length === 0 ? "not_available"
    : groups.length === 1 ? groups[0].status : "multiple_scopes";
  if (countedCandidates !== value.candidateCount
    || value.status !== expectedOverallStatus) return null;
  return {
    version: 1,
    ...(identityRegistryPresent ? { identityRegistryVersion: 1 } : {}),
    ...(captureLineagePresent ? { captureLineageVersion: 1 } : {}),
    ...(claimAssessmentPresent ? { claimAssessmentVersion: 1 } : {}),
    status: expectedOverallStatus,
    candidateCount: value.candidateCount,
    coverageLimited: value.coverageLimited,
    groups,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "observed_value_comparison_not_claim_verification",
    summary: value.summary.trim(),
  };
}

function toCaptureLineageLegacyEntityCoreQuantSourceComparison(value) {
  const { claimAssessmentVersion, ...legacy } = value;
  return {
    ...legacy,
    groups: legacy.groups.map(({ claimAssessment, ...group }) => group),
  };
}

function toIdentityRegistryLegacyEntityCoreQuantSourceComparison(value) {
  return {
    version: 1,
    identityRegistryVersion: 1,
    status: value.status,
    candidateCount: value.candidateCount,
    coverageLimited: value.coverageLimited,
    groups: value.groups.map((group) => ({
      entityKey: group.entityKey,
      entityLabel: group.entityLabel,
      metricKey: group.metricKey,
      reportingPeriodKey: group.reportingPeriodKey,
      unitKey: group.unitKey,
      candidateCount: group.candidateCount,
      sourceCount: group.sourceCount,
      distinctHostCount: group.distinctHostCount,
      registeredIdentityCount: group.registeredIdentityCount,
      registeredIdentities: group.registeredIdentities,
      unregisteredHostCount: group.unregisteredHostCount,
      values: group.values,
      sources: group.sources.map((source) => ({
        sourceUrl: source.sourceUrl,
        host: source.host,
        registeredDomainIdentity: source.registeredDomainIdentity,
        candidateIds: source.candidateIds,
        normalizedValues: source.normalizedValues,
      })),
      status: group.status,
    })),
    claimTruthStatus: value.claimTruthStatus,
    sourceIndependenceStatus: value.sourceIndependenceStatus,
    interpretation: value.interpretation,
    summary: value.summary.trim(),
  };
}

function toLegacyEntityCoreQuantSourceComparison(value) {
  return {
    version: 1,
    status: value.status,
    candidateCount: value.candidateCount,
    coverageLimited: value.coverageLimited,
    groups: value.groups.map((group) => ({
      entityKey: group.entityKey,
      entityLabel: group.entityLabel,
      metricKey: group.metricKey,
      reportingPeriodKey: group.reportingPeriodKey,
      unitKey: group.unitKey,
      candidateCount: group.candidateCount,
      sourceCount: group.sourceCount,
      distinctHostCount: group.distinctHostCount,
      values: group.values,
      sources: group.sources.map((source) => ({
        sourceUrl: source.sourceUrl,
        host: source.host,
        candidateIds: source.candidateIds,
        normalizedValues: source.normalizedValues,
      })),
      status: group.status,
    })),
    claimTruthStatus: value.claimTruthStatus,
    sourceIndependenceStatus: value.sourceIndependenceStatus,
    interpretation: value.interpretation,
    summary: value.groups.length === 0
      ? "No hash-matched numeric claims were available for source-value comparison. Claim truth and source independence remain unassessed."
      : "Compared up to " + value.candidateCount + " bounded numeric claim candidate(s) across " + value.groups.length
        + " entity/metric/period/unit scope(s). Agreement or conflict describes captured values only; it does not establish claim truth or source independence."
        + (value.coverageLimited ? " The three-candidate extraction limit was reached, so additional claims may be unexamined." : ""),
  };
}

/**
 * Risk Auditor's source-candidate intake. Only a single, hash-valid candidate
 * is eligible for automatic sensitivity. Zero candidates are a valid limitation;
 * multiple candidates are ambiguous and require a separate selection step.
 */
export async function assessEntityCoreQuantSourceCandidates(sources) {
  const captured = Array.isArray(sources)
    ? sources.filter((item) => isRecord(item) && item.pageStatus === "retrieved-unverified")
    : [];
  const hashValid = [];
  const pageUrlLineageValid = [];
  for (const source of captured) {
    pageUrlLineageValid.push(normalizeSourcePageUrlMetadata(source).valid);
    const excerpt = cleanExcerpt(source.pageExcerpt);
    const url = safeHttpsUrl(source.url);
    const timestampValid = isFreshSourceCapture(source.pageRetrievedAt);
    const storedHashValid = typeof source.pageExcerptSha256 === "string"
      && /^sha256:[a-f0-9]{64}$/.test(source.pageExcerptSha256);
    const currentHash = excerpt ? await sha256EntityCoreSourceText(excerpt) : null;
    hashValid.push(Boolean(url && timestampValid && storedHashValid && currentHash === source.pageExcerptSha256));
  }
  const candidates = await extractEntityCoreQuantSourceCandidates(sources);
  const sourceDateLineage = await createSourceDateLineage(sources, candidates);
  const sourceDateLineageHash = await sha256EntityCoreSourceText(JSON.stringify(sourceDateLineage));
  const crossSourceComparison = createEntityCoreQuantSourceComparison(candidates);
  const crossSourceComparisonHash = await sha256EntityCoreSourceText(JSON.stringify(crossSourceComparison));
  const hashesPassed = captured.length > 0 && hashValid.length === captured.length && hashValid.every(Boolean);
  const pageUrlLineagePassed = pageUrlLineageValid.length === captured.length && pageUrlLineageValid.every(Boolean);
  const dateLineageSemanticsValid = sourceDateLineage.every((item) =>
    isValidEventDateLineage(item)
    && item.sourceRightsStatus === "not_assessed"
    && ["reported_unverified", "not_reported"].includes(item.pageFinalUrlStatus)
    && ["declared_unverified", "not_reported", "declared_unusable"].includes(item.pageCanonicalUrlStatus)
    && isCanonicalLineageDate(item.searchProviderPublicationDate, item.searchProviderPublicationDateStatus)
    && isCanonicalLineageDate(item.publisherPagePublicationDate, item.publisherPagePublicationDateStatus)
    && isCanonicalLineageDate(item.retrievalTimestamp, item.retrievalTimestampStatus));
  const checks = [
    {
      checkId: "captured_page_excerpt_hash_matches",
      status: captured.length === 0 ? "not_applicable" : hashesPassed ? "passed" : "failed",
    },
    {
      checkId: "resolved_page_url_lineage_is_well_formed",
      status: captured.length === 0 ? "not_applicable" : pageUrlLineagePassed ? "passed" : "failed",
    },
    {
      checkId: "single_unambiguous_numeric_candidate",
      status: candidates.length === 1 ? "passed" : candidates.length === 0 ? "not_applicable" : "failed",
    },
    {
      checkId: "candidate_claim_truth_not_assessed",
      status: candidates.length === 1 ? "passed" : "not_applicable",
    },
    {
      checkId: "candidate_source_independence_not_assessed",
      status: candidates.length === 1 ? "passed" : "not_applicable",
    },
    {
      checkId: "source_date_lineage_hash_matches",
      status: sourceDateLineageHash ? "passed" : "failed",
    },
    {
      checkId: "event_date_not_inferred_from_publication_or_reporting_period",
      status: dateLineageSemanticsValid ? "passed" : "failed",
    },
    {
      checkId: "source_rights_status_not_assumed",
      status: sourceDateLineage.every((item) => item.sourceRightsStatus === "not_assessed") ? "passed" : "failed",
    },
    {
      checkId: "cross_source_value_comparison_hash_matches",
      status: crossSourceComparisonHash ? "passed" : "failed",
    },
    {
      checkId: "cross_source_comparison_does_not_assert_truth_or_independence",
      status: crossSourceComparison.claimTruthStatus === "not_assessed"
        && crossSourceComparison.sourceIndependenceStatus === "not_assessed" ? "passed" : "failed",
    },
  ];
  const status = captured.length > 0 && (!hashesPassed || !pageUrlLineagePassed)
    ? "invalid_capture"
    : candidates.length === 1 ? "passed"
      : candidates.length === 0 ? "not_available" : "ambiguous";
  return {
    version: 1,
    status,
    capturedPageCount: captured.length,
    candidateCount: candidates.length,
    candidate: status === "passed" ? candidates[0] : null,
    sourceDateLineage,
    sourceDateLineageHash,
    crossSourceComparison,
    crossSourceComparisonHash,
    checks,
    summary: status === "passed"
      ? "Risk Auditor isolated one numeric claim from a hash-matched page. Publication, retrieval and explicit source-reported event dates are separated; event dates remain unverified and source rights, claim truth and source independence remain unassessed."
      : status === "ambiguous"
        ? "Multiple numeric source candidates were found. No candidate was selected for sensitivity. Publication and retrieval dates remain separate; explicit event dates are selected only when unambiguous, and source rights, claim truth and source independence remain unassessed."
        : status === "invalid_capture"
          ? "At least one retrieved page excerpt failed its stored integrity or provenance check. No source-derived sensitivity may be generated; event dates cannot be relied on and source rights remain unassessed."
          : "No unambiguous numeric claim was available in the hash-matched page excerpts. No source-derived sensitivity was generated; event dates require explicit source phrases and source rights remain unassessed.",
  };
}

/**
 * Deterministic, non-probabilistic bull/base/stress arithmetic. The base value
 * is accepted only from the candidate returned by the Risk source review.
 */
export async function createEntityCoreQuantSourceSensitivity(candidate, assumptions = DEFAULT_ASSUMPTIONS) {
  if (!isRecord(candidate)
    || candidate.claimTruthStatus !== "not_assessed"
    || candidate.sourceIndependenceStatus !== "not_assessed"
    || candidate.interpretation !== "illustrative_sensitivity_not_forecast"
    || typeof candidate.candidateId !== "string"
    || !/^entity_claim_[a-f0-9]{20}$/.test(candidate.candidateId)
    || !safeHttpsUrl(candidate.sourceUrl)
    || !normalizeSourcePageUrlMetadata({
      pageFinalUrl: candidate.sourcePageFinalUrl,
      pageFinalUrlStatus: candidate.sourcePageFinalUrlStatus,
      pageCanonicalUrl: candidate.sourcePageCanonicalUrl,
      pageCanonicalUrlStatus: candidate.sourcePageCanonicalUrlStatus,
    }).valid
    || !/^sha256:[a-f0-9]{64}$/.test(candidate.sourcePageHash)
    || !/^sha256:[a-f0-9]{64}$/.test(candidate.sentenceHash)
    || (candidate.contextMode !== undefined
      && candidate.contextMode !== "previous_sentence_same_paragraph")
    || (candidate.contextMode === "previous_sentence_same_paragraph"
      && (!/^sha256:[a-f0-9]{64}$/.test(candidate.contextSentenceHash ?? "")
        || (candidate.entityHintHash != null
          && !/^sha256:[a-f0-9]{64}$/.test(candidate.entityHintHash))))
    || !isFreshSourceCapture(candidate.sourcePageRetrievedAt)
    || typeof candidate.unitKey !== "string" || !/^(?:currency:(?:INR|USD|EUR|GBP)|percent)$/.test(candidate.unitKey)
    || typeof candidate.metricKey !== "string" || !/^[a-z_]{1,60}$/.test(candidate.metricKey)
    || !Number.isFinite(Number(candidate.displayValue)) || Number(candidate.displayValue) <= 0
    || !Number.isFinite(Number(candidate.normalizedValue))
    || Number(candidate.normalizedValue) <= 0) {
    throw new Error("A Risk-reviewed, unverified numeric source candidate is required.");
  }
  const input = {
    bullChangePercent: Number(assumptions.bullChangePercent),
    baseChangePercent: Number(assumptions.baseChangePercent),
    stressChangePercent: Number(assumptions.stressChangePercent),
  };
  for (const [name, value] of Object.entries(input)) {
    if (!Number.isFinite(value) || value < -100 || value > 1000) {
      throw new Error(name + " must be between -100 and 1000.");
    }
  }
  const baseValue = Number(Number(candidate.normalizedValue).toFixed(8));
  const scenarios = [
    ["Bull", input.bullChangePercent],
    ["Base", input.baseChangePercent],
    ["Stress", input.stressChangePercent],
  ].map(([label, changePercent]) => ({
    label,
    changePercent,
    value: calculateSensitivityScenarioValue(baseValue, changePercent),
  }));
  const result = {
    version: 1,
    operation: "scenario_sensitivity",
    candidateId: candidate.candidateId,
    sourceUrl: candidate.sourceUrl,
    sourcePageHash: candidate.sourcePageHash,
    sourcePageRetrievedAt: candidate.sourcePageRetrievedAt,
    sourcePageFinalUrl: candidate.sourcePageFinalUrl,
    sourcePageFinalUrlStatus: candidate.sourcePageFinalUrlStatus,
    sourcePageCanonicalUrl: candidate.sourcePageCanonicalUrl,
    sourcePageCanonicalUrlStatus: candidate.sourcePageCanonicalUrlStatus,
    sentenceHash: candidate.sentenceHash,
    ...(candidate.contextMode === "previous_sentence_same_paragraph" ? {
      contextMode: candidate.contextMode,
      contextSentenceHash: candidate.contextSentenceHash,
      entityHintHash: candidate.entityHintHash,
    } : {}),
    entityKey: candidate.entityKey,
    entityLabel: candidate.entityLabel,
    metricKey: candidate.metricKey,
    reportingPeriodKey: candidate.reportingPeriodKey,
    baseValue,
    displayValue: Number(candidate.displayValue),
    unitKey: candidate.unitKey,
    displayUnit: candidate.displayUnit,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "illustrative_sensitivity_not_forecast",
    assumptions: input,
    scenarios,
    note: "Hypothetical arithmetic from one source-derived numeric claim. These cases are not predictions, probabilities, a price target or investment advice.",
  };
  const resultHash = await sha256EntityCoreSourceText(JSON.stringify(result));
  if (!resultHash) throw new Error("A SHA-256 digest is required to persist the sensitivity calculation.");
  return { ...result, resultHash };
}

/**
 * Independent post-Quant Risk verification. Re-extracts the source candidate
 * from the persisted page excerpt, then recomputes every scenario and digest.
 */
export async function reviewEntityCoreQuantSourceSensitivity({ sources, candidateReview, sensitivity }) {
  const checks = [];
  const rechecked = await assessEntityCoreQuantSourceCandidates(sources);
  const reviewShapeValid = isRecord(candidateReview)
    && candidateReview.version === 1
    && ["passed", "not_available", "ambiguous", "invalid_capture"].includes(candidateReview.status)
    && Number.isInteger(candidateReview.capturedPageCount)
    && Number.isInteger(candidateReview.candidateCount);
  const candidateAvailable = reviewShapeValid
    && candidateReview.status === "passed"
    && isRecord(candidateReview.candidate);
  const sensitivityPresent = isRecord(sensitivity);

  const reviewStatusShapeMatches = reviewShapeValid && candidateReview.status === rechecked.status
    && candidateReview.capturedPageCount === rechecked.capturedPageCount
    && candidateReview.candidateCount === rechecked.candidateCount;
  const dateLineageFieldsPresent = Object.prototype.hasOwnProperty.call(candidateReview ?? {}, "sourceDateLineage")
    || Object.prototype.hasOwnProperty.call(candidateReview ?? {}, "sourceDateLineageHash");
  let sourceDateLineageMatches = null;
  if (dateLineageFieldsPresent) {
    const storedLineage = candidateReview.sourceDateLineage;
    const storedLineageUsesLegacyEventDateShape = Array.isArray(storedLineage)
      && storedLineage.every((item) => isRecord(item)
        && !Object.prototype.hasOwnProperty.call(item, "eventDateBasis")
        && !Object.prototype.hasOwnProperty.call(item, "eventDateEvidenceHash"));
    const legacyCanBeRechecked = storedLineageUsesLegacyEventDateShape
      && rechecked.sourceDateLineage.every((item) => item.eventDateStatus === "not_extracted");
    const expectedLineage = legacyCanBeRechecked
      ? toLegacyEntityCoreSourceDateLineage(rechecked.sourceDateLineage)
      : rechecked.sourceDateLineage;
    const expectedLineageHash = await sha256EntityCoreSourceText(JSON.stringify(expectedLineage));
    sourceDateLineageMatches = Array.isArray(storedLineage)
      && typeof candidateReview.sourceDateLineageHash === "string"
      && candidateReview.sourceDateLineageHash === expectedLineageHash
      && JSON.stringify(storedLineage) === JSON.stringify(expectedLineage);
  }
  checks.push({
    checkId: "source_date_lineage_matches_independent_reextraction",
    status: !dateLineageFieldsPresent ? "not_applicable" : sourceDateLineageMatches ? "passed" : "failed",
  });
  const comparisonFieldsPresent = Object.prototype.hasOwnProperty.call(candidateReview ?? {}, "crossSourceComparison")
    || Object.prototype.hasOwnProperty.call(candidateReview ?? {}, "crossSourceComparisonHash");
  let crossSourceComparisonMatches = null;
  if (comparisonFieldsPresent) {
    const usesClaimAssessment = candidateReview.crossSourceComparison?.claimAssessmentVersion === 1;
    const usesCaptureLineage = candidateReview.crossSourceComparison?.captureLineageVersion === 1;
    const usesIdentityRegistry = candidateReview.crossSourceComparison?.identityRegistryVersion === 1;
    const expectedComparison = usesClaimAssessment
      ? rechecked.crossSourceComparison
      : usesCaptureLineage
        ? toCaptureLineageLegacyEntityCoreQuantSourceComparison(rechecked.crossSourceComparison)
        : usesIdentityRegistry
          ? toIdentityRegistryLegacyEntityCoreQuantSourceComparison(rechecked.crossSourceComparison)
          : toLegacyEntityCoreQuantSourceComparison(rechecked.crossSourceComparison);
    const expectedComparisonHash = await sha256EntityCoreSourceText(JSON.stringify(expectedComparison));
    crossSourceComparisonMatches = Boolean(
      normalizeEntityCoreQuantSourceComparison(candidateReview.crossSourceComparison)
      && typeof candidateReview.crossSourceComparisonHash === "string"
      && candidateReview.crossSourceComparisonHash === expectedComparisonHash
      && JSON.stringify(candidateReview.crossSourceComparison) === JSON.stringify(expectedComparison),
    );
  }
  checks.push({
    checkId: "cross_source_value_comparison_matches_independent_reextraction",
    status: !comparisonFieldsPresent ? "not_applicable" : crossSourceComparisonMatches ? "passed" : "failed",
  });
  const reviewStatusMatches = reviewStatusShapeMatches
    && (!dateLineageFieldsPresent || sourceDateLineageMatches === true)
    && (!comparisonFieldsPresent || crossSourceComparisonMatches === true);
  checks.push({
    checkId: "risk_candidate_review_matches_independent_reextraction",
    status: reviewStatusMatches ? "passed" : "failed",
  });

  if (candidateAvailable) {
    const candidateMatches = rechecked.status === "passed"
      && sameCandidate(candidateReview.candidate, rechecked.candidate);
    checks.push({
      checkId: "quant_source_candidate_matches_risk_receipt",
      status: candidateMatches ? "passed" : "failed",
    });
    if (sensitivityPresent && candidateMatches) {
      let fieldsMatch = false;
      try {
        const expected = await createEntityCoreQuantSourceSensitivity(candidateReview.candidate, sensitivity.assumptions);
        fieldsMatch = sensitivity.version === expected.version
          && sensitivity.operation === expected.operation
          && sensitivity.candidateId === expected.candidateId
          && sensitivity.sourceUrl === expected.sourceUrl
          && sensitivity.sourcePageHash === expected.sourcePageHash
          && sensitivity.sourcePageRetrievedAt === expected.sourcePageRetrievedAt
          && sensitivity.sourcePageFinalUrl === expected.sourcePageFinalUrl
          && sensitivity.sourcePageFinalUrlStatus === expected.sourcePageFinalUrlStatus
          && sensitivity.sourcePageCanonicalUrl === expected.sourcePageCanonicalUrl
          && sensitivity.sourcePageCanonicalUrlStatus === expected.sourcePageCanonicalUrlStatus
          && sensitivity.sentenceHash === expected.sentenceHash
          && (sensitivity.contextMode ?? "same_sentence") === (expected.contextMode ?? "same_sentence")
          && (sensitivity.contextSentenceHash ?? null) === (expected.contextSentenceHash ?? null)
          && (sensitivity.entityHintHash ?? null) === (expected.entityHintHash ?? null)
          && sensitivity.entityKey === expected.entityKey
          && sensitivity.entityLabel === expected.entityLabel
          && sensitivity.metricKey === expected.metricKey
          && sensitivity.reportingPeriodKey === expected.reportingPeriodKey
          && sensitivity.baseValue === expected.baseValue
          && sensitivity.displayValue === expected.displayValue
          && sensitivity.unitKey === expected.unitKey
          && sensitivity.displayUnit === expected.displayUnit
          && JSON.stringify(sensitivity.assumptions) === JSON.stringify(expected.assumptions)
          && sensitivity.claimTruthStatus === "not_assessed"
          && sensitivity.sourceIndependenceStatus === "not_assessed"
          && sensitivity.interpretation === "illustrative_sensitivity_not_forecast"
          && JSON.stringify(sensitivity.scenarios) === JSON.stringify(expected.scenarios)
          && sensitivity.note === expected.note
          && sensitivity.resultHash === expected.resultHash;
      } catch {
        // Malformed Quant output is a failed review receipt, not an escaped Risk exception.
      }
      checks.push({
        checkId: "source_candidate_sensitivity_formula_and_hash_match",
        status: fieldsMatch ? "passed" : "failed",
      });
    } else {
      checks.push({ checkId: "source_candidate_sensitivity_formula_and_hash_match", status: "failed" });
    }
  } else {
    const safeNoSensitivity = reviewShapeValid
      && reviewStatusMatches
      && ["not_available", "ambiguous"].includes(rechecked.status)
      && !sensitivityPresent;
    checks.push({
      checkId: "source_candidate_sensitivity_not_fabricated_when_unavailable",
      status: safeNoSensitivity ? "passed" : "failed",
    });
    checks.push({
      checkId: "source_candidate_sensitivity_formula_and_hash_match",
      status: "not_applicable",
    });
  }

  checks.push({
    checkId: "source_candidate_claim_truth_and_independence_remain_unassessed",
    status: sensitivityPresent
      && sensitivity.claimTruthStatus === "not_assessed"
      && sensitivity.sourceIndependenceStatus === "not_assessed"
      ? "passed"
      : candidateAvailable ? "failed" : sensitivityPresent ? "failed" : "not_applicable",
  });
  checks.push({
    checkId: "source_candidate_sensitivity_is_not_a_forecast",
    status: sensitivityPresent && sensitivity.interpretation === "illustrative_sensitivity_not_forecast"
      ? "passed"
      : candidateAvailable || sensitivityPresent ? "failed" : "not_applicable",
  });
  const verificationStatus = checks.some((item) => item.status === "failed") ? "failed" : "passed";
  return {
    verificationStatus,
    summary: verificationStatus === "passed"
      ? candidateAvailable
        ? "Risk Auditor independently re-extracted the hash-bound source candidate and verified the exact Quant sensitivity arithmetic and result hash. Source truth and independence remain unassessed."
        : "Risk Auditor confirmed that no unambiguous hash-bound source candidate was available and no source-derived sensitivity was fabricated."
      : "Risk Auditor rejected the Quant source-candidate sensitivity because its independent source review, lineage, arithmetic, digest or limitation labels did not match.",
    checks,
  };
}

export function normalizeEntityCoreQuantSourceCandidateReview(value) {
  if (!isRecord(value) || value.version !== 1
    || !["passed", "not_available", "ambiguous", "invalid_capture"].includes(value.status)
    || !Number.isInteger(value.capturedPageCount) || value.capturedPageCount < 0 || value.capturedPageCount > 6
    || !Number.isInteger(value.candidateCount) || value.candidateCount < 0 || value.candidateCount > MAX_CANDIDATES
    || typeof value.summary !== "string" || value.summary.length > 500
    || !Array.isArray(value.checks) || value.checks.length > 12) return null;
  const checks = value.checks.flatMap((item) =>
    isRecord(item) && typeof item.checkId === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(item.checkId)
      && ["passed", "failed", "not_applicable"].includes(item.status)
      ? [{ checkId: item.checkId, status: item.status }]
      : []);
  if (checks.length !== value.checks.length) return null;
  const candidate = value.status === "passed" && isRecord(value.candidate) ? value.candidate : null;
  if (value.status === "passed" && (!candidate || value.candidateCount !== 1)) return null;
  if (value.status !== "passed" && value.candidate != null) return null;
  let candidateContext = null;
  if (candidate) {
    const contextMode = candidate.contextMode ?? "same_sentence";
    if (contextMode === "previous_sentence_same_paragraph") {
      if (!/^sha256:[a-f0-9]{64}$/.test(candidate.contextSentenceHash ?? "")
        || (candidate.entityHintHash != null
          && !/^sha256:[a-f0-9]{64}$/.test(candidate.entityHintHash))) return null;
      candidateContext = {
        contextMode,
        contextSentenceHash: candidate.contextSentenceHash,
        entityHintHash: candidate.entityHintHash ?? null,
      };
    } else if (contextMode !== "same_sentence"
      || (candidate.contextSentenceHash != null && candidate.contextSentenceHash !== "")
      || (candidate.entityHintHash != null && candidate.entityHintHash !== "")) return null;
  }
  const dateLineageFieldsPresent = Object.prototype.hasOwnProperty.call(value, "sourceDateLineage")
    || Object.prototype.hasOwnProperty.call(value, "sourceDateLineageHash");
  const sourceDateLineage = dateLineageFieldsPresent
    ? normalizeSourceDateLineage(value.sourceDateLineage)
    : null;
  if (dateLineageFieldsPresent && (!sourceDateLineage
    || typeof value.sourceDateLineageHash !== "string"
    || !/^sha256:[a-f0-9]{64}$/.test(value.sourceDateLineageHash))) return null;
  const comparisonFieldsPresent = Object.prototype.hasOwnProperty.call(value, "crossSourceComparison")
    || Object.prototype.hasOwnProperty.call(value, "crossSourceComparisonHash");
  const crossSourceComparison = comparisonFieldsPresent
    ? normalizeEntityCoreQuantSourceComparison(value.crossSourceComparison)
    : null;
  if (comparisonFieldsPresent && (!crossSourceComparison
    || typeof value.crossSourceComparisonHash !== "string"
    || !/^sha256:[a-f0-9]{64}$/.test(value.crossSourceComparisonHash))) return null;
  if (candidate) {
    const safeUrl = safeHttpsUrl(candidate.sourceUrl);
    if (!safeUrl || typeof candidate.candidateId !== "string" || !/^entity_claim_[a-f0-9]{20}$/.test(candidate.candidateId)
      || !Number.isInteger(candidate.sourceIndex) || candidate.sourceIndex < 0 || candidate.sourceIndex > 5
      || typeof candidate.sourceTitle !== "string" || candidate.sourceTitle.length > 220
      || typeof candidate.sourcePageHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(candidate.sourcePageHash)
      || typeof candidate.sentenceHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(candidate.sentenceHash)
      || !Number.isFinite(Date.parse(candidate.sourcePageRetrievedAt ?? ""))
      || !normalizeSourcePageUrlMetadata({
        pageFinalUrl: candidate.sourcePageFinalUrl,
        pageFinalUrlStatus: candidate.sourcePageFinalUrlStatus,
        pageCanonicalUrl: candidate.sourcePageCanonicalUrl,
        pageCanonicalUrlStatus: candidate.sourcePageCanonicalUrlStatus,
      }).valid
      || !Number.isFinite(candidate.normalizedValue) || candidate.normalizedValue <= 0 || candidate.normalizedValue > 1e15
      || !Number.isFinite(candidate.displayValue) || candidate.displayValue <= 0
      || typeof candidate.entityKey !== "string" || candidate.entityKey.length > 120
      || typeof candidate.entityLabel !== "string" || candidate.entityLabel.length > 220
      || typeof candidate.metricKey !== "string" || !/^[a-z_]{1,60}$/.test(candidate.metricKey)
      || typeof candidate.reportingPeriod !== "string" || candidate.reportingPeriod.length > 30
      || typeof candidate.reportingPeriodKey !== "string" || candidate.reportingPeriodKey.length > 30
      || typeof candidate.unitKey !== "string" || !/^(?:currency:(?:INR|USD|EUR|GBP)|percent)$/.test(candidate.unitKey)
      || typeof candidate.displayUnit !== "string" || candidate.displayUnit.length > 40
      || candidate.claimTruthStatus !== "not_assessed"
      || candidate.sourceIndependenceStatus !== "not_assessed"
      || candidate.interpretation !== "illustrative_sensitivity_not_forecast") return null;
  }
  return {
    version: 1,
    status: value.status,
    capturedPageCount: value.capturedPageCount,
    candidateCount: value.candidateCount,
    ...(dateLineageFieldsPresent ? {
      sourceDateLineage,
      sourceDateLineageHash: value.sourceDateLineageHash,
    } : {}),
    ...(comparisonFieldsPresent ? {
      crossSourceComparison,
      crossSourceComparisonHash: value.crossSourceComparisonHash,
    } : {}),
    candidate: candidate ? {
      candidateId: candidate.candidateId,
      sourceIndex: candidate.sourceIndex,
      sourceUrl: safeHttpsUrl(candidate.sourceUrl),
      sourceTitle: candidate.sourceTitle,
      sourcePageHash: candidate.sourcePageHash,
      sourcePageRetrievedAt: new Date(candidate.sourcePageRetrievedAt).toISOString(),
      sourcePageFinalUrl: candidate.sourcePageFinalUrl,
      sourcePageFinalUrlStatus: candidate.sourcePageFinalUrlStatus,
      sourcePageCanonicalUrl: candidate.sourcePageCanonicalUrl,
      sourcePageCanonicalUrlStatus: candidate.sourcePageCanonicalUrlStatus,
      sentenceHash: candidate.sentenceHash,
      ...(candidateContext ? candidateContext : {}),
      entityKey: candidate.entityKey,
      entityLabel: candidate.entityLabel,
      metricKey: candidate.metricKey,
      reportingPeriod: candidate.reportingPeriod,
      reportingPeriodKey: candidate.reportingPeriodKey,
      displayValue: candidate.displayValue,
      normalizedValue: candidate.normalizedValue,
      unitKey: candidate.unitKey,
      displayUnit: candidate.displayUnit,
      claimTruthStatus: "not_assessed",
      sourceIndependenceStatus: "not_assessed",
      interpretation: "illustrative_sensitivity_not_forecast",
    } : null,
    checks,
    summary: value.summary.trim(),
  };
}

export function normalizeEntityCoreQuantSourceSensitivity(value) {
  if (!isRecord(value) || value.version !== 1 || value.operation !== "scenario_sensitivity"
    || typeof value.candidateId !== "string" || !/^entity_claim_[a-f0-9]{20}$/.test(value.candidateId)
    || !safeHttpsUrl(value.sourceUrl)
    || typeof value.sourcePageHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value.sourcePageHash)
    || typeof value.sentenceHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value.sentenceHash)
    || (value.contextMode !== undefined && value.contextMode !== "previous_sentence_same_paragraph")
    || (value.contextMode === "previous_sentence_same_paragraph"
      && (!/^sha256:[a-f0-9]{64}$/.test(value.contextSentenceHash ?? "")
        || (value.entityHintHash != null
          && !/^sha256:[a-f0-9]{64}$/.test(value.entityHintHash))))
    || !Number.isFinite(Date.parse(value.sourcePageRetrievedAt ?? ""))
    || !normalizeSourcePageUrlMetadata({
      pageFinalUrl: value.sourcePageFinalUrl,
      pageFinalUrlStatus: value.sourcePageFinalUrlStatus,
      pageCanonicalUrl: value.sourcePageCanonicalUrl,
      pageCanonicalUrlStatus: value.sourcePageCanonicalUrlStatus,
    }).valid
    || typeof value.entityKey !== "string" || value.entityKey.length > 120
    || typeof value.entityLabel !== "string" || value.entityLabel.length > 220
    || typeof value.metricKey !== "string" || !/^[a-z_]{1,60}$/.test(value.metricKey)
    || typeof value.reportingPeriodKey !== "string" || value.reportingPeriodKey.length > 30
    || !Number.isFinite(value.baseValue) || value.baseValue <= 0 || value.baseValue > 1e15
    || !Number.isFinite(value.displayValue) || value.displayValue <= 0
    || typeof value.unitKey !== "string" || !/^(?:currency:(?:INR|USD|EUR|GBP)|percent)$/.test(value.unitKey)
    || typeof value.displayUnit !== "string" || value.displayUnit.length > 40
    || value.claimTruthStatus !== "not_assessed"
    || value.sourceIndependenceStatus !== "not_assessed"
    || value.interpretation !== "illustrative_sensitivity_not_forecast"
    || !isRecord(value.assumptions)
    || !Array.isArray(value.scenarios) || value.scenarios.length !== 3
    || typeof value.note !== "string" || value.note.length > 500
    || typeof value.resultHash !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value.resultHash)) return null;
  const assumptions = {
    bullChangePercent: Number(value.assumptions.bullChangePercent),
    baseChangePercent: Number(value.assumptions.baseChangePercent),
    stressChangePercent: Number(value.assumptions.stressChangePercent),
  };
  if (Object.values(assumptions).some((number) => !Number.isFinite(number) || number < -100 || number > 1000)) return null;
  const expectedLabels = ["Bull", "Base", "Stress"];
  const scenarios = value.scenarios.map((item, index) => ({
    label: item?.label,
    changePercent: item?.changePercent,
    value: item?.value,
    expectedChange: [assumptions.bullChangePercent, assumptions.baseChangePercent, assumptions.stressChangePercent][index],
  }));
  if (scenarios.some((item, index) => item.label !== expectedLabels[index]
    || item.changePercent !== item.expectedChange
    || !Number.isFinite(item.value)
    || item.value < 0
    || Math.abs(item.value - calculateSensitivityScenarioValue(value.baseValue, item.expectedChange)) > 1e-8)) return null;
  return {
    version: 1,
    operation: "scenario_sensitivity",
    candidateId: value.candidateId,
    sourceUrl: safeHttpsUrl(value.sourceUrl),
    sourcePageHash: value.sourcePageHash,
    sourcePageRetrievedAt: new Date(value.sourcePageRetrievedAt).toISOString(),
    sourcePageFinalUrl: value.sourcePageFinalUrl,
    sourcePageFinalUrlStatus: value.sourcePageFinalUrlStatus,
    sourcePageCanonicalUrl: value.sourcePageCanonicalUrl,
    sourcePageCanonicalUrlStatus: value.sourcePageCanonicalUrlStatus,
    sentenceHash: value.sentenceHash,
    ...(value.contextMode === "previous_sentence_same_paragraph" ? {
      contextMode: value.contextMode,
      contextSentenceHash: value.contextSentenceHash,
      entityHintHash: value.entityHintHash ?? null,
    } : {}),
    entityKey: value.entityKey,
    entityLabel: value.entityLabel,
    metricKey: value.metricKey,
    reportingPeriodKey: value.reportingPeriodKey,
    baseValue: value.baseValue,
    displayValue: value.displayValue,
    unitKey: value.unitKey,
    displayUnit: value.displayUnit,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    interpretation: "illustrative_sensitivity_not_forecast",
    assumptions,
    scenarios: scenarios.map(({ label, changePercent, value: scenarioValue }) => ({
      label, changePercent, value: scenarioValue,
    })),
    note: value.note.trim(),
    resultHash: value.resultHash,
  };
}
