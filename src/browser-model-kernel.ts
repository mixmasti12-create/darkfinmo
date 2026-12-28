import { BrowserModelWorkerClient } from "./browser-model-worker-client.ts";
import { BROWSER_MODEL_IDS, DEFAULT_SHARED_BROWSER_MODEL_ID, publishBrowserModelKernelStatus } from "./browser-model-kernel-status.ts";
import type { BrowserModelKernelStatus } from "./browser-model-kernel-status.ts";
import type { BrowserModelLoaderAttestation } from "./browser-agent-os/model-artifact-identity.mjs";
import { runWithTimeout } from "./async-operation-timeout.mjs";
import { raceBrowserModelLoadWithAbort } from "./browser-model-load-cancellation.mjs";
export { DEFAULT_SHARED_BROWSER_MODEL_ID } from "./browser-model-kernel-status.ts";
export type { BrowserModelKernelStatus } from "./browser-model-kernel-status.ts";

export type BrowserModelSystem = "entity-core" | "agent-os";
export interface BrowserModelUsage {
  promptTokens: number | null;
  generatedTokens: number | null;
  inferenceTimeMs: number | null;
  /** Identity snapshot captured while the shared inference lock is held. */
  modelId?: string | null;
  modelAttestation?: BrowserModelLoaderAttestation | null;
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
  interruptGenerate(): void;
  dispose?(reason?: Error): void;
}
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
const MODEL_LOAD_TIMEOUT_MS = 10 * 60 * 1000;
const MODEL_CLEANUP_TIMEOUT_MS = 15_000;
const MODEL_INFERENCE_TIMEOUT_MS = 120_000;
const MODEL_INFERENCE_TIMEOUT_MESSAGE = "Browser model inference timed out after 120 seconds. The generation was interrupted; retry with a smaller task or the compact model.";

function createModelAbortError(): Error {
  const error = new Error("Browser model inference was cancelled with its owning Entity Core task.");
  error.name = "AbortError";
  return error;
}
const SUPPORTED_MODEL_IDS = new Set(BROWSER_MODEL_IDS);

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
  private loadAbortController: AbortController | null = null;
  private loadingWorker: Worker | null = null;
  private loadingWorkerClient: BrowserModelWorkerClient | null = null;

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
    if (this.status.loaded && this.status.modelId === modelId) return;
    if (this.loadPromise) return this.loadPromise;

    const controller = new AbortController();
    this.loadAbortController = controller;
    const loadOperation = this.serialize(async () => {
      let loadStarted = false;
      let workerClient: BrowserModelWorkerClient | null = null;
      let loadingWorker: Worker | null = null;
      let previousWorker: Worker | null = null;
      let previousEngineClient: SharedEngine | null = null;
      let previousEngineUnloadStarted = false;
      try {
        if (controller.signal.aborted) {
          throw controller.signal.reason instanceof Error
            ? controller.signal.reason
            : new Error("Browser model loading was cancelled.");
        }
        if (this.status.loaded && this.status.modelId === modelId) return;

        loadStarted = true;
        this.publish({
          loading: true, loaded: false, modelId, modelAttestation: null, progress: 0,
          message: "Preparing the shared browser model…", lastError: null,
        });

        if (this.engine) {
          const previousEngine = this.engine;
          previousEngineClient = previousEngine;
          previousWorker = this.worker;
          previousEngineUnloadStarted = true;
          await raceBrowserModelLoadWithAbort(
            () => runWithTimeout(
              () => previousEngine.unload(),
              {
                timeoutMs: MODEL_CLEANUP_TIMEOUT_MS,
                errorMessage: "Unloading the previous browser model timed out after 15 seconds. The worker was stopped; retry model loading.",
                onTimeout: () => {
                  try { previousEngine.dispose?.(new Error("Previous browser model cleanup exceeded 15 seconds.")); } catch { /* Timeout cleanup is best-effort. */ }
                  if (this.engine === previousEngine) this.engine = null;
                  if (this.worker === previousWorker) this.worker = null;
                  try { previousWorker?.terminate(); } catch { /* The timed-out worker is discarded. */ }
                },
              },
            ),
            controller.signal,
          );
          this.engine = null;
          if (this.worker === previousWorker) this.worker = null;
          try { previousWorker?.terminate(); } catch { /* A retired worker cannot block model replacement. */ }
        }

        if (controller.signal.aborted) {
          throw controller.signal.reason instanceof Error
            ? controller.signal.reason
            : new Error("Browser model loading was cancelled.");
        }
        if (this.worker) {
          const staleWorker = this.worker;
          this.worker = null;
          try { staleWorker.terminate(); } catch { /* Retiring an idle worker is best-effort. */ }
        }

        const worker = new Worker(new URL("./browser-model-inference.worker.ts", import.meta.url), {
          type: "module",
          name: "darkfinmo-shared-browser-model",
        });
        loadingWorker = worker;
        this.loadingWorker = worker;
        this.worker = worker;
        let rejectWorkerLoad: ((reason?: unknown) => void) | null = null;
        const workerLoadFailure = new Promise<never>((_resolve, reject) => {
          rejectWorkerLoad = reject;
        });
        const failWorkerLoad = () => {
          rejectWorkerLoad?.(new Error("The browser model worker stopped unexpectedly during loading. Reload the page and retry."));
        };
        worker.addEventListener("error", failWorkerLoad, { once: true });
        worker.addEventListener("messageerror", failWorkerLoad, { once: true });
        worker.addEventListener("message", (event: MessageEvent<unknown>) => {
          const message = event.data && typeof event.data === "object"
            ? event.data as Record<string, unknown>
            : null;
          if (message?.type !== "darkfinmo-browser-model-attestation"
            || !message.attestation || typeof message.attestation !== "object") return;
          // A retired worker may still have a queued message when a model is
          // unloaded/reloaded. Only the exact currently active worker generation
          // may publish the attestation used by the registration bridge.
          if (this.worker !== worker || this.status.modelId !== modelId) return;
          const attestation = message.attestation as BrowserModelLoaderAttestation;
          if (attestation.modelId !== modelId) return;
          // The Agent OS registry independently replays this proof against
          // its own pinned manifest before persisting benchmark eligibility.
          this.publish({
            modelAttestation: attestation,
            message: "Browser loader verified complete pinned model artifact coverage.",
          });
        });
        const engine = new BrowserModelWorkerClient(
          worker,
          (report) => {
            this.publish({
              progress: typeof report.progress === "number" ? Math.max(0, Math.min(1, report.progress)) : null,
              message: typeof report.text === "string" ? report.text : "Loading the shared browser model…",
            });
          },
          (error) => {
            if (this.worker !== worker) return;
            this.engine = null;
            this.worker = null;
            if (this.loadingWorker === worker) {
              this.loadingWorker = null;
              this.loadingWorkerClient = null;
            }
            worker.terminate();
            this.publish({
              loaded: false,
              loading: false,
              modelId: null,
              modelAttestation: null,
              progress: null,
              message: "Browser model worker stopped unexpectedly. Reload it in Model Centre before retrying.",
              lastError: error.message,
            });
          },
        );
        workerClient = engine;
        this.loadingWorkerClient = engine;
        try {
          await runWithTimeout(
            () => raceBrowserModelLoadWithAbort(
              () => Promise.race([engine.load(modelId), workerLoadFailure]),
              controller.signal,
            ),
            {
              timeoutMs: MODEL_LOAD_TIMEOUT_MS,
              errorMessage: "Browser model loading timed out after 10 minutes. Check your connection, available device memory and browser support, then retry.",
              onTimeout: () => {
                engine.dispose(new Error("Browser model loading timed out after 10 minutes."));
                worker.terminate();
              },
            },
          );
        } finally {
          worker.removeEventListener("error", failWorkerLoad);
          worker.removeEventListener("messageerror", failWorkerLoad);
          rejectWorkerLoad = null;
        }
        if (controller.signal.aborted) {
          throw controller.signal.reason instanceof Error
            ? controller.signal.reason
            : new Error("Browser model loading was cancelled.");
        }

        this.engine = engine as unknown as SharedEngine;
        if (this.loadingWorker === worker) {
          this.loadingWorker = null;
          this.loadingWorkerClient = null;
        }
        this.publish({
          loaded: true, loading: false, modelId, progress: 1,
          message: "Shared browser model loaded and ready.", lastError: null,
        });
      } catch (error) {
        if (!loadStarted) throw error instanceof Error ? error : new Error("Browser model loading could not start.");
        const cancelled = controller.signal.aborted;
        const failure = cancelled
          ? controller.signal.reason instanceof Error
            ? controller.signal.reason
            : new Error("Browser model loading was cancelled.")
          : error instanceof Error ? error : new Error("Browser model loading failed.");
        workerClient?.dispose(failure);
        if (loadingWorker) {
          if (this.loadingWorker === loadingWorker) this.loadingWorker = null;
          if (this.loadingWorkerClient === workerClient) this.loadingWorkerClient = null;
          if (this.worker === loadingWorker) this.worker = null;
          try { loadingWorker.terminate(); } catch { /* Cancelled or failed workers are discarded. */ }
        }
        if (previousEngineUnloadStarted) {
          // Retire any unload request still pending on the previous worker so
          // cancellation releases its client listeners and pending promise.
          previousEngineClient?.dispose?.(failure);
          this.engine = null;
          if (previousWorker) {
            if (this.worker === previousWorker) this.worker = null;
            try { previousWorker.terminate(); } catch { /* A failed previous worker is discarded. */ }
          }
        } else if (loadingWorker) {
          this.engine = null;
        }
        const message = failure.message.slice(0, 500);
        const reset = initialStatus();
        this.publish({
          ...reset,
          requestCount: this.status.requestCount,
          entityCoreCalls: this.status.entityCoreCalls,
          agentOsCalls: this.status.agentOsCalls,
          lastInferenceAt: this.status.lastInferenceAt,
          message: cancelled
            ? "Browser model loading cancelled. Reload it from Model Centre when ready."
            : "Browser model could not be loaded.",
          lastError: cancelled ? null : message,
        });
        throw failure;
      }
    }).finally(() => {
      if (this.loadAbortController === controller) this.loadAbortController = null;
      if (this.loadPromise === loadOperation) this.loadPromise = null;
    });
    this.loadPromise = loadOperation;
    return loadOperation;
  }

  /**
   * Stops an in-progress shared model download/load. The single WebLLM worker
   * is shared by Entity Core and Browser Agent OS, so cancellation affects both.
   */
  cancelLoad(reason = "Browser model loading was cancelled by the owner."): boolean {
    const controller = this.loadAbortController;
    if (!controller || controller.signal.aborted) return false;
    const message = typeof reason === "string" && reason.trim()
      ? reason.trim().slice(0, 500)
      : "Browser model loading was cancelled by the owner.";
    const error = new Error(message);
    error.name = "AbortError";
    controller.abort(error);

    const client = this.loadingWorkerClient;
    const worker = this.loadingWorker;
    this.loadingWorkerClient = null;
    this.loadingWorker = null;
    if (client) client.dispose(error);
    if (worker) {
      if (this.worker === worker) this.worker = null;
      try { worker.terminate(); } catch { /* Termination is best-effort after client disposal. */ }
    }
    if (this.status.loading) {
      this.publish({
        ...initialStatus(),
        requestCount: this.status.requestCount,
        entityCoreCalls: this.status.entityCoreCalls,
        agentOsCalls: this.status.agentOsCalls,
        lastInferenceAt: this.status.lastInferenceAt,
        message: "Browser model loading cancelled. Reload it from Model Centre when ready.",
        lastError: null,
      });
    }
    return true;
  }
  async unload(): Promise<void> {
    this.cancelLoad("Browser model loading was cancelled because the shared model was unloaded.");
    await this.serialize(async () => {
      const engine = this.engine;
      const worker = this.worker;
      this.engine = null;
      this.worker = null;
      try {
        if (engine) {
          await runWithTimeout(
            () => engine.unload(),
            {
              timeoutMs: MODEL_CLEANUP_TIMEOUT_MS,
              errorMessage: "Unloading the browser-local model timed out after 15 seconds. The worker was stopped; retry if the model remains unavailable.",
              onTimeout: () => {
                try { engine.dispose?.(new Error("Browser model unload exceeded 15 seconds.")); } catch { /* Timeout cleanup is best-effort. */ }
                try { worker?.terminate(); } catch { /* The timed-out worker is discarded. */ }
              },
            },
          );
        }
      } finally {
        try { worker?.terminate(); } catch { /* A closed worker does not prevent the unloaded state. */ }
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

  private interruptInference(engine: SharedEngine): void;
  private interruptInference(engine: SharedEngine, reason: Error): void;
  private interruptInference(engine: SharedEngine, reason = new Error(MODEL_INFERENCE_TIMEOUT_MESSAGE)): void {
    if (this.engine !== engine) return;
    try { engine.interruptGenerate(); } catch {
      // Worker termination below is the hard stop if the interrupt message cannot be delivered.
    }
    try { engine.dispose?.(reason); } catch {
      // Worker termination below remains the hard stop if WebLLM disposal fails.
    }
    const worker = this.worker;
    this.worker = null;
    this.engine = null;
    try { worker?.terminate(); } catch {
      // A broken worker handle must not prevent the kernel from clearing its loaded state.
    }
    const cancelled = reason.name === "AbortError";
    this.publish({
      loaded: false,
      loading: false,
      modelAttestation: null,
      progress: null,
      message: cancelled
        ? "Browser model worker stopped after task cancellation. Reload it in Model Centre before retrying."
        : "Browser model worker stopped after an inference timeout. Reload it in Model Centre before retrying.",
      lastError: reason.message,
    });
  }

  async generateStreaming(
    messages: ChatMessage[],
    options: { temperature: number; maxTokens: number; system: BrowserModelSystem; signal?: AbortSignal },
    onPartialText: (text: string) => void,
    authorize?: () => void | Promise<void>,
  ): Promise<{ content: string } & BrowserModelUsage> {
    return this.serialize(async () => {
      const signal = options.signal;
      if (signal?.aborted) throw createModelAbortError();
      const engine = this.engine;
      if (!engine || !this.status.loaded) throw new Error("Load the shared browser model in Model Centre first.");
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) throw new Error("Provide between one and twelve model messages.");
      // Capture the exact loaded identity inside the same serialized section as inference.
      const modelIdentitySnapshot = { modelId: this.status.modelId, modelAttestation: this.status.modelAttestation };
      const started = performance.now();
      const maxTokens = Math.max(32, Math.min(512, Math.trunc(options.maxTokens)));
      const temperature = Math.max(0, Math.min(1, options.temperature));
      const abortInference = () => this.interruptInference(engine, createModelAbortError());
      try {
        // Revalidate only after this request owns the shared inference queue.
        await authorize?.();
        if (signal?.aborted) throw createModelAbortError();
        if (signal?.aborted) throw createModelAbortError();
        signal?.addEventListener("abort", abortInference, { once: true });
        if (signal?.aborted) {
          abortInference();
          throw createModelAbortError();
        }
        let timedOut = false;
        const { rawContent, promptTokens, generatedTokens } = await runWithTimeout(async () => {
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
              if (!timedOut && partial !== null && partial !== lastPartial) {
                lastPartial = partial;
                try { onPartialText(partial); } catch { /* UI observers cannot break local inference. */ }
              }
            }
            if (typeof chunk.usage?.prompt_tokens === "number") promptTokens = chunk.usage.prompt_tokens;
            if (typeof chunk.usage?.completion_tokens === "number") generatedTokens = chunk.usage.completion_tokens;
          }
          if (!rawContent.trim()) throw new Error("The shared browser model returned no streamed text.");
          return { rawContent, promptTokens, generatedTokens };
        }, {
          timeoutMs: MODEL_INFERENCE_TIMEOUT_MS,
          errorMessage: MODEL_INFERENCE_TIMEOUT_MESSAGE,
          onTimeout: () => {
            timedOut = true;
            this.interruptInference(engine);
          },
        });
        // A role may be paused or its task cancelled while generation is in flight.
        await authorize?.();
        const usage: BrowserModelUsage = {
          promptTokens,
          generatedTokens,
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
        return { content: rawContent, ...usage, ...modelIdentitySnapshot };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shared browser streaming inference failed.";
        const cancelled = error instanceof Error && error.name === "AbortError";
        this.publish({
          lastError: message,
          message: cancelled
            ? "Browser model worker stopped after task cancellation. Reload it in Model Centre before retrying."
            : "The shared model streaming request failed.",
        });
        throw error instanceof Error ? error : new Error(message);
      } finally {
        signal?.removeEventListener("abort", abortInference);
      }
    });
  }

  async generate(
    messages: ChatMessage[],
    options: { temperature: number; maxTokens: number; system: BrowserModelSystem; signal?: AbortSignal },
    authorize?: () => void | Promise<void>,
  ): Promise<{ content: string } & BrowserModelUsage> {
    return this.serialize(async () => {
      const signal = options.signal;
      if (signal?.aborted) throw createModelAbortError();
      const engine = this.engine;
      if (!engine || !this.status.loaded) throw new Error("Load the shared browser model in Model Centre first.");
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) throw new Error("Provide between one and twelve model messages.");
      // Capture the exact loaded identity inside the same serialized section as inference.
      const modelIdentitySnapshot = { modelId: this.status.modelId, modelAttestation: this.status.modelAttestation };
      const started = performance.now();
      const maxTokens = Math.max(32, Math.min(512, Math.trunc(options.maxTokens)));
      const temperature = Math.max(0, Math.min(1, options.temperature));
      const abortInference = () => this.interruptInference(engine, createModelAbortError());
      try {
        // Revalidate only after this request owns the shared inference queue.
        await authorize?.();
        if (signal?.aborted) throw createModelAbortError();
        if (signal?.aborted) throw createModelAbortError();
        signal?.addEventListener("abort", abortInference, { once: true });
        if (signal?.aborted) {
          abortInference();
          throw createModelAbortError();
        }
        const response = await runWithTimeout(
          () => engine.chat.completions.create({
            messages,
            stream: false,
            temperature,
            max_tokens: maxTokens,
            response_format: { type: "json_object" },
          }),
          {
            timeoutMs: MODEL_INFERENCE_TIMEOUT_MS,
            errorMessage: MODEL_INFERENCE_TIMEOUT_MESSAGE,
            onTimeout: () => this.interruptInference(engine),
          },
        );
        const completion = response as NonStreamingChatCompletion;
        const content = completion.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) throw new Error("The shared browser model returned no text.");
        // Never return model output if owner controls changed during inference.
        await authorize?.();
        const usage: BrowserModelUsage = {
          promptTokens: typeof completion.usage?.prompt_tokens === "number" ? completion.usage.prompt_tokens : null,
          generatedTokens: typeof completion.usage?.completion_tokens === "number" ? completion.usage.completion_tokens : null,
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
        return { content, ...usage, ...modelIdentitySnapshot };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shared browser inference failed.";
        const cancelled = error instanceof Error && error.name === "AbortError";
        this.publish({
          lastError: message,
          message: cancelled
            ? "Browser model worker stopped after task cancellation. Reload it in Model Centre before retrying."
            : "The shared browser model request failed.",
        });
        throw error instanceof Error ? error : new Error(message);
      } finally {
        signal?.removeEventListener("abort", abortInference);
      }
    });
  }
}

let sharedKernel: BrowserModelKernel | null = null;
export function getBrowserModelKernel(): BrowserModelKernel {
  if (!sharedKernel) sharedKernel = new BrowserModelKernel();
  return sharedKernel;
}
