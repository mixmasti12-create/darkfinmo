function abortError(signal) {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  if (typeof reason === "string" && reason.trim()) return new Error(reason.trim().slice(0, 500));
  return new Error("Browser model loading was cancelled.");
}

/**
 * Race an in-flight model-load operation against an owner-triggered AbortSignal.
 * The caller remains responsible for disposing the worker and rejecting its
 * pending requests when the signal aborts; this helper only settles the wait.
 */
export function raceBrowserModelLoadWithAbort(operation, signal) {
  if (typeof operation !== "function") {
    throw new TypeError("Browser model load operation must be a function.");
  }
  if (!signal || typeof signal.aborted !== "boolean"
    || typeof signal.addEventListener !== "function"
    || typeof signal.removeEventListener !== "function") {
    throw new TypeError("Browser model load cancellation requires an AbortSignal.");
  }
  if (signal.aborted) return Promise.reject(abortError(signal));

  let onAbort = null;
  const aborted = new Promise((resolve, reject) => {
    onAbort = () => reject(abortError(signal));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  const pendingOperation = Promise.resolve().then(() => {
    if (signal.aborted) throw abortError(signal);
    return operation();
  });
  return Promise.race([
    pendingOperation,
    aborted,
  ]).finally(() => {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  });
}
