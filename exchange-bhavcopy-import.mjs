import { parseCsv } from "./src/tabular-csv.js";

export const EXCHANGE_BHAVCOPY_LIMITS = Object.freeze({
  maxFiles: 100,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
  maxRowsPerFile: 20_000,
  maxImportedRows: 50_000,
});

const OUTPUT_HEADER = "timestamp,symbol,exchange,open,high,low,close,volume";

function fail(message, code = "invalid_udiff_bhavcopy") {
  const error = new Error(message);
  error.code = code;
  return error;
}

function normalizeHeader(value) {
  return String(value ?? "").replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function validDate(value, fileName, rowNumber) {
  const raw = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw fail(fileName + " row " + rowNumber + ": TradDt must be an ISO date (YYYY-MM-DD).");
  }
  const parsed = new Date(raw + "T00:00:00.000Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    throw fail(fileName + " row " + rowNumber + ": TradDt is not a valid calendar date.");
  }
  return raw;
}

function numeric(value, field, fileName, rowNumber, allowBlank = false, allowZero = false) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    if (allowBlank) return null;
    throw fail(fileName + " row " + rowNumber + ": " + field + " is missing.");
  }
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 0 || (!allowZero && number === 0)) {
    throw fail(fileName + " row " + rowNumber + ": " + field + " must be a finite " + (allowZero && field === "TtlTradgVol" ? "non-negative" : "positive") + " number.");
  }
  return number;
}

function csvField(value) {
  const raw = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(raw) ? '"' + raw.replace(/"/g, '""') + '"' : raw;
}

/**
 * Normalize user-selected NSE/BSE Capital Market UDiFF bhavcopy CSV files.
 * This parser does not fetch exchange files, upload data or establish public data rights.
 * Only CM / STK rows with the venue-specific SctySrs value are eligible: NSE EQ series, or a BSE scrip-group code.
 */
export function normalizeExchangeBhavcopyFiles(inputFiles, exchange) {
  const venue = typeof exchange === "string" ? exchange.trim().toUpperCase() : "";
  if (venue !== "NSE" && venue !== "BSE") throw fail("Select NSE or BSE before importing a UDiFF bhavcopy.", "invalid_exchange");
  if (!Array.isArray(inputFiles) || inputFiles.length < 1 || inputFiles.length > EXCHANGE_BHAVCOPY_LIMITS.maxFiles) {
    throw fail("Select between 1 and " + EXCHANGE_BHAVCOPY_LIMITS.maxFiles + " daily UDiFF CSV files.", "invalid_file_count");
  }

  let totalBytes = 0;
  let inputRows = 0;
  let skippedNonCashRows = 0;
  let skippedNonStockRows = 0;
  let skippedUnsupportedSeriesRows = 0;
  let skippedUnpricedRows = 0;
  const bars = [];
  const seenBars = new Set();
  // parseCsv preserves the printed ISO tag labels; normalize all names to lowercase
  // alphanumeric tags before comparing (e.g. TradDt -> traddt).
  const required = [
    "traddt", "sgmt", "fininstrmtp", "tckrsymb", "sctysrs",
    "opnpric", "hghpric", "lwpric", "clspric", "ttltradgvol",
  ];

  for (const [fileIndex, item] of inputFiles.entries()) {
    const fileName = typeof item?.fileName === "string" && item.fileName.trim()
      ? item.fileName.trim().slice(0, 180)
      : "UDiFF file " + (fileIndex + 1);
    const text = item?.text;
    if (typeof text !== "string" || !text.trim()) throw fail(fileName + " is empty.");
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > EXCHANGE_BHAVCOPY_LIMITS.maxFileBytes) {
      throw fail(fileName + " exceeds the 5 MiB per-file safety limit.", "file_too_large");
    }
    totalBytes += bytes;
    if (totalBytes > EXCHANGE_BHAVCOPY_LIMITS.maxTotalBytes) {
      throw fail("The selected UDiFF files exceed the 20 MiB combined safety limit.", "files_too_large");
    }

    const parsed = parseCsv(text, {
      maxRows: EXCHANGE_BHAVCOPY_LIMITS.maxRowsPerFile,
      maxColumns: 100,
      maxCells: EXCHANGE_BHAVCOPY_LIMITS.maxRowsPerFile * 100,
    });
    if (parsed.shortRows || parsed.expandedRows) {
      throw fail(fileName + " contains inconsistent row widths. Re-download the original exchange CSV.");
    }
    if (!parsed.rows.length) throw fail(fileName + " contains a header but no data rows.");
    const headers = parsed.headers.map(normalizeHeader);
    const index = Object.fromEntries(required.map((field) => [field, headers.indexOf(field)]));
    const missing = required.filter((field) => index[field] < 0);
    if (missing.length) {
      throw fail(fileName + " is not a supported UDiFF cash-market bhavcopy. Missing ISO header(s): " + missing.join(", ") + ".");
    }
    const volumeIndex = index.ttltradgvol;

    for (const [rowIndex, row] of parsed.rows.entries()) {
      const rowNumber = rowIndex + 2;
      inputRows += 1;
      const segment = String(row[index.sgmt] ?? "").trim().toUpperCase();
      if (segment !== "CM") {
        skippedNonCashRows += 1;
        continue;
      }
      const type = String(row[index.fininstrmtp] ?? "").trim().toUpperCase();
      if (type !== "STK") {
        skippedNonStockRows += 1;
        continue;
      }
      const series = String(row[index.sctysrs] ?? "").trim().toUpperCase();
      // NSE SctySrs is a settlement series (EQ only for this importer).
      // BSE SctySrs is a two-character scrip-group field, not an NSE
      // settlement-series value. Validate its documented field width and characters.
      const supportedSeries = venue === "NSE"
        ? series === "EQ"
        : /^[A-Z0-9]{1,2}$/.test(series);
      if (!supportedSeries) {
        skippedUnsupportedSeriesRows += 1;
        continue;
      }

      const symbol = String(row[index.tckrsymb] ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9 .:_&-]{0,31}$/.test(symbol)) {
        throw fail(fileName + " row " + rowNumber + ": TckrSymb is missing or invalid.");
      }
      const date = validDate(row[index.traddt], fileName, rowNumber);
      const open = numeric(row[index.opnpric], "OpnPric", fileName, rowNumber, false, true);
      const high = numeric(row[index.hghpric], "HghPric", fileName, rowNumber, false, true);
      const low = numeric(row[index.lwpric], "LwPric", fileName, rowNumber, false, true);
      const close = numeric(row[index.clspric], "ClsPric", fileName, rowNumber, false, true);
      const volume = numeric(row[volumeIndex], "TtlTradgVol", fileName, rowNumber, true, true);
      if ([open, high, low, close].some((value) => value === 0)) {
        skippedUnpricedRows += 1;
        continue;
      }
      if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
        throw fail(fileName + " row " + rowNumber + ": UDiFF OHLC prices are inconsistent.");
      }

      const key = symbol + "\u0000" + date;
      if (seenBars.has(key)) {
        throw fail("Duplicate " + symbol + " STK record for " + date + ". Remove repeated daily files before importing.", "duplicate_udiff_bar");
      }
      seenBars.add(key);
      bars.push({ date, symbol, exchange: venue, open, high, low, close, volume });
    }
  }

  if (!bars.length) {
    throw fail("No priced CM / STK rows with a supported venue-specific SctySrs value were found. Check the exchange and cash-market UDiFF file.");
  }
  const counts = new Map();
  for (const bar of bars) counts.set(bar.symbol, (counts.get(bar.symbol) ?? 0) + 1);
  const eligibleSymbols = new Set([...counts.entries()].filter(([, count]) => count >= 2).map(([symbol]) => symbol));
  const droppedSingleObservationSymbols = [...counts.entries()].filter(([, count]) => count < 2).length;
  const usable = bars.filter((bar) => eligibleSymbols.has(bar.symbol));
  if (!usable.length) {
    throw fail("Each instrument needs at least two distinct trading dates. Select UDiFF files from at least two sessions.");
  }
  if (usable.length > EXCHANGE_BHAVCOPY_LIMITS.maxImportedRows) {
    throw fail("The combined UDiFF selection exceeds 50,000 eligible rows. Import a narrower date range.", "too_many_udiff_rows");
  }

  usable.sort((left, right) =>
    left.symbol.localeCompare(right.symbol) || left.date.localeCompare(right.date)
  );
  const lines = usable.map((bar) => [
    bar.date, bar.symbol, bar.exchange, bar.open, bar.high, bar.low, bar.close,
    bar.volume === null ? "" : bar.volume,
  ].map(csvField).join(","));
  const csv = OUTPUT_HEADER + "\n" + lines.join("\n") + "\n";
  if (new TextEncoder().encode(csv).byteLength > 2 * 1024 * 1024) {
    throw fail("The normalized OHLCV data exceeds the 2 MiB Forecast Intelligence import limit. Select a narrower date range.", "normalized_file_too_large");
  }
  return {
    csv,
    exchange: venue,
    fileCount: inputFiles.length,
    inputRows,
    importedRows: usable.length,
    instrumentCount: eligibleSymbols.size,
    firstDate: usable.reduce((date, row) => row.date < date ? row.date : date, usable[0].date),
    lastDate: usable.reduce((date, row) => row.date > date ? row.date : date, usable[0].date),
    skippedNonCashRows,
    skippedNonStockRows,
    skippedUnsupportedSeriesRows,
    skippedUnpricedRows,
    droppedSingleObservationSymbols,
    sourceStatus: "user_supplied_unverified",
    rightsStatus: "user_supplied_rights_unverified",
    limitations: [
      "Only Capital Market (CM) stock (STK) rows are imported. NSE rows must use the EQ settlement series; BSE rows must use a valid alphanumeric scrip-group code in SctySrs. Derivatives and non-stock instrument types are excluded.",
      "The file is selected and parsed locally. DarkFinMo does not download, upload, authenticate or independently validate the exchange file.",
      "A public exchange download does not grant permission to display or redistribute its market data. Review the exchange's current data-use terms and any applicable agreement.",
      "The importer preserves raw unadjusted daily OHLC values. It does not apply split or dividend adjustments or infer missing sessions.",
    ],
  };
}
