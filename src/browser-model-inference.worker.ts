import { installBrowserModelIntegrityGuard, type BrowserModelIntegrityWorkerScope } from "./browser-agent-os/browser-model-integrity";
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm/lib/web_worker.js";

// Verify pinned model artifacts before WebLLM can download or read cached bytes.
installBrowserModelIntegrityGuard(self as unknown as BrowserModelIntegrityWorkerScope);

// One WebLLM handler owns the single on-device model engine for this page.
// Entity Core and the five-agent OS send independent requests through the page client.
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (message: MessageEvent) => handler.onmessage(message);
