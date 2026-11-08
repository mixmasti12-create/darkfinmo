import type { ChartType, DatasetProfile, ParsedDataset } from "./data-studio.types";
import { parseNumeric } from "./dataset-profile.js";

interface ChartPoint {
  label: string;
  x: number;
  y: number;
}

interface DataChartProps {
  dataset: ParsedDataset;
  profile: DatasetProfile;
  chartType: ChartType;
  xColumn: string;
  yColumn: string;
}

function samplePoints(points: ChartPoint[], maximum: number) {
  if (points.length <= maximum) return points;
  const sampled: ChartPoint[] = [];
  for (let index = 0; index < maximum; index += 1) {
    const sourceIndex = Math.round((index * (points.length - 1)) / (maximum - 1));
    sampled.push(points[sourceIndex]);
  }
  return sampled;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(value);
}

function shorten(value: string, length = 14) {
  return value.length > length ? value.slice(0, length - 1) + "…" : value;
}

function buildPoints(
  dataset: ParsedDataset,
  profile: DatasetProfile,
  chartType: ChartType,
  xColumn: string,
  yColumn: string,
): ChartPoint[] {
  const xProfile = profile.columns.find((column) => column.name === xColumn);
  const yProfile = profile.columns.find((column) => column.name === yColumn);
  const xIndex = xProfile?.index ?? -1;
  const yIndex = yProfile?.index ?? -1;

  if (chartType === "histogram") {
    if (yIndex < 0 || yProfile?.type !== "number") return [];
    const values = dataset.rows.map((row) => parseNumeric(row[yIndex])).filter((value): value is number => value !== null);
    if (!values.length) return [];
    const minimum = values.reduce((best, value) => Math.min(best, value), Number.POSITIVE_INFINITY);
    const maximum = values.reduce((best, value) => Math.max(best, value), Number.NEGATIVE_INFINITY);
    const binCount = Math.min(12, Math.max(4, Math.ceil(Math.sqrt(values.length))));
    const width = maximum === minimum ? 1 : (maximum - minimum) / binCount;
    const counts = new Array<number>(binCount).fill(0);
    for (const value of values) {
      const index = maximum === minimum ? 0 : Math.min(binCount - 1, Math.floor((value - minimum) / width));
      counts[index] += 1;
    }
    return counts.map((count, index) => {
      const start = minimum + index * width;
      const end = maximum === minimum ? maximum : start + width;
      return { label: formatNumber(start) + "–" + formatNumber(end), x: index, y: count };
    });
  }

  if (chartType === "scatter") {
    if (xIndex < 0 || yIndex < 0 || xIndex === yIndex || xProfile?.type !== "number" || yProfile?.type !== "number") return [];
    const points: ChartPoint[] = [];
    dataset.rows.forEach((row, index) => {
      const x = parseNumeric(row[xIndex]);
      const y = parseNumeric(row[yIndex]);
      if (x !== null && y !== null) points.push({ label: "Row " + (index + 1), x, y });
    });
    return samplePoints(points, 500);
  }

  if (chartType === "bar") {
    if (xIndex < 0) return [];
    const groups = new Map<string, { total: number; count: number }>();
    for (const row of dataset.rows) {
      const label = String(row[xIndex] ?? "").trim() || "(blank)";
      const value = yIndex >= 0 && yProfile?.type === "number" ? parseNumeric(row[yIndex]) : 1;
      if (value === null) continue;
      const current = groups.get(label) ?? { total: 0, count: 0 };
      current.total += value;
      current.count += 1;
      groups.set(label, current);
    }
    return [...groups.entries()]
      .map(([label, values]) => ({
        label,
        x: 0,
        y: yIndex >= 0 && yProfile?.type === "number" ? values.total / values.count : values.count,
      }))
      .sort((left, right) => right.y - left.y)
      .slice(0, 20)
      .map((point, index) => ({ ...point, x: index }));
  }

  if (yIndex < 0 || yProfile?.type !== "number") return [];
  const points = dataset.rows.flatMap((row, index) => {
    const y = parseNumeric(row[yIndex]);
    if (y === null) return [];
    const label = xIndex >= 0 ? String(row[xIndex] ?? "").trim() || "Row " + (index + 1) : "Row " + (index + 1);
    return [{ label, x: index, y }];
  });
  return samplePoints(points, 250);
}

export function DataChart({ dataset, profile, chartType, xColumn, yColumn }: DataChartProps) {
  const points = buildPoints(dataset, profile, chartType, xColumn, yColumn);
  if (!points.length) {
    return <div className="ds-empty">Choose compatible columns to display this chart. Numeric columns are required for histograms, lines, and scatter plots.</div>;
  }

  const plotLeft = 58;
  const plotRight = 654;
  const plotTop = 18;
  const plotBottom = 206;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;
  const minX = points.reduce((value, point) => Math.min(value, point.x), Number.POSITIVE_INFINITY);
  const maxX = points.reduce((value, point) => Math.max(value, point.x), Number.NEGATIVE_INFINITY);
  const rawMinY = points.reduce((value, point) => Math.min(value, point.y), Number.POSITIVE_INFINITY);
  const rawMaxY = points.reduce((value, point) => Math.max(value, point.y), Number.NEGATIVE_INFINITY);
  const minY = chartType === "bar" || chartType === "histogram" ? 0 : rawMinY;
  const maxY = rawMaxY === minY ? minY + 1 : rawMaxY;
  const xRange = maxX === minX ? 1 : maxX - minX;
  const yRange = maxY - minY;
  const xFor = (value: number) => plotLeft + ((value - minX) / xRange) * plotWidth;
  const yFor = (value: number) => plotBottom - ((value - minY) / yRange) * plotHeight;
  const lineCoordinates = points.map((point) => xFor(point.x) + "," + yFor(point.y)).join(" ");
  const title = chartType.charAt(0).toUpperCase() + chartType.slice(1) + " chart";
  const description = chartType === "histogram"
    ? "Distribution of " + yColumn + " across " + points.length + " bins. The exact bin counts are listed in the table below."
    : chartType === "scatter"
      ? "Scatter plot of " + xColumn + " against " + yColumn + ". Each point is one complete pair; the table below lists plotted values."
      : chartType === "bar"
        ? "Bar chart grouped by " + xColumn + (yColumn ? " using the mean of " + yColumn + " where numeric." : " using row counts.") + " Exact values are listed below."
        : "Line chart of " + yColumn + " in original row order. The table below provides the plotted values.";
  const yTicks = Array.from({ length: 5 }, (_, index) => minY + (yRange * index) / 4);
  const xLabel = chartType === "scatter" ? xColumn : chartType === "histogram" ? yColumn : chartType === "bar" ? xColumn : xColumn || "Row order";
  const yLabel = chartType === "histogram" ? "Count" : chartType === "bar" && !profile.columns.find((column) => column.name === yColumn) ? "Count" : yColumn;

  return (
    <div className="ds-chart">
      <div className="ds-chart-heading">
        <h3>{title}</h3>
        <p id="ds-chart-description">{description}</p>
      </div>
      <div className="ds-chart-svg-wrap">
        <svg viewBox="0 0 680 250" role="img" aria-labelledby="ds-chart-title ds-chart-desc">
          <title id="ds-chart-title">{title}</title>
          <desc id="ds-chart-desc">{description}</desc>
          <g aria-hidden="true">
            {yTicks.map((tick, index) => (
              <g key={index}>
                <line x1={plotLeft} x2={plotRight} y1={yFor(tick)} y2={yFor(tick)} className="ds-chart-grid" />
                <text x={plotLeft - 9} y={yFor(tick) + 4} textAnchor="end" className="ds-chart-axis">{formatNumber(tick)}</text>
              </g>
            ))}
            <line x1={plotLeft} x2={plotRight} y1={plotBottom} y2={plotBottom} className="ds-chart-axis-line" />
            <text x={plotLeft} y="238" className="ds-chart-axis">{shorten(points[0].label)}</text>
            <text x={plotRight} y="238" textAnchor="end" className="ds-chart-axis">{shorten(points[points.length - 1].label)}</text>
            <text x="15" y="14" className="ds-chart-axis">{shorten(yLabel || "Value", 22)}</text>
            <text x={plotRight} y="248" textAnchor="end" className="ds-chart-axis">{shorten(xLabel || "Row", 22)}</text>
          </g>
          {chartType === "bar" || chartType === "histogram" ? (
            <g>
              {points.map((point, index) => {
                const slot = plotWidth / points.length;
                const width = Math.max(2, slot * 0.72);
                const x = plotLeft + index * slot + (slot - width) / 2;
                const y = yFor(point.y);
                return (
                  <g key={point.label + index}>
                    <rect x={x} y={y} width={width} height={Math.max(1, plotBottom - y)} className="ds-chart-bar" />
                    {points.length <= 12 ? <text x={x + width / 2} y={plotBottom + 17} textAnchor="middle" className="ds-chart-axis">{shorten(point.label, 10)}</text> : null}
                  </g>
                );
              })}
            </g>
          ) : chartType === "line" ? (
            <polyline points={lineCoordinates} className="ds-chart-line" />
          ) : (
            <g>
              {points.map((point, index) => (
                <circle key={index} cx={xFor(point.x)} cy={yFor(point.y)} r="3.2" className="ds-chart-point" />
              ))}
            </g>
          )}
        </svg>
      </div>
      <div className="ds-table-wrap">
        <table className="ds-table ds-chart-table">
          <caption>Chart data table — first {Math.min(points.length, 20)} plotted points</caption>
          <thead><tr><th scope="col">Label</th><th scope="col">X</th><th scope="col">Y</th></tr></thead>
          <tbody>
            {points.slice(0, 20).map((point, index) => (
              <tr key={point.label + index}><th scope="row">{point.label}</th><td>{formatNumber(point.x)}</td><td>{formatNumber(point.y)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
