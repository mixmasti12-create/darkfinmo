export function runWithTimeout(operation, options = {}) {
  if (typeof operation !== "function") {
    throw new TypeError("A timeout operation must be a function.");
  }
  const timeoutMs = options.timeoutMs;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
    throw new RangeError("A timeout must be a positive finite number of milliseconds.");
  }
  const errorMessage = typeof options.errorMessage === "string" && options.errorMessage.trim()
    ? options.errorMessage.trim()
    : "The operation timed out.";

  let timer;
  const operationPromise = Promise.resolve().then(operation);
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(errorMessage));
      try {
        options.onTimeout?.();
      } catch {
        // Cleanup is best-effort and must not replace the timeout error.
      }
    }, timeoutMs);
  });

  return Promise.race([operationPromise, timeoutPromise])
    .finally(() => clearTimeout(timer));
}
