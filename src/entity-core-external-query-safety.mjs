/**
 * Conservative preflight for text that Entity Core sends to third-party
 * research/search adapters. This is a narrow data-loss-prevention guard, not
 * a complete PII detector, consent mechanism, or legal compliance guarantee.
 *
 * Keep this module deterministic and side-effect free. Never include the
 * submitted query or matched text in errors, reasons, or telemetry.
 */

const PRIVATE_EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const CREDENTIAL_ASSIGNMENT = /\b(?:password|passcode|passphrase|pin|secret|api[\s_-]*key|access[\s_-]*token|refresh[\s_-]*token|private[\s_-]*key|authorization)\s*(?:is|:|=)\s*[^\s,;]{4,}/i;
const PRIVATE_KEY_BLOCK = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i;
const BEARER_CREDENTIAL = /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/i;
const KNOWN_TOKEN = /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/;

const PERSONAL_HEALTH = /(?:\b(?:my|our|my child has|my partner has)\b[\s\S]{0,100}\b(?:diagnos\w*|medical records?|health records?|prescription\w*|medication\w*|blood test\w*|lab results?|HIV|AIDS|cancer|diabetes|pregnan\w*|therapy|mental health|disability|symptoms?|treatment plan)\b|\b(?:i've been diagnosed with|i was diagnosed with|i take|i am taking)\b[\s\S]{0,80}\b(?:diagnos\w*|medical|health|prescription\w*|medication\w*|blood test\w*|lab results?|HIV|AIDS|cancer|diabetes|pregnan\w*|therapy|mental health|disability|symptoms?|treatment plan)\b|\bi have\s+(?:been diagnosed with\s+)?(?:diabetes|HIV|AIDS|cancer|asthma|epilepsy|heart disease|kidney disease|a medical condition)\b)/i;
const FIRST_PERSON_HEALTH_STATUS = /\b(?:i am|i'm|my child is|my partner is)\s+(?:currently\s+)?(?:a\s+)?(?:pregnant|diabetic|asthmatic|epileptic|HIV[- ]positive|cancer patient|disabled|depressed)\b/i;

const PERSONAL_MINOR_INFORMATION = /\b(?:my|our)\s+(?:child|son|daughter|ward|minor)\b|\b(?:my|our)\s+(?:[0-9]|1[0-2])\s*(?:-|\s)?year[- ]old\b/i;
const PERSONAL_SPECIAL_CATEGORY = /\b(?:my|our|personal)\s+(?:religion|religious beliefs?|faith|race|ethnicity|ethnic origin|sexual orientation|political opinions?|political views|party membership|trade union|union membership|biometric data|genetic data|fingerprint|DNA|immigration status)\b|\b(?:i identify as|i am|i\x27m)\s+(?:Hindu|Muslim|Christian|Jewish|Sikh|Buddhist|atheist|agnostic|gay|lesbian|bisexual|transgender|nonbinary)\b/i;
const PERSONAL_FINANCE = /\b(?:my|our|personal|household)\b[\s\S]{0,100}\b(?:bank account|account number|credit card|debit card|upi id|salary|income|net worth|assets|liabilities|debts?|debt balance|monthly expenses|wages|paycheck|tax return|tax records?|credit reports?|consumer reports?|loan statement|brokerage account|investment portfolio|retirement account|financial credentials?|bank statement)\b/i;
const PERSONAL_LOCATION_OR_CONTACT = /\b(?:my|our|personal|home)\s+(?:home\s+)?(?:street\s+)?(?:address|phone|mobile|cell number|contact number|date of birth|birth date)\s*(?:is|:|=)\s*[\w+.,#/-]{2,}/i;
const LABELED_PHONE_NUMBER = /\b(?:phone|mobile|cell|contact)\s*(?:number|no\.?)\s*(?:(?:is|:|=)\s*)?(?:\+?\d[\d\s().-]{7,}\d)\b/i;
const FIRST_PERSON_RESIDENTIAL_ADDRESS = /\b(?:i live|i reside|i stay)\s+(?:at|on)\s+(?:\d{1,6}\s+[\w'-]+|[\w'-]+\s+(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|drive|dr\.?|apartment|apt\.?|flat))\b/i;

const PERSONAL_ID_CONTEXT = /\b(?:my|our|personal)\s+(?:aadhaar|aadhar|uid|pan|passport|social security|national id|government id|voter id|driving licence|driver'?s license)\b/i;
const AADHAAR_NUMBER = /\b(?:aadhaar|aadhar|uid)\s*(?:number|no\.?|id)?\s*(?:(?:is|:|=)\s*)?[:#-]?\s*(?:\d[\s-]?){11}\d\b/i;
const PAN_NUMBER = /\bpan\s*(?:card|number|no\.?|id)?\s*(?:(?:is|:|=)\s*)?[:#-]?\s*[A-Z]{5}\d{4}[A-Z]\b/i;
const SOCIAL_SECURITY_NUMBER = /\b(?:social security|ssn)\s*(?:number|no\.?|#)?\s*(?:(?:is|:|=)\s*)?[:#-]?\s*\d{3}-?\d{2}-?\d{4}\b/i;
const PASSPORT_NUMBER = /\bpassport\s*(?:number|no\.?|#)?\s*(?:(?:is|:|=)\s*)?[:#-]?\s*[A-Z0-9]{6,12}\b/i;
const INDIAN_MOBILE_NUMBER = /\b(?:my|our|personal|home)\s+(?:phone|mobile|cell)(?:\s+number)?\s*(?:is|:|=)?\s*(?:\+91[\s-]?)?[6-9]\d{9}\b/i;
const UPI_IDENTIFIER = /\b[a-z0-9._-]{2,}@(upi|ybl|okaxis|okhdfcbank|okicici|oksbi|paytm)\b/i;

function luhnValid(value) {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

function containsPaymentCardNumber(value) {
  const candidates = value.match(/(?:\d[ -]?){13,19}/g) ?? [];
  return candidates.some(luhnValid);
}

function detectReasonCode(value) {
  if (PRIVATE_EMAIL.test(value)) return "email_address";
  if (PERSONAL_MINOR_INFORMATION.test(value)) return "personal_minor_information";
  if (PERSONAL_SPECIAL_CATEGORY.test(value)) return "personal_special_category_information";
  if (CREDENTIAL_ASSIGNMENT.test(value) || PRIVATE_KEY_BLOCK.test(value)
    || BEARER_CREDENTIAL.test(value) || KNOWN_TOKEN.test(value)) return "authentication_secret";
  if (containsPaymentCardNumber(value)) return "payment_card_number";
  if (AADHAAR_NUMBER.test(value) || PAN_NUMBER.test(value)
    || SOCIAL_SECURITY_NUMBER.test(value) || PASSPORT_NUMBER.test(value)
    || (PERSONAL_ID_CONTEXT.test(value) && /\b\d{5,}\b/.test(value))) return "government_identifier";
  if (INDIAN_MOBILE_NUMBER.test(value) || UPI_IDENTIFIER.test(value)
    || PERSONAL_LOCATION_OR_CONTACT.test(value) || LABELED_PHONE_NUMBER.test(value)
    || FIRST_PERSON_RESIDENTIAL_ADDRESS.test(value)) return "personal_contact_or_location";
  if (PERSONAL_HEALTH.test(value) || FIRST_PERSON_HEALTH_STATUS.test(value)) return "personal_health_information";
  if (PERSONAL_FINANCE.test(value)) return "personal_financial_information";
  return null;
}

/**
 * Inspect without returning the query, matched substring, or raw identifier.
 * reasonCode is suitable for a bounded diagnostic and is not user content.
 */
export function inspectEntityCoreExternalResearchQuery(value) {
  if (typeof value !== "string") {
    return Object.freeze({ allowed: false, reasonCode: "invalid_query" });
  }
  const reasonCode = detectReasonCode(value);
  return Object.freeze({
    allowed: reasonCode === null,
    reasonCode,
  });
}

/**
 * Refuse likely private data before any same-origin request can reach a
 * server-side third-party provider. Users can restate the research request
 * without the private value. This guard is intentionally not a promise that
 * every possible form of personal data will be detected.
 */
export function assertEntityCoreExternalResearchQuerySafe(value) {
  const inspection = inspectEntityCoreExternalResearchQuery(value);
  if (inspection.reasonCode === "invalid_query") {
    throw new TypeError("External research query must be text.");
  }
  if (!inspection.allowed) {
    const error = new Error(
      "This request appears to contain private personal or authentication information. "
      + "It was not sent to external research sources. Remove the private details or restate the request in general terms.",
    );
    error.code = "external_research_query_privacy_blocked";
    error.statusCode = 400;
    error.reasonCode = inspection.reasonCode;
    throw error;
  }
  return true;
}


const PERSONAL_HASHTAG_PREFIX = /^(my|our|personal|home)(?=(?:child|son|daughter|ward|minor|religion|religious|faith|race|ethnicity|ethnicorigin|sexualorientation|political|party|tradeunion|union|biometric|genetic|fingerprint|dna|immigrationstatus|diagnosis|medical|health|hiv|aids|cancer|diabetes|asthma|epilepsy|heartdisease|kidneydisease|pregnan|therapy|disability|symptom|treatmentplan|bankaccount|accountnumber|creditcard|debitcard|upiid|salary|taxreturn|taxrecord|creditreport|consumerreport|loanstatement|brokerage|investmentportfolio|retirementaccount|financialcredential|bankstatement|address|phone|mobile|cell|contactnumber|dateofbirth|birthdate|aadhaar|aadhar|uid|pan|passport|socialsecurity|ssn|nationalid|governmentid|voterid|drivinglicence|driverslicense))/i;

/**
 * Screen the separate Mastodon hashtag input as external research content.
 * Hashtags are compact tokens, so expand common separators/camel-case and
 * first-person prefixes before applying the shared privacy detector. Long
 * numeric runs and PAN-shaped tags are treated as likely identifiers even
 * when the user omitted an explanatory label.
 */
export function assertEntityCoreExternalResearchHashtagsSafe(value) {
  if (typeof value !== "string") {
    throw new TypeError("External research hashtags must be text.");
  }
  const tags = value.split(/[,\s]+/).map((item) => item.trim().replace(/^#+/, "")).filter(Boolean);
  const expanded = tags.map((tag) => {
    let text = tag
      .replace(/([A-Z]{2,})([a-z]{2,})/g, "$1 $2")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ");
    text = text.replace(PERSONAL_HASHTAG_PREFIX, "$1 ");
    return text;
  }).join(" ");
  assertEntityCoreExternalResearchQuerySafe(expanded);
  for (const tag of tags) {
    const panLikeValue = tag.match(/[A-Z]{5}\d{4}[A-Z]/i)?.[0];
    if (panLikeValue) {
      assertEntityCoreExternalResearchQuerySafe("my PAN number is " + panLikeValue);
    }
    const longNumericRun = tag.match(/\d{9,}/)?.[0];
    if (longNumericRun) {
      assertEntityCoreExternalResearchQuerySafe("my government id is " + longNumericRun);
    }
  }
  return true;
}
