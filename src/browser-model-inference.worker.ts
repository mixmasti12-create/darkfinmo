import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

// One WebLLM handler owns the single on-device model engine for this page.
// Entity Core and the five-agent OS send independent requests through the page client.
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (message: MessageEvent) => handler.onmessage(message);
