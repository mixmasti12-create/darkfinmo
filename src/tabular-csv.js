export const CSV_LIMITS = Object.freeze({
  maxBytes: 10 * 1024 * 1024,
  maxRows: 50_000,
  maxColumns: 100,
  maxCells: 500_000,
});

const ALLOWED_DELIMITERS = [",", ";", "\t", "|"];

export function detectDelimiter(text) {
  const counts = new Map(ALLOWED_DELIMITERS.map((delimiter) => [delimiter, 0]));
  let quoted = false;
  for (let index = 0; index < Math.min(text.length, 65_536); index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (!quoted && (character === "\n" || character === "\r")) break;
    if (!quoted && counts.has(character)) counts.set(character, counts.get(character) + 1);
  }
  let winner = ",";
  let highest = 0;
  for (const delimiter of ALLOWED_DELIMITERS) {
    const count = counts.get(delimiter);
    if (count > highest) {
      winner = delimiter;
      highest = count;
    }
  }
  return winner;
}

export function parseCsv(input, options = {}) {
  if (typeof input !== "string") throw new TypeError("CSV input must be text.");
  let text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  if (text.length === 0 || text.trim().length === 0) throw new Error("The selected file is empty.");

  const hasHeader = options.hasHeader !== false;
  const delimiterOption = options.delimiter ?? "auto";
  const delimiter = delimiterOption === "auto" ? detectDelimiter(text) : delimiterOption;
  if (!ALLOWED_DELIMITERS.includes(delimiter)) {
    throw new Error("Choose comma, semicolon, tab, pipe, or automatic delimiter detection.");
  }

  const maxRows = options.maxRows ?? CSV_LIMITS.maxRows;
  const maxColumns = options.maxColumns ?? CSV_LIMITS.maxColumns;
  const maxCells = options.maxCells ?? CSV_LIMITS.maxCells;
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  let afterQuote = false;
  let skippedBlankRows = 0;

  const finishRecord = () => {
    row.push(field);
    field = "";
    afterQuote = false;
    if (row.length === 1 && row[0].trim() === "") {
      skippedBlankRows += 1;
    } else {
      if (row.length > maxColumns) {
        throw new Error("The file exceeds the " + maxColumns + " column limit.");
      }
      records.push(row);
      if (records.length > maxRows + (hasHeader ? 1 : 0)) {
        throw new Error("The file exceeds the " + maxRows + " data-row limit.");
      }
    }
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else if (character === "\r" && text[index + 1] === "\n") {
        field += "\r\n";
        index += 1;
      } else {
        field += character;
      }
      continue;
    }

    if (afterQuote) {
      if (character === delimiter) {
        row.push(field);
        field = "";
        afterQuote = false;
      } else if (character === "\r" || character === "\n") {
        finishRecord();
        if (character === "\r" && text[index + 1] === "\n") index += 1;
      } else if (character === " " || character === "\t") {
        field += character;
        afterQuote = false;
      } else {
        throw new Error("Unexpected character after a closing quote near record " + (records.length + 1) + ".");
      }
      continue;
    }

    if (character === '"') {
      if (field.length !== 0) {
        throw new Error("Unexpected quote inside an unquoted field near record " + (records.length + 1) + ".");
      }
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\r" || character === "\n") {
      finishRecord();
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("The CSV ends inside a quoted field.");
  if (afterQuote || field.length > 0 || row.length > 0) finishRecord();
  if (records.length === 0) throw new Error("No tabular records were found.");

  const headerRecord = hasHeader ? records[0] : [];
  const dataRecords = hasHeader ? records.slice(1) : records;
  const maximumDataWidth = dataRecords.reduce((maximum, record) => Math.max(maximum, record.length), 0);
  const width = Math.max(headerRecord.length, maximumDataWidth, 0);
  if (width === 0) throw new Error("No columns were found.");
  if (width > maxColumns) throw new Error("The file exceeds the " + maxColumns + " column limit.");
  if (dataRecords.length * width > maxCells) {
    throw new Error("The file exceeds the " + maxCells.toLocaleString("en-IN") + " cell limit.");
  }

  const seenHeaders = new Map();
  let duplicateHeaderCount = 0;
  const headerLabels = Array.from({ length: width }, (_, index) => String(headerRecord[index] ?? "").trim());
  const headers = headerLabels.map((label, index) => {
    const isExtraColumn = hasHeader && index >= headerRecord.length;
    const base = isExtraColumn ? "Extra Column " + (index - headerRecord.length + 1) : label || "Column " + (index + 1);
    const count = (seenHeaders.get(base) ?? 0) + 1;
    seenHeaders.set(base, count);
    if (count > 1) duplicateHeaderCount += 1;
    return count > 1 ? base + " (" + count + ")" : base;
  });

  let shortRows = 0;
  let expandedRows = 0;
  const rows = dataRecords.map((record) => {
    if (record.length < width) shortRows += 1;
    if (hasHeader && record.length > headerRecord.length) expandedRows += 1;
    const normalized = record.slice(0, width);
    while (normalized.length < width) normalized.push("");
    return normalized;
  });

  const seenRows = new Set();
  let duplicateRows = 0;
  for (const record of rows) {
    const key = JSON.stringify(record);
    if (seenRows.has(key)) duplicateRows += 1;
    else seenRows.add(key);
  }

  const warnings = [];
  if (!hasHeader) warnings.push("No header row was used; generic column names were generated.");
  if (duplicateHeaderCount > 0) warnings.push(duplicateHeaderCount + " duplicate or repeated column name(s) were given unique labels.");
  if (shortRows > 0) warnings.push(shortRows + " short row(s) were padded with missing cells.");
  if (expandedRows > 0) warnings.push(expandedRows + " row(s) contained extra fields; extra columns were preserved.");
  if (skippedBlankRows > 0) warnings.push(skippedBlankRows + " blank line(s) were skipped.");
  if (text.includes("\uFFFD")) warnings.push("Replacement characters were found; confirm the file uses UTF-8 encoding.");

  return {
    headers,
    headerLabels,
    rows,
    rowCount: rows.length,
    columnCount: width,
    cellCount: rows.length * width,
    delimiter,
    hasHeader,
    duplicateRows,
    duplicateHeaderCount,
    skippedBlankRows,
    shortRows,
    expandedRows,
    warnings,
  };
}
