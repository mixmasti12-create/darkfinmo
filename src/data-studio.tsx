import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { DataChart } from "./data-chart";
import { CSV_LIMITS } from "./tabular-csv.js";
import { toCsv } from "./csv-export.js";
import { setActiveDataset } from "./dataset-session";
import { listWorkspaceRecords, saveWorkspaceRecord, type WorkspaceRecord } from "./workspace-store";
import type { AnalysisResult, ChartType, WorkerResponse } from "./data-studio.types";
import "./data-studio.css";

function formatNumber(value: number | null | undefined, digits = 3) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(value);
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  return (bytes / (1024 * 1024)).toFixed(2) + " MiB";
}

function isAnalysisResult(value: unknown): value is AnalysisResult {
  if (!value || typeof value !== "object") return false;
  const item = value as AnalysisResult;
  return typeof item.fileName === "string"
    && typeof item.fileSize === "number"
    && Array.isArray(item.dataset?.headers)
    && Array.isArray(item.dataset?.rows)
    && Array.isArray(item.profile?.columns)
    && Array.isArray(item.stats?.numericColumns)
    && Array.isArray(item.correlations);
}

function safeFileStem(name: string) {
  return name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "dataset";
}

function downloadBlob(content: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [delimiter, setDelimiter] = useState("auto");
  const [hasHeader, setHasHeader] = useState(true);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [chartType, setChartType] = useState<ChartType>("histogram");
  const [xColumn, setXColumn] = useState("");
  const [yColumn, setYColumn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Choose a CSV file to begin.");
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const [savedDatasets, setSavedDatasets] = useState<WorkspaceRecord<AnalysisResult>[]>([]);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [workspaceMessage, setWorkspaceMessage] = useState("");

  useEffect(() => {
    const clearAccountData = () => {
      setSavedDatasets([]);
      setWorkspaceBusy(false);
      setWorkspaceMessage("Signed out. Sign in again to load your saved datasets.");
    };
    document.addEventListener("darkfinmo:account-signed-out", clearAccountData);
    return () => document.removeEventListener("darkfinmo:account-signed-out", clearAccountData);
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL("./data-studio.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.id !== requestIdRef.current) return;
      setBusy(false);
      if (!message.ok) {
        setError(message.error);
        setStatus("Analysis could not be completed.");
        return;
      }
      setAnalysis(message.result);
      setActiveDataset(message.result);
      const numeric = message.result.profile.columns.filter((column) => column.type === "number");
      const category = message.result.profile.columns.find((column) => column.type !== "number");
      setYColumn(numeric[0]?.name ?? "");
      setXColumn(category?.name ?? message.result.profile.columns[0]?.name ?? "");
      setChartType(numeric.length > 0 ? "histogram" : "bar");
      setStatus("Analysis complete. Your file was processed locally and was not uploaded.");
    };
    worker.onerror = () => {
      setBusy(false);
      setError("The local analysis worker stopped unexpectedly. Clear the file and try again.");
      setStatus("Analysis worker error.");
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const numericColumns = useMemo(
    () => analysis?.profile.columns.filter((column) => column.type === "number") ?? [],
    [analysis],
  );
  const xOptions = useMemo(() => {
    if (!analysis) return [];
    return chartType === "scatter" ? numericColumns : analysis.profile.columns;
  }, [analysis, chartType, numericColumns]);
  const correlations = useMemo(
    () => analysis ? [...analysis.correlations].sort((left, right) => Math.abs(right.correlation ?? 0) - Math.abs(left.correlation ?? 0)).slice(0, 40) : [],
    [analysis],
  );

  function chooseFile(selected: File | null) {
    setFile(selected);
    setAnalysis(null);
    setActiveDataset(null);
    setError("");
    if (!selected) {
      setStatus("Choose a CSV file to begin.");
      return;
    }
    if (selected.size > CSV_LIMITS.maxBytes) {
      setError("The selected file exceeds the 10 MiB limit. Split it into smaller files and try again.");
      setStatus("File is too large.");
      return;
    }
    setStatus("Ready to analyze " + selected.name + " (" + formatBytes(selected.size) + ").");
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    chooseFile(event.currentTarget.files?.[0] ?? null);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    chooseFile(event.dataTransfer.files?.[0] ?? null);
  }

  function changeChartType(next: ChartType) {
    setChartType(next);
    if (next === "scatter" && numericColumns.length > 0) {
      setXColumn(numericColumns[0].name);
      setYColumn(numericColumns[1]?.name ?? numericColumns[0].name);
    }
  }

  function changeXColumn(next: string) {
    setXColumn(next);
    if (chartType === "scatter" && next === yColumn) {
      const alternative = numericColumns.find((column) => column.name !== next);
      if (alternative) setYColumn(alternative.name);
    }
  }

  function changeYColumn(next: string) {
    setYColumn(next);
    if (chartType === "scatter" && next === xColumn) {
      const alternative = numericColumns.find((column) => column.name !== next);
      if (alternative) setXColumn(alternative.name);
    }
  }

  function analyze() {
    if (!file || busy) return;
    const worker = workerRef.current;
    if (!worker) {
      setError("The local analysis worker is not ready. Reload the page and try again.");
      return;
    }
    requestIdRef.current += 1;
    setBusy(true);
    setError("");
    setAnalysis(null);
    setStatus("Processing the file locally in a background worker…");
    worker.postMessage({ id: requestIdRef.current, file, delimiter, hasHeader });
  }

  function clearDataset() {
    requestIdRef.current += 1;
    setFile(null);
    setAnalysis(null);
    setActiveDataset(null);
    setError("");
    setBusy(false);
    setStatus("Dataset cleared from this page's memory.");
    const input = document.getElementById("ds-file") as HTMLInputElement | null;
    if (input) input.value = "";
  }

  async function saveCurrentDataset() {
    if (!analysis || workspaceBusy) return;
    setWorkspaceBusy(true);
    setWorkspaceMessage("Saving the parsed dataset to your private account…");
    try {
      const saved = await saveWorkspaceRecord("dataset", analysis.fileName, analysis);
      setSavedDatasets((current) => [saved, ...current.filter((item) => item.id !== saved.id)].slice(0, 25));
      setWorkspaceMessage("Dataset saved to your account. Parsed rows are now stored in the private workspace.");
    } catch (caught) {
      setWorkspaceMessage(caught instanceof Error ? caught.message : "The dataset could not be saved.");
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function loadSavedDatasets() {
    if (workspaceBusy) return;
    setWorkspaceBusy(true);
    setWorkspaceMessage("Loading saved datasets…");
    try {
      const records = await listWorkspaceRecords<AnalysisResult>("dataset", 25);
      setSavedDatasets(records);
      setWorkspaceMessage(records.length
        ? "Loaded " + records.length + " saved dataset record(s)."
        : "No account-saved datasets were found.");
    } catch (caught) {
      setWorkspaceMessage(caught instanceof Error ? caught.message : "Saved datasets could not be loaded.");
    } finally {
      setWorkspaceBusy(false);
    }
  }

  function openSavedDataset(record: WorkspaceRecord<AnalysisResult>) {
    if (!isAnalysisResult(record.payload)) {
      setWorkspaceMessage("This saved record is not a valid Data Studio dataset.");
      return;
    }
    setFile(null);
    setAnalysis(record.payload);
    setActiveDataset(record.payload);
    setError("");
    const numeric = record.payload.profile.columns.filter((column) => column.type === "number");
    const category = record.payload.profile.columns.find((column) => column.type !== "number");
    setYColumn(numeric[0]?.name ?? "");
    setXColumn(category?.name ?? record.payload.profile.columns[0]?.name ?? "");
    setChartType(numeric.length ? "histogram" : "bar");
    setStatus("Loaded " + record.title + " from your private account workspace.");
    setWorkspaceMessage("Saved dataset loaded. It is ready for charts and model experiments.");
  }

  function exportSummaryCsv() {
    if (!analysis) return;
    const rows: unknown[][] = [["Section", "Column", "Metric", "Value"]];
    for (const column of analysis.profile.columns) {
      rows.push(["Quality", column.name, "Type", column.type]);
      rows.push(["Quality", column.name, "Missing", column.missingCount]);
      rows.push(["Quality", column.name, "Invalid numeric values", column.invalidCount]);
      rows.push(["Quality", column.name, "Unique values", column.uniqueCount]);
      rows.push(["Quality", column.name, "IQR outlier flags", column.outlierCount]);
    }
    for (const column of analysis.stats.numericColumns) {
      rows.push(["Statistics", column.name, "Count", column.count]);
      rows.push(["Statistics", column.name, "Mean", column.mean]);
      rows.push(["Statistics", column.name, "Median", column.median]);
      rows.push(["Statistics", column.name, "Sample standard deviation", column.sampleStdDev]);
      rows.push(["Statistics", column.name, "Minimum", column.min]);
      rows.push(["Statistics", column.name, "Q1 (type 7)", column.q1]);
      rows.push(["Statistics", column.name, "Q3 (type 7)", column.q3]);
      rows.push(["Statistics", column.name, "Maximum", column.max]);
    }
    for (const pair of analysis.correlations) {
      rows.push(["Correlation", pair.xName + " / " + pair.yName, "Pearson r", pair.correlation]);
      rows.push(["Correlation", pair.xName + " / " + pair.yName, "Complete pairs", pair.nPairs]);
    }
    downloadBlob(toCsv(rows), safeFileStem(analysis.fileName) + "-summary.csv", "text/csv;charset=utf-8");
  }

  function exportMetadataJson() {
    if (!analysis) return;
    const metadata = {
      formatVersion: 1,
      processedAt: new Date().toISOString(),
      sourceFile: { name: analysis.fileName, sizeBytes: analysis.fileSize },
      dataset: {
        rows: analysis.dataset.rowCount,
        columns: analysis.dataset.columnCount,
        delimiter: analysis.dataset.delimiter === "\t" ? "tab" : analysis.dataset.delimiter,
        hasHeader: analysis.dataset.hasHeader,
      },
      profile: analysis.profile,
      statistics: analysis.stats,
      correlations: analysis.correlations,
      privacy: "Metadata only. Raw dataset rows are not included.",
    };
    downloadBlob(JSON.stringify(metadata, null, 2), safeFileStem(analysis.fileName) + "-metadata.json", "application/json;charset=utf-8");
  }

  return (
    <div className="ds-shell">
      <div className="pagehead">
        <div>
          <div className="eyebrow">General-purpose data analysis</div>
          <h1>Data Studio</h1>
          <p className="sub">Inspect a dataset, find quality issues, calculate statistics, explore correlations, and build charts.</p>
        </div>
        <span className="badge">Local analysis · no AI API</span>
      </div>

      <div className="ds-privacy" role="note">
        <strong>Local by default:</strong> analysis runs in this browser and is not uploaded automatically. Choose “Save current dataset to account” to explicitly store the parsed CSV values in your private workspace. Account saves are limited to 800 KB per item; use local analysis for larger datasets.
      </div>

      <section className="card ds-import" aria-labelledby="ds-import-title">
        <div className="cardhead">
          <div><h2 id="ds-import-title">Import a dataset</h2><p className="tiny muted">CSV or TSV · UTF-8 · up to 10 MiB</p></div>
          <span className="badge">No network upload</span>
        </div>
        <div className="ds-dropzone" onDrop={onDrop} onDragOver={(event) => event.preventDefault()}>
          <div className="ds-drop-icon" aria-hidden="true">⇧</div>
          <p><strong>Choose a CSV file</strong> or drag it into this area.</p>
          <label className="ds-file-picker">
            <input id="ds-file" aria-label="Choose CSV file" className="ds-file-input" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" onChange={onFileChange} />
            <span>Browse files</span>
          </label>
          <p className="tiny muted">{file ? file.name + " · " + formatBytes(file.size) : "Your original file is never modified."}</p>
        </div>
        <div className="ds-controls">
          <label className="ds-checkbox"><input type="checkbox" checked={hasHeader} onChange={(event) => setHasHeader(event.currentTarget.checked)} /> First row contains column names</label>
          <label className="ds-select-label">Delimiter
            <select value={delimiter} onChange={(event) => setDelimiter(event.currentTarget.value)}>
              <option value="auto">Auto-detect</option>
              <option value=",">Comma</option>
              <option value=";">Semicolon</option>
              <option value="	">Tab</option>
              <option value="|">Pipe</option>
            </select>
          </label>
          <div className="ds-actions">
            <button className="btn primary" type="button" onClick={analyze} disabled={!file || busy || Boolean(error && file.size > CSV_LIMITS.maxBytes)}>
              {busy ? "Analyzing…" : "Analyze dataset"}
            </button>
            <button className="btn" type="button" onClick={clearDataset} disabled={!file && !analysis}>Clear dataset</button>
          </div>
        </div>
        <p className="ds-status" role="status" aria-live="polite" aria-busy={busy}>{status}</p>
        {error ? <div className="ds-error" role="alert">{error}</div> : null}
        <p className="tiny muted">Safety limits: {CSV_LIMITS.maxRows.toLocaleString("en-IN")} rows · {CSV_LIMITS.maxColumns} columns · {CSV_LIMITS.maxCells.toLocaleString("en-IN")} cells. Larger files can be split and analyzed separately.</p>
      </section>

      <section className="card ds-saved-workspace" aria-labelledby="ds-saved-title">
        <div className="cardhead">
          <div><h2 id="ds-saved-title">Private workspace datasets</h2><p className="tiny muted">Saved datasets can be reopened on another signed-in device. Saving uploads parsed values only after you choose it.</p></div>
          <button className="btn small" type="button" onClick={() => void loadSavedDatasets()} disabled={workspaceBusy}>
            {workspaceBusy ? "Working…" : "Load saved datasets"}
          </button>
        </div>
        {analysis ? (
          <div className="ds-actions">
            <button className="btn primary" type="button" onClick={() => void saveCurrentDataset()} disabled={workspaceBusy}>
              {workspaceBusy ? "Saving…" : "Save current dataset to account"}
            </button>
            <span className="tiny muted">{analysis.dataset.rowCount.toLocaleString("en-IN")} rows · {analysis.dataset.columnCount} columns · parsed data only</span>
          </div>
        ) : <p className="tiny muted">Analyze or load a dataset to save it to your account.</p>}
        {workspaceMessage ? <p className="ds-status" role="status" aria-live="polite">{workspaceMessage}</p> : null}
        {savedDatasets.length ? (
          <div className="ds-saved-list">
            {savedDatasets.map((record) => (
              <div className="ds-saved-item" key={record.id}>
                <div><strong>{record.title}</strong><span className="tiny muted">{record.payload?.dataset?.rowCount ?? "—"} rows · {record.payload?.dataset?.columnCount ?? "—"} columns · {new Date(record.created_at).toLocaleString()}</span></div>
                <button className="btn small" type="button" onClick={() => openSavedDataset(record)}>Open</button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {analysis ? (
        <>
          <section className="ds-metrics" aria-label="Dataset summary">
            <div className="card ds-metric"><span>Rows</span><strong>{analysis.dataset.rowCount.toLocaleString("en-IN")}</strong></div>
            <div className="card ds-metric"><span>Columns</span><strong>{analysis.dataset.columnCount}</strong></div>
            <div className="card ds-metric"><span>Missing cells</span><strong>{analysis.profile.missingCellCount.toLocaleString("en-IN")}</strong></div>
            <div className="card ds-metric"><span>Duplicate rows</span><strong>{analysis.profile.duplicateRowCount.toLocaleString("en-IN")}</strong></div>
          </section>

          {analysis.profile.warnings.length > 0 ? (
            <section className="card ds-section" aria-labelledby="ds-warnings-title">
              <div className="cardhead"><h2 id="ds-warnings-title">Data quality warnings</h2><span className="badge amber">{analysis.profile.warnings.length} notice(s)</span></div>
              <ul className="ds-warning-list">{analysis.profile.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
            </section>
          ) : null}

          <section className="card ds-section" aria-labelledby="ds-quality-title">
            <div className="cardhead"><div><h2 id="ds-quality-title">Column profile</h2><p className="tiny muted">Types are inferred from the imported values; mixed columns are not forced into numeric analysis.</p></div></div>
            <div className="ds-table-wrap">
              <table className="ds-table">
                <caption>Data quality and inferred type for each column</caption>
                <thead><tr><th scope="col">Column</th><th scope="col">Type</th><th scope="col">Non-empty</th><th scope="col">Missing</th><th scope="col">Parse issues</th><th scope="col">Unique</th><th scope="col">IQR flags</th><th scope="col">Constant</th></tr></thead>
                <tbody>
                  {analysis.profile.columns.map((column) => (
                    <tr key={column.name}>
                      <th scope="row">{column.name}</th><td>{column.type}</td><td>{column.nonEmptyCount}</td><td>{column.missingCount}</td><td>{column.invalidCount}</td><td>{column.uniqueCount}</td><td>{column.outlierCount}</td><td>{column.isConstant ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card ds-section" aria-labelledby="ds-stats-title">
            <div className="cardhead"><div><h2 id="ds-stats-title">Descriptive statistics</h2><p className="tiny muted">Sample standard deviation uses n−1. Quartiles use type-7 interpolation.</p></div></div>
            {analysis.stats.numericColumns.length ? (
              <div className="ds-table-wrap">
                <table className="ds-table">
                  <caption>Numeric column summaries</caption>
                  <thead><tr><th scope="col">Column</th><th scope="col">Count</th><th scope="col">Mean</th><th scope="col">Median</th><th scope="col">Sample SD</th><th scope="col">Min</th><th scope="col">Q1</th><th scope="col">Q3</th><th scope="col">Max</th></tr></thead>
                  <tbody>
                    {analysis.stats.numericColumns.map((column) => (
                      <tr key={column.name}><th scope="row">{column.name}</th><td>{column.count}</td><td>{formatNumber(column.mean)}</td><td>{formatNumber(column.median)}</td><td>{formatNumber(column.sampleStdDev)}</td><td>{formatNumber(column.min)}</td><td>{formatNumber(column.q1)}</td><td>{formatNumber(column.q3)}</td><td>{formatNumber(column.max)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="ds-empty">No numeric columns were inferred. Check the column profile or delimiter setting.</p>}
            {analysis.stats.categoricalColumns.length ? (
              <div className="ds-category-grid">
                {analysis.stats.categoricalColumns.slice(0, 8).map((column) => (
                  <div className="ds-category" key={column.name}>
                    <h3>{column.name} <span>{column.type}</span></h3>
                    <p className="tiny muted">{column.count} values · {column.uniqueCount} unique</p>
                    <ul>{column.frequencies.slice(0, 5).map((item) => <li key={item.value}><span>{item.value}</span><strong>{item.count}</strong></li>)}</ul>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="card ds-section" aria-labelledby="ds-correlation-title">
            <div className="cardhead"><div><h2 id="ds-correlation-title">Pairwise correlations</h2><p className="tiny muted">Showing up to 40 strongest pairs. Pearson r measures linear association only; it does not prove causation.</p></div></div>
            {correlations.length ? (
              <div className="ds-table-wrap">
                <table className="ds-table">
                  <caption>Pairwise Pearson correlation with complete-pair sample size</caption>
                  <thead><tr><th scope="col">Column X</th><th scope="col">Column Y</th><th scope="col">Pearson r</th><th scope="col">Complete pairs</th><th scope="col">Interpretation warning</th></tr></thead>
                  <tbody>{correlations.map((pair) => <tr key={pair.xName + pair.yName}><th scope="row">{pair.xName}</th><td>{pair.yName}</td><td>{formatNumber(pair.correlation, 4)}</td><td>{pair.nPairs}</td><td>{pair.warning ?? "Association only; inspect the scatter plot and data context."}</td></tr>)}</tbody>
                </table>
              </div>
            ) : <p className="ds-empty">At least two numeric columns are required to calculate pairwise correlations.</p>}
          </section>

          <section className="card ds-section" aria-labelledby="ds-chart-title">
            <div className="cardhead"><div><h2 id="ds-chart-title">Explore a chart</h2><p className="tiny muted">Every chart includes an equivalent data table and text description.</p></div></div>
            <div className="ds-controls ds-chart-controls">
              <label className="ds-select-label">Chart type
                <select value={chartType} onChange={(event) => changeChartType(event.currentTarget.value as ChartType)}>
                  <option value="histogram">Histogram</option><option value="line">Line</option><option value="bar">Bar</option><option value="scatter">Scatter</option>
                </select>
              </label>
              {chartType !== "histogram" ? (
                <label className="ds-select-label">X / category
                  <select value={xColumn} onChange={(event) => changeXColumn(event.currentTarget.value)}>
                    {xOptions.map((column) => <option key={column.name} value={column.name}>{column.name}</option>)}
                  </select>
                </label>
              ) : null}
              {numericColumns.length > 0 ? (
                <label className="ds-select-label">Y / value
                  <select value={yColumn} onChange={(event) => changeYColumn(event.currentTarget.value)}>
                    {numericColumns.map((column) => <option key={column.name} value={column.name}>{column.name}</option>)}
                  </select>
                </label>
              ) : null}
            </div>
            <DataChart dataset={analysis.dataset} profile={analysis.profile} chartType={chartType} xColumn={xColumn} yColumn={yColumn} />
          </section>

          <section className="card ds-section" aria-labelledby="ds-preview-title">
            <div className="cardhead"><div><h2 id="ds-preview-title">Data preview</h2><p className="tiny muted">First 10 rows and 10 columns; values are displayed as text.</p></div></div>
            <div className="ds-table-wrap">
              <table className="ds-table">
                <caption>Preview of the imported dataset</caption>
                <thead><tr>{analysis.dataset.headers.slice(0, 10).map((header) => <th scope="col" key={header}>{header}</th>)}</tr></thead>
                <tbody>{analysis.dataset.rows.slice(0, 10).map((row, rowIndex) => <tr key={rowIndex}>{row.slice(0, 10).map((value, columnIndex) => <td key={columnIndex}>{value}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </section>

          <section className="ds-export-actions" aria-label="Export analysis">
            <button className="btn primary" type="button" onClick={exportSummaryCsv}>Export summary CSV</button>
            <button className="btn" type="button" onClick={exportMetadataJson}>Export metadata JSON</button>
            <span className="tiny muted">Exports contain summary values and metadata, not the original raw rows.</span>
          </section>
        </>
      ) : (
        <section className="card ds-empty-state">
          <div className="ds-empty-icon" aria-hidden="true">∑</div>
          <h2>Start with a dataset</h2>
          <p>Import a CSV to see missing values, column types, descriptive statistics, correlations, and charts. No account or paid API is required.</p>
          <ul><li>Works with UTF-8 CSV and common delimiters.</li><li>Preserves quoted commas, quotes, and embedded line breaks.</li><li>Shows warnings instead of silently dropping malformed rows.</li></ul>
        </section>
      )}
    </div>
  );
}
