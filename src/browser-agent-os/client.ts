import { getBrowserModelKernelStatus } from "../browser-model-kernel-status";
import { createModelRegistrationRequestBody } from "./model-registration-provenance";

export interface BrowserAgentOSHealth {
  service: "darkfinmo-agent-os-browser";
  mode: "browser_local";
  status: "ok";
  database: string;
  schemaVersion: number;
}

type Reply =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string };

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timeout: number;
};

export class BrowserAgentOSClient {
  private worker: Worker;
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private failed: Error | null = null;

  constructor() {
    if (typeof Worker === "undefined") throw new Error("Web Workers are not available in this browser.");
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "darkfinmo-agent-os-browser" });
    this.worker.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      const pending = this.pending.get(reply.id);
      if (!pending) return;
      clearTimeout(pending.timeout);
      this.pending.delete(reply.id);
      if (reply.ok) pending.resolve(reply.data);
      else pending.reject(new Error(reply.error));
    };
    this.worker.onerror = (event) => {
      this.failed = new Error("Browser Agent OS worker failed: " + (event.message || "unknown worker error") +
        (event.filename ? " · " + event.filename : "") + (event.lineno ? ":" + event.lineno : ""));
      this.rejectPending(this.failed);
    };
    this.worker.onmessageerror = () => {
      this.failed = new Error("Browser Agent OS worker returned an unreadable message.");
      this.rejectPending(this.failed);
    };
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pending.clear();
  }

  request<T>(path: string, method: "GET" | "POST" = "GET", body: Record<string, unknown> = {}): Promise<T> {
    if (this.failed) return Promise.reject(this.failed);
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Browser Agent OS request timed out: " + method + " " + path));
      }, 20_000);
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject, timeout });
      try {
        const requestBody = path === "/models/register" && method === "POST"
          ? createModelRegistrationRequestBody(body, getBrowserModelKernelStatus())
          : body;
        this.worker.postMessage({ id, path, method, body: requestBody });
      } catch (error) {
        clearTimeout(timeout);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error("Could not send a request to Browser Agent OS."));
      }
    });
  }

  async health(): Promise<BrowserAgentOSHealth> {
    return this.request<BrowserAgentOSHealth>("/health");
  }

  dispose(): void {
    this.worker.terminate();
    this.rejectPending(new Error("Browser Agent OS worker was closed."));
    this.failed = new Error("Browser Agent OS worker was closed.");
  }
}

let browserAgentOSClient: BrowserAgentOSClient | null = null;
export function getBrowserAgentOSClient(): BrowserAgentOSClient {
  if (!browserAgentOSClient) browserAgentOSClient = new BrowserAgentOSClient();
  return browserAgentOSClient;
}
