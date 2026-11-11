import { parseNumeric, quantile } from "./dataset-profile.js";

function summarizeNumeric(values) {
  const count = values.length;
  if (count === 0) {
    return { count: 0, mean: null, median: null, sampleStdDev: null, min: null, q1: null, q3: null, max: null };
  }

  let mean = 0;
  let sumSquaredDeviations = 0;
  let seen = 0;
  for (const value of values) {
    seen += 1;
    const delta = value - mean;
    mean += delta / seen;
    const deltaAfterUpdate = value - mean;
    sumSquaredDeviations += delta * deltaAfterUpdate;
  }

  const sorted = [...values].sort((left, right) => left - right);
  return {
    count,
    mean,
    median: quantile(sorted, 0.5),
    sampleStdDev: count > 1 ? Math.sqrt(sumSquaredDeviations / (count - 1)) : null,
    min: sorted[0],
    q1: quantile(sorted, 0.25),
    q3: quantile(sorted, 0.75),
    max: sorted[sorted.length - 1],
  };
}

export function describeDataset(dataset, profile) {
  const numericColumns = [];
  const categoricalColumns = [];

  for (const column of profile.columns) {
    const values = dataset.rows.map((row) => String(row[column.index] ?? ""));
    if (column.type === "number") {
      const numbers = values.map(parseNumeric).filter((value) => value !== null);
      numericColumns.push({
        name: column.name,
        ...summarizeNumeric(numbers),
        missingCount: column.missingCount,
        invalidCount: column.invalidCount,
      });
      continue;
    }

    const frequencies = new Map();
    for (const value of values) {
      const normalized = value.trim();
      if (!normalized) continue;
      frequencies.set(normalized, (frequencies.get(normalized) ?? 0) + 1);
    }
    categoricalColumns.push({
      name: column.name,
      type: column.type,
      count: column.nonEmptyCount,
      uniqueCount: column.uniqueCount,
      frequencies: [...frequencies.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value))
        .slice(0, 10),
    });
  }

  return { numericColumns, categoricalColumns };
}
