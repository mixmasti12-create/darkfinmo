import { CreateWebWorkerMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";
import { BROWSER_MODEL_IDS, DEFAULT_SHARED_BROWSER_MODEL_ID, publishBrowserModelKernelStatus } from "./browser-model-kernel-status";
import type { BrowserModelKernelStatus } from "./browser-model-kernel-status";
export { DEFAULT_SHARED_BROWSER_MODEL_ID } from "./browser-model-kernel-status";
export type { BrowserModelKernelStatus } from "./browser-model-kernel-status";

export type BrowserModelSystem = "entity-core" | "agent-os";
export interface BrowserModelUsage {
  promptTokens: number | null;
  generatedTokens: number | null;
  inferenceTimeMs: number | null;
}
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
interface SharedEngine {
  chat: { completions: { create(input: Record<string, unknown>): Promise<{
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }> } };
  unload(): Promise<void>;
}
type ProgressReport = { progress?: number; text?: string };
type Listener = (status: BrowserModelKernelStatus) => void;

const STARTER_MODEL_ID = DEFAULT_SHARED_BROWSER_MODEL_ID;
const SUPPORTED_MODEL_IDS = new Set(BROWSER_MODEL_IDS);
const PREBUILT_MODEL_IDS = new Set(
  (prebuiltAppConfig.model_list as Array<{ model_id: string }>).map((model) => model.model_id),
);

function initialStatus(): BrowserModelKernelStatus {
  return {
    loaded: false, loading: false, modelId: null, progress: null,
    message: "No browser model is loaded.", lastError: null,
    requestCount: 0, entityCoreCalls: 0, agentOsCalls: 0, lastInferenceAt: null,
  };
}

export class BrowserModelKernel {
  private worker: Worker | null = null;
  private engine: SharedEngine | null = null;
  private status: BrowserModelKernelStatus = initialStatus();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<Listener>();
  private loadPromise: Promise<void> | null = null;

  getStatus(): BrowserModelKernelStatus {
    return { ...this.status };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  private publish(patch: Partial<BrowserModelKernelStatus>): void {
    this.status = { ...this.status, ...patch };
    publishBrowserModelKernelStatus(this.status);
    const snapshot = this.getStatus();
    for (const listener of this.listeners) {
      try { listener(snapshot); } catch { /* Observers cannot break model execution. */ }
    }
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async load(modelId = STARTER_MODEL_ID): Promise<void> {
    if (!SUPPORTED_MODEL_IDS.has(modelId)) {
      throw new Error("Select one of the approved DarkFinMo browser-local models.");
    }
    if (!PREBUILT_MODEL_IDS.has(modelId)) {
      throw new Error("This WebLLM package does not contain the selected model library. Update the pinned WebLLM package before enabling it.");
    }
    if (this.status.loaded && this.status.modelId === modelId) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.serialize(async () => {
      if (this.status.loaded && this.status.modelId === modelId) return;
      this.publish({ loading: true, loaded: false, modelId, progress: 0, message: "Preparing the shared browser model…", lastError: null });
      try {
        if (this.engine) {
          await this.engine.unload().catch(() => undefined);
          this.engine = null;
        }
        this.worker?.terminate();
        const worker = new Worker(new URL("./browser-model-inference.worker.ts", import.meta.url), {
          type: "module",
          name: "darkfinmo-shared-browser-model",
        });
        this.worker = worker;
        const appConfig = { ...prebuiltAppConfig, cacheBackend: "cache" as const };
        const engine = await CreateWebWorkerMLCEngine(worker, modelId, {
          appConfig,
          initProgressCallback: (report: ProgressReport) => {
            this.publish({
              progress: typeof report.progress === "number" ? Math.max(0, Math.min(1, report.progress)) : null,
              message: typeof report.text === "string" ? report.text : "Loading the shared browser model…",
            });
          },
        });
        this.engine = engine as unknown as SharedEngine;
        this.publish({
          loaded: true, loading: false, modelId, progress: 1,
          message: "Shared browser model loaded and ready.", lastError: null,
        });
      } catch (error) {
        this.worker?.terminate();
        this.worker = null;
        this.engine = null;
        const message = error instanceof Error ? error.message : "Browser model loading failed.";
        this.publish({ loaded: false, loading: false, progress: null, message: "Browser model could not be loaded.", lastError: message });
        throw error instanceof Error ? error : new Error(message);
      }
    }).finally(() => { this.loadPromise = null; });
    return this.loadPromise;
  }

  async unload(): Promise<void> {
    await this.serialize(async () => {
      const engine = this.engine;
      this.engine = null;
      try { await engine?.unload(); }
      finally {
        this.worker?.terminate();
        this.worker = null;
        this.publish({
          ...initialStatus(),
          requestCount: this.status.requestCount,
          entityCoreCalls: this.status.entityCoreCalls,
          agentOsCalls: this.status.agentOsCalls,
          lastInferenceAt: this.status.lastInferenceAt,
          message: "Shared browser model unloaded. Cached model files remain in browser storage.",
        });
      }
    });
  }

  async generate(
    messages: ChatMessage[],
    options: { temperature: number; maxTokens: number; system: BrowserModelSystem },
  ): Promise<{ content: string } & BrowserModelUsage> {
    return this.serialize(async () => {
      if (!this.engine || !this.status.loaded) throw new Error("Load the shared browser model in Model Centre first.");
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) throw new Error("Provide between one and twelve model messages.");
      const started = performance.now();
      const maxTokens = Math.max(32, Math.min(512, Math.trunc(options.maxTokens)));
      const temperature = Math.max(0, Math.min(1, options.temperature));
      try {
        const response = await this.engine.chat.completions.create({
          messages,
          stream: false,
          temperature,
          max_tokens: maxTokens,
          response_format: { type: "json_object" },
        });
        const content = response.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) throw new Error("The shared browser model returned no text.");
        const usage: BrowserModelUsage = {
          promptTokens: typeof response.usage?.prompt_tokens === "number" ? response.usage.prompt_tokens : null,
          generatedTokens: typeof response.usage?.completion_tokens === "number" ? response.usage.completion_tokens : null,
          inferenceTimeMs: performance.now() - started,
        };
        this.publish({
          requestCount: this.status.requestCount + 1,
          entityCoreCalls: this.status.entityCoreCalls + (options.system === "entity-core" ? 1 : 0),
          agentOsCalls: this.status.agentOsCalls + (options.system === "agent-os" ? 1 : 0),
          lastInferenceAt: new Date().toISOString(),
          message: options.system === "entity-core" ? "Entity Core inference completed." : "Agent OS inference completed.",
          lastError: null,
        });
        return { content, ...usage };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shared browser inference failed.";
        this.publish({ lastError: message, message: "The shared model request failed." });
        throw error instanceof Error ? error : new Error(message);
      }
    });
  }
}

let sharedKernel: BrowserModelKernel | null = null;
export function getBrowserModelKernel(): BrowserModelKernel {
  if (!sharedKernel) sharedKernel = new BrowserModelKernel();
  return sharedKernel;
}
