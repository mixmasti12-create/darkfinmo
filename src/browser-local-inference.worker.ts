import { CreateMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";

type Request =
  | { id: number; kind: "probe" }
  | { id: number; kind: "load"; modelId: string }
  | { id: number; kind: "generate"; messages: Array<{ role: "system" | "user"; content: string }>; temperature: number; maxTokens: number; responseFormat?: { type: "json_object"; schema?: Record<string, unknown> } };
type ModelConfigProbe = {
  ok: boolean;
  status: number | null;
  responseUrl: string | null;
  contentType: string | null;
  bytes: number | null;
  error: string | null;
  contentRange?: string | null;
  contentLength?: string | null;
};
type Reply =
  | { id: number; kind: "progress"; progress: number | null; text: string }
  | { id: number; kind: "result"; result: { content: string; promptTokens: number | null; generatedTokens: number | null; inferenceTimeMs: number | null } }
  | { id: number; kind: "diagnostic"; diagnostic: ModelConfigProbe }
  | { id: number; kind: "error"; error: string };
interface Engine {
  chat: { completions: { create(input: Record<string, unknown>): Promise<{ choices?: Array<{ message?: { content?: unknown } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } }> } };
}
const scope = self as unknown as { onmessage: ((event: MessageEvent<Request>) => void) | null; postMessage(message: Reply): void; };
let engine: Engine | null = null;
let modelId: string | null = null;
let loading = false;
function errorText(error: unknown): string { return (error instanceof Error ? error.message : "Browser inference failed.").slice(0, 260); }

const MODEL_CONFIG_URL = "https://huggingface.co/mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json";
const MODEL_SHARD_URL = "https://huggingface.co/mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC/resolve/main/params_shard_0.bin";

async function probeUrl(url: string, jsonExpected: boolean): Promise<ModelConfigProbe> {
  const controller = new AbortController();
  try {
    const response = await fetch(url, {
      method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
      ...(jsonExpected ? {} : { headers: { Range: "bytes=0-0" }, signal: controller.signal }),
    });
    const result: ModelConfigProbe = {
      ok: response.ok, status: response.status, responseUrl: response.url || null,
      contentType: response.headers.get("content-type"), bytes: null,
      contentRange: response.headers.get("content-range"),
      contentLength: response.headers.get("content-length"),
      error: response.ok ? null : "HTTP " + response.status,
    };
    if (jsonExpected) {
      const bytes = await response.arrayBuffer();
      let validJson = false;
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
        validJson = Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
      } catch { validJson = false; }
      result.ok = response.ok && validJson;
      result.bytes = bytes.byteLength;
      if (!response.ok) result.error = "HTTP " + response.status;
      else if (!validJson) result.error = "Response was not a JSON object.";
    } else {
      // Abort after headers: do not download the 33.5 MB model shard.
      controller.abort();
    }
    return result;
  } catch (error) {
    return { ok: false, status: null, responseUrl: null, contentType: null, bytes: null,
      contentRange: null, contentLength: null, error: errorText(error) };
  } finally { controller.abort(); }
}
async function probeModelConfig(): Promise<ModelConfigProbe> {
  return probeUrl(MODEL_CONFIG_URL, true);
}
async function probeModelShard(): Promise<ModelConfigProbe> {
  return probeUrl(MODEL_SHARD_URL, false);
}

scope.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    if (request.kind === "probe") {
      const config = await probeModelConfig();
      const shard = await probeModelShard();
      scope.postMessage({ id: request.id, kind: "diagnostic", diagnostic: { ...config, error: config.error, shard } } as Reply);
      return;
    }
    if (request.kind === "load") {
      if (engine && modelId === request.modelId) {
        scope.postMessage({ id: request.id, kind: "result", result: { content: "ready", promptTokens: null, generatedTokens: null, inferenceTimeMs: 0 } } satisfies Reply);
        return;
      }
      if (loading) throw new Error("A model is already loading.");
      loading = true;
      scope.postMessage({ id: request.id, kind: "progress", progress: 0, text: "Starting bundled browser AI runtime…" } satisfies Reply);
      try {
        const config = { ...prebuiltAppConfig, cacheBackend: "cache" as const };
        const next = await CreateMLCEngine(request.modelId, {
          appConfig: config,
          initProgressCallback: (report) => scope.postMessage({
            id: request.id, kind: "progress",
            progress: typeof report.progress === "number" ? report.progress : null,
            text: typeof report.text === "string" ? report.text.slice(0, 220) : "Preparing model…",
          } satisfies Reply),
        }) as unknown as Engine;
        engine = next;
        modelId = request.modelId;
        scope.postMessage({ id: request.id, kind: "result", result: { content: "ready", promptTokens: null, generatedTokens: null, inferenceTimeMs: 0 } } satisfies Reply);
      } finally { loading = false; }
      return;
    }
    if (!engine || !modelId) throw new Error("Load the browser model before inference.");
    const started = performance.now();
    const response = await engine.chat.completions.create({
      messages: request.messages, stream: false,
      temperature: request.temperature, max_tokens: request.maxTokens, response_format: request.responseFormat,
    });
    const content = response.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new Error("The browser model returned no text.");
    scope.postMessage({ id: request.id, kind: "result", result: {
      content,
      promptTokens: typeof response.usage?.prompt_tokens === "number" ? response.usage.prompt_tokens : null,
      generatedTokens: typeof response.usage?.completion_tokens === "number" ? response.usage.completion_tokens : null,
      inferenceTimeMs: performance.now() - started,
    } } satisfies Reply);
  } catch (error) {
    if (request.kind === "load") loading = false;
    scope.postMessage({ id: request.id, kind: "error", error: errorText(error) } satisfies Reply);
  }
};
