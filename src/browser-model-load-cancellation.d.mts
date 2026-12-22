/** Race a browser-local model load against cancellation. */
export function raceBrowserModelLoadWithAbort<T>(
  operation: () => Promise<T> | T,
  signal: AbortSignal,
): Promise<T>;
