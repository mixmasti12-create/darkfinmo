import { CreateMLCEngine, prebuiltAppConfig } from "@mlc-ai/web-llm";

type Request =
  | { id: number; kind: "probe" }
  | { id: number; kind: "load"; modelId: string }
  | { id: number; kind: "generate"; messages: Array<{ role: "system" | "user"; content: string }>; temperature: number; maxTokens: number };
type ModelConfigProbe = {
  ok: boolean;
  status: number | null;
  responseUrl: string | null;
  contentType: string | null;
  bytes: number | null;
  error: string | null;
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

async function probeModelConfig(): Promise<ModelConfigProbe> {
  try {
    const response = await fetch(MODEL_CONFIG_URL, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
    });
    const bytes = await response.arrayBuffer();
    let validJson = false;
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      validJson = Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
    } catch { validJson = false; }
    return {
      ok: response.ok && validJson,
      status: response.status,
      responseUrl: response.url || null,
      contentType: response.headers.get("content-type"),
      bytes: bytes.byteLength,
      error: !response.ok ? "HTTP " + response.status : !validJson ? "Response was not a JSON object." : null,
    };
  } catch (error) {
    return { ok: false, status: null, responseUrl: null, contentType: null, bytes: null, error: errorText(error) };
  }
}

scope.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    if (request.kind === "probe") {
      scope.postMessage({ id: request.id, kind: "diagnostic", diagnostic: await probeModelConfig() } satisfies Reply);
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
      temperature: request.temperature, max_tokens: request.maxTokens,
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
