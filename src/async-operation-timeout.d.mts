export interface RunWithTimeoutOptions {
  timeoutMs: number;
  errorMessage: string;
  onTimeout?: () => void;
}

export declare function runWithTimeout<T>(
  operation: () => T | PromiseLike<T>,
  options: RunWithTimeoutOptions,
): Promise<T>;
