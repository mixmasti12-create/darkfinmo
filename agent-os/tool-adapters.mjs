import { createHash } from "node:crypto";
import { createFreeWebSearchService } from "../web-search.mjs";
import { buildEvidenceReview, extractPublicationDateMetadata } from "./evidence-review.mjs";
import { resolveRiskPassedDataScoutCandidate } from "./quant-source-binding.mjs";
import { reviewDataScoutStandardBenchmarkArtifact } from "./task-benchmark-suite.mjs";
import { getFinanceSourceIdentityForUrl, matchFinanceSourceLabelToHostname } from "./finance-source-identity.mjs";
import {
  buildFirstPartyExperienceCoverageIndex,
  hashFirstPartyExperienceObservation,
  normalizeFirstPartyExperienceObservation,
  validateFirstPartyExperienceCoverageIndex,
} from "./ux-first-party-observation.mjs";

const OFFICIAL_FINANCE_HOSTS = Object.freeze([
  "rbi.org.in",
  "sebi.gov.in",
  "nseindia.com",
  "bseindia.com",
  "sec.gov",
  "federalreserve.gov",
  "ecb.europa.eu",
  "bankofengland.co.uk",
  "bis.org",
  "imf.org",
  "worldbank.org",
  "treasury.gov",
  "fca.org.uk",
  "esma.europa.eu",
  "iosco.org",
]);
const FINANCE_TERMS = /\b(financ\w*|market|stock|equity|share|bank|monetary|policy|interest|rate|bond|yield|inflation|currency|exchange|crypto|bitcoin|ethereum|derivative|option|future|futures|nse|bse|sec|sebi|rbi|central bank|etf|commodit\w*|loan|credit|debt|earnings|revenue|profit|cash flow|capital|treasury)\b/i;
const MAX_SOURCE_BYTES = 1_000_000;
const MAX_SOURCE_TEXT = 16_000;
const FINANCIAL_NEWS_PUBLISHER_HOSTS = Object.freeze([
  "reuters.com", "apnews.com", "bloomberg.com", "cnbc.com", "bbc.com", "bbc.co.uk",
  "ft.com", "wsj.com", "nytimes.com", "theguardian.com", "aljazeera.com",
  "economictimes.indiatimes.com", "moneycontrol.com", "livemint.com", "thehindu.com", "indianexpress.com",
]);

const UX_REVIEW_GUIDANCE = Object.freeze({
  task_clarity: "Check that the primary action, next step, required inputs and completion state are explicit.",
  accessibility: "Reproduce with keyboard and assistive technology; check accessible names, focus order, focus visibility and text contrast.",
  mobile_layout: "Reproduce at the reported viewport; check clipping, horizontal scrolling, touch-target spacing and blocked primary actions.",
  error_recovery: "Trigger the reported error; check that the message explains recovery, retry is safe and user input is preserved.",
  privacy: "Verify the data collected, purpose, consent, retention and minimisation against the actual implementation.",
  evidence_disclosure: "Check that source identity, publication/event/retrieval dates, freshness and uncertainty are visible where relevant.",
  performance: "Measure performance through approved instrumentation; do not infer LCP, INP or latency from an observation alone.",
  navigation: "Check route hierarchy, active state, back/forward behaviour and whether link labels identify their destination.",
  other: "Request a reproducible case and route the observation to the product owner before treating it as a confirmed defect.",
});

function fail(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}
function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function enforceQuantitativeHandoffInput(input, context, toolId) {
  if (context.taskType !== "quantitative_review") return;
  const expected = context.taskInput?.calculation;
  if (!expected || expected.toolId !== toolId || !expected.toolInput
    || stableJson(input) !== stableJson(expected.toolInput)) {
    throw fail("quantitative_input_mismatch", "Quant Strategist must execute the exact deterministic calculation input approved for this task.", 403);
  }
}
function record(input, field, max = 1000) {
  if (typeof input !== "string") throw fail("invalid_" + field, field + " must be text.");
  const value = input.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!value || value.length > max) throw fail("invalid_" + field, field + " must contain 1 to " + max + " characters.");
  return value;
}
function finite(input, field, options = {}) {
  const value = Number(input);
  if (!Number.isFinite(value)) throw fail("invalid_" + field, field + " must be a finite number.");
  if (options.min !== undefined && value < options.min) throw fail("invalid_" + field, field + " must be at least " + options.min + ".");
  if (options.max !== undefined && value > options.max) throw fail("invalid_" + field, field + " must be at most " + options.max + ".");
  return value;
}
function objectPayload(value, field, maxBytes = 12_000) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail("invalid_" + field, field + " must be a JSON object.");
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { throw fail("invalid_" + field, field + " must be serialisable JSON."); }
  if (Buffer.byteLength(encoded, "utf8") > maxBytes) throw fail(field + "_too_large", field + " exceeds the tool output size limit.", 413);
  return value;
}
function rounded(value, digits = 8) {
  if (!Number.isFinite(value)) throw fail("calculation_overflow", "The calculation produced a non-finite result.", 422);
  return Number(value.toFixed(digits));
}
function validMissionContext(context) {
  if (!context?.missionId || !context?.agentId) throw fail("missing_tool_context", "A mission-bound agent identity is required.");
}
function financeScope(context, query) {
  const scope = String(context.missionObjective ?? "") + " " + String(query ?? "");
  if (!FINANCE_TERMS.test(scope)) throw fail("finance_scope_required", "This operating system only searches finance-related missions.");
}
function isAllowedOfficialUrl(raw) {
  try { allowedOfficialUrl(raw); return true; }
  catch { return false; }
}
function allowedFinanceNewsUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) throw fail("invalid_source_url", "The source URL is invalid.");
  let url;
  try { url = new URL(raw); } catch { throw fail("invalid_source_url", "The source URL is invalid."); }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const matches = (domains) => domains.some((domain) => hostname === domain || hostname.endsWith("." + domain));
  const category = matches(OFFICIAL_FINANCE_HOSTS) ? "official"
    : matches(FINANCIAL_NEWS_PUBLISHER_HOSTS) ? "publisher" : null;
  if (url.protocol !== "https:" || !category || url.username || url.password || (url.port && url.port !== "443")) {
    throw fail("source_domain_not_allowlisted", "News captures must use HTTPS on an approved financial publisher or official finance-source domain.");
  }
  url.hash = "";
  return { url: url.toString(), category };
}
function allowedOfficialUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) throw fail("invalid_source_url", "Provide a valid official-source URL.");
  let url;
  try { url = new URL(raw); } catch { throw fail("invalid_source_url", "The source URL is invalid."); }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const allowlisted = OFFICIAL_FINANCE_HOSTS.some(domain => hostname === domain || hostname.endsWith("." + domain));
  if (url.protocol !== "https:" || url.username || url.password || !allowlisted || (url.port && url.port !== "443")) {
    throw fail("source_domain_not_allowlisted", "Only HTTPS pages on the configured official finance-source domains can be fetched.");
  }
  return url;
}

export function validateOfficialFinanceSourceUrl(raw) {
  return allowedOfficialUrl(raw).toString();
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const point = Number.parseInt(hex, 16);
      try { return point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " "; } catch { return " "; }
    })
    .replace(/&#(\d+);/g, (_, digits) => {
      const point = Number.parseInt(digits, 10);
      try { return point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " "; } catch { return " "; }
    });
}
function readHtmlAttribute(tag, name) {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? "") : "";
}
function extractPublisherDeclaredAttribution(html) {
  const authors = [];
  let publisherName = null;
  const authorKeys = new Set(["author", "article:author", "dc.creator", "citation_author"]);
  const publisherKeys = new Set(["publisher", "dc.publisher", "og:site_name"]);
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (readHtmlAttribute(tag, "property") || readHtmlAttribute(tag, "name") || readHtmlAttribute(tag, "itemprop")).toLowerCase();
    const raw = readHtmlAttribute(tag, "content");
    const value = decodeEntities(raw.replace(/<[^>]*>/g, " "))
      .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!value) continue;
    if (authorKeys.has(key) && authors.length < 5
      && !authors.some(author => author.toLowerCase() === value.toLowerCase())) authors.push(value);
    if (!publisherName && publisherKeys.has(key)) publisherName = value || null;
  }
  return {
    publisherDeclaredAuthors: authors,
    publisherDeclaredName: publisherName,
    publisherAttributionStatus: authors.length || publisherName ? "self_declared_unverified" : "not_reported",
  };
}

function htmlToText(input) {
  const titleMatch = input.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 240) : "";
  const content = input
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, " ")
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--([\s\S]*?)-->/g, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  return {
    title,
    text: decodeEntities(content).replace(/\s+/g, " ").trim().slice(0, MAX_SOURCE_TEXT),
    ...extractPublicationDateMetadata(input),
    ...extractPublisherDeclaredAttribution(input),
  };
}
async function readBodyLimited(response) {
  const contentLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_SOURCE_BYTES) {
    throw fail("source_too_large", "Official source response exceeded the 1 MB retrieval limit.", 413);
  }
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SOURCE_BYTES) {
        await reader.cancel().catch(() => {});
        throw fail("source_too_large", "Official source response exceeded the 1 MB retrieval limit.", 413);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_SOURCE_BYTES) throw fail("source_too_large", "Official source response exceeded the 1 MB retrieval limit.", 413);
  return text;
}
async function fetchOfficialSource(fetchImpl, initialUrl) {
  let url = allowedOfficialUrl(initialUrl);
  for (let redirect = 0; redirect <= 2; redirect += 1) {
    const response = await fetchImpl(url.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        accept: "text/html,text/plain,application/json,application/xml;q=0.9",
        "user-agent": "DarkFinMoOfficialSourceReader/1.0",
      },
      signal: AbortSignal.timeout(8000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirect === 2) throw fail("source_redirect_limit", "Official source exceeded the two-redirect limit.", 502);
      const location = response.headers?.get?.("location");
      if (!location) throw fail("source_redirect_invalid", "Official source returned a redirect without a location.", 502);
      const next = allowedOfficialUrl(new URL(location, url).toString());
      if (next.hostname !== url.hostname) throw fail("source_cross_host_redirect", "Official-source redirects must remain on the same host.", 403);
      url = next;
      continue;
    }
    if (!response.ok) throw fail("source_http_error", "Official source returned HTTP " + response.status + ".", 502);
    const contentType = (response.headers?.get?.("content-type") || "").toLowerCase();
    if (!/(text\/html|text\/plain|application\/json|application\/xml|text\/xml)/.test(contentType)) {
      throw fail("unsupported_source_format", "Only readable HTML, plain text, JSON and XML official pages are supported.");
    }
    const body = await readBodyLimited(response);
    const extracted = contentType.includes("html") ? htmlToText(body) : {
      title: "", text: body.replace(/\s+/g, " ").trim().slice(0, MAX_SOURCE_TEXT),
      publicationDate: null, publicationDateStatus: "not_extracted", publicationDateSource: null,
      publisherDeclaredAuthors: [], publisherDeclaredName: null, publisherAttributionStatus: "not_reported",
    };
    if (extracted.text.length < 80) throw fail("source_text_too_short", "The official source did not yield enough readable text to review.", 422);
    return {
      url: url.toString(),
      contentType,
      title: extracted.title || url.hostname + " official source",
      text: extracted.text,
      publicationDate: extracted.publicationDate ?? null,
      publicationDateStatus: extracted.publicationDateStatus ?? "not_extracted",
      publicationDateSource: extracted.publicationDateSource ?? null,
      publisherDeclaredAuthors: extracted.publisherDeclaredAuthors ?? [],
      publisherDeclaredName: extracted.publisherDeclaredName ?? null,
      publisherAttributionStatus: extracted.publisherAttributionStatus ?? "not_reported",
      retrievedAt: new Date().toISOString(),
    };
  }
  throw fail("source_fetch_failed", "Official source could not be fetched.");
}
export async function retrieveOfficialFinanceSource(input, options = {}) {
  objectPayload(input, "source_input", 12_000);
  const objective = record(input.objective, "research_objective", 500);
  const query = record(input.query ?? objective, "research_query", 220);
  financeScope({ missionObjective: objective }, query);
  const sourceUrl = record(input.sourceUrl, "source_url", 2048);
  const source = await fetchOfficialSource(options.fetchImpl ?? globalThis.fetch, sourceUrl);
  const sourceSha256 = createHash("sha256").update(source.text, "utf8").digest("hex");
  return {
    query,
    ...source,
    sourceSha256,
  };
}

function storeEvidence(core, context, input) {
  const created = core.recordEvidence({
    agentId: context.agentId,
    missionId: context.missionId,
    domain: "financial_research",
    claim: input.claim,
    sourceLocation: input.sourceLocation,
    retrievedAtUtc: input.retrievedAtUtc,
    ttlSeconds: input.ttlSeconds,
    content: input.content,
  });
  return created;
}

export function calculateDeterministicFinance(input) {
  const operation = record(input.operation, "operation", 40);
  if (operation === "percent_change") {
    const from = finite(input.fromValue, "from_value");
    const to = finite(input.toValue, "to_value");
    if (from === 0) throw fail("division_by_zero", "Percent change cannot use a zero starting value.");
    return {
      operation, formula: "((toValue - fromValue) / abs(fromValue)) * 100",
      fromValue: from, toValue: to, percentChange: rounded(((to - from) / Math.abs(from)) * 100),
    };
  }
  if (operation === "compound_growth") {
    const principal = finite(input.principal, "principal", { min: 0 });
    const annualRatePercent = finite(input.annualRatePercent, "annual_rate_percent", { min: -99.9, max: 1000 });
    const years = finite(input.years, "years", { min: 0, max: 100 });
    const periods = finite(input.compoundingPerYear ?? 1, "compounding_per_year", { min: 1, max: 365 });
    if (!Number.isInteger(periods)) throw fail("invalid_compounding_period", "Compounding periods must be a whole number.");
    const factor = 1 + annualRatePercent / 100 / periods;
    if (factor < 0) throw fail("invalid_growth_factor", "The selected rate and compounding frequency produce a negative growth factor.");
    return {
      operation, formula: "principal * (1 + annualRate / compoundingPerYear) ^ (compoundingPerYear * years)",
      principal, annualRatePercent, years, compoundingPerYear: periods,
      futureValue: rounded(principal * Math.pow(factor, periods * years)),
    };
  }
  if (operation === "loan_payment") {
    const principal = finite(input.principal, "principal", { min: 0 });
    const annualRatePercent = finite(input.annualRatePercent, "annual_rate_percent", { min: 0, max: 1000 });
    const months = finite(input.months, "months", { min: 1, max: 1200 });
    if (!Number.isInteger(months)) throw fail("invalid_loan_term", "Loan months must be a whole number.");
    const monthlyRate = annualRatePercent / 1200;
    const payment = monthlyRate === 0
      ? principal / months
      : principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
    return {
      operation, formula: "P * r / (1 - (1 + r)^(-n))",
      principal, annualRatePercent, months, monthlyPayment: rounded(payment),
      totalPayments: rounded(payment * months), totalInterest: rounded(payment * months - principal),
    };
  }
  if (operation === "risk_reward") {
    const direction = record(input.direction, "direction", 10);
    if (!["long", "short"].includes(direction)) throw fail("invalid_direction", "Direction must be long or short.");
    const entry = finite(input.entry, "entry", { min: Number.MIN_VALUE });
    const stop = finite(input.stopLoss, "stop_loss", { min: Number.MIN_VALUE });
    const target = finite(input.target, "target", { min: Number.MIN_VALUE });
    const risk = direction === "long" ? entry - stop : stop - entry;
    const reward = direction === "long" ? target - entry : entry - target;
    if (risk <= 0 || reward <= 0) throw fail("invalid_risk_reward_levels", "Entry, stop-loss and target do not form a valid risk/reward setup for the selected direction.");
    return {
      operation, direction, entry, stopLoss: stop, target,
      formula: direction === "long" ? "risk = entry - stopLoss; reward = target - entry; ratio = reward / risk" : "risk = stopLoss - entry; reward = entry - target; ratio = reward / risk",
      riskPerUnit: rounded(risk), rewardPerUnit: rounded(reward),
      rewardToRiskRatio: rounded(reward / risk),
      note: "Arithmetic only. This is not a trade recommendation, probability estimate or price forecast.",
    };
  }
  throw fail("unsupported_calculation", "Supported deterministic calculations: percent_change, compound_growth, loan_payment and risk_reward.");
}

function createScenario(input) {
  const baseValue = finite(input.baseValue, "base_value", { min: 0 });
  const assumptions = {
    bullChangePercent: finite(input.bullChangePercent, "bull_change_percent", { min: -100, max: 1000 }),
    baseChangePercent: finite(input.baseChangePercent, "base_change_percent", { min: -100, max: 1000 }),
    stressChangePercent: finite(input.stressChangePercent, "stress_change_percent", { min: -100, max: 1000 }),
  };
  const scenario = (label, changePercent) => ({
    label, changePercent, value: rounded(baseValue * (1 + changePercent / 100)),
  });
  return {
    baseValue,
    assumptions,
    scenarios: [
      scenario("Bull", assumptions.bullChangePercent),
      scenario("Base", assumptions.baseChangePercent),
      scenario("Stress", assumptions.stressChangePercent),
    ],
    note: "Hypothetical sensitivity cases using only the supplied assumptions. These are not predictions, probabilities or investment recommendations.",
  };
}

function near(actual, expected, tolerance = 1e-7) {
  return typeof actual === "number" && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
}
function independentCalculationCheck(calculation) {
  const input = calculation.inputs ?? {};
  const result = calculation.result ?? {};
  const checks = {};
  try {
    if (calculation.operation === "percent_change") {
      const from = Number(input.fromValue), to = Number(input.toValue);
      const expected = Math.round((((to - from) / Math.abs(from)) * 100) * 1e8) / 1e8;
      checks.resultMatchesFormula = Number.isFinite(expected) && near(result.percentChange, expected);
    } else if (calculation.operation === "compound_growth") {
      const principal = Number(input.principal), rate = Number(input.annualRatePercent), years = Number(input.years);
      const periods = Number(input.compoundingPerYear ?? 1);
      const expected = Math.round((principal * Math.pow(1 + rate / 100 / periods, periods * years)) * 1e8) / 1e8;
      checks.futureValueMatchesFormula = Number.isFinite(expected) && near(result.futureValue, expected);
    } else if (calculation.operation === "loan_payment") {
      const principal = Number(input.principal), rate = Number(input.annualRatePercent) / 1200, months = Number(input.months);
      const payment = rate === 0 ? principal / months : principal * rate / (1 - Math.pow(1 + rate, -months));
      const expectedPayment = Math.round(payment * 1e8) / 1e8;
      const expectedTotal = Math.round(payment * months * 1e8) / 1e8;
      const expectedInterest = Math.round((payment * months - principal) * 1e8) / 1e8;
      checks.monthlyPaymentMatchesFormula = near(result.monthlyPayment, expectedPayment);
      checks.totalPaymentsMatchFormula = near(result.totalPayments, expectedTotal);
      checks.totalInterestMatchesFormula = near(result.totalInterest, expectedInterest);
    } else if (calculation.operation === "risk_reward") {
      const entry = Number(input.entry), stop = Number(input.stopLoss), target = Number(input.target);
      const direction = input.direction;
      const risk = direction === "long" ? entry - stop : stop - entry;
      const reward = direction === "long" ? target - entry : entry - target;
      checks.riskMatchesFormula = near(result.riskPerUnit, Math.round(risk * 1e8) / 1e8);
      checks.rewardMatchesFormula = near(result.rewardPerUnit, Math.round(reward * 1e8) / 1e8);
      checks.ratioMatchesFormula = risk > 0 && near(result.rewardToRiskRatio, Math.round((reward / risk) * 1e8) / 1e8);
    } else if (calculation.operation === "scenario_sensitivity") {
      const base = Number(input.baseValue);
      const expected = [
        { label: "Bull", value: Math.round(base * (1 + Number(input.bullChangePercent) / 100) * 1e8) / 1e8 },
        { label: "Base", value: Math.round(base * (1 + Number(input.baseChangePercent) / 100) * 1e8) / 1e8 },
        { label: "Stress", value: Math.round(base * (1 + Number(input.stressChangePercent) / 100) * 1e8) / 1e8 },
      ];
      checks.scenarioValuesMatchInputs = Array.isArray(result.scenarios) && expected.every((item, index) =>
        result.scenarios[index]?.label === item.label && near(result.scenarios[index]?.value, item.value));
    } else {
      checks.operationSupportedForIndependentReview = false;
    }
  } catch {
    checks.recalculationCompleted = false;
  }
  return { passed: Object.keys(checks).length > 0 && Object.values(checks).every(Boolean), checks };
}
function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function verifyStoredHash(value, expected) {
  return typeof expected === "string" && /^sha256:[a-f0-9]{64}$/.test(expected) &&
    "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex") === expected;
}

function assessDataScoutSourceEvidence(factIds, evidenceFacts) {
  const ids = Array.isArray(factIds) ? factIds : [];
  const distinctIds = [...new Set(ids)];
  const factsById = new Map((Array.isArray(evidenceFacts) ? evidenceFacts : []).map(fact => [fact.factId, fact]));
  let searchLeadCount = 0;
  let officialPageCaptureCount = 0;
  let distinctOfficialHosts = new Set();
  let staleSourceCount = 0;
  let unclassifiedOrMalformedCount = 0;
  let sourceMetadataBoundCount = 0;
  let sourceIdentityMapMissingCount = 0;
  const distinctOfficialSourceIdentities = new Set();
  let contentHashesMatch = true;
  let allSourcesRecordedByDataScout = true;
  let allSourcesOfficialAllowlist = true;
  let allSourcesFresh = true;
  const sourceChecks = [];

  for (const factId of distinctIds) {
    const fact = factsById.get(factId);
    if (!fact) {
      unclassifiedOrMalformedCount++;
      contentHashesMatch = false;
      allSourcesRecordedByDataScout = false;
      allSourcesOfficialAllowlist = false;
      allSourcesFresh = false;
      sourceChecks.push({ factId, status: "missing_fact", passed: false });
      continue;
    }

    const rawContent = typeof fact.content === "string" ? fact.content : "";
    const expectedContentHash = "sha256:" + createHash("sha256").update(rawContent, "utf8").digest("hex");
    const contentHashMatches = Boolean(rawContent) && fact.contentSha256 === expectedContentHash;
    contentHashesMatch = contentHashesMatch && contentHashMatches;

    let payload = null;
    try {
      const parsed = JSON.parse(rawContent);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed;
    } catch {
      // Legacy, free-form evidence is deliberately not treated as a structured source capture.
    }

    const recordedByDataScout = fact.recordedByAgentId === "data-scout";
    const correctDomain = fact.domain === "financial_research";
    allSourcesRecordedByDataScout = allSourcesRecordedByDataScout && recordedByDataScout && correctDomain;

    let canonicalFactUrl = null;
    let urlAllowed = false;
    try {
      canonicalFactUrl = validateOfficialFinanceSourceUrl(fact.sourceLocation);
      urlAllowed = true;
      distinctOfficialHosts.add(new URL(canonicalFactUrl).hostname.toLowerCase());
    } catch {
      urlAllowed = false;
    }
    allSourcesOfficialAllowlist = allSourcesOfficialAllowlist && urlAllowed;
    const sourceIdentity = canonicalFactUrl
      ? getFinanceSourceIdentityForUrl(canonicalFactUrl, "official")
      : null;
    const sourceIdentityMapped = Boolean(sourceIdentity);
    if (sourceIdentity) distinctOfficialSourceIdentities.add(sourceIdentity.identityGroup);
    else sourceIdentityMapMissingCount++;

    const freshnessStatus = fact.freshness?.status ?? "unknown";
    const fresh = freshnessStatus === "fresh";
    if (!fresh) staleSourceCount++;
    allSourcesFresh = allSourcesFresh && fresh;

    let sourceKind = "unclassified";
    let sourceUrlMatches = false;
    let retrievalTimestampMatches = false;
    let structuredCaptureValid = false;
    const metadataUrl = typeof payload?.sourceUrl === "string" ? payload.sourceUrl : null;
    const metadataRetrievedAt = typeof payload?.retrievedAtUtc === "string" ? payload.retrievedAtUtc : null;
    if (canonicalFactUrl && metadataUrl && metadataRetrievedAt) {
      try {
        sourceUrlMatches = validateOfficialFinanceSourceUrl(metadataUrl) === canonicalFactUrl;
      } catch {
        sourceUrlMatches = false;
      }
      retrievalTimestampMatches = metadataRetrievedAt === fact.retrievedAtUtc
        && Number.isFinite(Date.parse(metadataRetrievedAt));
    }
    const sourceMetadataBound = sourceUrlMatches && retrievalTimestampMatches;
    if (sourceMetadataBound) sourceMetadataBoundCount++;

    if (payload?.evidenceStatus === "unverified_search_lead") {
      sourceKind = "search_lead";
      const validLead = typeof payload.title === "string" && payload.title.trim().length > 0
        && typeof payload.snippet === "string"
        && typeof payload.provider === "string" && payload.provider.trim().length > 0
        && typeof payload.searchNode === "string" && payload.searchNode.trim().length > 0;
      structuredCaptureValid = validLead && sourceMetadataBound && sourceIdentityMapped;
      if (structuredCaptureValid) searchLeadCount++;
    } else if (payload?.evidenceStatus === "official_domain_source_retrieved_but_claims_not_independently_verified") {
      sourceKind = "official_page_capture";
      const validPage = typeof payload.title === "string" && payload.title.trim().length > 0
        && typeof payload.contentType === "string" && payload.contentType.trim().length > 0
        && payload.extraction === "bounded_plain_text"
        && typeof payload.excerpt === "string" && payload.excerpt.trim().length >= 80;
      structuredCaptureValid = validPage && sourceMetadataBound && sourceIdentityMapped;
      if (structuredCaptureValid) officialPageCaptureCount++;
    }

    if (!structuredCaptureValid) unclassifiedOrMalformedCount++;
    sourceChecks.push({
      factId,
      status: structuredCaptureValid ? sourceKind : "unclassified_or_malformed",
      contentHashMatches,
      recordedByDataScout: recordedByDataScout && correctDomain,
      officialUrlAllowed: urlAllowed,
      sourceUrlMatches,
      retrievalTimestampMatches,
      fresh,
      sourceIdentityMapped,
      canonicalSourceIdentity: sourceIdentity?.canonicalName ?? null,
      sourceIdentityGroup: sourceIdentity?.identityGroup ?? null,
      passed: contentHashMatches && recordedByDataScout && correctDomain && urlAllowed
        && sourceMetadataBound && sourceIdentityMapped && fresh && structuredCaptureValid,
    });
  }

  const sourceFactCount = distinctIds.length;
  const noDuplicateReferences = ids.length === distinctIds.length;
  const passed = sourceFactCount > 0 && noDuplicateReferences
    && contentHashesMatch && allSourcesRecordedByDataScout
    && allSourcesOfficialAllowlist && allSourcesFresh
    && unclassifiedOrMalformedCount === 0
    && sourceChecks.length === sourceFactCount
    && sourceChecks.every(item => item.passed);

  let sourceCaptureStatus = "unclassified_or_malformed_source_records";
  if (sourceFactCount === 0) sourceCaptureStatus = "no_source_evidence";
  else if (unclassifiedOrMalformedCount === 0 && officialPageCaptureCount > 0 && searchLeadCount > 0) {
    sourceCaptureStatus = "search_and_official_page_captures";
  } else if (unclassifiedOrMalformedCount === 0 && officialPageCaptureCount > 0) {
    sourceCaptureStatus = "official_pages_captured";
  } else if (unclassifiedOrMalformedCount === 0 && searchLeadCount > 0) {
    sourceCaptureStatus = "search_leads_only";
  }

  return {
    passed,
    sourceCaptureStatus,
    sourceFactCount,
    searchLeadCount,
    officialPageCaptureCount,
    distinctOfficialHostCount: distinctOfficialHosts.size,
    distinctOfficialSourceIdentityCount: distinctOfficialSourceIdentities.size,
    sourceIdentityMapMissingCount,
    staleSourceCount,
    unclassifiedOrMalformedCount,
    sourceMetadataBoundCount,
    contentHashesMatch,
    allSourcesRecordedByDataScout,
    allSourcesOfficialAllowlist,
    allSourcesFresh,
    claimCorroborationStatus: "not_assessed",
    limitations: [
      "Source capture integrity and metadata linkage do not establish the truth of the source's claims.",
      "Search results remain unverified leads; an official-domain page capture is not independent publisher or issuer corroboration.",
      "Distinct host count is descriptive only and is not a measure of source independence.",
      "Canonical allowlisted source-domain grouping prevents subdomains of one mapped organization from being compared as separate sources; it does not establish independent editorial control.",
    ],
    sourceChecks,
  };
}

function validCapturedDate(value) {
  if (typeof value !== "string") return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return value;
}

function buildDataScoutFinancialClaimReview(sourceEvidenceAssessment, evidenceFacts) {
  const factsById = new Map((Array.isArray(evidenceFacts) ? evidenceFacts : []).map(fact => [fact.factId, fact]));
  const eligibleFactIds = (Array.isArray(sourceEvidenceAssessment?.sourceChecks) ? sourceEvidenceAssessment.sourceChecks : [])
    .filter(item => item.status === "official_page_capture" && item.passed === true)
    .map(item => item.factId);
  const sourceFactIds = eligibleFactIds.slice(0, 3);
  const sourceRecords = sourceFactIds.map(factId => {
    const fact = factsById.get(factId);
    const payload = JSON.parse(fact.content);
    return { factId, fact, payload };
  });
  const sources = sourceRecords.map(({ payload }) => ({
    url: payload.sourceUrl,
    title: payload.title,
    text: payload.excerpt,
    retrievedAt: payload.retrievedAtUtc,
    publicationDate: payload.publicationDate ?? null,
    requireCanonicalSourceIdentity: true,
  }));
  const sourceAttributionProvenance = sourceRecords.map(({ factId, payload }, sourceIndex) => {
    const publisherDeclaredAuthors = Array.isArray(payload.publisherDeclaredAuthors)
      ? [...new Set(payload.publisherDeclaredAuthors
        .filter(value => typeof value === "string")
        .map(value => value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180))
        .filter(Boolean))].slice(0, 5)
      : [];
    const publisherDeclaredName = typeof payload.publisherDeclaredName === "string"
      ? payload.publisherDeclaredName.replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ").trim().slice(0, 180) || null
      : null;
    return {
      sourceIndex,
      sourceFactId: factId,
      publisherDeclaredAuthors,
      publisherDeclaredName,
      publisherAttributionStatus: publisherDeclaredAuthors.length || publisherDeclaredName
        ? "self_declared_unverified" : "not_reported",
      publisherAuthenticityStatus: "not_authenticated",
    };
  });
  const sourceDateProvenance = sourceRecords.map(({ factId, fact, payload }, sourceIndex) => {
    const suppliedDate = validCapturedDate(payload.publicationDate);
    const publicationDateSource = typeof payload.publicationDateSource === "string"
      && payload.publicationDateSource.length <= 100
      && /^(?:meta(?::[a-z0-9:_-]+)?|time:datetime)$/i.test(payload.publicationDateSource)
      ? payload.publicationDateSource : null;
    const publicationDate = payload.publicationDateStatus === "metadata_extracted_not_independently_verified"
      && suppliedDate && publicationDateSource ? suppliedDate : null;
    return {
      sourceIndex,
      sourceFactId: factId,
      publicationDate,
      publicationDateStatus: publicationDate
        ? "metadata_extracted_not_independently_verified"
        : "not_extracted_or_invalid",
      publicationDateSource: publicationDate ? publicationDateSource : null,
      retrievedAtUtc: fact.retrievedAtUtc,
      eventDateStatus: "not_classified",
    };
  });
  const review = buildEvidenceReview(sources);
  return {
    ...review,
    reviewStatus: sourceFactIds.length > 0 ? review.status : "no_official_page_capture",
    sourceFactIds,
    sourceDateProvenance,
    sourceAttributionProvenance,
    eventDateInferencePolicy: "Date mentions in claim text are unclassified candidates; Risk Auditor does not infer event, reporting or publication semantics.",
    sourceSelectionTruncated: eligibleFactIds.length > sourceFactIds.length,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    crossSourceConflicts: "not_assessed",
    limitations: [
      ...review.limitations,
      "The sourceFactIds array maps each candidate's sourceIndex to the exact official-page evidence fact used by this Risk review.",
      "Source publication metadata and source retrieval timestamps are projected separately; body-date mentions remain unclassified and are not promoted to event dates.",
      "This deterministic lexical review does not verify the statement, issuer identity, source independence or accounting interpretation.",
    ],
  };
}
function compactDataScoutSourceEvidenceAssessment(assessment) {
  if (!assessment || typeof assessment !== "object") return null;
  return {
    passed: assessment.passed === true,
    sourceCaptureStatus: assessment.sourceCaptureStatus,
    sourceFactCount: assessment.sourceFactCount,
    searchLeadCount: assessment.searchLeadCount,
    officialPageCaptureCount: assessment.officialPageCaptureCount,
    distinctOfficialHostCount: assessment.distinctOfficialHostCount,
    distinctOfficialSourceIdentityCount: assessment.distinctOfficialSourceIdentityCount,
    sourceIdentityMapMissingCount: assessment.sourceIdentityMapMissingCount,
    staleSourceCount: assessment.staleSourceCount,
    unclassifiedOrMalformedCount: assessment.unclassifiedOrMalformedCount,
    sourceMetadataBoundCount: assessment.sourceMetadataBoundCount,
    contentHashesMatch: assessment.contentHashesMatch === true,
    allSourcesRecordedByDataScout: assessment.allSourcesRecordedByDataScout === true,
    allSourcesOfficialAllowlist: assessment.allSourcesOfficialAllowlist === true,
    allSourcesFresh: assessment.allSourcesFresh === true,
    claimCorroborationStatus: "not_assessed",
    sourceChecks: (Array.isArray(assessment.sourceChecks) ? assessment.sourceChecks : []).slice(0, 3).map(item => ({
      factId: item.factId,
      status: item.status,
      contentHashMatches: item.contentHashMatches === true,
      recordedByDataScout: item.recordedByDataScout === true,
      officialUrlAllowed: item.officialUrlAllowed === true,
      sourceUrlMatches: item.sourceUrlMatches === true,
      retrievalTimestampMatches: item.retrievalTimestampMatches === true,
      fresh: item.fresh === true,
      sourceIdentityMapped: item.sourceIdentityMapped === true,
      canonicalSourceIdentity: item.canonicalSourceIdentity ?? null,
      sourceIdentityGroup: item.sourceIdentityGroup ?? null,
      passed: item.passed === true,
    })),
  };
}

function compactDataScoutFinancialClaimReview(review) {
  if (!review || typeof review !== "object") return null;
  const candidates = (Array.isArray(review.candidates) ? review.candidates : []).slice(0, 6).map(candidate => {
    const context = candidate.contextNormalization ?? {};
    const dates = context.dateMentions ?? {};
    return {
      candidateId: candidate.candidateId,
      sourceIndex: candidate.sourceIndex,
      status: candidate.status,
      text: typeof candidate.text === "string" ? candidate.text.slice(0, 240) : "",
      topicTags: (Array.isArray(candidate.topicTags) ? candidate.topicTags : []).slice(0, 4),
      periodMentions: (Array.isArray(candidate.periodMentions) ? candidate.periodMentions : []).slice(0, 3),
      numericMentions: (Array.isArray(candidate.numericMentions) ? candidate.numericMentions : []).slice(0, 2).map(item => ({
        raw: item.raw,
        numericValue: item.numericValue,
        currency: item.currency ?? null,
        unit: item.unit ?? null,
      })),
      contextNormalization: {
        metric: {
          key: context.metric?.key ?? null,
          phrase: context.metric?.phrase ?? null,
          status: context.metric?.status,
        },
        entity: {
          key: context.entity?.key ?? null,
          status: context.entity?.status,
        },
        reportingPeriod: {
          label: context.reportingPeriod?.label ?? null,
          key: context.reportingPeriod?.key ?? null,
          status: context.reportingPeriod?.status,
        },
        numericValue: {
          status: context.numericValue?.status,
          unitKey: context.numericValue?.unitKey ?? null,
          normalizedValue: context.numericValue?.normalizedValue ?? null,
        },
        dateMentions: {
          status: dates.status,
          candidates: (Array.isArray(dates.candidates) ? dates.candidates : []).slice(0, 2).map(item => ({
            date: item.date,
            status: item.status,
          })),
          eventDateStatus: "not_classified",
        },
      },
    };
  });
  const docket = review.reviewDocket ?? {};
  return {
    method: review.method,
    status: review.status,
    sourceCount: review.sourceCount,
    candidateCount: review.candidateCount,
    candidateExtractionTruncated: review.candidateExtractionTruncated === true,
    candidates,
    candidateComparisons: (Array.isArray(review.candidateComparisons) ? review.candidateComparisons : []).slice(0, 6).map(item => ({
      comparisonId: item.comparisonId,
      candidateIds: (Array.isArray(item.candidateIds) ? item.candidateIds : []).slice(0, 2),
      result: item.result,
    })),
    crossSourceAgreement: review.crossSourceAgreement,
    crossSourceConflicts: "not_assessed",
    humanReviewRequired: review.humanReviewRequired === true,
    reviewDocket: {
      version: docket.version,
      status: docket.status,
      itemCount: docket.itemCount,
      assignmentStatus: "not_dispatched",
      automatedVerification: "not_performed",
      reviewerDispatch: "not_requested",
      dispositionAuthority: "human_review_only",
      checkIds: (Array.isArray(docket.checkDefinitions) ? docket.checkDefinitions : []).map(item => item.checkId).slice(0, 6),
      checkStatusLegend: (Array.isArray(docket.checkStatusLegend) ? docket.checkStatusLegend : []).slice(0, 5),
      items: (Array.isArray(docket.items) ? docket.items : []).slice(0, 6).map(item => ({
        candidateId: item.candidateId,
        sourceIndex: item.sourceIndex,
        checkStatusCodes: (Array.isArray(item.checkStatusCodes) ? item.checkStatusCodes : []).slice(0, 6),
        disposition: null,
      })),
    },
    reviewStatus: review.reviewStatus,
    sourceFactIds: (Array.isArray(review.sourceFactIds) ? review.sourceFactIds : []).slice(0, 3),
    sourceDateProvenance: (Array.isArray(review.sourceDateProvenance) ? review.sourceDateProvenance : []).slice(0, 3),
    sourceAttributionProvenance: (Array.isArray(review.sourceAttributionProvenance) ? review.sourceAttributionProvenance : [])
      .slice(0, 3).map(item => ({
        sourceIndex: item.sourceIndex,
        sourceFactId: item.sourceFactId,
        publisherDeclaredAuthors: Array.isArray(item.publisherDeclaredAuthors) ? item.publisherDeclaredAuthors.slice(0, 5) : [],
        publisherDeclaredName: item.publisherDeclaredName ?? null,
        publisherAttributionStatus: item.publisherAttributionStatus === "self_declared_unverified"
          ? "self_declared_unverified" : "not_reported",
        publisherAuthenticityStatus: "not_authenticated",
      })),
    eventDateInferencePolicy: "Date mentions remain unclassified; Risk Auditor does not infer event dates.",
    sourceSelectionTruncated: review.sourceSelectionTruncated === true,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
  };
}

export function buildCommanderMissionReadiness(mission, {
  artifacts = [],
  evidence = [],
  verificationReceipts = [],
  toolInvocations = [],
  criticalVetoOpen = false,
} = {}) {
  const tasks = Array.isArray(mission?.tasks) ? mission.tasks : [];
  const deliverables = tasks.filter(task => task.agentId !== "risk-auditor");
  const riskReviewTasks = tasks.filter(task => task.agentId === "risk-auditor");
  const artifactByTask = new Map(artifacts.map(artifact => [artifact.taskId, artifact]));
  const invocationById = new Map(toolInvocations.map(invocation => [invocation.invocationId, invocation]));
  const evidenceFreshnessById = new Map(evidence.map(item => [
    item.factId,
    item.freshness?.status ?? "unknown",
  ]));
  const staleEvidenceTaskIds = deliverables.filter(task => {
    const artifact = artifactByTask.get(task.taskId);
    const evidenceFactIds = Array.isArray(artifact?.content?.evidenceFactIds)
      ? artifact.content.evidenceFactIds
      : [];
    return evidenceFactIds.some(factId => evidenceFreshnessById.get(factId) !== "fresh");
  }).map(task => task.taskId);
  const staleEvidenceTaskIdSet = new Set(staleEvidenceTaskIds);

  const hasInvocationBoundRiskReceipt = task => {
    if (task.status !== "completed" || task.verificationStatus !== "passed"
      || staleEvidenceTaskIdSet.has(task.taskId)) return false;
    const targetArtifact = artifactByTask.get(task.taskId);
    if (!targetArtifact || targetArtifact.contentHash !== task.outputHash
      || !verifyStoredHash(targetArtifact.content, targetArtifact.contentHash)
      || typeof targetArtifact.content?.runId !== "string") return false;

    return verificationReceipts.some(receipt => {
      if (receipt.missionId !== mission.missionId || receipt.targetTaskId !== task.taskId
        || receipt.passed !== true || receipt.reviewerAgentId !== "risk-auditor"
        || receipt.targetRunId !== targetArtifact.content.runId
        || receipt.targetArtifactId !== targetArtifact.artifactId
        || receipt.targetArtifactHash !== targetArtifact.contentHash
        || !receipt.reviewerTaskId || !receipt.reviewerRunId || !receipt.reviewerInvocationId
        || !/^sha256:[a-f0-9]{64}$/.test(receipt.reviewerOutputHash ?? "")
        || !receipt.checks || Object.keys(receipt.checks).length === 0
        || Object.values(receipt.checks).some(value => value !== true)) return false;

      const reviewerTask = tasks.find(item => item.taskId === receipt.reviewerTaskId);
      if (!reviewerTask || reviewerTask.agentId !== "risk-auditor"
        || reviewerTask.taskType !== "risk_review" || reviewerTask.status !== "completed"
        || reviewerTask.input?.targetTaskId !== task.taskId) return false;
      const reviewerArtifact = artifactByTask.get(reviewerTask.taskId);
      if (!reviewerArtifact || reviewerArtifact.contentHash !== reviewerTask.outputHash
        || !verifyStoredHash(reviewerArtifact.content, reviewerArtifact.contentHash)
        || reviewerArtifact.content?.runId !== receipt.reviewerRunId) return false;

      // reviewerOutputHash identifies the verifier tool invocation payload, not
      // the Risk task's final artifact hash. Bind those two different objects
      // independently: receipt -> persisted invocation, then invocation -> the
      // exact tool-result entry inside the hashed reviewer artifact.
      const invocation = invocationById.get(receipt.reviewerInvocationId);
      if (!invocation
        || invocation.missionId !== mission.missionId
        || invocation.taskId !== reviewerTask.taskId
        || invocation.runId !== receipt.reviewerRunId
        || invocation.agentId !== "risk-auditor"
        || invocation.toolId !== "risk.artifact.verify"
        || invocation.status !== "succeeded"
        || invocation.outputHash !== receipt.reviewerOutputHash
        || !/^sha256:[a-f0-9]{64}$/.test(invocation.inputHash ?? "")) return false;

      const matchingInvocations = (Array.isArray(reviewerArtifact.content?.toolResults)
        ? reviewerArtifact.content.toolResults : []).filter(item =>
        item?.toolId === "risk.artifact.verify"
          && item.toolInvocationId === invocation.invocationId
          && item.result?.targetTaskId === task.taskId
          && item.result?.targetRunId === receipt.targetRunId
          && item.result?.targetArtifactId === receipt.targetArtifactId
          && item.result?.targetArtifactHash === receipt.targetArtifactHash
          && item.result?.verificationPassed === true
          && item.result?.verificationId === receipt.verificationId
          && item.result?.checks
          && Object.keys(item.result.checks).length === Object.keys(receipt.checks).length
          && Object.entries(receipt.checks).every(([name, value]) => item.result.checks[name] === value));
      return matchingInvocations.length === 1;
    });
  };

  const verifiedDeliverableTaskIds = deliverables
    .filter(hasInvocationBoundRiskReceipt).map(task => task.taskId);
  const verifiedIds = new Set(verifiedDeliverableTaskIds);
  const verifiedDeliverableCountsByAgent = {};
  const staleEvidenceDeliverableCountsByAgent = {};
  for (const task of deliverables) {
    if (verifiedIds.has(task.taskId)) {
      verifiedDeliverableCountsByAgent[task.agentId] = (verifiedDeliverableCountsByAgent[task.agentId] ?? 0) + 1;
    }
    if (staleEvidenceTaskIdSet.has(task.taskId)) {
      staleEvidenceDeliverableCountsByAgent[task.agentId] = (staleEvidenceDeliverableCountsByAgent[task.agentId] ?? 0) + 1;
    }
  }
  const pendingTaskCount = tasks.filter(task =>
    !["completed", "failed", "cancelled"].includes(task.status)).length;
  const failedTaskIds = new Set(tasks
    .filter(task => task.status === "failed" || task.status === "cancelled")
    .map(task => task.taskId));
  for (const task of deliverables) {
    if (task.verificationStatus === "failed") failedTaskIds.add(task.taskId);
  }
  const failedTaskCount = failedTaskIds.size;
  const failedTasks = tasks
    .filter(task => failedTaskIds.has(task.taskId))
    .map(task => ({
      taskId: task.taskId,
      agentId: task.agentId,
      taskType: task.taskType,
      status: task.status,
      verificationStatus: task.verificationStatus,
    }));
  const pendingDeliverableCount = deliverables.filter(task =>
    !["completed", "failed", "cancelled"].includes(task.status)).length;
  const unverifiedCompletedDeliverableCount = deliverables.filter(task =>
    task.status === "completed" && !verifiedIds.has(task.taskId)).length;
  const completedRiskReviewTaskCount = riskReviewTasks.filter(task => task.status === "completed").length;
  const staleEvidenceCount = Number.isSafeInteger(mission.staleEvidenceCount) ? mission.staleEvidenceCount : 0;

  let status = "ready_for_commander_review";
  if (criticalVetoOpen) status = "blocked_critical_veto";
  else if (failedTaskCount > 0) status = "blocked_failed_task";
  else if (tasks.length === 0 || deliverables.length === 0) status = "no_deliverables";
  else if (pendingTaskCount > 0) status = "work_in_progress";
  else if (staleEvidenceTaskIds.length > 0) status = "blocked_stale_evidence";
  else if (unverifiedCompletedDeliverableCount > 0) status = "awaiting_independent_risk_review";

  const closeoutDetailLimit = 20;
  return {
    status,
    readyForCommanderReview: status === "ready_for_commander_review",
    missionCompletionChanged: false,
    taskCount: tasks.length,
    deliverableCount: deliverables.length,
    verifiedDeliverableCount: verifiedDeliverableTaskIds.length,
    verifiedDeliverableTaskIds: verifiedDeliverableTaskIds.slice(0, closeoutDetailLimit),
    verifiedDeliverableTaskIdsTruncated: verifiedDeliverableTaskIds.length > closeoutDetailLimit,
    verifiedDeliverableCountsByAgent,
    pendingTaskCount,
    failedTaskCount,
    failedTasks: failedTasks.slice(0, closeoutDetailLimit),
    failedTasksTruncated: failedTasks.length > closeoutDetailLimit,
    pendingDeliverableCount,
    unverifiedCompletedDeliverableCount,
    staleEvidenceDeliverableCount: staleEvidenceTaskIds.length,
    staleEvidenceTaskIds: staleEvidenceTaskIds.slice(0, closeoutDetailLimit),
    staleEvidenceTaskIdsTruncated: staleEvidenceTaskIds.length > closeoutDetailLimit,
    staleEvidenceDeliverableCountsByAgent,
    riskReviewTaskCount: riskReviewTasks.length,
    completedRiskReviewTaskCount,
    criticalVetoOpen: criticalVetoOpen === true,
    staleEvidenceCount,
    limitations: [
      "This is a read-only readiness assessment; it does not complete, close or change the mission.",
      "A deliverable counts as verified only when its exact output artifact, target-specific Risk review task, run, invocation, tool result and passed boolean checks match a persisted invocation-bound receipt.",
      "Evidence referenced by a deliverable is rechecked for freshness at closeout; an expired or unavailable referenced fact blocks readiness until the deliverable is refreshed and independently reviewed again.",
      "Verified and stale deliverable task-ID detail arrays are capped at 20 entries; their counts remain mission-wide and the truncation flags disclose omitted IDs.",
      "A ready status means the mission may be presented for Commander/owner review; it is not permission for autonomous external action.",
    ],
  };
}

function resolveRiskPassedDataScoutChild(core, parentTaskId, missionId, dataScoutTaskId) {
  const child = core.listChildTasks(parentTaskId, "ux-intelligence")
    .find(item => item.taskId === dataScoutTaskId);
  if (!child || child.missionId !== missionId || child.parentTaskId !== parentTaskId
    || child.requestedByAgentId !== "ux-intelligence"
    || child.agentId !== "data-scout" || child.taskType !== "finance_research"
    || child.status !== "completed" || child.verificationStatus !== "passed"
    || !child.verifiedArtifact) {
    throw fail("data_scout_child_not_risk_verified",
      "UX Intelligence may consume only its own completed Data Scout finance_research child with an independently passed Risk verification.", 403);
  }

  const mission = core.getMission(missionId);
  const targetTask = mission?.tasks?.find(item => item.taskId === dataScoutTaskId);
  const targetArtifact = child.verifiedArtifact;
  if (!targetTask || targetTask.agentId !== "data-scout" || targetTask.status !== "completed"
    || targetTask.verificationStatus !== "passed"
    || targetTask.parentTaskId !== parentTaskId
    || targetTask.outputHash !== targetArtifact.contentHash
    || !verifyStoredHash(targetArtifact.content, targetArtifact.contentHash)
    || typeof targetArtifact.content?.runId !== "string"
    || !Array.isArray(targetArtifact.content?.evidenceFactIds)
    || targetArtifact.content.evidenceFactIds.length < 1) {
    throw fail("data_scout_child_artifact_invalid",
      "The Data Scout child artifact is missing its exact completed task/run/hash/evidence linkage.", 409);
  }

  const receipts = core.listTaskVerificationReceipts({ missionId, taskId: dataScoutTaskId, limit: 20 });
  const latestReceipt = receipts[0];
  if (!latestReceipt || (receipts[1] && receipts[1].createdAt === latestReceipt.createdAt)
    || latestReceipt.passed !== true
    || latestReceipt.missionId !== missionId
    || latestReceipt.targetTaskId !== dataScoutTaskId
    || latestReceipt.targetRunId !== targetArtifact.content.runId
    || latestReceipt.targetArtifactId !== targetArtifact.artifactId
    || latestReceipt.targetArtifactHash !== targetArtifact.contentHash
    || latestReceipt.reviewerAgentId !== "risk-auditor"
    || !latestReceipt.reviewerTaskId || !latestReceipt.reviewerRunId
    || !latestReceipt.reviewerInvocationId
    || !/^sha256:[a-f0-9]{64}$/.test(latestReceipt.reviewerOutputHash ?? "")
    || !latestReceipt.checks || Object.keys(latestReceipt.checks).length === 0
    || Object.values(latestReceipt.checks).some(value => value !== true)) {
    throw fail("data_scout_risk_receipt_invalid",
      "The Data Scout child does not have one unambiguous latest, invocation-bound, passed Risk receipt.", 403);
  }

  const reviewerTask = mission.tasks.find(item => item.taskId === latestReceipt.reviewerTaskId);
  if (!reviewerTask || reviewerTask.agentId !== "risk-auditor"
    || reviewerTask.taskType !== "risk_review" || reviewerTask.status !== "completed"
    || reviewerTask.missionId !== missionId || reviewerTask.input?.targetTaskId !== dataScoutTaskId) {
    throw fail("data_scout_risk_task_mismatch",
      "The persisted Risk receipt does not reference a completed Risk Auditor task for this exact Data Scout child.", 403);
  }
  const reviewerRun = core.listRuns({ taskId: reviewerTask.taskId, limit: 20 })
    .find(item => item.runId === latestReceipt.reviewerRunId);
  if (!reviewerRun || reviewerRun.status !== "completed" || reviewerRun.agentId !== "risk-auditor"
    || reviewerRun.finishedAt !== reviewerTask.completedAt) {
    throw fail("data_scout_risk_run_mismatch",
      "The persisted Risk receipt does not reference the completed reviewer run.", 403);
  }
  const reviewerInvocation = core.listToolInvocations({ taskId: reviewerTask.taskId, limit: 500 })
    .find(item => item.invocationId === latestReceipt.reviewerInvocationId);
  if (!reviewerInvocation || reviewerInvocation.missionId !== missionId
    || reviewerInvocation.taskId !== reviewerTask.taskId
    || reviewerInvocation.runId !== reviewerRun.runId
    || reviewerInvocation.agentId !== "risk-auditor"
    || reviewerInvocation.toolId !== "risk.artifact.verify"
    || reviewerInvocation.status !== "succeeded"
    || reviewerInvocation.outputHash !== latestReceipt.reviewerOutputHash) {
    throw fail("data_scout_risk_invocation_mismatch",
      "The persisted Risk receipt does not match the exact successful reviewer invocation.", 403);
  }
  const reviewerArtifact = core.listArtifacts(missionId)
    .find(item => item.taskId === reviewerTask.taskId);
  const reviewerToolResults = Array.isArray(reviewerArtifact?.content?.toolResults)
    ? reviewerArtifact.content.toolResults.filter(item =>
      item?.toolId === "risk.artifact.verify"
      && item.toolInvocationId === reviewerInvocation.invocationId
      && item.result?.targetTaskId === dataScoutTaskId
      && item.result?.targetRunId === latestReceipt.targetRunId
      && item.result?.targetArtifactId === latestReceipt.targetArtifactId
      && item.result?.targetArtifactHash === latestReceipt.targetArtifactHash
      && item.result?.verificationId === latestReceipt.verificationId
      && item.result?.verificationPassed === true
      && item.result?.checks
      && Object.entries(latestReceipt.checks).every(([name, value]) => item.result.checks[name] === value))
    : [];
  if (!reviewerArtifact || reviewerArtifact.contentHash !== reviewerTask.outputHash
    || !verifyStoredHash(reviewerArtifact.content, reviewerArtifact.contentHash)
    || reviewerToolResults.length !== 1) {
    throw fail("data_scout_risk_artifact_mismatch",
      "The Risk reviewer artifact does not contain the exact successful verification result for this Data Scout child.", 403);
  }

  const sourceEvidenceAssessment = assessDataScoutSourceEvidence(
    targetArtifact.content.evidenceFactIds,
    core.listEvidence(missionId),
  );
  if (!sourceEvidenceAssessment.passed) {
    throw fail("data_scout_source_evidence_invalid",
      "The Data Scout artifact no longer passes the current evidence hash, allowlist, identity and freshness checks.", 409);
  }
  const pageFactIds = sourceEvidenceAssessment.sourceChecks
    .filter(item => item.status === "official_page_capture" && item.passed === true)
    .map(item => item.factId);
  if (pageFactIds.length === 0) {
    throw fail("data_scout_has_no_verified_page_capture",
      "Data Scout produced no Risk-checked official-page capture. Search leads alone cannot be used as UX news evidence.", 422);
  }
  return {
    child,
    targetTask,
    targetArtifact,
    receipt: latestReceipt,
    sourceEvidenceAssessment,
    pageFactIds,
  };
}

function assessUxRiskVerifiedDataScoutNewsSources(core, task, artifactFactIds, evidenceFacts, toolResult) {
  const result = toolResult?.result && isPlainObject(toolResult.result) ? toolResult.result : null;
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const artifactIds = Array.isArray(artifactFactIds) ? artifactFactIds : [];
  const toolEvidenceIds = Array.isArray(toolResult?.evidenceFactIds) ? toolResult.evidenceFactIds : [];
  const factsById = new Map((Array.isArray(evidenceFacts) ? evidenceFacts : []).map(fact => [fact.factId, fact]));
  const childCache = new Map();
  const sourceFactIds = sources.map(source => isPlainObject(source) && typeof source.evidenceFactId === "string"
    ? source.evidenceFactId : null);
  const checks = [];
  let allBound = true;

  for (const [index, source] of sources.entries()) {
    const factId = sourceFactIds[index];
    let child = null;
    try {
      if (!isPlainObject(source) || typeof source.dataScoutTaskId !== "string") {
        throw fail("missing_data_scout_task_reference", "Source is missing its Data Scout task reference.");
      }
      child = childCache.get(source.dataScoutTaskId);
      if (!child) {
        child = resolveRiskPassedDataScoutChild(core, task.taskId, task.missionId, source.dataScoutTaskId);
        childCache.set(source.dataScoutTaskId, child);
      }
    } catch {
      allBound = false;
      checks.push({ sourceIndex: index, factId, riskPassedDataScoutChildBound: false, sourceMetadataBound: false, passed: false });
      continue;
    }

    const fact = factId ? factsById.get(factId) : null;
    const factIsInVerifiedArtifact = child.pageFactIds.includes(factId)
      && child.targetArtifact.content.evidenceFactIds.includes(factId);
    let payload = null;
    try {
      const parsed = JSON.parse(typeof fact?.content === "string" ? fact.content : "");
      if (isPlainObject(parsed)) payload = parsed;
    } catch {
      payload = null;
    }
    let allowed = null;
    let sourceIdentity = null;
    try {
      allowed = allowedFinanceNewsUrl(fact?.sourceLocation);
      sourceIdentity = getFinanceSourceIdentityForUrl(fact.sourceLocation, "official");
    } catch {
      allowed = null;
      sourceIdentity = null;
    }
    const contentHashMatches = Boolean(fact?.content)
      && fact.contentSha256 === "sha256:" + createHash("sha256").update(fact.content, "utf8").digest("hex");
    const sourceName = sourceIdentity?.canonicalName ?? null;
    const publisherIdentity = allowed && sourceName
      ? matchFinanceSourceLabelToHostname(allowed.url, sourceName, allowed.category)
      : { matches: false, canonicalName: null, domain: null };
    const retrievalTimeValid = typeof fact?.retrievedAtUtc === "string"
      && /Z$/.test(fact.retrievedAtUtc)
      && Number.isFinite(Date.parse(fact.retrievedAtUtc))
      && new Date(fact.retrievedAtUtc).toISOString() === fact.retrievedAtUtc;
    const payloadBound = Boolean(fact && payload && child && allowed && sourceIdentity)
      && fact.recordedByAgentId === "data-scout"
      && fact.domain === "financial_research"
      && fact.sourceLocation === source.sourceLocation
      && allowed.url === fact.sourceLocation
      && allowed.category === source.sourceCategory
      && sourceName === source.sourceName
      && publisherIdentity.matches
      && payload.evidenceStatus === "official_domain_source_retrieved_but_claims_not_independently_verified"
      && payload.sourceUrl === fact.sourceLocation
      && payload.retrievedAtUtc === fact.retrievedAtUtc
      && payload.title === source.title
      && payload.excerpt === source.excerpt
      && payload.publicationDate === source.publicationDate
      && (payload.eventDate ?? null) === source.eventDate
      && payload.publisherDeclaredName === source.publisherDeclaredName
      && JSON.stringify(payload.publisherDeclaredAuthors ?? []) === JSON.stringify(source.publisherDeclaredAuthors)
      && (payload.publisherAttributionStatus ?? "not_reported") === source.publisherAttributionStatus
      && fact.claim === source.claim
      && source.dataScoutArtifactId === child.targetArtifact.artifactId
      && source.dataScoutArtifactHash === child.targetArtifact.contentHash
      && source.dataScoutVerificationId === child.receipt.verificationId
      && source.dataScoutReviewerTaskId === child.receipt.reviewerTaskId
      && source.dataScoutReviewerRunId === child.receipt.reviewerRunId
      && source.dataScoutReviewerInvocationId === child.receipt.reviewerInvocationId
      && source.verificationStatus === "risk_reviewed_integrity_only"
      && retrievalTimeValid
      && fact.freshness?.status === "fresh"
      && contentHashMatches;
    const evidenceReferenceBound = factIsInVerifiedArtifact
      && artifactIds.includes(factId) && toolEvidenceIds.includes(factId);
    const passed = Boolean(fact && contentHashMatches && evidenceReferenceBound
      && payloadBound && child.receipt.passed === true);
    allBound = allBound && passed;
    checks.push({
      sourceIndex: index,
      factId,
      riskPassedDataScoutChildBound: child.receipt.passed === true,
      sourceArtifactBound: factIsInVerifiedArtifact,
      contentHashMatches,
      sourceOwnerMatches: fact?.recordedByAgentId === "data-scout",
      urlAllowlisted: Boolean(allowed),
      publisherIdentityMatchesHost: publisherIdentity.matches,
      sourceMetadataBound: payloadBound,
      sourceFresh: fact?.freshness?.status === "fresh",
      passed,
    });
  }

  const uniqueReferences = sourceFactIds.length === sources.length
    && sourceFactIds.every(Boolean) && new Set(sourceFactIds).size === sourceFactIds.length;
  const sourceCountValid = sources.length >= 1 && sources.length <= 5
    && result?.sourceCount === sources.length;
  const evidenceReferencesBound = uniqueReferences
    && sourceFactIds.every(factId => artifactIds.includes(factId) && toolEvidenceIds.includes(factId));
  const selectedTaskIds = [...new Set(sources.map(source => source?.dataScoutTaskId).filter(value => typeof value === "string"))];
  const resultBoundaryBound = result?.status === "triaged"
    && result?.sourceMode === "risk_verified_data_scout"
    && result?.verificationStatus === "risk_reviewed_integrity_only"
    && result?.independentCorroborationPerformed === false
    && result?.sourceCapturePerformedBy === "data-scout"
    && result?.uxRemoteFetchPerformed === false
    && result?.remoteFetchPerformed === true
    && JSON.stringify(result?.dataScoutTaskIds) === JSON.stringify(selectedTaskIds);
  const passed = sourceCountValid && uniqueReferences && evidenceReferencesBound
    && resultBoundaryBound && allBound && checks.length === sources.length;
  return {
    passed,
    sourceMode: "risk_verified_data_scout",
    sourceCount: sources.length,
    sourceFactIds: sourceFactIds.filter(Boolean),
    contentHashesMatch: checks.length === sources.length && checks.every(item => item.contentHashMatches),
    recordedByDataScout: checks.length === sources.length && checks.every(item => item.sourceOwnerMatches),
    urlsAllowlisted: checks.length === sources.length && checks.every(item => item.urlAllowlisted),
    freshnessPassed: checks.length === sources.length && checks.every(item => item.sourceFresh),
    publisherAndSourceMetadataBound: checks.length === sources.length && checks.every(item => item.sourceMetadataBound),
    publisherIdentityMatchesHost: checks.length === sources.length && checks.every(item => item.publisherIdentityMatchesHost),
    uniqueReferences,
    evidenceReferencesBound,
    sourceCountValid,
    resultBoundaryBound,
    dataScoutRiskReceiptsBound: allBound,
    remoteFetchPerformed: true,
    remoteFetchPerformedByUx: false,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    eventDateSemanticsStatus: "not_classified",
    limitations: [
      "The original Data Scout child and its exact invocation-bound Risk receipt were rechecked before this UX task consumed the source page captures.",
      "Risk review establishes source/artifact integrity and metadata lineage only; it does not establish claim truth, publisher authenticity, source independence or permission to reuse source content.",
      "The UX employee did not perform network retrieval. The original Data Scout remains the source owner and executor of each page capture.",
    ],
    sourceChecks: checks,
  };
}

function assessUxUserSuppliedNewsSourceEvidence(artifactFactIds, evidenceFacts, toolResult) {
  const result = toolResult?.result && typeof toolResult.result === "object" && !Array.isArray(toolResult.result)
    ? toolResult.result : null;
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const sourceFactIds = sources.map(source =>
    source && typeof source === "object" && typeof source.evidenceFactId === "string"
      ? source.evidenceFactId : null);
  const validSourceFactIds = sourceFactIds.filter(Boolean);
  const uniqueSourceFactIds = new Set(validSourceFactIds);
  const artifactIds = Array.isArray(artifactFactIds) ? artifactFactIds : [];
  const toolEvidenceIds = Array.isArray(toolResult?.evidenceFactIds) ? toolResult.evidenceFactIds : [];
  const factsById = new Map((Array.isArray(evidenceFacts) ? evidenceFacts : []).map(fact => [fact.factId, fact]));
  const sourceChecks = [];
  let contentHashesMatch = true;
  let recordedByUxIntelligence = true;
  let urlsAllowlisted = true;
  let freshnessPassed = true;
  let metadataBound = true;
  let dateFieldsPreserved = true;
  let publisherIdentityMatches = true;

  for (const [index, source] of sources.entries()) {
    const factId = sourceFactIds[index];
    const fact = factId ? factsById.get(factId) : null;
    if (!fact) {
      contentHashesMatch = false;
      recordedByUxIntelligence = false;
      urlsAllowlisted = false;
      freshnessPassed = false;
      metadataBound = false;
      dateFieldsPreserved = false;
      publisherIdentityMatches = false;
      sourceChecks.push({ sourceIndex: index, status: "missing_or_unreferenced_evidence", passed: false });
      continue;
    }

    const rawContent = typeof fact.content === "string" ? fact.content : "";
    const expectedHash = "sha256:" + createHash("sha256").update(rawContent, "utf8").digest("hex");
    const contentHashMatches = Boolean(rawContent) && fact.contentSha256 === expectedHash;
    contentHashesMatch = contentHashesMatch && contentHashMatches;

    let payload = null;
    try {
      const parsed = JSON.parse(rawContent);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed;
    } catch {
      payload = null;
    }

    const recorded = fact.recordedByAgentId === "ux-intelligence" && fact.domain === "financial_research";
    recordedByUxIntelligence = recordedByUxIntelligence && recorded;
    let allowed = null;
    try { allowed = allowedFinanceNewsUrl(fact.sourceLocation); } catch { allowed = null; }
    const urlAllowed = Boolean(allowed);
    urlsAllowlisted = urlsAllowlisted && urlAllowed;
    const publisherIdentity = allowed
      ? matchFinanceSourceLabelToHostname(allowed.url, source.sourceName, allowed.category)
      : { matches: false, canonicalName: null, domain: null };
    publisherIdentityMatches = publisherIdentityMatches && publisherIdentity.matches;
    const fresh = fact.freshness?.status === "fresh";
    freshnessPassed = freshnessPassed && fresh;

    const requiredPayloadKeys = [
      "sourceName", "sourceCategory", "title", "excerpt", "publicationDate",
      "eventDate", "retrievedAtUtc", "verificationStatus", "independentCorroborationPerformed",
    ].sort();
    const payloadKeysExact = Boolean(payload)
      && JSON.stringify(Object.keys(payload).sort()) === JSON.stringify(requiredPayloadKeys);
    const retrievalTime = typeof payload?.retrievedAtUtc === "string" ? payload.retrievedAtUtc : "";
    const retrievalTimeValid = /Z$/.test(retrievalTime)
      && Number.isFinite(Date.parse(retrievalTime))
      && new Date(retrievalTime).toISOString() === retrievalTime;
    const sourceDatesValid = ["publicationDate", "eventDate"].every(field =>
      payload?.[field] === null || (typeof payload?.[field] === "string" && payload[field].length <= 80));
    const datesBound = sourceDatesValid
      && payload?.publicationDate === source.publicationDate
      && payload?.eventDate === source.eventDate
      && payload?.retrievedAtUtc === source.retrievedAtUtc
      && fact.retrievedAtUtc === source.retrievedAtUtc
      && retrievalTimeValid;
    dateFieldsPreserved = dateFieldsPreserved && datesBound;

    const sourceMetadataBound = Boolean(allowed)
      && publisherIdentity.matches
      && allowed.url === fact.sourceLocation
      && allowed.url === source.sourceLocation
      && allowed.category === source.sourceCategory
      && payload?.sourceName === source.sourceName
      && payload?.sourceCategory === source.sourceCategory
      && payload?.title === source.title
      && fact.claim === source.claim
      && typeof payload?.excerpt === "string"
      && payload.excerpt.trim().length > 0
      && payload.excerpt.length <= 3500
      && payload?.verificationStatus === "unverified_user_supplied_capture"
      && payload?.independentCorroborationPerformed === false
      && payloadKeysExact
      && datesBound;
    metadataBound = metadataBound && sourceMetadataBound;

    sourceChecks.push({
      sourceIndex: index,
      factId,
      contentHashMatches,
      recordedByUxIntelligence: recorded,
      urlAllowlisted: urlAllowed,
      sourceFresh: fresh,
      publisherAndSourceMetadataBound: sourceMetadataBound,
      publisherIdentityMatchesHost: publisherIdentity.matches,
      canonicalPublisherIdentity: publisherIdentity.canonicalName,
      publicationEventRetrievalFieldsPreserved: datesBound,
      passed: contentHashMatches && recorded && urlAllowed && fresh && sourceMetadataBound,
    });
  }

  const sourceCountValid = sources.length >= 1 && sources.length <= 5
    && result?.sourceCount === sources.length;
  const uniqueReferences = validSourceFactIds.length === sources.length
    && uniqueSourceFactIds.size === sources.length;
  const evidenceReferencesBound = uniqueReferences
    && validSourceFactIds.every(factId => artifactIds.includes(factId) && toolEvidenceIds.includes(factId));
  const resultBoundaryBound = result?.status === "triaged"
    && result?.verificationStatus === "unverified_user_supplied_capture"
    && result?.independentCorroborationPerformed === false
    && result?.remoteFetchPerformed === false;
  const passed = sourceCountValid && uniqueReferences && evidenceReferencesBound
    && resultBoundaryBound && contentHashesMatch && recordedByUxIntelligence
    && urlsAllowlisted && freshnessPassed && metadataBound && dateFieldsPreserved
    && sourceChecks.length === sources.length && sourceChecks.every(source => source.passed);

  return {
    passed,
    sourceMode: "user_supplied_capture",
    sourceCount: sources.length,
    sourceFactIds: validSourceFactIds,
    contentHashesMatch,
    recordedByUxIntelligence,
    urlsAllowlisted,
    freshnessPassed,
    publisherAndSourceMetadataBound: metadataBound,
    publisherIdentityMatchesHost: publisherIdentityMatches,
    publicationEventRetrievalFieldsPreserved: dateFieldsPreserved,
    sourceCountValid,
    uniqueReferences,
    evidenceReferencesBound,
    resultBoundaryBound,
    remoteFetchPerformed: result?.remoteFetchPerformed === true,
    claimTruthStatus: "not_assessed",
    sourceIndependenceStatus: "not_assessed",
    publisherAuthenticityStatus: "not_authenticated",
    eventDateSemanticsStatus: "not_classified",
    limitations: [
      "The captured publisher label is checked only for consistency with the allowlisted hostname; this does not authenticate the publisher, author, document or source content.",
      "Source independence and claim truth remain unassessed.",
    ],
    sourceChecks,
  };
}

function assessUxNewsSourceEvidence(core, task, artifactFactIds, evidenceFacts, toolResult) {
  const sourceMode = toolResult?.result?.sourceMode;
  if (sourceMode === "risk_verified_data_scout") {
    return assessUxRiskVerifiedDataScoutNewsSources(core, task, artifactFactIds, evidenceFacts, toolResult);
  }
  return assessUxUserSuppliedNewsSourceEvidence(artifactFactIds, evidenceFacts, toolResult);
}

function verifyUxNewsToolInvocationReceipt(core, task, targetRunId, toolResult, sourceAssessment) {
  if (!toolResult || toolResult.toolId !== "news.source.triage"
    || typeof toolResult.toolInvocationId !== "string"
    || !sourceAssessment?.passed || !targetRunId) return false;
  const invocations = core.listToolInvocations({ taskId: task.taskId, limit: 500 })
    .filter(invocation => invocation.toolId === "news.source.triage");
  if (invocations.length !== 1) return false;
  const invocation = invocations[0];
  const invocationOutput = {
    summary: toolResult.resultSummary,
    result: toolResult.result,
    evidenceFactIds: sourceAssessment.sourceFactIds,
    calculationIds: Array.isArray(toolResult.calculationIds) ? toolResult.calculationIds : [],
  };
  const expectedOutputHash = "sha256:" + createHash("sha256")
    .update(JSON.stringify(invocationOutput), "utf8").digest("hex");
  return invocation.invocationId === toolResult.toolInvocationId
    && invocation.agentId === "ux-intelligence"
    && invocation.taskId === task.taskId
    && invocation.missionId === task.missionId
    && invocation.runId === targetRunId
    && invocation.status === "succeeded"
    && invocation.outputHash === expectedOutputHash;
}

export function createTrustedToolExecutors(options = {}) {
  const core = options.core;
  if (!core || typeof core.recordEvidence !== "function") throw new Error("Trusted finance tools require the persistent Agent OS core.");
  const now = options.now ?? (() => new Date());
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const webSearch = options.webSearch ?? createFreeWebSearchService({
    fetchImpl,
    now: () => now().getTime(),
  });
  const readTelemetry = options.readTelemetry;
  const aggregateFeedback = options.aggregateFeedback;
  const ephemeralUxObservations = options.ephemeralUxObservations ?? new Map();

  const executors = {
    "commander.mission.inspect": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "commander") throw fail("commander_only", "Only Commander can inspect organisation-level mission state.", 403);
      const missionId = typeof input.missionId === "string" && input.missionId.trim() ? record(input.missionId, "mission_id", 100) : context.missionId;
      const mission = core.getMission(missionId);
      const evidence = core.listEvidence(missionId, 200);
      const artifacts = core.listArtifacts(missionId);
      const verificationReceipts = core.listTaskVerificationReceipts({ missionId, limit: 200 });
      const toolInvocations = mission.tasks
        .filter(task => task.agentId === "risk-auditor")
        .flatMap(task => core.listToolInvocations({ taskId: task.taskId, limit: 500 }));
      const trace = core.listTrace({ missionId, limit: 20 });
      const closeoutReadiness = buildCommanderMissionReadiness({
        ...mission,
        staleEvidenceCount: evidence.filter(item => item.freshness.status === "stale").length,
      }, { artifacts, evidence, verificationReceipts, toolInvocations, criticalVetoOpen: core.hasCriticalVeto(missionId) });
      return {
        summary: "Inspected the selected finance-only mission and its recorded work. Task completion is not the same as independent verification.",
        result: {
          missionId: mission.missionId, objective: mission.objective, status: mission.status,
          taskCount: mission.tasks.length,
          tasks: mission.tasks.slice(-12).map(task => ({
            taskId: task.taskId, agentId: task.agentId, taskType: task.taskType,
            objective: task.objective.slice(0, 160), status: task.status, verificationStatus: task.verificationStatus,
            outputHash: task.outputHash,
          })),
          taskProjectionLimit: 12,
          taskProjectionTruncated: mission.tasks.length > 12,
          evidenceCount: evidence.length,
          freshEvidenceCount: evidence.filter(item => item.freshness.status === "fresh").length,
          staleEvidenceCount: evidence.filter(item => item.freshness.status === "stale").length,
          artifactCount: artifacts.length,
          criticalVetoOpen: core.hasCriticalVeto(missionId),
          closeoutReadiness,
          recentTrace: trace.slice(0, 6).map(item => ({
            traceId: item.traceId,
            taskId: item.taskId,
            agentId: item.agentId,
            eventType: item.eventType,
            summary: item.summary.slice(0, 160),
            createdAt: item.createdAt,
          })),
        },
        evidenceFactIds: [],
      };
    },
    "agent.workspace.list": async (input, context) => {
      validMissionContext(context);
      const items = core.listWorkspace(context.agentId, input.keyPrefix ?? "", input.limit ?? 20, context.agentId);
      return {
        summary: "Listed key and version metadata from this employee's private workspace; other agents' workspaces are not visible.",
        result: { agentId: context.agentId, itemCount: items.length, items },
        evidenceFactIds: [],
      };
    },
    "agent.workspace.read": async (input, context) => {
      validMissionContext(context);
      const item = core.readWorkspace(context.agentId, input.key, context.agentId);
      return {
        summary: item
          ? "Read one versioned item from this employee's private workspace. It is internal working context, not independently verified evidence."
          : "No item exists at this key in this employee's private workspace.",
        result: { agentId: context.agentId, item },
        evidenceFactIds: [],
      };
    },
    "agent.workspace.write": async (input, context) => {
      validMissionContext(context);
      const item = core.writeWorkspace({
        agentId: context.agentId, key: input.key,
        expectedVersion: input.expectedVersion, value: input.value,
      });
      return {
        summary: "Saved a versioned item in this employee's private workspace. Only this agent identity can read or update it.",
        result: { agentId: context.agentId, item },
        evidenceFactIds: [],
      };
    },
    "commander.mission.create": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "commander") throw fail("commander_only", "Only Commander can create missions.", 403);
      const objective = record(input.objective, "mission_objective", 500);
      const priority = Number.isInteger(input.priority) ? input.priority : 3;
      const mission = core.createMission({ createdByAgentId: "commander", objective, priority, scope: "finance_only" });
      return {
        summary: "Created a new finance-only mission in the persistent Agent OS ledger.",
        result: { missionId: mission.missionId, objective: mission.objective, priority: mission.priority, status: mission.status, scope: mission.scope },
        evidenceFactIds: [],
      };
    },
    "commander.assign.specialist": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "commander") throw fail("commander_only", "Only Commander can assign specialist work.", 403);
      const agentId = record(input.agentId, "agent_id", 80);
      if (!["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(agentId)) {
        throw fail("specialist_target_invalid", "Commander can assign work only to one of the four specialist agents.");
      }
      const missionId = typeof input.missionId === "string" && input.missionId.trim() ? record(input.missionId, "mission_id", 100) : context.missionId;
      const task = core.enqueueTask({
        missionId, agentId, requestedByAgentId: "commander",
        taskType: record(input.taskType ?? "analysis", "task_type", 64),
        objective: record(input.objective, "task_objective", 500),
        priority: Number.isInteger(input.priority) ? input.priority : undefined,
        input: input.taskInput && typeof input.taskInput === "object" && !Array.isArray(input.taskInput) ? input.taskInput : {},
      });
      return {
        summary: "Assigned a bounded task to the selected specialist. The specialist must be run independently and its output remains unverified until reviewed.",
        result: { taskId: task.taskId, missionId: task.missionId, agentId: task.agentId, objective: task.objective, status: task.status },
        evidenceFactIds: [],
      };
    },
    "agent.task.request": async (input, context) => {
      validMissionContext(context);
      if (!["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(context.agentId)) {
        throw fail("specialist_delegation_only", "Only an executable finance specialist can request delegated work.", 403);
      }
      if (!context.taskId) throw fail("parent_task_required", "Delegation must originate from an active parent task.");
      const agentId = record(input.agentId, "target_agent_id", 80);
      if (!["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(agentId) || agentId === context.agentId) {
        throw fail("delegation_target_invalid", "Delegated work must target a different executable finance specialist.");
      }
      const task = core.enqueueTask({
        missionId: context.missionId,
        parentTaskId: context.taskId,
        agentId,
        requestedByAgentId: context.agentId,
        taskType: record(input.taskType ?? "analysis", "task_type", 64),
        objective: record(input.objective, "task_objective", 500),
        priority: Number.isInteger(input.priority) ? input.priority : undefined,
        input: input.taskInput && typeof input.taskInput === "object" && !Array.isArray(input.taskInput) ? input.taskInput : {},
      });
      return {
        summary: "Requested a bounded child task from another specialist. The child is queued independently; its work is not complete until that specialist runs and submits a result.",
        result: {
          taskId: task.taskId, parentTaskId: task.parentTaskId, handoffMessageId: task.handoffMessageId ?? null,
          missionId: task.missionId, requestedByAgentId: task.requestedByAgentId,
          agentId: task.agentId, taskType: task.taskType, objective: task.objective,
          status: task.status, verificationStatus: task.verificationStatus,
        },
        evidenceFactIds: [],
      };
    },
    "agent.task.children.inspect": async (_input, context) => {
      validMissionContext(context);
      if (!["data-scout", "quant-strategist", "risk-auditor", "ux-intelligence"].includes(context.agentId)) {
        throw fail("specialist_delegation_only", "Only an executable finance specialist can inspect delegated work.", 403);
      }
      if (!context.taskId) throw fail("parent_task_required", "Child-task inspection must originate from a parent task.");
      const children = core.listChildTasks(context.taskId, context.agentId);
      return {
        summary: "Inspected child tasks delegated by the current parent. Only independently verified child artifacts are included; pending or failed outputs remain unavailable.",
        result: {
          parentTaskId: context.taskId,
          childCount: children.length,
          children: children.map(child => ({
            taskId: child.taskId, agentId: child.agentId, taskType: child.taskType,
            objective: child.objective, status: child.status,
            verificationStatus: child.verificationStatus, outputHash: child.outputHash,
            completedAt: child.completedAt,
            verifiedArtifact: child.verifiedArtifact ? {
              artifactId: child.verifiedArtifact.artifactId,
              artifactType: child.verifiedArtifact.artifactType,
              contentHash: child.verifiedArtifact.contentHash,
              summary: child.verifiedArtifact.content?.summary ?? null,
              evidenceFactIds: child.verifiedArtifact.content?.evidenceFactIds ?? [],
              calculationIds: child.verifiedArtifact.content?.calculationIds ?? [],
              createdAt: child.verifiedArtifact.createdAt,
            } : null,
          })),
        },
        evidenceFactIds: [],
      };
    },
    "news.source.triage": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "ux-intelligence") throw fail("news_intelligence_only", "Only UX Intelligence can use the finance-news triage capability.", 403);
      if (input.verifiedDataScoutTaskIds !== undefined) {
        if (input.sources !== undefined || input.newsArticles !== undefined
          || !Array.isArray(input.verifiedDataScoutTaskIds)
          || input.verifiedDataScoutTaskIds.length < 1 || input.verifiedDataScoutTaskIds.length > 3
          || input.verifiedDataScoutTaskIds.some(value => typeof value !== "string" || !value.trim())
          || new Set(input.verifiedDataScoutTaskIds).size !== input.verifiedDataScoutTaskIds.length) {
          throw fail("invalid_verified_data_scout_references",
            "Use one to three distinct verifiedDataScoutTaskIds only; do not mix delegated captures with user-supplied excerpts.");
        }
        const selectedTaskIds = input.verifiedDataScoutTaskIds.map(value => record(value, "data_scout_task_id", 100));
        const evidenceFacts = core.listEvidence(context.missionId);
        const sources = [];
        const verifiedChildren = [];
        for (const dataScoutTaskId of selectedTaskIds) {
          const verified = resolveRiskPassedDataScoutChild(core, context.taskId, context.missionId, dataScoutTaskId);
          verifiedChildren.push(verified);
          const factsById = new Map(evidenceFacts.map(fact => [fact.factId, fact]));
          for (const factId of verified.pageFactIds) {
            const fact = factsById.get(factId);
            let payload;
            try { payload = JSON.parse(fact.content); } catch { payload = null; }
            if (!isPlainObject(payload)) {
              throw fail("data_scout_page_capture_malformed", "A Risk-passed Data Scout page capture has no valid structured content.", 422);
            }
            const approved = allowedFinanceNewsUrl(fact.sourceLocation);
            const sourceIdentity = getFinanceSourceIdentityForUrl(fact.sourceLocation, "official");
            if (!approved || !sourceIdentity || approved.url !== fact.sourceLocation) {
              throw fail("data_scout_source_not_allowed", "A Data Scout page capture no longer matches the official finance-source allowlist.", 403);
            }
            sources.push({
              sourceName: sourceIdentity.canonicalName,
              sourceCategory: approved.category,
              title: record(payload.title, "source_title", 240),
              claim: record(fact.claim, "source_claim", 500),
              sourceLocation: approved.url,
              excerpt: record(payload.excerpt, "source_excerpt", 3500),
              publicationDate: typeof payload.publicationDate === "string" ? payload.publicationDate : null,
              publicationDateStatus: typeof payload.publicationDateStatus === "string" ? payload.publicationDateStatus : "not_extracted",
              publicationDateSource: typeof payload.publicationDateSource === "string" ? payload.publicationDateSource : null,
              eventDate: typeof payload.eventDate === "string" ? payload.eventDate : null,
              retrievedAtUtc: fact.retrievedAtUtc,
              publisherDeclaredAuthors: Array.isArray(payload.publisherDeclaredAuthors)
                ? payload.publisherDeclaredAuthors.filter(value => typeof value === "string").slice(0, 5)
                : [],
              publisherDeclaredName: typeof payload.publisherDeclaredName === "string" ? payload.publisherDeclaredName : null,
              publisherAttributionStatus: payload.publisherAttributionStatus === "self_declared_unverified"
                ? "self_declared_unverified" : "not_reported",
              publisherAuthenticityStatus: "not_authenticated",
              evidenceFactId: fact.factId,
              dataScoutTaskId,
              dataScoutArtifactId: verified.targetArtifact.artifactId,
              dataScoutArtifactHash: verified.targetArtifact.contentHash,
              dataScoutVerificationId: verified.receipt.verificationId,
              dataScoutReviewerTaskId: verified.receipt.reviewerTaskId,
              dataScoutReviewerRunId: verified.receipt.reviewerRunId,
              dataScoutReviewerInvocationId: verified.receipt.reviewerInvocationId,
              verificationStatus: "risk_reviewed_integrity_only",
            });
            if (sources.length > 5) {
              throw fail("too_many_verified_news_sources", "UX Intelligence may consume no more than five verified official-page captures per task.", 422);
            }
          }
        }
        if (sources.length === 0) {
          throw fail("no_risk_verified_page_captures",
            "The selected Data Scout child tasks have no Risk-passed official-page captures. Search leads and user-supplied excerpts cannot be promoted to verified page evidence.", 422);
        }
        const pageFactIds = sources.map(source => source.evidenceFactId);
        const dataScoutTaskIds = selectedTaskIds;
        return {
          summary: "UX Intelligence assembled a finance-news source brief from " + sources.length
            + " original official-page capture(s) produced by Data Scout and checked by its independent Risk Auditor. No evidence was re-recorded and no network retrieval was performed by UX Intelligence.",
          result: {
            status: "triaged",
            sourceMode: "risk_verified_data_scout",
            verificationStatus: "risk_reviewed_integrity_only",
            sourceCount: sources.length,
            sources,
            dataScoutTaskIds,
            sourceCapturePerformedBy: "data-scout",
            independentCorroborationPerformed: false,
            remoteFetchPerformed: true,
            uxRemoteFetchPerformed: false,
            claimTruthStatus: "not_assessed",
            sourceIndependenceStatus: "not_assessed",
            publisherAuthenticityStatus: "not_authenticated",
            eventDateSemanticsStatus: "not_classified",
          },
          evidenceFactIds: pageFactIds,
        };
      }

      const rawSources = Array.isArray(input.sources) ? input.sources
        : Array.isArray(input.newsArticles) ? input.newsArticles : [];
      if (!rawSources.length || rawSources.length > 5) {
        throw fail("invalid_news_sources", "Provide between one and five user-supplied news or official-source captures.");
      }
      const captured = [];
      for (const [index, raw] of rawSources.entries()) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          throw fail("invalid_news_source", "News source " + (index + 1) + " must be an object.");
        }
        const sourceName = record(raw.sourceName ?? raw.publisher, "publisher", 120);
        const title = record(raw.title, "source_title", 240);
        const approved = allowedFinanceNewsUrl(raw.sourceLocation ?? raw.url);
        const excerpt = record(raw.content ?? raw.excerpt, "source_excerpt", 3500);
        const claim = typeof raw.claim === "string" && raw.claim.trim()
          ? record(raw.claim, "source_claim", 500) : "Unverified user-supplied news capture: " + title;
        const publicationDate = typeof raw.publicationDate === "string" && raw.publicationDate.trim()
          ? record(raw.publicationDate, "publication_date", 80) : null;
        const eventDate = typeof raw.eventDate === "string" && raw.eventDate.trim()
          ? record(raw.eventDate, "event_date", 80) : null;
        const retrievedInput = record(raw.retrievedAtUtc, "retrieved_at_utc", 64);
        if (!/Z$/.test(retrievedInput) || !Number.isFinite(Date.parse(retrievedInput))) {
          throw fail("invalid_news_retrieval_time", "News capture retrieval time must be an explicit valid UTC timestamp ending in Z.");
        }
        const retrievedAtUtc = new Date(retrievedInput).toISOString();
        const ttlSeconds = raw.ttlSeconds === undefined ? 3600 : raw.ttlSeconds;
        if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 86400) {
          throw fail("invalid_news_ttl", "News evidence TTL must be an integer from 60 to 86,400 seconds.");
        }
        const evidence = storeEvidence(core, context, {
          claim,
          sourceLocation: approved.url,
          retrievedAtUtc,
          ttlSeconds,
          content: JSON.stringify({
            sourceName, sourceCategory: approved.category, title, excerpt,
            publicationDate, eventDate, retrievedAtUtc,
            verificationStatus: "unverified_user_supplied_capture",
            independentCorroborationPerformed: false,
          }),
        });
        captured.push({
          sourceName, sourceCategory: approved.category, title, claim, sourceLocation: approved.url,
          publicationDate, eventDate, retrievedAtUtc, evidenceFactId: evidence.factId,
          verificationStatus: "unverified_user_supplied_capture",
        });
      }
      return {
        summary: "Triaged " + captured.length + " user-supplied financial news capture(s). Publisher provenance and publication, event and ingestion timestamps were preserved; no remote fetch or independent corroboration was performed.",
        result: {
          status: "triaged",
          verificationStatus: "unverified_user_supplied_capture",
          sourceCount: captured.length,
          sources: captured,
          independentCorroborationPerformed: false,
          remoteFetchPerformed: false,
        },
        evidenceFactIds: captured.map((item) => item.evidenceFactId),
      };
    },
    "ux.observation.review": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "ux-intelligence") {
        throw fail("ux_agent_only", "Only UX Intelligence can triage first-party financial-product UX observations.", 403);
      }
      if (context.taskType === "first_party_experience_review") {
        if (Object.keys(input).length !== 1 || typeof input.observationHash !== "string"
          || input.observationHash !== context.taskInput?.observationHash
          || !/^sha256:[a-f0-9]{64}$/.test(input.observationHash)) {
          throw fail("ux_observation_hash_mismatch", "UX Intelligence must review only the observation hash bound to this owner-approved task.", 403);
        }
        const ephemeralEntry = ephemeralUxObservations.get(context.taskId);
        const rawObservation = typeof ephemeralEntry?.observation === "string" ? ephemeralEntry.observation : null;
        const currentTime = now().getTime();
        if (!rawObservation || !Number.isFinite(ephemeralEntry?.expiresAt) || ephemeralEntry.expiresAt <= currentTime) {
          ephemeralUxObservations.delete(context.taskId);
          throw fail("ux_observation_expired", "The raw UX observation is no longer available in process memory. The owner must resubmit it through native approval before this exact task can resume.", 409);
        }
        let review;
        try {
          const normalized = normalizeFirstPartyExperienceObservation(rawObservation);
          if (hashFirstPartyExperienceObservation(normalized) !== input.observationHash) {
            throw fail("ux_observation_hash_mismatch", "The in-memory UX observation does not match the approved observation hash.", 409);
          }
          review = buildFirstPartyExperienceCoverageIndex(normalized, { now });
        } catch (error) {
          if (error?.code) throw error;
          throw fail("invalid_ux_observation", "The owner-supplied first-party observation failed validation.");
        }
        return {
          summary: "Created a deterministic six-dimension coverage index from the exact owner-approved observation. Raw text was processed in memory only and is not included in persisted records.",
          result: review,
          evidenceFactIds: [],
        };
      }
      if (!Array.isArray(input.observations) || input.observations.length < 1 || input.observations.length > 5) {
        throw fail("invalid_ux_observations", "Provide between one and five owner-supplied UX observations.");
      }
      const seen = new Set();
      const receivedAtUtc = now().toISOString();
      const reviewed = [];
      for (const [index, raw] of input.observations.entries()) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          throw fail("invalid_ux_observation", "UX observation " + (index + 1) + " must be an object.");
        }
        const observationId = record(raw.observationId, "observation_id", 80);
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(observationId)) {
          throw fail("invalid_ux_observation_id", "UX observation IDs may contain only letters, digits, underscores and hyphens.");
        }
        if (seen.has(observationId)) throw fail("duplicate_ux_observation", "UX observation IDs must be unique within one review.");
        seen.add(observationId);
        const route = record(raw.route, "route", 180);
        const area = record(raw.area, "ux_area", 32);
        if (!Object.hasOwn(UX_REVIEW_GUIDANCE, area)) throw fail("invalid_ux_area", "The UX observation area is not supported.");
        const description = record(raw.description, "ux_description", 600);
        const severity = record(raw.severity, "reported_severity", 16);
        if (!["low", "medium", "high", "critical"].includes(severity)) {
          throw fail("invalid_ux_severity", "Reported severity must be low, medium, high or critical.");
        }
        const viewport = raw.viewport === undefined ? null : record(raw.viewport, "viewport", 32);
        const reproductionSteps = raw.reproductionSteps === undefined
          ? null : record(raw.reproductionSteps, "reproduction_steps", 600);
        const evidence = core.recordEvidence({
          agentId: context.agentId,
          missionId: context.missionId,
          domain: "user_feedback",
          claim: "User-supplied UX observation (" + area + "): " + description,
          sourceLocation: "user-supplied://ux-observation/" + observationId,
          retrievedAtUtc: receivedAtUtc,
          ttlSeconds: 2_592_000,
          content: JSON.stringify({
            observationId, route, area, description, reportedSeverity: severity,
            viewport, reproductionSteps, receivedAtUtc,
            evidenceBoundary: "owner_supplied_observation_not_independently_reproduced",
          }),
        });
        reviewed.push({
          observationId, route, area, description, reportedSeverity: severity,
          viewport, reproductionSteps,
          reviewGuidance: UX_REVIEW_GUIDANCE[area],
          status: "needs_reproduction",
          evidenceFactId: evidence.factId,
        });
      }
      return {
        summary: "Triaged " + reviewed.length + " owner-supplied UX observation(s) against the fixed first-party product checklist. No live page, DOM, telemetry or customer record was inspected; observations still require reproduction.",
        result: {
          status: "triaged",
          observations: reviewed,
          liveSiteInspected: false,
          telemetryAccessed: false,
          customerRecordsAccessed: false,
          independentVerificationPerformed: false,
          evidenceBoundary: "owner_supplied_observations_only",
        },
        evidenceFactIds: reviewed.map(item => item.evidenceFactId),
      };
    },
    "ux.telemetry.read": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "ux-intelligence") throw fail("ux_agent_only", "Only UX Intelligence can read first-party site telemetry.", 403);
      const route = typeof input.route === "string" && input.route.trim() ? record(input.route, "route", 180) : null;
      if (typeof readTelemetry !== "function") {
        return {
          summary: "First-party telemetry is not configured in this local runtime. No LCP, INP, latency or error-rate value was invented.",
          result: { available: false, status: "not_configured", route, requiredIntegration: "A privacy-safe first-party telemetry reader must be injected before this tool can return metrics." },
          evidenceFactIds: [],
        };
      }
      const payload = objectPayload(await readTelemetry({ route, missionId: context.missionId }), "telemetry_result", 8000);
      return { summary: "Retrieved privacy-safe first-party route telemetry.", result: payload, evidenceFactIds: [] };
    },
    "ux.feedback.aggregate": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "ux-intelligence") throw fail("ux_agent_only", "Only UX Intelligence can aggregate first-party website feedback.", 403);
      const route = typeof input.route === "string" && input.route.trim() ? record(input.route, "route", 180) : null;
      if (typeof aggregateFeedback !== "function") {
        return {
          summary: "First-party feedback aggregation is not configured in this local runtime. No customer counts or issue clusters were invented.",
          result: { available: false, status: "not_configured", route, requiredIntegration: "A privacy-safe aggregate feedback reader must be injected before this tool can return issue clusters." },
          evidenceFactIds: [],
        };
      }
      const payload = objectPayload(await aggregateFeedback({ route, missionId: context.missionId }), "feedback_result", 8000);
      return { summary: "Retrieved privacy-safe aggregate customer feedback.", result: payload, evidenceFactIds: [] };
    },
    "finance.public_search": async (input, context) => {
      validMissionContext(context);
      const query = record(input.query, "query", 220);
      financeScope(context, query);
      const limit = Math.min(5, Math.max(1, Math.floor(finite(input.limit ?? 5, "result_limit", { min: 1, max: 5 }))));
      const result = await webSearch.search(query, { timeRange: input.timeRange });
      const eligibleResults = result.results.filter(item => isAllowedOfficialUrl(item.url));
      const excludedNonOfficialResults = result.results.length - eligibleResults.length;
      const searchSources = Array.isArray(result.searchSources) ? result.searchSources.slice(0, 8).map(source => ({
        name: record(source.name, "search_source_name", 120),
        type: record(source.type, "search_source_type", 64),
        status: ["ok", "no_results", "unavailable"].includes(source.status) ? source.status : "unavailable",
        resultCount: Number.isSafeInteger(source.resultCount) && source.resultCount >= 0 ? Math.min(source.resultCount, 100) : 0,
      })) : [];
      const searchSourceCount = Number.isSafeInteger(result.searchSourceCount) && result.searchSourceCount >= 0
        ? Math.min(result.searchSourceCount, 8)
        : (searchSources.length || (result.searchNode ? 1 : 0));
      const items = [];
      for (const item of eligibleResults.slice(0, limit)) {
        const retrievedAt = item.retrievedAt ?? result.retrievedAt ?? now().toISOString();
        const searchProviders = Array.isArray(item.searchProviders)
          ? item.searchProviders.slice(0, 8).map(source => record(source, "search_provider", 120))
          : [];
        const searchProviderCount = searchProviders.length || 1;
        const fact = storeEvidence(core, context, {
          claim: "Unverified public search lead: " + record(item.title, "source_title", 240),
          sourceLocation: item.url,
          retrievedAtUtc: retrievedAt,
          ttlSeconds: 3600,
          content: JSON.stringify({
            title: item.title, snippet: item.snippet, searchEngine: item.engine,
            searchProviders, searchProviderCount,
            sourceUrl: item.url, retrievedAtUtc: retrievedAt,
            publishedDate: item.publishedDate ?? null,
            publicationDateStatus: item.publicationDateStatus ?? "not_provided",
            evidenceStatus: "unverified_search_lead",
            provider: result.provider, searchNode: result.searchNode, retrievedAt,
          }),
        });
        items.push({
          title: item.title, url: item.url, snippet: item.snippet,
          searchProviders, searchProviderCount,
          publishedDate: item.publishedDate ?? null,
          publicationDateStatus: item.publicationDateStatus ?? "not_provided",
          retrievedAtUtc: retrievedAt, evidenceFactId: fact.factId,
          evidenceStatus: "unverified_search_lead",
        });
      }
      return {
        summary: "Public search returned " + items.length + " unverified official-domain leads from " + searchSourceCount + " successful search source(s); " + excludedNonOfficialResults + " non-allowlisted results were discarded. Search-provider overlap is coverage metadata, not independent corroboration. Original pages must be reviewed before relying on claims.",
        result: {
          query, provider: result.provider, searchNode: result.searchNode,
          searchStrategy: result.searchStrategy ?? "legacy_single_source_search",
          searchSources, searchSourceCount,
          retrievedAt: result.retrievedAt, newsOnlyFallback: result.newsOnlyFallback,
          excludedNonOfficialResults, results: items,
        },
        evidenceFactIds: items.map(item => item.evidenceFactId),
      };
    },

    "finance.source_fetch": async (input, context) => {
      validMissionContext(context);
      financeScope(context, input.url);
      const source = await fetchOfficialSource(fetchImpl, input.url);
      const fact = storeEvidence(core, context, {
        claim: "Official-source page retrieved: " + source.title,
        sourceLocation: source.url,
        retrievedAtUtc: source.retrievedAt,
        ttlSeconds: 86400,
        content: JSON.stringify({
          title: source.title, contentType: source.contentType,
          sourceUrl: source.url, retrievedAtUtc: source.retrievedAt,
          excerpt: source.text, extraction: "bounded_plain_text",
          publicationDate: source.publicationDate ?? null,
          publicationDateStatus: source.publicationDateStatus ?? "not_extracted",
          publicationDateSource: source.publicationDateSource ?? null,
          publisherDeclaredAuthors: source.publisherDeclaredAuthors ?? [],
          publisherDeclaredName: source.publisherDeclaredName ?? null,
          publisherAttributionStatus: source.publisherAttributionStatus ?? "not_reported",
          evidenceStatus: "official_domain_source_retrieved_but_claims_not_independently_verified",
        }),
      });
      return {
        summary: "Retrieved a readable page from an allowlisted official finance domain. Publisher-declared authorship metadata is preserved as unverified; author identity, publication dates and individual claims are not authenticated or independently verified.",
        result: {
          title: source.title, sourceUrl: source.url, retrievedAtUtc: source.retrievedAt,
          excerpt: source.text, publicationDate: source.publicationDate ?? null,
          publicationDateStatus: source.publicationDateStatus ?? "not_extracted",
          publicationDateSource: source.publicationDateSource ?? null,
          publisherDeclaredAuthors: source.publisherDeclaredAuthors ?? [],
          publisherDeclaredName: source.publisherDeclaredName ?? null,
          publisherAttributionStatus: source.publisherAttributionStatus ?? "not_reported",
          evidenceFactId: fact.factId,
        },
        evidenceFactIds: [fact.factId],
      };
    },

    "finance.evidence.record": async (input, context) => {
      validMissionContext(context);
      const factId = record(input.factId, "fact_id", 100);
      const note = record(input.note, "evidence_note", 1200);
      const fact = core.listEvidence(context.missionId).find(item => item.factId === factId);
      if (!fact) throw fail("evidence_not_found", "Evidence annotation must reference an existing fact in this mission.", 404);
      const memory = core.recordMemory({
        agentId: context.agentId, memoryType: "working_note",
        title: "Evidence annotation: " + factId,
        content: note + "\nReferenced evidence: " + factId + "\nSource: " + fact.sourceLocation,
        evidenceIds: [factId],
      });
      return {
        summary: "Saved an internal agent note linked to an existing evidence fact; the note is not itself verified evidence.",
        result: { memoryId: memory.memoryId, factId, noteClassification: "internal_unverified_note" },
        evidenceFactIds: [factId],
      };
    },

    "quant.decimal.calculate": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "quant-strategist") throw fail("quant_strategist_only", "Only Quant Strategist can use the deterministic calculator.", 403);
      enforceQuantitativeHandoffInput(input, context, "quant.decimal.calculate");
      const result = calculateDeterministicFinance(input);
      const calculation = core.recordQuantCalculation({
        agentId: context.agentId, missionId: context.missionId, taskId: context.taskId,
        operation: result.operation, formula: result.formula, inputs: input, result,
      });
      return {
        summary: "Completed a deterministic financial calculation and stored its reproducible calc_id, inputs, formula and output hash.",
        result: { ...result, calcId: calculation.calcId, inputHash: calculation.inputHash, resultHash: calculation.resultHash },
        calcId: calculation.calcId, calcIds: [calculation.calcId], evidenceFactIds: [],
      };
    },

    "quant.scenario.create": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "quant-strategist") throw fail("quant_strategist_only", "Only Quant Strategist can create scenario calculations.", 403);
      enforceQuantitativeHandoffInput(input, context, "quant.scenario.create");
      let sourceCandidateBinding = null;
      let evidenceFactIds = [];
      if (context.taskInput?.sourceCandidate) {
        const resolved = resolveRiskPassedDataScoutCandidate(
          core, context.missionId, context.taskInput.targetTaskId, context.taskInput.sourceCandidate,
        );
        if (input.baseValue !== resolved.baseValue) {
          throw fail("quant_source_base_value_mismatch", "The scenario base value must equal the exact selected Risk-reviewed candidate value.", 403);
        }
        sourceCandidateBinding = {
          candidateId: resolved.candidateId,
          sourceFactId: resolved.sourceFactId,
          baseValue: resolved.baseValue,
          unitKey: resolved.unitKey,
          metricKey: resolved.metricKey,
          entityKey: resolved.entityKey,
          reportingPeriodKey: resolved.reportingPeriodKey,
          candidateStatus: "candidate_unverified",
          claimTruthStatus: "not_assessed",
          sourceIndependenceStatus: "not_assessed",
          interpretation: "illustrative_sensitivity_not_forecast",
        };
        evidenceFactIds = [resolved.sourceFactId];
      }
      const result = createScenario(input);
      const calculation = core.recordQuantCalculation({
        agentId: context.agentId, missionId: context.missionId, taskId: context.taskId,
        operation: "scenario_sensitivity", formula: "baseValue * (1 + changePercent / 100) for each supplied case",
        inputs: input, result,
      });
      return {
        summary: sourceCandidateBinding
          ? "Created a hypothetical sensitivity from the exact numeric value in a Risk-reviewed but still unverified official-source candidate. The source fact was attached to the Quant artifact; the result is not a forecast."
          : "Created hypothetical sensitivity cases and stored the assumptions, scenario outputs and hashes under a calc_id.",
        result: {
          ...result, calcId: calculation.calcId, inputHash: calculation.inputHash,
          resultHash: calculation.resultHash,
          ...(sourceCandidateBinding ? { sourceCandidateBinding } : {}),
        },
        calcId: calculation.calcId, calcIds: [calculation.calcId], evidenceFactIds,
      };
    },

    "risk.artifact.verify": async (input, context) => {
      validMissionContext(context);
      if (context.agentId !== "risk-auditor") throw fail("risk_auditor_only", "Only the Risk Auditor can use this independent artifact verifier.", 403);
      const targetTaskId = record(input.targetTaskId, "target_task_id", 100);
      if (targetTaskId === context.taskId) throw fail("self_verification_forbidden", "Risk Auditor cannot verify its own review task.", 403);
      const mission = core.getMission(context.missionId);
      const task = mission.tasks.find(item => item.taskId === targetTaskId);
      if (!task) throw fail("artifact_task_not_found", "The target task must belong to this mission.", 404);
      if (task.agentId === "risk-auditor") throw fail("self_verification_forbidden", "Risk Auditor cannot review another Risk Auditor task in this workflow.", 403);
      const artifacts = core.listArtifacts(context.missionId).filter(item => item.taskId === targetTaskId);
      const artifact = artifacts[0] ?? null;
      const factIds = artifact && Array.isArray(artifact.content?.evidenceFactIds) ? artifact.content.evidenceFactIds : [];
      const calcIds = artifact && Array.isArray(artifact.content?.calculationIds) ? artifact.content.calculationIds : [];
      const knownIds = new Set(core.listEvidence(context.missionId).map(item => item.factId));
      const evidenceLinksExist = factIds.every(id => knownIds.has(id));
      const calculations = core.listQuantCalculations(context.missionId);
      const calculationsById = new Map(calculations.map(item => [item.calcId, item]));
      const linkedCalculations = calcIds.map(id => calculationsById.get(id)).filter(Boolean);
      const calculationLinksExist = linkedCalculations.length === calcIds.length;
      const calculationHashesMatch = linkedCalculations.every(item =>
        verifyStoredHash(item.inputs, item.inputHash) && verifyStoredHash(item.result, item.resultHash));
      const calculationReviews = linkedCalculations.map(independentCalculationCheck);
      const independentRecalculationsPass = calculationLinksExist && calculationReviews.every(item => item.passed);
      const targetRunId = typeof artifact?.content?.runId === "string" ? artifact.content.runId : null;
      const targetRun = targetRunId
        ? core.listRuns({ taskId: targetTaskId, limit: 20 }).find(item => item.runId === targetRunId)
        : null;
      const isDataScoutBenchmarkTask = task.agentId === "data-scout"
        && task.taskType === "finance_research"
        && task.input?.taskPurpose === "model_task_benchmark";
      const dataScoutBenchmarkArtifactReview = isDataScoutBenchmarkTask
        ? reviewDataScoutStandardBenchmarkArtifact(artifact?.content)
        : null;
      const benchmarkTaskIdentityMatches = !isDataScoutBenchmarkTask || Boolean(
        artifact?.content?.artifactType === "data_scout_standard_task_benchmark"
        && artifact.content.taskPurpose === task.input.taskPurpose
        && artifact.content.suiteId === task.input.benchmarkSuiteId
        && artifact.content.suiteVersion === task.input.benchmarkSuiteVersion
        && artifact.content.modelName === task.input.modelName
        && artifact.content.modelDigest === task.input.modelDigest
        && artifact.content.syntheticDataOnly === true
        && task.input.syntheticDataOnly === true
        && artifact.content.toolExecutionPerformed === false
        && task.input.toolExecutionPerformed === false
        && artifact.content.liveSourcesRetrieved === false
        && task.input.liveSourcesRetrieved === false
        && targetRun?.taskId === task.taskId
        && targetRun?.agentId === "data-scout"
        && targetRun?.status === "completed"
      );
      const isDataScoutFinanceResearchTask = task.agentId === "data-scout"
        && task.taskType === "finance_research" && !isDataScoutBenchmarkTask;
      const isQuantitativeReviewTask = task.agentId === "quant-strategist" && task.taskType === "quantitative_review";
      const missionEvidence = core.listEvidence(context.missionId);
      const sourceEvidenceAssessment = isDataScoutFinanceResearchTask
        ? assessDataScoutSourceEvidence(factIds, missionEvidence)
        : null;
      const dataScoutFinancialClaimReview = isDataScoutFinanceResearchTask
        ? buildDataScoutFinancialClaimReview(sourceEvidenceAssessment, missionEvidence)
        : null;
      let quantSourceCandidateReview = null;
      let quantSourceCandidateBindingPassed = !isQuantitativeReviewTask || !task.input?.sourceCandidate;
      if (isQuantitativeReviewTask && task.input?.sourceCandidate) {
        try {
          const resolved = resolveRiskPassedDataScoutCandidate(
            core, context.missionId, task.input.targetTaskId, task.input.sourceCandidate,
          );
          const taskCalculations = linkedCalculations.filter(item => item.taskId === targetTaskId);
          const scenarioToolResults = (Array.isArray(artifact?.content?.toolResults) ? artifact.content.toolResults : [])
            .filter(item => item?.toolId === "quant.scenario.create");
          const outputBinding = scenarioToolResults.length === 1
            ? scenarioToolResults[0]?.result?.sourceCandidateBinding : null;
          quantSourceCandidateReview = {
            candidateId: resolved.candidateId,
            sourceFactId: resolved.sourceFactId,
            baseValue: resolved.baseValue,
            candidateStatus: resolved.candidateStatus,
            claimTruthStatus: resolved.claimTruthStatus,
            sourceIndependenceStatus: resolved.sourceIndependenceStatus,
            interpretation: "illustrative_sensitivity_not_forecast",
          };
          quantSourceCandidateBindingPassed = taskCalculations.length === 1
            && taskCalculations[0].operation === "scenario_sensitivity"
            && taskCalculations[0].inputs?.baseValue === resolved.baseValue
            && factIds.includes(resolved.sourceFactId)
            && scenarioToolResults.length === 1
            && outputBinding?.candidateId === resolved.candidateId
            && outputBinding?.sourceFactId === resolved.sourceFactId
            && outputBinding?.baseValue === resolved.baseValue
            && outputBinding?.candidateStatus === "candidate_unverified"
            && outputBinding?.claimTruthStatus === "not_assessed"
            && outputBinding?.sourceIndependenceStatus === "not_assessed"
            && outputBinding?.interpretation === "illustrative_sensitivity_not_forecast";
        } catch {
          quantSourceCandidateBindingPassed = false;
        }
      }
      const dataScoutClaimCandidateReviewBound = !isDataScoutFinanceResearchTask || Boolean(
        dataScoutFinancialClaimReview
        && dataScoutFinancialClaimReview.sourceCount === dataScoutFinancialClaimReview.sourceFactIds.length
        && dataScoutFinancialClaimReview.sourceFactIds.every(factId => factIds.includes(factId))
        && dataScoutFinancialClaimReview.candidates.every(candidate =>
          candidate.status === "candidate_unverified"
          && Number.isInteger(candidate.sourceIndex)
          && candidate.sourceIndex >= 0
          && candidate.sourceIndex < dataScoutFinancialClaimReview.sourceFactIds.length)
        && dataScoutFinancialClaimReview.claimTruthStatus === "not_assessed"
        && dataScoutFinancialClaimReview.sourceIndependenceStatus === "not_assessed"
        && dataScoutFinancialClaimReview.crossSourceConflicts === "not_assessed"
      );
      const isUxNewsResearchTask = task.agentId === "ux-intelligence" && task.taskType === "news_research";
      const uxNewsToolResults = (Array.isArray(artifact?.content?.toolResults) ? artifact.content.toolResults : [])
        .filter(item => item?.toolId === "news.source.triage");
      const uxNewsToolResult = isUxNewsResearchTask && uxNewsToolResults.length === 1
        ? uxNewsToolResults[0] : null;
      const uxNewsSourceAssessment = isUxNewsResearchTask
        ? assessUxNewsSourceEvidence(core, task, factIds, missionEvidence, uxNewsToolResult)
        : null;
      const uxNewsToolInvocationBound = !isUxNewsResearchTask || Boolean(
        uxNewsToolResults.length === 1
        && verifyUxNewsToolInvocationReceipt(core, task, targetRunId, uxNewsToolResult, uxNewsSourceAssessment)
      );
      const isUxObservationTask = task.agentId === "ux-intelligence"
        && task.taskType === "first_party_experience_review";
      const uxToolResults = (Array.isArray(artifact?.content?.toolResults) ? artifact.content.toolResults : [])
        .filter(item => item?.toolId === "ux.observation.review");
      const uxReview = uxToolResults.length === 1 ? uxToolResults[0]?.result : null;
      const uxValidation = isUxObservationTask
        ? validateFirstPartyExperienceCoverageIndex(uxReview, task.input?.observationHash)
        : null;
      const uxObservationHashBound = !isUxObservationTask
        || uxValidation.checks.reviewTypeMatches && uxValidation.checks.observationHashMatches;
      const uxDimensionSetComplete = !isUxObservationTask
        || uxToolResults.length === 1 && uxValidation.checks.generatedAtValid
          && uxValidation.checks.characterCountValid && uxValidation.checks.dimensionSetComplete;
      const uxRawTextExcluded = !isUxObservationTask
        || uxValidation.checks.fixedCaveatsMatch && uxValidation.checks.noUnexpectedFields;
      const checks = {
        taskCompleted: task.status === "completed",
        artifactHashMatchesTask: Boolean(targetRunId && artifact && artifact.contentHash && artifact.contentHash === task.outputHash),
        evidenceLinksExist,
        calculationLinksExist,
        calculationHashesMatch,
        independentRecalculationsPass,
        dataScoutSourceEvidenceIntegrity: !isDataScoutFinanceResearchTask || sourceEvidenceAssessment.passed,
        dataScoutClaimCandidateReviewBound,
        dataScoutBenchmarkArtifactIntegrity: !isDataScoutBenchmarkTask || dataScoutBenchmarkArtifactReview.passed,
        benchmarkTaskIdentityMatches,
        quantSourceCandidateBinding: quantSourceCandidateBindingPassed,
        uxObservationHashBound,
        uxDimensionSetComplete,
        uxRawTextExcluded,
        uxNewsSourceEvidenceIntegrity: !isUxNewsResearchTask || uxNewsSourceAssessment.passed,
        uxNewsToolInvocationBound,
      };
      const passed = Object.values(checks).every(Boolean);
      const shouldRecordVerification = task.status === "completed" && task.verificationStatus === "pending" && Boolean(artifact);
      const verificationReason = passed
        ? isUxObservationTask
          ? "UX artifact integrity passed: the observation hash is task-bound; the timestamp, character-count range, ordered dimensions, fixed labels/prompts and caveats match the registered schema; no extra raw-text fields are present. This does not verify the semantic accuracy of the coverage labels or establish usability/accessibility conformance."
          : isUxNewsResearchTask
            ? uxNewsSourceAssessment.sourceMode === "risk_verified_data_scout"
              ? "UX Intelligence consumed " + uxNewsSourceAssessment.sourceCount + " original official-page capture(s) from its own Data Scout child task(s). The exact child artifact, latest invocation-bound Risk receipt, reviewer task/run/invocation, source hashes, official allowlist, freshness and publication/retrieval metadata passed. Data Scout performed the page retrieval; UX performed no network fetch and did not duplicate evidence. Claim truth, publisher authenticity, source independence, reuse rights and event-date semantics remain unassessed."
              : "UX Intelligence news-capture integrity passed for " + uxNewsSourceAssessment.sourceCount + " user-supplied source(s): the allowlisted URL, exact evidence content hashes, owning task/tool invocation, freshness, publisher label and publication/event/retrieval field lineage passed. No remote fetch or independent corroboration was performed. Claim truth, publisher identity, source independence and event-date semantics remain unassessed."
            : isDataScoutBenchmarkTask
            ? "Risk Auditor independently replayed the registered synthetic Data Scout benchmark cases and verified the exact task, suite, model digest, persisted artifact and deterministic scores. This does not establish live-source quality or model accuracy."
            : isDataScoutFinanceResearchTask
              ? "Data Scout integrity passed for " + sourceEvidenceAssessment.sourceFactCount + " source record(s): content hashes, URL/timestamp binding, ownership, allowlist and freshness passed. Risk extracted " + dataScoutFinancialClaimReview.candidateCount + " unverified numeric candidate(s) from " + dataScoutFinancialClaimReview.sourceCount + " official page(s). Candidate comparisons are not verified; claim truth, source independence and conflicts remain unassessed."
              : "Integrity checks passed against the exact completed target run, persisted artifact and mission evidence/calculation records. Factual truth and forecast quality are not established."
        : "Integrity checks failed: " + Object.entries(checks).filter(([, value]) => !value).map(([key]) => key).join(", ");
      return {
        summary: passed
          ? isUxObservationTask
            ? "UX artifact structure and observation-hash lineage passed. The review only indexes topics mentioned in owner-supplied text; it is not an independent semantic review, live-site inspection or conformance test."
            : isUxNewsResearchTask
              ? uxNewsSourceAssessment.sourceMode === "risk_verified_data_scout"
                ? "UX Intelligence consumed Risk-reviewed Data Scout page captures with exact child receipt lineage. This establishes source/task integrity only; source claims remain unverified and were not independently corroborated."
                : "UX Intelligence source-capture integrity and invocation lineage passed; source claims remain unverified and were not independently corroborated."
              : isDataScoutBenchmarkTask
              ? "Risk independently replayed the five-case synthetic Data Scout benchmark artifact. The receipt verifies deterministic scoring and lineage only, not model factual accuracy or live research quality."
              : isDataScoutFinanceResearchTask
                ? "Data Scout source-capture integrity passed (" + sourceEvidenceAssessment.sourceCaptureStatus + "). Risk also extracted " + dataScoutFinancialClaimReview.candidateCount + " unverified numeric claim candidate(s) from " + dataScoutFinancialClaimReview.sourceCount + " official page capture(s). Candidate comparisons remain unverified; claim truth, source independence and cross-source conflicts are not assessed."
                : "Artifact integrity and evidence references passed. This does not independently prove the underlying claims are true."
          : "Artifact integrity review failed; a critical risk veto will be recorded after the reviewer invocation succeeds.",
        result: {
          targetTaskId, targetRunId, targetArtifactId: artifact?.artifactId ?? null,
          targetArtifactHash: artifact?.contentHash ?? null,
          checks, calculationReviews,
          ...(dataScoutBenchmarkArtifactReview ? { benchmarkArtifactReview: dataScoutBenchmarkArtifactReview } : {}),
          ...(sourceEvidenceAssessment ? { sourceEvidenceAssessment: compactDataScoutSourceEvidenceAssessment(sourceEvidenceAssessment) } : {}),
          ...(dataScoutFinancialClaimReview ? { dataScoutFinancialClaimReview: compactDataScoutFinancialClaimReview(dataScoutFinancialClaimReview) } : {}),
          ...(quantSourceCandidateReview ? { quantSourceCandidateReview } : {}),
          artifactBindingDetails: {
            targetRunBound: Boolean(targetRunId),
            artifactExists: Boolean(artifact),
            artifactHashMatchesTask: Boolean(artifact && artifact.contentHash && artifact.contentHash === task.outputHash),
          },
          ...(uxNewsSourceAssessment ? { uxNewsSourceAssessment } : {}),
          ...(isUxObservationTask ? {
            uxObservationCheckDetails: {
              observationHashBound: uxObservationHashBound,
              dimensionSetComplete: uxDimensionSetComplete,
              rawTextExcluded: uxRawTextExcluded,
            },
          } : {}),
          verificationPassed: passed,
          shouldRecordVerification, verificationReason,
          verificationStatus: task.verificationStatus,
        },
        evidenceFactIds: factIds.filter(id => knownIds.has(id)),
        calcIds: calcIds.filter(id => calculationsById.has(id)),
      };
    },
  };

  return Object.freeze(executors);
}

export const OFFICIAL_FINANCE_HOST_ALLOWLIST = OFFICIAL_FINANCE_HOSTS;
