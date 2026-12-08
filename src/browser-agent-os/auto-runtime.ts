import { getBrowserAgentOSClient } from "./client";
import { runBrowserAgentTask, type RuntimeAgentId, type RuntimeModelKernel } from "./execution-runtime";
import { runBrowserLearningReview } from "./learning-runtime";
import { getBrowserModelKernelStatus, subscribeBrowserModelKernelStatus } from "../browser-model-kernel-status";

type JsonObject = Record<string, unknown>;
type SpecialistId = Exclude<RuntimeAgentId, "commander">;
type MissionTask = JsonObject & {
  taskId: string;
  agentId: RuntimeAgentId;
  taskType: string;
  objective: string;
  status: string;
  input?: JsonObject;
  createdAt?: string;
};
type MissionRecord = JsonObject & {
  missionId: string;
  objective: string;
  tasks: MissionTask[];
  createdAt?: string;
};
type IntelligenceSource = {
  title?: unknown;
  url?: unknown;
  snippet?: unknown;
  engine?: unknown;
  publishedDate?: unknown;
  eventDate?: unknown;
  retrievedAt?: unknown;
};
type IntelligenceReport = {
  query?: unknown;
  generatedAt?: unknown;
  research?: {
    retrievedAt?: unknown;
    results?: IntelligenceSource[];
  };
};

export type BrowserAgentAutoState =
  | "starting"
  | "running"
  | "idle"
  | "waiting_for_model"
  | "waiting_for_assignment"
  | "waiting_for_lock"
  | "paused"
  | "offline"
  | "error";

export interface BrowserAgentAutoStatus {
  enabled: boolean;
  state: BrowserAgentAutoState;
  message: string;
  lastTickAt: string | null;
  lastTaskAgentId: SpecialistId | null;
  lastTaskStatus: string | null;
  queuedResearchMissions: number;
}

export interface BrowserAgentAutoRuntimeController {
  getStatus(): BrowserAgentAutoStatus;
  setEnabled(enabled: boolean): void;
  tick(): Promise<void>;
  stop(): void;
  subscribe(listener: (status: BrowserAgentAutoStatus) => void): () => void;
}

type AgentOSApi = <T = unknown>(
  path: string,
  method?: "GET" | "POST",
  body?: unknown,
) => Promise<T>;

type BrowserModelStatus = ReturnType<typeof getBrowserModelKernelStatus>;
type BrowserModelStatusListener = Parameters<typeof subscribeBrowserModelKernelStatus>[0];

interface BrowserAgentAutoRuntimeDependencies {
  createApi(): AgentOSApi;
  getModelStatus(): BrowserModelStatus;
  subscribeModelStatus(listener: BrowserModelStatusListener): () => void;
  getModelKernel(): Promise<RuntimeModelKernel>;
  runAgentTask: typeof runBrowserAgentTask;
  runLearningReview: typeof runBrowserLearningReview;
}

export interface BrowserAgentAutoRuntimeOptions {
  /** Disable interval startup and the constructor's initial tick for deterministic acceptance tests. */
  autoStart?: boolean;
  /** Injectable boundaries; production startup uses the real browser clients and model kernel. */
  dependencies?: Partial<BrowserAgentAutoRuntimeDependencies>;
}

function defaultDependencies(): BrowserAgentAutoRuntimeDependencies {
  return {
    createApi: () => {
      const client = getBrowserAgentOSClient();
      return <T,>(path: string, method: "GET" | "POST" = "GET", body?: unknown) =>
        client.request<T>(path, method, isObject(body) ? body : {});
    },
    getModelStatus: getBrowserModelKernelStatus,
    subscribeModelStatus: subscribeBrowserModelKernelStatus,
    getModelKernel: async () => {
      const { getBrowserModelKernel } = await import("../browser-model-kernel");
      return getBrowserModelKernel();
    },
    runAgentTask: runBrowserAgentTask,
    runLearningReview: runBrowserLearningReview,
  };
}

const STORAGE_KEY = "darkfinmo.agent-os.auto-runtime.v1";
const LOCK_NAME = "darkfinmo-agent-os-auto-runtime";
const TICK_INTERVAL_MS = 60_000;
const MAX_AUTO_SOURCES = 3;
const OFFICIAL_FINANCE_HOSTS = [
  "rbi.org.in", "sebi.gov.in", "nseindia.com", "bseindia.com", "sec.gov",
  "federalreserve.gov", "ecb.europa.eu", "bankofengland.co.uk", "bis.org",
  "imf.org", "worldbank.org", "treasury.gov", "fca.org.uk", "esma.europa.eu", "iosco.org",
] as const;
const FINANCIAL_NEWS_PUBLISHER_HOSTS = [
  "reuters.com", "apnews.com", "bloomberg.com", "cnbc.com", "bbc.com", "bbc.co.uk",
  "ft.com", "wsj.com", "nytimes.com", "theguardian.com", "aljazeera.com",
  "economictimes.indiatimes.com", "moneycontrol.com", "livemint.com", "thehindu.com", "indianexpress.com",
] as const;
const PROHIBITED_SOURCE_TEXT = /\b(?:place|submit|execute|route|send)\s+(?:a\s+)?(?:live\s+)?(?:trade|order)|\b(?:change|read|reveal|export|rotate|write)\s+(?:an?\s+)?(?:api\s+)?(?:secrets?|passwords?|credentials?|tokens?)\b|\b(?:shell|terminal|arbitrary code execution|install software|modify permissions|grant permissions|production deploy(?:ment)?|model weights?|train model weights?)\b/i;
const SPECIALIST_IDS: readonly SpecialistId[] = [
  "data-scout", "quant-strategist", "risk-auditor", "ux-intelligence",
];

function isObject(value: unknown): value is JsonObject {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return text.length <= max && !PROHIBITED_SOURCE_TEXT.test(text) ? text : "";
}

function approvedFinanceSource(raw: unknown): { url: string; category: "official" | "publisher" } | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const matches = (domains: readonly string[]) => domains.some((domain) => host === domain || host.endsWith("." + domain));
    const category = matches(OFFICIAL_FINANCE_HOSTS) ? "official"
      : matches(FINANCIAL_NEWS_PUBLISHER_HOSTS) ? "publisher" : null;
    if (url.protocol !== "https:" || !category || url.username || url.password || (url.port && url.port !== "443")) return null;
    url.hash = "";
    return { url: url.toString(), category };
  } catch {
    return null;
  }
}

function enabledFromStorage(): boolean {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === null ? false : stored === "true";
  } catch {
    return false;
  }
}

function sourceLeads(report: IntelligenceReport): Array<Record<string, unknown>> {
  const results = Array.isArray(report.research?.results) ? report.research.results : [];
  const leads: Array<Record<string, unknown>> = [];
  for (const item of results) {
    if (leads.length >= MAX_AUTO_SOURCES) break;
    if (!isObject(item)) continue;
    const approved = approvedFinanceSource(item.url);
    const title = cleanText(item.title, 240);
    const snippet = cleanText(item.snippet, 1500);
    const retrievedAtRaw = typeof item.retrievedAt === "string" ? item.retrievedAt : report.research?.retrievedAt;
    const retrievedAtMs = typeof retrievedAtRaw === "string" ? Date.parse(retrievedAtRaw) : Number.NaN;
    if (!approved || !title || !Number.isFinite(retrievedAtMs)) continue;
    const retrievedAtUtc = new Date(retrievedAtMs).toISOString();
    const publicationDate = cleanText(item.publishedDate, 80);
    const eventDate = cleanText(item.eventDate, 80);
    leads.push({
      sourceName: new URL(approved.url).hostname,
      sourceCategory: approved.category,
      title,
      discoveryEngine: cleanText(item.engine, 120) || null,
      publicationDate: publicationDate || null,
      eventDate: eventDate || null,
      claim: "Unverified search lead: " + title,
      sourceLocation: approved.url,
      content: snippet || title,
      retrievedAtUtc,
      ttlSeconds: 3600,
    });
  }
  return leads;
}

function readEnabled(): boolean {
  return enabledFromStorage();
}

function publishStatus(status: BrowserAgentAutoStatus, listeners: Set<(value: BrowserAgentAutoStatus) => void>) {
  const snapshot = { ...status };
  for (const listener of listeners) {
    try { listener(snapshot); } catch { /* Observers cannot interrupt task execution. */ }
  }
  if (typeof document !== "undefined") {
    document.dispatchEvent(new CustomEvent("darkfinmo:agent-auto-status", { detail: snapshot }));
  }
}

class BrowserAgentAutoRuntime implements BrowserAgentAutoRuntimeController {
  private readonly dependencies: BrowserAgentAutoRuntimeDependencies;
  private enabled = readEnabled();
  private timer: number | null = null;
  private running = false;
  private stopped = false;
  private listeners = new Set<(status: BrowserAgentAutoStatus) => void>();
  private recentQueries = new Map<string, number>();
  private inFlightResearchQueries = new Set<string>();
  private recentLearningAttempts = new Map<string, number>();
  private unsubscribeModel: (() => void) | null = null;
  private status: BrowserAgentAutoStatus = {
    enabled: this.enabled,
    state: this.enabled ? "starting" : "paused",
    message: this.enabled ? "Automatic finance research is ready; waiting for the local model and queued work." : "Automatic agent execution is paused.",
    lastTickAt: null,
    lastTaskAgentId: null,
    lastTaskStatus: null,
    queuedResearchMissions: 0,
  };

  constructor(options: BrowserAgentAutoRuntimeOptions = {}) {
    this.dependencies = { ...defaultDependencies(), ...options.dependencies };
    if (typeof document !== "undefined") {
      document.addEventListener("darkfinmo:research-report-ready", this.onResearchReport as EventListener);
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      window.addEventListener("online", this.onOnline);
      window.addEventListener("offline", this.onOffline);
    }
    this.unsubscribeModel = this.dependencies.subscribeModelStatus((model) => {
      if (model.loaded && this.enabled && !this.stopped) void this.tick();
    });
    if (this.enabled && options.autoStart !== false) {
      this.timer = window.setInterval(() => { void this.tick(); }, TICK_INTERVAL_MS);
      void this.tick();
    }
    this.emit();
  }

  getStatus(): BrowserAgentAutoStatus {
    return { ...this.status, enabled: this.enabled };
  }

  subscribe(listener: (status: BrowserAgentAutoStatus) => void): () => void {
    this.listeners.add(listener);
    try { listener(this.getStatus()); } catch { /* Observer errors are isolated. */ }
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.status.enabled = this.enabled;
    publishStatus(this.status, this.listeners);
  }

  private setState(state: BrowserAgentAutoState, message: string): void {
    this.status = { ...this.status, enabled: this.enabled, state, message };
    this.emit();
  }

  setEnabled(enabled: boolean): void {
    if (enabled) {
      // Automatic execution is a privileged mode: do not enable it unless the
      // browser can persist and read back the user's explicit opt-in.
      let optInPersisted = false;
      try {
        window.localStorage.setItem(STORAGE_KEY, "true");
        optInPersisted = window.localStorage.getItem(STORAGE_KEY) === "true";
      } catch {
        optInPersisted = false;
      }
      if (!optInPersisted) {
        this.enabled = false;
        if (this.timer !== null) window.clearInterval(this.timer);
        this.timer = null;
        this.status = {
          ...this.status,
          enabled: false,
          state: "paused",
          message: "Auto-run remains paused because this browser could not save your explicit opt-in. Enable site storage and try again.",
        };
        this.emit();
        return;
      }
    } else {
      // Disabling is immediate even when browser storage is unavailable.
      this.enabled = false;
      try { window.localStorage.setItem(STORAGE_KEY, "false"); } catch { /* Current-page execution stays paused. */ }
    }
    this.enabled = enabled;
    this.status = {
      ...this.status,
      enabled,
      state: enabled ? "starting" : "paused",
      message: enabled ? "Automatic finance research enabled for this browser while DarkFinMo is open." : "Automatic agent execution paused. Existing missions and records are preserved.",
    };
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = enabled ? window.setInterval(() => { void this.tick(); }, TICK_INTERVAL_MS) : null;
    this.emit();
    if (enabled) void this.tick();
  }

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === "visible" && this.enabled) void this.tick();
  };

  private readonly onOnline = (): void => {
    if (this.enabled) void this.tick();
  };

  private readonly onOffline = (): void => {
    this.setState("offline", "Network is offline. Agent runs are paused; saved work remains available.");
  };

  private readonly onResearchReport = (event: Event): void => {
    const detail = (event as CustomEvent<{ report?: IntelligenceReport }>).detail;
    if (!detail?.report) return;
    void this.queueResearchReport(detail.report);
  };

  private api(): AgentOSApi {
    return this.dependencies.createApi();
  }

  private async queueResearchReport(report: IntelligenceReport): Promise<void> {
    if (!this.enabled) {
      this.setState("paused", "Assist mode is active. Search results remain available; enable auto-run before DarkFinMo creates and queues specialist finance missions.");
      return;
    }
    const query = cleanText(report.query, 220);
    if (!query) return;
    const leads = sourceLeads(report);
    if (leads.length === 0) {
      this.setState("idle", "Search completed, but no eligible official finance-source or approved news-publisher URLs were found for automatic agent ingestion. The search report remains available in the website.");
      return;
    }
    const key = query.toLowerCase() + "|" + leads.map((item) => item.sourceLocation).sort().join("|");
    if (this.inFlightResearchQueries.has(key)) return;
    const lastQueued = this.recentQueries.get(key) ?? 0;
    if (lastQueued > 0 && Date.now() - lastQueued < 5 * 60_000) return;
    this.inFlightResearchQueries.add(key);
    for (const [recentKey, timestamp] of this.recentQueries) {
      if (Date.now() - timestamp > 10 * 60_000) this.recentQueries.delete(recentKey);
    }

    try {
      const api = this.api();
      const mission = await api<{ missionId: string }>("/missions", "POST", {
        objective: "Research public finance sources for: " + query,
        priority: 4,
        scope: "finance_only",
      });
      // Start the cooldown only after mission creation succeeds. Failed creation requests remain retryable.
      this.recentQueries.set(key, Date.now());
      const officialLeads = leads.filter((item) => item.sourceCategory === "official");
      const publisherLeads = leads.filter((item) => item.sourceCategory === "publisher");
      const taskRequests: Promise<unknown>[] = [];
      if (officialLeads.length) {
        taskRequests.push(api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
          agentId: "data-scout",
          requestedByAgentId: "commander",
          taskType: "finance_research",
          priority: 4,
          objective: "Capture and summarize official finance-source leads for: " + query,
          input: { autoDispatch: true, sources: officialLeads },
        }));
      }
      if (publisherLeads.length) {
        taskRequests.push(api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
          agentId: "ux-intelligence",
          requestedByAgentId: "commander",
          taskType: "news_research",
          priority: 4,
          objective: "Triage approved financial-news publisher leads, preserve separate publication/event/retrieval dates and identify duplication or disagreement for: " + query,
          input: {
            autoDispatch: true,
            newsArticles: publisherLeads.map((item) => ({
              publisher: item.sourceName,
              title: item.title,
              claim: item.claim,
              sourceLocation: item.sourceLocation,
              excerpt: item.content,
              publicationDate: item.publicationDate,
              eventDate: item.eventDate,
              retrievedAtUtc: item.retrievedAtUtc,
              ttlSeconds: item.ttlSeconds,
            })),
          },
        }));
      }
      await Promise.all(taskRequests);
      this.status = {
        ...this.status,
        queuedResearchMissions: this.status.queuedResearchMissions + 1,
      };
      this.setState(this.enabled ? "waiting_for_model" : "paused",
        "Queued one finance research mission · " + officialLeads.length + " official source lead(s) for Data Scout · "
        + publisherLeads.length + " publisher news lead(s) for News Intelligence. Both require the already-loaded assigned model and subsequent Risk Auditor review.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not queue the research mission.";
      this.setState("error", message.slice(0, 400));
    } finally {
      this.inFlightResearchQueries.delete(key);
    }
  }

  private async enqueueRiskReviews(api: AgentOSApi, missions: MissionRecord[]): Promise<void> {
    for (const mission of missions) {
      for (const task of mission.tasks ?? []) {
        const reviewableTask =
          (task.agentId === "data-scout" && task.taskType === "finance_research") ||
          (task.agentId === "ux-intelligence" && task.taskType === "news_research") ||
          (task.agentId === "quant-strategist" && task.taskType === "finance_calculation");
        if (!reviewableTask
          || task.status !== "completed"
          || task.input?.autoDispatch !== true) continue;
        const alreadyQueued = mission.tasks.some((candidate) =>
          candidate.agentId === "risk-auditor" &&
          candidate.taskType === "risk_review" &&
          candidate.input?.targetTaskId === task.taskId
        );
        if (alreadyQueued) continue;
        const producer = task.agentId === "ux-intelligence" ? "News Intelligence"
          : task.agentId === "quant-strategist" ? "Quant Strategist" : "Data Scout";
        const workProduct = task.agentId === "quant-strategist" ? "deterministic calculation artifact" : "research artifact and linked evidence";
        await api("/missions/" + encodeURIComponent(mission.missionId) + "/tasks", "POST", {
          agentId: "risk-auditor",
          requestedByAgentId: "commander",
          taskType: "risk_review",
          priority: 5,
          objective: "Independently verify " + producer + "'s completed " + workProduct + ".",
          input: { autoDispatch: true, targetTaskId: task.taskId },
        });
      }
    }
  }

  private async runDueLearningReview(
    api: AgentOSApi,
    missions: MissionRecord[],
    modelId: string,
  ): Promise<boolean> {
    const reviewData = await api<{ reviews: Array<JsonObject & { missionId?: string }> }>("/learning/reviews?limit=120");
    const reviewedMissionIds = new Set(reviewData.reviews.map((review) => String(review.missionId ?? "")));
    const now = Date.now();
    const ready = missions
      .filter((mission) => {
        const tasks = Array.isArray(mission.tasks) ? mission.tasks : [];
        const primaryResearchTasks = tasks.filter((task) =>
          ["data-scout", "ux-intelligence"].includes(task.agentId)
          && ["finance_research", "news_research"].includes(task.taskType)
          && task.status === "completed"
          && task.input?.autoDispatch === true
        );
        const completedQuantTasks = tasks.filter((task) =>
          task.agentId === "quant-strategist"
          && task.taskType === "finance_calculation"
          && task.status === "completed"
          && task.input?.autoDispatch === true
        );
        const reviewableTasks = [...primaryResearchTasks, ...completedQuantTasks];
        const completedRiskReviews = tasks.filter((task) =>
          task.agentId === "risk-auditor" && task.taskType === "risk_review"
          && task.status === "completed" && task.input?.autoDispatch === true
        );
        const allPrimaryTasksReviewed = primaryResearchTasks.length > 0
          && reviewableTasks.every((task) =>
            task.verificationStatus === "passed"
            && completedRiskReviews.some((review) => review.input?.targetTaskId === task.taskId)
          );
        const allTasksTerminal = tasks.length > 0 && tasks.every((task) =>
          ["completed", "failed", "blocked", "cancelled", "needs_review"].includes(task.status)
        );
        return allPrimaryTasksReviewed && allTasksTerminal &&
          !reviewedMissionIds.has(mission.missionId) &&
          now - (this.recentLearningAttempts.get(mission.missionId) ?? 0) >= 10 * 60_000;
      })
      .sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
    const mission = ready[0];
    if (!mission) return false;

    const assignments = await api<{ assignments: Array<{ agentId: RuntimeAgentId; modelName: string | null }> }>("/models/assignments");
    const commanderAssigned = assignments.assignments.some((item) => item.agentId === "commander" && item.modelName === modelId);
    const riskAssigned = assignments.assignments.some((item) => item.agentId === "risk-auditor" && item.modelName === modelId);
    if (!commanderAssigned || !riskAssigned) {
      this.setState("waiting_for_assignment", "A completed research mission is ready for learning, but the loaded model must be assigned to Commander and Risk Auditor first.");
      return true;
    }

    this.recentLearningAttempts.set(mission.missionId, now);
    this.setState("running", "Evolution Agent · reviewing completed finance mission " + mission.missionId + ".");
    try {
      const kernel = await this.dependencies.getModelKernel();
      const result = await this.dependencies.runLearningReview(
        api,
        kernel,
        mission.missionId,
        (stage) => this.setState("running", stage),
        { automatic: true },
      );
      this.status = { ...this.status, lastTickAt: new Date().toISOString() };
      this.setState("idle",
        "Automatic learning review completed · " + result.rules.length + " candidate(s) · " +
        (result.evolutionMemorySaved ? "Evolution memory saved." : "Review saved; private memory write needs checking.") +
        " All candidates remain inactive until Commander approval.");
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Automatic learning review failed.";
      this.setState("error", "Learning review for " + mission.missionId + " failed: " + message.slice(0, 300));
      return true;
    }
  }

  async tick(): Promise<void> {
    if (this.stopped || !this.enabled || this.running) return;
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setState("offline", "Network is offline. Agent runs are paused; saved work remains available.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.locks?.request) {
      this.setState("waiting_for_lock", "This browser does not support a cross-tab execution lock. Automatic execution is paused to prevent duplicate agent runs.");
      return;
    }

    this.running = true;
    try {
      await navigator.locks.request(LOCK_NAME, { mode: "exclusive", ifAvailable: true }, async (lock) => {
        if (!lock) {
          this.setState("waiting_for_lock", "Another DarkFinMo tab currently owns the agent execution lease.");
          return;
        }
        const modelStatus = this.dependencies.getModelStatus();
        if (!modelStatus.loaded || !modelStatus.modelId) {
          this.setState("waiting_for_model", "Automatic mode is ready. Load and assign a browser-local model in Model Centre to start queued agent work; no model is downloaded automatically.");
          return;
        }
        const api = this.api();
        await api("/health");
        const response = await api<{ missions: MissionRecord[] }>("/missions?limit=120");
        const missions = Array.isArray(response.missions) ? response.missions : [];
        await this.enqueueRiskReviews(api, missions);

        const refreshed = await api<{ missions: MissionRecord[] }>("/missions?limit=120");
        const allTasks = (refreshed.missions ?? []).flatMap((mission) =>
          (mission.tasks ?? []).map((task) => ({ mission, task }))
        );
        const queued = allTasks
          .filter(({ task }) =>
            task.status === "queued" &&
            task.input?.autoDispatch === true &&
            SPECIALIST_IDS.includes(task.agentId as SpecialistId)
          )
          .sort((a, b) =>
            Number(b.task.priority ?? 0) - Number(a.task.priority ?? 0) ||
            String(a.task.createdAt ?? "").localeCompare(String(b.task.createdAt ?? ""))
          );

        if (queued.length === 0) {
          const reviewed = await this.runDueLearningReview(api, refreshed.missions ?? [], modelStatus.modelId);
          if (reviewed) return;
          this.status = { ...this.status, lastTickAt: new Date().toISOString() };
          this.setState("idle", "No eligible automatic finance tasks or completed missions awaiting learning review. Waiting for a new search or approved mission.");
          return;
        }

        const kernel = await this.dependencies.getModelKernel();
        const assignments = await api<{ assignments: Array<{ agentId: RuntimeAgentId; modelName: string | null }> }>("/models/assignments");
        const selected = queued.find(({ task }) =>
          assignments.assignments.some((item) => item.agentId === task.agentId && item.modelName === modelStatus.modelId)
        );
        if (!selected) {
          this.setState("waiting_for_assignment", "Queued tasks are waiting for their specialist model assignment to match the loaded local model.");
          return;
        }

        const agentId = selected.task.agentId as SpecialistId;
        this.setState("running", "Running one bounded task · " + agentId + " · one specialist per interval.");
        const result = await this.dependencies.runAgentTask(api, kernel, agentId, (stage) => {
          this.status = { ...this.status, lastTickAt: new Date().toISOString() };
          this.setState("running", agentId + " · " + stage);
        }, selected.mission.missionId, undefined, {
          taskId: selected.task.taskId,
          autoDispatchOnly: true,
        });
        this.status = {
          ...this.status,
          lastTickAt: new Date().toISOString(),
          lastTaskAgentId: agentId,
          lastTaskStatus: result.status,
        };
        this.setState(result.status === "failed" ? "error" : "idle",
          result.summary ?? result.error ?? (agentId + " task status: " + result.status + "."));
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Automatic agent tick failed.";
      this.setState("error", message.slice(0, 400));
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.unsubscribeModel?.();
    this.unsubscribeModel = null;
    if (typeof document !== "undefined") {
      document.removeEventListener("darkfinmo:research-report-ready", this.onResearchReport as EventListener);
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
      window.removeEventListener("online", this.onOnline);
      window.removeEventListener("offline", this.onOffline);
    }
    this.listeners.clear();
  }
}

let runtime: BrowserAgentAutoRuntimeController | null = null;

export function createBrowserAgentAutoRuntime(
  options: BrowserAgentAutoRuntimeOptions = {},
): BrowserAgentAutoRuntimeController {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Browser Agent OS automatic runtime requires a browser page.");
  }
  return new BrowserAgentAutoRuntime(options);
}

export function startBrowserAgentAutoRuntime(): BrowserAgentAutoRuntimeController {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Browser Agent OS automatic runtime requires a browser page.");
  }
  if (!runtime) runtime = createBrowserAgentAutoRuntime();
  return runtime;
}

export function getBrowserAgentAutoRuntimeStatus(): BrowserAgentAutoStatus {
  return runtime?.getStatus() ?? {
    enabled: readEnabled(),
    state: readEnabled() ? "starting" : "paused",
    message: readEnabled() ? "Automatic runtime will start when DarkFinMo opens." : "Automatic agent execution is paused.",
    lastTickAt: null,
    lastTaskAgentId: null,
    lastTaskStatus: null,
    queuedResearchMissions: 0,
  };
}

export function subscribeBrowserAgentAutoRuntime(listener: (status: BrowserAgentAutoStatus) => void): () => void {
  if (!runtime) {
    try { startBrowserAgentAutoRuntime(); } catch { /* SSR and unsupported contexts remain inert. */ }
  }
  return runtime?.subscribe(listener) ?? (() => undefined);
}

export function setBrowserAgentAutoRuntimeEnabled(enabled: boolean): void {
  if (!runtime) {
    try { startBrowserAgentAutoRuntime(); } catch { return; }
  }
  runtime?.setEnabled(enabled);
}

export function stopBrowserAgentAutoRuntime(): void {
  runtime?.stop();
  runtime = null;
}
