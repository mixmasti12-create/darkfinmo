import { installBrowserModelIntegrityGuard, type BrowserModelIntegrityWorkerScope } from "./browser-agent-os/browser-model-integrity";
import { prebuiltAppConfig, WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";
import { pinBrowserModelRecords } from "./browser-model-artifact-manifest";

// Verify pinned model artifacts before WebLLM can download or read cached bytes.
installBrowserModelIntegrityGuard(self as unknown as BrowserModelIntegrityWorkerScope);

// One WebLLM handler owns the single on-device model engine for this page.
// Entity Core and the five-agent OS send independent requests through the page client.
const handler = new WebWorkerMLCEngineHandler();
const appConfig = {
  ...prebuiltAppConfig,
  cacheBackend: "cache" as const,
  model_list: pinBrowserModelRecords(prebuiltAppConfig.model_list),
};
const PREBUILT_MODEL_IDS = new Set(
  (appConfig.model_list as Array<{ model_id: string }>).map((model) => model.model_id),
);

self.onmessage = (event: MessageEvent<unknown>) => {
  const message = event.data && typeof event.data === "object"
    ? event.data as { type?: unknown; uuid?: unknown; modelId?: unknown }
    : null;
  if (message?.type === "darkfinmo-browser-model-load") {
    const uuid = typeof message.uuid === "string" ? message.uuid : "";
    const modelId = typeof message.modelId === "string" ? message.modelId : "";
    if (!uuid || !PREBUILT_MODEL_IDS.has(modelId)) {
      self.postMessage({
        kind: "throw",
        uuid,
        content: "This WebLLM package does not contain the selected model library. Update the pinned WebLLM package before enabling it.",
      });
      return;
    }
    // Keep WebLLM's pinned model configuration and actual inference backend in
    // this dedicated worker. The page only sends the requested approved model ID.
    handler.onmessage({
      kind: "setAppConfig",
      uuid: crypto.randomUUID(),
      content: appConfig,
    });
    handler.onmessage({
      kind: "reload",
      uuid,
      content: { modelId: [modelId], chatOpts: undefined },
    });
    return;
  }
  handler.onmessage(event);
};
