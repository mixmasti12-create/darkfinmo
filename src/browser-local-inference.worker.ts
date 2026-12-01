type Request =
  | { id: number; kind: "load"; modelId: string }
  | { id: number; kind: "generate"; messages: Array<{ role: "system" | "user"; content: string }>; temperature: number; maxTokens: number };
type Reply =
  | { id: number; kind: "progress"; progress: number | null; text: string }
  | { id: number; kind: "result"; result: { content: string; promptTokens: number | null; generatedTokens: number | null; inferenceTimeMs: number | null } }
  | { id: number; kind: "error"; error: string };
interface Engine {
  chat: { completions: { create(input: Record<string, unknown>): Promise<{ choices?: Array<{ message?: { content?: unknown } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } }> } };
}
interface WebLLM {
  prebuiltAppConfig: Record<string, unknown>;
  CreateMLCEngine(modelId: string, options: { appConfig: Record<string, unknown>; initProgressCallback(report: { progress?: number; text?: string }): void }): Promise<Engine>;
}
const scope = self as unknown as { onmessage: ((event: MessageEvent<Request>) => void) | null; postMessage(message: Reply): void; };
const webllmUrls = [
  "https://esm.run/@mlc-ai/web-llm@0.2.89",
  "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm",
] as const;
let engine: Engine | null = null;
let modelId: string | null = null;
let loading = false;
function errorText(error: unknown): string { return (error instanceof Error ? error.message : "Browser inference failed.").slice(0, 260); }

async function loadWebLLMRuntime(): Promise<WebLLM> {
  const failures: string[] = [];
  for (const url of webllmUrls) {
    try {
      const imported = await import(/* @vite-ignore */ url) as unknown as WebLLM;
      if (typeof imported.CreateMLCEngine !== "function" || !imported.prebuiltAppConfig) {
        throw new Error("CDN returned an invalid WebLLM module.");
      }
      return imported;
    } catch (error) {
      failures.push(errorText(error));
    }
  }
  throw new Error("Could not load WebLLM from either runtime CDN. " + failures.join(" | "));
}

scope.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    if (request.kind === "load") {
      if (engine && modelId === request.modelId) {
        scope.postMessage({ id: request.id, kind: "result", result: { content: "ready", promptTokens: null, generatedTokens: null, inferenceTimeMs: 0 } } satisfies Reply);
        return;
      }
      if (loading) throw new Error("A model is already loading.");
      loading = true;
      scope.postMessage({ id: request.id, kind: "progress", progress: 0, text: "Connecting to browser AI runtime…" } satisfies Reply);
      try {
        const imported = await loadWebLLMRuntime();
        const config = { ...imported.prebuiltAppConfig, cacheBackend: "indexeddb" };
        const next = await imported.CreateMLCEngine(request.modelId, {
          appConfig: config,
          initProgressCallback: (report) => scope.postMessage({
            id: request.id, kind: "progress",
            progress: typeof report.progress === "number" ? report.progress : null,
            text: typeof report.text === "string" ? report.text.slice(0, 220) : "Preparing model…",
          } satisfies Reply),
        });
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
