import { useEffect, useMemo, useRef, useState } from "react";
import { getActiveDataset, subscribeToDatasetSession } from "./dataset-session";
import { setLatestExperiment } from "./experiment-session";
import { listWorkspaceRecords, saveWorkspaceRecord, type WorkspaceRecord } from "./workspace-store";
import { ML_LIMITS } from "./ml-engine.js";
import type { AnalysisResult } from "./data-studio.types";
import type { ExperimentRecord, MlMode, MlOptions, MlResult, MlWorkerResponse, SplitMethod } from "./ml-workbench.types";
import "./ml-workbench.css";

function metric(value: number | null | undefined, digits = 3) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(value);
}

function downloadJson(fileName: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type SavedExperimentPayload = {
  runAt: string;
  sourceFile: string;
  rowCount: number;
  columnCount: number;
  task: string;
  summary: string;
  resultSummary: Record<string, unknown>;
};

function safeName(value: string) {
  return value.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "dataset";
}

export function MLWorkbench() {
  const [dataset, setDataset] = useState<AnalysisResult | null>(() => getActiveDataset());
  const [mode, setMode] = useState<MlMode>("regression");
  const [targetColumn, setTargetColumn] = useState("");
  const [featureColumns, setFeatureColumns] = useState<string[]>([]);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>("chronological");
  const [timeColumn, setTimeColumn] = useState("");
  const [forecastHorizon, setForecastHorizon] = useState(1);
  const [result, setResult] = useState<MlResult | null>(null);
  const [runAt, setRunAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Import a dataset in Data Studio to begin.");
  const [savedExperiments, setSavedExperiments] = useState<WorkspaceRecord<SavedExperimentPayload>[]>([]);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [workspaceMessage, setWorkspaceMessage] = useState("");
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const datasetRef = useRef<AnalysisResult | null>(dataset);
  datasetRef.current = dataset;

  useEffect(() => {
    const clearAccountData = () => {
      setSavedExperiments([]);
      setWorkspaceBusy(false);
      setWorkspaceMessage("Signed out. Sign in again to load your saved experiments.");
    };
    document.addEventListener("darkfinmo:account-signed-out", clearAccountData);
    return () => document.removeEventListener("darkfinmo:account-signed-out", clearAccountData);
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL("./ml-workbench.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<MlWorkerResponse>) => {
      const message = event.data;
      if (message.id !== requestIdRef.current) return;
      setBusy(false);
      if (!message.ok) {
        setError(message.error);
        setStatus("Model run could not be completed.");
        return;
      }
      const active = datasetRef.current;
      if (!active) return;
      setResult(message.result);
      const timestamp = new Date().toISOString();
      setRunAt(timestamp);
      const record: ExperimentRecord = {
        id: message.id,
        runAt: timestamp,
        sourceFile: active.fileName,
        rowCount: active.dataset.rowCount,
        columnCount: active.dataset.columnCount,
        result: message.result,
      };
      setLatestExperiment(record);
      setStatus("Model evaluation completed locally. Review the baseline and warnings before interpreting the result.");
    };
    worker.onerror = () => {
      setBusy(false);
      setError("The local model worker stopped unexpectedly. Reload the page and try again.");
      setStatus("Model worker error.");
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const syncDataset = () => {
      requestIdRef.current += 1;
      const next = getActiveDataset();
      setDataset(next);
      setResult(null);
      setRunAt("");
      setError("");
      setBusy(false);
      setLatestExperiment(null);
      if (!next) {
        setTargetColumn("");
        setFeatureColumns([]);
        setTimeColumn("");
        setStatus("Import a dataset in Data Studio to begin.");
        return;
      }
      const numeric = next.profile.columns.filter((column) => column.type === "number");
      const initialTarget = numeric[0]?.name ?? next.dataset.headers[0] ?? "";
      setTargetColumn(initialTarget);
      setFeatureColumns(numeric.filter((column) => column.name !== initialTarget).slice(0, ML_LIMITS.maxFeatures).map((column) => column.name));
      setMode(numeric.length > 1 ? "regression" : numeric.length === 1 ? "forecast" : "classification");
      const date = next.profile.columns.find((column) => column.type === "date");
      setTimeColumn(date?.name ?? "");
      setStatus("Dataset ready: " + next.fileName + ". Choose a target and run a local model.");
    };
    syncDataset();
    return subscribeToDatasetSession(syncDataset);
  }, []);

  const numericColumns = useMemo(
    () => dataset?.profile.columns.filter((column) => column.type === "number") ?? [],
    [dataset],
  );
  const targetOptions = useMemo(() => {
    if (!dataset) return [];
    return mode === "classification"
      ? dataset.profile.columns.filter((column) => column.type !== "empty")
      : numericColumns;
  }, [dataset, mode, numericColumns]);
  const featureOptions = useMemo(
    () => numericColumns.filter((column) => column.name !== targetColumn),
    [numericColumns, targetColumn],
  );
  const timeOptions = useMemo(
    () => dataset?.profile.columns.filter((column) => column.name !== targetColumn && (column.type === "date" || column.type === "number")) ?? [],
    [dataset],
  );

  function changeMode(next: MlMode) {
    setMode(next);
    setResult(null);
    if (!dataset) return;
    if (next !== "classification" && !numericColumns.some((column) => column.name === targetColumn)) {
      setTargetColumn(numericColumns[0]?.name ?? "");
    } else if (next === "classification" && !dataset.profile.columns.some((column) => column.name === targetColumn)) {
      setTargetColumn(dataset.profile.columns[0]?.name ?? "");
    }
  }

  function changeTarget(next: string) {
    setTargetColumn(next);
    setResult(null);
    setFeatureColumns(numericColumns.filter((column) => column.name !== next).slice(0, ML_LIMITS.maxFeatures).map((column) => column.name));
  }

  function toggleFeature(name: string, checked: boolean) {
    setResult(null);
    setFeatureColumns((current) => checked
      ? [...current, name].slice(0, ML_LIMITS.maxFeatures)
      : current.filter((value) => value !== name));
  }

  function runModel() {
    if (!dataset || busy) return;
    if (!targetColumn) {
      setError("Choose a target column.");
      return;
    }
    if (mode !== "forecast" && featureColumns.length === 0) {
      setError("Choose at least one numeric feature.");
      return;
    }
    const worker = workerRef.current;
    if (!worker) {
      setError("The local model worker is not ready. Reload the page and try again.");
      return;
    }
    const options: MlOptions = {
      mode,
      targetColumn,
      featureColumns: mode === "forecast" ? [] : featureColumns,
      splitMethod,
      testFraction: 0.2,
      seed: 42,
      timeColumn: timeColumn || undefined,
      forecastHorizon: mode === "forecast" ? forecastHorizon : undefined,
    };
    requestIdRef.current += 1;
    setBusy(true);
    setError("");
    setResult(null);
    setStatus("Training and evaluating locally in a background worker…");
    worker.postMessage({ id: requestIdRef.current, dataset: dataset.dataset, options });
  }

  function summarizeResult(value: MlResult): Record<string, unknown> {
    if (value.task === "regression") {
      return {
        task: value.task, model: value.model, baseline: value.baseline,
        metrics: value.metrics, baselineMetrics: value.baselineMetrics,
        beatsBaseline: value.beatsBaseline, split: value.split,
        preprocessing: value.preprocessing, warnings: value.warnings, config: value.config,
        evaluatedRows: value.predictions.length
      };
    }
    if (value.task === "classification") {
      return {
        task: value.task, model: value.model, baseline: value.baseline,
        classes: value.classes, metrics: value.metrics, baselineMetrics: value.baselineMetrics,
        beatsBaseline: value.beatsBaseline, split: value.split,
        preprocessing: value.preprocessing, confusionMatrix: value.confusionMatrix,
        warnings: value.warnings, config: value.config,
        evaluatedRows: value.predictions.length
      };
    }
    return {
      task: value.task,
      methods: value.methods.map((method) => ({
        name: method.name, metrics: method.metrics, horizonMetrics: method.horizonMetrics,
        intervalMetrics: method.intervalMetrics
      })),
      bestByMae: value.bestByMae, bestByMaeByHorizon: value.bestByMaeByHorizon,
      forecastHorizon: value.forecastHorizon, originCount: value.originCount,
      split: value.split, warnings: value.warnings, config: value.config
    };
  }

  function summaryLabel(value: MlResult) {
    if (value.task === "regression") {
      return "MAE " + metric(value.metrics.mae) + " · RMSE " + metric(value.metrics.rmse)
        + " · " + (value.beatsBaseline ? "beat baseline" : "did not beat baseline");
    }
    if (value.task === "classification") {
      return "Accuracy " + metric(value.metrics.accuracy * 100, 1) + "% · Macro-F1 "
        + metric(value.metrics.macroF1);
    }
    return "Best holdout method: " + value.bestByMae + " · " + value.originCount + " rolling origin(s)";
  }

  async function saveExperimentToAccount() {
    if (!dataset || !result || workspaceBusy) return;
    setWorkspaceBusy(true);
    setWorkspaceMessage("Saving experiment metrics to your private account…");
    try {
      const payload: SavedExperimentPayload = {
        runAt: runAt || new Date().toISOString(),
        sourceFile: dataset.fileName,
        rowCount: dataset.dataset.rowCount,
        columnCount: dataset.dataset.columnCount,
        task: result.task,
        summary: summaryLabel(result),
        resultSummary: summarizeResult(result)
      };
      const saved = await saveWorkspaceRecord("experiment", dataset.fileName + " · " + result.task, payload);
      setSavedExperiments((current) => [saved, ...current.filter((item) => item.id !== saved.id)].slice(0, 20));
      setWorkspaceMessage("Experiment summary saved. Raw CSV rows and per-row predictions were not uploaded.");
    } catch (caught) {
      setWorkspaceMessage(caught instanceof Error ? caught.message : "The experiment summary could not be saved.");
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function loadSavedExperiments() {
    if (workspaceBusy) return;
    setWorkspaceBusy(true);
    setWorkspaceMessage("Loading saved experiment history…");
    try {
      const records = await listWorkspaceRecords<SavedExperimentPayload>("experiment", 20);
      setSavedExperiments(records);
      setWorkspaceMessage(records.length
        ? "Loaded " + records.length + " saved experiment summary record(s)."
        : "No saved experiments were found for this account.");
    } catch (caught) {
      setWorkspaceMessage(caught instanceof Error ? caught.message : "Saved experiment history could not be loaded.");
    } finally {
      setWorkspaceBusy(false);
    }
  }

  function exportExperiment() {
    if (!dataset || !result) return;
    const record: ExperimentRecord = {
      id: requestIdRef.current,
      runAt,
      sourceFile: dataset.fileName,
      rowCount: dataset.dataset.rowCount,
      columnCount: dataset.dataset.columnCount,
      result,
    };
    downloadJson(safeName(dataset.fileName) + "-experiment.json", record);
  }

  return (
    <div className="ml-shell">
      <div className="pagehead">
        <div>
          <div className="eyebrow">Local model evaluation</div>
          <h1>ML Workbench</h1>
          <p className="sub">Train transparent baseline and candidate models, then compare them on held-out observations.</p>
        </div>
        <span className="badge">No paid model API</span>
      </div>

      <div className="ml-privacy" role="note">
        <strong>Local and evidence-first:</strong> dataset processing and model evaluation remain in this browser. Saving an experiment uploads only its metrics, configuration and aggregate diagnostics; raw CSV rows and per-row predictions are excluded.
      </div>

      <section className="card ml-saved-history" aria-labelledby="ml-saved-history-title">
        <div className="cardhead">
          <div><h2 id="ml-saved-history-title">Saved experiment history</h2><p className="tiny muted">Private account summaries; no original dataset rows or individual predictions.</p></div>
          <button className="btn small" type="button" onClick={() => void loadSavedExperiments()} disabled={workspaceBusy}>
            {workspaceBusy ? "Working…" : "Load account history"}
          </button>
        </div>
        {workspaceMessage ? <p className="ml-status" role="status" aria-live="polite">{workspaceMessage}</p> : null}
        {savedExperiments.length ? (
          <div className="ml-saved-list">
            {savedExperiments.map((record) => (
              <article className="ml-saved-item" key={record.id}>
                <div><strong>{record.title}</strong><span className="tiny muted">{record.payload.task} · {record.payload.sourceFile} · {new Date(record.created_at).toLocaleString()}</span><p>{record.payload.summary}</p></div>
              </article>
            ))}
          </div>
        ) : <p className="tiny muted">Load account history to see experiments saved on this or another device.</p>}
      </section>

      {!dataset ? (
        <section className="card ml-empty">
          <h2>No dataset loaded</h2>
          <p>Open Data Studio, import and analyze a CSV, then return here. The in-memory dataset is shared between these pages without saving the raw file.</p>
        </section>
      ) : (
        <>
          <section className="card ml-config" aria-labelledby="ml-config-title">
            <div className="cardhead">
              <div><h2 id="ml-config-title">Model setup</h2><p className="tiny muted">{dataset.fileName} · {dataset.dataset.rowCount.toLocaleString("en-IN")} rows · {dataset.dataset.columnCount} columns</p></div>
              <span className="badge">Train/test evaluation</span>
            </div>

            {dataset.dataset.rowCount > ML_LIMITS.maxRows ? (
              <div className="ml-warning" role="alert">ML Workbench v1 supports up to {ML_LIMITS.maxRows.toLocaleString("en-IN")} rows. Split the dataset in a separate file before modeling.</div>
            ) : null}

            <div className="ml-form-grid">
              <label className="ml-field">Task
                <select value={mode} onChange={(event) => changeMode(event.currentTarget.value as MlMode)}>
                  <option value="regression">Regression</option>
                  <option value="classification">Classification</option>
                  <option value="forecast">Time-series forecast</option>
                </select>
              </label>
              <label className="ml-field">Target column
                <select value={targetColumn} onChange={(event) => changeTarget(event.currentTarget.value)}>
                  {targetOptions.map((column) => <option key={column.name} value={column.name}>{column.name} · {column.type}</option>)}
                </select>
              </label>
              {mode !== "forecast" ? (
                <label className="ml-field">Holdout strategy
                  <select value={splitMethod} onChange={(event) => setSplitMethod(event.currentTarget.value as SplitMethod)}>
                    <option value="chronological">Chronological 80/20 (default)</option>
                    <option value="random">Seeded random 80/20</option>
                  </select>
                </label>
              ) : (
                <>
                  <label className="ml-field">Time column (optional)
                    <select value={timeColumn} onChange={(event) => setTimeColumn(event.currentTarget.value)}>
                      <option value="">Use CSV row order</option>
                      {timeOptions.map((column) => <option key={column.name} value={column.name}>{column.name}</option>)}
                    </select>
                  </label>
                  <label className="ml-field">Forecast horizon
                    <select value={forecastHorizon} onChange={(event) => setForecastHorizon(Number(event.currentTarget.value))}>
                      <option value={1}>1 step · next observation</option>
                      <option value={3}>3 steps ahead</option>
                      <option value={5}>5 steps ahead</option>
                      <option value={10}>10 steps ahead</option>
                    </select>
                  </label>
                </>
              )}
            </div>

            {mode !== "forecast" ? (
              <fieldset className="ml-feature-fieldset">
                <legend>Numeric features (maximum {ML_LIMITS.maxFeatures})</legend>
                {featureOptions.length ? (
                  <div className="ml-feature-list">
                    {featureOptions.map((column) => (
                      <label key={column.name} className="ml-feature">
                        <input
                          type="checkbox"
                          checked={featureColumns.includes(column.name)}
                          disabled={!featureColumns.includes(column.name) && featureColumns.length >= ML_LIMITS.maxFeatures}
                          onChange={(event) => toggleFeature(column.name, event.currentTarget.checked)}
                        />
                        <span>{column.name}</span>
                      </label>
                    ))}
                  </div>
                ) : <p className="tiny muted">No numeric feature columns are available apart from the selected target.</p>}
              </fieldset>
            ) : (
              <p className="tiny muted">Rows must already be ordered by time. The selected time column is checked for ascending order; data is never silently sorted.</p>
            )}

            <div className="ml-actions">
              <button className="btn primary" type="button" onClick={runModel} disabled={busy || dataset.dataset.rowCount > ML_LIMITS.maxRows || !targetColumn || (mode !== "forecast" && featureColumns.length === 0)}>
                {busy ? "Running model…" : "Run model"}
              </button>
              <span className="tiny muted">{mode === "forecast" ? "Chronological 80/20 holdout · non-overlapping origins · horizon-specific errors" : "Fixed 80/20 holdout · seed 42 · training-only preprocessing"}</span>
            </div>
            <p className="ml-status" role="status" aria-live="polite" aria-busy={busy}>{status}</p>
            {error ? <div className="ml-warning" role="alert">{error}</div> : null}
          </section>

          {result ? (
            <>
              <section className="card ml-results" aria-labelledby="ml-results-title">
                <div className="cardhead"><div><h2 id="ml-results-title">Evaluation results</h2><p className="tiny muted">Run at {runAt} · {result.split.trainCount} train rows · {result.split.testCount} holdout rows</p></div></div>

                {result.task === "regression" ? (
                  <>
                    <div className="ml-result-heading">
                      <div><strong>{result.model}</strong><span>Baseline: {result.baseline}</span></div>
                      <span className={result.beatsBaseline ? "ml-result-status good" : "ml-result-status"}>{result.beatsBaseline ? "Beats baseline on RMSE" : "Does not beat baseline on RMSE"}</span>
                    </div>
                    <div className="ml-metric-grid">
                      <div><span>Candidate RMSE</span><strong>{metric(result.metrics.rmse)}</strong></div>
                      <div><span>Baseline RMSE</span><strong>{metric(result.baselineMetrics.rmse)}</strong></div>
                      <div><span>Candidate MAE</span><strong>{metric(result.metrics.mae)}</strong></div>
                      <div><span>R²</span><strong>{metric(result.metrics.r2)}</strong></div>
                    </div>
                    <p className="tiny muted">Preprocessing fit on {result.preprocessing.fitRows} training rows only. Feature means: {result.preprocessing.featureMeans.map((value) => metric(value)).join(", ")}.</p>
                    <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Regression prediction table">
                      <table className="ml-table"><caption>Held-out regression predictions (first 100 rows)</caption><thead><tr><th scope="col">Source row</th><th scope="col">Actual</th><th scope="col">Model</th><th scope="col">Mean baseline</th></tr></thead>
                        <tbody>{result.predictions.map((row) => <tr key={row.rowIndex}><th scope="row">{row.rowIndex + 1}</th><td>{metric(row.actual)}</td><td>{metric(row.predicted)}</td><td>{metric(row.baseline)}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </>
                ) : result.task === "classification" ? (
                  <>
                    <div className="ml-result-heading">
                      <div><strong>{result.model}</strong><span>Baseline: {result.baseline}</span></div>
                      <span className={result.beatsBaseline ? "ml-result-status good" : "ml-result-status"}>{result.beatsBaseline ? "Beats baseline on macro F1" : "Does not beat baseline on macro F1"}</span>
                    </div>
                    <div className="ml-metric-grid">
                      <div><span>Accuracy</span><strong>{metric(result.metrics.accuracy, 3)}</strong></div>
                      <div><span>Balanced accuracy</span><strong>{metric(result.metrics.balancedAccuracy, 3)}</strong></div>
                      <div><span>Macro F1</span><strong>{metric(result.metrics.macroF1, 3)}</strong></div>
                      <div><span>Log loss</span><strong>{metric(result.metrics.logLoss, 3)}</strong></div>
                      <div><span>Brier score</span><strong>{metric(result.metrics.brierScore, 3)}</strong></div>
                      <div><span>Baseline macro F1</span><strong>{metric(result.baselineMetrics.macroF1, 3)}</strong></div>
                    </div>
                    <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Classification confusion matrix table">
                      <table className="ml-table"><caption>Confusion matrix — rows are actual classes, columns are predicted classes</caption>
                        <thead><tr><th scope="col">Actual / predicted</th>{result.confusionMatrix.labels.map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                        <tbody>{result.confusionMatrix.labels.map((label, rowIndex) => <tr key={label}><th scope="row">{label}</th>{result.confusionMatrix.matrix[rowIndex].map((count, columnIndex) => <td key={columnIndex}>{count}</td>)}</tr>)}</tbody>
                      </table>
                    </div>
                    <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Classification prediction table">
                      <table className="ml-table"><caption>Held-out classification predictions (first 100 rows)</caption><thead><tr><th scope="col">Source row</th><th scope="col">Actual</th><th scope="col">Predicted</th><th scope="col">Class probabilities</th></tr></thead>
                        <tbody>{result.predictions.map((row) => <tr key={row.rowIndex}><th scope="row">{row.rowIndex + 1}</th><td>{row.actual}</td><td>{row.predicted}</td><td>{Object.entries(row.probabilities).map(([label, probability]) => label + ": " + metric(probability, 2)).join(" · ")}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="ml-result-heading"><div><strong>Fixed-horizon rolling-origin forecast · {result.forecastHorizon}-step</strong><span>Best by holdout MAE: {result.bestByMae}</span></div></div>
                    <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Forecast method comparison table">
                      <table className="ml-table"><caption>Forecast method comparison — all evaluated on the same rolling-origin holdout</caption>
                        <thead><tr><th scope="col">Method</th><th scope="col">MAE</th><th scope="col">RMSE</th><th scope="col">MASE</th></tr></thead>
                        <tbody>{result.methods.map((method) => <tr key={method.name}><th scope="row">{method.name}</th><td>{metric(method.metrics.mae)}</td><td>{metric(method.metrics.rmse)}</td><td>{metric(method.metrics.mase)}</td></tr>)}</tbody>
                      </table>
                    </div>
                    <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Horizon-specific forecast error table">
                      <table className="ml-table"><caption>Horizon-specific error across rolling origins</caption>
                        <thead><tr><th scope="col">Horizon</th><th scope="col">Forecasts</th>{result.methods.map((method) => <th scope="col" key={method.name}>{method.name} MAE / RMSE / MASE</th>)}<th scope="col">Lowest MAE</th></tr></thead>
                        <tbody>{result.bestByMaeByHorizon.map((item) => (
                          <tr key={item.horizon}>
                            <th scope="row">{item.horizon} step(s)</th>
                            <td>{item.forecastCount}</td>
                            {result.methods.map((method) => {
                              const score = method.horizonMetrics.find((entry) => entry.horizon === item.horizon);
                              return <td key={method.name}>{score ? metric(score.metrics.mae) + " / " + metric(score.metrics.rmse) + " / " + metric(score.metrics.mase) : "—"}</td>;
                            })}
                            <td>{item.method}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                    <section className="ml-interval-panel" aria-labelledby="ml-interval-title">
                      <div className="ml-interval-disclosure">
                        <h3 id="ml-interval-title">Historical residual ranges · nominal 90% target</h3>
                        <p>Ranges use only rolling-origin residuals whose outcomes were already inside the initial training period. Holdout observations measure empirical coverage; they do not calibrate the ranges. Because time-series residuals are dependent, these are descriptive historical intervals, not conformal intervals or a formal 90% coverage guarantee.</p>
                      </div>
                      <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Forecast interval calibration quality table">
                        <table className="ml-table">
                          <caption>Calibration history and empirical holdout interval quality</caption>
                          <thead><tr><th scope="col">Method</th><th scope="col">Horizon</th><th scope="col">Calibration n</th><th scope="col">Holdout intervals</th><th scope="col">Empirical coverage</th><th scope="col">Average width</th><th scope="col">Average interval score</th><th scope="col">Status</th></tr></thead>
                          <tbody>{result.methods.flatMap((method) => method.intervalMetrics.map((item) => (
                            <tr key={method.name + "-" + item.horizon}>
                              <th scope="row">{method.name}</th>
                              <td>{item.horizon}</td>
                              <td>{item.calibrationCount}</td>
                              <td>{item.intervalCount} / {item.forecastCount}</td>
                              <td>{item.empiricalCoverage === null ? "—" : metric(item.empiricalCoverage * 100, 1) + "%"}</td>
                              <td>{metric(item.averageWidth)}</td>
                              <td>{metric(item.averageIntervalScore)}</td>
                              <td>{item.status === "available" ? "Available" : "Insufficient calibration"}</td>
                            </tr>
                          )))}</tbody>
                        </table>
                      </div>
                      <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Historical forecast interval trace table">
                        <table className="ml-table">
                          <caption>Historical residual interval trace · first 150 available ranges</caption>
                          <thead><tr><th scope="col">Method</th><th scope="col">Origin row</th><th scope="col">Horizon</th><th scope="col">Target row</th><th scope="col">Actual</th><th scope="col">Lower</th><th scope="col">Upper</th><th scope="col">Covered</th></tr></thead>
                          <tbody>{result.methods.flatMap((method) => method.intervalPredictions.map((item) => ({
                            ...item,
                            method: method.name,
                            key: method.name + "-" + item.originRowIndex + "-" + item.horizon
                          }))).slice(0, 150).map((item) => (
                            <tr key={item.key}>
                              <th scope="row">{item.method}</th>
                              <td>{item.originRowIndex + 1}</td>
                              <td>{item.horizon}</td>
                              <td>{item.rowIndex + 1}</td>
                              <td>{metric(item.actual)}</td>
                              <td>{metric(item.lower)}</td>
                              <td>{metric(item.upper)}</td>
                              <td>{item.covered ? "Yes" : "No"}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </section>
                    <div className="ml-table-wrap" tabIndex={0} role="region" aria-label="Fixed-horizon prediction trace table">
                      <table className="ml-table"><caption>Fixed-horizon rolling-origin predictions</caption>
                        <thead><tr><th scope="col">Origin row</th><th scope="col">Horizon</th><th scope="col">Target row</th><th scope="col">Actual</th><th scope="col">Naive</th><th scope="col">Moving average</th><th scope="col">Drift</th></tr></thead>
                        <tbody>{(result.methods[0]?.predictions ?? []).map((row) => <tr key={row.originRowIndex + "-" + row.horizon + "-" + row.rowIndex}><th scope="row">{row.originRowIndex + 1}</th><td>{row.horizon}</td><td>{row.rowIndex + 1}</td><td>{metric(row.actual)}</td><td>{metric(row.naive)}</td><td>{metric(row.movingAverage)}</td><td>{metric(row.drift)}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </>
                )}

                {result.warnings.length ? <div className="ml-warning-list"><strong>Interpretation limits</strong><ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div> : null}
                <div className="ml-export">
                  <button className="btn" type="button" onClick={exportExperiment}>Export experiment JSON</button>
                  <button className="btn primary" type="button" onClick={() => void saveExperimentToAccount()} disabled={workspaceBusy}>
                    {workspaceBusy ? "Saving…" : "Save summary to account"}
                  </button>
                  <span className="tiny muted">Account saves contain metrics/configuration only; JSON export can include per-row predictions.</span>
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
