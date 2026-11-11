import { useEffect, useRef, useState } from "react";
import { getActiveDataset, subscribeToDatasetSession } from "./dataset-session";
import { getExperimentHistory, subscribeToExperimentSession } from "./experiment-session";
import { generateScientistReport, scientistReportToMarkdown } from "./scientist-engine.js";
import { formatStorageBytes, inspectLocalAiCapabilities } from "./local-ai-capabilities";
import type { LocalAiCapabilities } from "./local-ai-capabilities";
import type { LocalAiCommand, LocalAiEvent, LocalModelBackend } from "./local-ai-engine";
import type { AnalysisResult } from "./data-studio.types";
import type { ScientistExperimentSummary, ScientistReport } from "./scientist-lab.types";
import "./scientist-lab.css";

type LocalModelStatus = "not-loaded" | "loading" | "ready" | "generating" | "unloading" | "clearing" | "interrupted" | "error";
type LocalModelProgress = { status: string; file: string | null; progress: number | null; loaded: number | null; total: number | null };

function safeName(value: string) {
  return value.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "dataset";
}

function downloadText(fileName: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatMetric(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 }).format(value);
  }
  return value === null || value === undefined ? "—" : String(value);
}

function metricsSummary(metrics: ScientistExperimentSummary["metrics"]) {
  if (Array.isArray(metrics)) {
    return metrics.map((row) => Object.entries(row).map(([key, value]) => key + ": " + formatMetric(value)).join(", ")).join(" | ");
  }
  return Object.entries(metrics).map(([key, value]) => key + ": " + formatMetric(value)).join(" · ");
}

export function ScientistLab() {
  const [dataset, setDataset] = useState<AnalysisResult | null>(() => getActiveDataset());
  const [experiments, setExperiments] = useState(() => getExperimentHistory());
  const [question, setQuestion] = useState("");
  const [report, setReport] = useState<ScientistReport | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Import a dataset in Data Studio to begin.");
  const [runtimeCapabilities, setRuntimeCapabilities] = useState<LocalAiCapabilities | null>(null);
  const [runtimeChecking, setRuntimeChecking] = useState(false);
  const [runtimeCheckError, setRuntimeCheckError] = useState("");
  const [localModelStatus, setLocalModelStatus] = useState<LocalModelStatus>("not-loaded");
  const [localModelBackend, setLocalModelBackend] = useState<LocalModelBackend>("wasm");
  const [localModelMessage, setLocalModelMessage] = useState("No model downloaded. Your browser has not requested model files.");
  const [localModelError, setLocalModelError] = useState("");
  const [localModelProgress, setLocalModelProgress] = useState<LocalModelProgress | null>(null);
  const [localModelPrompt, setLocalModelPrompt] = useState("");
  const [localModelOutput, setLocalModelOutput] = useState("");
  const localModelWorkerRef = useRef<Worker | null>(null);
  const localModelRequestRef = useRef(0);
  const localModelActionRef = useRef<"load" | "generate" | "unload" | "clear-cache" | null>(null);

  useEffect(() => {
    const syncDataset = () => {
      setDataset(getActiveDataset());
      setReport(null);
      setError("");
    };
    const syncExperiments = () => {
      setExperiments(getExperimentHistory());
      setReport(null);
    };
    syncDataset();
    syncExperiments();
    const stopDataset = subscribeToDatasetSession(syncDataset);
    const stopExperiments = subscribeToExperimentSession(syncExperiments);
    return () => {
      stopDataset();
      stopExperiments();
    };
  }, []);

  useEffect(() => () => {
    localModelWorkerRef.current?.terminate();
    localModelWorkerRef.current = null;
  }, []);

  function nextLocalModelRequestId() {
    localModelRequestRef.current += 1;
    return "local-model-" + localModelRequestRef.current;
  }

  function getLocalModelWorker() {
    if (localModelWorkerRef.current) return localModelWorkerRef.current;
    const worker = new Worker(new URL("./local-ai.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<LocalAiEvent>) => {
      const message = event.data;
      switch (message.type) {
        case "progress":
          setLocalModelProgress(message.progress);
          setLocalModelMessage(message.progress.file
            ? "Loading " + message.progress.file
            : "Preparing model files and runtime…");
          break;
        case "loaded":
          localModelActionRef.current = null;
          setLocalModelStatus("ready");
          setLocalModelBackend(message.backend);
          setLocalModelProgress(null);
          setLocalModelMessage("Model loaded in the browser Worker. Prompts stay on this device.");
          break;
        case "generated":
          localModelActionRef.current = null;
          setLocalModelStatus("ready");
          setLocalModelOutput(message.text);
          setLocalModelMessage("Draft generated locally. It has not been checked against scientific sources or calculations.");
          break;
        case "unloaded":
          localModelActionRef.current = null;
          setLocalModelStatus("not-loaded");
          setLocalModelProgress(null);
          setLocalModelOutput("");
          setLocalModelMessage("Model unloaded from memory. Cached files remain on this device.");
          break;
        case "cache-cleared":
          localModelActionRef.current = null;
          setLocalModelStatus("not-loaded");
          setLocalModelProgress(null);
          setLocalModelOutput("");
          setLocalModelMessage("DarkFinMo's dedicated model cache was cleared.");
          break;
        case "error": {
          const action = localModelActionRef.current;
          localModelActionRef.current = null;
          setLocalModelStatus(action === "generate" || action === "unload" ? "ready" : "error");
          setLocalModelError(message.message);
          setLocalModelMessage("The local model operation did not complete.");
          break;
        }
      }
    };
    worker.onerror = () => {
      localModelActionRef.current = null;
      setLocalModelStatus("error");
      setLocalModelError("The browser model worker stopped unexpectedly. Retry or stop the worker and reload the page.");
      setLocalModelMessage("Local inference is unavailable.");
      setLocalModelProgress(null);
    };
    localModelWorkerRef.current = worker;
    return worker;
  }

  function loadLocalModel() {
    if (!runtimeCapabilities) {
      setLocalModelError("Run the device readiness check before loading a model.");
      return;
    }
    if (!runtimeCapabilities.secureContext || !runtimeCapabilities.workerSupport
      || !runtimeCapabilities.wasmSupport || !runtimeCapabilities.cacheStorageSupport) {
      setLocalModelError("This browser is missing a secure context, Web Worker, WebAssembly or Cache Storage. The model cannot be loaded here.");
      return;
    }
    if (localModelBackend === "webgpu" && (
      runtimeCapabilities.webGpuReadiness !== "available" || runtimeCapabilities.webGpuShaderF16Support !== true
    )) {
      setLocalModelError("This device has not confirmed WebGPU shader-f16 support. Choose the WebAssembly CPU backend.");
      return;
    }
    setLocalModelError("");
    setLocalModelOutput("");
    setLocalModelProgress(null);
    setLocalModelStatus("loading");
    setLocalModelMessage("Starting an explicit model download/load. The model is not bundled with DarkFinMo.");
    localModelActionRef.current = "load";
    const command: LocalAiCommand = {
      type: "load",
      requestId: nextLocalModelRequestId(),
      backend: localModelBackend
    };
    getLocalModelWorker().postMessage(command);
  }

  function generateLocalDraft() {
    if (localModelStatus !== "ready" || !localModelWorkerRef.current) return;
    const prompt = localModelPrompt.trim();
    if (prompt.length < 2 || prompt.length > 4000) {
      setLocalModelError("Enter a prompt from 2 to 4,000 characters.");
      return;
    }
    setLocalModelError("");
    setLocalModelOutput("");
    setLocalModelStatus("generating");
    setLocalModelMessage("Generating a draft in the local browser Worker…");
    localModelActionRef.current = "generate";
    const command: LocalAiCommand = { type: "generate", requestId: nextLocalModelRequestId(), prompt };
    localModelWorkerRef.current.postMessage(command);
  }

  function unloadLocalModel() {
    if (localModelStatus !== "ready" || !localModelWorkerRef.current) return;
    setLocalModelError("");
    setLocalModelStatus("unloading");
    localModelMessageReset("Unloading model from active memory…");
    localModelActionRef.current = "unload";
    const command: LocalAiCommand = { type: "unload", requestId: nextLocalModelRequestId() };
    localModelWorkerRef.current.postMessage(command);
  }

  function clearLocalModelCache() {
    if (["loading", "ready", "generating", "unloading", "clearing"].includes(localModelStatus)) return;
    setLocalModelError("");
    setLocalModelStatus("clearing");
    localModelMessageReset("Deleting the dedicated DarkFinMo model cache…");
    localModelActionRef.current = "clear-cache";
    const command: LocalAiCommand = { type: "clear-cache", requestId: nextLocalModelRequestId() };
    getLocalModelWorker().postMessage(command);
  }

  function stopLocalModelWorker() {
    localModelWorkerRef.current?.terminate();
    localModelWorkerRef.current = null;
    localModelActionRef.current = null;
    setLocalModelStatus("interrupted");
    setLocalModelProgress(null);
    setLocalModelError("");
    setLocalModelMessage("Worker stopped. Completed cache files may remain; use Clear model cache to remove them.");
  }

  function localModelMessageReset(message: string) {
    setLocalModelMessage(message);
  }

  async function checkLocalRuntime() {
    if (runtimeChecking) return;
    setRuntimeChecking(true);
    setRuntimeCheckError("");
    try {
      const result = await inspectLocalAiCapabilities();
      setRuntimeCapabilities(result);
    } catch (caught) {
      setRuntimeCheckError(caught instanceof Error ? caught.message : "The browser capability check could not be completed.");
    } finally {
      setRuntimeChecking(false);
    }
  }

  function generate() {
    if (!dataset) {
      setError("Import and analyze a dataset in Data Studio first.");
      return;
    }
    try {
      const next = generateScientistReport(dataset, experiments, question);
      setReport(next);
      setError("");
      setStatus("Research report generated locally. Review each evidence item and caveat.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The report could not be generated.");
    }
  }

  function exportMarkdown() {
    if (!report || !dataset) return;
    downloadText(safeName(dataset.fileName) + "-scientist-report.md", scientistReportToMarkdown(report), "text/markdown;charset=utf-8");
  }

  function exportJson() {
    if (!report || !dataset) return;
    downloadText(safeName(dataset.fileName) + "-scientist-report.json", JSON.stringify(report, null, 2), "application/json;charset=utf-8");
  }

  return (
    <div className="scientist-shell">
      <div className="pagehead">
        <div>
          <div className="eyebrow">Evidence-linked research assistant</div>
          <h1>Scientist Lab</h1>
          <p className="sub">Turn data-quality signals and model experiments into observations, testable hypotheses and a reproducible report.</p>
        </div>
        <span className="badge">Deterministic v1 · no LLM API</span>
      </div>

      <div className="scientist-privacy" role="note">
        <strong>Important:</strong> Scientist Lab v1 uses transparent rules, not a generative AI model. It suggests hypotheses and follow-up tests; it does not confirm discoveries, infer causality, or run external experiments. Your data and experiment history stay in browser memory.
      </div>

      <section className="card scientist-runtime" aria-labelledby="scientist-runtime-title">
        <div className="cardhead">
          <div>
            <h2 id="scientist-runtime-title">Local AI runtime readiness</h2>
            <p className="tiny muted">Check whether this browser exposes the building blocks for optional on-device inference.</p>
          </div>
          <span className="badge">No model downloaded</span>
        </div>
        <p className="scientist-runtime-disclosure">
          This check does not download a model, send your dataset anywhere, or run AI inference. WebGPU is tested by requesting and immediately releasing a temporary device. A positive result is not a model-performance benchmark.
        </p>
        <div className="scientist-actions">
          <button className="btn primary" type="button" onClick={() => void checkLocalRuntime()} disabled={runtimeChecking}>
            {runtimeChecking ? "Checking device…" : runtimeCapabilities ? "Check again" : "Check device readiness"}
          </button>
          <span className="tiny muted">Runs only after you press the button.</span>
        </div>
        <p className="scientist-runtime-status" role="status" aria-live="polite">
          {runtimeChecking ? "Checking browser capabilities…" : runtimeCapabilities ? "Device capability check completed. No model was downloaded or started." : "Not checked yet. No model is installed or running."}
        </p>
        {runtimeCheckError ? <div className="scientist-warning" role="alert">{runtimeCheckError}</div> : null}
        {runtimeCapabilities ? (
          <>
            <div className="scientist-runtime-grid">
              <div><span>Secure context</span><strong>{runtimeCapabilities.secureContext ? "Available" : "Not secure"}</strong></div>
              <div><span>WebAssembly CPU path</span><strong>{runtimeCapabilities.wasmSupport ? "Available" : "Unavailable"}</strong></div>
              <div><span>Web Worker support</span><strong>{runtimeCapabilities.workerSupport ? "Available" : "Unavailable"}</strong></div>
              <div><span>WebGPU adapter + device</span><strong>{runtimeCapabilities.webGpuReadiness.replace(/-/g, " ")}</strong></div>
              <div><span>IndexedDB model cache</span><strong>{runtimeCapabilities.indexedDbSupport ? "Available" : "Unavailable"}</strong></div>
              <div><span>Cache Storage</span><strong>{runtimeCapabilities.cacheStorageSupport ? "Available" : "Unavailable"}</strong></div>
              <div><span>Browser connection hint</span><strong>{runtimeCapabilities.connection}</strong></div>
              <div><span>Origin storage estimate</span><strong>{runtimeCapabilities.storageEstimateAvailable ? formatStorageBytes(runtimeCapabilities.storageUsageBytes) + " used / " + formatStorageBytes(runtimeCapabilities.storageQuotaBytes) + " quota" : "Not reported"}</strong></div>
            </div>
            <p className="tiny muted">Checked {new Date(runtimeCapabilities.checkedAt).toLocaleString()}. Storage figures describe this website origin, not free device RAM or space reserved for a model. Browser caches may be cleared or evicted. The connection value is only the browser's online/offline hint.</p>
          </>
        ) : null}
        <div className="scientist-runtime-plan">
          <strong>Runtime decision</strong>
          <p>Portable baseline: compact models through WebAssembly. Optional acceleration: WebGPU when available. Generative local chat is a separate opt-in download and is not enabled in this build. Data Studio, ML Workbench and deterministic Scientist Lab continue without a local LLM.</p>
        </div>
      </section>

      <section className="card local-model-manager" aria-labelledby="local-model-manager-title">
        <div className="cardhead">
          <div>
            <h2 id="local-model-manager-title">Optional local model draft assistant</h2>
            <p className="tiny muted">SmolLM2 360M Instruct · Transformers.js · ONNX Runtime Web</p>
          </div>
          <span className="badge">Opt-in · on device</span>
        </div>
        <div className="local-model-disclosure" role="note">
          This is a small English drafting model, not a verified scientist. It can make mistakes and invent explanations. It has no tools, no source verification and no access to your imported CSV. A prompt is sent only to the local browser Worker after you press Generate; model weights are fetched from Hugging Face only after you press Download and load.
        </div>
        <div className="local-model-meta">
          <div><span>Model</span><strong>onnx-community/SmolLM2-360M-Instruct-ONNX</strong></div>
          <div><span>Model revision</span><strong>fe7c7db</strong></div>
          <div><span>Upstream licence</span><strong>Apache-2.0</strong></div>
          <div><span>Execution</span><strong>Browser Worker · no remote inference API</strong></div>
        </div>
        <p className="tiny muted">
          <a href="https://huggingface.co/onnx-community/SmolLM2-360M-Instruct-ONNX" target="_blank" rel="noopener noreferrer">Model repository</a>
          {" · "}
          <a href="https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct" target="_blank" rel="noopener noreferrer">Upstream model card and licence</a>
        </p>
        <div className="local-model-controls">
          <label className="scientist-question">
            Inference backend
            <select
              value={localModelBackend}
              onChange={(event) => setLocalModelBackend(event.currentTarget.value as LocalModelBackend)}
              disabled={["loading", "ready", "generating", "unloading", "clearing"].includes(localModelStatus)}
            >
              <option value="wasm">CPU / WebAssembly · about 386 MB model weights</option>
              <option
                value="webgpu"
                disabled={!runtimeCapabilities || runtimeCapabilities.webGpuReadiness !== "available" || runtimeCapabilities.webGpuShaderF16Support !== true}
              >
                WebGPU q4f16 · about 272 MB model weights
              </option>
            </select>
          </label>
          <div className="local-model-action-row">
            <button
              className="btn primary"
              type="button"
              onClick={loadLocalModel}
              disabled={["loading", "ready", "generating", "unloading", "clearing"].includes(localModelStatus)}
            >
              {localModelStatus === "loading"
                ? "Loading model…"
                : localModelBackend === "webgpu"
                  ? "Download and load local model (~272 MB)"
                  : "Download and load local model (~386 MB)"}
            </button>
            {localModelStatus === "loading" || localModelStatus === "generating" ? (
              <button className="btn" type="button" onClick={stopLocalModelWorker}>Stop worker</button>
            ) : null}
            {localModelStatus === "ready" ? (
              <button className="btn" type="button" onClick={unloadLocalModel}>Unload model</button>
            ) : null}
            <button
              className="btn ghost"
              type="button"
              onClick={clearLocalModelCache}
              disabled={["loading", "ready", "generating", "unloading", "clearing"].includes(localModelStatus)}
            >
              {localModelStatus === "clearing" ? "Clearing cache…" : "Clear model cache"}
            </button>
          </div>
        </div>
        <p className="local-model-status" role="status" aria-live="polite">{localModelMessage}</p>
        {localModelProgress ? (
          <div className="local-model-progress">
            <div className="local-model-progress-head">
              <span>{localModelProgress.file || "Model/runtime file"}</span>
              <strong>{localModelProgress.progress === null ? localModelProgress.status : Math.round(localModelProgress.progress) + "%"}</strong>
            </div>
            {localModelProgress.progress !== null ? <progress max={100} value={localModelProgress.progress} aria-label="Local model file download progress" /> : null}
            {localModelProgress.loaded !== null && localModelProgress.total !== null ? (
              <p className="tiny muted">{formatStorageBytes(localModelProgress.loaded)} of {formatStorageBytes(localModelProgress.total)} for this file</p>
            ) : null}
          </div>
        ) : null}
        {localModelError ? <div className="scientist-warning" role="alert">{localModelError}</div> : null}
        <label className="scientist-question">
          Local model prompt
          <textarea
            rows={3}
            maxLength={4000}
            value={localModelPrompt}
            onChange={(event) => setLocalModelPrompt(event.currentTarget.value)}
            placeholder="Ask for a draft research outline, protocol checklist or explanation. Do not paste secrets."
            disabled={localModelStatus !== "ready"}
          />
        </label>
        <div className="local-model-action-row">
          <button className="btn primary" type="button" onClick={generateLocalDraft} disabled={localModelStatus !== "ready" || localModelPrompt.trim().length < 2}>
            Generate local draft
          </button>
          <span className="tiny muted">Maximum 4,000 prompt characters · 192 generated tokens · English-focused.</span>
        </div>
        {localModelOutput ? (
          <section className="local-model-output" aria-labelledby="local-model-output-title">
            <div className="cardhead"><h3 id="local-model-output-title">Unverified local draft</h3><span className="badge">Not evidence</span></div>
            <pre>{localModelOutput}</pre>
            <p className="tiny muted">Do not treat this output as a measurement, citation, scientific discovery, market forecast or investment recommendation. Verify all claims independently.</p>
          </section>
        ) : null}
        <p className="tiny muted">
          Weight-file sizes are approximate; tokenizer/config/runtime files and inference memory require extra storage. Browser storage is best-effort and may be evicted. An offline reload works only while all required files remain cached.
        </p>
      </section>

      {!dataset ? (
        <section className="card scientist-empty">
          <h2>No dataset loaded</h2>
          <p>Import and analyze a CSV in Data Studio. You can then run models in ML Workbench and return here to generate an evidence-linked report.</p>
        </section>
      ) : (
        <>
          <section className="card scientist-setup" aria-labelledby="scientist-setup-title">
            <div className="cardhead">
              <div><h2 id="scientist-setup-title">Research context</h2><p className="tiny muted">{dataset.fileName} · {dataset.dataset.rowCount.toLocaleString("en-IN")} rows · {dataset.dataset.columnCount} columns · {experiments.length} in-memory experiment(s)</p></div>
              <span className="badge">Local only</span>
            </div>
            <label className="scientist-question">Research question (optional)
              <textarea rows={2} maxLength={300} value={question} onChange={(event) => setQuestion(event.currentTarget.value)} placeholder="What relationship or outcome are you investigating?" />
            </label>
            <div className="scientist-actions">
              <button className="btn primary" type="button" onClick={generate}>Generate research report</button>
              <span className="tiny muted">Uses the current Data Studio profile and up to 20 recent ML Workbench runs.</span>
            </div>
            <p className="scientist-status" role="status" aria-live="polite">{status}</p>
            {error ? <div className="scientist-warning" role="alert">{error}</div> : null}
          </section>

          {report ? (
            <>
              <section className="scientist-summary" aria-label="Report summary">
                <div className="card scientist-metric"><span>Observations</span><strong>{report.observations.length}</strong></div>
                <div className="card scientist-metric"><span>Hypotheses to test</span><strong>{report.hypotheses.length}</strong></div>
                <div className="card scientist-metric"><span>Experiment summaries</span><strong>{report.experiments.length}</strong></div>
                <div className="card scientist-metric"><span>Evidence items</span><strong>{report.evidence.length}</strong></div>
              </section>

              <section className="card scientist-section" aria-labelledby="scientist-observations-title">
                <div className="cardhead"><div><h2 id="scientist-observations-title">Research observations</h2><p className="tiny muted">Measured signals from the current dataset and experiment history.</p></div></div>
                <div className="scientist-observation-list">
                  {report.observations.map((item) => (
                    <article className="scientist-observation" key={item.id}>
                      <div className="scientist-observation-head"><h3>{item.title}</h3><span>{item.category}</span></div>
                      <p>{item.detail}</p>
                      <p className="tiny muted">Evidence: {item.evidenceIds.join(", ") || "No numeric evidence ID"}</p>
                    </article>
                  ))}
                </div>
              </section>

              <section className="card scientist-section" aria-labelledby="scientist-hypotheses-title">
                <div className="cardhead"><div><h2 id="scientist-hypotheses-title">Hypotheses to test</h2><p className="tiny muted">These are candidate explanations, not confirmed findings.</p></div></div>
                {report.hypotheses.length ? (
                  <div className="scientist-hypothesis-list">
                    {report.hypotheses.map((item, index) => (
                      <article className="scientist-hypothesis" key={item.id}>
                        <div className="scientist-hypothesis-head"><span>H{index + 1}</span><h3>{item.statement}</h3></div>
                        <p><strong>Evidence:</strong> {item.evidenceIds.join(", ")}</p>
                        <p><strong>Suggested test:</strong> {item.suggestedTest}</p>
                        <p className="scientist-caveat"><strong>Caveat:</strong> {item.caveat}</p>
                      </article>
                    ))}
                  </div>
                ) : <p className="scientist-empty-inline">No candidate hypotheses met the current conservative rules. This does not prove that no relationships exist.</p>}
              </section>

              <section className="card scientist-section" aria-labelledby="scientist-experiments-title">
                <div className="cardhead"><div><h2 id="scientist-experiments-title">Experiment review</h2><p className="tiny muted">Summaries only; raw rows and full prediction arrays are excluded.</p></div></div>
                {report.experiments.length ? (
                  <div className="scientist-table-wrap">
                    <table className="scientist-table">
                      <caption>Recent ML Workbench runs in this browser session</caption>
                      <thead><tr><th scope="col">Run</th><th scope="col">Task</th><th scope="col">Model</th><th scope="col">Target</th><th scope="col">Split</th><th scope="col">Metrics</th><th scope="col">Baseline result</th></tr></thead>
                      <tbody>{report.experiments.map((item) => (
                        <tr key={item.id}>
                          <th scope="row">#{item.id}</th><td>{item.task}</td><td>{item.model}</td><td>{item.targetColumn || "—"}</td><td>{item.splitMethod} · {item.trainCount}/{item.testCount}</td><td>{metricsSummary(item.metrics)}</td><td>{item.beatsBaseline === null ? item.bestByMae : item.beatsBaseline ? "Beat baseline" : "Did not beat baseline"}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <p className="scientist-empty-inline">No ML Workbench runs are in the current session. The report still uses Data Studio quality and association evidence.</p>}
              </section>

              <section className="card scientist-section" aria-labelledby="scientist-recommendations-title">
                <div className="cardhead"><h2 id="scientist-recommendations-title">Recommended next tests</h2></div>
                <ol className="scientist-recommendations">{report.recommendations.map((item, index) => <li key={index}>{item}</li>)}</ol>
              </section>

              <section className="card scientist-section" aria-labelledby="scientist-evidence-title">
                <div className="cardhead"><div><h2 id="scientist-evidence-title">Evidence register</h2><p className="tiny muted">Every observation/hypothesis points to one or more entries here.</p></div></div>
                <div className="scientist-table-wrap">
                  <table className="scientist-table">
                    <caption>Evidence items used by this report</caption>
                    <thead><tr><th scope="col">Evidence ID</th><th scope="col">Source</th><th scope="col">Measure</th><th scope="col">Value</th><th scope="col">Sample size</th></tr></thead>
                    <tbody>{report.evidence.map((item) => <tr key={item.id}><th scope="row">{item.id}</th><td>{item.source}</td><td>{item.label}</td><td>{item.value}</td><td>{item.sampleSize ?? "—"}</td></tr>)}</tbody>
                  </table>
                </div>
              </section>

              <section className="card scientist-section" aria-labelledby="scientist-limitations-title">
                <div className="cardhead"><h2 id="scientist-limitations-title">Limitations and safeguards</h2></div>
                <ul className="scientist-limitations">{report.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul>
                <p className="tiny muted">Generated {report.generatedAt} · {report.engine} v{report.version}</p>
              </section>

              <section className="scientist-export" aria-label="Export report">
                <button className="btn primary" type="button" onClick={exportMarkdown}>Export report Markdown</button>
                <button className="btn" type="button" onClick={exportJson}>Export report JSON</button>
                <span className="tiny muted">Exports include provenance and aggregate evidence, not the original dataset rows.</span>
              </section>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
