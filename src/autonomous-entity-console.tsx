import { useCallback, useEffect, useRef, useState } from "react";
import {
  createInitialEntityState, runAutonomousEntityCycle, setEntityStatus, summarizeEntityLearning,
  type EntityCycleContext, type EntityExecutionResult, type EntityGoal,
  type EntityObservation, type EntityState,
} from "./autonomous-entity-core";
import { inspectEntityPersistence, loadEntityState, saveEntityState } from "./autonomous-entity-store";
import { inspectLocalOllama, proposeGoalsWithOllama, proposeEntityHypothesesWithOllama } from "./local-ollama-runtime";
import "./autonomous-entity-console.css";

const CYCLE_INTERVAL = 180_000;
const MODEL_KEY = "darkfinmo-entity-local-model-v1";
type JsonObject = Record<string, unknown>;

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
  const [cycleBusy, setCycleBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const stateRef = useRef<EntityState | null>(null);
  const runningRef = useRef(false);

  const persist = useCallback(async (next: EntityState) => {
    stateRef.current = next;
    setState(next);
    const saved = await saveEntityState(next);
    setStorageMessage(saved.message);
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
    try {
      const result = await runAutonomousEntityCycle(current, {
        observe: observePlatform,
        proposeGoals: selectedModel ? (context: EntityCycleContext) => proposeGoalsWithOllama(selectedModel, context) : undefined,
        proposeHypotheses: selectedModel ? (context: EntityCycleContext) => proposeEntityHypothesesWithOllama(selectedModel, context) : undefined,
        execute: (goal) => executeGoal(goal, current),
      });
      const latestIntent = stateRef.current?.status;
      const finalState = {
        ...result.state,
        status: latestIntent === "paused" ? "paused" as const : result.state.status,
        selectedModel: selectedModel || null,
      };
      await persist(finalState);
      setStatusMessage(finalState.status === "paused"
        ? "Autonomy paused after the current read-only action completed."
        : result.outcome === "executed"
        ? "Completed: " + (result.goal?.title ?? "an autonomous objective")
        : result.outcome === "idle" ? "No useful new task is available; the entity is waiting." : "Entity is paused.");
      if (result.modelProposalError) setModelMessage("Local model reasoning step failed; deterministic fallback remains available: " + result.modelProposalError);
    } catch (error) {
      const failed: EntityState = { ...current, cycleCount: current.cycleCount + 1, lastCycleAt: new Date().toISOString(), lastDecision: "error", lastError: error instanceof Error ? error.message.slice(0, 220) : "Autonomous cycle failed." };
      await persist(failed);
      setStatusMessage(failed.lastError ?? "Autonomous cycle failed.");
    } finally {
      setCycleBusy(false);
      runningRef.current = false;
    }
  }, [persist, selectedModel]);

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
    <div className="entity-model-panel">
      <div className="entity-model-head"><div><h3>Private local reasoning model</h3><p className="entity-muted">Optional Ollama on your own computer. Without it, the entity uses a deterministic fallback, not generative AI.</p></div>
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
  </section>;
}
