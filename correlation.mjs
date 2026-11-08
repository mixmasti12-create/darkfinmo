function toNumber(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function pearsonCorrelation(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    throw new TypeError("Correlation columns must be arrays with equal lengths.");
  }
  const pairs = [];
  for (let i = 0; i < left.length; i += 1) {
    const x = toNumber(left[i]);
    const y = toNumber(right[i]);
    if (x !== null && y !== null) pairs.push([x, y]);
  }
  const n = pairs.length;
  if (n < 3) return { n, value: null, reason: "At least 3 complete numeric pairs are required." };
  const meanX = pairs.reduce((sum, pair) => sum + pair[0], 0) / n;
  const meanY = pairs.reduce((sum, pair) => sum + pair[1], 0) / n;
  let covariance = 0, varianceX = 0, varianceY = 0;
  for (const [x, y] of pairs) {
    covariance += (x - meanX) * (y - meanY);
    varianceX += (x - meanX) ** 2;
    varianceY += (y - meanY) ** 2;
  }
  if (varianceX === 0 || varianceY === 0) return { n, value: null, reason: "Correlation is undefined for a constant column." };
  return { n, value: covariance / Math.sqrt(varianceX * varianceY), reason: null };
}

export function correlationMatrix(dataset, columnIndices) {
  const selected = columnIndices || dataset.columns
    .filter((column) => column.inferredType === "numeric")
    .map((column) => column.index);
  return selected.map((leftIndex) => ({
    index: leftIndex,
    pairs: selected.map((rightIndex) => ({
      index: rightIndex,
      ...pearsonCorrelation(
        dataset.rows.map((row) => row[leftIndex] ?? ""),
        dataset.rows.map((row) => row[rightIndex] ?? ""),
      ),
    })),
  }));
}
