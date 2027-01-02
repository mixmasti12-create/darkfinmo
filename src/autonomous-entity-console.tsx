import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { runWithTimeout } from "./async-operation-timeout.mjs";
import { CoordinationPanel } from "./coordination-bus/panel";
import { getBrowserCoordinationBusClient } from "./coordination-bus/client";
import {
  appendEntityResearchMemories, classifyEntityTaskDomain, createEntityTaskRecord, createInitialEntityState,
  createInitialEntityModelUsage, isAllowedEntityUserQuery,
  runAutonomousEntityCycle, setEntityStatus, saveEntityTaskBrief, summarizeEntityLearning,
  transitionEntityTaskRecord, updateEntityTaskMissionProgress,
  type EntityCycleContext, type EntityExecutionResult, type EntityGoal, type EntityTaskCapabilityId,
  type EntityModelUsage, type EntityObservation, type EntityState,
} from "./autonomous-entity-core";
import { ENTITY_STATE_CHANGED_EVENT, inspectEntityPersistence, loadEntityState, saveEntityState } from "./autonomous-entity-store";
import { acquireEntityTaskExecutionLock, EntityTaskExecutionLockError } from "./entity-core-execution-lock.mjs";
import { getEntityCoreCapabilities } from "./entity-core-capabilities";
import { ENTITY_CORE_APPLICATION_EXECUTOR_IDS, getEntityCoreSkills } from "./entity-core-skills";
import { authConfigured, neonClient } from "./auth-client";
import { analyzeEntityDocument, ENTITY_DOCUMENT_LIMITS } from "./entity-core-documents";
import { reviewFirstPartyExperience, type EntityExperienceReview } from "./entity-core-experience-review";
import { DEFAULT_BROWSER_MODEL_ID, BrowserInferenceClient, getBrowserInferenceClient, unloadBrowserInferenceClient, formatStorageSize, inspectBrowserRuntime, probeBrowserModelConfigInPage, probeBrowserModelShardInPage, proposeGoalsWithBrowserModel, proposeHypothesesWithBrowserModel, summarizePublicResearchWithBrowserModel, requestBrowserStoragePersistence, type BrowserModelProbe, type BrowserRuntimeStatus, type BrowserUsage } from "./browser-local-runtime";
import { getBrowserModelKernelStatus, subscribeBrowserModelKernelStatus } from "./browser-model-kernel-status";
import type { EntityCoreMissionTerminalReconciliationResult } from "./entity-core-mission-terminal-reconciliation.mjs";
import "./autonomous-entity-console.css";

// Give phone GPUs time to cool down between on-device inference cycles.
const CYCLE_INTERVAL = 300_000;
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
function mergeBriefUsage(
  previous: EntityModelUsage | undefined,
  sample: BrowserUsage | null,
  succeeded: boolean,
  modelName: string,
): EntityModelUsage {
  const base = { ...createInitialEntityModelUsage(), ...(previous ?? {}) };
  return {
    ...base,
    briefCalls: base.briefCalls + 1,
    successfulCalls: base.successfulCalls + (succeeded ? 1 : 0),
    failedCalls: base.failedCalls + (succeeded ? 0 : 1),
    promptTokens: base.promptTokens + (sample?.promptTokens ?? 0),
    generatedTokens: base.generatedTokens + (sample?.generatedTokens ?? 0),
    inferenceTimeMs: base.inferenceTimeMs + (sample?.inferenceTimeMs ?? 0),
    usageReports: base.usageReports + (sample ? 1 : 0),
    lastCallAt: new Date().toISOString(),
    lastModelName: modelName,
  };
}
function mergeModelUsage(previous: EntityModelUsage | undefined, cycle: EntityCycleModelUsage, usedFallback: boolean, modelName: string): EntityModelUsage {
  const base = { ...createInitialEntityModelUsage(), ...(previous ?? {}) };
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

async function postJson(path: string, payload: JsonObject): Promise<JsonObject> {
  const controller = new AbortController();
  const { response, body } = await runWithTimeout(async () => {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    return { response, body };
  }, {
    timeoutMs: 45_000,
    errorMessage: "DarkFinMo research request timed out after 45 seconds.",
    onTimeout: () => controller.abort(),
  });
  if (!response.ok || !body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("DarkFinMo endpoint returned HTTP " + response.status + ".");
  }
  return body as JsonObject;
}

async function getJson(path: string): Promise<JsonObject> {
  const controller = new AbortController();
  const { response, body } = await runWithTimeout(async () => {
    const response = await fetch(path, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    const body: unknown = await response.json().catch(() => null);
    return { response, body };
  }, {
    timeoutMs: 15_000,
    errorMessage: "DarkFinMo data request timed out after 15 seconds.",
    onTimeout: () => controller.abort(),
  });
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
function safePublicHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
function directSearchUrl(engine: "Google" | "Bing" | "DuckDuckGo", query: string): string {
  const bases = {
    Google: "https://www.google.com/search?q=",
    Bing: "https://www.bing.com/search?q=",
    DuckDuckGo: "https://html.duckduckgo.com/html/?q=",
  };
  return bases[engine] + encodeURIComponent(query);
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
    const status = getBrowserModelKernelStatus();
    return {
      summary: status.loaded
        ? "Shared browser model is loaded: " + (status.modelId ?? "model ID unavailable") + "."
        : "Shared browser model is not loaded. Entity Core will use its deterministic fallback.",
      memories: [{
        kind: "observation", title: "Shared browser model status",
        content: status.loaded
          ? "Browser-local WebGPU model loaded: " + (status.modelId ?? "unknown") + ". Inference remains on this page."
          : "No shared browser model is loaded. No external model service or companion was checked.",
        source: "Shared Browser Model Centre", sourceUrl: null, confidence: 1, verification: "system-observation",
      }],
    };
  }
  if (goal.action === "search-public-web") {
    if (!goal.query) throw new Error("No approved AI research query was provided.");
    const data = await postJson("/api/v1/research/search", { query: goal.query });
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
  const [connectorAvailability, setConnectorAvailability] = useState({ githubReadOnlyAvailable: false, renderReadOnlyAvailable: false });
  const [storageMessage, setStorageMessage] = useState("Loading local entity memory…");
  const [browserStatus, setBrowserStatus] = useState<BrowserRuntimeStatus | null>(null);
  const [browserMessage, setBrowserMessage] = useState("Browser-local AI has not been checked.");
  const [browserDiagnostic, setBrowserDiagnostic] = useState("");
  const [browserProgress, setBrowserProgress] = useState<number | null>(null);
  const [browserReady, setBrowserReady] = useState(false);
  const [browserModelId, setBrowserModelId] = useState<string | null>(null);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [cycleBusy, setCycleBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [taskQuery, setTaskQuery] = useState("");
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskNotice, setTaskNotice] = useState("");
  const [taskError, setTaskError] = useState("");
  const [taskResponse, setTaskResponse] = useState<JsonObject | null>(null);
  const [taskFallbackQuery, setTaskFallbackQuery] = useState("");
  const [taskHandoffPending, setTaskHandoffPending] = useState(false);
  const [briefBusy, setBriefBusy] = useState(false);
  const [briefError, setBriefError] = useState("");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentBusy, setDocumentBusy] = useState(false);
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const [experienceText, setExperienceText] = useState("");
  const [experienceBusy, setExperienceBusy] = useState(false);
  const [experienceError, setExperienceError] = useState("");
  const [experienceReview, setExperienceReview] = useState<EntityExperienceReview | null>(null);
  const [experienceTaskId, setExperienceTaskId] = useState<string | null>(null);
  const stateRef = useRef<EntityState | null>(null);
  const runningRef = useRef(false);
  const browserClientRef = useRef<BrowserInferenceClient | null>(null);

  const persist = useCallback(async (next: EntityState) => {
    stateRef.current = next;
    setState(next);
    const saved = await saveEntityState(next);
    setStorageMessage(saved.message);
    if (!saved.supported) {
      throw new Error("Entity Core could not durably save the shared browser state. This operation cannot be reported as complete.");
    }
  }, []);

  const persistMissionReceipt = useCallback(async (reconciliation: EntityCoreMissionTerminalReconciliationResult) => {
    let executionLock: { release: () => Promise<void> } | null = null;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "entity-core-terminal-receipt:" + reconciliation.sourceTask.taskId,
        traceId: reconciliation.sourceTask.traceId,
      });
      let current = await loadEntityState() ?? stateRef.current;
      if (!current) throw new Error("Entity Core memory is unavailable; the mission receipt was not persisted.");
      const sourceTask = (current.tasks ?? []).find((task) => task.taskId === reconciliation.sourceTask.taskId);
      if (!sourceTask) throw new Error("The originating Entity Core task is no longer present in local state.");

      if (sourceTask.status === "waiting-for-approval") {
        current = transitionEntityTaskRecord(current, sourceTask.taskId, "delegated", {
          summary: "Commander accepted the exact Finance & News handoff. Specialist execution is reconciled separately.",
          coordinationMessageId: reconciliation.receiptSummary.coordinationMessageId,
          linkedMissionId: reconciliation.missionId,
        });
      } else if (sourceTask.status !== "delegated"
        || sourceTask.coordinationMessageId !== reconciliation.sourceTask.coordinationMessageId
        || sourceTask.linkedMissionId !== reconciliation.missionId) {
        throw new Error("The local source task no longer matches the accepted coordination message and target mission.");
      }

      let next = updateEntityTaskMissionProgress(current, sourceTask.taskId, reconciliation.missionId, {
        missionStatus: reconciliation.missionStatus,
        totalTasks: reconciliation.totalTasks,
        completedTasks: reconciliation.completedTasks,
        failedTasks: reconciliation.failedTasks,
        activeTasks: reconciliation.activeTasks,
        failureDiagnostics: reconciliation.failureDiagnostics,
        latestSummary: reconciliation.latestSummary,
        updatedAt: reconciliation.updatedAt,
        receiptSummary: reconciliation.receiptSummary,
        ...(reconciliation.terminalReceipt ? { terminalReceipt: reconciliation.terminalReceipt } : {}),
      });
      if (reconciliation.terminalReceipt) {
        const linkedTask = (next.tasks ?? []).find((task) => task.taskId === sourceTask.taskId);
        if (linkedTask?.status === "delegated") {
          next = transitionEntityTaskRecord(next, sourceTask.taskId, "completed", {
            summary: "Finance & News " + reconciliation.targetRuntime
              + " mission " + reconciliation.missionId + " completed with "
              + reconciliation.terminalReceipt.receiptCount
              + " terminal execution receipts and independent Risk Auditor verification. "
              + "Entity Core terminal receipt " + reconciliation.terminalReceipt.receiptId + ".",
            evidenceMemoryIds: linkedTask.evidenceMemoryIds,
            coordinationMessageId: linkedTask.coordinationMessageId,
            linkedMissionId: reconciliation.missionId,
          });
        }
      }
      await persist(next);
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
    }
  }, [persist]);

  const persistNodeMissionHandoffAccepted = useCallback(async (input: {
    taskId: string;
    coordinationMessageId: string;
    missionId: string;
  }) => {
    let executionLock: { release: () => Promise<void> } | null = null;
    try {
      const initial = await loadEntityState() ?? stateRef.current;
      const initialTask = initial?.tasks?.find((task) => task.taskId === input.taskId);
      if (!initialTask) throw new Error("The originating Entity Core task is no longer available.");
      if (initialTask.capabilityId !== "finance-news.commander-handoff"
        || initialTask.domain !== "finance-news"
        || initialTask.coordinationMessageId !== input.coordinationMessageId) {
        throw new Error("The Node mission does not match the original Entity Core finance handoff.");
      }
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: input.taskId,
        traceId: initialTask.traceId,
      });
      const current = await loadEntityState() ?? stateRef.current;
      if (!current) throw new Error("Entity Core state is unavailable; the Node mission link was not saved.");
      const sourceTask = (current.tasks ?? []).find((task) => task.taskId === input.taskId);
      if (!sourceTask || sourceTask.coordinationMessageId !== input.coordinationMessageId) {
        throw new Error("The originating Entity Core task changed while the Node handoff was being confirmed.");
      }
      if (sourceTask.status === "delegated"
        && sourceTask.linkedMissionId === input.missionId) return;
      if (sourceTask.status !== "waiting-for-approval") {
        throw new Error("The source task is not waiting for its Commander handoff decision.");
      }
      const next = transitionEntityTaskRecord(current, sourceTask.taskId, "delegated", {
        summary: "Owner confirmed Node Agent OS mission " + input.missionId
          + ". The finance-only mission is persisted in the Node runtime; no specialist task has been created or executed yet.",
        evidenceMemoryIds: sourceTask.evidenceMemoryIds,
        coordinationMessageId: input.coordinationMessageId,
        linkedMissionId: input.missionId,
      });
      await persist(next);
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* Web Locks are released when the page closes. */ }
      }
    }
  }, [persist]);

  const submitEntityTask = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = taskQuery.trim();
    if (!isAllowedEntityUserQuery(query)) {
      setTaskError("Enter a research question (2–220 characters). Credentials, personal data, shell requests and production deployment commands are not accepted.");
      setTaskNotice("");
      setTaskResponse(null);
      setTaskFallbackQuery("");
      setTaskHandoffPending(false);
      return;
    }

    setTaskBusy(true);
    setTaskError("");
    setTaskNotice("");
    setTaskResponse(null);
    setTaskFallbackQuery("");
    setTaskHandoffPending(false);
    let activeTaskId: string | null = null;
    let executionLock: { release: () => Promise<void> } | null = null;

    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "autonomous-console-public-task",
        traceId: globalThis.crypto?.randomUUID?.() ?? "console-task-" + Date.now().toString(36),
      });
      const current = await loadEntityState() ?? stateRef.current;
      if (current) {
        stateRef.current = current;
        setState(current);
      }
      if (!current) throw new Error("Entity Core memory is still loading. Retry after the workspace is ready.");
      const domain = classifyEntityTaskDomain(query);
      const capabilityId: EntityTaskCapabilityId = domain === "finance-news"
        ? "finance-news.commander-handoff"
        : "general.public-web-research";
      const created = createEntityTaskRecord(current, { query, domain, capabilityId });
      activeTaskId = created.task.taskId;
      await persist(created.state);
      const running = transitionEntityTaskRecord(created.state, activeTaskId, "running");
      await persist(running);

      if (domain === "finance-news") {
        const handoffMessage = await getBrowserCoordinationBusClient().request<{ messageId: string }>("/messages", "POST", {
          senderSystem: "entity-core",
          senderId: "entity-core",
          recipientSystem: "agent-os",
          recipientId: "commander",
          messageType: "handoff",
          entityTaskRef: created.task.taskId,
          subject: "Finance & News research request",
          body: [
            "User request: " + query,
            "Review and, where suitable, create a supervised read-only Finance & News mission.",
            "Preserve original source URLs, publication/event times, retrieval timestamps, assumptions and uncertainty.",
            "This inbox handoff is not an agent dispatch or completed research run.",
            "Entity Core task ID: " + created.task.taskId,
            "Trace ID: " + created.task.traceId,
          ].join("\n"),
          missionRef: null,
        });
        if (!handoffMessage || typeof handoffMessage.messageId !== "string" || !handoffMessage.messageId.trim()) {
          throw new Error("The Coordination Bus did not return the durable source message ID.");
        }
        const latest = stateRef.current ?? running;
        await persist(transitionEntityTaskRecord(latest, activeTaskId, "waiting-for-approval", {
          summary: "Saved to the Finance & News Commander inbox. The exact source message ID is retained for later accepted-mission reconciliation.",
          coordinationMessageId: handoffMessage.messageId,
        }));
        setTaskHandoffPending(true);
        setTaskNotice("Saved to the Finance & News Commander inbox. The specialist team has not started the task; open Mission Control to review and dispatch it.");
        return;
      }

      const data = await postJson("/api/v1/research/search", { query });
      const rawResults = Array.isArray(data.results) ? data.results.slice(0, 8) : [];
      const retrievedAt = typeof data.retrievedAt === "string" && Number.isFinite(Date.parse(data.retrievedAt))
        ? new Date(data.retrievedAt).toISOString()
        : new Date().toISOString();
      const results = rawResults.flatMap((raw) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
        const item = raw as JsonObject;
        const title = typeof item.title === "string" ? item.title.trim().slice(0, 220) : "";
        const url = safePublicHttpUrl(item.url);
        if (!title || !url) return [];
        return [{
          title, url,
          snippet: typeof item.snippet === "string" ? item.snippet.trim().slice(0, 900) : "",
          engine: typeof item.engine === "string" ? item.engine.slice(0, 100) : "Public web search",
          publishedAt: typeof item.publishedAt === "string" ? item.publishedAt : null,
          retrievedAt,
        }];
      });
      const drafts = results.slice(0, 5).map((item) => ({
        title: item.title,
        content: (item.snippet || "No search excerpt was returned.") +
          "\nPublication time: " + (item.publishedAt ?? "not reported") +
          "\nRetrieved by DarkFinMo: " + retrievedAt,
        source: "Public web search · " + item.engine,
        sourceUrl: item.url,
      }));
      const latest = stateRef.current ?? running;
      const memoryBefore = new Set(latest.memories.map((item) => item.id));
      const withMemories = drafts.length
        ? appendEntityResearchMemories(latest, drafts, retrievedAt)
        : latest;
      const savedMemoryIds = withMemories.memories
        .filter((item) => !memoryBefore.has(item.id))
        .map((item) => item.id)
        .slice(0, 8);
      const resultMemoryIds = results.map((item) =>
        withMemories.memories.find((memory) => memory.sourceUrl === item.url && memory.title === item.title)?.id ?? null,
      );
      const linkedMemoryIds = [...new Set(resultMemoryIds.filter((id): id is string => Boolean(id)))].slice(0, 8);
      const summary = results.length
        ? "Retrieved " + results.length + " public search lead(s); " + savedMemoryIds.length + " unverified source lead(s) saved locally."
        : "Search endpoint responded without usable HTTPS source results. Direct search fallback is available.";
      await persist(transitionEntityTaskRecord(withMemories, activeTaskId, "completed", {
        summary,
        evidenceMemoryIds: linkedMemoryIds,
      }));
      setTaskResponse({ ...data, results, retrievedAt, taskId: activeTaskId });
      setTaskNotice(results.length
        ? "Retrieved " + results.length + " public search lead(s). " + savedMemoryIds.length + " unverified source lead(s) were saved to this browser profile."
        : "Search responded, but no usable HTTPS source results were returned. Use a direct search link below.");
      if (!results.length) setTaskFallbackQuery(query);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Entity Core could not complete this request.";
      if (activeTaskId && stateRef.current) {
        const current = stateRef.current;
        const record = (current.tasks ?? []).find((task) => task.taskId === activeTaskId);
        if (record && (record.status === "created" || record.status === "running" || record.status === "waiting-for-approval")) {
          try {
            await persist(transitionEntityTaskRecord(current, activeTaskId, "failed", { summary: message }));
          } catch {
            setTaskNotice("The task failed and its final status could not be saved.");
          }
        }
      }
      setTaskError(message);
      setTaskFallbackQuery(query);
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
      setTaskBusy(false);
    }
  }, [persist, taskQuery]);

  const analyzeLocalDocument = useCallback(async () => {
    const file = documentFile;
    if (!file || documentBusy || taskBusy) return;
    const officeFile = /\.(?:docx|xlsx)$/i.test(file.name);
    const fileLimit = officeFile ? ENTITY_DOCUMENT_LIMITS.maxOfficeFileBytes : ENTITY_DOCUMENT_LIMITS.maxFileBytes;
    if (file.size <= 0 || file.size > fileLimit) {
      setTaskError(officeFile
        ? "Choose a non-empty .docx or .xlsx file no larger than 5 MiB."
        : "Choose a non-empty text/source or CSV file no larger than 256 KiB.");
      return;
    }
    const current = stateRef.current;
    if (!current) {
      setTaskError("Entity Core memory is still loading. Retry when the workspace is ready.");
      return;
    }
    setDocumentBusy(true);
    setTaskError("");
    setBriefError("");
    setTaskNotice("");
    setTaskResponse(null);
    setTaskFallbackQuery("");
    setTaskHandoffPending(false);
    let activeTaskId: string | null = null;
    let executionLock: { release: () => Promise<void> } | null = null;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "autonomous-console-local-document",
        traceId: globalThis.crypto?.randomUUID?.() ?? "console-document-" + Date.now().toString(36),
      });
      const latestState = await loadEntityState() ?? current;
      stateRef.current = latestState;
      setState(latestState);
      const created = createEntityTaskRecord(latestState, {
        query: "Analyse the selected local document",
        domain: "general",
        capabilityId: "general.local-document-analysis",
      });
      activeTaskId = created.task.taskId;
      await persist(created.state);
      const running = transitionEntityTaskRecord(created.state, activeTaskId, "running");
      await persist(running);

      const bytes = new Uint8Array(await file.arrayBuffer());
      const analysis = await analyzeEntityDocument({ name: file.name, size: file.size, bytes });
      const retrievedAt = new Date().toISOString();
      const latest = stateRef.current ?? running;
      const drafts = analysis.chunks.map((chunk) => ({
        title: chunk.title,
        content: chunk.content,
        source: "User-selected local file · browser-only",
        sourceUrl: null,
      }));
      const withMemories = appendEntityResearchMemories(latest, drafts, retrievedAt);
      const sourceRecords = analysis.chunks.map((chunk) => ({
        title: chunk.title,
        snippet: chunk.content.slice(0, 900),
        memoryId: withMemories.memories.find((memory) =>
          memory.title === chunk.title && memory.source === "User-selected local file · browser-only",
        )?.id ?? null,
      }));
      const evidenceMemoryIds = [...new Set(sourceRecords
        .map((source) => source.memoryId)
        .filter((id): id is string => Boolean(id)))].slice(0, 8);
      const summary = "Read " + analysis.fileName + " (" + analysis.kind.toUpperCase() + ", " +
        analysis.fileSize.toLocaleString("en-IN") + " bytes) locally. Saved " +
        evidenceMemoryIds.length + " bounded excerpt(s) to this browser profile. Original file was not uploaded or stored.";
      await persist(transitionEntityTaskRecord(withMemories, activeTaskId, "completed", {
        summary,
        evidenceMemoryIds,
      }));
      setTaskResponse({
        kind: "local-document",
        taskId: activeTaskId,
        query: "Analyse the selected local document",
        fileName: analysis.fileName,
        fileSize: analysis.fileSize,
        documentKind: analysis.kind,
        preview: analysis.preview,
        warnings: analysis.warnings,
        truncated: analysis.truncated,
        csvProfile: analysis.csvProfile ?? null,
        sources: sourceRecords,
      });
      setTaskNotice("Document read locally in this browser. The original file was not uploaded or stored; only bounded text excerpts were saved in Entity Core memory.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Entity Core could not analyse the selected file.";
      if (activeTaskId && stateRef.current) {
        const latest = stateRef.current;
        const record = (latest.tasks ?? []).find((task) => task.taskId === activeTaskId);
        if (record && (record.status === "created" || record.status === "running")) {
          try {
            await persist(transitionEntityTaskRecord(latest, activeTaskId, "failed", { summary: message }));
          } catch {
            setTaskNotice("File analysis failed and its final task status could not be saved.");
          }
        }
      }
      setTaskError(message);
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
      setDocumentBusy(false);
      setDocumentFile(null);
      if (documentInputRef.current) documentInputRef.current.value = "";
    }
  }, [documentBusy, documentFile, persist, taskBusy]);

  const reviewFirstPartyUX = useCallback(async () => {
    const observation = experienceText.trim();
    if (experienceBusy || documentBusy || taskBusy) return;
    const current = stateRef.current;
    if (!current) {
      setExperienceError("Entity Core memory is still loading. Retry when the workspace is ready.");
      return;
    }
    setExperienceBusy(true);
    setExperienceError("");
    setExperienceReview(null);
    setExperienceTaskId(null);
    setTaskResponse(null);
    setBriefError("");
    let activeTaskId: string | null = null;
    let executionLock: { release: () => Promise<void> } | null = null;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "autonomous-console-ux-review",
        traceId: globalThis.crypto?.randomUUID?.() ?? "console-ux-" + Date.now().toString(36),
      });
      const latestState = await loadEntityState() ?? current;
      stateRef.current = latestState;
      setState(latestState);
      const created = createEntityTaskRecord(latestState, {
        query: "Review first-party product experience observations",
        domain: "general",
        capabilityId: "general.first-party-experience-review",
      });
      activeTaskId = created.task.taskId;
      await persist(created.state);
      const running = transitionEntityTaskRecord(created.state, activeTaskId, "running");
      await persist(running);
      const review = reviewFirstPartyExperience(observation);
      const mentioned = review.dimensions.filter((item) => item.coverage === "mentioned").length;
      const latest = stateRef.current ?? running;
      await persist(transitionEntityTaskRecord(latest, activeTaskId, "completed", {
        summary: "Indexed " + mentioned + " of " + review.dimensions.length +
          " UX dimensions from user-supplied observations. Raw observation text was not saved to Entity Core memory.",
      }));
      setExperienceReview(review);
      setExperienceTaskId(activeTaskId);
      setExperienceText("");
      setTaskNotice("Experience coverage index completed. Only the task summary and trace were stored; the submitted observation text was not saved.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Entity Core could not review these observations.";
      if (activeTaskId && stateRef.current) {
        const latest = stateRef.current;
        const record = (latest.tasks ?? []).find((task) => task.taskId === activeTaskId);
        if (record && (record.status === "created" || record.status === "running")) {
          try {
            await persist(transitionEntityTaskRecord(latest, activeTaskId, "failed", { summary: message }));
          } catch {
            setTaskNotice("Experience review failed and its final task status could not be saved.");
          }
        }
      }
      setExperienceError(message);
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
      setExperienceBusy(false);
    }
  }, [documentBusy, experienceBusy, experienceText, persist, taskBusy]);

  const buildLocalResearchBrief = useCallback(async () => {
    const response = taskResponse;
    const taskId = typeof response?.taskId === "string" ? response.taskId : "";
    if (!response || !taskId || !browserReady) {
      setBriefError("Load the optional browser-local model before generating a research brief.");
      return;
    }
    const prepared: Array<{
      title: string; snippet: string; url: string | null; memoryId: string | null;
      publishedAt: string | null; retrievedAt: string | null;
    }> = [];
    if (response.kind === "local-document" && Array.isArray(response.sources)) {
      for (const raw of response.sources) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const item = raw as JsonObject;
        const title = typeof item.title === "string" ? item.title.trim().slice(0, 180) : "";
        const snippet = typeof item.snippet === "string" ? item.snippet.trim().slice(0, 900) : "";
        const memoryId = typeof item.memoryId === "string" ? item.memoryId : null;
        if (title && snippet) prepared.push({ title, snippet, url: null, memoryId, publishedAt: null, retrievedAt: null });
      }
    } else {
      const rawResults = Array.isArray(response.results) ? response.results : [];
      for (const raw of rawResults) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const item = raw as JsonObject;
        const title = typeof item.title === "string" ? item.title.trim().slice(0, 180) : "";
        const snippet = typeof item.snippet === "string" ? item.snippet.trim().slice(0, 900) : "";
        const url = safePublicHttpUrl(item.url);
        if (title && snippet && url) prepared.push({
          title, snippet, url, memoryId: null,
          publishedAt: typeof item.publishedAt === "string" ? item.publishedAt : null,
          retrievedAt: typeof item.retrievedAt === "string" ? item.retrievedAt : null,
        });
      }
    }
    if (!prepared.length) {
      setBriefError("No usable source excerpts are available for the local brief.");
      return;
    }
    const client = browserClientRef.current;
    const modelState = getBrowserModelKernelStatus();
    if (!client || !modelState.loaded) {
      setBriefError("The shared browser model is not currently loaded. Load it below and retry.");
      return;
    }

    setBriefBusy(true);
    setBriefError("");
    setTaskNotice("");
    let usageSample: BrowserUsage | null = null;
    let inferenceSucceeded = false;
    let executionLock: { release: () => Promise<void> } | null = null;
    const modelId = modelState.modelId ?? browserModelId ?? DEFAULT_BROWSER_MODEL_ID;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId,
        traceId: "autonomous-console-research-brief",
      });
      const freshState = await loadEntityState() ?? stateRef.current;
      if (freshState) {
        stateRef.current = freshState;
        setState(freshState);
      }
      const brief = await summarizePublicResearchWithBrowserModel(
        client,
        typeof response.query === "string" ? response.query : taskQuery,
        prepared.map(({ title, snippet, publishedAt, retrievedAt }) => ({ title, snippet, publishedAt, retrievedAt })),
        (sample) => { usageSample = sample; },
      );
      inferenceSucceeded = true;
      const latest = stateRef.current;
      if (!latest) throw new Error("Entity Core memory is unavailable; the brief was not saved.");
      const task = (latest.tasks ?? []).find((item) => item.taskId === taskId);
      if (!task || task.status !== "completed") throw new Error("The completed research task could not be found in the local ledger.");
      const sourceMemoryIds = prepared.map((source) =>
        source.memoryId ?? latest.memories.find((memory) =>
          memory.sourceUrl === source.url && memory.title === source.title,
        )?.id ?? null,
      );
      const keyPoints = brief.keyPoints.map((item) => ({
        text: item.text,
        sourceMemoryIds: item.sourceIndexes.map((index) => sourceMemoryIds[index]).filter((id): id is string => Boolean(id)),
      }));
      const withBrief = saveEntityTaskBrief(latest, taskId, {
        summary: brief.summary,
        keyPoints,
        uncertainties: brief.uncertainties,
        modelId,
      });
      const next = {
        ...withBrief,
        modelUsage: mergeBriefUsage(withBrief.modelUsage ?? latest.modelUsage, usageSample, true, modelId),
      };
      await persist(next);
      setTaskNotice(response.kind === "local-document"
        ? "A local model-assisted document brief was saved. Key points are linked to selected-file excerpts stored in this browser."
        : "A local model-assisted brief was saved to this task. Every key point is linked to source memories; the source leads remain unverified.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "The local model could not create a brief.";
      if (error instanceof EntityTaskExecutionLockError) {
        setBriefError(message);
        return;
      }
      const latest = stateRef.current;
      if (latest) {
        try {
          await persist({
            ...latest,
            modelUsage: mergeBriefUsage(latest.modelUsage, usageSample, inferenceSucceeded, modelId),
          });
        } catch {
          // The visible error remains actionable even if browser storage fails.
        }
      }
      setBriefError(message);
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
      setBriefBusy(false);
    }
  }, [browserReady, browserModelId, persist, taskQuery, taskResponse]);

  useEffect(() => {
    let active = true;
    let activeController: AbortController | null = null;
    const inspectConnectors = async () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      try {
        await runWithTimeout(async () => {
          if (!authConfigured || !neonClient) {
            if (active && activeController === controller) {
              setConnectorAvailability({ githubReadOnlyAvailable: false, renderReadOnlyAvailable: false });
            }
            return;
          }
          const session = await neonClient.auth.getSession();
          if (controller.signal.aborted) return;
          const accessToken = !session.error ? session.data?.session?.token : null;
          if (!accessToken) {
            if (active && activeController === controller) {
              setConnectorAvailability({ githubReadOnlyAvailable: false, renderReadOnlyAvailable: false });
            }
            return;
          }
          const statusResponse = await fetch("/api/v1/connectors/status", {
            method: "GET",
            headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
          });
          if (!statusResponse.ok) throw new Error("Connector status unavailable.");
          const status = await statusResponse.json() as {
            authentication?: string;
            connectors?: {
              github?: { state?: string; access?: string };
              render?: { state?: string; access?: string };
            };
          };
          if (status.authentication !== "verified") throw new Error("Account session is not verified.");
          const githubReady = status.connectors?.github?.state === "connected_read_only"
            && status.connectors.github.access === "read_only";
          const renderReady = status.connectors?.render?.state === "connected_read_only"
            && status.connectors.render.access === "read_only";
          const [githubSelected, renderSelected] = await Promise.all([
            githubReady ? fetch("/api/v1/connectors/github/repositories", {
              method: "GET",
              headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
              cache: "no-store",
              signal: controller.signal,
            }).then(async (response) => response.ok ? (await response.json() as { selected?: unknown[] }).selected?.length ?? 0 : 0) : Promise.resolve(0),
            renderReady ? fetch("/api/v1/connectors/render/services", {
              method: "GET",
              headers: { authorization: "Bearer " + accessToken, accept: "application/json" },
              cache: "no-store",
              signal: controller.signal,
            }).then(async (response) => response.ok ? (await response.json() as { selected?: unknown[] }).selected?.length ?? 0 : 0) : Promise.resolve(0),
          ]);
          if (active && activeController === controller && !controller.signal.aborted) {
            setConnectorAvailability({
              githubReadOnlyAvailable: githubReady && githubSelected > 0,
              renderReadOnlyAvailable: renderReady && renderSelected > 0,
            });
          }
        }, {
          timeoutMs: 20_000,
          errorMessage: "Connector status checks timed out after 20 seconds.",
          onTimeout: () => controller.abort(),
        });
      } catch {
        if (active && activeController === controller) {
          setConnectorAvailability({ githubReadOnlyAvailable: false, renderReadOnlyAvailable: false });
        }
      } finally {
        if (activeController === controller) activeController = null;
      }
    };
    const onScopeChanged = () => { void inspectConnectors(); };
    const onVisibility = () => { if (document.visibilityState === "visible") void inspectConnectors(); };
    void inspectConnectors();
    window.addEventListener("darkfinmo:connector-scope-changed", onScopeChanged);
    window.addEventListener("darkfinmo:account-signed-in", onScopeChanged);
    window.addEventListener("darkfinmo:account-signed-out", onScopeChanged);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      activeController?.abort();
      activeController = null;
      window.removeEventListener("darkfinmo:connector-scope-changed", onScopeChanged);
      window.removeEventListener("darkfinmo:account-signed-in", onScopeChanged);
      window.removeEventListener("darkfinmo:account-signed-out", onScopeChanged);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const client = getBrowserInferenceClient((progress, text) => {
      setBrowserProgress(progress);
      setBrowserMessage(text);
    });
    browserClientRef.current = client;
    const unsubscribe = subscribeBrowserModelKernelStatus((status) => {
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
    const apply = (next: EntityState) => {
      if (!active || next.schemaVersion !== 1) return;
      stateRef.current = next;
      setState(next);
    };
    const onSharedStateChanged = (event: Event) => {
      const next = (event as CustomEvent<EntityState>).detail;
      if (next) apply(next);
    };
    window.addEventListener(ENTITY_STATE_CHANGED_EVENT, onSharedStateChanged);
    void loadEntityState().then((saved) => {
      if (!active) return;
      const next = saved ?? createInitialEntityState();
      apply(next);
      setStorageMessage(inspectEntityPersistence().message);
    }).catch((caught) => {
      if (active) setStorageMessage(caught instanceof Error ? caught.message : "Shared Entity Core state could not be loaded.");
    });
    return () => {
      active = false;
      window.removeEventListener(ENTITY_STATE_CHANGED_EVENT, onSharedStateChanged);
    };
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
      const sharedStatus = getBrowserModelKernelStatus();
      const modelId = sharedStatus.loaded && sharedStatus.modelId
        ? sharedStatus.modelId
        : browserStatus.recommendedModelId || DEFAULT_BROWSER_MODEL_ID;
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

  const runCycle = useCallback(async (): Promise<boolean> => {
    const initial = stateRef.current;
    if (!initial || initial.status !== "running" || runningRef.current) return true;
    runningRef.current = true;
    setCycleBusy(true);
    setStatusMessage("Observing DarkFinMo and deciding what to investigate next…");
    const cycleUsage: EntityCycleModelUsage = {
      goalCalls: 0, hypothesisCalls: 0, successfulCalls: 0, failedCalls: 0,
      promptTokens: 0, generatedTokens: 0, inferenceTimeMs: 0, usageReports: 0,
      lastCallAt: null,
    };
    const onUsage = (sample: BrowserUsage) => {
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
        if (!localClient) return [];
        const result = await proposeGoalsWithBrowserModel(localClient, context, onUsage);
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
        if (!localClient) return [];
        const result = await proposeHypothesesWithBrowserModel(localClient, context, onUsage);
        cycleUsage.successfulCalls += 1;
        return result;
      } catch (error) {
        cycleUsage.failedCalls += 1;
        throw error;
      }
    };
    let executionLock: { release: () => Promise<void> } | null = null;
    let current = initial;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "autonomous-console-cycle",
        traceId: globalThis.crypto?.randomUUID?.() ?? "console-cycle-" + Date.now().toString(36),
      });
      current = await loadEntityState() ?? initial;
      stateRef.current = current;
      setState(current);
      if (current.status !== "running") return true;
      const result = await runAutonomousEntityCycle(current, {
        observe: observePlatform,
        proposeGoals: browserReady ? proposeGoals : undefined,
        proposeHypotheses: browserReady ? proposeHypotheses : undefined,
        execute: (goal) => executeGoal(goal, current),
      });
      const latestIntent = stateRef.current?.status;
      const modelUsage = mergeModelUsage(
        current.modelUsage, cycleUsage,
        result.state.reasoningMode === "deterministic-fallback",
        browserReady ? browserModelId ?? DEFAULT_BROWSER_MODEL_ID : "deterministic-fallback",
      );
      const finalState = {
        ...result.state,
        modelUsage,
        status: latestIntent === "paused" ? "paused" as const : result.state.status,
        selectedModel: browserReady ? browserModelId ?? DEFAULT_BROWSER_MODEL_ID : null,
      };
      await persist(finalState);
      setStatusMessage(finalState.status === "paused"
        ? "Autonomy paused after the current read-only action completed."
        : result.outcome === "executed"
        ? "Completed: " + (result.goal?.title ?? "an autonomous objective")
        : result.outcome === "idle" ? "No useful new task is available; the entity is waiting." : "Entity is paused.");
      if (result.modelProposalError) setBrowserMessage("Browser model reasoning failed; deterministic fallback remains available: " + result.modelProposalError);
      return true;
    } catch (error) {
      if (error instanceof EntityTaskExecutionLockError) {
        setStatusMessage(error.message);
        // The start button or another foreground task may still be releasing
        // the profile lock. Signal the scheduler to retry shortly, without
        // recording an autonomous-cycle failure or waiting five minutes.
        return error.code === "already_running" ? false : true;
      }
      const failed: EntityState = {
        ...current,
        modelUsage: mergeModelUsage(current.modelUsage, cycleUsage, true, browserReady ? browserModelId ?? DEFAULT_BROWSER_MODEL_ID : "deterministic-fallback"),
        cycleCount: current.cycleCount + 1,
        lastCycleAt: new Date().toISOString(),
        lastDecision: "error",
        lastError: error instanceof Error ? error.message.slice(0, 220) : "Autonomous cycle failed.",
      };
      await persist(failed);
      setStatusMessage(failed.lastError ?? "Autonomous cycle failed.");
      return true;
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
      setCycleBusy(false);
      runningRef.current = false;
    }
  }, [persist, browserReady]);

  useEffect(() => {
    if (!state || state.status !== "running") return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      if (cancelled) return;
      const shouldRetrySoon = document.visibilityState === "visible" ? !(await runCycle()) : false;
      if (!cancelled) timer = window.setTimeout(() => { void tick(); }, shouldRetrySoon ? 1_000 : CYCLE_INTERVAL);
    };
    void tick();
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [state?.status, runCycle]);

  const start = useCallback(async () => {
    let executionLock: { release: () => Promise<void> } | null = null;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "autonomous-console-start",
        traceId: globalThis.crypto?.randomUUID?.() ?? "console-start-" + Date.now().toString(36),
      });
      const current = await loadEntityState() ?? createInitialEntityState();
      stateRef.current = current;
      setState(current);
      await persist(setEntityStatus(current, "running"));
      setStatusMessage("Independent operation started. The entity now selects its own permitted research objectives.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Autonomy could not be started.");
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
    }
  }, [persist]);
  const pause = useCallback(async () => {
    let executionLock: { release: () => Promise<void> } | null = null;
    try {
      executionLock = await acquireEntityTaskExecutionLock({
        taskId: "autonomous-console-pause",
        traceId: globalThis.crypto?.randomUUID?.() ?? "console-pause-" + Date.now().toString(36),
      });
      const latest = await loadEntityState();
      if (!latest) return;
      stateRef.current = latest;
      setState(latest);
      await persist(setEntityStatus(latest, "paused"));
      setStatusMessage("Autonomy paused. Existing memory is retained.");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Autonomy could not be paused.");
    } finally {
      if (executionLock) {
        try { await executionLock.release(); } catch { /* The browser releases Web Locks when a document closes. */ }
      }
    }
  }, [persist]);
  if (!state) return <section className="card entity-console"><p className="entity-muted" role="status">Loading the autonomous entity core…</p></section>;
  const complete = state.goals.filter((goal) => goal.status === "completed").length;
  const blocked = state.goals.filter((goal) => goal.status === "blocked").length;
  const recentGoals = [...state.goals].slice(-5).reverse();
  const memories = [...state.memories].slice(-5).reverse();
  const hypotheses = [...(state.hypotheses ?? [])].slice(-5).reverse();
  const recentLearning = [...(state.learningRecords ?? [])].slice(-5).reverse();
  const actionProfiles = summarizeEntityLearning(state.learningRecords ?? []);
  const persistence = inspectEntityPersistence();
  const capabilityRows = getEntityCoreCapabilities({
    indexedDbSupported: persistence.supported,
    localModelLoaded: browserReady,
    browserWorkerSupported: typeof Worker !== "undefined",
    fileApiSupported: typeof File !== "undefined",
    ...connectorAvailability,
  });
  const skillRows = getEntityCoreSkills(capabilityRows, ENTITY_CORE_APPLICATION_EXECUTOR_IDS);
  const recentTasks = [...(state.tasks ?? [])].slice(-6).reverse();
  const currentTaskId = typeof taskResponse?.taskId === "string" ? taskResponse.taskId : "";
  const currentTaskBrief = currentTaskId
    ? (state.tasks ?? []).find((task) => task.taskId === currentTaskId)?.modelBrief ?? null
    : null;
  const modelUsage = { ...createInitialEntityModelUsage(), ...(state.modelUsage ?? {}) };
  const totalModelCalls = modelUsage.goalCalls + modelUsage.hypothesisCalls;

  return <section className="card entity-console" aria-labelledby="entity-console-title">
    <div className="entity-console-head">
      <div><div className="eyebrow">Universal intelligence · local-first</div><h2 id="entity-console-title">Universal Entity Core</h2>
        <p className="entity-muted">Start with a question or research task. Entity Core uses general public research directly and routes Finance & News work to its specialist team.</p></div>
      <span className={"entity-state-pill " + (state.status === "running" ? "is-running" : "is-paused")}>{state.status === "running" ? "Autonomy active" : "Paused"}</span>
    </div>
    <div className="entity-disclosure">The entity can choose its own permitted research objectives and act through read-only tools. It cannot run shell commands, edit source code, access private account records, trade, alter permissions or deploy itself. It runs only while this DarkFinMo page is open and visible; it is not an always-on server process.</div>
    <div className="entity-metrics">
      <div><span>Autonomous cycles</span><strong>{state.cycleCount}</strong></div>
      <div><span>Completed goals</span><strong>{complete}</strong></div>
      <div><span>Research memories</span><strong>{state.memories.filter((item) => item.kind === "research").length}</strong></div>
      <div><span>Blocked goals</span><strong>{blocked}</strong></div>
    </div>
    <section className="entity-task-panel" aria-labelledby="entity-task-title">
      <div className="entity-task-heading">
        <div><h3 id="entity-task-title">Ask Entity Core</h3>
          <p className="entity-muted">Research-first intake · free public search · no paid search API key</p></div>
        <span className="entity-memory-kind">User initiated</span>
      </div>
      <form className="entity-task-form" onSubmit={(event) => void submitEntityTask(event)}>
        <label htmlFor="entityTaskQuery">What should Entity Core research or help you understand?</label>
        <textarea id="entityTaskQuery" value={taskQuery} onChange={(event) => setTaskQuery(event.target.value)}
          rows={3} maxLength={220} minLength={2} required
          placeholder="Ask a general question, explain a concept, compare approaches, or request a research brief…" />
        <div className="entity-task-submit">
          <span className="entity-muted">Finance and news requests go to the specialist Commander inbox.</span>
          <button type="submit" className="btn primary" disabled={taskBusy || documentBusy || experienceBusy || taskQuery.trim().length < 2}>
            {taskBusy ? "Working…" : "Research task ↗"}
          </button>
        </div>
      </form>
      <div className="entity-file-panel">
        <div><h4>Analyse a local document</h4>
          <p className="entity-muted">Choose one text/source file, CSV/TSV, modern DOCX or XLSX file. It is read in this browser; the original file is never uploaded or stored.</p></div>
        <label htmlFor="entityLocalDocument">Local file (text/source, .csv/.tsv, .docx, .xlsx)</label>
        <input id="entityLocalDocument" ref={documentInputRef} type="file" accept=".txt,.md,.mdx,.rst,.csv,.tsv,.docx,.xlsx,.js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.json,.jsonl,.yaml,.yml,.toml,.sql,.sh,.css,.html,.xml,.log,.ini,.conf,.cfg,.properties,.diff,.patch,text/plain,text/markdown,text/csv,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => {
            setDocumentFile(event.currentTarget.files?.[0] ?? null);
            setTaskResponse(null);
            setBriefError("");
            setTaskError("");
            setTaskNotice("");
          }} />
        {documentFile ? <p className="entity-muted">Selected: {documentFile.name} · {formatStorageSize(documentFile.size)}</p> : null}
        <div className="entity-file-actions">
          <button type="button" className="btn" onClick={() => void analyzeLocalDocument()}
            disabled={!documentFile || documentBusy || taskBusy || experienceBusy || documentFile.size > (/\.(?:docx|xlsx)$/i.test(documentFile.name) ? ENTITY_DOCUMENT_LIMITS.maxOfficeFileBytes : ENTITY_DOCUMENT_LIMITS.maxFileBytes)}>
            {documentBusy ? "Reading locally…" : "Analyse selected file ↗"}
          </button>
          <span className="entity-muted">Text/source/CSV: 256 KiB · DOCX/XLSX: 5 MiB · no PDF, legacy Office or archives</span>
        </div>
      </div>
      <div className="entity-experience-panel">
        <div><h4>Review a product experience</h4>
          <p className="entity-muted">Reuse the former UX Intelligence review discipline inside Entity Core. Enter first-party observations about a product flow; no live site, screenshots, telemetry or account data are accessed.</p></div>
        <label htmlFor="entityExperienceObservation">User-supplied observations</label>
        <textarea id="entityExperienceObservation" value={experienceText}
          onChange={(event) => {
            setExperienceText(event.target.value);
            setExperienceReview(null);
            setExperienceError("");
            setExperienceTaskId(null);
          }}
          rows={4} maxLength={5000}
          placeholder="Describe what you observed in a product flow: labels, primary actions, mobile layout, keyboard focus, error states, privacy notices or risk disclosures…" />
        <div className="entity-file-actions">
          <button type="button" className="btn" onClick={() => void reviewFirstPartyUX()}
            disabled={experienceBusy || taskBusy || documentBusy || experienceText.trim().length < 20 || experienceText.length > 5000}>
            {experienceBusy ? "Reviewing observations…" : "Review experience ↗"}
          </button>
          <span className="entity-muted">20–5,000 characters · remove names, contact details and credentials</span>
        </div>
        {experienceError ? <p className="entity-error" role="alert">{experienceError}</p> : null}
        {experienceReview ? <div className="entity-experience-result">
          <div className="entity-brief-heading">
            <h4>UX coverage index</h4>
            <span className="entity-memory-kind">{experienceReview.dimensions.filter((item) => item.coverage === "mentioned").length}/{experienceReview.dimensions.length} topics mentioned</span>
          </div>
          <div className="entity-experience-dimensions">
            {experienceReview.dimensions.map((dimension) => (
              <article key={dimension.id}>
                <div><strong>{dimension.label}</strong>
                  <span className={"entity-capability-status " + (dimension.coverage === "mentioned" ? "capability-available" : "capability-not-enabled")}>
                    {dimension.coverage === "mentioned" ? "Mentioned" : "Not mentioned"}
                  </span>
                </div>
                {dimension.evidenceQuote ? <blockquote>{dimension.evidenceQuote}</blockquote> : null}
                <p>{dimension.reviewPrompt}</p>
              </article>
            ))}
          </div>
          <ul>{experienceReview.caveats.map((caveat, index) => <li key={index}>{caveat}</li>)}</ul>
          <small>Task {experienceTaskId?.slice(0, 18)} · Generated {formatDate(experienceReview.generatedAt)} · raw input not stored</small>
        </div> : null}
      </div>
      <div className="entity-capability-grid" aria-label="Entity Core capability registry">
        {capabilityRows.map((capability) => (
          <div className="entity-capability" key={capability.id}>
            <div><strong>{capability.name}</strong><span className={"entity-capability-status capability-" + capability.status}>{capability.statusLabel}</span></div>
            <p>{capability.description}</p>
            <small>{capability.permission} · {capability.executionMode.replace(/-/g, " ")}</small>
          </div>
        ))}
      </div>
      <section className="entity-skill-panel" aria-labelledby="entity-skills-title">
        <div className="entity-skill-heading">
          <h4 id="entity-skills-title">Registered Entity Core skills</h4>
          <span className="entity-memory-kind">{skillRows.filter((skill) => skill.registered).length} handlers registered</span>
        </div>
        <div className="entity-skill-grid">
          {skillRows.map((skill) => (
            <article className="entity-skill" key={skill.skillId}>
              <div className="entity-skill-top">
                <strong>{skill.name}</strong>
                <span className={"entity-capability-status capability-" + skill.status}>{skill.statusLabel}</span>
              </div>
              <p>{skill.description}</p>
              <small>{skill.permission} · {skill.executionMode.replace(/-/g, " ")}</small>
              <small>Handler: {skill.handlerId.replace(/([A-Z])/g, " $1").toLowerCase()} · Approval: {skill.approvalGate.replace(/-/g, " ")}</small>
              <small>Boundary: {skill.dataBoundary}</small>
            </article>
          ))}
        </div>
      </section>
      <p className="entity-muted">Search excerpts are unverified source leads, not an AI-generated conclusion. Open the original publisher page before relying on a claim. This request does not start background autonomy.</p>
      {taskNotice ? <p className="entity-status" role="status" aria-live="polite">{taskNotice}</p> : null}
      {taskError ? <p className="entity-error" role="alert">{taskError}</p> : null}
      {taskHandoffPending ? <button type="button" className="btn" onClick={() => document.dispatchEvent(new CustomEvent("darkfinmo:navigate", { detail: "mission-control" }))}>Open Mission Control ↗</button> : null}
      {taskFallbackQuery ? <div className="entity-search-fallback" aria-label="Direct search engine links">
        <span className="entity-muted">Search directly instead:</span>
        <a href={directSearchUrl("Google", taskFallbackQuery)} target="_blank" rel="noreferrer">Google</a>
        <a href={directSearchUrl("Bing", taskFallbackQuery)} target="_blank" rel="noreferrer">Bing</a>
        <a href={directSearchUrl("DuckDuckGo", taskFallbackQuery)} target="_blank" rel="noreferrer">DuckDuckGo</a>
      </div> : null}
      {taskResponse ? <div className="entity-task-results">
        <div className="entity-task-result-meta">
          <span>{taskResponse.kind === "local-document" ? "Browser-local document analysis" : brief(taskResponse.provider) + " · " + brief(taskResponse.searchNode)}</span>
          <span>{taskResponse.kind === "local-document"
            ? "Original file not uploaded"
            : "Retrieved " + formatDate(typeof taskResponse.retrievedAt === "string" ? taskResponse.retrievedAt : null)}</span>
        </div>
        {taskResponse.kind === "local-document" ? <div className="entity-document-result">
          <div className="entity-brief-heading">
            <h4>{brief(taskResponse.fileName)}</h4>
            <span className="entity-memory-kind">{brief(taskResponse.documentKind).toUpperCase()} · {typeof taskResponse.fileSize === "number" ? taskResponse.fileSize.toLocaleString("en-IN") : "not reported"} bytes</span>
          </div>
          <pre>{brief(taskResponse.preview)}</pre>
          {taskResponse.truncated === true ? <p className="entity-muted">Only the bounded document context shown here was included; the rest was not read into model context.</p> : null}
          {Array.isArray(taskResponse.warnings) && taskResponse.warnings.length
            ? <ul>{taskResponse.warnings.map((warning, index) => <li key={index}>{brief(warning)}</li>)}</ul> : null}
          <div className="entity-brief-action">
            {browserReady
              ? <button type="button" className="btn" onClick={() => void buildLocalResearchBrief()} disabled={briefBusy}>
                  {briefBusy ? "Preparing local brief…" : currentTaskBrief ? "Regenerate local brief" : "Generate local brief"}
                </button>
              : <span className="entity-muted">Load the optional browser-local model below to create a source-linked document brief.</span>}
            {briefError ? <p className="entity-error" role="alert">{briefError}</p> : null}
          </div>
          <p className="entity-muted">The original file is not retained. Only up to eight bounded excerpts were saved as unverified local evidence.</p>
        </div> : <>
          {typeof taskResponse.warning === "string" ? <p className="entity-muted">{taskResponse.warning}</p> : null}
          {taskResponse.newsOnlyFallback === true ? <p className="entity-error">News-only fallback: these are not general web pages. Verify each article's publication date and publisher.</p> : null}
          {Array.isArray(taskResponse.results) && taskResponse.results.length ? <ul>
            {taskResponse.results.map((raw, index) => {
              if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
              const item = raw as JsonObject;
              const href = safePublicHttpUrl(item.url);
              const title = typeof item.title === "string" ? item.title : "Untitled source";
              if (!href) return null;
              return <li key={href + "-" + index}>
                <a href={href} target="_blank" rel="noreferrer">{title}</a>
                {typeof item.snippet === "string" && item.snippet ? <p>{item.snippet}</p> : null}
                <small>{typeof item.engine === "string" ? item.engine : "Public web search"} · Published {typeof item.publishedAt === "string" ? item.publishedAt : "date not reported"}</small>
              </li>;
            })}
          </ul> : <p className="entity-muted">No usable source results were returned.</p>}
          {Array.isArray(taskResponse.results) && taskResponse.results.length ? <div className="entity-brief-action">
            {browserReady
              ? <button type="button" className="btn" onClick={() => void buildLocalResearchBrief()} disabled={briefBusy}>
                  {briefBusy ? "Preparing local brief…" : currentTaskBrief ? "Regenerate local brief" : "Generate local brief"}
                </button>
              : <span className="entity-muted">Load the optional browser-local model below to create a source-constrained brief.</span>}
            {briefError ? <p className="entity-error" role="alert">{briefError}</p> : null}
          </div> : null}
        </>}
        {currentTaskBrief ? <div className="entity-local-brief">
          <div className="entity-brief-heading"><h4>Local model-assisted brief</h4><span className="entity-memory-kind">Unverified synthesis</span></div>
          <p>{currentTaskBrief.summary}</p>
          {currentTaskBrief.keyPoints.length ? <ul>{currentTaskBrief.keyPoints.map((point, index) => <li key={index}>
            <p>{point.text}</p>
            <small className="entity-brief-sources">Sources: {point.sourceMemoryIds.map((id) => {
              const source = state.memories.find((memory) => memory.id === id);
              if (!source) return null;
              return <span key={id}>{source.sourceUrl
                ? <a href={source.sourceUrl} target="_blank" rel="noreferrer">{source.title}</a>
                : source.title}</span>;
            })}</small>
          </li>)}</ul> : null}
          {currentTaskBrief.uncertainties.length ? <div><strong>Uncertainties</strong><ul>{currentTaskBrief.uncertainties.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
          <small>Model {currentTaskBrief.modelId} · Generated {formatDate(currentTaskBrief.generatedAt)}. This is a local model synthesis of unverified source excerpts, not independent fact-checking.</small>
        </div> : null}
      </div> : null}
    </section>
    <section className="entity-task-ledger" aria-labelledby="entity-task-ledger-title">
      <div className="entity-hypothesis-head">
        <h3 id="entity-task-ledger-title">Recent task activity</h3>
        <span className="entity-memory-kind">{(state.tasks ?? []).length} saved tasks · newest first</span>
      </div>
      {recentTasks.length ? <ul>
        {recentTasks.map((task) => {
          const traceEvents = (state.taskTrace ?? []).filter((event) => event.taskId === task.taskId).slice(-4).reverse();
          return <li key={task.taskId}>
          <div className="entity-task-ledger-top">
            <strong>{task.query}</strong>
            <span className={"entity-task-status task-" + task.status}>{task.status.replace(/-/g, " ")}</span>
          </div>
          <p>{task.summary ?? "Task created; no outcome recorded yet."}</p>
          {task.modelBrief ? <div className="entity-saved-brief"><strong>Local brief saved</strong><p>{task.modelBrief.summary}</p></div> : null}
          <small>{task.domain === "finance-news" ? "Finance & News specialist" : task.capabilityId === "general.local-document-analysis" ? "Local document analysis" : task.capabilityId === "general.first-party-experience-review" ? "First-party UX review" : "General research"} · Task {task.taskId.slice(0, 18)} · Trace {task.traceId.slice(0, 18)}</small>
          {task.evidenceMemoryIds.length ? <small>{task.evidenceMemoryIds.length} linked unverified memory item(s)</small> : null}
          {traceEvents.length ? <div className="entity-task-trace">
            <strong>Trace events</strong>
            {traceEvents.map((event) => <div key={event.eventId}>
              <span>{event.eventType.replace(/_/g, " ")} · {event.status.replace(/-/g, " ")}</span>
              <small>{event.summary} · {formatDate(event.occurredAt)}</small>
            </div>)}
          </div> : null}
        </li>;
        })}
      </ul> : <p className="entity-muted">No user tasks recorded yet.</p>}
      <p className="entity-muted">History is private to this browser profile. It is not a hosted background queue and does not sync to other devices.</p>
    </section>
    <div className="entity-browser-model-panel">
      <div className="entity-model-head">
        <div><h3>Browser AI runtime · browser only</h3><p className="entity-muted">Runs the same local WebLLM model used by Mission Control and all five Agent OS roles. The recommended option is Llama 3.2 1B; SmolLM2 360M remains available for devices with tighter memory limits. It downloads only after you choose to load it.</p></div>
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
      <p className="entity-muted">Recommended model: {browserStatus?.recommendedModelId ?? DEFAULT_BROWSER_MODEL_ID}. The model can generate bounded plans and structured research notes, but commissioning does not establish factual accuracy or financial forecasting skill. VRAM estimates and speed vary by device. The model cache and Entity Core memory stay in this browser profile; closing the page stops inference.</p>
    </div>
    <div className="entity-ai-activity">
      <div className="entity-hypothesis-head">
        <h3>Local AI processing activity</h3>
        <span className="entity-memory-kind">{totalModelCalls ? modelUsage.lastModelName ?? "Browser model" : "No inference recorded"}</span>
      </div>
      <div className="entity-ai-activity-grid">
        <div><span>Local model calls</span><strong>{formatCount(totalModelCalls + modelUsage.briefCalls)}</strong><small>{formatCount(modelUsage.successfulCalls)} successful · {formatCount(modelUsage.failedCalls)} failed</small></div>
        <div><span>Research briefs</span><strong>{formatCount(modelUsage.briefCalls)}</strong><small>User-triggered local synthesis</small></div>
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
      <span className="entity-muted">One cycle approximately every five minutes while the page is visible.</span>
    </div>
    {cycleBusy ? <p className="entity-status" role="status">Autonomous cycle in progress…</p> : null}
    {statusMessage ? <p className="entity-status" role="status" aria-live="polite">{statusMessage}</p> : null}
    {state.lastError ? <p className="entity-error" role="alert">{state.lastError}</p> : null}
    <div id="entity-memory-status" className="entity-memory-status"><strong>Persistent memory</strong><span>{storageMessage}</span><span>{persistence.message}</span>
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
    <CoordinationPanel system="entity-core"
      entityTasks={state.tasks ?? []}
      onTerminalReceiptReconciled={persistMissionReceipt}
      onNodeMissionHandoffAccepted={persistNodeMissionHandoffAccepted}
    />
  </section>;
}
