export interface TimedAbortRequest {
  controller: AbortController;
  didTimeout(): boolean;
  dispose(): void;
}

/**
 * Abort a browser request after a bounded interval. The timer is owned by the
 * caller and must be disposed when the request settles or is superseded.
 */
export function createTimedAbortController(timeoutMs: number): TimedAbortRequest {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) {
    throw new TypeError("Request deadlines must be between 1 and 300,000 milliseconds.");
  }

  const controller = new AbortController();
  let timedOut = false;
  let disposed = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    controller,
    didTimeout: () => timedOut,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
    },
  };
}
