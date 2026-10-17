const MAX_BYTES = 16 * 1024;
const MIN_ROWS = 20;
const MAX_ROWS = 200;
const SYMBOL = /^[A-Z0-9][A-Z0-9 ._:-]{0,31}$/;
function fail(code, message) { const error = new Error(message); error.code = code; return error; }

function normalizeZonedTimestamp(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const hour = Number(match[4]), minute = Number(match[5]), second = Number(match[6] || 0);
  const offsetHour = Number(match[10] || 0), offsetMinute = Number(match[11] || 0);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] ||
      hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}

function parseRecords(source) {
  const records = [];
  let record = [], field = '', quoted = false, closedQuote = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1; }
        else { quoted = false; closedQuote = true; }
      } else field += ch;
      continue;
    }
    if (closedQuote && ch !== ',' && ch !== '\r' && ch !== '\n' && ch !== ' ' && ch !== '\t') {
      throw fail('malformed_csv', 'Unexpected content after a closing quote.');
    }
    if (ch === '"') {
      if (field.length !== 0 || closedQuote) throw fail('malformed_csv', 'A quote appeared in an unquoted CSV field.');
      quoted = true; continue;
    }
    if (ch === ',') { record.push(field.trim()); field = ''; closedQuote = false; continue; }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      record.push(field.trim());
      if (record.some((value) => value !== '')) records.push(record);
      record = []; field = ''; closedQuote = false; continue;
    }
    if (closedQuote && (ch === ' ' || ch === '\t')) continue;
    field += ch;
  }
  if (quoted) throw fail('malformed_csv', 'The CSV ends inside a quoted field.');
  record.push(field.trim());
  if (record.some((value) => value !== '')) records.push(record);
  return records;
}

/** Parse a bounded caller-supplied timestamp,close CSV; never writes or forecasts. */
export function parseCloseSeriesCsv(csv, symbol) {
  if (typeof csv !== 'string' || csv.trim() === '') throw fail('empty_csv', 'Choose a non-empty CSV file.');
  if (new TextEncoder().encode(csv).byteLength > MAX_BYTES) throw fail('csv_too_large', 'CSV must be 16 KiB or smaller.');
  if (typeof symbol !== 'string' || !SYMBOL.test(symbol.trim().toUpperCase())) {
    throw fail('invalid_symbol', 'Enter a symbol using 1–32 letters, digits, spaces, dots, underscores, colons, or hyphens.');
  }
  const records = parseRecords(csv.replace(/^\uFEFF/, ''));
  if (records.length < 2) throw fail('missing_rows', 'CSV needs a header row and timestamped data rows.');
  const headers = records[0].map((v) => v.toLowerCase());
  if (headers.length !== 2 || new Set(headers).size !== 2 || !headers.includes('timestamp') || !headers.includes('close')) {
    throw fail('invalid_header', 'The header must contain exactly two columns: timestamp,close (either order).');
  }
  const timeIndex = headers.indexOf('timestamp'), closeIndex = headers.indexOf('close');
  const rows = records.slice(1);
  if (rows.length < MIN_ROWS) throw fail('insufficient_observations', `At least ${MIN_ROWS} non-empty data rows are required.`);
  if (rows.length > MAX_ROWS) throw fail('too_many_observations', `No more than ${MAX_ROWS} data rows are allowed per import.`);
  const points = rows.map((row, i) => {
    if (row.length !== 2) throw fail('invalid_row', `Row ${i + 2} must contain exactly two columns.`);
    const timestamp = row[timeIndex];
    const normalizedTimestamp = normalizeZonedTimestamp(timestamp);
    if (!normalizedTimestamp) {
      throw fail('invalid_timestamp', `Row ${i + 2} timestamp must be a real ISO 8601 date/time with an explicit timezone, such as 2026-01-02T09:15:00+05:30.`);
    }
    if (!row[closeIndex]) throw fail('invalid_close', `Row ${i + 2} has an empty close.`);
    const close = Number(row[closeIndex]);
    if (!Number.isFinite(close) || close <= 0) throw fail('invalid_close', `Row ${i + 2} close must be a finite positive number.`);
    return { timestamp: normalizedTimestamp, close };
  });
  for (let i = 1; i < points.length; i += 1) {
    if (Date.parse(points[i].timestamp) <= Date.parse(points[i - 1].timestamp)) {
      throw fail('invalid_timestamp_order', 'Rows must be strictly chronological; duplicate timestamps are not allowed.');
    }
  }
  return { symbol: symbol.trim().toUpperCase(), points };
}
