import { createHash } from "node:crypto";

const MAX_CANDIDATES_PER_SOURCE = 4;
const MAX_CLAIM_CHARS = 240;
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
  ["policy_rate", /\b(repo rate|reverse repo rate|policy rate|bank rate|cash rate|federal funds rate)\b/i],
  ["inflation", /\b(inflation|consumer price index|\bCPI\b|wholesale price index|\bWPI\b)\b/i],
  ["gdp", /\b(GDP|gross domestic product|economic growth)\b/i],
  ["revenue", /\b(revenue|turnover|net sales)\b/i],
  ["net_income", /\b(net income|net profit|profit after tax|\bPAT\b)\b/i],
  ["earnings", /\b(earnings|\bEPS\b|per share)\b/i],
  ["yield", /\b(yield|bond yield|treasury yield)\b/i],
  ["interest_rate", /\b(interest rate|lending rate|deposit rate|borrowing cost)\b/i],
  ["debt", /\b(debt|liabilities|fiscal deficit|public debt)\b/i],
  ["market_cap", /\b(market capitalization|market capitalisation|market cap)\b/i],
  ["share_price", /\b(share price|stock price|closing price|trading price)\b/i],
  ["volume", /\b(trading volume|average daily volume|turnover volume)\b/i],
  ["dividend", /\b(dividend|payout ratio)\b/i],
  ["assets", /\b(total assets|asset growth|assets under management|\bAUM\b)\b/i],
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
  const mentions = [];
  for (const match of sentence.matchAll(pattern)) {
    const raw = match[0].trim();
    if (!raw || !/\d/.test(raw)) continue;
    const numericValue = Number(raw.replace(/[^\d.\-]/g, ""));
    if (!Number.isFinite(numericValue)) continue;
    const unitMatch = raw.match(/(%|percent|bps|basis points|million|billion|trillion|crore|lakh)$/i);
    const currencyMatch = raw.match(/^(₹|INR|USD|EUR|GBP|\$|€|£)/i);
    const currency = currencyMatch?.[1]?.toUpperCase() ?? null;
    const unit = unitMatch?.[1]?.toLowerCase() ?? (currency ? null : null);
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
  const patterns = [
    /\bFY\s?\d{4}(?:[-/ ]\d{2,4})?\b/gi,
    /\bQ[1-4](?:\s+FY)?\s?\d{4}\b/gi,
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b/gi,
  ];
  for (const pattern of patterns) {
    for (const match of sentence.matchAll(pattern)) {
      const value = match[0].replace(/\s+/g, " ").trim();
      if (!found.includes(value)) found.push(value);
      if (found.length >= 3) return found;
    }
  }
  return found;
}

/**
 * Extract deterministic, numeric financial-statement candidates. This is
 * lexical triage only: it does not determine whether the statement is true.
 */
export function extractCandidateFinancialClaims(text, source = {}) {
  const sourceUrl = typeof source.url === "string" ? source.url.slice(0, 2048) : "";
  const sourceTitle = typeof source.title === "string" ? source.title.slice(0, 240) : "";
  const retrievedAt = typeof source.retrievedAt === "string" ? source.retrievedAt : null;
  const publicationDate = typeof source.publicationDate === "string" ? source.publicationDate : null;
  const seen = new Set();
  const candidates = [];

  for (const sentence of sentenceCandidates(text)) {
    const topics = topicTags(sentence);
    if (topics.length === 0) continue;
    const numbers = numericMentions(sentence);
    if (numbers.length === 0) continue;
    const normalized = sentence.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    const candidateHash = createHash("sha256")
      .update(sourceUrl + "\n" + normalized, "utf8")
      .digest("hex");
    candidates.push({
      candidateId: "claim_" + candidateHash.slice(0, 20),
      text: sentence.slice(0, MAX_CLAIM_CHARS),
      topicTags: topics,
      numericMentions: numbers,
      periodMentions: periodMentions(sentence),
      sourceUrl,
      sourceTitle,
      sourceRetrievedAt: retrievedAt,
      sourcePublicationDate: publicationDate,
      status: "candidate_unverified",
    });
    if (candidates.length >= MAX_CANDIDATES_PER_SOURCE) break;
  }
  return candidates;
}

export function buildEvidenceReview(sources) {
  const boundedSources = Array.isArray(sources) ? sources.slice(0, 3) : [];
  const candidates = boundedSources.flatMap(source =>
    extractCandidateFinancialClaims(source?.text, source));
  return {
    method: "deterministic_numeric_financial_sentence_candidates_v1",
    status: candidates.length > 0 ? "candidate_claims_extracted_unverified" : "no_candidate_numeric_financial_statements_detected",
    sourceCount: boundedSources.length,
    candidateCount: candidates.length,
    candidates,
    crossSourceAgreement: "not_assessed",
    crossSourceConflicts: "not_assessed",
    humanReviewRequired: candidates.length > 0,
    limitations: [
      "Candidates are selected by financial-topic keywords and numeric mentions; extraction can omit relevant claims or include irrelevant sentences.",
      "A candidate is a text fragment, not a verified fact. Its numeric mentions are not interpreted or independently recalculated.",
      "Source publication dates are page metadata only and have not been independently verified.",
      "No semantic source comparison, agreement check, contradiction detection, AI summary, forecast or investment recommendation is performed.",
    ],
  };
}
