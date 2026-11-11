import { parseNumeric } from "./dataset-profile.js";

export function calculateCorrelations(dataset, profile, options = {}) {
  const minimumPairs = options.minimumPairs ?? 3;
  const lowSampleThreshold = options.lowSampleThreshold ?? 30;
  const numericColumns = profile.columns.filter((column) => column.type === "number");
  const results = [];

  for (let leftIndex = 0; leftIndex < numericColumns.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < numericColumns.length; rightIndex += 1) {
      const left = numericColumns[leftIndex];
      const right = numericColumns[rightIndex];
      const pairs = [];

      for (const row of dataset.rows) {
        const x = parseNumeric(row[left.index]);
        const y = parseNumeric(row[right.index]);
        if (x !== null && y !== null) pairs.push([x, y]);
      }

      if (pairs.length < minimumPairs) {
        results.push({
          xName: left.name,
          yName: right.name,
          correlation: null,
          nPairs: pairs.length,
          warning: "At least " + minimumPairs + " complete pairs are required.",
        });
        continue;
      }

      const meanX = pairs.reduce((total, pair) => total + pair[0], 0) / pairs.length;
      const meanY = pairs.reduce((total, pair) => total + pair[1], 0) / pairs.length;
      let covariance = 0;
      let varianceX = 0;
      let varianceY = 0;
      for (const [x, y] of pairs) {
        const dx = x - meanX;
        const dy = y - meanY;
        covariance += dx * dy;
        varianceX += dx * dx;
        varianceY += dy * dy;
      }

      const denominator = Math.sqrt(varianceX * varianceY);
      const correlation = denominator === 0 ? null : Math.max(-1, Math.min(1, covariance / denominator));
      const warning = correlation === null
        ? "Correlation is undefined when either column is constant."
        : pairs.length < lowSampleThreshold
          ? "Small sample; treat this as exploratory, not conclusive."
          : "Linear association only; correlation does not establish causation.";

      results.push({
        xName: left.name,
        yName: right.name,
        correlation,
        nPairs: pairs.length,
        warning,
      });
    }
  }

  return results;
}
