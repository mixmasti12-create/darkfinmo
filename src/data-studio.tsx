import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { parseTabularCsv, type ParsedTabularDataset } from "../tabular-csv.mjs";
import { profileDataset, type DatasetProfile } from "../dataset-profile.mjs";
import { summarizeNumeric, summarizeCategorical } from "../descriptive-stats.mjs";
import { correlationMatrix } from "../correlation.mjs";
import { buildHistogram, buildCategoryBars, buildScatterData, buildLineData } from "../data-chart.mjs";
import "./data-studio.css";

type ChartKind = "histogram" | "categories" | "scatter" | "line";
type NumericSummary = ReturnType<typeof summarizeNumeric>;

function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function downloadText(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeCsv(value: unknown) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function MiniBarChart({ values, labels, title }: { values: number[]; labels: string[]; title: string }) {
  const max = Math.max(1, ...values);
  const width = 620, height = 220, left = 38, right = 10, top = 18, bottom = 42;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const slot = values.length ? plotWidth / values.length : plotWidth;
  return (
    <svg className="ds-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
      <line x1={left} y1={top + plotHeight} x2={width - right} y2={top + plotHeight} stroke="var(--line)" />
      {values.map((value, index) => {
        const barHeight = (value / max) * plotHeight;
        const x = left + index * slot + slot * 0.12;
        const y = top + plotHeight - barHeight;
        return <g key={index}>
          <rect x={x} y={y} width={Math.max(2, slot * 0.76)} height={barHeight} rx="3" fill="var(--mint)" />
          <text x={x + slot * 0.38} y={Math.max(12, y - 5)} textAnchor="middle">{value}</text>
          <text x={x + slot * 0.38} y={height - 12} textAnchor="middle">{labels[index]?.slice(0, 12) ?? ""}</text>
        </g>;
      })}
    </svg>
  );
}

function ScatterChart({ points }: { points: Array<{ x: number; y: number; row: number }> }) {
  const width = 620, height = 220, left = 44, right = 16, top = 16, bottom = 34;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const xSpan = maxX - minX || 1, ySpan = maxY - minY || 1;
  return (
    <svg className="ds-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Scatter plot of selected numeric columns">
      <line x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} stroke="var(--line)" />
      <line x1={left} y1={top} x2={left} y2={height - bottom} stroke="var(--line)" />
      {points.map((point) => (
        <circle key={point.row} cx={left + ((point.x - minX) / xSpan) * (width - left - right)}
          cy={top + (1 - (point.y - minY) / ySpan) * (height - top - bottom)}
          r="3.2" fill="var(--mint)" opacity="0.8">
          <title>{`Row ${point.row}: ${point.x}, ${point.y}`}</title>
        </circle>
      ))}
      <text x={left} y={height - 8}>{formatNumber(minX)}</text>
      <text x={width - right} y={height - 8} textAnchor="end">{formatNumber(maxX)}</text>
      <text x={left - 5} y={top + 8} textAnchor="end">{formatNumber(maxY)}</text>
      <text x={left - 5} y={height - bottom} textAnchor="end">{formatNumber(minY)}</text>
    </svg>
  );
}

function LineChart({ points }: { points: Array<{ x: string; y: number; row: number }> }) {
  const width = 620, height = 220, left = 48, right = 16, top = 16, bottom = 36;
  const ys = points.map((point) => point.y);
  const minY = Math.min(...ys), maxY = Math.max(...ys), spanY = maxY - minY || 1;
  const coords = points.map((point, index) => ({
    ...point,
    px: left + (points.length <= 1 ? 0 : index / (points.length - 1)) * (width - left - right),
    py: top + (1 - (point.y - minY) / spanY) * (height - top - bottom),
  }));
  const path = coords.map((point, index) => (index === 0 ? "M" : "L") + point.px + "," + point.py).join(" ");
  return (
    <svg className="ds-chart" viewBox="0 0 620 220" role="img" aria-label="Line chart in original row order">
      <line x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} stroke="var(--line)" />
      <line x1={left} y1={top} x2={left} y2={height - bottom} stroke="var(--line)" />
      <path d={path} fill="none" stroke="var(--mint)" strokeWidth="2.5" strokeLinejoin="round" />
      {coords.map((point) => <circle key={point.row} cx={point.px} cy={point.py} r="2.7" fill="var(--mint)"><title>{"Row " + point.row + ": " + point.x + ", " + point.y}</title></circle>)}
      <text x={left} y={height - 8}>{points[0]?.x.slice(0, 18) ?? ""}</text>
      <text x={width - right} y={height - 8} textAnchor="end">{points[points.length - 1]?.x.slice(0, 18) ?? ""}</text>
      <text x={left - 6} y={top + 8} textAnchor="end">{formatNumber(maxY)}</text>
      <text x={left - 6} y={height - bottom} textAnchor="end">{formatNumber(minY)}</text>
    </svg>
  );
}
export function DataStudio() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dataset, setDataset] = useState<ParsedTabularDataset | null>(null);
  const [profile, setProfile] = useState<DatasetProfile | null>(null);
  const [fileName, setFileName] = useState("");
  const [loadedAt, setLoadedAt] = useState("");
  const [status, setStatus] = useState("Choose a CSV file to start a local analysis.");
  const [error, setError] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selectedColumn, setSelectedColumn] = useState("");
  const [chartKind, setChartKind] = useState<ChartKind>("histogram");
  const [scatterX, setScatterX] = useState("");
  const [scatterY, setScatterY] = useState("");
  const [lineX, setLineX] = useState("");
  const [lineY, setLineY] = useState("");

  const numericColumns = useMemo(() => profile?.columns.filter((column) => column.inferredType === "numeric") ?? [], [profile]);
  const lineXColumns = useMemo(() => profile?.columns.filter((column) => column.inferredType === "numeric" || column.inferredType === "date") ?? [], [profile]);
  const selectedProfile = profile?.columns.find((column) => String(column.index) === selectedColumn);
  const selectedValues = dataset && selectedProfile ? dataset.rows.map((row) => row[selectedProfile.index] ?? "") : [];
  const numericSummary: NumericSummary | null = selectedProfile?.inferredType === "numeric" ? summarizeNumeric(selectedValues) : null;
  const categoricalSummary = selectedProfile && selectedProfile.inferredType !== "numeric" ? summarizeCategorical(selectedValues) : null;
  const correlations = useMemo(() => {
    if (!dataset || numericColumns.length < 2) return [];
    return correlationMatrix({ ...dataset, columns: profile?.columns ?? [] }, numericColumns.slice(0, 6).map((column) => column.index));
  }, [dataset, profile, numericColumns]);

  const histogram = selectedProfile?.inferredType === "numeric" ? buildHistogram(selectedValues) : null;
  const categoryBars = selectedProfile && selectedProfile.inferredType !== "numeric" ? buildCategoryBars(selectedValues) : null;
  const scatterPoints = dataset && scatterX !== "" && scatterY !== ""
    ? buildScatterData(dataset.rows.map((row) => row[Number(scatterX)] ?? ""), dataset.rows.map((row) => row[Number(scatterY)] ?? ""))
    : [];
  const linePoints = dataset && lineX !== "" && lineY !== ""
    ? buildLineData(dataset.rows.map((row) => row[Number(lineX)] ?? ""), dataset.rows.map((row) => row[Number(lineY)] ?? ""))
    : [];

  async function loadFile(file?: File) {
    if (!file) return;
    setError(false);
    setStatus("Reading and profiling the CSV in this browser…");
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Only .csv files are accepted in Data Studio v1.");
      if (file.size > 5 * 1024 * 1024) throw new Error("The file exceeds the 5 MiB limit.");
      const parsed = parseTabularCsv(new Uint8Array(await file.arrayBuffer()));
      const nextProfile = profileDataset(parsed);
      setDataset(parsed);
      setProfile(nextProfile);
      setFileName(file.name.slice(0, 120));
      setLoadedAt(new Date().toISOString());
      const firstNumeric = nextProfile.columns.find((column) => column.inferredType === "numeric");
      const firstDate = nextProfile.columns.find((column) => column.inferredType === "date");
      const lineXColumn = firstDate ?? firstNumeric;
      const lineYColumn = nextProfile.columns.find((column) => column.inferredType === "numeric" && column.index !== lineXColumn?.index) ?? firstNumeric;
      setLineX(lineXColumn ? String(lineXColumn.index) : "");
      setLineY(lineYColumn ? String(lineYColumn.index) : "");
      const firstCategorical = nextProfile.columns.find((column) => column.inferredType === "categorical");
      setSelectedColumn(firstNumeric ? String(firstNumeric.index) : firstCategorical ? String(firstCategorical.index) : String(nextProfile.columns[0]?.index ?? ""));
      setScatterX(firstNumeric ? String(firstNumeric.index) : "");
      setScatterY(nextProfile.columns.find((column) => column.inferredType === "numeric" && column.index !== firstNumeric?.index)?.index.toString() ?? "");
      setChartKind(firstNumeric ? "histogram" : "categories");
      setStatus(`Loaded ${parsed.rowCount.toLocaleString()} rows and ${parsed.columnCount} columns. All processing stayed in this browser.`);
    } catch (reason) {
      setDataset(null);
      setProfile(null);
      setFileName("");
      setLoadedAt("");
      setStatus(reason instanceof Error ? reason.message : "The CSV could not be parsed.");
      setError(true);
    }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    void loadFile(event.target.files?.[0]);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void loadFile(event.dataTransfer.files?.[0]);
  }

  function exportSummary() {
    if (!profile) return;
    const lines: unknown[][] = [["column", "type", "non_empty", "missing", "distinct", "mean", "median", "sample_sd", "min", "max", "q1", "q3", "outliers"]];
    for (const column of profile.columns) {
      const values = dataset?.rows.map((row) => row[column.index] ?? "") ?? [];
      const summary = column.inferredType === "numeric" ? summarizeNumeric(values) : null;
      lines.push([
        column.name, column.inferredType, column.nonEmptyCount, column.missingCount, column.distinctCount,
        summary?.mean ?? "", summary?.median ?? "", summary?.sampleSd ?? "", summary?.min ?? "", summary?.max ?? "",
        summary?.q1 ?? "", summary?.q3 ?? "", column.outlierCount,
      ]);
    }
    downloadText("darkfinmo-data-studio-summary.csv", lines.map((line) => line.map(escapeCsv).join(",")).join("\n"), "text/csv;charset=utf-8");
  }

  function exportMetadata() {
    if (!profile || !dataset) return;
    const metadata = {
      report: "DarkFinmo Data Studio v1",
      createdAt: new Date().toISOString(),
      fileName,
      rowCount: profile.rowCount,
      columnCount: profile.columnCount,
      delimiter: dataset.delimiter,
      byteLength: dataset.byteLength,
      fingerprint: profile.fingerprint,
      fingerprintMethod: profile.fingerprintMethod,
      quality: profile.quality,
      columns: profile.columns,
      privacy: "Raw file contents are not included. Analysis ran in the browser; no upload or persistent storage was used.",
      method: "Deterministic schema inference, descriptive statistics, IQR outlier flags and pairwise Pearson correlation.",
      limitations: ["Outliers are review flags, not errors.", "Correlation does not establish causation.", "Inferred column types may require user review."],
    };
    downloadText("darkfinmo-data-studio-metadata.json", JSON.stringify(metadata, null, 2), "application/json;charset=utf-8");
  }

  return (
    <div className="dataStudio">
      <div className="pagehead">
        <div><div className="eyebrow">General-purpose data analysis</div><h1>Data Studio</h1>
          <p className="sub">Import a dataset, inspect quality, calculate reproducible statistics, explore correlations, and export a summary.</p>
        </div>
        <span className="badge">Local-first · no API upload</span>
      </div>
      <div className="notice"><div><strong>Privacy boundary:</strong> CSV parsing and analysis run in this browser. The file is not sent to DarkFinmo or an AI provider and is not saved to browser storage. CSV only · up to 5 MiB, 10,000 rows and 100 columns.</div></div>
      <div className={`ds-upload ${dragging ? "dragging" : ""}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)} onDrop={onDrop}>
        <strong>Drop a CSV dataset here</strong>
        <span className="ds-muted">or choose a file from this device. UTF-8, quoted fields, comma/semicolon/tab delimiters are supported.</span>
        <div className="ds-actions">
          <input ref={inputRef} type="file" accept=".csv,text/csv" onChange={onInputChange} aria-label="Choose CSV dataset" />
          {dataset && <button type="button" className="btn small" onClick={() => { setDataset(null); setProfile(null); setFileName(""); setLoadedAt(""); setStatus("Dataset cleared from this page's memory."); }}>Clear dataset</button>}
        </div>
        <div className={`ds-status ${error ? "error" : ""}`} role="status" aria-live="polite">{status}</div>
      </div>
      {dataset && profile && <>
        <div className="row" style={{justifyContent:"space-between",flexWrap:"wrap"}}>
          <div><strong>{fileName}</strong><div className="ds-muted">{dataset.byteLength.toLocaleString()} bytes · delimiter: {dataset.delimiter === "tab" ? "tab" : dataset.delimiter === ";" ? "semicolon" : "comma"} · loaded at {loadedAt}</div></div>
          <div className="ds-actions"><button className="btn small" type="button" onClick={exportSummary}>Export summary CSV</button><button className="btn small" type="button" onClick={exportMetadata}>Export metadata JSON</button></div>
        </div>
        <div className="ds-metrics">
          <div className="ds-metric"><span>Rows</span><strong>{profile.rowCount.toLocaleString()}</strong></div>
          <div className="ds-metric"><span>Columns</span><strong>{profile.columnCount}</strong></div>
          <div className="ds-metric"><span>Missing cells</span><strong>{profile.quality.missingCells.toLocaleString()}</strong></div>
          <div className="ds-metric"><span>Duplicate rows</span><strong>{profile.quality.duplicateRows.toLocaleString()}</strong></div>
        </div>
        <div className="card">
          <div className="cardhead"><h2>Dataset quality report</h2><span className="badge">Fingerprint {profile.fingerprint}</span></div>
          <div className="ds-grid">
            <div><strong>Potential issues</strong><ul>
              <li>Duplicate headers: {profile.quality.duplicateHeaders.length ? profile.quality.duplicateHeaders.join(", ") : "none detected"}</li>
              <li>Constant columns: {profile.quality.constantColumns.length ? profile.quality.constantColumns.join(", ") : "none detected"}</li>
              <li>Numeric parse failures: {profile.quality.numericParseFailures}</li>
              <li>Potential IQR outliers: {profile.quality.potentialOutliers}</li>
            </ul></div>
            <div><strong>Interpretation</strong><p className="ds-muted">Outliers are flags for review, not automatically bad data. Missing values remain missing. No rows or cells have been silently deleted or imputed.</p></div>
          </div>
        </div>
        <div className="card">
          <div className="cardhead"><h2>Schema and inferred types</h2><span className="badge">{profile.columns.length} columns</span></div>
          <div className="ds-scroll"><table className="ds-table"><thead><tr><th>Column</th><th>Inferred type</th><th>Non-empty</th><th>Missing</th><th>Distinct</th><th>Outliers</th></tr></thead><tbody>
            {profile.columns.map((column) => <tr key={column.key}><td>{column.name}</td><td>{column.inferredType}</td><td>{column.nonEmptyCount}</td><td>{column.missingCount}</td><td>{column.distinctCount}</td><td>{column.outlierCount || "—"}</td></tr>)}
          </tbody></table></div>
        </div>
        <div className="ds-grid">
          <div className="card">
            <div className="cardhead"><h2>Column statistics</h2></div>
            <label htmlFor="dsColumn">Select a column</label>
            <select id="dsColumn" className="ds-select" value={selectedColumn} onChange={(event) => setSelectedColumn(event.target.value)}>
              {profile.columns.map((column) => <option key={column.key} value={column.index}>{column.name} · {column.inferredType}</option>)}
            </select>
            {numericSummary && <div className="ds-scroll"><table className="ds-table"><tbody>
              <tr><th>Count / missing</th><td>{numericSummary.count} / {numericSummary.missing}</td></tr>
              <tr><th>Mean</th><td>{formatNumber(numericSummary.mean)}</td></tr><tr><th>Median</th><td>{formatNumber(numericSummary.median)}</td></tr>
              <tr><th>Sample SD</th><td>{formatNumber(numericSummary.sampleSd)}</td></tr><tr><th>Min / max</th><td>{formatNumber(numericSummary.min)} / {formatNumber(numericSummary.max)}</td></tr>
              <tr><th>Q1 / Q3</th><td>{formatNumber(numericSummary.q1)} / {formatNumber(numericSummary.q3)}</td></tr>
            </tbody></table></div>}
            {categoricalSummary && <div className="ds-scroll"><table className="ds-table"><thead><tr><th>Value</th><th>Frequency</th></tr></thead><tbody>{categoricalSummary.frequencies.map((item) => <tr key={item.value}><td>{item.value}</td><td>{item.count}</td></tr>)}</tbody></table><p className="ds-muted">{categoricalSummary.distinct} distinct values · {categoricalSummary.missing} missing</p></div>}
          </div>
          <div className="card">
            <div className="cardhead"><h2>Visual exploration</h2></div>
            <label htmlFor="dsChartKind">Chart type</label>
            <select id="dsChartKind" className="ds-select" value={chartKind} onChange={(event) => setChartKind(event.target.value as ChartKind)}>
              {numericSummary && <option value="histogram">Histogram</option>}
              {categoricalSummary && <option value="categories">Category frequencies</option>}
              {numericColumns.length >= 2 && <option value="scatter">Scatter plot</option>}
              {((lineXColumns.some((column) => column.inferredType === "date") && numericColumns.length >= 1) || numericColumns.length >= 2) && <option value="line">Line chart</option>}
            </select>
            {chartKind === "histogram" && histogram && <><MiniBarChart values={histogram.bins.map((bin) => bin.count)} labels={histogram.bins.map((bin) => `${formatNumber(bin.start)}–${formatNumber(bin.end)}`)} title="Histogram of selected numeric column" /><p className="ds-legend">Histogram of {histogram.count} numeric values. Bin boundaries are shown below the bars.</p></>}
            {chartKind === "categories" && categoryBars && <><MiniBarChart values={categoryBars.bars.map((bar) => bar.count)} labels={categoryBars.bars.map((bar) => bar.value)} title="Category frequency chart" /><p className="ds-legend">Top categories by frequency; {categoryBars.missing} blank values are excluded from bars.</p></>}
            {chartKind === "line" && lineXColumns.length > 0 && numericColumns.length > 0 && <>
              <div className="ds-grid">
                <div><label htmlFor="dsLineX">X / time column</label><select id="dsLineX" className="ds-select" value={lineX} onChange={(event) => setLineX(event.target.value)}>{lineXColumns.map((column) => <option key={column.key} value={column.index}>{column.name} · {column.inferredType}</option>)}</select></div>
                <div><label htmlFor="dsLineY">Numeric Y column</label><select id="dsLineY" className="ds-select" value={lineY} onChange={(event) => setLineY(event.target.value)}>{numericColumns.map((column) => <option key={column.key} value={column.index}>{column.name}</option>)}</select></div>
              </div>
              {linePoints.length > 0 ? <LineChart points={linePoints} /> : <p className="ds-muted">Choose an ordered X/time column and a numeric Y column.</p>}
              <p className="ds-legend">{linePoints.length} rows plotted in original file order; rows are not automatically sorted or forecast.</p>
            </>}
            {chartKind === "scatter" && numericColumns.length >= 2 && <>
              <div className="ds-grid"><div><label htmlFor="dsScatterX">X column</label><select id="dsScatterX" className="ds-select" value={scatterX} onChange={(event) => setScatterX(event.target.value)}>{numericColumns.map((column) => <option key={column.key} value={column.index}>{column.name}</option>)}</select></div><div><label htmlFor="dsScatterY">Y column</label><select id="dsScatterY" className="ds-select" value={scatterY} onChange={(event) => setScatterY(event.target.value)}>{numericColumns.map((column) => <option key={column.key} value={column.index}>{column.name}</option>)}</select></div></div>
              {scatterPoints.length > 0 ? <ScatterChart points={scatterPoints} /> : <p className="ds-muted">Choose two numeric columns with complete values to plot points.</p>}
              <p className="ds-legend">{scatterPoints.length} pairwise complete rows plotted. This chart describes association, not causation.</p>
            </>}
            <p className="ds-muted">Charts are accompanied by a data preview and numerical summaries; no future values or predictions are generated.</p>
          </div>
        </div>
        {correlations.length >= 2 && <div className="card">
          <div className="cardhead"><h2>Pearson correlation</h2><span className="badge">Up to 6 numeric columns</span></div>
          <p className="ds-muted">Pairwise complete observations. Correlation measures linear association and does not establish causation. A result is unavailable when the sample is too small or a column is constant.</p>
          <div className="ds-scroll"><table className="ds-table"><thead><tr><th>Column</th>{numericColumns.slice(0,6).map((column) => <th key={column.key}>{column.name}</th>)}</tr></thead><tbody>
            {correlations.map((row) => <tr key={row.index}><th>{profile.columns[row.index]?.name}</th>{row.pairs.map((pair) => <td key={pair.index}>{pair.value === null ? "—" : pair.value.toFixed(3)} <span className="ds-muted">n={pair.n}</span></td>)}</tr>)}
          </tbody></table></div>
        </div>}
        <div className="card">
          <div className="cardhead"><h2>Data preview</h2><span className="badge">First 10 rows</span></div>
          <div className="ds-scroll"><table className="ds-table ds-preview"><thead><tr>{dataset.headers.map((header, index) => <th key={index}>{header}</th>)}</tr></thead><tbody>
            {dataset.rows.slice(0,10).map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, index) => <td key={index} title={value}>{value || <span className="ds-muted">missing</span>}</td>)}</tr>)}
          </tbody></table></div>
        </div>
        <p className="ds-muted">Dataset fingerprint: {profile.fingerprint} · {profile.fingerprintMethod}. This is a non-cryptographic identifier, not a security checksum. Analysis timestamp: {new Date().toISOString()}.</p>
      </>}
    </div>
  );
}
