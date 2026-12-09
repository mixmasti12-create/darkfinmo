import { createHash } from "node:crypto";
import { getFinanceSourceIdentityForUrl } from "./finance-source-identity.mjs";

const MAX_CANDIDATES_PER_SOURCE = 4;
const MAX_REVIEW_CANDIDATES_PER_SOURCE = 2;
const MAX_CLAIM_CHARS = 240;
const MAX_CANDIDATE_SOURCE_URL_CHARS = 512;
const MAX_CANDIDATE_SOURCE_TITLE_CHARS = 120;
const MAX_TEXT_CHARS = 100_000;

const DATE_META_KEYS = new Set([
  "article:published_time",
  "datepublished",
  "dc.date.issued",
  "dc.date",
  "pubdate",
  "publication_date",
  "date",
]);

const FINANCIAL_TOPICS = Object.freeze([
  ["policy_rate", /\b(reverse repo rate|federal funds rate|repo rate|policy rate|bank rate|cash rate)\b/i],
  ["inflation", /\b(inflation|consumer price index|\bCPI\b|wholesale price index|\bWPI\b)\b/i],
  ["gdp", /\b(GDP|gross domestic product|economic growth)\b/i],
  ["revenue", /\b(revenue|turnover|net sales)\b/i],
  ["net_income", /\b(net income|net profit|profit after tax|\bPAT\b)\b/i],
  ["earnings", /\b(earnings|\bEPS\b|per share)\b/i],
  ["yield", /\b(treasury yield|bond yield|yield)\b/i],
  ["interest_rate", /\b(interest rate|lending rate|deposit rate|borrowing cost)\b/i],
  ["debt", /\b(fiscal deficit|public debt|liabilities|debt)\b/i],
  ["market_cap", /\b(market capitalization|market capitalisation|market cap)\b/i],
  ["share_price", /\b(share price|stock price|closing price|trading price)\b/i],
  ["volume", /\b(trading volume|average daily volume|turnover volume)\b/i],
  ["dividend", /\b(dividend|payout ratio)\b/i],
  ["assets", /\b(assets under management|total assets|asset growth|\bAUM\b)\b/i],
  ["capital_ratio", /\b(capital adequacy|\bCAR\b|\bCET1\b|capital ratio)\b/i],
  ["unemployment", /\b(unemployment|jobless rate|labour participation|labor participation)\b/i],
  ["exchange_rate", /\b(exchange rate|currency pair|foreign exchange|\bforex\b)\b/i],
]);

function attributes(tag) {
  const result = {};
  const pattern = /([a-zA-Z_:][a-zA-Z0-9:_.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    result[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return result;
}

function normalizeIsoDate(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[Tt ][0-9:.+\-Zz]+)?$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return match[1] + "-" + match[2] + "-" + match[3];
}

/**
 * Extract only explicit publication-date metadata. A page-provided date is a
 * candidate, not proof of publication time; callers must preserve that status.
 */
export function extractPublicationDateMetadata(html) {
  if (typeof html !== "string" || html.length === 0) {
    return { publicationDate: null, publicationDateStatus: "not_extracted", publicationDateSource: null };
  }

  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag[0]);
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop ?? "").trim().toLowerCase();
    if (!DATE_META_KEYS.has(key)) continue;
    const publicationDate = normalizeIsoDate(attrs.content ?? "");
    if (publicationDate) {
      return {
        publicationDate,
        publicationDateStatus: "metadata_extracted_not_independently_verified",
        publicationDateSource: "meta:" + key,
      };
    }
  }

  for (const tag of html.matchAll(/<time\b[^>]*>/gi)) {
    const attrs = attributes(tag[0]);
    if (!attrs.datetime) continue;
    const publicationDate = normalizeIsoDate(attrs.datetime);
    if (publicationDate) {
      return {
        publicationDate,
        publicationDateStatus: "metadata_extracted_not_independently_verified",
        publicationDateSource: "time:datetime",
      };
    }
  }

  return { publicationDate: null, publicationDateStatus: "not_extracted", publicationDateSource: null };
}

function sentenceCandidates(text) {
  const bounded = typeof text === "string" ? text.slice(0, MAX_TEXT_CHARS) : "";
  return bounded
    .replace(/\r/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/u)
    .map(value => value.replace(/\s+/g, " ").trim())
    .filter(value => value.length >= 35 && value.length <= MAX_CLAIM_CHARS);
}

function topicTags(sentence) {
  return FINANCIAL_TOPICS.filter(([, pattern]) => pattern.test(sentence)).map(([tag]) => tag).slice(0, 4);
}

function numericMentions(sentence) {
  const pattern = /(?:(?:₹|INR\b|USD\b|EUR\b|GBP\b|\$|€|£)\s*)?-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:%|percent\b|bps\b|basis points\b|million\b|billion\b|trillion\b|crore\b|lakh\b)?/gi;
  // Reporting-period years and fiscal-year suffixes are metadata, not financial values.
  let valueText = sentence;
  // A full calendar date is provenance context, not a financial amount. Strip
  // valid dates before parsing numeric mentions so "8 December 2026" cannot
  // be mistaken for a value of 8.
  for (const dateMention of extractExplicitCalendarDateMentions(sentence)) {
    valueText = valueText.split(dateMention.text).join(" ");
  }
  valueText = valueText
    .replace(/\bQ[1-4](?:\s+FY)?\s?\d{4}\b/gi, " ")
    .replace(/\bFY\s?\d{4}(?:[-/ ]\d{2,4})?\b/gi, " ");
  const mentions = [];
  for (const match of valueText.matchAll(pattern)) {
    const raw = match[0].trim();
    if (!raw || !/\d/.test(raw)) continue;
    const numericValue = Number(raw.replace(/[^\d.\-]/g, ""));
    if (!Number.isFinite(numericValue)) continue;
    const unitMatch = raw.match(/(%|percent|bps|basis points|million|billion|trillion|crore|lakh)$/i);
    const currencyMatch = raw.match(/^(₹|INR|USD|EUR|GBP|\$|€|£)/i);
    const currency = currencyMatch?.[1]?.toUpperCase() ?? null;
    const unit = unitMatch?.[1]?.toLowerCase() ?? null;
    // Do not report a year alone as a financial value.
    if (!unit && numericValue >= 1900 && numericValue <= 2100) continue;
    if (mentions.some(item => item.raw === raw)) continue;
    mentions.push({ raw, numericValue, currency, unit });
    if (mentions.length >= 4) break;
  }
  return mentions;
}

function periodMentions(sentence) {
  const found = [];
  let reportingText = sentence;
  // A complete day-month-year date is not a monthly reporting period. Remove
  // validated full dates before scanning month/year period labels.
  for (const dateMention of extractExplicitCalendarDateMentions(sentence)) {
    reportingText = reportingText.split(dateMention.text).join(" ");
  }
  const patterns = [
    /\bFY\s?\d{4}(?:[-/ ]\d{2,4})?\b/gi,
    /\bQ[1-4](?:\s+FY)?\s?\d{4}\b/gi,
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b/gi,
  ];
  for (const pattern of patterns) {
    for (const match of reportingText.matchAll(pattern)) {
      const value = match[0].replace(/\s+/g, " ").trim();
      if (!found.includes(value)) found.push(value);
    }
  }
  // Avoid double-counting a fiscal year embedded in a quarter label.
  return found.filter(value => !found.some(other =>
    other !== value && other.length > value.length &&
    other.toLowerCase().includes(value.toLowerCase()))).slice(0, 3);
}

const ENTITY_ALIASES = Object.freeze([
  ["reserve_bank_of_india", /\b(?:reserve bank of india|RBI)\b/i],
  ["federal_reserve", /\b(?:federal reserve(?: system)?|the fed)\b/i],
  ["european_central_bank", /\b(?:european central bank|ECB)\b/i],
  ["bank_of_england", /\b(?:bank of england|BoE)\b/i],
  ["securities_and_exchange_board_of_india", /\b(?:securities and exchange board of india|SEBI)\b/i],
  ["us_securities_and_exchange_commission", /\b(?:(?:U\.S\.\s+)?securities and exchange commission|SEC)\b/i],
  ["national_stock_exchange_of_india", /\b(?:national stock exchange of india|NSE)\b/i],
  ["bombay_stock_exchange", /\b(?:bombay stock exchange|BSE)\b/i],
  ["bank_for_international_settlements", /\b(?:bank for international settlements|BIS)\b/i],
  ["international_monetary_fund", /\b(?:international monetary fund|IMF)\b/i],
  ["world_bank", /\bWorld Bank\b/i],
  ["financial_conduct_authority", /\b(?:financial conduct authority|FCA)\b/i],
  ["european_securities_and_markets_authority", /\b(?:european securities and markets authority|ESMA)\b/i],
  ["international_organization_of_securities_commissions", /\b(?:international organization of securities commissions|IOSCO)\b/i],
]);
const CORPORATE_ENTITY_PATTERN = /\b([A-Z][A-Za-z0-9&.'’()-]*(?:\s+[A-Z][A-Za-z0-9&.'’()-]*){0,5}\s+(?:Inc\.?|Incorporated|Corp\.?|Corporation|Ltd\.?|Limited|LLC|PLC))\b/g;
const MONTH_NUMBERS = new Map([
  ["january", "01"], ["february", "02"], ["march", "03"], ["april", "04"],
  ["may", "05"], ["june", "06"], ["july", "07"], ["august", "08"],
  ["september", "09"], ["october", "10"], ["november", "11"], ["december", "12"],
]);
const SCALE_FACTORS = Object.freeze({
  lakh: 100_000,
  million: 1_000_000,
  crore: 10_000_000,
  billion: 1_000_000_000,
  trillion: 1_000_000_000_000,
});
function normalizeExplicitCalendarDate(raw) {
  const iso = normalizeIsoDate(raw);
  if (iso) return iso;
  let match = raw.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (match) {
    const month = MONTH_NUMBERS.get(match[2].toLowerCase());
    if (month) return normalizeIsoDate(match[3] + "-" + month + "-" + match[1].padStart(2, "0"));
  }
  match = raw.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (match) {
    const month = MONTH_NUMBERS.get(match[1].toLowerCase());
    if (month) return normalizeIsoDate(match[3] + "-" + month + "-" + match[2].padStart(2, "0"));
  }
  return null;
}

function extractExplicitCalendarDateMentions(sentence) {
  if (typeof sentence !== "string" || !sentence) return [];
  const monthNames = "January|February|March|April|May|June|July|August|September|October|November|December";
  const patterns = [
    /\b\d{4}-\d{2}-\d{2}\b/g,
    new RegExp("\\b(?:0?[1-9]|[12]\\d|3[01])\\s+(?:" + monthNames + ")\\s+\\d{4}\\b", "gi"),
    new RegExp("\\b(?:" + monthNames + ")\\s+(?:0?[1-9]|[12]\\d|3[01]),?\\s+\\d{4}\\b", "gi"),
  ];
  const mentions = [];
  const seenText = new Set();
  for (const pattern of patterns) {
    for (const match of sentence.matchAll(pattern)) {
      const text = match[0];
      if (seenText.has(text.toLowerCase())) continue;
      const date = normalizeExplicitCalendarDate(text);
      if (!date) continue;
      seenText.add(text.toLowerCase());
      mentions.push({
        text,
        date,
        status: "explicit_date_mention_candidate_unverified",
      });
    }
  }
  return mentions;
}

const MAX_CROSS_SOURCE_COMPARISONS = 6;

function canonicalLegalEntity(name) {
  return name.toLowerCase()
    .replace(/\bincorporated\b/g, "inc")
    .replace(/\bcorporation\b/g, "corp")
    .replace(/\blimited\b/g, "ltd")
    .replace(/[.,]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function entityContext(sentence) {
  const entities = new Map();
  for (const [key, pattern] of ENTITY_ALIASES) {
    if (pattern.test(sentence)) entities.set(key, key.replace(/_/g, " "));
  }
  for (const match of sentence.matchAll(CORPORATE_ENTITY_PATTERN)) {
    const label = match[1].replace(/[.,]+$/, "").trim();
    const canonical = canonicalLegalEntity(label);
    if (canonical) entities.set("corporate:" + canonical.replace(/\s+/g, "_"), label);
  }
  if (entities.size === 1) {
    const [key, label] = entities.entries().next().value;
    return { key, status: "explicit_entity_candidate_unverified" };
  }
  return {
    key: null,
    label: null,
    status: entities.size > 1 ? "multiple_entities_ambiguous" : "entity_not_identified",
  };
}

function normalizeReportingPeriod(value) {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  const fiscal = cleaned.match(/^FY\s?(\d{4})(?:[-/ ](\d{2,4}))?$/i);
  if (fiscal) {
    const startYear = Number(fiscal[1]);
    if (!fiscal[2]) return "FY_SINGLE:" + fiscal[1];
    let endYear = Number(fiscal[2]);
    if (fiscal[2].length === 2) {
      endYear += Math.floor(startYear / 100) * 100;
      if (endYear < startYear) endYear += 100;
    }
    if (endYear < startYear || endYear > startYear + 2) return null;
    return "FY_RANGE:" + fiscal[1] + "-" + String(endYear);
  }
  const quarter = cleaned.match(/^Q([1-4])(?:\s+(FY))?\s?(\d{4})$/i);
  if (quarter) {
    return (quarter[2] ? "FISCAL_QUARTER:" : "CALENDAR_QUARTER:") +
      quarter[3] + ":Q" + quarter[1];
  }
  const month = cleaned.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (month && MONTH_NUMBERS.has(month[1].toLowerCase())) {
    return "MONTH:" + month[2] + "-" + MONTH_NUMBERS.get(month[1].toLowerCase());
  }
  return null;
}

function normalizeCurrency(value) {
  if (value === "₹") return "INR";
  if (value === "€") return "EUR";
  if (value === "£") return "GBP";
  if (value === "$") return "SYMBOL:$";
  const code = typeof value === "string" ? value.toUpperCase() : "";
  return ["INR", "USD", "EUR", "GBP"].includes(code) ? code : null;
}

function normalizeNumericMention(mention) {
  if (!mention || !Number.isFinite(mention.numericValue)) {
    return { status: "numeric_value_unavailable", unitKey: null, normalizedValue: null };
  }
  const unit = typeof mention.unit === "string" ? mention.unit.toLowerCase() : null;
  const currency = normalizeCurrency(mention.currency);
  let normalizedValue = mention.numericValue;
  let unitKey = null;

  if (currency === null && (unit === "%" || unit === "percent")) {
    unitKey = "percent";
  } else if (currency === null && (unit === "bps" || unit === "basis points")) {
    unitKey = "percent";
    normalizedValue = normalizedValue / 100;
  } else if (currency && currency !== "SYMBOL:$" && SCALE_FACTORS[unit]) {
    unitKey = "currency:" + currency;
    normalizedValue *= SCALE_FACTORS[unit];
  } else if (currency && currency !== "SYMBOL:$" && unit === null) {
    unitKey = "currency:" + currency;
  }

  if (!unitKey || !Number.isFinite(normalizedValue)) {
    return {
      status: "unit_or_currency_not_comparable",
      unitKey: null,
      normalizedValue: null,
    };
  }
  return {
    status: "comparable_candidate_value_unverified",
    unitKey,
    normalizedValue: Number(normalizedValue.toFixed(8)),
  };
}

function normalizeCandidateContext(sentence, topics, periods, numbers) {
  const entity = entityContext(sentence);
  const periodKey = periods.length === 1 ? normalizeReportingPeriod(periods[0]) : null;
  const numeric = numbers.length === 1
    ? normalizeNumericMention(numbers[0])
    : { status: numbers.length > 1 ? "multiple_numeric_mentions" : "no_numeric_mention", unitKey: null, normalizedValue: null };
  const dateMentionCandidates = extractExplicitCalendarDateMentions(sentence);
  const topicDefinition = topics.length === 1 ? FINANCIAL_TOPICS.find(([key]) => key === topics[0]) : null;
  const metricPattern = topicDefinition
    ? new RegExp(topicDefinition[1].source, topicDefinition[1].flags + "g")
    : null;
  const metricPhrases = metricPattern
    ? [...sentence.matchAll(metricPattern)].map(match => match[0].toLowerCase().replace(/\s+/g, " "))
    : [];
  const uniqueMetricPhrases = [...new Set(metricPhrases)];
  const metricPhrase = uniqueMetricPhrases.length === 1 ? uniqueMetricPhrases[0] : null;
  return {
    version: "candidate_context_v1",
    metric: {
      key: topics.length === 1 ? topics[0] : null,
      phrase: metricPhrase,
      status: metricPhrase ? "single_metric_phrase_candidate" :
        (uniqueMetricPhrases.length > 1 ? "multiple_metric_phrases_ambiguous" : "multiple_or_missing_metric_phrase"),
    },
    entity,
    reportingPeriod: {
      label: periods.length === 1 ? periods[0] : null,
      key: periodKey,
      status: periodKey ? "explicit_period_candidate_unverified" :
        (periods.length > 1 ? "multiple_periods_ambiguous" : "period_not_identified_or_not_normalizable"),
    },
    numericValue: numeric,
    dateMentions: {
      status: dateMentionCandidates.length === 0 ? "no_explicit_calendar_date_mention"
        : dateMentionCandidates.length === 1 ? "one_explicit_date_mention_candidate_unverified"
          : "multiple_explicit_date_mention_candidates_unverified",
      candidates: dateMentionCandidates,
      eventDateStatus: "not_classified",
    },
  };
}

function sourceHost(sourceUrl) {
  try {
    const url = new URL(sourceUrl);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function compareCandidateContexts(candidates) {
  const comparisons = [];
  for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
    const left = candidates[leftIndex];
    const leftContext = left.contextNormalization;
    const leftSourceGroup = left.sourceIdentityGroup;
    if (!leftSourceGroup || !leftContext) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
      const right = candidates[rightIndex];
      const rightContext = right.contextNormalization;
      const rightSourceGroup = right.sourceIdentityGroup;
      if (!rightSourceGroup || rightSourceGroup === leftSourceGroup || !rightContext) continue;
      const leftValue = leftContext.numericValue;
      const rightValue = rightContext.numericValue;
      if (
        !leftContext.metric.key ||
        leftContext.metric.key !== rightContext.metric.key ||
        !leftContext.metric.phrase ||
        leftContext.metric.phrase !== rightContext.metric.phrase ||
        !leftContext.entity.key ||
        leftContext.entity.key !== rightContext.entity.key ||
        !leftContext.reportingPeriod.key ||
        leftContext.reportingPeriod.key !== rightContext.reportingPeriod.key ||
        leftValue.status !== "comparable_candidate_value_unverified" ||
        rightValue.status !== "comparable_candidate_value_unverified" ||
        !leftValue.unitKey ||
        leftValue.unitKey !== rightValue.unitKey ||
        !Number.isFinite(leftValue.normalizedValue) ||
        !Number.isFinite(rightValue.normalizedValue)
      ) continue;

      const candidateIds = [left.candidateId, right.candidateId].sort();
      const sameValue = leftValue.normalizedValue === rightValue.normalizedValue;
      const comparisonHash = createHash("sha256")
        .update(candidateIds.join("\n"), "utf8")
        .digest("hex");
      comparisons.push({
        comparisonId: "cmp_" + comparisonHash.slice(0, 20),
        candidateIds,
        result: sameValue
          ? "same_numeric_value_candidate_unverified"
          : "different_numeric_values_candidate_unverified",
      });
      if (comparisons.length >= MAX_CROSS_SOURCE_COMPARISONS) return comparisons;
    }
  }
  return comparisons;
}

/**
 * Extract deterministic, numeric financial-statement candidates. This is
 * lexical triage only: it does not determine whether the statement is true.
 */
export function extractCandidateFinancialClaims(text, source = {}) {
  const fullSourceUrl = typeof source.url === "string" ? source.url : "";
  const sourceUrl = fullSourceUrl.slice(0, MAX_CANDIDATE_SOURCE_URL_CHARS);
  const sourceUrlTruncated = fullSourceUrl.length > MAX_CANDIDATE_SOURCE_URL_CHARS;
  const sourceTitle = typeof source.title === "string"
    ? source.title.slice(0, MAX_CANDIDATE_SOURCE_TITLE_CHARS)
    : "";
  const sourceTitleTruncated = typeof source.title === "string" &&
    source.title.length > MAX_CANDIDATE_SOURCE_TITLE_CHARS;
  const sourceIndex = Number.isInteger(source.sourceIndex) && source.sourceIndex >= 0
    ? source.sourceIndex
    : null;
  const retrievedAt = typeof source.retrievedAt === "string" ? source.retrievedAt : null;
  const publicationDate = typeof source.publicationDate === "string" ? source.publicationDate : null;
  const canonicalSourceIdentity = getFinanceSourceIdentityForUrl(fullSourceUrl);
  const sourceIdentityGroup = canonicalSourceIdentity?.identityGroup
    ?? (source.requireCanonicalSourceIdentity === true ? null : sourceHost(fullSourceUrl));
  const seen = new Set();
  const candidates = [];

  for (const sentence of sentenceCandidates(text)) {
    const topics = topicTags(sentence);
    if (topics.length === 0) continue;
    const numbers = numericMentions(sentence);
    if (numbers.length === 0) continue;
    const periods = periodMentions(sentence);
    const normalized = sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    const candidateHash = createHash("sha256")
      .update(fullSourceUrl + "\n" + normalized, "utf8")
      .digest("hex");
    candidates.push({
      candidateId: "claim_" + candidateHash.slice(0, 20),
      text: sentence.slice(0, MAX_CLAIM_CHARS),
      topicTags: topics,
      numericMentions: numbers,
      periodMentions: periods,
      sourceIndex,
      sourceUrl,
      sourceUrlTruncated,
      sourceTitle,
      sourceTitleTruncated,
      sourceRetrievedAt: retrievedAt,
      sourcePublicationDate: publicationDate,
      sourceIdentityGroup,
      contextNormalization: normalizeCandidateContext(sentence, topics, periods, numbers),
      status: "candidate_unverified",
    });
    if (candidates.length >= MAX_CANDIDATES_PER_SOURCE) break;
  }
  return candidates;
}

/**
 * Build a bounded manual-review docket from unverified claim candidates.
 * This does not create an assignment, invoke a reviewer or make a decision.
 */
export function buildEvidenceReviewDocket(candidates) {
  const boundedCandidates = Array.isArray(candidates) ? candidates.slice(0, 6) : [];
  const items = boundedCandidates.map(candidate => {
    const context = candidate?.contextNormalization ?? {};
    const entity = context.entity ?? {};
    const metric = context.metric ?? {};
    const period = context.reportingPeriod ?? {};
    const numeric = context.numericValue ?? {};
    return {
      candidateId: candidate?.candidateId ?? null,
      sourceIndex: Number.isInteger(candidate?.sourceIndex) ? candidate.sourceIndex : null,
      checkStatusCodes: [
        0,
        entity.key ? 1 : 3,
        metric.phrase ? 1 : 3,
        period.key ? 1 : 3,
        numeric.status === "comparable_candidate_value_unverified" ? 2 : 3,
        4,
      ],
      disposition: null,
    };
  });

  return {
    version: "evidence_review_docket_v1",
    status: items.length ? "awaiting_manual_review" : "no_candidates",
    itemCount: items.length,
    intendedReviewerRole: "risk-auditor",
    assignmentStatus: "not_dispatched",
    automatedVerification: "not_performed",
    reviewerDispatch: "not_requested",
    dispositionAuthority: "human_review_only",
    checkDefinitions: [
      { checkId: "source_and_publication", instruction: "Confirm the canonical page and independently check publication date versus modification date." },
      { checkId: "entity_identity", instruction: "Confirm the exact legal entity, regulator or institution and verify any abbreviation or alias against the source." },
      { checkId: "metric_definition", instruction: "Confirm the exact metric definition and reporting basis, including gross/net or nominal/real qualifications." },
      { checkId: "reporting_period", instruction: "Confirm the fiscal/calendar convention, exact dates and point-in-time versus period-flow basis." },
      { checkId: "numeric_value_and_units", instruction: "Re-read the source and independently confirm the number, sign, currency, scale and unit." },
      { checkId: "source_independence", instruction: "Determine whether the source reports independently or repeats, syndicates or derives from another publication." },
    ],
    checkStatusLegend: [
      "pending_manual_confirmation",
      "candidate_extracted_unverified",
      "candidate_normalized_unverified",
      "unresolved",
      "not_assessed",
    ],
    dispositionOptions: ["supported_after_review", "rejected_after_review", "more_evidence_required"],
    items,
    interpretation: "Candidate extraction is not claim verification or source-independence assessment.",
  };
}

export function buildEvidenceReview(sources) {
  const boundedSources = Array.isArray(sources) ? sources.slice(0, 3) : [];
  const extractedBySource = boundedSources.map((source, sourceIndex) =>
    extractCandidateFinancialClaims(source?.text, { ...source, sourceIndex }));
  const candidateExtractionTruncated = extractedBySource.some(items =>
    items.length > MAX_REVIEW_CANDIDATES_PER_SOURCE);
  const extractedCandidates = extractedBySource.flatMap(items =>
    items.slice(0, MAX_REVIEW_CANDIDATES_PER_SOURCE));
  const candidateComparisons = compareCandidateContexts(extractedCandidates);
  // The complete URL/title/date metadata lives once in the source record. Keep
  // only a source index here so candidate output stays within the worker budget.
  const candidates = extractedCandidates.map(candidate => {
    const {
      sourceUrl,
      sourceTitle,
      sourceRetrievedAt,
      sourcePublicationDate,
      sourceUrlTruncated,
      sourceTitleTruncated,
      sourceIdentityGroup,
      ...compactCandidate
    } = candidate;
    return compactCandidate;
  });
  const reviewDocket = buildEvidenceReviewDocket(candidates);
  return {
    method: "deterministic_numeric_financial_sentence_candidates_v1",
    status: candidates.length > 0 ? "candidate_claims_extracted_unverified" : "no_candidate_numeric_financial_statements_detected",
    sourceCount: boundedSources.length,
    candidateCount: candidates.length,
    candidateExtractionTruncated,
    candidates,
    candidateComparisons,
    reviewDocket,
    crossSourceAgreement: candidateComparisons.length === 0
      ? "not_assessed"
      : (candidateComparisons.some(item => item.result === "different_numeric_values_candidate_unverified")
        ? "candidate_value_differences_require_human_review"
        : "candidate_values_match_unverified"),
    crossSourceConflicts: "not_assessed",
    humanReviewRequired: candidates.length > 0,
    limitations: [
      "Candidates are selected by financial-topic keywords and numeric mentions; extraction can omit relevant claims or include irrelevant sentences.",
      "Entity labels, metric topics and reporting periods are conservative text candidates, not independently verified identities or accounting interpretations.",
      "The saved review retains at most two candidates per source; candidate sourceIndex points to the complete source record for URL, title and date provenance.",
      "Numeric comparison is available only when one explicit entity, one exact metric phrase, one period and one comparable value align across different source identity groups; canonical allowlisted domain groups prevent a publisher's subdomains from being counted twice.",
      "Matching extracted values do not prove truth or source independence; differing values are not labelled contradictions and require human review.",
      "Source publication dates are page metadata only, not independently verified.",
      "Complete calendar dates in claim text are exposed as unverified date mentions; their event, reporting or publication meaning is not inferred.",
      "No claim is verified, and no AI summary, forecast or investment recommendation is produced.",
    ],
  };
}
