import { CreateWebWorkerMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";
import { BROWSER_MODEL_IDS, DEFAULT_SHARED_BROWSER_MODEL_ID, publishBrowserModelKernelStatus } from "./browser-model-kernel-status";
import { pinBrowserModelRecords } from "./browser-model-artifact-manifest";
import {
  BrowserModelInferenceDeadlineError,
  BrowserModelLoadDeadlineError,
  MAX_BROWSER_MODEL_LOAD_MS,
  runWithBrowserModelInferenceDeadline,
  runWithBrowserModelLoadDeadline,
} from "./browser-inference-deadline";
import type { BrowserModelKernelStatus } from "./browser-model-kernel-status";
import type { BrowserModelLoaderAttestation } from "./browser-agent-os/model-artifact-identity.mjs";
export { DEFAULT_SHARED_BROWSER_MODEL_ID } from "./browser-model-kernel-status";
export type { BrowserModelKernelStatus } from "./browser-model-kernel-status";

export type BrowserModelSystem = "entity-core" | "agent-os";
export interface BrowserModelUsage {
  promptTokens: number | null;
  generatedTokens: number | null;
  inferenceTimeMs: number | null;
}
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
interface NonStreamingChatCompletion {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}
interface StreamingChatCompletionChunk {
  choices?: Array<{ delta?: { content?: unknown } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}
interface SharedEngine {
  chat: { completions: { create(input: Record<string, unknown>): Promise<unknown> } };
  unload(): Promise<void>;
}
type ProgressReport = { progress?: number; text?: string };
type Listener = (status: BrowserModelKernelStatus) => void;

function extractPartialJsonString(raw: string, key: string): string | null {
  const marker = JSON.stringify(key);
  let index = raw.indexOf(marker);
  while (index >= 0) {
    let previousIndex = index - 1;
    while (previousIndex >= 0 && /\\s/.test(raw[previousIndex])) previousIndex -= 1;
    const previous = previousIndex >= 0 ? raw[previousIndex] : "{";
    if (previous === "{" || previous === ",") break;
    index = raw.indexOf(marker, index + marker.length);
  }
  if (index < 0) return null;
  index += marker.length;
  while (index < raw.length && /\s/.test(raw[index])) index += 1;
  if (raw[index] !== ":") return null;
  index += 1;
  while (index < raw.length && /\s/.test(raw[index])) index += 1;
  if (raw[index] !== '"') return null;
  index += 1;
  let value = "";
  while (index < raw.length) {
    const character = raw[index];
    if (character === '"') return value;
    if (character !== "\\") {
      value += character;
      index += 1;
      continue;
    }
    if (index + 1 >= raw.length) break;
    const escaped = raw[index + 1];
    if (escaped === "u") {
      const digits = raw.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(digits)) break;
      value += String.fromCharCode(Number.parseInt(digits, 16));
      index += 6;
      continue;
    }
    const escapes: Record<string, string> = {
      '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f",
      n: "\n", r: "\r", t: "\t",
    };
    if (!(escaped in escapes)) break;
    value += escapes[escaped];
    index += 2;
  }
  return value;
}



const STARTER_MODEL_ID = DEFAULT_SHARED_BROWSER_MODEL_ID;
const SUPPORTED_MODEL_IDS = new Set(BROWSER_MODEL_IDS);
const PREBUILT_MODEL_IDS = new Set(
  (prebuiltAppConfig.model_list as Array<{ model_id: string }>).map((model) => model.model_id),
);

function initialStatus(): BrowserModelKernelStatus {
  return {
    loaded: false, loading: false, modelId: null, modelAttestation: null, progress: null,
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

  private stopBrowserModelWorkerAfterDeadline(): void {
    const previous = this.status;
    const worker = this.worker;
    this.worker = null;
    this.engine = null;
    try { worker?.terminate(); } catch { /* The worker reference is already fenced from new calls. */ }
    this.publish({
      ...initialStatus(),
      requestCount: previous.requestCount,
      entityCoreCalls: previous.entityCoreCalls,
      agentOsCalls: previous.agentOsCalls,
      lastInferenceAt: previous.lastInferenceAt,
      lastError: "The browser-local model exceeded its 120,000 ms inference budget.",
      message: "The local model worker was stopped to enforce its inference budget. Reload the local model to continue; cached files remain in browser storage.",
    });
  }

  private stopBrowserModelWorkerAfterLoadDeadline(worker: Worker | null, timeoutMs: number): void {
    const previous = this.status;
    if (worker && this.worker === worker) this.worker = null;
    this.engine = null;
    try { worker?.terminate(); } catch { /* The timed-out worker is fenced from future requests. */ }
    this.publish({
      ...initialStatus(),
      requestCount: previous.requestCount,
      entityCoreCalls: previous.entityCoreCalls,
      agentOsCalls: previous.agentOsCalls,
      lastInferenceAt: previous.lastInferenceAt,
      lastError: "budget_exhausted",
      message: "Browser model loading or cleanup exceeded its " + timeoutMs + " ms safety limit. The worker was stopped. Check device memory and connection, then retry with the compact model; cached files remain in browser storage.",
    });
  }

  async load(modelId = STARTER_MODEL_ID): Promise<void> {
    if (!SUPPORTED_MODEL_IDS.has(modelId)) {
      throw new Error("Select one of the approved DarkFinMo browser-local models.");
    }
    if (!PREBUILT_MODEL_IDS.has(modelId)) {
      throw new Error("This WebLLM package does not contain the selected model library. Update the pinned WebLLM package before enabling it.");
    }
    if (this.status.loaded && this.status.modelId === modelId) return;
    if (this.loadPromise) {
      if (this.status.loading && this.status.modelId === modelId) return this.loadPromise;
      throw new Error("A different browser-local model is already loading. Wait for it to finish or fail before selecting another model.");
    }
    this.loadPromise = this.serialize(async () => {
      if (this.status.loaded && this.status.modelId === modelId) return;
      this.publish({
        loading: true, loaded: false, modelId, modelAttestation: null, progress: 0,
        message: "Preparing the shared browser model…", lastError: null,
      });
      let activeWorker: Worker | null = null;
      let removeWorkerFailureListeners = () => undefined;
      try {
        if (this.engine) {
          const previousEngine = this.engine;
          const previousWorker = this.worker;
          await runWithBrowserModelLoadDeadline(
            async () => { await previousEngine.unload().catch(() => undefined); },
            () => this.stopBrowserModelWorkerAfterLoadDeadline(previousWorker, 15_000),
            15_000,
          );
          this.engine = null;
        }
        this.worker?.terminate();
        const worker = new Worker(new URL("./browser-model-inference.worker.ts", import.meta.url), {
          type: "module",
          name: "darkfinmo-shared-browser-model",
        });
        activeWorker = worker;
        this.worker = worker;
        const workerFailure = new Promise<never>((_resolve, reject) => {
          const onError = (event: ErrorEvent) => {
            event.preventDefault();
            const detail = typeof event.message === "string" ? event.message.slice(0, 180) : "";
            reject(new Error(detail ? "Browser model worker failed: " + detail : "Browser model worker failed during initialization."));
          };
          const onMessageError = () => reject(new Error("Browser model worker returned an unreadable initialization message."));
          worker.addEventListener("error", onError);
          worker.addEventListener("messageerror", onMessageError);
          removeWorkerFailureListeners = () => {
            worker.removeEventListener("error", onError);
            worker.removeEventListener("messageerror", onMessageError);
          };
        });
        worker.addEventListener("message", (event: MessageEvent<unknown>) => {
          const message = event.data && typeof event.data === "object"
            ? event.data as Record<string, unknown>
            : null;
          if (message?.type !== "darkfinmo-browser-model-attestation"
            || !message.attestation || typeof message.attestation !== "object") return;
          const attestation = message.attestation as BrowserModelLoaderAttestation;
          if (attestation.modelId !== modelId) return;
          // The Agent OS registry independently replays this proof against
          // its own pinned manifest before persisting benchmark eligibility.
          this.publish({
            modelAttestation: attestation,
            message: "Browser loader verified complete pinned model artifact coverage.",
          });
        });
        const appConfig = {
          ...prebuiltAppConfig,
          cacheBackend: "cache" as const,
          model_list: pinBrowserModelRecords(prebuiltAppConfig.model_list),
        };
        const engine = await runWithBrowserModelLoadDeadline(
          () => Promise.race([
            CreateWebWorkerMLCEngine(worker, modelId, {
              appConfig,
              initProgressCallback: (report: ProgressReport) => {
                this.publish({
                  progress: typeof report.progress === "number" ? Math.max(0, Math.min(1, report.progress)) : null,
                  message: typeof report.text === "string" ? report.text : "Loading the shared browser model…",
                });
              },
            }),
            workerFailure,
          ]),
          () => this.stopBrowserModelWorkerAfterLoadDeadline(worker, MAX_BROWSER_MODEL_LOAD_MS),
        );
        this.engine = engine as unknown as SharedEngine;
        this.publish({
          loaded: true, loading: false, modelId, progress: 1,
          message: "Shared browser model loaded and ready.", lastError: null,
        });
      } catch (error) {
        removeWorkerFailureListeners();
        if (activeWorker) {
          try { activeWorker.terminate(); } catch { /* The failing worker is discarded. */ }
          if (this.worker === activeWorker) this.worker = null;
        } else {
          this.worker?.terminate();
          this.worker = null;
        }
        this.engine = null;
        const message = error instanceof Error ? error.message : "Browser model loading failed.";
        const previous = this.status;
        const timedOut = error instanceof BrowserModelLoadDeadlineError;
        this.publish({
          ...initialStatus(),
          requestCount: previous.requestCount,
          entityCoreCalls: previous.entityCoreCalls,
          agentOsCalls: previous.agentOsCalls,
          lastInferenceAt: previous.lastInferenceAt,
          lastError: timedOut ? "budget_exhausted" : message,
          message: timedOut
            ? message + " The affected worker was stopped. Check device memory and connection, then retry with the compact model; cached files remain in browser storage."
            : "Browser model could not be loaded.",
        });
        throw error instanceof Error ? error : new Error(message);
      } finally {
        removeWorkerFailureListeners();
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

  async generateStreaming(
    messages: ChatMessage[],
    options: { temperature: number; maxTokens: number; system: BrowserModelSystem },
    onPartialText: (text: string) => void,
    authorize?: () => void | Promise<void>,
  ): Promise<{ content: string } & BrowserModelUsage> {
    return this.serialize(async () => {
      if (!this.engine || !this.status.loaded) throw new Error("Load the shared browser model in Model Centre first.");
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) throw new Error("Provide between one and twelve model messages.");
      const started = performance.now();
      const maxTokens = Math.max(32, Math.min(512, Math.trunc(options.maxTokens)));
      const temperature = Math.max(0, Math.min(1, options.temperature));
      try {
        // Revalidate only after this request owns the shared inference queue.
        await authorize?.();
        const engine = this.engine;
        if (!engine) throw new Error("The shared browser model was unloaded before inference could start.");
        const generated = await runWithBrowserModelInferenceDeadline(async () => {
          const response = await engine.chat.completions.create({
            messages,
            stream: true,
            stream_options: { include_usage: true },
            temperature,
            max_tokens: maxTokens,
            response_format: { type: "json_object" },
          });
          if (typeof response !== "object" || response === null || !(Symbol.asyncIterator in response)) {
            throw new Error("The browser model did not provide a streaming response.");
          }
          const stream = response as AsyncIterable<StreamingChatCompletionChunk>;
          let rawContent = "";
          let promptTokens: number | null = null;
          let generatedTokens: number | null = null;
          let lastPartial = "";
          for await (const chunk of stream) {
            const delta = chunk.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta) {
              rawContent += delta;
              const partial = extractPartialJsonString(rawContent, "answer");
              if (partial !== null && partial !== lastPartial) {
                lastPartial = partial;
                try { onPartialText(partial); } catch { /* UI observers cannot break local inference. */ }
              }
            }
            if (typeof chunk.usage?.prompt_tokens === "number") promptTokens = chunk.usage.prompt_tokens;
            if (typeof chunk.usage?.completion_tokens === "number") generatedTokens = chunk.usage.completion_tokens;
          }
          if (!rawContent.trim()) throw new Error("The shared browser model returned no streamed text.");
          return { content: rawContent, promptTokens, generatedTokens };
        }, () => this.stopBrowserModelWorkerAfterDeadline());
        // A role may be paused or its task cancelled while generation is in flight.
        await authorize?.();
        const usage: BrowserModelUsage = {
          promptTokens: generated.promptTokens,
          generatedTokens: generated.generatedTokens,
          inferenceTimeMs: performance.now() - started,
        };
        this.publish({
          requestCount: this.status.requestCount + 1,
          entityCoreCalls: this.status.entityCoreCalls + (options.system === "entity-core" ? 1 : 0),
          agentOsCalls: this.status.agentOsCalls + (options.system === "agent-os" ? 1 : 0),
          lastInferenceAt: new Date().toISOString(),
          message: options.system === "entity-core" ? "Entity Core streaming inference completed." : "Agent OS streaming inference completed.",
          lastError: null,
        });
        return { content: generated.content, ...usage };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shared browser streaming inference failed.";
        this.publish({
          lastError: message,
          ...(error instanceof BrowserModelInferenceDeadlineError ? {} : { message: "The shared model streaming request failed." }),
        });
        throw error instanceof Error ? error : new Error(message);
      }
    });
  }

  async generate(
    messages: ChatMessage[],
    options: { temperature: number; maxTokens: number; system: BrowserModelSystem },
    authorize?: () => void | Promise<void>,
  ): Promise<{ content: string } & BrowserModelUsage> {
    return this.serialize(async () => {
      if (!this.engine || !this.status.loaded) throw new Error("Load the shared browser model in Model Centre first.");
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) throw new Error("Provide between one and twelve model messages.");
      const started = performance.now();
      const maxTokens = Math.max(32, Math.min(512, Math.trunc(options.maxTokens)));
      const temperature = Math.max(0, Math.min(1, options.temperature));
      try {
        // Revalidate only after this request owns the shared inference queue.
        await authorize?.();
        const engine = this.engine;
        if (!engine) throw new Error("The shared browser model was unloaded before inference could start.");
        const generated = await runWithBrowserModelInferenceDeadline(async () => {
          const response = await engine.chat.completions.create({
            messages,
            stream: false,
            temperature,
            max_tokens: maxTokens,
            response_format: { type: "json_object" },
          });
          const completion = response as NonStreamingChatCompletion;
          const content = completion.choices?.[0]?.message?.content;
          if (typeof content !== "string" || !content.trim()) throw new Error("The shared browser model returned no text.");
          return {
            content,
            promptTokens: typeof completion.usage?.prompt_tokens === "number" ? completion.usage.prompt_tokens : null,
            generatedTokens: typeof completion.usage?.completion_tokens === "number" ? completion.usage.completion_tokens : null,
          };
        }, () => this.stopBrowserModelWorkerAfterDeadline());
        // Never return model output if owner controls changed during inference.
        await authorize?.();
        const usage: BrowserModelUsage = {
          promptTokens: generated.promptTokens,
          generatedTokens: generated.generatedTokens,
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
        return { content: generated.content, ...usage };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shared browser inference failed.";
        this.publish({
          lastError: message,
          ...(error instanceof BrowserModelInferenceDeadlineError ? {} : { message: "The shared model request failed." }),
        });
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
