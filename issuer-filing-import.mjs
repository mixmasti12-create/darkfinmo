import { parseCsv } from "./src/tabular-csv.js";

export const ISSUER_FILING_IMPORT_SCHEMA_VERSION = 1;
export const ISSUER_FILING_MAX_BYTES = 5 * 1024 * 1024;
export const ISSUER_FILING_MAX_FACTS = 20_000;

const EXCHANGES = new Map([
  ["nse-equity", "NSE"],
  ["bse-equity", "BSE"],
]);
const AUDIT_STATUSES = new Set(["audited", "unaudited", "limited_review", "unknown"]);
const BASIS_STATUSES = new Set(["standalone", "consolidated", "unknown"]);
const REVISION_STATUSES = new Set(["original", "revised"]);
const CSV_HEADERS = new Set([
  "concept", "value", "unit", "period_start", "period_end", "period_type",
  "context_id", "decimals", "dimensions", "label",
]);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function validDate(value, field) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw fail("invalid_filing_metadata", field + " must use YYYY-MM-DD.");
  }
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw fail("invalid_filing_metadata", field + " is not a real calendar date.");
  }
  return value;
}

function safeText(value, field, maxLength, required = false) {
  if (typeof value !== "string") {
    if (required) throw fail("invalid_filing_metadata", field + " is required.");
    return "";
  }
  const clean = value.trim();
  if ((required && !clean) || clean.length > maxLength || /[\u0000-\u001f\u007f]/.test(clean)) {
    throw fail("invalid_filing_metadata", field + " is missing or invalid.");
  }
  return clean;
}

function normalizeMetadata(input, fileName, fileBytes) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw fail("invalid_filing_metadata", "Issuer and filing details are required.");
  }
  const instrument = input.instrument;
  if (!instrument || typeof instrument !== "object") {
    throw fail("invalid_filing_instrument", "Resolve an NSE or BSE equity before importing a filing.");
  }
  const exchangeId = String(instrument.exchangeId ?? "").toLowerCase();
  if (!EXCHANGES.has(exchangeId)) {
    throw fail("unsupported_filing_exchange", "Issuer filing import supports NSE and BSE equities only.");
  }
  const symbol = safeText(instrument.symbol, "Instrument symbol", 40, true).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 .:_-]{0,39}$/.test(symbol)) {
    throw fail("invalid_filing_instrument", "The resolved instrument symbol is invalid.");
  }
  const companyName = safeText(instrument.name, "Company name", 160, true);
  const declaredCurrency = safeText(input.currency ?? instrument.currency ?? "", "Declared currency", 5, true).toUpperCase();
  if (!/^[A-Z]{3}$/.test(declaredCurrency)) {
    throw fail("invalid_filing_metadata", "Declared currency must be a three-letter code such as INR.");
  }

  const filingInput = input.filing;
  if (!filingInput || typeof filingInput !== "object") {
    throw fail("invalid_filing_metadata", "Filing source and reporting details are required.");
  }
  const sourceUrl = safeText(filingInput.sourceUrl, "Official filing source URL", 2048, true);
  let parsedUrl;
  try {
    parsedUrl = new URL(sourceUrl);
  } catch {
    throw fail("invalid_filing_metadata", "The filing source must be a valid HTTPS URL.");
  }
  if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
    throw fail("invalid_filing_metadata", "The filing source must be HTTPS and cannot contain embedded credentials.");
  }

  const filedAt = validDate(filingInput.filedAt, "Filing date");
  const reportingPeriodEnd = validDate(filingInput.reportingPeriodEnd, "Reporting period end");
  const revisionStatus = filingInput.revisionStatus;
  if (!REVISION_STATUSES.has(revisionStatus)) {
    throw fail("invalid_filing_metadata", "Select whether this is the original or a revised filing.");
  }
  const revisedAt = revisionStatus === "revised"
    ? validDate(filingInput.revisedAt, "Revision date")
    : null;
  if (revisionStatus === "revised" && revisedAt < filedAt) {
    throw fail("invalid_filing_metadata", "The revision date cannot be earlier than the filing date.");
  }
  const auditStatus = filingInput.auditStatus;
  if (!AUDIT_STATUSES.has(auditStatus)) {
    throw fail("invalid_filing_metadata", "Select an audit status.");
  }
  const statementBasis = filingInput.statementBasis;
  if (!BASIS_STATUSES.has(statementBasis)) {
    throw fail("invalid_filing_metadata", "Select standalone or consolidated reporting basis.");
  }
  if (input.reviewConfirmed !== true) {
    throw fail("filing_review_not_confirmed", "Confirm that the issuer, exchange, filing dates, audit status and statement basis match the original source.");
  }

  const cleanFileName = safeText(fileName, "Selected file name", 160, true);
  if (!Number.isInteger(fileBytes) || fileBytes < 1 || fileBytes > ISSUER_FILING_MAX_BYTES) {
    throw fail("filing_file_size_invalid", "The selected filing exceeds the 5 MiB local-import limit or is empty.");
  }

  return {
    instrument: {
      symbol,
      companyName,
      exchangeId,
      exchange: EXCHANGES.get(exchangeId),
      currency: declaredCurrency,
      identityStatus: "resolved_reference_catalog_not_independently_verified",
    },
    filing: {
      sourceUrl,
      filedAt,
      reportingPeriodEnd,
      revisionStatus,
      revisedAt,
      auditStatus,
      statementBasis,
      sourceFileName: cleanFileName,
      sourceFileBytes: fileBytes,
      sourceVerification: "user_supplied_unverified",
      rightsStatus: "user_supplied_rights_unverified",
    },
    reviewConfirmedByUser: true,
  };
}

function decodeXmlText(value) {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (whole, entity) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    const codePoint = entity.startsWith("#x")
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10);
    if (!Number.isInteger(codePoint) || codePoint < 1 || codePoint > 0x10ffff ||
        (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      throw fail("invalid_xbrl_xml", "The XBRL XML contains an invalid character reference.");
    }
    return String.fromCodePoint(codePoint);
  }).replace(/&[^;\s]{1,80};/g, () => {
    throw fail("unsupported_xml_entity", "The XBRL XML contains an entity other than the five predefined XML entities or numeric character references.");
  });
}

function parseAttributes(source) {
  const attrs = {};
  let offset = 0;
  while (offset < source.length) {
    while (/\s/.test(source[offset] ?? "")) offset += 1;
    if (offset >= source.length) break;
    const matcher = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/y;
    matcher.lastIndex = offset;
    const match = matcher.exec(source);
    if (!match) throw fail("invalid_xbrl_xml", "An XBRL XML element has malformed attributes.");
    if (Object.hasOwn(attrs, match[1])) throw fail("invalid_xbrl_xml", "An XBRL XML element repeats an attribute.");
    attrs[match[1]] = decodeXmlText(match[3] ?? match[4] ?? "");
    offset = matcher.lastIndex;
  }
  return attrs;
}

function parseXmlDocument(source) {
  if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(source)) {
    throw fail("unsafe_xbrl_xml", "DOCTYPE and custom XML entities are not accepted.");
  }
  const documentNode = { name: "#document", attributes: {}, text: "", children: [] };
  const stack = [documentNode];
  let index = 0;
  let nodeCount = 0;

  while (index < source.length) {
    if (source[index] !== "<") {
      const next = source.indexOf("<", index);
      const end = next < 0 ? source.length : next;
      stack[stack.length - 1].text += decodeXmlText(source.slice(index, end));
      index = end;
      continue;
    }
    if (source.startsWith("<!--", index)) {
      const end = source.indexOf("-->", index + 4);
      if (end < 0) throw fail("invalid_xbrl_xml", "The XBRL XML contains an unfinished comment.");
      index = end + 3;
      continue;
    }
    if (source.startsWith("<?", index)) {
      const end = source.indexOf("?>", index + 2);
      if (end < 0) throw fail("invalid_xbrl_xml", "The XBRL XML contains an unfinished processing instruction.");
      index = end + 2;
      continue;
    }
    if (source.startsWith("<![CDATA[", index)) {
      const end = source.indexOf("]]>", index + 9);
      if (end < 0) throw fail("invalid_xbrl_xml", "The XBRL XML contains unfinished CDATA.");
      stack[stack.length - 1].text += source.slice(index + 9, end);
      index = end + 3;
      continue;
    }
    if (source.startsWith("<!", index)) {
      throw fail("unsafe_xbrl_xml", "Unsupported XML declarations are not accepted in a local filing import.");
    }

    let end = index + 1;
    let quote = "";
    for (; end < source.length; end += 1) {
      const character = source[end];
      if (quote) {
        if (character === quote) quote = "";
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === ">") {
        break;
      }
    }
    if (end >= source.length || quote) throw fail("invalid_xbrl_xml", "The XBRL XML contains an unfinished element.");

    const raw = source.slice(index + 1, end).trim();
    index = end + 1;
    if (!raw) throw fail("invalid_xbrl_xml", "The XBRL XML contains an empty element.");

    if (raw.startsWith("/")) {
      const name = raw.slice(1).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name) || stack.length < 2 ||
          stack[stack.length - 1].name !== name) {
        throw fail("invalid_xbrl_xml", "The XBRL XML contains mismatched closing elements.");
      }
      stack.pop();
      continue;
    }

    const selfClosing = /\/$/.test(raw);
    const opening = selfClosing ? raw.slice(0, -1).trim() : raw;
    const tagMatch = /^([A-Za-z_][A-Za-z0-9_.:-]*)([\s\S]*)$/.exec(opening);
    if (!tagMatch) throw fail("invalid_xbrl_xml", "The XBRL XML contains an invalid element name.");
    const node = {
      name: tagMatch[1],
      attributes: parseAttributes(tagMatch[2]),
      text: "",
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    nodeCount += 1;
    if (nodeCount > 250_000) throw fail("xbrl_too_complex", "The XBRL XML contains too many elements for a local preview.");
    if (!selfClosing) {
      if (stack.length >= 128) throw fail("xbrl_nesting_too_deep", "The XBRL XML nesting exceeds the 128-level safety limit.");
      stack.push(node);
    }
  }

  if (stack.length !== 1 || documentNode.children.length !== 1) {
    throw fail("invalid_xbrl_xml", "The XBRL XML document is incomplete or has multiple root elements.");
  }
  return documentNode.children[0];
}

function localName(name) {
  const index = name.lastIndexOf(":");
  return index < 0 ? name : name.slice(index + 1);
}

function descendants(node, wanted) {
  const result = [];
  const visit = (current) => {
    for (const child of current.children) {
      if (localName(child.name).toLowerCase() === wanted.toLowerCase()) result.push(child);
      visit(child);
    }
  };
  visit(node);
  return result;
}

function nodeText(node) {
  return node.text + node.children.map(nodeText).join("");
}

function dateInPeriod(value, field) {
  return validDate(String(value ?? "").trim(), field);
}

function parseXbrlPeriods(root) {
  const contexts = new Map();
  const entityIdentifiers = new Set();
  for (const context of descendants(root, "context")) {
    const id = safeText(context.attributes.id, "XBRL context id", 120, true);
    if (contexts.has(id)) throw fail("duplicate_xbrl_context", "The XBRL instance repeats a context id.");
    const period = descendants(context, "period")[0];
    if (!period) throw fail("missing_xbrl_period", "An XBRL context has no reporting period.");
    const instantNode = descendants(period, "instant")[0];
    const startNode = descendants(period, "startDate")[0];
    const endNode = descendants(period, "endDate")[0];
    let normalizedPeriod;
    if (instantNode && !startNode && !endNode) {
      normalizedPeriod = {
        type: "instant",
        start: null,
        end: dateInPeriod(nodeText(instantNode), "XBRL instant date"),
      };
    } else if (!instantNode && startNode && endNode) {
      const start = dateInPeriod(nodeText(startNode), "XBRL period start");
      const end = dateInPeriod(nodeText(endNode), "XBRL period end");
      if (start > end) throw fail("invalid_xbrl_period", "An XBRL duration starts after it ends.");
      normalizedPeriod = { type: "duration", start, end };
    } else {
      throw fail("invalid_xbrl_period", "An XBRL context must contain either one instant date or a start/end duration.");
    }

    const identifier = descendants(context, "identifier")[0];
    const entityIdentifier = identifier ? nodeText(identifier).trim() : "";
    if (entityIdentifier) entityIdentifiers.add(entityIdentifier);
    const dimensions = descendants(context, "explicitMember").concat(descendants(context, "typedMember"))
      .map((member) => ({
        dimension: safeText(member.attributes.dimension, "XBRL dimension name", 200, true),
        member: nodeText(member).trim().slice(0, 240),
        kind: localName(member.name).toLowerCase() === "typedmember" ? "typed" : "explicit",
      }));
    contexts.set(id, { id, entityIdentifier: entityIdentifier || null, period: normalizedPeriod, dimensions });
  }
  if (contexts.size === 0) throw fail("missing_xbrl_contexts", "No XBRL reporting contexts were found.");
  return { contexts, entityIdentifiers: [...entityIdentifiers] };
}

function parseXbrlUnits(root) {
  const units = new Map();
  for (const unit of descendants(root, "unit")) {
    const id = safeText(unit.attributes.id, "XBRL unit id", 120, true);
    if (units.has(id)) throw fail("duplicate_xbrl_unit", "The XBRL instance repeats a unit id.");
    const divide = descendants(unit, "divide")[0];
    let value;
    if (divide) {
      const numerator = descendants(divide, "unitNumerator")[0];
      const denominator = descendants(divide, "unitDenominator")[0];
      if (!numerator || !denominator) throw fail("invalid_xbrl_unit", "An XBRL divided unit is incomplete.");
      const top = descendants(numerator, "measure").map((item) => nodeText(item).trim()).filter(Boolean);
      const bottom = descendants(denominator, "measure").map((item) => nodeText(item).trim()).filter(Boolean);
      value = top.join("*") + "/" + bottom.join("*");
    } else {
      const measures = descendants(unit, "measure").map((item) => nodeText(item).trim()).filter(Boolean);
      value = measures.join("*");
    }
    if (!value || value.length > 200) throw fail("invalid_xbrl_unit", "An XBRL unit has no usable measure.");
    units.set(id, value);
  }
  if (units.size === 0) throw fail("missing_xbrl_units", "No XBRL units were found.");
  return units;
}

function parseNumericValue(value, field) {
  const clean = String(value ?? "").trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(clean)) {
    throw fail("invalid_numeric_fact", field + " is not a plain numeric value.");
  }
  const number = Number(clean);
  if (!Number.isFinite(number) || Math.abs(number) > 1e24) {
    throw fail("numeric_fact_out_of_range", field + " is outside the supported numeric range.");
  }
  return number;
}

function validateDecimals(value) {
  if (value === undefined || value === null || value === "") return null;
  const clean = String(value).trim().toUpperCase();
  if (clean !== "INF" && !/^-?\d{1,3}$/.test(clean)) {
    throw fail("invalid_fact_decimals", "A fact's decimals attribute must be INF or an integer.");
  }
  return clean;
}

function currencyFromUnit(unit) {
  const match = /(?:^|[:*])([A-Z]{3})(?:$|[/*])/.exec(String(unit).toUpperCase());
  return match ? match[1] : null;
}

function factFingerprint(fact) {
  return [
    fact.concept, fact.contextId ?? "", fact.unit, fact.period.type,
    fact.period.start ?? "", fact.period.end,
    JSON.stringify(fact.dimensions),
  ].join("|");
}

function checkFacts(facts, metadata, warnings = []) {
  if (facts.length === 0) throw fail("no_numeric_facts", "No supported numeric facts were found in this filing.");
  if (facts.length > ISSUER_FILING_MAX_FACTS) {
    throw fail("too_many_numeric_facts", "The filing contains more than 20,000 numeric facts.");
  }
  const seen = new Map();
  const duplicateNotices = [];
  for (const fact of facts) {
    const key = factFingerprint(fact);
    const previous = seen.get(key);
    if (previous) {
      if (previous.value !== fact.value) {
        throw fail("conflicting_duplicate_facts", "The filing contains conflicting values for the same concept, context, unit and dimensions.");
      }
      duplicateNotices.push(fact.concept + " (" + fact.contextId + ")");
    } else {
      seen.set(key, fact);
    }
    if (fact.period.end !== metadata.filing.reportingPeriodEnd) {
      warnings.push("Some facts belong to comparative periods other than the declared reporting-period end; inspect each fact's period before use.");
    }
    if (fact.currency && fact.currency !== metadata.instrument.currency) {
      warnings.push("At least one fact uses " + fact.currency + " while the filing form declares " + metadata.instrument.currency + "; do not combine or convert them without explicit review.");
    }
  }
  if (duplicateNotices.length) {
    warnings.push("Identical duplicate fact(s) were present and retained for audit: " + [...new Set(duplicateNotices)].slice(0, 5).join(", ") + ".");
  }
  if (metadata.filing.auditStatus === "unknown") warnings.push("Audit status was not confirmed from the original exchange or issuer filing.");
  if (metadata.filing.statementBasis === "unknown") warnings.push("Standalone/consolidated basis was not confirmed from the original filing.");
  if (new Set(facts.map((fact) => fact.currency).filter(Boolean)).size > 1) {
    warnings.push("The filing contains more than one currency unit. Values must remain separated by unit.");
  }
  return [...new Set(warnings)];
}

function validateNamespaceBindings(root) {
  const xmlNamespace = "http://www.w3.org/XML/1998/namespace";
  const walk = (node, inherited) => {
    const bindings = new Map(inherited);
    for (const [name, value] of Object.entries(node.attributes ?? {})) {
      if (name === "xmlns") {
        bindings.set("", value);
      } else if (name.startsWith("xmlns:")) {
        const prefix = name.slice(6);
        if (!prefix || !value) throw fail("invalid_xml_namespace", "An XML namespace declaration has an empty prefix or namespace URI.");
        bindings.set(prefix, value);
      }
    }
    const checkQualifiedName = (name, isAttribute = false) => {
      const separator = name.indexOf(":");
      if (separator < 0) return;
      const prefix = name.slice(0, separator);
      if (isAttribute && prefix === "xmlns") return;
      if (!bindings.has(prefix)) {
        throw fail("unbound_xml_namespace_prefix", "The XML uses an undeclared namespace prefix: " + prefix + ".");
      }
    };
    checkQualifiedName(node.name);
    for (const name of Object.keys(node.attributes ?? {})) checkQualifiedName(name, true);
    for (const child of node.children) walk(child, bindings);
  };
  walk(root, new Map([["xml", xmlNamespace]]));
}

function parseXbrl(source, metadata) {
  const root = parseXmlDocument(source);
  if (localName(root.name).toLowerCase() !== "xbrl") {
    throw fail("unsupported_xbrl_format", "Choose an XBRL instance XML file. Inline XBRL HTML and ZIP packages are not supported by this importer.");
  }
  validateNamespaceBindings(root);
  const rootPrefix = root.name.includes(":") ? root.name.slice(0, root.name.indexOf(":")) : "";
  const rootNamespace = rootPrefix ? root.attributes["xmlns:" + rootPrefix] : root.attributes.xmlns;
  if (rootNamespace !== "http://www.xbrl.org/2003/instance") {
    throw fail("unsupported_xbrl_namespace", "The XML root must use the standard XBRL instance namespace.");
  }
  const { contexts, entityIdentifiers } = parseXbrlPeriods(root);
  const units = parseXbrlUnits(root);
  const facts = [];
  const walk = (node) => {
    if (node.attributes?.contextRef && node.attributes?.unitRef && node.children.length === 0) {
      const contextId = node.attributes.contextRef;
      const unitId = node.attributes.unitRef;
      const context = contexts.get(contextId);
      const unit = units.get(unitId);
      if (!context) throw fail("unknown_fact_context", "A numeric fact refers to an XBRL context that does not exist.");
      if (!unit) throw fail("unknown_fact_unit", "A numeric fact refers to an XBRL unit that does not exist.");
      const nil = Object.entries(node.attributes).some(([key, value]) => localName(key).toLowerCase() === "nil" && value.toLowerCase() === "true");
      if (!nil) {
        const concept = node.name;
        const decimals = validateDecimals(node.attributes.decimals);
        if (facts.length >= ISSUER_FILING_MAX_FACTS) {
        throw fail("too_many_numeric_facts", "The filing contains more than 20,000 numeric facts.");
      }
      facts.push({
          concept,
          localName: localName(concept),
          label: null,
          rawValue: node.text.trim(),
          value: parseNumericValue(node.text, concept),
          unit,
          currency: currencyFromUnit(unit),
          contextId,
          period: { ...context.period },
          entityIdentifier: context.entityIdentifier,
          dimensions: context.dimensions.map((dimension) => ({ ...dimension })),
          decimals,
          sourceFactFormat: "xbrl_instance_numeric_fact",
          mappingStatus: "raw_taxonomy_tag_unmapped",
        });
      }
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  const warnings = [];
  if (entityIdentifiers.length === 0) warnings.push("The XBRL instance has no entity identifier; manually verify the issuer identity.");
  if (entityIdentifiers.length > 1) warnings.push("The XBRL instance contains more than one entity identifier; inspect the contexts before accepting the filing.");
  return {
    format: "xbrl_instance_xml",
    entityIdentifiers,
    facts,
    warnings,
  };
}

function parseCsvFacts(source) {
  const parsed = parseCsv(source, { hasHeader: true, delimiter: "auto", maxRows: ISSUER_FILING_MAX_FACTS, maxColumns: 20, maxCells: 250_000 });
  const headers = parsed.headers.map((header) => header.trim().toLowerCase());
  const unknownHeaders = headers.filter((header) => !CSV_HEADERS.has(header));
  if (unknownHeaders.length) {
    throw fail("unsupported_filing_csv_columns", "The CSV contains unsupported column(s): " + unknownHeaders.join(", ") + ". Use the DarkFinMo issuer-facts CSV template.");
  }
  const indexes = new Map(headers.map((header, index) => [header, index]));
  for (const required of ["concept", "value", "unit", "period_end", "period_type"]) {
    if (!indexes.has(required)) throw fail("invalid_filing_csv_header", "CSV must contain these columns: concept,value,unit,period_end,period_type. Use the downloadable DarkFinMo template.");
  }
  const facts = parsed.rows.map((row, index) => {
    const get = (name) => {
      const position = indexes.get(name);
      return position === undefined ? "" : String(row[position] ?? "").trim();
    };
    const concept = safeText(get("concept"), "CSV concept on row " + (index + 2), 200, true);
    const unit = safeText(get("unit"), "CSV unit on row " + (index + 2), 200, true);
    const periodType = get("period_type").toLowerCase();
    if (periodType !== "instant" && periodType !== "duration") {
      throw fail("invalid_filing_csv_period", "CSV row " + (index + 2) + " period_type must be instant or duration.");
    }
    const periodEnd = dateInPeriod(get("period_end"), "CSV period_end on row " + (index + 2));
    const periodStartText = get("period_start");
    const periodStart = periodType === "duration"
      ? dateInPeriod(periodStartText, "CSV period_start on row " + (index + 2))
      : null;
    if (periodType === "instant" && periodStartText) {
      throw fail("invalid_filing_csv_period", "CSV instant facts must leave period_start blank.");
    }
    if (periodStart && periodStart > periodEnd) {
      throw fail("invalid_filing_csv_period", "CSV row " + (index + 2) + " starts after it ends.");
    }
    const dimensions = get("dimensions")
      ? get("dimensions").split(";").map((entry) => {
        const separator = entry.indexOf("=");
        if (separator < 1 || separator === entry.length - 1) {
          throw fail("invalid_filing_csv_dimensions", "CSV dimensions must use dimension=member pairs separated by semicolons.");
        }
        return { dimension: entry.slice(0, separator).trim(), member: entry.slice(separator + 1).trim(), kind: "user_declared" };
      })
      : [];
    return {
      concept,
      localName: localName(concept),
      label: get("label") || null,
      rawValue: get("value"),
      value: parseNumericValue(get("value"), "CSV row " + (index + 2) + " value"),
      unit,
      currency: currencyFromUnit(unit),
      contextId: get("context_id") || null,
      entityIdentifier: null,
      period: { type: periodType, start: periodStart, end: periodEnd },
      dimensions,
      decimals: validateDecimals(get("decimals")),
      sourceFactFormat: "darkfinmo_normalized_csv_fact",
      mappingStatus: "raw_concept_unmapped",
    };
  });
  return { format: "darkfinmo_normalized_csv", entityIdentifiers: [], facts, warnings: parsed.warnings };
}

async function sha256Hex(source) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(source));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function parseIssuerFilingFile(source, options = {}) {
  if (typeof source !== "string" || source.trim() === "") {
    throw fail("empty_filing_file", "Choose a non-empty XBRL instance or normalized CSV file.");
  }
  const fileBytes = new TextEncoder().encode(source).byteLength;
  if (fileBytes > ISSUER_FILING_MAX_BYTES) {
    throw fail("filing_file_too_large", "The selected filing exceeds the 5 MiB local-import limit.");
  }
  if (options.fileBytes !== undefined && options.fileBytes !== fileBytes) {
    throw fail("filing_file_size_mismatch", "The selected file byte count does not match the decoded UTF-8 content. Re-save the source as UTF-8 and try again.");
  }
  const metadata = normalizeMetadata(options, options.fileName, fileBytes);
  const contentHash = await sha256Hex(source);
  const format = options.format;
  let parsed;
  if (format === "csv") parsed = parseCsvFacts(source);
  else if (format === "xml" || format === "xbrl") parsed = parseXbrl(source, metadata);
  else throw fail("unsupported_filing_file", "Only XBRL instance XML (.xml/.xbrl) and the DarkFinMo normalized CSV template are supported.");

  const warnings = checkFacts(parsed.facts, metadata, parsed.warnings);
  if (!contentHash) warnings.push("A SHA-256 file fingerprint could not be generated in this browser; preserve the original file alongside this review export.");
  return {
    schemaVersion: ISSUER_FILING_IMPORT_SCHEMA_VERSION,
    product: "DarkFinMo",
    recordType: "user_supplied_issuer_filing_facts",
    instrument: metadata.instrument,
    filing: { ...metadata.filing, contentHashAlgorithm: "SHA-256", contentHash },
    reviewConfirmedByUser: metadata.reviewConfirmedByUser,
    parser: { format: parsed.format, implementation: "darkfinmo-local-issuer-filing-import-v1" },
    xbrl: {
      entityIdentifiers: parsed.entityIdentifiers,
      taxonomyConceptsMapped: false,
      automaticFundamentalMapping: false,
    },
    facts: parsed.facts,
    validation: {
      status: warnings.length ? "review_required" : "ready_for_manual_review",
      checkedAt: new Date().toISOString(),
      factCount: parsed.facts.length,
      warnings,
      sourceVerified: false,
      rightsVerified: false,
      actionability: "not_eligible_for_forecasting",
    },
    limitations: [
      "The file was selected and parsed locally in this browser; DarkFinMo did not download it from the exchange or upload it to a server.",
      "The issuer identity, filing URL, audit status, filing revision and statement basis are user-declared and have not been independently verified.",
      "XBRL taxonomy tags are preserved as reported and are not automatically mapped to DarkFinMo financial metrics.",
      "The record is an import preview and downloadable evidence bundle, not a verified fundamentals feed or forecast input.",
      "This importer supports XBRL instance XML and the DarkFinMo normalized facts CSV only; it does not support Inline XBRL HTML, ZIP packages, PDF extraction or arbitrary exchange filing-list CSV exports.",
    ],
  };
}
