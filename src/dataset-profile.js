export function parseNumeric(value) {
  const text = String(value ?? "").trim();
  if (!text || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function parseBoolean(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (text === "true" || text === "yes") return true;
  if (text === "false" || text === "no") return false;
  return null;
}

function isIsoDate(value) {
  const text = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:[Tt ][0-2]\d:[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:[Zz]|[+-][0-2]\d:[0-5]\d)?)?$/.test(text)) {
    return false;
  }
  return Number.isFinite(Date.parse(text));
}

export function quantile(values, probability) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const bounded = Math.max(0, Math.min(1, probability));
  const position = (sorted.length - 1) * bounded;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] + (sorted[upper] - sorted[lower]) * weight;
}

export function profileDataset(dataset) {
  const warnings = [...dataset.warnings];
  const columns = dataset.headers.map((name, index) => {
    const values = dataset.rows.map((row) => String(row[index] ?? ""));
    const nonEmpty = values.filter((value) => value.trim() !== "");
    const missingCount = values.length - nonEmpty.length;
    const numericValues = nonEmpty.map(parseNumeric);
    const numericCount = numericValues.filter((value) => value !== null).length;
    const booleanCount = nonEmpty.filter((value) => parseBoolean(value) !== null).length;
    const dateCount = nonEmpty.filter(isIsoDate).length;

    let type = "empty";
    if (nonEmpty.length > 0) {
      if (numericCount === nonEmpty.length || numericCount / nonEmpty.length >= 0.9) {
        type = "number";
      } else if (booleanCount === nonEmpty.length) {
        type = "boolean";
      } else if (dateCount === nonEmpty.length) {
        type = "date";
      } else if (numericCount > 0) {
        type = "mixed";
      } else {
        type = "text";
      }
    }

    const uniqueCount = new Set(nonEmpty).size;
    const validNumbers = numericValues.filter((value) => value !== null);
    let outlierCount = 0;
    if (type === "number" && validNumbers.length >= 4) {
      const firstQuartile = quantile(validNumbers, 0.25);
      const thirdQuartile = quantile(validNumbers, 0.75);
      const spread = thirdQuartile - firstQuartile;
      const lowerFence = firstQuartile - 1.5 * spread;
      const upperFence = thirdQuartile + 1.5 * spread;
      outlierCount = validNumbers.filter((value) => value < lowerFence || value > upperFence).length;
    }

    if (type === "mixed") {
      warnings.push('Column "' + name + '" mixes numeric and non-numeric values; numeric statistics were not inferred.');
    }

    return {
      index,
      name,
      type,
      nonEmptyCount: nonEmpty.length,
      missingCount,
      invalidCount: type === "number" ? nonEmpty.length - numericCount : 0,
      uniqueCount,
      isConstant: nonEmpty.length > 0 && uniqueCount <= 1,
      outlierCount,
    };
  });

  if (dataset.duplicateRows > 0) warnings.push(dataset.duplicateRows + " duplicate row(s) were found.");
  const missingCellCount = columns.reduce((total, column) => total + column.missingCount, 0);
  if (missingCellCount > 0) warnings.push(missingCellCount + " missing cell(s) were found.");

  return {
    rowCount: dataset.rowCount,
    columnCount: dataset.columnCount,
    missingCellCount,
    duplicateRowCount: dataset.duplicateRows,
    duplicateHeaderCount: dataset.duplicateHeaderCount,
    columns,
    warnings,
  };
}
