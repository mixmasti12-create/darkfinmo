import { quantile } from "./descriptive-stats.mjs";

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[Tt ][0-2]\d:[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-][0-2]\d:[0-5]\d)?)?$/;

function unique(values) { return new Set(values.filter((value) => value !== "")).size; }
function stableFingerprint(dataset) {
  const input = JSON.stringify([dataset.headers, dataset.rows]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return "fnv1a32-" + (hash >>> 0).toString(16).padStart(8, "0");
}

function inferColumn(values) {
  const present = values.filter((value) => String(value ?? "").trim() !== "");
  const distinctCount = unique(present);
  if (!present.length) return { type: "empty", numericFailures: 0, distinctCount };
  const numericCount = present.filter((value) => NUMERIC.test(String(value).trim()) && Number.isFinite(Number(value))).length;
  if (numericCount === present.length) return { type: "numeric", numericFailures: 0, distinctCount };
  const dateCount = present.filter((value) => ISO_DATE.test(String(value).trim()) && Number.isFinite(Date.parse(value))).length;
  if (dateCount === present.length) return { type: "date", numericFailures: 0, distinctCount };
  const booleanCount = present.filter((value) => /^(true|false|yes|no)$/i.test(String(value).trim())).length;
  if (booleanCount === present.length) return { type: "boolean", numericFailures: 0, distinctCount };
  return {
    type: distinctCount <= 20 || distinctCount / present.length <= 0.2 ? "categorical" : "text",
    numericFailures: numericCount > 0 && numericCount / present.length >= 0.5 ? present.length - numericCount : 0,
    distinctCount,
  };
}

function outlierCount(values) {
  const numbers = values.filter((value) => value !== null && value !== undefined && String(value).trim() !== "").map(Number).filter(Number.isFinite);
  if (numbers.length < 4) return 0;
  const q1 = quantile(numbers, 0.25);
  const q3 = quantile(numbers, 0.75);
  const spread = q3 - q1;
  if (spread === 0) return 0;
  const low = q1 - 1.5 * spread;
  const high = q3 + 1.5 * spread;
  return numbers.filter((value) => value < low || value > high).length;
}

export function profileDataset(dataset) {
  if (!dataset || !Array.isArray(dataset.rows) || !Array.isArray(dataset.columns)) {
    throw new TypeError("Provide a parsed tabular dataset.");
  }
  const columns = dataset.columns.map((column) => {
    const values = dataset.rows.map((row) => row[column.index] ?? "");
    const inference = inferColumn(values);
    const nonEmptyCount = values.filter((value) => String(value).trim() !== "").length;
    return {
      ...column,
      inferredType: inference.type,
      nonEmptyCount,
      missingCount: values.length - nonEmptyCount,
      distinctCount: inference.distinctCount,
      numericParseFailures: inference.numericFailures,
      outlierCount: inference.type === "numeric" ? outlierCount(values.filter((value) => value !== "")) : 0,
    };
  });

  const duplicateRows = new Map();
  for (const row of dataset.rows) {
    const key = JSON.stringify(row);
    duplicateRows.set(key, (duplicateRows.get(key) || 0) + 1);
  }
  const duplicateRowCount = [...duplicateRows.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  const constantColumns = columns.filter((column) => column.nonEmptyCount > 0 && column.distinctCount <= 1).map((column) => column.name);
  const missingCells = columns.reduce((sum, column) => sum + column.missingCount, 0);
  const parseFailures = columns.reduce((sum, column) => sum + column.numericParseFailures, 0);
  const outliers = columns.reduce((sum, column) => sum + column.outlierCount, 0);

  return {
    rowCount: dataset.rowCount,
    columnCount: dataset.columnCount,
    columns,
    quality: {
      missingCells,
      duplicateRows: duplicateRowCount,
      duplicateHeaders: dataset.duplicateHeaders || [],
      constantColumns,
      numericParseFailures: parseFailures,
      potentialOutliers: outliers,
    },
    fingerprint: stableFingerprint(dataset),
    fingerprintMethod: "non-cryptographic FNV-1a 32-bit over normalized table content",
  };
}
