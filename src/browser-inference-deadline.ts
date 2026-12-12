export const MAX_BROWSER_MODEL_INFERENCE_MS = 120_000;

export class BrowserModelInferenceDeadlineError extends Error {
  readonly code = "budget_exhausted";

  constructor(timeoutMs: number) {
    super("The browser-local model invocation exceeded its " + timeoutMs + " ms execution budget.");
    this.name = "BrowserModelInferenceDeadlineError";
  }
}

/**
 * Bound one local model invocation. The shared kernel serializes all requests,
 * so the engine-wide interrupt applies to the single inference currently held
 * by this operation. No network or hosted-model fallback is attempted.
 */
export async function runWithBrowserModelInferenceDeadline<T>(
  operation: () => Promise<T>,
  interrupt: () => void,
  timeoutMs = MAX_BROWSER_MODEL_INFERENCE_MS,
): Promise<T> {
  if (typeof operation !== "function") throw new TypeError("A browser model operation is required.");
  if (typeof interrupt !== "function") throw new TypeError("A browser model interrupt callback is required.");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_BROWSER_MODEL_INFERENCE_MS) {
    throw new TypeError("Browser model invocation budgets must be between 1 and 120,000 milliseconds.");
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      try { interrupt(); } catch { /* Timeout classification must not depend on interrupt transport. */ }
      reject(new BrowserModelInferenceDeadlineError(timeoutMs));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([Promise.resolve().then(operation), deadline]);
    if (timedOut) throw new BrowserModelInferenceDeadlineError(timeoutMs);
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
