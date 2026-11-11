import { env, pipeline } from "@huggingface/transformers";
import { createLocalAiMessageHandler, type LocalAiRuntime } from "./local-ai-engine";
import type { LocalAiCommand, LocalModelBackend, LocalModelProgress } from "./local-ai-engine";

const MODEL_ID = "onnx-community/SmolLM2-360M-Instruct-ONNX";
const MODEL_REVISION = "fe7c7db";
const CACHE_NAME = "darkfinmo-smollm2-360m-v1";
const SYSTEM_MESSAGE = [
  "You are a small local drafting assistant inside DarkFinMo.",
  "Help the user outline research questions, protocols, explanations and test plans.",
  "Do not invent citations, papers, measurements, dataset values, experiments or factual claims.",
  "Separate hypotheses from observed evidence and simulated results.",
  "When evidence or knowledge is insufficient, say so and ask for the missing information.",
  "Your output is a draft only. Do not claim to be a scientist, validate discoveries, execute tools, or make financial recommendations."
].join(" ");

type PipelineResult = {
  generated_text?: string | Array<{ role?: string; content?: string }>;
};

type GenerationPipeline = {
  (messages: Array<{ role: string; content: string }>, options: Record<string, unknown>): Promise<PipelineResult[]>;
  dispose?: () => Promise<void> | void;
};

let generator: GenerationPipeline | null = null;

const runtime: LocalAiRuntime = {
  async load(backend: LocalModelBackend, onProgress: (progress: LocalModelProgress) => void) {
    if (!("caches" in globalThis)) throw new Error("This browser does not expose Cache Storage for model files.");
    const modelCache = await caches.open(CACHE_NAME);
    env.useCustomCache = true;
    env.customCache = modelCache;
    env.useBrowserCache = false;

    const options: Record<string, unknown> = {
      dtype: backend === "webgpu" ? "q4f16" : "q4",
      revision: MODEL_REVISION,
      progress_callback: (info: Record<string, unknown>) => {
        const status = typeof info.status === "string" ? info.status : "loading";
        onProgress({
          status,
          file: typeof info.file === "string" ? info.file : null,
          progress: typeof info.progress === "number" && Number.isFinite(info.progress) ? Math.min(100, Math.max(0, info.progress)) : null,
          loaded: typeof info.loaded === "number" && Number.isFinite(info.loaded) ? info.loaded : null,
          total: typeof info.total === "number" && Number.isFinite(info.total) ? info.total : null
        });
      }
    };
    if (backend === "webgpu") options.device = "webgpu";
    generator = await pipeline("text-generation", MODEL_ID, options) as unknown as GenerationPipeline;
  },

  async generate(prompt: string) {
    if (!generator) throw new Error("The local model is not loaded.");
    const output = await generator([
      { role: "system", content: SYSTEM_MESSAGE },
      { role: "user", content: prompt }
    ], {
      max_new_tokens: 192,
      do_sample: false,
      return_full_text: false
    });
    const generated = output?.[0]?.generated_text;
    const last = Array.isArray(generated) ? generated[generated.length - 1] : generated;
    const text = typeof last === "string"
      ? last
      : last && typeof last.content === "string" ? last.content : "";
    if (!text.trim()) throw new Error("The local model returned an empty response.");
    return text.trim().slice(0, 12000);
  },

  async unload() {
    const current = generator;
    generator = null;
    await current?.dispose?.();
  },

  async clearCache() {
    await caches.delete(CACHE_NAME);
  }
};

const scope = self as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<LocalAiCommand>) => void): void;
  postMessage(event: unknown): void;
};

const handle = createLocalAiMessageHandler(runtime, (event) => scope.postMessage(event), { modelId: MODEL_ID });
scope.addEventListener("message", (event) => {
  void handle(event.data);
});
