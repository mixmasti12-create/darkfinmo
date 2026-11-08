import { summarizeCategorical } from "./descriptive-stats.mjs";

function finiteValue(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function buildHistogram(values, requestedBins = 10) {
  const numbers = (values || []).map(finiteValue).filter((value) => value !== null);
  if (!numbers.length) return { bins: [], count: 0 };
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const binsCount = Math.max(1, Math.min(30, Math.floor(requestedBins) || 10));
  const width = max === min ? 1 : (max - min) / binsCount;
  const bins = Array.from({ length: binsCount }, (_, index) => ({
    start: min + index * width,
    end: index === binsCount - 1 ? max : min + (index + 1) * width,
    count: 0,
  }));
  for (const value of numbers) {
    const index = max === min ? 0 : Math.min(binsCount - 1, Math.floor((value - min) / width));
    bins[index].count += 1;
  }
  return { bins, count: numbers.length };
}

export function buildCategoryBars(values, limit = 12) {
  const summary = summarizeCategorical(values, limit);
  return { bars: summary.frequencies, count: summary.count, missing: summary.missing };
}

export function buildScatterData(xValues, yValues) {
  if (!Array.isArray(xValues) || !Array.isArray(yValues) || xValues.length !== yValues.length) {
    throw new TypeError("Scatter columns must have equal lengths.");
  }
  return xValues.map((x, index) => ({ x: finiteValue(x), y: finiteValue(yValues[index]), row: index + 1 }))
    .filter((point) => point.x !== null && point.y !== null);
}

export function buildLineData(xValues, yValues) {
  if (!Array.isArray(xValues) || !Array.isArray(yValues) || xValues.length !== yValues.length) {
    throw new TypeError("Line columns must have equal lengths.");
  }
  return xValues.map((x, index) => ({ x: String(x ?? ""), y: finiteValue(yValues[index]), row: index + 1 }))
    .filter((point) => point.x.trim() !== "" && point.y !== null);
}
