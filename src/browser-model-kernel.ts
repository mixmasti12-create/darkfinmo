import { CreateWebWorkerMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";
import { BROWSER_MODEL_IDS, DEFAULT_SHARED_BROWSER_MODEL_ID, publishBrowserModelKernelStatus } from "./browser-model-kernel-status";
import { pinBrowserModelRecords, getBrowserModelArtifactPin } from "./browser-model-artifact-manifest";
import type { BrowserModelArtifactAttestation } from "./browser-model-artifact-cache-gate.mjs";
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
type ProgressReport = {
  progress?: number;
  text?: string;
  darkfinmoArtifactAttestation?: BrowserModelArtifactAttestation;
  darkfinmoArtifactAttestationError?: string;
};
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
  private artifactAttestation: BrowserModelArtifactAttestation | null = null;

  getStatus(): BrowserModelKernelStatus {
    return { ...this.status };
  }

  getArtifactAttestation(): BrowserModelArtifactAttestation | null {
    const attestation = this.artifactAttestation;
    return attestation ? {
      ...attestation,
      artifacts: attestation.artifacts.map((item) => ({ ...item })),
    } : null;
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
      this.artifactAttestation = null;
      this.publish({ loading: true, loaded: false, modelId, progress: 0, message: "Preparing and verifying the shared browser model…", lastError: null });
      let resolveArtifactAttestation: ((value: BrowserModelArtifactAttestation) => void) | null = null;
      let rejectArtifactAttestation: ((reason: Error) => void) | null = null;
      const artifactAttestationPromise = new Promise<BrowserModelArtifactAttestation>((resolve, reject) => {
        resolveArtifactAttestation = resolve;
        rejectArtifactAttestation = reject;
      });
      // If WebLLM fails before reporting an attestation, avoid an unhandled rejection
      // while the worker is being torn down.
      void artifactAttestationPromise.catch(() => undefined);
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
        const appConfig = {
          ...prebuiltAppConfig,
          cacheBackend: "cache" as const,
          model_list: pinBrowserModelRecords(prebuiltAppConfig.model_list),
        };
        const engine = await CreateWebWorkerMLCEngine(worker, modelId, {
          appConfig,
          initProgressCallback: (report: ProgressReport) => {
            if (report.darkfinmoArtifactAttestation) {
              resolveArtifactAttestation?.(report.darkfinmoArtifactAttestation);
            }
            if (typeof report.darkfinmoArtifactAttestationError === "string") {
              rejectArtifactAttestation?.(new Error(report.darkfinmoArtifactAttestationError));
            }
            this.publish({
              progress: typeof report.progress === "number" ? Math.max(0, Math.min(1, report.progress)) : null,
              message: typeof report.text === "string" ? report.text : "Loading and verifying the shared browser model…",
            });
          },
        });
        let attestationTimer: ReturnType<typeof setTimeout> | null = null;
        let attestation: BrowserModelArtifactAttestation;
        try {
          attestation = await Promise.race([
            artifactAttestationPromise,
            new Promise<never>((_, reject) => {
              attestationTimer = setTimeout(() => {
                reject(new Error("WebLLM completed model loading without returning a complete Browser artifact attestation."));
              }, 10_000);
            }),
          ]);
        } finally {
          if (attestationTimer !== null) clearTimeout(attestationTimer);
        }
        const pin = getBrowserModelArtifactPin(modelId);
        if (!pin
          || attestation.modelId !== modelId
          || attestation.modelRevision !== pin.modelRevision
          || !/^sha256:[a-f0-9]{64}$/.test(attestation.modelDigest)
          || attestation.weightsContentVerified !== true
          || attestation.benchmarkEligible !== true
          || attestation.verifiedWeightShardCount < 1
          || attestation.verifiedArtifactCount < attestation.verifiedWeightShardCount + 4) {
          throw new Error("Browser model artifact attestation is incomplete or does not match the selected immutable model pin.");
        }
        this.engine = engine as unknown as SharedEngine;
        this.artifactAttestation = attestation;
        this.publish({
          loaded: true, loading: false, modelId, progress: 1,
          message: "Shared browser model loaded; immutable config, tokenizer, tensor manifest, every weight shard and WASM were verified.",
          lastError: null,
        });
      } catch (error) {
        this.worker?.terminate();
        this.worker = null;
        this.engine = null;
        this.artifactAttestation = null;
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
      this.artifactAttestation = null;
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
        return { content: rawContent, ...usage };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Shared browser streaming inference failed.";
        this.publish({ lastError: message, message: "The shared model streaming request failed." });
        throw error instanceof Error ? error : new Error(message);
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
        const completion = response as NonStreamingChatCompletion;
        const content = completion.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) throw new Error("The shared browser model returned no text.");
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
