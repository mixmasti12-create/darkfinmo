import { COORDINATION_BUS_CHANNEL } from "./protocol.mjs";

type Reply =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string };
type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timeout: number;
};
export interface CoordinationEvent {
  schemaVersion: number;
  type: string;
  recordId: string;
  occurredAt: string;
}

export class BrowserCoordinationBusClient {
  private worker: Worker | null = null;
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Set<(event: CoordinationEvent) => void>();
  private channel: BroadcastChannel | null = null;
  private failed: Error | null = null;

  constructor() {
    if (typeof Worker === "undefined") {
      this.failed = new Error("Web Workers are not available in this browser.");
      return;
    }
    try {
      this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
        type: "module",
        name: "darkfinmo-coordination-bus",
      });
    } catch (error) {
      this.failed = error instanceof Error ? error : new Error("Could not start the coordination bus worker.");
      return;
    }
    this.worker.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      const pending = this.pending.get(reply.id);
      if (!pending) return;
      window.clearTimeout(pending.timeout);
      this.pending.delete(reply.id);
      if (reply.ok) pending.resolve(reply.data);
      else pending.reject(new Error(reply.error));
    };
    this.worker.onerror = (event) => {
      this.failed = new Error("Coordination bus worker failed: " + (event.message || "unknown worker error"));
      this.rejectPending(this.failed);
    };
    this.worker.onmessageerror = () => {
      this.failed = new Error("Coordination bus worker returned an unreadable response.");
      this.rejectPending(this.failed);
    };
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.channel = new BroadcastChannel(COORDINATION_BUS_CHANNEL);
        this.channel.onmessage = (event: MessageEvent<CoordinationEvent>) => {
          const detail = event.data;
          if (!detail || detail.schemaVersion !== 1 || typeof detail.type !== "string") return;
          for (const listener of this.listeners) {
            try { listener(detail); } catch { /* UI listeners cannot break the coordination bus. */ }
          }
        };
      } catch {
        this.channel = null;
      }
    }
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timeout);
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
        reject(new Error("Coordination bus request timed out: " + method + " " + path));
      }, 15_000);
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject, timeout });
      try {
        if (!this.worker) throw this.failed ?? new Error("Coordination bus worker is unavailable.");
        this.worker.postMessage({ id, path, method, body });
      } catch (error) {
        window.clearTimeout(timeout);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error("Could not send a coordination bus request."));
      }
    });
  }

  subscribe(listener: (event: CoordinationEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.worker?.terminate();
    this.channel?.close();
    this.channel = null;
    this.rejectPending(new Error("Coordination bus worker was closed."));
    this.failed = new Error("Coordination bus worker was closed.");
    this.listeners.clear();
  }
}

let client: BrowserCoordinationBusClient | null = null;
export function getBrowserCoordinationBusClient(): BrowserCoordinationBusClient {
  if (!client) client = new BrowserCoordinationBusClient();
  return client;
}
