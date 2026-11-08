export function quantile(values, probability) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const p = Math.max(0, Math.min(1, Number(probability)));
  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function summarizeNumeric(values) {
  const numbers = (Array.isArray(values) ? values : [])
    .map((value) => value === null || value === undefined || String(value).trim() === "" ? NaN : (typeof value === "number" ? value : Number(String(value).trim())))
    .filter(Number.isFinite);
  const count = numbers.length;
  if (!count) return { count: 0, missing: (values || []).length, mean: null, median: null, sampleSd: null, min: null, max: null, q1: null, q3: null };

  const scale = Math.max(1, ...numbers.map((value) => Math.abs(value)));
  const scaled = numbers.map((value) => value / scale);
  let meanScaled = 0;
  let sumSquares = 0;
  for (let index = 0; index < scaled.length; index += 1) {
    const delta = scaled[index] - meanScaled;
    meanScaled += delta / (index + 1);
    sumSquares += delta * (scaled[index] - meanScaled);
  }
  const mean = meanScaled * scale;
  const sorted = [...numbers].sort((a, b) => a - b);
  return {
    count,
    missing: (values || []).length - count,
    mean,
    median: quantile(sorted, 0.5),
    sampleSd: count > 1 ? Math.sqrt(sumSquares / (count - 1)) * scale : null,
    min: sorted[0],
    max: sorted.at(-1),
    q1: quantile(sorted, 0.25),
    q3: quantile(sorted, 0.75),
  };
}

export function summarizeCategorical(values, limit = 10) {
  const list = Array.isArray(values) ? values : [];
  const frequencies = new Map();
  let missing = 0;
  for (const raw of list) {
    const value = String(raw ?? "").trim();
    if (!value) { missing += 1; continue; }
    frequencies.set(value, (frequencies.get(value) || 0) + 1);
  }
  const entries = [...frequencies.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  return { count: list.length - missing, missing, distinct: frequencies.size, frequencies: entries.slice(0, limit) };
}
