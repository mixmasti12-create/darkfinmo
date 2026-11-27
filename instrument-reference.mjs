import { parseCsv } from "./src/tabular-csv.js";

export const INSTRUMENT_REFERENCE_SCHEMA_VERSION = 1;
export const INSTRUMENT_REFERENCE_MAX_BYTES = 5 * 1024 * 1024;
export const INSTRUMENT_REFERENCE_MAX_ROWS = 50_000;
export const SUPPORTED_REFERENCE_EXCHANGES = Object.freeze([
  "NSE",
  "BSE",
  "NASDAQ",
  "NYSE",
  "NYSE_ARCA"
]);

const EXCHANGE_CODES = Object.freeze({
  NSE: new Set(["NSE", "NSE_EQ", "NSE-EQUITY"]),
  BSE: new Set(["BSE", "BSE_EQ", "BSE-EQUITY"]),
  NASDAQ: new Set(["NASDAQ", "NASD", "Q", "G", "S"]),
  NYSE: new Set(["NYSE", "N"]),
  NYSE_ARCA: new Set(["NYSE_ARCA", "NYSE ARCA", "ARCA", "P"])
});
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9 .^$&_-]{0,31}$/;
const HASH_PREFIX = "sha256:";

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function normalizeHeader(value) {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function firstHeader(headers, candidates) {
  for (const candidate of candidates) {
    const found = headers.findIndex((header) => normalizeHeader(header) === candidate);
    if (found >= 0) return found;
  }
  return -1;
}

function cell(row, index) {
  return index < 0 ? "" : String(row[index] ?? "").trim();
}

function parsePositiveNumber(value, label, rowNumber) {
  const text = String(value ?? "").trim().replace(/,/g, "");
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || number <= 0) {
    throw fail("invalid_reference_number", label + " must be a positive number on data row " + rowNumber + ".");
  }
  return number;
}

function flagIsTrue(value) {
  return ["Y", "YES", "TRUE", "1"].includes(String(value ?? "").trim().toUpperCase());
}

function normalizeExchange(value) {
  const exchange = String(value ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  return SUPPORTED_REFERENCE_EXCHANGES.includes(exchange) ? exchange : null;
}

function exchangeCodesFor(exchange) {
  return EXCHANGE_CODES[exchange] ?? new Set([exchange]);
}

function detectFileCreationTime(rows) {
  for (const row of rows) {
    const first = String(row[0] ?? "").trim();
    const match = first.match(/^File Creation Time:\s*(\d{10}:?\d{2})/i);
    if (match) return { raw: match[1], format: "nasdaq_file_creation_time_unverified" };
  }
  return null;
}

async function sha256(value, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw fail("reference_hash_unavailable", "Web Crypto SHA-256 is unavailable; the reference file was not accepted without a strong content hash.");
  }
  const bytes = new TextEncoder().encode(value);
  let digest;
  try {
    digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  } catch {
    throw fail("reference_hash_unavailable", "The reference-file SHA-256 calculation failed. Try a supported browser.");
  }
  return HASH_PREFIX + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Parse a user-selected exchange reference file entirely in the caller's
 * browser. The returned records and manifest retain user-supplied/unverified
 * provenance; no network access, listing lookup or rights verification occurs.
 */
export async function parseInstrumentReferenceFile(text, options = {}) {
  if (typeof text !== "string" || !text.trim()) {
    throw fail("empty_reference_file", "The selected instrument reference file is empty.");
  }

  const exchange = normalizeExchange(options.exchange);
  if (!exchange) {
    throw fail("unsupported_reference_exchange", "Choose NSE, BSE, Nasdaq, NYSE or NYSE Arca before importing a reference file.");
  }

  const byteLength = new TextEncoder().encode(text).byteLength;
  if (byteLength > INSTRUMENT_REFERENCE_MAX_BYTES) {
    throw fail("reference_file_too_large", "The reference file exceeds the 5 MiB local-import limit.");
  }

  const sourceReference = typeof options.sourceReference === "string" ? options.sourceReference.trim() : "";
  if (sourceReference && (!/^https:\/\//i.test(sourceReference) || sourceReference.length > 2048)) {
    throw fail("invalid_reference_source", "The source URL must be HTTPS and no longer than 2,048 characters.");
  }

  const sourceFileName = typeof options.sourceFileName === "string" && options.sourceFileName.trim()
    ? options.sourceFileName.trim().replace(/[\\/]/g, "_").slice(0, 180)
    : "user-selected-reference-file";
  const parsed = parseCsv(text, {
    delimiter: "auto",
    hasHeader: true,
    maxRows: INSTRUMENT_REFERENCE_MAX_ROWS,
    maxColumns: 100,
    maxCells: 500_000
  });

  const headers = parsed.headers;
  const symbolCandidates = exchange === "BSE"
    ? ["instrumentcode", "symbol", "securitysymbol", "tradingsymbol", "ticker", "scripid"]
    : ["symbol", "actsymbol", "securitysymbol", "tradingsymbol", "ticker", "ticker_symbol", "scripid"];
  const symbolIndex = firstHeader(headers, symbolCandidates);
  if (symbolIndex < 0) {
    throw fail("reference_symbol_column_missing", "The file does not contain a recognised symbol column. For BSE Scrip Master files, Instrument Code is the security symbol.");
  }

  const nameIndex = firstHeader(headers, [
    "securityname", "scripname", "companyname", "nameofcompany", "issuername", "securitydescription", "issuename"
  ]);
  const isinIndex = firstHeader(headers, ["isin", "isincode", "isinnumber"]);
  const seriesIndex = firstHeader(headers, ["series", "groupname", "settlementgroup"]);
  const scripCodeIndex = firstHeader(headers, ["scripcode", "securitycode", "securityid"]);
  const lotIndex = firstHeader(headers, ["roundlotsize", "roundlot", "marketlot", "lotsize", "marketlotsize"]);
  const tickIndex = firstHeader(headers, ["newticksize", "ticksize", "minimumticksize"]);
  const securityTypeIndex = firstHeader(headers, ["securitytypeflag", "securitytype", "instrumenttype", "assettype"]);
  const marketCategoryIndex = firstHeader(headers, ["marketcategory", "marketcategorycode", "listingcategory"]);
  const etfIndex = firstHeader(headers, ["etf", "etfflag", "isETF".toLowerCase()]);
  const testIssueIndex = firstHeader(headers, ["testissue", "testissueflag"]);
  const financialStatusIndex = firstHeader(headers, ["financialstatus", "issuerfinancialstatus"]);
  const listingExchangeIndex = firstHeader(headers, ["exchange", "listingexchange", "listingmarket"]);

  const fileCreationTime = detectFileCreationTime(parsed.rows);
  const allowedExchangeCodes = exchangeCodesFor(exchange);
  const records = [];
  const seen = new Set();
  let ignoredFooterRows = 0;
  let ignoredOtherExchangeRows = 0;
  let ignoredBlankSymbolRows = 0;
  let invalidIsinCount = 0;

  for (let index = 0; index < parsed.rows.length; index += 1) {
    const row = parsed.rows[index];
    const first = String(row[0] ?? "").trim();
    if (/^File Creation Time:/i.test(first)) {
      ignoredFooterRows += 1;
      continue;
    }

    const listingExchange = cell(row, listingExchangeIndex).toUpperCase().replace(/\s+/g, " ");
    if (listingExchangeIndex >= 0 && listingExchange) {
      const exchangeMatches = allowedExchangeCodes.has(listingExchange);
      if (!exchangeMatches) {
        ignoredOtherExchangeRows += 1;
        continue;
      }
    }

    const symbol = cell(row, symbolIndex).toUpperCase();
    if (!symbol) {
      ignoredBlankSymbolRows += 1;
      continue;
    }
    if (!SYMBOL_PATTERN.test(symbol)) {
      throw fail("invalid_reference_symbol", "Unsafe or unsupported instrument symbol on data row " + (index + 1) + ".");
    }

    const name = cell(row, nameIndex) || null;
    const isinRaw = cell(row, isinIndex).toUpperCase();
    const isin = isinRaw && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isinRaw) ? isinRaw : null;
    if (isinRaw && !isin) invalidIsinCount += 1;
    const series = cell(row, seriesIndex).toUpperCase() || null;
    const scripCode = cell(row, scripCodeIndex) || null;
    const marketCategory = cell(row, marketCategoryIndex).toUpperCase() || null;
    const securityType = cell(row, securityTypeIndex).toUpperCase() || null;
    const roundLotSize = parsePositiveNumber(cell(row, lotIndex), "Round lot / market lot", index + 1);
    const tickSize = parsePositiveNumber(cell(row, tickIndex), "Tick size", index + 1);
    const etfRaw = cell(row, etfIndex);
    const testIssueRaw = cell(row, testIssueIndex);
    const financialStatus = cell(row, financialStatusIndex).toUpperCase() || null;

    const key = JSON.stringify([exchange, symbol, series]);
    if (seen.has(key)) {
      throw fail("duplicate_reference_listing", "Duplicate " + exchange + " listing " + symbol +
        (series ? " (" + series + ")" : "") + " found. Keep one row per exchange, symbol and series.");
    }
    seen.add(key);

    records.push({
      key,
      exchange,
      symbol,
      name,
      isin,
      series,
      scripCode,
      marketCategory,
      securityType,
      assetClass: flagIsTrue(etfRaw) ? "etf" : securityType === "EQ" ? "equity" : null,
      isEtf: etfRaw ? flagIsTrue(etfRaw) : null,
      isTestIssue: testIssueRaw ? flagIsTrue(testIssueRaw) : null,
      financialStatus,
      roundLotSize,
      tickSize,
      listingExchangeCode: listingExchange || null,
      mappingStatus: "user_supplied_reference_unverified",
      exchangeIdentityStatus: listingExchangeIndex >= 0 ? "file_exchange_code_matched" : "user_selected_exchange_unverified",
      sourceVerified: false
    });
  }

  if (records.length === 0) {
    throw fail("no_reference_records", listingExchangeIndex >= 0 && ignoredOtherExchangeRows > 0
      ? "No rows in this file match the selected exchange. Choose the matching venue or a venue-specific reference file."
      : "No usable instrument rows with a recognised symbol were found.");
  }

  const canonical = JSON.stringify({
    schemaVersion: INSTRUMENT_REFERENCE_SCHEMA_VERSION,
    exchange,
    sourceFileName,
    sourceReference: sourceReference || null,
    fileText: text
  });
  const cryptoProvider = options.crypto === undefined ? globalThis.crypto : options.crypto;
  const contentHash = await sha256(canonical, cryptoProvider);
  const warnings = [...parsed.warnings];
  if (ignoredOtherExchangeRows) warnings.push(ignoredOtherExchangeRows + " row(s) from other exchanges were excluded.");
  if (ignoredBlankSymbolRows) warnings.push(ignoredBlankSymbolRows + " row(s) without a symbol were skipped.");
  if (invalidIsinCount) warnings.push(invalidIsinCount + " row(s) had an ISIN value that did not pass the local format check; the value was not retained.");
  if (!sourceReference) warnings.push("No source URL or document reference was declared.");
  if (listingExchangeIndex < 0) warnings.push("The file has no exchange-code column; the selected exchange is a user declaration, not a file-verified venue match.");
  warnings.push("The file contents, listing status and data-use rights remain user-supplied and unverified.");

  return {
    schemaVersion: INSTRUMENT_REFERENCE_SCHEMA_VERSION,
    contentHash,
    exchange,
    sourceFileName,
    sourceReference: sourceReference || null,
    sourceStatus: "user_supplied_unverified",
    rightsStatus: "user_supplied_rights_unverified",
    sourceVerified: false,
    fileBytes: byteLength,
    rowCount: records.length,
    ignoredFooterRows,
    ignoredOtherExchangeRows,
    ignoredBlankSymbolRows,
    invalidIsinCount,
    delimiter: parsed.delimiter,
    fileCreationTime,
    records,
    limitations: [
      "This is a browser-local reference catalogue generated from a user-selected file; no file is uploaded to DarkFinMo.",
      "No listing, symbol, ISIN, exchange membership, current trading status, tick size, lot size or source date is independently verified.",
      "A source URL or document reference is a user assertion and does not establish data-use, display or redistribution rights.",
      "The catalogue is not used to fetch prices, generate forecasts, create orders or assert that a security is currently tradable."
    ],
    warnings
  };
}
