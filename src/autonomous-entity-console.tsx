import { useCallback, useEffect, useRef, useState } from "react";
import { CoordinationPanel } from "./coordination-bus/panel";
import {
  createInitialEntityState, createInitialEntityModelUsage, runAutonomousEntityCycle, setEntityStatus, summarizeEntityLearning,
  type EntityCycleContext, type EntityExecutionResult, type EntityGoal,
  type EntityModelUsage, type EntityObservation, type EntityState,
} from "./autonomous-entity-core";
import { inspectEntityPersistence, loadEntityState, saveEntityState } from "./autonomous-entity-store";
import { inspectLocalOllama, proposeGoalsWithOllama, proposeEntityHypothesesWithOllama, type LocalOllamaUsageSample } from "./local-ollama-runtime";
import { DEFAULT_BROWSER_MODEL_ID, BrowserInferenceClient, getBrowserInferenceClient, unloadBrowserInferenceClient, formatStorageSize, inspectBrowserRuntime, probeBrowserModelConfigInPage, probeBrowserModelShardInPage, proposeGoalsWithBrowserModel, proposeHypothesesWithBrowserModel, requestBrowserStoragePersistence, type BrowserModelProbe, type BrowserRuntimeStatus } from "./browser-local-runtime";
import { getBrowserModelKernel } from "./browser-model-kernel";
import "./autonomous-entity-console.css";

// Give phone GPUs time to cool down between on-device inference cycles.
const CYCLE_INTERVAL = 300_000;
const MODEL_KEY = "darkfinmo-entity-local-model-v1";
type JsonObject = Record<string, unknown>;
interface EntityCycleModelUsage {
  goalCalls: number;
  hypothesisCalls: number;
  successfulCalls: number;
  failedCalls: number;
  promptTokens: number;
  generatedTokens: number;
  inferenceTimeMs: number;
  usageReports: number;
  lastCallAt: string | null;
}
function mergeModelUsage(previous: EntityModelUsage | undefined, cycle: EntityCycleModelUsage, usedFallback: boolean, modelName: string): EntityModelUsage {
  const base = previous ?? createInitialEntityModelUsage();
  return {
    ...base,
    goalCalls: base.goalCalls + cycle.goalCalls,
    hypothesisCalls: base.hypothesisCalls + cycle.hypothesisCalls,
    successfulCalls: base.successfulCalls + cycle.successfulCalls,
    failedCalls: base.failedCalls + cycle.failedCalls,
    promptTokens: base.promptTokens + cycle.promptTokens,
    generatedTokens: base.generatedTokens + cycle.generatedTokens,
    inferenceTimeMs: base.inferenceTimeMs + cycle.inferenceTimeMs,
    usageReports: base.usageReports + cycle.usageReports,
    modelAssistedCycles: base.modelAssistedCycles + (cycle.successfulCalls > 0 ? 1 : 0),
    deterministicFallbackCycles: base.deterministicFallbackCycles + (usedFallback ? 1 : 0),
    lastCallAt: cycle.lastCallAt ?? base.lastCallAt,
    lastModelName: cycle.lastCallAt ? modelName : base.lastModelName,
  };
}
function formatCount(value: number): string {
  return new Intl.NumberFormat().format(value);
}
function formatInferenceTime(value: number): string {
  return value >= 1000 ? (value / 1000).toFixed(1) + " s" : Math.round(value) + " ms";
}

async function getJson(path: string): Promise<JsonObject> {
  const response = await fetch(path, { headers: { Accept: "application/json" }, cache: "no-store" });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("DarkFinMo endpoint returned HTTP " + response.status + ".");
  }
  return body as JsonObject;
}
function brief(value: unknown): string {
  if (typeof value === "string") return value.replace(/_/g, " ").slice(0, 140);
  if (value === true) return "enabled";
  if (value === false) return "disabled";
  return "not reported";
}
async function observePlatform(): Promise<EntityObservation[]> {
  const routes = [
    ["Platform health", "/api/health"],
    ["Public research search", "/api/v1/research/search/status"],
    ["Scholarly research", "/api/v1/research/scholarly/status"],
    ["Financial intelligence search", "/api/v1/intelligence/search/status"],
  ] as const;
  return Promise.all(routes.map(async ([title, path]) => {
    try {
      const data = await getJson(path);
      const nested = data.capabilities && typeof data.capabilities === "object" ? data.capabilities as JsonObject : {};
      const content = title === "Platform health"
        ? "status=" + brief(data.status) + "; persistence=" + brief(data.persistence) + "; scientist tools=" + brief(nested.localScientistTools)
        : "status=" + brief(data.status ?? data.mode ?? data.provider) + "; provider=" + brief(data.provider ?? data.mode);
      return { title, content, source: "DarkFinMo read-only API", sourceUrl: new URL(path, location.origin).toString() };
    } catch (error) {
      return { title, content: "Unavailable: " + (error instanceof Error ? error.message : "check failed"), source: "DarkFinMo read-only API" };
    }
  }));
}
function recentMemory(state: EntityState): string {
  return state.memories.slice(-8).map((item) => "[" + item.kind + "] " + item.title + ": " + item.content.slice(0, 220)).join("\n");
}
async function executeGoal(goal: EntityGoal, state: EntityState): Promise<EntityExecutionResult> {
  if (goal.action === "audit-platform") {
    const observed = await observePlatform();
    return {
      summary: "Inspected " + observed.length + " read-only platform capabilities. No settings or services changed.",
      memories: observed.map((item) => ({
        kind: "observation" as const, title: item.title, content: item.content, source: item.source,
        sourceUrl: item.sourceUrl ?? null, confidence: 0.85, verification: "system-observation" as const,
      })),
    };
  }
  if (goal.action === "check-local-model") {
    const status = await inspectLocalOllama();
    return {
      summary: status.connected ? "Local Ollama replied; " + status.models.length + " model(s) detected." : "Local model runtime unavailable: " + (status.error ?? "not connected"),
      memories: [{
        kind: "observation", title: "Local reasoning runtime check",
        content: status.connected ? "Local Ollama available; installed models: " + (status.models.map((model) => model.name).join(", ") || "none")
          : "Ollama loopback probe failed: " + (status.error ?? "no response"),
        source: "Local Ollama capability probe", sourceUrl: null, confidence: 0.95, verification: "system-observation",
      }],
    };
  }
  if (goal.action === "search-public-web") {
    if (!goal.query) throw new Error("No approved AI research query was provided.");
    const data = await getJson("/api/v1/research/search?q=" + encodeURIComponent(goal.query));
    const results = Array.isArray(data.results) ? data.results.slice(0, 5) : [];
    const memories = results.flatMap((raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
      const item = raw as JsonObject;
      const title = typeof item.title === "string" ? item.title.trim().slice(0, 180) : "";
      const snippet = typeof item.snippet === "string" ? item.snippet.trim().slice(0, 850) : "";
      const url = typeof item.url === "string" ? item.url : null;
      if (!title || !snippet) return [];
      return [{
        kind: "research" as const, title, content: snippet,
        source: typeof item.engine === "string" ? "Public search · " + item.engine.slice(0, 70) : "Public web search",
        sourceUrl: url, confidence: 0.3, verification: "unverified-source" as const,
      }];
    });
    return {
      summary: "Ran public AI research for '" + goal.query + "'. Saved " + memories.length + " unverified source lead(s); they are not confirmed facts.",
      memories,
    };
  }
  if (goal.action === "reflect-memory") {
    const countResearch = state.memories.filter((item) => item.kind === "research").length;
    const countObservations = state.memories.filter((item) => item.kind === "observation").length;
    return {
      summary: "Reviewed recent memory and retained source uncertainty. No external actions taken.",
      memories: [{
        kind: "reflection", title: "Reflection after cycle " + state.cycleCount,
        content: "Memory contains " + countResearch + " unverified research lead(s) and " + countObservations + " system observation(s).\n\n" + recentMemory(state).slice(0, 1600),
        source: "Entity internal reflection", sourceUrl: null, confidence: 0.6, verification: "internal-reflection",
      }],
    };
  }
  throw new Error("This goal is outside the permitted action set.");
}
function formatDate(value: string | null): string {
  if (!value) return "Not yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not yet" : date.toLocaleString();
}

export function AutonomousEntityConsole() {
  const [state, setState] = useState<EntityState | null>(null);
  const [storageMessage, setStorageMessage] = useState("Loading local entity memory…");
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [modelMessage, setModelMessage] = useState("No local model checked. Deterministic planning remains available.");
  const [modelBusy, setModelBusy] = useState(false);
  const [browserStatus, setBrowserStatus] = useState<BrowserRuntimeStatus | null>(null);
  const [browserMessage, setBrowserMessage] = useState("Browser-local AI has not been checked.");
  const [browserDiagnostic, setBrowserDiagnostic] = useState("");
  const [browserProgress, setBrowserProgress] = useState<number | null>(null);
  const [browserReady, setBrowserReady] = useState(false);
  const [browserModelId, setBrowserModelId] = useState<string | null>(null);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [cycleBusy, setCycleBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const stateRef = useRef<EntityState | null>(null);
  const runningRef = useRef(false);
  const browserClientRef = useRef<BrowserInferenceClient | null>(null);

  const persist = useCallback(async (next: EntityState) => {
    stateRef.current = next;
    setState(next);
    const saved = await saveEntityState(next);
    setStorageMessage(saved.message);
  }, []);

  useEffect(() => {
    const client = getBrowserInferenceClient((progress, text) => {
      setBrowserProgress(progress);
      setBrowserMessage(text);
    });
    browserClientRef.current = client;
    const unsubscribe = getBrowserModelKernel().subscribe((status) => {
      setBrowserReady(status.loaded);
      setBrowserModelId(status.loaded ? status.modelId : null);
      if (status.progress !== null) setBrowserProgress(status.progress);
      if (status.loading || status.loaded || status.lastError) setBrowserMessage(status.lastError ?? status.message);
    });
    return () => {
      unsubscribe();
      client.dispose();
      if (browserClientRef.current === client) browserClientRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void loadEntityState().then((saved) => {
      if (!active) return;
      const next = saved ?? createInitialEntityState();
      stateRef.current = next;
      setState(next);
      void saveEntityState(next).then((result) => { if (active) setStorageMessage(result.message); });
    });
    try { setSelectedModel(localStorage.getItem(MODEL_KEY) ?? ""); } catch { setSelectedModel(""); }
    return () => { active = false; };
  }, []);

  const checkBrowser = useCallback(async () => {
    setBrowserBusy(true);
    setBrowserMessage("Checking HTTPS, WebGPU, browser workers and local storage…");
    try {
      const result = await inspectBrowserRuntime();
      setBrowserStatus(result);
      setBrowserMessage(result.supported
        ? "This browser exposes the requirements for local WebGPU inference. Model loading still needs a separate user action."
        : result.reason ?? "This browser cannot run the starter model.");
    } catch (error) {
      setBrowserMessage(error instanceof Error ? error.message : "Browser capability check failed.");
    } finally { setBrowserBusy(false); }
  }, []);

  const diagnoseBrowserModelAccess = useCallback(async () => {
    if (browserBusy) return;
    setBrowserBusy(true);
    setBrowserDiagnostic("Testing the small model configuration request from the page and browser worker…");
    const summarize = (label: string, result: BrowserModelProbe) => {
      const target = result.responseUrl ? new URL(result.responseUrl).host : "no response URL";
      return label + ": " + (result.ok
        ? "OK · HTTP " + result.status + " · " + result.bytes + " bytes · " + target
        : "FAILED · " + (result.error ?? "unknown error") + (result.status !== null ? " · HTTP " + result.status : "") + (target ? " · " + target : ""));
    };
    let workerClient: BrowserInferenceClient | null = null;
    try {
      const modelId = browserStatus?.recommendedModelId ?? DEFAULT_BROWSER_MODEL_ID;
      const pageResult = await probeBrowserModelConfigInPage(modelId);
      workerClient = new BrowserInferenceClient();
      const [pageShard, workerResult] = await Promise.all([
        probeBrowserModelShardInPage(modelId),
        workerClient.probe(modelId),
      ]);
      const workerShard = (workerResult as BrowserModelProbe & { shard?: BrowserModelProbe }).shard;
      const summarizeShard = (label: string, result: BrowserModelProbe | undefined) => {
        if (!result) return label + ": no result";
        const target = result.responseUrl ? new URL(result.responseUrl).host : "no response URL";
        return label + ": " + (result.ok
          ? "HEADERS OK · HTTP " + result.status + " · " + target + " · " + (result.contentRange ?? result.contentLength ?? "size not exposed")
          : "FAILED · " + (result.error ?? "unknown error") + (target ? " · " + target : ""));
      };
      setBrowserDiagnostic([
        "Selected model: " + modelId,
        summarize("Page config", pageResult),
        summarize("Worker config", workerResult),
        summarizeShard("Page model shard (1-byte range, aborted after headers)", pageShard),
        summarizeShard("Worker model shard (1-byte range, aborted after headers)", workerShard),
      ].join("\\n"));
      setBrowserMessage("Model metadata diagnostic finished. No model weights were downloaded.");
    } catch (error) {
      setBrowserDiagnostic("Diagnostic failed: " + (error instanceof Error ? error.message : "unknown error"));
    } finally {
      workerClient?.dispose();
      setBrowserBusy(false);
    }
  }, [browserBusy, browserStatus?.recommendedModelId]);

  const loadBrowserModel = useCallback(async () => {
    if (browserBusy || !browserStatus?.supported) return;
    setBrowserBusy(true);
    setBrowserProgress(0);
    setBrowserMessage("Requesting local browser storage and preparing the starter model…");
    try {
      const persistence = await requestBrowserStoragePersistence();
      setBrowserMessage(persistence === true
        ? "Persistent browser storage was granted. Loading the model…"
        : persistence === false
        ? "Persistent storage was not granted. Loading may still work, but cached data can be evicted."
        : "Persistent storage request is unavailable. Loading may still work.");
      const modelId = browserStatus.recommendedModelId || DEFAULT_BROWSER_MODEL_ID;
      const client = browserClientRef.current ?? getBrowserInferenceClient((progress, text) => {
        setBrowserProgress(progress);
        setBrowserMessage(text);
      });
      browserClientRef.current = client;
      await client.load(modelId);
      setBrowserReady(true);
      setBrowserModelId(modelId);
      setBrowserMessage("Browser-local model loaded: " + modelId + ". Inference runs on this device while this page remains open.");
      setBrowserProgress(1);
    } catch (error) {
      browserClientRef.current?.dispose();
      browserClientRef.current = null;
      setBrowserReady(false);
      setBrowserModelId(null);
      setBrowserMessage(error instanceof Error ? error.message : "Browser model could not be loaded.");
    } finally { setBrowserBusy(false); }
  }, [browserBusy, browserStatus]);

  const unloadBrowserModel = useCallback(async () => {
    try {
      await unloadBrowserInferenceClient();
      setBrowserReady(false);
      setBrowserProgress(null);
      setBrowserMessage("Shared browser model unloaded. Cached model files may remain in browser storage.");
    } catch (error) {
      setBrowserMessage(error instanceof Error ? error.message : "Shared browser model could not be unloaded.");
    }
  }, []);

  const checkModel = useCallback(async () => {
    if (modelBusy) return;
    setModelBusy(true);
    setModelMessage("Checking Ollama on this device…");
    try {
      const result = await inspectLocalOllama();
      const names = result.models.map((model) => model.name);
      setModels(names);
      if (result.connected && names.length) {
        const next = names.includes(selectedModel) ? selectedModel : names[0];
        setSelectedModel(next);
        try { localStorage.setItem(MODEL_KEY, next); } catch { /* selection remains in this page */ }
        setModelMessage("Connected to this device. Selected " + next + ". No paid API is used.");
      } else if (result.connected) {
        setSelectedModel("");
        try { localStorage.removeItem(MODEL_KEY); } catch { /* ignore */ }
        setModelMessage("Ollama is running, but no model is installed.");
      } else setModelMessage((result.error ?? "Local Ollama unavailable.") + " Deterministic fallback remains active.");
    } finally { setModelBusy(false); }
  }, [modelBusy, selectedModel]);

  const runCycle = useCallback(async () => {
    const current = stateRef.current;
    if (!current || current.status !== "running" || runningRef.current) return;
    runningRef.current = true;
    setCycleBusy(true);
    setStatusMessage("Observing DarkFinMo and deciding what to investigate next…");
    const cycleUsage: EntityCycleModelUsage = {
      goalCalls: 0, hypothesisCalls: 0, successfulCalls: 0, failedCalls: 0,
      promptTokens: 0, generatedTokens: 0, inferenceTimeMs: 0, usageReports: 0,
      lastCallAt: null,
    };
    const onUsage = (sample: LocalOllamaUsageSample) => {
      if (sample.promptTokens !== null) cycleUsage.promptTokens += sample.promptTokens;
      if (sample.generatedTokens !== null) cycleUsage.generatedTokens += sample.generatedTokens;
      if (sample.inferenceTimeMs !== null) cycleUsage.inferenceTimeMs += sample.inferenceTimeMs;
      cycleUsage.usageReports += 1;
    };
    const proposeGoals = async (context: EntityCycleContext) => {
      cycleUsage.goalCalls += 1;
      cycleUsage.lastCallAt = new Date().toISOString();
      try {
        const localClient = browserReady ? browserClientRef.current : null;
        const result = localClient
          ? await proposeGoalsWithBrowserModel(localClient, context, onUsage)
          : await proposeGoalsWithOllama(selectedModel, context, { onUsage });
        cycleUsage.successfulCalls += 1;
        return result;
      } catch (error) {
        cycleUsage.failedCalls += 1;
        throw error;
      }
    };
    const proposeHypotheses = async (context: EntityCycleContext) => {
      if (!(context.evidenceMemories?.length)) return [];
      cycleUsage.hypothesisCalls += 1;
      cycleUsage.lastCallAt = new Date().toISOString();
      try {
        const localClient = browserReady ? browserClientRef.current : null;
        const result = localClient
          ? await proposeHypothesesWithBrowserModel(localClient, context, onUsage)
          : await proposeEntityHypothesesWithOllama(selectedModel, context, { onUsage });
        cycleUsage.successfulCalls += 1;
        return result;
      } catch (error) {
        cycleUsage.failedCalls += 1;
        throw error;
      }
    };
    try {
      const result = await runAutonomousEntityCycle(current, {
        observe: observePlatform,
        proposeGoals: (browserReady || selectedModel) ? proposeGoals : undefined,
        proposeHypotheses: (browserReady || selectedModel) ? proposeHypotheses : undefined,
        execute: (goal) => executeGoal(goal, current),
      });
      const latestIntent = stateRef.current?.status;
      const modelUsage = mergeModelUsage(
        current.modelUsage, cycleUsage,
        result.state.reasoningMode === "deterministic-fallback",
        browserReady ? browserModelId ?? DEFAULT_BROWSER_MODEL_ID : selectedModel,
      );
      const finalState = {
        ...result.state,
        modelUsage,
        status: latestIntent === "paused" ? "paused" as const : result.state.status,
        selectedModel: browserReady ? browserModelId ?? DEFAULT_BROWSER_MODEL_ID : selectedModel || null,
      };
      await persist(finalState);
      setStatusMessage(finalState.status === "paused"
        ? "Autonomy paused after the current read-only action completed."
        : result.outcome === "executed"
        ? "Completed: " + (result.goal?.title ?? "an autonomous objective")
        : result.outcome === "idle" ? "No useful new task is available; the entity is waiting." : "Entity is paused.");
      if (result.modelProposalError) setModelMessage("Local model reasoning step failed; deterministic fallback remains available: " + result.modelProposalError);
    } catch (error) {
      const failed: EntityState = {
        ...current,
        modelUsage: mergeModelUsage(current.modelUsage, cycleUsage, true, browserReady ? browserModelId ?? DEFAULT_BROWSER_MODEL_ID : selectedModel),
        cycleCount: current.cycleCount + 1,
        lastCycleAt: new Date().toISOString(),
        lastDecision: "error",
        lastError: error instanceof Error ? error.message.slice(0, 220) : "Autonomous cycle failed.",
      };
      await persist(failed);
      setStatusMessage(failed.lastError ?? "Autonomous cycle failed.");
    } finally {
      setCycleBusy(false);
      runningRef.current = false;
    }
  }, [persist, selectedModel, browserReady]);

  useEffect(() => {
    if (!state || state.status !== "running") return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState === "visible") await runCycle();
      if (!cancelled) timer = window.setTimeout(() => { void tick(); }, CYCLE_INTERVAL);
    };
    void tick();
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [state?.status, runCycle]);

  const start = useCallback(async () => {
    const current = stateRef.current ?? createInitialEntityState();
    await persist(setEntityStatus(current, "running"));
    setStatusMessage("Independent operation started. The entity now selects its own permitted research objectives.");
  }, [persist]);
  const pause = useCallback(async () => {
    if (!stateRef.current) return;
    await persist(setEntityStatus(stateRef.current, "paused"));
    setStatusMessage("Autonomy paused. Existing memory is retained.");
  }, [persist]);
  const selectModel = useCallback((value: string) => {
    setSelectedModel(value);
    try { if (value) localStorage.setItem(MODEL_KEY, value); else localStorage.removeItem(MODEL_KEY); } catch { /* in-memory selection */ }
  }, []);

  if (!state) return <section className="card entity-console"><p className="entity-muted" role="status">Loading the autonomous entity core…</p></section>;
  const complete = state.goals.filter((goal) => goal.status === "completed").length;
  const blocked = state.goals.filter((goal) => goal.status === "blocked").length;
  const recentGoals = [...state.goals].slice(-5).reverse();
  const memories = [...state.memories].slice(-5).reverse();
  const hypotheses = [...(state.hypotheses ?? [])].slice(-5).reverse();
  const recentLearning = [...(state.learningRecords ?? [])].slice(-5).reverse();
  const actionProfiles = summarizeEntityLearning(state.learningRecords ?? []);
  const persistence = inspectEntityPersistence();
  const modelUsage = state.modelUsage ?? createInitialEntityModelUsage();
  const totalModelCalls = modelUsage.goalCalls + modelUsage.hypothesisCalls;

  return <section className="card entity-console" aria-labelledby="entity-console-title">
    <div className="entity-console-head">
      <div><div className="eyebrow">Autonomous cognition · local-first</div><h2 id="entity-console-title">Independent Entity Core</h2>
        <p className="entity-muted">DarkFinMo can generate objectives, retain local memory and pursue evidence-led AI research.</p></div>
      <span className={"entity-state-pill " + (state.status === "running" ? "is-running" : "is-paused")}>{state.status === "running" ? "Autonomy active" : "Paused"}</span>
    </div>
    <div className="entity-disclosure">The entity can choose its own permitted research objectives and act through read-only tools. It cannot run shell commands, edit source code, access private account records, trade, alter permissions or deploy itself. It runs only while this DarkFinMo page is open and visible; it is not an always-on server process.</div>
    <div className="entity-metrics">
      <div><span>Autonomous cycles</span><strong>{state.cycleCount}</strong></div>
      <div><span>Completed goals</span><strong>{complete}</strong></div>
      <div><span>Research memories</span><strong>{state.memories.filter((item) => item.kind === "research").length}</strong></div>
      <div><span>Blocked goals</span><strong>{blocked}</strong></div>
    </div>
    <div className="entity-browser-model-panel">
      <div className="entity-model-head">
        <div><h3>Browser AI runtime · no Termux</h3><p className="entity-muted">Runs a small generative model in this browser using your device GPU when supported. The model is downloaded only after you choose to load it.</p></div>
        <span className={"entity-state-pill " + (browserReady ? "is-running" : "is-paused")}>{browserReady ? "Model loaded" : browserStatus?.supported ? "Device ready to check" : "Not loaded"}</span>
      </div>
      <div className="entity-actions">
        <button type="button" className="btn" onClick={() => void checkBrowser()} disabled={browserBusy}>{browserBusy ? "Checking…" : "Check this device"}</button>
        <button type="button" className="btn" onClick={() => void diagnoseBrowserModelAccess()} disabled={browserBusy}>{browserBusy ? "Testing…" : "Diagnose model access"}</button>
        <button type="button" className="btn primary" onClick={() => void loadBrowserModel()} disabled={browserBusy || browserReady || !browserStatus?.supported}>{browserBusy ? "Preparing…" : "Download and load starter model"}</button>
        <button type="button" className="btn" onClick={unloadBrowserModel} disabled={!browserReady || browserBusy}>Unload model</button>
      </div>
      {browserProgress !== null ? <progress className="entity-browser-progress" max={1} value={Math.max(0, Math.min(1, browserProgress))} /> : null}
      <p className="entity-muted" role="status" aria-live="polite">{browserMessage}</p>
      {browserDiagnostic ? <pre className="entity-muted" role="status" aria-live="polite">{browserDiagnostic}</pre> : null}
      {browserStatus ? <div className="entity-learning-grid">
        <div><span>Secure context</span><strong>{browserStatus.secureContext ? "Available" : "Unavailable"}</strong></div>
        <div><span>WebGPU adapter</span><strong>{browserStatus.webgpu ? "Available" : "Unavailable"}</strong></div>
        <div><span>GPU shader feature</span><strong>{browserStatus.shaderF16Available ? "shader-f16" : "Unavailable"}</strong></div>
        <div><span>Browser memory store</span><strong>{browserStatus.indexedDb ? "IndexedDB" : "Unavailable"}</strong></div>
        <div><span>Storage estimate</span><strong>{formatStorageSize(browserStatus.usageBytes)} used</strong><small>{formatStorageSize(browserStatus.quotaBytes)} quota</small></div>
      </div> : null}
      <p className="entity-muted">Starter: {DEFAULT_BROWSER_MODEL_ID}. It is a small connectivity model, not a finance-grade forecaster. Download size and inference speed vary by device. The model and memory remain in this browser profile when storage is retained; closing the page stops inference. Nothing in this feature grants access to other phone folders.</p>
    </div>
    <div className="entity-model-panel">
      <div className="entity-model-head"><div><h3>Optional local companion model</h3><p className="entity-muted">Optional Ollama or Termux companion for users who want a separate local runtime. Browser AI above is the no-Termux path.</p></div>
        <button type="button" className="btn" onClick={() => void checkModel()} disabled={modelBusy}>{modelBusy ? "Checking…" : "Check local model"}</button></div>
      <div className="entity-model-controls"><label htmlFor="entity-local-model">Installed model</label>
        <select id="entity-local-model" value={selectedModel} onChange={(event) => selectModel(event.currentTarget.value)} disabled={!models.length}>
          {models.length ? models.map((model) => <option key={model} value={model}>{model}</option>) : <option value="">No local model detected</option>}
        </select></div>
      <p className="entity-muted" role="status" aria-live="polite">{modelMessage}</p>
      <details className="entity-ollama-help"><summary>Connect a free local model</summary>
        <ol>
          <li>Install Ollama on the computer that will run the model and download a small instruct model, such as <code>qwen2.5:0.5b</code>.</li>
          <li>Allow only exact DarkFinMo website origins in <code>OLLAMA_ORIGINS</code>. Do not use a wildcard: the local Ollama API has no built-in authentication.</li>
          <li>Restart Ollama, keep it running, then check the model again.</li>
        </ol>
        <p className="entity-muted">Preview: <code>https://darkfinmo-preview.onrender.com</code>. Production: <code>https://darkfinmo-production.onrender.com</code>. Only platform observations and recent entity memory are sent to the local model to propose objectives.</p>
      </details>
    </div>
    <div className="entity-ai-activity">
      <div className="entity-hypothesis-head">
        <h3>Local AI processing activity</h3>
        <span className="entity-memory-kind">{totalModelCalls ? modelUsage.lastModelName ?? "Local Ollama" : "No inference recorded"}</span>
      </div>
      <div className="entity-ai-activity-grid">
        <div><span>Local model calls</span><strong>{formatCount(totalModelCalls)}</strong><small>{formatCount(modelUsage.successfulCalls)} successful · {formatCount(modelUsage.failedCalls)} failed</small></div>
        <div><span>Prompt tokens reported</span><strong>{formatCount(modelUsage.promptTokens)}</strong><small>Local model usage metadata</small></div>
        <div><span>Output tokens reported</span><strong>{formatCount(modelUsage.generatedTokens)}</strong><small>Generated response tokens</small></div>
        <div><span>Reported runtime</span><strong>{formatInferenceTime(modelUsage.inferenceTimeMs)}</strong><small>{formatCount(modelUsage.usageReports)} usage reports</small></div>
        <div><span>Model-assisted cycles</span><strong>{formatCount(modelUsage.modelAssistedCycles)}</strong><small>At least one successful model call</small></div>
        <div><span>Fallback cycles</span><strong>{formatCount(modelUsage.deterministicFallbackCycles)}</strong><small>Deterministic policy selected</small></div>
      </div>
      <p className="entity-muted">This usage is counted only when a local model returns it. It measures model calls and reported processing, not hidden thoughts, intelligence or trading accuracy. It is saved in this browser profile; cloud inference is not included.</p>
      <small className="entity-ai-last-call">{modelUsage.lastCallAt ? "Last local inference attempt: " + formatDate(modelUsage.lastCallAt) : "No local-model inference attempt recorded yet."}</small>
    </div>
    <div className="entity-actions">
      {state.status === "running" ? <button type="button" className="btn" onClick={() => void pause()}>Pause autonomy</button>
        : <button type="button" className="btn primary" onClick={() => void start()}>Start independent operation</button>}
      <span className="entity-muted">One cycle approximately every three minutes while the page is visible.</span>
    </div>
    {cycleBusy ? <p className="entity-status" role="status">Autonomous cycle in progress…</p> : null}
    {statusMessage ? <p className="entity-status" role="status" aria-live="polite">{statusMessage}</p> : null}
    {state.lastError ? <p className="entity-error" role="alert">{state.lastError}</p> : null}
    <div className="entity-memory-status"><strong>Persistent memory</strong><span>{storageMessage}</span><span>{persistence.message}</span>
      <span>Last cycle: {formatDate(state.lastCycleAt)} · Last research: {formatDate(state.lastResearchAt)}</span></div>
    <div className="entity-lists">
      <div><h3>Recent self-generated goals</h3>{recentGoals.length ? <ul>{recentGoals.map((goal) => <li key={goal.id}>
        <div><strong>{goal.title}</strong><span className={"entity-goal-status goal-" + goal.status}>{goal.status.replace(/-/g, " ")}</span></div>
        <p>{goal.rationale}</p>{goal.outcome ? <small>{goal.outcome}</small> : null}
      </li>)}</ul> : <p className="entity-muted">No objectives yet. Start independent operation.</p>}</div>
      <div><h3>Recent memory</h3>{memories.length ? <ul>{memories.map((item) => <li key={item.id}>
        <div><strong>{item.title}</strong><span className="entity-memory-kind">{item.kind}</span></div>
        <p>{item.content.slice(0, 260)}{item.content.length > 260 ? "…" : ""}</p>
        <small>{item.verification.replace(/-/g, " ")} · confidence {Math.round(item.confidence * 100)}%</small>
        {item.sourceUrl ? <a href={item.sourceUrl} target="_blank" rel="noreferrer">Open source</a> : null}
      </li>)}</ul> : <p className="entity-muted">No memory recorded yet.</p>}</div>
    </div>
    <div className="entity-learning-panel">
      <div className="entity-hypothesis-head">
        <h3>Operational learning loop</h3>
        <span className="entity-memory-kind">{(state.learningRecords ?? []).length} outcome records</span>
      </div>
      <p className="entity-muted">The entity tracks which permitted tools produce usable observations and source leads, then uses that history when ranking its next objectives. This measures tool yield and availability, not factual accuracy, scientific validity or model intelligence.</p>
      <div className="entity-learning-grid">
        {actionProfiles.map((profile) => <div key={profile.action}>
          <span>{profile.action.replace(/-/g, " ")}</span>
          <strong>{profile.sampleCount ? Math.round(profile.meanOperationalYield * 100) + "%" : "No runs"}</strong>
          <small>{profile.sampleCount} samples · {Math.round(profile.blockedRate * 100)}% blocked</small>
        </div>)}
      </div>
      {recentLearning.length ? <ul className="entity-learning-history">{recentLearning.map((record) => <li key={record.id}>
        <div><strong>{record.action.replace(/-/g, " ")}</strong><span className={"entity-goal-status " + (record.outcome === "blocked" ? "goal-blocked" : record.outcome === "useful-progress" ? "goal-completed" : "goal-queued")}>{record.outcome.replace(/-/g, " ")}</span></div>
        <p>{record.note}</p>
        <small>{record.evidenceCount} candidate evidence item(s) · {record.independentSourceCount} source host(s) · operational yield {Math.round(record.operationalYield * 100)}%</small>
      </li>)}</ul> : <p className="entity-muted">No completed or blocked objectives have been evaluated yet.</p>}
    </div>
    <div className="entity-hypothesis-panel">
      <div className="entity-hypothesis-head">
        <h3>Provisional world model</h3>
        <span className="entity-memory-kind">{(state.hypotheses ?? []).length} hypotheses recorded</span>
      </div>
      <p className="entity-muted">Local-model hypotheses must cite saved memory IDs. Conflicting source IDs are preserved. A model cannot verify its own claims; every item remains provisional until independently reviewed.</p>
      {hypotheses.length ? <ul>{hypotheses.map((hypothesis) => {
        const evidenceIds = [...new Set([...hypothesis.supportingMemoryIds, ...hypothesis.contradictingMemoryIds])];
        return <li key={hypothesis.id}>
          <div><strong>{hypothesis.statement}</strong>
            <span className={"entity-goal-status " + (hypothesis.status === "contested" ? "goal-blocked" : "goal-queued")}>{hypothesis.status.replace(/-/g, " ")}</span></div>
          <p>{hypothesis.rationale}</p>
          <small>Model confidence (capped, not a truth score): {Math.round(hypothesis.confidence * 100)}%</small>
          <div className="entity-hypothesis-sources">
            {evidenceIds.map((id) => {
              const evidence = state.memories.find((item) => item.id === id);
              if (!evidence) return null;
              const contradictory = hypothesis.contradictingMemoryIds.includes(id);
              return <span key={id} className="entity-hypothesis-source">
                {contradictory ? "Contradicting: " : "Supporting: "}{evidence.title}
                {evidence.sourceUrl ? <> · <a href={evidence.sourceUrl} target="_blank" rel="noreferrer">source</a></> : null}
              </span>;
            })}
          </div>
        </li>;
      })}</ul> : <p className="entity-muted">No hypotheses yet. A connected local model can propose source-cited hypotheses during evidence reflection.</p>}
    </div>
    <CoordinationPanel system="entity-core" />
  </section>;
}
