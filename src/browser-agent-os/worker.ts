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
      if (!ready) ready = core.initialize();
      await ready;
      const data = await core.request(request.path, request.method ?? "GET", request.body ?? {});
      (self as unknown as Worker).postMessage({ id: request.id, ok: true, data } satisfies Reply);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Browser Agent OS request failed.";
      (self as unknown as Worker).postMessage({ id: request.id, ok: false, error: message.slice(0, 400) } satisfies Reply);
    }
  })();
};
