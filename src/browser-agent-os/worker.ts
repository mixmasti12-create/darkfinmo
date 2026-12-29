import { BrowserAgentOSCore } from "./core";

type Request = {
  id: number;
  path: string;
  method?: "GET" | "POST";
  body?: Record<string, unknown>;
};
type Reply =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string };

const core = new BrowserAgentOSCore();
let ready: Promise<void> | null = null;

self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data;
  void (async () => {
    try {
      let initialization = ready;
      if (!initialization) {
        initialization = core.initialize();
        ready = initialization;
      }
      try {
        await initialization;
      } catch (error) {
        // A transient IndexedDB startup failure must not poison this worker's
        // cached ready promise. The core resets its own initialization state
        // after a failed atomic seed, so the next request can safely retry.
        if (ready === initialization) ready = null;
        throw error;
      }
      const data = await core.request(request.path, request.method ?? "GET", request.body ?? {});
      (self as unknown as Worker).postMessage({ id: request.id, ok: true, data } satisfies Reply);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Browser Agent OS request failed.";
      (self as unknown as Worker).postMessage({ id: request.id, ok: false, error: message.slice(0, 400) } satisfies Reply);
    }
  })();
};
