type WorkerResponse = {
  kind?: unknown;
  uuid?: unknown;
  content?: unknown;
};

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

export interface BrowserModelWorkerProgress {
  progress?: number;
  text?: string;
}

/**
 * Small page-side client for the pinned WebLLM worker protocol.
 *
 * The published @mlc-ai/web-llm package is a single bundled entrypoint that
 * contains both the worker handler and the browser client. Importing it from
 * the page duplicates the inference engine code already shipped to the worker.
 * DarkFinMo uses only a narrow subset of the official worker message protocol,
 * so keep the inference engine in the worker and implement that client surface
 * here without importing the WebLLM package into the page bundle.
 */
export class BrowserModelWorkerClient {
  private readonly pending = new Map<string, PendingRequest>();
  private modelId: string | null = null;
  private disposed = false;

  readonly chat = {
    completions: {
      create: (request: Record<string, unknown>): Promise<unknown> =>
        this.createChatCompletion(request),
    },
  };

  private readonly onMessage = (event: MessageEvent<unknown>) => {
    const response = event.data && typeof event.data === "object"
      ? event.data as WorkerResponse
      : null;
    if (!response || typeof response.kind !== "string") return;

    if (response.kind === "initProgressCallback") {
      const report = response.content && typeof response.content === "object"
        ? response.content as BrowserModelWorkerProgress
        : {};
      try { this.onProgress?.(report); } catch {
        // Progress observers must not interrupt model loading.
      }
      return;
    }

    if (response.kind !== "return" && response.kind !== "throw") return;
    if (typeof response.uuid !== "string") return;
    const pending = this.pending.get(response.uuid);
    if (!pending) return;
    this.pending.delete(response.uuid);

    if (response.kind === "throw") {
      pending.reject(new Error(this.errorMessage(response.content)));
    } else {
      pending.resolve(response.content);
    }
  };

  private readonly onWorkerError = () => {
    this.failWorker(new Error("The browser model worker stopped unexpectedly."));
  };

  private readonly onWorkerMessageError = () => {
    this.failWorker(new Error("The browser model worker returned an unreadable message."));
  };

  private readonly worker: Worker;
  private readonly onProgress?: (report: BrowserModelWorkerProgress) => void;
  private readonly onFailure?: (error: Error) => void;

  constructor(
    worker: Worker,
    onProgress?: (report: BrowserModelWorkerProgress) => void,
    onFailure?: (error: Error) => void,
  ) {
    this.worker = worker;
    this.onProgress = onProgress;
    this.onFailure = onFailure;
    worker.addEventListener("message", this.onMessage);
    worker.addEventListener("error", this.onWorkerError);
    worker.addEventListener("messageerror", this.onWorkerMessageError);
  }

  async load(modelId: string): Promise<void> {
    await this.sendRequest<void>({
      type: "darkfinmo-browser-model-load",
      modelId,
    });
    this.modelId = modelId;
  }

  async unload(): Promise<void> {
    if (this.disposed || this.modelId === null) return;
    try {
      await this.sendRequest<void>({ kind: "unload", content: null });
    } finally {
      this.modelId = null;
      this.dispose();
    }
  }

  interruptGenerate(): void {
    if (this.disposed) return;
    try {
      this.worker.postMessage({
        kind: "interruptGenerate",
        uuid: crypto.randomUUID(),
        content: null,
      });
    } catch {
      // The kernel terminates the worker immediately after requesting interruption.
    }
  }

  dispose(reason = new Error("The browser model worker client was disposed.")): void {
    if (this.disposed) return;
    this.disposed = true;
    this.worker.removeEventListener("message", this.onMessage);
    this.worker.removeEventListener("error", this.onWorkerError);
    this.worker.removeEventListener("messageerror", this.onWorkerMessageError);
    this.rejectPending(reason);
    this.modelId = null;
  }

  private async createChatCompletion(request: Record<string, unknown>): Promise<unknown> {
    if (this.disposed || this.modelId === null) {
      throw new Error("Load the shared browser model in Model Centre first.");
    }

    const modelId = this.modelId;
    if (request.stream === true) {
      const streamId = crypto.randomUUID();
      await this.sendRequest<void>({
        kind: "chatCompletionStreamInit",
        content: {
          request,
          selectedModelId: modelId,
          streamId,
          modelId: [modelId],
          chatOpts: undefined,
        },
      });
      return this.streamCompletion(streamId);
    }

    return this.sendRequest<unknown>({
      kind: "chatCompletionNonStreaming",
      content: {
        request,
        modelId: [modelId],
        chatOpts: undefined,
      },
    });
  }

  private async *streamCompletion(streamId: string): AsyncGenerator<unknown, void, void> {
    let completed = false;
    try {
      while (true) {
        const chunk = await this.sendRequest<unknown>({
          kind: "completionStreamNextChunk",
          content: { streamId },
        });
        // WebLLM's official client uses a non-object result to signal iterator EOF.
        if (typeof chunk !== "object") {
          completed = true;
          return;
        }
        yield chunk;
      }
    } finally {
      if (!completed && !this.disposed) {
        await this.sendRequest<void>({
          kind: "completionStreamReturn",
          content: { streamId },
        }).catch(() => undefined);
      }
    }
  }

  private sendRequest<T>(message: {
    kind?: string;
    type?: string;
    content?: unknown;
    modelId?: string;
  }): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error("The browser model worker client is no longer active."));
    }

    const uuid = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      this.pending.set(uuid, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      try {
        this.worker.postMessage({ ...message, uuid });
      } catch (error) {
        this.pending.delete(uuid);
        reject(error instanceof Error ? error : new Error("Could not message the browser model worker."));
      }
    });
  }

  private failWorker(error: Error): void {
    if (this.disposed) return;
    this.rejectPending(error);
    try { this.onFailure?.(error); } catch {
      // A status observer must not prevent the failed worker client from retiring.
    }
    this.dispose(error);
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  private errorMessage(content: unknown): string {
    if (content instanceof Error) return content.message;
    if (typeof content === "string" && content.trim()) return content;
    return "The browser model worker request failed.";
  }
}
