const DEFAULT_LIMITS = Object.freeze({
  maxBytes: 5 * 1024 * 1024,
  maxRows: 10_000,
  maxColumns: 100,
  maxCellLength: 10_000,
});

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function countOutsideQuotes(line, delimiter) {
  let quoted = false;
  let count = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') {
      if (quoted && line[i + 1] === '"') i += 1;
      else quoted = !quoted;
    } else if (!quoted && line[i] === delimiter) count += 1;
  }
  return count;
}

function detectDelimiter(source) {
  const candidates = [",", ";", "\t"];
  const sample = source.split(/\r?\n/).filter((line) => line.trim() !== "").slice(0, 8);
  const ranked = candidates.map((delimiter) => {
    const counts = sample.map((line) => countOutsideQuotes(line, delimiter));
    const positive = counts.filter((count) => count > 0);
    const consistency = positive.length ? positive.filter((count) => count === positive[0]).length / positive.length : 0;
    return { delimiter, score: positive.length ? positive[0] * consistency : 0 };
  }).sort((a, b) => b.score - a.score);
  return ranked[0].score > 0 ? ranked[0].delimiter : ",";
}

function parseRecords(source, delimiter, limits) {
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;

  const pushField = () => {
    if (field.length > limits.maxCellLength) {
      throw fail("cell_too_large", `A cell exceeds the ${limits.maxCellLength.toLocaleString()} character limit.`);
    }
    record.push(field);
    field = "";
    closedQuote = false;
  };
  const pushRecord = () => {
    pushField();
    if (record.some((value) => value !== "")) records.push(record);
    record = [];
    if (records.length > limits.maxRows + 1) {
      throw fail("too_many_rows", `The CSV exceeds the ${limits.maxRows.toLocaleString()} data-row limit.`);
    }
  };

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1; }
        else { quoted = false; closedQuote = true; }
      } else field += ch;
      continue;
    }
    if (closedQuote && ch !== delimiter && ch !== "\r" && ch !== "\n" && ch !== " " && ch !== "\t") {
      throw fail("malformed_csv", "Unexpected content after a closing quote.");
    }
    if (ch === '"') {
      if (field.length !== 0 || closedQuote) throw fail("malformed_csv", "A quote appeared inside an unquoted CSV field.");
      quoted = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      pushRecord();
    } else if (closedQuote && (ch === " " || ch === "\t")) {
      continue;
    } else {
      field += ch;
    }
    if (field.length > limits.maxCellLength) {
      throw fail("cell_too_large", `A cell exceeds the ${limits.maxCellLength.toLocaleString()} character limit.`);
    }
  }
  if (quoted) throw fail("malformed_csv", "The CSV ends inside a quoted field.");
  if (field.length || record.length) pushRecord();
  return records;
}

/**
 * Parse a bounded UTF-8 CSV table. The parser is deterministic and performs no
 * network, filesystem, storage, or server operations.
 */
export function parseTabularCsv(input, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...options };
  let source;
  let byteLength;
  if (typeof input === "string") {
    source = input;
    byteLength = new TextEncoder().encode(input).byteLength;
  } else if (input instanceof Uint8Array || input instanceof ArrayBuffer) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    byteLength = bytes.byteLength;
    if (byteLength > limits.maxBytes) {
      throw fail("csv_too_large", `The file exceeds the ${Math.round(limits.maxBytes / 1024 / 1024)} MiB limit.`);
    }
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw fail("invalid_encoding", "The CSV must use valid UTF-8 encoding. Re-save it as UTF-8 and try again.");
    }
  } else {
    throw fail("empty_csv", "Choose a non-empty CSV file.");
  }
  if (byteLength > limits.maxBytes) {
    throw fail("csv_too_large", `The file exceeds the ${Math.round(limits.maxBytes / 1024 / 1024)} MiB limit.`);
  }
  if (!source.length) throw fail("empty_csv", "Choose a non-empty CSV file.");
  if (source.includes("\u0000")) throw fail("invalid_encoding", "The CSV contains a null byte and cannot be parsed safely.");

  source = source.replace(/^\uFEFF/, "");
  const delimiter = options.delimiter || detectDelimiter(source);
  if (![",", ";", "\t"].includes(delimiter)) {
    throw fail("unsupported_delimiter", "Only comma, semicolon, and tab-delimited text are supported.");
  }
  const records = parseRecords(source, delimiter, limits);
  if (records.length < 2) throw fail("missing_rows", "The CSV needs a header row and at least one data row.");

  const rawHeaders = records[0];
  if (rawHeaders.length > limits.maxColumns) {
    throw fail("too_many_columns", `The CSV exceeds the ${limits.maxColumns} column limit.`);
  }
  const headers = rawHeaders.map((name, index) => name.trim() || `Column ${index + 1}`);
  const headerCounts = new Map();
  const columns = headers.map((name, index) => {
    const normalized = name.trim().toLocaleLowerCase();
    headerCounts.set(normalized, (headerCounts.get(normalized) || 0) + 1);
    return { key: `column_${index + 1}`, name, index };
  });
  const duplicateHeaders = [...headerCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => name);

  const dataRecords = records.slice(1);
  if (dataRecords.length > limits.maxRows) {
    throw fail("too_many_rows", `The CSV exceeds the ${limits.maxRows.toLocaleString()} data-row limit.`);
  }
  const rows = dataRecords.map((row, index) => {
    if (row.length !== headers.length) {
      throw fail("invalid_row", `Row ${index + 2} has ${row.length} cells; expected ${headers.length}.`);
    }
    return row;
  });

  return {
    headers,
    columns,
    rows,
    rowCount: rows.length,
    columnCount: columns.length,
    delimiter: delimiter === "\t" ? "tab" : delimiter,
    byteLength,
    duplicateHeaders,
  };
}

export { DEFAULT_LIMITS as TABULAR_CSV_LIMITS };
