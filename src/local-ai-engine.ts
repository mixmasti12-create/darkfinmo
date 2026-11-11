export type LocalModelBackend = "wasm" | "webgpu";

export interface LocalModelProgress {
  status: string;
  file: string | null;
  progress: number | null;
  loaded: number | null;
  total: number | null;
}

export type LocalAiCommand =
  | { type: "load"; requestId: string; backend: LocalModelBackend }
  | { type: "generate"; requestId: string; prompt: string }
  | { type: "unload"; requestId: string }
  | { type: "clear-cache"; requestId: string };

export type LocalAiEvent =
  | { type: "progress"; requestId: string; progress: LocalModelProgress }
  | { type: "loaded"; requestId: string; backend: LocalModelBackend; modelId: string }
  | { type: "generated"; requestId: string; text: string }
  | { type: "unloaded"; requestId: string }
  | { type: "cache-cleared"; requestId: string }
  | { type: "error"; requestId: string; message: string };

export interface LocalAiRuntime {
  load(backend: LocalModelBackend, onProgress: (progress: LocalModelProgress) => void): Promise<void>;
  generate(prompt: string): Promise<string>;
  unload(): Promise<void>;
  clearCache(): Promise<void>;
}

export interface LocalAiMessageHandlerOptions {
  modelId: string;
  maxPromptCharacters?: number;
  maxOutputCharacters?: number;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : "The local model operation failed.";
  return message.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240)
    || "The local model operation failed.";
}

function requestIdOf(value: unknown): string | null {
  return value && typeof value === "object" && "requestId" in value
    && typeof value.requestId === "string" && value.requestId.length > 0 && value.requestId.length <= 100
    ? value.requestId : null;
}

/**
 * Serializes access to a single in-worker model runtime and validates every
 * command. The model is not given tools, network access, or file access.
 */
export function createLocalAiMessageHandler(
  runtime: LocalAiRuntime,
  post: (event: LocalAiEvent) => void,
  options: LocalAiMessageHandlerOptions,
): (command: unknown) => Promise<void> {
  const maxPromptCharacters = options.maxPromptCharacters ?? 4000;
  const maxOutputCharacters = options.maxOutputCharacters ?? 12000;
  let loadedBackend: LocalModelBackend | null = null;
  let busy = false;

  const sendError = (requestId: string, message: string) => {
    post({ type: "error", requestId, message: message.slice(0, 240) });
  };

  return async (input: unknown) => {
    const requestId = requestIdOf(input);
    if (!requestId) return;
    if (!input || typeof input !== "object" || !("type" in input) || typeof input.type !== "string") {
      sendError(requestId, "Invalid local model command.");
      return;
    }

    const command = input as Record<string, unknown>;
    if (busy) {
      sendError(requestId, "The local model is busy. Wait for the current operation to finish.");
      return;
    }

    if (command.type === "load") {
      if (command.backend !== "wasm" && command.backend !== "webgpu") {
        sendError(requestId, "Select a supported local inference backend.");
        return;
      }
      if (loadedBackend) {
        sendError(requestId, "A local model is already loaded. Unload it before changing the backend.");
        return;
      }
      busy = true;
      try {
        await runtime.load(command.backend, (progress) => {
          post({ type: "progress", requestId, progress });
        });
        loadedBackend = command.backend;
        post({ type: "loaded", requestId, backend: command.backend, modelId: options.modelId });
      } catch (error) {
        try { await runtime.unload(); } catch {}
        sendError(requestId, errorText(error));
      } finally {
        busy = false;
      }
      return;
    }

    if (command.type === "generate") {
      if (!loadedBackend) {
        sendError(requestId, "Load the local model before generating a draft.");
        return;
      }
      if (typeof command.prompt !== "string") {
        sendError(requestId, "Enter a text prompt.");
        return;
      }
      const prompt = command.prompt.trim();
      if (prompt.length < 2) {
        sendError(requestId, "Enter at least two characters.");
        return;
      }
      if (prompt.length > maxPromptCharacters) {
        sendError(requestId, "The prompt is too long. Maximum " + maxPromptCharacters + " characters.");
        return;
      }
      busy = true;
      try {
        const result = await runtime.generate(prompt);
        if (typeof result !== "string" || !result.trim()) {
          throw new Error("The model returned an empty response.");
        }
        post({ type: "generated", requestId, text: result.slice(0, maxOutputCharacters) });
      } catch (error) {
        sendError(requestId, errorText(error));
      } finally {
        busy = false;
      }
      return;
    }

    if (command.type === "unload") {
      if (!loadedBackend) {
        post({ type: "unloaded", requestId });
        return;
      }
      busy = true;
      try {
        await runtime.unload();
        loadedBackend = null;
        post({ type: "unloaded", requestId });
      } catch (error) {
        sendError(requestId, errorText(error));
      } finally {
        busy = false;
      }
      return;
    }

    if (command.type === "clear-cache") {
      if (loadedBackend) {
        sendError(requestId, "Unload the model before deleting its browser cache.");
        return;
      }
      busy = true;
      try {
        await runtime.clearCache();
        post({ type: "cache-cleared", requestId });
      } catch (error) {
        sendError(requestId, errorText(error));
      } finally {
        busy = false;
      }
      return;
    }

    sendError(requestId, "Unknown local model command.");
  };
}
