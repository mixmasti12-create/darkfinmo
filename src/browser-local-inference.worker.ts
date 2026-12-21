type Request = { id: number; kind: "probe"; modelId: string };
type ProbeResult = {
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
  | { id: number; kind: "diagnostic"; diagnostic: ProbeResult & { shard: ProbeResult } }
  | { id: number; kind: "error"; error: string };

const MODEL_REPOSITORIES: Record<string, string> = {
  "SmolLM2-360M-Instruct-q4f16_1-MLC": "SmolLM2-360M-Instruct-q4f16_1-MLC",
  "SmolLM2-360M-Instruct-q4f32_1-MLC": "SmolLM2-360M-Instruct-q4f32_1-MLC",
};
function modelAssetUrl(modelId: string, filename: string): string {
  const repository = MODEL_REPOSITORIES[modelId];
  if (!repository) throw new Error("Unsupported browser model diagnostic target.");
  return "https://huggingface.co/mlc-ai/" + repository + "/resolve/main/" + filename;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.name + ": " + error.message : "Browser model diagnostic failed.";
}

const PROBE_TIMEOUT_MS = 12_000;

async function probeUrl(url: string, jsonExpected: boolean): Promise<ProbeResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
      ...(jsonExpected ? {} : { headers: { Range: "bytes=0-0" } }),
      signal: controller.signal,
    });
    const result: ProbeResult = {
      ok: response.ok, status: response.status, responseUrl: response.url || null,
      contentType: response.headers.get("content-type"), bytes: null,
      contentRange: response.headers.get("content-range"), contentLength: response.headers.get("content-length"),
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
      // Abort after headers so diagnostics never download the model shard.
      controller.abort();
    }
    return result;
  } catch (error) {
    return {
      ok: false, status: null, responseUrl: null, contentType: null, bytes: null,
      contentRange: null, contentLength: null,
      error: timedOut ? "Browser model asset probe exceeded its " + PROBE_TIMEOUT_MS + " ms deadline." : errorText(error),
    };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data;
  void (async () => {
    try {
      const [config, shard] = await Promise.all([
        probeUrl(modelAssetUrl(request.modelId, "mlc-chat-config.json"), true),
        probeUrl(modelAssetUrl(request.modelId, "params_shard_0.bin"), false),
      ]);
      (self as unknown as Worker).postMessage({
        id: request.id, kind: "diagnostic", diagnostic: { ...config, shard },
      } satisfies Reply);
    } catch (error) {
      (self as unknown as Worker).postMessage({
        id: request.id, kind: "error", error: errorText(error).slice(0, 260),
      } satisfies Reply);
    }
  })();
};
