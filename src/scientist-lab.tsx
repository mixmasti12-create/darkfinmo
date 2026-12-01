import { useEffect, useState, type ChangeEvent } from "react";
import { AutonomousEntityConsole } from "./autonomous-entity-console";
import { StatisticalInferenceLab } from "./statistical-inference-lab";
import { PairedStatisticalInferenceLab } from "./paired-statistical-inference-lab";
import { runScientistCouncil } from "./scientist-orchestrator";
import { createReproducibilityBundle, verifyReproducibilityBundle } from "./reproducibility-bundle";
import type { BundleVerificationResult } from "./reproducibility-bundle";
import type { ScientistCouncilRun } from "./scientist-orchestrator";
import { clearLocalModelCache, inspectLocalModelCache } from "./local-model-cache";
import type { LocalModelCacheStatus } from "./local-model-cache";
import { getActiveDataset, subscribeToDatasetSession } from "./dataset-session";
import { getExperimentHistory, subscribeToExperimentSession } from "./experiment-session";
import { scientistReportToMarkdown } from "./scientist-engine.js";
import { formatStorageBytes, inspectLocalAiCapabilities } from "./local-ai-capabilities";
import type { LocalAiCapabilities } from "./local-ai-capabilities";
import type { AnalysisResult } from "./data-studio.types";
import type { ScientistExperimentSummary, ScientistReport } from "./scientist-lab.types";
import "./scientist-lab.css";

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
  const [councilRun, setCouncilRun] = useState<ScientistCouncilRun | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Import a dataset in Data Studio to begin.");
  const [runtimeCapabilities, setRuntimeCapabilities] = useState<LocalAiCapabilities | null>(null);
  const [runtimeChecking, setRuntimeChecking] = useState(false);
  const [runtimeCheckError, setRuntimeCheckError] = useState("");
  const [bundleBusy, setBundleBusy] = useState(false);
  const [bundleStatus, setBundleStatus] = useState("");
  const [bundleError, setBundleError] = useState("");
  const [bundleVerifyBusy, setBundleVerifyBusy] = useState(false);
  const [bundleVerifyResult, setBundleVerifyResult] = useState<BundleVerificationResult | null>(null);
  const [bundleVerifyError, setBundleVerifyError] = useState("");
  const [modelCache, setModelCache] = useState<LocalModelCacheStatus | null>(null);
  const [modelCacheBusy, setModelCacheBusy] = useState(false);
  const [modelCacheMessage, setModelCacheMessage] = useState("");

  useEffect(() => {
    const syncDataset = () => {
      setDataset(getActiveDataset());
      setReport(null);
      setCouncilRun(null);
      setBundleVerifyResult(null);
      setBundleVerifyError("");
      setError("");
    };
    const syncExperiments = () => {
      setExperiments(getExperimentHistory());
      setReport(null);
      setCouncilRun(null);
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

  async function inspectDarkFinmoModelCache() {
    if (modelCacheBusy) return;
    setModelCacheBusy(true);
    setModelCacheMessage("");
    try {
      const result = await inspectLocalModelCache();
      setModelCache(result);
      setModelCacheMessage(result.supported ? "DarkFinMo model cache inspected." : "Browser cache access is unavailable.");
    } finally {
      setModelCacheBusy(false);
    }
  }

  async function clearDarkFinmoModelCache() {
    if (modelCacheBusy || !modelCache?.entryCount) return;
    const confirmed = window.confirm("Delete only files in DarkFinMo's named local model cache? Other browser caches will not be touched.");
    if (!confirmed) return;
    setModelCacheBusy(true);
    setModelCacheMessage("");
    try {
      const cleared = await clearLocalModelCache();
      const refreshed = await inspectLocalModelCache();
      setModelCache(refreshed);
      setModelCacheMessage(cleared ? "DarkFinMo model cache cleared." : "Some app-owned cache entries could not be deleted.");
    } finally {
      setModelCacheBusy(false);
    }
  }

  function generate() {
    if (!dataset) {
      setError("Import and analyze a dataset in Data Studio first.");
      return;
    }
    try {
      const next = runScientistCouncil(dataset, experiments, question);
      setCouncilRun(next);
      setReport(next.report);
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

  function exportCouncilAudit() {
    if (!councilRun || !dataset) return;
    downloadText(safeName(dataset.fileName) + "-scientist-council-audit.json", JSON.stringify(councilRun, null, 2), "application/json;charset=utf-8");
  }

  async function exportReproducibilityBundle() {
    if (!dataset || bundleBusy) return;
    setBundleBusy(true);
    setBundleError("");
    setBundleStatus("");
    try {
      const bundle = await createReproducibilityBundle(dataset, experiments, councilRun);
      downloadText(safeName(dataset.fileName) + "-reproducibility-bundle.json", JSON.stringify(bundle, null, 2), "application/json;charset=utf-8");
      setBundleStatus(bundle.integrity.datasetFingerprint
        ? "Bundle exported with dataset and bundle SHA-256 fingerprints."
        : "Bundle exported, but dataset fingerprinting was unavailable or skipped. Check the integrity section.");
    } catch (caught) {
      setBundleError(caught instanceof Error ? caught.message : "The reproducibility bundle could not be created.");
    } finally {
      setBundleBusy(false);
    }
  }

  async function verifyExistingBundle(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!file || bundleVerifyBusy) return;
    setBundleVerifyBusy(true);
    setBundleVerifyError("");
    setBundleVerifyResult(null);
    try {
      if (file.size > 5 * 1024 * 1024) {
        throw new Error("The selected bundle exceeds the 5 MiB verification limit.");
      }
      const parsed: unknown = JSON.parse(await file.text());
      const result = await verifyReproducibilityBundle(parsed, dataset);
      setBundleVerifyResult(result);
    } catch (caught) {
      setBundleVerifyError(caught instanceof Error ? caught.message : "The selected file could not be verified.");
    } finally {
      setBundleVerifyBusy(false);
    }
  }



  return (
    <div className="scientist-shell">
      <div className="pagehead">
        <div>
          <div className="eyebrow">Evidence-linked research assistant</div>
          <h1>Entity Core &amp; Scientist Lab</h1>
          <p className="sub">Turn data-quality signals and model experiments into observations, testable hypotheses and a reproducible report.</p>
        </div>
        <span className="badge">Autonomous entity · experimental</span>
      </div>

      <AutonomousEntityConsole />

      <div className="scientist-privacy" role="note">
        <strong>Important:</strong> The Scientist Council below remains deterministic and evidence-linked; it is not a group of independent generative models. The Independent Entity Core above is experimental: it can generate and pursue bounded research objectives using the shared browser WebLLM model after the user loads it. Entity Core and Agent OS keep separate prompts and memory namespaces while sharing one local inference kernel. Its current tools are read-only. Neither component proves consciousness or scientific discovery.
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

      <section className="card scientist-runtime" aria-labelledby="scientist-model-manager-title">
        <div className="cardhead"><div><h2 id="scientist-model-manager-title">Local model catalogue</h2><p className="tiny muted">Review the first offline text-model candidate before any download is permitted.</p></div><span className="badge">Not installed</span></div>
        <div className="scientist-runtime-plan"><strong>SmolLM2 360M Instruct · ONNX Q4</strong><p>Approximately 370 MiB for the listed weights file alone. Tokenizer, configuration and runtime assets add to the full download. CPU/WebAssembly is the intended baseline; actual speed and memory use must be measured on each device.</p><p>Repository: <a href="https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct" target="_blank" rel="noreferrer">Hugging Face model card</a> · <a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noreferrer">Apache 2.0 license</a></p></div>
        <p className="scientist-runtime-status" role="status">Candidate pinned to revision 6849e9f43f1a64e4604f0ef9d23adc8af4b4508f. Download is deliberately disabled until every required artifact, exact byte size and integrity hash is verified. No model files have been fetched or cached.</p>
        <div className="scientist-actions"><button className="btn" type="button" disabled aria-disabled="true">Download unavailable — manifest verification pending</button><span className="tiny muted">No automatic downloads. No cloud inference.</span></div>
        <div className="scientist-model-cache">
          <div>
            <h3>DarkFinMo model cache</h3>
            <p className="tiny muted">Inspect or clear only this application's named model cache. Other origin caches are not enumerated or deleted.</p>
          </div>
          <div className="scientist-actions">
            <button className="btn" type="button" onClick={() => void inspectDarkFinmoModelCache()} disabled={modelCacheBusy}>
              {modelCacheBusy ? "Working…" : "Inspect DarkFinMo cache"}
            </button>
            <button className="btn" type="button" onClick={() => void clearDarkFinmoModelCache()} disabled={modelCacheBusy || !modelCache?.entryCount}>
              Clear DarkFinmo model cache
            </button>
          </div>
          {modelCache ? (
            <p className="scientist-runtime-status" role="status" aria-live="polite">
              {modelCache.supported
                ? modelCache.entryCount + " DarkFinMo model cache entr" + (modelCache.entryCount === 1 ? "y" : "ies") + " found."
                : "DarkFinMo model cache is unavailable."} {modelCacheMessage}
            </p>
          ) : <p className="scientist-runtime-status" role="status" aria-live="polite">Cache not inspected yet.</p>}
        </div>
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

          <StatisticalInferenceLab dataset={dataset} />
          <PairedStatisticalInferenceLab dataset={dataset} />

          {report ? (
            <>
              {councilRun ? (
                <section className="card scientist-council" aria-labelledby="scientist-council-title">
                  <div className="cardhead">
                    <div>
                      <h2 id="scientist-council-title">Scientist Council Trace</h2>
                      <p className="tiny muted">Six deterministic local reviewers. No generative model, network, filesystem or external tools were used.</p>
                    </div>
                    <span className={"badge scientist-council-status scientist-council-status-" + councilRun.status}>{councilRun.status.replace(/-/g, " ")}</span>
                  </div>
                  <div className="scientist-council-meta">
                    <div><span>Execution mode</span><strong>{councilRun.mode}</strong></div>
                    <div><span>Evidence register</span><strong>{councilRun.evidenceRegister.length} item(s)</strong></div>
                    <div><span>Review roles</span><strong>{councilRun.agents.length}</strong></div>
                    <div><span>Run time</span><strong>{new Date(councilRun.runAt).toLocaleString()}</strong></div>
                  </div>
                  <div className="scientist-council-agents">
                    {councilRun.agents.map((agent, index) => (
                      <article className="scientist-council-agent" key={agent.id}>
                        <div className="scientist-council-agent-head">
                          <span className="scientist-council-agent-number">{index + 1}</span>
                          <div><h3>{agent.name}</h3><p>{agent.role}</p></div>
                          <span className={"scientist-council-agent-status scientist-council-agent-status-" + agent.status}>{agent.status.replace(/-/g, " ")}</span>
                        </div>
                        <p className="scientist-council-agent-summary">{agent.summary}</p>
                        {agent.findings.length ? (
                          <ul className="scientist-council-findings">
                            {agent.findings.map((item) => (
                              <li key={item.id}>
                                <span className={"scientist-council-severity scientist-council-severity-" + item.severity}>{item.severity}</span>
                                <div><p>{item.summary}</p>
                                  {item.evidenceIds.length ? <small>Evidence: {item.evidenceIds.join(", ")}</small> : null}
                                  <small>Next: {item.nextAction}</small>
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </article>
                    ))}
                  </div>
                  <div className="scientist-council-audit">
                    <strong>Execution audit</strong>
                    <ol>
                      {councilRun.auditTrail.map((entry) => (
                        <li key={entry.sequence}>
                          <span>{entry.sequence}. {entry.agentName}</span>
                          <span>{entry.outcome} · {entry.findingCount} finding(s)</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div className="scientist-council-safeguards">
                    <strong>Safeguards</strong>
                    <ul>{councilRun.safeguards.map((item) => <li key={item}>{item}</li>)}</ul>
                  </div>
                  <div className="scientist-actions">
                    <button className="btn" type="button" onClick={exportCouncilAudit}>Export council audit JSON</button>
                    <button className="btn primary" type="button" onClick={() => void exportReproducibilityBundle()} disabled={bundleBusy}>
                      {bundleBusy ? "Preparing bundle…" : "Export reproducibility bundle"}
                    </button>
                    <span className="tiny muted">Includes dataset fingerprint, aggregate analysis, experiment metadata and council provenance; raw rows and per-row predictions are excluded.</span>
                    {bundleStatus ? <span className="tiny muted" role="status" aria-live="polite">{bundleStatus}</span> : null}
                    {bundleError ? <span className="scientist-warning" role="alert">{bundleError}</span> : null}
                    <label className="tiny muted">
                      Verify an exported bundle (JSON, maximum 5 MiB)
                      <input type="file" accept=".json,application/json" onChange={(event) => void verifyExistingBundle(event)} disabled={bundleVerifyBusy} />
                    </label>
                    {bundleVerifyBusy ? <span className="tiny muted" role="status">Checking bundle integrity locally…</span> : null}
                    {bundleVerifyResult ? (
                      <div className={bundleVerifyResult.status === "verified" ? "scientist-runtime-status" : "scientist-warning"} role="status" aria-live="polite">
                        <strong>Bundle check: {bundleVerifyResult.status}</strong>
                        <div>Bundle hash: {bundleVerifyResult.bundleHash} · Loaded dataset: {bundleVerifyResult.datasetMatch}</div>
                        {bundleVerifyResult.messages.map((message) => <div key={message}>{message}</div>)}
                      </div>
                    ) : null}
                    {bundleVerifyError ? <span className="scientist-warning" role="alert">{bundleVerifyError}</span> : null}
                    <span className="tiny muted">This checks file integrity and an optional dataset match. SHA-256 is not a digital signature, data-authenticity check or scientific validation.</span>
                  </div>
                </section>
              ) : null}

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
